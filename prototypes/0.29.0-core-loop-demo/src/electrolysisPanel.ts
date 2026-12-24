/**
 * 🫧 An electrolysis machine in words: what its panel says of the fuel it makes
 * of ice (electrolysisUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by electrolysisPanel.test.ts.
 */

import { whereToDig } from './digSites';
import { FUEL_PER_ICE, iceThatFits, refuelsTo } from './iceFuel';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelLine, panelTitle } from './machinePanel';

export interface ElectrolysisState {
  /** What is in the module's tanks, and what they hold: 0 without a tank. */
  fuel: number;
  capacity: number;
  /** The ice in the player's pack. */
  ice: number;
  /** How much ice went in when it was last tried, or why it did not. */
  last: number | string;
}

const units = (n: number): string => Math.floor(n).toLocaleString('en-US');

/** The tanks, and the button for the ice in the pack. */
function tanks({ fuel, capacity, ice, last }: ElectrolysisState, now: number): string {
  const free = refuelsTo(capacity, now);
  const fits = iceThatFits(fuel, capacity);
  const put = Math.min(fits, ice);
  return [
    panelBar('FUEL', `${units(fuel)} of ${units(capacity)}`, fuel / capacity, '#5BA3E0'),
    ...(typeof last === 'string' ? [panelLine(last, PANEL_BAD)] : last > 0 ? [panelLine(`${last} ice went in: ${units(last * FUEL_PER_ICE)} fuel.`, PANEL_GOOD)] : []),
    ...(fits === 0
      ? [panelLine(fuel >= capacity ? 'The tanks are full.' : 'The tanks have no room for another ice.')]
      : [
        ...(fuel < free ? [panelLine(free < capacity ? `REFUEL at the helm first: it is free up to ${free}.` : 'REFUEL at the helm fills the tanks for free.')] : []),
        put > 0
          ? panelButton(`PUT IN ${put} ICE FOR ${units(put * FUEL_PER_ICE)} FUEL`)
          : panelLine(`${units(fits)} ice would fill the tanks. It is dug ${whereToDig('ice')}. Bring it here in your pack.`),
      ]),
  ].join('');
}

/** All of it. */
export function electrolysisPanelHtml(state: ElectrolysisState, now: number): string {
  return [
    panelTitle('🫧 ELECTROLYSIS MACHINE'),
    panelLine(`It splits the water of ice into hydrogen and oxygen, which together are rocket fuel: ${FUEL_PER_ICE} out of each ice.`, PANEL_GOOD),
    state.capacity > 0 ? tanks(state, now) : panelLine('There is no fuel tank in this module for it to fill.'),
    panelLine('It makes air too, with an air scrubber on the station, and keeps hydrogen for a fuel cell while there is power to spare.'),
  ].join('');
}
