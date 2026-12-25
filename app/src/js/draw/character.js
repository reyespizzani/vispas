// Personajes. Un `Figure` es un esqueleto que coloca piezas facetadas (body, hair, outfit),
// las ordena de atrás adelante según hacia dónde mira y arrastra las puntas del pelo y de la
// ropa con un pequeño retardo. Lo usan por igual el creador, la sala y la portada.
import { BONES, BOOT, FIST, HAND, HEAD, LAP, NECK, NOSE, PELVIS, SHIN, THIGH, onFace } from "./body.js";
import { SHADOW, Stage, castBehind, chain, lean, mirror, move, pitch, project, roll, sheets, turn } from "./facets.js";
import { HAIR } from "./hair.js";
import { CUTS } from "./outfit.js";
import { COLORS, alpha, isWarm, mix, polygon, ramp } from "./palette.js";
import { MONITOR, MONITOR_STEM, drawLiveTag, drawPanel } from "./screen.js";

// --- Catálogo ----------------------------------------------------------------------------

export const HAIR_STYLES = [["short", "Corto"], ["long", "Largo"], ["curly", "Rizado"], ["bun", "Moño"]];
export const OUTFIT_CUTS = ["Cuello en V", "Capucha", "Abrigo", "Bufanda"];
export const HAIR_COLORS = ["#262A3A", "#4B2F2C", "#A8492B", "#D8A95A", "#D9D3C7", "#3F6A8C", "#C23B47"];
export const SKIN_COLORS = ["#F3CDB2", "#E3AD88", "#C98A60", "#A46842", "#7C4A33", "#573428"];
export const OUTFIT_COLORS = ["#D8473C", "#D8952F", "#5C8F78", "#44719A", "#DED2BD", "#3B4663", "#80506F"];

/**
 * El corte de la ropa viaja en los dos bits menos significativos del azul de `outfit_color`:
 * el protocolo no cambia y la diferencia de color no se aprecia.
 */
export function dye(color, cut) {
  const blue = (parseInt(color.slice(5, 7), 16) & ~3) | cut;
  return color.slice(0, 5) + blue.toString(16).padStart(2, "0").toUpperCase();
}
export const cutOf = (color) => parseInt(color.slice(5, 7), 16) & 3;

export const DEFAULT_APPEARANCE = {
  hair_style: "short",
  hair_color: HAIR_COLORS[1],
  skin_color: SKIN_COLORS[1],
  outfit_color: dye(OUTFIT_COLORS[0], 1),
};

/** Rampas de cada material a partir de los tres colores elegidos. */
function materials({ hair_color, skin_color, outfit_color }) {
  const warm = isWarm(outfit_color);
  const accent = warm ? "#E2A23B" : COLORS.vermilion;
  return {
    skin: ramp(skin_color, "#5A2142"),
    hair: ramp(hair_color),
    top: ramp(outfit_color),
    trim: ramp(mix(outfit_color, "#232A48", 0.26)),
    shade: ramp(mix(outfit_color, "#1B2140", 0.52)),
    paper: ramp("#EADFCD"),
    accent: ramp(accent),
    accentTrim: ramp(mix(accent, "#3A1B34", 0.28)),
    legs: ramp(warm ? "#38425F" : "#493D4E"),
    boot: ramp("#4A3438"),
    sole: ramp("#D9CBB4"),
    case: ramp("#2C3853"),
  };
}

// --- Movimiento ------------------------------------------------------------------------------

const approach = (rate, dt) => 1 - Math.exp(-rate * dt);
const arc = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, k) => a + (b - a) * k;

/** Muelle subamortiguado: las puntas llegan tarde y se pasan un poco. */
class Drag {
  x = 0; y = 0; z = 0; turn = 0;
  #speed = { x: 0, y: 0, z: 0, turn: 0 };

