/**
 * 🧶 The KNITTING MACHINE in words: what its panel says (knittingUI.ts), and what there is to say of a roll of fabric in
 * its box to whoever is at that (benchPanel.ts boxPart).
 *
 * A pattern has no colours: whoever is at the machine chooses what its four yarns are, and sees every pattern in those.
 *
 * Pure: strings in, HTML out. Pinned by knittingPanel.test.ts.
 */

import { escapeHtml as esc } from './htmlEscape';
import { DYES, KNIT_H, YARNS, dyeOf, dyed, takesOf, type Dye, type DyeId, type Knit, type Pattern, type YarnNo, type Yarns } from './knit';
import { KNIT_MS, PATTERNS, ROW_MS, canKnit, goodsOf, isPattern, rowsDone, type Knitting } from './knitting';
import type { NotKnitted } from './knittingHere';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { ORES, isRare, noOre, oreInfo, oreList, type OreCount } from './ore';
import { rareWhere } from './rareWords';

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
  /** The patterns that they drew and kept, the newest first, by their ids. */
  kept: ReadonlyArray<{ id: string; knit: Pattern }>;
  /** What the machine is loaded with, and which of its yarns they choose a colour for. */
  yarns: Yarns;
  yarn: YarnNo;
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

/** "2/4 cotton": what there is of what is wanted, what there is too little of in amber. */
function thereIs(goods: OreCount, air: number, { pack, co2 }: Pick<KnittingState, 'pack' | 'co2'>): string {
  // (Cotton first.)
  const all = ORES.filter(({ kind }) => goods[kind] > 0).sort((a, b) => Number(b.kind === 'cotton') - Number(a.kind === 'cotton'));
  return [...all.map(({ kind, name }) => [pack[kind], goods[kind], name] as const), ...(air > 0 ? [[Math.floor(co2), air, 'CO₂'] as const] : [])]
    .map(([has, needs, name]) => `<span style="white-space:nowrap; color:${has >= needs ? '#2fe6a0' : '#ff8a50'};">${Math.min(has, needs)}/${needs} ${esc(name)}</span>`).join(', ');
}
const takesLine = (knit: Knit, state: KnittingState): string => panelLine(thereIs(goodsOf(knit), takesOf(knit).co2, state));

/** What a yarn of that colour takes, and where there is some of it, if it is rare. */
function dyeLine(no: YarnNo, dye: Dye, state: KnittingState): string {
  const rare = dye.ores.find(isRare);
  const goods = { ...noOre(), ...Object.fromEntries(dye.ores.map((ore) => [ore, 1])) };
  return panelLine(`YARN ${no + 1}: <b>${esc(dye.name)}</b>, ${thereIs(goods, dye.co2 ?? 0, state) || 'as cotton is by itself'}${rare ? `. There is ${esc(oreInfo(rare).name)} ${esc(rareWhere(rare, state.now))}` : ''}.`);
}

const colour = ({ color }: Dye): string => `#${color.toString(16).padStart(6, '0')}`;
/** A button with something of a colour on it: a cone of yarn, or what that can be dyed. */
const pick = (what: string, on: boolean, looks: string, words: string): string =>
  `<button type="button" data-press="${what}" aria-pressed="${on}" style="display:flex; align-items:center; justify-content:center; gap:6px; min-width:0; min-height:36px; padding:4px; border:1px solid ${on ? 'rgba(47,230,160,0.9)' : 'rgba(212,168,75,0.3)'}; border-radius:7px; background:${on ? 'rgba(47,230,160,0.18)' : 'rgba(212,168,75,0.06)'}; color:${on ? '#2fe6a0' : '#d4a84b'}; font:inherit; font-size:9px; font-weight:800; line-height:1.2; cursor:pointer;"><i style="flex:none; ${looks}"></i><span>${words}</span></button>`;
const grid = (columns: number, inside: string): string => `<div style="display:grid; grid-template-columns:repeat(${columns}, minmax(0, 1fr)); gap:5px;">${inside}</div>`;

/** Load it: the four cones, and the colours that the one in hand can be. */
function yarnsPart(state: KnittingState): string {
  const { yarns, yarn } = state;
  return [
    panelLine('LOAD IT WITH YARN'),
    grid(YARNS, yarns.map((id, i) => pick(`yarn:${i}`, i === yarn, `width:18px; height:24px; clip-path:polygon(32% 0, 68% 0, 100% 100%, 0 100%); background:${colour(dyeOf(id))};`, `YARN ${i + 1}`)).join('')),
    grid(3, DYES.map((dye) => pick(`dye:${dye.id}`, dye.id === yarns[yarn], `width:13px; height:13px; border-radius:3px; border:1px solid rgba(255,255,255,0.25); background:${colour(dye)};`, dye.name)).join('')),
    dyeLine(yarn, dyeOf(yarns[yarn]), state),
  ].join('');
}
/** What it is loaded with once one of the buttons there was pressed. */
export const reloaded = (yarns: Yarns, yarn: YarnNo, dye: string): Yarns =>
  yarns.map((was, i) => (i === yarn ? DYES.find(({ id }) => id === dye)?.id ?? was : was) as DyeId) as unknown as Yarns;

function card(id: string, pattern: Pattern, state: KnittingState): string {
  const knit = dyed(pattern, state.yarns);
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
      yarnsPart(state),
      ...(kept.length > 0 ? [panelLine('YOUR PATTERNS'), ...kept.map(({ id, knit }) => card(id, knit, state))]
        : [panelLine('Draw a pattern of your own with KNIT-CAD, on a computer desk, and SAVE it there: then it is here, too.')]),
      panelLine('IT COMES WITH'), ...PATTERNS.map((knit, i) => card(`own${i}`, knit, state)),
    ]),
  ].join('');
}

/** Which pattern a button is for. */
export const patternOf = (id: string, kept: KnittingState['kept']): Pattern | undefined =>
  kept.find((one) => one.id === id)?.knit ?? PATTERNS.find((_, i) => id === `own${i}`);

/** 📦 What there is to say of a roll of fabric in its box. */
export const rollWords = (knit: Knit, goods: OreCount, src: string): string => [
  panelLine(`🧶 <b>${esc(knit.name)}</b>, a roll of fabric${isPattern(knit) ? '' : `, drawn by ${esc(knit.by.name)}`}. It is made of ${esc(oreList(goods))}.`, 'color:#e0e2ee;'),
  small(knit, src),
].join('');
