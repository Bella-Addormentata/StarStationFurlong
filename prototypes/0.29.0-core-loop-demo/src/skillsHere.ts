/**
 * 📈 The player's own skills (skills.ts), as this computer has them: counted in pieces, for each player who
 * plays in this browser (playersHere.ts). What they made on their other computers is on the list that goes along with them
 * (myThings.ts), one entry for each computer, and the sum of all counts.
 *
 * It is the player's own word, as the ore in their pack is.
 *
 * Pinned by skillsHere.test.ts.
 */

import { levelsRead } from './booksRead';
import { getPlayerId } from './identity';
import { getIdentityPub } from './keypair';
import type { Materials } from './moduleBuild';
import { myThings, thingId } from './myThings';
import { madeEver } from './orePack';
import { storageOf } from './playersHere';
import type { Recipe } from './recipes';
import { NO_TOOLS, brokenWith, timesWith, type Tools } from './tools';
import { METAL_TEACHES, SKILLS, brokenIn100, learnt, levelOf, oneMoreIn100, piecesIn, quickly, type Skill } from './skills';

/** How many pieces of each. */
export type Pieces = Readonly<Record<Skill, number>>;
interface Kept extends Pieces {
  /** ⚒️ What is saved up towards the next piece that costs no ore (skills.ts paidOf). */
  saved: number;
}

const KEY = 'ssf-skills';
/** Far more than anybody needs. */
const MOST = 100_000;
const count = (v: unknown): number => (Number.isFinite(v) ? Math.min(MOST, Math.max(0, Math.floor(v as number))) : 0);
const asPieces = (v: unknown): Pieces => {
  const { metalwork, assembly, tailoring, electronics } = (v ?? {}) as Partial<Record<Skill, unknown>>;
  return { metalwork: count(metalwork), assembly: count(assembly), tailoring: count(tailoring), electronics: count(electronics) };
};

const both = (a: Pieces, b: Pieces, how: (a: number, b: number) => number): Pieces =>
  ({ metalwork: how(a.metalwork, b.metalwork), assembly: how(a.assembly, b.assembly), tailoring: how(a.tailoring, b.tailoring), electronics: how(a.electronics, b.electronics) });

/** ⚒️ What a player made at workshops before there were skills counts, too, as far as their pack knows of it: the
 *  easy ones first, which teach less far. */
function fromBefore(): Kept {
  const made = madeEver();
  const [easy, hard] = [made.beam + made.insulation, made.copper + made.plate];
  return { metalwork: learnt(learnt(0, easy, METAL_TEACHES.beam), hard, METAL_TEACHES.plate), assembly: 0, tailoring: 0, electronics: 0, saved: 0 };
}

function own(pub: string): Kept {
  let kept: unknown = null;
  try {
    kept = JSON.parse(storageOf(pub).getItem(KEY) ?? 'null');
  } catch { /* as if there was none */ }
  if (typeof kept !== 'object' || kept === null) return fromBefore();
  const { saved } = kept as { saved?: unknown };
  return { ...asPieces(kept), saved: Number.isFinite(saved) ? Math.min(0.999999, Math.max(0, saved as number)) : 0 };
}

function keep(pub: string, kept: Kept): void {
  try {
    storageOf(pub).setItem(KEY, JSON.stringify(kept));
  } catch (err) {
    console.warn('[skills] could not be kept:', err);
  }
}

/** ⚒️ Write that down before anything more is made of the pack's ore, or that would count twice. */
export function countFromBefore(): void {
  const pub = getIdentityPub();
  if (storageOf(pub).getItem(KEY) === null) keep(pub, own(pub));
}

const ENTRY = 'skills:';
/** What the list has of this computer's own (`own`), and of all the others. */
function onList(pub: string, now: number): { own: Pieces; others: Pieces } {
  const here = thingId('skills', getPlayerId());
  let [mine, others] = [asPieces(null), asPieces(null)];
  for (const { thing, gone, pieces } of myThings(pub, now)) {
    if (gone || !thing.startsWith(ENTRY)) continue;
    const of = asPieces(pieces);
    if (thing === here) mine = of;
    else others = both(others, of, (a, b) => a + b);
  }
  return { own: mine, others };
}

/** What this computer has to say on the list: what was made on it. (It may have lost its own count since the list
 *  was told.) */
export function piecesHere(pub = getIdentityPub(), now = Date.now()): Pieces {
  const [kept, { own: told }] = [own(pub), onList(pub, now)];
  return both(kept, told, Math.max);
}

/** All pieces of a skill that count for the player. */
export const piecesOf = (skill: Skill, now = Date.now()): number => {
  const pub = getIdentityPub();
  return piecesHere(pub, now)[skill] + onList(pub, now).others[skill];
};
export const skillLevel = (skill: Skill, now = Date.now()): number => levelOf(piecesOf(skill, now));
/** ⚒️ See Kept. */
export const oreSaved = (): number => own(getIdentityPub()).saved;

const listeners = new Set<() => void>();
/** A skill went up a level: for the list of the player's other computers. */
export function onSkillUp(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The player made so many pieces of something that teaches a skill no further than `teaches`. The level that they
 *  got to by it, or null if it is the one from before. 📖 They count twice where they have read a book for it. `saved`: ⚒️ as for paidOf. */
export function learn(skill: Skill, pieces: number, teaches: number, { saved, now = Date.now() }: { saved?: number; now?: number } = {}): number | null {
  const pub = getIdentityPub();
  const [here, before] = [piecesHere(pub, now), piecesOf(skill, now)];
  const after = learnt(before, pieces, teaches, levelsRead(skill, now));
  keep(pub, { ...here, [skill]: here[skill] + after - before, saved: saved ?? own(pub).saved });
  if (levelOf(after) === levelOf(before)) return null;
  for (const listener of [...listeners]) listener();
  return levelOf(after);
}

/** ⚒️ …of building materials, at a workshop. */
export const learnMetal = (makes: Materials, saved: number): number | null =>
  learn('metalwork', piecesIn(makes), Math.max(...(Object.keys(METAL_TEACHES) as Array<keyof Materials>).filter((kind) => makes[kind] > 0).map((kind) => METAL_TEACHES[kind])), { saved });

/** 🔩 How long something takes that this player begins now, and whether it will come out broken, 🔧 with
 *  the tools that are there for it. That is written down with the job from the start, or two games could think differently
 *  of it. `asks`: the tool that it takes. (Whoever begins it has seen to it that there is one.) 🔌 And of motors and
 *  control boards, which `gives` so many, how many will come out. (`skill`: what it goes by, where that is no matter of what it gives.) */
export function begun(
  { hours, level, gives, skill: by = gives ? 'electronics' : 'assembly' }: Pick<Recipe, 'hours' | 'level'> & { gives?: number; skill?: Skill }, tools: Tools = NO_TOOLS, asks: string | null = null, luck = Math.random(),
): { hours: number; broken?: true; gives?: number } {
  const skill = skillLevel(by);
  return {
    hours: quickly(hours, skill) * (timesWith(tools, asks) ?? 1),
    ...(gives ? { gives: gives + (by === 'electronics' && luck * 100 < oneMoreIn100(gives, skill) ? 1 : 0) } : luck * 100 < brokenWith(tools, brokenIn100(level, skill)) && { broken: true as const }),
  };
}

/** "📈 ASSEMBLY 12", for news and panels. */
export const skillLine = (skill: Skill, level: number): string => `📈 ${SKILLS.find((one) => one.skill === skill)!.name} ${level}`;
