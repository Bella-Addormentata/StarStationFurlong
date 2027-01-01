/**
 * 📖 The bar at the top of the screen for as long as the player's fox has a skill book in its paws: which one that is, how far they
 * are with it, a line out of it, and buttons to read it, shut it and put it away. The reading itself is in readingHere.ts, and goes on
 * by itself: nobody has to look on.
 *
 * 📔 But a story or a photo album (stories.ts) they read themselves: the page that is open is on the bar, with what the author wrote and the picture
 * there, and buttons to turn it.
 *
 * What it says is pinned by readingHere.test.ts.
 */

import { BAR_CSS, barButton, barTop } from './armsBar';
import { aboutWords, beenWords, farWords, helpsWords, minutesWords, msToRead, plainTitle, unsignedWords, volumeOf, type Book, type StoryBook } from './books';
import { hasRead } from './booksRead';
import { readAt } from './bookTexts';
import { coverImage } from './coverPaint';
import { escapeHtml as esc } from './htmlEscape';
import { showLive } from './machinePanel';
import { bookInPaws, pageOpen, readBook, shutBook, tendReading, turnPages, type OpenBook } from './readingHere';
import { skillLevel } from './skillsHere';
import { lentFrom, takeInPaws, tendLent } from './spoolHere';
import { isSignedBook } from './storiesHere';
import { PAGE, photoUrl } from './storyPaint';

export interface ReadingState extends OpenBook {
  /** Have they read all of it before? And how good are they at it themselves? */
  read: boolean;
  level: number;
  /** 📚 Is it off a bookshelf in this room (shelfHere.ts)? */
  lent: boolean;
  /** 📔 The page of a story that is open, from 0 on, and is that signed by who it says wrote it? */
  page: number;
  signed: boolean;
}

const GOOD = 'color:#2fe6a0;';
const PALE = 'color:#b8a57a;';

/** What it is to them, before they begin. */
export function forThem({ read, level }: Pick<ReadingState, 'read' | 'level'>, book: Book): string {
  if (book.what === 'story') return `${read ? '✓ You have read it. ' : ''}${aboutWords(book)}.`;
  if (book.what !== 'skill') return read ? '✓ You can make all that is in it.' : `${aboutWords(book)}.`;
  if (level >= book.to) return `You are at level ${level} yourself. It has nothing new for you.`;
  if (read) return `✓ You have read it. ${helpsWords(book)}`;
  const from = level < volumeOf(book.vol).from ? ` You are at level ${level} now.` : '';
  return `${helpsWords(book)}${from}`;
}

/** A page of a story, as it is printed. */
export function pageHtml({ pages }: Pick<StoryBook, 'pages'>, at: number): string {
  const { text, picture } = pages[at];
  const src = picture && photoUrl(picture);
  return `<span style="display:block; margin:6px 0; padding:12px 14px; max-height:min(46vh, 420px); overflow-y:auto; border-radius:3px; background:${PAGE.paper}; color:${PAGE.ink}; font-size:13px; line-height:1.5; letter-spacing:0; overflow-wrap:anywhere;">${
    picture ? `<img src="${esc(src ?? '')}" alt="A photo" width="360" style="display:block; max-width:100%; margin:0 auto${text ? ' 10px' : ''}; image-rendering:pixelated;">` : ''}${text ? `<span style="white-space:pre-wrap;">${esc(text)}</span>` : ''}</span>`;
}

export function readingHtml(state: ReadingState): string {
  const { kind, book, part, reads, open, read, lent } = state;
  const away = lent ? barButton('PUT IT BACK', 'away', 'Onto the shelf') : barButton('PUT IT AWAY', 'away', 'Back into your pack');
  const bar = (picture: string, lines: readonly string[], ...buttons: string[]): string =>
    `${picture}<span style="flex:1 1 190px; min-width:0;">${lines.join('<br>')}</span><span style="display:flex; gap:10px; margin-left:auto;">${buttons.join('')}</span>`;
  if (!book) return bar('', ['📖 A book. Your game does not know yet what is in it.'], away);
  const title = `<b>${esc(book.title)}</b> <span style="${PALE}">by ${esc(book.by.name)}</span>`;
  if (book.what === 'story') {
    const forged = state.signed ? [] : [`<span style="color:#ff9a7a;">${esc(unsignedWords(book))}</span>`];
    const pages = book.pages.length;
    if (reads) {
      const turn = pages === 1 ? [] : [...(state.page > 0 ? [barButton('◂ BACK', 'turn:-1', 'The page before')] : []), barButton(state.page === pages - 1 ? 'PAGE 1 AGAIN' : 'NEXT ▸', 'turn:1', 'Turn the page', true)];
      return `<span style="flex:1 1 100%; min-width:0;">${title} <span style="${PALE} float:right;">${farWords(book, part)}</span>${forged.map((line) => `<br>${line}`).join('')}${pageHtml(book, state.page)}</span><span style="display:flex; flex-wrap:wrap; justify-content:flex-end; gap:10px; margin-left:auto;">${[...turn, barButton('SHUT IT', 'shut', 'You can go on later'), away].join('')}</span>`;
    }
    return bar(coverImage(kind, 48), [title, `<span style="${read ? GOOD : PALE}">${forThem(state, book)}</span>`, ...(part > 0 && part < 1 ? [`${beenWords(book, part)}.`] : []), ...forged],
      barButton(part > 0 && part < 1 ? 'READ ON' : read ? 'READ IT AGAIN' : 'READ IT', 'read', 'Page by page', true), away);
  }
  const percent = Math.floor(100 * part);
  const goes = `<span role="progressbar" aria-label="Read" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" style="display:block; height:5px; margin:4px 0; border-radius:3px; background:rgba(240,192,96,0.16); overflow:hidden;"><span style="display:block; height:100%; width:${percent}%; background:#2fe6a0;"></span></span>`;
  const left = `${minutesWords((1 - part) * msToRead(book))} to go`;
  if (reads) {
    return bar(coverImage(kind, 48), [`${title}${goes}<i style="color:#e0e2ee;">“${esc(readAt(book, part))}”</i>`,
      open ? `<span style="${PALE}">${percent}% read, ${left}. You needn't look on.</span>` : '<span style="color:#ff9a7a;">Stand still or sit down somewhere, and your fox reads on.</span>'],
      barButton('SHUT IT', 'shut', 'You can go on later'), away);
  }
  return bar(coverImage(kind, 48), [title, ...(book.title === plainTitle(book) ? [] : [`<span style="${PALE}">${plainTitle(book)}</span>`]), `<span style="${read ? GOOD : PALE}">${esc(forThem(state, book))}</span>`, ...(part > 0 ? [`${percent}% read.`] : [])],
    barButton(part > 0 ? 'READ ON' : read ? 'READ IT AGAIN' : 'READ IT', 'read', `It takes ${left.replace(' to go', '')}`, !read), away);
}

