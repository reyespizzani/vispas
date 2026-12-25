// Ropa: el tronco facetado y los detalles que distinguen cada corte.
import { SLEEVE, ring, tube } from "./body.js";
import { group, hull, loft, mirror, sheets, strip } from "./facets.js";

/** Anillos del tronco desde la pelvis: bajo, cintura, pecho, hombros y cuello. */
const TRUNK = [
  ring(-3, 10.5, 7, 6.8, -4.4),
  ring(7.4, 7.8, 6, 5.6, -2),
  ring(23, 15.4, 9.2, 8.2, 3),
  ring(29.6, 16.8, 5.6, 5.8, 4),
  ring(34.4, 5.4, 4.4, 4.8, 1.2),
];

/** Punto sobre el pecho (`side` 1) o la espalda (-1) a `x` del centro y altura `z`. */
function onTrunk(x, z, side, lift) {
  let r = 0;
  while (r < TRUNK.length - 2 && TRUNK[r + 1][0][2] < z) r++;
  const k = (z - TRUNK[r][0][2]) / (TRUNK[r + 1][0][2] - TRUNK[r][0][2]);
  const at = (i) => [0, 1].map((axis) => TRUNK[r][i][axis] + (TRUNK[r + 1][i][axis] - TRUNK[r][i][axis]) * k);
  const line = (side > 0 ? [6, 7, 0, 1, 2] : [6, 5, 4, 3, 2]).map(at);
  let i = 0;
  while (i < line.length - 2 && line[i + 1][0] < x) i++;
  const [a, b] = [line[i], line[i + 1]];
  return [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]) + lift * side, z];
}
const chest = (material, ...corners) => [material, ...corners.map(([x, z, lift = 0.3]) => onTrunk(x, z, 1, lift))];
const FRONT = [0, 1, 0];

const trunk = (hem) => loft(TRUNK, [hem, "top", "top", "top"], { bottom: false });

/** Línea que rodea el cuello, de la derecha del pecho a la izquierda pasando por la nuca. */
const nape = (...right) => [...right, ...right.slice(0, -1).reverse().map(([x, y, z, w]) => [-x, y, z, w])];

const longSleeve = group(tube([[1, 3.4], [-10, 2.7]], "top"), tube([[-9.4, 3.1], [-13, 2.6]], "trim"));

/** Cuello en V: jersey fino, piel a la vista y mangas recogidas. */
const vneck = {
  trunk: group(
    trunk("trim"),
    sheets(
      [
        chest("skin", [-5, 34.2, 0.2], [1.6, 33.8, 0.4], [1.8, 18]),
        chest("skin", [1.6, 33.8, 0.4], [6.4, 34, 0.2], [1.8, 18]),
        chest("trim", [-7.6, 33.4, 0.4], [-4.6, 34.2, 0.4], [1.9, 18.6, 0.6], [1.8, 14.6, 0.6]),
        chest("trim", [9.2, 32.8, 0.4], [6, 34, 0.4], [1.9, 18.6, 0.6], [1.8, 14.6, 0.6]),
      ],
      FRONT,
    ),
  ),
  forearm: group(tube([[1, 3], [-13, 2]], "skin"), tube([[1.4, 4], [-3.4, 3.9]], "trim")),
  collar: strip(
    nape([5.8, 4.4, 33], [7.4, -0.4, 32.8], [5.6, -4.8, 33], [0, -6, 33]),
    nape([5.4, 3.8, 35], [6.6, -0.6, 35.6], [5, -4.6, 36.2], [0, -5.8, 36.4]),
    "trim", "shade",
  ),
};

/** Capucha: bolsillo canguro, cordones y la capucha caída a la espalda. */
const hoodie = {
  trunk: group(
    trunk("trim"),
    sheets(
      [
        chest("trim", [-6.4, 1.4], [-4.2, 11.4], [-0.4, 12], [-2, 1.4]),
        chest("trim", [-2, 1.4], [-0.4, 12], [5.2, 10.8], [7, 1]),
      ],
      FRONT,
    ),
  ),
  forearm: longSleeve,
  collar: group(
    strip(
      nape([1.6, 9.6, 23.4], [9, 6.4, 28.6], [12.6, -1, 30.6], [9.6, -7.6, 30.6], [0, -9, 30]),
      nape([1.4, 10.8, 27], [8.6, 7.4, 34], [11.6, -1.4, 37], [8.6, -8.4, 38.6], [0, -10.6, 39]),
      "top", "shade",
    ),
    strip(
      nape([1.4, 10.8, 27], [8.6, 7.4, 34], [11.6, -1.4, 37], [8.6, -8.4, 38.6], [0, -10.6, 39]),
      nape([1.2, 8.6, 27.6], [6, 4.8, 34.2], [7.6, -1.4, 37], [5.6, -5.4, 38.2], [0, -6.6, 38.6]),
      "top", "shade",
    ),
  ),
  // El saco de la capucha, colgando.
  back: hull(
    [
      [-9.4, -7.4, 37], [9.4, -7.4, 37], [0, -10.4, 39], [-9.6, -7.6, 30], [9.6, -7.6, 30],
      [-6.6, -13.6, 27.6, 0.2], [6.6, -13.6, 27.6, 0.2], [0, -15.4, 31, 0.2], [0, -12, 17, 0.45],
    ],
    "top",
  ),
  front: group(
    hull([[-2.4, 9.6, 26], [-1, 10, 25.4], [-3.4, 10.2, 13.6, 0.8], [-1.8, 10.6, 12.8, 0.8]], "paper"),
    hull([[4, 9.6, 25.4], [5.2, 9, 26], [4.4, 10, 11.6, 0.9], [6, 9.6, 12.4, 0.9]], "paper"),
  ),
};

