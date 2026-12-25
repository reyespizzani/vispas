// Creador de personaje, buscador de hubs y diálogos de crear / contraseña.
import { api } from "./api.js";
import { $, animate, bake, el, fitCanvas, icon } from "./dom.js";
import {
  DEFAULT_APPEARANCE,
  Figure,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFIT_COLORS,
  OUTFIT_CUTS,
  SKIN_COLORS,
  cutOf,
  dye,
} from "./draw/character.js";
import { nearest, ramp } from "./draw/palette.js";
import { drawLoungeBackdrop, drawLoungeFurniture, drawPedestalShadow, drawStudio, frameLounge } from "./draw/scenery.js";
import { load, save } from "./storage.js";

const REFRESH_MS = 4000;

// --- Personaje -------------------------------------------------------------------

const appearance = { ...DEFAULT_APPEARANCE, ...load("appearance") };
// Un aspecto guardado con otra paleta pasa a los colores más parecidos de esta.
appearance.hair_color = nearest(appearance.hair_color, HAIR_COLORS);
appearance.skin_color = nearest(appearance.skin_color, SKIN_COLORS);
appearance.outfit_color = dye(nearest(appearance.outfit_color, OUTFIT_COLORS), cutOf(appearance.outfit_color));
export const currentAppearance = () => ({ ...appearance });

/** Lo que se elige en pantalla: el color de la ropa guarda además su corte. */
const CHOICES = {
  hair_style: { get: () => appearance.hair_style, set: (value) => (appearance.hair_style = value) },
  hair_color: { get: () => appearance.hair_color, set: (value) => (appearance.hair_color = value) },
  skin_color: { get: () => appearance.skin_color, set: (value) => (appearance.skin_color = value) },
  outfit_cut: {
    get: () => cutOf(appearance.outfit_color),
    set: (cut) => (appearance.outfit_color = dye(appearance.outfit_color, cut)),
  },
  outfit_color: {
    get: () => nearest(appearance.outfit_color, OUTFIT_COLORS),
    set: (color) => (appearance.outfit_color = dye(color, cutOf(appearance.outfit_color))),
  },
};

export function setupCreator() {
  const redraws = [];
  const redraw = () => redraws.forEach((draw) => draw());

  const choice = (field, value, label, content) => {
    const { get, set } = CHOICES[field];
    const input = el("input", { type: "radio", name: field, value, checked: get() === value });
    input.setAttribute("aria-label", label);
    input.addEventListener("change", () => {
      set(value);
      save("appearance", appearance);
      redraw();
    });
    return el("label", { title: label }, input, content);
  };

  /** Miniatura con una pieza cambiada: encuadra al personaje entre las alturas `top` y `bottom`. */
  const tiles = [];
  const tile = (change, top, bottom) => {
    const canvas = el("canvas");
    tiles.push(() => {
      const { ctx, width, height } = fitCanvas(canvas);
      if (!height) return;
      const figure = new Figure({ ...appearance, ...change() });
      figure.animate(0, { facing: { x: -0.42, y: 0.9 } });
      const zoom = height / (top - bottom);
      ctx.translate(width / 2, top * zoom);
      ctx.scale(zoom, zoom);
      figure.draw(ctx);
    });
    return canvas;
  };
  const drawTiles = () => tiles.forEach((draw) => draw());
  redraws.push(drawTiles);
  window.addEventListener("resize", drawTiles);
  $("#hair-styles").append(
    ...HAIR_STYLES.map(([style, label]) =>
      choice("hair_style", style, label, tile(() => ({ hair_style: style }), 119, 73))),
  );
  $("#outfit-cuts").append(
    ...OUTFIT_CUTS.map((label, cut) =>
      choice("outfit_cut", cut, label, tile(() => ({ outfit_color: dye(appearance.outfit_color, cut) }), 90, 36))),
  );
  redraws.push(() => {
    $("#hair-name").textContent = HAIR_STYLES.find(([style]) => style === appearance.hair_style)[1];
    $("#outfit-name").textContent = OUTFIT_CUTS[cutOf(appearance.outfit_color)];
  });

  const chips = (id, field, colors) =>
    $(id).append(
      ...colors.map((color, i) => {
        const chip = el("span");
        chip.style.setProperty("--light", ramp(color)[3]);
        chip.style.setProperty("--tone", color);
        return choice(field, color, `Tono ${i + 1}`, chip);
      }),
    );
  chips("#hair-colors", "hair_color", HAIR_COLORS);
  chips("#skin-colors", "skin_color", SKIN_COLORS);
  chips("#outfit-colors", "outfit_color", OUTFIT_COLORS);

  redraws.push(setupPreview());
  return { redraw };
}

