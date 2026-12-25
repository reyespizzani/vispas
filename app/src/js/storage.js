// localStorage con prefijo por perfil: dos instancias en la misma máquina comparten
// almacenamiento, y sin esto también compartirían sesión.
// El perfil llega de Tauri (`--profile=2`) o, en un navegador, de `?profile=2`.
const profile =
  window.__VISPAS_PROFILE__ ?? new URLSearchParams(location.search).get("profile") ?? "1";

const key = (name) => `vispas:${profile}:${name}`;

export function load(name) {
  try {
    return JSON.parse(localStorage.getItem(key(name)));
  } catch {
    return null;
  }
}

export function save(name, value) {
  localStorage.setItem(key(name), JSON.stringify(value));
}

export function remove(name) {
  localStorage.removeItem(key(name));
}
