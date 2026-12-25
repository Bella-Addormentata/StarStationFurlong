/**
 * 📦 A crate in words: what its panel says (crateUI.ts), and the plate on it
 * (crateBuild.ts).
 *
 * Pure: strings in, HTML out. Pinned by cratePanel.test.ts.
 */

import { ARMS_UNITS } from './arms';
import { CRATE_LIMIT, MAX_NAMED, mayOpen } from './crates';
import type { Crate, CrateLabel, Named } from './crates';
import { whereToDig } from './digSites';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { ORES, listed, oreList, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
import { PACK_LIMIT } from './orePack';

/** How much goes at a press. */
export type Amount = 1 | 10 | 'all';
export const AMOUNTS: readonly Amount[] = [1, 10, 'all'];

export interface CrateState {
  crate: Crate;
  /** The player's key. */
  me: string;
  pack: OreCount;
  /** How much of a kind can go one way or the other (cratesHere.ts movable). */
  fits(way: 'in' | 'out', kind: OreKind): number;
  /** Units that the ship around it can still carry. */
  left: number;
  amount: Amount;
  /** The players to pick from who else may open it. */
  people: readonly Named[];
  /** Can the player pick it up as it is (arms.ts), or 🛒 lift it with the pallet jack that they
   *  have by the handle, or would they need one, for all that is in it? */
  lift: boolean | 'jack' | 'heavy';
  /** May the player take the crate away? */
  away: boolean;
  /** Why nothing came of the last button, if so. */
  refused: string;
}

/** What the plate on it says: whose it is, and who else it is for. */
export function plateWords({ by, opens }: CrateLabel): [string, string] {
  const names = opens === 'all' ? ['EVERYBODY'] : opens.map(({ name }) => name.toUpperCase());
  const more = names.length > 2 ? ` +${names.length - 2}` : '';
  return [by.name.toUpperCase(), names.length === 0 ? '' : `FOR ${more ? `${names.slice(0, 2).join(', ')}${more}` : listed(names)}`];
}

/** Who can open it, to the player at it. */
export function opensLine(label: CrateLabel, me: string): string {
  if (label.opens === 'all') return 'Everybody here can open it.';
  const opens = mayOpen(label, me);
  const all = [...(opens ? ['you'] : []), ...[label.by, ...label.opens].filter(({ key }) => key !== me).map(({ name }) => name)];
  return `Only ${listed(all)} can open it.${opens ? '' : ' You can put something in.'}`;
}

/** "ANN’S CRATE", or "YOUR CRATE". */
export const crateTitle = ({ by }: CrateLabel, me: string): string => (by.key === me ? 'YOUR CRATE' : `${by.name.toUpperCase()}’S CRATE`);

/** What it says of ore that two took at the same time, while they had lost touch with each
 *  other; '' for none. */
export const owesLine = ({ owes }: Pick<Crate, 'owes'>): string => (oreTotal(owes) > 0 ? panelLine(`${oreList(owes)} came out of it twice. What goes in next makes up for that first.`, PANEL_BAD) : '');

/** What a player is told of crates that were left for them (cratesHere.ts leftForMe). */
export function leftForYou(crates: readonly Crate[]): string {
  const [{ label: { by }, ore }] = crates;
  return crates.length > 1 ? `📦 ${crates.length} crates here have your name on them.` : `📦 ${by.name} left a crate here for you: ${oreList(ore)}.`;
}

/** Why nothing was moved. */
export const moveRefusal = (why: 'coming' | 'unsaved'): string => (why === 'coming'
  ? 'This room is still coming in: try again in a moment.'
  : 'Your pack cannot be saved in this browser, so everything stays where it is.');

const chipsFor = (way: 'in' | 'out', { amount, fits }: CrateState): string[] => ORES.flatMap(({ kind, name, css }) => {
  const units = Math.min(fits(way, kind), amount === 'all' ? Infinity : amount);
  return units > 0 ? [panelChip(`${way === 'in' ? '+' : '−'} ${units} ${name.toUpperCase()}`, `${way}:${kind}`, undefined, css)] : [];
});

function puttingIn(state: CrateState): string {
  const { crate, pack, left } = state;
  const held = oreTotal(pack);
  if (held === 0) return panelLine(`Your pack is empty. Ore is dug ${whereToDig()}.`);
  const chips = chipsFor('in', state);
  return panelLine(`PUT IN, out of your pack (${held} / ${PACK_LIMIT})`) + (chips.length > 0 ? panelChips(chips) : panelLine(
    oreTotal(crate.ore) >= CRATE_LIMIT || left > 0 ? 'The crate is full.' : 'The ship can carry no more, in its crates and its robots’ hoppers together.', PANEL_BAD,
  ));
}

function takingOut(state: CrateState): string {
  const { crate: { label, ore }, me, pack } = state;
  const [opens, chips] = [mayOpen(label, me), chipsFor('out', state)];
  if (chips.length > 0) return panelLine(opens ? 'TAKE OUT' : 'TAKE BACK what you just put in') + panelChips(chips);
  return opens && oreTotal(ore) > 0 && oreTotal(pack) >= PACK_LIMIT ? panelLine('Your pack is full.', PANEL_BAD) : '';
}

/** Whose the crate is says who else may open it. */
function letting({ crate: { label: { by, opens } }, me, people }: CrateState): string {
  if (by.key !== me) return '';
  const on = (key: string): boolean => opens !== 'all' && opens.some((one) => one.key === key);
  // Those already on it who are neither here nor friends, too: they can be taken off.
  const all = [...people, ...(opens === 'all' ? [] : opens.filter(({ key }) => !people.some((one) => one.key === key)))];
  const full = opens !== 'all' && opens.length >= MAX_NAMED;
  return panelLine('WHO CAN OPEN IT, beside you?') + panelChips([
    panelChip('NOBODY', 'for:nobody', opens !== 'all' && opens.length === 0),
    ...all.filter(({ key }) => !full || on(key)).map(({ key, name }) => panelChip(esc(name.toUpperCase()), `for:${key}`, on(key))),
    panelChip('EVERYBODY', 'for:all', opens === 'all'),
  ]) + (full ? panelLine(`No more than ${MAX_NAMED} names fit on it. Take one off to put another on.`) : '');
}

function lifting(lift: CrateState['lift']): string {
  if (lift === 'heavy') return panelLine(`You can carry it in your arms with up to ${ARMS_UNITS} units in it. As it is, it takes a pallet jack: get one on the PACK page of your phone.`);
  return lift ? panelButton(lift === 'jack' ? '🛒 LIFT IT WITH YOUR PALLET JACK' : '✋ PICK IT UP', 'lift') : '';
}

/** All of it. */
export function cratePanelHtml(state: CrateState): string {
  const { crate, me, pack, amount, lift, away, refused } = state;
  const { label, ore } = crate;
  const held = oreTotal(ore);
  const moves = held + oreTotal(pack) > 0;
  return [
    panelTitle(`📦 ${esc(crateTitle(label, me))}`),
    panelLine(esc(opensLine(label, me)), mayOpen(label, me) ? PANEL_GOOD : undefined),
    panelBar(held === 0 ? 'IT IS EMPTY' : 'IN IT', `${held} / ${CRATE_LIMIT}`, Math.min(1, held / CRATE_LIMIT), '#e8760a'),
    ...ORES.filter(({ kind }) => ore[kind] > 0).map(({ kind, name, css }) => panelLine(`◆ ${ore[kind]} ${name}`, `color:${css};`)),
    owesLine(crate),
    moves ? panelChips(AMOUNTS.map((n) => panelChip(n === 'all' ? 'ALL' : `${n}`, `amount:${n}`, n === amount))) : '',
    puttingIn(state),
    takingOut(state),
    refused ? panelLine(refused, PANEL_BAD) : '',
    letting(state),
    lifting(lift),
    away ? panelButton('TAKE THE CRATE AWAY', 'away') : '',
  ].join('');
}
