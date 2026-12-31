// ridesApp.ts and taxiDuty.ts: one player asks for a ride by the buttons of RIDES, others go on duty and offer to come.
// Each has a game of their own.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginGames, chanceIs, endGames, pass } from './marketTestKit';
import { PLANET, Rider, appCodeOf, hear } from './rideTestKit';

const MINUTE = 60_000;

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
  ben.ship = true;
  ben.at = 'Docks';
  for (const one of all) await one.as(() => one.player.game.market.openBoard());
}, 30_000);
afterEach(() => {
  for (const one of all) one.as(() => one.player.game.market.closeBoard());
  endGames();
});

/** So many seconds of the game. What was new for each: "Ann: 🚕 …". */
async function live(seconds = 3): Promise<string[]> {
  const news: string[] = [];
  for (let i = 0; i < seconds; i++) {
    await hear(all.map(({ player }) => player));
    for (const one of all) news.push(...one.news().map((what) => `${one.player.name}: ${what}`));
  }
  return news;
}
async function asks(where = 'Mill'): Promise<void> {
  await ann.press(`to:${where}`);
  await ann.press('ask');
}

describe('🚕 RIDES', () => {
  it('goes from asking for a ride to being there, by its buttons', async () => {
    expect(ann.buttons()).toEqual(['to:Mill-hall', 'to:Docks-hall', 'friends']);
    await ben.press('duty');
    await live();
    await asks();
    expect(ann.page()).toMatch(/Hub → Mill You asked for that\. It stands for 1 h\. Nobody has offered/);
    expect(await live()).toEqual(['Ben: 🚕 Ann asks for a ride from Hub to Mill. Look at RIDES in PLANS on your phone.']);
    expect(ben.page()).toMatch(/Ann Hub → Mill To them: leaves in \d+ min, \d+ min in flight, \d+ fuel\. With them: 1 min in flight, 2\d fuel\. OFFER TO COME FOR 10 IRON ORE/);
    await ben.press('offer:');
    expect(ben.page().match(/You offered to come for 10 iron ore\./g)).toHaveLength(1);
    expect(await live()).toEqual(['Ann: 🚕 Ben offers to come for you, for 10 iron ore. Look at RIDES in PLANS on your phone.']);

    // (They are no friends, so she is asked once more.)
    expect(await ann.press('pick:')).toContain('Ben is not a friend of yours.');
    expect(await ann.press('no')).toContain('GO WITH BEN TAKE IT BACK');
    await ann.press('pick:');
    expect(await ann.press('yes:')).toMatch(/You said yes to Ben\. Their game answers/);
    const news = await live(6);
    expect(news).toEqual([expect.stringMatching(/^Ben: 🚕 Ann takes your offer\./), expect.stringMatching(/^Ann: 🚕 Ben comes for you with The Ben, there at about \d\d:\d\d\.$/), 'Ben: 🚖 Ann gave you passes to Hub and Mill. Where to fly is in PLANS on your phone.']);
    expect(ann.page()).toMatch(/Ben comes for you with The Ben, there at about \d\d:\d\d\. They ask for 10 iron ore\./);
    expect(ben.page()).toContain('Hub → Mill You come for Ann, for 10 iron ore. Fly to Hub, dock, and take them along. The fare box is empty. The fare goes in as Ann comes aboard with it. You have a pass to both stations, and');

    expect(await ben.press('over lift')).toContain('YES, WE ARE THERE NO');
    await ben.press('yes:over lift');
    expect(await live(6)).toEqual(['Ann: 🚕 Ben says that your ride is over: you are there.']);
    expect(ann.buttons()).toContain('to:Mill-hall');
    expect(ben.page()).toContain('Nobody asks for a ride now.');
  });

  it('is ended by the rider, too, or called off by either of them, once they are sure', async () => {
    const together = async (): Promise<void> => {
      await asks();
      await live();
      await ben.press('offer:');
      await live();
      await ann.press('pick:');
      await ann.press('yes:');
      await live(6);
    };
    await ben.press('duty');
    await together();
    await ann.press('over ride');
    await ann.press('yes:over ride');
    expect(await live(6)).toEqual(['Ben: 🚕 Ann says that your ride is over: you are there.']);
    await together();
    expect(ann.buttons()).toEqual(['over ride', 'off ride']);
    await ann.press('off ride');
    expect(await ann.press('no')).toContain('Ben comes for you');
    await ann.press('off ride');
    // (What he was asked in that moment is over with it, and not said yes to next time.)
    expect(await ben.press('off lift')).toContain('YES, CALL IT OFF');
    await ann.press('yes:off ride');
    expect(await live(6)).toEqual(['Ben: 🚕 Ann called the ride off.']);
    expect(ben.page()).toContain('Nobody asks for a ride now.');
    await together();
    expect(ben.buttons()).not.toContain('yes:off lift');
    await ben.press('off lift');
    await ben.press('yes:off lift');
    expect(await live(6)).toEqual(['Ann: 🚕 Ben can\'t come for you after all. Others can offer again.']);
    expect(ann.page()).toContain('Nobody has offered to come yet.');
    expect(await ann.press('back')).toContain('Where to?');
  });

  it('tells who waits that the ship is there, once, and is over as soon as they are where they go', async () => {
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    // (Nor is it over where nobody comes yet.)
    ann.at = 'Mill';
    expect(await live()).toEqual([]);
    ann.at = 'Hub';
    // (A ship that is there already, of somebody who isn't picked yet, is no news.)
    ann.docks.set('Ben-ship', [{ gate: 2 }]);
    expect(await live()).toEqual([]);
    ann.docks.clear();
    await ann.press('pick:');
    expect(ann.page()).toContain('YES');
    await ann.press('yes:');
    await live(8);
    expect(ann.page()).toMatch(/Ben comes for you with The Ben, there at/);
    // (Her game knows that it was docked at the annex on another day.)
    const annex = (lastSeen: number): void => ann.as(() => localStorage.setItem('ssf-station-atlas', JSON.stringify({
      'Hub-hall': { roomId: 'Hub-hall', name: 'Hub', doors: { east: { targetSeed: '', targetRoomId: 'annex' } }, lastSeen: 1 },
      annex: { roomId: 'annex', name: 'The Annex', gates: { north: 4 }, doors: { north: { targetSeed: '', targetRoomId: 'Ben-ship', transient: true } }, lastSeen },
    })));
    annex(Date.now() - 60 * MINUTE);
    expect(await live()).toEqual([]);
    expect(ann.page()).toContain('Ben comes for you');
    annex(Date.now());
    expect(await live()).toEqual(['Ann: 🚕 Ben is here: The Ben is docked at gate 4 of The Annex. Go aboard.']);
    expect(ann.page()).toContain('is docked at gate 4 of The Annex.');
    ann.as(() => localStorage.removeItem('ssf-station-atlas'));
    expect(await live(1)).toEqual([]);
    // (Whoever is aboard already needs no news of that.)
    ann.roomId = 'Ben-ship';
    expect(await live()).toEqual([]);
    ann.roomId = 'Hub-hall';
    ann.docks.set('Ben-ship', [{ gate: 2 }]);
    expect(await live()).toEqual(['Ann: 🚕 Ben is here: The Ben is docked at gate 2. Go aboard.']);
    expect(ann.page()).toContain('Ben is here: The Ben is docked at gate 2. Go aboard. They ask');
    // (It has to leave for a while, and is back.)
    ann.docks.clear();
    expect(await live()).toEqual([]);
    ann.docks.set('Ben-ship', [{ gate: 1 }]);
    expect(await live()).toEqual(['Ann: 🚕 Ben is here: The Ben is docked at gate 1. Go aboard.']);
    // She goes, and they fly.
    [ann.roomId, ann.at, ann.docks] = ['Ben-ship', null, new Map()];
    expect(ann.page()).toContain('You are aboard The Ben, with Ben.');
    expect(await live()).toEqual([]);
    [ann.roomId, ann.at] = ['Mill-hall', 'Mill'];
    expect(await live(6)).toEqual(['Ann: 🚕 You are at Mill, and your ride is over. Ben hears of that.', 'Ben: 🚕 Ann says that your ride is over: you are there.']);
    expect([ann.player.ride(), ben.player.rider()]).toEqual([null, null]);
  });

  it('is not called off with TAKE IT BACK in the moment in which somebody says that they come', async () => {
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    await ann.press('pick:');
    await ann.press('yes:');
    expect(ann.buttons()).toEqual(['back']);
    await live(6); // (Her page doesn't show that yet.)
    ann.as(({ app }) => app.press('back'));
    expect(ann.page()).toContain('YES, CALL IT OFF WITH BEN');
    expect(await live(6)).toEqual([]);
    expect([ann.player.driver(), ben.player.rider()]).toEqual(['Ben', ann.player.key]);
  });

  it('goes with a friend at one press, and is for friends only if they want it so', async () => {
    await ben.press('duty');
    await ann.press('friends');
    await asks();
    await live();
    expect(ben.page()).toContain('Nobody asks for a ride now.');
    ben.player.knows(ann.player);
    ann.player.knows(ben.player);
    expect(ben.page()).toContain('Ann , a friend of yours Hub → Mill');
    // (Nothing has changed on the board for that: he hears of it a bit later.)
    expect(await live(20)).toEqual(['Ben: 🚕 Ann asks for a ride from Hub to Mill. Look at RIDES in PLANS on your phone.']);
    await ben.press('offer:');
    await live();
    expect(await ann.press('pick:')).toContain('You said yes to Ben.');
  });

  it('presses no button that has only just come there', async () => {
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    const [pick] = ann.buttons();
    ann.as(({ app }) => app.press(pick)); // (It has only just come.)
    expect(ann.page()).not.toContain('is not a friend');
    await pass(1_000);
    ann.as(({ app }) => app.press(pick));
    expect(ann.page()).toContain('is not a friend');
    const [yes] = ann.buttons();
    ann.as(({ app }) => app.press(yes)); // (The second click of the same press.)
    expect(ann.page()).toContain('is not a friend');
    // Where to go is chosen as quickly as they like.
    await ann.press('back');
    for (const to of ['Mill-hall', 'Docks-hall']) ann.as(({ app }) => app.press(`to:${to}`));
    expect(ann.page()).toContain('ASK FOR A RIDE TO DOCKS');
  });

  it('says why nothing came of it, until the next button', async () => {
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    const [pick] = ann.buttons();
    await ben.press('unoffer:');
    await live();
    ann.page();
    await pass(1_000);
    ann.as(({ app }) => app.press(pick));
    expect(ann.page()).toMatch(/^THAT OFFER IS OVER\. 🚕/);
    expect(await ann.press('back')).toMatch(/^🚕/);
    // It is over for him too, whatever was on his page.
    const offer = ben.buttons().find((what) => what.startsWith('offer:'))!;
    await live();
    ben.page();
    await pass(1_000);
    ben.as(({ app }) => app.press(offer));
    expect(ben.page()).toMatch(/^THAT REQUEST IS OVER\./);
  });

  it('is not to be had on the way, and nobody offers to come from there', async () => {
    await ben.press('duty');
    await ann.press('to:Mill');
    ann.at = null;
    expect(ann.page()).toContain('once you are at a station');
    await pass(1_000);
    ann.as(({ app }) => app.press('ask'));
    expect(ann.page()).toMatch(/^THERE IS NO FLIGHT TO THERE NOW\./);
    ann.at = 'Hub';
    expect(await ann.press('ask')).toContain('You asked for that.');
    await live();
    const offer = ben.buttons().find((what) => what.startsWith('offer:'))!;
    ben.at = null;
    expect(ben.page()).toContain('once your ship is at a station');
    await pass(1_000);
    ben.as(({ app }) => app.press(offer));
    expect(ben.page()).toMatch(/^YOUR SHIP CAN’T GET THERE FROM HERE NOW\./);
    ben.ship = false;
    expect(ben.page()).toContain('Go aboard your ship');
  });

  it('opens with a station that they have in mind', () => {
    expect(ann.as(({ app }) => app.usesRides())).toBe(false);
    ann.as(({ app }) => app.press('to:Docks-hall'));
    expect(ann.page()).toContain('ASK FOR A RIDE TO DOCKS');
    ann.as(({ app }) => app.press('to:nowhere'));
    expect(ann.buttons()).not.toContain('ask');
  });

  it('asks nobody to be sure of what is over by itself, nor of the next one', async () => {
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    await ann.press('pick:');
    await ben.press('unoffer:');
    await live();
    expect(ann.buttons()).toEqual(['back']);
    await ben.press('offer:');
    await live();
    expect(ann.buttons()).toEqual([expect.stringMatching(/^pick:/), 'back']);
    // (Nor does a YES count for another one than it was asked for.)
    await pass(1_000);
    ann.as(({ app }) => app.press('yes:off ride'));
    expect(ann.page()).toMatch(/^🚕 GET A RIDE Hub → Mill You asked for that\./);
    // Ben says that they are there while she is about to call it off: that is not the first thing on her next ride.
    ann.player.knows(ben.player);
    const together = async (): Promise<void> => {
      await live();
      await ann.press('pick:');
      await live(6);
    };
    await together();
    await ann.press('off ride');
    await ben.press('over lift');
    await ben.press('yes:');
    await live(6);
    await asks();
    await live();
    await ben.press('offer:');
    await together();
    expect(ann.buttons()).toEqual(['over ride', 'off ride']);
  });

  it('presses nothing with the second click on what opened it', async () => {
    const part = { className: '', innerHTML: '', addEventListener: () => {}, contains: () => false };
    vi.stubGlobal('document', { createElement: () => part, activeElement: null });
    const open = (to?: string): void => { ann.as(({ app }) => app.ridesPart(to)); };
    open('Mill-hall');
    expect(part.innerHTML).toContain('ASK FOR A RIDE TO MILL');
    await pass(5_000);
    open();
    await pass(300);
    ann.as(({ app }) => app.press('ask'));
    expect(ann.page()).toContain('ASK FOR A RIDE TO MILL');
    await pass(300);
    ann.as(({ app }) => app.press('ask'));
    expect(ann.page()).toContain('You asked for that.');
    ann.as(({ app }) => app.keepRidesUp());
    expect(part.innerHTML).toContain('You asked for that.');
  });

  it('says that the board is read only until it was', async () => {
    const cyd = await Rider.make('Cyd', all);
    all.push(cyd);
    expect(cyd.page()).toMatch(/^LOOKING FOR THE BOARD\.\.\./);
    await asks();
    await hear(all.map(({ player }) => player));
    const opens = cyd.as(() => cyd.player.game.market.openBoard());
    await opens;
    expect(cyd.page()).toMatch(/^(READING THE BOARD\.\.\. )?🚕/);
    await live();
    expect(cyd.page()).toMatch(/^🚕/);
    expect(await cyd.press('to:Mill')).toMatch(/^🚕/);
    expect(await cyd.press('ask')).toMatch(/^🚕/);
    cyd.as(() => cyd.player.game.market.closeBoard());
    expect(cyd.page()).toMatch(/^LOOKING/);
  });

  it('is what they open PLANS for while they use it', async () => {
    const uses = (one: Rider): boolean => one.as(({ app }) => app.usesRides());
    await ben.press('duty');
    await asks();
    expect([uses(ann), uses(ben)]).toEqual([true, true]);
    await ann.press('back');
    await ben.press('duty');
    expect([uses(ann), uses(ben)]).toEqual([false, false]);
  });
});

