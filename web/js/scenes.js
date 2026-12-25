// Escenas de la página, con los mismos personajes, nombres y burbujas que la app (js/app es una
// copia literal de app/src/js). Cada una se pinta sobre un decorado estático de img/.
import { Figure, HAIR_COLORS, HAIR_STYLES, OUTFIT_COLORS, SKIN_COLORS, dye } from "./app/draw/character.js";
import { SHADOW, traceShape } from "./app/draw/facets.js";
import { COLORS, alpha, polygon } from "./app/draw/palette.js";
import { Labels } from "./app/room/labels.js";
import { Player } from "./app/room/player.js";

/** Instante, en ms, que enseñan las imágenes estáticas: la animación arranca justo ahí. */
export const START = 1000;
const WALK_SPEED = 250;

const look = (hair, hairColor, skin, outfit, cut) => ({
  hair_style: hair,
  hair_color: HAIR_COLORS[hairColor],
  skin_color: SKIN_COLORS[skin],
  outfit_color: dye(OUTFIT_COLORS[outfit], cut),
});
const LOOKS = {
  Ana: look("long", 2, 0, 5, 3),
  Beto: look("short", 1, 1, 4, 1),
  Caro: look("curly", 0, 4, 2, 2),
  Dani: look("bun", 3, 2, 3, 0),
  Tú: look("short", 5, 3, 1, 1),
};

const toward = (angle) => ({ x: Math.sin(angle), y: Math.cos(angle) });

/** 0..1: sube y baja con suavidad durante `length` ms de cada `every`. */
const pulse = (now, every, length, offset = 0) => {
  const t = ((now + offset) % every) / length;
  return t < 1 ? Math.min(1, Math.sin(t * Math.PI) * 2.4) : 0;
};

/** ¿Está `now` entre `from` y `to` ms de un guion que se repite cada `length`? */
const during = (now, length, from, to) => {
  const t = (now - START) % length;
  return t >= from && t < to;
};

/** Un jugador de la app al que mueve la escena. `act` añade gestos a su pose. */
class Actor extends Player {
  act = {};

  constructor(username, { x, y, seat = null, facing = 0, live = false, afk = false, look = LOOKS[username] }) {
    const { x: fx, y: fy } = toward(facing);
    super({
      user_id: username, username, appearance: look, x, y, facing_x: fx, facing_y: fy,
      seat, is_streaming: live, is_afk: afk, epoch: 0,
    }, START);
  }

  /** Habla o calla. En una escena quieta no hay tiempo para que la voz suba poco a poco. */
  talk(on, dt) {
    this.isSpeaking = on;
    if (dt === 0) this.voice = Number(on);
  }

  lookAt({ x, y }) {
    this.facing = { x: x - this.x, y: Math.max(50, y - this.y + 50) };
  }

  pose(now) {
    return { ...super.pose(now), ...this.act };
  }
}

// --- Marcas de la sala ---------------------------------------------------------------------------

/** Aro tallado en cuñas bajo los pies. */
function ring(ctx, x, y, radius, width, count, color, spin = 0) {
  const at = (angle, r) => [x + Math.sin(angle) * r, y - Math.cos(angle) * r * 0.42];
  const step = (Math.PI * 2) / count;
  for (let i = 0; i < count; i++) {
    const [from, to] = [i * step + step * 0.12 + spin, (i + 1) * step - step * 0.12 + spin];
    const skew = step * 0.16;
    polygon(ctx, [...at(from, radius), ...at(from + skew, radius + width), ...at(to + skew, radius + width), ...at(to, radius)], color);
  }
}

function voiceRing(ctx, { x, y, voice }, now) {
  if (voice < 0.03) return;
  const beat = 0.5 + 0.5 * Math.sin(now / 95) * Math.sin(now / 260);
  ring(ctx, x, y, 32 + beat * 3, 7.5 * voice, 10, COLORS.emerald, now / 2600);
  ring(ctx, x, y, 45 + beat * 8, 4.6 * voice, 10, alpha(COLORS.emerald, 0.55 * (1 - beat * 0.7)), now / 2600);
}

/** Sentado, la voz son barras a los lados de la cabeza. */
function voiceBars(ctx, { x, y, half }, voice, now) {
  if (voice < 0.03) return;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const wave = 0.5 + 0.5 * Math.sin(now / 85 - i * 1.15 + (side > 0 ? 0.7 : 0));
      const tall = (5 + wave * 11 * (1 - i * 0.2)) * voice;
      const px = x + side * (half + 7 + i * 6.5);
      polygon(ctx, [px - 2, y - tall, px + 2.4, y - tall - 2, px + 2, y + tall, px - 2.4, y + tall + 2], i < 2 ? COLORS.emerald : alpha(COLORS.emerald, 0.6));
    }
  }
}

