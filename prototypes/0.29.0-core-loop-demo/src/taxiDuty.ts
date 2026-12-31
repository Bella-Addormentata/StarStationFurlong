/**
 * 🚖 A player who drives others in a ship of their own: they are on duty or not, and ask for the same fare from
 * everybody until they change it.
 *
 * Whoever is on duty hears of everybody who asks for a ride around the planet where their ship is (ridesHere.ts
 * requestsHere), and nobody else does. They are on duty for as long as the game runs, or until they say so. Their game
 * has the board open for that, and what they offered is taken back as they go.
 *
 * Pinned by ridesApp.test.ts.
 */

import { listingKey } from './market';
import { boardState, onBoardChange, wantBoard } from './marketBoard';
import { asFare, type Fare, type Ride } from './marketRides';
import { storageOf } from './playersHere';
import { comingFor, myOffers, requestsHere, takeBackLift } from './ridesHere';

const FARE_KEY = 'ssf-taxi-fare';
const FIRST_FARE: Fare = { kind: 'iron', units: 10 };
const storage = storageOf();

/** Around which planet they are on duty, or '', since when, and since when the board has been open for that. */
let around = '';
let since = 0;
let openSince = 0;
export const dutyAround = (): string => around;

export function goOnDuty(region: string): void {
  [around, since, openSince] = [region, Date.now(), Date.now()];
  wantBoard();
}

export function goOffDuty(): void {
  around = '';
  myOffers().forEach(takeBackLift);
}

/** What they ask for a ride, null for nothing; undefined until it is read. */
let fare: Fare | null | undefined;

export function fareNow(): Fare | null {
  if (fare === undefined) fare = keptFare();
  return fare;
}
function keptFare(): Fare | null {
  try {
    const kept = storage.getItem(FARE_KEY);
    const read = kept === null ? undefined : asFare(JSON.parse(kept) ?? undefined);
    return read === undefined ? FIRST_FARE : read;
  } catch {
    return FIRST_FARE;
  }
}

export function setFare(next: Fare | null): void {
  fare = next;
  try {
    storage.setItem(FARE_KEY, JSON.stringify(next));
  } catch { /* (It is the first one again next time.) */ }
}

// ── Who asks for a ride ──────────────────────────────────────────────────────

/** What was there before they went on duty they have before their eyes. It is on the board within this time of its being
 *  open; whatever comes later is new, also from a player whose clock is slow. */
const OPENING_MS = 15_000;
/** Nobody is told twice of the same player in this time, however often they ask. */
const QUIET_MS = 5 * 60_000;
/** The requests that they have seen, and when they were last told of each player. */
const told = new Set<string>();
/** (One that is open again, as whoever was picked for it doesn't come, is another one.) */
const keyOf = ({ who, entry }: Ride): string => `${listingKey({ seller: who, id: entry.id })}:${entry.rev}`;
const heardOf = new Map<string, number>();

let hasChanged = true;
onBoardChange(() => { hasChanged = true; });
let lookedAt = -Infinity;
const AGAIN_MS = 15_000;

/** Once a second (ridesApp.ts): who asks for a ride since the last look. `region`: the planet that the ship of theirs
 *  is around which they are aboard now, or null if they are in none. */
export function tendDuty(region: string | null, now = Date.now()): Ride[] {
  if (!around) return [];
  wantBoard(now);
  if (region !== null) around = region;
  if (boardState() !== 'live') openSince = now;
  if (!hasChanged && Math.abs(now - lookedAt) < AGAIN_MS) return [];
  // (Who comes for somebody hears of the others after that.)
  if (comingFor(now)) return [];
  [hasChanged, lookedAt] = [false, now];
  const heard = requestsHere(around, now).filter((ride) => !told.has(keyOf(ride)));
  heard.forEach((ride) => told.add(keyOf(ride)));
  const isOpening = now < openSince + OPENING_MS;
  const news = heard.filter(({ who, entry }) => (!isOpening || entry.from >= since) && Math.abs(now - (heardOf.get(who) ?? -Infinity)) >= QUIET_MS);
  news.forEach(({ who }) => heardOf.set(who, now));
  return news;
}

export function forgetDutyForTest(): void {
  [around, since, openSince, hasChanged, lookedAt, fare] = ['', 0, 0, true, -Infinity, undefined];
  told.clear();
  heardOf.clear();
}