  /** `velocity`: de la raíz, en unidades por segundo. `turned`: cuánto ha girado. */
  advance(dt, velocity, turned) {
    this.turn = clamp(this.turn - turned, -1.1, 1.1);
    const pull = {
      x: clamp(-velocity.x * 0.034, -10, 10),
      y: clamp(-velocity.y * 0.034, -10, 10),
      z: clamp(-velocity.z * 0.03 + Math.hypot(velocity.x, velocity.y) * 0.012, -5, 9),
      turn: 0,
    };
    for (const axis of ["x", "y", "z", "turn"]) {
      this.#speed[axis] += ((pull[axis] - this[axis]) * 165 - this.#speed[axis] * 13) * dt;
      this[axis] += this.#speed[axis] * dt;
    }
  }
}

/** Golpe: carga (hacia -1), latigazo (hasta 1), un instante clavado y vuelta a 0. */
function strike(t) {
  if (t >= 1) return 0;
  if (t < 0.2) return -smooth(t / 0.2);
  if (t < 0.36) return -1 + 2 * (1 - (1 - (t - 0.2) / 0.16) ** 3);
  if (t < 0.56) return 1;
  return 1 - smooth((t - 0.56) / 0.44);
}

const REST = {
  x: 0, y: 0, hop: 0, facing: { x: 0, y: 1 },
  walkPhase: 0, moving: 0, seated: false,
  punch: 1, hurt: 0, push: { x: 0, y: 0 },
  streaming: false, screen: null, voice: 0, doze: 0, wave: 0, glance: 0, time: 0,
};

const STRIDE = 0.66;
/** Piezas de las piernas: [izquierda, derecha]. */
const LEGS = {
  thigh: [mirror(THIGH), THIGH],
  lap: [mirror(LAP), LAP],
  shin: [mirror(SHIN), SHIN],
  boot: [mirror(BOOT), BOOT],
};

/** Sombra del pelo sobre la frente: un tono menos que la cara. */
const FACE_SHADE = sheets(
  [
    ["skin", onFace(-7.6, 19), onFace(0, 19.6), onFace(0, 16.4), onFace(-7.6, 15)],
    ["skin", onFace(0, 19.6), onFace(7.6, 19), onFace(7.6, 13.6), onFace(0, 16.4)],
  ],
  [0, 1, 0],
);

const INK = "#1A2033";

/** Una Z tallada en un cuadro de lado 1, apoyada en (0, 0). */
const ZED = [0.1, -1, 1.08, -1, 0.98, -0.72, 0.42, -0.25, 0.94, -0.25, 0.88, 0, -0.06, 0, 0.04, -0.28, 0.6, -0.75, 0.04, -0.75];

export class Figure {
  #stage = new Stage();
  #order = []; // Lo que pinta `draw`, de atrás adelante.
  #casters = []; // Piezas que dan sombra.
  #hairDrag = new Drag();
  #clothDrag = new Drag();
  #last = null;
  fist = 1; // Brazo que golpea: 1 el derecho, -1 el izquierdo.

  constructor(appearance) {
    this.wear(appearance);
  }

  wear(appearance) {
    this.ramps = materials(appearance);
    this.hair = HAIR[appearance.hair_style] ?? HAIR.short;
    this.outfit = CUTS[cutOf(appearance.outfit_color)];
    this.brow = ramp(appearance.hair_color)[0];
  }

  /** Avanza `dt` segundos hacia `pose` (lo que falte se toma de `REST`) y coloca todo. */
  animate(dt, pose) {
    const p = { ...REST, ...pose };
    this.pose = p;
    this.#orient(dt, p);
    this.#place(p);
  }

  #orient(dt, p) {
    let look = Math.atan2(p.facing.x, p.facing.y);
    // La pantalla siempre tiene que poder verse.
    if (p.streaming) look = clamp(look, -0.55, 0.55);
    const stance = p.seated ? look * 0.22 : look;
    if (!this.#last) {
      this.head = look;
      this.body = stance;
      this.sit = Number(p.seated);
      this.#last = { x: p.x, y: p.y, z: 0 };
    }
    this.sit += (Number(p.seated) - this.sit) * approach(20, dt);
    const before = { head: this.head, body: this.body };
    // La cabeza gira primero y el cuerpo la sigue.
    this.head += arc(this.head, look) * approach(17, dt);
    this.body += arc(this.body, stance) * approach(12, dt);

