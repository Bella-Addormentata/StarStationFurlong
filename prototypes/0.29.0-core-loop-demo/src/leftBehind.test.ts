// leftBehind.ts tests: what a player carries stays in the room that they beam out of, nothing of
// it gets lost or doubled, whatever becomes of the trip, and it is there for them to take back.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
const tab = vi.hoisted(() => ({ has: true }));
vi.mock('./armsTab', () => ({ hasArms: () => tab.has }));

import { JACK } from './arms';
import { getJack, jackHere, pickUp, setDown, settleMoves, type Around } from './armsHere';
import { MAX_CRATES, type Place } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { letOpen, moveCargo, newCrate, sendTo, settleCrates, takeBack, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { readyCuts } from './cuts';
import type { FurnitureItem } from './furniture';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { GARMENT } from './garment';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { carriedNow, fetchClothes, fetchWaiting, isNothing, leaveIn, leaveThings, leftElsewhere, takeAgain, tendLeft, waitingHere, type Leaving } from './leftBehind';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf } from './ore';
import { MAX_CLOTHES, closet, cratedAll, inArms, readPack, waiting } from './orePack';
import { bindWarehouseDoc } from './warehouseDoc';

const ann = { key: 'ann-key', name: 'Ann' };
const bo = { key: 'bo-key', name: 'Bo' };
/** What is in the browsers of these two, and in Ann's other one. */
const stores = new Map<string, Map<string, string>>();
let at = 'ann';
let full = false;
let arrived = true;
let [home, next] = [new Y.Doc(), new Y.Doc()];

function play(who: typeof ann, browser = who.name.toLowerCase(), ore?: Parameters<typeof oreOf>[0]): void {
  [player.me, at] = [who, browser];
  if (!stores.has(at)) stores.set(at, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf(ore ?? {}), id: at })]]));
}
function enter(doc: Y.Doc, id = doc === home ? 'home' : 'next'): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, id);
  bindCratesDoc(doc);
  bindWarehouseDoc(doc);
  bindMovesDoc(doc);
}
const piece = (id: string, kind: FurnitureItem['kind']): FurnitureItem => ({ id, kind, pos: { x: 1, z: 1 }, rot: 0, movable: true });
const beside: FindSpot = () => ({ x: 3, z: -2 });
const nowhere: FindSpot = () => null;
const room = (over: Partial<Around> = {}): Around => ({ editsRoom: () => true, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false, ...over });
const leaving = (over: Partial<Leaving> = {}): Leaving => ({ find: beside, around: room(), official: false, ...over });
const guest = room({ editsRoom: () => false });
const there = (id: string) => readAllFurniture().get(id);
const nothing = { ore: noOre(), held: [] };
const moon: Place = { station: 'moon', room: 'moon-dock', name: 'Moon base' };
/** The crate that they left something in. */
const left = () => crates().filter(({ label }) => label.left);
const toBoth = { left: () => Infinity, editsRoom: () => true, back: noOre() };

beforeEach(() => {
  stores.clear();
  [full, arrived, tab.has] = [false, true, true];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(at)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(at)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => arrived);
  [home, next] = [new Y.Doc(), new Y.Doc()];
  play(ann, 'ann', { iron: 3, ice: 12 });
  for (const doc of [next, home]) {
    enter(doc);
    writeFurnitureItem(piece('computer', 'wall-computer'));
  }
  writeFurnitureItem(piece('chair', 'armchair-left'));
  writeFurnitureItem(piece('sofa', 'sofa-back'));
});

