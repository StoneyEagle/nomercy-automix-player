import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

// The first download a listener waits for: the entry file and the chunks it imports statically.
// hls.js and the language packs must stay lazy chunks; a plain mp3 mix needs neither.
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const budget = pkg.config.entryBudgetGzipBytes;

async function staticGraph(file, seen = new Set()) {
  if (seen.has(file)) {
    return seen;
  }
  seen.add(file);
  const code = await readFile(file, 'utf8');
  const dir = file.slice(0, file.lastIndexOf('/') + 1);
  for (const [, spec] of code.matchAll(/(?:^|[;}\s])(?:import|export)[^"'()]*?from\s*["'](\.[^"']+)["']/g)) {
    await staticGraph(new URL(spec, `file:///${dir}`).pathname.slice(1), seen);
  }
  return seen;
}

const files = await staticGraph('dist/player.js');
let total = 0;
for (const file of files) {
  total += gzipSync(await readFile(file)).length;
}

console.log(`entry gzip ${total} B over ${files.size} file(s), budget ${budget} B`);
if (total > budget) {
  console.error('size-check: FAIL, the first download is over budget');
  process.exit(1);
}
