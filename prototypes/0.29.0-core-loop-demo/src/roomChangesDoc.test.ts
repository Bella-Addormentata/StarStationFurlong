// roomChangesDoc.ts: several players' games in one room, each with its copy of the room's data; one of them is a
// changed one, that writes there whatever it likes.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { Member, decided, readCode, toChia } from './companyTestKit';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { noMaterials } from './moduleBuild';
import { changeId, signChange, type Change, type Draft } from './roomChanges';
import { SharesChain } from './sharesTestKit';

const DAY = 24 * 60 * 60_000;
let n = 0;
beforeAll(readCode, 60_000);
beforeEach(() => {
  beginGames();
  n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
});
afterEach(endGames);

const map = (member: Member, name: string): Y.Map<unknown> => member.rooms.get('hall')!.getMap(name);
const put = (member: Member, id: string, x = 0, kind = 'lamp-table'): void =>
  member.as(({ furnitureDoc }) => furnitureDoc.writeFurnitureItem({ id, kind: kind as 'lamp-table', pos: { x, z: 0 }, rot: 0, movable: true }));
const take = (member: Member, id: string): void => member.as(({ furnitureDoc }) => furnitureDoc.deleteFurnitureItem(id));
/** What stands there, and where. */
const stands = (member: Member): Record<string, number> => Object.fromEntries([...map(member, 'furniture')].map(([id, piece]) => [id, (piece as { x: number } | null)?.x ?? NaN]));
const lines = (member: Member): Change[] => [...map(member, 'changes').values()] as Change[];
/** A line of theirs that their game wouldn't write like that. */
const sign = (member: Member, draft: Draft): void => {
  const line = signChange(draft, (bytes) => member.as(({ keypair }) => keypair.signIdentity(bytes)));
  map(member, 'changes').set(changeId(line), line);
};
/** How often each of them has put something back. */
const puts = new Map<Member, number>();
/** So many seconds go by, in which they hear of each other's changes at once. */
async function live(members: readonly Member[], seconds: number, others: readonly Member[] = []): Promise<void> {
  for (let i = 0; i < seconds; i += 1) {
    for (const one of members) puts.set(one, (puts.get(one) ?? 0) + one.as(({ changes, books }) => (books.tendCompanies(), changes.tendRoomChanges())));
    const all = [...members, ...others];
    for (const one of all) for (const other of all) if (one !== other) one.meet(other, 'hall');
    await pass(1_000);
  }
}
/** Ann's hall with some things in it, and others who are there. The list has begun. */
async function hall(...names: string[]): Promise<Member[]> {
  puts.clear();
  const [ann, ...others] = await Promise.all(['Ann'].map((name) => Member.make(name)));
  for (const name of names) others.push(await Member.make(name));
  ann.own('hall').guard('hall');
  put(ann, 'sofa', 1, 'sofa-back');
  put(ann, 'lamp', 2);
  map(ann, 'roomInfo').set('name', 'Hall');
  for (const one of others) one.guard('hall');
  await live([ann, ...others], 20);
  expect(lines(ann).map(({ k, by }) => [k, by])).toEqual([['all', ann.key]]);
  return [ann, ...others];
}

