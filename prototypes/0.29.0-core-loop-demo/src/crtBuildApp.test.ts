/** 🏗️ BUILD on the computer desk: what it lists, here and across the station. */
import { describe, expect, it } from 'vitest';
import { paintBuildRows, rowsElsewhere, rowsHere, stockOf, type BuildNames } from './crtBuildApp';
import { DEFAULT_DIMS } from './floorPlanDoc';
import type { HullTank } from './hullTank';
import { noMaterials, progressAt, reachOf, type ModuleBuild } from './moduleBuild';
import type { BuildNews } from './moduleBuildNews';
import { VAT_STEPS, apartSteps, buildSteps, lengthSteps, moduleBill, hullSteps } from './moduleSize';
import type { AtlasEntry } from './stationAtlas';

const build = (roomId: string, name: string, doorId: string, over: Partial<ModuleBuild> = {}): ModuleBuild => ({
  record: {
    kind: 'new', roomId, name, dims: DEFAULT_DIMS, doorId, steps: buildSteps(), startedAt: 0,
    pairing: { paired: true, connectedRoomAddress: `ssf://room#room=${roomId}` },
  },
  state: 'working', crew: ['dock-1'], progress: progressAt(buildSteps(), 24), have: moduleBill(),
  reach: reachOf(buildSteps(), moduleBill()), hours: 24, since: { at: 0, hours: 24 }, ...over,
});
const names: BuildNames = { door: () => 'DOOR 4', end: (end) => (end === 'y+' ? 'the end with DOOR 3' : 'the bare end'), blocker: () => null };
const news = (roomId: string, name: string, doorId: string): BuildNews =>
  ({ kind: 'new', roomId, name, doorId, steps: [12, 8, 16, 12], done: 12, reach: 48, crew: 1, asOf: 0 });
const entry = (roomId: string, name: string, doors: Record<string, string>, builds?: BuildNews[]): AtlasEntry => ({
  roomId, name, lastSeen: 1, builds,
  doors: Object.fromEntries(Object.entries(doors).map(([id, target]) => [id, { targetSeed: '', targetRoomId: target }])),
});

