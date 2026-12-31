/**
 * 🧵 A player's clothes in words and pictures: on the PACK page of the phone (packApp.ts), and at the box that a garment is in
 * (benchPanel.ts boxPart).
 *
 * Pure: strings in, HTML out. Pinned by closetPanel.test.ts.
 */

import { staysWords } from './armsBar';
import type { Clothing, NotOn } from './closetHere';
import type { Garment } from './garment';
import { garmentImage } from './garmentPicture';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_GOOD, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { oreList, type OreCount } from './ore';
import { MAX_CLOTHES } from './orePack';

/** Who made what of it. */
export function madeBy({ cut, knit, by }: Garment): string {
  const names = [`sewn by ${by.name}`, ...(cut.by.key !== by.key && cut.by.key !== 'pattern' ? [`cut to a pattern of ${cut.by.name}’s`] : []), `out of ${knit.name}${knit.by.key !== by.key && knit.by.key !== 'pattern' ? `, that ${knit.by.name} drew` : ''}`];
  return names.join(', ');
}

/** 📦 One in its box. `on`: what there is to do with it, unless the player may not open it. */
export function garmentPart(garment: Garment, goods: OreCount, picture: string, { open, sure }: { open: boolean; sure: boolean }): string {
  return [
    panelLine(`🧵 <b>${esc(garment.cut.name)}</b>, ${esc(madeBy(garment))}. It is made of ${esc(oreList(goods))}.`, 'color:#e0e2ee;'),
    garmentImage(picture, esc(garment.cut.name)),
    open ? panelButton('PUT IT ON', 'wear') + panelChips([panelChip(sure ? 'PRESS AGAIN: ONLY COTTON AND DYES ARE LEFT THEN' : 'UNRAVEL IT', 'apart')]) : '',
  ].join('');
}

/** 🎒 All of them, on the PACK page. `hand`: the one in their arms, if there is one. */
export function closetPart(all: readonly Clothing[], hand: Garment | null, picture: (garment: Garment) => string): string {
  if (all.length === 0 && !hand) return '';
  return [
    panelTitle(`🧵 YOUR CLOTHES${all.length > 0 ? ` · ${all.length} / ${MAX_CLOTHES}` : ''}`),
    hand ? panelButton(`PUT ON WHAT IS IN YOUR ARMS: ${esc(hand.cut.name)}`, 'wear:hand') : '',
    ...all.map(({ id, garment, on }) => `<div style="display:flex; gap:10px; align-items:flex-start;">${garmentImage(picture(garment), esc(garment.cut.name))}<div style="min-width:0; display:flex; flex-direction:column; gap:5px;">${[
      panelLine(`<b>${esc(garment.cut.name)}</b>`, 'color:#f0c060; overflow-wrap:anywhere;'),
      panelLine(`${esc(madeBy(garment))}.`),
      on ? panelLine('You have it on.', PANEL_GOOD) : '',
      panelChips([panelChip(on ? 'TAKE IT OFF' : 'PUT IT ON', on ? 'bare' : `wear:${id}`), panelChip('INTO YOUR ARMS, IN ITS BOX', `box:${id}`)]),
    ].join('')}</div></div>`),
  ].join('');
}

/** Why something is not on. */
export const notOnWords = (why: NotOn): string => (why === 'suit' ? 'It is a layer of a space suit: it goes onto a SUIT STAND.' : why === 'clothes' ? `You have ${MAX_CLOTHES} clothes with you already. Take one into your arms and set it down first.` : staysWords(why));
