// payHere.ts tests: what a player gets for a crate that they bring to where it goes, that it is
// theirs in one go with setting it down, and that nothing of it gets lost or is there twice.
// (Several games at once: armsRandom.test.ts.)

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { payOf, pickUp, quoteFor, setDown, settleMoves, type Around, type Down } from './armsHere';
import { payIdOf, type Named, type Place } from './crates';
import { bindCratesDoc, crateCountOf, crateOf, unitsInCrates } from './cratesDoc';
import { leftForMe, letOpen, moveCargo, newCrate, payFor, sendTo, settleCrates } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc, buildRoomId } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf } from './ore';
import { inArms, readPack } from './orePack';
import { earned, takePay, tendPay } from './payHere';
import { newest } from './warehouse';
import { bindWarehouseDoc, logsOf } from './warehouseDoc';
import { askShare, roomsShare } from './warehouseHere';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
/** Cy at another computer, which has a pack of its own. */
const cy2 = { ...cy, at: 'Cy2' };
const stores = new Map<string, Map<string, string>>();
let full = false;
let arrived = true;
let [home, moonBase] = [new Y.Doc(), new Y.Doc()];

const store = (who: Named & { at?: string } = player.me): Map<string, string> => stores.get(who.at ?? who.name) ?? stores.set(who.at ?? who.name, new Map()).get(who.at ?? who.name)!;
/** This player's browser, with so much in their pack. */
function play(who: Named & { at?: string }, ore?: Parameters<typeof oreOf>[0]): void {
  player.me = who;
  if (ore) store().set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(store().get('ssf-ore-pack') ?? '{}'), ...oreOf(ore), id: who.at ?? who.name }));
}
function enter(doc: Y.Doc, id = doc === home ? 'home' : 'moon-dock'): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, id);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
}
const copyOf = (doc: Y.Doc): Y.Doc => { const copy = new Y.Doc(); Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc)); return copy; };
const moon: Place = { station: 'moon', room: 'moon-dock', name: 'Moon base' };
/** To somebody who can change nothing in either room. */
const rider: Around = { editsRoom: () => false, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: ({ room }) => room === buildRoomId() };

/** A crate of Ann's at home with so much iron in it, on its way to the Moon, which pays so much. */
let made = 0;
async function sentCrate(units: number, pays: number, opens: 'all' | Named | null = null): Promise<string> {
  enter(home);
  play(ann, { iron: 50 });
  const put = newCrate(() => ({ x: 1, z: 1 }), ++made);
  if (typeof put === 'string') throw new Error(put);
  await moveCargo(put.id, 'in', 'iron', units, { left: () => Infinity, editsRoom: () => false, back: noOre() });
  if (opens) letOpen(put.id, opens);
  sendTo(put.id, moon, 9);
  payFor(put.id, oreOf({ iron: pays }));
  return put.id;
}
/** Set down what the player has in their arms, here, or in this bay of the rack. */
async function down(bay?: string): Promise<Down> {
  const put = await setDown(() => ({ x: 2, z: 2, ...(bay && { bay }) }), rider);
  if (typeof put === 'string') throw new Error(put);
  return put;
}
/** This player takes the crate to the Moon and sets it down there. */
async function bring(id: string, who: Named & { at?: string } = cy, ore?: Parameters<typeof oreOf>[0], to = moonBase): Promise<Down> {
  play(who, ore);
  enter(home);
  const got = await pickUp(id, rider);
  if (typeof got === 'string') throw new Error(got);
  enter(to, 'moon-dock');
  return down();
}
/** All that this player's pack ever had to do with what they earned in this room. */
const counted = (pack: string, who = cy) => crateCountOf(payIdOf(buildRoomId(), who.key), pack);

beforeEach(() => {
  stores.clear();
  [full, arrived] = [false, true];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store().get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      store().set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => arrived);
  [home, moonBase] = [new Y.Doc(), new Y.Doc()];
  for (const doc of [moonBase, home]) {
    enter(doc);
    writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 4, z: 4 }, rot: 0, movable: true });
    writeFurnitureItem({ id: 'rack', kind: 'cargo-rack', pos: { x: -2, z: 0 }, rot: 0, movable: true });
  }
});

