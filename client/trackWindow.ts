import type { CastFeedEntry } from '@nomercy-entertainment/nomercy-player-core/plugins/cast-sender';

/** The current and the upcoming track for a time in the mix. -1 means none. */
export interface TrackWindow {
  current: number;
  next: number;
}

/** `cues` must be sorted by start, as the player's chapter list is. */
export function trackWindow(cues: ReadonlyArray<{ start: number }>, time: number) {
  let current = -1;

  for (const [index, cue] of cues.entries()) {
    if (cue.start > time) break;

    current = index;
  }

  const next = current + 1;

  return { current, next: next < cues.length
    ? next
    : -1 } as const satisfies TrackWindow;
}

/** Where track `index` starts and ends in a mix of `duration` seconds; the next cue's start ends it. */
export function trackSpan(cues: ReadonlyArray<{ start: number }>, index: number, duration: number) {
  const cue = cues[index];

  if (!cue)
    return { start: 0, end: 0 };

  return { start: cue.start, end: cues[index + 1]?.start ?? duration };
}

/** One cast feed entry per track: the receiver switches title, cover and up next on its own clock. */
export function castFeed(
  cues: ReadonlyArray<{ start: number; title: string }>,
  covers: Readonly<Record<string, string>>,
  duration: number,
): CastFeedEntry[] {
  return cues.map((cue, index) => {
    const { artist, title } = splitCue(cue.title);
    const entry: CastFeedEntry = { at: cue.start, title };
    const cover = covers[cue.title];
    const following = cues[index + 1];
    const end = following?.start ?? duration;

    if (artist) {
      entry.artist = artist;
    }

    // The same image as backdrop: the receiver shows it blurred, with a wash in its own color.
    if (cover) {
      entry.cover = cover;
      entry.backdrop = cover;
    }

    if (end > cue.start) {
      entry.range = { start: cue.start, end };
    }

    if (following) {
      entry.next = upNext(following.title, covers);
    }

    return entry;
  });
}

function upNext(cue: string, covers: Readonly<Record<string, string>>): NonNullable<CastFeedEntry['next']> {
  const next: NonNullable<CastFeedEntry['next']> = { title: splitCue(cue).title };
  const cover = covers[cue];

  if (cover) {
    next.cover = cover;
  }

  return next;
}

/** Cue text is "Artist – Title"; text without a separator is all title. */
export function splitCue(text: string): { artist: string; title: string } {
  const match = /^(.+?)\s+[–-]\s+(.+)$/.exec(text);

  return match
    ? { artist: match[1] ?? '', title: match[2] ?? '' }
    : { artist: '', title: text };
}

/** Seconds as m:ss, or h:mm:ss from one hour. */
export function formatClock(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0
    ? Math.floor(seconds)
    : 0;
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = String(whole % 60).padStart(2, '0');

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}`
    : `${minutes}:${secs}`;
}
