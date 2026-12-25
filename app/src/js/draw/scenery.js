// Decorado: estudio del creador, sala y rincón del sillón. Todo se pinta una sola vez en capas
// estáticas (ver room/renderer.js, lobby.js y cover.js).
import { SHADOW, traceShape } from "./facets.js";
import { COLORS, alpha, mix, polygon } from "./palette.js";

// --- Estudio del creador de personaje ---------------------------------------------------------

/** Pedestal visto desde arriba, en unidades del personaje; los pies están en (0, 0). */
const PEDESTAL = [[-34, -3], [-20, -12], [16, -13], [36, -4], [31, 9], [8, 15], [-24, 11]];
const PEDESTAL_HEIGHT = 9;

/** Pinta una sombra partida en el borde: sobre el pedestal y, más abajo, sobre el suelo. */
export function drawPedestalShadow(ctx, figure) {
  const drop = { x: PEDESTAL_HEIGHT * SHADOW.x, y: PEDESTAL_HEIGHT * (1 + SHADOW.y) };
  // El pedestal entero, con su canto, tapa la parte que cae al suelo.
  const block = [PEDESTAL[0], PEDESTAL[1], PEDESTAL[2], PEDESTAL[3], ...[3, 4, 5, 6, 0].map((i) => [PEDESTAL[i][0], PEDESTAL[i][1] + PEDESTAL_HEIGHT])];
  for (const [region, at] of [[block, drop], [PEDESTAL, { x: 0, y: 0 }]]) {
    ctx.save();
    ctx.beginPath();
    if (region === block) ctx.rect(-400, -300, 800, 600);
    traceShape(ctx, region);
    ctx.clip("evenodd");
    ctx.beginPath();
    figure.traceShadow(ctx, at);
    ctx.fillStyle = SHADOW.fill;
    ctx.fill();
    ctx.restore();
  }
}

export function drawStudio(ctx, w, h, feet) {
  const floor = feet.y - 26 * feet.scale * 0.4;
  polygon(ctx, [0, 0, w, 0, w, h, 0, h], COLORS.slate);
  // Pared en planos.
  polygon(ctx, [w * 0.7, 0, w, 0, w, h, w * 0.86, h], "#161D2C");
  polygon(ctx, [0, h * 0.3, w * 0.2, 0, 0, 0], "#202A3F");
  // Luz de ventana sobre la pared: el fondo claro contra el que se recorta el personaje.
  // Empieza siempre por debajo del título.
  const top = Math.max(h * 0.085, 60);
  const rise = w * 0.075;
  polygon(ctx, [w * 0.17, top, w * 0.76, top - rise, w * 0.9, floor, w * 0.12, floor], COLORS.wood);
  polygon(ctx, [w * 0.17, top, w * 0.5, top - rise * 0.56, w * 0.3, floor, w * 0.12, floor], COLORS.woodLight);
  polygon(ctx, [w * 0.76, top - rise, w * 0.9, floor, w * 0.7, floor], mix(COLORS.wood, COLORS.woodDark, 0.55));
  // Suelo.
  polygon(ctx, [0, floor, w, floor, w, h, 0, h], "#253047");
  polygon(ctx, [w * 0.12, floor, w * 0.9, floor, w * 1.2, h, w * 0.3, h], "#2F3C57");
  polygon(ctx, [0, floor, w * 0.12, floor, w * 0.02, h, 0, h], "#1E283C");

  ctx.save();
  ctx.translate(feet.x, feet.y);
  ctx.scale(feet.scale, feet.scale);
  const H = PEDESTAL_HEIGHT;
  // Sombra del pedestal, cantos (cada uno con su luz) y tapa.
  const [dx, dy] = [H * SHADOW.x, H * SHADOW.y];
  polygon(ctx, [-34, -3 + H, 36, -4 + H, 36 + dx * 2.4, -4 + H + dy * 2.4, 31 + dx * 2.4, 9 + H + dy * 2.4, 8 + dx * 2.4, 15 + H + dy * 2.4, 8, 15 + H, -24, 11 + H], alpha(COLORS.shadow, 0.5));
  const side = (a, b, color) => polygon(ctx, [...a, ...b, b[0], b[1] + H, a[0], a[1] + H], color);
  side(PEDESTAL[0], PEDESTAL[6], mix(COLORS.wood, COLORS.cream, 0.1));
  side(PEDESTAL[6], PEDESTAL[5], COLORS.woodDark);
  side(PEDESTAL[5], PEDESTAL[4], mix(COLORS.woodDark, COLORS.shadow, 0.35));
  side(PEDESTAL[4], PEDESTAL[3], mix(COLORS.woodDark, COLORS.shadow, 0.6));
  polygon(ctx, PEDESTAL.flat(), COLORS.woodLight);
  polygon(ctx, [-34, -3, -20, -12, 16, -13, -6, 14, -24, 11], mix(COLORS.woodLight, COLORS.cream, 0.55));
  // Cuña bermellón: el único acento.
  polygon(ctx, [-24, 11 + H, 8, 15 + H, 8, 15 + H - 2.4, -24, 11 + H - 2.4], COLORS.vermilion);
  ctx.restore();
}

// --- Sala --------------------------------------------------------------------------------------

/** Pared del fondo y suelo, que se abre un poco hacia la cámara. */
const WALL_FOOT = 176;
const FLOOR_END = 786;
const edges = (v) => [40 - 32 * v, 1160 + 32 * v];

