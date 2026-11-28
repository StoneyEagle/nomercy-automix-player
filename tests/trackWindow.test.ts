import { describe, expect, it } from 'vitest';
import { trackWindow } from '../client/trackWindow';

const cues = [{ start: 0 }, { start: 40 }, { start: 80 }];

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
