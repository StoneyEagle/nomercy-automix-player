import type { CastBackend, RemoteChange, RemoteMedia, RemoteMeta, RemoteSession } from './castBackend';
import { icons } from './icons';
import { strings } from './strings';

// The part of the Google Cast Web Sender SDK this page uses.
// https://developers.google.com/cast/docs/reference/web_sender
interface SdkImage {
  url: string;
}

interface SdkMusicMetadata {
  title: string;
  artist: string;
  albumName: string;
  images: SdkImage[];
}

interface SdkMediaInfo {
  metadata: null | SdkMusicMetadata;
  streamType: string;
}

/** The SDK resolves its promises with an error code, or with nothing on success. */
type SdkResult = Promise<string | undefined>;

interface SdkContextEvent {
  castState?: string;
  sessionState?: string;
}

interface SdkLoadRequest {
  currentTime: number;
  autoplay: boolean;
}

interface SdkCastSession {
  loadMedia(request: SdkLoadRequest): SdkResult;
  getCastDevice(): { friendlyName: string };
  getMediaSession(): null | { idleReason: null | string; media?: { contentId: string } };
}

interface SdkRemotePlayer {
  currentTime: number;
  duration: number;
  isPaused: boolean;
  isMediaLoaded: boolean;
  playerState: null | string;
  mediaInfo: null | { contentId: string };
}

interface SdkRemoteController {
  playOrPause(): void;
  seek(): void;
  addEventListener(type: string, handler: () => void): void;
  removeEventListener(type: string, handler: () => void): void;
}

interface SdkCastContext {
  setOptions(options: { receiverApplicationId: string; autoJoinPolicy: string }): void;
  addEventListener(type: string, handler: (event: SdkContextEvent) => void): void;
  requestSession(): SdkResult;
  getCurrentSession(): null | SdkCastSession;
  getCastState(): string;
}

interface SdkFramework {
  CastContext: { getInstance(): SdkCastContext };
  CastContextEventType: { CAST_STATE_CHANGED: string; SESSION_STATE_CHANGED: string };
  CastState: {
    NO_DEVICES_AVAILABLE: string;
    CONNECTING: string;
    CONNECTED: string;
  };
  SessionState: {
    SESSION_STARTED: string;
    SESSION_RESUMED: string;
    SESSION_ENDED: string;
  };
  RemotePlayer: new () => SdkRemotePlayer;
  RemotePlayerController: new (player: SdkRemotePlayer) => SdkRemoteController;
  RemotePlayerEventType: {
    CURRENT_TIME_CHANGED: string;
    IS_PAUSED_CHANGED: string;
    PLAYER_STATE_CHANGED: string;
    IS_MEDIA_LOADED_CHANGED: string;
  };
}

interface SdkChromeCast {
  AutoJoinPolicy: { ORIGIN_SCOPED: string };
  Image: new (url: string) => SdkImage;
  media: {
    DEFAULT_MEDIA_RECEIVER_APP_ID: string;
    MediaInfo: new (contentId: string, contentType: string) => SdkMediaInfo;
    MusicTrackMediaMetadata: new () => SdkMusicMetadata;
    LoadRequest: new (info: SdkMediaInfo) => SdkLoadRequest;
    StreamType: { BUFFERED: string };
  };
}

declare global {
  interface Window {
    __onGCastApiAvailable?: (available: boolean) => void;
    cast?: { framework?: SdkFramework };
  }

  // The SDK adds `cast` to the `chrome` object Chromium browsers already have.

  var chrome: undefined | { cast?: SdkChromeCast };
}

const SDK_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';

/** How long a resumed session may take to report what the receiver plays. */
const RESUME_WAIT_MS = 2000;

/** Load the Cast SDK once. Resolves with the two namespaces, or null where Cast does not exist. */
function loadSdk(): Promise<null | { framework: SdkFramework; chromeCast: SdkChromeCast }> {
  const ready = (): null | { framework: SdkFramework; chromeCast: SdkChromeCast } => {
    const framework = window.cast?.framework;
    const chromeCast = globalThis.chrome?.cast;

    return framework && chromeCast
      ? { framework, chromeCast }
      : null;
  };

  return new Promise((resolve) => {
    window.__onGCastApiAvailable = (available) => {
      resolve(available
        ? ready()
        : null);
    };

    const script = document.createElement('script');

    script.src = SDK_URL;
    script.async = true;

    script.onerror = () => {
      resolve(null);
    };

    document.head.append(script);
  });
}

/** One Cast SDK session as the {@link RemoteSession} the backend drives. */
class SdkRemote implements RemoteSession {
  private player: SdkRemotePlayer;
  private controller: SdkRemoteController;

  constructor(
    private readonly session: SdkCastSession,
    private readonly framework: SdkFramework,
    private readonly chromeCast: SdkChromeCast,
  ) {
    this.player = new framework.RemotePlayer();
    this.controller = new framework.RemotePlayerController(this.player);
  }

  currentTime(): number {
    return this.player.currentTime;
  }

  duration(): number {
    return this.player.duration;
  }

  isPaused(): boolean {
    return this.player.isPaused;
  }

  contentId(): string | undefined {
    return this.player.mediaInfo?.contentId ?? this.session.getMediaSession()?.media?.contentId;
  }

  loaded(): boolean {
    return this.player.isMediaLoaded;
  }

  play(): void {
    if (this.player.isPaused) {
      this.controller.playOrPause();
    }
  }

