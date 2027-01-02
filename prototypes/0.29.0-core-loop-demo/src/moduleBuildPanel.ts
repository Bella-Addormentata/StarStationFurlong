/**
 * 🏗️ What the screens say about the work on a module (moduleBuild.ts): a door
 * panel shows the steps of the job under way there, or what a new module of
 * the size picked would take, or another length of this one, or fuel tanks and
 * solar panels on its outside, a construction robot's console what its room
 * is at, and the place of a clone vat how far that is.
 * The markup only: the door panel's buttons and gates are docking.ts's, the
 * console is devices.ts's.
 *
 * Pure: pinned by moduleBuildPanel.test.ts.
 */

import { CLONE_TAKES, QUAD_TAKES, amounts } from './cloneCost';
import { whereToDig } from './digSites';
import type { DisassemblyCandidate } from './disassembly';
import { TILE_SIZE, type RoomDims } from './floorPlanDoc';
import { SIDE_NAMES, fittingCount, holdText, isPanel, listed, type HullFitting } from './hullFitting';
import { cellsText, panelSizeText } from './hullPanel';
import { TANK_NAMES, tankKind, tankSizeText } from './hullTank';
import { laborMsFor } from './labor';
import { panelButton, panelLine, panelTitle } from './machinePanel';
import {
  CANCEL_WORDS, MATERIALS, billOf, buildStatusText, busyWith, fittingsOn, jobTitle, materialList, percentDone, stepName, totalHours,
  type BuildStepCost, type HullBuild, type LengthBuild, type Materials, type ModuleBuild,
} from './moduleBuild';
import { QUAD_VAT_STEPS, VAT_STEPS, apartBill, apartSteps, buildSteps, hullBill, hullOffSteps, hullSteps, lengthOf, lengthSteps, ringsBill, sizeText } from './moduleSize';
import { POWER_USE, kw } from './power';


const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const DONE = '#00e676';
const SHORT = '#ffb300';
const FAINT = 'rgba(212,168,75,0.45)';

/** "🔩 24/24 …": each material there is against what it takes, the short ones
 *  in amber. The icon's words are its tooltip. */
export function materialsHtml(have: Materials, need: Materials): string {
  return MATERIALS.filter((m) => need[m.kind] > 0).map((m) => {
    const short = have[m.kind] < need[m.kind];
    return `<span title="${m.many}" style="white-space:nowrap; color:${short ? SHORT : DONE};">${m.icon} ${Math.min(have[m.kind], need[m.kind])}/${need[m.kind]}</span>`;
  }).join(' ');
}

/** Things side by side, the first and the last at the edges. */
export const row = (body: string): string =>
  `<div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">${body}</div>`;

function stepRow(b: ModuleBuild, i: number): string {
  const { step, part } = b.progress;
  const now = i === step;
  const color = i < step ? DONE : now ? '#f0c060' : FAINT;
  const bar = `<span style="flex:0 0 90px; height:5px; border-radius:3px; background:rgba(212,168,75,0.15); overflow:hidden;"><span style="display:block; height:100%; width:${Math.floor((i < step ? 1 : now ? part : 0) * 100)}%; background:${i < step ? DONE : '#d4a84b'};"></span></span>`;
  return row(`<span style="color:${color}; font-weight:${now ? 800 : 400};">${i < step ? '✓' : now ? '▸' : '·'} ${esc(stepName(b.record.kind, i))}</span>${bar}`);
}

/** The box a panel shows while a job is under way there. `blocked` is why
 *  the end of one that is done has to wait, `about` more on the job itself. */
export function buildBoxHtml(b: ModuleBuild, o: { blocked?: string | null; busyWith?: string; about?: string } = {}): string {
  const { kind, name, steps, back } = b.record;
  const materials = back
    ? `<div style="color:${FAINT};">Comes back to this room at the end: ${materialList(back)}.</div>`
    : `<div style="display:flex; flex-wrap:wrap; gap:4px 10px;">${materialsHtml(b.have, billOf(steps))}</div>`;
  return `
    ${row(`<span style="font-size:11px; color:#f0c060;">🏗️ ${esc(jobTitle(kind, name))}</span><b style="color:#f0c060;">${percentDone(b)}%</b>`)}
    ${o.about ? `<div style="line-height:1.4;">${esc(o.about)}</div>` : ''}
    ${steps.map((_, i) => stepRow(b, i)).join('')}
    <div style="line-height:1.4; color:${b.state === 'working' ? DONE : SHORT};">${esc(buildStatusText(b, o))}</div>
    ${materials}`;
}

