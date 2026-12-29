// Random stories of three players with crates that belong to a company, in two rooms, whose computers hear of each
// other only now and then. Nothing is lost, nor there twice for good; nobody takes more out in a day than the
// book lets them, as far as their game had heard; and what is the company's stays the company's.
//
// STORES_RUNS=300 for more of them, STORES_SEED=17 for one alone, STORES_LOG=1 to have it told.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Right } from './companyBook';
import { Trader, nameFrom } from './dealTestKit';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.STORES_RUNS ?? 12);
const HOUR = 60 * 60_000;
const ROOMS = ['store', 'attic'];
const KINDS = ['iron', 'ice'] as const;
type Kind = (typeof KINDS)[number];

beforeEach(beginGames);
afterEach(endGames);

async function story(seed: number): Promise<number> {
  let n = seed * 7919 + 1;
  const chance = (): number => (n = (n * 16807 + 11) % 2147483647) / 2147483647;
  for (let i = 0; i < 3; i++) chance();
  const upTo = (most: number): number => Math.floor(chance() * most);
  const one = <T>(of: readonly T[]): T => of[upTo(of.length)];
  chanceIs(chance);
  nameFrom(0);
  const say = (...words: unknown[]): void => { if (env.STORES_LOG) console.log(seed, ...words); };

  const players = [await Trader.make('Ann'), await Trader.make('Ben'), await Trader.make('Cid')];
  const [ann] = players;
  const come = (who: Trader, room: string): void => {
    who.enter(room);
    const doc = who.rooms.get(room)!;
    doc.getMap('players').set(who.name, { name: who.name, keyB64: who.key });
    who.as(({ books }) => books.bindCompanyRoom(doc, room));
  };
  const meet = async (): Promise<void> => {
    for (const a of players) for (const b of players) if (a !== b) for (const room of ROOMS) a.meet(b, room);
    await pass(50);
  };
  for (const who of players) for (const room of ROOMS) come(who, room);
  const sign = (write: (code: Trader['code'], me: { key: string; now: number }) => Parameters<Trader['code']['books']['sign']>[0]): string => ann.as((code) => {
    const done = code.books.sign(write(code, { key: ann.key, now: Date.now() }));
    if ('error' in done) throw new Error(done.error);
    return done.id;
  });
  const co = sign(({ book }, me) => book.found(me, 'Ann', 'Acme', 'salt') as never);
  await meet();

  /** All that there ever was. */
  const total = { iron: 0, ice: 0 };
  /** What each took out beside what they had just put in, and when. */
  const took = new Map<Trader, { at: number; units: number }[]>(players.map((who) => [who, []]));
  const at = new Map<string, { left(): number; editsRoom(): boolean; back: ReturnType<Trader['code']['ore']['noOre']> }>();
  const cratesOf = (who: Trader) => who.as(({ cratesDoc }) => cratesDoc.crates().filter(({ id, stands }) => id.startsWith('crate-') && stands));
  let takes = 0;

  const acts: Record<string, () => Promise<unknown>> = {
    async crate() {
      const who = one(players);
      const [kind, units] = [one(KINDS), 1 + upTo(30)];
      total[kind] += units;
      const id = who.crate({ [kind]: units });
      return `${who.name} has a crate ${id} with ${units} ${kind}`;
    },
    async give() {
      const who = one(players);
      const id = one(cratesOf(who).map((crate) => crate.id));
      return id && `${who.name} gives ${id}: ${await who.as(({ cratesHere }) => cratesHere.giveToCompany(id, co))}`;
    },
    async move() {
      const [who, kind, way] = [one(players), one(KINDS), chance() < 0.45 ? 'in' : 'out'] as [Trader, Kind, 'in' | 'out'];
      const all = cratesOf(who);
      const crate = one(chance() < 0.7 ? all.filter(({ label, ore }) => label.co && (way === 'in' || ore[kind] > 0)) : all);
      if (!crate) return null;
      const key = `${who.name} ${who.room} ${crate.id}`;
      if (!at.has(key) || chance() < 0.3) at.set(key, { left: () => Infinity, editsRoom: () => false, back: who.code.ore.noOre() });
      const [atIt, now] = [at.get(key)!, who.as(() => Date.now())];
      const back = atIt.back[kind];
      const allowed = who.as(({ books, book }) => {
        const company = books.companyBook(co); // Ben and Cid know of none, as long as they are not in it
        return company ? book.mayTakeADay(company, who.key, now) : 0;
      });
      const units = await who.as(({ cratesHere }) => cratesHere.moveCargo(crate.id, way, kind, 1 + upTo(20), atIt)) as number;
      if (way === 'out' && units > back && crate.label.co) {
        takes += 1;
        const taken = took.get(who)!;
        taken.push({ at: now, units: units - back });
        const lately = taken.filter((take) => take.at > now - 23 * HOUR).reduce((sum, take) => sum + take.units, 0);
        expect(lately, `${seed}: ${who.name} may take ${allowed} a day`).toBeLessThanOrEqual(allowed);
      }
      return `${who.name} ${way} ${units} ${kind} at ${crate.id}${crate.label.co ? ' of the company' : ''}`;
    },
    async lets() {
      const [who, day] = [one(players.slice(1)), one([0, 5, 15])];
      const rights: Right[] = day ? ['stores'] : [];
      sign(({ book, books }, me) => book.letDo(books.companyBook(co)!, me, who.key, who.name, rights, day) as never);
      return `Ann lets ${who.name} take ${day}`;
    },
    async carry() {
      const who = one(players);
      const crate = one(cratesOf(who));
      if (!crate) return null;
      const why = await who.lift(crate.id);
      if (crate.label.co && who !== ann) expect(why, `${seed}: ${who.name} carries ${crate.id}`).not.toBeNull();
      if (why) return `${who.name} leaves ${crate.id}: ${why}`;
      come(who, one(ROOMS));
      const put = await who.setDown();
      const label = cratesOf(who).find(({ id }) => id === put.id)?.label;
      expect([label?.co, label?.by.key], `${seed}: ${crate.id}`).toEqual([crate.label.co, crate.label.by.key]);
      return `${who.name} carries ${crate.id} to ${who.room}: ${put.id}`;
    },
    async go() {
      const who = one(players);
      come(who, one(ROOMS));
      return `${who.name} goes to ${who.room}`;
    },
    async hear() {
      const [a, b] = [one(players), one(players)];
      if (a !== b) for (const room of ROOMS) a.meet(b, room);
      await pass(50);
      return `${a.name} and ${b.name} hear of each other`;
    },
    async wait() {
      const hours = 1 + upTo(12);
      await skip(hours * HOUR);
      return `${hours} h go by`;
    },
  };
  sign(({ book, books }, me) => book.letDo(books.companyBook(co)!, me, players[1].key, 'Ben', ['stores'], 15) as never);
  for (let i = 0; i < 4; i++) {
    say(await acts.crate());
    say(await acts.give());
  }
  await meet();
  const often = ['crate', 'give', 'give', 'move', 'move', 'move', 'move', 'move', 'lets', 'carry', 'go', 'hear', 'hear', 'wait'];
  for (let i = 0; i < 150; i++) say(await acts[one(often)]());

  await meet();
  await meet();
  // Everybody reads the same, and it is all there is.
  const all = players.map((who) => ROOMS.map((room) => {
    come(who, room);
    who.tend();
    return who.as(({ cratesDoc }) => cratesDoc.crates().map(({ id, label, ore, owes }) => [id, label.co ?? false, label.by.key, ore.iron - owes.iron, ore.ice - owes.ice] as const).sort(([a], [b]) => (a < b ? -1 : 1)));
  }));
  for (const other of all.slice(1)) expect(other, `${seed}`).toEqual(all[0]);
  const inCrates = (nth: 3 | 4): number => all[0].flat().reduce((sum, crate) => sum + crate[nth], 0);
  const inPacks = (kind: Kind): number => players.reduce((sum, who) => sum + (who.pack()[kind] ?? 0), 0);
  expect([inCrates(3) + inPacks('iron'), inCrates(4) + inPacks('ice')], `${seed}: all there is`).toEqual([total.iron, total.ice]);
  for (const [, isCo, by] of all[0].flat()) expect(isCo, `${seed}`).toBe(by === co);
  for (const who of players) who.as(() => who.game.market.closeBoard());
  return takes;
}

describe('the stores of a company', () => {
  const alone = env.STORES_SEED !== undefined ? [Number(env.STORES_SEED)] : null;
  it('hold what they should, whoever heard of what and when', async () => {
    let takes = 0;
    for (const seed of alone ?? Array.from({ length: RUNS }, (_, i) => i + 1)) takes += await story(seed);
    if (env.STORES_LOG) console.log(takes, 'times somebody took something of the company’s');
    if (!alone) expect(takes).toBeGreaterThan(3 * RUNS); // or nothing much was tried
  }, 120_000);
});
