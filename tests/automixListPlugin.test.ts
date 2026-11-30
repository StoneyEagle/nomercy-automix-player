import type { Chapter } from '@nomercy-entertainment/nomercy-player-core';
import type { TimeState } from '@nomercy-entertainment/nomercy-player-core';
import { StubPlayer } from '@nomercy-entertainment/nomercy-player-core/testing';
import { describePlugin } from '@nomercy-entertainment/nomercy-player-core/testing';
import { expect, it } from 'vitest';
import { AutomixListPlugin } from '../client/automixListPlugin';
import { strings } from '../client/strings';

const chapters: Chapter[] = [
  {
    index: 0,
    start: 0,
    end: 40,
    title: 'Artist One – First',
  },
  {
    index: 1,
    start: 40,
    end: 80,
    title: 'Artist Two – Second',
  },
  {
    index: 2,
    start: 80,
    end: 120,
    title: 'Artist Three – Third',
  },
];

/** The part of the player's cast-sender plugin the cast button uses. */
class FakeCastSender {
  connects = 0;
  disconnects = 0;
  connected = false;

  isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<void> {
    this.connects++;
  }

  disconnect(): void {
    this.disconnects++;
  }
}

class MixPlayer extends StubPlayer {
  at = 0;
  length = 120;
  list: Chapter[] = chapters;
  sought: number[] = [];
  castSender = new FakeCastSender();

  override getPluginById<P extends object = object>(id: string): P | undefined {
    return id === 'cast-sender'
      ? this.castSender as unknown as P
      : undefined;
  }

  override chapters(): ReadonlyArray<Chapter> {
    return this.list;
  }

  override timeData(): TimeState {
    return {
      time: this.at,
      position: this.at,
      duration: this.length,
      buffered: 0,
      remaining: this.length - this.at,
      percentage: 0,
    };
  }

  override seekToChapter(index: number): void {
    this.sought.push(index);
    this.at = this.list[index]?.start ?? 0;
  }
}

const mount = document.createElement('div');