const TURNS = [["Frente", 0], ["Lado", Math.PI / 2], ["Espalda", Math.PI]];
const ACTS = ["Quieto", "Caminar", "Saludar"];
const WALK_SPEED = 230;

/** Vista previa sobre el pedestal: se gira con los botones o arrastrando. */
function setupPreview() {
  const canvas = $("#preview");
  const figure = new Figure(appearance);
  let yaw = 0;
  let act = 0;
  let glance = 0;

  const segments = (id, labels, pick) =>
    labels.map((label, i) => {
      const input = el("input", { type: "radio", name: id, checked: i === 0 });
      input.addEventListener("change", () => pick(i));
      $(`#${id}`).append(el("label", {}, input, el("span", {}, label)));
      return input;
    });
  const turns = segments("preview-turn", TURNS.map(([label]) => label), (i) => (yaw = TURNS[i][1]));
  segments("preview-act", ACTS, (i) => (act = i));

  let grabbed = null;
  canvas.addEventListener("pointerdown", (event) => {
    grabbed = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (grabbed === null) return;
    if (event.clientX !== grabbed) for (const input of turns) input.checked = false;
    yaw += (event.clientX - grabbed) * 0.012;
    grabbed = event.clientX;
  });
  for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, () => (grabbed = null));
  // La cabeza sigue el cursor.
  window.addEventListener("pointermove", ({ clientX }) => {
    const box = canvas.getBoundingClientRect();
    if (box.width) glance = Math.max(-1, Math.min(1, (clientX - box.left - box.width / 2) / 420));
  });

  let studio;
  let last = 0;
  const motion = { moving: 0, wave: 0, walkPhase: 0, x: 0, y: 0 };
  animate(canvas, (time) => {
    const dt = Math.min(0.05, Math.max(0.001, time - last));
    last = time;
    const facing = { x: Math.sin(yaw), y: Math.cos(yaw) };
    motion.moving += (Number(act === 1) - motion.moving) * (1 - Math.exp(-9 * dt));
    motion.wave += (Number(act === 2) - motion.wave) * (1 - Math.exp(-9 * dt));
    const step = motion.moving * WALK_SPEED * dt;
    motion.walkPhase += step * 0.058;
    // Camina sin moverse del sitio, pero el pelo y la ropa notan el avance.
    motion.x += facing.x * step;
    motion.y += facing.y * step;

    const { ctx, width, height } = fitCanvas(canvas);
    // Cabe entero, pedestal incluido, entre el título y los botones.
    const scale = Math.max(1.2, Math.min(4.6, (height - 176) / 142, width / 84));
    const feet = { x: width * 0.5, y: height - 120 - scale * 24, scale };
    const dpr = canvas.width / width;
    if (studio?.key !== `${width} ${height} ${dpr}`) {
      studio = bake(width, height, dpr, (layer) => drawStudio(layer, width, height, feet));
      studio.key = `${width} ${height} ${dpr}`;
    }
    ctx.drawImage(studio.canvas, 0, 0, studio.width, studio.height);
    figure.animate(dt, { ...motion, facing, time, glance: glance * Math.max(0, facing.y) * 0.5 });
    ctx.translate(feet.x, feet.y);
    ctx.scale(scale, scale);
    drawPedestalShadow(ctx, figure);
    figure.draw(ctx);
  });
  return () => figure.wear(appearance);
}

// --- Hubs --------------------------------------------------------------------------

/** Aforo de un hub: una muesca por plaza, las ocupadas encendidas. */
function seats({ current_users, max_users }) {
  const marks = Array.from({ length: max_users }, (_, i) => el("i", { className: i < current_users ? "taken" : "" }));
  const row = el("span", { className: "hub-seats" }, ...marks);
  row.setAttribute("aria-hidden", "true");
  return row;
}

