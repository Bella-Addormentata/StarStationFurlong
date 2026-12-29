/**
 * 🔌 Which robots charge at a dock, on its console (devices.ts
 * createRobotDockUI): pick one to program it, have it charge at another dock,
 * bring all the others here, or send one away.
 *
 * Pure: it only draws. Pinned by dockCrewPanel.test.ts.
 */

import { MAX_AT_DOCK } from './robotDoc';

export interface DockCrew {
  /** The robots here, in the order that they came, each with what it does. */
  robots: ReadonlyArray<{ id: string; does: string }>;
  /** The one that the rest of the console is about. */
  picked: string | null;
  /** The room's other docks, by the number that players know them by, and how many robots each has. */
  others: ReadonlyArray<{ id: string; number: number; robots: number }>;
  /** How many the line has the floor for here. */
  room: number;
  owner: boolean;
  /** The robot whose SEND AWAY was pressed once: the next press does it. */
  pressedOnce: string | null;
}

const GOLD = '#d4a84b';
const DIM = 'rgba(212,168,75,0.6)';
const GREEN = '#2fe6a0';
const RED = '#FF8A80';

const line = (text: string, color = DIM): string => `<span style="font-size:9.5px; line-height:1.45; color:${color};">${text}</span>`;
const button = (data: string, text: string, color = GOLD, on = false): string =>
  `<button ${data} type="button" style="border-radius:6px; border:1px solid ${on ? GREEN : `${color}80`}; background:${on ? 'rgba(47,230,160,0.14)' : 'rgba(212,168,75,0.06)'}; color:${on ? GREEN : color}; font-family:inherit; font-size:9.5px; font-weight:800; padding:6px 9px; cursor:pointer;">${text}</button>`;
const row = (buttons: readonly string[]): string => (buttons.length > 0 ? `<div style="display:flex; flex-wrap:wrap; gap:6px;">${buttons.join('')}</div>` : '');

const robots = (n: number): string => `${n} robot${n === 1 ? '' : 's'}`;

/** Its buttons are `data-pick-robot`, `data-send-away`, `data-move-to` with a
 *  dock, and `data-bring-all`. `escape`: for what a peer may have written. */
export function dockCrewHtml({ robots: here, picked, others, room, owner, pressedOnce }: DockCrew, escape: (s: string) => string): string {
  const title = `<div style="font-size:10px; color:${DIM}; letter-spacing:1.5px;">ROBOTS THAT CHARGE HERE · ${here.length} OF ${MAX_AT_DOCK}</div>`;
  const elsewhere = others.reduce((sum, dock) => sum + dock.robots, 0);
  const free = MAX_AT_DOCK - here.length;
  const bring = owner && elsewhere > 0 && free > 0
    ? button('data-bring-all', elsewhere === 1 ? '⇠ BRING THE OTHER ROBOT HERE' : `⇠ BRING ${elsewhere <= free ? 'ALL OTHER ROBOTS' : `${free} MORE`} HERE`) : '';
  if (here.length === 0) {
    return title + line('No robot charges here now. Bring some over, or take this dock out in EDIT ROOM.') + row(bring ? [bring] : []);
  }
  const nth = here.findIndex(({ id }) => id === picked);
  const chips = here.length > 1
    ? row(here.map(({ id, does }, i) => button(`data-pick-robot="${escape(id)}"`, `${i + 1} · ${does}`, GOLD, i === nth))) : '';
  const who = here.length > 1 ? `ROBOT ${nth + 1}` : 'THIS ROBOT';
  const away = pressedOnce === picked ? `PRESS AGAIN TO SEND ${who} AWAY` : `✕ SEND ${who} AWAY`;
  const move = !owner || nth < 0 ? [] : [
    ...others.filter((dock) => dock.robots < MAX_AT_DOCK).map((dock) => button(`data-move-to="${escape(dock.id)}"`, `⇢ ${who} TO DOCK ${dock.number}`)),
    ...(here.length > 1 ? [button('data-send-away', away, RED)] : []),
  ];
  const says = here.length === 1
    ? 'Several robots can share a dock: they line up, each with a hand on the shoulder of the one in front.'
    : room < here.length
      ? `There is room for ${robots(room)} in line here. The rest wait beside it, and don't touch the charger.`
      : 'They line up here, each with a hand on the shoulder of the one in front.';
  return title + chips + line(says, room < here.length ? '#ffb300' : DIM) + row([...move, ...(bring ? [bring] : [])]);
}
