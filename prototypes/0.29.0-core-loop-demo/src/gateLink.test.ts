/**
 * 📡 The live look at a station's gates (gateLink.ts), over sessions made
 * here: which rooms it calls and hangs up on, an ask that waits for its
 * answer with the app closed, and what is left on the line afterwards.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { CLEARED_MS, answerAskIn, askForGate, dropAskIn, type DockAsk } from './dockAsks';
import {
  MAX_GATE_ROOMS, RETRY_MS, WAIT_MS, createGateLink, helmGateLink, installGateLink, roomsLookedAt, type GateLink,
} from './gateLink';
import type { RoomSession } from './roomSession';

const SHIP = 'module-ship';
const room = (roomId: string) => ({ roomId, address: `pass-to-${roomId}` });
const ask = { doorId: 'east', ship: SHIP, shipName: 'KITE', pub: 'pub-ada', captain: 'Ada' };

/**
 * A station's rooms, each with one gate, and the calls made to them. A session
 * has a copy of its room of its own, as YjsSync keeps one: it hears what the
 * room is told, and the room hears what is written there, unless that is lost.
 */
function rooms() {
  const docs = new Map<string, Y.Doc>();
  const docFor = (roomId: string): Y.Doc => {
    let doc = docs.get(roomId);
    if (!doc) {
      doc = new Y.Doc();
      doc.getMap('doorLayout').set('east', { id: 'east', wall: 'x+', lateral: 0, placed: true });
      doc.getMap('doorPolicy').set('east', { passage: 'public', construction: 'owner', adapter: true, gate: 1, gateAccess: 'pass' });
      docs.set(roomId, doc);
    }
    return doc;
  };
  const calls: string[] = [];
  const sessions: Array<RoomSession & { hungUp: boolean }> = [];
  const down = new Set<string>();
  /** Cut each session's link, in the order they were opened. */
  const cuts: Array<() => void> = [];
  let acks = true;
  let lost = false;
  /** Each session waits this long for its node's word on a write. */
  let ackMs = 0;
  const open = async (address: string): Promise<RoomSession | null> => {
    const roomId = address.replace('pass-to-', '');
    calls.push(roomId);
    if (down.has(roomId)) return null;
    const node = docFor(roomId);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(node));
    const heard = (u: Uint8Array, origin: unknown) => { if (origin !== doc) Y.applyUpdate(doc, u, node); };
    const written = (u: Uint8Array, origin: unknown) => { if (origin !== node && !lost) Y.applyUpdate(node, u, doc); };
    node.on('update', heard);
    doc.on('update', written);
    const s = {
      roomId,
      doc,
      onOwnNode: true,
      hungUp: false,
      get closed() { return this.hungUp; },
      confirm: async () => {
        if (ackMs) await new Promise((r) => setTimeout(r, ackMs));
        return acks && !lost && !s.hungUp;
      },
      close() {
        this.hungUp = true;
        node.off('update', heard);
        doc.off('update', written);
      },
      lost: new Promise<void>((resolve) => { cuts.push(resolve); }),
    };
    sessions.push(s);
    return s;
  };
  return {
    docFor, calls, sessions, down, cuts, open,
    /** What is written gets there, and the node's word on it does not. */
    set acks(v: boolean) { acks = v; },
    /** What is written does not get there. */
    set lost(v: boolean) { lost = v; },
    set ackMs(v: number) { ackMs = v; },
    onLine: () => sessions.filter((s) => !s.hungUp).map((s) => s.roomId),
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
let link: GateLink;
let far: ReturnType<typeof rooms>;
let answers: Array<[DockAsk, string]>;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  far = rooms();
  answers = [];
  link = createGateLink({ open: far.open, ship: () => SHIP, onAnswer: (a, roomId) => answers.push([a, roomId]) });
});
afterEach(() => {
  link.close();
  vi.useRealTimers();
});

