/**
 * 🔗 The tubes between the station's modules as the atlas knows them, each once, where they are for whoever stands in one of the rooms:
 * for the views of the station from outside (exteriorView.ts, stationOutside.ts).
 */

import * as THREE from 'three';
import { buildConnectorChain, buildVestibule, connectorCentreline, setVestibuleOpacity, tubePose, type ConnectorSegment } from './adapter';
import type { Body } from './hullFitting';
import { readAtlas, tubeAnchor, type AtlasDoor, type AtlasPose } from './stationAtlas';

export interface AtlasTube {
  tube: THREE.Group;
  /** Along its middle, from door to door, at the height of the floor. */
  middle: THREE.Vector3[];
}

/** How high the middle of a tube is, and how thick it is, m. */
const TUBE = { y: 1.7, r: 1.75 } as const;
/** What a tube along that takes of the space, for whoever flies there. */
export const tubeBodies = (middle: readonly THREE.Vector3[]): Body[] =>
  middle.slice(1).map((to, i) => ({ from: { x: middle[i].x, y: TUBE.y, z: middle[i].z }, to: { x: to.x, y: TUBE.y, z: to.z }, r: TUBE.r }));

/** One of them as the atlas has it. */
export interface TubeRun {
  from: string;
  to: string;
  doorId: string;
  door: AtlasDoor;
  /** Where it starts on the first one, in the station's measure: z along it. */
  place: THREE.Matrix4;
  segments?: ConnectorSegment[];
  middle: THREE.Vector3[];
}

/** `own`: those at the current room's doors too, that World draws in the room. */
export function tubeRuns(currentRoomId: string, poses: ReadonlyArray<Pick<AtlasPose, 'roomId' | 'x' | 'z' | 'rotY'>>, own: boolean): TubeRun[] {
  const atlas = readAtlas();
  const at = new Map([{ roomId: currentRoomId, x: 0, z: 0, rotY: 0 }, ...poses].map((pose) => [pose.roomId, pose]));
  const seen = new Set<string>();
  const all: TubeRun[] = [];
  for (const [from, entry] of Object.entries(atlas)) {
    const pose = at.get(from);
    if (!pose) continue; // (not placed)
    for (const [doorId, door] of Object.entries(entry.doors)) {
      const to = door?.targetRoomId;
      if (!door || !to || !at.has(to) || (!own && (from === currentRoomId || to === currentRoomId))) continue;
      const key = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const segments: ConnectorSegment[] | undefined = door.segments && door.segments.length > 0 ? door.segments : undefined;
      // (In its own module's frame, at its door by the atlas, on a module of that size.)
      const start = tubePose(doorId, tubeAnchor(entry, door));
      const place = new THREE.Matrix4().makeRotationY(pose.rotY).setPosition(pose.x, 0, pose.z)
        .multiply(new THREE.Matrix4().makeRotationY(start.outwardYaw).setPosition(start.x, 0, start.z));
      all.push({ from, to, doorId, door, place, ...(segments && { segments }), middle: connectorCentreline(segments, 1.2).points.map(({ x, z }) => new THREE.Vector3(x, 0, z).applyMatrix4(place)) });
    }
  }
  return all;
}

/** …and to look at. */
export function atlasTubes(currentRoomId: string, poses: ReadonlyArray<Pick<AtlasPose, 'roomId' | 'x' | 'z' | 'rotY'>>, own: boolean): AtlasTube[] {
  const atlas = readAtlas();
  const at = new Map([{ roomId: currentRoomId, x: 0, z: 0, rotY: 0 }, ...poses].map((pose) => [pose.roomId, pose]));
  return tubeRuns(currentRoomId, poses, own).map(({ from, doorId, door, segments, middle }) => {
    const anchor = tubeAnchor(atlas[from], door);
    const chain = segments ? buildConnectorChain(doorId, segments, anchor) : buildVestibule(doorId, anchor);
    // (The bend editor is for the current room's chains.)
    (chain.userData as { isConnectorChain?: boolean }).isConnectorChain = false;
    setVestibuleOpacity(chain, 1);
    const tube = new THREE.Group();
    tube.name = `atlasConnector-${from}-${doorId}`;
    tube.add(chain);
    const { x, z, rotY } = at.get(from)!;
    tube.position.set(x, 0, z);
    tube.rotation.y = rotY;
    return { tube, middle };
  });
}
