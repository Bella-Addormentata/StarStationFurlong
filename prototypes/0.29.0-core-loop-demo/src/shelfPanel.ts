/**
 * 📚 A bookshelf in words (shelfHere.ts): what its panel says (shelfUI.ts), and what a player is told of it.
 *
 * Pure: strings in, HTML out. Pinned by shelfPanel.test.ts.
 */

import type { BookKind } from './bookKinds';
import { aboutWords, beenWords, farWords, nameOfSkill, plainTitle, shortWords, unsignedWords, type Book } from './books';
import { cargoList } from './cargo';
import { coverImage } from './coverPaint';
import { fullBar, letting, owesLine } from './cratePanel';
import { SHELF_LIMIT, type Crate, type CrateLabel, type Named } from './crates';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { noteAge } from './noteAge';
import { listed, oreTotal } from './ore';
import type { Line } from './warehouse';

/** One of the books on it, or in the player's pack. */
export interface ShownBook {
  kind: BookKind;
  /** What is in it, or null: nobody has told this game yet. */
  book: Book | null;
  copies: number;
  /** How many of those the player may move: take along, or put on the shelf. */
  moves: number;
  /** How far they are with it, 0 to 1, whether they read it before, and whether their fox is at it now. */
  part: number;
  read: boolean;
  reads: boolean;
  /** Did whoever it says wrote it sign it, or is it a book that nobody signs? */
  signed: boolean;
}

export interface ShelfState {
  shelf: Crate;
  /** The player's key. */
  me: string;
  on: readonly ShownBook[];
  own: readonly ShownBook[];
  /** The one that they look at, on the shelf. */
  at: string;
  /** Do they have something in their arms? A fox reads with none. */
  arms: boolean;
  /** Units that the ship around it can still carry. */
  left: number;
  /** May they say who can take any of them along, and whom is there to pick from? */
  lets: boolean;
  people: readonly Named[];
  /** Who put what on it, and who took what along, the newest first; and what time it is. */
  log: ReadonlyArray<Pick<Line, 'did' | 'at' | 'what'> & { by: Named }>;
  now: number;
  /** Why nothing came of the last button, if so. */
  refused: string;
}

const LOG_SHOWN = 5;
/** "Bo took 1 book “Hot metal” along". */
export const shelfDid = ({ did, what, by }: Pick<Line, 'did' | 'what'> & { by: Named }, me: string): string =>
  `${by.key === me ? 'You' : by.name} ${did === 'in' ? `put ${cargoList(what)} on it` : `took ${cargoList(what)} along`}`;
const logPart = ({ log, me, now }: ShelfState): string => (log.length === 0 ? '' : panelLine('WHO PUT WHAT ON IT, AND WHO TOOK WHAT:')
  + log.slice(0, LOG_SHOWN).map((line) => panelLine(`<b style="color:#F0C060;">${noteAge(line.at, now)}</b> · ${esc(shelfDid(line, me))}.`)).join(''));

/** Who can take which of them along, to the player at it. */
export function alongLine({ opens }: Pick<CrateLabel, 'opens'>, me: string): string {
  if (opens === 'all') return 'Everybody can take any of them along.';
  const names = [...(opens.some(({ key }) => key === me) ? ['you'] : []), ...opens.filter(({ key }) => key !== me).map(({ name }) => name)];
  return `Everybody can take back what they put here themselves${names.length > 0 ? `, and ${listed(names)} any of them` : ''}.`;
}

const copies = (n: number): string => (n > 1 ? ` · ${n} COPIES` : '');

/** The books side by side, as they stand there: one that is pressed says what it is. */
const covers = ({ on, at }: ShelfState): string => panelChips(on.map(({ kind, book, copies: n, read }) => panelChip(
  // (Three side by side, however long the word is.)
  `<span style="display:flex; flex-direction:column; align-items:center; gap:3px; width:58px; font-size:9px; letter-spacing:0;">${coverImage(kind, 40) || '📖'}<span>${!book ? 'A BOOK' : book.what === 'skill' ? nameOfSkill(book.skill) : book.what === 'recipes' ? 'RECIPES' : plainTitle(book)}</span><span>${read ? '✓ ' : ''}${!book ? '' : book.what === 'skill' ? `VOL. ${book.vol}` : book.what === 'recipes' ? `${book.things.length} IN IT` : shortWords(book)}${n > 1 ? ` ×${n}` : ''}</span></span>`, `look:${kind}`, kind === at,
)));

