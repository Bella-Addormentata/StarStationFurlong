// rideGates.ts: what opens the gates for the ship that comes for somebody. Each player has a game of their own.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { answerAskIn, askForGate, readAsksIn } from './dockAsks';
import { gateAdmits } from './dockRules';
import { gateAccessIn } from './doorPolicy';
import { beginGames, chanceIs, endGames } from './marketTestKit';
import { PLANET, Rider, appCodeOf, gateRoom, hear, passTo } from './rideTestKit';

let ann: Rider;
let ben: Rider;
let all: Rider[];
beforeAll(async () => { await appCodeOf(); }, 60_000);
beforeEach(async () => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  ann = await Rider.make('Ann');
  ben = await Rider.make('Ben', [ann]);
  all = [ann, ben];
  [ben.ship, ben.at, ben.roomId] = [true, 'Docks', 'Ben-ship'];
  // (He has no pass to anywhere but the Docks.)
  for (const name of ['Hub', 'Mill']) ben.holds.delete(name);
  for (const one of all) await one.as(() => one.player.game.market.openBoard());
}, 30_000);
afterEach(() => {
  for (const one of all) one.as(() => one.player.game.market.closeBoard());
  endGames();
});

async function live(seconds = 3): Promise<string[]> {
  const news: string[] = [];
  for (let i = 0; i < seconds; i++) {
    await hear(all.map(({ player }) => player));
    for (const one of all) news.push(...one.news().map((what) => `${one.player.name}: ${what}`));
  }
  return news;
}
/** She asks for a ride to there, and he comes. */
async function together(where = 'Mill', before = (): void => {}): Promise<string[]> {
  if (!ben.as(({ duty }) => duty.dutyAround())) await ben.press('duty');
  await ann.press(`to:${where}`);
  await ann.press('ask');
  await live();
  await ben.press('offer:');
  await live();
  await ann.press('pick:');
  await ann.press('yes:');
  before();
  return live(6);
}
const gates = (one: Rider, name: string): number => one.as(({ ways, stations }) => ways.gatesAt(stations.listStations().find((station) => station.name === name)!).length);
const plans = (one: Rider): string[] => one.as(({ plans: all }) => all.listPlans().map(({ from, to }) => `${from.name} → ${to.name}`));
const passes = (one: Rider): (string | undefined)[] => one.as(({ gates: { passFromRide } }) => ['Hub-hall', 'Mill-hall', 'Docks-hall'].map((room) => passFromRide(room) && (JSON.parse(atob(passFromRide(room)!)) as { roomId: string }).roomId));

/** What their game has seen of modules. */
const knows = (one: Rider, rooms: Record<string, object>): void => one.as(() => localStorage.setItem('ssf-station-atlas', JSON.stringify(Object.fromEntries(Object.entries(rooms).map(([roomId, seen]) => [roomId, { roomId, name: roomId, doors: {}, lastSeen: 1, ...seen }])))));

