// turning.ts: what a LATHE does to the metal, step by step, with a hand that follows the line, and with one that doesn't.

import { describe, expect, it } from 'vitest';
import { slipOf } from './machining';
import { NO_TOOLS } from './tools';
import { LONG, OVER, PLACES, TURNING, UNDER, createTurning, newBlock, placeAt, readTurned, turnedText, turnedTo, type TurnedPart, type Turned, type TurningHand } from './turning';

const DT = 1 / 60;
const parts = Object.keys(TURNING) as TurnedPart[];

/** A hand that takes the tool down in passes, and along the line in the end, `off` by so much. How long that took, s. */
function follow(hand: TurningHand, part: TurnedPart, no: number, off = (_: number): number => 0): number {
  const { does, line, from } = TURNING[part][no];
  const inside = does === 'bore';
  let time = 0;
  for (let pass = 0; pass < 30 && !hand.done && hand.flaws === 0; pass++) {
    const spare = Math.max(0, 0.6 - pass * 0.12);
    let x = LONG + 0.1;
    for (let guard = 0; x > from - 0.03 && guard < 4000; guard++) {
      const at = Math.max(0, x);
      const over = line(at) + (inside ? -spare : spare) + off(at);
      hand.aim([at, over], true);
      hand.tick(DT);
      time += DT;
      if (Math.hypot(hand.tool.at[0] - at, hand.tool.at[1] - Math.max(0, over)) < 0.02) x -= 0.02;
    }
    hand.aim([LONG + 0.1, inside ? 0 : 1.2], false);
    for (let i = 0; i < 60; i++) hand.tick(DT);
  }
  return time;
}
/** …and one that drills, and pulls the drill out whenever chips jam it. How often that was. */
function drill(hand: TurningHand): number {
  let clears = 0;
  for (let i = 0; i < 6000 && !hand.done; i++) {
    const jammed = hand.says === 'chips';
    hand.aim([jammed ? LONG + 0.2 : -0.1, 0], true);
    hand.tick(DT);
    if (jammed && hand.says === null) clears++;
  }
  return clears;
}

describe('the steps of each part', () => {
  it('leave a wall everywhere, and a hole through a nozzle', () => {
    for (const part of parts) {
      const { out, hole } = turnedTo(part, TURNING[part].length);
      for (let i = 0; i < PLACES; i++) expect(out[i] - hole[i], `${part} ${i}`).toBeGreaterThan(0.08);
      expect(hole[0] > 0).toBe(part !== 'cylinder');
      expect(hole[PLACES - 1]).toBeGreaterThan(0);
    }
    // The end of a cylinder is a neck.
    const { out } = turnedTo('cylinder', 4);
    expect([out[0] > 0.8, out[PLACES - 1] < 0.3]).toEqual([true, true]);
  });

  it('are words for the player', () => {
    for (const part of parts) for (const { name, how } of TURNING[part]) expect([/^[A-Z ]+$/.test(name), how.length > 20]).toEqual([true, true]);
  });
});

