/**
 * 👩‍🚀 The space suits of the room the player is in (suit.ts): what hangs on each SUIT STAND, filling its cylinders out of the station's
 * tanks, and getting into it and out again.
 *
 * Who is in a suit says so in their players entry, by the stand that it is from. So it belongs to nobody else meanwhile, stays with its
 * module, and hangs on its stand again as soon as they are out of it, or gone.
 *
 * Pinned by suitsHere.test.ts.
 */

import { boxOf, type Crate } from './crates';
import { crates, partsOn } from './cratesDoc';
import { isTheirs } from './benchHere';
import { readAllFurniture } from './furnitureDoc';
import type { Garment } from './garment';
import { hydrogenHere, takeHydrogen } from './hydrogenHere';
import { buildRoomId } from './moduleBuildDoc';
import { inArms } from './orePack';
import { FILL_WH, airOf, missingOf, tightOf, type SuitPart } from './suit';
import { SUIT_LAYERS } from './suitCut';
import { gasIn, letsAll, noteGasIn, noteLetsAll, setOwnSuit, wearerOf } from './suitDoc';

const kept = new Map<string, { from: readonly Crate[]; parts: ReadonlyMap<SuitPart, Garment | null> }>();
/** What hangs on a stand, and which garment each layer is. (The same object for as long as nothing changes.) */
export function suitAt(stand: string): ReadonlyMap<SuitPart, Garment | null> {
  const all = crates();
  const had = kept.get(stand);
  if (had?.from === all) return had.parts;
  const parts = new Map([...partsOn(stand)].map(([part, crate]) => [part, boxOf(crate)?.garment ?? null] as const));
  kept.set(stand, { from: all, parts });
  return parts;
}
/** How long the air lasts in this one, s. */
export const airAt = (stand: string): number => airOf(Object.fromEntries(SUIT_LAYERS.flatMap((layer) => {
  const garment = suitAt(stand).get(layer);
  return garment ? [[layer, tightOf(garment)]] : [];
})));

// ── Who is in it ─────────────────────────────────────────────────────────────

let mine: { room: string; stand: string } | null = null;
const listeners = new Set<() => void>();
/** Told whenever the player gets into a suit or out of it. */
export function subscribeSuitOn(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** The stand whose suit the player is in, or null. In another room they are in none any more. */
export const suitOn = (): string | null => (mine && mine.room === buildRoomId() && readAllFurniture().get(mine.stand)?.kind === 'suit-stand' && missingOf(suitAt(mine.stand)).length === 0 ? mine.stand : null);

/** May the player get into it, or fill it? It is for who may edit the room, for whoever could take a part of it off again, and
 *  for everybody if one of those says so. */
export const mayUse = (stand: string, editsRoom: boolean): boolean => editsRoom || letsAll(stand) || isPartly(stand);
const isPartly = (stand: string): boolean => [...partsOn(stand).values()].some((crate) => isTheirs(crate));
/** Who may say whether everybody may. */
export const mayLend = (stand: string, editsRoom: boolean): boolean => editsRoom || isPartly(stand);
export function lend(stand: string, lets: boolean, editsRoom: boolean): void {
  if (mayLend(stand, editsRoom)) noteLetsAll(stand, lets);
}

/** Why they don't get in: parts are missing, somebody is in it, it is not for them, or they carry something. */
export type NotIn = 'parts' | 'taken' | 'not yours' | 'arms' | 'other';
export function whyNotIn(stand: string, editsRoom: boolean): NotIn | null {
  if (missingOf(suitAt(stand)).length > 0) return 'parts';
  if (wearerOf(stand) !== null) return 'taken';
  if (!mayUse(stand, editsRoom)) return 'not yours';
  if (suitOn()) return 'other';
  return inArms() ? 'arms' : null;
}
export function getIn(stand: string, editsRoom: boolean): NotIn | null {
  const why = whyNotIn(stand, editsRoom);
  if (!why) wear(stand);
  return why;
}
export const getOut = (): void => { if (mine) wear(null); };
setOwnSuit(suitOn);
function wear(stand: string | null): void {
  mine = stand === null ? null : { room: buildRoomId(), stand };
  for (const listener of [...listeners]) listener();
}
/** (Two who got in at the same moment: the one whose name comes first stays in it.) */
export function tendSuit(lane: string | null, lanes: ReadonlyMap<string, string>): boolean {
  const stand = mine && suitOn();
  if (mine && !stand) {
    wear(null);
    return false;
  }
  const rival = stand ? lanes.get(stand) : undefined;
  if (rival === undefined || lane === null || lane < rival) return false;
  wear(null);
  return true;
}

// ── ⛽ Its cylinders ──────────────────────────────────────────────────────────

/** How much of the station's hydrogen it takes to fill them, Wh. */
export const fillTakes = (stand: string): number => Math.ceil((1 - gasIn(stand)) * FILL_WH);
/** Why they aren't filled: there are none, somebody is out in it, it is not for them, they are full, or the station has not enough. */
export type NotFilled = 'none' | 'taken' | 'not yours' | 'full' | 'gas';
export function whyNotFilled(stand: string, editsRoom: boolean): NotFilled | null {
  if (!suitAt(stand).has('life-pack')) return 'none';
  if (wearerOf(stand) !== null) return 'taken';
  if (!mayUse(stand, editsRoom)) return 'not yours';
  if (gasIn(stand) >= 1) return 'full';
  // (A little of it goes in, too, if there is no more.)
  return (hydrogenHere() ?? 0) < Math.min(fillTakes(stand), FILL_WH / 10) ? 'gas' : null;
}
/** Fill them, as far as there is hydrogen for it. */
export function fill(stand: string, editsRoom: boolean): NotFilled | null {
  const why = whyNotFilled(stand, editsRoom);
  if (why) return why;
  const takes = Math.min(fillTakes(stand), Math.floor(hydrogenHere() ?? 0));
  if (!takeHydrogen(takes)) return 'gas';
  noteGasIn(stand, Math.min(1, gasIn(stand) + takes / FILL_WH + 1e-9));
  return null;
}

/** Another text each time that a stand looks different (World asks for it now and then). */
export function lookKey(stand: string): string {
  const parts = suitAt(stand);
  return `${[...parts.keys()].join()} ${wearerOf(stand) !== null} ${parts.has('life-pack') ? gasIn(stand).toFixed(2) : ''}`;
}