describe('the list of a room', () => {
  it('begins once somebody who may build has been there for a while, and never by anybody else', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    ann.own('hall').guard('hall');
    put(ann, 'sofa', 1);
    ben.guard('hall');
    ann.meet(ben, 'hall');
    await live([ben], 60);
    expect(lines(ben)).toEqual([]);
    put(ben, 'chair'); // (nobody can tell yet that this isn't as it should be)
    await live([ann, ben], 15);
    expect(lines(ann)).toEqual([]);
    await live([ann, ben], 2);
    expect(lines(ben)).toHaveLength(1);
    expect(lines(ben)[0]).toMatchObject({ k: 'all', by: ann.key, is: { 'furniture/sofa': { x: 1 }, 'furniture/chair': { x: 0 } } });
    await live([ann, ben], 60);
    expect([lines(ann).length, puts.get(ben)]).toEqual([1, 0]);
  });

  it('waits until all there is of the room is here, and says nothing of a room without a deed', async () => {
    const ann = await Member.make('Ann');
    let isHere = false;
    ann.own('hall').guard('hall', new Set(), () => isHere);
    await live([ann], 40);
    expect(lines(ann)).toEqual([]);
    isHere = true;
    await live([ann], 17);
    expect(lines(ann)).toHaveLength(1);
    const ben = await Member.make('Ben');
    ben.guard('hall');
    await live([ben], 40);
    expect(lines(ben)).toEqual([]);
  });

  it('has each thing that whoever may build changes, as soon as they do', async () => {
    const [ann, ben] = await hall('Ben');
    put(ann, 'sofa', 3, 'sofa-back');
    take(ann, 'lamp');
    put(ann, 'chair', 4);
    map(ann, 'roomInfo').set('name', 'Pub');
    expect(lines(ann).slice(1).map((line) => 'is' in line && Object.keys(line.is))).toHaveLength(4);
    await live([ann, ben], 30);
    for (const one of [ann, ben]) {
      expect(stands(one)).toEqual({ sofa: 3, chair: 4 });
      expect([map(one, 'roomInfo').get('name'), puts.get(one)]).toEqual(['Pub', 0]);
    }
    // …and nothing twice, nor what isn't on it.
    const before = lines(ann).length;
    put(ann, 'chair', 4);
    map(ann, 'roomInfo').set('minClient', '1');
    map(ann, 'players').set('x', {});
    expect(lines(ann)).toHaveLength(before);
  });

  it('waits with what the player does before all of the room is here', async () => {
    const [ann] = await hall();
    let isHere = false;
    ann.guard('hall', new Set(), () => isHere);
    await pass(100);
    put(ann, 'chair', 4);
    await live([ann], 3);
    expect(lines(ann)).toHaveLength(1);
    isHere = true;
    await live([ann], 1);
    expect(lines(ann)).toHaveLength(2);
    expect(stands(ann).chair).toBe(4);
  });

  it('has who gets in as soon as the one with the deed has been there, whoever began it', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall');
    ann.lend(co, 'hall');
    ann.let(co, ben, 'build');
    ben.enter('hall');
    ann.meet(ben, 'hall');
    ben.guard('hall');
    await live([ben], 20);
    expect(lines(ben)).toMatchObject([{ k: 'all', by: ben.key }]);
    expect(lines(ben)[0]).not.toMatchObject({ of: expect.arrayContaining(['roomInfo/accessMode']) });
    ann.meet(ben, 'hall');
    ann.guard('hall');
    await live([ann, ben], 2);
    map(ann, 'roomInfo').set('accessMode', 'keyed');
    put(ann, 'chair', 4);
    await live([ann, ben], 10);
    expect(lines(ben)).toHaveLength(2);
    await live([ann, ben], 10);
    expect(lines(ben).slice(2)).toMatchObject([{ k: 'all', by: ann.key, of: ['roomInfo/accessMode'], is: { 'roomInfo/accessMode': 'keyed' } }]);
    map(ben, 'roomInfo').set('accessMode', 'public'); // (that takes the deed)
    await live([ann, ben], 12);
    expect([map(ben, 'roomInfo').get('accessMode'), stands(ben)]).toEqual(['keyed', { chair: 4 }]);
  });

  it('begins without the crates, which anybody may carry away', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    ann.own('hall').guard('hall');
    ben.guard('hall');
    put(ann, 'sofa', 1);
    put(ann, 'crate-1', 4, 'cargo-crate');
    await live([ann, ben], 20);
    expect(lines(ann)).toMatchObject([{ k: 'all', is: { 'furniture/sofa': { x: 1 } } }]);
    take(ben, 'crate-1');
    await live([ann, ben], 20);
    expect(stands(ann)).toEqual({ sofa: 1 });
  });

  it('has what another one puts there right after it began, by a clock that is ahead', async () => {
    const [ann, ben, cid] = [await Member.make('Ann'), await Member.make('Ben'), await Member.make('Cid')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall');
    ann.lend(co, 'hall');
    ann.let(co, ben, 'build');
    await skip(DAY);
    for (const one of [ann, ben, cid]) one.guard('hall');
    ann.game.ahead = 50 * 60_000;
    await live([ann], 17, [ben, cid]);
    expect(lines(ben)).toMatchObject([{ k: 'all', by: ann.key }]);
    put(ben, 'chair', 4);
    await live([ben, ann, cid], 15);
    for (const one of [ann, ben, cid]) expect([stands(one).chair, puts.get(one)], one.name).toEqual([4, 0]);
  });

  it('is one list, also where the room is bound again', async () => {
    const [ann] = await hall();
    ann.guard('hall');
    await live([ann], 2);
    put(ann, 'chair', 4);
    expect(lines(ann)).toHaveLength(2);
  });

  it('is said anew once it is long, and has the same things then', async () => {
    const [ann, ben] = await hall('Ben');
    for (let i = 1; i <= 310; i += 1) put(ann, `chair-${i}`, i % 5);
    await live([ann, ben], 5);
    expect(lines(ben).length).toBe(1 + 310 + 1);
    expect(lines(ben).filter(({ k }) => k === 'all')).toHaveLength(2);
    take(ben, 'chair-7');
    await live([ann, ben], 15);
    expect(Object.keys(stands(ann))).toHaveLength(312);
    // The old ones go a week later, once somebody comes by who may build there.
    await skip(8 * DAY);
    put(ann, 'sofa', 2, 'sofa-back');
    await live([ben], 3, [ann]);
    expect(lines(ben).length).toBeGreaterThan(300);
    await live([ann, ben], 3);
    expect(lines(ben).map(({ k }) => k).sort()).toEqual(['all', 'set']);
    expect([Object.keys(stands(ben)).length, stands(ben).sofa]).toEqual([312, 2]);
  });
});

/** From now on this game takes so long, ms, to check a signature. */
function slowly(member: Member, ms: () => number): void {
  member.as(({ keypair }) => {
    const check = keypair.fastStrictCheck;
    vi.spyOn(keypair, 'fastStrictCheck').mockImplementation((...all) => new Promise((go) => { setTimeout(go, ms()); }).then(() => check(...all) || undefined));
  });
}

