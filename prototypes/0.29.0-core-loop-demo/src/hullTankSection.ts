/**
 * 🛢️ TANKS OUTSIDE, on a door's panel (hullFittingSection.ts): what the tanks
 * are to be for, how thick and how long, and what those that are there hold.
 */

import { FittingSection, kindsHtml, onKindPress, paintKinds, say, sectionHtml, type FittingSectionDeps, type Kinds } from './hullFittingSection';
import { aFitting, holdText, listed, type HullFitting, type HullPlan } from './hullFitting';
import { startTanks, startTanksOff } from './hullJob';
import {
  APART, TANK_ACROSS, TANK_LONG_MIN, TANK_LONG_STEP, engineTanks, longestIn, tankCounts, tankKind, tankSizeText, tanksReach, thickestOn,
  type HullTank, type HullTankKind, type TankSize,
} from './hullTank';
import { fuelRoomText } from './propellants';
import { smallTanks } from './shipTanks';
import { onSizePress, paintMetres, sizeControl } from './sizeControl';

const KINDS: Kinds<HullTankKind> = [
  ['fuel', 'FUEL', 'Tanks with hydrogen and oxygen in them, all that an engine needs.'],
  ['hydrogen', 'HYDROGEN', 'Tanks for hydrogen alone. An engine needs oxygen with it.'],
  ['oxygen', 'OXYGEN', 'Tanks for oxygen alone. An engine needs hydrogen with it.'],
  ['water', 'WATER', 'Tanks for the water that ice melts to.'],
  ['co2', 'CO₂', 'Tanks for the CO₂ that an air scrubber takes out of the air.'],
];

/** What there is to say of each kind, for one who picks. */
const ABOUT: Record<HullTankKind, string> = {
  fuel: 'A fuel tank has hydrogen and oxygen in it, all that an engine burns.',
  hydrogen: `For hydrogen alone, ${APART.hydrogen} times as much as a fuel tank has room for. An engine burns as much oxygen: two of these go with one oxygen tank of their size.`,
  oxygen: `For oxygen alone, ${APART.oxygen} times as much as a fuel tank has room for. An engine burns as much hydrogen: one of these goes with two hydrogen tanks of its size.`,
  water: 'For water: ice melts into it at the wall computer. It waits there for a pool, a hot tub or a plant rack, or an electrolysis machine makes fuel of it. It can be taken out as ice again, so a ship with one brings home more than fits in a pack.',
  co2: 'For CO₂: an air scrubber fills it with what the players on the station breathe out, and the crops of a plant rack ripen sooner with it.',
};

export const TANK_SECTION_HTML = sectionHtml('tank', '🛢️ TANKS OUTSIDE', `${kindsHtml('tank', KINDS)}
            <div id="docking-tanks-about"></div>
            <div style="display:flex; align-items:center; gap:4px; font-size:10px;">
              ${sizeControl('thick', 'THICK', 'How thick the tanks to be built are, half as thick as the module at most.')}
              <span style="flex:1;"></span>
              ${sizeControl('tank', 'LONG', 'How long the tanks to be built are, never longer than the module.')}
            </div>`);

/** The longest tank this module has the room for along any side; the shortest
 *  there is, where it has none for any. */
const longestOn = ({ run }: HullPlan): number => Math.max(TANK_LONG_MIN, longestIn(run[1] - run[0]));

export class TankSection extends FittingSection<TankSize> {
  private kind: HullTankKind = 'fuel';
  private size: { across: number; long?: number } = { across: 3 };

  constructor(deps: FittingSectionDeps) {
    super('tank', deps);
  }

  protected sizeOn(plan: HullPlan): TankSize {
    const { kind, size } = this;
    return {
      across: Math.min(size.across, thickestOn(plan.profile)), long: Math.min(size.long ?? Infinity, longestOn(plan)), ...(kind !== 'fuel' && { kind }),
    };
  }

  protected unpick(): void {
    this.kind = 'fuel';
    this.size = { across: 3 };
  }

  protected paintSizes(plan: HullPlan, size: TankSize): void {
    paintMetres('thick', size.across, TANK_ACROSS[0], thickestOn(plan.profile));
    paintMetres('tank', size.long, TANK_LONG_MIN, longestOn(plan));
    paintKinds('tank', KINDS, tankKind(size));
    say('docking-tanks-about', ABOUT[tankKind(size)]);
  }

  protected wireSizes(): void {
    onKindPress('tank', KINDS, (kind) => {
      this.kind = kind;
      this.repaint();
    });
    onSizePress('thick', (by) => {
      const across = TANK_ACROSS[TANK_ACROSS.indexOf(this.read?.size.across ?? 0) + by];
      if (across) this.size.across = across;
      this.repaint();
    });
    onSizePress('tank', (by) => {
      if (this.read) this.size.long = this.read.size.long + by * TANK_LONG_STEP;
      this.repaint();
    });
  }

  protected startUp(roomId: string, sides: Parameters<typeof startTanks>[1], size: TankSize): string | null {
    return startTanks(roomId, sides, size);
  }

  protected startOff(roomId: string, sides: Parameters<typeof startTanksOff>[1]): string | null {
    return startTanksOff(roomId, sides);
  }

  protected tally(there: readonly HullFitting[]): string {
    return `FOR ${holdText(there as HullTank[]).toUpperCase()}`;
  }

  protected count(of: readonly HullFitting[]): string {
    return listed(tankCounts(of as HullTank[]));
  }

  protected tell(one: HullFitting, short: boolean): string {
    const tank = one as HullTank;
    return `${aFitting(tank)} ${tankSizeText(tank)}${short ? '' : `, for ${holdText([tank])}`}`;
  }

  /** ⚗️ How much of it an engine has a use for, where some are for one of the
   *  two alone. */
  protected inAll(of: readonly HullFitting[], change: readonly HullFitting[]): string {
    const tanks = engineTanks(of as HullTank[]);
    if (tanks.every(({ kind }) => kind === 'fuel') || engineTanks(change as HullTank[]).length === 0) return '';
    return `The module then has ${fuelRoomText([...smallTanks(), ...tanks])}.`;
  }

  protected reach({ profile }: HullPlan): number {
    return tanksReach(profile);
  }
}
