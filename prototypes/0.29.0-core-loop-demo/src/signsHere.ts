/**
 * 🪧 What the player makes of signs, 🍹 menus, 🎉 banners and 🏷️ labels (signs.ts) with TYPE, as this browser keeps it for each player; and how a label
 * gets on a crate of theirs, and off it again.
 *
 * Pinned by signs.test.ts.
 */

import { isPages, type PageKind } from './bookKinds';
import { printIn } from './books';
import { MAX_TAG, MAX_TAG_LINE, asTagWords } from './crateTag';
import { isCrate, isPile, type Crate, type CrateLabel } from './crates';
import { crateOf, writeCrate } from './cratesDoc';
import { inTurn, isMine, me, writeMove } from './cratesHere';
import { keepDraft, keptDraft, keptWords } from './keptDraft';
import { noOre, printsIn, type SomeOre } from './ore';
import { readPack } from './orePack';
import { LOOKS } from './posters';
import {
  BANNER_LOOKS, MAX_BANNER, MAX_DISH, MAX_MENU, MAX_PRICE, MAX_SIGN, MAX_SIGN_LINE, MOST_DISHES, PICTOS, asBanner, asMenu, asSign, asTag,
  type Banner, type Dish, type Menu, type Sign, type Tag,
} from './signs';
import { INKS } from './yarn';

// ── What they make ───────────────────────────────────────────────────────────

const [SIGN, MENU, BANNER, TAG] = ['ssf-sign', 'ssf-menu', 'ssf-banner', 'ssf-tag'];
const inkOf = (ink: unknown): (typeof INKS)[number] => INKS.find((one) => one === ink) ?? 'black';

export type SignDraft = Pick<Sign, 'picto' | 'ink' | 'look'> & { title: string; line: string };
export const NEW_SIGN: SignDraft = { title: '', line: '', picto: undefined, ink: 'black', look: 'frame' };
export function signDraft(): SignDraft {
  const { title, line, picto, ink, look } = keptDraft<SignDraft>(SIGN);
  return {
    title: keptWords(title, MAX_SIGN), line: keptWords(line, MAX_SIGN_LINE), picto: PICTOS.find((one) => one.picto === picto)?.picto,
    ink: inkOf(ink), look: LOOKS.find((one) => one.look === look)?.look ?? NEW_SIGN.look,
  };
}
export const keepSign = (draft: SignDraft): boolean => keepDraft(SIGN, draft);
/** It as it would be printed now; null for as long as it says nothing. */
export const signNow = (draft = signDraft()): Sign | null => asSign({ ...draft, what: 'sign', by: me() });

/** 🍹 (A line with nothing on it stays where it is.) */
export type MenuDraft = Pick<Menu, 'title' | 'ink'> & { dishes: ReadonlyArray<Required<Dish>> };
export const NEW_MENU: MenuDraft = { title: '', dishes: [], ink: 'black' };
export function menuDraft(): MenuDraft {
  const { title, dishes, ink } = keptDraft<MenuDraft>(MENU);
  const all = (Array.isArray(dishes) ? dishes as unknown[] : []).slice(0, MOST_DISHES).map((dish) => {
    const { name, price } = (dish ?? {}) as Partial<Record<keyof Dish, unknown>>;
    return { name: keptWords(name, MAX_DISH), price: keptWords(price, MAX_PRICE) };
  });
  return { title: keptWords(title, MAX_MENU), dishes: all, ink: inkOf(ink) };
}
export const keepMenu = (draft: MenuDraft): boolean => keepDraft(MENU, draft);
export const menuNow = (draft = menuDraft()): Menu | null => asMenu({ ...draft, what: 'menu', by: me() });

export type BannerDraft = Pick<Banner, 'title' | 'ink' | 'look'>;
export const NEW_BANNER: BannerDraft = { title: '', ink: 'black', look: 'flags' };
export function bannerDraft(): BannerDraft {
  const { title, ink, look } = keptDraft<BannerDraft>(BANNER);
  return { title: keptWords(title, MAX_BANNER), ink: inkOf(ink), look: BANNER_LOOKS.find((one) => one.look === look)?.look ?? NEW_BANNER.look };
}
export const keepBanner = (draft: BannerDraft): boolean => keepDraft(BANNER, draft);
export const bannerNow = (draft = bannerDraft()): Banner | null => asBanner({ ...draft, what: 'banner', by: me() });

export type TagDraft = Pick<Tag, 'title' | 'ink'> & { line: string };
export const NEW_TAG: TagDraft = { title: '', line: '', ink: 'black' };
export function tagDraft(): TagDraft {
  const { title, line, ink } = keptDraft<TagDraft>(TAG);
  return { title: keptWords(title, MAX_TAG), line: keptWords(line, MAX_TAG_LINE), ink: inkOf(ink) };
}
export const keepTag = (draft: TagDraft): boolean => keepDraft(TAG, draft);
export const tagNow = (draft = tagDraft()): Tag | null => asTag({ ...draft, what: 'tag', by: me() });

// ── 🏷️ On crates ─────────────────────────────────────────────────────────────

export function tagIn(kind: PageKind): Tag | null {
  const print = printIn(kind);
  return print?.what === 'tag' ? print : null;
}
export interface OwnTag { kind: PageKind; tag: Tag; copies: number }
/** Those in the player's pack. */
export function ownTags(): OwnTag[] {
  const pack = readPack();
  return printsIn(pack).filter(isPages).flatMap((kind) => {
    const tag = tagIn(kind);
    return tag ? [{ kind, tag, copies: pack[kind] }] : [];
  });
}

/** One of their own, with a plate for it to go under. (Rolls in a pile have none.) */
export const takesTag = (crate: Crate): boolean => isCrate(crate.id) && crate.stands && isMine(crate) && !isPile(crate);

/** Stick one on a crate of theirs, over what is there. Why not, or null. */
export const stickOn = (id: string, kind: PageKind): Promise<'coming' | 'gone' | 'unsaved' | null> => inTurn(() => {
  const [crate, tag] = [crateOf(id), tagIn(kind)];
  if (!crate || !tag || !takesTag(crate) || (readPack()[kind] ?? 0) < 1) return 'gone';
  return relabel(id, { ...crate.label, tag: asTagWords(tag)! }, { [kind]: 1 }) ? null : 'unsaved';
});
/** …and take it off again: it is of no more use then. */
export const peelOff = (id: string): Promise<'coming' | 'unsaved' | null> => inTurn(() => {
  const crate = crateOf(id);
  if (!crate?.label.tag || !isMine(crate)) return null;
  const { tag: _, ...label } = crate.label;
  return relabel(id, label) ? null : 'unsaved';
});
/** (Their pack is to know it as well, or it would be as before again should this room lose its records. And what it `uses` is out of there at once.) */
const relabel = (id: string, label: CrateLabel, uses: SomeOre = {}): boolean =>
  writeMove({ id, label }, 'out', noOre(), { along: { uses }, also: () => writeCrate(id, label) });