/** Punto del suelo: `u` de izquierda a derecha y `v` del fondo a la cámara, ambos 0..1. */
function onFloor(u, v) {
  const [left, right] = edges(v);
  return [left + (right - left) * u, WALL_FOOT + (FLOOR_END - WALL_FOOT) * v];
}
export const FLOOR_SHAPE = [onFloor(0, 0), onFloor(1, 0), onFloor(1, 1), onFloor(0, 1)];

/** Nogal de los muebles: canto iluminado, frente, costado y fondo. */
const WALNUT = ["#A07C62", "#7C5B49", "#59403A", "#35292F"];

/** Número fijo 0..1 a partir de dos enteros: el decorado no cambia al redimensionar. */
const hash = (a, b) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

export function drawRoom(ctx, world) {
  drawFloor(ctx);
  drawWalls(ctx);
  drawRug(ctx, world.sofa);
  drawLight(ctx);
  drawWindow(ctx, 600, 26);
  drawShelf(ctx, 104, WALL_FOOT + 6);
  drawPoster(ctx, 330, 40, 74, 92, 0);
  drawPoster(ctx, 806, 48, 92, 66, 1);
  drawPoster(ctx, 914, 34, 50, 62, 2);
  drawPlant(ctx, 1078, WALL_FOOT + 12);
  drawCrate(ctx, 1012, WALL_FOOT + 10);
}

/** Espiga de roble: cada columna cambia de plano, como un papel plegado. */
function drawFloor(ctx) {
  polygon(ctx, FLOOR_SHAPE.flat(), mix(COLORS.wood, COLORS.woodDark, 0.72));
  const [columns, rows, slope] = [18, 27, 0.052];
  ctx.save();
  ctx.beginPath();
  FLOOR_SHAPE.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();
  for (let column = 0; column < columns; column++) {
    const lit = column % 2 === 0;
    const [start, end] = lit ? [slope, 0] : [0, slope];
    for (let row = -2; row < rows; row++) {
      const [v, next] = [row / rows, (row + 1) / rows - 0.0022];
      const [u, right] = [column / columns + 0.0006, (column + 1) / columns - 0.0006];
      const tone = hash(row, column);
      const plank = lit
        ? mix(COLORS.wood, COLORS.woodLight, 0.2 + tone * 0.34)
        : mix(COLORS.wood, COLORS.woodDark, tone * 0.24);
      polygon(ctx, [...onFloor(u, v + start), ...onFloor(right, v + end), ...onFloor(right, next + end), ...onFloor(u, next + start)], plank);
    }
  }
  ctx.restore();
}

function drawWalls(ctx) {
  const dark = "#151C2A";
  const lit = "#222D44";
  // Fondo en grandes planos diagonales.
  polygon(ctx, [40, 0, 1160, 0, 1160, WALL_FOOT, 40, WALL_FOOT], COLORS.slate);
  polygon(ctx, [40, 0, 420, 0, 250, WALL_FOOT, 40, WALL_FOOT], "#1E2739");
  polygon(ctx, [420, 0, 560, 0, 390, WALL_FOOT, 250, WALL_FOOT], "#232E45");
  polygon(ctx, [940, 0, 1160, 0, 1160, WALL_FOOT, 1040, WALL_FOOT], "#161D2C");
  // Friso y zócalo.
  polygon(ctx, [40, 0, 1160, 0, 1160, 7, 40, 7], "#2C3852");
  polygon(ctx, [40, WALL_FOOT - 13, 1160, WALL_FOOT - 13, 1160, WALL_FOOT, 40, WALL_FOOT], "#2A3550");
  polygon(ctx, [40, WALL_FOOT - 13, 1160, WALL_FOOT - 13, 1160, WALL_FOOT - 10, 40, WALL_FOOT - 10], "#3B496B");
  // Laterales: el izquierdo a contraluz, el derecho iluminado. Esquinas cortadas.
  polygon(ctx, [40, 0, 40, WALL_FOOT, 8, FLOOR_END, 0, FLOOR_END, 0, 26, 22, 0], dark);
  polygon(ctx, [40, WALL_FOOT, 8, FLOOR_END, 14, FLOOR_END, 45, WALL_FOOT], "#2A3550");
  polygon(ctx, [1160, 0, 1160, WALL_FOOT, 1192, FLOOR_END, 1200, FLOOR_END, 1200, 26, 1178, 0], lit);
  polygon(ctx, [1160, WALL_FOOT, 1192, FLOOR_END, 1186, FLOOR_END, 1155, WALL_FOOT], "#3B496B");
  // Canto delantero del suelo.
  polygon(ctx, [0, FLOOR_END, 1200, FLOOR_END, 1186, 800, 14, 800], "#0D121C");
  polygon(ctx, [8, FLOOR_END, 1192, FLOOR_END, 1190, FLOOR_END + 5, 10, FLOOR_END + 5], mix(COLORS.woodDark, COLORS.shadow, 0.45));
}

