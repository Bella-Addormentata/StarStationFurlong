/** ✍️ What signed changes come to (roomChanges.ts): the same in every game, in whatever order it hears of them. */

import { describe, expect, it } from 'vitest';
import { AREAS, areaOf, asChange, changeId, needFor, readChanges, type Change, type Ends, type Need, type Put } from './roomChanges';

const key = (letter: string): string => letter.repeat(43);
const [ANN, BEN, EVE] = ['A', 'B', 'E'].map(key);
const DAY = 24 * 60 * 60_000;
const line = <T extends object>(by: string, at: number, more: T): Change => ({ v: 1, room: 'hall', by, at, sig: 's', ...more }) as unknown as Change;
const set = (by: string, at: number, is: Record<string, unknown>): Put => line(by, at, { k: 'set', is }) as Put;
const all = (by: string, at: number, is: Record<string, unknown>, of = ['furniture', 'roomInfo/name']): Put => line(by, at, { k: 'all', is, of }) as Put;
const ends = (by: string, at: number, who: string, ...keeps: Change[]): Ends => line(by, at, { k: 'ends', who, keeps: keeps.map(changeId) }) as Ends;

/** Ann has the deed; Ben may build there from 10 until 50. */
const could = (who: string, need: Need, at = 100): boolean => who === ANN || (who === BEN && need === 'build' && at >= 10 && at < 50);
const read = (lines: readonly Change[], who = could) => readChanges(new Map(lines.map((one) => [changeId(one), one])), who);
/** Of whom nobody has noted yet that they left: with what stays good of theirs, and when the last of it was. */
const open = (lines: readonly Change[], who = could): Record<string, { keeps: string[]; at: number }> =>
  Object.fromEntries([...read(lines, who).left].flatMap(([key, { isOpen, ...rest }]) => (isOpen ? [[key, rest]] : [])));
const stands = (lines: readonly Change[], who = could): Record<string, unknown> => Object.fromEntries([...read(lines, who).things].map(([place, { value }]) => [place, value]));

