// Burbuja de diálogo: papel recortado en diagonal, con un pliegue en sombra y el canto del
// color de quien habla.
import { COLORS, FONT, alpha, mix, polygon } from "./palette.js";

const TYPE = `600 13px ${FONT}`;
const LINE = 17;
const MAX_WIDTH = 176;
const MAX_LINES = 4;
const PAD = { left: 14, right: 13, y: 8 };
const CUT = 9;
/** Cuánto asoma la sombra sólida por abajo y a la derecha. */
export const LIFT = 3;
/** Papel en penumbra: el pliegue y la cuña. */
export const FOLD = mix(COLORS.cream, COLORS.wood, 0.34);

const graphemes = new Intl.Segmenter("es", { granularity: "grapheme" });
/** Letras tal como se ven: un emoji compuesto cuenta como una. */
const letters = (text) => Array.from(graphemes.segment(text), ({ segment }) => segment);

function wrap(text, fits) {
  const lines = [""];
  const add = (piece, glue) => {
    const joined = lines.at(-1) ? lines.at(-1) + glue + piece : piece;
    if (!fits(joined)) return false;
    lines[lines.length - 1] = joined;
    return true;
  };
  for (const word of text.split(" ")) {
    if (add(word, " ")) continue;
    if (lines.at(-1)) lines.push("");
    if (add(word, "")) continue;
    // Una palabra más ancha que la burbuja se parte.
    for (const letter of letters(word)) if (!add(letter, "")) lines.push(letter);
  }
  return lines;
}

/**
 * Reparte el texto en líneas parejas; con `extra`, en más líneas y más estrecha. Lo que no cabe
 * se corta: entero está en el chat.
 */
export function layoutBubble(ctx, text, extra = 0) {
  ctx.font = TYPE;
  const measure = (line) => ctx.measureText(line).width;
  const within = (limit) => wrap(text, (line) => measure(line) <= limit);
  let lines = within(MAX_WIDTH);
  if (lines.length > MAX_LINES) {
    lines.length = MAX_LINES;
    const last = letters(lines.at(-1));
    while (last.length && measure(`${last.join("")}…`) > MAX_WIDTH) last.pop();
    lines[MAX_LINES - 1] = `${last.join("").trimEnd()}…`;
  } else {
    const most = Math.min(MAX_LINES, lines.length + extra);
    for (let limit = MAX_WIDTH - 8; limit > 64; limit -= 8) {
      const tighter = within(limit);
      if (tighter.length > most) break;
      lines = tighter;
    }
  }
  const width = Math.min(MAX_WIDTH, Math.max(...lines.map(measure)));
  return {
    lines,
    width: Math.max(44, Math.ceil(width) + PAD.left + PAD.right),
    height: lines.length * LINE + PAD.y * 2 - 4,
  };
}

/** Dibuja la burbuja con su esquina superior izquierda en (0, 0). */
export function drawBubble(ctx, { lines, width: w, height: h }, accent) {
  const plate = (d) => [d, d, w - CUT + d, d, w + d, CUT + d, w + d, h + d, CUT + d, h + d, d, h - CUT + d];
  polygon(ctx, plate(LIFT), alpha(COLORS.abyss, 0.55));
  polygon(ctx, plate(0), COLORS.cream);
  const fold = Math.min(30, w * 0.24);
  polygon(ctx, [w - fold + h * 0.2, 0, w - CUT, 0, w, CUT, w, h, w - fold - h * 0.2, h], FOLD);
  polygon(ctx, [0, 0, 5, 0, 5, h - CUT + 5, 0, h - CUT], accent);
  ctx.font = TYPE;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = COLORS.abyss;
  lines.forEach((line, i) => ctx.fillText(line, PAD.left, PAD.y + LINE * (i + 0.5) - 1.4));
}
