/** 🧬 Asking the modules of other vats whether they are ready (vatAsk.ts). */
import { beforeEach, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ASKED_AT_ONCE, VatAsker } from './vatAsk';

const vat = (roomId: string) => ({ roomId, name: '', pass: null });
const words = (roomId: string) => ({ terms: 'paid' as const, stores: { vats: roomId.length, full: 0, ice: 5, co2: 8, hydrogen: 5000 } });
const settled = (): Promise<void> => new Promise((done) => setTimeout(done));

let kept: Map<string, Y.Doc>;
/** The rooms that are being asked, and how each of them answers. */
let calls: Map<string, (doc: Y.Doc | null | Error) => void>;
let closed: string[];
let changes: number;
let asker: VatAsker;

beforeEach(() => {
  kept = new Map();
  calls = new Map();
  closed = [];
  changes = 0;
  asker = new VatAsker({
    kept: (roomId) => kept.get(roomId),
    open: ({ roomId }) => new Promise((done, fail) => {
      calls.set(roomId, (doc) => (doc instanceof Error ? fail(doc) : done(doc && { doc, close: () => void closed.push(roomId) })));
    }),
    terms: (_, roomId) => words(roomId),
    changed: () => void changes++,
  });
});

it('reads a room that this computer keeps as it is, without a call', () => {
  kept.set('den', new Y.Doc());
  asker.ask([vat('den')]);
  expect([asker.answer('den'), calls.size]).toEqual([words('den'), 0]);
});

it('calls any other, reads it once, and hangs up', async () => {
  asker.ask([vat('spa')]);
  expect(asker.answer('spa')).toBe('asking');
  calls.get('spa')!(new Y.Doc());
  await settled();
  expect([asker.answer('spa'), closed, changes]).toEqual([words('spa'), ['spa'], 1]);
});

it('hears it where nobody answers, or the call goes wrong', async () => {
  asker.ask([vat('a'), vat('b')]);
  calls.get('a')!(null);
  calls.get('b')!(new Error('no node'));
  await settled();
  expect([asker.answer('a'), asker.answer('b'), asker.answer('never asked')]).toEqual(['silent', 'silent', 'silent']);
});

it('calls a few at a time, the first ones first', async () => {
  const rooms = Array.from({ length: ASKED_AT_ONCE + 2 }, (_, i) => `m${i}`);
  asker.ask(rooms.map(vat));
  expect([...calls.keys()]).toEqual(rooms.slice(0, ASKED_AT_ONCE));
  expect(asker.answer(rooms.at(-1)!)).toBe('asking');
  for (const roomId of rooms) {
    calls.get(roomId)!(new Y.Doc());
    await settled();
  }
  expect([...calls.keys()]).toEqual(rooms);
  expect(closed).toEqual(rooms);
});

it('hears nothing more once the page is closed, and hangs up on whoever answers late', async () => {
  asker.ask([vat('a'), vat('b'), vat('c'), vat('d')]);
  asker.stop();
  calls.get('a')!(new Y.Doc());
  await settled();
  expect([asker.answer('a'), closed, changes, calls.has('d')]).toEqual(['silent', ['a'], 0, false]);
});

it('asks all of them anew as it opens again', async () => {
  asker.ask([vat('a')]);
  const before = calls.get('a')!;
  asker.ask([vat('a')]);
  before(new Y.Doc());
  await settled();
  expect(asker.answer('a')).toBe('asking');
  calls.get('a')!(null);
  await settled();
  expect(asker.answer('a')).toBe('silent');
});
