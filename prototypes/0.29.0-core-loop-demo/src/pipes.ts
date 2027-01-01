/**
 * 🔗 Which of the modules that are joined for good have hoses between them, for fuel, for water or for CO₂: only those have that together (waterHere.ts,
 * stationAir.ts, stationPower.ts, autoRefuel.ts). Dorkmo, 2027-01-01: "Let's need it for every transfer [...] Running hoses between permanent parts
 * of a station will be a normal part of station building now."
 *
 * Along the tube between two of them is one that was there from the start, unless their records say that there is none yet: players built one of them
 * all by hand. Then the hoses count that players in space suits fitted between them (hosesHere.ts), for as long as those are open. It goes on from
 * module to module, and it is all worked out from the station atlas: every game that has the same one gets the same.
 *
 * A module of an older game says nothing of hoses, and has all it ever had.
 *
 * Pure: pinned by pipes.test.ts.
 */

import { moduleHalves } from './doorMatch';
import { PIPED, doorHoseId, hangingOf, isBare, kindsOf, links, placed, portsOf, reaches, type HoseEnd, type HoseOn, type HoseWord, type Piped, type PortAt } from './hoseLine';
import { atlasAdjacency, atlasComponent, atlasPoses, ownValue, type AtlasEntry, type AtlasPose } from './stationAtlas';

type Atlas = Record<string, AtlasEntry>;

const wordsOf = (atlas: Atlas, rooms: readonly string[]): HoseWord[] => rooms.flatMap((room): readonly HoseWord[] => ownValue(atlas, room)?.hoses ?? []);

/** Where the modules stand around that one. (Somebody else's station may say what makes no sense: then nobody knows.) */
function around(atlas: Atlas, room: string): AtlasPose[] {
  try {
    return atlasPoses(atlas, room, { reverse: true });
  } catch {
    return [];
  }
}

/** Those that are on, but for the ones whose ends have come too far apart since, as a module got longer. (Where nobody knows where the two stand,
 *  whoever fitted it did.) */
function hanging(atlas: Atlas, words: readonly HoseWord[]): HoseOn[] {
  return hangingOf(words).filter(({ ends: [a, b] }) => {
    const poses = around(atlas, a.room);
    const port = ({ room, port: no }: HoseEnd): PortAt | undefined => {
      const pose = poses.find(({ roomId }) => roomId === room);
      return pose && placed(portsOf(moduleHalves(pose.dims), pose.cupola)[no], pose);
    };
    const [from, to] = [port(a), port(b)];
    return !from || !to || reaches(from, to);
  });
}

/** Does that go between these two, which are joined for good, by a door or a hose of their own? `more`: what is down in records that can be read. */
export function isPiped(atlas: Atlas, a: string, b: string, kind: Piped, more: readonly HoseWord[] = []): boolean {
  const [words, along] = [[...wordsOf(atlas, [a, b]), ...more], doorHoseId(a, b)];
  return !words.some((word) => isBare(word) && word.id === along) || links(hanging(atlas, words), kind).some((ends) => ends.includes(a) && ends.includes(b));
}

/** Those modules, which are all of a station or a ship, in groups that have that together: in an order that every game has alike. */
export function pipedGroups(atlas: Atlas, hull: Iterable<string>, kind: Piped): string[][] {
  const rooms = [...hull].sort();
  const words = wordsOf(atlas, rooms);
  const bare = new Set(words.filter(isBare).map(({ id }) => id));
  // (So it is nearly always.)
  if (bare.size === 0) return rooms.length > 0 ? [rooms] : [];
  const doors = atlasAdjacency(atlas);
  const next = new Map(rooms.map((room) => [room, new Set([...doors.get(room) ?? []].filter((to) => !bare.has(doorHoseId(room, to))))]));
  for (const [a, b] of links(hanging(atlas, words), kind)) {
    next.get(a)?.add(b);
    next.get(b)?.add(a);
  }
  const seen = new Set<string>();
  return rooms.flatMap((first) => {
    if (seen.has(first)) return [];
    seen.add(first);
    const group = [first];
    for (const room of group) {
      for (const to of next.get(room) ?? []) {
        if (seen.has(to) || !next.has(to)) continue;
        seen.add(to);
        group.push(to);
      }
    }
    return [group.sort()];
  });
}

/** The group that the module is in, with itself; itself alone where nobody knows it. */
export const pipedWith = (atlas: Atlas, roomId: string, kind: Piped): string[] =>
  pipedGroups(atlas, atlasComponent(atlas, roomId), kind).find((group) => group.includes(roomId)) ?? [roomId];

export interface Unpiped {
  room: string;
  lacks: Piped[];
  /** …of which there is a hose for, that is shut. */
  shut: Piped[];
}
/** The modules that are joined to this one by a door, and have nothing of that together with it, each with what it lacks: as long as no open hose goes
 *  there for that. */
export function unpiped(atlas: Atlas, roomId: string): Unpiped[] {
  const with_ = PIPED.map((kind) => [kind, new Set(pipedWith(atlas, roomId, kind))] as const);
  return [...atlasAdjacency(atlas).get(roomId) ?? []].sort().flatMap((room) => {
    const lacks = with_.filter(([, group]) => !group.has(room)).map(([kind]) => kind);
    if (lacks.length === 0) return [];
    const shut = hanging(atlas, wordsOf(atlas, [roomId, room]))
      .filter(({ ends, to }) => to === null && [roomId, room].every((id) => ends.some((end) => end.room === id)));
    return [{ room, lacks, shut: lacks.filter((kind) => shut.some(({ carries }) => kindsOf(carries).includes(kind))) }];
  });
}

/** Of a gas that a station has in tanks: those that hoses go to from that module. `own` are the ones of the player's own, which it is where there is
 *  no `from`, and `apart` the others. */
export function storeOf<T extends { tanks: ReadonlyArray<{ roomId: string }> }>(atlas: Atlas, kind: Piped, from: string | undefined, own: T | undefined, apart: readonly T[] = []): T | undefined {
  if (from === undefined) return own;
  const group = new Set(pipedWith(atlas, from, kind));
  return [...(own ? [own] : []), ...apart].find(({ tanks }) => tanks.some(({ roomId }) => group.has(roomId)));
}