describe('the rooms on the line', () => {
  it('are the ones looked at: called once each, and hung up on when the look moves on', async () => {
    expect(link.state('hub')).toBeNull();
    link.want([room('hub')]);
    expect(link.state('hub')).toBe('opening');
    expect(link.doc('hub')).toBeNull();
    await settle();
    expect(link.state('hub')).toBe('live');
    expect(Y.encodeStateVector(link.doc('hub')!)).toEqual(Y.encodeStateVector(far.docFor('hub')));
    link.want([room('hub')]);
    link.want([room('hub'), room('annex')]);
    await settle();
    expect(far.calls).toEqual(['hub', 'annex']);
    link.want([room('annex')]);
    expect(far.onLine()).toEqual(['annex']);
    expect(link.state('hub')).toBeNull();
    link.want([]);
    expect(far.onLine()).toEqual([]);
  });

  it('are few, and only those this game holds a pass to', async () => {
    link.want([{ roomId: 'no-pass', address: '' }, ...['a', 'b', 'c', 'd', 'e', 'f'].map(room)]);
    await settle();
    expect(far.calls).toEqual(['a', 'b', 'c', 'd', 'e', 'f'].slice(0, MAX_GATE_ROOMS));
  });

  it('that do not answer are called again by themselves, or at once when asked', async () => {
    far.down.add('hub');
    link.want([room('hub')]);
    await settle();
    expect(link.state('hub')).toBe('failed');
    expect(link.doc('hub')).toBeNull();
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(far.calls).toHaveLength(2);
    link.retry();
    await settle();
    expect(far.calls).toHaveLength(3);
    far.down.delete('hub');
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(link.state('hub')).toBe('live');
    await vi.advanceTimersByTimeAsync(5 * RETRY_MS);
    expect(far.calls).toHaveLength(4);
  });

  it('whose link goes away are called again, and what was asked there is still waited for', async () => {
    link.want([room('hub')]);
    await settle();
    await link.write('hub', (doc) => askForGate(doc, ask));
    let heard = 0;
    const off = link.subscribe(() => { heard += 1; });
    far.cuts[0]();
    await settle();
    expect(link.state('hub')).toBe('failed');
    expect(link.doc('hub')).toBeNull();
    expect(far.onLine()).toEqual([]);
    expect(heard).toBe(1);
    // Answered while nobody was on the line: told on the next call.
    answerAskIn(far.docFor('hub'), 'east', SHIP, 'cleared');
    expect(answers).toEqual([]);
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(link.state('hub')).toBe('live');
    expect(answers.map(([a]) => a.answer)).toEqual(['cleared']);
    // A link that goes after its session was hung up on is nobody's news.
    link.want([]);
    far.cuts[1]();
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(far.calls).toEqual(['hub', 'hub']);
    off();
  });

  it('that answer after the look moved on are hung up on', async () => {
    link.want([room('hub')]);
    link.want([]);
    await settle();
    expect(far.sessions).toHaveLength(1);
    expect(far.onLine()).toEqual([]);
    expect(link.state('hub')).toBeNull();
  });

  it('tell whoever listens when a gate there changes', async () => {
    let heard = 0;
    const off = link.subscribe(() => { heard += 1; });
    link.want([room('hub')]);
    await settle();
    expect(heard).toBe(1);
    far.docFor('hub').getMap('doorPolicy').set('east', { adapter: true, gate: 1, gateAccess: 'closed' });
    far.docFor('hub').getMap('doors').set('east', { paired: false });
    expect(heard).toBe(3);
    // What the gates are not read from is no news.
    far.docFor('hub').getMap('chat').set('m', 'hello');
    expect(heard).toBe(3);
    off();
    link.want([]);
    far.docFor('hub').getMap('doorPolicy').delete('east');
    expect(heard).toBe(3);
  });
});

