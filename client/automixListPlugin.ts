import type { Chapter } from '@nomercy-entertainment/nomercy-player-core';
import type { NMMusicPlayer } from '@nomercy-entertainment/nomercy-music-player';
import { Plugin } from '@nomercy-entertainment/nomercy-player-core';
import { CastSenderPlugin } from '@nomercy-entertainment/nomercy-music-player/plugins/cast-sender';
import { MediaSessionPlugin } from '@nomercy-entertainment/nomercy-music-player/plugins/media-session';
import { icons } from './icons';
import type { Covers } from './mixes';
import { strings } from './strings';
import { castFeed, formatClock, splitCue, trackSpan, trackWindow } from './trackWindow';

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
  /** Extra controls above the player, such as a mix switcher. */
  actions?: HTMLElement;
}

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

/** A pre-mixed set on one page: now playing, up next and the track list, over the blurred cover. */
export class AutomixListPlugin
  extends Plugin<NMMusicPlayer, AutomixListOptions, AutomixListEvents> {
  static override readonly id: string = 'automix-list';
  static override readonly version: string = '0.4.0';
  static override readonly description: string = 'Now playing, up next and the track list of a pre-mixed set';

  private root = element('section', 'am');
  private backdrop = element('div', 'am-backdrop');
  private meta = element('p', 'am-meta');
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
  private volume = element('input', 'am-seek');
  private markBar = element('div', 'am-marks');
  private sheetButton = iconButton('am-sheetbtn', strings.tracklist, icons.list);
  private closeButton = iconButton('am-close', strings.close, icons.close);
  private castButton = iconButton('am-cast', strings.cast, icons.cast);
  private marks: Array<{
    start: number;
    end: number;
    mark: HTMLElement;
    fill: HTMLElement;
  }> = [];

  private list = element('ol', 'am-list');
  private rows: HTMLButtonElement[] = [];
  private known: ReadonlyArray<Chapter> = [];
  private current = -2;
  private shownDuration = -1;
  private scrubbing = false;

  override use(): void {
    this.build();
    this.opts.mount.append(this.root);

    this.on('time', () =>
      this.sync());

    this.on('seeked', () =>
      this.sync());

    // The length arrives with the audio's metadata, before any time event.
    this.on('duration', () =>
      this.sync());

    this.on('chapter', () =>
      this.sync());

    this.on('chapters', (payload) => {
      this.renderList(payload.chapters);
      this.sendFeed();
    });

    // While casting the cast-sender plugin forwards this level to the TV.
    this.on('volume', ({ level }) =>
      this.renderVolume(level));

    // The receiver drops its feed on a new load, so it goes out again after each one.
    this.on('mediaReady', () =>
      this.sendFeed());

    this.on('play', () =>
      this.renderToggle(true));

    this.on('pause', () =>
      this.renderToggle(false));

    this.on('ended', () =>
      this.renderToggle(false));

    this.on(CastSenderPlugin, 'cast:availability', ({ available }) => {
      this.castButton.hidden = !available;
    });

    this.on(CastSenderPlugin, 'cast:connected', ({ deviceName }) => {
      this.renderCast(deviceName);
      this.sendFeed();
    });

    this.on(CastSenderPlugin, 'cast:disconnected', () =>
      this.renderCast(null));

    this.renderList(this.player.chapters());
  }

  /** The player's cast-sender plugin, when the page added it. */
  private castSender(): CastSenderPlugin | undefined {
    return this.player.getPluginById<CastSenderPlugin>(CastSenderPlugin.id);
  }

  /** Hands the TV every track with its cover, so the cast view follows the mix by itself. */
  private sendFeed(): void {
    const sender = this.castSender();

    if (!sender?.isConnected() || this.known.length === 0) return;

    const { duration } = this.player.timeData();
    const entries = castFeed(this.known, this.opts.covers ?? {}, duration);

    sender.feed(entries);
  }

  private toggleCast(): void {
    const sender = this.castSender();

    if (!sender) return;

    if (sender.isConnected()) {
      sender.disconnect();

      return;
    }

    this.castButton.dataset['state'] = 'connecting';

    // A closed device picker rejects; the plugin reports it as cast:error.
    void sender.connect()
      .catch(() => undefined)
      .finally(() => delete this.castButton.dataset['state']);
  }

  private renderCast(device: string | null): void {
    this.castButton.setAttribute('aria-pressed', String(device !== null));

    this.castButton.setAttribute('aria-label', device === null
      ? strings.cast
      : `${strings.castingTo} ${device}`);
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
    const stage = element('div', 'am-stage');

    stage.append(this.playerCard(), this.trackPanel());
    this.root.append(this.backdrop);

    if (this.opts.actions) {
      this.root.append(this.opts.actions);
    }

    this.root.append(stage);
    this.setSheet(false);

    this.lifecycle.listen(this.sheetButton, 'click', () =>
      this.setSheet(true));

    this.lifecycle.listen(this.closeButton, 'click', () =>
      this.setSheet(false));

    this.lifecycle.listen(this.root, 'keydown', (event) => {
      if (event instanceof KeyboardEvent && event.key === 'Escape') {
        this.setSheet(false);
      }
    });

    this.lifecycle.listen(this.castButton, 'click', () =>
      this.toggleCast());

    this.lifecycle.listen(this.toggle, 'click', () =>
      void this.player.togglePlayback());

    this.lifecycle.listen(this.previous, 'click', () =>
      this.player.previousChapter());

    this.lifecycle.listen(this.next, 'click', () =>
      this.player.nextChapter());

    this.lifecycle.listen(this.list, 'click', (event) =>
      this.playTrack(event));

    this.lifecycle.listen(this.volume, 'input', () => {
      this.renderVolume(Number(this.volume.value));
      void this.player.volume(Number(this.volume.value));
    });

    this.lifecycle.listen(this.seek, 'input', () => {
      this.scrubbing = true;
      this.elapsed.textContent = formatClock(Number(this.seek.value));
    });

    this.lifecycle.listen(this.seek, 'change', () => {
      this.scrubbing = false;
      void this.player.time(Number(this.seek.value));
    });
  }

  /** The mix title, "N tracks • length" and the list of tracks. */
  private trackPanel(): HTMLElement {
    const panel = element('div', 'am-panel am-tracks');
    const head = element('header', 'am-head');

    head.append(
      this.closeButton,
      element('h1', 'am-headtitle', this.opts.title ?? strings.brand),
      element('p', 'am-headsub', this.opts.subtitle ?? ''),
      this.meta,
    );

    this.list.setAttribute('aria-label', strings.tracklist);
    panel.append(head, this.list);

    return panel;
  }

  /** Now playing with its controls, and up next with a countdown. */
  private playerCard(): HTMLElement {
    const card = element('div', 'am-panel am-player');
    const now = element('div', 'am-now');
    const nowText = element('div', 'am-text');
    const buttons = element('div', 'am-buttons');
    const progress = element('div', 'am-progress');
    const upNext = element('div', 'am-next');
    const nextText = element('div', 'am-text');
    const nextLabel = element('p', 'am-label', strings.upNext);

    const nowLine = element('div', 'am-nowline');

    nowText.append(this.nowTitle, this.nowArtist);
    // Hidden until the cast-sender plugin sees a device.
    this.castButton.hidden = true;
    this.castButton.setAttribute('aria-pressed', 'false');
    nowLine.append(nowText, this.castButton);

    now.append(this.nowCover, nowLine);
    buttons.append(this.previous, this.toggle, this.next);
    this.seek.type = 'range';
    this.seek.min = '0';
    this.seek.step = '1';
    this.seek.value = '0';
    this.seek.setAttribute('aria-label', strings.seek);
    this.elapsed.setAttribute('aria-label', strings.elapsed);
    this.total.setAttribute('aria-label', strings.total);
    const timeline = element('div', 'am-timeline');

    this.markBar.setAttribute('aria-hidden', 'true');
    timeline.append(this.markBar, this.seek);
    progress.append(timeline, this.elapsed, this.total);
    nextLabel.append(' ', this.nextIn);
    nextText.append(nextLabel, this.nextTitle, this.nextArtist);
    upNext.append(this.nextCover, nextText, this.sheetButton);
    card.setAttribute('aria-label', strings.nowPlaying);
    card.append(now, progress, buttons, this.volumeRow(), upNext);

    return card;
  }

  /** The volume slider (0-100), behind the NoMercy app's volume icon. */
  private volumeRow(): HTMLElement {
    const row = element('div', 'am-volume');
    const icon = element('span', 'am-volicon');

    // A fixed string from icons.ts, never user input.
    icon.innerHTML = icons.volume;
    this.volume.type = 'range';
    this.volume.min = '0';
    this.volume.max = '100';
    this.volume.step = '1';
    this.volume.setAttribute('aria-label', strings.volume);
    this.renderVolume(this.player.volume());
    row.append(icon, this.volume);

    return row;
  }

  private renderVolume(level: number): void {
    this.volume.value = String(level);
    this.volume.style.setProperty('--left', `${level}%`);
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
    const cover = element('span', 'am-cover');
    const text = element('span', 'am-text');
    const name = element('span', 'am-name', title);
    const by = element('span', 'am-by', artist);
    const position = String(index + 1);

    row.type = 'button';
    row.dataset['index'] = String(chapter.index);
    row.setAttribute('aria-label', `${strings.playTrack} ${position}: ${chapter.title}`);
    num.append(element('span', 'am-numtext', position), eqSpinner());
    this.fillCover(cover, chapter.title, true);
    text.append(name, by);
    row.append(num, cover, text, element('span', 'am-len'));

    return row;
  }

  private playTrack(event: Event): void {
    const row = event.target instanceof Element
      ? event.target.closest<HTMLElement>('.am-track')
      : null;

    if (!row) return;

    this.player.seekToChapter(Number(row.dataset['index']));
    void this.player.play();
    this.setSheet(false);
  }

  /** On a phone the track list is a sheet over the player; on a wide screen it is always shown. */
  private setSheet(open: boolean): void {
    this.root.dataset['sheet'] = open
      ? 'open'
      : 'closed';

    this.sheetButton.setAttribute('aria-expanded', String(open));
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

    this.current = -2;
    this.shownDuration = -1;
    this.sync();
  }

  private sync(): void {
    const { time, duration } = this.player.timeData();
    const chapters = this.known;
    const { current, next } = trackWindow(chapters, time);

    if (duration !== this.shownDuration) {
      this.renderMeta(chapters, duration);
    }

    if (!this.scrubbing) {
      this.syncSeek(time, duration);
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

    for (const mark of this.marks) {
      const share = (time - mark.start) / (mark.end - mark.start);

      mark.fill.style.transform = `scaleX(${Math.min(1, Math.max(0, share))})`;
    }
  }

  /** One segment per track on the seek bar, like the video player's chapter markers. */
  private renderMarks(chapters: ReadonlyArray<Chapter>, duration: number): void {
    const tracks = duration > 0
      ? chapters
      : [];

    this.marks = tracks.map((_chapter, index) => {
      const span = trackSpan(chapters, index, duration);
      const fill = element('span', 'am-mark-fill');
      const mark = element('span', 'am-mark');

      mark.style.left = `${(span.start / duration) * 100}%`;
      mark.style.width = `calc(${((span.end - span.start) / duration) * 100}% - 2px)`;
      mark.append(fill);

      return {
        ...span,
        mark,
        fill,
      };
    });

    this.markBar.replaceChildren(...this.marks.map((entry) => entry.mark));
  }

  /** "N tracks • length" in the header, and each row's length once the mix length is known. */
  private renderMeta(chapters: ReadonlyArray<Chapter>, duration: number): void {
    this.shownDuration = duration;
    this.total.textContent = formatClock(duration);
    this.renderMarks(chapters, duration);

    this.meta.textContent = duration > 0
      ? `${chapters.length} ${strings.tracks} • ${formatClock(duration)}`
      : `${chapters.length} ${strings.tracks}`;

    for (const [index, row] of this.rows.entries()) {
      const span = trackSpan(chapters, index, duration);
      const cell = row.querySelector('.am-len');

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

  private renderToggle(playing: boolean): void {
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