/** The one that the player looks at, and what they can do with it. */
function lookedAt({ on, at, arms }: ShelfState): string {
  const one = on.find(({ kind }) => kind === at);
  if (!one) return on.length > 0 ? panelLine('Press one to see what it is.') : '';
  const { kind, book, moves, part, read, reads, signed } = one;
  const take = moves > 0 ? [panelChip('TAKE IT ALONG', `take:${kind}`)] : [];
  if (!book) return panelLine('Your game does not know yet what is in this one.') + (take.length > 0 ? panelChips(take) : '');
  return [
    panelLine(`<b>${esc(book.title)}</b>${copies(one.copies)}`, 'color:#e0e2ee;'),
    panelLine(`by ${esc(book.by.name)}`),
    signed ? '' : panelLine(esc(unsignedWords(book)), PANEL_BAD),
    panelLine(esc(aboutWords(book))),
    reads ? panelLine(`Your fox is reading it: ${farWords(book, part)}`, PANEL_GOOD) : read ? panelLine('✓ READ', PANEL_GOOD) : part > 0 ? panelLine(beenWords(book, part)) : '',
    arms ? panelLine('To read it, set down first what is in your arms.') : '',
    panelChips([
      ...(arms ? [] : [reads ? panelChip('SHUT IT', 'shut:') : panelChip(part > 0 && !read ? 'READ ON' : read ? 'READ IT AGAIN' : 'READ IT', `read:${kind}`)]),
      ...take,
    ]),
  ].join('');
}

/** What they can put there, out of their pack. */
function puttingOn({ shelf, own, left }: ShelfState): string {
  if (own.length === 0) return '';
  const [some, full] = [own.filter(({ moves }) => moves > 0), oreTotal(shelf.ore) >= SHELF_LIMIT];
  if (some.length === 0) return panelLine(full || left > 0 ? 'The shelf is full.' : 'The ship can carry no more.', PANEL_BAD);
  return panelLine('PUT ONE OF YOURS ON IT, for everybody to read') + panelChips(some.map(({ kind, book, copies: n }) => panelChip(
    `<span style="display:flex; align-items:center; gap:7px;">${coverImage(kind, 30)}+ ${book ? esc(book.title) : 'A BOOK'}${n > 1 ? ` (${n})` : ''}</span>`, `put:${kind}`,
  )));
}

export function shelfPanelHtml(state: ShelfState): string {
  const { shelf, me, on, lets, people, refused } = state;
  return [
    panelTitle('📚 BOOKSHELF'),
    panelLine('Everybody here can read these. A book that you read here stays on the shelf.'),
    fullBar(shelf.ore, SHELF_LIMIT, 'ON IT'),
    owesLine(shelf),
    covers(state),
    lookedAt(state),
    on.length > 0 ? panelLine(esc(alongLine(shelf.label, me))) : '',
    puttingOn(state),
    refused ? panelLine(refused, PANEL_BAD) : '',
    lets ? letting('You can edit this room, so you say WHO CAN TAKE ANY BOOK ALONG, whoever put it here:', shelf.label, [{ key: me, name: 'you' }, ...people]) : '',
    logPart(state),
  ].join('');
}

/** Where there is no room to keep it for: offline. */
export const noShelfHtml = (): string => panelTitle('📚 BOOKSHELF') + panelLine('Books can stand on it once you are online.');

/** What whoever takes a shelf away is told of the books of others on it. */
export const shelfAwayWords = (books: number): string => ` The ${books === 1 ? 'book' : `${books} books`} that players put on it went with it. They can take theirs back on the PACK page of their phones.`;
/** What a player is told of shelves that were put away with books on them for them. */
export const shelfNews = (books: number): string => `📚 The bookshelf here was put away, with ${books === 1 ? 'a book' : `${books} books`} on it for you. Take ${books === 1 ? 'that' : 'those'} out on the PACK page of your phone.`;
