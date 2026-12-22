/**
 * 🛂 Asking a station for a gate (dockAsks.ts): what an ask and its answer
 * are in the gate's room, how long each counts, and what a hostile room can
 * and cannot make this game believe. The DOCK they decide is
 * farDoorWrite.test.ts; the session they travel over is gateLink.test.ts.
 */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  ASK_ACT_ANSWER,
  ASK_ACT_WORDS,
  ASK_MS,
  CLEARED_MS,
  MAX_ASKS,
  answerAskIn,
  answerDockAsk,
  askForGate,
  askIn,
  askKey,
  askRows,
  bindDockAsks,
  clearedIn,
  dropAskIn,
  newAsks,
  readAsksIn,
  readDockAsks,
  subscribeDockAsks,
} from './dockAsks';

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const HOUR = 3600_000;
const who = (over: Partial<Parameters<typeof askForGate>[1]> = {}) => ({
  doorId: 'south', ship: 'module-ship', shipName: 'KITE', pub: 'pub-ada', captain: 'Ada', ...over,
});

describe('an ask, in the gate\'s room', () => {
  it('waits for its answer, and one answer clears the ship at that gate alone', () => {
    const doc = new Y.Doc();
    expect(askForGate(doc, who(), NOW)).toBe(true);
    expect(askIn(doc, 'south', 'module-ship', NOW)).toEqual({ ...who(), at: NOW });
    expect(clearedIn(doc, 'south', 'module-ship', NOW)).toBe(false);

    expect(answerAskIn(doc, 'south', 'module-ship', 'cleared', NOW + MIN)).toBe(true);
    expect(clearedIn(doc, 'south', 'module-ship', NOW + MIN)).toBe(true);
    expect(clearedIn(doc, 'north', 'module-ship', NOW + MIN)).toBe(false);
    expect(clearedIn(doc, 'south', 'module-other', NOW + MIN)).toBe(false);
    expect(clearedIn(doc, 'south', '', NOW + MIN)).toBe(false);
  });

  it('refused clears nobody, and asking again waits anew', () => {
    const doc = new Y.Doc();
    askForGate(doc, who(), NOW);
    answerAskIn(doc, 'south', 'module-ship', 'refused', NOW + MIN);
    expect(clearedIn(doc, 'south', 'module-ship', NOW + MIN)).toBe(false);
    expect(askIn(doc, 'south', 'module-ship', NOW + MIN)?.answer).toBe('refused');
    askForGate(doc, who(), NOW + 2 * MIN);
    expect(askIn(doc, 'south', 'module-ship', NOW + 2 * MIN)).toEqual({ ...who(), at: NOW + 2 * MIN });
  });

  it('a captain who owns the station answers itself by asking', () => {
    const doc = new Y.Doc();
    askForGate(doc, who(), NOW, true);
    expect(clearedIn(doc, 'south', 'module-ship', NOW)).toBe(true);
  });

  it('a clearance runs from its answer and ends by itself; an ask nobody answers ends too', () => {
    const doc = new Y.Doc();
    askForGate(doc, who(), NOW);
    const answered = NOW + 20 * HOUR;
    answerAskIn(doc, 'south', 'module-ship', 'cleared', answered);
    expect(clearedIn(doc, 'south', 'module-ship', answered + CLEARED_MS - 1)).toBe(true);
    expect(clearedIn(doc, 'south', 'module-ship', answered + CLEARED_MS)).toBe(false);
    askForGate(doc, who({ doorId: 'east' }), NOW);
    expect(askIn(doc, 'east', 'module-ship', NOW + ASK_MS - 1)).not.toBeNull();
    expect(askIn(doc, 'east', 'module-ship', NOW + ASK_MS)).toBeNull();
    // …and an ask that has ended can no longer be answered.
    expect(answerAskIn(doc, 'east', 'module-ship', 'cleared', NOW + ASK_MS)).toBe(false);
    expect(clearedIn(doc, 'east', 'module-ship', NOW + ASK_MS)).toBe(false);
  });

  it('answers nothing that was not asked, and forgets an ask taken back', () => {
    const doc = new Y.Doc();
    expect(answerAskIn(doc, 'south', 'module-ship', 'cleared', NOW)).toBe(false);
    expect(doc.getMap('dockAsks').size).toBe(0);
    askForGate(doc, who(), NOW);
    dropAskIn(doc, 'south', 'module-ship');
    expect(askIn(doc, 'south', 'module-ship', NOW)).toBeNull();
    dropAskIn(doc, 'south', 'module-ship');
  });

  it('writes no ask without a gate or a ship', () => {
    const doc = new Y.Doc();
    expect(askForGate(doc, who({ ship: '' }), NOW)).toBe(false);
    expect(askForGate(doc, who({ doorId: 'd'.repeat(129) }), NOW)).toBe(false);
    expect(doc.getMap('dockAsks').size).toBe(0);
  });

  it('drops asks that have ended as others are written, and leaves records it cannot read', () => {
    const doc = new Y.Doc();
    const map = doc.getMap('dockAsks');
    askForGate(doc, who({ ship: 'module-old' }), NOW - ASK_MS);
    map.set('a|newer-build', { shape: 'unknown' });
    askForGate(doc, who(), NOW);
    expect([...map.keys()].sort()).toEqual(['a|newer-build', askKey('south', 'module-ship')]);
  });

  it('reads nothing of a doc that is gone', () => {
    const doc = new Y.Doc();
    askForGate(doc, who(), NOW, true);
    doc.destroy();
    expect(clearedIn(doc, 'south', 'module-ship', NOW)).toBe(false);
    expect(readAsksIn(doc, NOW)).toEqual([]);
    expect(askForGate(doc, who(), NOW)).toBe(false);
  });
});

