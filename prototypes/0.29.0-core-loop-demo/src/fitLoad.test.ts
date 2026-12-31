/** 🧰 What somebody carries as they build a module by hand (fitLoad.ts), and that the others see it with them (holding.ts). */
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.stubGlobal('window', { location: { search: '' } });
const { buildLoad, partCarried } = await import('./fitLoad');
const { FITTERS } = await import('./fitKinds');
const { Holding } = await import('./holding');

const kinds = Object.values(FITTERS).flat();
const at = { job: 'module-a', no: 3 };

it('has each part, one on the other, before the chest and never in it', () => {
  for (const kind of kinds) {
    const box = new THREE.Box3().setFromObject(partCarried(kind).mesh);
    const size = box.getSize(new THREE.Vector3());
    expect([kind, size.x > 0.8 && size.x < 1.9, Math.abs(box.min.y + box.max.y) < 0.05]).toEqual([kind, true, true]);
  }
  const load = buildLoad({ kinds: ['squaretube', 'panel', 'insulation', 'roundtube'] })!;
  const [pile] = load.group.children;
  load.group.updateMatrixWorld(true);
  expect(load.group.children).toHaveLength(1);
  const boxes = pile.children.map((part) => new THREE.Box3().setFromObject(part));
  for (const [i, box] of boxes.entries()) if (i > 0) expect(box.min.y).toBeGreaterThan(boxes[i - 1].max.y - 0.02);
  expect(Math.min(...boxes.map(({ min }) => min.z))).toBeGreaterThan(0.15);
  expect(load.arms.every((arm) => arm !== null)).toBe(true);
  load.dispose();
});

it('🪢 has a hose coiled up before the chest', () => {
  const { group } = buildLoad({ kinds: [], hose: {} })!;
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group.children[0]);
  expect([box.min.z > 0.15, box.max.x - box.min.x > 0.5]).toEqual([true, true]);
});

it('🔥 has the welder in a paw while it fits one with that, and nothing where there is nothing', () => {
  const welds = { at: { ...at, welds: true as const } };
  expect(buildLoad({ kinds: [] })).toBeNull();
  expect(buildLoad({ kinds: ['panel'], ...welds })!.group.children).toHaveLength(2);
  expect(buildLoad({ kinds: ['panel'], at })!.group.children).toHaveLength(1);
  // The last part is in its place, and only the tool is left.
  expect(buildLoad({ kinds: [], ...welds })!.group.children[0].children).toHaveLength(0);
});

it('👥 the others see it, too, and only as long as it is there', () => {
  const hold = vi.fn();
  const holding = new Holding({ hold });
  holding.show(null, null, null, false, { kinds: ['panel', 'panel'] });
  expect(hold.mock.lastCall![0].group.children[0].children).toHaveLength(2);
  holding.show(null, null, null, false, null);
  expect(hold.mock.lastCall).toEqual([null]);
});
