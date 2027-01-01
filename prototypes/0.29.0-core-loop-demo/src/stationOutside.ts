/**
 * 🛰️ The whole station from outside, for whoever is out there in a space suit (walkView.ts): this module and all others that the atlas knows
 * of, the tubes between them with the hoses along them, and how far everything reaches that one can bump into.
 */

import * as THREE from 'three';
import { atlasTubes, tubeBodies } from './atlasTubes';
import { DoorHosesLook, doorHoses } from './doorHoseLook';
import { moduleHalves } from './doorMatch';
import { hatchesOutside } from './hatchOutside';
import { exteriorItemBoxes } from './hull';
import { bodiesOf, fittingsOf, hullBody, type Body } from './hullFitting';
import { computeOctagonProfile } from './hullSection';
import { atlasHulls, disposeAll, ownHull, ownModule } from './platedHull';
import { atlasLayout } from './stationAtlas';

export interface StationOutside {
  group: THREE.Group;
  /** (A module that is whole while somebody is out there comes to them.) */
  bodies: Body[];
  /** Every frame: 🔗 a dock's coupler that was on its way as they came out goes on. */
  tick(): void;
  dispose(): void;
}

export function stationOutside(roomId: string): StationOutside {
  const own = ownModule();
  const ship = ownHull();
  const hatches = hatchesOutside();
  const group = new THREE.Group().add(ship.group, ...hatches);
  const profile = computeOctagonProfile(own);
  const bodies: Body[] = [hullBody(profile), ...[...(own.outside ?? []), ...(own.inHand ?? [])].flatMap((f) => bodiesOf(profile, f))];
  for (const { box: { x0, x1, z0, z1 } } of exteriorItemBoxes()) {
    const r = Math.max(0.4, Math.min(x1 - x0, z1 - z0) / 2);
    bodies.push(x1 - x0 > z1 - z0
      ? { from: { x: x0 + r, y: 1.6, z: (z0 + z1) / 2 }, to: { x: x1 - r, y: 1.6, z: (z0 + z1) / 2 }, r }
      : { from: { x: (x0 + x1) / 2, y: 1.6, z: z0 + r }, to: { x: (x0 + x1) / 2, y: 1.6, z: z1 - r }, r });
  }
  const poses = atlasLayout(roomId);
  const hullOf = atlasHulls();
  const others = poses.map((pose) => {
    const shell = hullOf(pose);
    const place = new THREE.Group().add(shell.group);
    place.position.set(pose.x, 0, pose.z);
    place.rotation.y = pose.rotY;
    group.add(place);
    const theirs = computeOctagonProfile(moduleHalves(pose.dims));
    bodies.push(hullBody(theirs, pose), ...fittingsOf(pose).flatMap((f) => bodiesOf(theirs, f, pose)));
    return shell;
  });
  const tubes = atlasTubes(roomId, poses, true);
  for (const { tube, middle } of tubes) {
    group.add(tube);
    bodies.push(...tubeBodies(middle));
  }
  const hoses = new DoorHosesLook(doorHoses(roomId, poses));
  group.add(hoses.group);
  return {
    group, bodies,
    tick: () => hoses.tick(),
    dispose() {
      hoses.dispose();
      ship.dispose();
      for (const shell of others) shell.dispose();
      for (const part of [...hatches, ...tubes.map(({ tube }) => tube)]) disposeAll(part);
      group.removeFromParent();
    },
  };
}
