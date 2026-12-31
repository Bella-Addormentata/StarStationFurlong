// milling.ts: what a MILL does to a block of metal, step by step, with a hand that keeps beside the line, and with one that doesn't.

import { describe, expect, it } from 'vitest';
import { CELLS, CUTTER, FLAT, GONE, HIGH, MILLING, PORTS, PORT_S, WIDE, createMilling, fromLine, grooveCells, milledText, milledTo, newBillet, readMilled, type MillingHand } from './milling';
import type { Spot } from './machining';

const DT = 1 / 60;
/** Take the cutter along there, as fast as it goes, and lift it over whatever is further away than `lifts`. How long that took, s. */
function along(hand: MillingHand, way: readonly Spot[], lifts = Infinity): number {
  let time = 0;
  for (const at of way) {
    const down = Math.hypot(hand.tool.at[0] - at[0], hand.tool.at[1] - at[1]) < lifts;
    for (let i = 0; i < 600; i++) {
      hand.aim(at, down);
      hand.tick(DT);
      time += DT;
      if (Math.hypot(hand.tool.at[0] - at[0], hand.tool.at[1] - at[1]) < 0.3) break;
    }
  }
  return time;
}
const sweep: Spot[] = [3, 13, 23, 33, 38].flatMap((y, i): Spot[] => (i % 2 ? [[WIDE, y], [0, y]] : [[0, y], [WIDE, y]]));
/** Around the valves: from one place at that distance from the line to the nearest one that it has not been at. */
function ring(off: number): Spot[] {
  const left: Spot[] = [];
  for (let y = -4; y <= HIGH + 4; y += 0.5) for (let x = -2; x <= WIDE + 2; x += 0.5) if (Math.abs(fromLine([x, y]) - off) < 0.3) left.push([x, y]);
  const way: Spot[] = [left[0]];
  while (left.length > 0) {
    const [ax, ay] = way.at(-1)!;
    left.sort((a, b) => Math.hypot(a[0] - ax, a[1] - ay) - Math.hypot(b[0] - ax, b[1] - ay));
    way.push(left.shift()!);
  }
  return way;
}
function drill(hand: MillingHand): void {
  for (const { at: [x, y] } of PORTS) for (let i = 0; i < PORT_S / DT + 3; i++) {
    hand.aim([x + 1, y - 1], true);
    hand.tick(DT);
  }
}

describe('two valves', () => {
  it('are within the block, with room for the cutter between them, and their ports in them', () => {
    let within = 0;
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) if (fromLine([x + 0.5, y + 0.5]) < 0) within++;
    expect([within > 500, within < CELLS / 2]).toEqual([true, true]);
    for (const { at, wide } of PORTS) expect(fromLine(at)).toBeLessThan(-wide);
    expect(fromLine([WIDE / 2, HIGH / 2])).toBeGreaterThan(CUTTER.around);
    expect(grooveCells().length).toBeGreaterThan(300);
  });
});

describe('by hand', () => {
  it('all steps one after the other, each in less than a minute', () => {
    const metal = newBillet();
    const first = createMilling(0, metal, 1);
    expect(along(first, sweep)).toBeLessThan(25);
    expect([first.done, first.part]).toEqual([true, 1]);
    const second = createMilling(1, metal, 1);
    expect(second.done).toBe(false);
    expect(along(second, ring(CUTTER.around + 0.1), 2)).toBeLessThan(60);
    expect([second.flaws, second.part, second.done]).toEqual([0, 1, true]);
    const third = createMilling(2, metal, 1);
    drill(third);
    expect([third.done, third.milled.ports.every(Boolean)]).toEqual([true, true]);
    expect(MILLING).toHaveLength(3);
  });

  it('nothing is cut with the cutter lifted, and no port off its mark', () => {
    const metal = newBillet();
    const hand = createMilling(0, metal, 1);
    for (const at of sweep) for (let i = 0; i < 30; i++) {
      hand.aim(at, false);
      hand.tick(DT);
    }
    expect(milledText(metal)).toBe(milledText(newBillet()));
    const third = createMilling(2, milledTo(2), 1);
    for (let i = 0; i < 200; i++) {
      third.aim([32, 20], true);
      third.tick(DT);
    }
    expect(third.part).toBe(0);
    // (Let go before it is through, it begins anew.)
    const [{ at }] = PORTS;
    for (const down of [true, false, true]) for (let i = 0; i < (PORT_S / DT) * 0.7; i++) {
      third.aim(at, down);
      third.tick(DT);
    }
    expect(third.part).toBe(0);
  });

  it('who cuts into a valve welds that up, and a steady hand hardly does', () => {
    const into = (slip: number): MillingHand => {
      const hand = createMilling(1, milledTo(1), slip);
      along(hand, ring(CUTTER.around + 0.1), 2);
      along(hand, [[31, 20], [29, 20]], 5);
      hand.aim([26, 20], true);
      for (let i = 0; i < 60; i++) hand.tick(DT);
      return hand;
    };
    const slipped = into(1);
    expect([slipped.done, slipped.flaws > 0]).toEqual([false, true]);
    slipped.weld();
    expect([slipped.done, slipped.flaws]).toEqual([true, 0]);
    expect(into(0.1).flaws).toBe(0);
  });
});

describe('as text', () => {
  it('it is the same metal again, and nonsense is the metal before that step', () => {
    for (const steps of [0, 1, 2, 3]) expect(readMilled(milledText(milledTo(steps)), 0)).toEqual(milledTo(steps));
    for (const text of ['', 'z', 'z'.repeat(milledText(newBillet()).length)]) expect(readMilled(text, 2)).toEqual(milledTo(2));
    const { cells } = milledTo(2);
    expect([cells.includes(FLAT), cells.includes(GONE)]).toEqual([true, true]);
    expect(milledText(newBillet()).length).toBeLessThan(1000);
  });
});
