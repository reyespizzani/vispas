// Peinados: un casco facetado que envuelve el cráneo (`shell`) y mechones en cuña anclados a
// él (`locks`), que se ordenan por separado según queden delante o detrás de la cabeza.
// El cuarto valor de un punto es cuánto se retrasa al moverse (0 raíz, 1 punta). `tall` es la
// altura del peinado cuando sobresale de lo normal.
import { group, hull, loft, without } from "./facets.js";

/** Medio anillo (frente, sien, lado, detrás del lado, nuca) reflejado al otro lado. */
const around = (...half) => [...half, ...half.slice(1, 4).reverse().map(([x, y, z, w]) => [-x, y, z, w])];
const shell = (...rings) => loft(rings.map((half) => around(...half)), "hair", { bottom: false });
const lock = (...points) => hull(points, "hair");

/** Corto: tupé de tres cuñas que barren hacia un lado y puntas en la nuca. */
const short = {
  shell: shell(
    [[0, 11.7, 19.4], [8, 7.2, 17.4], [10.3, -0.4, 9.6], [8.2, -8.9, 6], [0, -11.7, 4.6]],
    [[0, 12.4, 22], [8.5, 7.6, 21], [11, -0.8, 17], [8.6, -9.6, 15], [0, -12.7, 14]],
    [[0, 7.6, 27.2], [6.2, 4.8, 26.6], [8, -1, 25.6], [6, -7, 24.6], [0, -9.3, 24]],
  ),
  locks: [
    group(
      lock([-8.4, 7.6, 19], [-1, 12.6, 20.4], [-6, 3, 26], [2, 6, 27], [5.4, 11.4, 29.6, 0.4]),
      lock([-3, 12, 19.6], [4, 11, 19.6], [0, 5, 27], [6, 4, 27], [11.8, 9.4, 27.4, 0.5]),
      lock([3, 11, 19], [8.6, 7, 17.8], [5, 4, 26.6], [8.4, -1, 24], [13.4, 4.4, 22.6, 0.45]),
      lock([-8.6, 7.2, 21], [-2, 12.4, 21.6], [-5, 11, 19], [-8.4, 9, 15, 0.3]),
    ),
    group(
      lock([-8, -8, 10], [-1, -12.4, 12], [-3, -9, 5], [-6.4, -12, 1.6, 0.5]),
      lock([-3, -11.6, 11], [5, -11, 11], [1, -9, 5], [1.6, -13.8, -0.6, 0.6]),
      lock([2, -11.6, 12], [8.4, -7.6, 10], [4, -9, 5], [7.4, -11.4, 2, 0.5]),
    ),
  ],
};

/** Largo: raya al medio, dos mechones que enmarcan la cara y melena en tres puntas. */
const long = {
  shell: shell(
    [[0, 11.4, 21], [8.2, 7.4, 17], [10.8, -0.6, 7], [8.8, -9.2, 3], [0, -12, 2]],
    [[0, 12.2, 23.4], [8.8, 7.6, 21.4], [11.7, -1, 16], [9.2, -10, 13], [0, -13.2, 12]],
    [[0, 6.8, 26.8], [6, 4.2, 26.6], [8, -1.2, 25.4], [6, -7.2, 24.4], [0, -9.4, 24]],
  ),
  locks: [
    group(
      lock([0.6, 12.4, 23.6], [6, 6, 26], [8.8, 7.4, 18], [9.8, 5.6, 10.6, 0.2], [4.6, 11.2, 20]),
      lock([0.6, 12.4, 23.6], [-6, 6, 26], [-8.8, 7.4, 18], [-9.8, 5.6, 9.6, 0.2], [-4, 11.8, 19.8]),
    ),
    lock([8.8, 5, 17], [11.6, -2, 16], [11.8, 2.6, 0, 0.4], [9.8, -2.4, -2, 0.4], [10.4, 4.6, -13, 0.95]),
    lock([-8.8, 5, 17], [-11.6, -2, 16], [-11.8, 2.6, 0, 0.4], [-9.8, -2.4, -2, 0.4], [-10.4, 4.6, -15, 1]),
    group(
      lock([-10.8, -1, 14], [-4, -12.6, 13], [-11.6, -5.4, -4, 0.4], [-3, -10.6, -4, 0.4], [-9.4, -9, -19, 1]),
      lock([10.8, -1, 14], [4, -12.6, 13], [11.6, -5.4, -4, 0.4], [3, -10.6, -4, 0.4], [9.4, -9, -21, 1]),
      lock([-5.4, -11.6, 13], [5.4, -11.6, 13], [-5.6, -11.6, -6, 0.45], [5.6, -11.6, -6, 0.45], [0, -14.4, 2, 0.2], [-1.4, -13, -25, 1]),
    ),
  ],
};

