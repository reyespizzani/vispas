// Arranque y navegación entre pantallas: cuenta -> lobby -> sala.
import { api, connectToHub } from "./api.js";
import { $, toast } from "./dom.js";
import { spreadGrain } from "./draw/atmosphere.js";
import { setupCover } from "./cover.js";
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

  setupCover($("#auth-scene"));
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
  spreadGrain();
  await document.fonts.load('700 16px "Space Grotesk"').catch(() => {}); // Los canvas no esperan a la fuente.
  setupAuth();
  creator = setupCreator();
  hubs = setupHubs({ enter: enterHub, getToken: () => session?.token, onError: reportError });
  $("#logout").addEventListener("click", () => logout());

  if (!session) return show("auth");
  show("splash");
  // Con sesión guardada, espera al servidor en lugar de pedir la contraseña otra vez.
  for (;;) {
    try {
      await api.me(session.token);
      return openLobby();
    } catch (error) {
      if (error.code !== "OFFLINE") return logout(error.message);
      $("#splash-status").textContent = `${error.message} Reintentando…`;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

start();
