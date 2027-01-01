/**
 * 🎟️ What the PACK page of the phone (packApp.ts) says of tickets (tickets.ts): those that the player can hand in, those that they made themselves, and
 * the punched ones that are left of it.
 *
 * Pure: strings in, HTML out. Pinned by tickets.test.ts.
 */

import type { PageKind } from './bookKinds';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { dateOf } from './news';
import { sheetImage } from './posterPaint';
import { goodFor, type Ticket } from './tickets';
import type { Came, CameIn } from './ticketsHere';

export interface OwnTicket {
  kind: PageKind;
  ticket: Ticket;
  copies: number;
  /** Is it signed by whoever it says made it? */
  genuine: boolean;
  /** Did the player make it? */
  mine: boolean;
  /** Is whoever made it in this room? */
  here: boolean;
  /** They pressed once to hand it in. */
  sure: boolean;
}

function row({ kind, ticket, copies, genuine, mine, here, sure }: OwnTicket): string {
  const { title, line, good, by, punched } = ticket;
  const name = esc(by.name);
  const words = [`<b>${esc(title)}</b>${copies > 1 ? ` · ${copies} ${punched ? 'PUNCHED ONES' : 'TICKETS'}` : ''}`, `${goodFor(good).icon} ${goodFor(good).says[0]}${goodFor(good).says.slice(1).toLowerCase()}${line ? `: ${esc(line)}` : ''}`].map((text) => panelLine(text));
  const chips: string[] = [];
  if (!genuine) words.push(panelLine(`It isn’t signed with the key of ${name}: it is good for nothing.`, PANEL_BAD));
  else if (punched) {
    words.push(panelLine(`Punched on ${esc(dateOf(punched.day))}, and a keepsake now.`));
    chips.push(panelChip('THROW IT AWAY', `bin:${kind}`));
  } else if (mine) words.push(panelLine('Yours to give away, or to swap for something.'));
  else if (here) chips.push(panelChip(sure ? 'PRESS AGAIN: IT IS PUNCHED THEN' : `HAND IT IN TO ${esc(by.name.toUpperCase())}`, `punch:${kind}`, sure));
  else words.push(panelLine(`Hand it in where ${name} is.`));
  return `<div style="display:flex; gap:10px; align-items:flex-start;">${sheetImage(kind, 96)}<div style="flex:1 1 0; min-width:0; display:flex; flex-direction:column; gap:3px;">${words.join('')}${chips.length > 0 ? panelChips(chips) : ''}</div></div>`;
}

/** What was handed in to the player, as they see it at the door: of each of the last few kinds how many, and by whom. */
function cameRow({ title, printed, total, by }: CameIn): string {
  const [names, more] = [by.slice(-12), by.length - 12];
  const who = `${names.map((one) => `${esc(one.name)}${one.many > 1 ? ` (${one.many})` : ''}`).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
  return panelLine(`<b>${esc(title)}</b>: ${total} handed in to you, by ${who}.${printed > 0 ? ` You printed ${printed}.` : ''}`) + (printed > 0 && total > printed ? panelLine('Somebody hands in the same ticket again.', PANEL_BAD) : '');
}

/** `came`: what was handed in to them. `refused`: why nothing came of the last button, if so. */
export function ticketsPart(all: readonly OwnTicket[], came: readonly CameIn[], refused: string): string {
  if (all.length === 0 && came.length === 0) return '';
  // (Those first that are good for something here, and last what is only a keepsake.)
  const rank = ({ ticket, here, mine }: OwnTicket): number => (ticket.punched ? 3 : mine ? 2 : here ? 0 : 1);
  return panelTitle('🎟️ TICKETS') + [...all].sort((a, b) => rank(a) - rank(b)).map(row).join('') + came.slice(0, 6).map(cameRow).join('') + (refused ? panelLine(refused, PANEL_BAD) : '');
}

/** Why one isn't punched. */
export const punchRefusal = (why: 'away' | 'gone' | 'unsaved'): string => (why === 'away' ? 'They are not here any more, so it is as good as it was.' : why === 'gone' ? 'It is not in your pack any more.' : 'This browser can keep nothing, so your ticket stays as it is.');
/** What the one hears who handed it in… */
export const punchedWords = ({ title, by }: Ticket): string => `🎟️ Your ticket “${title}” is punched, and ${by.name} hears of it. What is left of it is in your pack, to keep.`;
/** …and who made it. */
export const handedInWords = ({ who, ticket: { title, good }, many, over }: Came): string =>
  `🎟️ ${who.name} handed in a ticket of yours, “${title}”: ${goodFor(good).says.toLowerCase()}.${many > 1 ? ` That is number ${many} from them.` : ''}${over ? ' Take care: more of these came in than you ever printed.' : ''}`;
