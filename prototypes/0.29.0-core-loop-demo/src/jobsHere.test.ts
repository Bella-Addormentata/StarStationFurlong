// jobsHere.ts: what somebody sends is on the list of all that is to be brought, wherever it is, and whoever has it.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Trader } from './dealTestKit';
import { MOST_OPEN } from './market';
import { allHear, beginGames, endGames, pass, skip } from './marketTestKit';
import { oreOf, type OreCount } from './ore';

let ann: Trader;
let ben: Trader;
let cyd: Trader;
let everybody: Trader[];
beforeEach(async () => {
  beginGames();
  ann = (await Trader.make('Ann')).enter('store');
  ben = (await Trader.make('Ben', [ann])).enter('haven');
  cyd = (await Trader.make('Cyd', [ann, ben])).enter('store');
  everybody = [ann, ben, cyd];
  for (const one of everybody) await one.as(() => one.game.market.openBoard());
});
afterEach(() => {
  for (const one of everybody) one.as(() => one.game.market.closeBoard());
  endGames();
});

/** All of them hear of what is on the board, and those who are in the same room of what is there. */
async function round(): Promise<void> {
  for (let i = 0; i < 2; i++) {
    for (const one of everybody) one.tend();
    await allHear(everybody.map((one) => one.game));
    for (const one of everybody) for (const other of everybody) if (one !== other && one.room === other.room) one.meet(other);
    await pass(1_000);
  }
}
const to = (room: string) => ({ station: room, room, name: room });
const send = (id: string, room: string | null, pays?: Partial<OreCount>): void => ann.as(({ cratesHere }) => {
  cratesHere.sendTo(id, room === null ? null : to(room));
  if (pays) cratesHere.payFor(id, oreOf(pays));
});
/** What there is to bring, as somebody sees it: "crate store > haven pays 5". */
const sees = (one: Trader): string[] => one.as(({ jobs, ore }) => jobs.jobsNow().map(({ job, at, has }) =>
  `${job.what} ${at.place.room} > ${job.to.place.room} pays ${ore.oreTotal(job.pays)}${has ? `, ${has.name} ${has.came ? 'brought' : 'has'} it` : ''}`).sort());
const news = (one: Trader): string[] => one.as(({ jobs }) => jobs.tendJobs().map(jobs.jobWords));
const listOf = (id: string) => ann.as(({ jobs, cratesDoc }) => jobs.listOf(cratesDoc.crateOf(id)!));
/** All that somebody ever signed that is still kept. */
const signed = (one: Trader): number => one.as(() => one.game.market.myEntries().length);
/** Ben says that he has the crate that is to be brought, or that it is somewhere. */
const lie = (where?: string): void => ben.as(({ jobs }) => {
  const { job } = jobs.jobsNow()[0];
  ben.game.market.tellBoard({ brings: { owner: job.owner, sent: job.sent, ...(where && { at: { region: 'r', place: { room: where, roomName: where, station: '', stationName: '' } } }) } }, { after: Date.now(), state: where ? 'came' : 'open' });
});