describe('what a crate pays', () => {
  it('goes out of it into the pack of whoever sets it down where it goes, and once', async () => {
    const id = await sentCrate(20, 5);
    const { id: there, came, got, rest } = await bring(id, cy, { ice: 3 });
    expect([came, got, rest, readPack()]).toEqual([true, oreOf({ iron: 5 }), noOre(), oreOf({ iron: 5, ice: 3 })]);
    expect(crateOf(there)).toMatchObject({ ore: oreOf({ iron: 15 }), owes: noOre(), label: { by: ann, came: cy } });
    // (It says there who got what.)
    const paid = { who: cy, ore: oreOf({ iron: 5 }) };
    expect([crateOf(there)!.label.paid, earned().ore, counted('Cy')]).toEqual([paid, noOre(), { in: oreOf({ iron: 5 }), out: oreOf({ iron: 5 }) }]);
    // On its way again, and there again, it has nothing more for Cy, and still says that.
    await pickUp(there, rider);
    expect([inArms()!.crate!.label.pays, inArms()!.crate!.label.paid]).toEqual([undefined, paid]);
    expect(await down()).toMatchObject({ came: true, got: noOre(), rest: noOre() });
    expect([crateOf(there)?.ore, crateOf(there)?.label.paid, readPack()]).toEqual([oreOf({ iron: 15 }), paid, oreOf({ iron: 5, ice: 3 })]);
  });

  it('is only there where that is, and is for whoever may open it, too, but not for whose it is', async () => {
    const id = await sentCrate(20, 5, bo);
    play(cy, {});
    await pickUp(id, rider);
    expect([payOf(inArms(), rider), payOf(null, { isAt: () => true }), payOf(inArms(), { isAt: () => true })]).toEqual([null, null, oreOf({ iron: 5 })]);
    expect(await down()).toMatchObject({ came: false, got: noOre() });
    expect(crateOf(id)).toMatchObject({ ore: oreOf({ iron: 20 }), label: { pays: oreOf({ iron: 5 }) } });
    expect(await bring(id, bo, {})).toMatchObject({ came: true, got: oreOf({ iron: 5 }) });
    const { id: there, came, got } = await bring(await sentCrate(20, 5), ann, {});
    expect([came, got, crateOf(there)?.ore, readPack()]).toEqual([false, noOre(), oreOf({ iron: 20 }), noOre()]);
    expect([crateOf(there)?.label.pays, crateOf(there)?.label.paid]).toEqual([undefined, undefined]);
  });

  it('is no more than there is in it by then', async () => {
    const id = await sentCrate(20, 5);
    await moveCargo(id, 'out', 'iron', 17, { left: () => Infinity, editsRoom: () => false, back: noOre() });
    const { id: there, got } = await bring(id, cy, {});
    expect([got, crateOf(there)?.ore, crateOf(there)?.label.paid?.ore]).toEqual([oreOf({ iron: 3 }), noOre(), oreOf({ iron: 3 })]);
  });

  it('is there in one go with the crate, or neither is', async () => {
    const id = await sentCrate(20, 5);
    play(cy, { ice: 3 });
    await pickUp(id, rider);
    enter(moonBase);
    full = true;
    expect([await setDown(() => ({ x: 2, z: 2 }), rider), inArms()?.id, readPack(), earned().ore]).toEqual(['unsaved', id, oreOf({ ice: 3 }), noOre()]);
    full = false;
    expect((await down()).got).toEqual(oreOf({ iron: 5 }));
  });

  it('is what the room gets no share of, in a rack', async () => {
    enter(moonBase);
    askShare(10, true);
    const id = await sentCrate(20, 10, bo);
    play(bo, {});
    await pickUp(id, rider);
    const held = inArms();
    expect(quoteFor(held, { ...rider, isAt: () => false })).not.toBe(quoteFor(held, { ...rider, isAt: () => true }));
    enter(moonBase);
    const { id: there, got } = await down('rack:1');
    expect([got, roomsShare().ore, crateOf(there)?.ore]).toEqual([oreOf({ iron: 10 }), oreOf({ iron: 1 }), oreOf({ iron: 9 })]);
    expect(newest(logsOf('rack')).map(({ by, what, share }) => [by.name, what, share])).toEqual([['Bo', oreOf({ iron: 10 }), 1]]);
    // All of that is settled: it can go in and out of racks here for nothing.
    await pickUp(there, rider);
    await down('rack:2');
    expect(roomsShare().ore).toEqual(oreOf({ iron: 1 }));
  });
});

