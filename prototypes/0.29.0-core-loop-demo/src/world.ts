/**
 * World/Room Management
 * Handles room creation and game world state with planet-to-platform morphing.
 * Includes a click-navigation plane for point-and-click pathfinding.
 */

import * as THREE from "three";
// 🚪↦ One-way door policy reads (hint flavor + the arrival turnstile).
import { readAutoFerryGates, readDockGates, readDoorPolicy } from "./doorPolicy";
import { readDepartureFerries } from "./departuresDoc";
import { roomOf } from "./ferryDoc";
import { RACK } from "./racks";
import { setLocalPresence } from "./localPresence";
import {
  physicalDoorPose, physicalDoorPoseOrNull, setDoorRecords, isCardinalDoorId, poseFromWall,
  DOOR_OPENING_WIDTH, DOOR_OPENING_HEIGHT, DOOR_POST_WIDTH,
} from "./doorLayout";
import { Player } from "./player";
import {
  PoolWaiter,
  POOL_PATROL,
  LOBBY_PATROL,
  CASINO_PATROL,
  ROBOT_BUBBLE_Y,
} from "./poolWaiter";
import type { WorkoutPose } from "./voxelCharacter";
import { InputManager } from "./input";
import { findSeatAt, rebuildSeats, SEATS, seatNearest, type Seat } from "./seats";
import { freeSeatFor, keepsSeat, seatClaimedBy } from "./seatOccupancy";
import { STANDS, rebuildStands, standsForItem } from "./stands";
import { isComputedTable, readCoinPusherRequests, readCrapsTableState, readSlotMachineState, readSlotPlayRequests, readTableState } from "./casinoDoc";
import type { TableClosing } from "./casinoDoc";
import { autoSwitchComputed, tableFrame, tickComputedTables } from "./computedTable";
import type { ComputedTableRef } from "./computedTable";
import { forgetMissingTables, tickFairSeeds } from "./fairTableSeeds";
import {
  beatCroupier,
  canRunCroupier,
  closeTable,
  croupierBeatLine,
  HEARTBEAT_MS,
  isCroupierLive,
  noteTablesRunning,
  roomStateHere,
  takeTableTurn,
  tickAutoCroupier,
} from "./croupier";
// 🎲 #69 G3: the craps auto-stickman (parallel to the roulette croupier) +
// its narration + teardown refund.
import {
  closeCrapsTable,
  CRAPS_SHOW_MS,
  crapsBeatLine,
  crapsRunsItself,
  tickAutoStickman,
  tickManualCraps,
} from "./crapsCroupier";
// 🤖🧮 PR 4: the robot at a players' (computed) table: when it comes, which
// one, and what it calls, from the table as this page shows it.
import {
  assignCroupiers,
  computedTableCall,
  computedTableLevel,
  forgetComputedTable,
  mayCroupier,
  noteComputedCallSaid,
  ownerResultWaits,
  someoneAtStands,
  tableRunsItself,
  takeComputedTosses,
} from "./computedRobot";
import type { TablePull } from "./computedRobot";
import { spawnFixedBubble } from "./chatBubbles";
import { speakRobotLine } from "./robotVoice";
import { noOre } from "./ore";
import type { Doing } from "./robotDig";
import { diggerAt } from "./robotDigDoc";
import { minerLine } from "./robotDigPanel";
import { isBeingBuilt, isBroken, madeOf, readRobotConfig, readyAt, robotsAt, subscribeRobot } from "./robotDoc";
import { RobotSite, SITE_HALF } from "./robotSite";
import { DockLines, lineWay, siteSpot, type LineFloor } from "./dockLine";
import { dockFloor } from "./dockFloor";
import type { RobotRoutine } from "./robotDoc";
import { stillJoined } from "./disassemblyDoc";
import {
  buildAnnouncement, fittingsOn, goesUp, isDoorBuild, isHullBuild, isLengthBuild, isMakeBuild, isVatBuild, jobIdOf, onHull, percentDone, stepsDone, vatOf,
  type BuildAnnouncement, type DoorBuild, type HullBuild, type LengthBuild, type MakeBuild, type ModuleBuild, type VatBuild,
} from "./moduleBuild";
import { doorsHeld, inHand, readRoomBuilds } from "./moduleBuildDoc";
import { fitPieces, type FitPieces } from "./fitPieces";
import { unitsAt } from "./handFitHere";
import { ModuleBuildView, hullSite, moduleSite } from "./moduleBuildView";
import { readFittings } from "./exteriorDoc";
import { bodiesOf, fittingsOf, planOf, type HullFitting } from "./hullFitting";
import { fittingsStanding } from "./hullJob";
import { LENGTH_STEPS, LengthView } from "./moduleLengthView";
import { metresLonger } from "./moduleSize";
// 🚀 The robot captain (robot pilot routes §2a): where a Ship pilot robot
// stands and what it announces, from the ship's shared timetable.
import { pilotLine, pilotPost, pilotSpeechAfter, readPilotView, type PilotSpeech } from "./shipPilot";
import { hangsAbove } from "./furniture";
import type { StandSlot } from "./furniture";
import { getDefaultRoomId } from "./identity";
import {
  ARCADE_CABINET_KINDS,
  arcadeSeatEye,
  arcadeWidePanels,
  FURNITURE,
  FURNITURE_DEFS,
  authoredFootprint,
  buildItemGroup,
  disposeItemGroup,
  furnitureVisualYaw,
  BUNK_TOP_Y,
  POOL_FLOOR_Y,
  POOL_RISE,
  POOL_SWIM_Y,
  POOL_WATER_Y,
  isPoolKind,
  poolWaterContains,
  DIVE_TIME,
  DIVE_ARC_LIFT,
  bridgeDeckY,
  deckAt,
  floorCutOutlines,
  isFloorCutKind,
  isRoomSizedKind,
  rotXZ,
  showDockMount,
  tableStandView,
  type Rot,
} from "./furniture";
import type { FurnitureItem, FurnitureKind, RoomTheme } from "./furniture";
// 🎲🎡 #226: craps + roulette play on the 3D table — the frame driver, the
// focused-table controls, and the pieces' handle type.
import {
  casinoTablesFrame,
  createCasinoTableUI,
  forgetCasinoTable,
  tableInMotion,
  tableRoundOn,
} from "./casinoTableSession";
import type { CasinoTableVisualHandle } from "./casinoTable3d";
import { mirrorSegments, northDoorUnlocked } from "./stationParts";
import { rebuildObstacles } from "./obstacles";
import {
  rebakeWalkableGrid,
  walkable,
  worldToRow,
  worldToCol,
  canWalkTo,
  nearestStand,
  nearestWalkableCell,
} from "./pathfinding";
import { doorwayOf, insideBlockedDoor, walkInEnd } from "./panelSpot";
import { subscribeFurniture, readAllFurniture, layoutKeeps, layoutRemoved, layoutRemovedHere } from "./furnitureDoc";
import {
  subscribeDoors,
  readAllDoors,
  writeDoorPairing,
  readPhysicalDoors,
  deleteDoorPairing,
  reapOrphanPairings,
  type DoorRecord,
} from "./doorsDoc";
import { TILE_SIZE, lateralBefore, roomHalfExtents, roomWalkBounds, roomCupolas, readCupolaWalls, readRoomDims, takeRoomShift } from "./floorPlanDoc";
import { movedSpot } from "./roomShift";
import { cupolaFloorOutline, floorGridLines } from "./cupola";
import { reposeDoorTargets } from "./doors";
import { roomIdFromSeed, atlasLayout, moduleOnDoor, readAtlas, isDismantled, tubeAnchor } from "./stationAtlas";
// 🛰️ A helm bolted into a station flies the STATION (station keeping).
import { steersStation } from "./stationKeeping";
import { createStationHelmUI } from "./stationHelm";
import { mountStationGates, shipsAskingHere } from "./stationGatesUI";
import { withFlightGoggles } from "./flightGoggles";
import { withHelmPhoneDock } from "./helmPhoneDock";
import { createHelmCrtUI, withCrtInstall } from "./helmCrtUI";
import { helmHasCrt } from "./flightComputerDoc";
import { currentRoomId, currentStation } from "./stations";
import type { AtlasDoor } from "./stationAtlas";
// 🚪 The arrival-door choice is pure and tested (doorMatch.test.ts).
import {
  chooseArrivalDoor, doorBeingCrossed, inwardFirstPersonYaw, moduleHalves,
  type ArrivalDoor, type CrossingDoor,
} from "./doorMatch";
import type { FurnitureRecord } from "./furnitureDoc";
import { findDoor, DOORS, rebuildDoors } from "./doors";
import type { DoorId, DoorTarget, DoorSequenceHooks } from "./doors";
import {
  subscribeDoorLayout, readAllDoorLayout, sanitizeDoorLabel,
  setLegacyRoomDoorLayout, defaultDoorLayoutRecords, doorSetIsAuthoritative,
  doorDisplayName,
} from "./doorLayoutDoc";
import type { DoorWall, LegacyLayoutKind } from "./doorLayoutDoc";
import type { DoorLayoutRecord } from "./doorLayoutDoc";
import {
  buildVestibule,
  buildConnectorChain,
  buildConnectorEndCap,
  buildDockPortStub,
  connectorCentreline,
  headingAcrossConnector,
  turnAcrossConnector,
  setVestibuleLightState,
  setVestibuleOpacity,
  walkwayBetween,
} from "./adapter";
import type { ConnectorSegment, VestibuleDoorId } from "./adapter";
import {
  findDevice,
  DEVICES,
  rebuildDevices,
  createRoomTerminalUI,
  createMapTableUI,
  createGameTableUI,
  createHelmUI,
  createFaucetDishUI,
  createSlotMachineUI,
  operateActiveSlotMachine,
  clearPendingSlotPlays,
  createCoinPusherUI,
  coinPusherGearCard,
  createRobotDockUI,
  createCloneVatUI,
  cargoLeft,
  type CloneVatHome,
  createDeparturesBoardUI,
  readDepartureScreen,
  readLiveRoomStatus,
  type HelmDockingDeps,
} from "./devices";
import { boardGate } from "./departuresDoc";
import { boardKindOf, readBoardScreen } from "./boardDoc";
import { lookBoardPhotos } from "./boardPhotos";
import { createBoardUI } from "./boardUI";
import type { ChalkboardHandle } from "./chalkboardBuild";
import { deskPrograms, showFaxed, type CrtDeskHandle } from "./crtDeskBuild";
import { createCrtDeskUI } from "./crtDeskUI";
import { readDeskPlaces, readDrawerLocked, readPrinting, subscribeDeskGear } from "./deskGearDoc";
import { createChalkboardUI } from "./chalkSession";
import { disposeChalkboard } from "./chalkDoc";
// ⛓️🥣 The faucet dish fixtures redraw from the last status the node sent.
import { faucetPending, jarLevel, latestFaucetStatus, type FaucetOp, type FaucetRequestTicket } from "./faucetDish";
import type { ChiaNetwork } from "./chiaNetwork";
import type { ChiaLane } from "./nodeFingerprint";
import { closeSlotMachine, tickSlotMachineRoom } from "./slotCroupier";
import {
  closeCoinPusher,
  tickCoinPusherRoom,
  tickCoinPusherTeardowns,
} from "./pusherCroupier";
import { preferredSpawnVat, setPreferredSpawnVat } from "./spawnPoint";
import { ROOM_WAIT_MS, type VatGuest } from "./vatLine";
import { VAT_EXIT_ALONG, VAT_GLASS_R, VAT_HOLD_ALONG, vatFloorY, vatPallorAt, vatSqueezeAt } from "./vatGauge";
import { registerFurnitureHandles } from "./furnitureHandles";
import type { MapHologramHandle } from './mapHologram';
import { commitRoomSplatsFrame } from './mapHologramSplats';
import type { FurnitureHandleSinks } from "./furnitureHandles";
import type {
  WallScreenHandle,
  TvScreenHandle,
  ArcadeScreenHandle,
  TrunkLidHandle,
  GameTableTopHandle,
  CloneVatHandle,
  FaucetDishHandle,
  SlotMachineVisualHandle,
  PropAnimHandle,
  SlotMachineCabinetControl,
  SlotMachineUIDeps,
  CoinPusherVisualHandle,
  ArcadeCabinetVisualHandle,
  AirHockeyVisualHandle,
  AlligatorsVisualHandle,
  DeviceUI,
  DeviceTarget,
} from "./devices";
import { subscribeGames, readAirHockey, readAlligators, readTable, clearTable } from "./games/gamesDoc";
import { seatOf, standIndexFor } from "./games/checkersTable";
import { chessSeatOf, chessStandIndexFor } from "./games/chessTable";
import { createCheckersTableLayer } from "./checkersSession";
import { createChessTableLayer, paintGameTable } from "./chessSession";
import { createArcadeCabinetUI as createNesCabinetUI } from "./arcadeNesCabinet";
import { standbyPicture } from "./arcadeStandby";
// 🕹️ Shared arcade games: every cabinet's game runs on every page in the
// room from the host's button presses (arcadeNesSession.ts).
import { arcadeFrame, closeArcadeCabinet, registerArcadeVisual } from "./arcadeNesSession";
// 🕹🕹 The double-wide cabinet's own games (Lantern Road): the same, four seats.
import {
  closeNativeArcadeCabinet, linkNativeArcade, nativeArcadeFrame, nativeSeatStatus, registerNativeArcadeVisual,
  setNativeCabinetGameReader,
} from "./arcadeNativeSession";
// 🕹🕹 Which of the double-wide's four stations a click or a walk-up names.
import { standCrowded, wideClick, wideStationFor, type WideClick } from "./arcadeStations";
import { blocksSight } from "./sightline";
import { foxSquish } from "./foxSquish";
import { writeArcade, writeNativeArcade } from "./games/gamesDoc";
// 🏒 #115: the air-hockey live layer — World feeds it built table handles +
// frame time; it owns the per-table registry (sim, ticks, smoothing, HUD).
import {
  airHockeyFrame,
  closeAirHockeyTable,
  createAirHockeyUI,
  registerAirHockeyVisual,
  airHockeyGearCard,
} from "./airHockeySession";
// 🐊 #185: the insatiable-alligators live layer — the same hand-off as air
// hockey's: built handles + frame time in, everything else in the session.
import {
  alligatorsFrame,
  closeAlligatorsTable,
  createAlligatorsUI,
  registerAlligatorsVisual,
  alligatorsGearCard,
} from "./alligatorsSession";
import { closeGearCard, toggleGearCard } from "./settingsGear";
import { cashierGearCard, createCashierUI } from "./cashierSession";
import type { CashierScreenHandle } from "./cashierScreen";
import { createOreCutterUI } from "./cutterSession";
import { machineScreenOf } from "./machineScreen";
import { workshopHandleOf } from "./workshopBuild";
import { createWorkshopUI } from "./workshopSession";
import { IA_SEATS } from "./games/alligators";
import { deviceFocus } from "./deviceFocus";
import { pickPiece } from "./firstPersonPick";
import { FADE_S, Dimmer, LAMP_LEFT, MACHINE_LEFT, ROOM_LEFT } from "./powerDim";
import { powerName, whenShort } from "./power";
import { gridHere, lastRounds, lowPower } from "./powerState";
import { showPlants } from "./plantRackBuild";
import { createPlantRackUI } from "./plantRackUI";
import { bunkOf, drawerNoOf } from "./crates";
import type { Crate, Named } from "./crates";
import { showCrate } from "./crateBuild";
import { showCan } from "./gasCanBuild";
import { createGasCanUI } from "./gasCanUI";
import { showSack } from "./sackBuild";
import { drawersUnder, showDrawers } from "./drawerBuild";
import { createDrawerUI, drawerView, isOpenToMe } from "./drawerUI";
import { showTrunk } from "./trunkBuild";
import { showShelf } from "./bookshelfBuild";
import { showPoster } from "./posterBuild";
import { createPosterUI } from "./posterUI";
import { showGuestBook } from "./guestBookBuild";
import { flyPlanes, showPlane } from "./planeBuild";
import { faxesOn } from "./faxHere";
import { createGuestBookUI } from "./guestBookUI";
import { guestsSaid, pagesOn } from "./guestsHere";
import { shelfAt } from "./shelfHere";
import { createShelfUI } from "./shelfUI";
import { PART_NAMES, isSuitPart, missingOf } from "./suit";
import { gasIn, wearerOf } from "./suitDoc";
import type { ChestRadio } from "./suitBuild";
import { showSuitStand } from "./suitStandBuild";
import { createSuitUI } from "./suitUI";
import { doorsLocked } from "./airlockHere";
import { hatchDeskOf } from "./hatchBuild";
import { seenWhole } from "./hatchParts";
import { createHatchUI } from "./hatchUI";
import { MIDDLE, turnOf, type Other } from "./walkView";
import type { WalkSeen, readWalkTick } from "./walkTick";
import { lookKey, suitAt } from "./suitsHere";
import { madeToolsIn, trunkAt } from "./trunksHere";
import { createTrunkUI } from "./trunkUI";
import { goToSack } from "./sackUI";
import { showRack } from "./rackBuild";
import { showSlots } from "./machineRackBuild";
import { bannerFront, bayView, rackView } from "./rackFloor";
import { errands, goesToGate, loadOfFerry, nextWalks } from "./loaderHere";
import type { Errand, Walk } from "./loaderHere";
import type { LoaderConsole } from "./loaderPanel";
import { createRackUI } from "./rackUI";
import { isMarkedOut, racksChanged } from "./warehouseDoc";
import { createMachineRackUI } from "./machineRackUI";
import { asBay, highOf, isRack } from "./racks";
import { bayWith, emptySlots, freeBays } from "./racksHere";
import { spotFacingPlayer, spotForQuad, spotForRug, spotNear } from "./spawnSpot";
import { machineOf } from "./stationMachines";
import { crateOf, crates, drawersOf } from "./cratesDoc";
import { createCrateUI } from "./crateUI";
import { offersAt } from "./dealHere";
import { stallChanged } from "./stallDoc";
import { isAt, stopsHere } from "./freightHere";
import { createSwapUI } from "./swapUI";
import { matView } from "./swapMatFloor";
import { showMat } from "./swapMatBuild";
import { betweenTwo } from "./swapPanel";
import { otherSide } from "./swaps";
import { swapsChanged } from "./swapsDoc";
import { onMat } from "./swapsHere";
import type { Held } from "./arms";
import { putOn } from "./closetHere";
import type { Garment } from "./garment";
import { whyStays, type Around } from "./armsHere";
import { noSeatWords } from "./armsBar";
import { Holding } from "./holding";
import type { MadeKind } from "./ore";
import type { PackLook } from "./backpack";
import { inArms } from "./orePack";
import { routeBars, routeKeeps } from "./routeKeeps";
import { TASTES, type Eating, type SnackKind } from "./snack";
import { createElectrolysisUI } from "./electrolysisUI";
import { FILLS_IN_S, showWater } from "./poolWater";
import { SWIM_FROM, iceToFill } from "./water";
import { clonesCost } from "./cloneCost";
import { isOfficialRoom } from "./defaultStation";
import { startVat } from "./vatJob";
import { showVatSite } from "./vatSiteBuild";
import { isQuad, tankIds, tanksAmong, vatOfTank, type VatTank } from "./vatSpots";
import { showQuadVatSite } from "./quadVatBuild";
import { createVatSiteUI } from "./vatSiteUI";
import { createBenchUI, type BenchUIDeps } from "./benchUI";
import { boxedName, hangsOutside, type BenchKind } from "./benchRecipes";
import { isMadeTool } from "./tools";
import { showBenches } from "./workbenchBuild";
import { showRug } from "./knitBuild";
import { RUG } from "./knit";
import { createKnittingUI } from "./knittingUI";
import { createSpinningUI } from "./spinningSession";
import { spinnerOf } from "./spinnerBuild";
import { knitPlacesOf } from "./knitBuild";
import { createSewingUI } from "./sewingUI";
import { createMachiningUI } from "./machiningUI";
import type { FitSaid } from "./handFitting";
import type { Stock } from "./machining";
import { metalTopOf } from "./metalLook";
import { createCutterUI } from "./cutterUI";
import { sewingTopOf } from "./sewingBuild";
import { vatStock } from "./vatStock";
import { sownOn, waterVisit } from "./waterDoc";
import { meltIce, waterIn } from "./waterHere";
import { fillingLine, meltRefusal } from "./waterPanel";
import { inTank } from "./hydrogen";
import type { GridPower } from "./stationPower";
import { roomEdit, canEditRoom } from "./editMode";
import { showHint } from "./hud";
// 🎉 Party props: the focused panels and the doc the moment lives in.
import {
  createCakeTableUI, createGiftBoxUI, createPartySpeakerUI,
  type PartyDeviceDeps,
} from "./partyUI";
import { getIdentityPub } from "./keypair";
import { getPlayerId, getPlayerName } from "./identity";
import { listContacts, getContact } from "./contacts";
// 📺 #186: the smart TV — its focused panel, the theatre, the room tick, the
// screen view the prop draws.
import { closeTvTheatre, isTvTheatreOpen, setTvScreenProvider, tvTheatreHint, updateTvPicture } from "./tvTheatre";
import { forgetTv, isTvKind, tickTvRoom, tvDriveArmed } from "./tvSession";
import { tvScreenView } from "./tvDoc";
import { tvMenu } from "./tvMenu";
// 🕹 #193: the arcade cabinet — its panel, the stage, the room tick, the
// attract card the prop draws.
import { createArcadeCabinetUI, type ArcadePanelView } from "./arcadeUI";
import { closeArcadeStage, isArcadeStageOpen, openArcadeStage } from "./arcadeStage";
import { forgetCabinet, tickArcadeRoom } from "./arcadeSession";
import { tickRomShare } from "./arcadeRomShare";
import { arcadeScreenView, builtInEntry, countBuiltInPlay, mySeat, nativeEntry, readCabinet, seatStatus } from "./arcadeDoc";
import { DoorDockingPortSystem } from "./docking";
import { VoxelCharacter, OUTLINE_MAT, snapTo8Ways } from "./voxelCharacter";
import { decodeStandingYaw } from "./network/protocol";
import { getOutfitById, saveOutfitId } from "./outfits";
import type { OutfitDef } from "./outfits";
import type { FoxLookParts } from "./foxLook";

/** 🦊 How a remote fox is drawn, from its player's entry (peerLooks.ts):
 *  its outfit and its own look, either of which may be unknown. */
export interface PeerDressParts {
  outfit: OutfitDef | null;
  look: FoxLookParts | null;
  /** 📞 On a phone call: the fox holds a phone to its ear (callCard.ts). */
  phone?: boolean;
  /** 🍅 What it is eating, while it does (snack.ts). */
  snack?: Eating;
  /** ✋ What it has in its arms (arms.ts). */
  arms?: Held;
  /** 🧵 The spool of yarn or roll of fabric in its paws (spoolHere.ts). */
  yarn?: MadeKind;
  /** 📖 It is reading that, a book (readingHere.ts). */
  reads?: true;
  /** 🧱 Or metal for a machine (blocksHere.ts). */
  blocks?: Stock;
  /** 🧑‍🏭 Out in space, the parts for a module that it builds by hand, and which one it is fitting (handFitting.ts). */
  fits?: FitSaid;
  /** 🎒 What there is to see of its backpack (backpack.ts). */
  pack?: PackLook;
  /** 🧵 What it wears (garment.ts). */
  wears?: Garment;
  /** 👩‍🚀 The SUIT STAND whose space suit it is in (suitsHere.ts), 📻 and what the phone on the chest of that shows. */
  suit?: string;
  radio?: ChestRadio;
}
import { buildOctagonHull } from "./octagonHull";
import { atlasHulls, buildUnderside, fittingAlone, mountedGroup, ownModule } from "./platedHull";
import { ROT_WALL, exteriorItems, findFreeExteriorSpot, isExteriorItem } from "./hull";
import type { OctagonHull, HullWallpapers, HullDoorOpening } from "./octagonHull";
import {
  readAllWindowLayout,
  subscribeWindowLayout,
} from "./windowLayoutDoc";
import {
  readAllWallpaper,
  subscribeWallpaperLayout,
} from "./wallpaperLayoutDoc";
import { resolveFloorWallpaper } from "./wallpaper";
import { airHockeyTheme } from "./airHockeyTheme";
import {
  readAirHockeyTheme,
  subscribeAirHockeyTheme,
} from "./airHockeyThemeDoc";
import {
  surfaceCenterWorld,
  surfaceBasis,
  collectWindowOpenings,
  WINDOW_BOX_THICKNESS,
} from "./windowLayout";
import { computeOctagonProfile } from "./hullSection";
import type { OctagonProfile, HullSurface } from "./hullSection";
import { getCameraYaw, getCameraForwardYaw, addStationBias, resetStationBias } from "./cameraRig";
import {
  blocksRoomView,
  boxCorners,
  EntryReveal,
  isoCameraDir,
  isoModuleTarget,
  isoVestibuleTarget,
  poseFootprint,
  type CamDir,
  type RoomHalf,
  type XZPoint,
} from "./isoSurroundings";

/** 🛢️☀️ What is on the outside of this module as it is drawn for its room: a
 *  fuel tank or a solar panel that is there, or all that the robots have in
 *  hand on one job. */
interface OutsideDrawing {
  view: { group: THREE.Group; dispose(): void };
  /** The same, for a job: its pieces go up one by one. */
  work: ModuleBuildView | null;
  job: ModuleBuild<HullBuild> | null;
  key: string;
  /** Below 0 until it is first drawn. */
  opacity: number;
  /** The floor plans of what is all outside a wall of the room; null with
   *  something among it over or under the room. */
  byWall: XZPoint[][] | null;
}

/**
 * A networked peer replica: a full fox rig plus interpolation state (issue #21
 * — remote players render as the avatar character, not a red sphere).
 */
interface RemoteAvatar {
  rig: VoxelCharacter;
  /** Latest network position (lerp target). */
  targetX: number;
  targetZ: number;
  /** Previous frame's rendered position — used for heading derivation. */
  lastX: number;
  lastZ: number;
  /** Sender-reported moving flag (movement tick flags bit0). */
  moving: boolean;
  /** #63: sender-reported seated flag (movement tick flags bit1). */
  seated: boolean;
  /** #63: seated world facing (tick yaw when seated) — orients the sit pose. */
  facing: number;
  /** 🛏️ sender-reported lie-down flag (tick flags bit2) — 'sleep' pose. */
  lying: boolean;
  /** 🛏️ berth elevation lerp target (BUNK_TOP_Y when tick flags bit3). */
  elevY: number;
  /** Last known 8-way facing (radians, π/4 steps). */
  heading: number;
  /** 👩‍🚀 Where it is outside the station, as far as its ticks have said (walkTick.ts), and the `now` that is drawn; else it is in the room. */
  walk?: Partial<WalkSeen> & { now?: Pick<WalkSeen, "x" | "y" | "z" | "yaw" | "pitch"> };
  /** 🧬 When it was last seen in a clone vat, while it is pale from that. */
  paleFrom?: number;
  /** 🏊 sender-reported swim flag (tick flags bit4) — 'swim' pose in the pool. */
  swimming: boolean;
  /** 🏊‍♂️ sender-reported dive flag (tick flags bit5) — mid parabolic arc. */
  diving: boolean;
  /** 🏊‍♂️ local arc clock (seconds since bit5 rose); null when not diving. */
  diveAge: number | null;
  /** 🏊‍♂️ replica y at arc start — the receiver replays its own parabola. */
  diveStartY: number;
  /** 🪑 The seat this peer is in or sliding onto (seatOccupancy), or null. */
  seatId: string | null;
  /** 🪑 When this client first saw that claim (performance.now ms). */
  seatSince: number;
  /** 🪑 The peer's latest movement-tick counter — breaks a seat clash. */
  seq: number;
  /** 🦊 What the rig wears: a key of the outfit and look its player's entry
   *  names (peerLooks.ts), null for the hue tint, undefined before it is
   *  dressed. */
  look?: string | null;
  /** 🍅 When it began to eat what its entry says, while that says so. */
  ateAt?: number;
  /** ✋ What its entry says is in its arms, or its paws, as text; "" for nothing. */
  arms?: string;
  /** The same, on its rig. */
  holding: Holding;
  /** 🎒 What its entry says there is to see of its backpack, as text; "" for nothing. */
  pack?: string;
  /** 🧵 What its entry says that it wears. */
  wears?: Garment;
  /** 👩‍🚀 …and the stand of the space suit that it is in, as far as that is whole. */
  suit?: string;
}

/** 🛑📐 #80: render each room as an OCTAGON barrel (walls + 45° roof + basement)
 *  instead of the flat open-top box. Now the DEFAULT hull — pass `?octagon=0` to
 *  fall back to the legacy flat box (e.g. to compare). Client-side render only;
 *  no wire/protocol change, so it stays compatible with any peer. */
const OCTAGON_HULL =
  new URLSearchParams(window.location.search).get("octagon") !== "0";

// 🚪 #91: "the wall physically facing a given wall" now lives in
// doorMatch.oppositeWallOf, beside the arrival chooser that is its only user.

/** Where a robot stands for its work, and the way it faces. */
interface RobotPost {
  x: number;
  z: number;
  faceAngle: number;
}

/** 📦 What is shown of the pieces that ore is kept in (updateCrates). */
const SHOWS: { [kind in FurnitureKind]?: (piece: THREE.Group, id: string) => void } = {
  "cargo-crate": (piece, id) => {
    const crate = crateOf(id);
    showCrate(piece, crate, crate && offersAt(crate));
  },
  "gas-can": (piece, id) => {
    const can = crateOf(id);
    showCan(piece, can, can && offersAt(can));
  },
  "gift-sack": (piece, id) => showSack(piece, crateOf(id)),
  "paper-plane": (piece, id) => showPlane(piece, crateOf(id), deckAt(FURNITURE, piece.position)),
  "swap-mat": (piece, id) => showMat(piece, onMat(id)),
  "knit-rug": (piece, id) => showRug(piece, crateOf(id)),
  "bunk-bed": (piece, id) => showDrawers(piece, drawersOf(id)),
  "storage-trunk": (piece, id) => showTrunk(piece, trunkAt(id)?.ore, madeToolsIn(id).map(({ kind }) => kind)),
  "bookshelf": (piece, id) => showShelf(piece, shelfAt(id)?.ore),
  "poster": (piece, id) => showPoster(piece, crateOf(id)?.ore),
  "banner": (piece, id) => showPoster(piece, crateOf(id)?.ore),
  "guest-book": (piece, id) => showGuestBook(piece, pagesOn(crateOf(id)?.ore)),
  "cargo-rack": (piece, id) => showRack(piece, freeBays(id), isMarkedOut(id)),
  "machine-rack": (piece, id) => showSlots(piece, emptySlots(id)),
  "computer-desk": (piece, id) => showFaxed(piece, faxesOn(id).length > 0),
  "suit-stand": (piece, id) => showSuitStand(piece, suitAt(id), wearerOf(id) !== null, suitAt(id).has("life-pack") ? gasIn(id) : null),
};

export class World {
  private scene: THREE.Scene;
  private player: Player;
  private platformGroup: THREE.Group;
  private stationPlanet: THREE.Mesh | null = null;
  private platformFloor: THREE.Mesh | null = null;
  /** 🛑📐 #80: XZ rectangles cut out of the solid floor (a pool sinks into the
   *  basement through the hole). Empty ⇒ a plain solid floor plane. */
  private floorHoles: Array<{ x0: number; z0: number; x1: number; z1: number }> = [];
  /** 🕳️ #80: arbitrary POLYGON holes cut from the floor (world XZ) — the pool's
   *  exact water outline, so no floor peeks over the organic water. */
  private floorHoleOutlines: Array<Array<{ x: number; z: number }>> = [];
  /** JSON of the last-applied floorHoles ("[]" = the initial solid floor) —
   *  skips redundant geometry rebuilds. */
  private floorHolesKey = "[]";
  /** A standalone demo hole (`?octagon=1&hole=1`), merged with the pool hole by
   *  refreshOutdoorFloor so both survive its rebuilds. */
  private demoFloorHole: { x0: number; z0: number; x1: number; z1: number } | null = null;
  private platformGrid: THREE.LineSegments | null = null;
  private platformElements: THREE.Object3D[] = [];
  private sideWalls: THREE.Mesh[] = [];
  /** 🚪 Glassy north wall backing the paired doors (no coverage rule). */
  private northWall: THREE.Mesh | null = null;
  /** 🔌 The robots in line at each charging dock (dockLine.ts). */
  private readonly dockLines = new DockLines();
  /** 🤖 #77C: service/croupier robots, keyed by the CHARGING-DOCK item id they
   *  belong to — one robot per placed dock. A room with NO dock has NO robot
   *  (owner request 2026-07-21: robots come ONLY from the docking system). */
  private robots = new Map<string, PoolWaiter>();
  /** 🤖↔🦊 Avatar spots the robots keep clear of, refilled every frame. */
  private robotAvatarSpots: Array<{ x: number; z: number }> = [];
  /** Route the live robots were built with — a change rebuilds them all. */
  private robotsPatrol: Array<[number, number]> | null = null;
  /** 🏋️ Cooldown (s) between row-formation escort walks, so a blocked path
   *  can't re-issue navigation every frame. */
  private coachEscortCooldown = 0;
  /** 🔇 Robot lines are held until this timestamp — stamped 1 s past every
   *  room entry so nothing barks during the load/entry flash. */
  private robotQuietUntil = 0;
  /** Edge detector for the player-entered-the-room moment (see above). */
  private hadActivePlayer = false;
  /** 🚀 The robot captain's lines said, per charging-dock robot (local,
   *  like the robot: each rider's copy speaks for itself), and the
   *  countdown (s) to the next reading of the timetable. */
  private pilotSpeech = new Map<string, PilotSpeech>();
  private pilotTimer = 0;
  /** 🏗️ What the robots are at here, by door, as last read (refreshBuilds);
   *  🔧 the modules of those that have begun to come apart; how many
   *  construction robots the room has; and the drawing of each module worked
   *  on, at the end of its door's tube. */
  private builds = new Map<string, ModuleBuild<DoorBuild>>();
  private openedUp: ReadonlySet<string> = new Set();
  private buildRobots = 0;
  private buildSites = new Map<string, { view: ModuleBuildView; key: string; roomId: string; pieces: FitPieces | null; footprint: XZPoint[]; opacity: number }>();
  /** ↔️ This module's own change of length, as last read; its drawing, once
   *  the end cap is coming off, with the equipment and the doors that go with
   *  the cap; and the job the robots have yet to say is done. */
  private lengthJob: ModuleBuild<LengthBuild> | null = null;
  private lengthSite: { view: LengthView; key: string; footprint: XZPoint[]; opacity: number; gear: string[]; doors: ReadonlySet<string> } | null = null;
  private lengthKnown: LengthBuild | null = null;
  /** 🧬 The clone vat that the robots build in this room, if they do, and the
   *  one they were at when the robots last spoke. */
  private vatJob: ModuleBuild<VatBuild> | null = null;
  private vatKnown: VatBuild | null = null;
  /** 🛢️☀️ The fuel tanks and solar panels outside this module, for the room,
   *  which draws no hull: each that is there by its side, and those the robots
   *  have in hand by their job; and the jobs of theirs last known of. */
  private outside = new Map<string, OutsideDrawing>();
  private outsideKnown = new Map<string, HullBuild>();
  /** What those robots last said, and the builds they last knew of. */
  private buildSaid: BuildAnnouncement | undefined;
  /** ⛏️ What each mining robot was at when it last said so, by its dock. */
  private readonly minersSaid = new Map<string, Doing>();
  private buildsKnown = new Map<string, ModuleBuild<DoorBuild>>();
  /** 🤖 #77B croupier: wall-clock ms of the last operator heartbeat write, and
   *  the last narration beat spoken per table (edge-detect one bubble per beat). */
  private croupierLastBeatAt = 0;
  private croupierNarrated = new Map<string, string>();
  /** 🧮 The computed tables' tick has thrown, and been told (once a session). */
  private computedTickWarned = false;
  /** 🤖 #77C / #69 G3: robot (dock key) → the table id it is currently
   *  operating. One robot per table, sticky (a bot keeps its table so bots don't
   *  swap frame to frame). The owner adds a charging dock per table game, so a
   *  floor of tables can each get their own dealer at its wheel-head / stickman. */
  private croupierAssign = new Map<string, string>();
  private morphProgress = 0;
  private isMorphing = false;
  private morphDuration = 2.0; // seconds
  private time = 0; // For animations
  // Spinning orbital rings above the platform
  private orbitRingOuter: THREE.Mesh | null = null;
  private orbitRingInner: THREE.Mesh | null = null;
  // Dynamic outer structural elements (Roof & complete outer hull walls for Level 3 visual context)
  private capsuleRoof: THREE.Mesh | null = null;
  private capsuleOuterWalls: THREE.Mesh[] = [];
  // 🛑📐 #80 S1: the octagon hull barrel (only built under the ?octagon=1 flag).
  private octagonHull: OctagonHull | null = null;
  /** 🚪 #159: what the live hull's door apertures were cut from (see
   *  hullDoorSignature) — lets a refresh skip an identical rebuild. */
  private octagonHullDoorSig = "";
  /** 🛰️ The hull's plates under the floor, over that barrel, for the room view. */
  private underside: { shell: ReturnType<typeof buildUnderside>; key: string } | null = null;
  /** 📐 shapeSignature() when reconcileRoomShape last followed the room, and
   *  the size the platform stands at. */
  private shapeSig = "";
  private builtHalf: RoomHalf = { halfX: 6, halfZ: 6 };
  /** 📐 followRoomShift gave the room new numbers, and what is worked out from
   *  them is still to follow, even in a room of the same size: two changes can
   *  be heard of at once. */
  private measureMoved = false;
  /** 🚪 #159: the apertures may be stale — the docking system said a frame
   *  moved or vanished, or a door began to open or finished closing
   *  (onDoorApertureChange). Settled once per frame in update(), so a join
   *  that opens three doors in one tick re-cuts the hull once. */
  private hullDoorsDirty = false;
  /** 🛑🛰️ #80 S5: the STATION seen from inside — neighbour module octagon shells
   *  + their connector tubes, posed around the current room; shown ONLY in first
   *  person (update() gate) so looking OUT a window shows the real station. */
  private fpNeighbourShells: THREE.Group | null = null;
  // 🪟 #80 S4: invisible click-boxes for the placed windows, by id — the
  // edit-mode raycast index (material.visible:false, still raycasts), so a
  // window is selectable + removable like a door. Rebuilt with the hull.
  private windowGroups: Map<string, THREE.Group> = new Map();
  // 🪟 #80: `skylight` furniture PANEL meshes (not lights) — they follow the
  // octagon roof cutaway (shown in first person, hidden in the iso view), so a
  // ceiling skylight doesn't float on the "roof" looking in. Rebuilt on reconcile.
  private skylightMeshes: THREE.Mesh[] = [];
  // Active interactive docking doors subsystem
  public dockingSystem: DoorDockingPortSystem | null = null;
  // ── Adapter transit (T1 of issue #30) ───────────────────────────────────────
  /**
   * Room-swap driver, wired by main.ts (callback pattern — world must not
   * import main). Receives the paired door's seed string and the departure
   * door id when the avatar reaches the vestibule hold point (mid-HOLD).
   * Transit is only offered on paired doors when this is non-null.
   */
  public onAdapterTransit:
    | ((seed: string, departureDoorId: string) => void)
    | null = null;
  /**
   * Transit-latch mirror, wired by main.ts beside onAdapterTransit (review
   * fix F4): true while a swap is in flight. A paired-door click then falls
   * through to the normal peek round-trip — beginTransit would spawn a
   * vestibule whose swap request the busy driver silently drops (never
   * completed, never failed, never disposed).
   */
  public isTransitBusy: (() => boolean) | null = null;
  /**
   * 🗺️ #192: the holotable's BEAM INTO, wired by main.ts like
   * onAdapterTransit. `roomPassFor` names the pass this install holds for a
   * room (none: no beam); `onBeamInto` enters a room by its pass, the ACCESS
   * beam, so the table reaches no room the ACCESS app couldn't. It runs at
   * the click, with `afterStepBack` to beam once the table has let you go.
   */
  public roomPassFor: ((roomId: string) => string | undefined) | null = null;
  public onBeamInto:
    | ((seed: string, afterStepBack: (go: () => void) => void) => void)
    | null = null;
  /**
   * Persistent gangway vestibules, one per PAIRED door (#51). Spawned the
   * frame a door's pairing completes, resting lightly translucent and
   * solidifying as the player approaches; disposed on unpair / morph restart.
   * A transit rides the SAME instance (no separate transit vestibule) — the
   * 'cycling'/'fault' lights only run while the transit is in flight.
   */
  /** Keyed by DOOR ID — cardinal or free `d:`; a vestibule needs only a pose. */
  private pairedVestibules: Map<string, THREE.Group> = new Map();
  /** Door whose vestibule is lit for an in-flight transit, or null. */
  private transitVestibuleDoorId: string | null = null;
  /** 🚪 #91: tubes of removed doors awaiting a safe frame to dispose. */
  private orphanVestibules: Set<string> = new Set();
  /** Resting opacity of a paired-door vestibule when the player is far.
   *  0 — the ghost gangways read as a pile of dark capsules outside the
   *  walls (owner request: remove them from view); the tube still fades in
   *  on approach and goes solid during a transit. */
  private static readonly VESTIBULE_BASE_OPACITY = 0;
  /** Proximity fade range (m from the door's front stand-point). */
  private static readonly VESTIBULE_FADE_RANGE = 4.0;
  /** 🏙️ The door whose tube the pointer rests on in the iso room view (out
   *  past the floor grid — main.ts's hover pass), or null. */
  private hoveredVestibuleDoorId: string | null = null;
  /** 🏙️ The room-entry reveal: everything around the room solid for a moment
   *  on arrival, then the near side fades (isoSurroundings.ts). */
  private surroundReveal = new EntryReveal();
  /** 🏙️ The room the reveal last started for, and last frame's zoom level
   *  (a step in from the station view counts as entering). */
  private surroundRoomId = "";
  private surroundLastZoom = 0;
  /** 🏙️ Each neighbour shell's current opacity, by room id, so a rebuild of
   *  the shells (every atlas change) carries on where the last one was. */
  private shellOpacity = new Map<string, number>();
  /** 🏙️ Scratch box for a tube's footprint (one per frame per tube). */
  private readonly vestibuleBox = new THREE.Box3();
  /** 🏙️ How fast something fades AWAY in the iso room view (per second);
   *  coming in uses the faster 6. Slow enough that the near side is seen to
   *  fade after the entry reveal. */
  private static readonly ISO_FADE_OUT_RATE = 3;
  // Lobby furniture (fades in to full opacity)
  private furnitureMeshes: THREE.Mesh[] = [];
  private furnitureLights: Array<{
    light: THREE.PointLight;
    targetIntensity: number;
  }> = [];
  /** One group per furniture item, keyed by item id (selection/movement — E2+). */
  public furnitureGroups: Map<string, THREE.Group> = new Map();
  /** The room's first furniture is drawn (a room may hold none later). */
  private furnitureBuilt = false;
  /** Live wall-computer screens, keyed by item id (M1 — driven at ~1 Hz). */
  private wallScreens: Map<string, WallScreenHandle> = new Map();
  /** Accumulator for the 1 Hz wall-screen status redraw. */
  private screenStatusTimer = 0;
  /** Holo-ring spinners (M4 map table) — meshes tagged userData.holoSpin. */
  private holoSpinners: Array<{ mesh: THREE.Mesh; speed: number }> = [];
  /** 🔮 Map-table holograms (#251), keyed by item id — driven every frame. */
  private mapHolograms: Map<string, MapHologramHandle> = new Map();
  /** Animated trunk lids, keyed by item id (TR2 — driven every frame). */
  private trunkLids: Map<string, TrunkLidHandle> = new Map();
  /** 🧬 Clone-vat tanks, keyed by item id (driven every frame like the lids). */
  private cloneVats: Map<string, CloneVatHandle> = new Map();
  private slotMachineVisuals: Map<string, SlotMachineVisualHandle> = new Map();
  /** ⛓️🥣 Faucet dish fixtures, keyed by item id — pushed the room's last
   *  faucet status at ~1 Hz (jar level, mojos in the dish, pending spend). */
  private faucetDishes: Map<string, FaucetDishHandle> = new Map();
  /** 🖍 Chalkboards: driven every frame (timers and face), and handed to the
   *  focused board's session. */
  private chalkboards: Map<string, ChalkboardHandle> = new Map();
  /** 🖥 Retro computer desks: driven every frame (the tube's picture), and
   *  handed to the focused desk's terminal, which docks the phone in it. */
  private crtDesks: Map<string, CrtDeskHandle> = new Map();
  /** 🏠 main.ts installs the player's home as seen from a room, for the clone
   *  vat's panel (#79); null where the room can't be one. */
  public playerHome: ((roomId: string) => CloneVatHome | null) | null = null;
  /** ⛓️🥣 main.ts installs the node request path (NetworkProvider.requestFaucet)
   *  so the dish screen can ask for status / take / give. */
  public onFaucetRequest: ((op: FaucetOp, amount?: number) => FaucetRequestTicket) | null = null;
  /** 🍅 main.ts tells the others in the room what our fox eats. */
  public onEat: ((kind: SnackKind) => void) | null = null;
  /** 🧑‍🏭 Outside in a suit, the player has these parts for a module with them now, or none (main.ts tells the others). */
  public onFit: ((said: FitSaid | null) => void) | null = null;
  /** ⛓️ main.ts installs the network the local node's fingerprint resolved
   *  (`chia_net`; `undefined` before any fingerprint was read), so the dish
   *  screen shows a status's network only when the fingerprint agrees. */
  public faucetChiaNet: (() => ChiaNetwork | null | undefined) | null = null;
  /** ⛓️ main.ts installs whether Chia is off on this computer (the same
   *  fingerprint's `chia_lane`), so the dish screen says so and offers
   *  nothing while it is. */
  public faucetChiaLane: (() => ChiaLane | undefined) | null = null;
  private seatedSlotSession: { itemId: string; ui: DeviceUI } | null = null;
  /** 🪙 Coin-pusher cabinets (issue #135) — animated pusher bar + rebuilt chip
   *  piles from shared state each frame. Same driven-every-frame idiom as the
   *  slot-machine visuals; the userData key on the upper platform mesh carries
   *  the handle so the traversal below picks it up. */
  private coinPusherVisuals: Map<string, CoinPusherVisualHandle> = new Map();
  /** 📺 Smart-TV screens (#186), keyed by item id — redrawn at ~2 Hz from
   *  the room record (tvDoc.tvScreenView); the handle dedupes identical views. */
  private tvScreens: Map<string, TvScreenHandle> = new Map();
  /** Accumulator for the 2 Hz TV drive (screens, lease renewals, the picture). */
  private tvTimer = 0;
  /** 🕹 Arcade cabinet screens (#193), keyed by item id — redrawn at ~2 Hz
   *  from the room record (arcadeDoc.arcadeScreenView), on the TV's timer. */
  private arcadeScreens: Map<string, ArcadeScreenHandle> = new Map();
  /** 🕹️ Arcade-cabinet screens — painted only by a focused cabinet's UI. */
  private arcadeCabinetVisuals: Map<string, ArcadeCabinetVisualHandle> = new Map();
  public onFirstPersonSeat: ((faceAngle: number) => void) | null = null;
  /** 🚶🧭 Arrival through a door: turn a first-person look to this heading
   *  (straight into the room, perpendicular to the frame). main.ts wires it
   *  to the zoom view, which ignores it outside first person. */
  public onFirstPersonArrival: ((yaw: number) => void) | null = null;
  /** 🚪🔒 Walking a tube, or over to something clicked (#328): ease a
   *  first-person look toward this heading, `ease` seconds the time constant. */
  public onFirstPersonSteer: ((yaw: number, dt: number, ease?: number) => void) | null = null;
  /** 🚪🔒 The first-person look's heading (null outside first person). */
  public getFirstPersonHeading: (() => number | null) | null = null;
  public onRequestRoomView: ((onReady: () => void) => void) | null = null;
  /** 🧬 Boot spawn queued at morph-complete, run at the first room-level view. */
  private pendingVatSpawn = false;
  /** 🧬 The vat item the clone is bound to (its ceremony, or its pending
   *  seal) — the clone follows it if the vat is moved mid-ceremony. */
  private activeVatId: string | null = null;
  /** 🧬 The line at the vats (vatLine.ts), which main.ts keeps: the vat that is
   *  the player's now, null while they wait for one, undefined where the room
   *  has no line. */
  public vatTurn: (() => string | null | undefined) | null = null;
  /** 🧬 …what becomes of their turn: the tank drains around them, they are clear
   *  of its door, or they went without one after all. */
  public onVatStep: ((step: "in" | "out" | "gone", vatId: string) => void) | null = null;
  /** 🧬 …and the others who have a vat of this room. */
  public vatGuests: (() => readonly VatGuest[]) | null = null;
  /** 🎬 The camera is in the room, though this is no first person: its walls are
   *  all there (arrivalSequence.ts, the first look out of the vat). */
  public seenFromInside = false;
  /** 🧬 Seconds left of the player's wait for a vat in this room, unseen; 0 for none. */
  private vatWait = 0;
  /** 🧬 Whose turn each vat plays that another player comes out of. */
  private readonly guestTurns = new Map<string, string>();
  /** 🧬 True once the queued spawn has seen the exterior boot view (zoom ≥ 3)
   *  — the PRIMARY arming signal: the reveal then fires on the zoom-in
   *  transition, however long the v0.32.20 auto-boot's join-under-intro takes
   *  to flip the view (a fixed grace lost that race on slow joins and the
   *  ceremony played unseen behind the intro). */
  private vatSawExterior = false;
  /** 🧬 Fallback arming grace for paths where no exterior boot ever flips the
   *  zoom (legacy boots, missing multiScaleZoom) — long, because it only
   *  exists so the clone can't be held forever. */
  private pendingVatSpawnGrace = 0;
  /** Flippable game-table tops, keyed by item id (#45 — driven every frame). */
  private gameTableTops: Map<string, GameTableTopHandle> = new Map();
  /** 💃 Dance-floor light waves, keyed by item id (driven every frame). */
  private propAnims: Map<string, PropAnimHandle> = new Map();
  /** 🏒 Air-hockey table visuals, keyed by item id — filed here, then handed
   *  to the session layer, which drives them (airHockeyFrame). */
  private airHockeyVisuals: Map<string, AirHockeyVisualHandle> = new Map();
  /** 🐊 Insatiable-alligators table visuals (#185), keyed by item id — filed
   *  here, then handed to the session layer, which drives them. */
  private alligatorsVisuals: Map<string, AlligatorsVisualHandle> = new Map();
  /** 🎲🎡 #226: craps / roulette table pieces, keyed by item id — driven every
   *  frame by casinoTablesFrame. */
  private casinoTableVisuals: Map<string, CasinoTableVisualHandle> = new Map();
  /** Unsubscribe for the #45 board-mirror games listener — held so a
   *  createPlatform re-run (morph restart) swaps the listener instead of
   *  stacking a duplicate. */
  private unsubscribeGameBoards: (() => void) | null = null;
  // Atmosphere effects (animated each frame)
  private particleGeo: THREE.BufferGeometry | null = null;
  private particlePositions: Float32Array | null = null;
  private particleMat: THREE.PointsMaterial | null = null;
  /** The cool light along the -x wall. */
  private wallFill: THREE.PointLight | null = null;
  // ⚡ Too little power (powerState.ts)
  private readonly dimmer = new Dimmer();
  /** How far the lights are down: 0 not at all, 1 all the way. */
  private darkness = 0;
  /** The machines that went off for it, by item id (updateDead). */
  private dead: ReadonlySet<string> = new Set();
  // ── 💦 One-shot splash bursts (pool water entry) ──────────────────────────
  private splashes: Array<{
    points: THREE.Points;
    geo: THREE.BufferGeometry;
    mat: THREE.PointsMaterial;
    vel: Float32Array;
    age: number;
    life: number;
  }> = [];
  /** Invisible plane covering the walkable floor — used as the raycast target. */
  private clickPlane: THREE.Mesh | null = null;
  /** 🏝️ Stored floor material for dynamic outdoor/lobby theme swap. */
  private floorMat: THREE.MeshStandardMaterial | null = null;
  /** Original lobby wood texture — saved once, restored on return from outdoor room. */
  private woodTex: THREE.Texture | null = null;
  /** Lazy-created outdoor stone tile texture (created on first outdoor entry). */
  private outdoorFloorTex: THREE.Texture | null = null;
  private sandFloorTex: THREE.Texture | null = null;
  /** Lazy-created casino carpet texture (created on first casino entry). */
  private casinoFloorTex: THREE.Texture | null = null;
  /** 🖼️ issue 326: which floor the room's THEME gives it (applyRoomVisuals),
   *  kept so applyFloorLook can put it back when a room-floor covering is
   *  cleared. A covering painted on the floor wins over it. */
  private themeFloor: "wood" | "sand" | "stone" | "carpet" = "wood";
  /** 🏊 Legacy hull (no octagon) only: the floor is hidden because a SWIM
   *  pool's deck slabs are the flooring. Decided by what the room CONTAINS
   *  (refreshOutdoorFloor), never by its theme — deriving it from the theme
   *  hid the beach's sand floor under the party set every frame (Copilot
   *  review, PR #169). The render loop reads it when restoring the interior. */
  private legacyDeckHidesFloor = false;
  /** 🌌 True while the active room's THEME is 'outdoor-deck' (space seen through
   *  the glass ceiling + warm bright light). Drives the space backdrop
   *  visibility toggle in applyRoomVisuals. (The legacy floor visibility is
   *  legacyDeckHidesFloor's, from the furniture, not this flag's.) */
  private isOutdoorDeck = false;
  /** 🪐 Overhead ocean-planet for the outdoor-deck backdrop — the "beach" world
   *  the station orbits, seen up through the skylights. Built once, spun slowly,
   *  shown only for the deck theme. */
  private deckPlanet: THREE.Group | null = null;
  /** 🎰 Edit-mode-only floor rings marking table STANDING positions (#76): one
   *  ring per STANDS slot (amber = reserved wheel-head, cyan = open), shown
   *  ONLY while room-editing so the owner sees where the stand slots land as a
   *  table is moved. A reused pool of rings; positioned from STANDS each frame. */
  private standMarkers: THREE.Group | null = null;
  /** 🚪 Set once room visuals have been applied, so refreshDoorSigns knows the
   *  room is ready. It used to carry which of the two flagship rooms we were
   *  standing in, for signage that asserted room types — see refreshDoorSigns. */
  private doorSignContext: {
    returnDoorId?: DoorId;
  } | null = null;
  /** 🪧 AUTHORED door signs — door id → its plaque, built from the room's own
   *  `doorLayout` records. These are THE door signs now (the four built-in
   *  POOL/CASINO/LOBBY plaques retired with the room types): created and
   *  destroyed as the owner types, and a free `d:` door gets one exactly like
   *  a cardinal does. Each group stashes `userData.labelText` so a re-render
   *  only redraws the canvas when the text actually changed. */
  private doorLabelSigns = new Map<string, THREE.Group>();
  /** Casino-only marquee and colored ceiling lights (lazy-built). */
  private casinoDecor: THREE.Group | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    // 🕹🕹 Which cabinets run one of their own games: the double-wide one,
    // when its game (the owner's pick) is one.
    setNativeCabinetGameReader((itemId) =>
      this.arcadeSeats(itemId) === 4 ? nativeEntry(readCabinet(itemId).game)?.id ?? null : null);
    // 📺 The theatre puts its picture on the set's own screen.
    setTvScreenProvider((itemId) => this.tvScreens.get(itemId));
    this.platformGroup = new THREE.Group();
    this.platformGroup.position.set(0, 0, 0);
    this.scene.add(this.platformGroup);

    // Create the station as a mini planet initially
    this.createStationPlanet();

    // Create player (will be shown after morph)
    this.player = new Player(this.scene);
    this.player.mesh.visible = false;

    // 🤖 #77C s3: re-drive robot routines the instant a dock console edit syncs
    // (no furniture reconcile needed). Lifetime subscription (one World).
    // 🔌 A robot added to a dock, moved to another or sent away shows at once.
    subscribeRobot(() => (this.robotsPatrol ? this.reconcileRobots(this.robotsPatrol) : this.applyRobotRoutines()));

    // 💦 Pool water entry → splash burst at the surface (big = dive landing).
    this.player.onWaterEntry = (x, y, z, big) => this.spawnSplash(x, y, z, big);
    this.player.poolLacks = (x, z) => this.poolLacks(x, z);
    this.player.onSeatSettled = (seat) => {
      if (seat.firstPerson) this.onFirstPersonSeat?.(seat.faceAngle);
    };
    // 🪑 One person per seat: the walk re-checks on arrival, because someone
    // can sit down while we are on the way.
    // ✋ And another tab can have put something in the player's arms by then.
    this.player.seatGate = (seat) => (World.armsHint(seat) ? null : this.freeSeatForLocal(seat));
    this.player.onSeatRefused = (seat) => showHint(World.armsHint(seat) ?? World.seatTakenHint(seat));

    // Furniture layout sync (issue #60 E4): reconcile the local room to the
    // shared `furniture` map whenever it changes. Subscribed ONCE here (not per
    // morph) — furnitureDoc re-notifies on every room (re)bind, and reconcile
    // is a no-op until the platform exists (empty map / no groups yet).
    subscribeFurniture(() => this.reconcileFurniture(readAllFurniture()));

    // Door-pairing sync (issue #64): reconcile docked-module pairings from the
    // shared `doors` map whenever it changes. Subscribed ONCE here — doorsDoc
    // re-notifies on every room (re)bind, and reconcile is a no-op until the
    // docking system exists.
    subscribeDoors(() => this.reconcileDoors(readAllDoors()));

    // Door-LAYOUT sync (#28 S4): reconcile WHICH doors the room has from the
    // shared `doorLayout` map. Subscribed ONCE here — doorLayoutDoc re-notifies
    // on every room (re)bind, and reconcile no-ops until the docking system
    // exists / the map is seeded (un-migrated rooms keep the cardinal defaults).
    subscribeDoorLayout(() => this.reconcileDoorLayout(readAllDoorLayout()));
    // 🪟 #80: rebuild the octagon hull (holes + glass) when windows change.
    subscribeWindowLayout(() => this.reconcileWindowLayout());
    // 🖼️ #80 S6: rebuild the hull (wall coverings) when wallpaper changes.
    subscribeWallpaperLayout(() => this.reconcileWallpaper());
    // 🎨 #184: repaint air-hockey tables when their colour skins change.
    subscribeAirHockeyTheme(() => this.reconcileAirHockeyTheme());
    // 🗄 Move the computer desks' items (webcam, headphones) when they move,
    // and list the programs that are on each computer.
    subscribeDeskGear(() => {
      for (const [itemId, desk] of this.crtDesks) {
        desk.setPlaces(readDeskPlaces(itemId));
        desk.setDrawerLocked(readDrawerLocked(itemId));
        desk.setPrograms(deskPrograms(itemId));
        desk.setPrinting(readPrinting(itemId));
      }
    });

    console.log("✅ World initialized - Station planet ready");
  }

  /**
   * Create station as a mini planet hanging on the galaxy spiral
   */
  private createStationPlanet() {
    // Load Mars texture
    const textureLoader = new THREE.TextureLoader();

    // Create a small glowing planet (Mars-style station)
    const planetGeometry = new THREE.SphereGeometry(2, 64, 64);
    const planetMaterial = new THREE.MeshStandardMaterial({
      roughness: 0.9,
      metalness: 0.1,
      emissive: 0x331100,
      emissiveIntensity: 0.2,
    });

    // Load Mars texture asynchronously
    textureLoader.load(
      "/assets/mars.png",
      (texture) => {
        // Nearest-neighbour keeps the texture crisp in the pixelated renderer.
        texture.minFilter = THREE.NearestFilter;
        texture.magFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        planetMaterial.map = texture;
        planetMaterial.needsUpdate = true;
        console.log("✅ Mars texture loaded");
      },
      undefined,
      (_error) => {
        console.warn("⚠️ Mars texture not found, using fallback color");
        planetMaterial.color.setHex(0xd84315);
      },
    );

    this.stationPlanet = new THREE.Mesh(planetGeometry, planetMaterial);
    this.stationPlanet.position.set(0, 0, 0);
    this.platformGroup.add(this.stationPlanet);

    // Add subtle atmosphere glow (Mars-like)
    const glowGeometry = new THREE.SphereGeometry(2.15, 32, 32);
    const glowMaterial = new THREE.MeshBasicMaterial({
      color: 0xff6644,
      transparent: true,
      opacity: 0.15,
      side: THREE.BackSide,
    });
    const glow = new THREE.Mesh(glowGeometry, glowMaterial);
    this.stationPlanet.add(glow);

    // Add ring around planet (station orbit ring)
    const ringGeometry = new THREE.RingGeometry(2.5, 2.7, 64);
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0x1e88e5,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.rotation.x = Math.PI / 2;
    this.stationPlanet.add(ring);

    // Add subtle point light (Mars doesn't emit much light)
    const planetLight = new THREE.PointLight(0xff6633, 0.3, 15);
    planetLight.position.set(0, 0, 0);
    this.stationPlanet.add(planetLight);

    // Orbital rings — children of Mars so they follow its position
    this.orbitRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.22, 20, 80),
      new THREE.MeshBasicMaterial({
        color: 0x00ffee,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.orbitRingOuter.rotation.x = Math.PI * 0.28; // tilted orbital plane
    this.stationPlanet.add(this.orbitRingOuter);

    this.orbitRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(2.5, 0.16, 20, 80),
      new THREE.MeshBasicMaterial({
        color: 0xff8800,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.orbitRingInner.rotation.x = -Math.PI * 0.18;
    this.orbitRingInner.rotation.z = Math.PI * 0.12;
    this.stationPlanet.add(this.orbitRingInner);

    console.log(
      "✅ Station planet created (Mars-style) - hanging on galaxy spiral",
    );
  }

  /**
   * Create the full platform (called during morph)
   */
  private createPlatform() {
    // 🧱 #66 R1: the room is a rectangle of half-extents (halfX, halfZ); floor
    // + shell derive from these. Default 2×2 room ⇒ {6,6} ⇒ 12×12, reproducing
    // every legacy literal below bit-for-bit.
    const { halfX, halfZ } = roomHalfExtents();
    this.builtHalf = { halfX, halfZ };

    // Floor - warm light oak herringbone wood (solid, minus any pool holes)
    const floorGeometry = this.makeFloorGeometry();

    // Build a canvas herringbone wood texture
    const makeWoodTexture = (): THREE.CanvasTexture => {
      const CW = 512,
        CH = 512;
      const cv = document.createElement("canvas");
      cv.width = CW;
      cv.height = CH;
      const ctx = cv.getContext("2d")!;

      // plank tile: 96px wide × 32px tall
      const PW = 96,
        PH = 32,
        GAP = 2;
      // base fill
      ctx.fillStyle = "#D4A86A";
      ctx.fillRect(0, 0, CW, CH);

      const drawPlank = (
        x: number,
        y: number,
        w: number,
        h: number,
        seed: number,
      ) => {
        // base plank colour — vary slightly per plank for realism
        const v = (seed % 5) * 8;
        const r = 196 + v,
          g = (154 + v * 0.6) | 0,
          b = (88 + v * 0.3) | 0;
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x + GAP, y + GAP, w - GAP, h - GAP);
        // grain lines
        ctx.strokeStyle = `rgba(0,0,0,0.07)`;
        ctx.lineWidth = 0.8;
        for (let i = 1; i < 4; i++) {
          const gx = x + GAP + (w - GAP) * (i / 4);
          ctx.beginPath();
          ctx.moveTo(gx, y + GAP);
          ctx.lineTo(gx + 2, y + h);
          ctx.stroke();
        }
        // highlight top edge
        ctx.fillStyle = "rgba(255,255,230,0.12)";
        ctx.fillRect(x + GAP, y + GAP, w - GAP, 3);
        // shadow bottom edge
        ctx.fillStyle = "rgba(0,0,0,0.10)";
        ctx.fillRect(x + GAP, y + h - 3, w - GAP, 3);
      };

      // Herringbone: alternating horizontal and vertical planks in 2×1 tiles
      const TW = PW,
        TH = PH; // horizontal plank size
      let seed = 0;
      for (let row = -1; row * TH < CH + TH; row++) {
        for (let col = -1; col * TW < CW + TW; col++) {
          const tx = col * TW,
            ty = row * TH;
          if ((row + col) % 2 === 0) {
            // horizontal plank
            drawPlank(tx, ty, PW, PH, seed++);
          } else {
            // vertical plank (rotated: tall and narrow)
            drawPlank(tx, ty, PH, PW, seed++);
          }
        }
      }

      const tex = new THREE.CanvasTexture(cv);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      // Point (nearest-neighbour) sampling — preserves sharp pixel edges when
      // the low-res framebuffer is scaled up by the pixelation pass.
      tex.minFilter = THREE.NearestFilter;
      tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      return tex;
    };

    const floorMaterial = new THREE.MeshStandardMaterial({
      map: makeWoodTexture(),
      roughness: 0.78,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
    });
    this.floorMat = floorMaterial; // 🏝️ kept for applyRoomVisuals swaps
    this.woodTex = floorMaterial.map; // save original wood texture for restoration
    this.platformFloor = new THREE.Mesh(floorGeometry, floorMaterial);
    this.platformFloor.rotation.x = -Math.PI / 2;
    this.platformGroup.add(this.platformFloor);
    this.applyFloorLook();

    // 🛑📐 #80: pool-hole cutter — exposed for testing + a demo hole under
    // `?octagon=1&hole=1` (the floor is solid otherwise). The pool furniture /
    // template will drive this for real in a later slice.
    (
      window as unknown as {
        __ssfSetFloorHoles?: (
          h: Array<{ x0: number; z0: number; x1: number; z1: number }>,
        ) => void;
      }
    ).__ssfSetFloorHoles = (h) => this.setFloorHoles(h ?? []);
    if (
      OCTAGON_HULL &&
      new URLSearchParams(window.location.search).get("hole") === "1"
    ) {
      this.demoFloorHole = {
        x0: -halfX + 1,
        z0: -halfZ + 1.5,
        x1: -0.6,
        z1: halfZ - 1.5,
      };
      this.refreshOutdoorFloor();
    }

    // ── Click-navigation plane ────────────────────────────────────────────────
    // Invisible horizontal plane covering the walkable floor used as the
    // raycast hit target for point-and-click navigation.
    const clickMat = new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.DoubleSide,
    });
    this.clickPlane = new THREE.Mesh(this.makeClickGeometry(), clickMat);
    this.clickPlane.position.y = 0.005; // just above the floor
    this.clickPlane.userData = { isTile: true };
    this.platformGroup.add(this.clickPlane);

    // The 1 m floor grid (invisible by default; room edit shows it). Drawn
    // over the floor's own shape, so a cupola end's cut corners have none.
    this.platformGrid = new THREE.LineSegments(
      this.makeGridGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }),
    );
    this.platformGrid.position.y = 0.01;
    this.platformGrid.visible = false;
    this.platformGroup.add(this.platformGrid);

    // (Retired: the amber corner floor markers and the blue platform-edge
    //  bars. Both drew a "platform boundary" that the room no longer has —
    //  the octagon hull's walls are the edge — and both stood in the outer
    //  ring of floor that is now walkable, so they read as junk underfoot.)
    // 🛑📐 #80 S1: the octagon hull REPLACES the two flat interior side walls
    // with the full barrel (walls + 45° roof + basement) when previewing.
    // The exterior capsule (zoom ≥ 3) is left untouched either way.
    if (OCTAGON_HULL) {
      this.addOctagonHull();
    } else {
      this.addSideWalls();
    }
    this.addCapsuleOuterStructure();
    // 🛑🛰️ #80 S5: the station-through-the-window shells (neighbour modules +
    // connector tubes). Built here so a morph restart re-poses them; shown only
    // in first person by the update() gate.
    this.addFpNeighbourShells();
    this.addLobbyFurniture();
    this.addAtmosphereEffects();

    // Construct and build 4-Directional sliding door docking ports natively!
    this.initializeDockingPorts();

    // Floor-plan work: initial north-door state honors the (default) fireplace
    // position — and the local owner's move path re-runs this via reconcile.
    this.updateNorthDoorForFireplace();
    this.updateSideWallCoverage();

    // 🪟 The view outside (owner request): a distant planet + its glow hang
    // off the room's open/left side — what you see through a window-wall's
    // glass (or an opened wall) at ROOM level, without waiting for zoom 3.
    {
      const ambient = new THREE.Mesh(
        new THREE.SphereGeometry(16, 32, 24),
        new THREE.MeshStandardMaterial({
          color: 0x2a5a8f,
          roughness: 0.9,
          metalness: 0.05,
          emissive: 0x0c2038,
          emissiveIntensity: 0.55,
        }),
      );
      ambient.name = "ambientPlanet";
      ambient.position.set(-70, -10, -28);
      this.platformGroup.add(ambient);
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(16.8, 32, 24),
        new THREE.MeshBasicMaterial({
          color: 0x7fb8ff,
          transparent: true,
          opacity: 0.08,
          side: THREE.BackSide,
        }),
      );
      glow.name = "ambientPlanetGlow";
      glow.position.copy(ambient.position);
      this.platformGroup.add(glow);
    }

    // 🪐 Overhead OCEAN-PLANET for the outdoor-deck theme: a big blue world the
    // station orbits, hanging high in the +y sky so it's seen up through the
    // skylights (and looms in the upper backdrop at the iso view). Its ocean
    // blue is the "beach" note while staying 100% space-consistent. fog=false
    // so it stays crisp; hidden until applyRoomVisuals flips the deck theme on.
    {
      const deck = new THREE.Group();
      deck.name = "deckPlanet";
      const planet = new THREE.Mesh(
        new THREE.SphereGeometry(60, 48, 36),
        new THREE.MeshStandardMaterial({
          color: 0x2f6aa0,
          roughness: 0.85,
          metalness: 0.04,
          emissive: 0x143a63,
          emissiveIntensity: 0.6,
          fog: false,
        } as THREE.MeshStandardMaterialParameters & { fog: boolean }),
      );
      // Faint swirled cloud band (a lighter shell, additive-ish via low opacity).
      const clouds = new THREE.Mesh(
        new THREE.SphereGeometry(60.6, 48, 36),
        new THREE.MeshStandardMaterial({
          color: 0xbfe4ff,
          roughness: 1.0,
          metalness: 0.0,
          transparent: true,
          opacity: 0.16,
          fog: false,
        } as THREE.MeshStandardMaterialParameters & { fog: boolean }),
      );
      // Soft atmosphere halo.
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(64, 48, 36),
        new THREE.MeshBasicMaterial({
          color: 0x7fc8ff,
          transparent: true,
          opacity: 0.14,
          side: THREE.BackSide,
          fog: false,
        } as THREE.MeshBasicMaterialParameters & { fog: boolean }),
      );
      deck.add(planet, clouds, halo);
      // High and toward the back so it's seen up through the skylights in first
      // person AND looms in the upper backdrop at the iso view.
      deck.position.set(14, 60, -84);
      deck.visible = false;
      this.deckPlanet = deck;
      this.platformGroup.add(deck);
    }

    // (orbital rings live on the Mars sphere — created in createStationPlanet)
  }

  /**
   * Add transparent side walls on the left (X=-6) and right (X=+6) sides.
   */
  private addSideWalls() {
    // 🧱 #66 R1: the left wall runs the full Z span (2·halfZ); the north wall
    // runs the full X span (2·halfX). Default 2×2 room ⇒ both 12.
    const { halfX, halfZ } = roomHalfExtents();
    const wallDepth = 2 * halfZ; // left/right wall run (Z)
    const wallSpanX = 2 * halfX; // north wall run (X)
    const wallHeight = 4;
    const wallThick = 0.35;
    const wallY = wallHeight / 2;

    // ── 🧊 Wall tile canvas texture ──────────────────────────────────────────
    // Calippo-Lido restyle (owner request): the old charcoal brick becomes a
    // fine pale-blue tile grid with white grout — soft, airy, and matching
    // the pool room's tiled deck/tower (furniture.ts makePoolTileTex).
    const makeBrickTexture = (): THREE.CanvasTexture => {
      const CW = 512,
        CH = 171;
      const cv = document.createElement("canvas");
      cv.width = CW;
      cv.height = CH;
      const ctx = cv.getContext("2d")!;

      // grout background — clean white
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, CW, CH);

      const BW = 30; // tile width px (small square grid, no brick bond)
      const BH = 30; // tile height px
      const MO = 2; // grout thickness px
      const cols = ["#A9CBE9", "#9FC4E5", "#B2D1EC", "#A4C8E7"];

      for (let row = 0; row * (BH + MO) < CH + BH; row++) {
        const y = row * (BH + MO);
        for (let col = 0; col * (BW + MO) < CW + BW; col++) {
          const x = col * (BW + MO);
          ctx.fillStyle = cols[(row * 3 + col) % 4];
          ctx.fillRect(x + MO, y + MO, BW - MO, BH - MO);
          // soft highlight top-left edge
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          ctx.fillRect(x + MO, y + MO, BW - MO, 2);
          ctx.fillRect(x + MO, y + MO, 2, BH - MO);
        }
      }

      const tex = new THREE.CanvasTexture(cv);
      // Repeat so a tile reads ≈ 0.25 m in world space (fine Habbo grid) — scale
      // with the wall run/height so tiles never stretch (12×4 for the default).
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(
        wallDepth / ((BW + MO) * 0.023),
        wallHeight / ((BH + MO) * 0.023),
      );
      // Nearest-neighbour — keeps tile edges sharp in the pixelated renderer.
      tex.minFilter = THREE.NearestFilter;
      tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const brickTex = makeBrickTexture();

    const makeMat = () =>
      new THREE.MeshStandardMaterial({
        map: brickTex,
        roughness: 0.85,
        metalness: 0.0,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      });

    const wallGeo = new THREE.BoxGeometry(wallThick, wallHeight, wallDepth);

    const leftWall = new THREE.Mesh(wallGeo, makeMat());
    leftWall.position.set(-halfX, wallY, 0);
    this.platformGroup.add(leftWall);
    this.sideWalls.push(leftWall);

    // 🚪 North wall — same glassy tile treatment. The paired door layout puts
    // TWO doors on the north wall; without a wall panel there they floated on
    // the room boundary (owner: "doors must read inset in a wall, like the
    // west one"). Kept out of sideWalls: the window-wall coverage rule is
    // side-wall (|x|>5) specific.
    const northWallGeo = new THREE.BoxGeometry(
      wallSpanX,
      wallHeight,
      wallThick,
    );
    this.northWall = new THREE.Mesh(northWallGeo, makeMat());
    this.northWall.position.set(0, wallY, -halfZ);
    this.platformGroup.add(this.northWall);

    // Subtle top-edge coping strips
    const edgeGeo = new THREE.BoxGeometry(
      wallThick + 0.06,
      0.1,
      wallDepth + 0.06,
    );
    const edgeMat = new THREE.MeshStandardMaterial({
      color: 0xb8c8d8,
      roughness: 0.75,
      metalness: 0.05,
      transparent: true,
      opacity: 0,
    });
    const strip = new THREE.Mesh(edgeGeo, edgeMat.clone());
    strip.position.set(-halfX, wallHeight + 0.05, 0);
    this.platformGroup.add(strip);
    this.platformElements.push(strip);
    const northStrip = new THREE.Mesh(
      new THREE.BoxGeometry(wallSpanX + 0.06, 0.1, wallThick + 0.06),
      edgeMat.clone(),
    );
    northStrip.position.set(0, wallHeight + 0.05, -halfZ);
    this.platformGroup.add(northStrip);
    this.platformElements.push(northStrip);
  }

  /**
   * Add complete capsule outer structure (Roof + solid outer walls for Level 3 isometric view)
   */
  private addCapsuleOuterStructure() {
    // 🧱 #66 R1: hull shell derives from the room size (+0.35 hull overhang).
    // Default 2×2 room ⇒ 12.35 × 12.35, bit-for-bit.
    const { halfX, halfZ } = roomHalfExtents();
    const hullW = 2 * halfX + 0.35,
      hullD = 2 * halfZ + 0.35;
    // 1. Sleek metallic outer roof
    const roofGeo = new THREE.BoxGeometry(hullW, 0.28, hullD);
    const outerMetallicMat = new THREE.MeshStandardMaterial({
      color: 0x2a3e52, // carbon structural blueprint slate
      roughness: 0.4,
      metalness: 0.8,
      transparent: true,
      opacity: 0, // starts completely hidden for internal levels <= 2
    });
    this.capsuleRoof = new THREE.Mesh(roofGeo, outerMetallicMat);
    this.capsuleRoof.position.set(0, 4.14, 0);
    this.platformGroup.add(this.capsuleRoof);

    // 2. Solid metallic outer front/back walls to block inner rendering during external views
    const wallGeoF = new THREE.BoxGeometry(hullW, 4.0, 0.35);
    const frontWall = new THREE.Mesh(wallGeoF, outerMetallicMat);
    frontWall.position.set(0, 2.0, halfZ);
    this.platformGroup.add(frontWall);
    this.capsuleOuterWalls.push(frontWall);

    const backWall = new THREE.Mesh(wallGeoF, outerMetallicMat);
    backWall.position.set(0, 2.0, -halfZ);
    this.platformGroup.add(backWall);
    this.capsuleOuterWalls.push(backWall);

    // Also build a full solid left/right wall set with ports slots included
    const wallGeoLR = new THREE.BoxGeometry(0.35, 4.0, hullD);
    const rightWall = new THREE.Mesh(wallGeoLR, outerMetallicMat);
    rightWall.position.set(halfX, 2.0, 0);
    this.platformGroup.add(rightWall);
    this.capsuleOuterWalls.push(rightWall);

    const leftWall = new THREE.Mesh(wallGeoLR, outerMetallicMat);
    leftWall.position.set(-halfX, 2.0, 0);
    this.platformGroup.add(leftWall);
    this.capsuleOuterWalls.push(leftWall);
  }

  /**
   * 🛑📐 #80 S1: build the octagon hull barrel (walls + 45° roof + basement)
   * from the room's half-extents and add it to the platform. Preview only
   * (`?octagon=1`) — the camera-facing wall fade is driven each frame in
   * update(); the barrel hides at exterior zoom (≥3) like the interior walls.
   */
  private addOctagonHull() {
    // Idempotent: a morph restart re-runs createPlatform, so drop any prior
    // barrel before rebuilding (mirrors the vestibule dispose discipline).
    if (this.octagonHull) {
      this.platformGroup.remove(this.octagonHull.group);
      this.octagonHull.dispose();
      this.octagonHull = null;
    }
    const { halfX, halfZ } = roomHalfExtents();
    const doorOpenings = this.collectHullDoorOpenings();
    this.octagonHull = buildOctagonHull(
      { halfX, halfZ },
      collectWindowOpenings(),
      this.collectWallpaper(),
      doorOpenings,
      readCupolaWalls(),
    );
    this.octagonHullDoorSig = this.hullDoorSignature(doorOpenings);
    this.platformGroup.add(this.octagonHull.group);
    // 🪟 keep the window click-boxes in lock-step with the (re)built hull…
    this.rebuildWindowClickBoxes();
    // …and a live edit session's raycast index in step with THEM. The boxes
    // were just disposed and rebuilt fresh, whoever asked for the hull — a
    // window or wallpaper change, or (#159) a door opening, closing or moving —
    // so the re-index lives here, where no caller can forget it. A targeted
    // window-slice rebuild that preserves the current selection by id (mirrors
    // reconcileDoorLayout → onDoorLayoutChanged); a no-op outside edit mode.
    if (roomEdit.isEditModeActive()) roomEdit.onWindowLayoutChanged();
    this.refreshUnderside();
  }

  /** 🛰️ Lay the plates under the floor over the barrel again, once they are to
   *  lie another way: with the barrel, and twice a second (refreshBuilds), as
   *  a docking ring moves when a door comes into use, and an end cap comes off
   *  as the module gets longer. */
  private refreshUnderside(): void {
    if (!OCTAGON_HULL) return;
    const { halfX, halfZ, cupolas, doors, windows } = ownModule();
    const cap = this.endCapOff();
    const hull = { halfX, halfZ, cupolas, doors, windows, ...(cap && { off: { cap: false as const, ...cap } }) };
    const key = JSON.stringify(hull);
    if (this.underside?.key === key) return;
    this.underside?.shell.dispose();
    const shell = buildUnderside(hull);
    shell.group.visible = false; // until the next frame
    this.platformGroup.add(shell.group);
    this.underside = { shell, key };
  }

  /**
   * 🚪 #159: the hull is cut open behind every door whose leaves are not shut —
   * so an open door shows its vestibule instead of the wall panel it used to
   * slide aside in front of. Behind a SHUT door the wall stays whole (see
   * DoorDockingPortSystem.ajarDoorFrames for why, and for why the list comes
   * from the frames themselves), which also means nothing is cut at boot,
   * before the docking ports exist. The size is the frame's clear opening.
   */
  private collectHullDoorOpenings(): HullDoorOpening[] {
    return (this.dockingSystem?.ajarDoorFrames() ?? []).map((frame) => ({
      ...frame,
      width: DOOR_OPENING_WIDTH,
      height: DOOR_OPENING_HEIGHT,
    }));
  }

  /** Everything the hull's door apertures depend on: the openings, and the
   *  room size they are clamped to. */
  private hullDoorSignature(openings: HullDoorOpening[]): string {
    return JSON.stringify([roomHalfExtents(), openings]);
  }

  /** 🚪 #159: settle a dirty hull — re-cut it only if its apertures really
   *  changed. Most of what marks it dirty changes nothing: a re-pose that moves
   *  no door (the reconciles of every join), a slide landing OPEN. */
  private settleHullDoorOpenings(): void {
    if (!this.hullDoorsDirty) return;
    this.hullDoorsDirty = false;
    if (!OCTAGON_HULL || !this.octagonHull) return;
    const sig = this.hullDoorSignature(this.collectHullDoorOpenings());
    if (sig !== this.octagonHullDoorSig) this.addOctagonHull();
  }

  /** 🖼️ #80 S6: the current room's wall coverings as surface → preset, for the
   *  hull to paint (readAllWallpaper Map → the record buildOctagonHull wants). */
  private collectWallpaper(): HullWallpapers {
    const out: HullWallpapers = {};
    for (const [surface, preset] of readAllWallpaper()) out[surface] = preset;
    return out;
  }

  /**
   * 🛑🛰️ #80 S5: build the STATION AS SEEN FROM INSIDE — every neighbour module
   * the atlas knows, as its hull (platedHull.ts) posed in world space around
   * the current room (which sits at the platform origin), plus the neighbour↔
   * neighbour connector tubes. The update() gate shows this ONLY in first person,
   * so looking OUT a window shows the real station laid out beyond the glass
   * instead of just the space backdrop. Idempotent — mirrors addOctagonHull's
   * dispose-prior discipline (createPlatform re-runs per morph).
   */
  private addFpNeighbourShells(): void {
    if (this.fpNeighbourShells) {
      this.platformGroup.remove(this.fpNeighbourShells);
      this.disposeObject3D(this.fpNeighbourShells);
      this.fpNeighbourShells = null;
    }
    if (!OCTAGON_HULL) return; // the shells ARE the octagon cross-section
    const currentRoomId = World.activeRoomId(); // never empty (getDefaultRoomId)
    // Each pose is already in the current room's frame: atlasLayout seeds the
    // current room at {0,0,0} and drops it from the output. Reuse the EXACT
    // exteriorView compose (do not negate rotY / swap sin signs — that mirrors
    // the whole ring). maxHops 8 = the full station, not a one-window peek.
    const poses = atlasLayout(currentRoomId, 8);
    const hullOf = atlasHulls();
    const g = new THREE.Group();
    g.name = "fpNeighbourShells";
    for (const pose of poses) {
      const nd = pose.dims ?? { cols: 2, rows: 2 };
      const mod = new THREE.Group();
      mod.name = `fpAtlasModule-${pose.roomId}`;
      // Pure BACKDROP — deliberately NOT `isAtlasModule` (that flag routes the
      // exterior view's click-to-connect); you can't interact with a neighbour
      // from inside your own room, so it must never become a click target.
      // 🏙️ hops + footprint: the iso room view shows the adjacent modules
      // (hops 1), solid unless they stand between the camera and the room.
      // 🔭 With its cupola end walls, when gossiped; updateNeighbourShells
      // sets each module's opacity per view (solid out a first-person window,
      // solid or gone in iso).
      const shell = hullOf(pose);
      mod.userData = {
        isFpNeighbour: true,
        roomId: pose.roomId,
        hops: pose.hops,
        footprint: poseFootprint(pose, { halfX: nd.cols * 3, halfZ: nd.rows * 3 }),
      };
      this.disableFog(shell.group); // stay crisp at station distances
      World.noteBaseOpacity(shell.group);
      mod.add(shell.group);
      mod.position.set(pose.x, 0, pose.z);
      mod.rotation.y = pose.rotY;
      World.setShellOpacity(mod, this.shellOpacity.get(pose.roomId) ?? 0);
      g.add(mod);
    }
    // Forget the opacity of modules no longer laid out.
    const laidOut = new Set(poses.map((p) => p.roomId));
    for (const id of [...this.shellOpacity.keys()]) {
      if (!laidOut.has(id)) this.shellOpacity.delete(id);
    }
    // 🔗 neighbour↔neighbour connector tubes. The current room's OWN tubes are
    // already drawn into platformGroup (paired-vestibule path) and show through
    // the window for free, so skip every edge touching this room; dedupe the
    // rest. Built in the FROM module's local frame, wrapped at its world pose.
    const atlas = readAtlas();
    const poseByRoom = new Map<string, { x: number; z: number; rotY: number }>();
    poseByRoom.set(currentRoomId, { x: 0, z: 0, rotY: 0 });
    for (const p of poses) poseByRoom.set(p.roomId, { x: p.x, z: p.z, rotY: p.rotY });
    const drawnEdges = new Set<string>();
    for (const [fromId, entry] of Object.entries(atlas)) {
      const fromPose = poseByRoom.get(fromId);
      if (!fromPose) continue; // module not placed in this layout
      for (const [doorId, door] of Object.entries(entry.doors) as Array<
        [VestibuleDoorId, AtlasDoor | undefined]
      >) {
        const toId = door?.targetRoomId;
        if (!door || !toId || !poseByRoom.has(toId)) continue;
        if (fromId === currentRoomId || toId === currentRoomId) continue;
        const key = fromId < toId ? `${fromId}|${toId}` : `${toId}|${fromId}`;
        if (drawnEdges.has(key)) continue;
        drawnEdges.add(key);
        const chain =
          door.segments && door.segments.length > 0
            ? buildConnectorChain(doorId, door.segments, tubeAnchor(entry, door))
            : buildVestibule(doorId, tubeAnchor(entry, door));
        // Pure BACKDROP: strip every interactive flag. `isConnectorChain` is
        // what the bend editor keys on; `isVestibule` + `doorId` are what the
        // level-2 vestibule-click handler collects (scene.traverse) then
        // raycasts — and three.js ignores `.visible`, so an INVISIBLE tube (this
        // group hides at L2) would still be hit by an empty-space click and fire
        // a phantom walkthrough of the current room's same-named door. These
        // tubes carry OTHER rooms' door cardinals, so they must not be targets.
        const cu = chain.userData as {
          isConnectorChain?: boolean;
          isVestibule?: boolean;
          doorId?: unknown;
        };
        cu.isConnectorChain = false;
        cu.isVestibule = false;
        delete cu.doorId;
        setVestibuleOpacity(chain, 1.0);
        this.disableFog(chain);
        const wrap = new THREE.Group();
        wrap.name = `fpAtlasConnector-${fromId}-${doorId}`;
        // 🏙️ Shown out a first-person window only: in the iso room view they
        // would join modules that view does not draw.
        wrap.userData = { isFpConnector: true };
        wrap.add(chain);
        wrap.position.set(fromPose.x, 0, fromPose.z);
        wrap.rotation.y = fromPose.rotY;
        g.add(wrap);
      }
    }
    this.fpNeighbourShells = g;
    this.platformGroup.add(g);
  }

  /** 🏙️ Remember each material's own opacity (glass is 0.18) before the
   *  module's opacity is first set, so setShellOpacity can scale it. */
  private static noteBaseOpacity(obj: THREE.Object3D): void {
    obj.traverse((o) => {
      const matField = (o as THREE.Mesh).material as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (!matField) return;
      for (const m of Array.isArray(matField) ? matField : [matField]) {
        if (m && m.userData.baseOpacity === undefined) m.userData.baseOpacity = m.opacity;
      }
    });
  }

  /** 🏙️ Set one neighbour module's opacity: every material at its own
   *  opacity times `k`, opaque only at full strength (glass stays glass), and
   *  the module hidden outright once it has faded away. */
  private static setShellOpacity(mod: THREE.Object3D, k: number): void {
    mod.traverse((o) => {
      const matField = (o as THREE.Mesh).material as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (!matField) return;
      for (const m of Array.isArray(matField) ? matField : [matField]) {
        if (!m) continue;
        const base = (m.userData.baseOpacity as number | undefined) ?? 1;
        m.opacity = base * k;
        const transparent = m.opacity < 0.999;
        // three.js compiles an opaque material with its alpha forced to 1 and
        // doesn't recompile on a `transparent` flip alone: without this, a
        // shell first drawn solid would stay solid all through its fade.
        if (m.transparent !== transparent) {
          m.transparent = transparent;
          m.needsUpdate = true;
        }
      }
    });
    mod.visible = k > 0.005;
    mod.userData.opacity = k;
  }

  /**
   * 🏙️ Drive the neighbour shells for the view (owner request). Out a
   * first-person window: every module the atlas knows, with the tubes between
   * them. In the iso room view: only the ADJACENT modules (hops 1), solid when
   * they sit behind or beside the room, faded away when they stand between the
   * camera and the room, except while the room-entry reveal holds everything
   * solid. Hidden in the exterior views (which draw their own), during the
   * morph and in hull edit.
   */
  private updateNeighbourShells(
    deltaTime: number,
    zoomLevel: number,
    revealing: boolean,
    cam: CamDir,
    room: RoomHalf,
  ): void {
    const g = this.fpNeighbourShells;
    if (!g) return;
    g.visible = zoomLevel <= 2 && !this.isMorphing && !this.hullEditView;
    if (!g.visible) return;
    const iso = zoomLevel === 2;
    // A change of view snaps (the camera itself jumps); within a view, fade.
    const snap = zoomLevel !== this.surroundLastZoom;
    for (const child of g.children) {
      const ud = child.userData as {
        isFpConnector?: boolean;
        isFpNeighbour?: boolean;
        roomId?: string;
        hops?: number;
        footprint?: XZPoint[];
      };
      if (ud.isFpConnector) {
        child.visible = !iso;
        continue;
      }
      if (!ud.isFpNeighbour || !ud.roomId) continue;
      if (this.openedUp.has(ud.roomId)) {
        // 🔧 Its drawing shows what is left of it (updateBuildSites).
        if (child.visible) World.setShellOpacity(child, 0);
        continue;
      }
      let target: number;
      if (!iso) target = 1;
      else if (ud.hops !== 1 || !ud.footprint) target = 0;
      else {
        target = isoModuleTarget({
          blocks: blocksRoomView(ud.footprint, room, cam),
          revealing,
        });
      }
      const current = this.shellOpacity.get(ud.roomId) ?? 0;
      let next = target;
      if (!snap && current !== target) {
        const rate = target < current && iso ? World.ISO_FADE_OUT_RATE : 6;
        next = current + (target - current) * Math.min(1, rate * deltaTime);
        if (Math.abs(next - target) < 0.005) next = target;
      }
      if (next === current && child.userData.opacity === next) continue;
      this.shellOpacity.set(ud.roomId, next);
      World.setShellOpacity(child, next);
    }
  }

  /**
   * 🏙️ Is the room-entry reveal on this frame? It starts when the room
   * changes under the iso room view (a door, a pass, a beam-in) or the view
   * steps in from the station view, holds while the arrival is still going
   * on (the swap's curtain, the walk-in), and ends REVEAL_HOLD_MS after.
   */
  private tickSurroundReveal(zoomLevel: number): boolean {
    const now = performance.now();
    const roomId = World.activeRoomId();
    if (roomId !== this.surroundRoomId) {
      this.surroundRoomId = roomId;
      this.hoveredVestibuleDoorId = null; // that door was the last room's
      if (zoomLevel === 2) this.surroundReveal.start(now);
    }
    if (zoomLevel === 2 && this.surroundLastZoom >= 3) this.surroundReveal.start(now);
    if (zoomLevel !== 2) {
      this.surroundReveal.cancel();
      this.hoveredVestibuleDoorId = null;
      return false;
    }
    // Busy: a door walk (the walk-in), the swap's curtain, or a clone-vat
    // spawn (a beam-in or the boot entry walks out of the vat).
    const busy =
      this.player.getActiveDoorId() !== null ||
      this.player.isVatSpawning() ||
      (this.isTransitBusy?.() ?? false);
    return this.surroundReveal.update(now, busy);
  }

  /** 🏙️ main.ts's hover pass: the door whose tube the pointer rests on, out
   *  past the floor grid in the iso room view, or null. */
  public setHoveredVestibule(doorId: string | null): void {
    this.hoveredVestibuleDoorId = doorId;
  }

  /** 🛑🛰️ #80 S5: rebuild the FP neighbour shells when the atlas changes (a
   *  visitor watches the station fill in). Mirror of refreshExteriorView. */
  public refreshFpNeighbourShells(): void {
    this.addFpNeighbourShells();
  }

  /** 🌫️ #80 S5: turn scene fog OFF on every material under `obj` — the neighbour
   *  shells must stay crisp at station distances (fog would haze out far modules;
   *  the sky/planets already do this). Needs `needsUpdate` to recompile the shader. */
  private disableFog(obj: THREE.Object3D): void {
    obj.traverse((o) => {
      const matField = (o as THREE.Mesh).material as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (!matField) return;
      for (const m of Array.isArray(matField) ? matField : [matField]) {
        (m as THREE.Material & { fog?: boolean }).fog = false;
        m.needsUpdate = true;
      }
    });
  }

  /** Dispose every geometry + material under `obj` (Mesh AND LineSegments — the
   *  octagon seam outline — deduped), mirroring exteriorView.disposeGroup. */
  private disposeObject3D(obj: THREE.Object3D): void {
    const seen = new Set<THREE.BufferGeometry | THREE.Material>();
    obj.traverse((o) => {
      const drawable = o as THREE.Mesh & THREE.LineSegments;
      const geo = drawable.geometry as THREE.BufferGeometry | undefined;
      if (geo && !seen.has(geo)) {
        seen.add(geo);
        if (!geo.userData.sharedCache) geo.dispose(); // a hull's (platedHull.ts)
      }
      const matField = drawable.material as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (!matField) return;
      for (const m of Array.isArray(matField) ? matField : [matField]) {
        if (m && !seen.has(m)) {
          seen.add(m);
          m.dispose();
        }
      }
    });
  }

  /** 🪟 #80 S4: live window click-boxes by id — the edit-mode raycast index
   *  (mirrors dockingSystem.getDoorGroups()). Invisible, but still raycasts. */
  public getWindowGroups(): Map<string, THREE.Group> {
    return this.windowGroups;
  }

  /** 🪟 #80 S4: the current octagon profile (for the editor's surface math), or
   *  null when the octagon hull isn't built. */
  public getOctagonProfile(): OctagonProfile | null {
    return this.octagonHull?.profile ?? null;
  }

  /**
   * 🚪🪟 #80: does a `w`-wide window at `along` on side wall `surface` (wall-neg /
   * wall-pos) CLEAR every door on that wall (with a margin)? Read from the ACTUAL
   * door groups (the rendered truth — door records don't always match the placed
   * position, e.g. the pool layout). Non-side-wall surfaces (roof/floor) have no
   * doors → always clear.
   */
  public windowClearsDoors(surface: HullSurface, along: number, w: number): boolean {
    if (surface !== "wall-neg" && surface !== "wall-pos") return true;
    const groups = this.dockingSystem?.getDoorGroups();
    if (!groups) return true;
    const { halfX, halfZ } = roomHalfExtents();
    const { narrowAxis, narrowHalf } = computeOctagonProfile({ halfX, halfZ });
    const wallCoord = surface === "wall-neg" ? -narrowHalf : narrowHalf;
    const MARGIN = 0.4; // clearance between a window and a door on the same wall
    const ON_WALL = 0.8; // a door counts as "on this wall" within this of the wall
    const wLo = along - w / 2 - MARGIN;
    const wHi = along + w / 2 + MARGIN;
    const box = new THREE.Box3();
    for (const [, g] of groups) {
      // Bound the DOORWAY only (frame + leaves + clickbox), NOT the port
      // hardware — the keypad sticks out to one side (always +local-x) and would
      // inflate the span asymmetrically, falsely rejecting windows on that side.
      const doorway = g.getObjectByName("doorLeaves") ?? g;
      box.setFromObject(doorway);
      if (box.isEmpty()) continue;
      // perpendicular (narrow-axis) centre: is this door on THIS side wall?
      const perp = narrowAxis === "x"
        ? (box.min.x + box.max.x) / 2
        : (box.min.z + box.max.z) / 2;
      if (Math.abs(perp - wallCoord) > ON_WALL) continue;
      // along-range = the doorway's extrude-axis span.
      const a0 = narrowAxis === "x" ? box.min.z : box.min.x;
      const a1 = narrowAxis === "x" ? box.max.z : box.max.x;
      if (wLo < a1 && wHi > a0) return false; // overlap
    }
    return true;
  }

  /**
   * 🪟 #80 S4: rebuild the window click-boxes from the shared window set — one
   * fat box per record sitting IN its opening on the side wall. The box is a
   * reliable raycast target (raycasting ignores visibility) that stays HIDDEN
   * until edit mode tints it: its own translucent material starts `visible:false`
   * and edit-mode's hover/select flips it on (gold wash) — the window analogue
   * of a door's emissive highlight, since a window has no other per-id mesh to
   * tint. Own material per box (not shared) so highlights are independent.
   *
   * Rebuilt with the hull so the targets track every add / move / remove. The
   * boxes live in platformGroup beside the hull geometry (world-origin frame —
   * surfaceCenterWorld maps straight through) and are only ever raycast BY edit
   * mode, so they never intercept a normal floor click. Each box is ORIENTED to
   * its surface (surfaceBasis) so eave / ridge / floor windows get a snug target.
   */
  private rebuildWindowClickBoxes(): void {
    for (const g of this.windowGroups.values()) {
      this.platformGroup.remove(g);
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
    this.windowGroups.clear();
    if (!OCTAGON_HULL) return;
    for (const rec of readAllWindowLayout().values()) {
      const c = surfaceCenterWorld(rec.surface, rec.along, rec.across);
      const { uDir, vDir, normal } = surfaceBasis(rec.surface);
      const box = new THREE.Mesh(
        // local x=w along uDir, y=h along vDir, z=thickness along normal
        new THREE.BoxGeometry(rec.w, rec.h, WINDOW_BOX_THICKNESS),
        new THREE.MeshBasicMaterial({
          color: 0xf0c060,
          transparent: true,
          opacity: 0,
          depthWrite: false, // a highlight wash, not an occluder
          side: THREE.DoubleSide,
          visible: false, // shown only while hovered / selected in edit mode
        }),
      );
      box.quaternion.setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(uDir, vDir, normal),
      );
      box.name = `window-clickbox-${rec.id}`;
      const group = new THREE.Group();
      group.name = `window-${rec.id}`;
      // The world offset lives on the GROUP (box stays at local origin), so
      // group.position IS the window centre — matching the furniture/door
      // convention the edit-mode label/REMOVE anchor (updateLabelPosition) reads.
      group.position.set(c.x, c.y, c.z);
      group.add(box);
      this.platformGroup.add(group);
      this.windowGroups.set(rec.id, group);
    }
  }

  /**
   * 🪟 #80: collect the visible PANEL meshes (frame + glass, NOT the light) of
   * every `skylight` furniture item, so the per-frame facing pass can hide them
   * in the iso view exactly like the octagon roof — they're ceiling glass that
   * would otherwise float on the "roof" when you look into the room from above.
   * The skylight's PointLight is left out so the room stays lit in every view.
   * Rebuilt on furniture reconcile (skylights can be added / moved / removed).
   */
  private rebuildSkylightMeshList(): void {
    this.skylightMeshes = [];
    if (!OCTAGON_HULL) return; // legacy: no roof, skylights are the ceiling
    for (const item of FURNITURE) {
      if (item.kind !== "skylight") continue;
      const group = this.furnitureGroups.get(item.id);
      if (!group) continue;
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) this.skylightMeshes.push(o);
      });
    }
  }

  /**
   * 🪟 #80: rebuild the octagon hull when the shared window set changes (add /
   * move / remove) — mirrors reconcileDoorLayout / refreshOutdoorFloor. The
   * rebuild re-reads collectWindowOpenings so holes + glass follow the doc.
   */
  private reconcileWindowLayout(): void {
    this.followRoomShift();
    if (!OCTAGON_HULL || !this.octagonHull) return;
    // Rebuilds hull holes + glass, the click-boxes, AND a live edit session's
    // window raycast index (addOctagonHull does all three).
    this.addOctagonHull();
  }

  /** 📐 The room's shape: its size, and the walls that are cupolas. */
  private shapeSignature(): string {
    return JSON.stringify([roomHalfExtents(), readCupolaWalls()]);
  }

  /**
   * 📐 This module was made longer or shorter at one end: the room is measured
   * from another middle, and nothing in it has moved for that. All that is on
   * the screen takes its new numbers at once, so nobody is put off a seat or
   * a computer. Whichever listener hears of the change first comes here, and
   * the rest finds the work done. The pieces that went with the end cap are
   * then somewhere else than the layout says, and move like any others.
   */
  public followRoomShift(): void {
    const by = takeRoomShift();
    if (!by) return;
    this.measureMoved = true;
    const move = ({ position }: THREE.Object3D) => {
      position.x += by.x;
      position.z += by.z;
    };
    const editing = roomEdit.isEditModeActive();
    if (editing) roomEdit.forceExit(); // puts down what is carried, where it was
    for (const item of FURNITURE) {
      item.pos = movedSpot(item.pos, by);
      this.placeFurniture(item);
    }
    this.player.shiftBy(by);
    deviceFocus.shiftBy(by);
    for (const avatar of this.remotePlayers.values()) {
      avatar.targetX += by.x;
      avatar.targetZ += by.z;
      move(avatar.rig.masterGroup);
    }
    // updatePairedVestibules leaves a tube alone while someone walks in it.
    for (const tube of this.pairedVestibules.values()) move(tube);
    if (this.airlock) move(this.airlock);
    if (editing) roomEdit.enter(this);
  }

  /** Put the picture of a placed piece where the piece is. */
  private placeFurniture(item: FurnitureItem): void {
    // Records can't carry hand-authored footprintOverrides: a piece has its
    // authored obstacle at its exact authored pose and the derived one
    // anywhere else (as in commitCarry), on every client alike.
    const authored = item.mountParent === undefined ? authoredFootprint(item.id, item.pos.x, item.pos.z, item.rot) : undefined;
    if (authored) item.footprintOverride = authored;
    else delete item.footprintOverride;
    const group = this.furnitureGroups.get(item.id);
    if (group) {
      group.position.set(item.pos.x, highOf(item), item.pos.z);
      group.rotation.y = furnitureVisualYaw(item);
    }
    // 🕹️ A moved cabinet keeps its screen; its new spot sets how often
    // watchers repaint it.
    const arcade = this.arcadeCabinetVisuals.get(item.id);
    if (arcade) {
      registerArcadeVisual(item.id, arcade, { ...item.pos });
      registerNativeArcadeVisual(item.id, arcade, { ...item.pos });
    }
  }

  /**
   * 📐 Follow the room's shape: this module was made longer or shorter, a
   * module of another size was walked into, or the owner set or cleared a
   * 🔭 cupola (here or on another client). Called on every floorPlan change,
   * so it bails when the shape is unchanged.
   */
  public reconcileRoomShape(): void {
    this.followRoomShift();
    const sig = this.shapeSignature();
    if (sig === this.shapeSig && !this.measureMoved) return;
    this.shapeSig = sig;
    const { halfX, halfZ } = roomHalfExtents();
    const resized = this.measureMoved || halfX !== this.builtHalf.halfX || halfZ !== this.builtHalf.halfZ;
    this.builtHalf = { halfX, halfZ };
    this.measureMoved = false;
    if (resized) {
      // Water is cut to the room, and the way up to a seat or a device is
      // measured on its floor.
      for (const item of FURNITURE) {
        if (!isRoomSizedKind(item.kind) || !this.removeFurnitureVisuals(item.id)) continue;
        this.registerFurnitureGroup(item, /* reveal */ true);
      }
      this.rebakeRoom();
    } else {
      rebakeWalkableGrid();
    }
    this.player.reaimDoorWalks((door) => World.standBefore(door) ?? door.front);
    this.player.onWalkShapeChanged(); // back onto the floor; replan the walk
    const refit = (mesh: THREE.Mesh | THREE.LineSegments | null, geo: () => THREE.BufferGeometry) => {
      if (!mesh) return;
      mesh.geometry.dispose();
      mesh.geometry = geo();
    };
    refit(this.platformFloor, () => this.makeFloorGeometry());
    this.applyFloorLook(); // 🖼️ a floor's covering tiles per metre
    refit(this.platformGrid, () => this.makeGridGeometry());
    if (OCTAGON_HULL && this.octagonHull) this.addOctagonHull();
    if (!resized) return;
    refit(this.clickPlane, () => this.makeClickGeometry());
    if (!OCTAGON_HULL && this.capsuleRoof) this.refitBoxShell();
    this.refreshOutdoorFloor(); // 🏊 the hole its water needs
    if (this.wallFill) this.wallFill.position.x = 0.5 - halfX;
    this.scatterMotes();
    if (this.furnitureBuilt) this.reconcileRobots(this.computeRobotPatrol());
    if (roomEdit.isEditModeActive()) {
      roomEdit.forceExit();
      roomEdit.enter(this);
    }
  }

  /** What is worked out from the furniture and the floor it stands on, in the
   *  order each step needs the one before it. */
  private rebakeRoom(): void {
    rebuildObstacles();
    rebakeWalkableGrid();
    rebuildSeats();
    rebuildStands();
    rebuildDevices();
    this.rebuildSkylightMeshList(); // 🪟 skylight panels follow the roof cutaway
  }

  /** The flat-box shell of `?octagon=0`, for a room of another size. */
  private refitBoxShell(): void {
    const shell = [...this.sideWalls, this.northWall, ...this.platformElements, this.capsuleRoof, ...this.capsuleOuterWalls];
    for (const o of shell) {
      if (!o) continue;
      this.platformGroup.remove(o);
      this.disposeObject3D(o);
    }
    this.sideWalls.length = this.platformElements.length = this.capsuleOuterWalls.length = 0;
    this.addSideWalls();
    this.addCapsuleOuterStructure();
    this.revealShell(1);
  }

  /** The invisible floor that walk clicks land on. */
  private makeClickGeometry(): THREE.BufferGeometry {
    const { halfX, halfZ } = roomHalfExtents();
    return new THREE.PlaneGeometry(2 * halfX, 2 * halfZ).rotateX(-Math.PI / 2);
  }

  /**
   * 🖼️ #80 S6: rebuild the octagon hull when the shared wall-covering set
   * changes (paint / clear) — mirrors reconcileWindowLayout. The rebuild
   * re-reads collectWallpaper so each strip's material follows the doc.
   */
  private reconcileWallpaper(): void {
    this.applyFloorLook(); // 🖼️ issue 326: the room floor's covering (`deck`)
    if (!OCTAGON_HULL || !this.octagonHull) return;
    this.addOctagonHull(); // rebuilds hull faces (with coverings) + click-boxes + edit index
  }

  /**
   * 🎨 #184: repaint air-hockey tables when the shared skin set changes.
   *
   * A REPAINT, not a rebuild — and deliberately so. removeFurnitureVisuals()
   * calls closeAirHockeyTable() + clearTable() for this kind, so recolouring by
   * rebuilding the group would end a match in progress and wipe the score.
   * handle.setTheme() only touches `color` / `emissive` and the two canvases,
   * which leaves the session, the registered handle and the morph fade alone.
   *
   * airHockeyVisuals IS the set of built tables, keyed by item id, so this
   * needs no membership bookkeeping of its own: a table that does not exist
   * has no handle, and one that is deleted loses its handle in
   * removeFurnitureVisuals. Tables whose skin did not change short-circuit
   * inside setTheme (same spec object), so the common notify costs nothing.
   */
  private reconcileAirHockeyTheme(): void {
    for (const [itemId, handle] of this.airHockeyVisuals) {
      handle.setTheme(airHockeyTheme(readAirHockeyTheme(itemId)));
    }
  }

  /** 🔭 The 1 m floor grid's lines (GridHelper's two colours: the centre
   *  lines bright, the rest dim), each trimmed to the floor so none runs past
   *  a cupola's glass or, in an oblong room, past the shorter walls. */
  private makeGridGeometry(): THREE.BufferGeometry {
    const { halfX, halfZ } = roomHalfExtents();
    const lines = floorGridLines(halfX, halfZ, OCTAGON_HULL ? roomCupolas() : []);
    const pos = new Float32Array(lines.length * 6);
    const col = new Float32Array(lines.length * 6);
    const centre = new THREE.Color(0x1e88e5), rest = new THREE.Color(0x0a1e3a);
    lines.forEach((l, i) => {
      pos.set([l.x0, 0, l.z0, l.x1, 0, l.z1], i * 6);
      const c = l.axis ? centre : rest;
      col.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return geo;
  }

  /**
   * 🛑📐 #80: the floor plane — SOLID by default, with any `floorHoles` cut out
   * (a pool sinks into the basement through the hole). No holes ⇒ a plain
   * PlaneGeometry (bit-identical to the legacy floor). The outline is authored
   * in plane coords (x, y=−z) so it lays flat under the mesh's rotation.x=−π/2,
   * and UVs are remapped to 0..1 so the wood texture tiles exactly as before.
   */
  private makeFloorGeometry(): THREE.BufferGeometry {
    const { halfX, halfZ } = roomHalfExtents();
    const w = 2 * halfX,
      d = 2 * halfZ;
    // 🔭 cupola end walls cut their floor corners at 45°.
    const cupolas = OCTAGON_HULL ? roomCupolas() : [];
    if (!cupolas.length && this.floorHoles.length === 0 && this.floorHoleOutlines.length === 0) {
      return new THREE.PlaneGeometry(w, d);
    }
    const shape = new THREE.Shape();
    if (cupolas.length) {
      const outline = cupolaFloorOutline(cupolas);
      outline.forEach((p, i) => (i === 0 ? shape.moveTo(p.x, -p.z) : shape.lineTo(p.x, -p.z)));
    } else {
      shape.moveTo(-halfX, -halfZ);
      shape.lineTo(halfX, -halfZ);
      shape.lineTo(halfX, halfZ);
      shape.lineTo(-halfX, halfZ);
    }
    shape.closePath();
    for (const h of this.floorHoles) {
      const path = new THREE.Path();
      const py0 = -h.z1,
        py1 = -h.z0; // world z → plane y (the mesh is rotated -π/2)
      path.moveTo(h.x0, py0);
      path.lineTo(h.x1, py0);
      path.lineTo(h.x1, py1);
      path.lineTo(h.x0, py1);
      path.closePath();
      shape.holes.push(path);
    }
    // 🕳️ #80: arbitrary polygon holes (the pool's exact water outline). Same
    // world-XZ → plane (x, −z) mapping as the rects.
    for (const poly of this.floorHoleOutlines) {
      if (poly.length < 3) continue;
      const path = new THREE.Path();
      path.moveTo(poly[0].x, -poly[0].z);
      for (let i = 1; i < poly.length; i++) path.lineTo(poly[i].x, -poly[i].z);
      path.closePath();
      shape.holes.push(path);
    }
    const geo = new THREE.ShapeGeometry(shape);
    // ShapeGeometry UVs are raw shape coords; remap to 0..1 across the floor so
    // the wood texture's repeat matches the PlaneGeometry mapping.
    const pos = geo.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) + halfX) / w;
      uv[i * 2 + 1] = (pos.getY(i) + halfZ) / d;
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return geo;
  }

  /**
   * 🛑📐 #80: set the pool holes cut from the solid floor (world XZ rects) and
   * rebuild the floor mesh. Empty restores a solid floor. The invisible
   * click-navigation plane is left intact (walking over a hole still resolves;
   * the swim/sink-into-basement mechanic is a later slice).
   */
  public setFloorHoles(
    holes: Array<{ x0: number; z0: number; x1: number; z1: number }>,
    outlines: Array<Array<{ x: number; z: number }>> = [],
  ): void {
    const key = JSON.stringify(holes) + "|" + JSON.stringify(outlines);
    if (key === this.floorHolesKey) return; // no change — skip the rebuild
    this.floorHolesKey = key;
    this.floorHoles = holes.slice();
    this.floorHoleOutlines = outlines.map((p) => p.slice());
    if (!this.platformFloor) return;
    const old = this.platformFloor.geometry;
    this.platformFloor.geometry = this.makeFloorGeometry();
    old.dispose();
  }

  /**
   * Add lobby furniture — sofas, coffee table, side tables, cabinets, fireplace.
   * All pieces start at opacity 0 and are stored in furnitureMeshes for morph fade-in.
   */
  private addLobbyFurniture() {
    // Data-driven: each FurnitureItem builds one THREE.Group at its origin
    // (see furniture.ts). The group is positioned/rotated here, its meshes
    // feed the existing morph fade-in + zoom-hide machinery unchanged, and
    // its point lights carry their fade target in userData.targetIntensity.
    // reveal=false: built-in items ride the morph fade-in (opacity starts 0).
    for (const item of FURNITURE) {
      this.registerFurnitureGroup(item, false);
    }
    this.furnitureBuilt = true;

    // In-world checkers mirror (#45): repaint every game table's board face
    // from the doc-synced `games` map, so spectators see the live game
    // without focusing (the wall-screen hybrid idiom, §D0.4). The
    // subscription survives room rebinds — gamesDoc re-notifies on bind.
    // Subscribed UNCONDITIONALLY (not size-gated): the closure iterates the
    // LIVE map, so a table added at runtime (DEV spawn, E4 reconcile) into a
    // room built with zero game tables still repaints — a size>0 gate here
    // left such rooms without any mirror until reload. Over an empty map the
    // callback is a free no-op. A createPlatform re-run (morph restart) drops
    // the previous listener first, so rebuilds never stack duplicates.
    this.unsubscribeGameBoards?.();
    const repaintBoards = () => {
      for (const [id, top] of this.gameTableTops) paintGameTable(top, id);
    };
    this.unsubscribeGameBoards = subscribeGames(repaintBoards);
    repaintBoards();
  }

  /**
   * Build ONE furniture item's group, add it to the platform, and collect its
   * per-item drive handles — the shared registration used by both the initial
   * lobby build and the E4 reconcile (issue #60). `reveal` decides opacity:
   *  - false: the item rides the morph fade-in (materials start at opacity 0);
   *    used for the initial build, where the morph reveals everything.
   *  - true: reveal immediately (materials → baseOpacity, lights → target
   *    intensity); used for a runtime add (DEV spawn, or a synced item landing
   *    on a client already past the morph) which no fade-in will ever touch.
   * ⚠ Every per-item collection here MUST have its inverse delete in
   * removeFurnitureVisuals, or removal leaves a live driven handle (#45 F1).
   * The drive-handle filing itself lives in furnitureHandles.ts — ONE list
   * shared with devMenu's registerSpawnedGroup (#117 was the two-copy drift).
   */
  private registerFurnitureGroup(item: FurnitureItem, reveal: boolean): void {
    const group = buildItemGroup(item);
    this.platformGroup.add(group);
    this.furnitureGroups.set(item.id, group);
    const sinks = this.furnitureHandleSinks();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        this.furnitureMeshes.push(obj);
        registerFurnitureHandles(sinks, item.id, obj);
        // Paint the CURRENT doc state now: a runtime-added table (E4
        // reconcile on a joiner) must show a game already in progress —
        // the games listener only fires on the NEXT map change.
        //
        // Read back the FILED handle instead of reaching into the mesh for
        // the table key again: the helper owns that key list, and a second
        // copy of it here is exactly what let the two spawn paths drift
        // apart (furnitureHandles.test.ts pins this). Reading the sink also
        // degrades correctly — if the helper ever stops filing this kind,
        // the paint no-ops rather than driving a handle nothing tracks.
        const spawnedTop = sinks.gameTableTops.get(item.id);
        if (spawnedTop) paintGameTable(spawnedTop, item.id);
        // 🏒 #115: hand the filed air-hockey handle to the session layer,
        // which drives it every frame (airHockeyFrame) and converts its LOCAL
        // coords to the world-space tick wire — read back from the sink for
        // the same reason as the table top above.
        const hockey = sinks.airHockeyVisuals.get(item.id);
        if (hockey) {
          registerAirHockeyVisual(item.id, hockey, {
            x: item.pos.x,
            z: item.pos.z,
            rot: item.rot,
          });
        }
        // 🐊 #185: the same hand-off for an alligators table.
        const gators = sinks.alligatorsVisuals.get(item.id);
        if (gators) {
          registerAlligatorsVisual(item.id, gators, {
            x: item.pos.x,
            z: item.pos.z,
            rot: item.rot,
          });
        }
        // 🕹️ And an arcade cabinet's screen, which the session paints with
        // the room's shared game (its position sets the watcher repaint rate).
        const arcade = sinks.arcadeCabinetVisuals.get(item.id);
        if (arcade) {
          registerArcadeVisual(item.id, arcade, { x: item.pos.x, z: item.pos.z });
          registerNativeArcadeVisual(item.id, arcade, { x: item.pos.x, z: item.pos.z });
        }
        if (reveal) {
          const mat = obj.material as THREE.Material & {
            opacity: number;
            userData: { baseOpacity?: number };
          };
          if ("opacity" in mat) mat.opacity = mat.userData.baseOpacity ?? 1;
          // 📸 same as the morph-complete pass: revealed alpha-tested cutouts
          // render opaque — alphaTest handles the keying without the
          // transparent pass's depth-sort risk on the crossed planes.
          if (mat.alphaTest > 0) mat.transparent = false;
        }
      } else if (obj instanceof THREE.PointLight) {
        const targetIntensity = (obj.userData.targetIntensity as number) ?? 0;
        this.furnitureLights.push({ light: obj, targetIntensity });
        if (reveal) obj.intensity = targetIntensity;
      }
    });
  }

  /**
   * 🗂️ World's per-item drive collections as the sinks the shared handle
   * list files into (furnitureHandles.ts). Private like the collections it
   * exposes: devMenu's runtime spawn registers through the SAME list by
   * reaching this method through its WorldInternals cast — one name to keep
   * in sync instead of the six field names its old mirror copied (and let
   * drift, #117) — and World's public API stays clean, per devMenu's header.
   * Returns the live collections, not copies: filing into the result is
   * filing into World. Take it fresh per registration and don't cache it —
   * removeFurnitureVisuals replaces `holoSpinners` by filter, so a stale
   * result would file spinners into a list nobody drives.
   * The literal doubles as the compile-time exhaustiveness proof: a sink
   * added to FurnitureHandleSinks without a World collection fails here.
   */
  private furnitureHandleSinks(): FurnitureHandleSinks {
    return {
      wallScreens: this.wallScreens,
      holoSpinners: this.holoSpinners,
      mapHolograms: this.mapHolograms,
      trunkLids: this.trunkLids,
      gameTableTops: this.gameTableTops,
      cloneVats: this.cloneVats,
      slotMachineVisuals: this.slotMachineVisuals,
      coinPusherVisuals: this.coinPusherVisuals,
      arcadeCabinetVisuals: this.arcadeCabinetVisuals,
      propAnims: this.propAnims,
      airHockeyVisuals: this.airHockeyVisuals,
      tvScreens: this.tvScreens,
      arcadeScreens: this.arcadeScreens,
      alligatorsVisuals: this.alligatorsVisuals,
      casinoTableVisuals: this.casinoTableVisuals,
      faucetDishes: this.faucetDishes,
      chalkboards: this.chalkboards,
      crtDesks: this.crtDesks,
    };
  }

  /**
   * Reconcile the local room to the shared `furniture` layout map (issue #60
   * E4). Called from the furnitureDoc subscription on every change — including
   * the initial sync burst that brings a joiner the host's arrangement. Diffs
   * the desired records against the local FURNITURE registry and applies
   * removals, adds and moves, then rebakes the pipeline ONCE.
   *
   * Empty map ⇒ no-op: an unseeded room (nobody has claimed/edited) keeps the
   * identical code-default layout every client already built, so we never
   * wipe the room to nothing while waiting for a seed that isn't coming.
   *
   * Self-echo safe: the owner's own edit already mutated FURNITURE + visuals
   * before writing the doc, so its record matches local state and the diff
   * finds nothing to do. Only genuinely-remote changes apply here.
   */
  /**
   * #64: reconcile docked-module door pairings from the shared `doors` map — a
   * module someone docked to a door now shows (adjacent-room projection) and is
   * enterable (transitReady) for everyone. A door present + paired in the doc is
   * applied; a door absent (unpaired/removed) is torn down. Both apply-paths are
   * idempotent + self-echo safe (the local docker already drew via completePairing,
   * so applyRemotePairing early-returns), and never re-publish.
   */
  public reconcileDoors(records: Map<string, DoorRecord>): void {
    if (!this.dockingSystem) return; // docking ports not built yet
    // 🚪 Every door the room HAS, union every door that currently claims a
    // pairing. The union matters in both directions: a door with a record but
    // no pairing needs clearRemotePairing (that is what the old fixed list
    // did), and a pairing whose door was deleted must still be cleared, or its
    // gangway tube outlives the door. Cardinals are always included even when
    // the layout doc is unseeded, matching the four-door fallback everywhere
    // else.
    // The room's real doors, union every door claiming a pairing. The four
    // cardinal names ride along ONLY while the room has not stated its own door
    // set — otherwise a doorless room would resurrect four phantom ports to
    // clear pairings on.
    const doors = new Set<string>([
      ...(doorSetIsAuthoritative() ? [] : ["north", "south", "east", "west"]),
      ...readAllDoorLayout().keys(),
      ...records.keys(),
    ]);
    for (const doorId of doors) {
      const rec = records.get(doorId);
      if (rec && rec.paired && rec.connectedRoomAddress) {
        // #62 P2: geometry (sanitized by readAllDoors) rides along; the diff
        // inside applyRemotePairing catches chain edits on a same-address record.
        this.dockingSystem.applyRemotePairing(
          doorId,
          rec.connectedRoomAddress,
          {
            segments: rec.segments,
            farDoor: rec.farDoor,
            farWall: rec.farWall,
            farLateral: rec.farLateral,
            farYawDeg: rec.farYawDeg,
            transient: rec.transient, // #67 D2
            dockedAt: rec.dockedAt, // ⚓ #163
          },
        );
      } else {
        this.dockingSystem.clearRemotePairing(doorId);
      }
    }
    // 🧭 The built-in wayfinding plaques key off PAIRINGS now (the door that
    // actually leads to the pool), so a pairing change must re-hang them —
    // the old id-keyed signs never needed this, which is why it was missing.
    this.refreshDoorSigns();
  }

  /**
   * 🧱 #66 S1: re-derive every door anchor from the shared floor plan's
   * slide deltas — walk targets (doors.ts), the 3D door groups (frame +
   * leaves + keypad ride together), adapter anchors for FUTURE pairings
   * (paired doors cannot slide, so live chains never re-solve), and the
   * north blocking zone (it reads the slid front). Delta 0 everywhere ⇒
   * bit-identical legacy behavior.
   */
  public reconcileDoorPlacements(): void {
    this.followRoomShift();
    // 🚪 #18: re-push the records FIRST — the read boundary folds any LEGACY
    // slide residue into them, and this method is what a floorPlan change
    // (an old peer still writing `door:` keys, or a room resize) fires. The
    // pushed snapshot is what physicalDoorPose reads, so it must be refreshed
    // before anything below poses.
    const stored = readAllDoorLayout();
    setDoorRecords(stored.size ? stored : defaultDoorLayoutRecords());
    reposeDoorTargets();
    this.dockingSystem?.repositionDoorGroups();
    this.updateNorthDoorForFireplace();
    this.refreshDoorSigns(); // 🚪 #91: signs follow (and outlive) their door
    // 🚪 #28 S6c (#86 review): the reposition above lands UNDER a live cardinal
    // drag when the placement changed remotely (slider / another client's drag)
    // — the drag's stashed origin is stale now, so the editor drops it and the
    // doc-derived pose stands, mirroring the doorLayout mid-drag abort.
    roomEdit.onDoorPlacementsChanged();
  }

  /**
   * 🚪 #91: (re)hang the room's engraved wayfinding signs over their doors.
   *
   * These are hard-coded local meshes (CASINO / POOL / LOBBY), pinned to a
   * cardinal door's pose. They used to be placed ONCE per room join, from the
   * UN-SLID pose and with visibility keyed only on which room you were in — so
   * once the door editor could move or delete a door, the sign stayed floating
   * at the old slot with nothing behind it and no way to remove it ("there's a
   * remnant from one of the old doors that had the casino label on it", #91).
   * Now it re-runs from reconcileDoorPlacements (which fires on both the layout
   * and the slide stores), reads the LIVE slid pose, and hides a sign whose
   * door no longer exists. An UNSEEDED room (empty map) still has its four
   * built-in cardinals — the same convention the reconcile itself uses.
   */
  /**
   * 🚪 #91: dispose the connector tubes of doors that no longer exist, but not
   * while the avatar is inside one. updatePairedVestibules' own deferral can't
   * cover these — it iterates DOORS, and a vanished door isn't in it — so the
   * ids are parked here and this runs again every frame until each is safe.
   */
  private drainOrphanVestibules(): void {
    if (this.orphanVestibules.size === 0) return;
    const activeDoorId = this.player.getActiveDoorId();
    for (const id of [...this.orphanVestibules]) {
      if (!this.pairedVestibules.has(id)) {
        this.orphanVestibules.delete(id);
        continue;
      }
      if (this.transitVestibuleDoorId === id || activeDoorId === id) continue;
      this.disposeVestibule(id);
      this.orphanVestibules.delete(id);
    }
  }

  /**
   * 🪧 Every door wears the sign its OWNER gave it — and nothing else.
   *
   * The four built-in plaques that used to hang here (POOL, CASINO, and two
   * "back to the LOBBY" engravings) were the last place the world asserted
   * that a particular room IS a pool or IS a casino: they were hung by
   * matching a door's pairing against two hard-coded room ids, and shown or
   * hidden by which of those rooms you were standing in. Any module can be a
   * pool, a casino, both, or neither (owner ruling 2026-08-13), so that
   * question no longer has an answer. Authored labels — which already
   * outranked the built-ins on any door that had one — are the whole story
   * now, and they work on every door including free `d:` ones.
   */
  private refreshDoorSigns(): void {
    if (!this.doorSignContext) return; // no room visuals applied yet
    this.refreshAuthoredDoorLabels(readAllDoorLayout());
  }

  /**
   * 🪧 Hang the OWNER-AUTHORED sign on every door whose layout record carries a
   * label, and take down the ones that no longer do. Returns the set of door
   * ids now wearing an authored plaque, so refreshDoorSigns can stand the
   * built-in theme signs down where one has taken over.
   *
   * This is the general form of what the four hard-coded signs above do, and
   * the reason it exists: those are pinned to literal cardinal ids ("the pool
   * sign lives on the door called south"), which meant a sign could not follow
   * a door the owner moved to another wall, and a user-placed `d:` door could
   * never carry one at all — placeOnDoor force-hides those. A record-driven
   * plaque has neither limit, because the pose comes from the door's own
   * wall + lateral rather than from what its id happens to be called.
   */
  private refreshAuthoredDoorLabels(
    layout: Map<string, DoorLayoutRecord>,
  ): Set<string> {
    const wanted = new Map<string, string>();
    for (const [id, rec] of layout) {
      // readAllDoorLayout already sanitized this (that is the read boundary a
      // peer's doc crosses). Re-running it here is a cheap guard for any future
      // caller that hands us records from somewhere else, and it doubles as the
      // empty-string → no-sign test the loop needs anyway.
      const label = sanitizeDoorLabel(rec.label);
      if (label) wanted.set(id, label);
    }

    // Drop plaques for doors that lost their label, were deleted, or had the
    // text edited — the canvas texture is baked at build time, so changed text
    // means a new sign rather than a mutation.
    for (const [id, sign] of [...this.doorLabelSigns]) {
      if (wanted.get(id) === (sign.userData.labelText as string)) continue;
      this.platformGroup.remove(sign);
      sign.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        const mat = m.material as THREE.MeshBasicMaterial;
        mat.map?.dispose();
        mat.dispose();
      });
      this.doorLabelSigns.delete(id);
    }

    for (const [id, text] of wanted) {
      let sign = this.doorLabelSigns.get(id);
      if (!sign) {
        sign = this.makeEngravedSign(
          text,
          {
            shadow: "rgba(4, 48, 24, 0.98)",
            light: "rgba(226, 255, 235, 0.98)",
            face: "#72f59a",
          },
          false,
        );
        sign.userData.labelText = text;
        this.doorLabelSigns.set(id, sign);
      }
      const rec = layout.get(id)!;
      // Cardinals keep routing through physicalDoorPose so the layout tables
      // 🚪 #18: one currency — every record's wall+lateral IS the live pose
      // (the read boundary folds legacy slide residue in).
      const pose = poseFromWall(rec.wall, rec.lateral);
      const doorFaceOffset = 0.14;
      sign.position.set(
        pose.x + Math.sin(pose.frameYaw) * doorFaceOffset,
        2.08,
        pose.z + Math.cos(pose.frameYaw) * doorFaceOffset,
      );
      sign.rotation.y = pose.frameYaw + Math.PI;
      // Match the built-in signs' per-wall sizing: the 3.4 m banner overruns a
      // door on the short (north/south) walls, where the room is narrower.
      sign.scale.setScalar(
        pose.wall === "y-" || pose.wall === "y+" ? 0.36 : 0.62,
      );
      sign.visible = true;
    }
    return new Set(wanted.keys());
  }

  /**
   * 🚪↔🛰️ #28 S4: reconcile WHICH doors the room has from the shared
   * `doorLayout` map (doorLayoutDoc). MEMBERSHIP only — rebuildDoors adds/removes
   * DOORS entries; positions are then set by reconcileDoorPlacements and the
   * click bodies re-tagged. (Distinct from reconcileDoors, the door-PAIRING
   * reconcile.)
   *
   * 🚪 #91: an UNSEEDED room (empty map) reconciles against the four built-in
   * cardinal DEFAULTS. It used to return early, "keeping the local defaults" —
   * but the World and its door groups are built once at boot and never reset
   * per room, so what it actually kept was the LAST room's door set. Walk from
   * a room where you had removed doors into any un-migrated room and you
   * inherited the gap; the next edit there re-seeded four cardinals and they
   * all popped into being at once. Now every room presents its true default.
   */
  public reconcileDoorLayout(records: Map<string, DoorLayoutRecord>): void {
    this.followRoomShift();
    if (!this.dockingSystem) return; // docking ports not built yet
    // 🚪 Empty means one of TWO things now, and the marker tells them apart:
    // an un-migrated room (fall back to the four defaults) versus a room that
    // has genuinely declared it has NO doors — a fresh standalone station.
    const unseeded = records.size === 0 && !doorSetIsAuthoritative();
    if (unseeded) records = defaultDoorLayoutRecords();
    // 🧹 A free door that was deleted (here or by a peer) must not leave its
    // pairing behind — an orphan record publishes a phantom neighbour to every
    // client's exterior view and still offers transit into it. Skipped for an
    // UNSEEDED room: there, `records` is a synthesized default set, not
    // evidence that the owner's free doors are gone.
    if (!unseeded) {
      const reaped = reapOrphanPairings(new Set(records.keys()));
      if (reaped.length)
        console.info(`[doors] reaped orphan pairings: ${reaped.join(", ")}`);
    }
    // 🚪 Publish the door set to the pose layer FIRST — physicalDoorPose reads
    // it, and everything below (rebuildDoors, syncDoorGroups,
    // reconcileDoorPlacements, the editor's slice rebuild) poses doors. This
    // is the single push point that replaced the layout-kind global: it fires
    // on bind and on every door change, which is exactly when a pose can move.
    setDoorRecords(records);
    // 🚪 #91: a door that VANISHED takes its connector tube with it. The
    // editor's "unpair it first" rule guards only the removing client; a
    // deletion arriving from a peer lands straight here, and updatePairedVestibules
    // can never clean up afterwards because it iterates DOORS — which no longer
    // contains the id. The mesh would sit in the room forever.
    // Mid-walk-through the avatar is physically standing INSIDE the gangway
    // (review L1), so those are queued and drained by updatePairedVestibules on
    // a later frame instead of popping the tube out around them.
    for (const id of [...this.pairedVestibules.keys()]) {
      if (records.has(id)) continue;
      this.orphanVestibules.add(id);
    }
    this.drainOrphanVestibules();
    rebuildDoors(records); // walk-target membership (makes findDoor correct first)
    this.dockingSystem.syncDoorGroups(records); // 3D group add/remove/rebuild
    this.reconcileDoorPlacements(); // position the (possibly new) groups
    this.dockingSystem.refreshDoorInteractivity();
    // 🚪 #28 S6b: keep a live edit session's raycast index in sync with the door
    // groups just added / removed / rebuilt — a TARGETED door-slice rebuild that
    // preserves the current selection by id. Deliberately NOT the furniture
    // reconcile's forceExit+enter (~2076): that would deselect on every local
    // door edit (add/remove fire this synchronously via the doc observer).
    if (roomEdit.isEditModeActive()) roomEdit.onDoorLayoutChanged();
  }

  /**
   * Floor-plan work (owner request): the NORTH door unblocks DYNAMICALLY once
   * the fireplace no longer covers its approach — move the hearth aside and
   * the fourth door opens; move it back and the door disables again. The DEV
   * NORTH DOOR toggle still force-enables regardless (walkthrough tool).
   * Called after every furniture reconcile and at platform build.
   */
  /**
   * 🖼️ #80 S6: the freestanding brick-wall / window-wall SEGMENTS that used to
   * REPLACE a structural side wall are retired (the octagon hull is the wall now,
   * re-skinnable via the wallpaper editor), so nothing covers the legacy side
   * walls any more — `sideWallCovered` stays all-false. Kept only for the
   * `?octagon=0` fallback path (the legacy box room); a no-op under the octagon
   * default (sideWalls is empty). Still called after furniture reconciles / at
   * platform build so the legacy walls track the hull-edit view.
   */
  public updateSideWallCoverage(): void {
    this.sideWallCovered[0] = false;
    this.sideWallCovered[1] = false;
    this.sideWalls.forEach((wall) => {
      wall.visible = !this.hullEditView;
    });
    if (this.northWall) this.northWall.visible = !this.hullEditView;
  }

  /** Which built-in side walls are REPLACED by placed wall sections. */
  private sideWallCovered: boolean[] = [false, false];

  /** 🛰️ HULL EDIT presentation (editMode hull scope): walls drop so the
   *  outside is visible/clickable; the per-frame interior restore respects
   *  the flag, and clearing it re-runs the coverage rules. */
  private hullEditView = false;

  public setHullEditView(on: boolean): void {
    this.hullEditView = on;
    this.sideWalls.forEach((wall, i) => {
      wall.visible = !on && !this.sideWallCovered[i];
    });
    if (this.northWall) this.northWall.visible = !on;
  }

  /**
   * 🏝️ Apply room-type visual theme (lobby vs. outdoor casino pool).
   * Called from main.ts right after joinRoomAtEpoch completes so the floor
   * colour and wall visibility update before the fade-in reveals the room.
   * Safe to call multiple times — fully idempotent.
   */
  /** 🪧 Wayfinding lintels — text ENGRAVED into the wall above a door (owner
   *  request: no floating plate/"sticker"): a shallow recessed panel sunk
   *  into the tile wall (translucent darker wash — tiles ghost through —
   *  with a shadowed top lip and a lit bottom lip), letters chiselled with a
   *  dark upper edge + bright lower edge, one plane flush on the wall face.
   *  The quiet recessed backdrop is what lets the carving read over the busy
   *  tile grid — without it the letters dissolve into the grout lines. */
  private makeEngravedSign(
    title: string,
    ink: { shadow: string; light: string; face: string },
    recessedPanel = true,
  ): THREE.Group {
    const cv = document.createElement("canvas");
    cv.width = 512;
    cv.height = 128;
    const c = cv.getContext("2d")!;
    c.clearRect(0, 0, 512, 128); // transparent — the wall shows through
    if (recessedPanel) {
      c.fillStyle = "rgba(58, 92, 116, 0.55)"; // recessed panel wash
      c.fillRect(10, 10, 492, 108);
      c.fillStyle = "rgba(8, 30, 44, 0.6)"; // shadowed top/left lips
      c.fillRect(10, 10, 492, 7);
      c.fillRect(10, 10, 7, 108);
      c.fillStyle = "rgba(255, 255, 255, 0.55)"; // lit bottom/right lips
      c.fillRect(10, 111, 492, 7);
      c.fillRect(495, 10, 7, 108);
    }
    (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      "6px";
    c.font = 'bold 44px Georgia, "Palatino Linotype", serif';
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = ink.shadow; // recess shadow (upper edge)
    c.fillText(title, 256, 49);
    c.fillStyle = ink.light; // catch-light (lower edge)
    c.fillText(title, 256, 56);
    c.fillStyle = ink.face; // carved face popping off the dark recess
    c.fillText(title, 256, 52);
    // Slim flourish beneath, chiselled the same way.
    const flourish = (color: string, dy: number) => {
      c.strokeStyle = color;
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(186, 92 + dy);
      c.quadraticCurveTo(256, 101 + dy, 326, 92 + dy);
      c.stroke();
    };
    flourish(ink.shadow, -3);
    flourish(ink.face, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    // Lintel-banner proportions: wide enough to read at the room camera —
    // smaller plates dissolve into the tile grid.
    const geo = new THREE.PlaneGeometry(3.4, 0.66);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthTest: recessedPanel,
      depthWrite: recessedPanel,
    });
    const group = new THREE.Group();
    const front = new THREE.Mesh(geo, mat); // faces INTO the room
    front.rotation.y = Math.PI;
    front.renderOrder = recessedPanel ? 0 : 20;
    group.add(front);
    this.platformGroup.add(group);
    return group;
  }

  private ensureCasinoDecor(): void {
    if (this.casinoDecor) return;
    const group = new THREE.Group();
    group.name = "casino-theme-decor";

    const gold = new THREE.MeshStandardMaterial({
      color: 0xf4c45e,
      emissive: 0x7a3b08,
      emissiveIntensity: 0.18,
      metalness: 0.82,
      roughness: 0.2,
    });
    const crystalGlass = new THREE.MeshPhysicalMaterial({
      color: 0xffe9b0,
      metalness: 0,
      roughness: 0.08,
      transmission: 0.82,
      transparent: true,
      opacity: 0.24,
      thickness: 0.12,
      depthWrite: false,
    });
    const trellisGold = new THREE.MeshStandardMaterial({
      color: 0xd99b2b,
      emissive: 0x5a2604,
      emissiveIntensity: 0.12,
      metalness: 0.72,
      roughness: 0.28,
    });
    const vine = new THREE.MeshStandardMaterial({
      color: 0x174d24,
      roughness: 0.88,
    });
    const leafMaterials = [0x246c32, 0x358642, 0x4b9b4c].map(
      (color) =>
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.82,
        }),
    );
    const flowerGold = new THREE.MeshStandardMaterial({
      color: 0xffb51d,
      emissive: 0x8b3800,
      emissiveIntensity: 0.22,
      roughness: 0.48,
    });
    const berryRed = new THREE.MeshStandardMaterial({
      color: 0x9e1f2f,
      roughness: 0.5,
    });

    const addBox = (
      size: [number, number, number],
      position: [number, number, number],
      material: THREE.Material,
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
      mesh.position.set(...position);
      group.add(mesh);
    };

    const dollarCanvas = document.createElement("canvas");
    dollarCanvas.width = 128;
    dollarCanvas.height = 128;
    const dollarCtx = dollarCanvas.getContext("2d")!;
    dollarCtx.clearRect(0, 0, 128, 128);
    dollarCtx.font = "900 104px Georgia";
    dollarCtx.textAlign = "center";
    dollarCtx.textBaseline = "middle";
    dollarCtx.lineWidth = 8;
    dollarCtx.strokeStyle = "#6f3500";
    dollarCtx.strokeText("$", 64, 66);
    dollarCtx.fillStyle = "#ffd96b";
    dollarCtx.fillText("$", 64, 66);
    const dollarTexture = new THREE.CanvasTexture(dollarCanvas);
    dollarTexture.colorSpace = THREE.SRGBColorSpace;
    dollarTexture.minFilter = THREE.LinearMipmapLinearFilter;
    const dollarMaterial = new THREE.MeshBasicMaterial({
      map: dollarTexture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const addDollar = (
      position: [number, number, number],
      rotationY: number,
      size = 0.34,
    ) => {
      const symbol = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size),
        dollarMaterial,
      );
      symbol.position.set(...position);
      symbol.rotation.y = rotationY;
      symbol.renderOrder = 3;
      group.add(symbol);
    };

    // Camera-facing east and south walls become a layered grand-salon shell.
    addBox([0.16, 0.2, 11.2], [5.7, 3.22, 0], gold);
    addBox([11.2, 0.2, 0.16], [0, 3.22, 5.7], gold);
    addBox([0.16, 0.2, 11.2], [-5.7, 3.22, 0], gold);
    addBox([11.2, 0.2, 0.16], [0, 3.22, -5.7], gold);
    addBox([0.12, 0.12, 11.0], [5.64, 0.18, 0], gold);
    addBox([11.0, 0.12, 0.12], [0, 0.18, 5.64], gold);
    for (const offset of [-3.7, 0, 3.7]) {
      addBox([0.24, 2.66, 0.42], [5.56, 1.65, offset], crystalGlass);
      addBox([0.34, 0.18, 0.58], [5.56, 0.28, offset], gold);
      addBox([0.34, 0.18, 0.58], [5.56, 3.02, offset], gold);
      addBox([0.42, 2.66, 0.24], [offset, 1.65, 5.56], crystalGlass);
      addBox([0.58, 0.18, 0.34], [offset, 0.28, 5.56], gold);
      addBox([0.58, 0.18, 0.34], [offset, 3.02, 5.56], gold);
    }

    // Gold-dollar crown moulding on the north and west door walls only.
    for (let offset = -5.1; offset <= 5.1; offset += 0.85) {
      addDollar([offset, 3.04, -5.79], 0);
      addDollar([-5.79, 3.04, offset], Math.PI / 2);
    }

    const addStem = (
      from: THREE.Vector3,
      to: THREE.Vector3,
      radius = 0.035,
    ) => {
      const direction = to.clone().sub(from);
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(
          radius,
          radius * 1.08,
          direction.length(),
          6,
        ),
        vine,
      );
      stem.position.copy(from).add(to).multiplyScalar(0.5);
      stem.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        direction.normalize(),
      );
      group.add(stem);
    };

    const addFloralTrellis = (wall: "north" | "west") => {
      const alongX = wall === "north";
      const wallPlane = -5.52;
      const point = (along: number, y: number, inward = 0) =>
        new THREE.Vector3(
          alongX ? along : wallPlane + inward,
          y,
          alongX ? wallPlane + inward : along,
        );

      for (const along of [-4.8, -2.4, 0, 2.4, 4.8]) {
        addBox(
          alongX ? [0.07, 0.82, 0.07] : [0.07, 0.82, 0.07],
          [alongX ? along : wallPlane, 3.72, alongX ? wallPlane : along],
          trellisGold,
        );
      }
      addBox(
        alongX ? [10.7, 0.07, 0.07] : [0.07, 0.07, 10.7],
        alongX ? [0, 3.48, wallPlane] : [wallPlane, 3.48, 0],
        trellisGold,
      );
      addBox(
        alongX ? [10.7, 0.07, 0.07] : [0.07, 0.07, 10.7],
        alongX ? [0, 4.03, wallPlane] : [wallPlane, 4.03, 0],
        trellisGold,
      );

      const vinePoints: THREE.Vector3[] = [];
      for (let index = 0; index < 13; index++) {
        const along = -5.1 + index * 0.85;
        const y = 3.82 + Math.sin(index * 1.55) * 0.22;
        const center = point(along, y, 0.08);
        vinePoints.push(center);
        if (index > 0) addStem(vinePoints[index - 1], center);

        for (const side of [-1, 1]) {
          const leaf = new THREE.Mesh(
            new THREE.SphereGeometry(0.17, 7, 5),
            leafMaterials[(index + (side > 0 ? 1 : 0)) % leafMaterials.length],
          );
          leaf.scale.set(1.35, 0.48, 0.72);
          leaf.position.copy(center);
          leaf.position.y += side * 0.12;
          if (alongX) {
            leaf.position.x += side * 0.19;
            leaf.position.z += 0.09;
            leaf.rotation.z = side * 0.55;
          } else {
            leaf.position.z += side * 0.19;
            leaf.position.x += 0.09;
            leaf.rotation.x = side * 0.55;
          }
          leaf.rotation.y = index * 0.72;
          group.add(leaf);
        }

        if (index % 2 === 0) {
          const flowerCenter = center.clone();
          flowerCenter.y += 0.28;
          flowerCenter.add(point(0, 0, 0.16).sub(point(0, 0, 0)));
          for (let petal = 0; petal < 5; petal++) {
            const angle = (petal / 5) * Math.PI * 2;
            const bloom = new THREE.Mesh(
              new THREE.ConeGeometry(0.09, 0.22, 6),
              flowerGold,
            );
            bloom.position.copy(flowerCenter);
            if (alongX) {
              bloom.position.x += Math.cos(angle) * 0.1;
              bloom.position.y += Math.sin(angle) * 0.1;
              bloom.rotation.z = -angle + Math.PI / 2;
            } else {
              bloom.position.z += Math.cos(angle) * 0.1;
              bloom.position.y += Math.sin(angle) * 0.1;
              bloom.rotation.x = angle - Math.PI / 2;
            }
            group.add(bloom);
          }
        } else if (index % 3 === 0) {
          for (const drop of [-0.08, 0.08]) {
            const berry = new THREE.Mesh(
              new THREE.SphereGeometry(0.065, 7, 5),
              berryRed,
            );
            berry.position.copy(center);
            berry.position.y -= 0.2;
            if (alongX) berry.position.x += drop;
            else berry.position.z += drop;
            group.add(berry);
          }
        }
      }
    };

    addFloralTrellis("north");
    addFloralTrellis("west");

    // Casino doors occupy paired slots on north and west. Stamp both jambs
    // and the lintel without adding collision or narrowing the opening.
    for (const doorId of ["north", "south", "west", "east"] as const) {
      const pose = physicalDoorPose(doorId);
      const northSouth = pose.wall === "y-" || pose.wall === "y+";
      const inward =
        pose.wall === "y-" || pose.wall === "x-" ? 0.19 : -0.19;
      const faceYaw = northSouth ? 0 : Math.PI / 2;
      for (const side of [-1, 1]) {
        for (const y of [0.5, 1.2, 1.9, 2.6]) {
          addDollar(
            northSouth
              ? [pose.x + side * 1.27, y, pose.z + inward]
              : [pose.x + inward, y, pose.z + side * 1.27],
            faceYaw,
            0.3,
          );
        }
      }
      for (const along of [-0.9, -0.3, 0.3, 0.9]) {
        addDollar(
          northSouth
            ? [pose.x + along, 3.02, pose.z + inward]
            : [pose.x + inward, 3.02, pose.z + along],
          faceYaw,
          0.3,
        );
      }
    }

    const lightColors = [0xffbf48, 0xffd976, 0xffbf48, 0xffd976];
    const lightPositions = [
      [-3.3, 3.45, -2.8],
      [3.3, 3.45, -2.8],
      [-3.3, 3.45, 2.8],
      [3.3, 3.45, 2.8],
    ] as const;
    lightPositions.forEach(([x, y, z], index) => {
      const color = lightColors[index];
      const canopy = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.38, 0.1, 16),
        gold,
      );
      canopy.position.set(x, y + 0.18, z);
      group.add(canopy);
      for (let tier = 0; tier < 3; tier++) {
        const crystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.13 - tier * 0.02, 0),
          new THREE.MeshPhysicalMaterial({
            color: 0xffe5a3,
            emissive: color,
            emissiveIntensity: 0.65,
            metalness: 0.05,
            roughness: 0.08,
            transmission: 0.35,
            transparent: true,
            opacity: 0.9,
          }),
        );
        crystal.position.set(x, y - tier * 0.19, z);
        crystal.rotation.y = tier * (Math.PI / 4);
        group.add(crystal);
      }
      const light = new THREE.PointLight(color, 2.8, 6.5, 1.45);
      light.position.set(x, y - 0.22, z);
      group.add(light);
    });

    this.casinoDecor = group;
    this.platformGroup.add(group);
  }

  /** Paint the room and re-derive everything that depends on its contents.
   *  Takes NO room id — after the no-room-types ruling there is nothing here
   *  that may ask which room this is; the look comes from `theme` (the room's
   *  own setting) and every mechanic from the furniture actually present. */
  public applyRoomVisuals(
    returnDoorId?: DoorId,
    theme?: RoomTheme,
    doorLayout?: LegacyLayoutKind,
  ): void {
    // 🛰️ NO ROOM TYPES (owner ruling 2026-08-13): nothing below may ask what
    // KIND of room this is. Every mechanic that used to key on the two
    // flagship room ids is now driven by what the room CONTAINS — a pool is
    // pool plumbing wherever it sits, a casino is casino furniture wherever
    // it sits, and one room can hold both. The room's LOOK is a setting it
    // carries (stamped by a template or its owner); unstamped ⇒ plain
    // interior. `roomId` is now only ever logged from here.
    const resolvedTheme: RoomTheme = theme ?? "interior";
    // 🏖️ "beach" is an outdoor deck whose floor is SAND — same sky, same
    // sunward light, ghost doors; only the floor texture differs below.
    const beach = resolvedTheme === "beach";
    const deck = resolvedTheme === "outdoor-deck" || beach;
    const casinoTheme = resolvedTheme === "casino";
    this.isOutdoorDeck = deck;
    // (The legacy floor-visibility decision is NOT the theme's: see
    // legacyDeckHidesFloor / refreshOutdoorFloor.)
    // 🚪 The room's RETIRED door-layout kind — compat only. A door's physical
    // slot now comes from its own layout record (wall + lateral), which is what
    // lets a wall carry zero or many doors; this line only tells the doc layer
    // how to read a record written BEFORE that, in a room whose owner has not
    // re-seeded it. See the compat shim in doorLayoutDoc, which is where the
    // "casino-pairs"/"pool-pairs"/"legacy" tables now live and where they die.
    //
    // Nothing downstream branches on this any more. In particular a module born
    // with one door no longer has to ask for "legacy" to get its door centred:
    // seedDoorLayoutSingle writes an authoritative record and the shim skips it.
    // The room's OWN stamp only — the id-keyed default ("pool-pairs" for the
    // pool room, "casino-pairs" for everything else) was room-typing, and it
    // decided how a legacy record is read, which is a mechanic.
    setLegacyRoomDoorLayout(doorLayout);
    // …and re-publish the door set, because the shim's output depends on the
    // kind just set. The retired global was read LAZILY inside every pose call,
    // so a kind change took effect on the next pose with no help; a pushed
    // snapshot does not, and applyRoomVisuals is not followed by a door
    // reconcile (its caller runs reconcileDoorPlacements BEFORE binding the
    // layout doc). Without this line an un-migrated room entered through a
    // transit would pose its cardinals with the DEPARTURE room's kind.
    const applied = readAllDoorLayout();
    setDoorRecords(applied.size ? applied : defaultDoorLayoutRecords());

    // 🤖 One drink-service waiter implementation serves every authored room;
    // each room supplies a route through its own open aisles. Recreate on a
    // route change so transits swap the floor plan without duplicating logic.
    // Keyed on pool PRESENCE (like refreshOutdoorFloor), not the roomId — a
    // pool template dropped into a minted module runs the pool route too, while
    // a poolless sky deck (theme outdoor-deck, no pool) stays on the lobby route.
    // 🤖 #77C: reconcile the robot SET (one per placed charging-dock, else a
    // single ambient theme robot) against the current furniture.
    this.reconcileRobots(this.computeRobotPatrol());

    reposeDoorTargets(); // 🚪 #18: one currency — poses from the records
    this.dockingSystem?.repositionDoorGroups();
    // 🚪 One rule for every room: a door is walkable unless something is
    // physically in front of it (the fireplace). The casino used to force
    // its north door enabled purely because of its room id.
    this.updateNorthDoorForFireplace();
    this.dockingSystem?.refreshDoorInteractivity();

    // 🚪 #91: the sign context is stashed so refreshDoorSigns can re-run on
    // every door change — see that method. The built-in POOL/CASINO plaques
    // are gone with the room types: a door says what its OWNER named it
    // (authored labels, which already won over the built-ins anyway).
    this.doorSignContext = { returnDoorId };
    this.refreshDoorSigns();
    this.ensureCasinoDecor();
    if (this.casinoDecor) this.casinoDecor.visible = casinoTheme;

    // 🏊 Outdoor pool room floor — refreshOutdoorFloor decides how the sunken
    // water shows. Under `?octagon=1` (#80) the solid floor STAYS and only the
    // pool's water cells are punched out (poolHoleCells → the water sinks into
    // the basement through a real hole with a drawn-in basin bottom). The legacy
    // (flag-off) path HIDES the whole y=0 floor + grid so the pool's deck slabs
    // are the flooring; if the room has no pool, the solid floor is shown so
    // there's no void. The invisible clickPlane always catches walk clicks, so
    // navigation is unaffected. Re-run from reconcileFurniture on pool add/remove.
    this.refreshOutdoorFloor();

    // ☀️ Day/night: the outdoor pool room runs bright poolside daylight —
    // sky-blue backdrop, warm sun, nebula + stars hidden. Every other room
    // restores the warm-nebula night scheme (values mirror renderer.ts).
    const sc = this.scene;
    const amb = sc.getObjectByName("light-ambient") as
      | THREE.AmbientLight
      | undefined;
    const sun = sc.getObjectByName("light-sun") as
      | THREE.DirectionalLight
      | undefined;
    const hemi = sc.getObjectByName("light-hemi") as
      | THREE.HemisphereLight
      | undefined;
    const nebSky = sc.getObjectByName("nebula-sky");
    const starLayers = sc.children.filter((o) => o.name === "nebula-stars");
    if (deck) {
      // 🌌 OUTDOOR DECK: deep-space backdrop (the REAL nebula + star layers +
      // the orbiting ocean-planet, un-hidden by the centralized toggle below)
      // with warm, BRIGHT "sunward" light for the beach feel. Fog stays very
      // low so the interior reads crisp and airy (the nebula/star materials
      // ignore fog anyway — this just keeps the room itself un-hazed).
      sc.background = new THREE.Color(0x05070f); // deep space
      if (sc.fog instanceof THREE.FogExp2) {
        sc.fog.color.setHex(0x0a1420);
        sc.fog.density = 0.0016;
      }
      if (amb) {
        amb.color.setHex(0xfff2e0);
        amb.intensity = 1.05;
      }
      if (sun) {
        sun.color.setHex(0xfff0d0);
        sun.intensity = 1.75;
      } // warm sunward flood — bright beach daylight
      if (hemi) {
        hemi.color.setHex(0x9fd0ff); // soft ocean-planet sky glow
        hemi.groundColor.setHex(0xe8d8b8); // warm sand bounce
        hemi.intensity = 0.95;
      }
    } else if (casinoTheme) {
      sc.background = new THREE.Color(0x3b101b);
      if (sc.fog instanceof THREE.FogExp2) {
        sc.fog.color.setHex(0x5a1b28);
        sc.fog.density = 0.004;
      }
      if (amb) {
        amb.color.setHex(0xffe0b0);
        amb.intensity = 1.08;
      }
      if (sun) {
        sun.color.setHex(0xffd98a);
        sun.intensity = 1.85;
      }
      if (hemi) {
        hemi.color.setHex(0xffedcf);
        hemi.groundColor.setHex(0x6d1728);
        hemi.intensity = 0.72;
      }
    } else {
      // 🌅 LOBBY / INTERIOR: bright, cheerful MORNING light (owner request —
      // the old warm-nebula night read as dim). Soft sunrise-blue sky, gentle
      // gold sun, airy ambient.
      sc.background = new THREE.Color(0xbfe0f2); // soft morning sky
      if (sc.fog instanceof THREE.FogExp2) {
        sc.fog.color.setHex(0xcde8f5);
        sc.fog.density = 0.005;
      }
      if (amb) {
        amb.color.setHex(0xfff6e8);
        amb.intensity = 0.95;
      }
      if (sun) {
        sun.color.setHex(0xffeccb);
        sun.intensity = 1.35;
      } // low golden morning sun
      if (hemi) {
        hemi.color.setHex(0xdcefff);
        hemi.groundColor.setHex(0xd9cdbb);
        hemi.intensity = 0.7;
      }
    }
    // 🌌 Backdrop visibility — ONE centralized toggle AFTER the if/else (never
    // per-branch, so no branch can forget it and leaving a deck self-cleans):
    // the real nebula sky, the star layers, and the overhead ocean-planet show
    // ONLY on a deck. Doors ghost to faint glass on the open-air deck too.
    const showSpace = deck;
    if (nebSky) nebSky.visible = showSpace;
    starLayers.forEach((s) => {
      s.visible = showSpace;
    });
    if (this.deckPlanet) this.deckPlanet.visible = showSpace;
    this.dockingSystem?.setGhostDoors(deck);

    this.themeFloor = beach
      ? "sand"
      : deck
        ? "stone"
        : casinoTheme
          ? "carpet"
          : "wood";
    this.applyFloorLook();

    // 🧊 Walls: the pale-blue tile wall shows in BOTH rooms (owner request —
    // it carries the starry windows and reads light/airy at its glassy
    // opacity). No tint — the tile texture's own palette is the look.
    const themedWalls: THREE.Mesh[] = [...this.sideWalls];
    if (this.northWall) themedWalls.push(this.northWall);
    themedWalls.forEach((wall, i) => {
      wall.visible =
        !this.hullEditView &&
        (wall === this.northWall || !this.sideWallCovered[i]);
      const mat = wall.material as THREE.MeshStandardMaterial;
      if (mat && "color" in mat) {
        mat.color.setHex(casinoTheme ? 0xffdfad : 0xffffff);
        mat.roughness = casinoTheme ? 0.5 : 0.72;
        mat.metalness = casinoTheme ? 0.08 : 0;
        mat.needsUpdate = true;
      }
    });
    const themeLabel = beach
      ? "sand floor"
      : deck
      ? "stone deck floor"
      : casinoTheme
        ? "festival carpet"
        : "wood floor";
    console.log(
      `🏝️ Room visuals applied: ${themeLabel} · theme=${resolvedTheme}`,
    );
  }

  /**
   * 🖼️ Dress the room floor: a covering the owner painted on it (the `deck`
   * wallpaper surface, issue 326) when there is one, else the floor the room's
   * theme gives it (themeFloor). Re-run when the theme changes
   * (applyRoomVisuals), when the coverings change (reconcileWallpaper) and when
   * the room is resized (reconcileRoomShape), since every floor tiles per metre.
   * Only the look changes: the floor's opacity (the morph fade) is left alone.
   */
  private applyFloorLook(): void {
    const mat = this.floorMat;
    if (!mat) return;
    const { halfX, halfZ } = roomHalfExtents();
    const covering = resolveFloorWallpaper(
      readAllWallpaper().get("deck") ?? "plain",
      2 * halfX,
      2 * halfZ,
    );
    let map: THREE.Texture | null;
    let roughness: number;
    let metalness: number;
    if (covering) {
      ({ map, roughness, metalness } = covering);
    } else if (this.themeFloor === "sand") {
      if (!this.sandFloorTex) this.sandFloorTex = this.makeSandFloorTex();
      [map, roughness, metalness] = [this.sandFloorTex, 0.98, 0.0];
    } else if (this.themeFloor === "stone") {
      // Swap to a stone-tile texture (created once, cached).
      if (!this.outdoorFloorTex)
        this.outdoorFloorTex = this.makeOutdoorFloorTex();
      [map, roughness, metalness] = [this.outdoorFloorTex, 0.92, 0.0];
    } else if (this.themeFloor === "carpet") {
      if (!this.casinoFloorTex)
        this.casinoFloorTex = this.makeCasinoFloorTex();
      [map, roughness, metalness] = [this.casinoFloorTex, 0.48, 0.08];
    } else {
      // Restore original lobby wood herringbone.
      [map, roughness, metalness] = [this.woodTex, 0.78, 0.0];
    }
    // A plank or a tile is as large in every room: so many repeats over 12 m.
    if (!covering) {
      const per12m = this.themeFloor === "carpet" ? 2.5 : 3.5;
      map?.repeat.set((per12m * halfX) / 6, (per12m * halfZ) / 6);
    }
    mat.map = map;
    // No tint: every texture here carries its own palette (a covering's spec
    // colour is white too).
    mat.color.setHex(covering ? covering.color : 0xffffff);
    mat.roughness = roughness;
    mat.metalness = metalness;
    mat.needsUpdate = true;
  }

  private makeCasinoFloorTex(): THREE.Texture {
    const size = 512;
    const cv = document.createElement("canvas");
    cv.width = size;
    cv.height = size;
    const c = cv.getContext("2d")!;
    c.fillStyle = "#5A1018";
    c.fillRect(0, 0, size, size);

    const tile = 64;
    for (let row = 0; row < size / tile; row++) {
      for (let col = 0; col < size / tile; col++) {
        const cx = col * tile + tile / 2;
        const cy = row * tile + tile / 2;
        c.fillStyle = (row + col) % 2 === 0 ? "#9E2633" : "#741A25";
        c.fillRect(col * tile + 4, row * tile + 4, tile - 8, tile - 8);
        c.fillStyle = "#D7A236";
        c.fillRect(cx - 7, cy - 7, 14, 14);
        c.fillStyle = "#4A9A3A";
        c.fillRect(cx - 3, cy - 3, 6, 6);
      }
    }
    c.strokeStyle = "#B77B24";
    c.lineWidth = 4;
    for (let p = 0; p <= size; p += tile) {
      c.beginPath();
      c.moveTo(p, 0);
      c.lineTo(p, size);
      c.stroke();
      c.beginPath();
      c.moveTo(0, p);
      c.lineTo(size, p);
      c.stroke();
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * 🏊 Floor visibility for the outdoor pool room. The solid y=0 floor is
   * hidden there so the sunken water shows through the pool's deck — but only
   * while a pool is actually present. If the pool is removed (it's movable
   * furniture now), restore the floor so the room isn't a void. Idempotent;
   * called from applyRoomVisuals (on entry) and reconcileFurniture (when the
   * pool is added/removed). Non-outdoor rooms always show the floor.
   * PUBLIC so the local edit-mode add/remove paths can call it too (reconcile
   * covers remote changes; editMode's local splice/spawn does not).
   */
  public refreshOutdoorFloor(): void {
    // A pool (either style) sinks its water below the floor; so does the
    // 🏊 infinity pool, whose terraces are cut into it (isFloorCutKind).
    const hasCut = FURNITURE.some(
      (i) => isFloorCutKind(i.kind),
    );
    if (OCTAGON_HULL) {
      // 🛑📐 #80: keep the floor SOLID and cut a hole ONLY where the water is
      // — the deck keeps its floor. The hole is the water's EXACT outline
      // (floorCutOutlines: the swim pool's curve, or the infinity pool's staircase),
      // so no solid floor peeks over the water (the old 1 m cell holes couldn't
      // match the curve). The basin (with its drawn-in bottom) sinks into the
      // basement through the hole. Nothing sunk ⇒ no holes, plus any demo rect.
      const rects: Array<{ x0: number; z0: number; x1: number; z1: number }> = [];
      if (this.demoFloorHole) rects.push(this.demoFloorHole);
      this.setFloorHoles(rects, hasCut ? floorCutOutlines(FURNITURE) : []);
      if (this.platformFloor) this.platformFloor.visible = true;
      if (this.platformGrid) this.platformGrid.visible = !hasCut;
      return;
    }
    // Legacy (no octagon): hide the whole floor/grid wherever a SWIM pool is
    // present — its deck slabs provide the visible flooring instead. The
    // infinity pool has no deck, so it must not trigger this (Copilot review,
    // PR #169); without the octagon hull it simply sits in the floor.
    // …and only the pools that HAVE deck slabs: the beach river is a cut in
    // the floor with a sand apron, not a deck — hiding the floor for it left
    // the room a void (Copilot review, PR #169).
    const hasDeck = FURNITURE.some((i) => i.kind === "lazy-pool" || i.kind === "classic-pool");
    this.legacyDeckHidesFloor = hasDeck;
    if (this.platformFloor) this.platformFloor.visible = !hasDeck;
    if (this.platformGrid) this.platformGrid.visible = !hasDeck;
  }

  /**
   * 🎰 #76: while ROOM-EDITING, draw a flat ring on the floor at every table
   * standing position (STANDS) so the owner can see where the stand slots land
   * — and watch them move as they drag a table. Amber = the reserved wheel-head
   * (owner / owner's robot); cyan = an open position. Hidden outside edit mode.
   * A reused pool of rings lives in platformGroup (room space, like furniture)
   * and is repositioned from STANDS each frame; STANDS itself is re-derived on
   * every furniture reconcile, so a moved table drags its rings along.
   */
  private updateStandMarkers(): void {
    const editing = roomEdit.isEditModeActive();
    if (!editing) {
      if (this.standMarkers) this.standMarkers.visible = false;
      return;
    }
    if (!this.standMarkers) {
      this.standMarkers = new THREE.Group();
      this.standMarkers.name = "standMarkers";
      this.platformGroup.add(this.standMarkers);
    }
    const group = this.standMarkers;
    group.visible = true;
    // Grow the ring pool to cover every stand slot.
    while (group.children.length < STANDS.length) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.26, 0.4, 28),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0.6,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2; // lie flat on the floor
      ring.renderOrder = 3; // over the floor, under furniture picks
      group.add(ring);
    }
    // Position + colour one ring per stand slot; hide any surplus.
    group.children.forEach((child, i) => {
      const ring = child as THREE.Mesh;
      if (i >= STANDS.length) {
        ring.visible = false;
        return;
      }
      const slot = STANDS[i];
      ring.visible = true;
      ring.position.set(slot.front.x, 0.05, slot.front.z);
      // Any reserved operator slot (roulette wheelHead / craps stickman) rings
      // gold; open player stands ring cyan.
      (ring.material as THREE.MeshBasicMaterial).color.setHex(
        slot.role ? 0xffb733 : 0x35e0ff,
      );
    });
  }

  /**
   * 🏖️ Beach sand: a warm yellow ground with thousands of grains in four
   * tones — the noisy Habbo sand tile, not a smooth colour. Deterministic
   * PRNG so every client draws the same grain.
   */
  private makeSandFloorTex(): THREE.Texture {
    const W = 512,
      H = 512;
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const c = cv.getContext("2d")!;
    // 🏖️ WHITE beach sand (owner ruling 2026-09-25): the party skill's
    // reference palette (#fbf7ee), not the golden sand tried first — the
    // grain is the same pixel noise in four near-white tones, so it still
    // reads as sand rather than as a blank floor.
    c.fillStyle = "#FBF7EE";
    c.fillRect(0, 0, W, H);
    let seed = 0x9e3779b9;
    const rnd = () => {
      seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) >>> 0);
      seed = (Math.imul(seed ^ (seed >>> 12), 0x297a2d39) >>> 0);
      return ((seed ^ (seed >>> 15)) >>> 0) / 4294967296;
    };
    const TONES = ["#EBE3D2", "#FFFDF7", "#D4C9B2", "#F3ECDC"];
    for (let n = 0; n < 26000; n++) {
      c.fillStyle = TONES[n % 4];
      c.globalAlpha = 0.35 + rnd() * 0.4;
      const sz = rnd() < 0.8 ? 1 : 2;
      c.fillRect(Math.floor(rnd() * W), Math.floor(rnd() * H), sz, sz);
    }
    c.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * 🏝️ Canvas stone-tile floor texture for the outdoor casino pool room.
   * Large square tiles in warm beige/sandstone, with grout lines and subtle
   * surface variation to distinguish from the lobby's herringbone wood.
   * Created lazily on first outdoor entry and cached for the session.
   */
  private makeOutdoorFloorTex(): THREE.Texture {
    const W = 512,
      H = 512;
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const c = cv.getContext("2d")!;

    // 🧊 Calippo-Lido white checkerboard: fine white tiles alternating with a
    // whisper-of-blue tile, powder blue-white grout — matches the lazy-pool's
    // deck slabs (furniture.ts makePoolTileTex).
    c.fillStyle = "#D9E8F2"; // grout
    c.fillRect(0, 0, W, H);

    const TW = 40,
      TH = 40,
      G = 3; // small fine grid
    for (let row = 0; row * (TH + G) < H; row++) {
      for (let col = 0; col * (TW + G) < W; col++) {
        const x = col * (TW + G);
        const y = row * (TH + G);
        // Checkerboard: white ↔ pale blue-white
        c.fillStyle = (row + col) % 2 === 0 ? "#FFFFFF" : "#EDF5FB";
        c.fillRect(x + G, y + G, TW - G, TH - G);
        // Soft highlight top-left edge
        c.fillStyle = "rgba(255,255,255,0.55)";
        c.fillRect(x + G, y + G, TW - G, 2);
        c.fillRect(x + G, y + G, 2, TH - G);
      }
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public updateNorthDoorForFireplace(): void {
    // Every door whose PHYSICAL slot sits on the north wall is gated by the
    // hearth (the paired layout moves the logical SOUTH door up there too):
    // move the fireplace aside and the covered door opens; move it back and
    // it disables again. The DEV NORTH DOOR toggle still force-enables the
    // north door regardless (walkthrough tool).
    // North wall sits at z = -halfZ (default -6); the zone spans from just
    // outside it (−0.2 m) to the door's stand-point (+1.6 m).
    const { halfZ } = roomHalfExtents();
    // 🚪 #91: gate EVERY door physically on the north wall, not just the two
    // cardinal ids. An editor-placed free door up there used to stay walkable
    // with the hearth in front of it, and its scripted walk-through then took
    // the avatar straight through the fireplace. Cardinals resolve their wall
    // through the layout tables; a free door carries it in its record.
    const layout = readAllDoorLayout();
    for (const door of DOORS) {
      const id = door.id as string;
      const wall = isCardinalDoorId(id)
        ? physicalDoorPose(id as DoorId).wall
        : layout.get(id)?.wall;
      if (wall !== "y-") continue;
      // Approach zone in front of the north wall opening (the zone reaches to
      // the door's `front` stand-point). 🧱 #66 S1: the zone FOLLOWS the door —
      // centred on its slid position (front.x carries the slide delta).
      const cx = door.front.x;
      const half = DOOR_OPENING_WIDTH / 2 + DOOR_POST_WIDTH; // the full frame
      const zone = {
        x0: cx - half,
        x1: cx + half,
        z0: -halfZ - 0.2,
        z1: -halfZ + 1.6,
      };
      const blocked = FURNITURE.some((item) => {
        if (item.kind !== "fireplace-wall") return false;
        const fp = FURNITURE_DEFS[item.kind].footprint;
        if (!fp) return false; // footprint-less def — nothing to block with
        const w = item.rot % 2 === 0 ? fp.w : fp.d;
        const d = item.rot % 2 === 0 ? fp.d : fp.w;
        const x0 = item.pos.x - w / 2,
          x1 = item.pos.x + w / 2;
        const z0 = item.pos.z - d / 2,
          z1 = item.pos.z + d / 2;
        return x0 < zone.x1 && x1 > zone.x0 && z0 < zone.z1 && z1 > zone.z0;
      });
      const unlocked = id === "north" && northDoorUnlocked();
      door.enabled = unlocked || !blocked;
    }
  }

  /** `empty`: no records means nothing stands here, in a module nobody has
   *  come to furnish yet. */
  public reconcileFurniture(records: Map<string, FurnitureRecord>, empty = false): void {
    this.followRoomShift();
    if (records.size === 0 && !empty) return; // unseeded — keep local defaults
    if (!this.furnitureBuilt) return; // platform not built yet

    const changedIds = new Set<string>();

    // 1. Removals — local items no longer in the shared layout. An id that
    // a change this page heard or made wrote a record of another kind under
    // holds another item now: the one that stood there goes as one removed
    // does (its visuals, its handles, its table's session), and step 2
    // builds the one the layout holds. Without this a page that came in
    // while a sofa lay under a table's id kept the sofa when the table was
    // put back (only poses were ever moved in place). (layoutKeeps: not an
    // item of the room left whose id holds another kind here.)
    for (const item of [...FURNITURE]) {
      if (layoutKeeps(item, records)) continue;
      this.evictAndDefocusForItem(item.id);
      // A removal this page made of the room's layout (a template it
      // applied), one it heard, or a table of the room left behind.
      this.removeFurnitureVisuals(
        item.id,
        layoutRemovedHere(item.id) ? "local" : layoutRemoved(item.id) ? "heard" : "elsewhere",
      );
      const idx = FURNITURE.findIndex((i) => i.id === item.id);
      if (idx !== -1) FURNITURE.splice(idx, 1);
      changedIds.add(item.id);
    }

    // 2. Adds + moves.
    for (const [id, rec] of records) {
      const existing = FURNITURE.find((i) => i.id === id);
      if (!existing) {
        const item: FurnitureItem = {
          id,
          kind: rec.kind,
          pos: { x: rec.x, z: rec.z },
          rot: rec.rot,
          movable: rec.movable,
        };
        if (rec.mountParent !== undefined) item.mountParent = rec.mountParent; // 🛰️ hull stack
        if (rec.bay !== undefined) item.bay = rec.bay; // 🏬 in a rack
        // Records can't carry hand-authored footprintOverrides — restore the
        // authored obstacle when the item sits at its exact authored pose, so
        // a doc round-trip (cross-room travel) bakes the same walkable grid
        // as a fresh boot (per-client grid drift otherwise).
        const authored = authoredFootprint(id, rec.x, rec.z, rec.rot);
        if (authored && rec.mountParent === undefined) item.footprintOverride = authored;
        FURNITURE.push(item);
        this.registerFurnitureGroup(item, /* reveal */ true);
        changedIds.add(id);
      } else if (
        existing.pos.x !== rec.x ||
        existing.pos.z !== rec.z ||
        existing.rot !== rec.rot ||
        existing.mountParent !== rec.mountParent ||
        existing.bay !== rec.bay
      ) {
        this.evictAndDefocusForItem(id);
        // 🗄️ A machine looks another way in a rack than on the floor, and is a part of the one
        // that it is in.
        const anew = machineOf(existing.kind) !== undefined && asBay(existing.bay)?.rack !== asBay(rec.bay)?.rack;
        existing.pos = { x: rec.x, z: rec.z };
        existing.rot = rec.rot;
        if (rec.mountParent === undefined) delete existing.mountParent;
        else existing.mountParent = rec.mountParent;
        existing.bay = rec.bay;
        if (anew && this.removeFurnitureVisuals(id)) this.registerFurnitureGroup(existing, /* reveal */ true);
        else this.placeFurniture(existing);
        changedIds.add(id);
      }
    }

    // Floor-plan work: run BEFORE the no-change early-return — the LOCAL
    // owner's own move self-echoes with an empty diff (see module header), and
    // their north door must still unblock. Cheap (one AABB test).
    this.updateNorthDoorForFireplace();
    this.updateSideWallCoverage(); // 🧱🪟 wall sections replace the built-in wall
    // 🏊 A pool added/removed toggles whether the outdoor room shows its solid
    // floor (cheap array scan; before the no-change return so a self-echoed
    // local removal still reveals the floor).
    this.refreshOutdoorFloor();

    if (changedIds.size === 0) return;

    // Same order commitCarry/commitSpawn use: seats AND devices bake world-space
    // fronts/poses off the fresh walkable grid, then replan in-flight nav.
    this.rebakeRoom();
    // 🤖 #77C: a placed/removed/moved charging-dock spawns/disposes/repositions
    // its robot. The patrol ROUTE is recomputed from the CURRENT furniture too,
    // so adding/removing a pool re-routes the robots without a re-entry (a pool
    // dropped into a casino switches it to the pool route, and back on removal).
    this.reconcileRobots(this.computeRobotPatrol());
    // Replan per changed item (review fix): onObstaclesChanged only cancels an
    // in-flight APPROACH/FINE/TURN toward the item when given that item's id —
    // a no-arg call left a joiner walking to (and sitting/focusing onto) where
    // a remotely moved/removed item USED to be. evictAndDefocusForItem above
    // handles the already-SEATED/FOCUSED case; this handles the approach case.
    for (const id of changedIds) {
      this.player.onObstaclesChanged(id);
    }

    // A live edit session indexed its raycast targets on enter; refresh it so
    // a remotely-added piece is selectable and a removed one drops out.
    if (roomEdit.isEditModeActive()) {
      roomEdit.forceExit();
      roomEdit.enter(this);
    }
  }

  /**
   * A remote layout change is about to move or remove item `id`. Protect the
   * LOCAL player from being stranded on it (issue #60 E4 hazards): stand them
   * up if seated on it, and drop a device focus anchored to it (the eye/anchor
   * baked in world space go stale the moment it moves). Seat ids are
   * `${itemId}:${idx}`; a device's id IS the item id (buildDeviceList).
   */
  private evictAndDefocusForItem(id: string): void {
    const seatedId = this.player.getSeatedSeatId();
    if (seatedId && seatedId.startsWith(`${id}:`)) {
      this.player.evictFromSeat();
    }
    // (🗄️ Or it is one of the drawers under it: goToDrawer.)
    const device = deviceFocus.isActive() ? deviceFocus.getActiveDeviceId() : null;
    if (`${device}/`.startsWith(`${id}/`)) deviceFocus.forceRelease();
  }

  /** 🖥️ Hang a panel elsewhere on the room's walls (settleRoomPanels). It is
   *  no obstacle, so what is used from it is all that moves along. */
  public rehang(item: FurnitureItem, pos: { x: number; z: number }, rot: Rot): void {
    this.evictAndDefocusForItem(item.id);
    item.pos = { x: pos.x, z: pos.z };
    item.rot = rot;
    this.placeFurniture(item);
    rebuildDevices();
    this.player.onObstaclesChanged(item.id);
  }

  /** ⛓️🥣 A faucet dish stands in this room (main.ts polls its status then). */
  public hasFaucetDish(): boolean {
    return this.faucetDishes.size > 0;
  }

  /**
   * Despawn ONE furniture item's visuals and deregister every per-item
   * handle — the exact inverse of the per-item registration that both
   * registerFurnitureGroup and devMenu's registerSpawnedGroup perform through
   * registerFurnitureHandles (#53 remove-to-inventory). Scene-graph and
   * World-collection side only:
   * the FURNITURE registry splice and the rebake pipeline (obstacles → grid
   * → seats → devices → replan) are the CALLER's responsibility, mirroring
   * how commitCarry/spawnFurniture own that pipeline around their mutation.
   *
   * What it was drawn with goes by disposeItemGroup (furniture.ts).
   *
   * Deleting from wallScreens/trunkLids/holoSpinners is what stops update()
   * driving freed handles: the 1 Hz screen redraw, the per-frame lid ease
   * and the holo-ring spin all iterate those collections.
   *
   * `closing` says how this page comes to remove it (casinoDoc
   * TableClosing): its own edit, a removal it heard from the room, or the
   * room it left (the reconcile against the doc it joined).
   */
  public removeFurnitureVisuals(itemId: string, closing: TableClosing = "local"): boolean {
    const group = this.furnitureGroups.get(itemId);
    if (!group) return false;
    this.platformGroup.remove(group);
    this.furnitureGroups.delete(itemId);
    this.wallScreens.delete(itemId);
    this.trunkLids.delete(itemId);
    // #45 merge (review F1): without this, a removed game table leaves a live
    // handle — update() tweens against disposed meshes and the games-map
    // mirror re-uploads a freed CanvasTexture every doc change.
    this.gameTableTops.delete(itemId);
    this.slotMachineVisuals.delete(itemId);
    // 🪙 The cabinet frees its chip geometry and materials itself: they exist
    // before any chip is drawn, so the traversal below can't reach them all.
    this.coinPusherVisuals.get(itemId)?.dispose();
    this.coinPusherVisuals.delete(itemId);
    this.arcadeCabinetVisuals.delete(itemId);
    closeGearCard(itemId);
    this.propAnims.delete(itemId);
    this.mapHolograms.delete(itemId);
    this.airHockeyVisuals.delete(itemId);
    this.tvScreens.delete(itemId);
    this.arcadeScreens.delete(itemId);
    // 📺 #186: a removed set takes its theatre and this client's hold on its
    // remote with it — nothing keeps playing, or heartbeating, to a record
    // whose set is gone (no-ops for every other kind).
    if (isTvTheatreOpen(itemId)) closeTvTheatre();
    forgetTv(itemId);
    // And the picture to another set that is on, now, not at the next
    // half-second tick. Runs pre-splice, so the removed id is excluded by
    // hand; under the same drive flag as the tick, so a teardown cannot put
    // a departed room's picture back up.
    if (tvDriveArmed()) {
      updateTvPicture(FURNITURE.filter((i) => isTvKind(i.kind) && i.id !== itemId).map((i) => i.id));
    }
    // 🕹 #193: likewise a removed cabinet takes its stage (which swallows
    // the world's keys while it is up) and this page's seat with it.
    if (isArcadeStageOpen(itemId)) closeArcadeStage();
    forgetCabinet(itemId);
    this.alligatorsVisuals.delete(itemId);
    this.casinoTableVisuals.delete(itemId);
    this.faucetDishes.delete(itemId);
    this.chalkboards.delete(itemId);
    disposeChalkboard(itemId);
    this.crtDesks.delete(itemId);
    forgetCasinoTable(itemId);
    // 🎰🤖 #77B: reclaim the croupier narration edge-detect entry for this table.
    this.croupierNarrated.delete(itemId);
    forgetComputedTable(itemId);
    // 🎰 A roulette table removed mid-round must refund outstanding stakes (the
    // operator) and wipe its casino keys — else bettors' debited chips vanish
    // and table:/bets: records orphan. Runs pre-splice, so the kind is still known.
    const removedKind = FURNITURE.find((i) => i.id === itemId)?.kind;
    if (removedKind === "roulette-table") {
      closeTable(itemId, closing);
    } else if (removedKind === "craps-table") {
      closeCrapsTable(itemId, closing);
    } else if (removedKind === "slot-machine") {
      clearPendingSlotPlays(itemId);
      closeSlotMachine(itemId, canRunCroupier() || canEditRoom().ok);
    } else if (removedKind === "coin-pusher") {
      // 🪙 Stop operating it here. The deed holder's session that operates it
      // pays the chips still inside to the deed holder and wipes its keys.
      closeCoinPusher(itemId);
    } else if (removedKind === "air-hockey-table") {
      // 🏒 #115: drop the runtime session (stops the frame drive + tick
      // routing to the freed handle) and wipe the table's doc state. Moves
      // never pass here (the reconcile re-poses the existing group), so this
      // only fires on true removals; the delete is idempotent, safe for every
      // observing client to run.
      closeAirHockeyTable(itemId);
      clearTable(itemId);
    } else if (removedKind === "alligators-table") {
      // 🐊 #185: the same as air hockey — runtime session out, doc state wiped.
      closeAlligatorsTable(itemId);
      clearTable(itemId);
    } else if (removedKind && ARCADE_CABINET_KINDS.has(removedKind)) {
      // 🕹️ A removed cabinet's shared game ends with it, for everyone.
      closeArcadeCabinet(itemId);
      writeArcade(itemId, null);
      closeNativeArcadeCabinet(itemId);
      writeNativeArcade(itemId, null);
    }
    // 🧬 A vat removed mid-spawn-cycle must also end the ceremony, because
    // its onOpen would otherwise never fire (only the HOLD watchdog would).
    // The clone is released on its next update, once the vat has left the
    // obstacles, where it stands or at the nearest free spot. A clone already
    // released but with the seal still pending is unbound too, so nothing
    // keeps pointing at the removed vat (or rebinds to a new item with the
    // same id). Removing some other vat leaves the ceremony alone.
    for (const tank of [...this.cloneVats.keys()].filter((id) => vatOfTank(id) === itemId)) {
      this.cloneVats.delete(tank);
      if (tank !== this.activeVatId) continue;
      this.player.abortVatSpawn();
      this.activeVatId = null;
    }

    const parts = new Set<THREE.Object3D>();
    group.traverse((obj) => parts.add(obj));
    disposeItemGroup(group);
    this.furnitureMeshes = this.furnitureMeshes.filter((m) => !parts.has(m));
    this.furnitureLights = this.furnitureLights.filter(
      ({ light }) => !parts.has(light),
    );
    this.holoSpinners = this.holoSpinners.filter(
      ({ mesh }) => !parts.has(mesh),
    );
    return true;
  }

  /**
   * Add atmosphere effects: pendant lights, holographic display,
   * space-view windows, floating particles.
   */
  private addAtmosphereEffects() {
    const m = (
      color: number,
      rough = 0.72,
      metal = 0.06,
      em = 0x000000,
      emI = 0,
    ) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: rough,
        metalness: metal,
        emissive: em,
        emissiveIntensity: emI,
        transparent: true,
        opacity: 0,
      });

    const place = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      ry = 0,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      if (ry) mesh.rotation.y = ry;
      this.platformGroup.add(mesh);
      this.furnitureMeshes.push(mesh);
      return mesh;
    };

    const addLight = (
      light: THREE.PointLight,
      x: number,
      y: number,
      z: number,
      ti: number,
    ) => {
      light.position.set(x, y, z);
      this.platformGroup.add(light);
      this.furnitureLights.push({ light, targetIntensity: ti });
    };

    // ── SPACE-VIEW WINDOWS on side walls ──────────────────────────────────────
    const makeStarTex = (top: string, bot: string): THREE.CanvasTexture => {
      const cv = document.createElement("canvas");
      cv.width = 256;
      cv.height = 192;
      const ctx = cv.getContext("2d")!;
      const g = ctx.createLinearGradient(0, 0, 0, 192);
      g.addColorStop(0, top);
      g.addColorStop(1, bot);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 192);
      for (let i = 0; i < 140; i++) {
        ctx.beginPath();
        ctx.arc(
          Math.random() * 256,
          Math.random() * 192,
          Math.random() * 1.3,
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = `rgba(255,255,255,${0.35 + Math.random() * 0.65})`;
        ctx.fill();
      }
      // Soft nebula bloom
      for (let i = 0; i < 2; i++) {
        const gr = ctx.createRadialGradient(
          Math.random() * 256,
          Math.random() * 192,
          4,
          128,
          96,
          70,
        );
        gr.addColorStop(
          0,
          i === 0 ? "rgba(80,170,255,0.20)" : "rgba(255,150,70,0.14)",
        );
        gr.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, 256, 192);
      }
      const starTex = new THREE.CanvasTexture(cv);
      // Nearest-neighbour keeps the tiny pixel stars crisply rendered.
      starTex.minFilter = THREE.NearestFilter;
      starTex.magFilter = THREE.NearestFilter;
      starTex.generateMipmaps = false;
      return starTex;
    };

    // 🪟 #80: the octagon hull carries REAL window holes now (walls/roof/floor via
    // windowLayout.collectWindowOpenings), so the legacy flat star-window PANES on
    // the west wall are retired under octagon — they'd otherwise sit against the
    // octagon wall. Kept for the legacy flat-box room (?octagon=0).
    if (!OCTAGON_HULL) {
      const winGeo = new THREE.PlaneGeometry(2.2, 1.65);
      const winZs = [-2.8, 0.6];
      winZs.forEach((wz) => {
        // Left wall — cool cerulean tint
        const winL = new THREE.Mesh(
          winGeo.clone(),
          new THREE.MeshBasicMaterial({
            map: makeStarTex("#010d22", "#041530"),
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
          }),
        );
        winL.rotation.y = Math.PI / 2;
        winL.position.set(-5.81, 2.1, wz);
        this.platformGroup.add(winL);
        this.furnitureMeshes.push(winL);
        // Frame
        place(
          new THREE.BoxGeometry(0.06, 1.85, 2.42),
          m(0x8899aa, 0.48, 0.62),
          -5.84,
          2.1,
          wz,
        );
        addLight(new THREE.PointLight(0x3388ff, 0, 4.5), -5.5, 2.1, wz, 0.5);

        // Right wall removed — no paintings or frames on that side
      });
    }

    // (Coloured throw cushions moved into the sofa builders — furniture.ts.)

    // ── AMBIENT WALL FILL — cool bounce light at the ceiling edge ─────────────
    // The emissive blue strip that used to mark this line is retired: it was a
    // fixed 10.8 m bar at x=-5.76 that never scaled with the room, so under the
    // octagon hull it floated free of any wall — a stray blue bar up in the
    // roof. Only its soft fill light remains, so the west side keeps its cool
    // wash with no visible fixture.
    this.wallFill = new THREE.PointLight(0x1155bb, 0, 14);
    addLight(this.wallFill, 0.5 - roomHalfExtents().halfX, 3.8, 0, 0.55);

    // ── FLOATING DUST MOTES ───────────────────────────────────────────────────
    const COUNT = 220;
    this.particlePositions = new Float32Array(COUNT * 3);
    this.scatterMotes();
    const pCols = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      const rc = Math.random();
      if (rc < 0.38) {
        pCols[i * 3] = 0.92;
        pCols[i * 3 + 1] = 0.78;
        pCols[i * 3 + 2] = 0.38;
      } // gold
      else if (rc < 0.62) {
        pCols[i * 3] = 0.25;
        pCols[i * 3 + 1] = 0.62;
        pCols[i * 3 + 2] = 1.0;
      } // blue
      else if (rc < 0.8) {
        pCols[i * 3] = 0.92;
        pCols[i * 3 + 1] = 0.42;
        pCols[i * 3 + 2] = 0.35;
      } // rose
      else {
        pCols[i * 3] = 1.0;
        pCols[i * 3 + 1] = 0.95;
        pCols[i * 3 + 2] = 0.85;
      } // warm white
    }
    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(this.particlePositions, 3),
    );
    this.particleGeo.setAttribute("color", new THREE.BufferAttribute(pCols, 3));
    this.particleMat = new THREE.PointsMaterial({
      size: 1.8,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    (this.particleMat as THREE.PointsMaterial & { fog: boolean }).fog = false;
    this.platformGroup.add(
      new THREE.Points(this.particleGeo, this.particleMat),
    );

    console.log("✅ Atmosphere effects built");
  }

  /** Dust mote `i` somewhere over the floor, `y` above it. */
  private placeMote(i: number, y: number): void {
    const { halfX, halfZ } = roomHalfExtents();
    this.particlePositions!.set(
      [(Math.random() - 0.5) * (2 * halfX - 1.5), y, (Math.random() - 0.5) * (2 * halfZ - 1.5)],
      i * 3,
    );
  }

  /** The dust motes, all over the room. */
  private scatterMotes(): void {
    if (!this.particlePositions) return;
    for (let i = 0; i < this.particlePositions.length / 3; i++) this.placeMote(i, Math.random() * 3.8 + 0.1);
  }

  // ── 💦 Splash bursts — one-shot water-entry particles (Lido pool) ──────────

  /**
   * Spawn a short-lived splash burst at a pool water-entry point. Mirrors the
   * dust-mote Points pattern above but with a finite lifetime: upward cone
   * velocities under gravity, faded out and disposed after `life` seconds.
   * Fired locally via player.onWaterEntry and for REMOTE peers on the tick
   * flag edges (see updateRemotePlayer) — no extra network message needed.
   */
  public spawnSplash(x: number, y: number, z: number, big = true): void {
    const count = big ? 48 : 24;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Seed in a small disc at the entry point.
      const seedA = Math.random() * Math.PI * 2;
      const seedR = Math.random() * 0.15;
      positions[i * 3] = x + Math.cos(seedA) * seedR;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z + Math.sin(seedA) * seedR;
      // Upward cone: random horizontal direction, strong vertical kick.
      const a = Math.random() * Math.PI * 2;
      const h = 0.3 + Math.random() * (big ? 1.4 : 0.9);
      vel[i * 3] = Math.cos(a) * h;
      vel[i * 3 + 1] = 1.6 + Math.random() * 1.8;
      vel[i * 3 + 2] = Math.sin(a) * h;
      // Cyan→white droplet mix.
      const w = Math.random();
      colors[i * 3] = 0.55 + w * 0.35;
      colors[i * 3 + 1] = 0.85 + w * 0.15;
      colors[i * 3 + 2] = 1.0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 2.4,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    (mat as THREE.PointsMaterial & { fog: boolean }).fog = false;
    const points = new THREE.Points(geo, mat);
    this.platformGroup.add(points);
    this.splashes.push({ points, geo, mat, vel, age: 0, life: 0.65 });
  }

  /** Advance every live splash: ballistic droplets, fade, dispose on expiry. */
  private updateSplashes(deltaTime: number): void {
    for (let s = this.splashes.length - 1; s >= 0; s--) {
      const splash = this.splashes[s];
      splash.age += deltaTime;
      if (splash.age >= splash.life) {
        this.platformGroup.remove(splash.points);
        splash.geo.dispose();
        splash.mat.dispose();
        this.splashes.splice(s, 1);
        continue;
      }
      const pos = splash.geo.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const n = arr.length / 3;
      for (let i = 0; i < n; i++) {
        arr[i * 3] += splash.vel[i * 3] * deltaTime;
        arr[i * 3 + 1] += splash.vel[i * 3 + 1] * deltaTime;
        arr[i * 3 + 2] += splash.vel[i * 3 + 2] * deltaTime;
        splash.vel[i * 3 + 1] -= 6.5 * deltaTime; // gravity
      }
      pos.needsUpdate = true;
      splash.mat.opacity = 0.95 * (1 - splash.age / splash.life);
    }
  }

  /**
   * Start morphing from planet to platform
   */
  /** Fade in the flat-box walls and their coping, `t` of the way. */
  private revealShell(t: number): void {
    for (const element of this.platformElements) {
      if (element instanceof THREE.Mesh) (element.material as THREE.MeshStandardMaterial).opacity = t * 0.6;
    }
    // Semi-transparent, for a glass feel.
    for (const wall of [...this.sideWalls, this.northWall]) {
      if (wall) (wall.material as THREE.MeshStandardMaterial).opacity = t * 0.35;
    }
  }

  public startMorph() {
    if (this.isMorphing) return;
    // Morph restart: instantly tear down any live device focus (ortho camera
    // + avatar restored, player released) before the room rebuilds — plan
    // §D0.3 force-release rule. Edit mode force-exits for the same reason
    // (#25 plan §4.5 — highlights restored, grid hidden).
    deviceFocus.forceRelease();
    roomEdit.forceExit();
    // #51: paired-door vestibules belong to the docking system being rebuilt
    // by createPlatform — dispose them all (clears the transit latch too).
    for (const doorId of [...this.pairedVestibules.keys()])
      this.disposeVestibule(doorId);
    this.isMorphing = true;
    this.morphProgress = 0;
    this.createPlatform();
    console.log("🔄 Morphing station planet into platform...");
  }

  /**
   * Update morph animation
   */
  private updateMorph(deltaTime: number) {
    if (!this.isMorphing) return;

    this.morphProgress += deltaTime / this.morphDuration;

    if (this.morphProgress >= 1) {
      this.morphProgress = 1;
      this.isMorphing = false;
      this.player.mesh.visible = true;
      this.platformGroup.position.set(0, 0, 0);
      console.log("✅ Morph complete - Platform active");
      // 📸 Alpha-tested cutouts (photo standees) ride the fade as transparent
      // like every furniture material, but must not STAY in the depth-sorted
      // transparent pass — the crossed planes risk ordering artifacts there
      // and alphaTest alone handles the keying. Opaque once fully faded in.
      this.furnitureMeshes.forEach((mesh) => {
        const mat = mesh.material as THREE.Material;
        if (mat.alphaTest > 0) mat.transparent = false;
      });
      // 🧬 Diegetic boot spawn: if this room has a clone vat, the fresh
      // avatar materialises INSIDE it (held, tank full) and the reveal cycle
      // is deferred until the player actually looks at the room (update()'s
      // zoom ≤ 2 gate) — it would otherwise play unseen behind the exterior
      // boot view (#65). Vat-less rooms (docs seeded before this feature)
      // keep the legacy mid-room spawn.
      const vat = this.findSpawnVat();
      if (vat) {
        this.player.beginVatSpawn(vat.tank, vat.tank.facing);
        this.activeVatId = vat.tank.id;
      }
      // Queued without a vat too: the room may still be on its way here from
      // another computer, or be another one by then (START AT HOME, #79). The
      // look into the room finds the vat it has then (respawnAtVat).
      this.pendingVatSpawn = true;
      this.vatSawExterior = false;
      this.pendingVatSpawnGrace = 8; // fallback only — see the field docs
    }

    const t = this.morphProgress;
    const eased = 1 - Math.pow(1 - t, 3);

    this.platformGroup.position.lerp(new THREE.Vector3(0, 0, 0), eased);

    // Shrink and fade planet
    if (this.stationPlanet) {
      const scale = 1 - eased;
      this.stationPlanet.scale.setScalar(scale);
      (this.stationPlanet.material as THREE.MeshStandardMaterial).opacity =
        scale;
      (this.stationPlanet.material as THREE.MeshStandardMaterial).transparent =
        true;
      if (this.morphProgress >= 1) {
        this.platformGroup.remove(this.stationPlanet);
        this.stationPlanet = null;
        this.orbitRingOuter = null;
        this.orbitRingInner = null;
      }
    }

    // Fade in platform floor
    if (this.platformFloor) {
      (this.platformFloor.material as THREE.MeshStandardMaterial).opacity =
        eased * 0.9;
    }

    // The platform grid is an EDIT-MODE affordance (E2 of #25) — it no
    // longer auto-shows during the morph; setEditMode() owns its visibility.
    // (It sat under the near-opaque wooden floor anyway.)

    this.revealShell(eased);

    // Fade in furniture to its design opacity — materials declaring a
    // userData.baseOpacity (the map table's translucent holo disc/ring, M4)
    // fade toward that instead of 1.0 (same contract as zoom.ts's avatar fade).
    this.furnitureMeshes.forEach((mesh) => {
      const mat = mesh.material as
        | THREE.MeshStandardMaterial
        | THREE.MeshBasicMaterial;
      if ("opacity" in mat)
        mat.opacity = eased * ((mat.userData.baseOpacity as number) ?? 1);
    });

    // Fade in lobby point lights
    this.furnitureLights.forEach(({ light, targetIntensity }) => {
      light.intensity = eased * targetIntensity;
    });

    // Fade in floating particles
    if (this.particleMat) this.particleMat.opacity = eased * 0.7;
  }

  /**
   * Update world state each frame
   */
  update(deltaTime: number, inputManager: InputManager) {
    this.time += deltaTime;

    this.updateMorph(deltaTime);

    // Retrieve active zoom level to adjust interior vs exterior capsule visibility selectively (Level 3 optimization)
    const zoomView = (window as any).multiScaleZoom;
    const zoomLevel = zoomView
      ? typeof zoomView.getLevel === "function"
        ? zoomView.getLevel()
        : 2
      : 2;

    // 🧬 Deferred boot spawn: run the vat reveal the first frame the player
    // actually sees the room interior (zoom ≤ 2) — queued at morph-complete.
    // Armed by SEEING the exterior boot view first (zoom ≥ 3), so the reveal
    // always lands on the deliberate zoom-in no matter how long the
    // join-under-intro flip takes; the long grace is a fallback for boots
    // that never flip to the exterior at all.
    if (this.pendingVatSpawn && !this.isMorphing) {
      this.player.keepHeldInVat();
      if (zoomLevel >= 3) this.vatSawExterior = true;
      this.pendingVatSpawnGrace -= deltaTime;
      if (
        (this.vatSawExterior || this.pendingVatSpawnGrace <= 0) &&
        zoomLevel <= 2
      ) {
        this.pendingVatSpawn = false;
        this.respawnAtVat();
      }
    }
    if (this.vatWait > 0) this.waitForVat(deltaTime);

    if (zoomLevel >= 3) {
      // Hide interior furniture so it is not visible through walls or wastes render power
      this.furnitureMeshes.forEach((mesh) => {
        mesh.visible = false;
      });
      // Hide side walls & flooring (which is cut off by the capsule envelope)
      if (this.platformFloor) this.platformFloor.visible = false;
      this.sideWalls.forEach((wall) => {
        wall.visible = false;
      });
      if (this.northWall) this.northWall.visible = false;
      // 🛑📐 #80 S1: the interior octagon barrel gives way to the exterior
      // capsule at zoom ≥ 3 (same as the interior side walls).
      if (this.octagonHull) this.octagonHull.group.visible = false;

      if (zoomLevel === 4) {
        // Level 4 (Space Station) uses a simpler silhouette/solid representation of the capsules
        if (this.capsuleRoof) {
          this.capsuleRoof.visible = true;
          // Apply a matte structural slate gray style to represent a simplified silhouette unit
          (
            this.capsuleRoof.material as THREE.MeshStandardMaterial
          ).color.setHex(0x1b2835);
          (this.capsuleRoof.material as THREE.MeshStandardMaterial).roughness =
            0.9;
          (this.capsuleRoof.material as THREE.MeshStandardMaterial).metalness =
            0.1;
          (this.capsuleRoof.material as THREE.MeshStandardMaterial).opacity =
            1.0;
        }
        this.capsuleOuterWalls.forEach((wall) => {
          wall.visible = true;
          (wall.material as THREE.MeshStandardMaterial).color.setHex(0x1b2835);
          (wall.material as THREE.MeshStandardMaterial).roughness = 0.9;
          (wall.material as THREE.MeshStandardMaterial).metalness = 0.1;
          (wall.material as THREE.MeshStandardMaterial).opacity = 1.0;
        });
      } else {
        // Level 3 (Outside Room) uses the high-fidelity metal capsule texture mapping
        if (this.capsuleRoof) {
          this.capsuleRoof.visible = true;
          (
            this.capsuleRoof.material as THREE.MeshStandardMaterial
          ).color.setHex(0x2a3e52);
          (this.capsuleRoof.material as THREE.MeshStandardMaterial).roughness =
            0.4;
          (this.capsuleRoof.material as THREE.MeshStandardMaterial).metalness =
            0.8;
          (this.capsuleRoof.material as THREE.MeshStandardMaterial).opacity =
            1.0;
        }
        this.capsuleOuterWalls.forEach((wall) => {
          wall.visible = true;
          (wall.material as THREE.MeshStandardMaterial).color.setHex(0x2a3e52);
          (wall.material as THREE.MeshStandardMaterial).roughness = 0.4;
          (wall.material as THREE.MeshStandardMaterial).metalness = 0.8;
          (wall.material as THREE.MeshStandardMaterial).opacity = 1.0;
        });
      }
      // 🛑📐 #80 S1 preview: hide the flat box capsule so the exterior OCTAGON
      // shell (built by exteriorView at zoom 3) is the module's outside skin.
      if (OCTAGON_HULL) {
        if (this.capsuleRoof) this.capsuleRoof.visible = false;
        this.capsuleOuterWalls.forEach((wall) => {
          wall.visible = false;
        });
      }
    } else {
      // Restore interior rendering when playing inside levels <= 2 (Room / First-Person)
      this.furnitureMeshes.forEach((mesh) => {
        mesh.visible = true;
      });
      // 🏊 Legacy hull: the floor stays hidden only where a SWIM pool's deck
      // slabs are the flooring (refreshOutdoorFloor's ruling, from the
      // furniture — not the theme). Under the octagon flag the floor stays
      // SOLID with a pool hole cut, so keep it visible.
      if (this.platformFloor)
        this.platformFloor.visible = OCTAGON_HULL || !this.legacyDeckHidesFloor;
      // 🛑📐 #80: the octagon floor is SOLID by default now (basement hidden
      // beneath it); a hole is cut only where a pool sinks into the basement
      // (setFloorHoles → makeFloorGeometry). No blanket hide.
      // 🧱🪟 Placed wall sections REPLACE a built-in side wall — the interior
      // restore must not resurrect a covered one (nor one dropped for 🛰️
      // HULL EDIT).
      this.sideWalls.forEach((wall, i) => {
        wall.visible = !this.hullEditView && !this.sideWallCovered[i];
      });
      if (this.northWall) this.northWall.visible = !this.hullEditView;
      // 🛑📐 #80 S1: restore the interior octagon barrel at room/first-person.
      if (this.octagonHull) this.octagonHull.group.visible = !this.hullEditView;

      // Completely clear and hide outer capsule roof and shielding so they don't block the camera!
      if (this.capsuleRoof) {
        this.capsuleRoof.visible = false;
      }
      this.capsuleOuterWalls.forEach((wall) => {
        wall.visible = false;
      });
    }

    // 🛰️ From inside, in first person, there is only the barrel to be seen.
    if (this.underside) this.underside.shell.group.visible = zoomLevel === 2 && !this.hullEditView && !this.seenFromInside;

    // 🛑📐 Placement-view sync: the room-shell aid shows only in the iso
    // room view, and the wide framing re-arms on return to it (it releases
    // before the exterior view snapshots its own zoom baseline).
    this.dockingSystem?.syncPlacementView(zoomLevel);

    // 🛑🛰️ #80 S5: the neighbour-module shells (the station seen OUT a window)
    // are driven with the paired-door tubes further down (🏙️ updateNeighbourShells):
    // the whole station in first person, the adjacent modules in the iso room
    // view, none in the exterior atlas (zoomLevel ≥ 3, which draws its own).

    // Animate station planet (rotation + gentle floating)
    if (this.stationPlanet) {
      this.stationPlanet.rotation.y += deltaTime * 0.3;
      this.stationPlanet.rotation.x = Math.sin(this.time * 0.5) * 0.05;
      this.stationPlanet.position.y = Math.sin(this.time * 0.8) * 0.15;
    }
    // 🪐 Overhead deck ocean-planet: a slow, calm spin (only while on a deck).
    if (this.isOutdoorDeck && this.deckPlanet) {
      this.deckPlanet.rotation.y += deltaTime * 0.015;
    }

    // 🧬 The vat running the clone's ceremony can be moved or turned under it
    // (edit mode, a synced move — its group moves in place and the handle
    // survives): keep the clone and its door-clearance bound to it — BEFORE the
    // player's update, whose walk-out re-plan measures from the vat's pose.
    if (this.activeVatId !== null) {
      const bound = this.player.isVatBound()
        ? tanksAmong(FURNITURE).find((tank) => tank.id === this.activeVatId)
        : undefined;
      if (bound) this.player.rebindVat(bound, bound.facing);
      else if (!this.player.isVatBound()) {
        this.activeVatId = null;
      }
    }

    // Keep updating while device-FOCUSED too: the mesh is hidden then, but
    // player.update() is where WASD-to-release lives (#33 D0.3).
    if (this.isPlayerActive()) {
      this.player.update(deltaTime, inputManager);
      // 🚪🔒 Walking a tube in first person, you face the way you walk.
      const tubeHeading = this.player.getTubeWalkHeading();
      if (tubeHeading !== null) this.onFirstPersonSteer?.(tubeHeading, deltaTime);
      // 👁️ #328: on the way to a device or a chair you clicked, you look at
      // it, and out into the room as you sit; unless the mouse has the look.
      const look = this.player.getApproachLook();
      if (look && !document.pointerLockElement) this.onFirstPersonSteer?.(look.heading, deltaTime, look.ease);
    }
    // 🪑 Stamp the moment a local seat claim begins (a seat clash compares it).
    this.syncLocalSeat();

    // Animate networked peer replicas (issue #21 — fox avatars, not spheres)
    this.updateRemoteAvatars(deltaTime);

    // Advance door leaf slides (update-loop driven, completion-signalled)
    if (this.dockingSystem) {
      this.dockingSystem.update(deltaTime);
      this.settleHullDoorOpenings(); // 🚪 #159: after the slides — a landing counts
      // #51 camera-facing door fade: only while the ortho room camera is
      // live (zoom 2–4 — visually it only matters at 2), never during the
      // morph, first person (level 1) or a device-focus camera.
      const fadeEnabled =
        !this.isMorphing &&
        zoomLevel >= 2 &&
        zoomLevel <= 4 &&
        !deviceFocus.isActive() &&
        !this.seenFromInside;
      this.dockingSystem.updateFacingFade(
        deltaTime,
        fadeEnabled,
        this.player.getActiveDoorId(),
      );
    }

    // 🛑📐 #80 S1: drive the octagon hull's camera-facing wall transparency —
    // near faces (outside skin toward the camera) fade so the iso view sees
    // into the room; far faces stay glassy showing their inside surface. In
    // first person (zoom ≤ 1) every wall stays solid. Same camera-XZ math as
    // the #51 door fade above.
    if (this.octagonHull) {
      const yaw = getCameraYaw();
      const camX = (Math.cos(yaw) + Math.sin(yaw)) * Math.SQRT1_2;
      const camZ = (Math.cos(yaw) - Math.sin(yaw)) * Math.SQRT1_2;
      const firstPerson = zoomLevel <= 1 || this.seenFromInside;
      this.octagonHull.updateFacing(camX, camZ, firstPerson);
      // 🪟 #80: skylight glass follows the roof cutaway — visible only in first
      // person (looking out at the sky), hidden in the iso view where the roof
      // is culled (otherwise the panels float on the "roof" looking in). Cheap
      // (a handful of meshes); the panels' PointLight stays on in every view.
      for (const mesh of this.skylightMeshes) mesh.visible = firstPerson;
    }

    // Advance trunk lid swings (TR2 — same update-loop-driven idiom)
    for (const lid of this.trunkLids.values()) lid.update(deltaTime);

    // Advance game-table top flips (#45 — same update-loop-driven idiom)
    for (const top of this.gameTableTops.values()) top.update(deltaTime);

    this.playGuestTurns();
    // 🧬 Advance clone-vat drain / door-spin cycles (same idiom)
    for (const [id, vat] of this.cloneVats) {
      vat.taken = id === this.activeVatId && this.vatWait === 0;
      vat.update(deltaTime);
    }

    // 🎰 Keep physical cabinet reels synchronized for nearby spectators.
    // ⚡ (Not while they have no power.)
    for (const [id, slot] of this.slotMachineVisuals) if (!this.dead.has(id)) slot.update(deltaTime);
    // 🪙 Coin-pusher cabinets — animate the sweep bar + rebuild piles every
    // frame from the shared state. update(dt) is idempotent per-frame so it
    // is safe to drive from the same loop regardless of focus / DOM UI.
    for (const [id, pusher] of this.coinPusherVisuals) if (!this.dead.has(id)) pusher.update(deltaTime);

    // 🧍 Tell the props whether the local player is IN the room, and where —
    // the party speaker strikes up on the fox walking in and fades with
    // distance (localPresence.ts). Change-detected inside, so this is cheap.
    // "In the room" is the robots' predicate below (active AND the iso room
    // view): isPlayerActive() alone is already true behind the ENTER ROOM
    // prompt, which would mark presence before the walk-in and lose the
    // entry transition the speaker fires on (Copilot review, PR #169).
    {
      const p = this.player.getPosition();
      setLocalPresence(this.isPlayerActive() && zoomLevel <= 2, p.x, p.z);
    }
    // 💃 Dance floors run their travelling light wave (no-op while the room's
    // speaker is off — the handle reads that itself).
    for (const pulse of this.propAnims.values()) pulse.update(deltaTime);
    // 🖍 Chalkboards paint what changed on them (theirs or the room's marks).
    for (const board of this.chalkboards.values()) board.update(deltaTime);
    // 🖥 Desks blink their prompt and keep their clock.
    for (const [id, desk] of this.crtDesks) if (!this.dead.has(id)) desk.update(deltaTime);
    // 🔮 #251: the map table's hologram turns and keeps to the shared clock.
    for (const [id, holo] of this.mapHolograms) if (!this.dead.has(id)) holo.update(deltaTime);
    // 🧹 #327: and the room's splat renderer draws only while one of them
    // shows its plot — never a picture left from a table that is gone.
    commitRoomSplatsFrame();
    this.updateSeatedSlotSession();

    // 🏒 #115: advance every air-hockey table — operator puck sim + doc
    // writes, 30/20 Hz tick sends, remote smoothing, scoreboard/goal lamps.
    // The session module owns the registry; this is its only clock.
    airHockeyFrame(deltaTime);
    // 🐊 #185: and every alligators table — operator ball sim, bites → doc
    // writes, head/ball tick sends, remote smoothing, heads/birds/displays.
    alligatorsFrame(deltaTime);
    // 🎲🎡 #226: lay every craps / roulette table's synced state onto its 3D
    // pieces (chips, dice, pucks, wheel) — for every client, focused or not.
    casinoTablesFrame(deltaTime, this.casinoTableVisuals);
    // ⚡ Once every machine has seen where its round stands.
    this.updateDead();

    // 🤖 Service/croupier robots: each patrols/serves/docks; local ambience.
    // To the robots a player is "there" only INSIDE the room (iso room view
    // or first person, zoom ≤ 2): isPlayerActive() alone stays true in the
    // level-3 exterior after the morph, which would arm the entry edge —
    // and let call-outs / the class escort reach a fox still on the ENTER
    // ROOM prompt — before anyone has actually entered.
    const activePlayer =
      this.isPlayerActive() && zoomLevel <= 2 ? this.player : null;
    // 🔇 The moment the player actually ENTERS the room (boot flow's ENTER
    // ROOM, a door transit, morph end) re-arms the robot quiet window — the
    // world runs behind the welcome overlay, so "1 s after room build" alone
    // would let a greeting bark while the player is still on the menu.
    if (activePlayer && !this.hadActivePlayer) {
      this.robotQuietUntil = performance.now() + 1000;
    }
    this.hadActivePlayer = !!activePlayer;
    // 🚀 Ship pilot robots: re-read the ship's timetable twice a second
    // (where the captain stands, what it says) — never per frame.
    this.pilotTimer -= deltaTime;
    if (this.pilotTimer <= 0) {
      this.pilotTimer = World.PILOT_TICK_SECS;
      this.updateShipPilots();
      this.updateModuleBuilds();
      this.updateMiners();
      this.updateLoaders();
      if (this.robots.size > 0) this.dockLines.layOut(dockFloor(), this.robots);
    }
    // 🤖↔🦊 Robots keep out of everyone's personal space — the local fox
    // (focused on a table too: its mesh is hidden but it still stands
    // there) and every peer's avatar.
    const avatars = this.robotAvatarSpots;
    avatars.length = 0;
    if (this.isPlayerActive()) {
      const p = this.player.mesh.position;
      avatars.push({ x: p.x, z: p.z });
    }
    for (const avatar of this.remotePlayers.values()) {
      const p = avatar.rig.masterGroup.position;
      avatars.push({ x: p.x, z: p.z });
    }
    // 🔌 Those at a charging dock keep in line there, and nobody on their
    // rounds walks through them.
    this.dockLines.step(this.robots);
    // …which hangs on the wall that it is at, or stands free: as it is in hand too.
    for (const item of FURNITURE) {
      const dock = item.kind === "charging-dock" ? this.furnitureGroups.get(item.id) : undefined;
      if (dock) showDockMount(dock);
    }
    for (const site of this.robotSites.values()) site.update(deltaTime);
    const inLine = [...this.dockLines.standing(this.robots), ...[...this.robotSites.values()].map(({ at }) => at)];
    for (const bot of this.robots.values()) {
      bot.setAvatars(avatars);
      bot.setInLine(inLine);
      bot.update(deltaTime, activePlayer);
    }

    this.updateCoachFollow(deltaTime, activePlayer, zoomLevel === 1);

    // 🎰🤖 #77B: post the robot at the roulette wheel-head, narrate the calls
    // (all clients), and drive the betting timer (the elected operator only).
    this.updateCroupier();

    // #51 — paired-door vestibules: spawn/dispose from pairing state, drive
    // the proximity/transit opacity, honor zoom-hide (≥3) and the morph.
    // (Supersedes the old transitVestibule visibility line #45 sat next to.)
    // 🏙️ …and, in the iso room view, the far side solid, the near side
    // faded, everything solid for a moment on entering (isoSurroundings.ts).
    {
      const revealing = this.tickSurroundReveal(zoomLevel);
      const cam = isoCameraDir(getCameraYaw());
      const room = roomHalfExtents();
      this.updatePairedVestibules(deltaTime, zoomLevel, revealing, cam, room);
      this.updateNeighbourShells(deltaTime, zoomLevel, revealing, cam, room);
      this.updateBuildSites(deltaTime, zoomLevel, revealing, cam, room);
      this.updateLengthSite(deltaTime, zoomLevel, revealing, cam, room);
      this.updateOutside(deltaTime, zoomLevel, cam, room);
      this.surroundLastZoom = zoomLevel;
    }
    this.updateFirstPersonAutoDoors(zoomLevel);

    // Drive the device-focus camera eases + focused UI (#33 D0)
    deviceFocus.update(deltaTime);
    // 🕹️ Every arcade cabinet's shared game: the host's copy runs and sends
    // its pads, the others follow and repaint by distance. After the focused
    // UI, so a host's game runs on this update's buttons, not the last one's.
    const me = this.player.getPosition();
    arcadeFrame(deltaTime, { x: me.x, z: me.z });
    nativeArcadeFrame(deltaTime, { x: me.x, z: me.z });

    // Drive room-edit mode (E2 of #25): force-exit when the view leaves the
    // plain isometric room (zoom ≠ 2 / solar map) + selection-label tracking.
    roomEdit.update();

    // 🎰 Show the table standing-position rings only while room-editing, so the
    // owner can see where the stand slots land as they move a table (#76).
    this.updateStandMarkers();

    // 1 Hz idle status on wall-computer screens (M1 — the permanent home of
    // PR #36's dev-hook wiring; same live values, same cadence).
    if (this.wallScreens.size > 0 || this.faucetDishes.size > 0) {
      this.screenStatusTimer += deltaTime;
      if (this.screenStatusTimer >= 1.0) {
        this.screenStatusTimer = 0;
        if (this.wallScreens.size > 0) {
          const status = readLiveRoomStatus();
          for (const [itemId, screen] of this.wallScreens) {
            // 🚏📋 A departures board adds its own rows (its gate setting is
            // its own); the plain terminal's status carries none.
            // 📌 A room board adds its notes (#315), each photo's look with
            // them (boardPhotos.ts moves the photos along at this beat).
            screen.updateStatus(
              screen.departures
                ? { ...status, departures: readDepartureScreen(itemId) }
                : screen.board
                  ? { ...status, board: lookBoardPhotos(readBoardScreen(itemId, screen.board)) }
                  : status,
            );
          }
        }
        // ⛓️🥣 Faucet dishes: the jar level and the mojo in the dish follow the
        // room's last faucet status (the node reads the chain; main.ts polls).
        if (this.faucetDishes.size > 0) {
          const roomId = World.activeRoomId();
          const faucet = latestFaucetStatus(roomId);
          const pending = faucetPending(roomId) !== null;
          for (const dish of this.faucetDishes.values()) {
            dish.setState(jarLevel(faucet), faucet?.ready ?? 0, pending);
          }
        }
      }
    }

    // 📺 #186: the TVs at 2 Hz — each screen draws the view the room record
    // implies (the handle skips unchanged views), the page that keeps a
    // set's clock renews it, and a set with something on gets its picture.
    // Driven here, not by timers of their own, so a removed set stops dead.
    this.tvTimer += deltaTime;
    if (this.tvTimer >= 0.5) {
      this.tvTimer = 0;
      // Nothing while a room is being left (tvSession's drive flag, cleared
      // synchronously by leaveRoomNow and armed again once the next room's
      // docs and layout are bound): this loop keeps running through the
      // leave's awaited flush, with the old furniture and the old TV doc
      // still here — a tick then would put the departed room's picture back
      // up. Otherwise unconditionally: with the last set gone, an empty list
      // is what takes a stale picture down and clears the session's
      // bookkeeping.
      if (tvDriveArmed()) {
        const tvIds = FURNITURE.filter((i) => isTvKind(i.kind)).map((i) => i.id);
        // 📡 What the set asks of this viewer (a link to allow, a file to
        // fetch), in its own few words: where to look, on the set itself;
        // and the set's own menu while it is stopped or paused, the
        // highlight where anyone's blaster moved it.
        for (const [id, screen] of this.tvScreens) {
          const ask = tvTheatreHint(id);
          const menu = tvMenu(id);
          screen.draw({ ...tvScreenView(id), ...(menu ? { menu } : {}), ...(ask ? { ask } : {}) });
        }
        tickTvRoom(tvIds);
        // ⚡ A set without power shows and plays nothing; its programme goes on
        // for the room, and is back with the power.
        if (tvIds.some((id) => this.dead.has(id) && isTvTheatreOpen(id))) closeTvTheatre();
        updateTvPicture(tvIds.filter((id) => !this.dead.has(id)));
        // 🕹 #193: the cabinets on the same beat — the attract card blinks, a
        // P1 page renews its seat — with an empty list too, and under the
        // same flag: a seat is not renewed into a room being left either.
        const arcadeIds = FURNITURE.filter((i) => ARCADE_CABINET_KINDS.has(i.kind)).map((i) => i.id);
        for (const [id, screen] of this.arcadeScreens) screen.draw(arcadeScreenView(id));
        tickArcadeRoom(arcadeIds);
        // …and the owner's game file, sent to whoever pressed play.
        tickRomShare();
      }
    }

    // Float dust motes upward, reset at ceiling
    if (this.particlePositions && this.particleGeo) {
      const n = this.particlePositions.length / 3;
      for (let i = 0; i < n; i++) {
        this.particlePositions[i * 3 + 1] += deltaTime * 0.09;
        if (this.particlePositions[i * 3 + 1] > 4.0) this.placeMote(i, 0.05);
      }
      (
        this.particleGeo.attributes.position as THREE.BufferAttribute
      ).needsUpdate = true;
    }

    // 💦 Advance/cull one-shot splash bursts
    this.updateSplashes(deltaTime);

    // Spin the orbital rings above the platform
    if (this.orbitRingOuter) this.orbitRingOuter.rotation.y += 0.004;
    if (this.orbitRingInner) this.orbitRingInner.rotation.y -= 0.006;

    // Spin the map table's holographic ring (M4) — the ring geometry is baked
    // flat (geometry rotateX), so a plain rotation.y increment spins it about
    // the world-up axis.
    for (const { mesh, speed } of this.holoSpinners) {
      if (this.dead.size === 0) mesh.rotation.y += speed * deltaTime;
    }

    // ⚡ After everything that sets a light or a screen this frame.
    this.updatePower(deltaTime, zoomLevel);
    this.updateHydrogen();
    this.updateWater(deltaTime);
    this.updatePlants(deltaTime);
    this.updateCrates();
    flyPlanes();
  }

  // ── ⚡ Too little power (Dorkmo 2026-12-24: "Dim the lights and machines etc
  //    stop working. But the warning should just be in red on the module wall
  //    computer") ─────────────────────────────────────────────────────────────

  /** Which machines are off now: all that need power, but for one whose round
   *  has been on since before the power went. One that is off stays off until
   *  the power is back. */
  private updateDead(): void {
    if (!lowPower()) {
      if (this.dead.size > 0) this.dead = new Set();
      return;
    }
    const goesOn = (id: string): boolean => !this.dead.has(id) && lastRounds() && this.roundOn(id);
    this.dead = new Set(FURNITURE.filter(({ id, kind }) => whenShort(kind) === "off" && !goesOn(id)).map(({ id }) => id));
  }

  /** May someone step up to it? A machine without power says so to whoever
   *  pressed it, and does nothing. */
  private hasPower(itemId: string): boolean {
    const kind = FURNITURE.find(({ id }) => id === itemId)?.kind;
    if (!kind || !lowPower() || whenShort(kind) !== "off") return true;
    showHint(`The ${powerName(kind)} has no power.`);
    return false;
  }

  /** Is a round on at this machine, anyone's: asked for, being played, or its
   *  outcome still to be seen? */
  private roundOn(itemId: string): boolean {
    const table = this.casinoTableVisuals.get(itemId);
    switch (findDevice(itemId)?.kind) {
      case "slotMachine":
        return readSlotMachineState(itemId)?.phase === "spinning" || readSlotPlayRequests(itemId).length > 0
          || this.slotMachineVisuals.get(itemId)?.busy() === true;
      case "coinPusher":
        return readCoinPusherRequests(itemId, 1).length > 0 || this.coinPusherVisuals.get(itemId)?.busy() === true;
      case "roulette":
      case "craps": return !!table && tableRoundOn(itemId, table);
      case "airHockey": return readAirHockey(itemId)?.status === "playing";
      case "alligators": return readAlligators(itemId)?.status === "playing";
      // A cabinet can't tell how far its game is: whoever is at it plays on.
      // (A cartridge of its owner's plays in a stage of its own.)
      case "arcade": return deviceFocus.getActiveDeviceId() === itemId || isArcadeStageOpen(itemId);
      default: return false;
    }
  }

  /** Lights down or up again, machines dark, and whoever is at one that went
   *  off steps back. */
  private updatePower(deltaTime: number, zoomLevel: number): void {
    const { dead } = this;
    const at = deviceFocus.getActiveDeviceId();
    if (at !== null && dead.has(at)) deviceFocus.release();
    if ([...dead].some((id) => isArcadeStageOpen(id))) closeArcadeStage();

    const was = this.darkness;
    const to = lowPower() ? 1 : 0;
    this.darkness = to > was ? Math.min(to, was + deltaTime / FADE_S) : Math.max(to, was - deltaTime / FADE_S);
    if (was === 0 && this.darkness === 0) return;
    const left = (least: number): number => 1 - (1 - least) * this.darkness;
    // Seen from outside, the station is in the sun, as an open deck is.
    const room = zoomLevel <= 2 && !this.isOutdoorDeck ? left(ROOM_LEFT) : 1;
    for (const name of ["light-ambient", "light-sun", "light-hemi"]) {
      const light = this.scene.getObjectByName(name);
      if (light instanceof THREE.Light) this.dimmer.light(light, room);
    }
    if (this.wallFill) this.dimmer.light(this.wallFill, room);
    if (this.casinoDecor) this.dimmer.thing(this.casinoDecor, left(LAMP_LEFT));
    for (const { id, kind } of FURNITURE) {
      const group = this.furnitureGroups.get(id);
      const becomes = whenShort(kind);
      if (!group || becomes === "on") continue;
      const least = becomes === "dim" ? LAMP_LEFT : MACHINE_LEFT;
      // (A machine with its last round on is lit until that is over.)
      this.dimmer.thing(group, becomes === "off" && lowPower() && !dead.has(id) ? 1 : left(least));
    }
  }

  /** 🔋 What the hydrogen in the tubes was last shown by. */
  private hydrogenShown: GridPower | null = null;

  /** How full this room's hydrogen tanks are, in the tube on each electrolysis
   *  machine: every time the station's power was worked out anew, so also soon
   *  after one is put in. */
  private updateHydrogen(): void {
    const grid = gridHere();
    // (Not known: on the way out of a room, or into one. They stay as they are.)
    if (!grid || grid === this.hydrogenShown) return;
    this.hydrogenShown = grid;
    const tank = grid.hydrogen?.tanks.find(({ roomId }) => roomId === World.activeRoomId());
    const full = tank && tank.hold > 0 ? inTank(tank, Date.now()) / tank.hold : 0;
    for (const { id, kind } of FURNITURE) {
      if (machineOf(kind)?.job !== "oxygen") continue;
      this.furnitureGroups.get(id)?.traverse((part) => {
        if (part.userData.hydrogenLevel === true) part.scale.y = Math.max(0.001, full * (part.userData.tall as number));
      });
    }
  }

  /** 💧 How full each pool and hot tub is shown, 0 to 1, by what stands there. */
  private waterShown = new WeakMap<THREE.Group, number>();
  /** …on this visit to the room: the next one may have the same pools. */
  private waterShownOn = -1;

  /** 💧 How far under where it is when full the water of the pool here is, m. */
  private poolLacks(x: number, z: number): number {
    const pool = FURNITURE.find((item) => iceToFill(item.kind) > 0 && poolWaterContains([item], x, z));
    const group = pool && this.furnitureGroups.get(pool.id);
    return group ? POOL_RISE * (1 - (this.waterShown.get(group) ?? 1)) : 0;
  }

  /** 💧 The water in them rises, or goes down, to where it is by now
   *  (waterHere.ts). One that was there before the player is as it is at once. */
  private updateWater(deltaTime: number): void {
    if (this.waterShownOn !== waterVisit()) {
      this.waterShownOn = waterVisit();
      this.waterShown = new WeakMap();
    }
    if (!roomStateHere()) return;
    for (const { id, kind } of FURNITURE) {
      const group = iceToFill(kind) > 0 ? this.furnitureGroups.get(id) : undefined;
      if (!group) continue;
      const pool = waterIn(id);
      const to = pool ? pool.has / pool.needs : 1;
      const was = this.waterShown.get(group);
      const isNew = was === undefined && pool !== null && Math.abs(Date.now() - pool.at) < 5000;
      const tanks = tankIds(id, kind).map((tank) => this.cloneVats.get(tank));
      if (tanks[0]) {
        // 🧬 (A quad vat's fill one after the other, as each holds the water of a clone.)
        tanks.forEach((tank, i) => {
          if (isNew) tank?.stand(0, true);
          tank?.stand(Math.min(1, Math.max(0, to * tanks.length - i)), was === undefined && !isNew);
        });
        this.waterShown.set(group, to);
        continue;
      }
      const from = was ?? (isNew ? 0 : to);
      const step = deltaTime / FILLS_IN_S;
      const now = Math.min(from + step, Math.max(from - step, to));
      if (now === was) continue;
      this.waterShown.set(group, now);
      showWater(group, now);
    }
  }

  /** 🌱 The plants of each rack grow by the clock, looked at now and then, and in
   *  every frame while some that were picked, or had CO₂, go to their new size. */
  private plantsShownAt = 0;
  private plantsGo = false;
  private updatePlants(deltaTime: number): void {
    const now = Date.now();
    if (!this.plantsGo && Math.abs(now - this.plantsShownAt) < 500) return;
    this.plantsShownAt = now;
    this.plantsGo = false;
    for (const { id, kind } of FURNITURE) {
      const rack = kind === "plant-rack" ? this.furnitureGroups.get(id) : undefined;
      if (rack && showPlants(rack, sownOn(id), now, deltaTime)) this.plantsGo = true;
    }
  }

  /** 📦 What is in each crate, 🎁 sack, 🗄️ drawer and 🧰 trunk and what it says on it, 🏬 and
   *  which bays of a rack are free, whenever anything about them changes, and on one that has
   *  only just come to stand there. */
  private cratesShown: readonly Crate[] = [];
  private swapsShown = -1;
  private racksShown = -1;
  /** 📒 …and who wrote in a guest book. */
  private guestsShown = "";
  /** 📦 What each loader robot is at, and at which door each ferry docked last. */
  private loaderWalks: ReadonlyMap<string, Walk> = new Map();
  private readonly shipDoors = new Map<string, string>();
  private stallShown = -1;
  private cratesDrawn = new WeakSet<THREE.Group>();
  /** 👩‍🚀 How each SUIT STAND looks that is drawn: somebody getting into a suit changes no crate. */
  private readonly standsDrawn = new Map<string, string>();
  private updateCrates(): void {
    const [now, said, sells, racks, guests] = [crates(), swapsChanged(), stallChanged(), racksChanged(), guestsSaid()];
    const same = now === this.cratesShown && said === this.swapsShown && sells === this.stallShown && racks === this.racksShown;
    const sameGuests = guests === this.guestsShown;
    [this.cratesShown, this.swapsShown, this.stallShown, this.racksShown, this.guestsShown] = [now, said, sells, racks, guests];
    // (What a suit is made of may come in after somebody who is in it.)
    if (!same && [...this.remotePlayers.keys()].some((id) => this.peerLook(id)?.suit)) this.refreshPeerLooks();
    for (const { id, kind } of FURNITURE) {
      const show = SHOWS[kind];
      const group = show && this.furnitureGroups.get(id);
      if (kind === "suit-stand" && group) {
        const key = `${group.uuid} ${lookKey(id)}`;
        if (key !== this.standsDrawn.get(id)) {
          this.standsDrawn.set(id, key);
          show!(group, id);
        }
        continue;
      }
      if (!group || (same && (kind !== "guest-book" || sameGuests) && this.cratesDrawn.has(group))) continue;
      this.cratesDrawn.add(group);
      show(group, id);
    }
  }

  /** 📦 Who there is to pick from as somebody says who else may open their crate (main.ts
   *  sets it). */
  public peopleToName: () => readonly Named[] = () => [];

  /** 🤝 Is the player with this key in the room (main.ts sets it)? */
  public isPlayerHere: (key: string) => boolean = () => false;

  /** ✋ What picking something up here, or setting it down, asks of the room (armsHere.ts). */
  public readonly around: Around = {
    editsRoom: () => canEditRoom().ok, inUse: (id) => this.isInUse(id), left: cargoLeft, isAt,
    kept(id) {
      const item = FURNITURE.find((one) => one.id === id);
      return item && isExteriorItem(item) ? "fixed" : routeKeeps(id) ? "route" : null;
    },
    barred: routeBars,
  };
  /** ✋ The player wants to pick this crate up, from its panel, or 🛒 take hold of this
   *  pallet jack (main.ts sets it). */
  public onPickUp: ((itemId: string) => void) | null = null;
  /** 🏬 They put the crate that they have with them in this bay of a rack (armsUI.ts). */
  public onPutIn: ((bay: string, quote: string) => void) | null = null;

  public remotePlayers: Map<string, RemoteAvatar> = new Map();

  // ── 🦊 Remote foxes in their players' outfits (peerLooks.ts) ───────────────
  /** The outfit and look a remote rig's player wears, by rig id (main.ts
   *  sets it); null when no entry claims the rig. */
  private peerLook: (id: string) => PeerDressParts | null = () => null;
  /** The colours a rig had before its hue tint, so the tint can be lifted
   *  exactly (offsetHSL is cumulative) when its player's outfit is known. */
  private peerTintOriginals = new WeakMap<
    VoxelCharacter,
    Map<THREE.Material, { color: number | null; emissive: number | null }>
  >();

  /** Where the outfit and look of a remote rig's player are read from. */
  public setPeerLooks(look: (id: string) => PeerDressParts | null): void {
    this.peerLook = look;
  }

  /** Is this one of the others in the room now? */
  public isPeerAround(id: string): boolean {
    return this.remotePlayers.has(id);
  }
  /** 👩‍🚀 …and outside in a suit. */
  public isPeerOutside(id: string): boolean {
    return this.remotePlayers.get(id)?.walk !== undefined;
  }

  /** Dress every remote rig again: a players entry came, went or changed. */
  public refreshPeerLooks(): void {
    for (const [id, avatar] of this.remotePlayers) this.dressPeer(avatar, id);
  }

  /** A remote rig wears its player's outfit when an entry claims its lane,
   *  and the per-peer hue tint otherwise. Nothing changes when the look is
   *  the one it already wears. */
  private dressPeer(avatar: RemoteAvatar, id: string): void {
    const dress = this.peerLook(id);
    const snack = dress?.snack;
    if (snack?.at !== avatar.ateAt) {
      // One that comes into view eating is as far with it as the clocks say. For who sees
      // it begin it begins now: two clocks can be further apart than all of it takes.
      const gone = snack && avatar.look === undefined ? (Date.now() - snack.at) / 1000 : 0;
      avatar.rig.eat(snack?.kind ?? null, gone);
      avatar.ateAt = snack?.at;
    }
    const arms = dress?.fits ? JSON.stringify(dress.fits) : dress?.arms ? JSON.stringify(dress.arms) : dress?.yarn ? `${dress.yarn}${dress.reads ? " read" : ""}` : dress?.blocks ? JSON.stringify(dress.blocks) : "";
    if (arms !== (avatar.arms ?? "")) {
      avatar.holding.show(dress?.arms ?? null, dress?.yarn, dress?.blocks, dress?.reads, dress?.fits);
      avatar.arms = arms;
    }
    // (The same object for as long as the entry says nothing new: it is a good 2 KB as text.)
    if (dress?.wears !== avatar.wears) {
      if (JSON.stringify(dress?.wears) !== JSON.stringify(avatar.wears)) avatar.rig.wearClothes(dress?.wears ?? null);
      avatar.wears = dress?.wears;
    }
    const suit = dress?.suit && missingOf(suitAt(dress.suit)).length === 0 ? dress.suit : undefined;
    if (suit !== avatar.suit) {
      avatar.rig.wearSuit(suit ? suitAt(suit) : null);
      avatar.suit = suit;
    }
    if (suit) avatar.rig.showRadio(dress?.radio ?? { channel: null, light: "off" });
    const pack = dress?.pack?.join() ?? "";
    if (pack !== (avatar.pack ?? "")) {
      avatar.rig.wearPack(dress?.pack ?? null);
      avatar.pack = pack;
    }
    const look = dress ? `${dress.outfit ? dress.outfit.id : ""}|${dress.look ? JSON.stringify(dress.look) : ""}|${dress.phone ? "phone" : ""}` : null;
    if (avatar.look === look) return;
    avatar.look = look;
    avatar.rig.setPhoneToEar(!!dress?.phone);
    if (dress) {
      this.removePeerTint(avatar.rig);
      avatar.rig.setLook(dress.look);
      if (dress.outfit) avatar.rig.setOutfit(dress.outfit);
      else avatar.rig.clearOutfit();
    } else {
      avatar.rig.setLook(null);
      avatar.rig.clearOutfit();
      this.applyPeerTint(avatar.rig, id);
    }
  }

  // ── 🪑 One person per seat (seatOccupancy.ts) ──────────────────────────────
  /** The seat the local player is in or sliding onto, as last seen. */
  private localSeatId: string | null = null;
  /** When that claim began (performance.now ms). */
  private localSeatSince = 0;
  /** The local movement-tick counter as last sent (main.ts). */
  private localTickSeq = 0;

  /** main.ts reports each movement tick it sends — the local half of the
   *  counter comparison that breaks a seat clash. */
  public noteSentTickSeq(seq: number): void {
    this.localTickSeq = seq & 0xffff;
  }

  /** Re-read the local player's seat, stamping when a new claim began. */
  private syncLocalSeat(): string | null {
    const id = this.player.getSeatedSeatId();
    if (id !== this.localSeatId) {
      this.localSeatId = id;
      this.localSeatSince = performance.now();
    }
    return id;
  }

  /** What to say when every spot of the kind asked for is taken. */
  private static seatTakenHint(seat: Seat): string {
    return seat.lie
      ? "Someone is already in that bunk."
      : "Someone is already sitting there.";
  }

  /** ✋ Does anybody sit or lie on this piece? */
  public isInUse(itemId: string): boolean {
    return [this.player.getSeatedSeatId(), ...this.seatsTakenByOthers()].some((seat) => seat?.startsWith(`${itemId}:`));
  }

  /** Seats other players are in or sliding onto. */
  private seatsTakenByOthers(): Set<string> {
    const taken = new Set<string>();
    for (const avatar of this.remotePlayers.values()) {
      if (avatar.seatId) taken.add(avatar.seatId);
    }
    return taken;
  }

  /** The seat to send the local player to for `seat` — see freeSeatFor. */
  private freeSeatForLocal(seat: Seat): Seat | null {
    return freeSeatFor(SEATS, seat, this.seatsTakenByOthers());
  }

  /**
   * 🪑 A peer has just been placed in the seat the local player is in: both
   * sat down within one network delay of each other (the click and the last
   * step before sitting refuse a taken seat, so nothing slower gets here).
   * keepsSeat gives the two games the same answer from opposite sides; the
   * one it does not keep stands up.
   */
  private settleSeatClash(avatar: RemoteAvatar): void {
    if (!avatar.seatId || avatar.seatId !== this.syncLocalSeat()) return;
    const keep = keepsSeat({
      mineSince: this.localSeatSince,
      theirsSince: avatar.seatSince,
      mySeq: this.localTickSeq,
      theirSeq: avatar.seq,
    });
    if (keep) return;
    this.player.evictFromSeat();
    showHint("Someone sat down there at the same moment.");
  }

  /** Stable [0,1) hash of a peer id (FNV-1a) — drives the per-peer fur tint. */
  private static peerHue01(id: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0) / 0x100000000;
  }

  /**
   * Recolor a freshly-built rig so each peer is visually distinct. Skips the
   * shared OUTLINE_MAT (one instance serves every rig — recoloring it would
   * repaint everyone's outlines) and dedupes materials, since one material is
   * reused by many meshes within a rig and offsetHSL is cumulative.
   */
  private applyPeerTint(rig: VoxelCharacter, id: string): void {
    // 🦊 Tinted once: the colours before it are kept to lift it again.
    if (this.peerTintOriginals.has(rig)) return;
    const originals = new Map<THREE.Material, { color: number | null; emissive: number | null }>();
    this.peerTintOriginals.set(rig, originals);
    const hueShift = World.peerHue01(id) * 0.9 - 0.45;
    const seen = new Set<THREE.Material>();
    rig.masterGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const mat of mats) {
        if (!mat || mat === OUTLINE_MAT || seen.has(mat)) continue;
        seen.add(mat);
        const colored = mat as THREE.MeshToonMaterial;
        originals.set(mat, {
          color: colored.color ? colored.color.getHex() : null,
          emissive: colored.emissive ? colored.emissive.getHex() : null,
        });
        if (colored.color) colored.color.offsetHSL(hueShift, 0, 0);
        // Toon materials carry a matching emissive tint — shift it too so the
        // recolor holds up in dim light.
        if (colored.emissive) colored.emissive.offsetHSL(hueShift, 0, 0);
      }
    });
  }

  /** 🦊 Lift a rig's hue tint: every colour back to what it was before. */
  private removePeerTint(rig: VoxelCharacter): void {
    const originals = this.peerTintOriginals.get(rig);
    if (!originals) return;
    for (const [mat, was] of originals) {
      const colored = mat as THREE.MeshToonMaterial;
      if (colored.color && was.color !== null) colored.color.setHex(was.color);
      if (colored.emissive && was.emissive !== null) colored.emissive.setHex(was.emissive);
    }
    this.peerTintOriginals.delete(rig);
  }

  public updateRemotePlayer(
    id: string,
    x: number,
    z: number,
    moving: boolean = false,
    seated: boolean = false,
    facing: number = 0,
    lying: boolean = false,
    elevated: boolean = false,
    swimming: boolean = false,
    diving: boolean = false,
    seq: number = 0,
  ) {
    // 🏊/🛏️ The tick carries no y — derive the seat height locally: SEATS is
    // built from the SAME synced furniture doc on every client, so the seat
    // whose sit point matches the sender's position carries the authoritative
    // sitY (4.55 dive board, -0.20 pool water, 1.32 top bunk). The old
    // elevated/swim bits stay as fallbacks for a transiently out-of-sync
    // seat list (e.g. furniture doc still loading on this end).
    // 🛏️ Several seats can share ONE sit point: both bunk berths lie at the
    // same x/z and differ only in sitY (1.32 vs 0.32), because they are stacked.
    // Matching on distance alone always returned the first — the TOP berth — so
    // a peer in the BOTTOM bunk rendered a metre too high, inside the upper
    // mattress. The `elevated` wire bit exists precisely to break that tie
    // (main.ts sets it from getSeatedY() > 0.8, which separates 1.32 from 0.32
    // cleanly), so consult it whenever the match is ambiguous. It was dead code
    // before: the lookup consumed every case and the bit was only ever reached
    // as an else-branch.
    const nearby = seated
      ? SEATS.filter((s) => Math.hypot(s.sit.x - x, s.sit.z - z) < 0.35)
      : [];
    const seatHere =
      nearby.length > 1
        ? (nearby.find((s) => s.sitY > 0.8 === elevated) ?? nearby[0])
        : (nearby[0] ?? null);
    const priorAvatar = this.remotePlayers.get(id);
    const elevY = seatHere
      ? seatHere.sitY
      : swimming
        ? POOL_SWIM_Y
        : elevated
          ? BUNK_TOP_Y
          : // 🪑 Seated but the seat lookup missed. Do NOT fall to the floor:
            // isSeated() is true from the first frame of the SIT_DOWN slide, so
            // the sender flags "seated" while its broadcast x/z is still a metre
            // or more from the seat's sit point — well outside the 0.35 m match
            // radius. Dropping to 0 there made the replica sit on the floor for
            // most of the slide and then pop up at the end, and it dropped a
            // settled peer to the floor whenever the two clients' SEATS lists
            // disagreed (furniture doc still loading, a mid-drag edit). Holding
            // the last known height keeps the replica where it was until a real
            // seat match or a stand-up (seated=false) resolves it. Invisible
            // before chairs carried a real sitY, since every value was 0.
            seated && priorAvatar
            ? priorAvatar.elevY
            : 0;
    // 🪑 The seat this peer holds, settled on it or still sliding in. A seated
    // peer the lookup misses keeps the claim it had, for the same reason the
    // height above is held: this end's SEATS can lag the sender's. A wade
    // into the pool is "seated" for its slide too, but it is open water and
    // no seat (swimming, bit4, is up for that whole slide).
    const seatId = seated && !swimming
      ? (seatClaimedBy(SEATS, { x, z, facing, elevated })?.id ??
        priorAvatar?.seatId ??
        null)
      : null;
    const avatar = priorAvatar;
    if (!avatar) {
      console.log(`🤖 Spawning remote player fox avatar: ${id}`);
      // Parent the rig to the same scene the local player's rig lives in
      // (player.ts hands the raw scene to VoxelCharacter) so both share
      // identical transforms. Floor-anchored at y=0, like the local player.
      // 🏊‍♂️ A peer already mid-dive when we join gets no rising edge — it
      // replays a short low arc from y 0 and still splashes on the falling
      // edge. Accepted ~1 s degradation; no extra protocol.
      const rig = new VoxelCharacter(this.scene);
      rig.masterGroup.position.set(x, 0, z);
      this.remotePlayers.set(id, {
        rig,
        targetX: x,
        targetZ: z,
        lastX: x,
        lastZ: z,
        moving,
        seated,
        facing,
        lying,
        elevY,
        heading: 0,
        swimming,
        diving,
        diveAge: diving ? 0 : null,
        diveStartY: 0,
        seatId,
        seatSince: performance.now(),
        holding: new Holding(rig),
        seq,
      });
      // 🦊 In its player's outfit when an entry claims its lane, else tinted.
      this.dressPeer(this.remotePlayers.get(id)!, id);
      this.settleSeatClash(this.remotePlayers.get(id)!);
      return;
    }
    // 🏊‍♂️ bit5 rising edge: start the local arc replay from wherever the
    // replica currently is (≈ board top thanks to the seat-derived elevY).
    if (!avatar.diving && diving) {
      avatar.diveAge = 0;
      avatar.diveStartY = avatar.rig.masterGroup.position.y;
    }
    // 💦 bit5 falling edge = water entry (big splash); a swim rise WITHOUT a
    // preceding dive = deck slide-in (small splash).
    if (avatar.diving && !diving) {
      avatar.diveAge = null;
      this.spawnSplash(x, POOL_WATER_Y, z, true);
    } else if (!avatar.swimming && swimming && !avatar.diving) {
      this.spawnSplash(x, POOL_WATER_Y, z, false);
    }
    // 👩‍🚀 In from space again: it stands there at once.
    if (avatar.walk) {
      avatar.walk = undefined;
      avatar.rig.burn(null);
      avatar.rig.masterGroup.quaternion.identity();
      avatar.rig.masterGroup.position.set(x, 0, z);
    }
    // Store the network target; per-frame interpolation happens in
    // updateRemoteAvatars (Task 3.4 interpolation, now frame-rate-safe).
    avatar.targetX = x;
    avatar.targetZ = z;
    avatar.moving = moving;
    avatar.seated = seated;
    avatar.facing = facing;
    avatar.lying = lying;
    avatar.elevY = elevY;
    avatar.swimming = swimming;
    avatar.diving = diving;
    if (seatId !== avatar.seatId) {
      avatar.seatId = seatId;
      avatar.seatSince = performance.now();
    }
    avatar.seq = seq;
    this.settleSeatClash(avatar);
  }

  /** 👩‍🚀 Somebody of this room is out in space, and says where (walkTick.ts). */
  public updateSpacewalker(id: string, seen: ReturnType<typeof readWalkTick>): void {
    if (!this.remotePlayers.has(id)) this.updateRemotePlayer(id, seen.x, seen.z);
    const avatar = this.remotePlayers.get(id)!;
    avatar.walk = { ...avatar.walk, ...seen };
    avatar.seated = avatar.moving = avatar.swimming = avatar.diving = false;
    avatar.seatId = null;
  }
  /** Those who are out there now, to be drawn by whoever is too (walkView.ts). */
  private spacewalkers(): Other[] {
    return [...this.remotePlayers].flatMap(([id, { rig, walk }]) => (walk?.now ? [{ id, body: rig.masterGroup, at: walk.now, yaw: walk.now.yaw, pitch: walk.now.pitch, line: walk.line ?? "free", fits: this.peerLook(id)?.fits }] : []));
  }
  /** It floats where it is out there, turned about the middle of its torso. */
  private floatOutside({ rig }: RemoteAvatar, walk: NonNullable<RemoteAvatar["walk"]>, factor: number): void {
    const { x, y, z, yaw, pitch } = walk;
    rig.masterGroup.visible = y !== undefined && yaw !== undefined;
    if (x === undefined || z === undefined || y === undefined || yaw === undefined || pitch === undefined) return;
    const now = (walk.now ??= { x, y, z, yaw, pitch });
    now.x += (x - now.x) * factor;
    now.y += (y - now.y) * factor;
    now.z += (z - now.z) * factor;
    now.yaw += Math.atan2(Math.sin(yaw - now.yaw), Math.cos(yaw - now.yaw)) * factor;
    now.pitch += (pitch - now.pitch) * factor;
    rig.masterGroup.quaternion.copy(turnOf(now));
    rig.masterGroup.position.set(0, -MIDDLE, 0).applyQuaternion(rig.masterGroup.quaternion).add(new THREE.Vector3(now.x, now.y, now.z));
    rig.squishTo(1, 0);
    rig.setState("float", 0);
    rig.update();
    rig.burn(walk.burns ? { x: 0, y: 0, z: 1 } : null);
  }

  /**
   * Per-frame remote-avatar animation: lerp toward the network target, derive
   * an 8-way heading from actual motion, and drive the walk/idle rig states.
   */
  private updateRemoteAvatars(deltaTime: number): void {
    // Frame-rate-safe equivalent of the old fixed 0.28-per-frame lerp at 60fps.
    const factor = 1 - Math.pow(1 - 0.28, deltaTime * 60);
    // 🦊👁 #345: while the camera flies in to a device or is focused on
    // it, a fox standing across its line of sight is hidden (the players
    // beside you at the double-wide cabinet, whose heads the camera would
    // sit inside).
    const views = deviceFocus.getViews();
    // 🦊🦊 #345: every fox in the room, where it stood last frame, for each
    // to squish to fit beside the others (foxSquish.ts). Ours counts while
    // we stand in the room, seen or not (focused, first person), as it does
    // on everyone else's screen.
    const me = this.player.mesh;
    const foxes = [
      ...(this.isPlayerActive()
        ? [{ rig: null as VoxelCharacter | null, x: me.position.x, y: me.position.y, z: me.position.z }]
        : []),
      ...[...this.remotePlayers.values()].filter((a) => !a.walk).map((a) => {
        const p = a.rig.masterGroup.position;
        return { rig: a.rig as VoxelCharacter | null, x: p.x, y: p.y, z: p.z };
      }),
    ];
    const squishOf = (rig: VoxelCharacter | null, at: { x: number; y: number; z: number }, facing: number, size: number) =>
      foxSquish(at, facing, foxes.filter((f) => f.rig !== rig), size);
    const mine = squishOf(null, me.position, this.player.getDrawnFacing(), this.player.getDrawnSize());
    this.player.squishTo(mine.width, mine.shift);
    const guests = this.vatGuests?.() ?? [];
    for (const [id, avatar] of this.remotePlayers) {
      if (avatar.walk) {
        this.floatOutside(avatar, avatar.walk, 1 - Math.pow(1 - 0.14, deltaTime * 60));
        continue;
      }
      avatar.holding.tend(); // (📖 Whoever reads mostly sits.)
      const pos = avatar.rig.masterGroup.position;
      avatar.lastX = pos.x;
      avatar.lastZ = pos.z;
      pos.x = THREE.MathUtils.lerp(pos.x, avatar.targetX, factor);
      pos.z = THREE.MathUtils.lerp(pos.z, avatar.targetZ, factor);
      avatar.rig.masterGroup.visible = !views.some((v) => blocksSight(v.eye, v.anchor, pos));
      const squish = squishOf(avatar.rig, pos, avatar.rig.getFacing(), avatar.rig.getDrawnSize());
      avatar.rig.squishTo(squish.width, squish.shift);
      // 🛏️ Berth elevation: rises onto the top bunk while seated+elevated,
      // settles back to the floor otherwise — same lerp cadence as x/z, so the
      // replica's climb roughly shadows the sender's sit-down slide.
      // 🏊 A free-swimming peer (bit4 WITHOUT bit1) floats at POOL_SWIM_Y.
      // 🌉 A walking peer on the hot-tub footbridge arcs up the deck height,
      // derived locally from its xz — the movement tick carries no y.
      const groundY = bridgeDeckY(FURNITURE, pos.x, pos.z) ?? 0;
      // 💧 In a pool that is not full, as deep as its water, or on its floor.
      const afloatY = avatar.swimming ? POOL_SWIM_Y - this.poolLacks(pos.x, pos.z) : 0;
      pos.y = THREE.MathUtils.lerp(
        pos.y,
        avatar.seated ? avatar.elevY : avatar.swimming ? Math.max(POOL_FLOOR_Y, afloatY) : groundY,
        factor,
      );
      this.poseInVat(avatar, guests.find((g) => g.peer === id));

      // 🏊‍♂️ Mid dive arc (flags bit5): x/z keep following the sender's 20 Hz
      // samples via the normal lerp above; y is replayed locally with the SAME
      // parabola constants as the sender (the tick carries no y). The yaw
      // field carries the arc heading while diving.
      if (avatar.diving) {
        avatar.diveAge = (avatar.diveAge ?? 0) + deltaTime;
        const t = Math.min(1, avatar.diveAge / DIVE_TIME);
        pos.y =
          avatar.diveStartY +
          (POOL_SWIM_Y - avatar.diveStartY) * t * t +
          DIVE_ARC_LIFT * 4 * t * (1 - t);
        avatar.rig.setState("dive", avatar.facing);
        avatar.rig.update();
        continue;
      }

      // Robust moving detection: trust the sender's flag OR the fact that we
      // are still visibly far from the target — animates even when the flag is
      // unreliable, and settles to idle on arrival.
      // #63: a seated peer renders the sit pose at the seat facing and skips the
      // motion-derived walk/idle path entirely (still lerps to the seat point).
      // 🛏️ A lying peer (flags bit2) renders the 'sleep' pose instead.
      // 🏊 A swimming peer (flags bit4) renders the 'swim' pose at POOL_SWIM_Y.
      if (avatar.seated) {
        avatar.rig.setState(
          avatar.swimming ? "swim" : avatar.lying ? "sleep" : "sit_chair",
          avatar.facing,
        );
        avatar.rig.update();
        continue;
      }

      const remaining = Math.hypot(
        avatar.targetX - pos.x,
        avatar.targetZ - pos.z,
      );
      const moving = avatar.moving || remaining > 0.05;

      const dx = pos.x - avatar.lastX;
      const dz = pos.z - avatar.lastZ;
      if (moving && Math.hypot(dx, dz) > 1e-4) {
        avatar.heading = snapTo8Ways(Math.atan2(dx, dz));
      } else if (!moving) {
        // 🧭 Standing still: the sender's own facing, so a turn in place
        // (Q / E) shows here. An older sender sends none; keep the motion one.
        const standing = decodeStandingYaw(avatar.facing);
        if (standing !== null) avatar.heading = snapTo8Ways(standing);
      }

      // 🏊 Free-swimming peers paddle in place / glide — never 'walk' on water.
      avatar.rig.setState(
        avatar.swimming && afloatY > POOL_FLOOR_Y ? "swim" : moving ? "walk" : "idle",
        avatar.heading,
      );
      avatar.rig.update(); // exactly once per frame per rig (per-instance clock)
      // 🛒 A pallet jack rolls along with it.
      avatar.holding.jack?.step(pos, avatar.rig.getFacing(), avatar.rig.masterGroup.rotation.y, avatar.rig.getDrawnSize(), deltaTime);
    }
  }

  /** 🛰️ #65 boot flow: main.ts waits for the intro morph before presenting
   *  the exterior (the hull shell over a half-morphed platform looks wrong). */
  public isMorphActive(): boolean {
    return this.isMorphing;
  }

  /** 🛰️ Exterior view: the live paired-connector groups (raycast targets for
   *  the click-a-joint bend editor). */
  public getPairedVestibuleGroups(): Map<string, THREE.Group> {
    return new Map(this.pairedVestibules);
  }

  /** 💬 Chat bubbles: live snapshot of every remote avatar's rendered position
   *  (keyed by lane-derived peer id — the bubble anchor). */
  public getRemoteAvatarSnapshots(): Array<{
    id: string;
    x: number;
    z: number;
  }> {
    const out: Array<{ id: string; x: number; z: number }> = [];
    for (const [id, avatar] of this.remotePlayers) {
      const pos = avatar.rig.masterGroup.position;
      out.push({ id, x: pos.x, z: pos.z });
    }
    return out;
  }

  /** Despawn a remote player replica (peer left / stopped ticking — issue #22). */
  public removeRemotePlayer(id: string) {
    const avatar = this.remotePlayers.get(id);
    if (!avatar) return;
    console.log(`👋 Despawning remote player fox avatar: ${id}`);
    const root = avatar.rig.masterGroup;
    root.parent?.remove(root);
    avatar.rig.hold(null);
    avatar.rig.wearPack(null);
    avatar.rig.wearClothes(null);
    // VoxelCharacter has no dispose(): free geometries/materials by hand.
    // Dedupe (outline shells share their host's geometry; one material serves
    // many meshes) and NEVER dispose the shared OUTLINE_MAT.
    const disposed = new Set<THREE.BufferGeometry | THREE.Material>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry && !disposed.has(mesh.geometry)) {
        disposed.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const mat of mats) {
        if (!mat || mat === OUTLINE_MAT || disposed.has(mat)) continue;
        disposed.add(mat);
        // Material.dispose() does NOT free textures. The face decal is a
        // per-instance 512x512 mipmapped CanvasTexture on .map — dispose it
        // or every despawn strands ~1.3MB of GPU memory. Dispose .map ONLY:
        // toon materials keep the module-shared GRAD DataTexture in
        // .gradientMap (a different slot) and their .map is null.
        const map = (mat as THREE.MeshBasicMaterial).map;
        if (map) map.dispose();
        mat.dispose();
      }
    });
    this.remotePlayers.delete(id);
  }

  /**
   * World positions of every remote player replica (E3 of #25 — the plan's
   * "read remote positions through a World accessor" rule: #27 owns the
   * replica representation, so validity checks must not reach into it).
   */
  public getRemotePlayerPositions(): Array<{ x: number; z: number }> {
    const positions: Array<{ x: number; z: number }> = [];
    for (const avatar of this.remotePlayers.values()) {
      const pos = avatar.rig.masterGroup.position;
      positions.push({ x: pos.x, z: pos.z });
    }
    return positions;
  }

  /** 🎁 Whose fox a ray meets, wherever on it, by rig id, and how far off: the first of
   *  them, or null. */
  public foxUnder(ray: THREE.Raycaster): { id: string; far: number } | null {
    const fox = pickPiece(ray, new Map([...this.remotePlayers].map(([id, { rig }]) => [id, rig.masterGroup])));
    return fox && { id: fox.itemId, far: fox.distance };
  }

  /** Despawn every remote player replica (room re-bootstrap). */
  public clearRemotePlayers() {
    for (const id of [...this.remotePlayers.keys()]) {
      this.removeRemotePlayer(id);
    }
  }

  public getPlayer(): Player {
    return this.player;
  }

  public getClickPlane(): THREE.Mesh | null {
    return this.clickPlane;
  }

  public navigateTo(x: number, z: number) {
    if (this.isPlayerActive()) {
      // 🏊 Free swim: the player handles in-water routing itself (straight
      // swim vs climb-out) — seat routing would bounce the swimmer through
      // the stand-up machinery for what is just open water.
      if (this.player.isFreeSwimming()) {
        this.player.navigateTo(x, z);
        return;
      }
      // Clicks landing on a chair/sofa footprint become sit requests:
      // walk to the seat front, turn back-to-the-chair, and sit down.
      // 🪑 One person per seat: a taken seat sends the click to a free spot
      // on the same piece, and a full piece says so instead of walking over.
      const seat = findSeatAt(x, z);
      if (seat) this.takeSeat(seat);
      else this.player.navigateTo(x, z);
    }
  }

  /** 👁️🪑 #328: sit down on a piece clicked at `p`, a point on the piece
   *  itself (first person). False when it has no place to sit. */
  public sitOnPiece(itemId: string, p: { x: number; y: number; z: number }): boolean {
    const seat = seatNearest(itemId, p);
    if (!seat || !this.isPlayerActive()) return false;
    this.takeSeat(seat);
    return true;
  }

  /** ✋ Why the player can't take this seat with what is in their arms, or null. */
  private static armsHint(seat: Seat): string | null {
    const held = inArms();
    return held && noSeatWords(held, seat.swim ? "get in" : seat.lie ? "lie down" : "sit down");
  }

  private takeSeat(seat: Seat): void {
    if (this.notFilled(seat)) return;
    const full = World.armsHint(seat);
    if (full) {
      showHint(full);
      return;
    }
    const free = this.freeSeatForLocal(seat);
    if (free) this.player.navigateToSeat(free);
    else showHint(World.seatTakenHint(seat));
  }

  /** 💧 Is there water enough in this pool or hot tub, and has it risen? */
  private isFilled(itemId: string): boolean {
    const group = this.furnitureGroups.get(itemId);
    return !waterIn(itemId) || (group !== undefined && (this.waterShown.get(group) ?? 0) >= SWIM_FROM);
  }

  /** 💧 A place in a pool or hot tub with too little water in it: the player
   *  walks up to it and puts in the ice they have, as much as it takes until
   *  this one is full, and it says how it stands. False: there is water, or the
   *  place is not in any. */
  private notFilled(seat: Seat): boolean {
    const item = FURNITURE.find(({ id }) => seat.id.startsWith(`${id}:`));
    // (A pool has seats on its deck too.)
    if (!item || iceToFill(item.kind) === 0 || (isPoolKind(item.kind) && !seat.swim)) return false;
    const { id, kind } = item;
    if (this.isFilled(id)) return false;
    this.player.navigateTo(seat.front.x, seat.front.z);
    void meltIce(() => waterIn(id)?.wants ?? 0).then((put) => {
      const pool = waterIn(id);
      if (typeof put === "string") showHint(meltRefusal(put));
      else if (pool) showHint(fillingLine(kind, put, pool));
    });
    return true;
  }

  /** Where to stand before a door: at its front, or in the nearest spot with
   *  room for a player. Null where furniture leaves none. */
  private static standBefore({ front }: DoorTarget): { x: number; z: number } | null {
    return nearestStand(front.x, front.z, 1.6);
  }

  /** 🚪 The doors the local player can walk up to from where they are. */
  public doorsInReach(): string[] {
    return DOORS.filter((door) => {
      const stand = World.standBefore(door);
      return !!stand && this.playerCanReach(stand.x, stand.z);
    }).map((door) => door.id);
  }

  /** 🔧 Nobody goes into a module that is being taken apart, and is told so.
   *  Asked again on the way there: robots can begin on it meanwhile. */
  private refuseEntry(doorId: string): boolean {
    // 🚪 Nor through the inner doors of an airlock that has no air.
    if (doorsLocked()) {
      showHint("🚪 There is no air in this airlock: its doors stay shut until you let some in, with the valve beside the hatch.");
      return true;
    }
    const apart = this.dockingSystem?.comingApart(doorId);
    if (apart) showHint(`${apart} is being taken apart: nobody goes in there now.`);
    return !!apart;
  }

  /** The player has come to the far end of a door's tube: on into the module
   *  there, or back. */
  private crossOver(doorId: DoorId, seed: string): void {
    if (this.refuseEntry(doorId)) this.failAdapterTransit(doorId);
    else this.onAdapterTransit?.(seed, doorId);
  }

  /**
   * Route a door-body click into the player's walk-through sequence, wiring
   * the (docking-system-agnostic) door hooks to this world's docking ports.
   */
  public requestDoorWalkthrough(doorId: string): void {
    const door = findDoor(doorId);
    if (!door || !this.isPlayerActive() || !this.dockingSystem) return;

    if (!door.enabled) {
      showHint("This port is blocked by the hearth.");
      return;
    }

    const build = this.builds.get(door.id);
    if (build?.record.kind === "new") {
      showHint(`${build.record.name} is still being built here (${percentDone(build)}%). This door opens once it is done.`);
      return;
    }
    if (this.refuseEntry(door.id)) return;

    // #67 D1: passage policy — an owner-restricted door refuses non-owners
    // before any walk choreography starts.
    if (!this.dockingSystem.canPass(door.id)) {
      const pol = readDoorPolicy(door.id);
      showHint(
        pol.passage === "public" && pol.oneWay === "in"
          ? "ONE-WAY door — travelers may only come IN through it (the owner passes freely)."
          : "This door's passage is restricted by the room owner.",
      );
      return;
    }

    // 🚪 Blocked-front fix (owner's report: SMALL doors 'sometimes' ignore
    // clicks): the small doors' stand-points (0, ±4.5) sit in the
    // furniture-heavy centre column — when furniture covers the front cell,
    // findPath fails and the walk silently dies, and when it stands right
    // beside it (#80: a pool deck, by the wall) the walk stops short. Stand
    // in the nearest spot within 1.6 m with room for a player instead. Large
    // doors' wall-hugging fronts rarely need this; now neither ever no-ops.
    const stand = World.standBefore(door);
    if (!stand) showHint("The doorway is blocked by furniture.");
    const walkableDoor: DoorTarget = stand ? { ...door, front: stand } : door;

    const ds = this.dockingSystem;
    /** A door offers transit when its pairing completed with a target seed,
     *  main.ts wired a swap driver (T1 of #30), and no swap is already in
     *  flight (review fix F4 — a busy driver would silently drop the request,
     *  leaking the vestibule; fall through to the peek round-trip instead). */
    const transitReady = () => {
      if (this.isTransitBusy && this.isTransitBusy()) return false;
      if (ds.comingApart(door.id)) return false;
      const state = ds.getDockingState(door.id);
      return (
        !!(state && state.pairedSuccessfully && state.connectedRoomAddress) &&
        this.onAdapterTransit !== null
      );
    };
    this.player.navigateToDoor(walkableDoor, {
      requestOpen: (onOpened) => {
        const state = ds.getDockingState(door.id);
        if (state && state.locked) {
          showHint("Docking port is LOCKED. Use the keypad.");
          return false;
        }
        if (this.refuseEntry(door.id)) return false;
        ds.openDoor(door.id, onOpened);
        return true;
      },
      requestClose: () => ds.closeDoor(door.id),
      onThrough: () => {
        if (this.refuseEntry(door.id)) return;
        const state = ds.getDockingState(door.id);
        showHint(
          transitReady()
            ? `Dock seal engaged at ${doorDisplayName(door.id)} — cycling airlock…`
            : state && state.pairedSuccessfully
              ? `Docked room detected at ${doorDisplayName(door.id)} — transit coming soon.`
              : "No room docked at this port — heading back.",
        );
      },
      // ── T1 adapter transit branch (consulted at the THROUGH completion) ──
      beginTransit: () => {
        if (!transitReady()) return false;
        // A live device focus/edit surface must never survive a room swap.
        // (It cannot actually be active here — the door machine and the
        //  device machine are mutually exclusive — but the transit is a hard
        //  scene change, so force-release defensively.)
        deviceFocus.forceRelease();
        roomEdit.forceExit();
        this.spawnTransitVestibule(door.id);
        return true;
      },
      // Avatar reached the vestibule hold point — run the swap (main.ts).
      onAdapterHold: () => {
        this.crossOver(door.id, ds.getDockingState(door.id)?.connectedRoomAddress ?? "");
      },
      holdInVestibule: () => this.airlock !== null,
      vestibulePath: () => this.vestibuleWalkPath(door),
    });
  }

  // ── 🚪🔒 Airlock crossing (owner request) ───────────────────────────────────
  /** While sealed: the scene drawn INSTEAD of the room — a stand-in of the
   *  departure vestibule with both ends shut, where the real one stood. The
   *  room is swapped behind it, so nothing of the teardown or the rebuild is
   *  ever on screen. */
  private airlock: THREE.Scene | null = null;

  /** The sealed airlock to draw this frame instead of the scene, or null. */
  public getAirlockScene(): THREE.Scene | null {
    return this.airlock;
  }

  /** The chain the sealed tube stands in for (null: a straight vestibule),
   *  so the arrival tube can be built to match before its own record lands. */
  private airlockSegments: ConnectorSegment[] | null = null;
  /** 🚪🔒 The first-person look when the seal closed, with what it takes to
   *  carry it through the tube into the arrival room (headingAcrossConnector). */
  private airlockLook: { heading: number; departureOutwardYaw: number; endYaw: number } | null =
    null;

  /**
   * Seal the airlock around a player waiting in `doorId`'s vestibule: wait
   * for the door behind them to shut, then swap the drawn scene for a
   * stand-in of the same tube, straight or bent, with both ends closed.
   * False (and nothing changed) when there is no tube to stand in, the
   * player is not waiting in it in first person, or the door does not shut
   * in time; the caller then covers the swap with the fade as before.
   */
  public async sealAirlock(doorId: string, firstPerson: () => boolean): Promise<boolean> {
    const ds = this.dockingSystem;
    if (!ds || !this.pairedVestibules.has(doorId)) return false;
    const waiting = () =>
      this.player.getDoorPhase() === "ADAPTER_HOLD" &&
      this.player.getActiveDoorId() === doorId &&
      firstPerson(); // a zoom-out during the waits falls back to the fade
    const deadline = performance.now() + 2000;
    while (!ds.isDoorShut(doorId)) {
      if (!waiting() || performance.now() > deadline) return false;
      await new Promise((r) => setTimeout(r, 50));
    }
    if (!waiting()) return false;
    const segments = ds.getDockingState(doorId)?.segments ?? null;
    // The tube walked is the one drawn: a chain edited from elsewhere since
    // (its mesh is kept while walked) gets the fade, not a seal that no
    // longer matches where the player stands.
    if (this.pairedVestibules.get(doorId)?.userData.segmentsKey !== JSON.stringify(segments)) {
      return false;
    }
    // Posed from the door as it stands now (both builders anchor by id), not
    // from the cached tube, which may predate this room's layout.
    const tube = this.buildDoorConnector(doorId as DoorId);
    // Both ends shut: the door behind, and the far module's door ahead.
    tube.add(buildConnectorEndCap(segments, "near"));
    tube.add(buildConnectorEndCap(segments, "far"));
    // A lamp every few metres along the walkway, so a long tube is lit.
    const line = connectorCentreline(segments);
    for (let d = Math.min(1.5, line.length / 2); d < line.length; d += 6) {
      const at = walkwayBetween(line, 0, d).pop()!;
      const lamp = new THREE.PointLight(0xffe2b0, 18, 8);
      lamp.position.set(at.x, 2.8, at.z);
      tube.add(lamp);
    }
    setVestibuleOpacity(tube, 1);
    setVestibuleLightState(tube, "cycling");
    this.platformGroup.updateWorldMatrix(true, false);
    tube.updateMatrix();
    tube.matrixAutoUpdate = false;
    tube.matrix.premultiply(this.platformGroup.matrixWorld);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070b);
    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    scene.add(tube);
    this.airlockSegments = segments && segments.length > 0 ? segments.map((g) => ({ ...g })) : null;
    const heading = this.getFirstPersonHeading?.() ?? null;
    const pose = physicalDoorPoseOrNull(doorId);
    this.airlockLook =
      heading !== null && pose
        ? { heading, departureOutwardYaw: pose.outwardYaw, endYaw: line.endYaw }
        : null;
    this.airlock = scene;
    return true;
  }

  /**
   * Open the seal: draw the room again. Called once the player stands where
   * the arrival walk-in starts (arrivalWalkIn, or the door's `through` point
   * when there is no tube walk), or, on a failure, behind the fade. The
   * arrival door's own tube is built and made solid first, so the view the
   * seal hands over to is the same closed tube.
   */
  public unsealAirlock(): void {
    const scene = this.airlock;
    if (!scene) return;
    this.airlock = null;
    const departureSegments = this.airlockSegments;
    this.airlockSegments = null;
    this.airlockLook = null;
    const arrivalId = this.player.getActiveDoorId();
    // The tube built here is the one just walked, seen from this end, not
    // the arrival room's own record of it: on a first crossing that record is
    // written only after the swap returns, and an older one may predate an
    // edit made from the other room. updatePairedVestibules keeps this tube
    // while its door is being walked, then brings it in line with the record.
    if (arrivalId && physicalDoorPoseOrNull(arrivalId)) {
      // Built fresh from the arrival room's pose: a tube kept under the same
      // door id may still stand where the departure room had that door.
      this.disposeVestibule(arrivalId);
      const walked = departureSegments ? mirrorSegments(departureSegments) : null;
      const vestibule = walked
        ? buildConnectorChain(arrivalId, walked)
        : buildVestibule(arrivalId as DoorId);
      vestibule.userData.segmentsKey = JSON.stringify(walked);
      this.platformGroup.add(vestibule);
      this.pairedVestibules.set(arrivalId, vestibule);
      setVestibuleOpacity(vestibule, 1);
    }
    this.disposeObject3D(scene);
  }

  /** 🚪🔒 True while the camera is in first person (zoom level 1). */
  private isFirstPersonView(): boolean {
    const zoom = (window as any).multiScaleZoom;
    return typeof zoom?.getLevel === "function" && zoom.getLevel() === 1;
  }

  /**
   * 🚪🔒 The segments of the tube drawn at `doorId`, read back from its
   * rebuild key. It can lag the live record: a tube is kept as it is while its
   * door is being walked, and the walk must follow the walls you see.
   */
  private drawnSegments(doorId: string): ConnectorSegment[] | null | undefined {
    const key: unknown = this.pairedVestibules.get(doorId)?.userData.segmentsKey;
    if (typeof key !== "string" || key.startsWith("⚓") || key.startsWith("🏗️")) {
      return this.dockingSystem?.getDockingState(doorId)?.segments;
    }
    return JSON.parse(key) as ConnectorSegment[] | null;
  }

  /**
   * 🚪🔒 Where on a tube the walk changes rooms: `hold` from this door along
   * the walkway, which is `fromFar` short of the far door. The far side's
   * walk-in starts `fromFar` from its own door, the same spot. That is as far
   * as `through` sits from a door, or half the tube when it is shorter.
   */
  private tubeWalkGeometry(
    doorId: string,
    segments: readonly ConnectorSegment[] | null | undefined,
  ): {
    toRoom: (p: { x: number; z: number }) => { x: number; z: number };
    line: ReturnType<typeof connectorCentreline>;
    out: number;
    fromFar: number;
  } | null {
    const door = findDoor(doorId);
    const pose = physicalDoorPoseOrNull(doorId);
    if (!door || !pose) return null;
    const c = Math.cos(pose.outwardYaw),
      sn = Math.sin(pose.outwardYaw);
    const out = (door.through.x - pose.x) * sn + (door.through.z - pose.z) * c;
    const line = connectorCentreline(segments);
    return {
      toRoom: (p) => ({ x: pose.x + p.x * c + p.z * sn, z: pose.z - p.x * sn + p.z * c }),
      line,
      out,
      fromFar: Math.min(out, line.length / 2),
    };
  }

  /**
   * 🚪🔒 In first person, the walk through `door`'s tube: from `through`
   * along the walkway's centreline, round every bend, to the spot where the
   * far side's walk-in starts (tubeWalkGeometry). Room coordinates. Null
   * outside first person (the room view keeps the short step and the fade).
   */
  private vestibuleWalkPath(door: DoorTarget): Array<{ x: number; z: number }> | null {
    if (!this.isFirstPersonView()) return null;
    const g = this.tubeWalkGeometry(door.id, this.drawnSegments(door.id));
    if (!g) return null;
    const hold = g.line.length - g.fromFar;
    return walkwayBetween(g.line, Math.min(g.out, hold), hold).map(g.toRoom);
  }

  /**
   * 🚪🔒 The arrival half of the tube walk: from the spot the departure walk
   * stopped (tubeWalkGeometry's `fromFar` out along this door's walkway) back
   * to the door, round any bend. The spot comes LAST. Null outside first
   * person, or when there is no tube to walk (the walk-in starts at
   * `through` as before).
   */
  private arrivalWalkIn(doorId: string): Array<{ x: number; z: number }> | null {
    if (!this.isFirstPersonView()) return null;
    // Sealed, the tube is the one just walked seen from this end (the same
    // one unsealAirlock builds); behind the fade, this room's own record.
    const segments = this.airlock
      ? this.airlockSegments
        ? mirrorSegments(this.airlockSegments)
        : null
      : this.dockingSystem?.getDockingState(doorId)?.segments;
    const g = this.tubeWalkGeometry(doorId, segments);
    if (!g) return null;
    return walkwayBetween(g.line, 0, g.fromFar).map(g.toRoom);
  }

  // ── Adapter transit choreography (T1 of issue #30) ──────────────────────────

  /**
   * Light the departure door's gangway vestibule 'cycling' for the transit
   * (#51 unification: transit rides the persistent paired-door vestibule —
   * transit is only offered on paired doors, so it already exists; built
   * defensively if it somehow doesn't). Departure side only — the arrival
   * room could briefly show one outside the arrival door too, but it would
   * exist for well under a second behind the full-screen fade, so that
   * polish is deliberately skipped.
   */
  /** #62 P3: build the door's connector from its pairing RECORD — an
   *  assembled chain when segments exist, the legacy straight gangway
   *  otherwise. The geometry key on userData drives rebuild-on-diff.
   *  ⚓ #163: `portStub` builds an UNPAIRED port door's own sealed half
   *  instead (a dock chain itself comes through buildConnectorChain). */
  private buildDoorConnector(doorId: DoorId, portStub = false): THREE.Group {
    if (portStub) {
      const stub = buildDockPortStub(doorId);
      stub.userData.segmentsKey = this.portStubKey(doorId);
      return stub;
    }
    const { segments, shut } = this.tubeAt(doorId);
    const group =
      segments && segments.length > 0
        ? buildConnectorChain(doorId, segments)
        : buildVestibule(doorId);
    group.userData.segmentsKey = World.tubeKey(segments, shut);
    if (shut) group.add(buildConnectorEndCap(segments, "far"));
    return group;
  }

  /** 🏗️ The tube at a door: a module being built there has it already, by the
   *  build's record. It is shut at the far end while there is nothing to walk
   *  into: a module still going up, 🔧 or one that has begun to come apart. */
  private tubeAt(doorId: string): { segments: ConnectorSegment[] | undefined; shut: boolean; building: boolean } {
    const state = this.dockingSystem?.getDockingState(doorId);
    if (state?.pairedSuccessfully) {
      const shut = this.openedUp.size > 0 && this.openedUp.has(roomIdFromSeed(state.connectedRoomAddress));
      return { segments: state.segments, shut, building: false };
    }
    const build = this.builds.get(doorId);
    const building = build?.record.kind === "new";
    return { segments: (building ? build!.record.pairing : state)?.segments, shut: building, building };
  }

  /** A tube's rebuild key: its segments, and whether its far end is shut. */
  private static tubeKey(segments: readonly ConnectorSegment[] | null | undefined, shut: boolean): string {
    return `${shut ? "🏗️" : ""}${JSON.stringify(segments ?? null)}`;
  }

  /** ⚓ #163: rebuild key for a lone port stub — never equal to a chain's
   *  JSON key, so docking/undocking swaps stub ⇄ tunnel through the same
   *  rebuild-on-diff path a chain edit uses. It carries the door's POSE too:
   *  an unpaired door may still slide along its wall (paired ones may not),
   *  and the stub it wears must follow instead of hanging where it was. */
  private portStubKey(doorId: string): string {
    const p = physicalDoorPoseOrNull(doorId);
    return p
      ? `⚓port-stub@${p.wall}:${p.x.toFixed(2)},${p.z.toFixed(2)}`
      : "⚓port-stub";
  }

  private spawnTransitVestibule(doorId: DoorId): void {
    this.endTransitVestibule();
    let vestibule = this.pairedVestibules.get(doorId);
    if (!vestibule) {
      vestibule = this.buildDoorConnector(doorId);
      this.platformGroup.add(vestibule);
      this.pairedVestibules.set(doorId, vestibule);
    }
    setVestibuleLightState(vestibule, "cycling");
    // 🚪🔒 The far module's door, shut, at the end of the tube you walk.
    if (!vestibule.getObjectByName("airlockFarHatch")) {
      vestibule.add(buildConnectorEndCap(this.drawnSegments(doorId), "far"));
    }
    this.transitVestibuleDoorId = doorId;
  }

  /**
   * Transit over: revert the vestibule lights to 'idle' and release the
   * transit latch. The vestibule itself persists while its door stays paired
   * (#51); updatePairedVestibules disposes it on unpair.
   */
  private endTransitVestibule(): void {
    const doorId = this.transitVestibuleDoorId;
    this.transitVestibuleDoorId = null;
    if (!doorId) return;
    const vestibule = this.pairedVestibules.get(doorId);
    if (!vestibule) return;
    setVestibuleLightState(vestibule, "idle");
    const hatch = vestibule.getObjectByName("airlockFarHatch");
    if (hatch) {
      vestibule.remove(hatch);
      this.disposeObject3D(hatch);
    }
  }

  /** Remove and dispose one paired-door vestibule (geometries + materials). */
  private disposeVestibule(doorId: string): void {
    const vestibule = this.pairedVestibules.get(doorId);
    if (!vestibule) return;
    this.pairedVestibules.delete(doorId);
    if (this.transitVestibuleDoorId === doorId)
      this.transitVestibuleDoorId = null;
    vestibule.parent?.remove(vestibule);
    const disposed = new Set<THREE.BufferGeometry | THREE.Material>();
    vestibule.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry && !disposed.has(mesh.geometry)) {
        disposed.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const mat of mats) {
        if (!mat || disposed.has(mat)) continue;
        disposed.add(mat);
        mat.dispose();
      }
    });
  }

  /**
   * #51 — persistent translucent vestibules on paired doors, driven per
   * frame from update():
   *  - a door whose pairing just completed grows a vestibule (fading up from
   *    0 to the resting translucency); an unpaired door's vestibule is
   *    disposed (a mid-transit unpair defers to the transit's end),
   *  - opacity rests at VESTIBULE_BASE_OPACITY and lerps to solid as the
   *    player nears the door's front stand-point (within FADE_RANGE), forced
   *    solid during this door's transit AND during any door sequence on it
   *    (mid-PEEK the avatar STANDS inside the gangway, past the front point —
   *    distance alone would leave the tube half-ghosted around them),
   *  - honors the interior zoom-hide convention (≥3 hides) and the morph.
   */
  // ── 🚶 First-person automatic doors (owner request) ────────────────────────
  /** Doors this system slid open on approach (closed again on retreat). */
  private fpAutoOpened = new Set<DoorId>();
  /** One transit per aperture entry — re-armed only after stepping clear. */
  private fpTransitArmed = true;
  /** Post-arrival grace: the player SPAWNS at the arrival door, inside its
   *  aperture — without this the return transit would fire instantly. */
  private fpArrivalCooldownUntil = 0;

  /**
   * In FIRST PERSON (zoom 1), walking up to a passable PAIRED door slides it
   * open automatically (station doors, as is right and proper), and pressing
   * into the open doorway carries you through — the same transit the click
   * path runs, minus the scripted avatar walk (you ARE the walk). Doors we
   * opened close behind us on retreat/exit. Unpaired doors stay shut (there
   * is nothing on the other side to open onto), and every gate the click
   * path enforces applies: enabled (hearth), passage policy (#67), lock,
   * transit-driver readiness, swap-in-flight.
   */
  private updateFirstPersonAutoDoors(zoomLevel: number): void {
    const ds = this.dockingSystem;
    if (zoomLevel !== 1 || !ds || this.isMorphing || !this.isPlayerActive()) {
      if (this.fpAutoOpened.size && ds) {
        const scripted = this.player.getActiveDoorId();
        for (const id of this.fpAutoOpened) if (id !== scripted) ds.closeDoor(id);
      }
      this.fpAutoOpened.clear();
      this.fpTransitArmed = true;
      return;
    }
    const p = this.player.getPosition();
    const now = performance.now();

    // 🚪 #182: ONE door is being crossed, resolved before the loop.
    //
    // The aperture frame comes from the door's PHYSICAL wall, not its logical
    // id (#91: the ids agree for the cardinals under both layouts, but every
    // free `d:` door read as east/west, so one on the north or south wall
    // could never trip the threshold) — and from that wall's SIDE as well as
    // its axis (#182: without the sign each door also answered for its mirror
    // on the opposite wall, which is both the wrong-room arrival and dorkmo's
    // phantom doors). The test itself is pure and lives in doorMatch, beside
    // the arrival chooser, pinned by doorMatch.test.ts.
    //
    // Rebuilt per frame because a door can be added, removed or slid along its
    // wall at any time by the room's editor; DOORS is a handful of entries and
    // this runs only while first-person with a live avatar.
    const crossingDoors: CrossingDoor[] = DOORS.map((d) => ({
      id: d.id,
      wall: this.wallOfDoor(d.id),
      front: d.front, // read-only here — no need to clone
    }));
    const crossing = doorBeingCrossed(
      crossingDoors,
      { x: p.x, z: p.z },
      // Derived from the movement CLAMP, not from the wall: the trip point has
      // to be the last centimetres of travel, or ordinary walking along the
      // wall crosses it.
      roomWalkBounds(),
      // 🚪 #91: the crossable band is the door's actual opening, derived rather
      // than the old 0.95 literal that was sized for the retired small door.
      DOOR_OPENING_WIDTH,
    );

    // 🚪🔒 A door in a scripted walk (the vestibule walk among them) belongs
    // to that walk's hooks: never auto-opened or auto-closed under it.
    const scriptedDoorId = this.player.getActiveDoorId();
    for (const door of DOORS) {
      if (door.id === scriptedDoorId) {
        // Handled by the walk: count it as auto-opened so it is not opened
        // again the moment the walk ends with the player at its front.
        this.fpAutoOpened.add(door.id);
        continue;
      }
      const approachDist = Math.hypot(p.x - door.front.x, p.z - door.front.z);

      const state = ds.getDockingState(door.id);
      const paired = !!(
        state &&
        state.pairedSuccessfully &&
        state.connectedRoomAddress
      );
      const passable = door.enabled && !state?.locked && ds.canPass(door.id);

      // Slide open on approach; slide shut once the player retreats.
      if (
        paired &&
        passable &&
        approachDist < 2.2 &&
        !this.fpAutoOpened.has(door.id)
      ) {
        ds.openDoor(door.id);
        this.fpAutoOpened.add(door.id);
      } else if (this.fpAutoOpened.has(door.id) && approachDist > 3.0) {
        ds.closeDoor(door.id);
        this.fpAutoOpened.delete(door.id);
      }

      // Threshold: pressed into the open doorway (the manual-movement clamp
      // stops the body at the wall, so "as far in as possible" IS the cross).
      if (
        crossing?.id === door.id &&
        paired &&
        passable &&
        !deviceFocus.isActive() && // standing at a device by the door (#328)
        this.fpTransitArmed &&
        now > this.fpArrivalCooldownUntil &&
        !(this.isTransitBusy && this.isTransitBusy()) &&
        this.onAdapterTransit !== null
      ) {
        this.fpTransitArmed = false; // step clear to re-arm
        deviceFocus.forceRelease();
        roomEdit.forceExit();
        this.spawnTransitVestibule(door.id);
        const seed = state!.connectedRoomAddress;
        // 🚪🔒 Airlock crossing: walk on through the tube, straight or bent,
        // to its far door; the door behind shuts and the swap starts there
        // (main.ts seals the airlock for it when it can, else fades as before).
        this.fpAutoOpened.delete(door.id); // the walk closes it now
        this.player.walkIntoVestibule(door, {
          requestOpen: (onOpened) => {
            ds.openDoor(door.id, onOpened);
            return true;
          },
          requestClose: () => ds.closeDoor(door.id),
          onThrough: () => {},
          onAdapterHold: () => this.crossOver(door.id, seed),
          holdInVestibule: () => this.airlock !== null,
          vestibulePath: () => this.vestibuleWalkPath(door),
        });
      }
    }
    // Step clear of EVERY doorway to re-arm — including a disabled or unpaired
    // one, which is why doorBeingCrossed is told about those doors too.
    if (!crossing) this.fpTransitArmed = true;
  }

  private updatePairedVestibules(
    deltaTime: number,
    zoomLevel: number,
    revealing: boolean,
    cam: CamDir,
    room: RoomHalf,
  ): void {
    const ds = this.dockingSystem;
    if (!ds) return;
    this.drainOrphanVestibules(); // 🚪 #91: retry deferred removed-door tubes
    const playerPos = this.player.getPosition();
    const activeDoorId = this.player.getActiveDoorId();
    const watched = ds.openPaneDoor();

    for (const door of DOORS) {
      const state = ds.getDockingState(door.id);
      const paired = state?.pairedSuccessfully === true;
      // #62 P4: an UNPAIRED door with an assembled chain renders it as a GHOST
      // (fixed light translucency) so the builder sees the connection curve
      // before pairing — the plan's live-preview affordance.
      // 🏗️ A door a module is being built at has its tube already, solid like
      // a paired one's: the build's record holds the chain.
      const { segments, shut, building } = this.tubeAt(door.id);
      const ghost = !paired && !building && (state?.segments?.length ?? 0) > 0;
      // ⚓ #163: an UNPAIRED door wearing a dock port shows its own half of the
      // adapter, hatch sealed — a real fitting, so it is solid like any
      // vestibule (same proximity fade), not a ghost.
      const portStub = !paired && !building && !ghost && readDoorPolicy(door.id).adapter;
      let vestibule = this.pairedVestibules.get(door.id);

      if (!paired && !building && !ghost && !portStub) {
        // Defer disposal while EITHER a transit or a plain walk-through is on
        // this door — mid-PEEK the avatar physically stands in the gangway,
        // and an unpair must not pop the tube out around them (review L1;
        // mirrors the activeDoorId exemption in the opacity branch below).
        if (
          vestibule &&
          this.transitVestibuleDoorId !== door.id &&
          activeDoorId !== door.id
        ) {
          this.disposeVestibule(door.id);
        }
        continue;
      }

      // #62 P3 rebuild-on-diff: a chain edit changes the record's segments;
      // rebuild this door's connector to match — but never mid-transit or
      // mid-walk-through (same deferral rule as unpair; the next frame after
      // the door sequence ends picks the rebuild up).
      const wantKey = portStub
        ? this.portStubKey(door.id)
        : World.tubeKey(segments, shut);
      if (
        vestibule &&
        vestibule.userData.segmentsKey !== wantKey &&
        this.transitVestibuleDoorId !== door.id &&
        activeDoorId !== door.id
      ) {
        this.disposeVestibule(door.id);
        vestibule = undefined;
      }

      if (!vestibule) {
        vestibule = this.buildDoorConnector(door.id, portStub);
        setVestibuleOpacity(vestibule, 0); // fades up to the resting level
        this.platformGroup.add(vestibule);
        this.pairedVestibules.set(door.id, vestibule);
      }

      // 📐 The wall it hangs on moves with the room's size.
      const pose = physicalDoorPoseOrNull(door.id);
      if (pose && activeDoorId !== door.id && this.transitVestibuleDoorId !== door.id) {
        vestibule.position.set(pose.x, 0, pose.z);
        vestibule.rotation.y = pose.outwardYaw;
      }

      // 🛰️ Exterior view: chains STAY visible at level 3 (they are the station's
      // connective tissue from outside); levels 4+ (schematics) still hide them.
      // ↔️ On an end cap that is off, its port goes with the cap's drawing.
      const loose = !this.hullEditView && !!this.lengthSite?.doors.has(door.id);
      vestibule.visible = zoomLevel < 4 && !this.isMorphing && !loose;
      if (!vestibule.visible) continue;

      const crossing =
        this.transitVestibuleDoorId === door.id || activeDoorId === door.id;
      let target: number;
      if (ghost) {
        target = 0.35; // #62 P4: armed-but-unpaired chain — fixed ghost preview
      } else if (zoomLevel >= 3) {
        // 🛰️ Exterior/atlas view: the tube is the station's connective tissue
        // seen from space — the proximity fade below is a ROOM-view
        // affordance (resting opacity 0 removes the "pile of dark capsules"
        // at the walls), but out here the avatar is never near a door, so it
        // made exactly the CURRENT room's vestibules invisible while the
        // neighbour↔neighbour links drew solid (owner report 2026-08-13:
        // "a few of the vestibules are missing or invisible … it seems to
        // change based on which module you are in").
        target = 1.0;
      } else if (crossing || zoomLevel <= 1) {
        // A transit or walk-through is on, or the tube is seen from inside
        // the room, through its door or out of a window: fully material, or
        // the module at its end would show through it.
        target = 1.0;
      } else {
        const dist = Math.hypot(
          playerPos.x - door.front.x,
          playerPos.z - door.front.z,
        );
        const t = THREE.MathUtils.clamp(
          1 - dist / World.VESTIBULE_FADE_RANGE,
          0,
          1,
        );
        target =
          World.VESTIBULE_BASE_OPACITY + t * (1 - World.VESTIBULE_BASE_OPACITY);
      }
      // 🏙️ The iso room view (owner request): a tube that does not stand
      // between the camera and the room (the far side, or off to a side) is
      // solid; a near one keeps the fade above, shows half solid under the
      // pointer, and is solid while the room-entry reveal holds. The ghost
      // preview keeps its fixed look.
      if (zoomLevel === 2 && !ghost) {
        const b = this.vestibuleBox.setFromObject(vestibule);
        target = isoVestibuleTarget({
          blocks: blocksRoomView(
            boxCorners(b.min.x, b.max.x, b.min.z, b.max.z),
            room,
            cam,
          ),
          revealing: revealing || (shut && watched === door.id),
          crossing,
          hovered: this.hoveredVestibuleDoorId === door.id,
          proximity: target,
        });
      }

      const current = (vestibule.userData.opacity as number) ?? 0;
      if (current === target) continue;
      const rate =
        zoomLevel === 2 && target < current ? World.ISO_FADE_OUT_RATE : 6;
      let next = current + (target - current) * Math.min(1, rate * deltaTime);
      if (Math.abs(next - target) < 0.005) next = target;
      setVestibuleOpacity(vestibule, next);
    }
  }

  /**
   * Arrival-door convention (T1): default is the OPPOSITE cardinal of the
   * departure door (east↔west, north↔south) — walk out one side, walk in the
   * other. The opposite must be `enabled`; the only disabled door is north
   * (fireplace), i.e. a SOUTH departure, and for that case the convention
   * falls back to EAST (the canonical large door). East/west departures can
   * never hit the fallback.
   */
  /**
   * 🚪 #91: which PHYSICAL wall a door sits on. A cardinal id is a logical slot
   * whose wall the active layout decides (pairs layouts hang logical south on
   * the north wall); a free door carries its wall in its record. Anything
   * unknown reads as its own id — the pre-#91 assumption, kept as a floor.
   */
  private wallOfDoor(id: string): DoorWall {
    if (isCardinalDoorId(id)) return physicalDoorPose(id).wall;
    return readAllDoorLayout().get(id)?.wall ?? "y-";
  }

  /**
   * The door a traveler arrives through, or NULL when the room has none — a
   * doorless station is now a real state, so this can no longer promise one.
   *
   * The choice itself is doorMatch.chooseArrivalDoor — pure, and pinned by
   * doorMatch.test.ts. Its tiers, in order: the ARRIVAL room's own record
   * pointing BACK at the room we came from (owner's octagon findings — the
   * highest truth; a hub with four spokes routes each arrival to ITS door);
   * the departure record's far WALL (+ lateral); its farDoor by id, but only
   * when the record names no wall or the id's wall agrees — a compass id
   * stamped by a wall-centre hypothetical is a guess about a NAME, and the far
   * room may hang that name on another wall (that is how the closing vestibule
   * reached the wrong side of room 1); the wall facing the departure wall
   * (#91: walls always mirror, ids are logical slots); the cardinal
   * id-opposite (the fireplace-blocked south departure under the pairs
   * layouts); then east / any enabled door.
   *
   * ONE VESTIBULE PER DOOR: no tier below the back-pointing one ever picks a
   * door that is paired to a DIFFERENT room while a free door exists, so the
   * arrival — and the mirror main.ts writes onto the arrival door — lands on a
   * door that can actually take it. This method only assembles the live room
   * for the chooser: each door's wall, lateral, walkability, and whom its own
   * pairing record points at.
   */
  public resolveArrivalDoor(
    departureDoorId: string,
    farDoor?: string,
    fromRoomId?: string,
    // 🧭 The wall the traveler DEPARTED through, captured in the departure
    // room before the swap — an id says nothing about position, and the same
    // id can sit on different walls in the two rooms. Falls back to the old
    // inference when the caller has nothing better (a stale restore route).
    departureWall?: DoorWall,
    // 🧭 The departure record's description of THIS room's door — the wall the
    // connection was aimed at and where along it. The record's farDoor is the
    // name it guessed; these are the geometry it knew.
    farWall?: DoorWall,
    farLateral?: number,
    // 🧭 …and the departure door's own lateral, so a back record's counterpart
    // description can be matched against the door we actually left through
    // (↔️ and where it was before its module was made longer or shorter).
    departurePlace?: { lateral: number; was: number },
    // Set to the chooser's conflict flag when given: the pick is another
    // connection's door, so the caller must not record a repair onto it.
    out?: { conflict: boolean },
  ): DoorTarget | null {
    const depWall = departureWall ?? this.wallOfDoor(departureDoorId);
    const records = readAllDoors();
    const held = doorsHeld(); // 🏗️ spoken for by the module the robots are at
    const doors: ArrivalDoor[] = DOORS.map((d) => {
      const pose = physicalDoorPoseOrNull(d.id);
      const rec = records.get(d.id);
      const paired = rec?.paired && rec.connectedRoomAddress ? rec : null;
      const wall = pose?.wall ?? this.wallOfDoor(d.id);
      const lateral = pose ? (pose.tangent === "x" ? pose.x : pose.z) : 0;
      return {
        id: d.id,
        wall,
        lateral,
        was: lateralBefore(wall, lateral),
        enabled: d.enabled,
        cardinal: isCardinalDoorId(d.id),
        pairedTo: paired ? roomIdFromSeed(paired.connectedRoomAddress) : held.get(d.id)?.roomId ?? null,
        pairedFarDoor: paired?.farDoor,
        pairedFarWall: paired?.farWall,
        pairedFarLateral: paired?.farLateral,
      };
    });
    const pick = chooseArrivalDoor(doors, {
      departureDoorId,
      departureWall: depWall,
      departureLateral: departurePlace?.lateral,
      departureWas: departurePlace?.was,
      fromRoomId,
      farDoor,
      farWall,
      farLateral,
    });
    if (!pick) return null;
    if (out) out.conflict = pick.conflict;
    if (pick.conflict) {
      console.warn(
        `[doors] no door here is free for this connection — arriving through ${pick.id}, which belongs to another one.`,
      );
    }
    return findDoor(pick.id);
  }

  /**
   * Success half of the swap, called by main.ts while the transit fade is
   * fully opaque and the target room's session is live: end the transit
   * (vestibule back to 'idle' — it persists while its door stays paired,
   * #51) and script the walk-in through the arrival door.
   */
  public completeAdapterArrival(
    departureDoorId: string,
    farDoor?: string,
    fromRoomId?: string,
    departureWall?: DoorWall,
    farWall?: DoorWall,
    farLateral?: number,
    departurePlace?: { lateral: number; was: number },
    departureSegments?: readonly ConnectorSegment[],
  ): void {
    this.endTransitVestibule();
    // 🚶 FP auto-doors: the player materializes AT the arrival door, inside
    // its aperture — grace period + disarm so the return leg needs a real,
    // deliberate re-entry (step clear, then walk back in).
    this.fpArrivalCooldownUntil = performance.now() + 1500;
    this.fpTransitArmed = false;
    this.fpAutoOpened.clear(); // departure-room door refs died with the swap
    // 🔗 The arrival room's own back-pointing record picks the door (see
    // resolveArrivalDoor); the record's farDoor and the opposite-cardinal
    // guess are fallbacks only.
    const arrival = this.resolveArrivalDoor(
      departureDoorId,
      farDoor,
      fromRoomId,
      departureWall,
      farWall,
      farLateral,
      departurePlace,
    );
    if (!arrival) {
      // Doorless arrival room: nothing to walk in through. Unreachable while
      // transit requires a paired door, but the type now admits it, so say so
      // instead of dereferencing null.
      console.warn("[doors] arrival room has no doors — skipping the walk-in.");
      return;
    }
    // 🧭 R2 (owner): KEEP YOUR FACING across the transit. You depart heading
    // out of one wall and arrive heading in through another; if those walls
    // are not opposite, the world just rotated under you by the difference —
    // exactly the rotation the door's ghost/projection showed the far module
    // at. Rotating the CAMERA by that same delta keeps your on-screen heading
    // continuous: walk "up-screen" out, you are still walking "up-screen" in.
    // R3 (owner, #102): a bent tube turns the far room by its bend, so the
    // bend is part of the delta too.
    //   departure heading  h_dep = outwardYaw(departure wall)
    //   arrival heading    h_arr = outwardYaw(arrival wall) + π
    //   camera delta       Δ     = h_arr − h_dep − bend
    //                            (= −rotY of the far module)
    // Unknown departure wall ⇒ NO rotation — an honest zero, never a guess
    // (owner decision: a guessed heading is a silent R2 violation).
    if (departureWall) {
      addStationBias(
        turnAcrossConnector(departureWall, departureSegments, physicalDoorPose(arrival.id).outwardYaw),
      );
    }
    // 🚶🧭 Owner request: in first person, come out of the arrival door
    // looking straight into the new room, perpendicular to its frame. The
    // look's heading is room-local and used to carry over unchanged from the
    // old room, so it rarely matched the door you walked out of. Only the
    // heading is set; the up/down tilt is kept.
    // 🚪🔒 Sealed in the airlock, the room changes while you look down the
    // tube, so the look is carried through it instead (the walk-in then turns
    // it square to the door as you come in).
    const arrivalOutward = physicalDoorPose(arrival.id).outwardYaw;
    const look = this.airlock ? this.airlockLook : null;
    this.onFirstPersonArrival?.(
      look
        ? headingAcrossConnector(look.heading, look.departureOutwardYaw, look.endYaw, arrivalOutward)
        : inwardFirstPersonYaw(arrivalOutward),
    );
    // 🚪↦ ONE-WAY turnstile (owner request): an OUT-only door refuses guest
    // arrivals — the traveler walks in, gets the hint, and is walked right
    // back out (the return departure is exactly what OUT permits). The
    // room doc is already synced here (#60 gate), so the policy read is the
    // arrival room's truth. One-shot guard: opposing one-way doors bounce a
    // traveler AT MOST once — never a ping-pong.
    const pol = readDoorPolicy(arrival.id);
    const bounce =
      pol.passage === "public" &&
      pol.oneWay === "out" &&
      !canEditRoom().ok &&
      !this.oneWayBounceGuard;
    this.oneWayBounceGuard = false;
    // 🚪🔒 Sealed in the airlock: the join may have opened this door behind
    // the seal (a pairing landing). Shut it, so the walk-in opens it in view.
    if (this.airlock) this.dockingSystem?.snapDoorShut(arrival.id);
    const hooks = this._makeArrivalHooks(arrival, false, bounce ? arrival.id : undefined);
    // 🚪 A door that furniture blocks still lets people in: they step into the
    // doorway, which is kept clear, and are put down from there.
    const blocked = !bounce && insideBlockedDoor(arrival, World.controlPanel()) !== null;
    this.player.enterFromDoor(
      { ...arrival, front: blocked ? doorwayOf(arrival) : walkInEnd(arrival) },
      // Asked again at the end of the walk: somebody may block the door meanwhile.
      bounce ? hooks : { ...hooks, onInside: () => this.putInside(arrival) },
      true,
      this.arrivalWalkIn(arrival.id) ?? undefined,
    );
  }

  /** The room's control panel, the way into EDIT ROOM. */
  private static controlPanel(): DeviceTarget | undefined {
    return DEVICES.find((d) => d.kind === "roomTerminal");
  }

  /** 🚪 Put the player who came in by a blocked door in front of the room's
   *  control panel, facing it (panelSpot.insideBlockedDoor). */
  private putInside(door: DoorTarget): void {
    const panel = World.controlPanel();
    const spot = insideBlockedDoor(door, panel);
    if (!spot) return;
    this.player.beamTo(spot.x, spot.z);
    if (panel) {
      const { x, z } = panel.front;
      this.player.faceToward(x + Math.sin(panel.faceAngle), z + Math.cos(panel.faceAngle));
      this.onFirstPersonArrival?.(panel.faceAngle);
    }
    showHint(
      panel
        ? "That door is blocked by furniture, so you came in at the room's control panel."
        : "That door is blocked by furniture, so you came in where there is room.",
      5000,
    );
  }

  /** 🚪↦ True while the CURRENT transit is a turnstile bounce — the arrival
   *  at the far end must not bounce again (opposing one-way misconfig). */
  private oneWayBounceGuard = false;

  /**
   * Arrival half of the ACCESS-app pass transport (#52, dev phase): no door
   * choreography at all — force-release any live device focus / edit session
   * (a hard scene change, same rule as startMorph and beginTransit), end any
   * in-flight transit on the vestibule (a pass can be used mid door-walk; the
   * interrupted leg must not leave 'cycling' lights or the forced-solid latch
   * behind — post-#51 the vestibule itself belongs to the door PAIRING and
   * survives the beam), and materialize the avatar at the room's default
   * spawn in MANUAL control. The transit curtain covers all of it.
   * FUTURE: retires with the dev phase once passes become map pins + access
   * permissions (see accessBeamTransport in main.ts).
   * NOTE: anything focused here that binds the room doc directly must follow
   * the per-join rebind seam (players/chat/games do) — focus survives to
   * arrival, and on a FAILED beam it survives a full leave+rejoin.
   */
  public completeAccessBeamIn(): void {
    this.dropWhatPlayerDoes();
    // 🧭 A beam-in has no transit history to preserve — zero is the honest
    // station heading (owner decision #4 on the oriented-transit design).
    resetStationBias();
    this.stepOutOfVat();
  }

  /** 🧬 BACK TO MY CLONE VAT for a player who is home already (vatTrip.ts): the
   *  same arrival, in the room they are in, with the view turned as it was. */
  public wakeAtVat(): void {
    this.dropWhatPlayerDoes();
    this.stepOutOfVat();
  }

  /** Any device, edit session or door walk under way ends here. */
  private dropWhatPlayerDoes(): void {
    this.endVatWait();
    deviceFocus.forceRelease();
    roomEdit.forceExit();
    this.endTransitVestibule();
  }

  private stepOutOfVat(): void {
    // 🧬 Owner request: pass arrivals decant from the room's vat when one
    // exists — performRoomSwap awaits the room-state gate before arrive(),
    // so the host's real furniture layout is already synced here. Vat-less
    // rooms keep the legacy mid-room beam.
    if (!this.respawnAtVat()) {
      this.player.beamTo(0, 1.5); // the Player constructor's spawn point
    }
  }

  /**
   * Failure half of the swap: the avatar still stands at the vestibule hold
   * point outside the departure door (the world is never rebuilt on transit).
   * Light the vestibule 'fault', walk back in through the departure door, and
   * end the transit (lights back to 'idle') once the door closes behind the
   * player — the vestibule persists, the door is still paired (#51).
   */
  public failAdapterTransit(departureDoorId: string): void {
    const vestibule = this.pairedVestibules.get(departureDoorId);
    if (vestibule) setVestibuleLightState(vestibule, "fault");
    const door = findDoor(departureDoorId);
    if (!door) {
      this.endTransitVestibule();
      return;
    }
    this.player.enterFromDoor(
      { ...door, front: walkInEnd(door) },
      this._makeArrivalHooks(door, /* endTransitOnClose */ true),
      /* spawnAtThrough */ false, // walk back from where the hold left us
    );
  }

  /**
   * Door hooks for the scripted arrival/return walk-in. Locks are ignored on
   * purpose: the walk-in is the only way back INTO a room — denying it would
   * strand the avatar outside the walls.
   */
  private _makeArrivalHooks(
    door: DoorTarget,
    endTransitOnClose = false,
    bounceOutDoorId?: string,
  ): DoorSequenceHooks {
    const ds = this.dockingSystem;
    return {
      requestOpen: (onOpened) => {
        if (!ds) {
          onOpened();
          return true;
        }
        ds.openDoor(door.id, onOpened);
        return true;
      },
      requestClose: () => {
        ds?.closeDoor(door.id);
        if (endTransitOnClose) this.endTransitVestibule();
        // 🚪↦ Turnstile: the guest is fully inside and the door just shut —
        // now shove them back out through it (a normal walkthrough; OUT-only
        // permits the departure). Deferred a beat so the arrival sequence
        // finishes cleanly before the reverse one starts.
        if (bounceOutDoorId) {
          showHint(
            "⛔ ONE-WAY door — guests may only travel OUT through it. Sending you back…",
            4000,
          );
          this.oneWayBounceGuard = true;
          setTimeout(() => this.requestDoorWalkthrough(bounceOutDoorId), 900);
        }
      },
      onThrough: () => {
        /* arrival leg never re-crosses outward */
      },
    };
  }

  /** Nearest open, REACHABLE (non-wheel-head) stand slot for the item, or null.
   *  "Taken" = a remote avatar within 0.7 m of the slot front. A slot must also
   *  be A*-reachable from the player — otherwise picking it would strand the
   *  avatar short of the table (worse than the legacy single front), so an
   *  unreachable slot is skipped and the caller falls back to the device front. */
  private pickFreeStand(itemId: string): StandSlot | null {
    // Skip any reserved operator slot (roulette wheelHead / craps stickman) —
    // that's the owner's croupier robot's spot, never auto-picked for a walk-up.
    const slots = standsForItem(itemId).filter((s) => !s.role);
    if (slots.length === 0) return null;
    const others = this.getRemoteAvatarSnapshots();
    const me = this.player.getPosition();
    const reachable = this.standReachability();
    const free = slots.filter(
      (s) =>
        !others.some((a) => Math.hypot(a.x - s.front.x, a.z - s.front.z) < 0.7) &&
        reachable(s),
    );
    if (free.length === 0) return null;
    free.sort(
      (a, b) =>
        Math.hypot(a.front.x - me.x, a.front.z - me.z) -
        Math.hypot(b.front.x - me.x, b.front.z - me.z),
    );
    return free[0];
  }

  /** "Can the player walk to this stand?", or already stands at it. Shared by
   *  pickFreeStand and the 🎲 #227 own-end pick at a checkers table. */
  private standReachability(): (s: StandSlot) => boolean {
    const me = this.player.getPosition();
    return (s: StandSlot) =>
      Math.hypot(s.front.x - me.x, s.front.z - me.z) < 0.6 || canWalkTo(me, s.front);
  }

  /**
   * 🎰🤖 #77 Phase B — the owner-robot croupier. Runs every frame:
   *  • ALL clients: post the robot at the first roulette table's wheel-head slot
   *    (or release it), and narrate the synced betting calls over that spot.
   *  • The ELECTED OPERATOR only (canRunCroupier — the room's deed holder): drive
   *    the betting timer for each table and refresh the liveness heartbeat.
   * The robot's walk/pose is local ambience; the game writes are single-writer.
   */
  /**
   * 🤖 #77C: bring the live robot SET in line with the room: the robots of
   * every placed charging-dock (spawned at + returning to THEIR dock), and none
   * in a room without a dock. A patrol-route change (a transit) or a
   * roomless route rebuilds all robots; otherwise it just spawns/disposes the
   * delta, so it is cheap to call on every furniture change (add/remove a dock).
   */
  /** 🤖 Re-run the robot reconcile against the CURRENT furniture — the local
   *  add path (dev-menu spawn) needs this because the doc-echo furniture
   *  reconcile no-ops on a piece that's already been added locally, so a placed
   *  charging-dock would otherwise not spawn its robot. Idempotent + cheap. */
  public refreshRobots(): void {
    this.reconcileRobots(this.computeRobotPatrol());
  }

  /** 🤖 The robot patrol route from the room's CURRENT CONTENTS alone — never
   *  the theme (no room types: a mechanic may not key off the visual setting).
   *  A pool in the room runs the pool route (pool PRESENCE, like
   *  refreshOutdoorFloor); a casino GAME TABLE (roulette/craps) runs the casino
   *  aisle route; anything else keeps the lobby promenade. Recomputed on every
   *  reconcile — dropping a pool or a table into a room re-routes its robots
   *  live, with no re-entry and no theme stamp required. */
  private computeRobotPatrol(): Array<[number, number]> {
    const hasPool = FURNITURE.some(
      (i) => isPoolKind(i.kind),
    );
    // 🎰 A room is a casino because it HOLDS casino tables — the content-driven
    // rule the whole PR asserts. Theme is visual only, so it must not pick the
    // route; the placed roulette/craps table does.
    const hasCasinoTable = FURNITURE.some(
      (i) => i.kind === "roulette-table" || i.kind === "craps-table",
    );
    return this.patrolFor(hasPool ? POOL_PATROL : hasCasinoTable ? CASINO_PATROL : LOBBY_PATROL);
  }

  /** 📐 `route`, drawn for a 12 m room, over this room's floor. The same list
   *  each time, so that reconcileRobots knows an unchanged route. */
  private patrolFor(route: Array<[number, number]>): Array<[number, number]> {
    const { halfX, halfZ } = roomHalfExtents();
    const fitted = this.fittedPatrol;
    if (fitted?.route === route && fitted.halfX === halfX && fitted.halfZ === halfZ) return fitted.over;
    const over = route.map(([x, z]): [number, number] => [(x * halfX) / 6, (z * halfZ) / 6]);
    this.fittedPatrol = { route, halfX, halfZ, over };
    return over;
  }
  private fittedPatrol: (RoomHalf & Record<"route" | "over", Array<[number, number]>>) | null = null;

  private reconcileRobots(waiterPatrol: Array<[number, number]> | null): void {
    if (this.robotsPatrol !== waiterPatrol) {
      for (const bot of this.robots.values()) bot.dispose();
      this.robots.clear();
      this.clearSites();
      this.pilotSpeech.clear(); // 🚀 fresh robots, fresh announcements
      this.minersSaid.clear();
      this.robotsPatrol = waiterPatrol;
      // 🔇 Fresh room: hold every robot line for the first second (owner
      // request — no greeting barked mid-load/entry; the class opens its
      // mouth only once you're actually standing in the room).
      this.robotQuietUntil = performance.now() + 1000;
    }
    if (!waiterPatrol) {
      for (const bot of this.robots.values()) bot.dispose();
      this.robots.clear();
      this.clearSites();
      return;
    }
    const docks = FURNITURE.filter((i) => i.kind === "charging-dock");
    // 🤖 Robots come ONLY from placed charging-docks (owner request): the one
    // that came with each, and 🔌 those that share it (robotDoc.ts). NONE when
    // the room has no dock.
    // 🔧 One that is being built still is a site beside the line (reconcileSites).
    const all = robotsAt(docks.map((d) => d.id));
    const at = new Map([...all].map(([dock, robots]) => [dock, robots.filter((id) => !isBeingBuilt(id))]));
    const wanted = new Set([...at.values()].flat());
    // Dispose robots that are gone, or whose dock is.
    for (const [key, bot] of [...this.robots]) {
      if (!wanted.has(key)) {
        bot.dispose();
        this.robots.delete(key);
      }
    }
    this.dockLines.set(docks.map((d) => ({ id: d.id, x: d.pos.x, z: d.pos.z, rot: d.rot })), at);
    const floor = dockFloor();
    this.dockLines.layOut(floor, this.robots);
    // Spawn missing robots, each at its place in line at its dock: a moved or
    // turned dock has them walk over. A robot that changed docks walks too.
    const ready: string[] = [];
    for (const key of wanted) {
      if (this.robots.has(key)) continue;
      const site = this.robotSites.get(key);
      if (site) {
        // 🔧 One that was built before our eyes walks over from there.
        this.robots.set(key, site.finish());
        this.robotSites.delete(key);
        ready.push(key);
        continue;
      }
      this.dockLines.begin(key);
      const berth = this.dockLines.berthOf(key)!;
      this.robots.set(key, new PoolWaiter(this.scene, waiterPatrol, berth));
    }
    for (const dock of docks) {
      for (const [nth, key] of at.get(dock.id)!.entries()) this.robots.get(key)!.setHome(dock.pos.x, dock.pos.z, nth);
    }
    this.dockLines.step(this.robots);
    this.applyRobotRoutines();
    this.reconcileSites(docks, all, waiterPatrol, floor);
    for (const key of ready) {
      const { x, z } = this.robots.get(key)!.getPosition();
      this.robotSay(`robotsay:${key}`, readRobotConfig(key) ? "Ready. Off to work." : "Ready. What can I do for you?", x, z);
    }
  }

  /** 🔧 The robot that each dock is putting together, by its name: the one that it began on first. */
  private robotSites = new Map<string, RobotSite>();

  private reconcileSites(docks: readonly FurnitureItem[], at: ReadonlyMap<string, readonly string[]>, patrol: Array<[number, number]>, floor: LineFloor): void {
    const on = new Set<string>();
    for (const { id, pos: { x, z }, rot } of docks) {
      const robots = at.get(id)!;
      const [first] = robots.flatMap((key) => {
        const made = madeOf(key);
        // (📈 One that came out broken stays in there, unless there is another to be built.)
        const broken = made !== null && isBroken(made);
        return made && (!made.done || broken) ? [{ key, broken, when: { begins: made.at, ready: readyAt(made) } }] : [];
      }).sort((a, b) => Number(a.broken) - Number(b.broken) || a.when.begins - b.when.begins);
      if (!first) continue;
      const spot = siteSpot({ id, x, z, rot }, robots.length, SITE_HALF, floor);
      if (!spot) continue;
      on.add(first.key);
      const old = this.robotSites.get(first.key);
      if (old && Math.hypot(old.at.x - spot.x, old.at.z - spot.z) < 0.01) {
        old.when = first.when;
        if (first.broken && !old.isBroken) this.robotSay(`robotsay:${first.key}`, "Bzzt. Something in me came loose.", spot.x, spot.z);
        old.isBroken = first.broken;
        continue;
      }
      old?.dispose();
      const way = lineWay(rot);
      const site = new RobotSite(this.scene, new PoolWaiter(this.scene, patrol, spot), spot, Math.atan2(way.x, way.z), { x, z }, first.when);
      site.isBroken = first.broken;
      this.robotSites.set(first.key, site);
    }
    for (const [key, site] of [...this.robotSites]) {
      if (on.has(key)) continue;
      site.dispose();
      this.robotSites.delete(key);
    }
  }

  private clearSites(): void {
    for (const site of this.robotSites.values()) site.dispose();
    this.robotSites.clear();
  }

  /** 🤖💬 THE robot-speech seam: overhead bubble + speaker voice, together.
   *  Every robot line (script 'say', small talk, serve lines, croupier beats)
   *  must go through here so no source can get bubble-without-voice. */
  private robotSay(anchorId: string, text: string, x: number, z: number): boolean {
    // No one in the room (welcome overlay / exterior view) ⇒ no lines at all;
    // then hold through the 1 s entry quiet window.
    if (!this.hadActivePlayer) return false;
    if (performance.now() < this.robotQuietUntil) return false; // entry quiet window
    spawnFixedBubble(anchorId, text, x, z, ROBOT_BUBBLE_Y);
    speakRobotLine(text, x, z);
    return true;
  }

  /** 🚀 How often (s) the Ship pilot robots re-read the timetable. */
  private static readonly PILOT_TICK_SECS = 0.5;
  /** 🚀 How far inside the berth door the captain stands to announce. */
  private static readonly PILOT_DOOR_STANDOFF = 1.8;
  /** 🚀 How far to the side of the helm's stand the captain stands. */
  private static readonly PILOT_HELM_SIDESTEP = 0.8;

  /**
   * 🚀 The robot captain (robot pilot routes, design §2a; shipPilot.ts).
   * Every 'pilot' robot is pointed at its post: the running route's captain
   * (route.robotDockId) goes to the helm or the berth door as the ship's
   * timetable says (shipPilot.pilotPost); any other pilot robot waits on its
   * dock. The captain's announcements (shipPilot.pilotLine) go through
   * robotSay like every robot line, and are marked said only once
   * delivered. A parked captain stays on its dock and says nothing (the
   * ferry keeps its timetable). Local to this game, never synced.
   */
  private updateShipPilots(): void {
    let any = false;
    for (const key of this.robots.keys()) {
      if (readRobotConfig(key)?.routine === "pilot") {
        any = true;
        break;
      }
    }
    if (!any) {
      this.pilotSpeech.clear();
      return;
    }
    const now = Date.now();
    // The route's end is still read (and said from the berth door) for a
    // while once STOP or the fuel has finished the route.
    let view: ReturnType<typeof readPilotView> = null;
    try {
      view = readPilotView(now);
    } catch (err) {
      console.warn("[pilot] timetable read failed:", err);
    }
    for (const [key, bot] of this.robots) {
      const cfg = readRobotConfig(key);
      if (cfg?.routine !== "pilot") {
        bot.setPilotPost(null);
        this.pilotSpeech.delete(key);
        continue;
      }
      const captain = view && view.route.robotDockId === key ? view : null;
      // A parked pilot's post is its dock (PoolWaiter.update also parks it
      // before the pilot branch), so none is handed over.
      const post = cfg.parked === true ? null : pilotPost(captain?.f ?? null, now);
      const door = captain ? this.pilotDoorPost(captain.route.shipPort) : null;
      bot.setPilotPost(
        post === "helm" ? (this.pilotHelmPost() ?? door) : post === "door" ? door : null,
      );
      if (!captain || cfg.parked === true) continue;
      const mem = this.pilotSpeech.get(key) ?? null;
      const line = pilotLine(captain, mem);
      if (!line) continue;
      const p = bot.getPosition();
      if (this.robotSay(`robotsay:${key}`, line.text, p.x, p.z)) {
        this.pilotSpeech.set(key, pilotSpeechAfter(captain, mem, line));
      }
    }
  }

  /** 🚀 The captain's helm post: beside the first helm console's device
   *  stand (a step to its side, so a player can still walk up and use the
   *  helm), facing the console. */
  private pilotHelmPost(): { x: number; z: number; faceAngle: number } | null {
    const helm = FURNITURE.find((i) => FURNITURE_DEFS[i.kind]?.functions?.includes("helm"));
    const d = helm ? findDevice(helm.id) : null;
    if (!d) return null;
    const side = World.PILOT_HELM_SIDESTEP;
    const want = {
      x: d.front.x + Math.cos(d.faceAngle) * side,
      z: d.front.z - Math.sin(d.faceAngle) * side,
    };
    const cell = nearestWalkableCell(want.x, want.z, 2) ?? d.front;
    return { x: cell.x, z: cell.z, faceAngle: d.faceAngle };
  }

  /** 🚀 The captain's berth-door post: just inside the route's dock-port
   *  door (toward the room's middle, on walkable floor), facing the door. */
  private pilotDoorPost(doorId: string): RobotPost | null {
    const g = this.dockingSystem?.getDoorGroups().get(doorId);
    if (!g) return null;
    const dx = g.position.x;
    const dz = g.position.z;
    const len = Math.hypot(dx, dz);
    const k = len > 0.01 ? Math.max(0, len - World.PILOT_DOOR_STANDOFF) / len : 0;
    const want = { x: dx * k, z: dz * k };
    const cell = nearestWalkableCell(want.x, want.z, 3) ?? want;
    return { x: cell.x, z: cell.z, faceAngle: Math.atan2(dx - cell.x, dz - cell.z) };
  }

  /** 🏗️ How far apart robots on the same job stand at its door. */
  private static readonly WORK_SPACING = 0.9;

  /**
   * 🏗️ The construction robots and what they are at (moduleBuild.ts), twice a
   * second. A robot at work stands inside the door of its module, or at the
   * end whose cap is off, or by the wall with its work outside, side by side
   * with its crew, and runs a welding arm outside, or round the vat that goes
   * up in the room; the others wait on their docks. One of them says which
   * step begins, what has run out, and what is done. Local to this game, like
   * all the robots' walking: main.ts keeps the records.
   */
  private updateModuleBuilds(): void {
    const { builds, robots } = this.refreshBuilds();
    this.dockingSystem?.syncBuilds();
    for (const [key, bot] of this.robots) {
      const build = builds.find((b) => b.crew.includes(key));
      bot.setWorkPost(build ? this.postOn(build, build.crew.indexOf(key)) : null);
    }
    const on = builds.find((b) => b.state === "working") ?? builds.find((b) => b.state === "materials");
    const speaker = on?.crew[0] ?? robots[0];
    const say = (text: string): boolean => {
      const p = this.robots.get(speaker)?.getPosition();
      return !!p && this.robotSay(`robotsay:${speaker}`, text, p.x, p.z);
    };
    const line = on ? buildAnnouncement(on, this.buildSaid) : null;
    if (line && say(line.text)) this.buildSaid = line.said;
    for (const [doorId, { record }] of this.buildsKnown) {
      if (this.builds.has(doorId)) continue;
      const joined = this.dockingSystem?.getDockingState(doorId);
      if (record.kind === "apart") {
        if (isDismantled(record.roomId)) say(`✅ ${record.name} is off the station. What it was built of is in this room.`);
      } else if (joined?.pairedSuccessfully && joined.connectedRoomAddress === record.pairing.connectedRoomAddress) {
        say(`✅ ${record.name} is built. Its door is open.`);
      }
    }
    this.buildsKnown = this.builds;
    // 🛢️☀️ They are up once the hull has them, and off once it hasn't.
    const onHull = new Map(builds.filter(isHullBuild).map(({ record }) => [jobIdOf(record), record]));
    const there = readFittings();
    for (const [id, record] of this.outsideKnown) {
      if (onHull.has(id) || record.roomId !== World.activeRoomId()) continue;
      if (there.some(({ job }) => job === id)) say(`✅ ${record.name}: built, and ${record.kind === "tanks" ? "open for fuel" : "turned to the light"}.`);
      else if (!goesUp(record) && !fittingsOn(record).some((f) => there.some(({ side, job }) => side === f.side && job === f.job))) say(`✅ ${record.name}: off the hull. What they were built of is in this room.`);
    }
    this.outsideKnown = onHull;
    // 🧬 So is a vat, once it stands where it was built.
    const vat = this.vatKnown;
    if (vat && !this.vatJob && vat.roomId === World.activeRoomId() && FURNITURE.some(({ id }) => id === vatOf(vat))) {
      say(`✅ The ${vat.quad ? "quad" : "clone"} vat is built. Click it for what its first clone needs.`);
    }
    this.vatKnown = this.vatJob?.record ?? null;
    // ↔️ Said until it is heard: a room of a new size has its robots quiet.
    const changed = this.lengthKnown;
    if (this.lengthJob) this.lengthKnown = this.lengthJob.record;
    else if (changed) {
      const { cols, rows } = readRoomDims();
      const done = changed.roomId === World.activeRoomId() && changed.to.cols === cols && changed.to.rows === rows;
      if (!done || !speaker || say(`✅ ${changed.name} is ${Math.max(cols, rows) * TILE_SIZE} m long now.`)) this.lengthKnown = null;
    }
  }

  /** ⛏️ The mining robots (robotDigDoc.ts), twice a second: whose drone is out
   *  among the rocks, and what is in each hopper. They say what they are at as
   *  that changes, one at a time, and only once what several come to together.
   *  Local to this game. */
  private updateMiners(): void {
    let told: string | null = null;
    for (const [key, bot] of this.robots) {
      const digger = diggerAt(key);
      bot.setMining(digger?.doing === "digging", digger?.ore ?? noOre());
      const was = this.minersSaid.get(key);
      if (!digger || digger.doing === was) continue;
      const line = minerLine(was, digger.doing, digger.robot.ore, digger.site);
      if (line && line !== told) {
        const p = bot.getPosition();
        if (told || !this.robotSay(`robotsay:${key}`, line, p.x, p.z)) continue; // the next time round
        told = line;
      }
      this.minersSaid.set(key, digger.doing);
    }
  }

  /** 📦 The loader robots (loaderHere.ts), twice a second: each walks between the gate that has the
   *  ferry and the rack that a crate stood in, or stands in by now. Local to this game, like all the
   *  robots' walking: the crates move without it. */
  private updateLoaders(): void {
    const loaders = [...this.robots.keys()].filter((key) => readRobotConfig(key)?.routine === "load" && !readRobotConfig(key)?.parked).sort();
    if (loaders.length === 0 && this.loaderWalks.size === 0) return;
    for (const [doorId, door] of readPhysicalDoors()) if (door.paired) this.shipDoors.set(roomOf(door.connectedRoomAddress), doorId);
    const postOf = (robot: string): RobotPost | null => {
      const walk = this.loaderWalks.get(robot);
      if (!walk) return null;
      const post = goesToGate(walk) ? this.pilotDoorPost(this.shipDoors.get(walk.errand.ship) ?? "") : this.rackPost(walk.errand);
      return post && this.workPost(post, loaders.indexOf(robot));
    };
    const arrived = new Set(loaders.filter((robot) => this.robots.get(robot)!.isAtLoadPost() || !postOf(robot)));
    this.loaderWalks = nextWalks(this.loaderWalks, loaders, errands([...this.shipDoors.keys()], Date.now()), arrived, Date.now());
    for (const [robot, bot] of this.robots) bot.setLoading(postOf(robot), this.loaderWalks.get(robot)?.leg === "with");
  }

  /** 📦 Before the rack that a loader robot goes to, or by where a crate stood on the floor. */
  private rackPost({ rack, spot }: Errand): RobotPost | null {
    const at = rack ?? (spot ? undefined : FURNITURE.find(({ kind }) => kind === RACK)?.id);
    const device = at === undefined ? null : findDevice(at);
    if (device) return { ...device.front, faceAngle: device.faceAngle };
    const cell = spot && nearestWalkableCell(spot.x, spot.z, 2);
    return cell ? { x: cell.x, z: cell.z, faceAngle: Math.atan2(spot.x - cell.x, spot.z - cell.z) } : null;
  }

  /** 📦 What a loader robot has to work with here, for its console. */
  private loadsHere(): Omit<LoaderConsole, "parked"> {
    const [gates, racks] = [readDockGates(), FURNITURE.filter(({ kind }) => kind === RACK)];
    const auto = (readAutoFerryGates() ?? []).flatMap(({ policy: { gate } }) => gate ?? []);
    const names = new Map(readDepartureFerries().map(({ shipRoomId, name }) => [shipRoomId, name]));
    const ferries = [...readPhysicalDoors()].flatMap(([doorId, door]) => {
      const ship = door.paired ? roomOf(door.connectedRoomAddress) : "";
      return names.has(ship) ? [{ name: names.get(ship)!, gate: gates[doorId], load: loadOfFerry(ship) }] : [];
    });
    return { gates: auto.sort((a, b) => a - b), docks: Object.keys(gates).length, racks: racks.length, out: racks.filter(({ id }) => isMarkedOut(id)).length, ferries };
  }

  /** 🏗️ Read what the robots are at, and put up or take down the drawings of
   *  it: twice a second, and at once when a record changes (main.ts). */
  public refreshBuilds(): ReturnType<typeof readRoomBuilds> {
    const room = readRoomBuilds();
    // 🔧 A module let go of meanwhile is whole again (docking.ts endBuilds
    // drops its job), and one nobody has begun on is drawn like any other.
    const atDoors = room.builds.filter(isDoorBuild).filter(({ record }) => record.kind === "new" || stillJoined(record));
    this.builds = new Map(atDoors.map((b) => [b.record.doorId, b]));
    this.openedUp = new Set(atDoors.flatMap(({ record, progress }) => (record.kind === "apart" && progress.whole > 0 ? [record.roomId] : [])));
    this.buildRobots = room.robots.length;
    const drawn = new Set<string>();
    for (const [doorId, { record: { kind, roomId, dims, pairing, steps } }] of this.builds) {
      if (!physicalDoorPoseOrNull(doorId)) continue; // its door is not laid out (yet)
      if (kind === "apart" && !this.openedUp.has(roomId)) continue;
      drawn.add(doorId);
      const birth = { wall: pairing.farWall ?? "y-", lateral: pairing.farLateral ?? 0 };
      const at = moduleOnDoor(doorId, pairing, dims);
      const { cupola: cupolas = [], ...on } = (kind === "apart" && readAtlas()[roomId]) || {};
      const outside = fittingsOf(on);
      const key = JSON.stringify([roomId, birth, at, cupolas, outside]);
      const old = this.buildSites.get(doorId);
      if (old?.key === key) continue;
      old?.view.dispose();
      const half = moduleHalves(dims);
      const site = moduleSite(half, birth, cupolas, outside);
      const view = new ModuleBuildView(site);
      view.place(at);
      World.noteBaseOpacity(view.group);
      this.platformGroup.add(view.group);
      this.buildSites.set(doorId, {
        view,
        key,
        roomId,
        pieces: kind === "new" ? fitPieces(site.parts, steps) : null,
        footprint: poseFootprint(at, half),
        opacity: old?.opacity ?? this.shellOpacity.get(roomId) ?? 0,
      });
    }
    for (const [doorId, site] of this.buildSites) {
      if (drawn.has(doorId)) continue;
      // Joined to its door, it is a neighbour from now on, and as solid.
      this.shellOpacity.set(site.roomId, site.opacity);
      site.view.dispose();
      this.buildSites.delete(doorId);
    }
    this.lengthJob = room.builds.find(isLengthBuild) ?? null;
    this.vatJob = room.builds.find(isVatBuild) ?? null;
    showVatSite(this.vatJob?.record.quad ? null : this.vatJob);
    showQuadVatSite(this.vatJob?.record.quad ? this.vatJob : null);
    showBenches(room.builds.filter(isMakeBuild));
    this.refreshLengthSite();
    this.refreshOutside(room.builds.filter(isHullBuild));
    this.refreshUnderside();
    return room;
  }

  /** 🛢️☀️ Put up the drawings of what is on the outside of this module, or
   *  take them down. */
  private refreshOutside(jobs: ReadonlyArray<ModuleBuild<HullBuild>>): void {
    const half = roomHalfExtents();
    const profile = computeOctagonProfile(half);
    const cupolas = roomCupolas().map(({ wall }) => wall);
    const gone = new Set(this.outside.keys());
    const draw = (id: string, fittings: readonly HullFitting[], job: ModuleBuild<HullBuild> | null): void => {
      gone.delete(id);
      const key = JSON.stringify([half, cupolas, fittings]);
      const old = this.outside.get(id);
      if (old?.key === key) {
        old.job = job;
        return;
      }
      old?.view.dispose();
      const work = job && new ModuleBuildView(hullSite(half, cupolas, fittings));
      work?.place({ x: 0, z: 0, rotY: 0 });
      const view = work ?? fittingAlone(half, cupolas, fittings[0]);
      World.noteBaseOpacity(view.group);
      this.platformGroup.add(view.group);
      const plans = fittings.flatMap((f) => bodiesOf(profile, f).map((body) => planOf(body)!));
      this.outside.set(id, {
        view, work, job, key, opacity: old?.opacity ?? -1,
        byWall: fittings.every(({ side }) => side.startsWith("wall")) ? plans.map(({ x0, x1, z0, z1 }) => boxCorners(x0, x1, z0, z1)) : null,
      });
    };
    for (const f of fittingsStanding()) draw(f.side, [f], null);
    for (const job of jobs) draw(jobIdOf(job.record), inHand(job.record), job);
    for (const id of gone) {
      this.outside.get(id)!.view.dispose();
      this.outside.delete(id);
    }
  }

  /**
   * 🛢️☀️ The tanks and panels outside this module, each frame. Out of its
   * windows there are all of them to be seen; from outside the station those in
   * hand, the rest being the hull's there (exteriorView.ts). The room view has
   * no hull for them to be on: in it they show while they are looked at on a
   * door's panel, and otherwise only behind the room, those outside its wall.
   */
  private updateOutside(deltaTime: number, zoomLevel: number, cam: CamDir, room: RoomHalf): void {
    if (this.outside.size === 0) return;
    const watched = this.dockingSystem?.outsideWatched() === true;
    for (const drawing of this.outside.values()) {
      const { view, work, job, byWall } = drawing;
      const behind = !!byWall && byWall.every((plan) => !blocksRoomView(plan, room, cam));
      const seen = zoomLevel === 1 || (zoomLevel === 2 ? watched || behind : zoomLevel === 3 && !!job);
      if (this.isMorphing || (!seen && zoomLevel !== 2)) view.group.visible = false;
      else if (this.fadeSite(drawing, seen ? 1 : 0, deltaTime, zoomLevel) && work && job) this.drawWork(work, job, deltaTime);
    }
  }

  /** ↔️ Put up the drawing of this module's end cap coming off, or take it
   *  down: the cap has everything with it that hangs on that end. */
  private refreshLengthSite(): void {
    const job = this.lengthJob?.progress.whole ? this.lengthJob.record : null;
    const hull = job && ownModule();
    const gear = job ? exteriorItems().filter(({ rot }) => ROT_WALL[rot] === job.end) : [];
    const doors = job ? DOORS.map(({ id }) => id).filter((id) => this.wallOfDoor(id) === job.end) : [];
    const ports = doors.filter((id) => readDoorPolicy(id).adapter);
    const key = job && JSON.stringify([jobIdOf(job), hull, gear.map(({ id, kind, pos, rot }) => [id, kind, pos, rot]), ports]);
    const old = this.lengthSite;
    if ((old?.key ?? null) === key) return;
    if (old) {
      old.view.dispose();
      for (const id of old.gear) this.showGear(id, true);
      this.showInsides(old.doors, true);
      this.lengthSite = null;
    }
    if (!job || !hull || !key) return;
    const stubs = ports.map((id) => buildDockPortStub(id));
    for (const stub of stubs) setVestibuleOpacity(stub, 1);
    const view = new LengthView(job, hull, [...gear.map(mountedGroup), ...stubs]);
    World.noteBaseOpacity(view.group);
    this.platformGroup.add(view.group);
    if (view.mark) this.platformGroup.add(view.mark);
    this.lengthSite = { view, key, footprint: view.footprint, opacity: old?.opacity ?? 1, gear: gear.map(({ id }) => id), doors: new Set(doors) };
  }

  private showGear(id: string, shown: boolean): void {
    const group = this.furnitureGroups.get(id);
    if (group) group.visible = shown;
  }

  /** ↔️ From outside, everything in this module that its hull hides as a rule:
   *  the lines on the floor and the dust over it, robots, visitors, and the
   *  doors of the end that is off. */
  private showInsides(doors: ReadonlySet<string>, shown: boolean): void {
    for (const m of [this.platformGrid?.material as THREE.Material | undefined, this.particleMat]) if (m) m.visible = shown;
    for (const bot of this.robots.values()) bot.group.visible = shown;
    for (const site of this.robotSites.values()) site.visible = shown;
    if (!shown) for (const { rig } of this.remotePlayers.values()) rig.masterGroup.visible = false; // shown again each frame
    for (const [id, group] of this.dockingSystem?.getDoorGroups() ?? []) if (doors.has(id)) group.visible = shown;
  }

  /** ↔️ What the station view leaves out of this module's own hull: the end
   *  cap, and how much of the barrel by it has to go too. */
  public endCapOff(): { end: DoorWall; less: number } | null {
    if (!this.lengthSite || !this.lengthJob) return null;
    const { record } = this.lengthJob;
    return { end: record.end, less: Math.max(0, -metresLonger(record.dims, record.to)) };
  }

  /**
   * 🏗️ Fade what the robots are at outside for the view, and say if it can be
   * seen. In the iso room view it gives way like a finished neighbour where it
   * stands between the camera and the room, except while `watched` at a door
   * panel (a door's tube does the same).
   */
  private showSite(
    site: { view: { group: THREE.Object3D }; footprint: XZPoint[]; opacity: number }, watched: boolean,
    deltaTime: number, zoomLevel: number, revealing: boolean, cam: CamDir, room: RoomHalf,
  ): boolean {
    const { group } = site.view;
    if (zoomLevel >= 4 || this.isMorphing || this.hullEditView) {
      group.visible = false;
      return false;
    }
    const target = zoomLevel === 2
      ? isoModuleTarget({ blocks: blocksRoomView(site.footprint, room, cam), revealing: revealing || watched })
      : 1;
    return this.fadeSite(site, target, deltaTime, zoomLevel);
  }

  /** 🏗️ Bring what is drawn outside closer to being as solid as `target`, and
   *  say if it can be seen. At once in another view, and as it is first drawn. */
  private fadeSite(site: { view: { group: THREE.Object3D }; opacity: number }, target: number, deltaTime: number, zoomLevel: number): boolean {
    const { group } = site.view;
    const rate = zoomLevel === 2 && target < site.opacity ? World.ISO_FADE_OUT_RATE : 6;
    const next = zoomLevel !== this.surroundLastZoom || site.opacity < 0
      ? target
      : site.opacity + (target - site.opacity) * Math.min(1, rate * deltaTime);
    site.opacity = Math.abs(next - target) < 0.005 ? target : next;
    if (group.userData.opacity !== site.opacity) World.setShellOpacity(group, site.opacity);
    group.visible = site.opacity > 0.005;
    return group.visible;
  }

  /** ↔️ This module getting longer or shorter, each frame. */
  private updateLengthSite(deltaTime: number, zoomLevel: number, revealing: boolean, cam: CamDir, room: RoomHalf): void {
    const site = this.lengthSite;
    const job = this.lengthJob;
    if (!site || !job) return;
    const { view } = site;
    const inside = zoomLevel <= 2;
    for (const id of site.gear) this.showGear(id, this.hullEditView);
    this.showInsides(site.doors, inside);
    const watched = !!this.dockingSystem?.openPaneDoor();
    const seen = this.showSite(site, watched, deltaTime, zoomLevel, revealing, cam, room);
    if (view.mark) view.mark.visible = inside && !this.isMorphing && !this.hullEditView;
    if (!seen) return;
    const { step, part, whole } = job.progress;
    const steps = job.record.steps.length === LENGTH_STEPS ? step + part : whole * LENGTH_STEPS;
    const working = job.state === "working";
    view.update(deltaTime, steps, working ? job.crew.length : this.idleArms(), working, inside);
  }

  /** 🏗️ Robots with nothing to put up wait at their arms, unless there is work
   *  at another place. */
  private idleArms(): number {
    const jobs = [this.lengthJob, this.vatJob, ...this.builds.values(), ...[...this.outside.values()].map(({ job }) => job)];
    return jobs.some((b) => b?.state === "working") ? 0 : this.buildRobots;
  }

  /** 🏗️ Draw a job with four steps as far as its robots are, one that takes
   *  something off the other way round. */
  private drawWork(view: ModuleBuildView, build: ModuleBuild<DoorBuild | HullBuild>, deltaTime: number): void {
    const { record } = build;
    const down = onHull(record) ? !goesUp(record) : record.kind === "apart";
    const working = build.state === "working";
    const done = stepsDone(build);
    view.update(deltaTime, down ? 4 - done : done, working ? build.crew.length : this.idleArms(), working);
  }

  /** 🏗️ The modules going up or coming down outside, each frame: seen from the
   *  room, out of a window and from outside the station. */
  private updateBuildSites(deltaTime: number, zoomLevel: number, revealing: boolean, cam: CamDir, room: RoomHalf): void {
    if (this.buildSites.size === 0) return;
    const watched = this.dockingSystem?.openPaneDoor() ?? null;
    for (const [doorId, site] of this.buildSites) {
      const build = this.builds.get(doorId);
      if (!this.showSite(site, watched === doorId, deltaTime, zoomLevel, revealing, cam, room) || !build) continue;
      // 🧑‍🏭 What players fitted by hand outside is on, whatever the robots are at.
      if (site.pieces && build.record.fitted?.length) {
        const working = build.state === "working";
        site.view.updateFitted(deltaTime, unitsAt(build), site.pieces, working ? build.crew.length : this.idleArms(), working);
      } else this.drawWork(site.view, build, deltaTime);
    }
  }

  /** 🔧 The modules drawn coming apart here, which the station view then
   *  leaves out (exteriorView.ts). */
  public modulesOpenedUp(): ReadonlySet<string> {
    return this.openedUp;
  }

  /** ↔️ Inside the end of this module whose cap is off, facing it; short of
   *  what a module getting shorter is to lose. */
  private endPost(job: LengthBuild): RobotPost {
    const { halfX, halfZ } = roomHalfExtents();
    const sign = job.end[1] === "+" ? 1 : -1;
    const lying = job.end[0] === "x";
    const out = sign * ((lying ? halfX : halfZ) + Math.min(0, metresLonger(job.dims, job.to)) - World.PILOT_DOOR_STANDOFF);
    const want = lying ? { x: out, z: 0 } : { x: 0, z: out };
    const faceAngle = lying ? (sign * Math.PI) / 2 : sign > 0 ? 0 : Math.PI;
    return { ...(nearestWalkableCell(want.x, want.z, 3) ?? want), faceAngle };
  }

  /** 🛢️☀️ Where the `slot`th robot at work on these outside stands: inside by the
   *  long wall next to them, turn about where they are on both sides, and a
   *  little off its middle, where a door often is. For the roof and the
   *  underside alone, in the middle of the room. */
  private outsidePost(fittings: readonly HullFitting[], slot: number): RobotPost {
    const { narrowAxis, narrowHalf, longHalf } = computeOctagonProfile(roomHalfExtents());
    const walls = ([-1, 1] as const).filter((sign) => fittings.some(({ side }) => side.endsWith(sign < 0 ? "neg" : "pos")));
    const way = walls[slot % walls.length] ?? 0;
    const [out, along] = [way * (narrowHalf - World.PILOT_DOOR_STANDOFF), way && longHalf / 2];
    const want = narrowAxis === "x" ? { x: out, z: along } : { x: along, z: out };
    const faceAngle = narrowAxis === "x" ? (way * Math.PI) / 2 : way < 0 ? Math.PI : 0;
    return this.workPost({ ...(nearestWalkableCell(want.x, want.z, 3) ?? want), faceAngle }, Math.floor(slot / Math.max(1, walls.length)));
  }

  /** 🧬 And round a clone vat that goes up in the room: one at each side of it
   *  that has the floor for that, the first at its front. */
  private vatPost({ site }: VatBuild, slot: number): RobotPost | null {
    return this.postRound(site, slot, (wide, deep) => [[0, deep], [wide, 0], [-wide, 0], [0, -deep]]);
  }

  /** 🛠️ And at a bench that something is made at: at its ends, or behind it, as its front is for
   *  whoever makes it. */
  private benchPost({ bench }: MakeBuild, slot: number): RobotPost | null {
    return this.postRound(bench, slot, (wide, deep) => [[wide, 0], [-wide, 0], [0, deep], [0, -deep]]);
  }

  /** At the sides of a piece that have the floor for that, in this order. */
  private postRound(piece: string, slot: number, order: (wide: number, deep: number) => ReadonlyArray<readonly [x: number, z: number]>): RobotPost | null {
    const item = FURNITURE.find(({ id }) => id === piece);
    const size = item && FURNITURE_DEFS[item.kind].footprint;
    if (!item || !size) return null;
    const { pos, rot } = item;
    const [wide, deep] = [size.w / 2 + World.PILOT_HELM_SIDESTEP, size.d / 2 + World.PILOT_HELM_SIDESTEP];
    const sides = order(wide, deep).flatMap(([x, z]) => {
      const by = rotXZ(x, z, rot);
      const cell = nearestWalkableCell(pos.x + by.x, pos.z + by.z, 1);
      return cell ? [{ x: cell.x, z: cell.z, faceAngle: Math.atan2(pos.x - cell.x, pos.z - cell.z) }] : [];
    });
    return sides.length > 0 ? this.workPost(sides[slot % sides.length], Math.floor(slot / sides.length)) : null;
  }

  /** 🛠️ What a player needs at a bench (benchUI.ts). */
  private atBench(itemId: string, kind: BenchKind): BenchUIDeps {
    return {
      itemId, kind,
      editsRoom: () => canEditRoom().ok,
      find: (item) => spotNear(this, item, findDevice(itemId)?.front),
      blocked: (job) => this.dockingSystem?.buildBlocker(job) ?? null,
    };
  }

  /** 🏗️ Where the `slot`th robot at work on this stands. */
  private postOn(build: ModuleBuild, slot: number): RobotPost | null {
    if (isHullBuild(build)) return this.outsidePost(inHand(build.record), slot);
    if (isVatBuild(build)) return this.vatPost(build.record, slot);
    if (isMakeBuild(build)) return this.benchPost(build.record, slot);
    const base = isDoorBuild(build) ? this.pilotDoorPost(build.record.doorId) : isLengthBuild(build) ? this.endPost(build.record) : null;
    return base && this.workPost(base, slot);
  }

  /** 🧬 Put this room's robots to building a clone vat or a quad vat, close to the
   *  player and with its front to them where there is room for that. Why they
   *  can't, or null once they are at it. */
  private buildVat(quad: boolean): string | null {
    if (!canEditRoom().ok) return "that takes someone who may change this room";
    const kind = quad ? "quad-vat-site" : "vat-site";
    const id = `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const spot = (quad ? spotForQuad : spotFacingPlayer)(this, { id, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
    if (!spot) return `there is no free place for it in this room, ${quad ? "10 by 2 m of floor where nobody stands and nothing in front of it" : "2 by 2 m of floor"}`;
    return startVat(World.activeRoomId(), id, { x: spot.x, z: spot.z, rot: spot.rot ?? 0 }, quad);
  }

  /** 🏗️ Where the `slot`th robot of a job stands: the first at `base`, inside
   *  the job's door like the captain at the berth or at the end that is open,
   *  the others side by side along the wall. */
  private workPost(base: RobotPost, slot: number): RobotPost {
    if (slot <= 0) return base;
    const step = Math.ceil(slot / 2) * (slot % 2 === 1 ? 1 : -1) * World.WORK_SPACING;
    const want = {
      x: base.x + Math.cos(base.faceAngle) * step,
      z: base.z - Math.sin(base.faceAngle) * step,
    };
    const cell = nearestWalkableCell(want.x, want.z, 2) ?? base;
    return { x: cell.x, z: cell.z, faceAngle: base.faceAngle };
  }

  /** 🤖 #77C s3: push what each robot is set to by its owner to the robot (one
   *  that was never set to anything serves). Cheap; also run on every robotDoc
   *  change so a console edit re-drives behaviour without a reconcile. */
  private applyRobotRoutines(): void {
    for (const [key, bot] of this.robots) {
      const cfg = readRobotConfig(key);
      bot.setRoutine(cfg?.routine ?? "serve");
      bot.setScript(cfg?.script ?? []);
      bot.setParked(cfg?.parked ?? false); // 🤖 STOP/START park override
      // 🤖 #77C s4: a custom-script 'say' step pops a bubble over the bot (one
      // per robot, replaced each line) — local, like the croupier's narration.
      bot.setSayHandler((text, x, z) => this.robotSay(`robotsay:${key}`, text, x, z));
    }
  }

  /** 🏋️🎥 #77 follow-the-coach — the class is staged FOR THE SCREEN (P2P
   *  hangout: the human at the computer follows along). A coaching bot
   *  performs facing the CAMERA like a workout video; a fox that stands in
   *  the 6 m circle is escorted to a side slot of the row, turns to the
   *  camera too, and mirrors the demo in lockstep (the bot supplies the
   *  chibi-scaled pose — getFollowerPose). The pose only applies while
   *  idle, so walking away or sitting down breaks the follow. */
  /** Can the local fox walk to (x, z)? Standing next to it counts. Same test
   *  pickFreeStand applies. */
  private playerCanReach(x: number, z: number): boolean {
    const me = this.player.getPosition();
    return Math.hypot(x - me.x, z - me.z) < 0.6 || canWalkTo(me, { x, z });
  }

  private updateCoachFollow(
    deltaTime: number,
    activePlayer: Player | null,
    firstPerson: boolean,
  ): void {
    // 🎥 "The screen" in the iso room view is the rig's forward on the
    // ground; in FIRST PERSON (#49) the camera is a perspective camera on
    // mouse-look — the player's own eyes — so the class faces the fox.
    const rigYaw = getCameraForwardYaw();
    this.coachEscortCooldown = Math.max(0, this.coachEscortCooldown - deltaTime);
    let workout: WorkoutPose | null = null;
    let inCircle = false;
    for (const bot of this.robots.values()) {
      const bp = bot.getPosition();
      const pp = this.player.mesh.position;
      const stageYaw = firstPerson
        ? Math.atan2(pp.x - bp.x, pp.z - bp.z)
        : rigYaw;
      bot.setStageYaw(bot.isPerforming() ? stageYaw : null);
      if (!activePlayer || !bot.isCoaching()) continue;
      if (Math.hypot(bp.x - pp.x, bp.z - pp.z) > 6) continue; // the 6 m circle
      // 🚪 Door-zone exemption: a fox walking out pauses BESIDE the door
      // while it opens — never escort (or mirror) from there, or the class
      // would kidnap anyone trying to leave the room.
      let nearDoor = false;
      for (const [, g] of this.dockingSystem?.getDoorGroups() ?? []) {
        if (Math.hypot(g.position.x - pp.x, g.position.z - pp.z) < 2.2) {
          nearDoor = true;
          break;
        }
      }
      if (nearDoor) continue;
      inCircle = true;
      if (!activePlayer.isStandingIdle()) continue; // acts only once standing
      // 🚶 Row formation (owner rule): inside the circle the fox stands at
      // the robot's SIDES only — never in front of or behind it. A fox that
      // stops anywhere else is escorted to the nearest walkable side slot
      // (retry on a short cooldown, so a failed path can't spam). With BOTH
      // side slots blocked there is no row to join — no escort, no mirror —
      // rather than letting a fox in front of / behind the coach follow.
      const slots = bot
        .getFollowerSlots()
        .filter((c) => walkable[worldToRow(c.z)]?.[worldToCol(c.x)])
        .map((c) => ({ ...c, d: Math.hypot(c.x - pp.x, c.z - pp.z) }));
      const nearest = slots.length
        ? slots.reduce((a, b) => (a.d <= b.d ? a : b))
        : null;
      if (!nearest) continue;
      if (nearest.d >= 0.6) {
        if (this.coachEscortCooldown <= 0) {
          this.coachEscortCooldown = 2;
          // Walkable ≠ reachable: a slot across a furniture partition would
          // be re-issued forever (navigateTo drops the empty path). Route-
          // check the candidates only here, per escort, never per frame.
          const routed = slots
            .filter((c) => this.playerCanReach(c.x, c.z))
            .sort((a, b) => a.d - b.d);
          if (routed.length) activePlayer.navigateTo(routed[0].x, routed[0].z);
        }
        continue;
      }
      // In the row: face the screen with the coach and mirror its rep.
      activePlayer.faceToward(
        pp.x + Math.sin(stageYaw),
        pp.z + Math.cos(stageYaw),
      );
      workout = bot.getFollowerPose();
      break;
    }
    if (!inCircle) this.coachEscortCooldown = 0; // fresh entry escorts at once
    // Always write the LOCAL player's pose: with no activePlayer (exterior
    // view, morph) `workout` is null and this is what clears a pose captured
    // on the last interior frame — the mesh stays visible out there.
    (activePlayer ?? this.player).setWorkoutPose(workout);
  }

  private updateCroupier(): void {
    // Both banked house games ring an operator slot the robot posts to: the
    // roulette wheel-head and the craps stickman. Drive each by its kind.
    const rouletteTables = FURNITURE.filter((i) => i.kind === "roulette-table");
    const crapsTables = FURNITURE.filter((i) => i.kind === "craps-table");
    const slotMachines = FURNITURE.filter((i) => i.kind === "slot-machine");
    // 🪙 Coin pushers need no robot at the cabinet (the operator runs
    // headless), only the room's elected operator session (below).
    const coinPushers = FURNITURE.filter((i) => i.kind === "coin-pusher");
    const tables = [...rouletteTables, ...crapsTables];
    // 💤 Every page running tables marks the frame, so one waking from a
    // sleep acts on none until its doc has caught up (croupier.ts). 🧮 So
    // too while a computed table removed from the room waits to be compacted
    // (its incarnation ended, its sessions still in the doc), or while any
    // recovery is still owed (computedRecoveryPending): with no table left,
    // unmarked frames would read as asleep a lapse on, and both run only on
    // an awake page — so a deleted ended checkpoint or session would never be
    // put back or given up once the room's last table is gone. 🔒 And while
    // a FAIR ONLY game has put-backs owed or a round in flight
    // (computedFairOnlyPending): its table may be the one taken out, and the
    // pages that put it back and close its round are awake pages. All of it
    // is computedTable's to say (tableFrame), for the specs' frames too.
    if (tableFrame(tables.length)) noteTablesRunning();

    // Auto-drive (the elected operator only): heartbeat + betting timer. Runs
    // FIRST so the operator's own fresh beat marks the table live this frame.
    // Throttle the heartbeat off wall-clock (not a dt accumulator — a single NaN
    // dt would wedge an accumulator forever while tickAutoCroupier kept running).
    const autoCroupier = canRunCroupier();
    // Of the deed holder's open pages, one drives (the table-operator lease).
    if (tables.length && autoCroupier && takeTableTurn()) {
      const now = Date.now();
      const beatNow = now - this.croupierLastBeatAt >= HEARTBEAT_MS;
      if (beatNow) this.croupierLastBeatAt = now;
      for (const t of tables) {
        // 🔀 Tables run computed by default: an owner-run one switches on
        // by itself once the switch may go, unless the house switched it
        // back (autoSwitchComputed).
        autoSwitchComputed(t.id, t.kind === "craps-table" ? "craps" : "roulette", now);
        // 🧮 A computed table has no operator: no heartbeat (so no robot is
        // posted there, nor narrates), and the robot only sweeps an
        // owner-run round an earlier build opened on it (tickAutoCroupier,
        // tickAutoStickman). At craps only a craps name counts (a roulette
        // one there is junk, and the stickman runs on): crapsRunsItself.
        const computed = t.kind === "roulette-table" ? isComputedTable(t.id) : crapsRunsItself(t.id);
        if (beatNow && !computed) beatCroupier(t.id);
        if (t.kind === "craps-table") tickAutoStickman(t.id);
        else tickAutoCroupier(t.id);
      }
    }
    // 🎲 #226: a manual craps turn: the page whose manual ROLL slid the dice
    // out carries that shooter's turn, focused or not (tickManualCraps
    // returns at once on every other page). On a table a robot runs (ROLL
    // was pressed here before its first beat, or on one of the owner's pages
    // not driving it) the settle takes the robot's show beat, so the robot
    // opens the next window as usual.
    else if (crapsTables.length && (autoCroupier || canEditRoom().ok)) {
      for (const t of crapsTables) {
        const robot = autoCroupier || isCroupierLive(t.id);
        tickManualCraps(t.id, Date.now(), robot ? CRAPS_SHOW_MS : undefined);
      }
    }
    // ⚖️ Fair tables: every client with chips down commits its seed while the
    // window is open and reveals it at "no more bets" (fairTableSeeds.ts).
    if (tables.length) {
      const me = getPlayerId();
      for (const t of tables) tickFairSeeds(t.id, t.kind === "craps-table" ? "craps" : "roulette", me);
    }
    // 🧮 Computed tables: every client, every frame, moves its computed
    // tables along (its slips, closes, seeds, forfeits, trims: each table at
    // most every 200 ms), and compacts any ended incarnation, a removed
    // table's too (so it runs with no table in the room as well). Every
    // table goes with its game: one whose incarnation is named for the other
    // game ends as a table out of the room does. Never out of the frame: a
    // throw there is told once and the frame goes on.
    try {
      tickComputedTables(tables.map((t): ComputedTableRef => ({ id: t.id, game: t.kind === "craps-table" ? "craps" : "roulette" })), Date.now());
    } catch (err) {
      if (!this.computedTickWarned) {
        this.computedTickWarned = true;
        console.warn("[computed] table tick failed:", err);
      }
    }
    forgetMissingTables(new Set(tables.map((t) => t.id)));

    // 🎰 Slot machines: ONE session operates every machine in the room (one
    // lease, slotCroupier.ts), so a player's balance has a single slot
    // writer: the deed holder's, or in a venture room (nobody runs the
    // croupier) the owner who started machines by hand. Every client ticks
    // the room: it watches the lease's renewals, and a client that may not
    // operate stops operating there.
    tickSlotMachineRoom(
      slotMachines.map((machine) => machine.id),
      !autoCroupier && canEditRoom().ok,
    );

    // 🪙 Coin pushers: ONE of the deed holder's sessions operates every
    // cabinet in the room (one lease, pusherCroupier.ts), so a player's
    // balance has a single pusher writer. Every client ticks the room: it
    // watches the lease's renewals (how the panel tells a live operator), and
    // a client that may not operate stops operating there.
    // The operator also drains removed cabinets there, once past its settling
    // wait (closeCoinPusher).
    tickCoinPusherRoom(coinPushers.map((machine) => machine.id));
    // …and carry on with removed cabinets: the sweep of their per-player
    // keys, one batch a frame (after the room tick, which may have just
    // drained one).
    tickCoinPusherTeardowns();

    // Robot post (all clients): stand ONE eligible robot at EACH live table's
    // reserved operator slot (roulette wheel-head / craps stickman). The owner
    // adds a charging dock per table game, so a floor of tables can each get
    // their own dealer. Assignments are sticky (a robot keeps its table so bots
    // don't swap tables frame to frame); a freed table pulls the nearest
    // unassigned eligible robot. An owner-run table is live while its operator
    // heartbeat is fresh (manual venture/legacy rooms keep the robots
    // serving); 🧮 a players' table (one that runs itself) while this page
    // shows it in play or quiet (computedRobot computedTableLevel), never by
    // a heartbeat. Owner-run tables pick first (assignCroupiers).
    // 🤖 #77C s3: routine-aware eligibility. A dock robot programmed 'croupier'
    // is preferred; if none is, a non-'idle' (serve) robot fills in so a default
    // casino still gets a dealer; an 'idle'/'custom' robot never croupiers.
    const routineOf = (key: string): RobotRoutine =>
      readRobotConfig(key)?.routine ?? "serve";
    const hasDedicated = [...this.robots.keys()].some(
      (k) => routineOf(k) === "croupier",
    );
    const eligible = (k: string): boolean =>
      this.robots.has(k) &&
      routineOf(k) !== "idle" &&
      routineOf(k) !== "custom" &&
      routineOf(k) !== "coach" && // a coach runs its class, never a table
      routineOf(k) !== "dance" && // 🎉 a dancer is on the floor, never at a table
      routineOf(k) !== "pilot" && // 🚀 a ship pilot keeps to the helm and the berth door
      routineOf(k) !== "build" && // 🏗️ a construction robot stays on the job
      routineOf(k) !== "dig" && // ⛏️ and so does a mining one
      routineOf(k) !== "load" && // 📦 …and a loader
      (!hasDedicated || routineOf(k) === "croupier");
    const operatorPost = (
      tableId: string,
    ): { x: number; z: number; faceAngle: number } | null => {
      const head = standsForItem(tableId).find((s) => s.role != null);
      return head
        ? { x: head.front.x, z: head.front.z, faceAngle: head.faceAngle }
        : null;
    };
    // 🧮 At a players' table a STOPped (parked) robot never works, nor counts
    // as the room's croupier (the owner-run test above stays as it was).
    const isParked = (k: string): boolean => readRobotConfig(k)?.parked === true;
    const hasDedicatedAtComputed = [...this.robots.keys()].some((k) => !isParked(k) && routineOf(k) === "croupier");
    const eligibleAtComputed = (k: string): boolean =>
      this.robots.has(k) && !isParked(k) && mayCroupier(routineOf(k), hasDedicatedAtComputed);
    // Each table's pull: an owner-run one with a fresh heartbeat 3; a players'
    // one its level on this page (2 in play, 1 quiet, 0 idle). Only tables
    // with a post want a robot.
    const frameNow = Date.now();
    const gameOf = (t: { kind: string }): "craps" | "roulette" => (t.kind === "craps-table" ? "craps" : "roulette");
    const selfRun = new Set(tables.filter((t) => tableRunsItself(t.id, gameOf(t))).map((t) => t.id));
    const levelOf = new Map<string, number>();
    const pulls: TablePull[] = [];
    for (const t of tables) {
      const post = operatorPost(t.id);
      let pull: TablePull["pull"] | 0;
      if (selfRun.has(t.id)) {
        // Every frame for every such table, post or none: the linger and the
        // rounds seen run live here.
        pull = computedTableLevel(t.id, gameOf(t), someoneAtStands(standsForItem(t.id), this.robotAvatarSpots), frameNow);
        levelOf.set(t.id, pull);
      } else pull = isCroupierLive(t.id) ? 3 : 0;
      if (post && pull !== 0) pulls.push({ id: t.id, x: post.x, z: post.z, pull });
    }
    assignCroupiers(
      this.croupierAssign,
      [...this.robots].map(([key, bot]) => ({ key, ...bot.getPosition(), owner: eligible(key), computed: eligibleAtComputed(key) })),
      pulls,
    );
    // Post every robot at its assigned table's operator slot (or release it).
    for (const [key, bot] of this.robots) {
      const tid = this.croupierAssign.get(key);
      bot.setCroupierPost(tid ? operatorPost(tid) : null);
    }

    // Narration (all clients): edge-detect each table's synced phase beat and
    // pop one bubble over the operator slot — only while a robot croupier is
    // live. Dispatch the beat line by game kind. 🧮 A players' table's robot
    // calls the round as this page shows it, each call once (computedRobot
    // computedTableCall); one due while the table is idle here, or with no
    // post, is dropped unsaid, so nothing is said late. Said over the post
    // whether a robot stands it or not (no dock, every robot STOPped, or the
    // robot taken by an owner-run table), as an owner-run table's beat is.
    for (const t of tables) {
      if (selfRun.has(t.id)) {
        this.croupierNarrated.delete(t.id); // (as when a heartbeat stops)
        // The felt showed the stickman's toss: the robot standing the table swings.
        if (takeComputedTosses(t.id) > 0) {
          for (const [key, tid] of this.croupierAssign) if (tid === t.id) this.robots.get(key)?.tossGesture();
        }
        const stand = standsForItem(t.id).find((x) => x.role != null);
        const h = this.casinoTableVisuals.get(t.id);
        const moving = h ? (h.game === "craps" ? h.diceState() === "flying" || h.diceState() === "settling" : h.wheelSpinning()) : false;
        const live = (levelOf.get(t.id) ?? 0) > 0;
        const call = computedTableCall(t.id, gameOf(t), frameNow, moving, h !== undefined);
        if (call && (!live || !stand || this.robotSay(`croupier:${t.id}`, call.text, stand.front.x, stand.front.z))) {
          noteComputedCallSaid(t.id, call);
        }
        continue;
      }
      if (!isCroupierLive(t.id)) {
        this.croupierNarrated.delete(t.id);
        continue;
      }
      const s = t.kind === "craps-table" ? readCrapsTableState(t.id) : readTableState(t.id);
      const beat = s && (s.kind === "craps" ? crapsBeatLine(s) : croupierBeatLine(s));
      if (!beat || this.croupierNarrated.get(t.id) === beat.key) continue;
      // A result is called once the ball lies or the dice rest here, as at a
      // players' table.
      const drawn = this.casinoTableVisuals.get(t.id);
      if (s.phase === "settled" && drawn && ownerResultWaits(t.id, s, tableInMotion(t.id, drawn), frameNow)) continue;
      const head = standsForItem(t.id).find((x) => x.role != null);
      if (!head) continue;
      // 🔇 Record the beat only once it is actually delivered — a beat first
      // seen behind the overlay or inside the entry quiet window retries next
      // frame instead of being lost (same contract as every other robot line).
      if (this.robotSay(`croupier:${t.id}`, beat.text, head.front.x, head.front.z)) {
        this.croupierNarrated.set(t.id, beat.key);
      }
    }
  }

  /**
   * Route a device click into the walk-to + first-person focus sequence
   * (#33 D0/M1 — mirrors requestDoorWalkthrough): find the DeviceTarget,
   * build the kind-appropriate focused UI, and hand both to the
   * DeviceFocusController, which wires its hooks into navigateToDevice.
   */
  /**
   * 🕹 The arcade cabinet's UI in one of its views (#193). PLAY is at the
   * controls and depends on the cabinet's one game, the owner's pick: a
   * built-in game plays on the cabinet's own screen (arcadeNesCabinet.ts —
   * `seat` is the stand stepped up to, of `seats`), the owner's own game in
   * the panel whose INSERT COIN opens EmulatorJS's stage — for player one,
   * or at the double-wide cabinet for up to four players in step (#242),
   * `seat` the stand stepped up to. SETTINGS, from the ⚙️, is the panel's
   * for both. Each swaps to the other in place, and PLAY is rebuilt when
   * the owner changes the game.
   */
  private arcadeCabinetUI(deviceId: string, view: ArcadePanelView, seat: number | null = 0, seats: 1 | 2 = 1): DeviceUI {
    const swap = (next: ArcadePanelView) => () => {
      deviceFocus.replaceFocusedUI(this.arcadeCabinetUI(deviceId, next, seat, seats));
    };
    // 🕹🕹 The double-wide cabinet's own game: on its screen like a built-in
    // one, from the stand stepped up to (`seat`, null at the front with no
    // stand free), with four seats. On any other cabinet it doesn't play.
    const own = nativeEntry(readCabinet(deviceId).game);
    if (view === "play" && own) {
      const wide = this.arcadeSeats(deviceId) === 4;
      return createNesCabinetUI({
        itemId: deviceId,
        visual: this.arcadeCabinetVisuals.get(deviceId),
        game: () => {
          const now = nativeEntry(readCabinet(deviceId).game);
          return wide && now === own ? own : null;
        },
        onGameChanged: swap("play"),
        openSettings: swap("settings"),
        onPlay: () => countBuiltInPlay(deviceId),
        openLink: wide ? () => linkNativeArcade(deviceId, seat) : undefined,
        keys: own.controls,
        notice: wide ? undefined : "MADE FOR THE DOUBLE-WIDE CABINET",
        // Its own title, as the idle cabinet shows it (#333): drawn for the
        // double-wide's 8:3 screen, so only there.
        standby: wide ? { kind: "title", lines: own.lines, paint: own.paintTitle } : undefined,
        requestRelease: () => deviceFocus.release(),
      });
    }
    const lib = view === "play" ? builtInEntry(readCabinet(deviceId).game) : null;
    if (lib) {
      return createNesCabinetUI({
        itemId: deviceId,
        visual: this.arcadeCabinetVisuals.get(deviceId),
        game: () => builtInEntry(readCabinet(deviceId).game),
        onGameChanged: swap("play"),
        openSettings: swap("settings"),
        onPlay: () => countBuiltInPlay(deviceId),
        seat: seat === 1 ? 1 : 0,
        seats,
        // The game's own standby screen — title and menu — in the menu's
        // place (#333); the game starts from it (arcadeNesSession).
        standby: { kind: "picture", picture: () => standbyPicture(lib.id) },
        requestRelease: () => deviceFocus.release(),
      });
    }
    return createArcadeCabinetUI({
      itemId: deviceId,
      myPub: () => getIdentityPub(),
      myName: () => getPlayerName(),
      canEdit: () => canEditRoom().ok,
      openStage: () => deviceFocus.releaseThen(() => openArcadeStage(deviceId, this.arcadeSeats(deviceId) === 4 ? 4 : 1)),
      view,
      openSettings: swap("settings"),
      openPlay: swap("play"),
      seats: this.arcadeSeats(deviceId),
      seat: seat ?? 0,
    });
  }

  /** 🕹 A cabinet's stands: the two-player cabinet's two, the double-wide
   *  cabinet's four (#242), or none (1: the device front). */
  private arcadeSeats(deviceId: string): 1 | 2 | 4 {
    const kind = FURNITURE.find((i) => i.id === deviceId)?.kind;
    return kind === "arcade-cabinet-wide" ? 4 : kind === "arcade-cabinet-2p" ? 2 : 1;
  }

  /** 🕹🕹🕹🕹 The double-wide cabinet's stand for this page's own-cartridge
   *  play (#242): its own seat's, else the station it walked up to or
   *  clicked (`click`, where the click met the cabinet), by the seats'
   *  leases. None free, or none it can walk to: null, the device front. Its
   *  own seat's stand counts only while it can walk there (furniture set
   *  down since it sat can fence one off), and the panel at the front still
   *  shows its seat. */
  private pickArcadeSeatStand(deviceId: string, click?: WideClick): StandSlot | null {
    const stands = standsForItem(deviceId);
    const at = (n: number) => stands.find((s) => s.id === `${deviceId}:s${n}`) ?? null;
    const reachable = this.standReachability();
    const mine = mySeat(deviceId, 4);
    if (mine !== null) {
      const own = at(mine);
      return own && reachable(own) ? own : null;
    }
    const others = this.getRemoteAvatarSnapshots();
    const all: StandSlot[] = [];
    const free: StandSlot[] = [];
    for (let n = 0; n < 4; n++) {
      const s = at(n);
      if (!s) continue;
      all.push(s);
      if (seatStatus(deviceId, n) === "free" && !standCrowded(stands, s, others) && reachable(s)) free.push(s);
    }
    return wideStationFor(all, free, this.player.getPosition(), click, this.arcadeWidePanels(deviceId));
  }

  /** 🕹🕹🕹🕹 #345: the double-wide cabinet's four panels in the room (by
   *  seat), for a click on its screens to pick the station below it. */
  private arcadeWidePanels(deviceId: string): Array<{ x: number; z: number }> | undefined {
    const item = FURNITURE.find((i) => i.id === deviceId);
    return item ? arcadeWidePanels(item) : undefined;
  }

  /** 🕹🕹 The double-wide cabinet's own game: this page's stand if it plays
   *  there, else the station it walked up to or clicked (`click`) whose seat
   *  is free and nobody stands on (standCrowded). Its stands close up to a
   *  stride apart where the floor is short (#345), too close for
   *  pickFreeStand's 0.7 m test: one player would shut out the next. */
  private pickNativeSeatStand(deviceId: string, click?: WideClick): StandSlot | null {
    const stands = standsForItem(deviceId);
    const at = (n: number) => stands.find((s) => s.id === `${deviceId}:s${n}`) ?? null;
    const reachable = this.standReachability();
    const status = nativeSeatStatus(deviceId);
    const mine = status.indexOf("mine");
    if (mine >= 0) {
      const own = at(mine);
      return own && reachable(own) ? own : null;
    }
    const others = this.getRemoteAvatarSnapshots();
    const all: StandSlot[] = [];
    const free: StandSlot[] = [];
    status.forEach((st, n) => {
      const s = at(n);
      if (!s) return;
      all.push(s);
      if (
        st === "free" &&
        !standCrowded(stands, s, others) &&
        reachable(s)
      ) free.push(s);
    });
    return wideStationFor(all, free, this.player.getPosition(), click, this.arcadeWidePanels(deviceId));
  }

  /**
   * 🕹 The ⚙️ low on a cabinet's front (#193, the slot machine's kick-panel
   * gears in #241): anyone who clicks it is walked to the cabinet and shown
   * its SETTINGS view — read-only unless they can edit the room, the gate
   * arcadeDoc's writes check again. Already at that cabinet, the panel just
   * swaps to it.
   */
  public handleArcadeControl(deviceId: string, control: "settings"): boolean {
    const device = findDevice(deviceId);
    if (!device || device.kind !== "arcade" || control !== "settings" || !this.isPlayerActive()) return false;
    if (!this.hasPower(deviceId)) return true;
    const ui = this.arcadeCabinetUI(deviceId, "settings");
    if (deviceFocus.getActiveDeviceId() === deviceId && deviceFocus.replaceFocusedUI(ui)) return true;
    deviceFocus.beginFocus(this.player, device, ui);
    return true;
  }

  public handleSlotMachineControl(
    deviceId: string,
    control: SlotMachineCabinetControl | "service" | "settings",
    value?: number,
  ): boolean {
    const device = findDevice(deviceId);
    if (!device || device.kind !== "slotMachine" || !this.isPlayerActive()) return false;
    if (!this.hasPower(deviceId)) return true;
    const deps = this.slotMachineUIDeps(deviceId);
    // ⚙️ (kick panel) opens the machine's card for anyone, read-only unless
    // they can edit the room; the marquee's service key stays owner-only.
    if (control === "service" || control === "settings") {
      const permission = canEditRoom();
      if (control === "service" && !permission.ok) {
        deps.onMessage?.("OWNER ONLY");
        showHint(permission.reason);
        return true;
      }
      const serviceUI = createSlotMachineUI(deps, true);
      if (deviceFocus.getActiveDeviceId() === deviceId
        && deviceFocus.replaceFocusedUI(serviceUI)) return true;
      if (this.seatedSlotSession?.itemId === deviceId) {
        this.seatedSlotSession.ui.unmount();
        this.seatedSlotSession = null;
      }
      deviceFocus.beginFocus(this.player, device, serviceUI);
      return true;
    }
    const hasCabinetSession = deviceFocus.getActiveDeviceId() === deviceId
      || this.seatedSlotSession?.itemId === deviceId;
    if (!hasCabinetSession) {
      this.requestDeviceFocus(deviceId);
      return true;
    }
    return operateActiveSlotMachine(deviceId, control, value);
  }

  /** What a slot machine's play session and settings card show in the room:
   *  its sign and lever, and a line on the HUD when a pull can't go through. */
  private slotMachineUIDeps(itemId: string): SlotMachineUIDeps {
    const visual = this.slotMachineVisuals.get(itemId);
    return {
      itemId,
      isHouse: () => canEditRoom().ok,
      onDenominationChange: (amount) => visual?.setDenomination(amount),
      onMessage: (message) => visual?.showMessage(message),
      onHint: (text) => showHint(text, 5000),
      onPull: () => visual?.pullLever(),
    };
  }

  /** 🍅 What the player has just taken is eaten on the spot, back in the view of
   *  the room, for everybody to see. */
  private eat(kind: SnackKind): void {
    deviceFocus.releaseThen(() => {
      if (!this.isFirstPersonView()) {
        // Turned round to whoever looks: from behind there is little to be seen of it.
        const { x, z } = this.player.getPosition();
        const cam = isoCameraDir(getCameraYaw());
        this.player.faceToward(x + cam.x, z + cam.z);
      }
      this.player.eat(kind);
      this.onEat?.(kind);
      showHint(TASTES[kind]);
    });
  }

  /** 🏧 A cashier kiosk's live screen (its builder stows the handle on the
   *  screen mesh), or null. */
  private cashierScreen(itemId: string): CashierScreenHandle | null {
    let handle: CashierScreenHandle | null = null;
    this.furnitureGroups.get(itemId)?.traverse((child) => {
      if (!handle && child.userData?.cashierScreen) handle = child.userData.cashierScreen as CashierScreenHandle;
    });
    return handle;
  }

  /** ⚙ A settings gear was clicked (settingsGear.ts): open or close that
   *  item's card. False when the item has no gear card. */
  public openSettingsCard(itemId: string): boolean {
    const kind = FURNITURE.find((item) => item.id === itemId)?.kind;
    const spec = kind === "air-hockey-table" ? airHockeyGearCard(itemId)
      : kind === "alligators-table" ? alligatorsGearCard(itemId)
      : kind === "coin-pusher" ? coinPusherGearCard(itemId, () => canEditRoom().ok)
      : kind === "cashier-atm" ? cashierGearCard(itemId, () => canEditRoom().ok)
      : null;
    if (!spec) return false;
    toggleGearCard(spec);
    return true;
  }

  private updateSeatedSlotSession(): void {
    const seatId = this.player.getSeatedSeatId();
    const separator = seatId?.lastIndexOf(":") ?? -1;
    const itemId = separator >= 0 ? seatId!.slice(0, separator) : null;
    const seatedOnSlot = itemId !== null
      && FURNITURE.find((item) => item.id === itemId)?.kind === "slot-machine";
    const dead = seatedOnSlot && this.dead.has(itemId);
    if (!seatedOnSlot || dead || deviceFocus.isActive()) {
      this.seatedSlotSession?.ui.unmount();
      this.seatedSlotSession = null;
      return;
    }
    if (this.seatedSlotSession?.itemId === itemId) return;
    this.seatedSlotSession?.ui.unmount();
    const ui = createSlotMachineUI(this.slotMachineUIDeps(itemId));
    ui.mount(document.body);
    this.seatedSlotSession = { itemId, ui };
    this.onFirstPersonSeat?.(this.player.getSeatedFacing());
  }

  /** 🗄️ To one of the drawers under a bunk bed. It comes out for whose it is, or for anybody
   *  as long as it is nobody's, on the side that the player stands on. */
  public goToDrawer(berth: string): void {
    const [bunk, no] = [bunkOf(berth), drawerNoOf(berth)];
    const item = FURNITURE.find(({ id }) => id === bunk);
    const drawer = drawersUnder(this.furnitureGroups.get(bunk))?.[no];
    if (!item || !drawer || !this.isPlayerActive()) return;
    const view = drawerView(item, no, this.player.getPosition());
    if (!view) {
      showHint("There is no way to get to it.");
      return;
    }
    const { side, ...at } = view;
    const slide = (): void => drawer.slide(isOpenToMe(berth) ? side : 0);
    const ui = createDrawerUI({ berth, left: cargoLeft, editsRoom: () => canEditRoom().ok });
    deviceFocus.beginFocus(this.player, {
      // (Not the bed's own: whoever is on the way to its other drawer comes here instead, and
      // whoever lies in it gets up.)
      id: `${bunk}/${no}`, kind: "bunkDrawer", ...at,
      prepare: (ready) => {
        slide();
        ready();
      },
      onRelease: () => drawer.slide(0),
    }, {
      ...ui,
      // (It may be somebody else's by now, or the player's own, or nobody's again.)
      update: (dt) => {
        slide();
        ui.update(dt);
      },
    });
  }

  /** 👁️ #328: run `go` in the room view, zooming out of first person first:
   *  room editing works on the room seen from above. */
  private inRoomView(go: () => void): void {
    if (this.onRequestRoomView) this.onRequestRoomView(go);
    else go();
  }

  /** 🤝 The player goes to their own end of a mat, for its panel. Nobody else has any use of it. */
  private goToMat(device: DeviceTarget): void {
    const on = onMat(device.id);
    const side = (["a", "b"] as const).find((one) => on?.of[one].key === getIdentityPub());
    if (!on || !side) return showHint(on ? betweenTwo([on.of.a.name, on.of.b.name]) : "Nothing says whose this one is.");
    const view = matView(FURNITURE.find(({ id }) => id === device.id)!, side, this.player.getPosition());
    if (!view) return showHint("There is no way to get to it.");
    deviceFocus.beginFocus(this.player, { ...device, ...view }, createSwapUI({
      other: on.of[otherSide(side)], left: cargoLeft, isHere: (key) => this.isPlayerHere(key),
    }));
  }

  /** 🏬 At a rack, or at a crate in one, a fox stands on the side that it comes from, 🎉 and before
   *  a banner where there is a way to (rackFloor.ts). Null, and the player hears of it, where there
   *  is none at all. */
  private atRack(device: DeviceTarget): DeviceTarget | null {
    const item = FURNITURE.find(({ id }) => id === device.id)!;
    const from = this.player.getPosition();
    const front = hangsAbove(item.kind) ? bannerFront(item, from) : null;
    if (front) return { ...device, front };
    const see = isRack(item.kind) ? rackView : item.bay !== undefined ? bayView : null;
    if (!see && !hangsAbove(item.kind)) return device;
    const view = see?.(item, from, this.furnitureGroups);
    if (view) return { ...device, ...view };
    showHint("There is no way to get to it.");
    return null;
  }

  /** `click`: where the click met the device and the mesh it met, when one
   *  did (the double-wide arcade cabinet seats a player at the station they
   *  clicked). */
  public requestDeviceFocus(
    deviceId: string,
    click?: { point: { x: number; z: number }; object: { userData: Record<string, unknown> } },
  ): void {
    const device = findDevice(deviceId);
    if (!device || !this.isPlayerActive() || !this.hasPower(deviceId)) return;

    // 🛒 A jack has no panel: whoever clicks it has it by the handle.
    if (device.kind === "palletJack") {
      this.onPickUp?.(deviceId);
      return;
    }

    // 🎁 Nor has a sack: whoever it is for takes out what is in it.
    if (device.kind === "giftSack") {
      goToSack(deviceId, this.player);
      return;
    }

    // 🤝 At a mat each of the two has an end of their own to stand at.
    if (device.kind === "swapMat") {
      this.goToMat(device);
      return;
    }

    if (device.kind === "roomTerminal") {
      const screen = this.wallScreens.get(deviceId) ?? null;
      const ui = createRoomTerminalUI({
        dockingSystem: this.dockingSystem,
        getPlayerPos: () => this.player.getPosition(),
        // Dim the in-world screen to "TERMINAL IN USE" while focused (D0.4).
        onEngagedChange: (engaged) => screen?.setEngaged(engaged),
        // EDIT ROOM entry (#33 M2 amendment of #25 E2): the button releases
        // the device focus FIRST, then enters edit mode once the release
        // completes (release-with-continuation, not nesting).
        editRoom: {
          permission: () => canEditRoom(),
          request: () => deviceFocus.releaseThen(() => this.inRoomView(() => roomEdit.enter(this))),
          // 🛰️ Same machinery, hull presentation — camera pulls back and the
          // walls drop so the OUTSIDE is visible and clickable.
          requestHull: () =>
            deviceFocus.releaseThen(() => this.inRoomView(() => roomEdit.enter(this, "hull"))),
        },
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "mapTable") {
      // M4: the solar map, diegetic — mounted inside the focus overlay.
      const ui = createMapTableUI({
        requestRelease: () => deviceFocus.release(),
        // 🗺️ #192: the station atlas edits through the room's own door panels.
        currentDoors: () =>
          [...(this.dockingSystem?.getDoorGroups().keys() ?? [])].map((id) => ({
            id,
            label: doorDisplayName(id),
          })),
        openDoorPanel: (doorId) =>
          deviceFocus.releaseThen(() => this.dockingSystem?.handlePanelRaycast(doorId)),
        // ✏️ Another module of the station: the ACCESS beam takes you in,
        // where its own door panels do the editing.
        canBeamTo: (roomId) => !!this.onBeamInto && !!this.roomPassFor?.(roomId),
        beamTo: (roomId) => {
          const seed = this.roomPassFor?.(roomId);
          const beam = this.onBeamInto;
          if (!seed || !beam) return;
          beam(seed, (go) => deviceFocus.releaseThen(go));
        },
        playerId: () => getPlayerId(),
        identityPub: () => getIdentityPub(),
        modulesToTakeApart: () => this.dockingSystem?.modulesToTakeApart() ?? [],
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "storageTrunk") {
      const ui = createTrunkUI({
        itemId: deviceId, left: cargoLeft, people: () => this.peopleToName(), editsRoom: () => canEditRoom().ok,
        wear: (outfit) => { this.applyLocalOutfit(outfit); },
        find: (item) => spotFacingPlayer(this, item, device),
      });
      // Wire the lid choreography (plan §TR2: onArrived → openLid → ease →
      // UI; release: unmount → closeLid ∥ ease). Derived DeviceTargets are
      // plain registry data, so the per-item lid handle is bound here via a
      // shallow augmented copy — the shared DEVICES entry stays untouched.
      const lid = this.trunkLids.get(deviceId);
      const target: DeviceTarget = lid
        ? {
            ...device,
            prepare: (onReady) => lid.openLid(onReady),
            onRelease: () => lid.closeLid(),
          }
        : device;
      deviceFocus.beginFocus(this.player, target, ui);
      return;
    }

    if (device.kind === "bookshelf") {
      const ui = createShelfUI({
        itemId: deviceId, left: cargoLeft, people: () => this.peopleToName(), editsRoom: () => canEditRoom().ok,
        done: (text) => deviceFocus.releaseThen(() => showHint(text)),
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "poster") {
      const at = this.atRack(device);
      if (!at) return;
      const isBook = FURNITURE.find(({ id }) => id === deviceId)?.kind === "guest-book";
      deviceFocus.beginFocus(this.player, at, (isBook ? createGuestBookUI : createPosterUI)({
        itemId: deviceId, editsRoom: () => canEditRoom().ok, done: (text) => deviceFocus.releaseThen(() => showHint(text)),
      }));
      return;
    }

    if (device.kind === "gameTable") {
      // #45 v1: flippable surface + doc-synced games. The flip is a UI
      // affordance (button), not focus choreography — no prepare hook; the
      // top handle simply rides along so FLIP can drive the tween.
      // 🎰 #76: walk to an open STANDING position at the table, then the UI
      // opens. 🎲 #227: a seated checkers or ♟ chess player goes to their
      // OWN end and looks from it (stand s0 = red / white at −z, s1 = black
      // at +z) when it is open and can be walked to (pickFreeStand's rules);
      // otherwise, and for everyone else, the nearest open end — the camera
      // follows that end.
      const game = readTable(deviceId);
      const myId = getPlayerId();
      const mySeat =
        game?.kind === "checkers"
          ? (() => {
              const c = seatOf(game.state, myId);
              return c ? standIndexFor(c) : null;
            })()
          : game?.kind === "chess"
            ? (() => {
                const c = chessSeatOf(game.state, myId);
                return c ? chessStandIndexFor(c) : null;
              })()
            : null;
      const ownEnd =
        mySeat !== null
          ? standsForItem(deviceId).find((slot) => slot.id === `${deviceId}:s${mySeat}`)
          : undefined;
      const ownEndFree =
        !!ownEnd &&
        !this.getRemoteAvatarSnapshots().some(
          (a) => Math.hypot(a.x - ownEnd.front.x, a.z - ownEnd.front.z) < 0.7,
        ) &&
        this.standReachability()(ownEnd);
      const stand = (ownEndFree ? ownEnd : null) ?? this.pickFreeStand(deviceId);
      const farEnd = stand ? stand.id.endsWith(":s1") : false;
      const top = this.gameTableTops.get(deviceId) ?? null;
      const ui = createGameTableUI({
        itemId: deviceId,
        top,
        // 🎲 #227: checkers is played on the 3D table itself. Taking a side
        // from the other end walks the player round to their own end.
        checkers: createCheckersTableLayer({
          itemId: deviceId,
          top,
          end: farEnd ? 1 : 0,
          onSeatTaken: () => deviceFocus.releaseThen(() => this.requestDeviceFocus(deviceId)),
        }),
        // ♟ Chess plays on the table the same way (white's end is −z).
        chess: createChessTableLayer({
          itemId: deviceId,
          top,
          end: farEnd ? 1 : 0,
          onSeatTaken: () => deviceFocus.releaseThen(() => this.requestDeviceFocus(deviceId)),
        }),
      });
      // The def bakes the −z eye; the +z end's is its point reflection
      // through the board centre (air hockey's mirrored-end rule).
      const eye = farEnd
        ? new THREE.Vector3(
            2 * device.anchor.x - device.eye.x,
            device.eye.y,
            2 * device.anchor.z - device.eye.z,
          )
        : device.eye;
      const target: DeviceTarget = stand
        ? { ...device, front: stand.front, faceAngle: stand.faceAngle, eye }
        : device;
      deviceFocus.beginFocus(this.player, target, ui);
      return;
    }

    if (device.kind === "helm") {
      // 🚀 #30 SH1: ship-status readout (flight controls come with the
      // flight slices — the panel says so). ⚓ #163: plus the DOCKING
      // COMPUTER — the very DOCK / UNDOCK the door panel runs, so the two
      // surfaces can never disagree about a port.
      const ds = this.dockingSystem;
      // 📱 The ship face (FUEL & DOCKING, where DEPART and its FLIGHT PLAN
      // live) has the phone cradle beside it, its PLANS a way to load a
      // flight plan (helmPhoneDock.ts).
      const docking: HelmDockingDeps | undefined = ds
        ? {
            // 🖥 Helm mode, the ports' rights included (canOperate).
            ports: () => ds.listDockPorts({ pilot: true }),
            connected: () => ds.connectedModules(),
            subscribe: (cb) => ds.onDockChange(cb),
            // 🖥 Helm mode: a player the helm lets fly (the owner, or the
            // flight computer's PIN) docks and undocks this module's ports.
            undock: (doorId) => ds.undockPort(doorId, { pilot: true }),
            // 🚏 A5: the DOCK's answer (docked, or why not) reaches the helm.
            dock: (doorId) => ds.redockPortAnswer(doorId, { pilot: true }),
            releaseAllowed: (doorId, now) => ds.farReleaseAllowed(doorId, now),
          }
        : undefined;
      const helmFace = () => createHelmUI(docking);
      const shipFace = () => withHelmPhoneDock(helmFace(), deviceId);
      // 🛰️ A module bolted into a station by a gangway, or a station's own
      // welcome room standing alone, steers the STATION: its helm opens the
      // station keeping face (small trim stick) and keeps the ship face one
      // tab away for fuel and the docking computer. Every helm opens through
      // the station helm, so one opened on the ship face offers station
      // keeping once its module comes to steer a station. The room's own
      // doors count, each read past the doors' read cap, as DEPART reads them.
      const bolted = () => steersStation(currentRoomId(), readPhysicalDoors());
      // 🛂 The station's side of docking: every gate of it, on one page.
      const ownsHere = () => ds?.isRoomOwner() === true;
      const gates = {
        mount: (host: HTMLElement) => mountStationGates(host, { docking: docking ?? null, ownsHere }),
        asking: shipsAskingHere,
      };
      const panels = (face: () => DeviceUI) => createStationHelmUI({ bolted, station: () => currentStation(), shipFace: face, gates });
      // 🖥 With a CRT on the console (the room owner installs it), the helm
      // opens FURLONG-DOS instead: those panels become its FLIGHT app, beside
      // FLIGHT CONTROLS, DOCKING, the phone dock (its own, so no cradle) and the PIN
      // lock (helmCrtUI.ts). Putting the CRT on or taking it off opens the
      // helm again.
      const reopen = () => deviceFocus.releaseThen(() => this.requestDeviceFocus(deviceId));
      // 🥽 The flight goggles rest on the console: either face can put them
      // on for the red outside view with its HUD (flightGoggles.ts).
      const ui = withFlightGoggles(
        helmHasCrt(deviceId)
          ? createHelmCrtUI({ itemId: deviceId, flight: () => panels(helmFace), docking: docking ?? null, ownsHere, reopen })
          : withCrtInstall(panels(shipFace), deviceId, reopen),
        deviceId,
      );
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "cloneVat") {
      // 🧬 The spawn-point picker: local preference per room (spawnPoint.ts).
      // The decant choreography itself stays with respawnAtVat — this panel
      // only decides WHICH tank it uses for me.
      // The panel speaks of the room it was opened in, for as long as it is
      // up: a slow jump leaves it up while the next room is being joined.
      const roomId = World.activeRoomId();
      const home = this.playerHome?.(roomId) ?? null;
      const isMySpawn = () => preferredSpawnVat(roomId) === deviceId;
      const ui = createCloneVatUI({
        isMySpawn,
        isEffectiveSpawn: () => this.findSpawnVat()?.tank.item === deviceId,
        quad: FURNITURE.some(({ id, kind }) => id === deviceId && isQuad(kind)),
        setMySpawn: (on) => {
          setPreferredSpawnVat(roomId, on ? deviceId : null);
          home?.tankPicked(on);
        },
        home,
        stock: vatStock(deviceId, isOfficialRoom(roomId), () => this.peopleToName()),
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "vatSite") {
      deviceFocus.beginFocus(this.player, device, createVatSiteUI(deviceId, this.dockingSystem));
      return;
    }

    if (device.kind === "faucetDish") {
      // ⛓️🥣 The faucet dish: status / take / give go to the local node through
      // the request path main.ts installed; without a node the screen still
      // opens and says the chain is unreachable.
      const request = this.onFaucetRequest;
      const ui = createFaucetDishUI({
        roomId: () => World.activeRoomId(),
        request: (op, amount) =>
          request ? request(op, amount) : { seq: 0, sent: Promise.reject(new Error("no node request path installed")) },
        chiaNet: () => this.faucetChiaNet?.(),
        chiaLane: () => this.faucetChiaLane?.(),
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "cashier") {
      // 🎰 #69 G1: the HOUSE side (the cage book) rides the same owner-
      // equivalent seam as room editing — canEditRoom funnels main.ts's
      // ownsOrMay, so whoever a company lets build in a room
      // that is lent to it is the house there.
      // 🏧 The menu plays on the kiosk's own screen (cashierSession.ts).
      deviceFocus.beginFocus(this.player, device, createCashierUI({
        itemId: deviceId,
        isHouse: () => canEditRoom().ok,
        screen: this.cashierScreen(deviceId),
      }));
      return;
    }

    if (device.kind === "oreCutter") {
      // 🔦 Among rocks with ore the picture becomes its drone's.
      deviceFocus.beginFocus(this.player, device, createOreCutterUI({
        itemId: deviceId,
        screen: machineScreenOf(this.furnitureGroups.get(deviceId)),
      }));
      return;
    }

    if (device.kind === "plantRack") {
      deviceFocus.beginFocus(this.player, device, createPlantRackUI(deviceId, (crop) => this.eat(crop), () => canEditRoom().ok));
      return;
    }

    if (device.kind === "cargoRack") {
      const at = this.atRack(device);
      if (!at) return;
      deviceFocus.beginFocus(this.player, at, createRackUI({
        itemId: deviceId,
        around: this.around,
        people: () => this.peopleToName(),
        goTo: (id) => deviceFocus.releaseThen(() => this.requestDeviceFocus(id)),
        putIn: (bay, quote) => deviceFocus.releaseThen(() => this.onPutIn?.(bay, quote)),
      }));
      return;
    }

    if (device.kind === "cargoCrate" || device.kind === "gasCan") {
      const at = this.atRack(device);
      if (!at) return;
      deviceFocus.beginFocus(this.player, at, (device.kind === "gasCan" ? createGasCanUI : createCrateUI)({
        itemId: deviceId,
        left: cargoLeft,
        people: () => this.peopleToName(),
        stops: stopsHere,
        find: (item) => (item.kind === RUG ? spotForRug(this, item)
          // 🚀 (Outside, it is the hull itself that it goes on: a tank there may be let go of.)
          : FURNITURE_DEFS[item.kind].mount === "exterior-wall" ? findFreeExteriorSpot(item.kind, item, this.player.getPosition(), true)
          : spotFacingPlayer(this, item, at)),
        editsRoom: () => canEditRoom().ok,
        stays: () => whyStays(deviceId, this.around),
        pickUp: () => deviceFocus.releaseThen(() => this.onPickUp?.(deviceId)),
        around: this.around,
        unpacked: (kind) => deviceFocus.releaseThen(() => showHint(kind === RUG
          ? "🧶 It lies here as a rug now. Move it in EDIT ROOM; removed there, it is a roll again, on the PACK page of your phone."
          : isSuitPart(kind) ? `👩‍🚀 The ${PART_NAMES[kind].replace(/^an? /, "")} hangs on the SUIT STAND now.`
          : isMadeTool(kind) ? `🔧 The ${boxedName(kind).replace(/^an? /, "")} is in the trunk now, for everybody who works in this room.`
          : hangsOutside(kind) ? `🚀 ${boxedName(kind).replace(/^a/, "A")} hangs on the outside of this module now, on the wall near you. The room computer's EDIT HULL shows it, and moves it.`
          : kind === "fuel-tank" ? "🛢️ A fuel tank stands here now. The room computer's EDIT HULL can hang it outside, too."
          : `🛠️ ${boxedName(kind).replace(/^a/, "A")} stands here now.`)),
        putOn: async (still) => {
          const why = await putOn(deviceId, this.around, still);
          if (!why) deviceFocus.releaseThen(() => showHint("🧵 You have it on. Take it off on the PACK page of your phone."));
          return why;
        },
      }));
      return;
    }

    if (device.kind === "machineRack") {
      const at = this.atRack(device);
      if (!at) return;
      deviceFocus.beginFocus(this.player, at, createMachineRackUI({
        itemId: deviceId,
        around: this.around,
        goTo: (id) => deviceFocus.releaseThen(() => this.requestDeviceFocus(id)),
        takeOut: (id) => deviceFocus.releaseThen(() => this.onPickUp?.(id)),
        putIn: (bay, quote) => deviceFocus.releaseThen(() => this.onPutIn?.(bay, quote)),
        floorFor: (item) => spotFacingPlayer(this, item),
      }));
      return;
    }

    if (device.kind === "electrolysis") {
      const at = this.atRack(device);
      if (!at) return;
      const rack = bayWith(deviceId)?.rack;
      deviceFocus.beginFocus(this.player, at, createElectrolysisUI(
        () => canEditRoom().ok, rack === undefined ? undefined : () => deviceFocus.releaseThen(() => this.requestDeviceFocus(rack)),
      ));
      return;
    }

    if (device.kind === "workbench") {
      deviceFocus.beginFocus(this.player, device, createBenchUI(this.atBench(deviceId, "workbench")));
      return;
    }

    if (device.kind === "electronicsBench") {
      deviceFocus.beginFocus(this.player, device, createBenchUI(this.atBench(deviceId, "electronics-bench")));
      return;
    }

    if (device.kind === "spinningMachine") {
      // 🧵 Worked on its own screen, like the workshop.
      deviceFocus.beginFocus(this.player, device, createSpinningUI({
        itemId: deviceId, spinner: spinnerOf(this.furnitureGroups.get(deviceId)), editsRoom: () => canEditRoom().ok,
        find: (item) => spotNear(this, item, findDevice(deviceId)?.front),
      }));
      return;
    }

    if (device.kind === "knittingMachine") {
      deviceFocus.beginFocus(this.player, device, createKnittingUI({
        itemId: deviceId, places: knitPlacesOf(this.furnitureGroups.get(deviceId)), editsRoom: () => canEditRoom().ok,
        find: (item) => spotNear(this, item, findDevice(deviceId)?.front),
      }));
      return;
    }

    if (device.kind === "sewingBench") {
      deviceFocus.beginFocus(this.player, device, createSewingUI({
        itemId: deviceId, top: sewingTopOf(this.propAnims.get(deviceId)), editsRoom: () => canEditRoom().ok,
        find: (item) => spotNear(this, item, findDevice(deviceId)?.front), putOn: (id) => putOn(id, this.around),
      }));
      return;
    }

    if (device.kind === "lathe" || device.kind === "mill" || device.kind === "sheetRoller" || device.kind === "pipeBender") {
      // ⚙️ Worked by hand: the player holds the tool to the metal.
      deviceFocus.beginFocus(this.player, device, createMachiningUI({
        itemId: deviceId, top: metalTopOf(this.propAnims.get(deviceId)), editsRoom: () => canEditRoom().ok,
        find: (item) => spotNear(this, item, findDevice(deviceId)?.front),
      }));
      return;
    }

    if (device.kind === "suitStand") {
      deviceFocus.beginFocus(this.player, device, createSuitUI({
        itemId: deviceId, around: this.around, find: (item) => spotNear(this, item, findDevice(deviceId)?.front),
        gotIn: () => deviceFocus.releaseThen(() => showHint("👩‍🚀 You are in the space suit now. An airlock with its hatch open takes you outside. The SUIT STAND lets you out of it again.")),
      }));
      return;
    }

    if (device.kind === "airlock") {
      // 🚪 What it is worked by, and 👩‍🚀 what is on the other side of it.
      deviceFocus.beginFocus(this.player, seenWhole(device, window.innerWidth / window.innerHeight), createHatchUI({
        itemId: deviceId, roomId: World.activeRoomId(), desk: hatchDeskOf(this.furnitureGroups.get(deviceId)), people: () => this.spacewalkers(),
        fits: (said) => this.onFit?.(said), find: (item) => spotNear(this, item, findDevice(deviceId)?.front), edits: () => canEditRoom().ok,
      }));
      return;
    }

    if (device.kind === "fabricCutter") {
      deviceFocus.beginFocus(this.player, device, createCutterUI({
        itemId: deviceId, editsRoom: () => canEditRoom().ok, goTo: (id) => deviceFocus.releaseThen(() => this.requestDeviceFocus(id)),
      }));
      return;
    }

    if (device.kind === "workshop") {
      // 🏭 Worked on its own screen, like the cashier.
      const group = this.furnitureGroups.get(deviceId);
      deviceFocus.beginFocus(this.player, device, createWorkshopUI({
        itemId: deviceId,
        screen: machineScreenOf(group),
        machine: workshopHandleOf(group),
        left: cargoLeft,
        editsRoom: () => canEditRoom().ok,
        bench: this.atBench(deviceId, "workshop"),
      }));
      return;
    }

    if (device.kind === "roulette" || device.kind === "craps") {
      // 🎲🎡 #226: no popup — the player plays on the 3D table from an open
      // standing slot (#76). The camera stands behind THAT slot looking over
      // the felt, so the rail in front of them (their chips) sits at the
      // bottom of the view; the house side (settings, manual roll/spin) rides
      // canEditRoom like every casino device.
      const stand = this.pickFreeStand(deviceId);
      const item = FURNITURE.find((i) => i.id === deviceId);
      // With no open, reachable stand the avatar keeps the device's own front,
      // but the player still needs a rail of chips and a camera: play from the
      // (non-operator) stand nearest where they are.
      let standIdx = stand
        ? Number(stand.id.slice(stand.id.lastIndexOf(":s") + 2))
        : null;
      if (standIdx === null && item) {
        const me = this.player.getPosition();
        const inv = ((4 - item.rot) % 4) as Rot;
        const p = rotXZ(me.x - item.pos.x, me.z - item.pos.z, inv);
        let best = Infinity;
        (FURNITURE_DEFS[item.kind].stands ?? []).forEach((t, i) => {
          const d = Math.hypot(t.stand.x - p.x, t.stand.z - p.z);
          if (!t.role && d < best) {
            best = d;
            standIdx = i;
          }
        });
      }
      const view = item && standIdx !== null ? tableStandView(item, standIdx) : null;
      const target: DeviceTarget = {
        ...device,
        ...(stand ? { front: stand.front, faceAngle: stand.faceAngle } : {}),
        ...view,
      };
      const ui = createCasinoTableUI({
        itemId: deviceId,
        game: device.kind,
        isHouse: () => canEditRoom().ok,
        stand: view ? standIdx : null,
        visual: this.casinoTableVisuals.get(deviceId) ?? null,
      });
      deviceFocus.beginFocus(this.player, target, ui);
      return;
    }

    if (device.kind === "slotMachine") {
      deviceFocus.beginFocus(this.player, device, createSlotMachineUI(this.slotMachineUIDeps(deviceId)));
      return;
    }

    // 🪙 Coin pusher (#135) — the DOM panel writes the player's drop request
    // (and the owner's door request); the operator settles them. The cabinet
    // mirrors the selected hole and the panel's messages, and lights every
    // settled drop by itself.
    if (device.kind === "coinPusher") {
      const visual = this.coinPusherVisuals.get(deviceId);
      deviceFocus.beginFocus(
        this.player,
        device,
        createCoinPusherUI({
          itemId: deviceId,
          onSelectedHoleChange: (hole) => visual?.setSelectedHole(hole),
          onMessage: (message) => visual?.showMessage(message),
        }),
      );
      return;
    }

    // 🎉 Party props. The cake carries the gated moment; the other two are
    // ungated (anyone may open a present or kill the music).
    if (
      device.kind === "cakeTable" ||
      device.kind === "giftBox" ||
      device.kind === "partySpeaker"
    ) {
      const deps: PartyDeviceDeps = {
        itemId: deviceId,
        myPub: () => getIdentityPub(),
        myName: () => getPlayerName(),
        nameForPub: (pub) =>
          pub === getIdentityPub()
            ? getPlayerName()
            : getContact(pub)?.name ?? "a clone",
        canEdit: () => canEditRoom().ok,
        // v1 scope: the host picks the guest of honour from CONTACTS (plus
        // themselves) — the same source the share-offer recipient picker uses.
        // Naming a stranger who is standing right here needs the room's keyed
        // players map, which lives on the other side of the T0 seam.
        honourees: () => [
          { pub: getIdentityPub(), name: `${getPlayerName()} (me)` },
          ...listContacts().map((c) => ({ pub: c.pub, name: c.name })),
        ],
        onSlice: () => this.eat("cake"),
      };
      const ui =
        device.kind === "cakeTable"
          ? createCakeTableUI(deps)
          : device.kind === "giftBox"
            ? createGiftBoxUI(deps)
            : createPartySpeakerUI(deps);
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "robotDock") {
      // 🤖 #77C s3: program the dock's robot. Owner-gated (only the room owner
      // may set the routine); anyone can open it to see the current program.
      const ui = createRobotDockUI({
        itemId: deviceId,
        canEdit: () => canEditRoom().ok,
        modulesToTakeApart: () => this.dockingSystem?.modulesToTakeApart() ?? [],
        takeApart: (roomId) => this.dockingSystem?.takeApart(roomId) ?? null,
        // 🧬 From the day on that clones take anything, this is how to come by a vat.
        buildVat: clonesCost() ? (quad) => this.buildVat(quad) : undefined,
        loads: () => this.loadsHere(),
        roomInLine: () => this.dockLines.room(deviceId),
        lineTakes: (more) => this.dockLines.takes(deviceId, more, dockFloor(), this.robots),
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "departuresBoard") {
      // 🚏📋 The board's console: what it shows (all gates, or one gate's
      // ferries) and its rows now. Owner-gated like the robot console.
      const screen = this.wallScreens.get(deviceId) ?? null;
      const roomGates = () => Object.values(readDockGates());
      const ui = createDeparturesBoardUI({
        itemId: deviceId,
        canEdit: () => canEditRoom().ok,
        gateChoices: () => [
          ...roomGates(),
          ...(currentStation()?.berths ?? []).flatMap((b) => (b.gate !== undefined ? [b.gate] : [])),
        ],
        defaultGate: () => boardGate(null, roomGates()),
        // Dim the in-world screen while focused, as the terminal does (D0.4).
        onEngagedChange: (engaged) => screen?.setEngaged(engaged),
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "chalkboard") {
      // 🖍 The chalkboard: no panel. The session aims the pointer at the
      // board: chalk and eraser off the tray, press and hold to write.
      const ui = createChalkboardUI({ itemId: deviceId, handle: this.chalkboards.get(deviceId) ?? null });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "deskComputer") {
      // 🖥 The retro computer desk: its full-screen terminal comes up over
      // the focus view, the phone dock first (crtDeskUI.ts).
      const ui = createCrtDeskUI({
        itemId: deviceId,
        handle: this.crtDesks.get(deviceId) ?? null,
        builds: { desk: this.dockingSystem, roomId: () => World.activeRoomId() },
        people: () => this.peopleToName(),
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    if (device.kind === "corkboard") {
      // 📌 #315: a room board's panel — every note in full, the post box,
      // and the take-down / unpin / hide controls. The kind of board (open
      // corkboard or the owner's notice case) is its furniture kind's.
      const kind = boardKindOf(FURNITURE.find((i) => i.id === deviceId)?.kind);
      if (!kind) return;
      const screen = this.wallScreens.get(deviceId) ?? null;
      const ui = createBoardUI({
        itemId: deviceId,
        kind,
        onEngagedChange: (engaged) => screen?.setEngaged(engaged),
      });
      deviceFocus.beginFocus(this.player, device, ui);
      return;
    }

    // 📡 #258: no panel at the set. Its buttons are the SpacePhone's IR
    // BLASTER: a click on the set (or a walk-up press) aims the blaster at
    // it and opens the phone on its remote (main.ts), from a room still
    // being driven, on a set still in it.
    if (device.kind === "smartTv") {
      if (tvDriveArmed() && FURNITURE.some((i) => i.id === deviceId)) {
        (window as unknown as { __ssfAimTvBlaster?: (id: string) => void }).__ssfAimTvBlaster?.(deviceId);
      }
      return;
    }

    // 🕹 #193: the cabinet and its one game. A built-in game plays on the
    // cabinet's own screen (the UI only adds a key strip and keeps stray
    // clicks from releasing the focus mid-game); the owner's own game opens
    // the panel — INSERT COIN for P1 — and the stage the coin opens (the
    // emulator in a frame of our own), after the focus is released, as the
    // TV hands off to its theatre.
    if (device.kind === "arcade") {
      // The two-player cabinet has a stand per player (s0 = player 1):
      // walk to the free one, and its index is the seat. The double-wide
      // cabinet's four stands are its owner's own game's players (#242),
      // and its own game's (s0 = player 1): this page's seat's, else the
      // free station it walked up to or clicked, so the station is the
      // player number. Its built-in games, and the one-player cabinet, play
      // from the device front; the own game with no stand free, from the
      // front, to watch.
      const seats = this.arcadeSeats(deviceId);
      const builtIn = builtInEntry(readCabinet(deviceId).game) !== null;
      const own = seats === 4 && nativeEntry(readCabinet(deviceId).game) !== null;
      // The station clicked (or walked up to) is the player number.
      const at = click && seats === 4 ? wideClick(click.point, click.object) : undefined;
      const stand = seats === 2 ? this.pickFreeStand(deviceId)
        : own ? this.pickNativeSeatStand(deviceId, at)
          : seats === 4 && !builtIn ? this.pickArcadeSeatStand(deviceId, at)
            : null;
      const seat = stand ? Number(stand.id.slice(stand.id.lastIndexOf(":s") + 2)) : own ? null : 0;
      // 🕹 #345: a player at a station looks at the screen from in front of
      // their own controls, slightly left or right to its middle.
      const item = FURNITURE.find((i) => i.id === deviceId);
      const eye = stand && item && seat !== null ? arcadeSeatEye(item, seat) : null;
      const target: DeviceTarget = stand
        ? { ...device, front: stand.front, faceAngle: stand.faceAngle, ...(eye ? { eye } : {}) }
        : device;
      deviceFocus.beginFocus(this.player, target, this.arcadeCabinetUI(deviceId, "play", seat, seats === 2 ? 2 : 1));
      return;
    }

    if (device.kind === "airHockey") {
      // 🏒 #115: walk to a FREE end and play first-person from it. Stand slot
      // s0 is the cyan/a end (local −z), s1 the orange/b end (local +z) — the
      // template INDEX is the side, read from the `${itemId}:s${n}` slot id.
      // Every slot taken (or unreachable) falls back to the a end, matching
      // the other tables' fall back to the device front.
      const stand = this.pickFreeStand(deviceId);
      const standIdx = stand
        ? Number(stand.id.slice(stand.id.lastIndexOf(":s") + 2))
        : 0;
      const side = standIdx === 1 ? ("b" as const) : ("a" as const);
      // The def bakes side a's eye; side b's is its point reflection through
      // the table centre (anchor) — one def entry serves both ends, and the
      // focus camera still eases eye → look-at-anchor exactly as baked.
      const eye =
        side === "a"
          ? device.eye
          : new THREE.Vector3(
              2 * device.anchor.x - device.eye.x,
              device.eye.y,
              2 * device.anchor.z - device.eye.z,
            );
      const target: DeviceTarget = stand
        ? { ...device, front: stand.front, faceAngle: stand.faceAngle, eye }
        : { ...device, eye };
      const ui = createAirHockeyUI({ itemId: deviceId, side });
      deviceFocus.beginFocus(this.player, target, ui);
      return;
    }

    if (device.kind === "alligators") {
      // 🐊 #185: walk to the nearest FREE seat round the table (the
      // craps/roulette stand picker) and play first-person from it. The
      // stand template INDEX is the seat, read from the `${itemId}:s${n}`
      // slot id; every stand taken falls back to seat 0.
      const stand = this.pickFreeStand(deviceId);
      const seat = stand
        ? Number(stand.id.slice(stand.id.lastIndexOf(":s") + 2)) % IA_SEATS
        : 0;
      // The def bakes seat 0's eye; seat n's is that eye turned n·45° round
      // the table centre (anchor). Rotations commute, so turning the WORLD
      // offset is the same as turning the local one before the item's rot.
      const turn = (seat * 2 * Math.PI) / IA_SEATS;
      const ox = device.eye.x - device.anchor.x;
      const oz = device.eye.z - device.anchor.z;
      const eye = new THREE.Vector3(
        device.anchor.x + ox * Math.cos(turn) - oz * Math.sin(turn),
        device.eye.y,
        device.anchor.z + ox * Math.sin(turn) + oz * Math.cos(turn),
      );
      const target: DeviceTarget = stand
        ? { ...device, front: stand.front, faceAngle: stand.faceAngle, eye }
        : { ...device, eye };
      const ui = createAlligatorsUI({ itemId: deviceId, seat });
      deviceFocus.beginFocus(this.player, target, ui);
      return;
    }

    // The desk computer UI arrives with M3.
    showHint("This device is not operational yet.");
  }

  /**
   * Stable room id for per-room local state.
   * main.ts publishes the bootstrap roomId on join; before networking is up
   * (or when it fails) this falls back to the per-install default (getDefaultRoomId).
   */
  private static activeRoomId(): string {
    const id = (window as unknown as { __ssfRoomId?: string }).__ssfRoomId;
    return typeof id === "string" && id.length > 0 ? id : getDefaultRoomId();
  }

  /**
   * TR3 equip path for the trunk's panel (trunkUI.ts): recolor the local rig +
   * attach the outfit's accessory and persist to 'ssf-outfit' — the exact
   * path main.ts's applyOutfitById/__setOutfit runs at boot. Delegates to
   * main.ts's window handle when present so extensions of the boot path
   * (e.g. S2's players-map outfitId mirror) apply here for free; falls back
   * to direct rig application otherwise.
   */
  private applyLocalOutfit(outfitId: string): boolean {
    const viaMain = (
      window as unknown as { __setOutfit?: (id: string) => boolean }
    ).__setOutfit;
    if (typeof viaMain === "function") return viaMain(outfitId);
    const outfit = getOutfitById(outfitId);
    if (!outfit) return false;
    // Player keeps its rig private; reach through for this cosmetic path
    // (same escape hatch main.ts uses — frozen player/character public API).
    (
      this.player as unknown as { character: { setOutfit(o: OutfitDef): void } }
    ).character.setOutfit(outfit);
    saveOutfitId(outfitId);
    return true;
  }

  /**
   * Room-edit mode visual switch (E2 of #25): shows/hides the 1 m platform
   * grid while the RoomEditController is active.
   */
  public setEditMode(on: boolean): void {
    if (this.platformGrid) this.platformGrid.visible = on;
  }

  // ── 🧬 Clone-vat spawn choreography (owner request) ─────────────────────────

  /** The tank `prefer`, or the first one of the vat that is called so: my preferred
   *  vat when saved (spawnPoint.ts — the vat panel's "wake up here"). Else, or if
   *  that is gone, the first tank with a live handle, else null (vat-less room). */
  private findSpawnVat(prefer = preferredSpawnVat(World.activeRoomId())): {
    tank: VatTank;
    handle: CloneVatHandle;
  } | null {
    const tanks = tanksAmong(FURNITURE).filter(({ id }) => this.cloneVats.has(id));
    const tank = tanks.find(({ id }) => id === prefer) ?? tanks.find(({ item }) => item === prefer) ?? tanks[0];
    return tank ? { tank, handle: this.cloneVats.get(tank.id)! } : null;
  }

  /** 🎬 Where the vat a spawn would use stands, and which way its door faces
   *  (the arrival frames it, arrivalSequence.ts), or null in a room without one. */
  public getSpawnVatCentre(): { x: number; z: number; facing: number } | null {
    const found = this.findSpawnVat();
    return found ? { x: found.tank.x, z: found.tank.z, facing: found.tank.facing } : null;
  }

  /**
   * Run the full spawn ceremony at the room's clone vat: the avatar is held
   * inside the tube (squeezed to fit it — vatGauge.ts), the nutrient bath
   * drains and the empty tank is held a beat, the glass door spins open, and
   * the clone walks out through the doorway's hourglass gauge — then, once
   * it is clear of the door, the vat shuts and slowly refills behind it. Used
   * at boot (deferred via pendingVatSpawn), by the DEV RESPAWN button, and by
   * any future death flow. Returns false when the room has no vat (legacy
   * spawn applies). While others come out of the vats first (vatLine.ts), the
   * clone waits, unseen, and this is asked again each frame (waitForVat).
   */
  public respawnAtVat(): boolean {
    if (this.isMorphing || !this.findSpawnVat()) return false;
    const turn = this.vatTurn?.();
    const { tank, handle } = this.findSpawnVat(turn ?? undefined)!;
    if (turn === null) {
      if (this.vatWait > 0) return true;
      this.vatWait = ROOM_WAIT_MS / 1000;
      this.player.beginVatSpawn(tank, tank.facing);
      this.activeVatId = tank.id;
      this.player.mesh.visible = false;
      return true;
    }
    this.endVatWait();
    // The door faces local +z, rotated with the item: rot quarter-turns CCW
    // map onto facing angles (atan2(x, z)) one-for-one. The seal is armed
    // with the hold, so a cycle abandoned mid-drain shuts down at once.
    const seal = () => {
      handle.closeAndRefill();
      this.onVatStep?.("out", tank.id);
    };
    this.player.beginVatSpawn(tank, tank.facing, seal);
    this.activeVatId = tank.id;
    this.guestTurns.delete(tank.id);
    this.onVatStep?.("in", tank.id);
    handle.beginSpawnCycle(() => {
      // A released clone has already sealed the vat (which drops this
      // callback); belt and braces — never leave the door open and dry.
      if (!this.player.walkOutOfVat()) seal();
    });
    return true;
  }

  /** 🧬 The tanks in this room, in the order in which they are taken. */
  public vatIds(): string[] {
    return tanksAmong(FURNITURE).flatMap(({ id }) => (this.cloneVats.has(id) ? [id] : []));
  }

  /** 🧬 The player is in the room, and unseen until a vat is free. */
  public waitsForVat(): boolean {
    return this.vatWait > 0;
  }

  /** 🧬 Is it the player's turn now? One who has waited for too long steps out
   *  beside the vat: the line keeps nobody out of the game. */
  private waitForVat(deltaTime: number): void {
    this.player.mesh.visible = false; // the zoom shows it again on its way out of first person
    const left = this.vatWait - deltaTime;
    if (left > 0) {
      this.vatWait = left;
      if (this.respawnAtVat()) return;
    }
    this.endVatWait();
    this.player.stepOutBesideVat();
    this.onVatStep?.("gone", "");
  }

  private endVatWait(): void {
    if (this.vatWait === 0) return;
    this.vatWait = 0;
    this.player.mesh.visible = (window as any).multiScaleZoom?.getLevel?.() !== 1 && !deviceFocus.isActive();
  }

  /** 🧬 The tanks that others come out of drain, open, shut and fill here too. */
  private playGuestTurns(): void {
    const guests = this.vatGuests?.() ?? [];
    for (const [vatId, handle] of this.cloneVats) {
      const own = vatId === this.activeVatId && this.vatWait === 0 && !this.pendingVatSpawn;
      const guest = own ? undefined : guests.find((g) => g.vat === vatId && g.step === "in");
      const plays = this.guestTurns.get(vatId);
      if (guest && guest.who !== plays) {
        this.guestTurns.set(vatId, guest.who);
        handle.beginSpawnCycle(() => {});
      } else if (!guest && plays !== undefined) {
        this.guestTurns.delete(vatId);
        if (!own) handle.closeAndRefill();
      }
    }
  }

  /** 🧬 Another player's fox in a vat, as their own game draws it (Player's
   *  _applyVatPose): squeezed to fit the tank and its door, and pale for a while
   *  after. One in a tank without its turn there waits for it, or its player
   *  hasn't looked into the room yet: it is not seen. */
  private poseInVat(avatar: RemoteAvatar, guest: VatGuest | undefined): void {
    const { position: pos, scale } = avatar.rig.masterGroup;
    const far = (tank: VatTank): number => Math.hypot(pos.x - tank.x, pos.z - tank.z);
    const vat = tanksAmong(FURNITURE).filter((tank) => far(tank) < VAT_EXIT_ALONG).sort((a, b) => far(a) - far(b))[0];
    if (vat && guest?.step === "in" && guest.vat === vat.id) {
      const along = Math.max(VAT_HOLD_ALONG, (pos.x - vat.x) * Math.sin(vat.facing) + (pos.z - vat.z) * Math.cos(vat.facing));
      const squeeze = vatSqueezeAt(along);
      avatar.rig.holdStandardShape(true);
      avatar.rig.setPallor(1);
      scale.set(squeeze.horizontal, squeeze.vertical, squeeze.horizontal);
      pos.y = vatFloorY(along);
      avatar.paleFrom = performance.now();
      return;
    }
    if (vat && far(vat) < VAT_GLASS_R) avatar.rig.masterGroup.visible = false;
    if (avatar.paleFrom === undefined) return;
    scale.set(1, 1, 1);
    avatar.rig.holdStandardShape(false);
    const pallor = vatPallorAt((performance.now() - avatar.paleFrom) / 1000);
    avatar.rig.setPallor(pallor);
    if (pallor <= 0) avatar.paleFrom = undefined;
  }

  isPlayerActive(): boolean {
    // Device-FOCUSED counts as active: the avatar mesh is hidden then, but
    // the player still stands in the room (ticks keep flowing to peers, and
    // deferred seat/door/dest requests must still be routable).
    // FIRST PERSON (#49) counts as active for the same reason: zoom level 1
    // hides the local mesh (so we don't render inside our own head), but the
    // player still stands in the room — WASD must keep walking (the
    // camera-relative branch in input.ts), collision/BOUND still apply in
    // player.update, and movement ticks must keep flowing to peers. Without
    // this the mesh-visibility gate silently disabled all first-person WASD.
    const zoomView = (window as any).multiScaleZoom;
    const firstPerson =
      !!zoomView &&
      typeof zoomView.getLevel === "function" &&
      zoomView.getLevel() === 1;
    return (
      (this.player.mesh.visible || deviceFocus.isActive() || firstPerson) &&
      !this.isMorphing &&
      this.vatWait === 0
    );
  }

  private initializeDockingPorts() {
    this.dockingSystem = new DoorDockingPortSystem(this.platformGroup);
    this.dockingSystem.buildPorts();
    // 🛠️ What is made at a bench is put down beside it.
    this.dockingSystem.boxSpot = (bench) => (item) => spotNear(this, item, findDevice(bench)?.front);
    // 🚪 #159: the hull opens behind a door as its leaves part, follows its
    // frame when that moves, and heals once the leaves have shut or the door
    // is gone — see collectHullDoorOpenings.
    this.dockingSystem.onDoorApertureChange(() => {
      this.hullDoorsDirty = true;
    });
    // A morph restart lands here with a NEW system whose doors are all shut,
    // after createPlatform cut the hull from the old one's — re-check it.
    this.hullDoorsDirty = true;

    // Hook P2P sync routing events (Task: Room pairings over Yjs awareness)
    this.dockingSystem.onConnectionRequest((doorId, address) => {
      console.log(
        `[Docking Pipeline] Dispatching connection handshake: ${doorId} -> ${address}`,
      );
    });

    // #64: publish a completed local pairing to the shared `doors` doc so every
    // other user in the room reconciles it (sees the docked module + can enter).
    // completePairing is the sole setter of pairedSuccessfully, so this is the
    // single publish point; the reconcile path (applyRemotePairing) deliberately
    // does NOT fire this callback, so applying a remote pairing never re-publishes.
    this.dockingSystem.onPairingStatusChanged((doorId, status) => {
      if (status === "ACCEPTED") {
        const st = this.dockingSystem?.getDockingState(
          doorId as "north" | "south" | "east" | "west",
        );
        if (st?.connectedRoomAddress) {
          // #62 P2: an assembled chain publishes its geometry with the pairing
          // (absent on plain pairings — the legacy record shape, v0.30.x-safe).
          writeDoorPairing(doorId, st.connectedRoomAddress, {
            segments: st.segments,
            farDoor: st.farDoor,
            farWall: st.farWall,
            farLateral: st.farLateral,
            farYawDeg: st.farYawDeg,
            transient: st.transient, // #67 D2: guest berths carry the flag
            dockedAt: st.dockedAt, // ⚓ #163: a dock's stamp (re-dock rule)
          });
        }
      } else if (status === "REJECTED") {
        deleteDoorPairing(doorId);
      }
    });
  }
}
