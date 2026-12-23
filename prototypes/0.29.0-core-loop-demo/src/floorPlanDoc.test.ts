/**
 * 📐 A room's size: the room's own word where it has one, and until then the
 * size the station list has for it; how far a door slides on a wall of any
 * length.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  DEFAULT_DIMS, bindFloorPlan, doorLateralLimitForWall, isRoomDims, readRoomDims, roomHalfExtents, roomPlanArrived, subscribeFloorPlan, writeRoomDims,
} from './floorPlanDoc';

const LONG = { cols: 2, rows: 4 };
let off: (() => void) | null = null;
afterEach(() => { off?.(); off = null; });

describe("a room's size", () => {
  it('is what the room says, or else the default one', () => {
    const doc = new Y.Doc();
    bindFloorPlan(doc);
    expect(readRoomDims()).toEqual(DEFAULT_DIMS);
    writeRoomDims(2, 4);
    expect(readRoomDims()).toEqual(LONG);
    expect(roomHalfExtents()).toEqual({ halfX: 6, halfZ: 12 });
    doc.getMap('floorPlan').set('dims', { cols: 99, rows: 1 });
    expect(readRoomDims()).toEqual(DEFAULT_DIMS);
    expect([LONG, { cols: 5, rows: 5 }].every(isRoomDims)).toBe(true);
    expect([null, 7, {}, { cols: 2 }, { cols: 0, rows: 2 }, { cols: 2, rows: 6 }, { cols: 1.5, rows: 2 }, { cols: '2', rows: 2 }].filter(isRoomDims)).toEqual([]);
  });

  it('goes by the station list until the room itself arrives', () => {
    const doc = new Y.Doc();
    bindFloorPlan(doc, LONG);
    expect(readRoomDims()).toEqual(LONG);
    let told = 0;
    off = subscribeFloorPlan(() => { told++; });
    // Its state arrives: somebody owns it and never said a size, so it has
    // the default one.
    doc.getMap('roomInfo').set('owner', 'p-1');
    expect(readRoomDims()).toEqual(LONG);
    roomPlanArrived(new Y.Doc());
    expect(readRoomDims()).toEqual(LONG);
    roomPlanArrived(doc);
    expect([readRoomDims(), told > 0]).toEqual([DEFAULT_DIMS, true]);
  });

  it('is as robots built it until its maker owns it and says so', () => {
    const doc = new Y.Doc();
    bindFloorPlan(doc, LONG);
    // A visitor, before its maker was ever inside.
    roomPlanArrived(doc);
    expect(readRoomDims()).toEqual(LONG);
    let seen = readRoomDims();
    off = subscribeFloorPlan(() => { seen = readRoomDims(); });
    // Its maker claims it, with the size it was built in, or without a word.
    doc.transact(() => {
      doc.getMap('roomInfo').set('owner', 'p-1');
      writeRoomDims(2, 3);
    });
    expect(seen).toEqual({ cols: 2, rows: 3 });
    const silent = new Y.Doc();
    bindFloorPlan(silent, LONG);
    roomPlanArrived(silent);
    silent.getMap('roomInfo').set('owner', 'p-1');
    expect(readRoomDims()).toEqual(DEFAULT_DIMS);
  });

  it('is told of with whose doing it was', () => {
    const [mine, theirs] = [new Y.Doc(), new Y.Doc()];
    bindFloorPlan(mine);
    const told: boolean[] = [];
    off = subscribeFloorPlan((own) => { told.push(own); });
    writeRoomDims(2, 3);
    theirs.getMap('floorPlan').set('dims', LONG);
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs));
    expect(told).toEqual([true, false]);
  });

  it('takes no size from the list that is none', () => {
    bindFloorPlan(new Y.Doc(), { cols: 40, rows: 2 });
    expect(readRoomDims()).toEqual(DEFAULT_DIMS);
  });
});

describe('how far a door slides', () => {
  it('is as far as its wall goes, clear of the corners', () => {
    bindFloorPlan(new Y.Doc());
    expect((['x-', 'x+', 'y-', 'y+'] as const).map((w) => doorLateralLimitForWall(w))).toEqual([4, 4, 4, 4]);
    writeRoomDims(2, 4);
    expect([doorLateralLimitForWall('x-'), doorLateralLimitForWall('y+')]).toEqual([10, 4]);
    // On a module of another size than this room.
    const tiny = { halfX: 3, halfZ: 15 };
    expect([doorLateralLimitForWall('x+', tiny), doorLateralLimitForWall('y-', tiny)]).toEqual([13, 1]);
  });
});