describePlugin(AutomixListPlugin, (ctx) => {
  const mix = (): MixPlayer => {
    if (!(ctx.player instanceof MixPlayer))
      throw new Error('MixPlayer expected');

    return ctx.player;
  };

  const rows = (): HTMLElement[] => [...mount.querySelectorAll<HTMLElement>('.am-track')];
  const names = (): string[] => [...mount.querySelectorAll('.am-title')].map((el) => el.textContent ?? '');

  it('lists every chapter as a track', () => {
    expect(rows()).toHaveLength(3);
  });

  it('marks the current track and moves the mark on time', () => {
    mix().at = 5;
    mix().emit('time', mix().timeData());
    expect(rows().map((row) => row.getAttribute('aria-current'))).toEqual(['true', null, null]);
    expect(names()).toEqual(['First', 'Second']);

    mix().at = 45;
    mix().emit('time', mix().timeData());
    expect(rows().map((row) => row.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    expect(names()).toEqual(['Second', 'Third']);
  });

  it('seeks to the chapter when a track is clicked', () => {
    rows()[2]?.click();
    expect(mix().sought).toEqual([2]);
  });

  it('sets the volume from the slider and follows a volume change from elsewhere', () => {
    const slider = mount.querySelector<HTMLInputElement>('.am-volume input')!;

    expect(slider.getAttribute('aria-label')).toBe(strings.volume);
    slider.value = '35';
    slider.dispatchEvent(new Event('input'));
    expect(mix().volume()).toBe(35);

    mix().emit('volume', { level: 70 });
    expect(slider.value).toBe('70');
  });

  it('labels the controls', () => {
    expect(mount.querySelector('.am-toggle')?.getAttribute('aria-label')).toBe(strings.play);
  });

  it('fills the list from the chapters event payload', () => {
    mix().list = [];
    mix().emit('chapters', { chapters });
    expect(rows()).toHaveLength(3);
  });

  it('shows the cover of the current track and a countdown to the next', () => {
    mix().at = 50;
    mix().emit('time', mix().timeData());
    expect(mount.querySelector<HTMLImageElement>('.am-now .am-cover img')?.src).toBe('https://img.example.org/second.jpg');
    expect(mount.querySelector('.am-next .am-in')?.textContent).toBe(`${strings.inTime} 0:30`);
  });

  it('dims the tracks already played', () => {
    mix().at = 85;
    mix().emit('time', mix().timeData());
    expect(rows().map((row) => row.dataset['played'] === 'true')).toEqual([true, true, false]);
  });

  it('heads the track list with the mix title, track count and length', () => {
    mix().emit('time', mix().timeData());
    expect(mount.querySelector('.am-tracks .am-headtitle')?.textContent).toBe('Test mix');
    expect(mount.querySelector('.am-tracks .am-meta')?.textContent).toBe(`3 ${strings.tracks} • 2:00`);
  });

  it('marks every track on the seek bar and fills the marks up to the time', () => {
    mix().at = 60;
    mix().emit('time', mix().timeData());

    const marks = [...mount.querySelectorAll<HTMLElement>('.am-mark')];
    const fills = marks.map((mark) => mark.querySelector<HTMLElement>('.am-mark-fill')?.style.transform);

    const lefts = marks.map((mark) => Number.parseFloat(mark.style.left));

    expect(lefts.map(Math.round)).toEqual([0, 33, 67]);
    expect(fills).toEqual(['scaleX(1)', 'scaleX(0.5)', 'scaleX(0)']);
  });

  it('draws the marks and the length as soon as the length is known, before play', () => {
    mix().length = 0;
    mix().emit('chapters', { chapters });
    expect(mount.querySelectorAll('.am-mark')).toHaveLength(0);
    mix().length = 120;
    mix().emit('duration', { duration: 120 });
    expect(mount.querySelectorAll('.am-mark')).toHaveLength(3);
    expect(mount.querySelector('.am-tracks .am-meta')?.textContent).toBe(`3 ${strings.tracks} • 2:00`);
  });

  it('opens the track list as a sheet and closes it when a track is picked', () => {
    const root = mount.querySelector<HTMLElement>('.am');

    mount.querySelector<HTMLButtonElement>('.am-sheetbtn')?.click();
    expect(root?.dataset['sheet']).toBe('open');
    rows()[1]?.click();
    expect(root?.dataset['sheet']).toBe('closed');
    mount.querySelector<HTMLButtonElement>('.am-sheetbtn')?.click();
    mount.querySelector<HTMLButtonElement>('.am-close')?.click();
    expect(root?.dataset['sheet']).toBe('closed');
  });

  it('puts the cover of the track playing now behind the page', () => {
    mix().at = 50;
    mix().emit('time', mix().timeData());
    expect(mount.querySelector<HTMLElement>('.am-backdrop')?.style.backgroundImage).toContain('second.jpg');
  });

  it('leaves the player\'s gap fillers out and seeks by the player\'s own index', () => {
    const filler: Chapter = {
      index: 0,
      start: 0,
      end: 5,
      title: 'Chapter',
      synthetic: true,
    };
    const shifted = chapters.map((chapter) => ({ ...chapter, index: chapter.index + 1 }));

    mix().list = [filler, ...shifted];
    mix().emit('chapters', { chapters: mix().list });
    expect(rows()).toHaveLength(3);
    rows()[0]?.click();
    expect(mix().sought.at(-1)).toBe(1);
  });

  it('shows the cast button while the cast-sender plugin sees a device, and casts on click', () => {
    const button = (): HTMLButtonElement | null => mount.querySelector<HTMLButtonElement>('.am-cast');

    expect(button()?.hidden).toBe(true);
    mix().emit('plugin:cast-sender:cast:availability', { available: true });
    expect(button()?.hidden).toBe(false);
    button()?.click();
    expect(mix().castSender.connects).toBe(1);
  });

  it('names the TV while casting and stops the cast on a second click', () => {
    const button = (): HTMLButtonElement | null => mount.querySelector<HTMLButtonElement>('.am-cast');

    mix().emit('plugin:cast-sender:cast:availability', { available: true });
    mix().castSender.connected = true;
    mix().emit('plugin:cast-sender:cast:connected', { deviceName: 'Living room TV' });
    expect(button()?.getAttribute('aria-pressed')).toBe('true');
    expect(button()?.getAttribute('aria-label')).toBe(`${strings.castingTo} Living room TV`);
    button()?.click();
    expect(mix().castSender.disconnects).toBe(1);
    mix().castSender.connected = false;
    mix().emit('plugin:cast-sender:cast:disconnected');
    expect(button()?.getAttribute('aria-pressed')).toBe('false');
    expect(button()?.getAttribute('aria-label')).toBe(strings.cast);
  });

  it('says so when the mix has no track list', () => {
    mix().list = [];
    mix().emit('chapters', { chapters: [] });
    expect(mount.querySelector('.am-empty')?.textContent).toBe(strings.noTracks);
  });
}, {
  opts: {
    mount,
    title: 'Test mix',
    subtitle: 'One',
    covers: { 'Artist Two – Second': 'https://img.example.org/second.jpg' },
  },
  createPlayer: () => new MixPlayer(),
});

it('removes its elements on dispose', () => {
  expect(mount.children).toHaveLength(0);
});
