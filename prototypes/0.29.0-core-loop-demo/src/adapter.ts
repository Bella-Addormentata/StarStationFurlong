/**
 * Docking-Adapter Vestibule (PR-A of issue #30)
 *
 * Procedural train-gangway / airlock vestibule that visually bridges the gap
 * between a room wall (at ±6) and the adjacent-room projection (centred
 * 15.2m out along the door axis, near face ≈9.3 — #51). It occupies roughly
 * the 6→9 band outside the given door, centred on the door axis, floor at
 * world y=0.
 *
 * Visual language: concertina/accordion ring frames (boxes, matching the
 * pixel-art aesthetic), dark flexible-fabric walls between the rings, a floor
 * plate with two thin emissive guide strips (the threshold-plate look from
 * PR #29), simple handrails on both sides, and a heavier portal frame at each
 * end. Interior is sized to clear the LARGE door opening (2.4w × 3.0h) with
 * margin: ~3.0w × 3.2h × 3.0 deep.
 *
 * Purely cosmetic in this slice — no gameplay, no network, no docking wiring.
 * Self-contained: imports THREE only (no world/docking/player imports).
 */

import * as THREE from "three";
import { physicalDoorPose, poseFromWall } from "./doorLayout";
import type { DoorWall } from "./doorLayoutDoc";

/**
 * 🚪 A door a vestibule/gangway can hang off. Now `string`: the geometry here
 * was never cardinal — buildVestibule and the connector chain need only a
 * POSE (x, z, outwardYaw), which every door has from its layout record. The
 * narrow type was the only thing saying otherwise, and the owner's ruling is
 * that any door takes a vestibule.
 */
export type VestibuleDoorId = string;
export type VestibuleLightState = "idle" | "cycling" | "fault";

/** 🧭 Where a tube starts when that is a door of ANOTHER module: its wall, how
 *  far along it, and that module's half-extents (absent: this room's). */
export interface TubeAnchor {
  wall: DoorWall;
  lateral: number;
  half?: { halfX: number; halfZ: number };
}

/** Where the tube at a door starts, and which way it goes: as the builders below have it. */
export const tubePose = (doorId: VestibuleDoorId, at?: TubeAnchor): { x: number; z: number; outwardYaw: number } =>
  (at ? poseFromWall(at.wall, at.lateral, at.lateral, at.half) : physicalDoorPose(doorId));

// ── Palette (matches the lobby's gunmetal / dark-fabric / cyan / amber read)
const COL_FRAME = 0x2a3444; // gunmetal ring + portal frames
const COL_FABRIC = 0x1c2630; // dark concertina fabric panels
const COL_ACCENT = 0xd4a84b; // amber accents (keypad-gold, see docking.ts)
const COL_FLOOR = 0x222b38; // deck plate

const LIGHT_STATE_COLORS: Record<VestibuleLightState, number> = {
  idle: 0x00e5ff, // cyan — sealed and ready
  cycling: 0xffb300, // amber — airlock cycling / transit in progress
  fault: 0xff1744, // red — seal fault
};

// ── Dimensions. Interior clears the LARGE door opening (2.4w × 3.0h) with
//    a little clearance. Depth spans the 6→9 band outside the wall.
const INNER_W = 3.0;
const INNER_H = 3.2;
const DEPTH = 3.0;

/**
 * Build the vestibule for the given door. The group is positioned/rotated so
 * it extends OUTWARD from the door wall along the door axis, floor at y=0.
 * Locally it is built along +Z: z=0 is the wall face, z=DEPTH the outer end.
 */
export function buildVestibule(
  doorId: VestibuleDoorId,
  // 🧭 Anchor override for NEIGHBOUR rooms' tubes (exterior/backdrop): a
  // neighbour's door is not in this client's pose snapshot, so anchoring by
  // its ID would hit the fallback (north wall) while atlasLayout places the
  // module itself from harvested geometry — the tube would visibly detach
  // from the module it connects. Same wall+lateral currency as the atlas.
  at?: TubeAnchor,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "dockingVestibule";
  group.userData = { doorId, isVestibule: true, lightState: "idle" };

  // Shared structural materials (glow strips get individual materials below)
  const frameMat = new THREE.MeshStandardMaterial({
    color: COL_FRAME,
    roughness: 0.6,
    metalness: 0.5,
  });
  const fabricMat = new THREE.MeshStandardMaterial({
    color: COL_FABRIC,
    roughness: 0.95,
    metalness: 0.05,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: COL_FLOOR,
    roughness: 0.8,
    metalness: 0.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: COL_ACCENT,
    roughness: 0.4,
    metalness: 0.5,
  });

  const box = (
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    name?: string,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    if (name) mesh.name = name;
    group.add(mesh);
    return mesh;
  };

  /** Rectangular ring frame at depth z: two posts, a lintel, and a low floor rib. */
  const addRing = (
    outerW: number,
    outerH: number,
    bar: number,
    ringDepth: number,
    z: number,
  ) => {
    const postX = (outerW - bar) / 2;
    box(bar, outerH, ringDepth, frameMat, -postX, outerH / 2, z); // left post
    box(bar, outerH, ringDepth, frameMat, postX, outerH / 2, z); // right post
    box(outerW, bar, ringDepth, frameMat, 0, outerH - bar / 2, z); // lintel
    box(outerW, 0.12, ringDepth, frameMat, 0, 0.06, z); // floor rib (sill)
  };

  // ── Concertina rings: 5 frames, alternating slightly larger/smaller for
  //    the accordion-pleat read.
  const ringZs = [0.55, 1.05, 1.5, 1.95, 2.45];
  ringZs.forEach((z, i) => {
    const big = i % 2 === 0;
    addRing(big ? 3.45 : 3.25, big ? 3.65 : 3.45, 0.18, 0.22, z);
  });

  // ── Dark flexible-fabric walls between the rings (continuous inner tube,
  //    inset inside the ring frames)
  const fabricD = DEPTH - 0.5;
  box(
    0.06,
    INNER_H,
    fabricD,
    fabricMat,
    -(INNER_W / 2 + 0.03),
    INNER_H / 2,
    DEPTH / 2,
  ); // left wall
  box(
    0.06,
    INNER_H,
    fabricD,
    fabricMat,
    INNER_W / 2 + 0.03,
    INNER_H / 2,
    DEPTH / 2,
  ); // right wall
  box(INNER_W + 0.12, 0.06, fabricD, fabricMat, 0, INNER_H + 0.03, DEPTH / 2); // ceiling

  // ── Floor plate (deck), top surface at y=0.08
  box(INNER_W, 0.08, DEPTH, floorMat, 0, 0.04, DEPTH / 2);

  // ── Two emissive guide strips on the deck (threshold-plate look: thin
  //    MeshBasicMaterial strips). Named 'vestibuleGlow' for light-state tints.
  for (const side of [-1, 1]) {
    const glowMat = new THREE.MeshBasicMaterial({
      color: LIGHT_STATE_COLORS.idle,
    });
    box(
      0.12,
      0.025,
      DEPTH - 0.2,
      glowMat,
      side * 0.55,
      0.095,
      DEPTH / 2,
      "vestibuleGlow",
    );
  }

  // ── Handrails on both sides: one rail + three posts each, amber end caps
  for (const side of [-1, 1]) {
    const railX = side * (INNER_W / 2 - 0.12);
    box(0.07, 0.07, DEPTH - 0.5, frameMat, railX, 1.05, DEPTH / 2); // rail
    for (const pz of [0.5, 1.5, 2.5]) {
      box(0.06, 1.02, 0.06, frameMat, railX, 0.51, pz); // posts
    }
    box(0.09, 0.09, 0.09, accentMat, railX, 1.05, 0.28); // end caps
    box(0.09, 0.09, 0.09, accentMat, railX, 1.05, DEPTH - 0.28);
  }

  // ── Portal frame at each end (heavier than the rings), with an amber
  //    accent block at each top corner and a status strip above the opening
  //    (also named 'vestibuleGlow' so it follows the airlock light state).
  for (const z of [0.12, DEPTH - 0.12]) {
    const pw = 3.6;
    const ph = 3.8;
    const bar = 0.28;
    const postX = (pw - bar) / 2;
    box(bar, ph, 0.24, frameMat, -postX, ph / 2, z); // left post
    box(bar, ph, 0.24, frameMat, postX, ph / 2, z); // right post
    box(pw, bar, 0.24, frameMat, 0, ph - bar / 2, z); // lintel
    box(pw, 0.14, 0.24, frameMat, 0, 0.07, z); // threshold sill
    box(0.2, 0.2, 0.26, accentMat, -postX, ph - 0.32, z); // amber corners
    box(0.2, 0.2, 0.26, accentMat, postX, ph - 0.32, z);
    const statusMat = new THREE.MeshBasicMaterial({
      color: LIGHT_STATE_COLORS.idle,
    });
    box(1.2, 0.08, 0.28, statusMat, 0, INNER_H + 0.22, z, "vestibuleGlow"); // status strip
  }

  // ── Orient + position per door. Door walls sit at ±6; local +Z maps to the
  //    outward door axis, so the vestibule spans the ~6→9 band. Floor at y=0.
  //    #66 S1: a slid door carries its vestibule anchor along the wall.
  {
    const p = at
      ? poseFromWall(at.wall, at.lateral, at.lateral, at.half)
      : physicalDoorPose(doorId);
    group.position.set(p.x, 0, p.z);
    group.rotation.y = p.outwardYaw;
  }

  return group;
}

