/**
 * 📐 The blueprint of a room (from the plan that Dorkmo picked, 2027-01-01: "Room blueprints: print the layout of your room, and a friend can build the same
 * one"): which pieces stand in it and where, seen from above. Whoever may edit the room draws it up with TYPE on the desk computer (crtPlan.ts), and whoever
 * has it builds the same in a room that they may edit (blueprintsHere.ts). It goes on a wall as well (planPaint.ts).
 *
 * What kinds of furniture there are is no matter of this file: the record of one comes from another player's game, and it may be a later one.
 *
 * Pure: no DOM, no docs. Pinned by blueprints.test.ts.
 */

import { asNamed, type Named } from './crates';
import type { RoomTheme } from './furniture';
import { peerName } from './peerName';

/** Where one stands, m from the middle of the room, and how it is turned, in quarter turns. */
export type PlanSpot = readonly [x: number, z: number, rot: 0 | 1 | 2 | 3];
/** The floor under something, or the part of a wall behind it. */
export interface PlanBox { x0: number; z0: number; x1: number; z1: number }
/** All of one kind. */
export interface PlanRow {
  kind: string;
  /** What one takes up around its spot before it is turned, if it takes up anything. */
  box?: PlanBox;
  at: readonly PlanSpot[];
}
export interface Blueprint {
  what: 'plan';
  title: string;
  /** From the middle of the room to its walls, m. */
  half: readonly [x: number, z: number];
  /** How the room looks. */
  theme: RoomTheme;
  rows: readonly PlanRow[];
  by: Named;
}

export const MAX_PLAN = 24;
/** So many pieces are on one sheet at the most. */
export const MOST_PIECES = 200;
/** The rooms that it can be of, m from the middle to a wall. */
const [NARROWEST, WIDEST] = [2, 60];
const THEMES: Readonly<Record<RoomTheme, true>> = { interior: true, casino: true, 'outdoor-deck': true, beach: true };

const hundredths = (value: number): number => Math.round(value * 100) / 100 + 0;
/** …as it goes into the record. */
export const spotOf = (x: number, z: number, rot: PlanSpot[2]): PlanSpot => [hundredths(x), hundredths(z), rot];
export const planBox = ({ x0, z0, x1, z1 }: PlanBox): PlanBox => ({ x0: hundredths(x0), z0: hundredths(z0), x1: hundredths(x1), z1: hundredths(z1) });

const isIn = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && value >= least && value <= most && hundredths(value) === value;
function asSpot(value: unknown): PlanSpot | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const [x, z, rot] = value as unknown[];
  return isIn(x, -WIDEST, WIDEST) && isIn(z, -WIDEST, WIDEST) && (rot === 0 || rot === 1 || rot === 2 || rot === 3) ? [x, z, rot] : null;
}
function asBox(value: unknown): PlanBox | null {
  const { x0, z0, x1, z1 } = (value ?? {}) as Partial<Record<keyof PlanBox, unknown>>;
  return [x0, z0, x1, z1].every((side) => isIn(side, -2 * WIDEST, 2 * WIDEST)) && (x0 as number) < (x1 as number) && (z0 as number) < (z1 as number) ? { x0, z0, x1, z1 } as PlanBox : null;
}
function asRow(value: unknown): PlanRow | null {
  const { kind, box, at } = (value ?? {}) as Partial<Record<keyof PlanRow, unknown>>;
  if (typeof kind !== 'string' || !/^[a-z0-9-]{1,32}$/.test(kind) || !Array.isArray(at) || at.length === 0 || at.length > MOST_PIECES) return null;
  const [spots, takes] = [at.map(asSpot), box === undefined ? undefined : asBox(box)];
  return takes === null || spots.includes(null) ? null : { kind, ...(takes && { box: takes }), at: spots as PlanSpot[] };
}

/** One out of a record; null for anything that makes no sense. */
export function asBlueprint(value: unknown): Blueprint | null {
  const { what, title, half, theme, rows, by } = (value ?? {}) as Partial<Record<keyof Blueprint, unknown>>;
  if (what !== 'plan' || !Array.isArray(half) || half.length !== 2 || !half.every((one) => isIn(one, NARROWEST, WIDEST)) || !Array.isArray(rows) || rows.length === 0 || rows.length > MOST_PIECES) return null;
  const [who, name, all] = [asNamed(by), peerName(title, MAX_PLAN, ''), rows.map(asRow)];
  if (!who || !name || all.includes(null) || typeof theme !== 'string' || !Object.keys(THEMES).includes(theme)) return null;
  const sure = all as PlanRow[];
  if (new Set(sure.map(({ kind }) => kind)).size < sure.length || countOf({ rows: sure }) > MOST_PIECES) return null;
  return { what, title: name, half: half as [number, number], theme: theme as RoomTheme, rows: sure, by: who };
}

export const countOf = ({ rows }: Pick<Blueprint, 'rows'>): number => rows.reduce((sum, { at }) => sum + at.length, 0);

export interface PlanPiece { kind: string; x: number; z: number; rot: PlanSpot[2]; box?: PlanBox }
export const piecesOn = ({ rows }: Pick<Blueprint, 'rows'>): PlanPiece[] => rows.flatMap(({ kind, box, at }) => at.map(([x, z, rot]) => ({ kind, x, z, rot, ...(box && { box }) })));

/** That point, turned around the middle with its piece, as furniture.ts rotXZ has it. */
const turned = (x: number, z: number, rot: PlanSpot[2]): [number, number] => (rot === 0 ? [x, z] : rot === 1 ? [z, -x] : rot === 2 ? [-x, -z] : [-z, x]);
export function turnedBox({ x0, z0, x1, z1 }: PlanBox, rot: PlanSpot[2]): PlanBox {
  const [[ax, az], [bx, bz]] = [turned(x0, z0, rot), turned(x1, z1, rot)];
  return { x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) };
}
/** What a piece takes up in the room; null for what nobody bumps into. */
export function boxAround({ x, z, rot, box }: Omit<PlanPiece, 'kind'>): PlanBox | null {
  if (!box) return null;
  const { x0, z0, x1, z1 } = turnedBox(box, rot);
  return { x0: x + x0, z0: z + z0, x1: x + x1, z1: z + z1 };
}

/** What is so near a wall belongs to that, m. */
const BY_A_WALL = 2.4;
/** Where it goes in a room of another size: as far from a wall as it was, if it was near that, and from the middle otherwise. */
function toFit(at: number, from: number, to: number): number {
  return Math.abs(at) > from - BY_A_WALL && Math.abs(at) > 1 ? Math.sign(at) * (to - (from - Math.abs(at))) : at;
}
export const movedTo = <P extends { x: number; z: number }>(piece: P, [fx, fz]: Blueprint['half'], [tx, tz]: Blueprint['half']): P => ({ ...piece, x: hundredths(toFit(piece.x, fx, tx)), z: hundredths(toFit(piece.z, fz, tz)) });

// ── In words ─────────────────────────────────────────────────────────────────

const metres = (half: number): string => `${hundredths(2 * half)}`;
/** "12 x 12 m" */
export const sizeWords = ([x, z]: Blueprint['half']): string => `${metres(x)} x ${metres(z)} m`;
export const piecesWords = (many: number): string => `${many} ${many === 1 ? 'piece' : 'pieces'} of furniture`;
