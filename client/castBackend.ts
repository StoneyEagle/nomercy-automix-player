import type { AuthHeaderProvider, CrossfadeCurve } from '@nomercy-entertainment/nomercy-player-core';
import type {
  BackendEvent,
  BackendLoaderState,
  BackendState,
  IAudioBackend,
} from '@nomercy-entertainment/nomercy-music-player/adapters/audio-backend';

/** What the receiver reports: its clock moved, it paused or played, or the mix ended. */
export type RemoteChange = 'time' | 'paused' | 'ended';

/** The mix as the receiver gets it. */
export interface RemoteMedia {
  url: string;
  contentType: string;
  startTime: number;
  autoplay: boolean;
  title: string;
  artist: string;
  album: string;
  image?: string;
}

/** The text and picture the receiver shows for the mix. */
export type RemoteMeta = Pick<RemoteMedia, 'title' | 'artist' | 'album' | 'image'>;

/** One cast session, seen from the page. The Cast SDK version lives in castLink.ts. */
export interface RemoteSession {
  currentTime(): number;
  duration(): number;
  isPaused(): boolean;
  /** The URL the receiver has loaded, if any. */
  contentId(): string | undefined;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  load(media: RemoteMedia): Promise<void>;
  /** Returns the unsubscribe call. */
  onChange(listener: (change: RemoteChange) => void): () => void;
}

/**
 * The page's audio backend, with a cast mode. Off a cast it is the plain `<audio>` backend.
 * During a cast the page audio is paused and silent, and play, pause, seek, time and state
 * go to the receiver. Every control (buttons, track rows, seek bar, keys, lock screen)
 * goes through the player to this backend, so none of them needs to know about the cast.
 */
export class CastBackend implements IAudioBackend {
  readonly kind: IAudioBackend['kind'];
  private remote: RemoteSession | null = null;
  private unsubscribe: (() => void) | null = null;
  private url = '';
  /** The last receiver position and play state, kept for the hand back: the SDK clears them on disconnect. */
  private remoteTime = 0;
  private remotePaused = true;
  private castListeners: Record<CastEvent, Set<() => void>> = {
    play: new Set(),
    pause: new Set(),
    timeupdate: new Set(),
    ended: new Set(),
  };

  /** Listeners taken off with off(); their page audio forwarder stays but stops passing events. */
  private removed = new WeakSet<object>();

  constructor(private readonly inner: IAudioBackend) {
    this.kind = inner.kind;
  }

  /** True while a receiver plays the mix. */
  casting(): boolean {
    return this.remote !== null;
  }

  /** Move playback to the receiver. A receiver already on this mix is followed, not restarted. */
  async attach(remote: RemoteSession, meta: RemoteMeta): Promise<void> {
    if (this.remote === remote) return;

    this.detachRemote();

    const startTime = this.inner.currentTime();
    // Plays on when the page played, or when the receiver was already playing (another mix opened during a cast).
    const autoplay = this.inner.state() === 'playing' || (remote.contentId() !== undefined && !remote.isPaused());

    this.remote = remote;
    this.inner.pause();

    this.unsubscribe = remote.onChange((change) => {
      this.onRemote(change);
    });

    if (remote.contentId() === this.url) {
      this.remoteTime = remote.currentTime();
      this.remotePaused = remote.isPaused();
    } else {
      this.remoteTime = startTime;
      this.remotePaused = !autoplay;

      await remote.load({
        url: this.url,
        contentType: 'audio/mpeg',
        startTime,
        autoplay,
        ...meta,
      });
    }

    this.fire(this.remotePaused
      ? 'pause'
      : 'play');

    this.fire('timeupdate');
  }

  /** Bring playback back to the page at the receiver's last position. */
  detach(): void {
    if (!this.remote) return;

    const time = this.remoteTime;
    const playing = !this.remotePaused;

    this.detachRemote();
    this.inner.currentTime(time);
    this.fire('timeupdate');

    if (playing) {
      void this.inner.play().catch(() => {
        // Autoplay refused: the page shows paused and the play button starts it.
        this.fire('pause');
      });
    } else {
      this.fire('pause');
    }
  }

  load(url: string, opts?: { preload: 'auto' | 'metadata' | 'none' }): Promise<void> {
    this.url = url;

    return this.inner.load(url, opts);
  }

  play(): Promise<void> {
    if (!this.remote)
      return this.inner.play();

    if (this.remote.isPaused()) {
      this.remote.play();
    }

    return Promise.resolve();
  }

  pause(): void {
    if (!this.remote) {
      this.inner.pause();

      return;
    }

    if (!this.remote.isPaused()) {
      this.remote.pause();
    }
  }

  stop(): void {
    if (!this.remote) {
      this.inner.stop();

      return;
    }

    this.pause();
    this.currentTime(0);
  }

  currentTime(): number;
  currentTime(seconds: number): void;
  currentTime(seconds?: number): number | undefined {
    if (seconds === undefined) {
      return this.remote
        ? this.remoteTime
        : this.inner.currentTime();
    }

    if (!this.remote) {
      this.inner.currentTime(seconds);

      return undefined;
    }

    this.remoteTime = seconds;
    this.remote.seek(seconds);

    return undefined;
  }

