/**
 * 🧵 The player's clothes (garment.ts): what they put on out of its box, and take off again.
 *
 * A garment in its box is a crate (sewing.ts). Put on, the player has that with them as if it was in their arms, for as long
 * as they like: the room that it comes from has it down as picked up (armsHere.ts), and their pack knows it (orePack.ts). So
 * it is there once, and goes wherever they go. Back in their arms it can be set down, sent, or given to somebody.
 *
 * Pinned by closetHere.test.ts.
 */

import { cargo } from './arms';
import { pickUp, type Around, type Stays } from './armsHere';
import { boxOf } from './crates';
import { crateOf } from './cratesDoc';
import type { Garment } from './garment';
import { MAX_CLOTHES, closet, inArms, putOnFrom, takeFromCloset, wearFromArms, withPack } from './orePack';
import { hasArms } from './armsTab';

/** One of them: by its box, and whether they have it on. */
export interface Clothing { id: string; garment: Garment; on: boolean }

export function clothes(): Clothing[] {
  const { all, wears } = closet();
  return all.flatMap(({ id, crate }) => {
    const garment = crate && boxOf(crate)?.garment;
    return garment ? [{ id, garment, on: id === wears }] : [];
  });
}

/** What they have on, or null. (The same object for as long as it is that.) */
export const worn = (): Garment | null => clothes().find(({ on }) => on)?.garment ?? null;

/** Is there a garment in its box in their arms, or on their jack? */
export function inHand(): Garment | null {
  const crate = cargo(inArms())?.crate;
  const garment = crate && boxOf(crate)?.garment;
  return garment && !isLayer(garment) ? garment : null;
}

/** Why it is not on: see Stays, or they have too many clothes with them, or the pack can't be kept. */
export type NotOn = Stays | 'clothes' | 'suit';
/** 👩‍🚀 A layer of a space suit goes on a SUIT STAND, and with all of the others (suitsHere.ts). */
const isLayer = (garment: Garment | null | undefined): boolean => garment?.cut.shape.suit !== undefined;

/** Put on what is in this box. Null once it is on. */
export async function putOn(id: string, around: Around, still?: () => boolean): Promise<NotOn | null> {
  const crate = crateOf(id);
  if (crate && isLayer(boxOf(crate)?.garment)) return 'suit';
  if (closet().all.length >= MAX_CLOTHES) return 'clothes';
  const had = await pickUp(id, around, still);
  return typeof had === 'string' ? had : putOnFromHand();
}

/** Put on what is in the box in their arms. */
export async function putOnFromHand(): Promise<NotOn | null> {
  return withPack((): NotOn | null => {
    if (!hasArms()) return 'elsewhere';
    if (!inHand()) return 'gone';
    if (closet().all.length >= MAX_CLOTHES) return 'clothes';
    return wearFromArms() ? null : 'unsaved';
  });
}

/** Put on another of their clothes, or with null none. False if it can't be kept. */
export const change = (id: string | null): Promise<boolean> => withPack(() => putOnFrom(id));

/** Have one in their arms, in its box. Null once they do. */
export async function pack(id: string): Promise<'elsewhere' | 'full' | 'unsaved' | null> {
  return withPack(() => {
    if (!hasArms()) return 'elsewhere';
    if (inArms()) return 'full';
    return takeFromCloset(id) ? null : 'unsaved';
  });
}
