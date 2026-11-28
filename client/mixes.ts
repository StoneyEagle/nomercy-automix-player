/** One entry of mixes.json: a pre-mixed set and its track list. */
export interface Mix {
  id: string;
  title: string;
  subtitle: string;
  /** The mixed audio file; may live on another host. */
  set: string;
  /** WebVTT chapters: one cue per track, text "Artist – Title". */
  chapters: string;
  /** Optional JSON object: cue text to cover image URL. */
  covers?: string;
}

const CUSTOM = 'custom';

/** Cue text to cover image URL. */
export type Covers = Readonly<Record<string, string>>;

function absolute(file: string, base: string): string {
  return new URL(file, base).href;
}

/**
 * The mix to play: `?set=` (with `?chapters=`) plays any file; otherwise
 * `?mix=<id>` picks from the list, and the first mix is the default.
 * Every file comes back as an absolute URL, as the player wants.
 */
export function pickMix(
  mixes: ReadonlyArray<Mix>,
  params: URLSearchParams,
  base: string,
): Mix | undefined {
  const set = params.get('set');

  if (set) {
    return {
      id: CUSTOM,
      title: params.get('title') ?? '',
      subtitle: '',
      set: absolute(set, base),
      chapters: absolute(params.get('chapters') ?? './set.vtt', base),
    };
  }

  const wanted = params.get('mix');
  const mix = mixes.find((entry) => entry.id === wanted) ?? mixes[0];

  if (!mix)
    return undefined;

  return {
    ...mix,
    set: absolute(mix.set, base),
    chapters: absolute(mix.chapters, base),
    ...(mix.covers
      ? { covers: absolute(mix.covers, base) }
      : {}),
  };
}

/** Fetch a JSON file; a missing or broken file gives `fallback`. */
export async function loadJson<T>(url: string, fallback: T): Promise<T> {
  try {
    const response = await fetch(url);

    return response.ok
      ? await response.json() as T
      : fallback;
  } catch {
    return fallback;
  }
}
