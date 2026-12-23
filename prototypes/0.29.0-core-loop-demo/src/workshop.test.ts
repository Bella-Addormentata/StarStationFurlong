// workshop.ts tests: what ore makes.

import { describe, expect, it } from 'vitest';
import { noMaterials } from './moduleBuild';
import { oreOf } from './ore';
import { RECIPES, batch, canMake } from './workshop';

const [beam, blanket, pipe] = RECIPES;

describe('the workshop', () => {
  it('makes a steel beam of 2 iron ore, an insulation blanket of 3 silica and a copper pipe of 2 copper ore', () => {
    expect(batch(beam, 1)).toEqual({ takes: oreOf({ iron: 2 }), makes: { ...noMaterials(), beam: 1 } });
    expect(batch(blanket, 4)).toEqual({ takes: oreOf({ silica: 12 }), makes: { ...noMaterials(), insulation: 4 } });
    expect(batch(pipe, 16)).toEqual({ takes: oreOf({ copper: 32 }), makes: { ...noMaterials(), copper: 16 } });
  });

  it('makes whole ones only, of the ore they take', () => {
    expect(canMake(beam, oreOf({ iron: 7 }))).toBe(3);
    expect(canMake(beam, oreOf({ iron: 1, silica: 50 }))).toBe(0);
    expect(canMake(blanket, oreOf({ iron: 50, silica: 8 }))).toBe(2);
    expect(canMake(pipe, oreOf({ iron: 9, silica: 9, copper: 1 }))).toBe(0);
  });
});
