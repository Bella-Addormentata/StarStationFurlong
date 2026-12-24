/**
 * ⚡ Power across a station, and between it and the ships docked there
 * (Dorkmo 2026-12-24: "Modules should share across vestibules to other parts of
 * a station or ship. A dock should allow for shore power connections").
 *
 * The modules joined for good, a station's or a ship's, are one grid: what they
 * make together is there for what they use together. A docked ship is a grid of
 * its own. Over the dock goes shore power: whichever side has some to spare
 * gives it to the side that is short, never more than it can spare, so a ship
 * at a dock puts no station in the dark. Either side can switch it off at its
 * own port.
 *
 * It is worked out from the station atlas, where each module says what it uses
 * and makes (power.ts PowerNews), and every game with the same atlas gets the
 * same answer. A module nobody has heard from yet counts for nothing, on either
 * side of the sum.
 *
 * Pure: pinned by stationPower.test.ts.
 */

import { cleanPower, type PowerNews } from './power';
import { atlasComponents, berthsIn, type AtlasEntry, type BerthEnd } from './stationAtlas';

export interface PoweredModule {
  roomId: string;
  name: string;
  /** What it says of itself; null: not heard from. */
  news: PowerNews | null;
}

/** What is at the other end of a dock of this grid. */
export interface ShoreLink {
  /** The dock's own end, in one of this grid's modules… */
  here: BerthEnd;
  /** …and the module docked at it. */
  far: { roomId: string; name: string };
  /** `on`: joined. `offHere`, `offThere`: switched off, at this end or at the
   *  other one. `unheard`: nothing is known of its power yet. */
  state: 'on' | 'offHere' | 'offThere' | 'unheard';
  /** What comes in over it, in watts; less than nothing: what goes out. */
  comes: number;
}

export interface GridPower {
  /** The grid's modules, by name. */
  modules: PoweredModule[];
  use: number;
  make: number;
  shore: ShoreLink[];
  /** What comes in over all its docks together, less what goes out. */
  comes: number;
  /** What it lacks; 0 while there is enough. */
  short: number;
}

interface Grid {
  rooms: string[];
  use: number;
  make: number;
  heard: boolean;
  /** What it makes past its own use, less what it gave away; less than nothing
   *  while it is short. */
  left: number;
}

const own = (atlas: Record<string, AtlasEntry>, roomId: string): AtlasEntry | undefined =>
  (Object.prototype.hasOwnProperty.call(atlas, roomId) ? atlas[roomId] : undefined);

function gridOf(rooms: Iterable<string>, newsOf: (roomId: string) => PowerNews | null): Grid {
  const grid: Grid = { rooms: [...rooms], use: 0, make: 0, heard: false, left: 0 };
  for (const roomId of grid.rooms) {
    const news = newsOf(roomId);
    if (!news) continue;
    grid.heard = true;
    grid.use += news.use;
    grid.make += news.make;
  }
  grid.left = grid.make - grid.use;
  return grid;
}

const keyOf = ({ roomId, doorId }: BerthEnd): string => JSON.stringify([roomId, doorId]);

/** The power of the grid `roomId` is part of, or null where the atlas has no
 *  such room. Whatever else a station's modules make, use up and share the same
 *  way can be asked for too: `told` is what a module says of it. */
export function gridPowerAt(
  atlas: Record<string, AtlasEntry>, roomId: string, told: (entry: AtlasEntry) => PowerNews | undefined = ({ power }) => cleanPower(power),
): GridPower | null {
  if (!own(atlas, roomId)) return null;
  const newsOf = (id: string): PowerNews | null => {
    const entry = own(atlas, id);
    return (entry && told(entry)) ?? null;
  };
  const grids = atlasComponents(atlas).map((rooms) => gridOf(rooms, newsOf));
  const at = new Map(grids.flatMap((grid) => grid.rooms.map((id) => [id, grid] as const)));
  const mine = at.get(roomId)!;
  const off = ({ roomId: id, doorId }: BerthEnd): boolean => newsOf(id)?.shoreOff?.includes(doorId) === true;
  const nameOf = (id: string): string => own(atlas, id)?.name || 'Module';
  const shore: ShoreLink[] = [];
  const flows: Array<{ ends: [BerthEnd, BerthEnd]; grids: [Grid, Grid]; key: string }> = [];

  for (const berth of berthsIn(atlas)) {
    if (!berth.both) {
      // One room's word alone. Where the other has been heard from since, it
      // has left; before that, it is not known what it uses.
      const [here] = berth.ends;
      const there = own(atlas, berth.names);
      if (at.get(here.roomId) !== mine || at.get(berth.names) === mine) continue;
      if (there && newsOf(there.roomId) && there.lastSeen > own(atlas, here.roomId)!.lastSeen) continue;
      shore.push({ here, far: { roomId: berth.names, name: nameOf(berth.names) }, state: off(here) ? 'offHere' : 'unheard', comes: 0 });
      continue;
    }
    const { ends } = berth;
    const joined: [Grid, Grid] = [at.get(ends[0].roomId)!, at.get(ends[1].roomId)!];
    if (joined[0] === joined[1]) continue;
    if (joined[0].heard && joined[1].heard && !ends.some(off)) flows.push({ ends, grids: joined, key: ends.map(keyOf).sort().join() });
    else if (joined.includes(mine)) {
      const [here, there] = joined[0] === mine ? ends : [ends[1], ends[0]];
      shore.push({
        here, far: { roomId: there.roomId, name: nameOf(there.roomId) }, comes: 0,
        state: off(here) ? 'offHere' : off(there) ? 'offThere' : 'unheard',
      });
    }
  }

  // One dock after another, in an order every game has alike.
  flows.sort((a, b) => (a.key < b.key ? -1 : 1));
  for (const { ends, grids: [a, b] } of flows) {
    const given = Math.min(Math.max(a.left, b.left, 0), Math.max(-a.left, -b.left, 0));
    const gives = a.left > b.left ? 0 : 1;
    [a, b][gives].left -= given;
    [a, b][1 - gives].left += given;
    if (a !== mine && b !== mine) continue;
    const [here, there] = a === mine ? ends : [ends[1], ends[0]];
    const comes = given === 0 ? 0 : (gives === 0) === (a === mine) ? -given : given;
    shore.push({ here, far: { roomId: there.roomId, name: nameOf(there.roomId) }, state: 'on', comes });
  }

  return {
    modules: mine.rooms.map((id) => ({ roomId: id, name: nameOf(id), news: newsOf(id) }))
      .sort((a, b) => a.name.localeCompare(b.name) || (a.roomId < b.roomId ? -1 : 1)),
    use: mine.use, make: mine.make,
    shore: shore.sort((a, b) => (keyOf(a.here) < keyOf(b.here) ? -1 : 1)),
    comes: shore.reduce((sum, { comes }) => sum + comes, 0),
    short: Math.max(0, -mine.left),
  };
}
