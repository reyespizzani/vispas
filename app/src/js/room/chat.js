// Panel de chat: lo dicho desde que entraste al hub, el campo para escribir y los mensajes
// sin leer. Todo el texto se inserta como texto, nunca como HTML.
import { $, el, toast } from "../dom.js";

const MAX_MESSAGES = 200;
/** Desde cuántos caracteres libres se avisa de lo que queda. */
const COUNTDOWN_FROM = 40;
const HINT = "Enter envía y Esc cierra";
/** Separación entre el panel y la sala. */
const GAP = 4;

const clock = new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export class ChatPanel {
  #panel = $("#chat");
  #button = $("#hud-chat");
  #badge = $("#chat-unread");
  #log = $("#chat-log");
  #empty = $("#chat-empty");
  #input = $("#chat-input");
  #note = $("#chat-note");
  #unread = 0;
  #last = null; // { userId, time } del último mensaje, para agrupar los seguidos
  #sent = []; // Enviados que el servidor aún no ha publicado ni rechazado

  /** `onSend(texto)` envía; `onFocus()` avisa de que el teclado pasa a ser del chat. */
  constructor({ onSend, onFocus, signal }) {
    this.#button.addEventListener("click", () => {
      this.#button.blur();
      if (this.isOpen) this.close();
      else this.write();
    }, { signal });
    $("#chat-close").addEventListener("click", () => this.close(), { signal });
    $("#chat-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const text = this.#input.value.trim();
      if (!text) return this.#input.blur(); // Enter sin texto: de vuelta a la sala.
      this.#sent.push(text);
      this.#input.value = "";
      this.#countdown();
      onSend(text);
    }, { signal });
    this.#input.addEventListener("focus", onFocus, { signal });
    this.#input.addEventListener("input", () => this.#countdown(), { signal });
    this.#input.addEventListener("keydown", (event) => {
      if (event.code !== "Escape" || event.isComposing) return;
      event.stopPropagation(); // Este Esc es del chat: ni del visor…
      event.preventDefault(); // …ni de la ventana, que con él saldría de pantalla completa.
      this.close();
    }, { signal });
    this.#countdown();
    this.#toggle(false);
  }

  get isOpen() {
    return !this.#panel.hidden;
  }

  /** ¿El teclado es ahora del chat? */
  get isWriting() {
    return document.activeElement === this.#input;
  }

  /** Píxeles que ocupa a la derecha de la sala. */
  get inset() {
    return this.isOpen ? this.#panel.offsetParent.clientWidth - this.#panel.offsetLeft + GAP : 0;
  }

  /** Abre el panel, si hace falta, y deja el cursor listo para escribir. */
  write() {
    this.#toggle(true);
    this.#input.focus();
  }

  /** Devuelve el teclado a la sala sin cerrar el panel. */
  rest() {
    this.#input.blur();
  }

  close() {
    this.#input.blur();
    this.#toggle(false);
  }

  #toggle(open) {
    this.#panel.hidden = !open;
    this.#button.setAttribute("aria-expanded", String(open));
    if (open) this.#log.scrollTop = this.#log.scrollHeight;
    this.#setUnread(0);
  }

  #setUnread(count) {
    this.#unread = count;
    this.#badge.hidden = count === 0;
    this.#badge.textContent = count > 9 ? "9+" : count;
    const label = count ? `Chat: ${count} sin leer (Enter)` : "Chat (Enter)";
    this.#button.title = label;
    this.#button.setAttribute("aria-label", label);
  }

  /** Mensaje publicado en el hub, también los tuyos. `color` identifica a quien habla. */
  add({ userId, name, color, isSelf, text }) {
    if (isSelf) this.#sent.shift();
    const now = new Date();
    const time = clock.format(now);
    // Solo sigue el hilo si ya estabas al final: no interrumpe a quien relee lo anterior.
    const { scrollHeight, scrollTop, clientHeight } = this.#log;
    const following = isSelf || scrollHeight - scrollTop - clientHeight < 32;

    const row = el("li", {},
      el("p", { className: "chat-author" }, el("b", {}, name), el("time", { dateTime: now.toISOString() }, time)),
      el("p", { className: "chat-text" }, text));
    row.style.setProperty("--accent", color);
    row.classList.toggle("follow-up", this.#last?.userId === userId && this.#last.time === time);
    this.#last = { userId, time };
    this.#log.append(row);
    if (this.#log.children.length > MAX_MESSAGES) this.#log.firstElementChild.remove();
    this.#empty.hidden = true;

    if (following) this.#log.scrollTop = this.#log.scrollHeight;
    if (!this.isOpen && !isSelf) this.#setUnread(this.#unread + 1);
  }

  /**
   * El servidor no admitió algo. Si era un mensaje, lo devuelve al campo con el motivo.
   * `false` si el rechazo no iba con el chat.
   */
  reject(reason) {
    if (!this.#sent.length) return false;
    const text = this.#sent.shift();
    this.#input.value ||= text;
    if (this.isOpen) this.#say(reason, true);
    else toast(reason);
    return true;
  }

  #countdown() {
    const left = this.#input.maxLength - this.#input.value.length;
    this.#say(left <= COUNTDOWN_FROM ? `Quedan ${left}` : HINT);
  }

  #say(text, failed = false) {
    this.#note.textContent = text;
    this.#note.classList.toggle("failed", failed);
  }

  destroy() {
    this.#log.replaceChildren();
    this.#empty.hidden = false;
    this.#input.value = "";
    this.close();
  }
}
