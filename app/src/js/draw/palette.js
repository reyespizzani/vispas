// Tokens de color y tipografía para Canvas. Son los mismos de `:root` en styles.css.

export const FONT = '"Space Grotesk", "Avenir Next", "Century Gothic", system-ui, sans-serif';

export const COLORS = {
  // Pizarra: lo que rodea la escena y la arquitectura.
  abyss: "#111622",
  slate: "#1A2233",
  // Suelo y madera cálida desaturada.
  woodLight: "#D6C9B8",
  wood: "#BFB09C",
  woodDark: "#9E8E7A",
  // Sombras proyectadas. Nunca negro puro.
  shadow: "#161E2E",
  // Acentos: pocos y con un significado cada uno.
  vermilion: "#E63946", // sillón, impacto, acción principal
  ember: "#FF5A36",
  cyan: "#38BDF8", // pantalla, LIVE, foco
  emerald: "#34D399", // voz
  amber: "#F59E0B", // lámpara, tu personaje
  // Papel: texto y planos de luz.
  cream: "#F4EBDD",
  fog: "#9FADC6", // texto secundario, ausencia
};

// --- Mezclas en OKLab: los tonos intermedios no se ensucian como en RGB -------------

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function toLab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function toHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${channels
    .map((c) => Math.round(gamma(Math.min(1, Math.max(0, c))) * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}

const mixes = new Map();

/** Color a `k` (0..1) de camino entre `from` y `to`. */
export function mix(from, to, k) {
  const id = `${from}${to}${k}`;
  let result = mixes.get(id);
  if (!result) {
    const [a, b] = [toLab(from), toLab(to)];
    result = toHex(a.map((value, i) => value + (b[i] - value) * k));
    mixes.set(id, result);
  }
  return result;
}

/** El color de `options` más parecido a `hex`. */
export function nearest(hex, options) {
  const target = toLab(hex);
  const distance = (option) => Math.hypot(...toLab(option).map((value, i) => value - target[i]));
  return options.reduce((best, option) => (distance(option) < distance(best) ? option : best));
}

/** El mismo color, aclarado lo justo para leerse como texto sobre pizarra. */
export function legible(hex) {
  const [enough, light] = [0.74, toLab(COLORS.cream)[0]];
  const [lightness] = toLab(hex);
  return lightness >= enough ? hex : mix(hex, COLORS.cream, (enough - lightness) / (light - lightness));
}

/** `#RRGGBB` con transparencia. */
export function alpha(hex, opacity) {
  return hex + Math.round(opacity * 255).toString(16).padStart(2, "0");
}

// --- Rampas ------------------------------------------------------------------------

/** Tonos de una rampa, de la sombra profunda al brillo. */
const TONES = 5;
const ramps = new Map();

/** ¿Es un color cálido y vivo (rojos, ocres, rubios)? Los grises y los fríos no lo son. */
export function isWarm(hex) {
  const [, a, b] = toLab(hex);
  return b > 0.012 && Math.hypot(a, b) > 0.045;
}

/**
 * Cinco planos de un mismo material. La sombra vira hacia el vino en los colores cálidos y
 * hacia la pizarra en el resto; la luz, hacia el papel. Los colores oscuros reciben menos
 * luz, para que no se vuelvan grises.
 */
export function ramp(base, dusk = isWarm(base) ? "#451D3A" : "#1B2147") {
  const id = base + dusk;
  let tones = ramps.get(id);
  if (!tones) {
    const [lightness, , warmth] = toLab(base);
    // Sobre los fríos, una luz cálida se agrisa: reciben luz de papel.
    const [light, glow] = warmth < -0.008 ? ["#D3E2F7", "#EDF1F5"] : ["#FFD9A6", "#FFE9C8"];
    tones = [
      mix(base, dusk, 0.66),
      mix(base, dusk, 0.38),
      base,
      mix(base, light, 0.05 + 0.2 * lightness),
      mix(base, glow, 0.12 + 0.36 * lightness),
    ];
    ramps.set(id, tones);
  }
  return tones;
}

/** Rellena un polígono: `[x, y, x, y, …]`. */
export function polygon(ctx, points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}
