// Live dev server: rebuilds on every change to client/ or public/, and reloads the page.
// Usage: node scripts/dev.mjs [--port 5610] [--data <folder with extra mixes/ files>]
import { context } from 'esbuild';
import { createReadStream, watch } from 'node:fs';
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '5610' },
    data: { type: 'string' },
  },
});
const out = '.dev';
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.vtt': 'text/vtt',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
};
const clients = new Set();

function reload() {
  for (const client of clients) client.write('data: reload\n\n');
}

async function copyStatic() {
  await cp('public', out, { recursive: true });

  if (values.data)
    await cp(values.data, `${out}/mixes`, { recursive: true });
}

await rm(out, { recursive: true, force: true });
await mkdir(`${out}/mixes`, { recursive: true });
await copyStatic();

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
  banner: { js: "new EventSource('/reload').onmessage = () => location.reload();" },
  plugins: [{ name: 'reload', setup: (build) => build.onEnd(reload) }],
});

await ctx.watch();

// Mix lists, covers and the page itself are not imported by the code, so watch them apart.
let pending;

for (const folder of ['public', values.data].filter(Boolean)) {
  watch(folder, { recursive: true }, () => {
    clearTimeout(pending);
    pending = setTimeout(() => copyStatic().then(ctx.rebuild).then(reload), 150);
  });
}

createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);

  if (path === '/reload') {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    clients.add(response);
    request.on('close', () => clients.delete(response));

    return;
  }

  const file = join(out, normalize(path.endsWith('/') ? `${path}index.html` : path));

  try {
    if (!file.startsWith(out) || !(await stat(file)).isFile()) throw new Error('not served');

    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}).listen(Number(values.port), '127.0.0.1', () =>
  console.log(`dev server on http://127.0.0.1:${values.port}/ (reloads on save)`));
