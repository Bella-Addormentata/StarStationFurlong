// ridesHere.ts: somebody asks for a ride, others offer to come for them, and they go with one of these. Each player has
// a game of their own, and they hear of each other through the market's board.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Signed } from './market';
import { OVER, asLift, liftIn, rideIn, ridesIn, type Lift, type LiftTerms, type Ride } from './marketRides';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { DOCKS, HUB, MILL, PLANET, Player, hear, iron, round, trip } from './rideTestKit';

const MINUTE = 60_000;
let ann: Player;
let ben: Player;
let cyd: Player;
let all: Player[];
beforeAll(async () => { await import('./ridesHere'); }, 60_000);
beforeEach(async () => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  ann = await Player.make('Ann');
  ben = await Player.make('Ben', [ann]);
  cyd = await Player.make('Cyd', [ann, ben]);
  all = [ann, ben, cyd];
  for (const one of all) await one.as(() => one.game.market.openBoard());
}, 20_000);
afterEach(() => {
  for (const one of all) one.as(() => one.game.market.closeBoard());
  endGames();
});

/** Ann asks for a ride, and these offer to come for her. */
async function asked(...drivers: Player[]): Promise<void> {
  expect(ann.ask()).toBeNull();
  await round(all);
  for (const one of drivers) expect(one.offer(ann)).toBeNull();
  await round(all);
}
/** …and Ben is the one that she goes with. */
async function together(): Promise<void> {
  await asked(ben, cyd);
  expect(ann.pick(ben)).toBeNull();
  await round(all);
  expect([ann.driver(), ben.rider()]).toEqual(['Ben', ann.key]);
}
/** So many seconds, in which nobody's computer sleeps. */
async function live(players: Player[], seconds: number): Promise<string[]> {
  const news: string[] = [];
  for (let i = 0; i < seconds; i += 10) {
    news.push(...(await round(players)));
    await pass(7_000);
  }
  return news;
}
const entries = (one: Player): number => one.game.entries.size;

