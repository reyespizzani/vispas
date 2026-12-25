// Decorado de la sala. Se pinta una sola vez en capas estáticas (ver room/renderer.js).
import { COLORS, ellipse, roundRect, shade } from "./palette.js";

const WALL = "#2A3B59";
const WOOD = "#E9D2AC";
const SOFA = COLORS.terracotta;

export function drawRoom(ctx, world) {
  const { width, height, floor, sofa } = world;
  const wallBottom = floor.y - 14;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 30);
  ctx.clip();

  drawFloor(ctx, width, height, wallBottom);
  drawWall(ctx, width, wallBottom);
  drawRug(ctx, sofa);

  drawShelf(ctx, 92, wallBottom);
  drawFrame(ctx, 316, 44, 62, 76, COLORS.mustard);
  drawFrame(ctx, 392, 62, 48, 48, "#8FB6C9");
  drawWindow(ctx, width / 2, 24);
  drawFrame(ctx, 772, 52, 84, 60, COLORS.terracotta);
  drawLamp(ctx, 925, wallBottom + 12);
  drawPlant(ctx, 1080, wallBottom + 14);
  ctx.restore();
}

function drawFloor(ctx, width, height, top) {
  ctx.fillStyle = WOOD;
  ctx.fillRect(0, top, width, height - top);
  const plank = 40;
  for (let row = 0, y = top; y < height; row++, y += plank) {
    // Tablones a matajuntas, con tonos deterministas para que no parpadeen al redimensionar.
    for (let x = -((row * 137) % 260), i = 0; x < width; x += 260, i++) {
      const tone = ((row * 7 + i * 13) % 5) / 5;
      ctx.fillStyle = shade(WOOD, -0.015 - tone * 0.05);
      ctx.fillRect(x, y, 258.5, plank - 1.5);
    }
  }
  // Luz cálida en el centro, penumbra en los bordes.
  const light = ctx.createRadialGradient(width / 2, 460, 120, width / 2, 460, 760);
  light.addColorStop(0, "rgba(255, 244, 214, 0.35)");
  light.addColorStop(0.55, "rgba(255, 244, 214, 0)");
  light.addColorStop(1, "rgba(94, 52, 30, 0.28)");
  ctx.fillStyle = light;
  ctx.fillRect(0, top, width, height - top);
}

function drawWall(ctx, width, bottom) {
  const paint = ctx.createLinearGradient(0, 0, 0, bottom);
  paint.addColorStop(0, shade(WALL, -0.18));
  paint.addColorStop(1, WALL);
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, width, bottom);

  ctx.fillStyle = COLORS.cream;
  ctx.fillRect(0, bottom - 12, width, 12);
  ctx.fillStyle = shade(COLORS.cream, -0.14);
  ctx.fillRect(0, bottom - 3, width, 3);

  const shadow = ctx.createLinearGradient(0, bottom, 0, bottom + 26);
  shadow.addColorStop(0, "rgba(70, 38, 22, 0.32)");
  shadow.addColorStop(1, "rgba(70, 38, 22, 0)");
  ctx.fillStyle = shadow;
  ctx.fillRect(0, bottom, width, 26);
}

function drawRug(ctx, sofa) {
  const [w, h] = [740, 330];
  const x = sofa.x + sofa.w / 2 - w / 2;
  const y = sofa.y - 55;
  ctx.save();
  ctx.shadowColor = "rgba(70, 38, 22, 0.35)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 5;
  roundRect(ctx, x, y, w, h, 60, "#253758");
  ctx.restore();

  ctx.lineWidth = 5;
  ctx.strokeStyle = COLORS.mustard;
  ctx.beginPath();
  ctx.roundRect(x + 18, y + 18, w - 36, h - 36, 46);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(246, 237, 221, 0.4)";
  ctx.beginPath();
  ctx.roundRect(x + 30, y + 30, w - 60, h - 60, 36);
  ctx.stroke();

  // Rombos en la zona libre frente al sillón.
  for (let i = 0; i < 9; i++) {
    const cx = x + w / 2 + (i - 4) * 66;
    const cy = y + h - 74;
    const size = i % 2 ? 9 : 15;
    ctx.beginPath();
    ctx.moveTo(cx, cy - size);
    ctx.lineTo(cx + size, cy);
    ctx.lineTo(cx, cy + size);
    ctx.lineTo(cx - size, cy);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? "rgba(246, 237, 221, 0.5)" : COLORS.terracotta;
    ctx.fill();
  }
}

