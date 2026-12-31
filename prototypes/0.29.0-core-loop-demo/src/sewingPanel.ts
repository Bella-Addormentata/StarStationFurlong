/**
 * ✂️ The SEWING BENCH in words: what its panel says (sewingUI.ts), and the bar over the table while the player is at work.
 *
 * Pure: strings in, HTML out. Pinned by sewingPanel.test.ts.
 */

import { notOnWords } from './closetPanel';
import type { NotOn } from './closetHere';
import { isReady } from './cuts';
import { garmentImage } from './garmentPicture';
import { PIECE_NAMES, wrongIn, type Cut, type Garment } from './garment';
import { escapeHtml as esc } from './htmlEscape';
import type { Knit } from './knit';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import type { RollKind } from './rollKinds';
import { cutBy, nextOf, stepsOf, stopped } from './sewing';
import type { OnBench } from './sewingDoc';
import type { NotSewn } from './sewingHere';
import { SKILLS, goodFor } from './skills';

export interface SewingState {
  /** What is on the bench. */
  on: OnBench | null;
  /** …which is the player's to go on with. */
  own: boolean;
  /** Why the box of what is done can't be put down yet. */
  blocked: string | null;
  now: number;
  /** May the player call it off, and did they press for that once? */
  mayStop: boolean;
  sure: boolean;
  /** The rolls of fabric that they have with them, the one in their paws first, and which of them they have picked. */
  rolls: ReadonlyArray<{ id: RollKind; knit: Knit }>;
  roll: RollKind | null;
  /** The garments that they drew, the newest first, and the ones that every bench has, each with a name of its own here. */
  cuts: ReadonlyArray<{ id: string; cut: Cut }>;
  /** What they have just sewn, and why they can't have it on. */
  sewn: Garment | null;
  notOn: NotOn | null;
  level: number;
  /** 🔧 There are good shears in the trunk of the room (tools.ts). */
  shears: boolean;
  refused: string;
  /** A picture of a knit, or of a fox in a garment, as an address: '' while there is none. */
  picture(of: { knit: Knit; cut?: Cut } | Garment): string;
}

/** Why nothing was begun, for whoever pressed that. */
export const sewRefusal = (why: NotSewn): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'That can’t be made here any more.',
  busy: 'Somebody was quicker: something is on the bench already.',
  'no roll': 'You don’t have that roll with you any more.',
  unsaved: 'Your pack cannot be saved in this browser, so everything stays where it is.',
  crooked: 'Its pieces can’t all be cut out as they lie. Move them in SEW-CAD.',
}[why]);

const { name: TAILORING, icon } = SKILLS.find(({ skill }) => skill === 'tailoring')!;

function rollChip({ id, knit }: SewingState['rolls'][number], { roll, picture }: SewingState): string {
  const src = picture({ knit });
  return panelChip(`${src ? `<img src="${esc(src)}" alt="" width="40" height="30" style="display:block; margin:0 auto 4px; image-rendering:pixelated;">` : ''}${esc(knit.name)}`, `roll:${id}`, roll === id);
}

function card({ id, cut }: SewingState['cuts'][number], state: SewingState): string {
  const knit = state.rolls.find((roll) => roll.id === state.roll)?.knit;
  const fits = wrongIn(cut).size === 0;
  return `<div style="display:flex; gap:9px; padding:9px 10px; border:1px solid rgba(212,168,75,0.35); border-radius:6px; background:rgba(212,168,75,0.07);">${
    knit ? garmentImage(state.picture({ knit, cut }), esc(cut.name)) : ''}
    <div style="min-width:0; display:flex; flex-direction:column; gap:5px;">${panelLine(`<b>${esc(cut.name)}</b>`, 'color:#f0c060; overflow-wrap:anywhere;')}${
  fits ? '' : panelLine('Not all of its pieces can be cut out as they lie: move them in SEW-CAD.', PANEL_BAD)}${
  fits && knit ? panelChips([panelChip('✂️ MAKE IT', `sew:${id}`)]) : ''}</div></div>`;
}

/** What there is to choose. */
function choosePart(state: SewingState): string[] {
  const { rolls, cuts } = state;
  const own = cuts.filter(({ cut }) => !isReady(cut));
  const has = cuts.filter(({ cut }) => isReady(cut));
  return [
    panelLine('Cut a garment out of a roll of fabric, and sew it together, all by hand. A KNITTING MACHINE makes such rolls.'),
    rolls.length === 0 ? panelLine('You have no fabric with you. Take a roll off a pile or out of a crate, and carry it here in your paws.', PANEL_BAD) : panelLine('THE FABRIC') + panelChips(rolls.map((roll) => rollChip(roll, state))),
    ...(own.length > 0 ? [panelLine('YOUR GARMENTS'), ...own.map((one) => card(one, state))] : [panelLine('Draw one of your own with SEW-CAD, on a computer desk, and SAVE it there: then it is here, too.')]),
    panelLine('IT COMES WITH'), ...has.map((one) => card(one, state)),
  ];
}