// ═══════════════════════════════════════════════════════════════════════════
// #62 P1 — PARAMETERIZED CONNECTOR PARTS (angled-vestibules-octagon-plan.md §5)
//
// Two buildable parts plus a chain builder:
//  - FLEX JOINT: corrugated bellows on a constant-curvature arc — 7 rings
//    (denser than the vestibule's 5 → reads as bellows), per-gap fabric so the
//    tube can bend (a single long fabric box cannot), bend ±60° snap 7.5°,
//    stretch −0.30..+0.45 on a 2.4 m rest length.
//  - EXTENSION: straight tube, `bays × 0.6 m` (2..12), ribbed skin (vestibule
//    look) or solid skin (the concept art's rigid mid-tube: hull walls, groove
//    seams, collar rings with amber bands).
//  - buildConnectorChain: folds a 2D transform cursor (XZ plane, yaw about +Y)
//    from the door face through the ordered segments, placing each part at the
//    cursor pose; heavy portal frames cap the chain's two DOOR terminations.
//    The same fold is exported as pure math (foldChainEnd) so P3 can pose the
//    far room's projection at the chain's exit without building meshes.
//
// Everything is named/nested so setVestibuleLightState / setVestibuleOpacity
// traverse chains unchanged ('vestibuleGlow' strips throughout), and the
// legacy buildVestibule above stays byte-identical for v0.30.x pairings.
// ═══════════════════════════════════════════════════════════════════════════

/** One ordered piece of a door connection (the P2 wire mirrors this shape).
 *  ⚓ #163: `dock` is one HALF of a round docking adapter — no parameters; a
 *  dock connection is exactly two of them (DOCK_CHAIN), one per door. */
export interface ConnectorSegment {
  kind: "flex" | "ext" | "dock";
  /** flex only: bend in degrees, clamped ±FLEX_BEND_MAX_DEG, snapped. */
  bendDeg?: number;
  /** flex: length delta on FLEX_REST_LEN (clamped to the flex range).
   *  🛬 ext: continuous telescoping delta on the bays×EXT_BAY_LEN length
   *  (clamped ±EXT_STRETCH_MAX) — the jetbridge give that lets a chain fit
   *  a module sitting slightly nearer/farther than the rigid length.
   *  ADDITIVE on the wire; legacy readers ignore it (rigid render). */
  stretch?: number;
  /** ext only: length in bays of EXT_BAY_LEN, clamped 2..12. */
  bays?: number;
  /** ext only: skin style (default 'ribbed'). */
  skin?: "ribbed" | "solid";
}

// ── Parts catalog (plan §5.1/§5.2 — the clamp source of truth for P2's guards)
export const FLEX_REST_LEN = 2.4;
export const FLEX_STRETCH_MIN = -0.3;
export const FLEX_STRETCH_MAX = 0.45;
export const FLEX_BEND_MAX_DEG = 60;
export const FLEX_BEND_SNAP_DEG = 7.5;
export const EXT_BAY_LEN = 0.6;
export const EXT_BAYS_MIN = 2;
export const EXT_BAYS_MAX = 12;

export function clampFlexBend(deg: number): number {
  const snapped = Math.round(deg / FLEX_BEND_SNAP_DEG) * FLEX_BEND_SNAP_DEG;
  return Math.max(-FLEX_BEND_MAX_DEG, Math.min(FLEX_BEND_MAX_DEG, snapped));
}
/** 🛬 Jetbridge fit (owner's ruling): SOLVED chains carry CONTINUOUS bends —
 *  the 7.5° detents are a hand-editing convenience, not a physical limit.
 *  Range-clamped only; used by the doc sanitizer + fold/render paths so a
 *  solved 40.1° survives the wire and renders as built. */
export function clampFlexBendFine(deg: number): number {
  return Math.max(-FLEX_BEND_MAX_DEG, Math.min(FLEX_BEND_MAX_DEG, deg));
}
export function clampFlexStretch(s: number): number {
  return Math.max(FLEX_STRETCH_MIN, Math.min(FLEX_STRETCH_MAX, s));
}
export function clampExtBays(b: number): number {
  return Math.max(EXT_BAYS_MIN, Math.min(EXT_BAYS_MAX, Math.round(b)));
}
/** 🛬 Extensions get ±one bay of continuous give (the telescoping section). */
export const EXT_STRETCH_MAX = EXT_BAY_LEN;
export function clampExtStretch(s: number): number {
  return Math.max(-EXT_STRETCH_MAX, Math.min(EXT_STRETCH_MAX, s));
}

// ── ⚓ #163: the two-part DOCKING ADAPTER ─────────────────────────────────────
//
// A dock is two round HALVES, one fitted to each door. Each half is a rigid
// 1.2 m collar, so the mated pair folds to 0.3 + 2 × 1.2 + 0.3 = 3.0 m — the
// same door-to-module gap as the classic vestibule, which is why a dock sits
// exactly where a gangway would and every pose consumer (projection, atlas,
// overlap gates, occupancy) needs no special case: they fold segments.

/** Length of ONE docking-adapter half along the connection axis. */
export const DOCK_HALF_LEN = 1.2;

/** A dock connection: the near door's half + the far door's half. */
export const DOCK_CHAIN: readonly ConnectorSegment[] = Object.freeze([
  Object.freeze({ kind: "dock" as const }),
  Object.freeze({ kind: "dock" as const }),
]);

/** A fresh, mutable copy of DOCK_CHAIN (records and states own their arrays). */
export function dockChain(): ConnectorSegment[] {
  return [{ kind: "dock" }, { kind: "dock" }];
}

/** True for a DOCK connection — exactly two halves and nothing else. A port
 *  stub (one half) or a gangway that merely contains a half is not a dock. */
