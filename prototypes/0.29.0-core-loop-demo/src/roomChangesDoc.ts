/**
 * ✍️ The signed list of what stands in a room by rights (roomChanges.ts), in the room's data: the player's game signs
 * what they change there, if they may, and puts back whatever is there otherwise.
 *
 *  - Signing. Nothing else in the game has to know of it: what this page writes into the maps that the list is about
 *    is signed as soon as it is written. The list begins with all there is, once somebody who may build has been there
 *    for a while. Who built there and no longer may is noted by whoever may (`ends`).
 *  - Putting it back. Any player's game does that, of anybody's room that has a deed: after two seconds where they
 *    may build there, and else after some more, as the word on it may still be on its way. Each time later than the last, so
 *    that nobody makes a room's data grow for ever by going on at it.
 *
 * Whoever is in the room can delete lines of the list. The games that know them put those back, too. The list goes
 * along with this computer's copy of the room (roomCache.ts), so a player who was there before knows it when they come
 * back, whatever happened meanwhile.
 *
 * What this can't do: a room whose list no game knows that is there says nothing. And the plans for ships, docks,
 * tanks, tables and jobs aren't on it, as any visitor's game goes on with those by itself. A game that can't tell who may
 * build there puts nothing back.
 *
 * Pinned by roomChangesDoc.test.ts, and with several games by changesRandom.test.ts.
 */

import type * as Y from 'yjs';
import { canonicalJson } from './chatSign';
import { cantTellWho, couldSince, everCould, onBooksChange } from './companyBooks';
import { META_KEY, doorOf, isDoorLayoutRecord } from './doorLayoutDoc';
import { placeNow, withMeasure } from './floorPlanDoc';
import { changePieces, isFurnitureRecord, pieceOf } from './furnitureDoc';
import type { FurnitureKind } from './furniture';
import { getIdentityPub, signIdentity } from './keypair';
import { wasBuiltHere } from './moduleBuildDoc';
import { MAPS, AREAS, areaOf, asChange, changeBytes, changeId, inPlace, needFor, placeOf, readChanges, signChange, type Change, type Draft, type Listed, type Need } from './roomChanges';
import { movedWindow } from './roomShift';
import { isSignedBy, signedOnce, type SignedOnce } from './signedOnce';
import { isVat } from './water';
import { isWindowLayoutRecord } from './windowLayoutDoc';

/** The lines, by their ids. */
export const CHANGES_MAP = 'changes';

/** What anybody may put into a room, or take out of it, by rules of its own. (The place for a vat is there for as long
 *  as the job is that it was kept for: moduleBuildDoc.ts.) */
const FREE: ReadonlySet<FurnitureKind> = new Set(['cargo-crate', 'gift-sack', 'gas-can', 'swap-mat', 'pallet-jack', 'vat-site', 'quad-vat-site']);

/** Somebody who may build there has been in the room for so long before the list begins. */
export const BEGINS_AFTER = 15_000;
/** A list of more lines than that begins anew. */
export const MOST_LINES = 300;
/** Put back after that long, as the word on it may still be on its way: by a game whose player may build there and has
 *  been there for a while, and by any other one, up to twice that. */
const MINE_AFTER = 2_000;
const OTHERS_AFTER = 5_000;
/** …at most, however often it was, and how long until that is forgotten. */
const AT_MOST = 30_000;
const CALM_AFTER = 10 * 60_000;
/** A line that somebody deleted is put back at once, and then so often. */
const PUT_BACK_EVERY_MS = 60_000;

export interface RoomChangesDeps {
  /** Is all of the room's data here? */
  ready: () => boolean;
  /** Does a game that is on hold this table where it is, whoever takes it out (casinoDoc.ts)? */
  isHeld?: (id: string) => boolean;
}

interface Guard extends RoomChangesDeps {
  doc: Y.Doc;
  id: string;
  once: SignedOnce<Change>;
  /** All lines whose signature holds that this game has heard of here. */
  lines: Map<string, Change>;
  /** What they came to when it was looked at last; null since there are more of them. */
  read: { at: number; list: Listed } | null;
  /** Something changed that the list is about, since it was held against it. */
  isNews: boolean;
  /** What the player changed, and is still to be signed. */
  touched: Set<string>;
  readyAt: number;
  /** So much later than the soonest visitor's game this one is: not all of them at once, and all it puts back in one go. */
  late: number;
  /** What isn't as it should be: since when, and how long it is left like that. */
  wrong: Map<string, { since: number; after: number }>;
  /** How often each was put back lately. */
  again: Map<string, { times: number; at: number }>;
  putAt: Map<string, number>;
  close: () => void;
}
let guard: Guard | null = null;

