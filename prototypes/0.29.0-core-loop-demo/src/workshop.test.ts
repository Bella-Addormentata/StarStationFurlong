// workshop.ts tests: what ore makes.

import { describe, expect, it } from 'vitest';
import { noMaterials } from './moduleBuild';
import { RECIPES, batch, canMake } from './workshop';

const [beam, blanket] = RECIPES;

describe('the workshop', () => {
  it('makes a steel beam of 2 iron ore and an insulation blanket of 3 silica', () => {
    expect(batch(beam, 1)).toEqual({ takes: { iron: 2, silica: 0 }, makes: { ...noMaterials(), beam: 1 } });
    expect(batch(blanket, 4)).toEqual({ takes: { iron: 0, silica: 12 }, makes: { ...noMaterials(), insulation: 4 } });
  });

  it('makes whole ones only, of the ore they take', () => {
    expect(canMake(beam, { iron: 7, silica: 0 })).toBe(3);
    expect(canMake(beam, { iron: 1, silica: 50 })).toBe(0);
    expect(canMake(blanket, { iron: 50, silica: 8 })).toBe(2);
  });
});
