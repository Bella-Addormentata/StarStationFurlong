/**
 * 🖱️ Where a player at a device points in the room: the ray from the camera through the pointer.
 */

import * as THREE from 'three';
import { deviceFocus } from './deviceFocus';

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();

/** (The same ray each time.) Null while there is no camera. */
export function focusRay({ clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>): THREE.Raycaster | null {
  const camera = deviceFocus.getCamera() ?? window.gameRenderer?.camera;
  if (!camera) return null;
  ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray;
}
