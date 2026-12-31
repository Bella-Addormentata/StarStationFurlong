// rideHandover.ts: what a rider's game hands to the driver who comes, and what the driver's makes of it.

import { describe, expect, it } from 'vitest';
import { b64url } from './callCore';
import type { Trip } from './marketRides';
import { cleanStationSummary, type StationSummary } from './planetSummary';
import type { StationMove } from './stations';
import { MOST_HANDED, gatesOf, handoverText, passOf, readHandover, seedOf, type GateEnd } from './rideHandover';

const NOW = new Date(2027, 0, 15, 8, 0).getTime();
const PLANET = 'planet-sovereign';
const [KEY, OTHER_KEY] = [2, 250].map((n) => b64url(new Uint8Array(32).fill(n).map((byte, i) => byte ^ (i * 41))));
const NODE = 'ab'.repeat(32);
const trip: Trip = { region: PLANET, from: { at: 'hub-hall', name: 'Hub', slot: 0 }, to: { at: 'mill-hall', name: 'Mill', slot: 1 } };

const summary = (at: string, over: Partial<StationSummary> = {}): StationSummary => ({
  welcomeRoomId: at, name: at, planetId: PLANET, orbitSlot: 1, updatedAt: NOW - 5_000,
  berths: [{ roomId: at, doorId: 'north', gate: 1 }, { roomId: 'annex', doorId: 'south', gate: 2 }, { roomId: at, doorId: 'east', gate: 3, access: 'pass' }], berthsAt: NOW - 4_000, ...over,
});
const end = (at: string, over: Partial<StationSummary> = {}, pass: Partial<GateEnd['pass']> = {}): GateEnd => ({ station: summary(at, over), pass: { room: at, key: at === 'hub-hall' ? KEY : OTHER_KEY, at: [{ id: NODE, relays: ['https://relay.example./'] }], ...pass } });
const both = (over: Partial<StationSummary> = {}, pass: Partial<GateEnd['pass']> = {}) => ({ from: end('hub-hall', over, pass), to: end('mill-hall', over, pass) });
const trim: NonNullable<StationSummary['trim']> = { planetId: PLANET, slot: 1, dRadiusKm: 12.5, dPhase: 0.25, at: NOW - 3_000, last: 'ahead', seq: 3 };
const read = (said: unknown, where = trip, now = NOW) => readHandover(typeof said === 'string' ? said : JSON.stringify(said), where, now);

describe('a pass', () => {
  const pass = (over: object = {}) => btoa(JSON.stringify({ v: 2, roomId: 'hub-hall', roomKeyB64: KEY, memberHints: [{ irohNodeId: NODE, irohRelayUrls: ['https://relay.example./', 'r2', 'r3'], irohDirectAddrs: ['10.0.0.1:4'], wtUrl: 'https://x' }], extra: 1, ...over }));

  it('has a key as rooms have them', () => {
    // (Out of a pass of the game: what stands for + and / is in some.)
    const key = '-D3aG6l6mSY8YV-fBLNVANK1B6LvzR_rHpcIjq1gxc4';
    expect(passOf(pass({ roomKeyB64: key }))!.key).toBe(key);
  });

  it('has the module, its key, and who holds it, by a relay or, without one, by its addresses', () => {
    const at = [{ id: NODE, relays: ['https://relay.example./', 'r2'] }];
    expect(passOf(pass())).toEqual({ room: 'hub-hall', key: KEY, at });
    for (const link of [`https://game.example/?seed=${encodeURIComponent(pass())}`, `https://game.example/?a=1&seed=${encodeURIComponent(pass())}&b=2#c`]) expect(passOf(link)).toEqual(passOf(pass()));
    expect(passOf(pass({ memberHints: [{ irohNodeId: NODE, irohRelayUrls: [], irohDirectAddrs: ['10.0.0.1:4'] }] }))!.at).toEqual([{ id: NODE, addrs: ['10.0.0.1:4'] }]);
    expect(passOf(pass({ memberHints: [{ irohNodeId: NODE }, { irohNodeId: 'no' }, {}, null, 7, { irohNodeId: 'cd'.repeat(32) }, { irohNodeId: 'ef'.repeat(32) }] }))!.at).toEqual([{ id: NODE }, { id: 'cd'.repeat(32) }]);
    expect(passOf(pass({ memberHints: [{ irohNodeId: NODE, irohRelayUrls: ['r'.repeat(201), 'r'.repeat(200)] }] }))!.at).toEqual([{ id: NODE, relays: ['r'.repeat(200)] }]);
    expect(passOf(pass({ memberHints: undefined }))!.at).toEqual([]);
  });

  it('is one that a game goes by again', () => {
    const again = JSON.parse(atob(seedOf(passOf(pass())!)));
    expect(again).toEqual({ v: 2, roomId: 'hub-hall', roomKeyB64: KEY, memberHints: [{ irohNodeId: NODE, irohRelayUrls: ['https://relay.example./', 'r2'] }] });
    for (const memberHints of [[], [{ irohNodeId: NODE, irohDirectAddrs: ['10.0.0.1:4'] }]]) expect(passOf(seedOf(passOf(pass({ memberHints }))!))).toEqual(passOf(pass({ memberHints })));
    expect(JSON.parse(atob(seedOf(passOf(pass({ memberHints: [] }))!)))).not.toHaveProperty('memberHints');
  });

  it('is none without a room or a key', () => {
    for (const bad of ['', 'x', '%%%', btoa('null'), btoa('7'), btoa('hub'), pass({ roomKeyB64: undefined }), pass({ roomKeyB64: 'abc' }), pass({ roomKeyB64: 7 }), pass({ roomKeyB64: `${KEY}=` }), pass({ roomId: undefined }), pass({ roomId: '' }), pass({ roomId: 'x'.repeat(129) }), pass({ roomId: 'hub hall' })]) expect([bad, passOf(bad)]).toEqual([bad, null]);
  });
});

