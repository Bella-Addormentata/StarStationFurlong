/** 📋 Five games with the market's board open, two of them one player's, that lose touch with each
 *  other now and then. In a random order their players list things, change them and end them, close
 *  the board, load the page again and lose what their node had, over some days, and hear of each
 *  other late and out of order. Somebody deletes entries, writes over them, forges some and puts old
 *  ones back, and in some stories one of the clocks is days or a month off. Once they have all heard from each
 *  other they have the same board: the last word of each seller, nothing that anybody ended, and
 *  nothing that nobody signed. */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asEntry, isOpen, priceOf, type Signed, type Terms } from './market';
import { Game, allHear, beginGames, endGames, pass, skip } from './marketTestKit';

const RUNS = Number(process.env.MARKET_RUNS ?? 60);
const FIRST = Number(process.env.MARKET_SEED ?? 1);
const STEPS = 45;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** The clocks of those that are right differ by no more than this. */
const APART = 6 * HOUR;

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

const TERMS: Terms = {
  side: 'sell', good: 'iron', units: 2, price: priceOf('copper', 1, 2), least: 2, region: 'planet-sovereign',
  place: { room: 'home-1', roomName: 'Cargo Bay', station: 'welcome-1', stationName: 'Furlong Station' },
};

let games: Game[] = [];
beforeAll(async () => {
  beginGames();
  const ann = await Game.make('Ann');
  const ben = await Game.make('Ben', [ann]);
  const cleo = await Game.make('Cleo', [ann, ben]);
  const dora = await Game.make('Dora', [ann, ben, cleo]);
  games = [ann, ben, cleo, dora, await Game.make('Ann', [ann, ben, cleo, dora], ann)];
}, 20_000);
afterAll(() => endGames());

/** What happened over all the stories: a kind of thing that never did is not tested. */
const did: Record<string, number> = {};
const note = (what: string): void => { did[what] = (did[what] ?? 0) + 1; };

