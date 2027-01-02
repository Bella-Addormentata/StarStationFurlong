/**
 * 💧 Water in words: the wall computer's WATER line with its button, 🌫️ the one on the CO₂ ice in the player's pack, and what a
 * pool or hot tub that is not full yet says when it is clicked. (A plant rack
 * has a panel of its own: plantRackUI.ts.)
 *
 * Pure: strings in, strings out. Pinned by waterPanel.test.ts.
 */

import { clonesCost } from './cloneCost';
import { thaws, type Co2IceHere } from './co2';
import { whereToDig } from './digSites';
import { listed } from './hullFitting';
import { powerName } from './power';
import { esc, panelRow } from './powerPanel';
import { iceToFill, type WaterHere } from './water';
import type { FurnitureKind } from './furniture';

/** The player's pack, at the water: the ice in it, how much more it takes, and
 *  whether the player may take any out. */
export interface PackHere {
  ice: number;
  room: number;
  may: boolean;
}

export const iceButton = (what: 'melt' | 'take' | 'thaw', text: string): string => `<button type="button" data-ice="${what}" style="margin:4px 6px 6px 0; border-radius:6px; border:1px solid rgba(212,168,75,0.45); background:rgba(212,168,75,0.08); color:#f0c060; font-family:inherit; font-size:10px; font-weight:800; padding:5px 9px; cursor:pointer;">${text}</button>`;

/** …the clone vats among it only once clones take anything. */
const orVats = (what: readonly string[], ...vats: string[]): string => listed(clonesCost() ? [...what, ...vats] : what);

/** What there is in the pools and tanks of these modules, sentence by sentence. */
function standing({ modules, brought, needs, lacks, left, tanks }: WaterHere): string[] {
  const of = modules === 1 ? 'here' : `in the ${modules} modules that share it`;
  const inTanks = Math.min(left, tanks);
  const over = left - inTanks;
  return [
    ...(needs === 0 ? [] : [lacks > 0
      ? `${brought} of ${needs} ice is in for the ${orVats(['pools', 'hot tubs', 'plant racks'], 'clone vats')} ${of}. ${lacks} more fills them. It is dug ${whereToDig('ice')}`
      : `Every ${orVats(['pool', 'hot tub', 'plant rack'], 'clone vat')} ${of} is full`]),
    ...(tanks > 0 ? [`${inTanks} of ${tanks} ice is in the water tanks${needs === 0 ? ` ${of}` : ''}`] : []),
    ...(over > 0 ? [`${over} ice ${tanks > 0 ? 'more ' : ''}has melted ${of}, and waits for something to fill`] : []),
    ...(needs === 0 && left === 0 && tanks === 0 ? [`None ${of} yet`] : []),
    ...(needs === 0 ? [orVats([`A pool takes ${iceToFill('lazy-pool')} ice`, `a hot tub ${iceToFill('hot-tub')}`, `a plant rack ${iceToFill('plant-rack')}`], `a clone vat ${iceToFill('clone-vat')}`, `a quad vat ${iceToFill('quad-vat')}`)] : []),
  ];
}

/** What of the water does not come out in the player's own module; '' where all of
 *  it does. */
export const elsewhereText = ({ left, own, elsewhere }: Pick<WaterHere, 'left' | 'own' | 'elsewhere'>): string => (own < left
  ? `${left - own} ice of the water went in at ${esc(listed(elsewhere))}, and comes out again only there` : '');

/** The wall computer's line on the water; '' while there is nothing to say of
 *  it. Its buttons are `data-ice`, to melt ice and to take some out again;
 *  `refused`: why that could not be done just now. */
export function waterSectionHtml(here: WaterHere, pack: PackHere, refused = ''): string {
  const { brought, needs, own, tanks, room } = here;
  if (brought === 0 && needs === 0 && tanks === 0 && pack.ice === 0) return '';
  const melts = Math.min(pack.ice, room);
  const takes = pack.may ? Math.min(own, pack.room) : 0;
  const not = pack.may ? elsewhereText(here) : '';
  const noRoom = melts > 0 ? 'no room for all of your ice' : `no ${brought + tanks + needs > 0 ? 'more ' : ''}room for your ice`;
  const text = [
    ...standing(here),
    ...(not ? [not] : []),
    ...(pack.ice > melts ? [`There is ${noRoom}: ${tanks > 0 ? 'another' : 'a'} water tank outside keeps it for later`] : []),
    ...(pack.ice > 0 ? ['An electrolysis machine makes fuel of ice, too'] : []),
  ].map((sentence) => `${sentence}.`).join(' ');
  return panelRow('WATER', `${text}${refused && ` ${refused}`}`)
    + (melts > 0 ? iceButton('melt', `MELT ${melts < pack.ice ? `${melts} OF ` : ''}THE ${pack.ice} ICE IN YOUR PACK`) : '')
    + (takes > 0 ? iceButton('take', `TAKE ${takes} ICE INTO YOUR PACK`) : '');
}

/** 🌫️ The wall computer's line on the CO₂ ice in the player's pack; '' where there is none. Its button is `data-ice`,
 *  too. `refused`: as for the water. */
export function co2IceSectionHtml(pack: Co2IceHere, refused = ''): string {
  const { ice, room } = pack;
  if (ice === 0) return '';
  const fits = thaws(pack);
  const text = [
    `${ice} in your pack. Each makes one CO₂ in a tank for it outside`,
    ...(room === null ? ['This module has none'] : fits < ice ? [fits === 0 ? 'The one here is full' : `There is room for ${fits} more here`] : []),
  ].map((sentence) => `${sentence}.`).join(' ');
  return panelRow('CO₂ ICE', `${text}${refused && ` ${refused}`}`) + (fits > 0 ? iceButton('thaw', `PUT ${fits < ice ? `${fits} OF ` : ''}THE ${ice} CO₂ ICE INTO THE TANKS`) : '');
}

/** What came of a try to melt ice or to take some (waterHere.ts meltIce, takeIce),
 *  🌫️ or to put CO₂ ice into the tanks, where nothing did. */
export const meltRefusal = (why: 'coming' | 'unsaved'): string => (why === 'coming'
  ? 'This room is still coming in: try again in a moment.'
  : 'Your pack cannot be saved in this browser, so the ice stays where it is.');

/** A pool or hot tub that was clicked before there was enough water in it, with
 *  so much ice just put in out of the player's pack. */
export function fillingLine(kind: FurnitureKind, put: number, { has, needs, wants }: { has: number; needs: number; wants: number }): string {
  const name = powerName(kind);
  if (wants === 0) return `${put > 0 ? `${put} ice goes in and melts. ` : ''}The ${name} fills up: one moment.`;
  // Plants, clone vats, and pools and hot tubs that were put in before this one, come first.
  const last = wants > needs - has;
  const first = `Plants${clonesCost() ? ', clone vats' : ''} and older pools get theirs first`;
  if (put > 0) return `${put} ice melts. ${last ? `${first}: ${wants} more ice until this one is full.` : `The ${name} has ${has} of the ${needs} it takes.`}`;
  return `The ${name} is ${has === 0 ? 'empty' : 'not full yet'}. ${last ? `${first}, so it` : 'It'} takes ${wants} ${has > 0 ? 'more ' : ''}ice, which is dug ${whereToDig('ice')}. Bring it here in your pack.`;
}
