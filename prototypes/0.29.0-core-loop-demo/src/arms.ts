/**
 * ✋ What a fox can pick up and carry in its arms: a chair, a plant, a lamp, or a crate that
 * is no more than half full. It goes wherever the fox goes, through doors and aboard ships
 * too, until it is set down.
 *
 * A piece of furniture is a record in its room's doc, and nobody can write in two rooms' docs
 * at once. So what is picked up leaves the room for the player's own pack (orePack.ts), as
 * ore does, and it leaves the pack again as it is set down, there or in another room. The
 * pack counts these moves and keeps the last of them. The room has, for each piece, whose move
 * was the last on it (movesDoc.ts), and any that are missing are done on the next visit.
 *
 * Two who pick up the same piece without having heard of each other both have it then. What
 * is in a crate the two of them have twice, and the room's record of it owes that (crates.ts).
 *
 * Pure: no DOM, no docs. Pinned by arms.test.ts.
 */

import { CRATE_LIMIT, asCrateLabel } from './crates';
import type { CrateLabel } from './crates';
import type { FurnitureKind, Rot } from './furniture';
import { asOreCount, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';

/** Most units in a crate that is carried in the arms. */
export const ARMS_UNITS = CRATE_LIMIT / 2;

/** What fits in a fox's arms, by the name that players read. */
const LIGHT: Partial<Record<FurnitureKind, string>> = {
  'armchair-left': 'an armchair', 'armchair-right': 'an armchair', 'tiki-bar-stool': 'a bar stool', 'party-standing-table': 'a bar table',
  'lamp-table': 'a lamp table', 'casino-orb-lamp': 'a lamp', 'tiki-torch': 'a torch', 'party-speaker': 'a speaker', 'gift-box': 'a present',
  'cherry-tree': 'a cherry tree', 'smiley-bouquet': 'a bunch of flowers', 'rose-bouquet': 'a bunch of roses', 'purple-bouquet': 'a bunch of flowers',
  'lavender-bouquet': 'a bunch of lavender', 'birthday-balloons': 'a bunch of balloons', 'beach-ball': 'a beach ball', 'beach-crate': 'a wooden box',
  cooler: 'a cooler', surfboard: 'a surfboard', parasol: 'a parasol', 'tiki-parasol': 'a parasol', 'beach-towel': 'a towel',
  'cargo-crate': 'a crate',
};

export const isLight = (kind: FurnitureKind): boolean => Object.prototype.hasOwnProperty.call(LIGHT, kind);

/** Something in a fox's arms, as everybody sees it. */
export interface Held {
  kind: FurnitureKind;
  /** 📦 What it says on a crate, and what is in it. */
  crate?: { label: CrateLabel; ore: OreCount };
  /** How it is turned there, in quarter turns. */
  turn?: Rot;
}

/** The same as the pack has it. */
export interface Carried extends Held {
  /** What it was called where it stood, and which room that was. Set down there again it is
   *  the same piece, with all that is kept under that name. */
  id: string;
  room: string;
}

/** A piece that was picked up out of a room, or set down in one. */
export interface Move {
  /** Which of this pack's moves it is, over all rooms. */
  n: number;
  room: string;
  id: string;
  /** Which move of somebody else's pack was the last on this piece before, if one was: a room
   *  where it still is never heard of this one (movesDoc.ts). */
  after?: string;
  /** Its room has it for good (armsHere.ts confirmMoves). */
  kept?: true;
  /** It was done there once more so many times: somebody who had lost touch had brought back
   *  what was before it. */
  again?: number;
  /** Where it was set down. Without this it was picked up. */
  put?: { kind: FurnitureKind; x: number; z: number; rot: Rot; label?: CrateLabel };
}

/** What is in somebody's arms, in words. */
export const armsWords = ({ kind, crate }: Held): string => (crate && oreTotal(crate.ore) === 0 ? 'an empty crate' : LIGHT[kind] ?? 'something');

// ── What others wrote, or was stored ─────────────────────────────────────────

const isName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const isKind = (v: unknown): v is FurnitureKind => typeof v === 'string' && isLight(v as FurnitureKind);

/** What a fox has in its arms, as others write it down, or null for nothing that makes
 *  sense. */
export function asHeld(value: unknown): Held | null {
  const { kind, crate, turn } = (value ?? {}) as Partial<Record<keyof Held, unknown>>;
  if (!isKind(kind)) return null;
  const held: Held = { kind, ...([1, 2, 3].includes(turn as number) && { turn: turn as Rot }) };
  if (kind !== 'cargo-crate') return held;
  const { label, ore } = (crate ?? {}) as { label?: unknown; ore?: unknown };
  const says = asCrateLabel(label);
  return says && { ...held, crate: { label: says, ore: asOreCount(ore, CRATE_LIMIT) ?? noOre() } };
}

/** The same out of a pack. */
export function asCarried(value: unknown): Carried | null {
  const held = asHeld(value);
  const { id, room } = (value ?? {}) as Partial<Record<keyof Carried, unknown>>;
  return held && isName(id) && isName(room) ? { ...held, id, room } : null;
}

/** A move out of a pack, or null for anything else. */
export function asMove(value: unknown): Move | null {
  const { n, room, id, after, kept, again, put } = (value ?? {}) as Partial<Record<keyof Move, unknown>>;
  if (!Number.isSafeInteger(n) || !isName(room) || !isName(id)) return null;
  const move: Move = { n: n as number, room, id, ...(isName(after) && { after }), ...(kept === true && { kept: true }), ...(Number.isSafeInteger(again) && { again: again as number }) };
  if (put === undefined) return move;
  const { kind, x, z, rot, label } = (put ?? {}) as Partial<Record<keyof NonNullable<Move['put']>, unknown>>;
  const says = asCrateLabel(label);
  if (!isKind(kind) || !Number.isFinite(x) || !Number.isFinite(z) || ![0, 1, 2, 3].includes(rot as number) || (kind === 'cargo-crate' && !says)) return null;
  return { ...move, put: { kind, x: x as number, z: z as number, rot: rot as Rot, ...(says && { label: says }) } };
}
