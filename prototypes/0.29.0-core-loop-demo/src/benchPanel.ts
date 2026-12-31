/**
 * 🛠️ A bench in words: what its panel says (benchUI.ts), and what there is to say of a machine in its
 * box to whoever is at that (crateUI.ts).
 *
 * Pure: strings in, HTML out. Pinned by benchPanel.test.ts.
 */

import type { NotMade, NotRepaired, NotUnpacked } from './benchHere';
import { GROUPS, asksFor, boxedName, hangsOutside, lacksGadgets, looseWords, recipeFor, recipesAt, skillAt, skillFor, sourceFor, type AskedTool, type AtBench, type BenchKind, type BenchRecipe, type Group } from './benchRecipes';
import { GADGETS, NO_GADGETS, cargoList, type Gadgets } from './cargo';
import { garmentPart, madeBy } from './closetPanel';
import { madeOf } from './crates';
import type { Garment } from './garment';
import { garmentImage, garmentPicture } from './garmentPicture';
import { escapeHtml as esc } from './htmlEscape';
import type { Knit } from './knit';
import { knitPicture } from './knitPaint';
import { rollWords } from './knittingPanel';
import { laborMsFor } from './labor';
import { PANEL_BAD, PANEL_GOOD, panelBar, panelButton, panelChip, panelChips, panelLine, panelTitle } from './machinePanel';
import { CANCEL_WORDS, MATERIALS, jobIdOf, percentDone, materialList, progressAt, stepName, totalHours, type MakeBuild, type Materials, type ModuleBuild } from './moduleBuild';
import { noOre, upper, type OreCount } from './ore';
import { brokenIn100, lostOf, oneMoreIn100, quickly } from './skills';
import { PART_ICONS, PART_NAMES, partIn, tightWords } from './suit';
import { LAYERS } from './suitLayers';
import { brokenWith, helpWords, isMadeTool, timesWith, type Tools } from './tools';

export interface BenchState {
  bench: BenchKind;
  /** What the player makes at it, with what they have done up to this moment… */
  own: ModuleBuild<MakeBuild> | null;
  /** …and what others make at it. */
  others: ReadonlyArray<ModuleBuild<MakeBuild>>;
  /** Which of those the player lends a hand with. */
  helps: string | null;
  at: AtBench;
  /** 📈 How good the player is at it, and how far on the way to the next level. */
  skill: { level: number; way: number };
  /** 🔧 The tools that there are in the room. */
  tools: Tools;
  /** How many robots here are set to Construction. */
  robots: number;
  /** Why the box of something that is done can't be put down yet. */
  blocked(job: string): string | null;
  /** The button that calls it off was pressed once. */
  sure: boolean;
  /** What the player made here last, 📈 whether it came out broken, 🔧 and whether it is a tool, 🔌 or lies in a crate
   *  as it is, 🧱 to be carried to a LATHE or a MILL. */
  made: { name: string; broken: boolean; tool?: boolean; outside?: boolean; loose?: boolean; block?: boolean } | null;
  /** Which of what can be made here they look at, where that is more than a few. */
  group: Group | typeof BOOKS.group;
  /** 📖 What there is to say of paper and books, at a WORKBENCH (bookBench.ts, HTML). */
  books?: string;
  refused: string;
}

/** 📖 What is made there of what the player carries, and not of building materials. */
export const BOOKS = { group: 'book', name: 'PAPER AND BOOKS' } as const;

const TOOL_NAMES: Readonly<Record<AskedTool, string>> = { wrench: 'hex wrench', scanner: 'hull scanner' };

/** Why nothing was begun, for whoever pressed that. */
export const makeRefusal = (why: NotMade, bench: BenchKind): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'That can’t be made here any more.',
  busy: 'You are making something at this bench already.',
  lacks: 'There is not enough to make it of any more.',
  'no tool': `There is no ${TOOL_NAMES[asksFor(bench, {}) ?? 'wrench']} in this room any more.`,
  records: 'This room has too many building records to add another one.',
  unsaved: 'Your pack cannot be saved in this browser, so nothing was begun.',
}[why]);

