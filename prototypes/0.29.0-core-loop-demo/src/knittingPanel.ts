/**
 * 🧶 The KNITTING MACHINE in words: what its panel says (knittingUI.ts), and what there is to say of a roll of fabric in
 * its box to whoever is at that (benchPanel.ts boxPart).
 *
 * Pure: strings in, HTML out. Pinned by knittingPanel.test.ts.
 */

import { escapeHtml as esc } from './htmlEscape';
import { KNIT_H, takesOf, type Knit } from './knit';
import { KNIT_MS, PATTERNS, ROW_MS, canKnit, goodsOf, isPattern, rowsDone, type Knitting } from './knitting';
import type { NotKnitted } from './knittingHere';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { ORES, oreList, type OreCount } from './ore';

export interface KnittingState {
  /** What the machine knits just now. */
  on: Knitting | null;
  /** The player who looks at it, by their key. */
  me: string;
  now: number;
  /** Why the box of what is done can't be put down yet. */
  blocked: string | null;
  /** May the player call that off, and did they press for it once? */
  mayStop: boolean;
  sure: boolean;
  /** The knits that they drew and kept, the newest first, by their ids. */
  kept: ReadonlyArray<{ id: string; knit: Knit }>;
  pack: OreCount;
  co2: number;
  refused: string;
  /** A small picture of a knit, as an address, or '' where none can be drawn. */
  picture(knit: Knit): string;
}

/** Why nothing was begun, for whoever pressed that. */
export const knitRefusal = (why: NotKnitted): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'That can’t be made here any more.',
  busy: 'Somebody was quicker: the machine is at work already.',
  lacks: 'There is not enough for it in your pack.',
  'no co2': 'There is not enough CO₂ in the tanks for black yarn.',
  unsaved: 'Your pack cannot be saved in this browser, so nothing was begun.',
}[why]);

const small = (knit: Knit, src: string): string =>
  (src ? `<img src="${esc(src)}" alt="${esc(knit.name)}" width="96" height="72" style="flex:none; image-rendering:pixelated; border:1px solid rgba(212,168,75,0.35);">` : '');

/** "🧶 2/4 cotton": what there is of what it takes, what there is too little of in amber. */
function takesLine(knit: Knit, { pack, co2 }: Pick<KnittingState, 'pack' | 'co2'>): string {
  const goods = goodsOf(knit);
  const all = ORES.filter(({ kind }) => goods[kind] > 0).map(({ kind, name }) => [pack[kind], goods[kind], name] as const);
  const air = takesOf(knit).co2;
  return panelLine([...all.reverse(), ...(air > 0 ? [[Math.floor(co2), air, 'CO₂'] as const] : [])]
    .map(([has, needs, name]) => `<span style="white-space:nowrap; color:${has >= needs ? '#2fe6a0' : '#ff8a50'};">${Math.min(has, needs)}/${needs} ${esc(name)}</span>`).join(', '));
}

function card(id: string, knit: Knit, state: KnittingState): string {
  return `<div style="display:flex; gap:9px; padding:9px 10px; border:1px solid rgba(212,168,75,0.35); border-radius:6px; background:rgba(212,168,75,0.07);">${small(knit, state.picture(knit))}
    <div style="min-width:0; display:flex; flex-direction:column; gap:5px;">${panelLine(`<b>${esc(knit.name)}</b>`, 'color:#f0c060; overflow-wrap:anywhere;')}${takesLine(knit, state)}${
  canKnit(knit, state.pack, state.co2) ? panelChips([panelChip('KNIT IT', `knit:${id}`)]) : ''}</div></div>`;
}

function onPart({ on, me, now, blocked, mayStop, sure, picture }: KnittingState): string {
  const rows = rowsDone(on!, now);
  const left = Math.ceil((KNIT_MS - rows * ROW_MS) / 60_000);
  return [
    panelLine(`${on!.by.key === me ? 'IT KNITS YOUR' : `IT KNITS FOR ${esc(on!.by.name.toUpperCase())}:`} <b>${esc(on!.knit.name)}</b>`, 'color:#f0c060;'),
    small(on!.knit, picture(on!.knit)),
    panelBar('ROWS', `${Math.floor(rows)} / ${KNIT_H}`, rows / KNIT_H, '#2fe6a0'),
    rows < KNIT_H ? panelLine(`${left} min to go. It does that by itself: nobody has to stay.`, PANEL_GOOD)
      : blocked ? panelLine(`Done. Its box can’t be put down yet: ${esc(blocked)}.`, PANEL_BAD) : panelLine('Done. Its box is on its way to the floor.', PANEL_GOOD),
    mayStop && rows < KNIT_H ? panelButton(sure ? 'PRESS AGAIN: WHAT IT IS MADE OF COMES BACK IN A CRATE' : '✖ CALL IT OFF', 'off') : '',
  ].join('');
}

/** All of it. */
export function knittingPanelHtml(state: KnittingState): string {
  const { on, kept, refused } = state;
  return [
    panelTitle('🧶 KNITTING MACHINE'),
    refused ? panelLine(refused, PANEL_BAD) : '',
    ...(on ? [onPart(state)] : [
      panelLine('It knits a roll of fabric out of what is in your pack. Cotton grows at a plant rack.'),
      ...(kept.length > 0 ? [panelLine('YOUR KNITS'), ...kept.map(({ id, knit }) => card(id, knit, state))]
        : [panelLine('Draw a pattern of your own with KNIT-CAD, on a computer desk, and SAVE it there: then it is here, too.')]),
      panelLine('IT COMES WITH'), ...PATTERNS.map((knit, i) => card(`own${i}`, knit, state)),
    ]),
  ].join('');
}

/** Which knit a button is for. */
export const knitOf = (id: string, kept: KnittingState['kept']): Knit | undefined =>
  kept.find((one) => one.id === id)?.knit ?? PATTERNS.find((_, i) => id === `own${i}`);

/** 📦 What there is to say of a roll of fabric in its box. */
export const rollWords = (knit: Knit, goods: OreCount, src: string): string => [
  panelLine(`🧶 <b>${esc(knit.name)}</b>, a roll of fabric${isPattern(knit) ? '' : `, drawn by ${esc(knit.by.name)}`}. It is made of ${esc(oreList(goods))}.`, 'color:#e0e2ee;'),
  small(knit, src),
].join('');
