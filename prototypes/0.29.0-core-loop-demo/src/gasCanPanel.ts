/**
 * 🛢️ A gas can in words: what its panel says (gasCanUI.ts), and the plate on it (gasCanBuild.ts).
 * Who can open it and where it is sent is said as of a crate (cratePanel.ts).
 *
 * Pure: strings in, HTML out. Pinned by gasCanPanel.test.ts.
 */

import { mayOpen } from './crates';
import type { Crate, Named } from './crates';
import { askedFor, crateTitle, goesLine, letting, opensLine, owesLine, plateWords, sending, type Sending } from './cratePanel';
import { goesTo } from './freight';
import { CAN_HOLDS, FLUIDS, fareOf, fluidInfo, fluidList, fluidOf, fluidsIn, roomFor } from './gasCan';
import type { Fluid, FluidInfo } from './gasCan';
import type { TanksFor } from './gasCanHere';
import { escapeHtml as esc } from './htmlEscape';
import { FREE_FUEL } from './iceFuel';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import type { Offer } from './dealHere';
import { listed, oreTotal, type OreCount } from './ore';
import { TANKS_LOCK_REFUSAL } from './routeParts';
import { saleLines, type Deal } from './stallPanel';

/** How much goes at a press: this part of what a can holds, or all of it. */
export type Part = 'tenth' | 'half' | 'all';
export const PARTS: ReadonlyArray<{ part: Part; says: string; of: number }> = [
  { part: 'tenth', says: 'A TENTH', of: 0.1 }, { part: 'half', says: 'HALF A CAN', of: 0.5 }, { part: 'all', says: 'ALL', of: Infinity },
];
export const unitsAt = (part: Part, kind: Fluid): number => PARTS.find((one) => one.part === part)!.of * fluidInfo(kind).holds;

export interface GasCanState {
  can: Crate;
  /** The player's key. */
  me: string;
  /** This module's tanks (gasCanHere.ts allTanks), and may the player take something out of them? */
  tanks: readonly TanksFor[];
  edits: boolean;
  /** The other cans that stand near it, the nearest first. */
  beside: readonly Crate[];
  /** How much of one can go into it out of the tanks, or out of it into those, or into another can
   *  (gasCanHere.ts pourable). */
  fits(way: 'in' | 'out', kind: Fluid, other?: string): number;
  /** Units that the ship around it can still carry. */
  left: number;
  part: Part;
  /** Why nothing came of the last button, if so. */
  refused: string;
  /** The players to pick from who else may open it, 📮 where to send it, and the ore in the player's pack that
   *  whoever takes it there could get. */
  people: readonly Named[];
  sends: Sending;
  pack: OreCount;
  /** Can the player lift it, with the pallet jack that they have by the handle; or would they need one? */
  lift: boolean | 'big';
  /** May the player take it away? */
  away: boolean;
  /** 🏷️ What its owner sells of what is in it (dealHere.ts). */
  deals: readonly Deal[];
}

/** What the plate on it says: what is in it, and under that whose it is and who else it is for, 🏷️ or what
 *  somebody pays for it, 📮 or, for one that is sent, where it goes. */
export function canPlate(can: Pick<Crate, 'label' | 'ore'>, offers: readonly Offer[] = []): [string, string] {
  const [has, [first, then]] = [fluidList(can.ore).toUpperCase() || 'EMPTY', plateWords(can, offers)];
  return goesTo(can.label) ? [`TO ${first}`, [has, then].filter(Boolean).join(', ')] : [has, [first, then].filter(Boolean).join(', ')];
}

/** How full it is of what: one bar for each of them, should there be more. */
export function insideBars({ ore }: Pick<Crate, 'ore'>): string {
  const inside = fluidsIn({ ore });
  if (inside.length === 0) return oreTotal(ore) > oreTotal(fareOf(ore)) ? panelLine('There is something in it that your game does not know yet.') : panelBar('IT IS EMPTY', '', 0, '#5b6270');
  return inside.map(({ kind, name, css, holds }) => {
    const units = fluidOf(ore, kind);
    return panelBar(name.toUpperCase(), `${units.toLocaleString('en-US')} of ${holds.toLocaleString('en-US')}`, Math.min(1, units / holds), css);
  }).join('') + (inside.length > 1 ? panelLine('Two players each put something else in at the same moment. Nothing more goes in until one of them is out.', PANEL_BAD) : '');
}

const chip = (sign: string, way: 'in' | 'out', { kind, name, css }: FluidInfo, units: number): string[] =>
  (units > 0 ? [panelChip(`${sign} ${units.toLocaleString('en-US')} ${name.toUpperCase()}`, `${way}:${kind}`, undefined, css)] : []);

/** Why none of what is in this module's tanks goes into it, or not all of that. */
function whyLess({ can, tanks, edits, left }: GasCanState, some: boolean): string {
  const there = tanks.filter(({ has }) => has > 0);
  if (there.length === 0) return tanks.some(({ holds }) => holds > 0) ? 'There is nothing in this module’s tanks.' : `This module has no tanks for ${listed(FLUIDS.map(({ name }) => name))}.`;
  if (!edits) return 'What is in this module’s tanks is for those who may change this module.';
  const takes = there.filter(({ kind }) => roomFor(can, kind) > 0);
  if (takes.length === 0) {
    const [inside] = fluidsIn(can);
    return inside && fluidOf(can.ore, inside.kind) >= inside.holds ? 'The can is full.' : inside ? `There is ${inside.name} in it. Something else goes in once that is out.` : 'Nothing goes into it now.';
  }
  // (Of one that the can has no room for anyway nothing needs to be said.)
  const kept = (why: TanksFor['kept']): TanksFor[] => takes.filter((one) => one.kept === why && one.out < roomFor(can, one.kind));
  if (kept('route').length > 0) return `Not now: ${TANKS_LOCK_REFUSAL}.`;
  if (!some && left < 1 && takes.some(({ out }) => out > 0)) return 'The ship can carry no more. What is in its tanks is no load, but what is in a can is.';
  return [stayWords([...kept('free'), ...kept('given')]), !some && takes.every(({ kind }) => kind === 'water') ? WATER_STAYS : ''].filter(Boolean).join(' ');
}

