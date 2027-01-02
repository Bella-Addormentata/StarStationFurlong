/**
 * 📊 Door and Docking Ports System - Phase 2 Verification Feature
 *
 * Implements interactive docking ports (4 doors: North, South, East, West)
 * placed at the center of each room boundary wall. Includes:
 *   - Interactive control panels for room owners to manage pin codes, lock states, and target room connections.
 *   - Blinking notification light on the remote side's control panel.
 *   - Peer acceptance or rejection pairing flows (over WT / Yjs).
 *   - Lightly rendered "gray box" projections of connected adjacent chambers.
 */

import * as THREE from "three";
import { findDoor } from "./doors";
import { seedWithoutCards } from "./network/roomCap";
import type { DoorId } from "./doors";
import {
  physicalDoorPose, portForDoor, poseFromWall,
  DOOR_OPENING_WIDTH, DOOR_OPENING_HEIGHT, DOOR_POST_WIDTH,
  DOOR_LEAF_SHUT_OFFSET, DOOR_LEAF_OPEN_OFFSET,
  MIN_DOOR_GAP,
} from "./doorLayout";
// 🚪🧲 Which door of a KNOWN module a chain connects to — pure, tested.
import {
  candidateFarDoors, pickFacingDoor, moduleHalves,
  FACE_MATCH_TOLERANCE, WALL_YAW,
} from "./doorMatch";
import { digSite } from "./digSites";
import type { PhysicalDoorPose } from "./doorLayout";
import type { DoorLayoutRecord, DoorWall } from "./doorLayoutDoc";
import {
  DOOR_LABEL_MAX,
  sanitizeDoorLabel,
  readAllDoorLayout,
  writeDoorLabel,
  seedDoorLayoutDefaults,
  doorDisplayName,
  doorOrdinals,
  LEGACY_ID_WALL,
  writeDoorLayout,
  defaultDoorLayoutRecords,
  doorSetIsAuthoritative,
} from "./doorLayoutDoc";
import { canEditRoom, holdsRoomDeed, validateDoorPlacement } from "./editMode";
import { ROOM_TEMPLATES } from "./roomTemplates";
import { getCameraYaw } from "./cameraRig";
import {
  projectionPoseForDoor,
  solveChain,
  foldChainEnd,
  ROOM_HALF,
  dockChain,
  isDockChain,
  DOCK_ENVELOPE_R,
  type ConnectorSegment,
} from "./adapter";
// ⚓ #163: the two-part docking adapter's shared rules (pure, tested).
import {
  classifyDockPort,
  isPortDoor,
  nextDockStep,
  gangwayPartRefusal,
  berthMemoryFrom,
  redockRecord,
  holdsOurRedock,
  farWriteMayStand,
  farGateAdmitted,
  initiateChainRefusal,
  stampAfter,
  FAR_DOCK_REFUSAL,
  gateAdmits,
  type DockAnswer,
  type DockOpOptions,
  type DockPortState,
} from "./dockRules";
// 🛰️ Hull space: built chains register their swept boxes so exterior mounts
// can't be placed through a vestibule — and the assembly UI warns the other
// way when a chain would run through mounted equipment.
import { setChainBoxProvider, setOutsideCheck, exteriorItemBoxes } from "./hull";
import { buildOctagonShell, type OctagonShell } from "./octagonHull";
import { buildPlatedHull, ownModule } from "./platedHull";
import { FURNITURE, type Box } from "./furniture";
import {
  armedPreset,
  presetSegments,
  partsCount,
  consumePart,
  refundPart,
  consumeForSegments,
  refundForSegments,
} from "./stationParts";
import {
  readDoorPolicy,
  writeDoorPolicy,
  passageLabel,
  readDoorRequests,
  readDoorGrants,
  writeDoorRequest,
  removeDoorRequest,
  writeDoorGrant,
  removeDoorGrant,
  hasDoorGrant,
  hasDoorRequest,
  readGatesInUse,
  mayNumberNewPort,
  MAX_GATE,
  type GateAccess,
  type ConstructionMode,
  type DockPortAt,
  type DoorPolicyRecord,
  writeAutoRefuel,
  writeShorePower,
} from "./doorPolicy";
import { shoreText } from "./powerPanel";
import { showLive, type LivePanel } from "./machinePanel";
import { bareDoor } from "./hoseLine";
import { noteHoses } from "./hosesDoc";
import type { Beyond } from "./hoseUI";
import { unpiped } from "./pipes";
import { isAllByHand } from "./buildUnits";
import { gridHere } from "./powerState";
import { ASK_ACT_ANSWER, ASK_ACT_WORDS, answerDockAsk, askRows, readDockAsks, type AskAct } from "./dockAsks";
import type { GateAsked, GateToAsk } from "./gateAsk";
import { getIdentityPub } from "./keypair";
import { getPlayerName } from "./identity";
import {
  buildDoorPairing,
  writeDoorTombstone,
  writeDoorPairing,
  readDoor,
  transactDoorWrites,
} from "./doorsDoc";
// 🚀 #30 SH3: the INITIATE handler refuses to start a new berthing while the
// ship is not-docked (undocking / in-flight / redocking). A berth mid-hop
// would leave the station side pointing at a moving target — the plan's
// "the module IS the room; passengers travel with it" invariant relies on
// the ship being at rest before a station lane latches on.
import { UNDOCK_RENEW_MS, endUndockHold, holdUndock, pairingAllowedByFlight, renewUndockHold } from "./shipDoc";
import { dockLockedByMove, roomMovesKnown } from "./stationMove";
// 🚏 A4: every flight gate here reads the flight the ship is really on — a
// running ferry route's timetable (never written) while it rules, else the
// stored record — or a far write lands while the ferry is between stops.
import { readResolvedFlight, readShipRoute, routeRulesFlightNow } from "./shipRoute";
import { isRouteRunning } from "./pilotRoute";
import { hullTanksRefusal, routePortTaken, ROUTE_PORT_REFUSAL } from "./routeParts";
import { berthHeldByMove, berthStillThere, correctReleasePlace, detachLegacyBerthAt, releasePlaceOf } from "./shipArrival";
import {
  DEFAULT_DIMS,
  ROOM_TILE_MIN,
  doorLateralLimitForWall,
  clearDoorSlide,
  roomHalfExtents,
  roomCupolas,
  type RoomDims,
} from "./floorPlanDoc";
import { computeOctagonProfile, narrowAxisFor } from "./hullSection";
import type { CupolaWall } from "./cupola";
import {
  readAtlas, atlasComponent, atlasLayout, dimsBehind, farDoorBack, farEndOf, moduleOnDoor, moduleOverlapAt, modulesOverlap, roomIdFromSeed, compareAtlasRecency, freeGateNumberHere, stationGates,
  steppedGateNumberHere, type PlacedModule,
} from "./stationAtlas";
// 🏗️ A new module is built at a door step by step, by the room's robots, and
// 🔧 taken apart there again; ↔️ this one they make longer or shorter, and
// 🛢️ ☀️ put fuel tanks and solar panels on its outside.
import { CANCEL_WORDS, atBench, atDoor, atEnd, busyWith, holdText, isDoorBuild, isLengthBuild, isMakeBuild, isVatBuild, jobIdOf, onHull, type DoorBuild, type ModuleBuildRecord } from "./moduleBuild";
import type { DisassemblyCandidate } from "./disassembly";
import { endTakingApart, modulesToTakeApart, startTakingApart, stillJoined, takenApartFrom } from "./disassemblyDoc";
import { atItsLongest, changedModule, endLengthJob, endName, stillThatSize } from "./moduleLengthDoc";
import { LENGTH_SECTION_HTML, LengthSection, type LengthPick } from "./moduleLengthSection";
import { readHullTanks } from "./exteriorDoc";
import { isPanel, viewedFrom, type HullFitting } from "./hullFitting";
import type { HullPicks } from "./hullFittingSection";
import { hullGhosts } from "./hullGhosts";
import { endHullJob, fittingInWay, fittingsToBe, wallTaken } from "./hullJob";
import { endVatJob } from "./vatJob";
import { callOffMake, endMake, mayCallOff } from "./benchHere";
import type { FindSpot } from "./cratesHere";
import { panelReach } from "./hullPanel";
import { PANEL_SECTION_HTML, PanelSection } from "./hullPanelSection";
import { tanksReach } from "./hullTank";
import { TANK_SECTION_HTML, TankSection } from "./hullTankSection";
import { acrossOf, buildSteps, lengthOf, metresLonger, newModuleDims } from "./moduleSize";
import { onSizePress, paintSize, sizeControl } from "./sizeControl";
import { poseFootprint, roomViewHeight } from "./isoSurroundings";
import { keepMint, keptMint } from "./mintedModules";
import {
  buildDoc,
  buildSettled,
  buildsOff,
  builtModules,
  cancelModuleBuild,
  doorHeldBy,
  doorsBuilding,
  doorsHeld,
  finishModuleBuild,
  lengthBuild,
  makeBuilds,
  readRoomBuilds,
  startModuleBuild,
  hullBuilds,
  inHand,
} from "./moduleBuildDoc";
import { apartNeedsHtml, buildBoxHtml, buildNeedsHtml, hullText, lengthText } from "./moduleBuildPanel";

/** Advance a scalar toward a target by at most maxStep, landing exactly. */
function moveToward(current: number, target: number, maxStep: number): number {
  const d = target - current;
  if (Math.abs(d) <= maxStep) return target;
  return current + Math.sign(d) * maxStep;
}

/** True for the 4 structural cardinal door ids (the docking berths). Free/genId
 *  doors are NOT cardinal — the cardinal-only pose helpers (physicalDoorPose /
 *  projectionPoseForDoor) must never be called with a free id. */
function isCardinalDoorId(id: string): id is DoorId {
  return id === "north" || id === "south" || id === "east" || id === "west";
}

/** 🏗️ Why nothing else connects at this door while the robots' work holds it;
 *  null when none does. */
function doorBusy(doorId: string): string | null {
  const job = doorHeldBy(doorId);
  return job ? `${holdText(job.kind)} It is free again once that is done or called off.` : null;
}

/** 🏗️ What says where a module built at a door stands. */
type BuildSite = Pick<DoorBuild, "roomId" | "doorId" | "dims"> & { pairing: Pick<DoorBuild["pairing"], "segments" | "farWall" | "farLateral"> };

/** 🧭 What is picked for a new module at a door: which of its walls gets the
 *  door, where along it, and the module's size. */
interface ModulePick {
  wall: DoorWall;
  lateral: number;
  dims: RoomDims;
}

export interface DockingState {
  doorId: string;
  locked: boolean;
  pinCode: string;
  connectedRoomAddress: string; // Target room URL seed
  pairingPending: boolean;
  pairedSuccessfully: boolean;
  /** #62 P2 (optional — absent on legacy pairings): the connection's assembled
   *  connector chain + far-side geometry, mirrored from the doors doc. P3
   *  renders the chain + poses the projection from these; P2 only stores/diffs. */
  segments?: ConnectorSegment[];
  /** May name a free `d:` door in the far room. */
  farDoor?: string;
  /** The far door's WALL — mirrored from the record; orients the projection. */
  farWall?: DoorWall;
  /** The far door's along-wall centre — shifts the far module sideways. */
  farLateral?: number;
  farYawDeg?: 0 | 45;
  /** #67 D2: this pairing is a TRANSIENT guest berth (docking adapter). */
  transient?: boolean;
  /** ⚓ #163: when this DOCK was made (mirrored from the record) — carried
   *  into every re-publish so a chain-geometry refresh never makes an old
   *  dock look newer than a later undock. */
  dockedAt?: number;
  /** ⚓ LOCAL only: the staged MATING half was paid for with an adapter part
   *  (+DOCK's second press), so clearing or a rejected pairing refunds it —
   *  until a pairing lands or START BUILDING spends it on the module it
   *  mints. The port itself is a door fitting, paid and refunded on its own —
   *  never through the working chain, which would count it twice. */
  dockMatePaid?: boolean;
  /** 🚪 The pending request on this door came IN from a peer (as opposed to
   *  our own INITIATE). An inbound request carries only an address — not
   *  which of the far module's doors it is from — so it can never prove it is
   *  the connection this door already has, and must not be allowed to touch a
   *  live pairing (review, round 6). */
  inboundRequest?: boolean;
}

/**
 * ⚓ #163: what DOCK / UNDOCK ask of the FAR room — its end of the same
 * connection. main.ts answers it (farDoorWrite.ts: a short background session
 * to that room's doc); docking.ts never imports main.ts.
 */
export type FarDockRequest =
  | {
      kind: "undock";
      /** The room THIS end is in — the room the operation started in, which
       *  an awaited far write may have outlived (absent: the active room). */
      nearRoomId?: string;
      farAddress: string;
      /** The far door, when this side's record names it. */
      farDoor?: string;
      nearDoorId: string;
      nearWall?: DoorWall;
      nearLateral?: number;
      undockedAt: number;
      /** Take back exactly ONE far dock — the one this client wrote with this
       *  stamp — and nothing else (redockPort's compensation when its own
       *  side changed under it). */
      onlyDockedAt?: number;
      /** 🚚 Where THIS end's station was as it let go, when known: kept on
       *  the far end's tombstone (DockBerthMemory.at). */
      at?: string;
    }
  | {
      kind: "dock";
      nearRoomId?: string;
      /** The undock this DOCK re-makes the dock after (the berth memory's
       *  stamp): a far record still holding that released dock is a leftover
       *  to write over, never a newer claim (dockRules.farDockPatch). */
      replacesUndockedAt?: number;
      farAddress: string;
      /** The berth's door. Absent: the far room names one of its gates
       *  (farDoorWrite.gateForDock), and the answer says which. */
      farDoor?: string;
      /** Where the berth's door should be, when this end aimed at a wall and
       *  the id is only a guess (a first dock to a module the door panel's
       *  chain touches): the far room finds the door that is there. */
      farPlace?: { wall: DoorWall; lateral: number };
      nearDoorId: string;
      nearWall?: DoorWall;
      nearLateral?: number;
      dockedAt: number;
      /** ⚓🚦 The docking captain's identity key, for a gate that docks by
       *  permission (doorPolicy gateAccess 'pass'). */
      requesterPub?: string;
      /** ⛏️ This module is among the rocks there (digSites.ts), and the other
       *  has to be, too (outpost.ts). */
      site?: string;
    }
  | {
      /** 🚚 May this end let go of a legacy berth into the far room (a
       *  transient pairing on a door that is no dock port, which DETACH
       *  releases on this end only)? Read only: the far room's moves answer
       *  `moving` while its station is between planets, or its tow under
       *  way, at `undockedAt`; nothing is written there. */
      kind: "release";
      nearRoomId?: string;
      farAddress: string;
      nearDoorId: string;
      nearWall?: DoorWall;
      nearLateral?: number;
      undockedAt: number;
    };

export type FarDockResult = {
  /** Which door of the far room this answer is about, when a DOCK left that
   *  to the room. */
  gate?: DockPortAt;
} & (
  | { ok: true; detail: "written" | "nothing-to-undo" }
  | {
      ok: false;
      reason:
        | "unreachable"
        | "no-address"
        | "no-far-door"
        | "occupied"
        | "closed"
        | "gone"
        /** ⚓🚦 The gate does not admit this ship (doorPolicy): closed,
         *  reserved for another ship, or by permission it does not have. */
        | "not-allowed"
        /** ⚓🚦 The far door wears no port and every gate number of its
         *  station is taken, so none is fitted. */
        | "no-gate"
        /** The berth holds a dock of this very port with another stamp — a
         *  claim made at the same moment that the CRDT kept, or one made
         *  from the far side: it stands, this one yields (and may join it). */
        | "superseded"
        /** 🚚 The berth's own room holds a move that has its station between
         *  planets (or its tow under way): nothing was written there. */
        | "moving";
      /** With `moving`: it is the far module itself that flies. */
      underWay?: true;
      /** With `moving`: ⛏️ it isn't among the rocks here (any more). */
      away?: true;
      /** With `superseded`: the stamp of the dock of this port the berth holds. */
      stamp?: number;
      /** With `unreachable`: the far write WAS made, but its acknowledgment
       *  never came — it may still land (redockPort takes it back anyway). */
      unconfirmed?: boolean;
      /** With `unreachable`: a module made just now that nobody has entered
       *  yet. It has no doors to ask, and gets its half as it is entered. */
      unclaimed?: true;
      /** 🚏⚓🚦 With `not-allowed`: the gate's access that refused (the far
       *  doc's own setting). A route's keeper reads 'pass' (granted captains)
       *  as a verdict on this rider's key alone, never on the ship. */
      gateAccess?: "pass" | "reserved" | "closed";
    }
);

/** ⚓ One dock port as the helm's docking computer and the pane list it. */
export interface DockPortView {
  doorId: string;
  /** The door's display name (its sign, else DOOR n). */
  label: string;
  state: DockPortState;
  /** The module on (or last on) the other side, by name when known. */
  partnerName: string | null;
  /** May the local player dock/undock here (construction rights). */
  canOperate: boolean;
  /** A dock/undock is running on this port right now. */
  busy: boolean;
  /** …and it is an UNDOCK: this side let go, and the other is being told. */
  leaving?: true;
  /** The last operation's outcome, player-facing. */
  note?: string;
  tone?: "ok" | "warn" | "bad";
}

export class DoorDockingPortSystem {
  private roomsGroup: THREE.Group;
  private doorState: Map<string, DockingState> =
    new Map();
  private doorObjects: Map<string, THREE.Group> = new Map();
  /** Room ENTRY policy (public doors) — distinct from the per-door pairing
   *  lock the terminal manages. Tints every door's status LED so the room's
   *  openness is legible at each threshold. Re-asserted on door (re)build. */
  private accessMode: "public" | "pass" | "keyed" = "pass";
  private adjacentRooms: Map<string, THREE.Mesh> = new Map();
  /** Doors whose UNDOCK button is in the armed (confirm) state, keyed to the
   *  connected room address the arm was FOR — a permanent module removal is
   *  destructive, so it takes two clicks, and the arm must not survive the
   *  pairing changing under the open pane (remove → new module re-dock would
   *  otherwise render pre-armed). Cleared on execute, on pane re-open, and by
   *  render when the live address no longer matches. */
  private undockArmed = new Map<string, string>();

  // ── ⚓ #163: the two-part docking adapter ───────────────────────────────────
  /** The far-room writer main.ts injects (onFarDockWrite). Absent ⇒ DOCK and
   *  UNDOCK stay one-sided, and say so. */
  private farDockWriter:
    | ((req: FarDockRequest) => Promise<FarDockResult>)
    | null = null;
  /** 🛂 Asks a gate's owner for a ship (onGateAsk). */
  private gateAsker: ((ask: GateToAsk) => Promise<GateAsked>) | null = null;
  /** Per-port dock operation, keyed `${roomId}|${doorId}` (see dockOp): in
   *  flight, and the last outcome to show. */
  private dockOps = new Map<
    string,
    { busy: boolean; leaving?: true; note?: string; tone?: "ok" | "warn" | "bad" }
  >();
  /** One line under the assembly chips — a refused +DOCK or gangway part. */
  private assemblyNotice: { doorId: string; text: string } | null = null;
  /** Told whenever a port's state or an operation's status changes (the
   *  helm's docking computer re-renders from listDockPorts). */
  private dockListeners = new Set<() => void>();
  /** 🛢️ Brings the hose on the open pane up to date (setHose). */
  private showHose: () => void = () => {};

  // ── Update-loop-driven leaf slides ─────────────────────────────────────────
  /** In-flight slide per door; a new open/close overwrites the entry. */
  private slideAnims = new Map<
    string,
    { openTarget: number; onComplete?: () => void }
  >();
  /** Leaf slide speed (metres/second). */
  private readonly SLIDE_SPEED = 2.2;
  /** 🚪 #159: told whenever the hull's door apertures may have changed
   *  (onDoorApertureChange). */
  private doorApertureListener: (() => void) | null = null;

  // ── Camera-facing door fade (#51) ──────────────────────────────────────────
  /**
   * Per-door deduped material lists for the screen-lower transparency fade.
   * Every door material is created inside buildPorts' per-door loop, so no
   * material is ever shared across doors — a per-door opacity write can't
   * bleed into a neighbour. The fade only touches `.opacity`/`.transparent`;
   * syncLEDStatus tints only `.color` — the two never fight.
   */
  private doorFadeMats: Map<DoorId, THREE.Material[]> = new Map();
  /** Current eased fade opacity per door (1 = solid). */
  private doorFadeOpacity: Map<DoorId, number> = new Map();
  /** Resting opacity of a camera-facing door in the isometric view: very
   *  faint, so a near-wall door never hides the room behind it. */
  public static readonly FACING_FADE_OPACITY = 0.1;
  // Handlers
  private onConnectionRequestCallback:
    | ((doorId: string, address: string) => void)
    | null = null;
  private onPairingStatusChangedCallback:
    | ((doorId: string, status: string) => void)
    | null = null;
  /** #62 P4: main.ts answers "may this address pair without a far-side human?"
   *  — true for modules THIS client minted (the ledger) when AUTO-ACCEPT MY
   *  MODULES is on. Removes 12 hop-accept-hop round trips from the octagon. */
  private autoAcceptCheckCallback: ((address: string) => boolean) | null = null;
  /** Owner gate (vestibule-findings fix): main.ts answers "is the LOCAL player
   *  this room's owner?" — connection changes (request/accept/assembly) are
   *  owner-only, same posture as edit mode. UI-level gating for the dev phase;
   *  read-side enforcement needs signed door records (a later slice). Default
   *  true when unwired so standalone/dev use keeps working. */
  private ownerCheckCallback: (() => boolean) | null = null;

  public isRoomOwner(): boolean {
    return this.ownerCheckCallback ? this.ownerCheckCallback() : true;
  }

  /** #67 D1: may the LOCAL player build (dock/assemble) at this door? Owner
   *  always; otherwise per the door's construction policy — 'public' opens it
   *  to everyone, 'request' honors a standing grant keyed to the player's
   *  identity pub, 'owner' refuses. */
  private canConstruct(doorId: string): boolean {
    if (this.isRoomOwner()) return true;
    const mode = readDoorPolicy(doorId).construction;
    if (mode === "public") return true;
    if (mode === "request") return hasDoorGrant(doorId, getIdentityPub());
    return false;
  }

  /** 🚏 A5 "Rights": main.ts answers whether a route's keeper may dock or
   *  undock this door toward the far room right now (routeKeeper.ts
   *  routeKeeperMayOperate: the route's own port, toward the current stop's
   *  berth, at the timetable's moments). Unwired: no carve-out. */
  private routeDockRight:
    | ((doorId: string, op: "dock" | "undock", farRoomId: string) => boolean)
    | null = null;

  /** 🚏 DOCK / UNDOCK rights: the door's construction rights, or — for a
   *  keeper-mode call only — the rider carve-out a running route grants. The
   *  carve-out never opens the door panel, the gate settings or any other
   *  port: only the route's own port, only through its keeper. */
  private mayDockHere(
    doorId: string,
    op: "dock" | "undock",
    farRoomId: string,
    opts: DockOpOptions,
  ): boolean {
    if (this.canConstruct(doorId)) return true;
    // 🖥 The helm's own docking, by a player the helm lets fly.
    if (opts.pilot === true && this.helmPilotRight()) return true;
    return this.keeperRight(doorId, op, farRoomId, opts) === true;
  }

  /** 🚏 Does the route's keeper want to `op` this door toward the far room
   *  right now (the carve-out's own question)? Null for a call that is not
   *  the keeper's, or with nothing wired. */
  private keeperRight(
    doorId: string,
    op: "dock" | "undock",
    farRoomId: string,
    opts: DockOpOptions,
  ): boolean | null {
    if (opts.keeper !== true || !this.routeDockRight) return null;
    try {
      return this.routeDockRight(doorId, op, farRoomId) === true;
    } catch (err) {
      console.warn("[dock] route dock right threw:", err);
      return false;
    }
  }

  /** #67 D1: may the LOCAL player operate (lock/unlock) this door? Follows the
   *  PASSAGE policy — 'public' (default) keeps today's anyone-can behavior. */
  private canOperateDoor(doorId: string): boolean {
    return this.isRoomOwner() || readDoorPolicy(doorId).passage === "public";
  }

  /** Vestibule-findings fix (ghost residue): doors whose chain came from the
   *  armed-preset PREFILL and was never touched by the user. Closing the pane
   *  with the prefill untouched refunds it — merely INSPECTING a keypad must
   *  not leave a ghost tube (or consume parts) as a side effect. Any deliberate
   *  edit or INITIATE clears the flag and the chain becomes intentional. */
  private untouchedPrefills = new Set<string>();
  /**
   * "Buy a module" v0 (T1 of issue #30): mints a fresh room seed against the
   * LOCAL node. Wired by main.ts (callback pattern — docking.ts must not
   * import main.ts). Resolves to the seed link, or null when the node is
   * unreachable.
   */
  private provisionModuleCallback:
    | ((
        templateId: string,
        parentDoorId?: string,
        placement?: {
          wall: DoorWall;
          lateral: number;
          dims?: RoomDims;
          doorId?: string;
          /** ⚓ #163: a dock is staged — the module is born with its door
           *  wearing the other half (fitted at its first claim). */
          port?: boolean;
          /** 🏗️ The connection a build starts with (mintedModules.ts). */
          parts?: ConnectorSegment[];
        },
      ) => Promise<string | null>)
    | null = null;

  /** 🧭 Per-door NEW-MODULE choice (the pane's ⟳/◀▶ editor and its size
   *  row). Drives the in-world ghost, the mint, and the pairing's far
   *  geometry. */
  private provisionChoice = new Map<string, ModulePick>();
  /** The live placement ghost — a wireframe module + green door slab at the
   *  chain's end, or ↔️ the part this module would get or lose. One at a
   *  time; rebuilt on every choice/chain edit. */
  private provisionGhost: THREE.Group | null = null;
  /** Paints the placement row + ghost — set by setupPanelListeners' closure,
   *  called from handlePanelRaycast when the pane opens. */
  private paintPlacement: ((doorId: string) => void) | null = null;
  /** 🔭 Camera framing saved while the placement ghost holds the room view
   *  WIDE — placing a module is a neighbourhood decision, so the view pulls
   *  back to show the surrounding modules while the ghost lives (owner ask).
   *  Same save/scale/restore idiom as hull-edit (editMode.enter('hull')),
   *  with its own wider factor (see pullBackTo). The CAMERA
   *  REFERENCE is captured alongside the zoom: a first-person dive swaps the
   *  live camera slot, and a restore that re-read the slot would strand the
   *  ortho camera wide (and a later apply would compound the factor). */
  /** How far it pulls back, times the room view's own zoom (pullBackTo). */
  private placementZoom = 1;
  private savedFraming: {
    camera: THREE.OrthographicCamera;
    zoom: number;
  } | null = null;
  /** 🛑📐 The room's OWN translucent shell, shown while the ghost lives so
   *  the hypothesis can be read against the station's true orientation. */
  private provisionRoomShell: OctagonShell | null = null;

  /** 🔭 Exterior-view hook: un-wide the camera BEFORE the space view
   *  snapshots its own zoom baseline (see setPlacementFramingRelease in
   *  exteriorView.ts). The hypothesis itself stays alive. */
  public releasePlacementFraming(): void {
    this.restorePlacementFraming();
  }

  /** 🛑📐 Per-frame sync from world.update: the room-shell aid is an
   *  ISO-ROOM-VIEW visual only (at zoom ≥ 3 the exterior view draws the
   *  room's REAL shell at the same origin — z-fight + plugged window holes;
   *  in first person it sits coplanar with the interior barrel), and the
   *  wide framing RE-ARMS when the room view returns with a live hypothesis
   *  (it was released before the exterior view snapshotted its baseline). */
  public syncPlacementView(zoomLevel: number): void {
    if (this.provisionRoomShell)
      this.provisionRoomShell.group.visible = zoomLevel === 2;
    if (zoomLevel === 2 && this.provisionGhost && !this.savedFraming)
      this.applyPlacementFraming();
  }

  /** 🔭 Pull the room view back until it is `high` metres from top to bottom. */
  private pullBackTo(high: number): void {
    this.placementZoom = Math.min(1, roomViewHeight(roomHalfExtents()) / high);
    this.applyPlacementFraming();
  }

  /** 🔭 How high the view is for a module standing at `at`: 31 m for the
   *  standard one, whose far corner stands 22 m out, and more for a larger
   *  one. */
  private viewOf(at: PlacedModule): number {
    const reach = Math.max(...poseFootprint(at, moduleHalves(at.dims)).map((p) => Math.hypot(p.x, p.z)));
    return 31 * Math.max(1, reach / 22);
  }

  /** 🔭 …and for the outside of this one: with tanks as thick as it takes them
   *  on any side, and with the solar wings that are there or `picked`. */
  private viewOfOutside(picked: readonly HullFitting[] = this.outsidePicked()?.up ?? []): number {
    const profile = computeOctagonProfile(roomHalfExtents());
    const round = 2 * Math.hypot(Math.max(profile.ridgeY, profile.narrowHalf) + tanksReach(profile), profile.longHalf);
    // The view looks down at an angle: a wing on the roof goes up most of its
    // length on the screen, one on a wall goes across it and up less.
    const across = Math.max(0.41, 0.71 / (window.innerWidth / window.innerHeight));
    const wings = [...fittingsToBe(), ...picked].map((f) => {
      if (!isPanel(f) || f.kind !== "wing") return 0;
      const upright = f.side === "ridge" || f.side === "floor";
      return 2 * ((upright ? 0.82 : across) * (profile.narrowHalf + panelReach(f)) + 2);
    });
    return Math.max(round, ...wings);
  }

  private applyPlacementFraming(): void {
    if (this.savedFraming) {
      const { camera, zoom } = this.savedFraming;
      if (camera.zoom === zoom * this.placementZoom) return; // already wide
      camera.zoom = zoom * this.placementZoom;
      camera.updateProjectionMatrix();
      return;
    }
    // Only from the plain isometric room view (same guard shape as edit mode):
    // FP and the dev views own their own cameras/framing.
    const zoomView = (
      window as unknown as { multiScaleZoom?: { getLevel?: () => number } }
    ).multiScaleZoom;
    if ((zoomView?.getLevel?.() ?? 2) !== 2) return;
    const camera = window.gameRenderer?.camera;
    if (!(camera instanceof THREE.OrthographicCamera)) return;
    this.savedFraming = { camera, zoom: camera.zoom };
    camera.zoom *= this.placementZoom;
    camera.updateProjectionMatrix();
  }

  private restorePlacementFraming(): void {
    const saved = this.savedFraming;
    if (!saved) return;
    this.savedFraming = null;
    // The CAPTURED camera, never the live slot — restoring while a different
    // camera is live (level-1 dive mid-placement) is exactly the case that
    // must still un-wide the room view for the return to level 2.
    saved.camera.zoom = saved.zoom;
    saved.camera.updateProjectionMatrix();
  }

  private choiceFor(doorId: string): ModulePick {
    let c = this.provisionChoice.get(doorId);
    if (!c) {
      c = { wall: this.defaultBirthWall(doorId), lateral: 0, dims: DEFAULT_DIMS };
      this.provisionChoice.set(doorId, c);
    }
    return c;
  }

  /** 🧭 Default birth wall MIRRORS the near wall's KIND: docking off the
   *  room's octagon END gets the module's own end (barrels collinear — train
   *  coupling), docking off a flat barrel side gets the module's side. The
   *  old hardcoded 'x-' coupled end-to-side whenever the near door sat on an
   *  octagon face, which read as the new module arriving turned 90° from the
   *  station (owner report, 2026-08-12). ⟳ still cycles all four walls. */
  private defaultBirthWall(doorId: string): DoorWall {
    const near = this.poseForDoor(doorId).wall;
    const { halfX, halfZ } = roomHalfExtents();
    // The near room's octagon ENDS lie on its extrude axis: narrowAxis 'x'
    // ⇒ barrel runs along z ⇒ the ends are the y± walls (and vice versa).
    const nearIsEnd =
      narrowAxisFor(halfX, halfZ) === "x"
        ? near === "y-" || near === "y+"
        : near === "x-" || near === "x+";
    // A new module lies along z whatever its size (moduleSize.newModuleDims):
    // ITS ends are y±, its flat barrel sides x±.
    return nearIsEnd ? "y-" : "x-";
  }