describe('what is handed over', () => {
  it('is both ends, each with the gates of the one module that the pass is for', () => {
    const got = read(handoverText(both())!)!;
    expect([got.from.pass, got.to.pass]).toEqual([both().from.pass, both().to.pass]);
    expect(got.from.station).toEqual({ welcomeRoomId: 'hub-hall', name: 'hub-hall', planetId: PLANET, orbitSlot: 1, updatedAt: NOW - 5_000, berthsAt: NOW - 4_000, berths: [{ roomId: 'hub-hall', doorId: 'north', gate: 1 }, { roomId: 'hub-hall', doorId: 'east', gate: 3, access: 'pass' }] });
    // (By when that module's own were read, if it says that.)
    expect(read(handoverText(both({ berthRoomsAt: { 'hub-hall': NOW - 9_000 } }))!)!.from.station.berthsAt).toBe(NOW - 9_000);
  });

  it('has the gates as the atlas keeps them', () => {
    const of = (berths?: StationSummary['berths']) => gatesOf(summary('hub-hall', { berths }));
    expect(of([{ roomId: 'hub-hall', doorId: 'north', gate: 1 }, { roomId: 'hub-hall', doorId: 'east', gate: 3, access: 'pass' }])).toStrictEqual({ gates: { north: 1, east: 3 }, gateAccess: { east: { access: 'pass' } } });
    expect(of([{ roomId: 'hub-hall', doorId: 'west' }, { roomId: 'hub-hall', doorId: 'east', gate: 2, access: 'reserved', reservedFor: 'ship' }])).toStrictEqual({ gates: { east: 2 }, gateAccess: { east: { access: 'reserved', reservedFor: 'ship' } } });
    expect(of(undefined)).toStrictEqual({ gates: {}, gateAccess: {} });
  });

  it('does not say whose the station is, whatever the rider says of that', () => {
    const own = { ownerId: 'player-ann', ownerInstall: 'install-ann', ownerAliases: ['ann'], berthDoor: 'north' };
    expect(cleanStationSummary(summary('hub-hall', own), NOW)).toMatchObject({ ownerId: 'player-ann' });
    for (const got of [read(handoverText(both(own))!)!, read(both(own))!]) {
      expect(got.from.station.berthDoor).toBe('north');
      for (const what of ['ownerId', 'ownerInstall', 'ownerAliases']) expect(got.from.station).not.toHaveProperty(what);
    }
    expect(handoverText(both(own))).not.toContain('ann');
  });

  it('has where it is, by its burns', () => {
    expect(read(handoverText(both({ trim }))!)!.from.station.trim).toEqual(trim);
  });

  it('has where its moves took it, and not one that came to nothing', () => {
    const ARIS = 'planet-aris';
    // It moved from Aris to where the trip is, and a tug that was to tow it back was outbid.
    const come = (at: string): StationMove => ({ stationId: 'st', welcomeRoomId: at, fromPlanetId: ARIS, fromSlot: 2, toPlanetId: PLANET, toSlot: 5, departAt: NOW - 20_000, arriveAt: NOW - 10_000, mode: 'thrusters', fuel: 10, fuelDrawn: 10, bookedAt: NOW - 25_000 });
    const pin = (at: string): StationMove => ({ ...come(at), fromPlanetId: PLANET, fromSlot: 5, departAt: NOW - 10_000, arriveAt: NOW - 9_999, fuel: 0, fuelDrawn: 0, bookedAt: NOW - 9_000, settles: come(at) });
    const tow = (at: string): StationMove => ({ ...come(at), fromPlanetId: PLANET, fromSlot: 5, toPlanetId: ARIS, toSlot: 3, departAt: NOW - 100, arriveAt: NOW - 50, mode: 'tug', tugRoomId: 'tug', bookedAt: NOW - 200 });
    const moved = (over: (at: string) => Partial<StationSummary>) => ({ from: end('hub-hall', { planetId: ARIS, trim, ...over('hub-hall') }), to: end('mill-hall', { planetId: ARIS, trim, ...over('mill-hall') }) });
    expect(read(handoverText(moved(() => ({})))!)).toBeNull();
    expect(read(handoverText(moved((at) => ({ move: come(at) })))!)!.from.station.move).toEqual(come('hub-hall'));
    const text = handoverText(moved((at) => ({ move: tow(at), stands: pin(at) })))!;
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(MOST_HANDED);
    expect(read(text)!.to.station).toMatchObject({ move: pin('mill-hall') });
    expect(text).not.toContain('tug');
  });

  it('leaves out what it can do without, where it would be too long', () => {
    const size = (text: string | null): number => new TextEncoder().encode(text!).length;
    const holders = (n: number, long: number) => ({ at: Array.from({ length: n }, (_, i) => ({ id: `${i}`.repeat(64), relays: ['r'.repeat(long)] })) });
    const less = (long: number) => {
      const text = handoverText(both({ trim }, holders(2, long)));
      const got = text === null ? null : read(text)!;
      if (text) expect(size(text)).toBeLessThanOrEqual(MOST_HANDED);
      return got && [!!got.from.station.trim, got.from.pass.at.length, got.to.pass.at.length];
    };
    expect([20, 200].map(less)).toEqual([[true, 2, 2], [false, 1, 1]]);
    expect(handoverText(both({}, holders(3, 5)))).not.toContain('2222');
    // (By its bytes: a name can have letters of three.)
    for (let long = 100; long <= 200; long += 10) expect(size(handoverText(both({ name: '㊙'.repeat(60) }, holders(2, long))) ?? '')).toBeLessThanOrEqual(MOST_HANDED);
    expect(handoverText(both({ berths: Array.from({ length: 40 }, (_, i) => ({ roomId: 'hub-hall', doorId: `door-${i}-${'x'.repeat(30)}`, gate: i + 1 })) }))).toBeNull();
  });

  it('is of no use where it is not of that trip, or no pass to a gate', () => {
    expect(read(both())).not.toBeNull();
    const bad: unknown[] = [
      '', 'x', 'null', '7', '[]', {}, { from: both().from }, { to: both().to }, { from: both().to, to: both().from },
      both({ planetId: 'planet-aris' }), both({ welcomeRoomId: 'elsewhere' }), both({ berths: [] }), both({ berths: undefined }), both({ berths: [{ roomId: 'annex', doorId: 'south', gate: 2 }] }),
      both({}, { room: 'annex2' }), both({}, { room: '' }), both({}, { key: 'x' }), both({}, { room: 7 as never }), both({}, { key: 7 as never }), both({ updatedAt: NOW + 3_600_000 * 48 }),
      { ...both(), to: null }, { ...both(), to: { station: both().to.station } }, { ...both(), to: { pass: both().to.pass } },
    ];
    for (const said of bad) expect([said, read(said)]).toEqual([said, null]);
    expect(read(both(), { ...trip, region: 'planet-aris' })).toBeNull();
    // What no pass could be written with, neither, or it goes without.
    expect(read(both({}, { room: 'hub-hall☃' }))).toBeNull();
    const got = read(both({}, { at: [{ id: NODE, relays: ['https://☃', 'https://relay.example./'] }] }))!;
    expect(got.from.pass.at).toEqual([{ id: NODE, relays: ['https://relay.example./'] }]);
    expect(passOf(seedOf(got.from.pass))).toEqual(got.from.pass);
    // (Without anybody who holds it, it is still a pass.)
    expect(read(both({}, { at: 'x' as never }))!.from.pass.at).toEqual([]);
    expect(read(both({}, { at: [null, 7, { id: 'no' }, { id: NODE, relays: 'x', addrs: ['a', 7, ''] }] as never }))!.from.pass.at).toEqual([{ id: NODE, addrs: ['a'] }]);
  });
});