/** Why a box stays shut. */
export const unpackRefusal = (why: NotUnpacked, ship = false): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'Somebody was quicker: it is not in there any more.',
  shut: 'It is not yours to open.',
  broken: 'It came out broken: it has to be repaired first.',
  'not yours': 'It can only be unpacked where you may change the room. Carry it to a module of yours.',
  unknown: 'Only a newer version of the game knows what is in it.',
  route: `The route of this ${ship ? 'ship' : 'module'} lets no such thing come aboard now.`,
  'no floor': 'There is not enough free floor for it near you.',
  'no hull': 'There is no free place for it on the outside of this module: it hangs on a wall, clear of the doors, the windows, and what is there already.',
  'no trunk': 'It goes into a trunk, and there is none in this room. One can be made at a WORKBENCH.',
  have: 'There is one like it in the trunk here already.',
  'no stand': 'It goes onto a SUIT STAND, and there is none in this room. One can be made at a WORKBENCH.',
  hangs: 'There is one on the SUIT STAND here already. Take that off first, if this one is better.',
  under: 'What goes under it is not on the SUIT STAND yet: a space suit is put together from the inside out.',
  unsaved: 'Your pack cannot be saved in this browser, so it stays in its box.',
}[why]);

/** 📈 Why nothing was repaired. */
export const repairRefusal = (why: NotRepaired): string => ({
  coming: 'This room is still coming in: try again in a moment.',
  gone: 'Somebody was quicker: there is nothing to repair any more.',
  shut: 'It is not yours to open.',
  lacks: 'There is not enough to repair it with any more.',
  unsaved: 'Your pack cannot be saved in this browser, so nothing was repaired.',
}[why]);

const minutes = (hours: number): string => `${Math.max(1, Math.ceil(laborMsFor(hours) / 60_000))} min`;

/** "🔩 4/4 …": what there is against what it takes, what there is too little of in amber. */
function needsLine(needs: Materials, have: Materials, also: Gadgets = NO_GADGETS, own: Gadgets = NO_GADGETS): string {
  const line = (icon: string, there: number, asked: number, one: string, many: string): string =>
    `<span title="${esc(many)}" style="display:inline-block; margin-right:14px; white-space:nowrap; color:${there >= asked ? '#2fe6a0' : '#ff8a50'};">${icon} ${Math.min(there, asked)}/${asked} ${esc(asked === 1 ? one : many)}</span>`;
  return panelLine([
    ...MATERIALS.filter(({ kind }) => needs[kind] > 0).map(({ kind, icon, one, many }) => line(icon, have[kind], needs[kind], one, many)),
    ...GADGETS.map((info) => [info, also[info.kind] ?? 0, own[info.kind] ?? 0] as const).filter(([, asked]) => asked > 0).map(([info, asked, there]) => line(info.icon, there, asked, info.one, info.many)),
  ].join(' '));
}

function recipeCard(recipe: BenchRecipe, { bench, at, skill, tools }: BenchState): string {
  const { makes, name, icon, does, needs, also, gives, hours, level } = recipe;
  const source = sourceFor(recipe, at);
  // (Short of both, it is the fuller of the two that they read of.)
  const have = source === 'crates' || !at.room ? at.crates : at.room;
  const broken = brokenWith(tools, brokenIn100(level, skill.level));
  // 🔧 (Without any tool for it, it says how long it would take with that.)
  const asks = asksFor(bench, recipe);
  const times = timesWith(tools, asks);
  const more = gives && skillFor(makes) === 'electronics' ? Math.round(oneMoreIn100(gives, skill.level)) : 0;
  return `<div style="padding:9px 10px; border:1px solid rgba(212,168,75,0.35); border-radius:6px; background:rgba(212,168,75,0.07); display:flex; flex-direction:column; gap:5px;">${[
    panelLine(`<b>${icon} ${esc(name.replace(/^an? /, '').toUpperCase())}</b> · ${minutes(quickly(hours, skill.level) * (times ?? 1))}`, 'color:#f0c060;'),
    panelLine(esc(does)),
    broken > 0 ? panelLine(`${broken} in 100 come out broken as you make them now, and none from ASSEMBLY ${level} on. What is broken can be repaired.`) : '',
    more > 0 ? panelLine(`In ${more} of 100 tries one more comes out, as good as you are at it.`) : '',
    needsLine(needs, have, also, at.gadgets),
    times === null ? panelLine(`🔧 It takes a ${TOOL_NAMES[asks!]}.`, PANEL_BAD)
      : source ? panelChips([panelChip(`MAKE IT${at.room && source === 'crates' ? ', OUT OF YOUR CRATES' : ''}`, `make:${makes}`)]) : '',
  ].join('')}</div>`;
}

