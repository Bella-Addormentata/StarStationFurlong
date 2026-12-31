/**
 * 🧭 The travel plan (travelPlan.ts): what it says of the ferries, of a ship of one's own and of
 * the clone vat there, as the module answers, and where there is only one way or none.
 */
import { describe, expect, it } from 'vitest';
import { TESTNET11 } from './chiaNetwork';
import type { CloneStores, CloneTerms } from './cloneCost';
import { travelView, type RideFacts, type ShipWay, type TravelFacts } from './travelPlan';

const NOW = new Date(2026, 11, 27, 14, 0, 0).getTime();
const MIN = 60_000;

const stores = (over: Partial<CloneStores> = {}): CloneStores => ({ vats: 1, full: 0, ice: 20, co2: 20, hydrogen: 20_000, ...over });
const vat = (terms: CloneTerms, over: Partial<CloneStores> = {}) => ({ terms, stores: stores(over) });
const hop: ShipWay = { kind: 'hop', fuel: 14, waitMs: 3 * MIN, flightMs: 2 * MIN, gate: 2, asks: false, planned: false };

const ride = (over: Partial<RideFacts> = {}): RideFacts => ({
  shipRoomId: 'ship-1',
  shipPort: 'x-',
  ferry: 'The Night Ferry',
  from: { roomId: 'home', doorId: 'x+', gate: 3, anyGate: false },
  to: { roomId: 'there', doorId: 'x-', gate: 1, anyGate: false },
  leavesAt: NOW + 5 * MIN,
  arrivesAt: NOW + 9 * MIN,
  docked: false,
  waits: false,
  via: 0,
  ...over,
});

const facts = (over: Partial<TravelFacts> = {}): TravelFacts => ({
  name: "Kim's Lab",
  station: { name: 'Kim Station', planet: 'Mars' },
  near: null,
  reach: 'answered',
  isKnown: true,
  rides: [],
  ship: hop,
  vat: vat('paid'),
  isOfficial: false,
  stays: '',
  ...over,
});
const view = (over: Partial<TravelFacts> = {}) => travelView(facts(over), NOW);

describe('the ferries', () => {
  const one = (over: Partial<RideFacts> = {}) => view({ rides: [ride(over)] }).ferries!.rides[0];

  it('says when one leaves and arrives, and at which gates', () => {
    expect(one()).toMatchObject({ ferry: 'The Night Ferry', times: 'Leaves at 14:05, in 5 minutes. Arrives at 14:09, gate 1.' });
    expect(one({ via: 1 }).times).toBe('Leaves at 14:05, in 5 minutes. Arrives at 14:09, gate 1, after 1 other stop.');
    expect(one({ via: 2, to: { roomId: 'there', doorId: 'x-', anyGate: true } }).times).toBe('Leaves at 14:05, in 5 minutes. Arrives at 14:09, after 2 other stops.');
  });

  it('says where to wait for it', () => {
    expect(one({ stops: 'yes' }).gate).toBe('Wait at gate 3: it stops there for you.');
    expect(one({ stops: 'yes', module: 'The Dock' }).gate).toBe('Wait at gate 3 of The Dock: it stops there for you.');
    expect(one({ docked: true })).toMatchObject({ gate: 'It is at gate 3 now.', isPast: false });
    expect(one({ docked: true, waits: true }).gate).toBe('It is at gate 3 now, and leaves once somebody is aboard.');
    expect(one({ docked: true, stops: 'no' }).isPast).toBe(false);
  });

  it('marks one that would fly past', () => {
    expect(one({ stops: 'no' })).toMatchObject({ isPast: true, gate: 'It flies past gate 3 unless somebody is aboard, as that gate has no AUTO-DOCK.' });
    expect(one({ stops: 'not yet' })).toMatchObject({ isPast: true, gate: "It flies past gate 3 unless somebody is aboard, as that gate doesn't know it yet." });
    // …and says what it depends on where that isn't known here.
    expect(one({ module: 'The Dock' })).toMatchObject({ isPast: false, gate: 'It stops at gate 3 of The Dock if somebody is aboard, or if that gate has AUTO-DOCK.' });
  });

  it('has no times for one that is held up', () => {
    expect(one({ leavesAt: null, arrivesAt: null }).times).toBe('It is held up, so nobody can tell when it leaves.');
  });

  it('says that none goes there, where one might', () => {
    expect(view().ferries).toEqual({ rides: [], none: 'No passenger ferry goes there from this station.' });
    expect(view({ ship: { kind: 'planet' } }).ferries).toBeNull();
    expect(view({ ship: { kind: 'ship' } }).ferries).toBeNull();
    expect(view({ ship: { kind: 'no start' } }).ferries).toBeNull();
  });
});