describe('by hand', () => {
  it('each step is done by following the line, in less than a minute', () => {
    for (const part of parts) {
      TURNING[part].forEach(({ does }, no) => {
        const metal = turnedTo(part, no);
        const hand = createTurning(part, no, metal, 1);
        expect([part, no, hand.done, hand.flaws]).toEqual([part, no, false, 0]);
        if (does === 'drill') expect(drill(hand)).toBeGreaterThanOrEqual(no === 3 ? 0 : 1);
        else expect(follow(hand, part, no)).toBeLessThan(60);
        expect([part, no, hand.done, hand.flaws, hand.part]).toEqual([part, no, true, 0, 1]);
      });
    }
  });

  it('all of it one after the other, out of a new block, comes out as it should be', () => {
    for (const part of parts) {
      const metal = newBlock();
      TURNING[part].forEach(({ does }, no) => {
        const hand = createTurning(part, no, metal, 1);
        if (does === 'drill') drill(hand); else follow(hand, part, no);
        expect([part, no, hand.done]).toEqual([part, no, true]);
      });
      const { out, hole } = turnedTo(part, TURNING[part].length);
      for (let i = 0; i < PLACES; i++) {
        expect(Math.abs(metal.out[i] - out[i]), `${part} out ${i}`).toBeLessThan(0.12);
        expect(metal.out[i] - metal.hole[i], `${part} wall ${i}`).toBeGreaterThan(0.03);
        if (part !== 'cylinder') expect(Math.abs(metal.hole[i] - hole[i]), `${part} hole ${i}`).toBeLessThan(0.12);
      }
    }
  });

  it('the deeper the cut, the slower it goes, and an engine bell takes longer', () => {
    const passes = (part: TurnedPart, deep: number): number => {
      const hand = createTurning(part, 0, newBlock(), 1);
      let time = 0;
      hand.aim([LONG + 0.05, 1 - deep], false);
      for (let i = 0; i < 30; i++) hand.tick(DT);
      while (hand.tool.at[0] > 1.4 && time < 60) {
        hand.aim([1.39, 1 - deep], true);
        hand.tick(DT);
        time += DT;
      }
      return time;
    };
    expect(passes('nozzle', 0.05)).toBeLessThan(1.5);
    expect(passes('nozzle', 0.3)).toBeGreaterThan(2 * passes('nozzle', 0.1));
    expect(passes('bell', 0.3)).toBeGreaterThan(1.4 * passes('nozzle', 0.3));
  });

  it('nothing is cut with the tool lifted, however it goes', () => {
    for (const [part, no] of [['nozzle', 0], ['nozzle', 2], ['cylinder', 2]] as const) {
      const metal = turnedTo(part, no);
      const was = turnedText(metal);
      const hand = createTurning(part, no, metal, 1);
      for (let i = 0; i < 400; i++) {
        hand.aim([1.3 + 1.3 * Math.sin(i / 9), 0.6 + 0.6 * Math.cos(i / 5)], false);
        hand.tick(DT);
      }
      expect(turnedText(metal)).toBe(was);
    }
  });

  it('the last bit of it goes by itself, but not what is seen', () => {
    // (The rim of the bell inside, which is easy to miss with the hand.)
    for (const [short, done] of [[0.03, true], [0.25, false]] as const) {
      const hand = createTurning('bell', 2, turnedTo('bell', 2), 1);
      follow(hand, 'bell', 2, (x) => (x > LONG - short ? -0.3 : 0));
      expect([short, hand.done, hand.flaws]).toEqual([short, done, 0]);
    }
  });

  it('who cuts too deep welds that up, and cuts it again', () => {
    const metal = newBlock();
    const hand = createTurning('nozzle', 0, metal, 1);
    follow(hand, 'nozzle', 0, (x) => (Math.abs(x - 1.2) < 0.1 ? -0.12 : 0));
    expect([hand.done, hand.flaws > 0]).toEqual([false, true]);
    hand.weld();
    expect([hand.done, hand.flaws]).toEqual([false, 0]);
    follow(hand, 'nozzle', 0);
    expect(hand.done).toBe(true);
  });

  it('a master’s hand slips a tenth as far as a beginner’s', () => {
    const deep = (level: number): number => {
      const metal = newBlock();
      const hand = createTurning('nozzle', 0, metal, slipOf(level, NO_TOOLS));
      for (let i = 0; i < 1200; i++) {
        hand.aim([1.2, TURNING.nozzle[0].line(1.2) - 0.2], true);
        hand.tick(DT);
      }
      const i = Math.round(1.2 / placeAt(1));
      return TURNING.nozzle[0].line(1.2) - metal.out[i];
    };
    expect([deep(0), deep(50), deep(100)].map((n) => Math.round(n * 100) / 100)).toEqual([0.2, 0.11, 0.02]);
    expect(0.02).toBeLessThan(UNDER);
    expect(OVER).toBeGreaterThan(0.03);
  });
});

describe('as text', () => {
  it('it is the same metal again, and nonsense is the metal before that step', () => {
    const metal = turnedTo('bell', 2);
    const again: Turned = readTurned(turnedText(metal), 'bell', 2);
    for (let i = 0; i < PLACES; i++) expect([Math.abs(again.out[i] - metal.out[i]) < 0.001, Math.abs(again.hole[i] - metal.hole[i]) < 0.001]).toEqual([true, true]);
    for (const text of ['', 'zz', '!'.repeat(4 * PLACES), 'é'.repeat(4 * PLACES)]) expect(turnedText(readTurned(text, 'nozzle', 1))).toBe(turnedText(turnedTo('nozzle', 1)));
    expect(turnedText(metal).length).toBeLessThan(500);
  });
});
