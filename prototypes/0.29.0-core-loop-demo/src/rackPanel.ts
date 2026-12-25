/**
 * 🏬 A rack in words (racks.ts): what its panel says (rackUI.ts), bay by bay.
 *
 * Pure: strings in, HTML out. Pinned by rackPanel.test.ts.
 */

import { cargo } from './arms';
import type { Held } from './arms';
import { notDownWords, withThem } from './armsBar';
import type { NotDown } from './armsHere';
import { crateTitle } from './cratePanel';
import { CRATE_LIMIT } from './crates';
import type { Crate } from './crates';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelChip, panelLine, panelTitle } from './machinePanel';
import { oreTotal } from './ore';
import { BAYS } from './racks';

export interface RackState {
  /** What stands in it, by the number of the bay, those on top of it too: a crate, or null for
   *  one that nothing says whose it is. */
  crates: ReadonlyMap<number, Crate | null>;
  /** The player's key. */
  me: string;
  /** What the player has with them, and why they can't put it in, if so. */
  held: Held | null;
  why: NotDown | null;
  /** Why nothing came of the last button, if so. */
  refused: string;
}

const row = (name: string, says: string, chip: string): string => `<div style="display:flex; align-items:center; gap:10px; min-height:36px; font-size:11px; line-height:1.5;">
  <span style="flex:none; width:44px; color:#F0C060; font-weight:800;">${name}</span><span style="flex:1; min-width:0; overflow-wrap:anywhere; color:#b8a57a;">${says}</span>${chip}</div>`;

export function rackPanelHtml({ crates, me, held, why, refused }: RackState): string {
  const has = cargo(held)?.crate ? held : null;
  const free = (no: number): string => (!has ? panelChip('NEW CRATE', `new:${no}`) : why ? '' : panelChip('PUT IT HERE', `put:${no}`, undefined, '#2fe6a0'));
  const full = ([no, crate]: [number, Crate | null]): string => row(
    no < BAYS.length ? `BAY ${no + 1}` : 'ON TOP',
    crate ? `${esc(crateTitle(crate.label, me))}<br>${oreTotal(crate.ore) === 0 ? 'empty' : `${oreTotal(crate.ore)} / ${CRATE_LIMIT}`}` : 'A CRATE',
    panelChip('GO TO IT', `go:${no}`),
  );
  const all = [...crates].sort(([a], [b]) => a - b);
  return [
    panelTitle('🏬 RACK'),
    has ? panelLine(esc(withThem(has))) : panelLine('Four crates stand in it, and take no floor. Bring one in your arms or on a pallet jack, or put a new one in.'),
    has && why ? panelLine(notDownWords(why), PANEL_BAD) : '',
    ...BAYS.map((no) => (crates.has(no) ? full([no, crates.get(no)!]) : row(`BAY ${no + 1}`, 'free', free(no)))),
    ...all.filter(([no]) => no >= BAYS.length).map(full),
    refused ? panelLine(refused, PANEL_BAD) : '',
  ].join('');
}
