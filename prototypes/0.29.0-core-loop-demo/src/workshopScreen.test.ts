// workshopScreen.ts tests: the buttons, where they are and how the keys move.

import { describe, expect, it } from 'vitest';
import { SCREEN_H, SCREEN_W } from './machineScreen';
import { workshopButtonAt, workshopButtons, workshopNav } from './workshopScreen';

const pack = { iron: 7, silica: 3 };

describe("the workshop's screen", () => {
  it('offers one of each, or all the pack makes', () => {
    expect(workshopButtons(pack).map((b) => [b.act, b.label, b.makes])).toEqual([
      ['beam:one', 'MAKE 1', 1], ['beam:all', 'MAKE 3', 3], ['insulation:one', 'MAKE 1', 1], ['insulation:all', 'MAKE 1', 1],
    ]);
    expect(workshopButtons({ iron: 1, silica: 0 }).every((b) => b.makes === 0)).toBe(true);
  });

  it('has its buttons on the screen, none over another, each found where it is', () => {
    const buttons = workshopButtons(pack);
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

  it('takes the arrow keys between the buttons that can be pressed', () => {
    const buttons = workshopButtons(pack);
    expect(workshopNav(buttons, null, 'down')).toBe('beam:one');
    expect(workshopNav(buttons, 'beam:one', 'right')).toBe('beam:all');
    expect(workshopNav(buttons, 'beam:all', 'down')).toBe('insulation:all');
    expect(workshopNav(buttons, 'insulation:all', 'left')).toBe('insulation:one');
    expect(workshopNav(buttons, 'insulation:one', 'up')).toBe('beam:one');
    expect(workshopNav(buttons, 'beam:one', 'up')).toBe('beam:one');
    const noBeams = workshopButtons({ iron: 1, silica: 9 });
    expect(workshopNav(noBeams, null, 'right')).toBe('insulation:one');
    expect(workshopNav(noBeams, 'insulation:one', 'up')).toBe('insulation:one');
    expect(workshopNav(workshopButtons({ iron: 0, silica: 0 }), null, 'right')).toBeNull();
  });
});