export function isDockChain(segments?: readonly ConnectorSegment[] | null): boolean {
  return (
    !!segments &&
    segments.length === 2 &&
    segments[0]?.kind === "dock" &&
    segments[1]?.kind === "dock"
  );
}

/** True when a chain is nothing but docking-adapter halves (any count) — the
 *  renderer draws those as a round tunnel instead of gangway portals. */
export function isAllDockSegments(segments?: readonly ConnectorSegment[] | null): boolean {
  return !!segments && segments.length > 0 && segments.every((s) => s?.kind === "dock");
}

/** Groove seam color for the solid extension skin (door-leaf groove trick). */
const COL_GROOVE = 0x1c262e;

/** Shared material set for one part build (mirrors buildVestibule's). */
function partMats() {
  return {
    frame: new THREE.MeshStandardMaterial({
      color: COL_FRAME,
      roughness: 0.6,
      metalness: 0.5,
    }),
    fabric: new THREE.MeshStandardMaterial({
      color: COL_FABRIC,
      roughness: 0.95,
      metalness: 0.05,
    }),
    floor: new THREE.MeshStandardMaterial({
      color: COL_FLOOR,
      roughness: 0.8,
      metalness: 0.35,
    }),
    accent: new THREE.MeshStandardMaterial({
      color: COL_ACCENT,
      roughness: 0.4,
      metalness: 0.5,
    }),
    groove: new THREE.MeshStandardMaterial({
      color: COL_GROOVE,
      roughness: 0.9,
      metalness: 0.1,
    }),
  };
}
type PartMats = ReturnType<typeof partMats>;

