/** Hue (0-359) and saturation (0-100) of a cover, the way the app tints a page with `--color-theme-8`. */
export interface ThemeColor {
  h: number;
  s: number;
}

const FALLBACK = { h: 212, s: 60 } as const satisfies ThemeColor;
const MIN_SATURATION = 0.25;
const MIN_LIGHT = 0.15;
const MAX_LIGHT = 0.85;

interface Hsl {
  hue: number;
  saturation: number;
  light: number;
}

function hueOf(red: number, green: number, blue: number, max: number, spread: number): number {
  if (max === red)
    return (60 * ((green - blue) / spread) + 360) % 360;

  if (max === green)
    return 60 * ((blue - red) / spread) + 120;

  return 60 * ((red - green) / spread) + 240;
}

function toHsl(red8: number, green8: number, blue8: number): Hsl {
  const [red, green, blue] = [red8 / 255, green8 / 255, blue8 / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const light = (max + min) / 2;
  const spread = max - min;

  if (spread === 0) {
    return {
      hue: 0,
      saturation: 0,
      light,
    };
  }

  return {
    hue: hueOf(red, green, blue, max, spread),
    saturation: spread / (1 - Math.abs(2 * light - 1)),
    light,
  };
}

/** The saturation-weighted circular mean hue of the colorful pixels (RGBA bytes). */
export function themeColor(rgba: Uint8ClampedArray) {
  let x = 0;
  let y = 0;
  let weight = 0;
  let saturation = 0;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const pixel = toHsl(rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0);
    const dull = pixel.saturation < MIN_SATURATION;
    const extreme = pixel.light < MIN_LIGHT || pixel.light > MAX_LIGHT;

    if (dull || extreme) continue;

    const angle = pixel.hue * Math.PI / 180;

    x += Math.cos(angle) * pixel.saturation;
    y += Math.sin(angle) * pixel.saturation;
    weight += pixel.saturation;
    saturation += pixel.saturation * pixel.saturation;
  }

  if (weight === 0)
    return FALLBACK;

  const hue = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  const strength = Math.min(1, saturation / weight);

  return { h: Math.round(hue), s: Math.round(strength * 100) } as const satisfies ThemeColor;
}

/** Reads a cover (served with CORS) into a small canvas and returns its theme color. */
export async function coverThemeColor(src: string): Promise<ThemeColor> {
  const img = new Image();

  img.crossOrigin = 'anonymous';
  img.src = src;

  try {
    await img.decode();
  } catch {
    return FALLBACK;
  }

  const size = 24;
  const canvas = document.createElement('canvas');

  canvas.width = size;
  canvas.height = size;

  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context)
    return FALLBACK;

  context.drawImage(img, 0, 0, size, size);

  try {
    return themeColor(context.getImageData(0, 0, size, size).data);
  } catch {
    return FALLBACK;
  }
}
