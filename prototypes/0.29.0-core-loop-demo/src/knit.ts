/**
 * 🧶 A knit: what a KNITTING MACHINE makes of yarn, as somebody has drawn it with KNIT-CAD on the desk
 * computer (crtKnitApp.ts). Dorkmo, 2026-12-30: "Perhaps we could have a computer program for designing the
 * output of the knitting machine? Maybe we could require more rare resources in order to make special colors?"
 *
 * It is 64 stitches wide and 48 rows tall, of up to four yarns, and each stitch is a knit one, which is a V, or a
 * purl one, which is a bump. Any fabric is that over and over again, so its picture is all there is to it: under
 * 2 KB, which goes wherever the fabric does.
 *
 * What is drawn is a pattern of YARN 1 to YARN 4, and no more. Which yarns those are (yarn.ts) is for whoever loads the
 * machine with them, so that one pattern can be knitted in any (Dorkmo, 2026-12-31: "so the pattern is not locked to a
 * certain color").
 *
 * Pure: no DOM, no docs. Pinned by knit.test.ts.
 */

import { peerName } from './peerName';
import { asNamed, type Named } from './crates';
import { isDye, isYarn, plain, stretchOf, yarnOf, type YarnKind } from './yarn';

export const KNIT_W = 64;
export const KNIT_H = 48;
/** Yarns that one knit can have. */
export const YARNS = 4;
export type YarnNo = 0 | 1 | 2 | 3;
const STITCHES = KNIT_W * KNIT_H;
/** What a stitch is, beside its yarn's number. */
export const PURL = 4;

// ── A knit ───────────────────────────────────────────────────────────────────

/** What KNIT-CAD draws: which of its four yarns each stitch is of, by their numbers. */
export interface Pattern {
  name: string;
  /** Who has drawn it. */
  by: Named;
  /** Its stitches, from the first row's first on, as packStitches has them. */
  stitches: string;
}

/** What each of the four yarns is… */
export type Yarns = readonly [YarnKind, YarnKind, YarnKind, YarnKind];
/** …or null for one that there is none of on the machine (yet). */
export type Loaded = readonly [YarnKind | null, YarnKind | null, YarnKind | null, YarnKind | null];
export const NO_YARNS: Loaded = [null, null, null, null];

/** A pattern with the yarns that it is knitted of. */
export interface Knit extends Pattern {
  yarns: Yarns;
}
export const dyed = ({ name, by, stitches }: Pattern, yarns: Yarns): Knit => ({ name, by, yarns, stitches });

/** What there is to see of either: a pattern has no colours yet, or some of them. */
export type Seen = Pick<Pattern, 'stitches'> & { yarns?: Loaded };
/** The same for all that look the same. */
export const lookOf = ({ yarns, stitches }: Seen): string => `${yarns?.join() ?? ''}:${stitches}`;

/** The stitches as they are worked on: the number of the yarn of each, and PURL with it for a purl one. The first row is
 *  the one at the top, as on the screen, and not the one that a machine knits first. */
export type Stitches = Uint8Array;

export const blank = (): Stitches => new Uint8Array(STITCHES);
export const at = (x: number, y: number): number => y * KNIT_W + x;
export const yarnNoOf = (stitch: number): YarnNo => (stitch & 3) as YarnNo;
export const isPurl = (stitch: number): boolean => (stitch & PURL) !== 0;

const CODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Two stitches to a letter. */
export function packStitches(all: Stitches): string {
  let out = '';
  for (let i = 0; i < STITCHES; i += 2) out += CODE[(all[i] & 7) | ((all[i + 1] & 7) << 3)];
  return out;
}

/** Null for anything else. */
export function unpackStitches(packed: unknown): Stitches | null {
  if (typeof packed !== 'string' || packed.length !== STITCHES / 2) return null;
  const all = blank();
  for (let i = 0; i < packed.length; i++) {
    const two = CODE.indexOf(packed[i]);
    if (two < 0) return null;
    [all[i * 2], all[i * 2 + 1]] = [two & 7, two >> 3];
  }
  return all;
}

export const MAX_KNIT_NAME = 24;

/** One out of a record that others wrote, or null for anything else. (KNIT-CAD kept colours with its patterns at first:
 *  those are left out.) */
export function asPattern(value: unknown): Pattern | null {
  const { name, by, stitches } = (value ?? {}) as Partial<Record<keyof Pattern, unknown>>;
  const who = asNamed(by);
  return who && unpackStitches(stitches) ? { name: peerName(name, MAX_KNIT_NAME, 'A KNIT'), by: who, stitches: stitches as string } : null;
}
/** (The first knits had colours, all of them in cotton.) */
export function asYarns(value: unknown): Yarns | null {
  const four = Array.isArray(value) && value.length === YARNS ? value.map((one) => (isDye(one) ? plain(one) : one)) : [];
  return four.length === YARNS && four.every(isYarn) ? four as unknown as Yarns : null;
}
export function asKnit(value: unknown): Knit | null {
  const [pattern, yarns] = [asPattern(value), asYarns((value as Partial<Knit> | null | undefined)?.yarns)];
  return pattern && yarns && dyed(pattern, yarns);
}

/** The yarns that are in it, by their numbers. */
export function yarnsIn(all: Stitches): YarnNo[] {
  const seen = new Set<YarnNo>();
  for (const stitch of all) seen.add(yarnNoOf(stitch));
  return [...seen].sort();
}

