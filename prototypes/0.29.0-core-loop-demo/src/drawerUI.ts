/**
 * 🗄️ At a drawer under a bunk bed: where a fox stands for it, and the panel beside it, which
 * says whose it is, moves ore between it and the player's pack, and lets them claim one that
 * nobody has. It comes out for whose it is, with all that is in it. For others it stays shut.
 *
 * What it says is drawers.ts's, and drawersHere.ts does it. Pinned by drawerUI.test.ts.
 */

import * as THREE from 'three';
import { boxAt, standBy } from './armsFloor';
import type { Spot } from './armsFloor';
import { moveRefusal } from './cratePanel';
import { movingAt } from './crateUI';
import type { DrawerNo } from './crates';
import { drawerAt, hasBerth } from './cratesDoc';
import { isMine } from './cratesHere';
import { DRAWER } from './drawerBuild';
import type { DrawerSide } from './drawerBuild';
import type { DeviceUI } from './devices';
import { claimDrawer, freeDrawer, mayFree, ownDrawers } from './drawersHere';
import { drawerPanelHtml, freeDrawerHtml } from './drawers';
import { rotXZ } from './furniture';
import type { FurnitureItem, Rot } from './furniture';
import { createMachinePanel, panelLine, panelTitle } from './machinePanel';

export interface DrawerView {
  side: DrawerSide;
  front: Spot;
  faceAngle: number;
  eye: THREE.Vector3;
  anchor: THREE.Vector3;
}

/** So far to the left or right of a drawer's middle a fox stands before it, m. (At an end of
 *  the bed it is further from that.) */
const BESIDE = 0.7;

/** Where a fox that is at `from` stands at a drawer, and where it is seen from then: on the
 *  side of the bed with the shorter way, where the drawer comes out. Where furniture or the
 *  wall leaves no floor on either it is at one end, and the drawer stays in. Null: there is no
 *  way to the bed at all. */
export function drawerView({ kind, pos, rot }: FurnitureItem, no: DrawerNo, from: Spot): DrawerView | null {
  const mid = DRAWER.x[no];
  const there = (x: number, y: number, z: number): THREE.Vector3 => {
    const at = rotXZ(x, z, rot);
    return new THREE.Vector3(pos.x + at.x, y, pos.z + at.z);
  };
  const seen = ({ x, z }: Spot): Spot => rotXZ(x - pos.x, z - pos.z, ((4 - rot) % 4) as Rot);
  const { x0, x1, z0, z1 } = boxAt(kind, pos, rot);
  const half = seen({ x: x1, z: z1 });
  const deep = Math.abs(half.z);
  // The half of the bed that it is under.
  const [a, b] = [there(0, 0, -deep), there(Math.sign(mid) * Math.abs(half.x), 0, deep)];
  const under = { x0: Math.max(x0, Math.min(a.x, b.x)), x1: Math.min(x1, Math.max(a.x, b.x)), z0: Math.max(z0, Math.min(a.z, b.z)), z1: Math.min(z1, Math.max(a.z, b.z)) };
  const before = (at: Spot): boolean => Math.abs(seen(at).x - mid) < BESIDE;
  const stand = standBy(under, from, before) ?? standBy(under, from);
  if (!stand) return null;
  const { faceAngle, ...front } = stand;
  if (!before(front)) return { side: 0, front, faceAngle, eye: new THREE.Vector3(front.x, 1.5, front.z), anchor: there(mid, 0.1, 0) };
  const side = seen(front).z > 0 ? 1 : -1;
  // (No further out than a fox can stand: there may be a wall.)
  const out = THREE.MathUtils.clamp(Math.abs(seen(front).z), deep + 0.5, deep + 1);
  return { side, front, faceAngle, eye: there(mid, 1.35, side * out), anchor: there(mid, 0.1, side * (deep + 0.15)) };
}

export interface DrawerUIDeps {
  /** Which one it is (crates.ts berthOf). */
  berth: string;
  /** Units that the ship around it can still carry (devices.ts cargoLeft). */
  left(): number;
  /** May the player edit the room? */
  editsRoom(): boolean;
}

/** Is it the player's to look into: their own, or nobody's yet? */
export function isOpenToMe(berth: string): boolean {
  const drawer = drawerAt(berth);
  return !drawer || isMine(drawer);
}

export function createDrawerUI({ berth, left, editsRoom }: DrawerUIDeps): DeviceUI {
  const moving = movingAt({ left, editsRoom: () => false });
  let refused = '';
  const panel = createMachinePanel({
    id: 'device-drawer',
    html() {
      const crate = drawerAt(berth);
      if (crate) return drawerPanelHtml({ ...moving.state(crate), free: mayFree(crate, editsRoom()) });
      return hasBerth(berth) ? freeDrawerHtml({ own: ownDrawers().at(0), refused }) : panelTitle('🗄️ DRAWER') + panelLine('Somebody has taken this bunk bed away.');
    },
    async press(what) {
      const drawer = drawerAt(berth);
      refused = '';
      if (what === 'claim') refused = claimDrawer(berth) === 'coming' ? moveRefusal('coming') : '';
      else if (what === 'free' && drawer) freeDrawer(drawer.id, editsRoom());
      // (Its owner may have moved it to another bed by then.)
      else if (drawer) await moving.press(drawer.id, what, () => drawerAt(berth)?.id === drawer.id);
    },
  });
  return {
    ...panel,
    unmount() {
      panel.unmount();
      moving.leave();
    },
  };
}
