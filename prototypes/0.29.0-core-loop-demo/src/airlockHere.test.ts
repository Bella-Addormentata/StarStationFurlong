/**
 * 🚪 The airlock of a room (airlockHere.ts), and its hatch on the hull (hatchOutside.ts): the smallest module alone, with nobody in it who
 * has no suit on.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const mine = vi.hoisted(() => ({ suit: null as string | null, short: false, here: true }));
vi.mock('./suitsHere', () => ({ suitOn: () => mine.suit }));
vi.mock('./powerState', () => ({ lowPower: () => mine.short }));

import { doorsLocked, isHatchOpen, letAirIn, lockHere, pumpOut, setHatch, setOutside, setSuitless, tendAirlock, whyNotPumped } from './airlockHere';
import { FULL } from './airlock';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFloorPlan, writeRoomDims } from './floorPlanDoc';
import { bindDoorLayoutDoc, seedDoorLayoutSingle } from './doorLayoutDoc';
import { FURNITURE, type FurnitureItem, type Rot } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { DOOR_AT, hatchDeskOf } from './hatchBuild';
import { hatchesOutside, tendHatchesOutside } from './hatchOutside';
import { hatchSpot, hatches } from './hatchSpot';
import { hatchNow } from './hatchState';
import { bindSuitDoc } from './suitDoc';

const T = 1_800_000_000_000;
const bare = vi.fn((): string[] => []);
const hatch: FurnitureItem = { id: 'hatch', kind: 'airlock-hatch', pos: { x: 0, z: -3 }, rot: 0, movable: true };
beforeEach(() => {
  Object.assign(mine, { suit: 'stand', short: false, here: true });
  bare.mockReturnValue([]);
  setSuitless(bare);
  setRoomStateArrivedCheck(() => mine.here);
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindFloorPlan(doc);
  bindSuitDoc(doc);
  writeRoomDims(1, 1);
  writeFurnitureItem(hatch);
});

/** Whether the hatch is open after they pulled the lever then. */
const pulled = (open: boolean, at: number): boolean => { setHatch(open, at); return isHatchOpen(at); };
it('opens by its lever once all of the air is out, with the inner doors locked, and lets it in again', () => {
  expect([pumpOut(T), doorsLocked(T), pulled(true, T)]).toEqual([null, false, false]);
  expect([doorsLocked(T + 2000), pulled(true, T + 19_000), isHatchOpen(T + 21_000), pulled(true, T + 21_000)]).toEqual([true, false, false, true]);
  expect([pulled(false, T + 25_000), pulled(true, T + 26_000)]).toEqual([false, true]);
  // Without any power, too.
  mine.short = true;
  letAirIn(T + 30_000);
  expect([isHatchOpen(T + 30_100), doorsLocked(T + 35_000), doorsLocked(T + 40_000)]).toEqual([false, true, false]);
  expect(whyNotPumped()).toBe('power');
});

it('stays full in a big module, with a CLONE VAT, or with somebody who has no suit on', () => {
  bare.mockReturnValue(['Bo']);
  mine.suit = null;
  expect(pumpOut(T)).toEqual({ without: ['', 'Bo'] });
  mine.suit = 'stand';
  expect(pumpOut(T)).toEqual({ without: ['Bo'] });
  bare.mockReturnValue([]);
  writeFurnitureItem({ id: 'vat', kind: 'clone-vat', pos: { x: 1, z: 1 }, rot: 0, movable: true });
  expect([pumpOut(T), hatchNow('hatch').never]).toEqual(['vat', 'vat']);
  writeRoomDims(2, 1);
  expect(pumpOut(T)).toBe('big');
  mine.here = false;
  writeRoomDims(1, 1);
  expect(lockHere()).toEqual(FULL);
});