describe('a room that writes what it likes', () => {
  const put = (key: string, record: unknown) => {
    const doc = new Y.Doc();
    doc.getMap('dockAsks').set(key, record);
    return doc;
  };
  const good = { ...who(), at: NOW, answer: 'cleared', answeredAt: NOW };

  it('clears no ship with a record under another key, or one it cannot read', () => {
    const key = askKey('south', 'module-ship');
    expect(clearedIn(put(key, good), 'south', 'module-ship', NOW)).toBe(true);
    for (const bad of [
      { ...good, doorId: 'north' },
      { ...good, ship: 'module-other' },
      { ...good, answer: 'yes' },
      { ...good, answer: true },
      { ...good, answeredAt: undefined },
      { ...good, answeredAt: Number.POSITIVE_INFINITY },
      { ...good, at: 'now' },
      { ...good, at: NOW + HOUR },
      { ...good, answeredAt: NOW + HOUR },
      'cleared', 7, null, [good],
    ]) expect(clearedIn(put(key, bad), 'south', 'module-ship', NOW), JSON.stringify(bad)).toBe(false);
  });

  it('shows a name as one short line, and says so when there is none', () => {
    const doc = put(askKey('south', 'module-ship'), {
      ...who(), at: NOW, shipName: `<b>A\n\u202eB</b>${'x'.repeat(5_000)}`, captain: ' \u0000 ', pub: 'p'.repeat(500),
    });
    const ask = askIn(doc, 'south', 'module-ship', NOW)!;
    expect(ask.shipName).toHaveLength(40);
    expect(ask.shipName.startsWith('<b>A B</b>x')).toBe(true);
    expect(ask.captain).toBe('Unknown captain');
    expect(ask.pub).toBe('');
  });

  it('lists a bounded number of asks, the ones still to answer first', () => {
    const doc = new Y.Doc();
    askForGate(doc, who({ ship: 'done' }), NOW);
    answerAskIn(doc, 'south', 'done', 'cleared', NOW + 50);
    for (let i = 0; i < 40; i++) askForGate(doc, who({ ship: `s${String(i).padStart(2, '0')}` }), NOW + i);
    const list = readAsksIn(doc, NOW + 100);
    expect(list).toHaveLength(MAX_ASKS);
    expect(list[0].ship).toBe('s39');
    expect(list.every((a) => a.answer === undefined)).toBe(true);
  });

  it('lists a ship cleared to dock before the ones turned down since', () => {
    const doc = new Y.Doc();
    askForGate(doc, who({ ship: 'cleared' }), NOW);
    answerAskIn(doc, 'south', 'cleared', 'cleared', NOW);
    for (let i = 0; i < MAX_ASKS; i++) {
      askForGate(doc, who({ ship: `no${i}` }), NOW + i);
      answerAskIn(doc, 'south', `no${i}`, 'refused', NOW + 100 + i);
    }
    const list = readAsksIn(doc, NOW + 1_000);
    expect(list).toHaveLength(MAX_ASKS);
    expect(list[0].ship).toBe('cleared');
    // …so its owner can still take the clearance back.
    expect(askRows(list, NOW + 1_000).map((r) => [r.ask.ship, r.acts])).toEqual([['cleared', ['revoke']]]);
  });

  it('cannot hide one ship\'s clearance behind a flood of others', () => {
    const doc = new Y.Doc();
    doc.transact(() => {
      for (let i = 0; i < 2_000; i++) doc.getMap('dockAsks').set(`junk${i}`, { i });
      doc.getMap('dockAsks').set(askKey('south', 'module-ship'), good);
    });
    expect(clearedIn(doc, 'south', 'module-ship', NOW)).toBe(true);
  });
});

