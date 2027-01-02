/**
 * 🧬 What a clone takes, who gets one for nothing, and from what day on.
 *
 * Dorkmo (2026-12-26): "Maybe we should make the clone vat require a certain
 * amount of resources to operate per clone output? … we will need to be careful
 * how to implement in the welcome center so it doesn't break new player once
 * implemented", "Mostly carbon and water? Maybe some hydrogen?" and "cloning
 * should remain rare and cost prohibitive unless a player turly needs to use it
 * or has the resources. if a station doesnt have a vat people will have to travel
 * there manually."
 *
 * A clone is water, the carbon in CO₂, and hydrogen that makes a body of it. The
 * station it is made on gives them, out of what its modules share: its ice
 * (water.ts, where plants come before vats, and vats before pools), its CO₂
 * (co2.ts) and its hydrogen (hydrogen.ts).
 *
 * Only a beam takes them. Nobody is ever kept out of the game: it starts for
 * nothing wherever it does, and so does the button in the home itself, which gets
 * a stuck player out. Every vat of the official station is free, and uses nothing
 * up. A vat that stands somewhere on the first day is full once.
 *
 * Until CLONE_DAY none of this holds, and nothing of it is written. All that is shown
 * is when it begins, on the panel of a clone vat (cloneVatPanel.ts).
 *
 * Pure, and it imports nothing: water.ts loads it. Pinned by cloneCost.test.ts,
 * which goes through all that a new player does.
 */

/** The first day on which a clone takes anything, in days since 1970 (UTC), as the
 *  one of the first ice was given (oreRocks.ts ICE_DAY): January 11, 2027. It has to
 *  lie well after the release that brings it, so that hardly anybody still plays an
 *  older game by then. Null: no day is set. To switch it all off again, set it back to
 *  that. */
export const CLONE_DAY: number | null = 20_829;

const DAY_MS = 86_400_000;
const TRIAL = 'ssf-clone-rules';

function isOnTrial(): boolean {
  try {
    return localStorage.getItem(TRIAL) === 'on';
  } catch {
    return false;
  }
}

let trial = isOnTrial();

/** Play by the rules on this computer before their day, or no longer. */
export function tryCloneRules(on: boolean): void {
  trial = on;
  try {
    if (on) localStorage.setItem(TRIAL, 'on');
    else localStorage.removeItem(TRIAL);
  } catch {
    /* until the page is closed */
  }
}

const isCloneDay = (now: number): boolean => CLONE_DAY !== null && now >= CLONE_DAY * DAY_MS;

/** Does a clone take anything by now? */
export const clonesCost = (now = Date.now()): boolean => trial || isCloneDay(now);

/** Is that on trial on this computer, or not yet? Null: its day has come, and there is nothing to try. */
export const cloneTrial = (now = Date.now()): boolean | null => (isCloneDay(now) ? null : trial);

/** What one takes: ice, whole units of CO₂, and the watt-hours that a fuel cell would
 *  make of its hydrogen. The ice is what a clone vat holds. */
export const CLONE_TAKES = { ice: 5, co2: 8, hydrogen: 5000 } as const;

/** 🧬 What one takes that a quad vat makes (quadVatBuild.ts). Dorkmo (2027-01-01): "a highly advanced vat
 *  that is much more efficient per clone, but costs substantialy more to construct". It makes all clones of
 *  the module that it stands in, also out of a clone vat beside it. */
export const QUAD_TAKES = { ice: 1, co2: 1, hydrogen: 2000 } as const;

export type CloneTakes = Record<keyof typeof CLONE_TAKES, number>;
export const takesOf = ({ quad }: { quad?: true }): CloneTakes => (quad ? QUAD_TAKES : CLONE_TAKES);

/** Whoever comes back to a module within this has nothing taken again: the line may
 *  have dropped. */
export const RETURN_MS = 10 * 60_000;

