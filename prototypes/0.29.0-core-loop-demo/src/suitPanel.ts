/**
 * 👩‍🚀 A SUIT STAND in words: what hangs on it, part by part, how long the air in it lasts, and getting into it (suitUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by suitPanel.test.ts.
 */

import type { NotUnpacked } from './benchHere';
import { unpackRefusal } from './benchPanel';
import { recipeFor } from './benchRecipes';
import { madeBy } from './closetPanel';
import type { Garment } from './garment';
import { garmentImage } from './garmentPicture';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { upper } from './ore';
import { BURN, FILL_WH, PART_ICONS, PART_NAMES, SUIT_PARTS, missingOf, minutesWords, tightWords, under, type SuitPart } from './suit';
import { SUIT_LAYERS, type SuitLayer } from './suitCut';
import { LAYERS } from './suitLayers';
import type { NotFilled, NotIn } from './suitsHere';

export interface StandState {
  /** What hangs on it, by whom a layer was sewn. */
  on: ReadonlyMap<SuitPart, Garment | null>;
  /** Which of those the player may take off. */
  mayTake: ReadonlySet<SuitPart>;
  /** The boxes with parts that the player could hang on it: in their arms ('') or beside it. */
  boxes: ReadonlyArray<{ id: string; part: SuitPart; broken: boolean; garment: Garment | null }>;
  /** How long the air in it lasts, s, and how full its cylinders are, 0 to 1. */
  air: number;
  gas: number;
  /** What the station has in its tanks, Wh; null for none. */
  hydrogen: number | null;
  fillTakes: number;
  /** Who is in it: '' for the player, null for nobody. */
  wearer: string | null;
  whyNotIn: NotIn | null;
  whyNotFilled: NotFilled | null;
  /** May everybody use it, and may the player say so? */
  lets: boolean;
  mayLend: boolean;
  refused: string;
  picture(garment: Garment): string;
}

const isLayer = (part: SuitPart): part is SuitLayer => SUIT_LAYERS.some((one) => one === part);
/** Where one gets a part. */
const FROM: Readonly<Record<SuitPart, string>> = { cooling: 'SEWING BENCH', pressure: 'SEWING BENCH', outer: 'SEWING BENCH', helmet: 'WORKBENCH', 'life-pack': 'WORKBENCH', 'thruster-pack': 'WORKBENCH' };
const row = (inside: string): string => `<div style="display:flex; flex-direction:column; gap:5px; padding:8px 0; border-top:1px solid rgba(212,168,75,0.18);">${inside}</div>`;

export const notInWords = (why: NotIn): string => ({
  parts: 'It takes all six parts to get into it.',
  taken: 'Somebody is in it.',
  'not yours': 'Whoever may change this room, or made a part of it, can let everybody use it.',
  arms: 'Put down what you have in your arms first.',
  other: 'You are in another one already.',
}[why]);

function partRow(part: SuitPart, { on, mayTake, boxes, wearer, picture }: StandState): string {
  const name = `${PART_ICONS[part]} <b>${esc(upper(PART_NAMES[part].replace(/^an? /, '')))}</b>`;
  const garment = on.get(part);
  if (garment !== undefined) {
    const free = wearer === null && mayTake.has(part);
    return row([
      panelLine(`✓ ${name}`, PANEL_GOOD),
      garment ? `<div style="display:flex; gap:10px; align-items:flex-start;">${garmentImage(picture(garment), esc(garment.cut.name))}<div>${panelLine(`${esc(madeBy(garment))}, ${tightWords(garment)} tight.`)}</div></div>` : '',
      free ? panelChips([panelChip('TAKE IT OFF', `off:${part}`)]) : '',
    ].join(''));
  }
  const first = under(part, new Set(on.keys()));
  const box = boxes.find((one) => one.part === part && !one.broken) ?? boxes.find((one) => one.part === part);
  return row([
    panelLine(`○ ${name}`, 'color:#e0e2ee;'),
    !box ? panelLine(isLayer(part) ? `${esc(LAYERS[part].does)} It is cut and sewn at a ${FROM[part]}, by hand.` : `It is made at a ${FROM[part]}: ASSEMBLY ${recipeFor(part)!.level} or more, or it may come out broken.`)
      : box.broken ? panelLine(unpackRefusal('broken'), PANEL_BAD)
      : first.length > 0 ? panelLine(`Yours is here, and goes on once there is ${PART_NAMES[first[0]]} under it.`)
      : panelButton(`HANG IT ON${box.id ? '' : ', OUT OF YOUR ARMS'}`, `on:${box.id}`),
  ].join(''));
}

export function suitPanelHtml(state: StandState): string {
  const { on, air, gas, hydrogen, fillTakes, wearer, whyNotIn, whyNotFilled, lets, mayLend, refused } = state;
  const missing = missingOf(on);
  const whole = missing.length === 0;
  return [
    panelTitle('👩‍🚀 SUIT STAND'),
    panelLine(whole ? 'A whole space suit, with thrusters. An airlock takes you outside in it.' : `A space suit is put together here, from the inside out. ${SUIT_PARTS.length - missing.length} of its ${SUIT_PARTS.length} parts are on it.`),
    wearer === '' ? panelLine('You are in it.', PANEL_GOOD) + panelButton('GET OUT OF IT', 'out')
      : wearer !== null ? panelLine(`${esc(wearer)} is in it now.`)
      : whole && whyNotIn ? panelLine(notInWords(whyNotIn), PANEL_BAD)
      : whole ? panelButton('GET INTO IT', 'in') : '',
    refused ? panelLine(esc(refused), PANEL_BAD) : '',
    on.has('life-pack') ? [
      panelBar('⛽ HYDROGEN AND OXYGEN', `${Math.round(gas * 100)}% · ${minutesWords(BURN * gas)} of thrust`, gas, gas > 0.25 ? '#6fd3ff' : '#ff8a50'),
      whyNotFilled === null ? panelButton(`FILL IT UP: ${(fillTakes / 1000).toFixed(1)} kWh OF THE STATION’S HYDROGEN`, 'fill')
        : whyNotFilled === 'gas' ? panelLine(`To fill it takes ${(FILL_WH / 1000).toFixed(1)} kWh of hydrogen, with its oxygen, out of the station’s tanks. ${hydrogen === null ? 'There are none: an ELECTROLYSIS MACHINE has some.' : `They have ${(hydrogen / 1000).toFixed(1)} kWh now.`}`, PANEL_BAD) : '',
    ].join('') : '',
    whole ? panelLine(`🫁 The air in it lasts ${minutesWords(air)}: the straighter its layers were cut, the longer.`) : '',
    ...SUIT_PARTS.map((part) => partRow(part, state)),
    mayLend ? panelChips([panelChip(lets ? 'EVERYBODY MAY USE IT' : 'LET EVERYBODY USE IT', 'lend', lets)]) : lets ? panelLine('Everybody in this room may use it.') : '',
  ].join('');
}

/** Why something did not go on. */
export const hangRefusal = (why: NotUnpacked): string => unpackRefusal(why);
