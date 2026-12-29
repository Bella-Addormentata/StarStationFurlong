/**
 * ✍️ What stands in a room because somebody put it there who may: a list of signed changes (step 5 of the
 * market; the plan of 2026-12-28: "Computers that know of it refuse its changes").
 *
 * The room's data is one shared document, and a changed game can write anything into it. So whoever may build
 * in a room signs what they change there: each piece of furniture, door, window and wall covering, the room's
 * name, its rules for racks, and who gets in (AREAS). Every game works out from those lines what stands there
 * by rights, the same in all of them, and puts back whatever the room's data says differently
 * (roomChangesDoc.ts).
 *
 *  - `set`   these things are so now; null for one that is gone.
 *  - `all`   the same, for all there is: what isn't in it, and in no later line, isn't there by rights. With one of
 *            those the list begins.
 *  - `ends`  somebody may no longer do that. Of what they signed until then these lines stay good, and no others:
 *            or a changed game could go on signing with a date from before. That holds, also once they may again.
 *
 * Of each thing the last line says how it is, by its date. A line counts if its signer could do that at its date
 * (companyBooks.ts couldThen). Dates are those of who signs, but never before the last word on the same thing.
 *
 * What anybody may put into a room is not on the list: crates, sacks, gas cans, mats and jacks, which have rules
 * of their own.
 *
 * Pure: no docs. Pinned by roomChanges.test.ts, and with several games by changesRandom.test.ts.
 */

import { sha256 } from '@noble/hashes/sha256';
import { canonicalJson } from './chatSign';
import { isDeedKey } from './roomDeed';

/** What it takes: to be let build there, or to have the deed. */
export type Need = 'build' | 'deed';

/** What the list is about: maps of a room's document, or single things in them, or all whose keys begin like that (up to
 *  a colon), and what each takes. */
export const AREAS: ReadonlyMap<string, Need> = new Map([
  ['furniture', 'build'], ['doorLayout', 'build'], ['windowLayout', 'build'], ['wallpaperLayout', 'build'],
  ['roomInfo/name', 'build'], ['roomInfo/theme', 'build'], ['roomInfo/accessMode', 'deed'],
  ['racks/who', 'build'], ['racks/share', 'build'], ['racks/out:', 'build'],
]);
/** What a thing is called on the list: by its map, and its key in there. */
export const placeOf = (map: string, key: string): string => `${map}/${key}`;
export function inPlace(place: string): { map: string; key: string } {
  const end = place.indexOf('/');
  return { map: place.slice(0, end), key: place.slice(end + 1) };
}
export const MAPS: ReadonlySet<string> = new Set([...AREAS.keys()].map((area) => area.split('/')[0]));
/** Which of those a thing is in; null for what isn't on the list at all. */
export function areaOf(place: string): string | null {
  return [place, inPlace(place).map, place.slice(0, place.indexOf(':') + 1)].find((area) => AREAS.has(area)) ?? null;
}
/** What it takes to change it. */
export const needFor = (place: string): Need | null => AREAS.get(areaOf(place) ?? '') ?? null;

// ── The lines ────────────────────────────────────────────────────────────────

interface Word {
  v: 1;
  room: string;
  /** Who signs, and when. */
  by: string;
  at: number;
  sig: string;
}
export interface Put extends Word {
  k: 'set' | 'all';
  /** Each thing by its place, as the room's document has it; null for nothing. */
  is: Readonly<Record<string, unknown>>;
  /** `all`: of which areas it is all there is. (A later version of the game may have more of them on the list.) */
  of?: readonly string[];
}
export interface Ends extends Word {
  k: 'ends';
  who: string;
  keeps: readonly string[];
}
export type Change = Put | Ends;
export type Draft<L extends Change = Change> = L extends Change ? Omit<L, 'sig'> : never;

/** A line's length at most, as text: a room of a thousand pieces takes 120,000 letters. */
const LINE_MAX = 400_000;
/** So late is later than all else, with room for a few more after it. */
const LATEST = 2 ** 52;

