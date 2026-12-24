/**
 * 🌱 A plant rack in words: what its panel says (plantRackUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by plantRackPanel.test.ts.
 */

import { PLANTS_GIVE } from './air';
import { whereToDig } from './digSites';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelLine, panelTitle } from './machinePanel';
import { SHELVES, grownBy, growthWords } from './plants';
import { POWER_USE, kw } from './power';

export interface RackState {
  /** Ice still to come until its plants have water: its own, and that of the
   *  racks put in before it. */
  wants: number;
  /** When its plants were sown, ms; undefined until then. */
  sown: number | undefined;
  /** The ice in the player's pack. */
  ice: number;
  /** Why it did not melt, when it was last tried. */
  refused: string;
}

const waits = ({ wants, ice, refused }: RackState): string => [
  panelLine(`It is dry. ${wants === 1 ? 'One ice is all it takes' : `It takes ${wants} ice, as the racks put in before it get theirs first`}: the water goes round and round.`),
  ice > 0
    ? panelButton(`PUT IN ${Math.min(ice, wants)} ICE`)
    : panelLine(`Ice is dug ${whereToDig('ice')}. Bring it here in your pack.`),
  ...(refused ? [panelLine(refused, PANEL_BAD)] : []),
].join('');

/** All of it. */
export function rackPanelHtml(rack: RackState, now: number): string {
  const { wants, sown } = rack;
  const grown = (sown === undefined ? [] : SHELVES).map((crop) => panelBar(crop.name.toUpperCase(), growthWords(crop, sown!, now), grownBy(crop, sown!, now), '#6fbf4b'));
  const gives = `air for ${PLANTS_GIVE} more player`;
  return [
    panelTitle('🌱 PLANT RACK'),
    panelLine(wants > 0 ? `With water its plants make ${gives}.` : `Its plants make ${gives}.`, PANEL_GOOD),
    wants > 0 ? waits(rack) : '',
    ...grown,
    panelLine(`Its lights take ${kw(POWER_USE['plant-rack'])}, also while the station is short of power. The plants grow while you are away, and they never die.`),
  ].join('');
}
