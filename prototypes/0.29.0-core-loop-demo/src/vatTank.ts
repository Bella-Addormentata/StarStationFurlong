/**
 * 🧬 The tank of a clone vat, with all in it that moves: its glass, the door that spins open round
 * it, the bath that drains and fills, and the handle that plays all that (devices.ts
 * CloneVatHandle). The clone vat has one of these between its plinth and its cap (furniture.ts
 * buildCloneVat), and the quad vat four in a row (quadVatBuild.ts).
 *
 * All measures are vatGauge.ts's, which also says how the fox is squeezed to fit, so a clone
 * comes out of any of them in the same way.
 *
 * Local frame: the tank stands on its own axis, and the door is at +z.
 */

import * as THREE from "three";
import type { CloneVatHandle } from "./devices";
import type { BuildCtx } from "./furniture";
import { FILLS_IN_S } from "./poolWater";
import { VAT_DOOR_ARC, VAT_DOOR_TOP_Y, VAT_GLASS_BASE_Y, VAT_GLASS_H, VAT_GLASS_R as R, VAT_PAD_Y } from "./vatGauge";

const VAT_DOOR_OPEN = Math.PI; // leaf spun round to the back, behind the shell
const VAT_BEAT_TIME = 0.5; // full-tank hold before the drain starts
const VAT_DRAIN_TIME = 1.6;
const VAT_EMPTY_TIME = 0.5; // drained tank held shut so "empty" reads first
const VAT_DOOR_TIME = 1.1;
const VAT_REFILL_TIME = 2.8;
const STEEL = 0x8a93a0;
const GLASS_TOP = VAT_GLASS_BASE_Y + VAT_GLASS_H;

export interface TankLook {
  /** The colour of the bath, and of the brighter middle of it. */
  liquid: number;
  core: number;
  /** The light that it gives, or none: a room is drawn with few of those. */
  light?: { strong: number; far: number };
  /** Which of its vat's tanks it is, from 1 on, where that has more than one (vatSpots.ts). */
  tank?: number;
}

export interface TankNow {
  /** How full it is, 0 to 1. */
  level(): number;
  /** Nobody comes out of it. */
  rests(): boolean;
}

