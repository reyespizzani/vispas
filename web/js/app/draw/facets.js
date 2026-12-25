// Motor de facetas: volúmenes de pocos planos afilados, sin contornos ni curvas.
//
// Una pieza es una malla rígida. Al pintarla, cada cara toma un tono plano de la rampa de su
// material según cómo le da la luz, que entra siempre desde arriba a la izquierda. La misma
// malla proyectada sobre el suelo da la sombra, alargada hacia abajo a la derecha.
//
// Ejes: x a la derecha, y hacia la cámara, z hacia arriba.
import { alpha, COLORS } from "./palette.js";

/** La cámara mira un poco desde arriba: se ven los hombros y la coronilla. */
const PITCH = 0.36;
const UP = Math.cos(PITCH);
const DEPTH = Math.sin(PITCH);

/** Hacia dónde cae la sombra por cada unidad de altura. La comparte todo el decorado. */
export const SHADOW = { x: 0.6, y: 0.27, fill: alpha(COLORS.shadow, 0.4) };

const LIGHT = unit([-0.62, 0.38, 0.69]);
/** Fronteras entre los cinco tonos, según el coseno del ángulo con la luz. */
const CUTS = [-0.26, 0.17, 0.52, 0.84];

// --- Álgebra mínima: vectores [x, y, z] y matrices de 9 números por filas -------------

function unit([x, y, z]) {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const middle = (points) =>
  points.reduce((sum, p) => [sum[0] + p[0], sum[1] + p[1], sum[2] + p[2]], [0, 0, 0])
    .map((value) => value / points.length);

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Balanceo adelante (+) o atrás de algo que cuelga. */
export function pitch(angle) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

/** Apertura hacia la derecha (+) o la izquierda de algo que cuelga. */
export function roll(angle) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [c, 0, -s, 0, 1, 0, s, 0, c];
}

/** Giro sobre el eje vertical: 0 mira a cámara, π/2 a la derecha. */
export function turn(angle) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}

/** Inclina la vertical hacia (x, y); el módulo del vector es el ángulo. */
export function lean(x, y) {
  const angle = Math.hypot(x, y);
  if (angle < 1e-4) return IDENTITY;
  const [kx, ky] = [-y / angle, x / angle];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const t = 1 - c;
  return [c + t * kx * kx, t * kx * ky, s * ky, t * kx * ky, c + t * ky * ky, -s * kx, -s * ky, s * kx, c];
}

/** Aplica las matrices de derecha a izquierda, como en papel. */
export function chain(first, ...rest) {
  return rest.reduce((a, b) => {
    const out = new Array(9);
    for (let row = 0; row < 9; row += 3) {
      for (let col = 0; col < 3; col++) {
        out[row + col] = a[row] * b[col] + a[row + 1] * b[col + 3] + a[row + 2] * b[col + 6];
      }
    }
    return out;
  }, first);
}

/** `origin` + `matrix` · `point` */
export function move(matrix, origin, [x, y, z]) {
  return [
    origin[0] + matrix[0] * x + matrix[1] * y + matrix[2] * z,
    origin[1] + matrix[3] * x + matrix[4] * y + matrix[5] * z,
    origin[2] + matrix[6] * x + matrix[7] * y + matrix[8] * z,
  ];
}

/** Posición en pantalla de un punto de la escena. */
export const project = ([x, y, z]) => [x, y * DEPTH - z * UP];

// --- Piezas ----------------------------------------------------------------------------

/**
 * Cierra una malla. Cada punto puede llevar un cuarto valor, 0..1: cuánto se retrasa
 * respecto a la raíz cuando la pieza se mueve (puntas del pelo, extremos de la ropa).
 */
function build(points, faces) {
  return {
    points: Float32Array.from(points.flatMap(([x, y, z]) => [x, y, z])),
    loose: points.some((point) => point[3]) ? Float32Array.from(points, (point) => point[3] ?? 0) : null,
    faces: faces
      .map(([material, ...corners]) => {
        const [a, b, c] = corners.map((i) => points[i]);
        return { material, corners, normal: unit(cross(minus(b, a), minus(c, a))) };
      })
      .filter(({ normal }) => Number.isFinite(normal[0]) && dot(normal, normal) > 0.5),
  };
}

/**
 * Une anillos con el mismo número de puntos, de abajo arriba. Cada anillo empieza en el
 * frente y sigue hacia la derecha. `materials` puede ser uno solo o uno por tramo.
 */
export function loft(rings, materials, { bottom = true, top = true } = {}) {
  const size = rings[0].length;
  const points = rings.flat();
  const faces = [];
  const material = (i) => (Array.isArray(materials) ? materials[i] : materials);
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < size; i++) {
      const j = (i + 1) % size;
      const [a, b, c, d] = [r * size + i, (r + 1) * size + i, (r + 1) * size + j, r * size + j];
      // De las dos diagonales, la que deja la arista hacia fuera.
      const normal = cross(minus(points[b], points[a]), minus(points[c], points[a]));
      const outward = dot(normal, minus(points[d], points[a])) <= 0;
      if (outward) faces.push([material(r), a, b, c], [material(r), a, c, d]);
      else faces.push([material(r), a, b, d], [material(r), b, c, d]);
    }
  }
  const ring = [...Array(size).keys()];
  const last = (rings.length - 1) * size;
  if (bottom) for (let i = 1; i + 1 < size; i++) faces.push([material(0), 0, ring[i], ring[i + 1]]);
  if (top) for (let i = 1; i + 1 < size; i++) faces.push([material(rings.length - 2), last, last + i + 1, last + i]);
  return build(points, faces);
}