/** Luz fría que entra por la izquierda y charco cálido de la lámpara, en planos. */
function drawLight(ctx) {
  ctx.save();
  ctx.beginPath();
  FLOOR_SHAPE.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.clip();
  // Sombra de la propia pared izquierda y del fondo.
  polygon(ctx, [40, WALL_FOOT, 1160, WALL_FOOT, 1160, WALL_FOOT + 20, 128, WALL_FOOT + 20, 96, FLOOR_END, 0, FLOOR_END], alpha(COLORS.shadow, 0.2));
  // Dos hojas de ventana proyectadas en la dirección de las sombras.
  const slant = SHADOW.y / SHADOW.x;
  const beam = (y, tall, reach) => polygon(
    ctx,
    [0, y, reach, y + reach * slant, reach - 46, y + tall + (reach - 46) * slant, 0, y + tall],
    alpha("#EEF1EE", 0.2),
  );
  beam(214, 118, 640);
  beam(352, 118, 640);
  // Lámpara: tres planos, cada vez más cálidos.
  const pool = (k, opacity) => polygon(
    ctx,
    [[-1, -0.3], [-0.45, -1], [0.5, -0.94], [1, -0.2], [0.78, 0.66], [0.06, 1], [-0.8, 0.6]].flatMap(([x, y]) => [772 + x * 260 * k, 476 + y * 128 * k]),
    alpha("#FFC062", opacity),
  );
  pool(1, 0.14);
  pool(0.74, 0.14);
  pool(0.48, 0.16);
  ctx.restore();
}

/** Alfombra octogonal: marcos concéntricos y dos bandas de triángulos. */
function drawRug(ctx, sofa) {
  const cx = sofa.x + sofa.w / 2;
  const cy = sofa.y + 96;
  // Se abre hacia la cámara igual que el suelo.
  const at = (x, y) => [cx + x * (1 + y * 0.0003), cy + y];
  const frame = (w, h, cut) => [[-w + cut, -h], [w - cut, -h], [w, -h + cut * 0.6], [w, h - cut * 0.6], [w - cut, h], [-w + cut, h], [-w, h - cut * 0.6], [-w, -h + cut * 0.6]];
  const shape = (points, color) => polygon(ctx, points.flatMap(([x, y]) => at(x, y)), color);
  const [ink, base, light, dim] = ["#3A4661", "#8B93A4", "#9BA2B0", "#7A8397"];

  polygon(ctx, frame(372, 160, 56).flatMap(([x, y]) => at(x + 5, y + 6)), alpha(COLORS.shadow, 0.34));
  shape(frame(372, 160, 56), ink);
  shape(frame(360, 150, 51), "#C9BFB0");
  shape(frame(354, 145, 49), ink);
  shape(frame(338, 131, 43), base);
  // Un plano de luz en diagonal.
  shape([[-295, -131], [40, -131], [-150, 131], [-295, 131], [-338, 105], [-338, -105]], light);
  shape([[190, -131], [295, -131], [338, -105], [338, 105], [295, 131], [60, 131]], dim);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const y = -105 + i * 42;
      const tip = side * (i % 2 ? 236 : 262);
      shape([[side * 322, y - 19], [side * 322, y + 19], [tip, y]], i % 2 ? ink : i === 2 ? COLORS.vermilion : "#C9BFB0");
    }
  }
  for (let i = -3; i <= 3; i++) {
    const [x, y, s] = [i * 58, 92, i % 2 ? 11 : 17];
    shape([[x - s * 1.5, y], [x, y - s], [x, y + s]], i % 2 ? "#C9BFB0" : ink);
    shape([[x + s * 1.5, y], [x, y - s], [x, y + s]], i % 2 ? "#676F85" : i ? "#2F3A53" : COLORS.vermilion);
  }
}

function drawWindow(ctx, cx, y) {
  const [w, h] = [250, 118];
  const x = cx - w / 2;
  const pane = [x + 16, y, x + w, y, x + w, y + h - 14, x + w - 16, y + h, x, y + h, x, y + 14];
  polygon(ctx, pane.map((value, i) => value + (i % 2 ? 7 : 7)), alpha("#0D121C", 0.7));
  polygon(ctx, [x + 13, y - 7, x + w + 7, y - 7, x + w + 7, y + h - 11, x + w - 13, y + h + 7, x - 7, y + h + 7, x - 7, y + 11], COLORS.woodDark);
  polygon(ctx, [x + 13, y - 7, x + w + 7, y - 7, x + w, y, x + 16, y, x, y + 14, x, y + h, x - 7, y + h + 7, x - 7, y + 11], COLORS.woodLight);
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < pane.length; i += 2) ctx.lineTo(pane[i], pane[i + 1]);
  ctx.closePath();
  ctx.clip();
  // Cielo en planos, luna tallada y tres sierras con su cara iluminada.
  polygon(ctx, [x, y, x + w, y, x + w, y + h, x, y + h], "#33476B");
  polygon(ctx, [x, y, x + 150, y, x + 40, y + h, x, y + h], "#3D5480");
  polygon(ctx, [x + 190, y, x + w, y, x + w, y + h, x + 120, y + h], "#2A3A5A");
  const [mx, my] = [x + 186, y + 34];
  polygon(ctx, [mx - 6, my - 15, mx + 7, my - 14, mx + 15, my - 5, mx + 14, my + 8, mx + 5, my + 15, mx - 8, my + 13, mx - 15, my + 4, mx - 14, my - 8], "#D9DCD8");
  polygon(ctx, [mx - 6, my - 15, mx + 7, my - 14, mx - 2, my + 2, mx - 8, my + 13, mx - 15, my + 4, mx - 14, my - 8], COLORS.cream);
  const peak = (px, top, half, light, dark) => {
    const base = y + h;
    polygon(ctx, [px - half, base, px, top, px + half * 0.2, top + (base - top) * 0.45, px - half * 0.12, base], light);
    polygon(ctx, [px, top, px + half, base, px - half * 0.12, base, px + half * 0.2, top + (base - top) * 0.45], dark);
  };
  peak(x + 60, y + 38, 92, "#5B78A6", "#3F5782");
  peak(x + 168, y + 58, 84, "#5B78A6", "#3F5782");
  peak(x + 112, y + 64, 76, "#40567F", "#2C3D60");
  peak(x + 224, y + 72, 70, "#40567F", "#2C3D60");
  peak(x + 24, y + 80, 74, "#28385A", "#1D2A45");
  peak(x + 176, y + 88, 90, "#28385A", "#1D2A45");
  // Reflejo.
  polygon(ctx, [x + 74, y, x + 108, y, x + 44, y + h, x + 10, y + h], alpha("#EEF1EE", 0.1));
  ctx.restore();
  polygon(ctx, [cx - 3, y, cx + 3, y, cx + 3, y + h, cx - 3, y + h], COLORS.wood);
  polygon(ctx, [cx + 1, y, cx + 3, y, cx + 3, y + h, cx + 1, y + h], COLORS.woodDark);
}

