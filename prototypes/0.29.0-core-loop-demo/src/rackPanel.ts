/**
 * 🏬 A rack in words (racks.ts): what its panel says (rackUI.ts), bay by bay; what went in and
 * out of it, and, to who may edit the room, who else may use its racks and what share of that is
 * for the room (warehouse.ts).
 *
 * Pure: strings in, HTML out. Pinned by rackPanel.test.ts.
 */

import { cargo } from './arms';
import type { Held } from './arms';
import { notDownWords, withThem } from './armsBar';
import type { NotDown } from './armsHere';
import { crateTitle, letting } from './cratePanel';
import { isPile, limitOf } from './crates';
import type { Crate, CrateLabel, Named } from './crates';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { noteAge } from './noteAge';
import { oreList, oreTotal, rollsIn } from './ore';
import type { OreCount } from './ore';
import { BAYS, RACK, rackFor } from './racks';
import { didWords } from './storesPanel';
import { NOT_FOR_YOU, SHARES, dueWords, shareWords } from './warehouse';
import type { Line, Share } from './warehouse';
import { rollInfo, type RollKind } from './rollKinds';
import { rollChip, rollPicture } from './rollPanel';

/** What it shows: its bays, what went in and out, or what holds for the racks of this room. */
export type RackPage = 'bays' | 'log' | 'rules';

/** Something that a player did there, with what it says on the crate by now. */
export interface LogLine extends Line {
  by: Named;
  label: CrateLabel | null;
}

export interface RackState {
  page: RackPage;
  /** What stands in it, by the number of the bay, those on top of it too: a crate, or null for
   *  one that nothing says whose it is. */
  crates: ReadonlyMap<number, Crate | null>;
  /** The player's key. */
  me: string;
  /** What the player has with them, why they can't put it in, if so, how many units of it would be
   *  for the room, and all that they are told of that, for the button (armsHere.ts quoteFor). */
  held: Held | null;
  why: NotDown | null;
  due: number;
  quote: string;
  /** May they put anything in? */
  uses: boolean;
  /** May they edit the room? They say who else puts something in, out of these `people`, and
   *  for which share, and they take out what the room `got` of it, if they have room for it. */
  edits: boolean;
  /** 🤖 Is it marked OUT? */
  out: boolean;
  who: CrateLabel['opens'];
  share: Share;
  people: readonly Named[];
  got: OreCount;
  fits: boolean;
  /** What went in and out, the newest first. */
  log: readonly LogLine[];
  now: number;
  /** 🧶 The rolls of fabric that they have with them, the one that goes in at a press first. */
  rolls: readonly RollKind[];
  /** Why nothing came of the last button, if so. */
  refused: string;
}

const bayName = (no: number): string => (no < BAYS.length ? `BAY ${no + 1}` : 'ON TOP');

const row = (name: string, says: string, chip: string): string => `<div style="display:flex; align-items:center; gap:10px; min-height:36px; font-size:11px; line-height:1.5;">
  <span style="flex:none; width:44px; color:#F0C060; font-weight:800;">${name}</span><span style="flex:1; min-width:0; overflow-wrap:anywhere; color:#b8a57a;">${says}</span><span style="flex:none; display:flex; flex-direction:column; align-items:stretch; gap:4px;">${chip}</span></div>`;

/** 🧶 What lies on a pile: a small picture for each kind. */
const onIt = ({ ore }: Crate): string => `<span style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">${rollsIn(ore).map((kind) => rollPicture(kind, 28)).join('')}</span>`;

/** 🤖 What the mark on it means, to everybody. */
const OUT_SAYS = '🤖 This rack is marked OUT: loader robots put what stands in it aboard the next ferry that unloads everything at a later stop.';