describe('🚕 a ride', () => {
  it('is asked for, offered by those who see that, and picked; then the driver\'s game says that they come', async () => {
    expect([ann.ride(), ann.offers(), ben.sees()]).toEqual([null, [], []]);
    expect(ann.ask()).toBeNull();
    expect(ann.ask()).toMatch(/TAKE THAT BACK FIRST/);
    expect(await round(all)).toEqual([]);
    expect(ben.sees()).toMatchObject([{ name: 'Ann', from: HUB, to: MILL, friends: false, picked: null }]);
    expect(ann.sees()).toEqual([]);
    expect(ben.as(({ rides }) => rides.requestsHere('planet-aris'))).toEqual([]);
    expect(ben.offer(ann, iron(20), 7)).toBeNull();
    await pass(1);
    expect(cyd.offer(ann, null)).toBeNull();
    expect(await round(all)).toEqual(['Ann: Ben offers', 'Ann: Cyd offers']);
    expect(ann.offers()).toMatchObject([{ name: 'Ben', fare: iron(20), mins: 7, ship: { room: 'Ben-ship', name: 'The Ben' }, comes: 0 }, { name: 'Cyd', fare: null }]);
    expect(ben.as(({ rides }) => rides.myOffers())).toMatchObject([{ rider: ann.key }]);
    expect(ann.pick(ben)).toBeNull();
    // (She may still think of it until his game has heard of it.)
    expect([ann.driver(), ann.ride()!.picked]).toEqual([null, { who: ben.key, lift: ann.offers()[0].entry.id, fare: iron(20) }]);
    expect(await round(all)).toEqual(['Ben: Ann picked them', 'Ann: Ben comes']);
    expect([ann.driver(), ben.rider(), cyd.rider()]).toEqual(['Ben', ann.key, null]);
    expect(ben.as(({ rides }) => rides.comingFor()!.ride)).toMatchObject({ name: 'Ann', picked: { fare: iron(20) } });
    expect([cyd.sees(), ben.sees(), ben.as(({ rides }) => rides.myOffers())]).toEqual([[], [], []]);
    expect(ann.pick(cyd)).toBe('SOMEBODY COMES FOR YOU ALREADY.');
    const size = entries(ann);
    expect(await round(all)).toEqual([]);
    expect(entries(ann)).toBe(size);
  });

  it('is not between one place and itself', () => {
    expect(ann.ask(trip(HUB, HUB))).toBe('YOU ARE THERE ALREADY.');
    expect(ann.ride()).toBeNull();
  });

  it('is off for everybody once the rider takes it back, with an offer that nobody waits for any more', async () => {
    await asked(ben);
    ann.as(({ rides }) => rides.takeBackRide());
    expect(ann.ride()).toBeNull();
    expect(await round(all)).toEqual([]);
    expect([ben.sees(), ben.as(({ rides }) => rides.myOffers())]).toEqual([[], []]);
    expect([ann.ask(), ann.offers()]).toEqual([null, []]);
  });

  it('is called off by the rider while the driver is on the way', async () => {
    await together();
    ann.as(({ rides }) => rides.takeBackRide());
    expect(await round(all)).toEqual(['Ben: Ann called it off']);
    expect([ann.driver(), ben.rider()]).toEqual([null, null]);
    expect(ben.sees()).toEqual([]);
  });

  it('is there for all drivers again if the one who was picked can\'t come, before or after they said that they do', async () => {
    await together();
    ben.as(({ rides }) => rides.takeBackLift(rides.comingFor()!.lift));
    // Cyd's offer still holds.
    expect(await round(all)).toEqual(["Ann: Ben doesn't come"]);
    expect([ann.ride()!.picked, ann.offers().map(({ name }) => name), cyd.sees().length]).toEqual([null, ['Cyd'], 1]);
    ann.pick(cyd);
    cyd.as(({ rides }) => rides.takeBackLift(rides.myOffers()[0]));
    expect(await round(all)).toEqual(["Ann: Cyd doesn't come"]);
    expect(ben.offer(ann, null)).toBeNull();
    expect(await round(all)).toEqual(['Ann: Ben offers']);
    ann.pick(ben);
    expect(await round(all)).toEqual(['Ben: Ann picked them', 'Ann: Ben comes']);
  });

  it('is there again if the driver who was picked doesn\'t answer, and so is any other offer but theirs', async () => {
    await asked(ben, cyd);
    ben.as(() => ben.game.market.closeBoard());
    ann.pick(ben);
    const here = [ann, cyd];
    expect(await round(here)).toEqual([]);
    expect(cyd.sees()).toEqual([]);
    expect(await live(here, 100)).toEqual([]);
    expect(await live(here, 40)).toEqual(["Ann: Ben doesn't come"]);
    expect([ann.ride()!.picked, cyd.sees().length, ann.offers().map(({ name }) => name)]).toEqual([null, 1, ['Cyd']]);
    // It stands for an hour from then on, and he can still have it.
    await skip(55 * MINUTE);
    await ben.as(() => ben.game.market.openBoard());
    expect(await round(all)).toEqual([]);
    expect(ben.offer(ann)).toBeNull();
    expect(await round(all)).toEqual(['Ann: Ben offers']);
  });

  it('doesn\'t go by how long the rider\'s own computer was asleep', async () => {
    await asked(ben);
    ann.pick(ben);
    await hear([ben, ann]);
    ben.tend();
    expect(ann.tend()).toEqual([]);
    await skip(5 * MINUTE);
    // (Ann's game looks before it hears of what Ben's said meanwhile.)
    expect(ann.tend()).toEqual([]);
    expect(await round(all)).toEqual(['Ann: Ben comes']);
  });

  it('can be had for as long as the offer stands, and no longer', async () => {
    await asked(ben, cyd);
    await skip(10 * MINUTE - 8_000);
    ann.pick(ben);
    expect(await round(all)).toEqual(['Ben: Ann picked them', 'Ann: Ben comes']);
    ben.as(({ rides }) => rides.takeBackLift(rides.comingFor()!.lift));
    await round(all);
    // (Cyd's game has only just looked again, and takes the offer back in a while.)
    ann.pick(cyd);
    expect(await round(all)).toEqual(['Cyd: Ann picked them', 'Ann: Cyd comes']);
    cyd.as(({ rides }) => rides.takeBackLift(rides.comingFor()!.lift));
    await round(all);
    expect(ben.offer(ann)).toBeNull();
    await round(all);
    await skip(8 * MINUTE);
    await live(all, 180);
    expect(ann.offers()).toEqual([]);
  });

  it('is over for both as soon as one of them says that they are there', async () => {
    for (const [one, other, as, no] of [[ann, ben, 'rider', 'driver'], [ben, ann, 'driver', 'rider']] as const) {
      await together();
      one.as(({ rides }) => rides.endTogether(no));
      expect([ann.driver(), ben.rider()]).toEqual(['Ben', ann.key]);
      one.as(({ rides }) => rides.endTogether(as));
      expect([one.ride(), one.rider()]).toEqual([null, null]);
      expect(await round(all)).toEqual([`${other.name}: ${one.name} says they are there`]);
      expect([ann.ride(), ben.rider(), cyd.sees()]).toEqual([null, null, []]);
      const states = ([...cyd.game.entries.values()] as Signed[]).filter(({ state, seller }) => state !== 'open' && seller !== cyd.key).map(({ state }) => state);
      expect(states.slice(-2)).toEqual(['done', 'done']);
      await round(all);
    }
    // (Who only waits for somebody isn't there yet.)
    await asked(ben);
    ann.pick(ben);
    ann.as(({ rides }) => rides.endTogether('rider'));
    ben.as(({ rides }) => rides.endTogether('driver'));
    expect([ann.ride()!.picked!.who, ben.as(({ rides }) => rides.myOffers().length)]).toEqual([ben.key, 1]);
  });

  it('goes to another driver, as long as the one who was picked didn\'t say that they come', async () => {
    await asked(ben, cyd);
    ann.pick(ben);
    expect(ann.pick(cyd)).toBeNull();
    expect(await round(all)).toEqual(['Cyd: Ann picked them', 'Ann: Cyd comes']);
    expect(ben.rider()).toBeNull();
  });

  it('waits for each driver who was picked as long as for the one before', async () => {
    await asked(ben, cyd);
    for (const one of [ben, cyd]) one.as(() => one.game.market.closeBoard());
    ann.pick(ben);
    expect(await live([ann], 100)).toEqual([]);
    expect(ann.pick(cyd)).toBeNull();
    expect(await live([ann], 100)).toEqual([]);
    expect(await live([ann], 40)).toEqual(["Ann: Cyd doesn't come"]);
  });

  it('ends by itself, for both, without a word', async () => {
    await together();
    // (Two flights between the highest orbits, one after the other, with the waits for them.)
    await skip(24 * 60 * MINUTE);
    expect(await round(all)).toEqual([]);
    expect([ann.driver(), ben.rider()]).toEqual(['Ben', ann.key]);
    await skip(25 * 60 * MINUTE);
    expect(await round(all)).toEqual([]);
    expect([ann.ride(), ann.driver(), ben.rider()]).toEqual([null, null, null]);
    ann.ask();
    await skip(59 * MINUTE);
    await round(all);
    expect(ben.sees()).toHaveLength(1);
    await skip(MINUTE);
    await round(all);
    expect([ann.ride(), ben.sees()]).toEqual([null, []]);
  });
});