    const z = p.hop + this.#bob(p);
    const step = Math.min(dt, 0.04);
    if (step > 0) {
      const velocity = {
        x: (p.x - this.#last.x) / dt,
        y: (p.y - this.#last.y) / dt,
        z: (z - this.#last.z) / dt,
      };
      this.#hairDrag.advance(step, velocity, arc(before.head, this.head));
      this.#clothDrag.advance(step, velocity, arc(before.body, this.body));
    }
    this.#last = { x: p.x, y: p.y, z };
  }

  /** Vaivén vertical de la marcha: más alto cuando las piernas se cruzan. */
  #bob({ walkPhase, moving, time }) {
    return moving * 2.4 * Math.cos(walkPhase * 2) + (1 - moving) * 0.5 * Math.sin(time * 1.9);
  }

  #place(p) {
    const stage = this.#stage;
    stage.clear();
    const { ramps, outfit, hair, sit } = this;
    const seated = sit > 0.5;
    const hit = strike(p.punch);
    // Golpea con el brazo que da a la cámara, y no cambia de brazo a medio golpe.
    if (hit === 0) this.fist = Math.sin(this.body) > 0.3 ? -1 : 1;
    const { fist } = this;
    const heading = { x: Math.sin(this.body), y: Math.cos(this.body) };
    const away = heading.y < -0.05;
    const add = (piece, matrix, origin, options) => stage.add(piece, matrix, origin, ramps, options);

    // --- Pelvis y piernas
    const reach = Math.max(0, hit) * 7 - Math.max(0, -hit) * 3;
    const fall = lean(p.push.x * p.hurt * 0.55, p.push.y * p.hurt * 0.55);
    const swing = Math.sin(p.walkPhase) * STRIDE * p.moving;
    const rest = (1 - sit) * (1 - p.moving) * (1 - Math.min(1, Math.abs(hit) + p.hurt));
    const legs = [-1, 1].map((side) => {
      const phase = p.walkPhase + (side > 0 ? Math.PI : 0);
      const lift = Math.max(0, Math.cos(phase));
      // En reposo el peso va sobre una pierna y la otra queda suelta.
      const loose = side < 0 ? rest : 0;
      const swing = Math.sin(phase) * STRIDE * p.moving - side * fist * Math.abs(hit) * 0.42 + p.hurt * (0.5 + side * 0.25) + loose * 0.2;
      const bend = 0.03 + (0.12 + lift * 1.2) * p.moving + Math.abs(hit) * (side === fist ? 0.35 : 0.1) + p.hurt * 0.75 + loose * 0.22;
      // Sentado: muslos al frente, rodillas separadas y espinillas a plomo.
      return {
        side,
        swing: lerp(swing, 1.2, sit),
        bend: lerp(bend, 1.16 + side * 0.13, sit),
        spread: (0.06 + p.hurt * 0.12 + loose * 0.07) * (1 - sit),
        open: 0.3 * sit,
        stretch: 1 + 0.27 * sit,
      };
    });
    // La cadera baja lo justo para que el pie más bajo toque el suelo.
    const tall = Math.max(...legs.map((leg) =>
      Math.cos(leg.swing) * BONES.thigh + Math.cos(leg.swing - leg.bend) * BONES.shin));
    const ground = lerp(tall * 0.75 + (BONES.thigh + BONES.shin) * 0.25 + BONES.ankle, 12.5, sit);
    const pelvis = [heading.x * reach, heading.y * reach * 1.6, ground + p.hop + this.#bob(p) * 0.4];
    const hips = chain(fall, turn(this.body - swing * 0.2));

    const limbs = legs.map(({ side, swing: forward, bend, spread, open, stretch }) => {
      const mirrored = side < 0 ? 0 : 1;
      const joint = move(hips, pelvis, [side * BONES.hip, 0, -1.5]);
      const thigh = chain(hips, turn(side * open), roll(side * spread), pitch(forward));
      const knee = move(thigh, joint, [0, 0, -BONES.thigh * stretch]);
      const shin = chain(thigh, pitch(-bend));
      const ankle = move(shin, knee, [0, 0, -BONES.shin]);
      const foot = chain(hips, turn(side * 0.22), pitch(((forward - bend) * 0.55 + Math.max(0, forward) * 0.3) * (1 - sit)));
      const depth = (knee[1] + ankle[1]) / 2;
      const bias = Math.abs(heading.x) > 0.5 && side * heading.x > 0 ? -1 : 0;
      const pull = chain(thigh, [1, 0, 0, 0, 1, 0, 0, 0, stretch]);
      const boot = add(LEGS.boot[mirrored], foot, ankle, { bias });
      const calf = add(LEGS.shin[mirrored], shin, knee, { bias });
      return {
        depth,
        // Sentado, la rodilla queda delante de la espinilla; de pie, encima.
        items: [calf, boot, add((seated ? LEGS.lap : LEGS.thigh)[mirrored], pull, joint, { bias: seated ? 1 : bias })],
      };
    }).sort((a, b) => a.depth - b.depth);
    const base = add(PELVIS, hips, pelvis, { bias: -1 });

    // --- Tronco
    const twist = swing * 0.32 - fist * hit * 0.58;
    // Dormido, los hombros se vencen un poco hacia delante y suben y bajan al respirar.
    const slump = p.doze * (0.09 + Math.sin(p.time * 1.5) * 0.025) * (1 - p.hurt);
    const forward = p.moving * 0.17 + Math.max(0, hit) * 0.2 - Math.max(0, -hit) * 0.08 + slump;
    const tilt = lean(heading.x * forward, heading.y * forward);
    const chest = chain(fall, tilt, turn(this.body + twist), roll(rest * 0.035));
    const cloth = { drag: this.#clothDrag };
    const trunk = add(outfit.trunk, chest, pelvis);
    // Al sentarse, cada faldón cae sobre su muslo y el trasero queda debajo.
    const [flapLeft, flapRight, tail] = (outfit.skirt ?? []).map((piece, i) =>
      add(piece, chain(hips, turn([-0.42, 0.42, 0][i] * sit), pitch(1.15 * sit)), pelvis, cloth));
    const front = outfit.front && add(outfit.front, chest, pelvis, cloth);
    const back = outfit.back && add(outfit.back, chest, pelvis, cloth);
    const top = move(chest, pelvis, [0, -0.6, BONES.neck]);
    const neck = add(NECK, chest, top, { bias: -1 });
    const [collarFar, collarNear] = stage.split(add(outfit.collar, chest, pelvis, cloth), top[1]);

    // --- Brazos
    const breath = Math.sin(p.time * 1.9) * (0.02 + p.doze * 0.03);
    const arms = [-1, 1].map((side) => {
      const phase = p.walkPhase + (side > 0 ? 0 : Math.PI);
      let forward = Math.sin(phase) * STRIDE * p.moving + 0.04 - p.moving * 0.1;
      let spread = 0.2 + breath + p.moving * 0.05;
      // De espaldas, el codo se cierra menos: el antebrazo no se esconde tras la manga.
      let bend = 0.24 + p.moving * (0.5 + Math.max(0, Math.sin(phase)) * 0.45) * (1 + Math.min(0, heading.y) * 0.7);
      let inward = p.moving * Math.min(0, heading.y) * 0.3;
      forward = lerp(forward, 0.36, sit);
      spread = lerp(spread, 0.3 + breath, sit);
      bend = lerp(bend, 0.66, sit);
      inward = lerp(inward, 0.5, sit);
      if (p.hurt) {
        forward = lerp(forward, 0.9 + side * 0.3, p.hurt);
        spread = lerp(spread, 1.05, p.hurt);
        bend = lerp(bend, 0.7, p.hurt);
      }
      if (hit) {
        const k = Math.min(1, Math.abs(hit) * 1.4);
        // De cara, el puño baja hacia la cámara; de espaldas, sube: así se ve en ambos casos.
        const aim = 1.5 - heading.y * 0.42;
        if (side === fist) {
          const t = (hit + 1) / 2;
          forward = lerp(forward, lerp(-0.75, aim, t), k);
          bend = lerp(bend, lerp(2.1, 0, t), k);
          spread = lerp(spread, lerp(0.5, 0.02, t), k);
        } else {
          forward = lerp(forward, 0.55, k);
          bend = lerp(bend, 1.75, k);
          inward = lerp(inward, 0.3, k);
        }
      }
      if (p.wave && side > 0) {
        forward = lerp(forward, 0.2, p.wave);
        spread = lerp(spread, 2.35, p.wave);
        bend = lerp(bend, 0.1, p.wave);
        inward = lerp(inward, -0.4 - Math.sin(p.time * 9) * 0.45, p.wave);
      }
      const joint = move(chest, pelvis, [side * BONES.shoulder.x, 0, BONES.shoulder.z]);
      const upper = chain(chest, roll(side * spread), pitch(forward));
      const elbow = move(upper, joint, [0, 0, -BONES.arm]);
      const lower = chain(upper, roll(-side * inward), pitch(bend));
      const wrist = move(lower, elbow, [0, 0, -BONES.forearm]);
      const bias = Math.abs(heading.x) > 0.5 && side * heading.x > 0 ? -1 : 0;
      const mirrored = side < 0 ? 0 : 1;
      const clenched = hit !== 0 || p.hurt > 0.3;
      // El puño que viene hacia la cámara crece un poco, como en una viñeta.
      const scale = side === fist && hit > 0 ? 1 + hit * (0.35 + Math.max(0, heading.y) * 0.3) : 1;
      if (side === fist) this.knuckles = project(move(lower, wrist, [0, 0, -5]));
      return {
        depth: (elbow[1] + wrist[1]) / 2 - pelvis[1],
        raised: side === fist && hit > 0.2 && heading.y > 0.3,
        // Con el brazo en alto, el antebrazo pasa por delante de la manga.
        items: ((sleeve, hand, forearm) => (wrist[2] > elbow[2] ? [sleeve, hand, forearm] : [hand, forearm, sleeve]))(
          add(outfit.sleeves[mirrored], upper, joint, { bias }),
          add(clenched ? FIST : HAND, lower, wrist, { bias, scale }),
          add(outfit.forearm, lower, elbow, { bias }),
        ),
      };
    });

    // --- Cabeza
    const nod = p.hurt * 0.35;
    // De perfil, la cara se abre un poco hacia la cámara para que se lea la expresión.
    const gaze = this.head - Math.sin(this.head) * 0.26 + p.glance;
    // Dormido, la barbilla cae hacia el pecho y cabecea con la respiración.
    const drowse = p.doze * (0.34 + Math.sin(p.time * 1.5 - 0.6) * 0.045) * (1 - p.hurt);
    const skull = chain(
      fall, lean(p.push.x * nod, p.push.y * nod), turn(gaze),
      pitch(-drowse), roll(p.wave * 0.09 - rest * 0.05 + p.doze * 0.07),
    );
    const pivot = move(chest, pelvis, [0, 0.8, BONES.neck]);
    this.place = (point) => project(move(skull, pivot, point));
    const [headX, headY] = this.place([0, 0, p.streaming ? 19 : 12]);
    /** Dónde está la cabeza en pantalla, respecto a los pies: para colocar etiquetas. */
    this.headBox = p.streaming
      ? { x: headX, y: headY, half: 28, top: this.place([0, 0, 36])[1] - 10 }
      : { x: headX, y: headY, half: 14, top: this.place([0, 0, hair.tall ?? 29])[1] };
    const headPieces = [];
    const mane = []; // Mechones detrás de los hombros…
    const tresses = []; // …y por delante de la cabeza o, de espaldas, sobre la ropa.
    if (p.streaming) {
      headPieces.push(add(MONITOR_STEM, skull, pivot), add(MONITOR, skull, pivot), this.#panel);
    } else {
      const locks = hair.locks
        .map((piece) => add(piece, skull, pivot, { drag: this.#hairDrag }))
        .map((item) => ({ item, depth: stage.depth(item) - pivot[1] }))
        .sort((a, b) => a.depth - b.depth);
      const between = (low, high) => locks.filter(({ depth }) => depth >= low && depth < high).map(({ item }) => item);
      mane.push(...between(-Infinity, -5.5));
      headPieces.push(
        ...between(-5.5, -1.5),
        add(HEAD, skull, pivot),
        add(FACE_SHADE, skull, pivot, { bias: -1 }),
        add(NOSE, skull, pivot),
        this.#face,
        add(hair.shell, skull, pivot, { drag: this.#hairDrag }),
        ...between(-1.5, 5),
      );
      tresses.push(...between(5, Infinity));
    }

    // --- Orden: lo que queda detrás del tronco, el tronco y lo que queda delante
    const pick = (test) => arms.filter(test).flatMap((arm) => arm.items);
    const lower = limbs.flatMap((leg) => leg.items);
    this.#order = [
      ...mane,
      !away && back,
      ...pick((arm) => arm.depth < -2),
      ...(seated ? [base, trunk, ...lower, flapLeft, flapRight] : [base, !away && tail, ...lower, flapLeft, flapRight, away && tail, trunk]),
      collarFar,
      neck,
      collarNear,
      !away && front,
      ...pick((arm) => arm.depth >= -2 && !arm.raised),
      ...headPieces,
      away && back,
      ...tresses,
      hit > -0.6 && p.punch > 0.2 && p.punch < 0.5 && this.#smear,
      ...pick((arm) => arm.depth >= -2 && arm.raised),
      p.doze > 0.3 && !p.streaming && this.#snore,
    ].filter(Boolean);
    this.#casters = this.#order.filter((item) => typeof item !== "function");
  }

  // --- Expresión --------------------------------------------------------------------------------

  /** Polígono sobre la cara, en coordenadas (u, v); no se pinta si mira hacia atrás. */
  #feature(ctx, color, corners) {
    const flat = corners.flatMap(([u, v]) => this.place(onFace(u, v)));
    let area = 0;
    for (let i = 0; i < flat.length; i += 2) {
      const j = (i + 2) % flat.length;
      area += flat[i] * flat[j + 1] - flat[j] * flat[i + 1];
    }
    if (Math.abs(area) > 0.15 && area > 0) polygon(ctx, flat, color);
  }

  #face = (ctx) => {
    const { punch, hurt, seated, voice, doze, wave, time } = this.pose;
    const angry = punch < 1;
    const asleep = doze > 0.55 && !angry;
    const blink = (time * 0.27) % 1 > 0.965 ? 0.12 : 1;
    const open = angry ? 0.62 : Math.min(blink, seated ? 0.6 : 1, 1 - doze);
    const frown = angry ? 1.7 : hurt > 0.2 ? -1.2 : asleep ? -0.5 : 0;

    for (const side of [-1, 1]) {
      // Recorridos en el mismo sentido a los dos lados, para saber si miran a cámara.
      const at = (points) => (side > 0 ? points : [...points].reverse()).map(([u, v]) => [u * side, v]);
      if (hurt > 0.2) {
        this.#feature(ctx, INK, at([[1.8, 14.4], [6.6, 12.6], [1.8, 10.6], [1.8, 11.9], [4.2, 12.6], [1.8, 13.1]]));
      } else if (asleep) {
        // Párpados caídos: dos trazos en ángulo, con la punta hacia abajo.
        this.#feature(ctx, INK, at([[1.9, 12.9], [2.3, 13.9], [4.5, 12.7], [6.8, 13.9], [7.3, 12.9], [4.6, 11.2]]));
      } else {
        const lid = (v) => 11.7 + (v - 11.7) * open;
        this.#feature(ctx, INK, at([[2.2, lid(13.3)], [2.9, lid(14.3)], [6.7, lid(14.7)], [5.8, 11.5], [3.4, 11.5]]));
        // El brillo cae del lado de la luz en los dos ojos.
        const glint = side > 0 ? [[2.9, 14.1], [4.5, 14.2], [3.3, 12.9]] : [[4.4, 14.2], [6, 14.4], [5.6, 12.9]];
        if (open > 0.5) this.#feature(ctx, COLORS.cream, at(glint.map(([u, v]) => [u, lid(v)])));
      }
      this.#feature(ctx, this.brow, at([[1.8, 16.4 - frown], [2.1, 17.7 - frown], [7.2, 17.2 + frown * 0.5], [6.9, 16.3 + frown * 0.4]]));
    }

    const talk = voice * (0.5 + 0.5 * Math.sin(time * 17) * Math.sin(time * 5.3));
    if (hurt > 0.2) this.#feature(ctx, INK, [[-2.4, 5.6], [0, 6.4], [2.6, 5.2], [1.4, 2.4], [-1.6, 2.8]]);
    else if (angry) this.#feature(ctx, INK, [[-3, 4.6], [0, 5.4], [3, 4.6], [2.4, 3.4], [0, 4], [-2.4, 3.4]]);
    else if (talk > 0.12) this.#feature(ctx, INK, [[-2.6, 5], [0, 5.3], [2.8, 5], [1.4, 4 - talk * 2.4], [-1.2, 4 - talk * 2.4]]);
    else if (asleep) this.#feature(ctx, INK, [[-1.5, 4.9], [0.2, 5.4], [1.9, 4.8], [1.1, 3.5], [-0.8, 3.5]]);
    else if (wave > 0.5) this.#feature(ctx, INK, [[-3.2, 5.6], [0, 5], [3.6, 5.9], [2, 3], [-1.2, 2.8]]);
    else this.#feature(ctx, INK, [[-2.6, 4.6], [0, 5.3], [3.2, 5.2], [2.2, 4], [0, 4.2]]);
  };

  /** Estela del puño: dos cuñas planas que se afilan hacia atrás. */
  #smear = (ctx) => {
    const [x, y] = this.knuckles;
    // En pantalla, el golpe avanza hacia donde mira y baja al venir hacia la cámara.
    const length = Math.hypot(Math.sin(this.body), Math.cos(this.body) * 0.8);
    const [dx, dy] = [Math.sin(this.body) / length, (Math.cos(this.body) * 0.8) / length];
    const fade = 1 - (this.pose.punch - 0.2) / 0.3;
    const wedge = (reach, width, color) =>
      polygon(ctx, [x + dx * 3 - dy * width, y + dy * 3 + dx * width, x + dx * 3 + dy * width, y + dy * 3 - dx * width, x - dx * reach, y - dy * reach], color);
    wedge(46 * fade + 8, 7, alpha(COLORS.cream, 0.85));
    wedge(28 * fade + 6, 3.4, COLORS.ember);
  };

  /** Tres zetas que suben desde la sien, crecen y se desvanecen por turnos. */
  #snore = (ctx) => {
    const { time, doze } = this.pose;
    const { x, y, half, top } = this.headBox;
    const [low, high] = [y + 9, top + 5];
    for (let i = 0; i < 3; i++) {
      const t = (time * 0.26 + i / 3) % 1;
      const size = 4.4 + t * 5;
      const [left, base] = [x + half - 2 + t * 25, low + (high - low) * t + Math.sin(time * 2.2 + i * 2)];
      const shape = (dx, dy) => ZED.map((value, j) => (j % 2 ? base + dy : left + dx) + value * size);
      ctx.globalAlpha = Math.min(1, t * 6, (1 - t) * 3.2) * Math.min(1, (doze - 0.3) * 2);
      polygon(ctx, shape(1.1, 1.1), COLORS.shadow);
      polygon(ctx, shape(0, 0), COLORS.cream);
    }
    ctx.globalAlpha = 1;
  };

  #panel = (ctx) => {
    const { time, screen } = this.pose;
    drawPanel(ctx, this.place, time, screen);
    drawLiveTag(ctx, this.place([24.5, 7, 36]), time);
  };

  // --- Pintado -------------------------------------------------------------------------------------

  /** Añade al trazo la sombra sobre el suelo, con los pies en (x, y). */
  traceShadow(ctx, at) {
    this.#stage.traceShadow(ctx, this.#casters, at);
  }

  /** Sombra sobre lo que tiene detrás: el respaldo, cuando está sentado. */
  drawBackShadow(ctx) {
    ctx.beginPath();
    this.#stage.traceShadow(ctx, this.#casters, { x: 0, y: 0 }, castBehind(11));
    ctx.fillStyle = SHADOW.fill;
    ctx.fill();
  }

  draw(ctx) {
    for (const item of this.#order) {
      if (typeof item === "function") item(ctx);
      else this.#stage.paint(ctx, item);
    }
  }
}