  pause(): void {
    if (!this.player.isPaused) {
      this.controller.playOrPause();
    }
  }

  seek(seconds: number): void {
    this.player.currentTime = seconds;
    this.controller.seek();
  }

  async load(media: RemoteMedia): Promise<void> {
    const sdk = this.chromeCast.media;
    const info = new sdk.MediaInfo(media.url, media.contentType);
    const metadata = new sdk.MusicTrackMediaMetadata();

    metadata.title = media.title;
    metadata.artist = media.artist;
    metadata.albumName = media.album;

    metadata.images = media.image
      ? [new this.chromeCast.Image(media.image)]
      : [];

    info.metadata = metadata;
    info.streamType = sdk.StreamType.BUFFERED;

    const request = new sdk.LoadRequest(info);

    request.currentTime = media.startTime;
    request.autoplay = media.autoplay;
    await this.session.loadMedia(request);
  }

  onChange(listener: (change: RemoteChange) => void): () => void {
    const events = this.framework.RemotePlayerEventType;

    // Before the mix is loaded the receiver reports a zero clock: the page keeps its own until then.
    const onTime = (): void => {
      if (this.player.isMediaLoaded) {
        listener('time');
      }
    };

    const onPaused = (): void => {
      if (this.player.isMediaLoaded) {
        listener('paused');
      }
    };

    const onState = (): void => {
      if (this.player.playerState === 'IDLE' && this.session.getMediaSession()?.idleReason === 'FINISHED') {
        listener('ended');
      }
    };

    const wiring: Array<[string, () => void]> = [
      [events.CURRENT_TIME_CHANGED, onTime],
      [events.IS_PAUSED_CHANGED, onPaused],
      [events.PLAYER_STATE_CHANGED, onState],
    ];

    for (const [type, handler] of wiring) {
      this.controller.addEventListener(type, handler);
    }

    return () => {
      for (const [type, handler] of wiring) {
        this.controller.removeEventListener(type, handler);
      }
    };
  }

  /** Resolve once the receiver reports loaded media, or after `ms` when it has none. */
  settle(ms: number): Promise<void> {
    if (this.player.isMediaLoaded)
      return Promise.resolve();

    return new Promise((resolve) => {
      const type = this.framework.RemotePlayerEventType.IS_MEDIA_LOADED_CHANGED;

      const done = (): void => {
        clearTimeout(timer);
        this.controller.removeEventListener(type, done);
        resolve();
      };

      const timer = setTimeout(done, ms);

      this.controller.addEventListener(type, done);
    });
  }
}

function castButton(): HTMLButtonElement {
  const button = document.createElement('button');

  button.type = 'button';
  button.className = 'am-cast';
  button.hidden = true;
  button.setAttribute('aria-label', strings.cast);
  button.setAttribute('aria-pressed', 'false');
  // A fixed icon string from icons.ts.
  button.innerHTML = icons.cast;

  return button;
}

/**
 * Add Chromecast to the page: a cast button that shows once Chrome finds a device, and
 * the hand over of the mix between the page and the receiver. Returns the button, or
 * null in a browser without Google Cast (Firefox, Safari).
 */
export function startCast(backend: CastBackend, meta: () => RemoteMeta): HTMLButtonElement | null {
  if (!('chrome' in globalThis))
    return null;

  const button = castButton();

  void loadSdk().then((sdk) => {
    if (!sdk) return;

    const { framework, chromeCast } = sdk;
    const context = framework.CastContext.getInstance();
    const events = framework.CastContextEventType;

    context.setOptions({
      receiverApplicationId: chromeCast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy: chromeCast.AutoJoinPolicy.ORIGIN_SCOPED,
    });

    const showState = (state: string): void => {
      const connected = state === framework.CastState.CONNECTED;
      const device = connected
        ? context.getCurrentSession()?.getCastDevice().friendlyName
        : undefined;

      button.hidden = state === framework.CastState.NO_DEVICES_AVAILABLE;
      button.dataset['state'] = state.toLowerCase();
      button.setAttribute('aria-pressed', String(connected));

      button.setAttribute('aria-label', device
        ? `${strings.castingTo} ${device}`
        : strings.cast);

      button.title = button.getAttribute('aria-label') ?? strings.cast;
    };

    context.addEventListener(events.CAST_STATE_CHANGED, (event) => {
      showState(event.castState ?? context.getCastState());
    });

    context.addEventListener(events.SESSION_STATE_CHANGED, (event) => {
      const states = framework.SessionState;
      const session = context.getCurrentSession();
      const resumed = event.sessionState === states.SESSION_RESUMED;

      if (event.sessionState === states.SESSION_ENDED) {
        backend.detach();

        return;
      }

      if (!session || (event.sessionState !== states.SESSION_STARTED && !resumed)) return;

      const remote = new SdkRemote(session, framework, chromeCast);

      // A resumed session (page reload) needs a moment to say what the receiver plays.
      const settled = event.sessionState === states.SESSION_RESUMED
        ? remote.settle(RESUME_WAIT_MS)
        : Promise.resolve();

      void settled
        .then(() => backend.attach(remote, meta()))
        .catch(() => {
          backend.detach();
        });
    });

    button.addEventListener('click', () => {
      // Opens Chrome's device list; while casting it also has the stop button.
      void context.requestSession().catch(() => {
        // Closed without choosing a device.
      });
    });

    showState(context.getCastState());
  });

  return button;
}