/** Lámina enmarcada; cada `kind` es un motivo facetado distinto. */
function drawPoster(ctx, x, y, w, h, kind) {
  const quad = (inset, color, dx = 0) =>
    polygon(ctx, [x + inset + dx, y + inset + dx, x + w - inset + dx, y + inset + dx, x + w - inset + dx, y + h - inset + dx, x + inset + dx, y + h - inset + dx], color);
  quad(0, alpha("#0D121C", 0.7), 5);
  quad(0, "#3B496B");
  quad(3, "#D9CFBF");
  const at = (u, v) => [x + 7 + (w - 14) * u, y + 7 + (h - 14) * v];
  const art = (color, ...points) => polygon(ctx, points.flatMap(([u, v]) => at(u, v)), color);
  if (kind === 0) {
    // El personaje cabeza-pantalla.
    art("#2B3753", [0, 0], [1, 0], [1, 1], [0, 1]);
    art("#364566", [0, 0], [0.7, 0], [0.1, 1], [0, 1]);
    art("#111827", [0.24, 0.2], [0.8, 0.14], [0.84, 0.44], [0.74, 0.52], [0.2, 0.5]);
    art(COLORS.cyan, [0.3, 0.25], [0.75, 0.2], [0.78, 0.42], [0.71, 0.47], [0.27, 0.45]);
    art(COLORS.vermilion, [0.14, 0.7], [0.44, 0.58], [0.5, 1], [0.1, 1]);
    art("#9A2F42", [0.44, 0.58], [0.6, 0.58], [0.9, 0.7], [0.94, 1], [0.5, 1]);
  } else if (kind === 1) {
    art("#C9BFB0", [0, 0], [1, 0], [1, 1], [0, 1]);
    art("#E9DFD0", [0, 0], [0.62, 0], [0.24, 1], [0, 1]);
    art("#5C6D8E", [0, 1], [0.34, 0.24], [0.44, 0.62], [0.38, 1]);
    art("#3A4661", [0.34, 0.24], [0.72, 1], [0.38, 1], [0.44, 0.62]);
    art("#7E8CA8", [0.46, 1], [0.74, 0.44], [0.8, 0.7], [0.76, 1]);
    art("#4C5A78", [0.74, 0.44], [1, 0.94], [1, 1], [0.76, 1], [0.8, 0.7]);
    art(COLORS.ember, [0.72, 0.12], [0.86, 0.1], [0.9, 0.26], [0.78, 0.32], [0.68, 0.24]);
  } else {
    art("#2B3753", [0, 0], [1, 0], [1, 1], [0, 1]);
    art("#D9CFBF", [0.5, 0.12], [0.86, 0.5], [0.5, 0.88]);
    art(COLORS.wood, [0.5, 0.12], [0.5, 0.88], [0.14, 0.5]);
    art("#2B3753", [0.5, 0.36], [0.63, 0.5], [0.5, 0.64], [0.37, 0.5]);
  }
}

