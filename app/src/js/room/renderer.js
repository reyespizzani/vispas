// Dibuja la sala. No decide nada: recibe el estado y lo pinta.
import { drawCharacter, drawVoiceRing } from "../draw/character.js";
import { COLORS, FONT, ellipse, roundRect } from "../draw/palette.js";
import { drawRoom, drawSofa } from "../draw/scenery.js";

/** Aire alrededor de la sala para que el HUD no la tape. */
const MARGIN = { x: 24, top: 64, bottom: 88 };
/** Lo que el sillón sobresale de su huella (respaldo y sombra). */
const SOFA_BLEED = { x: 50, top: 100, bottom: 60 };

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.world = world;
    this.view = { scale: 1, x: 0, y: 0, dpr: 1 };
    this.#layout();
  }

  /** Convierte una posición del ratón (píxeles CSS) a coordenadas de la sala. */
  toWorld(clientX, clientY) {
    const { scale, x, y } = this.view;
    return { x: (clientX - x) / scale, y: (clientY - y) / scale };
  }

  #layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
    if (this.background && this.canvas.width === pw && this.canvas.height === ph) return;

    this.canvas.width = pw;
    this.canvas.height = ph;
    const { width, height, sofa, seats } = this.world;
    const scale = Math.max(
      0.2,
      Math.min((w - MARGIN.x * 2) / width, (h - MARGIN.top - MARGIN.bottom) / height),
    );
    this.view = {
      scale,
      dpr,
      x: (w - width * scale) / 2,
      y: MARGIN.top + (h - MARGIN.top - MARGIN.bottom - height * scale) / 2,
    };

    // El decorado no cambia: se pinta una vez por tamaño de ventana.
    this.background = this.#layer(width, height, (ctx) => drawRoom(ctx, this.world));
    const { x: bx, top, bottom } = SOFA_BLEED;
    this.sofa = this.#layer(sofa.w + bx * 2, sofa.h + top + bottom, (ctx) => {
      ctx.translate(bx - sofa.x, top - sofa.y);
      drawSofa(ctx, sofa, seats.length);
    });
  }

  #layer(width, height, paint) {
    const k = this.view.scale * this.view.dpr;
    const layer = document.createElement("canvas");
    layer.width = Math.ceil(width * k);
    layer.height = Math.ceil(height * k);
    const ctx = layer.getContext("2d");
    ctx.scale(k, k);
    paint(ctx);
    return { layer, width: layer.width / k, height: layer.height / k };
  }

  /** `scene`: { now, players, self, camera, cooldown, prompts, effects } */
  draw(scene) {
    this.#layout();
    const { ctx, world } = this;
    const { scale, x, y, dpr } = this.view;
    const { now, players, self, camera } = scene;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLORS.night;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const k = scale * dpr;
    ctx.setTransform(k, 0, 0, k, (x + camera.x) * dpr, (y + camera.y) * dpr);
    ctx.drawImage(this.background.layer, 0, 0, this.background.width, this.background.height);

    for (const player of players) if (player.seat === null || player.slide) this.#shadow(player);
    if (self) this.#selfMarker(self, scene.cooldown);

    // De atrás hacia delante según los pies.
    const sofaDepth = world.sofa.y + world.sofa.h / 2;
    const drawables = players.map((player) => ({
      depth: player.y,
      draw: () => {
        ctx.save();
        ctx.translate(player.x, player.y - player.hop);
        const pose = player.pose(now);
        const { seated, streaming, time } = pose;
        drawVoiceRing(ctx, { level: player.voice, seated, streaming, time });
        drawCharacter(ctx, player.appearance, pose);
        ctx.restore();
      },
    }));
    drawables.push({ depth: sofaDepth, draw: () => this.#drawSofa() });
    drawables.sort((a, b) => a.depth - b.depth);
    for (const { draw } of drawables) draw();

    scene.effects.draw(ctx, now);
    for (const player of players) this.#nameTag(player, player === self);
    for (const prompt of scene.prompts) this.#prompt(prompt, now);
  }

  #drawSofa() {
    const { sofa } = this.world;
    const { layer, width, height } = this.sofa;
    this.ctx.drawImage(layer, sofa.x - SOFA_BLEED.x, sofa.y - SOFA_BLEED.top, width, height);
  }

  #shadow({ x, y, hop }) {
    const k = 1 - hop / 80;
    ellipse(this.ctx, x, y, 25 * k, 9 * k, "rgba(40, 20, 16, 0.12)");
    ellipse(this.ctx, x, y, 19 * k, 6.5 * k, "rgba(40, 20, 16, 0.24)");
  }

  /** Aro sutil bajo tu personaje, que se rellena mientras se recupera el golpe. */
  #selfMarker({ x, y, seat }, cooldown) {
    if (seat !== null) return;
    const { ctx } = this;
    const ring = (sweep, color) => {
      ctx.beginPath();
      ctx.ellipse(x, y, 27, 10.5, 0, -Math.PI / 2, -Math.PI / 2 + sweep * Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    };
    ring(1, cooldown < 1 ? "rgba(224, 165, 59, 0.22)" : "rgba(224, 165, 59, 0.6)");
    if (cooldown < 1) ring(cooldown, COLORS.mustard);
  }

  #nameTag({ x, y, hop, username, isStreaming }, isSelf) {
    const { ctx } = this;
    ctx.font = `650 13px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(username).width + 16;
    const top = y - hop - (isStreaming ? 128 : 122);
    roundRect(ctx, x - width / 2, top, width, 20, 10, "rgba(15, 23, 42, 0.78)");
    ctx.fillStyle = isSelf ? COLORS.mustard : COLORS.cream;
    ctx.fillText(username, x, top + 10.5);
  }

  #prompt({ key, label, x, y }, now) {
    const { ctx } = this;
    const top = y + Math.sin(now / 320) * 2.5;
    ctx.font = `650 14px ${FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(label).width + 48;
    const left = x - width / 2;
    ctx.save();
    ctx.shadowColor = "rgba(8, 12, 26, 0.45)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    roundRect(ctx, left, top, width, 32, 11, COLORS.cream);
    ctx.restore();
    roundRect(ctx, left + 6, top + 6, 22, 20, 6, COLORS.night);
    ctx.fillStyle = COLORS.night;
    ctx.fillText(label, left + 36, top + 16.5);
    ctx.fillStyle = COLORS.mustard;
    ctx.textAlign = "center";
    ctx.fillText(key, left + 17, top + 16.5);
  }
}