function boxInto(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

/** Rectangular ring frame as its own posable sub-group (entry-plane centred). */
function ringGroup(
  mats: PartMats,
  outerW: number,
  outerH: number,
  bar: number,
  ringDepth: number,
): THREE.Group {
  const g = new THREE.Group();
  const postX = (outerW - bar) / 2;
  boxInto(g, bar, outerH, ringDepth, mats.frame, -postX, outerH / 2, 0);
  boxInto(g, bar, outerH, ringDepth, mats.frame, postX, outerH / 2, 0);
  boxInto(g, outerW, bar, ringDepth, mats.frame, 0, outerH - bar / 2, 0);
  boxInto(g, outerW, 0.12, ringDepth, mats.frame, 0, 0.06, 0);
  return g;
}

/** Heavy door-termination portal (the buildVestibule end-frame recipe) as a
 *  posable sub-group, status strip included. */
function portalGroup(mats: PartMats): THREE.Group {
  const g = new THREE.Group();
  const pw = 3.6,
    ph = 3.8,
    bar = 0.28;
  const postX = (pw - bar) / 2;
  boxInto(g, bar, ph, 0.24, mats.frame, -postX, ph / 2, 0);
  boxInto(g, bar, ph, 0.24, mats.frame, postX, ph / 2, 0);
  boxInto(g, pw, bar, 0.24, mats.frame, 0, ph - bar / 2, 0);
  boxInto(g, pw, 0.14, 0.24, mats.frame, 0, 0.07, 0);
  boxInto(g, 0.2, 0.2, 0.26, mats.accent, -postX, ph - 0.32, 0);
  boxInto(g, 0.2, 0.2, 0.26, mats.accent, postX, ph - 0.32, 0);
  const statusMat = new THREE.MeshBasicMaterial({
    color: LIGHT_STATE_COLORS.idle,
  });
  boxInto(g, 1.2, 0.08, 0.28, statusMat, 0, INNER_H + 0.22, 0, "vestibuleGlow");
  return g;
}

/** Pose on the flex joint's constant-curvature arc at parameter t ∈ [0,1]
 *  (local frame: entry at origin facing +Z; +bend curves toward +X). */
function flexArcFrame(
  bendRad: number,
  length: number,
  t: number,
): { x: number; z: number; yaw: number } {
  if (Math.abs(bendRad) < 1e-4) return { x: 0, z: length * t, yaw: 0 };
  const r = length / bendRad;
  return {
    x: (1 - Math.cos(bendRad * t)) * r,
    z: Math.sin(bendRad * t) * r,
    yaw: bendRad * t,
  };
}

/**
 * FLEX JOINT — corrugated bellows with a parameterized bend (plan §5.1).
 * Local frame: entry portal plane at z=0 facing +Z, floor at y=0. No handrails
 * (pure corrugation, per the art); terminating portals are the CHAIN's job.
 */
export function buildFlexJoint(bendDeg: number, stretch = 0): THREE.Group {
  const group = new THREE.Group();
  const bend = clampFlexBendFine(bendDeg); // 🛬 solved chains render as solved
  const len = FLEX_REST_LEN + clampFlexStretch(stretch);
  group.name = "connectorFlex";
  group.userData = {
    isConnectorPart: true,
    kind: "flex",
    bendDeg: bend,
    stretch: clampFlexStretch(stretch),
  };
  const mats = partMats();
  const th = THREE.MathUtils.degToRad(bend);

  const N = 7; // rings (6 gaps → ≤10°/gap at full bend; 0.08 overlap covers the pleat shear)
  const frames = Array.from({ length: N }, (_, k) =>
    flexArcFrame(th, len, k / (N - 1)),
  );

  // Rings, alternating heavy/light for the accordion-pleat read.
  frames.forEach((f, i) => {
    const big = i % 2 === 0;
    const ring = ringGroup(
      mats,
      big ? 3.45 : 3.25,
      big ? 3.65 : 3.45,
      0.18,
      0.22,
    );
    ring.position.set(f.x, 0, f.z);
    ring.rotation.y = f.yaw;
    group.add(ring);
  });

  // Per-gap skin: fabric walls + ceiling + floor plate + glow strips, each gap
  // posed at its midpoint with the mean yaw; depth spans the ring distance
  // plus 0.16 overlap so the pleats never show daylight at full bend.
  for (let i = 0; i < N - 1; i++) {
    const a = frames[i],
      b = frames[i + 1];
    const gap = new THREE.Group();
    gap.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    gap.rotation.y = (a.yaw + b.yaw) / 2;
    const d = Math.hypot(b.x - a.x, b.z - a.z) + 0.16;
    boxInto(
      gap,
      0.06,
      INNER_H,
      d,
      mats.fabric,
      -(INNER_W / 2 + 0.03),
      INNER_H / 2,
      0,
    );
    boxInto(
      gap,
      0.06,
      INNER_H,
      d,
      mats.fabric,
      INNER_W / 2 + 0.03,
      INNER_H / 2,
      0,
    );
    boxInto(gap, INNER_W + 0.12, 0.06, d, mats.fabric, 0, INNER_H + 0.03, 0);
    boxInto(gap, INNER_W, 0.08, d, mats.floor, 0, 0.04, 0);
    for (const side of [-1, 1]) {
      const glowMat = new THREE.MeshBasicMaterial({
        color: LIGHT_STATE_COLORS.idle,
      });
      boxInto(
        gap,
        0.12,
        0.025,
        d - 0.06,
        glowMat,
        side * 0.55,
        0.095,
        0,
        "vestibuleGlow",
      );
    }
    group.add(gap);
  }

  // Exit pose for the chain cursor (P3 reads the same numbers via foldChainEnd).
  const end = frames[N - 1];
  group.userData.exit = { x: end.x, z: end.z, yawRad: end.yaw };
  return group;
}

/**
 * EXTENSION — straight tube of `bays × 0.6 m` (plan §5.2). Local frame: entry
 * at z=0 facing +Z. 'ribbed' = ring-per-bay + fabric (the vestibule look,
 * elongated); 'solid' = the art's rigid mid-tube (hull walls, groove seams
 * every 1.2 m, collar ring + amber band every 2.4 m).
 */
export function buildExtension(
  bays: number,
  skin: "ribbed" | "solid" = "ribbed",
  stretch = 0,
): THREE.Group {
  const group = new THREE.Group();
  const nBays = clampExtBays(bays);
  const len = nBays * EXT_BAY_LEN;
  group.name = "connectorExtension";
  group.userData = {
    isConnectorPart: true,
    kind: "ext",
    bays: nBays,
    skin,
    stretch: clampExtStretch(stretch),
  };
  // 🛬 Telescoping give: the whole tube scales along its axis to the solved
  // length — the fold math (segmentExit) uses the same delta, so meshes and
  // math agree. A ±0.6 m scale on a ≥1.2 m tube reads as the jetbridge
  // sliding section, exactly the fiction.
  const s = clampExtStretch(stretch);
  if (s !== 0) group.scale.z = (len + s) / len;
  const mats = partMats();

  if (skin === "ribbed") {
    // Ring frame at every bay boundary, continuous inner fabric tube between.
    for (let k = 0; k <= nBays; k++) {
      const big = k % 2 === 0;
      const ring = ringGroup(
        mats,
        big ? 3.45 : 3.25,
        big ? 3.65 : 3.45,
        0.18,
        0.22,
      );
      ring.position.set(0, 0, k * EXT_BAY_LEN);
      group.add(ring);
    }
    const fabricD = len - 0.2;
    boxInto(
      group,
      0.06,
      INNER_H,
      fabricD,
      mats.fabric,
      -(INNER_W / 2 + 0.03),
      INNER_H / 2,
      len / 2,
    );
    boxInto(
      group,
      0.06,
      INNER_H,
      fabricD,
      mats.fabric,
      INNER_W / 2 + 0.03,
      INNER_H / 2,
      len / 2,
    );
    boxInto(
      group,
      INNER_W + 0.12,
      0.06,
      fabricD,
      mats.fabric,
      0,
      INNER_H + 0.03,
      len / 2,
    );
  } else {
    // Solid hull: full-length walls + ceiling in frame gunmetal.
    boxInto(
      group,
      0.14,
      INNER_H,
      len,
      mats.frame,
      -(INNER_W / 2 + 0.07),
      INNER_H / 2,
      len / 2,
    );
    boxInto(
      group,
      0.14,
      INNER_H,
      len,
      mats.frame,
      INNER_W / 2 + 0.07,
      INNER_H / 2,
      len / 2,
    );
    boxInto(
      group,
      INNER_W + 0.28,
      0.12,
      len,
      mats.frame,
      0,
      INNER_H + 0.06,
      len / 2,
    );
    // Recessed groove seams every 1.2 m (panel-line read).
    for (let z = 1.2; z < len - 0.05; z += 1.2) {
      for (const side of [-1, 1]) {
        boxInto(
          group,
          0.02,
          INNER_H - 0.3,
          0.1,
          mats.groove,
          side * (INNER_W / 2 + 0.15),
          INNER_H / 2,
          z,
        );
      }
    }
    // Heavier collar ring + amber accent band every 2.4 m.
    for (let z = 0; z <= len + 0.01; z += 2.4) {
      const collar = ringGroup(mats, 3.55, 3.75, 0.22, 0.26);
      collar.position.set(0, 0, Math.min(z, len));
      group.add(collar);
      boxInto(
        group,
        3.56,
        0.1,
        0.1,
        mats.accent,
        0,
        INNER_H + 0.34,
        Math.min(z, len),
      );
    }
  }

  // Full-length floor plate + guide glow strips (both skins).
  boxInto(group, INNER_W, 0.08, len, mats.floor, 0, 0.04, len / 2);
  for (const side of [-1, 1]) {
    const glowMat = new THREE.MeshBasicMaterial({
      color: LIGHT_STATE_COLORS.idle,
    });
    boxInto(
      group,
      0.12,
      0.025,
      len - 0.2,
      glowMat,
      side * 0.55,
      0.095,
      len / 2,
      "vestibuleGlow",
    );
  }

  group.userData.exit = { x: 0, z: len, yawRad: 0 };
  return group;
}

// ── ⚓ #163: docking-adapter meshes ───────────────────────────────────────────
//
// Built in the language of the IDA collar the exterior view used to hang on an
// adapter door (#67 D2 — the owner's pixel-art reference): white soft-goods
// shell, black capture latches round a soft-capture ring, concentric silver
// guide rings with an X brace on a sealed hatch, blue truss struts back to the
// hull. ROUND on purpose (issue #163): every gangway and connector part is a
// rectangular frame, so a circle reads as "dock" at a glance, in every view.

/** Tube axis height above the deck. With DOCK_R_OUT it clears the 2 × 3 m
 *  door opening (only its top corners tuck behind the hull flange). */
const DOCK_CY = 1.55;
/** Inner radius of the hull flange / sealed hatch. */
const DOCK_R_IN = 1.6;
/** Shell radius. Ring + latches stay inside ~1.9 m, so two ports at
 *  MIN_DOOR_GAP (4 m) never touch. */
const DOCK_R_OUT = 1.72;
const DOCK_RING_TUBE = 0.14;
/** ⚓ The adapter's widest radius about its tube axis: the hull flange's rim.
 *  The soft-capture ring (1.86), the latches (~1.87) and the truss struts
 *  (~1.89) all stay inside it — so it is what anything testing the space a
 *  port or dock occupies must pad its axis by (docking.ts chainBoxesFor). */
export const DOCK_ENVELOPE_R = DOCK_R_OUT + 0.22;

const COL_SOFT_GOODS = 0xf2efe6;
const COL_LATCH = 0x14161c;
const COL_SILVER = 0xb8bfcc;
const COL_TRUSS = 0x2a6bd4;
const COL_HATCH = 0x1c2230;

/** One material set per build (the partMats discipline — per-build materials
 *  are what lets setVestibuleOpacity fade one tube without touching another). */
function dockMats() {
  return {
    soft: new THREE.MeshStandardMaterial({
      color: COL_SOFT_GOODS,
      roughness: 0.85,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    frame: new THREE.MeshStandardMaterial({
      color: COL_FRAME,
      roughness: 0.6,
      metalness: 0.5,
      side: THREE.DoubleSide,
    }),
    latch: new THREE.MeshStandardMaterial({
      color: COL_LATCH,
      roughness: 0.6,
      metalness: 0.4,
    }),
    silver: new THREE.MeshStandardMaterial({
      color: COL_SILVER,
      roughness: 0.4,
      metalness: 0.7,
    }),
    truss: new THREE.MeshStandardMaterial({
      color: COL_TRUSS,
      roughness: 0.55,
      metalness: 0.5,
    }),
    hatch: new THREE.MeshStandardMaterial({
      color: COL_HATCH,
      roughness: 0.5,
      metalness: 0.4,
      side: THREE.DoubleSide,
    }),
    accent: new THREE.MeshStandardMaterial({
      color: COL_ACCENT,
      roughness: 0.4,
      metalness: 0.5,
    }),
    floor: new THREE.MeshStandardMaterial({
      color: COL_FLOOR,
      roughness: 0.8,
      metalness: 0.35,
    }),
  };
}

/**
 * ONE half of a docking adapter. Local frame like every connector part: entry
 * plane at z=0 facing +Z, deck at y=0, exit at z=DOCK_HALF_LEN.
 *
 *  - `mating`: which end carries the soft-capture ring — the end that meets
 *    the OTHER half. The door's own half mates at its far end; the far door's
 *    half (second in the chain) mates at its near end.
 *  - `hullEnd`: the opposite end is fitted to a hull — a flange plus blue
 *    truss struts reaching back across the chain's portal margin to the wall.
 *  - `sealed`: a hatch closes the mating end — an UNDOCKED port.
 *  - `latchPhase`: the two halves' latches interleave instead of colliding.
 */
export function buildDockHalf(opts: {
  mating: "far" | "near";
  hullEnd?: boolean;
  sealed?: boolean;
  latchPhase?: number;
}): THREE.Group {
  const group = new THREE.Group();
  group.name = "connectorDockHalf";
  group.userData = {
    isConnectorPart: true,
    kind: "dock",
    mating: opts.mating,
    sealed: opts.sealed === true,
  };
  const mats = dockMats();
  const L = DOCK_HALF_LEN;
  const zMate = opts.mating === "far" ? L : 0;
  const zHull = opts.mating === "far" ? 0 : L;
  const outward = opts.mating === "far" ? 1 : -1; // from the tube toward the mating face

  const add = (mesh: THREE.Mesh, name?: string): THREE.Mesh => {
    if (name) mesh.name = name;
    group.add(mesh);
    return mesh;
  };

  // Soft-goods shell — the round body.
  const shellGeo = new THREE.CylinderGeometry(DOCK_R_OUT, DOCK_R_OUT, L, 32, 1, true);
  shellGeo.rotateX(Math.PI / 2); // axis +Y → +Z
  const shell = add(new THREE.Mesh(shellGeo, mats.soft));
  shell.position.set(0, DOCK_CY, L / 2);

  // A silver band round the middle (reads as a ring from above).
  const band = add(
    new THREE.Mesh(new THREE.TorusGeometry(DOCK_R_OUT + 0.01, 0.035, 6, 40), mats.silver),
  );
  band.position.set(0, DOCK_CY, L / 2);

  // Deck plate + the two guide strips every vestibule carries — named
  // 'vestibuleGlow' so the airlock light states tint a dock like a gangway.
  boxInto(group, 1.6, 0.08, L, mats.floor, 0, 0.04, L / 2);
  for (const side of [-1, 1]) {
    const glowMat = new THREE.MeshBasicMaterial({ color: LIGHT_STATE_COLORS.idle });
    boxInto(group, 0.12, 0.025, L - 0.1, glowMat, side * 0.55, 0.095, L / 2, "vestibuleGlow");
  }

  // Soft-capture ring + six black capture latches at the mating face. The
  // ring sits one tube radius inside its OWN half, so two mated halves' rings
  // meet face to face at the mating plane — centred on it, they were two
  // identical tori in one place (depth fighting; doubled under a fade).
  const ring = add(
    new THREE.Mesh(new THREE.TorusGeometry(DOCK_R_OUT, DOCK_RING_TUBE, 10, 40), mats.soft),
    "dockCaptureRing",
  );
  ring.position.set(0, DOCK_CY, zMate - outward * DOCK_RING_TUBE);
  const phase = opts.latchPhase ?? 0;
  for (let i = 0; i < 6; i++) {
    const a = phase + (i / 6) * Math.PI * 2 + Math.PI / 6;
    const latch = add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.2), mats.latch));
    latch.position.set(
      Math.cos(a) * DOCK_R_OUT,
      DOCK_CY + Math.sin(a) * DOCK_R_OUT,
      zMate - outward * 0.1,
    );
    latch.rotation.z = a;
  }

  if (opts.hullEnd) {
    // Hull flange: a gunmetal annulus just proud of the door frame.
    const flange = add(
      new THREE.Mesh(new THREE.RingGeometry(DOCK_R_IN, DOCK_ENVELOPE_R, 40), mats.frame),
    );
    flange.position.set(0, DOCK_CY, zHull);
    // Blue truss struts bracing back across the portal margin to the wall.
    for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (3 * Math.PI) / 2]) {
      const strut = add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.9), mats.truss));
      const r = DOCK_R_OUT + 0.12;
      strut.position.set(
        Math.cos(a) * r,
        DOCK_CY + Math.sin(a) * r,
        zHull + outward * 0.15,
      );
    }
  }

  if (opts.sealed) {
    // The hatch: a dark disc with an amber rim, silver guide rings, an X
    // brace, and a glowing ring — ready, sealed, waiting for the other half.
    const face = zMate + outward * 0.02;
    const disc = add(new THREE.Mesh(new THREE.CircleGeometry(DOCK_R_OUT - 0.02, 40), mats.hatch));
    disc.position.set(0, DOCK_CY, face);
    const rim = add(
      new THREE.Mesh(new THREE.TorusGeometry(DOCK_R_OUT - 0.14, 0.05, 6, 40), mats.accent),
    );
    rim.position.set(0, DOCK_CY, face + outward * 0.02);
    for (const r of [0.95, 0.62]) {
      const guide = add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 6, 32), mats.silver));
      guide.position.set(0, DOCK_CY, face + outward * 0.04);
    }
    for (const rz of [Math.PI / 4, -Math.PI / 4]) {
      const brace = add(new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 0.06), mats.silver));
      brace.position.set(0, DOCK_CY, face + outward * 0.05);
      brace.rotation.z = rz;
    }
    const glow = add(
      new THREE.Mesh(
        new THREE.TorusGeometry(0.3, 0.035, 6, 24),
        new THREE.MeshBasicMaterial({ color: LIGHT_STATE_COLORS.idle }),
      ),
      "vestibuleGlow",
    );
    glow.position.set(0, DOCK_CY, face + outward * 0.07);
  }

  group.userData.exit = { x: 0, z: L, yawRad: 0 };
  return group;
}

