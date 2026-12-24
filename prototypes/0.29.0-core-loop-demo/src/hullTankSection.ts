/**
 * 🛢️ FUEL TANKS OUTSIDE, on a door's panel (hullFittingSection.ts): how thick
 * and how long the tanks are to be, and what those that are there hold.
 */

import { FittingSection, sectionHtml, type FittingSectionDeps } from './hullFittingSection';
import type { HullFitting, HullPlan } from './hullFitting';
import { startTanks, startTanksOff } from './hullJob';
import type { OctagonProfile } from './hullSection';
import {
  TANK_ACROSS, TANK_LONG_MIN, TANK_LONG_STEP, longestIn, tankCount, tankHolds, tankSizeText, tanksReach, thickestOn, type HullTank,
  type TankSize,
} from './hullTank';
import { fuelText } from './moduleBuildPanel';
import { onSizePress, paintMetres, sizeControl } from './sizeControl';

export const TANK_SECTION_HTML = sectionHtml('tank', '🛢️ FUEL TANKS OUTSIDE', `<div style="display:flex; align-items:center; gap:4px; font-size:10px;">
              ${sizeControl('thick', 'THICK', 'How thick the tanks to be built are, half as thick as the module at most.')}
              <span style="flex:1;"></span>
              ${sizeControl('tank', 'LONG', 'How long the tanks to be built are, never longer than the module.')}
            </div>`);

/** The longest tank this module has the room for along any side; the shortest
 *  there is, where it has none for any. */
const longestOn = ({ run }: HullPlan): number => Math.max(TANK_LONG_MIN, longestIn(run[1] - run[0]));

export class TankSection extends FittingSection<TankSize> {
  private size: { across: number; long?: number } = { across: 3 };

  constructor(deps: FittingSectionDeps) {
    super('tank', deps);
  }

  protected sizeOn(plan: HullPlan): TankSize {
    return { across: Math.min(this.size.across, thickestOn(plan.profile)), long: Math.min(this.size.long ?? Infinity, longestOn(plan)) };
  }

  protected unpick(): void {
    this.size = { across: 3 };
  }

  protected paintSizes(plan: HullPlan, { across, long }: TankSize): void {
    paintMetres('thick', across, TANK_ACROSS[0], thickestOn(plan.profile));
    paintMetres('tank', long, TANK_LONG_MIN, longestOn(plan));
  }

  protected wireSizes(): void {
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
    return `FOR ${fuelText((there as HullTank[]).reduce((sum, tank) => sum + tankHolds(tank), 0)).toUpperCase()}`;
  }

  protected count(of: readonly HullFitting[]): string {
    return tankCount(of.length);
  }

  protected tell(one: HullFitting, short: boolean): string {
    const tank = one as HullTank;
    return `a tank ${tankSizeText(tank)}${short ? '' : `, for ${fuelText(tankHolds(tank))}`}`;
  }

  protected reach(profile: OctagonProfile): number {
    return tanksReach(profile);
  }
}