/**
 * Rizado: una corona tallada en puntas de diamante. Los vértices alternan dentro y fuera a
 * tresbolillo, así cada rizo es una pirámide con su plano de luz y su plano de sombra.
 */
const curls = (() => {
  const levels = [[1.6, 10, -3], [8, 11.4, -2.6], [14.6, 12.2, -2], [20.8, 12.6, -1.2], [27.2, 11, -1.4], [32.4, 6.4, -2]];
  const size = 12;
  const rings = levels.map(([z, radius, shift], r) =>
    Array.from({ length: size }, (_, i) => {
      const angle = ((i + (r % 2) / 2) / size) * Math.PI * 2;
      const out = (i + Math.floor(r / 2)) % 2 ? 3.4 : -0.6;
      const reach = radius + (r === levels.length - 1 ? 0 : out);
      return [Math.sin(angle) * reach, Math.cos(angle) * reach + shift, z + (out > 0 ? 1.6 : -0.8), 0.14];
    }));
  // Hueco de la cara.
  return without(loft(rings, "hair", { bottom: false }), ([x, y, z]) => y > 3.4 && z < 19.6 && Math.abs(x) < 9);
})();

const curly = {
  tall: 34,
  shell: curls,
  locks: [
    group(
      lock([-9.6, 6, 19], [-3, 12, 20.4], [-6, 5, 28], [-8, 13.6, 25, 0.2]),
      lock([-4, 11.6, 19.6], [4, 11.8, 19.6], [0, 5, 30], [0.6, 16.6, 25.6, 0.2]),
      lock([3, 12, 20.4], [9.6, 6, 19], [6, 5, 28.4], [8.6, 13.4, 24.4, 0.2]),
    ),
    lock([8.4, 6, 21], [10, -3, 20], [8.8, 2.4, 6], [9, -4, 4], [13.2, 5, 11.6, 0.2]),
    lock([-8.4, 6, 21], [-10, -3, 20], [-8.8, 2.4, 6], [-9, -4, 4], [-13.2, 5, 11.6, 0.2]),
  ],
};

/** Moño: pelo tirante, dos cuñas trenzadas en la coronilla y un pasador que las cruza. */
const bun = {
  tall: 40,
  shell: shell(
    [[0, 11, 20.8], [7.9, 6.8, 18.6], [10, -0.6, 11], [7.8, -8.8, 6.6], [0, -11.4, 5.6]],
    [[0, 11.6, 22.6], [8, 6.8, 21.2], [10.5, -1, 17.4], [8, -9.2, 15], [0, -12.1, 14.4]],
    [[0, 5.8, 25.8], [5.4, 3.6, 25.4], [7, -1.4, 24.8], [5.4, -6.8, 23.8], [0, -8.8, 23.4]],
  ),
  locks: [
    group(
      hull([[-14, -7.6, 37.4], [-12.4, -5, 39.6], [-10.6, -7.4, 34.6], [13, -6.6, 25], [13.6, -5, 26.6]], "accent"),
      lock([-3.6, -1, 23.6], [5, -3.4, 23.4], [-6.4, -9.6, 24.4], [-8.8, -5, 31, 0.1], [-3.4, 0.4, 32.4, 0.1], [2.8, -5, 35.4, 0.1]),
      lock([4.6, -1.6, 23.4], [-3, -2, 24], [6, -9.4, 24], [9.4, -4.4, 30.4, 0.1], [2.6, 0.8, 30.6, 0.1], [4.4, -6, 38, 0.15], [-2.4, -5, 34.6, 0.1]),
      lock([1, -4, 33], [5, -7, 33], [3, -8, 30], [10.6, -8.4, 39.4, 0.3]),
    ),
    lock([6.6, 8.6, 21.4], [9.4, 3.4, 20], [9.6, 6, 12, 0.3], [10, 7.6, 3, 0.9]),
    lock([-4, -11, 10], [3, -11.4, 10], [0, -9, 5], [-1.6, -13, -0.6, 0.6]),
  ],
};

export const HAIR = { short, long, curly, bun };
