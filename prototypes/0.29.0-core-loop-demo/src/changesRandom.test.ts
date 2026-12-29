// Random stories of a room whose list is kept by several games (roomChangesDoc.ts): of who has it, two others that a
// company of theirs lets build there now and then, and a visitor's; and of a changed one, that writes there whatever it
// likes. They hear of each other now and then. In the end all of them have the same room, with nothing in it that
// nobody had a right to, and all there that somebody put there by rights.
//
// CHANGES_RUNS=300 for more of them, CHANGES_SEED=17 for one alone, CHANGES_LOG=1 to have it told.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { Member, readCode } from './companyTestKit';
import { beginGames, chanceIs, endGames, newDoc, pass, skip } from './marketTestKit';
import { changeId, signChange, type Change } from './roomChanges';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.CHANGES_RUNS ?? 12);
const STEPS = 45;
const HOUR = 60 * 60_000;
/** Where nobody puts a thing by rights. */
const WRONG = -4;
const THINGS = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `lamp-${name}`);

const seen = new Map<string, number>();
const note = (what: string): void => void seen.set(what, (seen.get(what) ?? 0) + 1);

function dice(seed: number): () => number {
  let n = (seed * 7919 + 13) % 2147483647;
  for (let i = 0; i < 5; i += 1) n = (n * 16807) % 2147483647;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
}

beforeAll(readCode, 60_000);
beforeEach(beginGames);
afterEach(endGames);

