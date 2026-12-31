/**
 * 🖼️ At a poster on a wall: the player looks at it from close by, and can take it down.
 *
 * What it says is posterPanel.ts's, and postersHere.ts does it. Pinned by postersHere.test.ts.
 */

import { posterIn } from './books';
import { me } from './cratesHere';
import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { downRefusal, posterPanelHtml } from './posterPanel';
import { posterAt, takeDown } from './postersHere';

export interface PosterUIDeps {
  itemId: string;
  editsRoom(): boolean;
  /** It is gone from there: say this. */
  done(text: string): void;
}

export function createPosterUI({ itemId, editsRoom, done }: PosterUIDeps): DeviceUI {
  let refused = '';
  return createMachinePanel({
    id: 'device-poster',
    html() {
      const at = posterAt(itemId);
      return posterPanelHtml({ crate: at?.crate ?? null, poster: at?.kind ? posterIn(at.kind) : null, me: me().key, edits: editsRoom(), refused });
    },
    async press(what) {
      if (what !== 'down') return;
      const mine = posterAt(itemId)?.crate.label.by.key === me().key;
      const why = await takeDown(itemId, editsRoom());
      refused = why ? downRefusal(why) : '';
      if (!why) done(mine ? '🖼️ You have it in your pack again.' : '🖼️ It is off the wall, and waits for whose it is.');
    },
  });
}
