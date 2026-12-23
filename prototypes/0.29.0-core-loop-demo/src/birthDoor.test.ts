/** 🚪 The one door a new module gets, also where somebody was in it before its
 *  maker (doorsDoc.ts hangBirthDoor). */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bindDoorLayoutDoc, readAllDoorLayout, subscribeDoorLayout } from './doorLayoutDoc';
import { bindDoorsDoc, hangBirthDoor, readAllDoors, reapOrphanPairings, writeDoorPairing } from './doorsDoc';

const HOME = 'ssf://room#room=home-1';
/** The way home, as the game of whoever came in first wrote it. */
const wayHome = {
  segments: [{ kind: 'ext' as const, bays: 2 }], farDoor: 'east', farWall: 'x+' as const, farLateral: 6, farYawDeg: 0 as const, transient: true, dockedAt: 7,
};

let doc: Y.Doc;
beforeEach(() => {
  doc = new Y.Doc();
  bindDoorsDoc(doc);
  bindDoorLayoutDoc(doc);
});

describe('the door a new module is born with', () => {
  it('is the one that was picked, and leads nowhere yet', () => {
    hangBirthDoor('y-', 2, 'd:birth');
    expect([...readAllDoorLayout().values()]).toMatchObject([{ id: 'd:birth', wall: 'y-', lateral: 2, placed: true }]);
    expect(readAllDoors().size).toBe(0);
  });

  it.each([false, true])('leads back where somebody came from who was there before its maker (on screen: %s)', (onScreen) => {
    // Without a door of its own the module was drawn with four, and they came in by one.
    writeDoorPairing('north', HOME, wayHome);
    const wayBack = readAllDoors().get('north');
    expect(wayBack).toMatchObject({ connectedRoomAddress: HOME, farDoor: 'east', farLateral: 6, dockedAt: 7 });
    // On screen, the pairing of a door that is gone goes too (world.ts reconcileDoorLayout).
    if (onScreen) subscribeDoorLayout(() => void reapOrphanPairings(new Set(readAllDoorLayout().keys())));
    let updates = 0;
    doc.on('update', () => updates++);
    hangBirthDoor('y-', 0, 'd:birth');
    expect([...readAllDoorLayout().keys()]).toEqual(['d:birth']);
    expect(Object.fromEntries(readAllDoors())).toEqual({ 'd:birth': wayBack });
    expect(updates).toBe(1); // nobody sees the one without the other
  });
});
