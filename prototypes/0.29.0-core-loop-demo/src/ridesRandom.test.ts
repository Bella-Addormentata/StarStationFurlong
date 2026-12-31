/** 🚕 Five games with the market's board open, two of them one player's. In a random order their players ask for rides,
 *  offer to come, pick, call off, get there, close the board, and lose touch with each other, and hear of it all late and out of
 *  order. Once they have all heard from each other, whoever is picked and says that they come does so for one rider
 *  only, and both of them know that. */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asLift, asRide, isPicked } from './marketRides';
import { beginGames, endGames, pass, skip } from './marketTestKit';
import { DOCKS, HUB, MILL, Player, iron, settle, trip } from './rideTestKit';

const RUNS = Number(process.env.RIDES_RUNS ?? 60);
const FIRST = Number(process.env.RIDES_SEED ?? 1);
const STEPS = 60;
const MINUTE = 60_000;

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

let players: Player[] = [];
beforeAll(async () => {
  beginGames();
  for (const name of ['Ann', 'Ben', 'Cyd', 'Dee']) players.push(await Player.make(name, players));
  players.push(await Player.make('Ann', players, players[0]));
}, 60_000);
afterAll(() => endGames());

/** What happened over all the stories: a kind of thing that never did is not tested. */
const did: Record<string, number> = {};
const note = (what: string): void => { did[what] = (did[what] ?? 0) + 1; };

