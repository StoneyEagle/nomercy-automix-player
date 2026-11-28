import type { MusicPlaylistItem } from '@nomercy-entertainment/nomercy-music-player';
import { nmplayer } from '@nomercy-entertainment/nomercy-music-player';
import { AudioElementBackend } from '@nomercy-entertainment/nomercy-music-player/adapters/audio-backend';
import { AutomixKeyHandlerPlugin } from './automixKeys';
import { AutomixListPlugin } from './automixListPlugin';
import { AutomixMediaSessionPlugin } from './automixMediaSession';
import { CastBackend } from './castBackend';
import { startCast } from './castLink';
import type { Covers, Mix } from './mixes';
import { loadJson, pickMix } from './mixes';
import { strings } from './strings';
import { trackWindow } from './trackWindow';

interface MixItem extends MusicPlaylistItem {
  tracks: Array<{ kind: 'chapters'; file: string }>;
}

const MIXES_FILE = './mixes.json';

/** The element in index.html that holds the player's <audio>. */
const AUDIO_HOST = 'automix-audio';

/** The mix switcher for the control row: one link per mix, the playing one marked. */
function mixSwitcher(mixes: ReadonlyArray<Mix>, playing: Mix): HTMLElement {
  const nav = document.createElement('nav');

  nav.className = 'am-mixes';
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

  return nav;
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

  // Plain <audio>: a mix on a host without CORS headers must still play.
  // Wrapped so a cast can take over play, pause, seek and the clock.
  const audioHost = document.getElementById(AUDIO_HOST) ?? undefined;
  const backend = new CastBackend(new AudioElementBackend(audioHost));
  const player = nmplayer<MixItem>(AUDIO_HOST);

  const cast = startCast(backend, () => {
    const chapters = player.chapters();
    const { current } = trackWindow(chapters, player.time());
    const cue = chapters[current]?.title;

    return {
      title: mix.title || strings.brand,
      artist: mix.subtitle,
      album: strings.brand,
      ...(cue && covers[cue]
        ? { image: covers[cue] }
        : {}),
    };
  });

  player
    .addPlugin(AutomixListPlugin, {
      mount,
      covers,
      title: mix.title || strings.brand,
      subtitle: mix.subtitle,
      ...(mixes.length > 1
        ? { actions: mixSwitcher(mixes, mix) }
        : {}),
      ...(cast
        ? { cast }
        : {}),
    })
    .addPlugin(AutomixKeyHandlerPlugin)
    .addPlugin(AutomixMediaSessionPlugin)
    .setup({
      backend: 'audio-element',
      backendFactory: () => backend,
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
