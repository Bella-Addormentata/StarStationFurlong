/**
 * 🔧 BUILD A ROBOT, on a charging dock's console (devices.ts createRobotDockUI): what one takes of the
 * room's materials, and how far those are that the dock is building.
 *
 * Pure: it only draws. Pinned by dockBuildPanel.test.ts.
 */

import { AMBER, GREEN, RED, button, line, row, title } from './dockCrewPanel';
import { whereToDig } from './digSites';
import { laborMsFor } from './labor';
import { anyMaterials, eachKind, materialList } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { materialsHtml } from './moduleBuildPanel';
import { ROBOT } from './recipes';

export interface DockBuild {
  /** Those that it is building, the one that it is at first: the number that each has at the dock, how far
   *  it is, 0 to 1, and how long until it is ready. */
  building: ReadonlyArray<{ id: string; number: number; part: number; ms: number }>;
  /** What there is of the room's materials beside what its open builds will use. */
  spare: Materials;
  /** The dock has as many robots as it takes. */
  full: boolean;
  /** Its line has the floor for one more. */
  fits: boolean;
  owner: boolean;
  /** The robot whose CANCEL was pressed once: the next press does it. */
  pressedOnce: string | null;
}

const minutes = (ms: number): string => `${Math.max(1, Math.ceil(ms / 60_000))} min`;

/** Its buttons are `data-build-robot`, and `data-cancel-robot` with a robot. `escape`: for what a peer
 *  may have written. */
export function dockBuildHtml({ building, spare, full, fits, owner, pressedOnce }: DockBuild, escape: (s: string) => string): string {
  const under = building.map(({ id, number, part, ms }, i) => `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
      ${line(`🔧 ROBOT ${number}: ${part > 0 || i === 0 ? `${Math.floor(part * 100)}%` : 'up next'}, ready in ${minutes(ms)}`, GREEN)}
      ${owner ? button(`data-cancel-robot="${escape(id)}"`, pressedOnce === id ? 'PRESS AGAIN: ITS MATERIALS COME BACK' : '✕ CANCEL', RED) : ''}
    </div>
    <div style="height:6px; border-radius:3px; background:rgba(212,168,75,0.15); overflow:hidden;"><div style="height:100%; width:${Math.floor(part * 100)}%; background:${GREEN};"></div></div>`).join('');
  if (!owner) return under && title('ROBOTS BEING BUILT') + under;
  const short = eachKind((k) => Math.max(0, ROBOT.takes[k] - spare[k]));
  const says = full ? line('This dock has all the robots that it takes.', AMBER)
    : anyMaterials(short) ? line(`The room is short of ${materialList(short)} for one. A workshop makes them out of ore, which ships dig ${whereToDig()}, and crates bring them from other modules.`, AMBER)
      : fits ? '' : line('There is no floor for one more in line here: it would wait beside it, and not touch the charger.', AMBER);
  return title('BUILD A ROBOT') + under
    + `<div style="display:flex; flex-wrap:wrap; gap:4px 10px; font-size:10px;">${materialsHtml(spare, ROBOT.takes)} <span style="white-space:nowrap;">⏱ ${minutes(laborMsFor(ROBOT.hours))}</span></div>`
    + says + (full || anyMaterials(short) ? '' : row([button('data-build-robot', `🔧 BUILD ${building.length > 0 ? 'ONE MORE' : 'A ROBOT'}`)]))
    + line('It can do any job. Its dock goes on with it when nobody is here.');
}
