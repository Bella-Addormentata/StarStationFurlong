/**
 * 🧊⛽ What ice makes and what REFUEL gives (iceFuel.ts).
 */
import { describe, expect, it } from 'vitest';
import { SITES } from './digSites';
import { FREE_FUEL, FUEL_PER_ICE, fuelAdvice, iceThatFits, refuelsTo } from './iceFuel';
import { TANK_CAPACITY } from './shipDoc';

/** The last moment without ice at the Silent Ring, and the first with it. */
const BEFORE = Date.UTC(2026, 11, 27) - 1;
const NOW = Date.UTC(2026, 11, 27);

describe('REFUEL', () => {
  it('is free up to a small tank, once there is ice to dig', () => {
    expect([0, 100, 600, 9600].map((capacity) => refuelsTo(capacity, NOW))).toEqual([0, 100, 100, 100]);
    expect([0, 100, 600, 9600].map((capacity) => refuelsTo(capacity, BEFORE))).toEqual([0, 100, 600, 9600]);
    expect(FREE_FUEL).toBe(TANK_CAPACITY);
  });

  it('gets a ship to any of the rocks and home again', () => {
    for (const { fuel } of Object.values(SITES)) expect(2 * fuel).toBeLessThanOrEqual(FREE_FUEL);
  });
});

it('only so much ice goes in as the tanks have room for what it makes', () => {
  expect(iceThatFits(100, 600)).toBe(25);
  expect(iceThatFits(100, 600) * FUEL_PER_ICE).toBe(500);
  expect(iceThatFits(581, 600)).toBe(0);
  expect(iceThatFits(580, 600)).toBe(1);
  expect(iceThatFits(600, 600)).toBe(0);
  expect(iceThatFits(600, 100)).toBe(0); // a tank came off
  expect(iceThatFits(0, 0)).toBe(0);
});

it('whoever has too little fuel is told of ice only when they need it', () => {
  expect(fuelAdvice(100, 'REFUEL first.', NOW)).toBe('REFUEL first.');
  expect(fuelAdvice(101, 'REFUEL first.', NOW)).toBe('REFUEL gives 100 at most. For more, put ice into an ELECTROLYSIS MACHINE in this module, and fit FUEL TANKs to hold it.');
  expect(fuelAdvice(3008, 'REFUEL first.', BEFORE)).toBe('REFUEL first.');
});
