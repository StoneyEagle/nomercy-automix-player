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

class MixPlayer extends StubPlayer {
  at = 0;
  list: Chapter[] = chapters;
  sought: number[] = [];

  override chapters(): ReadonlyArray<Chapter> {
    return this.list;
  }

  override timeData(): TimeState {
    return {
      time: this.at,
      position: this.at,
      duration: 120,
      buffered: 0,
      remaining: 120 - this.at,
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

  it('labels the controls', () => {
    expect(mount.querySelector('.am-toggle')?.getAttribute('aria-label')).toBe(strings.play);
  });

  it('fills the list from the chapters event payload', () => {
    mix().list = [];
    mix().emit('chapters', { chapters });
    expect(rows()).toHaveLength(3);
  });

  it('says so when the mix has no track list', () => {
    mix().list = [];
    mix().emit('chapters', { chapters: [] });
    expect(mount.querySelector('.am-empty')?.textContent).toBe(strings.noTracks);
  });
}, { opts: { mount }, createPlayer: () => new MixPlayer() });

it('removes its elements on dispose', () => {
  expect(mount.children).toHaveLength(0);
});