describe('what the line reads of a room', () => {
  const access = (doc: Y.Doc) => (doc.getMap('doorPolicy').get('east') as { gateAccess?: string }).gateAccess;
  const shut = (doc: Y.Doc): boolean => {
    doc.getMap('doorPolicy').set('east', { passage: 'public', construction: 'owner', adapter: true, gate: 1, gateAccess: 'closed' });
    return true;
  };
  let read: string[];
  beforeEach(() => {
    read = [];
    link.close();
    link = createGateLink({ open: far.open, ship: () => SHIP, onRead: (roomId, doc) => { read.push(`${roomId} ${access(doc)}`); } });
  });

  it('is told when the room answers, and when its node sends a change', async () => {
    link.want([room('hub')]);
    expect(read).toEqual([]);
    await settle();
    expect(read).toEqual(['hub pass']);
    shut(far.docFor('hub'));
    expect(read).toEqual(['hub pass', 'hub closed']);
  });

  it('is told of a change of ours once the node has it, and never of one it has not', async () => {
    link.want([room('hub')]);
    await settle();
    far.lost = true;
    far.ackMs = 1_000;
    const sent = link.write('hub', shut);
    await vi.advanceTimersByTimeAsync(999);
    expect(read).toEqual(['hub pass']);
    // Called afresh, it is read as it is, and the change can be made again.
    await vi.advanceTimersByTimeAsync(1);
    expect(await sent).toBe(false);
    expect(read).toEqual(['hub pass', 'hub pass']);
    far.ackMs = 0;
    far.lost = false;
    expect(await link.write('hub', shut)).toBe(true);
    expect(read).toEqual(['hub pass', 'hub pass', 'hub closed']);
    expect(access(far.docFor('hub'))).toBe('closed');
  });

  it('waits while a change of ours is on its way, which the room may never get', async () => {
    const named = (doc: Y.Doc, name: string): boolean => { doc.getMap('roomInfo').set('name', name); return true; };
    link.want([room('hub')]);
    await settle();
    far.ackMs = 1_000;
    // Another player's change comes in while ours is under way: both are told once ours is there.
    const sent = link.write('hub', shut);
    named(far.docFor('hub'), 'Hub');
    expect(read).toEqual(['hub pass']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await sent).toBe(true);
    expect(read).toEqual(['hub pass', 'hub closed']);

    // Of two of ours the first gets there and the second does not: nothing is
    // told of the copy that has both, and the room is read again.
    const first = link.write('hub', (doc) => named(doc, 'Annex'));
    await vi.advanceTimersByTimeAsync(500);
    far.lost = true;
    const second = link.write('hub', (doc) => { doc.getMap('doorPolicy').set('east', { adapter: true, gateAccess: 'pass' }); return true; });
    far.lost = false;
    await vi.advanceTimersByTimeAsync(500);
    expect(await first).toBe(true);
    named(far.docFor('hub'), 'Hub');
    far.acks = false;
    expect(read).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(500);
    expect(await second).toBe(false);
    expect(read).toEqual(['hub pass', 'hub closed', 'hub closed']);
    expect(far.calls).toEqual(['hub', 'hub']);
  });

  it('comes before the listeners are, so what they read next has it', async () => {
    const heard: number[] = [];
    link.subscribe(() => heard.push(read.length));
    link.want([room('hub')]);
    await settle();
    expect(heard[heard.length - 1]).toBe(1);
  });
});

