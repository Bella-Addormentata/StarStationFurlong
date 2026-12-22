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

/** Fainter than this is glass or light, or the air around a bouquet in its
 *  picture: a click on it is meant for what is behind. A device's own glass
 *  (the clone vat's tube, the map table's hologram) is part of the device. */
const SEE_THROUGH = 0.4;

/** How solid a piece is drawn where the ray met it, from 0 (not at all) to 1. */
function solidity(hit: THREE.Intersection): number {
  const materials = (hit.object as THREE.Mesh).material;
  const material = (Array.isArray(materials)
    ? materials[hit.face?.materialIndex ?? 0]
    : materials) as THREE.MeshStandardMaterial;
  if (!material.transparent && !(material.alphaTest > 0)) return 1; // its picture's alpha is not drawn
  return (material.transparent ? material.opacity : 1) * pictureAlpha(material.map, hit.uv);
}

/** How solid a picture is at `uv`, where it is drawn on a canvas, as a photo
 *  cut out of its background or a neon sign is. Any other picture is solid. */
function pictureAlpha(picture: THREE.Texture | null, uv: THREE.Vector2 | undefined): number {
  const canvas = picture?.image as Partial<HTMLCanvasElement> | null | undefined;
  const g = canvas?.getContext?.('2d');
  if (!picture || !uv || !g) return 1;
  const { width, height } = g.canvas;
  const at = picture.transformUv(uv.clone()); // y down, as the canvas has it
  const x = Math.min(width - 1, Math.floor(at.x * width));
  const y = Math.min(height - 1, Math.floor(at.y * height));
  return g.getImageData(x, y, 1, 1).data[3] / 255;
}

/** The nearest piece the ray meets, or null. `pieces`: each item's group. */
export function pickPiece(ray: THREE.Raycaster, pieces: ReadonlyMap<string, THREE.Object3D>): PieceHit | null {
  let nearest: PieceHit | null = null;
  for (const [itemId, group] of pieces) {
    const meshes: THREE.Object3D[] = [];
    group.traverseVisible((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o);
    });
    const hit = ray.intersectObjects(meshes, false)
      .find((h) => h.object.userData.isDevice || solidity(h) >= SEE_THROUGH);
    if (!hit || (nearest && hit.distance >= nearest.distance)) continue;
    nearest = { itemId, object: hit.object, point: hit.point, distance: hit.distance };
  }
  return nearest;
}
