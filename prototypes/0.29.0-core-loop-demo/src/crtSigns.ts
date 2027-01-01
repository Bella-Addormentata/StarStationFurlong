/**
 * 🪧 TYPE's pages for signs, 🍹 menus, 🎉 banners and 🏷️ labels on the computer desk (signs.ts), 📒 and for a guest book (guestBook.ts). The sheet in the middle is how each comes out of the printer.
 *
 * What they say is pinned by signs.test.ts.
 */

import { button, el, nameInput, pane } from './crtCad';
import { press } from './crtPhotos';
import { inkName, mountSheet, type SheetPage, type SheetPageDeps } from './crtPoster';
import { MAX_TAG, MAX_TAG_LINE } from './crateTag';
import { MAX_GUESTS, PLAIN_GUESTS } from './guestBook';
import { NEW_GUESTS, guestsDraft, guestsNow, keepGuests, type GuestsDraft } from './guestsHere';
import { LOOKS } from './posters';
import { BANNER_LOOKS, MAX_BANNER, MAX_DISH, MAX_MENU, MAX_PRICE, MAX_SIGN, MAX_SIGN_LINE, MOST_DISHES, PICTOS, PLAIN_MENU } from './signs';
import {
  NEW_BANNER, NEW_MENU, NEW_SIGN, NEW_TAG, bannerDraft, bannerNow, keepBanner, keepMenu, keepSign, keepTag, menuDraft, menuNow, signDraft, signNow, tagDraft, tagNow,
  type BannerDraft, type MenuDraft, type SignDraft, type TagDraft,
} from './signsHere';
import { INKS } from './yarn';

export const [EMPTY_SIGN, EMPTY_MENU, EMPTY_BANNER, EMPTY_TAG] = [
  'SAY WHAT IS ON IT, AND IT IS A SIGN.', 'SAY WHAT THERE IS TO HAVE, AND WHAT IT COSTS.', 'WRITE IT IN BIG LETTERS, AND IT IS A BANNER.', 'SAY WHAT IS IN THE CRATE, AND IT IS A LABEL.',
];

/** One of these, each as a button. */
function choice<T>(all: ReadonlyArray<{ is: T; name: string }>, pick: (is: T) => void): { list: HTMLElement; show(on: T): void } {
  const list = el('div', 'crtt-list');
  const each = all.map(({ is, name }) => ({ is, b: button(name, () => pick(is)) }));
  list.append(...each.map(({ b }) => b));
  return { list, show: (on) => { for (const { is, b } of each) press(b, is === on); } };
}
const ofInk = (pick: (ink: (typeof INKS)[number]) => void) => choice(INKS.map((ink) => ({ is: ink, name: inkName(ink) })), pick);

/** A line to write on, as it will be on the sheet. */
function line(label: string, holder: string, most: number, wide: number, on: (words: string) => void, done: () => void): HTMLInputElement {
  const input = nameInput(label, most, on, done);
  input.placeholder = holder;
  input.style.cssText = `flex: ${wide} 1 ${4 + 4 * wide}em; width: 0; text-transform: none;`;
  return input;
}
const fill = (all: ReadonlyArray<readonly [HTMLInputElement, string]>): void => { for (const [input, is] of all) if (document.activeElement !== input && input.value !== is) input.value = is; };
/** Keep it, with this changed. */
const changing = <T>({ changed, told }: SheetPageDeps, draft: () => T, keep: (is: T) => boolean) => (part: Partial<T>): void => {
  if (!keep({ ...draft(), ...part })) told('THIS BROWSER CAN KEEP NOTHING');
  changed();
};

export function mountSignPage(deps: SheetPageDeps): SheetPage {
  const change = changing<SignDraft>(deps, signDraft, keepSign);
  const [big, small] = [line('What is on the sign', 'THIS WAY', MAX_SIGN, 1, (title) => change({ title }), deps.done), line('A smaller line under it', 'A SMALLER LINE', MAX_SIGN_LINE, 2, (words) => change({ line: words }), deps.done)];
  const anew = button('A NEW ONE', () => {
    change(NEW_SIGN);
    big.focus({ preventScroll: true });
  });
  const pictos = choice([{ is: undefined, name: 'NO PICTURE' }, ...PICTOS.map(({ picto, name }) => ({ is: picto, name }))], (picto) => change({ picto }));
  const [looks, inks] = [choice(LOOKS.map(({ look, name }) => ({ is: look, name })), (look) => change({ look })), ofInk((ink) => change({ ink }))];
  const { sheet, show } = mountSheet(EMPTY_SIGN);
  return {
    file: [big, small, anew], left: [pane('BESIDE IT', pictos.list), pane('LOOK', looks.list), pane('INK', inks.list)], sheet,
    refresh() {
      const draft = signDraft();
      fill([[big, draft.title], [small, draft.line]]);
      pictos.show(draft.picto);
      looks.show(draft.look);
      inks.show(draft.ink);
      show(signNow(draft));
    },
    unmount() {},
  };
}

