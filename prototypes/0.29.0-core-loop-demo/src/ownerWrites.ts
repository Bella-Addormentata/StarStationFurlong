/**
 * 🏘️ The writes that made the owner of a room who it is, by names, so that two of
 * them can be told apart by age without the room at hand: the list of the player's
 * modules goes by them (myModules.ts), and their computers may never have a copy
 * of the room at the same time.
 *
 * A name has the numbers of the writers of all the writes that this one was made on
 * top of, the first one first, and its own. Every copy that has the write has
 * those, so each names it alike. Which of two counts where the copies come together
 * is Yjs's own order: a write counts over the one it was made on top of, and of two
 * made apart from each other the one by the higher number does, with all that was
 * made on top of it.
 */
import * as Y from 'yjs';

/** A writer's number, of up to 53 bits (firstVisit.ts), in so many characters. */
const WRITER = 11;
/** Somebody in the room can write its owner without end. So a name has the last
 *  writers only, and says of the ones before how many they were. */
const WRITERS_MAX = 32;
/** What that number begins with; no writer's does. */
const LEFT_OUT = 'z';

/** The name of the write that made the owner of the room `doc` who it is. */
export function ownerWrite(doc: Y.Doc): string | undefined {
  const last = (doc.getMap('roomInfo') as unknown as { _map?: Map<string, Y.Item> })._map?.get('owner');
  const writers: string[] = []; // the last one first
  let writes = 0;
  for (let id = last?.lastId ?? null; id; ) {
    const { id: first, origin } = Y.getItem(doc.store, id); // it can be several in a row by one writer
    writes += id.clock - first.clock + 1;
    while (writers.length < Math.min(writes, WRITERS_MAX)) writers.push(first.client.toString(36).padStart(WRITER, '0'));
    id = origin;
  }
  if (writes > WRITERS_MAX) writers.push(LEFT_OUT + (writes - WRITERS_MAX).toString(36).padStart(WRITER - 1, '0'));
  return writers.reverse().join('') || undefined;
}

/** How many writers a name leaves out, and the others. */
function writersOf(name: string): { leftOut: number; writers: string } {
  if (!name.startsWith(LEFT_OUT)) return { leftOut: 0, writers: name };
  return { leftOut: parseInt(name.slice(LEFT_OUT.length, WRITER), 36), writers: name.slice(WRITER) };
}

/** Which of two writes counts over the other in the room, by their names: above 0
 *  for `a`, below 0 for `b`, and 0 where they are the same one. The first writer
 *  that differs decides, as far back as both names go: that is right for copies of
 *  the room that parted no more than 32 changes of owner ago. */
export function compareWrites(a: string, b: string): number {
  const [ofA, ofB] = [a, b].map(writersOf);
  const from = Math.max(ofA.leftOut, ofB.leftOut);
  const [inA, inB] = [ofA, ofB].map(({ leftOut, writers }) => writers.slice((from - leftOut) * WRITER));
  return inA > inB ? 1 : inA < inB ? -1 : 0;
}