describe('🚖 on duty', () => {
  const told = (one: Rider): string[] => one.news().filter((what) => what.includes('asks for a ride'));

  it('hears of who asks from then on, and once in a while of the same player', async () => {
    await asks();
    expect(await live()).toEqual([]); // (Nobody is on duty.)
    await ben.press('duty');
    expect(await live()).toEqual([]); // (He has it before him.)
    expect(ben.page()).toContain('Ann Hub → Mill');
    const again = async (): Promise<string[]> => {
      await ann.press('back');
      await asks('Docks');
      return live();
    };
    expect(await again()).toEqual([expect.stringContaining('Ann asks for a ride from Hub to Docks')]);
    expect(await again()).toEqual([]);
    expect(ben.page()).toContain('Ann Hub → Docks');
    await pass(5 * MINUTE);
    expect(await live()).toEqual([]);
    expect(await again()).toHaveLength(1);
    // What came while he was off duty is before him as well.
    await ben.press('duty');
    await pass(5 * MINUTE);
    expect(await again()).toEqual([]);
    await ben.press('duty');
    expect(await live()).toEqual([]);
  });

  it('has what they offered on the page as long as it stands', async () => {
    const cyd = await Rider.make('Cyd', all);
    all.push(cyd);
    [cyd.ship, cyd.at] = [true, 'Docks'];
    await cyd.as(() => cyd.player.game.market.openBoard());
    for (const one of [ben, cyd]) await one.press('duty');
    await asks();
    await live();
    for (const one of [ben, cyd]) await one.press('offer:');
    await live();
    const pick = ann.buttons().find((what) => what.startsWith(`pick:${cyd.player.key}`))!;
    await ann.press(pick);
    await ann.press('yes:');
    await live(6);
    expect(cyd.page()).toContain('You come for Ann');
    expect(ben.page()).toContain('Nobody asks for a ride now. You will hear of it. Ann Hub → Mill You offered to come for 10 iron ore. They said yes to somebody else. TAKE IT BACK');
    // It is there after a new start of the game, too, when he isn't on duty any more.
    ben.as(({ duty }) => duty.forgetDutyForTest());
    expect(ben.page()).toMatch(/^🚖 DRIVE OTHERS You are aboard .* GO ON DUTY Ann Hub → Mill You offered/);
    expect(ben.as(({ app }) => app.usesRides())).toBe(true);
    expect(await ben.press('unoffer:')).not.toContain('You offered');
    expect(ben.as(({ app }) => app.usesRides())).toBe(false);
  });

  it('says how long it takes from when they were picked on, and doesn\'t come much later than they said', async () => {
    const mins = (): number[] => ann.as(() => ann.player.offers()).map((lift) => lift.mins);
    const comes = (): { mins: number; from: number } | null => { const lift = ann.player.as(({ rides }) => rides.whoComes()); return lift && { mins: lift.mins, from: lift.entry.from }; };
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    const [first] = mins();
    // Some minutes later the launch window is another one. (His ship waits where he left it.)
    ben.ship = false;
    await pass(2 * MINUTE);
    await live();
    expect(mins()).toEqual([first]);
    await ann.press('pick:');
    await ann.press('yes:');
    await live(6);
    const now = ben.as(({ directory }) => directory.planHop('st-Docks', 'st-Hub', comes()!.from))!;
    expect(comes()!.mins).toBe(Math.ceil((now.arriveAt - comes()!.from) / MINUTE + 1));
    expect(comes()!.mins).not.toBe(first);
    ben.ship = true;
    // Nobody can tell that while he flies.
    await ann.press('off ride');
    await ann.press('yes:');
    await live(6);
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    const [then] = mins();
    ben.at = null;
    await pass(3 * MINUTE);
    await live();
    await ann.press('pick:');
    await ann.press('yes:');
    await live(6);
    expect(comes()!.mins).toBe(then);
  });

  it('doesn\'t come from where it takes much longer, or where they can\'t come from at all', async () => {
    const offered = async (): Promise<void> => {
      ben.at = 'Hub';
      await asks();
      await live();
      await ben.press('offer:');
      await live();
      expect(ann.page()).toContain('They are at your station. GO WITH BEN');
    };
    await ben.press('duty');
    await offered();
    ben.at = null; // (Under way: nobody can tell.)
    await live(20);
    expect(ann.page()).toContain('GO WITH BEN');
    ben.at = 'Far';
    ben.ship = false; // (He isn't aboard: nobody can tell whether it is there.)
    await live(20);
    expect(ann.page()).toContain('GO WITH BEN');
    [ben.ship, ben.tank, ben.room] = [true, 500, 'other']; // (Another ship of his: that says nothing of the one that he offered.)
    await live(20);
    expect(ann.page()).toContain('GO WITH BEN');
    ben.room = 'ship';
    expect(ben.as(({ stations, ways }) => { const far = stations.listStations().find(({ name }) => name === 'Far')!; const cab = { region: PLANET, at: ways.stopOf(far, Date.now())!, tank: 500, fuel: 500 }; return ways.minsThere(ways.wayFor(cab, ann.player.ride()!, Date.now())!, cab, Date.now()); })).toBeGreaterThan(10);
    expect(await live(20)).toEqual([expect.stringMatching(/^Ben: 🚕 Your ship can't be with Ann in the time that you said any more/)]);
    expect(ann.page()).toContain('Nobody has offered');
    await ann.press('back');
    // The same as they are picked.
    await offered();
    await ann.press('pick:');
    await ann.press('yes:');
    ben.at = 'Far';
    ben.ship = true;
    expect((await live(6)).filter((what) => what.startsWith('Ann'))).toEqual(['Ann: 🚕 Ben can\'t come for you after all. Others can offer again.']);
    await ann.press('back');
    await ben.press('duty');
    // Nor does it fly to another planet, or without fuel.
    for (const change of [() => { ben.region = 'planet-aris'; }, () => { ben.tank = 1; }]) {
      [ben.region, ben.tank] = [PLANET, 100];
      await ben.press('duty');
      await offered();
      // (Also if their game was started again meanwhile.)
      ben.as(({ duty }) => duty.forgetDutyForTest());
      change();
      await live(20);
      expect(ann.page()).toContain('Nobody has offered');
      await ann.press('back');
    }
  });

  it('takes back what they offered as they go off duty', async () => {
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    expect(ann.page()).toContain('GO WITH BEN');
    await ben.press('duty');
    await live();
    expect(ann.page()).toContain('Nobody has offered');
    expect(ben.page()).toContain('GO ON DUTY');
  });

  it('is around the planet where their ship is, wherever they walk', async () => {
    await ben.press('duty');
    await live();
    ben.ship = false;
    ben.region = 'planet-aris';
    await asks();
    await hear(all.map(({ player }) => player));
    expect(told(ben)).toHaveLength(1);
    expect(ben.as(({ duty }) => [duty.tendDuty(null), duty.dutyAround()])).toEqual([[], PLANET]);
    expect(ben.as(({ duty }) => [duty.tendDuty('planet-aris'), duty.dutyAround()])).toEqual([[], 'planet-aris']);
    expect(ben.page()).toContain('Nobody asks for a ride now.');
    // As they come back they hear of whoever has asked for one there meanwhile.
    const cyd = await Rider.make('Cyd', all);
    all.push(cyd);
    await cyd.as(() => cyd.player.game.market.openBoard());
    await cyd.press('to:Mill');
    await cyd.press('ask');
    ben.ship = true;
    expect(await live(20)).toEqual([]);
    ben.region = PLANET;
    expect(await live(20)).toEqual([expect.stringContaining('Ben: 🚕 Cyd asks for a ride from Hub to Mill')]);
  });

  it('has all of that before them, too, if the board is only opened then', async () => {
    const cyd = await Rider.make('Cyd', all);
    all.push(cyd);
    cyd.ship = true;
    await asks();
    await cyd.press('duty');
    expect(cyd.news()).toEqual([]);
    expect(await live(5)).toEqual([]);
    expect(cyd.page()).toContain('Ann Hub → Mill');
    // However long that takes.
    await cyd.press('duty');
    cyd.player.game.drop!();
    await ann.press('back');
    await asks();
    await cyd.press('duty');
    expect(await live(40)).toEqual([]);
    expect(cyd.as(() => cyd.player.game.market.boardState())).toBe('offline');
    expect(await live(40)).toEqual([]);
    expect(cyd.page()).toContain('Ann Hub → Mill');
  });

  it('hears of whoever asks for one from then on, if their clock is slow, too', async () => {
    ann.player.game.ahead = -10 * MINUTE;
    await ben.press('duty');
    expect(await live(20)).toEqual([]);
    await asks();
    expect(await live()).toEqual([expect.stringContaining('Ben: 🚕 Ann asks for a ride')]);
  });

  it('hears of a request again once it is open again', async () => {
    const cyd = await Rider.make('Cyd', all);
    all.push(cyd);
    cyd.ship = true;
    await cyd.press('duty');
    await ben.press('duty');
    await live();
    await asks();
    expect((await live()).filter((what) => what.startsWith('Cyd'))).toHaveLength(1);
    await ben.press('offer:');
    await live();
    await ann.press('pick:');
    await ann.press('yes:');
    await live(6);
    await pass(5 * MINUTE);
    await ben.press('off lift');
    await ben.press('yes:');
    expect((await live(6)).filter((what) => what.startsWith('Cyd'))).toEqual([expect.stringContaining('Ann asks for a ride from Hub to Mill')]);
    // (Their game keeps the board open for that.)
    cyd.as(() => cyd.player.game.market.closeBoard());
    cyd.news();
    expect(cyd.as(() => cyd.player.game.market.boardState())).not.toBe('idle');
  });

  it('hears of the others once they are done with the one they come for', async () => {
    const cyd = await Rider.make('Cyd', all);
    all.push(cyd);
    await cyd.as(() => cyd.player.game.market.openBoard());
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    await ann.press('pick:');
    await ann.press('yes:');
    await live(6);
    await cyd.press('to:Docks');
    await cyd.press('ask');
    expect(await live(20)).toEqual([]);
    await ann.press('off ride');
    await ann.press('yes:');
    expect(await live(20)).toEqual(['Ben: 🚕 Ann called the ride off.', expect.stringContaining('Cyd asks for a ride from Hub to Docks')]);
  });

  it('asks everybody for the same fare, which it keeps', async () => {
    const fare = (): unknown => ben.as(({ duty }) => duty.fareNow());
    await ben.press('duty');
    expect(fare()).toEqual({ kind: 'iron', units: 10 });
    await ben.press('fares');
    for (const what of ['ice', '10', '1']) await ben.press(`fare:${what}`);
    expect(ben.page()).toContain('For a ride you ask for 21 ice');
    expect(await ben.press('fares')).toContain('21 ice ASK FOR SOMETHING ELSE');
    ben.as(({ duty }) => duty.forgetDutyForTest());
    expect(fare()).toEqual({ kind: 'ice', units: 21 });
    ben.as(({ duty }) => duty.setFare(null));
    ben.as(({ duty }) => duty.forgetDutyForTest());
    expect(fare()).toBeNull();
    for (const junk of ['{', '{"kind":"gold"}', '7', '{"kind":"iron","units":51}']) {
      ben.player.game.kept.set('ssf-taxi-fare', junk);
      ben.as(({ duty }) => duty.forgetDutyForTest());
      expect(fare()).toEqual({ kind: 'iron', units: 10 });
    }
  });

  it('changes an offer for another fare', async () => {
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    const [pick] = ann.buttons();
    await ben.press('fares');
    await ben.press('fare:1');
    expect(await ben.press('offer:')).toContain('You offered to come for 11 iron ore.');
    await live();
    expect(ann.page()).toContain('For 11 iron ore.');
    await pass(1_000);
    ann.as(({ app }) => app.press(pick));
    expect(ann.page()).toMatch(/^THAT OFFER IS OVER\./);
  });
});
