/**
 * 🧶 A knit: what a KNITTING MACHINE makes of cotton, as somebody has drawn it with KNIT-CAD on the desk
 * computer (crtKnitApp.ts). Dorkmo, 2026-12-30: "Perhaps we could have a computer program for designing the
 * output of the knitting machine? Maybe we could require more rare resources in order to make special colors?"
 *
 * It is 64 stitches wide and 48 rows tall, of up to four yarns, and each stitch is a knit one, which is a V, or a
 * purl one, which is a bump. Any fabric is that over and over again, so its picture is all there is to it: under
 * 2 KB, which goes wherever the fabric does.
 *
 * What is drawn is a pattern of YARN 1 to YARN 4, and no more. What colours those are is chosen as the machine is loaded
 * with them, so that one pattern can be knitted in any (Dorkmo, 2026-12-31: "so the pattern is not locked to a certain
 * color").
 *
 * Pure: no DOM, no docs. Pinned by knit.test.ts.
 */

import { peerName } from './peerName';
import { asNamed, type Named } from './crates';
import type { DugKind } from './ore';

export const KNIT_W = 64;
export const KNIT_H = 48;
/** Yarns that one knit can have. */
export const YARNS = 4;
export type YarnNo = 0 | 1 | 2 | 3;
const STITCHES = KNIT_W * KNIT_H;
/** What a stitch is, beside its yarn's number. */
export const PURL = 4;

// ── Colours ──────────────────────────────────────────────────────────────────

export interface Dye {
  id: string;
  /** What players call the colour. */
  name: string;
  color: number;
  /** What it is made of, for a whole piece of fabric: a unit of each of these ores… */
  ores: readonly DugKind[];
  /** …and so much CO₂, out of the station's tanks. */
  co2?: number;
  /** 🌟 Does it glitter, or give off light of its own? */
  look?: 'glitters' | 'glows';
}

/** The colours of a yarn. Cotton is white by itself; the others are made of what everybody can dig. (Blue is what the
 *  Egyptians made of silica, copper and lime, and there is lime in anorthite.) 🌟 The last three take something rare, of
 *  which there is a rock only one day a week (oreRocks.ts). */
export const DYES = [
  { id: 'white', name: 'COTTON WHITE', color: 0xf3ecdc, ores: [] },
  { id: 'rust', name: 'RUST RED', color: 0xb5492a, ores: ['iron'] },
  { id: 'ochre', name: 'OCHRE', color: 0xd99a3a, ores: ['iron', 'anorthite'] },
  { id: 'green', name: 'VERDIGRIS', color: 0x4f9b7e, ores: ['copper'] },
  { id: 'blue', name: 'EGYPTIAN BLUE', color: 0x2f62b5, ores: ['silica', 'copper', 'anorthite'] },
  { id: 'black', name: 'SOOT BLACK', color: 0x2b2a30, ores: [], co2: 1 },
  { id: 'violet', name: 'COBALT VIOLET', color: 0x7b3fb8, ores: ['cobalt'] },
  { id: 'gold', name: 'GOLD THREAD', color: 0xd9a62b, ores: ['gold'], look: 'glitters' },
  { id: 'glow', name: 'GLOWING GREEN', color: 0x6dff8a, ores: ['willemite'], look: 'glows' },
] as const satisfies readonly Dye[];
export type DyeId = (typeof DYES)[number]['id'];

const isDye = (id: unknown): id is DyeId => DYES.some((dye) => dye.id === id);
export const dyeOf = (id: DyeId): Dye => DYES.find((dye) => dye.id === id)!;

// ── A knit ───────────────────────────────────────────────────────────────────

/** What KNIT-CAD draws: which of its four yarns each stitch is of, by their numbers. */
export interface Pattern {
  name: string;
  /** Who has drawn it. */
  by: Named;
  /** Its stitches, from the first row's first on, as packStitches has them. */
  stitches: string;
}

/** What colour each of the four yarns is. */
export type Yarns = readonly [DyeId, DyeId, DyeId, DyeId];
/** What a KNITTING MACHINE is loaded with before anybody chooses. */
export const YARNS_AT_FIRST: Yarns = ['white', 'rust', 'green', 'black'];

/** A pattern with the yarns that it is knitted of. */
export interface Knit extends Pattern {
  yarns: Yarns;
}
export const dyed = ({ name, by, stitches }: Pattern, yarns: Yarns): Knit => ({ name, by, yarns, stitches });

/** What there is to see of either: a pattern has no colours yet. */
export type Seen = Pick<Pattern, 'stitches'> & { yarns?: Yarns };

/** The stitches as they are worked on: the number of the yarn of each, and PURL with it for a purl one. The first row is
 *  the one at the top, as on the screen, and not the one that a machine knits first. */
export type Stitches = Uint8Array;

export const blank = (): Stitches => new Uint8Array(STITCHES);
export const at = (x: number, y: number): number => y * KNIT_W + x;
export const yarnOf = (stitch: number): YarnNo => (stitch & 3) as YarnNo;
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
export const asYarns = (value: unknown): Yarns | null => (Array.isArray(value) && value.length === YARNS && value.every(isDye) ? value as unknown as Yarns : null);
export function asKnit(value: unknown): Knit | null {
  const [pattern, yarns] = [asPattern(value), asYarns((value as Partial<Knit> | null | undefined)?.yarns)];
  return pattern && yarns && dyed(pattern, yarns);
}

/** The yarns that are in it, by their numbers. */
export function yarnsIn(all: Stitches): YarnNo[] {
  const seen = new Set<YarnNo>();
  for (const stitch of all) seen.add(yarnOf(stitch));
  return [...seen].sort();
}

/** What a roll of it is in its box (crates.ts `holds`), and what it is on the floor. */
export const FABRIC = 'fabric';
export const RUG = 'knit-rug';

/** Cotton that a piece of fabric takes, whatever is on it. */
export const FABRIC_TAKES = 4;

/** The colours that are in it, in the order of its yarns. */
export const dyesOf = ({ yarns, stitches }: Pick<Knit, 'yarns' | 'stitches'>): Dye[] =>
  [...new Set(yarnsIn(unpackStitches(stitches) ?? blank()).map((no) => yarns[no]))].map(dyeOf);

/** What it takes to knit one: cotton, and what the colours that are in it are made of, each once however much there is of
 *  it, and in however many of its yarns. */
export function takesOf(knit: Pick<Knit, 'yarns' | 'stitches'>): { cotton: number; ores: Partial<Record<DugKind, number>>; co2: number } {
  const ores: Partial<Record<DugKind, number>> = {};
  let co2 = 0;
  for (const dye of dyesOf(knit)) {
    for (const ore of dye.ores) ores[ore] = (ores[ore] ?? 0) + 1;
    co2 += dye.co2 ?? 0;
  }
  return { cotton: FABRIC_TAKES, ores, co2 };
}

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
