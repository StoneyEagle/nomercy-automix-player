import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await build({
  entryPoints: ['client/player.ts'],
  bundle: true,
  // Splitting keeps hls.js and the language packs as lazy chunks: a plain mp3 mix never loads them.
  splitting: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  outdir: 'dist',
});
await cp('public', 'dist', { recursive: true });