const isGone = (doc: Y.Doc): boolean => (doc as { isDestroyed?: boolean }).isDestroyed === true;

/** From now on it is about this room. Before the others' data comes in, so that the list is known as this computer
 *  had it. */
export function bindRoomChanges(doc: Y.Doc, id: string, deps: RoomChangesDeps): void {
  guard?.close();
  const map = doc.getMap<unknown>(CHANGES_MAP);
  const look = (): void => {
    for (const [key, raw] of map) here.once.at(key, raw);
  };
  const mapNames = new Map<unknown, string>([...MAPS].map((name) => [doc.getMap(name), name]));
  const plan = doc.getMap('floorPlan');
  const wrote = ({ local, changed }: Y.Transaction): void => {
    const all = changed as ReadonlyMap<unknown, ReadonlySet<string | null>>;
    // As the room gets another length all there is moves along with it: nobody changed any of it, and it would be
    // signed as it is there, whoever put it there.
    const isMine = local && !all.get(plan)?.has('moved');
    for (const [type, keys] of all) {
      const name = mapNames.get(type);
      if (!name) continue;
      here.isNews = true;
      if (isMine) for (const key of keys) if (key !== null && needFor(placeOf(name, key))) here.touched.add(placeOf(name, key));
    }
    if (local && here.touched.size) signTouched(here);
  };
  const here: Guard = {
    ...deps, doc, id,
    once: signedOnce({
      map: () => (guard === here && !isGone(doc) ? map : null),
      read: (key, raw) => {
        const line = asChange(raw, id);
        return line && changeId(line) === key ? line : null;
      },
      isGood: (line) => isSignedBy(line.by, changeBytes(line), line.sig),
      // (What this computer had of the list counts, also where somebody took it out since: that may come in before any
      // of it was checked.)
      found: (key, line) => {
        if (guard === here && !here.lines.has(key)) hear(here, key, line);
      },
    }),
    lines: new Map(), read: null, isNews: true, touched: new Set(), readyAt: Infinity, late: 1 + Math.random(), wrong: new Map(), again: new Map(), putAt: new Map(),
    close: () => {
      stop();
      map.unobserve(look);
      doc.off('afterTransaction', wrote);
    },
  };
  guard = here;
  const stop = onBooksChange(() => { here.read = null; }); // (somebody may, or may no longer)
  map.observe(look);
  doc.on('afterTransaction', wrote);
  look();
}

// ── What it says ─────────────────────────────────────────────────────────────

const could = ({ doc, id }: Guard, who: string, need: Need, at?: number): boolean => couldSince(doc, id, who, need, at) !== null;

/** Who may do that changes with the deed and the companies' books: so it is worked out anew so often anyway, ms. */
const READ_AGAIN_MS = 5_000;
function listOf(here: Guard, now = Date.now()): Listed {
  if (!here.read || Math.abs(now - here.read.at) >= READ_AGAIN_MS) {
    const known = new Map<string, boolean>();
    const once = (who: string, need: Need, at?: number): boolean => {
      const key = `${who} ${need} ${at}`;
      if (!known.has(key)) known.set(key, could(here, who, need, at));
      return known.get(key)!;
    };
    here.read = { at: now, list: readChanges(here.lines, once) };
    here.isNews = true;
  }
  return here.read.list;
}
function hear(here: Guard, id: string, line: Change): void {
  here.lines.set(id, line);
  here.read = null;
}

const valueAt = ({ doc }: Guard, place: string): unknown => {
  const { map, key } = inPlace(place);
  return doc.getMap<unknown>(map).get(key) ?? null;
};

/** What somebody put there, as the game goes by it, whichever length the room had then and whatever wrote it down: a
 *  piece, a door or a window. (As a room gets another length, any player's game writes all of them down anew:
 *  moduleLengthDoc.ts.) `isListed`: as the list has it. */
