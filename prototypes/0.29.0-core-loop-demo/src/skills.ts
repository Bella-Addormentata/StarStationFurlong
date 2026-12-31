/**
 * 📈 What a player gets better at by doing it, after EverQuest's crafts (Dorkmo, 2026-12-29: "some are
 * assisted with skills gained from carrying out the crafting task over time").
 *
 * METALWORK is what they make of ore at a workshop, or cut on a lathe or a mill, and saves some of the ore, and goes less far wrong. ASSEMBLY is what they make of
 * building materials, at a bench or at a charging dock, and takes less time. TAILORING is what they sew, and
 * makes for a steadier hand (sewing.ts). ELECTRONICS is motors and control boards, which take less time then, and now and
 * then one more comes out. Each goes from 0 to 100, and
 * every piece counts, with no luck in it: a machine is as many pieces as there are building materials in it.
 * What is easy to make teaches only so far.
 *
 * And what a beginner makes may come out broken (Dorkmo, the same day: "So instead of a failed crafting
 * routine, the output is still somewhat salvageable?"). It does nothing until it is repaired, which always
 * works: with about a third of its materials again, or with a single pipe by somebody who is good enough at it.
 *
 * No recipe is ever closed to anybody. A skill is the player's own word, as their pack is (skillsHere.ts): it
 * makes their own work cheaper, and nothing may ever be opened or paid by it.
 *
 * Pure: no DOM, no docs. Pinned by skills.test.ts.
 */

import { MATERIALS, eachKind, noMaterials, type Materials } from './moduleBuild';

export type Skill = 'metalwork' | 'assembly' | 'tailoring' | 'electronics';

export const SKILLS: ReadonlyArray<{ skill: Skill; name: string; icon: string; grows: string }> = [
  { skill: 'metalwork', name: 'METALWORK', icon: '⚒️', grows: 'with what you make of ore at a workshop, or cut on a LATHE or a MILL' },
  { skill: 'assembly', name: 'ASSEMBLY', icon: '🔩', grows: 'with machines and robots that you make, and with repairs' },
  { skill: 'tailoring', name: 'TAILORING', icon: '🧵', grows: 'with clothes that you cut and sew at a SEWING BENCH' },
  { skill: 'electronics', name: 'ELECTRONICS', icon: '🔌', grows: 'with motors and control boards that you make at an ELECTRONICS BENCH' },
];

/** The highest that a skill goes, and the ASSEMBLY that the hardest thing to make asks for (benchRecipes.ts). */
export const TOP = 100;
export const HARDEST = 50;

/** How many pieces lead to a level: one for each of the first ten, two for each of the next ten, and so on up to
 *  ten for each of the last. So 100 lead to 40, and 550 to 100. */
export function piecesFor(level: number): number {
  const tens = Math.floor(level / 10);
  return 5 * tens * (tens + 1) + (level % 10) * (tens + 1);
}
const ALL = piecesFor(TOP);

/** The level that so many pieces lead to. */
export function levelOf(pieces: number): number {
  let level = 0;
  while (level < TOP && piecesFor(level + 1) <= pieces) level++;
  return level;
}

/** How far it is from this level to the next, 0 to 1. */
export function wayToNext(pieces: number): number {
  const level = levelOf(pieces);
  return level === TOP ? 1 : (pieces - piecesFor(level)) / (piecesFor(level + 1) - piecesFor(level));
}

/** 📖 The levels that a book which somebody has read is for (books.ts). */
export type Levels = readonly [from: number, to: number];
/** So many pieces more, of something that teaches no further than a level. 📖 As long as the player is at one of the levels that they
 *  have `read` a book for, each counts twice. */
export function learnt(pieces: number, more: number, teaches: number, read: readonly Levels[] = []): number {
  const most = Math.min(ALL, piecesFor(teaches));
  if (read.length === 0) return Math.max(pieces, Math.min(most, pieces + more));
  const twice = read.map(([from, to]) => [piecesFor(from), piecesFor(to)]);
  let at = pieces;
  // (The second time only as far as the book goes.)
  for (let i = 0; i < more && at < most; i++) at += twice.some(([from, to]) => at >= from && at + 1 < to) ? 2 : 1;
  return Math.max(pieces, Math.min(most, at));
}

// ── What it is good for ──────────────────────────────────────────────────────

/** ⚒️ How far each of them teaches: the two that come of common ore less far. */
export const METAL_TEACHES: Readonly<Record<keyof Materials, number>> = { beam: 40, insulation: 40, copper: 70, plate: 70 };

/** ⚒️ Of how many pieces the ore has to be paid, if `n` are made: at 50 every tenth costs nothing, at 100 every
 *  fifth. `saved`: what is saved up towards the next such one, below 1, and what is after this. */
export function paidOf(n: number, level: number, saved: number): { paid: number; saved: number } {
  const all = saved + (n * level) / 500;
  // (Fifty times 0.02 is to be 1.)
  const free = Math.min(n, Math.floor(all + 1e-9));
  return { paid: n - free, saved: Math.min(1 - 1e-9, Math.max(0, all - free)) };
}
/** ⚒️ How many can be made of ore for so many. */
export function mostOf(paid: number, level: number, saved: number): number {
  let n = paid;
  while (paid > 0 && paidOf(n + 1, level, saved).paid <= paid) n++;
  return n;
}

/** 🔩 How long that much work takes with the skill: a third less at 100. */
export const quickly = (hours: number, level: number): number => hours * (1 - level / 300);

/** 🔩 In how many of a hundred tries something comes out broken: one for each level that the player is short of what
 *  it asks for (`asks`; 0: it never does). */
export const brokenIn100 = (asks: number, level: number): number => Math.max(0, asks - level);

/** 🔌 In how many of a hundred tries one more comes out, where `n` are made: at 100 as many as one for each five. (It is drawn as the work begins, as for
 *  what comes out broken.) */
export const oneMoreIn100 = (n: number, level: number): number => Math.min(100, (n * level) / 5);

const pipe: Materials = { ...noMaterials(), copper: 1 };
/** 🔩 What it takes to repair something: about a third of what it is made of, or a pipe for who is good enough. */
export const repairOf = (parts: Materials, asks: number, level: number): Materials =>
  (level >= asks ? pipe : eachKind((kind) => Math.round(parts[kind] / 3)));
/** 🔩 What of it is no good any more, if it is taken apart instead. */
export const lostOf = (parts: Materials): Materials => repairOf(parts, 1, 0);

/** What a skill is good for at that level, in words. */
export function goodFor(skill: Skill, level: number): string {
  if (level === 0) return `It grows ${SKILLS.find((one) => one.skill === skill)!.grows}.`;
  if (skill === 'tailoring') return `Your scissors go astray ${Math.round(0.9 * level)}% less.`;
  if (skill === 'electronics') return `Your work is done ${Math.max(1, Math.round(level / 3))}% sooner, and in ${Math.round(oneMoreIn100(2, level))} of 100 tries one more comes out.`;
  return skill === 'metalwork' ? `About one piece in ${Math.round(500 / level)} costs you no ore.`
    : `Your work is done ${Math.max(1, Math.round(level / 3))}% sooner${level < HARDEST ? ', and less of it comes out broken' : ', and none of it comes out broken'}.`;
}

/** How many pieces that is. */
export const piecesIn = (parts: Materials): number => MATERIALS.reduce((sum, { kind }) => sum + parts[kind], 0);
