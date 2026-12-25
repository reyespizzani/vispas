// Anatomía: cabeza en cuña, hombros anchos, cintura marcada y extremidades cónicas.
// Cada pieza se modela alrededor de su articulación, así que nada puede quedar suelto.
import { group, hull, loft } from "./facets.js";

/** Esqueleto. La unidad es un píxel de la sala; de pie, el personaje mide unas 106. */
export const BONES = {
  hip: 4.8,
  thigh: 22.5,
  shin: 20,
  ankle: 4.6,
  shoulder: { x: 16, z: 27.6 },
  arm: 15,
  forearm: 13,
  neck: 35,
};

/**
 * Corte horizontal del cuerpo. `ridge` desplaza la arista central: arriba hacia un lado y
 * abajo hacia el otro, para que luz y sombra se partan en diagonal.
 */
export const ring = (z, width, front, back, ridge) => [
  [ridge, front, z],
  [width * 0.62, front * 0.6, z],
  [width, 0, z],
  [width * 0.6, -back * 0.7, z],
  [-ridge, -back, z],
  [-width * 0.6, -back * 0.7, z],
  [-width, 0, z],
  [-width * 0.62, front * 0.6, z],
];

/**
 * Tronco de cono hexagonal que cuelga de su articulación: `[z, radio, adelanto]` de arriba
 * abajo. La arista central parte cada extremidad en un plano de luz y otro de sombra.
 */
export const tube = (sections, material, { top = true, bottom = true } = {}) =>
  loft(
    [...sections].reverse().map(([z, radius, shift = 0]) =>
      Array.from({ length: 6 }, (_, i) => {
        const angle = (i / 6) * Math.PI * 2;
        return [Math.sin(angle) * radius, Math.cos(angle) * radius * 1.12 + shift, z];
      })),
    material,
    { top, bottom },
  );

// --- Piernas -------------------------------------------------------------------------

export const PELVIS = loft(
  [ring(-6, 5, 4.4, 4.6, 0), ring(-1, 8.8, 5.6, 5.8, -1), ring(5, 7.6, 5, 5, -1)],
  "legs",
);
const thigh = [[0.5, 6], [-22.5, 3.9]];
export const THIGH = tube(thigh, "legs", { bottom: false });
/** Al sentarse, la rodilla enseña su cara delantera. */
export const LAP = tube(thigh, "legs");
export const SHIN = tube([[1, 4.2, -0.2], [-20, 2.5, -0.2]], "legs");

export const BOOT = group(
  hull(
    [
      [-2.9, -5, -4.6], [2.9, -5, -4.6], [-3.9, 5, -4.6], [3.9, 5, -4.6], [0.6, 13, -4.6],
      [-2.9, -5.2, -3.2], [2.9, -5.2, -3.2], [-4, 5, -3.2], [4, 5, -3.2], [0.6, 13.4, -3.4],
    ],
    "sole",
  ),
  hull(
    [
      [-2.7, -4.9, -3.2], [2.7, -4.9, -3.2], [-3.8, 4.8, -3.2], [3.8, 4.8, -3.2], [0.6, 12.6, -3.2],
      [0.4, 9.6, -1.4], [-1.9, 3, 1.2], [1.9, 3, 1.2],
      [-2.8, 1.6, 3.4], [2.8, 1.6, 3.4], [-2.8, -3.8, 4.4], [2.8, -3.8, 4.4],
    ],
    "boot",
  ),
);

// --- Tronco y brazos --------------------------------------------------------------------

export const NECK = tube([[5, 4.1], [-3, 5]], "skin", { top: false, bottom: false });

/** Brazo derecho: su tapa sigue la pendiente del trapecio, así el hombro es una sola línea. */
export const SLEEVE = loft(
  [
    [[0, 3.8, -15], [3.2, 1.9, -15], [3.2, -1.9, -15], [0, -3.8, -15], [-3.2, -1.9, -15], [-3.2, 1.9, -15]],
    [[0.4, 5.8, -0.4], [5.2, 2.8, -0.8], [5.2, -2.8, -0.8], [0.4, -5.8, -0.4], [-4.6, -2.8, 2], [-4.6, 2.8, 2]],
    [[0, 3.6, 2.8], [3.4, 1.4, 1.6], [3.4, -1.4, 1.6], [0, -3.6, 2.8], [-4.6, -1.4, 4.6], [-4.6, 1.4, 4.6]],
  ],
  "top",
);

const palm = [
  [-2, -1.5, 0.6], [2, -1.5, 0.6], [-2, 1.7, 0.6], [2, 1.7, 0.6],
  [-2.8, -1.9, -3.6], [2.8, -1.9, -3.6], [-2.8, 2.2, -3.4], [2.8, 2.2, -3.4],
];
/** Mano abierta en cuña y puño cerrado. */
export const HAND = hull([...palm, [-1.5, -0.8, -8.4], [1.5, -0.8, -8.4], [0, 2.2, -7.6]], "skin");
export const FIST = hull(
  [...palm, [-3, -1.8, -6], [3, -1.8, -6], [-2.9, 2.8, -6.4], [2.9, 2.8, -6.4], [0, 1, -7.4]],
  "skin",
);

// --- Cabeza --------------------------------------------------------------------------------

/** Anillos de la cabeza desde el pivote del cuello: mentón, mandíbula, pómulo, ceja, coronilla. */
const HEAD_RINGS = [
  [[0, 8.6, 0], [2.7, 7.4, 0.2], [4, 2, 1.6], [3.4, -3, 3.4], [0, -4.6, 4]],
  [[0, 10.4, 4.6], [6.2, 5.8, 5], [8.2, -0.4, 6.6], [6, -6.6, 6.4], [0, -8.6, 6.4]],
  [[0, 11, 11], [7.7, 6, 11.4], [9.6, -0.6, 12], [7.4, -8.2, 12], [0, -10.8, 12]],
  [[0, 11.4, 16], [7.5, 6.6, 16.2], [9.3, -0.8, 17], [7.2, -8.4, 17], [0, -11, 17]],
  [[0, 6, 22.4], [5, 4, 22.4], [6.4, -1, 22.4], [5, -6, 21.8], [0, -7.6, 21.6]],
].map((side) => [...side, ...side.slice(1, 4).reverse().map(([x, y, z]) => [-x, y, z])]);

export const HEAD = loft(HEAD_RINGS, "skin");
export const NOSE = hull([[0, 11, 13.8], [0.2, 13.4, 8.4], [-2, 10, 7.4], [2, 10, 7.4], [0, 10, 7]], "skin");

/** Punto de la cara a `u` del centro y altura `v`, sobre el plano que le toca. */
export function onFace(u, v, lift = 0.15) {
  let r = 0;
  while (r < HEAD_RINGS.length - 2 && HEAD_RINGS[r + 1][0][2] < v) r++;
  const [low, high] = [HEAD_RINGS[r], HEAD_RINGS[r + 1]];
  const k = (v - low[0][2]) / (high[0][2] - low[0][2]);
  const at = (i, axis) => low[i][axis] + (high[i][axis] - low[i][axis]) * k;
  return [u, at(0, 1) + ((at(1, 1) - at(0, 1)) * Math.abs(u)) / at(1, 0) + lift, v];
}