  duration(): number {
    const remote = this.remote?.duration() ?? 0;

    return remote > 0
      ? remote
      : this.inner.duration();
  }

  state(): BackendState {
    if (!this.remote)
      return this.inner.state();

    return this.remotePaused
      ? 'paused'
      : 'playing';
  }

  readonly on: IAudioBackend['on'] = (event, fn) => {
    this.removed.delete(fn);

    if (isCastEvent(event)) {
      this.castListeners[event].add(fn);
    }

    // The page audio's own events reach the player only while nothing is cast.
    this.inner.on(event, (data) => {
      if (this.remote || this.removed.has(fn)) return;

      fn(data);
    });
  };

  readonly off: IAudioBackend['off'] = (event, fn) => {
    this.removed.add(fn);

    if (isCastEvent(event)) {
      this.castListeners[event].delete(fn);
    }
  };

  unload(): void {
    this.inner.unload();
  }

  dispose(): void {
    this.detachRemote();
    this.inner.dispose();
  }

  setAuthHeaderProvider(provider: AuthHeaderProvider): void {
    this.inner.setAuthHeaderProvider?.(provider);
  }

  buffered(): number {
    return this.remote
      ? this.duration()
      : this.inner.buffered();
  }

  bufferedRanges(): TimeRanges {
    return this.inner.bufferedRanges();
  }

  seekable(): TimeRanges {
    return this.inner.seekable();
  }

  playbackRate(): number;
  playbackRate(rate: number): void;
  playbackRate(rate?: number): number | undefined {
    if (rate === undefined)
      return this.inner.playbackRate();

    this.inner.playbackRate(rate);

    return undefined;
  }

  /** Volume stays the page's own: the TV keeps its own volume. */
  volume(): number;
  volume(level: number): void;
  volume(level?: number): number | undefined {
    if (level === undefined)
      return this.inner.volume();

    this.inner.volume(level);

    return undefined;
  }

  mute(): void {
    this.inner.mute();
  }

  unmute(): void {
    this.inner.unmute();
  }

  outputNode(ctx: AudioContext): AudioNode {
    return this.inner.outputNode(ctx);
  }

  analyserSource(ctx: AudioContext): AudioNode {
    return this.inner.analyserSource(ctx);
  }

  mediaElement(): HTMLMediaElement {
    return this.inner.mediaElement();
  }

  captureStream(): MediaStream {
    return this.inner.captureStream();
  }

  setSinkId(deviceId: string): Promise<void> {
    return this.inner.setSinkId(deviceId);
  }

  getSinkId(): string {
    return this.inner.getSinkId();
  }

  mediaKeys(): MediaKeys | undefined {
    return this.inner.mediaKeys();
  }

  setMediaKeys(keys: MediaKeys): Promise<void> {
    return this.inner.setMediaKeys(keys);
  }

  outputProtectionState(): 'unrestricted' | 'restricted' | 'unsupported' {
    return this.inner.outputProtectionState();
  }

  pauseLoader(): void {
    this.inner.pauseLoader();
  }

  resumeLoader(): void {
    this.inner.resumeLoader();
  }

  loaderState(): BackendLoaderState {
    return this.inner.loaderState();
  }

  /** One file per mix: nothing to crossfade into. */
  supportsCrossfade(): boolean {
    return false;
  }

  loadSecondary(url: string): Promise<void> {
    return this.inner.loadSecondary(url);
  }

  disposeSecondary(): void {
    this.inner.disposeSecondary();
  }

  primeSecondary(seekMs?: number): Promise<void> {
    return this.inner.primeSecondary(seekMs);
  }

  crossfade(durationMs: number, curve?: CrossfadeCurve): Promise<void> {
    return this.inner.crossfade(durationMs, curve);
  }

  secondaryGain(): number;
  secondaryGain(value: number): void;
  secondaryGain(value?: number): number | undefined {
    if (value === undefined)
      return this.inner.secondaryGain();

    this.inner.secondaryGain(value);

    return undefined;
  }

  private onRemote(change: RemoteChange): void {
    const remote = this.remote;

    if (!remote) return;

    if (change === 'time') {
      this.remoteTime = remote.currentTime();
      this.fire('timeupdate');

      return;
    }

    if (change === 'paused') {
      const paused = remote.isPaused();

      if (paused === this.remotePaused) return;

      this.remotePaused = paused;

      this.fire(paused
        ? 'pause'
        : 'play');

      return;
    }

    this.remotePaused = true;
    this.fire('ended');
  }

  private detachRemote(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.remote = null;
  }

  /** A backend event made by the cast, not by the page audio. The player reads the state from the backend, not the payload. */
  private fire(event: CastEvent): void {
    for (const listener of this.castListeners[event]) {
      listener();
    }
  }
}

const CAST_EVENTS = ['play', 'pause', 'timeupdate', 'ended'] as const;

/** The backend events a cast makes itself. */
type CastEvent = typeof CAST_EVENTS[number];

function isCastEvent(event: BackendEvent): event is CastEvent {
  return CAST_EVENTS.some((name) => name === event);
}
