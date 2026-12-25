// Portada: tres conocidos en el sillón y un sitio libre. Ilustra la pantalla de cuenta.
import { animate, bake, fitCanvas } from "./dom.js";
import { paintVignette } from "./draw/atmosphere.js";
import { Figure, HAIR_COLORS, OUTFIT_COLORS, SKIN_COLORS, dye } from "./draw/character.js";
import { traceShape } from "./draw/facets.js";
import { COLORS, polygon } from "./draw/palette.js";
import {
  LOUNGE,
  drawLampLight,
  drawLoungeBackdrop,
  drawLoungeFurniture,
  frameLounge,
  lampFoot,
  sofaShape,
} from "./draw/scenery.js";

/** Trozo de la escena que tiene que verse siempre, en unidades de la sala. */
const FRAME = { width: 452, height: 470 };
/** Ancho del formulario, que tapa la derecha (ver .auth-panel en styles.css). */
const panelWidth = (width) => Math.min(470, width * 0.52) - 36;

const guest = (x, hair, hairColor, skin, outfit, cut, act) => ({
  x,
  act,
  figure: new Figure({
    hair_style: hair,
    hair_color: HAIR_COLORS[hairColor],
    skin_color: SKIN_COLORS[skin],
    outfit_color: dye(OUTFIT_COLORS[outfit], cut),
  }),
});

/** 0..1: sube y baja con suavidad durante `length` segundos de cada `every`. */
const pulse = (time, every, length, offset = 0) => {
  const t = ((time + offset) % every) / length;
  return t < 1 ? Math.min(1, Math.sin(t * Math.PI) * 2.4) : 0;
};

const toward = (x) => ({ x: Math.sin(x), y: Math.cos(x) });
const guests = [
  // Comenta la jugada mirando la pantalla de al lado.
  guest(480, "curly", 0, 4, 2, 2, (time) => ({ facing: toward(0.85), voice: pulse(time, 7, 3.4) })),
  // Comparte pantalla.
  guest(560, "short", 1, 1, 4, 1, (time) => ({ facing: toward(Math.sin(time * 0.5) * 0.16), streaming: true })),
  // El sitio 640 queda libre. Quien está al lado te saluda de vez en cuando.
  guest(720, "long", 2, 0, 5, 3, (time) => {
    const wave = pulse(time, 9, 2.8, 7.4);
    return { facing: toward(-0.8 + wave * 0.75), wave };
  }),
];

/** Chispas: rombos de dos planos, como el punto de la i del logotipo. */
const sparks = Array.from({ length: 13 }, (_, i) => {
  const seed = (n) => Math.abs(Math.sin(i * 47.3 + n * 91.7) * 9301) % 1;
  return {
    x: 376 + ((i * 0.618) % 1) * 450,
    speed: 0.028 + seed(1) * 0.026,
    phase: seed(2),
    size: 2.4 + seed(3) * 3.4,
    sway: 6 + seed(4) * 9,
    colors: i % 3 ? [COLORS.ember, "#B92B3E"] : [COLORS.amber, "#A8640F"],
  };
});

function drawSparks(ctx, time) {
  for (const { x, speed, phase, size, sway, colors } of sparks) {
    const life = (phase + time * speed) % 1;
    const y = 420 - life * 330;
    const cx = x + Math.sin(life * 9 + phase * 6) * sway;
    const tall = size * Math.min(1, Math.sin(life * Math.PI) * 3);
    const wide = tall * 0.76 * Math.cos(time * 1.3 + phase * 6);
    polygon(ctx, [cx, y - tall, cx, y + tall, cx - Math.abs(wide), y], colors[wide > 0 ? 0 : 1]);
    polygon(ctx, [cx, y - tall, cx + Math.abs(wide), y, cx, y + tall], colors[wide > 0 ? 1 : 0]);
  }
}

export function setupCover(canvas) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let layers;
  let last = 0;

  animate(canvas, (now) => {
    const { ctx, width, height } = fitCanvas(canvas);
    const dpr = canvas.width / width;
    const open = width - panelWidth(width);
    const scale = Math.min(open / FRAME.width, height / FRAME.height);
    const place = (layer) => frameLounge(layer, open, height, scale);
    const key = `${width} ${height} ${dpr}`;
    if (layers?.key !== key) {
      const layer = (paint) => bake(width, height, dpr, (target) => {
        place(target);
        paint(target);
      });
      layers = {
        key,
        backdrop: layer(drawLoungeBackdrop),
        furniture: layer(drawLoungeFurniture),
        vignette: bake(width, height, 0.5, (target) => paintVignette(target, width, height)),
      };
    }
    const time = still.matches ? 1 : now;
    const dt = Math.min(0.05, Math.max(0.001, now - last));
    last = now;
    const stamp = (layer) => ctx.drawImage(layer.canvas, 0, 0, layer.width, layer.height);

    stamp(layers.backdrop);
    ctx.save();
    place(ctx);
    drawSparks(ctx, time);
    ctx.restore();
    stamp(layers.furniture);

    ctx.save();
    place(ctx);
    for (const { figure, act } of guests) figure.animate(dt, { seated: true, time, ...act(time) });
    ctx.save();
    ctx.beginPath();
    traceShape(ctx, sofaShape(LOUNGE.sofa));
    ctx.clip();
    for (const { figure, x } of guests) {
      ctx.save();
      ctx.translate(x, 470);
      figure.drawBackShadow(ctx);
      ctx.restore();
    }
    ctx.restore();
    for (const { figure, x } of guests) {
      ctx.save();
      ctx.translate(x, 470);
      figure.draw(ctx);
      ctx.restore();
    }
    const foot = lampFoot(LOUNGE.sofa);
    ctx.translate(foot.x, foot.y);
    drawLampLight(ctx);
    ctx.restore();
    stamp(layers.vignette);
  });
}
