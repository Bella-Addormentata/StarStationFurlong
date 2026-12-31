// rideGates.ts: what opens the gates for the ship that comes for somebody. Each player has a game of their own.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readAsksIn } from './dockAsks';
import { gateAdmits } from './dockRules';
import { gateAccessIn } from './doorPolicy';
import { beginGames, chanceIs, endGames } from './marketTestKit';
import { PLANET, Rider, appCodeOf, gateRoom, hear } from './rideTestKit';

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

describe('🚪 the gates at both ends of a ride', () => {
  it('are open to whoever comes: they have passes, and both flights in PLANS', async () => {
    expect([gates(ben, 'Hub'), gates(ben, 'Mill')]).toEqual([0, 0]);
    const news = await together();
    expect(news.at(-1)).toBe('Ben: 🚖 Ann gave you passes to Hub and Mill. Where to fly is in PLANS on your phone.');
    expect(passes(ben)).toEqual(['Hub-hall', 'Mill-hall', undefined]);
    expect([gates(ben, 'Hub'), gates(ben, 'Mill')]).toEqual([1, 1]);
    expect(plans(ben).sort()).toEqual(['Docks → Hub', 'Hub → Mill']);
    expect(ben.page()).toContain('You have a pass to both stations, and where to fly is under FLIGHT PLANS.');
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
    expect((await live(25)).filter((words) => words.includes('passes'))).toHaveLength(1);
    expect(passes(ben)).toEqual(['Hub-hall', 'Mill-hall', undefined]);
  });

  it('show him a station that he has never heard of', async () => {
    ann.as(({ stations }) => stations.registerStation({ id: 'st-Attic', name: 'Attic', planetId: PLANET, orbitSlot: 5, welcomeRoomId: 'Attic-hall', berths: [{ roomId: 'Attic-hall', doorId: 'north', gate: 1 }] }));
    ann.holds.add('Attic');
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
  });
});

describe('🛂 gates BY PERMISSION', () => {
  /** She sees the gate at the Mill as one BY PERMISSION. */
  const byPermission = (one: Rider, access: 'pass' | 'closed' = 'pass'): void => one.as(({ stations }) => {
    const mill = stations.listStations().find(({ name }) => name === 'Mill')!;
    stations.registerStation({ ...mill, berths: [{ roomId: 'Mill-hall', doorId: 'north', gate: 1, access }] });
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
    expect(ann.visits).toBe(1);
  });

  it('are asked for where they are somebody else\'s, in his name', async () => {
    const mill = gateRoom('player-cyd', 'pass');
    byPermission(ann);
    // (Nobody is there at first.)
    expect((await together()).join()).not.toContain('PERMISSION');
    ann.modules.set('Mill-hall', mill);
    expect(await live(25)).toEqual(['Ann: 🚕 The gate at Mill docks ships BY PERMISSION only. Its owner was asked to let Ben dock.']);
    expect(mayDock(mill)).toBe(false);
    expect(readAsksIn(mill)).toEqual([expect.objectContaining({ doorId: 'north', ship: 'Ben-ship', shipName: 'The Ben', pub: ben.player.key, captain: 'Ben' })]);
    expect(await live(45)).toEqual([]);
    expect(ann.visits).toBe(2);
  });

  it('are said to be closed, if they are by now', async () => {
    ann.modules.set('Mill-hall', gateRoom('player-cyd', 'closed'));
    byPermission(ann);
    expect(await together()).toContain('Ann: 🚕 The gate at Mill is closed to ships now, so Ben can\'t dock there.');
  });

  it('are left alone by whoever drives', async () => {
    byPermission(ben);
    await together();
    await live(5);
    expect([ann.visits, ben.visits]).toEqual([0, 0]);
  });
});