/** 🎉 */
export function mountBannerPage(deps: SheetPageDeps): SheetPage {
  const change = changing<BannerDraft>(deps, bannerDraft, keepBanner);
  const big = line('What is on the banner', 'HAPPY BIRTHDAY', MAX_BANNER, 2, (title) => change({ title }), deps.done);
  const anew = button('A NEW ONE', () => {
    change(NEW_BANNER);
    big.focus({ preventScroll: true });
  });
  const [looks, inks] = [choice(BANNER_LOOKS.map(({ look, name }) => ({ is: look, name })), (look) => change({ look })), ofInk((ink) => change({ ink }))];
  const { sheet, show } = mountSheet(EMPTY_BANNER);
  return {
    file: [big, anew], left: [pane('LOOK', looks.list), pane('INK', inks.list)], sheet,
    refresh() {
      const draft = bannerDraft();
      fill([[big, draft.title]]);
      looks.show(draft.look);
      inks.show(draft.ink);
      show(bannerNow(draft));
    },
    unmount() {},
  };
}

/** 📒 */
export function mountGuestsPage(deps: SheetPageDeps): SheetPage {
  const change = changing<GuestsDraft>(deps, guestsDraft, keepGuests);
  const big = line('What is on it', PLAIN_GUESTS, MAX_GUESTS, 2, (title) => change({ title }), deps.done);
  const anew = button('A NEW ONE', () => {
    change(NEW_GUESTS);
    big.focus({ preventScroll: true });
  });
  const inks = ofInk((ink) => change({ ink }));
  const { sheet, show } = mountSheet();
  return {
    file: [big, anew], left: [pane('INK', inks.list)], sheet,
    refresh() {
      const draft = guestsDraft();
      fill([[big, draft.title]]);
      inks.show(draft.ink);
      show(guestsNow(draft));
    },
    unmount() {},
  };
}

/** 🍹 */
export function mountMenuPage(deps: SheetPageDeps): SheetPage {
  const change = changing<MenuDraft>(deps, menuDraft, keepMenu);
  const title = line('What is over it', PLAIN_MENU, MAX_MENU, 1, (words) => change({ title: words }), deps.done);
  /** One of its lines, with all before it. */
  const write = (i: number, part: Partial<MenuDraft['dishes'][number]>): void => {
    const { dishes } = menuDraft();
    change({ dishes: Array.from({ length: Math.max(dishes.length, i + 1) }, (_, j) => ({ ...(dishes[j] ?? { name: '', price: '' }), ...(i === j && part) })) });
  };
  const rows = Array.from({ length: MOST_DISHES }, (_, i) => {
    const row = el('div');
    row.style.cssText = 'display: flex; gap: 6px; padding: 2px 0;';
    const [name, price] = [line(`What there is, line ${i + 1}`, i === 0 ? 'STRAWBERRY TEA' : '', MAX_DISH, 2, (words) => write(i, { name: words }), deps.done), line(`What that costs, line ${i + 1}`, i === 0 ? '1 ICE' : '', MAX_PRICE, 1, (words) => write(i, { price: words }), deps.done)];
    row.append(name, price);
    return { row, name, price };
  });
  const anew = button('A NEW ONE', () => {
    change(NEW_MENU);
    title.focus({ preventScroll: true });
  });
  const inks = ofInk((ink) => change({ ink }));
  const { sheet, show } = mountSheet(EMPTY_MENU);
  return {
    file: [title, anew], left: [pane('WHAT THERE IS, AND WHAT IT COSTS', ...rows.map(({ row }) => row)), pane('INK', inks.list)], sheet,
    refresh() {
      const draft = menuDraft();
      fill([[title, draft.title], ...rows.flatMap(({ name, price }, i) => [[name, draft.dishes[i]?.name ?? ''], [price, draft.dishes[i]?.price ?? '']] as const)]);
      inks.show(draft.ink);
      show(menuNow(draft));
    },
    unmount() {},
  };
}

/** 🏷️ */
export function mountTagPage(deps: SheetPageDeps): SheetPage {
  const change = changing<TagDraft>(deps, tagDraft, keepTag);
  const [big, small] = [line('What is on the label', 'COPPER ORE', MAX_TAG, 1, (title) => change({ title }), deps.done), line('A smaller line under it', 'A SMALLER LINE', MAX_TAG_LINE, 2, (words) => change({ line: words }), deps.done)];
  const anew = button('A NEW ONE', () => {
    change(NEW_TAG);
    big.focus({ preventScroll: true });
  });
  const inks = ofInk((ink) => change({ ink }));
  const { sheet, show } = mountSheet(EMPTY_TAG);
  return {
    file: [big, small, anew], left: [pane('INK', inks.list)], sheet,
    refresh() {
      const draft = tagDraft();
      fill([[big, draft.title], [small, draft.line]]);
      inks.show(draft.ink);
      show(tagNow(draft));
    },
    unmount() {},
  };
}