/** 🔧 What the tools in the trunk do for whoever makes something here. */
function toolsLine({ bench, tools }: BenchState): string {
  const asks = asksFor(bench, {});
  const times = timesWith(tools, asks);
  if (times === null) {
    return panelLine(bench === 'workbench' ? '🔧 There is no tool in this room, and all but a trunk takes a hex wrench. One comes with each trunk, so make that first, or bring one in.'
      : `🔧 There is no tool in this room, and this takes a ${TOOL_NAMES[asks!]}. One comes with each trunk, and a WORKBENCH makes those.`, PANEL_BAD);
  }
  return [
    asks && times > 1 ? panelLine(`🔧 There is no ${TOOL_NAMES[asks]} here. The multitool does it as well, but takes half as long again.`) : '',
    ...(bench === 'electronics-bench' ? [] : helpWords(tools).map((words) => panelLine(words, PANEL_GOOD))),
  ].join('');
}

/** What it is made of comes from there. */
function sourceLine({ room, crates }: AtBench): string {
  if (room) return panelLine('It is made of this room’s building materials, or of those in crates of your own here.');
  const any = MATERIALS.some(({ kind }) => crates[kind] > 0);
  return any ? panelLine('It is made of the building materials in your own crates here.')
    : panelLine('This room is not yours, so bring your own building materials: put a crate of yours down here, from the PACK page of your phone. A workshop makes them of ore, right into that crate.', PANEL_BAD);
}

function stepsPart({ record, progress: { step, part } }: ModuleBuild<MakeBuild>): string {
  return record.steps.map((_, i) => {
    const done = i < step ? 1 : i === step ? part : 0;
    return panelBar(`${i < step ? '✓' : i === step ? '▸' : '·'} ${esc(stepName('make', i))}`, i < step ? 'done' : i === step ? `${Math.floor(part * 100)}%` : '', done, i < step ? '#2fe6a0' : '#d4a84b');
  }).join('');
}

/** How long it is until it is done, with the player at it, these robots, and whoever else lends a hand. */
const leftLine = ({ record, hours, crew, hands = 0 }: ModuleBuild<MakeBuild>, robots: number): string => {
  const helpers = Math.max(0, hands - 1);
  const all = [helpers > 0 && (helpers === 1 ? 'another player' : `${helpers} other players`), crew.length > 0 && (crew.length === 1 ? 'a robot' : `${crew.length} robots`)].filter(Boolean);
  const at = all.length > 0 ? ` with ${all.join(' and ')}` : '';
  return panelLine(`🔨 You are at work on it${at}: ${minutes(Math.max(0, totalHours(record.steps) - hours) / (1 + helpers + crew.length))} to go, for as long as you stay here.`, PANEL_GOOD)
    + panelLine(robots === 0 ? 'A robot in this room that is set to Construction helps you, and goes on when you leave.' : crew.length === 0 ? 'The robots here are busy with something older.' : 'You can leave it to them, too.');
};

function ownPart(state: BenchState): string {
  const own = state.own!;
  const job = jobIdOf(own.record);
  const { press, sure } = CANCEL_WORDS.make;
  const blocked = state.blocked(job);
  return [
    panelLine(`<b>YOU ARE MAKING ${esc(own.record.name.toUpperCase())}</b> · ${percentDone(own)}%`, 'color:#f0c060;'),
    stepsPart(own),
    own.state !== 'built' ? leftLine(own, state.robots) : blocked ? panelLine(`Done. Its box can’t be put down yet: ${esc(blocked)}.`, PANEL_BAD) : panelLine('Done. Its box is on its way to the floor.', PANEL_GOOD),
    panelButton(state.sure ? sure : `✖ ${press}`, 'off'),
  ].join('');
}

function othersPart({ others, own, helps }: BenchState): string {
  return others.map((one) => {
    const [job, { by, name }] = [jobIdOf(one.record), one.record];
    const on = helps === job;
    return panelLine(`${esc(by.name)} makes ${esc(name)} here, ${percentDone(one)}%.${on ? ' You lend a hand.' : ''}`, on ? PANEL_GOOD : undefined)
      + (own || one.state === 'built' ? '' : panelChips([panelChip(on ? 'STOP HELPING' : 'LEND A HAND', on ? 'help:' : `help:${job}`)]));
  }).join('');
}

