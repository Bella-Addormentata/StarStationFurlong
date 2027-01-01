/**
 * 🖼️ At a poster on a wall, 🗓️ a calendar, 📰 a newspaper or 📜 a diploma: the player looks at it from close by, and can take it down.
 *
 * What it says is posterPanel.ts's, and postersHere.ts does it. Pinned by postersHere.test.ts.
 */

import { sheetIn } from './books';
import { me } from './cratesHere';
import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { signedHow } from './diplomasHere';
import { downRefusal, posterAwayWords, posterPanelHtml } from './posterPanel';
import { sheetImage } from './posterPaint';
import { posterAt, takeDown } from './postersHere';

/** On a screen no wider than that the panel is before the poster, px. */
const NARROW = 700;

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
      const image = at?.kind && window.innerWidth < NARROW ? sheetImage(at.kind, 252) : '';
      const poster = at?.kind ? sheetIn(at.kind) : null;
      return posterPanelHtml({ crate: at?.crate ?? null, poster, signed: poster ? signedHow(poster) : undefined, image, me: me().key, edits: editsRoom(), refused, now: Date.now() });
    },
    async press(what) {
      if (what !== 'down') return;
      const by = posterAt(itemId)?.crate.label.by;
      const why = await takeDown(itemId, editsRoom());
      refused = why ? downRefusal(why) : '';
      if (!why) done(!by || by.key === me().key ? '🖼️ You have it in your pack again.' : posterAwayWords(by.name));
    },
  });
}