/** Real minutes `robots` of them take over `steps`. */
export function minutesFor(steps: readonly BuildStepCost[], robots: number): number {
  return Math.ceil(laborMsFor(totalHours(steps)) / robots / 60_000);
}

interface BuildRoom {
  spare: Materials;
  robots: readonly string[];
}

type Joined = Pick<DisassemblyCandidate, 'name' | 'dims' | 'outside' | 'ice' | 'crated' | 'blocked'>;

/** What a job of `steps` takes, and what of it the room has. */
export function jobNeedsHtml(room: BuildRoom, steps: readonly BuildStepCost[]): string {
  const n = room.robots.length;
  const crew = n === 0
    ? `<span style="color:${SHORT};">No construction robot here yet</span>: set a robot to <b>Construction</b> at its charging dock, or have a dock build one.`
    : `<span style="color:${DONE};">${n} construction robot${n === 1 ? '' : 's'} here</span>, so about ${minutesFor(steps, n)} min.`;
  const materials = materialsHtml(room.spare, billOf(steps));
  return `
    <div>One robot takes ${minutesFor(steps, 1)} min, four take ${minutesFor(steps, 4)}. ${crew}</div>
    ${materials && `<div style="display:flex; flex-wrap:wrap; gap:4px 10px;">${materials}</div>
    <div>You can start before all the materials are here: the robots stop where they run out. A workshop makes them out of ore, which ships dig ${whereToDig()}.</div>`}`;
}

/** Under START BUILDING: what a module of this size takes. */
export function buildNeedsHtml(room: BuildRoom, dims: RoomDims): string {
  return `
    <div>The diameter is for good: only taking the module apart changes it. Its length can change later, with an end cap off.</div>
    ${jobNeedsHtml(room, buildSteps(dims))}
    <div>🧑‍🏭 Or build it by hand, without a robot: carry crates with its parts into an airlock, go outside in a space suit, and fit each where its ghost shows. A SHEET ROLLER and a PIPE BENDER make panels and tubes that fit at once.</div>`;
}

/** With TAKE APART: what that takes and gives back, or what stands in its way. */
export function apartNeedsHtml(room: BuildRoom, m: Joined): string {
  return `
    <div><b style="color:#f0c060;">🔧 ${esc(m.name)}</b>, ${sizeText(m.dims)}</div>
    ${m.blocked ? `<div style="color:${SHORT};">It can't be taken apart now: ${esc(m.blocked)}.</div>` : `
    <div>The robots can take it apart. Its ${materialList(apartBill(m.dims, m.outside))} come back to this room${m.outside.length > 0 ? `, those of the ${fittingCount(m.outside)} on it too` : ''}, and what is inside goes with it.${m.ice > 0 ? ` So does the water of the ${m.ice.toLocaleString('en-US')} ice that went in there, unless that is taken out there first.` : ''}${m.crated > 0 ? ` 📦 There is something in crates there: ${m.crated.toLocaleString('en-US')} unit${m.crated === 1 ? '' : 's'}. Have that taken out first.` : ''}</div>
    ${jobNeedsHtml(room, apartSteps(m.dims, m.outside))}`}`;
}

const metres = (tiles: number): string => `${tiles * TILE_SIZE} m`;

/** What is done to this module's length, at the end the players call `end`. */
export function lengthText({ dims, to }: Pick<LengthBuild, 'dims' | 'to'>, end: string): string {
  return `The cap at ${end} comes off, and the module gets ${metres(lengthOf(to))} long: it was ${metres(lengthOf(dims))}.`;
}

/** Under THIS MODULE'S LENGTH: what the length picked takes or gives back, or
 *  what stands in its way. */
