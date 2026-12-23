/**
 * ⛏️ Ore — what players dig out of the Silent Ring's rocks (ringRocks.ts),
 * carry in their pack (orePack.ts) and make building materials from
 * (workshop.ts).
 *
 * Kept apart from the building materials themselves (moduleBuild.ts): those
 * are counted in a room's own records, whose reader refuses a kind it does not
 * know, so a new kind there would hide a room's stock from older games.
 *
 * Pure: no DOM, no docs.
 */

export type OreKind = 'iron' | 'silica';

/** A count of each ore. */
export type OreCount = Record<OreKind, number>;

export interface OreInfo {
  kind: OreKind;
  name: string;
  /** Its seams and crystals, and its name on a screen. */
  color: number;
  css: string;
}

export const ORES: readonly OreInfo[] = [
  { kind: 'iron', name: 'iron ore', color: 0xff7a2e, css: '#ff9a52' },
  { kind: 'silica', name: 'silica', color: 0x9fe8ff, css: '#aeeaff' },
];

export function oreInfo(kind: OreKind): OreInfo {
  return ORES.find((o) => o.kind === kind)!;
}

export function noOre(): OreCount {
  return { iron: 0, silica: 0 };
}

export function oreTotal(ore: OreCount): number {
  return ORES.reduce((sum, o) => sum + ore[o.kind], 0);
}

/** "12 iron ore and 3 silica"; '' for none at all. */
export function oreList(ore: OreCount): string {
  return ORES.filter((o) => ore[o.kind] > 0).map((o) => `${ore[o.kind]} ${o.name}`).join(' and ');
}