describe('a ship of their own', () => {
  const ship = (over: Partial<TravelFacts>) => view(over).ship!;

  it('says what the trip takes, and has a button for the route', () => {
    expect(ship({})).toEqual({ text: '14 fuel and 2.0 min in flight. The next launch window opens in 3 minutes. It docks at gate 2.', button: 'plan' });
    expect(ship({ ship: { ...hop, waitMs: 0, gate: undefined } }).text).toBe('14 fuel and 2.0 min in flight.');
    expect(ship({ ship: { ...hop, asks: true } }).text).toMatch(/It docks ships by permission, so ask at gate 2\.$/);
    expect(ship({ ship: { ...hop, planned: true } })).toEqual({
      text: 'The route is in PLANS on your phone. LOAD INTO HELM there flies it, at the helm of your ship. It docks at gate 2.',
      button: 'planned',
    });
  });

  it('is said not to be the only one: others can take them there, too', () => {
    expect(view({}).taxi).toBe('Players who fly a ship of their own can come for you and take you there.');
    expect([view({ ship: { kind: 'no gate' } }), view({ near: 'here' }), view({ near: 'joined' }), view({ isKnown: false })].map(({ taxi }) => taxi)).toEqual([null, null, null, null]);
  });

  it('says why there is no route', () => {
    for (const [way, says] of [
      [{ kind: 'moving' }, /^Kim Station is on its way to another planet/],
      [{ kind: 'no window' }, /one of the two stations is about to move/],
      [{ kind: 'no gate' }, /this module has no gate/],
      [{ kind: 'closed' }, /its gates are closed/],
      [{ kind: 'ship' }, /^It is a ship/],
      [{ kind: 'unknown' }, /which station it is part of/],
      [{ kind: 'no start' }, /^A route starts at a station/],
    ] as Array<[ShipWay, RegExp]>) {
      expect(ship({ ship: way })).toMatchObject({ button: 'none' });
      expect(ship({ ship: way }).text).toMatch(says);
    }
  });

  it('says that a station has to move first, where nobody can beam over either', () => {
    expect(ship({ ship: { kind: 'planet' } }).text).toBe('Kim Station is around Mars, and ships and ferries stay around one planet.');
    expect(ship({ ship: { kind: 'planet' }, vat: vat('no vat', { vats: 0 }) }).text).toMatch(/One of the two stations has to move first\.$/);
  });
});