/** Estantería baja con libros en cuña y un cacharro tallado. */
function drawShelf(ctx, x, base) {
  const [w, h] = [178, 112];
  const y = base - h;
  polygon(ctx, [x + w, y + 10, x + w + 10, y + 20, x + w + 10, base + 4, x + w, base], alpha("#0D121C", 0.5));
  polygon(ctx, [x, y, x + w, y, x + w, base, x, base], WALNUT[1]);
  polygon(ctx, [x + w * 0.62, y, x + w, y, x + w, base, x + w * 0.4, base], WALNUT[2]);
  polygon(ctx, [x + 6, y - 8, x + w - 6, y - 8, x + w, y, x, y], WALNUT[0]);
  const books = ["#5C6D8E", "#B9AE9E", COLORS.vermilion, "#3A4661", "#D9CFBF", "#6F8577", "#8A5A4B", "#7E8CA8"];
  for (let shelf = 0; shelf < 2; shelf++) {
    const top = y + 8 + shelf * 51;
    const floor = top + 43;
    polygon(ctx, [x + 8, top, x + w - 8, top, x + w - 8, floor, x + 8, floor], WALNUT[3]);
    polygon(ctx, [x + 8, top, x + 46, top, x + 8, floor], "#271F28");
    let bx = x + 13 + shelf * 40;
    for (let i = 0; i < 9 && bx < x + w - 24; i++) {
      const [bw, bh] = [8 + hash(i, shelf) * 7, 25 + hash(shelf + 3, i) * 13];
      const tilt = hash(i, shelf + 7) > 0.78 ? 7 : 0;
      const color = books[(i * 3 + shelf * 5) % books.length];
      polygon(ctx, [bx + tilt, floor - bh, bx + bw + tilt, floor - bh, bx + bw, floor, bx, floor], color);
      polygon(ctx, [bx + bw * 0.6 + tilt, floor - bh, bx + bw + tilt, floor - bh, bx + bw, floor, bx + bw * 0.6, floor], mix(color, COLORS.shadow, 0.34));
      bx += bw + 1.4 + tilt;
    }
  }
  // Vasija en prisma.
  const [vx, vy] = [x + 30, y + 102];
  polygon(ctx, [vx - 9, vy - 24, vx - 13, vy - 11, vx - 6, vy, vx + 1, vy, vx - 1, vy - 25], "#D9CFBF");
  polygon(ctx, [vx - 1, vy - 25, vx + 1, vy, vx + 7, vy, vx + 13, vy - 12, vx + 8, vy - 24], COLORS.woodDark);
  polygon(ctx, [vx - 9, vy - 24, vx - 4, vy - 28, vx + 5, vy - 28, vx + 8, vy - 24, vx - 1, vy - 25], "#6B6053");
  // Radio encima.
  const [rx, ry] = [x + 112, y - 8];
  polygon(ctx, [rx, ry - 22, rx + 44, ry - 25, rx + 46, ry, rx, ry], "#3B496B");
  polygon(ctx, [rx + 26, ry - 23.800, rx + 44, ry - 25, rx + 46, ry, rx + 20, ry], "#2C3852");
  polygon(ctx, [rx + 6, ry - 16, rx + 18, ry - 17, rx + 18, ry - 6, rx + 6, ry - 6], COLORS.wood);
  polygon(ctx, [rx + 27, ry - 15, rx + 39, ry - 16, rx + 39, ry - 12, rx + 27, ry - 11], COLORS.amber);
}

/** Planta de hojas en punta de lanza, cada una con su nervio como arista de luz. */
function drawPlant(ctx, x, base) {
  const greens = [["#6E8F7C", "#456456"], ["#5C7F6C", "#38544A"], ["#81A08D", "#527262"]];
  const leaves = [[-1.18, 74, 15], [1.2, 70, 14], [-0.74, 100, 18], [0.8, 94, 17], [-0.32, 122, 19], [0.4, 116, 18], [0.04, 134, 18]];
  polygon(ctx, [x - 18, base + 2, x + 22, base + 2, x + 66, base + 22, x + 30, base + 24], alpha(COLORS.shadow, 0.4));
  leaves.forEach(([angle, length, width], i) => {
    const [light, dark] = greens[i % 3];
    const [ox, oy] = [x, base - 38];
    const at = (along, side) => {
      // La punta cae un poco por su peso.
      const bend = angle + along * along * angle * 0.42;
      return [ox + Math.sin(bend) * length * along + Math.cos(bend) * side, oy - Math.cos(bend) * length * along + Math.sin(bend) * side];
    };
    const spine = [0, 0.42, 1].map((along) => at(along, 0));
    polygon(ctx, [...spine[0], ...at(0.42, -width / 2), ...spine[2], ...spine[1]], light);
    polygon(ctx, [...spine[0], ...spine[1], ...spine[2], ...at(0.36, width / 2)], dark);
  });
  polygon(ctx, [x - 25, base - 44, x + 4, base - 44, x - 2, base + 3, x - 15, base], "#C9BFB0");
  polygon(ctx, [x + 4, base - 44, x + 25, base - 44, x + 15, base, x - 2, base + 3], "#7F7263");
  polygon(ctx, [x - 28, base - 49, x + 5, base - 49, x + 4, base - 39, x - 26, base - 39], "#DED4C5");
  polygon(ctx, [x + 5, base - 49, x + 28, base - 49, x + 26, base - 39, x + 4, base - 39], COLORS.woodDark);
}

/** Cajón de vinilos. */
function drawCrate(ctx, x, base) {
  const [w, h] = [54, 34];
  polygon(ctx, [x + w - 4, base, x + w, base - h + 6, x + w + 18, base + 6, x + w + 10, base + 10], alpha(COLORS.shadow, 0.35));
  const sleeves = ["#D9CFBF", "#5C6D8E", COLORS.amber, "#3A4661", "#B9AE9E", "#8A5A4B"];
  sleeves.forEach((color, i) => {
    const sx = x + 5 + i * 7;
    polygon(ctx, [sx + 3, base - h - 14 + (i % 2) * 4, sx + 12, base - h - 16 + (i % 2) * 4, sx + 10, base - 8, sx, base - 8], color);
  });
  polygon(ctx, [x, base - h + 4, x + w, base - h + 4, x + w - 3, base, x + 3, base], WALNUT[0]);
  polygon(ctx, [x + 30, base - h + 4, x + w, base - h + 4, x + w - 3, base, x + 18, base], WALNUT[1]);
  polygon(ctx, [x + 17, base - 21, x + 35, base - 21, x + 34, base - 15, x + 18, base - 15], WALNUT[3]);
}

