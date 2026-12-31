/**
 * 🤝 A swap between two players in words: the panel at the mat (swapUI.ts), what the PACK page
 * says of it (packApp.ts), and what the two are told as something happens (main.ts tendMats).
 *
 * Pure: strings in, HTML out. Pinned by swapPanel.test.ts.
 */

import { amountChips } from './cratePanel';
import type { Amount } from './cratePanel';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { booksIn } from './booksTold';
import { coverImage } from './coverPaint';
import { oreAndMore, oreName, oreTotal, kindsIn, rollsIn } from './ore';
import type { OreCount, OreKind } from './ore';
import { PACK_LIMIT } from './orePack';
import { rollPicture } from './rollPanel';
import { canSwap, otherSide } from './swaps';
import type { Offer } from './swaps';
import type { Swap, SwapNews } from './swapsHere';

export interface SwapState {
  swap: Swap;
  /** Is the other one in the room? */
  here: boolean;
  pack: OreCount;
  /** How much of a kind the player can put on their side, or take back from there. */
  fits(way: 'in' | 'out', kind: OreKind): number;
  /** Units that the ship around them can still carry. */
  left: number;
  amount: Amount;
  /** Why nothing came of the last button, if so. */
  refused: string;
}

/** The button that says OK has all of what that is to in its name: it is to that, or to nothing
 *  (swapUI.ts). */
export const okTo = ({ deal, lie, put }: Omit<Offer, 'at'>): string => `ok:${deal.n}:${put}:${JSON.stringify([lie.a, lie.b])}`;

/** All of a side in a line of its own, 🧶 with a picture of what is on each roll of fabric, 📖 and of each book. */
const sideLine = (ore: OreCount): string => {
  const pictures = [...rollsIn(ore).map((kind) => rollPicture(kind, 56)), ...booksIn(ore).map((kind) => coverImage(kind, 42))].join('');
  return panelLine(oreTotal(ore) > 0 ? `${oreAndMore(ore)}.` : 'Nothing yet.', 'color:#e0e2ee;') + (pictures && `<div style="display:flex; flex-wrap:wrap; gap:6px;">${pictures}</div>`);
};
const heading = (text: string): string => `<div style="font-size:11px; font-weight:800; letter-spacing:1px; color:#F0C060;">${text}</div>`;

function chips(way: 'in' | 'out', { swap: { lie, side }, pack, fits, amount }: SwapState): string[] {
  return kindsIn(way === 'in' ? pack : lie[side]).flatMap((info) => {
    const units = Math.min(fits(way, info.kind), amount === 'all' ? Infinity : amount);
    return units > 0 ? [panelChip(`${way === 'in' ? '+' : '−'} ${units} ${oreName(info, units).toUpperCase()}`, `${way}:${info.kind}:${units}`, undefined, info.css)] : [];
  });
}

/** The player's own side: what is on it, and what they can put there or take back. */
function yours(state: SwapState): string[] {
  const { swap: { lie, side, ok, bound }, pack, left } = state;
  const now = sideLine(lie[side]);
  if (ok[side] || bound) return [now];
  const [into, out] = [chips('in', state), chips('out', state)];
  return [
    now,
    into.length + out.length > 0 ? amountChips(state.amount) : '',
    into.length > 0 ? panelChips(into) : oreTotal(pack) === 0 ? panelLine('There is nothing in your pack to put here.') : left < 1 ? panelLine('The ship can carry no more ore, on a mat either.', PANEL_BAD) : panelLine('There is no more room on your side.'),
    out.length > 0 ? panelChips(out) : '',
  ];
}

/** What there is to say OK to, or to wait for. */
function agreeing({ swap, here }: SwapState): string[] {
  const { other, side, lie, ok, bound, asked } = swap;
  const [name, theirs] = [esc(other.name), otherSide(side)];
  if (asked) return [panelLine(here ? `You take your OK back. ${name}’s game will let you go in a moment.` : 'You take your OK back.')];
  const back = panelButton('TAKE BACK YOUR OK', 'not');
  if (ok[side]) return [panelLine(here ? `You said OK. Both sides change hands as soon as ${name} says OK, too.` : `You said OK. ${name} has to be here for the swap.`, PANEL_GOOD), back];
  // (What they said OK to is not what lies there any more, and the other's game has not said so yet.)
  if (bound) return [panelLine(`${name} has changed something.`, PANEL_BAD), back];
  if (!canSwap(lie)) return [panelLine('Once there is something on both sides, both of you say OK to it. Then they change hands at the same moment.')];
  return [
    panelButton(`OK: ${esc(oreAndMore(lie[side]).toUpperCase())} FOR ${esc(oreAndMore(lie[theirs]).toUpperCase())}`, okTo(swap)),
    panelLine(ok[theirs] ? `${name} says OK to this. If you do, too, both sides change hands.` : 'Nothing changes hands until both of you have said OK to the same.', ok[theirs] ? PANEL_GOOD : undefined),
  ];
}

