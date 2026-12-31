/**
 * ✋ What the game says while a player carries something in their arms, or is about to pick it
 * up: the bar at the top of the screen, and why something can't be picked up or set down.
 * 🛒 The same goes for a pallet jack, and what is on its forks.
 *
 * Pure: strings in, HTML out. Pinned by armsBar.test.ts.
 */

import { ARMS_UNITS, JACK, armsWords, cargo } from './arms';
import type { Held } from './arms';
import type { NotDown, Stays } from './armsHere';
import { cargoList } from './cargo';
import { MAX_CRATES, boxOf } from './crates';
import { goesTo } from './freight';
import type { FurnitureKind } from './furniture';
import { fluidList } from './gasCan';
import { escapeHtml as esc } from './htmlEscape';
import { oreAndMore, oreTotal, upper } from './ore';
import type { OreCount } from './ore';
import { MACHINE_RACK, placesOf, rackFor } from './racks';
import { NOT_FOR_YOU, dueWords } from './warehouse';

const COMING = 'This room is still coming in: try again in a moment.';
const BARE = 'Nobody has furnished this module yet. Its owner has to come here first.';
const ELSEWHERE = 'You are using your arms in another tab with this game. Go on there, or close that one.';
const JACK_CAN = 'A pallet jack can lift it: get one on the PACK page of your phone.';
export const MANY_CRATES = `There are ${MAX_CRATES} crates and gas cans on the floor of this room already. There may be room for more crates in a rack.`;

/** Why it stays where it is. */
export const staysWords = (why: Stays): string => ({
  coming: COMING,
  bare: BARE,
  elsewhere: ELSEWHERE,
  full: 'Your arms are full. Set down what you have in them first.',
  loaded: 'There is something on your pallet jack. Set that down first.',
  second: 'You have a pallet jack already.',
  gone: 'Somebody else was faster.',
  fixed: 'That has to stay where it is.',
  big: `That is too big to carry in your arms. ${JACK_CAN}`,
  heavy: `That crate is too heavy for your arms, with more than ${ARMS_UNITS} units in it. ${JACK_CAN}`,
  shut: 'That is not yours to open, so it stays here.',
  'not yours': 'Only who may edit this room can pick up its furniture.',
  drawers: 'There is something in a drawer under that bed, so it stays here.',
  crates: 'There is something in that rack. Take that out first.',
  making: 'Somebody is making something at that bench, so it stays here.',
  filled: 'There is something in that machine. Take that out first.',
  last: 'Something has to stay in every room, and here it is this one.',
  'in use': 'Somebody is sitting there.',
  route: 'The route of this ship needs that aboard. Stop the route at the helm first.',
  unsaved: 'Your pack cannot be saved in this browser, so it stays where it is.',
}[why]);

/** Why it stays in the player's arms, or on their jack. */
export const notDownWords = (why: NotDown): string => ({
  coming: COMING,
  bare: BARE,
  empty: 'You have nothing in your arms.',
  elsewhere: ELSEWHERE,
  'not yours': 'Only who may edit this room can set furniture down in it.',
  route: 'The route of this ship is flying on the tanks it has. Pause it at the helm first.',
  many: MANY_CRATES,
  racks: NOT_FOR_YOU,
  share: 'This room gets a share of what goes in its racks, and this crate is not yours to open. Set it down on the floor.',
  load: 'The ship cannot carry what is in it.',
  'no floor': 'There is no room for it here.',
  unsaved: 'Your pack cannot be saved in this browser, so it stays with you.',
}[why]);

/** Why nobody sits down, lies down or gets into the water (`what`) with that. */
export function noSeatWords(held: Held, what: string): string {
  if (held.kind !== JACK) return `Your arms are full. Set down what you have in them before you ${what}.`;
  return `${held.load ? 'Set down what is on your pallet jack, and let go of it,' : 'Let go of your pallet jack'} before you ${what}.`;
}

/** What there is to know of the thing in one's arms: a crate with what is in it, 🛢️ or a gas can,
 *  📮 and where it goes. */
function carriedWords(held: Held): string {
  const { ore, label } = held.crate ?? {};
  const to = label && goesTo(label);
  return armsWords(held) + (ore && oreTotal(ore) > 0 && !boxOf(held.crate!) ? ` with ${(held.kind === 'gas-can' ? fluidList : cargoList)(ore)}` : '') + (to ? ` for ${esc(to.name)}` : '');
}

/** What a player has with them, and how. (HTML.) */
export function withThem(held: Held): string {
  const what = cargo(held);
  if (held.kind !== JACK) return `✋ In your arms: ${carriedWords(held)}.`;
  return what ? `🛒 On your pallet jack: ${carriedWords(what)}.` : '🛒 You have a pallet jack.';
}

