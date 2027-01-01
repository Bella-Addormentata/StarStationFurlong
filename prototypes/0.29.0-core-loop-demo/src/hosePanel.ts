/**
 * 🛢️ The hose at a door in words (hoseUI.ts): what the tanks have on both sides of it, and how much
 * of what can go over.
 *
 * Pure: strings in, HTML out. Pinned by hosePanel.test.ts.
 */

import { FLUIDS, fluidInfo, fluidWords, type Fluid } from './gasCan';
import type { TanksFor } from './gasCanHere';
import { WATER_STAYS, stayWords } from './gasCanPanel';
import { partsOf, sendable, type Flow, type TanksBeyond } from './hoseHere';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { listed } from './ore';
import { PROPELLANTS } from './propellants';
import { TANKS_LOCK_REFUSAL } from './routeParts';
import type { TanksThere } from './tanksTold';

/** How much goes at a press, of all that can. */
export type Share = 'tenth' | 'half' | 'all';
export const SHARES: ReadonlyArray<{ share: Share; says: string; of: number }> = [
  { share: 'tenth', says: 'A TENTH', of: 0.1 }, { share: 'half', says: 'HALF', of: 0.5 }, { share: 'all', says: 'ALL THAT FITS', of: 1 },
];
export const unitsOfShare = (share: Share, can: number): number => (can < 1 ? 0 : Math.max(1, Math.floor(SHARES.find((one) => one.share === share)!.of * can)));

/** All that can be sent, in the order of the buttons: ⛽ what an engine burns first. */
export const FLOWS: readonly Flow[] = ['fuel', ...FLUIDS.map(({ kind }) => kind)];

export interface HoseState {
  /** The module on the other side, by its name. */
  name: string;
  /** The line to it, and what it says of its tanks; null while it doesn't say. */
  line: 'opening' | 'failed' | 'live';
  there: TanksBeyond | null;
  /** Is it joined to this one for good? */
  joined: boolean;
  /** This module's tanks (gasCanHere.ts allTanks). */
  here: readonly TanksFor[];
  share: Share;
  /** What came of the last button. */
  said: { text: string; good: boolean } | null;
}

/** What it says while it lies there: a button, for who may take something out of the tanks here. */
export const hoseShutHtml = (name: string): string => panelButton(`🛢️ HOSE TO ${esc(name.toUpperCase())}`, 'open');

/** …and where there is none to take. */
export const noHoseHtml = (name: string, isShut = false): string => panelLine(isShut ? `🪢 The hose to ${esc(name)} is shut: its red wheel is outside.` : `🪢 No hose goes to ${esc(name)} yet: fit one outside, in a space suit.`);

const count = (units: number): string => units.toLocaleString('en-US');

const inEngines = (kind: Fluid): boolean => PROPELLANTS.some((one) => one === kind);

/** How full it is on both sides, one bar for each that there is something of here, or a tank for
 *  there. (What modules have together that are joined for good is not on two sides.) */
function bars({ here, there, joined }: Pick<HoseState, 'here' | 'joined'> & { there: TanksBeyond }): string {
  return FLUIDS.map(({ kind, name, css }) => {
    const [has, over] = [here.find((one) => one.kind === kind)?.has ?? 0, there.tanks.find((one) => one.kind === kind)];
    if ((has < 1 && !over) || (joined && !inEngines(kind))) return '';
    const says = !over ? (there.route && inEngines(kind) ? 'in use there' : 'no tank there')
      : over.unseen ? 'not looked at there' : over.holds > 0 ? `${count(over.has)} of ${count(over.holds)} there` : `room for ${count(over.room)} there`;
    return panelBar(name.toUpperCase(), `${count(has)} here · ${says}`, over && over.holds > 0 ? over.has / over.holds : 0, css);
  }).join('');
}

const namesOf = (what: Flow): string => (what === 'fuel' ? 'FUEL (HYDROGEN AND OXYGEN)' : fluidInfo(what).name.toUpperCase());

