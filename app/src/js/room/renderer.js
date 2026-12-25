// Dibuja la sala. No decide nada: recibe el estado y lo pinta.
import { bake } from "../dom.js";
import { paintVignette } from "../draw/atmosphere.js";
import { SHADOW, traceShape } from "../draw/facets.js";
import { COLORS, FONT, alpha, polygon } from "../draw/palette.js";
import {
  FLOOR_SHAPE, LAMP_BLEED, SOFA_BLEED,
  drawLamp, drawLampLight, drawRoom, drawSofa, furnitureShadows, lampFoot, sofaShape,
} from "../draw/scenery.js";

/** Aire alrededor de la sala para que el HUD no la tape. */
const MARGIN = { x: 24, top: 64, bottom: 88 };
/** Tamaño mínimo en pantalla de las etiquetas: en ventanas pequeñas no se encogen con la sala. */
const LABEL_SCALE = 0.92;
/** Desvíos que prueba una etiqueta, en anchos y altos de sí misma. */
const DETOURS = [0, 1.15, 2.3, 3.45, 4.6, 5.75].flatMap((up) =>
  [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9].map((across) => [across, up]));

export class Renderer {
  #shifts = new WeakMap(); // jugador -> cuánto se ha apartado su etiqueta para no tapar a nadie

  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.world = world;
    this.view = { scale: 1, x: 0, y: 0, dpr: 1 };
    this.shadows = furnitureShadows(world);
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
    this.vignette = bake(w, h, Math.min(1, dpr / 2), (ctx) => paintVignette(ctx, w, h));
  }

  #stamp({ canvas, width, height }, x, y) {
    this.ctx.drawImage(canvas, x, y, width, height);
  }

  /** `scene`: { now, players, self, camera, cooldown, prompts, effects } */
  draw(scene) {
    this.#layout();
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
    this.#labels(players, self, scene.prompts, now);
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

  // --- Etiquetas --------------------------------------------------------------------------

  /**
   * Nombres e indicaciones, siempre por encima de todo. Cada una se aparta lo justo, hacia
   * arriba o a un lado, para no tapar una cara ni otra etiqueta.
   */
  #labels(players, self, prompts, now) {
    const { ctx } = this;
    const zoom = Math.max(1, LABEL_SCALE / this.view.scale);
    const heads = players.map(({ x, y, figure: { headBox } }) => ({
      left: x + headBox.x - headBox.half,
      right: x + headBox.x + headBox.half,
      top: y + headBox.top,
      bottom: y + headBox.y + 12,
    }));
    const taken = [...heads];
    const free = (box) => taken.every((other) =>
      box.left >= other.right + 3 || box.right <= other.left - 3 || box.top >= other.bottom || box.bottom <= other.top);
    /** Mueve `box` al hueco libre más cercano y lo ocupa. */
    const clear = (box) => {
      const [width, height] = [box.right - box.left, box.bottom - box.top];
      const spot = DETOURS
        .map(([across, up]) => ({ dx: across * width, dy: -up * height }))
        .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))
        .map(({ dx, dy }) => ({ left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy }))
        .find((option) => option.left > 0 && option.right < this.world.width && free(option)) ?? box;
      taken.push(spot);
      return spot;
    };
    const place = (cx, bottom, width, height) => {
      const half = (width * zoom) / 2;
      const middle = Math.max(half + 6, Math.min(this.world.width - half - 6, cx));
      return { left: middle - half, right: middle + half, top: bottom - height * zoom, bottom };
    };
    const at = (box, paint) => {
      ctx.save();
      ctx.translate(box.left, box.top);
      ctx.scale(zoom, zoom);
      paint();
      ctx.restore();
    };

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    // Quien está más cerca de la cámara conserva su sitio; los de detrás se apartan.
    const order = players.map((player, i) => ({ player, head: heads[i] })).sort((a, b) => b.player.y - a.player.y);
    for (const { player, head } of order) {
      ctx.font = `700 13px ${FONT}`;
      const width = ctx.measureText(player.username).width + 20;
      const owner = (head.left + head.right) / 2;
      const home = place(owner, head.top - 7, width, 20);
      const spot = clear(home);
      // El desvío se suaviza para que las etiquetas no salten.
      const wanted = { x: spot.left - home.left, y: spot.top - home.top };
      const shift = this.#shifts.get(player) ?? wanted;
      shift.x += (wanted.x - shift.x) * 0.2;
      shift.y += (wanted.y - shift.y) * 0.2;
      this.#shifts.set(player, shift);
      const left = home.left + shift.x;
      at({ left, top: home.top + shift.y }, () =>
        this.#nameTag(player, width, (owner - left) / zoom, player === self));
    }
    for (const prompt of prompts) {
      ctx.font = `700 14px ${FONT}`;
      const width = ctx.measureText(prompt.label).width + 49;
      at(clear(place(prompt.x, prompt.y + 32 * zoom, width, 32)), () => this.#prompt(prompt, width, now));
    }
  }

  #plate(w, h, cut, color, dx = 0, dy = 0) {
    polygon(this.ctx, [dx, dy, dx + w - cut, dy, dx + w, dy + cut, dx + w, dy + h, dx + cut, dy + h, dx, dy + h - cut], color);
  }

  /** `owner`: dónde queda su dueño a lo ancho de la etiqueta. */
  #nameTag({ username, voice }, width, owner, isSelf) {
    const { ctx } = this;
    const speaking = voice > 0.4;
    this.#plate(width, 20, 5, alpha(COLORS.abyss, 0.9));
    // Cuña que señala a su dueño; ámbar la tuya, esmeralda si está hablando.
    const mark = speaking ? COLORS.emerald : isSelf ? COLORS.amber : alpha(COLORS.abyss, 0.9);
    const tip = Math.max(10, Math.min(width - 6, owner));
    polygon(ctx, [tip - 5, 20, tip + 5, 20, Math.max(4, Math.min(width - 2, owner)), 25], mark);
    ctx.font = `700 13px ${FONT}`;
    ctx.fillStyle = speaking ? COLORS.emerald : isSelf ? "#FFC568" : COLORS.cream;
    ctx.fillText(username, 10, 10.8);
  }

  #prompt({ key, label }, width, now) {
    const { ctx } = this;
    const nudge = Math.max(0, Math.sin(now / 260)) * 2;
    ctx.translate(0, -nudge);
    // Va montado en una base de pizarra: se recorta igual sobre el suelo que sobre un cuadro.
    this.#plate(width + 9, 41, 11, alpha(COLORS.abyss, 0.9), -3, -3);
    this.#plate(width, 32, 8, COLORS.cream);
    polygon(ctx, [0, 0, 30, 0, 26, 32, 8, 32, 0, 24], COLORS.cyan);
    ctx.fillStyle = COLORS.abyss;
    ctx.font = `700 16px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(key, 14.5, 17);
    ctx.textAlign = "left";
    ctx.font = `700 14px ${FONT}`;
    ctx.fillText(label, 38, 17);
  }
}
