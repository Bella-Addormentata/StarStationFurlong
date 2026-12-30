// trunkUI.ts tests: what the buttons of a trunk's panel do.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import { asCargo } from './cargo';
import { berthOf } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { noMaterials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { readPack } from './orePack';
import { saveOutfitId } from './outfits';
import { toolsHere, trunkAt } from './trunksHere';
import { createTrunkUI } from './trunkUI';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
const trunk = { id: 'storage-trunk', kind: 'storage-trunk' as const, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true };
let room: Y.Doc;

function play(who: typeof bo, ore: Parameters<typeof oreOf>[0]): void {
  player.me = who;
  stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf(ore), id: who.name })]]));
}
/** The panel, as far as it needs a document. */
function at({ edits = false, left = Infinity, people = [bo] } = {}) {
  let on: ((e: unknown) => Promise<void>) | undefined;
  const panel = { style: {}, innerHTML: '', addEventListener: (_: string, press: typeof on) => { on = press; }, querySelector: () => null, contains: () => false, remove: vi.fn() };
  vi.stubGlobal('document', { activeElement: null, createElement: () => panel });
  const wear = vi.fn((outfit: string) => saveOutfitId(outfit));
  const ui = createTrunkUI({ itemId: trunk.id, left: () => left, people: () => people, editsRoom: () => edits, wear, find: () => ({ x: 4, z: 4 }) });
  ui.mount({ appendChild: () => undefined } as unknown as HTMLElement);
  return { ui, panel, wear, press: (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } }) };
}

