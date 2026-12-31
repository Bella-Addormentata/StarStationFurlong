/**
 * 🔗 The tubes between the station's modules as the atlas knows them, each once, where they are for whoever stands in one of the rooms:
 * for the views of the station from outside (exteriorView.ts, stationOutside.ts).
 */

import * as THREE from 'three';
import { buildConnectorChain, buildVestibule, connectorCentreline, setVestibuleOpacity, type ConnectorSegment } from './adapter';
import { readAtlas, tubeAnchor, type AtlasPose } from './stationAtlas';

export interface AtlasTube {
  tube: THREE.Group;
  /** Along its middle, from door to door, at the height of the floor. */
  middle: THREE.Vector3[];
}

/** `own`: those at the current room's doors too, that World draws in the room. */
export function atlasTubes(currentRoomId: string, poses: ReadonlyArray<Pick<AtlasPose, 'roomId' | 'x' | 'z' | 'rotY'>>, own: boolean): AtlasTube[] {
  const atlas = readAtlas();
  const at = new Map([{ roomId: currentRoomId, x: 0, z: 0, rotY: 0 }, ...poses].map((pose) => [pose.roomId, pose]));
  const drawn = new Set<string>();
  const all: AtlasTube[] = [];
  for (const [from, entry] of Object.entries(atlas)) {
    const pose = at.get(from);
    if (!pose) continue; // (not placed)
    for (const [doorId, door] of Object.entries(entry.doors)) {
      const to = door?.targetRoomId;
      if (!door || !to || !at.has(to) || (!own && (from === currentRoomId || to === currentRoomId))) continue;
      const key = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      const segments: ConnectorSegment[] | undefined = door.segments && door.segments.length > 0 ? door.segments : undefined;
      // The chain is built in its own module's frame, at its door by the atlas, on a module of that size.
      const chain = segments ? buildConnectorChain(doorId, segments, tubeAnchor(entry, door)) : buildVestibule(doorId, tubeAnchor(entry, door));
      // (The bend editor is for the current room's chains.)
      (chain.userData as { isConnectorChain?: boolean }).isConnectorChain = false;
      setVestibuleOpacity(chain, 1);
      const tube = new THREE.Group();
      tube.name = `atlasConnector-${from}-${doorId}`;
      tube.add(chain);
      tube.position.set(pose.x, 0, pose.z);
      tube.rotation.y = pose.rotY;
      chain.updateMatrix();
      tube.updateMatrix();
      const place = tube.matrix.clone().multiply(chain.matrix);
      all.push({ tube, middle: connectorCentreline(segments, 1.2).points.map(({ x, z }) => new THREE.Vector3(x, 0, z).applyMatrix4(place)) });
    }
  }
  return all;
}
