import type { Chapter } from '@nomercy-entertainment/nomercy-player-core';
import type { NMMusicPlayer } from '@nomercy-entertainment/nomercy-music-player';
import { Plugin } from '@nomercy-entertainment/nomercy-player-core';
import { MediaSessionPlugin } from '@nomercy-entertainment/nomercy-music-player/plugins/media-session';
import { icons } from './icons';
import type { Covers } from './mixes';
import { strings } from './strings';
import { coverThemeColor } from './themeColor';
import { formatClock, splitCue, trackSpan, trackWindow } from './trackWindow';

/** Options for {@link AutomixListPlugin}. */
export interface AutomixListOptions {
  /** The element the page renders into. */
  mount: HTMLElement;
  /** The mix name: the page heading and the album on the lock screen. */
  title?: string;
  /** A second heading line, such as the chart date. */
  subtitle?: string;
  /** Cue text to cover image URL; a track without one gets a lettered tile. */
  covers?: Covers;
  /** Extra controls for the control row, such as a mix switcher. */
  actions?: HTMLElement;
}

const MOSAIC = 4;
const EQ_BARS = 5;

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

function eqSpinner(): HTMLElement {
  const bars = element('span', 'am-eq');

  for (let i = 0; i < EQ_BARS; i++) {
    bars.append(element('span', 'am-eqbar'));
  }

  return bars;
}

/** A stable hue per name, so a track without cover art keeps its color. */
function hueOf(text: string): number {
  let hash = 0;

  for (const char of text) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }

  return hash;
}