describe('what a changed game writes into the room', () => {
  const mess = (eve: Member): void => {
    put(eve, 'sofa', -5, 'sofa-back');
    take(eve, 'lamp');
    put(eve, 'throne', 3);
    map(eve, 'roomInfo').set('name', 'Eve\'s');
    map(eve, 'roomInfo').set('accessMode', 'keyed');
    map(eve, 'windowLayout').set('w:1', { id: 'w:1' });
    map(eve, 'wallpaperLayout').set('walls', { v: 1, preset: 'x' });
    map(eve, 'racks').set('share', { share: 50 });
  };
  const isAsBefore = (one: Member): void => {
    expect(stands(one)).toEqual({ sofa: 1, lamp: 2 });
    expect([...['name', 'accessMode'].map((key) => map(one, 'roomInfo').get(key)), ...['windowLayout', 'wallpaperLayout', 'racks'].map((name) => map(one, name).size)])
      .toEqual(['Hall', undefined, 0, 0, 0]);
  };

  it('is put back by whoever may build there after two seconds', async () => {
    const [ann, eve] = await hall('Eve');
    mess(eve);
    await live([ann], 3, [eve]); // (she hears of it in the first of them)
    expect(stands(eve)).toEqual({ sofa: -5, throne: 3 });
    await live([ann], 1, [eve]);
    isAsBefore(ann);
    isAsBefore(eve);
    expect(puts.get(ann)).toBe(8);
  });

  it('is put back by any other player\'s game after five to ten, once', async () => {
    const [, ben, cid, eve] = await hall('Ben', 'Cid', 'Eve');
    mess(eve);
    await live([ben, cid], 4, [eve]);
    expect(stands(ben)).toEqual({ sofa: -5, throne: 3 });
    await live([ben, cid], 8, [eve]);
    for (const one of [ben, cid, eve]) isAsBefore(one);
    expect(puts.get(ben)! + puts.get(cid)!).toBeLessThan(17); // (both may do it at the same moment)
    // Their own games, too: whoever changed the code of only a part of theirs.
    mess(eve);
    await live([eve], 12);
    isAsBefore(eve);
  });

  it('may be a crate or a sack, as anybody may put those there, but not in the place of something else', async () => {
    const [ann, eve] = await hall('Eve');
    put(eve, 'crate-1', 4, 'cargo-crate');
    put(eve, 'can-1', 5, 'gas-can');
    put(eve, 'sofa', 4, 'cargo-crate');
    await live([ann], 5, [eve]);
    expect(stands(ann)).toEqual({ 'sofa': 1, 'lamp': 2, 'crate-1': 4, 'can-1': 5 });
    expect((map(eve, 'furniture').get('sofa') as { kind: string }).kind).toBe('sofa-back');
    // (Ann may do that.)
    put(ann, 'sofa', 3, 'cargo-crate');
    await live([ann], 5, [eve]);
    expect(stands(eve).sofa).toBe(3);
    expect(lines(ann).slice(1)).toMatchObject([{ is: { 'furniture/sofa': null } }]);
    put(ann, 'sofa', 1, 'sofa-back');
    take(ann, 'crate-1');
    await live([ann], 5, [eve]);
    expect([stands(eve)['crate-1'], lines(ann).length]).toEqual([undefined, 3]);
  });

  it('may be nonsense', async () => {
    const [ann, ben, eve] = await hall('Ben', 'Eve');
    map(ann, 'doorLayout').set('d:1', { id: 'd:1', wall: 'x+', lateral: 0, size: 'large', placed: true });
    await live([ann, ben], 3, [eve]);
    const junk = [5, 'x', {}, [], { kind: 7 }, { id: 'd:1', wall: 5 }, new Uint8Array(3), NaN, { measure: { cols: 1, rows: 1, x: 0, z: 'a' } }];
    for (const [i, value] of junk.entries()) {
      map(eve, 'furniture').set('sofa', value);
      map(eve, 'furniture').set(`junk-${i}`, value);
      map(eve, 'doorLayout').set('d:1', value);
      map(eve, 'changes').set(`junk-${i}`, value);
      await live([ben], 1, [eve]);
    }
    await live([ben], 60, [eve]);
    expect(stands(ben)).toEqual({ sofa: 1, lamp: 2 });
    expect([...map(ben, 'doorLayout').keys()]).toEqual(['d:1']);
    expect(map(ben, 'doorLayout').get('d:1')).toMatchObject({ wall: 'x+' });
    expect(lines(ben).filter((line) => typeof line === 'object' && 'k' in line)).toHaveLength(2);
  });

  it('is put back more and more slowly, however long it goes on', async () => {
    const [ann, ben, eve] = await hall('Ben', 'Eve');
    for (let i = 0; i < 600; i += 1) {
      if (stands(eve).sofa === 1) put(eve, 'sofa', -5, 'sofa-back');
      await live([ben], 1, [eve]);
    }
    expect(puts.get(ben)).toBeGreaterThan(15);
    expect(puts.get(ben)).toBeLessThan(30);
    await live([ann, ben], 35, [eve]);
    expect(stands(eve).sofa).toBe(1);
    // Ten minutes later it is done as soon as the first time.
    await live([ann, ben], 600);
    put(eve, 'sofa', -5, 'sofa-back');
    await live([ann], 4, [eve]);
    expect(stands(eve).sofa).toBe(1);
  });

  it('may be the mark on a rack, for robots that load ferries', async () => {
    const [ann, ben, eve] = await hall('Ben', 'Eve');
    const marks = (one: Member): string[] => [...map(one, 'racks').keys()].filter((key) => key.startsWith('out:'));
    put(ann, 'r:1', 3, 'cargo-rack');
    put(ann, 'r:2', 4, 'cargo-rack');
    ann.as(({ warehouseDoc }) => (warehouseDoc.bindWarehouseDoc(ann.rooms.get('hall')!), warehouseDoc.markOut('r:1', true)));
    await live([ann, ben], 2, [eve]);
    map(eve, 'racks').delete('out:r:1');
    map(eve, 'racks').set('out:r:2', true);
    await live([ben], 12, [eve]);
    expect([marks(ben), puts.get(ben)]).toEqual([['out:r:1'], 2]);
    // It goes with the rack.
    ann.as(({ warehouseDoc }) => warehouseDoc.forgetLogs('r:1'));
    take(ann, 'r:1');
    await live([ann, ben], 30, [eve]);
    expect([marks(ben), Object.keys(stands(ben)), puts.get(ann), puts.get(ben)]).toEqual([[], ['sofa', 'lamp', 'r:2'], 0, 2]);
  });

  it('may be the list itself: the lines come back, and what Eve signs is nothing', async () => {
    const [ann, ben, eve] = await hall('Ben', 'Eve');
    put(ann, 'chair', 4);
    await live([ann, ben], 2, [eve]);
    map(eve, 'changes').clear();
    mess(eve);
    // (Her own game would sign it, if it let her.)
    eve.as(({ changes }) => changes.tendRoomChanges());
    await live([ben], 12, [eve]);
    expect(lines(eve)).toHaveLength(2);
    expect(stands(eve)).toEqual({ sofa: 1, lamp: 2, chair: 4 });
    // Not all the time.
    for (let i = 0; i < 120; i += 1) {
      map(eve, 'changes').clear();
      await live([ben], 1, [eve]);
    }
    await live([ben], 60, [eve]);
    expect(lines(eve)).toHaveLength(2);
  });

  it('is put back also where it changes all the time', async () => {
    const [, ben, eve] = await hall('Ben', 'Eve');
    let times = 0;
    map(ben, 'furniture').observe((_, { local }) => { times += local ? 1 : 0; });
    for (let i = 0; i < 120; i += 1) {
      put(eve, 'sofa', 2 + (i % 2), 'sofa-back');
      ben.meet(eve, 'hall');
      await live([ben], 1);
    }
    // (After 5 to 10 s, 10 to 20, 20 to 30, 30, …)
    expect(times).toBeGreaterThan(3);
    expect(times).toBeLessThan(7);
    // Ten minutes later all of that is forgotten.
    await live([ben], 35, [eve]);
    expect(stands(eve).sofa).toBe(1);
    await skip(11 * 60_000);
    put(eve, 'sofa', 2, 'sofa-back');
    await live([ben], 12, [eve]);
    expect(stands(eve).sofa).toBe(1);
  });

  it('is left a while each time, also what was wrong for a moment before', async () => {
    const [, ben, eve] = await hall('Ben', 'Eve');
    put(eve, 'sofa', 2, 'sofa-back');
    await live([ben], 3, [eve]);
    put(eve, 'sofa', 1, 'sofa-back');
    await live([ben], 30, [eve]);
    put(eve, 'sofa', 2, 'sofa-back');
    await live([ben], 5, [eve]);
    expect([stands(ben).sofa, puts.get(ben)]).toEqual([2, 0]);
    await live([ben], 7, [eve]);
    expect([stands(eve).sofa, puts.get(ben)]).toEqual([1, 1]);
  });

  it('is told as that, but not what two who may both changed before they heard of each other', async () => {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    const co = ann.found('Acme');
    ann.lend(co, 'hall');
    ann.let(co, ben, 'build');
    await live([ann, ben, cid], 3);
    // (Of the room's data one of the two is left, whichever was the later one.)
    for (const [first, then] of [[ann, ben], [ben, ann]]) {
      put(first, 'lamp', -1);
      await pass(1_000);
      put(then, 'lamp', 5);
      await live([ann, ben, cid], 15);
      for (const one of [ann, ben, cid]) expect([stands(one).lamp, puts.get(one)], one.name).toEqual([5, 0]);
      put(ann, 'lamp', 2);
      await live([ann, ben, cid], 2);
    }
    // Cid says that he put it there, but he may not.
    put(cid, 'lamp', 3);
    sign(cid, { v: 1, k: 'set', room: 'hall', by: cid.key, at: Date.now(), is: { 'furniture/lamp': map(cid, 'furniture').get('lamp') } });
    await live([ann], 20, [cid]);
    expect([stands(cid).lamp, puts.get(ann)]).toEqual([2, 1]);
  });

  it('may be the list itself, again and again, and then it isn\'t put back all the time', async () => {
    const [ann, eve] = await hall('Eve');
    let times = 0;
    map(ann, 'changes').observe((_, { local }) => { times += local ? 1 : 0; });
    for (let i = 0; i < 50; i += 1) {
      map(eve, 'changes').clear();
      await live([ann], 1, [eve]);
    }
    expect(times).toBe(1);
    await live([ann], 62, [eve]);
    expect([times, lines(eve).length]).toEqual([2, 1]);
  });

  it('is not signed by whoever says a long list anew', async () => {
    const [ann, eve] = await hall('Eve');
    for (let i = 1; i < 300; i += 1) put(ann, `chair-${i % 200}`, i % 7);
    await live([ann], 3, [eve]);
    expect(lines(ann)).toHaveLength(300);
    // Eve's things come in just before the last line that is too many. (That may be of somebody whose word on it is
    // still on its way, so the list waits.)
    const anew = (): number => lines(ann).filter(({ k }) => k === 'all').length - 1;
    put(eve, 'throne', 3);
    await live([ann], 2, [eve]);
    put(ann, 'lamp', 3);
    await live([ann], 1, [eve]);
    expect([anew(), stands(ann).throne]).toEqual([0, 3]);
    await live([ann], 2, [eve]);
    expect([anew(), stands(ann).throne]).toEqual([1, undefined]);
    for (let i = 1; i < 300; i += 1) put(ann, `chair-${i % 200}`, i % 6);
    put(eve, 'sofa', -5, 'sofa-back');
    put(eve, 'stool', 5); // (these come in at the same moment as the list is too long)
    ann.meet(eve, 'hall');
    await live([ann], 12, [eve]);
    expect(anew()).toBe(2);
    expect(stands(eve)).toMatchObject({ sofa: 1, lamp: 3 });
    for (const id of ['throne', 'stool']) expect(stands(eve)).not.toHaveProperty(id);
  }, 30_000); // 600 signed lines: about 1.5 s alone, and 4 to 5 s on a slow runner

  it('is none of that, as long as only half of the list was read', async () => {
    const [ann, ben] = await hall('Ben');
    for (let i = 0; i <= 5; i += 1) put(ann, 'sofa', i - 5, 'sofa-back');
    await live([ann, ben], 2);
    await ben.reload();
    slowly(ben, () => 2_000);
    ben.enter('hall').guard('hall');
    for (let i = 0; i < 14; i += 1) {
      put(ann, 'lamp', i % 3); // (each new line has the game look at all that it knows by then)
      await live([ann, ben], 1);
    }
    expect([puts.get(ben), stands(ann).sofa]).toEqual([0, 0]);
  });

  it('may be so much that reading it takes for ever, and what is known already is put back all the same', async () => {
    const [, ben, eve] = await hall('Ben', 'Eve');
    let ms = 0;
    slowly(ben, () => ms);
    ms = DAY;
    sign(eve, { v: 1, k: 'set', room: 'hall', by: eve.key, at: Date.now(), is: { 'furniture/throne': null } });
    put(eve, 'throne', 3);
    await live([ben], 15, [eve]);
    expect(stands(eve)).toEqual({ sofa: 1, lamp: 2 });
  });

  it('may be lines that others signed, or say they did', async () => {
    const [ann, ben, eve] = await hall('Ben', 'Eve');
    put(ann, 'chair', 4);
    await live([ann, ben], 2, [eve]);
    const [first] = lines(eve);
    const forged = { ...first, k: 'set', at: Date.now(), is: { 'furniture/sofa': null } } as Change;
    map(eve, 'changes').set(changeId(forged), forged);
    map(eve, 'changes').set('copy', first);
    take(eve, 'sofa');
    await live([ben], 15, [eve]);
    expect(stands(eve)).toEqual({ sofa: 1, lamp: 2, chair: 4 });
    expect(map(eve, 'changes').size).toBe(2);
  });

  it('is found by a player who comes back, though nobody was there who knew', async () => {
    const [ann, eve] = await hall('Eve');
    put(ann, 'chair', 4);
    const before = Y.encodeStateAsUpdate(ann.rooms.get('hall')!);
    await live([ann], 1, [eve]);
    // Ann goes. Eve takes all of the list out, and moves things about.
    map(eve, 'changes').clear();
    mess(eve);
    // Ann's computer has the room as it was, and then hears what became of it.
    await ann.reload();
    const doc = new Y.Doc();
    Y.applyUpdate(doc, before);
    ann.rooms.set('hall', doc);
    ann.guard('hall');
    ann.meet(eve, 'hall'); // (at once, before her game has checked any signature)
    expect(stands(ann)).toEqual({ sofa: -5, throne: 3, chair: 4 });
    // (Not at once: she may have missed that somebody else was let build there.)
    await live([ann], 4, [eve]);
    expect(stands(eve).sofa).toBe(-5);
    await live([ann], 8, [eve]);
    expect(stands(eve)).toEqual({ sofa: 1, lamp: 2, chair: 4 });
    expect(map(eve, 'roomInfo').get('name')).toBe('Hall');
  });
});

