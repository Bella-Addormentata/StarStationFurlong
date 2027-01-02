/**
 * ⚡ Power: what a module uses and what it makes.
 *
 * Dorkmo's ask (2026-12-24): "a new system for power usage and generation. A
 * module might have a starting base need for lights and life support. Then
 * machinery and games etc would each add to the usage total. Modules should
 * share across vestibules to other parts of a station or ship. A dock should
 * allow for shore power connections."
 *
 * The numbers are here, in whole watts. Every module needs light and air by its
 * size, and comes with a power cell that makes more than that; what stands in it
 * adds to what it uses, and solar panels outside (hullPanel.ts) to what it
 * makes. How a station's modules share, and what goes over a dock, is in
 * stationPower.ts; powerHere.ts reads the room the player is in. How many players
 * the air is enough for is in air.ts.
 *
 * Pure, and of the game's other files it takes types, air.ts, hydrogen.ts,
 * stationMachines.ts and water.ts only: the station's atlas loads it for the news a module gives of
 * itself. Pinned by power.test.ts.
 */

import { cleanAir, type AirNews } from './air';
import type { RoomDims } from './floorPlanDoc';
import type { FurnitureKind } from './furniture';
import { FUEL_CELL_W, SPLIT_W, TANK_WH } from './hydrogen';
import { machineName, machineOf, slotsFor } from './stationMachines';
import { cleanWater, type WaterNews } from './water';

/** What a module needs for each of its 6 by 6 m tiles before anything stands in
 *  it. */
export const LIGHTS_W = 500;
export const AIR_W = 1000;

/** What a module's own power cell makes for each tile: enough for a room with
 *  the usual things in it, not for one packed with machines. */
export const CELL_W = 4000;

/** What a square metre of solar cells makes, day and night side of an orbit
 *  taken together. */
export const SOLAR_W = 200;

/** What each thing uses, all the time it stands there. A new kind of furniture
 *  has to say, even if it is nothing. */
export const POWER_USE: Record<FurnitureKind, number> = {
  // Lights.
  'lamp-table': 100, 'casino-orb-lamp': 100, 'pendant-lamp': 100, 'paper-lantern': 100, 'skylight': 200,
  'neon-ring': 300, 'chandelier': 500, 'sun-lamp': 1000, 'pergola-roof': 100, 'casino-gold-wall': 200, 'notice-case': 100,
  // Warmth, food and drink.
  'fireplace-wall': 1000, 'bar-corner': 500, 'tiki-back-bar': 300, 'cooler': 100,
  // Screens and computers.
  'wall-computer': 200, 'computer-desk': 400, 'departures-board': 300, 'map-table': 500, 'smart-tv': 300, 'tv-stand': 300,
  'cashier-atm': 300, 'helm-console': 1000, 'faucet-dish': 800,
  // Games.
  'slot-machine': 300, 'coin-pusher': 400, 'arcade-cabinet': 300, 'arcade-cabinet-2p': 400, 'arcade-cabinet-wide': 800,
  'air-hockey-table': 1000, 'alligators-table': 300, 'roulette-table': 500, 'craps-table': 500,
  // Parties.
  'party-speaker': 500, 'dance-floor': 1500,
  // Pumps and heaters.
  'lazy-pool': 2000, 'classic-pool': 2000, 'infinity-pool': 2000, 'hot-tub': 3000, 'classic-hot-tub': 3000,
  'beach-river': 1000, 'beach-sea': 2000,
  // Machinery.
  'clone-vat': 3000, 'quad-vat': 12_000, 'charging-dock': 1500, 'workshop': 5000, 'workbench': 300, 'electronics-bench': 400, 'spinning-machine': 500, 'knitting-machine': 400, 'fabric-cutter': 600, 'lathe': 1200, 'mill': 1000, 'sheet-roller': 900, 'pipe-bender': 700, 'suit-stand': 50, 'airlock-hatch': 300, 'ore-cutter': 8000,
  // Air, with nobody to make it for (air.ts has the rest), and the lights that
  // plants make it by.
  'electrolysis-small': 250, 'electrolysis-machine': 500, 'electrolysis-full': 1000,
  'scrubber-small': 250, 'air-scrubber': 500, 'scrubber-full': 1000, 'plant-rack': 1500,
  // (What it takes for hydrogen is only what is to spare: stationPower.ts.)
  'fuel-cell-small': 0, 'fuel-cell': 0, 'fuel-cell-full': 0,
  // These take none.
  'sofa-back': 0, 'sofa-front': 0, 'armchair-left': 0, 'armchair-right': 0, 'coffee-table-back': 0, 'coffee-table-front': 0,
  'rug-back': 0, 'rug-front': 0, 'cherry-tree': 0, 'blossom-pot': 0, 'smiley-bouquet': 0, 'rose-bouquet': 0, 'purple-bouquet': 0,
  'lavender-bouquet': 0, 'birthday-balloons': 0, 'birthday-balloons-wall': 0, 'corkboard': 0, 'chalkboard': 0, 'storage-trunk': 0, 'bookshelf': 0, 'poster': 0, 'banner': 0, 'guest-book': 0, 'cargo-crate': 0, 'gas-can': 0, 'cargo-rack': 0, 'machine-rack': 0, 'gift-sack': 0, 'paper-plane': 0, 'swap-mat': 0, 'knit-rug': 0, 'sewing-bench': 0, 'pallet-jack': 0,
  'game-table': 0, 'fuel-tank': 0, 'engine-block': 0, 'thruster': 0, 'main-engine': 0, 'vat-site': 0, 'quad-vat-site': 0, 'casino-booth': 0, 'bunk-bed': 0, 'cake-table': 0, 'gift-box': 0,
  'birthday-banner': 0, 'party-standing-table': 0, 'palm-tree': 0, 'parasol': 0, 'sun-lounger': 0, 'surfboard': 0,
  'beach-towel': 0, 'beach-ball': 0, 'beach-crate': 0, 'tiki-torch': 0, 'tiki-bar-counter': 0, 'tiki-bar-stool': 0,
  'pergola-post': 0, 'plank-bridge': 0, 'tiki-parasol': 0, 'beach-raft': 0, 'jungle-plant': 0, 'climbing-rose': 0,
};