/**
 * A chain of nothing but dock halves, as a round tunnel: halves alternate
 * near/far mating so each pair meets ring to ring, every half is fitted to a
 * hull at its outer end (the chain's two ends are two doors), and a trailing
 * unmated half — a lone PORT — is sealed. Same fold as foldChainEnd (halves
 * start at the portal margin), same outer contract as buildConnectorChain.
 */
function buildDockTunnel(
  doorId: VestibuleDoorId,
  segments: ConnectorSegment[],
  at?: TubeAnchor,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "dockingVestibule"; // world.ts treats docks exactly like vestibules
  group.userData = {
    doorId,
    isVestibule: true,
    isConnectorChain: true,
    isDockAdapter: true,
    lightState: "idle",
    segments,
  };
  const n = segments.length;
  let z = CHAIN_PORTAL_MARGIN;
  for (let i = 0; i < n; i++) {
    const nearHalf = i % 2 === 0;
    const half = buildDockHalf({
      mating: nearHalf ? "far" : "near",
      hullEnd: true,
      sealed: nearHalf && i === n - 1,
      latchPhase: nearHalf ? 0 : Math.PI / 6,
    });
    half.position.set(0, 0, z);
    group.add(half);
    z += DOCK_HALF_LEN;
  }
  const pose = at
    ? poseFromWall(at.wall, at.lateral, at.lateral, at.half)
    : physicalDoorPose(doorId);
  group.position.set(pose.x, 0, pose.z);
  group.rotation.y = pose.outwardYaw;
  return group;
}

/** ⚓ An UNDOCKED port: this door's half alone, hatch sealed. */
export function buildDockPortStub(
  doorId: VestibuleDoorId,
  at?: TubeAnchor,
): THREE.Group {
  const stub = buildDockTunnel(doorId, [{ kind: "dock" }], at);
  stub.userData.isDockPortStub = true;
  return stub;
}

