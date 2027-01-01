/**
 * 🫧 Air across a station, and what it takes of the power.
 *
 * Dorkmo (2026-12-24): "the whole station can share life support resources
 * similar to electricity". So the modules joined for good, a station's or a
 * ship's, have their air together, what they come with and what their plants
 * and machines make, for all the players in them. What they don't need
 * themselves goes over the docks to whoever is short of it there, as shore
 * power does (stationPower.ts), only that nobody can switch it off.
 *
 * The air the modules come with takes no more than their base need, and that of
 * plants no more than the racks use anyway. Each player past those takes power:
 * SERVED_W where there is air for them, and STRAIN_W where there is none. That
 * comes on top of what the modules say they use, here, in every game alike, and
 * is never written down: it is gone with the crowd.
 *
 * A module nobody has been in yet counts too, by the size the station has it at.
 * (Of its power nothing is known until somebody has.)
 *
 * 🌫️ What the players breathe out goes into the CO₂ tanks of the same modules
 * (co2.ts), as much of it as their air scrubbers take: they work for the first of
 * the players already. 🪢 It gets from one module to the next only through a hose
 * (pipes.ts), unlike the air itself, for which the doors are enough.
 *
 * Pure: pinned by stationAir.test.ts.
 */

import { SERVED_W, STRAIN_W, builtInAir, playersSaid, type AirPart } from './air';
import { CO2_UNIT, inCo2Tank } from './co2';
import type { RoomDims } from './floorPlanDoc';
import { cleanWord, type GasTank } from './gasWords';
import type { GasStore } from './gasTeller';
import { pipedGroups, storeOf } from './pipes';
import { cleanPower, type PowerNews } from './power';
import { atlasComponents, berthsIn, type AtlasEntry } from './stationAtlas';
import { gridPowerAt, type GridPower } from './stationPower';

/** The air of the station, or the ship, that the player is on. */
export interface AirHere {
  /** How many players are aboard, in all its modules… */
  players: number;
  /** …and how many of them in the player's own. */
  here: number;
  modules: number;
  /** How many players it is enough for… */
  enoughFor: number;
  /** …of whom its modules come with air for so many, and its plants and its
   *  machines make it for so many. (The rest comes over a dock.) */
  builtIn: number;
  plants: number;
  machines: number;
  /** How many of those aboard there is no air for… */
  lack: number;
  /** …and what there is less of than of the other, if so. */
  scarcer: AirPart | null;
  /** What life support takes for the players past `builtIn` and `plants`, in watts… */
  takes: number;
  /** …and how much of that falls on the module the player is in. */
  takesHere: number;
  /** 🌫️ Its CO₂; absent where it has no tank for it. */
  co2?: Co2Here;
  /** …and that of those of its modules that no hose goes to from the player's own;
   *  absent where there is none. */
  co2Apart?: Co2Here[];
}

/** 🌫️ The CO₂ tanks of a station or a ship: `rate` is what goes in within an hour. All
 *  in thousandths of a unit. */
export interface Co2Here extends GasStore {
  /** The modules that it is for: those with hoses between them (pipes.ts). */
  rooms: string[];
  /** What is in them, and the most they hold. */
  held: number;
  hold: number;
  /** How many players the air scrubbers take the carbon of, at the most. */
  scrubs: number;
}

type Atlas = Record<string, AtlasEntry>;

/** Modules joined for good, and their air. */
interface Hull {
  rooms: AtlasEntry[];
  /** What all of them are called, and those that we only know of by a door to them: hoses go on from there as well. */
  ids: string[];
  players: number;
  builtIn: number;
  plants: number;
  /** How many players there is each half of the air for. */
  has: Record<AirPart, number>;
  /** How many of its players get none. */
  lack: number;
}

/** A module that has not said how big it is: the standard size. */
const STANDARD: RoomDims = { cols: 2, rows: 2 };

const sum = <T>(of: readonly T[], what: (one: T) => number): number => of.reduce((all, one) => all + what(one), 0);
const least = (has: Record<AirPart, number>): number => Math.min(has.oxygen, has.scrubs);

/** The air and the power of the station with this room in it, which has this
 *  size and so many players; null each where the atlas has no such room, and no
 *  air until the room has told of itself. */
