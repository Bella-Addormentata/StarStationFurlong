/**
 * 🫧 An electrolysis machine in words: what its panel says of the fuel it makes
 * of ice, 💧 and of the water in the tanks (electrolysisUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by electrolysisPanel.test.ts.
 */

import { whereToDig } from './digSites';
import { TANK_COLOR } from './hullTank';
import { FUEL_PER_ICE, iceThatFits, refuelsTo } from './iceFuel';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelLine, panelTitle } from './machinePanel';
import type { PropellantGauge } from './propellants';
import type { WaterHere } from './water';
import { elsewhereText } from './waterPanel';

export interface ElectrolysisState {
  /** What is in the module's tanks, and what they hold: 0 without a tank. */
  fuel: number;
  capacity: number;
  /** ⚗️ The same of hydrogen and of oxygen, where a tank is for one alone. */
  propellants?: readonly PropellantGauge[];
  /** The ice in the player's pack. */
  ice: number;
  /** 💧 The water that no pool needs, and whether the player may make fuel of it. */
  water?: Pick<WaterHere, 'left' | 'tanks' | 'own' | 'elsewhere'> & { may: boolean };
  /** How much ice went in when it was last tried, or why it did not. */
  last: number | string;
  /** 🗄️ Does it stand in a rack? */
  inRack?: boolean;
}

const units = (n: number): string => Math.floor(n).toLocaleString('en-US');

/** Why no ice goes in: ⚗️ as much of one comes out of it as of the other. */
function fullText({ fuel, capacity, propellants = [] }: ElectrolysisState): string {
  if (fuel < capacity) return 'The tanks have no room for another ice.';
  const full = propellants.filter(({ level, holds }) => level >= holds);
  return full.length === 1 ? `There is no more room for ${full[0].one}, and as much of it comes out of ice as of the other.` : 'The tanks are full.';
}

const NO_WATER = { left: 0, tanks: 0, own: 0, elsewhere: [], may: false };

/** The tanks, and the buttons for the ice in the pack and the water. */
function tanks(state: ElectrolysisState, now: number): string {
  const { fuel, capacity, propellants = [], ice, water = NO_WATER, last } = state;
  const free = refuelsTo(capacity, now);
  const fits = iceThatFits(fuel, capacity);
  const put = Math.min(fits, ice);
  const split = water.may ? Math.min(fits, water.own) : 0;
  const not = water.may ? elsewhereText(water) : water.left > 0 ? 'Fuel out of the water there is here is for those who may change this module' : '';
  // ⚗️ It is fuel that there is room for. Of what there is more of already, the
  // tanks may not hold as much again.
  const over = propellants.find(({ level, holds }) => level + Math.max(put, split) * FUEL_PER_ICE > holds);
  return [
    panelBar('FUEL', `${units(fuel)} of ${units(capacity)}`, fuel / capacity, TANK_COLOR.fuel),
    ...propellants.map(({ one, level, holds }) => panelBar(one.toUpperCase(), `${units(level)} of ${units(holds)}`, level / holds, TANK_COLOR[one])),
    ...(water.tanks > 0 ? [panelBar('WATER', `${units(water.left)} of ${units(water.tanks)} ice`, Math.min(1, water.left / water.tanks), TANK_COLOR.water)] : []),
    ...(typeof last === 'string' ? [panelLine(last, PANEL_BAD)] : last > 0 ? [panelLine(`${last} ice went in: ${units(last * FUEL_PER_ICE)} fuel.`, PANEL_GOOD)] : []),
    ...(fits === 0
      ? [panelLine(fullText(state))]
      : [
        ...(fuel < free ? [panelLine(free < capacity ? `REFUEL at the helm first: it is free up to ${free}.` : 'REFUEL at the helm fills the tanks for free.')] : []),
        ...(over ? [panelLine(`There is not that much room for ${over.one}: the rest of it goes out into space.`)] : []),
        ...(put > 0 ? [panelButton(`PUT IN ${put} ICE FOR ${units(put * FUEL_PER_ICE)} FUEL`)] : []),
        ...(split > 0 ? [panelButton(`SPLIT THE WATER OF ${units(split)} ICE FOR ${units(split * FUEL_PER_ICE)} FUEL`, 'water')] : []),
        ...(put + split === 0 ? [panelLine(`${units(fits)} ice would fill the tanks. It is dug ${whereToDig('ice')}. Bring it here in your pack.`)] : []),
        ...(not ? [panelLine(`${not}.`)] : []),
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
    state.inRack ? panelButton('GO TO ITS RACK', 'rack') : '',
  ].join('');
}
