/**
 * 🪧 What tells others where they are (from the plan that Dorkmo picked, 2027-01-01: "Signs, labels and menus: for crates, doors and the bar.
 * Banners: big letters on a long strip of paper, for birthdays"). All of it is made with TYPE on the desk computer (crtSigns.ts):
 *
 *  - a sign, half as high as it is wide, to go beside a door: a few words, and an arrow or another small picture;
 *  - 🍹 a menu, with what there is to have and what that costs. That is for whoever is at the bar to settle: the game takes no money for it;
 *  - 🎉 a banner, a long strip with one line of big letters. It hangs over all that is on a wall (posterBuild.ts);
 *  - 🏷️ labels, of which several are on a sheet. They go on crates (crateTag.ts), and not on walls.
 *
 * Pure: no DOM, no docs. Pinned by signs.test.ts.
 */

import { asTagWords, type TagWords } from './crateTag';
import { asNamed, type Named } from './crates';
import { peerName } from './peerName';
import { LOOKS, type Look } from './posters';
import { INKS, type DyeId } from './yarn';

/** What can be on a sign beside its words. */
export const PICTOS = [
  { picto: 'left', name: 'ARROW TO THE LEFT' },
  { picto: 'right', name: 'ARROW TO THE RIGHT' },
  { picto: 'up', name: 'ARROW UP' },
  { picto: 'down', name: 'ARROW DOWN' },
  { picto: 'stop', name: 'NO ENTRY' },
  { picto: 'danger', name: 'DANGER' },
  { picto: 'ride', name: 'A ROCKET' },
  { picto: 'drink', name: 'A DRINK' },
] as const;
export type Picto = (typeof PICTOS)[number]['picto'];

export interface Sign {
  what: 'sign';
  title: string;
  line?: string;
  picto?: Picto;
  ink: DyeId;
  look: Look;
  by: Named;
}
/** 🍹 One thing on a menu, and what it costs, in the words of whoever made it. */
export interface Dish { name: string; price?: string }
export interface Menu {
  what: 'menu';
  title: string;
  dishes: readonly Dish[];
  ink: DyeId;
  by: Named;
}
/** 🎉 How a banner looks: on plain paper, with a row of flags along its top, or paper letters on ink. */
export type BannerLook = 'plain' | 'flags' | 'dark';
export const BANNER_LOOKS: ReadonlyArray<{ look: BannerLook; name: string }> = [{ look: 'flags', name: 'WITH FLAGS' }, { look: 'plain', name: 'PLAIN' }, { look: 'dark', name: 'ALL IN INK' }];
export interface Banner {
  what: 'banner';
  title: string;
  ink: DyeId;
  look: BannerLook;
  by: Named;
}
/** 🏷️ */
export interface Tag extends TagWords {
  what: 'tag';
  by: Named;
}

export const MAX_SIGN = 24;
export const MAX_SIGN_LINE = 40;
export const MAX_BANNER = 30;
export const MAX_MENU = 20;
export const MAX_DISH = 18;
export const MAX_PRICE = 12;
/** So many things are on one menu. */
export const MOST_DISHES = 8;
export const PLAIN_MENU = 'MENU';

// ── What others wrote ────────────────────────────────────────────────────────

const inkOf = (ink: unknown): DyeId | undefined => INKS.find((one) => one === ink);

/** One out of a record; null for anything that makes no sense. */
export function asSign(value: unknown): Sign | null {
  const { what, title, line, picto, ink, look, by } = (value ?? {}) as Partial<Record<keyof Sign, unknown>>;
  if (what !== 'sign') return null;
  const [who, big, small, inked, looks, shows] = [asNamed(by), peerName(title, MAX_SIGN, ''), peerName(line, MAX_SIGN_LINE, ''), inkOf(ink), LOOKS.find((one) => one.look === look)?.look, PICTOS.find((one) => one.picto === picto)?.picto];
  if (!who || !big || !inked || !looks || (picto !== undefined && !shows)) return null;
  return { what, title: big, ...(small && { line: small }), ...(shows && { picto: shows }), ink: inked, look: looks, by: who };
}

export function asMenu(value: unknown): Menu | null {
  const { what, title, dishes, ink, by } = (value ?? {}) as Partial<Record<keyof Menu, unknown>>;
  if (what !== 'menu' || !Array.isArray(dishes) || dishes.length > MOST_DISHES) return null;
  const [who, inked] = [asNamed(by), inkOf(ink)];
  const all = dishes.flatMap((dish): Dish[] => {
    const { name, price } = (dish ?? {}) as Partial<Record<keyof Dish, unknown>>;
    const [is, costs] = [peerName(name, MAX_DISH, ''), peerName(price, MAX_PRICE, '')];
    return is ? [{ name: is, ...(costs && { price: costs }) }] : [];
  });
  return who && inked && all.length > 0 ? { what, title: peerName(title, MAX_MENU, PLAIN_MENU), dishes: all, ink: inked, by: who } : null;
}

export function asBanner(value: unknown): Banner | null {
  const { what, title, ink, look, by } = (value ?? {}) as Partial<Record<keyof Banner, unknown>>;
  if (what !== 'banner') return null;
  const [who, big, inked, looks] = [asNamed(by), peerName(title, MAX_BANNER, ''), inkOf(ink), BANNER_LOOKS.find((one) => one.look === look)?.look];
  return who && big && inked && looks ? { what, title: big, ink: inked, look: looks, by: who } : null;
}

export function asTag(value: unknown): Tag | null {
  const { what, by } = (value ?? {}) as Partial<Record<keyof Tag, unknown>>;
  if (what !== 'tag') return null;
  const [who, words] = [asNamed(by), asTagWords(value)];
  return who && words && { what, ...words, by: who };
}
