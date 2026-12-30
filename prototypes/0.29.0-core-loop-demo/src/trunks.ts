/**
 * 🧰 A room's trunk in words (trunksHere.ts): what its panel says (trunkUI.ts), and what a
 * player is told of it.
 *
 * Pure: strings in, HTML out. Pinned by trunks.test.ts.
 */

import { cargoList } from './cargo';
import type { Cargo } from './cargo';
import type { CrateLabel, Named } from './crates';
import { fullBar, insideLines, letting, movingPart } from './cratePanel';
import type { MovingState } from './cratePanel';
import { escapeHtml as esc } from './htmlEscape';
import { getItemDef, thingsOf } from './items';
import type { MadeTool } from './tools';
import type { ItemDef, ItemKind, Things } from './items';
import { PANEL_BAD, PANEL_GOOD, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { listed } from './ore';

/** The tray for ore and ice, to the player at it. */
export interface TrayState extends MovingState {
  /** May they say who can take out whatever is in it, and whom is there to pick from? */
  lets: boolean;
  people: readonly Named[];
}

export interface TrunkState {
  things: Things;
  /** 🔧 The tools in it that players made: in which crate each still is, whose that is, and whether the player may take
   *  it out. */
  made: ReadonlyArray<{ id: string; kind: MadeTool; by: string; takes: boolean }>;
  /** The slot with what the player looks at, or the crate, or −1. */
  at: number | string;
  /** The outfit that they wear (outfits.ts). */
  wears: string;
  /** Null where there is no room to keep it for: offline. */
  tray: TrayState | null;
  /** Why the tool that they wanted out is still in it. */
  stays: string;
}

/** Who can take what out of it, to the player at it. */
export function takesLine({ opens }: Pick<CrateLabel, 'opens'>, me: string): string {
  if (opens === 'all') return 'Everybody here can take out whatever is in it.';
  const names = [...(opens.some(({ key }) => key === me) ? ['you'] : []), ...opens.filter(({ key }) => key !== me).map(({ name }) => name)];
  return `Everybody can take out what they put in themselves${names.length > 0 ? `, and ${listed(names)} whatever is in it` : ''}.`;
}

/** The tools or the outfits, side by side: one that is pressed says what it is. (There is more
 *  to do further down, and a phone's screen is small.) */
const row = (title: string, kind: ItemKind, { things, made, at }: TrunkState): string => panelChips([
  `<span style="align-self:center; width:56px; font-size:11px; color:#b8a57a;">${title}</span>`,
  ...thingsOf(things, kind).map(({ slot, def }) => chip(def, `thing:${slot}`, slot === at)),
  ...(kind === 'tool' ? made.map((one) => chip(getItemDef(one.kind)!, `made:${one.id}`, one.id === at)) : []),
]);
const chip = ({ icon, name }: ItemDef, press: string, on: boolean): string =>
  panelChip(`<span role="img" aria-label="${name}" title="${name}" style="font-size:16px;">${icon}</span>`, press, on);

/** What the player looks at. */
function lookedAt({ things, made, at, wears, stays }: TrunkState): string {
  const tool = made.find(({ id }) => id === at);
  const def = getItemDef(tool?.kind ?? (typeof at === 'number' ? things[at] : null));
  if (!def) return '';
  return panelLine(`<b>${def.name.toUpperCase()}</b> · ${def.flavor}`, 'color:#e0e2ee;')
    + (def.does ? panelLine(`🔧 ${def.does}`, PANEL_GOOD) : '')
    + (tool ? panelLine(`Made by ${esc(tool.by)}.`) + (stays ? panelLine(`It can’t be taken out now: ${esc(stays)}.`, PANEL_BAD) : '') + (tool.takes ? panelChips([panelChip('TAKE IT OUT, IN ITS BOX', 'out-of')]) : '') : '')
    + (!def.outfit ? '' : def.outfit === wears ? panelLine('You are wearing it.', PANEL_GOOD) : panelButton('PUT IT ON', 'wear'));
}

function trayPart(tray: TrayState | null): string {
  if (!tray) return panelLine('Ore and ice can go in here once you are online.');
  const { crate: { label, ore }, me, people, lets } = tray;
  return [
    fullBar(ore),
    insideLines(ore),
    panelLine(esc(takesLine(label, me))),
    movingPart(tray),
    lets ? letting('You can edit this room, so you say WHO CAN TAKE OUT ANYTHING, whoever put it in:', label, [{ key: me, name: 'you' }, ...people]) : '',
  ].join('');
}

export function trunkPanelHtml(state: TrunkState): string {
  return [
    panelTitle('🧰 THE ROOM’S TRUNK'),
    panelLine('Everybody here finds the same in it.'),
    row('TOOLS', 'tool', state),
    row('OUTFITS', 'outfit', state),
    lookedAt(state),
    trayPart(state.tray),
  ].join('');
}

/** What whoever takes a trunk away is told of what others have in it. */
export const trunkAwayWords = (ore: Cargo): string => ` What players put into it was put away with it: ${cargoList(ore)}. They can take that out on the PACK page of their phones.`;

/** What a player is told of trunks that were put away with this in them for them: what they put
 *  in, or all of it, if they may take out anything. */
export const trunkNews = (ore: Cargo): string => `🧰 The trunk here was put away, with ${cargoList(ore)} in it for you. Take that out on the PACK page of your phone.`;
