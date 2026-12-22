/**
 * 🛂 Asking for a gate (gateAsk.ts), in the gate's own room: what each
 * setting of the gate makes of it, the captain's own gates, and an ask sent
 * over the line to a room that answers, or does not.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const me = vi.hoisted(() => ({ atlas: {} as Record<string, unknown>, reads: 0 }));
vi.mock('./identity', () => ({ getPlayerId: () => 'player-ada', getPlayerName: () => 'Ada' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'pub-ada' }));
vi.mock('./stationAtlas', async (original) => ({
  ...(await original<object>()),
  readAtlas: () => { me.reads += 1; return me.atlas; },
}));

import { answerAskIn, askIn, clearedIn } from './dockAsks';
import { bindDoorPolicy, writeDoorGrant } from './doorPolicy';
import { askOverLine, leaveAsk, moduleName, ownsRoomIn } from './gateAsk';
import type { GateLink } from './gateLink';

const NOW = 1_800_000_000_000;
const SHIP = 'module-ship';
const HUB = 'hub';

/** A station's room with one gate at `east`. */
function room(gateAccess: string, over: Record<string, unknown> = {}, owner = 'player-bo'): Y.Doc {
  const doc = new Y.Doc();
  doc.getMap('roomInfo').set('owner', owner);
  doc.getMap('doorLayout').set('east', { id: 'east', wall: 'x+', lateral: 0, placed: true });
  doc.getMap('doorPolicy').set('east', { passage: 'public', construction: 'owner', adapter: true, gate: 1, gateAccess, ...over });
  return doc;
}
const asks = (doc: Y.Doc): number => doc.getMap('dockAsks').size;

beforeEach(() => {
  me.reads = 0;
  me.atlas = {
    [SHIP]: { roomId: SHIP, name: 'Kite', doors: {} },
    plain: { roomId: 'plain', name: 'Module', doors: {} },
  };
});

describe('leaveAsk', () => {
  it("asks another player's gate by permission, in the ship's and the captain's names", () => {
    const doc = room('pass');
    expect(leaveAsk(doc, HUB, 'east', SHIP, NOW)).toBe('asked');
    expect(askIn(doc, 'east', SHIP, NOW)).toEqual({
      doorId: 'east', ship: SHIP, shipName: 'Kite', pub: 'pub-ada', captain: 'Ada', at: NOW,
    });
  });

  it('leaves an ask that waits as it is, and asks again after a refusal', () => {
    const doc = room('pass');
    leaveAsk(doc, HUB, 'east', SHIP, NOW);
    expect(leaveAsk(doc, HUB, 'east', SHIP, NOW + 60_000)).toBe('asked');
    expect(askIn(doc, 'east', SHIP, NOW + 60_000)?.at).toBe(NOW);
    answerAskIn(doc, 'east', SHIP, 'refused', NOW + 90_000);
    expect(leaveAsk(doc, HUB, 'east', SHIP, NOW + 120_000)).toBe('asked');
    expect(askIn(doc, 'east', SHIP, NOW + 120_000)).toMatchObject({ at: NOW + 120_000 });
    expect(askIn(doc, 'east', SHIP, NOW + 120_000)?.answer).toBeUndefined();
  });

  it("clears the ship at once at a gate of the captain's own, over an ask still waiting too", () => {
    const own = room('pass', {}, 'player-ada');
    expect(leaveAsk(own, HUB, 'east', SHIP, NOW)).toBe('cleared');
    expect(clearedIn(own, 'east', SHIP, NOW)).toBe(true);
    const waited = room('pass');
    leaveAsk(waited, HUB, 'east', SHIP, NOW);
    waited.getMap('roomInfo').set('owner', 'player-ada');
    expect(leaveAsk(waited, HUB, 'east', SHIP, NOW + 1_000)).toBe('cleared');
  });

  it('asks nothing of a gate that takes the ship as it is', () => {
    const granted = room('pass');
    bindDoorPolicy(granted);
    writeDoorGrant('east', 'pub-ada', 'Ada');
    const cleared = room('pass');
    leaveAsk(cleared, HUB, 'east', SHIP, NOW);
    answerAskIn(cleared, 'east', SHIP, 'cleared', NOW + 1);
    for (const doc of [room('open'), room('reserved', { reservedFor: SHIP }), granted, cleared]) {
      const before = Y.encodeStateVector(doc);
      expect(leaveAsk(doc, HUB, 'east', SHIP, NOW + 2)).toBe('cleared');
      expect(Y.encodeStateVector(doc)).toEqual(before);
    }
  });

  it('leaves no ask at a gate that docks no ship by permission now', () => {
    for (const doc of [room('closed'), room('reserved', { reservedFor: 'module-other' }), room('closed', {}, 'player-ada')]) {
      expect(leaveAsk(doc, HUB, 'east', SHIP, NOW)).toBe('shut');
      expect(asks(doc)).toBe(0);
    }
  });
});

describe('askOverLine', () => {
  const at = { roomId: HUB, address: 'pass-to-hub' };
  const line = (doc: Y.Doc | null, acks = true): GateLink => ({
    visit: async (r: typeof at, change: (d: Y.Doc) => boolean) => {
      expect(r).toEqual(at);
      return doc !== null && change(doc) && acks;
    },
  } as unknown as GateLink);

  it("tells what the gate's room made of it, once its node has it", async () => {
    expect(await askOverLine(line(room('pass')), at, 'east', SHIP)).toBe('asked');
    expect(await askOverLine(line(room('open')), at, 'east', SHIP)).toBe('cleared');
    expect(await askOverLine(line(room('closed')), at, 'east', SHIP)).toBe('shut');
  });

  it('is unheard where the room does not answer, or does not confirm it', async () => {
    expect(await askOverLine(line(null), at, 'east', SHIP)).toBe('unheard');
    expect(await askOverLine(line(room('pass'), false), at, 'east', SHIP)).toBe('unheard');
  });
});

it('names modules from the station list, read once for many', () => {
  expect(moduleName(SHIP)).toBe('Kite');
  expect(me.reads).toBe(1);
  const atlas = me.atlas as Parameters<typeof moduleName>[1];
  expect([SHIP, 'plain', 'nowhere', 'constructor'].map((id) => moduleName(id, atlas))).toEqual(['Kite', '', '', '']);
  expect(me.reads).toBe(1);
});

it("knows the captain's own rooms by their owner", () => {
  expect(ownsRoomIn(room('open', {}, 'player-ada'), HUB)).toBe(true);
  expect(ownsRoomIn(room('open'), HUB)).toBe(false);
  expect(ownsRoomIn(room('open', {}, 'Local-Clone'), HUB)).toBe(false);
  expect(ownsRoomIn(new Y.Doc(), HUB)).toBe(false);
  expect(ownsRoomIn(null, HUB)).toBe(false);
});

it("knows them on a new computer too, where the captain has another id under the same key", () => {
  const doc = room('pass');
  doc.getMap('players').set('player-bo', { name: 'Bo', keyB64: 'pub-bo' });
  expect(ownsRoomIn(doc, HUB)).toBe(false);
  doc.getMap('players').set('player-bo', { name: 'Ada', keyB64: 'pub-ada' });
  expect(ownsRoomIn(doc, HUB)).toBe(true);
  expect(leaveAsk(doc, HUB, 'east', SHIP, NOW)).toBe('cleared');
});