describe('what the owner reads and presses', () => {
  const asks = () => {
    const doc = new Y.Doc();
    askForGate(doc, who({ ship: 'a', shipName: 'KITE' }), NOW);
    askForGate(doc, who({ ship: 'b', shipName: 'HERON' }), NOW);
    answerAskIn(doc, 'south', 'b', 'cleared', NOW);
    askForGate(doc, who({ ship: 'c', shipName: 'STORK' }), NOW);
    answerAskIn(doc, 'south', 'c', 'refused', NOW);
    return doc;
  };

  it('is who asks and who may dock, each with what can be done about it', () => {
    const at = NOW + 90 * MIN;
    expect(askRows(readAsksIn(asks(), at), at).map((r) => [r.text, r.acts.map((a) => ASK_ACT_WORDS[a])])).toEqual([
      ['KITE (Ada) asks to dock', ['APPROVE', 'REFUSE']],
      ['HERON may dock for another 23 h', ['TAKE BACK']],
    ]);
    const late = NOW + CLEARED_MS - 90_000;
    expect(askRows(readAsksIn(asks(), late).filter((a) => a.ship === 'b'), late)[0].text).toBe('HERON may dock for another 2 min');
  });

  it('answers in the room the player stands in, and says so to whoever listens', () => {
    const doc = asks();
    let heard = 0;
    const off = subscribeDockAsks(() => { heard += 1; });
    bindDockAsks(doc);
    expect(heard).toBe(1);
    expect(readDockAsks('south', NOW).map((a) => a.ship)).toEqual(['a', 'b', 'c']);
    expect(readDockAsks('north', NOW)).toEqual([]);
    answerDockAsk('south', 'a', ASK_ACT_ANSWER.clear, NOW);
    expect(clearedIn(doc, 'south', 'a', NOW)).toBe(true);
    answerDockAsk('south', 'a', ASK_ACT_ANSWER.revoke, NOW);
    expect(askIn(doc, 'south', 'a', NOW)).toBeNull();
    answerDockAsk('south', 'b', ASK_ACT_ANSWER.refuse, NOW);
    expect(askIn(doc, 'south', 'b', NOW)?.answer).toBe('refused');
    expect(heard).toBe(4);
    // Another room: the last one's asks are none of its business.
    bindDockAsks(new Y.Doc());
    expect(readDockAsks(undefined, NOW)).toEqual([]);
    askForGate(doc, who({ ship: 'd' }), NOW);
    expect(heard).toBe(5);
    off();
  });

  it('is told of each new ask once, and again when the ship asks again', () => {
    const doc = asks();
    let told: ReadonlySet<string> = new Set();
    const hear = (now: number) => {
      const r = newAsks(readAsksIn(doc, now), told);
      told = r.told;
      return r.fresh.map((a) => a.ship);
    };
    expect(hear(NOW)).toEqual(['a']);
    expect(hear(NOW)).toEqual([]);
    answerAskIn(doc, 'south', 'a', 'refused', NOW);
    expect(hear(NOW)).toEqual([]);
    askForGate(doc, who({ ship: 'a' }), NOW + MIN);
    expect(hear(NOW + MIN)).toEqual(['a']);
  });
});
