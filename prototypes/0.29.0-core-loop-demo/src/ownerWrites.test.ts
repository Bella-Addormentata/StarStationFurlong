/**
 * 🏘️ The writes of a room's owner, by names (ownerWrites.ts): every copy of the
 * room names them alike, and of two the later one is that of the owner who stays
 * once the copies come together.
 */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { compareWrites, ownerWrite } from './ownerWrites';

const setOwner = (doc: Y.Doc, who: string): void => void doc.getMap('roomInfo').set('owner', who);
const ownerOf = (doc: Y.Doc): unknown => doc.getMap('roomInfo').get('owner');
const together = (...copies: readonly Y.Doc[]): Y.Doc => {
  const room = new Y.Doc();
  for (const copy of copies) Y.applyUpdate(room, Y.encodeStateAsUpdate(copy));
  return room;
};
/** Does `copy` have the last change of owner that `another` has? */
function heardOf(copy: Y.Doc, another: Y.Doc): boolean {
  const last = (another.getMap('roomInfo') as unknown as { _map: Map<string, Y.Item> })._map.get('owner');
  return !last || Y.getState(copy.store, last.id.client) > last.id.clock;
}
/** A room whose owner changed so many times, now by one computer, now by another. */
function roomAfter(changes: number): Y.Doc {
  const room = new Y.Doc();
  for (let i = 0; i < changes; i++) {
    room.clientID = 1 + ((i * 7) % 5);
    setOwner(room, `owner ${i}`);
  }
  return room;
}

describe('the write that made a room’s owner who it is', () => {
  it('has the same name in every copy of the room, whichever way it got there', () => {
    const room = new Y.Doc();
    const [step, late] = [new Y.Doc(), new Y.Doc()];
    const guests = [room, new Y.Doc()];
    const updates: Uint8Array[] = [];
    // Several by one computer in a row, some with other things in between, and by
    // another one.
    for (const [by, who] of [[0, 'me'], [0, 'kim'], [0, 'max'], [1, 'me'], [0, 'kim'], [0, 'me']] as const) {
      const doc = guests[by];
      if (updates.length > 3) doc.getMap('roomInfo').set('name', `of ${who}`);
      setOwner(doc, who);
      const update = Y.encodeStateAsUpdate(doc, Y.encodeStateVector(guests[1 - by]));
      updates.push(update);
      for (const copy of [guests[1 - by], step]) Y.applyUpdate(copy, update);
    }
    Y.applyUpdate(late, Y.mergeUpdates([...updates].reverse()));
    const copies = [...guests, together(room), step, late, together(together(late))];
    const [one, other] = guests.map((doc) => doc.clientID.toString(36).padStart(11, '0'));
    expect(new Set(copies.map(ownerWrite))).toEqual(new Set([[one, one, one, other, one, one].join('')]));
    expect(ownerWrite(new Y.Doc())).toBeUndefined();
  });

  it('comes after all the ones before, and its name never gets longer than so', () => {
    let before = '';
    for (let changes = 1; changes <= 200; changes++) {
      const name = ownerWrite(roomAfter(changes))!;
      expect([compareWrites(name, before), compareWrites(before, name), compareWrites(name, name), name.length <= 33 * 11], `${changes}`).toEqual([1, -1, 0, true]);
      before = name;
    }
  });
});

describe('of two that did not hear of each other', () => {
  it('the one by the higher writer comes after the other, whatever came on top of that, and however often the room changed hands before', () => {
    for (const before of [0, 1, 20, 30, 31, 32, 33, 40, 100]) {
      const room = roomAfter(before);
      const [one, other] = [together(room), together(room)];
      [one.clientID, other.clientID] = [9, 7];
      setOwner(one, 'kim');
      for (const who of ['me', 'max', 'me']) setOwner(other, who);
      expect(ownerOf(together(one, other))).toBe('kim');
      expect(ownerWrite(together(one, other))).toBe(ownerWrite(one));
      const names = [one, other].map((copy) => ownerWrite(copy)!);
      expect([compareWrites(names[0], names[1]), compareWrites(names[1], names[0])], `after ${before}`).toEqual([1, -1]);
    }
  });

  it('the later one is always that of the owner who stays, whoever heard of what', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const any = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)];
    for (const before of [0, 15, 28, 45]) {
      const room = roomAfter(before);
      let apart = 0;
      for (let round = 0; round < 40; round++) {
        const copies = Array.from({ length: 4 }, () => together(room));
        for (const doc of copies) doc.clientID = Math.floor(random() * 2 ** (random() < 0.3 ? 53 : 32)); // one like a first visit's too
        for (let step = 0; step < 20; step++) {
          const [one, another] = [any(copies), any(copies)];
          if (random() < 0.4) setOwner(one, `${step}`);
          else Y.applyUpdate(one, Y.encodeStateAsUpdate(another));
        }
        const nameOf = (doc: Y.Doc): string => ownerWrite(doc) ?? '';
        for (const some of [copies.slice(0, 2), copies.slice(1, 4), copies]) {
          const [stays, ...others] = [...some].sort((a, b) => compareWrites(nameOf(b), nameOf(a)));
          const all = together(...some);
          expect([ownerWrite(all), ownerOf(all)]).toEqual([ownerWrite(stays), ownerOf(stays)]);
          apart += others.filter((copy) => !heardOf(stays, copy)).length;
        }
      }
      expect(apart, `after ${before}`).toBeGreaterThan(30);
    }
  });
});
