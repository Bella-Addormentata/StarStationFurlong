/** 🏷️ Four games, two of them one player's, in two rooms with crates, that lose touch with each other
 *  now and then. In a random order their players put crates down and away, move things in and out,
 *  list what is in them, change that and end it, buy from each other, fetch what they were paid, and are cut off
 *  in the middle of it. Once they have all heard from each other, no unit was lost and none came from
 *  nowhere, whoever bought has paid the price that the seller had signed, all of that got to the
 *  seller, and every game reads the same. */

import { appendFileSync } from 'node:fs';
import * as Y from 'yjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CARGO, type Cargo, type CargoKind } from './cargo';
import { CRATE_LIMIT, isCrate, isTill } from './crates';
import { Trader, nameFrom, some } from './dealTestKit';
import { isOpen, type Listing, type Signed } from './market';
import { allHear, beginGames, chanceIs, endGames, newDoc, pass } from './marketTestKit';
import { eachKind } from './moduleBuild';
import { moreOre, noOre, oreTotal } from './ore';
import { PACK_LIMIT } from './orePack';
import { isPart, soldFor } from './stall';

const RUNS = Number(process.env.DEAL_RUNS ?? 40);
const FIRST = Number(process.env.DEAL_SEED ?? 1);
const STEPS = 90;
const ROOMS = ['store', 'attic'];
const KINDS = CARGO.map(({ kind }) => kind);
const ORES = KINDS.filter((kind) => !isPart(kind));

