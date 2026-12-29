// crtMarketHomes.ts: which modules are shown and in which order, and what is said of one. (The pages themselves are tried
// in a browser.)

import { describe, expect, it, vi } from 'vitest';

vi.mock('./keypair', () => ({ getIdentityPub: () => 'me', hasStoredIdentity: () => true }));

import type { Company, Sale } from './companyBook';
import { homeHow, homesInOrder, leastNow, standsAt, whereWords, type HomeRow } from './crtMarketHomes';
import type { Way } from './marketList';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const row = (way: Way, { until = NOW + 50 * HOUR, module = 'Den', bids = null as null | [who: string, units: number][] } = {}): HomeRow => ({
  home: {
    co: 'co', ask: 'ask', module, company: 'Acme', good: 'iron', least: 20, until, who: 'ann', name: 'Ann',
    at: { region: 'planet-sovereign', place: { room: 'den', roomName: 'Den', station: 'moon', stationName: 'Half Crown' } },
    known: bids && { company: {} as Company, sale: { bids: bids.map(([by, units]) => ({ id: by, by, units, at: NOW })) } as unknown as Sale },
  },
  at: { way, room: 'Den', station: 'Half Crown', planet: 'Sovereign', placeId: way },
});

it('has the nearest first, and of those that are as near the one whose bids are over first', () => {
  const [far, near, soon, other] = [row('fly'), row('station'), row('station', { until: NOW + HOUR }), row('station', { module: 'Attic' })];
  expect(homesInOrder([far, near, soon, other], { reach: 'everywhere', places: [] })).toEqual([soon, other, near, far]);
  expect(homesInOrder([far, near], { reach: 'station', places: [] })).toEqual([near]);
  expect(homesInOrder([far, near], { reach: 'mine', places: ['fly'] })).toEqual([far]);
});

describe('what is said of one', () => {
  it('is what one has to bid, or what was bid, if the game knows that', () => {
    const all = [row('fly'), row('fly', { bids: [] }), row('fly', { bids: [['ben', 31], ['me', 25]] }), row('fly', { bids: [['me', 40]] })].map(({ home }) => home);
    expect(all.map(standsAt)).toEqual(['FROM 20 FE-ORE', 'FROM 20 FE-ORE', 'BID 31 FE-ORE', 'YOU BID 40 FE-ORE']);
    expect(all.map(leastNow)).toEqual([20, 20, 32, 41]);
  });

  it('is where it is, by its station', () => {
    const { at } = row('ferry');
    expect([at, { ...at, way: 'planet' as const }, { ...at, station: '' }, { ...at, way: 'station' as const }].map(whereWords)).toEqual(['HALF CROWN', 'HALF CROWN, SOVEREIGN', 'DEN', '']);
  });

  it('and how one gets it, and there', () => {
    expect(homeHow(row('station'))).toBe('THE BIDS ARE IN THE BOOK OF THE COMPANY. LOOK THAT UP TO SEE THEM, AND TO BID. IT IS ON THIS STATION. YOU CAN WALK THERE.');
    expect(homeHow(row('here', { bids: [] }))).toBe('WHOEVER BIDS MOST CAN HAVE IT. THEY HAVE 2 DAYS, FROM 24 H AFTER THE BIDS ARE OVER ON, TO BRING THAT THERE IN CRATES AND TAKE THE MODULE OVER: ON THE PAGE OF THE COMPANY, UNDER VENTURES ON THE PHONE. IT IS THE MODULE YOU ARE IN.');
    expect(homeHow(row('ferry', { bids: [['me', 40]] }))).toMatch(/^YOURS IS THE HIGHEST BID\. IF NOBODY BIDS MORE, YOU HAVE 2 DAYS, FROM 24 H AFTER .* A FERRY THAT CALLS HERE GOES THERE\.$/);
  });
});
