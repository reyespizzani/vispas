import { COLORS, FONT, roundRect } from "./palette.js";

/**
 * Imagen de ejemplo de una pantalla compartida, dibujada en (0,0)-(w,h).
 * La usan el modo sin LiveKit y las cabezas cuyo vídeo no se está recibiendo.
 */
export function drawScreenContent(ctx, w, h, time) {
  const sweep = (time * 0.25) % 1;
  const background = ctx.createLinearGradient(0, 0, w, h);
  background.addColorStop(0, "#1D4E79");
  background.addColorStop(1, "#123253");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);

  const waves = [
    ["#F2C14E", 0.42, 2.1],
    ["#E9785B", 0.58, -1.6],
    ["#8FD3E8", 0.74, 1.2],
  ];
  for (const [color, level, speed] of waves) {
    ctx.beginPath();
    for (let i = 0; i <= 72; i++) {
      const x = (i / 72) * w;
      const y = h * level + Math.sin(i * 0.167 + time * speed) * h * 0.11;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = h * 0.06;
    ctx.lineCap = "round";
    ctx.stroke();
  }

  // Reflejo que cruza la pantalla.
  const x = (sweep * 1.8 - 0.4) * w;
  const shine = ctx.createLinearGradient(x, 0, x + w * 0.35, 0);
  shine.addColorStop(0, "rgba(255,255,255,0)");
  shine.addColorStop(0.5, "rgba(255,255,255,0.22)");
  shine.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = shine;
  ctx.fillRect(0, 0, w, h);
}

/** Dibuja el fotograma actual cubriendo (0,0)-(w,h), recortando lo que sobre. */
function drawVideoFrame(ctx, video, w, h) {
  const scale = Math.max(w / video.videoWidth, h / video.videoHeight);
  const [sw, sh] = [w / scale, h / scale];
  const [sx, sy] = [(video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2];
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
}

/** Cabeza-pantalla, con el centro del monitor en (cx, cy). `video` es opcional. */
export function drawScreenHead(ctx, cx, cy, time, video) {
  const [w, h] = [70, 48];
  const pulse = 0.75 + Math.sin(time * 3) * 0.25;

  ctx.save();
  ctx.translate(cx - w / 2, cy - h / 2);

  roundRect(ctx, w / 2 - 6, h - 4, 12, 12, 3, "#1B2436"); // cuello
  ctx.save();
  ctx.shadowColor = `rgba(126, 200, 240, ${0.85 * pulse})`;
  ctx.shadowBlur = 26;
  roundRect(ctx, 0, 0, w, h, 10, "#0B1222");
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 6);
  ctx.clip();
  ctx.translate(4, 4);
  if (video?.videoWidth) drawVideoFrame(ctx, video, w - 8, h - 8);
  else drawScreenContent(ctx, w - 8, h - 8, time);
  ctx.restore();

  // Badge LIVE
  roundRect(ctx, w - 30, -9, 38, 17, 8.5, COLORS.live);
  ctx.globalAlpha = pulse;
  ctx.beginPath();
  ctx.arc(w - 22.5, -0.5, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.font = `800 9.5px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("LIVE", w - 17.5, 0);
  ctx.restore();
}