/** 📈 How good they are at it. */
const skillPart = ({ bench, skill: { level, way } }: BenchState): string =>
  panelBar(`📈 YOUR ${skillAt(bench).toUpperCase()}`, `${level}`, way, '#d4a84b')
  + (level > 0 ? '' : panelLine(`It grows with what you make. The better you are, the quicker you are done, and the ${bench === 'electronics-bench' ? 'more often one more comes out' : 'fewer machines come out broken'}.`));

/** What can be made here, and the buttons to pick from what, where that is more than one group. */
function recipesPart(state: BenchState): string {
  const all = recipesAt(state.bench);
  const groups = GROUPS.filter(({ group }) => all.some((one) => one.group === group));
  const shown = groups.find(({ group }) => group === state.group) ?? groups[0];
  const some = all.filter(({ group }) => group === shown.group);
  const books = state.books !== undefined && state.group === BOOKS.group;
  const chips = [...groups, ...(state.books === undefined ? [] : [BOOKS])];
  return (chips.length > 1 ? panelChips(chips.map(({ group, name }) => panelChip(name, `group:${group}`, group === (books ? BOOKS.group : shown.group)))) : '')
    + (books ? state.books : (some.some((recipe) => lacksGadgets(recipe, state.at.gadgets)) ? panelLine('🔌 Motors and control boards come out of crates of your own in this room. An ELECTRONICS BENCH makes them, or somebody sells some on the MARKET.') : '')
    + some.map((recipe) => recipeCard(recipe, state)).join(''));
}

/** All of it. */
export function benchPanelHtml(state: BenchState): string {
  const { bench, own, at, made, refused } = state;
  return [
    panelTitle({ workbench: '🛠️ WORKBENCH', workshop: '🏭 MADE AT THE WORKSHOP', 'electronics-bench': '🔌 ELECTRONICS BENCH' }[bench]),
    !made ? '' : made.loose ? panelLine(`✅ ${esc(made.name)} in a crate of yours here. ${looseWords(made.block ? 'block' : 'motor')}`, PANEL_GOOD)
      : made.broken ? panelLine(`⚠️ ${esc(upper(made.name))} came out broken. Step up to its box beside the bench to repair it.`, PANEL_BAD)
      : panelLine(`✅ ${esc(upper(made.name))} is in its box beside the bench. Step up to that to ${made.tool ? 'put it in the trunk, for everybody here' : made.outside ? 'fit it to the outside here, or to carry it to the module that it is for' : 'unpack it, or to carry it to where it is to stand'}.`, PANEL_GOOD),
    refused ? panelLine(refused, PANEL_BAD) : '',
    own ? ownPart(state) : '',
    othersPart(state),
    skillPart(state),
    own && state.books !== undefined ? panelTitle(`📖 ${BOOKS.name}`) + state.books : '',
    own ? '' : (state.books !== undefined && state.group === BOOKS.group ? '' : toolsLine(state) + sourceLine(at)) + recipesPart(state),
  ].join('');
}

/** The same with so much more done, ms, as the room doesn't know of yet. */
export function withHands<B extends ModuleBuild>(build: B, ms: number): B {
  if (build.state === 'built' || ms <= 0) return build;
  const total = totalHours(build.record.steps);
  const hours = Math.min(total, build.hours + ms / laborMsFor(1));
  return { ...build, hours, progress: progressAt(build.record.steps, hours) };
}

/** 📈 What it takes the player to repair something, out of which materials here; the ASSEMBLY that it takes to do that
 *  with a pipe, and theirs. */
export interface ToRepair {
  needs: Materials;
  at: AtBench;
  asks: number;
  level: number;
}

function repairPart({ needs, at, asks, level }: ToRepair, open: boolean): string {
  const source = sourceFor({ needs }, at);
  const have = source === 'crates' || !at.room ? at.crates : at.room;
  return [
    panelLine('⚠️ It came out broken, and does nothing until it is repaired. That always works.', PANEL_BAD),
    open ? panelLine('To repair it takes:') + needsLine(needs, have) : '',
    open && source ? panelButton(`REPAIR IT${at.room && source === 'crates' ? ', OUT OF YOUR CRATES' : ''}`, 'repair') : '',
    open && !source ? panelLine(at.room ? 'There is not enough of that here, and not in crates of your own here either.' : 'Bring that in a crate of your own, and put it down here.') : '',
    level >= asks ? panelLine(`With your ASSEMBLY ${level} a single pipe will do.`, PANEL_GOOD)
      : panelLine(`Somebody with ASSEMBLY ${asks} or more repairs it with a single copper pipe. Yours is ${level}.`),
  ].join('');
}

