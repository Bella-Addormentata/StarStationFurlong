// faresHere.ts: what is paid for a ride, from boarding to arriving. Each player has a game of their own, and the ship has one
// record that both of them see.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
  ship.getMap('ship').set('flight', { status: 'in-flight', locationId: 'st-Hub', destinationId: 'st-Mill', departedAt: Date.now(), etaAt: Date.now() + 60_000 });
  ann.docks.clear();
  const news = await live(3);
  return to ? [...news, ...await docks(to)] : news;
}
async function docks(to: string): Promise<string[]> {
  for (const one of all) if (one.roomId === SHIP) [one.at, one.isUnderWay] = [to, false];
  ship.getMap('ship').set('flight', { status: 'docked', locationId: `st-${to}` });
  return live(5);
}
async function callsOff(one: Rider, what: string): Promise<string[]> {
  await one.press(what);
  await one.press(`yes:${what}`);
  return live(5);
}
/** What the box says: were they on their way together, and did they arrive? */
const says = (): string => ben.as(({ crates }) => crates.cratesIn(ship).map(({ label: { fare } }) => (fare?.there ? 'there' : fare?.rode ? 'rode' : '')).join());
const spends = (one: Rider, units: number): void => { one.as(({ pack }) => pack.spendOre({ ...pack.readPack(), iron: units }, {} as never, 'somewhere')); };
const due = (): unknown[] => ann.as(() => JSON.parse(localStorage.getItem('ssf-fares') ?? '[]'));

