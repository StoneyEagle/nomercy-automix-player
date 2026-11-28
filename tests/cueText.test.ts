import { describe, expect, it } from 'vitest';
import { formatClock, splitCue } from '../client/trackWindow';

describe('splitCue', () => {
  it('splits "Artist – Title" on the en dash', () => {
    expect(splitCue('Some Artist – Some Title')).toEqual({ artist: 'Some Artist', title: 'Some Title' });
  });

  it('accepts a plain hyphen with spaces', () => {
    expect(splitCue('A - B - C')).toEqual({ artist: 'A', title: 'B - C' });
  });

  it('keeps the whole text as the title when there is no separator', () => {
    expect(splitCue('Only A Title')).toEqual({ artist: '', title: 'Only A Title' });
  });
});

describe('formatClock', () => {
  it('formats minutes and seconds', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65.9)).toBe('1:05');
  });

  it('adds hours past one hour', () => {
    expect(formatClock(3725)).toBe('1:02:05');
  });

  it('treats bad input as zero', () => {
    expect(formatClock(Number.NaN)).toBe('0:00');
    expect(formatClock(-4)).toBe('0:00');
  });
});
