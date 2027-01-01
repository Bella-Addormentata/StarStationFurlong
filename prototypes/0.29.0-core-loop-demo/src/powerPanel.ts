/**
 * ⚡ Power in words: the wall computer's POWER section, and the line on a dock's
 * panel.
 *
 * Dorkmo (2026-12-24): "the warning should just be in red on the module wall
 * computer. Maybe "LOW POWER"". So this is the one place that warns. The air
 * has its lines in the same place (airPanel.ts).
 *
 * Pure: strings in, HTML out. Pinned by powerPanel.test.ts.
 */

import { kw, lineName, type ModulePower, type PowerLine } from './power';
import type { GridHydrogen, GridPower, ShoreLink } from './stationPower';

export const LOW_POWER = 'LOW POWER';
export const POWER_RED = '#FF1744';
const GREEN = '#00E676';
const DIM = '#8FA3B8';
const GOLD = '#D4A84B';

/** Names of modules and ships are what their owners typed. */
export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const lines = (of: readonly PowerLine[]): string => of.map((line) => `${lineName(line)} ${kw(line.watts)}`).join(', ');

/** One line of the wall computer's panel. */
export const panelRow = (label: string, text: string, color = DIM): string =>
  `<div style="font-size:10px; line-height:1.5; color:${color};"><b style="color:${GOLD};">${label}</b> ${text}</div>`;

/** …and a warning on it, with what it means. */
export const panelWarning = (warning: string, text: string): string =>
  `<div role="status" style="font-size:20px; font-weight:900; letter-spacing:2px; color:${POWER_RED};">${warning}</div>`
  + `<div style="font-size:10px; line-height:1.5; color:${POWER_RED};">${text}</div>`;

/** What goes over a dock now, in a few words. */
export function shoreText({ state, comes }: Pick<ShoreLink, 'state' | 'comes'>): string {
  if (state === 'offHere') return 'switched off here';
  if (state === 'offThere') return 'switched off at the other side';
  if (state === 'unheard') return 'joined, nothing known of the other side yet';
  if (comes === 0) return 'joined, nothing needed now';
  return comes > 0 ? `${kw(comes)} comes in` : `${kw(-comes)} goes out`;
}

/** "3 h 20 min", "45 min", "1 min" for less. */
export function howLong(hours: number): string {
  const minutes = Math.max(1, Math.round(hours * 60));
  const [h, min] = [Math.floor(minutes / 60), minutes % 60];
  return [h > 0 && `${h.toLocaleString('en-US')} h`, (min > 0 || h === 0) && `${min} min`].filter(Boolean).join(' ');
}

export interface HydrogenSays {
  /** How full the tanks are, in whole percent; null: there are none. */
  percent: number | null;
  /** What becomes of it now, and until when or why. */
  doing: string;
  more: string;
}

/** 🔋 A station's hydrogen in a few words, for its fuel cells' screens and the
 *  wall computer. `short`: what the station lacks all the same. */
export function hydrogenSays({ held, hold, gives, most, takes, rate }: GridHydrogen, short: number): HydrogenSays {
  if (hold === 0) return { percent: null, doing: 'no hydrogen', more: 'an electrolysis machine makes it' };
  // (Full and empty are said only of tanks that are.)
  const percent = held >= hold ? 100 : held <= 0 ? 0 : Math.min(99, Math.max(1, Math.round((held / hold) * 100)));
  if (gives > 0) return { percent, doing: `gives ${kw(gives)}`, more: `empty in ${howLong(held / gives)}` };
  if (takes > 0) return { percent, doing: `takes ${kw(takes)} of spare power`, more: `full in ${howLong((hold - held) / rate)}` };
  if (most === 0 && held > 0) return { percent, doing: held >= hold ? 'full' : 'waits', more: 'a fuel cell makes power of it' };
  if (short > 0 && held > 0) return { percent, doing: `gives ${kw(most)} at most`, more: `${kw(short)} is missing` };
  if (held >= hold) return { percent, doing: 'full', more: 'ready for when power is short' };
  return { percent, doing: held > 0 ? 'waits' : 'empty', more: 'no power to spare for more' };
}

/** The wall computer's POWER section: this module, line by line, and the
 *  station it shares with. `grid` is null until it is worked out. */
export function powerSectionHtml(own: ModulePower, grid: GridPower | null, roomId: string, low: boolean): string {
  const out: string[] = [];
  if (low) {
    out.push(panelWarning(LOW_POWER, `${kw(grid?.short ?? 0)} more is needed. Until then the lights are dim and the machines are off. Take something out with EDIT ROOM, or have solar panels put up from a door's panel.`));
  }
  out.push(panelRow('USES', `${kw(own.use)}: ${lines(own.uses)}`));
  out.push(panelRow('MAKES', `${kw(own.make)}: ${lines(own.makes)}`));
  if (grid && grid.modules.length > 1) {
    out.push(panelRow(`SHARED BY ${grid.modules.length} MODULES`, `${kw(grid.use)} used, ${kw(grid.make)} made`, grid.short > 0 ? POWER_RED : GREEN));
    for (const { roomId: id, name, news } of grid.modules) {
      out.push(`<div style="font-size:9px; line-height:1.5; color:${DIM}; padding-left:10px;">${esc(name)}${id === roomId ? ' (here)' : ''}: ${news ? `uses ${kw(news.use)}, makes ${kw(news.make)}` : 'nothing heard yet'}</div>`);
    }
  }
  if (grid?.hydrogen) {
    const { percent, doing, more } = hydrogenSays(grid.hydrogen, grid.short);
    out.push(panelRow('HYDROGEN', `${percent === null ? '' : `${percent}% of ${kw(grid.hydrogen.hold)}h: `}${doing}, ${more}`));
  }
  for (const link of grid?.shore ?? []) {
    const at = grid!.modules.find(({ roomId: id }) => id === link.here.roomId)?.name ?? 'Module';
    out.push(panelRow('SHORE POWER', `${esc(link.far.name)}${link.here.roomId === roomId ? '' : ` at ${esc(at)}`}: ${shoreText(link)}`));
  }
  return out.join('');
}

/** What the wall computer's own screen, seen across the room, has of the power,
 *  and of the air (airPanel.ts). */
export interface ScreenLine {
  /** Too little: this is a warning. */
  low: boolean;
  /** "11.1 kW OF 16 kW" of the whole grid. */
  text: string;
  /** "HYDROGEN 42%", where it has a tank. */
  hydrogen?: string;
}

/** All that there is to use: what is made, what comes over the docks, and what the fuel cells give, 🪢 those
 *  among them that run on tanks that no hose goes to from here. */
export const gridHas = ({ make, comes, hydrogen, apart = [] }: GridPower): number =>
  make + Math.max(0, comes) + [hydrogen, ...apart].reduce((sum, one) => sum + (one?.gives ?? 0), 0);

export function screenPower(grid: GridPower | null, low: boolean): ScreenLine | undefined {
  if (!grid) return undefined;
  const percent = grid.hydrogen && hydrogenSays(grid.hydrogen, grid.short).percent;
  return {
    low, text: low ? `${kw(grid.short)} MORE NEEDED` : `${kw(grid.use)} OF ${kw(gridHas(grid))}`,
    ...(typeof percent === 'number' && { hydrogen: `HYDROGEN ${percent}%` }),
  };
}
