/**
 * 🛢️ What is in the tanks of a module, for a player in the module next door who holds a hose to
 * them (hoseHere.ts).
 *
 * A game that is there works it out of a good many things: what the engine burnt, who breathes,
 * what the station's other modules say of their water. One next door has a copy of the room's
 * records, and little of all that. So the games in a module that has a door to another write down
 * what they see, in the `taps` map (tapsDoc.ts), and so do those in one of a station's with a gate:
 * ⛽ a ship that docks there and fills up by itself goes by it (autoRefuel.ts), and there may be
 * nobody in there by then.
 *
 *   `tanks` → { <fluid>: [has, holds, room, knew] }: what is in the tanks for it, what they hold,
 *             how much more goes in, and how much was ever poured in there by then, less what was
 *             taken out, in cans and over hoses; all of it in whole units. Nothing of what it has no
 *             tanks for.
 *             🚏 null while a ferry's timetable flies on them: nothing goes in or out (ferryDoc.ts
 *             routeRulesTanksIn), and what is left when it no longer does is not known before
 *             somebody is there again.
 *             💧 And as `waterOut` how much of the water may go out again (water.ts), for a hose that somebody on its other side
 *             lets it out through (hoseFlow.ts): a game from before that has no use for it, and leaves it as it is.
 *
 * What was poured in since then is in the packs' counts, in the same records. So a player next door
 * sees it at once, whoever did it, and whether anybody is there or not. Two games that write at the
 * same moment say the same.
 *
 * 💧🌫️ Water and CO₂ are for all the modules together that are joined for good. Whoever uses some in
 * another one of them doesn't say it here: that is as it was when somebody was last in this one.
 *
 * Pinned by tanksTold.test.ts.
 */

import type * as Y from 'yjs';
import { airHere } from './airState';
import { moreCount, noCount, type CrateCount } from './crates';
import { routeRulesTanksIn, tankCapacityIn } from './ferryDoc';
import { FLUIDS, fluidOf, type Fluid } from './gasCan';
import { allTanks } from './gasCanHere';
import { FREE_FUEL } from './iceFuel';
import { iceFuelMadeIn } from './iceFuelDoc';
import { noOre } from './ore';
import { PROPELLANTS, ofEach, type OfEach } from './propellants';
import { routeRulesFlightNow } from './shipRoute';
import { allTapsIn, noteTanksWord, noteTapsIn, tanksWord, tanksWordIn, tapped, tapsIn } from './tapsDoc';
import { allCanned, allCannedIn, cannedIn, noteCannedIn, waterVisit } from './waterDoc';

/** What another module's tanks have of one of them. */
export interface TanksThere {
  kind: Fluid;
  has: number;
  holds: number;
  /** How much more goes in: 💧 what its pools and plants lack, too. */
  room: number;
  /** 🚏 Nobody has looked since a timetable flew on them: there is no telling, and nothing goes in. */
  unseen?: true;
}

type Word = [has: number, holds: number, room: number, knew: number];

/** More than there ever is. */
const MAX = 1e12;
/** (In whole units: half of one, sent there, would be no count at all in the packs of who sent it.) */
const isWord = (v: unknown): v is Word | null =>
  v === null || (Array.isArray(v) && v.length === 4 && v.every((n, i) => Number.isInteger(n) && Math.abs(n) <= MAX && (n >= 0 || i === 3)));

const isUnits = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX;

type Words = Partial<Record<Fluid, Word | null>> & { waterOut?: number };

function wordsOf(told: unknown): Words | null {
  if (typeof told !== 'object' || told === null) return null;
  const { waterOut } = told as { waterOut?: unknown };
  return {
    ...Object.fromEntries(FLUIDS.flatMap(({ kind }) => {
      const word = (told as Record<string, unknown>)[kind];
      return isWord(word) ? [[kind, word]] : [];
    })),
    ...(isUnits(waterOut) && { waterOut }),
  };
}

/** All that anybody ever poured into a module's tanks out of cans and hoses, less what they took out
 *  of them, by a copy of its records. */
export function pouredOver(doc: Y.Doc): (kind: Fluid) => number {
  const all = allTapsIn(doc);
  const water = allCannedIn(doc);
  return (kind) => (kind === 'water' ? water.out - water.in : fluidOf(all.out, kind) - fluidOf(all.in, kind));
}

/** What the tanks of a module have now, by a copy of its records; null where no game there has said
 *  anything of them yet. One that has none for something doesn't tell of that. */