describe('signed changes', () => {
  it('say of each thing what the last one did', () => {
    const lines = [all(ANN, 1, { 'furniture/sofa': 1, 'furniture/lamp': 1 }), set(ANN, 2, { 'furniture/sofa': 2 }), set(ANN, 4, { 'furniture/lamp': null }), set(ANN, 3, { 'furniture/sofa': 3, 'furniture/lamp': 3 })];
    expect(stands(lines)).toEqual({ 'furniture/sofa': 3, 'furniture/lamp': null });
    expect(stands([...lines].reverse())).toEqual(stands(lines));
    expect(read(lines).last).toBe(4);
  });

  it('of the same moment are taken in the same order by every game', () => {
    const lines = [set(ANN, 5, { 'furniture/sofa': 1 }), set(ANN, 5, { 'furniture/sofa': 2 })];
    expect(stands(lines)).toEqual(stands([...lines].reverse()));
  });

  it('count if who signed could do that then', () => {
    const lines = [all(ANN, 1, { 'furniture/sofa': 1 }), set(BEN, 9, { 'furniture/sofa': 'early' }), set(EVE, 12, { 'furniture/sofa': 'Eve' })];
    expect(stands(lines)).toEqual({ 'furniture/sofa': 1 });
    expect(stands([...lines, set(BEN, 20, { 'furniture/sofa': 'Ben' })])).toEqual({ 'furniture/sofa': 'Ben' });
    expect(stands([...lines, set(BEN, 50, { 'furniture/sofa': 'late' })])).toEqual({ 'furniture/sofa': 1 });
  });

  it('say who gets in only by whoever has the deed', () => {
    const mode = { 'roomInfo/accessMode': 'open', 'roomInfo/name': 'Hall' };
    expect(stands([set(BEN, 20, mode)])).toEqual({ 'roomInfo/name': 'Hall' });
    expect(stands([set(ANN, 20, mode)])).toEqual(mode);
    const areas = ['furniture', 'roomInfo/name', 'roomInfo/accessMode'];
    expect([...read([all(BEN, 20, mode, areas)]).begun.keys()]).toEqual(['furniture', 'roomInfo/name']);
    expect(stands([set(ANN, 5, mode), all(BEN, 20, {}, areas)])).toEqual({ 'roomInfo/accessMode': 'open' });
    // (Also where it was noted that the line stays good.)
    const bens = set(BEN, 20, mode);
    expect(stands([bens, ends(ANN, 60, BEN, bens)])).toEqual({ 'roomInfo/name': 'Hall' });
  });

  it('begin with all there is, area by area', () => {
    const first = set(ANN, 1, { 'furniture/old': 1, 'windowLayout/w': 1 });
    expect(read([first]).begun.size).toBe(0);
    const lines = [first, all(ANN, 2, { 'furniture/sofa': 1 })];
    expect(stands(lines)).toEqual({ 'windowLayout/w': 1, 'furniture/sofa': 1 });
    expect([...read(lines).begun]).toEqual([['furniture', 2], ['roomInfo/name', 2]]);
    // What a later version has on its list is nothing to this one.
    expect([...read([all(ANN, 2, { 'shop/x': 1, 'furniture/a': 1 }, ['shop', 'furniture'])]).begun.keys()]).toEqual(['furniture']);
    expect(stands([all(ANN, 2, { 'shop/x': 1, 'furniture/a': 1 }, ['shop', 'furniture'])])).toEqual({ 'furniture/a': 1 });
  });

  it('go on from the last beginning, whatever came before', () => {
    const lines = [all(ANN, 1, { 'furniture/sofa': 1, 'furniture/lamp': 1 }), all(ANN, 5, { 'furniture/sofa': 5 })];
    expect(stands(lines)).toEqual({ 'furniture/sofa': 5 });
    expect(stands([...lines, set(BEN, 4, { 'furniture/lamp': 4 })])).toEqual({ 'furniture/sofa': 5 });
  });

  describe('of somebody who may no longer build there', () => {
    const [one, two] = [set(BEN, 20, { 'furniture/sofa': 20 }), set(BEN, 30, { 'furniture/lamp': 30 })];
    const start = all(ANN, 1, { 'furniture/sofa': 1 });

    it('are named, until whoever may has noted them', () => {
      expect(open([start, one, two])).toEqual({ [BEN]: { keeps: [changeId(one), changeId(two)], at: 30 } });
      expect(read([start, one, two]).noted.size).toBe(0);
      const noted = ends(ANN, 60, BEN, one, two);
      expect(open([start, one, two, noted])).toEqual({});
      expect([...read([start, one, two, noted]).noted]).toEqual([[BEN, 60]]);
      expect(read([start, one, two, noted]).left.get(BEN)).toEqual({ keeps: [changeId(one), changeId(two)], at: 30, isOpen: false });
      expect(stands([start, one, two, noted])).toEqual({ 'furniture/sofa': 20, 'furniture/lamp': 30 });
    });

    it('are those that were noted, and no other one, whatever date is on it', () => {
      const late = set(BEN, 40, { 'furniture/sofa': 'dated back' });
      expect(stands([start, one, two, late])).toMatchObject({ 'furniture/sofa': 'dated back' });
      expect(stands([start, one, two, late, ends(ANN, 60, BEN, one, two)])).toEqual({ 'furniture/sofa': 20, 'furniture/lamp': 30 });
      expect(stands([start, one, two, ends(ANN, 60, BEN, one)])).toEqual({ 'furniture/sofa': 20 });
    });

    it('stay good once they are noted, also where nobody knows any more what they could do', () => {
      const forgot = (who: string): boolean => who === ANN;
      expect(stands([start, one], forgot)).toEqual({ 'furniture/sofa': 1 });
      expect(stands([start, one, ends(ANN, 60, BEN, one)], forgot)).toEqual({ 'furniture/sofa': 20 });
    });

    it('are noted only by somebody who may build there now, and of nobody else who may', () => {
      expect(stands([start, one, ends(EVE, 60, BEN)])).toEqual({ 'furniture/sofa': 20 });
      expect(stands([start, one, ends(BEN, 45, ANN)])).toEqual({ 'furniture/sofa': 20 });
    });

    it('are the same ones when they are let again, and all they do from then on', () => {
      const again = (who: string, need: Need, at = 100): boolean => could(who, need, at) || (who === BEN && need === 'build' && at >= 70);
      const [noted, more] = [ends(ANN, 60, BEN, one), set(BEN, 80, { 'furniture/chair': 80 })];
      expect(stands([start, one, two, noted, more], again)).toEqual({ 'furniture/sofa': 20, 'furniture/chair': 80 });
      // Somebody who has not heard of that yet notes that they left: that is nothing, now and later.
      const late = ends(ANN, 85, BEN, one);
      expect(stands([start, one, two, noted, more, late], again)).toEqual({ 'furniture/sofa': 20, 'furniture/chair': 80 });
      const until90 = (who: string, need: Need, at = 100): boolean => again(who, need, at) && !(who === BEN && at >= 90);
      // …and they are dismissed again: what was noted the first time is noted with the rest.
      for (const lines of [[start, one, two, noted, more], [start, one, two, noted, more, late]]) {
        expect(stands(lines, until90)).toEqual({ 'furniture/sofa': 20, 'furniture/chair': 80 });
        expect(open(lines, until90)[BEN]).toEqual({ keeps: [changeId(one), changeId(more)], at: 80 });
      }
    });
  });

  describe('of those who noted that somebody else had left', () => {
    const start = all(ANN, 1, { 'furniture/sofa': 1 });
    const [bens, eves, late] = [set(BEN, 20, { 'furniture/lamp': 20 }), set(EVE, 25, { 'furniture/chair': 25 }), set(EVE, 26, { 'furniture/chair': 'dated back' })];
    /** Eve could build from 10 until 40, and Ben noted that she couldn't any more. */
    const both = (who: string, need: Need, at = 100): boolean => (who === EVE ? need === 'build' && at >= 10 && at < 40 : could(who, need, at));
    const noted = ends(BEN, 45, EVE, eves);

    it('still count, when they leave too', () => {
      expect(stands([start, bens, eves, late, noted], both)).toEqual({ 'furniture/sofa': 1, 'furniture/lamp': 20, 'furniture/chair': 25 });
      expect(open([start, bens, eves, late, noted], both)).toEqual({ [BEN]: { keeps: [changeId(bens), changeId(noted)], at: 45 } });
      const all3 = [start, bens, eves, late, noted, ends(ANN, 60, BEN, bens, noted)];
      expect(stands(all3, both)).toEqual({ 'furniture/sofa': 1, 'furniture/lamp': 20, 'furniture/chair': 25 });
      expect(open(all3, both)).toEqual({});
    });

    it('are nothing if they were dated back, also where they say that more of it stays good', () => {
      const forged = ends(BEN, 46, EVE, eves, late);
      expect(stands([start, bens, eves, late, noted, forged, ends(ANN, 60, BEN, bens, noted)], both)['furniture/chair']).toBe(25);
      // Ben never noted it himself, and does that now.
      expect(stands([start, bens, eves, late, ends(ANN, 50, EVE, eves), forged, ends(ANN, 60, BEN, bens)], both)['furniture/chair']).toBe(25);
    });

    it('go together: each may have heard of lines that the other one hadn\'t', () => {
      const more = set(EVE, 30, { 'furniture/bed': 30 });
      const [one, two] = [ends(ANN, 50, EVE, eves), ends(BEN, 49, EVE, more)];
      const can = (who: string, need: Need, at = 100): boolean => (who === BEN ? need === 'build' : both(who, need, at));
      expect(stands([start, eves, more, one, two], can)).toEqual({ 'furniture/sofa': 1, 'furniture/chair': 25, 'furniture/bed': 30 });
      const list = [start, eves, more, one, two, ends(ANN, 48, EVE, eves), set(ANN, 30 * DAY, { 'furniture/x': 1 })];
      expect([read(list, can).over, open(list, can)]).toEqual([[changeId(ends(ANN, 48, EVE, eves))], {}]);
    });

    it('go once all of it has begun anew, and nothing from before that is noted', () => {
      const every = ['furniture', 'doorLayout', 'windowLayout', 'wallpaperLayout', 'roomInfo/name', 'roomInfo/theme', 'roomInfo/accessMode', 'racks/who', 'racks/share', 'racks/out:'];
      const again = all(ANN, 60, { 'furniture/sofa': 60 }, every);
      const lines = [start, eves, ends(ANN, 50, EVE, eves), again, set(ANN, 30 * DAY, { 'furniture/x': 1 })];
      expect(read(lines, both).over).toEqual([start, eves, lines[2]].map(changeId));
      expect([open([again, late], both), read(lines, both).since, read(lines.slice(0, 3), both).since]).toEqual([{}, 60, 0]);
      expect(stands([again, late], both)).toEqual({ 'furniture/sofa': 60 });
      // (Not as long as some of it goes on from before.)
      expect(read([...lines.slice(0, 3), all(ANN, 60, {}, every.slice(1)), lines[4]], both).over).not.toContain(changeId(lines[2]));
    });
  });

  it('are done with a week after others outdid them, and not before', () => {
    const [start, moved, name] = [all(ANN, 1, { 'furniture/sofa': 1 }), set(ANN, DAY, { 'furniture/sofa': 2 }), set(ANN, 2, { 'roomInfo/name': 'Hall' })];
    const again = set(ANN, 2 * DAY, { 'furniture/sofa': 3 });
    expect(read([start, moved, name, again]).over).toEqual([]);
    const late = read([start, moved, name, again, set(ANN, 9 * DAY + 1, { 'furniture/lamp': 1 })]);
    expect(late.over).toEqual([changeId(moved)]); // (the first one is what the list begins with)
    expect([...late.counts].sort()).toEqual([start, name, again, set(ANN, 9 * DAY + 1, { 'furniture/lamp': 1 })].map(changeId).sort());
    expect(read([start, set(EVE, 2, { 'furniture/sofa': 'Eve' }), set(ANN, 8 * DAY, {})]).over).toHaveLength(1);
    expect(read([start, moved, name, again, set(ANN, 8 * DAY, { 'furniture/lamp': 1 })]).over).toEqual([]);
    // What is outdone a year later is kept for a week after that.
    expect(read([start, moved, set(ANN, 365 * DAY, { 'furniture/sofa': 4 })]).over).toEqual([]);
    // (And nobody else's beginning is kept in the place of the one that counts.)
    expect(read([start, all(EVE, 2, {}), set(ANN, 9 * DAY, {})]).over).toEqual([changeId(all(EVE, 2, {}))]);
  });

  it('say that something is gone only for as long as one is there that has it', () => {
    const [start, put, gone] = [all(ANN, 1, {}), set(ANN, 2, { 'furniture/sofa': 1 }), set(ANN, 3, { 'furniture/sofa': null })];
    expect(stands([start, put, gone])).toEqual({ 'furniture/sofa': null });
    expect(stands([start, gone])).toEqual({});
    expect(stands([gone])).toEqual({ 'furniture/sofa': null }); // (nothing says yet that what isn't on it isn't there)
  });
});