it('fills by itself as soon as somebody is in there without a suit, and then alone', () => {
  pumpOut(T);
  expect([tendAirlock(T + 5000), lockHere().to]).toEqual([null, 'space']);
  bare.mockReturnValue(['Bo']);
  // (Not by a game that has not heard yet what is in the room.)
  mine.here = false;
  expect(tendAirlock(T + 6000)).toBeNull();
  mine.here = true;
  expect([tendAirlock(T + 6000), lockHere()]).toEqual([['Bo'], { to: 'air', at: T + 6000, from: 0.7, open: false }]);
  expect(tendAirlock(T + 7000)).toBeNull();
  // (Its hatch shuts by itself then, too.)
  bare.mockReturnValue([]);
  pumpOut(T + 20_000);
  expect(pulled(true, T + 50_000)).toBe(true);
  bare.mockReturnValue(['Bo']);
  expect([tendAirlock(T + 51_000), isHatchOpen(T + 51_000), doorsLocked(T + 62_000)]).toEqual([['Bo'], false, false]);
});

it('is on the hull where it is in the room, its door behind its door, but on an end of it in the ring there', () => {
  const [north, south] = [[{ x: 0.5, z: -3 }, 0, [0, -1]], [{ x: 0.5, z: 3 }, 2, [0, 1]]] as const;
  const across = ([pos, rot, out]: readonly [{ x: number; z: number }, Rot, readonly [number, number]]): number[] => {
    const [spot, turned] = [hatchSpot({ pos, rot }), rot * (Math.PI / 2)];
    // Which way it looks, as three.js turns a group about y.
    expect([Math.sin(spot.rotY), Math.cos(spot.rotY)]).toEqual([expect.closeTo(out[0], 6), expect.closeTo(out[1], 6)]);
    const inside = [pos.x + DOOR_AT[0] * Math.cos(turned), pos.z - DOOR_AT[0] * Math.sin(turned)];
    const outside = [spot.x + DOOR_AT[0] * Math.cos(spot.rotY), spot.z - DOOR_AT[0] * Math.sin(spot.rotY)];
    // How far out it is, and to the side.
    const [dx, dz] = [outside[0] - inside[0], outside[1] - inside[1]];
    return [dx * out[0] + dz * out[1], dx * out[1] - dz * out[0], spot.y].map((v) => Math.round(v * 100) / 100 + 0);
  };
  bindDoorLayoutDoc(new Y.Doc());
  seedDoorLayoutSingle('y-', 0);
  // (There is a door in the ring at the north end.)
  for (const one of [north, [{ x: -3, z: 0.5 }, 1, [-1, 0]], [{ x: 3, z: 0.5 }, 3, [1, 0]]] as const) expect(across(one)).toEqual([0.01, 0, 0]);
  expect([hatchSpot({ pos: south[0], rot: south[1] }).x, across(south)[0]]).toEqual([0, -0.35]);
  expect(hatchSpot({ pos: south[0], rot: south[1] }).y).toBeGreaterThan(0.5);
});

it('shows on the hull whether it is open, and who is outside, on a screen as well', () => {
  const written: string[] = [];
  const c2d = new Proxy({}, { get: (_, key) => (key === 'fillText' ? (text: string) => { written.push(text); } : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => c2d }) });
  setOutside(() => ['Bo']);
  FURNITURE.push(hatch);
  expect(hatches()).toContain(hatch);
  const { side } = hatchSpot(hatch);
  expect(hatchesOutside(side)).toHaveLength(0);
  const [group] = hatchesOutside();
  const view = { children: [group] } as unknown as Parameters<typeof tendHatchesOutside>[0];
  /** What is painted anew, if anything is. */
  const says = (): string => {
    written.length = 0;
    tendHatchesOutside(view);
    return written.join(' | ');
  };
  expect(written).toEqual(expect.arrayContaining(['100%', 'SHUT', 'OUTSIDE: BO']));
  expect(says()).toBe('');
  pumpOut(Date.now() - 25_000);
  expect(says()).toMatch(/NO AIR.*0%.*LOCKED.*HATCH \| SHUT/);
  setHatch(true);
  expect(says()).toMatch(/OPEN TO SPACE.*HATCH \| OPEN/);
  // (Whoever is at it paints it.)
  hatchDeskOf(group)!.isUsed = true;
  letAirIn(Date.now() - 25_000);
  expect(says()).toBe('');
  hatchDeskOf(group)!.isUsed = false;
  expect(says()).toMatch(/FULL OF AIR/);
  FURNITURE.splice(FURNITURE.indexOf(hatch), 1);
});