/** What is the player's by now, or the other's, and was not taken yet. And what they had twice, as
 *  two games of theirs had not heard of each other: nothing else would say where that goes. */
function waiting({ swap: { waits, side, other, owes: { put, get } }, pack }: Pick<SwapState, 'swap' | 'pack'>): string[] {
  const [own, theirs] = [waits[otherSide(side)], waits[side]];
  return [
    oreTotal(own) > 0 ? panelLine(`${oreAndMore(own)} on ${esc(other.name)}’s side: that is yours now.`, PANEL_GOOD) + (oreTotal(pack) < PACK_LIMIT ? panelButton('TAKE IT', 'take') : panelLine('Your pack is full.', PANEL_BAD)) : '',
    oreTotal(theirs) > 0 ? panelLine(`${esc(other.name)} still has to take ${oreAndMore(theirs)} from your side.`) : '',
    oreTotal(put) > 0 ? panelLine(`You took back ${oreAndMore(put)} that you had given away by then. What you put down makes up for that first.`, PANEL_BAD) : '',
    oreTotal(get) > 0 ? panelLine(`You took ${oreAndMore(get)} from ${esc(other.name)}’s side twice. That goes off what you get next.`, PANEL_BAD) : '',
  ];
}

export function swapPanelHtml(state: SwapState): string {
  const { swap: { other, side, lie }, here, pack, refused } = state;
  const name = esc(other.name.toUpperCase());
  const held = oreTotal(pack);
  return [
    panelTitle(`🤝 SWAP WITH ${name}`),
    here ? '' : panelLine(`${esc(other.name)} is not here now. What is on the mat stays there.`, PANEL_BAD),
    ...waiting(state),
    heading('YOU GIVE'),
    ...yours(state),
    heading(`${name} GIVES`),
    sideLine(lie[otherSide(side)]),
    ...agreeing(state),
    refused ? panelLine(refused, PANEL_BAD) : '',
    panelBar('YOUR PACK', `${held} / ${PACK_LIMIT}`, held / PACK_LIMIT, '#2fe6a0'),
  ].filter(Boolean).join('');
}

/** On the PACK page: what there is between the player and somebody, as far as anything lies there. */
export function swapLines({ swap: { other, side, lie, waits } }: Pick<SwapState, 'swap'>): string[] {
  const [name, theirs] = [esc(other.name), otherSide(side)];
  return [
    oreTotal(lie[side]) > 0 ? `You put down ${oreAndMore(lie[side])}.` : '',
    oreTotal(lie[theirs]) > 0 ? `${name} put down ${oreAndMore(lie[theirs])}.` : '',
    oreTotal(waits[theirs]) > 0 ? `${oreAndMore(waits[theirs])} on ${name}’s side: that is yours now.` : '',
    oreTotal(waits[side]) > 0 ? `${name} still has to take ${oreAndMore(waits[side])}.` : '',
  ].filter(Boolean);
}

/** To anybody else who clicks it. */
export const betweenTwo = (names: readonly string[]): string => `🤝 This is between ${names.join(' and ')}.`;

/** What the player hears of. */
export function swapWords(one: SwapNews): string {
  const { name } = one.other;
  if (one.is === 'wants') return `🤝 ${name} wants to swap something with you. Click the mat on the floor.`;
  if (one.is === 'off') return `🤝 ${name} has changed something at your swap, so your OK is off.`;
  const waits = oreTotal(one.rest) > 0 ? oreAndMore(one.rest) : '';
  if (one.is === 'waits') return `🤝 There is something for you on the mat from your swap with ${name}: ${waits}.`;
  return `🤝 You gave ${name} ${oreAndMore(one.gave)} and got ${oreAndMore(one.got)}.${waits ? ` Your pack is full, so ${waits} ${oreTotal(one.rest) === 1 ? 'waits' : 'wait'} on the mat.` : ''}`;
}