describe('what is in the pack', () => {
  it('stays in a crate beside the player that only they can open, and comes back into the pack from there', async () => {
    const stayed = await leaveThings(leaving());
    expect(stayed).toEqual({ room: 'home', ore: oreOf({ iron: 3, ice: 12 }), held: [], crate: left()[0].id });
    expect([readPack(), left()]).toEqual([noOre(), [{ id: stayed.crate, label: { by: ann, at: expect.any(Number), opens: [], left: true }, ore: oreOf({ iron: 3, ice: 12 }), owes: noOre(), stands: true }]]);
    expect(there(stayed.crate!)).toMatchObject({ kind: 'cargo-crate', x: 3, z: -2 });
    // Nobody else has any use for it.
    play(bo);
    expect(await takeBack(stayed.crate!)).toEqual({ took: noOre(), rest: noOre() });
    play(ann);
    expect(await takeBack(stayed.crate!)).toEqual({ took: oreOf({ iron: 3, ice: 12 }), rest: noOre() });
    expect([readPack(), there(stayed.crate!), crateOf(stayed.crate!)?.ore]).toEqual([oreOf({ iron: 3, ice: 12 }), undefined, noOre()]);
  });

  it('is put away where there is no floor for a crate, or none is wanted, and comes back without any', async () => {
    for (const how of [{ find: nowhere }, { official: true }]) {
      const { crate } = await leaveThings(leaving(how));
      expect([there(crate!), crateOf(crate!)]).toEqual([undefined, expect.objectContaining({ stands: false, ore: oreOf({ iron: 3, ice: 12 }) })]);
      await takeBack(crate!);
      expect(readPack()).toEqual(oreOf({ iron: 3, ice: 12 }));
    }
    // It is one and the same crate each time, once it is empty.
    expect(crates()).toHaveLength(1);
    for (let i = 0; i < MAX_CRATES; i++) writeCrate(`crate-b${i}`, { by: bo, at: 1, opens: [] }, piece(`crate-b${i}`, 'cargo-crate'));
    const { crate } = await leaveThings(leaving());
    expect([there(crate!), crateOf(crate!)?.ore.ice]).toEqual([undefined, 12]);
  });

  it('goes in with what they left there before, if there is room for it and nobody else can open that', async () => {
    const { crate } = await leaveThings(leaving());
    play(ann, 'ann', {});
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!), ice: 35 }));
    expect((await leaveThings(leaving())).crate).toBe(crate);
    expect(crateOf(crate!)?.ore).toEqual(oreOf({ iron: 3, ice: 47 }));
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!), ice: 1 }));
    const second = (await leaveThings(leaving())).crate;
    expect(second).not.toBe(crate);
    letOpen(second!, 'all');
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!), ice: 1 }));
    expect([crate, second]).not.toContain((await leaveThings(leaving())).crate);
    // (Two that are left in the same moment stand in the order of their names, which are random.)
    expect(left().map(({ ore }) => ore.ice).sort((a, b) => b - a)).toEqual([47, 1, 1]);
  });

  it('comes back as far as it fits, and the crate stays for the rest', async () => {
    const { crate } = await leaveThings(leaving());
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!), copper: 40 }));
    expect(await takeBack(crate!)).toEqual({ took: oreOf({ iron: 3, ice: 7 }), rest: oreOf({ ice: 5 }) });
    expect([readPack(), there(crate!) !== undefined]).toEqual([oreOf({ iron: 3, ice: 7, copper: 40 }), true]);
  });

  it('is in the pack still if that cannot be written, or in no room that lasts', async () => {
    full = true;
    expect(await leaveThings(leaving())).toEqual({ room: 'home', ...nothing });
    full = false;
    expect([readPack(), left()]).toEqual([oreOf({ iron: 3, ice: 12 }), []]);
    enter(new Y.Doc(), '');
    expect([await leaveThings(leaving()), readPack().ice]).toEqual([{ room: '', ...nothing }, 12]);
  });

  it('is written down in the pack alone while the room is still on its way, which hears of it on their next visit', async () => {
    arrived = false;
    const { crate, ore } = await leaveThings(leaving());
    expect([ore.ice, crateOf(crate!), readPack()]).toEqual([12, undefined, noOre()]);
    arrived = true;
    settleCrates();
    expect(crateOf(crate!)).toMatchObject({ stands: false, ore: oreOf({ iron: 3, ice: 12 }), label: { left: true } });
  });
});

