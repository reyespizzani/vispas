// Controlador de la sala: aplica los mensajes del servidor, mueve a tu personaje
// y conecta teclado, HUD y render.
import { AFK_TIMEOUT_MS } from "../config.js";
import { $, toast } from "../dom.js";
import { COLORS, legible } from "../draw/palette.js";
import { MediaSession } from "../media.js";
import { sfx } from "../sfx.js";
import { ChatPanel } from "./chat.js";
import { sweep } from "./collision.js";
import { Effects } from "./effects.js";
import { Input } from "./input.js";
import { PeoplePanel } from "./people.js";
import { Player } from "./player.js";
import { Presence } from "./presence.js";
import { Renderer } from "./renderer.js";
import { Viewer } from "./viewer.js";

const SEND_INTERVAL_MS = 50;
/** Margen sobre el cooldown del servidor para que el jitter no se coma golpes. */
const COOLDOWN_MARGIN_MS = 25;
const KNOCKBACK_MS = 270;
const SIT_MS = 170;
/** El visor aguanta un poco más allá del alcance para no parpadear en el límite. */
const VIEW_LEAVE_FACTOR = 1.15;
/** Si el servidor no confirma la transmisión en este tiempo, se deja de capturar. */
const STREAM_CONFIRM_MS = 2000;
/** Los golpes y los asientos en los que no participas suenan más bajo. */
const OTHERS_GAIN = 0.6;

export class Room {
  #abort = new AbortController();
  #players = new Map();
  #effects = new Effects();
  #velocity = { x: 0, y: 0 };
  #lastSent = { x: 0, y: 0, facingX: 0, facingY: 0, at: 0 };
  #lastPunch = -Infinity;
  #sharePending = false; // El selector del sistema está abierto
  #running = true;
  #lastFrame = performance.now();

  /** @param {(reason: Error | null) => void} onExit `reason` es null si saliste tú. */
  constructor({ welcome, connection, token, onExit }) {
    const now = performance.now();
    this.connection = connection;
    this.onExit = onExit;
    this.world = welcome.world;
    this.maxUsers = welcome.hub.max_users;
    for (const view of welcome.players) this.#players.set(view.user_id, new Player(view, now));
    this.self = this.#players.get(welcome.self_id);
    this.self.accent = COLORS.amber;

    const { signal } = this.#abort;
    const canvas = $("#room-canvas");
    this.chat = new ChatPanel({
      signal,
      onSend: (text) => this.connection.send({ type: "CHAT_MESSAGE", text }),
      onFocus: () => this.input.release(), // Si ibas andando, te paras.
    });
    this.renderer = new Renderer(canvas, this.world, { inset: () => this.chat.inset });
    this.input = new Input({
      canvas,
      onInteract: () => this.#runInteraction("E"),
      onView: () => this.#runInteraction("F"),
      onCancel: () => (this.viewer.userId ? this.viewer.back() : this.chat.close()),
      onPunch: (pointer) => this.#punch(pointer),
      onChat: () => this.chat.write(),
    });

    this.media = new MediaSession({
      hub: welcome.hub.name,
      token,
      events: {
        onChange: () => this.#updateHud(),
        onSpeakers: (ids) => this.#setSpeakers(ids),
        onShareEnded: () => this.#sendStreaming(false),
        onNotice: toast,
      },
    });
    this.people = new PeoplePanel({ media: this.media, selfId: welcome.self_id, signal });
    this.viewer = new Viewer({ media: this.media, signal });
    this.presence = new Presence({
      timeout: AFK_TIMEOUT_MS,
      // Quien comparte o mira una pantalla está presente aunque no toque nada.
      isBusy: () => this.self.isSpeaking || this.self.isStreaming || this.viewer.userId !== null,
      onChange: (isAway) => {
        this.#setAway(this.self, isAway);
        this.connection.send({ type: "AFK_STATE", is_afk: isAway });
      },
    });

    connection.onmessage = (message) => this.#receive(message);
    connection.onclose = (reason) => {
      this.#destroy();
      onExit(reason ?? new Error("Se perdió la conexión con el hub."));
    };

    $("#hud-name").textContent = welcome.hub.name;
    this.#bindHud();
    this.#playersChanged();
    this.media.connect();
    this.#sound("join", this.self);
    requestAnimationFrame((time) => this.#frame(time));
  }

  leave() {
    this.connection.close();
    this.#destroy();
    this.onExit(null);
  }

  #destroy() {
    this.#running = false;
    this.presence.destroy();
    this.viewer.close();
    this.media.leave();
    this.chat.destroy();
    this.people.destroy();
    this.input.destroy();
    sfx.rest();
    this.#abort.abort();
  }