/** Why some of what is here doesn't go over, or not all of it. */
function whyLess({ here, there, joined }: HoseState & { there: TanksBeyond }): string {
  const full = here.filter(({ has }) => has > 0);
  const of = (kind: Fluid): TanksThere | undefined => there.tanks.find((one) => one.kind === kind);
  if (full.length === 0) return 'There is nothing in this module’s tanks to send.';
  const flies = full.some(({ kept }) => kept === 'route');
  // (Of what there is no room for over there nothing needs to be said.)
  const wanted = full.filter(({ kind, out }) => out < (of(kind)?.room ?? 0));
  const packed = full.filter(({ kind }) => of(kind) && !of(kind)!.unseen && of(kind)!.room < 1).map(({ kind }) => fluidInfo(kind).name);
  return [
    flies ? `No hydrogen or oxygen now: ${TANKS_LOCK_REFUSAL}.` : '',
    there.route && !flies && full.some(({ kind }) => inEngines(kind)) ? 'No hydrogen or oxygen now: a ferry’s timetable flies on the tanks over there.' : '',
    !flies && full.some(({ kind }) => of(kind)?.unseen) ? 'Nobody has looked at the hydrogen and oxygen over there since a ferry’s timetable flew on them. Go through the door once: your game does that.' : '',
    packed.length > 0 ? `The tanks over there have no more room for ${listed(packed)}.` : '',
    stayWords(wanted),
    wanted.some(({ kind, out }) => kind === 'water' && out < 1) ? WATER_STAYS : '',
    joined && full.some(({ kind }) => !inEngines(kind)) ? 'Water and CO₂ are not for sending here: modules that are joined for good have them together, as far as a hose for them goes.' : '',
    there.shares && full.some(({ kind }) => !inEngines(kind) && of(kind)) ? 'The water and CO₂ over there are as somebody last saw them in that module. It has them together with others, where they may have changed since.' : '',
  ].filter(Boolean).join(' ');
}

/** The hose, while the player holds it. */
export function hoseHtml(state: HoseState): string {
  const { name, line, there, here, joined, share, said } = state;
  const body = (): string[] => {
    if (line === 'opening') return [panelLine('Fastening it on the other side…')];
    if (line === 'failed') return [panelLine('Nobody answers over there. It tries again by itself.', PANEL_BAD)];
    if (!there) return [panelLine('Over there nobody has looked at the tanks yet. Go through the door once: your game does that, and then the hose knows how much goes in.')];
    if (there.away) return [panelLine('By its own log it isn’t docked here: it has left, or is on its way. If it is still at the door, go through once, and your game sets that right.', PANEL_BAD)];
    const chips = FLOWS.flatMap((what) => {
      const units = unitsOfShare(share, sendable(what, here, there.tanks));
      return units > 0 ? [panelChip(`→ ${count(units)} ${namesOf(what)}`, `send:${what}:${units}`, undefined, fluidInfo(partsOf(what)[0]).css)] : [];
    });
    const why = whyLess({ ...state, there });
    return [
      bars({ here, there, joined }),
      chips.length > 0 ? panelChips(SHARES.map((one) => panelChip(one.says, `share:${one.share}`, one.share === share))) + panelChips(chips) : '',
      why ? panelLine(why) : '',
    ];
  };
  return [
    panelTitle(`🛢️ HOSE TO ${esc(name.toUpperCase())}`),
    panelLine(`${joined ? '' : 'The hose of the docking port is on it already. '}It fills the tanks on the other side out of this module’s. To get something from there, go over and use the hose at that door.`),
    ...body(),
    said ? panelLine(esc(said.text), said.good ? PANEL_GOOD : PANEL_BAD) : '',
    panelChips([panelChip('PUT IT AWAY', 'shut')]),
  ].join('');
}

/** "1,000 hydrogen and 1,000 oxygen". */
export const sentWords = (what: Flow, units: number): string => listed(partsOf(what).map((kind) => fluidWords(kind, units)));
