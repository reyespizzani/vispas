import { SERVER_URL } from "./config.js";

/** Error con el `code` del servidor (o `OFFLINE`) y un mensaje para mostrar. */
export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const offline = () =>
  new ApiError("OFFLINE", `No hay conexión con el servidor (${SERVER_URL}). ¿Está encendido?`);

async function request(method, path, { body, token } = {}) {
  let response;
  try {
    response = await fetch(SERVER_URL + path, {
      method,
      headers: {
        ...(body && { "Content-Type": "application/json" }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw offline();
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(data?.code ?? "UNKNOWN", data?.message ?? "El servidor rechazó la petición.");
  }
  return data;
}

export const api = {
  register: (credentials) => request("POST", "/api/register", { body: credentials }),
  login: (credentials) => request("POST", "/api/login", { body: credentials }),
  me: (token) => request("GET", "/api/me", { token }),
  searchHubs: (query) => request("GET", `/api/hubs?q=${encodeURIComponent(query)}`),
  livekitToken: (hub, token) => request("POST", "/api/livekit/token", { body: { hub }, token }),
  createHub: (hub, token) => request("POST", "/api/hubs", { body: hub, token }),
};

/**
 * Abre el WebSocket de un hub y envía el personaje. Se resuelve al recibir `WELCOME`
 * con `{ welcome, connection }`; a partir de ahí los mensajes van a
 * `connection.onmessage` y el cierre a `connection.onclose`, que hay que asignar
 * en el mismo turno (sin `await` de por medio) para no perder ninguno.
 */
export function connectToHub({ hub, password, token, appearance }) {
  const params = new URLSearchParams({ hub, token });
  if (password) params.set("password", password);
  const socket = new WebSocket(`${SERVER_URL.replace(/^http/, "ws")}/ws?${params}`);

  const connection = {
    onmessage: () => {},
    onclose: () => {},
    send: (message) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    close: () => {
      connection.onclose = () => {};
      socket.close();
    },
  };

  return new Promise((resolve, reject) => {
    let failure = null;
    let joined = false;
    socket.onopen = () => connection.send({ type: "JOIN", appearance });
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      // Ya dentro, solo este error anuncia un cierre; los demás son avisos sueltos.
      if (message.type === "ERROR" && (!joined || message.code === "SESSION_REPLACED")) {
        failure = new ApiError(message.code, message.message);
      }
      if (joined) {
        connection.onmessage(message);
      } else if (message.type === "WELCOME") {
        joined = true;
        resolve({ welcome: message, connection });
      }
    };
    socket.onclose = () => {
      if (joined) connection.onclose(failure);
      else reject(failure ?? offline());
    };
  });
}