/** Numbers in [0, 1) that a seed gives, the same each time. */
function draws(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

let all: Trader[] = [];
beforeAll(async () => {
  beginGames();
  chanceIs(draws(0));
  const ann = await Trader.make('Ann');
  const ben = await Trader.make('Ben', [ann]);
  const cleo = await Trader.make('Cleo', [ann, ben]);
  all = [ann, ben, cleo, await Trader.make('Ann', [ann, ben, cleo], ann)];
}, 20_000);
afterAll(() => endGames());

/** What happened over all the stories: a kind of thing that never did is not tested. */
const did: Record<string, number> = {};
const note = (what: string): void => { did[what] = (did[what] ?? 0) + 1; };

/** Something that somebody bought. */
interface Sale {
  room: string;
  listing: Listing;
  units: number;
  cost: number;
}

async function story(seed: number, log: string[]): Promise<void> {
  const next = draws(seed);
  // (So a story that went wrong goes wrong again by itself.)
  chanceIs(draws(~seed), seed * 60 * 24 * 60 * 60_000);
  nameFrom(0);
  const pick = (n: number): number => Math.floor(next() * n);
  const one = <T,>(from: readonly T[]): T => from[pick(from.length)]!;
  /** All that anybody had at first. */
  let given: Cargo = noOre();
  const sales: Sale[] = [];
  /** Every revision that its seller ever signed, by its till's key. */
  const signed = new Map<string, Listing>();

  for (const who of all) {
    for (const waits of who.game.mail.values()) waits.length = 0;
    for (const key of [...who.game.kept.keys()]) if (/pack|market-mine/.test(key)) who.game.kept.delete(key);
    who.game.startAnew(all[0]!.game);
    for (const key of [...who.game.entries.keys()]) who.game.entries.delete(key);
    who.rooms.clear();
    // (No more than fits into a pack.)
    const ore = Object.fromEntries(ORES.slice(0, 4).map((kind) => [kind, pick(3) && pick(1 + PACK_LIMIT / 4)]));
    who.carry(ore);
    given = moreOre(given, { ...noOre(), ...ore });
  }
  for (const who of all) for (const waits of who.game.mail.values()) waits.length = 0;
  for (const who of all) {
    who.enter(ROOMS[0]!);
    if (pick(3) > 0) await who.as(() => who.game.market.openBoard());
  }

  const mineOf = (who: Trader) => who.as(({ cratesDoc }) => cratesDoc.crates().filter(({ id, label, stands }) => isCrate(id) && stands && label.by.key === who.key));
  const see = (): void => {
    for (const who of all) {
      for (const entry of who.as(() => who.game.market.myEntries())) {
        const listing = who.as(({ market }) => market.asListing(entry));
        if (listing) signed.set(`${listing.id} ${listing.rev} ${entry.sig}`, listing);
      }
    }
  };
  const meet = (who: Trader, other: Trader): void => {
    for (const room of ROOMS) who.meet(other, room);
  };

  for (let step = 0; step < STEPS; step++) {
    const who = one(all);
    const name = `${who.name}${all.indexOf(who)}`;
    const act = pick(24);
    const mine = mineOf(who);
    // Whatever they do next in this room, it never hears of it.
    const cut = pick(10) === 0 ? { doc: Y.encodeStateAsUpdate(who.rooms.get(who.room)!), room: who.room } : null;
    if (act < 2 && mine.length < 3) {
      const holds = Object.fromEntries(Array.from({ length: 2 }, () => [one(KINDS), 1 + pick(24)])) as Partial<Record<CargoKind, number>>;
      if (!cut) {
        const id = who.crate(holds, pick(6) === 0 ? 'all' : []);
        given = moreOre(given, { ...noOre(), ...holds });
        log.push(`${name} puts ${id} down in the ${who.room} with ${JSON.stringify(holds)}`);
      }
    } else if (act < 6 && mine.length > 0) {
      const has = one(mine);
      const kinds = KINDS.filter((kind) => (has.ore[kind] ?? 0) > 0);
      if (kinds.length > 0) {
        const good = one(kinds);
        const [pay, each] = [1 + pick(3), 1 + pick(3)];
        const units = each * (1 + pick(Math.max(1, Math.floor((has.ore[good] ?? 0) / each))));
        const against = one((pick(4) === 0 ? KINDS : ORES.slice(0, 4)).filter((kind) => kind !== good));
        const { ok } = who.as(({ market }) => {
          const price = market.priceOf(against, pay, each);
          return who.game.market.listOnBoard({ side: 'sell', good, units, price, least: pick(4) === 0 ? units : price.for, region: 'planet-sovereign', place: { room: who.room, roomName: who.room, station: 'dock', stationName: 'Dock' } }, 1 + pick(7));
        });
        if (ok) log.push(`${name} lists ${units} ${good} for ${pay} ${against} each ${each}`);
      }
    } else if (act === 6 && pick(2) === 0) {
      const open = who.as(() => who.game.market.myEntries()).filter(isOpen);
      if (open.length > 0) {
        const { id } = one(open);
        who.as(() => who.game.market.endListing(id, 'back'));
        log.push(`${name} ends ${id}`);
        note('ended');
      }
    } else if (act === 7 && mine.length > 0 && pick(2) === 0) {
      const { id } = one(mine);
      who.as(({ cratesHere }) => cratesHere.takeAway(id, false));
      log.push(`${name} puts ${id} away`);
    } else if (act === 8 && mine.length > 0) {
      const [{ id }, way, ore, n] = [one(mine), one(['in', 'out'] as const), one(ORES), 1 + pick(20)];
      const moved = await who.as(({ cratesHere }) => cratesHere.moveCargo(id, way, ore, n, { left: () => Infinity, editsRoom: () => false, back: {} as never }));
      log.push(`${name} moves ${n} ${ore} ${way} at ${id}: ${JSON.stringify(moved)}`);
    } else if (act === 9 || act === 10) {
      const fetched = await who.as(({ deal }) => deal.fetchPaid());
      if (typeof fetched !== 'string' && oreTotal(fetched.took) > 0) {
        log.push(`${name} fetches ${JSON.stringify(some(fetched.took))}`);
        note(cut ? 'fetched, and cut off' : 'fetched');
      }
    } else if (act === 11) {
      who.enter(one(ROOMS));
      log.push(`${name} goes to the ${who.room}`);
    } else if (act === 12 && pick(2) === 0) {
      const { market } = who.game;
      const isOpenNow = who.as(() => market.boardState()) === 'live';
      await who.as(() => (isOpenNow ? market.closeBoard() : market.openBoard()));
      log.push(`${name} ${isOpenNow ? 'closes' : 'opens'} the board`);
    } else if (act < 16) {
      const other = one(all.filter((one) => one !== who));
      meet(who, other);
      for (const [to, from] of [[who, other], [other, who]] as const) while (pick(5) > 0 && from.game.mail.get(to.game)!.length) to.game.hear(from.game, pick(from.game.mail.get(to.game)!.length));
      log.push(`${name} hears ${other.name}${all.indexOf(other)}`);
    } else {
      const offers = who.as(({ cratesDoc, deal }) => cratesDoc.crates().filter(({ label }) => label.by.key !== who.key).flatMap((crate) => deal.offersAt(crate).map((offer) => ({ ...offer, at: crate.id, most: deal.canBuy(offer, Infinity) }))));
      const could = offers.filter(({ most }) => most > 0);
      if (offers.length > could.length) note('could not buy');
      if (could.length > 0) {
        const { listing, at, most } = one(could);
        const lots = Math.max(1, Math.ceil(listing.least / listing.price.for));
        const units = listing.price.for * (lots + pick(most / listing.price.for - lots + 1));
        const had = who.as(({ orePack }) => orePack.readPack());
        const bought = await who.buy(at, units, { id: listing.id, rev: listing.rev });
        log.push(`${name} buys ${units} ${listing.good} of ${listing.id}:${listing.rev} at ${at}: ${JSON.stringify(typeof bought === 'string' ? bought : [some(bought.got), some(bought.paid)])}`);
        if (typeof bought !== 'string') {
          const cost = (units / listing.price.for) * listing.price.pay;
          sales.push({ room: who.room, listing, units, cost });
          expect([some(bought.got), some(bought.paid)]).toEqual([{ [listing.good]: units }, { [listing.price.good]: cost }]);
          const now = who.as(({ orePack }) => orePack.readPack());
          for (const kind of ORES) expect((now as Cargo)[kind], kind).toBe((had as Cargo)[kind]! + (kind === listing.good ? units : 0) - (kind === listing.price.good ? cost : 0));
          note(cut ? 'bought, and cut off' : 'bought');
          if (isPart(listing.good) || isPart(listing.price.good)) note('building materials');
          if (isPart(listing.good) && isPart(listing.price.good)) note('building materials for others');
        }
      }
    }
    see();
    if (cut) {
      const doc = newDoc();
      Y.applyUpdate(doc, cut.doc);
      who.rooms.set(cut.room, doc);
      who.enter(who.room);
      log.push(`…and ${name} is cut off`);
    }
    if (pick(3) > 0) one(all).tend();
    see();
    await pass(pick(8) === 0 ? 16_000 : 100);
    see();
    for (const { game, code } of all) game.run(() => expect(oreTotal(code.orePack.readPack())).toBeLessThanOrEqual(PACK_LIMIT));
  }

  // All of them come to each room, and hear all that there is to hear.
  const round = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      for (const room of ROOMS) {
        for (const who of all) who.enter(room);
        for (let second = 0; second < 3; second++) {
          for (const who of all) {
            who.tend();
            see();
          }
          for (const who of all) for (const other of all) if (who !== other) meet(who, other);
          await pass(1_000);
        }
      }
      await allHear(all.map(({ game }) => game));
      see();
    }
  };
  for (const who of all) await who.as(() => who.game.market.openBoard());
  await round();

  /** What everybody in this room has by now, and what each of them reads of it. */
  const sumUp = (away: Cargo = noOre()): void => {
    let [has, owed]: Cargo[] = [away, noOre()];
    for (const who of all) has = moreOre(has, who.as(({ orePack }) => orePack.readPack()));
    for (const room of ROOMS) {
      const read = all.map((who) => who.enter(room).as(({ cratesDoc }) => [
        ...cratesDoc.crates().map(({ id, ore, owes, stands }) => `${id} ${[ore, owes].map((cargo) => KINDS.map((kind) => (cargo as Cargo)[kind] ?? 0))} ${stands}`),
        ...[...who.rooms.get(room)!.getMap<Signed>('stall').values()].map(({ id, rev, state, sig }) => `${id} ${rev} ${state} ${sig}`),
      ].sort()));
      for (const [i, other] of read.entries()) {
        const apart = [other.filter((line) => !read[0]!.includes(line)), read[0]!.filter((line) => !other.includes(line))];
        if (apart.flat().length > 0) throw new Error(`game ${i} reads otherwise in the ${room}: ${apart.map((lines) => lines.join(', ')).join(' in place of ')}`);
      }
      for (const { ore, owes } of all[0]!.as(({ cratesDoc }) => cratesDoc.crates())) [has, owed] = [moreOre(has, ore), moreOre(owed, owes)];
    }
    const line = (cargo: Cargo): string => KINDS.map((kind) => `${cargo[kind] ?? 0} ${kind}`).join(', ');
    if (line(has) !== line(moreOre(given, owed))) throw new Error(`there is ${line(has)}, which owes ${line(owed)}, of ${line(given)}`);
    if (oreTotal(owed) > 0) note('owed');
  };
  sumUp();

  // Whoever bought has paid what the seller had signed, into the till for it.
  for (const room of ROOMS) {
    all[0]!.enter(room);
    const tills = new Map(all[0]!.as(({ cratesDoc }) => cratesDoc.crates().filter(({ id }) => isTill(id)).map(({ id }) => [id, some(cratesDoc.countBy(id, () => true).in)])));
    const paid = new Map<string, Partial<Cargo>>();
    for (const { listing, units, cost, room: where } of sales) {
      if (where !== room) continue;
      const id = all[0]!.as(({ crates }) => crates.tillIdOf(room, listing));
      paid.set(id, { [listing.price.good]: (paid.get(id)?.[listing.price.good] ?? 0) + cost });
      const said = [...signed.values()].filter((other) => other.id === listing.id && other.rev === listing.rev);
      expect(said.some((other) => other.place.room === room && other.good === listing.good && other.least <= units && other.price.good === listing.price.good && units * other.price.pay === cost * other.price.for), `${JSON.stringify(listing)} was signed`).toBe(true);
      if (oreTotal({ ...noOre(), ...paid.get(id) }) > cost) note('bought twice of one');
    }
    expect(tills).toEqual(paid);
  }

  // …what is left of each listing is what was not sold of it…
  for (const who of all) {
    for (const entry of who.as(() => who.game.market.myEntries())) {
      const listing = who.as(({ market }) => market.asListing(entry));
      const before = [...signed.values()].filter(({ id, rev }) => id === entry.id && rev === entry.rev - 1);
      const sold = (one: Listing): number => soldFor(one, sales.filter(({ listing: { id, rev } }) => id === one.id && rev === one.rev).reduce((sum, { cost }) => sum + cost, 0));
      if (listing) expect(sold(listing)).toBe(0);
      if (listing && before.length === 1) {
        // (More of it may have been sold by somebody who had not heard yet of what was left.)
        expect(listing.units).toBeGreaterThanOrEqual(before[0]!.units - sold(before[0]!));
        note('some left');
      }
      if (entry.state === 'sold') {
        expect(before.length === 0 || before.some((one) => one.units - sold(one) < one.least), `${entry.id} is over by ${entry.rev}, after ${JSON.stringify(before)}`).toBe(true);
        note('sold out');
      }
    }
  }

  // …and the sellers get it all: the ore into a pack that is empty, and the rest into crates.
  let empty: Cargo = noOre();
  for (const who of all.slice(0, 3)) {
    for (const room of ROOMS) {
      who.enter(room);
      for (let i = 0; i < 40 && who.as(({ deal }) => oreTotal(deal.paidHere())) > 0; i++) {
        empty = moreOre(empty, who.as(({ orePack }) => orePack.readPack()));
        who.game.kept.delete('ssf-ore-pack');
        who.carry({});
        const waits = who.as(({ deal }) => deal.paidHere());
        if (oreTotal({ ...noOre(), ...eachKind((kind) => waits[kind] ?? 0) }) > 0) who.crate({});
        await who.as(({ deal }) => deal.fetchPaid());
      }
      expect(some(who.as(({ deal }) => deal.paidHere()))).toEqual({});
    }
  }
  for (const who of all) for (const other of all) if (who !== other) meet(who, other);
  sumUp(empty);
  for (const who of all) for (const { id, ore } of mineOf(who)) if (oreTotal(ore) > CRATE_LIMIT) note(isTill(id) ? 'a full till' : 'a crate too full');
}

describe('buying at the crate', () => {
  const each = 5;
  for (let first = FIRST; first < FIRST + RUNS; first += each) {
    it(`neither loses nor makes up a unit, whoever is cut off, and pays the seller (stories ${first} to ${first + each - 1})`, async () => {
      for (let seed = first; seed < first + each; seed++) {
        const log: string[] = [];
        try {
          await story(seed, log);
          if (process.env.DEAL_LOG) appendFileSync(process.env.DEAL_LOG, `story ${seed}\n${log.join('\n')}\n`);
        } catch (err) {
          throw new Error(`story ${seed} went wrong: ${err instanceof Error ? err.message : String(err)}\n${log.join('\n')}`);
        }
      }
    }, 60_000);
  }

  it('was tried in all these ways', () => {
    if (process.env.DEAL_LOG) appendFileSync(process.env.DEAL_LOG, `${JSON.stringify(did)}\n`);
    for (const what of ['bought', 'bought, and cut off', 'fetched', 'fetched, and cut off', 'could not buy', 'building materials', 'building materials for others', 'bought twice of one', 'some left', 'sold out', 'ended', 'owed']) expect(did[what] ?? 0, what).toBeGreaterThan(0);
  });
});
