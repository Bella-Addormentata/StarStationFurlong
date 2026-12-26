/**
 * 🤝 The mat that two players swap something on (swaps.ts): a half for each of them, with their
 * name at the end where they stand and lumps of what lies there. The half of whoever says OK
 * turns green.
 *
 * World shows what is on it with showMat. Local frame (rot 0): `a` has the half at −z, where the
 * front of every machine is. Pinned by swapMatBuild.test.ts.
 */

import * as THREE from 'three';
import { packLook } from './backpack';
import type { PackLook } from './backpack';
import { lumpsAtTop, showLumps } from './backpackBuild';
import type { BuildCtx } from './furniture';
import { MAT } from './swaps';
import type { Side } from './swaps';
import type { onMat } from './swapsHere';

/** How thick it is, m: over any rug that is under it. */
const THICK = 0.03;
/** What is painted on it, px, and how far that is from its edge. */
const PX = { w: 320, h: 544 } as const;
const EDGE = 16;
const COLORS = {
  a: { field: '#1f5a6b', line: '#8fd6e8' }, b: { field: '#6a3d5c', line: '#eba9d0' }, ok: { field: '#1f7a4a', line: '#7dffb8' }, ground: '#141b2b', gold: '#e8b84a',
} as const;
/** The lumps: how far from the middle of the mat, m, and how much bigger than on a backpack.
 *  (So near to it that a few of them don't hide the name at that end from the other player.) */
const HEAP = { z: 0.3, big: 1.25, high: 0.07 } as const;
const SIDES = ['a', 'b'] as const;
/** From the middle of the mat, px: beside the lumps. */
const ARROW = [[94, 40], [94, -4], [76, -4], [106, -44], [136, -4], [118, -4], [118, 40]] as const;

interface MatLook {
  fill(side: Side, look: PackLook): void;
  say(names: Readonly<Record<Side, string>>, ok: Readonly<Record<Side, boolean>>): void;
}

export function buildSwapMat({ m, place, attach }: BuildCtx): void {
  place(new THREE.BoxGeometry(MAT.w, THICK, MAT.d), m(0x141b2b, 0.95), 0, THICK / 2, 0);

  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [PX.w, PX.h];
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const top = place(new THREE.PlaneGeometry(MAT.w, MAT.d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0 }), 0, THICK + 0.002, 0);

  const heaps = Object.fromEntries(SIDES.map((side) => {
    const lumps = lumpsAtTop(m(0xffffff, 0.75, 0.15), 2);
    lumps.position.set(0, THICK + HEAP.high, side === 'a' ? -HEAP.z : HEAP.z);
    lumps.rotation.y = side === 'a' ? Math.PI : 0;
    lumps.scale.setScalar(HEAP.big);
    lumps.userData.disposeInstances = () => lumps.dispose();
    attach(lumps);
    return [side, lumps];
  })) as Record<Side, THREE.InstancedMesh>;

  let shown = '';
  const look: MatLook = {
    fill: (side, of) => showLumps(heaps[side], of),
    say(names, ok) {
      const now = JSON.stringify([names, ok]);
      if (now === shown) return;
      shown = now;
      paint(canvas.getContext('2d')!, names, ok);
      map.needsUpdate = true;
    },
  };
  top.userData.matLook = look;
}

/** Each half is the right way up for whoever stands at the end of it. */
function paint(c2d: CanvasRenderingContext2D, names: Readonly<Record<Side, string>>, ok: Readonly<Record<Side, boolean>>): void {
  const [half, deep] = [PX.w / 2, PX.h / 2];
  c2d.fillStyle = COLORS.ground;
  c2d.fillRect(0, 0, PX.w, PX.h);
  c2d.textAlign = 'center';
  c2d.textBaseline = 'middle';
  const each = (draw: (side: Side) => void): void => {
    for (const side of SIDES) {
      c2d.save();
      c2d.translate(half, deep);
      if (side === 'a') c2d.rotate(Math.PI);
      draw(side);
      c2d.restore();
    }
  };
  each((side) => {
    const { field, line } = ok[side] ? COLORS.ok : COLORS[side];
    const box = [EDGE - half, EDGE / 2, PX.w - 2 * EDGE, deep - 1.5 * EDGE] as const;
    c2d.fillStyle = field;
    c2d.fillRect(...box);
    c2d.strokeStyle = line;
    c2d.lineWidth = 5;
    c2d.strokeRect(...box);
    const write = (text: string, y: number, most: number, color: string): void => {
      let size = most;
      do c2d.font = `bold ${size}px monospace`; while (c2d.measureText(text).width > PX.w - 4 * EDGE && --size > 12);
      c2d.fillStyle = color;
      c2d.fillText(text, 0, y, PX.w - 4 * EDGE);
    };
    write(names[side], deep - (ok[side] ? 76 : 48), 42, '#fff6df');
    if (ok[side]) write('SAYS OK', deep - 38, 26, line);
  });
  // An arrow over to the other side, at the right hand of whoever stands here.
  each(() => {
    c2d.fillStyle = COLORS.gold;
    c2d.beginPath();
    for (const [x, y] of ARROW) c2d.lineTo(x, y);
    c2d.closePath();
    c2d.fill();
  });
}

/** Show what lies on a mat, whose sides those are and who says OK; an empty one with nothing
 *  written on it, if nobody knows. */
export function showMat(item: THREE.Object3D, on: ReturnType<typeof onMat>): void {
  item.traverse((part) => {
    const look = part.userData.matLook as MatLook | undefined;
    if (!look) return;
    for (const side of SIDES) look.fill(side, (on && packLook(on.ore[side])) ?? []);
    look.say({ a: on?.of.a.name.toUpperCase() ?? '', b: on?.of.b.name.toUpperCase() ?? '' }, on?.ok ?? { a: false, b: false });
  });
}
