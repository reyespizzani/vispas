// Direcciones del servidor de Vispas, sin barra final. El WebSocket usa la misma
// (`https://` pasa a `wss://`).
const LOCAL = "http://127.0.0.1:3001";
const PRODUCTION = "https://TU-APP.fly.dev";

// Única línea que cambia al publicar: LOCAL o PRODUCTION.
export const SERVER_URL = LOCAL;