describe('a driver', () => {
  it('goes with whoever picks them first, and doesn\'t come for anybody else', async () => {
    await asked(cyd);
    ben.ask(trip(MILL, DOCKS));
    await round(all);
    cyd.offer(ben);
    await round(all);
    expect(cyd.as(({ rides }) => rides.myOffers())).toHaveLength(2);
    // (It was Ann whom they offered it to first.)
    ben.pick(cyd);
    await pass(1);
    ann.pick(cyd);
    const news = await round(all);
    expect(news.sort()).toEqual(["Ann: Cyd doesn't come", 'Ben: Cyd comes', 'Cyd: Ben picked them']);
    expect([ann.driver(), ben.driver(), cyd.rider()]).toEqual([null, 'Cyd', ben.key]);
    expect(cyd.offer(ann)).toBe('YOU ARE ON A RIDE ALREADY.');
  });

  it('can offer again for something else, and that is the one that counts', async () => {
    await asked(ben);
    const [old] = ann.offers();
    expect(ben.offer(ann, iron(30))).toBeNull();
    await round(all);
    expect(ann.offers().map(({ fare }) => fare)).toEqual([iron(30)]);
    expect(ann.as(({ rides }) => rides.pickLift(old))).toBe('THAT OFFER IS OVER.');
    expect(ann.as(({ rides }) => rides.pickLift({ ...ann.offers()[0], fare: iron(3) }))).toBe('THAT OFFER IS OVER.');
    expect(ben.as(({ rides }) => rides.myOffers())).toHaveLength(1);
    const [same] = ann.offers();
    ben.offer(ann, iron(30));
    await round(all);
    expect([ann.as(({ rides }) => rides.pickLift(same)), ann.pick(ben)]).toEqual(['THAT OFFER IS OVER.', null]);
  });

  it('offers for the trip that they saw, and for no other one of the same player\'s', async () => {
    ann.ask();
    await round(all);
    const [ride] = ben.sees();
    ann.as(({ rides }) => rides.takeBackRide());
    ann.ask(trip(HUB, DOCKS));
    await round(all);
    expect([ben.sees().length, ben.offerFor(ride)]).toEqual([1, 'THAT REQUEST IS OVER.']);
  });

  it('makes an offer that others can read, or none, and then what they offered before still holds', async () => {
    await asked(ben);
    expect(ben.offer(ann, iron(20), 6.5)).toBe('THAT CANNOT BE OFFERED.');
    expect(ben.offer(ann, iron(51))).toBe('THAT CANNOT BE OFFERED.');
    await round(all);
    expect(ann.offers()).toMatchObject([{ fare: iron(10), mins: 6 }]);
    expect(cyd.ask(trip(HUB, { ...MILL, slot: 16 }))).toBe('NO SHIP FLIES THERE.');
    expect(cyd.ride()).toBeNull();
  });

  it('takes back by themselves what nobody picked, and it is gone without them after a while', async () => {
    await asked(ben);
    await skip(7 * MINUTE);
    expect(await live(all, 160)).toEqual([]);
    expect(ann.offers()).toHaveLength(1);
    expect(await live(all, 40)).toEqual([]);
    expect(ann.offers()).toEqual([]);
    cyd.offer(ann);
    await round(all);
    cyd.as(() => cyd.game.market.closeBoard());
    await skip(29 * MINUTE);
    expect(ann.offers()).toHaveLength(1);
    await skip(MINUTE);
    expect(ann.offers()).toEqual([]);
  });

  it('has no offer out for a request whose time is up', async () => {
    ann.ask();
    await round(all);
    await skip(55 * MINUTE);
    expect(ben.offer(ann)).toBeNull();
    await skip(6 * MINUTE);
    expect(await round(all)).toEqual([]);
    expect(ben.as(({ rides }) => rides.myOffers())).toEqual([]);
  });

  it('hears who called it off by the name that they go by now', async () => {
    ann.ask();
    ann.as(({ rides }) => rides.takeBackRide());
    await pass(1);
    (ann.game as { name: string }).name = 'Anna';
    await together();
    ann.as(({ rides }) => rides.takeBackRide());
    expect(await round(all)).toEqual(['Ben: Anna called it off']);
  });

  it('has five offers out at most, and none for what is over', async () => {
    const riders: Player[] = [];
    for (let i = 0; i < 5; i++) riders.push(await Player.make(`Rider ${i}`, [...all, ...riders]));
    const everybody = [...all, ...riders];
    for (const one of [ann, ...riders]) {
      if (one !== ann) await one.as(() => one.game.market.openBoard());
      one.ask();
    }
    await round(everybody);
    const [last, ...first] = ben.sees();
    const old = ben.sees();
    for (const ride of first) expect(ben.offerFor(ride)).toBeNull();
    expect(ben.offerFor(last)).toBe('YOU HAVE 5 OFFERS OUT. TAKE ONE BACK FIRST.');
    // (To say something else for one of them is all right.)
    expect(ben.offerFor(first[0], null)).toBeNull();
    ben.as(({ rides }) => rides.takeBackLift(rides.myOffers()[0]));
    expect(ben.offerFor(last)).toBeNull();
    for (const one of [ann, ...riders]) one.as(({ rides }) => rides.takeBackRide());
    await round(everybody);
    for (const ride of old) expect(ben.offerFor(ride)).toBe('THAT REQUEST IS OVER.');
    for (const one of riders) one.as(() => one.game.market.closeBoard());
  }, 30_000);

  it('is one for both of their computers, and comes once', async () => {
    const too = await Player.make('Ben', all, ben);
    all = [...all, too];
    await too.as(() => too.game.market.openBoard());
    await asked(ben);
    ann.pick(ben);
    const news = await round(all);
    expect(news.filter((one) => one.startsWith('Ann'))).toEqual(['Ann: Ben comes']);
    expect([ben.rider(), too.rider(), ann.offers().length]).toEqual([ann.key, ann.key, 1]);
    too.as(({ rides }) => rides.takeBackLift(rides.comingFor()!.lift));
    await round(all);
    expect([ben.rider(), too.rider(), ann.ride()!.picked]).toEqual([null, null, null]);
  });

  it('still comes where their other computer hears of that before it hears that they were picked', async () => {
    const too = await Player.make('Ben', all, ben);
    all = [...all, too];
    await too.as(() => too.game.market.openBoard());
    await asked(ben);
    ann.pick(ben);
    await hear([ann, ben]);
    ben.tend();
    // (The last thing that Ben's game said, and nothing else.)
    too.game.hear(ben.game, ben.game.mail.get(too.game)!.length - 1);
    await pass(1_000);
    expect([too.rider(), too.tend(), too.rider()]).toEqual([ann.key, [], ann.key]);
    expect(await round(all)).toEqual(['Ann: Ben comes']);
    ann.as(({ rides }) => rides.takeBackRide());
    await round(all);
    expect([ben.rider(), too.rider()]).toEqual([null, null]);
  });

  it('still comes where their other computer had been off since they offered it', async () => {
    const too = await Player.make('Ben', all, ben);
    all = [...all, too];
    await too.as(() => too.game.market.openBoard());
    await asked(ben);
    ben.as(() => ben.game.market.closeBoard());
    ann.pick(too);
    const others = [ann, cyd, too];
    expect(await round(others)).toEqual(['Ben: Ann picked them', 'Ann: Ben comes']);
    await skip(15 * MINUTE);
    // It is on again, without the others at first.
    expect(await live([ben], 150)).toEqual([]);
    expect(ben.as(({ rides }) => rides.myOffers())).toHaveLength(1);
    await ben.as(() => ben.game.market.openBoard());
    await pass(1_000);
    expect(ben.tend()).toEqual([]);
    expect(await round(all)).toEqual([]);
    expect([ann.driver(), ben.rider(), too.rider()]).toEqual(['Ben', ann.key, ann.key]);
  });

  it('hears of it if they said at another computer that they come for somebody else', async () => {
    const too = await Player.make('Ben', all, ben);
    all = [...all, too];
    await too.as(() => too.game.market.openBoard());
    await asked(ben);
    cyd.ask();
    await round(all);
    ben.offer(cyd);
    await round(all);
    // The two are out of touch, and each of them hears of one pick.
    ann.pick(ben);
    await hear([ann, ben]);
    ben.tend();
    await pass(1_000);
    cyd.pick(ben);
    await hear([cyd, too]);
    expect(too.tend().map(({ what }) => what)).toEqual(['picked']);
    // (Each took back the other one's offer as it went with somebody.)
    expect((await round(all)).sort()).toEqual(["Ann: Ben doesn't come", 'Ben: Ann is off by another computer', 'Ben: Cyd is off by another computer', "Cyd: Ben doesn't come"]);
    expect([ben.rider(), too.rider(), ann.driver(), cyd.driver()]).toEqual([null, null, null, null]);
    // One of them offers something else, and doesn't know that the other one goes with somebody by now.
    for (const one of [ann, cyd]) one.as(({ rides }) => rides.takeBackRide());
    await round(all);
    ann.ask();
    await hear([ann, ben]);
    ben.offer(ann);
    await hear([ann, ben]);
    ann.pick(ben);
    await hear([ann, ben]);
    ben.tend();
    cyd.ask();
    await hear([cyd, too]);
    too.offer(cyd);
    await hear([cyd, too]);
    cyd.pick(ben);
    await hear([cyd, too]);
    expect(too.tend().map(({ what }) => what)).toEqual(['picked']);
    expect((await round(all)).sort()).toEqual(['Ann: Ben comes', 'Ben: Cyd is off by another computer', 'Cyd: Ben comes', "Cyd: Ben doesn't come"]);
    expect([ben.rider(), too.rider(), ann.driver(), cyd.driver()]).toEqual([ann.key, ann.key, 'Ben', null]);
    // What they do themselves at one computer the other one tells them as well, but not that they are there.
    ben.as(({ rides }) => rides.takeBackLift(rides.comingFor()!.lift));
    expect((await round(all)).sort()).toEqual(["Ann: Ben doesn't come", 'Ben: Ann is off by another computer']);
    ben.offer(ann);
    await round(all);
    ann.pick(ben);
    await round(all);
    ben.as(({ rides }) => rides.endTogether('driver'));
    expect(await round(all)).toEqual(['Ann: Ben says they are there']);
    // And what the rider did is what the second one hears, also once the first one has seen to it.
    await asked(ben);
    ann.pick(ben);
    await round(all);
    ann.as(({ rides }) => rides.takeBackRide());
    await hear(all);
    ben.tend();
    await hear(all);
    expect(too.tend().map(({ what }) => what)).toEqual(['off']);
  });

  it('is on the way no longer if the rider\'s other computer called it off, or picked somebody else at the same time', async () => {
    const says = (state: string, about: (ride: Ride) => object) => ann.as(() => {
      const ride = ann.ride()!;
      ann.game.market.tellBoard(about(ride) as Record<string, unknown>, { last: { ...ride.entry, rev: ride.entry.rev - (state === 'open' ? 1 : 2) }, state });
    });
    await together();
    says('open', (ride) => rideIn({ ...ride, picked: { ...ride.picked!, who: cyd.key } }));
    await hear(all);
    expect([ben.tend().map(({ what }) => what), ben.rider()]).toEqual([['off'], null]);
    ann.as(({ rides }) => rides.takeBackRide());
    await round(all);
    await together();
    says('back', () => OVER.ride);
    await hear(all);
    expect([ben.tend().map(({ what }) => what), ben.rider()]).toEqual([['off'], null]);
  });
});

