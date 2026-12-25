// Atmósfera: grano de papel y viñeta. Quitan el aire de vector plástico a toda la app.
import { COLORS, alpha } from "./palette.js";

/** Mosaico de grano: motas claras y oscuras muy tenues, más alguna fibra suelta. */
function grainTile(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  // Generador fijo: el papel es siempre el mismo.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < image.data.length; i += 4) {
    const value = random() + random() - 1; // Triangular: casi todo cerca de cero.
    const [r, g, b] = value > 0 ? [244, 235, 221] : [17, 22, 34];
    image.data.set([r, g, b, Math.abs(value) * 26], i);
  }
  ctx.putImageData(image, 0, 0);
  for (let i = 0; i < size / 5; i++) {
    ctx.save();
    ctx.translate(random() * size, random() * size);
    ctx.rotate(random() * Math.PI);
    ctx.fillStyle = alpha(i % 2 ? COLORS.cream : COLORS.abyss, 0.05);
    ctx.fillRect(0, 0, 4 + random() * 9, 1);
    ctx.restore();
  }
  return canvas;
}

/** Deja el grano en `--grain`; styles.css lo extiende sobre toda la ventana. */
export function spreadGrain() {
  document.documentElement.style.setProperty("--grain", `url(${grainTile(256).toDataURL()})`);
}

/** Viñeta suave hacia la pizarra, para pintar una vez en una capa. */
export function paintVignette(ctx, width, height) {
  const radius = Math.hypot(width, height) / 2;
  const fade = ctx.createRadialGradient(width / 2, height * 0.52, radius * 0.45, width / 2, height * 0.52, radius);
  fade.addColorStop(0, alpha(COLORS.abyss, 0));
  fade.addColorStop(0.6, alpha(COLORS.abyss, 0.16));
  fade.addColorStop(1, alpha(COLORS.abyss, 0.62));
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, height);
}