describe('a write to a room on the line', () => {
  it('has gone through once the room\'s node says so', async () => {
    expect(await link.write('hub', () => true)).toBe(false);
    link.want([room('hub')]);
    await settle();
    expect(await link.write('hub', (doc) => askForGate(doc, ask))).toBe(true);
    expect(far.docFor('hub').getMap('dockAsks').size).toBe(1);
    // Nothing changed, or no acknowledgment: not sent.
    expect(await link.write('hub', () => false)).toBe(false);
    expect(far.calls).toEqual(['hub']);
    far.acks = false;
    expect(await link.write('hub', () => true)).toBe(false);
  });

  it('that is not confirmed has its room called afresh, and read as it is', async () => {
    link.want([room('hub')]);
    await settle();
    const seen: unknown[] = [];
    link.subscribe(() => seen.push([link.state('hub'), link.doc('hub')?.getMap('dockAsks').size]));
    far.lost = true;
    expect(await link.write('hub', (doc) => askForGate(doc, ask))).toBe(false);
    await settle();
    expect(seen).toEqual([['live', 1], ['opening', undefined], ['live', 0]]);
    expect(far.calls).toEqual(['hub', 'hub']);
    expect(far.onLine()).toEqual(['hub']);
    // Nobody was asked: nothing is waited for with the app closed.
    link.want([]);
    expect(far.onLine()).toEqual([]);

    // One that got there after all is found there, and its answer is told.
    far.lost = false;
    far.acks = false;
    link.want([room('hub')]);
    await settle();
    expect(await link.write('hub', (doc) => askForGate(doc, ask))).toBe(false);
    link.want([]);
    await settle();
    expect(far.onLine()).toEqual(['hub']);
    answerAskIn(far.docFor('hub'), 'east', SHIP, 'cleared');
    expect(answers.map(([a]) => a.answer)).toEqual(['cleared']);
    expect(far.onLine()).toEqual([]);
  });

  it('waits for the others under way before its room is called afresh', async () => {
    link.want([room('hub')]);
    await settle();
    far.lost = true;
    far.ackMs = 2_000;
    const first = link.write('hub', () => true);
    await vi.advanceTimersByTimeAsync(1_000);
    const second = link.write('hub', () => true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await first).toBe(false);
    expect(far.calls).toEqual(['hub']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await second).toBe(false);
    expect(far.calls).toEqual(['hub', 'hub']);
    expect(far.onLine()).toEqual(['hub']);
  });

  it('is let through before its room is hung up on: an ask taken back as the app closes, or the player leaves', async () => {
    for (const leave of [() => link.want([]), () => link.close()]) {
      link.want([room('hub')]);
      await settle();
      expect(await link.write('hub', (doc) => askForGate(doc, ask))).toBe(true);
      far.ackMs = 2_000;
      const sent = link.write('hub', (doc) => { dropAskIn(doc, 'east', SHIP); return true; });
      leave();
      expect(far.onLine()).toEqual(['hub']);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await sent).toBe(true);
      expect(far.onLine()).toEqual([]);
      expect(link.state('hub')).toBeNull();
      far.ackMs = 0;
      link.wake();
    }
  });
});

