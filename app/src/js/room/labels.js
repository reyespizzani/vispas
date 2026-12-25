// Lo que flota sobre los personajes: nombres, indicaciones [E] y [F], y burbujas de chat.
// Cada etiqueta busca un hueco: ninguna tapa una cara, el LIVE de una pantalla ni a otra.
import { bake } from "../dom.js";
import { FOLD, LIFT, drawBubble, layoutBubble } from "../draw/bubble.js";
import { COLORS, FONT, alpha, polygon } from "../draw/palette.js";

/** Tamaño mínimo en pantalla: en ventanas pequeñas las etiquetas no se encogen con la sala. */
const LABEL_SCALE = 0.92;
/** Desvíos que prueba una etiqueta, en anchos y altos de sí misma. */
const DETOURS = [0, 1.15, 2.3, 3.45, 4.6, 5.75].flatMap((up) =>
  [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9].map((across) => [across, up]));

const NAME_FONT = `700 13px ${FONT}`;
const AFK_WIDTH = 35;

const BUBBLE_MS = 5000;
const BUBBLE_IN_MS = 170;
const BUBBLE_OUT_MS = 700;
/** Aire entre la burbuja y el nombre: lo que mide la cuña. */
const BUBBLE_GAP = 9;
/** Cuánto tiene que acercarse para preferir la forma estrecha. */
const NARROW_COST = 20;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const overlap = (a, b) =>
  a.left < b.right + 3 && a.right > b.left - 3 && a.top < b.bottom && a.bottom > b.top;
const shifted = (box, dx, dy) =>
  ({ left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy });

export class Labels {
  #shifts = new WeakMap(); // jugador -> cuánto se ha apartado su nombre para no tapar a nadie

  constructor(world) {
    this.world = world;
  }