const utf8 = new TextEncoder();
const base64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unsigned = ({ sig: _, ...draft }: Draft & { sig?: string }): object => draft;
/** What is signed. */
export const changeBytes = (line: Draft): Uint8Array => utf8.encode(`ssf-room-change:v1\n${canonicalJson(unsigned(line))}`);
/** What a line is called, and filed under. */
export const changeId = (line: Draft): string => base64Url(sha256(changeBytes(line)));
export const signChange = <L extends Change>(draft: Draft<L>, sign: (bytes: Uint8Array) => string): L => ({ ...draft, sig: sign(changeBytes(draft)) }) as unknown as L;

const KINDS: ReadonlySet<string> = new Set(['set', 'all', 'ends']);
const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= LATEST;

/** What is filed there, if it is a line of this room's. Its signature is still to be checked. (Only what is signed
 *  counts: a document can hold a field that is undefined, too.) A later version of the game may write lines of another
 *  kind: this one goes by none of them, and leaves them where they are. */
export function asChange(raw: unknown, room: string): Change | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  let line: Record<string, unknown>;
  try {
    const text = canonicalJson(raw);
    if (text.length > LINE_MAX) return null;
    line = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const { v, k, room: where, by, at, sig, is, of, who, keeps } = line;
  if (v !== 1 || where !== room || typeof by !== 'string' || !isDeedKey(by) || !isTime(at) || typeof sig !== 'string') return null;
  const isTexts = (value: unknown): boolean => Array.isArray(value) && value.every((text) => typeof text === 'string');
  if (k === 'ends' && !(typeof who === 'string' && isDeedKey(who) && isTexts(keeps))) return null;
  if ((k === 'set' || k === 'all') && !(is && typeof is === 'object' && !Array.isArray(is))) return null;
  if (k === 'all' && !isTexts(of)) return null;
  return typeof k === 'string' ? (line as unknown as Change) : null;
}

// ── What they come to ────────────────────────────────────────────────────────

export interface Listed {
  /** In these areas, what isn't on the list isn't there by rights: since when. */
  begun: ReadonlyMap<string, number>;
  /** What stands there, or null for what is gone, by its place; by which line, and when that was signed. */
  things: ReadonlyMap<string, { value: unknown; at: number; by: string }>;
  /** The lines that say something that still stands. */
  counts: ReadonlySet<string>;
  /** The ones that nobody needs any more. */
  over: readonly string[];
  /** Those who signed some of it, and may no longer do that: with all of their lines that count, the time of the last
   *  of those, and whether nobody has noted yet that one of them stays good. */
  left: ReadonlyMap<string, { keeps: string[]; at: number; isOpen: boolean }>;
  /** Until when it is noted of somebody which of their lines are good. */
  noted: ReadonlyMap<string, number>;
  /** What was signed before that says nothing any more: since then all there is on the list has begun anew. */
  since: number;
  /** When the last of them was signed. */
  last: number;
}

/** What nothing stands of any more is kept for so long: the one that came after it may turn out not to count, as soon
 *  as a game hears that its signer could not do that any more. */
const KEPT_FOR = 7 * 24 * 60 * 60_000;

const byTime = ([a, x]: readonly [string, Change], [b, y]: readonly [string, Change]): number => x.at - y.at || (a < b ? -1 : a > b ? 1 : 0);

