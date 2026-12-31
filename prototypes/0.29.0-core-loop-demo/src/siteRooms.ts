/**
 * 📡 The rooms of the station that build a module, for whoever is outside in a space suit (fitOutside.ts): the one that they went out from, and
 * others not far from there, each over a line of its own to it (gateLink.ts), as whoever builds a module is seldom in the airlock. So they see it
 * grow, and what they fit is written down there (handFitHere.ts). 🪢 And so are the hoses that they fit between two of them (hoseOutside.ts).
 *
 * Pinned by siteRooms.test.ts.
 */

import type * as Y from 'yjs';
import { moduleHalves } from './doorMatch';
import { doorPlaceIn } from './doorLayoutDoc';
import { physicalDoorPoseOrNull } from './doorLayout';
import { roomHalfExtents } from './floorPlanDoc';
import { MAX_GATE_ROOMS, type GateLink, type GateRoom } from './gateLink';
import { settleFits, type BuildSite } from './handFitHere';
import { settleHoses } from './hosesHere';
import { buildDoc } from './moduleBuildDoc';
import { atlasLayout, ownValue, readAtlas, type AtlasPose } from './stationAtlas';
import type { SiteDoor } from './siteOutside';

/** So far from the hatch somebody gets on a rope, and a module further on, m. */
const NEAR = 50;

/** One of them that can be read just now. */
export interface RoomOutside {
  room: string;
  name: string;
  doc: Y.Doc;
  /** Where it is, for whoever is out there. */
  at: { x: number; z: number; rotY: number };
  door(id: string): SiteDoor | null;
  /** How a change gets to it (handFitHere.ts), for another room than this. */
  tell?: BuildSite['tell'];
}

export interface SiteLine { link: GateLink; /** A pass for a room, if this game has one. */ pass(roomId: string): string | undefined }
let line: SiteLine | null = null;
/** main.ts makes that line: it knows how to call a room. */
export function installSiteLine(made: SiteLine | null): void {
  line = made;
}

const isBuilding = (roomId: string): boolean => ownValue(readAtlas(), roomId)?.builds?.some(({ kind }) => kind === 'new') === true;

/** The others to look at, those first that are known to build something, and then the nearest. */
export function roomsToCall(poses: readonly AtlasPose[], hatch: { x: number; z: number }, builds: (roomId: string) => boolean, pass: (pose: AtlasPose) => string | undefined): GateRoom[] {
  const far = ({ x, z }: AtlasPose): number => Math.hypot(x - hatch.x, z - hatch.z);
  return poses.filter((pose) => far(pose) < NEAR)
    .sort((a, b) => Number(builds(b.roomId)) - Number(builds(a.roomId)) || a.hops - b.hops || far(a) - far(b))
    .flatMap((pose) => { const address = pass(pose); return address ? [{ roomId: pose.roomId, address }] : []; })
    .slice(0, MAX_GATE_ROOMS);
}

export interface SiteRooms {
  /** Those that can be read. */
  now(): RoomOutside[];
  /** These are wanted before all others, wherever they are. */
  call(rooms: readonly string[]): void;
  /** Hang up. (What is still on its way to one of them gets there.) */
  close(): void;
}

export function siteRooms(roomId: string, hatch: { x: number; z: number }): SiteRooms {
  const poses = atlasLayout(roomId);
  const settled = new WeakSet<Y.Doc>();
  const link = line?.link;
  link?.wake();
  const passFor = (pose: AtlasPose): string | undefined => line?.pass(pose.roomId) ?? pose.seed;
  let first: readonly string[] = [];
  link?.want(roomsToCall(poses, hatch, isBuilding, passFor));
  return {
    now() {
      const own = buildDoc();
      const here: RoomOutside[] = own ? [{
        room: roomId, name: ownValue(readAtlas(), roomId)?.name ?? '', doc: own, at: { x: 0, z: 0, rotY: 0 },
        door: (id) => {
          const pose = physicalDoorPoseOrNull(id);
          return pose && { wall: pose.wall, lateral: pose.tangent === 'x' ? pose.x : pose.z, half: roomHalfExtents() };
        },
      }] : [];
      return [...here, ...poses.flatMap((pose): RoomOutside[] => {
        const doc = link?.doc(pose.roomId);
        if (!link || !doc) return [];
        // (What the player ever fitted there, and that room wasn't told.)
        if (!settled.has(doc)) {
          settled.add(doc);
          void link.write(pose.roomId, (its) => { settleFits(pose.roomId, its); settleHoses(pose.roomId, its); return true; });
        }
        return [{
          room: pose.roomId, name: pose.name, doc, at: pose,
          door: (id) => { const place = doorPlaceIn(doc, id); return place && { ...place, half: moduleHalves(pose.dims) }; },
          tell: (change) => void link.write(pose.roomId, (its) => { change(its); return true; }),
        }];
      })];
    },
    call(rooms) {
      if (!link || rooms.every((room) => first.includes(room))) return;
      first = [...rooms, ...first.filter((room) => !rooms.includes(room))];
      const [own, others] = [true, false].map((is) => poses.filter((pose) => first.includes(pose.roomId) === is));
      own.sort((a, b) => first.indexOf(a.roomId) - first.indexOf(b.roomId));
      const calls = own.flatMap((pose) => { const address = passFor(pose); return address ? [{ roomId: pose.roomId, address }] : []; });
      link.want([...calls, ...roomsToCall(others, hatch, isBuilding, passFor)].slice(0, MAX_GATE_ROOMS));
    },
    close: () => link?.want([]),
  };
}
