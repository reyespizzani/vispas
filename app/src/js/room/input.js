// Teclado y ratón -> intención. No conoce las reglas del juego.

const DIRECTIONS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export class Input {
  #held = new Set();
  #abort = new AbortController();

  /**
   * @param {object} actions `{ canvas, onInteract, onView, onCancel, onPunch }`.
   * `onPunch` recibe la posición del clic, o nada si fue con el teclado.
   */
  constructor({ canvas, onInteract, onView, onCancel, onPunch }) {
    const { signal } = this.#abort;
    const actions = { Space: () => onPunch(), KeyE: onInteract, KeyF: onView, Escape: onCancel };
    window.addEventListener("keydown", (event) => {
      const { code, repeat } = event;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // En un control de volumen, las flechas son suyas.
      if (event.target.type === "range" && code.startsWith("Arrow")) return;
      if (code in DIRECTIONS) this.#held.add(code);
      else if (!(code in actions)) return;
      else if (!repeat) actions[code]();
      event.preventDefault(); // Ni scroll ni "clic" con Espacio en un botón enfocado.
    }, { signal });
    window.addEventListener("keyup", (event) => {
      this.#held.delete(event.code);
      if (event.code === "Space") event.preventDefault();
    }, { signal });
    window.addEventListener("blur", () => this.release(), { signal });
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button === 0) onPunch({ x: event.clientX, y: event.clientY });
    }, { signal });
  }

  /** Dirección pedida, normalizada (la diagonal no va más rápido). */
  direction() {
    let [x, y] = [0, 0];
    for (const code of this.#held) {
      x += DIRECTIONS[code][0];
      y += DIRECTIONS[code][1];
    }
    x = Math.sign(x);
    y = Math.sign(y);
    const length = Math.hypot(x, y) || 1;
    return { x: x / length, y: y / length };
  }

  release() {
    this.#held.clear();
  }

  destroy() {
    this.#abort.abort();
  }
}
