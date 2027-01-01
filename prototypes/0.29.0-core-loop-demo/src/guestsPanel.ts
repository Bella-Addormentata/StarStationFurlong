/**
 * 📒 What there is to say at a guest book (guestBookUI.ts): whose it is, what guests wrote in it, and why something can't be done.
 *
 * Pure: strings in, HTML out. Pinned by guestBook.test.ts.
 */

import type { Crate } from './crates';
import { MAX_ENTRY, guestsWords, type GuestBook } from './guestBook';
import type { Written, tearOut, writeIn } from './guestsHere';
import { escapeHtml as esc } from './htmlEscape';
import { howLong } from './letters';
import { PANEL_BAD, panelChip, panelLine, panelTitle } from './machinePanel';
import { dateOf } from './news';
import { noteAge } from './noteAge';

export function guestsHeadHtml({ crate, book, entries, now }: { crate: Crate | null; book: GuestBook | null; entries: number; now: number }): string {
  if (!crate || !book) return panelTitle('📒 GUEST BOOK') + panelLine(crate ? 'Your game does not know yet what this one is.' : 'It is not there any more.');
  return [
    panelTitle(`📒 ${esc(book.title.toUpperCase())}`),
    panelLine(`${esc(book.by.name)} began it on ${esc(dateOf(book.day))}. ${guestsWords(entries)}.`),
    panelLine(entries > 0 && now > 0 ? 'Write something in it, once a day. Everybody here can read it.' : 'Be the first to write something in it. Everybody here can read it.'),
  ].join('');
}
/** Beside the button. */
export function roomLeft(text: string): string {
  const left = MAX_ENTRY - howLong(text);
  return left === 0 ? 'It is full.' : `${left} more ${left === 1 ? 'letter' : 'letters'}`;
}

export interface GuestsState {
  crate: Crate | null;
  entries: readonly Written[];
  /** The player's key, and whether they may edit the room. */
  me: string;
  edits: boolean;
  /** The entry that they pressed once to tear out. */
  sure: string;
  refused: string;
  now: number;
}
export function guestsListHtml({ crate, entries, me, edits, sure, refused, now }: GuestsState): string {
  const mine = crate?.label.by.key === me;
  return [
    refused ? panelLine(refused, PANEL_BAD) : '',
    ...entries.map(({ key, text, by, at }) => `<div style="padding:10px 12px; border-radius:4px; background:#f4efe2; color:#2c2a33; font-size:12px; line-height:1.5; overflow-wrap:anywhere;">
      <div style="white-space:pre-wrap;">${esc(text)}</div>
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:4px; font-size:11px; color:#6b6476;"><span><b>${by.key === me ? 'You' : esc(by.name)}</b> · ${noteAge(Math.min(at, now), now)}</span>${
        by.key === me || edits ? `<button type="button" data-press="tear:${esc(key)}" style="border:0; background:none; padding:6px 0; color:#9a3a22; font:inherit; font-weight:800; cursor:pointer;">${sure === key ? 'PRESS AGAIN' : 'TEAR IT OUT'}</button>` : ''}</div></div>`),
    crate && edits ? panelChip('TAKE THE BOOK DOWN', 'down') + (mine ? '' : panelLine(`It is ${esc(crate.label.by.name)}’s, and waits for them on the PACK page of their phone then.`)) : '',
  ].join('');
}

const COMING = 'This room is still coming in: try again in a moment.';
export const writeRefusal = (why: NonNullable<ReturnType<typeof writeIn>>): string => (why === 'coming' ? COMING : why === 'late' ? 'The book is full of what others wrote later than that. Is the clock of your computer right?' : 'Write something first.');
export const tearRefusal = (why: NonNullable<ReturnType<typeof tearOut>>): string => (why === 'coming' ? COMING : 'Only who wrote it, or may edit this room, can tear it out.');

/** What whoever hung it up is told. */
export function newGuestsWords({ title, who }: { title: string; who: ReadonlyArray<{ name: string }> }): string {
  const names = who.slice(0, 3).map(({ name }) => name);
  const all = who.length > 3 ? `${names.join(', ')} and ${who.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `📒 ${all} wrote in your guest book “${title}”.`;
}