  /** `ctx` en coordenadas de la sala. `view`: su encuadre, { scale, y, dpr }, y `target`, la escala final. */
  draw(ctx, view, { players, self, prompts, now }) {
    const zoom = Math.max(1, LABEL_SCALE / view.scale);
    const heads = players.map((player) => {
      const { x, y, half, top } = player.figure.headBox;
      const center = player.x + x;
      return {
        player,
        center,
        middle: player.y + y,
        left: center - half,
        right: center + half + (player.isAfk ? 32 : 0), // Las zetas suben junto a la sien.
        top: player.y + top,
        bottom: player.y + y + 12,
      };
    });
    const taken = [...heads];
    const place = (cx, bottom, width, height) => {
      const half = (width * zoom) / 2;
      const middle = clamp(cx, half + 6, this.world.width - half - 6);
      return { left: middle - half, right: middle + half, top: bottom - height * zoom, bottom };
    };

    // Primero se reparten los sitios: nombres, indicaciones y, con lo que quede, burbujas.
    // Entre nombres, quien está más cerca de la cámara conserva el suyo.
    heads.sort((a, b) => b.player.y - a.player.y);
    const names = heads.map((head) => this.#placeName(ctx, head, taken, place));
    const actions = prompts.map((prompt) => {
      ctx.font = `700 14px ${FONT}`;
      const width = ctx.measureText(prompt.label).width + 49;
      return { prompt, width, box: this.#clear(place(prompt.x, prompt.y + 32 * zoom, width, 32), taken) };
    });
    const ceiling = 4 - view.y / view.scale;
    const bubbles = names
      .filter(({ head }) => head.player.bubble)
      .sort((a, b) => a.head.player.bubble.at - b.head.player.bubble.at)
      .map((name) => this.#placeBubble(ctx, name, taken, place, { zoom, ceiling, now }))
      .filter(Boolean);

    // Las cuñas van debajo de todo y los nombres encima, también mientras algo se aparta.
    for (const bubble of bubbles) this.#tail(ctx, bubble, zoom);
    for (const bubble of bubbles) this.#bubble(ctx, bubble, zoom, view);
    const at = (left, top, paint) => {
      ctx.save();
      ctx.translate(left, top);
      ctx.scale(zoom, zoom);
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      paint();
      ctx.restore();
    };
    for (const { head, width, left, top } of names) {
      at(left, top, () =>
        this.#nameTag(ctx, head.player, width, (head.center - left) / zoom, head.player === self));
    }
    for (const { prompt, width, box } of actions) {
      at(box.left, box.top, () => this.#prompt(ctx, prompt, width, now));
    }
  }

  // --- Reparto de sitios ---------------------------------------------------------------------

  /** Mueve `box` al hueco libre más cercano, hacia arriba o a un lado, y lo ocupa. */
  #clear(box, taken) {
    const [width, height] = [box.right - box.left, box.bottom - box.top];
    const spot = DETOURS
      .map(([across, up]) => ({ dx: across * width, dy: -up * height }))
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))
      .map(({ dx, dy }) => shifted(box, dx, dy))
      .find((option) =>
        option.left > 0 && option.right < this.world.width && !taken.some((other) => overlap(option, other))) ?? box;
    taken.push(spot);
    return spot;
  }

  #placeName(ctx, head, taken, place) {
    const { player } = head;
    ctx.font = NAME_FONT;
    const width = ctx.measureText(player.username).width + 20 + (player.isAfk ? AFK_WIDTH - 4 : 0);
    const home = place(head.center, head.top - 7, width, 20);
    const spot = this.#clear(home, taken);
    // El desvío se suaviza para que los nombres no salten.
    const wanted = { x: spot.left - home.left, y: spot.top - home.top };
    const shift = this.#shifts.get(player) ?? wanted;
    shift.x += (wanted.x - shift.x) * 0.2;
    shift.y += (wanted.y - shift.y) * 0.2;
    this.#shifts.set(player, shift);
    return { head, width, spot, left: home.left + shift.x, top: home.top + shift.y };
  }

  /** Si no queda ningún hueco, la burbuja no se muestra (el mensaje está en el chat): nunca tapa nada. */
  #placeBubble(ctx, { head, spot, top }, taken, place, { zoom, ceiling, now }) {
    const { player } = head;
    const { bubble } = player;
    const age = now - bubble.at;
    if (age >= BUBBLE_MS) {
      player.bubble = null;
      return null;
    }
    // Al aparecer elige forma: la normal o, si así queda bastante más cerca, una más estrecha.
    bubble.layouts ??= [layoutBubble(ctx, bubble.text), layoutBubble(ctx, bubble.text, 1)];
    const [normal, narrow] = bubble.layouts.map((layout) =>
      this.#findSpot(layout, { head, above: spot.top, taken, place, zoom, ceiling, settled: bubble.spot }));
    const best = narrow && !(normal?.cost <= narrow.cost + NARROW_COST) ? narrow : normal;
    if (!best) return null;
    bubble.layouts = [best.layout];
    bubble.layout = best.layout;
    bubble.spot = best.offset;
    taken.push(best.box);

    const { home, offset: wanted } = best;
    const [w, h] = [best.box.right - best.box.left, best.box.bottom - best.box.top];
    const shift = (bubble.shift ??= { ...wanted });
    shift.x += (wanted.x - shift.x) * 0.24;
    shift.y += (wanted.y - shift.y) * 0.24;
    const enter = 1 - (1 - Math.min(1, age / BUBBLE_IN_MS)) ** 3;
    const left = home.left + shift.x;
    return {
      bubble,
      accent: player.accent,
      box: { left, right: left + w, top: home.top + shift.y, bottom: home.top + shift.y + h },
      side: best.side,
      tip: best.side
        ? { x: (best.side > 0 ? head.right : head.left) + best.side * 2, y: head.middle + 3 }
        : { x: head.center, y: top - 1 },
      size: 0.8 + 0.2 * enter,
      opacity: Math.min(enter, (BUBBLE_MS - age) / BUBBLE_OUT_MS, 1),
    };
  }

  /** El hueco más cercano sobre el nombre o junto a la cabeza de quien habla. */
  #findSpot(layout, { head, above, taken, place, zoom, ceiling, settled }) {
    const [w, h, gap] = [layout.width * zoom, layout.height * zoom, BUBBLE_GAP * zoom];
    const home = place(head.center, above - gap, layout.width, layout.height);
    // Encima: centrada o justo al lado de lo que la estorba, sin que la cuña se salga del papel.
    const slides = [0, ...taken.flatMap((other) => [other.left - 4 - home.right, other.right + 4 - home.left])];
    const over = slides.filter((dx) => Math.abs(dx) <= w * 0.42).map((dx) => {
      let box = shifted(home, dx, 0);
      // Sube lo justo por encima de cada cosa con la que choca.
      for (let hit; (hit = taken.find((other) => overlap(box, other))); ) {
        box = shifted(box, 0, hit.top - 5 - box.bottom);
      }
      return { side: 0, box };
    });
    const beside = [1, -1].map((side) => {
      const left = side > 0 ? head.right + gap : head.left - gap - w;
      const middle = head.middle - 2;
      return { side, box: { left, right: left + w, top: middle - h / 2, bottom: middle + h / 2 } };
    }).filter(({ box }) => !taken.some((other) => overlap(box, other)));

    return [...over, ...beside]
      .filter(({ box }) => box.top >= ceiling && box.left >= 6 && box.right <= this.world.width - 6)
      .map((option) => {
        const offset = { x: option.box.left - home.left, y: option.box.top - home.top };
        // El sitio que ya ocupa tiene ventaja: así no baila entre dos parecidos.
        const stays = settled && Math.hypot(offset.x - settled.x, offset.y - settled.y) < 12;
        return { ...option, layout, home, offset, cost: Math.hypot(offset.x, offset.y) - (stays ? 16 : 0) };
      })
      .sort((one, other) => one.cost - other.cost)[0];
  }

