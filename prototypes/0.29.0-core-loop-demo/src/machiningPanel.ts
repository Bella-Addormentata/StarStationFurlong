/**
 * ⚙️ A LATHE and a MILL in words: what their panel says (machiningUI.ts), and the bar over the metal while the player is at work.
 *
 * Pure: strings in, HTML out. Pinned by machiningPanel.test.ts.
 */

import { cargoInfo } from './cargo';
import { escapeHtml as esc } from './htmlEscape';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { partInfo, partsAt, slipOf, type HandStep, type MetalMachine, type MetalPart, type StepWords } from './machining';
import type { OnMetal } from './machiningDoc';
import type { NotCut } from './machiningHere';
import { MILLING } from './milling';
import { upper } from './ore';
import { SKILLS, TOP } from './skills';
import { TURNING } from './turning';

export const stepWords = (part: MetalPart): readonly StepWords[] => (part === 'valve' ? MILLING : TURNING[part]);

export interface MachiningState {
  machine: MetalMachine;
  /** What somebody makes there, and whether it is the player's to go on with. */
  on: OnMetal | null;
  own: boolean;
  /** Why the crate of what is done can't be put down yet. */
  blocked: string | null;
  mayStop: boolean;
  sure: boolean;
  /** What it is set up for, the blocks that are in it, whether they may begin with those, and what the player has in their paws. */
  part: MetalPart;
  units: number;
  mayCut: boolean;
  hand: number;
  /** What they just made. */
  made: MetalPart | null;
  level: number;
  /** 📐 There is a CALIPER GAUGE in the trunk of the room (tools.ts). */
  gauge: boolean;
  refused: string;
}

const NAMES: Readonly<Record<MetalMachine, { title: string; says: string; where: string }>> = {
  lathe: { title: '🌀 LATHE', says: 'It turns the metal, and you hold the tools to it: follow the line.', where: 'in its chuck' },
  mill: { title: '🧊 MILL', says: 'You take the cutter over the metal: keep beside the line.', where: 'in its vise' },
};
const blocks = (n: number): string => `${n} metal ${n === 1 ? 'block' : 'blocks'}`;

/** Why nothing came of it, for whoever pressed that. */
export const cutRefusal = (why: NotCut): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'That can’t be made here any more.',
  busy: 'Somebody was quicker: there is something in it already.',
  none: 'You have no metal block in your paws. Take one at a crate that has some.',
  enough: 'All the metal that it takes is in it.',
  blocks: 'There are too many metal blocks in it for that. Put them down first.',
  shut: 'The metal in it is not yours.',
  lacks: 'There is no copper pipe here to weld it up with: neither among this room’s building materials, nor in a crate of yours here.',
  unsaved: 'Your pack cannot be saved in this browser, so everything stays where it is.',
}[why]);

/** What there is to choose, and what it takes. */
function choosePart({ machine, part, units, mayCut, hand }: MachiningState): string[] {
  const all = partsAt(machine);
  const { name, does, blocks: takes } = partInfo(part);
  const lacks = takes - units;
  return [
    panelLine(NAMES[machine].says),
    all.length > 1 ? panelLine('WHAT DO YOU MAKE?') + panelChips(all.map((one) => panelChip(`${cargoInfo(one.part)!.gadget ? ICONS[one.part] : ''} ${one.name.replace(/^an? /, '').toUpperCase()}`, `part:${one.part}`, one.part === part))) : '',
    panelLine(`<b>${esc(upper(name))}</b>. ${esc(does)} ${stepWords(part).length} steps, all by hand.`, 'color:#f0c060;'),
    panelBar('METAL IN IT', `${units} / ${takes}`, Math.min(1, units / takes), '#cfd6de'),
    lacks > 0 && hand > 0 ? panelButton(`PUT IN ${blocks(Math.min(lacks, hand)).toUpperCase()}`, 'put') : '',
    lacks > 0 && hand === 0 ? panelLine(`Bring ${blocks(lacks)}: take ${lacks === 1 ? 'it' : 'them'} in your paws at a crate, and put ${lacks === 1 ? 'it' : 'them'} in here. A WORKSHOP casts metal blocks out of steel beams and copper pipes.`) : '',
    lacks <= 0 && mayCut ? panelButton('BEGIN', 'begin') : '',
    units > 0 && mayCut ? panelChips([panelChip('PUT THE METAL DOWN', 'down')]) : '',
  ];
}
const ICONS: Readonly<Record<MetalPart, string>> = { nozzle: '🔥', bell: '🚀', cylinder: '🛢️', valve: '🔧', ring: '⭕' };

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

const madePart = (made: MetalPart): string[] => [
  panelLine(`${ICONS[made]} You made ${esc(partInfo(made).name)}. ${partInfo(made).gives === 1 ? 'It is' : 'They are'} in a crate of yours here. A WORKBENCH in the same room takes ${partInfo(made).gives === 1 ? 'it' : 'them'} out of that, or you sell ${partInfo(made).gives === 1 ? 'it' : 'them'} on the MARKET.`, PANEL_GOOD),
];

const { name: METALWORK, icon } = SKILLS.find(({ skill }) => skill === 'metalwork')!;
/** 📈 How steady they are at it. */
const steady = (level: number): string => `${icon} ${METALWORK} ${level}: ${level === 0 ? 'what you cut teaches you, and then your hand is steadier.' : `past the line you go ${Math.round(100 * (1 - slipOf(level, new Set())))}% less far${level < TOP ? '.' : ', and nobody is steadier.'}`}`;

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

/** The bar over the metal: what to do next, and how. */
export function metalBarHtml({ job, stage }: OnMetal, { part, flaws, says }: Pick<HandStep, 'part' | 'flaws' | 'says'>, { again, sure, refused }: { again: boolean; sure: boolean; refused: string }): string {
  const steps = stepWords(job.part);
  const step = steps[stage.step];
  if (!step) return '';
  const [how, bad] = sure ? ['Press ✖ again to call it off: the metal goes back into a crate.', true]
    : refused ? [refused, true]
      : flaws > 0 ? ['It is cut too deep where it is red. Weld that up with a copper pipe, and cut it again.', true]
        : says === 'chips' ? ['Chips jam the drill: pull it back out.', true] : [step.how, false];
  return `<div style="flex:1 1 260px; min-width:0;">${panelLine(`<b>${step.name}</b> <span style="color:#b8a57a;">${stage.step + 1} OF ${steps.length}</span>`, 'color:#f0c060; font-size:12px;')}${
    panelLine(how, bad ? PANEL_BAD : undefined)}<div style="margin-top:6px;">${panelBar(esc(partInfo(job.part).name.toUpperCase()), `${Math.floor(100 * part)}%`, part, flaws > 0 ? '#ff8a50' : '#2fe6a0')}</div></div>${
    panelChips([...(flaws > 0 ? [panelChip('🔥 WELD IT UP (1 COPPER PIPE)', 'weld', undefined, '#ffb27a')] : []), ...(again ? [panelChip('AS LAST TIME', 'again')] : []), panelChip('LATER', 'later'), panelChip(sure ? '✖ SURE?' : '✖', 'off', undefined, '#ff8a50')])}`;
}