describe('a visit to a room that need not be on the line', () => {
  it('calls it for the one change, and hangs up once that has gone through', async () => {
    far.ackMs = 1_000;
    const sent = link.visit(room('hub'), (doc) => { dropAskIn(doc, 'east', SHIP); return true; });
    expect(link.state('hub')).toBe('opening');
    await settle();
    expect(far.onLine()).toEqual(['hub']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await sent).toBe(true);
    expect(far.calls).toEqual(['hub']);
    expect(far.onLine()).toEqual([]);
    expect(link.state('hub')).toBeNull();
  });

  it('goes over the line that is up, or being called, and leaves it as it was', async () => {
    link.want([room('hub')]);
    const early = link.visit(room('hub'), () => true);
    await settle();
    expect(await early).toBe(true);
    expect(await link.visit(room('hub'), () => true)).toBe(true);
    expect(far.calls).toEqual(['hub']);
    expect(far.onLine()).toEqual(['hub']);
  });

  it('that left an ask keeps the room on the line for its answer', async () => {
    expect(await link.visit(room('hub'), (doc) => askForGate(doc, ask))).toBe(true);
    expect(far.onLine()).toEqual(['hub']);
    answerAskIn(far.docFor('hub'), 'east', SHIP, 'cleared');
    expect(answers.map(([a, roomId]) => [a.answer, roomId])).toEqual([['cleared', 'hub']]);
    expect(far.onLine()).toEqual([]);
  });

  it('that is not confirmed leaves nobody on the line, unless its ask is there', async () => {
    far.lost = true;
    expect(await link.visit(room('hub'), (doc) => askForGate(doc, ask))).toBe(false);
    await settle();
    expect(far.onLine()).toEqual([]);
    expect(link.state('hub')).toBeNull();
    // One that asks for nothing is not worth another call.
    expect(await link.visit(room('annex'), () => true)).toBe(false);
    await settle();
    expect(far.calls).toEqual(['hub', 'hub', 'annex']);
    expect(far.onLine()).toEqual([]);
  });

  it('goes by the way there that it is given, also where the line calls by an older one', async () => {
    far.down.add('old');
    const [old, now] = [{ roomId: 'hub', address: 'pass-to-old' }, room('hub')];
    link.want([old]);
    // Once while that still rings, and once after nobody answered.
    const early = link.visit(now, () => true);
    await settle();
    expect([await early, link.state('hub'), far.calls]).toEqual([true, 'live', ['old', 'hub']]);
    link.want([]);
    await vi.advanceTimersByTimeAsync(WAIT_MS * 2);
    far.calls.length = 0;
    link.want([old]);
    await settle();
    expect(link.state('hub')).toBe('failed');
    expect([await link.visit(now, () => true), far.calls]).toEqual([true, ['old', 'hub']]);
    // And the one that is looked at goes by the newest that it was told.
    far.down.add('hub');
    far.cuts.at(-1)!();
    await settle();
    link.want([{ roomId: 'hub', address: 'pass-to-newest' }]);
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(far.calls.at(-1)).toBe('newest');
  });

  it('comes to nothing where the room does not answer, and does not call it again by itself', async () => {
    far.down.add('hub');
    const change = vi.fn(() => true);
    expect(await link.visit(room('hub'), change)).toBe(false);
    expect(change).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3 * RETRY_MS);
    expect(far.calls).toEqual(['hub']);
    expect(link.state('hub')).toBeNull();
  });

  it('calls a room that did not answer the last call again at once', async () => {
    far.down.add('hub');
    link.want([room('hub')]);
    await settle();
    expect(link.state('hub')).toBe('failed');
    far.down.delete('hub');
    expect(await link.visit(room('hub'), () => true)).toBe(true);
    expect(link.state('hub')).toBe('live');
    // The call that was to come after the failed one is not made as well.
    await vi.advanceTimersByTimeAsync(3 * RETRY_MS);
    expect(far.calls).toEqual(['hub', 'hub']);
  });

  it('is finished though the player looks away meanwhile, and is not begun on the way to another room', async () => {
    far.ackMs = 1_000;
    link.want([room('hub')]);
    const sent = link.visit(room('hub'), () => true);
    await settle();
    link.want([]);
    expect(far.onLine()).toEqual(['hub']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await sent).toBe(true);
    expect(far.onLine()).toEqual([]);

    // One whose room had not answered yet when the player left writes nothing.
    const change = vi.fn(() => true);
    const late = link.visit(room('annex'), change);
    link.close();
    await settle();
    expect(await late).toBe(false);
    expect(await link.visit(room('annex'), change)).toBe(false);
    expect(change).not.toHaveBeenCalled();
    expect(far.onLine()).toEqual([]);
    expect(await link.visit({ roomId: 'annex', address: '' }, change)).toBe(false);
  });
});

it('looks at the room the player asked after ahead of the others, where a station has more than can be', () => {
  const all = ['a', 'b', 'c', 'd', 'e', 'f'].map(room);
  const ids = (first?: string) => roomsLookedAt(all, first).map((r) => r.roomId).join('');
  expect(ids()).toBe('abcd');
  expect(ids('f')).toBe('fabc');
  expect(ids('b')).toBe('bacd');
  expect(ids('elsewhere')).toBe('abcd');
});

