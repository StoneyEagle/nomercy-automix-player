import type { Chapter } from '@nomercy-entertainment/nomercy-player-core';
import type { NMMusicPlayer } from '@nomercy-entertainment/nomercy-music-player';
import { Plugin } from '@nomercy-entertainment/nomercy-player-core';
import { MediaSessionPlugin } from '@nomercy-entertainment/nomercy-music-player/plugins/media-session';
import { icons } from './icons';
import type { Covers } from './mixes';
import { strings } from './strings';
import { formatClock, splitCue, trackSpan, trackWindow } from './trackWindow';

/** Options for {@link AutomixListPlugin}. */
export interface AutomixListOptions {
  /** The element the player renders into. */
  mount: HTMLElement;
  /** Cue text to cover image URL; a track without one gets a lettered tile. */
  covers?: Covers;
  /** The mix name, shown as the album on the lock screen. */
  album?: string;
}

/** Events emitted by {@link AutomixListPlugin}. */
export interface AutomixListEvents {
  /** Fired when the current track of the mix changes. `index` is -1 before the first track. */
  track: { index: number };
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);

  el.className = className;
  el.textContent = text;

  return el;
}

function iconButton(className: string, label: string, svg: string): HTMLButtonElement {
  const button = element('button', className);

  button.type = 'button';
  button.setAttribute('aria-label', label);
  // The icons are fixed strings from icons.ts, never user input.
  button.innerHTML = svg;

  return button;
}

/** Where a track sits relative to the one playing: the mix map styles each block by it. */
function segState(index: number, current: number): 'played' | 'current' | 'coming' {
  if (index < current)
    return 'played';

  if (index === current)
    return 'current';

  return 'coming';
}

/** A stable hue per name, so a track without cover art keeps its color. */
function hueOf(text: string): number {
  let hash = 0;

  for (const char of text) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }

  return hash;
}

