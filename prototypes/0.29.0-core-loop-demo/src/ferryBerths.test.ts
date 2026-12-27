/**
 * 🚏📇 The notes of the ferries that a room's gates know (ferryBerths.ts).
 */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { MAX_DEPARTURE_FERRIES } from './departuresDoc';
import { buildDoorTombstone } from './doorsDoc';
import { ferryBerthIn, noteFerryBerth } from './ferryBerths';

const seedOf = (roomId: string): string => btoa(JSON.stringify({ roomId }));
const dock = (ship: string, undockedAt = 5) => buildDoorTombstone(seedOf(ship), { farDoor: 'west', farWall: 'x-', farLateral: 1, undockedAt });

describe('the ferries that a room knows', () => {
  it('are each kept by the last dock here', () => {
    const doc = new Y.Doc();
    expect(ferryBerthIn(doc, 'ferry')).toBeUndefined();
    noteFerryBerth(doc, 'ferry', dock('ferry'), () => true);
    noteFerryBerth(doc, 'other', dock('other'), () => true);
    expect(ferryBerthIn(doc, 'ferry')).toEqual(dock('ferry'));
    noteFerryBerth(doc, 'ferry', dock('ferry', 9), () => true);
    expect([ferryBerthIn(doc, 'ferry'), ferryBerthIn(doc, 'other')]).toEqual([dock('ferry', 9), dock('other')]);
  });

  it('make room for a new one once they no longer call here', () => {
    const doc = new Y.Doc();
    const ids = Array.from({ length: MAX_DEPARTURE_FERRIES }, (_, i) => `ferry-${i}`);
    for (const id of ids) noteFerryBerth(doc, id, dock(id), () => false);
    expect(ids.filter((id) => ferryBerthIn(doc, id))).toEqual(ids);
    // One that is noted already is no new one.
    noteFerryBerth(doc, ids[0], dock(ids[0], 9), () => false);
    expect(ids.filter((id) => ferryBerthIn(doc, id))).toEqual(ids);
    noteFerryBerth(doc, 'new', dock('new'), (id) => id === ids[3]);
    expect([...ids, 'new'].filter((id) => ferryBerthIn(doc, id))).toEqual([ids[3], 'new']);
  });

  it('are nothing that a peer made up', () => {
    const doc = new Y.Doc();
    const notes = doc.getMap('ferryBerths');
    for (const junk of [7, null, {}, buildDoorTombstone(seedOf('ferry')), { paired: true, connectedRoomAddress: seedOf('ferry') }]) {
      notes.set('ferry', junk);
      expect(ferryBerthIn(doc, 'ferry')).toBeUndefined();
    }
  });
});
