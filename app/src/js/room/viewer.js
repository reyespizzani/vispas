// Visor de la pantalla de otro jugador, en tres tamaños: normal, cine (de borde a borde y, si
// se pide, a pantalla completa) y compacto, que deja ver la sala y moverse por ella.
import { $, el } from "../dom.js";
import { onFullscreenExit, setFullscreen } from "../fullscreen.js";

/** En cine, la barra se retira tras este tiempo sin mover el ratón. */
const IDLE_MS = 2500;
const clamp = (value) => Math.min(1, Math.max(0, value));

// Se conservan mientras la app siga abierta.
let preferredMode = "normal";
const corner = { x: 1, y: 0 }; // Sitio de la ventana compacta, de 0 a 1 en cada eje

export class Viewer {
  #media;
  #root = $("#viewer");
  #volume = $("#viewer-volume");
  #watching = null; // { userId, detach }
  #mode = "normal";
  #beforeFullscreen = null; // Modo al que se vuelve; null si no está a pantalla completa
  #restoreVolume = 1; // Volumen al que se vuelve tras silenciar
  #idle;

  constructor({ media, signal }) {
    this.#media = media;
    const button = (id, action) =>
      $(id).addEventListener("click", (event) => {
        event.currentTarget.blur(); // Que Espacio y Enter sigan siendo de la sala.
        action();
      }, { signal });
    button("#viewer-close", () => this.close());
    button("#viewer-compact", () => {
      if (this.#beforeFullscreen) this.#endFullscreen();
      this.#setMode(this.#mode === "compact" ? "normal" : "compact");
    });
    button("#viewer-cine", () => (this.#mode === "cine" ? this.back() : this.#setMode("cine")));
    button("#viewer-full", () => this.#toggleFullscreen());
    button("#viewer-mute", () => this.#toggleMute());
    $("#viewer-stage").addEventListener("dblclick", () => this.#toggleFullscreen(), { signal });
    this.#volume.addEventListener("input", () => this.#setVolume(this.#volume.value / 100), { signal });
    this.#volume.addEventListener("pointerup", () => this.#volume.blur(), { signal });
    $("#viewer-bar").addEventListener("pointerdown", (event) => this.#drag(event), { signal });
    for (const type of ["pointermove", "pointerdown"]) {
      window.addEventListener(type, () => this.wake(), { signal });
    }
    onFullscreenExit(() => this.#leftFullscreen(), signal);
  }

  /** Jugador cuya pantalla se mira, o `null`. */
  get userId() {
    return this.#watching?.userId ?? null;
  }

  /** Tapa la sala: mientras tanto, tu personaje se queda quieto. */
  get coversRoom() {
    return this.#watching !== null && this.#mode !== "compact";
  }

  /** De la sala no se ve nada: no hace falta ni dibujarla. */
  get hidesRoom() {
    return this.#watching !== null && this.#mode === "cine";
  }

  open(player) {
    this.close();
    $("#viewer-title").replaceChildren(el("span", {}, "Pantalla de "), player.username);
    $("#viewer-note").hidden = this.#media.status !== "off";
    this.#root.hidden = false;
    this.#setMode(preferredMode);
    this.#watching = { userId: player.id, detach: this.#media.watch(player.id, $("#viewer-stage")) };
    this.refresh();
  }

  close() {
    if (!this.#watching) return;
    this.#watching.detach();
    this.#watching = null;
    this.#root.hidden = true;
    this.#root.classList.remove("idle");
    clearTimeout(this.#idle);
    if (this.#beforeFullscreen) this.#endFullscreen();
  }

  /** Esc: de cine o pantalla completa a la ventana normal; desde ahí, cierra. */
  back() {
    if (this.#beforeFullscreen) this.#toggleFullscreen();
    else if (this.#mode === "cine") this.#setMode("normal");
    else this.close();
  }

  // --- Tamaño ------------------------------------------------------------------------------

  #setMode(mode) {
    this.#mode = preferredMode = mode;
    this.#root.dataset.mode = mode;
    const cine = mode === "cine";
    const compact = mode === "compact";
    this.#label("#viewer-cine", cine, cine ? "Salir del modo cine (Esc)" : "Modo cine");
    this.#label("#viewer-compact", false, compact ? "Volver al tamaño normal" : "Ventana compacta: sigue en la sala");
    $("#viewer-compact use").setAttribute("href", compact ? "#i-expand" : "#i-compact");
    this.#place();
    this.wake();
  }

  #label(id, pressed, label) {
    const node = $(id);
    node.setAttribute("aria-pressed", String(pressed));
    node.title = label;
    node.setAttribute("aria-label", label);
  }

  /** Enseña la barra y, en cine, la vuelve a retirar si no pasa nada más. */
  wake() {
    clearTimeout(this.#idle);
    this.#root.classList.remove("idle");
    if (this.#mode !== "cine" || this.#root.hidden) return;
    this.#idle = setTimeout(() => this.#root.classList.add("idle"), IDLE_MS);
  }

  #toggleFullscreen() {
    if (!this.#beforeFullscreen) {
      this.#beforeFullscreen = this.#mode;
      this.#setMode("cine");
      // Si el sistema no la concede, el modo cine ya ocupa toda la ventana.
      setFullscreen(true).catch((error) => {
        console.warn("Pantalla completa:", error);
        this.#leftFullscreen("cine");
      });
    } else {
      const mode = this.#beforeFullscreen;
      this.#endFullscreen();
      this.#setMode(mode);
    }
    this.#showFullscreen();
  }

  #endFullscreen() {
    preferredMode = this.#beforeFullscreen;
    this.#beforeFullscreen = null;
    setFullscreen(false).catch((error) => console.warn("Pantalla completa:", error));
    this.#showFullscreen();
  }

  /** La pantalla completa terminó sin que lo pidiera el visor. */
  #leftFullscreen(mode = this.#beforeFullscreen) {
    if (!this.#beforeFullscreen) return;
    this.#beforeFullscreen = null;
    this.#setMode(mode);
    this.#showFullscreen();
  }

  #showFullscreen() {
    const on = this.#beforeFullscreen !== null;
    this.#label("#viewer-full", on, on ? "Salir de pantalla completa (Esc)" : "Pantalla completa");
    $("#viewer-full use").setAttribute("href", on ? "#i-fullscreen-exit" : "#i-fullscreen");
  }

  #place() {
    this.#root.style.setProperty("--x", corner.x);
    this.#root.style.setProperty("--y", corner.y);
  }

  /** La ventana compacta se mueve arrastrando su barra, siempre dentro de la sala. */
  #drag(event) {
    if (this.#mode !== "compact" || event.button !== 0 || event.target.closest("button, input")) return;
    const bar = event.currentTarget;
    const pane = $(".viewer-window", this.#root);
    const free = { x: this.#root.clientWidth - pane.offsetWidth, y: this.#root.clientHeight - pane.offsetHeight };
    const start = { ...corner, px: event.clientX, py: event.clientY };
    const drop = new AbortController();
    const { signal } = drop;
    bar.setPointerCapture(event.pointerId);
    bar.addEventListener("pointermove", ({ clientX, clientY }) => {
      if (free.x > 0) corner.x = clamp(start.x + (clientX - start.px) / free.x);
      if (free.y > 0) corner.y = clamp(start.y + (clientY - start.py) / free.y);
      this.#place();
    }, { signal });
    for (const type of ["pointerup", "pointercancel"]) bar.addEventListener(type, () => drop.abort(), { signal });
  }

  // --- Volumen de la pantalla, aparte del de la voz ---------------------------------------------

  #setVolume(volume) {
    if (!this.#watching) return;
    if (volume > 0) this.#restoreVolume = volume;
    this.#media.setStreamVolume(this.userId, volume);
    this.refresh();
  }

  #toggleMute() {
    this.#setVolume(this.#media.streamVolumeOf(this.userId) > 0 ? 0 : this.#restoreVolume);
  }

  /** Pone el control al día: volumen elegido y si esa pantalla trae sonido. */
  refresh() {
    if (!this.#watching) return;
    const sounds = this.#media.hasStreamAudio(this.userId);
    const volume = this.#media.streamVolumeOf(this.userId);
    const percent = Math.round(volume * 100);
    $("#viewer-sound").classList.toggle("silent", !sounds);
    $("#viewer-level").textContent = sounds ? `${percent}%` : "Sin audio";
    this.#volume.value = percent;
    this.#volume.disabled = !sounds;
    const mute = $("#viewer-mute");
    mute.disabled = !sounds;
    $("use", mute).setAttribute("href", sounds && volume > 0 ? "#i-sound" : "#i-sound-off");
    const label = !sounds ? "Esta pantalla se comparte sin audio" : volume > 0 ? "Silenciar la pantalla" : "Volver a oír la pantalla";
    mute.title = label;
    mute.setAttribute("aria-label", label);
  }
}
