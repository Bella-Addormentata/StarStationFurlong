/**
 * 🌱 A plant rack in words: what its panel says (plantRackUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by plantRackPanel.test.ts.
 */

import { PLANTS_GIVE } from './air';
import { whereToDig } from './digSites';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelLine, panelTitle } from './machinePanel';
import { SHELVES, grownBy, growthWords, ripeOf, withCo2, type Sown } from './plants';
import { POWER_USE, kw } from './power';

export interface RackState {
  /** Ice still to come until its plants have water: its own, and that of the
   *  racks put in before it. */
  wants: number;
  /** From when each of its crops counts as sown; nothing until it has water. */
  sown: Sown;
  /** The ice in the player's pack. */
  ice: number;
  /** 🌫️ The whole units of CO₂ in the station's tanks; null: it has none for it;
   *  undefined: not known. */
  co2?: number | null;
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

/** Each shelf with how far it is, and a button once there is something to pick. */
function shelves(sown: Sown, now: number): string[] {
  const ripe = ripeOf(sown, now);
  return SHELVES.flatMap((crop) => {
    const [name, from] = [crop.name.toUpperCase(), sown[crop.name]];
    if (from === undefined) return [];
    return [panelBar(name, growthWords(crop, from, now), grownBy(crop, from, now), '#6fbf4b'), ...(ripe.includes(crop) ? [panelButton(`PICK AND EAT THE ${name}`, `pick:${crop.name}`)] : [])];
  });
}

/** 🌫️ What CO₂ would do for those that still grow. */
function feeding({ sown, co2 }: RackState, now: number): string {
  if (co2 === undefined || withCo2(sown, 1, now) === null) return '';
  if (co2 === null) return panelLine('With a CO₂ tank outside they can grow faster: what one player breathes out in an hour puts them an hour ahead.');
  const fed = withCo2(sown, co2, now);
  if (!fed) return panelLine('There is no CO₂ in the tanks outside. An air scrubber fills them with what the players on the station breathe out.');
  const ripe = ripeOf(fed.sown, now).map(({ name }) => name.toUpperCase());
  const does = ripe.length === 0 ? `${fed.units === 1 ? 'AN HOUR' : `${fed.units} HOURS`} AHEAD` : `${ripe.join(' AND ')} ${ripe.length > 1 || ripe[0].endsWith('S') ? 'ARE' : 'IS'} RIPE`;
  return panelLine(`There ${co2 === 1 ? 'is' : 'are'} ${co2} CO₂ in the tanks outside. Each puts all that still grows here an hour ahead.`) + panelButton(`GIVE ${fed.units} CO₂: ${does}`, 'co2');
}

/** All of it. */
export function rackPanelHtml(rack: RackState, now: number): string {
  const { wants, sown } = rack;
  const gives = `air for ${PLANTS_GIVE} more player`;
  return [
    panelTitle('🌱 PLANT RACK'),
    panelLine(wants > 0 ? `With water its plants make ${gives}.` : `Its plants make ${gives}.`, PANEL_GOOD),
    wants > 0 ? waits(rack) : '',
    ...shelves(sown, now),
    feeding(rack, now),
    panelLine(`Its lights take ${kw(POWER_USE['plant-rack'])}, also while the station is short of power. The plants grow while you are away, they never die, and what is picked grows again.`),
  ].join('');
}
