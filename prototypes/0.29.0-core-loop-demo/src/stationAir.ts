/**
 * 🫧 Air across a station, and what it takes of the power.
 *
 * What the air machines give is shared the way power is (stationPower.ts): by
 * the modules joined for good, and over a dock by the side with some to spare.
 * The air a module comes with stays its own. Each player past that takes power,
 * in the module they are in: SERVED_W where the machines make air for them, and
 * STRAIN_W where nothing does. It comes on top of what the module says it uses,
 * here, in every game alike, and is never written down: it is gone with the
 * crowd.
 *
 * Pure: pinned by stationAir.test.ts.
 */

import { SERVED_W, STRAIN_W, builtInAir, crowdCounts, type AirPart } from './air';
import type { RoomDims } from './floorPlanDoc';
import { cleanPower } from './power';
import type { AtlasEntry } from './stationAtlas';
import { gridPowerAt, type GridPower } from './stationPower';

/** The air of the module the player is in. */
export interface AirHere {
  players: number;
  /** How many it is enough for… */
  enoughFor: number;
  /** …that many of them by itself. */
  builtIn: number;
  /** How many players past those with air of their own the station's machines
   *  make oxygen for, and take the carbon of. */
  oxygen: number;
  scrubs: number;
  /** How many of the players here there is no air for. */
  lack: number;
  /** What life support takes for the players past its own, in watts. */
  takes: number;
}

type Atlas = Record<string, AtlasEntry>;
/** How many players a module has past those it has air for by itself. */
type CrowdOf = (entry: AtlasEntry) => number;

interface AirGrid {
  /** One of its modules, the same one whichever is asked. */
  key: string;
  oxygen: number;
  scrubs: number;
  /** How many more players it is enough for; less than nothing: it lacks air
   *  for that many. */
  left: number;
}

function airGridAt(atlas: Atlas, roomId: string, crowdOf: CrowdOf): AirGrid | null {
  const of = (part: AirPart): GridPower | null => gridPowerAt(atlas, roomId, (entry) => {
    const news = cleanPower(entry.power);
    return news && { use: crowdOf(entry), make: news.air?.[part] ?? 0 };
  });
  const oxygen = of('oxygen');
  const scrubs = of('scrubs');
  if (!oxygen || !scrubs) return null;
  const left = ({ make, comes, use }: GridPower): number => make + comes - use;
  return {
    key: oxygen.modules.map(({ roomId: id }) => id).sort()[0],
    oxygen: oxygen.make, scrubs: scrubs.make,
    left: Math.min(left(oxygen), left(scrubs)),
  };
}

/** The crowded modules by room id: how many players each lacks air for, and what
 *  life support takes for all that are past its own. Of several on one grid the
 *  machines serve one after another, in an order every game has alike. */
function crowded(atlas: Atlas, crowdOf: CrowdOf): Map<string, Pick<AirHere, 'lack' | 'takes'>> {
  const out = new Map<string, Pick<AirHere, 'lack' | 'takes'>>();
  const still = new Map<string, number>();
  for (const roomId of Object.keys(atlas).filter((id) => crowdOf(atlas[id]) > 0).sort()) {
    const grid = airGridAt(atlas, roomId, crowdOf);
    if (!grid) continue;
    const extra = crowdOf(atlas[roomId]);
    const all = still.get(grid.key) ?? Math.max(0, -grid.left);
    const lack = Math.min(all, extra);
    still.set(grid.key, all - lack);
    out.set(roomId, { lack, takes: (extra - lack) * SERVED_W + lack * STRAIN_W });
  }
  return out;
}

/** The air of a room with this many players in it, and the power of its grid
 *  with what life support takes for them; null each where the atlas has no such
 *  room, and no air until that room has told of itself. */
export function airAndPowerAt(atlas: Atlas, roomId: string, dims: RoomDims, players: number, now: number): { air: AirHere | null; power: GridPower | null } {
  const builtIn = builtInAir(dims);
  const extra = Math.max(0, players - builtIn);
  const crowdOf: CrowdOf = (entry) => {
    if (entry.roomId === roomId) return extra;
    const news = cleanPower(entry.power);
    return news?.air && crowdCounts(news.at, now) ? news.air.extra : 0;
  };
  const crowds = crowded(atlas, crowdOf);
  const grid = cleanPower(atlas[roomId]?.power) ? airGridAt(atlas, roomId, crowdOf) : null;
  const { lack, takes } = crowds.get(roomId) ?? { lack: 0, takes: 0 };
  return {
    air: grid && {
      players, builtIn, oxygen: grid.oxygen, scrubs: grid.scrubs,
      enoughFor: builtIn + extra - lack + Math.max(0, grid.left),
      lack, takes,
    },
    power: gridPowerAt(atlas, roomId, (entry) => {
      const news = cleanPower(entry.power);
      const more = crowds.get(entry.roomId)?.takes ?? 0;
      return news && more > 0 ? { ...news, use: news.use + more } : news;
    }, now),
  };
}
