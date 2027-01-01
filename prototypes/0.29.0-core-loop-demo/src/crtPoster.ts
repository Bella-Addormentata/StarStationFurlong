/**
 * 🖼️ TYPE's page for posters on the computer desk (posters.ts; Dorkmo, 2026-12-31: "Perhaps we could also print posters to stick in the wall?"):
 * big letters, a smaller line, a picture from the CAMERA of the player's phone, 🗓️ a month with the days of the rare rocks (almanac.ts), an ink, and
 * a frame. The sheet in the middle is how it comes out of the printer, in the amber of the screen.
 *
 * It is made in no time, so there is nothing to wait for as there is with a book (crtTypeApp.ts, which prints it).
 *
 * What it says is pinned by posters.test.ts.
 */

import { monthName, monthsFrom } from './almanac';
import { isSheet, type Single } from './books';
import { button, el, nameInput, pane } from './crtCad';
import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { mountPhotos, press } from './crtPhotos';
import { listed, oreInfo, oreName } from './ore';
import { PIXEL_ADVANCE, drawPixelText } from './pixelFont';
import { NEW, drafted, keepPoster, posterDraft, type PosterDraft } from './posterDraft';
import { paintSheet, sheetCanvas, sizeOf } from './posterPaint';
import { INKS, LOOKS, MAX_HEADLINE, MAX_LINE, nameOfSheet } from './posters';
import type { Colours } from './sheetKit';
import { dyeOf, type DyeId } from './yarn';

/** Paper and ink as an amber screen has them. */
export const ON_SCREEN: Colours = { paper: AMBER.hot, ink: AMBER.black };

/** What the button of an ink says: its colour, and what it is made of. */
export function inkName(id: DyeId): string {
  const { names, ores } = dyeOf(id);
  return `${names.normal}${ores.length > 0 ? `: ${listed(ores.map((ore) => oreName(oreInfo(ore), 1)))}` : ''}`.toUpperCase();
}
export const EMPTY_SHEET = 'WRITE SOMETHING IN BIG LETTERS, OR PICK A PICTURE OR A MONTH.';

/** What one of them is called. */
export const nameOfSingle = (is: Single): string => (isSheet(is) ? nameOfSheet(is) : is.what === 'letter' ? `For ${is.to.name}` : is.title);

let tube: { of: string; canvas: HTMLCanvasElement | null } | null = null;
/** A page like that on the desk's tube in the room, in the middle of its window. */
export function paintSheetOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }, sheet: Single | null): void {
  const of = JSON.stringify(sheet);
  if (tube?.of !== of) tube = { of, canvas: sheet && sheetCanvas(sheet, ON_SCREEN) };
  if (tube.canvas && ctx.drawImage) {
    const { w, h } = sizeOf(sheet!);
    const by = Math.min((rect.w - 8) / w, (rect.h - 8) / h);
    const [wide, high] = [Math.round(w * by), Math.round(h * by)];
    ctx.drawImage(tube.canvas, rect.x + Math.round((rect.w - wide) / 2), rect.y + Math.round((rect.h - high) / 2), wide, high);
    return;
  }
  drawPixelText(ctx, [...(sheet ? nameOfSingle(sheet) : 'A SHEET OF PAPER').toUpperCase()].slice(0, Math.floor((rect.w - 8) / PIXEL_ADVANCE)).join(''), rect.x + 4, rect.y + 3, AMBER.white);
}

/** The sheet in the middle of the window, as it comes out of the printer. `empty`: what it says for as long as there is nothing on it. */
export function mountSheet(empty = ''): { sheet: HTMLElement; show(is: Single | null): void } {
  const sheet = el('div', 'crtt-sheet');
  const [canvas, none] = [el('canvas'), el('span', 'crtd-dim', empty)];
  canvas.setAttribute('role', 'img');
  sheet.append(canvas, none);
  let painted = '';
  return {
    sheet,
    show(is) {
      const now = JSON.stringify(is);
      if (now === painted) return;
      painted = now;
      canvas.style.display = is ? '' : 'none';
      none.style.display = is ? 'none' : '';
      const c2d = canvas.getContext('2d');
      if (!is || !c2d) return;
      const { w, h } = sizeOf(is);
      if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
      paintSheet(c2d, is, ON_SCREEN);
      canvas.setAttribute('aria-label', `How it is printed: ${nameOfSingle(is)}`);
    },
  };
}