describe('CLONE THERE', () => {
  const clone = (over: Partial<TravelFacts>) => view(over).clone!;

  it('can be pressed once the vat is known to be ready', () => {
    expect(clone({})).toEqual({ text: 'Their station gives 5 ice, 8 CO₂ and 5 kWh of hydrogen for your clone.', button: 'on' });
    expect(clone({ vat: vat('paid', { full: 1 }) })).toEqual({ text: 'The clone vat there stands full, so your clone takes nothing else.', button: 'on' });
    expect(clone({ vat: vat('free') })).toEqual({ text: 'Free, as you were there just now.', button: 'on' });
    expect(clone({ stays: '12 ice stays here until you come back.' }).text).toMatch(/for your clone\. 12 ice stays here until you come back\.$/);
  });

  it('says what the vat needs, and can\'t be pressed', () => {
    expect(clone({ vat: vat('short', { ice: 2, co2: 0 }) })).toEqual({ text: 'The clone vat there needs 3 ice and 8 CO₂ for a clone.', button: 'off' });
    expect(clone({ vat: 'asking' })).toEqual({ text: "Asking Kim's Lab whether its clone vat is ready.", button: 'off' });
    for (const none of ['silent', vat('unheard')] as const) expect(clone({ vat: none }).button).toBe('off');
  });

  it('says what the owner asks for it, or that the player can not pay that', () => {
    const fee = { net: TESTNET11, key: 'k', amount: 20_000_000_000, owed: 0 };
    expect(clone({ vat: { ...vat('paid'), fee }, stays: '12 ice stays here.' })).toEqual({
      text: expect.stringMatching(/^Their station gives .* for your clone\. Its owner asks 0\.02 TXCH for it\. .* Only the owner can give it back\. 12 ice stays here\.$/), button: 'on', fee });
    expect(clone({ vat: { ...vat('paid'), unpayable: '0.02 TXCH' } })).toEqual({ text: 'A clone there costs 0.02 TXCH, which no wallet on this computer can pay.', button: 'off' });
  });

  it('has no button where there is no vat', () => {
    expect(clone({ vat: vat('no vat', { vats: 0 }) })).toEqual({ text: 'There is no clone vat there, so nobody can beam over.', button: 'none' });
  });

  it('is there at once, and free, for the official station', () => {
    for (const reach of ['asking', 'answered', 'silent'] as const) {
      expect(clone({ isOfficial: true, reach, vat: 'asking' })).toEqual({ text: 'Free, like every clone vat of that station.', button: 'on' });
    }
  });
});

describe('the plan as a whole', () => {
  it('says where it is', () => {
    expect(view()).toMatchObject({ name: "Kim's Lab", where: 'Kim Station, around Mars', note: '' });
    expect(view({ station: { name: "Kim's Lab", planet: 'Mars' } }).where).toBe('Around Mars');
    expect(view({ name: '', station: null })).toMatchObject({ name: 'A module without a name', where: '' });
  });

  it('fills in as the module answers', () => {
    const asking = view({ reach: 'asking', isKnown: false, station: null, vat: 'asking', ship: { kind: 'unknown' } });
    expect(asking).toMatchObject({ note: "Asking Kim's Lab. That can take half a minute.", ferries: null, ship: null, clone: { button: 'off' } });
    // (A ferry on the board here is known before that.)
    expect(view({ reach: 'asking', isKnown: false, rides: [ride()] }).ferries!.rides).toHaveLength(1);
    const silent = view({ reach: 'silent', isKnown: false, vat: 'silent' });
    expect(silent.note).toMatch(/^Kim's Lab doesn't answer\. A computer that has it must be on/);
    expect(silent).toMatchObject({ ferries: null, ship: null, clone: null });
    expect(view({ name: '', reach: 'silent', isKnown: false }).note).toMatch(/^The module doesn't answer/);
  });

  it('shows what the module said last until it answers, and CLONE THERE only after that', () => {
    expect(view({ reach: 'asking', vat: 'asking' })).toMatchObject({ note: '', ship: { button: 'plan' }, clone: { button: 'off' } });
    expect(view({ reach: 'silent', vat: 'silent' })).toMatchObject({
      note: "Kim's Lab doesn't answer now. This is what it said last.",
      ship: { button: 'plan' },
      clone: { text: 'It has to say first whether its clone vat is ready.', button: 'off' },
    });
  });

  it('is short for a module that they are in, or can walk to', () => {
    expect(view({ near: 'here' })).toMatchObject({ note: 'You are in this module.', ferries: null, ship: null, clone: null });
    expect(view({ near: 'joined' })).toMatchObject({ note: 'It is part of the station that you are in: the doors take you there.', ferries: null, ship: null, clone: { button: 'on' } });
    expect(view({ near: 'docked' }).note).toBe('It is docked at this station, so you can walk aboard.');
  });
});
