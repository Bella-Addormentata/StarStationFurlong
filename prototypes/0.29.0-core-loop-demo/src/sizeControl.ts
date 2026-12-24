/**
 * 📐 A size on a door's panel, ◀ 12 m ▶: the diameter and the length of a new
 * module, the length of the room's own, and the sizes of the fuel tanks and
 * solar panels to go on its outside.
 */

import { ROOM_TILE_MAX, TILE_SIZE } from './floorPlanDoc';

/** `own`: this module's length. `thick`, `tank`: a fuel tank's two sizes.
 *  `wide`, `panel`: a solar panel's. */
export type SizeWay = 'across' | 'long' | 'own' | 'thick' | 'tank' | 'wide' | 'panel';

export function sizeControl(way: SizeWay, label: string, title: string): string {
  const button = (end: 'less' | 'more', sign: string) =>
    `<button id="docking-size-${way}-${end}" type="button" title="${title}" aria-label="${label} ${end}" style="background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:5px; color:#d4a84b; font-size:9px; font-weight:700; padding:3px 7px; cursor:pointer;">${sign}</button>`;
  return `<span style="color:rgba(212,168,75,0.6);" title="${title}">${label}</span>
          ${button('less', '◀')}
          <span id="docking-size-${way}" style="min-width:28px; text-align:center; color:#f0c060; font-weight:700;"></span>
          ${button('more', '▶')}`;
}

/** Show a module's size, and which way it can still go. */
export function paintSize(way: SizeWay, tiles: number, least: number, most = ROOM_TILE_MAX): void {
  paintMetres(way, tiles * TILE_SIZE, least * TILE_SIZE, most * TILE_SIZE);
}

/** The same for a size in metres. */
export function paintMetres(way: SizeWay, metres: number, least: number, most: number): void {
  const text = document.getElementById(`docking-size-${way}`);
  if (text) text.textContent = `${metres} m`;
  for (const [end, off] of [['less', metres <= least], ['more', metres >= most]] as const) {
    const b = document.getElementById(`docking-size-${way}-${end}`) as HTMLButtonElement | null;
    if (!b) continue;
    b.disabled = off;
    b.style.opacity = off ? '0.35' : '1';
  }
}

/** Hear of a press: one step less, or one more. */
export function onSizePress(way: SizeWay, press: (by: 1 | -1) => void): void {
  for (const [end, by] of [['less', -1], ['more', 1]] as const) {
    document.getElementById(`docking-size-${way}-${end}`)?.addEventListener('click', () => press(by));
  }
}
