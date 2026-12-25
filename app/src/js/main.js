// Arranque y navegación entre pantallas: cuenta -> lobby -> sala.
import { api, connectToHub } from "./api.js";
import { $, animate, fitCanvas, toast } from "./dom.js";
import { drawCharacter } from "./draw/character.js";
import { drawSofa } from "./draw/scenery.js";
import { ellipse } from "./draw/palette.js";
import { currentAppearance, setupCreator, setupHubs } from "./lobby.js";
import { Room } from "./room/room.js";
import { load, remove, save } from "./storage.js";

const RETRY_MS = 2000;
let session = load("session"); // { user_id, username, token }

function show(screen) {
  for (const node of document.querySelectorAll("[data-screen]")) {
    node.hidden = node.dataset.screen !== screen;
  }
}

// --- Cuenta -------------------------------------------------------------------------

function setupAuth() {
  const form = $("#auth-form");
  const errorBox = $(".form-error", form);
  let mode = "login";

  const setMode = (next) => {
    mode = next;
    const isLogin = mode === "login";
    $("#auth-title").textContent = isLogin ? "Inicia sesión" : "Crea tu cuenta";
    $("#auth-submit").textContent = isLogin ? "Entrar" : "Crear cuenta";
    $("#auth-switch").textContent = isLogin ? "Crear una cuenta" : "Ya tengo cuenta";
    form.password.autocomplete = isLogin ? "current-password" : "new-password";
    errorBox.textContent = "";
  };
  $("#auth-switch").addEventListener("click", () => setMode(mode === "login" ? "register" : "login"));
  setMode(load("known") ? "login" : "register");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = $("#auth-submit");
    if (submit.disabled) return;
    submit.disabled = true;
    errorBox.textContent = "";
    try {
      const credentials = { username: form.username.value.trim(), password: form.password.value };
      session = await api[mode](credentials);
      save("session", session);
      save("known", true);
      form.reset();
      openLobby();
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });

  setupAuthScene();
}

/** Tres personajes en el sillón, uno de ellos transmitiendo. */
function setupAuthScene() {
  const canvas = $("#auth-scene");
  const sofa = { x: -157, y: -100, w: 314, h: 100 };
  const guests = [
    [-81, { hair_style: "curly", hair_color: "#2B2118", skin_color: "#B87547", outfit_color: "#E0A53B" }],
    [0, { hair_style: "short", hair_color: "#6B4226", skin_color: "#F0BE98", outfit_color: "#6B9072" }],
    [81, { hair_style: "bun", hair_color: "#E3B75B", skin_color: "#FBD9BD", outfit_color: "#3E6296" }],
  ];
  animate(canvas, (time) => {
    const { ctx, width, height } = fitCanvas(canvas);
    const scale = Math.min(width / 460, height / 330);
    ctx.translate(width / 2, height / 2 + 70 * scale);
    ctx.scale(scale, scale);
    ellipse(ctx, 0, 0, 220, 62, "#253758");
    ellipse(ctx, 0, 0, 204, 54, "#2D4268");
    drawSofa(ctx, sofa, guests.length);
    guests.forEach(([x, look], i) => {
      ctx.save();
      ctx.translate(x, sofa.y + 60);
      const glance = i === 1 ? 0 : (i === 0 ? 1 : -1) * (Math.sin(time * 0.7 + i) > -0.3 ? 0.8 : 0);
      drawCharacter(ctx, look, {
        seated: true,
        facing: { x: glance, y: 1 },
        streaming: i === 1,
        time: time + i * 1.3,
      });
      ctx.restore();
    });
  });
}

// --- Lobby y sala ----------------------------------------------------------------------

let hubs;
let creator;

function openLobby() {
  $("#lobby-user").textContent = session.username;
  show("lobby");
  creator.redraw(); // Las miniaturas necesitan estar visibles para medirse.
  hubs.start();
}

function logout(message) {
  session = null;
  remove("session");
  hubs.stop();
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  show("auth");
  if (message) toast(message);
}

function reportError(error) {
  if (error.code === "UNAUTHORIZED") logout(error.message);
  else toast(error.message);
}

let entering = false;
async function enterHub({ hub, password }) {
  if (entering) return;
  entering = true;
  try {
    const { welcome, connection } = await connectToHub({
      hub,
      password,
      token: session.token,
      appearance: currentAppearance(),
    });
    hubs.stop();
    show("room"); // Antes de crear la sala: el canvas debe tener tamaño.
    new Room({
      welcome,
      connection,
      token: session.token,
      onExit: (reason) => {
        openLobby();
        if (reason) reportError(reason);
      },
    });
  } finally {
    entering = false;
  }
}

// --- Arranque ----------------------------------------------------------------------------

async function start() {
  setupAuth();
  creator = setupCreator();
  hubs = setupHubs({ enter: enterHub, getToken: () => session?.token, onError: reportError });
  $("#logout").addEventListener("click", () => logout());

  if (!session) return show("auth");
  // Con sesión guardada, espera al servidor en lugar de pedir la contraseña otra vez.
  for (;;) {
    try {
      await api.me(session.token);
      return openLobby();
    } catch (error) {
      if (error.code !== "OFFLINE") return logout(error.message);
      $("#splash-status").textContent = `${error.message} Reintentando…`;
      show("splash");
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

start();