describe('a line', () => {
  const good = { v: 1, k: 'set', room: 'hall', by: ANN, at: 5, sig: 's', is: { 'furniture/sofa': { x: 1 } } };
  it('is read as it was signed', () => {
    expect(asChange({ ...good, extra: undefined }, 'hall')).toEqual(good);
    expect(changeId(asChange({ ...good }, 'hall')!)).toBe(changeId(good as unknown as Change));
  });
  it.each([
    ['another room', { room: 'pub' }], ['no key', { by: 'Ann' }], ['no time', { at: 0.5 }], ['a time without end', { at: 2 ** 53 }], ['one so late that nothing comes after it', { at: 2 ** 52 + 1 }], ['no signature', { sig: 5 }],
    ['nothing in it', { is: undefined }], ['a list in it', { is: [1] }], ['all of what?', { k: 'all' }], ['another version', { v: 2 }],
    ['an end of nobody', { k: 'ends', who: 'Ben', keeps: [] }], ['an end that keeps nonsense', { k: 'ends', who: BEN, keeps: [5] }], ['far too long', { is: { 'furniture/x': 'x'.repeat(400_000) } }],
    ['no kind', { k: 5 }], ['a number that is none', { is: { 'furniture/x': NaN } }],
  ])('is none with %s', (_, wrong) => {
    expect(asChange({ ...good, ...wrong }, 'hall')).toBeNull();
  });
  it('of another kind is left to the versions that know it', () => {
    const later = asChange({ ...good, k: 'plan' }, 'hall')!;
    expect(later).not.toBeNull();
    const list = read([later, set(ANN, 30 * DAY, { 'furniture/lamp': 1 })]);
    expect([list.over, list.things.size]).toEqual([[], 1]);
  });
});

it('knows what the list is about, and what that takes', () => {
  expect([...AREAS].map(([area, need]) => `${area} ${need}`)).toEqual([
    'furniture build', 'doorLayout build', 'windowLayout build', 'wallpaperLayout build', 'roomInfo/name build', 'roomInfo/theme build', 'roomInfo/accessMode deed', 'racks/who build', 'racks/share build', 'racks/out: build',
  ]);
  expect(['furniture/a/b', 'doorLayout/d:1', 'roomInfo/name', 'roomInfo/owner', 'racks/share', 'racks/out:a:b', 'racks/out', 'racks/log:1', 'constructor/x', 'crates/x'].map(areaOf))
    .toEqual(['furniture', 'doorLayout', 'roomInfo/name', null, 'racks/share', 'racks/out:', null, null, null, null]);
  expect(['windowLayout/w', 'roomInfo/accessMode', 'players/x'].map(needFor)).toEqual(['build', 'deed', null]);
});