  // --- Mensajes del servidor -------------------------------------------------

  #receive(message) {
    const now = performance.now();
    const player = this.#players.get(message.user_id);
    switch (message.type) {
      case "JOIN":
        this.#players.set(message.player.user_id, new Player(message.player, now));
        this.#playersChanged();
        this.#sound("join", this.#players.get(message.player.user_id));
        break;
      case "LEAVE":
        if (player) this.#sound("leave", player);
        this.#players.delete(message.user_id);
        if (this.viewer.userId === message.user_id) this.viewer.close();
        this.#playersChanged();
        break;
      case "MOVE":
        if (!player) break;
        player.pushSample(now, message.x, message.y);
        player.facing = { x: message.facing_x, y: message.facing_y };
        break;
      case "SIT":
      case "STAND":
        if (!player) break;
        player.seat = message.type === "SIT" ? message.seat : null;
        player.epoch = message.epoch;
        player.facing = { x: 0, y: 1 };
        player.slideTo(now, message.x, message.y, SIT_MS, 10);
        this.#stopIfSelf(player);
        this.#sound(message.type === "SIT" ? "sit" : "stand", player, player === this.self);
        break;
      case "PUNCH":
        this.#applyPunch(now, player, message);
        break;
      case "STREAM_STATE":
        if (!player) break;
        player.isStreaming = message.is_streaming;
        this.#stopIfSelf(player);
        if (message.is_streaming) this.#sound("live", player);
        else if (this.viewer.userId === player.id) this.viewer.close();
        this.#updateHud();
        break;
      case "CHAT_MESSAGE":
        if (player) this.#say(now, player, message.text);
        break;
      case "AFK_STATE":
        // El mío ya cambió aquí, sin esperar al servidor.
        if (player && player !== this.self) this.#setAway(player, message.is_afk);
        break;
      case "CORRECT":
        this.self.epoch = message.epoch;
        this.self.slideTo(now, message.x, message.y, 80);
        break;
      case "ERROR":
        if (!this.chat.reject(message.message)) console.warn(`${message.code}: ${message.message}`);
        break;
    }
  }

  #say(now, player, text) {
    const isSelf = player === this.self;
    player.say(text, now);
    this.chat.add({ userId: player.id, name: player.username, color: legible(player.accent), isSelf, text });
    if (isSelf) return;
    this.#sound("chat", player);
    this.viewer.wake(); // En cine, deja ver un momento cuántos hay sin leer.
  }

  #setAway(player, isAway) {
    player.isAfk = isAway;
    this.people.setAway(player.id, isAway);
  }

  /** Suena hacia el lado de la sala en el que ocurre. */
  #sound(name, player, isMine = true) {
    sfx.play(name, { pan: (player.x / this.world.width - 0.5) * 0.9, gain: isMine ? 1 : OTHERS_GAIN });
  }

  #applyPunch(now, attacker, { facing_x, facing_y, hit }) {
    if (attacker) {
      attacker.facing = { x: facing_x, y: facing_y };
      if (attacker !== this.self) attacker.punchedAt = now; // El propio ya se animó al pulsar.
    }
    const victim = hit && this.#players.get(hit.user_id);
    if (!victim) {
      if (attacker && attacker !== this.self) this.#sound("swing", attacker, false);
      return;
    }
    this.#sound("punch", victim, victim === this.self || attacker === this.self);
    victim.push = { x: hit.dir_x, y: hit.dir_y };
    this.#effects.impact(now, victim.x + hit.dir_x * 6, victim.y - 62, victim.push);
    victim.seat = null;
    victim.epoch = hit.epoch;
    victim.hurtAt = now;
    victim.stunnedUntil = now + hit.stun_ms;
    victim.slideTo(now, hit.x, hit.y, KNOCKBACK_MS, 16);
    this.#stopIfSelf(victim);
    if (victim === this.self) {
      this.viewer.close(); // Un golpe te saca de la pantalla, también en cine.
      this.#effects.shake(now);
    } else if (attacker === this.self) {
      this.#effects.shake(now, 0.4);
    }
  }

  #stopIfSelf(player) {
    if (player === this.self) this.#velocity = { x: 0, y: 0 };
  }

  // --- Tu personaje ----------------------------------------------------------

  #canAct(now) {
    const { seat, isStreaming, stunnedUntil, slide } = this.self;
    return seat === null && !isStreaming && !slide && now >= stunnedUntil;
  }

  #moveSelf(now, dt) {
    const self = this.self;
    if (!this.#canAct(now)) return;
    const direction = this.viewer.coversRoom ? { x: 0, y: 0 } : this.input.direction();
    const speed = this.world.move_speed;
    const k = 1 - Math.exp(-18 * dt);
    this.#velocity.x += (direction.x * speed - this.#velocity.x) * k;
    this.#velocity.y += (direction.y * speed - this.#velocity.y) * k;
    const idle = !direction.x && !direction.y;
    if (idle && Math.hypot(this.#velocity.x, this.#velocity.y) < 4) this.#velocity = { x: 0, y: 0 };
    if (!idle) self.facing = direction;

    const before = { x: self.x, y: self.y };
    Object.assign(self, sweep(this.world, self, this.#velocity.x * dt, this.#velocity.y * dt));
    self.animateWalk(Math.hypot(self.x - before.x, self.y - before.y) / dt, dt);
    if (now - this.#lastSent.at >= SEND_INTERVAL_MS) this.#sendMove(now);
  }

  #sendMove(now) {
    const { x, y, facing, epoch } = this.self;
    const last = this.#lastSent;
    if (x === last.x && y === last.y && facing.x === last.facingX && facing.y === last.facingY) return;
    this.#lastSent = { x, y, facingX: facing.x, facingY: facing.y, at: now };
    this.connection.send({ type: "MOVE", x, y, facing_x: facing.x, facing_y: facing.y, epoch });
  }

  #cooldownMs() {
    return this.world.punch_cooldown_ms + COOLDOWN_MARGIN_MS;
  }

  #punch(pointer) {
    if (this.chat.isWriting) return this.chat.rest(); // El primer clic solo vuelve a la sala.
    const now = performance.now();
    if (this.viewer.coversRoom || !this.#canAct(now) || now - this.#lastPunch < this.#cooldownMs()) return;
    if (pointer) {
      // Con el ratón se golpea hacia donde apunta el cursor (medido desde el torso).
      const target = this.renderer.toWorld(pointer.x, pointer.y);
      const [dx, dy] = [target.x - this.self.x, target.y - (this.self.y - 40)];
      const length = Math.hypot(dx, dy);
      if (length > 6) this.self.facing = { x: dx / length, y: dy / length };
    }
    this.#lastPunch = now;
    this.self.punchedAt = now;
    this.#sound("swing", this.self);
    this.#sendMove(now); // El servidor debe conocer la posición y dirección actuales.
    this.connection.send({ type: "PUNCH" });
  }

  // --- Interacciones contextuales ---------------------------------------------

  /** Acciones disponibles ahora mismo: { key, label, x, y, run }. */
  #interactions(now) {
    const self = this.self;
    if (self.isStreaming || self.slide || now < self.stunnedUntil) return [];

    const distance = (point) => Math.hypot(point.x - self.x, point.y - self.y);
    const nearest = (items) => items.sort((a, b) => a.distance - b.distance)[0];
    const screen = nearest(
      [...this.#players.values()]
        .filter((player) => player !== self && player.isStreaming && player.id !== this.viewer.userId)
        .map((player) => ({ player, distance: distance(player) }))
        .filter((item) => item.distance <= this.world.stream_view_range),
    );
    const view = screen && {
      label: "Ver pantalla",
      x: screen.player.x,
      y: screen.player.y - 176,
      distance: screen.distance,
      run: () => {
        this.input.release();
        this.viewer.open(screen.player);
      },
    };

    if (self.seat !== null) {
      const stand = {
        key: "E",
        label: "Levantarse",
        x: self.x,
        y: self.y + 42,
        run: () => this.connection.send({ type: "STAND" }),
      };
      return view ? [stand, { ...view, key: "F" }] : [stand];
    }

    const taken = new Set([...this.#players.values()].map((player) => player.seat));
    const seat = nearest(
      this.world.seats
        .map((point, index) => ({ point, index, distance: distance(point) }))
        .filter((item) => !taken.has(item.index) && item.distance <= this.world.sit_range),
    );
    const sit = seat && {
      label: "Sentarse",
      x: seat.point.x,
      y: seat.point.y - 112,
      distance: seat.distance,
      run: () => {
        this.#sendMove(performance.now());
        this.connection.send({ type: "SIT", seat: seat.index });
      },
    };
    const options = [sit, view].filter(Boolean).sort((a, b) => a.distance - b.distance);
    return options.map((option, i) => ({ ...option, key: i === 0 ? "E" : "F" }));
  }

  #runInteraction(key) {
    if (this.viewer.coversRoom) return this.viewer.close();
    this.#interactions(performance.now()).find((action) => action.key === key)?.run();
  }

  // --- HUD y visor -------------------------------------------------------------

  #bindHud() {
    const { signal } = this.#abort;
    const button = (id, action) =>
      $(id).addEventListener("click", (event) => {
        event.currentTarget.blur(); // Que Espacio vuelva a golpear y no pulse el botón.
        action();
      }, { signal });
    button("#hud-leave", () => this.leave());
    button("#hud-mic", () => this.media.toggleMic());
    button("#hud-deafen", () => this.media.toggleDeafen());
    button("#hud-share", () => this.#toggleShare());
    button("#hud-share-audio", () => this.media.toggleShareAudio());
    button("#hud-sfx", () => {
      sfx.setMuted(!sfx.muted);
      this.#sound("chat", this.self); // Al activarlos, una muestra de cómo suenan.
      this.#updateHud();
    });
  }

  async #toggleShare() {
    if (this.self.isStreaming) {
      this.media.stopShare();
      this.#sendStreaming(false);
      return;
    }
    this.#sharePending = true;
    this.#updateHud();
    try {
      // Primero la captura (el selector exige el gesto del clic) y publicarla;
      // solo entonces se avisa al servidor.
      if (!(await this.media.startShare()) || !this.#running) return;
      this.#sendMove(performance.now());
      this.#sendStreaming(true);
      setTimeout(() => {
        // El servidor puede rechazarlo, p. ej. si te acaban de golpear.
        if (!this.#running || this.self.isStreaming) return;
        this.media.stopShare();
      }, STREAM_CONFIRM_MS);
    } catch (error) {
      console.warn(error, error.cause ?? "");
      if (this.#running) toast(error.message);
    } finally {
      this.#sharePending = false;
      if (this.#running) this.#updateHud();
    }
  }

  #sendStreaming(isStreaming) {
    this.connection.send({ type: "STREAM_STATE", is_streaming: isStreaming });
  }

  #setSpeakers(ids) {
    if (this.self.isSpeaking || ids.has(this.self.id)) this.presence.touch(); // Hablar es estar.
    for (const player of this.#players.values()) player.isSpeaking = ids.has(player.id);
    this.people.setSpeakers(ids);
  }

  #playersChanged() {
    this.people.setPlayers([...this.#players.values()]);
    this.#updateHud();
  }

  #updateHud() {
    $("#hud-count").textContent = `${this.#players.size}/${this.maxUsers}`;
    const { isStreaming } = this.self;
    const share = $("#hud-share");
    share.disabled = this.#sharePending;
    share.classList.toggle("active", isStreaming);
    share.setAttribute("aria-pressed", String(isStreaming));
    $("span", share).textContent = isStreaming ? "Dejar de compartir" : "Compartir pantalla";

    const { status, micMuted, micPending, deafened, shareAudio, hasSharedAudio } = this.media;
    const audible = isStreaming ? hasSharedAudio && shareAudio : shareAudio;
    const shareSound = $("#hud-share-audio");
    shareSound.disabled = this.#sharePending || (isStreaming && !hasSharedAudio);
    shareSound.setAttribute("aria-pressed", String(audible));
    $(".wide", shareSound).textContent = !isStreaming ? "Incluir audio" : audible ? "Con audio" : "Sin audio";
    shareSound.title = !isStreaming
      ? "Compartir también lo que suena en esa pantalla"
      : !hasSharedAudio
        ? "Esta pantalla se comparte sin audio"
        : audible ? "Dejar de enviar el audio de la pantalla" : "Volver a enviar el audio de la pantalla";
    shareSound.setAttribute("aria-label", `Incluir audio: ${shareSound.title}`);

    this.#hudButton("#hud-sfx", {
      icon: sfx.muted ? "sound-off" : "sound",
      pressed: sfx.muted,
      disabled: false,
      label: sfx.muted ? "Activar los efectos de sonido" : "Silenciar los efectos de sonido",
    });
    const ready = status === "ready";
    const unavailable = { off: "Voz desactivada en este servidor", connecting: "Conectando la voz…" }[status];
    this.#hudButton("#hud-mic", {
      icon: ready && !micMuted && !micPending ? "mic" : "mic-off",
      pressed: ready && micMuted,
      disabled: Boolean(unavailable) || micPending,
      label: unavailable ?? (micPending ? "Esperando permiso del micrófono…" : status === "failed" ? "Reintentar la voz" : micMuted ? "Activar micrófono" : "Silenciar micrófono"),
    });
    this.#hudButton("#hud-deafen", {
      icon: ready && deafened ? "headphones-off" : "headphones",
      pressed: ready && deafened,
      disabled: !ready,
      label: unavailable ?? (deafened ? "Volver a oír" : "Dejar de oír a todos"),
    });
    this.people.refresh();
    this.viewer.refresh();
  }

  #hudButton(id, { icon, pressed, disabled, label }) {
    const button = $(id);
    $("use", button).setAttribute("href", `#i-${icon}`);
    button.setAttribute("aria-pressed", String(pressed));
    button.disabled = disabled;
    button.title = label;
    button.setAttribute("aria-label", label);
  }

  /** Con la ventana compacta puedes irte andando: lejos de su pantalla, se cierra. */
  #leaveViewerIfFar() {
    const streamer = this.#players.get(this.viewer.userId);
    if (!streamer) return;
    const distance = Math.hypot(streamer.x - this.self.x, streamer.y - this.self.y);
    if (distance > this.world.stream_view_range * VIEW_LEAVE_FACTOR) this.viewer.close();
  }

  // --- Bucle --------------------------------------------------------------------

  #frame() {
    if (!this.#running) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.#lastFrame) / 1000));
    this.#lastFrame = now;

    this.#moveSelf(now, dt);
    const players = [...this.#players.values()];
    for (const player of players) player.update(now, dt, player === this.self);
    this.self.screen = this.media.localScreen;
    this.#leaveViewerIfFar();

    if (!this.viewer.hidesRoom) {
      this.renderer.draw({
        now,
        players,
        self: this.self,
        camera: this.#effects.cameraOffset(now),
        cooldown: Math.min(1, (now - this.#lastPunch) / this.#cooldownMs()),
        prompts: this.viewer.coversRoom ? [] : this.#interactions(now),
        effects: this.#effects,
      });
    }
    requestAnimationFrame(() => this.#frame());
  }
}