describe('whoever may no longer build there', () => {
  /** Ben manages Ann's company, that the hall is lent to, and has put up a chair there. Cid is there, too. */
  async function managed(): Promise<{ co: string; ann: Member; ben: Member; cid: Member }> {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    const co = ann.found('Acme');
    ann.lend(co, 'hall');
    const all = [ann, ben, cid];
    await live(all, 2);
    ann.hire(co, ben);
    await live(all, 2);
    expect(ben.may()).toBe('build,fly');
    put(ben, 'chair', 4);
    await live(all, 12);
    expect([stands(cid).chair, puts.get(cid)]).toEqual([4, 0]);
    return { co, ann, ben, cid };
  }

  it('leaves what they built, and can build no more, also with a date from before', async () => {
    const { co, ann, ben, cid } = await managed();
    const forged = ben.as(() => Date.now());
    await live([ann, ben, cid], 5);
    ann.fire(co, ben);
    await live([ann, cid], 7, [ben]);
    expect(lines(cid).filter(({ k }) => k === 'ends')).toMatchObject([{ by: ann.key, who: ben.key, keeps: [expect.any(String)] }]);
    expect(stands(cid)).toEqual({ sofa: 1, lamp: 2, chair: 4 });
    // Ben's game is a changed one: it signs with a date from when he could.
    const throne = { kind: 'lamp-table', x: -5, z: 0, rot: 0, movable: true };
    sign(ben, { v: 1, k: 'set', room: 'hall', by: ben.key, at: forged, is: { 'furniture/throne': throne } });
    map(ben, 'furniture').set('throne', throne);
    await live([cid], 15, [ann, ben]);
    expect(stands(ann)).toEqual({ sofa: 1, lamp: 2, chair: 4 });
    expect(stands(ben)).toEqual({ sofa: 1, lamp: 2, chair: 4 });
  });

  it('has what they did while they knew nothing of it put back, once the others hear of both', async () => {
    const { co, ann, ben, cid } = await managed();
    ann.fire(co, ben);
    await live([ann, cid], 5);
    // Ben, whose computer has had no link, goes on.
    put(ben, 'sofa', -5, 'sofa-back');
    await live([ben], 20);
    expect([stands(ben).sofa, ben.may()]).toEqual([-5, 'build,fly']);
    await live([ann, ben, cid], 15);
    for (const one of [ann, ben, cid]) expect(stands(one), one.name).toEqual({ sofa: 1, lamp: 2, chair: 4 });
  });

  it('is not everybody that a game hears of late: another manager comes back, and leaves what the new one built', async () => {
    const { co, ann, ben, cid } = await managed();
    ann.let(co, cid, 'build');
    await live([ann, ben, cid], 3);
    // Cid's computer knows the hall and the book from before Ben was a manager.
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(cid.rooms.get('hall')!));
    for (const [key, line] of [...doc.getMap<{ k: string }>('company')]) if (line.k === 'hire') doc.getMap('company').delete(key);
    cid.game.kept.set('ssf-company-books', JSON.stringify((JSON.parse(cid.game.kept.get('ssf-company-books')!) as { k: string }[][]).map((book) => book.filter(({ k }) => k !== 'hire'))));
    await cid.reload();
    cid.rooms.set('hall', doc);
    cid.guard('hall');
    await live([cid], 4);
    expect([ben.may(), cid.may(), puts.get(cid)]).toEqual(['build,fly', 'build', 0]);
    expect(stands(cid).chair).toBe(4);
    // Then he hears of it.
    for (const [key, line] of ben.rooms.get('hall')!.getMap('company')) if (!doc.getMap('company').has(key)) doc.getMap('company').set(key, line);
    await live([cid], 20);
    expect([stands(cid).chair, puts.get(cid)]).toEqual([4, 0]);
  });

  it('leaves all they built, though the clocks of both were ahead of the one\'s who notes it', async () => {
    const { co, ann, ben, cid } = await managed();
    ann.let(co, cid, 'build');
    await live([ann, ben, cid], 3);
    await skip(DAY);
    ben.game.ahead = 40 * 60_000;
    put(ben, 'chair', 5);
    ann.game.ahead = 50 * 60_000;
    ann.fire(co, ben);
    await live([cid], 15, [ann, ben]);
    const [noted, ...more] = lines(cid).filter(({ k }) => k === 'ends');
    expect(more).toEqual([]);
    expect(noted).toMatchObject({ by: cid.key, keeps: [expect.any(String), expect.any(String)] });
    expect(noted.at).toBeGreaterThan(Date.now() + 49 * 60_000);
    expect([stands(cid).chair, puts.get(cid)]).toEqual([5, 0]);
  });

  it('may do so again as soon as they are let, and what was noted stays good', async () => {
    const { co, ann, ben, cid } = await managed();
    ann.fire(co, ben);
    await live([ann, ben, cid], 5);
    ann.let(co, ben, 'build');
    await live([ann, ben, cid], 3);
    put(ben, 'lamp', 5);
    await live([ann, ben, cid], 15);
    for (const one of [ann, ben, cid]) expect(stands(one), one.name).toEqual({ sofa: 1, lamp: 5, chair: 4 });
    expect(puts.get(cid)).toBe(0);
    ann.let(co, ben);
    await live([ann, ben, cid], 20);
    expect(stands(cid)).toEqual({ sofa: 1, lamp: 5, chair: 4 });
    expect(lines(cid).filter(({ k }) => k === 'ends').map((line) => 'keeps' in line && line.keeps.length)).toEqual([1, 2]);
  });

  it('may do so again, and what they dated back meanwhile is nothing still', async () => {
    const { co, ann, ben, cid } = await managed();
    await skip(DAY);
    const forged = ben.as(() => Date.now());
    await skip(DAY);
    ann.fire(co, ben);
    await live([ann, ben, cid], 5);
    const throne = { kind: 'lamp-table', x: -5, z: 0, rot: 0, movable: true };
    sign(ben, { v: 1, k: 'set', room: 'hall', by: ben.key, at: forged, is: { 'furniture/lamp': throne } });
    await live([ann, ben, cid], 5);
    await skip(DAY);
    ann.let(co, ben, 'build');
    await live([ann, ben, cid], 20);
    for (const one of [ann, ben, cid]) expect([stands(one), puts.get(one)], one.name).toEqual([{ sofa: 1, lamp: 2, chair: 4 }, 0]);
  });

  it('can\'t date anything back, also where they never changed anything there', async () => {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    const co = ann.found('Acme');
    ann.lend(co, 'hall');
    ann.let(co, ben, 'build');
    ann.hire(co, cid);
    await live([ann, ben, cid], 3);
    await skip(DAY);
    const forged = ann.as(() => Date.now());
    await skip(DAY);
    ann.let(co, ben, 'fly');
    ann.fire(co, cid);
    await live([ann, ben, cid], 5);
    expect(lines(ann).filter(({ k }) => k === 'ends').map((line) => 'who' in line && [line.by, line.who, line.keeps]).sort()).toEqual([[ann.key, ben.key, []], [ann.key, cid.key, []]].sort());
    for (const [one, x] of [[ben, -5], [cid, -4]] as const) sign(one, { v: 1, k: 'set', room: 'hall', by: one.key, at: forged, is: { 'furniture/lamp': { kind: 'lamp-table', x, z: 0, rot: 0, movable: true } } });
    await live([ann, ben, cid], 20);
    for (const one of [ann, ben, cid]) expect([stands(one), puts.get(one)], one.name).toEqual([{ sofa: 1, lamp: 2 }, 0]);
    // (It is noted once.)
    await live([ann, ben, cid], 60);
    expect(lines(ann).filter(({ k }) => k === 'ends')).toHaveLength(2);
  });

  it('is of no matter where the list began after that', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall').lend(co, 'hall');
    ann.let(co, ben, 'build');
    const forged = ann.as(() => Date.now());
    await skip(DAY);
    ann.let(co, ben);
    for (const one of [ann, ben]) one.guard('hall');
    await live([ann, ben], 30);
    sign(ben, { v: 1, k: 'set', room: 'hall', by: ben.key, at: forged, is: { 'furniture/lamp': { kind: 'lamp-table', x: 1, z: 0, rot: 0, movable: true } } });
    await live([ann, ben], 20);
    expect([lines(ann).filter(({ k }) => k !== 'set').map(({ k }) => k), stands(ann)]).toEqual([['all'], {}]);
  });

  it('can\'t say either, with a date from before, that they had let somebody else build there', async () => {
    const { co, ann, ben, cid } = await managed();
    await skip(DAY);
    const [book, forged] = [ben.company(co)!, ben.as(() => Date.now())];
    await skip(DAY);
    ann.fire(co, ben);
    await live([ann, ben, cid], 5);
    ben.sign(({ book: { letDo } }) => letDo(book, { key: ben.key, now: forged }, cid.key, 'Cid', ['build']));
    sign(cid, { v: 1, k: 'set', room: 'hall', by: cid.key, at: forged + 5, is: { 'furniture/lamp': { kind: 'lamp-table', x: -4, z: 0, rot: 0, movable: true } } });
    await live([ann, ben, cid], 20);
    for (const one of [ann, ben, cid]) expect([stands(one), puts.get(one)], one.name).toEqual([{ sofa: 1, lamp: 2, chair: 4 }, 0]);
  });

  it('was a manager, and what others built stays whom they let do that', async () => {
    const { co, ann, ben, cid } = await managed();
    ben.let(co, cid, 'build');
    await live([ann, ben, cid], 3);
    await skip(DAY);
    put(cid, 'plant', 5);
    await live([ann, ben, cid], 3);
    ben.let(co, cid, 'build', 'fly');
    await live([ann, ben, cid], 3);
    await skip(DAY);
    ann.fire(co, ben);
    await live([ann, ben, cid], 20);
    expect(cid.may()).toBe('build,fly');
    for (const one of [ann, ben, cid]) expect([stands(one), puts.get(one)], one.name).toEqual([{ sofa: 1, lamp: 2, chair: 4, plant: 5 }, 0]);
  });

  it('gave the room away: all is as it was, and the next owner goes on from there', async () => {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    ann.as(({ deeds }) => deeds.giveDeed(ann.rooms.get('hall')!, 'hall', ben.key));
    map(ann, 'players').set('Ben', { name: 'Ben', keyB64: ben.key });
    map(ann, 'roomInfo').set('owner', 'Ben');
    await live([ann, ben, cid], 20);
    put(ben, 'lamp', 5);
    put(ann, 'sofa', -5, 'sofa-back');
    await live([ann, ben, cid], 15);
    for (const one of [ann, ben, cid]) expect(stands(one), one.name).toEqual({ sofa: 1, lamp: 5 });
    expect(lines(cid).filter(({ k }) => k === 'ends')).toMatchObject([{ by: ben.key, who: ann.key }]);
  });

  it('is not the one who has the wrong time', async () => {
    const { ann, ben, cid } = await managed();
    await skip(DAY);
    ann.game.ahead = 50 * 60_000;
    put(ann, 'chair', 1);
    await live([ann, ben, cid], 2);
    ben.game.ahead = -30 * 60_000;
    put(ben, 'chair', 2);
    await live([ann, ben, cid], 15);
    for (const one of [ann, ben, cid]) expect([stands(one).chair, puts.get(one)], one.name).toEqual([2, 0]);
  });
});