/** How many stitches there are of each yarn, by what was packed: the same is asked again and again. */
const counts = new Map<string, readonly number[]>();
export function countsOf(stitches: string): readonly number[] {
  const had = counts.get(stitches);
  if (had) return had;
  const all = [0, 0, 0, 0];
  for (const stitch of unpackStitches(stitches) ?? blank()) all[yarnNoOf(stitch)]++;
  if (counts.size > 200) counts.clear();
  counts.set(stitches, all);
  return all;
}

/** What a roll of it is in its box (crates.ts `holds`), and what it is on the floor. */
export const FABRIC = 'fabric';
export const RUG = 'knit-rug';

/** Spools that a piece of fabric takes, whatever is on it. */
export const FABRIC_TAKES = 4;

/** How many spools it takes of each yarn, by their numbers: as there is of them in it, and one at least of each that is. */
export function takesOf({ stitches }: Pick<Pattern, 'stitches'>): readonly number[] {
  const share = countsOf(stitches).map((n) => (n / STITCHES) * FABRIC_TAKES);
  const takes = share.map((n) => Number(n > 0));
  for (let left = FABRIC_TAKES - takes.reduce((sum, n) => sum + n, 0); left > 0; left--) {
    const behind = share.map((n, i) => (n > 0 ? n - takes[i] : -Infinity));
    takes[behind.indexOf(Math.max(...behind))]++;
  }
  return takes;
}

/** 🧪 How closely each of its yarns pulls what is made of it around whoever wears that, 0 to 1, by their numbers: what is only
 *  half synthetic a little, and what is fluffy hardly at all. */
export const pullsOf = ({ yarns = NO_YARNS }: Seen): number[] => yarns.map((kind) => (kind ? stretchOf(kind) ** 2 * (yarnOf(kind)?.fluffy ? 0.3 : 1) : 0));
/** How much of it is fluffy, 0 to 1. */
export const fluffIn = ({ yarns = NO_YARNS, stitches }: Seen): number => yarns.reduce((sum, kind, no) => sum + (kind && yarnOf(kind)?.fluffy ? countsOf(stitches)[no] : 0), 0) / STITCHES;

// ── Drawing on it ────────────────────────────────────────────────────────────

const inside = (x: number, y: number): boolean => x >= 0 && x < KNIT_W && y >= 0 && y < KNIT_H;

/** All the stitches from one to another, both of them too. */
export function lineOf(from: readonly [number, number], to: readonly [number, number]): Array<[number, number]> {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  return Array.from({ length: steps + 1 }, (_, i): [number, number] => (
    steps === 0 ? [from[0], from[1]] : [Math.round(from[0] + (dx * i) / steps), Math.round(from[1] + (dy * i) / steps)]))
    .filter(([x, y]) => inside(x, y));
}

/** The stitches that touch this one side by side, and one another, and look the same. */
export function patchOf(all: Stitches, x: number, y: number): Array<[number, number]> {
  if (!inside(x, y)) return [];
  const like = all[at(x, y)];
  const seen = new Set([at(x, y)]);
  const patch: Array<[number, number]> = [[x, y]];
  for (const [px, py] of patch) {
    for (const [nx, ny] of [[px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]]) {
      if (!inside(nx, ny) || seen.has(at(nx, ny)) || all[at(nx, ny)] !== like) continue;
      seen.add(at(nx, ny));
      patch.push([nx, ny]);
    }
  }
  return patch;
}

/** What is drawn on one side is on the other as well. */
export const mirrored = (spots: ReadonlyArray<readonly [number, number]>): Array<[number, number]> =>
  spots.flatMap(([x, y]): Array<[number, number]> => (x === KNIT_W - 1 - x ? [[x, y]] : [[x, y], [KNIT_W - 1 - x, y]]));

/** The same with these stitches made that. */
export function drawn(all: Stitches, spots: ReadonlyArray<readonly [number, number]>, stitch: number): Stitches {
  const out = all.slice();
  for (const [x, y] of spots) if (inside(x, y)) out[at(x, y)] = stitch & 7;
  return out;
}

/** So big a piece from the top left corner, over and over. */
export const REPEATS = [8, 16, 32] as const;
export function repeated(all: Stitches, size: number): Stitches {
  const out = blank();
  for (let y = 0; y < KNIT_H; y++) for (let x = 0; x < KNIT_W; x++) out[at(x, y)] = all[at(x % size, y % size)];
  return out;
}

/** What a new design begins with: nothing, stripes, or the diamonds and zigzags of Fair Isle. */
export const STARTS = ['BLANK', 'STRIPES', 'FAIR ISLE'] as const;
export type Start = (typeof STARTS)[number];
export function startWith(start: Start): Stitches {
  const all = blank();
  if (start === 'BLANK') return all;
  for (let y = 0; y < KNIT_H; y++) {
    for (let x = 0; x < KNIT_W; x++) {
      // How far it is from the middle of its diamond, each of which is 16 wide and 16 tall.
      const far = Math.abs((x % 16) - 7.5) + Math.abs((y % 16) - 7.5);
      all[at(x, y)] = start === 'STRIPES' ? [0, 0, 1, 1, 0, 0, 2, 3][Math.floor(y / 2) % 8] : far < 2 ? 3 : far < 4 ? 0 : far < 6 ? 1 : far < 9 ? 0 : far < 11 ? 2 : 1;
    }
  }
  return all;
}