export function buildVatTank({ m, flat, place, attach, addLight }: BuildCtx, look: TankLook): TankNow {
  // ── Glass: fixed back shell + fixed transom over the doorway + the
  //    spinning front door leaf (VAT_DOOR_ARC wide, VAT_DOOR_TOP_Y tall).
  //    CylinderGeometry θ=0 sits on +z (vertex = (sinθ, y, cosθ)), so a leaf
  //    centred on the +z axis starts at −arc/2.
  const glassMat = () => {
    const gm = m(0x9bd4e8, 0.05, 0.1);
    gm.side = THREE.DoubleSide;
    gm.userData.baseOpacity = 0.22; // translucent tube (morph fade contract)
    return gm;
  };
  place(
    new THREE.CylinderGeometry(
      R,
      R,
      VAT_GLASS_H,
      40,
      1,
      true,
      VAT_DOOR_ARC / 2,
      Math.PI * 2 - VAT_DOOR_ARC,
    ),
    glassMat(),
    0,
    VAT_GLASS_BASE_Y + VAT_GLASS_H / 2,
    0,
  );
  const transomH = GLASS_TOP - VAT_DOOR_TOP_Y;
  place(
    new THREE.CylinderGeometry(
      R,
      R,
      transomH,
      20,
      1,
      true,
      -VAT_DOOR_ARC / 2,
      VAT_DOOR_ARC,
    ),
    glassMat(),
    0,
    VAT_DOOR_TOP_Y + transomH / 2,
    0,
  );
  // Steel lintel strip along the transom's lower edge — frames the doorway
  const lintelMat = m(STEEL, 0.5, 0.5);
  lintelMat.side = THREE.DoubleSide;
  place(
    new THREE.CylinderGeometry(
      R + 0.015,
      R + 0.015,
      0.05,
      20,
      1,
      true,
      -VAT_DOOR_ARC / 2,
      VAT_DOOR_ARC,
    ),
    lintelMat,
    0,
    VAT_DOOR_TOP_Y + 0.025,
    0,
  );
  const leafH = VAT_DOOR_TOP_Y - VAT_GLASS_BASE_Y;
  const doorGroup = new THREE.Group();
  doorGroup.name = "cloneVatDoor";
  doorGroup.position.set(0, VAT_GLASS_BASE_Y + leafH / 2, 0); // on the tube axis
  attach(doorGroup);
  const doorMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(
      R + 0.012,
      R + 0.012,
      leafH,
      20,
      1,
      true,
      -VAT_DOOR_ARC / 2,
      VAT_DOOR_ARC,
    ),
    glassMat(),
  );
  doorGroup.add(doorMesh);
  // Thin steel edge rails on the door leaf so the spin reads from afar
  for (const edge of [-VAT_DOOR_ARC / 2, VAT_DOOR_ARC / 2]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, leafH, 0.035),
      m(STEEL, 0.5, 0.5),
    );
    rail.position.set(
      Math.sin(edge) * (R + 0.02),
      0,
      Math.cos(edge) * (R + 0.02),
    );
    doorGroup.add(rail);
  }

  // ── Nutrient bath: emissive green column, origin at its BOTTOM (the pad)
  //    so scale.y is the fill level (drains downward like the art's outflow
  //    panels).
  const liquidH = GLASS_TOP - 0.05 - VAT_PAD_Y;
  const liquidGeo = new THREE.CylinderGeometry(R - 0.04, R - 0.04, liquidH, 36);
  liquidGeo.translate(0, liquidH / 2, 0);
  const liquidMat = flat(look.liquid);
  liquidMat.userData.baseOpacity = 0.5;
  const liquid = place(liquidGeo, liquidMat, 0, VAT_PAD_Y, 0);
  // Inner glow core (brighter, thinner — reads as depth in the bath)
  const coreH = liquidH - 0.25;
  const coreGeo = new THREE.CylinderGeometry(0.28, 0.28, coreH, 16);
  coreGeo.translate(0, coreH / 2, 0);
  const coreMat = flat(look.core);
  coreMat.userData.baseOpacity = 0.35;
  const core = place(coreGeo, coreMat, 0, VAT_PAD_Y + 0.03, 0);
  // Bath glow light (dims as the tank drains — handle-owned post-morph)
  const bathLight = look.light ? new THREE.PointLight(look.liquid, 0, look.light.far) : null;
  if (bathLight) addLight(bathLight, 0, 1.7, 0, look.light!.strong);

  // ── Handle: BEAT → DRAIN → EMPTY → OPEN (onOpen) / CLOSE → REFILL.
  //    The door only ever opens on a drained tank (OPEN follows EMPTY), and
  //    the tank only ever refills behind a shut door (REFILL follows CLOSE).
  type VatPhase =
    | "IDLE_FULL"
    | "BEAT"
    | "DRAIN"
    | "EMPTY"
    | "OPEN"
    | "IDLE_OPEN"
    | "CLOSE"
    | "REFILL";
  let phase: VatPhase = "IDLE_FULL";
  let t = 0;
  let level = 1; // liquid fill 0..1
  let rest = 1; // …and where it stands between two clones
  let doorAngle = 0; // 0 closed → VAT_DOOR_OPEN tucked behind
  // Where CLOSE / REFILL start from: a cycle cut short mid-drain or mid-spin
  // eases home from where it is instead of snapping wide open first.
  let closeFrom = 0;
  let refillFrom = 0;
  let onOpenCb: (() => void) | null = null;
  const smooth = (v: number) => v * v * (3 - 2 * v);

  // World re-shows every furniture mesh each frame while the room view is up
  // (zoom ≤ 2) and hides them all from space, so the bath is never forced
  // VISIBLE here — but a drained one is re-hidden every frame, idle phases
  // included, or the empty column renders as a flat green disc on the pad.
  const hideIfDrained = () => {
    if (level > 0.005) return;
    liquid.visible = false;
    core.visible = false;
  };
  const applyPose = () => {
    const l = Math.max(0.0001, level); // scale 0 breaks matrix inversion
    liquid.scale.y = l;
    core.scale.y = l;
    hideIfDrained();
    doorGroup.rotation.y = doorAngle;
  };
  const glow = () => {
    if (bathLight) bathLight.intensity = (bathLight.userData.targetIntensity as number) * (0.2 + 0.8 * level);
  };

  const handle: CloneVatHandle = {
    beginSpawnCycle(onOpen: () => void): void {
      phase = "BEAT";
      t = 0;
      level = 1;
      doorAngle = 0;
      onOpenCb = onOpen;
      applyPose();
    },
    closeAndRefill(): void {
      // Idempotent: already sealed, or already sealing.
      if (phase === "IDLE_FULL" || phase === "CLOSE" || phase === "REFILL") {
        return;
      }
      phase = "CLOSE";
      t = 0;
      closeFrom = doorAngle;
      onOpenCb = null; // a pending open is superseded — never fire it late
    },
    stand(full: number, atOnce = false): void {
      rest = full;
      if (!atOnce || phase !== "IDLE_FULL" || level === rest) return;
      level = rest;
      glow();
      applyPose();
    },
    update(deltaTime: number): void {
      if (phase === "IDLE_FULL" && level !== rest) {
        const step = Math.max(0, deltaTime) / FILLS_IN_S;
        level = Math.min(level + step, Math.max(level - step, rest));
        glow();
        applyPose();
        return;
      }
      if (phase === "IDLE_FULL" || phase === "IDLE_OPEN") {
        hideIfDrained();
        return;
      }
      t += Math.max(0, deltaTime);
      // onOpen fires only after this frame's pose is on the meshes, so the
      // clone never starts out through a door still a frame short of open.
      let fireOnOpen: (() => void) | null = null;
      switch (phase) {
        case "BEAT":
          if (t >= VAT_BEAT_TIME) {
            phase = "DRAIN";
            t = 0;
          }
          break;
        case "DRAIN":
          level = 1 - smooth(Math.min(1, t / VAT_DRAIN_TIME));
          if (t >= VAT_DRAIN_TIME) {
            level = 0;
            phase = "EMPTY";
            t = 0;
          }
          break;
        case "EMPTY":
          // Hold the drained tank shut a beat — the reveal reads "empty".
          if (t >= VAT_EMPTY_TIME) {
            phase = "OPEN";
            t = 0;
          }
          break;
        case "OPEN":
          doorAngle = VAT_DOOR_OPEN * smooth(Math.min(1, t / VAT_DOOR_TIME));
          if (t >= VAT_DOOR_TIME) {
            doorAngle = VAT_DOOR_OPEN;
            phase = "IDLE_OPEN";
            fireOnOpen = onOpenCb;
            onOpenCb = null; // exactly once
          }
          break;
        case "CLOSE":
          doorAngle = closeFrom * (1 - smooth(Math.min(1, t / VAT_DOOR_TIME)));
          if (t >= VAT_DOOR_TIME || closeFrom === 0) {
            doorAngle = 0;
            phase = "REFILL";
            t = 0;
            refillFrom = level;
          }
          break;
        case "REFILL":
          level =
            refillFrom +
            (rest - refillFrom) * smooth(Math.min(1, t / VAT_REFILL_TIME));
          if (t >= VAT_REFILL_TIME) {
            level = rest;
            phase = "IDLE_FULL";
          }
          break;
      }
      // Bath glow follows the liquid (idle phases return early above, so the
      // morph fade-in owns the light until a spawn cycle actually runs).
      glow();
      applyPose();
      fireOnOpen?.();
    },
  };
  // Stow on a tiny carrier mesh inside the plinth — collected by
  // registerFurnitureHandles (furnitureHandles.ts, the one list both World
  // and devMenu's registerSpawnedGroup file through) exactly like
  // userData.trunkLid.
  const carrier = place(
    new THREE.BoxGeometry(0.01, 0.01, 0.01),
    m(0x2a3444, 0.5, 0.5),
    0,
    0.05,
    0,
  );
  carrier.userData.cloneVat = handle;
  if (look.tank) carrier.userData.vatTank = look.tank;
  return { level: () => level, rests: () => phase === "IDLE_FULL" && !handle.taken };
}