/** How long a FABRIC CUTTER takes yet. */
export const cutterLeft = (ms: number): string => (ms > 59_000 ? `${Math.ceil(ms / 60_000)} min to go` : `${Math.max(1, Math.ceil(ms / 1000))} s to go`);

/** What is left of it, if it is called off now. */
const leaves = ({ cut }: OnBench['stage']): string => (cut.length > 0 ? 'only what it is made of is left then' : 'the roll lies beside the bench again then');

/** What somebody else is at, or what can't be put down yet. */
function onPart({ on, own, now, blocked, mayStop, sure, picture }: SewingState): string[] {
  const { sewing } = on!;
  const machine = cutBy(sewing, on!.stage, now);
  const stage = stopped(sewing, on!.stage, now);
  const { done, all } = stepsOf(sewing, stage);
  return [
    panelLine(`${own ? 'YOU ARE' : `${esc(sewing.by.name.toUpperCase())} IS`} AT WORK ON <b>${esc(sewing.cut.name)}</b>`, 'color:#f0c060;'),
    garmentImage(picture({ knit: sewing.knit, cut: sewing.cut }), esc(sewing.cut.name)),
    panelBar('CUT AND SEWN', `${done} / ${all}`, done / all, '#2fe6a0'),
    machine ? panelLine(`⚙️ The FABRIC CUTTER is at it, ${cutterLeft(machine.left)}. The pieces are sewn here after that, by hand.`, PANEL_GOOD) + (own ? panelChips([panelChip('✂️ CUT THE REST BY HAND', 'hand')]) : '') : '',
    done < all ? '' : blocked ? panelLine(`Done. Its box can’t be put down yet: ${esc(blocked)}.`, PANEL_BAD) : panelLine('Done. Its box is on its way to the floor.', PANEL_GOOD),
    mayStop && done < all ? panelButton(sure ? `PRESS AGAIN: ${leaves(stage).toUpperCase()}` : '✖ CLEAR THE BENCH', 'off') : '',
  ];
}

const sewnPart = ({ sewn, notOn, picture }: SewingState): string[] => [
  panelLine(`🧵 <b>${esc(sewn!.cut.name)}</b> is sewn. It is in its box, beside the bench.`, PANEL_GOOD),
  garmentImage(picture(sewn!), esc(sewn!.cut.name)),
  notOn ? panelLine(notOnWords(notOn), PANEL_BAD) : '',
  panelButton('🧵 PUT IT ON', 'wear'),
  panelChips([panelChip('MAKE ANOTHER', 'more')]),
];

/** All of it. */
export function sewingPanelHtml(state: SewingState): string {
  const { on, refused, sewn, level, shears } = state;
  return [
    panelTitle('✂️ SEWING BENCH'),
    refused ? panelLine(refused, PANEL_BAD) : '',
    ...(on ? onPart(state) : sewn ? sewnPart(state) : choosePart(state)),
    on ? '' : panelLine(`${icon} ${TAILORING} ${level}: ${goodFor('tailoring', level)}`),
    !on && shears ? panelLine('✂️ With the TAILOR’S SHEARS in the trunk your scissors go only half as far astray.', PANEL_GOOD) : '',
  ].join('');
}

/** The bar over the table: what to do next, and how. */
export function workBarHtml({ sewing, stage }: OnBench, { lost, begun, again, cutter, sure }: { lost: boolean; begun: boolean; again: boolean; cutter: boolean; sure: boolean }): string {
  const next = nextOf(sewing, stage);
  const { done, all } = stepsOf(sewing, stage);
  const [what, how] = !next ? ['', '']
    : 'cut' in next ? [`✂️ CUT OUT: ${PIECE_NAMES[next.cut]}`, lost ? 'The scissors wait where you left the line. Go back there.' : begun ? 'Go on around it, to where you began. You can let go and take up the scissors again.' : 'Press on its chalk line, and follow that all the way around.']
      : [`🪡 SEW: ${next.sew.name}`, 'Press, and take the needle from hole to hole.'];
  return `<div style="flex:1 1 240px; min-width:0;">${panelLine(`<b>${what}</b> <span style="color:#b8a57a;">${done + 1} OF ${all}</span>`, 'color:#f0c060; font-size:12px;')}${panelLine(sure ? `Press ✖ again to clear the bench: ${leaves(stage)}.` : how, lost || sure ? PANEL_BAD : undefined)}</div>${
    panelChips([...(cutter && next && 'cut' in next ? [panelChip('⚙️ FABRIC CUTTER', 'cutter')] : []), ...(again ? [panelChip('AS LAST TIME', 'again')] : []), panelChip('LATER', 'later'), panelChip(sure ? '✖ SURE?' : '✖', 'off', undefined, '#ff8a50')])}`;
}