/** 🧬 …or had, as they beamed out of the room (leftBehind.ts). (HTML.) */
export const wasWithThem = (held: Held): string => `${held.kind === JACK ? '🛒 ' : '✋ '}${upper(carriedWords(cargo(held) ?? held))}.`;

/** What the bar is about: a player who picks something out, for their arms or their jack, who
 *  is just lifting something with that, 🏬 or putting it in the bay of a rack, or who has
 *  something with them. That stays there for now, as `why` says, or goes in this bay, and so
 *  many units of it are `due` to the room then (warehouse.ts); 📮 or it is `there`, where it goes,
 *  and they get this for bringing it. */
export type BarState = { choosing: 'arms' | 'jack' } | { lifting: Held } | { putting: number; kind: FurnitureKind } | { held: Held; why: NotDown | null; bay?: number; due?: number; there?: OreCount | null };

/** 🏬 Where in a rack: "bay 2", 🗄️ or for a machine "slot 2", "slots 1 to 2". */
export function placeName(no: number, kind: FurnitureKind): string {
  const n = placesOf(kind);
  return rackFor(kind) !== MACHINE_RACK ? `bay ${no + 1}` : n === 1 ? `slot ${no + 1}` : `slots ${no + 1} to ${no + n}`;
}

/** What such a bar looks like, at the top of the screen (📖 readingBar.ts has one, too)… */
export const BAR_CSS = `position: fixed; left: 50%; transform: translateX(-50%); z-index: 4700; display: none; align-items: center; flex-wrap: wrap;
  gap: 8px 10px; box-sizing: border-box; width: max-content; max-width: min(560px, calc(100vw - 24px)); padding: 8px 12px; border-radius: 8px;
  background: rgba(4, 8, 22, 0.94); border: 1px solid rgba(240, 192, 96, 0.75); color: #f0c060; font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
  font-size: 12px; line-height: 1.45; letter-spacing: 0.4px;`;
/** …and how far down it is: on a screen no wider than this it goes under the buttons there, px. */
const NARROW = 880;
export const barTop = (wide: number): string => (wide <= NARROW ? '122px' : '16px');

export const barButton = (label: string, press: string, title: string, strong = false): string => `<button type="button" data-press="${press}" title="${title}" style="font-family:inherit; font-size:12px; letter-spacing:1px; padding:8px 12px; border-radius:6px; cursor:pointer; white-space:nowrap; ${
  strong ? 'background:#2fe6a0; border:1px solid #2fe6a0; color:#04101a; font-weight:bold;' : 'background:rgba(240,192,96,0.12); border:1px solid rgba(240,192,96,0.6); color:#f0c060;'}">${label}</button>`;

export function barHtml(state: BarState): string {
  // (The buttons stay side by side where there is no room for them beside the words.)
  const bar = (text: string, ...buttons: string[]): string =>
    `<span style="flex:1 1 150px; min-width:0;">${text}</span><span style="display:flex; gap:10px; margin-left:auto;">${buttons.join('')}</span>`;
  if ('choosing' in state) return bar(state.choosing === 'jack' ? '🛒 Tap what you want to lift.' : '✋ Tap what you want to pick up.', barButton('CANCEL', 'cancel', 'Esc'));
  if ('lifting' in state) return bar(`🛒 Lifting ${armsWords(state.lifting)}…`, barButton('CANCEL', 'cancel', 'Esc'));
  if ('putting' in state) return bar(`🏬 Putting it in ${placeName(state.putting, state.kind)}…`, barButton('CANCEL', 'cancel', 'Esc'));
  const { held, why, bay, due = 0, there } = state;
  if (!cargo(held)) return bar(withThem(held), barButton('LET GO', 'leave', 'Shift+G'), barButton('LIFT SOMETHING', 'choose', 'G', true));
  const [arrives, pays] = [there && due === 0 ? 'It goes here: set it down anywhere in this station.' : '', there && oreTotal(there) > 0 ? `You get ${oreAndMore(there)} for bringing it.` : ''];
  const good = [arrives, pays].filter(Boolean).join(' ');
  const more = why ? [`<span style="color:#ff9a7a;">${notDownWords(why)}</span>`] : [...(due > 0 ? [dueWords(due, 'that')] : []), ...(good ? [`<span style="color:#2fe6a0;">${good}</span>`] : [])];
  return bar([withThem(held), ...more].join('<br>'),
    barButton(bay === undefined ? '↻ TURN' : `↻ ANOTHER ${rackFor(cargo(held)!.kind) === MACHINE_RACK ? 'SLOT' : 'BAY'}`, 'turn', 'R'), ...(why ? [] : [barButton(bay === undefined ? 'SET IT DOWN' : `PUT IT IN ${placeName(bay, cargo(held)!.kind).toUpperCase()}`, 'down', 'G', true)]));
}
