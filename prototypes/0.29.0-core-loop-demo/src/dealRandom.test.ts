/** 🏷️ Four games, two of them one player's, in two rooms with crates and gas cans, that lose touch with each other
 *  now and then. In a random order their players put those down and away, move things in and out,
 *  list what is in them, change that and end it, keep some for a friend, buy from each other, fetch what
 *  they were paid, ask each other to send something, do that, take it to the other room, and are cut off
 *  in the middle of it. Once they have all heard from each other, no unit was lost and none came from
 *  nowhere, whoever bought has paid the price that the seller had signed, all of that got to the
 *  seller, 📋 what is still to be brought is on the list, and every game reads the same. */

import { appendFileSync } from 'node:fs';
import * as Y from 'yjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Cargo, SomeCargo } from './cargo';
import { CRATE_LIMIT, isCan, isCrate, isTill } from './crates';
import { Trader, nameFrom, some } from './dealTestKit';
import { fluidInfo, fluidsIn, type Fluid, type FluidInfo } from './gasCan';
import { GOODS, aboutOf, isOpen, type GoodKind, type Listing, type Signed } from './market';
import { allHear, beginGames, chanceIs, endGames, newDoc, pass } from './marketTestKit';
import { moreOre, noOre, oreTotal, type ListedKind } from './ore';
import { PACK_LIMIT } from './orePack';
import { goesTo, wayOf } from './freight';
import { isOnList, jobKey } from './marketJobs';
import { isStock, keptIn, mostAtOnce } from './stall';

