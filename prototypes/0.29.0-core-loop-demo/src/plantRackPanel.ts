/**
 * 🌱 A plant rack in words: what its panel says (plantRackUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by plantRackPanel.test.ts.
 */

import { PLANTS_GIVE } from './air';
import { whereToDig } from './digSites';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelLine, panelTitle } from './machinePanel';
import { COTTON, COTTON_GIVES, COTTON_TAKES, PLANTS, grownBy, growthWords, ripeOf, withCo2, type Sown } from './plants';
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
  /** …and how much of the CO₂ ice in the player's pack this module's own have room for. */
  thaws?: number;
  /** 🧶 It grows cotton, or waits for the CO₂ for that: not `sown` then. */
  cotton?: boolean;
  /** May the player say what grows here, and pick the cotton? */
  mayTend?: boolean;
  /** Why nothing came of the last button, if so. */
  refused: string;
}

const waits = ({ wants, ice }: RackState): string => [
  panelLine(`It is dry. ${wants === 1 ? 'One ice is all it takes' : `It takes ${wants} ice, as the racks put in before it get theirs first`}: the water goes round and round.`),
  ice > 0
    ? panelButton(`PUT IN ${Math.min(ice, wants)} ICE`)
    : panelLine(`Ice is dug ${whereToDig('ice')}. Bring it here in your pack.`),
].join('');

/** Each shelf with how far it is, and a button once there is something to pick. */
function shelves({ sown, mayTend }: RackState, now: number): string[] {
  const ripe = ripeOf(sown, now);
  return PLANTS.flatMap((crop) => {
    const [name, from] = [crop.name.toUpperCase(), sown[crop.name]];
    if (from === undefined) return [];
    const pick = crop !== COTTON ? panelButton(`PICK AND EAT THE ${name}`, `pick:${crop.name}`)
      : mayTend ? panelButton(`PICK THE ${name}: ${COTTON_GIVES} INTO YOUR PACK`, `pick:${name.toLowerCase()}`)
        : panelLine('Whoever may furnish this room can pick it.');
    return [panelBar(name, growthWords(crop, from, now), grownBy(crop, from, now), crop === COTTON ? '#efe6d2' : '#6fbf4b'), ...(ripe.includes(crop) ? [pick] : [])];
  });
}

const FILLS = `An air scrubber fills them with what the players on the station breathe out, and CO₂ ice is dug ${whereToDig('dryice')}.`;

/** 🌫️ What CO₂ would do for those that still grow. */
function feeding({ sown, co2 }: RackState, now: number): string {
  if (co2 === undefined || withCo2(sown, 1, now) === null) return '';
  if (co2 === null) return panelLine('With a CO₂ tank outside they can grow faster: what one player breathes out in an hour puts them an hour ahead.');
  const fed = withCo2(sown, co2, now);
  if (!fed) return panelLine(`There is no CO₂ in the tanks outside. ${FILLS}`);
  const ripe = ripeOf(fed.sown, now).map(({ name }) => name.toUpperCase());
  const does = ripe.length === 0 ? `${fed.units === 1 ? 'AN HOUR' : `${fed.units} HOURS`} AHEAD` : `${ripe.join(' AND ')} ${ripe.length > 1 || ripe[0].endsWith('S') ? 'ARE' : 'IS'} RIPE`;
  return panelLine(`There ${co2 === 1 ? 'is' : 'are'} ${co2} CO₂ in the tanks outside. Each puts all that still grows here an hour ahead.`) + panelButton(`GIVE ${fed.units} CO₂: ${does}`, 'co2');
}

/** 🧊 CO₂ ice out of the pack, for what CO₂ does here. */
function thawing({ wants, thaws = 0 }: RackState): string {
  return wants > 0 || thaws === 0 ? '' : panelButton(`PUT YOUR ${thaws} CO₂ ICE INTO THE TANKS`, 'thaw');
}

const inTanks = (co2: number): string => `${co2 === 0 ? 'none' : co2} in the tanks outside`;

/** 🧶 Cotton that waits for its CO₂, or what it takes to have it grow here, or food again. */
function cottonPart({ wants, sown, co2, cotton, mayTend }: RackState): string {
  if (wants > 0) return '';
  const enough = (co2 ?? 0) >= COTTON_TAKES;
  const lacks = co2 === null ? 'The station has no tank for that outside.' : `There is ${inTanks(co2 ?? 0)}. ${FILLS}`;
  if (!cotton) {
    if (!mayTend || co2 === undefined || sown.lettuce === undefined) return '';
    const takes = `🧶 Cotton can grow here instead of food: ${COTTON_GIVES} in ${COTTON.hours} hours, for a knitting machine. It is made of CO₂, ${COTTON_TAKES} for each crop.`;
    return panelLine(enough ? takes : `${takes} ${lacks}`) + (enough ? panelButton(`GROW COTTON WITH ${COTTON_TAKES} CO₂`, 'cotton') : '');
  }
  const waiting = sown.cotton !== undefined ? '' : panelLine(`The next cotton waits for ${COTTON_TAKES} CO₂, which it is made of.${enough || co2 === undefined ? '' : ` ${lacks}`}`)
    + (enough ? panelButton(`GIVE IT ${COTTON_TAKES} CO₂`, 'cotton') : '');
  return waiting + (mayTend ? panelButton('GROW FOOD AGAIN', 'food') : '');
}

/** All of it. */
export function rackPanelHtml(rack: RackState, now: number): string {
  const { wants, refused } = rack;
  const gives = `air for ${PLANTS_GIVE} more player`;
  return [
    panelTitle('🌱 PLANT RACK'),
    panelLine(wants > 0 ? `With water its plants make ${gives}.` : `Its plants make ${gives}.`, PANEL_GOOD),
    wants > 0 ? waits(rack) : '',
    ...shelves(rack, now),
    feeding(rack, now),
    cottonPart(rack),
    thawing(rack),
    refused ? panelLine(refused, PANEL_BAD) : '',
    panelLine(`Its lights take ${kw(POWER_USE['plant-rack'])}, also while the station is short of power. The plants grow while you are away, they never die, and what is picked grows again.`),
  ].join('');
}
