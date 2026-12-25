// Voz y pantalla compartida con LiveKit. Es el único módulo que conoce su API.
//
// Una `MediaSession` por visita a un hub. Las credenciales las firma el servidor:
// aquí solo llega un token temporal para esta sala y este jugador.
import { api } from "./api.js";
import { animate, el, fitCanvas } from "./dom.js";
import { drawScreenContent } from "./draw/screen.js";
import { load, save } from "./storage.js";

const SCREEN = { width: 1280, height: 720, frameRate: 30 };
/**
 * El sonido de la pantalla, tal cual: sin los filtros pensados para voz y, donde el sistema
 * sabe hacerlo, sin lo que suena en Vispas (si no, los demás se oirían a sí mismos).
 */
const SCREEN_AUDIO = {
  echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, restrictOwnAudio: true,
};
export const MAX_VOLUME = 1.5;

// Preferencias que se conservan al cambiar de hub mientras la app siga abierta.
const preferences = {
  micMuted: false,
  deafened: false,
  volumes: new Map(), // Voz de cada jugador
  streamVolumes: new Map(), // Sonido de la pantalla de cada jugador
  shareAudio: load("share_audio") === true,
};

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
  #screenAudio = null; // …y la de su sonido, si el sistema la dio
  #preview = null; // <video> local con lo que comparto
  #watched = null; // { userId, container, track, audio }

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
    for (const node of document.querySelectorAll("audio[data-owner]")) node.remove();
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
      .on(RoomEvent.TrackUnpublished, changed)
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
    if (publication.source === this.#lk.Track.Source.Microphone) this.#play(track, participant.identity);
    // Pudo cerrarse el visor mientras llegaba la suscripción.
    else if (this.#watched?.userId === participant.identity) this.#syncWatched();
    else publication.setSubscribed(false);
  }

  #onUnsubscribed(track) {
    for (const node of track.detach()) node.remove();
    const watched = this.#watched;
    if (watched?.track !== track && watched?.audio !== track) return;
    watched[watched.track === track ? "track" : "audio"] = null;
    this.#syncWatched();
  }

  /** Reproduce una pista de sonido, voz o pantalla, con el volumen que le toque. */
  #play(track, userId) {
    const audio = track.attach();
    audio.dataset.owner = userId;
    document.body.append(audio);
    this.#applyVolume(userId);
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

  /** Volumen del sonido que comparte con su pantalla, independiente del de su voz. */
  streamVolumeOf(userId) {
    return preferences.streamVolumes.get(userId) ?? 1;
  }

  setStreamVolume(userId, volume) {
    preferences.streamVolumes.set(userId, Math.min(1, Math.max(0, volume)));
    this.#applyVolume(userId);
  }

  /** Voz y pantalla por separado. Ensordecer calla las dos. */
  #applyVolume(userId) {
    const participant = this.#room?.remoteParticipants.get(userId);
    if (!participant) return;
    const { Microphone, ScreenShareAudio } = this.#lk.Track.Source;
    const heard = (volume) => (preferences.deafened ? 0 : volume);
    participant.setVolume(heard(this.volumeOf(userId)), Microphone);
    participant.setVolume(heard(this.streamVolumeOf(userId)), ScreenShareAudio);
  }

  /** ¿Se puede oír a este jugador? `false` si no está en la voz o tiene el micro apagado. */
  isMicOn(userId) {
    return this.#room?.remoteParticipants.get(userId)?.isMicrophoneEnabled ?? false;
  }

  // --- Compartir mi pantalla --------------------------------------------------------------

  /** ¿Se pide también el sonido al compartir? Se recuerda entre sesiones. */
  get shareAudio() {
    return preferences.shareAudio;
  }

  /** Lo que comparto ahora trae sonido. Si no lo trae, solo se arregla volviendo a compartir. */
  get hasSharedAudio() {
    return this.#screenAudio !== null;
  }

  /** Antes de compartir decide si se pide el sonido; compartiendo, lo calla o lo devuelve. */
  toggleShareAudio() {
    preferences.shareAudio = !preferences.shareAudio;
    save("share_audio", preferences.shareAudio);
    const publication = this.#screenAudio
      && this.#room?.localParticipant.getTrackPublication(this.#lk.Track.Source.ScreenShareAudio);
    if (preferences.shareAudio) publication?.unmute();
    else publication?.mute();
    this.#events.onChange();
  }

  /**
   * Abre el selector del sistema y publica lo elegido. Devuelve `false` si se cancela.
   * Hay que llamarla directamente desde el clic: el navegador exige un gesto.
   */
  async startShare() {
    if (this.status === "off") return true; // Modo de prueba, sin captura.
    if (this.status !== "ready") {
      throw new Error("La voz y la pantalla todavía no están conectadas.");
    }

    const wantsAudio = preferences.shareAudio;
    const stream = await capture(wantsAudio);
    if (!stream) return false;

    const [track] = stream.getVideoTracks();
    const [audio] = stream.getAudioTracks();
    const room = this.#room;
    if (this.#closed || !room) {
      for (const each of stream.getTracks()) each.stop();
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
      audio?.stop();
      this.#releaseScreen();
      throw new Error("No se pudo publicar la pantalla.", { cause: error });
    }
    if (audio && this.#screenTrack === track) await this.#publishScreenAudio(audio);
    if (this.#screenTrack !== track) { // Se detuvo mientras se publicaba.
      audio?.stop();
      return false;
    }
    if (wantsAudio && !this.#screenAudio) {
      this.#events.onNotice("Se comparte solo la imagen: el sistema no entregó el audio.");
    }

    this.#preview = el("video", { srcObject: new MediaStream([track]), muted: true, playsInline: true });
    this.#preview.play().catch(() => {});
    return true;
  }

  /** El sonido va en su propia pista. Si falla, la pantalla se comparte igual, sin él. */
  async #publishScreenAudio(audio) {
    const { Track, AudioPresets } = this.#lk;
    this.#screenAudio = audio;
    audio.addEventListener("ended", () => {
      if (this.#screenAudio !== audio) return;
      this.#screenAudio = null; // LiveKit la retira por su cuenta.
      this.#events.onChange();
    });
    try {
      await this.#room.localParticipant.publishTrack(audio, {
        source: Track.Source.ScreenShareAudio,
        audioPreset: AudioPresets.musicHighQualityStereo,
        forceStereo: audio.getSettings().channelCount !== 1,
        dtx: false, // Corta los pasajes suaves de la música.
        red: false,
      });
    } catch (error) {
      console.warn("Audio de la pantalla:", error);
      audio.stop();
      if (this.#screenAudio === audio) this.#screenAudio = null;
    }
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
    const audio = this.#screenAudio;
    this.#screenAudio = null;
    for (const each of [track, audio]) {
      if (!each) continue;
      this.#room?.localParticipant.unpublishTrack(each).catch(() => {});
      each.stop();
    }
    return true;
  }

  // --- Ver la pantalla de otro ---------------------------------------------------------------

  /**
   * Se suscribe a la pantalla de `userId`, con su sonido si lo trae, y la monta en
   * `container`. Devuelve una función que cancela la suscripción y la desmonta.
   */
  watch(userId, container) {
    if (this.status === "off") return attachPlaceholder(container);
    const watched = { userId, container, track: null, audio: null };
    this.#watched = watched;
    this.#syncWatched();
    return () => {
      if (this.#watched === watched) this.#watched = null;
      watched.track?.detach();
      for (const node of watched.audio?.detach() ?? []) node.remove();
      for (const source of ["ScreenShare", "ScreenShareAudio"]) this.#publication(userId, source)?.setSubscribed(false);
      container.replaceChildren();
    };
  }

  /** ¿Suena algo en la pantalla que comparte este jugador? */
  hasStreamAudio(userId) {
    return this.#publication(userId, "ScreenShareAudio")?.isMuted === false;
  }

  #publication(userId, source) {
    const participant = this.#room?.remoteParticipants.get(userId);
    return participant?.getTrackPublication(this.#lk.Track.Source[source]);
  }

  /** Lleva el visor al estado actual: pide las pistas, las monta o muestra la espera. */
  #syncWatched() {
    const watched = this.#watched;
    if (!watched) return;
    const publication = this.#publication(watched.userId, "ScreenShare");
    const sound = this.#publication(watched.userId, "ScreenShareAudio");
    for (const each of [publication, sound]) if (each && !each.isSubscribed) each.setSubscribed(true);
    if (sound?.track && sound.track !== watched.audio) {
      watched.audio = sound.track;
      this.#play(sound.track, watched.userId);
    }
    const track = publication?.track;
    if (track && track === watched.track) return;
    watched.track = track ?? null;
    watched.container.replaceChildren(
      track ? track.attach() : el("p", { className: "viewer-wait" }, "Esperando la imagen…"),
    );
  }
}

/** La plataforma se negó a capturar con sonido: no se le vuelve a pedir. */
let audioRefused = false;

/**
 * Pide al sistema qué compartir; `null` si se cancela. Con sonido, cada plataforma hace lo que
 * puede: ofrecerlo, ignorarlo o negarse. En ese último caso se vuelve a pedir solo la imagen.
 */
async function capture(withAudio) {
  const askAudio = withAudio && !audioRefused;
  try {
    return await navigator.mediaDevices.getDisplayMedia(
      askAudio
        ? { video: SCREEN, audio: SCREEN_AUDIO, systemAudio: "include", windowAudio: "window" }
        : { video: SCREEN, audio: false },
    );
  } catch (error) {
    if (error.name === "NotAllowedError" || error.name === "AbortError") return null;
    if (askAudio) {
      console.warn("Captura con audio:", error);
      audioRefused = true;
      return capture(false);
    }
    throw new Error("No se pudo capturar la pantalla.", { cause: error });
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