async function story(seed: number): Promise<void> {
  const next = dice(seed);
  const pick = (of: number): number => Math.floor(next() * of);
  const one = <T>(of: readonly T[]): T => of[pick(of.length)];
  chanceIs(next);
  vi.spyOn(Math, 'random').mockImplementation(next);
  const isCalm = seed % 4 === 0; // (nobody does anything wrong there, and nobody is dismissed)
  const log: string[] = [];
  const tell = (text: string): void => {
    log.push(text);
    if (env.CHANGES_LOG) console.log(text);
  };

  const members: Member[] = [];
  for (const name of ['Ann', 'Ben', 'Cid', 'Dee', 'Eve']) members.push(await Member.make(name));
  const [ann, ben, cid, dee, eve] = members;
  const honest = [ann, ben, cid, dee];
  const map = (who: Member, name: string): Y.Map<unknown> => who.rooms.get('hall')!.getMap(name);
  const puts = new Map<Member, number>(honest.map((who) => [who, 0]));
  /** So many seconds with these in one room, who hear of each other at once. */
  const together = async (some: readonly Member[], seconds: number): Promise<void> => {
    for (let i = 0; i < seconds; i += 1) {
      for (const who of some) {
        if (who === eve) continue;
        const put = who.as(({ books, changes }) => (books.tendCompanies(), changes.tendRoomChanges()));
        puts.set(who, puts.get(who)! + put);
        if (put) tell(`${who.name} puts back ${put}`);
      }
      for (const who of some) for (const other of some) if (who !== other) who.meet(other, 'hall');
      await pass(1_000);
    }
  };

  ann.own('hall').guard('hall');
  map(ann, 'roomInfo').set('name', 'Hall 0');
  map(ann, 'floorPlan').set('dims', { cols: 2, rows: 2 });
  map(ann, 'doorLayout').set('d:1', { id: 'd:1', wall: 'x+', lateral: 0, size: 'large', placed: true });
  const co = ann.found('Acme');
  ann.lend(co, 'hall');
  for (const who of members.slice(1)) who.guard('hall');
  await together(members, 20);
  expect(map(dee, 'changes').size, 'the list has begun').toBe(1);

  /** What somebody put there who could, last by the time of who did it, for things that nobody else did anything with
   *  after that: by its place. Things that two of them changed out of touch are nobody's. */
  let nth = 0;
  const last = new Map<string, { x: number | null; by: Member; nth: number }>();
  const mayBuild = (who: Member): boolean => who === ann || who.may().includes('build');
  /** …by what any of them has heard: they may not know it yet themselves. */
  const isLet = (who: Member): boolean => honest.some((one) => {
    const company = one.company(co);
    return !!company && one.as(({ book }) => book.mayDo(company, who.key, 'build', Date.now()));
  });
  const dismissed = new Set<Member>();
  let away = new Set<Member>();

  const build = (who: Member): void => {
    const id = one(THINGS);
    const x = pick(5) === 0 ? null : 1 + pick(4);
    const is = who.as(({ furnitureDoc }) => furnitureDoc.readAllFurniture().get(id));
    if (x === null ? !is || is.kind === 'cargo-crate' : is?.x === x && is.z === 0) return; // (that is no change, or none that is signed)
    who.as(({ furnitureDoc }) => {
      if (x === null) furnitureDoc.deleteFurnitureItem(id);
      else furnitureDoc.writeFurnitureItem({ id, kind: 'lamp-table', pos: { x, z: 0 }, rot: 0, movable: true });
    });
    last.set(id, { x, by: who, nth: (nth += 1) });
    tell(`${who.name} ${x === null ? 'takes' : 'puts'} ${id}${x === null ? '' : ` at ${x}`}`);
    note('built');
  };
  const wrongOf: Array<() => void> = [
    () => map(eve, 'furniture').set(one(THINGS), { kind: 'lamp-table', x: WRONG, z: 0, rot: 0, movable: true }),
    () => map(eve, 'furniture').set(`eve-${pick(3)}`, { kind: 'lamp-table', x: WRONG, z: 0, rot: 0, movable: true }),
    () => map(eve, 'furniture').delete(one(THINGS)),
    () => map(eve, 'furniture').set(one(THINGS), { kind: 'cargo-crate', x: WRONG, z: 0, rot: 0, movable: true }),
    () => map(eve, 'roomInfo').set('name', 'Eve\'s'),
    () => map(eve, 'doorLayout').set('d:eve', { id: 'd:eve', wall: 'x+', lateral: 0, size: 'large', placed: true }),
    () => map(eve, 'changes').clear(),
    () => {
      const lines = [...map(eve, 'changes').keys()];
      if (lines.length) map(eve, 'changes').delete(one(lines));
    },
    () => map(eve, 'changes').set('junk', { v: 1, k: 'set', by: ann.key }),
    () => {
      // Signed by herself, or as Ann's.
      const line = eve.as(({ keypair }) => signChange(
        { v: 1, k: 'set', room: 'hall', by: eve.key, at: Date.now(), is: { [`furniture/${one(THINGS)}`]: { kind: 'lamp-table', x: WRONG, z: 0, rot: 0, movable: true } } }, keypair.signIdentity));
      const as = pick(2) ? line : { ...line, by: ann.key };
      map(eve, 'changes').set(changeId(as), as);
    },
    () => {
      // A list that begins with nothing at all.
      const line = eve.as(({ keypair }) => signChange({ v: 1, k: 'all', room: 'hall', by: eve.key, at: Date.now() + HOUR, of: ['furniture'], is: {} }, keypair.signIdentity));
      map(eve, 'changes').set(changeId(line), line);
    },
  ];

  for (let step = 0; step < STEPS; step += 1) {
    const act = pick(18);
    const here = honest.filter((who) => !away.has(who));
    if (act < 5) {
      const who = one(honest);
      if (mayBuild(who)) build(who);
    } else if (act < 8) {
      if (isCalm) continue;
      const what = pick(wrongOf.length);
      wrongOf[what]();
      tell(`Eve does wrong ${what}`);
      note(`wrong ${what}`);
    } else if (act === 8) {
      // Ann takes somebody in, or dismisses them.
      const who = one([ben, cid]);
      if (away.has(ann)) continue;
      const may = ann.company(co)!.may.get(who.key)?.rights ?? [];
      if (may.length && isCalm) continue;
      if (may.length) dismissed.add(who);
      else dismissed.delete(who);
      ann.let(co, who, ...(may.length ? [] : ['build' as const]));
      tell(`Ann ${may.length ? 'dismisses' : 'takes in'} ${who.name}`);
      note(may.length ? 'dismissed' : 'taken in');
      if (may.length) await together([ann], 7);
    } else if (act === 16) {
      // Ann, who has all the shares, makes somebody a manager, or sends them off, and with them goes what they let others do.
      const who = one([ben, cid]);
      if (away.has(ann)) continue;
      const is = ann.company(co)!.managers.some((manager) => manager.who === who.key);
      if (is && isCalm) continue;
      if (is) dismissed.add(who);
      else dismissed.delete(who);
      if (is) ann.fire(co, who);
      else ann.hire(co, who);
      tell(`Ann ${is ? 'sends off' : 'appoints'} ${who.name}`);
      note(is ? 'sent off' : 'appointed');
      if (is) await together([ann], 7);
    } else if (act === 17) {
      // A manager, as far as they know, lets the other one build, or no longer.
      const [who, other] = pick(2) ? [ben, cid] : [cid, ben];
      if (!who.company(co)?.managers.some((manager) => manager.who === who.key)) continue;
      const lets = isCalm || pick(2) === 0;
      dismissed.delete(other);
      who.let(co, other, ...(lets ? ['build' as const] : []));
      tell(`${who.name} ${lets ? 'lets' : 'no longer lets'} ${other.name} build`);
      note(lets ? 'let by a manager' : 'let no longer by a manager');
    } else if (act === 9) {
      // Somebody who was dismissed signs with a date from before.
      const who = one([ben, cid]);
      if (isCalm || !dismissed.has(who) || isLet(who) || !map(who, 'changes').size) continue;
      const is = { [`furniture/${one(THINGS)}`]: { kind: 'lamp-table', x: WRONG, z: 0, rot: 0, movable: true } };
      const line = who.as(({ keypair }) => signChange({ v: 1, k: 'set', room: 'hall', by: who.key, at: Date.now() - pick(4 * HOUR), is }, keypair.signIdentity));
      map(who, 'changes').set(changeId(line), line);
      tell(`${who.name} dates back`);
      note('dated back');
    } else if (act === 10) {
      const who = one(honest);
      const doc = newDoc(); // (the page as it was goes on in the old one, and nobody hears of that)
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(who.rooms.get('hall')!));
      await who.reload();
      who.rooms.set('hall', doc);
      who.guard('hall');
      await pass(50);
      tell(`${who.name}'s page is loaded again`);
      note('loaded again');
    } else if (act === 11) {
      const ms = pick(3) ? pick(HOUR) : pick(60 * HOUR);
      await skip(ms);
      tell(`${(ms / HOUR).toFixed(1)} h go by`);
    } else if (act === 12) {
      const who = one(honest);
      const end = one(['y+', 'y-'] as const);
      const said = who.as(({ length, plan }) => {
        const dims = plan.readRoomDims();
        const to = { cols: 2, rows: dims.rows === 2 ? 3 : 2 };
        return length.endLengthJob('hall', { kind: to.rows === 3 ? 'longer' : 'shorter', roomId: 'hall', end, to, dims, name: 'Hall', steps: [], startedAt: 1, waived: {} } as never);
      });
      if (said) continue;
      tell(`the room gets another length by ${who.name}`);
      note('another length');
    } else if (act === 13) {
      const who = one(members);
      const id = `crate-${pick(3)}`;
      map(who, 'furniture').set(id, { kind: 'cargo-crate', x: pick(5), z: 0, rot: 0, movable: true });
      tell(`${who.name} sets down ${id}`);
    } else {
      away = new Set(members.filter(() => pick(3) === 0));
      tell(`${[...away].map(({ name }) => name).join(', ') || 'nobody'} out of touch`);
    }
    // Those who are away go on alone; the others hear of each other.
    await pass(1_000);
    if (pick(2)) await together([...here, ...(away.has(eve) ? [] : [eve])], 1 + pick(12));
    for (const who of honest) if (away.has(who) && pick(2)) await together([who], 1 + pick(6));
  }

  await together(members, 100);
  const text = (who: Member): string => who.as(({ furnitureDoc, doors }) =>
    JSON.stringify([[...furnitureDoc.readAllFurniture()].filter(([, { kind }]) => kind !== 'cargo-crate').sort(), [...doors.readAllDoorLayout()].sort(), map(who, 'roomInfo').get('name')]));
  const told = `story ${seed}:\n${log.join('\n')}`;
  for (const who of honest) {
    expect(who.as(({ changes }) => changes.wrongNow()), `${who.name}, ${told}`).toEqual([]);
    expect(text(who), `${who.name}, ${told}`).toBe(text(ann));
  }
  const stands = new Map(dee.as(({ furnitureDoc }) => [...furnitureDoc.readAllFurniture()]));
  for (const [id, { kind, x }] of stands) if (kind !== 'cargo-crate') expect([id, x], told).toEqual([id, expect.toSatisfy((at: number) => at !== WRONG)]);
  expect(map(dee, 'roomInfo').get('name'), told).toBe('Hall 0');
  expect(dee.as(({ doors }) => [...doors.readAllDoorLayout().keys()]), told).toEqual(['d:1']);
  if (isCalm) for (const who of honest) expect(puts.get(who), `${who.name}, ${told}`).toBe(0);
  // What Ann did last to a thing, and nobody else ever touched after her.
  for (const [id, { x, by }] of last) {
    if (by !== ann) continue;
    note('stood');
    const there = stands.get(id);
    expect([id, there && there.kind !== 'cargo-crate' ? there.x : null], told).toEqual([id, x]);
  }
  const lines = [...map(dee, 'changes').values()] as Change[];
  expect(lines.length, told).toBeLessThan(STEPS * 3);
}

describe('stories of a room that a changed game does what it likes with', () => {
  const seeds = env.CHANGES_SEED ? [Number(env.CHANGES_SEED)] : Array.from({ length: RUNS }, (_, i) => i + 1 + Number(env.CHANGES_FROM ?? 0));
  it.each(seeds)('%i', story, 60_000);
  afterAll(() => {
    if (env.CHANGES_LOG || RUNS > 12) console.log(JSON.stringify(Object.fromEntries([...seen].sort())));
  });
});
