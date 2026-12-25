import { spreadGrain } from "./app/draw/atmosphere.js";
import * as scenes from "./scenes.js";

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

spreadGrain();
const mounted = {};
for (const node of document.querySelectorAll("[data-scene]")) {
  const { scene: name, ...options } = node.dataset;
  const scene = scenes[name]({ still, ...options });
  mounted[name] = { scene, act: scenes.mount(node, scene, { still }) };
}

// --- El sitio libre: se pulsa o, con el ratón sobre la portada, se responde con la E, como en la app ----

const seat = document.querySelector("#seat");
const { scene: lounge, act } = mounted.lounge;

async function takeSeat() {
  if (seat.classList.contains("busy")) return;
  seat.classList.add("busy"); // Mientras camina, la indicación no estorba.
  await act((now) => lounge.toggle(now));
  seat.classList.toggle("taken", lounge.inside);
  seat.querySelector("span").textContent = lounge.inside ? "Levantarse" : "Sentarse";
  seat.classList.remove("busy");
}

seat.addEventListener("click", takeSeat);
document.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() !== "e" || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  if (seat.closest("section").matches(":hover, :focus-within")) takeSeat();
});
seat.hidden = false;
