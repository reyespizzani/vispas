// Direcciones del servidor de Vispas, sin barra final. El WebSocket usa la misma
// (`https://` pasa a `wss://`).
const LOCAL = "http://127.0.0.1:3001";
const PRODUCTION = "https://vispas-production.up.railway.app";

/** Sin actividad durante este tiempo, tu personaje pasa a AFK. Para probarlo: 10 * 1000. */
export const AFK_TIMEOUT_MS = 5 * 60 * 1000;

// Única línea que cambia al publicar: LOCAL o PRODUCTION.
export const SERVER_URL = PRODUCTION;