/** Exit pose of one segment in ITS OWN local frame (pure math — no meshes).
 *  🛬 Fine (unsnapped) bends + ext telescoping stretch — solved chains fold
 *  exactly as solved. */
function segmentExit(seg: ConnectorSegment): {
  x: number;
  z: number;
  yawRad: number;
} {
  if (seg.kind === "flex") {
    const th = THREE.MathUtils.degToRad(clampFlexBendFine(seg.bendDeg ?? 0));
    const len = FLEX_REST_LEN + clampFlexStretch(seg.stretch ?? 0);
    const f = flexArcFrame(th, len, 1);
    return { x: f.x, z: f.z, yawRad: f.yaw };
  }
  // ⚓ A docking-adapter half is rigid and straight.
  if (seg.kind === "dock") return { x: 0, z: DOCK_HALF_LEN, yawRad: 0 };
  return {
    x: 0,
    z:
      clampExtBays(seg.bays ?? EXT_BAYS_MIN) * EXT_BAY_LEN +
      clampExtStretch(seg.stretch ?? 0),
    yawRad: 0,
  };
}

/**
 * 🛬 THE JETBRIDGE SOLVER (owner's ruling): adjust a chain's FREE parameters
 * — every flex bend (continuous, ±60°), every flex stretch, every ext
 * telescope — so the folded chain lands EXACTLY on a target pose (a real
 * module's door face, from the station atlas). Bends EQUALIZE by
 * construction: the required heading change is distributed evenly across
 * the flex joints as the starting point (the domino effect the owner
 * described), and a light regularizer keeps them together while the
 * position residual is absorbed. Bays stay integral (structure); the
 * continuous give lives in bends + stretches. Returns the solved chain +
 * the remaining residual — callers decide if the fit is good enough.
 */
export function solveChain(
  segments: ConnectorSegment[],
  target: { x: number; z: number; yawRad: number },
): {
  segments: ConnectorSegment[];
  residualDist: number;
  residualYawDeg: number;
} {
  const segs = segments.map((s) => ({ ...s }));
  const flexIdx = segs
    .map((s, i) => (s.kind === "flex" ? i : -1))
    .filter((i) => i >= 0);
  const extIdx = segs
    .map((s, i) => (s.kind === "ext" ? i : -1))
    .filter((i) => i >= 0);

  // Equalized initialization: split the needed heading change across flexes.
  if (flexIdx.length > 0) {
    const per = THREE.MathUtils.radToDeg(target.yawRad) / flexIdx.length;
    for (const i of flexIdx) segs[i].bendDeg = clampFlexBendFine(per);
  }

  // Free parameter vector: [flex bends (deg), flex stretches, ext stretches].
  const read = (): number[] => [
    ...flexIdx.map((i) => segs[i].bendDeg ?? 0),
    ...flexIdx.map((i) => segs[i].stretch ?? 0),
    ...extIdx.map((i) => segs[i].stretch ?? 0),
  ];
  const write = (p: number[]): void => {
    let k = 0;
    for (const i of flexIdx) segs[i].bendDeg = clampFlexBendFine(p[k++]);
    for (const i of flexIdx) segs[i].stretch = clampFlexStretch(p[k++]);
    for (const i of extIdx) segs[i].stretch = clampExtStretch(p[k++]);
  };
  const errOf = (): [number, number, number] => {
    const e = foldChainEnd(segs);
    return [e.x - target.x, e.z - target.z, e.yawRad - target.yawRad];
  };

  // Damped numeric Gauss–Newton, 60 iterations — tiny problem, instant.
  const YAW_W = 3.0; // a degree of heading error matters more than a cm
  for (let iter = 0; iter < 60; iter++) {
    const p = read();
    const e0 = errOf();
    const cost = Math.hypot(e0[0], e0[1]) + YAW_W * Math.abs(e0[2]);
    if (cost < 0.005) break;
    // Numeric jacobian columns.
    const grad: number[] = new Array(p.length).fill(0);
    for (let j = 0; j < p.length; j++) {
      const h = j < flexIdx.length ? 0.5 : 0.01; // deg vs metres
      const pj = p.slice();
      pj[j] += h;
      write(pj);
      const e1 = errOf();
      grad[j] = (Math.hypot(e1[0], e1[1]) + YAW_W * Math.abs(e1[2]) - cost) / h;
      write(p);
    }
    // Equalization pull: bends drift toward their mean (owner's domino).
    if (flexIdx.length > 1) {
      const mean =
        flexIdx.reduce((s, i) => s + (segs[i].bendDeg ?? 0), 0) /
        flexIdx.length;
      for (let j = 0; j < flexIdx.length; j++) {
        grad[j] += 0.02 * (p[j] - mean);
      }
    }
    const norm = Math.hypot(...grad);
    if (norm < 1e-6) break;
    const step = Math.min(1, cost / norm) * 0.6;
    write(
      p.map(
        (v, j) =>
          v - ((step * grad[j]) / norm) * (j < flexIdx.length ? 8 : 0.4),
      ),
    );
  }

  const e = errOf();
  return {
    segments: segs,
    residualDist: Math.hypot(e[0], e[1]),
    residualYawDeg: Math.abs(THREE.MathUtils.radToDeg(e[2])),
  };
}

/**
 * Fold the transform cursor through a segment chain (pure math): returns the
 * chain's EXIT pose in the chain-local frame (entry at origin facing +Z).
 * P3 poses the far room's projection with exactly this. Includes the two
 * portal margins so meshes and math agree.
 */
export function foldChainEnd(segments: ConnectorSegment[]): {
  x: number;
  z: number;
  yawRad: number;
} {
  let x = 0,
    z = CHAIN_PORTAL_MARGIN,
    yaw = 0;
  for (const seg of segments) {
    const e = segmentExit(seg);
    // Rotate the segment's local exit offset by the accumulated yaw.
    x += e.x * Math.cos(yaw) + e.z * Math.sin(yaw);
    z += -e.x * Math.sin(yaw) + e.z * Math.cos(yaw);
    yaw += e.yawRad;
  }
  // Exit portal margin along the final heading.
  x += CHAIN_PORTAL_MARGIN * Math.sin(yaw);
  z += CHAIN_PORTAL_MARGIN * Math.cos(yaw);
  return { x, z, yawRad: yaw };
}

/** Gap between the door face / chain end and the heavy portal planes. */
export const CHAIN_PORTAL_MARGIN = 0.3;

// ── 🚪🔒 The walkway through a connection (airlock crossing) ────────────────

/** A point on a connection's walkway centreline in the connector's own frame
 *  (z = 0 at the door face, +Z outward, the frame buildVestibule and
 *  buildConnectorChain build in), with `s` the distance walked to reach it. */
export interface WalkwayPoint {
  x: number;
  z: number;
  s: number;
}

/**
 * The walkway centreline from the door face to the far end: a straight
 * vestibule is one DEPTH-long run; a chain folds its portal margins and each
 * segment exactly as foldChainEnd does, following every flex joint's arc.
 * Points are about `spacing` apart. `endYaw` is the heading at the far end.
 */
