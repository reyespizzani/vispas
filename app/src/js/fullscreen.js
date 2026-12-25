// Pantalla completa de verdad. En la app la pone la ventana nativa, que se comporta igual en
// Windows y en macOS; en un navegador, la API del documento.
const tauri = window.__TAURI_INTERNALS__;
const ask = (command, args) => tauri.invoke(`plugin:${command}`, { label: "main", ...args });

/** La ventana nativa anima el cambio y tarda en darlo por hecho: se le pregunta varias veces. */
const CHECKS_MS = [250, 500, 750, 1000, 1500, 2500];

let full = false;

export async function setFullscreen(on) {
  full ||= on;
  if (tauri) await ask("window|set_fullscreen", { value: on });
  else if (on) await document.documentElement.requestFullscreen();
  else if (document.fullscreenElement) await document.exitFullscreen();
}

/** Avisa al salir, también si es por el botón de la ventana, el menú o el Esc del navegador. */
export function onFullscreenExit(callback, signal) {
  if (!tauri) {
    document.addEventListener("fullscreenchange", () => document.fullscreenElement || callback(), { signal });
    return;
  }
  let left = false;
  const check = async () => {
    const before = full;
    full = await ask("window|is_fullscreen");
    if (signal.aborted) return;
    if (full) left = false;
    else if (before) {
      left = true;
      callback();
    }
    // Al terminar de salir, la ventana de macOS se queda con el teclado: se le devuelve a la
    // página o WASD no respondería hasta hacer clic.
    if (left) await ask("webview|set_webview_focus");
  };
  let checks = [];
  window.addEventListener("resize", () => {
    checks.forEach(clearTimeout);
    checks = CHECKS_MS.map((ms) => setTimeout(check, ms));
  }, { signal });
  check();
}
