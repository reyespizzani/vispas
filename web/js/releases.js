// Enlaces directos al último release. El HTML ya lleva a la página de releases: si GitHub no
// responde, está al límite de consultas o falta un archivo, esos enlaces se quedan como están.
const API = "https://api.github.com/repos/reyespizzani/vispas/releases/latest";
const FILES = "https://github.com/reyespizzani/vispas/releases/download/";
const KINDS = ["dmg", "exe", "msi"];
const CACHE = "vispas-release";
const FRESH_MS = 10 * 60 * 1000; // Sin cuenta, GitHub admite 60 consultas por hora.
const TIMEOUT_MS = 6000;

/** De la respuesta de GitHub a `{ version, files: { dmg: { url, size } } }`. */
function parse({ tag_name, assets }) {
  const [, version] = /^v?(\d+(?:\.\d+)+)/.exec(tag_name);
  const files = {};
  for (const kind of KINDS) {
    const asset = assets.find(({ name, browser_download_url: url }) => name.endsWith(`.${kind}`) && url.startsWith(FILES));
    if (asset) files[kind] = { url: asset.browser_download_url, size: asset.size };
  }
  return { version, files };
}

async function latestRelease() {
  try {
    const { at, release } = JSON.parse(sessionStorage.getItem(CACHE));
    if (Date.now() - at < FRESH_MS) return release;
  } catch {
    // Primera visita, o el navegador no deja guardar nada.
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(API, { headers: { Accept: "application/vnd.github+json" }, signal: abort.signal });
    if (!response.ok) throw new Error(`GitHub respondió ${response.status}`);
    const release = parse(await response.json());
    try {
      sessionStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), release }));
    } catch {
      // Sin caché se consulta otra vez en la próxima visita.
    }
    return release;
  } finally {
    clearTimeout(timer);
  }
}

const root = document.documentElement;
const { os } = root.dataset;
const each = (selector, change) => document.querySelectorAll(selector).forEach(change);
const megabytes = (size) => `${(size / 1e6).toLocaleString("es", { maximumFractionDigits: 1 })} MB`;

// Desde un móvil o desde Linux no hay instalador propio que ofrecer: el botón lleva a elegir.
if (os === "other") each("[data-download]", (link) => (link.href = "#download"));

latestRelease().then(({ version, files }) => {
  const own = files[{ macos: "dmg", windows: "exe" }[os]];
  if (own) each("[data-download]", (link) => (link.href = own.url));
  each("[data-asset]", (link) => {
    const file = files[link.dataset.asset];
    if (file) link.href = file.url;
  });
  each("[data-size]", (node) => {
    const file = files[node.dataset.size];
    node.textContent = file ? megabytes(file.size) : "";
  });
  each("[data-version]", (node) => (node.textContent = `Versión ${version}`));
  each("[data-own-size]", (node) => (node.textContent = own ? ` · ${megabytes(own.size)}` : ""));
  root.dataset.release = "known";
}).catch(() => {
  delete root.dataset.release;
});