describe('what is in their arms, or on their pallet jack', () => {
  it('is set down beside them', async () => {
    await pickUp('chair', room());
    const stayed = await leaveThings(leaving());
    expect(stayed).toMatchObject({ held: [{ kind: 'armchair-left' }], down: 'chair' });
    expect([there('chair'), inArms(), waiting()]).toEqual([expect.objectContaining({ x: 3, z: -2 }), null, []]);
    await getJack();
    await pickUp('sofa', room());
    expect(await leaveThings(leaving())).toMatchObject({ held: [{ kind: 'sofa-back' }], down: 'sofa', jack: { kind: JACK } });
    expect([there('sofa') !== undefined, jackHere() !== null, inArms()]).toEqual([true, true, null]);
  });

  it('waits for them on a list where it cannot stand, with the jack that it is on', async () => {
    for (const how of [{ find: nowhere }, { around: guest }, { official: true }]) {
      await getJack();
      await pickUp('sofa', room());
      const { waits, held } = await leaveThings(leaving(how));
      expect([held.map(({ kind }) => kind), there('sofa'), inArms(), jackHere()]).toEqual([['sofa-back'], undefined, null, null]);
      expect(waitingHere()).toEqual([{ n: waits, room: 'home', what: { kind: JACK, id: expect.any(String), room: 'home', load: { kind: 'sofa-back', id: 'sofa', room: 'home' } } }]);
      expect([await fetchWaiting(waits!), waitingHere(), inArms()?.load?.kind]).toEqual([null, [], 'sofa-back']);
      await setDown(beside, room());
      stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!), arms: null }));
    }
  });

  it('is given back in that room alone, into empty arms', async () => {
    await pickUp('chair', room());
    const { waits } = await leaveThings(leaving({ find: nowhere }));
    enter(next);
    expect([waitingHere(), await fetchWaiting(waits!)]).toEqual([[], 'gone']);
    enter(home);
    await getJack();
    expect(await fetchWaiting(waits!)).toBe('full');
    stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!), arms: null }));
    tab.has = false;
    expect(await fetchWaiting(waits!)).toBe('elsewhere');
    [tab.has, full] = [true, true];
    expect(await fetchWaiting(waits!)).toBe('unsaved');
    full = false;
    expect([await fetchWaiting(waits!), await fetchWaiting(waits!), inArms()?.kind]).toEqual([null, 'full', 'armchair-left']);
    // Set down there it is the same chair.
    expect([await setDown(beside, room()), there('chair')?.x]).toEqual([expect.objectContaining({ id: 'chair' }), 3]);
  });

  it('📮 is set down on the official station, too, if it is a crate on its way somewhere: others can take it on', async () => {
    const put = newCrate(beside) as { id: string };
    await moveCargo(put.id, 'in', 'iron', 3, toBoth);
    await pickUp(put.id, room());
    expect(await leaveThings(leaving({ official: true }))).toMatchObject({ held: [{ kind: 'cargo-crate' }], waits: 1 });
    await fetchWaiting(1);
    await setDown(beside, room());
    sendTo(put.id, moon);
    await pickUp(put.id, room());
    expect([await leaveThings(leaving({ official: true })), there(put.id) !== undefined]).toEqual([expect.objectContaining({ down: put.id }), true]);
  });

  it('🛢️ is a gas can with what is in it, too, beside them or on the list', async () => {
    const { id } = newCrate(beside, 5, 'can') as { id: string };
    const water = { ...noOre(), water: 30 };
    noteCrateCount(id, 'other', { in: water, out: noOre() });
    await getJack();
    await pickUp(id, room());
    expect([await leaveThings(leaving()), crateOf(id)]).toEqual([expect.objectContaining({ down: id, held: [expect.objectContaining({ kind: 'gas-can' })] }), expect.objectContaining({ stands: true, ore: water })]);
    await getJack();
    await pickUp(id, room());
    const { waits } = await leaveThings(leaving({ official: true }));
    expect([there(id), waitingHere()[0].what.load?.crate?.ore, await fetchWaiting(waits!), inArms()?.load?.id]).toEqual([undefined, water, null, id]);
    await setDown(beside, room());
    expect(crateOf(id)).toMatchObject({ stands: true, ore: water, owes: noOre() });
  });

  it('stays with whoever has an empty jack no more than that does: there is always another', async () => {
    await getJack();
    expect(await leaveThings(leaving({ find: nowhere }))).toMatchObject({ held: [], jack: { kind: JACK } });
    expect([inArms(), waiting()]).toEqual([null, []]);
  });

  it('goes with the tab that has their arms', async () => {
    await pickUp('chair', room());
    tab.has = false;
    expect([carriedNow().held, (await leaveThings(leaving())).held, inArms()?.kind]).toEqual([[], [], 'armchair-left']);
    expect(carriedNow(true).held.map(({ kind }) => kind)).toEqual(['armchair-left']);
  });
});

describe('a trip that came to nothing', () => {
  it('leaves them with all that they had', async () => {
    for (const how of [{}, { find: nowhere }]) {
      for (const [id, jack] of [['chair', false], ['sofa', true]] as const) {
        if (jack) await getJack();
        await pickUp(id, room());
        const before = [readPack(), inArms()?.kind, (inArms()?.load ?? inArms())?.id];
        const stayed = await leaveThings(leaving(how));
        expect([readPack(), inArms()]).toEqual([noOre(), null]);
        enter(home); // …as they are in it once more
        await takeAgain(stayed, room());
        expect([readPack(), inArms()?.kind, (inArms()?.load ?? inArms())?.id]).toEqual(before);
        expect([left().filter(({ ore }) => ore.ice > 0), waiting(), tendLeft()]).toEqual([[], [], null]);
        await setDown(beside, room());
        stores.get('ann')!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get('ann')!.get('ssf-ore-pack')!), arms: null }));
      }
    }
  });
});

