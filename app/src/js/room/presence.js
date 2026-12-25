// Ausencia automática (AFK): sin señales de la persona durante un rato, su personaje se
// duerme; con la primera, despierta.

const SIGNALS = ["keydown", "pointerdown", "pointermove", "wheel"];

export class Presence {
  #abort = new AbortController();
  #timeout;
  #isBusy;
  #onChange;
  #timer;
  #last = performance.now();
  #pointer = "";
  isAway = false;

  /**
   * - `timeout`: milisegundos sin actividad hasta quedar ausente.
   * - `isBusy()`: está haciendo algo que no necesita teclas ni ratón, como hablar.
   * - `onChange(isAway)`
   */
  constructor({ timeout, isBusy, onChange }) {
    this.#timeout = timeout;
    this.#isBusy = isBusy;
    this.#onChange = onChange;
    const { signal } = this.#abort;
    for (const type of SIGNALS) {
      window.addEventListener(type, (event) => {
        if (type !== "pointermove") return this.touch();
        // Si algo se mueve bajo un ratón quieto, el sistema también avisa: eso no cuenta.
        const pointer = `${event.screenX} ${event.screenY}`;
        if (pointer !== this.#pointer) this.touch();
        this.#pointer = pointer;
      }, { signal, capture: true, passive: true });
    }
    this.#wait(timeout);
  }

  /** Señal de vida. */
  touch() {
    this.#last = performance.now();
    if (!this.isAway) return;
    this.isAway = false;
    this.#onChange(false);
    this.#wait(this.#timeout);
  }

  /** Un solo temporizador, que se rearma con lo que falte: no hay que tocarlo en cada tecla. */
  #wait(delay) {
    this.#timer = setTimeout(() => {
      if (this.#isBusy()) this.#last = performance.now();
      const left = this.#last + this.#timeout - performance.now();
      if (left > 0) return this.#wait(left);
      this.isAway = true;
      this.#onChange(true);
    }, delay);
  }

  destroy() {
    clearTimeout(this.#timer);
    this.#abort.abort();
  }
}
