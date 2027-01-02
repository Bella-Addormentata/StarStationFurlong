/**
 * 🧬 A clone vat that the robots build, in the room's doc: its place is kept from the start on,
 * it stands there empty in the end, and nothing is left over of one that is called off, or that
 * two players who are out of touch begin at once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const store = vi.hoisted(() => {
  const kept = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { kept.set(k, v); },
    removeItem: (k: string) => { kept.delete(k); },
  };
  return kept;
});

import { CLONE_TAKES, tryCloneRules } from './cloneCost';
import { BEFORE_CLONES_COST } from './cloneTestKit';
import { bindDoorsDoc } from './doorsDoc';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindExteriorDoc } from './exteriorDoc';
import { bindFloorPlan, roomPlanArrived } from './floorPlanDoc';
import { FURNITURE_DEFS } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, seedFurnitureDefaults, writeFurnitureItem } from './furnitureDoc';
import { addMaterialsTo, billOf, jobIdOf, noMaterials, siteOf, vatOf, type Materials, type ModuleBuild, type VatBuild } from './moduleBuild';
import {
  addMaterials, bindModuleBuildDoc, cancelModuleBuild, doorsHeld, readRoomBuilds, skipBuildStep, startModuleBuild, tendModuleBuilds, vatBuild,
  wasBuiltHere,
} from './moduleBuildDoc';
import { newsOf } from './moduleBuildNews';
import { QUAD_VAT_STEPS, VAT_STEPS, buildSteps } from './moduleSize';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import { endVatJob, startVat } from './vatJob';
import { bindWaterDoc, vatTanksIn, vatsIn } from './waterDoc';

const BILL = billOf(VAT_STEPS);
const totalOf = (m: Materials): number => m.beam + m.plate + m.insulation + m.copper;
const PLACE = { x: 3, z: -2, rot: 1 } as const;
const MORE = { ...noMaterials(), plate: 5 };

function bind(doc: Y.Doc): Y.Doc {
  bindFloorPlan(doc);
  bindFurnitureDoc(doc);
  bindDoorLayoutDoc(doc);
  bindRobotDoc(doc);
  bindModuleBuildDoc(doc);
  bindDoorsDoc(doc);
  bindExteriorDoc(doc);
  bindWaterDoc(doc);
  roomPlanArrived(doc);
  return doc;
}
const copyOf = (doc: Y.Doc): Y.Doc => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
};
/** Two games that each went on alone hear of each other. */
function meet(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}
const pieces = (): string[] => [...readAllFurniture()].map(([id, { kind }]) => `${kind} ${id}`).sort();
const jobs = (doc: Y.Doc): string[] => [...doc.getMap('moduleBuild').keys()].filter((k) => k.startsWith('build:'));
/** The one in this room, with all its labor done. */
function worked(): ModuleBuild<VatBuild> {
  while (skipBuildStep(jobIdOf(vatBuild()!.record))) { /* on to the next step */ }
  return vatBuild()!;
}
const robot = (id: string): void => {
  writeFurnitureItem({ id, kind: 'charging-dock', pos: { x: -5, z: 0 }, rot: 0, movable: true });
  writeRobotConfig(id, { routine: 'build' });
};

// (A job goes by the moment it began in: no two of them are the same here.)
let moment = BEFORE_CLONES_COST;
vi.spyOn(Date, 'now').mockImplementation(() => ++moment);

let doc: Y.Doc;
beforeEach(() => {
  store.clear();
  tryCloneRules(true);
  doc = bind(new Y.Doc());
});
afterEach(() => tryCloneRules(false));

