/**
 * 🌫️ Keeps the words on the station's CO₂ right (gasTeller.ts), and takes some out of
 * its tanks for what needs it. 🛢️ What goes out of the tanks of this module into gas cans, and
 * comes in out of them, is in the word on those as well (gasWords.ts GasWord.cans).
 *
 * Pinned by co2Here.test.ts.
 */

import { airHere, airNow } from './airState';
import { CO2_UNIT, co2Out, co2Words, inCo2Tank, wholeCo2 } from './co2';
import { gasTeller } from './gasTeller';
import { laterWord, withCans, type GasTank, type GasWord } from './gasWords';
import { buildRoomId } from './moduleBuildDoc';
import type { AirHere } from './stationAir';
import { notePowerInAtlas, readAtlas } from './stationAtlas';
import { lastTold, noteTold, tapped } from './tapsDoc';

let tell = gasTeller(co2Words);

const byRoom = (words: Record<string, GasWord>): Record<string, { co2: GasWord }> =>
  Object.fromEntries(Object.entries(words).map(([roomId, co2]) => [roomId, { co2 }]));

/** What to put in the atlas now, by room, as notePowerInAtlas takes it; null:
 *  nothing. */
export function co2ToTell(air: AirHere | null, now?: number, clock?: number): Record<string, { co2: GasWord }> | null {
  const words = tell(air ? [...(air.co2 ? [air.co2] : []), ...(air.co2Apart ?? [])] : [], now, clock);
  return words && byRoom(words);
}

/** How many whole units are in the tanks of the station the player is on; null where it
 *  has none for it, and undefined while its air is not known. */
export function co2Here(): number | null | undefined {
  const air = airHere();
  if (!air) return undefined;
  return air.co2?.hold ? wholeCo2(air.co2.held) : null;
}

/** The last word on a tank, also one that came in since the air was last worked out. 🛢️ (On this
 *  module's own the atlas may have an older one again, of a game that had not heard of the last.) */
const asOfNow = (tank: GasTank, atlas = readAtlas()): GasTank => {
  const word = laterWord(tank.word, atlas[tank.roomId]?.co2);
  return { ...tank, word: tank.roomId === buildRoomId() ? laterWord(word, lastTold()) : word };
};

/** 🛢️ This module's own tanks for it: how many whole units are in them, and how many more there is
 *  room for; null where it has none, and undefined while its air is not known. */
export function ownCo2(now = Date.now()): { has: number; room: number } | null | undefined {
  const air = airHere();
  if (!air) return undefined;
  const tank = ownTank(air);
  if (!tank?.hold) return null;
  const held = inCo2Tank(asOfNow(tank), now);
  return { has: wholeCo2(held), room: wholeCo2(tank.hold - held) };
}

/** 🛢️ So much of what a tank owes it pays back at a time. (Not a whole unit: that much may never be
 *  in it, where the station takes one out as soon as all of its tanks together have one.) */
const PAYS_BACK = CO2_UNIT / 10;

const ownTank = (air: AirHere | null): GasTank | undefined => air?.co2?.tanks.find(({ roomId }) => roomId === buildRoomId());

/** 🛢️ See that the word on this module's tanks has all in it that ever came in out of gas cans and
 *  went out in them: once a second (main.ts tendBuilds), and right after a player filled one there
 *  or emptied it. */
export function settleCo2(now = Date.now()): void {
  const own = ownTank(airHere());
  if (!own) return;
  const [tank, told] = [asOfNow(own), lastTold()];
  // (One that doesn't say is of a game from before gas cans, which worked it out from the word
  // before: it has as much of that in it as the last one that said.)
  const had = tank.word?.cans ?? told?.cans ?? 0;
  const word = withCans(tank, had, (tapped('out', 'carbondioxide') - tapped('in', 'carbondioxide')) * CO2_UNIT, now, 'in', PAYS_BACK);
  if (word) noteTold(word);
  const there = readAtlas()[tank.roomId];
  const last = word ?? (there && told && told.at > (there.co2?.at ?? 0) ? told : undefined);
  if (last) putThere({ [tank.roomId]: last });
}

/** Put new words there after something came out, or went in. */
function putThere(words: Record<string, GasWord>): void {
  notePowerInAtlas(byRoom(words));
  // One that was full has room again and gets its share of what comes in, now and not
  // when a word on that is next due.
  tell = gasTeller(co2Words);
  airNow();
}

/** Take so many units out of them: all of that, or none (false). `apart`: out of those of the
 *  station that no hose goes to, if need be. */
export function takeCo2(units: number, now = Date.now(), apart = false): boolean {
  // Somebody else may have been first since that was last worked out, or have taken a
  // tank off. (And working it out can put a new word on a tank.)
  const air = airNow();
  const atlas = readAtlas();
  const words = [air?.co2, ...(apart ? air?.co2Apart ?? [] : [])]
    .reduce<ReturnType<typeof co2Out>>((found, store) => found ?? co2Out(store?.tanks.map((tank) => asOfNow(tank, atlas)) ?? [], units, now), null);
  if (!words) return false;
  putThere(words);
  return true;
}
