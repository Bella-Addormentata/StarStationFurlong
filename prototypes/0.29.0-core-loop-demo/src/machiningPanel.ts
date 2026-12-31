/**
 * ⚙️ A LATHE, a MILL, 📜 a SHEET ROLLER and a PIPE BENDER in words: what their panel says (machiningUI.ts), and the bar over the metal while the player is at work.
 *
 * Pure: strings in, HTML out. Pinned by machiningPanel.test.ts.
 */

import { cargoInfo, unitsWords } from './cargo';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { isFormed, partInfo, partsAt, slipOf, type HandStep, type MetalMachine, type MetalPart, type Stock, type StockKind } from './machining';
import type { OnMetal } from './machiningDoc';
import type { NotCut } from './machiningHere';
import { stepWords } from './metalSteps';
import { upper } from './ore';
import { SKILLS, TOP } from './skills';

export interface MachiningState {
  machine: MetalMachine;
  /** What somebody makes there, and whether it is the player's to go on with. */
  on: OnMetal | null;
  own: boolean;
  /** Why the crate of what is done can't be put down yet. */
  blocked: string | null;
  mayStop: boolean;
  sure: boolean;
  /** What it is set up for, what is in it, whether they may begin with that, and what the player has in their paws. */
  part: MetalPart;
  has: Stock | null;
  mayCut: boolean;
  hand: Stock | null;
  /** What they just made. */
  made: MetalPart | null;
  level: number;
  /** 📐 There is a CALIPER GAUGE in the trunk of the room (tools.ts). */
  gauge: boolean;
  refused: string;
}

const NAMES: Readonly<Record<MetalMachine, { title: string; says: string }>> = {
  lathe: { title: '🌀 LATHE', says: 'It turns the metal, and you hold the tools to it: follow the line.' },
  mill: { title: '🧊 MILL', says: 'You take the cutter over the metal: keep beside the line.' },
  'sheet-roller': { title: '📜 SHEET ROLLER', says: 'You take a heavy roll over hull plates, until they are thin and flat.' },
  'pipe-bender': { title: '↪️ PIPE BENDER', says: 'You pull metal through a die, and bend it around a wheel.' },
};
/** Where that comes from. */
const FROM: Readonly<Record<StockKind, string>> = {
  block: 'A WORKSHOP casts metal blocks out of steel beams and copper pipes.',
  ...Object.fromEntries((['plate', 'beam', 'pipe'] as const).map((kind) => [kind, 'A WORKSHOP makes them out of ore, and at a crate you put some of this room’s building materials in.'])) as Record<'plate' | 'beam' | 'pipe', string>,
};

/** Why nothing came of it, for whoever pressed that at a machine that takes this. */
export const cutRefusal = (why: NotCut, of: StockKind = 'block'): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'That can’t be made here any more.',
  busy: 'Somebody was quicker: there is something in it already.',
  none: `You have no ${cargoInfo(of)!.one} in your paws. Take one at a crate that has some.`,
  enough: 'All the metal that it takes is in it.',
  blocks: 'There is other metal in it, or too much of it for that. Put it down first.',
  shut: 'The metal in it is not yours.',
  lacks: 'There is no copper pipe here to weld it up with: neither among this room’s building materials, nor in a crate of yours here.',
  unsaved: 'Your pack cannot be saved in this browser, so everything stays where it is.',
}[why]);

/** What there is to choose, and what it takes. */
function choosePart({ machine, part, has, mayCut, hand }: MachiningState): string[] {
  const all = partsAt(machine);
  const { name, does, of, takes } = partInfo(part);
  const units = has?.kind === of ? has.units : 0;
  const lacks = takes - units;
  const brings = hand?.kind === of ? hand.units : 0;
  return [
    panelLine(NAMES[machine].says),
    all.length > 1 ? panelLine('WHAT DO YOU MAKE?') + panelChips(all.map((one) => panelChip(`${cargoInfo(one.part)!.gadget ? ICONS[one.part] : ''} ${one.name.replace(/^(an?|four) /, '').toUpperCase()}`, `part:${one.part}`, one.part === part))) : '',
    panelLine(`<b>${esc(upper(name))}</b>. ${esc(does)} ${stepWords(part).length} steps, all by hand.`, 'color:#f0c060;'),
    panelBar('METAL IN IT', `${units} / ${takes}`, Math.min(1, units / takes), '#cfd6de'),
    lacks > 0 && brings > 0 ? panelButton(`PUT IN ${unitsWords(of, Math.min(lacks, brings)).toUpperCase()}`, 'put') : '',
    lacks > 0 && brings === 0 ? panelLine(`Bring ${unitsWords(of, lacks)}: take ${lacks === 1 ? 'it' : 'them'} in your paws at a crate, and put ${lacks === 1 ? 'it' : 'them'} in here. ${FROM[of]}`) : '',
    lacks <= 0 && mayCut ? panelButton('BEGIN', 'begin') : '',
    has && mayCut ? panelChips([panelChip('PUT THE METAL DOWN', 'down')]) : '',
  ];
}
const ICONS: Readonly<Record<MetalPart, string>> = { nozzle: '🔥', bell: '🚀', cylinder: '🛢️', valve: '🔧', ring: '⭕', panel: '📜', squaretube: '🔲', roundtube: '↪️' };