describe('BUILD on the computer desk', () => {
  it("lists this module's builds with what they need and why one waits", () => {
    const stuck = build('module-b', 'Casino', 'west', {
      state: 'built', crew: [], progress: progressAt(buildSteps(), 48), hours: 48,
    });
    const rows = rowsHere({ builds: [build('module-a', 'Lab', 'east'), stuck] }, {
      ...names, door: (d) => `DOOR ${d === 'east' ? 2 : 4}`, blocker: (id) => (id === 'module-b' ? 'its door is gone' : null),
    });
    expect(rows[0]).toEqual({
      job: 'module-a', kind: 'new', name: 'Lab', where: 'AT DOOR 2', percent: 50,
      steps: ['FRAME', 'RINGS AND FLOOR', 'HULL AND WIRING', 'FIT-OUT'], now: 2,
      status: '1 robot at work, about 24 min to go.', stalled: false,
      materials: ['STEEL BEAMS 24/24', 'HULL PLATES 32/32', 'INSULATION BLANKETS 8/8', 'COPPER PIPES 16/16'],
    });
    expect(rows[1]).toMatchObject({ percent: 100, now: 4, stalled: false, status: 'Built. Not joined to the door yet: its door is gone.' });
  });

  it('lists the work on modules that stand', () => {
    const casino = build('module-b', 'Casino', 'west');
    const apart = {
      ...casino, progress: progressAt(apartSteps(DEFAULT_DIMS), 12), have: noMaterials(),
      record: { ...casino.record, kind: 'apart', steps: apartSteps(DEFAULT_DIMS), back: moduleBill(), startedAt: 5 },
    } as ModuleBuild;
    const to = { cols: 2, rows: 3 };
    const steps = lengthSteps(DEFAULT_DIMS, to);
    const longer: ModuleBuild = {
      ...build('hub', 'Hub', ''), progress: progressAt(steps, 0), hours: 0, crew: [], state: 'materials',
      record: { kind: 'longer', roomId: 'hub', name: 'Hub', dims: DEFAULT_DIMS, to, end: 'y+', steps, startedAt: 9 },
      have: noMaterials(), reach: reachOf(steps, noMaterials()),
    };
    const rows = rowsHere({ builds: [apart, longer] }, names);
    // It gives materials back and takes none.
    expect(rows[0]).toMatchObject({ job: 'module-b@5', kind: 'apart', name: 'TAKING Casino APART', where: 'AT DOOR 4', percent: 50, materials: [] });
    expect(rows[0].steps).toEqual(['FITTINGS OFF', 'HULL OFF', 'RINGS AND FLOOR OUT', 'FRAME DOWN']);
    expect(rows[1]).toMatchObject({ job: 'hub@9', kind: 'longer', name: 'MAKING Hub LONGER', where: 'AT THE END WITH DOOR 3', stalled: true });
    expect(rows[1].materials).toHaveLength(4);
  });

  it('lists the tanks going up outside this module, and at another one', () => {
    const tanks: HullTank[] = [{ side: 'ridge', across: 3, long: 12, along: 0 }, { side: 'floor', across: 3, long: 12, along: 0 }];
    const steps = hullSteps(tanks);
    const outside: ModuleBuild = {
      ...build('hub', 'Hub', ''), progress: progressAt(steps, 0), hours: 0, crew: [], state: 'materials',
      record: { kind: 'tanks', roomId: 'hub', name: '2 fuel tanks', dims: DEFAULT_DIMS, tanks, steps, startedAt: 9 },
      have: noMaterials(), reach: reachOf(steps, noMaterials()),
    };
    const [row] = rowsHere({ builds: [outside] }, names);
    expect(row).toMatchObject({ job: 'hub#26@9', kind: 'tanks', name: 'BUILDING 2 fuel tanks', where: 'OUTSIDE THIS MODULE', percent: 0, stalled: true });
    expect(row.materials).toHaveLength(4);
    const told: BuildNews = { ...news('docks', '1 fuel tank', ''), kind: 'tanks', doorId: undefined, steps: [1, 4, 2, 0.5], done: 0, crew: 0 };
    const elsewhere = rowsElsewhere({
      hub: entry('hub', 'Hub', { n: 'docks' }), docks: entry('docks', 'Docks', { s: 'hub' }, [told, { ...told, kind: 'tanksOff' }, told]),
    }, 'hub', 0);
    expect(elsewhere.map((r) => `${r.name} ${r.where}`)).toEqual([
      'BUILDING 1 fuel tank AT DOCKS', 'TAKING OFF 1 fuel tank AT DOCKS', 'BUILDING 1 fuel tank AT DOCKS',
    ]);
    // Two jobs of one kind there are two rows.
    expect(new Set(elsewhere.map((r) => r.job)).size).toBe(3);
  });

  it('🧬 lists a clone vat going up inside this module, and at another one', () => {
    const steps = [...VAT_STEPS];
    const inside: ModuleBuild = {
      ...build('hub', 'Hub', ''), progress: progressAt(steps, 14), hours: 14, have: noMaterials(), reach: reachOf(steps, noMaterials()),
      record: { kind: 'vat', roomId: 'hub', name: 'a clone vat', dims: DEFAULT_DIMS, site: 'site-1', steps, startedAt: 9 },
    };
    const [row] = rowsHere({ builds: [inside] }, names);
    expect(row).toMatchObject({
      job: 'hub#vat:site-1@9', kind: 'vat', name: 'BUILDING a clone vat', where: 'INSIDE THIS MODULE', percent: 58, now: 2,
      steps: ['BASE AND POSTS', 'GLASS AND PLATES', 'PIPES', 'INSULATION AND WIRING'],
      materials: ['STEEL BEAMS 0/8', 'HULL PLATES 0/8', 'INSULATION BLANKETS 0/8', 'COPPER PIPES 0/16'],
    });
    const told: BuildNews = { ...news('docks', 'a clone vat', ''), kind: 'vat', doorId: undefined, steps: [6, 8, 6, 4], done: 0, crew: 0 };
    const atlas = { hub: entry('hub', 'Hub', { n: 'docks' }), docks: entry('docks', 'Docks', { s: 'hub' }, [told]) };
    expect(rowsElsewhere(atlas, 'hub', 0).map((r) => `${r.name} ${r.where}`)).toEqual(['BUILDING a clone vat AT DOCKS']);
  });

  it("lists the rest of the station's, wherever the desk stands, and no other station's", () => {
    const atlas = {
      hub: entry('hub', 'Hub', { n: 'docks', e: 'ship' }, [news('module-h', 'Bar', 'w')]),
      docks: entry('docks', 'Docks', { s: 'hub', e: 'module-d' }, [news('module-x', 'Lab', 'w'), news('module-d', 'Pool', 'e')]),
      far: entry('far', 'Far', {}, [news('module-f', 'Farm', 'w')]),
    };
    // Pool is joined to its door by now, whatever that room last said of it.
    expect(rowsElsewhere(atlas, 'hub', 0)).toEqual([expect.objectContaining({ job: 'new:module-x:0', where: 'FROM DOCKS', percent: 25, now: 1, materials: [] })]);
    expect(rowsElsewhere(atlas, 'docks', 0).map((r) => r.name)).toEqual(['Bar']);
    expect(rowsElsewhere(atlas, 'elsewhere', 0)).toEqual([]);
  });

  it('drops a module taken apart there once it is off its door, not before', () => {
    const apart: BuildNews = { ...news('module-d', 'Pool', 'e'), kind: 'apart', steps: [6, 8, 4, 6], done: 6, reach: 24 };
    const longer: BuildNews = { ...apart, kind: 'longer', roomId: 'docks', name: 'Docks', doorId: undefined };
    const at = (doors: Record<string, string>) => rowsElsewhere({
      hub: entry('hub', 'Hub', { n: 'docks' }), docks: entry('docks', 'Docks', { s: 'hub', ...doors }, [apart, longer]),
    }, 'hub', 0).map((r) => `${r.name} ${r.where}`);
    expect(at({ e: 'module-d' })).toEqual(['TAKING Pool APART AT DOCKS', 'MAKING Docks LONGER AT DOCKS']);
    expect(at({})).toEqual(['MAKING Docks LONGER AT DOCKS']);
  });

  it('has the robots there go on to the next in line', () => {
    const next = { ...news('module-y', 'Gym', 's'), done: 0, crew: 0 };
    const atlas = { hub: entry('hub', 'Hub', { n: 'docks' }), docks: entry('docks', 'Docks', { s: 'hub' }, [news('module-x', 'Lab', 'w'), next]) };
    const rows = (min: number) => rowsElsewhere(atlas, 'hub', min * 60_000).map((r) => [r.name, r.percent, r.stalled]);
    expect(rows(24)).toEqual([['Lab', 75, false], ['Gym', 0, true]]);
    expect(rows(48)).toEqual([['Lab', 100, false], ['Gym', 25, false]]);
  });

  it('says what the module has to build with', () => {
    expect(stockOf({ robots: ['a', 'b'], stock: { ...noMaterials(), beam: 8 } }))
      .toEqual(['2 CONSTRUCTION ROBOTS', 'STEEL BEAMS 8', 'HULL PLATES 0', 'INSULATION BLANKETS 0', 'COPPER PIPES 0']);
    expect(stockOf({ robots: ['a'], stock: noMaterials() })[0]).toBe('1 CONSTRUCTION ROBOT');
    expect(stockOf({ robots: [], stock: noMaterials() })[0]).toBe('NO CONSTRUCTION ROBOTS');
  });

  it('keeps to its window on the tube, however many there are', () => {
    const rect = { x: 25, y: 26, w: 227, h: 150 };
    const paint = (rows: Array<{ name: string; percent: number; stalled: boolean }>) => {
      const rects: Array<[number, number, number, number]> = [];
      paintBuildRows({ fillStyle: '', globalAlpha: 1, fillRect: (...r) => { rects.push(r); } }, rect, rows);
      return rects;
    };
    for (const rows of [[], [{ name: 'Lab', percent: 0, stalled: true }], Array.from({ length: 40 }, () => ({ name: 'A very long name for a module indeed', percent: 100, stalled: false }))]) {
      const rects = paint(rows);
      expect(rects.length).toBeGreaterThan(20);
      for (const [x, y, w, h] of rects) {
        expect(x).toBeGreaterThanOrEqual(rect.x);
        expect(y).toBeGreaterThanOrEqual(rect.y);
        expect(x + w).toBeLessThanOrEqual(rect.x + rect.w);
        expect(y + h).toBeLessThanOrEqual(rect.y + rect.h);
      }
    }
  });
});
