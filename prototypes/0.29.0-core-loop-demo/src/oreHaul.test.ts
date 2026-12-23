// oreHaul.ts tests: a unit is in the pack and off the rock, or neither.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'ann' }));

import { setRoomStateArrivedCheck } from './croupier';
import { catchUp, isLoose, newCut } from './oreDig';
import type { Cut } from './oreDig';
import { bindOreDoc, readDug } from './oreDoc';
import { bringIn } from './oreHaul';
import { readPack } from './orePack';
import { CRYSTALS, rocksOfDay } from './oreRocks';

const DAY = 20_820;
const rocks = rocksOfDay(DAY, 'ring');
const seam = rocks[0].seams.find((s) => s.ore === 'iron')!;
const store = new Map<string, string>();
let full = false;
/** Lets the tab that has the pack go on: until then this one waits. */
let letGo: () => void;

beforeEach(() => {
  store.clear();
  full = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      store.set(k, v);
    },
  });
  const free = new Promise<void>((resolve) => { letGo = resolve; });
  vi.stubGlobal('navigator', { locks: { request: (_name: string, run: () => unknown) => free.then(run) } });
  bindOreDoc(new Y.Doc());
});

/** A seam cut `gone` units deep, with the next one cut through. */
function loose(gone: number): Cut {
  const cut = newCut(gone);
  cut.heat.fill(1, 0, CRYSTALS);
  cut.spent = CRYSTALS;
  return cut;
}
const dug = () => readDug(DAY, rocks).get(seam.id) ?? 0;

describe('a unit cut loose', () => {
  it('goes into the pack and off the rock, and the next one is up', async () => {
    const cut = loose(0);
    letGo();
    expect(await bringIn(cut, seam, DAY, () => true)).toEqual({ unit: 0, clean: true });
    expect([readPack().iron, dug(), cut.gone, isLoose(cut)]).toEqual([1, 1, 1, false]);
    // What the room says by now changes nothing more.
    catchUp(cut, dug());
    expect([cut.gone, isLoose(cut)]).toEqual([1, false]);
  });

  it.each([
    ['has stepped back', (at: { here: boolean }) => { at.here = false; }],
    ['is in another room', () => bindOreDoc(new Y.Doc())],
    ['has left the room and is in none yet', (_: unknown, ship: Y.Doc) => ship.destroy()],
  ])('stays where it is when the player %s by the time the pack is free', async (_, leave) => {
    const ship = new Y.Doc();
    bindOreDoc(ship);
    const cut = loose(0);
    const at = { here: true };
    const coming = bringIn(cut, seam, DAY, () => at.here);
    leave(at, ship);
    letGo();
    expect(await coming).toBe('left');
    expect([readPack().iron, dug(), ship.getMap('oreDig').size, isLoose(cut)]).toEqual([0, 0, 0, true]);
  });

  it('clears away the days before yesterday, once the room is all here', async () => {
    letGo();
    const ship = new Y.Doc();
    bindOreDoc(ship);
    const cutOn = async (days: number): Promise<number[]> => {
      await bringIn(loose(0), seam, DAY + days, () => true);
      return [...ship.getMap('oreDig').keys()].map((key) => Number(key.slice(1, key.indexOf(':'))) - DAY);
    };
    expect([await cutOn(0), await cutOn(1)]).toEqual([[0], [0, 1]]);
    setRoomStateArrivedCheck(() => false);
    expect(await cutOn(2)).toEqual([0, 1, 2]);
    setRoomStateArrivedCheck(() => true);
    expect(await cutOn(2)).toEqual([1, 2]);
  });

  it('hangs there loose when the pack cannot take it', async () => {
    const cut = loose(0);
    letGo();
    full = true;
    expect(await bringIn(cut, seam, DAY, () => true)).toBe('refused');
    expect([dug(), cut.gone, isLoose(cut)]).toEqual([0, 0, true]);
    full = false;
    store.set('ssf-ore-pack', JSON.stringify({ iron: 50, silica: 0 }));
    expect(await bringIn(cut, seam, DAY, () => true)).toBe('refused');
    expect([dug(), cut.gone, isLoose(cut)]).toEqual([0, 0, true]);
  });
});
