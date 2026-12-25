// Efectos efímeros: estallido de impacto en cuñas y sacudida de cámara.
import { COLORS, polygon } from "../draw/palette.js";

const IMPACT_MS = 430;
const SHAKE_MS = 260;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const easeOut = (t) => 1 - (1 - t) ** 3;

export class Effects {
  #impacts = [];
  #shake = { at: -Infinity, strength: 0 };

  /** Golpe en (x, y) hacia `direction`: el estallido se estira en ese sentido. */
  impact(now, x, y, direction) {
    const heading = Math.atan2(direction.y, direction.x);
    const spikes = Array.from({ length: 11 }, (_, i) => ({
      angle: (i / 11) * Math.PI * 2 + (Math.random() - 0.5) * 0.3,
      reach: 0.72 + Math.random() * 0.5,
    }));
    // Líneas de impacto: en abanico hacia delante y dos a los lados, sin tapar a quien golpea.
    const lines = Array.from({ length: 9 }, (_, i) => ({
      angle: (i < 7 ? (i / 6 - 0.5) * 1.9 : (i - 7.5) * 3.7) + (Math.random() - 0.5) * 0.16,
      start: 24 + Math.random() * 8,
      length: (i < 7 ? 30 : 15) + Math.random() * 20,
      width: 3 + Math.random() * 3,
      color: [COLORS.cream, COLORS.vermilion, COLORS.ember][i % 3],
    }));
    this.#impacts.push({ at: now, x, y, heading, spikes, lines });
  }

  shake(now, strength = 1) {
    this.#shake = { at: now, strength };
  }

  cameraOffset(now) {
    const t = (now - this.#shake.at) / SHAKE_MS;
    if (t >= 1 || reducedMotion.matches) return { x: 0, y: 0 };
    const amount = (1 - t) ** 2 * 8 * this.#shake.strength;
    return { x: Math.sin(now * 0.09) * amount, y: Math.cos(now * 0.12) * amount * 0.7 };
  }

  draw(ctx, now) {
    this.#impacts = this.#impacts.filter((impact) => now - impact.at < IMPACT_MS);
    for (const { at, x, y, heading, spikes, lines } of this.#impacts) {
      const t = (now - at) / IMPACT_MS;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(heading);

      // Cuñas que salen disparadas y se afilan hasta desaparecer.
      const out = easeOut(Math.min(1, t * 1.25));
      for (const { angle, start, length, width, color } of lines) {
        ctx.save();
        ctx.rotate(angle);
        const from = start + out * 26;
        const to = from + length * (1 - t) ** 0.7;
        const half = width * (1 - t);
        polygon(ctx, [from, -half, to, 0, from, half, from - half * 1.4, 0], color);
        ctx.restore();
      }

      // Estrella de dos planos: crece de golpe y se vacía desde dentro.
      const size = 27 * (t < 0.16 ? 0.55 + (t / 0.16) * 0.6 : 1.15);
      const hollow = Math.max(0, (t - 0.2) / 0.6);
      if (hollow < 1) {
        const star = (scale) =>
          spikes.flatMap(({ angle, reach }, i) => {
            const next = angle + Math.PI / spikes.length;
            const stretch = 1 + Math.max(0, Math.cos(angle)) * 0.4;
            const [tip, valley] = [scale * reach * stretch, scale * (i % 2 ? 0.46 : 0.54)];
            return [[Math.cos(angle) * tip, Math.sin(angle) * tip], [Math.cos(next) * valley, Math.sin(next) * valley]];
          });
        const ring = (outer, inner, color) => {
          ctx.beginPath();
          outer.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
          ctx.closePath();
          [...inner].reverse().forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
        };
        const hole = star(size * hollow);
        ring(star(size), hole, COLORS.vermilion);
        if (hollow < 0.78) ring(star(size * 0.78), hole, COLORS.ember);
        if (hollow < 0.5) ring(star(size * 0.5), hole, COLORS.cream);
      }
      ctx.restore();
    }
  }
}
