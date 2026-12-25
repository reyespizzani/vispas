// Prueba de humo por red: arranca el servidor en otro puerto y juega contra él.
// Uso: cargo build && node tests/smoke.mjs   (Node 22+, sin dependencias)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 3101;
const BASE = `http://127.0.0.1:${PORT}`;
const exe = process.platform === "win32" ? "vispas-server.exe" : "vispas-server";
const dataDir = mkdtempSync(join(tmpdir(), "vispas-smoke-"));
const start = (port, env) =>
  spawn(fileURLToPath(new URL(`../target/debug/${exe}`, import.meta.url)), {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      DB_PATH: join(dataDir, `${port}.db`),
      SESSION_SECRET: "secreto-de-sesion-solo-para-pruebas",
      ALLOWED_ORIGINS: "",
      ...env,
    },
    stdio: "inherit",
  });
// Credenciales ficticias: tienen prioridad sobre `.env`, así que nunca se usan las reales.
const server = start(PORT, {
  HUB_TTL_SECS: "2",
  LIVEKIT_URL: "wss://ejemplo.invalid",
  LIVEKIT_API_KEY: "clave-de-prueba",
  LIVEKIT_API_SECRET: "secreto-de-prueba",
});
const PLAIN_PORT = PORT + 1;
const PLAIN = `http://127.0.0.1:${PLAIN_PORT}`;
const startPlain = (env) =>
  start(PLAIN_PORT, { LIVEKIT_URL: "", LIVEKIT_API_KEY: "", LIVEKIT_API_SECRET: "", ...env });
let plainServer = startPlain();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const look = { hair_style: "bun", hair_color: "#3b2a20", skin_color: "#e8b48f", outfit_color: "#c2553d" };

async function api(method, path, body, token, base = BASE) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