describe('🚕 the fare of a ride', () => {
  it('goes into the box as she comes aboard, and to him as they arrive together', async () => {
    gets(ann, 25);
    await comes();
    expect(all3()).toEqual([25, 0, 0]);
    expect(ann.page()).toContain('They ask for 10 iron ore. It goes into the fare box as you come aboard, and Ben gets it as you arrive together.');
    expect(ben.page()).toContain('The fare box is empty. The fare goes in as Ann comes aboard with it.');
    expect(await boards()).toEqual([
      'Ben: 🚖 Ann is aboard, and the fare is in the fare box: 10 iron ore. You get it as you arrive together.',
      'Ann: 🚕 Your fare, 10 iron ore, is in the fare box. Ben gets it as you arrive together.',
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

  it('is told to the ship again if it hadn\'t heard that she has it back, also with a full pack', async () => {
    gets(ann, 50);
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
    expect([iron(ann), inBox(), due().length]).toEqual([50, 10, 1]);
    ann.modules.get = (() => ship) as typeof ann.modules.get;
    expect(ofFare(await live(65))).toEqual([]);
    expect(all3()).toEqual([50, 0, 0]);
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
    expect(ofFare(await boards()).map((words) => words.slice(0, 4))).toEqual(['Ben:', 'Ann:']);
    expect(all3()).toEqual([15, 10, 0]);
    await flies('Mill');
    expect(all3()).toEqual([15, 0, 10]);
  });

  it('comes back at once the second time, too, and as much of it as there was no room for goes in with the rest', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    gets(ann, 28);
    await flies();
    // (43 in her pack, so 7 of the 10 fit.)
    expect(ofFare(await live(22))).toEqual(['Ann: 🚕 You have 7 iron ore of your fare back in your pack. That is full now, and the rest waits in the fare box.']);
    expect(all3()).toEqual([50, 3, 0]);
    expect(ann.page()).not.toContain('is in the fare box.');
    ben.at = 'Hub';
    ben.isUnderWay = false;
    ann.docks.set(SHIP, [{ gate: 1 }]);
    ann.enters(SHIP, ship);
    expect(ann.page()).not.toContain('is in the fare box.');
    await live(3);
    expect(all3()).toEqual([43, 10, 0]);
    expect(ann.page()).toContain('10 iron ore is in the fare box.');
    goesAshore();
    expect(ann.page()).toContain('10 iron ore is in the fare box.');
    expect(ofFare(await callsOff(ann, 'off ride'))).toHaveLength(1);
    expect(all3()).toEqual([50, 3, 0]);
    // What waits there for her is not in the way of her next ride with him: with that she has room for it.
    ann.enters(SHIP, ship);
    await ann.press('to:Mill');
    await ann.press('ask');
    await live();
    await ben.press('offer:');
    await live();
    await ann.press('pick:');
    await ann.press('yes:');
    await live(8);
    expect(all3()).toEqual([43, 10, 0]);
  });

  it('is on its way with her from when they leave until they come out somewhere', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    // (Only her game says so.)
    all = [ann];
    for (let i = 0; i < 3; i++) {
      await live(1);
      expect(says()).toBe('');
    }
    await flies();
    expect(says()).toBe('rode');
    // He steers by hand around the Docks,
    ann.at = 'Docks';
    await live(3);
    expect(says()).toBe('rode');
    // and has docked, though the game can't tell yet where that is.
    [ann.at, ann.isUnderWay] = [null, false];
    await live(3);
    expect(says()).toBe('rode');
    ann.at = 'Docks';
    await live(3);
    expect(says()).toBe('');
  });

  it('is his if she says that they are there while her game was about to fetch it', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    await flies();
    ann.slow = 4_000;
    for (let i = 0; i < 30 && ann.visits(SHIP) === 0; i++) await live(1);
    expect(all3()).toEqual([15, 10, 0]);
    await ann.press('over ride');
    await ann.press('yes:over ride');
    ann.slow = 0;
    expect(ofFare(await live(60)).filter((words) => words.startsWith('Ann'))).toEqual([]);
    await docks('Docks');
    expect(all3()).toEqual([15, 0, 10]);
  });

  it('stays in the box until they dock, if she left on the way, or for two days', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await flies();
    // (As a clone, somewhere else.)
    goesAshore();
    await callsOff(ann, 'off ride');
    await live(60);
    expect(all3()).toEqual([15, 10, 0]);
    ann.player.game.ahead += 48 * 3_600_000;
    expect(ofFare(await live(3))).toHaveLength(1);
    expect(all3()).toEqual([25, 0, 0]);
  });

  it('comes back to her once they have docked, though nobody is aboard to see that', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await flies();
    goesAshore();
    all = [ann];
    await live(60);
    expect(all3()).toEqual([15, 10, 0]);
    await docks('Docks');
    expect(ofFare(await live(120))).toHaveLength(1);
    expect(all3()).toEqual([25, 0, 0]);
  });

  it('is not his for a ride that is off, if she only comes by at the Mill', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    await live(2);
    all = [ben];
    await callsOff(ben, 'off lift');
    await flies('Mill');
    // She starts her game at the Mill, and steps aboard before that has heard of the board.
    all = [ann, ben];
    ann.as(() => ann.player.game.market.closeBoard());
    [ann.at, ann.isUnderWay] = ['Mill', false];
    ann.starts();
    ann.enters(SHIP, ship);
    ann.news();
    expect(says()).toBe('');
    expect(ofFare(await live(8))).toEqual(['Ann: 🚕 You have 10 iron ore of your fare back in your pack.']);
    expect(all3()).toEqual([25, 0, 0]);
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
    ben.starts();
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
    expect(ann.page()).toContain('Then your ride together is over, for both of you. Ben gets the fare.');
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
    spends(ben, 20);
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
    const visits = ann.visits(SHIP);
    await live(100);
    expect(ann.visits(SHIP)).toBe(visits);
    spends(ann, 20);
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

  it('is his, and once only, if her game was closed as they left', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    all = [ben];
    await flies('Mill');
    expect(all3()).toEqual([15, 10, 0]);
    // She wakes up aboard, where she wanted to go.
    all = [ann, ben];
    [ann.at, ann.isUnderWay] = ['Mill', false];
    ann.starts();
    expect(ofFare(await live(5))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
    expect(all3()).toEqual([15, 0, 10]);
    expect(due()).toEqual([]);
  });

  it('isn\'t asked for again if she sleeps on aboard', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    await flies();
    all = [ben];
    await docks('Mill');
    await flies('Docks');
    expect(all3()).toEqual([15, 0, 10]);
    all = [ann, ben];
    [ann.at, ann.isUnderWay] = ['Docks', false];
    ann.starts();
    expect(ofFare(await live(5))).toEqual([]);
    expect(ofFare(await flies('Mill'))).toEqual([]);
    expect(all3()).toEqual([15, 0, 10]);
  });

  it('is told to a ship that never heard of the box', async () => {
    gets(ann, 25);
    await comes();
    // (Her game is cut off as she pays.)
    const hers = new Y.Doc();
    Y.applyUpdate(hers, Y.encodeStateAsUpdate(ship));
    ann.enters(SHIP, hers);
    await live(3);
    expect(all3()).toEqual([15, 0, 0]);
    // (She might be aboard in another tab, for all that this one knows at first.)
    goesAshore();
    ann.starts();
    expect(ofFare(await callsOff(ann, 'off ride'))).toEqual([]);
    expect(ofFare(await live(90))).toEqual(['Ann: 🚕 You have 10 iron ore of your fare back in your pack.']);
    expect(all3()).toEqual([25, 0, 0]);
    expect(due()).toEqual([]);
  });

  it('stays in the box while she steps ashore now and then', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    for (let i = 0; i < 3; i++) {
      goesAshore();
      // (Seen from there, the ship isn't at the gate in the first moment.)
      ann.docks.clear();
      await live(2);
      ann.docks.set(SHIP, [{ gate: 1 }]);
      await live(5);
      ann.enters(SHIP, ship);
      await live(30);
    }
    expect(ann.visits(SHIP)).toBe(0);
    expect(all3()).toEqual([15, 10, 0]);
  });

  it.each([['the way that the game knows now', 0], ['the one that it noted as she paid', 1]])('is fetched by %s', async (_, isLost) => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    if (isLost) ann.isLost = true;
    else ann.holders.set(SHIP, 'ef');
    expect(ofFare(await callsOff(ann, 'off ride'))).toHaveLength(1);
    expect(all3()).toEqual([25, 0, 0]);
  });

  it('is asked for less and less often, and not while her pack is full', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    ann.modules.clear();
    gets(ann, 35);
    await callsOff(ann, 'off ride');
    await live(60);
    expect(ann.visits(SHIP)).toBe(0);
    spends(ann, 20);
    await live(300);
    // (At once, and after 30 s, 1, 2 and 4 minutes: one way each.)
    expect(ann.visits(SHIP)).toBe(4);
  });

  it('is his where she says that they are there, also if her pack is full', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    goesAshore();
    gets(ann, 35);
    await ann.press('over ride');
    await ann.press('yes:over ride');
    expect(ofFare(await live(8))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
  });

  it('stays where it is until the game knows where she is, what the room has, and what the board says', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    // On the title page, for a while.
    ann.starts();
    ann.as(({ builds, crates, tables }) => {
      builds.bindModuleBuildDoc(new Y.Doc(), '');
      crates.bindCratesDoc(new Y.Doc());
      tables.setRoomStateArrivedCheck(() => false);
    });
    ann.roomId = '';
    ann.docks.clear();
    await live(200);
    expect([ann.visits(SHIP), due().length]).toEqual([0, 1]);
    // The ship is on its way: first there is the title page's record, then one from before.
    ann.roomId = SHIP;
    await live(3);
    ann.as(({ builds, crates }) => {
      builds.bindModuleBuildDoc(new Y.Doc(), SHIP);
      crates.bindCratesDoc(new Y.Doc());
    });
    await live(3);
    expect(due()).toHaveLength(1);
    // And then the ship, while her game has yet to hear of the board.
    ann.as(() => ann.player.game.market.closeBoard());
    ann.enters(SHIP, ship);
    expect(ofFare(ann.news())).toEqual([]);
    expect(ofFare(await live(5))).toEqual([]);
    expect(all3()).toEqual([15, 10, 0]);
    expect(ann.page()).toContain('10 iron ore is in the fare box.');
    // Nor ashore.
    goesAshore();
    ann.docks.set(SHIP, [{ gate: 1 }]);
    await live(2);
    ann.as(() => ann.player.game.market.closeBoard());
    ann.news();
    await live(1);
    expect([ann.visits(SHIP), due().length]).toEqual([0, 1]);
  });

  it('waits for his pack also when he drives no more', async () => {
    gets(ann, 25);
    gets(ben, 46);
    await comes();
    await boards();
    await flies('Mill');
    await ben.press('duty');
    await live(3);
    expect(all3()).toEqual([15, 6, 50]);
    spends(ben, 20);
    await live(3);
    expect(all3()).toEqual([15, 0, 36]);
  });

  it('is no matter of hers any more once it is his, though he sleeps', async () => {
    gets(ann, 25);
    await comes();
    await boards();
    all = [ann];
    await flies('Mill');
    expect(all3()).toEqual([15, 10, 0]);
    expect(due()).toEqual([]);
  });

  describe('with her game open in two tabs', () => {
    let other: Rider;
    beforeEach(async () => {
      // (Each gets its turn at the pack a moment after it asked.)
      vi.stubGlobal('navigator', { locks: { request: async (_: string, what: () => unknown) => { for (let i = 0; i < 9; i++) await null; return what(); } } });
      other = await Rider.make('Ann', [ann, ben], ann);
      other.modules.set(SHIP, ship);
      other.enters('Hub-hall', hall.get('Hub')!);
      await other.as(() => other.player.game.market.openBoard());
      all.push(other);
      gets(ann, 25);
      await comes();
      other.docks.set(SHIP, [{ gate: 1 }]);
    });
    afterEach(() => {
      other.as(() => other.player.game.market.closeBoard());
      vi.unstubAllGlobals();
    });

    it('is left where it is by the one that isn\'t aboard', async () => {
      await boards();
      await flies();
      other.docks.clear();
      await live(60);
      expect(other.visits(SHIP)).toBe(0);
      await callsOff(other, 'off ride');
      expect(all3()).toEqual([15, 10, 0]);
      await docks('Mill');
      expect(all3()).toEqual([15, 0, 10]);
    });

    it('goes in once, and comes back once', async () => {
      other.enters(SHIP, ship);
      expect(ofFare(await boards()).filter((words) => words.startsWith('Ann'))).toHaveLength(1);
      expect(all3()).toEqual([15, 10, 0]);
      for (const one of [ann, other]) {
        one.enters('Hub-hall', hall.get('Hub')!);
        one.docks.clear();
        // (Both are on the line at the same time.)
        one.slow = 1_500;
      }
      expect(ofFare(await live(40))).toHaveLength(1);
      expect(all3()).toEqual([25, 0, 0]);
    });
  });

  describe('at another computer', () => {
    let other: Rider;
    beforeEach(async () => {
      other = await Rider.make('Ann', [ann, ben], ann, false);
      other.modules.set(SHIP, ship);
      await other.as(() => other.player.game.market.openBoard());
      all.push(other);
      gets(ann, 25);
      await comes();
      await boards();
      goesAshore();
      await live(2);
      other.enters(SHIP, ship);
      await live(2);
    });
    afterEach(() => other.as(() => other.player.game.market.closeBoard()));

    it('is his where she says there that they are there', async () => {
      all = [other, ben];
      expect(other.page()).toContain('10 iron ore is in the fare box.');
      await other.press('over ride');
      await other.press('yes:over ride');
      expect(ofFare(await live(8))).toEqual(['Ben: 🚖 You have 10 iron ore from Ann for the ride in your pack.']);
      expect([...all3(), iron(other)]).toEqual([15, 0, 10, 0]);
    });

    it('is not fetched back by the first one, either', async () => {
      await flies();
      await live(60);
      expect(all3()).toEqual([15, 10, 0]);
      await docks('Mill');
      expect(all3()).toEqual([15, 0, 10]);
    });
  });
});
