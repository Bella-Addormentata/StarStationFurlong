/**
 * 🏗️ What the screens say about building a module (moduleBuild.ts): a door
 * panel shows the four steps of the one under way there, or what a new one
 * would take, and a construction robot's console what its room is building.
 * The markup only: the door panel's buttons and gates are docking.ts's, the
 * console is devices.ts's.
 *
 * Pure: pinned by moduleBuildPanel.test.ts.
 */

import {
  BUILD_STEPS, MATERIALS, billOf, buildStatusText, busyWith, moduleBill, percentDone, stepName, totalHours,
  type Materials, type ModuleBuild,
} from './moduleBuild';
import { laborMsFor } from './disassembly';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const DONE = '#00e676';
const SHORT = '#ffb300';
const FAINT = 'rgba(212,168,75,0.45)';

/** "🔩 24/24 …": each material there is against what it takes, the short ones
 *  in amber. The icon's words are its tooltip. */
function materialsHtml(have: Materials, need: Materials): string {
  return MATERIALS.filter((m) => need[m.kind] > 0).map((m) => {
    const short = have[m.kind] < need[m.kind];
    return `<span title="${m.many}" style="white-space:nowrap; color:${short ? SHORT : DONE};">${m.icon} ${Math.min(have[m.kind], need[m.kind])}/${need[m.kind]}</span>`;
  }).join(' ');
}

const row = (body: string): string =>
  `<div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">${body}</div>`;

function stepRow(b: ModuleBuild, i: number): string {
  const { step, part } = b.progress;
  const now = i === step;
  const color = i < step ? DONE : now ? '#f0c060' : FAINT;
  const bar = `<span style="flex:0 0 90px; height:5px; border-radius:3px; background:rgba(212,168,75,0.15); overflow:hidden;"><span style="display:block; height:100%; width:${Math.floor((i < step ? 1 : now ? part : 0) * 100)}%; background:${i < step ? DONE : '#d4a84b'};"></span></span>`;
  return row(`<span style="color:${color}; font-weight:${now ? 800 : 400};">${i < step ? '✓' : now ? '▸' : '·'} ${esc(stepName(i))}</span>${bar}`);
}

/** The box a door panel shows while a module is being built at the door.
 *  `blocked` is why a finished one can't be joined to it yet. */
export function buildBoxHtml(b: ModuleBuild, o: { blocked?: string | null; busyWith?: string } = {}): string {
  return `
    ${row(`<span style="font-size:11px; color:#f0c060;">🏗️ BUILDING <b>${esc(b.record.name)}</b></span><b style="color:#f0c060;">${percentDone(b)}%</b>`)}
    ${b.record.steps.map((_, i) => stepRow(b, i)).join('')}
    <div style="line-height:1.4; color:${b.state === 'working' ? DONE : SHORT};">${esc(buildStatusText(b, o))}</div>
    <div style="display:flex; flex-wrap:wrap; gap:4px 10px;">${materialsHtml(b.have, billOf(b.record.steps))}</div>`;
}

/** Real minutes `robots` of them take over a whole module. */
function minutesFor(robots: number): number {
  return Math.ceil(laborMsFor(totalHours(BUILD_STEPS)) / robots / 60_000);
}

/** Under START BUILDING: what a module takes, and what of it the room has. */
export function buildNeedsHtml(room: { spare: Materials; robots: readonly string[] }): string {
  const n = room.robots.length;
  const crew = n === 0
    ? `<span style="color:${SHORT};">No construction robot here yet</span>: set a robot's charging dock to <b>Build modules</b>, or add one in DEV menu › BUILDING.`
    : `<span style="color:${DONE};">${n} construction robot${n === 1 ? '' : 's'} here</span>, so about ${minutesFor(n)} min.`;
  return `
    <div>One robot takes ${minutesFor(1)} min, four take ${minutesFor(4)}. ${crew}</div>
    <div style="display:flex; flex-wrap:wrap; gap:4px 10px;">${materialsHtml(room.spare, moduleBill())}</div>
    <div>You can start before all the materials are here: the robots stop where they run out.</div>`;
}

/** A construction robot's console: each module its room is building, and
 *  which of them this robot is on. */
export function robotBuildHtml(builds: readonly ModuleBuild[], dockId: string, parked: boolean): string {
  const line = (text: string, color = '#2fe6a0') => `<div style="font-size:9.5px; line-height:1.45; color:${color};">${text}</div>`;
  if (builds.length === 0) {
    return line("🏗️ No module is being built from this room. Start one at a free door's computer: this robot joins in by itself, and more robots finish sooner.");
  }
  const busy = busyWith(builds);
  return builds.map((b) => {
    const on = b.crew.includes(dockId);
    return `<div style="height:6px; border-radius:3px; background:rgba(212,168,75,0.15); overflow:hidden;">
        <div style="height:100%; width:${percentDone(b)}%; background:#2fe6a0;"></div></div>
      ${line(`🏗️ ${esc(b.record.name)}, ${percentDone(b)}%${on ? ' · this robot is on it' : ''}: ${esc(buildStatusText(b, { busyWith: busy }))}`)}`;
  }).join('') + (parked ? line('⏸ This robot is parked: ▶ START puts it back to work.', '#ff8a50') : '');
}