describe('their clothes', () => {
  /** They have so many with them, by name, and wear the first of these, or none. */
  function dress(names: readonly string[], wears: string | null = names[0]): void {
    const [cut, knit] = [readyCuts()[0], KNITS[1]];
    const inBox = (name: string) => ({
      kind: 'cargo-crate', id: `crate-${name}`, room: 'shed',
      crate: { label: { by: ann, at: 1, opens: [], holds: { kind: GARMENT, parts: noMaterials(), goods: goodsOf(knit), garment: { cut: { ...cut, name: name.toUpperCase() }, knit, by: ann } } }, ore: goodsOf(knit) },
    });
    const store = stores.get(at)!;
    store.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(store.get('ssf-ore-pack')!), closet: names.map(inBox), wears: wears && `crate-${wears}` }));
  }
  const has = () => { const { all, wears } = closet(); return [all.map(({ id }) => id.slice(6)), wears?.slice(6) ?? null]; };

  it('stay there, all of them, until they take them back, and what they had on is on again', async () => {
    dress(['hat', 'vest', 'sock'], 'vest');
    expect(carriedNow()).toEqual({ ore: oreOf({ iron: 3, ice: 12 }), held: [], clothes: 3 });
    expect(await leaveThings(leaving())).toMatchObject({ room: 'home', ore: oreOf({ iron: 3, ice: 12 }), held: [], clothes: 3, dress: [1, 2, 3] });
    expect([has(), carriedNow(), tendLeft()]).toEqual([[[], null], nothing, null]);
    enter(next);
    expect([await fetchClothes(), has(), tendLeft(), leftElsewhere().get('home')]).toEqual(['gone', [[], null], null, { ore: oreOf({ iron: 3, ice: 12 }), held: [], clothes: 3 }]);
    enter(home);
    expect(tendLeft()).toEqual({ ore: oreOf({ iron: 3, ice: 12 }), held: [], clothes: 3 });
    expect([await fetchClothes(), has(), waiting()]).toEqual([null, [['vest', 'hat', 'sock'], 'vest'], []]);
    expect(closet().all[0]).toMatchObject({ kind: 'cargo-crate', room: 'shed', crate: { ore: goodsOf(KNITS[1]), label: { holds: { garment: { cut: { name: 'VEST' } } } } } });
    expect(await fetchClothes()).toBe('gone');
  });

  it('wait beside what was in their arms, and neither comes back as the other', async () => {
    dress(['hat']);
    await pickUp('chair', room());
    expect(await leaveThings(leaving({ around: guest }))).toMatchObject({ held: [{ kind: 'armchair-left' }], waits: 1, clothes: 1, dress: [2] });
    expect(waitingHere().map(({ n, worn }) => [n, worn])).toEqual([[1, undefined], [2, true]]);
    enter(home);
    expect(tendLeft()).toMatchObject({ held: [{ kind: 'armchair-left' }], clothes: 1 });
    expect([await fetchClothes(), has(), inArms(), waiting().length]).toEqual([null, [['hat'], 'hat'], null, 1]);
    expect([await fetchWaiting(1), inArms()?.kind, waiting()]).toEqual([null, 'armchair-left', []]);
  });

  it('are with them again if the trip fails, but not what waited there before', async () => {
    dress(['hat'], null);
    await leaveThings(leaving());
    dress(['vest', 'sock']);
    const stayed = await leaveThings(leaving());
    expect([has(), waiting().length]).toEqual([[[], null], 3]);
    await takeAgain(stayed, room());
    expect([has(), waiting().map(({ what, worn }) => [what.id, worn])]).toEqual([[['vest', 'sock'], 'vest'], [['crate-hat', false]]]);
  });

  it('come back as far as they can have them, what they had on first, and what they wear by then stays on', async () => {
    dress(['hat', 'vest', 'sock'], 'vest');
    await leaveThings(leaving());
    const others = Array.from({ length: MAX_CLOTHES - 1 }, (_, i) => `new${i}`);
    dress(others);
    expect([await fetchClothes(), has()]).toEqual([null, [[...others, 'vest'], 'new0']]);
    expect([await fetchClothes(), waiting().map(({ what }) => what.id)]).toEqual(['clothes', ['crate-hat', 'crate-sock']]);
    dress([]);
    expect([await fetchClothes(), has(), waiting()]).toEqual([null, [['hat', 'sock'], null], []]);
  });

  it('stay as well where the game starts in another room than they were in, and with them if that cannot be written, or in no room that lasts', async () => {
    dress(['hat']);
    enter(new Y.Doc(), '');
    expect([await leaveThings(leaving()), has()]).toEqual([{ room: '', ...nothing }, [['hat'], 'hat']]);
    enter(home);
    full = true;
    expect([await leaveThings(leaving()), has()]).toEqual([{ room: 'home', ...nothing }, [['hat'], 'hat']]);
    full = false;
    enter(next);
    expect(await leaveIn('home')).toMatchObject({ room: 'home', clothes: 1, dress: [1] });
    expect([has(), waiting().map(({ room: where }) => where)]).toEqual([[[], null], ['home']]);
    enter(home);
    full = true;
    expect([await fetchClothes(), has()]).toEqual(['unsaved', [[], null]]);
    full = false;
    expect([await fetchClothes(), has()]).toEqual([null, [['hat'], 'hat']]);
  });
});

