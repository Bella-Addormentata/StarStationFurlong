/**
 * Devices — clickable walk-to-and-focus targets DERIVED from the furniture
 * registry (DeviceTemplates on each FurnitureDef; see furniture.ts), plus the
 * focused DOM UI for the M1 room terminal.
 *
 * D0 of issues #33/#35 (brainstorming/device-focus-and-storage-trunk-plan.md):
 * one mechanic for wall computer, desk computer, map table and storage trunk —
 * click device → walk to its front point → face it → the focus camera eases
 * to a first-person framing (deviceFocus.ts) → DeviceUI mounts → exiting
 * returns to the isometric room view.
 *
 * Every device defines:
 *  - front     : walkable stand-point in front of the device (same
 *                computeFront fallback as seats when the preferred point is
 *                blocked by moved furniture)
 *  - faceAngle : 8-way facing TOWARD the device while standing at `front` —
 *                the OPPOSITE of the seats' back-to-the-chair convention
 *                (atan2(nx, nz): +z=0, +x=π/2, -z=π, -x=-π/2)
 *  - eye/anchor: focus-camera pose — eye position and look target framing
 *                the device's screen / work surface
 *
 * DEVICES keeps its array identity: rebuildDevices() refills it in place so
 * it stays in sync after obstacle/grid rebuilds (same pattern as seats.ts).
 */

import * as THREE from 'three';
import { listPlans, planForHelm, planTitle, type FlightPlan } from './flightPlan';
import { setHelmLoadedPlan, setHelmPlanLoader, type HelmPlanAnswer } from './helmPlanLink';
import { FURNITURE, FURNITURE_DEFS, buildDeviceList, itemAabb } from './furniture';
// 🚀 #30 SH1: the helm re-renders its checklist when the furniture doc moves
// (an engine landing while someone reads the status flips the row live).
import { subscribeFurniture as subscribeFurnitureForHelm } from './furnitureDoc';
import { subscribeExterior } from './exteriorDoc';
import { capacityOf, type PropellantGauge } from './propellants';
import { propellantGauges, shipTanks, tanksBySize } from './shipTanks';
// 🚀 #30 SH2 + SH3: fuel level + flight state come from the ship doc; the
// helm is the primary read/write surface for both. Owner-gated at the caller;
// shape-guarded on read (a hostile peer could write any junk).
import {
  CAST_OFF_RENEW_MS,
  canDepart,
  castOffHeldBy,
  clampFuelToCapacity,
  findDestination,
  flightArrived,
  fuelDrawDeficit,
  holdCastOff,
  isFlightRecord,
  readCastOffHold,
  readFlightRecord,
  readFuelLevel,
  readFuelOffRoute,
  readStationBerth,
  releaseCastOff,
  renewCastOff,
  subscribeShip,
  writeFlightRecord,
  writeFuelLevel,
  type FlightRecord,
} from './shipDoc';
// 🚏 A4: while a ferry route runs, its timetable is the flight every reader
// here follows (readResolvedFlight), and REFUEL goes through the route.
import {
  MAX_ROUTE_STOPS, readResolvedFlight, readRouteFlight, readShipRoute, refuelShipRoute, resolveShipFlight,
  routeRulesFlightNow, routeToWire, routeWithoutRun, writeShipRoute,
} from './shipRoute';
import type { ResolvedShipFlight, ShipRoute } from './shipRoute';
// 🚏🧑‍✈️ The helm's ROUTE panel and a person flying the route (slice 4).
import { homeStopOf, isRouteRunning, routeRulesFlight, stopAt, stopPairWindow, type RouteFlight } from './pilotRoute';
import { LOADS, LOAD_HINTS, LOAD_WORDS, LONGEST_CHOICES, UNLOADS, UNLOAD_HINTS, UNLOAD_WORDS, loadOf, longestOf, longestWords, ordersWords, unloadOf } from './cargoOrders';
import type { Load, Unload } from './cargoOrders';
import { loadAboard } from './loaderHere';
import {
  ROUTE_WAIT_CHOICES,
  addDraftStop, checkRouteDraft, choiceIndexFor, departRouteFromHelm, describeGateChoice, describeRouteProblem,
  describeRouteStartRefusal, draftFromRoute, draftLegAfter, formatClock, formatRouteSpan, formatWait,
  handOverRoute, helmFlightFigures, moveDraftStop, pauseRouteFromHelm, readHelmCheckpoints, refreshDraftStops,
  removeDraftStop, resumeRouteFromHelm, resumeStopIndex, routeDepartLine, routeDepartState, routeEndStopIndex, routeFromDraft,
  routeHelmView, routeNoteStands, routePathLabel, routeRenderKey, routeStartRefusal, routeStatusLine, routeStopCandidates,
  routeStopIndexAt, type RouteNoteTie,
  loadingWords, setDraftAnyGate, setDraftBerth, setDraftOrders, setDraftWait, skipRouteStop, startRouteFromHelm, stopRouteFromHelm,
  type RouteDraft, type RouteStopCandidate,
} from './helmRoute';
// 🛰️ #30 SH3: destinations are the other stations orbiting this planet.
import {
  adriftPlace, destinationsFrom, flightCapable, followsFlightRecord, groundedBy, isKnownStation, localStationId, planHop,
  stationHere, withStationSnapshot, type HopPlan, type StationDestination,
} from './stationDirectory';
import { atlasComponent, dismantledRoomIds, readAtlas as readStationAtlas, subscribeSharedAtlas } from './stationAtlas';
import { StationPlanView } from './stationPlanView';
import { createPlotView3D } from './mapPlot3d';
import {
  TUG_MIN_ENGINES,
  describeMove,
  describeTowRefusal,
  formatLongSpan,
  isMoveActive,
  isTowing,
  towHoldsDock,
  otherPlanets,
  planStationTow,
  quoteTow,
  readMoveFuelDrawn,
  roomMovesKnown,
  subscribeStationMove,
  writeStationMove,
} from './stationMove';
import type { TowContext } from './stationMove';
import {
  currentRoomId, dockedStationFor, listStations as listStationRecordsNow, planetById, stationAmongRocks, stationInTransit, stationsAroundPlanet,
} from './stations';
import { currentStation, listStations as listStationRecords, type StationRecord } from './stations';
// 🛬 #30 SH3: DEPART casts off (remembering the berth); arrival re-docks.
import {
  berthPairings,
  berthsToCastOff,
  castOffPlaces,
  castOffRefusal,
  detachBerth,
  releaseEveryDock,
  rememberBerthHere,
  completeArrival,
  pickedBerth,
  planArrivalDock,
  resolveRememberedBerth,
  shipLocationId,
  type ArrivalOutcome,
  type ShipDockingApi,
} from './shipArrival';
import type { DockAnswer } from './dockRules';
import { SITES, digSite, digStay, sitesFrom } from './digSites';
import { digStayOf } from './digStop';
import { emptyHoppers } from './hoppers';
// 🕹️ Free flight (issue 203): a person flies the ship by hand and docks with
// AUTO-DOCK.
import { parkCost, parkPose, readout as freeReadout } from './freeFlight';
import {
  freeStationsAround, isStationOwnRoom, keepStationPark, markFreeDock, markStationPark, ownStationOf, pilotFrame, recoverFreeDock, releaseStick, resolvedFreePose,
  settleFreeDock, stationFlyingFree, stationUndockPose, undockPoseFrom, writeFreePose,
} from './freeFlightPilot';
import { planStationPark } from './freeStation';
import { MIN_ORBIT_SEPARATION_KM } from './stations';
import { isBoltedIntoStation, isBurnLogFull } from './stationKeeping';
import { FUEL_PER_ICE, fuelAdvice, refuelsTo } from './iceFuel';
import { readStick, releaseStickKeys, stickKeysTaken, stickPadName, takeStickKeys } from './freeFlightStick';
import { drawFreeRadar, freePanelKey, renderFreeFlightPanel, writeFreeFigures } from './helmFreeFlight';
// #30 SH3: the helm enumerates the room's paired doors so canDepart can
// refuse a permanent connector-chain (a chained module cannot fly, by
// construction — plan §5.1). DEPART also detaches any transient berth.
import {
  readAllDoorsIfComplete,
  readAllDoorsWithPhysical,
  readPhysicalDoors,
  subscribeDoors,
  type DoorPairing,
} from './doorsDoc';
import { isDockChain } from './adapter';
import { GRID_SIZE, walkable, worldToCol, worldToRow } from './pathfinding';
import type { AirHockeyThemeSpec } from './airHockeyTheme';
import { SolarSystemMap } from './map';
import type { DoorDockingPortSystem, DockingState, DockPortView } from './docking';
// ⚓ #163: the helm's docking computer draws the ship atlas in room metres.
import { roomHalfExtents, roomCupolas, subscribeFloorPlan } from './floorPlanDoc';
import { moduleCupolaGlass, moduleOutline } from './stationPlan';
import {
  readAllDoorLayout, doorOrdinals, doorDisplayName, defaultDoorLayoutRecords,
} from './doorLayoutDoc';
import { physicalDoorPose, DOOR_OPENING_WIDTH } from './doorLayout';
import { readChainSyncStatus, readRoomBindingResult, treasuryDocBound } from './treasuryDoc';
import { treasuryNetwork } from './treasuryNetwork';
import {
  type FundingReadAccess,
  TREASURY_MUTED,
  displayHeight,
  formatHeight,
  roomFundingView,
  shortId,
} from './treasuryView';
import type { RoomEditPermission } from './editMode';
import { initialState } from './games/checkers';
import type { CheckersColor } from './games/checkers';
import type { BoardMarks } from './games/checkersTable';
import { initialChessState } from './games/chess';
import type { ChessColor } from './games/chess';
import { writeGame, readTable, clearTable, subscribeGames, readRoomOwner, readRoomOwnerKey } from './games/gamesDoc';
import { getPlayerId, getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
// 🎰 #69 G1/G2: chips + the cage ledger + roulette table state (casino map).
import {
  readChips, subscribeCasino,
  casinoDocEpoch,
  clearSlotPlayRequest,
  readSlotMachineState, readSlotOddsConfig, readSlotReveal,
  writeSlotPlayRequest, writeSlotReveal,
  readSlotFundingConfig, writeSlotFundingConfig, readSlotFundingBalance,
  depositSlotFunding, withdrawSlotFunding, writeSlotOddsConfig, casinoWhole,
  slotBankrollShortfall,
  // 🪙 Coin pusher (#135) — the player's and owner's request keys; the
  // operator (pusherCroupier.ts) moves the chips.
  readCoinPusherState, readCoinPusherRequest, writeCoinPusherRequest,
  cancelCoinPusherRequest, coinPusherRequestKey, coinPusherResultKey, readCoinPusherResult,
  COIN_PUSHER_OPERATOR_KEY,
  readCoinPusherEmptyRequest, writeCoinPusherEmptyRequest, readCoinPusherDoorResult,
  isCoinPusherRecordUnreadable,
  subscribeCasinoKey,
} from './casinoDoc';
// 🪙 Whether the room's coin pushers are operated, and ready for a drop,
// judged without comparing clocks across devices (pusherCroupier.ts CLOCKS).
import { coinPusherOperatorState, type CoinPusherOperatorState } from './pusherCroupier';
import { gearSection } from './gearCardParts';
import type { GearCardSpec } from './settingsGear';
import {
  DEFAULT_PAYTABLE, MAX_SLOT_MULTIPLIER, MAX_SLOT_STAKE, SLOT_BETS, SLOT_REQUEST_TTL_MS,
  commitSlotSeed, computeRTP, hashSlotPaytable, isSlotOddsConfig, maxSlotPayout, randomSlotSeed,
  slotReserve,
} from './games/slots';
import type { SlotFailure, SlotFundingConfig, SlotMachineState, SlotPayEntry } from './games/slots';
// 🪙 Coin pusher engine (#135) — pure physics, no doc / DOM access. The panel
// reads the sweep clock and the machine's meter from it.
import {
  chipsInMachine, currentPusherPhase, pusherFaceX,
  HOLE_COUNT, MACHINE_MAX_CHIPS, PLAT_UP_FRONT, PUSHER_ANTE,
  PUSHER_REQUEST_TTL_MS,
} from './games/coinPusher';
import type { CoinPusherState, PusherHole, PusherRefusalReason } from './games/coinPusher';
/** The drop board's holes as the panel names them, left to right. */
const COIN_PUSHER_HOLE_NAMES = ['LEFT', 'MIDDLE', 'RIGHT'] as const;
import type { ArcadeScreenPainter } from './arcadeScreen';
import type { BoardKind, BoardScreen } from './boardDoc';
// 🎰🤖 #77B: the auto-croupier's shared settle/open helpers (the manual SPIN /
// NEW ROUND buttons delegate to the same implementation) + operator liveness.
import { canRunCroupier, RECONNECTING_NOTICE, roomStateHere } from './croupier';
import {
  isManualSlotMachineRunning,
  setManualSlotMachineRunning,
  slotOperatorState,
} from './slotCroupier';
// 🤖 #77C s3: per-dock robot routine config (the programming console).
import {
  readRobotConfig, writeRobotConfig, subscribeRobot,
  MAX_AT_DOCK, ROBOT_ROUTINES, ROUTINE_LABELS, MAX_SCRIPT_STEPS, isBeingBuilt, madeOf, moveRobot, readyAt, robotHome, robotsAt, robotsAtDock,
  isBroken,
} from './robotDoc';
// 🏗️ What the construction robots are at, 🔧 and what they could take apart.
import type { DisassemblyCandidate } from './disassembly';
import { readRoomBuilds, repairRobot, startRobot, subscribeModuleBuilds, takeRobotApart } from './moduleBuildDoc';
import { isVatBuild } from './moduleBuild';
import { robotBuildHtml, takeApartHtml, vatOfferHtml } from './moduleBuildPanel';
import type { RobotConfig, RobotRoutine, RobotStep } from './robotDoc';
import { dockBuildHtml } from './dockBuildPanel';
import { piecesIn, repairOf } from './skills';
import { begun, learn, skillLevel, skillLine } from './skillsHere';
import { toolsHere } from './trunksHere';
import { dockCrewHtml, type DockCrew } from './dockCrewPanel';
import { laborMsFor } from './labor';
import { ROBOT } from './recipes';
// ⛏️ What a mining robot digs, and the ore out of its hopper.
import { noOre, oreTotal, oresAt } from './ore';
import type { DugKind } from './ore';
import { emptyHopper } from './oreHaul';
import { packRoom, readPack, subscribePack } from './orePack';
import { rockDay, seamOn } from './oreRocks';
import { rareAtSite } from './rareWords';
import type { ShipStay } from './robotDig';
import { subscribeCrates } from './cratesDoc';
import { diggerAt, digDoc, fullAt, shipLoad, subscribeRobotDig, tendRobotDig } from './robotDigDoc';
import { digConsoleHtml, helmLoadHtml } from './robotDigPanel';
import { loaderConsoleHtml } from './loaderPanel';
import type { LoaderConsole } from './loaderPanel';
import { isRobotVoiceEnabled, setRobotVoiceEnabled } from './robotVoice';
// 🚀 The robot captain (slice 5): who may be named, and the captain's lock.
import {
  consoleRoutineRefusal,
  freshHelmAnnouncer,
  helmAnnouncerStep,
  pilotRoutineOffered,
  readPilotView,
  routeCaptainDockId,
  CAPTAIN_LOCK_REFUSAL,
  shipPilotEligible,
  skipLine,
  type HelmAnnouncer,
} from './shipPilot';
import { powerHere } from './powerHere';
import { airSectionHtml, screenAir } from './airPanel';
import { airHere } from './airState';
import { powerSectionHtml, screenPower, type ScreenLine } from './powerPanel';
import { gridHere, lowPower } from './powerState';
import { showLive, type LivePanel } from './machinePanel';
import { meltIce, takeIce, waterHere } from './waterHere';
import { co2IceSectionHtml, meltRefusal, waterSectionHtml } from './waterPanel';
import { co2IceHere, thawCo2Ice } from './co2IceHere';
import { hosesInside, hosesSectionHtml, noHoses, shutInside } from './hosesInside';
import { rowText } from './departuresBoard';
import type { BoardView } from './departuresBoard';
import { readBoardSetting, subscribeDepartures, writeBoardSetting } from './departuresDoc';
import { readStore as readPlanetStore, subscribePlanetSummary } from './planetSummary';
// 🪙 Physical chips (owner request): outside the cashier, balances render as
// countable chip stacks — never as a number. One renderer enforces the rule.
import { chipsFor, drawChips, groupChips } from './chipDisplay';
import {
  dishLine,
  failFaucetRequest,
  faucetPending,
  faucetPendingUnanswered,
  formatMojos,
  giftsLeft,
  grouped,
  jarLevel,
  latestFaucetError,
  latestFaucetStatus,
  markFaucetPending,
  subscribeFaucet,
  type FaucetOp,
  type FaucetRequestTicket,
} from './faucetDish';
import { isAddressOn, type ChiaNetwork } from './chiaNetwork';
import { chiaBackOn, chiaOffWhy } from './chiaLane';
import type { ChiaLane } from './nodeFingerprint';
import { qrSvg } from './qrCode';

/** The helm's FUEL gauge: its figure, fill and colour. */
function fuelGauge(fuel: number, capacity: number): { text: string; pct: number; color: string } {
  const pct = capacity > 0 ? Math.max(0, Math.min(100, Math.round((fuel / capacity) * 100))) : 0;
  return {
    text: capacity > 0 ? `${fuel.toLocaleString('en-US')} / ${capacity.toLocaleString('en-US')}` : '— NO TANK',
    pct,
    color: pct > 40 ? '#00E676' : pct > 10 ? '#FFB74D' : '#FF8A80',
  };
}

/** The gauge for fuel, and ⚗️ a slimmer one each for hydrogen and oxygen where a
 *  tank is for one of them alone. */
function fuelGaugesHtml(fuel: number, capacity: number, propellants: readonly PropellantGauge[]): string {
  const bar = (id: string, level: number, holds: number, [letters, gap, high]: readonly [number, number, number]): string => {
    const { text, pct, color } = fuelGauge(level, holds);
    return `<div style="display:flex; justify-content:space-between; align-items:baseline; font-size:${letters}px;">
          <span style="color:rgba(212,168,75,0.75);">${id.toUpperCase()}</span>
          <span data-helm-fuel="${id}-text" style="color:${color}; font-weight:700;">${text}</span>
        </div>
        <div style="margin-top:${gap}px; height:${high}px; background:rgba(0,0,0,0.5); border-radius:5px; overflow:hidden; border:1px solid rgba(212,168,75,0.15);">
          <div data-helm-fuel="${id}-bar" style="width:${pct}%; height:100%; background:${color}; transition:width 0.25s linear;"></div>
        </div>`;
  };
  const both = bar('fuel', fuel, capacity, [11, 6, 10]);
  if (propellants.length === 0) return both;
  return `${both}
        <div style="margin-top:7px; padding-left:12px; display:flex; flex-direction:column; gap:5px;">
          ${propellants.map(({ one, level, holds }) => `<div>${bar(one, level, holds, [10, 3, 5])}</div>`).join('')}
          <div style="font-size:10px; color:rgba(212,168,75,0.7); line-height:1.4;">⚗️ An engine burns as much of one as of the other.</div>
        </div>`;
}

/** 🕹️ Redraw the fuel gauges in place (flying free, the stick draws fuel
 *  every write, and a whole redraw would drop clicks mid-flight). */
function writeFuelGauges(panel: HTMLElement, fuel: number, capacity: number, propellants: readonly PropellantGauge[]): void {
  for (const [id, level, holds] of [['fuel', fuel, capacity] as const, ...propellants.map((p) => [p.one, p.level, p.holds] as const)]) {
    const g = fuelGauge(level, holds);
    const text = panel.querySelector<HTMLElement>(`[data-helm-fuel="${id}-text"]`);
    if (text) { if (text.textContent !== g.text) text.textContent = g.text; text.style.color = g.color; }
    const bar = panel.querySelector<HTMLElement>(`[data-helm-fuel="${id}-bar"]`);
    if (bar) { bar.style.width = `${g.pct}%`; bar.style.background = g.color; }
  }
}

/** 🕹️ Is this station's own module flying by hand ("Fly and park")? Docking
 *  is closed meanwhile, so no DEPART or route stop names it. */
function stationFliesFree(stationId: string, now: number): boolean {
  return stationFlyingFree(listStationRecordsNow().find((r) => r.id === stationId), now);
}

/** Every station with nothing to fly to in its orbit now: 🕹️ those, and ⛏️ the ones whose module is
 *  parked among the rocks. The helm lists it there instead (outpostsAt). */
function stationsAway(now: number): ReadonlySet<string> {
  const atlas = readStationAtlas();
  return new Set(listStationRecordsNow().filter((st) => stationFlyingFree(st, now) || stationAmongRocks(st, atlas) !== null).map(({ id }) => id));
}

/** ⛏️ The outposts that this game knows of at a place among the rocks, without the ship itself, by name. */
function outpostsAt(placeId: string): string[] {
  if (!digSite(placeId)) return [];
  const atlas = readStationAtlas();
  return listStationRecordsNow()
    .filter((st) => st.welcomeRoomId !== currentRoomId() && stationAmongRocks(st, atlas) === placeId).map(({ name }) => name).sort();
}

/** "MINE ONE", "MINE ONE and MINE TWO", "MINE ONE and 2 more". */
const inShort = (names: readonly string[]): string => (names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and '));

// ── Core interfaces (plan §D0.2) ──────────────────────────────────────────────

export type DeviceKind = 'roomTerminal' | 'deskComputer' | 'mapTable' | 'storageTrunk' | 'gameTable' | 'helm' | 'cashier' | 'roulette' | 'craps' | 'cloneVat' | 'robotDock' | 'slotMachine' | 'coinPusher' | 'airHockey' | 'alligators' | 'cakeTable' | 'giftBox' | 'partySpeaker' | 'departuresBoard' | 'smartTv' | 'arcade' | 'faucetDish' | 'corkboard' | 'chalkboard' | 'oreCutter' | 'workshop' | 'workbench' | 'electronicsBench' | 'spinningMachine' | 'knittingMachine' | 'sewingBench' | 'fabricCutter' | 'lathe' | 'mill' | 'sheetRoller' | 'pipeBender' | 'suitStand' | 'airlock' | 'plantRack' | 'electrolysis' | 'cargoCrate' | 'gasCan' | 'cargoRack' | 'bookshelf' | 'poster' | 'machineRack' | 'giftSack' | 'swapMat' | 'bunkDrawer' | 'palletJack' | 'vatSite';

/**
 * 🎞️ Handle onto a prop's own per-frame animation — the dance floor's light
 * wave, the cake's confetti burst, the river's current. The builder
 * (furniture.ts) stows it on a MESH's userData.propAnim (registerFurnitureHandles
 * only visits meshes); World collects it and drives update(dt) every frame —
 * the trunk-lid idiom, so the animation dies with the item instead of
 * outliving it on a timer.
 */
export interface PropAnimHandle {
  update(dt: number): void;
}

/**
 * Hooks the player's device-focus sequence uses to talk to the focus
 * controller. Keeps the Player decoupled from the camera/UI machinery —
 * DeviceFocusController wires the two together via navigateToDevice().
 */
export interface DeviceFocusHooks {
  /** Fired exactly once when the avatar stands at `front` facing the device. */
  onArrived(): void;
  /**
   * Ask the focus controller to let go (WASD / click / re-route while
   * ENGAGED). The controller eases the camera back and then calls
   * player.releaseDevice(), which resumes any pending action.
   */
  requestRelease(): void;
}

export interface DeviceTarget {
  id: string;
  kind: DeviceKind;
  front: { x: number; z: number };
  /** Facing toward the device while standing at `front`. */
  faceAngle: number;
  /** Focus-camera eye position (world space). */
  eye: THREE.Vector3;
  /** Focus-camera look target (world space). */
  anchor: THREE.Vector3;
  /**
   * Optional pre-focus choreography (TR2 of #35 — e.g. the trunk lid swing).
   * Called exactly once when the avatar arrives at `front`; the controller
   * holds in PREPARING (ortho camera still live, room fully visible) and only
   * starts the camera ease + UI mount after `onReady` fires. Derived
   * DeviceTargets are plain data — World augments the trunk's target with
   * this hook at requestDeviceFocus time (the lid handle lives on the built
   * group, not in the registry).
   */
  prepare?(onReady: () => void): void;
  /**
   * Optional release-side choreography — fired once on every release path
   * (ease-back start, PREPARING abort, force-release). Fire-and-forget: the
   * trunk lid closes in parallel with the camera ease (plan §TR2).
   */
  onRelease?(): void;
}

/**
 * Device definition local to the item origin (rot 0) — lives on a
 * FurnitureDef; world-space DeviceTargets are derived by buildDeviceList().
 */
export interface DeviceTemplate {
  kind: DeviceKind;
  /** PREFERRED front (stand-point) offset — same semantics as SeatTemplate. */
  front: { x: number; z: number };
  /** Facing while at front, TOWARD the device, when rot = 0. */
  faceAngle: number;
  /** Local focus-camera eye pose (y is absolute height, x/z rotate with rot). */
  eye: { x: number; y: number; z: number };
  /** The eye stays within the walls: nearer to the anchor where there is one in between (👩‍🚀 a SUIT STAND in a small airlock). */
  eyeInside?: true;
  /** Local focus-camera look target. */
  anchor: { x: number; y: number; z: number };
  /** Alike from its other side: all of the above with x the other way round
   *  where there is no floor to stand on at the first. */
  mirrored?: true;
}

/** The DOM UI mounted while a device is FOCUSED (plan §D0.2 controller). */
export interface DeviceUI {
  mount(host: HTMLElement): void;
  unmount(): void;
  /** Driven every frame from the focus controller while FOCUSED. */
  update(dt: number): void;
}

// ── Wall-computer screen types (M1 — shared with the furniture builder) ──────

export interface WallComputerStatus {
  roomName: string;
  peers: number;
  nodeOnline: boolean;
  /** ⚡ The station's power, and LOW POWER while there is too little of it;
   *  absent while it is not known. */
  power?: ScreenLine;
  /** 🫧 How many players the air is enough for, and AIR LOW while more are
   *  here; absent likewise. */
  air?: ScreenLine;
  /** 🚏📋 A departures board's rows (build notes A6): World fills them per
   *  screen, for the screens that ask (WallScreenHandle.departures); the
   *  plain terminal ignores them. */
  departures?: DepartureScreen;
  /** 📌 A room board's notes (#315): World fills them for the screens that
   *  ask (WallScreenHandle.board), as the departures rows above. */
  board?: BoardScreen;
}

/** 🚏📋 A board's rows as its screen prints them (departuresBoard.rowText). */
export interface DepartureScreen {
  /** "DEPARTURES · ALL GATES" / "DEPARTURES · GATE 2". */
  title: string;
  rows: Array<{ ferry: string; place: string; gate: string; time: string; status: string; note: string }>;
  /** Nothing to show, and why ("NO FERRIES DUE", "NO DEPARTURES NEWS"). */
  empty?: string;
}

/**
 * Handle onto a wall-computer's in-world CanvasTexture screen. The builder
 * (furniture.ts) stows it in the screen mesh's userData.wallScreen; World
 * collects it and drives updateStatus at ~1 Hz + setEngaged around focus.
 */
export interface WallScreenHandle {
  /** Redraw the idle status frame. Called ~1 Hz by World — no internal timer. */
  updateStatus(status: WallComputerStatus): void;
  /** Dim the in-world screen to "TERMINAL IN USE" while a player is focused. */
  setEngaged(engaged: boolean): void;
  /** 🚏📋 A departures board (the wall computer's wide variant): World adds
   *  its rows to the status it pushes. */
  readonly departures?: boolean;
  /** 📌 A room board (#315): World adds its notes (boardDoc.readBoardScreen)
   *  to the status it pushes. 'open' is the corkboard, 'owner' the case. */
  readonly board?: BoardKind;
}

// ── 🚏📋 Departures boards (robot pilot routes, A6 + A9 item 7) ──────────────

/** Where a board's rows come from (main.ts installs it: the room's
 *  departures map, its berth doors, the planet's ship summaries). */
let departureBoardSource: ((itemId: string) => BoardView | null) | null = null;

export function setDepartureBoardSource(fn: ((itemId: string) => BoardView | null) | null): void {
  departureBoardSource = fn;
}

/** A board's rows now, or null when nothing is installed or the read failed
 *  (the screen then says so; it never throws into World's frame loop). */
export function readDepartureBoard(itemId: string): BoardView | null {
  if (!departureBoardSource) return null;
  try {
    return departureBoardSource(itemId);
  } catch (err) {
    console.warn('[departures] board read failed:', err);
    return null;
  }
}

/** A board's rows as its in-world screen prints them. */
export function readDepartureScreen(itemId: string): DepartureScreen {
  const view = readDepartureBoard(itemId);
  if (!view) return { title: 'DEPARTURES', rows: [], empty: 'NO DEPARTURES NEWS' };
  return {
    title: view.title,
    rows: view.rows.map(rowText),
    ...(view.rows.length === 0 ? { empty: view.gate !== null ? `NO FERRIES DUE AT GATE ${view.gate}` : 'NO FERRIES DUE' } : {}),
  };
}

// ── 🏒 Air-hockey table handle (#115 — shared with the furniture builder) ────

/**
 * Handle onto an air-hockey table's animated pieces: the puck and two mallet
 * meshes plus the pole-mounted scoreboard CanvasTexture. The builder
 * (furniture.ts) stows it in the playfield mesh's userData.airHockey; World
 * collects it, hands it to airHockeySession (which drives the pieces from
 * mallet/puck ticks for EVERYONE — spectators watch the same in-world meshes
 * the players do, the diegetic-display rule), and drives update(dt) for the
 * goal-flash decay. All coordinates are LOCAL table space (x across, z along,
 * table-surface plane) — the session converts from the world-space ticks.
 */
export interface AirHockeyVisualHandle {
  /** Place one mallet; `down` rests it on the surface, up hovers it (#115
   *  "holding the mouse button places the mallet down"). */
  setMallet(side: 'a' | 'b', x: number, z: number, down: boolean, visible: boolean): void;
  /** Place the puck (visible false while nobody is playing / between serves). */
  setPuck(x: number, z: number, visible: boolean): void;
  /** Redraw the scoreboard (internally deduped — safe to call every frame). */
  setScore(a: number, b: number, statusLine: string): void;
  /** Strobe the scored-on goal lamp; decays inside update(dt). */
  flashGoal(side: 'a' | 'b'): void;
  /** Per-frame animation (goal flash, mallet hover ease). World drives this. */
  update(dt: number): void;
  /**
   * 🎨 #184: repaint the table in a new colour skin, IN PLACE.
   *
   * Deliberately not a rebuild: removeFurnitureVisuals() closes the runtime
   * session and clears the table's doc state for this kind, so rebuilding to
   * recolour would end a match in progress and reset the score. Repainting
   * touches only `color` / `emissive` and the two canvases, so the fade-in
   * opacity, the registered handle and the live game all survive it.
   */
  setTheme(theme: AirHockeyThemeSpec): void;
}

// ── 📺 Smart-TV screen handle (#186 — shared with the furniture builder) ─────

/**
 * Handle onto a smart TV's in-world CanvasTexture screen. The builder
 * (furniture.ts) stows it in the screen mesh's userData.tvScreen; World
 * collects it and, at ~2 Hz, hands it the view tvDoc derives from the room
 * record (tvScreenView) — the handle redraws only when the view changed.
 * The picture is on this screen too: the theatre (tvTheatre.ts) hands a
 * playing <video> to `showVideo`, which puts its frames on the plane, and
 * lays an embed's iframe over `plane` (tvScreenLayer.ts).
 */
export interface TvScreenHandle {
  draw(view: import('./tvDoc').TvScreenView): void;
  /** Put this <video>'s frames on the screen, fitted inside it (black bars
   *  for another shape), while the set is playing or paused; null takes the
   *  picture off and leaves the drawn card. */
  showVideo(video: HTMLVideoElement | null): void;
  /** The screen plane, facing +z in its own frame, and its size in metres:
   *  where a DOM picture (an embed's iframe) is laid in the world. */
  readonly plane: THREE.Object3D;
  readonly planeW: number;
  readonly planeH: number;
}

// ── 🕹 Arcade cabinet screen handle (#193 — shared with the furniture builder) ─

/**
 * Handle onto an arcade cabinet's in-world CanvasTexture screen: the attract
 * card (INSERT COIN, the game's name, the tally) and "P1 · <name>" while
 * someone is at the controls. Stowed in the screen mesh's userData.arcadeScreen
 * by the builder; World collects it and hands it arcadeDoc.arcadeScreenView
 * at ~2 Hz. The game's own picture plays in P1's stage panel (plan §9); the
 * spectator lane brings it to this texture later.
 */
export interface ArcadeScreenHandle {
  draw(view: import('./arcadeDoc').ArcadeScreenView): void;
}

// ── 🐊 Insatiable-alligators table handle (#185 — shared with the builder) ──

/**
 * Handle onto an insatiable-alligators table's animated pieces: eight heads
 * on the rim, the balls, the spinning table top, the eight birds and their
 * counter displays. The builder (furniture.ts) stows it in the felt mesh's
 * userData.alligators; World collects it and hands it to alligatorsSession,
 * which drives every piece for EVERYONE (the diegetic-display rule — the
 * air-hockey handle's contract). All coordinates are LOCAL table space.
 */
export interface AlligatorsVisualHandle {
  /** Place seat `seat`'s head. `raised` false folds it away under the table
   *  (issue #185: heads fold up only when a player joins); `swing` (rad) and
   *  `ext` (lunge, m) follow games/alligators.ts headDir/mouthOf; `jawOpen`
   *  is 1 open … 0 shut on the table. */
  setHead(seat: number, raised: boolean, swing: number, ext: number, jawOpen: number): void;
  /** Place ball `index` (hidden when not visible: unlaid, eaten, no round). */
  setBall(index: number, x: number, z: number, visible: boolean): void;
  /** Turn the table top (rad) — the every-10-seconds spin. */
  setSpin(angle: number): void;
  /** Redraw seat `seat`'s counter (deduped): `lit` while the seat is played,
   *  `flashing` for a round's winner. */
  setDisplay(seat: number, count: number, lit: boolean, flashing: boolean): void;
  /** Bird `bird` lays an egg — a squat-and-pop animation, decayed in update. */
  layEgg(bird: number): void;
  /** Per-frame animation (fold ease, bird squats, display flash). */
  update(dt: number): void;
}

// ── ⛓️🥣 Faucet dish handle (shared with the furniture builder) ──────────────

/**
 * ⛓️🥣 The faucet dish fixture's live state. World pushes it at ~1 Hz from the
 * last status the node sent for the room (faucetDish.ts): the jar's fill
 * LEVEL (0..1, by gift slots — never a total in-room), how many mojos sit in
 * the dish, and whether a take or give is in flight (the mojo pulses).
 */
export interface FaucetDishHandle {
  setState(level: number, ready: number, pending: boolean): void;
}

// ── Storage-trunk lid handle (TR2 — shared with the furniture builder) ───────

/**
 * Handle onto a storage trunk's animated lid. The builder (furniture.ts)
 * stows it in the lid slab's userData.trunkLid; World collects it, drives
 * update(dt) every frame (door-slide idiom), and wires openLid/closeLid into
 * the focus choreography via DeviceTarget.prepare/onRelease.
 */
export interface TrunkLidHandle {
  /** Swing the lid open (~100° back). onComplete fires exactly once on arrival. */
  openLid(onComplete?: () => void): void;
  /** Swing the lid closed. onComplete fires exactly once on arrival. */
  closeLid(onComplete?: () => void): void;
  /** Drive from World.update — NOT a detached rAF loop (PR #29's doors). */
  update(deltaTime: number): void;
}

// ── 🧬 Clone-vat handle (owner request — diegetic spawn point) ───────────────

/**
 * Handle onto a clone vat's animated tank: green nutrient liquid that drains
 * and a glass door shell that spins open around the cylinder axis. The
 * builder (furniture.ts) stows it in the tank base's userData.cloneVat;
 * World collects it, drives update(dt) every frame (trunk-lid idiom), and
 * the spawn choreography (World.respawnAtVat) sequences it against the
 * player's scripted walk-out.
 */
export interface CloneVatHandle {
  /**
   * Snap to the full+closed attract state, hold a short beat, drain the
   * liquid, hold the drained tank shut a beat (so it visibly reads EMPTY),
   * then spin the glass door open. onOpen fires exactly once when the
   * doorway is clear (the avatar may walk out). Restarts cleanly if called
   * mid-cycle.
   */
  beginSpawnCycle(onOpen: () => void): void;
  /** Spin the door shut from wherever it stands, then slowly refill the tank
   *  (idle attract state) — the tank never refills behind an open door. A
   *  pending onOpen is dropped; a no-op when already sealed or sealing. */
  closeAndRefill(): void;
  /** So full it stands while nobody comes out of it, 0 to 1 (water.ts); full where nothing says.
   *  It fills up, or empties, to that; `atOnce`: it was so before anybody looked. */
  stand(full: number, atOnce?: boolean): void;
  /** The player is in it, from before it begins to drain: nothing else is seen there (quadVatBuild.ts). */
  taken?: boolean;
  /** Drive from World.update — NOT a detached rAF loop (PR #29's doors). */
  update(deltaTime: number): void;
}

/** In-world slot reels driven from shared machine state for nearby spectators. */
export interface SlotMachineVisualHandle {
  /** Advance drum rotation and reel-face scrolling from World.update. */
  update(deltaTime: number): void;
  /** Reflect the local player's selected chip denomination on the cabinet. */
  setDenomination(amount: number): void;
  /** Show immediate local feedback until the next machine-state transition. */
  showMessage(message: string): void;
  /** Animate the physical axle/arm through one pull-and-return cycle. */
  pullLever(): void;
  /** Are the lever or the reels still moving, as of the last update? */
  busy(): boolean;
}

/**
 * 🪙 In-world coin-pusher cabinet visuals. The pusher bar swings on a cosine
 * profile that matches the pure engine's `pusherFaceX(phase)`, and the piles
 * of chips on both platforms rebuild from the shared `pusher:<mid>` state each
 * frame so every peer watches the same layout. World.update calls update(dt)
 * every frame (the SlotMachineVisualHandle precedent — no detached rAF loop).
 */
export interface CoinPusherVisualHandle {
  /** Advance the pusher animation phase and repaint pile visuals from the
   *  shared doc state. Called every frame from World.update. */
  update(deltaTime: number): void;
  /** Light the rim of the hole the player's next drop will use. */
  setSelectedHole(hole: 0 | 1 | 2): void;
  /** Show a short panel message on the marquee for a couple of seconds. */
  showMessage(message: string): void;
  /** A short light pulse at a hole that fades back out. The cabinet fires it
   *  itself for every settled drop, so spectators see drops too. */
  triggerDropFx(hole: 0 | 1 | 2): void;
  /** Is anyone's coin still on its way down, as of the last update? */
  busy(): boolean;
  /** Free the chip geometry and both chip materials. They exist before any
   *  chip is drawn, and each chip mesh holds only one material, so a
   *  traversal of the cabinet can't reach them all. World calls this once,
   *  as it removes the cabinet. */
  dispose(): void;
}

/**
 * 🕹️ The arcade cabinet's screen. The builder (furniture.ts) makes the
 * 512×480 canvas, its CanvasTexture and the painter, paints the attract card,
 * and stows this in the screen mesh's userData.arcadeCabinet. The focused
 * cabinet UI (arcadeNesCabinet.ts) paints the menu and the running game through
 * `painter`, then calls present() to push the canvas to the texture.
 */
export interface ArcadeCabinetVisualHandle {
  readonly painter: ArcadeScreenPainter;
  /** Mark the screen texture for upload after a paint. */
  present(): void;
  /** Back to the idle attract card (the player stepped away). */
  showAttract(): void;
  /** The picture's size in game pixels, for the tube's scanlines (a
   *  cabinet's own game; showAttract puts the NES's back). Absent where the
   *  tube's lines are fixed. */
  setPictureLines?(w: number, h: number): void;
  /** Each player's stick and buttons, from their pad (player 1 first, as a
   *  pad byte: A, B, SELECT, START, UP, DOWN, LEFT, RIGHT from bit 0): the
   *  stick leans the way it points and held buttons sink. A player left
   *  out rests. Absent where the controls don't move. */
  setControls?(pads: readonly number[]): void;
}

// ── Game-table top handle (#45 v1 — shared with the furniture builder) ───────

/**
 * Handle onto a game table's flippable two-face top (checkerboard / card
 * felt). The builder (furniture.ts) stows it in the top slab's
 * userData.gameTableTop; World collects it, drives update(dt) every frame
 * (the trunk-lid idiom — update-loop tween, completion-signalled, never a
 * detached rAF), and the focused UI's FLIP affordance calls flip().
 */
export interface GameTableTopHandle {
  /**
   * Start a 180° flip (lift, rotate about the long axis, settle). onComplete
   * fires exactly once on arrival. Returns false (no-op) mid-flip.
   */
  flip(onComplete?: () => void): boolean;
  /** True while the flip tween runs. */
  isFlipping(): boolean;
  /** True when the card-felt face is up (checkerboard face down). */
  isCardsUp(): boolean;
  /**
   * Lay the 3D checkers out from a 64-cell board array (games/checkers.ts
   * codes) — clearing any chess set — or null for a bare board, and light
   * the frame strip at the end whose `turn` it is (null: no game running).
   * Everyone in the room sees this — spectators follow the live game
   * without focusing (#227).
   */
  setBoard(board: number[] | null, turn?: CheckersColor | null): void;
  /**
   * ♟ Lay the 3D chess set out from a 64-cell board array (games/chess.ts
   * codes) — clearing any checkers — light the frame strip at the end whose
   * `turn` it is, and echo the last move and a checked king on the wood.
   * Everyone in the room sees this. null board: a bare board.
   */
  setChess(
    board: number[] | null,
    turn?: ChessColor | null,
    echo?: { last: { from: number; to: number } | null; check: number | null } | null,
  ): void;
  /** The LOCAL player's move marks (selection, destinations, movable
   *  pieces, hover) painted on the board face; null clears them. */
  setMarks(marks: BoardMarks | null): void;
  /** Cell under a ray (focus camera + pointer), or null off the squares,
   *  while the board face is up and at rest. */
  pickCell(ray: THREE.Raycaster): number | null;
  /** True when a ray hits the ⚙ settings token beside the board. */
  pickSettings(ray: THREE.Raycaster): boolean;
  /** Drive from World.update — NOT a detached rAF loop (PR #29's doors). */
  update(deltaTime: number): void;
}

// ── Registry derivation (mirrors seats.ts) ────────────────────────────────────

export const DEVICES: DeviceTarget[] = [];

/** Re-derive DEVICES from the furniture registry + current walkable grid. */
export function rebuildDevices(): void {
  DEVICES.length = 0;
  DEVICES.push(...buildDeviceList(FURNITURE, (x, z) => {
    const row = worldToRow(z);
    const col = worldToCol(x);
    return row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE && walkable[row][col];
  }));
}

rebuildDevices();

/** Find a device by its furniture-item id, or null when unknown. */
export function findDevice(id: string): DeviceTarget | null {
  for (const device of DEVICES) {
    if (device.id === id) return device;
  }
  return null;
}

// ── Live status source (permanent home of PR #36's dev-hook wiring) ──────────

/**
 * Read the live room status off the already-rendered HUD/network panel — the
 * same values the ?deviceprops=1 preview hook sampled (room name, peers seen,
 * node status). Honest data only: these rows are driven by the real network
 * loop in main.ts.
 */
export function readLiveRoomStatus(): WallComputerStatus {
  const roomName = (document.getElementById('room-name')
    ?? document.getElementById('room-name-display'))?.textContent?.trim() || 'FURLONG LOBBY';
  const peers = parseInt(document.getElementById('net-peers-seen')?.textContent ?? '', 10) || 0;
  const nodeOnline = (document.getElementById('node-status')?.textContent ?? '').includes('ONLINE');
  const power = screenPower(gridHere(), lowPower());
  const air = screenAir(airHere());
  return { roomName, peers, nodeOnline, ...(power && { power }), ...(air && { air }) };
}

/** Live P2P link status text ('CONNECTED' / 'OFFLINE') from the HUD row. */
function readP2PStatus(): string {
  return document.getElementById('p2p-status')?.textContent?.trim() || 'OFFLINE';
}

// ── M1 room-terminal focused UI ───────────────────────────────────────────────

/** Docking-pane door-state palette (mirrors docking.ts syncLEDStatus). */
function doorStateColor(state: DockingState | null): string {
  if (!state) return '#3E92B8';
  if (state.pairingPending && !state.pairedSuccessfully) return '#FFB300'; // pending amber
  if (state.pairedSuccessfully) return '#00E676';                          // paired green
  if (state.locked) return '#FF1744';                                      // locked red
  return '#00E5FF';                                                        // idle cyan
}

export interface RoomTerminalDeps {
  dockingSystem: DoorDockingPortSystem | null;
  getPlayerPos: () => THREE.Vector3;
  /** Lets World dim the in-world screen to "TERMINAL IN USE" while focused. */
  onEngagedChange?: (engaged: boolean) => void;
  /**
   * EDIT ROOM entry point (#33 M2 amendment of #25 E2 — the HUD pencil never
   * ships; THIS button is the only way into edit mode). `permission` gates
   * the button (disabled + reason when not the owner); `request` must release
   * the device focus first and enter edit mode once the release completes
   * (World wires it to deviceFocus.releaseThen → roomEdit.enter).
   */
  editRoom?: {
    permission: () => RoomEditPermission;
    request: () => void;
    /** 🛰️ EDIT HULL — same edit mode, camera pulled back + walls dropped so
     *  the OUTSIDE of the module (tanks, engines, stacks) is editable. */
    requestHull: () => void;
  };
}

/**
 * 🧭 The wireframe view's door ports, derived LIVE from the room's real door
 * set — id, pose and all. This retired a hard-coded four-cardinal table with
 * N/S/W/E captions (and pre-#91 widths): the room can have any number of
 * doors anywhere now, and compass letters are meaningless once modules render
 * at angles — ports are captioned with the same DOOR NUMBERS every other
 * surface speaks (doorOrdinals), or the door's authored label initial.
 */
function livePortView(): Array<{
  id: string; x: number; z: number; w: number; horizontal: boolean; label: string;
}> {
  // The SAME folded fallback every other surface uses (fold review F3): a
  // synthesized lateral-0 set numbered differently from doorDisplayName's,
  // so the wireframe's captions could disagree with the pane's names.
  const stored = readAllDoorLayout();
  const doors = stored.size
    ? [...stored.values()]
    : [...defaultDoorLayoutRecords().values()];
  const ordinals = doorOrdinals(doors);
  return doors.map((d) => {
    const pose = physicalDoorPose(d.id);
    return {
      id: d.id,
      x: pose.x,
      z: pose.z,
      w: DOOR_OPENING_WIDTH,
      horizontal: pose.wall === 'y-' || pose.wall === 'y+',
      label: String(ordinals.get(d.id) ?? '?'),
    };
  });
}

/**
 * The wall computer's focused DOM UI (plan §2 M1). Honest data only: room
 * name / peers / node & P2P status are read from the live HUD rows, the
 * top-down wireframe is re-derived from FURNITURE itemAabbs + dockingSystem
 * doorState every refresh (moved furniture and door pairings show up live),
 * the fuel gauge says plainly that no fuel system exists, and the adjacent-
 * module line admits there is no multi-module telemetry yet.
 */
export function createRoomTerminalUI(deps: RoomTerminalDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let refreshTimer = 0;
  /** 💧 Why the ice did not melt, or was not taken, when it was last tried. */
  let noMelt = '';
  let noThaw = '';
  /** 💧 May the player take any of the water there is here? */
  const mayChange = (): boolean => deps.editRoom?.permission().ok === true;

  const CANVAS_CSS = 290;   // CSS px (square)
  const CANVAS_RES = 580;   // backing-store px (2x for crisp lines)

  const refresh = () => {
    if (!panel) return;
    const status = readLiveRoomStatus();

    const nameEl = panel.querySelector<HTMLElement>('#device-terminal-room-name');
    if (nameEl) nameEl.textContent = status.roomName.toUpperCase();
    const peersEl = panel.querySelector<HTMLElement>('#device-terminal-peers');
    if (peersEl) peersEl.textContent = String(status.peers);
    const nodeEl = panel.querySelector<HTMLElement>('#device-terminal-node');
    if (nodeEl) {
      nodeEl.textContent = status.nodeOnline ? '● ONLINE' : '● OFFLINE';
      nodeEl.style.color = status.nodeOnline ? '#00E676' : '#FF1744';
    }
    const p2p = readP2PStatus();
    const p2pEl = panel.querySelector<HTMLElement>('#device-terminal-p2p');
    if (p2pEl) {
      p2pEl.textContent = p2p;
      p2pEl.style.color = p2p.includes('CONNECTED') ? '#00E676' : '#FF1744';
    }

    // 🫧💧⚡ How many players the air is enough for, the water, what the module
    // uses and makes, and AIR LOW and LOW POWER in red.
    const powerEl = panel.querySelector<HTMLElement>('#device-terminal-power');
    if (powerEl) {
      const html = airSectionHtml(airHere()) + co2IceSectionHtml(co2IceHere(), noThaw) + waterSectionHtml(waterHere(), { ice: readPack().ice, room: packRoom(), may: mayChange() }, noMelt) + hosesSectionHtml(hosesInside(mayChange), noHoses()) + powerSectionHtml(powerHere(), gridHere(), (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? '', lowPower());
      if (powerEl.dataset.shown !== html) {
        // 💧 The buttons for the ice go with it: who was on one by the keyboard
        // is on the new one, or goes on from the first of the others.
        const on = powerEl.contains(document.activeElement) ? document.activeElement!.getAttribute('data-ice') : null;
        powerEl.dataset.shown = html;
        powerEl.innerHTML = html;
        if (on) (powerEl.querySelector<HTMLElement>(`[data-ice="${on}"]`) ?? powerEl.querySelector<HTMLElement>('[data-ice]') ?? panel.querySelector<HTMLElement>('button:not([disabled])'))?.focus({ preventScroll: true });
      }
    }

    // Adjacent-module line: v1 has no doorPairings/multi-module telemetry —
    // report pairing status honestly (plan M1: 'NO ADJACENT MODULE DATA').
    const adjEl = panel.querySelector<HTMLElement>('#device-terminal-adjacent');
    if (adjEl) {
      const paired = livePortView()
        .filter((p) => deps.dockingSystem?.getDockingState(p.id)?.pairedSuccessfully)
        .map((p) => doorDisplayName(p.id));
      adjEl.textContent = paired.length
        ? `${paired.join(', ')} PAIRED — NO ADJACENT MODULE DATA`
        : 'NO ADJACENT MODULE DATA';
    }

    // 🏦 FUNDING (plan §10.2): what the room's signed binding cache says
    // about a company funding this room — or, just as often, that it says
    // nothing. It never concludes the costs are therefore personal: no record
    // is not evidence of no company, and this panel's whole job is to keep
    // those apart.
    // Read-only by design in this PR — the terminal never spends, never asks
    // for a treasury key, and funding a room grants nobody edit rights (§9.4).
    const fundEl = panel.querySelector<HTMLElement>('#device-terminal-funding-source');
    const fundDetailEl = panel.querySelector<HTMLElement>('#device-terminal-funding-detail');
    if (fundEl && fundDetailEl) {
      const roomId =
        (window as unknown as { __ssfRoomId?: string }).__ssfRoomId ?? '';
      // treasuryDocBound() only says a room document is attached: with no
      // network pinned, every treasury read is disabled and returns null,
      // which is NOT the same as there being no funding record. Gate on the
      // network too so a disabled read is never reported as an absence.
      // Three obstacles, not one. Collapsing them into a single boolean made
      // this panel blame the room connection for an unconfigured build —
      // which is every build with no VITE_SSF_TREASURY_GENESIS set, so a
      // player in a perfectly healthy room read "cannot reach the room's
      // records" while their own phone correctly said no network is
      // configured. Two surfaces in one PR, contradicting each other.
      const access: FundingReadAccess = !treasuryNetwork().configured
        ? 'no-network'
        : !roomId || !treasuryDocBound()
          ? 'no-room'
          : 'readable';
      const connected = access === 'readable';
      // Only a peer-reported height exists today. It is enough to flag a
      // record whose end height looks passed (the conservative direction),
      // but it can never establish that one is still live — the colour below
      // treats every case that leans on it as unsettled.
      const height = connected
        ? displayHeight(readChainSyncStatus()).height
        : null;
      // Result form, so a record refused on size reads as a refusal rather
      // than as an absence — the panel's whole job is keeping those apart.
      const bindingResult = connected ? readRoomBindingResult(roomId) : null;
      const funding = roomFundingView(
        bindingResult?.status === 'ok' ? bindingResult.binding : null,
        height,
        // Every held-but-unusable state travels — see main.ts.
        bindingResult && bindingResult.status !== 'ok' && bindingResult.status !== 'absent'
          ? bindingResult.status
          : access,
        // Who the room's owner is, read live — the signer verdict rests on
        // it, and this panel must agree with the phone about it. (Issue #138:
        // readRoomOwnerKey is the seam an NFT-deed authority head replaces.)
        readRoomOwnerKey(),
      );
      // No record is NOT the same fact as "funded personally", and an
      // unreachable room document is a third state again — say which one.
      // The trust status rides the headline: the read-only chain caveat says
      // nothing about whether this record's signature was checked.
      fundEl.textContent = connected
        ? `${funding.headline.toUpperCase()} · ${funding.trust.label}`
        : 'FUNDING RECORDS UNAVAILABLE · NO DATA';
      // No green anywhere on this panel. Green reads as "funded, currently",
      // and nothing available here establishes that: a valid signature shows
      // who wrote the record, not that they were entitled to, that the chain
      // confirmed it, or that it has not since been unbound. So a held record
      // is neutral blue whatever its end height says, amber marks the two
      // cases needing attention (no record, or one that looks ended), and grey
      // means the lookup could not run. Green returns with a local chain
      // verdict, not before.
      fundEl.style.color = !connected
        ? TREASURY_MUTED
        : !funding.bound || funding.expiryStatus === 'passed'
          ? '#F0C060'
          : '#3E92B8';
      const lines = !connected
        ? [
            // The model already worked out which obstacle this is and said so
            // in the player's words. Substituting a hard-coded sentence here
            // threw that away and named the wrong cause.
            funding.detail,
            funding.readOnlyNote,
          ]
        : funding.bound
          ? [
              `COMPANY ${shortId(funding.companyId ?? '')} · TREASURY ${shortId(funding.treasuryId ?? '')}`,
              `PROFILE ${funding.profileId ?? '—'} · POLICY v${funding.policyVersion}`,
              `BOUND AT ${formatHeight(funding.boundAtHeight ?? 0)}${funding.expiresAfterHeight !== null ? ` · ENDS ${formatHeight(funding.expiresAfterHeight)}` : ''}`,
              // The signer, always: a record whose author is never shown is
              // one a peer can forge without anyone noticing whose key it is.
              // "BOUND BY" only when the signer is the room owner.
              `${funding.signer === 'owner' ? 'BOUND BY' : 'SIGNED BY'} ${(funding.signerLabel ?? '—').toUpperCase()}`,
              // And the half of §10.1 this device cannot check, said so.
              `COMPANY APPROVAL ${(funding.companyApproval ?? '—').toUpperCase()}`,
              funding.trust.detail,
              // Only shown when the record names an end height at all. The
              // note carries the verdict; the height it was judged against is
              // named here so the player can see what the guess rests on.
              ...(funding.expiryNote
                ? [
                    height === null
                      ? funding.expiryNote.toUpperCase()
                      : `${funding.expiryNote.toUpperCase()} REPORTED HEIGHT ${formatHeight(height)}.`,
                  ]
                : []),
              funding.readOnlyNote,
              funding.detail,
              `NOT SHOWN YET: ${funding.unavailable.join('; ')}.`,
            ]
          : [
              // A held record under someone else's key is still named by its
              // signer, so "not the room owner" is a fact on screen and not a
              // silence.
              ...(funding.signerLabel ? [`SIGNED BY ${funding.signerLabel.toUpperCase()}`] : []),
              funding.detail,
              funding.readOnlyNote,
              `NOT SHOWN YET: ${funding.unavailable.join('; ')}.`,
            ];
      fundDetailEl.textContent = lines.join('  ');

      // §10.2's link to the phone Treasury app. A <button> so it answers the
      // keyboard; the phone router only delegates inside the phone shell and
      // this terminal is mounted elsewhere, so it goes through the same
      // window seam other cross-module callers use.
      const openBtn = panel.querySelector<HTMLButtonElement>('#device-terminal-open-treasury');
      if (openBtn && !openBtn.dataset.wired) {
        openBtn.dataset.wired = '1';
        openBtn.addEventListener('click', () => {
          const open = (window as unknown as { __ssfOpenTreasury?: () => void })
            .__ssfOpenTreasury;
          if (open) open();
        });
      }
    }

    // EDIT ROOM gate (#33 M2): re-evaluated with every refresh so an owner
    // change (e.g. set via console for the non-owner test path) shows up live.
    const editBtn = panel.querySelector<HTMLButtonElement>('#device-terminal-edit-room');
    const hullBtn = panel.querySelector<HTMLButtonElement>('#device-terminal-edit-hull');
    const editNote = panel.querySelector<HTMLElement>('#device-terminal-edit-room-note');
    if (editBtn && deps.editRoom) {
      const perm = deps.editRoom.permission();
      // Captured BEFORE anything is disabled. Browsers blur a focused button
      // the moment it becomes disabled, so reading document.activeElement
      // afterwards always found focus already outside the panel and the
      // recovery below never ran at all.
      const focusedBefore = document.activeElement as HTMLElement | null;
      const hadFocusInPanel = Boolean(panel && focusedBefore && panel.contains(focusedBefore));
      for (const btn of [editBtn, hullBtn]) {
        if (!btn) continue;
        btn.disabled = !perm.ok;
        btn.style.opacity = perm.ok ? '1' : '0.35';
        btn.style.cursor = perm.ok ? 'pointer' : 'not-allowed';
      }
      editBtn.title = perm.ok ? 'Rearrange this room’s furniture' : perm.reason;
      if (hullBtn) {
        hullBtn.title = perm.ok
          ? 'Mount tanks and engines on the OUTSIDE of the module (stacks too)'
          : perm.reason;
      }
      if (editNote) editNote.textContent = perm.ok ? '' : perm.reason;
      // A permission change can disable the button that currently HAS focus.
      // The browser then moves focus out of the panel, so the arrow-key
      // listener bound to it never fires again and the enabled treasury link
      // becomes unreachable — the traversal defeating itself. Catch that here,
      // where the disabling happens, and land on a stop that still works.
      //
      // Tested against the SAVED reference and the state now: focus was ours,
      // the element that held it is disabled, and focus has since left.
      const lostFocus =
        hadFocusInPanel &&
        focusedBefore instanceof HTMLButtonElement &&
        focusedBefore.disabled &&
        !panel?.contains(document.activeElement);
      if (lostFocus && panel) {
        const stops = [
          ...panel.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]'),
        ].filter((el) => el.offsetParent !== null);
        stops[0]?.focus({ preventScroll: true });
      }
    }

    drawWireframe();
  };

  const drawWireframe = () => {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const S = CANVAS_RES;
    const PAD = 46;
    const scale = (S - PAD * 2) / 12; // world [-6, 6] → canvas
    const px = (wx: number) => PAD + (wx + 6) * scale;
    const pz = (wz: number) => PAD + (wz + 6) * scale; // north (-z) at top

    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = '#0A1018';
    ctx.fillRect(0, 0, S, S);

    // Faint 1m grid
    ctx.strokeStyle = 'rgba(62, 146, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let g = -6; g <= 6; g++) {
      ctx.beginPath(); ctx.moveTo(px(g), pz(-6)); ctx.lineTo(px(g), pz(6)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px(-6), pz(g)); ctx.lineTo(px(6), pz(g)); ctx.stroke();
    }

    // Room bounds
    ctx.strokeStyle = '#3E92B8';
    ctx.lineWidth = 3;
    ctx.strokeRect(px(-6), pz(-6), 12 * scale, 12 * scale);

    // Furniture footprints — derived LIVE from the registry so E3/E4 moves
    // show up for free (every non-null itemAabb).
    ctx.lineWidth = 2;
    for (const item of FURNITURE) {
      const box = itemAabb(item);
      if (!box) continue;
      ctx.strokeStyle = 'rgba(212, 168, 75, 0.55)';
      ctx.strokeRect(px(box.x0), pz(box.z0), (box.x1 - box.x0) * scale, (box.z1 - box.z0) * scale);
    }

    // Door ports colored by live docking state
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const port of livePortView()) {
      const state = deps.dockingSystem?.getDockingState(port.id) ?? null;
      ctx.fillStyle = doorStateColor(state);
      const wpx = port.w * scale;
      const thick = 10;
      if (port.horizontal) {
        ctx.fillRect(px(port.x) - wpx / 2, pz(port.z) - thick / 2, wpx, thick);
        ctx.fillText(port.label, px(port.x), pz(port.z) + (port.z < 0 ? 24 : -24));
      } else {
        ctx.fillRect(px(port.x) - thick / 2, pz(port.z) - wpx / 2, thick, wpx);
        ctx.fillText(port.label, px(port.x) + (port.x < 0 ? 24 : -24), pz(port.z));
      }
    }

    // Player position (live)
    const p = deps.getPlayerPos();
    ctx.fillStyle = '#F0C060';
    ctx.beginPath();
    ctx.arc(px(p.x), pz(p.z), 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(62, 146, 184, 0.6)';
    ctx.font = '18px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('MODULE — TOP-DOWN', PAD, S - 16);
  };

  return {
    mount(host: HTMLElement): void {
      panel = document.createElement('div');
      panel.id = 'device-terminal-pane';
      // Docking-pane palette (docking.ts mountInterfaceControlPanel): gold on
      // dark, monospace. pointer-events re-enabled inside the inert host.
      panel.style.cssText = `
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 420px;
        max-height: 92vh;
        overflow-y: auto;
        background: rgba(4, 8, 22, 0.95);
        border: 1px solid rgba(212, 168, 75, 0.28);
        border-radius: 12px;
        box-shadow: 0 12px 64px rgba(0,0,0,0.9);
        padding: 20px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        color: #d4a84b;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        box-sizing: border-box;
        pointer-events: auto;
      `;
      panel.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
          <span style="font-size:12px; font-weight:800; color:#F0C060; letter-spacing:1px;">▣ ROOM TERMINAL</span>
          <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
        </div>
        <div id="device-terminal-room-name" style="font-size:16px; font-weight:800; color:#D4A84B; letter-spacing:1.5px;">--</div>
        <div style="display:flex; gap:18px; font-size:11px;">
          <span>PEERS: <span id="device-terminal-peers" style="color:#00E5FF; font-weight:bold;">--</span></span>
          <span>NODE: <span id="device-terminal-node" style="font-weight:bold;">--</span></span>
          <span>P2P: <span id="device-terminal-p2p" style="font-weight:bold;">--</span></span>
        </div>
        <div id="device-terminal-power" style="border:1px solid rgba(212,168,75,0.18); border-radius:6px; padding:8px 10px;"></div>
        <canvas id="device-terminal-map" width="${CANVAS_RES}" height="${CANVAS_RES}"
          style="width:${CANVAS_CSS}px; height:${CANVAS_CSS}px; align-self:center; border:1px solid rgba(62,146,184,0.35); border-radius:6px;"></canvas>
        ${deps.editRoom ? `
        <div style="display:flex; flex-direction:column; gap:3px;">
          <div style="display:flex; gap:8px;">
            <button id="device-terminal-edit-room" style="
              flex: 1;
              padding: 8px 12px;
              background: rgba(212, 168, 75, 0.10);
              border: 1px solid rgba(212, 168, 75, 0.45);
              border-radius: 6px;
              color: #F0C060;
              font-family: inherit;
              font-size: 12px;
              font-weight: 800;
              letter-spacing: 1.5px;
              cursor: pointer;
            ">EDIT ROOM ✎</button>
            <button id="device-terminal-edit-hull" style="
              flex: 1;
              padding: 8px 12px;
              background: rgba(62, 146, 184, 0.10);
              border: 1px solid rgba(62, 146, 184, 0.45);
              border-radius: 6px;
              color: #7FD4FF;
              font-family: inherit;
              font-size: 12px;
              font-weight: 800;
              letter-spacing: 1.5px;
              cursor: pointer;
            ">EDIT HULL 🛰️</button>
          </div>
          <div id="device-terminal-edit-room-note" style="font-size:9px; color:#4A5560; letter-spacing:0.5px;"></div>
        </div>` : ''}
        <div>
          <div style="font-size:10px; color:#4A5560; letter-spacing:1px; margin-bottom:4px;">FUEL — NO SENSOR FITTED</div>
          <div style="height:12px; border:1px solid rgba(212,168,75,0.22); border-radius:3px; background:repeating-linear-gradient(45deg, rgba(74,85,96,0.25) 0 6px, transparent 6px 12px);"></div>
        </div>
        <div id="device-terminal-adjacent" style="font-size:10px; color:#4A5560; letter-spacing:0.5px;">NO ADJACENT MODULE DATA</div>
        <div style="border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">
          <div style="font-size:10px; color:${TREASURY_MUTED}; letter-spacing:1px; margin-bottom:4px;">FUNDING</div>
          <div id="device-terminal-funding-source" style="font-size:11px; font-weight:800; color:${TREASURY_MUTED};">READING FUNDING RECORDS…</div>
          <div id="device-terminal-funding-detail" style="font-size:9px; color:${TREASURY_MUTED}; margin-top:3px; line-height:1.5;"></div>
          <!-- Disabled controls leave the tab order, so the reason they are
               disabled cannot live only in their title attributes. -->
          <div id="device-terminal-command-note" style="font-size:8.5px; color:${TREASURY_MUTED}; margin-top:6px;">These actions are not available yet — they arrive with the treasury and node lanes. This terminal never spends.</div>
          <div role="group" aria-label="Funding commands, all currently unavailable" aria-describedby="device-terminal-command-note" style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">
            <button type="button" disabled title="Arrives with the treasury lane — the terminal cannot spend."
              style="font-size:8px; letter-spacing:0.5px; padding:3px 6px; border:1px solid rgba(212,168,75,0.18); border-radius:3px; background:transparent; color:${TREASURY_MUTED}; cursor:not-allowed;">REQUEST COMPANY FUNDING</button>
            <button type="button" disabled title="Arrives with the treasury lane."
              style="font-size:8px; letter-spacing:0.5px; padding:3px 6px; border:1px solid rgba(212,168,75,0.18); border-radius:3px; background:transparent; color:${TREASURY_MUTED}; cursor:not-allowed;">SELECT PROFILE</button>
            <button type="button" disabled title="Arrives with the treasury lane."
              style="font-size:8px; letter-spacing:0.5px; padding:3px 6px; border:1px solid rgba(212,168,75,0.18); border-radius:3px; background:transparent; color:${TREASURY_MUTED}; cursor:not-allowed;">UNBIND</button>
            <button type="button" disabled title="Asks this player's own node for chain state — that lane has not shipped."
              style="font-size:8px; letter-spacing:0.5px; padding:3px 6px; border:1px solid rgba(212,168,75,0.18); border-radius:3px; background:transparent; color:${TREASURY_MUTED}; cursor:not-allowed;">REFRESH PROOF</button>
          </div>
          <button type="button" id="device-terminal-open-treasury"
            style="margin-top:5px; font-size:8px; letter-spacing:0.5px; padding:3px 6px; border:1px solid rgba(212,168,75,0.35); border-radius:3px; background:transparent; color:#F0C060; cursor:pointer;">OPEN 🏦 TREASURY ON YOUR PHONE ›</button>
        </div>
        <div style="font-size:9px; color:${TREASURY_MUTED}; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">SSF ROOM TERMINAL v1 · honest data only · ↑↓ MOVE · ENTER SELECT · ESC STEP BACK</div>
      `;
      // Input capture (plan §D0.3): clicks inside the device UI never reach
      // the canvas handler — clicks that DO reach it release the focus.
      panel.addEventListener('click', (e) => e.stopPropagation());
      panel.querySelector('#device-terminal-power')!.addEventListener('click', async (e) => {
        const pressed = (e.target as HTMLElement).closest('[data-ice]')?.getAttribute('data-ice');
        if (!pressed) return;
        if (pressed === 'thaw') {
          const went = await thawCo2Ice();
          noThaw = typeof went === 'string' ? meltRefusal(went) : '';
          return refresh();
        }
        // 🪢 The others shut a hose.
        if (pressed !== 'take' && pressed !== 'melt') {
          await shutInside(pressed, mayChange);
          return refresh();
        }
        const put = await (pressed === 'take' ? takeIce(mayChange) : meltIce());
        noMelt = typeof put === 'string' ? meltRefusal(put) : '';
        refresh();
      });
      host.appendChild(panel);
      canvas = panel.querySelector<HTMLCanvasElement>('#device-terminal-map');
      // EDIT ROOM (#33 M2): release the focus first, THEN enter edit mode —
      // the wired request() is deviceFocus.releaseThen(→ roomEdit.enter).
      const editBtn = panel.querySelector<HTMLButtonElement>('#device-terminal-edit-room');
      const hullBtn = panel.querySelector<HTMLButtonElement>('#device-terminal-edit-hull');
      if (editBtn && deps.editRoom) {
        const editRoom = deps.editRoom;
        editBtn.addEventListener('click', () => {
          if (!editRoom.permission().ok) return; // gate re-checked at press time
          editRoom.request();
        });
        hullBtn?.addEventListener('click', () => {
          if (!editRoom.permission().ok) return;
          editRoom.requestHull();
        });
      }
      // Keyboard traversal for the panel's controls.
      //
      // Tab cannot do it: main.ts binds Tab globally as the phone's open/close
      // toggle and preventDefaults EVERY press, so the browser never cycles
      // focus. Without this the panel's buttons — EDIT ROOM, EDIT HULL and the
      // treasury link — are reachable by pointer only. Escape is left alone;
      // it belongs to the device-focus controller that steps the player back
      // out of the terminal.
      //
      // Enter and Space need no handling: these are real <button> elements and
      // answer both natively once they can be focused. Disabled controls are
      // skipped, which is also why the reason they are disabled is written in
      // the note beside them rather than in their title attributes.
      // Bound once here rather than read from the module-level `panel`, which
      // unmount() sets to null — a late keydown would otherwise throw.
      const mounted = panel;
      const focusStops = (): HTMLElement[] =>
        [...mounted.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]')]
          .filter((el) => el.offsetParent !== null);
      mounted.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const stops = focusStops();
        if (stops.length === 0) return;
        e.preventDefault();
        const here = stops.indexOf(document.activeElement as HTMLElement);
        const step = e.key === 'ArrowDown' ? 1 : -1;
        stops[here < 0 ? 0 : (here + step + stops.length) % stops.length].focus();
      });
      deps.onEngagedChange?.(true);
      // refresh() BEFORE choosing where focus lands. It applies the EDIT ROOM
      // permission gate, so picking first would land a non-owner on EDIT ROOM
      // and then disable the very button holding focus — dropping focus out of
      // the panel and leaving the enabled treasury link unreachable by the
      // arrow traversal.
      refresh();
      // Somewhere to start from: arrow traversal is useless if nothing in the
      // panel holds focus when it opens. preventScroll because the panel is
      // positioned over the canvas and must not drag the page under it.
      focusStops()[0]?.focus({ preventScroll: true });
    },

    unmount(): void {
      deps.onEngagedChange?.(false);
      panel?.remove();
      panel = null;
      canvas = null;
    },

    update(dt: number): void {
      refreshTimer += dt;
      if (refreshTimer >= 0.25) { // 4 Hz is plenty for status + wireframe
        refreshTimer = 0;
        refresh();
      }
    },
  };
}

// ── M4 map-table focused UI — the solar map, diegetic ────────────────────────

export interface MapTableDeps {
  /** Ask the focus controller to step back (wired to the map's CLOSE button). */
  requestRelease?: () => void;
  /** 🗺️ #192: the current room's doors, for the station atlas's edit buttons. */
  currentDoors?: () => Array<{ id: string; label: string }>;
  /** 🗺️ Step back from the table and open a door's own panel. */
  openDoorPanel?: (doorId: string) => void;
  /** ✏️ #192: does this install hold a pass to that module (the atlas's
   *  BEAM INTO for another module of the station)? */
  canBeamTo?: (roomId: string) => boolean;
  /** ✏️ Step back from the table and beam into that module. */
  beamTo?: (roomId: string) => void;
  /** 🗺️ The local player's id, so a module's owner can read "You". */
  playerId?: () => string;
  /** 🗺️ The local identity key: "You" still, back on a fresh player id. */
  identityPub?: () => string;
  /** 🔧 The modules this room's robots could take apart (#192). */
  modulesToTakeApart?: () => DisassemblyCandidate[];
}

/**
 * ONE SolarSystemMap serves every focus session: its mount() re-parents the
 * existing container on later calls, so canvas, pan/zoom offsets, selection
 * and in-transit travel state survive stepping away from the table. It also
 * keeps the window-level listeners (mousemove/mouseup/resize) single-instance
 * — pre-M4 the standalone overlay held the exact same set for the app's
 * whole lifetime.
 */
let mapTableMap: SolarSystemMap | null = null;
/** 🗺️ #192: the station atlas over the plot — one, like the map. Its deps
 *  are re-pointed at each focus session's. */
let stationPlanView: StationPlanView | null = null;
let stationPlanDeps: MapTableDeps = {};

/**
 * The map table's focused DOM UI (plan §2 M4): a gold-framed panel hosting
 * the migrated SolarSystemMap. Pan/zoom/select/travel are container-local in
 * map.ts already; the map's sim tick is driven from update() so it only
 * advances while the table is actually open (pre-M4 it ticked unconditionally
 * from main.ts's animate loop).
 */
export function createMapTableUI(deps: MapTableDeps = {}): DeviceUI {
  let panel: HTMLDivElement | null = null;
  // 🚚 While the table is open, stations follow what is learned meanwhile (a
  // move from another player, a summary pull), and a move's "departs in …"
  // text is re-read each minute.
  let stopLive: (() => void) | null = null;

  return {
    mount(host: HTMLElement): void {
      panel = document.createElement('div');
      panel.id = 'device-maptable-pane';
      // Gold-frame device-pane idiom (device-terminal-pane / docking pane),
      // sized for a map: ~80vw × 78vh. pointer-events re-enabled inside the
      // inert #device-ui-host.
      panel.style.cssText = `
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 80vw;
        height: 78vh;
        background: rgba(4, 8, 22, 0.95);
        border: 1px solid rgba(212, 168, 75, 0.28);
        border-radius: 12px;
        box-shadow: 0 12px 64px rgba(0,0,0,0.9);
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        color: #d4a84b;
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        box-sizing: border-box;
        pointer-events: auto;
      `;
      panel.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
          <span style="font-size:12px; font-weight:800; color:#F0C060; letter-spacing:1px;">◉ HOLOTABLE — SOL SYSTEM PLOT</span>
          <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
        </div>
        <div id="device-maptable-body" style="flex:1; position:relative; overflow:hidden; border-radius:8px;"></div>
      `;
      // Input capture (plan §D0.3): clicks inside the device UI never reach
      // the canvas handler — clicks that DO reach it release the focus.
      panel.addEventListener('click', (e) => e.stopPropagation());
      host.appendChild(panel);

      const body = panel.querySelector<HTMLDivElement>('#device-maptable-body')!;
      if (!mapTableMap) {
        mapTableMap = new SolarSystemMap();
        mapTableMap.mount(body); // panel is in the document — listeners bind live
        // 🔮 #251: the plot in three dimensions where Spark runs (the canvas
        // shows until it has loaded, and stays where it never does).
        const map = mapTableMap;
        void createPlotView3D().then((view) => {
          if (view && mapTableMap === map) map.attachPlot3D(view);
          else view?.unmount();
        });
        mapTableMap.onTravelComplete((destinationId) => {
          // Zone-shard swap stays a console note (the overlay-era phone-chat
          // log lived in main.ts and is retired with the overlay wiring).
          console.log(`[Sharding Node] Swapping direct channel to room zone: ${destinationId}`);
        });
        // The map's own CLOSE button now means "step back from the table".
        document.getElementById('solarmap-close-btn')
          ?.addEventListener('click', () => deps.requestRelease?.());
        // Debug handle (kept from the standalone-overlay era — verification
        // scripts and console poking reach the live instance here).
        (window as unknown as { solarSystemMap: SolarSystemMap }).solarSystemMap = mapTableMap;
      } else {
        mapTableMap.mount(body); // re-parents the existing container
      }
      // 🗺️ #192: VIEW STATION ATLAS covers the plot with that station's plan.
      stationPlanDeps = deps;
      if (!stationPlanView) {
        stationPlanView = new StationPlanView({
          atlas: () => readStationAtlas(),
          currentRoomId: () => currentRoomId(),
          playerId: () => stationPlanDeps.playerId?.() ?? '',
          identityPub: () => stationPlanDeps.identityPub?.() ?? '',
          ships: () => Object.values(readPlanetStore().ships),
          dismantled: () => dismantledRoomIds(),
          doors: () => stationPlanDeps.currentDoors?.() ?? [],
          openDoorPanel: (doorId) => stationPlanDeps.openDoorPanel?.(doorId),
          canBeamTo: (roomId) => stationPlanDeps.canBeamTo?.(roomId) ?? false,
          beamTo: (roomId) => stationPlanDeps.beamTo?.(roomId),
          onBack: () => stationPlanView?.hide(),
          disassembly: () => ({
            builds: readRoomBuilds().builds,
            candidates: stationPlanDeps.modulesToTakeApart?.() ?? [],
          }),
        });
      }
      stationPlanView.mount(body);
      mapTableMap.onStationAtlas((stationId) => {
        const station = listStationRecords().find((st) => st.id === stationId);
        if (station) stationPlanView?.show(station);
      });
      // An open plan follows its station's CURRENT record (a move changes its
      // planet, so its ships), and closes when the station is gone.
      const refreshPlan = () => {
        const open = stationPlanView?.openStationId();
        if (!open) return;
        const fresh = listStationRecords().find((st) => st.id === open);
        if (fresh) stationPlanView?.refresh(fresh);
        else stationPlanView?.hide();
      };
      // Every station around each planet, "you are here" on the current one.
      mapTableMap.refreshStations(undefined, holotableStation());
      mapTableMap.show();
      stopLive?.();
      const refresh = () => {
        mapTableMap?.refreshStations(undefined, holotableStation());
        refreshPlan();
      };
      const offSummary = subscribePlanetSummary(refresh);
      const offMove = subscribeStationMove(refresh);
      // A layout learned while the plan is open (a peer's harvest) redraws it.
      const offAtlas = subscribeSharedAtlas(refreshPlan);
      // 🔧 A job on one of the modules begun or over, and its own clock.
      const offBuilds = subscribeModuleBuilds(refreshPlan);
      const jobTick = window.setInterval(() => {
        if (readRoomBuilds().builds.length > 0) refreshPlan();
      }, BUILDS_REDRAW_MS);
      const tick = window.setInterval(refresh, 60_000);
      stopLive = () => {
        offSummary(); offMove(); offAtlas(); offBuilds();
        window.clearInterval(tick); window.clearInterval(jobTick);
        stopLive = null;
      };
    },

    unmount(): void {
      stopLive?.();
      stationPlanView?.hide();
      mapTableMap?.hide();
      panel?.remove();
      panel = null;
    },

    update(_dt: number): void {
      // Gate the sim tick to the open table (#33 M4) — orbits, transit
      // progress and the selection pulse only advance while someone watches.
      if (mapTableMap?.isOpen()) mapTableMap.tick();
    },
  };
}

// ── #45 v1 game-table focused UI — flippable surface + game picker ───────────

export interface GameTableUIDeps {
  /** Furniture item id — the key into the room doc's `games` map. */
  itemId: string;
  /**
   * Flip/board handle of THIS table's built top (null for tables whose
   * handle was never collected — the FLIP affordance disables itself).
   */
  top: GameTableTopHandle | null;
  /**
   * 🎲 #227: the fully-3D checkers layer (checkersSession.ts, built by
   * World). While the table holds checkers with its board face up, this
   * UI hides its panel and mounts the layer instead — play happens on the
   * 3D table. Null: checkers has no surface here (headless tests).
   */
  checkers: BoardGameTableLayer | null;
  /** ♟ The fully-3D chess layer (chessSession.ts, built by World) — the
   *  same hand-off for a chess game. Null: no chess surface here. */
  chess: BoardGameTableLayer | null;
}

/** The slice of a 3D board-game layer (checkersSession.ts /
 *  chessSession.ts) this UI drives — declared here so devices.ts never
 *  imports the session modules (editMode would cycle). */
export interface BoardGameTableLayer {
  /** Attach the capture layer + HUD. `refresh` asks this UI to re-pick
   *  its face (after a flip or a reset leaves the game). */
  mount(host: HTMLElement, refresh: () => void): void;
  unmount(): void;
  /** Bot pump (runs only while mounted — the documented v1 sleep rule). */
  update(dt: number): void;
  /** That game's half of the table's RESET gate. */
  canReset(): boolean;
}
/** The checkers layer's name before chess joined it on the table. */
export type CheckersTableLayer = BoardGameTableLayer;

const GT_GOLD = '#d4a84b';
const GT_GOLD_BRIGHT = '#F0C060';
const GT_DIM = '#4A5560';

/**
 * The game table's focused DOM UI (#45 v1): FLIP affordance for the two-face
 * top and the GAME PICKER. ALL game state lives in the room doc's `games`
 * map (games/gamesDoc.ts): every transition is read → pure-engine compute →
 * transacted write, and every repaint is observer-driven — a second tab (or
 * a rejoin) converges from the doc alone.
 *
 * 🎲 #227 / ♟: neither board game lives in this panel any more. When the
 * table holds checkers or chess with its board face up, the panel steps
 * aside and that game's 3D layer (deps.checkers / deps.chess) takes over —
 * pieces on the table, clicks on the table, a ⚙ token for options.
 *
 * Honest-scope notes baked into the panel: the card face has no games yet
 * (war/poker/solitaire arrive per brainstorming/games-plan.md), and the
 * trivial bots only "think" while their human player has the table focused.
 */
export function createGameTableUI(deps: GameTableUIDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let unsubscribe: (() => void) | null = null;
  let host: HTMLElement | null = null;
  /** The 3D layer that owns the view right now (panel hidden), or null. */
  let mounted: BoardGameTableLayer | null = null;

  /** RESET gate for whatever lives on the table. */
  const canClearTable = (): boolean => {
    const t = readTable(deps.itemId);
    if (!t) return false;
    if (t.kind === 'checkers') return deps.checkers?.canReset() ?? false;
    if (t.kind === 'chess') return deps.chess?.canReset() ?? false;
    // 🏒 An air-hockey state under a GAME TABLE's key is foreign — the
    // air-hockey UI writes only under its own table's item id, so this can
    // only be a malformed/hostile peer write. No participants are derivable
    // for a game this table can't host: let ANYONE clear it (unwedge rule).
    // 🐊 Insatiable alligators (#185) is foreign here the same way.
    return true;
  };

  /** Clear the table back to the GAME PICKER (lets players switch games;
   *  the whole-value LWW caveat applies — RESET again recovers). */
  const clearToPicker = (): void => {
    if (!canClearTable()) return;
    clearTable(deps.itemId);
  };

  // ── Panel rendering (trunk-UI idiom: re-render + re-attach on change) ──────

  /**
   * 🎲 #227 / ♟: hand the view to the 3D layer of the board game on the
   * table while its board face is up and at rest, and take it back
   * otherwise. Returns true while a layer has it — the panel then stays
   * hidden and unrendered.
   */
  const syncBoardLayer = (): boolean => {
    // No top → nothing to pick on; keep the panel (its RESET stays reachable).
    const kind = readTable(deps.itemId)?.kind;
    const faceUp = !!deps.top && !!host
      && !(deps.top?.isCardsUp() ?? false) && !(deps.top?.isFlipping() ?? false);
    const want = !faceUp ? null
      : kind === 'checkers' ? deps.checkers
      : kind === 'chess' ? deps.chess
      : null;
    if (mounted && mounted !== want) {
      mounted.unmount();
      mounted = null;
    }
    if (want && !mounted && host) {
      want.mount(host, () => render());
      mounted = want;
    }
    if (panel) panel.style.display = mounted ? 'none' : 'flex';
    return mounted !== null;
  };

  const render = (): void => {
    if (!panel) return;
    if (syncBoardLayer()) return;
    const cardsUp = deps.top?.isCardsUp() ?? false;
    const flipping = deps.top?.isFlipping() ?? false;
    const surface = flipping ? 'FLIPPING…' : cardsUp ? 'CARD FELT' : 'CHECKERBOARD';

    const btn = (id: string, label: string, disabled: boolean, title = ''): string => `
      <button id="${id}" ${disabled ? 'disabled' : ''} title="${title}" style="
        padding: 6px 10px;
        background: rgba(212, 168, 75, ${disabled ? '0.04' : '0.10'});
        border: 1px solid rgba(212, 168, 75, ${disabled ? '0.18' : '0.45'});
        border-radius: 6px;
        color: ${disabled ? GT_DIM : GT_GOLD_BRIGHT};
        font-family: inherit;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 1.5px;
        cursor: ${disabled ? 'not-allowed' : 'pointer'};
        opacity: ${disabled ? '0.5' : '1'};
      ">${label}</button>`;

    const table = readTable(deps.itemId);

    // ── The board face: game picker / a board game / foreign state ──
    let boardFace: string;
    if (table === null) {
      boardFace = `
        <div style="display:flex; flex-direction:column; gap:10px; border:1px solid rgba(212,168,75,0.18); border-radius:6px; padding:16px 12px;">
          <div style="font-size:11px; font-weight:800; color:${GT_GOLD_BRIGHT}; letter-spacing:1.5px;">CHOOSE A GAME</div>
          <div style="display:flex; gap:10px;">
            ${btn('gt-pick-chess', '♟ CHESS', false, 'Full rules — castling, en passant, checkmate')}
            ${btn('gt-pick-checkers', '⛀ CHECKERS', false, 'American rules, forced captures')}
          </div>
          <div style="font-size:9px; color:rgba(212,168,75,0.5);">Anyone at the table picks; click a piece on the table to take its side. RESET brings this menu back.</div>
        </div>`;
    } else if (table.kind === 'chess' || table.kind === 'checkers') {
      // 🎲 #227 / ♟: both board games are played on the 3D table — this face
      // only shows for the instant the top is mid-flip (the layer steps
      // aside then), or where no layer was supplied.
      boardFace = `
        <div id="gt-status" style="font-size:10px; font-weight:800; letter-spacing:1px; color:${GT_GOLD_BRIGHT};">${
          table.kind === 'chess' ? '♟ CHESS' : '⛀ CHECKERS'
        } IS PLAYED ON THE TABLE</div>
        <div style="display:flex; gap:8px; justify-content:flex-end;">
          ${btn('gt-reset', 'RESET', !canClearTable(),
            canClearTable() ? 'Clear the table (back to the game menu)' : 'Players at the table or anyone who can edit this room can reset a live game')}
        </div>`;
    } else {
      // 🏒 Foreign state: an air-hockey (or 🐊 alligators) record under this
      // GAME TABLE's key. Those UIs write only under their own table's id, so this
      // can only come from a malformed or hostile peer write. Render a
      // recovery strip instead of wedging — RESET (enabled for anyone via
      // canClearTable's airhockey arm) clears it back to the game picker.
      boardFace = `
        <div id="gt-status" style="font-size:10px; font-weight:800; letter-spacing:1px; color:#FF6E40;">UNRECOGNISED TABLE STATE</div>
        <div style="font-size:10px; color:rgba(212,168,75,0.75); line-height:1.6;">
          This table's synced entry holds a game this surface can't host
          (${table.kind === 'airhockey' ? 'air hockey' : 'insatiable alligators'}). RESET clears it back to the game menu.
        </div>
        <div style="display:flex; gap:8px; justify-content:flex-end;">
          ${btn('gt-reset', 'RESET', !canClearTable(), 'Clear the table (back to the game menu)')}
        </div>`;
    }

    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
        <span style="font-size:12px; font-weight:800; color:${GT_GOLD_BRIGHT}; letter-spacing:1px;">▦ GAME TABLE</span>
        <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
      </div>
      <div style="display:flex; align-items:center; gap:10px;">
        <span style="font-size:10px; color:${GT_DIM}; letter-spacing:1.5px;">SURFACE:</span>
        <span style="flex:1; font-size:11px; font-weight:800; color:${GT_GOLD}; letter-spacing:1.5px;">${surface}</span>
        ${btn('gt-flip', '⟲ FLIP TABLE', !deps.top || flipping,
          deps.top ? 'Flip to the other playing surface' : 'This table top is not animatable')}
      </div>
      ${cardsUp ? `
      <div style="display:flex; flex-direction:column; gap:8px; border:1px solid rgba(212,168,75,0.18); border-radius:6px; padding:14px 12px; background:rgba(10,24,14,0.5);">
        <div style="font-size:11px; font-weight:800; color:${GT_GOLD_BRIGHT}; letter-spacing:1.5px;">♠ CARD FELT</div>
        <div style="font-size:10px; color:rgba(212,168,75,0.75); line-height:1.6;">
          NO DECK DEALT — war, two-player poker and solitaire arrive with the
          games roadmap (brainstorming/games-plan.md). Flip back for the board games.
        </div>
      </div>` : boardFace}
      <div style="font-size:9px; color:#33404E; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">
        SSF GAME TABLE · chess (full rules) and checkers (American rules) play on the 3D table · state synced via room doc · flip is per-player (only you see the other face)
      </div>
    `;

    panel.querySelector<HTMLButtonElement>('#gt-flip')?.addEventListener('click', () => {
      if (!deps.top || deps.top.isFlipping()) return;
      deps.top.flip(() => render()); // completion swaps the panel face
      render();                      // immediate: show FLIPPING…
    });
    // Picker.
    panel.querySelector<HTMLButtonElement>('#gt-pick-chess')?.addEventListener('click', () => {
      if (readTable(deps.itemId) === null) writeGame(deps.itemId, initialChessState());
    });
    panel.querySelector<HTMLButtonElement>('#gt-pick-checkers')?.addEventListener('click', () => {
      if (readTable(deps.itemId) === null) writeGame(deps.itemId, initialState());
    });
    // Shared RESET → back to the picker (every kind).
    panel.querySelector<HTMLButtonElement>('#gt-reset')?.addEventListener('click', () => clearToPicker());
  };

  return {
    mount(into: HTMLElement): void {
      host = into;
      panel = document.createElement('div');
      panel.id = 'device-gametable-pane';
      // Gold-on-dark monospace shell (room-terminal idiom), nudged above
      // centre so the 3D tabletop stays visible under the downward gaze.
      panel.style.cssText = `
        position: absolute;
        top: 46%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 420px;
        max-height: 92vh;
        overflow-y: auto;
        background: rgba(4, 8, 22, 0.94);
        border: 1px solid rgba(212, 168, 75, 0.28);
        border-radius: 12px;
        box-shadow: 0 12px 64px rgba(0,0,0,0.9);
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        color: ${GT_GOLD};
        font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        box-sizing: border-box;
        pointer-events: auto;
      `;
      // Input capture (plan §D0.3): clicks inside the device UI never reach
      // the canvas handler — clicks that DO reach it release the focus.
      panel.addEventListener('click', (e) => e.stopPropagation());
      into.appendChild(panel);
      // Observer-driven repaint: doc changes (peer moves, claims, resets,
      // rebinds after a rejoin) re-render the whole panel from the doc.
      unsubscribe = subscribeGames(() => render());
      render();
    },

    unmount(): void {
      unsubscribe?.();
      unsubscribe = null;
      mounted?.unmount();
      mounted = null;
      panel?.remove();
      panel = null;
      host = null;
    },

    update(dt: number): void {
      // Single-player bot pumps live in the 3D layers (#227 / ♟): the human
      // claimant's client plays the bot side while the table is focused.
      mounted?.update(dt);
    },
  };
}

// ── 🚀 #30 SH1–SH3: the HELM console — status, fuel, flight + ⚓ #163 docking ──

/**
 * Owner gate for helm writes (REFUEL / DEPART / REDOCK). The helm is the
 * single writer for the ship's fuel + flight records, so the write path is
 * owner-gated at the CALLER (dev-phase honest-client posture — same as edit
 * mode / access mode). A missing setter (headless tests,
 * dev bootstrapping) treats the local player as authorized so the standalone
 * demo keeps working. Wired from main.ts after yjsSync mounts. */
let helmOwnerCheck: (() => boolean) | null = null;
export function setHelmOwnerCheck(cb: (() => boolean) | null): void {
  helmOwnerCheck = cb;
}
function helmIsCommander(): boolean {
  return helmOwnerCheck ? helmOwnerCheck() === true : true;
}

/** Poll cadence for the in-flight countdown + arrival watch (ms). Writer-clock
 *  interpolation is deterministic given (departedAt, etaAt); the tick only
 *  refreshes the DOM, and drives the arrival transition when etaAt passes
 *  under the open panel (a client that never opened the helm still sees the
 *  transition — the state advance is a broadcast owner-write, and everyone's
 *  helm reads the same record). Idempotent under contention: whichever owner
 *  writes first, the second's writeFlightRecord reads the just-published
 *  'redocking' current record and its 'redocking → redocking' self-transition
 *  lands as a no-op republish (writeFlightRecord's isLegalFlightTransition
 *  gate treats self-transitions as legal). */
const HELM_TICK_MS = 250;

/** The station the holotable marks "you are here". A station room is its
 *  own atlas station. A ship is its own one-module station in the atlas
 *  (docks are not station structure), so a ship reads its live dock partner
 *  first, then where its last flight left it; in flight it is at none, even
 *  should a fitting come off mid-trip (the room still follows its flight:
 *  followsFlightRecord, as main.ts places it), nor while flown by hand.
 *  Exported for tests. */
export function holotableStation(): StationRecord | null {
  // 🚏 A running route's timetable, when it rules the flight (A4).
  const resolved = resolveShipFlight();
  const { flight } = resolved;
  // 🕹️ Flown by hand (issue 203), a ship or a one-module station flying by
  // itself is at no station: not even its own, which has left its orbit.
  if (flight.status === 'free-flight') return null;
  if (!followsFlightRecord(flight.status, flightCapable(isShipReady()))) return currentStation();
  if (flight.status !== 'docked') return null;
  const id = stationHere() ?? shipPlaceOf(resolved);
  return listStationRecords().find((st) => st.id === id) ?? null;
}

/** A paired door that is a guest berth, not station structure: flagged
 *  transient, or a DOCK chain (a dock is always transient — records from
 *  before the flag carry only the two-half chain). */
function isTransientBerth(rec: DoorPairing): boolean {
  return rec.transient === true || isDockChain(rec.segments);
}

/** Enumerate the room's PERMANENT chained doors — a paired berth that is
 *  NOT a transient guest-berth. Reads the doors doc (shared truth), so a
 *  peer's dock lands here without a helm round-trip; only the room's own
 *  doors count (a record on a door it lacks holds nothing). */
function enumerateChainedDoors(): string[] {
  const out: string[] = [];
  for (const [id, rec] of readPhysicalDoors()) {
    if (rec.paired !== true) continue;
    if (isTransientBerth(rec)) continue;
    out.push(id);
  }
  return out;
}

/** Does any door of this room hold a live connection right now? */
function hasLiveDock(): boolean {
  for (const [, rec] of readPhysicalDoors()) if (rec.paired === true) return true;
  return false;
}

/** Enumerate the room's TRANSIENT guest-berths — a paired berth that IS a
 *  transient (#67 D2). DEPART releases each (shipArrival.detachBerth) so the
 *  station is "cast off" before the state advances to in-flight (plan §5.1:
 *  undock via the transient-berth detach). */
function enumerateTransientBerths(): string[] {
  const out: string[] = [];
  for (const [id, rec] of readAllDoorsWithPhysical()) {
    if (rec.paired !== true) continue;
    if (!isTransientBerth(rec)) continue;
    out.push(id);
  }
  return out;
}

/** 🚚 The helm's line for a cast-off shipArrival.berthsToCastOff refuses. */
function berthHoldText(why: 'moving' | 'unread' | 'changed', lead: string): string {
  switch (why) {
    case 'moving': return `${lead}: a station moving between planets holds this ship until it arrives.`;
    case 'unread': return `${lead}: this room holds more station move records than the helm can read, so a move there could hold a berth here.`;
    case 'changed': return `${lead}: a berth here changed while the ship cast off. Try again.`;
  }
}

/** Derived flight capability — plan §1.4: at least one fuel tank, engine, and
 *  helm mounted. Ship-ness is DERIVED from furniture (never stored); this is
 *  the read side of that ruling.
 *
 *  PR #134 audit MINOR (dorkmo speed note, verified in-source 2026‑08‑21):
 *  confirmed this walk is NOT per-frame. Callers of countFunction are the
 *  render() closure in createHelmUI (below) and isShipReady (below); render()
 *  is invoked ONLY from (a) the helm's doc observers (furniture / ship /
 *  doors — event-driven, not per-frame), (b) discrete user gestures (picker
 *  change, refuel arm, depart / redock click), (c) the mount()-side initial
 *  paint, and (d) a 4 Hz HELM_TICK_MS setInterval that re-renders ONLY on
 *  the tick the resolved flight (🚏 readResolvedFlight: a ferry route's
 *  timetable, or the stored record) or its in-flight phase changes; in
 *  flight it otherwise writes the moving numbers in place
 *  (helmFlightFigures). World.update / animate() /
 *  requestAnimationFrame never call render() (grep-verified). No cache added:
 *  the walk is FURNITURE.filter over a bounded compile-time array — 3 tag
 *  lookups per render — and caching by furniture-map-change would add a
 *  subscribeFurniture layer whose only savings are already covered by the
 *  observer-driven render cadence. Documented rather than optimized so a
 *  future move (e.g. adding countFunction to a per-frame status readout)
 *  requires a deliberate cache decision, not a silent regression. */
function countFunction(fnTag: string): number {
  return FURNITURE.filter((i) => FURNITURE_DEFS[i.kind]?.functions?.includes(fnTag)).length;
}

/** Public-facing capability check (also used by the exterior-view flight
 *  branch and the tests-side wiring). Exported so exterior/atlas code can
 *  render the ship-ness affordance without duplicating the tag lookup. */
export function isShipReady(): boolean {
  return countFunction('engine') >= 1
      // (⚗️ A tank for hydrogen alone holds no fuel.)
      && shipFuelCapacity() > 0
      && countFunction('helm') >= 1;
}

/** 🚏 The tanks' derived capacity (shipTanks.ts): what the route's fuel meter
 *  and timetable clamp to (main.ts installs them with it). */
export function shipFuelCapacity(): number {
  return capacityOf(shipTanks());
}

// ── 🚏🤖 The robot captain (design §2a) ───────────────────────────────────────
//
// A charging dock aboard whose robot runs the 🚀 Ship pilot routine
// (robotDoc.ts `pilot`) may be named the route's robot captain at the helm,
// while the module can fly (shipPilot.shipPilotEligible). A test or a later
// rule may install its own check. Whether a RUNNING route has a robot captain
// is never read from here: the timetable reads route.robotDockId alone.

let robotCaptainCheck: ((dockItemId: string) => boolean) | null = null;

/** Replace (or, with null, restore) how the helm decides a charging dock's
 *  robot may be the ship's robot captain. */
export function setRobotCaptainCheck(fn: ((dockItemId: string) => boolean) | null): void {
  robotCaptainCheck = fn;
}

/** May this robot (in this module) be the ship's robot captain? A robot goes by
 *  the id of the dock that it came with, or 🔌 has one of its own (robotDoc.ts). */
export function robotCaptainEligible(dockItemId: string): boolean {
  const home = robotHome(dockItemId);
  if (!FURNITURE.some((i) => i.id === home && i.kind === 'charging-dock') || isBeingBuilt(dockItemId)) return false;
  try {
    return robotCaptainCheck
      ? robotCaptainCheck(dockItemId) === true
      : shipPilotEligible({ dockAboard: true, routine: readRobotConfig(dockItemId)?.routine, flightCapable: isShipReady() });
  } catch {
    return false;
  }
}

/** Every robot aboard, for the route editor's pilot picker. */
export function robotCaptainOptions(): Array<{ dockId: string; label: string; eligible: boolean }> {
  return docksHere().flatMap(({ number, robots }) => robots.map((id, i) => ({
    dockId: id,
    label: `🤖 Robot captain (charging dock ${number}${robots.length > 1 ? `, robot ${i + 1}` : ''})`,
    eligible: robotCaptainEligible(id),
  })));
}

/** 🔌 The charging docks in the room, by the numbers that players know them by, and their robots. */
function docksHere(): Array<{ id: string; number: number; robots: string[] }> {
  const ids = FURNITURE.filter((i) => i.kind === 'charging-dock').map((i) => i.id);
  const at = robotsAt(ids);
  return ids.map((id, n) => ({ id, number: n + 1, robots: at.get(id)! }));
}

/** Where the ship is by the flight every reader here follows (resolveShipFlight):
 *  its docks say so, else a running route's timetable, else its stored record. */
function shipPlaceOf({ flight, route }: Pick<ResolvedShipFlight, 'flight' | 'route'>): string {
  return shipLocationId(flight, hasLiveDock(), route !== null);
}

/** Where the helm says this module is. A room that does not follow its flight
 *  record (a station's own room, or one that cannot fly) is where its station
 *  is, as the holotable and the room resolver place it; its record may be an
 *  empty doc's default. */
function helmPlaceId(resolved: Pick<ResolvedShipFlight, 'flight' | 'route'>): string {
  return (followsFlightRecord(resolved.flight.status, flightCapable(isShipReady())) ? null : currentStation()?.id)
    ?? shipPlaceOf(resolved);
}

/** ⛏️ The ship's flight as the rocks with ore follow it (digField.ts). One
 *  resting among them by its record may have docked at a station by hand since,
 *  which writes no flight: its docks say where it is (shipLocationId). */
export function shipFlightHere(): FlightRecord {
  const resolved = resolveShipFlight();
  const { flight } = resolved;
  return flight.status === 'docked' && digSite(flight.locationId)
    ? { ...flight, locationId: shipPlaceOf(resolved) } : flight;
}

/** ⛏️ The ship's time among those rocks, for the robots that dig there
 *  (robotDigDoc.ts). `unsure` where only another player's game can tell: it
 *  rests there by its record, and yet has a live dock, with nothing this game
 *  lists, which may be a friend's ship or a station far away. Two games that see
 *  that differently would take turns to correct each other for good. */
export function digStayHere(): ShipStay {
  // 🚏 A ferry is where its timetable has it, whoever is docked to it.
  const [route, f] = [readShipRoute(), readRouteFlight()];
  if (route && routeRulesFlight(f)) return digStayOf(route, f);
  const flight = shipFlightHere();
  const stay = digStay(flight);
  return stay && flight.status === 'docked' && hasLiveDock() ? { ...stay, unsure: true } : stay;
}

/** ⛏️ Keep the records of the ship's mining robots: once a second, as a player
 *  leaves (main.ts), and as watchMiners says. Never on a copy of the room from
 *  before. */
export function tendMiners(): void {
  if (!roomStateHere()) return;
  const stay = digStayHere();
  tendRobotDig(stay);
  if (emptyHoppers(digDoc())) tendRobotDig(stay);
}

/** ⛏️ And do it in the very moment that this game tells a robot something else,
 *  takes its dock away, sends the ship off or docks it, makes it longer or
 *  shorter, puts something in a crate or takes it out, or makes building
 *  materials: a second later there may be nobody aboard to do it, and the robots
 *  would seem to have gone on as before all the while. */
export function watchMiners(): () => void {
  const now = (mine: boolean): void => { if (mine) tendMiners(); };
  const offs = [subscribeRobot(now), subscribeShip(now), subscribeDoors(now), subscribeFloorPlan(now), subscribeCrates(now), subscribeModuleBuilds(now)];
  return () => { for (const off of offs) off(); };
}

/** 📦 Units that can still come aboard here, in a crate or 🧱 as building materials: as many
 *  as the ship can carry yet, or any number in a module that is none. */
export function cargoLeft(): number {
  if (!flightCapable(isShipReady())) return Infinity;
  const { units, limit } = shipLoad();
  return Math.max(0, limit - units);
}

/** ⛏️ What a pilot goes there for, and what to keep in the tank, where there is
 *  ore to dig; '' for any other place. */
function siteNote(id: string | undefined): string {
  const site = digSite(id);
  return site ? `There is ${oresAt(site)} to dig there with an ore cutter. Keep ${SITES[site].fuel} fuel for the flight back. ${rareAtSite(site, Date.now())}` : '';
}

/** A place as the helm names it. A station that dropped out of the directory
 *  is named as unlisted, never passed off as home (findDestination's
 *  fallback). */
function placeNamed(id: string): StationDestination {
  if (isKnownStation(id) || digSite(id)) return findDestination(id);
  // Waiting in open orbit where a station left (shipArrival).
  const adrift = adriftPlace(id);
  return adrift
    ? { ...findDestination(id), id, planetId: adrift.planetId, name: `open orbit around ${planetById(adrift.planetId).name}` }
    : { ...findDestination(id), id, name: 'an unlisted station' };
}

/** ⚓ This module as the helm reads it: what the flight computer's DOCKING app
 *  goes by (helmCrtDocking.ts), so the two never disagree about the ship. */
export interface HelmShip {
  flight: FlightRecord;
  /** 🚏 A ferry route's timetable flies it, and its keeper docks it. */
  onRoute: boolean;
  /** Where it is (in flight: where it left), and whether that is a station
   *  this game lists. */
  place: { id: string; name: string; listed: boolean };
  destination: { id: string; name: string } | null;
  /** The player may fly it. */
  commander: boolean;
  /** A DEPART or an UNDOCK & FLY waits for its docks to let go, at this helm
   *  or another aboard. */
  castingOff: boolean;
  /** A station's own room: it never departs (stationDirectory.groundedBy). */
  grounded: boolean;
  engines: number;
  fuel: number;
  capacity: number;
  /** Gangways that hold it. */
  gangways: number;
}

export function readHelmShip(now = Date.now()): HelmShip {
  const { flight, route } = resolveShipFlight(now);
  const named = (id: string) => ({ id, name: placeNamed(id).name });
  const at = helmPlaceId({ flight, route });
  const capacity = shipFuelCapacity();
  return {
    flight,
    onRoute: route !== null,
    place: { ...named(at), listed: isKnownStation(at) },
    destination: flight.destinationId ? named(flight.destinationId) : null,
    commander: helmIsCommander(),
    castingOff: castingOffHere() || readCastOffHold(now) !== null,
    grounded: groundedBy() !== null,
    engines: countFunction('engine'),
    fuel: clampFuelToCapacity(readFuelLevel(capacity), capacity),
    capacity,
    gangways: enumerateChainedDoors().length,
  };
}

/**
 * ⚓ #163: what the helm's DOCKING COMPUTER reads and does. world.ts wires it
 * to the room's docking system — the same DOCK / UNDOCK the door panel runs,
 * so the two surfaces can never disagree about a port.
 */
export interface HelmDockingDeps {
  /** Every dock port of this module, in door order. */
  ports: () => DockPortView[];
  /** Every module connected to this one, posed in this room's frame. */
  connected: () => ReturnType<DoorDockingPortSystem['connectedModules']>;
  /** Subscribe to port changes; returns the unsubscribe. */
  subscribe: (cb: () => void) => () => void;
  /** The shipped UNDOCK; its answer (false: the dock holds) settles DEPART. */
  undock: (doorId: string) => void | boolean | Promise<boolean | void>;
  /** The shipped DOCK; its answer (🚏 docking.ts redockPortAnswer: docked, or
   *  why not; a bare false: refused) lets an arrival try the next berth and
   *  say why none took the ship. */
  dock: (doorId: string) => void | boolean | DockAnswer | Promise<boolean | void | DockAnswer>;
  /** 🚚 May the legacy berth on this door (a transient pairing on a door
   *  that is no dock port) let go in a release made at `now`, by the moves
   *  its far room knows too (docking.ts farReleaseAllowed)? DEPART asks
   *  before it lets go of anything. Optional: without it, only the moves
   *  this install knows hold one. */
  releaseAllowed?: (doorId: string, now: number) => Promise<boolean>;
}

/** Port marker colours on the ship atlas (and the status words beside them). */
const PORT_TONE: Record<DockPortView['state']['kind'], string> = {
  docked: '#00E676',
  undocked: '#FFB300',
  free: '#80D8FF',
  gangway: 'rgba(212,168,75,0.6)',
};

function portStatusText(p: DockPortView): string {
  const who = p.partnerName ?? 'the other module';
  switch (p.state.kind) {
    case 'docked': return `DOCKED → ${who}`;
    case 'undocked': return `UNDOCKED · last berth ${who}`;
    case 'gangway': return 'connected by a gangway';
    default: return 'FREE · no berth on record';
  }
}

/** What the last arrival did, in the helm's words — set by whichever path
 *  finished the flight (the open helm's tick, or main.ts's 1 Hz watch), shown
 *  on the next docked render. Cleared at DEPART. */
let lastArrivalNote: ArrivalNote | null = null;
/** Open helms re-render when the note changes — an arrival finished by
 *  main.ts's watch writes no doc value the helm observes. */
const arrivalNoteListeners = new Set<() => void>();

/** 🧾 `tie`: a route keeper's note, shown only while it still holds at its
 *  stay (helmRoute.routeNoteStands): another rider's dock, STOP or SKIP ends
 *  a hold, and the ferry moving on ends every other one. */
interface ArrivalNote {
  text: string;
  tone: 'ok' | 'warn';
  tie?: RouteNoteTie;
}

function setArrivalNote(note: ArrivalNote | null): void {
  lastArrivalNote = note;
  redrawHelms();
}

/** Redraw every open helm (they subscribe through subscribeArrivalNote). */
function redrawHelms(): void {
  for (const fn of arrivalNoteListeners) fn();
}

function subscribeArrivalNote(fn: () => void): () => void {
  arrivalNoteListeners.add(fn);
  return () => { arrivalNoteListeners.delete(fn); };
}

/** Forget the last arrival — main.ts calls it on every room join, so one
 *  ship's arrival never shows on another ship's helm. */
export function clearShipArrivalNote(): void {
  arrivalNoteRoom++;
  setArrivalNote(null);
}

/** Bumped on every room join (clearShipArrivalNote). */
let arrivalNoteRoom = 0;

/** 🚚 A DEPART waiting for its docks to let go, whichever helm started it
 *  (`by`: its cast-off token), and the room join it began in (`room`:
 *  arrivalNoteRoom): one at a time. Every open helm redraws when it ends
 *  (redrawHelms): the one that started it may have closed meanwhile, and
 *  another opened. A helm in another tab or install waits for it too, by
 *  its shared hold (shipDoc.CastOffHold). One the player walked away from
 *  writes nothing more, however long its far rooms take to answer, so it
 *  holds no helm of the room joined since (castingOffHere); and its end
 *  clears only itself, never a DEPART begun there meanwhile. */
let castingOff: { by: string; room: number } | null = null;

/** Is a DEPART begun since the last room join still casting off? */
function castingOffHere(): boolean {
  return castingOff !== null && castingOff.room === arrivalNoteRoom;
}

/** How long a DEPART waits, once it has taken the cast-off hold, for a hold
 *  another helm took at the same moment to arrive: the doc keeps one of the
 *  two, and only that one's DEPART goes on. */
const CAST_OFF_SETTLE_MS = 1_500;

/** A token naming one DEPART (shipDoc.CastOffHold.by). */
function castOffToken(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** The arrival-note callback for a DOCK started in this room: its answer can
 *  come after the player has left, and then it is not the new room's news. */
export function arrivalNoteHere(): (outcome: ArrivalOutcome | null) => void {
  const room = arrivalNoteRoom;
  return (outcome) => { if (room === arrivalNoteRoom) noteShipArrival(outcome); };
}

/** Record an arrival outcome for the helm (shipArrival.completeArrival). */
export function noteShipArrival(outcome: ArrivalOutcome | null): void {
  if (!outcome) return;
  const gate = (g: number | undefined) => (g !== undefined ? `gate ${g}` : 'the berth');
  if (outcome.kind === 'rocks') {
    const landed = digSite(outcome.at) === 'moon' ? 'Landed on' : 'Arrived at';
    const there = outpostsAt(outcome.at);
    setArrivalNote({
      text: `${landed} ${placeNamed(outcome.at).name}. The rocks are in reach of the ore cutter.`
        + (there.length === 0 ? '' : ` ${inShort(there)} ${there.length > 1 ? 'are' : 'is'} parked here: to dock, pick ${there.length > 1 ? 'one' : 'it'} under KNOWN MODULE at one of the ship's ports.`),
      tone: 'ok',
    });
    return;
  }
  if (outcome.kind === 'docking') {
    setArrivalNote({ text: `Arrived at ${outcome.stationName} — docking at ${gate(outcome.gate)}…`, tone: 'ok' });
    return;
  }
  if (outcome.kind === 'docked') {
    // 🚏 A route's ferry announces a gate change (choice 9).
    setArrivalNote({
      text: outcome.gateChange && outcome.gate !== undefined
        ? `Gate change: docked at ${outcome.stationName}, gate ${outcome.gate}.`
        : outcome.gate !== undefined
          ? `Docked at ${outcome.stationName}, gate ${outcome.gate}.`
          : `Docked at ${outcome.stationName}.`,
      tone: 'ok',
      ...(outcome.routeStay ? { tie: { ...outcome.routeStay } } : {}),
    });
    return;
  }
  // 🚏 A route's keeper says what the ferry does about a refusal (A5).
  const route = outcome.route;
  if (route) {
    const at = outcome.stationName;
    setArrivalNote({
      tone: 'warn',
      ...(outcome.routeStay ? { tie: { ...outcome.routeStay, ...(route.action === 'hold' ? { hold: true } : {}) } } : {}),
      text: route.action === 'hold'
        ? `Berth at ${at} is occupied. Holding until it is free.`
        : route.action === 'skip'
          // 🧾 The captain's §4 line: removed, or closed to this ferry.
          ? skipLine(route.why ?? 'gone', at, route.nextStopName)
          : outcome.reason === 'no-berth'
            ? `Can't open the berth at ${at} from here (no pass). Riding on to ${route.nextStopName}.`
            : outcome.reason === 'unreachable'
              ? `Can't reach the berth at ${at} from here. Riding on to ${route.nextStopName} unless another rider docks.`
              : `Can't dock at ${at} from here. Riding on to ${route.nextStopName} unless another rider docks.`,
    });
    return;
  }
  setArrivalNote({
    tone: 'warn',
    text: outcome.reason === 'berths-taken'
      ? `Arrived at ${outcome.stationName} — every berth the ship tried refused it (taken, closed, out of reach, not open to this ship, or no rights or room at the port). Check the dock port's panel, dock from it when that clears, or ask the station's owner for a gate that docks by permission (a flight computer's DOCKING app asks for you).`
      : outcome.reason === 'occupied'
      ? `Arrived at ${outcome.stationName} — every berth the ship tried is occupied (or not open to this ship). Dock from a door panel when one frees up.`
      : outcome.reason === 'unreachable'
      ? `Arrived at ${outcome.stationName} — its berths could not be reached from here, so the ship did not dock. Try DOCK from a door panel.`
      : outcome.reason === 'berth-gone'
      ? `Arrived at ${outcome.stationName} — the berth the ship knew there has been removed. Dock from a door panel at another one.`
      : outcome.reason === 'already-docked'
      ? `Arrived at ${outcome.stationName} — already docked there.`
      : outcome.reason === 'in-transit'
      ? `Arrived — but ${outcome.stationName} has left for another planet, so there is no berth in reach. Pick another destination.`
      : outcome.reason === 'unlisted-station'
        ? `Arrived — but that station is no longer on the station list, so there is no berth to dock at. Dock from a door panel, or pick another destination.`
        : outcome.reason === 'no-port'
        ? `Arrived at ${outcome.stationName} — no dock port could dock (none fitted, or each one docked, busy, or not yours to dock). Fit one at a door (door panel › +DOCK), or check the dock ports' panels, and dock from one when that clears.`
        : outcome.barred
        ? `Arrived at ${outcome.stationName} — none of its gates is open to this ship from here (closed to it, reserved for another ship, or in a module this game holds no pass for). Ask the station's owner, or dock from a door panel.`
        : `Arrived at ${outcome.stationName} — no berth on record there. Dock from a door panel (pick a module, INITIATE); the ship remembers it for next time.`,
  });
}

/** DEPART's checks over every input as it is now — the picker and the doc
 *  may have moved since the render (a peer just bolted on a gangway), and
 *  again while the docks let go (a launch window passed, a peer drew on the
 *  tanks): the hop and the tanks that fly it, or null when any refuses. */
function departureNow(fromId: string, destId: string): { hop: HopPlan; fuel: number; capacity: number } | null {
  const now = Date.now();
  if (isTowing(currentRoomId(), now)) return null;
  const capacity = shipFuelCapacity();
  const fuel = clampFuelToCapacity(readFuelOffRoute(capacity), capacity);
  const hop = destId ? planHop(fromId, destId, now) : null;
  const refusal = canDepart({
    flightCapable: flightCapable(isShipReady()),
    // 🚏 Where a route rules the flight, its timetable says where the ship is.
    currentStatus: resolveShipFlight(now).flight.status,
    currentFuel: fuel,
    destinationId: destId,
    chainedDoors: enumerateChainedDoors(),
    ownerAuthorized: helmIsCommander(),
    locationId: fromId,
    ...(destId ? { hop } : {}),
    // Off route, DEPART pauses the route first; a route no checkpoint
    // anchors yet holds the ship.
    routeRunning: isRouteRunning(readShipRoute()) && readRouteFlight(now) === null,
  });
  // 🕹️ A station flying by hand takes no ships until it parks.
  return refusal.ok && hop && fuel >= hop.fuelCost && !stationsAway(now).has(destId) ? { hop, fuel, capacity } : null;
}

/** DEPART's flight record — the FAST path docked → in-flight. departedAt is
 *  the transfer burn — the next launch window, which may still be ahead
 *  (every viewer shows the hold until then). */
function departureFlight(fromId: string, destId: string, hop: HopPlan): FlightRecord {
  return {
    status: 'in-flight',
    locationId: fromId,
    destinationId: destId,
    departedAt: hop.departAt,
    etaAt: hop.arriveAt,
    // A whole ms, no later than the burn (flight times are whole ms).
    castOffAt: Math.floor(Math.min(Date.now(), hop.departAt)),
    // Where the ship and its destination orbit now: the ship stays at the
    // one until it arrives, and arrival compares against the other.
    ...castOffPlaces(fromId, destId),
  };
}

/**
 * The helm's focused UI (SH1 + SH2 + SH3): a SHIP STATUS checklist derived
 * LIVE from the room's furniture (the fittings ARE the requirements — #62's
 * physical-item ruling applied to ships); the fuel gauge (ship doc truth,
 * capacity derived from mounted tanks) with REFUEL; the FLIGHT PLAN —
 * DESTINATION picker over the other stations orbiting this planet
 * (stationDirectory.ts) and DEPART funneled through canDepart so the refusal
 * reason is SHOWN; a live countdown while in flight; and — ⚓ #163 — the
 * DOCKING COMPUTER (DOCK / UNDOCK per port, the SHIP ATLAS for several).
 *
 * DEPART remembers the berth being left, UNDOCKs every docked port with the
 * shipped UNDOCK, debits fuel and writes `docked → in-flight`. Arrival is
 * READ-side (plan §2): once now ≥ etaAt every viewer draws it; the commander's
 * tick writes `in-flight → redocking`, then shipArrival.completeArrival writes
 * `docked` at the destination and DOCKs at the station's berth with the
 * shipped DOCK. Every flight write passes writeFlightRecord's shape +
 * legal-transition gate (shipDoc.ts).
 */
export function createHelmUI(docking?: HelmDockingDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  const unsubs: Array<() => void> = [];
  /** The port the docking computer acts on (several ports ⇒ picked on the map). */
  let selected: string | null = null;
  /** Port marker hit areas on the atlas canvas, CSS px — rebuilt every draw. */
  let markers: Array<{ doorId: string; x: number; y: number }> = [];
  let pickerDestId: string | null = null;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let wasTowing = false;
  let wasHeld = false;
  // Refuel confirm-arm — one click primes, second confirms. Cleared by any
  // record change (a peer refuel resets everyone's arm).
  let refuelArmed = false;
  const shipDocking: ShipDockingApi | null = docking
    ? { ports: docking.ports, undock: docking.undock, dock: docking.dock }
    : null;

  // 🚏 The ROUTE panel (helmRoute.ts): the editor works on a local draft (a
  // route needs two stops before it can be saved, and a peer's save must not
  // be overwritten by a half-built one). `draftSeed` is the saved route the
  // draft was taken from; an unedited draft follows the saved route.
  let routeOpen = false;
  let draft: RouteDraft | null = null;
  let draftDirty = false;
  let draftSeed = '';
  /** A route answer said under its buttons for a moment. */
  let routeFlash: { text: string; tone: 'ok' | 'warn'; until: number } | null = null;
  /** The picker value for the route's next stop when this game does not list
   *  it (the route DEPART still flies there: it plans from its own copy). */
  const ROUTE_NEXT = 'route:next';
  /** The run and stay the picker was last put on the next stop for. */
  let pickerRouteKey = '';
  /** 🧭 The flight plan loaded from the phone (flightPlan.ts), while the
   *  picker stays on its destination; and what loading one last said. */
  let loadedPlan: { plan: FlightPlan; destId: string } | null = null;
  let planFlash: { text: string; tone: 'ok' | 'warn'; until: number } | null = null;
  /** The plan the picker shows picked, kept across renders while it is
   *  loaded or its message stands (so the picker's arrow keys step on). */
  let planPickId = '';
  /** 🧭📱 Tell the phone and the goggles (helmPlanLink.ts) what is loaded. */
  const tellLoaded = (): void => {
    if (!panel || !loadedPlan) {
      setHelmLoadedPlan(null);
      return;
    }
    const destId = loadedPlan.destId;
    const destName = listStationRecordsNow().find((st) => st.id === destId)?.name ?? loadedPlan.plan.to.name;
    setHelmLoadedPlan({ plan: loadedPlan.plan, destId, destName });
  };
  /** Load `plan` (the picker's, or one handed in from the phone's PLANS):
   *  the picker goes on to its destination, or the panel says why not. */
  const loadPlan = (plan: FlightPlan): HelmPlanAnswer => {
    const at = Date.now();
    const resolved = resolveShipFlight(at);
    const { flight: f } = resolved;
    let load: { ok: true; destId: string } | { ok: false; why: string };
    if (f.status !== 'docked') {
      load = { ok: false, why: 'The ship is under way: load a flight plan once it has docked.' };
    } else {
      // Where the ship is, as the panel names it.
      const here = placeNamed(helmPlaceId(resolved));
      const away = stationsAway(at);
      const offered = destinationsFrom(here.id).filter((d) => !away.has(d.id)).map((d) => d.id);
      load = planForHelm(plan, { id: here.id, name: here.name }, offered, localStationId);
    }
    planPickId = plan.id;
    if (load.ok) {
      pickerDestId = load.destId;
      loadedPlan = { plan, destId: load.destId };
      planFlash = null;
    } else {
      loadedPlan = null;
      planFlash = { text: load.why, tone: 'warn', until: at + 10_000 };
      setTimeout(() => { if (panel) render(); }, 10_050);
    }
    render();
    tellLoaded();
    if (!load.ok) return load;
    const destId = load.destId;
    return { ok: true, to: listStationRecordsNow().find((st) => st.id === destId)?.name ?? plan.to.name };
  };
  /** 🚏📢 Design §5: the captain's lines, shown at the helm too (a person
   *  flying with no robot captain hears no robot). Its own memory, local to
   *  this open helm (shipPilot.helmAnnouncerStep); stepped once a second. */
  let announcer: HelmAnnouncer = freshHelmAnnouncer();
  let announcedAt = 0;
  /** 🕹️ Free flight: why AUTO-DOCK or UNDOCK & FLY could not go, shown
   *  under its button for a moment; and what the panel's buttons were last
   *  drawn for (freePanelKey), so a zone change redraws them. */
  let freeNote: { text: string; until: number } | null = null;
  let freeKey = '';
  const flashFree = (text: string): void => {
    const note = { text, until: Date.now() + 8_000 };
    freeNote = note;
    // Nothing else re-renders an idle helm, so the note clears itself.
    setTimeout(() => {
      if (freeNote !== note) return;
      freeNote = null;
      if (panel) render();
    }, 8_050);
  };
  /** Let go of the stick (keys and pose): the ship coasts on. */
  const letGo = (): void => {
    releaseStickKeys();
    releaseStick(shipFuelCapacity());
  };

  const flashRoute = (text: string, tone: 'ok' | 'warn' = 'warn'): void => {
    routeFlash = { text, tone, until: Date.now() + 8_000 };
  };
  /** Does this game hold a pass for `roomId` (choice 6: the editor warns
   *  about stops it holds none for)? */
  const holdsPassFor = (roomId: string): boolean =>
    resolveRememberedBerth({ doorId: 'north', roomId }, shipDocking?.ports() ?? []) !== null;
  /** The port a new route docks with: the one docked now, else the first. */
  const defaultRoutePort = (ports: DockPortView[]): string | null =>
    (ports.find((p) => p.state.kind === 'docked') ?? ports[0])?.doorId ?? null;
  const routeSeed = (r: ShipRoute | null): string =>
    JSON.stringify(r ? routeToWire(routeWithoutRun(r)) : null);

  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

  // One read of the station list per render, however many hops it plans.
  const render = (): void => withStationSnapshot(() => {
    if (!panel) return;
    // Every render swaps the whole panel (a dock landing re-renders it too):
    // remember which control had keyboard focus, and give it back.
    const focused = document.activeElement as HTMLElement | null;
    const refocus = focused && panel.contains(focused)
      ? { pick: focused.dataset.helmPick, dock: focused.dataset.helmDock !== undefined, id: focused.id }
      : null;

    // ── Derived + doc reads (all shape-guarded / defaults on failure) ───────
    const tanks = shipTanks();
    const engines = countFunction('engine');
    const helms = countFunction('helm');
    const capacity = capacityOf(tanks);
    const now = Date.now();
    // 🚏 A4: the route's timetable while it rules the flight, else the stored
    // record (routeFlight is null then).
    const { flight, route: routeFlight } = resolveShipFlight(now);
    const fuel = clampFuelToCapacity(readFuelLevel(capacity), capacity);
    const commander = helmIsCommander();
    const chained = enumerateChainedDoors();
    const capable = flightCapable(isShipReady());
    const location = placeNamed(helmPlaceId({ flight, route: routeFlight }));
    const destination = flight.destinationId ? placeNamed(flight.destinationId) : null;
    const away = stationsAway(now);
    const choices = destinationsFrom(location.id).filter((d) => !away.has(d.id));
    // 🚏 The ship's route: saved, running (a paused one included: routeRun),
    // and — while its timetable rules the flight — the next stop, which the
    // picker starts on at each stay (§2b). The route DEPART flies there from
    // the route's own copy, so it is offered even when this game's list has
    // dropped it (ROUTE_NEXT).
    const savedRoute = readShipRoute();
    const routeRun = isRouteRunning(savedRoute) ? readRouteFlight(now) : null;
    const routeNext = routeFlight && savedRoute ? savedRoute.stops[routeFlight.nextStopIndex] ?? null : null;
    const routeNextId = routeNext ? localStationId(routeNext.stationId) : null;
    const routeNextListed = routeNextId !== null && choices.some((d) => d.id === routeNextId);
    if (routeFlight && savedRoute && routeFlight.status === 'docked') {
      const key = `${savedRoute.startedAt}:${routeFlight.legSeq}`;
      if (key !== pickerRouteKey) {
        pickerRouteKey = key;
        pickerDestId = routeNextListed ? routeNextId : ROUTE_NEXT;
      }
    }
    if (pickerDestId === ROUTE_NEXT && (!routeNext || routeNextListed)) pickerDestId = routeNextListed ? routeNextId : null;
    if (pickerDestId !== ROUTE_NEXT && !choices.some((d) => d.id === pickerDestId)) pickerDestId = choices[0]?.id ?? null;
    /** The picker is on the route's next stop: DEPART is the route's own. */
    const routePick = routeNext !== null && (pickerDestId === ROUTE_NEXT || pickerDestId === routeNextId);
    const pickerDest = pickerDestId && pickerDestId !== ROUTE_NEXT ? findDestination(pickerDestId) : null;
    // The next hop to the picked station: when it leaves (a launch window may
    // still be to come), when it lands, and what it burns.
    const hop = pickerDest ? planHop(location.id, pickerDest.id, now) : null;
    const refusal = canDepart({
      flightCapable: capable,
      currentStatus: flight.status,
      currentFuel: clampFuelToCapacity(readFuelOffRoute(capacity), capacity),
      destinationId: pickerDest?.id ?? '',
      chainedDoors: chained,
      ownerAuthorized: commander,
      locationId: location.id,
      ...(pickerDest ? { hop } : {}),
      // 🚏 A route whose timetable rules flies by its own DEPART (the next
      // stop) or pauses for any other (off route: the DEPART handler). One
      // running that no checkpoint anchors yet holds the ship.
      routeRunning: isRouteRunning(savedRoute) && routeRun === null,
    });

    const check = (ok: boolean) => ok
      ? '<span style="color:#00E676;">✔</span>'
      : '<span style="color:#FF8A80;">✗</span>';
    const row = (label: string, value: string) => `
      <div style="display:flex; justify-content:space-between; gap:10px; padding:5px 0; border-bottom:1px solid rgba(212,168,75,0.10); font-size:11px; text-align:right;">
        <span style="flex:none; color:rgba(212,168,75,0.75);">${label}</span><span>${value}</span>
      </div>`;
    const ready = engines >= 1 && capacity > 0;
    const ports = docking?.ports() ?? [];
    if (!ports.some((p) => p.doorId === selected)) {
      selected = (ports.find((p) => p.state.kind === 'docked') ?? ports[0])?.doorId ?? null;
    }
    const docked = ports.filter((p) => p.state.kind === 'docked');
    const dockingRow = ports.length === 0
      ? '— <span style="color:rgba(212,168,75,0.45);">no dock port</span>'
      : `${check(true)} ${ports.length} port${ports.length === 1 ? '' : 's'} · ${
          docked.length ? `docked to ${esc(docked.map((p) => p.partnerName ?? 'module').join(', '))}` : 'undocked'
        }`;
    // A GANGWAY holds a module as surely as a dock does — it is structure,
    // and UNDOCK does not release it. "Free" means neither.
    const bolted = [...new Set((docking?.connected() ?? []).filter((m) => !m.dock).map((m) => m.name))];
    // A station's own room never DEPARTs (stationDirectory.groundedBy): its
    // status says why in the DEPART line's words, never how to depart.
    const grounded = groundedBy();
    const stationRoomCopy = 'the station\'s own room: its engine, tank and helm keep the station in orbit, and a station never DEPARTs like a ship.';
    const message = !ready
      ? 'NOT SPACEWORTHY YET — mount at least one MAIN ENGINE and one FUEL TANK: a WORKBENCH makes both.'
      : grounded !== null && grounded !== 'bolted'
      ? `ALL SYSTEMS FITTED — but this is ${stationRoomCopy}`
      : bolted.length
        ? `ALL SYSTEMS FITTED — but this module is bolted to ${esc(bolted.join(', '))} by a gangway: structure, not a dock, and it holds the module until it is taken down at its door.${docked.length ? ' UNDOCK releases the docks only.' : ''}`
        // A chain the docking computer does not list (past its read cap, or
        // on a door the layout has dropped) refuses DEPART all the same.
        : chained.length
        ? `ALL SYSTEMS FITTED — but this module is chained to ${chained.length} permanent connector${chained.length === 1 ? '' : 's'}: take the gangway down first (chained modules cannot fly).`
        // 🚏 A running route: the ROUTE panel below departs it, and the
        // route keeper docks it at the stop's gate (not "free to pick").
        : routeFlight !== null
          ? `ALL SYSTEMS FITTED — flying its route: the ROUTE panel below has its timetable.${docked.length ? '' : ' It docks at this stop\'s gate on its own.'}`
          : docked.length
            ? 'ALL SYSTEMS FITTED — this module is spaceworthy. DEPART undocks it and flies; UNDOCK below just lets it drift free.'
            : digSite(location.id)
              ? 'ALL SYSTEMS FITTED — among the rocks. Dig at the ore cutter, then DEPART for home.'
              : 'ALL SYSTEMS FITTED — the module is free: nothing holds it. Pick a destination and DEPART, or DOCK back to a berth.';

    // ⛏️ Kept up by the tick as the robots dig.
    const cargo = helmLoadHtml(shipLoad(now));

    // 🚏 The checklist's ROUTE line (§5).
    const routeStatus = routeStatusLine(savedRoute, routeRun, now);
    const routeRow = `<span style="text-align:right; color:${routeStatus.tone === 'ok' ? '#00E676' : routeStatus.tone === 'warn' ? '#FFB74D' : 'rgba(212,168,75,0.55)'};">${esc(routeStatus.text)}</span>`;

    // ── Fuel gauge: level / capacity, filled bar, refuel button ────────────
    // 🚏 On a running route REFUEL sets the level at the stay the ship is
    // docked at; in flight it waits for the next stop (routeRefuelStay).
    const refuelWaits = routeFlight !== null && routeFlight.status !== 'docked';
    // 🧊⛽ It goes so far for free; what else the tanks hold is made of ice. (A
    // full log of trim burns waits for it however much there is.)
    const freeTo = refuelsTo(capacity, now);
    const refuelDone = fuel >= freeTo && !isBurnLogFull();
    const refuelDisabled = !commander || capacity === 0 || refuelDone || refuelWaits;
    const refuelLabel = !commander
      ? 'COMMANDER ONLY'
      : capacity === 0
        ? 'INSTALL A TANK'
        : refuelDone
          ? fuel >= capacity ? 'TANKS FULL' : `REFUEL IS FREE UP TO ${freeTo}`
          : refuelWaits
            ? 'REFUEL AT THE NEXT STOP'
            : refuelArmed ? 'CONFIRM REFUEL' : 'REFUEL';
    const refuelNote = freeTo < capacity && fuel < capacity
      ? `<div style="font-size:10px; color:rgba(212,168,75,0.7); margin-top:6px; line-height:1.4;">🧊 ${commander && refuelDone ? '' : `REFUEL is free up to ${freeTo}. `}An ELECTROLYSIS MACHINE in this module makes more, ${FUEL_PER_ICE} out of each ice.${capable ? ' And a station of the same owner fills the ship up by itself, with AUTO-REFUEL on at its gate.' : ''}</div>`
      : '';

    // ── Flight panel (status-driven) ────────────────────────────────────────
    let flightPanel = '';
    if (flight.status === 'docked') {
      const secs = (ms: number) => `${Math.max(0, Math.round(ms / 1000))}s`;
      const options = (routeNext && !routeNextListed
        ? `
        <option value="${ROUTE_NEXT}"${pickerDestId === ROUTE_NEXT ? ' selected' : ''}>
          ${esc(routeNext.name)} — next stop on the route
        </option>`
        : '') + choices.map((d) => {
        const h = planHop(location.id, d.id, now);
        const label = h
          ? `${h.fuelCost} fuel · ${secs(h.arriveAt - h.departAt)} flight`
          : 'no transfer from here';
        // ⛏️ "The Silent Ring (MINE ONE)".
        const there = outpostsAt(d.id);
        return `
        <option value="${esc(d.id)}"${d.id === pickerDestId ? ' selected' : ''}>
          ${esc(there.length > 0 ? `${d.name} (${inShort(there)})` : d.name)} — ${d.id === routeNextId ? 'next stop on the route' : label}
        </option>`;
      }).join('');
      // A tug towing a station holds on: it is the station's engine.
      const towingNow = isTowing(currentRoomId(), now);
      // 🚏 On a route: its DEPART for the next stop, or DEPART off the route.
      const onRoute = routeFlight !== null && savedRoute !== null;
      const routePlan = onRoute && routePick ? routeDepartState(routeFlight!, now) : null;
      const windowNote = !onRoute && hop && refusal.ok
        ? `<div style="font-size:10px; color:rgba(212,168,75,0.7); margin-top:6px; line-height:1.4;">${
            hop.departAt - now > 1000
              ? `Next launch window in ${secs(hop.departAt - now)} — DEPART casts off now and burns at the window.`
              : siteNote(pickerDest?.id) || 'Launch window open now.'
          }${hop.windowEveryMs ? ` Windows every ${secs(hop.windowEveryMs)}.` : ''}</div>`
        : '';
      // Refusal copy — the button is the caller's ANSWER, so name the reason.
      const chainedCopy = (n: number) =>
        `Chained to ${n} permanent connector${n === 1 ? '' : 's'} — take the gangway down first (chained modules cannot fly).`;
      const refuseCopy = refusal.ok ? '' : (() => {
        switch (refusal.reason) {
          case 'no-owner': return 'Only the module\'s COMMANDER may depart.';
          case 'not-flight-capable': {
            // Fitted, yet a station's own room (stationDirectory.groundedBy):
            // name what holds it, not systems it already has.
            const why = isShipReady() ? groundedBy() : null;
            if (why === 'bolted') return chainedCopy(chained.length);
            if (why !== null) {
              return `This is ${stationRoomCopy}`;
            }
            return 'NOT SPACEWORTHY — mount at least one FUEL TANK, MAIN ENGINE, and HELM CONSOLE.';
          }
          case 'not-docked': return 'Ship is not at rest — cannot depart from mid-flight.';
          case 'chained-berth': return chainedCopy(refusal.chainedDoors.length);
          // 🛢️ (readFuelOffRoute: REFUEL can do nothing about that before.)
          case 'insufficient-fuel': return refusal.have < fuel
            ? `Insufficient fuel — this hop needs ${refusal.needed}, and off its route the ship has ${refusal.have}: somebody who had not heard of the route filled a gas can. STOP the route (ROUTE, below), then fill up the tanks.`
            : `Insufficient fuel — this hop needs ${refusal.needed}, tanks hold ${refusal.have}. ${fuelAdvice(refusal.needed, refusal.needed > capacity ? 'Fit more FUEL TANKs.' : 'REFUEL first.', now)}`;
          case 'already-here': return 'The ship is already here.';
          case 'other-planet': return 'That station orbits another planet — out of range.';
          case 'no-transfer': return stationInTransit(listStationRecordsNow().find((st) => st.id === location.id) ?? {}, now)
            ? 'This station is between planets — no ship can leave it until it arrives.'
            : 'No transfer orbit from here to there (the two stations share an orbit).';
          case 'unlisted-location':
            return 'This station is not on your station list, so no hop from it can be planned. Dock at a listed station, or wait for this one\'s record to arrive.';
          case 'route-running':
            return 'The ferry route is starting: its timetable has no checkpoint to run from yet. STOP the route (ROUTE, below) to fly by hand.';
          case 'unknown-destination': return choices.length === 0
            ? 'No other station orbits this planet yet.'
            : 'Unknown destination.';
        }
      })();
      // 🚏 The route DEPART's own checks (a person flies the leg; §2b).
      const routeBlock = !routePlan ? ''
        : !commander ? 'Only whoever may fly this ship (its owner or a shareholder) can DEPART on its route.'
          : !isShipReady() ? 'NOT SPACEWORTHY — mount at least one FUEL TANK, MAIN ENGINE, and HELM CONSOLE.'
            : chained.length > 0 ? 'Chained to a permanent connector — take the gangway down first (chained modules cannot fly).'
              : '';
      // 🚚 Another helm casting this ship off holds DEPART until it ends
      // (this one's own cast-off is castingOffHere).
      const castingHere = castingOffHere();
      const heldElsewhere = !castingHere && readCastOffHold(now) !== null;
      let btnEnabled: boolean;
      let btnLabel: string;
      let btnTone = '#00E676';
      let planNote = '';
      if (routePlan) {
        btnEnabled = routePlan.kind === 'open' && !routeBlock && !towingNow && !castingHere && !heldElsewhere;
        const nextName = esc((routeNext?.name ?? 'the next stop').toUpperCase());
        switch (routePlan.kind) {
          case 'open': btnLabel = `DEPART FOR ${nextName}`; break;
          case 'boarding': btnLabel = `BOARDING · DEPART OPENS ${formatClock(routePlan.opensAt)}`; break;
          case 'robot': btnLabel = `ROBOT CAPTAIN DEPARTS ${formatClock(routePlan.departsAt)}`; break;
          case 'holding': btnLabel = 'HOLDING FOR BERTH'; break;
          case 'ended': btnLabel = 'THE ROUTE ENDS HERE'; break;
          default: btnLabel = 'DEPART';
        }
        planNote = routePlan.kind === 'robot'
          ? 'The robot captain flies this leg: TAKE THE HELM (ROUTE, below) to fly it yourself.'
          : routePlan.kind === 'boarding'
            ? 'Boarding: DEPART opens 30 s before the launch window.'
            : routePlan.kind === 'open' && !routeNextListed
              ? 'Your station list no longer shows this stop: the route flies there from its own copy.'
              : '';
      } else if (onRoute) {
        btnEnabled = refusal.ok && pickerDest !== null && !towingNow && !castingHere && !heldElsewhere;
        btnLabel = refusal.ok && pickerDest ? `DEPART OFF ROUTE FOR ${esc(pickerDest.name.toUpperCase())}` : 'DEPART';
        btnTone = '#FFB74D';
        planNote = 'Leaves the route: it PAUSES until the ship docks at a route stop and you RESUME.';
      } else {
        btnEnabled = refusal.ok && pickerDest !== null && !towingNow && !castingHere && !heldElsewhere;
        btnLabel = refusal.ok && pickerDest ? `DEPART FOR ${esc(pickerDest.name.toUpperCase())}` : 'DEPART';
      }
      // 🕹️ UNDOCK & FLY (issue 203): cast off and take the stick.
      const freeBlock = !commander ? 'Only the module\'s COMMANDER may fly it.'
        : !isShipReady() ? 'NOT SPACEWORTHY — mount at least one FUEL TANK, MAIN ENGINE, and HELM CONSOLE.'
          : chained.length > 0 ? 'Chained to a permanent connector — take the gangway down first (chained modules cannot fly).'
            : towingNow ? 'Towing a station — the tug stays docked until it arrives.'
              : castingHere || heldElsewhere ? 'Casting off — waiting for every dock to let go.'
              : isRouteRunning(savedRoute) ? 'A ferry route is set to run: STOP it (ROUTE, below) to fly by hand.'
                : fuel <= 0 ? 'No fuel to fly on.'
                  // The checks above hold for a station flying by itself
                  // too (undockAndFly makes them first); then its own.
                  : isStationOwnRoom() ? stationFlyBlock(now)
                  : stationInTransit(listStationRecordsNow().find((st) => st.id === location.id) ?? {}, now) ? 'The station is between planets: fly by hand once it arrives.'
                  : digSite(location.id) ? `${digSite(location.id) === 'moon' ? 'The ship has landed here, and does not take off' : 'The rocks drift too close here to fly'} by hand: DEPART for a station first.`
                  : undockPoseFrom(location.id, now) === null ? 'This station is not on your station list, so there is nowhere to fly from.'
                    : '';
      const freeNoteNow = freeNote && now < freeNote.until ? freeNote.text : '';
      const freeLaunch = `
          <button id="helm-free-btn"${freeBlock ? ' disabled' : ''} style="width:100%; margin-top:10px; padding:8px; border-radius:6px; border:1px solid ${freeBlock ? 'rgba(212,168,75,0.25)' : '#81D4FA'}; background:${freeBlock ? 'rgba(80,80,80,0.15)' : 'rgba(129,212,250,0.14)'}; color:${freeBlock ? 'rgba(212,168,75,0.4)' : '#81D4FA'}; font-family:inherit; font-weight:800; cursor:${freeBlock ? 'not-allowed' : 'pointer'}; text-transform:uppercase;">${isStationOwnRoom() ? '🕹️ FLY THE STATION BY HAND' : '🕹️ UNDOCK &amp; FLY BY HAND'}</button>
          <div${freeNoteNow ? ' data-helm-note' : freeBlock ? ' data-helm-why="free"' : ''} style="font-size:10px; color:${freeBlock || freeNoteNow ? '#FFB74D' : 'rgba(212,168,75,0.7)'}; margin-top:6px; line-height:1.4;">${esc(freeNoteNow || freeBlock || (isStationOwnRoom()
            ? 'The station flies by itself with the keyboard or a joystick, its docks closed, until you PARK it in a new orbit.'
            : 'Cast off and fly with the keyboard or a joystick; AUTO-DOCK when you are close to a station.'))}</div>`;
      const warnCopy = towingNow
        ? 'Towing a station — the tug stays docked until it arrives.'
        : heldElsewhere ? 'Another helm is casting this ship off — DEPART waits until it is done.'
          : routePlan ? routeBlock : refuseCopy;
      const castOff = docked.length + enumerateTransientBerths().filter((id) => !docked.some((p) => p.doorId === id)).length;
      const castOffNote = castOff > 0
        ? `<div style="font-size:9px; color:rgba(212,168,75,0.55); margin-top:6px;">⏏ ${castOff} dock${castOff === 1 ? '' : 's'} will be released at depart — the ship remembers this berth</div>`
        : '';
      const arrivalNote = lastArrivalNote && routeNoteStands(lastArrivalNote.tie, savedRoute, routeFlight)
        ? `<div data-helm-note style="font-size:10px; color:${lastArrivalNote.tone === 'ok' ? '#00E676' : '#FFB74D'}; margin-bottom:8px; line-height:1.4;">${esc(lastArrivalNote.text)}</div>`
        : '';
      const routeLine = onRoute
        ? `<div style="font-size:10px; color:#FFB74D; margin-bottom:6px; line-height:1.4;">🚏 ${esc(routeDepartLine(savedRoute!, routeFlight!, now))}</div>`
        : '';
      // 🧭 Flight plans on the phone (made on a computer desk's MAPS): one
      // loaded puts the picker on its destination; DEPART flies it at the
      // next launch window, priced again now.
      const phonePlans = listPlans();
      if (loadedPlan && pickerDestId !== loadedPlan.destId) {
        loadedPlan = null;
        tellLoaded();
      }
      const planFlashNow = planFlash && now < planFlash.until ? planFlash : null;
      if ((!loadedPlan && !planFlashNow) || !phonePlans.some((p) => p.id === planPickId)) planPickId = '';
      const planPicker = phonePlans.length > 0
        ? `<select id="helm-plan-picker" aria-label="Load a flight plan from your phone" style="width:100%; margin-top:6px; background:rgba(4,8,22,0.9); color:#d4a84b; border:1px dashed rgba(212,168,75,0.35); padding:6px; font-family:inherit; font-size:11px; border-radius:6px;">
            <option value=""${planPickId ? '' : ' selected'}>🧭 LOAD A FLIGHT PLAN FROM YOUR PHONE…</option>
            ${phonePlans.map((p) => `<option value="${esc(p.id)}"${p.id === planPickId ? ' selected' : ''}>${esc(planTitle(p))} · ${p.mode === 'hop' ? 'HOP' : 'STATION MOVE'} · ${p.fuel} FUEL</option>`).join('')}
          </select>`
        : '';
      const planLine = loadedPlan
        ? `<div style="font-size:10px; color:#00E676; margin-top:6px; line-height:1.4;">🧭 PLAN ${esc(planTitle(loadedPlan.plan))}: ${loadedPlan.plan.fuel} fuel when it was made${hop ? `, ${hop.fuelCost} now` : ''}.</div>`
        : planFlashNow
          ? `<div style="font-size:10px; color:${planFlashNow.tone === 'ok' ? '#00E676' : '#FFB74D'}; margin-top:6px; line-height:1.4;">${esc(planFlashNow.text)}</div>`
          : '';
      flightPanel = `
        <div style="margin-top:12px; padding:10px 12px; border:1px solid rgba(212,168,75,0.18); border-radius:8px;">
          <div style="font-size:11px; letter-spacing:0.5px; color:rgba(212,168,75,0.8); margin-bottom:6px;">FLIGHT PLAN</div>
          ${arrivalNote}
          ${routeLine}
          ${choices.length > 0 || (routeNext && !routeNextListed) ? `<select id="helm-dest-picker" style="width:100%; background:rgba(4,8,22,0.9); color:#d4a84b; border:1px solid rgba(212,168,75,0.25); padding:6px; font-family:inherit; font-size:11px; border-radius:6px;">
            ${options}
          </select>` : ''}
          ${planPicker}
          ${planLine}
          <button id="helm-depart-btn"${btnEnabled ? '' : ' disabled'} style="width:100%; margin-top:8px; padding:8px; border-radius:6px; border:1px solid ${btnEnabled ? btnTone : 'rgba(212,168,75,0.25)'}; background:${btnEnabled ? (btnTone === '#00E676' ? 'rgba(0,230,118,0.18)' : 'rgba(255,183,77,0.16)') : 'rgba(80,80,80,0.15)'}; color:${btnEnabled ? btnTone : 'rgba(212,168,75,0.4)'}; font-family:inherit; font-weight:800; cursor:${btnEnabled ? 'pointer' : 'not-allowed'}; text-transform:uppercase;">${btnLabel}</button>
          ${windowNote}
          ${planNote ? `<div style="font-size:10px; color:rgba(212,168,75,0.7); margin-top:6px; line-height:1.4;">${esc(planNote)}</div>` : ''}
          ${warnCopy ? `<div data-helm-why="depart" style="font-size:10px; color:#FFB74D; margin-top:6px; line-height:1.4;">${esc(warnCopy)}</div>` : ''}
          ${castOffNote}
          ${freeLaunch}
        </div>`;
    } else if (flight.status === 'undocking') {
      // Reserved slow-path beat — no writer produces it in SH3, but a stale
      // record can leave us here after a client reload.
      flightPanel = `
        <div style="margin-top:12px; padding:10px 12px; border:1px solid rgba(255,235,59,0.25); border-radius:8px; background:rgba(255,235,59,0.05);">
          <div style="font-size:11px; color:#FFEB3B; letter-spacing:0.5px;">🚀 UNDOCKING …</div>
          <div style="font-size:10px; color:rgba(212,168,75,0.7); margin-top:6px;">Cast-off in progress. The next transaction advances to in-flight.</div>
        </div>`;
    } else if (flight.status === 'in-flight') {
      // 🚏 The figures the tick rewrites in place (data-helm-live): see
      // helmFlightFigures.
      const { phase, wait, remaining, pct: pctFmt } = helmFlightFigures(flight, now);
      const destName = esc((destination?.name ?? 'UNKNOWN').toUpperCase());
      if (phase === 'hold') {
        flightPanel = `
          <div style="margin-top:12px; padding:10px 12px; border:1px solid rgba(255,235,59,0.3); border-radius:8px; background:rgba(255,235,59,0.05);">
            <div style="font-size:11px; color:#FFEB3B; letter-spacing:0.5px;">⏳ HOLDING FOR LAUNCH WINDOW → ${destName}</div>
            <div style="font-size:10px; color:rgba(212,168,75,0.75); margin-top:6px;">Transfer burn in <span data-helm-live="wait">${wait}</span>s · arrival ETA <span data-helm-live="eta">${remaining}</span>s</div>
          </div>`;
      } else if (phase === 'arrived') {
        flightPanel = `
          <div style="margin-top:12px; padding:10px 12px; border:1px solid #00E676; border-radius:8px; background:rgba(0,230,118,0.10);">
            <div style="font-size:11px; color:#00E676; letter-spacing:0.5px;">✅ ARRIVED AT ${destName}</div>
            <div style="font-size:10px; color:rgba(212,168,75,0.75); margin-top:6px;">${digSite(flight.destinationId) ? 'Easing in among the rocks.' : 'Docking at the berth follows on the commander\'s next tick.'}</div>
          </div>`;
      } else {
        flightPanel = `
          <div style="margin-top:12px; padding:10px 12px; border:1px solid rgba(129,199,132,0.35); border-radius:8px; background:rgba(0,230,118,0.06);">
            <div style="font-size:11px; color:#00E676; letter-spacing:0.5px;">🚀 IN FLIGHT → ${destName}</div>
            <div style="margin-top:8px; height:6px; background:rgba(0,0,0,0.5); border-radius:3px; overflow:hidden;">
              <div data-helm-live="bar" style="width:${pctFmt}%; height:100%; background:#00E676; transition:width 0.25s linear;"></div>
            </div>
            <div style="font-size:10px; color:rgba(212,168,75,0.75); margin-top:6px; display:flex; justify-content:space-between;">
              <span>ETA <span data-helm-live="eta">${remaining}</span>s</span><span><span data-helm-live="pct">${pctFmt}</span>%</span>
            </div>
          </div>`;
      }
    } else if (flight.status === 'redocking') {
      flightPanel = `
        <div style="margin-top:12px; padding:10px 12px; border:1px solid #64B5F6; border-radius:8px; background:rgba(100,181,246,0.08);">
          <div style="font-size:11px; color:#64B5F6; letter-spacing:0.5px;">🛬 DOCKING AT ${esc(location.name.toUpperCase())}</div>
          <div style="font-size:10px; color:rgba(212,168,75,0.75); margin-top:6px;">The commander's helm docks at the station's berth. If no commander is aboard, one can finish it here.</div>
          <button id="helm-redock-btn"${commander ? '' : ' disabled'} style="width:100%; margin-top:8px; padding:8px; border-radius:6px; border:1px solid ${commander ? '#64B5F6' : 'rgba(212,168,75,0.25)'}; background:${commander ? 'rgba(100,181,246,0.18)' : 'rgba(80,80,80,0.15)'}; color:${commander ? '#64B5F6' : 'rgba(212,168,75,0.4)'}; font-family:inherit; font-weight:800; cursor:${commander ? 'pointer' : 'not-allowed'}; text-transform:uppercase;">${commander ? 'DOCK NOW' : 'COMMANDER ONLY'}</button>
        </div>`;
    } else if (flight.status === 'free-flight') {
      // 🕹️ Flown by hand: the radar, the stick and AUTO-DOCK.
      const pose = resolvedFreePose(now);
      const r = pose ? freeReadout(pose, freeStationsAround(pose.planetId, now)) : null;
      freeKey = freePanelKey(r, fuel);
      flightPanel = renderFreeFlightPanel({
        readout: r,
        commander,
        stickTaken: stickKeysTaken(),
        padName: stickPadName(),
        note: freeNote && now < freeNote.until ? freeNote.text : null,
        fuel,
        esc,
        station: ownStationOf()?.name ?? null,
      });
    }

    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
        <span style="font-size:12px; font-weight:800; color:#F0C060; letter-spacing:1px;">🚀 HELM — ${flight.status === 'docked' ? 'SHIP STATUS' : flight.status.toUpperCase()}</span>
        <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
      </div>
      ${row('LOCATION', esc(flight.status === 'in-flight' ? `leaving ${location.name}`
        : flight.status === 'free-flight' ? `flying free, undocked from ${location.name}` : location.name))}
      ${row('ENGINES', `${check(engines >= 1)} ${engines} mounted${engines < 1 && countFunction('thruster') > 0 ? ' · a thruster is too small to fly it' : ''}`)}
      ${row('FUEL TANKS', `${check(capacity > 0)} ${tanks.length > 0 ? tanksBySize(tanks) : 'none — install a fuel tank'}`)}
      ${row('HELM', `${check(helms >= 1)} ${helms} online`)}
      ${row('DOCKING', dockingRow)}
      ${row('CHAINED', chained.length === 0
        ? `${check(true)} <span style="color:#00E676;">clear</span>`
        : `${check(false)} ${chained.length} permanent link${chained.length === 1 ? '' : 's'} — cannot fly`)}
      ${cargo ? row('CARGO', `<span data-helm-cargo>${cargo}</span>`) : ''}
      ${row('ROUTE', routeRow)}
      ${row('PROVISIONS', '— <span style="color:rgba(212,168,75,0.45);">galley update coming</span>')}
      <div style="margin-top:10px;">
        ${fuelGaugesHtml(fuel, capacity, propellantGauges(tanks))}
        <button id="helm-refuel-btn"${refuelDisabled ? ' disabled' : ''} style="width:100%; margin-top:8px; padding:6px; border-radius:6px; border:1px solid ${refuelDisabled ? 'rgba(212,168,75,0.2)' : (refuelArmed ? '#FF8A80' : '#F0C060')}; background:${refuelDisabled ? 'rgba(80,80,80,0.12)' : (refuelArmed ? 'rgba(255,138,128,0.18)' : 'rgba(240,192,96,0.12)')}; color:${refuelDisabled ? 'rgba(212,168,75,0.4)' : (refuelArmed ? '#FF8A80' : '#F0C060')}; font-family:inherit; font-weight:700; cursor:${refuelDisabled ? 'not-allowed' : 'pointer'}; text-transform:uppercase; font-size:11px;">${refuelLabel}</button>
        ${refuelNote}
      </div>
      ${flight.status === 'docked' ? `<div style="margin-top:10px; padding:10px 12px; border:1px solid rgba(212,168,75,0.2); border-radius:8px; font-size:10px; line-height:1.6; color:${ready ? '#00E676' : 'rgba(212,168,75,0.7)'};">
        ${message}
      </div>` : ''}
      ${flightPanel}
      ${renderRoutePanel({ now, commander, flight, location: location.id, savedRoute, routeRun, ports, capacity })}
      ${flight.status === 'docked' ? renderTowPanel(engines, fuel, commander, now) : ''}
      ${docking && flight.status === 'docked' ? renderDockingComputer(ports) : ''}
      <div style="font-size:9px; color:#33404E; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px; margin-top:10px;">
        SSF FLIGHT SYSTEMS v1 · docking + station-to-station flight
      </div>
    `;
    const canvas = panel.querySelector<HTMLCanvasElement>('#helm-ship-atlas');
    if (canvas && docking) drawShipAtlas(canvas, ports, docking.connected());
    drawFreePanel(now);

    // ── Wire the freshly-rendered flight controls ───────────────────────────
    const picker = panel.querySelector<HTMLSelectElement>('#helm-dest-picker');
    picker?.addEventListener('change', () => {
      pickerDestId = picker.value;
      render();
    });
    // 🧭 A flight plan from the phone: on to its destination, or why not.
    const planPick = panel.querySelector<HTMLSelectElement>('#helm-plan-picker');
    planPick?.addEventListener('change', () => {
      planPickId = planPick.value;
      const plan = listPlans().find((p) => p.id === planPick.value);
      if (!plan) return;
      loadPlan(plan);
    });
    // 🚏 The route editor's pickers (its buttons go through onClick).
    panel.querySelectorAll<HTMLSelectElement>('select[data-helm-route-select]').forEach((el) => {
      el.addEventListener('change', () => {
        routeSelect(el.dataset.helmRouteSelect ?? '', Number(el.dataset.i ?? -1), el.value);
      });
    });
    panel.querySelector<HTMLButtonElement>('#helm-refuel-btn')?.addEventListener('click', () => {
      if (!helmIsCommander()) return;              // dev-phase owner gate
      if (capacity === 0) return;
      if (!refuelArmed) { refuelArmed = true; render(); return; }
      // As far as it is free (🧊⛽ iceFuel.ts), and never down to there.
      // writeFuelLevel clamps to CURRENT capacity, so removing a tank between
      // arm + confirm cannot over-fill.
      const to = Math.max(readFuelLevel(capacity), refuelsTo(capacity));
      // 🚏 While a route rules the flight its checkpoint goes first, then the
      // level, in one transaction (refuelShipRoute); in flight it waits.
      if (routeRulesFlightNow()) {
        refuelShipRoute(capacity, undefined, to);
      } else {
        writeFuelLevel(to, capacity);
      }
      refuelArmed = false;
    });
    panel.querySelector<HTMLButtonElement>('#helm-depart-btn')?.addEventListener('click', () => {
      if (castingOffHere()) return;
      // 🚚 Nor while another helm casts this ship off (in another tab, or
      // another install aboard): a dock it let go of may yet be put back.
      if (readCastOffHold()) { render(); return; }
      const nowMs = Date.now();
      const nowResolved = resolveShipFlight(nowMs);
      const nowRoute = readShipRoute();
      // 🚏 The picker on the route's next stop: the route's own DEPART (§2b).
      if (nowResolved.route && nowRoute) {
        const next = nowRoute.stops[nowResolved.route.nextStopIndex];
        if (next && (pickerDestId === ROUTE_NEXT || pickerDestId === localStationId(next.stationId))) {
          routeDepart();
          return;
        }
      }
      const fromId = shipPlaceOf(nowResolved);
      const destId = pickerDestId && pickerDestId !== ROUTE_NEXT ? pickerDestId : '';
      const first = departureNow(fromId, destId);
      if (!first) {
        if (destId && stationFliesFree(destId, nowMs)) {
          setArrivalNote({ tone: 'warn', text: `Cannot depart: ${findDestination(destId).name} is flying by hand and takes no ships until it parks.` });
        } else if (destId && stationsAway(nowMs).has(destId)) {
          setArrivalNote({ tone: 'warn', text: `Cannot depart: ${findDestination(destId).name} has left that orbit, and is parked among the rocks. Pick that place instead.` });
        }
        render();
        return;
      }
      const dest = findDestination(destId);
      // 0) Every dock must be releasable, or the flight would leave one live.
      const castOffBlock = shipDocking ? castOffRefusal(shipDocking.ports()) : null;
      if (castOffBlock) {
        setArrivalNote({
          tone: 'warn',
          text: castOffBlock === 'dock-busy'
            ? 'Cannot depart yet: a dock port is still busy. Try again in a moment.'
            : 'Cannot depart: a dock port here is one you may not undock.',
        });
        render();
        return;
      }
      //    Nor one a station move holds, legacy berths included: they are no
      //    dock port, so no UNDOCK would answer for them.
      const berthsNow = berthsToCastOff(currentRoomId());
      if (!berthsNow.ok) {
        setArrivalNote({ tone: 'warn', text: berthHoldText(berthsNow.why, 'Cannot depart') });
        render();
        return;
      }
      //    Keep the berth here first: a ship that cannot remember where it
      //    docked must not leave (the return trip would have nowhere to go).
      if (shipDocking && !rememberBerthHere(fromId, shipDocking.ports())) {
        setArrivalNote({
          tone: 'warn',
          text: `Cannot depart: the ship could not remember its berth at ${findDestination(fromId).name}.`,
        });
        render();
        return;
      }
      //    A flight record the writer would refuse (shape) must not cast the
      //    ship off at all.
      if (!isFlightRecord(departureFlight(fromId, dest.id, first.hop))) { render(); return; }
      // 1) Cast off FIRST, and wait for every dock to let go (shipped UNDOCK
      //    — tombstone + far-room write). 🚚 A station between planets keeps
      //    the ships docked to it, and the far room may know of a move this
      //    client has not heard of: its dock then holds (docking.ts
      //    undockPort puts this side back), so the flight and its fuel are
      //    committed only once the ship is free. Under a hold every helm
      //    sees (shipDoc.CastOffHold): another tab's DEPART would read a
      //    dock let go of here as released at once.
      const by = castOffToken();
      if (!holdCastOff(by)) { render(); return; }
      // Kept in force until this DEPART ends, however long its docks take
      // to answer (shipDoc.renewCastOff).
      const renewal = setInterval(() => { renewCastOff(by); }, CAST_OFF_RENEW_MS);
      const room = arrivalNoteRoom;
      const releaseAllowed = docking?.releaseAllowed;
      castingOff = { by, room };
      setArrivalNote({ tone: 'ok', text: 'Casting off — waiting for every dock to let go…' });
      void (async () => {
        try {
          // A hold another helm took at the same moment gets time to arrive:
          // the doc keeps one of the two, and only its DEPART goes on.
          await new Promise((r) => setTimeout(r, CAST_OFF_SETTLE_MS));
          if (room !== arrivalNoteRoom) return;
          if (!castOffHeldBy(by)) {
            setArrivalNote({
              tone: 'warn',
              text: 'Did not depart: another helm began casting this ship off at the same moment.',
            });
            return;
          }
          // A legacy berth is no dock (no dock chain, or on a door that is no
          // dock port), so no UNDOCK asks its far room whether a station
          // move holds it: DEPART asks, before anything lets go (docking.ts
          // farReleaseAllowed). Best effort, as an UNDOCK's far write: one
          // that cannot ask does not hold it. One moment for every such
          // release: the far rooms judge it at the stamp each then takes,
          // the last check below judges it again here, and the tombstones
          // take those stamps (shipArrival detachBerth), so a move booked
          // there after the answers leaves after the releases, however long
          // the docks take to let go.
          const releaseAt = Date.now();
          const docks = new Set(shipDocking?.ports().filter((p) => p.state.kind === 'docked').map((p) => p.doorId) ?? []);
          const berthsThen = berthsToCastOff(currentRoomId(), releaseAt);
          if (!berthsThen.ok) {
            setArrivalNote({ tone: 'warn', text: berthHoldText(berthsThen.why, 'Cannot depart') });
            return;
          }
          const legacy = berthsThen.berths.filter((id) => !docks.has(id));
          const asked = berthPairings(legacy);
          const allowed = releaseAllowed
            ? await Promise.all(legacy.map(async (id) => {
              try {
                return await releaseAllowed(id, releaseAt);
              } catch {
                return true;
              }
            }))
            : [];
          if (room !== arrivalNoteRoom) return;
          if (!allowed.every(Boolean)) {
            setArrivalNote({
              tone: 'warn',
              text: 'Cannot depart: a station moving between planets holds this ship until it arrives.',
            });
            return;
          }
          const free = !shipDocking || (await releaseEveryDock(shipDocking));
          // This ship's records are written only from its own room, and the
          // player may have walked on meanwhile.
          if (room !== arrivalNoteRoom) return;
          if (!free) {
            setArrivalNote({
              tone: 'warn',
              text: 'Cannot depart: a dock did not let go (a station moving between planets keeps its ships; the dock port\'s panel says why). The ship stays docked.',
            });
            return;
          }
          // A move heard of meanwhile holds whatever it holds, judged at the
          // releases' moment; and only the berths the far rooms were asked
          // about go, each still the pairing it was.
          const berths = berthsToCastOff(currentRoomId(), releaseAt, asked);
          if (!berths.ok) {
            setArrivalNote({ tone: 'warn', text: berthHoldText(berths.why, 'Did not depart') });
            return;
          }
          // 2) Every check again, as things are once the docks have let go
          //    (the far writes take a while: a launch window can pass, a
          //    peer can draw on the tanks), and still free here — no dock
          //    made again, for a flight never leaves one live behind it —
          //    and still this DEPART's hold (one that ran out may be
          //    another's now).
          const go = shipDocking?.ports().some((p) => p.state.kind === 'docked') || !castOffHeldBy(by)
            ? null
            : departureNow(fromId, destId);
          // 3) Release every other transient guest berth (#67 D2, either-side
          //    legal; a legacy berth is no dock port), then publish the
          //    flight record and debit the fuel cost.
          if (go) {
            for (const doorId of berths.berths) detachBerth(doorId, releaseAt);
            // …and any transient pairing left on a door the room lacks: it
            // holds nothing (a dock on no door leads nowhere), but goes with
            // the rest (doorsDoc.readAllDoorsWithPhysical), as a flood may
            // leave them.
            for (const doorId of enumerateTransientBerths()) detachBerth(doorId, releaseAt);
          }
          let departed = false;
          if (go && resolveShipFlight(Date.now()).route) {
            // 🚏 DEPART off the route PAUSES it (§2b), in the same
            // transaction as this DEPART's own writes: the pause, the route's
            // fuel level and stop copied into the stored records, then the
            // in-flight record and the fuel debit (helmRoute.
            // pauseRouteFromHelm). 🛑 After STOP it finishes the route here
            // instead: nothing could RESUME it.
            const left = pauseRouteFromHelm({
              now: Date.now(),
              capacity: go.capacity,
              apply: (level) => {
                departed = writeFlightRecord(departureFlight(fromId, dest.id, go.hop));
                if (departed) writeFuelLevel(level - go.hop.fuelCost, go.capacity);
              },
            });
            if (left === 'paused') flashRoute('ROUTE PAUSED · off route. Dock at a route stop to RESUME.');
            if (left === 'finished') flashRoute('Route stopped. The helm flies by hand from here.', 'ok');
          } else if (go) {
            departed = writeFlightRecord(departureFlight(fromId, dest.id, go.hop));
            if (departed) writeFuelLevel(go.fuel - go.hop.fuelCost, go.capacity);
          }
          if (!departed) {
            setArrivalNote({
              tone: 'warn',
              text: 'Did not depart: the docks, the tanks or the route changed while the ship cast off. Check the flight plan and try again.',
            });
            return;
          }
          setArrivalNote(null);
        } finally {
          clearInterval(renewal);
          if (castingOff?.by === by) castingOff = null;
          releaseCastOff(by);
          redrawHelms();
        }
      })();
    });
    panel.querySelector<HTMLButtonElement>('#helm-redock-btn')?.addEventListener('click', () => {
      if (!helmIsCommander()) return;
      // DOCK NOW is the commander's call: settle the arrival here and now.
      const note = arrivalNoteHere();
      noteShipArrival(completeArrival(shipDocking, { force: true, onSettled: note, onProgress: note }));
    });
    // 🕹️ Free flight (issue 203).
    panel.querySelector<HTMLButtonElement>('#helm-free-btn')?.addEventListener('click', () => {
      undockAndFly();
      render();
    });
    panel.querySelector<HTMLButtonElement>('#helm-free-stick')?.addEventListener('click', () => {
      if (stickKeysTaken()) letGo();
      else if (helmIsCommander() && !isShipReady()) flashFree('NOT SPACEWORTHY: the stick needs a FUEL TANK, MAIN ENGINE and HELM CONSOLE mounted.');
      else if (helmIsCommander()) takeStickKeys();
      render();
    });
    panel.querySelector<HTMLButtonElement>('#helm-free-park')?.addEventListener('click', () => {
      parkHere();
      render();
    });
    panel.querySelector<HTMLButtonElement>('#helm-free-dock')?.addEventListener('click', () => {
      autoDock();
      render();
    });

    if (refocus) {
      const target = refocus.pick !== undefined
        ? [...panel.querySelectorAll<HTMLElement>('[data-helm-pick]')].find((b) => b.dataset.helmPick === refocus.pick)
        : refocus.dock
          ? panel.querySelector<HTMLElement>('[data-helm-dock]')
          : refocus.id
            ? panel.querySelector<HTMLElement>(`#${refocus.id}`)
            : null;
      target?.focus();
    }
  });

  // ── 🚏 The ROUTE panel (design §2b, §5; helmRoute.ts) ─────────────────────

  /** The stations a stop can be added for, with the berths this ship may
   *  use (helmRoute.routeStopCandidates over this game's station list). */
  const routeCandidatesNow = (): RouteStopCandidate[] => {
    const now = Date.now();
    const resolved = resolveShipFlight(now);
    const { flight } = resolved;
    const locId = shipPlaceOf(resolved);
    const records = listStationRecordsNow();
    const planetId = records.find((st) => st.id === locId)?.planetId ?? findDestination(locId).planetId;
    const shipRoom = currentRoomId();
    const atlas = readStationAtlas();
    // Never the ship's own one-module station, nor one between planets.
    const stations = stationsAroundPlanet(planetId, records).filter((st) => !stationInTransit(st, now) && !stationFlyingFree(st, now)
      && !(st.welcomeRoomId && (st.welcomeRoomId === shipRoom || atlasComponent(atlas, st.welcomeRoomId).has(shipRoom))));
    // 🧭 The dock the draft's route port is in (else any): the editor's
    // default berth at the station the ship is docked at.
    const livePorts = flight.status === 'docked' ? (docking?.ports() ?? []).filter((p) => p.state.kind === 'docked') : [];
    const live = livePorts.find((p) => p.doorId === draft?.shipPort) ?? livePorts[0];
    const liveDock = live && live.state.kind === 'docked'
      ? {
          stationId: locId,
          roomId: live.state.roomId,
          ...(live.state.record.farDoor !== undefined ? { farDoor: live.state.record.farDoor } : {}),
          ...(live.state.record.farWall !== undefined ? { farWall: live.state.record.farWall } : {}),
          ...(live.state.record.farLateral !== undefined ? { farLateral: live.state.record.farLateral } : {}),
        }
      : null;
    return routeStopCandidates({
      stations,
      planetId,
      shipRoomId: shipRoom,
      remembered: (id) => readStationBerth(id),
      liveDock,
      holdsPass: holdsPassFor,
      sites: sitesFrom(planetId),
    });
  };

  /** 🚚 Is a stop's station between planets now (PR 174)? No ship reaches
   *  it, so the route checks refuse it. */
  const stopMovingNow = (now: number) => {
    const records = listStationRecordsNow();
    return (id: string): boolean => {
      const st = records.find((r) => r.id === localStationId(id)) ?? records.find((r) => r.id === id);
      return !!st && (stationInTransit(st, now) || stationFlyingFree(st, now));
    };
  };

  /** Everything START checks, read fresh (the panel's preview and the
   *  button's re-check agree): the draft with its stops copied afresh, the
   *  stop the ship is docked at, and why START is refused (or null). */
  const routeStartContext = (d: RouteDraft, now: number) => {
    const capacity = shipFuelCapacity();
    const fuel = clampFuelToCapacity(readFuelLevel(capacity), capacity);
    const fresh = refreshDraftStops(d, listStationRecordsNow(), localStationId, now);
    const resolved = resolveShipFlight(now);
    const { flight } = resolved;
    const startStop = routeStopIndexAt(fresh.stops, shipPlaceOf(resolved), localStationId);
    const ports = docking?.ports() ?? [];
    let firstLegFuel: number | null = null;
    if (startStop >= 0 && fresh.stops.length >= 2) {
      const next = stopAt({ stops: fresh.stops, shape: fresh.shape, startStop }, 1);
      firstLegFuel = stopPairWindow(fresh.stops, startStop, next)?.fuelCost ?? null;
    }
    const refusal = routeStartRefusal({
      commander: helmIsCommander(),
      running: isRouteRunning(readShipRoute()),
      flightCapable: isShipReady(),
      flightStatus: flight.status,
      startStop,
      check: checkRouteDraft(fresh, { capacity, moving: stopMovingNow(now) }),
      portFitted: !!fresh.shipPort && ports.some((p) => p.doorId === fresh.shipPort),
      robotReady: !fresh.robotDockId || robotCaptainEligible(fresh.robotDockId),
      chainedDoors: enumerateChainedDoors().length,
      towing: isTowing(currentRoomId(), now),
      fuel,
      firstLegFuel,
    });
    return { fresh, startStop, refusal, capacity, fuel, firstLegFuel };
  };

  /** SAVE: the draft, its stops copied afresh (A1: copied on save). */
  const saveRoute = (): void => {
    if (!helmIsCommander() || !draft) return;
    if (isRouteRunning(readShipRoute())) { flashRoute('The route is running: stop it to edit.'); render(); return; }
    const now = Date.now();
    const d = refreshDraftStops(draft, listStationRecordsNow(), localStationId, now);
    const check = checkRouteDraft(d, { capacity: shipFuelCapacity(), moving: stopMovingNow(now) });
    const route = routeFromDraft(d);
    if (!check.ok || !route) {
      flashRoute(check.problems[0] ? describeRouteProblem(check.problems[0], d.stops) : 'The route is not complete yet.');
      render();
      return;
    }
    if (!writeShipRoute(route)) { flashRoute('The route could not be saved.'); render(); return; }
    draft = null;
    draftDirty = false;
    flashRoute('Route saved.', 'ok');
    render();
  };

  /** START (§5): save and start in one transaction, docked at a stop. */
  const startRoute = (): void => {
    if (!helmIsCommander() || !draft) return;
    const now = Date.now();
    const c = routeStartContext(draft, now);
    if (c.refusal) {
      flashRoute(describeRouteStartRefusal(c.refusal, { stops: c.fresh.stops, firstLegFuel: c.firstLegFuel, fuel: c.fuel }));
      render();
      return;
    }
    const route = routeFromDraft(c.fresh);
    const run = route ? startRouteFromHelm({ route, now, startStop: c.startStop, fuel: c.fuel, capacity: c.capacity }) : null;
    if (run === null) {
      flashRoute('START was refused: the route could not be saved as it is.');
      render();
      return;
    }
    draft = null;
    draftDirty = false;
    routeOpen = false;
    setArrivalNote({ text: `Route started at ${c.fresh.stops[c.startStop].name}. Stay aboard until the ferry casts off, unless its gate has AUTO-DOCK FERRIES on.`, tone: 'ok' });
    render();
  };

  /** The route's own DEPART (§2b): a person flies this leg. 🚚 It casts off
   *  as PR 172's DEPART does since PR 174: under the shared cast-off hold
   *  (renewed while the docks answer), every dock lets go first, legacy
   *  berths at one release moment, and the `go` entry and the in-flight
   *  record are written only once the ship is free (a station between
   *  planets keeps the ships docked to it). */
  const routeDepart = (): void => {
    if (!helmIsCommander()) return;
    if (castingOffHere()) return;
    if (readCastOffHold()) { render(); return; }
    const now = Date.now();
    if (isTowing(currentRoomId(), now) || !isShipReady() || enumerateChainedDoors().length > 0) { render(); return; }
    const castOffBlock = shipDocking ? castOffRefusal(shipDocking.ports()) : null;
    if (castOffBlock) {
      setArrivalNote({
        tone: 'warn',
        text: castOffBlock === 'dock-busy'
          ? 'Cannot depart yet: a dock port is still busy. Try again in a moment.'
          : 'Cannot depart: a dock port here is one you may not undock.',
      });
      render();
      return;
    }
    // Nor one a station move holds, legacy berths included (DEPART's check).
    const berthsNow = berthsToCastOff(currentRoomId(), now);
    if (!berthsNow.ok) {
      setArrivalNote({ tone: 'warn', text: berthHoldText(berthsNow.why, 'Cannot depart') });
      render();
      return;
    }
    const route = readShipRoute();
    const f = readRouteFlight(now);
    if (!isRouteRunning(route) || !routeRulesFlight(f) || routeDepartState(f, now).kind !== 'open') { render(); return; }
    const fromId = localStationId(route.stops[f.stopIndex].stationId);
    // The keeper stands aside while the hold stands (routeKeeper), so it
    // docks nothing back while the docks let go.
    const by = castOffToken();
    if (!holdCastOff(by)) { render(); return; }
    const renewal = setInterval(() => { renewCastOff(by); }, CAST_OFF_RENEW_MS);
    const room = arrivalNoteRoom;
    const releaseAllowed = docking?.releaseAllowed;
    castingOff = { by, room };
    setArrivalNote({ tone: 'ok', text: 'Casting off — waiting for every dock to let go…' });
    void (async () => {
      try {
        await new Promise((r) => setTimeout(r, CAST_OFF_SETTLE_MS));
        if (room !== arrivalNoteRoom) return;
        if (!castOffHeldBy(by)) {
          setArrivalNote({
            tone: 'warn',
            text: 'Did not depart: another helm began casting this ship off at the same moment.',
          });
          return;
        }
        // Legacy berths first, as DEPART asks (docking.ts farReleaseAllowed),
        // all at one release moment.
        const releaseAt = Date.now();
        const docks = new Set(shipDocking?.ports().filter((p) => p.state.kind === 'docked').map((p) => p.doorId) ?? []);
        const berthsThen = berthsToCastOff(currentRoomId(), releaseAt);
        if (!berthsThen.ok) {
          setArrivalNote({ tone: 'warn', text: berthHoldText(berthsThen.why, 'Cannot depart') });
          return;
        }
        const legacy = berthsThen.berths.filter((id) => !docks.has(id));
        const asked = berthPairings(legacy);
        const allowed = releaseAllowed
          ? await Promise.all(legacy.map(async (id) => {
            try {
              return await releaseAllowed(id, releaseAt);
            } catch {
              return true;
            }
          }))
          : [];
        if (room !== arrivalNoteRoom) return;
        if (!allowed.every(Boolean)) {
          setArrivalNote({
            tone: 'warn',
            text: 'Cannot depart: a station moving between planets holds this ship until it arrives.',
          });
          return;
        }
        // Remember the berth here, as every cast-off does (the route's stops
        // keep their own copies, so one that cannot be kept only warns).
        if (shipDocking && !rememberBerthHere(fromId, shipDocking.ports())) {
          console.warn(`[ship] could not remember the berth at ${fromId}`);
        }
        const free = !shipDocking || (await releaseEveryDock(shipDocking));
        if (room !== arrivalNoteRoom) return;
        if (!free) {
          setArrivalNote({
            tone: 'warn',
            text: 'Cannot depart: a dock did not let go (a station moving between planets keeps its ships; the dock port\'s panel says why). The ship stays docked.',
          });
          return;
        }
        // A move heard of meanwhile holds whatever it holds, judged at the
        // releases' moment; and only the berths the far rooms were asked
        // about go, each still the pairing it was.
        const berths = berthsToCastOff(currentRoomId(), releaseAt, asked);
        if (!berths.ok) {
          setArrivalNote({ tone: 'warn', text: berthHoldText(berths.why, 'Did not depart') });
          return;
        }
        // Still free here and still this DEPART's hold: every other transient
        // guest berth, then the `go` entry and PR 172's in-flight record in
        // one transaction (helmRoute.departRouteFromHelm, which checks the
        // departure is still open). The fuel is the route's meter's.
        const ok = !shipDocking?.ports().some((p) => p.state.kind === 'docked') && castOffHeldBy(by);
        if (ok) {
          for (const doorId of berths.berths) detachBerth(doorId, releaseAt);
          // …and any transient pairing left on a door the room lacks, as
          // DEPART lets those go.
          for (const doorId of enumerateTransientBerths()) detachBerth(doorId, releaseAt);
        }
        if (!ok || !departRouteFromHelm({ now: Date.now() })) {
          setArrivalNote(null);
          flashRoute('DEPART was refused: the docks or the route\'s departure changed while the ship cast off. Look again.');
          return;
        }
        setArrivalNote(null);
      } finally {
        clearInterval(renewal);
        if (castingOff?.by === by) castingOff = null;
        releaseCastOff(by);
        redrawHelms();
      }
    })();
  };

  /** RESUME (§2b): paused off route, docked at one of its stops. */
  const resumeRoute = (): void => {
    if (!helmIsCommander()) return;
    const now = Date.now();
    const route = readShipRoute();
    const f = isRouteRunning(route) ? readRouteFlight(now) : null;
    if (!route || !f?.paused) return;
    const stored = readFlightRecord();
    const at = stored.status === 'docked' ? shipLocationId(stored, hasLiveDock()) : '';
    const idx = at ? resumeStopIndex(route, f.legSeq + 1, at, localStationId) : -1;
    if (idx < 0) {
      flashRoute('Dock at one of the route\'s stops to RESUME.');
    } else if (resumeRouteFromHelm({ now, capacity: shipFuelCapacity(), stopIndex: idx })) {
      flashRoute(`Route resumed at ${route.stops[idx].name}, with a fresh minimum wait.`, 'ok');
    } else {
      flashRoute('RESUME was refused. Look again.');
    }
    render();
  };

  /** The running route's buttons and the editor's (a delegated click). */
  const routeAction = (action: string, i: number): void => {
    const now = Date.now();
    const d = draft;
    const edit = (next: RouteDraft): void => {
      if (next === d) return;
      draft = next;
      draftDirty = true;
      render();
    };
    switch (action) {
      case 'toggle': routeOpen = !routeOpen; render(); return;
      case 'remove': if (d) edit(removeDraftStop(d, i)); return;
      case 'up': if (d) edit(moveDraftStop(d, i, -1)); return;
      case 'down': if (d) edit(moveDraftStop(d, i, 1)); return;
      case 'pin': if (d?.stops[i]) edit(setDraftAnyGate(d, i, !d.stops[i].berth?.anyGate)); return;
      case 'shape-loop': if (d && d.shape !== 'loop') edit({ ...d, shape: 'loop' }); return;
      case 'shape-back': if (d && d.shape !== 'backAndForth') edit({ ...d, shape: 'backAndForth' }); return;
      case 'revert': draft = null; draftDirty = false; render(); return;
      case 'save': saveRoute(); return;
      case 'start': startRoute(); return;
      case 'resume': resumeRoute(); return;
    }
    // The running route's controls: the helm gate (choice 7).
    if (!helmIsCommander()) return;
    const route = readShipRoute();
    switch (action) {
      case 'stop': {
        const r = stopRouteFromHelm({ now });
        // 'stopping': the panel's own STOP PRESSED line says where it ends.
        if (r !== 'stopping') {
          flashRoute(r === 'finished' ? 'Route stopped. The helm flies by hand from here.' : 'STOP was refused. Look again.', r ? 'ok' : 'warn');
        }
        break;
      }
      case 'take':
      case 'keep': {
        const e = handOverRoute({ now, pilot: 'person' });
        const f = e ? readRouteFlight(now) : null;
        flashRoute(!e
          ? 'The helm could not change hands now. Look again.'
          : action === 'keep'
            ? `The helm stays yours: the robot takes it at ${formatClock(f?.takeoverAt ?? now + 5 * 60_000)} unless you DEPART.`
            : f && e.legSeq > f.legSeq
              ? 'You take the helm from the next stop: DEPART there from the FLIGHT PLAN.'
              : 'You have the helm: DEPART from the FLIGHT PLAN when boarding ends.', e ? 'ok' : 'warn');
        break;
      }
      case 'hand': {
        const e = handOverRoute({ now, pilot: 'robot' });
        const f = e ? readRouteFlight(now) : null;
        flashRoute(!e
          ? 'The helm could not change hands now. Look again.'
          : f && e.legSeq > f.legSeq
            ? 'The robot captain takes the helm from the next stop.'
            : `The robot captain has the helm: it departs at ${formatClock(f?.departsAt)}.`, e ? 'ok' : 'warn');
        break;
      }
      case 'skip': {
        const f = readRouteFlight(now);
        const ok = skipRouteStop({ now });
        const name = f && route ? route.stops[f.stopIndex]?.name : null;
        flashRoute(ok
          ? `Skipping ${name ?? 'this stop'}: the ferry leaves at the next launch window without docking.`
          : 'SKIP STOP was refused (the departure is under way). Look again.', ok ? 'ok' : 'warn');
        break;
      }
      default:
        return;
    }
    render();
  };

  /** The editor's pickers (a change on a select). */
  const routeSelect = (which: string, i: number, value: string): void => {
    const d = draft;
    if (!d) return;
    const edit = (next: RouteDraft): void => {
      if (next === d) return;
      draft = next;
      draftDirty = true;
      render();
    };
    switch (which) {
      case 'add': {
        const cand = routeCandidatesNow().find((c) => c.stationId === value);
        if (cand) edit(addDraftStop(d, cand));
        else render();
        return;
      }
      case 'wait': edit(setDraftWait(d, i, Number(value))); return;
      case 'unload': edit(setDraftOrders(d, i, { unload: value as Unload })); return;
      case 'load': edit(setDraftOrders(d, i, { load: value as Load })); return;
      case 'longest': edit(setDraftOrders(d, i, { longest: Number(value) })); return;
      case 'gate': {
        const s = d.stops[i];
        if (!s) return;
        if (value === 'none') { edit(setDraftBerth(d, i, null)); return; }
        const cand = routeCandidatesNow().find((c) => c.stationId === localStationId(s.stationId) || c.stationId === s.stationId);
        const choice = cand?.choices[Number(value)];
        if (choice) edit(setDraftBerth(d, i, choice));
        return;
      }
      case 'pilot': edit({ ...d, robotDockId: value || null }); return;
      case 'port': edit({ ...d, shipPort: value || null }); return;
    }
  };

  /** 🚏 The ROUTE panel: the running route's controls (every status), or the
   *  editor (docked, not running). */
  const renderRoutePanel = (c: {
    now: number;
    commander: boolean;
    flight: FlightRecord;
    location: string;
    savedRoute: ShipRoute | null;
    routeRun: RouteFlight | null;
    ports: DockPortView[];
    capacity: number;
  }): string => {
    const AMBER = '#FFB74D';
    const box = (inner: string) => `
      <div style="margin-top:12px; padding:10px 12px; border:1px solid rgba(255,183,77,0.28); border-radius:8px; background:rgba(255,183,77,0.03);">${inner}</div>`;
    const btn = (action: string, label: string, o: { enabled?: boolean; tone?: string; i?: number; title?: string; grow?: boolean } = {}): string => {
      const on = o.enabled !== false;
      const tone = o.tone ?? AMBER;
      return `<button type="button" data-helm-route="${action}"${o.i !== undefined ? ` data-i="${o.i}"` : ''}${on ? '' : ' disabled'}${o.title ? ` title="${esc(o.title)}"` : ''} style="${o.grow === false ? '' : 'flex:1; '}padding:6px 8px; border-radius:6px; border:1px solid ${on ? tone : 'rgba(212,168,75,0.2)'}; background:${on ? 'rgba(255,183,77,0.08)' : 'rgba(80,80,80,0.12)'}; color:${on ? tone : 'rgba(212,168,75,0.4)'}; font-family:inherit; font-size:10px; font-weight:800; letter-spacing:0.5px; cursor:${on ? 'pointer' : 'not-allowed'};">${label}</button>`;
    };
    const line = (text: string, color = 'rgba(212,168,75,0.7)'): string =>
      `<div style="font-size:10px; color:${color}; margin-top:6px; line-height:1.45;">${text}</div>`;
    const buttons = (list: string[]): string => list.length
      ? `<div style="display:flex; gap:6px; margin-top:8px;">${list.join('')}</div>`
      : '';
    const title = (text: string, right = ''): string =>
      `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;"><span style="font-size:11px; letter-spacing:0.5px; color:${AMBER};">${text}</span>${right}</div>`;
    const badge = (text: string, color: string): string =>
      `<span style="font-size:9px; font-weight:800; letter-spacing:1px; color:${color}; border:1px solid ${color}; border-radius:4px; padding:1px 5px;">${text}</span>`;
    const flash = routeFlash && c.now < routeFlash.until
      ? line(esc(routeFlash.text), routeFlash.tone === 'ok' ? '#00E676' : AMBER)
      : '';
    const gateNote = c.commander
      ? ''
      : line('Only whoever may fly this ship (its owner or a shareholder) can change or fly its route.', 'rgba(212,168,75,0.5)');
    const route = c.savedRoute;
    const pilotWord = (p: 'robot' | 'person') => (p === 'robot' ? '🤖 the robot captain' : '🧑 a person at the helm');

    // ── A running route: locked, with the helm's controls ──────────────────
    if (route && isRouteRunning(route)) {
      const path = esc(routePathLabel(route.stops, route.shape));
      const f = c.routeRun;
      const stopList = route.stops.map((s, i) => {
        // ▶ the stop it is docked at, → the stop it is flying to.
        const flying = !!f && f.status !== 'docked';
        const here = !!f && !flying && f.stopIndex === i;
        const bound = !!f && flying && f.nextStopIndex === i;
        // ⛔ A stop found gone this run is flagged red: the ferry passes it.
        const gone = !!f && f.goneStops.includes(i);
        return `<div style="font-size:10px; line-height:1.5; color:${gone ? '#FF8A80' : here || bound ? '#F0C060' : 'rgba(212,168,75,0.55)'};">${here ? '▶' : bound ? '→' : '·'} ${i + 1}. ${esc(s.name)} · ${
          !s.berth ? 'no gate' : `${s.berth.gate !== undefined ? `gate ${s.berth.gate}` : 'berth'}${s.berth.anyGate ? '' : ' (pinned)'}`} · wait ${formatWait(s.waitSecs)}${ordersWords(s) && ` · 📦 ${ordersWords(s)}`}${gone ? ' · GONE, passed' : ''}</div>`;
      }).join('');
      const locked = `<div style="margin-top:8px;">${stopList}</div>${line('Stop the route to edit it.', 'rgba(212,168,75,0.45)')}`;
      if (!f || f.paused) {
        // Paused off route (or running with no checkpoint to run from yet).
        const stored = c.flight;
        const idx = f && stored.status === 'docked' && route.stoppedAt === undefined
          ? resumeStopIndex(route, f.legSeq + 1, c.location, localStationId)
          : -1;
        return box(
          title(`🚏 ROUTE · ${path}`, badge(f ? 'PAUSED' : 'STARTING', AMBER))
          + line(f
            ? 'ROUTE PAUSED · off route. Dock at a route stop to RESUME.'
            : 'Starting: waiting for the route\'s start checkpoint to arrive.', AMBER)
          + buttons([
            ...(f ? [btn('resume', idx >= 0 ? `RESUME AT ${esc(route.stops[idx].name.toUpperCase())}` : 'RESUME', { enabled: c.commander && idx >= 0 })] : []),
            btn('stop', 'STOP ROUTE', { enabled: c.commander, tone: '#FF8A80' }),
          ])
          + gateNote + flash + locked,
        );
      }
      const view = routeHelmView(route, f, readHelmCheckpoints(), c.now);
      const st = routeStatusLine(route, f, c.now);
      const docked = f.status === 'docked';
      const pilotLine = docked
        ? `${view.helmStay === f.legSeq ? 'Flies this departure' : 'Flies the next departure'}: ${pilotWord(view.nextPilot)}`
        : `Flying this leg: ${pilotWord(f.pilot)} · next departure: ${pilotWord(view.nextPilot)}`;
      const takeover = docked && f.pilot === 'person' && f.takeoverAt !== null && f.ended === null
        ? line(view.keepUseful
          ? `Robot takes the helm at ${formatClock(f.takeoverAt)} and leaves at the next window.`
          : `If nobody departs, the robot takes the helm at ${formatClock(f.takeoverAt)}.`, AMBER)
        : '';
      const loading = loadingWords(route, f, loadAboard());
      const loadLine = loading ? line(`📦 LOADING${loading.load ? ` ${loading.load.units} OF ${loading.load.limit}` : ''} · ${loading.note}`, '#00E676') : '';
      const helmButtons: string[] = [];
      if (view.take) helmButtons.push(btn('take', 'TAKE THE HELM', { enabled: c.commander }));
      if (view.hand) helmButtons.push(btn('hand', 'HAND TO ROBOT', { enabled: c.commander }));
      if (view.keep) {
        helmButtons.push(btn('keep', 'KEEP THE HELM', {
          enabled: c.commander && view.keepUseful,
          title: view.keepUseful ? 'Restart the robot captain\'s 5 minutes' : 'Once the departure has passed, this restarts the robot captain\'s 5 minutes',
        }));
      }
      const routeButtons: string[] = [];
      if (view.skip) routeButtons.push(btn('skip', 'SKIP STOP', { enabled: c.commander, title: 'Leave this stop at the next launch window, without waiting or docking' }));
      if (view.stop) routeButtons.push(btn('stop', 'STOP ROUTE', { enabled: c.commander, tone: '#FF8A80' }));
      const stopping = route.stoppedAt !== undefined && f.ended === null
        ? line(`STOP pressed: the route ends at ${esc(route.stops[routeEndStopIndex(f)]?.name ?? 'the next stop')}; the helm flies by hand from there.`, AMBER)
        : '';
      const aboard = docked && f.ended === null
        ? line('Stay aboard until it casts off, unless its gate has AUTO-DOCK FERRIES on.', 'rgba(212,168,75,0.5)')
        : '';
      // 🛟 A5 Rights: another dock port or guest berth still paired holds
      // the ferry past its departure until someone with rights releases it.
      const others = c.ports.filter((p) => p.doorId !== route.shipPort && p.state.kind === 'docked').length
        + enumerateTransientBerths().filter((id) => id !== route.shipPort && !c.ports.some((p) => p.doorId === id)).length;
      const heldLine = docked && f.overdue && f.ended === null && others > 0
        ? line(`DELAYED: ${others === 1 ? 'another dock or guest berth holds' : `${others} other docks or guest berths hold`} the ferry here until someone with rights over ${others === 1 ? 'it' : 'them'} releases ${others === 1 ? 'it' : 'them'}.`, AMBER)
        : '';
      return box(
        title(`🚏 ROUTE · ${path}`, badge('RUNNING', '#00E676'))
        + line(esc(st.text), st.tone === 'ok' ? '#00E676' : st.tone === 'warn' ? AMBER : 'rgba(212,168,75,0.55)')
        + loadLine
        + line(esc(pilotLine))
        + (announcer.shown && announcer.shown.run === route.startedAt
          ? line(`📢 ${esc(announcer.shown.text)}`, '#F0C060')
          : '')
        + takeover
        + buttons(helmButtons)
        + buttons(routeButtons)
        + stopping + heldLine + aboard + gateNote + flash + locked,
      );
    }

    // ── Not running: a summary, or the editor (docked) ─────────────────────
    const docked = c.flight.status === 'docked';
    const savedPath = route ? esc(routePathLabel(route.stops, route.shape)) : '';
    // 🏁 The route that just finished: its end line, a while longer.
    const ended = announcer.shown?.key === 'end' ? line(`📢 ${esc(announcer.shown.text)}`, '#F0C060') : '';
    if (!routeOpen || !docked) {
      return box(
        title(`🚏 ROUTE${route ? ` · ${savedPath}` : ''}`, docked ? btn('toggle', route ? 'EDIT ROUTE' : 'SET UP A ROUTE', { grow: false }) : '')
        + ended
        + line(route
          ? 'Saved, not running. Dock at one of its stops and START it from the editor.'
          : 'A ferry route flies this ship around the stations of its planet on a timetable, with a robot captain or a person at the helm.')
        + (docked ? '' : line('Dock to edit the route.', 'rgba(212,168,75,0.5)'))
        + flash,
      );
    }

    // The editor works on the draft; an unedited one follows the saved route.
    const seed = routeSeed(route);
    if (draft === null || (!draftDirty && seed !== draftSeed)) {
      draft = draftFromRoute(route ? routeWithoutRun(route) : null, defaultRoutePort(c.ports));
      draftSeed = seed;
    }
    if (!draft.shipPort && c.ports.length > 0) draft = { ...draft, shipPort: defaultRoutePort(c.ports) };
    const d = draft;
    const cands = routeCandidatesNow();
    const check = checkRouteDraft(d, { capacity: c.capacity, moving: stopMovingNow(Date.now()) });
    const dis = c.commander ? '' : ' disabled';
    const selectStyle = 'background:rgba(4,8,22,0.9); color:#d4a84b; border:1px solid rgba(212,168,75,0.25); padding:4px; font-family:inherit; font-size:10px; border-radius:5px;';
    const select = (id: string, which: string, options: string, i?: number, extra = ''): string =>
      `<select id="${id}" data-helm-route-select="${which}"${i !== undefined ? ` data-i="${i}"` : ''}${dis} style="${selectStyle}${extra}">${options}</select>`;
    const iconBtn = (action: string, glyph: string, i: number, enabled: boolean, label: string): string =>
      `<button type="button" data-helm-route="${action}" data-i="${i}" aria-label="${label}"${enabled && c.commander ? '' : ' disabled'} style="padding:1px 6px; border-radius:4px; border:1px solid rgba(212,168,75,0.3); background:none; color:${enabled && c.commander ? '#F0C060' : 'rgba(212,168,75,0.3)'}; font-family:inherit; font-size:11px; cursor:${enabled && c.commander ? 'pointer' : 'not-allowed'};">${glyph}</button>`;
    const candFor = (stationId: string) =>
      cands.find((x) => x.stationId === localStationId(stationId)) ?? cands.find((x) => x.stationId === stationId);

    const { robots: miners } = shipLoad();
    const stopRows = d.stops.map((s, i) => {
      const cand = candFor(s.stationId);
      const choices = cand?.choices ?? [];
      const ci = choiceIndexFor(choices, s.berth);
      const gateOptions = (s.site ? `<option value="none"${s.berth ? '' : ' selected'}>No gate: it waits among the rocks</option>` : '') + (ci < 0 && s.berth
        ? `<option value="-1" selected>${esc(s.berth.gate !== undefined ? `Gate ${s.berth.gate}` : 'The saved berth')}</option>`
        : '') + choices.map((ch, k) => `<option value="${k}"${k === ci ? ' selected' : ''}>${esc(describeGateChoice(ch))}</option>`).join('');
      const waits = ROUTE_WAIT_CHOICES.includes(s.waitSecs) ? ROUTE_WAIT_CHOICES : [...ROUTE_WAIT_CHOICES, s.waitSecs].sort((a, b) => a - b);
      const waitOptions = waits.map((w) => `<option value="${w}"${w === s.waitSecs ? ' selected' : ''}>wait ${formatWait(w)}</option>`).join('');
      const options = <T extends string | number>(all: readonly T[], on: T, says: (one: T) => string): string =>
        all.map((one) => `<option value="${one}"${one === on ? ' selected' : ''}>${says(one)}</option>`).join('');
      const [off, on, most] = [unloadOf(s), loadOf(s), longestOf(s)];
      const longests = LONGEST_CHOICES.includes(most) ? LONGEST_CHOICES : [...LONGEST_CHOICES, most].sort((a, b) => a - b);
      const order = (name: string, picks: string): string =>
        `<div style="display:flex; gap:6px; align-items:center; margin-top:4px; font-size:10px;"><span style="flex:none; width:62px;">📦 ${name}</span>${picks}</div>`;
      // ⛏️ Among the rocks it can dig; and with no gate there, that is all there is to do.
      const loads = !s.site ? LOADS.filter((one) => one !== 'dig') : s.berth ? LOADS : (['dig', 'waiting'] as const);
      const cargoRow = `
          ${s.berth ? order('UNLOAD', select(`helm-route-unload-${i}`, 'unload', options(UNLOADS, off, (one) => UNLOAD_WORDS[one]), i)) : ''}
          ${order(s.berth ? 'LOAD' : 'STAY', select(`helm-route-load-${i}`, 'load', options(loads, on, (one) => (s.berth || one === 'dig' ? LOAD_WORDS[one] : 'LEAVE ON TIME')), i)
            + (on === 'full' || on === 'dig' ? select(`helm-route-longest-${i}`, 'longest', options(longests, most, (one) => `${longestWords(one)} at most`), i) : ''))}
          ${off === 'here' && on === 'waiting' ? '' : line(s.berth ? `${UNLOAD_HINTS[off]} ${LOAD_HINTS[on]}` : LOAD_HINTS[on])}`;
      const warns: string[] = [];
      if (!cand) warns.push('Not on your station list any more: the route keeps its own copy of it.');
      else if (cand.orbitSlot !== s.orbitSlot || cand.planetId !== s.planetId
        || cand.orbit?.radiusKm !== s.orbit?.radiusKm || cand.orbit?.phase0 !== s.orbit?.phase0) warns.push('Its orbit changed since it was added: SAVE or START copies the new one.');
      if (s.berth && !holdsPassFor(s.berth.roomId)) warns.push('You hold no pass for its berth room: another rider must dock the ferry there.');
      if (on === 'dig' && miners === 0) warns.push('No robot of this ship is set to Mining: it leaves on time.');
      if (ci >= 0 && choices[ci].access === 'pass') warns.push('That gate docks ships by permission: without it (a rider granted at its door, or a clearance for this ship) the ferry uses another gate.');
      const leg = draftLegAfter(d, i);
      const legLine = !leg ? ''
        : leg.window
          ? `→ ${esc(d.stops[leg.to].name)} · ${formatRouteSpan(leg.window.transferMs)} flight · ${s.site || d.stops[leg.to].site ? 'leaves on any whole minute' : `a window every ${formatRouteSpan(leg.window.synodicMs)}`} · ${leg.window.fuelCost} fuel${d.shape === 'backAndForth' ? ' each way' : ''}`
          : `→ ${esc(d.stops[leg.to].name)} · ${leg.problem === 'same-station' ? 'the same station' : leg.problem === 'other-planet' ? 'another planet' : leg.problem === 'two-sites' ? 'only by a station' : 'a shared orbit: no transfer'}`;
      return `
        <div style="padding:6px 0; border-bottom:1px solid rgba(212,168,75,0.10);">
          <div style="display:flex; gap:6px; align-items:center; font-size:11px;">
            <b style="color:#F0C060;">${i + 1}. ${esc(s.name)}</b>
            <span style="margin-left:auto; display:flex; gap:4px;">
              ${iconBtn('up', '↑', i, i > 0, 'Move up')}${iconBtn('down', '↓', i, i < d.stops.length - 1, 'Move down')}${iconBtn('remove', '×', i, true, 'Remove stop')}
            </span>
          </div>
          <div style="display:flex; gap:6px; align-items:center; margin-top:4px; flex-wrap:wrap;">
            ${select(`helm-route-wait-${i}`, 'wait', waitOptions, i)}
            ${select(`helm-route-gate-${i}`, 'gate', gateOptions, i, ' max-width:170px;')}
            ${!s.berth ? '' : btn('pin', s.berth.anyGate ? 'ANY OPEN GATE' : '📌 THIS GATE ONLY', { i, grow: false, enabled: c.commander, title: s.berth.anyGate ? 'Dock at any free gate this ship may use (a gate change is announced); click to pin this gate' : 'Dock only at this gate, waiting while it is taken; click to allow any open gate' })}
          </div>${cargoRow}
          ${warns.map((w) => line(`⚠ ${esc(w)}`, AMBER)).join('')}
          ${legLine ? line(legLine, leg?.window ? 'rgba(212,168,75,0.7)' : '#FF8A80') : ''}
        </div>`;
    }).join('');
    const addOptions = `<option value="">+ ADD A STOP…</option>` + cands.map((x) => x.site
      ? `<option value="${esc(x.stationId)}">⛏️ ${esc(x.name)}${x.choices.length > 0 ? ' · an outpost there' : ''}</option>`
      : x.choices.length > 0
      ? `<option value="${esc(x.stationId)}">${esc(x.name)} · orbit ${x.orbitSlot}</option>`
      : `<option value="${esc(x.stationId)}" disabled>${esc(x.name)} · no berth door known (dock there once by hand)</option>`).join('');
    const addRow = d.stops.length < MAX_ROUTE_STOPS
      ? `<div style="margin-top:8px;">${select('helm-route-add', 'add', addOptions, undefined, ' width:100%;')}</div>`
      : line(`A route has at most ${MAX_ROUTE_STOPS} stops.`, 'rgba(212,168,75,0.5)');
    const shapeRow = buttons([
      btn('shape-back', `${d.shape === 'backAndForth' ? '● ' : ''}⇄ BACK AND FORTH`, { enabled: c.commander, tone: d.shape === 'backAndForth' ? '#00E676' : AMBER }),
      btn('shape-loop', `${d.shape === 'loop' ? '● ' : ''}↻ LOOP`, { enabled: c.commander, tone: d.shape === 'loop' ? '#00E676' : AMBER }),
    ]);
    const robots = robotCaptainOptions();
    const pilotOptions = `<option value=""${d.robotDockId ? '' : ' selected'}>🧑 People only (a person at the helm)</option>`
      + robots.map((r) => `<option value="${esc(r.dockId)}"${r.dockId === d.robotDockId ? ' selected' : ''}${r.eligible || r.dockId === d.robotDockId ? '' : ' disabled'}>${esc(r.label)}${r.eligible ? '' : ' · not on 🚀 Ship pilot'}</option>`).join('')
      + (d.robotDockId && !robots.some((r) => r.dockId === d.robotDockId) ? `<option value="${esc(d.robotDockId)}" selected disabled>🤖 Robot captain (its dock is gone)</option>` : '');
    const pilotHint = robots.some((r) => r.eligible)
      ? ''
      : line('No robot captain aboard yet: have a charging dock build a robot, and pick 🚀 Ship pilot for it at the dock’s console. People fly the route until then.', 'rgba(212,168,75,0.5)');
    const portRow = c.ports.length > 1
      ? `<div style="display:flex; gap:6px; align-items:center; margin-top:8px; font-size:10px;">DOCK PORT ${select('helm-route-port', 'port', c.ports.map((p) => `<option value="${esc(p.doorId)}"${p.doorId === d.shipPort ? ' selected' : ''}>${esc(p.label)}</option>`).join(''), undefined, ' flex:1;')}</div>`
      : c.ports.length === 1 ? line(`Docks with ${esc(c.ports[0].label)} at every stop.`, 'rgba(212,168,75,0.55)') : '';
    const fuelLine = d.homeRefuel && d.stops.length > 0
      ? line(`⛽ Free refill at ${esc(d.stops[homeStopOf(d.stops)].name)} on each arrival${check.cycleFuel !== null ? ` · a round trip burns ${check.cycleFuel} of ${c.capacity}` : ''}.`, 'rgba(212,168,75,0.7)')
      : '';
    const problems = check.problems
      .filter((p) => p.kind !== 'too-few-stops' || d.stops.length > 0)
      .map((p) => line(`✗ ${esc(describeRouteProblem(p, d.stops))}`, '#FF8A80')).join('');
    const changedUnder = draftDirty && seed !== draftSeed
      ? line('The saved route changed since you began editing: SAVE replaces it, REVERT takes it.', AMBER)
      : '';
    const start = routeStartContext(d, c.now);
    const startNote = start.refusal
      ? line(esc(describeRouteStartRefusal(start.refusal, { stops: start.fresh.stops, firstLegFuel: start.firstLegFuel, fuel: readFuelLevel(c.capacity) })), 'rgba(212,168,75,0.55)')
      : line(`START here at ${esc(start.fresh.stops[start.startStop].name)}: stay aboard until the ferry casts off, unless its gate has AUTO-DOCK FERRIES on.`, '#00E676');
    return box(
      title('🚏 ROUTE', btn('toggle', 'CLOSE', { grow: false }))
      + ended
      + (d.stops.length ? stopRows : line('No stops yet. Add the stations the ferry calls at, in order.', 'rgba(212,168,75,0.55)'))
      + addRow
      + shapeRow
      + `<div style="display:flex; gap:6px; align-items:center; margin-top:8px; font-size:10px;">PILOT ${select('helm-route-pilot', 'pilot', pilotOptions, undefined, ' flex:1;')}</div>`
      + pilotHint + portRow + fuelLine
      + (d.stops.length ? line('📦 UNLOAD and LOAD are for the loader robots at a stop: a robot set to 📦 Loader and a cargo rack in the gate’s module, AUTO-DOCK FERRIES on at the gate, and a cargo rack aboard. With none there, the ferry only carries what people bring.', 'rgba(212,168,75,0.5)') : '')
      + problems + changedUnder
      + buttons([
        btn('save', 'SAVE ROUTE', { enabled: c.commander && check.ok && draftDirty }),
        btn('revert', 'REVERT', { enabled: draftDirty }),
        btn('start', 'START ROUTE', { enabled: start.refusal === null, tone: '#00E676' }),
      ])
      + startNote + gateNote + flash,
    );
  };

  /** ⚓ The DOCKING COMPUTER screen: a plain button for one port, the ship
   *  atlas + a port list for several. */
  const renderDockingComputer = (ports: DockPortView[]): string => {
    const screen = (inner: string) => `
      <div style="margin-top:10px; border:1px solid #1E88A8; border-radius:8px; background:#06121C; padding:10px 12px; color:#80D8FF; font-size:10px; line-height:1.5; box-shadow: inset 0 0 18px rgba(0,229,255,0.08);">
        <div style="font-size:10px; font-weight:800; letter-spacing:1px; color:#00E5FF; margin-bottom:6px;">⚓ DOCKING COMPUTER${ports.length > 1 ? ' · SHIP ATLAS' : ''}</div>
        ${inner}
      </div>`;
    if (ports.length === 0) {
      return screen(`NO DOCK PORT on this module. Fit one at any door — door panel › CONNECTION ASSEMBLY › <b>+DOCK</b>. A dock has two halves: one on your door, one on the berth's.`);
    }
    const sel = ports.find((p) => p.doorId === selected) ?? ports[0];
    const action = (p: DockPortView): string => {
      const canAct = p.canOperate && !p.busy;
      const btn = (verb: 'undock' | 'dock', label: string, color: string) =>
        `<button type="button" data-helm-dock="${verb}" data-door="${esc(p.doorId)}" ${canAct ? '' : 'disabled'} style="width:100%; margin-top:8px; border-radius:6px; border:1px solid ${color}; background:rgba(0,0,0,0.3); color:${color}; font-size:11px; font-weight:800; padding:8px; cursor:${canAct ? 'pointer' : 'not-allowed'}; opacity:${canAct ? '1' : '0.45'}; letter-spacing:1px;">${label}</button>`;
      const who = esc(p.partnerName ?? 'the other module');
      const verb = p.state.kind === 'docked'
        ? (towHoldsDock([currentRoomId()], Date.now())
          ? `<div style="margin-top:6px; color:#FFB300;">${roomMovesKnown()
            ? '🚚 Towing — this dock holds the station until it arrives.'
            : '🚚 This ship holds more move records than the helm can read — the dock holds until they are cleared.'}</div>`
          : btn('undock', `⏏ UNDOCK — FREE TO FLY`, '#FF8A80'))
        : p.state.kind === 'undocked'
          ? btn('dock', `⚓ DOCK → ${who}`, '#00E676')
          : p.state.kind === 'free'
            ? `<div style="margin-top:6px; color:rgba(128,216,255,0.7);">No berth on record — dock this port from its door panel: pick a station and INITIATE.</div>`
            : '';
      const note = p.note
        ? `<div style="margin-top:6px; color:${p.busy ? '#FFB300' : p.tone === 'ok' ? '#00E676' : p.tone === 'bad' ? '#FF8A80' : '#FFB300'};">${p.busy ? '⏳ ' : ''}${esc(p.note)}</div>`
        : '';
      const rights = !p.canOperate && (p.state.kind === 'docked' || p.state.kind === 'undocked')
        ? `<div style="margin-top:6px; color:rgba(128,216,255,0.55);">Only the owner — or a builder at that door — can dock and undock it.</div>`
        : '';
      return verb + note + rights;
    };
    if (ports.length === 1) {
      const p = ports[0];
      return screen(`
        <div><b style="color:#F2EFE6;">${esc(p.label)}</b> · <span style="color:${PORT_TONE[p.state.kind]};">${esc(portStatusText(p))}</span></div>
        ${action(p)}`);
    }
    // Real buttons, so every port is reachable and selectable from the
    // keyboard (Tab, then Enter / Space) — the atlas canvas is pointer-only.
    const list = ports.map((p, i) => `
        <button type="button" data-helm-pick="${esc(p.doorId)}" aria-pressed="${p.doorId === sel.doorId}" aria-label="Port ${i + 1}: ${esc(p.label)}, ${esc(portStatusText(p))}" style="display:flex; width:100%; gap:8px; align-items:center; padding:3px 6px; margin-top:2px; border:none; border-radius:5px; background:${p.doorId === sel.doorId ? 'rgba(0,229,255,0.12)' : 'transparent'}; box-shadow:${p.doorId === sel.doorId ? 'inset 0 0 0 1px rgba(0,229,255,0.4)' : 'none'}; color:inherit; font:inherit; text-align:left; cursor:pointer;">
          <span style="display:inline-block; flex-shrink:0; width:16px; height:16px; line-height:16px; text-align:center; border-radius:50%; background:${PORT_TONE[p.state.kind]}; color:#06121C; font-weight:800; font-size:9px;">${i + 1}</span>
          <span style="color:#F2EFE6;">${esc(p.label)}</span>
          <span style="color:${PORT_TONE[p.state.kind]}; margin-left:auto; text-align:right;">${esc(portStatusText(p))}</span>
        </button>`).join('');
    return screen(`
      <canvas id="helm-ship-atlas" width="652" height="400" style="width:326px; height:200px; display:block; border-radius:6px; background:#030A10; cursor:pointer;" title="Pick a port on the ship atlas"></canvas>
      ${list}
      <div style="margin-top:6px; color:#F2EFE6;">SELECTED: <b>${esc(sel.label)}</b></div>
      ${action(sel)}`);
  };

  /** ⚓ The SHIP ATLAS: this module top-down, every module connected to it
   *  (docked berths dashed white, bolted-on gangway modules gold), and the
   *  ports as numbered round markers — green docked, amber undocked with a
   *  berth on record, blue free. North (−z) is up, like the wall computer. */
  const drawShipAtlas = (
    canvas: HTMLCanvasElement,
    ports: DockPortView[],
    connected: ReturnType<DoorDockingPortSystem['connectedModules']>,
  ): void => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width, H = canvas.height;
    const cssScale = canvas.clientWidth ? canvas.width / canvas.clientWidth : 2;
    const { halfX, halfZ } = roomHalfExtents();
    // 🔭 This module, with the corners its cupola ends cut off (issue 219).
    const self = { x: 0, z: 0, rotY: 0, halfX, halfZ, cupola: roomCupolas().map((c) => c.wall) };
    // Module outlines rotated into this room's frame, each cupola end's
    // corners cut as its floor is (stationPlan.moduleOutline).
    const corners = moduleOutline;
    // Where each port's round half sits: just outside its door (the stub's
    // middle), so the marker lands on the adapter itself.
    const portAt = (doorId: string) => {
      const p = physicalDoorPose(doorId);
      const out = 1.6;
      return { x: p.x + Math.sin(p.outwardYaw) * out, z: p.z + Math.cos(p.outwardYaw) * out };
    };
    const pts: Array<{ x: number; z: number }> = [
      { x: -halfX, z: -halfZ }, { x: halfX, z: halfZ },
      ...connected.flatMap((m) => corners(m)),
      ...ports.map((p) => portAt(p.doorId)),
    ];
    const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
    const minZ = Math.min(...pts.map((p) => p.z)), maxZ = Math.max(...pts.map((p) => p.z));
    const PAD = 36;
    const scale = Math.min((W - PAD * 2) / Math.max(1, maxX - minX), (H - PAD * 2) / Math.max(1, maxZ - minZ));
    const ox = W / 2 - ((minX + maxX) / 2) * scale;
    const oz = H / 2 - ((minZ + maxZ) / 2) * scale;
    const px = (x: number) => ox + x * scale;
    const pz = (z: number) => oz + z * scale;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#030A10';
    ctx.fillRect(0, 0, W, H);
    const poly = (cs: Array<{ x: number; z: number }>) => {
      ctx.beginPath();
      cs.forEach((c, i) => (i ? ctx.lineTo(px(c.x), pz(c.z)) : ctx.moveTo(px(c.x), pz(c.z))));
      ctx.closePath();
    };
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Connected modules first (under the ports).
    for (const m of connected) {
      const door = physicalDoorPose(m.doorId);
      ctx.strokeStyle = m.dock ? 'rgba(242,239,230,0.55)' : 'rgba(212,168,75,0.45)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px(door.x), pz(door.z));
      ctx.lineTo(px(m.x), pz(m.z));
      ctx.stroke();
      poly(corners(m));
      ctx.fillStyle = m.dock ? 'rgba(242,239,230,0.07)' : 'rgba(212,168,75,0.10)';
      ctx.fill();
      ctx.setLineDash(m.dock ? [10, 8] : []);
      ctx.strokeStyle = m.dock ? '#F2EFE6' : '#D4A84B';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = m.dock ? '#F2EFE6' : '#D4A84B';
      ctx.fillText(m.name.slice(0, 18).toUpperCase(), px(m.x), pz(m.z));
    }
    // This module.
    poly(corners(self));
    ctx.fillStyle = 'rgba(62,146,184,0.16)';
    ctx.fill();
    ctx.strokeStyle = '#3E92B8';
    ctx.lineWidth = 4;
    ctx.stroke();
    // 🔭 Each cupola's tip window, bright, on this module and the others.
    ctx.strokeStyle = '#9FE8FF';
    ctx.lineWidth = 5;
    for (const m of [self, ...connected]) {
      for (const glass of moduleCupolaGlass(m)) {
        ctx.beginPath();
        ctx.moveTo(px(glass.tip[0].x), pz(glass.tip[0].z));
        ctx.lineTo(px(glass.tip[1].x), pz(glass.tip[1].z));
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#80D8FF';
    ctx.fillText('THIS MODULE', px(0), pz(0));
    // Ports.
    markers = [];
    ports.forEach((p, i) => {
      const at = portAt(p.doorId);
      const cx = px(at.x), cy = pz(at.z);
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fillStyle = PORT_TONE[p.state.kind];
      ctx.fill();
      ctx.lineWidth = p.doorId === selected ? 5 : 2;
      ctx.strokeStyle = p.doorId === selected ? '#FFFFFF' : '#06121C';
      ctx.stroke();
      ctx.fillStyle = '#06121C';
      ctx.fillText(String(i + 1), cx, cy + 1);
      markers.push({ doorId: p.doorId, x: cx / cssScale, y: cy / cssScale });
    });
  };

  /** 🚚 What a tow from this ship reads, fresh. */
  const towContext = (engines: number, fuel: number, commander: boolean, now: number): TowContext => {
    const stations = listStationRecordsNow();
    const hereId = stationHere();
    // Only a free ship tows, and only the station its docks carry it along
    // with (stations.dockedStationFor), so the tug moves with its tow: a
    // module bolted on by a gangway is part of a station (whose helm shows
    // this face on its FUEL & DOCKING tab), and a station's own welcome room
    // stays put whatever it is docked to, so a station never tows another.
    // dockedStationFor tells a gangway from a berth by the door records, a
    // legacy berth (transient, no dock chain) counted as the berth it is.
    // Only a snapshot that holds every door: a capped one could leave out
    // the gangway bolting this module into a station (dockedStationFor then
    // finds no free ship).
    const doors = readAllDoorsIfComplete();
    const carried = hereId && doors ? dockedStationFor(currentRoomId(), doors.values()) : null;
    const station = carried && carried === hereId ? stations.find((st) => st.id === hereId) ?? null : null;
    return {
      station,
      stations,
      tugRoomId: currentRoomId(),
      commander,
      engines,
      fuel,
      drawn: readMoveFuelDrawn(),
      deficit: fuelDrawDeficit('stationMove'),
      // 0 (refused) when the station's layout is not in this install's atlas.
      modules: station ? atlasComponent(readStationAtlas(), station.welcomeRoomId).size : 0,
      now,
      // 🚏 A running ferry route refuses a tow: STOP it first.
      routeRunning: isRouteRunning(readShipRoute()),
    };
  };

  /** A tow that refused last, said under the TOW buttons for a moment. */
  let towFlash: { text: string; until: number } | null = null;

  /** 🚚 TOW STATION — only on a tug (TUG_MIN_ENGINES engines) docked at
   *  a station: each other planet's torch flight, and TOW to go now. */
  const renderTowPanel = (engines: number, fuel: number, commander: boolean, now: number): string => {
    const c = towContext(engines, fuel, commander, now);
    const station = c.station;
    const move = station?.move;
    const towing = isTowing(c.tugRoomId, now);
    if (!station || (engines < TUG_MIN_ENGINES && !towing)) return '';
    let body = '';
    if (move && isMoveActive(move, now)) {
      body = `<div style="font-size:10px; color:#00E676; line-height:1.5;">${esc(describeMove(move, now))}</div>`;
    } else if (c.modules < 1) {
      // No price without the station's modules: say why, not a guess.
      body = `<div style="font-size:10px; color:rgba(212,168,75,0.7); line-height:1.5;">${esc(describeTowRefusal('unknown-layout', null, fuel))}</div>`;
    } else {
      for (const planetId of otherPlanets(station)) {
        const quote = quoteTow(station, c.stations, planetId, c.modules, now);
        const name = esc(planetById(planetId).name);
        if (!quote) {
          body += `<div style="padding:4px 0; font-size:10px; color:rgba(212,168,75,0.55);">${name} · no free orbit</div>`;
          continue;
        }
        const plan = planStationTow(c, planetId);
        body += `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:5px 0; border-bottom:1px solid rgba(212,168,75,0.10); font-size:10px; line-height:1.45;">
            <span><b style="color:#F0C060;">${name}</b> · slot ${quote.toSlot}<br>
              <span style="color:rgba(212,168,75,0.7);">leaves now · ${formatLongSpan(quote.plan.transferMs)} under thrust · ${Math.round(quote.plan.deltaVKmS)} km/s</span><br>
              ${quote.fuel <= fuel ? '<span style="color:#00E676;">✔</span>' : '<span style="color:#FF8A80;">✗</span>'} ${quote.fuel} fuel <span style="color:rgba(212,168,75,0.6);">(${c.modules} module${c.modules === 1 ? '' : 's'} + tug)</span></span>
            <button type="button" data-helm-tow="${esc(planetId)}" title="${esc(plan.ok ? `Tow ${station.name} to ${planetById(planetId).name} now` : describeTowRefusal(plan.refusal, plan.quote, fuel))}" style="padding:5px 10px; border-radius:6px; border:1px solid #00E5FF; background:rgba(0,229,255,0.10); color:#00E5FF; font-family:inherit; font-size:10px; font-weight:800; opacity:${plan.ok ? '1' : '0.45'}; cursor:pointer;">TOW</button>
          </div>`;
      }
    }
    const flash = towFlash && now < towFlash.until
      ? `<div style="font-size:10px; color:#FFB74D; margin-top:6px; line-height:1.4;">${esc(towFlash.text)}</div>`
      : '';
    return `
      <div style="margin-top:12px; padding:10px 12px; border:1px solid rgba(0,229,255,0.25); border-radius:8px;">
        <div style="font-size:11px; letter-spacing:0.5px; color:#00E5FF; margin-bottom:6px;">🚚 TOW ${esc(station.name.toUpperCase())} TO ANOTHER PLANET</div>
        ${body}
        ${flash}
      </div>`;
  };

  /** Start a tow — the panel's only write. */
  const startTow = (planetId: string): void => {
    const capacity = shipFuelCapacity();
    const fuel = clampFuelToCapacity(readFuelLevel(capacity), capacity);
    const now = Date.now();
    const plan = planStationTow(towContext(countFunction('engine'), fuel, helmIsCommander(), now), planetId);
    if (!plan.ok) {
      const flash = { text: describeTowRefusal(plan.refusal, plan.quote, fuel), until: now + 5_000 };
      towFlash = flash;
      // Nothing else re-renders a docked ship, so the note clears itself.
      setTimeout(() => {
        if (towFlash !== flash) return;
        towFlash = null;
        if (panel) render();
      }, 5_050);
    } else if (readResolvedFlight(now).status === 'docked') {
      towFlash = null;
      writeStationMove(plan.move, capacity);
    }
    render();
  };

  const onClick = (e: MouseEvent): void => {
    if (!panel) return;
    const target = e.target as HTMLElement;
    const tow = target.closest<HTMLElement>('[data-helm-tow]');
    if (tow?.dataset.helmTow) {
      startTow(tow.dataset.helmTow);
      return;
    }
    // 🚏 The ROUTE panel's buttons.
    const routeBtn = target.closest<HTMLElement>('[data-helm-route]');
    if (routeBtn) {
      if (!(routeBtn as HTMLButtonElement).disabled) routeAction(routeBtn.dataset.helmRoute ?? '', Number(routeBtn.dataset.i ?? -1));
      return;
    }
    if (!docking) return;
    const act = target.closest<HTMLElement>('[data-helm-dock]');
    if (act && !(act as HTMLButtonElement).disabled) {
      const doorId = act.dataset.door ?? '';
      if (act.dataset.helmDock === 'undock') docking.undock(doorId);
      else docking.dock(doorId);
      return;
    }
    const pick = target.closest<HTMLElement>('[data-helm-pick]');
    if (pick) {
      selected = pick.dataset.helmPick ?? selected;
      render();
      return;
    }
    if (target.id === 'helm-ship-atlas') {
      const r = target.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      let best: { doorId: string; d: number } | null = null;
      for (const m of markers) {
        const d = Math.hypot(m.x - x, m.y - y);
        if (d < 18 && (!best || d < best.d)) best = { doorId: m.doorId, d };
      }
      if (best) {
        selected = best.doorId;
        render();
      }
    }
  };

  /**
   * 🕹️ UNDOCK & FLY (issue 203): the same cast-off as DEPART (every dock
   * releasable, the berth here remembered, then UNDOCK and detach), then
   * `docked → free-flight` and the ship's first pose just behind the station,
   * and the stick is taken. Every input is checked again at the click.
   */
  /** 🅿️ Why this station's own room may not fly by itself now, or '' when
   *  it may: only a station standing alone, with nothing docked, flies. */
  function stationFlyBlock(now: number): string {
    const station = ownStationOf();
    if (!station) return 'This station is not on your station list.';
    if (isBoltedIntoStation(readPhysicalDoors().values())) return 'This is the station\'s welcome room, joined to its other modules: only a station standing alone flies.';
    if (shipDocking?.ports().some((p) => p.state.kind === 'docked')) return 'Ships are docked here: a station flies alone, once they cast off.';
    if (isMoveActive(station.move, now)) return 'A move or altitude change is scheduled or under way.';
    // A move this room's log is too long to read whole may be the one under
    // way (stationMove.roomMovesKnown), as the station planners refuse.
    if (!roomMovesKnown()) return 'This station holds more move records than the helm can read: it flies once they are cleared.';
    return '';
  }

  /** 🅿️ A one-module station flies by itself: no berth to leave, its docks
   *  close (others see it flying free), and it starts still where it is. */
  const flyStation = (nowMs: number): void => {
    const station = ownStationOf();
    if (!station || stationFlyBlock(nowMs)) return;
    if (!writeFreePose(stationUndockPose(station, nowMs))) return;
    if (!writeFlightRecord({ status: 'free-flight', locationId: station.id })) return;
    setArrivalNote(null);
    freeNote = null;
    takeStickKeys();
  };

  const undockAndFly = (): void => {
    if (!helmIsCommander() || !isShipReady()) return;
    const nowMs = Date.now();
    const capacity = shipFuelCapacity();
    const flight = readResolvedFlight(nowMs);
    if (flight.status !== 'docked' || isRouteRunning(readShipRoute())) return;
    if (enumerateChainedDoors().length > 0 || isTowing(currentRoomId(), nowMs)) return;
    if (clampFuelToCapacity(readFuelLevel(capacity), capacity) <= 0) return;
    if (isStationOwnRoom()) { flyStation(nowMs); return; }
    const fromId = shipLocationId(flight, hasLiveDock());
    const pose = undockPoseFrom(fromId, nowMs);
    if (!pose) {
      flashFree('This station is not on your station list, so there is nowhere to fly from.');
      return;
    }
    const castOffBlock = shipDocking ? castOffRefusal(shipDocking.ports()) : null;
    if (castOffBlock) {
      flashFree(castOffBlock === 'dock-busy'
        ? 'Cannot undock yet: a dock port is still busy. Try again in a moment.'
        : 'Cannot undock: a dock port here is one you may not undock.');
      return;
    }
    const berthsNow = berthsToCastOff(currentRoomId());
    if (!berthsNow.ok) {
      flashFree(berthHoldText(berthsNow.why, 'Cannot undock'));
      return;
    }
    if (shipDocking && !rememberBerthHere(fromId, shipDocking.ports())) {
      flashFree(`Cannot undock: the ship could not remember its berth at ${findDestination(fromId).name}.`);
      return;
    }
    // Cast off as DEPART does (PR 174): under the shared cast-off hold, every
    // dock lets go first, legacy berths asked of their far room, and the pose
    // and the free-flight record are written only once the ship is free (a
    // station between planets keeps the ships docked to it).
    if (castingOffHere()) return;
    if (readCastOffHold()) { flashFree('Cannot undock yet: another helm is casting this ship off.'); return; }
    const by = castOffToken();
    if (!holdCastOff(by)) return;
    const renewal = setInterval(() => { renewCastOff(by); }, CAST_OFF_RENEW_MS);
    const room = arrivalNoteRoom;
    const releaseAllowed = docking?.releaseAllowed;
    castingOff = { by, room };
    setArrivalNote({ tone: 'ok', text: 'Casting off — waiting for every dock to let go…' });
    void (async () => {
      try {
        await new Promise((r) => setTimeout(r, CAST_OFF_SETTLE_MS));
        if (room !== arrivalNoteRoom) return;
        const fail = (text: string): void => { setArrivalNote(null); flashFree(text); };
        if (!castOffHeldBy(by)) { fail('Did not undock: another helm began casting this ship off at the same moment.'); return; }
        // One moment for every release, as DEPART's (the far rooms judge
        // each at it, and the tombstones take it).
        const releaseAt = Date.now();
        const docks = new Set(shipDocking?.ports().filter((p) => p.state.kind === 'docked').map((p) => p.doorId) ?? []);
        const berthsThen = berthsToCastOff(currentRoomId(), releaseAt);
        if (!berthsThen.ok) { fail(berthHoldText(berthsThen.why, 'Cannot undock')); return; }
        const legacy = berthsThen.berths.filter((id) => !docks.has(id));
        const asked = berthPairings(legacy);
        const allowed = releaseAllowed
          ? await Promise.all(legacy.map(async (id) => {
            try {
              return await releaseAllowed(id, releaseAt);
            } catch {
              return true;
            }
          }))
          : [];
        if (room !== arrivalNoteRoom) return;
        if (!allowed.every(Boolean)) { fail('Cannot undock: a station moving between planets holds this ship until it arrives.'); return; }
        const released = !shipDocking || (await releaseEveryDock(shipDocking));
        if (room !== arrivalNoteRoom) return;
        if (!released) { fail('Cannot undock: a dock did not let go (the dock port\'s panel says why). The ship stays docked.'); return; }
        const berths = berthsToCastOff(currentRoomId(), releaseAt, asked);
        if (!berths.ok) { fail(berthHoldText(berths.why, 'Did not undock')); return; }
        // Every check again, as things are once the docks have let go.
        const at = Date.now();
        const still = !shipDocking?.ports().some((p) => p.state.kind === 'docked') && castOffHeldBy(by)
          && helmIsCommander() && isShipReady() && enumerateChainedDoors().length === 0 && !isTowing(currentRoomId(), at)
          && readResolvedFlight(at).status === 'docked' && !isRouteRunning(readShipRoute())
          && clampFuelToCapacity(readFuelLevel(capacity), capacity) > 0;
        const freePose = still ? undockPoseFrom(fromId, at) : null;
        if (!freePose) { fail('Did not undock: the docks, the tanks or the station changed while the ship cast off. Try again.'); return; }
        for (const doorId of berths.berths) detachBerth(doorId, releaseAt);
        for (const doorId of enumerateTransientBerths()) detachBerth(doorId, releaseAt);
        // The pose first, so the record never names free flight with no pose.
        if (!writeFreePose(freePose) || !writeFlightRecord({ status: 'free-flight', locationId: fromId })) {
          fail('Did not undock: the flight record was refused.');
          return;
        }
        setArrivalNote(null);
        freeNote = null;
        takeStickKeys();
      } finally {
        clearInterval(renewal);
        if (castingOff?.by === by) castingOff = null;
        releaseCastOff(by);
        redrawHelms();
      }
    })();
  };

  /**
   * 🕹️ AUTO-DOCK: close to a station, fly the ship in. The arrival is the
   * ordinary one (free-flight → redocking, then shipArrival.completeArrival
   * picks the gate and DOCKs, with gate change), checked first so a ship with
   * no berth or no free port there stays in free flight and is told why.
   */
  const autoDock = (): void => {
    if (!helmIsCommander() || readFlightRecord().status !== 'free-flight') return;
    // A station flying by itself docks nowhere: it PARKs.
    if (isStationOwnRoom()) return;
    const now = Date.now();
    const pose = resolvedFreePose(now);
    if (!pose) return;
    const target = freeReadout(pose, freeStationsAround(pose.planetId, now)).dockAt;
    if (!target) return;
    const station = isKnownStation(target.id) ? findDestination(target.id) : null;
    if (!station || !shipDocking) {
      flashFree(`${target.name} cannot take the ship from here: no dock port on this module.`);
      return;
    }
    const ports = shipDocking.ports();
    const plan = planArrivalDock({
      station,
      remembered: resolveRememberedBerth(readStationBerth(station.id), ports),
      ports,
      shipRoomId: currentRoomId(),
      picked: pickedBerth(station.id, ports, now),
    });
    if (plan.kind === 'none' && plan.reason !== 'already-docked') {
      flashFree(plan.reason === 'no-port'
        ? 'No free dock port on this module to dock with.'
        : `${station.name} has no gate this ship can dock at. Fit one at a door (door panel › +DOCK) or ask its owner.`);
      return;
    }
    letGo();
    // Kept in the ship doc to fly on from if the far berth refuses after all
    // (the preflight above cannot promise its answer): recoverFreeDock, here
    // on the answer, or main.ts's flight watch when this game left the room.
    const flewFrom = readFlightRecord().locationId;
    const flewAt = resolvedFreePose(Date.now()) ?? pose;
    const docking = shipDocking;
    const room = currentRoomId();
    const backToFree = (outcome: ArrivalOutcome | null): void => {
      if (!outcome || outcome.kind === 'docking') return;
      if (currentRoomId() !== room) return;
      if (outcome.kind !== 'none' || outcome.reason === 'already-docked') { settleFreeDock(); return; }
      if (!recoverFreeDock(docking.ports(), Date.now(), true)) return;
      flashFree(`${station.name} did not take the ship: still flying free.`);
      if (panel) render();
    };
    if (!markFreeDock(station.id, flewFrom, flewAt)) return;
    if (!writeFlightRecord({ status: 'redocking', locationId: station.id })) return;
    const note = arrivalNoteHere();
    const first = completeArrival(docking, {
      force: true,
      onSettled: (outcome) => { note(outcome); backToFree(outcome); },
    });
    noteShipArrival(first);
    backToFree(first);
  };

  /**
   * 🅿️ PARK: stop the ship dead where it is, paying the fuel a brake would,
   * and hold it there in a steady orbit (freeFlight.parkPose) until the
   * pilot thrusts again. The stick is let go first, so its last pose is the
   * one parked.
   */
  const parkHere = (): void => {
    if (!helmIsCommander() || readFlightRecord().status !== 'free-flight') return;
    // The brake is the engines': a ship that lost one it flies by coasts on.
    if (!isShipReady()) {
      flashFree('NOT SPACEWORTHY: PARK needs a FUEL TANK, MAIN ENGINE and HELM CONSOLE mounted.');
      if (panel) render();
      return;
    }
    letGo();
    const now = Date.now();
    const pose = resolvedFreePose(now);
    if (!pose || pose.parked) return;
    const capacity = shipFuelCapacity();
    const fuel = clampFuelToCapacity(readFuelLevel(capacity), capacity);
    const cost = Math.ceil(parkCost(pose) - 1e-9);
    if (fuel < cost) {
      flashFree(`PARK needs ${cost} fuel to stop the ship; the tanks hold ${Math.floor(fuel)}.`);
      return;
    }
    const station = ownStationOf();
    if (station && !roomMovesKnown()) {
      flashFree('Cannot park yet: this station holds more move records than the helm can read. It parks once they are cleared.');
      if (panel) render();
      return;
    }
    if (station) {
      // 🅿️ A station parks for good: its new orbit is kept as an altitude
      // change's arrival orbit (freeStation.ts), and the flight ends.
      const parked = parkPose(pose);
      const plan = planStationPark(station, parked, listStationRecordsNow(), readMoveFuelDrawn(), fuelDrawDeficit('stationMove'));
      if (!plan.ok) {
        flashFree(plan.reason);
        if (panel) render();
        return;
      }
      // The move before the mark: the room doc delivers them in this order, so
      // no game sees the mark without the move it names.
      if (!writeFreePose(parked) || !writeStationMove(plan.move) || !markStationPark(parked, plan.move)) return;
      if (cost > 0) writeFuelLevel(fuel - cost, capacity);
      writeFlightRecord({ status: 'redocking', locationId: station.id });
      writeFlightRecord({ status: 'docked', locationId: station.id });
      // An earlier claim on an orbit this near wins (stations.lostAltitudeClaims):
      // then it flies on from here.
      if (keepStationPark()) {
        flashFree(`${station.name} could not park here (another station claimed an orbit within ${MIN_ORBIT_SEPARATION_KM} km first, or an earlier move still stands): still flying.`);
        if (panel) render();
        return;
      }
      flashFree(`${station.name} is parked in its new orbit, its docks open again.`);
      if (panel) render();
      return;
    }
    if (!writeFreePose(parkPose(pose))) return;
    if (cost > 0) writeFuelLevel(fuel - cost, capacity);
  };

  /** 🕹️ The radar and the moving figures, every frame while flying free; a
   *  zone change (AUTO-DOCK comes in reach, say) redraws the buttons. */
  const drawFreePanel = (now: number): void => {
    if (!panel) return;
    const canvas = panel.querySelector<HTMLCanvasElement>('#helm-free-radar');
    if (!canvas) return;
    const pose = resolvedFreePose(now);
    if (!pose) return;
    const stations = freeStationsAround(pose.planetId, now);
    drawFreeRadar(canvas, pose, stations, now);
    const r = freeReadout(pose, stations);
    writeFreeFigures(panel, r);
    const capacity = shipFuelCapacity();
    if (freePanelKey(r, clampFuelToCapacity(readFuelLevel(capacity), capacity)) !== freeKey) render();
  };

  /** Commander-driven flight advance while the helm is open (main.ts runs the
   *  same watch at 1 Hz for a closed helm). in-flight → redocking once etaAt
   *  passes, then completeArrival docks at the destination's berth. Benign
   *  under contention: writeFlightRecord's transition gate makes a second
   *  commander's write a no-op, and completeArrival returns null once docked. */
  const autoAdvance = (): void => {
    if (!panel || !helmIsCommander()) return;
    // 🚏 A4: a route running unpaused moves the ship by its timetable; PR
    // 172's advance stands aside (and runs again while the route is paused).
    if (routeRulesFlightNow()) return;
    const rec = readFlightRecord();
    if (rec.status === 'in-flight' && flightArrived(rec, Date.now())) {
      // Arrive where the ship flew, even if the directory no longer lists it.
      writeFlightRecord({ status: 'redocking', locationId: rec.destinationId ?? rec.locationId, departedAt: rec.departedAt, etaAt: rec.etaAt, castOffAt: rec.castOffAt, destinationAt: rec.destinationAt });
    }
    if (readFlightRecord().status === 'redocking') {
      const note = arrivalNoteHere();
      noteShipArrival(completeArrival(shipDocking, { onSettled: note, onProgress: note }));
    }
  };

  return {
    mount(host: HTMLElement): void {
      panel = document.createElement('div');
      panel.id = 'device-helm-pane';
      panel.style.cssText = `
        position: absolute; top: 46%; left: 50%; transform: translate(-50%, -50%);
        width: 400px; max-height: 88vh; overflow-y: auto;
        background: rgba(4, 8, 22, 0.94); border: 1px solid rgba(212, 168, 75, 0.28);
        border-radius: 12px; box-shadow: 0 12px 64px rgba(0,0,0,0.9);
        padding: 18px; display: flex; flex-direction: column;
        color: #d4a84b; font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        box-sizing: border-box; pointer-events: auto;
      `;
      panel.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick(e);
      });
      host.appendChild(panel);
      // 🧭📱 The phone's PLANS can load a plan here while this face is open.
      setHelmPlanLoader(loadPlan);
      // Doc observers: furniture (fittings), the hull's own tanks, ship (fuel
      // + flight), doors (chains + transient berths), docks (port states).
      // Each clears the refuel arm — a peer refuel is an obvious "cancel" for
      // us.
      unsubs.push(subscribeFurnitureForHelm(() => { refuelArmed = false; render(); }));
      unsubs.push(subscribeExterior(() => { refuelArmed = false; render(); }));
      // 🕹️ Flying free, a pose write (every 500 ms at the stick) is drawn in
      // place by the frame loop: only the flight record or the fuel level
      // redraws the panel then.
      // The fuel level is drawn in place too; only whether REFUEL gives more
      // rides the key (PARK's affordability is the frame loop's freePanelKey).
      let shipSeen = '';
      unsubs.push(subscribeShip(() => {
        const capacity = shipFuelCapacity();
        const fuel = clampFuelToCapacity(readFuelLevel(capacity), capacity);
        const gauges = propellantGauges(shipTanks());
        const seen = `${JSON.stringify(readFlightRecord())}|${fuel >= refuelsTo(capacity)}|${fuel >= capacity}|${gauges.length}`;
        const same = seen === shipSeen;
        shipSeen = seen;
        if (same && readFlightRecord().status === 'free-flight') {
          if (panel) writeFuelGauges(panel, fuel, capacity, gauges);
          return;
        }
        refuelArmed = false;
        render();
      }));
      unsubs.push(subscribeDoors(() => render()));
      if (docking) unsubs.push(docking.subscribe(() => render()));
      unsubs.push(subscribeArrivalNote(() => render()));
      unsubs.push(subscribeStationMove(() => render()));
      // 🪐 Destinations and their orbits learned from peers.
      // (Flying free, the radar redraws every frame and redraws the panel
      // itself when what its buttons offer changes.)
      unsubs.push(subscribePlanetSummary(() => { if (readFlightRecord().status !== 'free-flight') render(); }));
      // 🚏 A charging dock's robot taking up 🚀 Ship pilot (the route
      // editor's pilot picker).
      unsubs.push(subscribeRobot(() => render()));
      // Countdown / arrival watch — in flight the numbers move in place.
      // 🚏 A4: …or when the flight changed with no doc write: a route's
      // timetable docks, departs and arrives by the clock alone, so the test
      // reads the resolved flight and repaints on any change of it (a docked
      // panel is not repainted every tick: its picker would close).
      // 🚏 In flight the key carries the panel's phase too (holding → flying
      // → arrived flip with the clock alone); the moving numbers are written
      // in place (writeFlightFigures), never by a redraw.
      const flightKey = (f: FlightRecord, now: number) =>
        `${f.status}|${f.locationId}|${f.destinationId ?? ''}|${f.departedAt ?? ''}|${f.etaAt ?? ''}|${
          f.status === 'in-flight' ? helmFlightFigures(f, now).phase : ''}`;
      /** Write the in-flight numbers into the open panel. False when the
       *  panel does not show them (a redraw is due). */
      const writeFlightFigures = (f: FlightRecord, now: number): boolean => {
        const fig = helmFlightFigures(f, now);
        if (!panel || fig.phase === 'arrived') return true; // nothing moves
        const live = panel.querySelectorAll<HTMLElement>('[data-helm-live]');
        if (live.length === 0) return false;
        for (const el of live) {
          switch (el.dataset.helmLive) {
            case 'wait': el.textContent = String(fig.wait); break;
            case 'eta': el.textContent = String(fig.remaining); break;
            case 'pct': el.textContent = String(fig.pct); break;
            case 'bar': el.style.width = `${fig.pct}%`; break;
          }
        }
        return true;
      };
      // 🚏 …and a running route's figures that flip with the clock alone
      // (DEPART opening 30 s before the window, the guard band, a robot
      // takeover: helmRoute.routeRenderKey), and a route answer's expiry.
      const routeKey = (now: number): string => {
        const flash = routeFlash !== null && now < routeFlash.until;
        try {
          return `${routeRenderKey(readRouteFlight(now), now)}|${flash}|${JSON.stringify(loadAboard())}`;
        } catch {
          return `|${flash}`;
        }
      };
      // Set with the first draw, below.
      let lastFlight = '';
      let lastRoute = '';
      tickTimer = setInterval(() => {
        autoAdvance();
        const now = Date.now();
        const f = readResolvedFlight(now);
        const key = flightKey(f, now);
        const rk = routeKey(now);
        let changed = key !== lastFlight || rk !== lastRoute;
        lastFlight = key;
        lastRoute = rk;
        // 🚏📢 The captain's next line, or the shown one going stale.
        if (now - announcedAt >= 1000) {
          announcedAt = now;
          let view: ReturnType<typeof readPilotView> = null;
          try {
            view = readPilotView(now);
          } catch {
            view = null;
          }
          const next = helmAnnouncerStep(announcer, view);
          if (next.shown !== announcer.shown) changed = true;
          announcer = next;
        }
        // A tow ends on the clock, not on a write: keep ticking while this
        // tug tows, and once more as it arrives (DEPART and UNDOCK return).
        // So does a cast-off hold whose helm went away: once, as it runs out
        // (DEPART returns; taking or ending one is a write, and redraws).
        const towing = isTowing(currentRoomId(), now);
        const held = readCastOffHold(now) !== null;
        if (towing || wasTowing || (wasHeld && !held)) changed = true;
        wasTowing = towing;
        wasHeld = held;
        if (changed) render();
        else if (f.status === 'in-flight' && !writeFlightFigures(f, now)) render();
        // ⛏️📦 What the mining robots have, by the clock, the crates and the
        // building materials. The row comes and goes with them.
        const cargo = panel?.querySelector<HTMLElement>('[data-helm-cargo]');
        const load = helmLoadHtml(shipLoad(now));
        if (!cargo !== !load) render();
        else if (cargo && cargo.innerHTML !== load) cargo.innerHTML = load;
      }, HELM_TICK_MS);
      // The first draw and the flight and route it shows (what the tick
      // compares against) share one read of the station list.
      withStationSnapshot(() => {
        const startedAt = Date.now();
        lastFlight = flightKey(readResolvedFlight(startedAt), startedAt);
        lastRoute = routeKey(startedAt);
        render();
      });
    },
    unmount(): void {
      // 🕹️ Stepping back from the helm lets go of the stick: the ship coasts.
      letGo();
      for (const off of unsubs) off();
      unsubs.length = 0;
      if (tickTimer !== null) { clearInterval(tickTimer); tickTimer = null; }
      panel?.remove();
      panel = null;
      markers = [];
      refuelArmed = false;
      setHelmPlanLoader(null);
    },

    /** Status is observer- and interval-driven; 🕹️ free flight steps the
     *  stick and redraws the radar every frame. */
    update(dt: number): void {
      if (!panel || readFlightRecord().status !== 'free-flight') {
        if (stickKeysTaken()) { letGo(); render(); }
        return;
      }
      const now = Date.now();
      if (stickKeysTaken()) {
        // No longer the commander, or a part it flies by was taken off.
        if (!helmIsCommander() || !isShipReady()) { letGo(); render(); return; }
        pilotFrame(readStick(), dt, shipFuelCapacity(), now);
      }
      drawFreePanel(now);
    },
  };
}

// ── 🧬 Clone-vat panel — pick where your clone decants (owner request) ───────

/** 🏠 The player's home, as the panel speaks of it (main.ts; playerHome.ts). */
export interface CloneVatHome {
  /** It is this module, picked or not. */
  here: () => boolean;
  /** They picked this module. Until they pick one, home is the module of
   *  theirs they visited last. */
  picked: () => boolean;
  /** The name of the one that is elsewhere, or null without one. */
  elsewhere: () => string | null;
  /** This module is their home from now on. */
  set: () => void;
  /** A tank of this module was picked, or forgotten: the home may follow. */
  tankPicked: (on: boolean) => void;
}

export interface CloneVatUIDeps {
  /** Is THIS vat my saved spawn point in this room? */
  isMySpawn: () => boolean;
  /** Would this vat decant me anyway (it's the room's effective spawn vat)? */
  isEffectiveSpawn: () => boolean;
  /** Save / clear this vat as my spawn point. */
  setMySpawn: (on: boolean) => void;
  home: CloneVatHome | null;
  /** 🧬 It is a quad vat (quadVatBuild.ts). */
  quad?: boolean;
  /** 🧬 What the station has for clones (vatStock.ts); null while they take nothing. */
  stock?: LivePanel | null;
}

/**
 * The clone vat's focused panel: one clear choice — make this tank the place
 * YOUR clone wakes up in this module. Local preference (each visitor picks
 * their own tank); arrivals with no pick decant from the room's first vat.
 * 🏠 The pick also makes a module the player's home (#79), which the loading
 * screen and a backup lead to; another module can be made that here.
 */
export function createCloneVatUI(deps: CloneVatUIDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let showStock: (() => void) | null = null;

  const tank = deps.quad ? 'vat' : 'tank';
  const render = (): void => {
    if (!panel) return;
    const mine = deps.isMySpawn();
    const effective = deps.isEffectiveSpawn();
    const status = (deps.quad ? 'Four clones at a time come out of its four tanks. ' : '') + (mine
      ? `⭐ This is <b>your ${tank}</b> — your clone wakes up here.`
      : effective
        ? `This is the module's <b>first ${tank}</b> — clones with no saved pick (you included) wake up here.`
        : 'Your clone currently wakes up elsewhere in this module.');
    const atHome = deps.home?.here() ?? false;
    const picked = deps.home?.picked() ?? false;
    const homeName = deps.home?.elsewhere() ?? null;
    const home = atHome
      ? picked
        ? '🏠 This module is your <b>home</b>: START AT HOME on the loading screen brings you here, and so does BACK TO MY CLONE VAT in the SpacePhone\'s ACCESS.'
        : '🏠 You have not picked a <b>home</b> yet. Until you do, START AT HOME on the loading screen and BACK TO MY CLONE VAT in the SpacePhone\'s ACCESS bring you here, to the module of yours you visited last.'
      : homeName !== null
        ? `🏠 Your home is <b>${escapeHtml(homeName)}</b>.`
        : '';
    const button = (id: string, label: string, forget: boolean): string => `
        <button type="button" id="${id}" style="display:inline-block; margin:0 6px 6px 0; padding:6px 12px; border-radius:8px; font-size:11px; font-weight:700; cursor:pointer; ${forget
          ? 'background:rgba(255,23,68,0.10); border:1px solid rgba(255,23,68,0.35); color:#ff8a80;'
          : 'background:rgba(0,230,118,0.10); border:1px solid rgba(0,230,118,0.35); color:#69f0ae;'}">
          ${label}
        </button>`;
    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
        <span style="font-size:12px; font-weight:800; color:#F0C060; letter-spacing:1px;">🧬 ${deps.quad ? 'QUAD VAT' : 'CLONE VAT'}</span>
        <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
      </div>
      <div style="font-size:11px; line-height:1.6; margin-top:10px;">${status}</div>${home && `
      <div style="font-size:11px; line-height:1.6; margin-top:6px;">${home}</div>`}${deps.stock ? `
      <div id="vat-stock" style="display:flex; flex-direction:column; gap:10px; margin-top:12px; padding-top:12px; border-top:1px solid rgba(212,168,75,0.18);"></div>` : ''}
      <div style="margin-top:12px;">${mine && deps.home && !picked ? button('vat-home-set', '🏠 MAKE THIS MY HOME', false) : ''}${
        button('vat-spawn-toggle', mine ? `✗ FORGET THIS ${tank.toUpperCase()}` : '⭐ WAKE UP HERE', mine)}
      </div>
      <div style="font-size:10px; color:rgba(212,168,75,0.65); line-height:1.6; margin-top:4px;">
        Your pick is saved on this device, per module.${atHome
          ? ' To wake up here on another computer too, copy a backup: SpacePhone, CONTACTS, Backup.'
          : ''}${mine || effective
          ? ' Visitors arriving with a room pass decant from a tank too — this is where new clones step out.'
          : ''}
      </div>`;
    panel.querySelector('#vat-spawn-toggle')?.addEventListener('click', () => {
      deps.setMySpawn(!deps.isMySpawn());
      render();
    });
    panel.querySelector('#vat-home-set')?.addEventListener('click', () => {
      deps.home?.set();
      render();
    });
    const stock = panel.querySelector<HTMLElement>('#vat-stock');
    showStock = stock && deps.stock ? showLive(stock, deps.stock) : null;
  };

  return {
    mount(host: HTMLElement): void {
      panel = document.createElement('div');
      panel.id = 'device-clone-vat-pane';
      panel.style.cssText = `
        position: absolute; top: 46%; left: 50%; transform: translate(-50%, -50%);
        width: 320px; max-height: 88vh; overflow-y: auto;
        background: rgba(4, 8, 22, 0.94); border: 1px solid rgba(212, 168, 75, 0.28);
        border-radius: 12px; box-shadow: 0 12px 64px rgba(0,0,0,0.9);
        padding: 18px; display: flex; flex-direction: column;
        color: #d4a84b; font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        box-sizing: border-box; pointer-events: auto;
      `;
      panel.addEventListener('click', (e) => e.stopPropagation());
      host.appendChild(panel);
      render();
    },
    unmount(): void {
      panel?.remove();
      panel = showStock = null;
    },
    // (Others put ice in, and the tanks fill by themselves.)
    update: () => showStock?.(),
  };
}

// 🎰 The casino panels' palette (the cashier itself plays on its kiosk's
// screen now: cashierScreen.ts + cashierSession.ts).
const CH_GOLD = '#d4a84b';
const CH_GOLD_BRIGHT = '#F0C060';
const CH_DIM = '#4A5560';
const CH_PINK = '#FF2D95';

// ── ⛓️🥣 The FAUCET DISH — the room's faucet coin, made physical ─────────────

export interface FaucetDishUIDeps {
  /** The room whose dish this is (its faucet address derives from the room key). */
  roomId: () => string;
  /** Send a status / take / give request to the local node (NetworkProvider):
   *  the ticket's `seq` is what the node echoes on the reply. */
  request: (op: FaucetOp, amount?: number) => FaucetRequestTicket;
  /** The network the local node's fingerprint resolved (`chia_net`):
   *  `undefined` while no fingerprint has been read, `null` for an id and
   *  genesis pair this page does not know. A status's network is used only
   *  when it is the same row; before the first status this one names the
   *  network the slot is drawn for. */
  chiaNet: () => ChiaNetwork | null | undefined;
  /** ⛓️ Whether Chia is off on this computer, from the same fingerprint
   *  (`chia_lane`, chiaLane.ts): `undefined` while none was read or the node
   *  is older than the strict lane. Absent: the screen reads Chia as on. */
  chiaLane?: () => ChiaLane | undefined;
}

/** Give buttons, in mojos, labelled with the network's ticker. 💸 Each gift
 *  the jar pays takes 0.0002 TXCH out of it, nearly all of it the farmers'
 *  fee, so the smallest button pays for 49 of them and the largest for 4,999.
 *  Only a test network has them: on mainnet the dish takes no gifts. */
export const FAUCET_GIVE_AMOUNTS: ReadonlyArray<{ mojos: number; label: (ticker: string) => string }> = [
  { mojos: 10_000_000_000, label: (ticker) => `+0.01 ${ticker}` },
  { mojos: 100_000_000_000, label: (ticker) => `+0.1 ${ticker}` },
  { mojos: 1_000_000_000_000, label: (ticker) => `+1 ${ticker}` },
];

/** 💸 What the screen says in place of the dish of a node older than the
 *  farmers' fee (`FaucetStatus.fee`): why nothing comes out of it, and to
 *  put nothing in. */
export const olderDishText = (net: ChiaNetwork): string =>
  `Your station node is older than Chia's newest rules, so its dish on ${net.name} is out of use: no mojo can be taken from it, and what is paid into it can never come out again. Put nothing in it. Update Star Station, which brings the new dish.`;

/** While the screen is open, re-read the chain this often (reads are free). */
const FAUCET_SCREEN_POLL_MS = 20_000;

/**
 * The faucet dish's focused UI: the JAR (exact mojos, coins, the address to
 * pay into from any wallet), the DISH (is a mojo ready, when the next one is),
 * TAKE A MOJO (a keyless claim the node submits, only while our wallet is
 * empty, and on a test network only) and GIVE (a spend from our wallet
 * into the jar). Everything shown comes from the node's last `faucet` reply;
 * nothing here touches keys.
 *
 * 💸 Both pay the farmers, or no block takes them: a claim out of the jar, a
 * GIVE out of our wallet, beside the gift. The screen says each fee before
 * the click, and how many gifts the jar still pays for.
 *
 * ⛓️ The slot (GIVE, the pay-in line, the QR code and the jar's address)
 * shows only on a test network: the status's network when the fingerprint
 * names the same one (or no fingerprint was read), the fingerprint's before
 * the first status. Before a status the slot's buttons are disabled and no
 * address shows. On mainnet the game never asks for real XCH: the slot says
 * the dish takes no gifts. On a network this page does not know, or a status
 * whose network is not the fingerprint's, it says why no address shows. The
 * address, the QR code and COPY show only for an address on that network.
 *
 * ⛓️ While Chia is off on this computer (`SSF_NO_CHIA_LANE`, or the Chia
 * switch in the SpacePhone's Network settings) the node reads and writes
 * nothing on the chain: the screen says so and why, and shows no jar
 * figures (the last status on file is from before), no TAKE, no slot and no
 * address. A TAKE or GIVE sent before the off still shows, since it may land.
 *
 * 💸 The dish of a node older than the farmers' fee (its status names none)
 * is the one that paid them nothing: no block takes a claim from it any
 * more, so what goes into it stays there for good. On a test network the
 * screen says so and to update, and shows none of it: no jar figures, no
 * TAKE, no GIVE, no address, no QR code and no COPY.
 */
export function createFaucetDishUI(deps: FaucetDishUIDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let unsubscribe: (() => void) | null = null;
  let pollTimer: number | null = null;
  let copied = false;

  /** Ask the node for a status; a request that cannot leave is shown as such
   *  (the screen otherwise reads "READING THE CHAIN…" with no node at all).
   *  A failure resolving after the room was left files nothing: the store's
   *  gate drops it, as it drops a late reply (faucetDish.ts, openFaucetRoom;
   *  #245 review, round 20). */
  const poll = (roomId: string): void => {
    const { seq, sent } = deps.request('status');
    sent.catch((e: unknown) => failFaucetRequest(roomId, 'status', seq, e));
  };

  /** ⛓️ The network the screen is for, with `st` on file. A status's network
   *  counts only when the fingerprint resolved the same row (or none was
   *  read); a genesis mismatch or a different id leaves it unknown. Before
   *  the first status the fingerprint's network is used, and while neither
   *  has been read the slot is not drawn (`known` false). Read again at
   *  every draw and every GIVE or COPY, since the fingerprint can change
   *  while the screen is open. */
  const dishNet = (st: ReturnType<typeof latestFaucetStatus>): { net: ChiaNetwork | null; known: boolean } => {
    const fpNet = deps.chiaNet();
    const net = st
      ? (st.net && (fpNet === undefined || fpNet?.id === st.net.id) ? st.net : null)
      : (fpNet ?? null);
    return { net, known: st !== null || fpNet !== undefined };
  };
  /** ⛓️ The fingerprint's lane while Chia is off, else null. Read again at
   *  every draw and every TAKE, GIVE or COPY, like the network. */
  const laneOff = (): ChiaLane | null => {
    const lane = deps.chiaLane?.();
    return lane?.off ? lane : null;
  };
  /** The fingerprint's network and lane as the last draw saw them, so
   *  `update` redraws when either changes without a new status. */
  const fpNetKey = (): string => {
    const fpNet = deps.chiaNet();
    const net = fpNet === undefined ? '-' : fpNet === null ? '?' : fpNet.id;
    const lane = laneOff();
    return lane ? `${net}|off:${lane.source ?? '?'}:${lane.setting ?? '-'}:${lane.damaged ? 'damaged' : ''}:${lane.stuck ? 'stuck' : ''}` : net;
  };
  let drawnFor = '';

  const render = (): void => {
    if (!panel) return;
    const roomId = deps.roomId();
    const st = latestFaucetStatus(roomId);
    const err = latestFaucetError(roomId);
    const pending = faucetPending(roomId);
    const level = jarLevel(st);
    const btn = (id: string, label: string, disabled = false): string => `
      <button id="${id}" ${disabled ? 'disabled' : ''} style="
        flex:1; padding: 8px 6px;
        background: rgba(212, 168, 75, ${disabled ? '0.04' : '0.10'});
        border: 1px solid rgba(212, 168, 75, ${disabled ? '0.18' : '0.45'});
        border-radius: 6px; color: ${disabled ? CH_DIM : CH_GOLD_BRIGHT};
        font-family: inherit; font-size: 10px; font-weight: 800; letter-spacing: 1px;
        cursor: ${disabled ? 'not-allowed' : 'pointer'};
      ">${label}</button>`;
    const row = (k: string, v: string): string => `
      <div style="display:flex; justify-content:space-between; font-size:10px; padding:2px 0; gap:10px;">
        <span style="color:${CH_DIM};">${k}</span><span style="color:${CH_GOLD}; text-align:right;">${v}</span>
      </div>`;
    // ⛓️ The wallet's figures show here only from a status that read them
    // itself. Off a test network the node leaves the wallet unread for the
    // dish's polls (`walletSkipped`), and the figures the store keeps then
    // are the Bank's last read, not this status's.
    const wallet = st && !st.walletSkipped ? st.walletMojos : null;
    // The balance line shows what the wallet owns, and what of it an earlier
    // spend still holds. 💸 GIVE goes by the largest gift the node can pay
    // NOW, its fees taken off.
    const spendable = wallet === null ? null : (st?.walletSpendableMojos ?? wallet);
    const reach = wallet === null ? null : (st?.walletGiveMojos ?? spendable);
    const confirming = wallet !== null && spendable !== null && spendable < wallet ? wallet - spendable : 0n;
    // ⛓️ The network: the ticker, and whether the slot shows at all.
    drawnFor = fpNetKey();
    const { net, known: netKnown } = dishNet(st);
    const ticker = net?.ticker ?? null;
    const slotOpen = net?.test === true;
    // The jar's address is shown, put in a QR code or copied only when it is
    // an address on that network.
    const payIn = !!st && slotOpen && isAddressOn(net, st.address);
    // 🛑 TAKE A MOJO pays into the SSF wallet, which the node refuses off a
    // test network (stage 4 design §4.5 (4)): the button shows on a test
    // network, and before the network is read, as it always did.
    const takeOpen = !netKnown || slotOpen;
    const canTake = takeOpen && !!st?.canClaim && pending === null;
    // GIVE pays the jar's address, so it needs the same address check as the
    // pay-in line, the QR and COPY.
    const canGive = (mojos: number): boolean => payIn && !!st?.canGive && reach !== null && reach >= BigInt(mojos) && pending === null;
    // A push the gateway never answered: the node keeps the spend's coins
    // parked and the action pending until the chain or the mempool settles it,
    // and the screen says so instead of reading a refusal (#245 review, round 14).
    const unanswered = faucetPendingUnanswered(roomId);
    const unansweredLine = (what: string): string =>
      `the gateway did not answer the push (${escapeHtml(unanswered ?? '')}); ${what} may still land with the next block, and the dish keeps this until the chain or the mempool settles it`;
    const pendingLine = pending === 'claim'
      ? `TAKING… ${unanswered !== null ? unansweredLine('the mojo') : 'the mojo lands when the next block confirms it (about a minute)'}`
      : pending === 'give'
        ? `GIVING… ${unanswered !== null ? unansweredLine('your gift') : 'your gift lands when the next block confirms it (about a minute)'}`
        : '';
    // The screen while there is no dish to show: why, in place of all of it.
    const notice = (title: string, id: string, why: string, sent = ''): string => `
      <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
        <span style="font-size:12px; font-weight:800; color:${CH_GOLD_BRIGHT}; letter-spacing:1px;">🥣 FAUCET DISH</span>
        <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
      </div>
      <div style="font-size:11px; font-weight:800; color:${CH_GOLD_BRIGHT}; letter-spacing:1px;">${title}</div>
      ${sent ? `<div style="font-size:9.5px; color:${CH_PINK};">${sent}</div>` : ''}
      <div id="${id}" style="font-size:9.5px; color:${CH_GOLD}; line-height:1.5;">
        ${escapeHtml(why)}
      </div>
      <div style="font-size:9px; color:#33404E; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">
        SSF FAUCET DISH v2 · a keyless Chia coin per room${net ? ` · ${escapeHtml(net.name)}` : ''}
      </div>
    `;
    const off = laneOff();
    if (off) {
      // ⛓️ Chia is off: the node refuses every request, saying so, so its
      // error line would only repeat this one. A spend sent before the off
      // may still land, but the dish cannot read it until Chia is back on.
      const back = chiaBackOn(off);
      const offPending = pending === 'claim'
        ? 'TAKING… sent before Chia went off: the mojo may still land on the chain, but the dish cannot see it while Chia is off.'
        : pending === 'give'
          ? 'GIVING… sent before Chia went off: your gift may still land on the chain, but the dish cannot see it while Chia is off.'
          : '';
      panel.innerHTML = notice('CHIA IS OFF', 'faucet-chia-off', `${chiaOffWhy(off)}, so the dish reads nothing from the chain, and takes and gives nothing.${back ? ` ${back}` : ''}`, offPending);
      return;
    }
    if (st && slotOpen && st.fee <= 0) {
      // 💸 A node older than the fee: its jar can only take, never give.
      panel.innerHTML = notice('UPDATE STAR STATION', 'faucet-older-node', olderDishText(net));
      return;
    }
    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
        <span style="font-size:12px; font-weight:800; color:${CH_GOLD_BRIGHT}; letter-spacing:1px;">🥣 FAUCET DISH</span>
        <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
      </div>
      <div style="font-size:11px; font-weight:800; color:${CH_GOLD_BRIGHT}; letter-spacing:1px;">${st && st.coins <= 0 && !slotOpen ? 'THE JAR IS EMPTY' : dishLine(st)}</div>
      ${pendingLine ? `<div style="font-size:9.5px; color:${CH_PINK};">${pendingLine}</div>` : ''}
      ${err ? `<div style="font-size:9.5px; color:#FF8A80;">⚠ ${escapeHtml(err)}</div>` : ''}
      <div style="border:1px solid rgba(212,168,75,0.18); border-radius:6px; padding:10px 12px; background:rgba(10,16,24,0.6);">
        <div style="font-size:10px; color:${CH_PINK}; letter-spacing:2px; margin-bottom:6px;">THE JAR</div>
        <div style="height:8px; border:1px solid rgba(212,168,75,0.35); border-radius:4px; overflow:hidden; margin-bottom:6px;">
          <div style="height:100%; width:${Math.round(level * 100)}%; background:${CH_GOLD};"></div>
        </div>
        ${st ? row('IN THE JAR', st.partial ? `${formatMojos(st.totalMojos, ticker)}+ (listing cut short; the jar holds more)` : formatMojos(st.totalMojos, ticker)) : ''}
        ${st && st.fee > 0 ? row('GIFTS LEFT', `about ${grouped(giftsLeft(st))}${st.partial ? '+' : ''}`) : ''}
        ${st ? row('GIFT SLOTS (COINS)', st.partial ? `${st.coins}+ (listing cut short; the jar holds more)` : String(st.coins)) : ''}
        ${st ? row('EACH GIFT', `${formatMojos(st.gift, ticker)} · one per coin every ${st.gap} blocks`) : ''}
        ${st && st.fee > 0 ? row('FEE PER GIFT', `${formatMojos(st.fee, ticker)} · the jar pays it to the farmers`) : ''}
        ${st ? row('CHAIN HEIGHT', String(st.peak)) : row('CHAIN', 'reading…')}
      </div>
      <div>
        <div style="font-size:10px; color:${CH_GOLD}; letter-spacing:2px; margin-bottom:6px;">THE DISH</div>
        ${takeOpen ? `<div style="display:flex; gap:8px;">${btn('faucet-take', st && st.ready > 0 ? 'TAKE A MOJO' : 'NOTHING TO TAKE YET', !canTake)}</div>` : ''}
        <div ${takeOpen ? '' : 'id="faucet-no-take" '}style="font-size:9px; color:${CH_DIM}; margin-top:${takeOpen ? 5 : 0}px; line-height:1.5;">
          ${!takeOpen
            ? (net ? `On ${escapeHtml(net.name)} the dish gives no mojo to your wallet.` : 'The dish gives no mojo on a Chia network this page does not know.')
            : st?.note ? escapeHtml(st.note) : 'For players whose wallet is empty: the node claims it for you, keyless, and you pay nothing.'}
          ${wallet !== null ? `<br>Your wallet: ${formatMojos(wallet, ticker)}${st?.walletPartial ? '+ (listing cut short; it holds more)' : ''}${confirming > 0n ? ` (${formatMojos(confirming, ticker)} still confirming a spend)` : ''}.` : ''}
        </div>
      </div>
      ${!netKnown ? '' : slotOpen && net ? `<div>
        <div style="font-size:10px; color:${CH_GOLD}; letter-spacing:2px; margin-bottom:6px;">THE SLOT — GIVE</div>
        <div style="display:flex; gap:8px;">
          ${FAUCET_GIVE_AMOUNTS.map((g, i) => btn(`faucet-give-${i}`, g.label(net.ticker), !canGive(g.mojos))).join('')}
        </div>
        ${st && st.giveFee > 0 ? `<div id="faucet-give-fee" style="font-size:9px; color:${CH_DIM}; margin-top:5px; line-height:1.5;">
          A gift also pays the farmers ${formatMojos(st.giveFee, net.ticker)} from your wallet, for each of its coins it is made of.
        </div>` : ''}
        ${st && !payIn ? `<div id="faucet-bad-address" style="font-size:9px; color:${CH_DIM}; margin-top:5px; line-height:1.5;">
          The node sent a jar address that is not on ${escapeHtml(net.name)}, so the dish shows no address.
        </div>` : `<div style="font-size:9px; color:${CH_DIM}; margin-top:5px; line-height:1.5;">
          Or pay into the jar from any Chia wallet (${escapeHtml(net.name)}): scan the code or copy the address.${st && st.fee > 0 ? ` One payment is enough, from ${formatMojos(st.gift + st.fee, net.ticker)} up: the jar makes more slots of it as gifts are taken.` : ''}
        </div>
        ${st && payIn ? `<div style="display:flex; justify-content:center; margin-top:6px;">${qrSvg(st.address, { module: 2, dark: '#040816', light: CH_GOLD, label: `QR code of the jar's ${net.name} address` })}</div>` : ''}
        <div style="display:flex; gap:8px; align-items:center; margin-top:4px;">
          <code id="faucet-address" style="flex:1; font-size:8.5px; color:${CH_GOLD}; word-break:break-all; user-select:all;">${st && payIn ? escapeHtml(st.address) : '…'}</code>
          ${btn('faucet-copy', copied ? 'COPIED' : 'COPY', !payIn)}
        </div>`}
      </div>` : `<div>
        <div style="font-size:10px; color:${CH_GOLD}; letter-spacing:2px; margin-bottom:6px;">THE SLOT</div>
        <div id="faucet-no-slot" style="font-size:9px; color:${CH_DIM}; line-height:1.5;">
          ${net ? `On ${escapeHtml(net.name)} the dish takes no gifts.` : 'Your node runs on a Chia network this page does not know, so the dish shows no address.'}
        </div>
      </div>`}
      <div style="font-size:9px; color:#33404E; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">
        SSF FAUCET DISH v2 · a keyless Chia coin per room · one gift per coin per ${st?.gap ?? 32} blocks${net ? ` · ${escapeHtml(net.name)}` : ''}
      </div>
    `;
    // A TAKE or GIVE is pending from the click until a status shows it landed
    // (or the node refuses). A request that never reaches the node rejects,
    // and the pending state goes with it: otherwise TAKING…/GIVING… would show
    // for the whole timeout after a disconnect (#245 review, round 3).
    const send = (op: FaucetOp, amount?: number): void => {
      // The request's seq is allotted before anything is written, and the
      // action is marked pending under it here, before any reply can arrive:
      // only the reply echoing it (or the failure of this very request) sets
      // its floor, settles or refuses it (#245 review, round 14).
      const { seq, sent } = deps.request(op, amount);
      markFaucetPending(roomId, op, seq);
      // The failure of a request that never left drops the pending action (no
      // spend was made); one resolving after the room was left is dropped by
      // the store's gate instead, so nothing here can revive a departed
      // room's state (round 20).
      sent.then(
        () => window.setTimeout(() => poll(roomId), 2_000),
        (e: unknown) => failFaucetRequest(roomId, op, seq, e),
      );
    };
    // TAKE checks the network again at the click, as GIVE does: the
    // fingerprint may have moved off a test network since this draw.
    panel.querySelector<HTMLButtonElement>('#faucet-take')?.addEventListener('click', () => {
      if (laneOff() || dishNet(latestFaucetStatus(roomId)).net?.test !== true) {
        render();
        return;
      }
      send('claim');
    });
    // GIVE and COPY check the network and the jar's address again at the
    // click: the fingerprint may have moved off a test network since this draw.
    const payInNow = (): ReturnType<typeof latestFaucetStatus> => {
      // ⛓️ And Chia: it may have gone off since this draw.
      if (laneOff()) return null;
      const cur = latestFaucetStatus(roomId);
      const curNet = dishNet(cur).net;
      return cur && curNet?.test === true && isAddressOn(curNet, cur.address) ? cur : null;
    };
    FAUCET_GIVE_AMOUNTS.forEach((g, i) => {
      panel?.querySelector<HTMLButtonElement>(`#faucet-give-${i}`)?.addEventListener('click', () => {
        if (!payInNow()) {
          render();
          return;
        }
        send('give', g.mojos);
      });
    });
    panel.querySelector<HTMLButtonElement>('#faucet-copy')?.addEventListener('click', () => {
      const cur = payInNow();
      if (!cur) {
        render();
        return;
      }
      void navigator.clipboard?.writeText(cur.address).then(() => {
        copied = true;
        render();
        window.setTimeout(() => { copied = false; render(); }, 1_500);
      });
    });
  };

  return {
    mount(host: HTMLElement): void {
      panel = document.createElement('div');
      panel.id = 'device-faucet-dish-pane';
      panel.style.cssText = `
        position: absolute; top: 46%; left: 50%; transform: translate(-50%, -50%);
        width: 380px; max-height: 90vh; overflow-y: auto;
        background: rgba(4, 8, 22, 0.94); border: 1px solid rgba(212, 168, 75, 0.28);
        border-radius: 12px; box-shadow: 0 12px 64px rgba(0,0,0,0.9);
        padding: 18px; display: flex; flex-direction: column; gap: 12px;
        color: ${CH_GOLD}; font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        box-sizing: border-box; pointer-events: auto;
      `;
      panel.addEventListener('click', (e) => e.stopPropagation());
      host.appendChild(panel);
      unsubscribe = subscribeFaucet(() => render());
      render();
      poll(deps.roomId());
      pollTimer = window.setInterval(() => poll(deps.roomId()), FAUCET_SCREEN_POLL_MS);
    },
    unmount(): void {
      if (pollTimer !== null) window.clearInterval(pollTimer);
      pollTimer = null;
      unsubscribe?.();
      unsubscribe = null;
      panel?.remove();
      panel = null;
    },
    // Observer-driven, except for the node's network and lane: a fingerprint
    // that moves to another network, or says Chia went off, redraws the
    // screen at once, so no GIVE, QR code or address of the old one stays up.
    update(): void {
      if (panel && fpNetKey() !== drawnFor) render();
    },
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── 🤖 #77C s3: ROBOT DOCK — program the dock's robot (routine console) ───────

export interface RobotDockUIDeps {
  /** Charging-dock item id, which is that of the robot that came with it too. */
  itemId: string;
  /** 🔌 How many robots the line has the floor for here, 🔧 and has it that for so many more? */
  roomInLine?: () => number;
  lineTakes?: (more: number) => boolean;
  /** Owner gate — only the room owner may program the robot. */
  canEdit: () => boolean;
  /** 🔧 The modules this room's robots could take apart: none for anyone but
   *  its deed holder, whatever the owner gate says. */
  modulesToTakeApart?: () => DisassemblyCandidate[];
  /** 🔧 Put them to one. Why they can't be, or null. */
  takeApart?: (roomId: string) => string | null;
  /** 🧬 Put them to building a clone vat or a quad vat in the room, if they can. Why not, or null. */
  buildVat?: (quad: boolean) => string | null;
  /** 📦 What a loader robot of this room works with. */
  loads?: () => Omit<LoaderConsole, 'parked'>;
}

/** 🏗️⛏️ How often an open screen redraws how far the robots' work is. */
const BUILDS_REDRAW_MS = 5_000;

/** HTML-attribute escape for owner-authored 'say' text (rendered in the editor
 *  on every client's owner view — never trust the value even from a peer). */
function escAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * The charging dock's focused UI (#77C s3/s4): 🔌 pick one of the robots that
 * share the dock (dockCrewPanel.ts), 🔧 have the dock build one of the room's
 * materials (dockBuildPanel.ts), and choose its ROUTINE from a
 * short menu — Serve drinks / Table croupier / Idle at dock / Construction /
 * Mining / Loader / Custom script — and, for a custom routine, edit a bounded step list
 * (go-to / say / wait) the robot loops. Written to the synced `robot` map
 * (owner-only) so every client runs this dock's robot the same way.
 */
export function createRobotDockUI(deps: RobotDockUIDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  /** 🔌 The robot that this is about, of those that share the dock. */
  let robot = robotsAtDock(deps.itemId)[0] ?? deps.itemId;
  let unsubscribe: (() => void) | null = null;
  /** 🚀 A refused routine switch says why here, until the next change. */
  let flash: string | null = null;
  /** 📈 What came of a repair, until the next press. */
  let praise = '';
  /** 🚀 Whether the last render drew this dock as a running route's captain
   *  (the ship map re-renders the console only when that flips, so a script
   *  edit in progress is not redrawn under the owner's cursor). */
  let drawnCaptain = false;
  /** 🏗️⛏️ Redraws how far the robots' work is as its clock runs. */
  let redraw: ReturnType<typeof setInterval> | null = null;
  /** 🔧 The module whose TAKE APART was pressed once: the next press does it. */
  let pressedOnce: string | null = null;
  /** 🔌 …and the robot whose SEND AWAY, 🔧 TAKE APART or CANCEL was. */
  let awayOnce: string | null = null;
  const workTitle = (text: string): string =>
    `<div style="font-size:10px; color:${CH_DIM}; letter-spacing:1.5px; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">${text}</div>`;
  /** 🏗️ The Construction routine's part: what the room's robots are at, what
   *  they could take apart, and 🧬 a clone vat that they could build, one at a
   *  time. */
  const buildHtml = (parked: boolean): string => {
    const room = readRoomBuilds();
    return workTitle('WORK ON MODULES') + robotBuildHtml(room.builds, robot, parked)
      + takeApartHtml(room, deps.modulesToTakeApart?.() ?? [], pressedOnce)
      + (deps.buildVat && deps.canEdit() && !room.builds.some(isVatBuild) ? vatOfferHtml(room) : '');
  };
  /** ⛏️ The Mining routine's part. A robot set to anything else has it for as
   *  long as there is ore in its hopper. */
  const digHtml = (cfg: RobotConfig | null): string => {
    const now = Date.now();
    const mines = cfg?.routine === 'dig';
    const digger = diggerAt(robot, now);
    const hopper = digger?.ore ?? noOre();
    if (!mines && oreTotal(hopper) === 0) return '';
    const full = fullAt(robot, now);
    const till = (at: number | undefined): number | undefined => (at === undefined ? undefined : at - now);
    return workTitle('MINING') + digConsoleHtml({
      mines, parked: cfg?.parked === true, ore: cfg?.ore, doing: digger?.doing ?? 'idle', site: digger?.site, hopper, pack: readPack(), owner: deps.canEdit(),
      at: digger?.seam === undefined ? undefined : seamOn(rockDay(now), digger.seam), fullIn: till(full.hopper), ship: shipLoad(now), ladenIn: till(full.ship),
    });
  };
  /** 🔧 What the dock builds, and could. */
  const makingHtml = (): string => {
    const [now, here, owner] = [Date.now(), robotsAtDock(deps.itemId), deps.canEdit()];
    const building = here.flatMap((id, i) => {
      const made = madeOf(id);
      if (!made || made.done) return [];
      const ms = Math.max(0, readyAt(made) - now);
      return [{ id, number: i + 1, ms, part: Math.min(1, Math.max(0, 1 - ms / laborMsFor(made.hours))) }];
    }).sort((a, b) => a.ms - b.ms);
    const broken = here.flatMap((id, i) => {
      const made = madeOf(id);
      return made && isBroken(made) ? [{ id, number: i + 1, took: made.took }] : [];
    });
    return dockBuildHtml({
      building, broken, level: skillLevel('assembly'), tools: toolsHere(), spare: readRoomBuilds(now).spare, owner, pressedOnce: awayOnce,
      full: here.length >= MAX_AT_DOCK, fits: deps.lineTakes?.(building.length + 1) ?? true,
    }, escAttr);
  };
  const workHtml = (): string => {
    if (isBeingBuilt(robot)) return '';
    const cfg = readRobotConfig(robot);
    const loads = cfg?.routine === 'load' ? deps.loads?.() : undefined;
    return (cfg?.routine === 'build' ? buildHtml(cfg.parked === true) : '') + (loads ? workTitle('LOADING FERRIES') + loaderConsoleHtml({ ...loads, parked: cfg?.parked === true }) : '') + digHtml(cfg);
  };
  /** The parts that go on with no doc write. Drawn over only when they say
   *  something new, so that no button is swapped out under the pointer for the
   *  same one. */
  const live = [{ at: '[data-making]', html: makingHtml, drawn: '' }, { at: '[data-work]', html: workHtml, drawn: '' }];
  const redrawWork = (): void => {
    for (const part of live) {
      const el = panel?.querySelector<HTMLElement>(part.at);
      const html = el ? part.html() : '';
      if (!el || html === part.drawn) continue;
      el.innerHTML = part.drawn = html;
      el.style.display = html ? 'flex' : 'none';
    }
  };
  const pressTakeApart = (roomId: string): void => {
    const again = pressedOnce === roomId;
    pressedOnce = again ? null : roomId;
    const refusal = again ? deps.takeApart?.(roomId) : null;
    flash = refusal ? `That module can't be taken apart: ${refusal}` : null;
    render();
  };

  const pressBuildVat = (quad: boolean): void => {
    const refusal = deps.buildVat?.(quad);
    flash = refusal ? `A ${quad ? 'quad' : 'clone'} vat can't be built: ${refusal}` : null;
    render();
  };

  /** 🔌 The robots that charge here. */
  const crewHtml = (here: readonly string[], owner: boolean): string => {
    const about = (id: string): DockCrew['robots'][number] => {
      const [cfg, made] = [readRobotConfig(id), madeOf(id)];
      return {
        id, does: `${made && isBroken(made) ? '⚠️ ' : isBeingBuilt(id) ? '🔧 ' : cfg?.parked ? '⏸ ' : ''}${ROUTINE_LABELS[cfg?.routine ?? 'serve']}`,
        ...(made && { made: { by: made.by.name, took: made.took, ready: made.done === true && !made.broken } }),
      };
    };
    return dockCrewHtml({
      robots: here.map(about), picked: robot,
      others: docksHere().filter(({ id }) => id !== deps.itemId)
        .map((dock) => ({ ...dock, robots: dock.robots.length, ready: dock.robots.filter((id) => !isBeingBuilt(id)).length })),
      room: deps.roomInLine?.() ?? here.length, owner, pressedOnce: awayOnce,
    }, escAttr);
  };
  const pickRobot = (id: string): void => {
    [robot, flash, pressedOnce, awayOnce] = [id, null, null, null];
    render();
  };
  /** A robot sent on takes its job along, and the next one here is up. */
  const moveTo = (dockId: string): void => {
    if (deps.canEdit() && !moveRobot(robot, dockId)) flash = 'That dock has all the robots that it takes';
    render();
  };
  const bringAll = (): void => {
    if (deps.canEdit()) for (const id of docksHere().flatMap((dock) => (dock.id === deps.itemId ? [] : dock.robots))) moveRobot(id, deps.itemId);
    render();
  };
  const sendAway = (id: string): void => {
    const again = awayOnce === id;
    awayOnce = again ? null : id;
    flash = !again ? null
      : routeCaptainDockId(readShipRoute()) === id ? CAPTAIN_LOCK_REFUSAL
        : oreTotal(diggerAt(id)?.ore ?? noOre()) > 0 ? 'There is ore in its hopper: take that out first' : null;
    if (again && !flash && deps.canEdit()) takeRobotApart(id);
    render();
  };
  /** 🔧 The one that was begun last is the one to pick a job for. */
  const buildRobot = (): void => {
    const refusal = deps.canEdit() ? startRobot(deps.itemId, { key: getIdentityPub(), name: getPlayerName() }, { ...ROBOT, ...begun(ROBOT, toolsHere()) }) : null;
    if (refusal) flash = `A robot can't be built: ${refusal}`;
    else [robot, flash, awayOnce] = [robotsAtDock(deps.itemId).at(-1) ?? robot, null, null];
    render();
  };

  /** 📈 Repair one that came out broken: the player learns from it as from one that they made of so much. */
  const repair = (id: string): void => {
    const [made, level] = [madeOf(id), skillLevel('assembly')];
    if (!made || !isBroken(made) || !(deps.canEdit() || level >= ROBOT.level)) return render();
    const needs = repairOf(made.took, ROBOT.level, level);
    const refusal = roomStateHere() ? repairRobot(id, needs) : 'this room is still coming in';
    if (refusal) flash = `It can't be repaired: ${refusal}`;
    else {
      const better = learn('assembly', piecesIn(needs), ROBOT.teaches);
      [flash, praise] = [null, `✅ It is whole again.${better === null ? '' : ` ${skillLine('assembly', better)}`}`];
    }
    render();
  };

  /** Asked again at each press: the right to program this robot may have gone
   *  since the screen was drawn. */
  const write = (config: RobotConfig): void => {
    if (deps.canEdit()) writeRobotConfig(robot, config);
    else render();
  };
  const digFor = (ore: DugKind | ''): void => {
    const { ore: _, ...config } = readRobotConfig(robot) ?? { routine: 'dig' as const };
    write({ ...config, ...(ore && { ore }) });
  };
  const takeOre = async (kind: DugKind): Promise<void> => {
    const here = roomStateHere();
    const units = here ? await emptyHopper(robot, kind, deps.canEdit, digStayHere) : 0;
    flash = !here ? 'This room is still coming in: try again in a moment'
      : units === null ? 'Your pack cannot be saved in this browser, so the ore stays in the hopper' : null;
    render();
  };
  const writeScript = (routine: RobotRoutine, script: RobotStep[]): void => write({ ...readRobotConfig(robot), routine, script });
  const curScript = (): RobotStep[] => readRobotConfig(robot)?.script ?? [];

  const render = (): void => {
    if (!panel) return;
    const here = robotsAtDock(deps.itemId);
    if (!here.includes(robot) && here.length > 0) [robot, awayOnce] = [here[0], null];
    const cfg = readRobotConfig(robot);
    const current = cfg?.routine ?? 'serve';
    const owner = deps.canEdit();
    // 🚀 The captain's lock (design §2a): while a running route names this
    // dock as its robot captain, its routine can't change (and edit mode
    // won't remove the dock). Ship pilot itself is offered only aboard a
    // module that can fly.
    const captain = routeCaptainDockId(readShipRoute()) === robot;
    drawnCaptain = captain;
    const flightCapable = isShipReady();
    const routineBtn = (r: RobotRoutine): string => {
      const on = r === current;
      const usable = owner && (on || !captain);
      return `<button data-routine="${r}" ${usable ? '' : 'disabled'} style="
        display:flex; justify-content:space-between; align-items:center; gap:8px;
        padding:9px 12px; text-align:left;
        background:${on ? 'rgba(47,230,160,0.14)' : 'rgba(212,168,75,0.06)'};
        border:1px solid ${on ? '#2fe6a0' : 'rgba(212,168,75,0.35)'};
        border-radius:7px; color:${on ? '#2fe6a0' : CH_GOLD};
        font-family:inherit; font-size:11px; font-weight:800; letter-spacing:0.5px;
        cursor:${usable ? 'pointer' : 'default'}; opacity:${usable || on || !owner ? 1 : 0.45};
      "><span>${ROUTINE_LABELS[r]}</span><span>${on ? '● ON' : ''}</span></button>`;
    };
    const routines = ROBOT_ROUTINES.filter((r) => (
      r === 'pilot' ? pilotRoutineOffered({ flightCapable, current })
        : r === 'load' ? current === 'load' || (deps.loads?.().docks ?? 0) > 0 : r !== 'dig' || flightCapable || current === 'dig'));
    const pilotNote = captain
      ? `🚀 Captain of this ship&apos;s route: it walks to the helm and the berth door and announces each stop. Stop the route at the helm to change its routine or remove its dock. ⏸ STOP here only parks it on its dock: the ferry keeps its timetable.`
      : current === 'pilot'
        ? flightCapable
          ? '🚀 Ready to fly: name this robot the robot captain in the helm&apos;s ROUTE panel.'
          : '🚀 This module can&apos;t fly yet: mount a FUEL TANK, MAIN ENGINE and HELM CONSOLE, then name this robot captain at the helm.'
        : '';
    const note = (text: string, color: string): string =>
      (text ? `<div style="font-size:9.5px; line-height:1.45; color:${color}; letter-spacing:0.3px;">${text}</div>` : '');
    const inp = (idx: number, field: string, val: string, w: string, type = 'text'): string =>
      `<input data-idx="${idx}" data-f="${field}" type="${type}" value="${val}" ${owner ? '' : 'disabled'} style="
        width:${w}; background:rgba(0,0,0,0.35); border:1px solid rgba(212,168,75,0.3);
        border-radius:4px; color:${CH_GOLD_BRIGHT}; font-family:inherit; font-size:10px; padding:3px 5px;">`;
    const stepRow = (step: RobotStep, idx: number): string => {
      const del = owner
        ? `<button data-del="${idx}" title="Remove" style="margin-left:auto; background:none; border:none; color:#FF8A80; font-size:14px; cursor:pointer;">×</button>`
        : '';
      let body: string;
      if (step.kind === 'goto') {
        body = `🚶 GO TO ${inp(idx, 'x', String(step.x), '46px', 'number')} , ${inp(idx, 'z', String(step.z), '46px', 'number')}`;
      } else if (step.kind === 'say') {
        body = `💬 SAY ${inp(idx, 'text', escAttr(step.text), '150px')}`;
      } else {
        body = `⏱ WAIT ${inp(idx, 'secs', String(step.secs), '46px', 'number')} s`;
      }
      return `<div style="display:flex; align-items:center; gap:6px; font-size:10px; color:${CH_GOLD};">${body}${del}</div>`;
    };
    const script = curScript();
    // 🤖 STOP/START (owner request): a big toggle to park the robot on its dock.
    const parked = cfg?.parked === true;
    const parkBtn = `<button data-park="1" ${owner ? '' : 'disabled'} style="
      display:flex; justify-content:center; align-items:center;
      padding:10px 12px; width:100%;
      background:${parked ? 'rgba(47,230,160,0.16)' : 'rgba(255,138,80,0.12)'};
      border:1px solid ${parked ? '#2fe6a0' : '#ff8a50'};
      border-radius:7px; color:${parked ? '#2fe6a0' : '#ff8a50'};
      font-family:inherit; font-size:12px; font-weight:800; letter-spacing:0.5px;
      cursor:${owner ? 'pointer' : 'default'};
    ">${parked ? '▶ START · resume routine' : '⏸ STOP · park at dock'}</button>`;
    const addBtn = (kind: string, label: string): string =>
      `<button data-add="${kind}" style="flex:1; padding:6px; background:rgba(212,168,75,0.08); border:1px solid rgba(212,168,75,0.35); border-radius:6px; color:${CH_GOLD_BRIGHT}; font-family:inherit; font-size:10px; font-weight:800; cursor:pointer;">${label}</button>`;
    // 🔊 Robot VOICE — a LOCAL listener preference (this device's speakers),
    // so it sits OUTSIDE the owner gate: guests toggle their own. One fixed
    // style — see robotVoice.ts.
    const voiceOn = isRobotVoiceEnabled();
    const voiceBtn = `<button data-voice="1" style="
      display:flex; justify-content:space-between; align-items:center; gap:8px;
      padding:9px 12px; text-align:left;
      background:${voiceOn ? 'rgba(47,230,160,0.14)' : 'rgba(212,168,75,0.06)'};
      border:1px solid ${voiceOn ? '#2fe6a0' : 'rgba(212,168,75,0.35)'};
      border-radius:7px; color:${voiceOn ? '#2fe6a0' : CH_GOLD};
      font-family:inherit; font-size:11px; font-weight:800; letter-spacing:0.5px;
      cursor:pointer;
    "><span>${voiceOn ? '🔊 VOICE ON' : '🔇 VOICE OFF'}</span><span style="font-size:9px; color:rgba(212,168,75,0.5);">this device</span></button>`;
    const editor =
      current === 'custom'
        ? `
      <div style="font-size:10px; color:${CH_DIM}; letter-spacing:1.5px; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">SCRIPT — loops top to bottom</div>
      <div style="display:flex; flex-direction:column; gap:6px;">
        ${script.length ? script.map(stepRow).join('') : `<span style="font-size:10px; color:#4A5560;">No steps yet.${owner ? ' Add some below.' : ''}</span>`}
      </div>
      ${owner
          ? script.length < MAX_SCRIPT_STEPS
            ? `<div style="display:flex; gap:6px;">${addBtn('goto', '+ Go to')}${addBtn('say', '+ Say')}${addBtn('wait', '+ Wait')}</div>`
            : `<span style="font-size:9px; color:#4A5560;">Max ${MAX_SCRIPT_STEPS} steps.</span>`
          : ''}`
        : '';
    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
        <span style="font-size:12px; font-weight:800; color:${CH_GOLD_BRIGHT}; letter-spacing:1px;">🤖 ROBOT PROGRAM</span>
        <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
      </div>
      <div style="display:flex; flex-direction:column; gap:7px;">${crewHtml(here, owner)}</div>
      <div data-making style="display:none; flex-direction:column; gap:7px; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;"></div>
      ${note(flash ? `⚠ ${escAttr(flash)}.` : '', CH_PINK)}${note(praise, '#2fe6a0')}
      ${here.length === 0 ? '' : `${isBeingBuilt(robot) ? note(`🔧 This robot ${madeOf(robot)?.done ? 'has to be repaired first' : 'isn&apos;t ready yet'}.${owner ? ' Pick now what it does then.' : ''}`, '#2fe6a0') : parkBtn}
      ${note(pilotNote, '#2fe6a0')}
      <div data-work style="display:none; flex-direction:column; gap:6px;"></div>
      <div style="font-size:10px; color:${CH_DIM}; letter-spacing:1.5px;">ROUTINE</div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${routines.map(routineBtn).join('')}
      </div>
      <div style="font-size:10px; color:${CH_DIM}; letter-spacing:1.5px;">VOICE</div>
      ${voiceBtn}
      ${editor}`}
      <div style="font-size:9.5px; color:${owner ? CH_PINK : CH_DIM}; letter-spacing:0.5px;">
        ${!owner ? 'Only the room owner can program this robot.' : here.length === 0 ? ''
          : `Program this dock&apos;s robot${here.length > 1 ? 's, one at a time' : ''}. Custom = a step loop it walks and speaks.`}
      </div>
      <div style="font-size:9px; color:#33404E; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">
        SSF ROBOT CONSOLE v2 · robots can share a dock · syncs to everyone in the room
      </div>
    `;
    for (const part of live) part.drawn = '';
    redrawWork();
    // 🔊 VOICE toggles for EVERYONE (local speakers, not the synced config) —
    // wired before the owner gate below. Local change → re-render by hand
    // (the subscribeRobot observer only fires on doc writes).
    panel.querySelector<HTMLButtonElement>('[data-voice]')?.addEventListener('click', () => {
      setRobotVoiceEnabled(!isRobotVoiceEnabled());
      render();
    });
    if (!owner) return;
    // 🤖 STOP/START: toggle parked, preserving all else.
    panel.querySelector<HTMLButtonElement>('[data-park]')?.addEventListener('click', () => {
      const c = readRobotConfig(robot);
      write({ routine: 'serve', ...c, parked: !(c?.parked === true) });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-routine]').forEach((b) => {
      b.addEventListener('click', () => {
        // Keep any authored script, the parked state and the rest when
        // switching routines.
        const c = readRobotConfig(robot);
        const to = b.dataset.routine as RobotRoutine;
        // 🚀 Re-checked at the click: the route may have started since the
        // render ("Captain of this ship's route: stop the route first").
        const refused = consoleRoutineRefusal({
          route: readShipRoute(), dockId: robot, from: c?.routine ?? 'serve', to,
        });
        if (refused) {
          flash = refused;
          render();
          return;
        }
        flash = null;
        write({ ...c, routine: to });
      });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => {
      b.addEventListener('click', () => {
        const kind = b.dataset.add;
        const step: RobotStep =
          kind === 'goto'
            ? { kind: 'goto', x: 0, z: 0 }
            : kind === 'say'
              ? { kind: 'say', text: 'Hello!' }
              : { kind: 'wait', secs: 2 };
        writeScript('custom', [...curScript(), step].slice(0, MAX_SCRIPT_STEPS));
      });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.del);
        writeScript('custom', curScript().filter((_, n) => n !== i));
      });
    });
    panel.querySelectorAll<HTMLInputElement>('[data-idx]').forEach((el) => {
      el.addEventListener('change', () => {
        const i = Number(el.dataset.idx);
        const f = el.dataset.f!;
        const script2 = curScript().map((s, n) => {
          if (n !== i) return s;
          if (f === 'text') return { ...s, text: el.value };
          return { ...s, [f]: Number(el.value) };
        });
        writeScript('custom', script2 as RobotStep[]);
      });
    });
  };

  return {
    mount(host: HTMLElement): void {
      panel = document.createElement('div');
      panel.id = 'device-robotdock-pane';
      panel.style.cssText = `
        position: absolute; top: 46%; left: 50%; transform: translate(-50%, -50%);
        width: 340px; max-height: 90vh; overflow-y: auto;
        background: rgba(4, 8, 22, 0.94); border: 1px solid rgba(212, 168, 75, 0.28);
        border-radius: 12px; box-shadow: 0 12px 64px rgba(0,0,0,0.9);
        padding: 18px; display: flex; flex-direction: column; gap: 12px;
        color: ${CH_GOLD}; font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        box-sizing: border-box; pointer-events: auto;
      `;
      // What is redrawn on its own (redrawWork) is heard here.
      panel.addEventListener('click', (e) => {
        e.stopPropagation();
        const pressed = (e.target as HTMLElement).closest<HTMLElement>('[data-take-apart], [data-build-vat], [data-take-ore], [data-dig-ore], [data-pick-robot], [data-move-to], [data-bring-all], [data-send-away], [data-repair-robot], [data-build-robot], [data-cancel-robot]')?.dataset;
        if (pressed) praise = '';
        if (pressed?.takeApart) pressTakeApart(pressed.takeApart);
        else if (pressed?.buildVat) pressBuildVat(pressed.buildVat === 'quad');
        else if (pressed?.takeOre) void takeOre(pressed.takeOre as DugKind);
        else if (pressed?.digOre !== undefined) digFor(pressed.digOre as DugKind | '');
        else if (pressed?.pickRobot) pickRobot(pressed.pickRobot);
        else if (pressed?.moveTo) moveTo(pressed.moveTo);
        else if (pressed?.bringAll !== undefined) bringAll();
        else if (pressed?.sendAway !== undefined) sendAway(robot);
        else if (pressed?.cancelRobot) sendAway(pressed.cancelRobot);
        else if (pressed?.repairRobot) repair(pressed.repairRobot);
        else if (pressed?.buildRobot !== undefined) buildRobot();
      });
      host.appendChild(panel);
      // 🚀 The ship map too: a route starting or finishing locks or frees
      // a captain's console.
      const offRobot = subscribeRobot(() => render());
      const offShip = subscribeShip(() => {
        if ((routeCaptainDockId(readShipRoute()) === robot) !== drawnCaptain) render();
      });
      const offWork = [subscribeModuleBuilds(redrawWork), subscribeRobotDig(redrawWork), subscribePack(redrawWork)];
      unsubscribe = () => { for (const off of [offRobot, offShip, ...offWork]) off(); };
      // 🏗️ The work goes on with no doc write.
      redraw = setInterval(redrawWork, BUILDS_REDRAW_MS);
      render();
    },
    unmount(): void {
      unsubscribe?.();
      unsubscribe = null;
      if (redraw) clearInterval(redraw);
      redraw = null;
      flash = null;
      [pressedOnce, awayOnce] = [null, null];
      panel?.remove();
      panel = null;
    },
    update(): void {
      /* observer-driven; nothing per-frame */
    },
  };
}

// ── 🚏📋 DEPARTURES BOARD console (robot pilot routes, design §5a) ──────────

export interface DeparturesBoardUIDeps {
  /** The board's furniture item id — keys its setting (departuresDoc). */
  itemId: string;
  /** Owner gate — only the room owner changes what the board shows. */
  canEdit: () => boolean;
  /** Gate numbers the console offers: this room's gates and the station's. */
  gateChoices: () => number[];
  /** The gate an unset board shows (the room's one gate), or null (all). */
  defaultGate: () => number | null;
  /** Dims the in-world screen to "BOARD IN USE" while focused. */
  onEngagedChange?: (engaged: boolean) => void;
}

/**
 * The board's console (design §5a): what the board shows — ALL GATES (a
 * departures hall) or GATE N (a gate-side board, that gate's ferries) — and
 * the rows it shows now, live. An unset board shows the gate in its room when
 * there is exactly one, else all gates. The rows are the in-world screen's
 * (readDepartureBoard); ferries put them here from their riders' games.
 */
export function createDeparturesBoardUI(deps: DeparturesBoardUIDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let unsubscribe: (() => void) | null = null;
  let since = 0;

  const rowsHtml = (): string => {
    const view = readDepartureBoard(deps.itemId);
    if (!view) return `<span style="font-size:10px; color:${CH_DIM};">No departures news in this room.</span>`;
    if (view.rows.length === 0) {
      return `<span style="font-size:10px; color:${CH_DIM};">No ferries due${view.gate !== null ? ` at gate ${view.gate}` : ''}.</span>`;
    }
    const tone = (st: string) =>
      st === 'BOARDING' || st === 'ON TIME' || st.startsWith('LOADING') ? '#2fe6a0' : st === 'ROUTE BLOCKED' ? '#FF1744' : '#FFB300';
    return view.rows.map((r) => {
      const t = rowText(r);
      return `<div style="display:grid; grid-template-columns: 1.3fr 1.3fr 0.4fr 0.9fr; gap:4px; font-size:10px; align-items:baseline;">
        <span style="color:${CH_GOLD_BRIGHT};">${escAttr(t.ferry)}</span>
        <span style="color:${CH_GOLD};">${escAttr(t.place)}</span>
        <span style="color:#00E5FF;">G${escAttr(t.gate)}</span>
        <span style="color:${CH_GOLD};">${escAttr(t.time)}</span>
        <span style="grid-column: 1 / span 4; color:${tone(t.status)}; font-weight:800; letter-spacing:0.5px;">${escAttr(t.status)}${t.note ? ` <span style="font-weight:400; color:${CH_DIM};">· ${escAttr(t.note)}</span>` : ''}</span>
      </div>`;
    }).join('');
  };

  const render = (): void => {
    if (!panel) return;
    const owner = deps.canEdit();
    const setting = readBoardSetting(deps.itemId);
    const def = deps.defaultGate();
    const showing = setting ? ('gate' in setting ? setting.gate : null) : def;
    const choices = [...new Set([...deps.gateChoices(), ...(setting && 'gate' in setting ? [setting.gate] : [])])]
      .filter((g) => Number.isInteger(g) && g >= 1 && g <= 99)
      .sort((a, b) => a - b);
    const btn = (id: string, label: string, on: boolean): string => `<button data-show="${id}" ${owner ? '' : 'disabled'} style="
        padding:7px 10px; background:${on ? 'rgba(47,230,160,0.14)' : 'rgba(212,168,75,0.06)'};
        border:1px solid ${on ? '#2fe6a0' : 'rgba(212,168,75,0.35)'}; border-radius:7px;
        color:${on ? '#2fe6a0' : CH_GOLD}; font-family:inherit; font-size:10px; font-weight:800; letter-spacing:0.5px;
        cursor:${owner ? 'pointer' : 'default'};">${label}</button>`;
    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(212,168,75,0.18); padding-bottom:8px;">
        <span style="font-size:12px; font-weight:800; color:${CH_GOLD_BRIGHT}; letter-spacing:1px;">🚏 DEPARTURES BOARD</span>
        <span style="font-size:9px; color:rgba(212,168,75,0.5);">ESC / WASD / CLICK AWAY TO STEP BACK</span>
      </div>
      <div style="font-size:10px; color:${CH_DIM}; letter-spacing:1.5px;">SHOWS</div>
      <div style="display:flex; flex-wrap:wrap; gap:6px;">
        ${btn('all', 'ALL GATES', showing === null)}
        ${choices.map((g) => btn(String(g), `GATE ${g}`, showing === g)).join('')}
      </div>
      <div style="font-size:9.5px; line-height:1.45; color:${CH_DIM};">
        ${setting
          ? `Set to ${showing === null ? 'all gates' : `gate ${showing}`}.${owner ? ' <button data-show="default" style="background:none; border:none; color:#00E5FF; font-family:inherit; font-size:9.5px; cursor:pointer; padding:0;">Back to the default</button>' : ''}`
          : `Default: ${def !== null ? `gate ${def}, the one gate in this room` : 'all gates'}.`}
      </div>
      <div style="font-size:10px; color:${CH_DIM}; letter-spacing:1.5px;">NOW</div>
      <div data-rows style="display:flex; flex-direction:column; gap:8px;">${rowsHtml()}</div>
      <div style="font-size:9.5px; color:${owner ? CH_PINK : CH_DIM}; letter-spacing:0.5px;">
        ${owner ? 'Choose what this board shows: a departures hall, or one gate&apos;s ferries.' : 'Only the room owner can change what this board shows.'}
      </div>
      <div style="font-size:9px; color:#33404E; border-top:1px solid rgba(212,168,75,0.12); padding-top:8px;">
        SSF DEPARTURES v1 · ferries post their timetables here from riders&apos; games · other ferries as of their last news
      </div>
    `;
    if (!owner) return;
    panel.querySelectorAll<HTMLButtonElement>('[data-show]').forEach((b) => {
      b.addEventListener('click', () => {
        if (!deps.canEdit()) return;
        const v = b.dataset.show ?? '';
        if (v === 'default') writeBoardSetting(deps.itemId, null);
        else if (v === 'all') writeBoardSetting(deps.itemId, { all: true });
        else writeBoardSetting(deps.itemId, { gate: Number(v) });
      });
    });
  };

  return {
    mount(host: HTMLElement): void {
      panel = document.createElement('div');
      panel.id = 'device-departures-pane';
      panel.style.cssText = `
        position: absolute; top: 46%; left: 50%; transform: translate(-50%, -50%);
        width: 380px; max-height: 90vh; overflow-y: auto;
        background: rgba(4, 8, 22, 0.94); border: 1px solid rgba(212, 168, 75, 0.28);
        border-radius: 12px; box-shadow: 0 12px 64px rgba(0,0,0,0.9);
        padding: 18px; display: flex; flex-direction: column; gap: 12px;
        color: ${CH_GOLD}; font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
        box-sizing: border-box; pointer-events: auto;
      `;
      panel.addEventListener('click', (e) => e.stopPropagation());
      host.appendChild(panel);
      unsubscribe = subscribeDepartures(() => render());
      deps.onEngagedChange?.(true);
      render();
    },
    unmount(): void {
      unsubscribe?.();
      unsubscribe = null;
      deps.onEngagedChange?.(false);
      panel?.remove();
      panel = null;
    },
    update(dt: number): void {
      // The rows move with the clock: redraw them (not the buttons) each second.
      since += dt;
      if (since < 1 || !panel) return;
      since = 0;
      const rows = panel.querySelector<HTMLElement>('[data-rows]');
      if (rows) rows.innerHTML = rowsHtml();
    },
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// 🎰 Slot machine (#109)
// ══════════════════════════════════════════════════════════════════════════════

export interface SlotMachineUIDeps {
  itemId: string;
  isHouse: () => boolean;
  onDenominationChange?: (amount: number) => void;
  /** A word or two on the cabinet's sign (14 characters at most). */
  onMessage?: (message: string) => void;
  /** The same in a full sentence: why a pull didn't go through, and what
   *  would help. */
  onHint?: (text: string) => void;
  /** The lever was pulled (a click on it, or Space). */
  onPull?: () => void;
}

export type SlotMachineCabinetControl = 'denomination' | 'pull';

interface ActiveSlotMachineSession {
  selectDenomination(amount: number): void;
  pull(): void;
}

const activeSlotMachineSessions = new Map<string, ActiveSlotMachineSession>();

/** Route a focused cabinet mesh action into its headless play session. */
export function operateActiveSlotMachine(
  itemId: string,
  control: SlotMachineCabinetControl,
  value?: number,
): boolean {
  const session = activeSlotMachineSessions.get(itemId);
  if (!session) return false;
  if (control === 'denomination') {
    if (value === undefined) return false;
    session.selectDenomination(value);
  } else {
    session.pull();
  }
  return true;
}

interface PendingSlotPlay {
  docEpoch: number;
  machineId: string;
  playerId: string;
  requestId: string;
  seed: string;
  requestedAt: number;
  watchTimer: number;
  /** The machine has spun for this pull: only its operator can end it now. */
  taken: boolean;
  /** The pull's answer: the machine's settled state, or null when it was
   *  withdrawn unanswered. */
  onAnswer: (state: SlotMachineState | null) => void;
}

const pendingSlotPlays = new Map<string, PendingSlotPlay>();
/** Pulls withdrawn here, each with its seed: the operator may have taken one
 *  up just before, in an update still on its way here, and that spin can only
 *  finish with its own seed. */
const withdrawnSlotPlays = new Set<PendingSlotPlay>();
/** How long a withdrawn pull is kept: an operator takes a pull up within
 *  SLOT_REQUEST_TTL_MS, and waits half a minute for its seed. */
const WITHDRAWN_KEPT_MS = 2 * SLOT_REQUEST_TTL_MS;
/** How often a waiting pull is checked for somebody left to answer it. */
const SLOT_WAIT_CHECK_MS = 1_000;

function pendingSlotKey(machineId: string, playerId: string): string {
  return `${machineId}\0${playerId}`;
}

export function clearPendingSlotPlays(machineId: string): void {
  for (const plays of [pendingSlotPlays, withdrawnSlotPlays]) {
    for (const play of plays.values()) if (play.machineId === machineId) forgetSlotPlay(play);
  }
}

function forgetSlotPlay(play: PendingSlotPlay): void {
  window.clearInterval(play.watchTimer);
  const key = pendingSlotKey(play.machineId, play.playerId);
  if (pendingSlotPlays.get(key) === play) pendingSlotPlays.delete(key);
  withdrawnSlotPlays.delete(play);
}

/** Withdraw a pull no operator has taken up, as far as this page has heard.
 *  False when it has been taken up (its spin is on the machine), or isn't
 *  waiting any more. */
function withdrawSlotPlay(pending: PendingSlotPlay): boolean {
  const key = pendingSlotKey(pending.machineId, pending.playerId);
  if (pendingSlotPlays.get(key) !== pending) return false;
  const state = readSlotMachineState(pending.machineId);
  if (state?.phase === 'spinning' && state.requestId === pending.requestId) return false;
  clearSlotPlayRequest(pending.machineId, pending.playerId);
  forgetSlotPlay(pending);
  for (const old of withdrawnSlotPlays) {
    if (Date.now() - old.requestedAt > WITHDRAWN_KEPT_MS) forgetSlotPlay(old);
  }
  withdrawnSlotPlays.add(pending);
  return true;
}

/** Once a second while a pull waits: withdraw it when nobody is left to
 *  answer it, or when it has waited as long as an operator would take it. */
function watchPendingSlotPlay(pending: PendingSlotPlay): void {
  if (pending.docEpoch !== casinoDocEpoch()) {
    forgetSlotPlay(pending); // another room's doc: nothing here is this pull's
    return;
  }
  if (pending.taken
    || (Date.now() - pending.requestedAt < SLOT_REQUEST_TTL_MS
      && slotOperatorState(pending.machineId) !== 'away')) return;
  if (withdrawSlotPlay(pending)) pending.onAnswer(null);
}

/** Follow a pull, waiting or withdrawn: reveal its seed once the machine
 *  spins for it, and hand on how it ended. */
function revealPendingSlot(pending: PendingSlotPlay): void {
  if (pending.docEpoch !== casinoDocEpoch()) {
    forgetSlotPlay(pending);
    return;
  }
  const state = readSlotMachineState(pending.machineId);
  if (state?.phase === 'settled' && state.requestId === pending.requestId) {
    forgetSlotPlay(pending);
    pending.onAnswer(state);
    return;
  }
  if (pending.taken && state && state.requestId !== pending.requestId) {
    // The next round reached this page together with this one's end, which it
    // never saw by itself: the reels and the chips tell it, and this pull is
    // over.
    forgetSlotPlay(pending);
    return;
  }
  const houseCommit = state?.fairness?.commits?.[1];
  if (state?.phase !== 'spinning'
    || state.player !== pending.playerId
    || state.requestId !== pending.requestId
    || !houseCommit) return;
  pending.taken = true;

  const published = readSlotReveal(pending.machineId, pending.playerId);
  if (published?.requestId === pending.requestId
    && published.seed === pending.seed
    && published.houseCommit === houseCommit) {
    return;
  }

  writeSlotReveal(pending.machineId, pending.playerId, {
    requestId: pending.requestId,
    seed: pending.seed,
    houseCommit,
  });
}

subscribeCasino(() => {
  for (const plays of [pendingSlotPlays, withdrawnSlotPlays]) {
    for (const play of plays.values()) revealPendingSlot(play);
  }
});

/** Why the operator turned a pull down or called its spin off, for the player
 *  who pulled. None of these costs them a chip. */
const SLOT_FAILURE_HINT: Record<SlotFailure, string> = {
  'insufficient-player-funds': 'You no longer had the chips for that bet. Buy more at a cashier.',
  'insufficient-bankroll': 'The bank behind this machine ran short just as you pulled. No chips were taken.',
  'shared-funding-unavailable': 'This machine\'s shared bankroll is switched off. Its owner can pick another one in its ⚙️ settings.',
  'odds-changed': 'The odds changed just as you pulled. No chips were taken: check the paytable and pull again.',
  'request-expired': 'That pull waited too long, so it was called off. No chips were taken.',
  'reveal-timeout': 'The spin was called off because this page answered too late. Your chips are back.',
  'invalid-house-commit': 'The spin was called off. Your chips are back.',
};

/** Whether this page has told its player why their own machine never changes
 *  their chip count: once is enough. */
let ownMachineExplained = false;

export function createSlotMachineUI(
  deps: SlotMachineUIDeps,
  serviceMode = false,
): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let unsubscribe: (() => void) | null = null;
  let denom = 5;
  let flash = '';
  let paytableFingerprint = '';
  let paytableRtp = 0;
  let renderedPaytable = '';
  let renderedPaytableForHouse = false;
  const myId = getPlayerId();

  const fundingConfig = (): SlotFundingConfig => {
    const stored = readSlotFundingConfig(deps.itemId);
    if (stored) return stored;
    const roomOwner = readRoomOwner();
    return {
      mode: 'owner',
      ownerId: deps.isHouse() ? myId : roomOwner && roomOwner !== 'Local-Clone' ? roomOwner : myId,
    };
  };

  const shownPaytable = (): readonly SlotPayEntry[] =>
    readSlotOddsConfig(deps.itemId)?.paytable ?? DEFAULT_PAYTABLE;

  const clonePaytable = (paytable: readonly SlotPayEntry[]): SlotPayEntry[] =>
    paytable.map((entry) => ({
      ...entry,
      symbols: [...entry.symbols] as SlotPayEntry['symbols'],
    }));

  /** Chips the bankroll is short of before it takes `bet` from this player
   *  (null: from anyone playing with chips of their own). 0: it takes it. */
  const bankShortOf = (bet: number, playerId: string | null): number =>
    slotBankrollShortfall(deps.itemId, playerId, bet, fundingConfig(), slotReserve(bet, shownPaytable()));

  /** The highest bet button up to `limit` whose prizes the bankroll covers,
   *  or null when it covers none. */
  const coveredBet = (limit: number, playerId: string | null): number | null =>
    [...SLOT_BETS].reverse().find((bet) => bet <= limit && bankShortOf(bet, playerId) === 0) ?? null;

  const tell = (sign: string, hint: string): void => {
    deps.onMessage?.(sign);
    deps.onHint?.(hint);
  };

  const setBet = (amount: number): void => {
    denom = amount;
    deps.onDenominationChange?.(amount);
  };

  /** The bankroll can't cover `bet`: say how far it goes, and put the bet
   *  there. (Never spun by itself: the player pulls again, or doesn't.) */
  const tellBankShort = (bet: number): void => {
    const own = fundingConfig().mode === 'machine';
    const most = coveredBet(bet, myId);
    if (most !== null) {
      setBet(most);
      tell(`MAX BET ${most}`, `A bet of ${bet} could win ${maxSlotPayout(bet, shownPaytable())} chips, and ${
        own ? 'this machine\'s bank' : 'its owner'} can only cover bets up to ${most} right now.`);
      return;
    }
    const missing = bankShortOf(SLOT_BETS[0], myId);
    tell('HOUSE SHORT', !own
      ? `The owner needs ${missing} more chips to cover this machine's prizes. No chips were taken.`
      : deps.isHouse()
        ? `This machine's bank needs ${missing} more chips to cover its prizes. Add some in its ⚙️ settings.`
        : `This machine's bank needs ${missing} more chips to cover its prizes. Its owner can add them.`);
  };

  /** Nobody is there to spin the reels: say who would have to be, and with
   *  `pulled` that the pull which waited for them is off. */
  const tellUnattended = (pulled = false): void => {
    const config = fundingConfig();
    const off = pulled ? 'Your pull was called off. ' : '';
    if (!deps.isHouse()) {
      tell('OWNER AWAY', `${off}This machine only runs while its owner is here to run it.${
        pulled ? '' : ' No chips were taken.'}`);
    } else if (config.ownerId !== myId) {
      tell('NOT RUNNING', `${off}This machine plays with another player's chips, and they aren't running it. Press SOURCE in its ⚙️ settings to use yours.`);
    } else {
      tell('NOT RUNNING', `${off}Nobody is running this machine. Press RUN MANUAL CROUPIER in its ⚙️ settings.`);
    }
  };

  /** What keeps a pull from going through now, told to the player; true when
   *  something does. Asked in the order that saves them steps: no point in
   *  buying chips for a machine nobody runs. */
  const pullStopped = (): boolean => {
    const operator = slotOperatorState(deps.itemId);
    if (operator === 'unknown') {
      tell('RECONNECTING', 'This page is still catching up with the room. Pull again in a moment.');
      return true;
    }
    const config = readSlotFundingConfig(deps.itemId);
    if (!config) {
      tell('HOUSE SETUP', 'This machine isn\'t set up yet. Its owner has to sit down at it once.');
      return true;
    }
    if (config.mode === 'shared') {
      tell('SHARED OFF', SLOT_FAILURE_HINT['shared-funding-unavailable']);
      return true;
    }
    if (operator === 'away') {
      tellUnattended();
      return true;
    }
    if (operator === 'starting') {
      tell('STARTING', 'This machine is still starting up. Try again in a minute.');
      return true;
    }
    if (readSlotMachineState(deps.itemId)?.phase === 'spinning'
      || pendingSlotPlays.has(pendingSlotKey(deps.itemId, myId))) {
      deps.onMessage?.('BUSY'); // the reels are turning, or about to: no more to say
      return true;
    }
    if (bankShortOf(denom, myId) > 0) {
      tellBankShort(denom);
      return true;
    }
    const chips = readChips(myId);
    if (chips < denom) {
      tell('NO CHIPS', chips === 0
        ? 'You have no chips. Buy some at a cashier, then pull again.'
        : `This bet takes ${denom} chips and you have ${chips}. Pick a smaller bet, or buy more at a cashier.`);
      return true;
    }
    return false;
  };

  /** A pull's answer (PendingSlotPlay.onAnswer). The sign and the reels tell
   *  everyone how a spin ended (furniture.ts); this adds what only its player
   *  needs, while they are still at the cabinet. */
  const onAnswer = (state: SlotMachineState | null): void => {
    if (activeSlotMachineSessions.get(deps.itemId) !== cabinetSession) return;
    if (!state) {
      // (No word on chips: withdrawnSlotPlays.)
      if (slotOperatorState(deps.itemId) === 'away') tellUnattended(true);
      else tell('NO ANSWER', 'The machine didn\'t answer, so your pull was called off.');
      return;
    }
    if (state.failure) deps.onHint?.(SLOT_FAILURE_HINT[state.failure]);
    else if (!ownMachineExplained && state.funding?.mode === 'owner' && state.funding.ownerId === myId) {
      ownMachineExplained = true;
      deps.onHint?.('This machine plays with your own chips, so your chip count stays the same whether you win or lose.');
    }
  };

  const pullLever = async (): Promise<void> => {
    // ⚡ The last spin goes on without power; another one does not start.
    if (lowPower()) {
      tell('NO POWER', 'The slot machine has no power.');
      return;
    }
    deps.onPull?.();
    if (pullStopped()) return;
    const key = pendingSlotKey(deps.itemId, myId);
    const bet = denom;
    const seed = randomSlotSeed();
    const requestedAt = Date.now();
    const requestId = `${requestedAt.toString(36)}-${crypto.randomUUID()}`;
    const pending: PendingSlotPlay = {
      docEpoch: casinoDocEpoch(),
      machineId: deps.itemId,
      playerId: myId,
      requestId,
      seed,
      requestedAt,
      watchTimer: 0,
      taken: false,
      onAnswer,
    };
    pendingSlotPlays.set(key, pending);
    pending.watchTimer = window.setInterval(() => watchPendingSlotPlay(pending), SLOT_WAIT_CHECK_MS);
    try {
      const [playerCommit, paytableHash] = await Promise.all([
        commitSlotSeed(seed),
        hashSlotPaytable(shownPaytable()),
      ]);
      if (pendingSlotPlays.get(key) !== pending) return;
      writeSlotPlayRequest(deps.itemId, {
        requestId,
        player: myId,
        bet,
        requestedAt,
        playerCommit,
        paytableHash,
      });
      deps.onMessage?.('WAIT');
    } catch (error) {
      forgetSlotPlay(pending);
      tell('ERROR', 'That pull didn\'t go through. Try again.');
      throw error;
    }
  };

  const selectDenomination = (amount: number): void => {
    if (!SLOT_BETS.some((bet) => bet === amount)) return;
    // A bet the bankroll can't cover becomes the highest it can. One it can't
    // cover at any stake stays as picked: the pull says what is missing.
    const most = coveredBet(amount, myId);
    if (most !== null && most < amount) tellBankShort(amount);
    else setBet(amount);
  };

  /** The bet a player sits down to: 5, or 1 where only that is covered or
   *  within their chips. */
  const openingBet = (): number =>
    [5, 1].find((bet) => bankShortOf(bet, myId) === 0 && readChips(myId) >= bet) ?? 5;

  const cabinetSession: ActiveSlotMachineSession = {
    selectDenomination,
    pull(): void {
      pullLever().catch((err) => console.error('[slots] request failed:', err));
    },
  };

  const renderPaytable = (paytable: readonly SlotPayEntry[], house: boolean): void => {
    if (!panel) return;
    const rows = panel.querySelector<HTMLElement>('#sl-paytable');
    if (!rows) return;
    const fingerprint = JSON.stringify(paytable);
    if (fingerprint === renderedPaytable && house === renderedPaytableForHouse) return;
    renderedPaytable = fingerprint;
    renderedPaytableForHouse = house;
    rows.replaceChildren(...paytable.map((entry, index) => {
      const row = document.createElement('div');
      row.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;gap:4px;min-height:20px;';
      const label = document.createElement('span');
      label.textContent = entry.label;
      row.appendChild(label);
      if (house) {
        const controls = document.createElement('span');
        controls.style.cssText = 'display:flex;align-items:center;gap:4px;';
        const minus = document.createElement('button');
        minus.type = 'button';
        minus.dataset.slotPayIndex = String(index);
        minus.dataset.slotPayDelta = '-1';
        minus.textContent = '−';
        const value = document.createElement('b');
        value.textContent = `${entry.multiplier}×`;
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.dataset.slotPayIndex = String(index);
        plus.dataset.slotPayDelta = '1';
        plus.textContent = '+';
        for (const button of [minus, plus]) {
          button.style.cssText =
            `width:20px;height:20px;padding:0;background:rgba(212,168,75,.08);border:1px solid ${GT_DIM};color:${GT_GOLD};cursor:pointer;`;
        }
        controls.append(minus, value, plus);
        row.appendChild(controls);
      } else {
        const value = document.createElement('b');
        value.textContent = `${entry.multiplier}×`;
        row.appendChild(value);
      }
      return row;
    }));
  };

  const adjustPaytable = (index: number, delta: number): void => {
    if (!deps.isHouse() || !Number.isInteger(index) || !Number.isInteger(delta)) return;
    if (readSlotMachineState(deps.itemId)?.phase === 'spinning') {
      flash = 'ODDS ARE LOCKED DURING A SPIN';
      render();
      return;
    }
    const next = clonePaytable(shownPaytable());
    const entry = next[index];
    if (!entry) return;
    entry.multiplier = Math.max(0, Math.min(MAX_SLOT_MULTIPLIER, entry.multiplier + delta));
    const config = { paytable: next };
    if (!isSlotOddsConfig(config)) {
      flash = 'INVALID PAYTABLE';
      render();
      return;
    }
    writeSlotOddsConfig(deps.itemId, config);
  };

  const cycleFunding = (): void => {
    if (!deps.isHouse()) return;
    if (readSlotMachineState(deps.itemId)?.phase === 'spinning') {
      flash = 'FUNDING IS LOCKED DURING A SPIN';
      render();
      return;
    }
    const order: SlotFundingConfig['mode'][] = ['owner', 'machine'];
    const current = fundingConfig();
    const mode = order[(order.indexOf(current.mode) + 1) % order.length];
    writeSlotFundingConfig(deps.itemId, { mode, ownerId: myId });
  };

  const moveFunding = (direction: 'deposit' | 'withdraw'): void => {
    if (!deps.isHouse()) return;
    if (readSlotMachineState(deps.itemId)?.phase === 'spinning') {
      flash = 'BANKROLL TRANSFERS ARE LOCKED DURING A SPIN';
      render();
      return;
    }
    const ok = direction === 'deposit'
      ? depositSlotFunding(deps.itemId, myId, 100)
      : withdrawSlotFunding(deps.itemId, myId, 100);
    if (!ok) {
      // (A deposit is refused on a doc holding part of an update: casinoDoc
      // spendableChips.)
      flash = direction === 'deposit'
        ? (casinoWhole() ? 'DEPOSIT NEEDS 100 OWNER CHIPS' : RECONNECTING_NOTICE)
        : 'WITHDRAW NEEDS 100 BANKROLL CHIPS';
      render();
    }
  };

  const render = (): void => {
    if (!panel) return;
    const state = readSlotMachineState(deps.itemId);
    const paytable = shownPaytable();
    const fingerprint = JSON.stringify(paytable);
    if (fingerprint !== paytableFingerprint) {
      paytableFingerprint = fingerprint;
      paytableRtp = computeRTP(paytable);
    }
    panel.querySelector<HTMLElement>('#sl-rtp')!.textContent =
      `THEORETICAL RTP ${paytableRtp.toFixed(2)}%`;
    panel.querySelector<HTMLElement>('#sl-service-status')!.textContent = flash;
    const house = deps.isHouse();
    panel.querySelector<HTMLElement>('#sl-role')!.textContent = house
      ? 'YOU RUN THIS MACHINE'
      : 'THE OWNER SETS THIS MACHINE · ANYONE CAN LOOK';
    renderPaytable(paytable, house);
    const owner = panel.querySelector<HTMLElement>('#sl-owner');
    if (owner) owner.style.display = house ? 'flex' : 'none';
    if (house) {
      const manual = panel.querySelector<HTMLButtonElement>('#sl-manual-croupier');
      if (manual) {
        manual.style.display = canRunCroupier() ? 'none' : '';
        const operator = readSlotFundingConfig(deps.itemId)?.ownerId === myId;
        const running = isManualSlotMachineRunning(deps.itemId, myId);
        manual.disabled = !operator || (running && state?.phase === 'spinning');
        manual.textContent = !operator
          ? 'MANUAL CROUPIER · BANKROLL OWNER ONLY'
          : running
            ? 'STOP MANUAL CROUPIER'
            : 'RUN MANUAL CROUPIER';
      }
      const funding = fundingConfig();
      const modeLabel: Record<SlotFundingConfig['mode'], string> = {
        owner: 'OWNER WALLET',
        machine: 'THIS MACHINE',
        shared: 'SHARED MACHINES',
      };
      const mode = panel.querySelector<HTMLButtonElement>('#sl-funding-mode');
      if (mode) mode.textContent = `SOURCE · ${modeLabel[funding.mode]}`;
      const balance = panel.querySelector<HTMLElement>('#sl-funding-balance');
      if (balance) {
        balance.textContent =
          `AVAILABLE BANKROLL: ${readSlotFundingBalance(deps.itemId, funding)} CHIPS`;
      }
      const cover = panel.querySelector<HTMLElement>('#sl-funding-cover');
      if (cover) {
        // (An owner playing with their own chips needs no cover.)
        const bets = funding.mode === 'owner' ? 'GUEST BETS' : 'BETS';
        const most = coveredBet(MAX_SLOT_STAKE, null);
        cover.textContent = most !== null
          ? `COVERS ${bets} UP TO ${most}`
          : `COVERS NO ${bets} YET · ${bankShortOf(SLOT_BETS[0], null)} MORE CHIPS NEEDED`;
      }
      const transfer = funding.mode === 'machine';
      const deposit = panel.querySelector<HTMLButtonElement>('#sl-fund-deposit');
      const withdraw = panel.querySelector<HTMLButtonElement>('#sl-fund-withdraw');
      if (deposit) deposit.style.display = transfer ? '' : 'none';
      if (withdraw) withdraw.style.display = transfer ? '' : 'none';
    }
    flash = '';
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (serviceMode || event.repeat) return;
    const target = event.target;
    if (target instanceof Element
      && target.closest('button, input, textarea, select, a, [contenteditable="true"]')) return;
    const denominationByKey: Record<string, number> = {
      Digit1: 1, Numpad1: 1,
      Digit2: 5, Numpad2: 5,
      Digit3: 25, Numpad3: 25,
      Digit4: 100, Numpad4: 100,
    };
    const amount = denominationByKey[event.code];
    if (amount !== undefined) {
      event.preventDefault();
      selectDenomination(amount);
      return;
    }
    if (event.code !== 'Space') return;
    event.preventDefault();
    cabinetSession.pull();
  };

  return {
    mount(host: HTMLElement): void {
      if (deps.isHouse() && !readSlotFundingConfig(deps.itemId)) {
        writeSlotFundingConfig(deps.itemId, { mode: 'owner', ownerId: myId });
      }
      if (!serviceMode) {
        activeSlotMachineSessions.set(deps.itemId, cabinetSession);
        setBet(openingBet());
        window.addEventListener('keydown', onKeyDown);
        return;
      }
      panel = document.createElement('div');
      panel.id = 'device-slot-machine-pane';
      panel.style.cssText = `
        position:absolute; top:48%; left:50%; transform:translate(-50%,-50%);
        width:390px; max-height:90vh; overflow-y:auto; box-sizing:border-box;
        padding:18px; display:flex; flex-direction:column; gap:12px;
        background:rgba(4,8,22,0.95); border:1px solid rgba(212,168,75,0.35);
        border-radius:12px; color:${GT_GOLD}; font-family:'SF Mono','Consolas',monospace;
        pointer-events:auto; box-shadow:0 12px 64px rgba(0,0,0,0.9);
      `;
      panel.innerHTML = `
        <div style="font-size:13px;font-weight:800;color:${GT_GOLD_BRIGHT};letter-spacing:2px;">⚙️ SLOT MACHINE</div>
        <div id="sl-role" style="font-size:9px;color:${GT_DIM};letter-spacing:1px;"></div>
        <div style="font-size:9px;color:#7CF5B0;">🔒 FAIR · YOUR SEED AND THE HOUSE SEED DECIDE EVERY SPIN</div>
        <div id="sl-service-status" style="min-height:14px;text-align:center;font-size:9px;font-weight:800;color:${GT_GOLD_BRIGHT};"></div>
        <div id="sl-rtp" style="font-size:9px;color:${GT_DIM};"></div>
        <div id="sl-paytable" style="display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:9px;color:#E8ECF2;"></div>
        <div id="sl-owner" style="display:none;flex-direction:column;gap:7px;padding-top:9px;border-top:1px solid rgba(212,168,75,.2);">
          <div style="font-size:9px;font-weight:800;letter-spacing:1px;">★ OWNER CONTROLS</div>
          <button id="sl-manual-croupier" style="padding:7px;background:rgba(0,192,96,.08);border:1px solid #00A060;color:#8FFFC0;font:800 9px inherit;cursor:pointer;">RUN MANUAL CROUPIER</button>
          <button id="sl-funding-mode" style="padding:7px;background:rgba(212,168,75,.08);border:1px solid #D4A84B;color:#F0C060;font:800 9px inherit;cursor:pointer;"></button>
          <div id="sl-funding-balance" style="font-size:9px;color:#E8ECF2;"></div>
          <div id="sl-funding-cover" style="font-size:9px;color:#E8ECF2;"></div>
          <div style="display:flex;gap:6px;">
            <button id="sl-fund-deposit" style="flex:1;padding:6px;background:rgba(0,230,118,.08);border:1px solid #00A060;color:#8FFFC0;font:800 9px inherit;cursor:pointer;">DEPOSIT 100</button>
            <button id="sl-fund-withdraw" style="flex:1;padding:6px;background:rgba(255,179,0,.08);border:1px solid #B07800;color:#FFD782;font:800 9px inherit;cursor:pointer;">WITHDRAW 100</button>
          </div>
          <button id="sl-reset-odds" style="padding:6px;background:transparent;border:1px solid ${GT_DIM};color:${GT_GOLD};font:800 9px inherit;cursor:pointer;">RESTORE DEFAULT ODDS</button>
          <div style="font-size:8px;color:${GT_DIM};">−/+ edits persist for this machine. Maximum liability is reserved before every spin.</div>
        </div>
        <div style="font-size:8px;color:${GT_DIM};text-align:center;">CLICK OUTSIDE THIS PANEL TO RETURN TO THE CABINET</div>
      `;
      panel.addEventListener('click', (event) => event.stopPropagation());
      panel.querySelector<HTMLElement>('#sl-paytable')!.addEventListener('click', (event) => {
        const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-slot-pay-index]');
        if (!button) return;
        adjustPaytable(Number(button.dataset.slotPayIndex), Number(button.dataset.slotPayDelta));
      });
      panel.querySelector<HTMLButtonElement>('#sl-funding-mode')!
        .addEventListener('click', cycleFunding);
      panel.querySelector<HTMLButtonElement>('#sl-manual-croupier')!
        .addEventListener('click', () => {
          if (!deps.isHouse() || canRunCroupier()) return;
          const running = isManualSlotMachineRunning(deps.itemId, myId);
          if (!setManualSlotMachineRunning(deps.itemId, myId, !running)) {
            flash = 'CROUPIER CONTROL IS BUSY OR AN ACTIVE WAGER MUST FINISH';
          }
          render();
        });
      panel.querySelector<HTMLButtonElement>('#sl-fund-deposit')!
        .addEventListener('click', () => moveFunding('deposit'));
      panel.querySelector<HTMLButtonElement>('#sl-fund-withdraw')!
        .addEventListener('click', () => moveFunding('withdraw'));
      panel.querySelector<HTMLButtonElement>('#sl-reset-odds')!
        .addEventListener('click', () => {
          if (!deps.isHouse() || readSlotMachineState(deps.itemId)?.phase === 'spinning') return;
          writeSlotOddsConfig(deps.itemId, { paytable: clonePaytable(DEFAULT_PAYTABLE) });
        });
      host.appendChild(panel);
      unsubscribe = subscribeCasino(render);
      render();
    },
    unmount(): void {
      if (activeSlotMachineSessions.get(deps.itemId) === cabinetSession) {
        const pending = pendingSlotPlays.get(pendingSlotKey(deps.itemId, myId));
        if (pending) withdrawSlotPlay(pending);
        activeSlotMachineSessions.delete(deps.itemId);
      }
      unsubscribe?.();
      unsubscribe = null;
      window.removeEventListener('keydown', onKeyDown);
      panel?.remove();
      panel = null;
    },
    update(_dt: number): void {},
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// 🪙 Coin pusher (#135)
// ══════════════════════════════════════════════════════════════════════════════
// The player's panel. The machine is run by its operator (pusherCroupier.ts);
// this panel writes only the player's own drop request (hole + the pusher
// phase on screen when they pressed DROP) and the owner's door request, and
// reads the operator's answers back (the player's own result record, the
// door's answer). No chips move here.

export interface CoinPusherUIDeps {
  /** Furniture item id — keys the machine's records in the casino map. */
  itemId: string;
  /** Mirror the selected hole on the in-world cabinet. */
  onSelectedHoleChange?(hole: PusherHole): void;
  /** Show a short message on the cabinet's marquee. */
  onMessage?(message: string): void;
}

/** Why a drop was turned down, in plain words. No chips were taken. */
const PUSHER_REFUSAL_TEXT: Record<PusherRefusalReason, string> = {
  'no-chips': 'NO CHIP TO DROP — VISIT THE CASHIER',
  'machine-full': 'THE MACHINE IS FULL — THE OWNER HAS TO EMPTY IT',
  expired: 'YOUR DROP WAITED TOO LONG — NOTHING WAS TAKEN',
  'balance-full': 'YOUR RACK CAN\'T HOLD ANY MORE — CASH SOME CHIPS OUT FIRST',
  jammed: 'THE MACHINE JAMMED — NOTHING WAS TAKEN',
};

/** ⚙ The machine card (settingsGear.ts): the rules and what's inside for
 *  anyone. Nothing on the pusher is adjustable yet; the owner empties it
 *  from the machine's own panel. */
export function coinPusherGearCard(itemId: string, isHouse: () => boolean): GearCardSpec {
  return {
    itemId,
    title: 'COIN PUSHER',
    noun: 'MACHINE',
    isHouse,
    body(house) {
      const state = readCoinPusherState(itemId);
      const operator = coinPusherOperatorState();
      const rows = [
        gearSection([
          `EACH DROP COSTS ${PUSHER_ANTE} CHIP · PICK ONE OF ${HOLE_COUNT} HOLES · IT BOUNCES DOWN THE PEGS AND LANDS ON ITS EDGE`,
          'A COIN STANDS UNTIL THE PUSHER OR ANOTHER CHIP KNOCKS IT OVER',
          'CHIPS YOUR DROP PUSHES OFF THE FRONT ARE YOURS',
          'THE REST STAY INSIDE UNTIL THE OWNER EMPTIES THE MACHINE',
          `THE MACHINE HOLDS UP TO ${MACHINE_MAX_CHIPS} CHIPS`,
        ]),
        gearSection([
          state ? `${chipsInMachine(state)} CHIPS INSIDE` : 'NOT SET UP YET',
          operator === 'ready' ? 'MACHINE ONLINE' : operator === 'starting' ? 'MACHINE STARTING' : 'MACHINE OFFLINE — ITS OWNER RUNS IT',
        ]),
      ];
      if (house) {
        rows.push(gearSection(['TO EMPTY IT, STEP UP TO THE MACHINE AND OPEN THE DOOR FROM ITS PANEL']));
      }
      return rows.join('');
    },
    subscribe: subscribeCasino,
  };
}

/**
 * The coin-pusher panel: a live pusher gauge (the same clock the cabinet
 * draws from), three drop holes, INSERT, the player's chips as a physical
 * rack and their last drop's payout as a tray, and the owner's door.
 */
export function createCoinPusherUI(deps: CoinPusherUIDeps): DeviceUI {
  let panel: HTMLDivElement | null = null;
  const unsubscribers: Array<() => void> = [];
  let selectedHole: PusherHole = 1;
  /** The last action's message: its answer, or why it wasn't done. It stays
   *  until the next action, or until the machine's state moves on (the
   *  operator's state, or whether DROP is open), since it may have been about
   *  exactly that state. */
  let flash = '';
  /** That state as the panel first showed `flash` (null until then). */
  let flashShownIn: string | null = null;
  /** Whether my last drop's timing was kept: part of that drop's answer, so
   *  it gives way with `flash`. */
  let timingNote = '';
  /** My request in flight (DROP is disabled while it is set). */
  let pending: string | null = null;
  /** My latest request whose answer is still to be shown — kept after a
   *  withdrawal, in case an answer that raced it still arrives. */
  let watching: string | null = null;
  let expiryTimer = 0;
  /** My latest settled drop's payout (drawn in the tray). */
  let lastPaid: number | null = null;
  /** My door request in flight (its requestId). */
  let door: string | null = null;
  /** The machine as last read — the per-frame gauge draws from this. */
  let cached: CoinPusherState | null = null;
  /** The operator state the last render showed. */
  let shownOperator: CoinPusherOperatorState | null = null;
  const myId = getPlayerId();

  /** A new message replaces the whole previous one, its timing note included
   *  (a drop's answer sets its own note right after). */
  const say = (message: string): void => {
    flash = message;
    flashShownIn = null;
    timingNote = '';
  };

  const stopExpiry = (): void => {
    if (expiryTimer) window.clearTimeout(expiryTimer);
    expiryTimer = 0;
  };

  /** Withdraw my unanswered request (it carries no chips; if the operator
   *  settled it meanwhile, that answer still shows when it arrives). */
  const withdraw = (message: string): void => {
    if (!pending) return;
    stopExpiry();
    cancelCoinPusherRequest(deps.itemId, myId, pending);
    pending = null;
    say(message);
    render();
  };

  const setSelectedHole = (hole: PusherHole): void => {
    selectedHole = hole;
    deps.onSelectedHoleChange?.(hole);
    render();
  };

  const insert = (): void => {
    const state = readCoinPusherState(deps.itemId);
    const operator = coinPusherOperatorState();
    if (lowPower()) {
      say('NO POWER');
    } else if (!state || operator !== 'ready') {
      // A drop made while the operator is still starting up would reach it
      // too late to keep its timing.
      say(operator === 'starting'
        ? 'THE MACHINE IS STARTING UP — ONE MOMENT'
        : 'MACHINE OFFLINE — ITS OWNER RUNS IT');
    } else if (pending || readCoinPusherRequest(deps.itemId, myId)) {
      say('YOUR LAST CHIP IS STILL DROPPING');
    } else if (readChips(myId) < PUSHER_ANTE) {
      say('NO CHIPS — VISIT THE CASHIER');
      deps.onMessage?.('NO CHIPS');
    } else if (chipsInMachine(state) + PUSHER_ANTE > MACHINE_MAX_CHIPS) {
      say(PUSHER_REFUSAL_TEXT['machine-full']);
    } else {
      const requestedAt = Date.now();
      const requestId = `${requestedAt.toString(36)}-${crypto.randomUUID()}`;
      // The timing IS the pusher phase on screen right now — the clock the
      // gauge and the cabinet draw from. The operator keeps it if the request
      // reaches it inside the timing window.
      const phase = currentPusherPhase(state, requestedAt);
      if (writeCoinPusherRequest(deps.itemId, {
        requestId, player: myId, hole: selectedHole, phase, requestedAt,
      })) {
        pending = requestId;
        watching = requestId;
        stopExpiry();
        expiryTimer = window.setTimeout(
          () => withdraw('NO ANSWER FROM THE MACHINE — YOUR DROP WAS WITHDRAWN'),
          PUSHER_REQUEST_TTL_MS,
        );
        lastPaid = null;
        timingNote = '';
        say('DROPPING…');
        deps.onMessage?.('DROP');
      } else {
        say('YOUR LAST CHIP IS STILL DROPPING');
      }
    }
    render();
  };

  const openDoor = (): void => {
    const state = readCoinPusherState(deps.itemId);
    if (!state || state.ownerId !== myId) {
      say('ONLY THE OWNER HAS THE KEY');
    } else if (coinPusherOperatorState() === 'offline') {
      say('MACHINE OFFLINE — TRY AGAIN IN A MOMENT');
    } else if (door || readCoinPusherEmptyRequest(deps.itemId)) {
      say('THE DOOR IS ALREADY OPENING');
    } else {
      const requestedAt = Date.now();
      const requestId = `${requestedAt.toString(36)}-${crypto.randomUUID()}`;
      if (writeCoinPusherEmptyRequest(deps.itemId, { requestId, requester: myId, requestedAt })) {
        door = requestId;
        say('OPENING THE DOOR…');
      }
    }
    render();
  };

  /** Read my answers back: my own result record (durable — another player's
   *  drop can't overwrite it), a withdrawn request, or the door's answer. */
  const readResults = (): void => {
    const result = watching ? readCoinPusherResult(deps.itemId, myId) : null;
    if (watching && result?.requestId === watching) {
      stopExpiry();
      pending = null;
      watching = null;
      if (result.kind === 'drop') {
        lastPaid = result.paid;
        say(result.paid > 0 ? 'CHIPS FELL INTO THE TRAY!' : 'NO CHIPS FELL THIS TIME');
        timingNote = result.honored
          ? 'YOUR TIMING WAS KEPT'
          : 'TOO LATE, OR THIS DEVICE\'S CLOCK IS OFF — IT DROPPED WHERE THE PUSHER WAS';
        deps.onMessage?.(result.paid > 0 ? 'WINNER' : 'DROP');
      } else {
        say(PUSHER_REFUSAL_TEXT[result.reason]);
      }
    } else if (pending && readCoinPusherRequest(deps.itemId, myId)?.requestId !== pending) {
      // Gone without an answer: withdrawn here, in another tab, or by the
      // operator. `watching` stays set, so an answer that raced the
      // withdrawal still shows.
      stopExpiry();
      pending = null;
      say('YOUR DROP WAS WITHDRAWN');
    }
    if (door) {
      // The operator answers in the transaction that clears the request, so
      // a request gone without this answer tells us nothing about the door.
      const answer = readCoinPusherDoorResult(deps.itemId);
      if (answer?.requestId === door) {
        say(answer.kind === 'refused' ? 'THE DOOR STAYED SHUT — ONLY THE OWNER HAS THE KEY'
          : answer.emptied > 0 ? 'DOOR OPENED — THE CHIPS ARE ON YOUR RACK'
            : 'THE DOOR OPENED ON AN EMPTY MACHINE');
        door = null;
      } else if (readCoinPusherEmptyRequest(deps.itemId)?.requestId !== door) {
        say('NO ANSWER FROM THE DOOR — TRY AGAIN');
        door = null;
      }
    }
  };

  const paintTray = (id: string, chips: number[], label: string, emptyText?: string): void => {
    const cv = panel?.querySelector<HTMLCanvasElement>(`#${id}`);
    const c2 = cv?.getContext('2d');
    if (!cv || !c2) return;
    const w = cv.width / 2;
    const h = cv.height / 2;
    c2.setTransform(2, 0, 0, 2, 0, 0);
    c2.clearRect(0, 0, w, h);
    drawChips(c2, chips, 0, 0, w, h, { emptyText });
    // The same chips for a screen reader, counted per denomination like the
    // drawing — never as a total (the physical-chip rule).
    const groups = groupChips(chips).map((g) => `${g.count} of ${g.denom}`);
    cv.setAttribute('aria-label', `${label}: ${groups.length ? groups.join(', ') : (emptyText || 'none')}`);
  };

  const drawGauge = (): void => {
    const bar = panel?.querySelector<HTMLElement>('#cp-bar');
    if (!bar) return;
    if (!cached) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = '';
    const face = pusherFaceX(currentPusherPhase(cached, Date.now()));
    bar.style.width = `${(face / PLAT_UP_FRONT) * 100}%`;
  };

  const render = (): void => {
    if (!panel) return;
    const state = readCoinPusherState(deps.itemId);
    cached = state;
    readResults();
    // A new cabinet's machine appears with its operator's first poll, after
    // the settling wait: until then it is starting up, not offline.
    const operator = coinPusherOperatorState();
    shownOperator = operator;
    const online = state !== null && operator === 'ready';
    const chips = readChips(myId);
    const full = state !== null && chipsInMachine(state) + PUSHER_ANTE > MACHINE_MAX_CHIPS;
    const dropOpen = online && pending === null && chips >= PUSHER_ANTE && !full;
    const shownIn = `${operator}|${dropOpen}`;
    if (flashShownIn === null) flashShownIn = shownIn;
    else if (flashShownIn !== shownIn) {
      flash = '';
      timingNote = '';
    }
    const status = panel.querySelector<HTMLElement>('#cp-status')!;
    status.textContent = flash || (online ? 'PICK A HOLE AND DROP A CHIP'
      : operator === 'starting' ? 'THE MACHINE IS STARTING UP…'
        : 'MACHINE OFFLINE — ITS OWNER RUNS IT');
    panel.querySelector<HTMLElement>('#cp-timing-note')!.textContent = timingNote;
    for (let i = 0; i < HOLE_COUNT; i++) {
      const btn = panel.querySelector<HTMLButtonElement>(`#cp-hole-${i}`);
      if (!btn) continue;
      btn.setAttribute('aria-pressed', String(i === selectedHole));
      btn.style.borderColor = i === selectedHole ? '#D4A84B' : '#3A424C';
      btn.style.background = i === selectedHole
        ? 'rgba(212,168,75,0.18)' : 'rgba(212,168,75,0.05)';
    }
    const insertBtn = panel.querySelector<HTMLButtonElement>('#cp-insert')!;
    insertBtn.disabled = !dropOpen;
    insertBtn.textContent = operator === 'starting' ? 'STARTING UP…'
      : !online ? 'MACHINE OFFLINE'
        : pending ? 'DROPPING…'
          : chips < PUSHER_ANTE ? 'NEED A CHIP — VISIT THE CASHIER'
            : full ? 'MACHINE FULL'
              : `DROP ONE CHIP · ${COIN_PUSHER_HOLE_NAMES[selectedHole]}`;
    paintTray('cp-rack', chipsFor(chips), 'Your chips', 'NO CHIPS — VISIT THE CASHIER');
    paintTray('cp-won', chipsFor(lastPaid ?? 0), 'Your last drop paid',
      lastPaid === 0 ? 'NOTHING FELL' : '');
    const meter = panel.querySelector<HTMLElement>('#cp-meter')!;
    // A machine that reads at all balances (the guard checks its ledger), so
    // the warning is for a record that is there but won't read.
    const unreadable = state === null && isCoinPusherRecordUnreadable(deps.itemId);
    meter.textContent = state ? 'METER ✓ EVERY CHIP INSIDE, PAID OUT OR EMPTIED IS ACCOUNTED FOR'
      : unreadable ? '!! THE METER CAN\'T BE READ — TELL THE OWNER'
        : '';
    meter.style.color = unreadable ? '#FF6060' : GT_DIM;
    const owner = panel.querySelector<HTMLElement>('#cp-owner')!;
    const isOwner = state?.ownerId === myId;
    owner.style.display = isOwner ? 'flex' : 'none';
    if (isOwner && state) {
      // Chips, never a total, outside the cashier (the physical-chip rule).
      paintTray('cp-inside', chipsFor(chipsInMachine(state)), 'In the machine', 'THE MACHINE IS EMPTY');
      const emptyBtn = panel.querySelector<HTMLButtonElement>('#cp-empty')!;
      // The door has no timing to lose: it may be asked for while the
      // operator starts up, and is answered once it is at work.
      emptyBtn.disabled = operator === 'offline' || door !== null;
    }
    drawGauge();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    const target = event.target;
    if (target instanceof Element
      && target.closest('button, input, textarea, select, a, [contenteditable="true"]')) return;
    if (event.code === 'ArrowLeft') {
      event.preventDefault();
      setSelectedHole(Math.max(0, selectedHole - 1) as PusherHole);
    } else if (event.code === 'ArrowRight') {
      event.preventDefault();
      setSelectedHole(Math.min(HOLE_COUNT - 1, selectedHole + 1) as PusherHole);
    } else if (event.code === 'Space') {
      event.preventDefault();
      insert();
    }
  };

  return {
    mount(host: HTMLElement): void {
      panel = document.createElement('div');
      panel.id = 'device-coin-pusher-pane';
      panel.style.cssText = `
        position: absolute; top: 46%; left: 50%; transform: translate(-50%, -50%);
        width: 420px; max-height: 92vh; overflow-y: auto; box-sizing: border-box;
        padding: 18px; display: flex; flex-direction: column; gap: 10px;
        background: rgba(4, 8, 22, 0.95); border: 1px solid rgba(212, 168, 75, 0.35);
        border-radius: 12px; color: ${GT_GOLD};
        font-family: 'SF Mono','Consolas',monospace; pointer-events: auto;
        box-shadow: 0 12px 64px rgba(0,0,0,0.9);
      `;
      panel.innerHTML = `
        <div style="font-size:13px;font-weight:800;color:${GT_GOLD_BRIGHT};letter-spacing:2px;">🪙 COIN PUSHER</div>
        <div id="cp-status" role="status" aria-live="polite" style="min-height:14px;text-align:center;font-size:9px;color:${GT_GOLD_BRIGHT};font-weight:800;"></div>
        <div id="cp-timing-note" aria-live="polite" style="min-height:11px;text-align:center;font-size:8px;color:#E8ECF2;"></div>
        <div style="display:flex;flex-direction:column;gap:3px;">
          <div style="font-size:8px;color:${GT_DIM};letter-spacing:1px;">THE PUSHER — A COIN THAT LANDS AS IT REACHES THE FRONT STAYS STANDING</div>
          <div style="position:relative;height:24px;background:#0A0E1F;border:1px solid #3A424C;border-radius:4px;overflow:hidden;">
            <div id="cp-bar" style="position:absolute;top:0;bottom:0;left:0;width:0;background:linear-gradient(90deg,#4A5560,#8A93A0);border-right:3px solid #D4A84B;"></div>
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          ${COIN_PUSHER_HOLE_NAMES.map((name, i) => `
            <button id="cp-hole-${i}" style="flex:1;padding:12px 6px;background:rgba(212,168,75,0.05);border:2px solid #3A424C;color:${GT_GOLD};font:800 10px inherit;cursor:pointer;">
              ${name}
            </button>
          `).join('')}
        </div>
        <button id="cp-insert" style="padding:12px;background:rgba(0,192,96,0.12);border:1px solid #00A060;color:#8FFFC0;font:800 11px inherit;cursor:pointer;letter-spacing:1px;">DROP ONE CHIP</button>
        <div style="display:flex;gap:10px;justify-content:space-between;">
          <div style="display:flex;flex-direction:column;gap:2px;">
            <span style="font-size:8px;color:${GT_DIM};letter-spacing:1px;">YOUR CHIPS</span>
            <canvas id="cp-rack" role="img" width="380" height="112" style="width:190px;height:56px;"></canvas>
          </div>
          <div style="display:flex;flex-direction:column;gap:2px;">
            <span style="font-size:8px;color:${GT_DIM};letter-spacing:1px;">YOUR LAST DROP PAID</span>
            <canvas id="cp-won" role="img" width="380" height="112" style="width:190px;height:56px;"></canvas>
          </div>
        </div>
        <div id="cp-meter" style="font-size:8px;text-align:center;"></div>
        <div id="cp-owner" style="display:none;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid rgba(212,168,75,.20);">
          <div style="font-size:9px;font-weight:800;letter-spacing:1px;">★ OWNER CONTROLS</div>
          <span style="font-size:8px;color:${GT_DIM};letter-spacing:1px;">IN THE MACHINE · OPENING THE DOOR PUTS THEM ON YOUR RACK</span>
          <canvas id="cp-inside" role="img" width="760" height="112" style="width:380px;height:56px;"></canvas>
          <button id="cp-empty" style="padding:8px;background:rgba(230,80,60,0.10);border:1px solid #A03020;color:#FF9070;font:800 10px inherit;cursor:pointer;">OPEN THE DOOR &amp; EMPTY THE MACHINE</button>
        </div>
        <div style="font-size:8px;color:${GT_DIM};text-align:center;line-height:1.6;">← / → PICK A HOLE · SPACE DROPS ONE CHIP · IT BOUNCES DOWN THE PEGS AND LANDS ON ITS EDGE · CHIPS YOUR DROP PUSHES OFF THE FRONT ARE YOURS · THE REST STAY INSIDE UNTIL THE OWNER EMPTIES THE MACHINE</div>
      `;
      panel.addEventListener('click', (e) => e.stopPropagation());
      for (let i = 0; i < HOLE_COUNT; i++) {
        panel.querySelector<HTMLButtonElement>(`#cp-hole-${i}`)!
          .addEventListener('click', () => setSelectedHole(i as PusherHole));
      }
      panel.querySelector<HTMLButtonElement>('#cp-insert')!.addEventListener('click', insert);
      panel.querySelector<HTMLButtonElement>('#cp-empty')!.addEventListener('click', openDoor);
      window.addEventListener('keydown', onKeyDown);
      host.appendChild(panel);
      deps.onSelectedHoleChange?.(selectedHole);
      for (const key of [
        `pusher:${deps.itemId}`,
        coinPusherRequestKey(deps.itemId, myId),
        coinPusherResultKey(deps.itemId, myId),
        `pusher-empty:${deps.itemId}`,
        `pusher-door:${deps.itemId}`,
        COIN_PUSHER_OPERATOR_KEY,
        `bal:${myId}`,
      ]) {
        unsubscribers.push(subscribeCasinoKey(key, render));
      }
      render();
    },
    unmount(): void {
      // Walking away withdraws an unanswered drop (the slot-machine rule); a
      // drop the operator already settled is unaffected.
      if (pending) cancelCoinPusherRequest(deps.itemId, myId, pending);
      stopExpiry();
      pending = null;
      watching = null;
      for (const unsubscribe of unsubscribers.splice(0)) unsubscribe();
      window.removeEventListener('keydown', onKeyDown);
      panel?.remove();
      panel = null;
      cached = null;
    },
    update(_dt: number): void {
      // A lease can lapse, or its operator finish starting up, with no key
      // changing: show it as soon as this page can tell.
      if (panel && coinPusherOperatorState() !== shownOperator) render();
      drawGauge();
    },
  };
}