function drawWindow(ctx, cx, y) {
  const [w, h] = [216, 106];
  const x = cx - w / 2;
  roundRect(ctx, x - 8, y - 8, w + 16, h + 16, 12, COLORS.cream);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.clip();
  const sky = ctx.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, "#101B38");
  sky.addColorStop(1, "#3F4F86");
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, h);
  ellipse(ctx, x + w - 62, y + 34, 15, 15, "#F8E7B4");
  ellipse(ctx, x + w - 55, y + 29, 13, 13, "#18244A");
  for (const [sx, sy, r] of [[50, 22, 1.6], [80, 50, 1.2], [96, 18, 1.2], [130, 60, 1.5], [64, 72, 1], [176, 68, 1.2]]) {
    ellipse(ctx, x + sx, y + sy, r, r, "#FDF6DF");
  }
  ellipse(ctx, x + 50, y + h + 12, 90, 34, "#22305A");
  ellipse(ctx, x + 170, y + h + 14, 100, 30, "#1B274C");
  ctx.restore();
  roundRect(ctx, cx - 3, y, 6, h, 0, COLORS.cream);

  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(cx + side * (w / 2 + 14), y - 14);
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-34, 0);
    ctx.quadraticCurveTo(-24, 74, 2, 84);
    ctx.lineTo(6, 134);
    ctx.lineTo(18, 134);
    ctx.closePath();
    ctx.fillStyle = COLORS.wine;
    ctx.fill();
    ctx.strokeStyle = shade(COLORS.wine, 0.16);
    ctx.lineWidth = 2;
    for (const top of [-20, -6, 6]) {
      ctx.beginPath();
      ctx.moveTo(top, 4);
      ctx.quadraticCurveTo(top + 6, 64, 8, 82);
      ctx.stroke();
    }
    roundRect(ctx, 0, 80, 17, 8, 4, COLORS.mustard);
    ctx.restore();
  }
  roundRect(ctx, x - 40, y - 18, w + 80, 7, 3.5, COLORS.mustard);
}

function drawFrame(ctx, x, y, w, h, color) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, x, y, w, h, 5, COLORS.cream);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 6, y + 6, w - 12, h - 12, 2);
  ctx.clip();
  ctx.fillStyle = shade(color, 0.55);
  ctx.fillRect(x, y, w, h);
  ellipse(ctx, x + w * 0.62, y + h * 0.4, w * 0.17, w * 0.17, color);
  ellipse(ctx, x + w * 0.3, y + h, w * 0.5, h * 0.32, shade(color, -0.25));
  ellipse(ctx, x + w * 0.85, y + h * 1.05, w * 0.45, h * 0.3, shade(color, -0.45));
  ctx.restore();
}

function drawShelf(ctx, x, base) {
  const [w, h] = [168, 128];
  const y = base + 8 - h;
  const wood = "#8A5A3B";
  ctx.save();
  ctx.shadowColor = "rgba(40, 20, 12, 0.4)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  roundRect(ctx, x, y, w, h, 8, wood);
  ctx.restore();
  const books = [COLORS.terracotta, COLORS.mustard, COLORS.cream, "#5F86A6", COLORS.wine, "#6B9072"];
  for (let row = 0; row < 2; row++) {
    const top = y + 9 + row * 58;
    roundRect(ctx, x + 9, top, w - 18, 50, 4, shade(wood, -0.42));
    let bx = x + 15 + row * 46;
    for (let i = 0; i < 8; i++) {
      const bw = 9 + ((i * 5 + row * 3) % 4) * 2;
      if (bx + bw > x + w - 11) break;
      const bh = 32 + ((i * 7 + row * 5) % 4) * 4;
      roundRect(ctx, bx, top + 50 - bh, bw, bh, 2, books[(i + row * 2) % books.length]);
      bx += bw + 2;
    }
  }
  ellipse(ctx, x + 34, y + 104, 14, 11, COLORS.cream); // jarrón
  roundRect(ctx, x + 29, y + 84, 10, 14, 3, COLORS.cream);
}

function drawLamp(ctx, x, base) {
  const glow = ctx.createRadialGradient(x, base - 122, 8, x, base - 110, 150);
  glow.addColorStop(0, "rgba(255, 214, 130, 0.5)");
  glow.addColorStop(1, "rgba(255, 214, 130, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(x - 160, base - 270, 320, 330);
  ellipse(ctx, x, base, 26, 7, "rgba(60, 32, 18, 0.35)");
  ellipse(ctx, x, base - 3, 20, 6, "#3A2A24");
  roundRect(ctx, x - 2.5, base - 108, 5, 106, 2, "#3A2A24");
  ctx.beginPath();
  ctx.moveTo(x - 18, base - 146);
  ctx.lineTo(x + 18, base - 146);
  ctx.lineTo(x + 32, base - 102);
  ctx.quadraticCurveTo(x, base - 96, x - 32, base - 102);
  ctx.closePath();
  ctx.fillStyle = "#F7D488";
  ctx.fill();
}

function drawPlant(ctx, x, base) {
  ellipse(ctx, x, base, 36, 9, "rgba(60, 32, 18, 0.35)");
  const leaves = [[-1.05, 74], [-0.62, 96], [-0.2, 108], [0.22, 104], [0.66, 92], [1.08, 70]];
  leaves.forEach(([angle, length], i) => {
    ctx.save();
    ctx.translate(x, base - 40);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-19, -length * 0.55, 0, -length);
    ctx.quadraticCurveTo(19, -length * 0.55, 0, 0);
    ctx.fillStyle = i % 2 ? "#5E8A67" : "#4A7455";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(0, -length + 12);
    ctx.stroke();
    ctx.restore();
  });
  ctx.beginPath();
  ctx.moveTo(x - 27, base - 46);
  ctx.lineTo(x + 27, base - 46);
  ctx.lineTo(x + 20, base - 2);
  ctx.quadraticCurveTo(x, base + 4, x - 20, base - 2);
  ctx.closePath();
  ctx.fillStyle = COLORS.mustard;
  ctx.fill();
  roundRect(ctx, x - 30, base - 50, 60, 11, 5, shade(COLORS.mustard, 0.18));
}

