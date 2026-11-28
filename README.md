# nomercy-automix-player

A small static page for pre-mixed DJ sets: one audio file that already holds
the whole mix. It shows the track playing now with its cover, the one up next
with a countdown, a seek bar with a mark for every track, and the full track
list. On a phone the track list opens as a sheet over the player. It is the
NoMercy music player plus one plugin (`AutomixListPlugin`).

The page does no mixing. The tracks are the chapters of a WebVTT file, read by
the player's own chapter support.

## Host it

1. `npm install && npm run build`
2. Copy `dist/` to any static host.
3. List your mixes in `mixes.json` next to `index.html`, and put each mix's
   track list (and optional covers) beside it.

The audio may live on another host. That host needs range requests and no
CORS headers: the page plays it in a plain `<audio>` element.

## mixes.json

```json
[
  {
    "id": "my-mix",
    "title": "My Mix",
    "subtitle": "Spring 2026",
    "set": "https://example.org/my-mix.mp3",
    "chapters": "mixes/my-mix.vtt",
    "covers": "mixes/my-mix.json"
  }
]
```

The first mix plays by default; `?mix=<id>` picks another, and a row of links
above the player switches mixes when there is more than one. `?set=<mp3>&chapters=<vtt>` plays any
file without a list.

## The track list (WebVTT)

One cue per track. The cue starts where the track takes over in the mix. The
cue text is `Artist – Title`.

```
WEBVTT

00:00.000 --> 03:40.000
Some Artist – First Song

03:40.000 --> 07:05.000
Other Artist – Second Song
```

## Covers (optional)

A JSON object from cue text to an image URL. A track without one gets a
lettered tile in its own color.

```json
{ "Some Artist – First Song": "https://example.org/first.jpg" }
```

## Keys

Space plays and pauses, arrows seek and change the volume, `n` and `p` jump to
the next and the previous track. Media keys and the phone lock screen do the
same and show the current track.

## Cast

In Chrome, a cast button shows next to the track title once Chrome finds a
Chromecast or a TV with Google Cast. Pick a device and the mix moves there at
the same spot, playing or paused as it was. The page goes silent. Its buttons,
seek bar, track list, keys and lock screen then control the TV, and the page
follows the TV's clock. Stop casting and the mix carries on in the page from
where the TV was.

The TV plays the mix file itself through Google's Default Media Receiver, so
the audio host must allow the TV to fetch it (plain HTTPS with range requests
is enough). The player's cast-sender plugin loads Google's Cast script from
`gstatic.com` in Chrome only; other browsers get no cast button. Volume stays separate: the TV keeps
its own.

## Develop

`npm run dev` serves the page on http://127.0.0.1:5610/ and reloads it on every
save. `npm run check` runs typecheck, lint, tests, the build and the first-download
size gate (`config.entryBudgetGzipBytes` in package.json). `CHROME_PATH=<chrome
executable> node scripts/proof.mjs <base url> <screenshot dir> [mix url]` runs
the live check in its own muted headless Chrome.
