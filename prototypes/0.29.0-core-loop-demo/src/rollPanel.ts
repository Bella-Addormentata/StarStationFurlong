/**
 * 🧶 Rolls of fabric in words, each with a small picture of its knit: on the panel of a pile and of a rack (pilesHere.ts), and on the
 * PACK page of the phone.
 *
 * Pure: strings in, HTML out. Pinned by rollPanel.test.ts.
 */

import { escapeHtml as esc } from './htmlEscape';
import { countsOf } from './knit';
import { knitPicture } from './knitPaint';
import { PANEL_BAD, panelBar, panelChip, panelChips, panelLine } from './machinePanel';
import { listed, oreName, rollsIn, upper, type OreCount } from './ore';
import { PILE_LIMIT } from './crates';
import type { NotUnrolled } from './pilesHere';
import { rollInfo, type RollKind } from './rollKinds';
import { knitOn } from './rolls';
import { yarnInfo } from './yarn';

/** A picture of what is on one, '' while nobody knows that. */
export function rollPicture(kind: RollKind, wide = 40): string {
  const knit = knitOn(kind);
  const src = knit && knitPicture(knit);
  return src ? `<img src="${esc(src)}" alt="" width="${wide}" height="${(wide * 3) / 4}" style="flex:none; display:block; image-rendering:pixelated; border-radius:2px;">` : '';
}

/** What it is knitted of: "white cotton and deep blue stretchy yarn". */
export function yarnsOf(kind: RollKind): string {
  const knit = knitOn(kind);
  if (!knit) return '';
  const counts = countsOf(knit.stitches);
  const names = [0, 1, 2, 3].filter((no) => counts[no] > 0).sort((a, b) => counts[b] - counts[a]).map((no) => yarnInfo(knit.yarns[no]).name.replace(/ yarn$/, ''));
  return `${listed([...new Set(names)])} yarn`;
}

/** A chip to choose one, with its picture on it. */
export const rollChip = (kind: RollKind, what: string, on?: boolean, words = rollInfo(kind).name.replace(/^roll of /, '')): string =>
  panelChip(`<span style="display:flex; flex-direction:column; align-items:center; gap:4px;">${rollPicture(kind)}${words}</span>`, what, on, rollInfo(kind).css);

/** One of them, or more that are alike, with what the player can do with it. */
export function rollRow(kind: RollKind, units: number, chips: readonly string[]): string {
  const [info, yarns] = [rollInfo(kind), yarnsOf(kind)];
  return `<div style="display:flex; gap:10px; align-items:flex-start;">${rollPicture(kind, 64)}<div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:5px;">${
    panelLine(`<b>${upper(units > 1 ? `${units} ${oreName(info, units)}` : info.name)}</b>${yarns ? `<br><span style="color:#b8a57a;">${upper(yarns)}</span>` : ''}`, 'color:#e0e2ee; overflow-wrap:anywhere;')}</div></div>${chips.length > 0 ? panelChips(chips) : ''}`;
}

export interface PileState {
  ore: OreCount;
  /** May the player take one out? */
  opens: boolean;
  /** …and lay one out as a rug here? */
  lays: boolean;
  /** The one that they pressed once to unravel. */
  sure: RollKind | null;
  /** The rolls that they have with them, and whether there is room for one more, and whether they may put one there. */
  own: readonly RollKind[];
  full: boolean;
  uses: boolean;
}

/** What lies in a pile, and what goes onto it. */
export function pilePart({ ore, opens, lays, sure, own, full, uses }: PileState): string {
  const kinds = rollsIn(ore);
  const many = kinds.reduce((sum, kind) => sum + ore[kind], 0);
  return [
    panelBar('ROLLS ON ONE ANOTHER', `${many} / ${PILE_LIMIT}`, many / PILE_LIMIT, '#e8760a'),
    ...kinds.map((kind) => rollRow(kind, ore[kind], !opens ? [] : [
      panelChip('TAKE IT', `out1:${kind}`, undefined, '#2fe6a0'), ...(knitOn(kind) ? [
        ...(lays ? [panelChip('LAY AS RUG', `rug:${kind}`)] : []),
        panelChip(sure === kind ? 'PRESS AGAIN: ONLY ITS YARN IS LEFT THEN' : 'UNRAVEL', `ravel:${kind}`),
      ] : []),
    ])),
    opens && many > 0 ? panelLine('A roll that you take is in your paws. Carry it to a SEWING BENCH, a crate, or another pile.') : '',
    own.length === 0 ? '' : full ? panelLine('No more go on this pile.', PANEL_BAD) : !uses ? '' : panelLine('PUT ONE OF YOURS ON TOP') + panelChips(own.map((kind) => rollChip(kind, `in1:${kind}`))),
  ].join('');
}

/** Why nothing came of it. */
export const rollRefusal = (why: NotUnrolled | 'no floor'): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'That roll is not here any more.',
  shut: 'That roll is not yours to take.',
  unknown: 'Nobody here can tell what is on that roll.',
  unsaved: 'Your pack cannot be saved in this browser, so everything stays where it is.',
  'no floor': 'There is no free floor for it here.',
}[why]);
