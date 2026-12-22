/** 📡 What the rest of the station hears of a build, against the build itself. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DIMS } from './floorPlanDoc';
import type { Labor } from './labor';
import { noMaterials, readBuild, readNews, type Materials, type ModuleBuildRecord } from './moduleBuild';
import { cleanNews, newsOf } from './moduleBuildNews';
import { apartSteps, buildSteps, lengthSteps, moduleBill } from './moduleSize';

const T0 = 1_766_000_000_000;
const at = (min: number) => T0 + min * 60_000;
const record: ModuleBuildRecord = {
  kind: 'new', roomId: 'module-a', name: 'Lab', dims: DEFAULT_DIMS, doorId: 'east', steps: buildSteps(), startedAt: T0,
  pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=module-a' },
};
const works = (dockId: string, since: number, min = 0): Labor =>
  ({ roomId: 'module-a', dockId, startedAt: T0, ms: min * 60_000, asOf: at(since), working: true });
/** The build as its own room reads it at `min` minutes. */
const read = (min: number, have: Materials, work: Labor[], of: ModuleBuildRecord = record) =>
  readBuild(of, { have, work, robots: new Set(work.map((w) => w.dockId)), now: at(min) });
const half = { ...noMaterials(), beam: 8 };

describe('news of a build', () => {
  it('says where it is later on, as its own room would', () => {
    const crew = [works('dock-1', 0), works('dock-2', 3)];
    const heard = newsOf(read(4, moduleBill(), crew));
    expect(heard).toMatchObject({ crew: 2, asOf: at(3), done: 3, reach: 48 });
    for (const min of [4, 10, 16, 25]) {
      const there = read(min, moduleBill(), crew);
      const here = readNews(heard, 'HUB', at(min));
      expect(here.progress.step).toBe(there.progress.step);
      expect(here.progress.whole).toBeCloseTo(there.progress.whole, 9);
      expect(here.stalled).toBe(false);
    }
    expect(readNews(heard, 'HUB', at(16)).status).toBe('2 robots at work, about 10 min to go.');
    expect(readNews(heard, 'HUB', at(26))).toMatchObject({ percent: 100, stalled: false, status: expect.stringMatching(/^Built\..* in HUB\.$/) });
  });

  it('is the same however often it is written down, until something changes', () => {
    const crew = [works('dock-1', 0)];
    expect(newsOf(read(9, moduleBill(), crew))).toEqual(newsOf(read(2, moduleBill(), crew)));
    expect(newsOf(read(9, half, crew))).not.toEqual(newsOf(read(2, moduleBill(), crew)));
  });

  it('knows a build that waits', () => {
    const heard = newsOf(read(2, half, [works('dock-1', 0)]));
    expect(readNews(heard, 'HUB', at(3)).status).toBe('1 robot at work. The materials last about 3 min more.');
    expect(readNews(heard, 'HUB', at(60))).toMatchObject({ percent: 12, stalled: true, status: 'Out of materials in HUB.' });
    const alone = newsOf(readBuild(record, { have: moduleBill(), work: [], robots: new Set(), now: at(5) }));
    expect(readNews(alone, 'HUB', at(60))).toMatchObject({ percent: 0, stalled: true, status: 'No robot is on it now.' });
  });

  it('tells of a module coming apart, and of one made longer', () => {
    const apart = newsOf(read(4, noMaterials(), [works('dock-1', 0)], { ...record, kind: 'apart', steps: apartSteps(DEFAULT_DIMS), back: moduleBill() }));
    expect(apart).toMatchObject({ kind: 'apart', doorId: 'east', done: 0, reach: 24, crew: 1 });
    expect(readNews(apart, 'HUB', at(12))).toMatchObject({ percent: 50, status: '1 robot at work, about 12 min to go.' });
    expect(readNews(apart, 'HUB', at(24)).status).toMatch(/^Taken apart\./);

    const to = { cols: 2, rows: 3 };
    const longer = newsOf(read(1, moduleBill(), [works('dock-1', 0)], {
      kind: 'longer', roomId: 'module-a', name: 'Lab', dims: DEFAULT_DIMS, to, end: 'y+', steps: lengthSteps(DEFAULT_DIMS, to), startedAt: T0,
    }));
    // The room's own module: at no door.
    expect(longer).toMatchObject({ kind: 'longer', roomId: 'module-a' });
    expect('doorId' in longer).toBe(false);
    expect(cleanNews([apart, longer])).toEqual([apart, longer]);
  });

  it('takes only what makes sense off the wire', () => {
    const good = newsOf(read(2, moduleBill(), [works('dock-1', 0)]));
    expect(cleanNews([good, { ...good, junk: 1 }])).toEqual([good, good]);
    const bad = [
      null, 7, 'x', {}, { ...good, kind: 'paint' }, { ...good, kind: undefined }, { ...good, doorId: undefined }, { ...good, name: '' }, { ...good, name: 'x'.repeat(999) }, { ...good, steps: [] }, { ...good, steps: [0] }, { ...good, steps: ['12'] },
      { ...good, done: NaN }, { ...good, reach: Infinity }, { ...good, crew: 1.5 }, { ...good, crew: 1e9 }, { ...good, asOf: -1 },
    ];
    expect(cleanNews(bad)).toEqual([]);
    expect(cleanNews('news')).toEqual([]);
    expect(cleanNews(Array.from({ length: 99 }, () => good))).toHaveLength(16);
  });
});