export function tanksThere(doc: Y.Doc): TanksThere[] | null {
  const words = wordsOf(tanksWordIn(doc));
  if (!words) return null;
  const poured = pouredOver(doc);
  return FLUIDS.flatMap(({ kind }): TanksThere[] => {
    const word = words[kind];
    if (word === undefined) return [];
    if (word === null) return [{ kind, has: 0, holds: 0, room: 0, unseen: true }];
    const [has, holds, room, knew] = word;
    const since = poured(kind) - knew;
    // (💧 What its pools lack is filled up first, and then the tanks.)
    const lacks = Math.max(0, room - Math.max(0, holds - has));
    return [{ kind, has: Math.max(0, has + (since > 0 ? Math.max(0, since - lacks) : since)), holds, room: Math.max(0, room - since) }];
  });
}

/** ⛽ How much of the hydrogen there, and of the oxygen, may go out: what somebody who may edit that
 *  module could fill cans with (gasCanHere.ts), by a copy of its records. */
export function toSpare(doc: Y.Doc): OfEach {
  const tanks = routeRulesTanksIn(doc) ? [] : tanksThere(doc) ?? [];
  const [free, made, poured] = [Math.min(FREE_FUEL, tankCapacityIn(doc)), iceFuelMadeIn(doc), pouredOver(doc)];
  return ofEach((one) => {
    const there = tanks.find(({ kind }) => kind === one);
    return Math.max(0, Math.floor(Math.min((there?.has ?? 0) - free, made + poured(one))));
  });
}

/** 💧 The same for its water, 🌫️ and for its CO₂. */
export function waterToSpare(doc: Y.Doc): number {
  const words = wordsOf(tanksWordIn(doc));
  if (!words?.water || words.waterOut === undefined) return 0;
  const since = pouredOver(doc)('water') - words.water[3];
  return Math.max(0, Math.min(words.waterOut + since, tanksThere(doc)!.find(({ kind }) => kind === 'water')!.has));
}
export const co2ToSpare = (doc: Y.Doc): number => Math.floor(tanksThere(doc)?.find(({ kind }) => kind === 'carbondioxide')?.has ?? 0);

/** How much a module has down of what one pack's player ever took out of its tanks ('in', as into a
 *  can) and poured into them, 💧 water too, by a copy of its records… */
export const fluidsIn = (doc: Y.Doc, pack: string): CrateCount => {
  const water = cannedIn(doc, pack);
  return moreCount(tapsIn(doc, pack), { ...noCount(), in: { ...noOre(), water: water.in }, out: { ...noOre(), water: water.out } });
};

/** …and note there what the pack has down of that. */
export function noteFluidsIn(doc: Y.Doc, pack: string, all: CrateCount): void {
  doc.transact(() => {
    noteTapsIn(doc, pack, all);
    noteCannedIn(doc, pack, { in: fluidOf(all.in, 'water'), out: fluidOf(all.out, 'water') });
  });
}

/** What there is to say of this module's tanks now. */
function wordsHere(): Words {
  const flies = routeRulesFlightNow();
  const water = allCanned();
  const tanks = allTanks();
  const words: Words = Object.fromEntries(tanks.flatMap(({ kind, has, holds, room }): Array<[Fluid, Word | null]> => {
    if (has + holds + room === 0) return [];
    if (flies && PROPELLANTS.some((one) => one === kind)) return [[kind, null]];
    return [[kind, [has, holds, room, kind === 'water' ? water.out - water.in : tapped('out', kind) - tapped('in', kind)]]];
  }));
  return words.water ? { ...words, waterOut: Math.floor(tanks.find(({ kind }) => kind === 'water')!.out) } : words;
}

/** Of the games in a module one is to tell: each waits a moment after what is written there is no
 *  longer right, some of them longer, and by then another may have done it. */
const waits = (): number => 1000 + Math.random() * 4000;
/** One game doesn't write again sooner than this, ms. */
const APART_MS = 10_000;

let telling = { visit: 0, from: 0, due: null as number | null };

/** Write down what this module's tanks have, if it isn't: once a second (main.ts tendBuilds).
 *  `door`: is there one to another module, or a gate for ships? `leaves`: does the player go now?
 *  Then they don't wait: there may be nobody else to do it. `now` is of a clock that nobody sets. */
export function tellTanks(door: boolean, leaves = false, now = performance.now(), wait = waits): void {
  const visit = waterVisit();
  if (telling.visit !== visit) telling = { visit, from: 0, due: null };
  // (How much CO₂ and water there is shows only once the station's air is known.)
  if (!door || !airHere()) return;
  const [told, is] = [wordsOf(tanksWord()), wordsHere()];
  if (told && told.waterOut === is.waterOut && FLUIDS.every(({ kind }) => String(told[kind]) === String(is[kind]))) {
    telling.due = null;
    return;
  }
  telling.due ??= now + wait();
  if (!leaves && now < Math.max(telling.due, telling.from)) return;
  noteTanksWord(is);
  telling = { visit, from: now + APART_MS, due: null };
}
