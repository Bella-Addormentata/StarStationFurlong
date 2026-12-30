/**
 * ⚙️ The FABRIC CUTTER in words: what its panel says (cutterUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by cutterPanel.test.ts.
 */

import { garmentImage } from './garmentPicture';
import { PIECE_NAMES, type Cut } from './garment';
import { escapeHtml as esc } from './htmlEscape';
import type { Knit } from './knit';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { cutBy } from './sewing';
import type { OnBench } from './sewingDoc';
import { cutterLeft } from './sewingPanel';

export interface CutterState {
  /** What it cuts out just now, and whether the player may stop that. */
  on: OnBench | null;
  own: boolean;
  mayStop: boolean;
  now: number;
  /** The player's own on the benches in this room that has pieces to cut out yet, by the bench. */
  waits: ReadonlyArray<{ bench: string; on: OnBench }>;
  /** A bench that is free, and whether there is any. */
  bench: string | null;
  benches: number;
  picture(of: { knit: Knit; cut: Cut }): string;
}

function onPart({ on, own, mayStop, now, picture }: CutterState): string[] {
  const { sewing, stage } = on!;
  const by = cutBy(sewing, stage, now)!;
  return [
    panelLine(`IT CUTS OUT ${own ? 'YOUR' : `${esc(sewing.by.name.toUpperCase())}’S`} <b>${esc(sewing.cut.name)}</b>`, 'color:#f0c060;'),
    garmentImage(picture(sewing), esc(sewing.cut.name)),
    panelBar(by.now ? PIECE_NAMES[by.now] : 'DONE', by.now ? cutterLeft(by.left) : '', by.part, '#2fe6a0'),
    panelLine('It does that by itself: nobody has to stay. The pieces are sewn together at the SEWING BENCH after that.', PANEL_GOOD),
    mayStop && by.now ? panelButton('✖ STOP IT', 'off') : '',
  ];
}

function waitPart({ waits, bench, benches, picture }: CutterState): string[] {
  return [
    panelLine('It cuts out all the pieces of a garment by itself, exactly along their lines. They are sewn together by hand.'),
    ...(waits.length > 0 ? waits.map(({ bench: at, on: { sewing } }) => `<div style="display:flex; gap:9px; padding:9px 10px; border:1px solid rgba(212,168,75,0.35); border-radius:6px; background:rgba(212,168,75,0.07);">${
      garmentImage(picture(sewing), esc(sewing.cut.name))}<div style="min-width:0; display:flex; flex-direction:column; gap:5px;">${panelLine(`<b>${esc(sewing.cut.name)}</b>`, 'color:#f0c060; overflow-wrap:anywhere;')}${panelChips([panelChip('⚙️ CUT IT OUT', `cut:${at}`)])}</div></div>`)
      : [panelLine(benches === 0 ? 'There is no SEWING BENCH in this room. It takes one of those too: what is to be made is chosen there.'
        : 'Nothing of yours waits for it. Choose a roll of fabric and a garment at a SEWING BENCH first.', PANEL_BAD), bench ? panelButton('✂️ TO THE SEWING BENCH', `go:${bench}`) : '']),
  ];
}

/** All of it. */
export const cutterPanelHtml = (state: CutterState): string =>
  [panelTitle('⚙️ FABRIC CUTTER'), ...(state.on ? onPart(state) : waitPart(state))].join('');