describe('🚪 the gates at both ends of a ride', () => {
  it('are open to whoever comes: they have passes, and both flights in PLANS', async () => {
    expect([gates(ben, 'Hub'), gates(ben, 'Mill')]).toEqual([0, 0]);
    const news = await together();
    expect(news.at(-1)).toBe('Ben: 🚖 Ann gave you passes to Hub and Mill. Where to fly is in PLANS on your phone.');
    expect(passes(ben)).toEqual(['Hub-hall', 'Mill-hall', undefined]);
    expect([gates(ben, 'Hub'), gates(ben, 'Mill')]).toEqual([1, 1]);
    expect(plans(ben).sort()).toEqual(['Docks → Hub', 'Hub → Mill']);
    expect(ben.page()).toContain('You have a pass to both stations, and where to fly is under FLIGHT PLANS.');
    // (Hers to the Mill, a module of her own, is newer than the one on her list.)
    expect(['Hub-hall', 'Mill-hall'].map((room) => JSON.parse(atob(ben.as(({ gates: { passFromRide } }) => passFromRide(room)!))).memberHints[0].irohNodeId.slice(0, 2))).toEqual(['ab', 'cd']);
    // She has nothing from that, and nobody else can read it.
    expect([passes(ann), plans(ann)]).toEqual([[undefined, undefined, undefined], []]);
    const board = JSON.stringify([...ann.player.game.entries.values()]);
    expect(board).toContain('"handed"');
    for (const what of ['roomKeyB64', JSON.parse(atob(ben.as(({ gates: { passFromRide } }) => passFromRide('Hub-hall')!))).roomKeyB64]) expect(board).not.toContain(what);
    // …once.
    expect(await live(8)).toEqual([]);
    expect(plans(ben)).toHaveLength(2);
  });

  it('are handed over again as soon as there is something to hand over', async () => {
    expect((await together('Mill', () => ann.holds.delete('Hub'))).join()).not.toContain('passes');
    expect(passes(ben)).toEqual([undefined, undefined, undefined]);
    expect(ben.page()).toContain('Their game gives you a pass to both stations as soon as it can.');
    ann.holds.add('Hub');
    expect((await live(35)).filter((words) => words.includes('passes'))).toHaveLength(1);
    expect(passes(ben)).toEqual(['Hub-hall', 'Mill-hall', undefined]);
  });

  it('show him a station that he has never heard of', async () => {
    ann.as(({ stations }) => stations.registerStation({ id: 'st-Attic', name: 'Attic', planetId: PLANET, orbitSlot: 5, welcomeRoomId: 'Attic-hall', berths: [{ roomId: 'Attic-hall', doorId: 'north', gate: 1 }] }));
    ann.holds.add('Attic');
    // (It got its name after she first heard of it.)
    ann.as(({ heard, stations }) => heard.learnSummary({ ...heard.summaryToTell(stations.listStations().find(({ name }) => name === 'Attic')!), name: 'Attic-h' }));
    expect(ann.as(({ heard, stations }) => heard.summaryToTell(stations.listStations().find(({ name }) => name === 'Attic')!).name)).toBe('Attic-h');
    const names = (): string[] => ben.as(({ stations }) => stations.listStations().map(({ name }) => name));
    expect(names()).not.toContain('Attic');
    await together('Attic');
    expect(names()).toContain('Attic');
    expect(gates(ben, 'Attic')).toBe(1);
    expect(plans(ben)).toContain('Hub → Attic');
  });

  it('stay as they are once the ride is over: he keeps the passes, but not the plans that were made for it', async () => {
    await together();
    await ann.press('over ride');
    await ann.press('yes:over ride');
    await live(6);
    expect(passes(ben)).toEqual(['Hub-hall', 'Mill-hall', undefined]);
    expect(plans(ben)).toEqual([]);
  });

  it('are for the next one as well, at once, and he has them after the page is loaded again', async () => {
    await together();
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(2);
    ben.starts();
    expect(passes(ben)).toEqual(['Hub-hall', 'Mill-hall', undefined]);
    expect((await together()).at(-1)).toContain('Ben: 🚖 Ann gave you passes');
    ben.starts();
    expect(await live(3)).toEqual([]);
    expect(plans(ben)).toHaveLength(2);
    expect(ben.page()).toContain('You have a pass to both stations');
    // The plans go with the ride also then.
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(6);
    expect(plans(ben)).toEqual([]);
  });

  it('are kept of the last forty modules', async () => {
    const old = Object.fromEntries(['Hub-hall', ...Array.from({ length: 39 }, (_, i) => `old-${i}`)].map((room) => [room, passTo(room)]));
    const kept = (): string[] => ben.as(() => Object.keys(JSON.parse(localStorage.getItem('ssf-ride-gates')!).passes));
    ben.as(() => localStorage.setItem('ssf-ride-gates', JSON.stringify({ passes: old })));
    ben.starts();
    await together();
    expect(kept()).toHaveLength(40);
    expect(kept().slice(0, 2)).toEqual(['old-1', 'old-2']);
    expect(kept().slice(-3)).toEqual(['old-38', 'Hub-hall', 'Mill-hall']);
    for (const junk of ['x', '7', 'null', '{"plans":7}']) {
      ben.as(() => localStorage.setItem('ssf-ride-gates', junk));
      ben.starts();
      expect(passes(ben)).toEqual([undefined, undefined, undefined]);
    }
  });

  it('are shown to him also where he has been in that module before it had one', async () => {
    knows(ben, { 'Hub-hall': { gates: {} }, 'Mill-hall': { gates: { south: 4 }, gateAccess: { south: { access: 'closed' } } } });
    await together();
    expect([gates(ben, 'Hub'), gates(ben, 'Mill')]).toEqual([1, 0]);
    // (Of the Mill he knows better: he saw that its gate is closed.)
    expect(ben.as(() => JSON.parse(localStorage.getItem('ssf-station-atlas')!)['Mill-hall'].gates)).toEqual({ south: 4 });
    // Nor does it count where he was there after her.
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(2);
    // (What she was told of the station is new, but not of that gate: it is she who has been there.)
    ann.as(({ heard, stations }) => heard.learnSummary({ ...heard.summaryToTell(stations.listStations().find(({ name }) => name === 'Hub')!), berthRoomsAt: { 'Hub-hall': Date.now() - 1_000 } }));
    knows(ann, { 'Hub-hall': { gates: { north: 1 }, lastSeen: 1_000 } });
    knows(ben, { 'Hub-hall': { gates: {}, lastSeen: 2_000 } });
    await together();
    expect(gates(ben, 'Hub')).toBe(0);
  });

  it('have what her list says of the station, where what was told of it is older', async () => {
    // (Somebody told her of the Attic before it had an annex, and she has seen that since.)
    ann.as(({ heard, stations }) => {
      stations.registerStation({ id: 'st-Attic', name: 'Attic', planetId: PLANET, orbitSlot: 5, welcomeRoomId: 'Attic-hall', berths: [] });
      heard.learnSummary(heard.summaryToTell(stations.listStations().find(({ name }) => name === 'Attic')!));
    });
    knows(ann, { 'Attic-hall': { name: 'Attic', gates: {}, doors: { east: { targetSeed: '', targetRoomId: 'Attic-annex' } }, lastSeen: 1_700_000_000_000 }, 'Attic-annex': { gates: { south: 3 }, doors: { west: { targetSeed: '', targetRoomId: 'Attic-hall' } }, lastSeen: 1_700_000_000_000 } });
    for (const room of ['Attic', 'Attic-annex']) ann.holds.add(room);
    expect((await together('Attic')).at(-1)).toContain('gave you passes to Hub and Attic');
    expect(ben.as(({ stations }) => stations.listStations().find(({ name }) => name === 'Attic')!.berths)).toEqual([{ roomId: 'Attic-annex', doorId: 'south', gate: 3 }]);
    expect(gates(ben, 'Attic')).toBe(1);
  });

  it('come over with nothing that he can\'t use, but again later', async () => {
    // (A gate that no door can be called like: the driver's game would have none of it.)
    const real = JSON.stringify;
    let bad = true;
    JSON.stringify = ((value: unknown, ...rest: []) => real(bad && value && typeof value === 'object' && 'from' in value && 'to' in value && 'pass' in Object((value as { from: unknown }).from) ? { from: 1, to: 2 } : value, ...rest)) as typeof JSON.stringify;
    try {
      expect((await together()).join()).not.toContain('passes');
    } finally {
      JSON.stringify = real;
      bad = false;
    }
    expect((await live(35)).filter((words) => words.includes('passes'))).toHaveLength(1);
  });

  it('are the free ones first, and of two of them one that takes any ship', async () => {
    const at = (name: string, roomId: string, gate: number, over: object = {}) => ({ roomId: `${name}-${roomId}`, doorId: 'north', gate, ...over });
    ann.as(({ stations }) => stations.registerStation({ ...stations.listStations().find(({ name }) => name === 'Hub')!, berths: [at('Hub', 'hall', 1, { access: 'pass' }), at('Hub', 'annex', 2)] }));
    // (She has seen a ship at one of the Mill's.)
    knows(ann, { 'Mill-hall': { gates: { north: 1 }, doors: { north: { targetSeed: '', targetRoomId: 'a-ship', transient: true }, east: { targetSeed: '', targetRoomId: 'Mill-annex' } } }, 'Mill-annex': { gates: { north: 2 }, doors: { west: { targetSeed: '', targetRoomId: 'Mill-hall' } } } });
    for (const annex of ['Hub-annex', 'Mill-annex']) ann.holds.add(annex);
    await together();
    const given = (): string[] => ben.as(({ gates: { passFromRide } }) => ['Hub-hall', 'Hub-annex', 'Mill-hall', 'Mill-annex'].filter(passFromRide));
    expect(given()).toEqual(['Hub-annex', 'Mill-annex']);
    // One that is free, but BY PERMISSION, is better than one that isn't. And it is asked for at that one, whatever becomes free since.
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(2);
    const mill = (gate: object) => ({ 'Mill-hall': { gates: { north: 1 }, doors: { ...gate, east: { targetSeed: '', targetRoomId: 'Mill-annex' } } }, 'Mill-annex': { gates: { north: 2 }, gateAccess: { north: { access: 'pass' } }, doors: { west: { targetSeed: '', targetRoomId: 'Mill-hall' } } } });
    knows(ann, mill({ north: { targetSeed: '', targetRoomId: 'a-ship', transient: true } }));
    ben.as(() => localStorage.removeItem('ssf-ride-gates'));
    ben.starts();
    await together();
    expect(given()).toEqual(['Hub-annex', 'Mill-annex']);
    knows(ann, mill({}));
    ann.modules.set('Mill-annex', gateRoom('player-cyd', 'pass'));
    ann.modules.set('Mill-hall', gateRoom('player-cyd', 'pass'));
    expect((await live(35)).join()).toContain('Its owner was asked');
    expect(['Mill-hall', 'Mill-annex'].map((room) => readAsksIn(ann.modules.get(room)!).length)).toEqual([0, 1]);
  });

  it('are the ones of her list where her game can\'t tell a newer pass', async () => {
    ann.isLost = true;
    expect((await together()).at(-1)).toContain('gave you passes');
    expect(passes(ben)).toEqual(['Hub-hall', 'Mill-hall', undefined]);
  });

  it('leave alone what another tab of his has put there', async () => {
    await together();
    ben.as(() => {
      const kept = JSON.parse(localStorage.getItem('ssf-ride-gates')!);
      localStorage.setItem('ssf-ride-gates', JSON.stringify({ ...kept, passes: { ...kept.passes, 'Docks-hall': passTo('Docks-hall') } }));
    });
    expect(passes(ben)).toEqual(['Hub-hall', 'Mill-hall', 'Docks-hall']);
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(6);
    expect(plans(ben)).toEqual([]);
    expect(ben.as(() => Object.keys(JSON.parse(localStorage.getItem('ssf-ride-gates')!).passes))).toEqual(['Hub-hall', 'Mill-hall', 'Docks-hall']);
  });

  it('take no plan with them that he made anew himself since', async () => {
    await together();
    ben.as(({ plans: all }) => { const [plan] = all.listPlans(); all.savePlan({ ...plan, made: plan.made + 1_000 }); });
    const [own] = plans(ben);
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(6);
    expect(plans(ben)).toEqual([own]);
  });

  it('leave alone what he had in PLANS himself', async () => {
    await together();
    const ride = ben.as(({ plans: all }) => all.listPlans());
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(6);
    expect(plans(ben)).toEqual([]);
    ben.as(({ plans: all }) => ride.forEach((plan) => all.savePlan(plan)));
    await together();
    expect(plans(ben)).toHaveLength(2);
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(6);
    expect(plans(ben)).toHaveLength(2);
  });

  it('do not push out what he had there where the list is full', async () => {
    const full = Array.from({ length: 19 }, (_, i) => `Own ${i} → Moon`);
    ben.as(({ plans: all, travel, stations }) => {
      const [hub, mill] = ['Hub', 'Mill'].map((name) => stations.listStations().find((station) => station.name === name)!);
      const plan = travel.planBetween(hub, mill, 'Ben', Date.now())!;
      for (const i of full.keys()) all.savePlan({ ...plan, id: `own-plan-${i}`, from: { ...plan.from, name: `Own ${i}` }, to: { ...plan.to, id: 'shared:moon', name: 'Moon' } });
    });
    expect((await together()).at(-1)).toBe('Ben: 🚖 Ann gave you passes to Hub and Mill.');
    expect(plans(ben)).toEqual(['Docks → Hub', ...full.reverse()]);
    expect(ben.page()).toContain('You have a pass to both stations. ✓');
  });

  it('are planned from where his ship is, or only with her where nobody can tell', async () => {
    ben.at = 'Hub';
    await together();
    expect(plans(ben)).toEqual(['Hub → Mill']);
    await ann.press('over ride');
    await ann.press('yes:over ride');
    await live(6);
    ben.at = 'Docks';
    await ben.press('duty');
    await ben.press('duty');
    await ann.press('to:Mill');
    await ann.press('ask');
    await live();
    await ben.press('offer:');
    await live();
    ben.at = null;
    await ann.press('pick:');
    await ann.press('yes:');
    await live(6);
    expect(plans(ben)).toEqual(['Hub → Mill']);
    // Nor where he isn't aboard: he is at the Docks, and the ship may be anywhere.
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(3);
    ben.at = 'Docks';
    await together('Mill', () => { ben.ship = false; });
    expect(plans(ben)).toEqual(['Hub → Mill']);
  });
});