/** Sillón visto de frente. `sofa` es su huella en el suelo; el respaldo sube por encima. */
export function drawSofa(ctx, sofa, seatCount) {
  const { x, y, w, h } = sofa;
  const arm = 36;
  const inner = { x: x + arm - 1, w: w - arm * 2 + 2 };
  const cushion = inner.w / seatCount;

  // Sombra suave en el suelo
  ctx.save();
  ctx.shadowColor = "rgba(8, 12, 26, 0.6)";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, x + 6, y + 6, w - 12, h - 8, 26, shade(SOFA, -0.55));
  ctx.restore();
  for (const lx of [x + 18, x + w - 32]) roundRect(ctx, lx, y + h - 8, 14, 15, 4, "#4A2C20");

  // Respaldo
  const back = ctx.createLinearGradient(0, y - 66, 0, y + 30);
  back.addColorStop(0, shade(SOFA, -0.06));
  back.addColorStop(1, shade(SOFA, -0.34));
  roundRect(ctx, x + 12, y - 66, w - 24, 120, [34, 34, 10, 10], back);
  for (let i = 0; i < seatCount; i++) {
    const cx = inner.x + i * cushion;
    const fill = ctx.createLinearGradient(0, y - 54, 0, y + 26);
    fill.addColorStop(0, shade(SOFA, 0.1));
    fill.addColorStop(1, shade(SOFA, -0.16));
    roundRect(ctx, cx + 2, y - 54, cushion - 4, 82, 17, fill);
    ellipse(ctx, cx + cushion / 2, y - 15, 3, 3, shade(SOFA, -0.36));
  }

  // Manta sobre el respaldo
  ctx.save();
  ctx.translate(x + w - 118, y - 70);
  roundRect(ctx, 0, 0, 50, 62, [9, 9, 4, 4], COLORS.cream);
  for (const [top, color] of [[34, COLORS.mustard], [43, COLORS.wine]]) {
    ctx.fillStyle = color;
    ctx.fillRect(0, top, 50, 4);
  }
  for (let i = 0; i < 9; i++) roundRect(ctx, 2 + i * 5.4, 60, 2.4, 7, 1, shade(COLORS.cream, -0.1));
  ctx.restore();

  // Frente y asientos
  roundRect(ctx, inner.x - 6, y + 56, inner.w + 12, h - 60, 8, shade(SOFA, -0.42));
  for (let i = 0; i < seatCount; i++) {
    const cx = inner.x + i * cushion;
    roundRect(ctx, cx + 1, y + 26, cushion - 2, 50, 14, shade(SOFA, -0.2));
    const fill = ctx.createLinearGradient(0, y + 20, 0, y + 66);
    fill.addColorStop(0, shade(SOFA, 0.02));
    fill.addColorStop(1, shade(SOFA, 0.2));
    roundRect(ctx, cx + 1, y + 20, cushion - 2, 46, 14, fill);
  }

  // Cojín mostaza en la esquina
  ctx.save();
  ctx.translate(inner.x + 17, y + 12);
  ctx.rotate(-0.22);
  roundRect(ctx, -18, -20, 38, 38, 10, COLORS.mustard);
  ctx.strokeStyle = shade(COLORS.mustard, 0.35);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-13, -15, 28, 28, 7);
  ctx.stroke();
  ctx.restore();

  // Brazos
  for (const ax of [x - 2, x + w - arm - 4]) {
    const side = ctx.createLinearGradient(0, y - 20, 0, y + h);
    side.addColorStop(0, shade(SOFA, -0.04));
    side.addColorStop(1, shade(SOFA, -0.32));
    roundRect(ctx, ax, y - 20, arm + 6, h + 14, [20, 20, 10, 10], side);
    roundRect(ctx, ax + 4, y - 17, arm - 2, 56, 17, shade(SOFA, 0.1));
  }
}