/** Why no more hydrogen or oxygen goes out of a module's tanks than does. */
export function stayWords(tanks: readonly TanksFor[]): string {
  const of = (why: TanksFor['kept']): string[] => tanks.filter(({ kept }) => kept === why).map(({ kind }) => fluidInfo(kind).name);
  const [free, given] = [of('free'), of('given')];
  return [
    free.length > 0 ? `The last ${FREE_FUEL} of ${listed(free)} ${free.length > 1 ? 'stay' : 'stays'} in the tanks: REFUEL gives that for nothing.` : '',
    given.length > 0 ? `Of the ${listed(given)} only as much goes out as was made of ice here, or came in out of a can or a hose.` : '',
  ].filter(Boolean).join(' ');
}
export const WATER_STAYS = 'The water is all for the pools and plants here, or came in at another module.';

function filling(state: GasCanState): string {
  const chips = FLUIDS.flatMap((info) => chip('+', 'in', info, Math.min(state.fits('in', info.kind), unitsAt(state.part, info.kind))));
  const why = whyLess(state, chips.length > 0);
  return panelLine('FILL IT, out of this module’s tanks') + (chips.length > 0 ? panelChips(chips) : '') + (why ? panelLine(why) : '');
}

/** Why what is in it does not go into this module's tanks. */
function whyNoRoom(tanks: readonly TanksFor[], { kind, name }: FluidInfo): string {
  const there = tanks.find((one) => one.kind === kind);
  if (there?.kept === 'route') return `Not now: ${TANKS_LOCK_REFUSAL}.`;
  return there && there.holds > 0 ? `This module’s tanks have no more room for ${name}.` : `This module has no tank for ${name}.`;
}

function emptying(state: GasCanState): string {
  const { can, me, tanks, beside, fits, part } = state;
  const opens = mayOpen(can.label, me);
  const inside = fluidsIn(can);
  const out = inside.map((info) => ({ info, units: Math.min(fits('out', info.kind), unitsAt(part, info.kind)) }));
  const chips = out.flatMap(({ info, units }) => chip('−', 'out', info, units));
  if (!opens) return chips.length > 0 ? panelLine('PUT BACK what you just took out of the tanks') + panelChips(chips) : '';
  // (Two of the same player are told apart by what is in them.)
  const into = (other: Crate): string =>
    `${crateTitle(other, me).replace(/(?=GAS CAN$)/, other.label.by.key === can.label.by.key ? 'OTHER ' : '')} (${fluidList(other.ore).toUpperCase() || 'EMPTY'})`;
  const over = beside.flatMap((other) => inside.flatMap(({ kind, name, css }) => {
    const units = Math.min(fits('out', kind, other.id), unitsAt(part, kind));
    return units > 0 ? [panelChip(esc(`→ ${units.toLocaleString('en-US')} ${name.toUpperCase()} INTO ${into(other)}`), `out:${kind}:${other.id}`, undefined, css)] : [];
  }));
  return [
    inside.length > 0 ? panelLine('EMPTY IT, into this module’s tanks') : '',
    chips.length > 0 ? panelChips(chips) : '',
    ...out.filter(({ units }) => units < 1).map(({ info }) => panelLine(whyNoRoom(tanks, info))),
    over.length > 0 ? panelLine('POUR IT OVER, into a can beside it') + panelChips(over) : '',
  ].join('');
}

/** All of it. */
export function gasCanPanelHtml(state: GasCanState): string {
  const { can, me, people, sends, pack, lift, away, part, refused, tanks, deals } = state;
  const { label, ore } = can;
  const moves = oreTotal(ore) > 0 || tanks.some(({ out }) => out > 0);
  return [
    panelTitle(`🛢️ ${esc(crateTitle(can, me))}`),
    panelLine(esc(opensLine(label, me)), mayOpen(label, me) ? PANEL_GOOD : undefined),
    goesLine(can),
    insideBars(can),
    fluidsIn(can).length === 0 ? panelLine(`It takes one of them at a time: ${CAN_HOLDS}. A full one is as much of a load for a ship as a full crate.`) : '',
    askedFor(can, me, sends),
    saleLines(can, deals, me),
    owesLine(can),
    moves ? panelChips(PARTS.map((one) => panelChip(one.says, `part:${one.part}`, one.part === part))) : '',
    filling(state),
    emptying(state),
    refused ? panelLine(refused, PANEL_BAD) : '',
    label.by.key === me ? letting('WHO CAN OPEN IT, beside you?', label, people) + sending(can, sends, deals, pack) : '',
    lift === 'big' ? panelLine('It goes anywhere on a pallet jack, through doors and aboard ships too: get one on the PACK page of your phone.') : lift ? panelButton('🛒 LIFT IT WITH YOUR PALLET JACK', 'lift') : '',
    away ? panelButton('TAKE THE CAN AWAY', 'away') : '',
  ].join('');
}