/** A pre-mixed set as a NoMercy list page: header, control row, track table and the app's player bar. */
export class AutomixListPlugin
  extends Plugin<NMMusicPlayer, AutomixListOptions, AutomixListEvents> {
  static override readonly id: string = 'automix-list';
  static override readonly version: string = '0.3.0';
  static override readonly description: string = 'List page and player bar for a pre-mixed set';

  private root = element('section', 'am');
  private backdrop = element('div', 'am-backdrop');
  private mosaic = element('div', 'am-mosaic');
  private meta = element('p', 'am-meta');
  private bigPlay = iconButton('am-bigplay', strings.play, icons.play);
  private filter = element('input', '');
  private nowCover = element('div', 'am-cover');
  private nowTitle = element('p', 'am-title');
  private nowArtist = element('p', 'am-artist');
  private nextCover = element('div', 'am-cover');
  private nextIn = element('span', 'am-in');
  private nextTitle = element('p', 'am-title');
  private nextArtist = element('p', 'am-artist');
  private toggle = iconButton('am-toggle', strings.play, icons.play);
  private previous = iconButton('am-skip', strings.previousTrack, icons.previous);
  private next = iconButton('am-skip', strings.nextTrack, icons.next);
  private elapsed = element('span', 'am-clock');
  private total = element('span', 'am-clock');
  private seek = element('input', 'am-seek');
  private list = element('ol', 'am-list');
  private rows: HTMLButtonElement[] = [];
  private known: ReadonlyArray<Chapter> = [];
  private current = -2;
  private shownDuration = -1;
  private themeToken = 0;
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
    this.root.setAttribute('aria-label', this.opts.title ?? strings.brand);
    this.root.append(this.backdrop, this.header(), this.controlRow(), this.table(), this.bar());

    this.lifecycle.listen(this.bigPlay, 'click', () =>
      void this.player.togglePlayback());

    this.lifecycle.listen(this.filter, 'input', () =>
      this.applyFilter());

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

  /** The app's list-page header: cover, kind, title and "N tracks • length". */
  private header(): HTMLElement {
    const head = element('header', 'am-head');
    const text = element('div', 'am-headtext');

    text.append(
      element('p', 'am-kind', strings.mix),
      element('h1', 'am-headtitle', this.opts.title ?? strings.brand),
      element('p', 'am-headsub', this.opts.subtitle ?? ''),
      this.meta,
    );

    head.append(this.mosaic, text);

    return head;
  }

  private controlRow(): HTMLElement {
    const row = element('div', 'am-controlrow');
    const label = element('label', 'am-filter');

    this.filter.type = 'search';
    this.filter.placeholder = strings.filter;
    this.filter.setAttribute('aria-label', strings.filter);
    label.append(this.filter);
    row.append(this.bigPlay, label);

    if (this.opts.actions) {
      row.append(this.opts.actions);
    }

    return row;
  }

  private table(): HTMLElement {
    const area = element('div', 'am-listarea');
    const sort = element('div', 'am-sorthead am-grid');

    sort.setAttribute('aria-hidden', 'true');

    sort.append(
      element('span', 'am-c-num', '#'),
      element('span', '', strings.title),
      element('span', 'am-c-at', strings.startsAt),
      element('span', 'am-c-len', strings.length),
    );

    this.list.setAttribute('aria-label', strings.tracklist);
    area.append(sort, this.list);

    return area;
  }

  /** The app's desktop player bar; on a phone it folds into the mini player. */
  private bar(): HTMLElement {
    const bar = element('div', 'am-bar');
    const now = element('div', 'am-now');
    const nowText = element('div', 'am-text');
    const center = element('div', 'am-center');
    const buttons = element('div', 'am-buttons');
    const progress = element('div', 'am-progress');
    const upNext = element('div', 'am-next');
    const nextText = element('div', 'am-text');
    const nextLabel = element('p', 'am-label', strings.upNext);

    nowText.append(this.nowTitle, this.nowArtist);
    now.append(this.nowCover, nowText);
    buttons.append(this.previous, this.toggle, this.next);
    this.seek.type = 'range';
    this.seek.min = '0';
    this.seek.step = '1';
    this.seek.value = '0';
    this.seek.setAttribute('aria-label', strings.seek);
    this.elapsed.setAttribute('aria-label', strings.elapsed);
    this.total.setAttribute('aria-label', strings.total);
    progress.append(this.elapsed, this.seek, this.total);
    center.append(buttons, progress);
    nextLabel.append(' ', this.nextIn);
    nextText.append(nextLabel, this.nextTitle, this.nextArtist);
    upNext.append(this.nextCover, nextText);
    bar.setAttribute('aria-label', strings.nowPlaying);
    bar.append(now, center, upNext);

    return bar;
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
    const row = element('button', 'am-track am-grid');
    const num = element('span', 'am-c-num');
    const main = element('span', 'am-main');
    const cover = element('span', 'am-cover');
    const text = element('span', 'am-text');
    const numText = element('span', 'am-numtext', String(index + 1));
    const name = element('span', 'am-name', title);
    const by = element('span', 'am-by', artist);
    const at = element('span', 'am-c-at', formatClock(chapter.start));

    row.type = 'button';
    row.dataset['index'] = String(chapter.index);
    row.dataset['search'] = chapter.title.toLowerCase();
    row.setAttribute('aria-label', `${strings.playTrack} ${index + 1}: ${chapter.title}`);
    num.append(numText, eqSpinner());
    this.fillCover(cover, chapter.title, true);
    text.append(name, by);
    main.append(cover, text);
    row.append(num, main, at, element('span', 'am-c-len'));

    return row;
  }

  private applyFilter(): void {
    const words = this.filter.value.trim()
      .toLowerCase();

    for (const row of this.rows) {
      const item = row.parentElement;

      if (item) {
        item.hidden = words.length > 0 && !(row.dataset['search'] ?? '').includes(words);
      }
    }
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

    this.mosaic.replaceChildren(...chapters.slice(0, MOSAIC).map((chapter) => {
      const tile = element('span', 'am-cover');

      this.fillCover(tile, chapter.title, false);

      return tile;
    }));

    this.mosaic.dataset['count'] = String(Math.min(chapters.length, MOSAIC));
    this.current = -2;
    this.shownDuration = -1;
    this.applyFilter();
    this.sync();
  }

  private sync(): void {
    const { time, duration } = this.player.timeData();
    const chapters = this.known;
    const { current, next } = trackWindow(chapters, time);

    if (!this.scrubbing) {
      this.syncSeek(time, duration);
    }

    if (duration !== this.shownDuration) {
      this.renderMeta(chapters, duration);
    }

    this.renderCountdown(chapters, current, next, time, duration);

    if (current === this.current) return;

    this.current = current;
    this.renderTrack(chapters, current, next);

    for (const [index, row] of this.rows.entries()) {
      row.dataset['played'] = String(index < current);

      if (index === current) {
        row.setAttribute('aria-current', 'true');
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

    this.seek.style.setProperty('--left', duration > 0
      ? `${(time / duration) * 100}%`
      : '0%');

    this.elapsed.textContent = formatClock(time);
  }

  /** "N tracks • length" in the header, and each row's length once the mix length is known. */
  private renderMeta(chapters: ReadonlyArray<Chapter>, duration: number): void {
    this.shownDuration = duration;
    this.total.textContent = formatClock(duration);

    this.meta.textContent = duration > 0
      ? `${chapters.length} ${strings.tracks} • ${formatClock(duration)}`
      : `${chapters.length} ${strings.tracks}`;

    for (const [index, row] of this.rows.entries()) {
      const span = trackSpan(chapters, index, duration);
      const cell = row.querySelector('.am-c-len');

      if (cell && duration > 0) {
        cell.textContent = formatClock(span.end - span.start);
      }
    }
  }

  private renderCountdown(
    chapters: ReadonlyArray<Chapter>,
    current: number,
    next: number,
    time: number,
    duration: number,
  ): void {
    const span = trackSpan(chapters, current, duration);

    this.nextIn.textContent = next >= 0 && span.end > time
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

    const cover = this.fillCover(this.nowCover, nowCue, false);

    this.backdrop.style.backgroundImage = cover
      ? `url("${cover}")`
      : '';

    void this.applyTheme(cover, nowCue);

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
      album: this.opts.title ?? strings.brand,
      ...(cover
        ? { artwork: [{ src: cover, sizes: '600x600' }] }
        : {}),
    });
  }

  /** Tints the page from the cover, as the app does with --color-theme-8. */
  private async applyTheme(cover: string | undefined, cue: string): Promise<void> {
    const token = ++this.themeToken;
    const color = cover
      ? await coverThemeColor(cover)
      : { h: hueOf(cue), s: 45 };

    if (token !== this.themeToken) return;

    const page = this.root.ownerDocument.documentElement;

    page.style.setProperty('--theme-h', String(color.h));
    page.style.setProperty('--theme-s', `${color.s}%`);
  }

  private renderToggle(playing: boolean): void {
    const label = playing
      ? strings.pause
      : strings.play;

    this.root.dataset['playing'] = String(playing);

    for (const button of [this.toggle, this.bigPlay]) {
      button.setAttribute('aria-label', label);

      // Fixed icon strings from icons.ts.
      button.innerHTML = playing
        ? icons.pause
        : icons.play;
    }
  }
}