// --- Sillón ---------------------------------------------------------------------------------------

/** Tonos del tapizado, de la sombra profunda a la arista encendida. */
const VELVET = { deep: "#4A1B33", dark: "#6E2238", dim: "#962C3F", mid: "#BF3543", lit: COLORS.vermilion, glow: "#F4614F" };
const SOFA_ARM = 37;

/** Lo que el sillón sobresale de su huella. */
export const SOFA_BLEED = { x: 14, top: 40, bottom: 12 };

/**
 * Sillón visto de frente. `sofa` es su huella en el suelo; el respaldo sube por encima.
 * El asiento queda a la altura a la que se sientan los personajes.
 */
export function drawSofa(ctx, sofa, seatCount) {
  const { deep, dark, dim, mid, lit, glow } = VELVET;
  const [left, right] = [sofa.x, sofa.x + sofa.w];
  const inner = { x: left + SOFA_ARM, w: sofa.w - SOFA_ARM * 2 };
  const cushion = inner.w / seatCount;
  const y = sofa.y;
  const shape = (color, ...points) => polygon(ctx, points.flat(), color);

  // Patas cónicas.
  for (const [px, tilt] of [[left + 22, -5], [right - 22, 5], [left + sofa.w * 0.36, -2], [right - sofa.w * 0.36, 2]]) {
    shape(COLORS.wood, [px - 6, y + 84], [px + 1, y + 84], [px + tilt * 0.6 + 0.4, y + 101], [px + tilt - 2, y + 101]);
    shape("#6B5F53", [px + 1, y + 84], [px + 6, y + 84], [px + tilt + 2.4, y + 101], [px + tilt * 0.6 + 0.4, y + 101]);
  }

  // Respaldo: canto superior iluminado y una faceta por plaza.
  const crest = (px) => y - 30 + Math.abs((px - (left + right) / 2) / (sofa.w / 2)) ** 1.4 * 13;
  shape(deep, [left + 16, crest(left + 16) + 8], [right - 16, crest(right - 16) + 8], [right - 22, y + 46], [left + 22, y + 46]);
  for (let i = 0; i < seatCount; i++) {
    const [a, b] = [inner.x + i * cushion, inner.x + (i + 1) * cushion];
    const [ta, tb] = [crest(a), crest(b)];
    const m = a + cushion * 0.44;
    const outer = [i === 0 ? left + 16 : a + 1, i === seatCount - 1 ? right - 16 : b - 1];
    const tm = Math.min(ta, tb) - 3;
    // Canto superior
    shape(glow, [outer[0] + 4, ta], [m, tm - 1], [m + 6, tm + 10], [outer[0], ta + 11]);
    shape(lit, [m, tm - 1], [outer[1] - 4, tb], [outer[1], tb + 11], [m + 6, tm + 10]);
    // Frente: plano de luz a la izquierda, sombra en diagonal a la derecha
    shape(mid, [outer[0], ta + 11], [m + 6, tm + 10], [m - 8, y + 40], [a + 1, y + 40]);
    shape(dim, [m + 6, tm + 10], [outer[1], tb + 11], [b - 1, y + 40], [m - 8, y + 40]);
    shape(dark, [outer[1], tb + 11], [b - 1, y + 40], [a + cushion * 0.7, y + 40]);
  }

  // Asientos: tapa en dos planos y canto delantero.
  shape(deep, [inner.x - 4, y + 30], [inner.x + inner.w + 4, y + 30], [inner.x + inner.w + 4, y + 86], [inner.x - 4, y + 86]);
  for (let i = 0; i < seatCount; i++) {
    const [a, b] = [inner.x + i * cushion + 1, inner.x + (i + 1) * cushion - 1];
    const [back, front, low] = [y + 33, y + 63, y + 80];
    shape(lit, [a + 3, back], [b - 3, back], [a + cushion * 0.36, front], [a, front - 3]);
    shape(mid, [b - 3, back], [b, front - 3], [b - 5, front], [a + cushion * 0.36, front]);
    shape(glow, [a, front - 3], [a + cushion * 0.36, front], [b - 5, front], [b, front - 3], [b - 1, front + 2], [a + 1, front + 2]);
    shape(dim, [a + 1, front + 2], [b - 1, front + 2], [a + cushion * 0.3, low], [a + 2, low]);
    shape(dark, [b - 1, front + 2], [b - 2, low], [a + cushion * 0.3, low]);
  }
  shape(dark, [left + 10, y + 80], [right - 10, y + 80], [right - 15, y + 91], [left + 15, y + 91]);
  shape(deep, [left + sofa.w * 0.52, y + 80], [right - 10, y + 80], [right - 15, y + 91], [left + sofa.w * 0.49, y + 91]);

  // Manta de lana sobre el respaldo, en tres pliegues.
  const [bx, by] = [right - 128, crest(right - 104) - 5];
  shape("#8F8371", [bx + 2, by + 6], [bx + 56, by + 5], [bx + 61, y + 27], [bx + 6, y + 30]);
  shape(COLORS.cream, [bx, by + 1], [bx + 22, by - 2], [bx + 17, y + 22], [bx - 4, y + 25]);
  shape(COLORS.woodLight, [bx + 22, by - 2], [bx + 38, by], [bx + 40, y + 27], [bx + 17, y + 22]);
  shape(COLORS.wood, [bx + 38, by], [bx + 54, by + 1], [bx + 57, y + 23], [bx + 40, y + 27]);
  for (const [t, color, tint] of [[0.5, COLORS.vermilion, "#A32C3E"], [0.68, "#3A4661", "#2B3753"]]) {
    const line = (k, px, qx, py, qy) => [px + (qx - px) * k, py + (qy - py) * k];
    const strip = (c, x0, x1, y0, y1, X0, X1, Y0, Y1) =>
      shape(c, line(t, x0, X0, y0, Y0), line(t, x1, X1, y1, Y1), line(t + 0.1, x1, X1, y1, Y1), line(t + 0.1, x0, X0, y0, Y0));
    strip(color, bx, bx + 22, by + 1, by - 2, bx - 4, bx + 17, y + 25, y + 22);
    strip(tint, bx + 22, bx + 38, by - 2, by, bx + 17, bx + 40, y + 22, y + 27);
    strip(color, bx + 38, bx + 54, by, by + 1, bx + 40, bx + 57, y + 27, y + 23);
  }

  // Brazos en cuña, abiertos hacia fuera.
  for (const side of [-1, 1]) {
    const ax = side < 0 ? left : right;
    const at = (dx, py) => [ax - side * dx, y + py];
    const [face, shade, top, edge] = side < 0 ? [mid, dim, glow, lit] : [dark, deep, lit, mid];
    shape(shade, at(0, 6), at(SOFA_ARM - 2, 2), at(SOFA_ARM + 1, 60), at(SOFA_ARM - 2, 90), at(6, 92), at(-7, 40));
    // Cara delantera, partida en diagonal
    shape(face, at(-7, 34), at(SOFA_ARM - 8, 40), at(8, 92), at(4, 92));
    shape(side < 0 ? dim : deep, at(SOFA_ARM - 8, 40), at(SOFA_ARM + 1, 44), at(SOFA_ARM - 2, 90), at(8, 92));
    // Tapa
    shape(top, at(2, 0), at(SOFA_ARM - 6, -4), at(SOFA_ARM + 1, 44), at(SOFA_ARM - 8, 40), at(-7, 34));
    shape(edge, at(SOFA_ARM - 6, -4), at(SOFA_ARM + 1, 44), at(SOFA_ARM - 8, 40));
  }

  // Cojín tallado en la esquina.
  const [kx, ky] = [inner.x + 15, y + 20];
  shape("#8E5B1E", [kx - 15, ky - 8], [kx + 3, ky - 20], [kx + 18, ky - 2], [kx + 9, ky + 20], [kx - 12, ky + 17]);
  shape("#E2A23B", [kx - 15, ky - 8], [kx + 3, ky - 20], [kx + 1, ky], [kx - 12, ky + 17]);
  shape("#F0BE66", [kx - 15, ky - 8], [kx + 3, ky - 20], [kx + 1, ky]);
  shape("#BC7C28", [kx + 3, ky - 20], [kx + 18, ky - 2], [kx + 1, ky]);
}