async function story(seed: number): Promise<string[]> {
  const next = draws(seed);
  const pick = (n: number): number => Math.floor(next() * n);
  const one = <T,>(from: readonly T[]): T => from[pick(from.length)]!;
  const log: string[] = [];

  // All begin with nothing, each by a clock of their own.
  for (const game of games) {
    for (const waits of game.mail.values()) waits.length = 0;
    game.kept.delete('ssf-market-mine');
    game.ahead = Math.round((next() - 0.5) * APART);
    game.startAnew(games[0]!);
    for (const key of [...game.entries.keys()]) game.entries.delete(key);
  }
  for (const game of games) for (const waits of game.mail.values()) waits.length = 0;
  // Cleo's may be wrong. She lists nothing then: nobody would see it.
  const wrong = pick(3) === 0 ? games[2]! : null;
  if (wrong) wrong.ahead = one([-30, -6, -4, -3, -2, 2, 3, 5, 30]) * DAY;

  /** All that was ever signed, and what was ended. */
  const signed = new Map<string, Signed>();
  const over = new Set<string>();
  const see = (game: Game): void => {
    for (const entry of game.run(() => game.market.myEntries())) signed.set(`${entry.id} ${entry.rev} ${entry.state} ${entry.sig}`, entry);
  };
  const terms = (): Terms => ({ ...TERMS, units: 2 * (1 + pick(500)) });

  for (let step = 0; step < STEPS; step++) {
    const game = one(games);
    const { market } = game;
    const act = pick(14);
    const mine = game.run(() => market.myEntries()).filter(isOpen);
    const who = `${games.indexOf(game)}`;
    if (act < 2 && game !== wrong) {
      const result = game.run(() => market.listOnBoard(terms(), 1 + pick(7)));
      if (result.ok) log.push(`${who} lists ${result.id}`);
      note('listed');
    } else if (act === 2 && mine.length && game !== wrong) {
      const { id, rev } = one(mine);
      if (game.run(() => market.relist({ id, rev }, terms(), 1 + pick(7))).ok) log.push(`${who} changes ${id}`);
      note('changed');
    } else if (act === 3 && mine.length && game !== wrong) {
      const { id } = one(mine);
      expect(game.run(() => market.endListing(id, one(['sold', 'back'])))).toMatchObject({ ok: true });
      over.add(id);
      log.push(`${who} ends ${id}`);
      note('ended');
    } else if (act === 4) {
      if (game.run(() => market.boardState()) === 'live') {
        one([() => game.run(() => market.closeBoard()), () => game.reload(), () => game.drop!()])();
        log.push(`${who} is off the board`);
      }
    } else if (act === 5 || act === 6) {
      await game.run(() => market.openBoard());
      log.push(`${who} opens the board`);
    } else if (act === 7) {
      const ms = pick(2) ? pick(HOUR) : pick(DAY);
      await skip(ms);
      log.push(`${(ms / HOUR).toFixed(1)} h go by`);
    } else if (act === 8) {
      const keys = [...game.entries.keys()];
      const old = [...signed.values()];
      const [key, entry] = [keys.length ? one(keys) : 'none', old.length ? one(old) : null];
      const what = pick(4);
      if (what === 0) game.entries.delete(key);
      else if (what === 1) game.entries.set(key, { junk: step });
      else if (entry) {
        const forged = what === 2 ? entry : { ...entry, rev: entry.rev + 1, units: 2000 };
        game.entries.set(`${forged.seller}:${forged.id}:${isOpen(forged) ? forged.rev : 'over'}`, forged);
      }
      log.push(`somebody at ${who} ${['deletes', 'writes over', 'puts back an old', 'forges'][what]} ${what < 2 ? key : entry?.id}`);
      note(['deleted', 'written over', 'put back', 'forged'][what]!);
    } else if (act === 9 && pick(3) === 0) {
      game.startAnew(one(games.filter((other) => other !== game)));
      log.push(`${who} lost what its node had`);
      note('lost');
    } else {
      // Some of what the others wrote comes in, in any order.
      const from = one(games.filter((other) => other !== game));
      const waits = from.mail.get(game)!;
      for (let n = pick(4); n > 0 && waits.length; n--) {
        const which = pick(waits.length);
        if (which > 0) note('overtaken');
        game.hear(from, which);
      }
    }
    for (const at of games) see(at);
    await pass(pick(3) ? 100 : 16_000);
    for (const at of games) see(at);
  }

  // They all have it open, and hear all there is. (What vanished more than once is put back later.)
  for (const game of games) await game.run(() => game.market.openBoard());
  // (A node that lost what it had never hears of that again by itself.)
  await allHear(games);
  for (const from of games) for (const to of games) if (from !== to) to.meet(from);
  await allHear(games);
  await skip(11 * 60_000);
  await allHear(games);

  const now = games[0]!.run(() => Date.now()) - games[0]!.ahead;
  const right = games.filter((game) => game !== wrong);
  const last = new Map<string, Signed[]>();
  for (const entry of signed.values()) {
    const had = last.get(entry.id);
    if (!had || entry.rev > had[0]!.rev) last.set(entry.id, [entry]);
    else if (entry.rev === had[0]!.rev) had.push(entry);
  }
  const story = `story ${seed}\n${log.join('\n')}`;
  /** Of what doesn't end just now, by one clock or the other. */
  const surely = ({ until }: { until: number }): boolean => Math.abs(until - now) > APART;
  const boards = right.map((game) => game.run(() => game.market.boardView()!.listings).filter(surely));
  for (const board of boards) expect(board, story).toEqual(boards[0]);
  const shown = new Map(boards[0]!.map((listing) => [listing.id, listing]));
  for (const [id, entries] of last) {
    const [entry] = entries as [Signed, ...Signed[]];
    // (Two computers may have signed the same revision: then it is one of the two.)
    if (over.has(id) || entries.every(({ until }) => until < now - APART)) expect(shown.has(id), `${id} is over: ${story}`).toBe(false);
    else if (entries.every((one) => surely(one) && one.until > now)) {
      expect(shown.get(id)?.rev, `${id}: ${story}`).toBe(entry.rev);
      expect(entries.map(({ units }) => units), `${id}: ${story}`).toContain(shown.get(id)?.units);
      note('shown');
    }
  }
  expect([...shown.keys()].filter((id) => !last.has(id)), story).toEqual([]);
  // One entry for each listing at most, and each of them signed.
  const left = [...games[0]!.entries.entries()];
  for (const game of games) expect(game.entries.toJSON(), story).toEqual(games[0]!.entries.toJSON());
  expect(left.length, story).toBeLessThanOrEqual(last.size);
  for (const [key, raw] of left) expect(asEntry(key, raw), story).not.toBeNull();
  if (wrong) note('wrong clock');
  return log;
}

describe('the board of several games', () => {
  const parts = 6;
  for (let part = 0; part < parts; part++) {
    it(`is the same for all of them in the end, whatever came first (${part + 1} of ${parts})`, { timeout: 60_000 }, async () => {
      for (let run = part; run < RUNS; run += parts) await story(FIRST + run);
    });
  }

  it('went through all that there is to go through', () => {
    for (const what of ['listed', 'changed', 'ended', 'deleted', 'written over', 'put back', 'forged', 'lost', 'overtaken', 'shown', 'wrong clock']) {
      expect(did[what] ?? 0, `${what}: ${JSON.stringify(did)}`).toBeGreaterThan(0);
    }
  });
});