function thingOf({ doc }: Guard, place: string, value: unknown, isListed = false): object | null {
  const { map, key } = inPlace(place);
  if (map === 'furniture') return isFurnitureRecord(value) ? pieceOf(doc, value) : null;
  if (map === 'doorLayout') return isListed ? doorOf(key, value, 0) : doorOf(key, value);
  return map === 'windowLayout' && isWindowLayoutRecord(value) ? placeNow(doc, value, movedWindow) : null;
}
function isSame(here: Guard, place: string, is: unknown, listed: unknown): boolean {
  if (spelled(is) === spelled(listed)) return true;
  const [a, b] = [thingOf(here, place, is), thingOf(here, place, listed, true)] as Array<{ bay?: string } | null>;
  // Where a door leads to may say whoever may build something at it; and what is in a rack is where that is.
  const free = { label: undefined, placed: undefined, ...(a?.bay !== undefined && { x: 0, z: 0, rot: 0 }) };
  return !!a && !!b && spelled({ ...a, ...free }) === spelled({ ...b, ...free });
}
/** …and how the list has it: with the measure that it goes by, or nobody could tell later where it was. (A record
 *  from before rooms had another length doesn't say.) */
function kept(here: Guard, place: string, value: unknown): unknown {
  const thing = thingOf(here, place, value);
  return thing ? withMeasure(here.doc, { ...thing, ...(inPlace(place).map === 'doorLayout' && { placed: true }) }) : value;
}
/** (What can't be spelled is nothing that the game writes.) */
function spelled(value: unknown): string {
  try {
    return canonicalJson(value);
  } catch {
    return '';
  }
}

/** Is that something that anybody may put there? */
const isFree = ({ isHeld }: Guard, place: string, value: unknown): boolean => {
  const { map, key } = inPlace(place);
  return map === 'furniture' && isFurnitureRecord(value) && (FREE.has(value.kind) || isHeld?.(key) === true);
};

const DOORS_MARKED = placeOf('doorLayout', META_KEY);
/** What any player's game puts there of itself, as things take their course: a vat whose job is done, and the one door
 *  that somebody came in by where a room has lost all of its own (main.ts beforeArrive). The next one who may build
 *  there signs it. */
function cameByItself({ doc }: Guard, place: string, value: unknown, { things }: Listed): boolean {
  const { map, key } = inPlace(place);
  if (map === 'furniture') return isFurnitureRecord(value) && isVat(value.kind) && wasBuiltHere(doc, key);
  // (That a room says itself which doors it has makes no difference where there is one.)
  if (place === DOORS_MARKED) return [...doc.getMap(map).values()].some(isDoorLayoutRecord);
  return map === 'doorLayout' && ![...things].some(([other, { value: door }]) => inPlace(other).map === map && isDoorLayoutRecord(door));
}

/** What is there otherwise than it should be, and how it should be. `news` gets what came there by itself. */
function wrongIn(here: Guard, list: Listed, news?: Set<string>): Map<string, unknown> {
  const { things, begun } = list;
  const wrong = new Map<string, unknown>();
  for (const [place, { value }] of things) {
    const is = valueAt(here, place);
    if (!isSame(here, place, is, value) && (value !== null || !isFree(here, place, is))) wrong.set(place, value);
  }
  for (const map of MAPS) {
    for (const [key, is] of here.doc.getMap<unknown>(map)) {
      const place = placeOf(map, key);
      if (!begun.has(areaOf(place) ?? '') || things.has(place) || is === null || isFree(here, place, is)) continue;
      if (cameByItself(here, place, is, list)) news?.add(place);
      else wrong.set(place, null);
    }
  }
  return wrong;
}

// ── Signing ──────────────────────────────────────────────────────────────────

function write(here: Guard, draft: Draft): void {
  const line = signChange(draft, signIdentity);
  const id = changeId(line);
  hear(here, id, line);
  here.once.known(line);
  here.doc.getMap<unknown>(CHANGES_MAP).set(id, line);
}

/** Sign what the player changed, once the list has begun; until then all there is will be signed with it. (Where they
 *  may not change that, it isn't, and any game puts it back.) */
