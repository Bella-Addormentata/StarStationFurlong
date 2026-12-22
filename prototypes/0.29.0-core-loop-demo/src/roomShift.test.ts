/** 📐 What a running game has in mind follows its room when the module gets
 *  longer or shorter at one end (World.followRoomShift). */
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { DeviceTarget } from './devices';
import { movedBy, movedDevice, movedSeat, movedSpot } from './roomShift';
import type { Seat } from './seats';

const by = { x: 0, z: -3 };

describe('a room measured from another middle', () => {
  it('leaves no last digits of a sum, and no minus on zero', () => {
    expect(movedBy(0.1, 0.2)).toBe(0.3);
    expect(Object.is(movedBy(3, -3), 0)).toBe(true);
    expect(Object.is(movedBy(-0, 0), 0)).toBe(true);
  });

  it('moves a place, and keeps what else is known of it', () => {
    const at = { x: 1, z: 2, y: 0.4, id: 'lamp' };
    expect(movedSpot(at, by)).toEqual({ x: 1, z: -1, y: 0.4, id: 'lamp' });
    expect(at.z).toBe(2);
  });

  it('keeps whoever sits in their seat', () => {
    const seat: Seat = {
      id: 'hot-tub:0', clickBox: { x0: 1, z0: 2, x1: 2, z1: 3 }, front: { x: 1.5, z: 3.5 },
      path: [{ x: 1.5, y: 0.6, z: 3 }], sit: { x: 1.5, z: 2.5 }, faceAngle: 1, sitY: 0.2, lie: false, swim: true, dive: false, firstPerson: false,
    };
    expect(movedSeat(seat, by)).toEqual({
      ...seat, clickBox: { x0: 1, z0: -1, x1: 2, z1: 0 }, front: { x: 1.5, z: 0.5 }, path: [{ x: 1.5, y: 0.6, z: 0 }], sit: { x: 1.5, z: -0.5 },
    });
    // A plain chair has no way to it.
    expect(movedSeat({ ...seat, path: undefined }, by).path).toBeUndefined();
  });

  it('keeps whoever is at a screen looking at it', () => {
    const lid = () => {};
    const device = {
      id: 'desk', kind: 'terminal', front: { x: 0, z: 4 }, faceAngle: 0, eye: new Vector3(0, 1.5, 4.2), anchor: new Vector3(0, 1.2, 5), prepare: lid,
    } as unknown as DeviceTarget;
    const moved = movedDevice(device, by);
    expect(moved.front).toEqual({ x: 0, z: 1 });
    expect(moved.eye.toArray()).toEqual([0, 1.5, expect.closeTo(1.2)]);
    expect(moved.anchor.toArray()).toEqual([0, 1.2, 2]);
    expect(moved.prepare).toBe(lid);
    // The registry's own record is not touched.
    expect(device.eye.z).toBe(4.2);
  });
});
