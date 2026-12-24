/**
 * ⚡ Power in words: the wall computer's POWER section, and the line on a dock's
 * panel.
 *
 * Dorkmo (2026-12-24): "the warning should just be in red on the module wall
 * computer. Maybe "LOW POWER"". So this is the one place that warns.
 *
 * Pure: strings in, HTML out. Pinned by powerPanel.test.ts.
 */

import { kw, lineName, type ModulePower, type PowerLine } from './power';
import type { GridPower, ShoreLink } from './stationPower';

export const LOW_POWER = 'LOW POWER';
export const POWER_RED = '#FF1744';
const GREEN = '#00E676';
const DIM = '#8FA3B8';
const GOLD = '#D4A84B';

/** Names of modules and ships are what their owners typed. */
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const lines = (of: readonly PowerLine[]): string => of.map((line) => `${lineName(line)} ${kw(line.watts)}`).join(', ');

/** What goes over a dock now, in a few words. */
export function shoreText({ state, comes }: Pick<ShoreLink, 'state' | 'comes'>): string {
  if (state === 'offHere') return 'switched off here';
  if (state === 'offThere') return 'switched off at the other side';
  if (state === 'unheard') return 'joined, nothing known of the other side yet';
  if (comes === 0) return 'joined, nothing needed now';
  return comes > 0 ? `${kw(comes)} comes in` : `${kw(-comes)} goes out`;
}

/** The wall computer's POWER section: this module, line by line, and the
 *  station it shares with. `grid` is null until it is worked out. */
export function powerSectionHtml(own: ModulePower, grid: GridPower | null, roomId: string, low: boolean): string {
  const row = (label: string, text: string, color = DIM): string =>
    `<div style="font-size:10px; line-height:1.5; color:${color};"><b style="color:${GOLD};">${label}</b> ${text}</div>`;
  const out: string[] = [];
  if (low) {
    out.push(`<div role="status" style="font-size:20px; font-weight:900; letter-spacing:2px; color:${POWER_RED};">${LOW_POWER}</div>`);
    out.push(`<div style="font-size:10px; line-height:1.5; color:${POWER_RED};">${kw(grid?.short ?? 0)} more is needed. Until then the lights are dim and the machines are off. Take something out with EDIT ROOM, or have solar panels put up from a door's panel.</div>`);
  }
  out.push(row('USES', `${kw(own.use)}: ${lines(own.uses)}`));
  out.push(row('MAKES', `${kw(own.make)}: ${lines(own.makes)}`));
  if (grid && grid.modules.length > 1) {
    out.push(row(`SHARED BY ${grid.modules.length} MODULES`, `${kw(grid.use)} used, ${kw(grid.make)} made`, grid.short > 0 ? POWER_RED : GREEN));
    for (const { roomId: id, name, news } of grid.modules) {
      out.push(`<div style="font-size:9px; line-height:1.5; color:${DIM}; padding-left:10px;">${esc(name)}${id === roomId ? ' (here)' : ''}: ${news ? `uses ${kw(news.use)}, makes ${kw(news.make)}` : 'nothing heard yet'}</div>`);
    }
  }
  for (const link of grid?.shore ?? []) {
    const at = grid!.modules.find(({ roomId: id }) => id === link.here.roomId)?.name ?? 'Module';
    out.push(row('SHORE POWER', `${esc(link.far.name)}${link.here.roomId === roomId ? '' : ` at ${esc(at)}`}: ${shoreText(link)}`));
  }
  return out.join('');
}

/** What the wall computer's own screen, seen across the room, has of it. */
export interface ScreenPower {
  low: boolean;
  /** "11.1 / 16 kW" of the whole grid. */
  text: string;
}

export function screenPower(grid: GridPower | null, low: boolean): ScreenPower | undefined {
  if (!grid) return undefined;
  return { low, text: low ? `${kw(grid.short)} MORE NEEDED` : `${kw(grid.use)} OF ${kw(grid.make + Math.max(0, grid.comes))}` };
}