export function lengthNeedsHtml(room: BuildRoom, { dims, to }: Pick<LengthBuild, 'dims' | 'to'>, end: string, blocked: string | null): string {
  const more = lengthOf(to) - lengthOf(dims);
  if (more === 0) {
    return `<div>The robots can take an end cap off, put ${metres(1)} of module in there or take it out, and close it again. The diameter is for good: only taking the whole module apart changes that.</div>`;
  }
  return `
    <div>The cap at ${esc(end)} comes off, ${metres(Math.abs(more))} of module ${more > 0 ? 'goes in' : 'comes out'} there, and the cap goes back on. What hangs on that end or stands against it goes along; the rest of the room stays as it is.</div>
    ${blocked ? `<div style="color:${SHORT};">That can't be done now: ${esc(blocked)}.</div>` : `
    ${more < 0 ? `<div>${materialList(ringsBill(dims, to))} come back to this room.</div>` : ''}
    ${jobNeedsHtml(room, lengthSteps(dims, to))}`}`;
}

/** What these are good for: what the tanks among them hold, or else the cells of
 *  the panels. */
function goodFor(fittings: readonly HullFitting[]): string {
  const tanks = fittings.flatMap((f) => (isPanel(f) ? [] : [f]));
  return tanks.length > 0 ? `room for ${holdText(tanks)}` : cellsText(fittings.flatMap((f) => (isPanel(f) ? [f] : [])));
}

/** The sizes of these, each once, ⚗️ and of each kind of tanks for itself, with
 *  what there is to say of the ones that have it. */
function bySize(fittings: readonly HullFitting[], say: (alike: HullFitting[], size: string) => string): string {
  const sizeOf = (f: HullFitting): string => (isPanel(f) ? panelSizeText(f) : tankSizeText(f));
  const alike = new Map<string, HullFitting[]>();
  for (const f of fittings) {
    const key = `${sizeOf(f)} ${isPanel(f) ? '' : tankKind(f)}`;
    alike.set(key, [...(alike.get(key) ?? []), f]);
  }
  return [...alike.values()].map((of) => say(of, sizeOf(of[0]))).join('; ');
}

const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);

/** Which tanks or panels outside a job is on, for one who looks at the end of
 *  the module the players call `end`. */
export function hullText(job: HullBuild, end: string): string {
  const which = bySize(fittingsOn(job), (alike, size) =>
    `${size}${isPanel(alike[0]) || tankKind(alike[0]) === 'fuel' ? '' : `, for ${TANK_NAMES[tankKind(alike[0])]}`}: ${listed(alike.map(({ side }) => SIDE_NAMES[side]))}`);
  return `${which}, as seen from ${end}. ${capital(goodFor(fittingsOn(job)))}.`;
}

const cantBe = (blocked: string): string => `<div style="color:${SHORT};">That can't be done now: ${esc(blocked)}.</div>`;

/** Under TANKS OUTSIDE and SOLAR PANELS OUTSIDE: what those picked to be built
 *  are good for and what they take, or what stands in the way of that. `inAll`:
 *  what more there is to say of the module once they are there. */
export function hullUpHtml(room: BuildRoom, fittings: readonly HullFitting[], blocked: string | null, inAll = ''): string {
  return `
    <div><b style="color:#f0c060;">${bySize(fittings, (alike, size) => `${fittingCount(alike)}, ${size}`)}</b>: ${goodFor(fittings)}. ${inAll}</div>
    ${blocked ? cantBe(blocked) : jobNeedsHtml(room, hullSteps(fittings))}`;
}

/** The same of those picked to come off, and what they give back. */
export function hullOffHtml(room: BuildRoom, fittings: readonly HullFitting[], blocked: string | null, inAll = ''): string {
  return `
    <div><b style="color:#ff8a80;">${fittingCount(fittings)} to come off</b>: ${goodFor(fittings)} less. ${inAll}</div>
    ${blocked ? cantBe(blocked) : `
    <div>${materialList(hullBill(fittings))} come back to this room.</div>
    ${jobNeedsHtml(room, hullOffSteps(fittings))}`}`;
}

/** A line of text on a robot's console. */
export const line = (text: string, color = '#2fe6a0'): string => `<div style="font-size:9.5px; line-height:1.45; color:${color};">${text}</div>`;

/** The same on a construction robot's console: each module joined here that
 *  nothing is being done to, with a TAKE APART of its own (`data-take-apart`).
 *  `pressed` is the one whose button was pressed once. */
