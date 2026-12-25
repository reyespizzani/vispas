// Personaje ilustrado. Se dibuja con los pies en (0,0) y mide unas 95 unidades de alto.
import { COLORS, ellipse, roundRect, shade } from "./palette.js";
import { drawScreenHead } from "./screen.js";

export const HAIR_STYLES = [
  ["short", "Corto"],
  ["long", "Largo"],
  ["curly", "Rizado"],
  ["bun", "Moño"],
];
export const HAIR_COLORS = ["#2B2118", "#6B4226", "#B5682D", "#E3B75B", "#A8432F", "#5D719C", "#E9E2D6"];
export const SKIN_COLORS = ["#FBD9BD", "#F0BE98", "#D99B6C", "#B87547", "#8A5230", "#5C3520"];
export const OUTFIT_COLORS = ["#C2553D", "#7A2E3A", "#E0A53B", "#3E6296", "#6B9072", "#EADBC0", "#4A4F63"];

export const DEFAULT_APPEARANCE = {
  hair_style: "short",
  hair_color: HAIR_COLORS[1],
  skin_color: SKIN_COLORS[1],
  outfit_color: OUTFIT_COLORS[3],
};

const PANTS = "#4A5C86";
const SHOES = "#F0E4D0";
const INK = "#2A1D1A";
const HEAD_Y = -68;
const STANDING = {
  facing: { x: 0, y: 1 },
  walkPhase: 0,
  moving: 0,
  seated: false,
  punch: 0, // extensión del brazo, 0..1
  hurt: 0, // 1 recién golpeado .. 0 recuperado
  streaming: false,
  screen: null, // <video> que mostrar en la cabeza-pantalla
  time: 0,
};

export function drawCharacter(ctx, appearance, pose) {
  const p = { ...STANDING, ...pose };
  const fromBehind = p.facing.y < -0.5 && !p.seated;
  const bob = p.moving * Math.abs(Math.sin(p.walkPhase)) * 2.5 + Math.sin(p.time * 2) * 0.6;

  ctx.save();
  if (p.seated) {
    drawSeatedLegs(ctx);
    ctx.translate(0, -2);
  } else {
    drawLegs(ctx, p);
  }
  if (p.hurt > 0) ctx.rotate(Math.sin(p.hurt * 18) * 0.12 * p.hurt);
  ctx.translate(0, -bob);

  // El brazo que golpea queda detrás del cuerpo si mira hacia el fondo.
  if (fromBehind) drawArms(ctx, appearance, p);
  if (!p.streaming) drawHairBehind(ctx, appearance, p, fromBehind);
  drawTorso(ctx, appearance, p, fromBehind);
  if (p.streaming) drawScreenHead(ctx, 0, HEAD_Y - 6, p.time, p.screen);
  else drawHead(ctx, appearance, p, fromBehind);
  if (!fromBehind) drawArms(ctx, appearance, p);
  ctx.restore();
}

