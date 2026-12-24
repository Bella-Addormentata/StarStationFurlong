/**
 * 🫧 An electrolysis machine in words: what its panel says of the fuel it makes
 * of ice (electrolysisUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by electrolysisPanel.test.ts.
 */

import { whereToDig } from './digSites';
import { FUEL_PER_ICE, iceThatFits, refuelsTo } from './iceFuel';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelLine, panelTitle } from './machinePanel';
import { TANK_COLOR, type PropellantGauge } from './propellants';

export interface ElectrolysisState {
  /** What is in the module's tanks, and what they hold: 0 without a tank. */
  fuel: number;
  capacity: number;
  /** ⚗️ The same of hydrogen and of oxygen, where a tank is for one alone. */
  propellants?: readonly PropellantGauge[];
  /** The ice in the player's pack. */
  ice: number;
  /** How much ice went in when it was last tried, or why it did not. */
  last: number | string;
}

const units = (n: number): string => Math.floor(n).toLocaleString('en-US');

/** Why no ice goes in: ⚗️ as much of one comes out of it as of the other. */
function fullText({ fuel, capacity, propellants = [] }: ElectrolysisState): string {
  if (fuel < capacity) return 'The tanks have no room for another ice.';
  const full = propellants.filter(({ level, holds }) => level >= holds);
  return full.length === 1 ? `There is no more room for ${full[0].one}, and as much of it comes out of ice as of the other.` : 'The tanks are full.';
}

/** The tanks, and the button for the ice in the pack. */
function tanks(state: ElectrolysisState, now: number): string {
  const { fuel, capacity, propellants = [], ice, last } = state;
  const free = refuelsTo(capacity, now);
  const fits = iceThatFits(fuel, capacity);
  const put = Math.min(fits, ice);
  // ⚗️ It is fuel that there is room for. Of what there is more of already, the
  // tanks may not hold as much again.
  const over = propellants.find(({ level, holds }) => level + put * FUEL_PER_ICE > holds);
  return [
    panelBar('FUEL', `${units(fuel)} of ${units(capacity)}`, fuel / capacity, TANK_COLOR.fuel),
    ...propellants.map(({ one, level, holds }) => panelBar(one.toUpperCase(), `${units(level)} of ${units(holds)}`, level / holds, TANK_COLOR[one])),
    ...(typeof last === 'string' ? [panelLine(last, PANEL_BAD)] : last > 0 ? [panelLine(`${last} ice went in: ${units(last * FUEL_PER_ICE)} fuel.`, PANEL_GOOD)] : []),
    ...(fits === 0
      ? [panelLine(fullText(state))]
      : [
        ...(fuel < free ? [panelLine(free < capacity ? `REFUEL at the helm first: it is free up to ${free}.` : 'REFUEL at the helm fills the tanks for free.')] : []),
        ...(over ? [panelLine(`There is not that much room for ${over.one}: the rest of it goes out into space.`)] : []),
        put > 0
          ? panelButton(`PUT IN ${put} ICE FOR ${units(put * FUEL_PER_ICE)} FUEL`)
          : panelLine(`${units(fits)} ice would fill the tanks. It is dug ${whereToDig('ice')}. Bring it here in your pack.`),
      ]),
  ].join('');
}

/** ⚗️ There is no tank at all, or none for one of the two. */
function noTank(propellants: readonly PropellantGauge[] = []): string {
  const none = propellants.find(({ holds }) => holds === 0);
  return none ? `There is no tank for ${none.one} in this module, and as much of it comes out of ice as of the other.` : 'There is no fuel tank in this module for it to fill.';
}

/** All of it. */
export function electrolysisPanelHtml(state: ElectrolysisState, now: number): string {
  return [
    panelTitle('🫧 ELECTROLYSIS MACHINE'),
    panelLine(`It splits the water of ice into hydrogen and oxygen, which together are rocket fuel: ${FUEL_PER_ICE} out of each ice.`, PANEL_GOOD),
    state.capacity > 0 ? tanks(state, now) : panelLine(noTank(state.propellants)),
    panelLine('It makes air too, with an air scrubber on the station, and keeps hydrogen for a fuel cell while there is power to spare.'),
  ].join('');
}