export function connectorCentreline(
  segments?: readonly ConnectorSegment[] | null,
  spacing = 0.4,
): { points: WalkwayPoint[]; length: number; endYaw: number } {
  const points: WalkwayPoint[] = [{ x: 0, z: 0, s: 0 }];
  let x = 0,
    z = 0,
    yaw = 0,
    s = 0;
  const run = (
    len: number,
    frameAt: (t: number) => { x: number; z: number; yaw: number },
  ): void => {
    if (len <= 0) return;
    const c = Math.cos(yaw),
      sn = Math.sin(yaw);
    const n = Math.max(1, Math.ceil(len / spacing));
    for (let i = 1; i <= n; i++) {
      const f = frameAt(i / n);
      points.push({ x: x + f.x * c + f.z * sn, z: z - f.x * sn + f.z * c, s: s + (len * i) / n });
    }
    const e = frameAt(1);
    x += e.x * c + e.z * sn;
    z += -e.x * sn + e.z * c;
    yaw += e.yaw;
    s += len;
  };
  const straight = (len: number): void => run(len, (t) => ({ x: 0, z: len * t, yaw: 0 }));
  if (!segments || segments.length === 0) {
    straight(DEPTH);
  } else {
    straight(CHAIN_PORTAL_MARGIN);
    for (const seg of segments) {
      if (seg.kind === "flex") {
        const th = THREE.MathUtils.degToRad(clampFlexBendFine(seg.bendDeg ?? 0));
        const len = FLEX_REST_LEN + clampFlexStretch(seg.stretch ?? 0);
        run(len, (t) => flexArcFrame(th, len, t));
      } else {
        straight(segmentExit(seg).z);
      }
    }
    straight(CHAIN_PORTAL_MARGIN);
  }
  return { points, length: s, endYaw: yaw };
}

/** The walkway between two distances along the centreline: every sampled
 *  point past `from`, ending exactly at `to` (interpolated). */
export function walkwayBetween(
  line: { points: readonly WalkwayPoint[] },
  from: number,
  to: number,
): WalkwayPoint[] {
  const out: WalkwayPoint[] = [];
  const pts = line.points;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    if (b.s <= from) continue;
    if (b.s >= to) {
      const t = b.s > a.s ? (to - a.s) / (b.s - a.s) : 1;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, s: to });
      return out;
    }
    out.push(b);
  }
  const last = pts[pts.length - 1];
  if (last && (out.length === 0 || out[out.length - 1].s < last.s)) out.push(last);
  return out;
}

/**
 * A shut hatch across one end of a connection, in the connector's frame: the
 * door at its face (`near`) or the far module's door at its end (`far`). The
 * airlock shows the far one while you walk the tube, and both while sealed.
 */
export function buildConnectorEndCap(
  segments: readonly ConnectorSegment[] | null | undefined,
  end: "near" | "far",
): THREE.Group {
  const cap = new THREE.Group();
  cap.name = end === "far" ? "airlockFarHatch" : "airlockNearHatch";
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(INNER_W, INNER_H, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x3a4454, roughness: 0.6, metalness: 0.4 }),
  );
  slab.position.y = INNER_H / 2;
  cap.add(slab);
  // A dark seam down the middle, so it reads as a pair of shut door leaves.
  const seam = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, INNER_H - 0.2, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x151a22, roughness: 0.8 }),
  );
  seam.position.y = INNER_H / 2;
  cap.add(seam);
  if (end === "near") {
    cap.position.z = 0.02;
    return cap;
  }
  const line = connectorCentreline(segments, 10);
  const tip = line.points[line.points.length - 1];
  cap.position.set(tip.x - Math.sin(line.endYaw) * 0.02, 0, tip.z - Math.cos(line.endYaw) * 0.02);
  cap.rotation.y = line.endYaw;
  return cap;
}

/**
 * 🚪🔒 A heading (the first-person look's convention: direction
 * (sin h, cos h)) carried through a connection from the room at one end to
 * the room at the other, so it points the same way along the tube. The two
 * doors' outward headings are each in their own room; `endYaw` is the tube's
 * heading at its far end in the departure door's frame (connectorCentreline),
 * where the arrival door faces back along it.
 */
export function headingAcrossConnector(
  heading: number,
  departureOutwardYaw: number,
  endYaw: number,
  arrivalOutwardYaw: number,
): number {
  const h = heading - departureOutwardYaw - endYaw - Math.PI + arrivalOutwardYaw;
  return Math.atan2(Math.sin(h), Math.cos(h));
}

/**
 * 🧭 The turn that keeps a heading, or the camera, pointing the same way
 * through the station from the room at one end of a connection to the room at
 * the other (#102): the walls the two doors are in, and the bend of the tube
 * between them. It undoes the angle the outside view draws the far module at
 * (projectionPoseFromWall's rotY).
 */
export function turnAcrossConnector(
  departureWall: DoorWall,
  segments: readonly ConnectorSegment[] | null | undefined,
  arrivalOutwardYaw: number,
): number {
  return headingAcrossConnector(
    0,
    poseFromWall(departureWall, 0, 0).outwardYaw,
    connectorCentreline(segments).endYaw,
    arrivalOutwardYaw,
  );
}

// ── #62 P3: far-room projection pose ─────────────────────────────────────────

/** Room half-width (11.8 / 2) — the projection box's centre sits this far past
 *  the chain exit along the arrival heading (+ the exit-portal margin), when
 *  the far module's size is not known. */
export const ROOM_HALF = 5.9;
/** The way across a plain gangway, from door face to door face. */
const GANGWAY = 3.2;

/** Outward-normal yaw of each door in ROOM-LOCAL frame (matches the
 *  buildVestibule placement switch: south faces +Z = yaw 0). */
// 🚪 #18: the door-slide delta plumbing is GONE — a record's lateral is the
// live position, folded at the read boundary. This module poses doors with
// plain physicalDoorPose and needs no pushed state.

/**
 * Where (and at what rotation) the FAR room's gray-box projection sits for a
 * door connection — pure math, room-local coordinates (P3 replaces the
 * hardcoded cardinal 15.2 offset with this; S-slices reuse it for map views).
 *
 * With `segments`: fold the chain from the door face, place the box centre
 * `farHalf` past the exit along the final heading; the box's rotation comes
 * from `farDoor` (the far room is oriented so that door faces BACK along the
 * arrival heading) or defaults to the heading itself. Without segments: the
 * plain gangway straight out from the door.
 */
export function projectionPoseForDoor(
  doorId: VestibuleDoorId,
  segments?: ConnectorSegment[],
  farWall?: DoorWall | null,
  farLateral = 0,
  farHalf?: number,
): { x: number; z: number; rotY: number } {
  const p = physicalDoorPose(doorId);
  return projectionPoseFromWall(
    p.wall,
    p.tangent === "x" ? p.x : p.z,
    segments,
    farWall,
    farLateral,
    farHalf,
  );
}

/**
 * The pose core, in pure {wall, lateral} currency — no door ids anywhere.
 *
 * REDONE with the pairing record: the third parameter used to be the far
 * door's ID, and this function guessed its wall from its name. An id names a
 * door; it does not place one (a room's record can put "east" on the west
 * wall, and a free door's id places nothing at all). The far WALL now arrives
 * from the pairing record / atlas — data written by someone who actually knew
 * — and an absent wall means "unknown": the box faces the arrival heading
 * rather than a guessed direction.
 *
 * Taking the NEAR side as wall+lateral (not an id) is what lets atlas hops
 * compose: a neighbour room's door is not in this client's pose snapshot, but
 * its harvested wall+lateral travel with the atlas entry.
 */
