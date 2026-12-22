/**
 * ↔️ THIS MODULE, on the panel of any of its doors: which end cap comes off,
 * how long the module is to be, and what that takes or gives back
 * (moduleLengthDoc.ts has the job). Folded in like the door's policy, for
 * whoever may change the room. While the robots are at it the panel shows
 * their work instead (docking.ts renderBuild). Of this section and the one on
 * the fuel tanks outside only one is unfolded at a time, as their `name` has
 * it: the room view shows what is picked in it.
 */

import { TILE_SIZE, readRoomDims, type RoomDims } from './floorPlanDoc';
import type { LengthBuild } from './moduleBuild';
import type { RoomBuilds } from './moduleBuildDoc';
import { lengthNeedsHtml } from './moduleBuildPanel';
import { endName, lengthBlocker, likelyEnd, startLengthJob } from './moduleLengthDoc';
import { acrossOf, endWallsOf, lengthOf, lengthened, sizeText } from './moduleSize';
import { onSizePress, paintSize, sizeControl } from './sizeControl';

/** The room's size, the end whose cap comes off, and the size picked. */
export type LengthPick = Pick<LengthBuild, 'dims' | 'end' | 'to'>;

export interface LengthSectionDeps {
  roomId(): string;
  /** The door whose panel is open. */
  doorId(): string | null;
  /** Why the local player can't have it done now, whatever is picked, or null. */
  refusal(): string | null;
  /** Something else is picked, or nothing any more: draw that (picked). */
  onPick(): void;
  repaint(): void;
}

const LINK = 'border:1px solid rgba(212,168,75,0.3); border-radius:5px; background:rgba(212,168,75,0.10); color:#d4a84b; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;';

export const LENGTH_SECTION_HTML = `
        <details id="docking-own" name="docking-module" style="display:none; border-top:1px solid rgba(212,168,75,0.14); padding-top:8px;">
          <summary style="cursor:pointer; color:rgba(212,168,75,0.6); font-size:10px; letter-spacing:1px; user-select:none;">↔️ THIS MODULE'S LENGTH <span id="docking-own-size" style="letter-spacing:0; color:rgba(212,168,75,0.45);"></span></summary>
          <div style="display:flex; flex-direction:column; gap:7px; margin-top:8px; font-size:9.5px; line-height:1.4; color:rgba(212,168,75,0.7);">
            <div style="display:flex; align-items:center; gap:4px; font-size:10px;">
              <button id="docking-own-end" type="button" title="Which end cap comes off" style="${LINK}"></button>
              <span style="flex:1;"></span>
              ${sizeControl('own', 'LENGTH', 'How long this module is to be, never less than it is wide.')}
            </div>
            <div id="docking-own-state" style="display:flex; flex-direction:column; gap:4px;"></div>
            <button id="docking-own-start" type="button" style="align-self:flex-start; border-radius:6px; border:1px solid #d4a84b; background:rgba(212,168,75,0.2); color:#f0c060; font-size:10px; font-weight:800; padding:5px 12px; cursor:pointer;"></button>
          </div>
        </details>`;

const byId = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

export class LengthSection {
  private pick: LengthPick | null = null;

  constructor(private readonly deps: LengthSectionDeps) {}

  /** The panel's markup is there: hear its buttons. */
  public wire(): void {
    byId<HTMLDetailsElement>('docking-own')?.addEventListener('toggle', () => this.set(null));
    byId('docking-own-end')?.addEventListener('click', () => {
      const { dims, end, to } = this.now();
      this.set({ dims, end: endWallsOf(dims).find((wall) => wall !== end) ?? end, to });
    });
    onSizePress('own', (by) => {
      const { dims, end, to } = this.now();
      const next = resized(dims, lengthOf(to) + by);
      if (next) this.set({ dims, end, to: next });
    });
    byId('docking-own-start')?.addEventListener('click', () => {
      const { end, to } = this.now();
      const refusal = this.deps.refusal() ?? startLengthJob(this.deps.roomId(), end, to);
      if (refusal) alert(`That can't be done now: ${refusal}.`);
      this.set(null);
    });
  }

  /** Another size than the module has, as picked, or null. */
  public picked(): LengthPick | null {
    const { pick } = this;
    if (!pick || lengthOf(pick.to) === lengthOf(pick.dims) || !same(pick.dims, readRoomDims())) return null;
    return pick;
  }

  /** Let go of what is picked: the panel closes, or opens at another door. */
  public drop(): void {
    this.pick = null;
  }

  /** What is picked: to begin with, the size there is. A pick is void once
   *  the module has another size. */
  private now(): LengthPick {
    const dims = readRoomDims();
    if (!this.pick || !same(this.pick.dims, dims)) this.pick = { dims, end: likelyEnd(this.deps.doorId()), to: dims };
    return this.pick;
  }

  private set(pick: LengthPick | null): void {
    this.pick = pick;
    this.deps.onPick();
    this.deps.repaint();
  }

  /** `mayChange`: this player may, and the robots are not at it already. */
  public render(room: RoomBuilds, mayChange: boolean, paint: (id: string, html: string) => void): void {
    const section = byId<HTMLDetailsElement>('docking-own');
    if (!section) return;
    section.style.display = mayChange ? '' : 'none';
    if (!mayChange) {
      if (this.pick) {
        this.pick = null;
        this.deps.onPick();
      }
      return;
    }
    const dims = readRoomDims();
    const size = byId('docking-own-size');
    if (size) size.textContent = sizeText(dims);
    if (!section.open) return;
    const { end, to } = this.now();
    const way = lengthOf(to) - lengthOf(dims);
    const blocked = way === 0 ? null : this.deps.refusal() ?? lengthBlocker(this.deps.roomId(), end, to);
    const name = endName(end);
    const other = byId('docking-own-end');
    if (other) other.textContent = `⇄ ${name.toUpperCase()}`;
    const least = resized(dims, acrossOf(dims)) ? acrossOf(dims) : acrossOf(dims) + 1;
    paintSize('own', lengthOf(to), least);
    paint('docking-own-state', lengthNeedsHtml(room, { dims, to }, name, blocked));
    const start = byId('docking-own-start');
    if (!start) return;
    start.style.display = way !== 0 && !blocked ? '' : 'none';
    start.textContent = `${way > 0 ? '🏗️' : '🔧'} MAKE IT ${lengthOf(to) * TILE_SIZE} M LONG`;
  }
}

const same = (a: RoomDims, b: RoomDims): boolean => a.cols === b.cols && a.rows === b.rows;

/** A module of this size at another length: as it is, or as far as it goes. */
function resized(dims: RoomDims, length: number): RoomDims | null {
  return length === lengthOf(dims) ? dims : lengthened(dims, length - lengthOf(dims));
}
