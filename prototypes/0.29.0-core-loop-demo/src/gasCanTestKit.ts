/**
 * 🧪🛢️ For the tests of gas cans and hoses (gasCanHere.ts, hoseHere.ts): modules with tanks, and
 * players who go from one to the other. No app code imports it. The test file itself says who plays,
 * where identity.ts and keypair.ts are asked, and hands that to playTanks.
 */

import { afterAll, beforeEach, vi } from 'vitest';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import { setAirHere, setAirLook } from './airState';
import { bindCratesDoc } from './cratesDoc';
import type { AtCrate, FindSpot } from './cratesHere';
import { newCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { buildDoorPairing, writeDoorRecordTo } from './doorsDoc';
import { putOnHull } from './exteriorDoc';
import { FURNITURE, type FurnitureItem } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import type { GasWord } from './gasWords';
import { bindHosesDoc } from './hosesDoc';
import { bindIceFuelDoc } from './iceFuelDoc';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre } from './ore';
import { bindShipDoc, readPropellants } from './shipDoc';
import { shipTanks } from './shipTanks';
import type { AirHere } from './stationAir';
import { bindStationAtlasDoc, harvestIntoAtlas, readAtlas } from './stationAtlas';
import { bindTapsDoc } from './tapsDoc';
import { bindWarehouseDoc } from './warehouseDoc';
import { bindWaterDoc } from './waterDoc';
import { setWaterBeside } from './waterHere';

export const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
/** What each player's browser keeps. */
export const stores = new Map<string, Map<string, string>>();
/** Is that full, and is all of the room there? */
export const game = { full: false, arrived: true };
/** The modules by name, with the engine tanks and the CO₂ tanks that each has. */
export const rooms = new Map<string, { doc: Y.Doc; engine: number; co2: number }>();
let room = '';
let player = { me: ann };

export function play(who: typeof ann): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ id: who.name })]]));
}
export const piece = (id: string, kind: FurnitureItem['kind']): FurnitureItem => ({ id, kind, pos: { x: 4, z: 4 }, rot: 0, movable: true });
export const NOW = Date.now() - 60_000;

export const docOf = (id: string): Y.Doc => rooms.get(id)!.doc;
export function enter(id: string, copy?: Y.Doc): void {
  const { doc, engine } = rooms.get(id)!;
  const here = copy ?? doc;
  room = id;
  bindModuleBuildDoc(here, id);
  bindWaterDoc(here);
  bindFurnitureDoc(here);
  bindCratesDoc(here);
  bindMovesDoc(here);
  bindWarehouseDoc(here);
  bindShipDoc(here);
  bindIceFuelDoc(here);
  bindTapsDoc(here);
  bindHosesDoc(here);
  bindStationAtlasDoc(here, { roomId: id, isPassagePublic: () => true });
  FURNITURE.splice(0, FURNITURE.length, ...Array.from({ length: engine }, (_, i) => piece(`tank-${i}`, 'fuel-tank')));
  harvestIntoAtlas({ roomId: id, name: id, doors: [] });
  look();
}
/** The air of a station that is this module alone, as main.ts works it out. */
export function look(): void {
  const { co2 } = rooms.get(room)!;
  const word = readAtlas()[room]?.co2;
  setAirHere({ co2: { held: word?.held ?? 0, hold: co2, scrubs: 0, rate: 0, tanks: [{ roomId: room, hold: co2, ...(word && { word }) }] } } as unknown as AirHere);
}
export function build(id: string, { engine = 3, co2 = 0 } = {}): void {
  rooms.set(id, { doc: new Y.Doc(), engine, co2 });
  enter(id);
  writeFurnitureItem(piece('sofa', 'sofa-back'));
  writeFurnitureItem(piece('computer', 'wall-computer'));
}
export const passTo = (id: string): string => `ssf://room#room=${id}`;
/** A module is docked to that one as its own records have it, or joined to it for good. */
export const dockIn = (doc: Y.Doc, to: string, joined = false): void =>
  writeDoorRecordTo(doc, `d:${to || 'none'}`, buildDoorPairing(passTo(to), joined ? {} : { segments: dockChain(), transient: true }));
/** A water tank on its outside, for 80. */
export const waterTankFor = (id: string): void =>
  putOnHull(rooms.get(id)!.doc, { side: 'ridge', across: 3, long: 12, along: 0, kind: 'water', took: noMaterials(), job: 'hub@1' });
/** The word on this module's CO₂. */
export const co2Is = (held: number, more: Partial<GasWord> = {}): void => {
  const { doc, co2 } = rooms.get(room)!;
  const atlas = doc.getMap('atlas');
  atlas.set(room, { ...(atlas.get(room) as object), roomId: room, name: room, doors: {}, updatedAt: Date.now(), co2: { held, hold: co2, rate: 0, at: NOW, ...more } });
  look();
};
export const beside: FindSpot = () => ({ x: 1, z: 2 });
export const at = (over: Partial<AtCrate> = {}): AtCrate => ({ left: () => Infinity, editsRoom: () => true, back: noOre(), ...over });
export function can(when = 5): string {
  const put = newCrate(beside, when, 'can');
  if (typeof put === 'string') throw new Error(put);
  return put.id;
}
export const holds = (): number => shipTanks().length * 100;
/** How much hydrogen there is in this module's tanks, and how much oxygen. */
export const each = (): [number, number] => { const { hydrogen, oxygen } = readPropellants(holds()); return [hydrogen, oxygen]; };

/** Every test of the file is played so, and begins on a ferry with three tanks, beside a shuttle. */
export function playTanks(who: { me: typeof ann }): void {
  player = who;
  const before = FURNITURE.splice(0);
  afterAll(() => {
    FURNITURE.splice(0, FURNITURE.length, ...before);
    setAirHere(null);
    setAirLook(() => {});
  });
  beforeEach(() => {
    stores.clear();
    rooms.clear();
    Object.assign(game, { full: false, arrived: true });
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (game.full && k === 'ssf-ore-pack') throw new Error('quota');
        stores.get(player.me.key)!.set(k, v);
      },
      removeItem: (k: string) => { stores.get(player.me.key)!.delete(k); },
    });
    vi.stubGlobal('navigator', {});
    setRoomStateArrivedCheck(() => game.arrived);
    setAirLook(look);
    setWaterBeside([]);
    play(ann);
    build('shuttle');
    build('ferry');
  });
}
