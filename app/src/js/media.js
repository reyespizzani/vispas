// Voz y pantalla compartida con LiveKit. Es el único módulo que conoce su API.
//
// Una `MediaSession` por visita a un hub. Las credenciales las firma el servidor:
// aquí solo llega un token temporal para esta sala y este jugador.
import { api } from "./api.js";
import { animate, el, fitCanvas } from "./dom.js";
import { drawScreenContent } from "./draw/screen.js";

const SCREEN = { width: 1280, height: 720, frameRate: 30 };
export const MAX_VOLUME = 1.5;

// Preferencias que se conservan al cambiar de hub mientras la app siga abierta.
const preferences = { micMuted: false, deafened: false, volumes: new Map() };

export class MediaSession {
  /**
   * - `connecting`: pidiendo token o conectando.
   * - `ready`: voz y pantalla reales.
   * - `off`: el servidor no tiene LiveKit; compartir pantalla usa la imagen de prueba.
   * - `failed`: tiene LiveKit, pero no se pudo conectar (se puede reintentar).
   */
  status = "connecting";

  #hub;
  #token;
  #events;
  #lk = null; // Módulo livekit-client, cargado solo si hace falta.
  #room = null;
  #closed = false;
  #micBlocked = false;
  #micPending = false;
  #micQueue = Promise.resolve();
  #screenTrack = null; // MediaStreamTrack que estoy compartiendo
  #preview = null; // <video> local con lo que comparto
  #watched = null; // { userId, container, track }

  /**
   * @param {object} options
   * @param {string} options.hub
   * @param {string} options.token Token de sesión de Vispas (no el de LiveKit).
   * @param {object} options.events
   *   `onChange()`: cambió el estado, un micrófono o quién está conectado.
   *   `onSpeakers(ids: Set<string>)`: quién está hablando ahora.
   *   `onShareEnded()`: mi pantalla dejó de compartirse sin que lo pidiera la app.
   *   `onNotice(texto)`: aviso para mostrar.
   */
  constructor({ hub, token, events }) {
    this.#hub = hub;
    this.#token = token;
    this.#events = events;
  }

  // --- Conexión ------------------------------------------------------------------

