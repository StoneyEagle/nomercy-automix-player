import { describe, expect, it } from 'vitest';
import { castFeed, trackSpan, trackWindow } from '../client/trackWindow';

const cues = [{ start: 0 }, { start: 40 }, { start: 80 }];

describe('castFeed', () => {
  const tracks = [
    { start: 0, title: 'Kesha – TiK ToK' },
    { start: 40, title: 'Untitled' },
  ];

  it('gives the receiver one timed entry per track, with cover and the next track', () => {
    expect(castFeed(tracks, { 'Kesha – TiK ToK': 'https://img.example/k.jpg' }, 126)).toEqual([
      {
        at: 0,
        title: 'TiK ToK',
        artist: 'Kesha',
        cover: 'https://img.example/k.jpg',
        backdrop: 'https://img.example/k.jpg',
        range: { start: 0, end: 40 },
        next: { title: 'Untitled' },
      },
      {
        at: 40,
        title: 'Untitled',
        range: { start: 40, end: 126 },
      },
    ]);
  });

  it('leaves the last range out while the length is unknown', () => {
    expect(castFeed(tracks, {}, 0)[1]).toEqual({ at: 40, title: 'Untitled' });
  });
});

describe('trackSpan', () => {
  it('ends a track where the next one starts', () => {
    expect(trackSpan(cues, 1, 126)).toEqual({ start: 40, end: 80 });
  });

  it('ends the last track at the end of the mix', () => {
    expect(trackSpan(cues, 2, 126)).toEqual({ start: 80, end: 126 });
  });

  it('is empty for no track', () => {
    expect(trackSpan(cues, -1, 126)).toEqual({ start: 0, end: 0 });
  });
});

describe('trackWindow', () => {
  it('is on the first track at time 0', () => {
    expect(trackWindow(cues, 0)).toEqual({ current: 0, next: 1 });
  });

  it('is inside a track mid-way', () => {
    expect(trackWindow(cues, 55)).toEqual({ current: 1, next: 2 });
  });

  it('switches exactly on a cue start', () => {
    expect(trackWindow(cues, 40)).toEqual({ current: 1, next: 2 });
    expect(trackWindow(cues, 39.99)).toEqual({ current: 0, next: 1 });
  });

  it('has no next track after the last cue starts', () => {
    expect(trackWindow(cues, 500)).toEqual({ current: 2, next: -1 });
  });

  it('has no current track before the first cue', () => {
    expect(trackWindow([{ start: 5 }, { start: 40 }], 2)).toEqual({ current: -1, next: 0 });
  });

  it('returns none for an empty list', () => {
    expect(trackWindow([], 10)).toEqual({ current: -1, next: -1 });
  });
});
