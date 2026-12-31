// faresHere.ts: what is paid for a ride, from boarding to arriving. Each player has a game of their own, and the ship has one
// record that both of them see.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { beginGames, chanceIs, endGames } from './marketTestKit';
import { Rider, appCodeOf, hear } from './rideTestKit';

const SHIP = 'Ben-ship';
let ann: Rider;
let ben: Rider;
/** Those whose games run. */
let all: Rider[];
let ship: Y.Doc;
const hall = new Map<string, Y.Doc>();
beforeAll(async () => { await appCodeOf(); }, 60_000);
beforeEach(async () => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  ann = await Rider.make('Ann');
  ben = await Rider.make('Ben', [ann]);
  all = [ann, ben];
  ship = new Y.Doc();
  hall.clear();
  for (const name of ['Hub', 'Mill', 'Docks']) hall.set(name, new Y.Doc());
  ann.modules.set(SHIP, ship);
  [ben.ship, ben.at] = [true, 'Docks'];
  ben.enters(SHIP, ship);
  ann.enters('Hub-hall', hall.get('Hub')!);
  for (const one of all) await one.as(() => one.player.game.market.openBoard());
}, 30_000);
afterEach(() => {
  for (const one of [ann, ben]) one.as(() => one.player.game.market.closeBoard());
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
const gets = (one: Rider, iron: number): void => { one.as(({ pack }) => pack.stowAll({ iron })); };
const iron = (one: Rider): number => one.as(({ pack }) => pack.readPack().iron);
/** What is in the box, as the ship's own record has it. */
const inBox = (): number => ben.as(({ crates }) => crates.cratesIn(ship).reduce((sum, { ore }) => sum + ore.iron, 0));
const all3 = (): number[] => [iron(ann), inBox(), iron(ben)];
/** Whose news is it about the fare? */
const ofFare = (news: string[]): string[] => news.filter((words) => /fare|you have|from Ann for/.test(words));

/** She asks for a ride to the Mill, he comes, and docks at the Hub. */
async function comes(before = (): void => {}): Promise<void> {
  await ben.press('duty');
  before();
  await ann.press('to:Mill');
  await ann.press('ask');
  await live();
  await ben.press('offer:');
  await live();
  await ann.press('pick:');
  await ann.press('yes:');
  await live(6);
  ben.at = 'Hub';
  ann.docks.set(SHIP, [{ gate: 1 }]);
  await live(2);
}
const boards = (): Promise<string[]> => {
  ann.enters(SHIP, ship);
  return live(3);
};
const goesAshore = (name = 'Hub'): void => ann.enters(`${name}-hall`, hall.get(name)!);
async function flies(to: string | null = null): Promise<string[]> {
  for (const one of all) if (one.roomId === SHIP) [one.at, one.isUnderWay] = [null, true];
  ann.docks.clear();
  const news = await live(3);
  return to ? [...news, ...await docks(to)] : news;
}
async function docks(to: string): Promise<string[]> {
  for (const one of all) if (one.roomId === SHIP) [one.at, one.isUnderWay] = [to, false];
  return live(5);
}
async function callsOff(one: Rider, what: string): Promise<string[]> {
  await one.press(what);
  await one.press(`yes:${what}`);
  return live(5);
}
const due = (): unknown[] => ann.as(() => JSON.parse(localStorage.getItem('ssf-fares') ?? '[]'));

describe('🚕 the fare of a ride', () => {
  it('goes into the box as she comes aboard, and to him as they arrive together', async () => {
    gets(ann, 25);
    await comes();
    expect(all3()).toEqual([25, 0, 0]);
    expect(ann.page()).toContain('They ask for 10 iron ore. It goes into the fare box as you come aboard, and Ben gets it as you arrive together.');
    expect(ben.page()).toContain('The fare box is empty. The fare goes in as Ann comes aboard with it.');
    expect(await boards()).toEqual([
      'Ann: 🚕 Your fare, 10 iron ore, is in the fare box. Ben gets it as you arrive together.',
      'Ben: 🚖 Ann is aboard, and the fare is in the fare box: 10 iron ore. You get it as you arrive together.',
    ]);
    expect(all3()).toEqual([15, 10, 0]);
    // (That is no load for the ship, as it was none in her pack.)
    expect(ben.as(({ crates }) => crates.unitsInCrates(ship))).toBe(0);
    expect(ann.page()).toContain('10 iron ore is in the fare box. Ben gets it as you arrive together.');
    expect(ben.page()).toContain('10 iron ore is in the fare box. You get it as you arrive together.');
    expect(ofFare(await flies())).toEqual([]);
    expect(all3()).toEqual([15, 10, 0]);
    expect(ofFare(await docks('Mill'))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
    expect(all3()).toEqual([15, 0, 10]);
    expect(due()).toEqual([]);
    // Nor does anything more come of it, wherever they go.
    goesAshore('Mill');
    expect(ofFare(await live(40))).toEqual([]);
    expect(all3()).toEqual([15, 0, 10]);
    expect(ann.visits(SHIP)).toBe(0);
  });

  it('is nothing for a free ride', async () => {
    gets(ann, 25);
    await comes(() => ben.as(({ duty }) => { duty.setFare(null); }));
    expect(ofFare(await boards())).toEqual([]);
    expect(ann.page()).toContain('They ask for nothing.');
    expect(ben.page()).not.toContain('fare box');
    await flies('Mill');
    expect(all3()).toEqual([25, 0, 0]);
  });

  it('stays with her if she hasn\'t got it all, and he sees that', async () => {
    gets(ann, 4);
    await comes();
    expect(ann.page()).toContain('You have only 4 iron ore with you.');
    expect(ofFare(await boards())).toEqual(['Ann: 🚕 Ben asks for 10 iron ore, and you have 4 with you. The fare box is empty, and they see that.']);
    expect(ofFare(await live(5))).toEqual([]);
    expect(ben.page()).toContain('The fare box is empty.');
    goesAshore();
    await live(2);
    gets(ann, 6);
    expect(ofFare(await boards())).toHaveLength(2);
    expect(all3()).toEqual([0, 10, 0]);
  });

  it.each([['she', 'off ride'], ['he', 'off lift']])('goes back to her if %s calls it off before they leave', async (who, what) => {
    gets(ann, 25);
    await comes();
    await boards();
    expect(ofFare(await callsOff(who === 'she' ? ann : ben, what))).toEqual(['Ann: 🚕 You have 10 iron ore of your fare back in your pack.']);
    expect(all3()).toEqual([25, 0, 0]);
    expect(due()).toEqual([]);
    // (He flies on, with her aboard.)
    await flies('Mill');
    expect(all3()).toEqual([25, 0, 0]);
  });

  it('goes back to her also if she isn\'t aboard by then', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    // (Just to look around: the ship is there.)
    expect(ofFare(await live(40))).toEqual([]);
    expect(all3()).toEqual([15, 10, 0]);
    expect(ofFare(await callsOff(ann, 'off ride'))).toEqual(['Ann: 🚕 You have 10 iron ore of your fare back in your pack.']);
    expect(all3()).toEqual([25, 0, 0]);
    expect(due()).toEqual([]);
  });

  it('waits for a ship that doesn\'t answer, and is hers only once', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    ann.modules.clear();
    expect(ofFare(await callsOff(ann, 'off ride'))).toEqual([]);
    expect(all3()).toEqual([15, 10, 0]);
    // It hears her, but doesn't say so, and her game is started again.
    ann.modules.set(SHIP, ship);
    ann.isDeaf = true;
    await live(35);
    expect(all3()).toEqual([15, 10, 0]);
    ann.isDeaf = false;
    ann.starts();
    expect(ofFare(await live(3))).toHaveLength(1);
    expect(all3()).toEqual([25, 0, 0]);
    expect(due()).toEqual([]);
  });

  it('is told to the ship again if it hadn\'t heard that she has it back', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    // (The ship answers once, and is out of reach then.)
    const old = new Y.Doc();
    Y.applyUpdate(old, Y.encodeStateAsUpdate(ship));
    ann.modules.set(SHIP, old);
    let heard = 0;
    ann.modules.get = ((room: string) => (room !== SHIP ? undefined : heard++ === 0 ? old : undefined)) as typeof ann.modules.get;
    expect(ofFare(await callsOff(ann, 'off ride'))).toHaveLength(1);
    expect([iron(ann), inBox(), due().length]).toEqual([25, 10, 1]);
    ann.modules.get = (() => ship) as typeof ann.modules.get;
    expect(ofFare(await live(65))).toEqual([]);
    expect(all3()).toEqual([25, 0, 0]);
    expect(due()).toEqual([]);
  });

  it('is settled where they come out, if somebody calls it off in flight', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await flies();
    expect(ofFare(await callsOff(ann, 'off ride'))).toEqual([]);
    expect(all3()).toEqual([15, 10, 0]);
    // It is where she wanted to go.
    expect(ofFare(await docks('Mill'))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
    expect(all3()).toEqual([15, 0, 10]);
  });

  it('goes back to her where that is somewhere else', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await flies();
    await callsOff(ben, 'off lift');
    expect(ofFare(await docks('Docks'))).toEqual(['Ann: 🚕 You have 10 iron ore of your fare back in your pack.']);
    expect(all3()).toEqual([25, 0, 0]);
  });

  it('is still in the box if he flies elsewhere first', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    expect(ofFare(await flies('Docks'))).toEqual([]);
    expect(all3()).toEqual([15, 10, 0]);
    expect(ofFare(await flies('Mill'))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
  });

  it('is not his for that flight with her if he goes on without her', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await flies('Docks');
    goesAshore('Docks');
    expect(ofFare(await flies('Mill'))).toEqual([]);
    expect(all3()).toEqual([15, 10, 0]);
    expect(ofFare(await live(20))).toHaveLength(1);
    expect(all3()).toEqual([25, 0, 0]);
  });

  it('goes back to her if he leaves without her, and he gets nothing at the Mill', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    await flies();
    expect(all3()).toEqual([15, 10, 0]);
    expect(ofFare(await docks('Mill'))).toEqual([]);
    expect(all3()).toEqual([15, 10, 0]);
    expect(ofFare(await live(20))).toEqual(['Ann: 🚕 You have 10 iron ore of your fare back in your pack.']);
    expect(all3()).toEqual([25, 0, 0]);
    // The ride is on: he can come back for her, and she pays again.
    ben.at = 'Hub';
    ann.docks.set(SHIP, [{ gate: 1 }]);
    await boards();
    expect(all3()).toEqual([15, 10, 0]);
    await flies('Mill');
    expect(all3()).toEqual([15, 0, 10]);
  });

  it('is his also if her game was closed on the way', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await flies();
    all = [ben];
    expect(ofFare(await docks('Mill'))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
    expect(all3()).toEqual([15, 0, 10]);
    // She wakes up aboard, and later on somewhere else.
    all = [ann, ben];
    [ann.at, ann.isUnderWay] = ['Mill', false];
    ann.starts();
    expect(ofFare(await live(5))).toEqual([]);
    expect(due()).toEqual([]);
    expect(all3()).toEqual([15, 0, 10]);
  });

  it('is his if she is there, though neither game saw them dock', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await flies();
    // (His is closed, and hers was, until she is in the hall.)
    all = [ann];
    ann.at = 'Mill';
    goesAshore('Mill');
    await live(60);
    expect(all3()).toEqual([15, 10, 0]);
    expect(due()).toEqual([]);
    all = [ann, ben];
    [ben.at, ben.isUnderWay] = ['Docks', false];
    expect(ofFare(await live(3))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
    expect(all3()).toEqual([15, 0, 10]);
  });

  it('is his where she says that they are there, and not where he does', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await ben.press('over lift');
    expect(ofFare([await ben.press('yes:over lift'), ...await live(5)])).toEqual(expect.arrayContaining(['Ann: 🚕 You have 10 iron ore of your fare back in your pack.']));
    expect(all3()).toEqual([25, 0, 0]);
  });

  it.each([['aboard', 1], ['ashore', 0]])('…she %s', async (_, isAboard) => {
    gets(ann, 25);
    await comes();
    await boards();
    if (!isAboard) goesAshore();
    await ann.press('over ride');
    expect(ann.page().includes('Then your ride together is over, for both of you. Ben gets the fare.')).toBe(!!isAboard);
    await ann.press('yes:over ride');
    expect(ofFare(await live(8))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
    expect(all3()).toEqual([15, 0, 10]);
    await live(5);
    expect(due()).toEqual([]);
  });

  it('waits in the box for what a pack has no room for', async () => {
    gets(ann, 25);
    gets(ben, 46);
    await comes();
    await boards();
    expect(ofFare(await flies('Mill'))).toEqual(['Ben: 🚖 You have 4 iron ore from Ann for the ride in your pack. That is full now, and the rest waits in the fare box.']);
    expect(all3()).toEqual([15, 6, 50]);
    expect(ofFare(await live(5))).toEqual([]);
    ben.as(({ pack }) => pack.spendOre({ ...pack.readPack(), iron: 20 }, {} as never, 'somewhere'));
    expect(ofFare(await live(3))).toEqual(['Ben: 🚖 You have 6 iron ore from Ann for the ride in your pack.']);
    expect(all3()).toEqual([15, 0, 36]);
  });

  it.each([['aboard', 1], ['ashore', 0]])('…and hers, %s', async (_, isAboard) => {
    gets(ann, 10);
    await comes();
    await boards();
    if (!isAboard) goesAshore();
    gets(ann, 43);
    expect(ofFare(await callsOff(ann, 'off ride'))).toEqual(['Ann: 🚕 You have 7 iron ore of your fare back in your pack. That is full now, and the rest waits in the fare box.']);
    expect(all3()).toEqual([50, 3, 0]);
    ann.as(({ pack }) => pack.spendOre({ ...pack.readPack(), iron: 20 }, {} as never, 'somewhere'));
    expect(ofFare(await live(65))).toEqual(['Ann: 🚕 You have 3 iron ore of your fare back in your pack.']);
    expect(all3()).toEqual([33, 0, 0]);
    expect(due()).toEqual([]);
  });

  it('is nobody else\'s: not of who is aboard as well, nor of whoever flies the ship', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    const cyd = await Rider.make('Cyd', [ann, ben]);
    await cyd.as(() => cyd.player.game.market.openBoard());
    all.push(cyd);
    [cyd.at, cyd.isUnderWay] = ['Hub', false];
    cyd.enters(SHIP, ship);
    await flies('Mill');
    expect([...all3(), iron(cyd)]).toEqual([15, 0, 10, 0]);
  });
});
