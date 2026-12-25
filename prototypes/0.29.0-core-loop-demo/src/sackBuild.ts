/**
 * 🎁 A sack that stands on the floor with something in it for somebody (sacksHere.ts): a red
 * one, with lumps of what is in it at its top, like a backpack's, and a band right around it
 * that says who it is for, on whichever side one looks at it.
 *
 * World shows what is in it, and for whom, with showSack. Pinned by sackBuild.test.ts.
 */

import * as THREE from 'three';
import { packLook } from './backpack';
import { lumpsAtTop, showLumps } from './backpackBuild';
import type { PackLook } from './backpack';
import { paintPlate } from './crateBuild';
import type { Crate } from './crates';
import type { BuildCtx } from './furniture';
import { sackBand } from './sacks';

/** Half its width, m, from the floor up, with a lid a little below its top. */
const SHAPE = [[0, 0], [0.2, 0], [0.25, 0.03], [0.27, 0.1], [0.27, 0.32], [0.25, 0.41], [0.215, 0.46], [0, 0.44]] as const;
const TOP_Y = 0.46;
/** The band around it: how wide it is, how high its middle, and how often the words are on it. */
const BAND = { tall: 0.17, y: 0.21, times: 4, w: 320, h: 128 } as const;
const LOOK = { ground: '#f6ecd2', ink: '#3a2413', small: '#a0522d' } as const;
/** Who wants to click it need not aim that well. */
const AROUND = { half: 0.36, tall: 0.66 } as const;

interface SackLook {
  fill(look: PackLook): void;
  say(words: readonly [string, string]): void;
}

export function buildSack({ m, place, attach }: BuildCtx): void {
  place(new THREE.LatheGeometry(SHAPE.map(([r, y]) => new THREE.Vector2(r, y)), 32), m(0xb8433a, 0.9), 0, 0, 0);
  place(new THREE.TorusGeometry(0.215, 0.028, 8, 32).rotateX(Math.PI / 2), m(0xf0dcb0, 0.8), 0, TOP_Y, 0);

  const lumps = lumpsAtTop(m(0xffffff, 0.75, 0.15), 1.9);
  lumps.position.y = TOP_Y;
  lumps.userData.disposeInstances = () => lumps.dispose();
  attach(lumps);

  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [BAND.w, BAND.h];
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.repeat.x = BAND.times;
  const band = place(new THREE.CylinderGeometry(0.277, 0.277, BAND.tall, 48, 1, true), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0 }), 0, BAND.y, 0);
  place(new THREE.CylinderGeometry(AROUND.half, AROUND.half, AROUND.tall, 8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, AROUND.tall / 2, 0);

  let shown = '';
  const look: SackLook = {
    fill: (of) => showLumps(lumps, of),
    say(words) {
      if (words.join('\n') === shown) return;
      shown = words.join('\n');
      paintPlate(canvas.getContext('2d')!, BAND, words, LOOK);
      map.needsUpdate = true;
    },
  };
  band.userData.sackLook = look;
}

/** Show what is in a sack, and who it is for; an empty one with nothing written on it, if
 *  nobody knows. */
export function showSack(item: THREE.Object3D, sack: Pick<Crate, 'label' | 'ore'> | undefined): void {
  item.traverse((part) => {
    const look = part.userData.sackLook as SackLook | undefined;
    look?.fill((sack && packLook(sack.ore)) ?? []);
    look?.say(sack ? sackBand(sack.label) : ['', '']);
  });
}
