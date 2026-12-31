/** 🚕 A rider and a driver whose games do whatever players do, in a random order: she goes aboard and ashore, he flies here and
 *  there, with her or without, either of them calls it off, says that they are there, closes their game and starts it again,
 *  fills up their pack or empties it, and the ship hears of it late, or not at all for a while. Once they have both heard of
 *  everything, no fare is lost, none came from nowhere, none is stuck in the box, and he has one only if he flew her to where
 *  she wanted to go, or if she said so. */

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { beginGames, chanceIs, endGames } from './marketTestKit';
import { Rider, appCodeOf, hear } from './rideTestKit';

const RUNS = Number(process.env.FARES_RUNS ?? 16);
const FIRST = Number(process.env.FARES_SEED ?? 1);
const STEPS = 25;
const SHIP = 'Ben-ship';
beforeAll(async () => { await appCodeOf(); }, 60_000);
afterEach(() => endGames());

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
const did: Record<string, number> = {};
const note = (what: string): void => { did[what] = (did[what] ?? 0) + 1; };

async function story(seed: number): Promise<void> {
  beginGames();
  let n = seed;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  const next = draws(seed);
  const one = <T,>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  const ann = await Rider.make('Ann');
  const ben = await Rider.make('Ben', [ann]);
  const both = [ann, ben];
  // Each has a copy of the ship's record. The one that answers whoever calls is the ship's own.
  const [ship, hers, his] = [new Y.Doc(), new Y.Doc(), new Y.Doc()];
  const meet = (doc: Y.Doc): void => {
    Y.applyUpdate(ship, Y.encodeStateAsUpdate(doc));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(ship));
  };
  const awake = new Set(both);
  let isLinked = true;
  let docked: string | null = 'Hub';
  const place = (): void => {
    for (const player of both) if (player.roomId === SHIP) [player.at, player.isUnderWay] = [docked, docked === null];
    if (docked && ann.at === docked && ann.roomId !== SHIP) ann.docks.set(SHIP, [{ gate: 1 }]);
    else ann.docks.clear();
  };
  const live = async (seconds: number): Promise<void> => {
    for (let i = 0; i < seconds; i++) {
      await hear([...awake].map(({ player }) => player));
      if (isLinked) for (const doc of [hers, his, hers]) meet(doc);
      for (const player of awake) player.news();
      if (ann.roomId === SHIP && docked === null && awake.has(ann) && boxIn(hers) > 0) flew = true;
      if (ann.roomId === SHIP && docked === 'Mill' && flew) mayBeHis = true;
    }
  };
  const boxIn = (doc: Y.Doc): number => ann.as(({ crates }) => crates.cratesIn(doc).reduce((sum, { ore }) => sum + ore.iron, 0));
  const owedIn = (doc: Y.Doc): number => ann.as(({ crates }) => crates.cratesIn(doc).reduce((sum, { owes }) => sum + owes.iron, 0));
  const iron = (player: Rider): number => player.as(({ pack }) => pack.readPack().iron);
  /** They were in flight together with the fare aboard; and with that he may have it. */
  let [flew, mayBeHis] = [false, false];
  let total = 0;
  const gets = (player: Rider, units: number): void => { if (player.as(({ pack }) => pack.stowAll({ iron: units }))) total += units; };
  const spends = (player: Rider, units: number): void => {
    if (iron(player) < units) return;
    if (player.as(({ pack }) => pack.spendOre({ ...pack.readPack(), iron: units }, {} as never, 'somewhere'))) total -= units;
  };

  [ben.ship, ben.at] = [true, 'Hub'];
  ben.enters(SHIP, his);
  ann.enters('Hub-hall', new Y.Doc());
  ann.modules.set(SHIP, ship);
  for (const player of both) await player.as(() => player.player.game.market.openBoard());
  gets(ann, one([10, 25, 50]));
  gets(ben, one([0, 0, 45]));
  place();
  const press = async (player: Rider, what: string): Promise<boolean> => {
    if (!awake.has(player) || !player.buttons().some((button) => button.startsWith(what))) return false;
    await player.press(what);
    return true;
  };
  await press(ben, 'duty');
  await press(ann, 'to:Mill');
  await press(ann, 'ask');
  await live(2);
  await press(ben, 'offer:');
  await live(2);
  await press(ann, 'pick:');
  await press(ann, 'yes:');
  await live(4);
  expect(ann.page(), `seed ${seed}`).toContain('They ask for 10 iron ore.');

  const sure = async (player: Rider, what: string): Promise<void> => {
    if (await press(player, what) && await press(player, `yes:${what}`)) {
      note(what);
      if (what === 'over ride') mayBeHis = true;
    }
  };
  const acts: Record<string, () => Promise<void> | void> = {
    aboard: () => {
      if (docked && ann.at === docked && ann.roomId !== SHIP) ann.enters(SHIP, hers);
    },
    ashore: () => {
      if (docked && ann.roomId === SHIP) ann.enters(`${docked}-hall`, new Y.Doc());
    },
    leaves: () => { docked = null; },
    docks: () => { docked ??= one(['Hub', 'Mill', 'Mill', 'Docks']); },
    offRide: () => (next() < 0.15 ? sure(ann, 'off ride') : undefined),
    offLift: () => (next() < 0.15 ? sure(ben, 'off lift') : undefined),
    overRide: () => (next() < 0.1 ? sure(ann, 'over ride') : undefined),
    overLift: () => (next() < 0.1 ? sure(ben, 'over lift') : undefined),
    link: () => { isLinked = next() < 0.6; },
    answers: () => { ann.isDeaf = next() < 0.3; },
    reach: () => { if (next() < 0.3) ann.modules.delete(SHIP); else ann.modules.set(SHIP, ship); },
    closes: () => { if (next() < 0.4) awake.delete(one(both)); },
    starts: () => {
      const player = one(both);
      if (!awake.has(player)) player.starts();
      awake.add(player);
    },
    gets: () => gets(one(both), one([5, 10, 40])),
    spends: () => spends(one(both), one([3, 10])),
  };
  // Mostly they set off together, and most of what they do is to go somewhere.
  for (const what of one([['aboard', 'leaves'], ['aboard', 'leaves'], ['aboard'], []])) {
    await acts[what]!();
    place();
    await live(3);
  }
  const moves = ['aboard', 'aboard', 'aboard', 'leaves', 'docks', 'leaves', 'docks', 'ashore'];
  for (let i = 0; i < STEPS; i++) {
    await acts[one([...Object.keys(acts), ...moves])]!();
    place();
    await live(one([0, 1, 2, 5]));
  }

  // Both are there again, everything is heard, and the packs have room.
  for (const player of both) if (!awake.has(player)) { player.starts(); awake.add(player); }
  [isLinked, ann.isDeaf] = [true, false];
  ann.modules.set(SHIP, ship);
  docked ??= one(['Docks', 'Hub', 'Mill']);
  place();
  await live(5);
  for (const [player, what] of [[ann, 'off ride'], [ben, 'off lift']] as const) await sure(player, what);
  for (const player of both) while (iron(player) > 20) spends(player, 10);
  await live(8);
  for (const player of both) while (iron(player) > 20) spends(player, 10);
  // (As long as it may take until a ship is tried again that did not answer.)
  ann.player.game.ahead += 40 * 60_000;
  await live(5);
  for (const doc of [hers, his]) meet(doc);
  const says = `seed ${seed}: ann ${iron(ann)}, ben ${iron(ben)}, box ${boxIn(ship)}, owes ${owedIn(ship)}, of ${total}`;
  expect(iron(ann) + iron(ben) + boxIn(ship) - owedIn(ship), says).toBe(total);
  expect(boxIn(ship), says).toBe(0);
  const paid = ben.as(({ crates }) => crates.cratesIn(ship).some(({ label }) => label.fare?.there));
  const wasIn = ann.as(({ crates }) => crates.cratesIn(ship).length > 0);
  note(paid ? 'paid' : !wasIn ? 'never in' : flew ? 'back after a flight' : 'back');
  if (owedIn(ship) > 0) note('twice');
  if (!mayBeHis) expect(paid, says).toBe(false);
  expect(ann.as(() => JSON.parse(localStorage.getItem('ssf-fares') ?? '[]')), says).toEqual([]);
  for (const player of both) player.as(() => player.player.game.market.closeBoard());
}

describe('🚕 fares between two games that do whatever players do', () => {
  it('are neither lost nor stuck, and nobody\'s who has no right to it', async () => {
    for (let seed = FIRST; seed < FIRST + RUNS; seed++) await story(seed);
    if (process.env.FARES_RUNS) console.log(`did ${JSON.stringify(did)}`);
    for (const what of ['paid', 'back', 'back after a flight', 'off ride', 'off lift']) if (!process.env.FARES_RUNS) expect(did[what] ?? 0, what).toBeGreaterThan(0);
  }, 60_000 + RUNS * 3_000);
});
