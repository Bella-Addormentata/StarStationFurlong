/**
 * 🧶 The KNITTING MACHINE in words: what its panel says (knittingUI.ts), and what there is to say of a roll of fabric in
 * its box to whoever is at that (benchPanel.ts boxPart).
 *
 * A pattern has no colours: it is knitted of the yarns that players put on the machine's four places, and is shown in those.
 *
 * Pure: strings in, HTML out. Pinned by knittingPanel.test.ts.
 */

import { escapeHtml as esc } from './htmlEscape';
import { KNIT_H, NO_YARNS, YARNS, takesOf, type Knit, type Loaded, type Pattern, type Seen } from './knit';
import { KNIT_MS, PATTERNS, ROW_MS, canKnit, isPattern, knitOf, rowsDone, type Knitting } from './knitting';
import type { NotKnitted, NotPlaced } from './knittingHere';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { oreList, spoolsIn, type OreCount } from './ore';
import { cssOf, yarnInfo, type YarnKind } from './yarn';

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
  /** Which yarn is on each of the machine's four places, and how many spools there are of what is on it. */
  places: Loaded;
  spools: OreCount;
  /** The yarn that their fox has in its paws, and all that is in its backpack. */
  hand: YarnKind | null;
  pack: OreCount;
  refused: string;
  /** A small picture of a knit, or of a pattern, as an address, or '' where none can be drawn. */
  picture(knit: Seen): string;
}

/** Why nothing was begun, for whoever pressed that. */
export const knitRefusal = (why: NotKnitted): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'That can’t be made here any more.',
  busy: 'Somebody was quicker: the machine is at work already.',
  lacks: 'There is not enough yarn on the machine for it.',
  unsaved: 'Your pack cannot be saved in this browser, so nothing was begun.',
}[why]);
/** …and why a spool stays where it is. */
export const placeRefusal = (why: NotPlaced): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'The machine is not here any more.',
  busy: 'The machine is at work. Its yarn stays on until that is done.',
  none: 'There is nothing in your paws to put there.',
  enough: 'There is as much of that yarn on it as it holds.',
  shut: 'Somebody else put that yarn there: it is theirs to take off.',
  full: 'Your pack has no room for the yarn that is on there.',
  unsaved: 'Your pack cannot be saved in this browser, so nothing was moved.',
}[why]);

const small = (name: string, src: string): string =>
  (src ? `<img src="${esc(src)}" alt="${esc(name)}" width="96" height="72" style="flex:none; image-rendering:pixelated; border:1px solid rgba(212,168,75,0.35);">` : '');

const spoolsWords = (n: number): string => `${n} ${n === 1 ? 'spool' : 'spools'}`;

/** What a pattern takes: "2/3 YARN 1", what there is too little of in amber. */
function takesLine(pattern: Pattern, { places, spools }: KnittingState): string {
  const takes = takesOf(pattern);
  // (What is on two places is there once.)
  const left = { ...spools };
  return panelLine(takes.flatMap((needs, no) => {
    if (needs === 0) return [];
    const kind = places[no];
    const has = kind ? Math.min(needs, left[kind]) : 0;
    if (kind) left[kind] -= has;
    return [`<span style="white-space:nowrap; color:${has >= needs ? '#2fe6a0' : '#ff8a50'};">${has}/${needs} YARN ${no + 1}</span>`];
  }).join(', '));
}

