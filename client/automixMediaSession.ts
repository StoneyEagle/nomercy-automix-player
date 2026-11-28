import { MediaSessionPlugin } from '@nomercy-entertainment/nomercy-music-player/plugins/media-session';

type TrackAction = 'previoustrack' | 'nexttrack';

/** Lock screen and media keys: previous/next move through the tracks of the one mix file. */
export class AutomixMediaSessionPlugin extends MediaSessionPlugin {
  private owned: TrackAction[] = [];

  // The base class keeps registerAction private (player-web 2.9.x), so these two are set and cleared here.
  protected override addNavigationActions(): void {
    this.handle('previoustrack', () => {
      this.player.previousChapter();
    });

    this.handle('nexttrack', () => {
      this.player.nextChapter();
    });
  }

  override dispose(): void {
    for (const action of this.owned) {
      this.handle(action, null);
    }

    this.owned = [];
    super.dispose();
  }

  private handle(action: TrackAction, handler: (() => void) | null): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      navigator.mediaSession.setActionHandler(action, handler);

      if (handler) {
        this.owned.push(action);
      }
    } catch {
      // A browser without this action rejects it; the on-page buttons still work.
    }
  }
}
