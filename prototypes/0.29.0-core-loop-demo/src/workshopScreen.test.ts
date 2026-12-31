// workshopScreen.ts tests: the buttons, where they are and how the keys move.

import { describe, expect, it } from 'vitest';
import { SCREEN_H, SCREEN_W } from './machineScreen';
import { noOre, oreOf } from './ore';
import { oreTotal } from './ore';
import { BEGINNER, canMakeWith, footButtons, workshopButtonAt, workshopButtons as buttonsFor, workshopNav } from './workshopScreen';
import { RECIPES } from './workshop';

const pack = oreOf({ iron: 7, silica: 3, copper: 5 });
const workshopButtons = (ore: typeof pack, metal = BEGINNER) => buttonsFor(ore, metal);

describe("the workshop's screen", () => {
  it('offers one of each, or all the pack makes', () => {
    expect(workshopButtons(pack).map((b) => [b.act, b.label, b.makes])).toEqual([
      ['beam:one', 'MAKE 1', 1], ['beam:all', 'MAKE 3', 3], ['insulation:one', 'MAKE 1', 1], ['insulation:all', 'MAKE 1', 1],
      ['copper:one', 'MAKE 1', 1], ['copper:all', 'MAKE 2', 2], ['plate:one', 'MAKE 1', 0], ['plate:all', 'MAKE ALL', 0],
    ]);
    expect(workshopButtons(oreOf({ iron: 1 })).every((b) => b.makes === 0)).toBe(true);
  });

  it('📈 has more made of the same ore by who is good at it', () => {
    const [beam] = RECIPES;
    const iron = oreOf({ iron: 20 });
    expect(oreTotal(iron)).toBe(20);
    expect([0, 50, 100].map((level) => canMakeWith(beam, iron, { level, saved: 0 }))).toEqual([10, 11, 12]);
    // What was saved up before counts, and brings one that costs no ore at all, if there is any to begin with.
    expect([canMakeWith(beam, oreOf({ iron: 2 }), { level: 50, saved: 0.9 }), canMakeWith(beam, oreOf({ iron: 1 }), { level: 100, saved: 0.9 })]).toEqual([2, 0]);
    expect(workshopButtons(iron, { level: 100, saved: 0 }).slice(0, 2).map(({ label }) => label)).toEqual(['MAKE 1', 'MAKE 12']);
  });

  it('has its buttons on the screen, none over another, each found where it is', () => {
    const buttons = [...workshopButtons(pack), ...footButtons('crate')];
    for (const [i, b] of buttons.entries()) {
      expect(b.x).toBeGreaterThan(0);
      expect(b.y).toBeGreaterThan(0);
      expect(b.x + b.w).toBeLessThan(SCREEN_W);
      expect(b.y + b.h).toBeLessThan(SCREEN_H);
      expect(workshopButtonAt(buttons, b.x + b.w / 2, b.y + b.h / 2)).toBe(b);
      for (const o of buttons.slice(i + 1)) {
        expect(o.x >= b.x + b.w || b.x >= o.x + o.w || o.y >= b.y + b.h || b.y >= o.y + o.h).toBe(true);
      }
    }
    expect(workshopButtonAt(buttons, 5, 5)).toBeNull();
  });

  it('🛠️ says along its foot where that goes, and what else is made there', () => {
    expect([footButtons('room'), footButtons('crate')].map((all) => all.map(({ act, label }) => [act, label]))).toEqual([
      [['to', 'INTO: THIS ROOM’S STOCK'], ['bench', 'METAL BLOCKS, WORKBENCH']], [['to', 'INTO: YOUR OWN CRATE'], ['bench', 'METAL BLOCKS, WORKBENCH']],
    ]);
  });

  it('takes the arrow keys between the buttons that can be pressed', () => {
    const buttons = workshopButtons(pack);
    expect(workshopNav(buttons, null, 'down')).toBe('beam:one');
    expect(workshopNav(buttons, 'beam:one', 'right')).toBe('beam:all');
    expect(workshopNav(buttons, 'beam:all', 'down')).toBe('insulation:all');
    expect(workshopNav(buttons, 'insulation:all', 'down')).toBe('copper:all');
    // Past the plates, which the pack has no ore for.
    expect(workshopNav(buttons, 'copper:all', 'down')).toBe('copper:all');
    expect(workshopNav(buttons, 'insulation:all', 'left')).toBe('insulation:one');
    expect(workshopNav(buttons, 'insulation:one', 'up')).toBe('beam:one');
    expect(workshopNav(buttons, 'beam:one', 'up')).toBe('beam:one');
    // Past what there is no ore for.
    const noBlankets = workshopButtons(oreOf({ iron: 2, copper: 2 }));
    expect(workshopNav(noBlankets, 'beam:all', 'down')).toBe('copper:all');
    expect(workshopNav(noBlankets, 'copper:one', 'up')).toBe('beam:one');
    const noBeams = workshopButtons(oreOf({ iron: 1, silica: 9 }));
    expect(workshopNav(noBeams, null, 'right')).toBe('insulation:one');
    expect(workshopNav(noBeams, 'insulation:one', 'up')).toBe('insulation:one');
    expect(workshopNav(workshopButtons(oreOf({ iron: 2, anorthite: 3 })), 'beam:one', 'down')).toBe('plate:one');
    expect(workshopNav(workshopButtons(noOre()), null, 'right')).toBeNull();
    // 🛠️ And on to those along the foot.
    const all = [...buttons, ...footButtons('room')];
    expect([workshopNav(all, 'copper:all', 'down'), workshopNav(all, 'bench', 'left'), workshopNav(all, 'to', 'right'), workshopNav(all, 'bench', 'up')]).toEqual(['bench', 'to', 'bench', 'copper:one']);
    expect(workshopNav([...workshopButtons(noOre()), ...footButtons('room')], null, 'down')).toBe('to');
  });
});