function floorShadows(ctx, players) {
  ctx.beginPath();
  for (const { figure, x, y } of players) figure.traceShadow(ctx, { x, y });
  ctx.fillStyle = SHADOW.fill;
  ctx.fill();
}

const place = (ctx, { x, y }, paint) => {
  ctx.save();
  ctx.translate(x, y);
  paint();
  ctx.restore();
};

// --- Portada: el sillón y un sitio libre -------------------------------------------------------------

const SOFA = { x: 405, y: 410, w: 390 };
const SEAT = { x: 640, y: 470 };
const DOOR = { x: 668, y: 668 }; // Justo por debajo de lo que se ve.
const STOP = { x: 640, y: 540 }; // Desde donde se sienta.
const WELCOME = "¡Por fin! Te guardábamos el sitio";
/** Cono de la lámpara, por delante de todos. */
const LAMP_LIGHT = [
  [alpha("#FFC062", 0.1), [718, 270, 790, 269, 878, 468, 768, 502, 614, 476]],
  [alpha("#FFD493", 0.1), [724, 270, 774, 272, 796, 494, 768, 502, 654, 484]],
];
const SOFA_SHAPE = [[421, 392], [600, 376], [779, 392], [801, 450], [787, 502], [413, 502], [399, 450]];

export function lounge({ still = false } = {}) {
  const caro = new Actor("Caro", { x: 480, y: 470, seat: 0, facing: 0.85 });
  const beto = new Actor("Beto", { x: 560, y: 470, seat: 1, live: true });
  const ana = new Actor("Ana", { x: 720, y: 470, seat: 3, facing: -0.8 });
  const friends = [caro, beto, ana];
  let you = null;
  let goal = null; // Camino que le queda: lista de puntos; al acabar, `then`.

  const walk = (points, then) => (goal = { points, then });
  const sit = (now) => {
    you.seat = 2;
    you.facing = toward(0);
    you.slideTo(now, SEAT.x, SEAT.y, 200, 12);
    ana.say(WELCOME, now + 350);
  };

  const advance = (now, dt) => {
    if (!you || !goal || you.slide) return;
    const [{ x, y }] = goal.points;
    const [dx, dy] = [x - you.x, y - you.y];
    const left = Math.hypot(dx, dy);
    const stride = Math.min(left, WALK_SPEED * dt);
    if (left > 0.5) {
      you.x += (dx / left) * stride;
      you.y += (dy / left) * stride;
      you.facing = { x: dx / left, y: dy / left };
      you.animateWalk(WALK_SPEED, dt);
      return;
    }
    goal.points.shift();
    if (goal.points.length) return;
    const { then } = goal;
    goal = null;
    then(now);
  };

  return {
    box: { x: 205, y: 165, w: 795, h: 410 },
    get inside() {
      return you !== null && you.seat !== null;
    },
    get busy() {
      return goal !== null || Boolean(you?.slide);
    },
    /** Entras y te sientas o, si ya lo estás, te levantas y sales. */
    toggle(now) {
      if (this.busy) return;
      if (you) {
        you.seat = null;
        ana.bubble = null;
        if (still) you = null;
        else {
          you.slideTo(now, STOP.x, STOP.y, 170, 8);
          walk([DOOR], () => (you = null));
        }
        return;
      }
      you = new Actor("Tú", still ? { ...SEAT, seat: 2 } : { ...DOOR, facing: Math.PI });
      if (still) ana.say(WELCOME, now - 900);
      else walk([STOP], sit);
    },
    step(now, dt) {
      const [t, wave] = [now / 1000, pulse(now, 9000, 2800, 7400)];
      if (you) for (const friend of friends) friend.lookAt(you);
      else {
        caro.facing = toward(0.85);
        beto.facing = toward(Math.sin(t * 0.5) * 0.16);
        ana.facing = toward(-0.8 + wave * 0.75);
      }
      caro.talk(!you && during(now, 7000, 0, 2600), dt);
      ana.act = { wave: you ? (this.inside ? 0 : 1) : wave };
      advance(now, dt);
      if (you && !goal && !you.slide) you.animateWalk(0, dt);
      for (const actor of friends) actor.update(now, dt, true);
      you?.update(now, dt, true);
    },
    draw(ctx, now) {
      const seated = (actor) => actor.seat !== null && !actor.slide;
      const all = you ? [...friends, you] : friends;
      const walking = all.filter((actor) => !seated(actor));
      floorShadows(ctx, walking);
      for (const actor of walking) ring(ctx, actor.x, actor.y, 24, 4.4, 8, COLORS.amber, Math.PI / 8);
      ctx.save();
      ctx.beginPath();
      traceShape(ctx, SOFA_SHAPE);
      ctx.clip();
      for (const actor of all.filter(seated)) place(ctx, actor, () => actor.figure.drawBackShadow(ctx));
      ctx.restore();
      for (const actor of all.sort((a, b) => a.y - b.y || a.x - b.x)) {
        place(ctx, actor, () => {
          if (seated(actor)) voiceBars(ctx, actor.figure.headBox, actor.voice, now);
          actor.figure.draw(ctx);
        });
      }
      for (const [color, points] of LAMP_LIGHT) polygon(ctx, points, color);
    },
    /** Dentro del hub se ven los nombres; desde fuera, no. */
    labels() {
      return this.inside && !you.slide ? { players: [...friends, you], self: you } : null;
    },
  };
}

