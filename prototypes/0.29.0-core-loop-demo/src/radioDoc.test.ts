// radioDoc.ts: how a game comes by the key to the radio of its station.

import * as Y from 'yjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { radioKeyOf } from './radio';

const [roomKey, madeUp] = ['w', 'm'].map((letter) => btoa(letter.repeat(32)));
const [KEY, WRONG] = [roomKey, madeUp].map((key) => radioKeyOf('room-w', key)!);

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) });

let doc: Y.Doc;
let radio: typeof import('./radioDoc');
async function visit(): Promise<void> {
  vi.resetModules();
  radio = await import('./radioDoc');
  doc = new Y.Doc();
  radio.bindRadioDoc(doc);
}
beforeEach(async () => {
  store.clear();
  await visit();
});

describe('the key to the radio', () => {
  it('is that of the welcome room, where this computer has it', () => {
    doc.getMap('radio').set('room-w', WRONG);
    expect(radio.radioKeyFor({ roomId: 'room-w', sure: roomKey, offered: madeUp }, [])).toBe(KEY);
  });
  it('is what the room says otherwise, or one next door, before what a door said', () => {
    const next = new Y.Doc();
    const at = { roomId: 'room-w', offered: madeUp };
    expect(radio.radioKeyFor({ roomId: 'room-w' }, [next])).toBeNull();
    expect(radio.radioKeyFor(at, [next])).toBe(WRONG);
    next.getMap('radio').set('room-w', KEY);
    expect(radio.radioKeyFor(at, [new Y.Doc(), next])).toBe(KEY);
  });
  it('is kept, for a room that says nothing', async () => {
    doc.getMap('radio').set('room-w', KEY);
    expect(radio.radioKeyFor({ roomId: 'room-w' }, [])).toBe(KEY);
    await visit();
    expect(radio.radioKeyFor({ roomId: 'room-w' }, [])).toBe(KEY);
    expect(radio.radioKeyFor({ roomId: 'room-x' }, [])).toBeNull();
  });
  it('is no nonsense that somebody wrote there', () => {
    for (const said of [7, 'x', { key: KEY }, `${KEY}<b>`]) {
      doc.getMap('radio').set('room-w', said);
      expect(radio.radioKeyFor({ roomId: 'room-w' }, [])).toBeNull();
    }
  });
});

describe('telling the others in the room', () => {
  it('writes it where it is missing, or wrong, but once', () => {
    radio.tellRadioKey({ roomId: 'room-w', offered: madeUp }, WRONG);
    expect(radio.keyIn(doc, 'room-w')).toBe(WRONG);
    radio.bindRadioDoc(doc);
    radio.tellRadioKey({ roomId: 'room-w' }, KEY); // only thought so
    expect(radio.keyIn(doc, 'room-w')).toBe(WRONG);
    radio.tellRadioKey({ roomId: 'room-w', sure: roomKey }, KEY);
    expect(radio.keyIn(doc, 'room-w')).toBe(KEY);
    doc.getMap('radio').set('room-w', WRONG);
    radio.tellRadioKey({ roomId: 'room-w', sure: roomKey }, KEY);
    expect(radio.keyIn(doc, 'room-w')).toBe(WRONG);
  });
  it('lets go of old ones in a ship that has been to many stations', () => {
    for (let i = 0; i < 20; i++) radio.tellRadioKey({ roomId: `room-${i}`, sure: roomKey }, KEY);
    expect(doc.getMap('radio').size).toBe(12);
    expect(radio.keyIn(doc, 'room-19')).toBe(KEY);
  });
});
