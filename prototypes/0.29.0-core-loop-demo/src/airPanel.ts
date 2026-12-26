/**
 * 🫧 Air in words: the wall computer's AIR lines and its warning, 🌫️ and its line on
 * the CO₂.
 *
 * Dorkmo (2026-12-24): "Yes let's just have an air low warning". It is where
 * LOW POWER is (powerPanel.ts), and nowhere else.
 *
 * Pure: strings in, HTML out. Pinned by airPanel.test.ts.
 */

import { wholeCo2 } from './co2';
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

/** What would help. What one of the two machines does for more players than the other does
 *  nothing. */
const HELPS = {
  scrubs: 'The machines make oxygen for more players than the air scrubbers take the carbon of, and that alone does nothing for the air: add a scrubber.',
  oxygen: 'The air scrubbers take the carbon of more players than the machines make oxygen for, and that alone does nothing for the air: add an electrolysis machine.',
  both: 'An electrolysis machine and an air scrubber together give air for 4 more, small ones for 2, and full-size ones for 8, in whichever module they stand, and a plant rack for 1 more.',
};

/** 🌫️ The line on the CO₂ of a station or a ship that has a tank for it. */
function co2Row({ players: aboard, co2 }: AirHere): string {
  if (!co2) return '';
  const { held, hold, scrubs, rate } = co2;
  const units = (n: number): string => wholeCo2(n).toLocaleString('en-US');
  const who = scrubs < aboard ? `${scrubs} of the ${aboard} aboard breathe` : aboard === 1 ? 'the one player aboard breathes' : `the ${aboard} players aboard breathe`;
  const fills = rate > 0
    ? `The air scrubbers put in what ${who} out: ${units(rate)} an hour`
    : held >= hold ? 'No more goes in' : 'An air scrubber fills them with what the players aboard breathe out, and there is none';
  return panelRow('CO₂', `${units(held)} of ${units(hold)} is in the tanks. ${fills}.`);
}

/** The wall computer's lines on the air, over those on the power. */
export function airSectionHtml(air: AirHere | null): string {
  if (!air) return '';
  const who = air.modules === 1 ? `${are(air.players)} here` : `${are(air.players)} aboard, ${air.here} in this module`;
  const line = panelRow('AIR', `for ${players(air.enoughFor)}, ${who}. ${sources(air)}.${air.lack === 0 && air.scarcer ? ` ${HELPS[air.scarcer]}` : ''}`) + co2Row(air);
  if (air.lack === 0) return line;
  return panelWarning(AIR_LOW, `Nobody is harmed. With ${air.lack} too many aboard, life support works harder: it takes ${
    kw(air.takes)} more for the crowd, and gets that before anything else does. ${HELPS[air.scarcer ?? 'both']}`) + line;
}

/** What the wall computer's own screen, seen across the room, has of it. */
export function screenAir(air: AirHere | null): ScreenLine | undefined {
  return air ? { low: air.lack > 0, text: `FOR ${air.enoughFor}, ${air.players} ABOARD` } : undefined;
}
