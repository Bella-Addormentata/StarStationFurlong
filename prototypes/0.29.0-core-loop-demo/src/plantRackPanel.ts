/**
 * 🌱 A plant rack in words: what its panel says (plantRackUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by plantRackPanel.test.ts.
 */

import { PLANTS_GIVE } from './air';
import { whereToDig } from './digSites';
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

const line = (text: string, css = 'color:#b8a57a;'): string => `<div style="font-size:11px; line-height:1.5; ${css}">${text}</div>`;

/** How far a shelf has grown, with a bar. */
const shelf = (name: string, grown: number, says: string): string => `<div>
  <div style="display:flex; justify-content:space-between; font-size:11px;"><span>${name.toUpperCase()}</span><span style="color:#b8a57a;">${says}</span></div>
  <div style="height:6px; margin-top:4px; border-radius:3px; background:rgba(212,168,75,0.14); overflow:hidden;"><div style="height:100%; width:${(100 * grown).toFixed(1)}%; background:#6fbf4b;"></div></div>
</div>`;

const waits = ({ wants, ice, refused }: RackState): string => [
  line(`It is dry. ${wants === 1 ? 'One ice is all it takes' : `It takes ${wants} ice, as the racks put in before it get theirs first`}: the water goes round and round.`),
  ice > 0
    ? '<button type="button" data-water style="padding:11px 12px; border:1px solid rgba(47,230,160,0.75); border-radius:7px; background:rgba(47,230,160,0.14); color:#F0C060; font-family:inherit; font-size:12px; font-weight:800; cursor:pointer;">PUT IN '
      + `${Math.min(ice, wants)} ICE</button>`
    : line(`Ice is dug ${whereToDig('ice')}. Bring it here in your pack.`),
  ...(refused ? [line(refused, 'color:#ff8a50;')] : []),
].join('');

/** All of it. */
export function rackPanelHtml(rack: RackState, now: number): string {
  const { wants, sown } = rack;
  const grown = (sown === undefined ? [] : SHELVES).map((crop) => shelf(crop.name, grownBy(crop, sown!, now), growthWords(crop, sown!, now)));
  const gives = `air for ${PLANTS_GIVE} more player`;
  return [
    `<div style="font-size:13px; font-weight:800; letter-spacing:1px; color:#F0C060;">🌱 PLANT RACK</div>`,
    line(wants > 0 ? `With water its plants make ${gives}.` : `Its plants make ${gives}.`, 'color:#2fe6a0;'),
    wants > 0 ? waits(rack) : '',
    ...grown,
    line(`Its lights take ${kw(POWER_USE['plant-rack'])}, also while the station is short of power. The plants grow while you are away, and they never die.`),
  ].join('');
}
