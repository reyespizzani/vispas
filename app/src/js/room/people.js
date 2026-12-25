// Lista de jugadores del HUD: quién habla, quién tiene micro y volumen de cada uno.
import { $, el, icon } from "../dom.js";
import { MAX_VOLUME } from "../media.js";

const percent = (volume) => `${Math.round(volume * 100)}%`;

export class PeoplePanel {
  #rows = new Map(); // user_id -> <li>
  #button = $("#hud-people");
  #panel = $("#people");
  #list = $("#people-list");

  constructor({ media, selfId, signal }) {
    this.media = media;
    this.selfId = selfId;
    this.#toggle(false);
    this.#button.addEventListener("click", () => {
      this.#toggle(this.#panel.hidden);
      this.#button.blur();
    }, { signal });
  }

  #toggle(open) {
    this.#panel.hidden = !open;
    this.#button.setAttribute("aria-expanded", String(open));
  }

  /** Añade y quita filas sin rehacer las demás: no interrumpe un volumen a medio ajustar. */
  setPlayers(players) {
    const ids = new Set(players.map((player) => player.id));
    for (const [id, row] of this.#rows) {
      if (ids.has(id)) continue;
      row.remove();
      this.#rows.delete(id);
    }
    for (const player of players) {
      if (this.#rows.has(player.id)) continue;
      const row = this.#createRow(player);
      this.#rows.set(player.id, row);
      if (player.id === this.selfId) this.#list.prepend(row);
      else this.#list.append(row);
    }
    this.refresh();
  }

  setSpeakers(speakers) {
    for (const [id, row] of this.#rows) row.classList.toggle("speaking", speakers.has(id));
  }

  setAway(id, isAway) {
    this.#rows.get(id)?.classList.toggle("away", isAway);
  }

  /** Actualiza micrófonos y disponibilidad según el estado de la voz. */
  refresh() {
    const ready = this.media.status === "ready";
    for (const [id, row] of this.#rows) {
      const on = id === this.selfId ? !this.media.micMuted && !this.media.micPending : this.media.isMicOn(id);
      row.classList.toggle("muted", ready && !on);
      const slider = $("input", row);
      if (slider) slider.disabled = !ready;
    }
  }

  #createRow({ id, username, isAfk }) {
    const isSelf = id === this.selfId;
    const row = el(
      "li",
      {},
      el("span", { className: "person" },
        el("span", { className: "person-name" }, username),
        isSelf ? el("small", {}, "tú") : null,
        el("small", { className: "person-away" }, "AFK"),
        icon("mic-off")),
    );
    row.classList.toggle("away", isAfk);
    if (isSelf) return row;

    const volume = this.media.volumeOf(id);
    const output = el("output", {}, percent(volume));
    const slider = el("input", {
      type: "range", min: 0, max: MAX_VOLUME * 100, step: 5, value: volume * 100,
    });
    slider.setAttribute("aria-label", `Volumen de ${username}`);
    slider.addEventListener("input", () => {
      this.media.setVolume(id, slider.value / 100);
      output.textContent = percent(slider.value / 100);
    });
    // Al soltar el ratón, las flechas vuelven a mover al personaje.
    slider.addEventListener("pointerup", () => slider.blur());
    row.append(el("label", { className: "volume" }, slider, output));
    return row;
  }

  destroy() {
    this.#list.replaceChildren();
    this.#toggle(false);
  }
}