/** Silueta del sillón, para recortar la sombra de quien está sentado. */
export const sofaShape = ({ x, y, w }) => [
  [x + 16, y - 18], [x + w / 2, y - 34], [x + w - 16, y - 18], [x + w + 6, y + 40],
  [x + w - 8, y + 92], [x + 8, y + 92], [x - 6, y + 40],
];

// --- Lámpara -------------------------------------------------------------------------------------------

/** Pie de la lámpara, pegado a la esquina trasera del sillón: nadie puede llegar a pisarlo. */
export const lampFoot = (sofa) => ({ x: sofa.x + sofa.w + 9, y: sofa.y - 4 });
export const LAMP_BLEED = { left: 110, right: 30, top: 180, bottom: 10 };

export function drawLamp(ctx) {
  const metal = ["#4A5876", "#2F3B57", "#1D2638"];
  const bar = (x1, y1, x2, y2, r1, r2) => {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const [nx, ny] = [(y2 - y1) / length, (x1 - x2) / length];
    polygon(ctx, [x1 - nx * r1, y1 - ny * r1, x1 + nx * r1, y1 + ny * r1, x2 + nx * r2, y2 + ny * r2, x2 - nx * r2, y2 - ny * r2], metal[1]);
    polygon(ctx, [x1 + nx * r1, y1 + ny * r1, x1, y1, x2, y2, x2 + nx * r2, y2 + ny * r2], metal[0]);
  };
  polygon(ctx, [-15, -2, -6, -8, 9, -8, 16, -1, 8, 5, -8, 5], metal[1]);
  polygon(ctx, [-15, -2, -6, -8, 3, -8, -8, 5], metal[0]);
  polygon(ctx, [-15, -2, -8, 5, 8, 5, 16, -1, 16, 2, 8, 9, -8, 9, -15, 2], metal[2]);
  bar(0, -4, 3, -146, 2.6, 2);
  bar(3, -146, -44, -166, 2, 1.7);
  polygon(ctx, [-1, -150, 3, -153, 8, -147, 4, -141], metal[0]);
  // Pantalla: tronco de pirámide encendido.
  const [x, y] = [-52, -160];
  polygon(ctx, [x + 5, y - 12, x + 12, y - 12, x + 10, y - 2, x + 6, y - 2], metal[1]);
  polygon(ctx, [x - 12, y - 4, x + 4, y - 6, x - 2, y + 28, x - 34, y + 24], "#FFD08A");
  polygon(ctx, [x + 4, y - 6, x + 20, y - 3, x + 38, y + 23, x - 2, y + 28], COLORS.amber);
  polygon(ctx, [x + 20, y - 3, x + 38, y + 23, x + 20, y + 26], "#C97A12");
  polygon(ctx, [x - 34, y + 24, x - 2, y + 28, x + 38, y + 23, x + 4, y + 20], "#FFF0CC");
}

