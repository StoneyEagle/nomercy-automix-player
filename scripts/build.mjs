import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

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

// A content hash on the two fixed names, so a browser never runs an old player.js after a deploy.
const version = async (file) => createHash('sha256').update(await readFile(`dist/${file}`)).digest('hex').slice(0, 10);
const page = await readFile('dist/index.html', 'utf8');
const player = await version('player.js');
const style = await version('style.css');

await writeFile('dist/index.html', page
  .replaceAll('"./player.js"', `"./player.js?v=${player}"`)
  .replaceAll('"./style.css"', `"./style.css?v=${style}"`));