// --- Voz y chat: uno habla, otra escribe y el tercero se ha dormido --------------------------------------

export function chat() {
  const ana = new Actor("Ana", { x: 232, y: 646, facing: 0.75 });
  const caro = new Actor("Caro", { x: 336, y: 688, facing: -0.35 });
  const dani = new Actor("Dani", { x: 452, y: 652, facing: -0.3, afk: true });
  const cast = [ana, dani, caro];
  const LENGTH = 14000;
  const lines = [[0, ana, "¿Alguien despierta a Dani?"], [6200, caro, "Déjale, lleva así un rato"]];
  ana.say(lines[0][2], START - 900);
  let before = START;

  return {
    box: { x: 134, y: 448, w: 414, h: 276 },
    step(now, dt) {
      const [t, was] = [(now - START) % LENGTH, (before - START) % LENGTH];
      for (const [at, who, text] of lines) if (now > before && (t < was ? at < t : at >= was && at < t)) who.say(text, now);
      before = now;
      caro.talk(during(now, LENGTH, 0, 4200), dt);
      ana.talk(during(now, LENGTH, 11200, 13200), dt);
      caro.facing = toward(during(now, LENGTH, 5600, 9000) ? 0.7 : -0.5);
      ana.facing = toward(0.75 + Math.sin(now / 2100) * 0.12);
      for (const actor of cast) actor.update(now, dt, true);
    },
    draw(ctx, now) {
      floorShadows(ctx, cast);
      for (const actor of cast) voiceRing(ctx, actor, now);
      for (const actor of cast) place(ctx, actor, () => actor.figure.draw(ctx));
    },
    labels: () => ({ players: cast, self: null }),
  };
}

// --- Cabeza-pantalla: el icono de la app, vivo ------------------------------------------------------------

export function live() {
  const host = new Actor("Beto", { x: 0, y: 0, facing: 0.3, live: true, look: look("short", 1, 1, 4, 3) });
  return {
    box: { x: -72, y: -129, w: 144, h: 96 },
    step(now, dt) {
      host.facing = toward(0.24 + Math.sin(now / 1900) * 0.2);
      host.update(now, dt, true);
    },
    draw: (ctx) => host.figure.draw(ctx),
  };
}

// --- Creador: uno en el pedestal, probándose de todo ---------------------------------------------------------

const TRIES = [
  look("short", 6, 2, 0, 1), look("curly", 4, 1, 3, 2), look("long", 3, 3, 2, 0), look("bun", 5, 0, 6, 3),
  look("short", 0, 5, 1, 2), look("long", 1, 4, 4, 3), look("curly", 2, 0, 5, 1), look("bun", 0, 2, 0, 0),
];
const TRY_MS = 2300;
const HOP_MS = 420;

export function creator() {
  const model = new Actor("Tú", { x: 0, y: 0, look: TRIES[0] });
  const others = [
    new Actor("Ana", { x: -52, y: 7, facing: 0.35 }),
    new Actor("Caro", { x: 54, y: 7, facing: -0.35 }),
    new Actor("Dani", { x: -101, y: 14, facing: 0.5 }),
    new Actor("Beto", { x: 103, y: 14, facing: -0.5 }),
  ];
  let worn = 0;
  return {
    box: { x: -135, y: -150, w: 270, h: 180 },
    step(now, dt) {
      const time = now - START;
      const hop = (time % TRY_MS) / HOP_MS;
      const round = Math.floor(time / TRY_MS);
      // Cambia de ropa en lo alto del salto.
      const wanted = hop < 0.5 && round > 0 ? round - 1 : round;
      if (wanted !== worn) model.figure.wear(TRIES[(worn = wanted) % TRIES.length]);
      model.hop = round > 0 && hop < 1 ? Math.sin(hop * Math.PI) * 13 : 0;
      model.facing = toward(Math.sin(now / 1500) * 0.35);
      for (const actor of [...others, model]) actor.update(now, dt, true);
    },
    draw(ctx) {
      floorShadows(ctx, others);
      for (const actor of others.slice(0, 2)) place(ctx, actor, () => actor.figure.draw(ctx));
      floorShadows(ctx, [model]);
      model.figure.draw(ctx);
      for (const actor of others.slice(2)) place(ctx, actor, () => actor.figure.draw(ctx));
    },
  };
}