describe('in a room of a company whose shares are on Chia', () => {
  /** The hall is lent to Ann's company. There Ben became a manager while its shares had numbers, and Cid by a vote on
   *  Chia. Ben's node is on no test network, so his game can't tell who may build there now. Nor can Dee's, who only came
   *  by; nor Eve. */
  async function there(): Promise<{ ann: Member; ben: Member; cid: Member; dee: Member; eve: Member }> {
    const chain = new SharesChain(() => Date.now());
    const [ann, ben, cid, dee, eve] = await hall('Ben', 'Cid', 'Dee', 'Eve');
    for (const one of [ann, cid]) one.on(chain);
    const all = [ann, ben, cid, dee, eve];
    const co = ann.found('Acme');
    ann.lend(co, 'hall');
    ann.hire(co, ben);
    await live(all, 2);
    await toChia(chain, [ann], co);
    await decided(chain, [ann], co, ann.hire(co, cid));
    await live(all, 5);
    expect(all.map((one) => one.company(co)?.unread)).toEqual([false, true, false, true, true]);
    expect([ann, ben, cid].map((one) => one.may())).toEqual(Array(3).fill('build,fly'));
    return { ann, ben, cid, dee, eve };
  }

  it('is put back by whoever can look there, and by nobody else', async () => {
    const { ann, ben, cid, dee, eve } = await there();
    put(cid, 'chair', 4);
    put(eve, 'throne', 3);
    await live([ben, dee], 20, [ann, cid, eve]);
    expect(stands(dee)).toEqual({ sofa: 1, lamp: 2, chair: 4, throne: 3 });
    await live([cid], 15, [ann, ben, dee, eve]);
    for (const one of [ann, ben, cid, dee, eve]) expect(stands(one), one.name).toEqual({ sofa: 1, lamp: 2, chair: 4 });
    expect([puts.get(ben), puts.get(dee)]).toEqual([0, 0]);
  });

  it('has all that somebody changes who can\'t look there, also where it is as it was by all that they know', async () => {
    const { ann, ben, cid, dee, eve } = await there();
    put(cid, 'lamp', 5);
    await live([ann, ben, cid], 5, [dee, eve]);
    put(ben, 'lamp', 2); // (Cid isn't a manager, for all that Ben's game knows. So it was there all the time.)
    await live([ann, ben, cid], 20, [dee, eve]);
    for (const one of [ann, ben, cid]) expect([stands(one).lamp, puts.get(one)], one.name).toEqual([2, 0]);
  });
});