class Client {
  log = [];
  constructor(hub, token, password, first = { type: "JOIN", appearance: look }) {
    const query = new URLSearchParams({ hub, token, ...(password && { password }) });
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?${query}`);
    this.ws.onopen = () => first && this.send(first);
    this.ws.onmessage = (e) => this.log.push(JSON.parse(e.data));
    this.closed = new Promise((resolve) => (this.ws.onclose = resolve));
  }
  send(message) {
    this.ws.send(JSON.stringify(message));
  }
  async expect(type, match = () => true) {
    for (let i = 0; i < 150; i++) {
      const index = this.log.findIndex((m) => m.type === type && match(m));
      if (index >= 0) return this.log.splice(index, 1)[0];
      await sleep(20);
    }
    assert.fail(`no llegó ${type}; pendientes: ${JSON.stringify(this.log)}`);
  }
}

async function ready(base) {
  for (let i = 0; i < 50; i++) {
    const ok = await fetch(`${base}/health`).then((r) => r.text()).catch(() => null);
    if (ok === "OK") return;
    await sleep(100);
  }
  assert.fail(`el servidor no respondió en ${base}`);
}

/** Camina a velocidad legal hasta el destino, enviando MOVE como el cliente real. */
async function walk(client, me, x, y) {
  while (Math.hypot(x - me.x, y - me.y) > 0.5) {
    const d = Math.hypot(x - me.x, y - me.y);
    const step = Math.min(12, d);
    const [fx, fy] = [(x - me.x) / d, (y - me.y) / d];
    me.x += fx * step;
    me.y += fy * step;
    client.send({ type: "MOVE", x: me.x, y: me.y, facing_x: fx, facing_y: fy, epoch: me.epoch });
    await sleep(50);
  }
}

try {
  await Promise.all([ready(BASE), ready(PLAIN)]);

  // Cuentas
  const names = Array.from({ length: 11 }, (_, i) => `jugador_${i}`);
  const users = await Promise.all(
    names.map((username) => api("POST", "/api/register", { username, password: "secreta" })),
  );
  assert.ok(users.every((u) => u.status === 201 && u.body.token && u.body.user_id));
  const [ana, beto] = users.map((u) => u.body);
  assert.equal((await api("POST", "/api/register", { username: "JUGADOR_0", password: "x" })).body.code, "USERNAME_TAKEN");
  assert.equal((await api("POST", "/api/register", { username: "nuevo", password: "" })).body.code, "INVALID_PASSWORD");
  assert.equal((await api("POST", "/api/login", { username: names[0], password: "no" })).status, 401);
  assert.equal((await api("POST", "/api/login", { username: names[0], password: "secreta" })).body.user_id, ana.user_id);
  assert.equal((await api("GET", "/api/me", null, ana.token)).body.username, names[0]);
  assert.equal((await api("GET", "/api/me", null, "falso")).status, 401);

  // Directorio
  const create = (name, extra = {}) => api("POST", "/api/hubs", { name, is_public: true, ...extra }, ana.token);
  assert.equal((await create("dedog")).status, 201);
  assert.equal((await create("DeDog")).body.code, "HUB_NAME_TAKEN");
  assert.equal((await create("con clave", { password: "1234" })).body.has_password, true);
  assert.equal((await create("oculto", { is_public: false })).status, 201);
  assert.equal((await api("POST", "/api/hubs", { name: "anon" })).status, 401);
  assert.deepEqual((await api("GET", "/api/hubs?q=DED")).body, [
    { name: "dedog", current_users: 0, max_users: 10, has_password: false, is_full: false },
  ]);
  assert.deepEqual((await api("GET", "/api/hubs?q=oculto")).body, []);

  // Rechazos del WebSocket
  const rejected = async (client, code) => {
    assert.equal((await client.expect("ERROR")).code, code);
    await client.closed;
  };
  await rejected(new Client("dedog", "falso"), "UNAUTHORIZED");
  await rejected(new Client("nada", ana.token), "HUB_NOT_FOUND");
  await rejected(new Client("con clave", ana.token), "HUB_PASSWORD_REQUIRED");
  await rejected(new Client("con clave", ana.token, "mal"), "HUB_PASSWORD_INVALID");
  await rejected(new Client("dedog", ana.token, null, { type: "PUNCH" }), "BAD_MESSAGE");

  // Dos jugadores en una sala con contraseña: verse, sentarse, golpearse, transmitir
  const a = new Client("con clave", ana.token, "1234");
  const hello = await a.expect("WELCOME");
  const { seats, sofa } = hello.world;
  const b = new Client("con clave", beto.token, "1234");
  const seen = (await a.expect("JOIN")).player;
  assert.equal(seen.username, names[1]);
  assert.deepEqual(seen.appearance, look);
  const meA = hello.players.find((p) => p.user_id === ana.user_id);
  const meB = (await b.expect("WELCOME")).players.find((p) => p.user_id === beto.user_id);

  // Token de LiveKit: solo para quien está dentro del hub, y sin filtrar el secreto
  const livekit = (hub, token) => api("POST", "/api/livekit/token", { hub }, token);
  assert.equal((await livekit("con clave")).status, 401);
  assert.equal((await livekit("nada", ana.token)).status, 404);
  assert.equal((await livekit("con clave", users[5].body.token)).body.code, "NOT_IN_HUB");
  const access = (await livekit("Con Clave", ana.token)).body;
  assert.deepEqual([access.url, access.room], ["wss://ejemplo.invalid", "con clave"]);
  const claims = JSON.parse(Buffer.from(access.token.split(".")[1], "base64url"));
  assert.deepEqual([claims.iss, claims.sub, claims.name], ["clave-de-prueba", ana.user_id, names[0]]);
  assert.deepEqual(claims.video, {
    room: "con clave", roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false,
  });
  assert.ok(!JSON.stringify([access, claims]).includes("secreto-de-prueba"));

  // Sin credenciales el servidor responde 503 y el resto sigue funcionando
  const guest = (await api("POST", "/api/register", { username: "SinVoz", password: "x" }, null, PLAIN)).body;
  const refused = await api("POST", "/api/livekit/token", { hub: "x" }, guest.token, PLAIN);
  assert.deepEqual([refused.status, refused.body.code], [503, "LIVEKIT_NOT_CONFIGURED"]);

  // Tras reiniciar el proceso siguen la cuenta y la sesión
  const restart = async (env) => {
    const exited = new Promise((resolve) => plainServer.once("exit", resolve));
    plainServer.kill("SIGTERM");
    const code = await exited;
    if (process.platform !== "win32") assert.equal(code, 0, "no se cerró limpiamente con SIGTERM");
    plainServer = startPlain(env);
    await ready(PLAIN);
  };
  const guestLogin = () => api("POST", "/api/login", { username: "sinvoz", password: "x" }, null, PLAIN);
  await restart();
  assert.deepEqual((await api("GET", "/api/me", null, guest.token, PLAIN)).body, {
    user_id: guest.user_id, username: "SinVoz",
  });
  assert.equal((await guestLogin()).body.user_id, guest.user_id);

  // CORS: por defecto la app y esta máquina; con ALLOWED_ORIGINS, solo la lista
  const allowed = async (origin) => {
    const headers = { origin, "access-control-request-method": "POST" };
    const res = await fetch(`${PLAIN}/api/login`, { method: "OPTIONS", headers });
    return res.headers.get("access-control-allow-origin") === origin;
  };
  const origins = ["tauri://localhost", "http://tauri.localhost", "http://127.0.0.1:1430", "https://ejemplo.com"];
  assert.deepEqual(await Promise.all(origins.map(allowed)), [true, true, true, false]);

  // Con otro secreto las sesiones viejas dejan de valer, pero la cuenta sigue
  await restart({
    SESSION_SECRET: "otro-secreto-de-sesion-para-pruebas",
    ALLOWED_ORIGINS: "tauri://localhost, http://tauri.localhost",
  });
  assert.equal((await api("GET", "/api/me", null, guest.token, PLAIN)).status, 401);
  assert.equal((await guestLogin()).status, 200);
  assert.deepEqual(await Promise.all(origins.map(allowed)), [true, true, false, false]);

  // Chat: llega a todo el hub como texto plano, y a nadie más
  await create("aparte");
  const outsider = new Client("aparte", users[2].body.token);
  await outsider.expect("WELCOME");
  const markup = '<img src=x onerror="alert(1)"> & hola';
  a.send({ type: "CHAT_MESSAGE", text: `  ${markup}\n\u202e ` });
  for (const client of [a, b]) {
    const said = await client.expect("CHAT_MESSAGE");
    assert.deepEqual([said.user_id, said.text], [ana.user_id, markup]);
  }
  a.send({ type: "CHAT_MESSAGE", text: " \n\t " });
  a.send({ type: "CHAT_MESSAGE", text: "x".repeat(241) });
  assert.equal((await a.expect("ERROR")).code, "CHAT_TOO_LONG");
  for (let i = 0; i < 6; i++) b.send({ type: "CHAT_MESSAGE", text: `mensaje ${i}` });
  assert.equal((await b.expect("ERROR")).code, "CHAT_TOO_FAST");
  await a.expect("CHAT_MESSAGE", (m) => m.text === "mensaje 4");
  assert.ok(!a.log.some((m) => m.text === "mensaje 5"), "se saltó el límite del chat");
  assert.ok(!outsider.log.some((m) => m.type === "CHAT_MESSAGE"), "el chat salió del hub");
  outsider.ws.close();

  // AFK: lo ve todo el hub, también quien entra después, y se quita al volver
  b.send({ type: "AFK_STATE", is_afk: true });
  const away = await a.expect("AFK_STATE");
  assert.deepEqual([away.user_id, away.is_afk], [beto.user_id, true]);
  const late = new Client("con clave", users[3].body.token, "1234");
  const roster = (await late.expect("WELCOME")).players;
  assert.deepEqual(roster.filter((p) => p.is_afk).map((p) => p.user_id), [beto.user_id]);
  late.ws.close();
  await a.expect("LEAVE", (m) => m.user_id === users[3].body.user_id);
  b.send({ type: "AFK_STATE", is_afk: false });
  assert.equal((await a.expect("AFK_STATE")).is_afk, false);

  // Bajan a la zona frontal rodeando el sillón y se acercan al asiento 0.
  const front = sofa.y + sofa.h + 30;
  const around = async (client, me, x) => {
    if (me.y < front) await walk(client, me, me.x < 600 ? 330 : 870, me.y < sofa.y - 20 ? me.y : front);
    await walk(client, me, me.x < 600 ? 330 : 870, front);
    await walk(client, me, x, front);
  };
  await Promise.all([around(a, meA, seats[0].x), around(b, meB, seats[1].x)]);
  assert.ok(!a.log.some((m) => m.type === "CORRECT"), "corrigió un movimiento legal");
  await b.expect("MOVE", (m) => Math.abs(m.x - seats[0].x) < 1);

  b.send({ type: "SIT", seat: 1 });
  assert.equal((await a.expect("SIT")).seat, 1);
  const aim = { x: seats[1].x - meA.x, y: seats[1].y - meA.y };
  await walk(a, meA, meA.x + 40, front);
  a.send({ type: "MOVE", x: meA.x, y: meA.y, facing_x: aim.x, facing_y: aim.y, epoch: meA.epoch });
  a.send({ type: "PUNCH" });
  a.send({ type: "PUNCH" }); // En cooldown: no debe producir otro evento.
  const punch = await b.expect("PUNCH");
  assert.equal(punch.hit.user_id, beto.user_id);
  assert.equal(punch.hit.stun_ms, 300);
  await sleep(150);
  assert.ok(!b.log.some((m) => m.type === "PUNCH"), "el cooldown no se respetó");

  await sleep(250);
  b.send({ type: "STREAM_STATE", is_streaming: true });
  assert.equal((await a.expect("STREAM_STATE")).is_streaming, true);
  b.ws.close();
  assert.equal((await a.expect("STREAM_STATE")).is_streaming, false, "no cerró la transmisión al salir");
  assert.equal((await a.expect("LEAVE")).user_id, beto.user_id);

  // Aforo: 10 dentro, el undécimo recibe HUB_FULL; con hueco libre ya puede entrar
  // (hub propio: `dedog` ya pudo caducar durante el duelo)
  await create("lleno");
  const crowd = users.slice(0, 10).map((u) => new Client("lleno", u.body.token));
  await Promise.all(crowd.map((c) => c.expect("WELCOME")));
  await rejected(new Client("lleno", users[10].body.token), "HUB_FULL");
  const [full] = (await api("GET", "/api/hubs?q=lleno")).body;
  assert.deepEqual([full.current_users, full.is_full], [10, true]);
  crowd[3].ws.close();
  await crowd[0].expect("LEAVE");
  const last = new Client("lleno", users[10].body.token);
  assert.equal((await last.expect("WELCOME")).players.length, 10);

  // Limpieza: con HUB_TTL_SECS=2 un hub vacío desaparece y uno ocupado no
  a.ws.close();
  await sleep(3600);
  assert.deepEqual((await api("GET", "/api/hubs?q=")).body.map((h) => h.name), ["lleno"]);

  console.log("OK: cuentas, hubs, rechazos, movimiento, sillón, golpes, transmisión, chat, AFK, token de LiveKit, reinicio, CORS, aforo y limpieza");
} finally {
  server.kill();
  plainServer.kill();
  await sleep(200); // En Windows no se puede borrar un archivo aún abierto.
  rmSync(dataDir, { recursive: true, force: true });
}
process.exit(0);
