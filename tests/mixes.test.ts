import { describe, expect, it } from 'vitest';
import type { Mix } from '../client/mixes';
import { pickMix } from '../client/mixes';

const base = 'https://example.org/player/';
const mixes: Mix[] = [
  {
    id: 'a',
    title: 'Mix A',
    subtitle: 'One',
    set: 'https://cdn.example.org/a.mp3',
    chapters: 'mixes/a.vtt',
    covers: 'mixes/a.json',
  },
  {
    id: 'b',
    title: 'Mix B',
    subtitle: 'Two',
    set: 'https://cdn.example.org/b.mp3',
    chapters: 'mixes/b.vtt',
  },
];

describe('pickMix', () => {
  it('takes the mix named by ?mix=', () => {
    expect(pickMix(mixes, new URLSearchParams('mix=b'), base)?.id).toBe('b');
  });

  it('takes the first mix without ?mix=', () => {
    expect(pickMix(mixes, new URLSearchParams(''), base)?.id).toBe('a');
  });

  it('resolves relative files against the page', () => {
    const mix = pickMix(mixes, new URLSearchParams(''), base);

    expect(mix?.chapters).toBe('https://example.org/player/mixes/a.vtt');
    expect(mix?.covers).toBe('https://example.org/player/mixes/a.json');
    expect(mix?.set).toBe('https://cdn.example.org/a.mp3');
  });

  it('plays ?set= and ?chapters= as a mix of their own', () => {
    const mix = pickMix(mixes, new URLSearchParams('set=x.mp3&chapters=x.vtt'), base);

    expect(mix).toMatchObject({
      id: 'custom',
      set: 'https://example.org/player/x.mp3',
      chapters: 'https://example.org/player/x.vtt',
    });
  });

  it('is undefined for an unknown ?mix= on an empty list', () => {
    expect(pickMix([], new URLSearchParams('mix=zz'), base)).toBeUndefined();
  });
});
