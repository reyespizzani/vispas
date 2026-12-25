// Un jugador en pantalla: posición interpolada, animaciones y estado visible.

/** Los demás se dibujan con este retraso, para tener siempre dos muestras que interpolar. */
const INTERPOLATION_MS = 110;
const SAMPLE_GAP_MS = 60;
const PUNCH_ANIMATION_MS = 260;
const HURT_MS = 450;

const easeOut = (t) => 1 - (1 - t) ** 3;
const approach = (rate, dt) => 1 - Math.exp(-rate * dt);

export class Player {
  constructor(view, now) {
    this.id = view.user_id;
    this.username = view.username;
    this.appearance = view.appearance;
    this.x = view.x;
    this.y = view.y;
    this.facing = { x: view.facing_x, y: view.facing_y };
    this.look = { ...this.facing }; // `facing` suavizado para dibujar
    this.seat = view.seat;
    this.isStreaming = view.is_streaming;
    this.epoch = view.epoch;
    this.samples = [{ t: now, x: view.x, y: view.y }];
    this.slide = null; // desplazamiento impuesto: golpe, sentarse, levantarse
    this.hop = 0;
    this.moving = 0;
    this.walkPhase = 0;
    this.punchedAt = -Infinity;
    this.hurtAt = -Infinity;
    this.stunnedUntil = 0;
    this.isSpeaking = false;
    this.voice = 0; // `isSpeaking` suavizado, 0..1
    this.screen = null; // <video> para la cabeza-pantalla, si lo hay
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
    const k = approach(18, dt);
    this.look.x += (this.facing.x - this.look.x) * k;
    this.look.y += (this.facing.y - this.look.y) * k;
    this.voice += (Number(this.isSpeaking) - this.voice) * approach(10, dt);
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

  /** Estado que entiende `drawCharacter`. */
  pose(now) {
    const punch = (now - this.punchedAt) / PUNCH_ANIMATION_MS;
    return {
      facing: this.look,
      walkPhase: this.walkPhase,
      moving: this.moving,
      seated: this.seat !== null && !this.slide,
      punch: punch < 1 ? Math.sin(Math.sqrt(punch) * Math.PI) : 0,
      hurt: Math.max(0, 1 - (now - this.hurtAt) / HURT_MS),
      streaming: this.isStreaming,
      screen: this.screen,
      time: now / 1000,
    };
  }
}
