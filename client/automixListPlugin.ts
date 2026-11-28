import type { Chapter } from '@nomercy-entertainment/nomercy-player-core';
import type { NMMusicPlayer } from '@nomercy-entertainment/nomercy-music-player';
import { Plugin } from '@nomercy-entertainment/nomercy-player-core';
import { strings } from './strings';
import { formatClock, splitCue, trackWindow } from './trackWindow';

/** Options for {@link AutomixListPlugin}. */
export interface AutomixListOptions {
  /** The element the track list, the cards and the controls render into. */
  mount: HTMLElement;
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

/**
 * Lists the chapters of one long mix as tracks, shows the current and the
 * upcoming one, and gives play/pause and a seek bar. Redraws on the player's
 * `time`, `chapters`, `seeked`, `play` and `pause` events only.
 */
export class AutomixListPlugin
  extends Plugin<NMMusicPlayer, AutomixListOptions, AutomixListEvents> {
  static override readonly id: string = 'automix-list';
  static override readonly version: string = '0.1.0';
  static override readonly description: string = 'Track list, now playing and up next for a mix';

  private root = element('section', 'am');
  private nowTitle = element('p', 'am-title');
  private nowArtist = element('p', 'am-artist');
  private nextTitle = element('p', 'am-title');
  private nextArtist = element('p', 'am-artist');
  private toggle = element('button', 'am-toggle');
  private elapsed = element('span', 'am-clock');
  private total = element('span', 'am-clock');
  private seek = element('input', 'am-seek');
  private list = element('ol', 'am-list');
  private rows: HTMLButtonElement[] = [];
  private known: ReadonlyArray<Chapter> = [];
  private current = -2;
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
    this.root.setAttribute('aria-label', strings.tracklist);

    const cards = element('div', 'am-cards');

    cards.append(
      this.card('am-now', strings.nowPlaying, this.nowTitle, this.nowArtist),
      this.card('am-next', strings.upNext, this.nextTitle, this.nextArtist),
    );

    this.toggle.type = 'button';
    this.toggle.setAttribute('aria-label', strings.play);
    this.toggle.dataset['state'] = 'paused';

    this.elapsed.setAttribute('aria-label', strings.elapsed);
    this.total.setAttribute('aria-label', strings.total);
    this.seek.type = 'range';
    this.seek.min = '0';
    this.seek.step = '1';
    this.seek.value = '0';
    this.seek.setAttribute('aria-label', strings.seek);

    const controls = element('div', 'am-controls');

    controls.append(this.toggle, this.elapsed, this.seek, this.total);
    this.list.setAttribute('aria-label', strings.tracklist);
    this.root.append(cards, controls, this.list);

    this.lifecycle.listen(this.toggle, 'click', () =>
      void this.player.togglePlayback());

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

  private card(
    className: string,
    label: string,
    title: HTMLElement,
    artist: HTMLElement,
  ): HTMLElement {
    const card = element('div', `am-card ${className}`);

    card.append(element('p', 'am-label', label), title, artist);

    return card;
  }

  private trackRow(chapter: Chapter, index: number): HTMLButtonElement {
    const { artist, title } = splitCue(chapter.title);
    const row = element('button', 'am-track');
    const label = `${strings.playTrack} ${index + 1}: ${chapter.title}`;
    const cells = [String(index + 1), title, artist, formatClock(chapter.start)];
    const classes = ['am-num', 'am-name', 'am-by', 'am-at'];

    row.type = 'button';
    row.dataset['index'] = String(index);
    row.setAttribute('aria-label', label);
    row.append(...cells.map((text, cell) => element('span', classes[cell] ?? '', text)));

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

  private renderList(chapters: ReadonlyArray<Chapter>): void {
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

    if (current === this.current) return;

    this.current = current;
    this.renderCards(chapters, current, next);

    for (const [index, row] of this.rows.entries()) {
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
    this.elapsed.textContent = formatClock(time);
  }

  private renderCards(chapters: ReadonlyArray<Chapter>, current: number, next: number): void {
    const now = splitCue(chapters[current]?.title ?? '');
    const upcoming = splitCue(chapters[next]?.title ?? '');

    this.root.dataset['empty'] = String(chapters.length === 0);

    this.nowTitle.textContent = current < 0
      ? strings.nothingPlaying
      : now.title;

    this.nowArtist.textContent = now.artist;

    this.nextTitle.textContent = next < 0
      ? strings.nothingNext
      : upcoming.title;

    this.nextArtist.textContent = upcoming.artist;
  }

  private renderToggle(playing: boolean): void {
    this.toggle.dataset['state'] = playing
      ? 'playing'
      : 'paused';

    this.toggle.setAttribute('aria-label', playing
      ? strings.pause
      : strings.play);
  }
}
