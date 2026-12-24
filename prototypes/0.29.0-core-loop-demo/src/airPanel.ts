/**
 * 🫧 Air in words: the wall computer's AIR lines and its warning.
 *
 * Dorkmo (2026-12-24): "Yes let's just have an air low warning". It is where
 * LOW POWER is (powerPanel.ts), and nowhere else.
 *
 * Pure: strings in, HTML out. Pinned by airPanel.test.ts.
 */

import { kw } from './power';
import { panelRow, panelWarning, type ScreenLine } from './powerPanel';
import type { AirHere } from './stationAir';

export const AIR_LOW = 'AIR LOW';

const players = (n: number): string => `${n} player${n === 1 ? '' : 's'}`;

/** What would help. One of the two machines without the other does nothing. */
function helps({ oxygen, scrubs }: AirHere): string {
  if (oxygen > scrubs) return 'Your electrolysis machine needs an air scrubber to go with it.';
  if (scrubs > oxygen) return 'Your air scrubber needs an electrolysis machine to go with it.';
  return 'An electrolysis machine and an air scrubber together give air for 4 more, wherever on the station they stand.';
}

/** The wall computer's lines on the air, over those on the power. */
export function airSectionHtml(air: AirHere | null): string {
  if (!air) return '';
  // What is left of the machines' for this module, over a dock maybe.
  const more = air.enoughFor - air.builtIn;
  const line = panelRow('AIR', `for ${players(air.enoughFor)}, ${air.players} ${air.players === 1 ? 'is' : 'are'} here. The module itself has air for ${air.builtIn}${
    more > 0 ? `, the machines for ${more} more` : ''}.`);
  if (air.lack === 0) return line;
  return panelWarning(AIR_LOW, `Nobody is harmed: for the ${air.lack} too many, life support works harder. It takes ${
    kw(air.takes)} more and gets that before anything else does. ${helps(air)}`) + line;
}

/** What the wall computer's own screen, seen across the room, has of it. */
export function screenAir(air: AirHere | null): ScreenLine | undefined {
  return air ? { low: air.lack > 0, text: `FOR ${air.enoughFor}, ${air.players} HERE` } : undefined;
}
