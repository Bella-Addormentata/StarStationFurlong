/**
 * 🚏📇 The ferries that a room's gates know: the last dock of each here.
 *
 * With nobody aboard, a gate with AUTO-DOCK docks a ferry only if its room knows how to reach the
 * ferry, and where its port is (gateKeeper.ts). Both stand in the record of its last dock, but a
 * door keeps only that of the ship which was there last. So at a station with one gate, as
 * SSF-WELCOME has, any visitor's ship made the gate forget the ferry, and from then on it flew
 * past whoever waited for it.
 *
 * So the gate keeper notes the dock here as well, as a door that let go of the ferry remembers it
 * (doorsDoc.ts DoorTombstone): under the ship's room id, one for each. Games from before that go
 * by the doors alone.
 *
 * Trust: any peer may write a note, as it may a door's record, and it is read with the same guard.
 *
 * Pinned by ferryBerths.test.ts.
 */

import type * as Y from 'yjs';
import { MAX_DEPARTURE_FERRIES } from './departuresDoc';
import { sanitizeDoorRecord, type DoorTombstone } from './doorsDoc';

const FERRY_BERTHS_MAP = 'ferryBerths';

/** The last dock of this ferry here, or undefined. */
export function ferryBerthIn(doc: Y.Doc, shipRoomId: string): DoorTombstone | undefined {
  const note = sanitizeDoorRecord(doc.getMap(FERRY_BERTHS_MAP).get(shipRoomId));
  return note?.paired === false && note.dock ? note : undefined;
}

/** Notes it. The room keeps as many as its departures list has ferries; once it is full, the ones
 *  that don't call here any more (`calls`) make room. */
export function noteFerryBerth(doc: Y.Doc, shipRoomId: string, dock: DoorTombstone, calls: (shipRoomId: string) => boolean): void {
  const notes = doc.getMap<DoorTombstone>(FERRY_BERTHS_MAP);
  doc.transact(() => {
    if (!notes.has(shipRoomId) && notes.size >= MAX_DEPARTURE_FERRIES) {
      for (const id of [...notes.keys()]) if (!calls(id)) notes.delete(id);
    }
    notes.set(shipRoomId, dock);
  });
}
