/** The current and the upcoming track for a time in the mix. -1 means none. */
export interface TrackWindow {
  current: number;
  next: number;
}

/** `cues` must be sorted by start, as the player's chapter list is. */
export function trackWindow(cues: ReadonlyArray<{ start: number }>, time: number): TrackWindow {
  let current = -1;

  for (const [index, cue] of cues.entries()) {
    if (cue.start > time) break;
    current = index;
  }

  const next = current + 1;

  return { current, next: next < cues.length ? next : -1 };
}