/** Aro alrededor de la cabeza de quien habla. `level` va de 0 a 1. */
export function drawVoiceRing(ctx, { level, seated, streaming, time }) {
  if (level < 0.02) return;
  const y = HEAD_Y - (seated ? 2 : 0) - (streaming ? 6 : 0);
  const [rx, ry] = streaming ? [44, 33] : [30, 29];
  ctx.save();
  for (const [phase, width] of [[0, 3.5], [0.5, 2]]) {
    // Dos ondas desfasadas que crecen y se desvanecen.
    const t = (time * 1.3 + phase) % 1;
    ctx.beginPath();
    ctx.ellipse(0, y, rx + t * 9, ry + t * 9, 0, 0, Math.PI * 2);
    ctx.globalAlpha = level * (1 - t) * 0.9;
    ctx.strokeStyle = COLORS.voice;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.globalAlpha = level * 0.35;
  ctx.fillStyle = COLORS.voice;
  ctx.fill();
  ctx.globalAlpha = level;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.restore();
}

/** Solo la cabeza, centrada en (0,0): para las miniaturas de peinado. */
export function drawPortrait(ctx, appearance) {
  ctx.save();
  ctx.translate(0, -HEAD_Y);
  drawHairBehind(ctx, appearance, STANDING, false);
  drawHead(ctx, appearance, STANDING, false);
  ctx.restore();
}

function drawLegs(ctx, { walkPhase, moving, facing }) {
  for (const side of [-1, 1]) {
    const swing = Math.sin(walkPhase + (side > 0 ? Math.PI : 0));
    const lift = Math.max(0, swing) * 6 * moving;
    const x = side * 7 + Math.cos(walkPhase + (side > 0 ? Math.PI : 0)) * 4 * moving * facing.x;
    roundRect(ctx, x - 5, -24 - lift, 10, 22, 4, PANTS);
    roundRect(ctx, x - 6.5 + facing.x * 1.5, -6 - lift, 13, 7, 3.5, SHOES);
  }
}

function drawSeatedLegs(ctx) {
  for (const side of [-1, 1]) {
    const x = side * 8;
    roundRect(ctx, x - 6, 2, 12, 26, 5, shade(PANTS, -0.18));
    roundRect(ctx, x - 7, -20, 14, 28, 7, PANTS);
    roundRect(ctx, x - 7, 24, 14, 8, 4, SHOES);
  }
}

function drawTorso(ctx, { outfit_color: color, skin_color: skin }, { facing }, fromBehind) {
  roundRect(ctx, -5, -54, 10, 12, 4, shade(skin, -0.12)); // cuello
  ctx.beginPath();
  ctx.moveTo(-10, -49);
  ctx.quadraticCurveTo(-16, -48, -17, -38);
  ctx.lineTo(-17, -21);
  ctx.quadraticCurveTo(-17, -15, -11, -15);
  ctx.lineTo(11, -15);
  ctx.quadraticCurveTo(17, -15, 17, -21);
  ctx.lineTo(17, -38);
  ctx.quadraticCurveTo(16, -48, 10, -49);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();

  ctx.save();
  ctx.clip();
  roundRect(ctx, -20, -20, 40, 8, 0, shade(color, -0.18)); // elástico
  ellipse(ctx, 15 - facing.x * 26, -32, 8, 24, shade(color, -0.1)); // lado en sombra
  ctx.restore();

  if (!fromBehind) {
    ctx.beginPath();
    ctx.arc(facing.x * 3, -50, 7.5, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.strokeStyle = shade(color, 0.3);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.stroke();
  }
}

function drawArms(ctx, { outfit_color: color, skin_color: skin }, p) {
  const punchSide = p.facing.x >= 0 ? 1 : -1;
  for (const side of [-punchSide, punchSide]) {
    const shoulder = { x: side * 14, y: -42 };
    const swing = Math.sin(p.walkPhase + (side > 0 ? 0 : Math.PI)) * 5 * p.moving;
    const rest = p.seated
      ? { x: side * 13, y: -17 }
      : { x: side * 19 + swing * p.facing.x, y: -23 + swing * 0.5 };
    const k = side === punchSide ? p.punch : 0;
    const reach = { x: p.facing.x * 38, y: -36 + p.facing.y * 24 };
    const hand = { x: rest.x + (reach.x - rest.x) * k, y: rest.y + (reach.y - rest.y) * k };

    ctx.beginPath();
    ctx.moveTo(shoulder.x, shoulder.y);
    ctx.quadraticCurveTo(
      (shoulder.x + hand.x) / 2 + side * 4 * (1 - k),
      (shoulder.y + hand.y) / 2,
      hand.x,
      hand.y,
    );
    ctx.strokeStyle = shade(color, -0.08);
    ctx.lineWidth = 9;
    ctx.lineCap = "round";
    ctx.stroke();
    ellipse(ctx, hand.x, hand.y, 5 + k * 3, 5 + k * 3, skin);
  }
}

function drawHead(ctx, { skin_color: skin, hair_color: hair, hair_style: style }, p, fromBehind) {
  const turn = p.facing.x;
  ctx.save();
  ctx.translate(turn * 1.5, HEAD_Y);

  for (const side of [-1, 1]) ellipse(ctx, side * 20.5 - turn * 2, 3, 4.5, 5.5, shade(skin, -0.1));
  ellipse(ctx, 0, 0, 22, 21, skin);

  if (fromBehind) {
    drawHairBackOfHead(ctx, style, hair);
  } else {
    drawFace(ctx, skin, hair, turn * 8, p.facing.y * 1.5, p);
    drawFringe(ctx, style, hair, turn * 6);
  }
  ctx.restore();
}

function drawFace(ctx, skin, hair, ox, oy, { hurt, time }) {
  const blinking = time % 4.2 > 4.08;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const side of [-1, 1]) {
    // El ojo lejano se estrecha al girar la cabeza.
    const squash = 1 - Math.max(0, (side * ox) / 8) * 0.3;
    const x = ox + side * 7.5 * squash;
    ellipse(ctx, x + side * 2.5, 8 + oy, 3.8 * squash, 2.4, "rgba(214, 84, 70, 0.28)");

    ctx.beginPath();
    if (hurt > 0.05) {
      ctx.moveTo(x + side * 3, -1.5 + oy);
      ctx.lineTo(x - side * 2.5, 1.5 + oy);
      ctx.lineTo(x + side * 3, 4.5 + oy);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (blinking) {
      ctx.moveTo(x - 2.6, 2 + oy);
      ctx.lineTo(x + 2.6, 2 + oy);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    } else {
      ellipse(ctx, x, 1.5 + oy, 2.7 * squash, 3.7, INK);
      ellipse(ctx, x + 0.9, 0.1 + oy, 0.9, 1.1, "#fff");
    }
    ctx.beginPath();
    ctx.moveTo(x - 3 * squash, -5.6 + oy + (side < 0 ? 0.6 : 0));
    ctx.lineTo(x + 3 * squash, -5.6 + oy + (side > 0 ? 0.6 : 0));
    ctx.strokeStyle = shade(hair, -0.25);
    ctx.lineWidth = 1.7;
    ctx.stroke();
  }

  if (hurt > 0.05) {
    ellipse(ctx, ox, 11 + oy, 2.6, 3.2, shade(skin, -0.6));
  } else {
    ctx.beginPath();
    ctx.arc(ox, 7.5 + oy, 3.8, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.strokeStyle = shade(skin, -0.6);
    ctx.lineWidth = 1.7;
    ctx.stroke();
  }
}

/** Mechones que quedan detrás de la cabeza y el cuerpo. */
function drawHairBehind(ctx, { hair_style: style, hair_color: color }, { facing }, fromBehind) {
  const dark = shade(color, -0.2);
  ctx.save();
  ctx.translate(facing.x * -1.5, HEAD_Y);
  if (style === "long" && !fromBehind) roundRect(ctx, -25, -16, 50, 46, [22, 22, 13, 13], dark);
  if (style === "bun") {
    ellipse(ctx, 0, -25, 10.5, 9.5, color);
    ellipse(ctx, 0, -18.5, 7, 3, dark);
  }
  if (style === "curly") {
    for (const [x, y] of [[-21, 5], [21, 5], [-24, -5], [24, -5]]) ellipse(ctx, x, y, 8, 8, dark);
  }
  ctx.restore();
}

/** Pelo por delante cuando se ve la cara; `ox` acompaña el giro. */
function drawFringe(ctx, style, color, ox) {
  if (style === "curly") {
    for (let i = 0; i <= 6; i++) {
      const angle = Math.PI * (1.04 + (i / 6) * 0.92);
      ellipse(ctx, Math.cos(angle) * 20, Math.sin(angle) * 17 - 3, 8.5, 8.5, color);
    }
    for (const x of [-12, -4, 5, 13]) ellipse(ctx, x + ox * 0.6, -14, 6.5, 6, color);
    for (const [x, y] of [[-8, -21], [5, -22]]) ellipse(ctx, x, y, 3.5, 2.5, shade(color, 0.14));
    return;
  }

  ctx.beginPath();
  ctx.moveTo(-23, 2);
  ctx.bezierCurveTo(-25, -31, 25, -31, 23, 2);
  if (style === "short") {
    // Flequillo peinado hacia un lado.
    ctx.quadraticCurveTo(21, -6, 16 + ox * 0.5, -9);
    ctx.quadraticCurveTo(4 + ox, -8, -5 + ox, -15);
    ctx.quadraticCurveTo(-9 + ox, -8, -17 + ox * 0.5, -6);
  } else {
    // Raya en medio.
    ctx.quadraticCurveTo(20, -9, 9 + ox, -11);
    ctx.quadraticCurveTo(3 + ox, -12, ox, -17);
    ctx.quadraticCurveTo(-3 + ox, -12, -9 + ox, -11);
    ctx.quadraticCurveTo(-20, -9, -23, 2);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();

  if (style === "long") {
    for (const side of [-1, 1]) {
      roundRect(ctx, side * 21 - 4.5, -8, 9, 32, 4.5, color);
    }
  }
  ctx.beginPath();
  ctx.ellipse(0, -2, 17, 18, 0, 1.2 * Math.PI, 1.42 * Math.PI);
  ctx.strokeStyle = shade(color, 0.2);
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.stroke();
}

function drawHairBackOfHead(ctx, style, color) {
  if (style === "curly") {
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      ellipse(ctx, Math.cos(angle) * 17, Math.sin(angle) * 14 - 3, 9, 9, color);
    }
  }
  if (style === "long") roundRect(ctx, -24, -8, 48, 42, [20, 20, 13, 13], color);
  ellipse(ctx, 0, -3, 23, style === "long" ? 21 : 20, color);
  ctx.beginPath();
  ctx.ellipse(0, -3, 16, 14, 0, 1.15 * Math.PI, 1.45 * Math.PI);
  ctx.strokeStyle = shade(color, 0.2);
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.stroke();
}