/** `enter({ hub, password })` debe rechazar con un `ApiError` si no se pudo entrar. */
export function setupHubs({ enter, getToken, onError }) {
  const search = $("#hub-search");
  const list = $("#hub-list");
  let rendered = "";
  let latest = 0;
  let debounce;
  let polling;

  async function refresh() {
    const request = ++latest;
    const query = search.value.trim();
    let view;
    try {
      view = { query, hubs: await api.searchHubs(query) };
    } catch (error) {
      view = { query, error: error.message };
    }
    // Descarta respuestas viejas y evita repintar si nada cambió (conserva el foco).
    const signature = JSON.stringify(view);
    if (request !== latest || signature === rendered) return;
    rendered = signature;
    list.replaceChildren(...rows(view));
  }

  // El sillón vacío ocupa el hueco que deja la lista; con muchos hubs, desaparece.
  const scene = $("#hub-scene");
  new ResizeObserver(() => {
    const { ctx, width, height } = fitCanvas(scene);
    if (height < 170) return;
    frameLounge(ctx, width, height, width / 462);
    drawLoungeBackdrop(ctx);
    drawLoungeFurniture(ctx);
  }).observe(scene);

  function rows({ query, hubs, error }) {
    if (error) return [el("p", { className: "empty" }, error)];
    const items = hubs.map((hub) => {
      const row = el(
        "button",
        { type: "button", className: "hub plate", disabled: hub.is_full },
        el("span", { className: "hub-name" }, hub.name),
        hub.has_password ? icon("lock") : null,
        seats(hub),
        hub.is_full ? el("span", { className: "badge" }, "LLENA") : null,
        el("span", { className: "hub-count" }, `${hub.current_users}/${hub.max_users}`),
      );
      if (hub.has_password) row.setAttribute("aria-label", `${hub.name}, con contraseña`);
      row.addEventListener("click", () => join(hub.name, hub.has_password));
      return row;
    });

    const exact = hubs.some((hub) => hub.name.toLowerCase() === query.toLowerCase());
    if (query && !exact) {
      const direct = el(
        "button",
        { type: "button", className: "hub plate hub-direct" },
        el("span", { className: "hub-name" }, `Entrar a «${query}»`),
        el("span", { className: "hub-hint" }, "si es un hub privado"),
      );
      direct.addEventListener("click", () => join(query, false));
      items.push(direct);
    } else if (!items.length) {
      items.push(el("p", { className: "empty" }, "Todavía no hay hubs abiertos. Crea el primero."));
    }
    return items;
  }

  async function join(hub, needsPassword) {
    if (needsPassword) return askPassword(hub);
    try {
      await enter({ hub });
    } catch (error) {
      if (error.code === "HUB_PASSWORD_REQUIRED") askPassword(hub);
      else {
        onError(error);
        refresh();
      }
    }
  }

  function askPassword(hub) {
    $("#password-hub").textContent = hub;
    openDialog($("#password-dialog"), async (data) => {
      await enter({ hub, password: data.get("password") });
    });
  }

  $("#create-hub").addEventListener("click", () => {
    const dialog = $("#create-dialog");
    openDialog(dialog, async (data) => {
      const name = data.get("name").trim();
      const password = data.get("password");
      const is_public = data.get("is_public") === "on";
      try {
        await api.createHub({ name, password: password || null, is_public }, getToken());
      } catch (error) {
        if (error.code === "UNAUTHORIZED") {
          dialog.close();
          return onError(error);
        }
        throw error;
      }
      await enter({ hub: name, password });
    });
    $("[name=name]", dialog).value = search.value.trim();
  });

  search.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(refresh, 180);
  });

  return {
    start() {
      this.stop();
      rendered = "";
      refresh();
      polling = setInterval(refresh, REFRESH_MS);
    },
    stop() {
      clearInterval(polling);
      latest++;
    },
  };
}

/** Abre un <dialog> con formulario; los errores de `onSubmit` se muestran dentro. */
function openDialog(dialog, onSubmit) {
  const form = $("form", dialog);
  const errorBox = $(".form-error", dialog);
  form.reset();
  errorBox.textContent = "";
  form.onsubmit = async (event) => {
    event.preventDefault();
    const submit = $("[type=submit]", form);
    if (submit.disabled) return;
    submit.disabled = true;
    errorBox.textContent = "";
    try {
      await onSubmit(new FormData(form));
      dialog.close();
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  $("[data-cancel]", dialog).onclick = () => dialog.close();
  dialog.showModal();
}
