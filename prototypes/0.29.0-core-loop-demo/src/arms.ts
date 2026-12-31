/**
 * ✋ What a fox can pick up and carry in its arms: a chair, a plant, a lamp, or a crate that
 * is no more than half full. It goes wherever the fox goes, through doors and aboard ships
 * too, until it is set down.
 *
 * 🛒 With a pallet jack it moves what is too big or too heavy for that: a sofa, a machine, a
 * full crate, 🛢️ a gas can (gasCan.ts). The jack is a piece of furniture itself. Who has it by
 * the handle has it "in their arms", and what is on its forks with it.
 *
 * A piece of furniture is a record in its room's doc, and nobody can write in two rooms' docs
 * at once. So what is picked up leaves the room for the player's own pack (orePack.ts), as
 * ore does, and it leaves the pack again as it is set down, there or in another room. The
 * pack counts these moves, and keeps each until its room has it for good. The room has, for
 * each piece, whose move was the last on it (movesDoc.ts), and any that are missing are done on
 * the next visit.
 *
 * Two who pick up the same piece without having heard of each other both have it then. What
 * is in a crate the two of them have twice, and the room's record of it owes that (crates.ts).
 *
 * Pure: no DOM, no docs. Pinned by arms.test.ts.
 */

import { boxedName, pieceMade } from './benchRecipes';
import { CRATE_LIMIT, MOST_CRATED, asCrateLabel, boxOf, isPile } from './crates';
import type { CrateLabel } from './crates';
import type { FurnitureKind, Rot } from './furniture';
import { asOreCount, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import { asBay } from './racks';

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
  'electrolysis-small': 'a small electrolysis machine', 'scrubber-small': 'a small air scrubber', 'fuel-cell-small': 'a small fuel cell',
};

/** 🛒 What it takes a pallet jack for. All of it goes through a door, one way or the other. */
const HEAVY: Partial<Record<FurnitureKind, string>> = {
  'sofa-back': 'a sofa', 'sofa-front': 'a sofa', 'coffee-table-back': 'a coffee table', 'coffee-table-front': 'a coffee table',
  'casino-booth': 'a booth', 'sun-lounger': 'a sun lounger', 'bunk-bed': 'a bunk bed', 'cake-table': 'a cake table', 'tiki-back-bar': 'a bar shelf',
  'map-table': 'a map table', 'game-table': 'a game table', 'air-hockey-table': 'an air hockey table', 'computer-desk': 'a computer desk', 'tv-stand': 'a TV',
  'arcade-cabinet': 'an arcade machine', 'arcade-cabinet-2p': 'an arcade machine', 'arcade-cabinet-wide': 'an arcade machine',
  'helm-console': 'a helm', 'fuel-tank': 'a fuel tank', 'fuel-cell': 'a fuel cell', 'ore-cutter': 'an ore cutter', workshop: 'a workshop', workbench: 'a workbench', 'electronics-bench': 'an electronics bench', 'spinning-machine': 'a spinning machine', 'knitting-machine': 'a knitting machine', 'sewing-bench': 'a sewing bench', 'fabric-cutter': 'a fabric cutter', lathe: 'a lathe', mill: 'a mill', 'sheet-roller': 'a sheet roller', 'pipe-bender': 'a pipe bender', 'suit-stand': 'a suit stand',
  'electrolysis-machine': 'an electrolysis machine', 'air-scrubber': 'an air scrubber', 'plant-rack': 'a plant rack', 'cargo-rack': 'a rack',
  'machine-rack': 'a machine rack', 'gas-can': 'a gas can', 'electrolysis-full': 'a full-size electrolysis machine', 'scrubber-full': 'a full-size air scrubber',
  'fuel-cell-full': 'a full-size fuel cell',
};

export const JACK = 'pallet-jack';

const among = (list: object, kind: string): boolean => Object.prototype.hasOwnProperty.call(list, kind);
export const isLight = (kind: FurnitureKind): boolean => among(LIGHT, kind);
/** Can a pallet jack lift it? What fits in the arms it can lift, too. */
export const isLiftable = (kind: FurnitureKind): boolean => among(LIGHT, kind) || among(HEAVY, kind);

/** 📦🛢️ Has it somebody's name on it, and something in it: is it a crate, or a gas can? */
export const isOwned = (kind: FurnitureKind): boolean => kind === 'cargo-crate' || kind === 'gas-can';

/** Something in a fox's arms, as everybody sees it. */
export interface Held {
  kind: FurnitureKind;
  /** 📦 What it says on a crate, 🛢️ or a gas can, and what is in it. */
  crate?: { label: CrateLabel; ore: OreCount };
  /** How it is turned there, in quarter turns. */
  turn?: Rot;
  /** 🛒 What is on the forks of a pallet jack that the fox has by the handle… */
  load?: Held;
  /** …and where the jack was as the fox took hold of it, or last got it under something
   *  (jackTrail.ts JackPose). */
  at?: { x: number; z: number; a: number };
}

/** The same as the pack has it. */
export interface Carried extends Held {
  /** What it was called where it stood, and which room that was. Set down there again it is
   *  the same piece, with all that is kept under that name. */
  id: string;
  room: string;
  /** 🏬 For how many units in a crate that room has had its share (crates.ts CrateCount). */
  settled?: number;
  load?: Carried;
}

