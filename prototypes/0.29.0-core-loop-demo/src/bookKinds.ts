/**
 * 📖 Paper, printed pages and books are goods like any other: each is a unit in a count of ore (ore.ts) and of cargo (cargo.ts), so
 * they go into packs, crates and sacks and onto swap mats as those do (Dorkmo, 2026-12-31: "Then other players could share and
 * trade them").
 *
 * As with rolls of fabric (rollKinds.ts) the name of one is made out of what is in it, and books.ts knows what that is. Here is only
 * what those need who count them: what players call it, and its colour. Blank paper is pages with nothing on them, all alike.
 *
 * Pure, and nothing but words is imported here: ore.ts needs it. Pinned by books.test.ts.
 */

import { plainWords } from './rollKinds';

/** Pages that were printed and not bound yet, or blank ones… */
export type PageKind = `page${string}`;
/** …and what is bound. */
export type BookKind = `book${string}`;
export type PrintKind = PageKind | BookKind;

/** 📄 A stack of blank paper. */
export const PAPER = 'pageblank' satisfies PageKind;
export const isPages = (kind: unknown): kind is PageKind => typeof kind === 'string' && /^page[a-z]{12}$/.test(kind);
export const isBook = (kind: unknown): kind is BookKind => typeof kind === 'string' && /^book[a-z]{12}$/.test(kind);
export const isPrint = (kind: unknown): kind is PrintKind => kind === PAPER || isPages(kind) || isBook(kind);

export interface PrintInfo {
  kind: PrintKind;
  /** One of them, and more. (Other players give their books titles: there is nothing in it that means something in HTML.) */
  name: string;
  many: string;
  color: number;
  css: string;
}

const WHITE = { color: 0xf4efe2, css: '#f4efe2' } as const;
const BLANK: PrintInfo = { kind: PAPER, name: 'stack of paper', many: 'stacks of paper', ...WHITE };
const infos = new Map<PrintKind, PrintInfo>([[PAPER, BLANK]]);
/** What one is called. (Of one that nobody here knows what is in it only that it is one.) */
export const printInfo = (kind: PrintKind): PrintInfo =>
  infos.get(kind) ?? { kind, ...(isBook(kind) ? { name: 'book', many: 'books' } : { name: 'bundle of printed pages', many: 'bundles of printed pages' }), ...WHITE };
/** Said by books.ts, once it knows. */
export function callPrint(kind: PrintKind, title: string, color: number): void {
  const plain = plainWords(title);
  const [one, many] = isBook(kind) ? ['book', 'books'] : ['bundle of pages', 'bundles of pages'];
  infos.set(kind, { kind, name: `${one} “${plain}”`, many: `${many} “${plain}”`, color, css: isBook(kind) ? cssFor(color) : WHITE.css });
}
/** 🖼️ The same for pages that are a poster, 🗓️ a calendar, 📰 a newspaper, or 🪧 something else with a title. */
export function callSheet(kind: PrintKind, one: 'poster' | 'calendar' | 'newspaper' | 'sign' | 'menu' | 'banner' | 'label' | 'guest book' | 'blueprint', title: string, color: number): void {
  const named = title ? ` “${plainWords(title)}”` : '';
  infos.set(kind, { kind, name: `${one}${named}`, many: `${one}s${named}`, color, css: cssFor(color) });
}
/** ✉️ …or anything else that is a page of its own: what one is called, and more of them. */
export function callSlip(kind: PrintKind, name: string, many: string, color: number): void {
  infos.set(kind, { kind, name: plainWords(name), many: plainWords(many), color, css: cssFor(color) });
}
/** Words in the colour of a dark cover could not be read on a panel, so they are lighter than that. */
function cssFor(color: number): string {
  const parts = [16, 8, 0].map((shift) => (color >> shift) & 255);
  const lift = Math.max(0, 0.62 - Math.max(...parts) / 255 * 0.5);
  return `#${parts.map((part) => Math.round(part + (255 - part) * lift).toString(16).padStart(2, '0')).join('')}`;
}