/** The face of one pre-mixed set; its tracks are the chapters of the mix's WebVTT list. */
export class AutomixListPlugin
  extends Plugin<NMMusicPlayer, AutomixListOptions, AutomixListEvents> {
  static override readonly id: string = 'automix-list';
  static override readonly version: string = '0.2.0';
  static override readonly description: string = 'Now playing, up next and the track list of a pre-mixed set';

  private root = element('section', 'am');
  private backdrop = element('div', 'am-backdrop');
  private heroCover = element('div', 'am-cover am-cover-lg');
  private nowTitle = element('h2', 'am-title');
  private nowArtist = element('p', 'am-artist');
  private trackFill = element('div', 'am-trackfill');
  private trackClock = element('p', 'am-trackclock');
  private nextCover = element('div', 'am-cover am-cover-sm');
  private nextIn = element('span', 'am-in');
  private nextTitle = element('p', 'am-title');
  private nextArtist = element('p', 'am-artist');
  private toggle = iconButton('am-toggle', strings.play, icons.play);
  private previous = iconButton('am-skip', strings.previousTrack, icons.previous);
  private next = iconButton('am-skip', strings.nextTrack, icons.next);
  private elapsed = element('span', 'am-clock');
  private total = element('span', 'am-clock');
  private seek = element('input', 'am-seek');
  private map = element('div', 'am-map');
  private count = element('p', 'am-count');
  private list = element('ol', 'am-list');
  private rows: HTMLButtonElement[] = [];
  private segs: HTMLElement[] = [];
  private known: ReadonlyArray<Chapter> = [];
  private current = -2;
  private markedFor = -1;
  private scrubbing = false;

  override use(): void {
    this.build();
    this.opts.mount.append(this.root);

    this.on('time', () =>
      this.sync());

    this.on('seeked', () =>
      this.sync());

    this.on('chapter', () =>
      this.sync());

    this.on('chapters', (payload) =>
      this.renderList(payload.chapters));

    this.on('play', () =>
      this.renderToggle(true));

    this.on('pause', () =>
      this.renderToggle(false));

    this.on('ended', () =>
      this.renderToggle(false));

    this.renderList(this.player.chapters());
  }

  override dispose(): void {
    this.root.remove();
    this.rows = [];
  }

  protected override emit<K extends keyof AutomixListEvents>(
    event: K,
    data?: AutomixListEvents[K],
  ): void {
    super.emit(event, data);
  }

  private build(): void {
    this.root.setAttribute('aria-label', strings.nowPlaying);

    const hero = element('article', 'am-hero');
    const body = element('div', 'am-hero-body');
    const meta = element('div', 'am-meta');
    const trackBar = element('div', 'am-trackbar');
    const controls = element('div', 'am-controls');
    const timeline = element('div', 'am-timeline');
    const rail = element('div', 'am-rail');

    meta.append(element('p', 'am-sr', strings.nowPlaying), this.nowTitle, this.nowArtist);
    trackBar.setAttribute('aria-hidden', 'true');
    trackBar.append(this.trackFill);
    this.trackClock.setAttribute('aria-label', strings.trackTime);
    this.toggle.dataset['state'] = 'paused';
    controls.append(this.previous, this.toggle, this.next);

    this.seek.type = 'range';
    this.seek.min = '0';
    this.seek.step = '1';
    this.seek.value = '0';
    this.seek.setAttribute('aria-label', strings.seek);
    this.map.setAttribute('aria-hidden', 'true');
    rail.append(this.map, this.seek);
    this.elapsed.setAttribute('aria-label', strings.elapsed);
    this.total.setAttribute('aria-label', strings.total);
    timeline.append(this.elapsed, rail, this.total);

    body.append(this.heroCover, meta, trackBar, this.trackClock, controls, timeline, this.upNext());
    hero.append(body);

    const listPanel = element('div', 'am-listpanel');
    const listHead = element('header', 'am-listhead');

    listHead.append(element('h2', 'am-listtitle', strings.tracklist), this.count);
    this.list.setAttribute('aria-label', strings.tracklist);
    listPanel.append(listHead, this.list);

    // The backdrop sits at the root: inside the sticky hero it would paint over the page header.
    this.root.append(this.backdrop, hero, listPanel);

    this.lifecycle.listen(this.toggle, 'click', () =>
      void this.player.togglePlayback());

    this.lifecycle.listen(this.previous, 'click', () =>
      this.player.previousChapter());

    this.lifecycle.listen(this.next, 'click', () =>
      this.player.nextChapter());

    this.lifecycle.listen(this.list, 'click', (event) =>
      this.playTrack(event));

    this.lifecycle.listen(this.seek, 'input', () => {
      this.scrubbing = true;
      this.elapsed.textContent = formatClock(Number(this.seek.value));
    });

    this.lifecycle.listen(this.seek, 'change', () => {
      this.scrubbing = false;
      void this.player.time(Number(this.seek.value));
    });
  }

  private upNext(): HTMLElement {
    const card = element('aside', 'am-next');
    const text = element('div', 'am-next-text');
    const label = element('p', 'am-label', strings.upNext);

    label.append(' ', this.nextIn);
    text.append(label, this.nextTitle, this.nextArtist);
    card.append(this.nextCover, text);

    return card;
  }

  /** Puts the cover of `cue` into `box`, or a lettered tile in the track's own hue. */
  private fillCover(box: HTMLElement, cue: string, lazy: boolean): string | undefined {
    const src = this.opts.covers?.[cue];
    const { artist, title } = splitCue(cue);
    const hue = String(hueOf(cue));
    const initial = (title || artist || '♪').slice(0, 1)
      .toUpperCase();

    box.style.setProperty('--hue', hue);

    if (src) {
      const img = element('img', '');

      img.src = src;
      img.alt = '';
      img.decoding = 'async';

      if (lazy) {
        img.loading = 'lazy';
      }

      box.replaceChildren(img);
    } else {
      box.replaceChildren(element('span', 'am-initial', initial));
    }

    return src;
  }

  private trackRow(chapter: Chapter, index: number): HTMLButtonElement {
    const { artist, title } = splitCue(chapter.title);
    const row = element('button', 'am-track');
    const num = element('span', 'am-num');
    const cover = element('span', 'am-cover am-cover-xs');
    const text = element('span', 'am-text');

    row.type = 'button';
    row.dataset['index'] = String(chapter.index);
    const numText = element('span', 'am-numtext', String(index + 1));
    const name = element('span', 'am-name', title);
    const by = element('span', 'am-by', artist);
    const at = element('span', 'am-at', formatClock(chapter.start));

    row.setAttribute('aria-label', `${strings.playTrack} ${index + 1}: ${chapter.title}`);
    num.append(numText, element('span', 'am-eq'));
    this.fillCover(cover, chapter.title, true);
    text.append(name, by);
    row.append(num, cover, text, at);

    return row;
  }

  private playTrack(event: Event): void {
    const row = event.target instanceof Element
      ? event.target.closest<HTMLElement>('.am-track')
      : null;

    if (!row) return;

    this.player.seekToChapter(Number(row.dataset['index']));
    void this.player.play();
  }

  private renderList(all: ReadonlyArray<Chapter>): void {
    // The player fills uncovered time with synthetic chapters; those are no tracks.
    const chapters = all.filter((chapter) => !chapter.synthetic);

    this.known = chapters;

    this.rows = chapters.map((chapter, index) => this.trackRow(chapter, index));

    const items = this.rows.map((row) => {
      const item = element('li', 'am-item');

      item.append(row);

      return item;
    });

    this.list.replaceChildren(...(items.length > 0
      ? items
      : [element('li', 'am-empty', strings.noTracks)]));

    this.count.textContent = chapters.length > 0
      ? `${chapters.length} ${strings.tracks}`
      : '';

    this.current = -2;
    this.markedFor = -1;
    this.sync();
  }

  private sync(): void {
    const { time, duration } = this.player.timeData();
    const chapters = this.known;
    const { current, next } = trackWindow(chapters, time);

    if (!this.scrubbing) {
      this.syncSeek(time, duration);
    }

    this.total.textContent = formatClock(duration);

    const rebuilt = this.renderMap(chapters, duration);

    this.renderProgress(chapters, current, next, time, duration);

    if (current === this.current && !rebuilt) return;

    this.current = current;
    this.renderTrack(chapters, current, next);

    for (const [index, seg] of this.segs.entries()) {
      seg.dataset['state'] = segState(index, current);
    }

    for (const [index, row] of this.rows.entries()) {
      row.dataset['played'] = String(index < current);

      if (index === current) {
        row.setAttribute('aria-current', 'true');
        row.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      } else {
        row.removeAttribute('aria-current');
      }
    }

    this.emit('track', { index: current });
  }

  private syncSeek(time: number, duration: number): void {
    const whole = Math.floor(duration);

    this.seek.max = String(Math.max(whole, 0));
    this.seek.value = String(Math.floor(time));

    this.seek.style.setProperty('--progress', duration > 0
      ? `${(time / duration) * 100}%`
      : '0%');

    this.elapsed.textContent = formatClock(time);
  }

  /** The mix map: one block per track, as wide as the track is long. Rebuilt only when the length or list changes. */
  private renderMap(chapters: ReadonlyArray<Chapter>, duration: number): boolean {
    if (!(duration > 0) || this.markedFor === duration)
      return false;

    this.markedFor = duration;

    this.segs = chapters.map((chapter, index) => {
      const seg = element('span', 'am-seg');
      const span = trackSpan(chapters, index, duration);

      const hue = String(hueOf(chapter.title));

      seg.style.flexGrow = String(span.end - span.start);
      seg.style.setProperty('--hue', hue);

      return seg;
    });

    this.map.replaceChildren(...this.segs);

    return true;
  }

  private renderProgress(
    chapters: ReadonlyArray<Chapter>,
    current: number,
    next: number,
    time: number,
    duration: number,
  ): void {
    const span = trackSpan(chapters, current, duration);
    const length = span.end - span.start;
    const into = Math.max(0, time - span.start);

    const progress = length > 0
      ? `${Math.min(100, (into / length) * 100)}%`
      : '0%';

    this.trackFill.style.width = progress;
    this.segs[current]?.style.setProperty('--seg-progress', progress);

    this.trackClock.textContent = length > 0
      ? `${formatClock(into)} / ${formatClock(length)}`
      : '';

    this.nextIn.textContent = next >= 0 && length > 0
      ? `${strings.inTime} ${formatClock(span.end - time)}`
      : '';
  }

  private renderTrack(chapters: ReadonlyArray<Chapter>, current: number, next: number): void {
    const nowCue = chapters[current]?.title ?? '';
    const nextCue = chapters[next]?.title ?? '';
    const now = splitCue(nowCue);
    const upcoming = splitCue(nextCue);

    this.root.dataset['empty'] = String(chapters.length === 0);
    this.root.dataset['last'] = String(next < 0);

    const cover = this.fillCover(this.heroCover, nowCue, false);

    this.backdrop.style.backgroundImage = cover
      ? `url("${cover}")`
      : '';

    const hue = String(hueOf(nowCue));

    this.backdrop.style.setProperty('--hue', hue);

    this.nowTitle.textContent = current < 0
      ? strings.nothingPlaying
      : now.title;

    this.nowArtist.textContent = now.artist;

    this.fillCover(this.nextCover, nextCue, false);

    this.nextTitle.textContent = next < 0
      ? strings.nothingNext
      : upcoming.title;

    this.nextArtist.textContent = upcoming.artist;

    this.player.getPluginById<MediaSessionPlugin>(MediaSessionPlugin.id)?.metadata({
      title: now.title,
      artist: now.artist,
      album: this.opts.album ?? strings.brand,
      ...(cover
        ? { artwork: [{ src: cover, sizes: '600x600' }] }
        : {}),
    });
  }

  private renderToggle(playing: boolean): void {
    this.toggle.dataset['state'] = playing
      ? 'playing'
      : 'paused';

    this.root.dataset['playing'] = String(playing);

    this.toggle.setAttribute('aria-label', playing
      ? strings.pause
      : strings.play);

    // Fixed icon strings from icons.ts.
    this.toggle.innerHTML = playing
      ? icons.pause
      : icons.play;
  }
}