export interface ReadingDeps {
  /** Is there room for the bar: the room on screen as one walks in it, and no other bar? */
  free(): boolean;
  /** Where the player's fox is, and has it its paws free: not at a machine? */
  at(): { x: number; z: number };
  pawsFree(): boolean;
  /** They have read this to its end. */
  done(says: string): void;
  /** 📚 The one off a bookshelf is out of their paws, as this says. */
  gone(says: string): void;
}

/** What they are told of that: they left the room, or somebody took it along. */
export const goneWords = (why: 'left' | 'taken'): string => (why === 'left'
  ? '📚 The book stayed on its shelf. You can read on when you are back.'
  : '📚 Somebody took that book along. How far you were with it is not forgotten.');

/** So long a fox stands before it reads, ms, and what it moves at the most then, m a frame. */
const STANDS_MS = 400;
const STILL = 0.004;
/** So often it goes on while the page is behind another one, ms. (Browsers make that a minute after a while.) */
const HIDDEN_MS = 1_000;
/** It has more to say than the other bars, and is wider where there is room for that, px. */
const WIDEST = 720;

export class ReadingBar {
  private readonly bar = document.createElement('div');
  private readonly show: () => void;
  private was = { x: NaN, z: NaN };
  private movedAt = -Infinity;

  constructor(private readonly deps: ReadingDeps) {
    this.bar.id = 'reading-bar';
    this.bar.style.cssText = `${BAR_CSS} max-width: min(${WIDEST}px, max(560px, calc(100vw - 320px)), calc(100vw - 24px));`;
    document.body.appendChild(this.bar);
    this.show = showLive(this.bar, {
      html: () => {
        const state = bookInPaws();
        const story = state?.book?.what === 'story' ? state.book : null;
        return state ? readingHtml({ ...state, page: story ? pageOpen(state.kind, story) : 0, signed: isSignedBook(state.book), read: state.book !== null && hasRead(state.book), level: state.book?.what === 'skill' ? skillLevel(state.book.skill) : 0, lent: lentFrom() !== null }) : '';
      },
      press: (what) => {
        const kind = bookInPaws()?.kind;
        if (what === 'read' && kind) readBook(kind, lentFrom());
        else if (what === 'shut') shutBook();
        else if (what.startsWith('turn:')) turnPages(Number(what.slice(5)));
        else if (what === 'away') takeInPaws(null);
      },
    });
    // (A page behind another one has no frames, and nobody has to look on.)
    window.setInterval(() => { if (document.hidden) this.tend(performance.now()); }, HIDDEN_MS);
  }

  private shownAt = -Infinity;

  /** They read on for as long as their fox is still. Was that the end of the book just now? */
  private tend(now: number): boolean {
    const [at, lost] = [this.deps.at(), tendLent()];
    if (lost) this.deps.gone(goneWords(lost.why));
    if (!(Math.hypot(at.x - this.was.x, at.z - this.was.z) <= STILL)) this.movedAt = now;
    this.was = { x: at.x, z: at.z };
    const done = tendReading(now - this.movedAt >= STANDS_MS && this.deps.pawsFree());
    if (done) this.deps.done(done.says);
    return done !== null;
  }

  /** Once a frame. */
  update(now = performance.now()): void {
    const done = this.tend(now);
    // (Twice a second is often enough for what it says.)
    if (now - this.shownAt < 500 && !done) return;
    this.shownAt = now;
    const up = this.deps.free() && bookInPaws() !== null;
    this.bar.style.display = up ? 'flex' : 'none';
    if (!up) return;
    const top = barTop(window.innerWidth);
    this.bar.style.top = top;
    // (On a phone on its side a page is higher than the screen: then all of it scrolls, and its buttons are never out of reach.)
    this.bar.style.maxHeight = `calc(100dvh - ${top} - 12px)`;
    this.bar.style.overflowY = 'auto';
    this.show();
  }
}
