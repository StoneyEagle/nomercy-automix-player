import type { MusicPlaylistItem } from '@nomercy-entertainment/nomercy-music-player';
import { nmplayer } from '@nomercy-entertainment/nomercy-music-player';
import { AutomixListPlugin } from './automixListPlugin';
import { strings } from './strings';

interface MixItem extends MusicPlaylistItem {
  tracks: Array<{ kind: 'chapters'; file: string }>;
}

const params = new URLSearchParams(location.search);
const source = params.get('set') ?? './set.mp3';
const chapters = params.get('chapters') ?? './set.vtt';
const mount = document.getElementById('automix');

if (mount) {
  document.title = strings.pageTitle;

  const player = nmplayer<MixItem>('automix-audio')
    .addPlugin(AutomixListPlugin, { mount })
    .setup({
      // Plain <audio>: a mix on a host without CORS headers must still play.
      backend: 'audio-element',
      playlist: [{
        id: 'mix',
        name: strings.pageTitle,
        url: source,
        tracks: [{ kind: 'chapters', file: chapters }],
      }],
    });

  player.on('ready', () => {
    player.item(0, { autoplay: false });
  });
}
