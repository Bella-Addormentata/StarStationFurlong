/**
 * 🏗️ The modules this install minted at a door and has not entered yet
 *
 * A new module's room is empty until its maker first walks in: that visit
 * claims it, hangs its one door and furnishes it from what was picked at the
 * door panel. Its robots take a while to build it (moduleBuild.ts), so the
 * pick is kept over a reload until then, also once the build is called off:
 * another player's game may have finished it before it heard. Never longer: a
 * room emptied by hand later must not be furnished again.
 */

import type { ConnectorSegment } from './adapter';
import type { DoorWall } from './doorLayoutDoc';
import type { RoomDims } from './floorPlanDoc';

/** What was picked when a module was minted. */
export interface MintedModule {
  /** The room template it starts as. */
  templateId: string;
  /** 🛰️🚪 The wall the module's ONE door is born on — its way back to the room
   *  it was added from. Absent for a module minted with no parent berth (the
   *  dev menu, the standalone-station flow), which is born DOORLESS. */
  birthWall?: DoorWall;
  /** 🧭 …and where along that wall — the owner picked it in the provision
   *  placement editor. 0 = centred (the old behaviour). */
  birthLateral?: number;
  /** 📐 The size picked for it, in tiles. Absent: the standard one. */
  dims?: RoomDims;
  /** The birth door's ID, minted at provision time so the near room's pairing
   *  names the exact far door before anyone has walked through. */
  birthDoorId?: string;
  /** ⚓ #163: the module was built at a dock port — its birth door is fitted
   *  with the other half of the docking adapter at first claim. */
  birthPort?: boolean;
  /** 🏗️ The connection its build started with. Paid for from this player's
   *  parts, so it is they who get them back if the build is called off.
   *  Absent once they have. */
  parts?: ConnectorSegment[];
}

const KEY = 'ssf-minted-modules'; // [[roomId, MintedModule], …], oldest first

/** Far more than anyone has under way; past it the oldest go. */
const MAX_KEPT = 64;

const WALLS: readonly DoorWall[] = ['x-', 'x+', 'y-', 'y+'];

function isMinted(v: unknown): v is MintedModule {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Partial<MintedModule>;
  return typeof m.templateId === 'string'
    && (m.birthWall === undefined || WALLS.includes(m.birthWall))
    && (m.birthLateral === undefined || Number.isFinite(m.birthLateral))
    && (m.dims === undefined || (typeof m.dims === 'object' && m.dims !== null))
    && (m.birthDoorId === undefined || typeof m.birthDoorId === 'string')
    && (m.birthPort === undefined || typeof m.birthPort === 'boolean')
    && (m.parts === undefined || Array.isArray(m.parts));
}

/** What storage would not take (it is full, or off), for this session. */
let unsaved: Map<string, MintedModule> | null = null;

function load(): Map<string, MintedModule> {
  if (unsaved) return unsaved;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return new Map();
    return new Map(raw.filter((e): e is [string, MintedModule] => Array.isArray(e) && typeof e[0] === 'string' && isMinted(e[1])));
  } catch {
    return new Map(); // privacy mode or a corrupt entry
  }
}

function save(mints: Map<string, MintedModule>): void {
  const kept = [...mints].slice(-MAX_KEPT);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
    unsaved = null;
  } catch {
    unsaved = new Map(kept);
  }
}

export function keepMint(roomId: string, minted: MintedModule): void {
  save(load().set(roomId, minted));
}

/** What was picked for a module minted here and not entered yet, or null. */
export function keptMint(roomId: string): MintedModule | null {
  return load().get(roomId) ?? null;
}

/** It has been entered, or its build could not be started. */
export function dropMint(roomId: string): void {
  const mints = load();
  if (mints.delete(roomId)) save(mints);
}