describe('📋 the list of all that is to be brought', () => {
  it('has what pays something, for everybody, until it has arrived', async () => {
    const crate = ann.crate({ iron: 30 });
    await round();
    expect(sees(cyd)).toEqual([]);
    send(crate, 'haven', { iron: 5 });
    await round();
    expect([sees(ann), sees(ben), sees(cyd)]).toEqual(Array(3).fill(['crate store > haven pays 5']));

    // Cyd takes it along, and sets it down on the way; Ben brings it from there.
    expect(await cyd.lift(crate)).toBeNull();
    await round();
    expect(sees(ben)).toEqual(['crate store > haven pays 5, Cyd has it']);
    cyd.enter('half');
    const { id: there } = await cyd.setDown();
    cyd.enter('elsewhere');
    await round();
    expect(sees(ben)).toEqual(['crate half > haven pays 5']);
    // He says so once, however long he stays there.
    cyd.enter('half');
    const says = (): number[] => cyd.as(() => cyd.game.market.myEntries()).map(({ rev }) => rev);
    const was = says();
    await pass(60_000);
    await round();
    expect(says()).toEqual(was);
    // He may think better of it, and once more.
    expect(await cyd.lift(there)).toBeNull();
    await round();
    expect(sees(ben)).toEqual(['crate store > haven pays 5, Cyd has it']);
    const { id: again } = await cyd.setDown();
    await round();
    expect([again, sees(ben)]).toEqual([there, ['crate half > haven pays 5']]);
    cyd.enter('elsewhere');
    ben.enter('half').meet(cyd);
    expect(await ben.lift(there)).toBeNull();
    await round();
    expect(sees(cyd)).toEqual(['crate half > haven pays 5, Ben has it']);
    const { came, id } = await ben.enter('haven').setDown();
    await round();
    expect([came, sees(cyd)]).toEqual([true, ['crate half > haven pays 5, Ben brought it']]);

    // Ann hears of it, wherever she is, and once she has been there it is off the list.
    expect([news(ann), news(ann), news(ben), news(cyd)]).toEqual([['📮 Ben says that your crate has come to haven.'], [], [], []]);
    ann.enter('haven').meet(ben);
    await round();
    expect([sees(cyd), sees(ann)]).toEqual([[], []]);
    expect(ann.inCrate(id)).toEqual({ iron: 25 });
  });

  it('has what pays nothing only if its owner puts it on there, and nothing that they take off', async () => {
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven');
    await round();
    expect([sees(cyd), listOf(crate), signed(ann)]).toEqual([[], 'off', 0]);
    // Nobody hears of who has it, either.
    expect(await cyd.lift(crate)).toBeNull();
    const { id } = await cyd.setDown();
    await round();
    expect([id, signed(cyd)]).toEqual([crate, 0]);

    const put = (on: boolean): void => ann.as(({ jobs }) => jobs.setOnList(crate, on));
    put(true);
    await round();
    expect([sees(cyd), listOf(crate)]).toEqual([['crate store > haven pays 0'], 'on']);
    put(false);
    await round();
    expect([sees(cyd), listOf(crate)]).toEqual([[], 'off']);
    // It stays off it, whatever it pays by then, until she wants it there again.
    send(crate, 'haven', { iron: 5 });
    await round();
    expect(sees(cyd)).toEqual([]);
    put(true);
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 5']);
    // Cyd has no say in that.
    cyd.as(({ jobs }) => jobs.setOnList(crate, false));
    await round();
    expect(sees(cyd)).toHaveLength(1);
  });

  it('says what it is now: what it pays, and where it goes, or no longer', async () => {
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    await round();
    send(crate, 'haven', { iron: 20 });
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 20']);
    // Nothing is signed again as long as nothing changes.
    const revs = (): number[] => ann.as(({ jobs }) => jobs.myJobs().map(({ entry }) => entry.rev));
    const was = revs();
    await pass(60_000);
    await round();
    expect(revs()).toEqual(was);
    // It is off it for as long as it pays nothing.
    for (const [iron, seen] of [[0, []], [20, ['crate store > haven pays 20']]] as const) {
      ann.as(({ cratesHere }) => cratesHere.payFor(crate, oreOf({ iron })));
      await round();
      expect(sees(cyd)).toEqual(seen);
    }
    send(crate, 'moon', { iron: 5 });
    await round();
    expect(sees(cyd)).toEqual(['crate store > moon pays 5']);
    send(crate, null);
    await round();
    expect(sees(cyd)).toEqual([]);
    // One that is put away is not to be brought either.
    const other = ann.crate({});
    send(other, 'haven');
    ann.as(({ jobs }) => jobs.setOnList(other, true));
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 0']);
    ann.as(({ cratesHere }) => cratesHere.takeAway(other, false));
    await round();
    expect(sees(cyd)).toEqual([]);
  });

  it('has it once more if who brought it took it up again, and its owner hears of it again', async () => {
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven');
    ann.as(({ jobs }) => jobs.setOnList(crate, true));
    await round();
    const { id: there } = await cyd.bring(crate, 'haven');
    await round();
    const says = '📮 Cyd says that your crate has come to haven.';
    expect(news(ann)).toEqual([says]);
    const { id: half } = await cyd.bring(there, 'half');
    ann.enter('half').meet(cyd);
    await pass(16_000);
    await round();
    expect(sees(ben)).toEqual(['crate half > haven pays 0']);
    ann.enter('store');
    await cyd.bring(half, 'haven');
    // (She is where it stood at first, and nobody has told her there that it was taken along.)
    await round();
    expect([news(ann), news(ann)]).toEqual([[says], []]);
  });

  it('has none that somebody else took along as well, once its owner knows that it has arrived', async () => {
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    ben.enter('store');
    await round();
    // Two of them take it, out of touch.
    for (const [one, where] of [[ben, 'haven'], [cyd, 'half']] as const) expect(await one.bring(crate, where)).toMatchObject({ came: where === 'haven' });
    await round();
    ann.enter('haven').meet(ben);
    await round();
    ann.enter('half').meet(cyd);
    await pass(16_000);
    await round();
    expect([ann.as(({ cratesDoc }) => cratesDoc.crates().filter(({ stands, label }) => stands && label.to).length), sees(ben)]).toEqual([1, []]);
  });

  it('goes along with its owner, who may set it down somewhere else', async () => {
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    await round();
    expect(await ann.lift(crate)).toBeNull();
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 5, Ann has it']);
    ann.enter('half');
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 5, Ann has it']);
    await ann.setDown();
    await round();
    expect([sees(cyd), ann.as(({ jobs }) => jobs.myJobs().map(({ from }) => from.place.room))]).toEqual([['crate half > haven pays 5'], ['half']]);
    // She brings it herself, and gets no news of that.
    const id = ann.as(({ cratesDoc }) => cratesDoc.crates().find(({ stands }) => stands)!.id);
    const { came } = await ann.bring(id, 'haven');
    await round();
    expect([came, sees(cyd), news(ann)]).toEqual([false, [], []]);
  });

  it('has a gas can on it as well', async () => {
    const can = ann.can({ oxygen: 100 });
    ann.carry({ iron: 10 });
    ann.as(({ cratesHere }) => cratesHere.sendTo(can, to('haven')));
    expect(await ann.as(({ gasCanHere }) => gasCanHere.payWithCan(can, oreOf({ iron: 5 }), () => Infinity))).toBeNull();
    await round();
    expect(sees(cyd)).toEqual(['can store > haven pays 5']);
    const { came, got } = await cyd.bring(can, 'haven');
    await round();
    expect([came, got, sees(ben)]).toEqual([true, { iron: 5 }, ['can store > haven pays 5, Cyd brought it']]);
    expect(news(ann)).toEqual([expect.stringMatching(/^📮 Cyd says that your gas can has come to /)]);
  });
});

