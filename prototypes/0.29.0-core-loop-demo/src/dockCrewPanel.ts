/**
 * 🔌 Which robots charge at a dock, on its console (devices.ts
 * createRobotDockUI): pick one to program it, have it charge at another dock,
 * bring all the others here, send one away, or 🔧 take one apart that was built.
 *
 * Pure: it only draws. Pinned by dockCrewPanel.test.ts.
 */

import { materialList } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { MAX_AT_DOCK } from './robotDoc';

export interface DockCrew {
  /** The robots here, in the order that they came, each with what it does; 🔧 for one that was built, who had
   *  that done, what it gives back, and whether it is ready. */
  robots: ReadonlyArray<{ id: string; does: string; made?: { by: string; took: Materials; ready: boolean } }>;
  /** The one that the rest of the console is about. */
  picked: string | null;
  /** The room's other docks, by the number that players know them by, how many robots each has, and how
   *  many of those are ready to go. */
  others: ReadonlyArray<{ id: string; number: number; robots: number; ready: number }>;
  /** How many the line has the floor for here. */
  room: number;
  owner: boolean;
  /** The robot whose SEND AWAY was pressed once: the next press does it. */
  pressedOnce: string | null;
}

const GOLD = '#d4a84b';
const DIM = 'rgba(212,168,75,0.6)';
export const GREEN = '#2fe6a0';
export const RED = '#FF8A80';
export const AMBER = '#ffb300';

export const title = (text: string): string => `<div style="font-size:10px; color:${DIM}; letter-spacing:1.5px;">${text}</div>`;
export const line = (text: string, color = DIM): string => `<span style="font-size:9.5px; line-height:1.45; color:${color};">${text}</span>`;
export const button = (data: string, text: string, color = GOLD, on = false): string =>
  `<button ${data} type="button" style="border-radius:6px; border:1px solid ${on ? GREEN : `${color}80`}; background:${on ? 'rgba(47,230,160,0.14)' : 'rgba(212,168,75,0.06)'}; color:${on ? GREEN : color}; font-family:inherit; font-size:9.5px; font-weight:800; padding:6px 9px; cursor:pointer;">${text}</button>`;
export const row = (buttons: readonly string[]): string => (buttons.length > 0 ? `<div style="display:flex; flex-wrap:wrap; gap:6px;">${buttons.join('')}</div>` : '');

const robots = (n: number): string => `${n} robot${n === 1 ? '' : 's'}`;

/** Its buttons are `data-pick-robot`, `data-send-away`, `data-move-to` with a
 *  dock, and `data-bring-all`. `escape`: for what a peer may have written. */
export function dockCrewHtml({ robots: here, picked, others, room, owner, pressedOnce }: DockCrew, escape: (s: string) => string): string {
  const head = title(`ROBOTS THAT CHARGE HERE · ${here.length} OF ${MAX_AT_DOCK}`);
  const elsewhere = others.reduce((sum, dock) => sum + dock.ready, 0);
  const free = MAX_AT_DOCK - here.length;
  const bring = owner && elsewhere > 0 && free > 0
    ? button('data-bring-all', elsewhere === 1 ? '⇠ BRING THE OTHER ROBOT HERE' : `⇠ BRING ${elsewhere <= free ? 'ALL OTHER ROBOTS' : `${free} MORE`} HERE`) : '';
  if (here.length === 0) {
    return head + line(`No robot charges here yet.${owner ? ` Have the dock build one${bring ? ', or bring one over' : ''}.` : ''}`) + row(bring ? [bring] : []);
  }
  const nth = here.findIndex(({ id }) => id === picked);
  const chips = here.length > 1
    ? row(here.map(({ id, does }, i) => button(`data-pick-robot="${escape(id)}"`, `${i + 1} · ${does}`, GOLD, i === nth))) : '';
  const who = here.length > 1 ? `ROBOT ${nth + 1}` : 'THIS ROBOT';
  const made = here[nth]?.made;
  const again = pressedOnce === picked;
  const away = made ? (again ? 'PRESS AGAIN: IT IS GONE, ITS MATERIALS COME BACK' : `🔧 TAKE ${who} APART`)
    : again ? `PRESS AGAIN TO SEND ${who} AWAY` : `✕ SEND ${who} AWAY`;
  // (One that isn't ready is called off where it says how far it is: dockBuildPanel.ts.)
  const move = !owner || nth < 0 || made?.ready === false ? [] : [
    ...others.filter((dock) => dock.robots < MAX_AT_DOCK).map((dock) => button(`data-move-to="${escape(dock.id)}"`, `⇢ ${who} TO DOCK ${dock.number}`)),
    ...(here.length > 1 || made ? [button('data-send-away', away, RED)] : []),
  ];
  const plate = made?.ready ? line(`🔧 Built for ${escape(made.by)}. Taken apart, it gives ${materialList(made.took)} back to the room.`) : '';
  const tight = room < here.filter((robot) => robot.made?.ready !== false).length;
  const says = here.length === 1
    ? 'Several robots can share a dock: they line up, each with a hand on the shoulder of the one in front.'
    : tight
      ? `There is room for ${robots(room)} in line here. The rest wait beside it, and don't touch the charger.`
      : 'They line up here, each with a hand on the shoulder of the one in front.';
  return head + chips + line(says, tight ? AMBER : DIM) + plate + row([...move, ...(bring ? [bring] : [])]);
}
