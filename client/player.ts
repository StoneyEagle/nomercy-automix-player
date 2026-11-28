import type { MusicPlaylistItem } from '@nomercy-entertainment/nomercy-music-player';
import { nmplayer } from '@nomercy-entertainment/nomercy-music-player';
import { AutomixKeyHandlerPlugin } from './automixKeys';
import { AutomixListPlugin } from './automixListPlugin';
import { AutomixMediaSessionPlugin } from './automixMediaSession';
import type { Covers, Mix } from './mixes';
import { loadJson, pickMix } from './mixes';
import { strings } from './strings';

interface MixItem extends MusicPlaylistItem {
  tracks: Array<{ kind: 'chapters'; file: string }>;
}

const MIXES_FILE = './mixes.json';

/** The mix switcher in the page header: one link per mix, the playing one marked. */
function renderSwitcher(nav: HTMLElement, mixes: ReadonlyArray<Mix>, playing: Mix): void {
  nav.setAttribute('aria-label', strings.mixes);

  nav.replaceChildren(...mixes.map((mix) => {
    const link = document.createElement('a');

    link.className = 'am-mixlink';
    link.href = `?mix=${encodeURIComponent(mix.id)}`;
    link.textContent = mix.subtitle || mix.title;

    if (mix.id === playing.id) {
      link.setAttribute('aria-current', 'page');
    }

    return link;
  }));
}

async function start(mount: HTMLElement): Promise<void> {
  const mixes = await loadJson<Mix[]>(MIXES_FILE, []);
  const mix = pickMix(mixes, new URLSearchParams(location.search), location.href);

  if (!mix) {
    mount.textContent = strings.noMixes;

    return;
  }

  const covers = mix.covers
    ? await loadJson<Covers>(mix.covers, {})
    : {};

  document.title = mix.title
    ? `${mix.title} · ${strings.brand}`
    : strings.brand;

  const title = document.getElementById('automix-title');
  const subtitle = document.getElementById('automix-subtitle');
  const nav = document.getElementById('automix-mixes');

  if (title) {
    title.textContent = mix.title || strings.brand;
  }

  if (subtitle) {
    subtitle.textContent = mix.subtitle;
  }

  if (nav && mixes.length > 1) {
    renderSwitcher(nav, mixes, mix);
  }

  const player = nmplayer<MixItem>('automix-audio')
    .addPlugin(AutomixListPlugin, {
      mount,
      covers,
      album: mix.title || strings.brand,
    })
    .addPlugin(AutomixKeyHandlerPlugin)
    .addPlugin(AutomixMediaSessionPlugin)
    .setup({
      // Plain <audio>: a mix on a host without CORS headers must still play.
      backend: 'audio-element',
      playlist: [{
        id: mix.id,
        name: mix.title || strings.brand,
        url: mix.set,
        tracks: [{ kind: 'chapters', file: mix.chapters }],
      }],
    });

  player.on('ready', () => {
    player.item(0, { autoplay: false });
  });
}

const mount = document.getElementById('automix');

if (mount) {
  void start(mount);
}
