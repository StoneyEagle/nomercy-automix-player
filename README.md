# nomercy-automix-player

A small static page that plays one long mix and shows its track list, the
current track and the upcoming one. It is a NoMercy music player plus one
plugin (`AutomixListPlugin`). The player reads the chapter list from a WebVTT
file; there is no other metadata format.

## Host it

1. `npm install && npm run build`
2. Copy the contents of `dist/` to any static host, next to your `set.mp3` and
   `set.vtt`.
3. Open the page. Defaults are `./set.mp3` and `./set.vtt`.

Other locations: `?set=<url of mp3>&chapters=<url of vtt>`. The mp3 host needs
range requests and no CORS headers (the page uses a plain `<audio>` element).
The vtt host needs `Access-Control-Allow-Origin` when it is on another host.
Without a chapter file the mix still plays and the list says so.

## The chapters file

One cue per track. The cue start is where the track starts in the mix. The cue
text is `Artist – Title`.

```
WEBVTT

00:00.000 --> 03:40.000
Some Artist – First Song

03:40.000 --> 07:05.000
Other Artist – Second Song
```

## Develop

`npm run check` runs typecheck, lint, tests, the build and the first-download
size gate (`config.entryBudgetGzipBytes` in package.json). `CHROME_PATH=<chrome
executable> node scripts/proof.mjs <base url> <screenshot dir> [mix url]` runs
the live check in its own muted headless Chrome.
