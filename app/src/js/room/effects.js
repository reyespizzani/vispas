// Efectos efímeros: destello de impacto, partículas y sacudida de cámara.
import { COLORS } from "../draw/palette.js";

const IMPACT_MS = 380;
const SHAKE_MS = 280;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export class Effects {
  #impacts = [];
  #shakeAt = -Infinity;

  impact(now, x, y, direction) {
    const base = Math.atan2(direction.y, direction.x);
    const sparks = Array.from({ length: 9 }, () => ({
      angle: base + (Math.random() - 0.5) * 2.4,
      distance: 26 + Math.random() * 34,
      size: 2.5 + Math.random() * 3,
    }));
    this.#impacts.push({ at: now, x, y, sparks, tilt: Math.random() });
  }

  shake(now) {
    this.#shakeAt = now;
  }

  cameraOffset(now) {
    const t = (now - this.#shakeAt) / SHAKE_MS;
    if (t >= 1 || reducedMotion.matches) return { x: 0, y: 0 };
    const strength = (1 - t) ** 2 * 9;
    return { x: Math.sin(now * 0.09) * strength, y: Math.cos(now * 0.12) * strength * 0.7 };
  }

  draw(ctx, now) {
    this.#impacts = this.#impacts.filter((impact) => now - impact.at < IMPACT_MS);
    for (const { at, x, y, sparks, tilt } of this.#impacts) {
      const t = (now - at) / IMPACT_MS;
      const out = 1 - (1 - t) ** 3;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = 1 - t ** 2;

      ctx.beginPath();
      ctx.arc(0, 0, 10 + out * 34, 0, Math.PI * 2);
      ctx.strokeStyle = COLORS.cream;
      ctx.lineWidth = 5 * (1 - t);
      ctx.stroke();

      const size = 22 * Math.max(0, 1 - t * 1.6);
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const angle = tilt + (i / 16) * Math.PI * 2;
        const radius = i % 2 ? size * 0.5 : size;
        ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      ctx.closePath();
      ctx.fillStyle = COLORS.mustard;
      ctx.fill();

      for (const spark of sparks) {
        ctx.beginPath();
        const reach = spark.distance * out;
        ctx.arc(
          Math.cos(spark.angle) * reach,
          Math.sin(spark.angle) * reach,
          spark.size * (1 - t),
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = spark.size > 4 ? COLORS.terracotta : COLORS.cream;
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