export function projectionPoseFromWall(
  nearWall: DoorWall,
  nearLateral: number,
  segments?: ConnectorSegment[],
  farWall?: DoorWall | null,
  farLateral = 0,
  // 🛑📐 The FAR module's half-extent along its door's wall normal: the tube
  // meets that module's face, so its centre sits this far beyond the tube's
  // end. Unknown: the uniform box the exterior falls back to; a known-size
  // neighbour (atlas dims) passes its true half, or a 5×5 module would be
  // drawn 9 m closer than the tube that reaches it (review, round 8).
  farHalf?: number,
  /** The NEAR module's half-extents, when it isn't the room we are in. */
  nearHalf?: { halfX: number; halfZ: number },
): { x: number; z: number; rotY: number } {
  const doorPose = poseFromWall(nearWall, nearLateral, nearLateral, nearHalf);
  const dYaw = doorPose.outwardYaw;
  const dPos = doorPose;
  if (!segments || segments.length === 0) {
    // Straight-gangway pairing. Historically rotY was hard 0 — right only for
    // the opposite-wall case. A known far wall orients it honestly now, and
    // exactly reproduces the old pose when the far wall IS opposite (rotY
    // computes to 0 there), so classic renders are bit-identical.
    const distance = GANGWAY + (farHalf ?? 6);
    const centre = {
      x: dPos.x + Math.sin(dYaw) * distance,
      z: dPos.z + Math.cos(dYaw) * distance,
    };
    const rotY0 = farWall
      ? dYaw + Math.PI - poseFromWall(farWall, 0, 0).outwardYaw
      : 0;
    return farWall
      ? { ...shiftByFarLateral(centre, rotY0, farWall, farLateral), rotY: rotY0 }
      : { ...centre, rotY: rotY0 };
  }
  const exit = foldChainEnd(segments);
  // Chain-local exit → room frame (rotate by the door's outward yaw).
  const xr = dPos.x + exit.x * Math.cos(dYaw) + exit.z * Math.sin(dYaw);
  const zr = dPos.z - exit.x * Math.sin(dYaw) + exit.z * Math.cos(dYaw);
  const heading = dYaw + exit.yawRad; // world heading at the chain exit
  const reach = farHalf ?? ROOM_HALF;
  const centre = {
    x: xr + Math.sin(heading) * reach,
    z: zr + Math.cos(heading) * reach,
  };
  // Far room rotation: its far door faces BACK along the arrival heading.
  const rotY = farWall
    ? heading + Math.PI - poseFromWall(farWall, 0, 0).outwardYaw
    : heading;
  return farWall
    ? { ...shiftByFarLateral(centre, rotY, farWall, farLateral), rotY }
    : { ...centre, rotY };
}

/**
 * 🧭 An OFF-CENTRE far door slides the whole far module sideways: the tube
 * lands on the door, so a door 2 m along its wall puts the module centre 2 m
 * the other way. Pure tangent shift — the radial (outward) part of the pose is
 * untouched, so farLateral 0 reproduces the unshifted pose exactly.
 * The tangent is module-local (+x along n/s walls, +z along e/w), rotated into
 * the near room's frame by the module's rotY using the same rotation
 * convention atlasLayout composes with.
 */
function shiftByFarLateral(
  centre: { x: number; z: number },
  rotY: number,
  farWall: DoorWall,
  farLateral: number,
): { x: number; z: number } {
  if (!farLateral) return centre;
  const t =
    farWall === "y-" || farWall === "y+"
      ? { x: farLateral, z: 0 }
      : { x: 0, z: farLateral };
  const c = Math.cos(rotY),
    s = Math.sin(rotY);
  return {
    x: centre.x - (t.x * c + t.z * s),
    z: centre.z - (-t.x * s + t.z * c),
  };
}

/**
 * Build a full connector chain outward from `doorId` (plan §5/P1): heavy
 * portal at the door face, each segment posed at the folded cursor, heavy
 * portal at the exit. Same outer positioning contract as buildVestibule
 * (group at the ±6 wall, local +Z = outward door axis), and the group answers
 * to setVestibuleLightState / setVestibuleOpacity unchanged.
 */
export function buildConnectorChain(
  doorId: VestibuleDoorId,
  segments: ConnectorSegment[],
  at?: TubeAnchor, // see buildVestibule
): THREE.Group {
  // ⚓ #163: a dock is a round tunnel, not a gangway between portal frames —
  // and because every renderer (room view, the exterior's neighbour links, the
  // first-person neighbour shells) comes through here, it is round in all of
  // them without a single call-site change.
  if (isAllDockSegments(segments)) return buildDockTunnel(doorId, segments, at);
  const group = new THREE.Group();
  group.name = "dockingVestibule"; // world.ts treats chains exactly like vestibules
  group.userData = {
    doorId,
    isVestibule: true,
    isConnectorChain: true,
    lightState: "idle",
    segments,
  };
  const mats = partMats();

  // Door-face portal.
  const entry = portalGroup(mats);
  entry.position.set(0, 0, 0.12);
  group.add(entry);

  // Fold the cursor through the segments, adding each part's meshes.
  let x = 0,
    z = CHAIN_PORTAL_MARGIN,
    yaw = 0;
  for (const seg of segments) {
    const part =
      seg.kind === "flex"
        ? buildFlexJoint(seg.bendDeg ?? 0, seg.stretch ?? 0)
        : seg.kind === "dock"
          ? // A half inside a gangway (never built by the UI — a peer's odd
            // record): draw it, so meshes and the fold still agree.
            buildDockHalf({ mating: "far" })
          : buildExtension(
              seg.bays ?? EXT_BAYS_MIN,
              seg.skin ?? "ribbed",
              seg.stretch ?? 0,
            );
    part.position.set(x, 0, z);
    part.rotation.y = yaw;
    group.add(part);
    const e = part.userData.exit as { x: number; z: number; yawRad: number };
    x += e.x * Math.cos(yaw) + e.z * Math.sin(yaw);
    z += -e.x * Math.sin(yaw) + e.z * Math.cos(yaw);
    yaw += e.yawRad;
  }

  // Exit portal at the folded end, facing the final heading.
  const exit = portalGroup(mats);
  exit.position.set(x + 0.18 * Math.sin(yaw), 0, z + 0.18 * Math.cos(yaw));
  exit.rotation.y = yaw;
  group.add(exit);

  // Same wall-face placement as buildVestibule (or the atlas anchor override).
  const pose = at
    ? poseFromWall(at.wall, at.lateral, at.lateral, at.half)
    : physicalDoorPose(doorId);
  group.position.set(pose.x, 0, pose.z);
  group.rotation.y = pose.outwardYaw;
  return group;
}

/**
 * Tint every mesh named 'vestibuleGlow' (guide strips + portal status strips)
 * to reflect the airlock state: idle cyan, cycling amber, fault red.
 */
export function setVestibuleLightState(
  group: THREE.Group,
  state: VestibuleLightState,
): void {
  const color = LIGHT_STATE_COLORS[state];
  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh && child.name === "vestibuleGlow") {
      const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.color.setHex(color);
    }
  });
  group.userData.lightState = state;
}

/**
 * Fade the whole vestibule to the given opacity (#51 — paired doors keep a
 * persistent vestibule that rests lightly transparent and solidifies as the
 * player approaches). Materials are deduped (structural materials are shared
 * by many meshes within one build; glow strips are individual), and the
 * `transparent` flag is dropped again at full opacity so the solid look
 * renders in the opaque pass (no blend-sorting artifacts).
 *
 * Orthogonal to setVestibuleLightState: this writes only opacity/transparent,
 * the light state writes only color.
 */
export function setVestibuleOpacity(group: THREE.Group, opacity: number): void {
  const transparent = opacity < 0.999;
  const seen = new Set<THREE.Material>();
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      mat.opacity = opacity;
      // three.js compiles an opaque material with its alpha forced to 1 and
      // doesn't recompile on a `transparent` flip alone, so a tube first drawn
      // solid (the airlock's arrival tube) would never fade again.
      if (mat.transparent !== transparent) {
        mat.transparent = transparent;
        mat.needsUpdate = true;
      }
    }
  });
  group.userData.opacity = opacity;
}
