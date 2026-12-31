/**
 * ⌨️ The skill books that the player has written, or is writing, with TYPE on the desk computer (crtTypeApp.ts), as this browser keeps
 * them for each player: one for each volume of a skill (books.ts). It is written up to the level that they are at. As they get better
 * they can write on where they left off.
 *
 * What of it others get to read is on paper (bookBench.ts). Pinned by writingHere.test.ts.
 */

import { MAX_TITLE, VOLUMES, msToWrite, plainTitle, volumeOf, writesTo, type SkillBook, type VolumeNo } from './books';
import { storageOf } from './playersHere';
import { SKILLS, type Skill } from './skills';
import { skillLevel } from './skillsHere';

const KEY = 'ssf-manuscripts';

export type Which = Pick<SkillBook, 'skill' | 'vol'>;
interface Kept {
  /** How long they have been at it, ms. */
  ms: number;
  title?: string;
  /** The level up to which all of it is written. */
  done?: number;
}

const keyOf = ({ skill, vol }: Which): string => `${skill}:${vol}`;
function all(): Record<string, Kept> {
  try {
    const kept = JSON.parse(storageOf().getItem(KEY) ?? 'null') as Record<string, Partial<Record<keyof Kept, unknown>>> | null;
    return Object.fromEntries(SKILLS.flatMap(({ skill }) => VOLUMES.flatMap(({ vol, from, to }) => {
      const { ms, title, done } = kept?.[keyOf({ skill, vol })] ?? {};
      if (!Number.isFinite(ms) || (ms as number) < 0) return [];
      const is: Kept = { ms: ms as number, ...(typeof title === 'string' && title ? { title: title.slice(0, MAX_TITLE) } : {}), ...(Number.isInteger(done) && (done as number) > from && (done as number) <= to ? { done: done as number } : {}) };
      return [[keyOf({ skill, vol }), is]];
    })));
  } catch {
    return {};
  }
}
function keep(which: Which, is: Kept): boolean {
  try {
    storageOf().setItem(KEY, JSON.stringify({ ...all(), [keyOf(which)]: is }));
    return true;
  } catch (err) {
    console.warn('[type] could not be kept:', err);
    return false;
  }
}

export interface Manuscript extends Which {
  what: 'skill';
  title: string;
  /** Has it a title of the player's own? */
  named: boolean;
  /** The level that it goes up to once all of it is written; null: they are not good enough yet to write any of it. */
  goal: number | null;
  /** …and the one up to which it is written and can be printed. */
  done: number | null;
  /** How much of all that is written, 0 to 1, and how long the rest takes, ms. */
  part: number;
  left: number;
}
export function manuscript(which: Which, level = skillLevel(which.skill)): Manuscript {
  const { skill, vol } = which;
  const { ms = 0, title, done } = all()[keyOf(which)] ?? {};
  const now = writesTo(vol, level);
  // (What is written stays that, if another computer of theirs is not at hand that knows how good they are.)
  const goal = done === undefined ? now : Math.max(done, now ?? 0);
  const whole = goal === null ? Infinity : msToWrite(vol, goal);
  const written = done === undefined ? ms : Math.max(ms, msToWrite(vol, done));
  return { what: 'skill', skill, vol, title: title ?? plainTitle({ what: 'skill', ...which }), named: title !== undefined, goal, done: done ?? null, part: Math.min(1, written / whole), left: goal === null ? 0 : Math.max(0, whole - written) };
}
export const isWritten = ({ goal, done }: Pick<Manuscript, 'goal' | 'done'>): boolean => goal !== null && done !== null && done >= goal;

/** They were at it for so long. True once that has finished it. Null: it could not be kept. */
export function writeOn(which: Which, ms: number, level = skillLevel(which.skill)): boolean | null {
  const is = manuscript(which, level);
  if (is.goal === null || isWritten(is)) return false;
  const whole = msToWrite(which.vol, is.goal);
  const now = Math.min(whole, whole - is.left + Math.max(0, ms));
  const over = now >= whole;
  return keep(which, { ...all()[keyOf(which)], ms: Math.round(now), ...(over ? { done: is.goal } : {}) }) ? over : null;
}

/** It is called that from now on: nothing is what it is called without. */
export function callIt(which: Which, title: string): void {
  const { title: _, ...rest } = all()[keyOf(which)] ?? { ms: 0 };
  const plain = title.trim().slice(0, MAX_TITLE);
  keep(which, { ...rest, ...(plain ? { title: plain } : {}) });
}

/** "LEVELS 25 TO 50". */
export const spanOf = (vol: VolumeNo): string => `${volumeOf(vol).from} TO ${volumeOf(vol).to}`;
/** The best volume for somebody at that level to begin with: the last one that they can write. */
export const bestVolume = (skill: Skill, level = skillLevel(skill)): VolumeNo => [...VOLUMES].reverse().find(({ vol }) => writesTo(vol, level) !== null)?.vol ?? 1;