// ── What goes on without it ──────────────────────────────────────────────────

/** Dorkmo (2026-12-24), of a station short of power: "Dim the lights and
 *  machines etc stop working." These burn low… */
const LIGHTS: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>([
  'lamp-table', 'casino-orb-lamp', 'pendant-lamp', 'paper-lantern', 'skylight', 'neon-ring', 'chandelier', 'sun-lamp',
  'pergola-roof', 'casino-gold-wall', 'notice-case', 'fireplace-wall',
]);

/** …and these go on, so nobody is stuck in the dark: the computer that says
 *  what is wrong and lets the owner take things out, the robots that put solar
 *  panels up, the tank a player comes back in, a ship's helm, and the cashier
 *  who holds the players' chips. And life support, "which gets first
 *  priority" (Dorkmo 2026-12-24). */
const KEPT_ON: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>([
  'wall-computer', 'charging-dock', 'clone-vat', 'quad-vat', 'helm-console', 'cashier-atm', 'electrolysis-small', 'electrolysis-machine',
  'electrolysis-full', 'scrubber-small', 'air-scrubber', 'scrubber-full', 'plant-rack',
  // 🚪 The air comes back into an airlock without any power, and 👩‍🚀 a suit hangs on its stand.
  'airlock-hatch', 'suit-stand',
]);

/** What becomes of a thing while there is too little power. */
export function whenShort(kind: FurnitureKind): 'on' | 'dim' | 'off' {
  if (!POWER_USE[kind] || KEPT_ON.has(kind)) return 'on';
  return LIGHTS.has(kind) ? 'dim' : 'off';
}

// ── Names ────────────────────────────────────────────────────────────────────

/** The kinds whose id doesn't read as what they are. */
const NAMES: Partial<Record<FurnitureKind, string>> = {
  'lamp-table': 'table lamp', 'casino-orb-lamp': 'orb lamp', 'casino-gold-wall': 'gold wall', 'fireplace-wall': 'fireplace',
  'bar-corner': 'bar', 'tiki-back-bar': 'tiki bar', 'pergola-roof': 'pergola lanterns', 'cashier-atm': 'cashier',
  'smart-tv': 'TV', 'tv-stand': 'TV', 'helm-console': 'helm', 'arcade-cabinet-2p': 'arcade cabinet for 2',
  'arcade-cabinet-wide': 'arcade cabinet for 4', 'charging-dock': 'charging robot', 'classic-pool': 'pool', 'lazy-pool': 'pool',
  'classic-hot-tub': 'hot tub',
};

export function powerName(kind: FurnitureKind): string {
  const machine = machineOf(kind);
  return NAMES[kind] ?? (machine ? machineName(machine) : kind.replace(/-/g, ' '));
}

/** One line of what a module uses or makes. */
export interface PowerLine {
  name: string;
  count: number;
  watts: number;
}

export interface ModulePower {
  uses: PowerLine[];
  makes: PowerLine[];
  use: number;
  make: number;
}

const total = (lines: readonly PowerLine[]): number => lines.reduce((sum, { watts }) => sum + watts, 0);

/** What a module of this size uses and makes, with these things in it and so
 *  many square metres of solar cells outside. */
export function modulePower({ cols, rows }: RoomDims, kinds: readonly FurnitureKind[], solar: number): ModulePower {
  const tiles = cols * rows;
  const things = new Map<string, PowerLine>();
  for (const kind of kinds) {
    const watts = POWER_USE[kind];
    // (A kind only a newer game knows is worth nothing here.)
    if (typeof watts !== 'number' || watts === 0) continue;
    const name = powerName(kind);
    const line = things.get(name) ?? { name, count: 0, watts: 0 };
    things.set(name, { name, count: line.count + 1, watts: line.watts + watts });
  }
  const uses = [
    { name: 'air', count: 1, watts: tiles * AIR_W },
    { name: 'lights', count: 1, watts: tiles * LIGHTS_W },
    ...[...things.values()].sort((a, b) => b.watts - a.watts || a.name.localeCompare(b.name)),
  ];
  const makes = [
    { name: 'power cell', count: 1, watts: tiles * CELL_W },
    ...(solar > 0 ? [{ name: 'solar panels', count: 1, watts: Math.round(solar * SOLAR_W) }] : []),
  ];
  return { uses, makes, use: total(uses), make: total(makes) };
}

