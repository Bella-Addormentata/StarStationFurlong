/**
 * 📐 One of a module's sizes on a door's panel, ◀ 12 m ▶: the diameter and
 * the length of a new module, and the length of the room's own.
 */

import { ROOM_TILE_MAX, TILE_SIZE } from './floorPlanDoc';

/** `own`: this module's length. */
export type SizeWay = 'across' | 'long' | 'own';

export function sizeControl(way: SizeWay, label: string, title: string): string {
  const button = (end: 'less' | 'more', sign: string) =>
    `<button id="docking-size-${way}-${end}" type="button" title="${title}" aria-label="${label} ${end}" style="background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:5px; color:#d4a84b; font-size:9px; font-weight:700; padding:3px 7px; cursor:pointer;">${sign}</button>`;
  return `<span style="color:rgba(212,168,75,0.6);" title="${title}">${label}</span>
          ${button('less', '◀')}
          <span id="docking-size-${way}" style="min-width:28px; text-align:center; color:#f0c060; font-weight:700;"></span>
          ${button('more', '▶')}`;
}

/** Show a size, and which way it can still go. */
export function paintSize(way: SizeWay, tiles: number, least: number, most = ROOM_TILE_MAX): void {
  const text = document.getElementById(`docking-size-${way}`);
  if (text) text.textContent = `${tiles * TILE_SIZE} m`;
  for (const [end, off] of [['less', tiles <= least], ['more', tiles >= most]] as const) {
    const b = document.getElementById(`docking-size-${way}-${end}`) as HTMLButtonElement | null;
    if (!b) continue;
    b.disabled = off;
    b.style.opacity = off ? '0.35' : '1';
  }
}

/** Hear of a press: one tile less, or one more. */
export function onSizePress(way: SizeWay, press: (by: 1 | -1) => void): void {
  for (const [end, by] of [['less', -1], ['more', 1]] as const) {
    document.getElementById(`docking-size-${way}-${end}`)?.addEventListener('click', () => press(by));
  }
}
