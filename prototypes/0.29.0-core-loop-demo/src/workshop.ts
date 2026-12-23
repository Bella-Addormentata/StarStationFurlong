/**
 * 🏭 The workshop: what ore is made into (workshopSession.ts is the machine a
 * player uses, orePack.ts the ore they bring).
 *
 * It makes building materials out of the ore in a player's own pack and puts
 * them with the room's (moduleBuildDoc.ts), where the construction robots take
 * them from. Hull plates and copper pipes need ore nobody can dig yet.
 *
 * Pure: no DOM, no docs. Pinned by workshop.test.ts.
 */

import { ORES } from './ore';
import type { OreCount } from './ore';
import { noMaterials } from './moduleBuild';
import type { MaterialKind, Materials } from './moduleBuild';

export interface Recipe {
  makes: MaterialKind;
  /** The ore one of them takes. */
  needs: OreCount;
}

export const RECIPES: readonly Recipe[] = [
  { makes: 'beam', needs: { iron: 2, silica: 0 } },
  { makes: 'insulation', needs: { iron: 0, silica: 3 } },
];

/** How many of a recipe this ore makes. */
export function canMake(recipe: Recipe, ore: OreCount): number {
  return Math.min(...ORES.filter(({ kind }) => recipe.needs[kind] > 0).map(({ kind }) => Math.floor(ore[kind] / recipe.needs[kind])));
}

/** `n` of a recipe: the ore it takes and what comes out. */
export function batch(recipe: Recipe, n: number): { takes: OreCount; makes: Materials } {
  return {
    takes: { iron: recipe.needs.iron * n, silica: recipe.needs.silica * n },
    makes: { ...noMaterials(), [recipe.makes]: n },
  };
}