describe('🛂 gates BY PERMISSION', () => {
  /** She sees the gate at the Mill as one BY PERMISSION. */
  const byPermission = (one: Rider, where = 'Mill'): void => one.as(({ stations }) => {
    const station = stations.listStations().find(({ name }) => name === where)!;
    stations.registerStation({ ...station, berths: [{ roomId: `${where}-hall`, doorId: 'north', gate: 1, access: 'pass' }] });
  });
  const mayDock = (room: ReturnType<typeof gateRoom>): boolean => gateAdmits(gateAccessIn(room, 'north', ben.player.key, 'Ben-ship'), 'Ben-ship');

  it('take his ship at once where they are her own', async () => {
    const mill = gateRoom(ann.as(({ identity }) => identity.getPlayerId()), 'pass');
    ann.modules.set('Mill-hall', mill);
    byPermission(ann);
    expect(mayDock(mill)).toBe(false);
    const news = await together();
    expect(news.join()).not.toContain('PERMISSION');
    expect(mayDock(mill)).toBe(true);
    // Only that ship, and only that gate was asked for, once.
    expect(gateAdmits(gateAccessIn(mill, 'north', undefined, 'Cyd-ship'), 'Cyd-ship')).toBe(false);
    await live(30);
    expect(ann.visits()).toBe(1);
  });

  it('are asked for where they are somebody else\'s, in his name', async () => {
    const mill = gateRoom('player-cyd', 'pass');
    byPermission(ann);
    // (Nobody is there at first.)
    expect((await together()).join()).not.toContain('PERMISSION');
    ann.modules.set('Mill-hall', mill);
    expect(await live(35)).toEqual(['Ann: 🚕 The gate at Mill docks ships BY PERMISSION only. Its owner was asked to let Ben dock.']);
    expect(mayDock(mill)).toBe(false);
    expect(readAsksIn(mill)).toEqual([expect.objectContaining({ doorId: 'north', ship: 'Ben-ship', shipName: 'The Ben', pub: ben.player.key, captain: 'Ben' })]);
    expect(await live(45)).toEqual([]);
    expect(ann.visits()).toBe(2);
    // Each ride asks anew: he could come with another ship.
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(2);
    expect(readAsksIn(mill)).toEqual([]);
    expect((await together()).join()).toContain('Its owner was asked');
    expect(ann.visits()).toBe(4);
  });

  it('forget what they were asked for a ride that is called off, and an OK for it, too', async () => {
    const off = async (): Promise<void> => {
      await ann.press('off ride');
      await ann.press('yes:off ride');
      await live(3);
    };
    // Her own.
    const own = gateRoom(ann.as(({ identity }) => identity.getPlayerId()), 'pass');
    ann.modules.set('Mill-hall', own);
    byPermission(ann);
    await together();
    expect(mayDock(own)).toBe(true);
    await off();
    expect(mayDock(own)).toBe(false);
    // Somebody else's, that nobody answers at for a while, also after the page is loaded again.
    const mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    await together();
    answerAskIn(mill, 'north', 'Ben-ship', 'cleared', Date.now());
    ann.isDeaf = true;
    ann.starts();
    await live(3);
    expect(mayDock(mill)).toBe(true);
    ann.modules.delete('Mill-hall');
    const before = ann.visits();
    await off();
    await live(10);
    expect(ann.visits() - before).toBe(1);
    // (As long as she doesn't look at the board, nobody knows.)
    ann.isDeaf = false;
    ann.modules.set('Mill-hall', mill);
    await live(35);
    expect(mayDock(mill)).toBe(false);
    const visits = ann.visits();
    await live(35);
    expect(ann.visits()).toBe(visits);
  });

  it('forget it also where they didn\'t say that they had heard it, and where the OK came late', async () => {
    const off = async (): Promise<void> => {
      await ann.press('off ride');
      await ann.press('yes:off ride');
      await live(3);
    };
    const mill = gateRoom(ann.as(({ identity }) => identity.getPlayerId()), 'pass');
    ann.modules.set('Mill-hall', mill);
    ann.isDeaf = true;
    await together();
    expect(mayDock(mill)).toBe(true);
    ann.isDeaf = false;
    await live(35);
    await off();
    expect(mayDock(mill)).toBe(false);
    const other = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', other);
    await together();
    const HOUR = 60 * 60_000;
    answerAskIn(other, 'north', 'Ben-ship', 'cleared', Date.now() + 23 * HOUR);
    ann.player.game.ahead = 25 * HOUR;
    await live(2);
    await off();
    expect(readAsksIn(other, Date.now() + 25 * HOUR)).toEqual([]);
  });

  it('forget what they were asked for somebody who didn\'t come, though the ride went on with another one', async () => {
    const cyd = await Rider.make('Cyd', [ann, ben]);
    [cyd.ship, cyd.at, cyd.roomId] = [true, 'Docks', 'Cyd-ship'];
    all.push(cyd);
    await cyd.as(() => cyd.player.game.market.openBoard());
    const mill = gateRoom('player-dora', 'pass');
    ann.modules.set('Mill-hall', mill);
    await together();
    ann.modules.clear();
    await ben.press('off lift');
    await ben.press('yes:off lift');
    await live(6);
    await cyd.press('duty');
    await live(2);
    await cyd.press('offer:');
    await live();
    await ann.press('pick:');
    await ann.press('yes:');
    await live(6);
    await ann.press('over ride');
    await ann.press('yes:over ride');
    await live(3);
    expect(readAsksIn(mill).map(({ ship }) => ship)).toEqual(['Ben-ship']);
    ann.modules.set('Mill-hall', mill);
    await live(60);
    expect(readAsksIn(mill)).toEqual([]);
  });

  it('keep what he was let in for himself since', async () => {
    const mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    await together();
    answerAskIn(mill, 'north', 'Ben-ship', 'refused', Date.now());
    askForGate(mill, { doorId: 'north', ship: 'Ben-ship', shipName: 'The Ben', pub: ben.player.key, captain: 'Ben' }, Date.now() + 1);
    answerAskIn(mill, 'north', 'Ben-ship', 'cleared', Date.now() + 2);
    await live(1);
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(5);
    expect(ann.visits()).toBe(2);
    expect(mayDock(mill)).toBe(true);
  });

  it('are tried less and less often where nobody answers', async () => {
    await together();
    await live(230);
    expect(ann.visits()).toBe(4);
  });

  it('forget it at both ends, and of each ship', async () => {
    const [hub, mill] = [gateRoom('player-cyd', 'pass'), gateRoom('player-cyd', 'pass')];
    for (const name of ['Hub', 'Mill']) byPermission(ann, name);
    ann.modules.set('Hub-hall', hub).set('Mill-hall', mill);
    const asked = (): string[] => [hub, mill].map((room) => readAsksIn(room).map(({ ship }) => ship).join());
    await together();
    expect(asked()).toEqual(['Ben-ship', 'Ben-ship']);
    // Nobody hears that it is off, and he comes with another ship.
    ann.modules.clear();
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(2);
    ben.room = 'bus';
    ann.modules.set('Hub-hall', hub).set('Mill-hall', mill);
    await together();
    await live(35);
    expect(asked()).toEqual(['Ben-bus', 'Ben-bus']);
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(2);
    expect(asked()).toEqual(['', '']);
    const visits = ann.visits();
    await live(40);
    expect(ann.visits()).toBe(visits);
  });

  it('forget nothing before the board is read, nor what has run out by itself', async () => {
    const mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    byPermission(ann);
    await together();
    await ann.as(() => ann.player.game.market.closeBoard());
    ann.starts();
    await live(3);
    expect([ann.visits(), readAsksIn(mill).length]).toEqual([1, 1]);
    await ann.as(() => ann.player.game.market.openBoard());
    ann.modules.clear();
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(3);
    expect(ann.visits()).toBe(2);
    ann.player.game.ahead = 49 * 60 * 60_000;
    await live(40);
    expect(ann.visits()).toBe(2);
  });

  it('keep what they were asked for a ride that is over, and what he asked for himself', async () => {
    const mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    byPermission(ann);
    await together();
    await ann.press('over ride');
    await ann.press('yes:over ride');
    await live(35);
    expect(readAsksIn(mill)).toHaveLength(1);
    expect(ann.visits()).toBe(1);
    // (He says it, too.)
    await together();
    await ben.press('over lift');
    await ben.press('yes:over lift');
    await live(35);
    expect(readAsksIn(mill)).toHaveLength(1);
    // What stands from before is his own.
    await together();
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(35);
    expect(readAsksIn(mill)).toHaveLength(1);
  });

  it('are asked anew for the next ride, though the last one was not taken back yet', async () => {
    const mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    byPermission(ann);
    await together();
    ann.modules.delete('Mill-hall');
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(2);
    ann.modules.set('Mill-hall', mill);
    await together();
    await live(35);
    expect(readAsksIn(mill)).toHaveLength(1);
    // Also where the one overtakes the other.
    ann.lag = 14_000;
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(1);
    ann.lag = 1;
    await together();
    await live(20);
    expect(readAsksIn(mill)).toHaveLength(1);
    // …and with that one off, it is gone.
    await ann.press('off ride');
    await ann.press('yes:off ride');
    await live(3);
    expect(readAsksIn(mill)).toEqual([]);
  });

  it('are asked for again where they didn\'t say that they had heard it', async () => {
    const mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    ann.isDeaf = true;
    byPermission(ann);
    expect((await together()).join()).not.toContain('PERMISSION');
    ann.isDeaf = false;
    // (Also with a clock that was set back since.)
    ann.player.game.ahead = -10 * 60_000;
    expect(await live(4)).toEqual([expect.stringContaining('Its owner was asked to let Ben dock.')]);
  });

  it('are the free ones, and are not asked for where another gate of that module takes any ship', async () => {
    const dock = (door: string, more: object) => mill.getMap('doors').set(door, { connectedRoomAddress: passTo('other'), paired: true, connectedAt: 1, ...more });
    const more = (door: string, wall: string, gateAccess: string): void => {
      mill.getMap('doorLayout').set(door, { id: door, wall, lateral: 0, placed: true });
      mill.getMap('doorPolicy').set(door, { passage: 'public', construction: 'owner', adapter: true, gate: 2, gateAccess });
    };
    const asks = async (): Promise<string[]> => {
      const news = await together();
      const at = readAsksIn(mill).map(({ doorId }) => doorId).join();
      await ann.press('off ride');
      await ann.press('yes:off ride');
      await live(2);
      return [at, news.find((words) => words.startsWith('Ann: 🚕 The gate')) ?? ''];
    };
    byPermission(ann);
    let mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    more('east', 'x+', 'open');
    expect(await asks()).toEqual(['', '']);
    // One that has another module on it for good is none.
    dock('east', {});
    expect(await asks()).toEqual(['north', expect.stringContaining('asked')]);
    // Nor one with a ship at it, though it would take any.
    mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    more('east', 'x+', 'open');
    dock('east', { transient: true });
    expect(await asks()).toEqual(['north', expect.stringContaining('asked')]);
    // The free one of two, and none that is closed.
    mill = gateRoom('player-cyd', 'pass');
    ann.modules.set('Mill-hall', mill);
    dock('north', { transient: true });
    more('east', 'x+', 'closed');
    more('west', 'x-', 'pass');
    expect(await asks()).toEqual(['west', expect.stringContaining('asked')]);
  });

  it('are said to be closed, if they are by now', async () => {
    ann.modules.set('Mill-hall', gateRoom('player-cyd', 'closed'));
    byPermission(ann);
    expect(await together()).toContain('Ann: 🚕 The gate at Mill is closed to ships now, so Ben can\'t dock there.');
  });

  it('are asked for also where her list says that they take any ship, and not by whoever drives', async () => {
    const mill = gateRoom('player-cyd', 'pass');
    for (const one of all) one.modules.set('Mill-hall', mill);
    expect((await together()).join()).toContain('Its owner was asked');
    await live(5);
    expect([ann.visits(), ben.went.length]).toEqual([1, 0]);
  });
});
