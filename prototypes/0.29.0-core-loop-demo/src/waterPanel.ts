/**
 * 💧 Water in words: the wall computer's WATER line with its button, and what a
 * pool or hot tub that is not full yet says when it is clicked. (A plant rack
 * has a panel of its own: plantRackUI.ts.)
 *
 * Pure: strings in, strings out. Pinned by waterPanel.test.ts.
 */

import { whereToDig } from './digSites';
import { powerName } from './power';
import { panelRow } from './powerPanel';
import { iceToFill, type WaterHere } from './water';
import type { FurnitureKind } from './furniture';

/** The wall computer's line on the water; '' while there is nothing to say of
 *  it. `ice`: what the player has in their pack, melted at `data-melt-ice`;
 *  `refused`: why that could not be done just now. */
export function waterSectionHtml({ modules, brought, needs, lacks, left }: WaterHere, ice: number, refused = ''): string {
  if (brought === 0 && needs === 0 && ice === 0) return '';
  const of = modules === 1 ? 'here' : `in the ${modules} modules that share it`;
  const text = needs === 0
    ? `${left > 0 ? `${left} ice has melted ${of}, and waits for something to fill` : `None ${of} yet`}. A pool takes ${iceToFill('lazy-pool')} ice, a hot tub ${iceToFill('hot-tub')} and a plant rack ${iceToFill('plant-rack')}`
    : lacks > 0
      ? `${brought} of ${needs} ice is in for the pools, hot tubs and plant racks ${of}. ${lacks} more fills them. It is dug ${whereToDig('ice')}`
      : `Every pool, hot tub and plant rack ${of} is full${left > 0 ? `, and ${left} ice more has melted for the next` : ''}`;
  const melt = ice === 0 ? '' : `<button type="button" data-melt-ice style="margin:4px 0 6px; border-radius:6px; border:1px solid rgba(212,168,75,0.45); background:rgba(212,168,75,0.08); color:#f0c060; font-family:inherit; font-size:10px; font-weight:800; padding:5px 9px; cursor:pointer;">MELT THE ${ice} ICE IN YOUR PACK</button>`;
  // ⛽ Melted ice makes no fuel any more.
  const fuel = ice === 0 ? '' : ' An electrolysis machine makes fuel of ice, too.';
  return panelRow('WATER', `${text}.${fuel}${refused && ` ${refused}`}`) + melt;
}

/** What came of a try to melt ice (waterHere.ts meltIce), where nothing did. */
export const meltRefusal = (why: 'coming' | 'unsaved'): string => (why === 'coming'
  ? 'This room is still coming in: try again in a moment.'
  : 'Your pack cannot be saved in this browser, so the ice stays in it.');

/** A pool or hot tub that was clicked before there was enough water in it, with
 *  so much ice just put in out of the player's pack. */
export function fillingLine(kind: FurnitureKind, put: number, { has, needs, wants }: { has: number; needs: number; wants: number }): string {
  const name = powerName(kind);
  if (wants === 0) return `${put > 0 ? `${put} ice goes in and melts. ` : ''}The ${name} fills up: one moment.`;
  // Plants, and pools and hot tubs that were put in before this one, come first.
  const last = wants > needs - has;
  if (put > 0) return `${put} ice melts. ${last ? `Plants and older pools get theirs first: ${wants} more ice until this one is full.` : `The ${name} has ${has} of the ${needs} it takes.`}`;
  return `The ${name} is ${has === 0 ? 'empty' : 'not full yet'}. ${last ? 'Plants and older pools get theirs first, so it' : 'It'} takes ${wants} ${has > 0 ? 'more ' : ''}ice, which is dug ${whereToDig('ice')}. Bring it here in your pack.`;
}