// --- Descargas: alguien sentado en el canto de cada tarjeta -------------------------------------------------

export function perch({ who }) {
  const guest = new Actor(who, { x: 0, y: 0, seat: 0 });
  const side = who === "Dani" ? 1 : -1;
  return {
    box: { x: -46, y: -94, w: 92, h: 142 },
    step(now, dt) {
      const wave = pulse(now, 9000, 2400, side > 0 ? 6600 : 2400);
      guest.act = { wave };
      guest.facing = toward(side * (0.55 + Math.sin(now / 1700) * 0.2) * (1 - wave));
      guest.update(now, dt, true);
    },
    draw(ctx) {
      // La sombra solo cae sobre la tarjeta, que empieza en y = 0.
      ctx.save();
      ctx.beginPath();
      ctx.rect(-46, 0, 92, 48);
      ctx.clip();
      guest.figure.drawBackShadow(ctx);
      ctx.restore();
      guest.figure.draw(ctx);
    },
  };
}

// --- Montaje ----------------------------------------------------------------------------------------

/** Lo que `Labels` mira de un jugador, a otra escala: así los rótulos no crecen con la escena. */
class Tagged {
  k = 1;
  constructor(player, box) {
    this.player = player;
    this.box = box;
  }
  get x() { return (this.player.x - this.box.x) * this.k; }
  get y() { return (this.player.y - this.box.y) * this.k; }
  get figure() {
    const { x, y, half, top } = this.player.figure.headBox;
    return { headBox: { x: x * this.k, y: y * this.k, half: half * this.k, top: top * this.k } };
  }
  get username() { return this.player.username; }
  get accent() { return this.player.accent; }
  get voice() { return this.player.voice; }
  get isAfk() { return this.player.isAfk; }
  get bubble() { return this.player.bubble?.at <= this.player.now ? this.player.bubble : null; }
  set bubble(value) { this.player.bubble = value; }
}

/**
 * Pone una escena en marcha dentro de `node`, encima de su imagen estática, y la para cuando no
 * se ve. Con `still` solo pinta un fotograma y lo repite si algo cambia.
 */
export function mount(node, scene, { still = false } = {}) {
  const { box } = scene;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  const world = { width: 0, height: 0 };
  const labels = new Labels(world);
  const tags = new Map();
  let [clock, last, frame, size] = [START, null, 0, null];
  let settle = null; // A quién avisar cuando la escena termine lo que está haciendo.

  const tag = (player, k) => {
    if (!tags.has(player)) tags.set(player, new Tagged(player, box));
    player.now = clock;
    return Object.assign(tags.get(player), { k });
  };

  const paint = (dt) => {
    if (!size) return;
    const { dpr, scale } = size;
    scene.step(clock, dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, -box.x * scale * dpr, -box.y * scale * dpr);
    scene.draw(ctx, clock);

    const shown = scene.labels?.();
    if (shown) {
      const unit = Math.min(1.3, Math.max(0.95, scale * 0.68));
      const k = scale / unit;
      Object.assign(world, { width: box.w * k, height: box.h * k });
      ctx.setTransform(unit * dpr, 0, 0, unit * dpr, 0, 0);
      labels.draw(ctx, { scale: unit, target: unit, y: 0, dpr }, {
        now: clock,
        self: shown.self && tag(shown.self, k),
        players: shown.players.map((player) => tag(player, k)),
        prompts: [],
      });
    }
    node.querySelector(".cast")?.remove(); // Lo dibujado sustituye a la imagen quieta.
    if (settle && !scene.busy) {
      const done = settle;
      settle = null;
      done();
    }
  };

  const loop = (now) => {
    const dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt * 1000;
    paint(dt);
    frame = requestAnimationFrame(loop);
  };
  const run = (on) => {
    cancelAnimationFrame(frame);
    last = null;
    if (on && !still) frame = requestAnimationFrame(loop);
  };

  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    size = width ? { dpr, scale: width / box.w } : null;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    paint(0);
  }).observe(canvas);
  if (!still) new IntersectionObserver(([entry]) => run(entry.isIntersecting), { rootMargin: "80px" }).observe(node);
  node.append(canvas);

  /** Cambia algo de la escena y avisa cuando se ha asentado. Quieta, hay que volver a pintarla. */
  return function act(change) {
    return new Promise((resolve) => {
      change(clock);
      settle = resolve;
      if (still) paint(0);
    });
  };
}
