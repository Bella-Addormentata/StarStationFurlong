/**
 * ✋ What the game says while a player carries something in their arms, or is about to pick it
 * up: the bar at the top of the screen, and why something can't be picked up or set down.
 *
 * Pure: strings in, HTML out. Pinned by armsBar.test.ts.
 */

import { ARMS_UNITS, armsWords } from './arms';
import type { Held } from './arms';
import type { NotDown, Stays } from './armsHere';
import { MAX_CRATES } from './crates';
import { oreList, oreTotal } from './ore';

const COMING = 'This room is still coming in: try again in a moment.';
const BARE = 'Nobody has furnished this module yet. Its owner has to come here first.';
const ELSEWHERE = 'You are using your arms in another tab with this game. Go on there, or close that one.';

/** Why it stays where it is. */
export const staysWords = (why: Stays): string => ({
  coming: COMING,
  bare: BARE,
  elsewhere: ELSEWHERE,
  full: 'Your arms are full. Set down what you have in them first.',
  gone: 'Somebody else was faster.',
  big: 'That is too big to carry in your arms.',
  heavy: `That crate is too heavy. You can carry one with up to ${ARMS_UNITS} units in it.`,
  shut: 'That crate is not yours to open, so it stays here.',
  'not yours': 'Only who may edit this room can pick up its furniture.',
  last: 'Something has to stay in every room, and here it is this one.',
  'in use': 'Somebody is sitting there.',
  unsaved: 'Your pack cannot be saved in this browser, so it stays where it is.',
}[why]);

/** Why nobody sits down, lies down or gets into the water (`what`) with something in them. */
export const noSeatWords = (what: string): string => `Your arms are full. Set down what you have in them before you ${what}.`;

/** Why it stays in the player's arms. */
export const notDownWords = (why: NotDown): string => ({
  coming: COMING,
  bare: BARE,
  empty: 'You have nothing in your arms.',
  elsewhere: ELSEWHERE,
  'not yours': 'Only who may edit this room can set furniture down in it.',
  many: `There are ${MAX_CRATES} crates in this room already.`,
  load: 'The ship cannot carry what is in this crate.',
  'no floor': 'There is no room for it here.',
  unsaved: 'Your pack cannot be saved in this browser, so it stays in your arms.',
}[why]);

/** What there is to know of the thing in one's arms: a crate with its ore. */
export const carriedWords = (held: Held): string => armsWords(held) + (held.crate && oreTotal(held.crate.ore) > 0 ? ` with ${oreList(held.crate.ore)}` : '');

/** What the bar is about: a player who picks something out, or has something in their arms
 *  that stays there for now, as `why` says. */
export type BarState = { choosing: true } | { choosing: false; held: Held; why: NotDown | null };

const button = (label: string, press: string, title: string, strong = false): string => `<button type="button" data-press="${press}" title="${title}" style="font-family:inherit; font-size:12px; letter-spacing:1px; padding:8px 12px; border-radius:6px; cursor:pointer; white-space:nowrap; ${
  strong ? 'background:#2fe6a0; border:1px solid #2fe6a0; color:#04101a; font-weight:bold;' : 'background:rgba(240,192,96,0.12); border:1px solid rgba(240,192,96,0.6); color:#f0c060;'}">${label}</button>`;

export function barHtml(state: BarState): string {
  // (The buttons stay side by side where there is no room for them beside the words.)
  const bar = (text: string, ...buttons: string[]): string =>
    `<span style="flex:1 1 150px; min-width:0;">${text}</span><span style="display:flex; gap:10px; margin-left:auto;">${buttons.join('')}</span>`;
  if (state.choosing) return bar('✋ Tap what you want to pick up.', button('CANCEL', 'cancel', 'Esc'));
  const { held, why } = state;
  return bar(`✋ In your arms: ${carriedWords(held)}.${why ? `<br><span style="color:#ff9a7a;">${notDownWords(why)}</span>` : ''}`,
    button('↻ TURN', 'turn', 'R'), ...(why ? [] : [button('SET IT DOWN', 'down', 'G', true)]));
}
