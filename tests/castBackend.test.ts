import { AudioElementBackend } from '@nomercy-entertainment/nomercy-music-player/adapters/audio-backend';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RemoteChange, RemoteMedia, RemoteSession } from '../client/castBackend';
import { CastBackend } from '../client/castBackend';

const MIX = 'https://example.org/mix.mp3';

/** A receiver that does what it is told and reports back like the Cast SDK does. */
class FakeRemote implements RemoteSession {
  time = 0;
  length = 0;
  paused = true;
  loadedId: string | undefined;
  loads: RemoteMedia[] = [];
  seeks: number[] = [];
  private listeners = new Set<(change: RemoteChange) => void>();

  currentTime(): number {
    return this.time;
  }

  duration(): number {
    return this.length;
  }

  isPaused(): boolean {
    return this.paused;
  }

  contentId(): string | undefined {
    return this.loadedId;
  }

  play(): void {
    this.paused = false;
    this.report('paused');
  }

  pause(): void {
    this.paused = true;
    this.report('paused');
  }

  seek(seconds: number): void {
    this.seeks.push(seconds);
    this.time = seconds;
    this.report('time');
  }

  load(media: RemoteMedia): Promise<void> {
    this.loads.push(media);
    this.loadedId = media.url;
    this.time = media.startTime;
    this.length = 600;
    this.paused = !media.autoplay;

    return Promise.resolve();
  }

  onChange(listener: (change: RemoteChange) => void): () => void {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  report(change: RemoteChange): void {
    for (const listener of this.listeners) {
      listener(change);
    }
  }
}

const meta = {
  title: 'Mix',
  artist: 'Date',
  album: 'Mix',
};

describe('CastBackend', () => {
  let inner: AudioElementBackend;
  let backend: CastBackend;
  let remote: FakeRemote;
  let localTime: number;
  let localState: 'playing' | 'paused';
  const events: string[] = [];

  beforeEach(async () => {
    inner = new AudioElementBackend(document.createElement('div'));
    localTime = 95;
    localState = 'playing';

    vi.spyOn(inner, 'play').mockImplementation(() => {
      localState = 'playing';

      return Promise.resolve();
    });

    vi.spyOn(inner, 'pause').mockImplementation(() => {
      localState = 'paused';
    });

    vi.spyOn(inner, 'state').mockImplementation(() => localState);
    vi.spyOn(inner, 'load').mockResolvedValue();

    vi.spyOn(inner, 'currentTime').mockImplementation((seconds?: number) => {
      if (seconds === undefined)
        return localTime;

      localTime = seconds;

      return undefined;
    });

    backend = new CastBackend(inner);
    remote = new FakeRemote();
    events.length = 0;

    for (const name of ['play', 'pause', 'timeupdate', 'ended'] as const) {
      backend.on(name, () =>
        events.push(name));
    }

    await backend.load(MIX);
  });

  it('hands the mix to the receiver at the local position and silences the page', async () => {
    await backend.attach(remote, meta);

    expect(remote.loads).toEqual([{
      url: MIX,
      contentType: 'audio/mpeg',
      startTime: 95,
      autoplay: true,
      ...meta,
    }]);

    expect(inner.pause).toHaveBeenCalled();
    expect(backend.currentTime()).toBe(95);
    expect(backend.state()).toBe('playing');
  });

  it('sends play, pause and seek to the receiver, never to the page audio', async () => {
    await backend.attach(remote, meta);
    vi.mocked(inner.play).mockClear();

    backend.pause();
    expect(remote.paused).toBe(true);
    expect(events).toContain('pause');

    await backend.play();
    expect(remote.paused).toBe(false);
    expect(inner.play).not.toHaveBeenCalled();

    backend.currentTime(300);
    expect(remote.seeks).toEqual([300]);
    expect(backend.currentTime()).toBe(300);
    expect(localTime).toBe(95);
  });

  it('reports the receiver clock as time updates', async () => {
    await backend.attach(remote, meta);
    events.length = 0;

    remote.time = 101;
    remote.report('time');

    expect(events).toEqual(['timeupdate']);
    expect(backend.currentTime()).toBe(101);
    expect(backend.duration()).toBe(600);
  });

  it('drops page audio events while casting', async () => {
    await backend.attach(remote, meta);
    events.length = 0;

    inner.mediaElement().dispatchEvent(new Event('pause'));
    inner.mediaElement().dispatchEvent(new Event('timeupdate'));

    expect(events).toEqual([]);
  });

  it('adopts a receiver already playing this mix instead of restarting it', async () => {
    remote.loadedId = MIX;
    remote.time = 400;
    remote.paused = false;

    await backend.attach(remote, meta);

    expect(remote.loads).toEqual([]);
    expect(backend.currentTime()).toBe(400);
    expect(events).toContain('play');
  });

  it('keeps the receiver playing when the page opens another mix during a cast', async () => {
    localState = 'paused';
    localTime = 0;
    remote.loadedId = 'https://example.org/other-mix.mp3';
    remote.paused = false;

    await backend.attach(remote, meta);

    const [load] = remote.loads;

    expect(remote.loads).toHaveLength(1);
    expect([load?.url, load?.startTime, load?.autoplay]).toEqual([MIX, 0, true]);
  });

  it('carries on locally from the receiver position when the cast ends', async () => {
    await backend.attach(remote, meta);
    remote.time = 250;
    remote.report('time');
    vi.mocked(inner.play).mockClear();

    backend.detach();

    expect(localTime).toBe(250);
    expect(inner.play).toHaveBeenCalledOnce();
    expect(backend.currentTime()).toBe(250);
  });

  it('stays paused locally when the receiver was paused at the end', async () => {
    await backend.attach(remote, meta);
    backend.pause();
    vi.mocked(inner.play).mockClear();
    events.length = 0;

    backend.detach();

    expect(inner.play).not.toHaveBeenCalled();
    expect(backend.state()).toBe('paused');
  });

  it('passes the end of the mix on the receiver to the player', async () => {
    await backend.attach(remote, meta);
    events.length = 0;

    remote.report('ended');

    expect(events).toEqual(['ended']);
  });
});
