// Live dev server: rebuilds on every change to client/ or public/style.css and reloads the page.
// Usage: node scripts/dev.mjs [--port 5610] [--data <folder with extra mixes/ files>]
import { context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '5610' },
    data: { type: 'string' },
  },
});
const out = '.dev';

await rm(out, { recursive: true, force: true });
await mkdir(`${out}/mixes`, { recursive: true });
await cp('public', out, { recursive: true });

if (values.data)
  await cp(values.data, `${out}/mixes`, { recursive: true });

const ctx = await context({
  entryPoints: ['client/player.ts', 'public/style.css'],
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  outdir: out,
  external: ['./fonts/*'],
  sourcemap: 'inline',
  banner: { js: "new EventSource('/esbuild').addEventListener('change', () => location.reload());" },
});

await ctx.watch();

const { port } = await ctx.serve({ servedir: out, host: '127.0.0.1', port: Number(values.port) });

console.log(`dev server on http://127.0.0.1:${port}/ (reloads on save)`);
