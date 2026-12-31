/** 📈 skills.ts: how a skill grows, and what it is good for. */
import { describe, expect, it } from 'vitest';
import { BENCH_RECIPES, recipeFor, skillFor } from './benchRecipes';
import { ROBOT } from './recipes';
import { METAL_TEACHES, SKILLS, TOP, brokenIn100, goodFor, learnt, levelOf, lostOf, mostOf, oneMoreIn100, paidOf, piecesFor, piecesIn, quickly, repairOf, wayToNext } from './skills';

describe('how a skill grows', () => {
  it('takes one piece for each of the first ten levels, and one more for each ten after that', () => {
    expect([0, 1, 10, 11, 20, 40, 99, 100].map(piecesFor)).toEqual([0, 1, 10, 12, 30, 100, 540, 550]);
    for (let level = 0; level <= TOP; level++) expect([levelOf(piecesFor(level)), levelOf(piecesFor(level) - 1)]).toEqual([level, Math.max(0, level - 1)]);
    expect([levelOf(9999), wayToNext(9999), wayToNext(11), wayToNext(10)]).toEqual([TOP, 1, 0.5, 0]);
  });

  it('comes from anything only as far as that teaches, and never goes down', () => {
    expect(learnt(0, 5, 40)).toBe(5);
    expect(learnt(98, 5, METAL_TEACHES.beam)).toBe(100);
    expect(learnt(100, 5, METAL_TEACHES.beam)).toBe(100);
    expect(learnt(200, 5, METAL_TEACHES.beam)).toBe(200);
    expect(learnt(548, 50, TOP)).toBe(550);
  });

  it('📖 counts twice where a book was read for it, as far as that goes', () => {
    const [two, end] = [[25, 45] as const, piecesFor(45)];
    expect(learnt(piecesFor(25), 7, TOP, [two])).toBe(piecesFor(25) + 14);
    // Up to there, and from there on, each piece is one.
    expect(learnt(piecesFor(25) - 3, 5, TOP, [two])).toBe(piecesFor(25) + 4);
    expect([learnt(end - 1, 1, TOP, [two]), learnt(end - 2, 1, TOP, [two]), learnt(end - 3, 3, TOP, [two]), learnt(end, 4, TOP, [two])]).toEqual([end, end, end + 1, end + 4]);
    // One after the other, and never further than what they made teaches.
    expect([piecesFor(25), piecesFor(50), learnt(0, 100, TOP, [[0, 25], [25, 50]])]).toEqual([45, 150, 150 + 100 - 23 - 53]);
    expect([learnt(98, 5, METAL_TEACHES.beam, [two]), learnt(200, 5, METAL_TEACHES.beam, [two])]).toEqual([100, 200]);
    for (let from = 0; from < 560; from++) expect(learnt(from, 9, TOP, [two])).toBeGreaterThanOrEqual(learnt(from, 9, TOP));
  });

  it('gets to the top by the hardest things alone', () => {
    const best = (skill: string): string[] => BENCH_RECIPES.filter(({ makes, teaches }) => skillFor(makes) === skill && teaches === TOP).map(({ makes }) => makes);
    expect([best('assembly'), best('electronics'), Math.max(...[...BENCH_RECIPES, ROBOT].map(({ teaches }) => teaches))]).toEqual([['workshop', 'main-engine', 'airlock-hatch', 'helmet', 'life-pack', 'thruster-pack', 'electrolysis-full', 'scrubber-full', 'fuel-cell-full'], ['board'], TOP]);
    expect(SKILLS.map(({ name }) => name)).toEqual(['METALWORK', 'ASSEMBLY', 'TAILORING', 'ELECTRONICS']);
  });
});