describe('who can go with whom', () => {
  it('is up to the rider: friends only, if they say so', async () => {
    ann.knows(ben);
    ben.knows(ann);
    ann.knows(cyd, false);
    expect(ann.ask(trip(), true)).toBeNull();
    await round(all);
    expect([ben.sees().length, cyd.sees().length]).toEqual([1, 0]);
    ben.offer(ann);
    // Cyd's game may be another one that doesn't mind.
    const [ride] = ben.sees();
    cyd.as(() => cyd.game.market.tellBoard(liftIn({ rider: ann.key, ride: ride.entry.id, from: HUB.at, to: MILL.at, fare: null, ship: { room: 's', name: 'S' }, mins: 1, key: 'K'.repeat(43), comes: 0 })));
    expect(await round(all)).toEqual(['Ann: Ben offers']);
    expect(ann.offers().map(({ name }) => name)).toEqual(['Ben']);
  });

  it('is nobody whom they BLOCKed, also once they go together', async () => {
    await asked(ben, cyd);
    ann.blocks(ben);
    expect(ann.offers().map(({ name }) => name)).toEqual(['Cyd']);
    ann.blocks(ben, false);
    ann.pick(ben);
    await round(all);
    ann.blocks(ben);
    await skip(16_000);
    expect(await round(all)).toEqual(['Ben: Ann called it off']);
    expect(ann.ride()!.picked).toBeNull();
    ann.pick(cyd);
    await round(all);
    expect(cyd.rider()).toBe(ann.key);
    cyd.blocks(ann);
    await skip(16_000);
    expect(await round(all)).toEqual(["Ann: Cyd doesn't come"]);
    expect([cyd.rider(), cyd.sees()]).toEqual([null, []]);
  });

  it('is nobody whom they BLOCKed before they were picked, and the others still can', async () => {
    await asked(ben);
    cyd.ask();
    await round(all);
    ben.offer(cyd);
    ben.blocks(ann);
    ann.pick(ben);
    expect((await round(all)).sort()).toEqual(["Ann: Ben doesn't come", 'Cyd: Ben offers']);
    cyd.pick(ben);
    await round(all);
    expect([ben.rider(), cyd.driver()]).toEqual([cyd.key, 'Ben']);
  });

  it('is still whoever comes, if they are friends no longer', async () => {
    ann.knows(ben);
    ben.knows(ann);
    ann.ask(trip(), true);
    await round(all);
    ben.offer(ann);
    await round(all);
    ann.pick(ben);
    await round(all);
    ann.knows(ben, false);
    await skip(16_000);
    expect(await round(all)).toEqual([]);
    expect([ann.driver(), ann.offers()]).toEqual(['Ben', []]);
  });

  it('gives the driver who comes what the rider says for them alone, and on each of the driver\'s computers', async () => {
    const handed = (one: Player): string | undefined => one.as(({ rides }) => rides.handedOver()?.text);
    const give = (text: string): boolean => ann.as(({ rides }) => rides.handOver(text, rides.pickedOffer()!));
    const waits = (): boolean => ann.as(({ rides }) => rides.waitsForPasses() !== null);
    await asked(ben, cyd);
    const [hers] = cyd.as(({ rides }) => rides.myOffers());
    ann.pick(ben);
    // (Not before he says that he comes.)
    expect([waits(), give('SEEDS')]).toEqual([false, false]);
    await round(all);
    expect([waits(), handed(ben)]).toEqual([true, undefined]);
    expect(ann.as(({ rides }) => rides.handOver('SEEDS', hers))).toBe(false);
    expect(give('x'.repeat(3_000))).toBe(false);
    const mins = ann.as(({ rides }) => rides.whoComes()!.mins);
    expect([give('SEEDS'), waits(), give('OTHERS')]).toEqual([true, false, false]);
    expect(await round(all)).toEqual([]);
    expect([handed(ben), handed(cyd), handed(ann)]).toEqual(['SEEDS', undefined, undefined]);
    expect([ann.driver(), ben.rider(), ann.as(({ rides }) => rides.whoComes()!.mins)]).toEqual(['Ben', ann.key, mins]);
    expect(JSON.stringify([...ben.game.entries.values()])).not.toContain('SEEDS');
    // …so also on another one that he starts now.
    const too = await Player.make('Ben', [ann, cyd, ben], ben);
    await too.as(() => too.game.market.openBoard());
    too.game.meet(ben.game);
    all.push(too);
    await round(all);
    expect(handed(too)).toBe('SEEDS');
    // Whoever is picked after him gets none of that.
    ben.as(({ rides }) => rides.takeBackLift(rides.comingFor()!.lift));
    await round(all);
    expect(ann.ride()!.picked).toBeNull();
    expect(handed(ben)).toBeUndefined();
  });

  it('is taken back where the ship can\'t be there in time, and the driver hears of that once', async () => {
    const goodFor = (rider: Player | null) => (_lift: Lift, ride: Ride): number | null => (ride.who === rider?.key ? 6 : null);
    const what = (mins?: Parameters<Player['tend']>[0]): string[] => ben.tend(mins).map((news) => `${news.what} ${'name' in news ? news.name : ''}`);
    await asked(ben);
    expect(what(() => 16)).toEqual([]);
    await skip(16_000); // (Their game looks again every 15 seconds, or as something changes.)
    expect(what(() => 17)).toEqual(['late Ann']);
    expect(what(() => 17)).toEqual([]);
    await hear(all);
    expect(ann.offers()).toEqual([]);
    // Not if they come for another one anyway…
    cyd.ask(trip(DOCKS, MILL));
    await hear(all);
    ben.offer(ann);
    ben.offer(cyd);
    await hear(all);
    ann.pick(ben);
    await hear(all);
    expect(what(goodFor(ann))).toEqual(['picked Ann']);
    ben.as(({ rides }) => rides.takeBackLift(rides.comingFor()!.lift));
    await round(all);
    // …nor of somebody whom they blocked.
    ben.offer(cyd);
    ben.blocks(cyd);
    await skip(16_000);
    expect(what(goodFor(null))).toEqual([]);
    expect(ben.as(({ rides }) => rides.myOffers())).toEqual([]);
  });

  it('is nobody who says what the other one didn\'t', async () => {
    await asked(ben);
    const [ride, lift] = [ann.ride()!, ann.offers()[0]];
    // Ann's game says that she picked him for less than he asked…
    const say = (over: object): void => ann.as(() => ann.game.market.tellBoard(rideIn({ ...ride, picked: { who: ben.key, lift: lift.entry.id, fare: iron(1) }, ...over }), { last: ann.ride()!.entry }));
    say({});
    await hear(all);
    expect([ben.tend(), ben.rider()]).toEqual([[], null]);
    // …or for another trip.
    say({ to: DOCKS, picked: { who: ben.key, lift: lift.entry.id, fare: lift.fare } });
    await hear(all);
    expect([ben.tend(), ben.rider()]).toEqual([[], null]);
    // Ben's, that he comes, but for more.
    ann.as(({ rides }) => rides.takeBackRide());
    await asked(ben);
    ann.pick(ben);
    const [mine] = ben.as(({ rides }) => rides.myOffers());
    ben.as(() => ben.game.market.tellBoard(liftIn({ ...mine, fare: iron(50), comes: 2 }), { last: mine.entry }));
    await hear(all);
    expect(ann.driver()).toBeNull();
    expect(ann.tend().map((news) => news.what)).toEqual(['gone']);
    ben.as(({ rides }) => rides.takeBackLift(rides.comingFor()!.lift));
    // And Cyd's, that she comes, though nobody picked her.
    ann.as(({ rides }) => rides.takeBackRide());
    ann.ask();
    await round(all);
    const terms: LiftTerms = { rider: ann.key, ride: ann.ride()!.entry.id, from: HUB.at, to: MILL.at, fare: null, ship: { room: 's', name: 'S' }, mins: 1, key: 'K'.repeat(43), comes: 1 };
    cyd.as(() => cyd.game.market.tellBoard(liftIn(terms)));
    await hear(all);
    expect([ann.driver(), ben.sees().length, ann.ride()!.picked]).toEqual([null, 1, null]);
  });
});

