/**
 * 🖼️ What there is to say of posters (postersHere.ts): at one that hangs on a wall, and on the PACK page of the phone (packApp.ts).
 *
 * Pure: strings in, HTML out. Pinned by postersHere.test.ts.
 */

import type { PageKind } from './bookKinds';
import type { Crate } from './crates';
import { outRefusal } from './cratePanel';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { posterImage } from './posterPaint';
import { nameOfPoster, type Poster } from './posters';
import type { NotHung, takeDown } from './postersHere';

export interface PosterState {
  crate: Crate | null;
  /** null: nobody has told this game yet what is on it. */
  poster: Poster | null;
  /** What it looks like, for a screen on which this panel hides it (posterPaint.ts posterImage). */
  image?: string;
  me: string;
  /** May the player edit the room? */
  edits: boolean;
  refused: string;
}

export function posterPanelHtml({ crate, poster, image = '', me, edits, refused }: PosterState): string {
  const mine = crate?.label.by.key === me;
  return [
    panelTitle('🖼️ POSTER'),
    image,
    poster ? panelLine(`<b>${esc(nameOfPoster(poster))}</b>`, 'color:#e0e2ee;') + (poster.line && poster.title ? panelLine(esc(poster.line)) : '') + panelLine(`Printed by ${esc(poster.by.name)}.`)
      : panelLine('Your game does not know yet what is on this one.'),
    crate ? panelLine(mine ? 'You hung it up here.' : `${esc(crate.label.by.name)} hung it up here.`) : '',
    edits && crate ? panelButton('TAKE IT DOWN', 'down') + (mine ? '' : panelLine(`It is ${esc(crate.label.by.name)}’s, and waits for them on the PACK page of their phone then.`)) : mine ? panelLine('Who may edit this room can take it down.') : '',
    refused ? panelLine(refused, PANEL_BAD) : '',
  ].join('');
}

/** Why it doesn't come down. */
export const downRefusal = (why: NonNullable<Awaited<ReturnType<typeof takeDown>>>): string => ({
  coming: 'This room is still coming in: try again in a moment.', unsaved: 'This browser can keep nothing, so it stays there.',
  full: 'Your pack is full.', 'not yours': 'Only who may edit this room can take it down.',
}[why]);
/** Why it isn't hung up. */
export const hangRefusal = (why: NotHung): string => (why === 'gone' ? 'It is not in your pack any more.' : why === 'unsaved' ? 'This browser can keep nothing, so it stays in your pack.'
  : why === 'heavy' ? 'The ship can carry nothing more, not even a sheet of paper.' : why === 'many' ? 'There are as many posters in this room as there can be.' : why === 'no floor' ? 'There is no free place for it on a wall here.' : outRefusal(why, 'poster'));
export const HUNG = '🖼️ It hangs on the wall near you. Click it to look at it closely or to take it down, and move it in EDIT ROOM.';

/** What whoever takes one away in EDIT ROOM is told: null for their own. */
export const posterAwayWords = (whose: string | null): string => `🖼️ The poster is off the wall. It waits on the PACK page of ${whose === null ? 'your' : `${whose}’s`} phone.`;

export interface OwnPosters {
  /** In the player's pack, how many of each… */
  own: ReadonlyArray<{ kind: PageKind; poster: Poster; copies: number }>;
  /** …and theirs that somebody took off the wall here. */
  down: ReadonlyArray<{ id: string; kind: PageKind; poster: Poster }>;
  /** May they hang one up here? */
  hangs: boolean;
}
export function postersPart({ own, down, hangs }: OwnPosters): string {
  if (own.length + down.length === 0) return '';
  const row = (kind: PageKind, words: readonly string[], chips: readonly string[]): string =>
    `<div style="display:flex; gap:10px; align-items:flex-start;">${posterImage(kind, 48)}<div style="flex:1 1 0; min-width:0; display:flex; flex-direction:column; gap:3px;">${words.map((line) => panelLine(line)).join('')}${chips.length > 0 ? panelChips(chips) : ''}</div></div>`;
  const about = (poster: Poster, more = ''): string[] => [`<b>${esc(nameOfPoster(poster))}</b>${more}`, `by ${esc(poster.by.name)}`];
  return [
    panelTitle('🖼️ YOUR POSTERS'),
    ...own.map(({ kind, poster, copies }) => row(kind, about(poster, copies > 1 ? ` · ${copies} COPIES` : ''), hangs ? [panelChip('HANG IT UP', `hang:${kind}`)] : [])),
    ...down.map(({ id, kind, poster }) => row(kind, [...about(poster), 'It was taken off the wall here.'], [...(hangs ? [panelChip('HANG IT UP AGAIN', `rehang:${id}`)] : []), panelChip('TAKE IT', `unhang:${id}`)])),
    hangs || own.length === 0 ? '' : panelLine('Posters are hung up by who may edit the room.'),
  ].join('');
}