describe('METALWORK', () => {
  it('saves the ore of every tenth piece at 50, and of every fifth at 100, one at a time or all at once', () => {
    const oneByOne = (n: number, level: number): number => {
      let [paid, saved] = [0, 0];
      for (let i = 0; i < n; i++) {
        const one = paidOf(1, level, saved);
        [paid, saved] = [paid + one.paid, one.saved];
      }
      return paid;
    };
    for (const [level, paid] of [[0, 100], [25, 95], [50, 90], [100, 80]]) expect([paidOf(100, level, 0).paid, oneByOne(100, level)]).toEqual([paid, paid]);
  });

  it('makes as many of the ore as that pays for, and nothing of none', () => {
    expect([mostOf(8, 0, 0), mostOf(8, 100, 0), mostOf(4, 100, 0.8), mostOf(0, 100, 0.99)]).toEqual([8, 10, 6, 0]);
    for (let paid = 1; paid < 30; paid++) {
      for (const level of [0, 7, 50, 93, 100]) {
        for (const saved of [0, 0.5, 0.95]) {
          const n = mostOf(paid, level, saved);
          expect(paidOf(n, level, saved).paid).toBeLessThanOrEqual(paid);
          expect(paidOf(n + 1, level, saved).paid).toBeGreaterThan(paid);
        }
      }
    }
  });
});

describe('ELECTRONICS', () => {
  it('has one more come out now and then: at the top as many as one for each five', () => {
    expect([oneMoreIn100(2, 0), oneMoreIn100(2, 50), oneMoreIn100(2, TOP), oneMoreIn100(9, TOP)]).toEqual([0, 20, 40, 100]);
    expect([goodFor('electronics', 0), goodFor('electronics', 50)]).toEqual(['It grows with motors and control boards that you make at an ELECTRONICS BENCH.', 'Your work is done 17% sooner, and in 20 of 100 tries one more comes out.']);
  });
});

describe('ASSEMBLY', () => {
  it('takes a third less time at the top', () => {
    expect([quickly(9, 0), quickly(9, 50), quickly(9, TOP)].map((h) => Math.round(h * 100) / 100)).toEqual([9, 7.5, 6]);
  });

  it('has a piece come out broken less often, and never where it is good enough or the thing is easy', () => {
    const cutter = recipeFor('ore-cutter')!;
    expect([brokenIn100(cutter.level, 0), brokenIn100(cutter.level, 20), brokenIn100(cutter.level, 40), brokenIn100(0, 0)]).toEqual([40, 20, 0, 0]);
    // Nobody's first steps go by luck.
    expect([...BENCH_RECIPES, ROBOT].map(({ makes, level }) => [makes, level])).toEqual([
      ['cargo-rack', 0], ['machine-rack', 0], ['storage-trunk', 0], ['bookshelf', 0], ['workbench', 0], ['spinning-machine', 10], ['knitting-machine', 20], ['sewing-bench', 0], ['fabric-cutter', 30], ['electronics-bench', 30], ['lathe', 30], ['mill', 40], ['sheet-roller', 20], ['pipe-bender', 20], ['plant-rack', 20], ['charging-dock', 0], ['ore-cutter', 40], ['workshop', 50],
      ['thruster', 30], ['main-engine', 50], ['fuel-tank', 20],
      ['suit-stand', 10], ['airlock-hatch', 60], ['hose', 0], ['helmet', 60], ['life-pack', 70], ['thruster-pack', 80],
      ['driver', 30], ['gauge', 20], ['shears', 10], ['welder', 20],
      ...['electrolysis-small', 'electrolysis-machine', 'electrolysis-full', 'scrubber-small', 'air-scrubber', 'scrubber-full', 'fuel-cell-small', 'fuel-cell', 'fuel-cell-full'].map((makes, i) => [makes, [30, 40, 50][i % 3]]),
      ['motor', 0], ['board', 0], ['block', 0], ['a robot', 30],
    ]);
  });

  it('repairs with a pipe what it is good enough for, and with a third of the materials what it isn’t', () => {
    expect(repairOf(ROBOT.takes, 30, 0)).toEqual({ beam: 1, plate: 1, insulation: 0, copper: 1 });
    expect(repairOf(recipeFor('ore-cutter')!.needs, 40, 39)).toEqual({ beam: 1, plate: 1, insulation: 0, copper: 2 });
    expect(repairOf(recipeFor('workshop')!.needs, 50, 0)).toEqual({ beam: 2, plate: 1, insulation: 1, copper: 1 });
    expect(repairOf(recipeFor('workshop')!.needs, 50, 50)).toEqual({ beam: 0, plate: 0, insulation: 0, copper: 1 });
    // What is lost on taking it apart is what the repair would have cost: neither is a way to save.
    for (const { level, needs } of BENCH_RECIPES.filter((one) => one.level > 0)) expect([lostOf(needs), piecesIn(lostOf(needs)) > 1]).toEqual([repairOf(needs, level, 0), true]);
  });
});