export function airAndPowerAt(atlas: Atlas, roomId: string, dims: RoomDims, here: number, now: number): { air: AirHere | null; power: GridPower | null } {
  const entryOf = (id: string): AtlasEntry | undefined => (Object.prototype.hasOwnProperty.call(atlas, id) ? atlas[id] : undefined);
  const newsOf = ({ power }: AtlasEntry): PowerNews | undefined => cleanPower(power);
  const playersIn = (entry: AtlasEntry): number => (entry.roomId === roomId ? here : playersSaid(newsOf(entry), now));

  const hulls = atlasComponents(atlas).flatMap((ids): Hull[] => {
    const rooms = [...ids].sort().flatMap((id) => entryOf(id) ?? []);
    if (rooms.length === 0) return [];
    const builtIn = sum(rooms, (entry) => (entry.roomId === roomId ? builtInAir(dims) : newsOf(entry)?.air?.builtIn ?? builtInAir(entry.dims ?? STANDARD)));
    const made = (part: AirPart | 'plants'): number => sum(rooms, (entry) => newsOf(entry)?.air?.[part] ?? 0);
    return [{ rooms, ids: [...ids], players: sum(rooms, playersIn), builtIn, plants: made('plants'), has: { oxygen: builtIn + made('oxygen'), scrubs: builtIn + made('scrubs') }, lack: 0 }];
  });

  // Those that hang together by their docks.
  const hullOf = new Map(hulls.flatMap((hull) => hull.rooms.map((entry) => [entry.roomId, hull] as const)));
  const fleetOf = new Map(hulls.map((hull): [Hull, Hull[]] => [hull, [hull]]));
  for (const berth of berthsIn(atlas)) {
    if (!berth.both) continue;
    const [a, b] = berth.ends.map((end) => fleetOf.get(hullOf.get(end.roomId)!));
    if (!a || !b || a === b) continue;
    a.push(...b);
    for (const hull of b) fleetOf.set(hull, a);
  }

  /** What is left when everybody has what there is for them. Players need both
   *  halves, so each hull first uses what it has both of, and the rest of all
   *  of them together is for whoever is short, in an order every game has alike. */
  const spareIn = (fleet: Hull[]): Record<AirPart, number> => {
    const served = sum(fleet, ({ players, has }) => Math.min(players, least(has)));
    const spare = { oxygen: sum(fleet, ({ has }) => has.oxygen) - served, scrubs: sum(fleet, ({ has }) => has.scrubs) - served };
    for (const hull of [...fleet].sort((a, b) => (a.rooms[0].roomId < b.rooms[0].roomId ? -1 : 1))) {
      const wants = Math.max(0, hull.players - least(hull.has));
      const gets = Math.min(wants, least(spare));
      spare.oxygen -= gets;
      spare.scrubs -= gets;
      hull.lack = wants - gets;
    }
    return spare;
  };
  const spares = new Map([...new Set(fleetOf.values())].map((fleet) => [fleet, spareIn(fleet)] as const));

  // What a crowd takes falls on the fullest of its modules.
  const takesOf = ({ players, builtIn, plants, lack }: Hull): number => Math.max(0, players - builtIn - plants - lack) * SERVED_W + lack * STRAIN_W;
  const takes = new Map<string, number>();
  for (const hull of hulls) {
    const told = hull.rooms.filter(newsOf);
    if (told.length === 0 || takesOf(hull) === 0) continue;
    takes.set(told.reduce((most, entry) => (playersIn(entry) > playersIn(most) ? entry : most)).roomId, takesOf(hull));
  }

  // The scrubbers of each group of modules with hoses between them fill the tanks there, one
  // group after the other, as far as there are players for them.
  const co2Of = ({ ids, players }: Hull): Co2Here[] => {
    let breathe = players;
    return pipedGroups(atlas, ids, 'carbondioxide').flatMap((group) => {
      const its = group.flatMap((id) => entryOf(id) ?? []);
      const tanks = its.flatMap((entry): GasTank[] => {
        const [news, word] = [newsOf(entry), cleanWord(entry.co2)];
        return news && (news.co2Tank || word?.hold) ? [{ roomId: entry.roomId, hold: news.co2Tank ?? 0, ...(word && { word }) }] : [];
      });
      if (tanks.length === 0) return [];
      const [held, hold] = [sum(tanks, (tank) => inCo2Tank(tank, now)), sum(tanks, (tank) => tank.hold)];
      const scrubs = sum(its, (entry) => (newsOf(entry)?.air?.scrubs ?? 0) - (newsOf(entry)?.air?.plants ?? 0));
      const fills = held < hold ? Math.min(breathe, scrubs) : 0;
      breathe -= fills;
      return [{ rooms: group, tanks, held, hold, scrubs, rate: fills * CO2_UNIT }];
    });
  };

  const airOf = (hull: Hull): AirHere => {
    const { rooms, players, builtIn, plants, has, lack } = hull;
    const spare = spares.get(fleetOf.get(hull)!)!;
    const stores = co2Of(hull);
    const co2 = storeOf(roomId, undefined, stores);
    const co2Apart = stores.filter((store) => store !== co2);
    return {
      players, here, builtIn, plants, lack,
      modules: rooms.length,
      enoughFor: players - lack + (lack > 0 ? 0 : least(spare)),
      machines: least(has) - builtIn - plants,
      scarcer: spare.oxygen === spare.scrubs ? null : spare.oxygen < spare.scrubs ? 'oxygen' : 'scrubs',
      takes: takesOf(hull),
      takesHere: takes.get(roomId) ?? 0,
      ...(co2 && { co2 }),
      ...(co2Apart.length > 0 && { co2Apart }),
    };
  };

  const mine = entryOf(roomId);
  return {
    air: mine && newsOf(mine) ? airOf(hullOf.get(roomId)!) : null,
    power: gridPowerAt(atlas, roomId, (entry) => {
      const news = newsOf(entry);
      const more = takes.get(entry.roomId) ?? 0;
      return news && more > 0 ? { ...news, use: news.use + more } : news;
    }, now),
  };
}
