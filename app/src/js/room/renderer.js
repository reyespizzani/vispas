// Dibuja la sala. No decide nada: recibe el estado y lo pinta.
import { bake } from "../dom.js";
import { paintVignette } from "../draw/atmosphere.js";
import { SHADOW, traceShape } from "../draw/facets.js";
import { COLORS, alpha, polygon } from "../draw/palette.js";
import {
  FLOOR_SHAPE, LAMP_BLEED, SOFA_BLEED,
  drawLamp, drawLampLight, drawRoom, drawSofa, furnitureShadows, lampFoot, sofaShape,
} from "../draw/scenery.js";
import { Labels } from "./labels.js";

/** Aire alrededor de la sala para que el HUD no la tape. */
const MARGIN = { x: 24, top: 64, bottom: 88 };
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export class Renderer {
  #target = null; // Encuadre al que tiende `view`.
  #inset = 0;
  #lastDraw = 0;

  /** `inset()`: píxeles que ocupa a la derecha un panel abierto; la sala se aparta de él. */
  constructor(canvas, world, { inset = () => 0 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.world = world;
    this.inset = inset;
    this.view = null; // { scale, x, y, dpr }
    this.shadows = furnitureShadows(world);
    this.labels = new Labels(world);
    this.#layout(performance.now());
  }

  /** Convierte una posición del ratón (píxeles CSS) a coordenadas de la sala. */
  toWorld(clientX, clientY) {
    const { scale, x, y } = this.view;
    return { x: (clientX - x) / scale, y: (clientY - y) / scale };
  }

  #layout(now) {
    const dt = Math.min(0.05, Math.max(0, now - this.#lastDraw) / 1000);
    this.#lastDraw = now;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
    const inset = this.inset();
    const resized = !this.view || this.canvas.width !== pw || this.canvas.height !== ph;
    if (!resized && inset === this.#inset) return this.#approach(dt);

    this.#inset = inset;
    const { width, height, sofa, seats } = this.world;
    const room = w - inset;
    const scale = Math.max(
      0.2,
      Math.min((room - MARGIN.x * 2) / width, (h - MARGIN.top - MARGIN.bottom) / height),
    );
    const before = this.#target?.scale;
    this.#target = {
      scale,
      dpr,
      x: (room - width * scale) / 2,
      y: MARGIN.top + (h - MARGIN.top - MARGIN.bottom - height * scale) / 2,
    };
    if (resized) {
      this.canvas.width = pw;
      this.canvas.height = ph;
      this.vignette = bake(w, h, Math.min(1, dpr / 2), (ctx) => paintVignette(ctx, w, h));
    }
    if (resized || reducedMotion.matches) this.view = { ...this.#target };
    if (!resized && scale === before) return;

    // El decorado no cambia: se pinta una vez por tamaño.
    const k = scale * dpr;
    this.background = bake(width, height, k, (ctx) => drawRoom(ctx, this.world));
    const { x: bx, top, bottom } = SOFA_BLEED;
    this.sofa = bake(sofa.w + bx * 2, sofa.h + top + bottom, k, (ctx) => {
      ctx.translate(bx - sofa.x, top - sofa.y);
      drawSofa(ctx, sofa, seats.length);
    });
    const { left, right, top: tall, bottom: under } = LAMP_BLEED;
    this.lamp = bake(left + right, tall + under, k, (ctx) => {
      ctx.translate(left, tall);
      drawLamp(ctx);
    });
  }

  /** Al abrir o cerrar un panel, la sala se desplaza hasta su sitio en un par de décimas. */
  #approach(dt) {
    const [view, target] = [this.view, this.#target];
    const k = 1 - Math.exp(-16 * dt);
    const settled = Math.abs(target.x - view.x) < 0.3 && Math.abs(target.scale - view.scale) < 3e-4;
    for (const key of ["scale", "x", "y"]) view[key] = settled ? target[key] : view[key] + (target[key] - view[key]) * k;
  }

  #stamp({ canvas, width, height }, x, y) {
    this.ctx.drawImage(canvas, x, y, width, height);
  }

  /** `scene`: { now, players, self, camera, cooldown, prompts, effects } */
  draw(scene) {
    this.#layout(scene.now);
    const { ctx, world } = this;
    const { scale, x, y, dpr } = this.view;
    const { now, players, self, camera } = scene;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLORS.abyss;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const k = scale * dpr;
    const toRoom = () => ctx.setTransform(k, 0, 0, k, (x + camera.x) * dpr, (y + camera.y) * dpr);
    toRoom();
    this.#stamp(this.background, 0, 0);

    this.#shadows(players);
    for (const player of players) this.#voiceRing(player, now);
    if (self) this.#selfMarker(self, scene.cooldown);

    // De atrás hacia delante según los pies.
    const { sofa } = world;
    const foot = lampFoot(sofa);
    const drawables = players.map((player) => ({ depth: player.y, x: player.x, draw: () => this.#player(player, now) }));
    drawables.push(
      { depth: sofa.y + sofa.h / 2, x: 0, draw: () => this.#stamp(this.sofa, sofa.x - SOFA_BLEED.x, sofa.y - SOFA_BLEED.top) },
      { depth: foot.y, x: 0, draw: () => this.#stamp(this.lamp, foot.x - LAMP_BLEED.left, foot.y - LAMP_BLEED.top) },
    );
    drawables.sort((a, b) => a.depth - b.depth || a.x - b.x);
    for (const { draw } of drawables) draw();

    ctx.save();
    ctx.translate(foot.x, foot.y);
    drawLampLight(ctx);
    ctx.restore();
    scene.effects.draw(ctx, now);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.#stamp(this.vignette, 0, 0);
    toRoom();
    this.labels.draw(ctx, { scale, y, dpr, target: this.#target.scale }, scene);
  }

  /** Muebles y personajes proyectan una única mancha: donde se cruzan no se oscurece más. */
  #shadows(players) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    traceShape(ctx, FLOOR_SHAPE);
    ctx.clip();
    ctx.beginPath();
    for (const shape of this.shadows) traceShape(ctx, shape);
    for (const { x, y, seat, slide, figure } of players) {
      if (seat === null || slide) figure.traceShadow(ctx, { x, y });
    }
    ctx.fillStyle = SHADOW.fill;
    ctx.fill();
    ctx.restore();
  }

  #player({ x, y, figure, seat, slide, voice, isStreaming }, now) {
    const { ctx } = this;
    const seated = seat !== null && !slide;
    if (seated) {
      ctx.save();
      ctx.beginPath();
      traceShape(ctx, sofaShape(this.world.sofa));
      ctx.clip();
      ctx.translate(x, y);
      figure.drawBackShadow(ctx);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(x, y);
    if (seated) this.#voiceBars(figure.headBox, voice, now);
    figure.draw(ctx);
    ctx.restore();
  }

  // --- Marcas en el suelo -------------------------------------------------------------

  /** Aro tallado en `count` cuñas alrededor de (x, y); `color(i)` puede dejar huecos. */
  #segments(x, y, radius, width, count, color, spin = 0) {
    const flat = 0.42;
    const at = (angle, r) => [x + Math.sin(angle) * r, y - Math.cos(angle) * r * flat];
    const step = (Math.PI * 2) / count;
    for (let i = 0; i < count; i++) {
      const fill = color(i);
      if (!fill) continue;
      const [from, to] = [i * step + step * 0.12 + spin, (i + 1) * step - step * 0.12 + spin];
      const skew = step * 0.16;
      polygon(this.ctx, [...at(from, radius), ...at(from + skew, radius + width), ...at(to + skew, radius + width), ...at(to, radius)], fill);
    }
  }

  /** Aro bajo tu personaje: sus segmentos se encienden mientras se recupera el golpe. */
  #selfMarker({ x, y, seat }, cooldown) {
    if (seat !== null) return;
    const count = 8;
    const ready = Math.floor(cooldown * count + 1e-6);
    this.#segments(x, y, 24, 4.4, count, (i) => (i < ready ? COLORS.amber : alpha(COLORS.shadow, 0.35)), Math.PI / count);
  }

  /** Voz de quien está de pie: dos aros esmeralda que laten bajo los pies. */
  #voiceRing({ x, y, voice, seat, slide }, now) {
    if (voice < 0.03 || (seat !== null && !slide)) return;
    const beat = 0.5 + 0.5 * Math.sin(now / 95) * Math.sin(now / 260);
    this.#segments(x, y, 32 + beat * 3, 7.5 * voice, 10, () => COLORS.emerald, now / 2600);
    this.#segments(x, y, 45 + beat * 8, 4.6 * voice, 10, () => alpha(COLORS.emerald, 0.55 * (1 - beat * 0.7)), now / 2600);
  }

  /** Voz de quien está sentado: barras inclinadas a los lados de la cabeza. */
  #voiceBars({ x, y, half }, voice, now) {
    if (voice < 0.03) return;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const wave = 0.5 + 0.5 * Math.sin(now / 85 - i * 1.15 + (side > 0 ? 0.7 : 0));
        const tall = (5 + wave * 11 * (1 - i * 0.2)) * voice;
        const px = x + side * (half + 7 + i * 6.5);
        polygon(this.ctx, [px - 2, y - tall, px + 2.4, y - tall - 2, px + 2, y + tall, px - 2.4, y + tall + 2], i < 2 ? COLORS.emerald : alpha(COLORS.emerald, 0.6));
      }
    }
  }
}