/** Abrigo largo de solapas sobre una camisa clara. */
const coat = {
  trunk: group(
    trunk("top"),
    sheets(
      [
        chest("paper", [-4.6, 34.2, 0.2], [1.4, 33.6, 0.4], [1.2, 9.4, 0.3]),
        chest("paper", [1.4, 33.6, 0.4], [6, 34, 0.2], [1.2, 9.4, 0.3]),
      ],
      FRONT,
    ),
    hull([[-4.6, 5, 34.6], [-9, 4, 33], [-11, 7, 26.4], [-7.4, 9.4, 25], [0.8, 9.2, 8.6], [-1.6, 10.4, 21]], "trim"),
    hull([[6, 4.8, 34.6], [10, 3.6, 33], [11.6, 6.4, 26.4], [8.4, 8.8, 25], [1.4, 9.2, 8.6], [4.4, 10.4, 21]], "trim"),
  ),
  forearm: group(tube([[1, 3.4], [-10.6, 3]], "top"), tube([[-10.4, 2.6], [-12.6, 2.4]], "paper")),
  collar: strip(
    nape([8, 5.4, 31.4], [10.4, -1.4, 31], [8.2, -7, 31], [0, -8.4, 30.6]),
    nape([8.4, 5.8, 34.4], [9.6, -1.8, 38], [7.4, -7.4, 39.6], [0, -9.2, 40]),
    "trim", "shade",
  ),
  // Faldones con vuelo: izquierdo, derecho y trasero.
  skirt: [
    hull([[-11, 0, 1], [-4.4, 7, 1], [-2, 7, 0], [-9.6, -3, 0], [-12.8, 1.6, -18, 0.7], [-4.8, 9.6, -19, 0.8], [-10, -4, -17, 0.7]], "top"),
    hull([[11, 0, 1], [3, 6.8, 1], [-2, 7, 0], [9.6, -3, 0], [13, 1.6, -18, 0.7], [2.6, 9.4, -19, 0.8], [10, -4, -17, 0.7]], "top"),
    hull([[-9.6, -3, 1], [9.6, -3, 1], [0, -6.8, 1], [-10.6, -5, -18, 0.7], [10.6, -5, -18, 0.7], [0, -9.6, -20, 0.9]], "top"),
  ],
};

/** Bufanda: una vuelta angular al cuello y dos extremos que siguen el movimiento. */
const scarfLow = nape([0, 9.4, 27], [8.6, 6.4, 29], [11.4, -1, 30.4], [8.6, -7.4, 30.2], [0, -9.2, 29.6]);
const scarfMid = nape([0, 11.4, 30.6], [9.6, 7.8, 32.8], [12.2, -1, 34.4], [9.4, -8.8, 34.6], [0, -10.8, 34]);
const scarfTop = nape([0, 8, 34], [6.4, 5.4, 36], [8.4, -1, 38], [6.2, -6, 38.4], [0, -7.6, 38]);
const scarf = {
  trunk: group(
    trunk("trim"),
    sheets([chest("shade", [0.4, 30], [2, 30], [-1.2, 7.4], [-2.6, 7.4]), chest("shade", [-2.6, 7.4], [-1.2, 7.4], [-3.4, -2.8], [-5, -2.8])], FRONT),
  ),
  forearm: longSleeve,
  collar: group(
    strip(scarfLow, scarfMid, "accent", "accentTrim"),
    strip(scarfMid, scarfTop, "accent", "accentTrim"),
    // Pliegue cruzado por delante.
    hull([[-9.8, 7.4, 33.4], [-6, 9.6, 30], [4, 11.4, 27.4], [6.6, 9.6, 30.2], [-2, 10.4, 33]], "accentTrim"),
  ),
  front: hull([[-5, 9, 29], [0.8, 10.6, 28.4], [-8, 9.6, 11.6, 0.75], [-1.4, 10.8, 9.8, 0.85], [-4, 11.8, 20, 0.35]], "accent"),
  back: hull([[1.6, -9.4, 32], [7.2, -8.4, 32], [2, -11.6, 15, 0.7], [8.6, -10.8, 13, 0.8], [5, -12.6, 24, 0.35]], "accentTrim"),
};

/** El orden es el índice que viaja en el color (ver `dye` en character.js). */
export const CUTS = [vneck, hoodie, coat, scarf].map((cut) => ({
  ...cut,
  sleeves: [mirror(SLEEVE), SLEEVE],
}));