/** Envolvente convexa de unos pocos puntos: cuñas, mechones, botas, gemas… */
export function hull(points, material) {
  const faces = [];
  const n = points.length;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      for (let c = b + 1; c < n; c++) {
        const normal = unit(cross(minus(points[b], points[a]), minus(points[c], points[a])));
        let [front, back] = [false, false];
        for (let i = 0; i < n; i++) {
          if (i === a || i === b || i === c) continue;
          const side = dot(normal, minus(points[i], points[a]));
          if (side > 1e-4) front = true;
          if (side < -1e-4) back = true;
        }
        if (front && back) continue;
        faces.push(front ? [material, a, c, b] : [material, a, b, c]);
      }
    }
  }
  return build(points, faces);
}

/**
 * Banda abierta entre dos líneas de puntos, con cara exterior e interior: cuellos y
 * capuchas. Los puntos van de la derecha del pecho a la izquierda, pasando por la nuca.
 */
export function strip(lower, upper, outside, inside) {
  const size = lower.length;
  const faces = [];
  for (let i = 0; i + 1 < size; i++) {
    const [a, b, c, d] = [i, size + i, size + i + 1, i + 1];
    faces.push([outside, a, b, c], [outside, a, c, d], [inside, a, c, b], [inside, a, d, c]);
  }
  return build([...lower, ...upper], faces);
}

/** Láminas pegadas a una superficie (solapas, bolsillos): polígonos sueltos con su cara. */
export function sheets(polygons, outward) {
  const points = [];
  const faces = [];
  for (const [material, ...corners] of polygons) {
    const start = points.length;
    points.push(...corners);
    const normal = cross(minus(corners[1], corners[0]), minus(corners[2], corners[0]));
    const order = corners.map((_, i) => start + i);
    if (dot(normal, outward) < 0) order.reverse();
    faces.push([material, ...order]);
  }
  return build(points, faces);
}

/** Junta varias piezas en una; se pintan en el orden dado. */
export function group(...pieces) {
  const total = pieces.reduce((sum, piece) => sum + piece.points.length / 3, 0);
  const merged = { points: new Float32Array(total * 3), loose: null, faces: [] };
  let start = 0;
  for (const piece of pieces) {
    merged.points.set(piece.points, start * 3);
    if (piece.loose) {
      merged.loose ??= new Float32Array(total);
      merged.loose.set(piece.loose, start);
    }
    for (const face of piece.faces) {
      merged.faces.push({ ...face, corners: face.corners.map((i) => i + start) });
    }
    start += piece.points.length / 3;
  }
  return merged;
}

/** La pieza sin las caras cuyo centro cumple `test`: abre huecos en una malla. */
export function without(piece, test) {
  const corner = (i) => piece.points.subarray(i * 3, i * 3 + 3);
  const faces = piece.faces.filter(({ corners }) => !test(middle(corners.map(corner))));
  return { ...piece, faces };
}

/** La misma pieza al otro lado del cuerpo. */
export function mirror(piece) {
  return {
    points: piece.points.map((value, i) => (i % 3 ? value : -value)),
    loose: piece.loose,
    faces: piece.faces.map(({ material, corners, normal: [x, y, z] }) => ({
      material,
      corners: [...corners].reverse(),
      normal: [-x, y, z],
    })),
  };
}

// --- Escena -------------------------------------------------------------------------------

const MAX_POINTS = 1400;

/** Piezas colocadas en un frame. Los puntos viven en un búfer que se reutiliza. */
export class Stage {
  #points = new Float32Array(MAX_POINTS * 3);
  #used = 0;

  clear() {
    this.#used = 0;
  }

  /**
   * Coloca una pieza y devuelve lo que `paint` y `shadow` necesitan.
   * `drag` { x, y, z, turn }: desvío de los puntos sueltos al completo (peso 1).
   */
  add(piece, matrix, origin, ramps, { bias = 0, drag = null, scale = 1 } = {}) {
    const start = this.#used;
    const out = this.#points;
    const { points, loose } = piece;
    this.#used += points.length;
    for (let i = 0; i < points.length; i += 3) {
      const [px, py, pz] = [points[i] * scale, points[i + 1] * scale, points[i + 2] * scale];
      let x = matrix[0] * px + matrix[1] * py + matrix[2] * pz;
      let y = matrix[3] * px + matrix[4] * py + matrix[5] * pz;
      let z = matrix[6] * px + matrix[7] * py + matrix[8] * pz;
      const weight = loose && drag ? loose[i / 3] : 0;
      if (weight) {
        const [c, s] = [Math.cos(drag.turn * weight), Math.sin(drag.turn * weight)];
        [x, y] = [x * c + y * s + drag.x * weight, y * c - x * s + drag.y * weight];
        z += drag.z * weight;
      }
      out[start + i] = origin[0] + x;
      out[start + i + 1] = origin[1] + y;
      out[start + i + 2] = origin[2] + z;
    }
    return { piece, start, matrix, ramps, bias };
  }

