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

import { PIPED, doorHoseId, hangingOf, isBare, kindsOf, links, type HoseWord, type Piped } from './hoseLine';
import { atlasAdjacency, atlasComponent, ownValue, type AtlasEntry } from './stationAtlas';

type Atlas = Record<string, AtlasEntry>;

/** Those modules, which are all of a station or a ship, in groups that have that together: in an order that every game has alike. */
export function pipedGroups(atlas: Atlas, hull: Iterable<string>, kind: Piped): string[][] {
  const rooms = [...hull].sort();
  const words = rooms.flatMap((room): readonly HoseWord[] => ownValue(atlas, room)?.hoses ?? []);
  const bare = new Set(words.filter(isBare).map(({ id }) => id));
  // (So it is nearly always.)
  if (bare.size === 0) return rooms.length > 0 ? [rooms] : [];
  const doors = atlasAdjacency(atlas);
  const next = new Map(rooms.map((room) => [room, new Set([...doors.get(room) ?? []].filter((to) => !bare.has(doorHoseId(room, to))))]));
  for (const [a, b] of links(hangingOf(words), kind)) {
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
    const shut = hangingOf([roomId, room].flatMap((id): readonly HoseWord[] => ownValue(atlas, id)?.hoses ?? []))
      .filter(({ ends, to }) => to === null && [roomId, room].every((id) => ends.some((end) => end.room === id)));
    return [{ room, lacks, shut: lacks.filter((kind) => shut.some(({ carries }) => kindsOf(carries).includes(kind))) }];
  });
}
