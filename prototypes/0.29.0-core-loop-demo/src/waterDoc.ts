/**
 * 💧 `water` map binding — the ice that was brought to this module and what was
 * taken out of its water again, and which of its pools, hot tubs, plant racks and
 * clone vats stood empty when they were put in (water.ts).
 *
 *   `pack:<pack>` → all the ice that ever came out of that player's pack here
 *   `took:<pack>` → all that ever went back into it here
 *   `fuel:<pack>` → all the ice whose water that player made fuel of here
 *   `pack:<pack>.can`, `took:<pack>.can`
 *                 → 🛢️ all the water that they poured in here out of gas cans, and all that
 *                   they took from here in those (gasCanHere.ts), or over a hose (hoseHere.ts)
 *   `lent:<pack>|<room>` → 🪢 how much of what it says by `took:` came out of the water of that
 *                   other module, over a hose (water.ts lentBy)
 *   `pool:<item>` → when it was put in, in ms
 *   `was:<item>`  → what was in one that stood full and was taken out
 *   `sown:<item>:<at>` → when a plant rack first had its water, in ms (plants.ts); `at`
 *                   is when it was put in, as its `pool:` says
 *   `sown:<item>:<at>:<crop>` → from when one of its shelves counts as sown since then:
 *                   it was picked, or had CO₂
 *   `grows:<item>:<at>` → 🧶 `cotton`, for a rack that grows that since then, or `food` again. Its
 *                   `sown:…:cotton` is there from when that had its CO₂, and gone once it was picked
 *
 * How full a pool is, is never written. One without a `pool:` entry is full: it
 * stood there before there was ice, or a game from before put it in. Taken out,
 * it leaves its water to the module, once, whoever says so and how often; and
 * not while it stands there full after all, as somebody else moved it at the
 * same moment.
 *
 * 🧬 A clone vat has a part in this only from the day on which a clone takes anything
 * (cloneCost.ts), and none on the official station, where that is never so. One that
 * stands there on that day is full, and gets its `pool:` as its first clone comes out.
 *
 * What is noted of a rack's plants is neither cleared nor written again as racks move, go
 * and come: it counts only while the one stands there that was put in at that time. So
 * nothing is lost where somebody picks at one while another player moves it or takes it
 * out, and a new one that gets its name starts anew, whenever all that comes in.
 *
 * A player's own pack keeps the count of what it brought where, took from where and
 * made fuel of where, and these follow it (waterHere.ts), as the workshop's materials
 * do. So no two games ever write over each other's, and what one of a player's tabs
 * wrote over the other's comes back. ⛽ `fuel:` is always written together with the
 * fuel itself (iceFuelDoc.ts), so that whichever of two copies of this room counts in
 * the end, it has both.
 *
 * What the water tanks outside hold follows from which there are (exteriorDoc.ts).
 *
 * Rebinds per join from main.ts, like furnitureDoc, which tells of the pools.
 */

import * as Y from 'yjs';
import { clonesCost } from './cloneCost';
import { tanksIn } from './exteriorDoc';
import type { FurnitureKind } from './furniture';
import { waterRoom } from './hullTank';
import { COTTON, SHELVES, type Sown } from './plants';
import { isQuad, tankIds } from './vatSpots';
import { comesFirst, iceToFill, isTally, isVat, isWhen, type PoolNews, type WaterNews } from './water';

export interface OwnWater extends WaterNews {
  /** The pools by item id, in the same order. */
  ids: string[];
}

const NONE: OwnWater = { brought: 0, pools: [], ids: [] };

let boundDoc: Y.Doc | null = null;
let vatsFree = false;
let own: OwnWater | null = null;
let cost = false;
let visit = 0;

const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

/** How much ice a thing takes to fill in a module, where clones are `free` or not. */
const fillsIn = (kind: FurnitureKind, free: boolean): number => (free && isVat(kind) ? 0 : iceToFill(kind));
/** …and in this one. */
const fills = (kind: FurnitureKind): number => fillsIn(kind, vatsFree);

/** `free`: 🧬 clones take nothing here, whatever the day (cloneCost.ts). */
export function bindWaterDoc(doc: Y.Doc, free = false): void {
  boundDoc = doc;
  vatsFree = free;
  own = null;
  visit++;
  const old = (): void => { own = null; };
  for (const of of ['water', 'furniture', 'exterior']) doc.getMap(of).observe(old);
}

/** Which room, or visit to one, this is the water of: another number each time. */
export const waterVisit = (): number => visit;

/** Bound map, lazily falling back to a page-local doc (offline). */
function ensureMap(): Y.Map<unknown> {
  if (!docAlive()) bindWaterDoc(new Y.Doc());
  return boundDoc!.getMap('water');
}

/** This module's water, the same object for as long as nothing changes. */
export function ownWater(): OwnWater {
  if (!docAlive()) return NONE;
  if (own && cost === clonesCost()) return own;
  cost = clonesCost();
  own = waterOf(boundDoc!, vatsFree);
  return own;
}

/** The water of the module that this is a copy of. Every entry is walked: a walk that left
 *  off somewhere would leave out what was taken out again, and something else in another game,
 *  which has them in another order. */