/** What these lines come to, whose signatures were checked. `may`: may they do that, or could they at that time? */
export function readChanges(lines: ReadonlyMap<string, Change>, may: (who: string, need: Need, at?: number) => boolean): Listed {
  const sorted = [...lines].sort(byTime);
  const last = Math.max(0, ...sorted.map(([, { at }]) => at));

  // Of those who may no longer do that: until when, and which of their lines stay good. The last such word is looked at
  // first, as it may be about who signed the ones before. (Two who hear of it at once each know lines that the other one
  // doesn't: all of them stay.)
  const ends = new Map<string, { at: number; keeps: Set<string>; from: [string, Ends][] }>();
  const isNoted = ({ by, at }: Change): boolean => ends.has(by) && at <= ends.get(by)!.at;
  const could = (id: string, line: Change, need: Need): boolean =>
    (isNoted(line) ? ends.get(line.by)!.keeps.has(id) && (need === 'build' || may(line.by, need, line.at)) : may(line.by, need, line.at));
  for (const [id, line] of [...sorted].reverse()) {
    // (Whoever noted it may not have heard yet that they were let again.)
    if (line.k !== 'ends' || may(line.who, 'build', line.at) || !could(id, line, 'build')) continue;
    const { at, keeps, from } = ends.get(line.who) ?? { at: line.at, keeps: new Set<string>(), from: [] };
    ends.set(line.who, { at, keeps: new Set([...keeps, ...line.keeps]), from: [...from, [id, line]] });
  }

  const things = new Map<string, { value: unknown; at: number; by: string }>();
  /** All that counts of those who may no longer do that, and whose of it nobody has noted yet. */
  const theirs = new Map<string, { id: string; at: number; isOpen: boolean }[]>();
  /** When the last thing in it was put otherwise, of each line that counts. */
  const outdone = new Map<string, number>();
  const begun = new Map<string, number>();
  /** All that the lines so far had a word on: what is gone has to be said for as long as one is here that has it. */
  const said = new Set<string>();
  const drop = (place: string, at: number): void => {
    const was = things.get(place);
    if (was) outdone.set(was.by, Math.max(at, outdone.get(was.by)!));
    things.delete(place);
  };
  for (const [id, line] of sorted) {
    if (!KINDS.has(line.k) || !could(id, line, 'build')) continue;
    const { by, at } = line;
    if (!may(by, 'build')) theirs.set(by, [...(theirs.get(by) ?? []), { id, at, isOpen: !isNoted(line) }]);
    if (line.k === 'ends') continue;
    const { is, of } = line;
    const can = { build: true, deed: could(id, line, 'deed') };
    outdone.set(id, at);
    const areas = new Set((of ?? []).filter((area) => AREAS.has(area) && can[AREAS.get(area)!]));
    for (const area of areas) begun.set(area, at);
    for (const place of areas.size ? [...things.keys()] : []) if (areas.has(areaOf(place)!)) drop(place, at);
    for (const [place, value] of Object.entries(is)) {
      const need = needFor(place);
      if (!need || !can[need]) continue;
      drop(place, at);
      if (value !== null || said.has(place) || !begun.has(areaOf(place)!)) things.set(place, { value, at, by: id });
      said.add(place);
    }
  }

  // (Nothing at all may be left of the one that the list begins with.)
  const counts = new Set([...things.values()].map(({ by }) => by));
  for (const area of begun.keys()) counts.add(sorted.filter(([id, line]) => line.k === 'all' && outdone.has(id) && line.of!.includes(area)).pop()![0]);
  // (What was signed before all of it began anew says nothing any more, whoever it was, and whatever date is on it.)
  const since = Math.min(...[...AREAS.keys()].map((area) => begun.get(area) ?? 0));
  for (const { at, from: [last, ...others] } of ends.values()) {
    if (at < since) continue;
    counts.add(last[0]);
    for (const [id, { keeps }] of others) if (keeps.some((one) => !last[1].keeps.includes(one))) counts.add(id);
  }
  const over = sorted.filter(([id, { at, k }]) => KINDS.has(k) && !counts.has(id) && (outdone.get(id) ?? at) < last - KEPT_FOR).map(([id]) => id);
  const left = new Map([...theirs].flatMap(([who, all]) => {
    const still = all.filter(({ at }) => at >= since);
    return still.length ? [[who, { keeps: still.map(({ id }) => id), at: still[still.length - 1].at, isOpen: still.some(({ isOpen }) => isOpen) }] as const] : [];
  }));
  return { begun, things, counts, over, left, noted: new Map([...ends].map(([who, { at }]) => [who, at])), since, last };
}
