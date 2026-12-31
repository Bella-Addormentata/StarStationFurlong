// ridesApp.ts and taxiDuty.ts: one player asks for a ride by the buttons of RIDES, others go on duty and offer to come.
// Each has a game of their own.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { beginGames, chanceIs, endGames, pass } from './marketTestKit';
import { Player, hear } from './rideTestKit';

const MINUTE = 60_000;
const PLANET = 'planet-sovereign';

async function codeOf() {
  const app = await import('./ridesApp');
  const duty = await import('./taxiDuty');
  const stations = await import('./stations');
  const directory = await import('./stationDirectory');
  return { app, duty, stations, directory };
}

/** A player, and where they are. */
class Rider {
  at: string | null = 'Hub';
  ship = false;
  private constructor(readonly player: Player, private code: Awaited<ReturnType<typeof codeOf>>) {}

  static async make(name: string, others: Rider[] = []): Promise<Rider> {
    let code: Awaited<ReturnType<typeof codeOf>>;
    const player = await Player.make(name, others.map((other) => other.player), undefined, async () => { code = await codeOf(); });
    const one = new Rider(player, code!);
    one.as(({ app, stations, directory }) => {
      for (const [i, station] of ['Hub', 'Mill', 'Docks'].entries()) {
        const welcomeRoomId = `${station}-hall`;
        stations.registerStation({ id: `st-${station}`, name: station, planetId: PLANET, orbitSlot: i + 1, welcomeRoomId, berths: [{ roomId: welcomeRoomId, doorId: 'north', gate: 1 }] });
      }
      directory.setStationDirectory(directory.directoryFromStationRecords(() => stations.listStations(), (roomId) => btoa(JSON.stringify({ roomId })), () => null));
      app.initRides(() => ({
        station: stations.listStations().find((station) => station.name === one.at) ?? null, region: PLANET, ship: one.ship ? { room: `${name}-ship`, name: `The ${name}`, tank: 100 } : null,
      }));
    });
    return one;
  }
  as<T>(what: (code: Awaited<ReturnType<typeof codeOf>>) => T): T {
    return this.player.game.run(() => what(this.code));
  }
  /** What the page says… */
  page = (): string => this.as(({ app }) => app.html()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  buttons = (): string[] => [...this.as(({ app }) => app.html()).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
  /** …and one of its buttons, by the beginning of what it is. They look at it for a second first. */
  async press(start: string): Promise<string> {
    const button = this.buttons().find((what) => what.startsWith(start));
    if (!button) throw new Error(`${this.player.name} has no button ${start}: ${this.buttons().join(' ')}`);
    await pass(1_000);
    this.as(({ app }) => app.press(button));
    return this.page();
  }
  news = (): string[] => this.as(({ app }) => app.ridesNews());
}

let ann: Rider;
let ben: Rider;
let all: Rider[];
beforeAll(async () => { await codeOf(); }, 60_000);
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
    expect(ben.page()).toContain('You offered to come for 10 iron ore.');
    expect(await live()).toEqual(['Ann: 🚕 Ben offers to come for you, for 10 iron ore. Look at RIDES in PLANS on your phone.']);

    // (They are no friends, so she is asked once more.)
    expect(await ann.press('pick:')).toContain('Ben is not a friend of yours.');
    expect(await ann.press('no')).toContain('GO WITH BEN TAKE IT BACK');
    await ann.press('pick:');
    expect(await ann.press('yes:')).toMatch(/You said yes to Ben\. Their game answers/);
    const news = await live(6);
    expect(news).toEqual([expect.stringMatching(/^Ben: 🚕 Ann takes your offer\./), expect.stringMatching(/^Ann: 🚕 Ben comes for you with The Ben, there at about \d\d:\d\d\.$/)]);
    expect(ann.page()).toMatch(/Ben comes for you with The Ben, there at about \d\d:\d\d\. They ask for 10 iron ore\./);
    expect(ben.page()).toContain('Hub → Mill You come for Ann, for 10 iron ore. Fly to Hub, dock');

    await ben.press('there:lift');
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
    await ann.press('there:ride');
    expect(await live(6)).toEqual(['Ben: 🚕 Ann says that your ride is over: you are there.']);
    await together();
    expect(ann.buttons()).toEqual(['there:ride', 'off ride', 'there:lift', 'off lift'].slice(0, 2));
    await ann.press('off ride');
    expect(await ann.press('no')).toContain('Ben comes for you');
    await ann.press('off ride');
    await ann.press('yes:off ride');
    expect(await live(6)).toEqual(['Ben: 🚕 Ann called the ride off.']);
    await together();
    await ben.press('off lift');
    await ben.press('yes:off lift');
    expect(await live(6)).toEqual(['Ann: 🚕 Ben can\'t come for you after all. Others can offer again.']);
    expect(ann.page()).toContain('Nobody has offered to come yet.');
    expect(await ann.press('back')).toContain('Where to?');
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
    await asks();
    await hear(all.map(({ player }) => player));
    expect(told(ben)).toHaveLength(1);
    expect(ben.as(({ duty }) => [duty.tendDuty(null), duty.dutyAround()])).toEqual([[], PLANET]);
    expect(ben.as(({ duty }) => [duty.tendDuty('planet-aris'), duty.dutyAround()])).toEqual([[], 'planet-aris']);
    expect(ben.page()).toContain('Nobody asks for a ride now.');
  });

  it('hears of the others once they are done with the one they come for', async () => {
    await ben.press('duty');
    await asks();
    await live();
    await ben.press('offer:');
    await live();
    await ann.press('pick:');
    await ann.press('yes:');
    await live(6);
    // (Ann calls it off, and wants to go elsewhere, before he knows.)
    await ann.press('off ride');
    await ann.press('yes:');
    await asks('Docks');
    await pass(5 * MINUTE);
    const news = await live(20);
    expect(news.filter((what) => what.startsWith('Ben'))).toEqual(['Ben: 🚕 Ann called the ride off.', expect.stringContaining('Ann asks for a ride from Hub to Docks')]);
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
