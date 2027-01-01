/**
 * 📖 Paper and books at a WORKBENCH (Dorkmo, 2026-12-31: "Then you could print the books and bind them at a workbench"): cotton out of the
 * player's pack becomes paper there, and pages that were printed (crtTypeApp.ts) get a cover, of card, which is a stack of paper more, or of a
 * roll of fabric that somebody knitted. One roll is enough for four books, and what is left of it is yarn again.
 *
 * All of that is done at once, out of the pack and into it. (The work in a book is to write it.) Pinned by bookBench.test.ts.
 */

import { PAPER, isPages, type BookKind, type PageKind } from './bookKinds';
import { bookIn, helpsWords, isSingleIn, kindOfPrint, plainTitle, unsignedWords, type Cover } from './books';
import { coverImage } from './coverPaint';
import { escapeHtml as esc } from './htmlEscape';
import { FABRIC_TAKES } from './knit';
import { goodsOf } from './knitting';
import { PANEL_BAD, panelChip, panelChips, panelLine } from './machinePanel';
import { printsIn, rollsIn, type OreCount, type SomeOre } from './ore';
import { readPack, turnInto, withPack } from './orePack';
import { isRoll, type RollKind } from './rollKinds';
import { rollChip } from './rollPanel';
import { knitOn } from './rolls';
import { isSignedBook } from './storiesHere';

/** Stacks of paper out of a unit of cotton. */
export const PAPERS = 2;
export const paperOf = (cotton: number): { takes: SomeOre; gives: SomeOre } => ({ takes: { cotton }, gives: { [PAPER]: PAPERS * cotton } });

export type CoverOf = 'card' | RollKind;
/** So many books get a cover out of one roll. */
export const A_ROLL = FABRIC_TAKES;

export interface Binding { takes: SomeOre; gives: SomeOre; kind: BookKind; copies: number }
/** Bind so many copies in that, out of this pack. Null: it is not all in there, or nobody here knows what is on those pages. */
export function bindingOf(pages: PageKind, cover: CoverOf, copies: number, pack: OreCount): Binding | null {
  const book = bookIn(pages);
  const knit: Cover | null = cover === 'card' ? 'card' : knitOn(cover);
  if (!book || book.cover || !knit || !(copies >= 1) || copies > (pack[pages] ?? 0)) return null;
  const kind = kindOfPrint({ ...book, cover: knit }) as BookKind;
  const gives: SomeOre = { [kind]: copies };
  if (cover === 'card' || knit === 'card') return (pack[PAPER] ?? 0) < copies ? null : { takes: { [pages]: copies, [PAPER]: copies }, gives, kind, copies };
  if (copies > A_ROLL || (pack[cover] ?? 0) < 1) return null;
  // What is left of the roll is yarn: of the one that there is most of in it the first is used, and so on.
  const left = Object.entries(goodsOf(knit)).filter(([, n]) => n > 0);
  for (let used = 0; used < copies; used++) left.sort(([, a], [, b]) => b - a)[0][1]--;
  return { takes: { [pages]: copies, [cover]: 1 }, gives: { ...gives, ...Object.fromEntries(left.filter(([, n]) => n > 0)) }, kind, copies };
}

/** How many copies a press binds: all of them, as far as the cover goes. */
export function copiesFor(pages: PageKind, cover: CoverOf, pack: OreCount): number {
  const all = Math.min(pack[pages] ?? 0, cover === 'card' ? pack[PAPER] ?? 0 : A_ROLL);
  return bindingOf(pages, cover, all, pack) ? all : 0;
}

// ── In words ─────────────────────────────────────────────────────────────────

