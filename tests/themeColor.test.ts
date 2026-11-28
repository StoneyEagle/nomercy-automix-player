import { describe, expect, it } from 'vitest';
import { themeColor } from '../client/themeColor';

function pixels(...colors: Array<[number, number, number]>): Uint8ClampedArray {
  return new Uint8ClampedArray(colors.flatMap(([red, green, blue]) => [red, green, blue, 255]));
}

describe('themeColor', () => {
  it('takes the hue of the colorful pixels, not the gray ones', () => {
    const red = themeColor(pixels([200, 30, 30], [210, 40, 35], [128, 128, 128], [20, 20, 20]));

    expect(red.h < 10 || red.h > 350).toBe(true);
    expect(red.s).toBeGreaterThan(50);
  });

  it('falls back to a calm blue for a gray cover', () => {
    expect(themeColor(pixels([120, 120, 120], [30, 30, 30]))).toEqual({ h: 212, s: 60 });
  });

  it('wraps the hue average around red', () => {
    const color = themeColor(pixels([220, 30, 60], [220, 60, 30]));

    expect(color.h < 15 || color.h > 345).toBe(true);
  });
});