/** A cone of yarn, or where one goes. */
const cone = (kind: YarnKind | null): string => {
  const shape = 'flex:none; width:22px; height:28px; clip-path:polygon(32% 0, 68% 0, 100% 100%, 0 100%);';
  return `<i style="${shape} background:${kind ? cssOf(yarnInfo(kind).color) : 'rgba(212,168,75,0.18)'};"></i>`;
};
const place = (no: number, { places, spools, hand }: KnittingState): string => {
  const kind = places[no];
  const does = hand && hand !== kind ? 'put your yarn there' : kind ? 'take it off' : 'nothing is on it';
  return `<button type="button" data-press="place:${no}" aria-label="YARN ${no + 1}: ${kind ? esc(`${yarnInfo(kind).name}, ${spoolsWords(spools[kind])}`) : 'empty'}. Press: ${does}." style="display:flex; flex-direction:column; align-items:center; gap:4px; min-width:0; padding:7px 3px; border:1px solid ${hand ? 'rgba(47,230,160,0.75)' : 'rgba(212,168,75,0.35)'}; border-radius:7px; background:${hand ? 'rgba(47,230,160,0.08)' : 'rgba(212,168,75,0.06)'}; color:#d4a84b; font:inherit; font-size:9px; line-height:1.25; cursor:pointer;"><b>YARN ${no + 1}</b>${cone(kind)}<span style="overflow-wrap:anywhere;${kind ? ` color:${yarnInfo(kind).css};` : ''}">${kind ? `${esc(yarnInfo(kind).name.replace(/ yarn$/, ''))}<br>${spoolsWords(spools[kind])}` : 'EMPTY'}</span></button>`;
};

/** Load it: what is in their paws, and the four places. */
function yarnsPart(state: KnittingState): string {
  const { hand, pack, places } = state;
  const have = spoolsIn(pack);
  const isEmpty = places.every((kind) => kind === null);
  return [
    `<div style="display:grid; grid-template-columns:repeat(${YARNS}, minmax(0, 1fr)); gap:5px;">${NO_YARNS.map((_, no) => place(no, state)).join('')}</div>`,
    hand ? panelLine(`🧵 In your paws: <b>${esc(yarnInfo(hand).name)}</b>, ${spoolsWords(pack[hand])}. Click a place for it, on the machine or here.`, `color:${yarnInfo(hand).css};`)
      : have.length > 0 ? panelLine(`Take yarn out of your backpack, and click a place for it.${isEmpty ? '' : ' Click yarn that is on the machine to take it off.'}`)
        : panelLine(isEmpty ? 'You have no yarn with you. Take some out of a crate, or spin some at a SPINNING MACHINE.' : 'Click yarn that is on the machine to take it off.'),
    have.length > 0 ? panelChips([...have.map((kind) => panelChip(esc(`${pack[kind]} ${yarnInfo(kind).name.replace(/ yarn$/, '').toUpperCase()}`), `hold:${kind}`, kind === hand, yarnInfo(kind).css)), ...(hand ? [panelChip('PUT IT AWAY', 'hold:')] : [])]) : '',
  ].join('');
}

function card(id: string, pattern: Pattern, state: KnittingState): string {
  const { places, spools, picture } = state;
  return `<div style="display:flex; gap:9px; padding:9px 10px; border:1px solid rgba(212,168,75,0.35); border-radius:6px; background:rgba(212,168,75,0.07);">${small(pattern.name, picture({ stitches: pattern.stitches, yarns: places }))}
    <div style="min-width:0; display:flex; flex-direction:column; gap:5px;">${panelLine(`<b>${esc(pattern.name)}</b>`, 'color:#f0c060; overflow-wrap:anywhere;')}${takesLine(pattern, state)}${
  canKnit(knitOf(pattern, places), spools) ? panelChips([panelChip('KNIT IT', `knit:${id}`)]) : ''}</div></div>`;
}

function onPart({ on, me, now, blocked, mayStop, sure, picture }: KnittingState): string {
  const rows = rowsDone(on!, now);
  const left = Math.ceil((KNIT_MS - rows * ROW_MS) / 60_000);
  return [
    panelLine(`${on!.by.key === me ? 'IT KNITS YOUR' : `IT KNITS FOR ${esc(on!.by.name.toUpperCase())}:`} <b>${esc(on!.knit.name)}</b>`, 'color:#f0c060;'),
    small(on!.knit.name, picture(on!.knit)),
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
      panelLine('It knits a roll of fabric out of four spools of yarn.'),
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
  small(knit.name, src),
].join('');