describe('📋 what others say of it', () => {
  it('counts until its owner has seen it otherwise for a minute', async () => {
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    await round();
    const later = async (ms: number): Promise<string[]> => {
      await pass(ms);
      ann.tend();
      await pass(0);
      return sees(ann);
    };
    lie();
    await allHear(everybody.map((one) => one.game));
    expect([sees(cyd), await later(0), await later(59_000)]).toEqual(Array(3).fill(['crate store > haven pays 5, Ben has it']));
    expect(await later(15_000)).toEqual(['crate store > haven pays 5']);
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 5']);

    // It is the same when he says that it has arrived; and whoever hides all of his hears nothing of it.
    lie('haven');
    await allHear(everybody.map((one) => one.game));
    expect([sees(cyd), sees(ann)]).toEqual([['crate store > haven pays 5, Ben brought it'], ['crate store > haven pays 5, Ben brought it']]);
    await cyd.as(async () => (await import('./chatRooms')).setBlocked(ben.key, true));
    expect(sees(cyd)).toEqual(['crate store > haven pays 5']);
    // She has to be there to see it.
    ann.enter('elsewhere');
    expect([await later(0), await later(100_000)]).toEqual(Array(2).fill(['crate store > haven pays 5, Ben brought it']));
    ann.enter('store');
    expect([await later(0), await later(59_000)]).toEqual(Array(2).fill(['crate store > haven pays 5, Ben brought it']));
    expect(await later(15_000)).toEqual(['crate store > haven pays 5']);
  });

  it('is nothing that anybody has to say while the board is closed: it hears of it later', async () => {
    const crate = ann.crate({ iron: 30 });
    for (const one of [ann, cyd]) one.as(() => one.game.market.closeBoard());
    send(crate, 'haven', { iron: 5 });
    ann.tend();
    ann.meet(cyd);
    await pass(1_000);
    expect(await cyd.lift(crate)).toBeNull();
    await round();
    expect(sees(ben)).toEqual([]);
    for (const one of [ann, cyd]) await one.as(() => one.game.market.openBoard());
    await pass(16_000);
    await round();
    expect(sees(ben)).toEqual(['crate store > haven pays 5, Cyd has it']);
  });

  it('is not over while its owner hears nothing, or is somewhere else', async () => {
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    await round();
    // She has come back, but nothing of the room has arrived yet.
    const room = ann.rooms.get('store')!;
    ann.rooms.delete('store');
    ann.enter('store');
    const arrived = (is: boolean) => ann.as(({ croupier }) => croupier.setRoomStateArrivedCheck(() => is));
    arrived(false);
    await pass(16_000);
    for (const one of everybody) one.tend();
    await allHear(everybody.map((one) => one.game));
    expect(sees(cyd)).toEqual(['crate store > haven pays 5']);
    arrived(true);
    ann.rooms.set('store', room);
    // Nor does she take it off the list where it never was, while the board is closed.
    ann.enter('elsewhere');
    ann.as(() => ann.game.market.closeBoard());
    await pass(16_000);
    ann.tend();
    await ann.as(() => ann.game.market.openBoard());
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 5']);
  });

  it('is in order though one of their clocks is behind', async () => {
    cyd.game.ahead = -20 * 60_000;
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    await round();
    expect(await cyd.lift(crate)).toBeNull();
    await round();
    expect(sees(ben)).toEqual(['crate store > haven pays 5, Cyd has it']);
    // Ben says that he has it, which is no longer so once it is there.
    ben.enter('elsewhere');
    lie();
    await round();
    expect(sees(ann)).toEqual(['crate store > haven pays 5, Ben has it']);
    await cyd.enter('haven').setDown();
    await round();
    expect(sees(ben)).toEqual(['crate store > haven pays 5, Cyd brought it']);
  });

  it('is over once its owner has seen it there, though it is their clock that is behind', async () => {
    ann.game.ahead = -20 * 60_000;
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    await round();
    lie();
    for (const ms of [0, 75_000]) {
      await round();
      await pass(ms);
    }
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 5']);
  });
});

