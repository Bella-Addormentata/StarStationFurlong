/**
 * 🚪 The airlock of a room (airlockHere.ts), and its hatch on the hull (hatchOutside.ts): the smallest module alone, with nobody in it who
 * has no suit on.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const mine = vi.hoisted(() => ({ suit: null as string | null, short: false, here: true }));
vi.mock('./suitsHere', () => ({ suitOn: () => mine.suit }));
vi.mock('./powerState', () => ({ lowPower: () => mine.short }));

import { doorsLocked, isHatchOpen, letAirIn, lockHere, pumpOut, setSuitless, tendAirlock, whyNotPumped } from './airlockHere';
import { FULL } from './airlock';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFloorPlan, writeRoomDims } from './floorPlanDoc';
import { FURNITURE, type FurnitureItem } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { DOOR_AT, PLATE_OUT } from './hatchBuild';
import { hatchPose, hatches, hatchesOutside, tendHatchesOutside } from './hatchOutside';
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

it('opens once all of the air is out, with the inner doors locked, and lets it in again', () => {
  expect([pumpOut(T), doorsLocked(T), isHatchOpen(T)]).toEqual([null, false, false]);
  expect([doorsLocked(T + 2000), isHatchOpen(T + 19_000), isHatchOpen(T + 20_000)]).toEqual([true, false, true]);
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
  expect([pumpOut(T), hatchNow('hatch').works]).toEqual(['vat', false]);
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
  expect([tendAirlock(T + 6000), lockHere()]).toEqual([['Bo'], { to: 'air', at: T + 6000, from: 0.7 }]);
  expect(tendAirlock(T + 7000)).toBeNull();
});

it('is on the hull where it is in the room, its door behind its door, on every wall', () => {
  for (const [pos, rot, out] of [[{ x: 0.5, z: -3 }, 0, [0, -1]], [{ x: 0.5, z: 3 }, 2, [0, 1]], [{ x: -3, z: 0.5 }, 1, [-1, 0]], [{ x: 3, z: 0.5 }, 3, [1, 0]]] as const) {
    const [pose, turned] = [hatchPose({ pos, rot }), rot * (Math.PI / 2)];
    // Which way it looks, as three.js turns a group about y.
    expect([Math.sin(pose.rotY), Math.cos(pose.rotY)]).toEqual([expect.closeTo(out[0], 6), expect.closeTo(out[1], 6)]);
    const inside = [pos.x + DOOR_AT[0] * Math.cos(turned), pos.z - DOOR_AT[0] * Math.sin(turned)];
    const outside = [pose.x + DOOR_AT[0] * Math.cos(pose.rotY), pose.z - DOOR_AT[0] * Math.sin(pose.rotY)];
    expect(outside[0] - out[0] * PLATE_OUT).toBeCloseTo(inside[0], 5);
    expect(outside[1] - out[1] * PLATE_OUT).toBeCloseTo(inside[1], 5);
  }
});

it('shows on the hull whether it is open', () => {
  FURNITURE.push(hatch);
  expect(hatches()).toContain(hatch);
  const { side } = hatchPose(hatch);
  expect(hatchesOutside(side)).toHaveLength(0);
  const [group] = hatchesOutside();
  const show = vi.fn();
  group.userData.showOpen = show;
  const view = { children: [group] } as unknown as Parameters<typeof tendHatchesOutside>[0];
  tendHatchesOutside(view);
  expect(show).toHaveBeenLastCalledWith(false);
  pumpOut(Date.now() - 25_000);
  tendHatchesOutside(view);
  expect(show).toHaveBeenLastCalledWith(true);
  FURNITURE.splice(FURNITURE.indexOf(hatch), 1);
});
