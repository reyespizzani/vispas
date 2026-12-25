// Creador de personaje, buscador de hubs y diálogos de crear / contraseña.
import { api } from "./api.js";
import { $, animate, el, fitCanvas, icon } from "./dom.js";
import {
  DEFAULT_APPEARANCE,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFIT_COLORS,
  SKIN_COLORS,
  drawCharacter,
  drawPortrait,
} from "./draw/character.js";
import { ellipse } from "./draw/palette.js";
import { load, save } from "./storage.js";

const REFRESH_MS = 4000;

// --- Personaje -------------------------------------------------------------------

const appearance = { ...DEFAULT_APPEARANCE, ...load("appearance") };
export const currentAppearance = () => ({ ...appearance });

export function setupCreator() {
  const thumbnails = [];
  const redraw = () => thumbnails.forEach((draw) => draw());

  const choice = (field, value, label, content) => {
    const input = el("input", { type: "radio", name: field, value, checked: appearance[field] === value });
    input.setAttribute("aria-label", label);
    input.addEventListener("change", () => {
      appearance[field] = value;
      save("appearance", appearance);
      redraw();
    });
    return el("label", { className: field === "hair_style" ? "style-option" : "swatch" }, input, content);
  };

  $("#hair-styles").append(
    ...HAIR_STYLES.map(([style, label]) => {
      const canvas = el("canvas");
      thumbnails.push(() => {
        const { ctx, width, height } = fitCanvas(canvas);
        ctx.translate(width / 2, height / 2 + 5);
        ctx.scale(0.85, 0.85);
        drawPortrait(ctx, { ...appearance, hair_style: style });
      });
      return choice("hair_style", style, label, canvas);
    }),
  );
  const swatches = (id, field, colors) =>
    $(id).append(
      ...colors.map((color, i) => {
        const dot = el("span");
        dot.style.background = color;
        return choice(field, color, `Tono ${i + 1}`, dot);
      }),
    );
  swatches("#hair-colors", "hair_color", HAIR_COLORS);
  swatches("#skin-colors", "skin_color", SKIN_COLORS);
  swatches("#outfit-colors", "outfit_color", OUTFIT_COLORS);

  // La vista previa mira hacia el cursor.
  const preview = $("#preview");
  const target = { x: 0, y: 1 };
  const look = { x: 0, y: 1 };
  window.addEventListener("pointermove", (event) => {
    const box = preview.getBoundingClientRect();
    if (!box.width) return;
    const dx = event.clientX - (box.left + box.width / 2);
    target.x = Math.max(-1, Math.min(1, dx / 260));
    target.y = Math.sqrt(1 - target.x ** 2);
  });
  animate(preview, (time) => {
    const { ctx, width, height } = fitCanvas(preview);
    look.x += (target.x - look.x) * 0.12;
    look.y += (target.y - look.y) * 0.12;
    ctx.translate(width / 2, height - 30);
    ctx.scale(1.75, 1.75);
    ellipse(ctx, 0, 1, 52, 13, "#253758");
    ellipse(ctx, 0, 0, 24, 7, "rgba(8, 12, 26, 0.4)");
    drawCharacter(ctx, appearance, { facing: look, time });
  });

  return { redraw };
}

// --- Hubs --------------------------------------------------------------------------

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

  function rows({ query, hubs, error }) {
    if (error) return [el("p", { className: "empty" }, error)];
    const items = hubs.map((hub) => {
      const row = el(
        "button",
        { type: "button", className: "hub", disabled: hub.is_full },
        el("span", { className: "hub-name" }, hub.name),
        hub.has_password ? icon("lock") : null,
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
        { type: "button", className: "hub hub-direct" },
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
