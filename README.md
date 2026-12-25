# Vispas

Hub social de escritorio para Windows y macOS: salas con un sillón en el centro, personajes personalizables, golpes con física ligera, chat con burbujas, voz grupal y una cabeza que se convierte en pantalla compartida.

- `server/`: servidor autoritativo en Rust (axum + WebSockets).
- `app/`: cliente de escritorio con Tauri v2, ES modules sin bundler y Canvas 2D.

## Instalar Vispas

Los instaladores están en la página **Releases** del repositorio. No hace falta nada más.

| Sistema | Archivo |
| --- | --- |
| Windows 10 y 11 (x64) | `Vispas_…_x64-setup.exe` |
| macOS 12 o posterior (Apple Silicon e Intel) | `Vispas_…_universal.dmg` |

Aún no están firmados con un certificado comercial, así que el sistema avisa la primera vez:

- **Windows:** en SmartScreen, *Más información → Ejecutar de todas formas*.
- **macOS 15 o posterior:** intenta abrirla una vez y ve a *Ajustes del Sistema → Privacidad y seguridad → Abrir igualmente*.
- **macOS 12 a 14:** clic derecho sobre la app → *Abrir*.

El resto de este documento es para desarrollar y publicar Vispas.

## Requisitos

- Rust estable y Node 22 o superior.
- macOS: `xcode-select --install`.
- Windows: Microsoft C++ Build Tools y WebView2 (ya incluido en Windows 11).

## Activar la voz y la pantalla (LiveKit)

El juego funciona sin esto, pero sin voz y con una imagen de prueba en lugar de la pantalla.

