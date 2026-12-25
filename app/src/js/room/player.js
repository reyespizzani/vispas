// Un jugador en pantalla: posición interpolada, animaciones y estado visible.
import { Figure } from "../draw/character.js";

/** Los demás se dibujan con este retraso, para tener siempre dos muestras que interpolar. */
const INTERPOLATION_MS = 110;
const SAMPLE_GAP_MS = 60;
const PUNCH_ANIMATION_MS = 340;
const HURT_MS = 520;
/** Se duerme poco a poco y despierta de golpe. */
const DOZE_RATE = 2.6;
const WAKE_RATE = 14;

const easeOut = (t) => 1 - (1 - t) ** 3;
const approach = (rate, dt) => 1 - Math.exp(-rate * dt);

export class Player {
  constructor(view, now) {
    this.id = view.user_id;
    this.username = view.username;
    this.appearance = view.appearance;
    this.accent = view.appearance.outfit_color; // Su color en el chat.
    this.x = view.x;
    this.y = view.y;
    this.facing = { x: view.facing_x, y: view.facing_y };
    this.figure = new Figure(view.appearance); // Suaviza el giro y arrastra pelo y ropa.
    this.seat = view.seat;
    this.isStreaming = view.is_streaming;
    this.isAfk = view.is_afk === true;
    this.epoch = view.epoch;
    this.samples = [{ t: now, x: view.x, y: view.y }];
    this.slide = null; // desplazamiento impuesto: golpe, sentarse, levantarse
    this.hop = 0;
    this.moving = 0;
    this.walkPhase = 0;
    this.punchedAt = -Infinity;
    this.hurtAt = -Infinity;
    this.push = { x: 0, y: 0 }; // hacia dónde lo lanzó el último golpe
    this.stunnedUntil = 0;
    this.isSpeaking = false;
    this.voice = 0; // `isSpeaking` suavizado, 0..1
    this.doze = Number(this.isAfk); // `isAfk` suavizado, 0..1
    this.screen = null; // <video> para la cabeza-pantalla, si lo hay
    this.bubble = null; // { text, at }: lo último que escribió, mientras flota sobre su cabeza
  }

  say(text, now) {
    this.bubble = { text, at: now };
  }

  /** Nueva posición recibida del servidor (solo jugadores remotos). */
  pushSample(now, x, y) {
    const last = this.samples.at(-1);
    // Tras una pausa, la última posición sigue siendo válida hasta justo antes de ahora.
    if (now - last.t > SAMPLE_GAP_MS * 2) {
      this.samples.push({ t: now - SAMPLE_GAP_MS, x: last.x, y: last.y });
    }
    this.samples.push({ t: Math.max(now, this.samples.at(-1).t + 1), x, y });
    if (this.samples.length > 40) this.samples.splice(0, 20);
  }

  /** Lleva al jugador a una posición impuesta por el servidor. `hop` es la altura del salto. */
  slideTo(now, x, y, duration, hop = 0) {
    this.slide = { from: { x: this.x, y: this.y }, to: { x, y }, start: now, duration, hop };
    this.samples = [{ t: now + duration, x, y }];
  }

  update(now, dt, isSelf) {
    const before = { x: this.x, y: this.y };
    if (this.slide) this.#advanceSlide(now);
    else if (!isSelf) this.#interpolate(now - INTERPOLATION_MS);

    if (!isSelf || this.slide) {
      const speed = Math.hypot(this.x - before.x, this.y - before.y) / Math.max(dt, 1e-3);
      this.animateWalk(this.slide ? 0 : speed, dt);
    }
    this.voice += (Number(this.isSpeaking) - this.voice) * approach(10, dt);
    this.doze += (Number(this.isAfk) - this.doze) * approach(this.isAfk ? DOZE_RATE : WAKE_RATE, dt);
    this.figure.animate(dt, this.pose(now));
  }

  animateWalk(speed, dt) {
    this.moving += (Math.min(1, speed / 140) - this.moving) * approach(16, dt);
    this.walkPhase += speed * dt * 0.058;
  }

  #advanceSlide(now) {
    const { from, to, start, duration, hop } = this.slide;
    const t = Math.min(1, (now - start) / duration);
    const k = easeOut(t);
    this.x = from.x + (to.x - from.x) * k;
    this.y = from.y + (to.y - from.y) * k;
    this.hop = Math.sin(t * Math.PI) * hop;
    if (t >= 1) this.slide = null;
  }

  #interpolate(at) {
    const samples = this.samples;
    while (samples.length > 1 && samples[1].t <= at) samples.shift();
    const [a, b] = samples;
    const k = b ? Math.min(1, Math.max(0, (at - a.t) / (b.t - a.t))) : 0;
    this.x = b ? a.x + (b.x - a.x) * k : a.x;
    this.y = b ? a.y + (b.y - a.y) * k : a.y;
  }

  /** Estado que entiende `Figure`. */
  pose(now) {
    return {
      x: this.x,
      y: this.y,
      hop: this.hop,
      facing: this.facing,
      walkPhase: this.walkPhase,
      moving: this.moving,
      seated: this.seat !== null,
      punch: Math.min(1, (now - this.punchedAt) / PUNCH_ANIMATION_MS),
      hurt: Math.max(0, 1 - (now - this.hurtAt) / HURT_MS),
      push: this.push,
      streaming: this.isStreaming,
      screen: this.screen,
      voice: this.voice,
      doze: this.doze,
      time: now / 1000,
    };
  }
}
