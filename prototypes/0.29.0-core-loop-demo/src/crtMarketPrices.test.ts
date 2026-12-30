// crtMarketPrices.ts: the chart of what a good went for, and the list under it. (How it looks is tried in a browser.)

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./keypair', () => ({ getIdentityPub: () => 'me', hasStoredIdentity: () => true }));

import { chartOf, figure, salesPart, ticksOf } from './crtMarketPrices';
import type { Dot } from './marketSales';
import { FakeElement, Reader, beginPages } from './pageTestKit';

const NOW = 1_000_000;
const dot = (at: number, units: number, cost: number): Dot => ({ key: `${at}`, at, units, cost, each: cost / units });

describe('the chart of past prices', () => {
  it('has the first sale on the left, now on the right, and round prices around them all', () => {
    const chart = chartOf([dot(900_000, 2, 6), dot(500_000, 1, 2), dot(0, 1, 4)], NOW)!;
    expect(chart).toMatchObject({ per: 1, ticks: [2, 3, 4], middle: 3 });
    expect(chart.points.map(({ x, y }) => [x, y])).toEqual([[0.9, 0.5], [0.5, 0], [0, 1]]);
    expect(chartOf([], NOW)).toBeNull();
  });

  it('is for as many units as make a price that one can read', () => {
    const per = (units: number, cost: number) => chartOf([dot(5, units, cost)], NOW)!;
    expect([per(1, 40), per(2, 1), per(500, 40), per(1_000, 1), per(1_000_000, 1)].map((chart) => [chart.per, chart.middle])).toEqual([[1, 40], [10, 5], [100, 8], [1_000, 1], [1_000, 0.001]]);
    // …or for one of those that are asked for: a share, or all hundred of a company.
    const pers = [1, 100];
    expect([[1, 40], [2, 1], [100, 2], [1_000, 1]].map(([units, cost]) => chartOf([dot(5, units, cost)], NOW, pers)!).map((chart) => [chart.per, chart.middle])).toEqual([[1, 40], [100, 50], [100, 2], [100, 0.1]]);
    // One price is in the middle, wherever that is, and one that was just paid is on the right.
    expect(per(1, 40)).toMatchObject({ ticks: [0, 40, 80], points: [{ x: 0, y: 0.5 }] });
    expect(chartOf([dot(NOW, 1, 40)], NOW)!.points[0]).toMatchObject({ x: 1, y: 0.5 });
    // Between two that are the middle ones, it is in the middle.
    expect(chartOf([dot(1, 1, 2), dot(1, 1, 3), dot(1, 1, 7), dot(1, 1, 90)], NOW)!.middle).toBe(5);
  });

  it('has three to six lines, whatever the prices are', () => {
    expect([ticksOf(3, 7), ticksOf(0.1, 0.2), ticksOf(98, 1_403), ticksOf(5, 5), ticksOf(1, 2)]).toEqual([[2, 4, 6, 8], [0.1, 0.15, 0.2], [0, 500, 1_000, 1_500], [0, 5, 10], [1, 1.5, 2]]);
    for (let i = 0, x = 0.37; i < 3_000; i++) {
      x = (x * 997 + 0.123) % 1;
      const low = 10 ** (x * 9 - 3);
      const high = low * (1 + ((x * 31) % 1) * 10 ** ((i % 6) - 3));
      const ticks = ticksOf(low, high);
      if (ticks.length < 3 || ticks.length > 6 || ticks[0] > low * 1.000001 || ticks[ticks.length - 1] < high * 0.999999 || ticks.some((n, k) => k > 0 && n <= ticks[k - 1])) throw new Error(`${low} to ${high}: ${ticks}`);
    }
  });

  it('writes each figure as exactly as one can read it', () => {
    expect([0, 0.001, 0.0333333, 0.25, 0.5, 1, 1.256, 12.34, 140.4, 1_400].map(figure)).toEqual(['0', '0.001', '0.033', '0.25', '0.5', '1', '1.26', '12.3', '140', '1,400']);
  });
});

describe('the chart and the list of the last sales', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('say what each went for, ten of them first, and begin anew with other sales', () => {
    beginPages();
    let all = Array.from({ length: 12 }, (_, i) => dot(NOW - i * 60_000, 1, i + 1));
    const words = { deal: ({ units, cost }: Dot) => `${units} for ${cost}`, unit: (per: number) => `for ${per}` };
    let isDrawn = false;
    const show = (): void => { isDrawn = part.show(all, words, NOW); };
    const part = salesPart(show);
    const page = new FakeElement('div');
    page.append(...(part.boxes as unknown as FakeElement[]));
    const reader = new Reader(page);
    const listed = (): string[] => reader.text().split(' / ').filter((text) => / for \d+$/.test(text));
    const dots = (): FakeElement[] => [...page.shown()].filter((one) => one.classList.contains('crtk-dot'));
    show();
    expect([isDrawn, listed().length, dots().length]).toEqual([true, 10, 12]);
    expect(reader.text()).toMatch(/^for 1 \/ .*1 for 1, WHICH IS 1 · .* 12 SALES\. HALF OF THEM WENT FOR 6\.5 OR LESS\./);
    // The pointer comes to another dot, and more of the list is wanted.
    dots()[11].happens('pointerenter');
    reader.press('MORE');
    expect([reader.text().includes('1 for 12, WHICH IS 12'), listed().length, reader.buttons()]).toEqual([true, 12, []]);
    part.clear();
    show();
    expect([reader.text().includes('1 for 1, WHICH IS 1'), listed().length, reader.buttons()]).toEqual([true, 10, ['MORE ▾']]);
    all = [];
    show();
    expect([isDrawn, reader.text()]).toEqual([false, '']);
  });
});
