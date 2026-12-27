/**
 * 🪃 The way back (wayBack.ts): to where the player came from, but out of a ship to where it is.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addressBehind, type WayBack, type WayOut } from './wayBack';

const seedOf = (roomId: string, more: object = {}): string => btoa(JSON.stringify({ roomId, ...more }));
const HOME = seedOf('home', { wtUrl: 'https://mine' });
const back: WayBack = { roomId: 'hall', doorId: 'west', seed: HOME };
const out = (over: Partial<WayOut> = {}): WayOut => ({ roomId: 'hall', doorId: 'west', seed: seedOf('stranger'), isDock: false, ...over });

describe('the way back', () => {
  it('leads to where the player came from, whoever the door was linked to first', () => {
    expect(addressBehind(out(), back)).toBe(HOME);
  });

  it('counts only for the room and the door that they came in by', () => {
    expect(addressBehind(out({ doorId: 'east' }), back)).toBe(seedOf('stranger'));
    expect(addressBehind(out({ roomId: 'home' }), back)).toBe(seedOf('stranger'));
    expect(addressBehind(out(), null)).toBe(seedOf('stranger'));
    // Nobody is in a room yet.
    expect(addressBehind(out({ roomId: null }), null)).toBe(seedOf('stranger'));
  });

  it('is not what a ship that has docked elsewhere since leads to', () => {
    const ship = { ...back, roomId: 'ship' };
    expect(addressBehind(out({ roomId: 'ship', seed: seedOf('far-station'), isDock: true }), ship)).toBe(seedOf('far-station'));
    // Still there, or there again: by the address that they came with.
    expect(addressBehind(out({ roomId: 'ship', seed: seedOf('home'), isDock: true }), ship)).toBe(HOME);
  });

  it('is what a walk through a door in main.ts goes by', () => {
    const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
    const walk = main.slice(main.indexOf('async function transitTo('), main.indexOf('async function accessBeamTransport('));
    expect(walk).toMatch(/const behind = addressBehind\(\s*\{ roomId: depRoomId, doorId: departureDoorId, seed: seedString, isDock: depTransient === true \|\| depDock\.isDock \},\s*wayBack,/);
    expect(walk).toContain('await performRoomSwap(behind, {');
    expect(walk).toMatch(/wayBack = \{\s*roomId: arrivalRoomId,\s*doorId: arrivalDoorId,\s*seed: depAddress,/);
  });
});