  /**
   * 🧭 Build (or re-pose) the NEW-MODULE placement ghost for `doorId`: the
   * module-to-be as a wireframe box at the vestibule's end, its birth door as
   * a green slab on the chosen wall at the chosen lateral. Uses the SAME pose
   * math the real projection uses, so what you see is what the station gets.
   * Removed when the pane closes or the door pairs (the real module replaces
   * the hypothesis). 🛢️ ☀️ This module's outside goes before it while the
   * tanks or panels there are looked at, and ↔️ so does another length picked
   * for it.
   */
  private updateProvisionGhost(doorId: string): void {
    this.removeProvisionGhost();
    const outside = this.outsidePicked();
    if (outside) {
      this.showHypothesis(hullGhosts(computeOctagonProfile(roomHalfExtents()), outside), this.viewOfOutside(), this.seeThroughHull());
      return;
    }
    const own = this.ownLength.picked();
    if (own) {
      this.showHypothesis(this.lengthGhost(own), this.viewOf(atItsLongest(own)));
      return;
    }
    const state = this.doorState.get(doorId);
    if (!state || !this.mayPlaceAt(doorId)) return;
    const choice = this.choiceFor(doorId);
    const at = moduleOnDoor(doorId, {
      segments: this.doorHasPort(doorId) ? dockChain() : state.segments,
      farWall: choice.wall,
      farLateral: choice.lateral,
    }, choice.dims);
    const g = new THREE.Group();
    g.name = "provision-ghost";
    // Which door this hypothesis belongs to — the remote-accept path uses it
    // to clear a ghost whose door just paired (no pane repaint runs there).
    g.userData.doorId = doorId;
    // The module's half-size, less what keeps its door's slab off the tube.
    const { halfX: X, halfZ: Z } = moduleHalves(choice.dims);
    const half = { halfX: X - 0.1, halfZ: Z - 0.1 };
    // 🧭 The body must be an octagon shell, not a box: the projection rotates
    // the module so the chosen wall always faces the tube, which means on a
    // symmetric box every ⟳ step rendered IDENTICALLY (slab facing the tube,
    // square silhouette) and the rotate button read as dead. The shell's
    // barrel runs along a definite axis, so turning the hypothesis is visible.
    const shell = buildOctagonShell(half, { opacity: 0.35, edge: 0xd4a84b });
    g.add(shell.group);
    // The birth door: a green slab on the chosen wall, module-local.
    const ns = choice.wall === "y-" || choice.wall === "y+";
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(ns ? 2.0 : 0.24, 2.5, ns ? 0.24 : 2.0),
      new THREE.MeshBasicMaterial({
        color: 0x00e676,
        transparent: true,
        opacity: 0.5,
      }),
    );
    slab.position.set(
      choice.wall === "x+" ? half.halfX : choice.wall === "x-" ? -half.halfX : choice.lateral,
      1.25,
      choice.wall === "y+" ? half.halfZ : choice.wall === "y-" ? -half.halfZ : choice.lateral,
    );
    g.add(slab);
    g.position.set(at.x, 0, at.z);
    g.rotation.y = at.rotY;
    this.showHypothesis(g, this.viewOf(at));
  }

  /** 🧭 May the local player pick a place for a new module here? While the
   *  berth could still take one: not once it is joined (the real module
   *  replaced the hypothesis), nor while the robots hold the door. */
  private mayPlaceAt(doorId: string): boolean {
    return this.canConstruct(doorId) && !this.doorState.get(doorId)?.pairedSuccessfully && !doorHeldBy(doorId);
  }

  /** ↔️ The rings this module would get at the end picked, in amber, or lose
   *  there, in red. */
  private lengthGhost({ dims, end, to }: LengthPick): THREE.Group {
    const metres = metresLonger(dims, to);
    const { halfX, halfZ } = moduleHalves(dims);
    const along = end[0] === "x" ? "x" : "z";
    const part = Math.abs(metres) / 2;
    const { group } = buildOctagonShell(
      along === "x" ? { halfX: part, halfZ, across: "z" } : { halfX, halfZ: part, across: "x" },
      metres > 0 ? { opacity: 0.35, edge: 0xd4a84b } : { opacity: 0.35, edge: 0xff5252, hull: 0xa03030, roof: 0xa03030, basement: 0x802626 },
    );
    group.name = "length-ghost";
    group.position[along] = (end[1] === "+" ? 1 : -1) * ((along === "x" ? halfX : halfZ) + metres / 2);
    // It can stand in the room: clicks pass through.
    group.traverse((o) => {
      o.raycast = () => {};
    });
    return group;
  }

  /** 🛢️ The panel is in the middle of the screen, and so is this module: it
   *  moves to the side while the module's outside is looked at, where there
   *  is a side to move to. */
  private stepAside(aside: boolean): void {
    const pane = document.getElementById("docking-control-pane");
    if (pane) pane.style.left = aside && window.innerWidth >= 900 ? "214px" : "50%";
  }

  /** 🛢️ ☀️ What is picked for this module's outside, or null while neither the
   *  tanks nor the panels there are looked at. */
  private outsidePicked(): HullPicks | null {
    return this.ownTanks.picked() ?? this.ownPanels.picked();
  }

  /** 🛢️ ☀️ Is the player looking at the tanks or the panels outside this
   *  module, on a door's panel? Then the room view shows them (world.ts). */
  public outsideWatched(): boolean {
    return this.outsidePicked() !== null && this.openPaneDoor() !== null;
  }

  /** Put a hypothesis up: `g`, and the view pulled back until it is `high`
   *  metres from top to bottom. `own` is what the room's own hull is drawn as
   *  meanwhile. */
  private showHypothesis(g: THREE.Group, high: number, own = this.faintShell()): void {
    this.roomsGroup.add(g);
    this.provisionGhost = g;
    own.group.traverse((o) => {
      o.raycast = () => {};
    });
    this.roomsGroup.add(own.group);
    this.provisionRoomShell = own;
    // 🔭 Pull the room view back while the hypothesis lives. Rebuilds pass
    // through removeProvisionGhost first (restore → re-apply, same values),
    // both synchronous — no frame renders between, so nothing flickers.
    this.pullBackTo(high);
  }

  /** 🛑📐 The room's OWN hull, translucent at the room origin: the iso room
   *  view renders the interior as an open box (the real barrel is hidden),
   *  so without this the station's true orientation is invisible exactly
   *  when the ghost must be read against it (owner report: "the old room
   *  is misaligned with its actual orientation"). Raycast-inert, like any
   *  hypothesis, so door and floor clicks pass straight through it. */
  private faintShell(): OctagonShell {
    return buildOctagonShell(
      roomHalfExtents(),
      { opacity: 0.2, edge: 0xd4a84b },
      {},
      roomCupolas().map((cupola) => cupola.wall), // resolved cupolas (none in legacy view)
    );
  }

  /** 🛢️ The hull itself, for what is on it, and see-through for what is behind
   *  it. The tanks and panels are World's to draw. */
  private seeThroughHull(): OctagonShell {
    const { outside = [], inHand: atWork = [], ...module } = ownModule();
    const hull = buildPlatedHull({ ...module, inHand: [...outside, ...atWork] });
    for (const mesh of hull.group.children as THREE.Mesh[]) {
      const material = mesh.material as THREE.Material;
      material.opacity *= 0.55;
      material.transparent = true;
    }
    return hull;
  }

  /** 🔭 Rebuild a live placement hypothesis after the room's own shape
   *  changed (a cupola set or cleared, the module longer or shorter), or what
   *  is on it, so its translucent room shell shows the current hull. No-op
   *  when none is up. */
  refreshProvisionGhost(): void {
    const doorId = this.openPaneDoor();
    if (this.provisionGhost && doorId) this.updateProvisionGhost(doorId);
  }

  private removeProvisionGhost(): void {
    this.restorePlacementFraming();
    const shell = this.provisionRoomShell;
    if (shell) {
      this.provisionRoomShell = null;
      this.roomsGroup.remove(shell.group);
      shell.dispose();
    }
    const g = this.provisionGhost;
    if (!g) return;
    this.provisionGhost = null;
    this.roomsGroup.remove(g);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = (m as { material?: THREE.Material }).material;
      if (mat) mat.dispose();
    });
  }

  constructor(roomsGroup: THREE.Group) {
    this.roomsGroup = roomsGroup;
    this.initializeDoorStates();
    // 🛰️ hull.ts occupancy: exterior-mount validation consults our built
    // chains (latest instance wins — exactly one system is live per room).
    setChainBoxProvider((but) => this.builtChainBoxes(but));
    setOutsideCheck(wallTaken);
  }

  /**
   * 🛰️ XZ boxes swept by every door's CURRENT chain, folded joint by joint
   * (chain-local frame → world via the door's face + yaw — the same
   * transform family as projectionPoseForDoor). Padded to the vestibule's
   * half-width so a mount can't sit flush against a tube wall either.
   */
  private builtChainBoxes(but?: ReadonlySet<string>): Box[] {
    const out: Box[] = [];
    // 🛰️ EVERY door with a chain, not just cardinals: a free door can grow a
    // gangway now, and a tube that reserves no exterior space lets a solar
    // panel be mounted straight through it.
    for (const doorId of this.doorState.keys()) {
      if (!but?.has(doorId)) out.push(...this.chainBoxesFor(doorId));
    }
    return out;
  }

  /** One door's chain, folded joint by joint into padded world-XZ boxes.
   *  ⚓ #163: a door wearing a dock port with nothing staged still owns the
   *  space its sealed half sticks out into — a mount may not go through it. */
  private chainBoxesFor(doorId: string): Box[] {
    const staged = this.doorState.get(doorId)?.segments ?? doorsBuilding().get(doorId)?.pairing.segments ?? [];
    const segs: ConnectorSegment[] =
      staged.length === 0 && readDoorPolicy(doorId).adapter
        ? [{ kind: "dock" }]
        : staged;
    if (segs.length === 0) return [];
    // A gangway part's half-width; a dock half pads by the adapter's own
    // widest radius (hull flange, ~1.94 m), not the gangway's.
    const PAD = 0.85;
    const padFor = (seg: ConnectorSegment) =>
      seg.kind === "dock" ? Math.max(PAD, DOCK_ENVELOPE_R) : PAD;
    // 🚪 #91: anchor on the door's LIVE pose (slide delta included). Without
    // the delta these occupancy/clash boxes sat at the unslid position while
    // buildConnectorChain drew the tube at the slid one — the warnings and the
    // thing on screen disagreed.
    const pose = this.poseForDoor(doorId);
    const face = { x: pose.x, z: pose.z };
    const yaw = pose.outwardYaw;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const toWorld = (lx: number, lz: number) => ({
      x: face.x + lx * c + lz * s,
      z: face.z - lx * s + lz * c,
    });
    const out: Box[] = [];
    let prev = toWorld(0, 0);
    for (let i = 1; i <= segs.length; i++) {
      const p = foldChainEnd(segs.slice(0, i));
      const cur = toWorld(p.x, p.z);
      const pad = padFor(segs[i - 1]);
      out.push({
        x0: Math.min(prev.x, cur.x) - pad,
        z0: Math.min(prev.z, cur.z) - pad,
        x1: Math.max(prev.x, cur.x) + pad,
        z1: Math.max(prev.z, cur.z) + pad,
      });
      prev = cur;
    }
    return out;
  }

  private initializeDoorStates() {
    const directions: ("north" | "south" | "east" | "west")[] = [
      "north",
      "south",
      "east",
      "west",
    ];
    for (const dir of directions) this.ensureDoorState(dir);
  }

  /** The one canonical default `DockingState`. Every site that may need to
   *  create a door's state (cardinal seeding, layout rebuild, a remote pairing
   *  arriving before the group exists) goes through here, so the default shape
   *  cannot drift between them. An existing state is returned untouched. */
  private ensureDoorState(doorId: string): DockingState {
    let state = this.doorState.get(doorId);
    if (!state) {
      state = {
        doorId,
        locked: false,
        pinCode: "",
        connectedRoomAddress: "",
        pairingPending: false,
        pairedSuccessfully: false,
      };
      this.doorState.set(doorId, state);
    }
    return state;
  }

  /**
   * Build 3D geometries and click target boxes for our 4 Doors.
   * conformed precisely to the grid: small doors take 1 grid cell width (1.0m on wall)
   * large doors take 2 grid cells width (2.0m on wall)
   */
  /**
   * 🚪↔🛰️ #28 S5a: the world pose of a door by id. A CARDINAL door routes
   * through physicalDoorPose (legacy east/west quirk + pairs layout preserved
   * EXACTLY); a free/genId door derives from poseFromWall using the wall +
   * lateral stashed on its group's userData.
   */
  private poseForDoor(id: string): PhysicalDoorPose {
    if (id === "north" || id === "south" || id === "east" || id === "west") {
      return physicalDoorPose(id);
    }
    const ud = this.doorObjects.get(id)?.userData as
      | { wall?: DoorWall; lateral?: number }
      | undefined;
    return poseFromWall(ud?.wall ?? "y-", ud?.lateral ?? 0);
  }

  public buildPorts() {
    console.log("🚪 Constructing 4-Directional Docking Ports & Control Panels");

    // 🚪 #91: one door size — the config is just the 4 cardinal berths now.
    for (const id of ["north", "south", "west", "east"] as const) {
      // At build time (World construction) the doorLayout doc is not bound yet,
      // so the default 4 come from this local config; the slice-5b reconcile
      // adds/removes groups from the synced map afterward.
      this.buildDoorGroup({
        id,
        wall: LEGACY_ID_WALL[id],
        lateral: 0,
        size: "large",
        enabled: findDoor(id)?.enabled === true,
      });
    }

    this.mountInterfaceControlPanel();
  }

  /**
   * 🚪↔🛰️ #28 S5a: build ONE door group from a layout record — extracted from
   * buildPorts so the reconcile can add/remove doors (slice 5b). Bit-identical
   * for the 4 cardinals: `cfg` reconstructs the old loop variable so the body is
   * unchanged, and the pose routes through poseForDoor (cardinal →
   * physicalDoorPose exactly, preserving the legacy east/west quirk + pairs).
   */
  private buildDoorGroup(record: DoorLayoutRecord): void {
    const cfg = { id: record.id as DoorId, isLarge: record.size === "large" };
    // 🚪 #91: derive the pose from the RECORD, not from poseForDoor(id) — a
    // brand-new free door is not in doorObjects yet, so poseForDoor's userData
    // lookup missed and every one was born mid-north-wall (it self-healed only
    // because reconcileDoorPlacements re-posed it microseconds later).
    // Cardinals still route through poseForDoor so the layout tables own them.
    const pose = isCardinalDoorId(record.id)
      ? this.poseForDoor(record.id)
      : poseFromWall(record.wall, record.lateral);
    // A new door needs its own pairing state so its LED / keypad / slide work
    // (the 4 cardinals are already seeded by initializeDoorStates → no-op).
    this.ensureDoorState(cfg.id);
      const doorGroup = new THREE.Group();
      doorGroup.position.set(pose.x, 2, pose.z);
      doorGroup.rotation.y = pose.frameYaw;

      // 🚪↔🛰️ #28 S4b: split each group into the structural PORT HARDWARE (keypad
      // + status LED — one per berth) and the DOOR LEAVES (frame, sliding panels,
      // threshold, click box). Both sit at the group origin, so every child's
      // world transform — and thus render / slide / fade / raycast — is identical
      // to before. The split just lets slice 5 move a free door's leaves while its
      // port hardware stays at the berth. Every group accessor (getObjectByName,
      // traverse) is recursive, so nothing else changes; only startSlide reads
      // userData non-recursively, so isLarge stays on the TOP group below.
      const doorLeaves = new THREE.Group();
      doorLeaves.name = "doorLeaves";
      const portHardware = new THREE.Group();
      portHardware.name = "portHardware";

      // Walkability comes from the door registry: the north port hides behind
      // the fireplace, so it gets NO click box and NO isDoorBody tags —
      // otherwise fireplace clicks would trigger it.
      const walkable = findDoor(cfg.id)?.enabled === true;
      const bodyData = {
        isDoorBody: true,
        doorId: cfg.id,
        doorBodyCandidate: true,
      };

      // Local geometry conventions: group centre sits at world y=2, so the
      // floor is local y=-2. 🚪 #91: ONE door size, REDRAWN onto the grid —
      // the opening is exactly 2 grid cells (2.0 m) so a door centred on a
      // grid line sits flush between two squares. Everything below derives
      // from the shared constants in doorLayout.ts, which the editor's
      // validators read too — geometry and collision model cannot drift apart
      // again (they did: the old 2.4/1.4 openings matched no whole number of
      // cells while the validators assumed 2/1).
      const openingWidth = DOOR_OPENING_WIDTH;
      const OPEN_H = DOOR_OPENING_HEIGHT; // opening height (local y -2 .. 1)
      const POST_W = DOOR_POST_WIDTH; // side post width
      const FRAME_D = 0.5; // frame depth
      const FLOOR_Y = -2; // local floor level

      // ── 1. Frame: two grounded side posts + header (gunmetal) ──────────────
      const frameMat = new THREE.MeshStandardMaterial({
        color: 0x2a3444,
        roughness: 0.6,
        metalness: 0.35,
      });
      const postGeo = new THREE.BoxGeometry(POST_W, OPEN_H, FRAME_D);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, frameMat);
        post.position.set(
          side * (openingWidth / 2 + POST_W / 2),
          FLOOR_Y + OPEN_H / 2,
          0,
        );
        post.userData = walkable
          ? { ...bodyData }
          : { doorId: cfg.id, doorBodyCandidate: true };
        doorLeaves.add(post);
      }
      const header = new THREE.Mesh(
        new THREE.BoxGeometry(openingWidth + POST_W * 2, 0.5, FRAME_D),
        frameMat,
      );
      header.position.set(0, FLOOR_Y + OPEN_H + 0.25, 0);
      header.userData = walkable
        ? { ...bodyData }
        : { doorId: cfg.id, doorBodyCandidate: true };
      doorLeaves.add(header);

      // ── 2. Emissive frame strips (status-tinted via syncLEDStatus) ─────────
      const glowMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
      for (const side of [-1, 1]) {
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, OPEN_H, 0.06),
          glowMat,
        );
        strip.position.set(
          side * (openingWidth / 2 + 0.03),
          FLOOR_Y + OPEN_H / 2,
          FRAME_D / 2,
        );
        strip.name = "frameGlow";
        doorLeaves.add(strip);
      }
      const headerStrip = new THREE.Mesh(
        new THREE.BoxGeometry(openingWidth, 0.06, 0.06),
        glowMat,
      );
      headerStrip.position.set(0, FLOOR_Y + OPEN_H + 0.03, FRAME_D / 2);
      headerStrip.name = "frameGlow";
      doorLeaves.add(headerStrip);

      // ── 3. Leaves as groups (slide code only touches .position.x) ──────────
      const leafWidth = openingWidth / 2;
      const steelMat = new THREE.MeshStandardMaterial({
        color: 0x37474f,
        roughness: 0.5,
        metalness: 0.55,
      });
      const grooveMat = new THREE.MeshStandardMaterial({
        color: 0x1c262e,
        roughness: 0.85,
        metalness: 0.2,
      });
      const slitMat = new THREE.MeshBasicMaterial({ color: 0x9be7ff });
      const chevronMat = new THREE.MeshStandardMaterial({
        color: 0xd4a84b,
        roughness: 0.4,
        metalness: 0.5,
      });
      const kickMat = new THREE.MeshStandardMaterial({
        color: 0x10161d,
        roughness: 0.9,
        metalness: 0.1,
      });

      const buildLeaf = (
        name: "leftLeaf" | "rightLeaf",
        closedOffset: number,
      ): THREE.Group => {
        const leaf = new THREE.Group();
        leaf.name = name;
        // Grounded: panel spans local y -2 .. 1
        leaf.position.set(closedOffset, FLOOR_Y + OPEN_H / 2, 0.05);
        const inner = name === "leftLeaf" ? 1 : -1; // toward the centre seam

        // Base steel panel
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(leafWidth, OPEN_H, 0.15),
          steelMat,
        );
        leaf.add(panel);

        // Recessed groove strips
        for (const gy of [1.05, 0.55, -0.65]) {
          const groove = new THREE.Mesh(
            new THREE.BoxGeometry(leafWidth - 0.12, 0.05, 0.02),
            grooveMat,
          );
          groove.position.set(0, gy, 0.075);
          leaf.add(groove);
        }

        // Vertical emissive window slit at the INNER edge — the closed door
        // reads as a lit centre seam.
        const slit = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 1.2, 0.03),
          slitMat,
        );
        slit.position.set(inner * (leafWidth / 2 - 0.07), 0, 0.08);
        leaf.add(slit);

        // Amber chevron plate, angled toward the seam
        const chevron = new THREE.Mesh(
          new THREE.BoxGeometry(leafWidth * 0.55, 0.16, 0.02),
          chevronMat,
        );
        chevron.position.set(0, -1.0, 0.08);
        chevron.rotation.z = inner * 0.5;
        leaf.add(chevron);

        // Dark kick plate near the bottom
        const kick = new THREE.Mesh(
          new THREE.BoxGeometry(leafWidth, 0.35, 0.03),
          kickMat,
        );
        kick.position.set(0, -OPEN_H / 2 + 0.2, 0.08);
        leaf.add(kick);

        leaf.children.forEach((child) => {
          child.userData = walkable
            ? { ...bodyData }
            : { doorId: cfg.id, doorBodyCandidate: true };
        });
        return leaf;
      };

      doorLeaves.add(buildLeaf("leftLeaf", -DOOR_LEAF_SHUT_OFFSET));
      doorLeaves.add(buildLeaf("rightLeaf", DOOR_LEAF_SHUT_OFFSET));

      // ── 4. Floor threshold plate + emissive guide strips ───────────────────
      const threshold = new THREE.Mesh(
        new THREE.BoxGeometry(openingWidth + 0.6, 0.04, 0.9),
        new THREE.MeshStandardMaterial({
          color: 0x232e3a,
          roughness: 0.7,
          metalness: 0.3,
        }),
      );
      threshold.position.set(0, -1.98, 0);
      doorLeaves.add(threshold);
      for (const gz of [-0.35, 0.35]) {
        const guide = new THREE.Mesh(
          new THREE.BoxGeometry(openingWidth + 0.5, 0.015, 0.05),
          glowMat,
        );
        guide.position.set(0, -1.95, gz);
        guide.name = "frameGlow";
        doorLeaves.add(guide);
      }

      // ── 5. Invisible click box covering the doorway ───────────────────────
      // Always built: a room theme may move a blocked logical door to a clear
      // slot and enable it without rebuilding the whole platform.
      const clickBox = new THREE.Mesh(
        new THREE.BoxGeometry(openingWidth + 0.6, 3.4, 0.5),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      clickBox.position.set(0, -0.3, 0);
      clickBox.userData = walkable
        ? { ...bodyData }
        : { doorId: cfg.id, doorBodyCandidate: true };
      doorLeaves.add(clickBox);

      // We attach the isLarge metadata onto the group so our slider knows the correct target panning offsets
      doorGroup.userData = { isLarge: cfg.isLarge };

      // 3+4. PORT HARDWARE — keypad + status LED. Every door (including free
      // `d:` doors) gets a panel mounted on the FRONT FACE of the door post so
      // the control is an integral part of the door and requires no separate
      // wall mount. Cardinal doors open the full docking pane; free doors open
      // a simplified settings panel (lock state + PIN + passage policy).
      {
        const keypadGeo = new THREE.BoxGeometry(0.3, 0.4, 0.12);
        const keypadMat = new THREE.MeshStandardMaterial({
          color: 0xd4a84b,
          metalness: 0.5,
        });
        const keypad = new THREE.Mesh(keypadGeo, keypadMat);
        // Centre on the right post, flush with the room-interior-facing surface.
        // Local +z points into the room for every door orientation (frameYaw
        // rotates so that the room side is always +z), so FRAME_D/2 is the
        // front face. The keypad (depth 0.12) is centred at FRAME_D/2 + 0.07
        // so its back face sits just proud of the post surface.
        const onFaceX = DOOR_OPENING_WIDTH / 2 + DOOR_POST_WIDTH / 2;
        keypad.position.set(onFaceX, -0.2, FRAME_D / 2 + 0.07);
        keypad.name = `keypad_${cfg.id}`;
        // Store reference inside trigger metadata
        keypad.userData = { isControlPanel: true, doorId: cfg.id };
        portHardware.add(keypad);

        const ledGeo = new THREE.SphereGeometry(0.06, 16, 16);
        const ledMat = new THREE.MeshBasicMaterial({ color: 0xff1744 }); // Default locked/red indicator
        const led = new THREE.Mesh(ledGeo, ledMat);
        led.position.set(onFaceX, 0.1, FRAME_D / 2 + 0.08);
        led.name = "ledStatus";
        portHardware.add(led);
      }

      // Attach both halves; the top group is still what doorObjects tracks and
      // what repositionDoorGroups / the fade traverse operate on.
      doorGroup.add(doorLeaves);
      doorGroup.add(portHardware);

      this.roomsGroup.add(doorGroup);
      this.doorObjects.set(cfg.id, doorGroup);

      // #51: collect this door's materials for the camera-facing fade.
      // Dedupe (one material serves several meshes within the door) and skip
      // the invisible click box (its material must stay untouched).
      const fadeMats: THREE.Material[] = [];
      const seenMats = new Set<THREE.Material>();
      doorGroup.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        for (const mat of mats) {
          if (!mat || mat.visible === false || seenMats.has(mat)) continue;
          seenMats.add(mat);
          fadeMats.push(mat);
        }
      });
      this.doorFadeMats.set(cfg.id, fadeMats);
      this.doorFadeOpacity.set(cfg.id, 1);

      // Paint LED + frame glow from the door's initial state — and if the
      // RETAINED state says paired (apply-then-rebuild: the remote pairing
      // landed before this rebuild replaced the group), slide the fresh
      // leaves open too. Cold load and rebuild-then-apply both end in
      // applyRemotePairing's openDoor, so this makes the third ordering
      // converge to the same visual instead of a shut-but-green door.
      const state = this.doorState.get(cfg.id);
      if (state) {
        this.syncLEDStatus(cfg.id, state);
        if (state.pairedSuccessfully && !state.locked) this.openDoor(cfg.id);
      }

      // #28 S5a: stash the pose basis so poseForDoor can reposition a free /
      // genId door (reconcile + fade) without a cardinal lookup — onto {isLarge}.
      doorGroup.userData.wall = record.wall;
      doorGroup.userData.lateral = record.lateral;
  }

  /**
   * 🚪 #28 S6b (door editor): the live door GROUPS by id — the edit-mode raycast
   * index traverses each group's meshes so a door can be hovered / selected /
   * removed like furniture. The invisible click box (material.visible:false)
   * still raycasts, so every door is a fat, reliable target.
   */
  public getDoorGroups(): Map<string, THREE.Group> {
    return this.doorObjects;
  }

  /**
   * 🚪 #28 S6b: is this door part of a live pairing? The editor refuses to
   * REMOVE a paired door ("unpair first") so #62 chain math never re-solves
   * around a door that vanished mid-connection (same guard the slide code uses).
   */
  public isDoorPaired(id: string): boolean {
    return this.doorState.get(id)?.pairedSuccessfully === true;
  }

  /**
   * 🚪↔🛰️ #28 S5b: remove a door group (reconcile deletion / editor remove).
   * Disposes its geometry + materials (materials are per-door, so dedupe-and-
   * dispose is safe) and clears every per-door map entry so nothing leaks.
   */
  public removeDoorGroup(id: string): void {
    const group = this.doorObjects.get(id);
    if (!group) return;
    this.roomsGroup.remove(group);
    const seen = new Set<THREE.Material>();
    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat && !seen.has(mat)) {
          seen.add(mat);
          mat.dispose();
        }
      }
    });
    this.doorObjects.delete(id);
    this.doorFadeMats.delete(id as DoorId);
    this.doorFadeOpacity.delete(id as DoorId);
    this.doorState.delete(id as DoorId);
    this.slideAnims.delete(id);
    this.removeAdjacentRoomProjection(id as DoorId); // tear down any projection
    this.untouchedPrefills.delete(id);
    this.doorApertureListener?.(); // 🚪 #159: an open door just left the wall
  }

  /**
   * 🚪↔🛰️ #28 S5b: reconcile the 3D door GROUPS to a layout snapshot — add a
   * group for a new record, remove one whose id left the map, rebuild one whose
   * SIZE changed (leaf width differs), and refresh the stashed pose basis for a
   * moved door. Position is applied afterward by reconcileDoorPlacements. For the
   * 4 seeded cardinals every group already exists at the same size → a no-op.
   */
  public syncDoorGroups(records: Map<string, DoorLayoutRecord>): void {
    // Removals first — ids present in the scene but gone from the map.
    for (const id of [...this.doorObjects.keys()]) {
      if (!records.has(id)) this.removeDoorGroup(id);
    }
    // Adds + size-change rebuilds + moved-door basis refresh.
    for (const record of records.values()) {
      const group = this.doorObjects.get(record.id);
      if (!group) {
        this.buildDoorGroup(record);
        continue;
      }
      if (group.userData.isLarge !== (record.size === "large")) {
        this.removeDoorGroup(record.id);
        this.buildDoorGroup(record);
      } else {
        group.userData.wall = record.wall;
        group.userData.lateral = record.lateral;
      }
    }
  }

  /**
   * Mount floating interactive terminal to manage Room addresses, Pin-codes and pairings
   */
  private mountInterfaceControlPanel() {
    const pane = document.createElement("div");
    pane.id = "docking-control-pane";
    pane.style.cssText = `
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 380px;
      max-height: 80vh;
      background: rgba(4, 8, 22, 0.95);
      border: 1px solid rgba(212, 168, 75, 0.28);
      border-radius: 12px;
      box-shadow: 0 12px 64px rgba(0,0,0,0.9);
      padding: 24px;
      display: none;
      flex-direction: column;
      gap: 16px;
      overflow: hidden;
      color: #d4a84b;
      font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
      z-index: 6000;
      box-sizing: border-box;
    `;

    pane.innerHTML = `
      <div style="flex:0 0 auto; display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:10px;">
        <span id="docking-pane-title" style="font-size:12px; font-weight:800; color:#F0C060; letter-spacing:1px;">🚪 DOCKING PORT CONTROL</span>
        <!-- type=button: this pane is built inside no form today, but the HTML
             default is submit, and a bare <button> that ever ends up in one
             reloads the page. aria-label/title because the glyph is the entire
             label: a screen reader would otherwise announce "X", and this is
             the ONLY way to dismiss the pane (no Esc handler), which is exactly
             why the header is pinned above the scroll region. -->
        <button id="docking-close-btn" type="button" aria-label="Close door control panel" title="Close" style="background:rgba(212,168,75,0.1); border:1px solid rgba(212,168,75,0.3); border-radius:6px; color:#d4a84b; font-size:10px; padding:4px 8px; cursor:pointer;">X</button>
      </div>

      <!-- 📜 Scroll region. The pane caps at 80vh and this is the part that
           scrolls, so the header — and with it the X, the ONLY way to close the
           pane (there is no Esc handler) — stays pinned. min-height:0 is what
           actually lets a flex child shrink below its content and scroll;
           without it the child keeps its full intrinsic height and the pane
           overflows its own max-height instead. margin/padding-right give the
           scrollbar its own gutter so it never sits on top of the controls. -->
      <div id="docking-pane-scroll" style="flex:1 1 auto; min-height:0; overflow-y:auto; overflow-x:hidden; display:flex; flex-direction:column; gap:16px; margin-right:-10px; padding-right:10px;">

      <div style="display:flex; flex-direction:column; gap:12px; font-size:11px;">
        <!-- 🪧 DOOR SIGN — the owner's ruling: instead of the app deciding what
             a door leads to from its cardinal ID (the pool sign was welded to
             the door called "south", the casino sign to "east"), the room
             author types it. Works on EVERY door, cardinal or free d: —
             deliberately outside the isCardinal show/hide block below, because
             a user-placed door is exactly the one nobody can otherwise label.
             maxlength mirrors DOOR_LABEL_MAX; sanitizeDoorLabel is still the
             authority at the write boundary (paste bypasses maxlength). -->
        <div id="docking-label-row">
          <label for="docking-label-input" style="display:block; margin-bottom:4px; color:rgba(212,168,75,0.6);">🪧 DOOR SIGN <span id="docking-label-note" style="color:rgba(212,168,75,0.38); font-size:9px;">· what is on the other side</span></label>
          <input type="text" id="docking-label-input" maxlength="${DOOR_LABEL_MAX}" placeholder="e.g. POOL, CASINO, DOCK 3 — blank for none" style="width:100%; border-radius:6px; border:1px solid rgba(212,168,75,0.18); background:rgba(0,0,0,0.3); color:#d4a84b; padding:6px 10px; font-size:11px; outline:none; font-family:monospace; box-sizing:border-box;">
        </div>

        <!-- ⚓ #163 DOCK row: a door wearing a docking-adapter port says what
             is on the other side of it and offers DOCK / UNDOCK right here,
             at the top — not inside the collapsed policy section, where the
             old transient DETACH was hard to find. Rendered by renderDockRow. -->
        <div id="docking-dock-row" style="display:none;"></div>

        <!-- 🛢️ The hose into the tanks of the module on the other side
             (setHose); empty where there is none. -->
        <div id="docking-hose" style="display:flex; flex-direction:column; gap:10px;"></div>

        <!-- 🏗️ The module being built at this door: its steps, its materials
             and CANCEL (renderBuild). CANCEL sits outside the part that is
             painted again as the work goes on, so a click is never lost. -->
        <div id="docking-build-box" style="display:none; border:1px solid rgba(212,168,75,0.35); border-radius:8px; padding:10px; background:rgba(212,168,75,0.05); flex-direction:column; gap:7px; font-size:10px;">
          <div id="docking-build-state" style="display:flex; flex-direction:column; gap:7px;"></div>
          <button id="docking-build-cancel" type="button" style="align-self:flex-start; border-radius:6px; border:1px solid #ff8a80; background:rgba(0,0,0,0.25); color:#ff8a80; font-size:9px; font-weight:800; padding:4px 10px; cursor:pointer;"></button>
        </div>

        <!-- 🔧 The module joined at this door, for the room's owner to have
             taken apart. -->
        <div id="docking-apart-box" style="display:none; border:1px solid rgba(212,168,75,0.18); border-radius:8px; padding:10px; flex-direction:column; gap:7px; font-size:9.5px; line-height:1.4; color:rgba(212,168,75,0.7);">
          <div id="docking-apart-state" style="display:flex; flex-direction:column; gap:4px;"></div>
          <button id="docking-apart-start" type="button" style="align-self:flex-start; border-radius:6px; border:1px solid #ff8a80; background:rgba(0,0,0,0.25); color:#ff8a80; font-size:9px; font-weight:800; padding:4px 10px; cursor:pointer;"></button>
        </div>

        <!-- Lock config -->
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span>LOCK STATE CONFIG:</span>
          <button id="docking-lock-toggle" style="background:#ff1744; border:none; border-radius:4px; color:#fff; font-weight:bold; padding:4px 10px; cursor:pointer;">LOCKED</button>
        </div>

        <div>
          <label style="display:block; margin-bottom:4px; color:rgba(212,168,75,0.6);">SECURITY PIN CODE:</label>
          <input type="text" id="docking-pin-input" placeholder="e.g. 1106" style="width:100%; border-radius:6px; border:1px solid rgba(212,168,75,0.18); background:rgba(0,0,0,0.3); color:#d4a84b; padding:6px 10px; font-size:11px; outline:none; font-family:monospace;">
        </div>

        <!-- #62 P4: CONNECTION ASSEMBLY — chain chips + far-side controls.
             Parts come from the DEV PARTS inventory; the armed preset prefills
             on pane open. The chain renders in-world as a ghost while unpaired
             and publishes with the pairing record (P2/P3 machinery). -->
        <div id="docking-assembly" style="border-top:1px solid rgba(212,168,75,0.14); padding-top:10px;">
          <label style="display:block; margin-bottom:4px; color:rgba(212,168,75,0.6);">CONNECTION ASSEMBLY <span id="docking-parts-note" style="color:rgba(212,168,75,0.38); font-size:9px;"></span></label>
          <div id="docking-chips" style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:6px; min-height:20px;"></div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            <button id="docking-add-flex" style="background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:5px; color:#d4a84b; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;">+FLEX</button>
            <button id="docking-add-ext" style="background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:5px; color:#d4a84b; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;">+EXT</button>
            <!-- ⚓ #163: the docking-adapter vestibule. First press fits THIS
                 door's half (a round port); second press stages the MATING
                 half the connection brings to the far door. -->
            <button id="docking-add-dock" type="button" title="Docking adapter — first press fits this door's round port, second adds the other half for the module on the far side" style="background:rgba(242,239,230,0.10); border:1px solid rgba(242,239,230,0.45); border-radius:5px; color:#f2efe6; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;">+DOCK</button>
            <button id="docking-clear-chain" style="background:rgba(255,23,68,0.08); border:1px solid rgba(255,23,68,0.3); border-radius:5px; color:#ff8a80; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;">CLEAR</button>
            <span style="flex:1;"></span>
            <span style="font-size:9px; color:rgba(212,168,75,0.55);">FAR:</span>
            <!-- 🧭 Populated per-TARGET with the far module's REAL doors
                 (renderFarDoorOptions) — the four hardcoded compass options
                 were guesses about a stranger's room, meaningless once doors
                 move and modules rotate. "auto" always works: the first
                 walk-through's mirror names the door precisely. -->
            <select id="docking-far-door" style="background:rgba(0,0,0,0.3); border:1px solid rgba(212,168,75,0.25); border-radius:5px; color:#d4a84b; font-size:9px; padding:2px 4px;">
              <option value="">auto</option>
            </select>
            <button id="docking-far-yaw" style="background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:5px; color:#d4a84b; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;">YAW —</button>
          </div>
          <!-- 🧲 Chain-contact detection (owner's ask): when the working chain's
               far end lands on a KNOWN module (station atlas), offer the
               connection right here. Rendered by detectChainContact. -->
          <div id="docking-dock-detect" style="display:none; margin-top:6px;"></div>
        </div>

        <!-- Connection address -->
        <div id="docking-address">
          <label style="display:block; margin-bottom:4px; color:rgba(212,168,75,0.6);">TARGET CONNECTED ROOM ADDRESS:</label>
          <input type="text" id="docking-addr-input" placeholder="Paste target seed link..." style="width:100%; border-radius:6px; border:1px solid rgba(212,168,75,0.18); background:rgba(0,0,0,0.3); color:#d4a84b; padding:6px 10px; font-size:11px; outline:none; font-family:monospace;">
          <!-- 🗺️ Known-modules picker (owner's 8th→1st finding): every module
               the station atlas has an address for, one tap to target — the
               close-the-ring flow without the zoom-out dance. -->
          <select id="docking-known-modules" style="width:100%; margin-top:5px; border-radius:6px; border:1px solid rgba(212,168,75,0.18); background:rgba(0,0,0,0.3); color:#d4a84b; padding:5px 8px; font-size:10px; outline:none;">
            <option value="">🗺️ … or pick a KNOWN MODULE</option>
          </select>
        </div>

        <!-- "Buy a module" v0 (T1 of #30): mint a fresh room on the local node
             and drop its seed into the address input, ready to pair. The new
             room is born from the chosen template (🏗️ room-templates). -->
        <select id="docking-provision-template" title="What the new room starts as" style="width:100%; margin-bottom:5px; border-radius:6px; border:1px solid rgba(212,168,75,0.18); background:rgba(0,0,0,0.3); color:#d4a84b; padding:5px 8px; font-size:10px; outline:none;">
          ${ROOM_TEMPLATES.map((t) => `<option value="${t.id}">🏗️ NEW ROOM: ${t.name.toUpperCase()}</option>`).join("")}
        </select>
        <!-- 🧭 NEW-MODULE DOOR PLACEMENT (owner ask): before committing the
             module, ROTATE which of its walls carries the birth door and SHIFT
             the door along that wall — a live wireframe ghost at the chain's
             end shows exactly what the station gets. -->
        <div id="docking-provision-place" style="display:flex; align-items:center; gap:6px; margin-bottom:5px; font-size:10px;">
          <span style="color:rgba(212,168,75,0.6);">NEW MODULE DOOR:</span>
          <button id="docking-place-rotate" type="button" title="Rotate the new module — which of its walls carries the door" style="background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:5px; color:#d4a84b; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;">⟳ 0°</button>
          <span style="flex:1;"></span>
          <button id="docking-place-left" type="button" title="Shift the door along its wall" style="background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:5px; color:#d4a84b; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;">◀</button>
          <span id="docking-place-lat" style="min-width:44px; text-align:center; color:rgba(212,168,75,0.7); font-size:9px;">CENTRE</span>
          <button id="docking-place-right" type="button" title="Shift the door along its wall" style="background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:5px; color:#d4a84b; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;">▶</button>
        </div>
        <!-- 📐 …AND ITS SIZE (Dorkmo 2026-12-22): the diameter is for good,
             the length can change later with an end cap off. -->
        <div id="docking-provision-size" style="display:none; align-items:center; gap:4px; margin-bottom:5px; font-size:10px;">
          ${sizeControl("across", "DIAMETER", "How wide the octagon is. This can't be changed once the module is built.")}
          <span style="flex:1;"></span>
          ${sizeControl("long", "LENGTH", "How long the module is, never less than it is wide.")}
        </div>
        <button id="docking-provision-btn" style="width:100%; border-radius:6px; border:1px solid #d4a84b; background:rgba(212,168,75,0.12); color:#f0c060; padding:8px; font-weight:bold; cursor:pointer; text-transform:uppercase;">➕ PROVISION NEW MODULE</button>
        <!-- 🏗️ Whoever may build at this door has the room's robots build the
             new module here instead (startBuild). -->
        <button id="docking-build-start" type="button" style="display:none; width:100%; border-radius:6px; border:1px solid #d4a84b; background:rgba(212,168,75,0.2); color:#f0c060; padding:8px; font-weight:bold; cursor:pointer;">🏗️ START BUILDING</button>
        <div id="docking-build-needs" style="display:none; flex-direction:column; gap:4px; margin-top:-6px; font-size:9.5px; line-height:1.4; color:rgba(212,168,75,0.7);"></div>

        <button id="docking-request-btn" style="width:100%; border-radius:6px; border:1px solid #1e88e5; background:rgba(30,136,229,0.15); color:#90caf9; padding:8px; font-weight:bold; cursor:pointer; text-transform:uppercase;">INITIATE PORT PLUG PAIRING</button>

        <!-- ↔️ This module itself, longer or shorter (moduleLengthSection.ts). -->
        ${LENGTH_SECTION_HTML}

        <!-- 🛢️ ☀️ …and the fuel tanks and the solar panels on its outside
             (hullTankSection.ts, hullPanelSection.ts). -->
        ${TANK_SECTION_HTML}
        ${PANEL_SECTION_HTML}

        <!-- #67 D1/D1b: per-door policy + rights requests — COLLAPSED by
             default (regression fix: this block above the assembly pushed the
             chain pills below the fold; assembly is the primary action, this
             is configuration). Rendered by renderPolicySection. -->
        <details id="docking-policy" style="border-top:1px solid rgba(212,168,75,0.14); padding-top:8px;">
          <summary style="cursor:pointer; color:rgba(212,168,75,0.6); font-size:10px; letter-spacing:1px; user-select:none;">⚙ DOOR POLICY · RIGHTS · POSITION</summary>
          <div id="docking-policy-body" style="display:flex; flex-direction:column; gap:6px; font-size:10px; margin-top:8px;"></div>
        </details>
      </div>

      <!-- Pairing notifications -->
      <div id="docking-pairing-box" style="display:none; flex-direction:column; gap:8px; border-top:1px solid rgba(212,168,75,0.18); padding-top:10px; margin-top:5px;">
        <span style="font-size:10px; color:#ffb300; font-weight:800; animation: blink 1.5s infinite;">⚠️ INBOUND CONNECTION REQUEST DETECTED</span>
        <span style="font-size:9.5px; color:rgba(212,168,75,0.7); line-height:1.3;">A remote clone capsule wishes to dock with your terminal. Accept pairing?</span>
        <div style="display:flex; gap:8px;">
          <button id="docking-accept-btn" style="flex:1; background:#00e676; border:none; border-radius:4px; color:#01020a; font-weight:bold; padding:6px; cursor:pointer; font-size:10px;">ACCEPT</button>
          <button id="docking-reject-btn" style="flex:1; background:#ff1744; border:none; border-radius:4px; color:#fff; font-weight:bold; padding:6px; cursor:pointer; font-size:10px;">REJECT</button>
        </div>
      </div>

      </div><!-- /#docking-pane-scroll -->
    `;

    document.body.appendChild(pane);
    this.setupPanelListeners();
  }

  private setupPanelListeners() {
    const closeBtn = document.getElementById("docking-close-btn");
    const lockBtn = document.getElementById("docking-lock-toggle");
    const requestBtn = document.getElementById("docking-request-btn");
    const acceptBtn = document.getElementById("docking-accept-btn");
    const rejectBtn = document.getElementById("docking-reject-btn");
    const box = document.getElementById("docking-control-pane");

    if (closeBtn) closeBtn.addEventListener("click", () => this.dismissPanel());

    // Handle clicks inside the modal to prevent passing them to 3D world floor clicks
    box?.addEventListener("click", (e) => e.stopPropagation());

    // Toggle Port Lock State
    if (lockBtn) {
      lockBtn.addEventListener("click", () => {
        const pane = document.getElementById("docking-control-pane");
        const activeDoorId = pane ? (pane as any).activeDoorId : null;
        if (!activeDoorId) return;
        // #67 D1: lock/unlock follows the PASSAGE policy (this control was
        // accidentally ungated before the policy work surfaced it).
        if (!this.canOperateDoor(activeDoorId)) {
          alert("This door's passage is owner-restricted.");
          return;
        }
        const state = this.doorState.get(activeDoorId);
        if (state) {
          state.locked = !state.locked;
          lockBtn.textContent = state.locked ? "LOCKED" : "UNLOCKED";
          lockBtn.style.background = state.locked ? "#ff1744" : "#00e676";
          lockBtn.style.color = state.locked ? "#fff" : "#01020a";
          this.syncLEDStatus(activeDoorId, state);
          if (state.locked) this.closeDoor(activeDoorId);
          else this.openDoor(activeDoorId);
        }
      });
    }

    // Provision a fresh module room on the local node (T1 of #30) and fill
    // the address input with its seed — the user then pairs to it normally.
    // (Whoever may build at this door has it built there instead: startBuild.)
    const provisionBtn = document.getElementById(
      "docking-provision-btn",
    ) as HTMLButtonElement | null;
    if (provisionBtn) {
      provisionBtn.addEventListener("click", async () => {
        if (!this.provisionModuleCallback) {
          alert("Module provisioning is not available (no local node wiring).");
          return;
        }
        const originalLabel = provisionBtn.textContent;
        const templateSelect = document.getElementById(
          "docking-provision-template",
        ) as HTMLSelectElement | null;
        const templateId = templateSelect?.value || "empty";
        provisionBtn.disabled = true;
        provisionBtn.textContent = "MINTING MODULE…";
        try {
          // 🛰️🚪 Hand the minting side the BERTH this module is being added
          // from. That is what lets the new room be born with exactly one
          // door — the one leading back here — instead of inheriting a full
          // set of cardinals. Same source the INITIATE handler below reads.
          const pane = document.getElementById("docking-control-pane");
          const parentDoorId = pane
            ? ((pane as unknown as { activeDoorId?: string }).activeDoorId ??
              undefined)
            : undefined;
          const choice = parentDoorId ? this.choiceFor(parentDoorId) : undefined;
          // 🧭 Mint the birth door's ID here, where the pairing that will name
          // it lives — an opaque d: uuid, not the wall label (which the axis
          // rename turned into 'x-'-style ids that the pairing read loop was
          // filtering out: the "no module connected" return bug).
          const birthDoorId = choice
            ? `d:${crypto.randomUUID().slice(0, 8)}`
            : undefined;
          const seed = await this.provisionModuleCallback(
            templateId,
            parentDoorId,
            choice ? { ...choice, doorId: birthDoorId } : undefined,
          );
          // 🧭 The pairing this address is about to INITIATE already knows the
          // far side exactly — it is the door we just chose. Stash it so the
          // published record is fully described from birth, no walk-through
          // needed. (The birth door's id IS its wall name — seedDoorLayoutSingle.)
          if (seed && parentDoorId && choice) {
            const st = this.doorState.get(parentDoorId);
            if (st) {
              st.farDoor = birthDoorId;
              st.farWall = choice.wall;
              st.farLateral = choice.lateral;
            }
          }
          const addrInput = document.getElementById(
            "docking-addr-input",
          ) as HTMLInputElement | null;
          if (seed && addrInput) {
            addrInput.value = seed;
          } else if (!seed) {
            alert("Could not mint a module seed — is the local node running?");
          }
        } finally {
          provisionBtn.disabled = false;
          provisionBtn.textContent = originalLabel;
        }
      });
    }

    // 🏗️ START BUILDING, calling a job off, and 🔧 TAKE APART.
    document.getElementById("docking-build-start")?.addEventListener("click", () => {
      const doorId = this.openPaneDoor();
      const template = document.getElementById("docking-provision-template") as HTMLSelectElement | null;
      if (doorId) void this.startBuild(doorId, template?.value || "empty");
    });
    document.getElementById("docking-build-cancel")?.addEventListener("click", () => {
      const doorId = this.openPaneDoor();
      const build = doorId ? this.jobShown(doorId) : undefined;
      if (!doorId || !build) return;
      const job = jobIdOf(build);
      if (this.pressedOnce === job) this.cancelBuild(job);
      else this.pressedOnce = job;
      this.renderBuild(doorId);
    });
    document.getElementById("docking-apart-start")?.addEventListener("click", () => {
      const doorId = this.openPaneDoor();
      const module = doorId ? this.moduleToTakeApart(doorId) : undefined;
      if (!doorId || !module) return;
      if (this.pressedOnce === module.roomId) {
        const refusal = this.takeApart(module.roomId, doorId);
        if (refusal) alert(`${module.name} can't be taken apart: ${refusal}.`);
      } else this.pressedOnce = module.roomId;
      this.renderBuild(doorId);
    });
    this.ownLength.wire(); // ↔️
    this.ownTanks.wire(); // 🛢️
    this.ownPanels.wire(); // ☀️

    // Initiate pairings
    if (requestBtn) {
      requestBtn.addEventListener("click", () => {
        const pane = document.getElementById("docking-control-pane");
        const activeDoorId = pane ? (pane as any).activeDoorId : null;
        if (!activeDoorId) return;

        // 🚀 #30 SH3: refuse a new berthing while THIS module is not docked.
        // The doors doc key here is the LOCAL room — if we're in-flight/
        // undocking/redocking, latching onto us would leave the station side
        // pointing at a target that is moving out from under it. Fail LOUD
        // (the same alert idiom the rest of this handler uses) so the player
        // sees the refusal instead of a silent no-op. Belt-and-braces: the
        // shared `completePairing` seam ALSO gates on the flight state (PR #134
        // audit MAJOR — the ACCEPT handler used to bypass this check when a
        // remote peer's request had already gone pending); this early UX check
        // just moves the "why" copy to the player earlier in the flow.
        const initiateFlightGate = pairingAllowedByFlight(readResolvedFlight());
        if (!initiateFlightGate.ok) {
          alert(
            `This module is ${initiateFlightGate.status.toUpperCase()} — new berths are refused until the flight completes and the ship redocks.`,
          );
          return;
        }
        const busy = doorBusy(activeDoorId);
        if (busy) {
          alert(busy);
          return;
        }

        const state = this.doorState.get(activeDoorId);
        const addrInput = document.getElementById(
          "docking-addr-input",
        ) as HTMLInputElement | null;
        const pinInput = document.getElementById(
          "docking-pin-input",
        ) as HTMLInputElement | null;

        // ⚓ #163: a port door connects ONLY by docking, for everyone: the
        // connection is a DOCK — this door's half plus the far door's (staged
        // here as the mating half, or the far module's own) — always
        // transient and stamped.
        const willDock = this.doorHasPort(activeDoorId);
        // A port door connects only by docking — and a staged mating half on
        // a door whose port was removed meanwhile (by a peer, while this pane
        // sat open) must not go out as a dock with no port behind it.
        const chainRefusal = initiateChainRefusal(willDock, state?.segments);
        if (chainRefusal) {
          alert(chainRefusal);
          return;
        }
        // #67 D1/D2: construction rights per the door's policy. A visitor's
        // ship docks from its own side, where the station's gate answers it.
        if (!this.canConstruct(activeDoorId)) {
          alert(
            willDock
              ? "Docking from this side is up to the station. Dock your ship from its own helm (DOCKING on its flight computer), or from its own dock port's panel."
              : "No construction rights on this port — ask the owner (REQUEST BUILD RIGHTS below).",
          );
          return;
        }
        if (!willDock && state) {
          state.transient = false; // rights-holder pairing = permanent structure
          state.dockedAt = undefined;
        }
        if (activeDoorId) this.untouchedPrefills.delete(activeDoorId); // INITIATE = intentional
        if (state && addrInput && pinInput) {
          // 🔑 As the doors doc will hold it: the route, never a pass's node
          // cards (#272 review round 12), so the record read back compares equal.
          state.connectedRoomAddress = seedWithoutCards(addrInput.value.trim());
          state.pinCode = pinInput.value.trim();

          if (!state.connectedRoomAddress) {
            alert("Please paste a target room seed link first!");
            return;
          }

          // 🚪 ONE VESTIBULE PER DOOR — both ends, before the request goes out.
          // THIS door: a live pairing to some other module must be UNDOCKED
          // first. The DOC record, not the local state — a peer may have paired
          // it while this pane sat open. The FAR door: whatever the atlas knows
          // to be connected already, on the far room's own record or as another
          // room's far end, is refused here (the arrival refuses it too, but by
          // then the near record is published and the tube is drawn).
          {
            // ⚓ #163: this one door, read itself — never through the capped
            // snapshot, which could hide a live dock that doorHasPort sees.
            const own = readDoor(activeDoorId);
            if (
              own?.paired &&
              own.connectedRoomAddress &&
              own.connectedRoomAddress !== state.connectedRoomAddress
            ) {
              alert(
                "This door already has a vestibule — UNDOCK it before connecting it somewhere else.",
              );
              return;
            }
            const farRid = roomIdFromSeed(state.connectedRoomAddress);
            // 🏗️ A module being built here has no door yet to connect to.
            if ([...doorsBuilding().values()].some((b) => b.kind === "new" && b.roomId === farRid)) {
              alert("That module is still being built. It joins the door it is built at by itself once it is done.");
              return;
            }
            // ⚓ A DOCK asks the far room itself, whose gate decides, and only
            // then writes either side. The DOCK row at the top of the pane
            // says how it goes.
            if (willDock && classifyDockPort(own).kind !== "gangway") {
              if (!farRid) {
                alert("That is not a module's address — paste its seed link, or pick a KNOWN MODULE.");
                return;
              }
              if (own?.paired) {
                alert("Already docked there — UNDOCK first to dock again.");
                return;
              }
              const { farDoor, farWall, farLateral } = state;
              void this.dockFirst(activeDoorId, {
                address: state.connectedRoomAddress, farDoor, farWall, farLateral,
              }, { ask: true }).then((answer) => {
                // No door at the wall the chain met: the next INITIATE leaves
                // the gate to the module, as FAR's `auto` says already.
                if (answer.ok || answer.reason !== "gone" || !farWall || state.farWall !== farWall) return;
                state.farDoor = undefined;
                state.farWall = undefined;
                state.farLateral = undefined;
              });
              document.getElementById("docking-dock-row")?.scrollIntoView({ block: "nearest" });
              return;
            }
            const currentRid =
              (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? "";
            const taken = farRid
              ? this.farDoorTakenBy(farRid, state.farDoor, state.farWall, state.farLateral)
              : null;
            // Exempt only THIS door's own existing connection (re-initiating
            // it). Another door of this same room counts as taken — otherwise
            // two of our doors would share one far door (review, round 3).
            const ours =
              taken?.roomId === currentRid && taken.doorId === activeDoorId;
            if (taken && !ours) {
              const name =
                taken.roomId === currentRid
                  ? "another door of this module"
                  : (readAtlas()[taken.roomId]?.name ?? "another module");
              alert(
                `That door of the target module already has a vestibule (to ${name}). Pick a free door, or re-route the chain to another wall.`,
              );
              return;
            }
          }

          // ⚓ #163: every gate above passed — a port door's connection IS a
          // dock from here on (the overlap gate below poses the module at the
          // dock's length). A clash refusal puts the working chain back.
          const chainBefore = state.segments;
          if (willDock) {
            state.segments = dockChain();
            state.transient = true;
            // Causally after this port's own last undock (a re-dock by
            // INITIATE must not read as a stale berth to the far mirror).
            const prior = classifyDockPort(readDoor(activeDoorId));
            state.dockedAt = stampAfter(
              prior.kind === "undocked" ? prior.memory.undockedAt : undefined,
            );
          }

          // 🛰️ #28 S6a: BLOCK a pairing whose module would dock ON TOP of an
          // existing station module (the WARN's hard-stop half). Only when a
          // chain projects the module, and only for a cardinal berth (the pose
          // helper is cardinal-only); the connect target within the match radius
          // is excluded by moduleOverlapAt. Keys off ports/atlas, never doors.
          if (state.segments && state.segments.length > 0) {
            const currentId =
              (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? "";
            const clash = currentId
              ? moduleOverlapAt(currentId, this.moduleAt(activeDoorId, state))
              : null;
            if (clash) {
              if (willDock) state.segments = chainBefore;
              alert(
                `Can't dock here — the module would overlap ${clash.name}. Re-route the connector chain to a clear berth.`,
              );
              return;
            }
          }

          state.pairingPending = true;
          state.inboundRequest = false; // ours — INITIATE, not a peer's request
          this.syncLEDStatus(activeDoorId, state);

          if (this.onConnectionRequestCallback) {
            this.onConnectionRequestCallback(
              activeDoorId,
              state.connectedRoomAddress,
            );
          }
          // #62 P4: modules this client minted pair instantly when auto-accept
          // is on — no far-side human exists for a freshly provisioned room.
          if (this.autoAcceptCheckCallback?.(state.connectedRoomAddress)) {
            this.completePairing(activeDoorId, true);
            console.log(
              `🤝 Auto-accepted pairing on ${activeDoorId} (own minted module).`,
            );
          }
          // The hypothesis dies with the pane on EVERY hide path — a ghost
          // (+ room shell + wide framing) left behind here had no pane to
          // dismiss it until the next pane-open repaint.
          this.removeProvisionGhost();
          if (box) box.style.display = "none";
        }
      });
    }

    // Accept / Reject inbound pairings
    if (acceptBtn) {
      acceptBtn.addEventListener("click", () => {
        const pane = document.getElementById("docking-control-pane");
        const activeDoorId = pane ? (pane as any).activeDoorId : null;
        if (!activeDoorId) return;
        // #67 D1: approving a docking follows construction rights.
        if (!this.canConstruct(activeDoorId)) {
          alert(
            "No construction rights on this port — ask the owner (REQUEST BUILD RIGHTS below).",
          );
          return;
        }
        // 🚀 #30 SH3 (PR #134 audit MAJOR): refuse an ACCEPT while THIS
        // module is not docked. A remote peer's request may have gone
        // PENDING before the commander DEPARTed; without this gate the
        // ACCEPT click completes the pairing on an in-flight ship. The
        // shared `completePairing` seam is the load-bearing invariant
        // gate — every completion path funnels through it — but the
        // early UX check here (mirroring the INITIATE handler) puts the
        // "why" copy in front of the player instead of a silent no-op.
        const acceptFlightGate = pairingAllowedByFlight(readResolvedFlight());
        if (!acceptFlightGate.ok) {
          alert(
            `This module is ${acceptFlightGate.status.toUpperCase()} — new berths are refused until the flight completes and the ship redocks.`,
          );
          return;
        }
        this.completePairing(activeDoorId, true);
        this.removeProvisionGhost(); // hypothesis dies with the pane
        if (box) box.style.display = "none";
      });
    }

    if (rejectBtn) {
      rejectBtn.addEventListener("click", () => {
        const pane = document.getElementById("docking-control-pane");
        const activeDoorId = pane ? (pane as any).activeDoorId : null;
        if (!activeDoorId) return;
        this.completePairing(activeDoorId, false);
        this.removeProvisionGhost(); // hypothesis dies with the pane
        if (box) box.style.display = "none";
      });
    }

    // ── 🪧 DOOR SIGN wiring ─────────────────────────────────────────────────
    // `change` (not `input`): one doc write when the field is committed —
    // Enter or blur — rather than one per keystroke, which would spam every
    // peer's reconcile and rebuild the plaque texture on each letter.
    const labelInput = document.getElementById(
      "docking-label-input",
    ) as HTMLInputElement | null;
    labelInput?.addEventListener("change", () => {
      const pane = document.getElementById("docking-control-pane");
      const doorId = pane ? ((pane as any).activeDoorId as string | null) : null;
      if (!doorId || !this.canConstruct(doorId)) return;
      const label = sanitizeDoorLabel(labelInput.value);
      labelInput.value = label ?? ""; // show what was actually stored
      // SEED-FIRST (the editMode drag rule): the layout reconcile removes any
      // door not in the map, so writing one record into an UNSEEDED room would
      // erase the other three cardinals. Idempotent.
      seedDoorLayoutDefaults();
      // writeDoorLabel, not a read-modify-write through readAllDoorLayout:
      // that is a read-NORMALIZER (size, lateral, the cardinal compat shim),
      // so round-tripping a record through it to change a label would write
      // the door's geometry fields back too. See its doc comment.
      writeDoorLabel(doorId, label);
    });

    // 🧭 F2c (redo review): manually editing the target address invalidates a
    // CONNECT-stashed far geometry — it described the PREVIOUS target, and a
    // subsequent INITIATE to a different module must not publish it.
    (
      document.getElementById("docking-addr-input") as HTMLInputElement | null
    )?.addEventListener("input", () => {
      const doorId = activeDoor();
      const st = doorId ? this.doorState.get(doorId) : null;
      if (!st || st.pairedSuccessfully) return;
      st.farWall = undefined;
      st.farLateral = undefined;
      // …the far door ID too: it named a door of the PREVIOUS target, and a
      // stale id is exactly what the arrival must never be handed — left in
      // place it would ride the published record to module B as if it had
      // been chosen there (review, round 4). The select falls back to auto.
      st.farDoor = undefined;
      const farSel = document.getElementById(
        "docking-far-door",
      ) as HTMLSelectElement | null;
      if (farSel) farSel.value = "";
      // …and the FAR options follow the new target's real door set.
      if (doorId) this.renderFarDoorOptions(doorId);
    });

    // ── 🧭 NEW-MODULE PLACEMENT wiring (⟳ / ◀ ▶ + live ghost) ───────────────
    const placeRotate = document.getElementById("docking-place-rotate");
    const placeLat = document.getElementById("docking-place-lat");
    const paintPlacement = (doorId: string) => {
      const c = this.choiceFor(doorId);
      // 🧭 Degrees, not walls — the ghost shows the orientation; the button
      // reports how far the module is turned FROM THIS DOOR'S DEFAULT (the
      // default wall varies by near-wall kind now, so absolute indices
      // would open some panes at "90°" untouched).
      const order: DoorWall[] = ["x-", "y-", "x+", "y+"];
      const base = order.indexOf(this.defaultBirthWall(doorId));
      if (placeRotate)
        placeRotate.textContent = `⟳ ${((order.indexOf(c.wall) - base + 4) % 4) * 90}°`;
      if (placeLat)
        placeLat.textContent =
          c.lateral === 0
            ? "CENTRE"
            : `${c.lateral > 0 ? "+" : ""}${c.lateral} m`;
      paintSize("across", acrossOf(c.dims), ROOM_TILE_MIN);
      paintSize("long", lengthOf(c.dims), acrossOf(c.dims));
      this.updateProvisionGhost(doorId);
    };
    // expose for handlePanelRaycast (defined in this closure, used there via a
    // stashed reference — the pane is a singleton, same trick as activeDoorId)
    this.paintPlacement = paintPlacement;
    placeRotate?.addEventListener("click", () => {
      const doorId = activeDoor();
      if (!doorId || !this.canConstruct(doorId)) return;
      const c = this.choiceFor(doorId);
      const order: DoorWall[] = ["x-", "y-", "x+", "y+"];
      c.wall = order[(order.indexOf(c.wall) + 1) % 4];
      shift(0);
    });
    /** Along its wall, no further than the door editor lets a door go. */
    const shift = (d: number) => {
      const doorId = activeDoor();
      if (!doorId || !this.canConstruct(doorId)) return;
      const c = this.choiceFor(doorId);
      const limit = doorLateralLimitForWall(c.wall, moduleHalves(c.dims));
      c.lateral = Math.max(-limit, Math.min(limit, c.lateral + d));
      paintPlacement(doorId);
    };
    const resize = (across: number, long: number) => {
      const doorId = activeDoor();
      if (!doorId || !this.canConstruct(doorId)) return;
      const c = this.choiceFor(doorId);
      c.dims = newModuleDims(acrossOf(c.dims) + across, lengthOf(c.dims) + long);
      shift(0);
      this.renderBuild(doorId);
    };
    onSizePress("across", (by) => resize(by, 0));
    onSizePress("long", (by) => resize(0, by));
    document
      .getElementById("docking-place-left")
      ?.addEventListener("click", () => shift(-1));
    document
      .getElementById("docking-place-right")
      ?.addEventListener("click", () => shift(1));

    // ── #62 P4: CONNECTION ASSEMBLY wiring ──────────────────────────────────
    const activeDoor = (): string | null => {
      const pane = document.getElementById("docking-control-pane");
      return pane ? ((pane as any).activeDoorId ?? null) : null;
    };

    document
      .getElementById("docking-add-flex")
      ?.addEventListener("click", () => {
        const doorId = activeDoor();
        const state = doorId ? this.doorState.get(doorId) : null;
        if (!doorId || !state || !this.canConstruct(doorId)) return;
        // ⚓ #163: a port door connects by docking only.
        const refusal = gangwayPartRefusal(this.doorHasPort(doorId));
        if (refusal) {
          this.showAssemblyNotice(doorId, refusal);
          return;
        }
        this.untouchedPrefills.delete(doorId); // deliberate edit — chain is intentional now
        if (!consumePart("flex")) {
          this.renderAssemblyStrip(doorId, "no FLEX parts — DEV menu › PARTS");
          return;
        }
        state.segments = [
          ...(state.segments ?? []),
          { kind: "flex", bendDeg: 0, stretch: 0 },
        ];
        this.renderAssemblyStrip(doorId);
        this.publishIfPaired(doorId);
      });

    document
      .getElementById("docking-add-ext")
      ?.addEventListener("click", () => {
        const doorId = activeDoor();
        const state = doorId ? this.doorState.get(doorId) : null;
        if (!doorId || !state || !this.canConstruct(doorId)) return;
        const refusal = gangwayPartRefusal(this.doorHasPort(doorId));
        if (refusal) {
          this.showAssemblyNotice(doorId, refusal);
          return;
        }
        this.untouchedPrefills.delete(doorId);
        if (!consumePart("ext")) {
          this.renderAssemblyStrip(
            doorId,
            "no EXTENSION parts — DEV menu › PARTS",
          );
          return;
        }
        state.segments = [
          ...(state.segments ?? []),
          { kind: "ext", bays: 4, skin: "solid" },
        ];
        this.renderAssemblyStrip(doorId);
        this.publishIfPaired(doorId);
      });

    document
      .getElementById("docking-clear-chain")
      ?.addEventListener("click", () => {
        const doorId = activeDoor();
        const state = doorId ? this.doorState.get(doorId) : null;
        if (!doorId || !state || !this.canConstruct(doorId)) return;
        // ⚓ A live dock's halves are not a working chain — UNDOCK releases
        // them. (CLEAR on a paired door would republish an EMPTY chain and
        // turn a round dock into a plain gangway.)
        if (state.pairedSuccessfully && isDockChain(state.segments)) {
          this.showAssemblyNotice(doorId, "Docked — use ⏏ UNDOCK above to release it.");
          return;
        }
        this.untouchedPrefills.delete(doorId);
        this.refundWorkingChain(state);
        state.segments = undefined;
        this.renderAssemblyStrip(doorId);
        this.publishIfPaired(doorId);
      });

    // ⚓ #163 +DOCK — the docking-adapter vestibule option. First press fits
    // THIS door's round port (a door fitting: shared, survives any dock);
    // second press stages the MATING half the connection will bring to the far
    // door — then START BUILDING for a new independent ship or station,
    // or pick a target and INITIATE. dockRules.nextDockStep decides.
    document
      .getElementById("docking-add-dock")
      ?.addEventListener("click", () => {
        const doorId = activeDoor();
        const state = doorId ? this.doorState.get(doorId) : null;
        if (!doorId || !state) return;
        if (!this.canConstruct(doorId)) {
          this.showAssemblyNotice(doorId, "No build rights on this door — a port can only be fitted by its owner.");
          return;
        }
        const step = nextDockStep({
          hasPort: this.doorHasPort(doorId),
          record: readDoor(doorId),
          staged: state.segments,
        });
        if (step.kind === "refuse") {
          this.showAssemblyNotice(doorId, step.reason);
          return;
        }
        // ⚓🚦 A new port takes the lowest gate number free in the station;
        // with every number taken it is not fitted (and no part is spent).
        // While the room's gates are not known (a flood hides some of its
        // ports from the gate read, or a port has no number yet) it is fitted
        // unnumbered (mayNumberNewPort), and numbered with the others once
        // somebody who may build is here and the read sees every port.
        const inUse = step.kind === "fit-port" ? readGatesInUse() : null;
        const free = inUse ? freeGateNumberHere(this.roomNow(), inUse.gates) : null;
        const gate = inUse && mayNumberNewPort(inUse) ? free : null;
        if (inUse && free === null) {
          this.showAssemblyNotice(doorId, `Every gate number (1–${MAX_GATE}) is taken in this station — remove a port first.`);
          return;
        }
        if (!consumePart("adapter")) {
          this.renderAssemblyStrip(doorId, "no ADAPTER parts — DEV menu › PARTS");
          return;
        }
        this.untouchedPrefills.delete(doorId);
        if (step.kind === "fit-port") {
          // SEED-FIRST is not needed here: writeDoorPolicy refuses a door the
          // layout does not know, and every door with a pane is known.
          writeDoorPolicy(doorId, {
            ...readDoorPolicy(doorId),
            adapter: true,
            ...(gate !== null ? { gate } : {}),
          });
        } else {
          state.segments = dockChain();
          state.dockMatePaid = true;
        }
        this.assemblyNotice = null;
        this.renderAssemblyStrip(doorId);
        this.renderDockRow(doorId);
        this.notifyDockChange();
      });

    // Chip interactions (delegated): cycle the main parameter, toggle skin,
    // or remove (with refund).
    document.getElementById("docking-chips")?.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(
        "[data-chip-action]",
      );
      if (!el) return;
      const doorId = activeDoor();
      const state = doorId ? this.doorState.get(doorId) : null;
      const i = Number(el.dataset.i);
      if (
        !doorId ||
        !state ||
        !state.segments ||
        !Number.isInteger(i) ||
        !state.segments[i]
      )
        return;
      if (!this.canConstruct(doorId)) return;
      // ⚓ Dock halves have their own chips (data-dock-chip) — never cycled,
      // skinned or refunded as gangway parts here.
      if (state.segments[i].kind === "dock") return;
      this.untouchedPrefills.delete(doorId);
      const seg = { ...state.segments[i] };
      const action = el.dataset.chipAction;
      if (action === "remove") {
        refundPart(seg.kind === "flex" ? "flex" : "ext");
        state.segments = state.segments.filter((_, k) => k !== i);
        if (state.segments.length === 0) state.segments = undefined;
      } else if (action === "cycle") {
        if (seg.kind === "flex") {
          const bends = [-45, -22.5, 0, 22.5, 45];
          const at = bends.indexOf(seg.bendDeg ?? 0);
          seg.bendDeg = bends[(at + 1 + bends.length) % bends.length];
        } else {
          const bays = [2, 4, 6, 8, 11];
          const at = bays.indexOf(seg.bays ?? 4);
          seg.bays = bays[(at + 1 + bays.length) % bays.length];
        }
        state.segments = state.segments.map((s, k) => (k === i ? seg : s));
      } else if (action === "skin" && seg.kind === "ext") {
        seg.skin = seg.skin === "solid" ? "ribbed" : "solid";
        state.segments = state.segments.map((s, k) => (k === i ? seg : s));
      }
      this.renderAssemblyStrip(doorId);
      this.publishIfPaired(doorId);
    });

    // ⚓ #163: the dock chips — ✕ on the PORT removes this door's half
    // (removeDockPort: refund; refused while docked or the route's port, and
    // it closes the remembered berth), ✕ on the MATING HALF unstages it
    // (refund).
    document.getElementById("docking-chips")?.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-dock-chip]");
      if (!el) return;
      const doorId = activeDoor();
      const state = doorId ? this.doorState.get(doorId) : null;
      if (!doorId || !state || !this.canConstruct(doorId)) return;
      if (this.dockOp(doorId)?.busy) return; // a dock/undock is running
      if (el.dataset.dockChip === "unstage-mate") {
        if (state.pairedSuccessfully || !isDockChain(state.segments)) return;
        this.refundWorkingChain(state);
        state.segments = undefined;
      } else if (el.dataset.dockChip === "remove-port") {
        const refusal = this.removeDockPort(doorId);
        if (refusal) {
          this.showAssemblyNotice(doorId, refusal);
          return;
        }
      }
      this.assemblyNotice = null;
      this.renderAssemblyStrip(doorId);
      this.renderDockRow(doorId);
      this.notifyDockChange();
    });

    // ⚓ #163 DOCK row actions (delegated — the row re-renders on every change).
    document.getElementById("docking-dock-row")?.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-dock-action]");
      if (!el) return;
      const doorId = activeDoor();
      if (!doorId) return;
      if (el.dataset.dockAction === "undock") void this.undockPort(doorId);
      else if (el.dataset.dockAction === "dock") void this.redockPort(doorId, { ask: true });
      else if (el.dataset.dockAction === "gate-down" || el.dataset.dockAction === "gate-up") {
        // ⚓🚦 The owner renumbers a gate by hand, stepping over numbers other
        // ports of the station use, so numbers stay unique and a station has
        // at most MAX_GATE ports listed. (A duplicate that arrives some other
        // way, such as two stations joined, is flagged in the row.) Owner
        // only: a public build door or a granted builder may fit ports, not
        // renumber gates.
        if (!this.isRoomOwner()) return;
        const policy = readDoorPolicy(doorId);
        if (!policy.adapter) return;
        const roomId = this.roomNow();
        // Not while a flood hides some of this room's ports from the gate
        // read: the step could land on a hidden port's number.
        const inUse = readGatesInUse();
        if (!inUse.complete) return;
        const own = inUse.gates;
        // A port fitted before gates existed gets the lowest free number first.
        if (policy.gate === undefined) {
          const first = freeGateNumberHere(roomId, own);
          if (first !== null) writeDoorPolicy(doorId, { ...policy, gate: first });
          return;
        }
        // The station is read as freeGateNumberHere reads it, so a room the
        // local atlas has let go still holds its numbers.
        const step = el.dataset.dockAction === "gate-up" ? 1 : -1;
        const gate = steppedGateNumberHere(roomId, own, doorId, policy.gate, step);
        if (gate === null) return; // nothing free that way
        writeDoorPolicy(doorId, { ...policy, gate });
      } else if (el.dataset.dockAction === "gate-access") {
        // ⚓🚦 The owner decides who may dock here: OPEN → BY PERMISSION
        // (captains granted at this door, and ships cleared to dock at it) →
        // RESERVED (the ship docked here now, when there is one) → CLOSED →
        // OPEN. Owner only, like renumbering.
        if (!this.isRoomOwner()) return;
        const policy = readDoorPolicy(doorId);
        if (!policy.adapter) return;
        const port = classifyDockPort(readDoor(doorId));
        const dockedShip = port.kind === "docked" ? port.roomId : "";
        const order: GateAccess[] = ["open", "pass", "reserved", "closed"];
        let next = order[(order.indexOf(policy.gateAccess ?? "open") + 1) % order.length];
        if (next === "reserved" && !dockedShip) next = "closed";
        const { gateAccess: _a, reservedFor: _r, ...rest } = policy;
        writeDoorPolicy(doorId, {
          ...rest,
          ...(next === "open" ? {} : { gateAccess: next }),
          ...(next === "reserved" ? { reservedFor: dockedShip } : {}),
        });
      } else if (el.dataset.dockAction === "gate-auto-ferry") {
        // 🚏🤖 The owner lets this gate dock scheduled ferries with nobody
        // aboard (gateKeeper.ts): ON ⇄ OFF. Owner only, like the access.
        if (!this.isRoomOwner()) return;
        const policy = readDoorPolicy(doorId);
        if (!policy.adapter) return;
        const { autoFerry: _f, ...rest } = policy;
        writeDoorPolicy(doorId, policy.autoFerry ? rest : { ...rest, autoFerry: true });
      } else if (el.dataset.dockAction === "shore-power") {
        // ⚡ The owner joins this dock's power to the ship's, or cuts it off
        // (stationPower.ts): ON ⇄ OFF. Owner only, like the access.
        if (!this.isRoomOwner()) return;
        writeShorePower(doorId, readDoorPolicy(doorId).shoreOff === true);
      } else if (el.dataset.dockAction === "auto-refuel") {
        // ⛽ The owner has ships of theirs fill up at this dock by themselves
        // (autoRefuel.ts): OFF ⇄ ON. Owner only, like the access.
        if (!this.isRoomOwner()) return;
        writeAutoRefuel(doorId, readDoorPolicy(doorId).refuel !== true);
      } else if (el.dataset.dockAction === "ask") {
        // 🛂 The owner answers a ship that asks for this gate, or takes a
        // clearance back (dockAsks.ts). Owner only, like the access.
        if (!this.isRoomOwner()) return;
        const act = el.dataset.ask as AskAct;
        if (act in ASK_ACT_ANSWER) answerDockAsk(doorId, el.dataset.ship ?? "", ASK_ACT_ANSWER[act]);
      }
    });

    (
      document.getElementById("docking-far-door") as HTMLSelectElement | null
    )?.addEventListener("change", (e) => {
      const doorId = activeDoor();
      const state = doorId ? this.doorState.get(doorId) : null;
      if (!doorId || !state || !this.canConstruct(doorId)) return;
      const v = (e.target as HTMLSelectElement).value;
      // Any real door id from the per-target options ('' = auto). The old
      // four-name filter silently discarded a free `d:` selection to auto —
      // exactly the class of cardinal gate this rename exists to end.
      state.farDoor = v || undefined;
      // 🧭 The stashed farWall/farLateral described the PREVIOUS far door —
      // clearing them makes farWallFor re-resolve from the atlas for the new
      // one instead of republishing a confidently wrong wall to every client.
      state.farWall = undefined;
      state.farLateral = undefined;
      this.publishIfPaired(doorId);
    });

    document
      .getElementById("docking-far-yaw")
      ?.addEventListener("click", () => {
        const doorId = activeDoor();
        const state = doorId ? this.doorState.get(doorId) : null;
        if (!doorId || !state || !this.canConstruct(doorId)) return;
        // Cycle — → 0 → 45 → —
        state.farYawDeg =
          state.farYawDeg === undefined
            ? 0
            : state.farYawDeg === 0
              ? 45
              : undefined;
        this.renderAssemblyStrip(doorId);
        this.publishIfPaired(doorId);
      });

    // 🗺️ Known-modules picker → fills the address input (repopulated on
    // every pane open by renderKnownModules).
    document
      .getElementById("docking-known-modules")
      ?.addEventListener("change", (e) => {
        const sel = e.target as HTMLSelectElement;
        const addrInput = document.getElementById(
          "docking-addr-input",
        ) as HTMLInputElement | null;
        if (sel.value && addrInput) {
          addrInput.value = sel.value;
          addrInput.style.borderColor = "rgba(0,230,118,0.7)";
          setTimeout(() => {
            addrInput.style.borderColor = "";
          }, 1600);
        }
        sel.selectedIndex = 0; // reads as a menu, not a state
      });

    // ── #67 D1/D1b: DOOR POLICY actions (delegated) ─────────────────────────
    document
      .getElementById("docking-policy-body")
      ?.addEventListener("click", (e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>(
          "[data-policy-action]",
        );
        if (!el) return;
        const doorId = activeDoor();
        if (!doorId) return;
        const action = el.dataset.policyAction;
        const pub = el.dataset.pub ?? "";
        if (action === "req-build") {
          // Any player may ASK (that is the point) — their own client writes it.
          writeDoorRequest(doorId, getIdentityPub(), getPlayerName());
        } else if (action === "detach-berth") {
          // #67 D2: EITHER side casts off a transient berth — no owner ceremony.
          // The doc delete reconciles to every client (projection torn down,
          // door re-locked) through the normal doors-doc path.
          // 🚚 Not while a station move holds it, by the moves its far room
          // knows too: a berth carries its ship between planets as a dock
          // does (undockPort). And a tombstone, as an UNDOCK leaves,
          // recording where its station let go of the ship
          // (detachLegacyBerth, shipArrival.detachBerth).
          void this.detachLegacyBerth(doorId);
        } else if (!this.isRoomOwner()) {
          return; // every action below is owner-only (UI gate, dev-phase posture)
        } else if (action === "cycle-passage") {
          // 🚪↦ Four states: PUBLIC (two-way) → IN ONLY → OUT ONLY → OWNER → …
          const p = readDoorPolicy(doorId);
          const next: DoorPolicyRecord = { ...p };
          if (p.passage === "owner") {
            next.passage = "public";
            delete next.oneWay;
          } else if (!p.oneWay) {
            next.oneWay = "in";
          } else if (p.oneWay === "in") {
            next.oneWay = "out";
          } else {
            next.passage = "owner";
            delete next.oneWay;
          }
          writeDoorPolicy(doorId, next);
        } else if (action === "cycle-construction") {
          const p = readDoorPolicy(doorId);
          const next: Record<ConstructionMode, ConstructionMode> = {
            owner: "request",
            request: "public",
            public: "owner",
          };
          writeDoorPolicy(doorId, { ...p, construction: next[p.construction] });
        } else if (action === "slide-neg" || action === "slide-pos") {
          // 🧱 Slide the door one grid cell along its wall. Owner-only (this
          // branch), UNPAIRED-only (plan §6.2 — live chains never re-solve).
          // 🚪 #18: EVERY door, one write path — the record. The cardinal-only
          // gate existed because this control drove the retired floorPlan
          // slide store; with the record the sole position, the free-door
          // keypad finally gets the nudge buttons too.
          // (Nor one the robots' work holds.)
          const st2 = this.doorState.get(doorId);
          if (st2?.pairedSuccessfully || doorHeldBy(doorId)) return;
          seedDoorLayoutDefaults(); // seed-first — same rule as every door edit
          const rec = readAllDoorLayout().get(doorId);
          if (!rec) return; // door vanished under the open pane
          const wallLimit = doorLateralLimitForWall(rec.wall);
          const stepped = Math.max(
            -wallLimit,
            Math.min(
              wallLimit,
              Math.round(rec.lateral) + (action === "slide-pos" ? 1 : -1),
            ),
          );
          // Same gate the drag editor's drop uses (fold review F1): without
          // it a couple of nudges could park a door inside a wall-mate's
          // opening, a window cut or a furniture band, persisting an overlap
          // the editor would have refused — the drag and the slider must
          // agree on what a legal spot is.
          if (!validateDoorPlacement(rec.wall, stepped, doorId).ok) return;
          writeDoorLayout({ ...rec, lateral: stepped, placed: true });
          // The record is the sole position — clear legacy slide residue, or
          // the read-boundary fold re-adds the old drag on top (door jump).
          clearDoorSlide(doorId);
        } else if (action === "undock-module") {
          // ⏏ Owner removes a PERMANENT docked module (transient berths have
          // their own DETACH row above the owner gate). Two-click arm/confirm.
          // The doc delete reconciles everywhere through the normal doors-doc
          // path (clearRemotePairing): projection torn down, door re-locked.
          // The module's room doc survives on the node — re-dock its address
          // to get it back.
          const stu = this.doorState.get(doorId);
          if (!stu?.pairedSuccessfully || stu.transient || this.comingApart(doorId)) return;
          if (this.undockArmed.get(doorId) === stu.connectedRoomAddress) {
            this.undockArmed.delete(doorId);
            // ⏏ #91: TOMBSTONE, not delete — the far room's mirror record still
            // points here and would re-pair this door on the next walk-through
            // back, silently undoing the undock. It names the retired module so
            // it refuses only that one. See writeDoorTombstone.
            writeDoorTombstone(doorId, stu.connectedRoomAddress);
          } else {
            // arm FOR this pairing — a different armed address is stale
            this.undockArmed.set(doorId, stu.connectedRoomAddress);
          }
        } else if (action === "accept-req" && pub) {
          writeDoorGrant(doorId, pub, el.dataset.name ?? "Unknown-Clone");
        } else if (action === "deny-req" && pub) {
          removeDoorRequest(doorId, pub);
        } else if (action === "revoke-grant" && pub) {
          removeDoorGrant(doorId, pub);
        }
        this.renderPolicySection(doorId);
        if (isCardinalDoorId(doorId)) this.renderAssemblyStrip(doorId); // a grant/mode change may unlock the strip
      });
  }

  /** #67 D1/D1b: paint the DOOR POLICY section (policy cycles for the owner;
   *  summary + request flow for guests; live request/grant lists). */
  private renderPolicySection(doorId: string): void {
    const body = document.getElementById("docking-policy-body");
    if (!body) return;
    const policy = readDoorPolicy(doorId);
    const owner = this.isRoomOwner();
    const myPub = getIdentityPub();
    const pill = `display:inline-block; padding:2px 8px; border-radius:6px; font-size:9px; font-weight:700; cursor:pointer; background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); color:#f0c060;`;
    const row = `display:flex; align-items:center; justify-content:space-between; gap:8px;`;
    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

    // #67 D2: a live transient berth shows a DETACH row to EVERYONE — either
    // side may cast off a guest ship without owner ceremony.
    // ⚓ #163: only a LEGACY berth (a transient gangway from before docks were
    // round) — a dock has its own DOCK row with UNDOCK at the top of the pane.
    const st = this.doorState.get(doorId);
    const apart = this.comingApart(doorId) !== null; // 🔧 its module stays until that is over
    const berth = !!st?.pairedSuccessfully && !!st.transient && !isDockChain(st.segments) && !apart;
    const held = berth && this.heldByMove(doorId);
    // 🚚 A DETACH asking the berth's far room, or what it answered.
    const op = berth ? this.dockOp(doorId) : undefined;
    const detachNote = op?.note
      ? `<div style="font-size:9px; color:${op.busy ? "#ffb300" : op.tone === "bad" ? "#ff8a80" : "#80d8ff"};">${op.busy ? "⏳ " : ""}${esc(op.note)}</div>`
      : "";
    const detachRow = berth
      ? held
        ? `<div style="${row}"><span style="color:#80d8ff;">⛴ TRANSIENT BERTH · ship docked — ${esc(this.moveHoldNote("berth"))}</span></div>`
        : `<div style="${row}"><span style="color:#80d8ff;">⛴ TRANSIENT BERTH · ship docked</span>
           <button type="button" data-policy-action="detach-berth" ${op?.busy ? "disabled" : ""} style="${pill} background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;">⏏ DETACH</button></div>${detachNote}`
      : "";

    // ⏏ Owner-only UNDOCK for a PERMANENT docked module (the transient berth
    // has its own everyone-visible DETACH row above). Destructive → two-click
    // arm/confirm. The module's room doc survives on the node; re-docking its
    // address restores it.
    // The arm is only live while the SAME permanent pairing it was set for
    // still exists — drop it the moment the pairing is removed, turns
    // transient, or swaps to a different module under the open pane.
    if (
      this.undockArmed.has(doorId) &&
      (!st?.pairedSuccessfully ||
        st.transient ||
        this.undockArmed.get(doorId) !== st.connectedRoomAddress)
    ) {
      this.undockArmed.delete(doorId);
    }
    const undockArmed = this.undockArmed.has(doorId);
    const undockRow =
      st?.pairedSuccessfully && !st.transient && !apart
        ? `<div style="${row}"><span style="color:${undockArmed ? "#ff8a80" : "rgba(212,168,75,0.7)"};">${
            undockArmed
              ? "⚠ REALLY UNDOCK? Module detaches from the station (its data survives — re-dock the address to restore)"
              : `🧩 DOCKED MODULE <span style="color:rgba(212,168,75,0.4);" title="${esc(st.connectedRoomAddress)}">· ${esc(st.connectedRoomAddress.slice(0, 10))}…</span>`
          }</span>
           <button type="button" data-policy-action="undock-module" style="${pill} background:rgba(255,23,68,${undockArmed ? "0.25" : "0.10"}); border-color:rgba(255,23,68,${undockArmed ? "0.7" : "0.35"}); color:#ff8a80;">${undockArmed ? "⏏ CONFIRM" : "⏏ UNDOCK"}</button></div>`
        : "";

    // 🚪 #18: POSITION nudges for EVERY door — the last cardinal-gated
    // control. The readout is the record's along-wall centre.
    const inWork = !!doorHeldBy(doorId);
    const fixed = st?.pairedSuccessfully === true || inWork;
    const positionRow = `<div style="${row}"><span>🧱 POSITION <span style="color:rgba(212,168,75,0.4);">· slide along wall${st?.pairedSuccessfully ? " — unpair first" : inWork ? " — not while the robots are at it" : ""}</span></span>
          <span style="flex-shrink:0; display:flex; gap:4px; align-items:center;">
            <button type="button" data-policy-action="slide-neg" ${fixed ? "disabled" : ""} style="${pill}">◀</button>
            <span style="font-size:9px; color:rgba(212,168,75,0.6); min-width:34px; text-align:center;">${(() => {
              const recs = readAllDoorLayout();
              const l = (recs.size ? recs : defaultDoorLayoutRecords()).get(doorId)?.lateral ?? 0;
              return l === 0 ? "CENTRE" : `${l > 0 ? "+" : ""}${l.toFixed(1)}m`;
            })()}</span>
            <button type="button" data-policy-action="slide-pos" ${fixed ? "disabled" : ""} style="${pill}">▶</button>
          </span></div>`;
    // ⚓ #163: the docking adapter moved OUT of this collapsed section — it is a
    // vestibule now, fitted with +DOCK in the connection assembly (its chip ✕
    // removes it) and docked/undocked from the DOCK row at the top of the pane.
    // Same per-door `adapter` flag, so every port installed from here before
    // is simply a port.

    if (owner) {
      const requests = readDoorRequests(doorId);
      const grants = readDoorGrants(doorId);
      const reqRows = requests
        .map(
          (r) => `
        <div style="${row}">
          <span style="color:#ffb300; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="key ${esc(r.requesterPub)}">⚠ ${esc(r.requesterName)} <span style="color:rgba(212,168,75,0.4);">${esc(r.requesterPub.slice(0, 8))}</span></span>
          <span style="flex-shrink:0; display:flex; gap:4px;">
            <button type="button" data-policy-action="accept-req" data-pub="${esc(r.requesterPub)}" data-name="${esc(r.requesterName)}" style="${pill} background:rgba(0,230,118,0.15); border-color:rgba(0,230,118,0.4); color:#00e676;">ACCEPT</button>
            <button type="button" data-policy-action="deny-req" data-pub="${esc(r.requesterPub)}" style="${pill} background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;">DENY</button>
          </span>
        </div>`,
        )
        .join("");
      const grantRows = grants
        .map(
          (g) => `
        <div style="${row}">
          <span style="color:#00e676; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="key ${esc(g.pub)}">✔ ${esc(g.name)} <span style="color:rgba(212,168,75,0.4);">${esc(g.pub.slice(0, 8))}</span></span>
          <button type="button" data-policy-action="revoke-grant" data-pub="${esc(g.pub)}" style="${pill} background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;">REVOKE</button>
        </div>`,
        )
        .join("");
      // 🔑 PASSAGE is the room's ACCESS control, and this panel is where it
      // lives (owner ruling). It does two things at once and the label now says
      // so: it decides who may WALK THROUGH (canPass), and — because a room is
      // reachable exactly when some door admits strangers — whether the room's
      // dial-in SEED is published to the station at all. Setting every door to
      // OWNER makes the module unlisted. It never hides the module's OUTSIDE:
      // size, position and connections gossip unconditionally, by design.
      const anyPublic = [...readAllDoorLayout().keys()]
        .some((id) => readDoorPolicy(id).passage === "public");
      const reachNote = anyPublic
        ? `<div style="font-size:9px; color:rgba(212,168,75,0.45); line-height:1.35; margin:-2px 0 2px;">🔑 A public door publishes this room's dial-in address. Its outside — size, position, connections — is visible to everyone either way.</div>`
        : `<div style="font-size:9px; color:#80d8ff; line-height:1.35; margin:-2px 0 2px;">🔒 UNLISTED — no door admits strangers, so this room's address is not published. Its outside stays visible; only entry is closed.</div>`;
      body.innerHTML = `
        <div style="${row}"><span>PASSAGE <span style="color:rgba(212,168,75,0.4);">· who may walk through${policy.oneWay ? " · one-way for guests" : ""}</span></span>
          <button type="button" data-policy-action="cycle-passage" style="${pill}">${passageLabel(policy)}</button></div>
        ${reachNote}
        <div style="${row}"><span>CONSTRUCTION <span style="color:rgba(212,168,75,0.4);">· dock/build</span></span>
          <button type="button" data-policy-action="cycle-construction" style="${pill}">${policy.construction.toUpperCase()}</button></div>
        ${positionRow}
        ${undockRow}
        ${detachRow}
        ${requests.length ? `<div style="font-size:9px; font-weight:800; color:rgba(255,179,0,0.7); letter-spacing:1px; margin-top:2px;">RIGHTS REQUESTS</div>${reqRows}` : ""}
        ${grants.length ? `<div style="font-size:9px; font-weight:800; color:rgba(0,230,118,0.6); letter-spacing:1px; margin-top:2px;">STANDING GRANTS</div>${grantRows}` : ""}
      `;
    } else {
      const granted = hasDoorGrant(doorId, myPub);
      const requested = hasDoorRequest(doorId, myPub);
      const buildLine =
        policy.construction === "public"
          ? '<span style="color:#00e676;">BUILD: PUBLIC</span>'
          : policy.construction === "request"
            ? granted
              ? '<span style="color:#00e676;">✔ BUILD RIGHTS GRANTED</span>'
              : requested
                ? '<span style="color:#ffb300;">⏳ RIGHTS REQUESTED — awaiting the owner</span>'
                : `<button type="button" data-policy-action="req-build" style="${pill} background:rgba(255,179,0,0.12); border-color:rgba(255,179,0,0.4); color:#ffb300;">🙋 REQUEST BUILD RIGHTS</button>`
            : '<span style="color:rgba(212,168,75,0.55);">BUILD: OWNER ONLY</span>';
      body.innerHTML = `
        <div style="${row}"><span>PASSAGE: ${passageLabel(policy)}</span>${buildLine}</div>
        ${
          // ⚓ #163: any door (the cardinal-only gate here was a leftover) —
          // a port is a berth any visitor may dock a ship at, from the ship.
          policy.adapter && !this.canConstruct(doorId)
            ? `<div style="color:#f2efe6;">⚓ DOCK PORT — dock your ship here from its own helm (DOCKING on its flight computer), or from its own dock port's panel</div>`
            : ""
        }
        ${detachRow}
      `;
    }
  }

  /**
   * 🧭 Fill the FAR select with the TARGET module's real doors, numbered with
   * the same perimeter rule every other surface speaks. Target = the address
   * box (pre-INITIATE) or the live pairing. A module the atlas has no door
   * geometry for offers only "auto" — which is never wrong: the mirror names
   * the actual arrival door on the first walk-through.
   */
  private renderFarDoorOptions(doorId: string): void {
    const farSel = document.getElementById(
      "docking-far-door",
    ) as HTMLSelectElement | null;
    if (!farSel) return;
    const st = this.doorState.get(doorId);
    const addr =
      (document.getElementById("docking-addr-input") as HTMLInputElement | null)
        ?.value || st?.connectedRoomAddress || "";
    const rid = addr ? roomIdFromSeed(addr) : "";
    const doors = rid ? readAtlas()[rid]?.doors ?? {} : {};
    const currentId =
      (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? "";
    // 🚪 ONE VESTIBULE PER DOOR: the atlas lists a far room's doors BECAUSE
    // they are paired (that is how it learns them), so every entry here is an
    // occupied berth unless it is THIS door's own existing connection (being
    // re-initiated) — another door of this room is a second vestibule too
    // (review, round 3). That reciprocity is decided from THIS door's own
    // live record — paired to that room, naming that door by id or by wall +
    // lateral — never from the peer record's farDoor, which may be a stale
    // compass guess that happens to name the open door (review, round 9).
    // Offered greyed-out and unselectable, never as a target — this list used
    // to be exactly the set of doors that must not take a second vestibule.
    const ownRec = readDoor(doorId); // ⚓ #163: uncapped, like every named-door read
    const ownTarget =
      ownRec?.paired && ownRec.connectedRoomAddress
        ? roomIdFromSeed(ownRec.connectedRoomAddress)
        : "";
    const reciprocal = (id: string, d: { wall?: DoorWall; lateral?: number } | undefined): boolean =>
      !!ownRec?.paired &&
      ownTarget === rid &&
      (ownRec.farDoor === id ||
        (!!ownRec.farWall &&
          ownRec.farWall === d?.wall &&
          Math.abs((ownRec.farLateral ?? 0) - (d?.lateral ?? 0)) < MIN_DOOR_GAP));
    const entries = Object.entries(doors).map(([id, d]) => ({
      id, wall: d?.wall, lateral: d?.lateral,
      inUse: !!d?.targetRoomId && !(d.targetRoomId === currentId && reciprocal(id, d)),
    }));
    const ordinals = doorOrdinals(entries);
    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    const prev = farSel.value;
    farSel.innerHTML =
      `<option value="">auto</option>` +
      entries
        .sort((a, b) => (ordinals.get(a.id) ?? 9) - (ordinals.get(b.id) ?? 9))
        .map((e) =>
          `<option value="${esc(e.id)}"${e.inUse ? " disabled" : ""}>DOOR ${ordinals.get(e.id)}${e.inUse ? " · in use" : ""}</option>`)
        .join("");
    // Keep the current selection when it survives the repopulation; a farDoor
    // naming a door the atlas does not list yet degrades to auto IN THE UI
    // while the state keeps the precise id (the mirror wrote it). A selection
    // that turned out to be in use degrades to auto too.
    farSel.value = prev;
    if (farSel.value !== prev || entries.find((e) => e.id === prev)?.inUse)
      farSel.value = "";
  }

  /** #67: re-paint policy + assembly for the OPEN pane (doc-change refresh —
   *  a grant landing while a guest stares at the keypad unlocks it live). */
  public refreshPolicyUI(): void {
    // ⚓ The helm's docking computer listens too — a port fitted, a dock made
    // or released anywhere in the room repaints it, pane open or not.
    this.notifyDockChange();
    const pane = document.getElementById("docking-control-pane");
    if (!pane || pane.style.display === "none") return;
    const doorId = (pane as any).activeDoorId as string | null;
    if (!doorId) return;
    this.renderPolicySection(doorId);
    // ⚓ Every door, not just cardinals: the strip shows a door's PORT, which a
    // policy change (a port fitted from another client) can add or remove.
    this.renderAssemblyStrip(doorId);
    this.renderDockRow(doorId);
    this.showHose();
    this.renderBuild(doorId);
  }

  /** #62 P4: paint the assembly strip from the door's working chain. */
  private renderAssemblyStrip(doorId: string, note?: string): void {
    const state = this.doorState.get(doorId);
    const chips = document.getElementById("docking-chips");
    const partsNote = document.getElementById("docking-parts-note");
    const farSel = document.getElementById(
      "docking-far-door",
    ) as HTMLSelectElement | null;
    const yawBtn = document.getElementById("docking-far-yaw");
    if (!state || !chips) return;
    const segs = state.segments ?? [];
    // 🛰️ Hull-space honesty (the other direction of hull.ts's mount check):
    // warn when THIS chain's fold sweeps through mounted exterior equipment.
    const chainClash = (() => {
      if (segs.length === 0) return null;
      for (const cb of this.chainBoxesFor(doorId)) {
        for (const it of exteriorItemBoxes()) {
          if (
            cb.x0 < it.box.x1 &&
            cb.x1 > it.box.x0 &&
            cb.z0 < it.box.z1 &&
            cb.z1 > it.box.z0
          ) {
            return it.id;
          }
        }
      }
      return null;
    })();
    // 🛰️ #28 S2: warn when the module this chain would project lands ON an
    // existing station module (a footprint overlap with a DIFFERENT, farther
    // module — the connect target within 4.5 m is excluded). Advisory here;
    // the docking BLOCK arrives with the free-door editor (S6).
    const moduleClash = (() => {
      if (segs.length === 0) return null;
      const currentId =
        (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? "";
      if (!currentId) return null;
      const hit = moduleOverlapAt(currentId, this.moduleAt(doorId, state));
      return hit ? hit.name : null;
    })();
    const escName = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    // ⚓ #163: a door wearing a dock port shows the ADAPTER, not a chain: the
    // port chip (this door's half) and the mating half — staged, or mated
    // with the far door's when docked. White, like the adapter itself.
    const dockChip = (text: string, action?: string, title?: string) => `
            <span style="display:inline-flex; align-items:center; gap:4px; background:rgba(242,239,230,0.10); border:1px solid rgba(242,239,230,0.45); border-radius:10px; padding:2px 8px; font-size:9px; font-weight:700; color:#f2efe6;"${title ? ` title="${escName(title)}"` : ""}>
              ⚓ ${text}
              ${action ? `<button type="button" data-dock-chip="${action}" title="Remove (refunds the part)" style="background:none; border:none; color:#ff8a80; font-size:9px; cursor:pointer; padding:0 1px;">✕</button>` : ""}
            </span>`;
    const hasPort = this.doorHasPort(doorId);
    // 🚏 The running route's ship port stays on (removeDockPort refuses it).
    const portLocked = hasPort && this.routePortLocked(doorId);
    const docked = state.pairedSuccessfully && isDockChain(segs);
    const mateStaged = !state.pairedSuccessfully && isDockChain(segs);
    const mayEdit = this.canConstruct(doorId);
    const notice =
      this.assemblyNotice?.doorId === doorId
        ? `<div style="font-size:9px; color:#FFB300; margin-top:4px;">⚠ ${escName(this.assemblyNotice.text)}</div>`
        : "";
    const warnings =
      (chainClash
        ? `<div style="font-size:9px; color:#FFB300; margin-top:4px;">⚠ chain sweeps through mounted equipment (${chainClash}) — bend around it or move the mount</div>`
        : "") +
      (moduleClash
        ? `<div style="font-size:9px; color:#FF7043; margin-top:4px;">⛔ would overlap <b>${escName(moduleClash)}</b> — this module can't dock here; re-route the chain</div>`
        : "");
    if (hasPort || mateStaged) {
      chips.innerHTML =
        dockChip(
          "PORT · this door",
          mayEdit && !docked && !portLocked ? "remove-port" : undefined,
          docked
            ? "UNDOCK before removing the port"
            : portLocked
              ? `This door's half of the docking adapter. It stays: ${ROUTE_PORT_REFUSAL}`
              : "This door's half of the docking adapter",
        ) +
        (docked
          ? dockChip("MATED · far door's half", undefined, "Both halves locked together — UNDOCK releases them")
          : mateStaged
            ? dockChip("MATING HALF · far door", mayEdit ? "unstage-mate" : undefined, "The half this dock brings to the far door")
            : `<span style="font-size:9px; color:rgba(242,239,230,0.45);">${
                mayEdit
                  ? "+DOCK again adds the other half — then START BUILDING, or INITIATE to a module with a port"
                  : "a ship docks here with its own half — INITIATE below"
              }</span>`) +
        warnings +
        notice;
    } else chips.innerHTML =
      (segs.length === 0
        ? `<span style="font-size:9px; color:rgba(212,168,75,0.35);">no chain — a plain pairing uses the straight gangway · +DOCK fits a round docking port</span>`
        : segs
            .map((s, i) => {
              const label =
                s.kind === "flex"
                  ? `FLEX ${(s.bendDeg ?? 0) > 0 ? "+" : ""}${s.bendDeg ?? 0}°`
                  : `EXT ×${s.bays ?? 4}`;
              const skinBtn =
                s.kind === "ext"
                  ? `<button type="button" data-chip-action="skin" data-i="${i}" title="Toggle skin" style="background:none; border:none; color:rgba(212,168,75,0.7); font-size:8px; cursor:pointer; padding:0 2px;">${s.skin === "solid" ? "SOLID" : "RIBBED"}</button>`
                  : "";
              return `
            <span style="display:inline-flex; align-items:center; gap:4px; background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); border-radius:10px; padding:2px 8px; font-size:9px; font-weight:700;">
              <button type="button" data-chip-action="cycle" data-i="${i}" title="Click to cycle ${s.kind === "flex" ? "bend" : "length"}" style="background:none; border:none; color:#f0c060; font-size:9px; font-weight:700; cursor:pointer; padding:0;">${label}</button>
              ${skinBtn}
              <button type="button" data-chip-action="remove" data-i="${i}" title="Remove (refunds the part)" style="background:none; border:none; color:#ff8a80; font-size:9px; cursor:pointer; padding:0 1px;">✕</button>
            </span>`;
            })
            .join("") + warnings) + notice;
    if (partsNote) {
      partsNote.textContent =
        note ??
        (this.canConstruct(doorId)
          ? `· stock F×${partsCount("flex")} E×${partsCount("ext")} A×${partsCount("adapter")}`
          : readDoorPolicy(doorId).construction === "request"
            ? "· no build rights — REQUEST below"
            : "· owner only on this port");
    }
    this.renderFarDoorOptions(doorId);
    // Restore the state's far door onto the select only when its option is
    // there AND enabled: a programmatic assignment selects a DISABLED option
    // just as happily, which showed an in-use door as chosen after the
    // options had marked it so (review, round 5). Otherwise the UI reads auto
    // while the state keeps its precise id (the mirror may have written it).
    if (farSel) {
      const opt = state.farDoor
        ? [...farSel.options].find((o) => o.value === state.farDoor)
        : undefined;
      farSel.value = opt && !opt.disabled ? state.farDoor! : "";
    }
    if (yawBtn)
      yawBtn.textContent = `YAW ${state.farYawDeg === undefined ? "—" : state.farYawDeg}`;
    // ⚓ A port door connects by docking: the gangway parts dim (a click
    // still explains why), and +DOCK says what its next press does.
    for (const id of ["docking-add-flex", "docking-add-ext"]) {
      const b = document.getElementById(id);
      if (!b) continue;
      b.style.opacity = hasPort ? "0.35" : "1";
      b.title = hasPort ? (gangwayPartRefusal(true) ?? "") : "";
    }
    const dockBtn = document.getElementById("docking-add-dock");
    if (dockBtn) {
      const step = nextDockStep({
        hasPort,
        record: readDoor(doorId),
        staged: state.segments,
      });
      dockBtn.style.opacity = step.kind === "refuse" || !mayEdit ? "0.35" : "1";
      dockBtn.title =
        step.kind === "fit-port"
          ? "Fit this door's half of a docking adapter — a round port (1 ADAPTER part)"
          : step.kind === "stage-mate"
            ? "Add the OTHER half — the one the module on the far side will wear (1 ADAPTER part)"
            : step.reason;
    }
    // 🧲 Every chain edit re-tests whether the far end now reaches a known
    // module — the connect prompt appears/disappears as you build.
    this.detectChainContact(doorId);
    // …and carries the placement ghost with it: the ghost sits at the chain's
    // END, so every +FLEX/+EXT/chip edit moves where the module would land.
    if (this.provisionGhost) this.updateProvisionGhost(doorId);
  }

  // ── 🏗️ The robots' work at a door (moduleBuild.ts) ──────────────────────────

  /** A START BUILDING is waiting for the node to mint its module. */
  private startingBuild = false;
  /** The job whose CANCEL was pressed once, or the module whose TAKE APART
   *  was: the next press does it. */
  private pressedOnce: string | null = null;
  /** Why what a finished job was for can't happen yet, by job id. */
  private endBlockers = new Map<string, string>();
  /** ↔️ This module's own length, on any of its doors' panels. */
  private readonly ownLength = new LengthSection({
    roomId: () => this.roomNow(),
    doorId: () => this.openPaneDoor(),
    refusal: () => this.moduleRefusal(),
    onPick: () => this.redrawGhost(),
    repaint: () => this.refreshPolicyUI(),
  });
  private readonly outsideDeps = {
    roomId: () => this.roomNow(),
    onPick: () => this.redrawGhost(),
    repaint: () => {
      const doorId = this.openPaneDoor();
      if (doorId) this.renderBuild(doorId);
    },
  };
  /** 🛢️ The fuel tanks on its outside, on the same panels… */
  private readonly ownTanks = new TankSection({
    ...this.outsideDeps,
    refusal: (change) => this.tankRefusal(change) ?? takenApartFrom(this.roomNow()),
  });
  /** ☀️ …and the solar panels. No ship flies on those, so no route minds. */
  private readonly ownPanels = new PanelSection({
    ...this.outsideDeps,
    refusal: () => this.moduleRefusal() ?? takenApartFrom(this.roomNow()),
  });
  /** main.ts forgets a module it minted whose build could not be started. */
  private forgetModuleCallback: ((roomId: string) => void) | null = null;

  public onForgetModule(cb: (roomId: string) => void): void {
    this.forgetModuleCallback = cb;
  }

  /** main.ts takes a module that came apart here off the player's list. */
  private takenApartCallback: ((roomId: string) => void) | null = null;

  public onTakenApart(cb: (roomId: string) => void): void {
    this.takenApartCallback = cb;
  }

  private redrawGhost(): void {
    const doorId = this.openPaneDoor();
    if (doorId) this.updateProvisionGhost(doorId);
  }

  /** The door whose panel is open, or null. */
  public openPaneDoor(): string | null {
    const pane = document.getElementById("docking-control-pane");
    if (!pane || pane.style.display === "none") return null;
    return (pane as unknown as { activeDoorId?: string }).activeDoorId ?? null;
  }

  /** What else stands where a module built at this door would, or null: a
   *  module of the station, another one this room is building, what this one
   *  is getting longer by, a fuel tank or a solar panel. */
  private buildClash(b: BuildSite): string | null {
    const here = moduleOnDoor(b.doorId, b.pairing, b.dims);
    const joined = moduleOverlapAt(this.roomNow(), here, { joining: b.roomId });
    if (joined) return joined.name;
    for (const other of doorsBuilding().values()) {
      if (other.kind === "new" && other.roomId !== b.roomId && modulesOverlap(here, moduleOnDoor(other.doorId, other.pairing, other.dims))) {
        return `${other.name}, which is being built`;
      }
    }
    const own = lengthBuild()?.record;
    if (own?.kind === "longer" && modulesOverlap(here, changedModule(own))) return "this module, which is being made longer";
    return fittingInWay(this.roomNow(), here);
  }

  /** Why no module can be built at this door over this connection, or null.
   *  `port`: the connection is a dock, for a door that wears a port. */
  private buildRefusal(site: Omit<BuildSite, "roomId">, port: boolean): string | null {
    const { doorId } = site;
    if (!this.doorObjects.has(doorId)) return "Can't build here — this door is gone.";
    const flight = pairingAllowedByFlight(readResolvedFlight());
    if (!flight.ok) return `This module is ${flight.status.toUpperCase()} — nothing can be built on it until the flight is over.`;
    if (!this.canConstruct(doorId)) return "No construction rights on this port — ask the owner (REQUEST BUILD RIGHTS below).";
    if (readDoor(doorId)?.paired) return "This door already has a vestibule — UNDOCK it before building here.";
    const busy = doorBusy(doorId);
    if (busy) return busy;
    if (this.doorHasPort(doorId) !== port) return `Can't build here — this door's docking port was ${port ? "taken off" : "fitted"} just now.`;
    if (this.routePortLocked(doorId)) return `Can't build here — ${ROUTE_PORT_REFUSAL}.`;
    const clash = this.buildClash({ ...site, roomId: "" });
    return clash && `Can't build here — the module would overlap ${clash}. Pick a smaller size, or re-route the connector chain to a clear berth.`;
  }

  /**
   * 🏗️ START BUILDING: mint the new module, and have the room's robots build
   * it at this door. The chain staged here goes with it (at a dock port, the
   * other half of the adapter), and INITIATE's gates are checked first, and
   * again once the node has minted it: the door can be joined, moved or gone
   * by then. What it can't start with goes back to the stock.
   */
  private async startBuild(doorId: string, templateId: string): Promise<void> {
    const state = this.doorState.get(doorId);
    if (!state || this.startingBuild) return;
    const roomId = this.roomNow();
    const port = this.doorHasPort(doorId);
    const place = { ...this.choiceFor(doorId) };
    const { dims } = place;
    const far = { farDoor: `d:${crypto.randomUUID().slice(0, 8)}`, farWall: place.wall, farLateral: place.lateral };
    const segments = port ? dockChain() : state.segments;
    const site = { doorId, dims, pairing: { segments, ...far } };
    const refusal = !this.provisionModuleCallback ? "Module provisioning is not available (no local node wiring)."
      : this.buildRefusal(site, port) ?? initiateChainRefusal(port, state.segments);
    if (refusal) {
      alert(refusal);
      return;
    }
    if (port && !state.dockMatePaid && !consumePart("adapter")) {
      alert("The new module needs the other half of this port's docking adapter, and you have no ADAPTER parts (DEV menu › PARTS).");
      return;
    }
    const farYawDeg = state.farYawDeg;
    this.untouchedPrefills.delete(doorId);
    state.segments = undefined;
    state.dockMatePaid = false;
    this.removeProvisionGhost();
    this.startingBuild = true;
    this.renderBuild(doorId);
    let seed: string | null = null;
    try {
      seed = await this.provisionModuleCallback!(templateId, doorId, { ...place, doorId: far.farDoor, port, parts: segments });
    } catch (err) {
      console.warn("[build] minting the module failed:", err);
    }
    this.startingBuild = false;
    const minted = seed ? roomIdFromSeed(seed) : "";
    const failed = !seed || !minted ? "Could not mint a module seed — is the local node running?"
      : this.roomNow() !== roomId ? "You left the room before its module could be started."
        : this.buildRefusal(site, port) ?? startModuleBuild({
          kind: "new",
          roomId: minted,
          name: ROOM_TEMPLATES.find((t) => t.id === templateId)?.name ?? "New module",
          dims,
          doorId,
          pairing: buildDoorPairing(seed, { segments, ...far, farDims: dims, farYawDeg, transient: port }),
          steps: buildSteps(dims),
        });
    if (failed) {
      if (minted) this.forgetModuleCallback?.(minted);
      this.refundConnector(segments);
      alert(failed);
    }
    this.refreshPolicyUI();
  }

  /** The parts of a build's connection, back in the stock: every gangway part,
   *  or the new module's half of a docking adapter (this door keeps its own). */
  private refundConnector(segments: ConnectorSegment[] | undefined): void {
    if (isDockChain(segments)) refundPart("adapter");
    else if (segments) refundForSegments(segments);
  }

  /** 🏗️ May this player call a job off? Whoever may build at its door, or
   *  for one on the room's own module, change the room, or whoever makes
   *  something at a bench. */
  public mayCancelBuild(job: string): boolean {
    const record = readRoomBuilds().builds.find((b) => jobIdOf(b.record) === job)?.record;
    if (record && atBench(record)) return mayCallOff(record, canEditRoom().ok);
    return !!record && (atDoor(record) ? this.canConstruct(record.doorId) : canEditRoom().ok);
  }

  /** 🏗️ Call a job off (its door's panel, or the BUILD app): the materials
   *  stay in the room, and the connection's parts go back to whoever started
   *  a new module (settleCalledOff). What something at a bench is made of
   *  comes out in a crate of whose it is. */
  public cancelBuild(job: string): void {
    if (!this.mayCancelBuild(job)) return;
    this.pressedOnce = null;
    const make = makeBuilds().find(({ record }) => jobIdOf(record) === job)?.record;
    if (make) callOffMake(make, this.boxSpot?.(make.bench) ?? (() => null));
    else cancelModuleBuild(job);
    this.settleCalledOff();
  }

  /** 🏗️ The builds started in this room by this player that are off, called
   *  off by anyone or begun at a door where another player's was first: the
   *  parts of the connection come back. Once for each, however many players
   *  called it off, since only the game that minted the module knows it
   *  (mintedModules.ts). What was picked for the module stays known: a game
   *  that had not heard may have finished it and joined it to its door, and
   *  then it is this player's to furnish. main.ts asks once a second. */
  public settleCalledOff(): void {
    for (const roomId of buildsOff()) {
      const minted = keptMint(roomId);
      if (!minted || minted.elsewhere) continue; // another player's, or another computer's of theirs
      this.refundConnector(minted.parts);
      keepMint(roomId, { ...minted, parts: undefined });
      buildSettled(roomId);
    }
  }

  /**
   * 🏗️ What the robots are done with comes about: tried once a second in every
   * game in the room (main.ts tendBuilds), and done by the first whose player
   * may. It is written together with the end of the job, and every game in
   * the room, this one too, draws the station from that.
   */
  public endBuilds(): void {
    for (const job of doorsBuilding().values()) {
      if (job.kind === "apart" && !stillJoined(job)) cancelModuleBuild(jobIdOf(job));
    }
    const own = lengthBuild()?.record;
    if (own && !stillThatSize(own)) cancelModuleBuild(jobIdOf(own));
    for (const job of builtModules()) {
      const blocker = this.endBuild(job);
      if (blocker) this.endBlockers.set(jobIdOf(job), blocker);
      else {
        this.endBlockers.delete(jobIdOf(job));
        if (job.kind === "apart") this.takenApartCallback?.(job.roomId);
      }
    }
    this.settleCalledOff();
  }

  /** 🛠️ Where the box of something that was made at a bench goes (world.ts). */
  public boxSpot: ((bench: string) => FindSpot) | null = null;

  /** Why what a finished job was for can't happen yet, or null once it has. */
  private endBuild(job: ModuleBuildRecord): string | null {
    switch (job.kind) {
      case "new": return this.joinBuiltModule(job);
      case "apart": return this.takeOffBlocker(job.roomId) ?? endTakingApart(this.roomNow(), job);
      case "longer":
      case "shorter": return this.moduleRefusal() ?? endLengthJob(this.roomNow(), job);
      case "tanks": return this.tankRefusal({ up: inHand(job) }) ?? endHullJob(this.roomNow(), job);
      case "tanksOff": return this.tankRefusal({ off: inHand(job) }) ?? endHullJob(this.roomNow(), job);
      case "panels":
      case "panelsOff": return this.moduleRefusal() ?? endHullJob(this.roomNow(), job);
      case "vat": return canEditRoom().ok ? endVatJob(job) : "that takes someone who may change this room";
      case "make": return this.boxSpot ? endMake(job, this.boxSpot(job.bench)) : "this room is still coming in";
    }
  }

  /** 🛢️ Why these tanks can't go up outside now through this player, or come
   *  off, or null. */
  private tankRefusal(change: Partial<HullPicks>): string | null {
    return this.moduleRefusal()
      ?? hullTanksRefusal(FURNITURE, readHullTanks(), change, isRouteRunning(readShipRoute()), routeRulesFlightNow());
  }

  /** ↔️ Why nothing can be changed on this module itself now through this
   *  player, whatever it is, or null. */
  private moduleRefusal(): string | null {
    if (!canEditRoom().ok) return "that takes someone who may change this room";
    if (!pairingAllowedByFlight(readResolvedFlight()).ok) return "this module is in flight";
    return dockLockedByMove([this.roomNow()], Date.now()) ? "the station is moving between planets" : null;
  }

  /** 🏗️ Join a finished module to its door. */
  private joinBuiltModule(build: DoorBuild): string | null {
    const { roomId, doorId, pairing, name } = build;
    const record = readDoor(doorId);
    const flight = pairingAllowedByFlight(readResolvedFlight());
    const clash = this.doorObjects.has(doorId) ? this.buildClash(build) : null;
    const blocker = !this.doorObjects.has(doorId) ? "its door is gone"
      : record?.paired ? "the door is connected to another module"
        : !flight.ok ? "this module is in flight"
          : dockLockedByMove([this.roomNow(), roomId], Date.now()) ? "the station is moving between planets"
            : clash ? `it would overlap ${clash}`
              : !this.canConstruct(doorId) ? "that takes someone with building rights here"
                : null;
    if (blocker) return blocker;
    const port = classifyDockPort(record);
    transactDoorWrites(() => {
      writeDoorPairing(doorId, pairing.connectedRoomAddress, {
        ...pairing,
        // ⚓ A dock is stamped when it is made, after this port's last undock.
        dockedAt: pairing.transient ? stampAfter(port.kind === "undocked" ? port.memory.undockedAt : undefined) : undefined,
      });
      // 🪢 The robots run a hose along its tube as they build it. Players who did all of it by
      // hand have yet to fit one outside (hoseOutside.ts).
      if (!pairing.transient && isAllByHand(build)) noteHoses(buildDoc(), [bareDoor(this.roomNow(), roomId, Date.now())]);
      finishModuleBuild(jobIdOf(build));
    });
    console.log(`🏗️ ${name} is built and joined to ${doorId}.`);
    return null;
  }

  /** Why what a finished job was for can't happen yet, or null. */
  public buildBlocker(job: string): string | null {
    return this.endBlockers.get(job) ?? null;
  }

  // ── 🔧 Taking a module apart (disassembly.ts) ──────────────────────────────

  /** Why no module may be let go of now, whichever it is. Only the deed
   *  holder decides over one, never whoever a company lets build: a module
   *  off the station can't be put back. */
  private takeOffBlocker(roomId: string): string | null {
    if (!holdsRoomDeed()) return "that takes this room's owner";
    return dockLockedByMove([this.roomNow(), roomId], Date.now()) ? "the station is moving between planets" : null;
  }

  /** 🔧 The modules joined to this room, for its robots to take apart: none
   *  for anyone but its owner. */
  public modulesToTakeApart(): DisassemblyCandidate[] {
    return holdsRoomDeed() ? modulesToTakeApart(this.roomNow()) : [];
  }

  private moduleToTakeApart(doorId: string): DisassemblyCandidate | undefined {
    return this.modulesToTakeApart().find((m) => m.doorIds.includes(doorId));
  }

  /** 🔧 Put this room's robots to taking a module apart, at `doorId` or
   *  whichever door leads to it. Why it can't be, or null once they are. */
  public takeApart(roomId: string, doorId?: string): string | null {
    this.pressedOnce = null;
    const refusal = this.takeOffBlocker(roomId) ?? startTakingApart(this.roomNow(), roomId, doorId);
    this.refreshPolicyUI();
    return refusal;
  }

  /** The job at a door, or the one taking the module behind it apart from
   *  another of this room's doors to it. */
  private jobAt(doorId: string): DoorBuild | undefined {
    const jobs = doorsBuilding();
    const here = jobs.get(doorId);
    if (here || jobs.size === 0) return here;
    const record = readDoor(doorId);
    const behind = record?.paired ? roomIdFromSeed(record.connectedRoomAddress) : "";
    return [...jobs.values()].find((b) => b.kind === "apart" && b.roomId === behind);
  }

  /** What a door's panel shows of the robots' work: the job there, or else
   *  the one on this module itself. */
  private jobShown(doorId: string): ModuleBuildRecord | undefined {
    return this.jobAt(doorId) ?? lengthBuild()?.record ?? hullBuilds()[0]?.record;
  }

  /** 🔧 The module behind this door by name, while it is being taken apart:
   *  nobody walks into it any more. */
  public comingApart(doorId: string): string | null {
    const job = this.jobAt(doorId);
    return job?.kind === "apart" ? job.name : null;
  }

  /** 🛢️ The end of this module its sides go by, as the players call it. */
  private sidesSeenFrom(): string {
    const { halfX, halfZ } = roomHalfExtents();
    return endName(viewedFrom(narrowAxisFor(halfX, halfZ)));
  }

  /** 🏗️ Twice a second (World): a door that robots work at holds no chain
   *  staged here before another player began, and an open panel keeps up. */
  public syncBuilds(): void {
    for (const doorId of doorsHeld().keys()) {
      const state = this.doorState.get(doorId);
      if (state?.segments && !state.pairedSuccessfully) {
        this.untouchedPrefills.delete(doorId);
        this.refundWorkingChain(state);
        state.segments = undefined;
      }
      if (this.provisionGhost?.userData.doorId === doorId) this.removeProvisionGhost();
    }
    const open = this.openPaneDoor();
    if (open) this.renderBuild(open);
  }

  /** 🏗️ The panel's building part. While the robots work at the door, or have
   *  the end cap off that it is in, that is all there is to do there; at a
   *  free door, whoever may build gets START BUILDING, and everyone else mints
   *  a room of their own as ever; at one a module is joined to, the room's
   *  owner gets TAKE APART. ↔️ This module's own length is on every panel, and
   *  🛢️ ☀️ so are the fuel tanks and solar panels on its outside. */
  private renderBuild(doorId: string): void {
    const show = (id: string, on: boolean, as = "") => {
      const el = document.getElementById(id);
      if (el) el.style.display = on ? as : "none";
    };
    /** Painted only when it says something new, so nothing under the pointer
     *  is swapped out for the same thing. */
    const paint = (id: string, html: string) => {
      const el = document.getElementById(id);
      if (el && el.dataset.painted !== html) {
        el.dataset.painted = html;
        el.innerHTML = html;
      }
    };
    const room = readRoomBuilds();
    const record = this.jobShown(doorId);
    const build = record && room.builds.find((b) => jobIdOf(b.record) === jobIdOf(record));
    /** The door itself is the robots'. */
    const held = !!build && (atDoor(build.record) || !!doorHeldBy(doorId));
    const module = held ? undefined : this.moduleToTakeApart(doorId);
    const mayBuild = this.canConstruct(doorId);
    const free = !held && readDoor(doorId)?.paired !== true;
    const placing = mayBuild && free;
    // A door that comes free with its panel open: nothing was painted yet of
    // the place and the sizes of a new module there.
    if (placing && document.getElementById("docking-provision-place")?.style.display === "none") this.paintPlacement?.(doorId);
    for (const id of ["docking-assembly", "docking-address", "docking-provision-template", "docking-request-btn"]) show(id, !held);
    for (const id of ["docking-provision-place", "docking-provision-size"]) show(id, placing, "flex");
    show("docking-provision-btn", !held && !placing);
    show("docking-build-start", placing);
    show("docking-build-needs", placing, "flex");
    show("docking-build-box", !!build, "flex");
    show("docking-apart-box", !!module, "flex");
    this.ownLength.render(room, canEditRoom().ok && room.builds.every((b) => isDoorBuild(b) || isVatBuild(b) || isMakeBuild(b)), paint);
    for (const own of [this.ownTanks, this.ownPanels]) own.render(room, canEditRoom().ok && !room.builds.some(isLengthBuild), paint);
    // 🔭 The view stays pulled back on the module they work on, as it was on
    // the placement ghost.
    this.stepAside(this.outsideWatched());
    if (this.outsidePicked()) this.pullBackTo(this.viewOfOutside());
    else if (held && record && atDoor(record)) this.pullBackTo(this.viewOf(moduleOnDoor(record.doorId, record.pairing, record.dims)));
    else if (held && record && atEnd(record)) this.pullBackTo(this.viewOf(atItsLongest(record)));
    else if (!this.provisionGhost) this.restorePlacementFraming();
    if (record && build) {
      const job = jobIdOf(record);
      paint("docking-build-state", buildBoxHtml(build, {
        blocked: this.buildBlocker(job),
        busyWith: busyWith(room.builds),
        about: atEnd(record) ? lengthText(record, endName(record.end)) : onHull(record) ? hullText(record, this.sidesSeenFrom()) : undefined,
      }));
      show("docking-build-cancel", this.mayCancelBuild(job));
      const cancel = document.getElementById("docking-build-cancel");
      if (cancel) cancel.textContent = this.pressedOnce === job ? CANCEL_WORDS[record.kind].sure : `✖ ${CANCEL_WORDS[record.kind].press}`;
    }
    if (module) {
      paint("docking-apart-state", apartNeedsHtml(room, module));
      const start = document.getElementById("docking-apart-start");
      show("docking-apart-start", !module.blocked);
      if (start) start.textContent = this.pressedOnce === module.roomId ? "PRESS AGAIN: IT CAN'T BE PUT BACK AFTERWARDS" : "🔧 TAKE APART";
    } else if (placing) {
      paint("docking-build-needs", buildNeedsHtml(room, this.choiceFor(doorId).dims));
      const start = document.getElementById("docking-build-start") as HTMLButtonElement | null;
      if (start) {
        start.disabled = this.startingBuild;
        start.textContent = this.startingBuild ? "MINTING MODULE…" : "🏗️ START BUILDING";
      }
    }
  }

  // ── ⚓ #163: dock ports, DOCK and UNDOCK ────────────────────────────────────

  /** Does this door wear a dock port? Its policy flag — or a live dock, which
   *  always has both halves whatever a lagging policy map says. */
  public doorHasPort(doorId: string): boolean {
    return isPortDoor(readDoorPolicy(doorId).adapter === true, readDoor(doorId));
  }

  /** May the local player dock / undock at this door? The door's own
   *  construction rights — the same gate as building a connection there. */
  public canOperateDock(doorId: string): boolean {
    return this.canConstruct(doorId);
  }

  /** 🚏 Is this door the ship's route port while the route runs (a paused
   *  route included)? routeParts.routePortTaken. */
  private routePortLocked(doorId: string): boolean {
    let route: ReturnType<typeof readShipRoute> = null;
    try {
      route = readShipRoute();
    } catch {
      route = null;
    }
    return routePortTaken(doorId, route);
  }

  /**
   * ⚓ #163: the ✕ on a door's PORT chip — take this door's half of the
   * docking adapter off (refunding it, and a staged mating half). Refused
   * while docked, and (🚏) while the ship's route docks through this door, a
   * paused route included: in flight its port is undocked, so the docked
   * refusal alone would let it go and leave the ferry nowhere to dock at its
   * next stop. The caller has checked the player may build here. Returns the
   * refusal, or null once the port is off.
   */
  removeDockPort(doorId: string): string | null {
    if (this.routePortLocked(doorId)) return `Can't remove the port — ${ROUTE_PORT_REFUSAL}.`;
    const busy = doorBusy(doorId);
    if (busy) return busy;
    const port = classifyDockPort(readDoor(doorId));
    if (port.kind === "docked") return "Docked — UNDOCK before removing the port.";
    // A staged mating half has nothing to mate with any more.
    const state = this.doorState.get(doorId);
    if (state && isDockChain(state.segments) && !state.pairedSuccessfully) {
      this.refundWorkingChain(state);
      state.segments = undefined;
    }
    if (readDoorPolicy(doorId).adapter) refundPart("adapter");
    // Removing the port CLOSES the berth: the tombstone keeps refusing
    // the old dock's mirror, but loses its memory, so neither this door's
    // DOCK nor the far side's may re-make the connection (dockRules
    // farDockPatch reads a plain tombstone naming it — or any tombstone
    // on a door without a port — as "closed"). ONE transaction: a far
    // room's DOCK session reading this room never sees the port gone
    // while the old berth memory still stands.
    transactDoorWrites(() => {
      writeDoorPolicy(doorId, { ...readDoorPolicy(doorId), adapter: false });
      if (port.kind === "undocked") writeDoorTombstone(doorId, port.address);
    });
    return null;
  }

  private showAssemblyNotice(doorId: string, text: string): void {
    this.assemblyNotice = { doorId, text };
    this.renderAssemblyStrip(doorId);
  }

  /** Refund what the WORKING chain cost: gangway parts one per segment; for a
   *  staged dock only the mating half, and only if it was paid for (+DOCK) —
   *  the port is a door fitting with its own refund, and an INITIATE-made
   *  dock chain (the far ship brings its half) cost nothing. */
  private refundWorkingChain(state: DockingState): void {
    const segs = state.segments ?? [];
    if (segs.length > 0 && segs.every((s) => s.kind === "dock")) {
      if (state.dockMatePaid) refundPart("adapter");
    } else if (segs.length > 0) {
      refundForSegments(segs);
    }
    state.dockMatePaid = false;
  }

  /** Register for dock-port changes (the helm's docking computer). */
  public onDockChange(cb: () => void): () => void {
    this.dockListeners.add(cb);
    return () => this.dockListeners.delete(cb);
  }

  private notifyDockChange(): void {
    for (const listener of [...this.dockListeners]) {
      try {
        listener();
      } catch (err) {
        console.error("[docking] dock listener threw:", err);
      }
    }
  }

  /** The room this client stands in. */
  private roomNow(): string {
    return (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? "";
  }

  /** This room's operation on `doorId`. Operations are keyed by room AND door:
   *  this system outlives room swaps, and door ids repeat from room to room —
   *  a note (or a busy flag) from `north` in one room must never show on, or
   *  lock, `north` in the next. */
  private dockOp(doorId: string) {
    return this.dockOps.get(`${this.roomNow()}|${doorId}`);
  }

  /** Record an operation's state for `doorId` in `roomId` — the room the
   *  operation STARTED in, which an await may since have left. */
  private setDockOp(
    doorId: string,
    op: { busy?: boolean; leaving?: true; note?: string; tone?: "ok" | "warn" | "bad" },
    roomId = this.roomNow(),
  ): void {
    this.dockOps.set(`${roomId}|${doorId}`, {
      busy: op.busy ?? false, ...(op.leaving ? { leaving: true as const } : {}), note: op.note, tone: op.tone,
    });
    const pane = document.getElementById("docking-control-pane");
    if (
      roomId === this.roomNow() &&
      pane &&
      pane.style.display !== "none" &&
      (pane as unknown as { activeDoorId?: string }).activeDoorId === doorId
    ) {
      this.renderDockRow(doorId);
      this.renderAssemblyStrip(doorId);
    }
    this.notifyDockChange();
  }

  /** 🚚 Does a station move hold this door's pairing: a station between
   *  planets, or a tug's tow, at either end? Then neither end lets go until
   *  it arrives (undockPort). */
  private heldByMove(doorId: string): boolean {
    return berthHeldByMove(this.roomNow(), doorId);
  }

  /** 🚚 Why a move holds a dock or berth here, said: a station between
   *  planets (or a tow under way), or a move log this room holds too long to
   *  read whole (stationMove.roomMovesKnown), where such a move may lie. */
  private moveHoldNote(what: "dock" | "berth"): string {
    return roomMovesKnown()
      ? `This station is moving between planets — the ${what} holds until it arrives.`
      : `This room holds more move records than can be read — the ${what} holds until they are cleared.`;
  }

  /**
   * 🚚 May this end let go of the legacy berth on `doorId` (a transient
   * pairing on a door that is no dock port: DETACH releases this end only)
   * in a release made at `now`? Not while a move this install knows holds
   * it then, nor one only the far room knows, asked through the far writer
   * as an UNDOCK asks (FarDockRequest `release`), at the stamp the release
   * takes (shipArrival.detachBerth stamps its tombstone the same way): best
   * effort, so a far room that cannot be reached does not hold it.
   */
  public async farReleaseAllowed(doorId: string, now: number = Date.now()): Promise<boolean> {
    const roomId = this.roomNow();
    if (berthHeldByMove(roomId, doorId, now)) return false;
    const record = readDoor(doorId);
    if (record?.paired !== true || !this.farDockWriter) return true;
    let result: FarDockResult;
    try {
      result = await this.farDockWriter({
        kind: "release",
        nearRoomId: roomId,
        farAddress: record.connectedRoomAddress,
        nearDoorId: doorId,
        undockedAt: stampAfter(record.dockedAt, now),
      });
    } catch (err) {
      console.warn("[dock] far release check threw:", err);
      return true;
    }
    return result.ok || result.reason !== "moving";
  }

  /**
   * ⏏ #67 D2: DETACH the legacy berth on `doorId` once no station move holds
   * it, by the moves its far room knows too (farReleaseAllowed): a station
   * between planets carries the ship a berth holds, as a dock's. One release
   * at one stamp, the far room's answer and this end's tombstone alike
   * (shipArrival.detachLegacyBerthAt). Only the berth it asked about, in the
   * room it asked from, and its row says why when one holds it. True when
   * it let go.
   */
  public async detachLegacyBerth(doorId: string): Promise<boolean> {
    if (this.dockOp(doorId)?.busy) return false;
    const roomId = this.roomNow();
    if (readDoor(doorId)?.paired !== true) return false;
    this.setDockOp(doorId, { busy: true, note: "Asking the berth's station…" }, roomId);
    this.refreshPolicyUI();
    const outcome = await detachLegacyBerthAt(
      roomId,
      doorId,
      (now) => this.farReleaseAllowed(doorId, now),
      () => this.roomNow(),
    );
    this.setDockOp(doorId, outcome === "held" ? { note: this.moveHoldNote("berth"), tone: "bad" } : {}, roomId);
    this.refreshPolicyUI();
    return outcome === "released";
  }

  /** The module on the other side, by name when the atlas knows it. */
  private partnerLabel(roomId: string): string {
    const name = roomId ? readAtlas()[roomId]?.name : undefined;
    return name && name !== "Module" ? name : "the other module";
  }

  /** This door's along-wall centre, in the currency pairing records use. */
  private doorLateral(doorId: string): { wall: DoorWall; lateral: number } {
    const pose = this.poseForDoor(doorId);
    return { wall: pose.wall, lateral: pose.tangent === "x" ? pose.x : pose.z };
  }

  /** 🚏🤖 doorLateral for the station's gate keeper (gateKeeper.ts), which
   *  writes a gate's end of a dock as a DOCK here would. */
  public doorWallLateral(doorId: string): { wall: DoorWall; lateral: number } {
    return this.doorLateral(doorId);
  }

  /** 🚏🤖 Show what the station's gate keeper did at a gate in its DOCK row,
   *  like an operation's outcome, never over one still in flight. */
  public noteDockOp(doorId: string, note: string, tone: "ok" | "warn" | "bad"): void {
    if (this.dockOp(doorId)?.busy) return;
    this.setDockOp(doorId, { note, tone });
  }

  /** Every dock port of the room, in door order — the helm's list and map.
   *  `canOperate` is the door's construction rights, or, for the helm's own
   *  view (opts.pilot), also a player the helm lets fly: the same carve-out
   *  as its DOCK and UNDOCK (mayDockHere), so the helm's buttons and its
   *  departure checks agree with what the docking would do. */
  public listDockPorts(opts: DockOpOptions = {}): DockPortView[] {
    const pilot = opts.pilot === true && this.helmPilotRight();
    // An AUTHORITATIVE door set is the whole truth, even when it is empty
    // ("this room has no doors"); only an un-migrated room stands on the four
    // defaults. (Removing a door leaves its policy behind, so resurrecting the
    // cardinals here would list a removed port as a phantom one.)
    const doors = doorSetIsAuthoritative()
      ? readAllDoorLayout()
      : defaultDoorLayoutRecords();
    const ids = [...doors.keys()];
    const ordinals = doorOrdinals([...doors.values()]);
    const out: DockPortView[] = [];
    for (const id of ids) {
      const record = readDoor(id);
      if (!isPortDoor(readDoorPolicy(id).adapter === true, record)) continue;
      const state = classifyDockPort(record);
      const partnerRoom =
        state.kind === "docked" || state.kind === "undocked" ? state.roomId : "";
      const op = this.dockOp(id);
      out.push({
        doorId: id,
        label: doorDisplayName(id),
        state,
        partnerName: partnerRoom ? this.partnerLabel(partnerRoom) : null,
        canOperate: pilot || this.canConstruct(id),
        busy: op?.busy ?? false,
        ...(op?.leaving ? { leaving: true as const } : {}),
        note: op?.note,
        tone: op?.tone,
      });
    }
    return out.sort(
      (a, b) => (ordinals.get(a.doorId) ?? 99) - (ordinals.get(b.doorId) ?? 99),
    );
  }

  /**
   * ⚓ The helm's SHIP ATLAS: every module connected to this one, posed in this
   * room's frame exactly as the gray-box projection poses it (the same pure
   * function, far wall, lateral and true half) — docks and gangways alike, so
   * the pilot sees what is bolted on (ship) and what is only docked (berth).
   */
  public connectedModules(): Array<{
    doorId: string;
    roomId: string;
    name: string;
    x: number;
    z: number;
    rotY: number;
    halfX: number;
    halfZ: number;
    dock: boolean;
    /** 🔭 Its cupola end walls, when the atlas knows them (issue 219). */
    cupola?: CupolaWall[];
  }> {
    const out: ReturnType<DoorDockingPortSystem["connectedModules"]> = [];
    for (const [doorId, st] of this.doorState) {
      if (!st.pairedSuccessfully || !st.connectedRoomAddress) continue;
      if (!this.doorObjects.has(doorId)) continue; // this room's doors only
      const roomId = roomIdFromSeed(st.connectedRoomAddress);
      const entry = roomId ? readAtlas()[roomId] : undefined;
      const { x, z, rotY, dims } = this.moduleAt(doorId, st);
      out.push({
        doorId,
        roomId,
        name: this.partnerLabel(roomId),
        x, z, rotY,
        ...moduleHalves(dims),
        dock: isDockChain(st.segments),
        ...(entry?.cupola ? { cupola: entry.cupola } : {}),
      });
    }
    return out;
  }

  /**
   * ⏏ UNDOCK — release a dock: the module on the far side is free to fly.
   * THIS side first (the tombstone keeps the berth memory, so DOCK can come
   * back), then the far room's end through the injected writer — best effort;
   * an unreachable far room is said, not hidden. A far room whose station is
   * between planets keeps its end, and this side is put back. True when this
   * side let go and no far station's move kept its end.
   */
  public async undockPort(doorId: string, opts: DockOpOptions = {}): Promise<boolean> {
    if (this.dockOp(doorId)?.busy) return false;
    // Every status this call reports belongs to the room it started in — the
    // far write is awaited, and the player may walk on meanwhile.
    const roomId = this.roomNow();
    const port = classifyDockPort(readDoor(doorId));
    if (port.kind !== "docked") return false;
    const apart = this.comingApart(doorId);
    if (apart) {
      this.setDockOp(doorId, { note: `${apart} is being taken apart. Call that off to undock it.`, tone: "bad" });
      return false;
    }
    // 🚚 A tug under way holds its station by this dock, and a station
    // between planets carries every ship docked to it: neither end lets go
    // until it arrives.
    if (dockLockedByMove([roomId, port.roomId], Date.now())) {
      this.setDockOp(doorId, { note: this.moveHoldNote("dock"), tone: "bad" });
      return false;
    }
    // 🚏 A route's keeper casts off the route's port at its departure.
    if (!this.mayDockHere(doorId, "undock", port.roomId, opts)) {
      this.setDockOp(doorId, {
        note: "Only this door's owner (or a builder here) can undock it.",
        tone: "bad",
      });
      return false;
    }
    // Causally after the dock it releases, whatever this client's clock says
    // (the far side's newer-dock guard and the mirror compare these stamps).
    const undockedAt = stampAfter(port.record.dockedAt);
    // 🚚 Each end's tombstone keeps where the OTHER end's station was as it
    // let go: a ship released here rests there, whatever moves of that
    // station anyone hears of later (shipArrival.restingPlace).
    const now = Date.now();
    const farAt = releasePlaceOf(port.roomId, now);
    const nearAt = releasePlaceOf(roomId, now);
    // 🚚 Until the far room answers, this release may yet be taken back (a
    // move it knows of holds the dock): every helm reads the dock as still
    // holding a tow meanwhile (shipDoc.UndockHold), however long the answer
    // takes. Taken before the tombstone, so no peer sees the one without
    // the other; ended once answered, in the room it was taken in.
    const held = !!this.farDockWriter && holdUndock(doorId, undockedAt, now);
    writeDoorTombstone(doorId, port.address, berthMemoryFrom(port.record, undockedAt, farAt));
    const name = this.partnerLabel(port.roomId);
    if (!this.farDockWriter) {
      this.setDockOp(doorId, {
        note: `Undocked from ${name}. Its side will show the dock until it undocks too.`,
        tone: "warn",
      });
      return true;
    }
    this.setDockOp(doorId, { busy: true, leaving: true, note: `Undocked — telling ${name}…` }, roomId);
    const near = this.doorLateral(doorId);
    const renewal = held ? setInterval(() => { renewUndockHold(doorId, undockedAt); }, UNDOCK_RENEW_MS) : null;
    const answered = () => {
      if (held && this.roomNow() === roomId) endUndockHold(doorId, undockedAt);
    };
    let result: FarDockResult;
    try {
      result = await this.farDockWriter({
        kind: "undock",
        nearRoomId: roomId,
        farAddress: port.address,
        farDoor: port.record.farDoor,
        nearDoorId: doorId,
        nearWall: near.wall,
        nearLateral: near.lateral,
        undockedAt,
        ...(nearAt ? { at: nearAt } : {}),
      });
    } catch (err) {
      console.warn("[dock] far undock threw:", err);
      result = { ok: false, reason: "unreachable" };
    } finally {
      if (renewal !== null) clearInterval(renewal);
    }
    if (!result.ok && result.reason === "moving") {
      // 🚚 The far room knew of a move this install had not heard of (the
      // far write learns it now): that station is between planets, and its
      // end held the dock. This side goes back to it — over the very
      // tombstone written above, in the room it was written in, and never
      // on a module that has cast off meanwhile; anything else changed this
      // port since, and stays as it is.
      const still = this.roomNow() === roomId ? classifyDockPort(readDoor(doorId)) : null;
      const back = still?.kind === "undocked" && still.memory.undockedAt === undockedAt
        && pairingAllowedByFlight(readResolvedFlight()).ok;
      if (back) writeDoorPairing(doorId, port.address, port.record);
      answered();
      this.setDockOp(
        doorId,
        back
          ? { note: "This station is moving between planets — the dock holds until it arrives.", tone: "bad" }
          : { note: `This station is moving between planets — ${name} keeps its end of the dock until it arrives, but this port changed meanwhile.`, tone: "bad" },
        roomId,
      );
      // Not released either way: the far end still holds the dock, put back
      // here or not (a DEPART waiting on it must not leave it live).
      return false;
    }
    // 🚚 The far room's moves are learned now (farDoorWrite): where its
    // station was as it let go may be news here (arrived at another planet
    // since this install last heard, say). This end's tombstone says where
    // it really was, as does the rest a ship took from it meanwhile. Then
    // the release stands.
    if (result.ok && this.roomNow() === roomId) {
      correctReleasePlace(doorId, undockedAt, farAt, releasePlaceOf(port.roomId, now));
    }
    answered();
    this.setDockOp(
      doorId,
      result.ok
        ? { note: `Undocked from ${name} — free to fly.`, tone: "ok" }
        : {
            note: `Undocked. ${name} could not be reached — its side shows the dock until it undocks too.`,
            tone: "warn",
          },
      roomId,
    );
    return true;
  }

  /**
   * ⚓ DOCK — re-make the dock this port remembers. The BERTH is asked first
   * (the far room's end, compare-and-swap: still free, still a port), so a
   * refused dock never flickers into existence; then this side. A far room
   * that cannot be reached docks this side alone — the first walk-through's
   * mirror completes it (dockRules.mirrorMayWrite: a dock newer than the
   * berth's undock re-docks). If this port changes while the berth is asked,
   * this side is left alone and the far write is taken back
   * (settleChangedRedock). True when docked (redockPortAnswer has why not).
   */
  public async redockPort(doorId: string, opts: DockOpOptions = {}): Promise<boolean> {
    return (await this.redockPortAnswer(doorId, opts)).ok;
  }

  /**
   * 🚏 redockPort with its answer (build notes A5): docked with the dock's own
   * stamp (DoorPairing.dockedAt — the one a route's keeper after a hold
   * writes as the stay's start), or the reason it did not dock, the far
   * berth's refusals under their own names. The helm's arrival and a
   * route's keeper read it through ShipDockingApi.dock.
   *
   * KEEPER MODE (`opts.keeper`, dockRules.DockOpOptions): the local atlas's
   * "taken" check is skipped (a stale atlas holds "taken" long after the
   * berth frees), and only the station's answer counts: a station that
   * cannot be asked (no writer, no far door) or reached (unreachable, no
   * address) leaves the port UNDOCKED — never one side alone — so a keeper's
   * dock never lands on a taken berth and a hold ends only on a dock the
   * station confirmed. A write that was made but never acknowledged may still
   * land at the berth: the keeper's next DOCK then finds it (`superseded`
   * with its stamp) and joins it. The route's own port also passes the rider
   * carve-out (mayDockHere) in this mode.
   */
  public async redockPortAnswer(doorId: string, opts: DockOpOptions = {}): Promise<DockAnswer> {
    if (this.dockOp(doorId)?.busy) return { ok: false, reason: "busy" };
    const port = classifyDockPort(readDoor(doorId));
    if (port.kind !== "undocked" || !readDoorPolicy(doorId).adapter) return { ok: false, reason: "no-port" };
    return this.dockTo(doorId, port, opts);
  }

  /**
   * ⚓ A port's first DOCK to a module: INITIATE at the door panel, which has
   * the module's address and, of its far door, only what the panel was told.
   * The far room is asked as for any DOCK, so its gate decides; with no door
   * named it chooses one of its gates (farDoorWrite.gateForDock). The port's
   * own berth memory, if any, is another module's and stays unless this docks.
   * Given this module's own address, only another of its doors by name will do.
   */
  public async dockFirst(
    doorId: string,
    to: { address: string; farDoor?: string; farWall?: DoorWall; farLateral?: number },
    opts: DockOpOptions = {},
  ): Promise<DockAnswer> {
    if (this.dockOp(doorId)?.busy) return { ok: false, reason: "busy" };
    const port = classifyDockPort(readDoor(doorId));
    if ((port.kind !== "free" && port.kind !== "undocked") || !readDoorPolicy(doorId).adapter) {
      return { ok: false, reason: "no-port" };
    }
    const { address, ...berth } = to;
    const roomId = roomIdFromSeed(address);
    if (roomId === this.roomNow() && (!berth.farDoor || berth.farDoor === doorId)) {
      this.setDockOp(doorId, {
        note: "That is this module's own address. Paste the other module's seed link, or pick a KNOWN MODULE.",
        tone: "bad",
      });
      return { ok: false, reason: "no-address" };
    }
    return this.dockTo(doorId, {
      kind: "undocked",
      address,
      roomId,
      memory: { ...berth, undockedAt: port.kind === "undocked" ? port.memory.undockedAt : 0 },
    }, opts, true);
  }

  /** ⚓ The DOCK itself: toward the berth this port remembers, or toward one
   *  the door panel names for the first time (`first`). */
  private async dockTo(
    doorId: string,
    to: Extract<DockPortState, { kind: "undocked" }>,
    opts: DockOpOptions,
    first = false,
  ): Promise<DockAnswer> {
    const keeper = opts.keeper === true;
    // The room this DOCK belongs to: its status is reported there, and this
    // side is written only while the player still stands in it.
    const roomId = this.roomNow();
    /** This port as the DOCK found it. */
    const before = classifyDockPort(readDoor(doorId));
    /** …and the berth it is for: a door the far room chooses is filled in as
     *  it answers. */
    let port = to;
    // 🚀 #30 SH3: no dock while this module is flying — the same flight gate
    // every pairing completion passes (completePairing). Arrival docking
    // writes `docked` first (shipArrival.completeArrival), then DOCKs.
    const flightGate = pairingAllowedByFlight(readResolvedFlight());
    if (!flightGate.ok) {
      this.setDockOp(doorId, {
        note: `This module is ${flightGate.status.toUpperCase()} — it docks when it arrives.`,
        tone: "bad",
      });
      return { ok: false, reason: "in-flight" };
    }
    // 🚚 No ship joins (or rejoins) a station between planets.
    if (dockLockedByMove([roomId, port.roomId], Date.now())) {
      this.setDockOp(doorId, {
        note: roomMovesKnown()
          ? "That station is moving between planets — dock when it arrives."
          : "This room holds more move records than can be read — dock once they are cleared.",
        tone: "bad",
      });
      return { ok: false, reason: "moving" };
    }
    if (!this.mayDockHere(doorId, "dock", port.roomId, opts)) {
      this.setDockOp(doorId, {
        note: "Only this door's owner (or a builder here) can dock it.",
        tone: "bad",
      });
      return { ok: false, reason: "no-rights" };
    }
    const busy = doorBusy(doorId);
    if (busy) {
      this.setDockOp(doorId, { note: busy, tone: "bad" });
      return { ok: false, reason: "no-port" };
    }
    const name = this.partnerLabel(port.roomId);
    let { farDoor, farWall, farLateral } = port.memory;
    /** Can the station be asked for the berth? */
    const asks = !!this.farDockWriter && (first || !!farDoor);
    /** Does the far room choose which of its gates this is? */
    const chooses = asks && !farDoor && !farWall;
    /** A wall this DOCK is aimed at: the far room says which door is there. */
    const aimed = first && farWall ? { wall: farWall, lateral: farLateral ?? 0 } : null;
    // The same near-side gates INITIATE applies: the far door must not be
    // known to be taken, and the module must not land on another. The atlas
    // may hold a berth taken long after it is free, so it has no say where
    // the station itself answers (below); 🚏 in keeper mode it never has.
    const listedTaken = (): boolean => {
      const taken = keeper ? null : this.farDoorTakenBy(port.roomId, farDoor, farWall, farLateral);
      return !!taken && !(taken.roomId === roomId && taken.doorId === doorId);
    };
    if (!asks && listedTaken()) {
      this.setDockOp(doorId, { note: FAR_DOCK_REFUSAL.occupied, tone: "bad" });
      return { ok: false, reason: "occupied" };
    }
    /** The module that a dock to this berth would land on, by name. */
    const overlaps = (): string | null => {
      if (!roomId) return null;
      const berth = this.moduleAt(doorId, { segments: dockChain(), farDoor, farWall, farLateral }, port.roomId);
      return moduleOverlapAt(roomId, berth)?.name ?? null;
    };
    /** …and if there is one, says so at this port. */
    const clashes = (): boolean => {
      const other = overlaps();
      if (other) this.setDockOp(doorId, { note: `Can't dock — ${name} would overlap ${other}.`, tone: "bad" }, roomId);
      return !!other;
    };
    // A gate the far room chooses is checked once it has.
    if (!chooses && clashes()) return { ok: false, reason: "overlap" };
    // 🚏 Keeper mode never docks one side alone: a station that cannot be
    // asked is no answer.
    if (keeper && (!this.farDockWriter || !farDoor)) {
      this.setDockOp(doorId, {
        note: `Can't ask ${name} for its berth from here — not docked.`,
        tone: "warn",
      });
      return { ok: false, reason: !farDoor ? "no-far-door" : "no-writer" };
    }
    // Causally after the undock it replaces, whatever this client's clock
    // says — or the far side's walk-through mirror would read this deliberate
    // re-dock as a stale berth (dockRules.mirrorMayWrite) and never heal it.
    const dockedAt = stampAfter(port.memory.undockedAt);
    const near = this.doorLateral(doorId);
    // 🚏 A keeper's DOCK the route wanted as it asked: still wanted when the
    // berth answers? (SKIP, STOP or the guard band may come meanwhile.)
    const keeperWanted = this.keeperRight(doorId, "dock", port.roomId, opts) === true;
    // 🚚 Where the berth's station orbits as this DOCK is asked (none for a
    // lone module): the far write learns that room's moves, and a station
    // found gone from there since is out of this ship's reach.
    const berthAt = releasePlaceOf(port.roomId);
    // ⛏️ Among the rocks, only what is there too can be docked with.
    const site = digSite(readResolvedFlight().locationId) !== null ? readResolvedFlight().locationId : null;
    // The far berth is asked over an await, and a peer may dock, re-connect or
    // strip this port meanwhile — or the player may walk into another room,
    // whose doc is the bound one now: this side is only ever written over the
    // very tombstone read above, in the room it was read in.
    const unchanged = () => {
      if (this.roomNow() !== roomId) return false;
      // 🚀 #30 SH3: the ship may have DEPARTED while the berth was asked —
      // a module in flight takes no pairing, and the far write is taken back
      // (settleChangedRedock) exactly as for a port that changed.
      if (!pairingAllowedByFlight(readResolvedFlight()).ok) return false;
      // 🚚 So may either end's station have cast off between planets: no ship
      // joins a station in transit, and the far write is taken back the same way.
      if (dockLockedByMove([roomId, port.roomId], Date.now())) return false;
      // …or be found gone to another planet by the moves the far write
      // learned (a ship that arrived on a list that had not heard): a dock
      // to it would carry the ship across without a transfer.
      if (!berthStillThere(port.roomId, berthAt)) return false;
      // 🚏 …or the route stopped wanting this dock: nor does this side take
      // it (the carve-out may have been this rider's only right to it).
      if (keeperWanted && this.keeperRight(doorId, "dock", port.roomId, opts) !== true) return false;
      // 🏗️ …or the robots began something at this door.
      if (doorHeldBy(doorId)) return false;
      // 🖥 …or the right to dock here went meanwhile (a PIN pilot's grant
      // ends when the owner changes the PIN, say).
      if (!this.mayDockHere(doorId, "dock", port.roomId, opts)) return false;
      const now = classifyDockPort(readDoor(doorId));
      return now.kind === before.kind && readDoorPolicy(doorId).adapter === true &&
        (now.kind !== "undocked" || now.memory.undockedAt === port.memory.undockedAt);
    };
    let far: FarDockResult | null = null;
    if (this.farDockWriter && asks) {
      this.setDockOp(doorId, { busy: true, note: `Requesting the berth at ${name}…` }, roomId);
      try {
        far = await this.farDockWriter({
          kind: "dock",
          nearRoomId: roomId,
          replacesUndockedAt: port.memory.undockedAt,
          farAddress: port.address,
          farDoor,
          ...(aimed ? { farPlace: aimed } : {}),
          nearDoorId: doorId,
          nearWall: near.wall,
          nearLateral: near.lateral,
          dockedAt,
          requesterPub: getIdentityPub() ?? undefined,
          ...(site !== null ? { site } : {}),
        });
      } catch (err) {
        console.warn("[dock] far dock threw:", err);
        far = { ok: false, reason: "unreachable" };
      }
      if (far.gate) {
        ({ doorId: farDoor, wall: farWall, lateral: farLateral } = far.gate);
        port = { ...port, memory: { farDoor, farWall, farLateral, undockedAt: port.memory.undockedAt } };
      }
      // The far room has said where its gate stands: does the module fit there?
      // (Doors are placed as in the room this client stands in.)
      const overlap = far.gate && this.roomNow() === roomId ? overlaps() : null;
      const answer = far;
      /** Let go of what this DOCK wrote at the berth, if it did, and say why. */
      const settle = (): Promise<boolean> =>
        this.settleChangedRedock(doorId, port, answer, {
          roomId, farDoor: farDoor ?? "", dockedAt, near, name, berthAt, ...(overlap ? { overlap } : {}),
        });
      if (!far.ok && far.reason === "superseded") {
        // The berth already holds a dock of THIS very port, stamped after our
        // undock — made from the far side, or by a crew member here at the
        // same moment. That dock stands. Join it: this side takes that dock's
        // own stamp (exactly what the walk-through mirror would write), so
        // both ends hold one dock — and still only over the tombstone read
        // above, in the room it was read in.
        if (
          far.stamp !== undefined &&
          far.stamp > port.memory.undockedAt &&
          unchanged()
        ) {
          const joined = redockRecord(port, far.stamp);
          writeDoorPairing(doorId, joined.connectedRoomAddress, joined);
          this.setDockOp(
            doorId,
            { note: `Docked to ${name} — joining the dock already made to this port.`, tone: "ok" },
            roomId,
          );
          return { ok: true, dockedAt: far.stamp, joined: true };
        }
        this.setDockOp(
          doorId,
          { note: `Another DOCK of this port reached ${name} at the same moment — that one stands.`, tone: "warn" },
          roomId,
        );
        return { ok: false, reason: "superseded" };
      }
      if (!far.ok && far.reason === "moving") {
        // 🚚 A move this install had not heard of: the berth wrote nothing,
        // and neither does this side.
        this.setDockOp(
          doorId,
          {
            note: far.underWay
              ? `${name} is under way — dock when it arrives.`
              : far.away ? `${name} isn't here any more.`
              : "That station is moving between planets — dock when it arrives.",
            tone: "bad",
          },
          roomId,
        );
        return { ok: false, reason: "moving" };
      }
      if (!far.ok && far.reason === "not-allowed" && far.gateAccess === "pass" && opts.ask && farDoor) {
        // 🛂 It docks ships by permission, which this one does not have: ask,
        // unless the ship does not fit there anyway, or is not at this port to
        // dock any more (its pilot may be aboard another by now).
        if (overlap || !unchanged()) {
          await settle();
          return { ok: false, reason: overlap ? "overlap" : "changed" };
        }
        const heard = await this.askForBerth(doorId, port, farDoor, far.gate?.gate, roomId);
        if (heard === "cleared" && unchanged()) return this.dockTo(doorId, port, { ...opts, ask: false }, first);
        return { ok: false, reason: "not-allowed", gateAccess: "pass" };
      }
      if (!far.ok && (far.reason === "occupied" || far.reason === "closed" || far.reason === "gone" || far.reason === "not-allowed" || far.reason === "no-gate")) {
        // A closed or vanished berth is not coming back: drop the memory so
        // this port stops offering it. An occupied one may free up, and a gate
        // not open to us now may open later.
        // (On a first DOCK that memory is another module's berth.)
        if (!first && far.reason !== "occupied" && far.reason !== "not-allowed" && far.reason !== "no-gate" && unchanged()) writeDoorTombstone(doorId, port.address);
        this.setDockOp(doorId, {
          note: chooses
            ? `No gate at ${name} takes this ship now — each is taken, reserved or closed.`
            : aimed && far.reason === "gone"
              ? `${name} has no door on that side. INITIATE again for a gate it picks, or choose one of its doors under FAR.`
              : FAR_DOCK_REFUSAL[far.reason],
          tone: "bad",
        }, roomId);
        return {
          ok: false,
          reason: far.reason,
          ...(far.reason === "not-allowed" && far.gateAccess ? { gateAccess: far.gateAccess } : {}),
        };
      }
      // 🚏 Keeper mode: an unreachable station (or no address for it) is no
      // answer — the port stays undocked, and the keeper retries.
      if (keeper && !far.ok) {
        // A port that changed meanwhile is settled as always (our dock
        // joined by a peer stands; a write that may still land is taken back).
        if (!unchanged()) {
          if (await settle()) return { ok: true, dockedAt };
        } else if (farWriteMayStand(far)) {
          // Written, but never acknowledged: it may still land, and leave the
          // berth docked to a port that is not — and the route may never ask
          // here again (SKIP, STOP, its departure). Take back exactly that
          // write, as for a port that changed; a retry asks afresh.
          this.setDockOp(doorId, { busy: true, note: `${name} did not confirm the dock — releasing its berth…` }, roomId);
          const undone = await this.takeBackFarDock(doorId, port, { roomId, farDoor: farDoor ?? "", dockedAt, near });
          this.setDockOp(
            doorId,
            undone.ok
              ? { note: `${name} did not confirm the dock — not docked; the route will try again.`, tone: "warn" }
              : {
                  note: `${name} did not confirm the dock and could not be reached to let go — its side may show the dock until the route docks again.`,
                  tone: "bad",
                },
            roomId,
          );
        } else {
          this.setDockOp(
            doorId,
            { note: `${name} could not be reached — not docked; the route will try again.`, tone: "warn" },
            roomId,
          );
        }
        return { ok: false, reason: far.reason };
      }
      if (overlap || !unchanged()) {
        return (await settle()) ? { ok: true, dockedAt } : { ok: false, reason: overlap ? "overlap" : "changed" };
      }
    }
    // ⚓🚦 The far room could not answer, so its gate could not admit us:
    // dock one-sided only where this client's atlas knows the gate is free
    // and open (or knows nothing of it). A gate for granted captains cannot
    // be checked from here, so it waits for the far room too. Not when the
    // far room wrote its half before the answer was lost (farGateAdmitted):
    // its gate let us in, and this side must match the half that may stand.
    const answered = farGateAdmitted(far);
    if (!answered && listedTaken()) {
      this.setDockOp(doorId, { note: FAR_DOCK_REFUSAL.occupied, tone: "bad" }, roomId);
      return { ok: false, reason: "occupied" };
    }
    const knownAccess = !answered && farDoor ? readAtlas()[port.roomId]?.gateAccess?.[farDoor] : undefined;
    if (knownAccess && !gateAdmits(knownAccess, roomId, false)) {
      this.setDockOp(doorId, { note: FAR_DOCK_REFUSAL["not-allowed"], tone: "bad" }, roomId);
      return { ok: false, reason: "not-allowed", gateAccess: knownAccess.access };
    }
    // A module that has no gate to choose, or no doors yet, has said so
    // itself; one that did not answer goes by the gates this atlas knows. So
    // does a wall aimed at, whose door's id is only a guess.
    const portless = !far?.ok && far?.reason === "no-far-door";
    const unclaimed = !far?.ok && far?.reason === "unreachable" && far.unclaimed === true;
    const unnamed = !!aimed || (!farDoor && !farWall);
    if (!answered && !portless && !unclaimed && unnamed && this.noGateFor(port.roomId, roomId)) {
      this.setDockOp(doorId, {
        note: `${name} could not be asked, and no gate it is known to have takes this ship.`,
        tone: "bad",
      }, roomId);
      return { ok: false, reason: "not-allowed" };
    }
    // The far room named no gate, and wrote nothing: the module goes where a
    // dock to an unknown door of it is drawn.
    if (chooses && !far?.gate && clashes()) return { ok: false, reason: "overlap" };
    const next = redockRecord(port, dockedAt);
    writeDoorPairing(doorId, next.connectedRoomAddress, next);
    this.setDockOp(
      doorId,
      far?.ok
        ? { note: `Docked to ${name}.`, tone: "ok" }
        : unclaimed
          ? { note: "Docked to the new module. Walk through to open it.", tone: "ok" }
          : portless
            ? {
                note: `Docked to ${name} on this side — it has no dock port there yet; the door you walk in by gets one.`,
                tone: "warn",
              }
            : {
                note: `Docked to ${name} on this side — it could not be told now; walking through completes it.`,
                tone: "warn",
              },
      roomId,
    );
    return far?.ok ? { ok: true, dockedAt } : { ok: true, dockedAt, oneSided: true };
  }

  /** ⚓🚦 Does this client's atlas know the gates of `farRoomId`, and none that
   *  takes the ship whose room is `shipRoomId`: free, or still this ship's
   *  own, and open to it? */
  private noGateFor(farRoomId: string, shipRoomId: string): boolean {
    const entry = readAtlas()[farRoomId];
    const gates = Object.keys(entry?.gates ?? {});
    return gates.length > 0 && !gates.some((id) => {
      const by = entry.doors[id]?.targetRoomId;
      return (!by || by === shipRoomId) && gateAdmits(entry.gateAccess?.[id], shipRoomId, false);
    });
  }

  /**
   * 🛂 The gate docks ships BY PERMISSION, and this one has none: ask its
   * owner, as ASK TO DOCK in the flight computer's DOCKING app does
   * (gateAsk.ts). A gate of this captain's own clears the ship at once.
   */
  private async askForBerth(
    doorId: string,
    port: Extract<DockPortState, { kind: "undocked" }>,
    gateDoor: string,
    gate: number | undefined,
    roomId: string,
  ): Promise<GateAsked> {
    const which = `${gate === undefined ? "That gate" : `Gate ${gate}`} at ${this.partnerLabel(port.roomId)}`;
    this.setDockOp(doorId, { busy: true, note: `${which} docks ships by permission — asking its owner…` }, roomId);
    let heard: GateAsked = "unheard";
    try {
      heard = await this.gateAsker?.({ roomId: port.roomId, address: port.address, doorId: gateDoor, ship: roomId }) ?? "unheard";
    } catch (err) {
      console.warn("[dock] asking for the gate threw:", err);
    }
    const says: Record<GateAsked, { note: string; tone: "ok" | "warn" | "bad" }> = {
      asked: { note: `${which} docks ships by permission. Its owner has been asked and has a day to answer; you will hear it aboard this ship.`, tone: "warn" },
      cleared: { note: `${which} takes this ship now.`, tone: "ok" },
      shut: { note: FAR_DOCK_REFUSAL["not-allowed"], tone: "bad" },
      unheard: { note: `${which} docks ships by permission, and its owner could not be asked now — try again.`, tone: "bad" },
    };
    this.setDockOp(doorId, says[heard], roomId);
    return heard;
  }

  /**
   * ⚓ redockPort's far berth answered, but THIS port changed while it was
   * asked (a peer docked, re-connected or stripped it — or the player left
   * the room, so this side can no longer be written — or either end's station
   * cast off between planets, which no ship joins, or the berth's station
   * was found gone from where it was: berthStillThere). Docked meanwhile to
   * this very berth under OUR stamp — a crew member here joining our dock, or
   * the walk-through mirror of our far write — both sides hold one dock and
   * nothing is taken back (dockRules.holdsOurRedock). Anything else, the far
   * side's own DOCK crossing ours included, would leave the berth holding a
   * dock this port does not have: take back exactly the far write this call
   * made (the far side undoes only a dock carrying our stamp, never anyone
   * else's), and say so.
   */
  private async settleChangedRedock(
    doorId: string,
    port: Extract<DockPortState, { kind: "undocked" }>,
    far: FarDockResult,
    ask: {
      roomId: string;
      farDoor: string;
      dockedAt: number;
      near: { wall: DoorWall; lateral: number };
      name: string;
      /** Where the berth's station orbited as the DOCK was asked. */
      berthAt?: string;
      /** The module this one would land on at the gate the far room named:
       *  this port is as it was, but does not dock there. */
      overlap?: string;
    },
  ): Promise<boolean> {
    // Only the room this DOCK started in can say what its port holds now.
    const now =
      this.roomNow() === ask.roomId ? classifyDockPort(readDoor(doorId)) : null;
    if (holdsOurRedock(now, { roomId: port.roomId, farDoor: ask.farDoor }, ask.dockedAt)) {
      this.setDockOp(doorId, { note: `Docked to ${ask.name}.`, tone: "ok" }, ask.roomId);
      return true;
    }
    // 🚚 A station that cast off meanwhile is said as such — its port may be
    // just as it was — and the dock waits for its arrival, not a retry; one
    // found gone from where it was is out of reach until the ship flies there.
    const moving = dockLockedByMove([ask.roomId, port.roomId], Date.now());
    const gone = !moving && !berthStillThere(port.roomId, ask.berthAt);
    const lead = ask.overlap
      ? `At the gate there, ${ask.name} would overlap ${ask.overlap}`
      : moving
        ? "That station started moving between planets while docking"
        : gone
          ? "That station is no longer where this ship is"
          : "This port changed while docking";
    const retry = ask.overlap
      ? "Dock at another port, or pick another gate at the ship's helm."
      : moving ? "Dock when it arrives." : gone ? "Fly to it to dock there." : "Try again.";
    // Acknowledged, or made but never acknowledged (it may still land): either
    // way the berth may hold our write, and it is taken back.
    if (!farWriteMayStand(far) || !this.farDockWriter) {
      this.setDockOp(doorId, { note: `${lead}. ${retry}`, tone: "warn" }, ask.roomId);
      return false;
    }
    this.setDockOp(
      doorId,
      {
        busy: true,
        note: `${lead} — releasing the berth at ${ask.name}…`,
      },
      ask.roomId,
    );
    const undone = await this.takeBackFarDock(doorId, port, ask);
    this.setDockOp(
      doorId,
      undone.ok
        ? {
            note: `${lead} — the berth at ${ask.name} was released again. ${retry}`,
            tone: "warn",
          }
        : {
            note: far.ok
              ? `${lead}, and ${ask.name} could not be told to let go — its side shows the dock until it undocks.`
              : `${lead}, and ${ask.name} could not be reached to let go — its side may show the dock until it undocks.`,
            tone: "bad",
          },
      ask.roomId,
    );
    return false;
  }

  /** ⚓ Take back exactly the far write redockPort made with `ask.dockedAt`:
   *  the far side undoes only a dock carrying that stamp, never anyone
   *  else's. */
  private async takeBackFarDock(
    doorId: string,
    port: Extract<DockPortState, { kind: "undocked" }>,
    ask: { roomId: string; farDoor: string; dockedAt: number; near: { wall: DoorWall; lateral: number } },
  ): Promise<FarDockResult> {
    if (!this.farDockWriter) return { ok: false, reason: "unreachable" };
    try {
      return await this.farDockWriter({
        kind: "undock",
        // The room the DOCK was made from — possibly not the one we stand in.
        nearRoomId: ask.roomId,
        farAddress: port.address,
        farDoor: ask.farDoor,
        nearDoorId: doorId,
        nearWall: ask.near.wall,
        nearLateral: ask.near.lateral,
        undockedAt: stampAfter(ask.dockedAt),
        onlyDockedAt: ask.dockedAt,
      });
    } catch (err) {
      console.warn("[dock] far take-back threw:", err);
      return { ok: false, reason: "unreachable" };
    }
  }

  /** 🛢️ The hose is hung up at the doors (hoseUI.ts): on whichever door's pane is
   *  open. */
  public setHose(hose: LivePanel): void {
    const place = document.getElementById("docking-hose");
    if (place) this.showHose = showLive(place, hose);
  }

  /** 🛢️ …and shows what there is to say now: once a second (main.ts). */
  public tendHose(): void {
    this.showHose();
  }

  /** 🛢️ What is behind the door whose pane is open, if that leads to another
   *  module that is to stay: what a hose there reaches into. */
  public beyondOpenDoor(): Beyond | null {
    const doorId = this.openPaneDoor();
    const record = doorId ? readDoor(doorId) : undefined;
    if (!doorId || !record?.paired || this.comingApart(doorId)) return null;
    const address = record.connectedRoomAddress;
    const [here, roomId] = [this.roomNow(), address ? roomIdFromSeed(address) : ""];
    if (!roomId || roomId === here) return null;
    const atlas = readAtlas();
    const joined = atlasComponent(atlas, here).has(roomId);
    const lacking = joined ? unpiped(atlas, here).find(({ room, lacks }) => room === roomId && lacks.includes("fuel")) : undefined;
    return { roomId, address, name: this.partnerLabel(roomId), joined, ...(lacking && { noHose: lacking.shut.includes("fuel") ? "shut" as const : "none" as const }) };
  }

  /** ⚓ The DOCK row at the top of the pane (see its markup). */
  private renderDockRow(doorId: string): void {
    const rowEl = document.getElementById("docking-dock-row");
    if (!rowEl) return;
    const record = readDoor(doorId);
    if (!isPortDoor(readDoorPolicy(doorId).adapter === true, record)) {
      rowEl.style.display = "none";
      rowEl.innerHTML = "";
      return;
    }
    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    const port = classifyDockPort(record);
    const op = this.dockOp(doorId);
    const may = this.canConstruct(doorId);
    const btn = (action: "dock" | "undock", label: string, color: string) =>
      `<button type="button" data-dock-action="${action}" ${op?.busy ? "disabled" : ""} style="flex-shrink:0; border-radius:6px; border:1px solid ${color}; background:rgba(0,0,0,0.25); color:${color}; font-size:10px; font-weight:800; padding:5px 12px; cursor:${op?.busy ? "wait" : "pointer"}; opacity:${op?.busy ? "0.5" : "1"};">${label}</button>`;
    let status = "";
    let action = "";
    if (port.kind === "docked") {
      status = `⚓ DOCKED → <b>${esc(this.partnerLabel(port.roomId))}</b>`;
      if (may && !this.comingApart(doorId)) action = btn("undock", "⏏ UNDOCK", "#ff8a80");
    } else if (port.kind === "undocked") {
      status = `⚓ UNDOCKED · last berth <b>${esc(this.partnerLabel(port.roomId))}</b>`;
      if (may) action = btn("dock", "⚓ DOCK", "#00e676");
    } else if (port.kind === "gangway") {
      status = "⚓ DOCK PORT · this door is connected by a gangway";
    } else {
      status = may
        ? "⚓ DOCK PORT · free — +DOCK stages the other half, or pick a target and INITIATE"
        : "⚓ DOCK PORT · free";
    }
    const toneColor =
      op?.tone === "ok" ? "#00e676" : op?.tone === "bad" ? "#ff8a80" : "#ffb300";
    // ⚓🚦 The port's gate number, as departure boards show it. A number
    // another port of the station also uses is flagged, not changed.
    const gate = readDoorPolicy(doorId).gate;
    const roomId = this.roomNow();
    const clash = gate !== undefined && stationGates(readAtlas(), roomId)
      .some((g) => g.gate === gate && !(g.roomId === roomId && g.doorId === doorId));
    const gateBtn = (dir: "down" | "up", label: string) =>
      `<button type="button" data-dock-action="gate-${dir}" title="${dir === "up" ? "Next" : "Previous"} gate number" aria-label="${dir === "up" ? "Next" : "Previous"} gate number" style="border-radius:4px; border:1px solid rgba(242,239,230,0.35); background:rgba(0,0,0,0.25); color:#f2efe6; font-size:9px; font-weight:800; padding:1px 6px; cursor:pointer;">${label}</button>`;
    const policyNow = readDoorPolicy(doorId);
    const accessLabel =
      policyNow.gateAccess === "closed" ? "CLOSED"
        : policyNow.gateAccess === "pass" ? "BY PERMISSION"
          : policyNow.gateAccess === "reserved" ? `RESERVED · ${esc(this.partnerLabel(policyNow.reservedFor ?? ""))}`
            : "OPEN";
    const owner = this.isRoomOwner();
    const accessBtn = owner
      ? `<button type="button" data-dock-action="gate-access" title="Who may dock at this gate: open to all, by permission (captains you granted at this door, and ships you approve here when they ask), reserved for the ship docked here now, or closed" style="border-radius:4px; border:1px solid rgba(242,239,230,0.35); background:rgba(0,0,0,0.25); color:#f2efe6; font-size:9px; font-weight:800; padding:1px 6px; cursor:pointer;">${accessLabel}</button>`
      : `<span>${accessLabel}</span>`;
    // 🚏🤖 DOCK SCHEDULED FERRIES AUTOMATICALLY (gateKeeper.ts): an empty
    // ferry has no key, so a gate by permission (or a closed one) never
    // admits it. The button names itself and says whether it is on
    // (its ON/OFF text alone would not, read on its own).
    const autoLabel = policyNow.autoFerry ? "ON" : "OFF";
    const autoBtn = owner
      ? `<button type="button" data-dock-action="gate-auto-ferry" title="Dock scheduled ferries automatically: when a route ferry calls at this gate with nobody aboard, it is docked on arrival and cast off at its departure, as long as a computer is on that has this module and the ferry. The ferry must have docked in this module once with someone aboard." aria-label="Dock scheduled ferries automatically" aria-pressed="${policyNow.autoFerry ? "true" : "false"}" style="border-radius:4px; border:1px solid rgba(242,239,230,0.35); background:rgba(0,0,0,0.25); color:${policyNow.autoFerry ? "#00e676" : "#f2efe6"}; font-size:9px; font-weight:800; padding:1px 6px; cursor:pointer;">${autoLabel}</button>`
      : `<span>${autoLabel}</span>`;
    // ⚡ SHORE POWER: what goes over this dock, and the owner's switch.
    const shoreLabel = policyNow.shoreOff ? "OFF" : "ON";
    const shoreBtn = owner
      ? `<button type="button" data-dock-action="shore-power" title="Shore power: a ship docked here and this station help each other out when either is short of power. Switched off, nothing goes over this dock." aria-label="Shore power" aria-pressed="${policyNow.shoreOff ? "false" : "true"}" style="border-radius:4px; border:1px solid rgba(242,239,230,0.35); background:rgba(0,0,0,0.25); color:${policyNow.shoreOff ? "#f2efe6" : "#00e676"}; font-size:9px; font-weight:800; padding:1px 6px; cursor:pointer;">${shoreLabel}</button>`
      : `<span>${shoreLabel}</span>`;
    const shore = gridHere()?.shore.find(({ here }) => here.roomId === roomId && here.doorId === doorId);
    // ⛽ AUTO-REFUEL: the owner's ships fill up at this dock (autoRefuel.ts).
    const refuelLabel = policyNow.refuel ? "ON" : "OFF";
    const refuelBtn = owner
      ? `<button type="button" data-dock-action="auto-refuel" title="Auto-refuel: a ship docked here fills up by itself as soon as somebody is aboard, if the ship and the station have the same owner. It gets what REFUEL at the helm gives for nothing, and the rest out of the station's tanks. Switched on at the ship's own port, it does so at every station of its owner's." aria-label="Auto-refuel" aria-pressed="${policyNow.refuel ? "true" : "false"}" style="border-radius:4px; border:1px solid rgba(242,239,230,0.35); background:rgba(0,0,0,0.25); color:${policyNow.refuel ? "#00e676" : "#f2efe6"}; font-size:9px; font-weight:800; padding:1px 6px; cursor:pointer;">${refuelLabel}</button>`
      : `<span>${refuelLabel}</span>`;
    const autoShut = policyNow.autoFerry && (policyNow.gateAccess === "pass" || policyNow.gateAccess === "closed");
    const gateLine = readDoorPolicy(doorId).adapter
      ? `<div style="display:flex; align-items:center; gap:6px; font-size:9.5px; color:#f2efe6; flex-wrap:wrap;">
          <span>🚦 GATE <b>${gate ?? "—"}</b></span>
          ${owner ? gateBtn("down", "−") + gateBtn("up", "+") : ""}
          <span style="color:rgba(242,239,230,0.6);">DOCKING:</span> ${accessBtn}
          <span style="color:rgba(242,239,230,0.6);">AUTO-DOCK FERRIES:</span> ${autoBtn}
          <span style="color:rgba(242,239,230,0.6);">⚡ SHORE POWER:</span> ${shoreBtn}
          ${shore && port.kind === "docked" ? `<span>${shoreText(shore)}</span>` : ""}
          <span style="color:rgba(242,239,230,0.6);">⛽ AUTO-REFUEL:</span> ${refuelBtn}
          ${clash ? `<span style="color:#ffb300;">⚠ another port in this station is also gate ${gate}</span>` : ""}
          ${autoShut ? `<span style="color:#ffb300;">⚠ an empty ferry docks only at a gate open to all or reserved for it</span>` : ""}
        </div>`
      : "";
    // 🛂 The ships asking for this gate, and the ones cleared to dock at it.
    // Asks count only while it is BY PERMISSION, so they show only then, to
    // whoever may answer. Names are a peer's own words: escaped.
    const askLines = owner && policyNow.adapter && policyNow.gateAccess === "pass"
      ? askRows(readDockAsks(doorId)).map(({ ask, text, acts }) => `
        <div style="display:flex; align-items:center; gap:6px; font-size:9.5px; color:#f2efe6;">
          <span style="flex:1; min-width:0; overflow-wrap:anywhere;">🛂 ${esc(text)}</span>
          ${acts.map((act) => `<button type="button" data-dock-action="ask" data-ask="${act}" data-ship="${esc(ask.ship)}" style="flex-shrink:0; border-radius:4px; border:1px solid ${act === "clear" ? "#00e676" : "#ff8a80"}; background:rgba(0,0,0,0.25); color:${act === "clear" ? "#00e676" : "#ff8a80"}; font-size:9px; font-weight:800; padding:2px 8px; cursor:pointer;">${ASK_ACT_WORDS[act]}</button>`).join("")}
        </div>`).join("")
      : "";
    rowEl.innerHTML = `
      <div style="border:1px solid rgba(242,239,230,0.35); border-radius:8px; padding:8px 10px; background:rgba(242,239,230,0.05); display:flex; flex-direction:column; gap:6px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <span style="font-size:10.5px; color:#f2efe6; line-height:1.35;">${status}</span>
          ${action}
        </div>
        ${gateLine}
        ${askLines}
        ${op?.note ? `<div style="font-size:9.5px; color:${op.busy ? "#ffb300" : toneColor}; line-height:1.3;">${op.busy ? "⏳ " : ""}${esc(op.note)}</div>` : ""}
        ${!may && (port.kind === "docked" || port.kind === "undocked") ? `<div style="font-size:9px; color:rgba(242,239,230,0.5);">Docking here is up to the owner — or undock from your ship's own door or helm.</div>` : ""}
      </div>`;
    rowEl.style.display = "block";
  }

  /** #62 P4: a post-pairing chain edit re-fires the ACCEPTED publish so the
   *  record rewrites and every client's geometry diff picks it up. */
  private publishIfPaired(doorId: string): void {
    const state = this.doorState.get(doorId);
    if (state?.pairedSuccessfully && this.onPairingStatusChangedCallback) {
      this.onPairingStatusChangedCallback(doorId, "ACCEPTED");
    }
  }

  /**
   * Handle Click Raycasts originating in Three.js coordinates
   */
  /** 🚪 Close the pane AND kill the placement hypothesis (ghost + room shell
   *  + wide framing). The CLOSE button routes here, and so must every
   *  programmatic dismissal — this system is a SINGLETON across rooms, so a
   *  hypothesis left alive at leaveRoom would follow the player into the
   *  next room as a full-size orphaned shell with the camera still wide
   *  (adversarial review of the placement-context change, 2026-08-12). */
  public dismissPanel(): void {
    const pane = document.getElementById("docking-control-pane");
    const activeDoorId = pane ? ((pane as any).activeDoorId ?? null) : null;
    // Ghost-residue fix: closing without using the prefilled chain refunds it.
    if (activeDoorId) this.discardUntouchedPrefill(activeDoorId);
    this.removeProvisionGhost(); // the placement hypothesis dies with the pane
    if (pane) pane.style.display = "none";
  }

  public handlePanelRaycast(doorId: string) {
    const pane = document.getElementById("docking-control-pane");
    const title = document.getElementById("docking-pane-title");
    const lockBtn = document.getElementById("docking-lock-toggle");
    const pinInput = document.getElementById(
      "docking-pin-input",
    ) as HTMLInputElement | null;
    const addrInput = document.getElementById(
      "docking-addr-input",
    ) as HTMLInputElement | null;
    const noticeBox = document.getElementById("docking-pairing-box");

    if (!pane || !title || !lockBtn || !pinInput || !addrInput || !noticeBox)
      return;

    // Load active settings for this door
    const state = this.doorState.get(doorId);
    if (!state) return;

    // 🚪 EVERY door gets the full terminal now — connection assembly, target
    // address, provisioning and INITIATE (owner: "any door should allow a
    // vestibule or docking adapter"). These were hidden for free doors because
    // a pairing written under a `d:` id was unreadable: readAllDoors iterated a
    // fixed four-id list, so the record went onto the wire and was read by
    // nobody, including its own author after a rejoin. With that loop iterating
    // the map, a free-door pairing is as real as a cardinal one, and the
    // vestibule geometry never cared — it needs a pose, which every door has.
    // (renderBuild shows them, or the build that takes their place.)
    // Expose active door context inside the modal scope
    (pane as any).activeDoorId = doorId;
    pane.style.display = "flex";
    // 🧭 A fresh pane starts from a fresh placement default: the memoized
    // choice would otherwise replay a default computed for ANOTHER room
    // (this system is a singleton across rooms and cardinal ids recur) or
    // for a wall the door has since been moved away from. Rotations made
    // while the pane is open still stick — they die with the pane.
    this.provisionChoice.delete(doorId);
    // 🧭 The door's NAME, never a wall: modules render at any angle, so
    // compass words are meaningless to the person reading this.
    title.textContent = `🚪 DOCKING PORT CONTROL: ${doorDisplayName(doorId)}`;

    // Set field states
    lockBtn.textContent = state.locked ? "LOCKED" : "UNLOCKED";
    lockBtn.style.background = state.locked ? "#ff1744" : "#00e676";
    lockBtn.style.color = state.locked ? "#fff" : "#01020a";
    pinInput.value = state.pinCode;
    addrInput.value = state.connectedRoomAddress;

    // 🪧 DOOR SIGN — every door, cardinal or free. Read-only without build
    // rights: signage is construction, so it follows the same gate as docking
    // and assembly rather than the (public-by-default) lock.
    const labelInput = document.getElementById(
      "docking-label-input",
    ) as HTMLInputElement | null;
    const labelNote = document.getElementById("docking-label-note");
    if (labelInput) {
      const mayLabel = this.canConstruct(doorId);
      labelInput.value = readAllDoorLayout().get(doorId)?.label ?? "";
      labelInput.readOnly = !mayLabel;
      labelInput.style.opacity = mayLabel ? "1" : "0.5";
      if (labelNote)
        labelNote.textContent = mayLabel
          ? "· what is on the other side"
          : "· no build rights on this door";
    }

    // If there is an active inbound pairing request, reveal target controls
    if (state.pairingPending && !state.pairedSuccessfully) {
      noticeBox.style.display = "flex";
    } else {
      noticeBox.style.display = "none";
    }

    // 🧭 NEW-MODULE placement editor: only meaningful while this berth could
    // still take a new module.
    this.ownLength.drop();
    this.ownTanks.drop();
    this.ownPanels.drop();
    const mayProvision = this.mayPlaceAt(doorId);
    if (mayProvision) this.paintPlacement?.(doorId);
    else this.removeProvisionGhost();

    {
      // #62 P4: armed-preset prefill — an unpaired door with no working chain
      // opens with the DEV-armed preset's chips already placed (parts consumed
      // atomically; silently skipped when stock is short). RING targets a
      // diamond ring room, so it defaults FAR yaw to 45. OWNER-only (vestibule
      // findings): a guest merely inspecting a keypad must not consume parts or
      // arm a ghost on someone else's room.
      if (
        mayProvision &&
        (!state.segments || state.segments.length === 0) &&
        // ⚓ A port door connects by docking — never prefill a gangway there.
        !this.doorHasPort(doorId)
      ) {
        const preset = armedPreset();
        if (preset) {
          const segs = presetSegments(preset);
          if (consumeForSegments(segs)) {
            state.segments = segs;
            if (preset === "ring" && state.farYawDeg === undefined)
              state.farYawDeg = 45;
            this.untouchedPrefills.add(doorId); // refunded on close unless used
          }
        }
      }
      // ⚓ A fresh pane starts without a stale notice.
      this.assemblyNotice = null;
      this.renderAssemblyStrip(doorId);
      this.undockArmed.delete(doorId); // ⏏ arming never survives a pane re-open
      this.renderKnownModules(); // 🗺️ atlas picker
    }
    this.renderPolicySection(doorId); // #67 D1
    this.renderDockRow(doorId); // ⚓ #163
    this.showHose(); // 🛢️
    this.pressedOnce = null; // 🏗️ like ⏏, never armed by an earlier look
    this.renderBuild(doorId);
  }

  /**
   * 🧲 Chain-contact detection (owner's ask): fold the WORKING chain from
   * this door and test whether the module that would sit at its far end
   * coincides with a KNOWN module (the station atlas, laid out through the
   * connection graph — so closing the octagon matches room 1 via the path
   * around the ring). On contact: prompt right in the pane — CONNECT fills
   * the address + FAR door and fires the normal INITIATE path.
   * Works for modules the atlas can PLACE (reachable through known links);
   * an island module it has never seen connected can't be matched.
   */
  private detectChainContact(doorId: string): void {
    const slot = document.getElementById("docking-dock-detect");
    if (!slot) return;
    slot.style.display = "none";
    const state = this.doorState.get(doorId);
    if (
      !state ||
      state.pairedSuccessfully ||
      !state.segments ||
      state.segments.length === 0
    )
      return;
    const currentId =
      (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? "";
    if (!currentId) return;

    // Where would a module sit at this chain's far end? (Room-local = world
    // for the current room — the same frame atlasLayout emits.)
    const wouldBe = projectionPoseForDoor(doorId, state.segments, null);
    const layout = atlasLayout(currentId, 8);
    let best: {
      roomId: string;
      name: string;
      seed?: string;
      dist: number;
      door: { id: string; wall: DoorWall; lateral: number };
      /** An OCCUPIED door that fit better than the pick — said in the prompt. */
      blocked?: { id: string; wall: DoorWall };
    } | null = null;
    /** The nearest module whose ONLY fitting door is already taken — the
     *  refusal the prompt explains instead of offering CONNECT. */
    let blockedOnly: { name: string; wall: DoorWall } | null = null;
    // The chain's END in this room's frame: the far module's centre sits
    // ROOM_HALF past it along the arrival heading (projectionPoseFromWall),
    // and with no far wall known the pose's rotY IS that heading.
    const heading = wouldBe.rotY;
    const arrival = {
      x: wouldBe.x - Math.sin(heading) * ROOM_HALF,
      z: wouldBe.z - Math.cos(heading) * ROOM_HALF,
      heading,
    };
    const atlas = readAtlas();
    // 🚪 Every door some room's record already LANDS ON, indexed by the far
    // room — ONE pass over the atlas per detection, not one per candidate
    // module (review F1: the atlas is peer-writable and this runs on every
    // chain edit). Entries are bounded at ingest — MAX_ENTRIES rooms of at most
    // MAX_DOORS_PER_ENTRY doors — so this is a small, fixed cost.
    const claimsByRoom = new Map<
      string,
      Array<{ id?: string; wall?: DoorWall; lateral?: number; from: string }>
    >();
    for (const [otherId, entry] of Object.entries(atlas)) {
      for (const od of Object.values(entry?.doors ?? {})) {
        // What the far room says itself of the door is read below.
        if (!od?.targetRoomId || farDoorBack(atlas, otherId, od)) continue;
        let list = claimsByRoom.get(od.targetRoomId);
        if (!list) claimsByRoom.set(od.targetRoomId, (list = []));
        list.push({ id: od.farDoor, wall: od.farWall, lateral: od.farLateral, from: otherId });
      }
    }
    // A module's candidate doors (doorMatch.candidateFarDoors). Its REAL
    // gossiped doors, with a paired one KEPT and flagged occupied rather than
    // dropped — dropping it was the octagon bug: the wall-centre hypothetical
    // then re-offered the very wall the paired door sat on, and the closing
    // vestibule went onto a door that already had one. Plus every door some
    // OTHER room's record already lands on (its far end, by wall + lateral,
    // or by id when that is all it knows). Plus a wall-centre hypothetical for
    // each wall with no known door near its centre. Today the atlas learns
    // doors only FROM pairings, so the free real doors it will one day gossip
    // are the empty arm here; hypotheticals carry ring-closing until then.
    const candidateDoors = (roomId: string) => {
      const known: Array<{ id: string; wall?: DoorWall; lateral?: number; occupied: boolean }> = [];
      const claimedIds = new Set<string>();
      for (const [did, ad] of Object.entries(atlas[roomId]?.doors ?? {})) {
        if (!ad) continue;
        known.push({ id: did, wall: ad.wall, lateral: ad.lateral, occupied: !!ad.targetRoomId });
        if (ad.targetRoomId) claimedIds.add(did);
      }
      for (const claim of claimsByRoom.get(roomId) ?? []) {
        if (claim.from === roomId) continue; // its own records are the loop above
        if (claim.wall) {
          // A claim WITH geometry blocks by geometry, under a key of its own —
          // never its farDoor id, which may be a stale compass guess that the
          // target room hangs on another wall. Keyed by id it was deduplicated
          // away against the room's real door of that name, and the wall it
          // actually lands on came back as a free hypothetical (review, round 2).
          known.push({
            id: `claim:${claim.from}:${claim.wall}:${claim.lateral ?? 0}`,
            wall: claim.wall,
            lateral: claim.lateral ?? 0,
            occupied: true,
          });
        } else if (claim.id) {
          // No geometry — the id is all it knows, so it blocks by id.
          claimedIds.add(claim.id);
        }
      }
      const out = candidateFarDoors(known);
      for (const c of out) if (claimedIds.has(c.id)) c.occupied = true;
      return out;
    };
    // Reach: any face of a module lies within its half-diagonal of its
    // centre, so that (plus slack) is how far a module centre may sit from
    // the chain's END and still own the door the chain meets. The old filter
    // measured from `wouldBe`, which assumes a CENTRED far door, and so
    // rejected a module whose matching door sits 5 m along its wall — and
    // ranked by centre distance, which can prefer a worse face (review,
    // round 6). Modules are ranked by the face error the matcher returns.
    const ANG_W = 2 / (Math.PI / 3); // pickFacingDoor's own tie-break weight
    for (const layoutMod of layout) {
      // 🛑📐 The module's TRUE half-extents when the atlas learned them, else
      // the default 2×2 — the same rule the exterior renders with. Reach and
      // face positions both scale with it (review, round 7).
      const mod = { ...layoutMod, ...moduleHalves(layoutMod.dims) };
      // Half-diagonal plus the matcher's own face tolerance — the same
      // constant, so this coarse filter can never discard a module whose door
      // the matcher would have accepted (review, round 8).
      const reach = Math.hypot(mod.halfX, mod.halfZ) + FACE_MATCH_TOLERANCE;
      const dist = Math.hypot(mod.x - arrival.x, mod.z - arrival.z);
      if (dist > reach) continue;
      const cands = candidateDoors(mod.roomId);
      // Position first, angle as the fence and tie-break; never an occupied
      // door (doorMatch.pickFacingDoor).
      const pick = pickFacingDoor(mod, cands, arrival);
      if (pick) {
        const score = pick.posErr + pick.angErr * ANG_W;
        if (best && score >= best.dist) continue;
        best = {
          roomId: mod.roomId,
          name: mod.name,
          seed: mod.seed,
          dist: score,
          door: pick.door,
          blocked: pick.blockedBetter,
        };
      } else if (!blockedOnly) {
        // Would the chain have matched a door here if occupancy did not count?
        const ifFree = pickFacingDoor(
          mod,
          cands.map((c) => ({ ...c, occupied: false })),
          arrival,
        );
        if (ifFree) blockedOnly = { name: mod.name, wall: ifFree.door.wall };
      }
    }
    if (!best) {
      if (blockedOnly) {
        const esc = (s: string) =>
          s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
        slot.innerHTML = `
          <div style="border:1px solid rgba(255,23,68,0.35); border-radius:6px; padding:6px 10px; background:rgba(255,23,68,0.06); font-size:9.5px; color:#ff8a80;">
            🧲 CHAIN REACHES <b>${esc(blockedOnly.name)}</b>, but the door it lands on is already connected — one vestibule per door. Re-route the chain to a free wall.
          </div>`;
        slot.style.display = "block";
      }
      return;
    }
    if (!best.seed) return;

    // 🛬 JETBRIDGE FIT: solve the chain's free parameters (continuous bends,
    // flex + telescoping ext stretch) so the fold lands EXACTLY on the
    // matched module's door face — the owner's ruling: the chain adjusts to
    // reality (a 45° preset relaxes to 40°, bends equalize, the extension
    // slides). Target = the matched door's face, in this door's chain frame.
    const mod = layout.find((m) => m.roomId === best!.roomId)!;
    // The matched door's face in ITS module's local frame: on its wall, at its
    // lateral, at the module's TRUE half-extent (the matcher aimed there; the
    // solve must target the same face).
    const pick = best.door;
    const mh = moduleHalves(mod.dims);
    const doorFaceLocal =
      pick.wall === "y-" ? { x: pick.lateral, z: -mh.halfZ }
      : pick.wall === "y+" ? { x: pick.lateral, z: mh.halfZ }
      : pick.wall === "x+" ? { x: mh.halfX, z: pick.lateral }
      : { x: -mh.halfX, z: pick.lateral };
    const mc = Math.cos(mod.rotY),
      ms = Math.sin(mod.rotY);
    const faceWorld = {
      x: mod.x + doorFaceLocal.x * mc + doorFaceLocal.z * ms,
      z: mod.z - doorFaceLocal.x * ms + doorFaceLocal.z * mc,
    };
    // Chain frame: origin at OUR door face, +z outward, rotated by our door's
    // yaw — the door's LIVE pose, not a hardcoded wall-centre table, so a slid
    // cardinal or a free door anywhere on any wall solves correctly.
    const ourPose = this.poseForDoor(doorId);
    const ourYaw = ourPose.outwardYaw;
    const ourFace = { x: ourPose.x, z: ourPose.z };
    const dx = faceWorld.x - ourFace.x,
      dz = faceWorld.z - ourFace.z;
    const oc = Math.cos(-ourYaw),
      os = Math.sin(-ourYaw);
    const targetLocal = {
      x: dx * oc + dz * os,
      z: -dx * os + dz * oc,
      // Chain exit heading must point INTO the matched door.
      yawRad: mod.rotY + WALL_YAW[pick.wall] + Math.PI - ourYaw,
    };
    // Normalize the yaw into (-π, π].
    while (targetLocal.yawRad > Math.PI) targetLocal.yawRad -= Math.PI * 2;
    while (targetLocal.yawRad <= -Math.PI) targetLocal.yawRad += Math.PI * 2;
    const solved = solveChain(state.segments, targetLocal);
    const fits = solved.residualDist < 0.35 && solved.residualYawDeg < 4;

    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    const fitNote = fits
      ? (() => {
          const bends = solved.segments
            .filter((s) => s.kind === "flex")
            .map((s) => `${(s.bendDeg ?? 0).toFixed(1)}°`)
            .join("/");
          return ` · auto-fit ${bends}`;
        })()
      : " · rigid (fit out of range)";
    // 🚪 Say when the natural door was skipped for being taken, so the owner
    // is not surprised by which door the tube goes to.
    const blockedNote = best.blocked
      ? " · its nearest door is already connected, using the next free one"
      : "";
    slot.innerHTML = `
      <div style="display:flex; align-items:center; gap:8px; border:1px solid rgba(0,230,118,0.35); border-radius:6px; padding:6px 10px; background:rgba(0,230,118,0.06);">
        <span style="flex:1; font-size:9.5px; color:#00e676;">🧲 CHAIN REACHES <b>${esc(best.name)}</b> — connect via its facing door?<span style="color:rgba(0,230,118,0.6);">${fitNote}${blockedNote}</span></span>
        <button type="button" id="docking-dock-connect" style="background:rgba(0,230,118,0.15); border:1px solid rgba(0,230,118,0.4); border-radius:5px; color:#00e676; font-size:9px; font-weight:800; padding:3px 10px; cursor:pointer;">CONNECT</button>
      </div>`;
    slot.style.display = "block";
    document
      .getElementById("docking-dock-connect")
      ?.addEventListener("click", () => {
        const st = this.doorState.get(doorId);
        // 🛬 Apply the SOLVED chain (exact fit) before pairing — the record
        // then carries the fitted geometry to every client.
        if (st && fits) {
          st.segments = solved.segments;
          this.renderAssemblyStrip(doorId);
        }
        const addr = document.getElementById(
          "docking-addr-input",
        ) as HTMLInputElement | null;
        const far = document.getElementById(
          "docking-far-door",
        ) as HTMLSelectElement | null;
        if (addr) addr.value = best!.seed!;
        if (far) far.value = best!.door.id; // no-op for a free id (4 options)
        if (st) {
          st.farDoor = best!.door.id;
          // 🧭 The matcher KNOWS the far wall — it just aimed the chain at it.
          // Stashing it (and the lateral) is what makes the published pairing
          // fully described before anyone ever walks through — and the WALL is
          // what the arrival trusts; for a hypothetical the id is only a name.
          st.farWall = best!.door.wall;
          st.farLateral = best!.door.lateral;
        }
        // Fire the normal INITIATE path (all its gates apply).
        document
          .getElementById("docking-request-btn")
          ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
  }

  /** 🗺️ Repopulate the known-modules picker from the station atlas (every
   *  entry holding an address, current room excluded, most recent first). */
  private renderKnownModules(): void {
    const sel = document.getElementById(
      "docking-known-modules",
    ) as HTMLSelectElement | null;
    if (!sel) return;
    const currentId =
      (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? "";
    const entries = Object.values(readAtlas())
      .filter((e) => e.seed && e.roomId !== currentId)
      // 🗄️ Same rule as atlas retention: first-hand rooms before gossip-only
      // ones. This list is SLICED to 24, so sorting it by the peer-written
      // `lastSeen` let a peer's fresh gossip crowd the player's own visited
      // modules out of the picker entirely (#144).
      .sort(compareAtlasRecency)
      .slice(0, 24);
    sel.innerHTML =
      '<option value="">🗺️ … or pick a KNOWN MODULE</option>' +
      entries
        .map((e) => {
          const esc = (s: string) =>
            s
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/"/g, "&quot;");
          return `<option value="${esc(e.seed!)}">${esc(e.name)} · ${esc(e.roomId.slice(0, 10))}</option>`;
        })
        .join("");
    sel.style.display = entries.length > 0 ? "block" : "none";
  }

  /** Refund + drop an untouched prefill chain (see untouchedPrefills docs). */
  private discardUntouchedPrefill(
    doorId: "north" | "south" | "east" | "west",
  ): void {
    if (!this.untouchedPrefills.delete(doorId)) return;
    const state = this.doorState.get(doorId);
    if (!state || state.pairedSuccessfully || !state.segments?.length) return;
    refundForSegments(state.segments);
    state.segments = undefined;
  }

  /**
   * Sync Status LED spheres in 3D coordinates based on locks and pairing
   * signals, and tint the emissive 'frameGlow' strips to match:
   * pending amber, paired green, locked red, otherwise cyan.
   */
  private syncLEDStatus(doorId: string, state: DockingState) {
    const group = this.doorObjects.get(doorId);
    if (!group) return;

    let ledColor = 0x1e88e5; // Blue (idle/unlocked)
    let glowColor = 0x00e5ff; // Cyan (idle/unlocked)
    if (state.pairingPending && !state.pairedSuccessfully) {
      ledColor = 0xffb300;
      glowColor = 0xffb300; // Yellow/Orange
    } else if (state.pairedSuccessfully) {
      ledColor = 0x00e676;
      glowColor = 0x00e676; // Green
    } else if (state.locked) {
      ledColor = 0xff1744;
      glowColor = 0xff1744; // Red
    }

    const led = group.getObjectByName("ledStatus") as THREE.Mesh | undefined;
    if (led && led.material instanceof THREE.MeshBasicMaterial) {
      led.material.color.setHex(ledColor);
    }

    group.traverse((child) => {
      if (child.name === "frameGlow") {
        const mat = (child as THREE.Mesh).material;
        if (mat instanceof THREE.MeshBasicMaterial) mat.color.setHex(glowColor);
      }
    });
  }

  /**
   * Execute inbound request triggers
   */
  public receiveInboundPairingRequest(
    doorId: "north" | "south" | "east" | "west",
    targetAddr: string,
  ) {
    const state = this.doorState.get(doorId);
    if (state) {
      state.connectedRoomAddress = seedWithoutCards(targetAddr);
      state.pairingPending = true;
      // 🚪 A peer's request: only an address, never which of its doors — so it
      // can never prove it is this door's existing connection. completePairing
      // refuses it, accept or reject, while a live pairing sits on this door.
      state.inboundRequest = true;
      this.syncLEDStatus(doorId, state);

      // Start Flash LED animation inside tick
      this.animateBlinkingIndicator(doorId);
    }
  }

  private animateBlinkingIndicator(
    doorId: "north" | "south" | "east" | "west",
  ) {
    let toggle = false;
    const interval = setInterval(() => {
      const state = this.doorState.get(doorId);
      if (!state || !state.pairingPending || state.pairedSuccessfully) {
        clearInterval(interval);
        return;
      }

      const group = this.doorObjects.get(doorId);
      const led = group?.getObjectByName("ledStatus") as THREE.Mesh | undefined;
      if (led && led.material instanceof THREE.MeshBasicMaterial) {
        toggle = !toggle;
        led.material.color.setHex(toggle ? 0xffb300 : 0x111625); // flash yellow vs dark
      }
    }, 450);
  }

  public completePairing(
    doorId: "north" | "south" | "east" | "west",
    accept: boolean,
  ) {
    const state = this.doorState.get(doorId);
    if (!state) return;

    // 🚀 #30 SH3 (PR #134 audit MAJOR): the LOAD-BEARING flight-state gate for
    // every pairing completion. INITIATE and ACCEPT each carry an early UX
    // check that surfaces the refusal reason in the user's face, but a REMOTE
    // request may have gone PENDING before the commander DEPARTed — the
    // ACCEPT click still funnels through here, and the auto-accept branch of
    // INITIATE calls this too. Enforcing the invariant on the shared seam
    // covers those and every future caller (a scripted accept, a background
    // reconcile, a headless test) without requiring each one to re-derive the
    // rule. Rejection is not a state advance: an accept refused here leaves
    // the pending request intact so the far peer sees it time out /
    // withdraw, matching today's "silent no-op" refusal shape for owner-gated
    // paths. The pure predicate lives in shipDoc.ts (testable without a doc).
    if (accept) {
      const flightGate = pairingAllowedByFlight(readResolvedFlight());
      if (!flightGate.ok) {
        console.warn(
          `[docking] refused ACCEPTED pairing on ${doorId} — ship is ${flightGate.status} (SH3 gate)`,
        );
        return; // leave pairingPending alone; the request is not consumed
      }
      // 🚚 Nor while either end's station is between planets (stationMove.ts):
      // this room, and the room the request comes from.
      // A peer's address that does not parse refuses the pairing (left
      // pending, like the other refusals here), never throws out of ACCEPT.
      let farRoom = '';
      try {
        farRoom = state.connectedRoomAddress ? roomIdFromSeed(state.connectedRoomAddress) : '';
      } catch (err) {
        console.warn(`[docking] refused ACCEPTED pairing on ${doorId} — unreadable address`, err);
        return;
      }
      if (dockLockedByMove([this.roomNow(), farRoom], Date.now())) {
        console.warn(`[docking] refused ACCEPTED pairing on ${doorId} — station in transit`);
        return;
      }
      if (doorHeldBy(doorId)) {
        console.warn(`[docking] refused ACCEPTED pairing on ${doorId} — the robots are at work there`);
        return;
      }
    }

    // 🚪 ONE VESTIBULE PER DOOR: a request that lands on a door with a LIVE
    // pairing may neither be accepted (that would overwrite the record) nor
    // rejected the ordinary way (the REJECTED publish deletes the door's
    // record — i.e. the EXISTING connection, not the request; review, round
    // 4). "Lands on a live pairing" means: a different module's address, OR
    // any INBOUND request at all — a peer's request carries only an address,
    // never which of its doors it is from, so a request from the same
    // module's OTHER door is indistinguishable from a refresh of this very
    // connection and must be refused too (review, round 6). Only our own
    // INITIATE to the same address (re-publishing geometry) may proceed.
    // Either way the existing connection is untouched: the local state is
    // restored from the record and the request simply cannot land here.
    {
      // ⚓ #163: this one door, read itself — the capped snapshot could hide
      // the live connection this guard exists to protect.
      const own = readDoor(doorId);
      if (
        own?.paired &&
        own.connectedRoomAddress &&
        (own.connectedRoomAddress !== state.connectedRoomAddress ||
          state.inboundRequest === true)
      ) {
        if (accept) {
          alert(
            "This door already has a vestibule to another module — undock it before accepting a new connection.",
          );
        }
        state.pairingPending = false;
        state.pairedSuccessfully = true;
        state.connectedRoomAddress = own.connectedRoomAddress;
        state.segments = own.segments;
        state.farDoor = own.farDoor;
        state.farWall = own.farWall;
        state.farLateral = own.farLateral;
        state.farYawDeg = own.farYawDeg;
        state.transient = own.transient === true;
        state.dockedAt = own.dockedAt;
        state.locked = false;
        this.syncLEDStatus(doorId, state);
        return;
      }
    }

    state.pairingPending = false;
    state.pairedSuccessfully = accept;

    if (accept) {
      // ⚓ A staged mating half is spent: it went with the far door.
      state.dockMatePaid = false;
      this.removeProvisionGhost(); // the real module replaces the hypothesis
      state.locked = false; // Open door on success
      // 🧭 Best-effort far wall at pairing time: the atlas may already gossip
      // the far room's door geometry (someone stood there and harvested it).
      // Resolved BEFORE the publish below fires, so the record leaves this
      // client fully described when it can; the first walk-through's mirror
      // fills it in when it cannot.
      if (!state.farWall) state.farWall = this.farWallFor(state) ?? undefined;
      this.syncLEDStatus(doorId, state);
      this.drawAdjacentRoomProjection(doorId);
      this.openDoor(doorId);
    } else {
      state.connectedRoomAddress = "";
      // Vestibule-findings fix (ghost residue): a REJECTED connection's working
      // chain must not linger as a ghost tube on an unpaired door — refund the
      // parts and drop it. The far geometry goes with it — it described the
      // connection that was just refused (F2, redo review).
      // ⚓ A dock chain refunds only a PAID mating half (refundWorkingChain).
      this.refundWorkingChain(state);
      state.segments = undefined;
      state.dockedAt = undefined;
      state.farDoor = undefined;
      state.farWall = undefined;
      state.farLateral = undefined;
      this.syncLEDStatus(doorId, state);
    }

    if (this.onPairingStatusChangedCallback) {
      this.onPairingStatusChangedCallback(
        doorId,
        accept ? "ACCEPTED" : "REJECTED",
      );
    }
  }

  /**
   * #64: apply a pairing ANOTHER user in the room made, delivered via the shared
   * `doors` doc. Mirrors completePairing's accept branch (open door, draw the
   * adjacent-module projection, mark paired so transitReady passes) but does NOT
   * fire onPairingStatusChanged — that callback publishes to the doc, and a remote
   * apply must never re-publish (it would loop). Idempotent: re-applying the same
   * pairing is a no-op (drawAdjacentRoomProjection guards on adjacentRooms.has).
   */
  public applyRemotePairing(
    doorId: string,
    address: string,
    geometry?: {
      segments?: ConnectorSegment[];
      farDoor?: string;
      farWall?: DoorWall;
      farLateral?: number;
      farYawDeg?: 0 | 45;
      transient?: boolean;
      dockedAt?: number;
    },
  ): void {
    // 🚪 CREATE the state when it is missing rather than silently dropping the
    // pairing (repro'd owner bug, 2026-08-11: module round trip). The door
    // STATE map is a singleton across rooms, and entering another room removes
    // this room's door groups — removeDoorGroup deletes their states with
    // them. On the way back the sync burst fires the doors observer BEFORE the
    // layout observer, so this ran against a deleted state and no-opped; the
    // layout reconcile then rebuilt the door with a FRESH unpaired state and
    // nothing ever re-applied — doc paired, room showing "no module
    // connected", vestibule and projection gone. Creating the state here makes
    // the two observer orders converge: apply-then-rebuild keeps this state
    // (buildDoorGroup only seeds when absent, and reopens the leaves of a
    // retained PAIRED state); rebuild-then-apply fills the fresh one and the
    // openDoor below finds a live group.
    const state = this.ensureDoorState(doorId);
    // #62 P2: idempotency must diff the GEOMETRY too — a post-pairing chain
    // edit rewrites the record with the same address, and every client must
    // pick it up (P3 rebuilds the chain + reposes the projection on change).
    const sameGeometry =
      JSON.stringify(state.segments ?? null) ===
        JSON.stringify(geometry?.segments ?? null) &&
      state.farDoor === geometry?.farDoor &&
      // farWall in the diff, or the record gaining a wall (the first
      // walk-through's mirror enriching an auto pairing) would never re-apply
      // and the projection would keep its unrotated pose until a reload.
      state.farWall === geometry?.farWall &&
      state.farLateral === geometry?.farLateral &&
      state.farYawDeg === geometry?.farYawDeg &&
      // ⚓ A re-dock to the same berth is the same geometry with a new stamp.
      state.dockedAt === geometry?.dockedAt;
    if (
      state.pairedSuccessfully &&
      state.connectedRoomAddress === address &&
      sameGeometry
    )
      return;
    state.connectedRoomAddress = seedWithoutCards(address);
    state.segments = geometry?.segments;
    state.farDoor = geometry?.farDoor;
    state.farWall = geometry?.farWall;
    state.farLateral = geometry?.farLateral;
    state.farYawDeg = geometry?.farYawDeg;
    state.transient = geometry?.transient === true; // #67 D2
    state.dockedAt = geometry?.dockedAt; // ⚓ #163
    // ⚓ A staged mating half is spent the moment a pairing lands on the door
    // (ours, published by another of our tabs, or a peer's).
    state.dockMatePaid = false;
    state.pairingPending = false;
    state.pairedSuccessfully = true;
    state.locked = false;
    // 🧭 A remote accept replaces this door's placement hypothesis with the
    // real module — the local INITIATE path clears it in completePairing,
    // but no pane repaint runs on this path, so clear it here.
    if (this.provisionGhost?.userData.doorId === doorId)
      this.removeProvisionGhost();
    this.syncLEDStatus(doorId, state);
    this.drawAdjacentRoomProjection(doorId);
    this.openDoor(doorId);
  }

  /**
   * #64: reverse a pairing removed from the shared `doors` doc (unpair) — tear the
   * projection down, close + re-lock the door. No-op on an already-unpaired door,
   * and (like applyRemotePairing) never fires the publish callback.
   */
  public clearRemotePairing(doorId: string): void {
    const state = this.doorState.get(doorId);
    if (!state || !state.pairedSuccessfully) return;
    state.pairedSuccessfully = false;
    state.pairingPending = false;
    state.connectedRoomAddress = "";
    state.segments = undefined;
    state.farDoor = undefined;
    state.farWall = undefined;
    state.farLateral = undefined;
    state.farYawDeg = undefined;
    state.transient = false;
    state.dockedAt = undefined;
    state.dockMatePaid = false;
    state.locked = true;
    this.removeAdjacentRoomProjection(doorId);
    this.closeDoor(doorId);
    this.syncLEDStatus(doorId, state);
  }

  /** Remove + dispose the adjacent-module gray-box projection (inverse of
   *  drawAdjacentRoomProjection). */
  private removeAdjacentRoomProjection(doorId: string): void {
    const adj = this.adjacentRooms.get(doorId);
    if (!adj) return;
    this.roomsGroup.remove(adj);
    adj.geometry.dispose();
    if (adj.material instanceof THREE.Material) adj.material.dispose();
    this.adjacentRooms.delete(doorId);
  }

  /**
   * Request the door leaves to slide open. onComplete fires exactly once when
   * both leaves reach the open position. A newer opposite-direction request
   * on the same door overwrites the in-flight slide (its onComplete is
   * dropped); a same-direction request chains the callbacks instead.
   */
  public openDoor(doorId: string, onComplete?: () => void): void {
    this.startSlide(doorId, true, onComplete);
  }

  /** Request the door leaves to slide closed. */
  public closeDoor(doorId: string, onComplete?: () => void): void {
    this.startSlide(doorId, false, onComplete);
  }

  /**
   * 🚪 #159: where the hull must stand open — one entry per door whose leaves
   * are not shut, at the pose its FRAME is hung from (poseForDoor, the very
   * call repositionDoorGroups places the group with). Membership is the frames
   * that exist and position is where they are, so an aperture can only ever
   * sit behind its own frame: a removed door heals the wall, a moved one takes
   * its opening with it. `lateral` is the along-wall WORLD coordinate, which is
   * what the hull's faces are measured in.
   */
  public ajarDoorFrames(): Array<{ wall: DoorWall; lateral: number }> {
    const out: Array<{ wall: DoorWall; lateral: number }> = [];
    for (const id of this.doorObjects.keys()) {
      if (!this.isDoorAjar(id)) continue;
      const pose = this.poseForDoor(id);
      out.push({ wall: pose.wall, lateral: pose.tangent === "x" ? pose.x : pose.z });
    }
    return out;
  }

  /** 🚪🔒 Is this door built and its leaves fully shut (the airlock seal)? */
  public isDoorShut(doorId: string): boolean {
    return this.doorObjects.has(doorId) && !this.isDoorAjar(doorId);
  }

  /** 🚪🔒 Put this door's leaves straight to shut, dropping any slide in
   *  flight (and its callback). For the airlock: a door the join opened behind
   *  the seal must be shut again before the player is staged in front of it. */
  public snapDoorShut(doorId: string): void {
    const group = this.doorObjects.get(doorId);
    const left = group?.getObjectByName("leftLeaf");
    const right = group?.getObjectByName("rightLeaf");
    if (!left || !right) return;
    this.slideAnims.delete(doorId);
    left.position.x = -DOOR_LEAF_SHUT_OFFSET;
    right.position.x = DOOR_LEAF_SHUT_OFFSET;
    this.doorApertureListener?.();
  }

  /**
   * 🚪 #159: are this door's leaves anywhere but fully shut — open, opening or
   * closing? The hull is cut open behind exactly these doors. Behind SHUT
   * leaves the wall stays whole: they meet at a deliberate 4 cm seam, and a cut
   * wall shows through it as a bright hairline down the middle of every closed
   * door.
   */
  private isDoorAjar(doorId: string): boolean {
    // Opening counts from its first frame, so the wall parts WITH the leaves.
    if (this.slideAnims.get(doorId)?.openTarget === DOOR_LEAF_OPEN_OFFSET)
      return true;
    // Otherwise shut or closing, and the leaves say which — update() is the
    // only writer of their position, and snaps it exactly on landing.
    const left = this.doorObjects.get(doorId)?.getObjectByName("leftLeaf");
    return !!left && Math.abs(left.position.x + DOOR_LEAF_SHUT_OFFSET) >= 0.01;
  }

  /**
   * 🚪 #159: `cb` fires whenever ajarDoorFrames may have changed — a slide
   * starting or landing (isDoorAjar), a frame re-posed or removed. This
   * system owns the frames, so it is the one that says so: a caller that moves
   * them (repositionDoorGroups has more than one) cannot forget to. One
   * listener — the world's hull, which re-checks cheaply and only re-cuts on a
   * real change.
   */
  public onDoorApertureChange(cb: () => void): void {
    this.doorApertureListener = cb;
  }

  /**
   * Set the room's ENTRY access mode (public-doors feature) and tint every
   * door's status LED so a visitor reads the room's openness at any threshold:
   * green = PUBLIC (anyone enters), amber = PASS (anyone with the link —
   * today's default), red = KEYED (granted keys only; enforced once keyed
   * identity ships). Driven from the roomInfo observer; distinct from the
   * per-door pairing/lock the docking terminal manages. Idempotent.
   */
  public setAccessMode(mode: "public" | "pass" | "keyed"): void {
    this.accessMode = mode;
    const color =
      mode === "public" ? 0x00e676 : mode === "keyed" ? 0xff1744 : 0xd4a84b;
    for (const group of this.doorObjects.values()) {
      const led = group.getObjectByName("ledStatus") as THREE.Mesh | null;
      const mat = led?.material as THREE.MeshBasicMaterial | undefined;
      if (mat?.color) mat.color.setHex(color);
    }
  }

  /** The current room entry access mode (public-doors feature). */
  public getAccessMode(): "public" | "pass" | "keyed" {
    return this.accessMode;
  }

  private startSlide(
    doorId: string,
    open: boolean,
    onComplete?: () => void,
  ): void {
    const group = this.doorObjects.get(doorId);
    if (!group) return; // no door built — the caller's timeout handles it
    // 🚪 #91: one door size, so the slide targets are shared constants derived
    // from the opening width (they used to be per-size literals here).
    const openTarget = open ? DOOR_LEAF_OPEN_OFFSET : DOOR_LEAF_SHUT_OFFSET;

    // Same-direction overwrite: chain the in-flight onComplete (old first) so
    // an external open (keypad unlock, pairing accept) can't drop a waiting
    // player's door-opened callback. Opposite-direction overwrites still drop
    // the old callback — that completion will never be reached.
    const prev = this.slideAnims.get(doorId);
    if (prev && prev.openTarget === openTarget && prev.onComplete) {
      const prevCb = prev.onComplete;
      const nextCb = onComplete;
      onComplete = nextCb
        ? () => {
            prevCb();
            nextCb();
          }
        : prevCb;
    }

    this.slideAnims.set(doorId, { openTarget, onComplete });
    this.doorApertureListener?.(); // 🚪 #159: an opening door is ajar from now
  }

  /**
   * Advance in-flight leaf slides. Driven from World.update — no detached
   * requestAnimationFrame loops, so completion can be signalled reliably.
   */
  public update(deltaTime: number): void {
    if (this.slideAnims.size === 0) return;
    let landed = false;
    for (const [doorId, anim] of Array.from(this.slideAnims.entries())) {
      const group = this.doorObjects.get(doorId);
      const left = group?.getObjectByName("leftLeaf");
      const right = group?.getObjectByName("rightLeaf");
      if (!left || !right) {
        this.slideAnims.delete(doorId);
        continue;
      }
      const step = this.SLIDE_SPEED * deltaTime;
      left.position.x = moveToward(left.position.x, -anim.openTarget, step);
      right.position.x = moveToward(right.position.x, anim.openTarget, step);
      if (
        Math.abs(left.position.x + anim.openTarget) < 0.01 &&
        Math.abs(right.position.x - anim.openTarget) < 0.01
      ) {
        left.position.x = -anim.openTarget;
        right.position.x = anim.openTarget;
        this.slideAnims.delete(doorId);
        landed = true;
        if (anim.onComplete) anim.onComplete();
      }
    }
    if (landed) this.doorApertureListener?.(); // 🚪 #159: a door that shut is no longer ajar
  }

  /**
   * #51 — screen-lower door transparency in the isometric view. Doors on the
   * camera-facing walls occlude the room interior, so their leaves + frames
   * ease to FACING_FADE_OPACITY while:
   *   - `enabled` (ortho room view live: zoom 2–4, no morph, no device focus),
   *   - the wall's outward normal points toward the camera azimuth (the rig's
   *     current 45° detent — rotation changes WHICH doors are screen-lower),
   *   - and the door is not `activeDoorId` (a walk-through/transit in
   *     progress restores full opacity for the crossing).
   * Called once per frame from World.update, right after update().
   */
  public updateFacingFade(
    deltaTime: number,
    enabled: boolean,
    activeDoorId: DoorId | null,
  ): void {
    // Camera XZ direction for the current detent: the base isometric offset
    // sits on the +X/+Z diagonal (renderer/zoom convention), swung by the
    // rig's snapped yaw — x' = (cosθ+sinθ)/√2, z' = (cosθ−sinθ)/√2.
    const yaw = getCameraYaw();
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const camX = (c + s) * Math.SQRT1_2;
    const camZ = (c - s) * Math.SQRT1_2;

    for (const [doorId, mats] of this.doorFadeMats) {
      const yaw = this.poseForDoor(doorId).outwardYaw;
      const n = { x: Math.sin(yaw), z: Math.cos(yaw) };
      // 45° detents yield dots of 0 / ±0.707 / ±1 — 0.3 splits camera-facing
      // walls (0.707, 1) from side-on and far walls (0, negatives).
      const facing = n.x * camX + n.z * camZ > 0.3;
      const target =
        enabled && facing && activeDoorId !== doorId
          ? DoorDockingPortSystem.FACING_FADE_OPACITY
          : 1.0;

      const current = this.doorFadeOpacity.get(doorId) ?? 1;
      if (current === target) continue;
      let next = current + (target - current) * Math.min(1, 8 * deltaTime);
      if (Math.abs(next - target) < 0.01) next = target;
      this.doorFadeOpacity.set(doorId, next);
      const transparent = next < 0.999;
      for (const mat of mats) {
        mat.opacity = next;
        // three.js compiles an opaque material with its alpha forced to 1 and
        // doesn't recompile on a `transparent` flip alone, so a door first
        // drawn solid (a far wall before the view turned) stayed solid.
        if (mat.transparent !== transparent) {
          mat.transparent = transparent;
          mat.needsUpdate = true;
        }
        // A faint door is no cover for what is drawn after it (🧬 the baths of a quad vat).
        mat.depthWrite = !transparent;
      }
    }
  }

  /** Read-only access to the PORT pairing a door serves (doorState map is
   *  private). 🚪↔🛰️ #28 S3: pairing/lock/transit are PORT concerns — resolve
   *  the door to its port through portForDoor (identity today; geometric door↔
   *  port alignment in slice 5), so every caller reads port-keyed state via
   *  this one hop and the alignment lands as a single-function change. */
  public getDockingState(doorId: string): DockingState | null {
    return this.doorState.get(portForDoor(doorId)) ?? null;
  }

  /**
   * Render "Gray Box" Projection of the connected room outside the doorway
   */
  private drawAdjacentRoomProjection(doorId: string) {
    // #62 P3: the projection is POSED FROM THE CONNECTION RECORD — the far
    // room's box sits at the folded chain's exit (at its angle) instead of the
    // old hardcoded cardinal 15.2. Legacy pairings (no segments) get the exact
    // pre-#62 pose from the same pure function. Rebuild-on-diff: a chain edit
    // re-runs this via applyRemotePairing's geometry diff, so an existing box
    // drawn with the SAME geometry stays; a different one is disposed+redrawn.
    const state = this.doorState.get(doorId);
    // The key is the POSE itself — a record gaining its far wall (the first
    // walk-through's mirror enriching an auto pairing) re-applies precisely so
    // this redraw can re-pose it (F6, redo review).
    const { x, z, rotY } = this.moduleAt(doorId, state);
    const poseKey = JSON.stringify([x, z, rotY]);
    const existing = this.adjacentRooms.get(doorId);
    if (existing) {
      if (existing.userData.poseKey === poseKey) return; // unchanged — keep it
      this.removeAdjacentRoomProjection(doorId);
    }

    // Establish scale boundaries equal to active lounge (12x12 plane)
    const roomGeo = new THREE.BoxGeometry(11.8, 4.0, 11.8);
    // Translucent grey wireframe box represents the un-rendered, connected remote room
    const roomMat = new THREE.MeshStandardMaterial({
      color: 0x5a5d64,
      roughness: 0.9,
      transparent: true,
      opacity: 0.45,
      wireframe: false,
    });

    const adjRoom = new THREE.Mesh(roomGeo, roomMat);
    adjRoom.position.set(x, 2, z);
    adjRoom.rotation.y = rotY;
    adjRoom.userData.poseKey = poseKey;
    // 👻 Owner request: the grey boxes read as huge dark pillars looming over
    // the room's open edges — keep the OBJECT (pairing/transit logic keys off
    // adjacentRooms, and the pose still marks where the far room sits) but
    // never render it.
    adjRoom.visible = false;

    this.roomsGroup.add(adjRoom);
    this.adjacentRooms.set(doorId, adjRoom);

    console.log(
      `📡 Rendered "Gray Box" projection of external capsule outside ${doorId.toUpperCase()} portal`,
    );
  }

  // Bind Listeners
  public onConnectionRequest(cb: (doorId: string, address: string) => void) {
    this.onConnectionRequestCallback = cb;
  }

  public onPairingStatusChanged(cb: (doorId: string, status: string) => void) {
    this.onPairingStatusChangedCallback = cb;
  }

  /**
   * 🧭 The far door's WALL for a pairing: the record's own farWall when a
   * walk-through's mirror (or an informed INITIATE) wrote one, else the far
   * room's gossiped door geometry from the atlas, else null — "unknown", which
   * renders as no rotation. NEVER inferred from the far door's id: an id names
   * a door, it does not place one.
   */
  /**
   * 🚪 Who already has a vestibule on the far room's door this pairing is
   * aimed at — the room id, or null when the atlas knows of none. Three
   * places a claim can live: the far room's own record for that door id; a
   * paired door of the far room within MIN_DOOR_GAP of the aimed wall +
   * lateral (a hypothetical's compass id names no real door, its geometry
   * does); and any OTHER room's record whose far end is that door, unless the
   * far room has its own record of that connection. "auto" (no id, no wall)
   * cannot be checked here — the arrival enforces it.
   */
  private farDoorTakenBy(
    farRoomId: string,
    farDoor?: string,
    farWall?: DoorWall,
    farLateral?: number,
  ): { roomId: string; doorId?: string } | null {
    const atlas = readAtlas();
    const farDoors = atlas[farRoomId]?.doors ?? {};
    // Geometry decides whenever the wall is known; the id decides only when
    // it is all we have. A farDoor id may be a wall-centre hypothetical's
    // compass guess that the far room hangs on another wall — trusting it
    // first would refuse a free wall because a DIFFERENT door carries the
    // name, or clear a taken one (review, round 2).
    // The answer names the claimant's DOOR as well as its room, so the caller
    // can exempt exactly this door's own existing connection and nothing
    // else — another door of the same room is a second vestibule too
    // (review, round 3).
    const nearOnWall = (wall?: DoorWall, lateral?: number) =>
      wall === farWall && Math.abs((lateral ?? 0) - (farLateral ?? 0)) < MIN_DOOR_GAP;
    if (farWall) {
      for (const d of Object.values(farDoors)) {
        if (d?.targetRoomId && nearOnWall(d.wall, d.lateral))
          return { roomId: d.targetRoomId, doorId: d.farDoor };
      }
    } else if (farDoor && farDoors[farDoor]?.targetRoomId) {
      return { roomId: farDoors[farDoor].targetRoomId, doorId: farDoors[farDoor].farDoor };
    }
    for (const [otherId, entry] of Object.entries(atlas)) {
      if (otherId === farRoomId) continue;
      for (const [odid, od] of Object.entries(entry?.doors ?? {})) {
        if (!od || od.targetRoomId !== farRoomId || farDoorBack(atlas, otherId, od)) continue;
        const taken = farWall
          ? nearOnWall(od.farWall, od.farLateral)
          : !!farDoor && od.farDoor === farDoor;
        if (taken) return { roomId: otherId, doorId: odid };
      }
    }
    return null;
  }

  /**
   * 🧭 Where the module a door's connection leads to stands, and its size when
   * the atlas knows it. ONE pose for every gate and view, the one atlasLayout
   * composes with: a check at a centre metres from where the module is drawn
   * passes what it should refuse (reviews, rounds 7 and 9).
   */
  private moduleAt(
    doorId: string,
    c: Pick<DockingState, "segments" | "farDoor" | "farWall" | "farLateral"> & { connectedRoomAddress?: string } | undefined,
    roomId = c?.connectedRoomAddress ? roomIdFromSeed(c.connectedRoomAddress) : "",
  ): PlacedModule {
    const atlas = readAtlas();
    const record = readDoor(doorId);
    const door = {
      targetRoomId: roomId, farDoor: c?.farDoor, farWall: c?.farWall, farLateral: c?.farLateral,
      farDims: record?.paired ? record.farDims : undefined,
    };
    const { farWall, farLateral } = farEndOf(atlas, this.roomNow(), door);
    return moduleOnDoor(doorId, { segments: c?.segments, farWall, farLateral }, dimsBehind(atlas, door));
  }

  private farWallFor(state: DockingState | undefined): DoorWall | null {
    if (!state) return null;
    if (state.farWall) return state.farWall;
    if (state.farDoor && state.connectedRoomAddress) {
      const rid = roomIdFromSeed(state.connectedRoomAddress);
      const w = readAtlas()[rid]?.doors[state.farDoor]?.wall;
      if (w) return w;
    }
    return null;
  }

  /** #67 D1: passage check for walk-through/transit (world.ts consults this
   *  before offering the door sequence). */
  public canPass(doorId: string): boolean {
    // 🚪↦ ONE-WAY doors (owner request): this is the DEPARTURE/local-crossing
    // gate (walkthroughs + FP auto-doors) — an IN-only door refuses guest
    // departures (travelers may only come IN through it). OUT-only arrivals
    // are the turnstile's job (world.completeAdapterArrival). Owners pass
    // both ways, always: but nobody into a module that is coming apart.
    if (this.comingApart(doorId)) return false;
    if (this.isRoomOwner()) return true;
    const p = readDoorPolicy(doorId);
    return p.passage === "public" && p.oneWay !== "in";
  }

  /** 🧱 #66 S1: slide each door's 3D group (frame + leaves + keypad ride the
   *  same group) along its wall by the placement delta. Legacy group lateral
   *  is 0 for every door, so position = delta directly. */
  /**
   * 👻🏊 Outdoor open-air mode: ghost every door group down to a faint
   * translucent silhouette (like the entrance glass) so the pool deck reads
   * unobstructed — doors stay raycastable/clickable for transit. Restores the
   * stored opacities when off. Writes userData.baseOpacity so the morph/zoom
   * fade machinery converges to the ghost value instead of fighting it.
   */
  public setGhostDoors(on: boolean): void {
    for (const [, group] of this.doorObjects) {
      group.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        const mats = Array.isArray(child.material)
          ? child.material
          : [child.material];
        for (const mat of mats) {
          const m = mat as THREE.Material & {
            opacity: number;
            transparent: boolean;
          };
          if (on) {
            if (m.userData.ghostPrev === undefined) {
              m.userData.ghostPrev = {
                opacity: m.opacity,
                baseOpacity: m.userData.baseOpacity as number | undefined,
                transparent: m.transparent,
                depthWrite: m.depthWrite,
              };
            }
            const prev = m.userData.ghostPrev as {
              opacity: number;
              baseOpacity?: number;
            };
            const target = Math.min(0.16, prev.baseOpacity ?? 1);
            m.transparent = true;
            m.depthWrite = false;
            m.userData.baseOpacity = target;
            m.opacity = Math.min(m.opacity, target);
          } else if (m.userData.ghostPrev !== undefined) {
            const prev = m.userData.ghostPrev as {
              opacity: number;
              baseOpacity?: number;
              transparent: boolean;
              depthWrite: boolean;
            };
            delete m.userData.ghostPrev;
            m.transparent = prev.transparent;
            m.depthWrite = prev.depthWrite;
            if (prev.baseOpacity === undefined) delete m.userData.baseOpacity;
            else m.userData.baseOpacity = prev.baseOpacity;
            m.opacity = prev.opacity;
          }
        }
      });
    }
  }

  public repositionDoorGroups(
  ): void {
    // 🚪 #18: no delta parameter — every group re-poses from the records.
    for (const [id, group] of this.doorObjects) {
      const pose = this.poseForDoor(id);
      group.position.set(pose.x, 2, pose.z);
      group.rotation.y = pose.frameYaw;
    }
    // 🚪 #159: an open door's aperture is cut where its frame WAS. Every
    // re-pose says so here, whoever asked for it — a door reconcile, a room
    // resize, or applyRoomVisuals re-reading the records under a new legacy
    // layout kind (review of #160).
    this.doorApertureListener?.();
  }

  public refreshDoorInteractivity(): void {
    for (const [id, group] of this.doorObjects) {
      const enabled = findDoor(id)?.enabled === true;
      group.traverse((child) => {
        if (child.userData.doorBodyCandidate !== true) return;
        child.userData.isDoorBody = enabled;
      });
    }
  }

  /** 🛰️ Exterior view: edit one chain segment in place (the click-a-joint
   *  BEND editor). Same rights gate + publish path as the keypad chips — the
   *  record rewrites and every client's geometry diff rebuilds the chain.
   *  Returns false when refused (no rights / no such segment). */
  public editChainSegment(
    doorId: "north" | "south" | "east" | "west",
    index: number,
    patch: {
      bendDeg?: number;
      stretch?: number;
      bays?: number;
      skin?: "ribbed" | "solid";
    },
  ): boolean {
    const state = this.doorState.get(doorId);
    if (!state || !state.segments || !state.segments[index]) return false;
    if (!this.canConstruct(doorId)) return false;
    const seg = { ...state.segments[index], ...patch };
    state.segments = state.segments.map((s, i) => (i === index ? seg : s));
    this.untouchedPrefills.delete(doorId);
    this.renderAssemblyStrip(doorId); // keep an open keypad in sync
    this.publishIfPaired(doorId);
    return true;
  }

  /** #62 P4: wire the auto-accept decider (see field docs). */
  public onAutoAcceptCheck(cb: (address: string) => boolean) {
    this.autoAcceptCheckCallback = cb;
  }

  /** Owner gate: wire the "is the local player this room's owner?" decider. */
  public onOwnerCheck(cb: () => boolean) {
    this.ownerCheckCallback = cb;
  }

  /** Wire the PROVISION NEW MODULE minting callback (see field docs). The
   *  chosen room template id (from the door-panel dropdown) is passed through. */
  public onProvisionModule(
    cb: (
      templateId: string,
      parentDoorId?: string,
      placement?: {
        wall: DoorWall;
        lateral: number;
        dims?: RoomDims;
        doorId?: string;
        port?: boolean;
        parts?: ConnectorSegment[];
      },
    ) => Promise<string | null>,
  ) {
    this.provisionModuleCallback = cb;
  }

  /** ⚓ #163: main.ts wires the far-room writer (farDoorWrite.ts). */
  public onFarDockWrite(cb: (req: FarDockRequest) => Promise<FarDockResult>) {
    this.farDockWriter = cb;
  }

  /** 🛂 main.ts asks a gate's owner for a ship, over its line to the gate's
   *  room (a DOCK turned away: askForBerth). */
  public onGateAsk(cb: (ask: GateToAsk) => Promise<GateAsked>) {
    this.gateAsker = cb;
  }

  /** 🚏 main.ts wires the route keeper's rider carve-out (see mayDockHere). */
  public onRouteDockRight(
    cb: ((doorId: string, op: "dock" | "undock", farRoomId: string) => boolean) | null,
  ) {
    this.routeDockRight = cb;
  }

  /** 🖥 Who may fly at the helm (main.ts isLocalHelmPilot): a DOCK or UNDOCK
   *  the helm asks for in helm mode (opts.pilot) goes through for them.
   *  Unwired: no carve-out. */
  private helmPilotCheck: (() => boolean) | null = null;

  private helmPilotRight(): boolean {
    try {
      return this.helmPilotCheck?.() === true;
    } catch {
      return false;
    }
  }

  public onHelmPilotCheck(cb: (() => boolean) | null) {
    this.helmPilotCheck = cb;
  }
}
