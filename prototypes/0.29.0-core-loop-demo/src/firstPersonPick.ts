/**
 * 👁️ What a first-person click is on (#328).
 *
 * The room view looks down on the furniture, so a click there can be read off
 * the floor: the tile under the pointer is the chair's own. First person looks
 * along the floor. The tile under a chair's cushion is a metre behind the
 * chair, and the door on the far wall is right behind the cashier. So there a
 * click is on the nearest piece of furniture under the pointer, wherever on it
 * the pointer is.
 */

import * as THREE from 'three';

/** Where a click met a piece of furniture. */
export interface PieceHit {
  /** The furniture item's id. */
  itemId: string;
  object: THREE.Object3D;
  point: THREE.Vector3;
  distance: number;
}

/** Fainter than this is glass or light: a click on it is meant for what is
 *  behind. A device's own glass (the clone vat's tube, the map table's
 *  hologram) is part of the device. */
const SEE_THROUGH = 0.4;

function clickable(mesh: THREE.Mesh): boolean {
  if (mesh.userData.isDevice) return true;
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return !material.transparent || material.opacity >= SEE_THROUGH;
}

/** The nearest piece the ray meets, or null. `pieces`: each item's group. */
export function pickPiece(ray: THREE.Raycaster, pieces: ReadonlyMap<string, THREE.Object3D>): PieceHit | null {
  let nearest: PieceHit | null = null;
  for (const [itemId, group] of pieces) {
    const meshes: THREE.Object3D[] = [];
    group.traverseVisible((o) => {
      if ((o as THREE.Mesh).isMesh && clickable(o as THREE.Mesh)) meshes.push(o);
    });
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit || (nearest && hit.distance >= nearest.distance)) continue;
    nearest = { itemId, object: hit.object, point: hit.point, distance: hit.distance };
  }
  return nearest;
}
