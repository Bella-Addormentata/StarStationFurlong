/**
 * ✉️ What the PACK page of the phone (packApp.ts) says of letters (letters.ts): those that are for the player, which they open there, and those that
 * they have for somebody else.
 *
 * Pure: strings in, HTML out. Pinned by letters.test.ts.
 */

import type { PageKind } from './bookKinds';
import { escapeHtml as esc } from './htmlEscape';
import type { Letter, Opened } from './letters';
import { PANEL_BAD, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { dateOf } from './news';
import { sheetImage } from './posterPaint';
import type { NotHung } from './postersHere';
import { outRefusal } from './cratePanel';

export interface OwnLetter {
  kind: PageKind;
  letter: Letter;
  copies: number;
  /** Is it for the player? */
  mine: boolean;
  /** It is open, with this in it, or null: it makes no sense… */
  open?: { is: Opened | null };
  /** …and what the player calls whom the writer's key is of, if that is a contact of theirs, or themselves. (Who it says on the envelope is only
   *  what the writer says.) */
  known: string | null;
  /** Who it is for is in this room. */
  here: boolean;
}

/** As it lies there open: in the letters of the player's own computer, as it may be in any language. */
const page = ({ text, day }: Opened): string => `<div style="padding:12px 14px; background:#f4efe2; color:#2a2118; border-radius:2px; font-size:12px; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere;"><div style="text-align:right; color:#8a775a; font-size:10px;">${esc(dateOf(day))}</div>${esc(text)}</div>`;

/** Whose word it is that it is from them. */
export function signedWords({ letter: { by }, open, known }: Pick<OwnLetter, 'letter' | 'open' | 'known'>): string {
  const name = esc(by.name);
  if (!open?.is?.signed) return panelLine(`It isn’t signed with the key of ${name}, so it may not be from them.`, PANEL_BAD);
  return known !== null ? panelLine(`✓ Signed by ${esc(known)}, whom you know.`, 'color:#2fe6a0;') : panelLine(`Signed by somebody who calls themselves ${name}. They are not among your contacts.`);
}

function row(one: OwnLetter): string {
  const { kind, letter: { to, by }, copies, mine, open, known, here } = one;
  const [name, loud] = [esc(to.name), esc(to.name.toUpperCase())];
  const words = mine ? [`<b>A letter for you</b>${copies > 1 ? ` · ${copies} COPIES` : ''}`, `It says that it is from ${esc(by.name)}.`] : [`<b>A letter for ${name}</b>${copies > 1 ? ` · ${copies} COPIES` : ''}`, `From ${esc(by.name)}. Only ${name} can open it.`];
  const chips = mine ? [panelChip(open ? 'PUT IT AWAY' : 'OPEN IT', `open:${kind}`, open !== undefined)]
    : here ? [panelChip(`GIVE IT TO ${loud}`, `hand:${kind}`)] : [panelChip(`PUT IT IN A CRATE FOR ${loud}`, `post:${kind}`)];
  return `<div style="display:flex; gap:10px; align-items:flex-start;">${sheetImage(kind, 72)}<div style="flex:1 1 0; min-width:0; display:flex; flex-direction:column; gap:3px;">${words.map((line) => panelLine(line)).join('')}${panelChips(chips)}</div></div>`
    + (!open ? '' : open.is ? page(open.is) + signedWords({ letter: one.letter, open, known }) : panelLine('What is in it makes no sense: somebody has spoiled it on its way.', PANEL_BAD));
}

/** `refused`: why nothing came of the last button, if so. */
export function lettersPart(all: readonly OwnLetter[], refused: string): string {
  if (all.length === 0) return '';
  // (Their own first.)
  const own = [...all.filter(({ mine }) => mine), ...all.filter(({ mine }) => !mine)];
  return panelTitle('✉️ LETTERS') + own.map(row).join('') + (refused ? panelLine(refused, PANEL_BAD) : '')
    + (own.every(({ mine, here }) => mine || here) ? '' : panelLine('Send the crate to the station where they are, and say what whoever brings it gets. Or take it there yourself.'));
}

/** Why it is in no crate. */
export const postRefusal = (why: NotHung): string => (why === 'gone' ? 'It is not in your pack any more.' : why === 'unsaved' ? 'This browser can keep nothing, so it stays in your pack.'
  : why === 'heavy' ? 'The ship can carry nothing more, not even a letter.' : outRefusal(why, 'crate'));
