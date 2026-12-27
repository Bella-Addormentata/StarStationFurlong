/**
 * 🧬 The place where the robots build a clone vat: it looks more like one with each step, keeps
 * to its floor, and the panel beside it calls the work off at the second press.
 */
import * as THREE from 'three';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { BuildDesk } from './crtBuildApp';
import type { PropAnimHandle } from './devices';
import { bindFloorPlan } from './floorPlanDoc';
import type { BuildCtx } from './furniture';
import { bindFurnitureDoc } from './furnitureDoc';
import { jobIdOf, noMaterials, progressAt, reachOf, billOf, type ModuleBuild, type VatBuild } from './moduleBuild';
import { bindModuleBuildDoc, vatBuild } from './moduleBuildDoc';
import { VAT_STEPS } from './moduleSize';
import { bindRobotDoc } from './robotDoc';
import { VAT_FOOTPRINT_HALF, VAT_GLASS_BASE_Y, VAT_GLASS_H } from './vatGauge';
import { startVat } from './vatJob';
import { buildVatSite, showVatSite } from './vatSiteBuild';
import { createVatSiteUI } from './vatSiteUI';

const HOURS = VAT_STEPS.map(({ hours }) => hours);
const record: VatBuild = { kind: 'vat', roomId: 'hub', name: 'a clone vat', dims: { cols: 2, rows: 2 }, steps: [...VAT_STEPS], startedAt: 1, site: 'site' };
/** The work on it so many of its four steps in. */
const at = (done: number, over: Partial<ModuleBuild<VatBuild>> = {}): ModuleBuild<VatBuild> => {
  const step = Math.floor(done);
  const hours = HOURS.slice(0, step).reduce((a, b) => a + b, 0) + (HOURS[step] ?? 0) * (done - step);
  return {
    record, state: 'working', crew: ['dock'], progress: progressAt(VAT_STEPS, hours), have: billOf(VAT_STEPS), reach: reachOf(VAT_STEPS, billOf(VAT_STEPS)),
    hours, since: { at: 0, hours }, ...over,
  };
};

let group: THREE.Group;
let anim: PropAnimHandle;
function build(itemId = 'site'): void {
  group = new THREE.Group();
  const add = <T extends THREE.Object3D>(thing: T): T => { group.add(thing); return thing; };
  buildVatSite({
    itemId,
    m: (color: number) => new THREE.MeshStandardMaterial({ color }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const mesh = add(new THREE.Mesh(geometry, material));
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      return mesh;
    },
    attach: add,
  } as unknown as BuildCtx);
  group.traverse((o) => { if (o.userData.propAnim) anim = o.userData.propAnim as PropAnimHandle; });
}
/** …and it as it is seen a while after. */
function see(b: ModuleBuild<VatBuild> | null): THREE.Mesh[] {
  showVatSite(b);
  for (let i = 0; i < 300; i++) anim.update(1 / 30);
  group.updateMatrixWorld(true);
  const parts: THREE.Mesh[] = [];
  group.traverse((o) => { if (o instanceof THREE.Mesh && o.getWorldScale(new THREE.Vector3()).x > 0.01) parts.push(o); });
  return parts;
}
const boxOf = (parts: THREE.Mesh[]): THREE.Box3 => parts.reduce((box, part) => box.expandByObject(part, true), new THREE.Box3());

beforeEach(() => {
  showVatSite(null);
  build();
});
afterAll(() => vi.unstubAllGlobals());