  async connect() {
    this.#setStatus("connecting");
    try {
      const access = await api.livekitToken(this.#hub, this.#token);
      this.#lk ??= await import("../vendor/livekit-client.esm.mjs");
      if (this.#closed) return;
      const room = this.#createRoom();
      this.#room = room;
      // Sin suscripción automática: el audio se pide abajo y las pantallas solo al mirarlas.
      await room.connect(access.url, access.token, { autoSubscribe: false });
      if (this.#closed) return void room.disconnect();
      for (const participant of room.remoteParticipants.values()) {
        for (const publication of participant.trackPublications.values()) this.#onPublished(publication);
      }
      this.#setStatus("ready");
      this.#syncWatched();
      await this.#applyMic();
    } catch (error) {
      if (this.#closed) return;
      this.#room = null;
      if (error.code === "LIVEKIT_NOT_CONFIGURED") {
        this.#setStatus("off");
        this.#events.onNotice(error.message);
      } else {
        console.warn("LiveKit:", error);
        this.#setStatus("failed");
        this.#events.onNotice("No se pudo conectar la voz. Pulsa el micrófono para reintentar.");
      }
    }
  }

  leave() {
    this.#closed = true;
    this.#releaseScreen();
    this.#watched = null;
    const room = this.#room;
    this.#room = null;
    room?.disconnect();
    for (const node of document.querySelectorAll("audio[data-voice]")) node.remove();
  }

  #createRoom() {
    const { Room, RoomEvent, ScreenSharePresets } = this.#lk;
    const room = new Room({
      webAudioMix: true, // Permite subir el volumen por encima del 100 %.
      dynacast: true, // No se envía vídeo mientras nadie mira la pantalla.
      publishDefaults: { screenShareEncoding: ScreenSharePresets.h720fps30.encoding },
    });
    const changed = () => this.#events.onChange();
    room
      .on(RoomEvent.TrackPublished, (publication) => this.#onPublished(publication))
      .on(RoomEvent.TrackSubscribed, (track, publication, participant) =>
        this.#onSubscribed(track, publication, participant))
      .on(RoomEvent.TrackUnsubscribed, (track) => this.#onUnsubscribed(track))
      .on(RoomEvent.ActiveSpeakersChanged, (speakers) =>
        this.#events.onSpeakers(new Set(speakers.map((speaker) => speaker.identity))))
      .on(RoomEvent.TrackMuted, changed)
      .on(RoomEvent.TrackUnmuted, changed)
      .on(RoomEvent.ParticipantConnected, changed)
      .on(RoomEvent.ParticipantDisconnected, changed)
      .on(RoomEvent.AudioPlaybackStatusChanged, () => {
        // Algunos navegadores exigen un gesto antes de reproducir audio.
        if (room.canPlaybackAudio) return;
        window.addEventListener("pointerdown", () => room.startAudio(), { once: true });
      })
      .on(RoomEvent.Disconnected, () => this.#onDisconnected(room));
    return room;
  }

  /** LiveKit reintenta por su cuenta; esto llega cuando ya se rindió. */
  #onDisconnected(room) {
    if (this.#closed || room !== this.#room || this.status !== "ready") return;
    this.#room = null;
    this.#events.onSpeakers(new Set());
    this.#setStatus("failed");
    this.#events.onNotice("Se perdió la conexión de voz. Pulsa el micrófono para reintentar.");
    if (this.#releaseScreen()) this.#events.onShareEnded();
    this.#syncWatched();
  }

  #setStatus(status) {
    this.status = status;
    this.#events.onChange();
  }

  // --- Pistas remotas ----------------------------------------------------------------

  #onPublished(publication) {
    if (publication.source === this.#lk.Track.Source.Microphone) publication.setSubscribed(true);
    else this.#syncWatched();
    this.#events.onChange();
  }

  #onSubscribed(track, publication, participant) {
    const { Track } = this.#lk;
    if (track.kind === Track.Kind.Audio) {
      const audio = track.attach();
      audio.dataset.voice = participant.identity;
      document.body.append(audio);
      this.#applyVolume(participant.identity);
    } else if (publication.source === Track.Source.ScreenShare) {
      // Pudo cerrarse el visor mientras llegaba la suscripción.
      if (this.#watched?.userId === participant.identity) this.#syncWatched();
      else publication.setSubscribed(false);
    }
  }

  #onUnsubscribed(track) {
    for (const node of track.detach()) node.remove();
    if (this.#watched?.track === track) {
      this.#watched.track = null;
      this.#syncWatched();
    }
  }

  // --- Voz -----------------------------------------------------------------------------

  get deafened() {
    return preferences.deafened;
  }

  /** Lo que de verdad ocurre: silenciado por ti, por ensordecer o por falta de permiso. */
  get micMuted() {
    return preferences.micMuted || preferences.deafened || this.#micBlocked;
  }

  /** El sistema está preguntando si Vispas puede usar el micrófono. */
  get micPending() {
    return this.#micPending;
  }

  toggleMic() {
    if (this.status === "failed") return this.connect();
    if (this.micMuted) {
      preferences.micMuted = false;
      if (preferences.deafened) this.#setDeafened(false); // Hablar sin oír no tiene sentido.
    } else {
      preferences.micMuted = true;
    }
    return this.#applyMic();
  }

  /** Ensordecer también silencia el micrófono; al volver, queda como estaba. */
  toggleDeafen() {
    this.#setDeafened(!preferences.deafened);
    return this.#applyMic();
  }

  #setDeafened(deafened) {
    preferences.deafened = deafened;
    for (const userId of this.#room?.remoteParticipants.keys() ?? []) this.#applyVolume(userId);
  }

  /** En cola: pulsaciones rápidas terminan siempre en el último estado pedido. */
  #applyMic() {
    this.#micQueue = this.#micQueue.then(async () => {
      const room = this.#room;
      if (!room || this.status !== "ready") return;
      const enabled = !preferences.micMuted && !preferences.deafened;
      const { Microphone } = this.#lk.Track.Source;
      this.#micPending = enabled && !room.localParticipant.getTrackPublication(Microphone);
      if (this.#micPending) this.#events.onChange();
      try {
        await room.localParticipant.setMicrophoneEnabled(enabled);
        if (enabled) this.#micBlocked = false;
      } catch (error) {
        if (this.#closed) return;
        console.warn("Micrófono:", error);
        this.#micBlocked = true;
        this.#events.onNotice("No hay acceso al micrófono: puedes escuchar, pero no hablar.");
      }
      this.#micPending = false;
      if (!this.#closed) this.#events.onChange();
    });
    this.#events.onChange();
    return this.#micQueue;
  }

  volumeOf(userId) {
    return preferences.volumes.get(userId) ?? 1;
  }

  setVolume(userId, volume) {
    preferences.volumes.set(userId, Math.min(MAX_VOLUME, Math.max(0, volume)));
    this.#applyVolume(userId);
  }

  #applyVolume(userId) {
    const volume = preferences.deafened ? 0 : this.volumeOf(userId);
    this.#room?.remoteParticipants.get(userId)?.setVolume(volume);
  }

  /** ¿Se puede oír a este jugador? `false` si no está en la voz o tiene el micro apagado. */
  isMicOn(userId) {
    return this.#room?.remoteParticipants.get(userId)?.isMicrophoneEnabled ?? false;
  }

  // --- Compartir mi pantalla --------------------------------------------------------------

  /**
   * Abre el selector del sistema y publica lo elegido. Devuelve `false` si se cancela.
   * Hay que llamarla directamente desde el clic: el navegador exige un gesto.
   */
  async startShare() {
    if (this.status === "off") return true; // Modo de prueba, sin captura.
    if (this.status !== "ready") {
      throw new Error("La voz y la pantalla todavía no están conectadas.");
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: SCREEN, audio: false });
    } catch (error) {
      if (error.name === "NotAllowedError" || error.name === "AbortError") return false;
      throw new Error("No se pudo capturar la pantalla.", { cause: error });
    }

    const [track] = stream.getVideoTracks();
    const room = this.#room;
    if (this.#closed || !room) {
      track.stop();
      return false;
    }
    this.#screenTrack = track;
    // Botón "Dejar de compartir" del sistema, o se cerró la ventana compartida.
    track.addEventListener("ended", () => {
      if (this.#screenTrack === track && this.#releaseScreen()) this.#events.onShareEnded();
    });
    try {
      const { Track } = this.#lk;
      await room.localParticipant.publishTrack(track, { source: Track.Source.ScreenShare });
    } catch (error) {
      this.#releaseScreen();
      throw new Error("No se pudo publicar la pantalla.", { cause: error });
    }
    if (this.#screenTrack !== track) return false; // Se detuvo mientras se publicaba.

    this.#preview = el("video", { srcObject: stream, muted: true, playsInline: true });
    this.#preview.play().catch(() => {});
    return true;
  }

  stopShare() {
    this.#releaseScreen();
  }

  /** Vídeo de lo que comparto, para dibujarlo en mi cabeza; `null` si aún no hay imagen. */
  get localScreen() {
    return this.#preview?.readyState >= 2 ? this.#preview : null;
  }

  #releaseScreen() {
    const track = this.#screenTrack;
    if (!track) return false;
    this.#screenTrack = null;
    if (this.#preview) this.#preview.srcObject = null;
    this.#preview = null;
    this.#room?.localParticipant.unpublishTrack(track).catch(() => {});
    track.stop();
    return true;
  }

  // --- Ver la pantalla de otro ---------------------------------------------------------------

  /**
   * Se suscribe a la pantalla de `userId` y la monta en `container`.
   * Devuelve una función que cancela la suscripción y la desmonta.
   */
  watch(userId, container) {
    if (this.status === "off") return attachPlaceholder(container);
    const watched = { userId, container, track: null };
    this.#watched = watched;
    this.#syncWatched();
    return () => {
      if (this.#watched === watched) this.#watched = null;
      watched.track?.detach();
      this.#screenOf(userId)?.setSubscribed(false);
      container.replaceChildren();
    };
  }

  #screenOf(userId) {
    const participant = this.#room?.remoteParticipants.get(userId);
    return participant?.getTrackPublication(this.#lk.Track.Source.ScreenShare);
  }

  /** Lleva el visor al estado actual: pide la pista, la monta o muestra la espera. */
  #syncWatched() {
    const watched = this.#watched;
    if (!watched) return;
    const publication = this.#screenOf(watched.userId);
    if (publication && !publication.isSubscribed) publication.setSubscribed(true);
    const track = publication?.track;
    if (track && track === watched.track) return;
    watched.track = track ?? null;
    watched.container.replaceChildren(
      track ? track.attach() : el("p", { className: "viewer-wait" }, "Esperando la imagen…"),
    );
  }
}

function attachPlaceholder(container) {
  const canvas = el("canvas");
  container.replaceChildren(canvas);
  const stop = animate(canvas, (time) => {
    const { ctx, width, height } = fitCanvas(canvas);
    drawScreenContent(ctx, width, height, time);
  });
  return () => {
    stop();
    container.replaceChildren();
  };
}