function baysPart({ crates, me, held, why, due, quote, uses, edits, share, got, fits, out, rolls }: RackState): string {
  const what = cargo(held);
  const has = what && rackFor(what.kind) === RACK ? held : null;
  // 🧶 (Nobody lays down a roll with something in their arms.)
  const [roll] = held ? [] : rolls;
  const free = (no: number): string => (!has ? (uses ? `${roll ? panelChip('🧶 LAY IT HERE', `lay:${no}:${roll}`, undefined, '#2fe6a0') : ''}${panelChip('NEW CRATE', `new:${no}`)}` : '') : why ? '' : panelChip('PUT IT HERE', `put:${no}:${quote}`, undefined, '#2fe6a0'));
  const full = ([no, crate]: [number, Crate | null]): string => row(
    bayName(no),
    crate ? `${esc(crateTitle(crate, me))}<br>${oreTotal(crate.ore) === 0 ? 'empty' : `${oreTotal(crate.ore)} / ${limitOf(crate)}`}${isPile(crate) ? onIt(crate) : ''}` : 'A CRATE',
    `${roll && uses && crate && isPile(crate) && oreTotal(crate.ore) < limitOf(crate) ? panelChip('🧶 LAY IT ON TOP', `on:${no}:${roll}`, undefined, '#2fe6a0') : ''}${panelChip('GO TO IT', `go:${no}`)}`,
  );
  const all = [...crates].sort(([a], [b]) => a - b);
  return [
    has ? panelLine(withThem(has))
      : panelLine(`Four crates stand in it, and take no floor. ${what?.kind === 'gas-can' ? 'A gas can is too tall for that.' : 'Bring one in your arms or on a pallet jack, or put a new one in. Rolls of fabric lie in it without one, up to ten on one another.'}`),
    !roll || !uses ? '' : rolls.length === 1 ? panelLine(`🧶 You have a ${rollInfo(roll).name} with you.`) : panelLine('🧶 YOUR FABRIC') + panelChips(rolls.map((kind) => rollChip(kind, `hold:${kind}`, kind === roll))),
    has && why ? panelLine(notDownWords(why), PANEL_BAD) : !uses ? panelLine(NOT_FOR_YOU, PANEL_BAD)
      : !edits && share > 0 ? panelLine([shareWords(share), dueWords(due, 'what you have there')].join(' ')) : '',
    ...BAYS.map((no) => (crates.has(no) ? full([no, crates.get(no)!]) : row(bayName(no), 'free', free(no)))),
    ...all.filter(([no]) => no >= BAYS.length).map(full),
    out ? panelLine(OUT_SAYS) : '',
    edits && oreTotal(got) > 0 ? panelLine(`THE ROOM’S SHARE of what others put in its racks: ${oreList(got)}.`) + (fits ? panelButton('TAKE IT', 'take') : panelLine('Your pack is full.', PANEL_BAD)) : '',
  ].join('');
}

function logPart({ log, me, now }: RackState): string {
  if (log.length === 0) return panelLine('Nothing went in or out so far.');
  return log.map(({ at, no, share, crate: id, label, ...line }) => {
    const words = didWords(line, me, label ? crateTitle({ id, label }, me) : 'A CRATE');
    return panelLine(`<b style="color:#F0C060;">${bayName(no)}</b> · ${noteAge(at, now)}<br>${esc(`${words}.${share > 0 ? ` ${share} of that went to this room.` : ''}`)}`);
  }).join('');
}

const rulesPart = ({ who, share, people, out }: RackState): string => [
  letting('You can edit this room, so you say WHO ELSE CAN PUT SOMETHING IN ITS RACKS:', { opens: who }, people),
  panelLine('And how much of their ore and ice is FOR THE ROOM:'),
  panelChips(SHARES.map((one) => panelChip(one === 0 ? 'NOTHING' : `1 IN ${one}`, `share:${one}`, one === share))),
  panelLine('They see that before they press a button. It costs nothing to take something out, and nobody has to pay for what is there already. This holds for all the racks in this room.'),
  panelLine(out ? OUT_SAYS : '🤖 And this rack alone: marked OUT, loader robots put all that stands in it aboard a ferry that unloads everything at a later stop. Out of any other they take only crates that are sent somewhere.'),
  panelChips([panelChip(out ? 'MARKED OUT' : 'MARK IT OUT', out ? 'out:no' : 'out:yes', out)]),
].join('');

export function rackPanelHtml(state: RackState): string {
  const { edits, refused } = state;
  const page = state.page === 'rules' && !edits ? 'bays' : state.page;
  const chip = (name: string, of: RackPage): string => panelChip(name, `page:${of}`, of === page);
  return [
    panelTitle('🏬 RACK'),
    panelChips([chip('BAYS', 'bays'), chip('LOG', 'log'), ...(edits ? [chip('RULES', 'rules')] : [])]),
    { bays: baysPart, log: logPart, rules: rulesPart }[page](state),
    refused ? panelLine(refused, PANEL_BAD) : '',
  ].join('');
}