// ── 🔋 Hydrogen ──────────────────────────────────────────────────────────────

/** What a module can do with hydrogen, with these things in it. */
export function hydrogenGear(kinds: readonly FurnitureKind[]): Pick<PowerNews, 'fuelCells' | 'split' | 'tank'> {
  const [cells, machines] = [slotsFor('power', kinds), slotsFor('oxygen', kinds)];
  return {
    ...(cells > 0 && { fuelCells: cells * FUEL_CELL_W }),
    ...(machines > 0 && { split: machines * SPLIT_W, tank: machines * TANK_WH }),
  };
}

// ── What a module tells of itself ────────────────────────────────────────────

/** What the rest of the station, and the ships docked at it, hear of a module's
 *  power: its room keeps this in the station atlas (stationAtlas.ts). */
export interface PowerNews {
  use: number;
  make: number;
  /** 🔋 The watts its fuel cells can give, the watts its electrolysis machines
   *  can take for hydrogen, and the watt-hours their tanks hold (hydrogen.ts). */
  fuelCells?: number;
  split?: number;
  tank?: number;
  /** The dock ports (door ids) with their shore power switched off. */
  shoreOff?: string[];
  /** What it has of air, and how many players are in it (air.ts). */
  air?: AirNews;
  /** 🌫️ How much its CO₂ tanks hold, in thousandths of a unit (co2.ts). */
  co2Tank?: number;
  /** 💧 The ice that was brought to it, and its pools (water.ts). */
  water?: WaterNews;
  /** 📦 How many units there are in its crates (crates.ts). */
  crated?: number;
  /** 🧬 How many clone vats stand in it: one serves the whole station (cloneCost.ts). */
  vats?: number;
  /** …and how many of them are quad vats, which take less for each (cloneCost.ts). */
  quads?: number;
  /** When a game inside the module found it so, in ms: of two words on a
   *  module's power the later one counts, whichever way it came round. */
  at?: number;
}

/** The later of two words on one module's power, `a` where neither is. (Of two copies of the
 *  same word, the one that still tells of its vats: v0.60.0 leaves out what it doesn't know as
 *  it passes a word on.) */
export function laterPower(a: PowerNews | undefined, b: PowerNews | undefined): PowerNews | undefined {
  if (!a || !b) return a ?? b;
  const later = (b.at ?? 0) - (a.at ?? 0);
  return later > 0 || (later === 0 && a.vats === undefined && b.vats !== undefined) ? b : a;
}

/** The most one module can use or make: more than any there is. */
const MAX_W = 10_000_000;
const MAX_PORTS = 64;
const MAX_DOOR_ID = 128;

/** (The units in its crates, and its vats, are as whole, and as few.) */
const isWatts = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_W;

/** A module's news as read off the wire, or undefined if it makes no sense. */
export function cleanPower(v: unknown): PowerNews | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { use, make, fuelCells, split, tank, shoreOff, air: said, co2Tank, water: held, crated, vats, quads, at } = v as Partial<PowerNews>;
  if (!isWatts(use) || !isWatts(make)) return undefined;
  const off = Array.isArray(shoreOff)
    ? shoreOff.slice(0, MAX_PORTS).filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= MAX_DOOR_ID)
    : [];
  const air = cleanAir(said);
  const water = cleanWater(held);
  return {
    use, make,
    ...(isWatts(fuelCells) && fuelCells > 0 && { fuelCells }),
    ...(isWatts(split) && split > 0 && { split }),
    ...(isWatts(tank) && tank > 0 && { tank }),
    ...(off.length > 0 && { shoreOff: off }),
    ...(air && { air }),
    ...(isWatts(co2Tank) && co2Tank > 0 && { co2Tank }),
    ...(water && { water }),
    ...(isWatts(crated) && crated > 0 && { crated }),
    ...(isWatts(vats) && vats > 0 && { vats }),
    ...(isWatts(quads) && quads > 0 && { quads }),
    ...(typeof at === 'number' && Number.isFinite(at) && at > 0 && { at }),
  };
}

// ── Words ────────────────────────────────────────────────────────────────────

/** "12.5 kW", "0.3 kW", "33 kW". */
export const kw = (watts: number): string =>
  `${(Math.round(watts / 100) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 })} kW`;

/** "4 × slot machine"; "helm" for one. */
export const lineName = ({ name, count }: Pick<PowerLine, 'name' | 'count'>): string => (count > 1 ? `${count} × ${name}` : name);