/** What a station has for clones, seen from the module where one is to come out. */
export interface CloneStores {
  /** The vats in all its modules… */
  vats: number;
  /** …and those in this one that still stand full from before the first day. */
  full: number;
  /** 🧬 It is a quad vat that makes them. */
  quad?: true;
  /** The ice it has past what its plants hold, its whole units of CO₂, and its
   *  hydrogen in watt-hours. */
  ice: number;
  co2: number;
  hydrogen: number;
}

/** How many clones it can make. */
export function clonesIn({ vats, full, ice, co2, hydrogen, quad }: CloneStores): number {
  if (vats === 0) return 0;
  const each = takesOf({ quad });
  // (What is in a gas tank is worked out from the clock, and never quite even.)
  const fills = (has: number, takes: number): number => Math.max(0, Math.floor(has / takes + 1e-6));
  return full + Math.min(fills(ice, each.ice), fills(co2, each.co2), fills(hydrogen, each.hydrogen));
}

/** What the next one lacks of each; all 0 where one is ready. */
export function clonesLack(stores: CloneStores): Pick<CloneStores, 'ice' | 'co2' | 'hydrogen'> {
  const lacks = (what: keyof CloneTakes): number => (clonesIn(stores) > 0 ? 0 : Math.max(0, takesOf(stores)[what] - stores[what]));
  return { ice: lacks('ice'), co2: lacks('co2'), hydrogen: lacks('hydrogen') };
}

export interface CloneTrip {
  /** `start`: the game starts there, by whatever way. `wake`: the player is there, and
   *  goes back into the vat. `beam`: they come from another room. */
  how: 'start' | 'wake' | 'beam';
  /** The module is one of the official station (defaultStation.ts). */
  official: boolean;
  /** When the station last gave them a clone there. */
  paidAt?: number;
  /** What its station has; null: the room has not answered yet. */
  stores: CloneStores | null;
}

/** What becomes of a trip that ends in a clone:
 *  - `free`: nobody gives anything;
 *  - `paid`: the station gives what it takes;
 *  - `unheard`: that can't be told before the room has answered;
 *  - `no vat`: nobody beams there: it is a journey by ship, ferry or door;
 *  - `short`: the station lacks something, and they stay where they are. */
export type CloneTerms = 'free' | 'paid' | 'unheard' | 'no vat' | 'short';

export function cloneTerms({ how, official, paidAt, stores }: CloneTrip, now = Date.now()): CloneTerms {
  if (!clonesCost(now) || how !== 'beam' || official) return 'free';
  if (paidAt !== undefined && now >= paidAt && now - paidAt < RETURN_MS) return 'free';
  if (!stores) return 'unheard';
  if (stores.vats === 0) return 'no vat';
  return clonesIn(stores) > 0 ? 'paid' : 'short';
}

// ── Words ────────────────────────────────────────────────────────────────────

/** When that day begins by the player's own clock: "January 11, 01:00", and without the
 *  time where that is at midnight. */
export function cloneDayWords(day: number): string {
  const at = new Date(day * DAY_MS);
  const time = [at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  return at.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + (time === '00:00' ? '' : `, ${time}`);
}

/** "2.5 kWh of hydrogen". (Rounded up: what is lacking is not to look like less.) */
const kwh = (wattHours: number): string => `${Math.ceil(wattHours / 100 - 1e-6) / 10} kWh of hydrogen`;

/** "3 ice, 8 CO₂ and 2.5 kWh of hydrogen", leaving out what is none. */
export function amounts({ ice, co2, hydrogen }: Pick<CloneStores, 'ice' | 'co2' | 'hydrogen'>): string {
  const parts = [...(ice > 0 ? [`${ice} ice`] : []), ...(co2 > 0 ? [`${co2} CO₂`] : []), ...(hydrogen > 0 ? [kwh(hydrogen)] : [])];
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** "Ready for 2 clones", or "Needs 8 CO₂". */
export function readyWords(stores: CloneStores): string {
  if (stores.vats === 0) return 'No clone vat';
  const ready = clonesIn(stores);
  return ready > 0 ? `Ready for ${ready} clone${ready === 1 ? '' : 's'}` : `Needs ${amounts(clonesLack(stores))}`;
}