describe('what the pack has no room for', () => {
  it('waits there for the player, and for nobody else, until they take it', async () => {
    const { got, rest } = await bring(await sentCrate(20, 10), cy, { ice: 43 });
    expect([got, rest, readPack(), earned().ore]).toEqual([oreOf({ iron: 7 }), oreOf({ iron: 3 }), oreOf({ iron: 7, ice: 43 }), oreOf({ iron: 3 })]);
    expect(await takePay()).toEqual({ took: noOre(), rest: oreOf({ iron: 3 }) });
    // (It is in the room, and counts as such.)
    expect([unitsInCrates(), earned().stands]).toEqual([13, true]);
    play(bo, {});
    expect([earned().ore, await takePay(), leftForMe()]).toEqual([noOre(), { took: noOre(), rest: noOre() }, []]);
    play(cy, { ice: 48 });
    expect([await takePay(), earned().ore, readPack()]).toEqual([{ took: oreOf({ iron: 2 }), rest: oreOf({ iron: 1 }) }, oreOf({ iron: 1 }), oreOf({ iron: 2, ice: 48 })]);
    // What they earn next is on top of that, and in another room it is something else.
    play(cy, { ice: 50 });
    await bring(await sentCrate(20, 5));
    expect([earned().ore, earned().owes]).toEqual([oreOf({ iron: 6 }), noOre()]);
    enter(home);
    expect(earned().ore).toEqual(noOre());
  });

  it('is still there with what they earn next, though the pack has forgotten all about it', async () => {
    await bring(await sentCrate(20, 10), cy, { ice: 46 });
    // (It keeps the last thousand of such books.)
    const { crates: _, ...pack } = JSON.parse(store().get('ssf-ore-pack')!) as Record<string, unknown>;
    store().set('ssf-ore-pack', JSON.stringify(pack));
    expect(await bring(await sentCrate(20, 5))).toMatchObject({ got: noOre(), rest: oreOf({ iron: 5 }) });
    expect(earned().ore).toEqual(oreOf({ iron: 11 }));
  });

  it('is what they hear of when they come by again, once a visit', async () => {
    await bring(await sentCrate(20, 5), cy, { ice: 48 });
    enter(home);
    expect(tendPay()).toBeNull();
    arrived = false;
    enter(moonBase);
    expect(tendPay()).toBeNull();
    arrived = true;
    expect([tendPay(), tendPay()]).toEqual([oreOf({ iron: 3 }), null]);
    enter(home);
    enter(moonBase);
    expect(tendPay()).toEqual(oreOf({ iron: 3 }));
    // Of what they earn while they are there they hear at once, and not here.
    await bring(await sentCrate(20, 5));
    enter(home);
    play(cy, {});
    enter(moonBase);
    await takePay();
    expect(tendPay()).toBeNull();
  });
});

describe('a game that is cut off', () => {
  it('has the room hear of all of it on the next visit, with what waits, or of nothing if there is nothing to know', async () => {
    for (const [ice, waits] of [[48, 3], [0, 0]]) {
      const id = await sentCrate(20, 5);
      // (Nobody ever hears of what is done in this copy.)
      const { id: there } = await bring(id, cy, { ice }, copyOf(moonBase));
      expect(earned().ore).toEqual(oreOf({ iron: waits }));
      enter(moonBase);
      expect([crateOf(there), earned().ore]).toEqual([undefined, noOre()]);
      settleMoves();
      settleCrates();
      settleCrates();
      expect(crateOf(there)).toMatchObject({ stands: true, ore: oreOf({ iron: 15 }), label: { by: ann, came: cy } });
      expect([earned().ore, earned().owes, readPack()]).toEqual([oreOf({ iron: waits }), noOre(), oreOf({ iron: 5 - waits, ice })]);
      play(cy, {});
      await takePay();
      expect([earned().ore, earned().owes]).toEqual([noOre(), noOre()]);
    }
  });

  it('has what they took twice, at two computers, go off what they get next', async () => {
    await bring(await sentCrate(20, 10), cy, { ice: 46 });
    expect(earned().ore).toEqual(oreOf({ iron: 6 }));
    // The other computer hears nothing of what the first one takes.
    const [here, there] = [moonBase, copyOf(moonBase)];
    play(cy, {});
    await takePay();
    enter(there, 'moon-dock');
    play(cy2, {});
    expect(await takePay()).toMatchObject({ took: oreOf({ iron: 6 }) });
    Y.applyUpdate(here, Y.encodeStateAsUpdate(there));
    enter(here);
    expect([earned().ore, earned().owes]).toEqual([noOre(), oreOf({ iron: 6 })]);
    // One that pays 5 makes up for 5 of them, and the next one for the last.
    expect(await bring(await sentCrate(20, 5), cy2)).toMatchObject({ came: true, got: noOre(), rest: noOre() });
    expect(earned().owes).toEqual(oreOf({ iron: 1 }));
    expect(await bring(await sentCrate(20, 5), cy2)).toMatchObject({ got: oreOf({ iron: 4 }), rest: noOre() });
    expect([earned().ore, earned().owes, readPack()]).toEqual([noOre(), noOre(), oreOf({ iron: 10 })]);
  });
});
