/**
 * 🧶 A knit on something in a room: on a rug and in the KNITTING MACHINE (knitBuild.ts), and on a fox (clothesBuild.ts).
 *
 * Pinned by knitCloth.test.ts.
 */

import * as THREE from 'three';
import { lookOf, unpackStitches, type Seen } from './knit';
import { glows, lightPixels, looksOf, paintFabric } from './knitPaint';

/** A texture of a canvas of its own. */
function picture(): { canvas: HTMLCanvasElement; map: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { canvas, map };
}

export interface KnitCloth {
  /** Have it look like that knit; whether there was anything new to paint. */
  show(knit: Seen): boolean;
  /** How far up the picture its top edge is, 0 to 1. */
  upTo(part: number): void;
  dispose(): void;
}

/** Make a material one with a knit on it, that has `own` light of its own: it often hangs or lies in the shade. 🌟 Yarn that
 *  glows has more. 👩‍🚀 `coated`: one hardly sees its stitches, as on a space suit. */
export function knitCloth(of: THREE.MeshStandardMaterial | THREE.MeshToonMaterial, own: number, coated = false): KnitCloth {
  const { canvas, map } = picture();
  /** What it gives off, where that is not all alike. */
  let light: ReturnType<typeof picture> | null = null;
  of.map = map;
  of.emissive.setHex(0xffffff);
  of.emissiveMap = map;
  of.emissiveIntensity = own;
  let shown = '';
  /** (The canvas may be of another size than before, and then the old picture can't be kept.) */
  const anew = (texture: THREE.Texture): void => {
    texture.dispose();
    texture.needsUpdate = true;
  };
  return {
    show(knit) {
      const [next, all] = [lookOf(knit), unpackStitches(knit.stitches)];
      const looks = looksOf(knit).map((look) => (coated ? { ...look, fluffy: true as const } : look));
      if (next === shown || !all) return false;
      shown = next;
      paintFabric(canvas, all, looks);
      anew(map);
      if (glows(all, looks)) {
        light ??= picture();
        light.map.repeat.copy(map.repeat);
        // (As a picture has it: a fifth of the light is more than a fifth of the number.)
        paintFabric(light.canvas, all, looks, lightPixels(all, looks, own ** (1 / 2.2)));
        anew(light.map);
        [of.emissiveMap, of.emissiveIntensity] = [light.map, 1];
      } else [of.emissiveMap, of.emissiveIntensity] = [map, own];
      return true;
    },
    upTo(part) {
      map.repeat.set(1, part);
      light?.map.repeat.set(1, part);
    },
    dispose() {
      map.dispose();
      light?.map.dispose();
    },
  };
}