describe('building a clone vat', () => {
  it('keeps its place from the start on, and has an empty vat there in the end, whose materials are used up', () => {
    addMaterials(addMaterialsTo(BILL, MORE));
    expect(startVat('hub', 'site-1', PLACE)).toBeNull();
    const { record, state } = vatBuild()!;
    expect(record).toMatchObject({ kind: 'vat', roomId: 'hub', name: 'a clone vat', site: 'site-1' });
    expect([state, pieces(), doorsHeld().size]).toEqual(['robots', ['vat-site site-1'], 0]);

    expect(worked().state).toBe('built');
    expect(endVatJob(record)).toBeNull();
    expect(pieces()).toEqual(['clone-vat clone-site-1']);
    expect(readAllFurniture().get(vatOf(record))).toEqual({ kind: 'clone-vat', ...PLACE, movable: true });
    expect(vatsIn(doc)).toEqual({ vats: ['clone-site-1'], full: [] });
    expect([vatBuild(), jobs(doc), readRoomBuilds().stock]).toEqual([null, [], MORE]);
    // Done twice it is still that one: another game may have been as fast.
    endVatJob(record);
    expect([pieces(), readRoomBuilds().stock]).toEqual([['clone-vat clone-site-1'], MORE]);
  });

  it('stands where its place was moved to meanwhile', () => {
    startVat('hub', 'site-1', PLACE);
    writeFurnitureItem({ id: 'site-1', kind: 'vat-site', pos: { x: -4, z: 4 }, rot: 2, movable: true });
    endVatJob(worked().record);
    expect(readAllFurniture().get('clone-site-1')).toMatchObject({ kind: 'clone-vat', x: -4, z: 4, rot: 2 });
  });

  it('goes on by the labor of robots and the materials that are there, like the other jobs', () => {
    robot('dock');
    const [frame] = VAT_STEPS;
    addMaterials({ ...noMaterials(), ...frame.needs });
    startVat('hub', 'site-1', PLACE);
    tendModuleBuilds();
    expect(vatBuild()).toMatchObject({ state: 'working', crew: ['dock'] });
    // Its first step done, it waits for plates.
    moment += 60 * 60_000;
    tendModuleBuilds();
    expect(vatBuild()).toMatchObject({ state: 'materials', hours: frame.hours, reach: { short: { ...noMaterials(), plate: 8 } } });
    addMaterials(BILL);
    moment += 60 * 60_000;
    tendModuleBuilds();
    expect(vatBuild()!.state).toBe('built');
    expect(newsOf(vatBuild()!)).toMatchObject({ kind: 'vat', roomId: 'hub', name: 'a clone vat', done: 24, reach: 24 });
  });

  it('is one at a time in a room, beside the work at its doors', () => {
    startVat('hub', 'site-1', PLACE);
    expect(startVat('hub', 'site-2', { x: -3, z: 0, rot: 0 })).toBe('the robots have a clone vat to build here already');
    expect(pieces()).toEqual(['vat-site site-1']);
    const module = {
      kind: 'new', roomId: 'lab', name: 'Lab', dims: { cols: 2, rows: 2 }, doorId: 'east', steps: buildSteps(),
      pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=lab' },
    } as const;
    expect(startModuleBuild({ ...module, steps: [...module.steps] })).toBeNull();
    expect(readRoomBuilds().builds.map(({ record }) => siteOf(record))).toEqual(['hub#vat:site-1', 'lab']);
    endVatJob(worked().record);
    expect(startVat('hub', 'site-2', { x: -3, z: 0, rot: 0 })).toBeNull();
  });

  it('leaves its materials in the room and nothing in its place when it is called off', () => {
    addMaterials(BILL);
    robot('dock');
    startVat('hub', 'site-1', PLACE);
    moment += 5 * 60_000;
    tendModuleBuilds();
    cancelModuleBuild(jobIdOf(vatBuild()!.record));
    expect([vatBuild(), pieces(), readRoomBuilds().stock]).toEqual([null, ['charging-dock dock'], BILL]);
    expect([...doc.getMap('moduleBuild').keys()].filter((k) => !k.startsWith('stock:'))).toEqual([]);
  });

  it('is called off by whoever takes its place away, and a place without a job goes', () => {
    addMaterials(BILL);
    startVat('hub', 'site-1', PLACE);
    deleteFurnitureItem('site-1');
    expect([vatBuild(), jobs(doc).length]).toEqual([null, 1]);
    tendModuleBuilds();
    expect([jobs(doc), readRoomBuilds().stock]).toEqual([[], BILL]);
    writeFurnitureItem({ id: 'stray', kind: 'vat-site', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    tendModuleBuilds();
    expect(pieces()).toEqual([]);
  });
});

describe('two players out of touch', () => {
  it('have one vat to build when both began one, and one place kept', () => {
    addMaterials(BILL);
    const far = copyOf(doc);
    startVat('hub', 'site-1', PLACE);
    bind(far);
    startVat('hub', 'site-2', { x: -3, z: 0, rot: 0 });
    meet(doc, far);
    for (const d of [doc, far]) {
      bind(d);
      tendModuleBuilds();
      expect([vatBuild()!.record.site, pieces(), jobs(d).length]).toEqual(['site-1', ['vat-site site-1'], 1]);
    }
  });

  it('put up the same vat when both games are there as it is done', () => {
    addMaterials(BILL);
    startVat('hub', 'site-1', PLACE);
    const { record } = worked();
    const far = copyOf(doc);
    endVatJob(record);
    bind(far);
    endVatJob(record);
    meet(doc, far);
    for (const d of [doc, far]) {
      bind(d);
      tendModuleBuilds();
      expect([pieces(), vatsIn(d).full, readRoomBuilds().stock, jobs(d)]).toEqual([['clone-vat clone-site-1'], [], noMaterials(), []]);
    }
  });

  it('and one of them calling it off as the other sees it done: the vat stands', () => {
    addMaterials(BILL);
    startVat('hub', 'site-1', PLACE);
    const { record } = worked();
    const far = copyOf(doc);
    endVatJob(record);
    bind(far);
    cancelModuleBuild(jobIdOf(record));
    meet(doc, far);
    for (const d of [doc, far]) {
      bind(d);
      tendModuleBuilds();
      expect([pieces(), readRoomBuilds().stock]).toEqual([['clone-vat clone-site-1'], noMaterials()]);
    }
  });
});

it('a robot files its labor on one as v0.57.0 leaves it alone', () => {
  addMaterials(BILL);
  robot('dock');
  startVat('hub', 'site-1', PLACE);
  tendModuleBuilds();
  moment += 60_000;
  tendModuleBuilds();
  expect([...doc.getMap('moduleBuild').keys()].filter((k) => k.includes('labor'))).toEqual([expect.stringMatching(/^tank-labor:\["hub#vat:site-1","dock"/)]);
});

it('🧬 builds a quad vat in the same way, which stands there with its four tanks in the end', () => {
  expect(startVat('hub', 'site-1', PLACE, true)).toBeNull();
  const { record } = vatBuild()!;
  expect(record).toMatchObject({ name: 'a quad vat', quad: true, steps: QUAD_VAT_STEPS });
  expect(pieces()).toEqual(['quad-vat-site site-1']);
  expect(startVat('hub', 'site-2', PLACE)).toBe('the robots have a quad vat to build here already');
  endVatJob(worked().record);
  expect(pieces()).toEqual(['quad-vat clone-site-1']);
  // (And nobody can say of another kind of vat that it was built for that.)
  expect((['quad-vat', 'clone-vat', 'lamp-table'] as const).map((kind) => wasBuiltHere(doc, 'clone-site-1', kind))).toEqual([true, false, false]);
  expect([vatsIn(doc), vatTanksIn(doc)]).toEqual([{ vats: ['clone-site-1'], full: [] }, [1, 2, 3, 4].map((n) => `clone-site-1#${n}`)]);
  expect(vatBuild()).toBeNull();
});

it('takes about half the ore of a module, and no more floor than the vat', () => {
  expect(BILL).toEqual({ beam: 8, plate: 8, insulation: 8, copper: 16 });
  expect(FURNITURE_DEFS['vat-site'].footprint).toEqual(FURNITURE_DEFS['clone-vat'].footprint);
  expect(FURNITURE_DEFS['vat-site'].device!.front).toEqual(FURNITURE_DEFS['clone-vat'].device!.front);
  // 🧬 And a quad vat forty times as much.
  expect(totalOf(billOf(QUAD_VAT_STEPS))).toBe(40 * totalOf(BILL));
  expect(FURNITURE_DEFS['quad-vat-site'].footprint).toEqual(FURNITURE_DEFS['quad-vat'].footprint);
  expect(FURNITURE_DEFS['quad-vat-site'].device!.front).toEqual(FURNITURE_DEFS['quad-vat'].device!.front);
});

it('is the only way to one from the first day on: a new room has none, and until then it has one', () => {
  seedFurnitureDefaults();
  expect(vatsIn(doc).vats).toEqual([]);
  tryCloneRules(false);
  doc = bind(new Y.Doc());
  seedFurnitureDefaults();
  expect(vatsIn(doc).vats).toEqual(['clone-vat']);
  expect(CLONE_TAKES.ice).toBe(5);
});