/** What somebody else is at, or what can't be put down yet. */
function onPart({ on, own, blocked, mayStop, sure }: MachiningState): string[] {
  const { job, stage } = on!;
  const steps = stepWords(job.part);
  const done = stage.step >= steps.length;
  return [
    panelLine(`${own ? 'YOU ARE' : `${esc(job.by.name.toUpperCase())} IS`} MAKING <b>${esc(partInfo(job.part).name.toUpperCase())}</b>`, 'color:#f0c060;'),
    ...steps.map(({ name }, i) => panelLine(`${i < stage.step ? '✓' : i === stage.step ? '▸' : '·'} ${name}`, i < stage.step ? PANEL_GOOD : undefined)),
    !done ? '' : blocked ? panelLine(`Done. Its crate can’t be put down yet: ${esc(blocked)}.`, PANEL_BAD) : panelLine('Done. Its crate is on its way to the floor.', PANEL_GOOD),
    mayStop && !done ? panelButton(sure ? 'PRESS AGAIN: ONLY THE METAL IS LEFT THEN' : '✖ CALL IT OFF', 'off') : '',
  ];
}

function madePart(made: MetalPart): string[] {
  const { name, does, gives } = partInfo(made);
  const [is, it] = gives === 1 ? ['It is', 'it'] : ['They are', 'them'];
  const then = isFormed(made) ? `${does} You can sell ${it} on the MARKET, too.` : `A WORKBENCH in the same room takes ${it} out of that, or you sell ${it} on the MARKET.`;
  return [panelLine(`${ICONS[made]} You made ${esc(name)}. ${is} in a crate of yours here. ${then}`, PANEL_GOOD)];
}

const { name: METALWORK, icon } = SKILLS.find(({ skill }) => skill === 'metalwork')!;
/** 📈 How steady they are at it. */
const steady = (level: number): string => `${icon} ${METALWORK} ${level}: ${level === 0 ? 'what you make teaches you, and then your hand is steadier.' : `past the line you go ${Math.round(100 * (1 - slipOf(level, new Set())))}% less far${level < TOP ? '.' : ', and nobody is steadier.'}`}`;

/** All of it. */
export function machiningPanelHtml(state: MachiningState): string {
  const { machine, on, made, refused, level, gauge } = state;
  return [
    panelTitle(NAMES[machine].title),
    refused ? panelLine(refused, PANEL_BAD) : '',
    ...(on ? onPart(state) : [...(made ? madePart(made) : []), ...choosePart(state)]),
    on ? '' : panelLine(steady(level)),
    !on && gauge ? panelLine('📐 With the CALIPER GAUGE in the trunk you go only half as far past the line.', PANEL_GOOD) : '',
  ].join('');
}

/** What went too far, and what to do then. */
const TOO_FAR: Readonly<Record<MetalMachine, string>> = {
  lathe: 'It is cut too deep where it is red. Weld that up with a copper pipe, and cut it again.',
  mill: 'It is cut too deep where it is red. Weld that up with a copper pipe, and cut it again.',
  'sheet-roller': 'It is too thin where it is red. Weld that up with a copper pipe, and go on.',
  'pipe-bender': 'It is torn or folded where it is red. Weld that up with a copper pipe, and go on.',
};
/** What the player has to know now, and whether something is wrong. */
const SAYS: Readonly<Record<NonNullable<HandStep['says']>, readonly [string, boolean]>> = {
  chips: ['Chips jam the drill: pull it back out.', true],
  fast: ['Slower: it gets thin like that.', true],
  'let go': ['Now let go.', false],
};

/** The bar over the metal: what to do next, and how. */
export function metalBarHtml({ job, stage }: OnMetal, { part, flaws, says }: Pick<HandStep, 'part' | 'flaws' | 'says'>, { again, sure, refused }: { again: boolean; sure: boolean; refused: string }): string {
  const steps = stepWords(job.part);
  const step = steps[stage.step];
  if (!step) return '';
  const [how, bad] = sure ? ['Press ✖ again to call it off: the metal goes back into a crate.', true]
    : refused ? [refused, true]
      : flaws > 0 ? [TOO_FAR[partInfo(job.part).at], true]
        : says ? SAYS[says] : [step.how, false];
  return `<div style="flex:1 1 260px; min-width:0;">${panelLine(`<b>${step.name}</b> <span style="color:#b8a57a;">${stage.step + 1} OF ${steps.length}</span>`, 'color:#f0c060; font-size:12px;')}${
    panelLine(how, bad ? PANEL_BAD : undefined)}<div style="margin-top:6px;">${panelBar(esc(partInfo(job.part).name.toUpperCase()), `${Math.floor(100 * part)}%`, part, flaws > 0 ? '#ff8a50' : '#2fe6a0')}</div></div>${
    panelChips([...(flaws > 0 ? [panelChip('🔥 WELD IT UP (1 COPPER PIPE)', 'weld', undefined, '#ffb27a')] : []), ...(again ? [panelChip('AS LAST TIME', 'again')] : []), panelChip('LATER', 'later'), panelChip(sure ? '✖ SURE?' : '✖', 'off', undefined, '#ff8a50')])}`;
}
