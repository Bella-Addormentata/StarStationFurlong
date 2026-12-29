/**
 * 🔎 What the player has the MARKET app show (crtMarketApp.ts): from where, which side, 📋 and of what is to be
 * brought, from where and to where; and the stations that they picked as MY PLACES. Kept on their computer.
 */

import { REACHES, SIDES, type Filter } from './marketList';

const FILTER_KEY = 'ssf-market-filter';
/** So many stations fit into MY PLACES. */
const MOST_PLACES = 50;

let filter: Filter | null = null;

export function readFilter(): Filter {
  if (filter) return filter;
  let kept: Partial<Filter> = {};
  try {
    kept = (JSON.parse(globalThis.localStorage.getItem(FILTER_KEY) ?? '{}') ?? {}) as Partial<Filter>;
  } catch {
    /* as at first */
  }
  const [reach, from, to] = [kept.reach, kept.from, kept.to].map((was) => REACHES.find((one) => one === was) ?? 'everywhere');
  filter = {
    reach, from, to, sides: SIDES.find((one) => one === kept.sides) ?? 'both',
    places: Array.isArray(kept.places) ? kept.places.filter((id) => typeof id === 'string').slice(-MOST_PLACES) : [],
  };
  return filter;
}

export function setFilter(changed: Partial<Filter>): void {
  filter = { ...readFilter(), ...changed };
  try {
    globalThis.localStorage.setItem(FILTER_KEY, JSON.stringify(filter));
  } catch {
    /* this session only */
  }
}

/** Put a station into MY PLACES, or take it out of there. */
export function togglePlace(id: string): void {
  const { places } = readFilter();
  setFilter({ places: places.includes(id) ? places.filter((one) => one !== id) : [...places, id].slice(-MOST_PLACES) });
}

export function forgetFilterForTest(): void {
  filter = null;
}
