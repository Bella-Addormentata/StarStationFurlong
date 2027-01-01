/**
 * 📜 The diploma that the player makes with TYPE (diplomas.ts), as this browser keeps it, and as it would be printed now: for somebody they know, in a
 * skill, and up to the level that they have reached in that themselves. And whose word one is that hangs somewhere.
 *
 * Pinned by diplomas.test.ts.
 */

import type { Single } from './books';
import { getContact } from './contacts';
import { asNamed, type Named } from './crates';
import { me } from './cratesHere';
import { DEGREES, asDiploma, toSign, type Degree, type Diploma } from './diplomas';
import { keepDraft, keptDraft } from './keptDraft';
import { getIdentityPub, signIdentity } from './keypair';
import { rockDay } from './oreRocks';
import { INKS } from './posters';
import { UNSIGNED, isSignedBy } from './signed';
import { SKILLS, type Skill } from './skills';
import { skillLevel } from './skillsHere';
import type { DyeId } from './yarn';

const KEY = 'ssf-diploma';

export interface DiplomaDraft { to: Named | null; skill: Skill; level: Degree; ink: DyeId }

/** (The skill that they are best at, until they pick another.) */
export function diplomaDraft(): DiplomaDraft {
  const { to, skill, level, ink } = keptDraft<DiplomaDraft>(KEY);
  const best = SKILLS.reduce((a, b) => (skillLevel(b.skill) > skillLevel(a.skill) ? b : a)).skill;
  return { to: asNamed(to), skill: SKILLS.find((one) => one.skill === skill)?.skill ?? best, level: DEGREES.find((one) => one.level === level)?.level ?? DEGREES[0].level, ink: INKS.find((one) => one === ink) ?? 'black' };
}
export const keepDiploma = (draft: DiplomaDraft): boolean => keepDraft(KEY, draft);

let last: { of: string; is: Diploma | null } | null = null;
/** It as it would be printed now; null for as long as it is for nobody, or for more than they can sign for. */
export function diplomaNow(draft = diplomaDraft(), now = Date.now()): Diploma | null {
  const plain = { ...draft, what: 'diploma', by: me(), of: skillLevel(draft.skill), day: rockDay(now), sig: UNSIGNED };
  const of = JSON.stringify(plain);
  if (last?.of !== of) {
    // (As everybody reads it: that is what is signed.)
    const is = asDiploma(plain);
    last = { of, is: is && { ...is, sig: signIdentity(toSign(is)) } };
  }
  return last!.is;
}

/** Whose word something is: is it signed with the key of whoever it says, is that the player, and what do they call them, if they know them? */
export interface Signed { genuine: boolean; own: boolean; known: string | null }
/** …if it is something that somebody signs. */
export const signedHow = (is: Single): Signed | undefined => (is.what === 'diploma' ? { genuine: isSignedBy(is.by, toSign(is), is.sig), own: is.by.key === getIdentityPub(), known: getContact(is.by.key)?.name ?? null } : undefined);