describe('📋 her part of the list', () => {
  it('has only so many, and says so at the others', async () => {
    const all = Array.from({ length: MOST_OPEN + 1 }, () => ann.crate({ iron: 1 }));
    for (const id of all) {
      send(id, 'haven', { iron: 1 });
      await pass(1);
    }
    await round();
    expect([sees(cyd).length, all.map(listOf).filter((is) => is === 'full').length]).toEqual([MOST_OPEN, 1]);
    expect(ann.game.entries.size).toBe(MOST_OPEN);
    // There is room for it once another is off it.
    send(all.find((id) => listOf(id) === 'on')!, null);
    await round();
    await round();
    expect([sees(cyd).length, all.map(listOf).filter((is) => is === 'full').length]).toEqual([MOST_OPEN, 0]);
  });

  it('is up again when she comes by after a week, and off it when she says so, wherever she is', async () => {
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    await round();
    ann.enter('elsewhere');
    await skip(8 * 86_400_000);
    await round();
    expect(sees(cyd)).toEqual([]);
    ann.enter('store');
    await round();
    expect(sees(cyd)).toEqual(['crate store > haven pays 5']);
    const off = (): void => ann.as(({ jobs }) => jobs.takeOffList(jobs.myJobs()[0]));
    off();
    await round();
    expect([sees(cyd), listOf(crate)]).toEqual([[], 'off']);

    const on = (): void => ann.as(({ jobs }) => jobs.setOnList(crate, true));
    on();
    await round();
    expect(sees(cyd)).toHaveLength(1);
    ann.enter('elsewhere');
    off();
    await round();
    expect(sees(cyd)).toEqual([]);
    // It says so on the crate, too, once she comes to it, and stays off until she wants it up again.
    ann.enter('store');
    await round();
    expect([sees(cyd), listOf(crate)]).toEqual([[], 'off']);
    on();
    await round();
    expect([sees(cyd).length, listOf(crate)]).toEqual([1, 'on']);
    // So it does where somebody whose clock is ahead has had a word in it.
    ben.game.ahead = 30 * 60_000;
    lie();
    for (const ms of [0, 75_000]) {
      await round();
      await pass(ms);
    }
    ann.enter('elsewhere');
    off();
    await round();
    ann.enter('store');
    await round();
    on();
    await round();
    expect([sees(cyd).length, listOf(crate)]).toEqual([1, 'on']);
  });

  it('is one, though she plays at two computers', async () => {
    const twin = (await Trader.make('Ann', everybody, ann)).enter('store');
    everybody.push(twin);
    await twin.as(() => twin.game.market.openBoard());
    const crate = ann.crate({ iron: 30 });
    send(crate, 'haven', { iron: 5 });
    twin.meet(ann);
    for (const one of [ann, twin]) one.tend();
    await round();
    await round();
    expect([sees(cyd), ann.as(({ jobs }) => jobs.myJobs().length), twin.as(({ jobs }) => jobs.myJobs().length)]).toEqual([['crate store > haven pays 5'], 1, 1]);
  });
});