async function story(seed: number): Promise<string[]> {
  const next = draws(seed);
  const one = <T,>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!; // (or none of none)
  const log: string[] = [];
  const wrong: string[] = [];

  // All begin with nothing, each by a clock of their own.
  for (const { game } of players) {
    game.kept.delete('ssf-market-mine');
    game.ahead = Math.round((next() - 0.5) * 4 * MINUTE);
    game.startAnew(players[0]!.game);
    for (const key of [...game.entries.keys()]) game.entries.delete(key);
  }
  for (const { game } of players) for (const waits of game.mail.values()) waits.length = 0;
  for (const player of players) {
    player.as(({ rides }) => rides.forgetRidesForTest());
    await player.as(() => player.game.market.openBoard());
  }

  const acts: Record<string, (player: Player) => boolean> = {
    ask: (player) => player.ask(trip(...one([[HUB, MILL], [MILL, DOCKS]] as const)), next() < 0.1) === null,
    offer: (player) => {
      const ride = one(player.sees());
      return !!ride && player.offerFor(ride, one([null, iron(5), iron(9)])) === null;
    },
    pick: (player) => {
      const lift = one(player.offers());
      return !!lift && player.as(({ rides }) => rides.pickLift(lift)) === null;
    },
    'take back': (player) => !!player.ride() && next() < 0.3 && (player.as(({ rides }) => rides.takeBackRide()), true),
    'not come': (player) => {
      const lift = player.as(({ rides }) => rides.comingFor()?.lift ?? rides.myOffers()[0]);
      return !!lift && next() < 0.3 && (player.as(({ rides }) => rides.takeBackLift(lift)), true);
    },
  };
  acts['are there'] = (player) => {
    const as = player.driver() ? 'rider' : player.rider() ? 'driver' : null;
    return !!as && next() < 0.5 && (player.as(({ rides }) => rides.endTogether(as)), true);
  };
  const names = [...Object.keys(acts), 'offer', 'pick', ...Array<string>(12).fill('hear'), 'wait', 'open'];

  for (let step = 0; step < STEPS; step++) {
    const player = one(players);
    const what = one(names);
    if (what in acts) {
      // (Whoever can, beginning with this one.)
      const from = players.indexOf(player);
      const who = [...players.slice(from), ...players.slice(0, from)].find((each) => acts[what]!(each));
      if (who) {
        note(what);
        log.push(`${who.name} ${what}`);
      }
    } else if (what === 'hear') {
      // (Now and then one of them is out of touch with another.)
      for (const to of players) for (const from of players) {
        if (from === to || next() < 0.4) continue;
        for (let i = from.game.mail.get(to.game)!.length; i > 0; i--) to.game.hear(from.game, next() < 0.8 ? 0 : Math.floor(next() * i));
      }
    } else if (what === 'wait') {
      await skip(one([1, 1, 2, 3, 11, 40]) * MINUTE);
    } else if (next() < 0.4) player.as(() => player.game.market.closeBoard());
    else await player.as(() => player.game.market.openBoard());
    await pass(1_000);
    for (const each of players) for (const { what: news } of each.tend()) {
      note(news);
      log.push(`${each.name} hears ${news}`);
    }
    // A driver never says that they come for two, on one computer.
    for (const each of players) {
      const coming = each.as(() => each.game.market.myEntries()).flatMap((entry) => (entry.until > Date.now() + 5 * MINUTE ? asLift(entry) ?? [] : [])).filter(({ comes }) => comes);
      if (coming.length > 1 && each.name !== 'Ann') wrong.push(`${each.name} comes for ${coming.length} at once`);
    }
  }

  // Everybody is there, and hears of all that was said.
  for (const player of players) await player.as(() => player.game.market.openBoard());
  for (let i = 0; i < 4; i++) {
    await settle(players);
    for (const player of players) player.tend();
  }
  const size = players[0]!.game.entries.size;
  await settle(players);
  for (const player of players) player.tend();
  await settle(players);

  const board = [...players[0]!.game.entries.keys()].sort();
  for (const player of players) if ([...player.game.entries.keys()].sort().join() !== board.join()) wrong.push(`${player.name}'s board is another one`);
  if (board.length > size) wrong.push('they still have something to say');
  const entries = [...players[0]!.game.entries.values()] as Parameters<typeof asRide>[0][];
  const [rides, lifts] = [entries.flatMap((entry) => asRide(entry) ?? []), entries.flatMap((entry) => asLift(entry) ?? [])].map((all) => all.filter(({ entry }) => entry.until > Date.now() + 5 * MINUTE)) as [ReturnType<typeof asRide>[], ReturnType<typeof asLift>[]];
  for (const key of new Set(players.map((player) => player.key))) {
    if (rides.filter((ride) => ride!.who === key).length > 1) wrong.push('somebody asks for two rides');
    if (lifts.filter((lift) => lift!.who === key && lift!.comes).length > 1) wrong.push('somebody comes for two');
  }
  for (const lift of lifts) if (lift!.comes && !rides.some((ride) => isPicked(lift!, ride!))) wrong.push(`${lift!.name} comes for nobody`);
  for (const ride of rides) if (ride!.picked && !lifts.some((lift) => lift!.comes && isPicked(lift!, ride!))) wrong.push(`${ride!.name} waits for nobody`);
  for (const player of players) {
    const lift = lifts.find((one) => one!.comes && one!.rider === player.key);
    if ((lift?.name ?? null) !== player.driver() && lift) wrong.push(`${player.name} doesn't know who comes`);
    if (lift) note('together');
  }
  for (const player of players) player.as(() => player.game.market.closeBoard());
  return wrong.map((what) => `story ${seed}: ${what}\n  ${log.join('\n  ')}`);
}

describe('rides, in any order', () => {
  it(`come out the same for all, over ${RUNS} stories`, async () => {
    const wrong: string[] = [];
    for (let seed = FIRST; seed < FIRST + RUNS && wrong.length === 0; seed++) wrong.push(...(await story(seed)));
    if (process.env.RIDES_RUNS) console.log(JSON.stringify(did));
    expect(wrong).toEqual([]);
    if (RUNS >= 60) for (const what of ['ask', 'offer', 'pick', 'take back', 'not come', 'comes', 'gone', 'picked', 'off', 'are there', 'there', 'together']) expect([what, did[what] ?? 0, (did[what] ?? 0) > 0]).toEqual([what, did[what] ?? 0, true]);
  }, 120_000);
});