describe('an ask that waits for its answer', () => {
  const asked = async () => {
    link.want([room('hub'), room('annex')]);
    await settle();
    await link.write('hub', (doc) => askForGate(doc, ask));
    // The pilot closes the computer.
    link.want([]);
  };

  it('keeps its room on the line with the app closed, and the answer is told once', async () => {
    await asked();
    expect(far.onLine()).toEqual(['hub']);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    answerAskIn(far.docFor('hub'), 'east', SHIP, 'cleared');
    expect(answers.map(([a, roomId]) => [a.doorId, a.answer, roomId])).toEqual([['east', 'cleared', 'hub']]);
    expect(far.onLine()).toEqual([]);
  });

  it('is told while the app is up too, and leaves the room on the line', async () => {
    link.want([room('hub')]);
    await settle();
    await link.write('hub', (doc) => askForGate(doc, ask));
    answerAskIn(far.docFor('hub'), 'east', SHIP, 'refused');
    expect(answers.map(([a]) => a.answer)).toEqual(['refused']);
    expect(far.onLine()).toEqual(['hub']);
    // The owner looks at something else there: nothing more to tell.
    far.docFor('hub').getMap('doorPolicy').set('west', { adapter: true, gate: 2 });
    expect(answers).toHaveLength(1);
  });

  it('is let go when it is taken back, and after half an hour', async () => {
    await asked();
    dropAskIn(far.docFor('hub'), 'east', SHIP);
    expect(far.onLine()).toEqual([]);
    expect(answers).toEqual([]);

    await asked();
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    expect(far.onLine()).toEqual(['hub']);
    await vi.advanceTimersByTimeAsync(1);
    expect(far.onLine()).toEqual([]);
  });

  it('made on an earlier visit is waited for again, and an old answer is no news', async () => {
    answerAsked('annex');
    askForGate(far.docFor('hub'), ask);
    link.want([room('hub'), room('annex')]);
    await settle();
    expect(answers).toEqual([]);
    answerAskIn(far.docFor('hub'), 'east', SHIP, 'cleared');
    expect(answers.map(([, roomId]) => roomId)).toEqual(['hub']);
  });

  const answerAsked = (roomId: string) => {
    askForGate(far.docFor(roomId), ask);
    answerAskIn(far.docFor(roomId), 'east', SHIP, 'cleared', Date.now() - CLEARED_MS / 2);
  };

  it('is heard among a crowd of other ships\' asks', async () => {
    link.want([room('hub')]);
    await settle();
    const doc = far.docFor('hub');
    await link.write('hub', (d) => askForGate(d, ask, Date.now() - 1_000));
    doc.transact(() => { for (let i = 0; i < 100; i++) askForGate(doc, { ...ask, ship: `module-${i}` }); });
    expect(answers).toEqual([]);
    answerAskIn(doc, 'east', SHIP, 'cleared');
    expect(answers).toHaveLength(1);
  });

  it('ends with the visit: another room joined hangs up on everything', async () => {
    await asked();
    link.close();
    expect(far.onLine()).toEqual([]);
    answerAskIn(far.docFor('hub'), 'east', SHIP, 'cleared');
    expect(answers).toEqual([]);
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(far.calls).toHaveLength(2);
  });

  it('nor is anyone called from an app still up on the way, until the next room is joined', async () => {
    const off = link.subscribe(() => link.want([room('hub')]));
    link.want([room('hub')]);
    await settle();
    expect(far.calls).toEqual(['hub']);
    link.close();
    link.want([room('annex')]);
    await settle();
    expect(far.calls).toEqual(['hub']);
    expect(link.state('hub')).toBeNull();
    off();
    link.wake();
    link.want([room('annex')]);
    await settle();
    expect(far.onLine()).toEqual(['annex']);
  });
});

it('is the game\'s one link while main.ts holds it out', () => {
  expect(helmGateLink()).toBeNull();
  installGateLink(link);
  expect(helmGateLink()).toBe(link);
  installGateLink(null);
  expect(helmGateLink()).toBeNull();
});
