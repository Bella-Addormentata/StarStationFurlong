/**
 * 🧲 The pieces of whatever is on the outside of a module, tank or panel, on
 * its barrel: hullTankParts.ts and hullPanelParts.ts have those of each.
 */

import type * as THREE from 'three';
import { isPanel, type HullFitting } from './hullFitting';
import { panelBox, panelOnBarrel, panelParts, panelPieces } from './hullPanelParts';
import type { NarrowAxis } from './hullSection';
import { onBarrel, tankBox, tankParts, tankPieces } from './hullTankParts';
import type { BuildPart } from './moduleBuildParts';
import type { Barrel, Piece } from './moduleHullParts';

/** All there is to be seen of a finished one. */
export const fittingPieces = (b: Barrel, across: NarrowAxis, f: HullFitting): Piece[] =>
  (isPanel(f) ? panelPieces(b, panelOnBarrel(across, f)) : tankPieces(b, onBarrel(across, f)));

/** The space it takes by the hull. */
export const fittingBox = (b: Barrel, across: NarrowAxis, f: HullFitting): THREE.Box3 =>
  (isPanel(f) ? panelBox(b, panelOnBarrel(across, f)) : tankBox(b, onBarrel(across, f)));

/** The pieces of these in the order the robots put them up. */
export function fittingParts(b: Barrel, across: NarrowAxis, fittings: readonly HullFitting[]): BuildPart[] {
  const tanks = fittings.flatMap((f) => (isPanel(f) ? [] : [onBarrel(across, f)]));
  const panels = fittings.flatMap((f) => (isPanel(f) ? [panelOnBarrel(across, f)] : []));
  return [...tankParts(b, tanks), ...panelParts(b, panels)];
}