  /** Profundidad media de una pieza colocada: mayor, más cerca de la cámara. */
  depth({ piece, start }) {
    let sum = 0;
    for (let i = 1; i < piece.points.length; i += 3) sum += this.#points[start + i];
    return sum / (piece.points.length / 3);
  }

  #trace(ctx, { corners }, start) {
    const p = this.#points;
    for (let i = 0; i < corners.length; i++) {
      const at = start + corners[i] * 3;
      const [x, y] = [p[at], p[at + 1] * DEPTH - p[at + 2] * UP];
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  #faces(face, start) {
    const p = this.#points;
    const { corners } = face;
    let area = 0;
    for (let i = 0; i < corners.length; i++) {
      const a = start + corners[i] * 3;
      const b = start + corners[(i + 1) % corners.length] * 3;
      area += p[a] * (p[b + 1] * DEPTH - p[b + 2] * UP) - p[b] * (p[a + 1] * DEPTH - p[a + 2] * UP);
    }
    return area > 0.02;
  }

  /** Parte una pieza que rodea a otra en lo que queda detrás y delante de `depth`. */
  split(item, depth) {
    return [{ ...item, side: -1, depth }, { ...item, side: 1, depth }];
  }

  #side({ corners }, start, depth) {
    let sum = 0;
    for (const i of corners) sum += this.#points[start + i * 3 + 1];
    return sum / corners.length < depth ? -1 : 1;
  }

  /** Pinta solo las caras que miran a cámara, agrupadas por color. */
  paint(ctx, { piece, start, matrix: m, ramps, bias, side, depth }) {
    const groups = new Map();
    let base = null;
    for (const face of piece.faces) {
      if (!this.#faces(face, start)) continue;
      if (side && this.#side(face, start, depth) !== side) continue;
      const [x, y, z] = face.normal;
      const light =
        (m[0] * x + m[1] * y + m[2] * z) * LIGHT[0] +
        (m[3] * x + m[4] * y + m[5] * z) * LIGHT[1] +
        (m[6] * x + m[7] * y + m[8] * z) * LIGHT[2];
      let tone = 0;
      while (tone < CUTS.length && light > CUTS[tone]) tone++;
      const tones = ramps[face.material];
      base ??= tones[2];
      const color = tones[Math.max(0, Math.min(CUTS.length, tone + bias))];
      const list = groups.get(color);
      if (list) list.push(face);
      else groups.set(color, [face]);
    }
    if (!base) return;
    // Primero la silueta entera: así no asoma el fondo por las juntas entre facetas.
    if (groups.size > 1) {
      ctx.beginPath();
      for (const list of groups.values()) for (const face of list) this.#trace(ctx, face, start);
      ctx.fillStyle = base;
      ctx.fill();
    }
    for (const [color, list] of groups) {
      ctx.beginPath();
      for (const face of list) this.#trace(ctx, face, start);
      ctx.fillStyle = color;
      ctx.fill();
    }
  }

  /**
   * Añade al trazo la sombra de unas piezas. `flatten(x, y, z)` dice dónde cae cada punto;
   * por defecto, sobre el suelo. Quien llama rellena una sola vez, así las sombras que se
   * cruzan no se oscurecen entre sí.
   */
  traceShadow(ctx, items, { x: dx = 0, y: dy = 0 } = {}, flatten = castOnFloor) {
    for (const { piece, start } of items) {
      const flat = [];
      for (let i = 0; i < piece.points.length; i += 3) {
        const at = start + i;
        const [x, y] = flatten(this.#points[at], this.#points[at + 1], this.#points[at + 2]);
        flat.push([x + dx, y + dy]);
      }
      traceShape(ctx, outline(flat));
    }
  }
}

/** Añade un polígono `[[x, y], …]` al trazo, siempre en el sentido de las agujas. */
export function traceShape(ctx, points) {
  const area = points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return sum + x * ny - nx * y;
  }, 0);
  const ordered = area < 0 ? [...points].reverse() : points;
  ordered.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

const castOnFloor = (x, y, z) => [x + z * SHADOW.x, y * DEPTH + z * SHADOW.y];

/** Sombra sobre algo que está justo detrás, como el respaldo del sillón. */
export const castBehind = (distance) => (x, y, z) => [
  x + distance * SHADOW.x * 1.6,
  y * DEPTH - z * UP + distance * SHADOW.y * 1.6,
];

/** Contorno convexo de puntos 2D. */
function outline(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const chainOut = [];
    for (const p of list) {
      while (chainOut.length > 1) {
        const [a, b] = chainOut.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        chainOut.pop();
      }
      chainOut.push(p);
    }
    chainOut.pop();
    return chainOut;
  };
  return [...half(points), ...half([...points].reverse())];
}
