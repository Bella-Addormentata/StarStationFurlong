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
const are = (n: number): string => `${n} ${n === 1 ? 'is' : 'are'}`;

/** Where the air comes from. */
function sources({ modules, builtIn, plants, machines, enoughFor }: AirHere): string {
  const dock = enoughFor - builtIn - plants - machines;
  return [
    modules === 1 ? `The module comes with air for ${builtIn}` : `The ${modules} modules that share it come with air for ${builtIn}`,
    ...(plants > 0 ? [`the plants make it for ${plants} more`] : []),
    ...(machines > 0 ? [`the machines make it for ${machines} more`] : []),
    ...(dock > 0 ? [`air for ${dock} comes over a dock`] : []),
    ...(dock < 0 ? [`air for ${-dock} goes out over a dock`] : []),
  ].join(', ');
}

/** What would help. One of the two machines without the other does nothing. */
const HELPS = {
  scrubs: 'There is an electrolysis machine with no air scrubber to go with it, and alone it does nothing for the air: add a scrubber.',
  oxygen: 'There is an air scrubber with no electrolysis machine to go with it, and alone it does nothing: add one.',
  both: 'An electrolysis machine and an air scrubber together give air for 4 more, in whichever module they stand, and a plant rack for 1 more.',
};

/** The wall computer's lines on the air, over those on the power. */
export function airSectionHtml(air: AirHere | null): string {
  if (!air) return '';
  const who = air.modules === 1 ? `${are(air.players)} here` : `${are(air.players)} aboard, ${air.here} in this module`;
  const line = panelRow('AIR', `for ${players(air.enoughFor)}, ${who}. ${sources(air)}.${air.lack === 0 && air.scarcer ? ` ${HELPS[air.scarcer]}` : ''}`);
  if (air.lack === 0) return line;
  return panelWarning(AIR_LOW, `Nobody is harmed. With ${air.lack} too many aboard, life support works harder: it takes ${
    kw(air.takes)} more for the crowd, and gets that before anything else does. ${HELPS[air.scarcer ?? 'both']}`) + line;
}

/** What the wall computer's own screen, seen across the room, has of it. */
export function screenAir(air: AirHere | null): ScreenLine | undefined {
  return air ? { low: air.lack > 0, text: `FOR ${air.enoughFor}, ${air.players} ABOARD` } : undefined;
}