describe('a start in another room than they were in', () => {
  it('leaves it all in that, which hears of it on their next visit', async () => {
    await getJack();
    await pickUp('sofa', room());
    enter(next);
    expect(await leaveIn('home')).toMatchObject({ room: 'home', ore: oreOf({ iron: 3, ice: 12 }), held: [{ kind: 'sofa-back' }] });
    expect([readPack(), inArms(), crates(), waitingHere()]).toEqual([noOre(), null, [], []]);
    enter(home);
    settleMoves();
    expect(tendLeft()).toMatchObject({ ore: oreOf({ iron: 3, ice: 12 }), held: [{ kind: 'sofa-back' }] });
    await takeBack(left()[0].id);
    await fetchWaiting(waitingHere()[0].n);
    expect([readPack().ice, inArms()?.load?.id]).toEqual([12, 'sofa']);
  });

  it('is of no matter to who had nothing with them, or an empty jack', async () => {
    play(bo);
    await getJack();
    expect([await leaveIn('home'), inArms(), waiting(), cratedAll().crates.size]).toEqual([{ room: 'home', ...nothing }, null, [], 0]);
  });
});

describe('what waits for them', () => {
  it('is told once each time they come there, but not as they leave', async () => {
    expect(tendLeft()).toBeNull();
    await pickUp('chair', room());
    await leaveThings(leaving({ around: guest }));
    expect(tendLeft()).toBeNull();
    enter(next);
    expect(tendLeft()).toBeNull();
    enter(home);
    expect(tendLeft()).toEqual({ ore: oreOf({ iron: 3, ice: 12 }), held: [{ kind: 'armchair-left', id: 'chair', room: 'home' }] });
    expect(tendLeft()).toBeNull();
    // Bo hears nothing of that.
    play(bo);
    enter(home);
    expect(tendLeft()).toBeNull();
  });

  it('is known by the rooms that it is in, but for the one that they are in', async () => {
    await pickUp('chair', room());
    await leaveThings(leaving({ around: guest }));
    expect(leftElsewhere()).toEqual(new Map());
    enter(next);
    expect([...leftElsewhere()]).toEqual([['home', { ore: oreOf({ iron: 3, ice: 12 }), held: [{ kind: 'armchair-left', id: 'chair', room: 'home' }] }]]);
    enter(home);
    await takeBack(left()[0].id);
    enter(next);
    expect([...leftElsewhere()].map(([, things]) => [things.ore, isNothing(things)])).toEqual([[noOre(), false]]);
  });

  it('is forgotten once they took it out at another computer, and come there with this one', async () => {
    const { crate } = await leaveThings(leaving());
    play(ann, 'ann-too');
    enter(home);
    expect(tendLeft()?.ore.ice).toBe(12);
    await takeBack(crate!);
    expect(readPack().ice).toBe(12);
    play(ann, 'ann');
    enter(next);
    expect(leftElsewhere().get('home')?.ore.ice).toBe(12); // as far as this one knows
    enter(home);
    settleMoves();
    expect(tendLeft()).toBeNull();
    enter(next);
    await vi.waitFor(() => expect(leftElsewhere()).toEqual(new Map()));
    expect(readPack()).toEqual(noOre());
  });

  it('is an ordinary crate again once its owner sends it somewhere, or carries it off', async () => {
    const { crate } = await leaveThings(leaving());
    await pickUp(crate!, room());
    await setDown(beside, room());
    expect([crateOf(crate!)?.label.left, crateOf(crate!)?.ore.ice, await takeBack(crate!)]).toEqual([undefined, 12, { took: noOre(), rest: noOre() }]);
    await moveCargo(crate!, 'out', 'ice', 12, toBoth);
    const again = (await leaveThings(leaving())).crate;
    sendTo(again!, moon);
    expect(crateOf(again!)?.label).not.toHaveProperty('left');
  });
});
