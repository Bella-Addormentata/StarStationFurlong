/**
 * 📐 Places in a room whose measure has moved.
 *
 * A room is measured from the middle of its module. A module made longer or
 * shorter at one end has its middle somewhere else (moduleLength.ts), and what
 * did not move at all gets new numbers: what the docs hold in one go, what a
 * running game has in mind with World.followRoomShift.
 */

import { Vector3 } from 'three';
import type { DeviceTarget } from './devices';
import type { Seat } from './seats';

export type RoomShift = { x: number; z: number };

/** A coordinate moved by whole metres, without the last digits of a sum, and
 *  without a minus on zero. */
export const movedBy = (v: number, by: number): number => Math.round((v + by) * 1e6) / 1e6 || 0;

/** Anything with a place in the room; the rest of it stays. */
export const movedSpot = <T extends { x: number; z: number }>(at: T, by: RoomShift): T =>
  ({ ...at, x: movedBy(at.x, by.x), z: movedBy(at.z, by.z) });

const movedPoint = (at: Vector3, by: RoomShift): Vector3 => new Vector3(at.x + by.x, at.y, at.z + by.z);

/** A seat somebody is in, or on the way to. */
export function movedSeat(seat: Seat, by: RoomShift): Seat {
  const { x0, z0, x1, z1 } = seat.clickBox;
  return {
    ...seat,
    clickBox: { x0: movedBy(x0, by.x), z0: movedBy(z0, by.z), x1: movedBy(x1, by.x), z1: movedBy(z1, by.z) },
    front: movedSpot(seat.front, by),
    path: seat.path?.map((at) => movedSpot(at, by)),
    sit: movedSpot(seat.sit, by),
  };
}

/** A device somebody is at, or on the way to. */
export function movedDevice(device: DeviceTarget, by: RoomShift): DeviceTarget {
  return { ...device, front: movedSpot(device.front, by), eye: movedPoint(device.eye, by), anchor: movedPoint(device.anchor, by) };
}
