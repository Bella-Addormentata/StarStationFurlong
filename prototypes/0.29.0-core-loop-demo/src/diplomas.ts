/**
 * 📜 Diplomas: somebody who is good at a skill (skills.ts) signs that another player has reached a level in it, and that one hangs it on their wall, as
 * a poster (postersHere.ts). They are made with TYPE on the desk computer (crtDiploma.ts).
 *
 * It is the word of whoever signed it, with their key. Nobody signs for more than they have reached themselves, nor for themselves. The level on
 * it opens nothing, as no level does.
 *
 * Pure: no DOM, no docs. Pinned by diplomas.test.ts.
 */

import { asNamed, type Named } from './crates';
import { isPrintDay } from './news';
import { INKS } from './posters';
import { SKILLS, TOP, type Skill } from './skills';
import type { DyeId } from './yarn';

/** What there is a diploma for. */
export const DEGREES = [
  { level: 25, name: 'APPRENTICE' },
  { level: 50, name: 'CRAFTER' },
  { level: 75, name: 'EXPERT' },
  { level: 100, name: 'MASTER' },
] as const;
export type Degree = (typeof DEGREES)[number]['level'];
export const nameOfDegree = (level: Degree): string => DEGREES.find((one) => one.level === level)!.name;

export interface Diploma {
  what: 'diploma';
  to: Named;
  skill: Skill;
  level: Degree;
  /** Who signed it, and the level that they had reached themselves. */
  by: Named;
  of: number;
  ink: DyeId;
  /** Days since 1970 (oreRocks.ts rockDay). */
  day: number;
  /** Their signature, of all that: toSign(). */
  sig: string;
}

/** One out of a record; null for anything that makes no sense. (Whether it is signed is another question: signed.ts.) */
export function asDiploma(value: unknown): Diploma | null {
  const { what, to, skill, level, by, of, ink, day, sig } = (value ?? {}) as Partial<Record<keyof Diploma, unknown>>;
  if (what !== 'diploma') return null;
  const [whom, who, on, is, inked] = [asNamed(to), asNamed(by), SKILLS.find((one) => one.skill === skill)?.skill, DEGREES.find((one) => one.level === level)?.level, INKS.find((one) => one === ink)];
  if (!whom || !who || whom.key === who.key || !on || !is || !inked || !isPrintDay(day)) return null;
  if (!Number.isInteger(of) || (of as number) < is || (of as number) > TOP || typeof sig !== 'string' || !/^[\w-]{86}$/.test(sig)) return null;
  return { what, to: whom, skill: on, level: is, by: who, of: of as number, ink: inked, day, sig };
}

/** What they sign. */
export const toSign = ({ to, skill, level, by, of, ink, day }: Omit<Diploma, 'what' | 'sig'>): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(['ssf-diploma:v1', by.key, by.name, of, to.key, to.name, skill, level, ink, day]));