1. Crea un proyecto en [LiveKit Cloud](https://cloud.livekit.io) y una clave en **Settings → API keys**.
2. Copia la plantilla, si aún no tienes `server/.env`:

```bash
cp server/.env.example server/.env
```

3. Rellena `server/.env`. `SESSION_SECRET` se genera con `openssl rand -hex 32`:

```ini
SESSION_SECRET=...
LIVEKIT_URL=wss://tu-proyecto.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
```

4. Reinicia el servidor. Al arrancar debe decir `Voz y pantalla: LiveKit en wss://…`.

`server/.env` está en `.gitignore`. La clave y el secreto no salen del servidor: la app solo recibe la URL y un token de 10 minutos válido para un hub y un jugador.

## Ponerlo en marcha

**1. Servidor** (en `http://127.0.0.1:3001`):

```bash
cd server && cargo run
```

**2. Primer jugador**, en otra terminal:

```bash
cd app && npm install && npm run dev
```

**3. Segundo jugador**, en una tercera terminal, cuando ya se vea la primera ventana:

```bash
cd app && npm run dev:2
```

`dev:2` abre la app con `--profile=2`. Cada perfil guarda su propia sesión y personaje, así que puedes tener dos cuentas en la misma máquina.

La primera compilación de cada parte tarda más; las siguientes, unos segundos.

### Qué probar

1. Crea una cuenta distinta en cada ventana y cambia el personaje.
2. En la primera, **Crear hub** → `dedog`. En la segunda, búscalo y entra: el contador pasa a `2/10`.
3. Acércate al sillón y pulsa `E` para sentarte.
4. Con el otro personaje, ponte delante y golpea: sale volando del sillón.
5. Pulsa **Compartir pantalla**: la cabeza pasa a ser una pantalla con `LIVE`, no te mueves y los golpes no te afectan.
6. Acércate con el otro y pulsa `E` para ver la pantalla.
7. Pulsa `Enter` y escribe. El mensaje queda en el panel y sale en una burbuja sobre tu cabeza; mientras escribes, las teclas no mueven al personaje.
8. Deja una ventana quieta 5 minutos: ese personaje se duerme y todos lo ven `AFK`. Despierta con el ratón, una tecla o la voz. Para no esperar, baja `AFK_TIMEOUT_MS` en `app/src/js/config.js`.

### Probar voz y pantalla con dos ventanas

Usa **auriculares**: con dos ventanas en la misma máquina, el micrófono recoge lo que suena en los altavoces.

1. Entra con las dos cuentas en el mismo hub y acepta el permiso de micrófono. El micro queda activo al entrar.
2. Habla: bajo los pies del personaje laten unos segmentos verdes (junto a la cabeza si está sentado). Como las dos ventanas usan el mismo micrófono, se iluminan ambas; silencia una para distinguirlas.
3. El botón de micrófono te silencia. El de auriculares deja de reproducir a los demás y también te silencia.
4. Pulsa el nombre del hub (arriba a la izquierda) para ver la lista de jugadores y ajustar el volumen de cada uno, de 0 % a 150 %.
5. Marca **Incluir audio** si quieres que se oiga, pulsa **Compartir pantalla** y elige qué compartir en el selector del sistema. Si cancelas, no pasa nada. Si el sistema no entrega el audio, se comparte solo la imagen y la app lo avisa.
6. Con el otro personaje, acércate y pulsa `E`. El vídeo solo se descarga mientras lo miras: se corta al cerrar el visor, si un golpe te aleja o si la otra persona deja de compartir.
7. En la barra del visor tienes el volumen de la pantalla (aparte del de la voz), la ventana compacta para seguir en la sala, el modo cine y la pantalla completa.
8. Detén la captura desde el control del sistema: la cabeza vuelve a la normalidad para todos.

**Si no se oye tu micrófono en macOS**, revisa Ajustes del Sistema → Privacidad y seguridad → Micrófono. Con `npm run dev`, el permiso puede aparecer a nombre de la terminal en vez de Vispas.

**Para probar sin LiveKit**, deja vacías las variables al arrancar. La app muestra «Voz/pantalla desactivada en este servidor» y todo lo demás sigue funcionando:

```bash
cd server && LIVEKIT_URL= LIVEKIT_API_KEY= LIVEKIT_API_SECRET= cargo run
```

| Tecla | Acción |
| --- | --- |
| `WASD` / flechas | Moverse |
| `Espacio` / clic izquierdo | Golpear (con el ratón, hacia el cursor) |
| `E` | Acción más cercana: sentarse, levantarse o ver pantalla |
| `F` | Segunda acción, cuando hay dos a la vez |
| `Enter` | Abrir el chat y, dentro de él, enviar |
| `Esc` | Cerrar el chat. En el visor, salir de la pantalla completa o del modo cine y, después, cerrarlo |

## Configuración

Variables del servidor. Se leen del entorno y, si no están, de `server/.env`:

| Variable | Qué | Por defecto |
| --- | --- | --- |
| `SESSION_SECRET` | Firma las sesiones (32 caracteres o más) | Uno temporal: las sesiones se cierran al reiniciar |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Proyecto de LiveKit | Sin voz ni pantalla real |
| `DB_PATH` | Archivo de SQLite; se crea solo | `./data/vispas.db` |
| `ALLOWED_ORIGINS` | Orígenes CORS, separados por comas | La app y cualquier puerto de esta máquina |
| `HOST` | Dirección en la que escucha | `127.0.0.1` (`0.0.0.0` en Docker) |
| `PORT` | Puerto | `3001` |
| `HUB_TTL_SECS` | Segundos que dura un hub vacío | `300` |

La app usa el servidor que diga la última línea de `app/src/js/config.js`. En ese archivo está también `AFK_TIMEOUT_MS`, el tiempo sin actividad hasta el `AFK`. Van dentro del instalador: si los cambias, vuelve a compilar.

## Arte

Todo se dibuja con polígonos planos en Canvas 2D, sin imágenes ni contornos. Los módulos están en `app/src/js/draw/`:

| Qué | Dónde |
| --- | --- |
| Colores | `palette.js` y los tokens de `app/src/styles.css`, con los mismos valores |
| Luz, sombras y orden de las facetas | `facets.js` |
| Personaje | `character.js`, con `body.js`, `hair.js`, `outfit.js` y la cabeza-pantalla en `screen.js` |
| Sala, sillón y estudio del creador | `scenery.js` |
| Burbujas del chat | `bubble.js`; el sitio de nombres, avisos y burbujas lo reparte `app/src/js/room/labels.js` |
| Grano de papel y viñeta | `atmosphere.js` |

Los efectos de sonido también se generan en la app, con Web Audio (`app/src/js/sfx.js`): no hay archivos de audio.

El corte de la prenda no tiene campo propio en el protocolo: va en los dos bits más bajos del azul de `outfit_color`, donde el cambio de color no se nota.

El icono sale de `app/src-tauri/icons/icon.svg`. macOS usa `icon-macos.svg`, el mismo dibujo en la placa y con los márgenes de Apple. Si cambias uno, cambia el otro y regenera los formatos:

```bash
cd app && npx tauri icon src-tauri/icons/icon.svg -o /tmp/vispas-icons && cp /tmp/vispas-icons/*.png /tmp/vispas-icons/icon.ico src-tauri/icons/
```

```bash
cd app && npx tauri icon src-tauri/icons/icon-macos.svg -o /tmp/vispas-icons && cp /tmp/vispas-icons/icon.icns src-tauri/icons/
```

## Pruebas

```bash
cd server && cargo test
```

```bash
cd server && cargo build && node tests/smoke.mjs
```

La segunda arranca dos servidores propios (puertos 3101 y 3102, este sin LiveKit) y comprueba por red cuentas, hubs, rechazos, golpes, chat, AFK, tokens de LiveKit, aforo y limpieza, además de que las cuentas y sesiones sobreviven a un reinicio. Usa una base de datos temporal y credenciales ficticias: no toca tus datos ni se conecta a LiveKit Cloud.

## Publicar

Son tres pasos: subir el servidor, apuntar la app a él y crear un release.

### 1. Desplegar el servidor

Prepara los secretos de producción. Usa un `SESSION_SECRET` distinto del de tu máquina:

```bash
cp server/.env.example server/.env.production
```

`server/.env.production` también está en `.gitignore`.

#### Opción A: Fly.io

Instala [`flyctl`](https://fly.io/docs/flyctl/install/) y entra con `fly auth login`. Fly pide una tarjeta: la máquina queda siempre encendida y tiene coste.

La primera vez:

1. En `server/fly.toml`, cambia `app` por un nombre propio (es único en todo Fly.io) y, si quieres, la región.
2. Crea la app con ese mismo nombre:

```bash
fly apps create TU-APP
```

3. Sube los secretos (`SESSION_SECRET` y los tres `LIVEKIT_*`):

```bash
cd server && fly secrets import < .env.production
```

4. Despliega. Fly compila el `Dockerfile` y crea el volumen de 1 GB para SQLite:

```bash
cd server && fly deploy --ha=false
```

`--ha=false` es importante: los hubs viven en la memoria de una sola máquina, y con dos los jugadores no se encontrarían.

5. Comprueba que responde `OK`:

```bash
curl https://TU-APP.fly.dev/health
```

A partir de ahí, cada actualización es solo el paso 4. Desplegar reinicia el servidor: las cuentas y sesiones siguen, pero se cierran los hubs abiertos.

#### Opción B: Railway

1. **New Project → Deploy from GitHub repo**, y en **Settings → Root Directory** pon `/server`. Railway detecta el `Dockerfile`.
2. Añade un volumen al servicio con **Mount Path** `/data`. Sin él, las cuentas se borran en cada despliegue.
3. En **Variables**, añade `SESSION_SECRET`, `LIVEKIT_URL`, `LIVEKIT_API_KEY` y `LIVEKIT_API_SECRET`. `PORT` lo pone Railway.
4. En **Settings → Networking**, pulsa **Generate Domain**. Deja una sola réplica.
5. Comprueba que `https://tu-dominio/health` responde `OK`.

### 2. Apuntar la app al servidor

En `app/src/js/config.js`, escribe la dirección una vez en `PRODUCTION`, sin barra final. Después, para cambiar entre local y nube solo tocas la última línea:

```js
export const SERVER_URL = PRODUCTION;
```

Para usar `npm run dev` contra la nube, añade `http://127.0.0.1:1430` a `ALLOWED_ORIGINS` en ese servidor. En Fly va en `server/fly.toml`:

```toml
[env]
  ALLOWED_ORIGINS = "tauri://localhost,http://tauri.localhost,http://127.0.0.1:1430"
```

### 3. Crear un release

El código tiene que estar en un repositorio de GitHub.

1. Sube la versión en `app/src-tauri/tauri.conf.json`, `app/src-tauri/Cargo.toml` y `app/package.json`.
2. Haz commit y push.
3. Crea el tag con esa misma versión y súbelo. Para la `0.3.0`, por ejemplo:

```bash
git tag v0.3.0
```

```bash
git push origin v0.3.0
```

`.github/workflows/release.yml` prueba el servidor y su imagen de Docker, compila el `.dmg`, el `.exe` y el `.msi`, y los publica juntos en Releases. Se detiene si el tag no coincide con la versión o si `config.js` no apunta a una dirección `https://`.

Para probar los instaladores sin publicar: **Actions → Release → Run workflow**. Quedan como artefactos de la ejecución.

Para compilar solo en tu máquina:

```bash
cd app && npm run build
```

## Protocolo

HTTP, con errores `{ code, message }`:

| Ruta | Notas |
| --- | --- |
| `POST /api/register`, `POST /api/login` | `{ username, password }` → `{ user_id, username, token }` |
| `GET /api/me` | Comprueba un token guardado. Requiere `Authorization: Bearer <token>` |
| `GET /api/hubs?q=` | Solo hubs públicos |
| `POST /api/hubs` | `{ name, password?, is_public }`. Requiere `Authorization: Bearer <token>` |
| `POST /api/livekit/token` | `{ hub }` → `{ url, token, room }`. Requiere sesión y estar dentro del hub por WebSocket. `503 LIVEKIT_NOT_CONFIGURED` si faltan las credenciales |
| `GET /health` | `OK` |

WebSocket: `GET /ws?hub=&token=&password=`. El primer mensaje del cliente debe ser `JOIN` con su `appearance`; el servidor responde `WELCOME` con el estado y las medidas de la sala. Si no puedes entrar, llega `ERROR` con un código (`HUB_FULL`, `HUB_PASSWORD_INVALID`…) y se cierra la conexión.

Los mensajes están definidos en `server/src/protocol.rs`. El campo `epoch` evita que un `MOVE` que ya iba en camino deshaga un golpe o un asiento.

- **Chat:** `CHAT_MESSAGE { text }` llega a todo el hub, también a quien lo envía, con su `user_id`. El límite son 240 caracteres y 5 mensajes seguidos, que se recuperan a razón de uno cada 1,5 s. Si te pasas, llega `ERROR` con `CHAT_TOO_LONG` o `CHAT_TOO_FAST` y la conexión sigue. El servidor quita los caracteres invisibles, pero no escapa HTML: el cliente debe pintarlo siempre como texto.
- **AFK:** cada cliente avisa de su estado con `AFK_STATE { is_afk }` y el servidor lo reenvía con su `user_id`. Quien entra después lo recibe en el campo `is_afk` de cada jugador.

## Estado actual

- **Las cuentas viven en SQLite** (`server/src/users.rs`). Las sesiones son tokens firmados que duran 90 días (`server/src/session.rs`); cambiar `SESSION_SECRET` las cierra todas.
- **Los hubs viven en memoria:** se pierden al reiniciar y obligan a usar una sola máquina.
- **No hay límite de intentos** de registro o inicio de sesión, ni forma de recuperar una contraseña.
- **CORS solo frena a los navegadores.** Lo que protege las cuentas es el token de sesión.
- **La voz y la pantalla** viven en `app/src/js/media.js`, el único módulo que conoce LiveKit. El SDK (`livekit-client` 2.26.3, Apache-2.0) está copiado en `app/src/vendor/` porque la app no usa bundler.
- **Solo quien comparte ve su pantalla en la cabeza del personaje.** Los demás ven una animación hasta que abren el visor, para no descargar vídeo que nadie mira.
- **El audio de la pantalla depende del sistema.** En Windows lo ofrece el propio selector. En macOS, WebKit solo entrega la imagen, así que ahí se comparte sin sonido.
- **El chat no se guarda:** cada persona ve los mensajes desde que entró.