/** A page of TYPE for something that is one sheet: a poster, 📰 or a newspaper (crtNews.ts). */
export interface SheetPage {
  /** What goes over it, beside it, and into the middle of the window. */
  file: HTMLElement[];
  left: HTMLElement[];
  sheet: HTMLElement;
  /** Bring it up to date. */
  refresh(): void;
  unmount(): void;
}

/** `changed`: there is something else on it. `told`: say this. `done`: they are through with writing. */
export interface SheetPageDeps { changed(): void; told(words: string): void; done(): void }
export function mountPosterPage({ changed, told, done }: SheetPageDeps): SheetPage {
  const change = (part: Partial<PosterDraft>): void => {
    if (!keepPoster({ ...posterDraft(), ...part })) told('THIS BROWSER CAN KEEP NOTHING');
    changed();
  };
  const big = nameInput('Big letters', MAX_HEADLINE, (title) => change({ title }), done);
  const small = nameInput('A smaller line under them', MAX_LINE, (line) => change({ line }), done);
  [big.placeholder, small.placeholder] = ['BIG LETTERS', 'A SMALLER LINE'];
  // (It is on the poster as it is written here.)
  big.style.cssText = 'flex: 1 1 8em; width: 0; text-transform: none;';
  small.style.cssText = 'flex: 2 1 12em; width: 0; text-transform: none;';
  const photos = mountPhotos({ pick: change, told, is: posterDraft });
  const anew = button('A NEW ONE', () => {
    photos.forget();
    change({ ...NEW, picture: undefined, photo: undefined, month: undefined });
    big.focus({ preventScroll: true });
  });

  // ── What else there is to choose ──
  const [looks, inks, months] = [el('div', 'crtt-list'), el('div', 'crtt-list'), el('div', 'crtt-list')];
  const looked = LOOKS.map(({ look, name }) => ({ look, b: button(name, () => change({ look })) }));
  const inked = INKS.map((ink) => ({ ink, b: button(inkName(ink), () => change({ ink })) }));
  looks.append(...looked.map(({ b }) => b));
  inks.append(...inked.map(({ b }) => b));
  // 🗓️ (No month, this one, and those after it. One that is over by now is there for as long as it is on the poster.)
  let dated: Array<{ month: number | undefined; b: HTMLButtonElement }> = [];
  function showMonths(on: number | undefined): void {
    const all = [undefined, ...[...new Set([...(on === undefined ? [] : [on]), ...monthsFrom(Date.now())])].sort((a, b) => a - b)];
    if (all.length === dated.length && all.every((month, i) => month === dated[i].month)) return;
    dated = all.map((month) => ({ month, b: button(month === undefined ? 'NO CALENDAR' : monthName(month).toUpperCase(), () => change({ month })) }));
    months.replaceChildren(...dated.map(({ b }) => b));
  }

  const { sheet, show } = mountSheet(EMPTY_SHEET);
  function refresh(): void {
    const draft = posterDraft();
    for (const [input, is] of [[big, draft.title], [small, draft.line]] as const) if (document.activeElement !== input) input.value = is;
    photos.refresh(draft);
    showMonths(draft.month);
    for (const { month, b } of dated) press(b, month === draft.month);
    for (const { look, b } of looked) press(b, look === draft.look);
    for (const { ink, b } of inked) press(b, ink === draft.ink);
    show(drafted(draft));
  }

  return {
    file: [big, small, anew],
    left: [pane('PICTURE', photos.list), pane('CALENDAR', months), pane('LOOK', looks), pane('INK', inks)],
    sheet,
    refresh,
    unmount: () => photos.unmount(),
  };
}