it('is good from the moment that somebody is let build there, by the clock of who let them', async () => {
  const [ann, ben, cid] = await hall('Ben', 'Cid');
  const co = ann.found('Acme');
  ann.lend(co, 'hall');
  await skip(DAY);
  ann.game.ahead = 50 * 60_000;
  ann.let(co, ben, 'build');
  await live([ann, ben, cid], 2);
  put(ben, 'chair', 4);
  await live([ann, ben, cid], 15);
  for (const one of [ann, ben, cid]) expect([stands(one).chair, puts.get(one)], one.name).toEqual([4, 0]);
});

describe('what the game does of itself', () => {
  it('is no wrong: a module made longer, by whoever is there as the robots are done', async () => {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    map(ann, 'floorPlan').set('dims', { cols: 2, rows: 2 });
    ann.as(({ doors }) => doors.seedDoorLayoutDefaults());
    map(ann, 'windowLayout').set('w:1', { id: 'w:1', surface: 'wall-pos', along: 1, across: 1, w: 1, h: 1, r: 0 });
    put(ann, 'chair', 4);
    const old = (({ measure, ...rest }: { measure?: unknown }) => rest)(map(ann, 'furniture').get('chair') as object);
    map(ann, 'furniture').set('chair', old); // (from before rooms had a length)
    await live([ann, ben, cid], 3);
    const before = JSON.stringify([...map(cid, 'furniture')]);
    ben.as(({ length }) => {
      expect(length.endLengthJob('hall', { kind: 'length', roomId: 'hall', end: 'y+', to: { cols: 2, rows: 3 }, dims: { cols: 2, rows: 2 }, name: 'Hall', steps: [], startedAt: Date.now(), waived: {} } as never)).toBeNull();
    });
    expect(JSON.stringify([...map(ben, 'furniture')])).not.toBe(before);
    await live([ann, ben, cid], 30);
    expect([ann, ben, cid].map((one) => puts.get(one))).toEqual([0, 0, 0]);
    expect(JSON.stringify([...map(cid, 'furniture')])).not.toBe(before);
    expect(map(cid, 'doorLayout').size).toBeGreaterThan(3);
    // What somebody puts there without a right is none of Ann's either, as her own game ends such a job.
    map(cid, 'furniture').set('throne', { kind: 'lamp-table', x: -5, z: 0, rot: 0, movable: true });
    ann.meet(cid, 'hall');
    ann.as(({ length }) => {
      expect(length.endLengthJob('hall', { kind: 'length', roomId: 'hall', end: 'y+', to: { cols: 2, rows: 4 }, dims: { cols: 2, rows: 3 }, name: 'Hall', steps: [], startedAt: Date.now(), waived: {} } as never)).toBeNull();
    });
    await live([ann, ben], 5, [cid]);
    expect(Object.keys(stands(cid)).sort()).toEqual(['chair', 'lamp', 'sofa']);
    // …and what somebody moves after that comes back to where it is now.
    const now = JSON.stringify(ann.as(({ furnitureDoc }) => [...furnitureDoc.readAllFurniture()].sort()));
    put(cid, 'chair', -5);
    await live([ann, ben], 15, [cid]);
    expect(JSON.stringify(cid.as(({ furnitureDoc }) => [...furnitureDoc.readAllFurniture()].sort()))).toBe(now);
  });

  it('is no wrong: what an old room has written down in its own way, put down anew as the room gets another length', async () => {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    map(ann, 'floorPlan').set('dims', { cols: 2, rows: 2 });
    // Doors two by two, as an old casino had them, one of which was dragged along when that was written elsewhere, a
    // door between two tiles, and a machine in a rack.
    for (const one of [ann, ben, cid]) one.as(({ doors }) => doors.setLegacyRoomDoorLayout('casino-pairs'));
    map(ann, 'doorLayout').set('north', { id: 'north', wall: 'y-', lateral: 0, size: 'large' });
    map(ann, 'floorPlan').set('door:east', { x: 6, z: 2 });
    map(ann, 'doorLayout').set('d:1', { id: 'd:1', wall: 'x-', lateral: 1.5, size: 'small' });
    map(ann, 'doorLayout').set('east', { id: 'east', wall: 'x+', lateral: 0, size: 'large' });
    put(ann, 'rack', 4, 'machine-rack');
    map(ann, 'furniture').set('box', { kind: 'electrolysis-small', x: -4, z: 1, rot: 1, movable: true, bay: 'rack:0' });
    await live([ann, ben, cid], 3);
    const doorsOf = (one: Member): Array<[string, string, number]> =>
      one.as(({ doors }) => [...doors.readAllDoorLayout()].map(([id, { wall, lateral }]): [string, string, number] => [id, wall, lateral]).sort(([a], [b]) => (a < b ? -1 : 1)));
    const before = doorsOf(cid);
    ben.as(({ length }) => {
      expect(length.endLengthJob('hall', { kind: 'length', roomId: 'hall', end: 'x+', to: { cols: 3, rows: 2 }, dims: { cols: 2, rows: 2 }, name: 'Hall', steps: [], startedAt: Date.now(), waived: {} } as never)).toBeNull();
    });
    await live([ann, ben, cid], 20);
    expect([ann, ben, cid].map((one) => puts.get(one))).toEqual([0, 0, 0]);
    expect(map(cid, 'floorPlan').has('door:east')).toBe(false);
    // Eve drags the door in the old way, and takes the box out of the rack.
    const doors = doorsOf(cid);
    expect(doors).toEqual(before.map(([id, wall, lateral]) => [id, wall, wall === 'y-' ? lateral - 3 : lateral])); // (the middle is elsewhere now)
    map(cid, 'floorPlan').set('door:east', { x: 9, z: -2 });
    expect(doorsOf(cid)).not.toEqual(doors);
    map(cid, 'furniture').set('box', { kind: 'electrolysis-small', x: 4, z: 0, rot: 0, movable: true });
    map(cid, 'doorLayout').set('d:1', { id: 'd:1', wall: 'x-', lateral: -2, size: 'large' });
    expect(doorsOf(cid)).not.toEqual(doors);
    await live([ben], 15, [cid]);
    expect(doorsOf(cid)).toEqual(doors);
    expect(map(cid, 'furniture').get('box')).toMatchObject({ bay: 'rack:0' });
  });

  it('is no wrong: a vat that robots built, which the next one who may build there signs', async () => {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    put(ann, 'site-1', 3, 'vat-site');
    await live([ann, ben, cid], 2);
    const vat = { ...(map(ben, 'furniture').get('site-1') as object), kind: 'clone-vat' };
    ben.rooms.get('hall')!.transact(() => {
      map(ben, 'furniture').set('clone-site-1', vat);
      map(ben, 'furniture').delete('site-1');
      map(ben, 'moduleBuild').set('done:vat:site-1', { job: 'vat:site-1', used: noMaterials(), back: noMaterials() });
    });
    await live([ben, cid], 20);
    expect(stands(cid)).toEqual({ 'sofa': 1, 'lamp': 2, 'clone-site-1': 3 });
    expect(lines(cid)).toHaveLength(1);
    await live([ann, ben, cid], 3);
    expect(lines(cid).slice(1)).toMatchObject([{ by: ann.key, is: { 'furniture/clone-site-1': { kind: 'clone-vat' } } }]);
    take(cid, 'clone-site-1');
    map(cid, 'furniture').set('clone-site-2', vat); // (no job put that there)
    map(cid, 'moduleBuild').set('done:vat:site-5', { job: 'vat:site-5', used: noMaterials(), back: noMaterials() });
    map(cid, 'furniture').set('clone-site-5', { ...vat, kind: 'quad-vat' }); // (that was the price of a clone vat)
    map(cid, 'moduleBuild').set('done:vat:site-3', { job: 'vat:site-3', used: noMaterials(), back: noMaterials() });
    map(cid, 'furniture').set('clone-site-3', { ...vat, kind: 'lamp-table' });
    map(cid, 'moduleBuild').set('done:vat:4', { job: 'vat:4', used: noMaterials(), back: noMaterials() });
    map(cid, 'furniture').set('other-4', vat);
    await live([ben], 12, [cid]);
    expect(stands(ben)).toEqual({ 'sofa': 1, 'lamp': 2, 'clone-site-1': 3 });
  });

  it('is no wrong: the one door that somebody came in by, in a room that has lost all of its own', async () => {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    const door = (id: string, label?: string): unknown => map(ben, 'doorLayout').set(id, { id, wall: 'x+', lateral: 0, size: 'large', placed: true, ...(label && { label }) });
    // (Somebody says that the room has none, where it doesn't say itself.)
    map(cid, 'doorLayout').set('__meta', { v: 1 });
    await live([ben], 15, [cid]);
    expect(map(cid, 'doorLayout').size).toBe(0);
    door('d:1');
    await live([ben, cid], 15);
    expect([...map(cid, 'doorLayout').keys()]).toEqual(['d:1']);
    await live([ann, ben, cid], 3);
    door('d:2');
    door('d:1', 'To Cid');
    await live([ann, ben, cid], 5);
    expect([...map(cid, 'doorLayout')]).toMatchObject([['d:1', { label: 'To Cid' }]]);
  });

  it('is no wrong: a table that stays where it is for as long as a game holds it there', async () => {
    const [ann, ben, cid] = await hall('Ben', 'Cid');
    const held = new Set(['craps']);
    put(ann, 'craps', 4, 'craps-table');
    await live([ann, ben, cid], 2);
    for (const one of [ann, ben, cid]) one.guard('hall', held);
    await pass(100);
    const table = map(ann, 'furniture').get('craps');
    take(ann, 'craps');
    await live([ann, ben, cid], 2);
    map(ben, 'furniture').set('craps', table);
    await live([ann, ben, cid], 20);
    expect(stands(cid)).toEqual({ sofa: 1, lamp: 2, craps: 4 });
    held.clear();
    await live([ann, ben, cid], 20);
    expect(stands(cid)).toEqual({ sofa: 1, lamp: 2 });
  });
});

it('is told to whoever may build there', async () => {
  const [ann] = await hall();
  expect([1, 3].map((things) => ann.as(({ changes }) => changes.putBackWords(things)))).toEqual([
    '✍️ Somebody changed something here who may not build in this room. The game has put it back.',
    '✍️ Somebody changed 3 things here who may not build in this room. The game has put them back.',
  ]);
});