function signTouched(here: Guard): void {
  const { doc, id, touched } = here;
  if (!here.ready()) return;
  const me = getIdentityPub();
  const list = listOf(here);
  if (!list.begun.size) return;
  const isSure = !cantTellWho(doc, id); // (or there may be a later word on it that this game doesn't go by)
  const is: Record<string, unknown> = {};
  let at = Date.now();
  for (const place of touched) {
    const since = couldSince(doc, id, me, needFor(place)!);
    const area = areaOf(place)!;
    if (since !== null && !list.begun.has(area)) continue; // (it is signed as that begins)
    touched.delete(place);
    const [value, thing] = [valueAt(here, place), list.things.get(place)];
    if (since === null || spelled(value) === '' || (isSure && isSame(here, place, value, thing?.value ?? null))) continue;
    // (A crate is on the list only where something stood that is.)
    const free = isFree(here, place, value);
    if (free && !thing?.value) continue;
    is[place] = free ? null : kept(here, place, value);
    // Never before the last word on it, whoever's clock is ahead.
    at = Math.max(at, since, (thing?.at ?? 0) + 1, list.begun.get(area)! + 1);
  }
  if (Object.keys(is).length) write(here, { v: 1, k: 'set', room: id, by: me, at, is });
}

/** All there is in these areas now. */
function allOf(here: Guard, areas: ReadonlyMap<string, unknown>): Record<string, unknown> {
  const is: Record<string, unknown> = {};
  for (const map of MAPS) {
    for (const [key, value] of here.doc.getMap<unknown>(map)) {
      const place = placeOf(map, key);
      if (areas.has(areaOf(place) ?? '') && value !== null && spelled(value) !== '' && !isFree(here, place, value)) is[place] = kept(here, place, value);
    }
  }
  return is;
}

/** Of whom it may have to be noted that they can no longer build there: with what stays good of theirs, and no earlier
 *  than when. Also those who never changed anything, or they could still sign something with a date from before. */
function goneOf(here: Guard, { begun, left, noted, since }: Listed): Map<string, { keeps: string[]; after: number }> {
  const gone = new Map([...left].filter(([, { isOpen }]) => isOpen).map(([who, { keeps, at }]) => [who, { keeps, after: at }]));
  for (const [who, at] of begun.size ? everCould(here.doc, here.id) : []) {
    if (at > since && at > (noted.get(who) ?? 0)) gone.set(who, { keeps: left.get(who)?.keeps ?? [], after: at });
  }
  return gone;
}

/** What a player who may build there signs by itself: the beginning of the list, and who may no longer do that. */
function keepList(here: Guard, list: Listed, now: number): void {
  const { doc, id } = here;
  const me = getIdentityPub();
  if (!could(here, me, 'build') || now - here.readyAt < BEGINS_AFTER) return;
  for (const [who, { keeps, after }] of goneOf(here, list)) {
    // (It would say nothing of a time when they still could; and that may be later than now, by the clock of who
    // dismissed them.)
    const at = Math.max(now, after);
    if (!could(here, who, 'build', at)) write(here, { v: 1, k: 'ends', room: id, by: me, at, who, keeps });
  }
  const isLong = here.lines.size - list.over.length > MOST_LINES && list.counts.size > MOST_LINES / 2;
  const areas = new Map([...AREAS].flatMap(([area, need]) => {
    const since = isLong || !list.begun.has(area) ? couldSince(doc, id, me, need) : null;
    return since === null ? [] : [[area, since] as const];
  }));
  if (!areas.size || (isLong && here.wrong.size)) return;
  // (Of what is on it already the list knows better than the room.)
  const is = isLong ? {} : allOf(here, areas);
  for (const [place, { value }] of list.things) {
    if (!areas.has(areaOf(place)!)) continue;
    if (value === null) delete is[place];
    else is[place] = value;
  }
  write(here, { v: 1, k: 'all', room: id, by: me, at: Math.max(now, list.last + 1, ...areas.values()), of: [...areas.keys()], is });
}

// ── Once a second ────────────────────────────────────────────────────────────

/** Looked at once a second (main.ts tendBuilds). How many things were put back just now that nobody who may had put like
 *  that. */
export function tendRoomChanges(now = Date.now()): number {
  const here = guard;
  if (!here || isGone(here.doc) || !here.ready()) return 0;
  if (here.readyAt > now) here.readyAt = now;
  // (Nor by half of it. But nobody keeps a game from it for long, by writing more and more there.)
  if (here.once.isBusy() && now - here.readyAt < BEGINS_AFTER) return 0;
  if (here.touched.size) signTouched(here);
  // A company could build there that has its shares on Chia, where this game can't look. Others can, and tend the room.
  if (cantTellWho(here.doc, here.id)) return 0;
  keepList(here, listOf(here, now), now);
  const list = listOf(here, now);
  tendLines(here, list, now);
  return putBack(here, list, now);
}