export function waterOf(doc: Y.Doc, free = false): OwnWater {
  const layout = doc.getMap('furniture');
  const water = doc.getMap('water');
  const kindOf = (id: string): FurnitureKind => (layout.get(id) as { kind?: FurnitureKind } | undefined)?.kind ?? ('' as FurnitureKind);
  let all = 0;
  const pools: Array<PoolNews & { id: string }> = [];
  const lent: Record<string, number> = Object.create(null);
  for (const [key, value] of water.entries()) {
    const [what, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    const kind = kindOf(id);
    const needs = fillsIn(kind, free);
    const isLeft = what === 'was' && (needs === 0 || water.has(`pool:${id}`));
    if ((what === 'pack' || isLeft) && isTally(value)) all += value;
    if ((what === 'took' || what === 'fuel') && isTally(value)) all -= value;
    if (what === 'lent' && isTally(value)) {
      const from = id.slice(id.indexOf('|') + 1);
      lent[from] = (lent[from] ?? 0) + value;
    }
    if (what === 'pool' && isWhen(value) && needs > 0) pools.push({ id, needs, at: value, ...(comesFirst(kind) && { first: true }), ...(isVat(kind) && { vat: true }) });
  }
  pools.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const tanks = waterRoom(tanksIn(doc));
  return {
    brought: Math.max(0, all), pools: pools.map(({ id: _, ...pool }) => pool), ...(all < 0 && { owes: -all }), ...(Object.keys(lent).length > 0 && { lent: { ...lent } }), ...(tanks > 0 && { tanks }),
    ids: pools.map(({ id }) => id),
  };
}

/** 🧬 The clone vats that stand in a module, and those of them that still do so full from
 *  before their first day. */
export function vatsIn(doc: Y.Doc): { vats: string[]; full: string[] } {
  const water = doc.getMap('water');
  const vats = kindsOfVats(doc).map(([id]) => id);
  return { vats, full: vats.filter((id) => !water.has(`pool:${id}`)) };
}

const kindsOfVats = (doc: Y.Doc): Array<[id: string, kind: FurnitureKind]> => [...doc.getMap('furniture')].flatMap(([id, item]) => {
  const kind = (item as { kind?: FurnitureKind } | null)?.kind;
  return kind && isVat(kind) ? [[id, kind] as [string, FurnitureKind]] : [];
});

/** …the tanks that they have between them, which is what the line goes by (vatLine.ts): a quad vat's
 *  come first… */
export const vatTanksIn = (doc: Y.Doc): string[] => kindsOfVats(doc).sort(([, a], [, b]) => Number(isQuad(b)) - Number(isQuad(a))).flatMap(([id, kind]) => tankIds(id, kind));
/** …and is there one of those? */
export const quadIn = (doc: Y.Doc): boolean => kindsOfVats(doc).some(([, kind]) => isQuad(kind));

/** …in this one. */
export const vatsHere = (): { vats: string[]; full: string[] } => (docAlive() ? vatsIn(boundDoc!) : { vats: [], full: [] });
export const quadHere = (): boolean => docAlive() && quadIn(boundDoc!);

/** 🧬 A clone came out of one that stood full from before: it takes its water like the others
 *  from now on. */
export function noteEmptied(vat: string, now = Date.now()): void {
  const map = ensureMap();
  if (!map.has(`pool:${vat}`)) map.set(`pool:${vat}`, now);
}

const counted = (key: string): number => (docAlive() ? countedIn(boundDoc!, key) : 0);
function countedIn(doc: Y.Doc, key: string): number {
  const all = doc.getMap('water').get(key);
  return isTally(all) ? all : 0;
}

/** …written when the module has it down as less. */
function count(key: string, all: number): void {
  if (all > counted(key)) ensureMap().set(key, all);
}

/** How much ice of one pack the module has down… */
export const meltedOf = (pack: string): number => counted(`pack:${pack}`);

/** …and note all that ever came here out of it, as the pack has it. */
export const noteMelted = (pack: string, all: number): void => count(`pack:${pack}`, all);

/** How much the module has down that went back into one pack… */
export const tookOf = (pack: string): number => counted(`took:${pack}`);

/** …and note all that ever did, as the pack has it. */
export const noteTook = (pack: string, all: number): void => count(`took:${pack}`, all);

/** 🪢 So much more of that came out of the water of another module. */
export const noteLent = (pack: string, from: string, units: number): void => count(`lent:${pack}|${from}`, counted(`lent:${pack}|${from}`) + units);

/** 🛢️ By what name a module's water knows what this pack's player took from it in gas cans, and
 *  poured in out of those: beside what came out of the pack itself, in the same map, which every
 *  game adds up that knows of water. */
export const cansOf = (pack: string): string => `${pack}.can`;

/** 🛢️ How much of that the module that this is a copy of has down for one pack: what went into
 *  cans, and what came out of them… */
export const cannedIn = (doc: Y.Doc, pack: string): { in: number; out: number } =>
  ({ in: countedIn(doc, `took:${cansOf(pack)}`), out: countedIn(doc, `pack:${cansOf(pack)}`) });

/** …and note it there, as the pack has it. */
export function noteCannedIn(doc: Y.Doc, pack: string, all: { in: number; out: number }): void {
  const had = cannedIn(doc, pack);
  if (all.in > had.in) doc.getMap('water').set(`took:${cansOf(pack)}`, all.in);
  if (all.out > had.out) doc.getMap('water').set(`pack:${cansOf(pack)}`, all.out);
}

/** 🛢️ All that anybody ever took out of a module's water in cans, and poured into it out of them… */
export function allCannedIn(doc: Y.Doc): { in: number; out: number } {
  const all = { in: 0, out: 0 };
  for (const [key, units] of doc.getMap('water').entries()) {
    if (!key.endsWith(cansOf('')) || !isTally(units)) continue;
    if (key.startsWith('took:')) all.in += units;
    else if (key.startsWith('pack:')) all.out += units;
  }
  return all;
}
/** …and into this one's. */
export const allCanned = (): { in: number; out: number } => (docAlive() ? allCannedIn(boundDoc!) : { in: 0, out: 0 });

/** ⛽ How much ice the module has down whose water that pack's player made fuel of… */
export const fuelledOf = (pack: string): number => counted(`fuel:${pack}`);

/** …and note all that ever was, as the pack has it, and of the fuel what `also`
 *  does, both at once. */
export function noteFuelled(pack: string, all: number, also: () => void): void {
  ensureMap().doc!.transact(() => {
    count(`fuel:${pack}`, all);
    also();
  });
}

function whenOf(key: string): number | undefined {
  const at = docAlive() ? boundDoc!.getMap('water').get(key) : undefined;
  return isWhen(at) ? at : undefined;
}

/** What the plants of the rack that stands there now go by. */
const plantsOf = (rack: string): string => `sown:${rack}:${whenOf(`pool:${rack}`) ?? 0}`;

/** These racks have their water: note when their plants were sown, once. */
export function noteSown(racks: readonly string[], now = Date.now()): void {
  for (const plants of racks.map(plantsOf)) if (whenOf(plants) === undefined) ensureMap().set(plants, now);
}

/** From when what is on each shelf of a rack counts as sown; nothing until it has its
 *  water. */
export function sownOn(rack: string): Sown {
  const plants = plantsOf(rack);
  const first = whenOf(plants);
  if (growsCotton(rack)) {
    const at = whenOf(`${plants}:${COTTON.name}`);
    return at === undefined ? {} : { [COTTON.name]: at };
  }
  return first === undefined ? {} : Object.fromEntries(SHELVES.map(({ name }) => [name, whenOf(`${plants}:${name}`) ?? first]));
}

/** These of its shelves count as sown from then on. */
export function noteShelves(rack: string, sown: Sown): void {
  const [map, plants] = [ensureMap(), plantsOf(rack)];
  map.doc!.transact(() => {
    for (const [name, at] of Object.entries(sown)) map.set(`${plants}:${name}`, at);
  });
}

/** 🧶 Does cotton grow on this rack, or wait there for its CO₂? */
export const growsCotton = (rack: string): boolean => docAlive() && boundDoc!.getMap('water').get(growsKey(rack)) === COTTON.name;
const growsKey = (rack: string): string => plantsOf(rack).replace('sown:', 'grows:');

/** It does from now on, sown at that time, or still waiting for that where there is none. */
export function noteCotton(rack: string, at: number | undefined): void {
  const [map, key] = [ensureMap(), `${plantsOf(rack)}:${COTTON.name}`];
  map.doc!.transact(() => {
    if (map.get(growsKey(rack)) !== COTTON.name) map.set(growsKey(rack), COTTON.name);
    if (at === undefined) map.delete(key);
    else map.set(key, at);
  });
}

/** Or food does again, sown at that time. */
export function noteFood(rack: string, at: number): void {
  const [map, plants] = [ensureMap(), plantsOf(rack)];
  map.doc!.transact(() => {
    map.set(growsKey(rack), 'food');
    map.delete(`${plants}:${COTTON.name}`);
    noteShelves(rack, Object.fromEntries(SHELVES.map(({ name }) => [name, at])));
  });
}

/** What stood in a layout before a change and after it, and which pieces were
 *  written: what takes water and came is empty, and what went leaves its water.
 *  Part of the change's own transaction (furnitureDoc.ts). */
export function notePools(doc: Y.Doc, before: ReadonlyMap<string, FurnitureKind>, after: ReadonlyMap<string, FurnitureKind>, written: Iterable<string>, now = Date.now()): void {
  const map = doc.getMap('water');
  for (const [id, kind] of before) {
    if (after.get(id) === kind || fills(kind) === 0) continue;
    if (map.has(`pool:${id}`)) map.delete(`pool:${id}`);
    else map.set(`was:${id}`, fills(kind));
  }
  // One moved while somebody else takes it out stays, and so does this.
  for (const id of written) if (before.get(id) === after.get(id) && map.has(`pool:${id}`)) map.set(`pool:${id}`, map.get(`pool:${id}`));
  for (const [id, kind] of after) if (before.get(id) !== kind && fills(kind) > 0) map.set(`pool:${id}`, now);
}