const copiesWords = (n: number): string => (n === 1 ? 'A COPY' : `${n} COPIES`);
/** What a WORKBENCH has to say of it. `said`: what came of the last button, and whether that is bad news. */
export function bookBenchHtml(pack: OreCount, said: { text: string; bad: boolean } | null): string {
  // (🖼️ A poster is hung up as it is, ✉️ and a letter given away.)
  const [cotton, paper, pages, rolls] = [pack.cotton, pack[PAPER] ?? 0, printsIn(pack).filter(isPages).filter((kind) => !isSingleIn(kind)), rollsIn(pack).filter((kind) => knitOn(kind) !== null)];
  const box = (...parts: string[]): string => `<div style="padding:9px 10px; border:1px solid rgba(212,168,75,0.35); border-radius:6px; background:rgba(212,168,75,0.07); display:flex; flex-direction:column; gap:5px;">${parts.join('')}</div>`;
  return [
    said ? panelLine(esc(said.text), said.bad ? PANEL_BAD : 'color:#2fe6a0;') : '',
    box(panelLine('<b>📄 PAPER</b> · at once', 'color:#f0c060;'),
      panelLine(`A unit of cotton out of your pack makes ${PAPERS} stacks. You have ${cotton} cotton, and ${paper} ${paper === 1 ? 'stack' : 'stacks'} of paper.`),
      cotton > 0 ? panelChips([panelChip(`MAKE ${PAPERS}`, 'paper:1'), ...(cotton > 1 ? [panelChip(`MAKE ${PAPERS * cotton}, OUT OF ALL OF IT`, `paper:${cotton}`)] : [])])
        : panelLine('Cotton grows on a plant rack.', PANEL_BAD)),
    ...pages.map((kind) => {
      const book = bookIn(kind);
      if (!book) return box(panelLine('A bundle of pages. Your game does not know yet what is on them.'));
      const covers: string[] = [];
      const card = copiesFor(kind, 'card', pack);
      if (card > 0) covers.push(panelChip(`BIND ${copiesWords(card)} IN CARD`, `bind:${kind}:card:${card}`));
      for (const roll of rolls) {
        const n = copiesFor(kind, roll, pack);
        if (n > 0) covers.push(rollChip(roll, `bind:${kind}:${roll}:${n}`, undefined, `BIND ${copiesWords(n)} IN THIS`));
      }
      return box(`<div style="display:flex; gap:10px;">${coverImage(kind, 48)}<div style="flex:1 1 0; min-width:0;">${
        panelLine(`<b>📖 ${esc(book.title)}</b> · ${copiesWords(pack[kind])}`, 'color:#f0c060;')}${panelLine(`${plainTitle(book)}, by ${esc(book.by.name)}`)}${isSignedBook(book) ? '' : panelLine(esc(unsignedWords(book)), PANEL_BAD)}${panelLine(helpsWords(book))}</div></div>`,
        covers.length > 0 ? panelChips(covers) : panelLine('It takes a stack of paper more for each cover of card.', PANEL_BAD));
    }),
    panelLine(pages.length === 0 ? '📖 Write a book on what you are good at, or a recipe book, with TYPE on a desk computer, and print it. Its pages are bound here.'
      : `A cover of card takes a stack of paper more. A roll of fabric covers up to ${A_ROLL} books, and what is left of it is yarn again.`),
  ].join('');
}

/** A button of that was pressed. What came of it. */
export async function pressBookBench(what: string): Promise<{ text: string; bad: boolean } | null> {
  const [verb, first, cover, copies] = what.split(':');
  if (verb === 'paper') {
    const cotton = Number(first);
    if (!Number.isInteger(cotton) || cotton < 1) return null;
    const { takes, gives } = paperOf(cotton);
    const is = await withPack(() => turnInto(takes, gives));
    return is ? { text: `✅ ${PAPERS * cotton} stacks of paper are in your pack.`, bad: false } : { text: 'There is no room for that much paper in your pack, or no cotton in it any more.', bad: true };
  }
  if (verb !== 'bind' || !isPages(first) || (cover !== 'card' && !isRoll(cover))) return null;
  const bound = await withPack(() => {
    const is = bindingOf(first, cover, Number(copies), readPack());
    return is && turnInto(is.takes, is.gives) ? is : null;
  });
  const title = bookIn(first)?.title ?? '';
  return bound ? { text: `✅ ${bound.copies === 1 ? 'A copy' : `${bound.copies} copies`} of “${title}” ${bound.copies === 1 ? 'is' : 'are'} bound, and in your pack. Read it, or give it to somebody.`, bad: false }
    : { text: 'There is not all of that in your pack any more, or no room for what is left of the roll.', bad: true };
}
