// Fixed inline SVG icons (24 x 24, currentColor). Only these constants are ever put into innerHTML.
const svg = (path: string): string =>
  `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="${path}"/></svg>`;

export const icons = {
  play: svg('M8 5.14v13.72a1 1 0 0 0 1.52.85l10.79-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z'),
  pause: svg('M7 5h3.5v14H7zM13.5 5H17v14h-3.5z'),
  previous: svg('M6 5h2v14H6zM9.5 12 19 18.5v-13z'),
  next: svg('M16 5h2v14h-2zM14.5 12 5 5.5v13z'),
} as const;
