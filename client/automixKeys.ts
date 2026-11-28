import { KeyHandlerPlugin } from '@nomercy-entertainment/nomercy-music-player/plugins/key-handler';

/** The music keys, with next/previous moving through the tracks of the one mix file. */
export class AutomixKeyHandlerPlugin extends KeyHandlerPlugin {
  protected override addMediaKeys(): void {
    super.addMediaKeys();

    for (const key of ['n', 'MediaTrackNext']) {
      this.bind(key, () => {
        this.player.nextChapter();
      });
    }

    for (const key of ['p', 'MediaTrackPrevious']) {
      this.bind(key, () => {
        this.player.previousChapter();
      });
    }

    // One file: repeat and shuffle have nothing to work on.
    this.unbind('r');
    this.unbind('s');
  }
}
