/**
 * ⚗️ Hydrogen and oxygen, the two that fuel is made up of.
 *
 * Dorkmo's ask (2026-12-24): "We can try putting hydrogen and oxygen in separate
 * tanks, we might want to develope more specialized uses for each individually
 * in the future".
 *
 * An engine burns as much of one as of the other: a unit of fuel is a unit of
 * each, and a ship flies as far as the one it has less of takes it. The small
 * tanks and the fuel tanks hold both. A tank outside can be for one of them
 * alone (hullTank.ts). How much there is of each is in shipDoc.ts.
 *
 * Pure, and it imports nothing. Pinned by propellants.test.ts.
 */

export type Propellant = 'hydrogen' | 'oxygen';

export const PROPELLANTS: readonly Propellant[] = ['hydrogen', 'oxygen'];

/** A figure for each of the two. */
export type OfEach = Record<Propellant, number>;

export const ofEach = (of: (one: Propellant) => number): OfEach => ({ hydrogen: of('hydrogen'), oxygen: of('oxygen') });

/** How much that is of both, as fuel. */
export const lesser = ({ hydrogen, oxygen }: OfEach): number => Math.min(hydrogen, oxygen);

// ── Tanks ────────────────────────────────────────────────────────────────────

/** What a tank is for: fuel, which is both at once, or one of the two alone. */
export type TankKind = 'fuel' | Propellant;

export interface Tank {
  kind: TankKind;
  holds: number;
}

/** The color of its foil (moduleBuildPaint.ts), and wherever it is told from the
 *  others by one. */
export const TANK_COLOR: Record<TankKind, string> = { fuel: '#c99538', hydrogen: '#aeb7bf', oxygen: '#5a93c4' };

/** What those of a kind hold. */
export const holding = (tanks: readonly Tank[], kind: TankKind): number => tanks.reduce((sum, t) => (t.kind === kind ? sum + t.holds : sum), 0);

/** What those hold that are for one of the two alone. */
export const apartIn = (tanks: readonly Tank[]): OfEach => ofEach((one) => holding(tanks, one));

/** What these are good for as fuel: those for both, and of the others as much
 *  as there is room for the other one too. */
export const capacityOf = (tanks: readonly Tank[]): number => holding(tanks, 'fuel') + lesser(apartIn(tanks));

/** What there is of one of the two, and the room for it, in the tanks for both
 *  as well. */
export interface PropellantGauge {
  one: Propellant;
  level: number;
  holds: number;
}

/** "2,400 units of fuel", "600 units of fuel, 1,200 of hydrogen and 2,400 of
 *  oxygen": what the tanks hold, each kind of them for itself. */
export function roomText(tanks: readonly Tank[]): string {
  const parts = (['fuel', ...PROPELLANTS] as const).filter((kind) => tanks.some((t) => t.kind === kind))
    .map((kind, i) => `${holding(tanks, kind).toLocaleString('en-US')} ${i === 0 ? 'units ' : ''}of ${kind}`);
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** "room for 9,700 units of fuel in all", "room for 100 units of fuel in all,
 *  and for 9,600 of hydrogen with no oxygen to burn it with": what they are good
 *  for together. */
export function fuelRoomText(tanks: readonly Tank[]): string {
  const apart = apartIn(tanks);
  const [less, more] = apart.hydrogen < apart.oxygen ? ['hydrogen', 'oxygen'] as const : ['oxygen', 'hydrogen'] as const;
  const over = apart[more] - apart[less];
  return `room for ${capacityOf(tanks).toLocaleString('en-US')} units of fuel in all${
    over > 0 ? `, and for ${over.toLocaleString('en-US')} of ${more} with no ${less} to burn it with` : ''}`;
}