describe('clocks, and pages that are loaded again', () => {
  it('goes well with a clock that is some minutes off', async () => {
    for (const [rider, driver] of [[5, 0], [0, 5], [18, 0], [0, 18]]) {
      [ann.game.ahead, ben.game.ahead] = [rider * MINUTE, driver * MINUTE];
      expect(ann.ask()).toBeNull();
      await round(all);
      await skip(20 * MINUTE);
      expect(ben.offer(ann)).toBeNull();
      await round(all);
      expect([rider, driver, ann.pick(ben)]).toEqual([rider, driver, null]);
      await round(all);
      expect([rider, driver, ann.driver(), ben.rider()]).toEqual([rider, driver, 'Ben', ann.key]);
      ann.as(({ rides }) => rides.takeBackRide());
      await round(all);
      expect(ben.rider()).toBeNull();
      await pass(MINUTE);
    }
  });

  it('is still so once the page is loaded again', async () => {
    await together();
    for (const one of [ann, ben]) {
      one.game.reload();
      one.as(({ rides }) => rides.forgetRidesForTest());
    }
    expect([ann.ride()!.picked!.who, ann.tend(), ben.tend()]).toEqual([ben.key, [], []]);
    expect(ben.rider()).toBe(ann.key);
    for (const one of [ann, ben]) await one.as(() => one.game.market.openBoard());
    expect(await round(all)).toEqual(['Ann: Ben comes']);
    expect([ann.driver(), ben.rider()]).toEqual(['Ben', ann.key]);
  });

  it('is still so where a node has lost the board, until it hears of it again', async () => {
    await together();
    const eve = await Player.make('Eve');
    for (const one of [ann, ben]) {
      one.game.startAnew(eve.game);
      one.game.reload();
      one.as(({ rides }) => rides.forgetRidesForTest());
      await one.as(() => one.game.market.openBoard());
      expect(await live([one], 150)).toEqual([]);
    }
    expect([ann.ride()!.picked!.who, ann.driver(), ben.rider()]).toEqual([ben.key, null, ann.key]);
    ann.game.meet(ben.game);
    ben.game.meet(ann.game);
    await pass(1_000);
    expect([ann.tend().map(({ what }) => what), ben.tend(), ann.driver(), ben.rider()]).toEqual([['comes'], [], 'Ben', ann.key]);
  });

  it('waits for an answer by the clock of the computer that waits', async () => {
    const too = await Player.make('Ann', all, ann);
    all = [...all, too];
    await too.as(() => too.game.market.openBoard());
    await live(all, 130);
    await asked(ben);
    ben.as(() => ben.game.market.closeBoard());
    const here = [ann, too];
    // Hers is three minutes slow, and what she picks there looks old at the other one.
    ann.game.ahead = -3 * MINUTE;
    ann.pick(ben);
    await hear(here);
    expect(too.tend()).toEqual([]);
    expect(await live([too], 100)).toEqual([]);
    expect(await live([too], 40)).toEqual(["Ann: Ben doesn't come"]);
  });

  it('is one for each player: of two that were asked for at two computers the last', async () => {
    const too = await Player.make('Ann', all, ann);
    all = [...all, too];
    await too.as(() => too.game.market.openBoard());
    ann.ask();
    await pass(1_000);
    too.ask(trip(HUB, DOCKS));
    await hear(all);
    expect([ann.ride()!.to, too.ride()!.to]).toEqual([DOCKS, DOCKS]);
    await round(all);
    expect([ann.ride()!.to, too.ride()!.to, ben.sees().map(({ to }) => to)]).toEqual([DOCKS, DOCKS, [DOCKS]]);
    expect(ridesIn([...ben.game.entries.values()] as Signed[])).toHaveLength(1);
    ann.as(({ rides }) => rides.takeBackRide());
    await round(all);
    expect([ann.ride(), too.ride(), ben.sees()]).toEqual([null, null, []]);
  });

  it('is on the board as soon as that is open', async () => {
    ann.as(() => ann.game.market.closeBoard());
    ann.ask();
    expect(ann.ride()).not.toBeNull();
    expect(entries(ann)).toBe(0);
    await ann.as(() => ann.game.market.openBoard());
    await pass(16_000);
    await round(all);
    expect(ben.sees()).toHaveLength(1);
    expect(asLift([...ben.game.entries.values()][0] as Parameters<typeof asLift>[0])).toBeNull();
    expect(PLANET).toBe(ben.sees()[0].region);
  });
});