  // --- Pintado ----------------------------------------------------------------------------------

  /** Cuña de dos facetas, papel y color de quien habla, desde la burbuja hasta esa persona. */
  #tail(ctx, { accent, box, side, tip, opacity }, zoom) {
    const half = 6 * zoom;
    ctx.globalAlpha = opacity;
    if (side) {
      const edge = side > 0 ? box.left + 1 : box.right - 1;
      const y = clamp(tip.y, box.top + half, box.bottom - half);
      polygon(ctx, [edge, y - half, edge, y + half, tip.x, tip.y], FOLD);
      polygon(ctx, [edge, y, edge, y + half, tip.x, tip.y], accent);
    } else {
      const x = clamp(tip.x, box.left + 15 * zoom + half, box.right - 6 * zoom - half);
      const base = box.bottom - 1;
      const end = Math.max(tip.y, box.bottom);
      polygon(ctx, [x - half, base, x + half, base, tip.x, end], FOLD);
      polygon(ctx, [x - half, base, x, base, tip.x, end], accent);
    }
    ctx.globalAlpha = 1;
  }

  /** Se pinta una vez por tamaño, en su propia capa: así se desvanece de una pieza. */
  #bubble(ctx, { bubble, accent, box, size, opacity }, zoom, view) {
    const { layout } = bubble;
    const scale = Math.max(view.target, LABEL_SCALE) * view.dpr;
    if (bubble.image?.scale !== scale) {
      bubble.image = bake(layout.width + LIFT, layout.height + LIFT, scale, (layer) => drawBubble(layer, layout, accent));
      bubble.image.scale = scale;
    }
    const { canvas, width, height } = bubble.image;
    // Encajada en los píxeles de la pantalla, para que el texto salga nítido.
    const { a, e, f } = ctx.getTransform();
    ctx.save();
    ctx.translate((Math.round(box.left * a + e) - e) / a - box.left, (Math.round(box.top * a + f) - f) / a - box.top);
    ctx.globalAlpha = opacity;
    // Crece desde el lado de quien habla.
    ctx.translate((box.left + box.right) / 2, box.bottom);
    ctx.scale(size, size);
    ctx.drawImage(canvas, (box.left - box.right) / 2, box.top - box.bottom, width * zoom, height * zoom);
    ctx.restore();
  }

  #plate(ctx, w, h, cut, color, dx = 0, dy = 0) {
    polygon(ctx, [dx, dy, dx + w - cut, dy, dx + w, dy + cut, dx + w, dy + h, dx + cut, dy + h, dx, dy + h - cut], color);
  }

  /** `owner`: dónde queda su dueño a lo ancho de la etiqueta. */
  #nameTag(ctx, { username, voice, isAfk }, width, owner, isSelf) {
    const speaking = voice > 0.4;
    this.#plate(ctx, width, 20, 5, alpha(COLORS.abyss, 0.9));
    // Cuña que señala a su dueño; ámbar la tuya, esmeralda si está hablando.
    const mark = speaking ? COLORS.emerald : isSelf ? COLORS.amber : alpha(COLORS.abyss, 0.9);
    const tip = clamp(owner, 10, width - 6);
    polygon(ctx, [tip - 5, 20, tip + 5, 20, clamp(owner, 4, width - 2), 25], mark);
    ctx.font = NAME_FONT;
    ctx.fillStyle = speaking ? COLORS.emerald : isSelf ? "#FFC568" : COLORS.cream;
    ctx.fillText(username, 10, 10.8);
    if (!isAfk) return;
    // Pieza de cierre del mismo rótulo: con el nombre, nunca encima de él.
    const left = width - AFK_WIDTH;
    polygon(ctx, [left + 6, 0, width - 5, 0, width, 5, width, 20, left, 20], COLORS.fog);
    ctx.font = `700 10.5px ${FONT}`;
    ctx.fillStyle = COLORS.abyss;
    ctx.fillText("AFK", left + 8.5, 10.8);
  }

  #prompt(ctx, { key, label }, width, now) {
    const nudge = Math.max(0, Math.sin(now / 260)) * 2;
    ctx.translate(0, -nudge);
    // Va montado en una base de pizarra: se recorta igual sobre el suelo que sobre un cuadro.
    this.#plate(ctx, width + 9, 41, 11, alpha(COLORS.abyss, 0.9), -3, -3);
    this.#plate(ctx, width, 32, 8, COLORS.cream);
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
