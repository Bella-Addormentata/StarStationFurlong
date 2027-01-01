/** 🪢 The hoses on this module's hull, as the wall computer has them, and shut from in here (hosesInside.ts). */
import { beforeEach, expect, it, vi } from 'vitest';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { buildDoorPairing } from './doorsDoc';
import { ann, bo, build, docOf, passTo, playTanks } from './gasCanTestKit';
import { bareDoor, type Hose, type HoseWord } from './hoseLine';
import { hosesOn, noteHoses } from './hosesDoc';
import { hosesInside, hosesSectionHtml, noHoses, shutInside } from './hosesInside';
import { harvestIntoAtlas } from './stationAtlas';

playTanks(player);
const T = 1_766_000_000_000;
const hose = (over: Partial<Hose> = {}): Hose => ({ id: 'hose-1', at: T, by: bo, ends: [{ room: 'lock', port: 1 }, { room: 'ferry', port: 0 }], carries: 'water', to: 1, ...over });
const on = (...all: Hose[]): void => noteHoses(docOf('lock'), all, T);

beforeEach(() => {
  build('lock');
  const dims = { cols: 1, rows: 1 };
  harvestIntoAtlas({ roomId: 'ferry', name: '<b>Ferry', dims, doors: [] });
  harvestIntoAtlas({ roomId: 'lock', name: 'Lock', dims, doors: [{ doorId: 'east', targetSeed: buildDoorPairing(passTo('ferry')).connectedRoomAddress, farDoor: 'west', transient: true }] });
});

it('says what goes where, and has a button to shut it for who may', () => {
  expect(hosesSectionHtml(hosesInside(() => true))).toBe('');
  on(hose(), hose({ id: 'hose-2', to: null, ends: [{ room: 'gone', port: 1 }, { room: 'lock', port: 0 }] }), hose({ id: 'hose-3', to: 0, carries: 'fuel', ends: [{ room: 'lock', port: 3 }, { room: 'ferry', port: 2 }] }));
  const all = hosesInside(() => true);
  expect(all.map(({ id, way, isOn, mayShut }) => [id, way, isOn, mayShut])).toEqual([['hose-1', 'out', true, true], ['hose-2', null, false, true], ['hose-3', 'in', true, true]]);
  const html = hosesSectionHtml(all);
  expect(html).toMatch(/Water goes out to &lt;b&gt;Ferry\..*The one to another module hangs loose.*Fuel comes in from &lt;b&gt;Ferry\./);
  expect(hosesSectionHtml(hosesInside(() => true).map((one) => ({ ...one, carries: 'all' as const })))).toMatch(/Fuel, water and CO₂ go out to .*Fuel, water and CO₂ come in from /);
  expect([...html.matchAll(/data-ice="([\w-]+)"/g)].map(([, id]) => id)).toEqual(['hose-1', 'hose-3']);
  expect(hosesSectionHtml(hosesInside(() => false))).not.toMatch(/<button/);
});

it('says of modules that are joined for good what they have together over it, and which has none yet', () => {
  const dims = { cols: 1, rows: 1 };
  const join = (...hoses: HoseWord[]): void => {
    harvestIntoAtlas({ roomId: 'lock', name: 'Lock', dims, doors: [{ doorId: 'east', targetSeed: buildDoorPairing(passTo('ferry')).connectedRoomAddress, farDoor: 'west', transient: false }], hoses });
    harvestIntoAtlas({ roomId: 'ferry', name: '<b>Ferry', dims, doors: [{ doorId: 'west', targetSeed: buildDoorPairing(passTo('lock')).connectedRoomAddress, farDoor: 'east', transient: false }] });
  };
  join();
  expect(noHoses()).toEqual([]);
  join(bareDoor('lock', 'ferry', 5));
  expect(hosesSectionHtml([], noHoses())).toMatch(/⚠️ No hose goes to &lt;b&gt;Ferry yet: fit one outside, in a space suit\./);
  on(hose());
  expect(hosesInside(() => true)[0].way).toBe('both');
  expect(hosesSectionHtml(hosesInside(() => true))).toMatch(/is open: water is for both\./);
  join(bareDoor('lock', 'ferry', 5), hose());
  expect(hosesSectionHtml([], noHoses())).toMatch(/No hose goes to &lt;b&gt;Ferry for fuel and CO₂: /);
  // One that is shut is there.
  on({ ...hose(), at: hose().at + 1, carries: 'all', to: null });
  join(bareDoor('lock', 'ferry', 5), { ...hose(), at: hose().at + 1, carries: 'all', to: null });
  expect(noHoses()).toEqual([]);
  expect(hosesSectionHtml(hosesInside(() => true), noHoses())).toMatch(/Ferry is shut: its red wheel is outside\./);
});

it('shuts it, for who may edit this module, or fitted it', async () => {
  on(hose());
  expect([await shutInside('hose-1', () => false), hosesOn('lock', docOf('lock'))[0].to]).toEqual(['not yours', 1]);
  expect([await shutInside('hose-1', () => true), hosesOn('lock', docOf('lock'))[0].to, hosesInside(() => true)[0].way]).toEqual([null, null, null]);
  on(hose({ at: Date.now() + 9, by: ann }));
  expect([await shutInside('hose-1', () => false), await shutInside('hose-9', () => true)]).toEqual([null, 'gone']);
});