/** 👩‍🚀 …and of a part of a space suit in its. */
function suitPart(
  { kind, parts, goods, garment }: { kind: string; parts: Materials; goods?: OreCount; garment?: Garment },
  { why, open, sure, repair }: { why: NotUnpacked | null; open: boolean; sure: boolean; repair: ToRepair | null }, apart: string,
): string {
  const part = partIn({ kind, garment })!;
  return [
    panelLine(`${PART_ICONS[part]} <b>${esc(upper(PART_NAMES[part]))}</b>, in its box${garment ? `, ${esc(madeBy(garment))}` : ''}.`, 'color:#e0e2ee;'),
    panelLine(esc(garment ? LAYERS[garment.cut.shape.suit!].does : recipeFor(kind)!.does)),
    garment ? garmentImage(garmentPicture(garment), esc(garment.cut.name)) + panelLine(`It is ${tightWords(garment)} tight: the straighter it was cut, the longer the air lasts in it.`) : '',
    repair ? repairPart(repair, open)
      : why ? (why === 'shut' ? '' : panelLine(unpackRefusal(why), why === 'under' || why === 'hangs' ? undefined : PANEL_BAD)) : panelButton('👩‍🚀 HANG IT ON THE SUIT STAND', 'unpack'),
    open ? panelChips([panelChip(sure ? (garment ? 'PRESS AGAIN: ONLY COTTON AND DYES ARE LEFT THEN' : apart) : garment ? 'UNRAVEL IT' : 'TAKE IT APART', 'apart')]) : '',
    garment && goods ? '' : panelLine(`It is made of ${goods ? cargoList(madeOf({ kind, parts, goods })) : materialList(parts)}, and weighs as much.`),
  ].join('');
}

/** 📦 What there is to say of a machine in its box, with what the player can do about it: `why` it stays shut to
 *  them, wherever there may be floor for it, `open` whether it is theirs to open at all, `sure` that they
 *  pressed once to take it apart, and 📈 `repair` what it takes to repair it, if it is broken. */
export function boxPart(
  { kind, parts, broken, goods, knit, garment }: { kind: string; parts: Materials; broken?: true; goods?: OreCount; knit?: Knit; garment?: Garment },
  { why, open, sure, repair = null }: { why: NotUnpacked | null; open: boolean; sure: boolean; repair?: ToRepair | null },
): string {
  const apart = broken ? `PRESS AGAIN: ALL COMES BACK BUT ${materialList(lostOf(parts)).toUpperCase()}` : 'PRESS AGAIN: ONLY ITS MATERIALS ARE LEFT THEN';
  if (partIn({ kind, garment })) return suitPart({ kind, parts, goods, garment }, { why, open, sure, repair }, apart);
  if (garment) return garmentPart(garment, goods ?? noOre(), garmentPicture(garment), { open, sure });
  if (knit) {
    return [
      rollWords(knit, goods ?? noOre(), knitPicture(knit)),
      why ? (why === 'shut' ? '' : panelLine(unpackRefusal(why), why === 'not yours' ? undefined : PANEL_BAD)) : panelButton('LAY IT OUT AS A RUG', 'unpack'),
      open ? panelChips([panelChip(sure ? 'PRESS AGAIN: ONLY COTTON AND DYES ARE LEFT THEN' : 'UNRAVEL IT', 'apart')]) : '',
    ].join('');
  }
  return [
    panelLine(`🛠️ <b>${esc(upper(boxedName(kind)))}</b>, in its box. It is made of ${goods ? cargoList(madeOf({ kind, parts, goods })) : materialList(parts)}, and weighs as much.`, 'color:#e0e2ee;'),
    isMadeTool(kind) || recipeFor(kind)?.group === 'ship' ? panelLine(esc(recipeFor(kind)!.does)) : '',
    repair ? repairPart(repair, open)
      : why ? (why === 'shut' ? '' : panelLine(unpackRefusal(why), why === 'not yours' ? undefined : PANEL_BAD)) : panelButton(isMadeTool(kind) ? '🔧 PUT IT IN THE TRUNK' : hangsOutside(kind) ? '🚀 FIT IT TO THE OUTSIDE HERE' : 'UNPACK IT HERE', 'unpack'),
    open ? panelChips([panelChip(sure ? apart : 'TAKE IT APART', 'apart')]) : '',
  ].join('');
}