/** What somebody took out of the list comes back, and what nobody needs any more goes. (Only whoever may build there
 *  clears that away: a visitor's game may not know yet by which company's book somebody else could.) */
function tendLines(here: Guard, { counts, over }: Listed, now: number): void {
  const { doc, lines, once, putAt } = here;
  const map = doc.getMap<unknown>(CHANGES_MAP);
  const missing = [...counts].filter((id) => !map.has(id) && Math.abs(now - (putAt.get(id) ?? -Infinity)) >= PUT_BACK_EVERY_MS);
  const old = over.length && could(here, getIdentityPub(), 'build') ? over.filter((id) => map.has(id)) : [];
  for (const id of old) lines.delete(id); // (nothing goes by them)
  if (!missing.length && !old.length) return;
  doc.transact(() => {
    for (const id of missing) {
      once.known(lines.get(id)!);
      putAt.set(id, now);
      map.set(id, lines.get(id));
    }
    for (const id of old) map.delete(id);
  });
}

function putBack(here: Guard, list: Listed, now: number): number {
  if (!here.isNews && !here.wrong.size) return 0;
  here.isNews = false;
  // (Whoever has just come may have been away as somebody else was let build there.)
  const isSure = now - here.readyAt >= BEGINS_AFTER && could(here, getIdentityPub(), 'build');
  const wrong = wrongIn(here, list, here.touched);
  for (const place of here.wrong.keys()) if (!wrong.has(place)) here.wrong.delete(place);
  if (!wrong.size) return 0;
  const due = new Map<string, unknown>();
  for (const [place, value] of wrong) {
    let seen = here.wrong.get(place);
    if (!seen) {
      const last = here.again.get(place);
      const times = last && Math.abs(now - last.at) < CALM_AFTER ? last.times : 0;
      seen = { since: now, after: Math.min((isSure ? MINE_AFTER : OTHERS_AFTER * here.late) * 2 ** times, AT_MOST) };
      here.wrong.set(place, seen);
    }
    if (Math.abs(now - seen.since) < seen.after) continue;
    due.set(place, value);
    here.wrong.delete(place); // (if it is wrong again a moment later, that takes longer)
    here.again.set(place, { times: (here.again.get(place)?.times ?? 0) + 1, at: now });
  }
  if (!due.size) return 0;
  const nobodys = [...due.keys()].filter((place) => !wasSaid(here, place, valueAt(here, place)));
  here.doc.transact(() => {
    const pieces = new Map<string, unknown>();
    for (const [place, value] of due) {
      const { map, key } = inPlace(place);
      if (map === 'furniture') pieces.set(key, value);
      else if (map === 'doorLayout') putDoor(here.doc, key, value);
      else if (value === null) here.doc.getMap(map).delete(key);
      else here.doc.getMap(map).set(key, value);
    }
    if (pieces.size) changePieces(here.doc, pieces);
  });
  return nobodys.length;
}
/** Did somebody who could put it like that, before the last word on it? Then two of them changed the same thing before
 *  they heard of each other, and of the room's data the other one's was left. */
const wasSaid = (here: Guard, place: string, value: unknown): boolean => [...here.lines.values()].some((line) =>
  (line.k === 'set' || line.k === 'all') && Object.keys(line.is).includes(place) && isSame(here, place, value, line.is[place]) && could(here, line.by, needFor(place)!, line.at));

function putDoor(doc: Y.Doc, id: string, value: unknown): void {
  const doors = doc.getMap('doorLayout');
  if (value === null) doors.delete(id);
  else doors.set(id, value);
  doc.getMap('floorPlan').delete(`door:${id}`); // (its slide is in its place already: floorPlanDoc.ts clearDoorSlide)
}

/** …in words, for those who may build there. */
export const putBackWords = (things: number): string =>
  `✍️ Somebody changed ${things === 1 ? 'something' : `${things} things`} here who may not build in this room. The game has put ${things === 1 ? 'it' : 'them'} back.`;

/** For tests: what is there otherwise than it should be. */
export const wrongNow = (): string[] => (guard ? [...wrongIn(guard, listOf(guard)).keys()] : []);
