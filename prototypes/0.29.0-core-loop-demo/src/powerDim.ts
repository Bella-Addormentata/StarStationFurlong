/**
 * ⚡ Lights that go down, and machines that go dark, while the station is short
 * of power (powerState.ts), and come back as they were.
 *
 * Whoever drives a light or a screen (a slot machine's lamps, the morph's fade,
 * the room's theme) goes on setting it as if nothing had happened. After them,
 * each frame, this turns down what they set, and remembers it: a value that is
 * not the one it left there itself is somebody's new one.
 *
 * Pinned by powerDim.test.ts.
 */

import * as THREE from 'three';

/** What is left of the room's own light, of a lamp, and of a machine's screens
 *  and lamps. */
export const ROOM_LEFT = 0.3;
export const LAMP_LEFT = 0.25;
export const MACHINE_LEFT = 0.04;

/** How long the lights take to go down, or to come back, in seconds. */
export const FADE_S = 1.2;

export class Dimmer {
  private held = new WeakMap<object, Map<string, { full: number; shown: number }>>();

  /** Turn the number `key` of `on` down to `left` of what it is set to; 1 puts
   *  it back. */
  private turn(on: object, key: string, left: number): void {
    const values = on as Record<string, number>;
    let held = this.held.get(on);
    const was = held?.get(key);
    const full = was && values[key] === was.shown ? was.full : values[key];
    values[key] = full * left;
    if (left === 1) {
      held?.delete(key);
      return;
    }
    if (!held) this.held.set(on, (held = new Map()));
    held.set(key, { full, shown: values[key] });
  }

  light(light: THREE.Light, left: number): void {
    this.turn(light, 'intensity', left);
  }

  /** Everything in `group` that shines: its lamps, what glows, and pictures
   *  drawn in their own light. */
  thing(group: THREE.Object3D, left: number): void {
    group.traverse((part) => {
      if (part instanceof THREE.Light) this.light(part, left);
      else if (part instanceof THREE.Mesh) {
        for (const material of [part.material].flat() as THREE.Material[]) {
          if (material instanceof THREE.MeshBasicMaterial) for (const key of ['r', 'g', 'b']) this.turn(material.color, key, left);
          else if (material instanceof THREE.MeshStandardMaterial) this.turn(material, 'emissiveIntensity', left);
        }
      }
    });
  }
}