describe('the vat that goes up', () => {
  it('has only its corners marked on the floor at first, more in place with each step, and no piece past its floor', () => {
    const seen = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map((done) => {
      const parts = see(at(done, { state: 'materials' }));
      const { min, max } = boxOf(parts);
      for (const side of [-min.x, max.x, -min.z, max.z]) expect(side, `${done}`).toBeLessThanOrEqual(VAT_FOOTPRINT_HALF);
      expect(min.y, `${done}`).toBeGreaterThan(-1e-6);
      return { parts: parts.length, high: max.y };
    });
    expect(seen[0]).toEqual({ parts: 8, high: expect.closeTo(0.032) });
    for (let i = 1; i < seen.length; i++) expect(seen[i].parts, `${i}`).toBeGreaterThanOrEqual(seen[i - 1].parts);
    expect([seen[2].parts, seen[4].parts, seen[6].parts, seen[8].parts]).toEqual([18, 30, 34, 41]);
    // As high as the tank with its cap in the end.
    expect(seen[8].high).toBeGreaterThan(VAT_GLASS_BASE_Y + VAT_GLASS_H + 0.2);
  });

  it('brings the tank down ring by ring, each on the one before', () => {
    const rings = (): number[] => {
      const ys: number[] = [];
      group.traverse((o) => { if (o instanceof THREE.Group && o.children.length === 2 && o.scale.x > 0.01 && o.position.y < 3) ys.push(o.position.y); });
      return ys.sort((a, b) => a - b);
    };
    see(at(1.5));
    const half = rings();
    expect(half).toHaveLength(3);
    see(at(2));
    const all = rings();
    expect(all).toHaveLength(6);
    expect(all.slice(0, 3)).toEqual(half.map((y) => expect.closeTo(y)));
    expect(all[1] - all[0]).toBeCloseTo(VAT_GLASS_H / 6);
  });

  it('goes on from where it is seen, and starts where it is when somebody comes in', () => {
    showVatSite(at(2.4));
    anim.update(1 / 60);
    const parts = see(at(2.4)).length;
    build();
    showVatSite(at(2.4));
    anim.update(1 / 60);
    group.updateMatrixWorld(true);
    let now = 0;
    group.traverse((o) => { if (o instanceof THREE.Mesh && o.getWorldScale(new THREE.Vector3()).x > 0.01) now++; });
    expect(Math.abs(now - parts)).toBeLessThanOrEqual(1); // (a spark comes and goes)
  });

  it('is left as it is by the work on another one', () => {
    const before = see(null).length;
    expect(see({ ...at(3), record: { ...record, site: 'other' } }).length).toBe(before);
  });

  it('has sparks only while they work on it', () => {
    const sparks = (state: ModuleBuild['state']): number => {
      showVatSite(at(1.5, { state }));
      let lit = 0;
      for (let i = 0; i < 200; i++) {
        anim.update(1 / 30);
        group.traverse((o) => { if (o.userData.propAnim && o.scale.x > 0.01) lit++; });
      }
      return lit;
    };
    expect(sparks('materials')).toBe(0);
    expect(sparks('working')).toBeGreaterThan(20);
  });
});

describe('the panel beside it', () => {
  /** The page's element, what it says, and a press on one of its buttons. */
  function open(desk: Partial<BuildDesk> | null, site = 'site'): { text: () => string; press: () => Promise<void> } {
    let heard: (e: unknown) => Promise<void> = async () => {};
    const panel = {
      id: '', innerHTML: '', style: { cssText: '' }, contains: () => false, remove: () => {},
      addEventListener: (_: string, on: typeof heard) => { heard = on; },
    };
    vi.stubGlobal('document', { createElement: () => panel, activeElement: null });
    createVatSiteUI(site, desk as BuildDesk | null).mount({ appendChild: () => {} } as unknown as HTMLElement);
    return {
      text: () => panel.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '),
      press: () => {
        const what = /data-press="([^"]*)"/.exec(panel.innerHTML)![1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
        return heard({ stopPropagation: () => {}, target: { closest: () => ({ getAttribute: () => what }) } });
      },
    };
  }

  beforeEach(() => {
    const doc = new Y.Doc();
    for (const bind of [bindFloorPlan, bindFurnitureDoc, bindRobotDoc]) bind(doc);
    bindModuleBuildDoc(doc, 'hub');
    startVat('hub', 'site', { x: 0, z: 0, rot: 0 });
  });

  it('says how far they are and what is missing, and calls it off at the second press', async () => {
    const off: string[] = [];
    const { text, press } = open({ mayCancelBuild: () => true, buildBlocker: () => null, cancelBuild: (job) => { off.push(job); } });
    expect(text()).toContain('BUILDING a clone vat');
    expect(text()).toContain('▸ BASE AND POSTS');
    expect(text()).toContain('🔩 0/8');
    expect(text()).toContain('It can be moved in EDIT ROOM meanwhile.');
    expect(text()).toContain('✖ CANCEL THIS');
    await press();
    expect([off, text().includes('PRESS AGAIN: THE WORK IS LOST, THE MATERIALS STAY')]).toEqual([[], true]);
    await press();
    expect(off).toEqual([jobIdOf(vatBuild()!.record)]);
  });

  it('has no button for whoever may not, and says so of a place where nothing is built', () => {
    expect(open({ mayCancelBuild: () => false, buildBlocker: () => null }).text()).not.toContain('CANCEL');
    expect(open(null).text()).not.toContain('CANCEL');
    expect(open(null, 'other').text()).toContain('Nothing is being built here any more.');
  });
});

it('takes as much as four robots build in six minutes', () => {
  expect(HOURS.reduce((a, b) => a + b, 0)).toBe(24);
  expect(reachOf(VAT_STEPS, noMaterials()).short).toEqual({ ...noMaterials(), beam: 8 });
});
