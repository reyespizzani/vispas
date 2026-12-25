// Efectos de sonido sintetizados con Web Audio, sin archivos. Son cortos, van por debajo de
// la voz y están afinados entre sí (la, mi y si), para que no molesten si coinciden.
import { load, save } from "./storage.js";

const LEVEL = 0.28;
/** El mismo efecto repetido antes de este tiempo suena como uno solo. */
const REPEAT_MS = 45;
/** Si el audio tarda más en arrancar, el sonido ya no viene a cuento. */
const STALE_MS = 400;

// --- Síntesis --------------------------------------------------------------------------

const TAIL = 0.012;

/** Volumen que sube en `attack`, cae 40 dB hasta `length` y termina en cero, sin chasquido. */
function envelope(ctx, at, { gain, attack, length }) {
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(gain, at + attack);
  amp.gain.exponentialRampToValueAtTime(gain / 100, at + length);
  amp.gain.linearRampToValueAtTime(0, at + length + TAIL);
  return amp;
}

/** Nota que se desliza de `from` a `to` hercios. */
function tone(ctx, out, at, { type = "sine", from, to = from, gain, attack = 0.004, length }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length * 0.8);
  osc.connect(envelope(ctx, at, { gain, attack, length })).connect(out);
  osc.start(at);
  osc.stop(at + length + TAIL);
}

const noises = new WeakMap();
function noise(ctx) {
  if (!noises.has(ctx)) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    noises.set(ctx, buffer);
  }
  return noises.get(ctx);
}

/** Soplo: ruido por un filtro que barre de `from` a `to` hercios. */
function breath(ctx, out, at, { filter = "bandpass", q = 0.9, from, to, gain, attack = 0.002, length }) {
  const source = ctx.createBufferSource();
  source.buffer = noise(ctx);
  const band = ctx.createBiquadFilter();
  band.type = filter;
  band.Q.value = q;
  band.frequency.setValueAtTime(from, at);
  band.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(band).connect(envelope(ctx, at, { gain, attack, length })).connect(out);
  source.start(at, Math.random() * 0.1, length + TAIL);
}

const [A4, B4, E5, B5, E6] = [440, 493.88, 659.25, 987.77, 1318.51];

/** Cada efecto recibe el contexto, dónde conectarse y cuándo empezar. */
export const SOUNDS = {
  /** Bonk: un cuerpo grave que cae, un nudillo de madera y el chasquido del impacto. */
  punch(ctx, out, at) {
    tone(ctx, out, at, { from: 230, to: 70, gain: 0.62, attack: 0.002, length: 0.2 });
    tone(ctx, out, at, { type: "triangle", from: 560, to: 310, gain: 0.3, attack: 0.001, length: 0.08 });
    breath(ctx, out, at, { filter: "lowpass", from: 2400, to: 320, gain: 0.3, attack: 0.001, length: 0.05 });
  },
  /** Golpe al aire: solo el roce del brazo. */
  swing(ctx, out, at) {
    breath(ctx, out, at, { from: 520, to: 1500, gain: 0.34, attack: 0.05, length: 0.15 });
  },
  /** El soplo baja y termina en el cojín. */
  sit(ctx, out, at) {
    breath(ctx, out, at, { from: 1100, to: 280, gain: 0.4, attack: 0.05, length: 0.2 });
    tone(ctx, out, at + 0.09, { from: 240, to: 124, gain: 0.3, attack: 0.006, length: 0.14 });
  },
  stand(ctx, out, at) {
    breath(ctx, out, at, { from: 320, to: 1200, gain: 0.4, attack: 0.06, length: 0.18 });
    tone(ctx, out, at, { from: 165, to: 330, gain: 0.3, attack: 0.006, length: 0.11 });
  },
  join(ctx, out, at) {
    chime(ctx, out, at, E5);
    chime(ctx, out, at + 0.095, B5);
  },
  leave(ctx, out, at) {
    chime(ctx, out, at, E5);
    chime(ctx, out, at + 0.095, B4);
  },
  chat(ctx, out, at) {
    tone(ctx, out, at, { from: E6, to: E6 * 1.06, gain: 0.21, attack: 0.002, length: 0.09 });
    tone(ctx, out, at, { type: "triangle", from: E5, gain: 0.09, attack: 0.002, length: 0.07 });
  },
  /** Empieza una pantalla: dos notas que se abren a la vez. */
  live(ctx, out, at) {
    for (const [note, late] of [[A4, 0], [E5, 0.06]]) {
      tone(ctx, out, at + late, { from: note, gain: 0.12, attack: 0.03, length: 0.75 });
      tone(ctx, out, at + late, { type: "triangle", from: note * 2, gain: 0.025, attack: 0.03, length: 0.45 });
    }
  },
};

/** Nota de campana suave: la fundamental y un armónico que se va antes. */
function chime(ctx, out, at, note) {
  tone(ctx, out, at, { from: note, gain: 0.14, attack: 0.008, length: 0.36 });
  tone(ctx, out, at, { from: note * 2, gain: 0.03, attack: 0.004, length: 0.16 });
}

/** Salida común. El limitador no toca un efecto suelto: frena los picos si suenan muchos a la vez. */
export function mixer(ctx) {
  const level = ctx.createGain();
  level.gain.value = LEVEL;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 4;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  level.connect(limiter).connect(ctx.destination);
  return level;
}

// --- Reproducción --------------------------------------------------------------------------

class Sfx {
  #ctx = null;
  #out = null;
  #last = new Map(); // nombre -> cuándo sonó
  muted = load("sfx_muted") === true;

  setMuted(muted) {
    this.muted = muted;
    save("sfx_muted", muted);
  }

  /** `gain` 0..1 y `pan` de -1 (izquierda) a 1 (derecha). Nunca falla: sin audio, no suena. */
  async play(name, { gain = 1, pan = 0 } = {}) {
    const asked = performance.now();
    if (this.muted || asked - (this.#last.get(name) ?? -Infinity) < REPEAT_MS) return;
    this.#last.set(name, asked);
    try {
      if (!this.#ctx) {
        this.#ctx = new AudioContext({ latencyHint: "interactive" });
        this.#out = mixer(this.#ctx);
      }
      if (this.#ctx.state !== "running") await this.#ctx.resume();
      if (performance.now() - asked > STALE_MS) return;
      const level = this.#ctx.createGain();
      level.gain.value = gain;
      const side = this.#ctx.createStereoPanner();
      side.pan.value = pan;
      level.connect(side).connect(this.#out);
      SOUNDS[name](this.#ctx, level, this.#ctx.currentTime + 0.003);
    } catch (error) {
      console.warn("Efectos de sonido:", error);
    }
  }

  /** Fuera de la sala no suena nada: se suelta la salida de audio. */
  rest() {
    this.#ctx?.suspend().catch(() => {});
  }
}

export const sfx = new Sfx();
