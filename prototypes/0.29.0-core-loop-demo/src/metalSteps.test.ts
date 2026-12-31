// metalSteps.ts: every part of metal has its steps, and they can all be done by hand.

import { expect, it } from 'vitest';
import { PARTS, asMetalStage, isMetalPart } from './machining';
import { handFor, metalBefore, stepWords } from './metalSteps';

it.each(PARTS.map(({ part }) => part))('a %s has its steps, each of them begins where the one before it ends, and is kept as text', (part) => {
  const steps = stepWords(part);
  expect(steps.length).toBeGreaterThan(1);
  steps.forEach(({ name, how }, step) => {
    expect([/^[A-Z ]+$/.test(name), how.endsWith('.')]).toEqual([true, true]);
    const metal = metalBefore(part, step);
    expect(asMetalStage({ step, metal, pipes: 0 }).metal).toBe(metal);
    const hand = handFor(part, step, metal, 1);
    expect([hand.done, hand.flaws, hand.metal()]).toEqual([false, 0, metal]);
    // (And without a word of it, it is the same.)
    expect(handFor(part, step, '', 1).metal()).toBe(metal);
    hand.aim([1, 1], false);
    hand.tick(0.01);
  });
  expect(isMetalPart(part)).toBe(true);
});
