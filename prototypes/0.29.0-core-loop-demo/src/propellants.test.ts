/** ⚗️ What tanks for hydrogen, for oxygen and for both are good for together. */
import { describe, expect, it } from 'vitest';
import { apartIn, capacityOf, fuelRoomText, holding, lesser, ofEach, roomParts, type Tank, type TankKind } from './propellants';

const tank = (kind: TankKind, holds: number): Tank => ({ kind, holds });
const [FUEL, HYDROGEN, OXYGEN] = [tank('fuel', 2400), tank('hydrogen', 4800), tank('oxygen', 9600)];

describe('tanks', () => {
  it('are good for as much fuel as there is room for both', () => {
    expect([[], [FUEL], [HYDROGEN], [OXYGEN, OXYGEN]].map(capacityOf)).toEqual([0, 2400, 0, 0]);
    expect(capacityOf([FUEL, HYDROGEN])).toBe(2400);
    expect(capacityOf([HYDROGEN, FUEL, OXYGEN])).toBe(2400 + 4800);
    // The three of them hold as much as four fuel tanks of their size.
    expect(capacityOf([HYDROGEN, OXYGEN, HYDROGEN])).toBe(4 * FUEL.holds);
  });

  it('hold what each kind of them holds', () => {
    const tanks = [HYDROGEN, FUEL, OXYGEN, HYDROGEN];
    expect((['fuel', 'hydrogen', 'oxygen'] as const).map((kind) => holding(tanks, kind))).toEqual([2400, 9600, 9600]);
    expect([apartIn(tanks), apartIn([FUEL])]).toEqual([{ hydrogen: 9600, oxygen: 9600 }, { hydrogen: 0, oxygen: 0 }]);
    expect(lesser(ofEach((one) => (one === 'oxygen' ? 5 : 7)))).toBe(5);
  });
});

describe('what is said of them', () => {
  it('has each kind for itself, fuel first', () => {
    expect(roomParts([FUEL])).toEqual(['2,400 units of fuel']);
    expect(roomParts([OXYGEN, HYDROGEN])).toEqual(['4,800 units of hydrogen', '9,600 of oxygen']);
    expect(roomParts([OXYGEN, HYDROGEN, FUEL, FUEL])).toEqual(['4,800 units of fuel', '4,800 of hydrogen', '9,600 of oxygen']);
    expect(roomParts([])).toEqual([]);
  });

  it('or how much an engine has of them, and what is of no use to it', () => {
    expect(fuelRoomText([FUEL])).toBe('room for 2,400 units of fuel in all');
    expect(fuelRoomText([FUEL, HYDROGEN])).toBe('room for 2,400 units of fuel in all, and for 4,800 of hydrogen with no oxygen to burn it with');
    expect(fuelRoomText([HYDROGEN, OXYGEN])).toBe('room for 4,800 units of fuel in all, and for 4,800 of oxygen with no hydrogen to burn it with');
    expect(fuelRoomText([HYDROGEN, OXYGEN, HYDROGEN])).toBe('room for 9,600 units of fuel in all');
  });
});
