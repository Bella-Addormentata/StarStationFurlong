// trunkBuild.ts tests: a lump for each unit of ore and ice in a trunk, inside it, and to be seen
// by whoever is at it.

import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CRATE_LIMIT } from './crates';
import { FURNITURE_DEFS, buildItemGroup, disposeItemGroup } from './furniture';
import { oreInfo, oreOf } from './ore';
import { MADE_TOOLS } from './tools';
import { TRAY, showTrunk } from './trunkBuild';

beforeAll(() => {
  const c2d = new Proxy({}, { get: () => () => ({ width: 10 }), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});

function build(): { trunk: THREE.Group; lumps: THREE.InstancedMesh } {
  const trunk = buildItemGroup({ id: 'storage-trunk', kind: 'storage-trunk', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  trunk.position.set(0, 0, 0);
  trunk.updateMatrixWorld(true);
  let lumps: THREE.InstancedMesh | undefined;
  trunk.traverse((part) => { if (part instanceof THREE.InstancedMesh) lumps = part; });
  return { trunk, lumps: lumps! };
}
const spots = (lumps: THREE.InstancedMesh): THREE.Vector3[] => Array.from({ length: lumps.count }, (_, i) => {
  const at = new THREE.Matrix4();
  lumps.getMatrixAt(i, at);
  return new THREE.Vector3().setFromMatrixPosition(at);
});
/** How big a lump is. */
const SIZE = 0.052;

describe('🧰 what is to be seen in a trunk', () => {
  it('is a lump for each unit, in its colour, and none in an empty one', () => {
    const { trunk, lumps } = build();
    expect(lumps.count).toBe(0);
    showTrunk(trunk, oreOf({ iron: 3, ice: 2 }));
    expect(lumps.count).toBe(5);
    const colors = Array.from({ length: 5 }, (_, i) => {
      const color = new THREE.Color();
      lumps.getColorAt(i, color);
      return color.getHex();
    });
    expect(colors.sort()).toEqual([...Array(3).fill(oreInfo('iron').color), ...Array(2).fill(oreInfo('ice').color)].sort());
    showTrunk(trunk);
    expect(lumps.count).toBe(0);
    // (Two who fill it at the same time get more into it than it holds.)
    showTrunk(trunk, oreOf({ iron: 45, ice: 45 }));
    expect(lumps.count).toBe(CRATE_LIMIT);
  });

  it('lies inside, apart from each other, clear of the tools and the lid', () => {
    const { trunk, lumps } = build();
    showTrunk(trunk, oreOf({ iron: 50 }));
    const all = spots(lumps);
    for (const { x, y, z } of all) {
      expect(Math.abs(x) + SIZE).toBeLessThan(TRAY.x);
      expect([y - SIZE >= TRAY.floor - 1e-9, y + SIZE < TRAY.top - 0.1, z - SIZE > TRAY.back, z + SIZE < TRAY.front]).toEqual([true, true, true, true]);
    }
    for (const [i, a] of all.entries()) for (const b of all.slice(0, i)) expect(a.distanceTo(b)).toBeGreaterThan(1.7 * SIZE);
    // The tools are those that lie on the tray at its front, before the wall between them.
    const tools: THREE.Box3[] = [];
    trunk.traverse((part) => {
      const box = part instanceof THREE.Mesh && part !== lumps ? new THREE.Box3().setFromObject(part) : null;
      if (box && box.min.y > 0.3 && box.max.y < TRAY.top && Math.max(-box.min.x, box.max.x) < TRAY.x) tools.push(box);
    });
    expect([tools.length >= 4, Math.min(...tools.map(({ min }) => min.z)) > TRAY.front + 0.008]).toEqual([true, true]);
  });

  it('is seen from the first unit on by whoever stands at it, over its side and the tools', () => {
    const { trunk, lumps } = build();
    const { eye } = FURNITURE_DEFS['storage-trunk'].device!;
    let hidden: THREE.Object3D | undefined;
    trunk.traverse((part) => { if (part.name === 'trunkLid') hidden = part; });
    hidden!.removeFromParent(); // it is open
    // 🔧 (A ray does not see that a tool which is not there is hidden.)
    const away: THREE.Object3D[] = [];
    trunk.traverse((part) => { if (part.userData.madeTool) away.push(part); });
    for (const tool of away) tool.removeFromParent();
    const seen = (units: number): number => {
      showTrunk(trunk, oreOf({ iron: units }));
      const from = new THREE.Vector3(eye.x, eye.y, eye.z);
      return new Set(spots(lumps).flatMap((at) => [0, SIZE * 0.7].map((up) => {
        const ray = new THREE.Raycaster(from, new THREE.Vector3(at.x, at.y + up, at.z).sub(from).normalize());
        const [hit] = ray.intersectObject(trunk, true);
        return hit?.object === lumps ? hit.instanceId : undefined;
      })).filter((i) => i !== undefined)).size;
    };
    expect([seen(1), seen(9)]).toEqual([1, 9]);
    // (Those on top hide some of those below them.)
    for (const units of [18, 27, 36, 45, 50]) expect(seen(units)).toBeGreaterThanOrEqual(17);
    // 🔧 And three tools of players' hide no more than two of the first nine.
    trunk.add(...away);
    trunk.updateMatrixWorld(true);
    expect(seen(9)).toBeGreaterThanOrEqual(7);
  });

  it('🔧 is a tool that a player made only while that is in there, on the tray and under the lid', () => {
    const { trunk } = build();
    const made = (): THREE.Object3D[] => { const all: THREE.Object3D[] = []; trunk.traverse((part) => { if (part.userData.madeTool) all.push(part); }); return all; };
    expect([made().map(({ userData }) => userData.madeTool).sort(), made().filter(({ visible }) => visible)]).toEqual([[...MADE_TOOLS].sort(), []]);
    showTrunk(trunk, oreOf({ iron: 1 }), ['shears']);
    expect(made().filter(({ visible }) => visible).map(({ userData }) => userData.madeTool)).toEqual(['shears']);
    for (const box of made().map((one) => new THREE.Box3().setFromObject(one))) {
      expect([box.min.y > 0.36, box.max.y < TRAY.top - 0.05, Math.max(-box.min.x, box.max.x) < TRAY.x, box.min.z > TRAY.front, box.max.z < 0.25]).toEqual([true, true, true, true, true]);
    }
    showTrunk(trunk);
    expect(made().some(({ visible }) => visible)).toBe(false);
  });

  it('lets go of what it drew with', () => {
    const { trunk, lumps } = build();
    const gone = vi.spyOn(lumps, 'dispose');
    disposeItemGroup(trunk);
    expect(gone).toHaveBeenCalled();
  });
});