const RUNS = Number(process.env.DEAL_RUNS ?? 40);
const FIRST = Number(process.env.DEAL_SEED ?? 1);
const STEPS = 120;
const ROOMS = ['store', 'attic'];
const KINDS = GOODS.map(({ kind }) => kind);
const [ORES, PARTS, FLUIDS] = (['pack', 'crate', 'can'] as const).map((kept) => KINDS.filter((kind) => keptIn(kind) === kept)) as [ListedKind[], GoodKind[], Fluid[]];
/** Hydrogen and oxygen go by the twenty. */
const lotOf = (kind: GoodKind): number => (FLUIDS.includes(kind as Fluid) ? fluidInfo(kind as Fluid).each : 1);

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
  /** The room never heard of it from the buyer's own game. */
  cut: boolean;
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
  /** Do they send each other things in this one? */
  const sends = seed % 2 === 0;
  const sales: Sale[] = [];
  /** Every revision that its seller ever signed. */
  const signed = new Map<string, Listing>();
  /** Of each listing, how many units its seller ever wanted to sell of it, with those that were sold before
   *  they said so. (Only their hand changes that, never the sales.) */
  const offered = new Map<string, Set<number>>();
  /** What somebody asked for. */
  const asks = new Set<string>();

  for (const who of all) {
    for (const waits of who.game.mail.values()) waits.length = 0;
    for (const key of [...who.game.kept.keys()]) if (/pack|market-mine/.test(key)) who.game.kept.delete(key);
    who.game.startAnew(all[0]!.game);
    for (const map of [who.game.entries, who.game.sales]) for (const key of [...map.keys()]) map.delete(key);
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

  const mineOf = (who: Trader) => who.as(({ cratesDoc }) => cratesDoc.crates().filter(({ id, label, stands }) => (isCrate(id) || isCan(id)) && stands && label.by.key === who.key));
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

  /** 📮 They send it to the other room, or, with null, no longer… */
  const send = (who: Trader, crate: string, to: 'there' | null): void => {
    const was = new Map(who.as(() => who.game.market.myListings()).map(({ id, rev }) => [id, rev]));
    const place = to && { station: 'other', room: ROOMS.find((room) => room !== who.room)!, name: 'Other' };
    const why = who.as(({ deliver }) => deliver.sendWithPrice(crate, place));
    const lists = who.as(() => who.game.market.myListings()).filter(({ id, rev }) => was.get(id) !== rev);
    for (const { id, units, sold } of lists) {
      if (!was.has(id)) offered.set(id, new Set([units]));
      else offered.get(id)!.add(units + sold);
    }
    log.push(`${who.name}${all.indexOf(who)} sends ${crate} to the ${place?.room ?? '-'}${why}: ${lists.map(({ id, units, good, sent }) => `${id} ${units} ${good}${sent ? ' there' : ''}`).join(', ')}`);
    if (lists.some(({ sent }) => sent)) note('sent with its price');
    // 📋 (Not every time: a can that pays is on the list by itself.)
    if (place && log.length % 4 > 0) who.as(({ jobs }) => jobs.setOnList(crate, true));
  };
  /** …and somebody takes it along, or, where there are too many already, back. */
  const take = async (who: Trader, id: string): Promise<boolean> => {
    const from = who.room;
    if (await who.lift(id) !== null) return false;
    const put = await who.enter(ROOMS.find((room) => room !== from)!).setDown().catch(() => who.enter(from).setDown());
    log.push(`${who.name}${all.indexOf(who)} takes ${id} to the ${who.room}, where it is ${put.id}${oreTotal({ ...noOre(), ...put.got }) > 0 ? ` and pays ${JSON.stringify(put.got)}` : ''}`);
    note(put.came ? 'brought' : 'moved');
    return put.came;
  };
  /** They buy some of that, or as much as they can. */
  const buys = async (who: Trader, { listing, at, most }: { listing: Listing; at: string; most: number }, isCut: boolean): Promise<void> => {
    const name = `${who.name}${all.indexOf(who)}`;
    const lots = Math.max(1, Math.ceil(listing.least / listing.price.for));
    const units = listing.price.for * (lots + pick(most / listing.price.for - lots + 1));
    const had = who.as(({ orePack }) => orePack.readPack());
    const kept = () => who.as(({ cratesDoc }) => cratesDoc.crates().filter((crate) => (isCrate(crate.id) || isCan(crate.id)) && !isStock(crate)).map(({ id, ore }) => `${id} ${JSON.stringify(some(ore))}`));
    const before = kept();
    const bought = await who.buy(at, units, { id: listing.id, rev: listing.rev });
    log.push(`${name} buys ${units} ${listing.good} of ${listing.id}:${listing.rev} at ${at}: ${JSON.stringify(typeof bought === 'string' ? bought : [some(bought.got), some(bought.paid)])}`);
    if (typeof bought !== 'string') {
      const cost = (units / listing.price.for) * listing.price.pay;
      sales.push({ room: who.room, listing, units, cost, cut: isCut });
      expect([some(bought.got), some(bought.paid)]).toEqual([{ [listing.good]: units }, { [listing.price.good]: cost }]);
      const now = who.as(({ orePack }) => orePack.readPack());
      for (const kind of ORES) expect((now as Cargo)[kind], kind).toBe((had as Cargo)[kind]! + (kind === listing.good ? units : 0) - (kind === listing.price.good ? cost : 0));
      expect(kept()).toEqual(before);
      if (before.length > 0) note('bought beside a crate for a friend');
      note(isCut ? 'bought, and cut off' : 'bought');
      if (listing.sent) note('bought where it was sent');
      const [gets, pays] = [keptIn(listing.good), keptIn(listing.price.good)];
      if (gets !== 'pack' || pays !== 'pack') note([gets, pays].includes('can') ? `a ${gets} for a ${pays}` : 'building materials');
      if (gets === 'crate' && pays === 'crate') note('building materials for others');
    }
  };
  /** They come to this room, and hear of all that others know of it, and of the board. */
  const comes = async (who: Trader, room: string): Promise<void> => {
    who.enter(room);
    for (const other of all) if (other !== who) {
      meet(who, other);
      while (other.game.mail.get(who.game)!.length > 0) who.game.hear(other.game, 0);
    }
    await who.as(() => who.game.market.openBoard());
    for (let i = 0; i < 2; i++) {
      await pass(100);
      who.tend();
    }
  };
  /** 📮 Somebody asks for something from the other room, its seller sends it, somebody brings it, and who asked buys it:
   *  one of these at a time, with whatever else happens in between. */
  let errand: { buyer: Trader; seller: Trader; listing: Listing; step: 1 | 2 | 3; at?: number } | null = null;
  const onErrand = async (): Promise<void> => {
    const nameOf = (who: Trader): string => `${who.name}${all.indexOf(who)}`;
    const on = errand;
    errand = null;
    if (!on) {
      const buyer = one(all);
      await comes(buyer, buyer.room);
      const far = buyer.as(() => buyer.game.market.boardView()?.listings ?? []).filter(({ side, seller, sent, place }) => side === 'sell' && seller !== buyer.key && !sent && ROOMS.includes(place.room));
      if (far.length === 0) return;
      const listing = one(far);
      if (listing.place.room === buyer.room) await comes(buyer, ROOMS.find((room) => room !== buyer.room)!);
      const done = buyer.as(({ asks: those }) => those.askFor(listing, listing.price.for * (1 + pick(listing.units / listing.price.for))));
      if (!done.ok) return;
      asks.add(done.id);
      log.push(`${nameOf(buyer)} asks for ${listing.good} of ${listing.id}: ${done.id}`);
      note('asked for');
      errand = { buyer, listing, seller: one(all.filter(({ key }) => key === listing.seller)), step: 1 };
    } else if (on.step === 1) {
      await comes(on.seller, on.listing.place.room);
      const asked = mineOf(on.seller).filter((crate) => on.seller.as(({ deliver }) => deliver.askedAt(crate)).some(({ of }) => of.id === on.listing.id));
      if (asked.length === 0) return;
      const { id } = one(asked);
      send(on.seller, id, 'there');
      note('sent as somebody asked');
      errand = { ...on, step: 2, at: on.seller.as(({ cratesDoc }) => cratesDoc.crateOf(id)!.label.to!.at) };
    } else if (on.step === 2) {
      const from = on.listing.place.room;
      const rider = one(all);
      await comes(rider, from);
      const goes = rider.as(({ cratesDoc }) => cratesDoc.crates().find(({ label, stands }) => stands && goesTo(label) !== null && label.to?.at === on.at));
      // (Somebody else may have done so by now.)
      if (!goes || await take(rider, goes.id)) errand = { ...on, step: 3 };
    } else {
      const { buyer, listing } = on;
      await comes(buyer, ROOMS.find((room) => room !== listing.place.room)!);
      const { price } = listing;
      const kept = keptIn(price.good);
      if (kept !== 'pack') {
        const holds = { [price.good]: kept === 'can' ? mostAtOnce(price.good) : 25 };
        given = moreOre(given, { ...noOre(), ...holds });
        log.push(`${nameOf(buyer)} puts ${buyer[kept](holds)} down with ${JSON.stringify(holds)}`);
      } else {
        const [pack, good] = [buyer.as(({ orePack }) => orePack.readPack()), price.good as ListedKind];
        const more = Math.min(PACK_LIMIT - oreTotal(pack), 10);
        buyer.carry({ ...pack, [good]: pack[good] + more });
        given = moreOre(given, { ...noOre(), [good]: more });
        log.push(`${nameOf(buyer)} has ${more} ${good} more`);
      }
      if (keptIn(listing.good) !== 'pack') log.push(`${nameOf(buyer)} puts ${buyer[keptIn(listing.good) as 'crate' | 'can']({})} down for what they asked for`);
      const offers = buyer.as(({ cratesDoc, deal }) => cratesDoc.crates().flatMap((crate) => deal.offersAt(crate).map((offer) => ({ ...offer, at: crate.id, most: deal.canBuy(offer, Infinity) })))).filter((offer) => offer.listing.sent === on.at && offer.most > 0);
      if (offers.length > 0) await buys(buyer, one(offers), false);
    }
  };
  for (let step = 0; step < STEPS; step++) {
    // (There has to be something for sale before anybody asks for it.)
    const act = sends && (errand || step > STEPS / 3) && pick(4) === 0 ? 31 : pick(sends ? 32 : 26);
    // (It is whoever has something to fetch who does that, if anybody has, or is asked to send something.)
    const has = (what: (who: Trader) => boolean): Trader[] => [all.filter(what), all].find((some) => some.length > 0)!;
    const who = one([9, 10].includes(act) ? has((other) => other.as(({ deal }) => oreTotal(deal.paidHere())) > 0)
      : [27, 28].includes(act) ? has((other) => mineOf(other).some((crate) => other.as(({ deliver }) => deliver.askedAt(crate)).length > 0)) : all);
    const name = `${who.name}${all.indexOf(who)}`;
    const mine = mineOf(who);
    // Whatever they do next in this room, it never hears of it.
    let cut = pick([9, 10].includes(act) ? 3 : 10) === 0 ? { doc: Y.encodeStateAsUpdate(who.rooms.get(who.room)!), room: who.room } : null;
    if (act < 2 && mine.length < 6) {
      const isGas = pick(2) === 0;
      const fluid = one(FLUIDS);
      const holds: Partial<Record<GoodKind, number>> = !isGas ? Object.fromEntries(Array.from({ length: 2 }, () => [one([...ORES, ...PARTS]), 1 + pick(24)]))
        : pick(3) === 0 ? {} : { [fluid]: 1 + pick(fluidInfo(fluid).holds) };
      if (!cut) {
        const id = who[isGas ? 'can' : 'crate'](holds, pick(6) === 0 ? 'all' : []);
        given = moreOre(given, { ...noOre(), ...holds });
        log.push(`${name} puts ${id} down in the ${who.room} with ${JSON.stringify(holds)}`);
      }
    } else if (act < 6 && mine.length > 0) {
      const has = one(mine);
      const kinds = KINDS.filter((kind) => (has.ore[kind] ?? 0) > 0);
      if (kinds.length > 0) {
        const good = one(kinds);
        const against = one((pick(2) > 0 ? ORES.slice(0, 4) : PARTS.includes(good) ? PARTS : FLUIDS).filter((kind) => kind !== good));
        const [pay, each] = [lotOf(against) * (1 + pick(3)), lotOf(good) * (1 + pick(3))];
        const units = each * (1 + pick(Math.max(1, Math.floor((has.ore[good] ?? 0) / each))));
        const done = who.as(({ market }) => {
          const price = market.priceOf(against, pay, each);
          return who.game.market.listOnBoard({ side: 'sell', good, units, price, least: pick(4) === 0 ? units : price.for, region: 'planet-sovereign', place: { room: who.room, roomName: who.room, station: 'dock', stationName: 'Dock' } }, 1 + pick(7));
        });
        if (done.ok) {
          offered.set(done.id, new Set([units]));
          log.push(`${name} lists ${units} ${good} for ${pay} ${against} each ${each}: ${done.id}`);
        }
      }
    } else if (act === 6 && pick(2) === 0) {
      const open = who.as(() => who.game.market.myEntries()).filter((entry) => isOpen(entry) && aboutOf(entry) === 'listing');
      if (open.length > 0) {
        const { id } = one(open);
        who.as(() => who.game.market.endListing(id, 'back'));
        log.push(`${name} ends ${id}`);
        note('ended');
      }
    } else if (act === 6) {
      // 📋 One of theirs is off the list, from wherever they are.
      const jobs = who.as(({ jobs }) => jobs.myJobs());
      if (jobs.length > 0) {
        const job = one(jobs);
        who.as(({ jobs }) => jobs.takeOffList(job));
        log.push(`${name} takes ${jobKey(job)} off the list`);
        note('off the list');
      }
    } else if (act === 24) {
      // They ask for something else for it, or put more or less of it on sale.
      const open = who.as(({ market }) => who.game.market.myEntries().flatMap((entry) => market.asListing(entry) ?? []));
      if (open.length > 0) {
        const { id, rev, side, good, sold, region, place, sent, asks: asked } = one([open.filter((listing) => listing.sold > 0), open].find((some) => some.length > 0)!);
        const [pay, each] = [1 + pick(3), lotOf(good) * (1 + pick(3))];
        const [units, against] = [each * (1 + pick(12)), one(ORES.slice(0, 4).filter((kind) => kind !== good))];
        const done = who.as(({ market }) => {
          const price = market.priceOf(against, pay, each);
          return who.game.market.relist({ id, rev }, { side, good, units, price, least: price.for, region, place, ...(sent && { sent }), ...(asked && { asks: asked }) }, 1 + pick(7));
        });
        if (done.ok) {
          if (side === 'want') asks.add(done.id);
          else if (done.id === id) offered.get(id)!.add(units + sold);
          else offered.set(done.id, new Set([units]));
          log.push(`${name} changes ${id}, of which ${sold} were sold, to ${units} for ${pay} ${against} each ${each}`);
          note('changed');
        }
      }
    } else if (act === 25 && !sends && mine.length > 0) {
      const { id, label } = one(mine);
      who.as(({ cratesHere }) => cratesHere.letOpen(id, label.opens === 'all' || label.opens.length > 0 ? 'nobody' : { key: 'dan-key', name: 'Dan' }));
      log.push(`${name} has ${id} for ${label.opens.length > 0 ? 'nobody' : 'Dan'}`);
    } else if (act === 7 && mine.length > 0 && pick(2) === 0) {
      const { id } = one(mine);
      who.as(({ cratesHere }) => cratesHere.takeAway(id, false));
      log.push(`${name} puts ${id} away`);
    } else if (act === 8 && mine.length > 0 && pick(2) === 0) {
      // 🛢️ They pour some over from one of their cans into another.
      const cans = mine.filter(({ id }) => isCan(id));
      const from = cans.find((can) => fluidsIn(can).length > 0);
      const into = cans.find((can) => can !== from);
      if (from && into) {
        const [fluid] = fluidsIn(from) as [FluidInfo];
        const poured = await who.as(({ gasCanHere }) => gasCanHere.pourOver(from.id, 'out', fluid.kind, 1 + pick(fluid.holds), { left: () => Infinity, editsRoom: () => false, back: noOre() }, into.id));
        log.push(`${name} pours ${fluid.kind} out of ${from.id} into ${into.id}: ${JSON.stringify(poured)}`);
        if (typeof poured === 'number' && poured > 0) note('poured over');
      }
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
    } else if (act > 28) {
      // 📮 They take something along that is sent somewhere, or anything of their own.
      const goes = who.as(({ cratesDoc }) => cratesDoc.crates().filter(({ id, label, stands }) => (isCrate(id) || isCan(id)) && stands && (goesTo(label) || label.by.key === who.key || label.came?.key === who.key)));
      const what = goes.length > 0 ? one([goes.filter(({ label }) => goesTo(label)), pick(4) === 0 ? goes : []].find((some) => some.length > 0) ?? [null]) : null;
      if (what) await take(who, what.id);
    } else if (act > 26 && mine.length > 0) {
      // 📮 They send something to the other room, rather what somebody asks for, or no longer.
      const goes = one([mine.filter((crate) => who.as(({ deliver }) => deliver.askedAt(crate)).length > 0), mine.filter(({ ore }) => oreTotal(ore) > 0), mine].find((some) => some.length > 0)!);
      const place = goesTo(goes.label) && pick(2) === 0 ? null : 'there';
      send(who, goes.id, place);
      if (place && isCan(goes.id) && !cut) {
        const paid = await who.as(({ gasCanHere, ore }) => gasCanHere.payWithCan(goes.id, ore.oreOf({ [one(ORES)]: 1 + pick(5) }), () => Infinity));
        if (paid === null) note('a can that pays');
      }
    } else if (act === 25 || act > 30) {
      cut = null;
      // (What happens in between may well put an end to it.)
      do await onErrand();
      while (errand && pick(3) > 0);
    } else if (act < 16) {
      const other = one(all.filter((one) => one !== who));
      meet(who, other);
      for (const [to, from] of [[who, other], [other, who]] as const) while (pick(5) > 0 && from.game.mail.get(to.game)!.length) to.game.hear(from.game, pick(from.game.mail.get(to.game)!.length));
      log.push(`${name} hears ${other.name}${all.indexOf(other)}`);
    } else {
      const offers = who.as(({ cratesDoc, deal }) => cratesDoc.crates().filter(({ label }) => label.by.key !== who.key).flatMap((crate) => deal.offersAt(crate).map((offer) => ({ ...offer, at: crate.id, most: deal.canBuy(offer, Infinity), needs: deal.needsOwn(offer) }))));
      // (Rather what needs a crate or a can of their own: anybody has a pack.)
      const could = ((all) => (pick(2) === 0 ? all.filter(({ listing: { good, price } }) => [good, price.good].some((kind) => keptIn(kind) !== 'pack')) : all))(offers.filter(({ most }) => most > 0));
      if (offers.length > could.length) note('could not buy');
      // They bring a can or a crate along with what somebody asks for.
      const asked = offers.map(({ listing: { price } }) => price.good).find((kind) => keptIn(kind) !== 'pack');
      if (asked && mine.length < 8 && !cut && pick(3) === 0) {
        const isGas = keptIn(asked) === 'can';
        const holds = { [asked]: isGas ? mostAtOnce(asked) : 25 };
        given = moreOre(given, { ...noOre(), ...holds });
        log.push(`${name} puts ${who[isGas ? 'can' : 'crate'](holds)} down with ${JSON.stringify(holds)}`);
      }
      const { needs } = offers.find((offer) => offer.most === 0 && offer.needs !== null) ?? {};
      if (needs && mine.length < 8 && !cut) {
        const id = who[needs]({});
        log.push(`${name} puts ${id} down for what they buy`);
        note('put one of their own down');
      }
      if (could.length > 0) await buys(who, one(could), cut !== null);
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

  // 📋 What is still to be brought is on the list, where it stands, for each of them, and nothing else is.
  // (There may be two of a crate that two players took while they were out of touch, and one of them there by now.)
  const goes = new Map<string, string[]>();
  const over = new Set(all.flatMap((who) => who.as(({ orePack }) => [...orePack.waysOver().keys()])));
  for (const room of ROOMS) for (const { label, stands } of all[0]!.enter(room).as(({ cratesDoc }) => cratesDoc.crates())) if (stands && isOnList(label)) goes.set(wayOf(label), [...goes.get(wayOf(label)) ?? [], room]);
  for (const who of all) {
    const list = who.as(({ jobs }) => jobs.jobsNow());
    expect([...new Set([...list.map(({ job }) => jobKey(job)), ...[...goes.keys()].filter((way) => over.has(way))])].sort(), 'the list').toEqual([...goes.keys()].sort());
    for (const { job, at, has } of list) expect([goes.get(jobKey(job))!.includes(at.place.room), has?.name], `${jobKey(job)} in the ${at.place.room}`).toEqual([true, undefined]);
  }
  if (goes.size > 0) note('still to be brought');

  // Whoever bought has paid what the seller had signed, into the till for it.
  for (const room of ROOMS) {
    all[0]!.enter(room);
    const tills = new Map(all[0]!.as(({ cratesDoc }) => cratesDoc.crates().filter(({ id }) => isTill(id)).map(({ id }) => [id, some(cratesDoc.countBy(id, () => true).in)])));
    const paid = new Map<string, SomeCargo>();
    for (const { listing, units, cost, room: where } of sales) {
      if (where !== room) continue;
      const id = all[0]!.as(({ crates }) => crates.tillIdOf(room, listing));
      paid.set(id, { ...paid.get(id), [listing.price.good]: (paid.get(id)?.[listing.price.good] ?? 0) + cost });
      const said = [...signed.values()].filter((other) => other.id === listing.id && other.rev === listing.rev);
      expect(said.some((other) => other.place.room === room && other.good === listing.good && other.least <= units && other.price.good === listing.price.good && units * other.price.pay === cost * other.price.for), `${JSON.stringify(listing)} was signed`).toBe(true);
      if (oreTotal({ ...noOre(), ...paid.get(id) }) > cost) note('bought twice of one');
    }
    expect(tills).toEqual(paid);
  }

  // …what is left of each listing is what its seller wanted to sell, less what was sold…
  const soldOf = (id: string): number => sales.filter(({ listing }) => listing.id === id).reduce((sum, { units }) => sum + units, 0);
  // (Less than a lot goes missing where some was sold in other lots, by what it had said before.)
  const spareOf = ({ rev, price }: Listing): number => (price.for - 1) * rev;
  for (const who of all) {
    for (const entry of who.as(() => who.game.market.myEntries()).filter((entry) => aboutOf(entry) === 'listing' && !asks.has(entry.id))) {
      const [listing, sold, wanted] = [who.as(({ market }) => market.asListing(entry)), soldOf(entry.id), [...offered.get(entry.id)!]];
      if (listing) {
        expect(listing.sold, `sold of ${entry.id}`).toBe(sold);
        const spare = sold === 0 ? 0 : spareOf(listing);
        expect(wanted.some((units) => units - spare <= listing.units + sold && listing.units + sold <= units), `${listing.units} left of ${entry.id}, and ${sold} sold, of ${wanted}`).toBe(true);
        if (sold > 0) note(wanted.length > 1 ? 'some left of one that was changed' : 'some left');
      }
      if (entry.state === 'sold') {
        const before = [...signed.values()].filter(({ id, rev }) => id === entry.id && rev === entry.rev - 1);
        expect(before.length === 0 || before.some((one) => wanted.some((units) => units - sold - spareOf(one) < one.least)), `${entry.id} is over by ${entry.rev}, after ${sold} of ${wanted}`).toBe(true);
        note('sold out');
      }
    }
  }

  // …the board has what each went for, once, but for what the room never heard of…
  const words = ({ id, good, units, against, cost }: { id: string; good: string; units: number; against: string; cost: number }): string => `${id}: ${units} ${good} for ${cost} ${against}`;
  const told = [...all[0]!.game.sales.values()].map((line) => words(line as Parameters<typeof words>[0])).sort();
  const heard = sales.filter(({ cut }) => !cut).map(({ listing: { id, good, price }, units, cost }) => words({ id, good, units, against: price.good, cost })).sort();
  expect(told).toEqual(heard);
  if (told.length > 0) note('told what it went for');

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
        if (PARTS.some((kind) => (waits[kind] ?? 0) > 0)) who.crate({});
        if (FLUIDS.some((kind) => (waits[kind] ?? 0) > 0)) who.can();
        await who.as(({ deal }) => deal.fetchPaid());
      }
      expect(some(who.as(({ deal }) => deal.paidHere()))).toEqual({});
    }
  }
  for (const who of all) for (const other of all) if (who !== other) meet(who, other);
  sumUp(empty);
  for (const who of all) for (const { id, ore } of mineOf(who)) if (!isCan(id) && oreTotal(ore) > CRATE_LIMIT) note(isTill(id) ? 'a full till' : 'a crate too full');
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
    for (const what of ['bought', 'bought, and cut off', 'fetched', 'fetched, and cut off', 'could not buy', 'building materials', 'building materials for others', 'a can for a pack', 'a pack for a can', 'a can for a can', 'poured over', 'put one of their own down', 'bought twice of one', 'bought beside a crate for a friend', 'changed', 'some left', 'some left of one that was changed', 'told what it went for', 'sold out', 'ended', 'owed', 'asked for', 'sent as somebody asked', 'sent with its price', 'brought', 'a can that pays', 'bought where it was sent', 'still to be brought']) expect(did[what] ?? 0, what).toBeGreaterThan(0);
  });
});
