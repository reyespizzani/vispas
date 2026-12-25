// Cabeza-pantalla: monitor tallado, imagen con líneas de barrido y etiqueta LIVE.
import { hull } from "./facets.js";
import { COLORS, FONT, alpha, mix, polygon } from "./palette.js";

const GLASS = [0.72, 0.5, 0.28, 0, -0.35].map((k) =>
  k >= 0 ? mix(COLORS.cyan, "#0E1B33", k) : mix(COLORS.cyan, COLORS.cream, -k));

/**
 * Patrón geométrico animado, dibujado en (0,0)-(w,h): un mosaico de triángulos que una onda
 * recorre en diagonal. Lo muestran las pantallas cuyo vídeo no se está recibiendo.
 */
export function drawScreenContent(ctx, w, h, time) {
  const rows = 4;
  const size = h / rows;
  const columns = Math.ceil(w / size);
  const left = (w - columns * size) / 2;
  ctx.fillStyle = GLASS[1];
  ctx.fillRect(0, 0, w, h);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const [x, y] = [left + column * size, row * size];
      const flip = (row + column) % 2 === 0;
      for (const half of [0, 1]) {
        const wave = Math.sin(time * 1.7 - (column + row * 0.8 + half * 0.5) * 0.85);
        const tone = Math.min(4, Math.floor(((wave + 1) / 2) * 5));
        const corner = half ? [x + size, y + size] : [x, y];
        const points = flip
          ? [...corner, x + size, y, x, y + size]
          : [half ? x : x + size, half ? y + size : y, x, y, x + size, y + size];
        polygon(ctx, points, GLASS[tone]);
      }
    }
  }
  // Un único acento que salta de casilla en casilla.
  const beat = Math.floor(time * 0.9);
  const [column, row] = [(beat * 5 + 2) % columns, (beat * 3 + 1) % rows];
  const [x, y] = [left + column * size, row * size];
  polygon(ctx, [x, y + size, x + size, y + size, x + size, y], COLORS.ember);
}

/** Dibuja el fotograma actual cubriendo (0,0)-(w,h), recortando lo que sobre. */
function drawVideoFrame(ctx, video, w, h) {
  const scale = Math.max(w / video.videoWidth, h / video.videoHeight);
  const [sw, sh] = [w / scale, h / scale];
  const [sx, sy] = [(video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2];
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
}

// --- Monitor ----------------------------------------------------------------------------------

/** Silueta con dos esquinas opuestas cortadas: `[x, z]` en el sentido de las agujas. */
const cut = (w, top, bottom, corner) => [
  [-w + corner, top], [w, top], [w, bottom + corner], [w - corner, bottom], [-w, bottom], [-w, top - corner],
];
const FRAME = cut(24.5, 36, 3, 7);
const PANEL = cut(21.8, 33.4, 5.6, 5.9);
const FACE = 7;

export const MONITOR = hull(
  [
    ...FRAME.map(([x, z]) => [x, FACE, z]),
    ...FRAME.map(([x, z]) => [x * 0.97, FACE - 4.6, (z - 19.5) * 0.97 + 19.5]),
    ...cut(13, 28, 10, 5).map(([x, z]) => [x, -10, z]),
  ],
  "case",
);
export const MONITOR_STEM = hull(
  [[-3.4, -3, -5], [3.4, -3, -5], [-3.4, 3, -5], [3.4, 3, -5], [-6, -3, 5], [6, -3, 5], [-6, 4, 5], [6, 4, 5]],
  "case",
);

/**
 * Contenido de la pantalla y etiqueta. `place([x, y, z])` lleva un punto del monitor a la
 * pantalla; como la proyección es ortográfica, basta una transformación afín.
 */
export function drawPanel(ctx, place, time, video) {
  const [left, right, top, bottom] = [-21.8, 21.8, 33.4, 5.6];
  const [w, h] = [right - left, top - bottom];
  const at = (x, z) => place([x, FACE + 0.1, z]);
  const origin = at(left, top);
  const across = at(right, top);
  const down = at(left, bottom);

  ctx.save();
  ctx.beginPath();
  PANEL.forEach(([x, z], i) => (i ? ctx.lineTo(...at(x, z)) : ctx.moveTo(...at(x, z))));
  ctx.closePath();
  ctx.clip();
  ctx.transform(
    (across[0] - origin[0]) / w, (across[1] - origin[1]) / w,
    (down[0] - origin[0]) / h, (down[1] - origin[1]) / h,
    origin[0], origin[1],
  );
  if (video?.videoWidth) drawVideoFrame(ctx, video, w, h);
  else drawScreenContent(ctx, w, h, time);
  // Líneas de barrido y un reflejo en diagonal.
  ctx.fillStyle = alpha("#0B1424", 0.2);
  for (let y = 0.6; y < h; y += 2.4) ctx.fillRect(0, y, w, 0.8);
  polygon(ctx, [w * 0.62, 0, w * 0.8, 0, w * 0.44, h, w * 0.26, h], alpha(COLORS.cream, 0.13));
  ctx.restore();
}

/** Etiqueta con la esquina cortada, siempre de frente para que se lea. */
export function drawLiveTag(ctx, [x, y], time) {
  const [w, h] = [27, 11];
  const left = x - w + 6;
  const top = y - h + 2;
  const plate = (dx, dy) => [
    left + dx, top + dy, left + w + dx, top + dy, left + w + dx, top + h - 3.4 + dy,
    left + w - 3.4 + dx, top + h + dy, left + dx, top + h + dy,
  ];
  polygon(ctx, plate(1.8, 1.8), COLORS.shadow);
  polygon(ctx, plate(0, 0), COLORS.cyan);
  const lit = Math.sin(time * 4) > -0.4;
  polygon(ctx, [left + 3.4, top + 2.8, left + 7.4, top + 5.5, left + 3.4, top + 8.2], lit ? COLORS.abyss : alpha(COLORS.abyss, 0.35));
  ctx.fillStyle = COLORS.abyss;
  ctx.font = `700 8px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("LIVE", left + 9.2, top + h / 2 + 0.5);
}