beforeEach(() => {
  stores.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null, setItem: (k: string, v: string) => { stores.get(player.me.key)!.set(k, v); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  room = new Y.Doc();
  bindFurnitureDoc(room);
  bindModuleBuildDoc(room, 'home');
  bindCratesDoc(room);
  writeFurnitureItem(trunk);
  play(bo, { iron: 9 });
  play(ann, { iron: 20, ice: 5 });
});

describe('🧰 the panel at a trunk', () => {
  it('moves ore in and out, as much at a press as was picked', async () => {
    const { panel, press } = at();
    expect([panel.innerHTML.includes('+ 20 IRON ORE'), crates()]).toEqual([true, []]);
    await press('in:iron');
    await press('amount:1');
    await press('out:iron');
    expect([trunkAt(trunk.id)?.ore, readPack()]).toEqual([oreOf({ iron: 19 }), oreOf({ iron: 1, ice: 5 })]);
    // Another player finds it there, and can put something in, and take that out on another day.
    player.me = bo;
    const other = at();
    expect([other.panel.innerHTML.includes('◆ 19 iron ore'), other.panel.innerHTML.includes('TAKE OUT')]).toEqual([true, false]);
    await other.press('in:iron');
    expect(at().panel.innerHTML).toContain('TAKE OUT what you put in');
    await other.press('out:iron');
    expect([trunkAt(trunk.id)?.ore, readPack()]).toEqual([oreOf({ iron: 19 }), oreOf({ iron: 9 })]);
  });

  it('moves nothing for a press that still waits for the pack as the player leaves', async () => {
    const { ui, panel, press } = at();
    await press('in:ice');
    let turn = (): void => {};
    const wait = new Promise<void>((go) => { turn = go; });
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { await wait; return run(); } } });
    const pressed = ['in:iron', 'out:ice'].map(press);
    ui.unmount();
    expect(panel.remove).toHaveBeenCalled();
    turn();
    await Promise.all(pressed);
    expect([trunkAt(trunk.id)?.ore, readPack()]).toEqual([oreOf({ ice: 5 }), oreOf({ iron: 20 })]);
  });

  it('takes in no more than the ship can carry, and none of the room’s building materials', async () => {
    addMaterials({ ...noMaterials(), beam: 5 });
    const { panel, press } = at({ edits: true, left: 3 });
    expect([panel.innerHTML.includes('+ 3 IRON ORE'), panel.innerHTML.toUpperCase().includes('BEAM')]).toEqual([true, false]);
    await press('in:iron');
    expect(trunkAt(trunk.id)?.ore).toEqual(oreOf({ iron: 3 }));
    play(cy, {});
    expect(at({ edits: true }).panel.innerHTML).toContain('Your pack is empty.');
  });

  it('puts on the outfit that is looked at, and a tool on nobody', async () => {
    const { panel, press, wear } = at();
    await press('wear');
    await press('thing:0');
    expect(panel.innerHTML).toContain('Station-issue spanner.');
    await press('wear');
    expect(wear).not.toHaveBeenCalled();
    await press('thing:9');
    expect(panel.innerHTML).toContain('PUT IT ON');
    await press('wear');
    expect([wear.mock.calls, panel.innerHTML.includes('You are wearing it.'), crates()]).toEqual([[['midnight']], true, []]);
  });

  it('🔧 has a tool that a player made to look at, and gives it out in its box to whoever may have it', async () => {
    const parts = { ...noMaterials(), beam: 2, plate: 2 };
    writeCrate('crate-a', { by: bo, at: 1, opens: [], berth: berthOf(trunk.id, 0), holds: { kind: 'shears', parts } });
    noteCrateCount('crate-a', 'thinair', { in: asCargo(parts), out: noOre() });
    const guest = at();
    await guest.press('made:crate-a');
    expect([guest.panel.innerHTML.includes('Made by Bo.'), guest.panel.innerHTML.includes('TAKE IT OUT')]).toEqual([true, false]);
    await guest.press('out-of');
    expect(toolsHere().has('shears')).toBe(true);
    player.me = bo;
    const maker = at();
    await maker.press('made:crate-a');
    await maker.press('out-of');
    expect([toolsHere().has('shears'), crateOf('crate-a')!.stands, maker.panel.innerHTML.includes('TAILOR')]).toEqual([false, true, false]);
  });

  it('has who may edit the room say who can take out anything', async () => {
    const { panel, press } = at({ edits: true });
    await press('in:ice');
    for (const key of [ann.key, bo.key, 'nobody-we-know']) await press(`for:${key}`);
    expect(trunkAt(trunk.id)?.label.opens).toEqual([ann, bo]);
    expect(panel.innerHTML).toContain('and you and Bo whatever is in it');
    // One who left is still to be taken off.
    const later = at({ edits: true, people: [cy] });
    await later.press(`for:${bo.key}`);
    expect(trunkAt(trunk.id)?.label.opens).toEqual([ann]);
    await later.press('for:all');
    expect(trunkAt(trunk.id)?.label.opens).toBe('all');
    await later.press('for:nobody');
    expect(trunkAt(trunk.id)?.label.opens).toEqual([]);
  });

  it('is not for a guest to say that', async () => {
    const { panel, press } = at();
    expect(panel.innerHTML).not.toContain('for:');
    await press('for:all');
    expect([trunkAt(trunk.id)?.label.opens, crates()]).toEqual([[], []]);
  });

  it('says so where the room is still coming in, and leaves all as it is', async () => {
    setRoomStateArrivedCheck(() => false);
    const { panel, press } = at({ edits: true });
    await press('in:iron');
    expect([panel.innerHTML.includes('This room is still coming in'), readPack(), crates()]).toEqual([true, oreOf({ iron: 20, ice: 5 }), []]);
    await press('for:all');
    expect(crates()).toEqual([]);
  });

  it('shows its things where the room has no name, and takes nothing in', async () => {
    bindModuleBuildDoc(room, '');
    const { panel, press } = at({ edits: true });
    expect([panel.innerHTML.includes('Hex Wrench'), panel.innerHTML.includes('once you are online')]).toEqual([true, true]);
    for (const what of ['in:iron', 'for:all']) await press(what);
    expect([readPack().iron, crates()]).toEqual([20, []]);
  });

  it('shows what others put in while one is at it', async () => {
    const { ui, panel } = at();
    player.me = bo;
    await at().press('in:iron');
    player.me = ann;
    ui.update(0.1);
    expect([panel.innerHTML.includes('◆ 9 iron ore'), trunkAt(trunk.id)?.owes]).toEqual([true, noOre()]);
  });
});