/** Cono de luz de la lámpara, por delante de los personajes. */
export function drawLampLight(ctx) {
  polygon(ctx, [-86, -136, -14, -137, 74, 62, -36, 96, -190, 70], alpha("#FFC062", 0.1));
  polygon(ctx, [-80, -136, -30, -134, -8, 88, -36, 96, -150, 78], alpha("#FFD493", 0.1));
}

// --- Sombras de los muebles sobre el suelo ------------------------------------------------------------

/** Contornos que se suman al trazo de las sombras de los personajes. */
export function furnitureShadows({ sofa }) {
  const { x, y, w, h } = sofa;
  const right = x + w;
  const foot = lampFoot(sofa);
  const cast = (dx, height, dy = 0) => [foot.x + dx + height * SHADOW.x, foot.y + dy + height * SHADOW.y];
  return [
    [[x + 8, y + h - 12], [right - 4, y + 4], [right + 42, y + 20], [right + 50, y + 62], [right + 26, y + h + 14], [x + 32, y + h + 14]],
    [cast(-2, 0), cast(2, 0), cast(5, 146), cast(-1, 148)],
    [cast(-2, 146), cast(4, 146), cast(-30, 168), cast(-56, 164), cast(-86, 136), cast(-14, 137), cast(-34, 162)],
  ];
}

// --- Rincón del sillón: portada y lista de hubs vacía ----------------------------------------------------

/** El mismo sillón de la sala, visto de cerca. Todo va en coordenadas de la sala. */
export const LOUNGE = { sofa: { x: 405, y: 410, w: 390, h: 100 }, seats: 4 };
/** Altura a la que la pared toca el suelo. */
const SKIRTING = 318;

/** Centra el sillón en `width`×`height`. La cenefa de la alfombra se ve entera o no se ve. */
export function frameLounge(ctx, width, height, scale) {
  const tall = height / scale;
  const below = tall > 520 ? 118 : Math.min(62, tall * 0.16);
  ctx.translate(width / 2, height - below * scale);
  ctx.scale(scale, scale);
  ctx.translate(-602, -511);
}

/** Pared con la luz de la ventana, suelo, alfombra y sombras. Cubre de sobra cualquier encuadre. */
export function drawLoungeBackdrop(ctx) {
  const { sofa } = LOUNGE;
  const shape = (color, ...points) => polygon(ctx, points.flat(), color);
  // Pared en grandes planos.
  shape(COLORS.slate, [-900, -900], [2100, -900], [2100, SKIRTING], [-900, SKIRTING]);
  shape("#202A3F", [-900, -900], [420, -900], [150, SKIRTING], [-900, SKIRTING]);
  shape("#161D2C", [860, -900], [2100, -900], [2100, SKIRTING], [1010, SKIRTING]);

  // Dos hojas de ventana proyectadas, cada una partida en luz y penumbra.
  const dim = mix(COLORS.wood, COLORS.woodDark, 0.5);
  shape(COLORS.wood, [428, 142], [596, 118], [616, SKIRTING], [392, SKIRTING]);
  shape(COLORS.woodLight, [428, 142], [530, 127.4], [468, SKIRTING], [392, SKIRTING]);
  shape(COLORS.wood, [609, 116], [766, 94], [816, SKIRTING], [630, SKIRTING]);
  shape(COLORS.woodLight, [609, 116], [674, 107], [650, SKIRTING], [630, SKIRTING]);
  shape(dim, [766, 94], [816, SKIRTING], [738, SKIRTING]);

  // Zócalo y suelo.
  shape("#2F3C57", [-900, SKIRTING - 9], [2100, SKIRTING - 9], [2100, SKIRTING], [-900, SKIRTING]);
  shape("#161D2C", [-900, SKIRTING], [2100, SKIRTING], [2100, 1500], [-900, 1500]);
  shape("#1E283C", [392, SKIRTING], [816, SKIRTING], [1300, 1100], [640, 1100]);

  drawRug(ctx, sofa);
  drawPlant(ctx, 398, SKIRTING + 26);
  ctx.beginPath();
  for (const shadow of furnitureShadows(LOUNGE)) traceShape(ctx, shadow);
  ctx.fillStyle = SHADOW.fill;
  ctx.fill();
}

export function drawLoungeFurniture(ctx) {
  const { sofa, seats } = LOUNGE;
  const foot = lampFoot(sofa);
  ctx.save();
  ctx.translate(foot.x, foot.y);
  drawLamp(ctx);
  ctx.restore();
  drawSofa(ctx, sofa, seats);
}
