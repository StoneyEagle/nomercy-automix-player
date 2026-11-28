// Live proof in its own muted headless Chrome. Usage: node scripts/proof.mjs <base url> <shots dir> [real mix url]
// Needs CHROME_PATH (the Chrome executable); the profile goes to the system temp folder.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const [base, shots, realUrl] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH;
if (!chrome) {
  console.error('Set CHROME_PATH to the Chrome executable.');
  process.exit(1);
}
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  userDataDir: await mkdtemp(join(tmpdir(), 'automix-proof-')),
  args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
});
const out = [];
const text = (page, sel) => page.$$eval(sel, (els) => els.map((el) => el.textContent));

async function seekTo(page, seconds) {
  await page.$eval('.am-seek', (el, value) => {
    el.value = String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, seconds);
  await new Promise((resolve) => setTimeout(resolve, 600));
}

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/?set=demo/set.mp3&chapters=demo/set.vtt`);
  await page.waitForFunction(() => document.querySelectorAll('.am-track').length === 3, { timeout: 20000 });
  out.push(['tracks listed', (await text(page, '.am-track .am-name')).join(' | ')]);
  await page.waitForFunction(() => document.querySelector('audio')?.duration > 100, { timeout: 20000 });
  await page.click('.am-toggle');
  await seekTo(page, 38);
  out.push(['at 38s title cards', (await text(page, '.am-title')).join(' | ')]);
  out.push(['at 38s current', (await page.$eval('.am-track[aria-current]', (el) => el.dataset.index))]);
  await seekTo(page, 45);
  out.push(['at 45s title cards', (await text(page, '.am-title')).join(' | ')]);
  out.push(['at 45s current', (await page.$eval('.am-track[aria-current]', (el) => el.dataset.index))]);
  await page.click('.am-track[data-index="2"]');
  await new Promise((resolve) => setTimeout(resolve, 600));
  out.push(['click track 3 current', (await page.$eval('.am-track[aria-current]', (el) => el.dataset.index))]);
  await page.setViewport({ width: 1280, height: 800 });
  await page.screenshot({ path: `${shots}/automix-1280.png` });
  await page.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
  await page.screenshot({ path: `${shots}/automix-390.png`, fullPage: true });
  out.push(['page errors', errors.length === 0 ? 'none' : errors.join(' ; ')]);
  await page.close();

  if (realUrl) {
    const real = await browser.newPage();
    await real.goto(`${base}/?set=${encodeURIComponent(realUrl)}`);
    await real.waitForFunction(() => document.querySelector('audio')?.duration > 0, { timeout: 60000 });
    out.push(['real url duration s', await real.$eval('audio', (el) => Math.round(el.duration))]);
    out.push(['real url crossOrigin attr', await real.$eval('audio', (el) => String(el.crossOrigin))]);
    out.push(['real url empty-list line', (await text(real, '.am-empty')).join('')]);
    await real.close();
  }
} finally {
  await browser.close();
}

for (const [label, value] of out) console.log(`${label}: ${value}`);