/** What there is to set down: what is on the forks of a jack, or else what is in the arms. A
 *  jack with nothing on it is only let go. */
export const cargo = <T extends Held>(held: T | null): T | null => (held?.kind === JACK ? (held.load as T | undefined) ?? null : held);

/** A piece that was picked up out of a room, or set down in one. */
export interface Move {
  /** Which of this pack's moves it is, over all rooms. */
  n: number;
  room: string;
  id: string;
  /** Which move of somebody else's pack was the last on this piece before, if one was: a room
   *  where it still is never heard of this one (movesDoc.ts). */
  after?: string;
  /** Where it was set down, 🏬 which may be in a bay of a rack (racks.ts bayOf). Without this it
   *  was picked up. */
  put?: { kind: FurnitureKind; x: number; z: number; rot: Rot; label?: CrateLabel; bay?: string };
}

/** What is in somebody's arms, or on their pallet jack, in words. */
export function armsWords({ kind, crate }: Held): string {
  const words = LIGHT[kind] ?? HEAVY[kind] ?? 'something';
  const boxed = crate && boxOf(crate);
  if (boxed) return `${boxedName(boxed.kind)} in its box`;
  if (crate && isPile(crate)) return 'a pile of fabric';
  return crate && oreTotal(crate.ore) === 0 ? words.replace('a ', 'an empty ') : words;
}

// ── What others wrote, or was stored ─────────────────────────────────────────

const isName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const isKind = (v: unknown): v is FurnitureKind => typeof v === 'string' && isLiftable(v as FurnitureKind);
/** …or that somebody sets down: a jack, too, 🛠️ and what comes out of a box, which a jack may not lift. */
const isPut = (v: unknown): v is FurnitureKind => isKind(v) || v === JACK || (typeof v === 'string' && pieceMade(v) !== undefined);
const isPlace = (v: unknown): v is number => Number.isFinite(v) && Math.abs(v as number) < 1000;

/** A piece, as others write it down, but for a jack. */
function asPiece(value: unknown): Omit<Held, 'load' | 'at'> | null {
  const { kind, crate, turn } = (value ?? {}) as Partial<Record<keyof Held, unknown>>;
  if (!isKind(kind)) return null;
  const held: Held = { kind, ...([1, 2, 3].includes(turn as number) && { turn: turn as Rot }) };
  if (!isOwned(kind)) return held;
  const { label, ore } = (crate ?? {}) as { label?: unknown; ore?: unknown };
  const says = asCrateLabel(label);
  // (Two who fill one at the same time get more into it than it holds.)
  return says && { ...held, crate: { label: says, ore: asOreCount(ore, MOST_CRATED) ?? noOre() } };
}

/** What a fox has in its arms, as others write it down, or null for nothing that makes
 *  sense. */
export function asHeld(value: unknown): Held | null {
  const { kind, load, at } = (value ?? {}) as Partial<Record<keyof Held, unknown>>;
  if (kind !== JACK) return typeof kind === 'string' && isLight(kind as FurnitureKind) ? asPiece(value) : null;
  const on = asPiece(load);
  const { x, z, a } = (at ?? {}) as Partial<Record<'x' | 'z' | 'a', unknown>>;
  return { kind, ...(on && { load: on }), ...(isPlace(x) && isPlace(z) && isPlace(a) && { at: { x, z, a } }) };
}

/** The same out of a pack. */
export function asCarried(value: unknown): Carried | null {
  const { id, room, kind, load } = (value ?? {}) as Partial<Record<keyof Carried, unknown>>;
  if (!isName(id) || !isName(room)) return null;
  if (kind !== JACK) return asHeld(value) && asOwn(value);
  const on = asOwn(load);
  return { kind: JACK, id, room, ...(on && { load: on }) };
}

function asOwn(value: unknown): Omit<Carried, 'load' | 'at'> | null {
  const { id, room, settled } = (value ?? {}) as Partial<Record<keyof Carried, unknown>>;
  const piece = asPiece(value);
  return piece && isName(id) && isName(room) ? { ...piece, id, room, ...(Number.isSafeInteger(settled) && (settled as number) > 0 && { settled: settled as number }) } : null;
}

/** A move out of a pack, or null for anything else. */
export function asMove(value: unknown): Move | null {
  const { n, room, id, after, put } = (value ?? {}) as Partial<Record<keyof Move, unknown>>;
  if (!Number.isSafeInteger(n) || !isName(room) || !isName(id)) return null;
  const move: Move = { n: n as number, room, id, ...(isName(after) && { after }) };
  if (put === undefined) return move;
  const { kind, x, z, rot, label, bay } = (put ?? {}) as Partial<Record<keyof NonNullable<Move['put']>, unknown>>;
  const says = asCrateLabel(label);
  if (!isPut(kind) || !Number.isFinite(x) || !Number.isFinite(z) || ![0, 1, 2, 3].includes(rot as number) || (isOwned(kind) && !says)) return null;
  return { ...move, put: { kind, x: x as number, z: z as number, rot: rot as Rot, ...(says && { label: says }), ...(asBay(bay) && { bay: bay as string }) } };
}