export function takeApartHtml({ builds, robots }: Pick<BuildRoom, 'robots'> & { builds: readonly ModuleBuild[] }, modules: ReadonlyArray<Joined & { roomId: string }>, pressed: string | null): string {
  return modules.filter((m) => !builds.some((b) => b.record.roomId === m.roomId)).map((m) => {
    const sure = pressed === m.roomId;
    const min = minutesFor(apartSteps(m.dims, m.outside), Math.max(1, robots.length));
    const button = pressHere(`data-take-apart="${esc(m.roomId)}"`, sure ? 'PRESS AGAIN' : 'TAKE APART', sure);
    return row(`${line(`🔧 ${esc(m.name)}, ${sizeText(m.dims)}${m.blocked ? `: can't be taken apart now, ${esc(m.blocked)}.` : `, about ${min} min to take apart.${sure ? " It can't be put back afterwards, and what is inside goes with it." : ''}`}`, '#d4a84b')}${m.blocked ? '' : button}`);
  }).join('');
}

/** The button of a line on a robot's console: gold for what is built. */
const pressHere = (attr: string, text: string, sure = false, color = '#ff8a80', wash = '255,138,128'): string =>
  `<button ${attr} type="button" style="flex-shrink:0; border-radius:6px; border:1px solid ${color}; background:rgba(${wash},${sure ? 0.25 : 0.08}); color:${color}; font-family:inherit; font-size:9px; font-weight:800; padding:4px 8px; cursor:pointer;">${text}</button>`;

/** 🧬 A clone vat and a quad vat that the room's robots could build, each with what it takes, and its
 *  button (`data-build-vat`: which). */
export function vatOfferHtml(room: BuildRoom): string {
  const offer = (name: string, which: string, steps: readonly BuildStepCost[], about = ''): string => `${row(`${line(name, '#d4a84b')}${pressHere(`data-build-vat="${which}"`, 'BUILD IT', false, '#2fe6a0', '47,230,160')}`)}
    <div style="display:flex; flex-direction:column; gap:4px; font-size:9.5px; line-height:1.45; color:rgba(212,168,75,0.75);">${about}${jobNeedsHtml(room, steps)}</div>`;
  return offer('🧬 A clone vat, in this room', 'one', VAT_STEPS)
    + offer('🧬 A quad vat, in this room', 'quad', QUAD_VAT_STEPS, `<div>Four tanks in a row. A clone takes ${amounts(QUAD_TAKES)} there, where one out of a clone vat takes ${amounts(CLONE_TAKES)}. It needs 10 by 2 m of floor and ${kw(POWER_USE['quad-vat'])}.</div>`);
}

/** 🧬 Beside the place where they build one: the steps of it, and for whoever may
 *  call it off a button that is pressed twice (`job` is what it says). */
export function vatSiteHtml(b: ModuleBuild | undefined, o: { blocked?: string | null; busyWith?: string; mayCancel?: boolean; job?: string; sure?: boolean }): string {
  if (!b) return `${panelTitle('🧬 VAT')}${panelLine('Nothing is being built here any more.')}`;
  const { press, sure } = CANCEL_WORDS[b.record.kind];
  return `<div style="display:flex; flex-direction:column; gap:8px; font-size:10.5px;">${buildBoxHtml(b, { ...o, about: "The robots build it out of this room's materials. It can be moved in EDIT ROOM meanwhile." })}</div>
    ${o.mayCancel ? panelButton(o.sure ? sure : `✖ ${press}`, o.job) : ''}`;
}

/** A construction robot's console: each module its room is at work on, and
 *  which of them this robot is on. */
export function robotBuildHtml(builds: readonly ModuleBuild[], dockId: string, parked: boolean): string {
  if (builds.length === 0) {
    return line("🏗️ Nothing to build here now. Start a module at a free door's computer: this robot joins in by itself, and more robots finish sooner.");
  }
  const busy = busyWith(builds);
  return builds.map((b) => {
    const on = b.crew.includes(dockId);
    return `<div style="height:6px; border-radius:3px; background:rgba(212,168,75,0.15); overflow:hidden;">
        <div style="height:100%; width:${percentDone(b)}%; background:#2fe6a0;"></div></div>
      ${line(`🏗️ ${esc(jobTitle(b.record.kind, b.record.name))}, ${percentDone(b)}%${on ? ' · this robot is on it' : ''}: ${esc(buildStatusText(b, { busyWith: busy }))}`)}`;
  }).join('') + (parked ? line('⏸ This robot is parked: ▶ START puts it back to work.', '#ff8a50') : '');
}
