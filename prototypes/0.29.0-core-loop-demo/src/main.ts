/**
 * StarStation Furlong - Core Loop Demo
 * Main entry point — orthographic camera + hybrid WASD / point-and-click nav.
 */

import { pickSettingsGear } from "./gearCardParts";
import * as THREE from "three";
import "./style.css";
import { updateDebugHUD, showHint } from "./hud";
import { renderWithFarPass, setFarEyeDistance, setFarPassSkyOnly } from "./farOrbitView";
import { cutterShot } from "./cutterView";
import { tickDigField } from "./digField";
import { oreTotal } from "./ore";
import { bindOreDoc } from "./oreDoc";
import { bindWaterDoc, vatTanksIn, vatsIn } from "./waterDoc";
import { toPickFrom, type Named } from "./crates";
import { bindCratesDoc } from "./cratesDoc";
import { leftForMe, type FindSpot } from "./cratesHere";
import { carriedNow, isNothing, leaveIn, leaveThings, takeAgain, tendLeft, type Stayed } from "./leftBehind";
import type { Held } from "./arms";
import { confirmMoves, settleMoves } from "./armsHere";
import { ArmsUI } from "./armsUI";
import { ReadingBar } from "./readingBar";
import { packLook, type PackLook } from "./backpack";
import { worn } from "./closetHere";
import type { Garment } from "./garment";
import { readPack, subscribePack } from "./orePack";
import { bindMovesDoc } from "./movesDoc";
import { shareNews } from "./warehouse";
import { bindLoaderHere, loadOfFerry } from "./loaderHere";
import { bindWarehouseDoc } from "./warehouseDoc";
import { tendShare } from "./warehouseHere";
import { leftForYou } from "./cratePanel";
import { freightWords, restWords } from "./freight";
import { tendFreight } from "./freightHere";
import { tendPay } from "./payHere";
import { keepPackAppUp, renderPackApp } from "./packApp";
import { drawerNews } from "./drawers";
import { freeDrawerNear, tendDrawer } from "./drawersHere";
import { trunkNews } from "./trunks";
import { tendShelves } from "./shelfHere";
import { shelfNews } from "./shelfPanel";
import { tendTrunks } from "./trunksHere";
import { takenWords } from "./sacks";
import { tendSacks } from "./sacksHere";
import { goToSack } from "./sackUI";
import { swapWords } from "./swapPanel";
import { forgetNews, tellNews } from "./tellNews";
import { bindSwapsDoc, subscribeSwaps } from "./swapsDoc";
import { tendSwaps } from "./swapsHere";
import { tendMakes, tendSkills } from "./benchHere";
import { tendKnitting } from "./knittingHere";
import { bindKnittingDoc } from "./knittingDoc";
import { bindLoadsDoc } from "./loadsDoc";
import { tendLoads } from "./loadsHere";
import { bindSpinningDoc } from "./spinningDoc";
import { bindSuitDoc, setSuitWearers } from "./suitDoc";
import { bindRadioDoc, radioKeyFor, tellRadioKey } from "./radioDoc";
import { getRadio, getRadioSound, initRadio } from "./radioSet";
import { isSignedBy } from "./signedOnce";
import { renderRadioApp } from "./radioApp";
import { mountRadioCorner, pressRadioKey } from "./radioReadout";
import { chestOf } from "./radioPanel";
import type { ChestRadio } from "./suitBuild";
import type { RadioPlace } from "./radioHere";
import { subscribeSuitOn, suitAt, suitOn, tendSuit } from "./suitsHere";
import { missingOf } from "./suit";
import { setOutside, setSuitless, tendAirlock } from "./airlockHere";
import { isWalkTick, ownWalk, readWalkTick, walkTick } from "./walkTick";
import { tendSpinning } from "./spinningHere";
import { bindSewingDoc } from "./sewingDoc";
import { tendPiles } from "./pilesHere";
import { ON_WALLS, tendPosters } from "./postersHere";
import { bindGuestsDoc } from "./guestsDoc";
import { tendGuests } from "./guestsHere";
import { newGuestsWords } from "./guestsPanel";
import { tendSewing } from "./sewingHere";
import { stockSaid, type Stock } from "./machining";
import { bindMachiningDoc } from "./machiningDoc";
import { tendMachining } from "./machiningHere";
import { spotForMat } from "./swapMatFloor";
import { sideFor } from "./swaps";
import { findSpawnSpot, placementGate, spotAhead, spotAtHand, spotFacingPlayer, spotForRug, spotOnWall, type SpawnSpot } from "./spawnSpot";
import { bindIceFuelDoc } from "./iceFuelDoc";
import { bindTapsDoc } from "./tapsDoc";
import { bindHosesDoc, hoseNewsIn, subscribeHoses } from "./hosesDoc";
import { createHoseFlow } from "./hoseFlow";
import { hosesHere } from "./hosesHere";
import { settleIceFuel } from "./iceFuelHere";
import { setWaterBeside, settleWater, waterBeside, waterMoved, waterOwed } from "./waterHere";
import type { World } from "./world";
import type { InputManager } from "./input";
import { isFormFieldTarget } from "./typingFocus";
import type { MadeKind } from "./ore";
import type * as Y from "yjs";
import { encodeStateVector } from "yjs";
import { NetworkProvider } from "./network/NetworkProvider";
import { clearFaucetRoom, closeFaucetRoom, failFaucetRequest, formatMojos, latestFaucetStatus, latestWalletError, openFaucetRoom, parseFaucetReply, setFaucetReply, subscribeFaucet } from "./faucetDish";
import { qrSvg } from "./qrCode";
import {
  acceptNodeCard,
  bridgeMemberHints,
  cardsForPass,
  collectMemberHints,
  latin1Json,
  mergeMemberHints,
  nodeSharesCard,
  normalizeMemberHint,
  normalizeStringArray,
  ownNodeRecord,
  passageReading,
  readNodeCard,
  readShareCard,
  roomIsPublicSpace,
  roomPostureProbe,
  routeHint,
  setShareCard,
  type PostureSources,
  withPassCards,
  withPassRoutes,
  writeNodeCard,
} from "./network/roomCap.ts";
import { YjsSync } from "./network/YjsSync";
import {
  packTick,
  unpackTick,
  unpackAddressedTick,
  encodeStandingYaw,
  tickKind,
  TICK_KIND_MOVEMENT,
  TICK_KIND_ALLIGATORS,
  ADDRESSED_TICK_BYTES,
  TICK_BYTES,
  type MovementTick,
  type ContactCard as NodeContactCard,
  type RoomBootstrap,
  type RoomMemberHint,
} from "./network/protocol";
// 🏒 #115: air-hockey game traffic shares the movement datagram lane,
// discriminated by flags bits 6–7 — see the onTick dispatch + sender wiring.
import {
  routeAirHockeyTick,
  setAirHockeySender,
} from "./airHockeySession";
// 🐊 #185: insatiable-alligators heads and balls ride lane kind 3.
import {
  routeAlligatorsTick,
  setAlligatorsSender,
} from "./alligatorsSession";
// 🕹️ Shared arcade games: their pad bytes ride lane kind 1 as a subtype.
import { routeArcadeTick, setArcadeSender } from "./arcadeNesSession";
import { routeNativeArcadeTick, setNativeArcadeSender } from "./arcadeNativeSession";
import { isArcadeTickFlags } from "./arcadeNet";
import { MultiScaleZoomView, setCameraModeLock } from "./zoom";
import { initCameraRig, rotatedLevelOffset, updateCameraRig } from "./cameraRig";
import { getOutfitById, loadSavedOutfitId, saveOutfitId } from "./outfits";
import { laneFromEnvelope, laneOfPeerId, looksByLane, type PeerDress } from "./peerLooks";
import { DEFAULT_LOOK, cleanLook, loadSavedLook, lookParts, lookToArray, saveLook, type FoxLook } from "./foxLook";
import { deviceFocus, isDeviceFocusActive } from "./deviceFocus";
import { pickPiece, type PieceHit } from "./firstPersonPick";
import { wheelPixels, wheelTargetZooms, type FovZoom } from "./firstPersonZoom";
import {
  getPlayerId,
  getPlayerName,
  setPlayerName,
  PLAYER_NAME_MAX_LENGTH,
  getDefaultRoomId,
  getStationOwnerId,
} from "./identity";
import {
  getIdentityPub,
  getIdentityFingerprint,
  signIdentity,
  signNameCert,
  verifyNameCert,
  verifyIdentity,
  exportRecoveryKey,
  importRecoveryKey,
  ysyncSigner,
  hasStoredIdentity,
  enableFastStrictChecks,
} from "./keypair";
import {
  bindTreasuryDoc,
  readChainSyncStatusResult,
  readPolicyCacheResult,
  readProposalResult,
  readProposalPayloadResult,
  readRegistrationResult,
  readRoomBindingResult,
  readWindowsCacheResult,
  scanCheckpoints,
  scanProposals,
  scanSigningSessions,
  scanVotes,
  subscribeTreasury,
  treasuryDocBound,
} from "./treasuryDoc";
import { treasuryNetwork } from "./treasuryNetwork";
import {
  approvalsView,
  balanceView,
  bindingStanding,
  type BindingStanding,
  boardThresholdFor,
  boardView,
  cursorPastEnd,
  displayHeight,
  droppedRecordsNote,
  formatHeight,
  governanceRuleFor,
  pageRange,
  pagerNeeded,
  payloadView,
  phaseLabel,
  proposalKindLabel,
  proposalPhase,
  proposalRows,
  companyScope,
  type FundingReadAccess,
  TREASURY_LABEL,
  TREASURY_MUTED,
  roomFundingView,
  scopeCheckpoints,
  scopeProposals,
  scopeSessions,
  advanceCursorPair,
  missingProposalNote,
  retreatCursorPair,
  shareClassViews,
  shortId,
  syncView,
  trustTag,
  voteTallyView,
  windowsView,
} from "./treasuryView";
import { roomEdit, setRoomEditPermission, setEditWorldProvider, canEditRoom, holdsRoomDeed, settleCupolaConflicts, settleRoomPanels, forgetRoomPanels, setRoomDeedCheck } from "./editMode";
// 🚀 #30 SH2 + SH3: the ship's own doc (fuel truth + flight state machine).
// Rebinds at the T0 seam alongside furniture / doors / games — see the
// bindShipDoc call below for the rebind rationale. flightArrived + findDest
// power the commander-side auto-advance (in-flight → redocking) that runs
// once/sec so a flight completes even if no one has the helm panel open.
import {
  bindShipDoc,
  flightArrived,
  hasShipRecord,
  readFlightRecord,
  subscribeShip,
  writeFlightRecord,
  readFuelLevel,
} from "./shipDoc";
// 🚀 #30 SH2 + SH3: the helm's REFUEL / DEPART / REDOCK writes are owner-
// gated at the UI (dev-phase posture, same as edit mode). setHelmOwnerCheck
// funnels the current-room owner predicate into the device UI.
import {
  arrivalNoteHere,
  cargoLeft,
  clearShipArrivalNote,
  findDevice,
  holotableStation,
  isShipReady,
  noteShipArrival,
  setDepartureBoardSource,
  setHelmOwnerCheck,
  shipFlightHere,
  shipFuelCapacity,
  tendMiners,
  watchMiners,
} from "./devices";
import {
  berthPassFor, completeArrival, dockedToStation, keepRestPlace, restAtRouteEnd, setBerthSeedResolver,
  shipPlaceId,
} from "./shipArrival";
// 🕹️ Free flight (issue 203): the coast watch and the shared pose.
import { keepStationPark, readFreePose, recoverFreeDock, settleFreeCoast } from "./freeFlightPilot";
// 🚏 Ferry routes (build notes A4): while a route runs unpaused its timetable
// is the ship's flight — the resolver below reads it, the 1 Hz watch stands
// aside for it and copies it back into the stored records when due.
import {
  installRouteFlight,
  onRouteWritten,
  raiseRouteFuelCeiling,
  readResolvedFlight,
  readEndedRun,
  readRouteCheckpoints,
  readRouteFlight,
  readShipRoute,
  resolveShipFlight,
  routeRulesFlightNow,
  settleRouteFlight,
} from "./shipRoute";
import { isRouteRunning, liveDockFrom, type LiveDockAt, type RouteWalkCache } from "./pilotRoute";
// 🚏📋 Departures boards (build notes A6, A9 item 7): each stop's berth room
// keeps a departures map its boards read (bound per join below); a rider's
// game publishes its ferry there after each of its own route writes
// (departuresWrite.ts, a background session like the far dock write), and
// the ship's planet summary carries the route's gate, next stop, departure
// and status so an all-gates board anywhere around the planet can show it.
import { bindBoardDoc, boardKindOf, mergeBoardView, refreshBoards, retryBoardView, setBoardDeps } from "./boardDoc";
import { bindChalkDoc, setChalkDeps } from "./chalkDoc";
import {
  bindDeparturesDoc,
  boardGate,
  readBoardSetting,
  readDepartureFerries,
} from "./departuresDoc";
import {
  boardView as departuresBoardView,
  ferryName,
  routePortGate,
  routeSummaryFields,
  type BoardDock,
  type BoardView,
} from "./departuresBoard";
import { createDeparturesPublisher, initDeparturesWrite, writeDepartures } from "./departuresWrite";
// 🚏🛟 A5: the route's keeper — docks and casts off a running ferry in every
// game in the ship's room, on the timetable's moments.
import { createRouteKeeper, routeRoomReady, sameStationReader } from "./routeKeeper";
// 🛰️ …which this game asks for until somebody who has the room answers.
import { ASK_FIRST_MS, roomAsk } from "./roomAsk";
// 🚏🤖 …and a station's gate keeper: a gate set to AUTO-DOCK FERRIES docks
// a ferry that calls with nobody aboard, through a background session to the
// ferry's room.
import { createGateKeeper } from "./gateKeeper";
import { isBusyAt, isFullAt } from "./gateLoader";
import { digEntry } from "./digStop";
import { parkedAmongRocks } from "./outpost";
import { gateRoom } from "./gateRoom";
import { ROOM_SESSION_OPEN_MS, openRoomSession, type RoomSession, type RoomSessionDeps } from "./roomSession";
import { createNeighbourWarmer, type WarmNeighbour } from "./neighbourWarm";
// 🛰️ Station keeping: a helm bolted into a station trims the station's orbit.
// Its trim record rides the room doc (bound beside the ship doc) and its
// burns are owner-gated with the helm's own commander predicate.
import {
  bindStationKeepingDoc,
  isBoltedIntoStation,
  readOrbitTrim,
  subscribeStationKeeping,
} from "./stationKeeping";
// 🪐 Per-planet summary: every room doc gossips a small record per station
// (with its trim) and per ship, so all clients around a planet fly the same
// orbits, and flight records written on another install still resolve here.
import {
  bindPlanetSummaryDoc,
  hostStationsFor,
  installKnownPlacesResolver,
  installTrimResolver,
  LEARNED_PREFIX,
  legEndFields,
  publishPlanetSummary,
  ROUTE_SUMMARY_REFRESH_MS,
  portableStationId,
  resolveStationAlias,
  shipsAroundPlanet,
  type ShipStatusInput,
} from "./planetSummary";
import {
  bindStationMoveDoc,
  cancelTowLeftBehind,
  installStationMoveResolver,
  isTowing,
  pinSettledArrivals,
  subscribeStationMove,
} from "./stationMove";
import { setStationHelmCommanderCheck } from "./stationHelm";
import { bindFlightComputerDoc, endFlightComputerSession, pilotGranted, setFlightComputerOwnerCheck, setHelmPresenceCheck } from "./flightComputerDoc";
import { setRoomStateArrivedCheck, setSoleCroupierPredicate, setTableInRoomPredicate, tableOfGameAmong } from "./croupier";
import { bindGamesDoc, readRoomOwnerKey } from "./games/gamesDoc";
import { bindCasinoDoc, isTableHeld, readChips } from "./casinoDoc";
import { leaveSlotMachineRoom } from "./slotCroupier";
import { leaveCoinPusherRoom } from "./pusherCroupier";
import { leaveComputedTables, setLocalFairOnlyStopped, setLocalHouse, setLocalHouseFold } from "./computedTable";
import { listenToRoom, noteRoomHeard } from "./roomHearing";
// 🎉 The party map — the birthday role plus per-prop candle/lid/music state.
import { bindPartyDoc, setPartyHostPredicate, setPartyIdentity } from "./partyDoc";
// 📺 #186: the smart TV — its records, the phone remote, the theatre, the
// room-level duties (lease renewals, the hand-back on leave).
import { bindTvDoc, setTvIdentity, setTvPageId, tvNow, tvWallNow } from "./tvDoc";
import { aimTvRemote, focusTvApp, renderTvPhoneApp, resolveArchiveFile, tvHasSomethingOn } from "./tvUI";
import { closeTvTheatre, openTvTheatre, setTvPictureOpener, setTvRemoteOpener, setTvTheatreDeps } from "./tvTheatre";
import { irBlink, isAiming, startAiming, stopAiming } from "./irBlaster";
import { isViewfinding, renderCameraApp, shootViewfinder, startViewfinder, stopViewfinder } from "./cameraApp";
import { parseFlightPlan, planChatText, setPlanSharer, type FlightPlan } from "./flightPlan";
import { holdPlanCardFocus, keepPlansAppUp, planChatCard, renderPlansApp, wirePlanCardKeys, type PlansFor } from "./flightPlansApp";
import { isPhoneDocked, setPhoneDockHost } from "./phoneDock";
import { requestShot, servePendingShot, shotPending } from "./cameraShot";
import { addShot } from "./filmRoll";
import { forgetMediaConsent, setNodeMediaOrigin, setOwnMediaOrigins } from "./tvConsent";
import { setBlobLaneNode, setBlobLaneRoom } from "./blobLane";
import { parseNodeFingerprint } from "./nodeFingerprint";
import type { LocalFingerprint } from "./nodeFingerprint";
import { BANK_WALLET_BUTTON_ID, bankWalletView, receiveNote, registryChiaLine, turnSsfWallet } from "./bankWallet";
import type { ChiaNetwork } from "./chiaNetwork";
import {
  BACKUP_COPY_ID, BACKUP_GRID_ID, BACKUP_ID, BACKUP_IDLE, BACKUP_LATER_ID, BACKUP_SAVED_ID, BACKUP_SHOW_ID,
  BACKUP_WINDOW_ID,
  afterAddressCopy, afterCopy, afterWipe, applyReveal, applySave, armSave, backupGridHtml, backupMode, backupPageKind,
  bankBackupView, clipboardWipeDue, closeBackupPanel, copyStays, copyWords, freshTap, heldKeyRepeat, hideWords,
  markWordsSaved, openBackupPanel, opensAfterTurnOn, reconcileBackupUi, resetBackupUi, revealWords, runBackupWindow,
  startReveal, startSave, wipeClipboard, wipeWanted, wordsExpireIn, CLIPBOARD_WIPE_MS,
} from "./bankBackup";
import type { BankBackupUi } from "./bankBackup";
import { hasNativeShell, openBackup, type NativeBackupAnswer } from "./nativeShell";
import { phoneBookIconSvg, phoneBookIndicator } from "./phoneBook";
import { CHIA_LANE_BUTTON_ID, chiaLaneRow, laneKeyRepeat, laneTurnOf, shareCardFeedback, turnChiaLane } from "./chiaLane";
import { LIST_ME_BUTTON_ID, listMeRow, listMeStands, listMeTarget, listMeTurnOf, turnListMe, type ListMeTarget } from "./listMe";
import {
  FIND_ME_ASK_AGAIN_MS, FIND_ME_ASKED_KEY, FIND_ME_BUTTON_ID, FIND_ME_HINT, FIND_ME_LATER_ID, FIND_ME_PANEL_ID, findMeAsked, findMeDone, findMeEndHint, findMeFailureStands,
  findMeLater, findMeLeft, findMeNeeds, findMeRoom, findMeScrollTop, findMeView, findMeWordsLeft, invitesByCard, letFriendsFindMe, markFindMeAsked, wordsOwed,
  type FindMeFailure, type FindMeRoom, type FindMeRoomNow, type FindMeTurn, type FindMeWords,
} from "./findMe";
import { BEACON_BUTTON_ID, beaconRow, beaconStands, beaconTarget, beaconTurnOf, turnBeacon, type BeaconTarget } from "./beaconSwitch";
import { FAIR_ONLY_BUTTON_ID, fairOnlyArm, fairOnlyArmOf, fairOnlyRow, fairOnlyStands, fairOnlyTurnOf, FAIR_ONLY_NOT_CONFIRMED, turnFairOnly, type FairOnlyArmed } from "./fairOnlySwitch";
import type { ChiaLaneTurn } from "./chiaLane";
import { isFlightKey } from "./freeFlightStick";
import { armTvDrive, isTvKind, leaveTvRoom, tvDriveArmed, tvLabel } from "./tvSession";
// 🕹 #193: the arcade cabinet — its records, and the stand-up on leave.
import { bindArcadeDoc, setArcadeEjectPredicate, setArcadeHostPredicate, setArcadeIdentity } from "./arcadeDoc";
import { leaveArcadeRoom } from "./arcadeSession";
import { closeArcadeStage } from "./arcadeStage";
import { ARCADE_CABINET_KINDS, FURNITURE } from "./furniture";
import { setMapHologramBuilder } from "./furniture";
import { buildMapHologram } from "./mapHologram";
import { setSparkProvider } from "./mapHologramSplats";
import { initMarketBoard } from "./marketBoard";
import { tendMarket } from "./crtMarketApp";
import { isSoldHere, tendPaid, tendStall } from "./dealHere";
import { askWords, tendAsks } from "./marketAsks";
import { tendHomes } from "./homesHere";
import { newsToTell, tendShares } from "./sharesHere";
import { jobWords, tendJobs } from "./jobsHere";
import { initFares, type FareDeps } from "./faresHere";
import { initBlueprints } from "./blueprintsHere";
import { initFaxes, tendFaxes } from "./faxHere";
import { faxNews } from "./faxPanel";
import { hearPrinter } from "./printerSound";
import { initRideGates, passFromRide } from "./rideGates";
import { initRides, ridesNews, type RidesHere } from "./ridesApp";
import { bindStallDoc } from "./stallDoc";
import { paidNews } from "./stallPanel";
import { bindRobotDigDoc } from "./robotDigDoc";
import { bindRobotDoc, releaseOrphanedDocks, tendRobots } from "./robotDoc";
import { isMakeBuild, jobIdOf } from "./moduleBuild";
import {
  bindModuleBuildDoc, doorHeldBy, doorsHeld, hullBuilds, readRoomBuilds, subscribeModuleBuilds, tendModuleBuilds,
} from "./moduleBuildDoc";
import { newsOf, type BuildNews } from "./moduleBuildNews";
import { dropMint, keepMint, keptMint, keptMints, stampMints, type MintedModule } from "./mintedModules";
import { asWriter, firstVisitWriter } from "./firstVisit";
import { chipDotsHtml } from "./chipDisplay";
import {
  bindFurnitureDoc,
  seedFurnitureDefaults,
  migrateDefaultLayout,
  relocateLegacyDefaultVat,
  furnitureDocSize,
  subscribeFurniture,
  writeFurnitureItem,
  deleteFurnitureItem,
  placedFurnitureIn,
} from "./furnitureDoc";
import {
  seedRoomTemplate,
  findTemplate,
  setRoomThemeWriter, reconcileConcurrentAdds } from "./roomTemplates";
import {
  bindDoorsDoc,
  writeDoorPairing,
  readAllDoors,
  readAllDoorsWithPhysical,
  readDoor,
  readPhysicalDoors,
  doorsNeverWritten,
  hangBirthDoor,
  subscribeDoors,
  transactDoorWrites,
} from "./doorsDoc";
// ⚓ #163: the two-part docking adapter — dock facts for the transit mirror,
// and the far room's end of every DOCK / UNDOCK.
import { isDockChain, type ConnectorSegment } from "./adapter";
import { gateAdmits, mirrorMayWrite } from "./dockRules";
import { initFarDoorWrite, writeFarDock } from "./farDoorWrite";
import type { FarDockRequest, FarDockResult } from "./docking";
// 🚪🩹 The far-door correction compares a record's target room by id.
import { roomIdFromSeed } from "./stationAtlas";
// 🗺️✏️ #192: the holotable's BEAM INTO takes the pass this install holds.
import { beamAfterStepBack, beamPassFor } from "./stationPlan";
// ⚓ A station's public berth takes its door's pose from the atlas, and 🚀 a
// ship under way keeps its flight's place whatever it wears.
import { followsFlightRecord, setBerthPoseLookup } from "./stationDirectory";
// ⚓ DEPART remembers the dock into the station it leaves.
import { setBerthStationResolver } from "./shipArrival";
import {
  currentStation,
  dockedStationFor,
  isStationRoom,
  listStations,
  planetById,
  planetForRoom,
  registerStation,
  removeStation,
  setRoomStationResolver,
  setStationRoomSource,
  stationForRoom,
  stationRoomCause,
  type StationRecord,
} from "./stations";
// 🛰️ #30 SH3: ship destinations read the station record through this seam.
import { adriftPlace, directoryFromStationRecords, flightCapable, groundedBy, setStationDirectory, setStationRoomCheck } from "./stationDirectory";
import type { FurnitureItem, RoomTheme } from "./furniture";
import {
  addToLedger,
  removeFromLedger,
  ledgerHasRoom,
  moduleLedger,
  autoAcceptEnabled,
  mirrorSegments,
} from "./stationParts";
import {
  bindDoorPolicy,
  subscribeDoorPolicy,
  subscribeDoorPolicyRecords,
  dockGatesIfCompleteIn,
  dockPortsIn,
  gateAccessIn,
  readDockGates,
  readDockGatesIfComplete,
  readGatesInUse,
  mayNumberNewPort,
  readUnnumberedPorts,
  readDoorPolicy,
  takesGuestsIn,
  writeDoorPolicy,
} from "./doorPolicy";
import { bindDockAsks, newAsks, readDockAsks, subscribeDockAsks } from "./dockAsks";
import { askOverLine } from "./gateAsk";
import { createGateLink, installGateLink } from "./gateLink";
import type { FitSaid } from "./handFitting";
import { installSiteLine } from "./siteRooms";
import { createHoseUI } from "./hoseUI";
import { createAutoRefuel } from "./autoRefuel";
import { tanksNews, tendTanks } from "./tanksNews";
import { tellTanks } from "./tanksTold";
import { answerSays } from "./helmDocking";
import { bindExteriorDoc, readFittings, readHullPanels, readHullTanks, subscribeExterior } from "./exteriorDoc";
import {
  bindFloorPlan, roomPlanArrived, subscribeFloorPlan, readRoomDims, writeRoomDims, endCupolaWalls, lateralBefore, roomHalfExtents, type RoomDims,
} from "./floorPlanDoc";
import { physicalDoorPoseOrNull } from "./doorLayout";
import {
  bindDoorLayoutDoc,
  seedDoorLayoutSingle,
  doorLayoutDocSize,
  readAllDoorLayout,
  doorSetIsAuthoritative,
  doorSetIsMarkedEmpty,
  seedDoorLayoutEmpty,
  seedDoorLayoutDefaults,
  subscribeDoorLayout,
} from "./doorLayoutDoc";
import type { DoorWall, LegacyLayoutKind } from "./doorLayoutDoc";
import { isLegacyDoorLayoutKind } from "./doorLayoutDoc";
import { bindWindowLayoutDoc, subscribeWindowLayout } from "./windowLayoutDoc";
import { bindWallpaperLayoutDoc } from "./wallpaperLayoutDoc";
import { bindAirHockeyThemeDoc } from "./airHockeyThemeDoc";
import { bindDeskGearDoc, setDeskOwnerCheck } from "./deskGearDoc";
import {
  MAX_HOLDER_HINTS,
  bindHolderNodes,
  fileHolderNodeFromAfar,
  fileMyHolderNode,
  holderHintsHere,
  holderIsThisComputer,
  holderNodeTrust,
  holdersHere,
  listsThisComputer,
  othersKeepRoom,
  roomStateIn,
  sessionOnOwnNode,
  setListsThisComputer,
  setLocalHolderNode,
  subscribeHolderNodes,
  type SwitchStore,
} from "./roomHolders";
import { bindVentures, subscribeVentures } from "./ventures";
import {
  bindCompanyRoom,
  companyHere,
  companyInLink,
  initCompanyBooks,
  isCompanys,
  lentTo,
  letHere,
  lookFor,
  myCompanies,
  onBooksChange,
  tendCompanies,
} from "./companyBooks";
import { lookAt } from "./companyChain";
import type { Right } from "./companyBook";
import { bindRoomChanges, putBackWords, tendRoomChanges } from "./roomChangesDoc";
import { FIELD, PILL, closeCompany, companyBlocks, companyPage, companyRows, companyTap, companyTyped, heading, openCompany, paint, row, type Here } from "./companyView";
import {
  isDeedHolder,
  isRoomOwner,
  legacyOwnerMarker,
  ownerGateRefusal as ownerGateRefusalText,
} from "./roomOwner";
import { isDeedKey, isMadeRoomId, madeRoomId, plainRoomName, roomSalt } from "./roomDeed";
import { DEED_MAP, beginDeed, deedIn, deedMender, deedOwnerIn, giveDeed, keyByDeed, ownerKeyIn, plainOwnerKey, provenKey } from "./roomDeedDoc";
import { deedsLedger, upsertDeed, stampDeeds, type DeedEntry } from "./deeds";
import { createListExchange } from "./listTravel";
import { MODULES, arrivedLine, changedHands, myModule, sayOfModule, type MyModule } from "./myModules";
import { THINGS, myComputers } from "./myThings";
import { followChanges, learnThings, listThingsHere, thingsArrivedLine, type HereDeps } from "./myThingsHere";
import { nameOwner, onGoneAlong, takenOver, takesOver } from "./playersHere";
import { createChipsFollow } from "./chipsFollow";
import {
  becameTheirs,
  copyIsCurrent,
  giveUp,
  hasDeedHere,
  learnModules,
  listWhatIsHere,
  listedPass,
  listedSeed,
  moduleBuilding,
  moduleOf,
  myDeeds,
  nodesHere,
  theirsByList,
  withListedRoutes,
  type ModuleWay,
} from "./myModulesHere";
import { ownerWrite } from "./ownerWrites";
import {
  doneGoingHome,
  forgetHome,
  givenName,
  goingHome,
  homeOf,
  homeToFile,
  refreshHome,
  saveHome,
  savedHome,
  type PlayerHome,
} from "./playerHome";
import { noteVatUsed, vatsUsed } from "./vatHistory";
import { clonesCost } from "./cloneCost";
import { beamTerms, payForClone } from "./cloneHere";
import {
  askingWords, dearerWords, isReady, missedWords, offerLine, paysWords, signsWords, stayedThere, staysHere, staysThere, tookWords, unpaidWords, vatsToOffer, waitsHere, whyNoClone,
  type VatAnswer, type VatToOffer,
} from "./cloneTrip";
import { SILENT, coinsOf, setPayLane } from "./pay";
import { setSharesLane } from "./shares";
import { setOffersLane } from "./chiaOffers";
import { callOff, isOld, isPurchase, payNow, signFor, tendPurchases, type Fee, type Purchase } from "./purchases";
import { bindSales } from "./salesDoc";
import { tendTill } from "./salesHere";
import { VatAsker } from "./vatAsk";
import { moduleUnderWayIn } from "./ferryDoc";
import { planRoute, rideThere, travelFacts, type TravelHere, type TravelTarget } from "./travelHere";
import { TravelLine } from "./travelLine";
import { paintTravel } from "./travelPage";
import { travelView, type TravelView } from "./travelPlan";
import {
  backupInWords,
  backupPass,
  backupProblem,
  homePass,
  homeSeed,
  ownBackupInWords,
  readBackup,
  writeBackup,
  type HomePass,
  type LoadedBackup,
} from "./playerBackup";
import {
  TITLE_BUTTON,
  TITLE_BUTTON_QUIET,
  mountTitleStart,
  pressOnce,
  type OnwardRoom,
  type TitleStart,
} from "./titleStart";
import {
  lastRoomAt,
  noteLastRoom,
  putLastRoom,
  putLastRoomAt,
  readLastRoom,
  storedLastRoom,
  type LastRoom,
} from "./lastRoom";
import { HOME_NOTES_MAP, notePass, placeAtHome, readAtHome, type LastRoomNote } from "./lastRoomNote";
import {
  createHomeLine,
  createLastRoomKeeper,
  expectOthers,
  hearNote,
  hearNotes,
  lookForLastRoom,
  otherComputers,
  readDhtNotes,
  waitsForOthers,
  writeDhtNote,
} from "./lastRoomKeeper";
import { preferredSpawnVat, roomsWithSpawnVat, setPreferredSpawnVat } from "./spawnPoint";
import { playerAskedAt, playerAskedFor, playerIsIn, playerWaitsFor } from "./roomAsked";
import { RoomWait } from "./roomWait";
import { SETTLE_MS, VAT_LINE_MAP, VatPlace, vatHolders, waitLine, type LineMap, type VatGuest } from "./vatLine";
import { VAT_LOOK_MS, vatAskView, vatButtonView, vatTripStep, type VatTripFacts } from "./vatTrip";
import { addressBehind, type WayBack } from "./wayBack";
import {
  refreshExteriorView,
  setExteriorRoomId,
  setPlacementFramingRelease,
  showEnterRoomBubble,
  isExteriorActive,
  isExteriorOrbitView,
  exteriorModuleZoom,
  exteriorStationZoom,
  tickExterior,
} from "./exteriorView";
import {
  harvestIntoAtlas,
  isDismantled,
  cleanAtlasOwner,
  freeGateNumberHere,
  readAtlas,
  atlasComponent,
  bindStationAtlasDoc,
  noteGatesInAtlas,
  notePowerInAtlas,
  pushAtlasToDoc,
  subscribeSharedAtlas,
  seedAtlasDefaults,
  withSharedAtlasOf,
} from "./stationAtlas";
import { powerNewsHere } from "./powerHere";
import { gridHere, setGridHere } from "./powerState";
import { PLAYERS_TOLD_EVERY_MS, playersSaid } from "./air";
import { countPlayers, leaveAir, onlyStay, playersHere, setAirHere, setAirLook } from "./airState";
import { SNACK_S, type Eating, type SnackKind } from "./snack";
import { handedInWords } from "./ticketPanel";
import { SAID_MS, handedIn, hearOfTickets, type HandedIn } from "./ticketsHere";
import { airAndPowerAt } from "./stationAir";
import { co2ToTell, settleCo2 } from "./co2Here";
import { hydrogenToTell } from "./hydrogenHere";
// 🛰️ Default station: where a first run docks, and the layout it ships with.
import {
  DEFAULT_STATION,
  atlasForBundle,
  defaultStationAtlas,
  isFormerWelcomePass,
  isOfficialRoom,
  linkNamingNobody,
  withoutFormerPass,
} from "./defaultStation";
import {
  bootRoute,
  bootYields,
  clearWelcomePending,
  markWelcomePending,
  recoverLostLink,
  seekWelcome,
  seekingWelcome,
  startRetryDelayMs,
  welcomeArrivedLine,
  welcomeMarked,
  welcomeNodeLostLine,
  welcomePassAddedLine,
  welcomePassToKeep,
  welcomeRecordWithHeld,
  welcomeRetryLine,
  welcomeStateHere,
} from "./welcomeOnly";
import type { BootRoute, MarkStore } from "./welcomeOnly";
import {
  STEP_COLOR,
  ENTER_READY_NOTE,
  enterMode,
  enterNote,
  firstRunSteps,
  isReportEcho,
  newDialTally,
  noteDial,
  stepGlyph,
} from "./firstRunSteps";
import type { FirstRunFacts, ReportLog } from "./firstRunSteps";
import { focusInView, mountFoxChooser, nextTabStop, startingLook, type FoxChooser } from "./foxChooser";
import { ArrivalSequence, domArrivalScreen, waitingLine, type ArrivalFilm } from "./arrivalSequence";
import { CloningFilm, type FromRect } from "./cloningFilm";
// 🚶 FP click model: bare-floor clicks toggle free look, but seats stay
// clickable — the floor branch needs the seat hit test.
import { findSeatAt } from "./seats";
// 📟 Installed version for the Settings › Stats page (9th bump location).
import { APP_VERSION } from "./version";

/** 📟 Settings › Stats: this device's browser-store usage vs the chosen disk
 *  budget. navigator.storage.estimate() is the honest number available to a
 *  web app; the budget is advisory until a pruning slice enforces it. */
async function refreshStorageStats(): Promise<void> {
  const usageEl = document.getElementById("ssf-disk-usage");
  const fill = document.getElementById("ssf-disk-bar-fill");
  if (!usageEl) return;
  const fmt = (bytes: number) =>
    bytes >= 1024 ** 3
      ? `${(bytes / 1024 ** 3).toFixed(2)} GB`
      : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  try {
    const est = await navigator.storage?.estimate?.();
    const usage = est?.usage ?? 0;
    const budgetMb = Number(localStorage.getItem("ssf-max-disk-mb") ?? "1000");
    if (budgetMb > 0) {
      const budgetBytes = budgetMb * 1024 ** 2;
      const pct = Math.min(100, (usage / budgetBytes) * 100);
      usageEl.textContent = `${fmt(usage)} of ${fmt(budgetBytes)} budget`;
      if (fill) {
        fill.style.width = `${pct.toFixed(1)}%`;
        fill.style.background =
          pct >= 90 ? "#FF8A80" : pct >= 70 ? "#FFB300" : "#3E92B8";
      }
      (usageEl as HTMLElement).style.color = pct >= 90 ? "#FF8A80" : "#f0c060";
    } else {
      usageEl.textContent = `${fmt(usage)} · no budget${est?.quota ? ` (device allows ${fmt(est.quota)})` : ""}`;
      if (fill) {
        fill.style.width = est?.quota
          ? `${Math.min(100, (usage / est.quota) * 100).toFixed(1)}%`
          : "0%";
        fill.style.background = "#3E92B8";
      }
      (usageEl as HTMLElement).style.color = "#f0c060";
    }
  } catch {
    usageEl.textContent = "unavailable in this browser";
  }
}
import {
  initChatBubbles,
  spawnChatBubble,
  updateChatBubbles,
  clearChatBubbles,
} from "./chatBubbles";
import { initRobotVoice } from "./robotVoice";
import {
  restoreRoomSnapshot,
  attachRoomCache,
  type RoomCacheHandle,
} from "./roomCache";
import {
  initRoomPasses,
  addPass,
  listPasses,
  passState,
  subscribePasses,
  setActivePassRoom,
  removePass,
  askAgain,
  LOAD_TIMEOUT_MS,
  passName,
  passDoc,
  passRoomInfo,
  passSeed,
  type PassState,
} from "./roomPasses";
import {
  initContacts,
  listContacts,
  listFriends,
  subscribeContacts,
  contactFingerprint,
  encodeMyCard,
  addContactFromCard,
  addContactFromRoomEntry,
  setFriend,
  removeContact,
  getContact,
  isDiscoverable,
  setDiscoverable,
  reconstructCard,
  type ContactCard,
} from "./contacts";
import {
  makeIntroductions,
  ingestIntroduction,
  type Introduction,
} from "./introductions";
// 📤 Transfer offers (brainstorming/transfer-offers-deeds-shares.md): signed,
// portable deed transfers — cut anywhere, redeemed standing at the module.
import {
  bindOffers,
  subscribeOffers,
  makeOffer,
  encodeOffer,
  decodeOffer,
  offerFileName,
  redeemDeedOffer,
  outdated,
  revokeOffer,
  offerMark,
  listOfferMarks,
  offersMade,
  recordOfferMade,
  dropOfferMade,
  settleDeedInDoc,
  standByOffers,
  type TransferOffer,
} from "./offers";
// 🤝 Co-present settlement: the maker hands a deed over from a shared room when
// the receiver can't travel to the module (offers.ts §4.1 amendment).
import {
  postSettleRequest,
  resolveSettleRequest,
  clearSettleRequest,
  readSettleRequest,
  listSettleRequests,
  subscribeSettleReq,
  buildSettleRequest,
  verifiedRequestOwner,
} from "./copresent";
import {
  initDirectMessages,
  openDm,
  sendMessage,
  readMessages,
  closeDm,
  dmRoomIdFor,
  dmRoomKeyFor,
  type DmSession,
  type DirectMessage,
} from "./directMessages";
import {
  initPeerStore,
  recordPeer,
  hintsFor,
  peerCount,
  listPeers,
  subscribePeers,
  getPeer,
  dialCandidates,
} from "./peerStore";
import { checkRoomChatLine, isOwnRoomChatLine, signRoomChatLine } from "./chatSign";
import { inviteChatCard } from "./chatInviteCard";
import { getCalls, initCalls } from "./calls";
import { nodeCallTransport } from "./callLink";
import { mountCallCard } from "./callCard";
import { callSound } from "./callAudio";
import { setFoxEditorHost } from "./foxEditor";
import { isVideoWindowUp } from "./crtVideoApp";
import {
  bindChatListingsDoc,
  initChatRooms,
  isBlocked,
  listBlocked,
  noteModuleChatChanged,
  onChatRoomsChange,
  setModuleChatSource,
  type ModuleChatLine,
} from "./chatRooms";

/** 💬 Redraws the phone's room chat (the session bound last sets it), for
 *  when the BLOCK list changes. */
let rebuildPhoneChatLog: (() => void) | null = null;

/** A signed room chat line from a player this computer BLOCKed. */
function fromBlocked(item: unknown, check: string): boolean {
  if (check !== "signed") return false;
  const key = (item as { key?: unknown } | null)?.key;
  return typeof key === "string" && isBlocked(key);
}

// 🔮 #251: the map table projects its hologram (furniture.ts builds the
// table; the hologram reads the stations and the atlas, which read furniture).
setMapHologramBuilder(buildMapHologram);

type RendererModule = typeof import("./renderer");

// Game state
let world: World;
let inputManager: InputManager;
let rendererApi: RendererModule | null = null;
let lastTime = performance.now();
let frameCount = 0;
let fpsUpdateTime = 0;
let hasEntered = false;
let controlsHintShown = false;
let multiScaleZoom: MultiScaleZoomView;
/** 🎬 The arrival a new player sees after BEGIN CLONING (arrivalSequence.ts),
 *  while it plays; null otherwise. */
let arrival: ArrivalSequence | null = null;

// ── Raycasting (point-and-click navigation) ───────────────────────────────────
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

// Sovereign real-time networking state (Sprint 3)
const networkProvider = new NetworkProvider();
(window as any).networkProvider = networkProvider;

/** 🔑 May a stranger walk into the CURRENT room? Decides whether its seed rides
 *  in the shared atlas (stationAtlas) and, since #231 N8, whether the node may
 *  publish an address under its key. An UN-MIGRATED room presents the four
 *  cardinal defaults everywhere else, so treat it the same here rather than
 *  making "never opened the door editor" mean "unreachable". A room that has
 *  DECLARED an empty door set is a different thing: nobody can walk in, so
 *  nobody should be handed its address either — that falls out of `some` over
 *  an empty list, which is exactly the fail-closed answer. With no doc bound
 *  yet the defaults read PUBLIC, which for N8 is the safe answer too. */
/** The room whose door-policy AND door-layout docs are the ones currently
 *  bound, or null between a leave and the next join's binds (see the N8 probe
 *  below: until this names a room, that room's passage is unknown → PUBLIC). */
let doorDocsBoundFor: string | null = null;
/** 🛰️ Did this join seed the room's replica from a copy this install kept that
 *  HELD the room's state (a cached snapshot taken while synced, or a warm
 *  neighbour's synced replica)? Then its door documents describe the room as
 *  last seen, and the posture probe may read them before the host's state
 *  arrives (#272 review round 4). A cached copy of a visit the host never
 *  answered does not count (round 5). Reset with `doorDocsBoundFor`. */
let roomReplicaSeeded = false;

function roomPassageIsPublic(): boolean {
  const ids = [...readAllDoorLayout().keys()];
  const doors = doorSetIsAuthoritative() ? ids : ["north", "south", "east", "west"];
  return doors.some((d) => readDoorPolicy(d).passage === "public");
}

// ⛓️ N8 (#231): the node learns from us whether a room is PUBLIC SPACE — the
// bundled welcome room, or a room anyone may walk into — and never publishes
// an address under such a room's key (anyone can derive its hint). Until the
// probe can answer, the cap says UNKNOWN (null on the wire): the node then
// publishes nothing under the key, as for PUBLIC, but may use the cards a
// private pass brought — file them, knock on the host — so a first visit whose
// every live route fails still finds the host (#272 review round 3); a pass
// MINTED before the answer still carries no card (`roomIsPublicSpaceNow`).
// The door docs the probe reads are globally bound and re-bound per join, and
// the first cap of a join goes out at connect, BEFORE the new room's docs are
// bound: so the probe only reads them once `doorDocsBoundFor` names this exact
// room (set right before the last of the two binds), and says UNKNOWN until
// then — never the previous room's doors for the new room. Nor the EMPTY
// replica of an uncached first visit (#272 review round 4): until the host's
// state lands its defaults read public, which is no reading, so the probe also
// waits for usable state (`stateUsable`: synced, or seeded from a replica this
// install kept) and the cap is re-sent when the state arrives.
// Re-stamped on every door-policy change AND every door-layout change (a door
// fitted with no policy record of its own takes the default, which is public,
// so a new door alone can open the room), and on every room bind, which
// notifies both; so a room flipping public/private reaches the node live
// whichever record flipped it. Each cap carries a sequence number, so one that
// left earlier but lands later cannot overwrite the current posture.
/** N8: is `roomId` public space as far as this session can tell right now?
 *  The cap's probe, and (#231 P6b) the pass minter's reason to carry no card. */
const postureSources: PostureSources = {
  bundled: (roomId) => roomId === DEFAULT_STATION.welcomeRoomId,
  docsBoundFor: () => doorDocsBoundFor,
  stateUsable: () => roomReplicaSeeded || roomStateArrivedNow(),
  passagePublic: roomPassageIsPublic,
};
function roomIsPublicSpaceNow(roomId: string): boolean {
  return roomIsPublicSpace(postureSources.bundled(roomId), passageReading(postureSources, roomId));
}
/** The cap's posture for `roomId`: public, private, or not known yet
 *  (#272 review round 3) — see `roomPosture`. */
const roomPostureNow = roomPostureProbe(postureSources);
networkProvider.setPublicRoomProbe(roomPostureNow);
networkProvider.setListedProbe(() => listsMyComputer());
// 🚪 A room the player has just asked for: its cap tells the node that they
// wait, so a knock for it is not held behind the node's own listing or its
// other knocks.
networkProvider.setAwaitedProbe(playerWaitsFor);
subscribeDoorPolicy(() => {
  void networkProvider.refreshRoomCap();
  refreshWarmNeighbours(); // 🚪🔥 a door made public or private
});
subscribeDoorLayout(() => {
  void networkProvider.refreshRoomCap();
  refreshWarmNeighbours(); // 🚪🔥 a door fitted or removed
});
// 🏒 #115: give the air-hockey session its outbound datagram seam. The
// provider is a boot-time singleton and sendTick self-gates on connection
// state (clean no-op offline), so one wiring here covers every room join.
setAirHockeySender((buf) => networkProvider.sendTick(buf));
setAlligatorsSender((buf) => networkProvider.sendTick(buf));
setArcadeSender((buf) => networkProvider.sendTick(buf));
setNativeArcadeSender((buf) => networkProvider.sendTick(buf));
// 🎡👂 A computed table forfeits a missing seed only from a page that has
// heard the room since the close came (computedTable heardThrough): from
// now on this page hears it by the ticks onTick hands it (below) and by
// the updates its casino doc applies from the room (casinoDoc). One wiring
// here covers every room join; a page that never heard anyone forfeits
// nothing, and its rounds void as ABANDON_MS runs out.
listenToRoom();
// Publish the per-install default room id early so pre-join readers of
// __ssfRoomId (world / roomInventory / devMenu local-state keys) get the unique
// home id rather than a shared literal (dev-stage collision fix). Overwritten
// with the actual room on join.
(window as any).__ssfRoomId = getDefaultRoomId();

// Keyed-identity Slice 1: expose the identity for verification + the recovery
// backup/restore flow (the polished UI lands with the Contacts app, Slice 3).
(window as any).__ssfIdentity = {
  getPub: () => getIdentityPub(),
  getFingerprint: () => getIdentityFingerprint(),
  exportRecoveryKey: () => exportRecoveryKey(),
  importRecoveryKey: (r: string) => importRecoveryKey(r),
  verifyNameCert,
};
// DM pair-derivation debug hook (deterministic room/key from a peer pubkey).
(window as any).__ssfDM = { roomIdFor: dmRoomIdFor, roomKeyFor: dmRoomKeyFor };
// 🕸️ Mesh peer-store debug hook (§7 M1).
(window as any).__ssfMesh = {
  count: () => peerCount(),
  list: () => listPeers(),
  hintsFor,
  // 🪐 Station records (stations.ts): list every station this install knows,
  // or pin one to a planet and orbit slot, e.g.
  //   __ssfMesh.registerStation({ id: 'l4-yard', name: 'L4 YARD',
  //     planetId: 'planet-sovereign', orbitSlot: 1, welcomeRoomId: 'home-…' })
  listStations: () => listStations(),
  // 'shared:' ids are reserved for stations learned from other installs
  // (planetSummary.ts), so a hand-made record never collides with one.
  registerStation: (rec: Parameters<typeof registerStation>[0]) =>
    typeof rec?.id === "string" && rec.id.startsWith(LEARNED_PREFIX) ? false : registerStation(rec),
  removeStation,
  // 🛰️ The default-station bundle: the connected component of the room you
  // are standing in (or of `roomId`), stripped of everything personal — see
  // the "Changing the default station" steps in defaultStation.ts.
  exportDefaultStationAtlas: (roomId?: string) =>
    JSON.stringify(
      atlasForBundle(
        readAtlas(),
        roomId ?? activeBootstrap?.roomId ?? DEFAULT_STATION.welcomeRoomId,
      ),
      null,
      2,
    ),
  // …and the link to the room you are standing in, which names no computer.
  exportWelcomeLink: () => (activeBootstrap ? linkNamingNobody(encodeBootstrapSeed(activeBootstrap)) : ""),
};
let yjsSync: YjsSync | null = null;
/** 🦊 The lane id this page's own ticks carry in the current session, as its
 *  node told it (peerLooks.ts), or null until told: written into our players
 *  entry so the room's other pages can dress our fox in our outfit. */
let myTickLane: string | null = null;
/** 🦊 The current room's players entries, by the lane each claims: the
 *  outfit and look a remote fox wears (peerLooks.ts `looksByLane`). */
let peerDress: Map<string, PeerDress> = new Map();
/** 💾 Tier A: the active room's snapshot writer (leaveRoom flushes + detaches). */
let roomCacheHandle: RoomCacheHandle | null = null;
// Session-epoch guard (issue #30 T0 review): every joinRoom() claims a fresh
// epoch and every leaveRoom() invalidates the current one. joinRoom re-checks
// the epoch after EACH await and unwinds if superseded — otherwise a rapid
// leave→join pair (double-clicked Use-link today, T1 transit tomorrow)
// interleaves two joins and the older one binds a live YjsSync to the newer
// session's transport/room.
let sessionEpoch = 0;
// Room leaves that can still send (leaveRoom). From when a leave gives up
// `yjsSync` until it has closed that sync to new writes, the old room's doc
// is still bound and what this client writes still goes out. The edit and
// croupier gates must not read that as "offline, so this client is alone"
// and hand it the old room. A leave lowers this once its sync's writer is
// closing, not once the close is done: a stalled transport can hold the close
// indefinitely, and a room joined meanwhile must not stay gated behind it.
let roomLeavesUnderWay = 0;
// Y.Doc lifecycle counter (issue #30 T0 verification aid): joinRoom()
// increments `created`, teardown increments `destroyed` once YjsSync.stop()
// has destroyed the doc. Live docs = created - destroyed and must never
// exceed 1. The counters themselves always run (so code paths don't fork);
// only the window handle is dev-gated. Nothing in gameplay reads either.
const ssfDocStats = { created: 0, destroyed: 0 };
if (import.meta.env.DEV) {
  (window as any).__ssfDocStats = ssfDocStats;
}
let localSeq = 0;
let lastTickSent = 0;
const seenPeers = new Set<string>();
let receivedTicks = 0;
// Remote-player liveness: last tick arrival per peer, swept in the game loop
// so ghost avatars despawn after silence (issue #22 follow-through).
const remoteLastSeen = new Map<string, number>();
const REMOTE_PEER_TIMEOUT_MS = 10_000;
const REMOTE_REAPER_SWEEP_MS = 2_000;
let lastReaperSweep = 0;
let pendingBootstrapOverride: RoomBootstrap | null = null;
/** 🔗 The in-flight ?seed= import (setupNetworkDetailsPanel): the raw pass is
 *  registered as the override synchronously, and bootstrapNetworking awaits
 *  this so it dials the BRIDGED form — an explicit link is never raced by the
 *  last-room resume or the default station (review of #156). */
let urlSeedImport: Promise<void> | null = null;
let activeBootstrap: RoomBootstrap | null = null;
/** 🛰️ "Is this a first run" — snapshotted before anything can lazily mint the
 *  identity seed, so the boot and the title screen agree (defaultStation.ts). */
const IS_FIRST_RUN_INSTALL = !hasStoredIdentity();
/** 🏠🧭 A room this page takes the player to: every boot goes there, and waits
 *  for it as a newcomer's waits for the welcome room (bootstrapNetworking). */
interface Bound extends PlayerHome {
  /** `home`: it is their home (#79). They were just loaded from a backup, or
   *  pressed START AT HOME on the title. `last`: they were last in it, on
   *  another computer of theirs (lastRoomKeeper.ts). */
  why: "home" | "last";
}
/** Null from the moment that room is here, and for everybody else. */
let bound: Bound | null = null;
/** …and its own state has reached this page. */
let boundReached = false;
/** 🧭 When the player was in the room this start goes by: the last one on this
 *  computer, or a later one on another (newsOfElsewhere). */
let startGoesBy = lastRoomAt();
/** 🛰️ Welcome only (welcomeOnly.ts): this page has seen the welcome room's
 *  shared state arrive. From then on the install is a returning one. */
let welcomeReachedThisPage = false;
/** 🛰️ The session (sessionEpoch) the seek's one loop runs for, so no
 *  session ever runs two (seekWelcomeIn). */
let welcomeSeekEpoch: number | null = null;
/** 🛰️ A pass the page was opened with (?seed=), as it was given: the room it
 *  names and the seed. An arrival at the welcome room by it keeps it in MY
 *  ROOMS (welcomePassForMyRooms). */
let suppliedUrlPass: { roomId: string; seed: string } | null = null;
/** 🛰️ Starts in a row that could not begin: paces the retry
 *  (startRetryDelayMs), and the line is said for the first only. */
let welcomeDockFailures = 0;
let welcomeRetryTimer: number | null = null;
/** 🛰️ The dial-failure advice was said once in the welcome room: the node dials
 *  there again and again, and computers of people nobody here knows. */
let welcomeDialFailureSaid = false;
/** 📞 The computers that the phone has said do not answer any more, and how many
 *  links there had been with each then: said once after each link. */
const goneSaid = new Map<string, number>();
/** What a player can do where two computers find no way to each other. */
const NO_WAY_ADVICE =
  "one side needs to forward UDP 44442 on their router (the node's default pinned port; SSF_IROH_PORT overrides) or use a relay (SSF_RELAYS).";
/** 🛰️ First run (firstRunSteps.ts): what the title screen shows of the search
 *  for the welcome room. The dial reports of the welcome room's session, by
 *  computer; whether a boot or the latest probe found this computer's node
 *  silent; and the title's own repaint, set only while the title shows the
 *  steps. */
const firstRunDial = newDialTally();
/** 🏠🧭 The same for the room this page takes the player to (titleStart.ts). */
let boundDial = newDialTally();
/** The last dial report heard for each computer: the node says a dial's end
 *  to the page that began it twice (firstRunSteps.ts `isReportEcho`), and the
 *  second copy of a failure is not said again on the phone. */
const dialReportLog: ReportLog = new Map();
let firstRunNodeSilent = false;
let firstRunRepaint: (() => void) | null = null;

/** 🛰️ The facts the title's steps are drawn from, as they stand now. */
function firstRunFactsNow(): FirstRunFacts {
  // Only a node that answered the latest probe: the last-known fingerprint
  // outlives a node that stopped (refreshLocalFingerprint keeps it for the
  // live sessions), and the title must not call that node running.
  const fp = localNodeLive ? localFingerprint : null;
  return {
    node: fp ? "up" : firstRunNodeSilent ? "down" : "unknown",
    chiaOff: fp?.chia_lane ? fp.chia_lane.off : undefined,
    wallet: fp?.chia_wallet?.state,
    // What the wallet may write is LIST ME's to say (listMe.ts): on, with
    // the listing held off by the node's environment, or off.
    listing: fp?.chia_listing ? (fp.chia_listing.on ? (fp.chia_listing.held ? "knocks" : "all") : "none") : undefined,
    dialing: firstRunDial.dialing.size,
    failed: firstRunDial.failed.size,
    linked: firstRunDial.linked,
    arrived: welcomeReachedThisPage,
  };
}

/** 🏠🧭 …and the facts of the way this page takes the player. */
function boundFactsNow(): FirstRunFacts {
  return {
    ...firstRunFactsNow(),
    dialing: boundDial.dialing.size,
    failed: boundDial.failed.size,
    linked: boundDial.linked,
    arrived: boundReached,
  };
}

/** 🌉 One `bridge` report from this computer's node: where its dial of
 *  another computer stands (dialing / connected / failed). The node sends it
 *  two ways: on the stream of the handshake that asked for the dial (the
 *  record's first computer, and any computer of the record the node was
 *  already linked to; YjsSync hands those over, `onOtherEnvelope`), and
 *  on a stream of its own to every page in the room (the record's other
 *  computers, and the dials the node starts by itself). Both end here.
 *
 *  📞 A `failed` with the node's mark `not_called` is no dial that failed:
 *  the node does not call that computer for now, since nobody answered its
 *  last call, and looks for it on the DHT instead (ssf-p2p-node/src/calls.rs).
 *  It says so once, where this page first names the computer, so that the
 *  title stops counting it as being dialed. One with the mark `linked_before`
 *  is a dial that failed, to a computer that was linked with this one since
 *  its node started, and the mark says how many times. */
function noteBridgeEnvelope(env: { kind?: string; payload?: string; room?: string }): void {
  if (env.kind !== "bridge" || typeof env.payload !== "string") return;
  try {
    const status = JSON.parse(atob(env.payload)) as {
      target?: string;
      status?: string;
      detail?: string;
      not_called?: boolean;
      linked_before?: number;
    };
    const shortTarget = (status.target ?? "").slice(0, 8);
    // 🛰️ The title's steps count the welcome room's dials by computer
    // (firstRunSteps.ts); another room's dials are not its business.
    if (env.room === DEFAULT_STATION.welcomeRoomId) {
      noteDial(firstRunDial, status.target, status.status);
      firstRunRepaint?.();
    }
    if (bound && env.room === bound.roomId) noteDial(boundDial, status.target, status.status);
    if (status.status === "dialing") {
      setNetworkRow(
        "network-bridge-status",
        `DIALING → ${shortTarget}…`,
        "#d4a84b",
      );
    } else if (status.status === "connected") {
      // The node counts the links from its own start, and it can be started
      // again under an open page.
      goneSaid.delete(status.target ?? "");
      setNetworkRow(
        "network-bridge-status",
        `LINKED ↔ ${shortTarget}`,
        "#00e676",
      );
      logToPhoneSystem(`🎉 P2P bridge linked to station ${shortTarget}…`);
      // The peer JUST linked — but our opening SyncStep1 fired before the
      // dial finished and was relayed to an empty neighbor set, so the host
      // never sent its (static) room state. Re-issue SyncStep1 now that the
      // host is a live neighbor to pull the roster / room name / furniture.
      // Mark the link first so the SyncStep2 this resync pulls is the one
      // that opens the post-link readiness gate (whenLinkedSynced) — the
      // arrival curtain + birth-door healing wait on THAT, not the empty
      // pre-link handshake.
      yjsSync?.markPeerLinked();
      yjsSync?.resync();
    } else if (status.status === "failed") {
      // 📞 Not called for now: counted above as a computer that nobody
      // answers for, and that is all. No dial was made, so there is none to
      // show as failed, and no router to give advice about.
      if (status.not_called === true) return;
      setNetworkRow(
        "network-bridge-status",
        `FAILED → ${shortTarget} (see node log)`,
        "#ff1744",
      );
      // The node tells every page of the room that a dial gave up, and the
      // page that began it on its own stream too: the second copy changes
      // nothing above and is not said again below.
      if (
        isReportEcho(
          dialReportLog,
          status.target,
          status.status,
          status.detail,
          Date.now(),
        )
      ) {
        return;
      }
      const why = status.detail ?? "unknown error";
      const inWelcome =
        activeBootstrap?.roomId === DEFAULT_STATION.welcomeRoomId;
      // 📞 One that was linked before has gone off as a rule: the node calls it
      // once when its link is lost, and looks for it from then on. There was a
      // way between the two then, so the advice about routers comes second. The
      // player knows nobody of the welcome room, where nothing is said of it.
      if (status.linked_before !== undefined) {
        const target = status.target ?? "";
        if (inWelcome || goneSaid.get(target) === status.linked_before) return;
        goneSaid.set(target, status.linked_before);
        logToPhoneSystem(
          `📴 ${shortTarget}… does not answer any more: ${why}. As a rule its game is closed. If it is open, ${NO_WAY_ADVICE}`,
        );
        return;
      }
      // 🛰️ In the welcome room the advice is said for the first failure
      // alone. For as long as nobody has let this one in, the node dials the
      // computers on the room's list there and those whose beacon is lit, up
      // to twenty after one read, and the player knows none of them. The
      // NETWORK row above shows every one.
      if (!inWelcome || !welcomeDialFailureSaid) {
        if (inWelcome) welcomeDialFailureSaid = true;
        logToPhoneSystem(
          `⚠️ P2P dial to ${shortTarget}… failed: ${why}. If both stations are behind home routers, ${NO_WAY_ADVICE}`,
        );
      }
    }
  } catch (e) {
    console.warn("Unparseable bridge status envelope:", e);
  }
}

/** 🛰️ Where the welcome mark is kept; null where storage is closed. */
function welcomeStore(): MarkStore | null {
  try {
    return window.localStorage;
  } catch {
    return null; // privacy mode: seeking lasts this page only
  }
}

/** This install has a module of its own; the id for one is there from the first
 *  start on. Whoever has been in it has its deed, or its place on the map where
 *  this computer became another player since. */
function ownModuleMade(): boolean {
  const roomId = getDefaultRoomId();
  return deedsLedger().some((d) => d.roomId === roomId) || !!readAtlas()[roomId];
}

/** 🧭 The room the player was last in, which a start goes back to
 *  (lastRoom.ts); null for one who has been nowhere and has no module. */
function lastRoomNow(): LastRoom | null {
  return readLastRoom({
    ownRoomId: getDefaultRoomId(),
    ownMade: ownModuleMade(),
    gone: isDismantled,
    decode: decodeBootstrapInput,
  });
}

/** 🛰️ Whether this install is still on its way to the welcome room
 *  (welcomeOnly.ts): a first run, or a later start of one that never arrived.
 *  `nowhere` is asked where a start is settled: the mark says it from then on. */
function welcomeSeeking(nowhere = false): boolean {
  return seekingWelcome({
    welcomeRoomId: DEFAULT_STATION.welcomeRoomId,
    homeRoomId: getDefaultRoomId(),
    firstRun: IS_FIRST_RUN_INSTALL,
    marked: welcomeMarked(welcomeStore()),
    reached: welcomeReachedThisPage,
    nowhere,
  });
}

/** 🛰️ This start goes to the welcome room, where that is the way ahead of an
 *  install that seeks it, or of a player with no room to go back to (`last`
 *  null). A page that has been there before has to reach it anew. */
function setOutForWelcome(last: LastRoom | null): void {
  if (!welcomeSeeking(last === null)) return;
  welcomeReachedThisPage = false;
  markWelcomePending(welcomeStore());
}
// 🛰️ The mark goes down here, in the same step as the first-run snapshot
// above and before anything can store the identity that makes the next start
// a returning one. A page closed at any later moment (while a ?seed= link is
// still being resolved through the local node, say) leaves an install that
// still seeks, never one with an identity and no mark, which would boot home.
// 🧭 A returning player with no room to go back to, and no module of their
// own, sets out for the welcome room too: none is made for them.
setOutForWelcome(lastRoomNow());
/** 🧬 The room that the player was last in on this computer, before this start: what they carry
 *  comes from there (leaveAtStart). */
const carriedFrom = readLastRoom({ ownRoomId: getDefaultRoomId(), ownMade: false, gone: isDismantled, decode: decodeBootstrapInput })?.roomId ?? null;
/** …and the home that they start at instead, if they pressed START AT HOME. */
let startsAtHome: string | null = null;
/** They have been in a room on this page. */
let startIsOver = false;
// 🏠🧭 Where this page takes the player: to where they were on another computer
// after they were here, or home, when they were just loaded from a backup. (A
// first run has neither, and asking would mint its key.)
if (!IS_FIRST_RUN_INSTALL) {
  setBound(homeFirst());
  const elsewhere = newsOfElsewhere();
  if (elsewhere) setBound(elsewhere);
}
let networkPanelInitialized = false;
let phoneOverlayInitialized = false;
// ── Adapter transit state (T1 of issue #30) ──────────────────────────────────
/** Re-entrancy latch: one transit at a time (the player can only stand in
 *  one vestibule, and the fade/join sequence must never interleave). */
let transitInProgress = false;
/** Settles when the swap under way ends (performRoomSwap); settled while none
 *  is. For what must wait a swap out instead of giving up (transitEnded). */
let transitEnds: Promise<void> = Promise.resolve();
/** 🪃 Where the player last walked in, and from where (wayBack.ts). In memory only. */
let wayBack: WayBack | null = null;
/**
 * 🚪🩹 A near-side record correction owed to a room we just LEFT. When the
 * arrival lands on a different door than the departure record named (the
 * record carried a wall-centre hypothetical's compass id, and the room hangs
 * that name elsewhere — or the named door was already taken), the record is
 * wrong about its own far end, and the exterior draws the vestibule into the
 * wrong door of the far room until it is fixed. Only one room doc is bound at
 * a time, so the fix waits here until the traveler is back in that room, then
 * rewrites farDoor/farWall/farLateral — and nothing else — if the record still
 * points at the room they arrived in. Session-scoped, like wayBack.
 *
 * Keyed by `${roomId}:${doorId}`, never a single slot: a correction owed to
 * room A must survive a later mismatched transit out of room B before the
 * traveler is back in A (review F4). Bounded; the oldest entry goes first.
 */
interface PendingFarDoorFix {
  roomId: string;
  doorId: string;
  targetRoomId: string;
  farDoor: string;
  farWall?: DoorWall;
  farLateral?: number;
  /** The far-end fields the record carried when this was queued. The repair
   *  is a compare-and-swap on them: if the record has since been corrected by
   *  anyone else — a peer's re-pair, another traveler's repair, the far side's
   *  mirror — that newer geometry wins and this stale note is dropped
   *  (review, round 5). */
  expect: { farDoor?: string; farWall?: DoorWall; farLateral?: number };
}
const pendingFarDoorFixes = new Map<string, PendingFarDoorFix>();
const MAX_PENDING_FAR_DOOR_FIXES = 32;
/**
 * Room ids minted by THIS client via PROVISION NEW MODULE or START BUILDING.
 * Transiting into one of them is a first-entry into a fresh room nobody
 * owns — it claims the room's defaults, so the provisioner becomes the owner.
 * Every other transit is a JOIN into someone else's room (false).
 */
const mintedRoomIds = new Set<string>();
/** 🏗️ What was chosen at the door panel when a module was provisioned
 *  (roomId → provision record). Read once at the new room's first claim to
 *  seed its layout instead of the lobby default. This session's; one minted
 *  at a door before a reload comes back from mintedModules.ts as it is first
 *  entered (performRoomSwap). */
const mintedRoomTemplates = new Map<string, MintedModule>();
/** 🏗️ The first visit to the room that was joined last, by what was picked for it
 *  (joinRoomAtEpoch): for one the player is in already. False where that is
 *  another room by now, or has an owner. */
let visitAsMaker: (pick: MintedModule) => Promise<boolean> = async () => false;

/** Staged room-list (issue #60): the passes manager is restored+warmed once,
 *  after the first join confirms the node is up. */
let roomPassesInited = false;

// Local node identity (fetched from the Rust node's fingerprint endpoint).
// Kept so the user can mint bootstrap links for friends even before any peer
// connection exists — this is how the first node of a sovereign network
// comes online: there is no server, only peers. Every player's node seeds
// for the network by default; only their connection can prevent it.
// The node's /api/fingerprint answer and its contract live in
// nodeFingerprint.ts (testable; main.ts runs the whole client on import).
let localFingerprint: LocalFingerprint | null = null;
const BOOTSTRAP_ADDRESS_STORAGE_KEY = "ssf-bootstrap-address";
const LEGACY_BOOTSTRAP_ADDRESS_KEY = "ssf-host-address";
const ROOM_KEY_STORAGE_PREFIX = "ssf-roomkey:";

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i]);
  }
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function generateRoomKeyB64(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/** The key this computer keeps for a room, if it has one. By itself it is good for
 *  the player's home here alone: of any other room it may be one that a game made
 *  up. */
function keptRoomKey(roomId: string): string | undefined {
  try {
    return localStorage.getItem(`${ROOM_KEY_STORAGE_PREFIX}${roomId}`) ?? undefined;
  } catch {
    return undefined;
  }
}

function getOrCreateRoomKeyB64(roomId: string, fresh = generateRoomKeyB64()): string {
  const storageKey = `${ROOM_KEY_STORAGE_PREFIX}${roomId}`;
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing) {
      return existing;
    }
    localStorage.setItem(storageKey, fresh);
  } catch {
    /* privacy mode: for this page alone */
  }
  return fresh;
}

function getLocalNodeHint(
  fingerprint: LocalFingerprint,
): RoomMemberHint | null {
  if (!fingerprint.iroh_node_id) return null;
  const relayHints = normalizeStringArray(fingerprint.iroh_relay_urls);
  const directHints = normalizeStringArray(fingerprint.iroh_direct_addrs);
  // #231 P6b: our node's own card, once it handed us one over the `card`
  // lane — only when it is THIS node's (a reinstalled node has a new id), and
  // only while the node still hands it out: the card is cached here, so a
  // node restarted with sharing off says so in its fingerprint (#272 review
  // round 3).
  const card = localNodeCard ?? readNodeCard();
  return {
    irohNodeId: fingerprint.iroh_node_id,
    irohRelayUrls: relayHints.length ? relayHints : undefined,
    irohDirectAddrs: directHints.length ? directHints : undefined,
    nodeCard: card && card.nodeId === fingerprint.iroh_node_id && nodeSharesCard(fingerprint) ? card : undefined,
  };
}

/** #231 P6b: the local node's contact card as last received this session. */
let localNodeCard: NodeContactCard | null = null;

// ── Network status rows (network details panel) ──────────────────────────────
function setNetworkRow(id: string, value: string, color?: string): void {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = value;
    if (color) (el as HTMLElement).style.color = color;
  }
}

/** Classify a hostname/IP into loopback / private (LAN) / public. */
function classifyAddress(hostname: string): "loopback" | "private" | "public" {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h === "::1" || h.startsWith("127."))
    return "loopback";
  const isV6 = h.includes(":");
  if (
    isV6 &&
    (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80"))
  )
    return "private";
  if (
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^169\.254\./.test(h) ||
    h.endsWith(".local")
  )
    return "private";
  return "public";
}

const ADDRESS_TYPE_LABEL: Record<ReturnType<typeof classifyAddress>, string> = {
  loopback: "LOOPBACK (this device only)",
  private: "LAN (private range)",
  public: "PUBLIC (internet)",
};

// ── R1 reachability readout ───────────────────────────────────────────────────
/** Node-side default iroh UDP pin — display fallback only; the fingerprint's
 *  `iroh_port` (the ACTUAL bound port, post random-port fallback) wins. */
const DEFAULT_IROH_UDP_PORT = 44442;

function reachabilityUdpPort(fp: LocalFingerprint | null): number {
  return fp?.iroh_port && fp.iroh_port > 0
    ? fp.iroh_port
    : DEFAULT_IROH_UDP_PORT;
}

/** 📖 The Phone Book icon in the SpacePhone's top bar (phoneBook.ts): is this
 *  node's latest connection information listed on Chia? Drawn from each
 *  fingerprint round beside the REACHABILITY row, and written out as the
 *  PHONE BOOK row of the Network rows, where keyboard and screen-reader
 *  users read it (the top bar's button is a pointer shortcut to views the
 *  home screen reaches anyway). Hidden while the node does not publish
 *  presence, or did not answer this round. The SVG is this page's own glyph
 *  in one of two fixed colours, never text from outside it. */
function renderPhoneBookIndicator(fp: LocalFingerprint | null): void {
  const ind = phoneBookIndicator(fp);
  setNetworkRow("network-phone-book", ind.row.value, ind.row.colour);
  const btn = document.getElementById("phone-chia-presence") as HTMLButtonElement | null;
  if (!btn) return;
  btn.hidden = !ind.visible;
  if (!ind.visible) return;
  btn.innerHTML = phoneBookIconSvg(ind.colour, ind.filled);
  btn.title = ind.title;
  btn.setAttribute("aria-label", ind.title);
  btn.dataset.state = ind.state ?? "";
  btn.dataset.opens = ind.opens ?? "";
}

/** ⛓️ The CHIA row's switch (chiaLane.ts): TURN CHIA OFF armed and waiting
 *  for CONFIRM, a turn in flight, and the last turn's failure. Opening the
 *  Network view disarms it and clears the failure; the node's own memory of
 *  the switch rides on its fingerprint. */
let chiaLaneArmed = false;
let chiaLaneTurning: ChiaLaneTurn | null = null;
let chiaLaneError: string | null = null;
/** When the switch last changed what it does: a tap within BANK_SETTLE_MS
 *  of that is the second half of a double-click or a held Enter, not a
 *  decision (bankBackup.ts `freshTap`, the Bank switch's rule). */
let chiaLaneChangedAt = 0;
/** What the switch did at the last render, so a change from any cause (a
 *  tap, a turn finishing, a fingerprint round) starts the settle time. */
let chiaLaneShownAct: string | null = null;

/** ⛓️ The CHIA row of the Network rows, from the node that answered the last
 *  probe (none while it does not: a stopped node's switch is not shown).
 *  Written with textContent, hidden and attributes only, never innerHTML, so
 *  focus stays on the one button whatever it says. */
function renderChiaLaneRow(): void {
  const row = chiaLaneRow(localNodeLive ? localFingerprint : null, { armed: chiaLaneArmed, turning: chiaLaneTurning, error: chiaLaneError });
  setNetworkRow("network-chia-lane", row.value, row.colour);
  const line = (id: string, text: string | null): void => {
    const el = document.getElementById(id);
    if (!el) return;
    // Emptied as well as hidden: the button's aria-describedby names these,
    // and a description is read from hidden text too.
    el.textContent = text ?? "";
    el.hidden = !text;
  };
  line("chia-lane-note", row.note);
  line("chia-lane-warning", row.warning);
  line("chia-lane-error", row.error);
  const b = row.button;
  if ((b?.act ?? null) !== chiaLaneShownAct) {
    chiaLaneShownAct = b?.act ?? null;
    chiaLaneChangedAt = performance.now();
  }
  const btn = document.getElementById(CHIA_LANE_BUTTON_ID) as HTMLButtonElement | null;
  if (!btn) return;
  const hadFocus = document.activeElement === btn;
  btn.hidden = !b;
  if (hadFocus && !b) {
    // A switch that went (a turn left nothing to offer) hands focus to its
    // view, not to the page behind the phone.
    const view = document.getElementById("phone-app-settings-network");
    view?.setAttribute("tabindex", "-1");
    view?.focus({ preventScroll: true });
  }
  btn.textContent = b?.label ?? "";
  btn.dataset.act = b?.act ?? "";
  btn.dataset.danger = b?.danger ? "true" : "false";
  if (b?.busy) {
    btn.setAttribute("aria-disabled", "true");
    btn.setAttribute("aria-busy", "true");
  } else {
    btn.removeAttribute("aria-disabled");
    btn.removeAttribute("aria-busy");
  }
}

/** 📖 LIST ME under the PHONE BOOK row (listMe.ts): armed and waiting for
 *  CONFIRM (for the network and the node whose warning was read, and no
 *  other: a fingerprint that names another disarms it), a turn in flight,
 *  and the last turn's failure. Opening the Network view disarms it and
 *  clears the failure; the node's own memory of the switch rides on its
 *  fingerprint. */
let listMeArmed: ListMeTarget | null = null;
let listMeTurning: "on" | "off" | null = null;
let listMeError: string | null = null;
/** When the switch last changed what it does (the CHIA switch's rule: a tap
 *  within BANK_SETTLE_MS of that is no decision). */
let listMeChangedAt = 0;
/** What the switch did at the last render. */
let listMeShownAct: string | null = null;

/** 📖 The note, switch, warning and error under the PHONE BOOK row, from the
 *  node that answered the last probe (none while it does not). Written with
 *  textContent, hidden and attributes only, never innerHTML, so focus stays
 *  on the one button from LIST ME to CONFIRM to LISTING. */
function renderListMeRow(): void {
  const fp = localNodeLive ? localFingerprint : null;
  const row = listMeRow(fp, { armed: listMeStands(listMeArmed, fp), turning: listMeTurning, error: listMeError });
  const line = (id: string, text: string | null): void => {
    const el = document.getElementById(id);
    if (!el) return;
    // Emptied as well as hidden: the button's aria-describedby names these,
    // and a description is read from hidden text too.
    el.textContent = text ?? "";
    el.hidden = !text;
  };
  line("list-me-note", row.note);
  line("list-me-warning", row.warning);
  line("list-me-error", row.error);
  const b = row.button;
  if ((b?.act ?? null) !== listMeShownAct) {
    listMeShownAct = b?.act ?? null;
    listMeChangedAt = performance.now();
  }
  const btn = document.getElementById(LIST_ME_BUTTON_ID) as HTMLButtonElement | null;
  if (!btn) return;
  const hadFocus = document.activeElement === btn;
  btn.hidden = !b;
  if (hadFocus && !b) {
    // A switch that went hands focus to its view, not to the page behind
    // the phone.
    const view = document.getElementById("phone-app-settings-network");
    view?.setAttribute("tabindex", "-1");
    view?.focus({ preventScroll: true });
  }
  btn.textContent = b?.label ?? "";
  btn.dataset.act = b?.act ?? "";
  btn.dataset.danger = b?.danger ? "true" : "false";
  if (b?.busy) {
    btn.setAttribute("aria-disabled", "true");
    btn.setAttribute("aria-busy", "true");
  } else {
    btn.removeAttribute("aria-disabled");
    btn.removeAttribute("aria-busy");
  }
}

/** 🔦 The BEACON row's switch (beaconSwitch.ts): armed and waiting for
 *  CONFIRM (for the network and the node whose warning was read, and no
 *  other: a fingerprint that names another disarms it), a turn in flight,
 *  and the last turn's failure. Opening the Network view disarms it and
 *  clears the failure; the node's own memory of the switch rides on its
 *  fingerprint. */
let beaconArmed: BeaconTarget | null = null;
let beaconTurning: "on" | "off" | null = null;
let beaconError: string | null = null;
/** When the switch last changed what it does (the CHIA switch's rule: a tap
 *  within BANK_SETTLE_MS of that is no decision). */
let beaconChangedAt = 0;
/** What the switch did at the last render. */
let beaconShownAct: string | null = null;

/** 🔦 Is the Network view on screen? A phone that is put away is only slid
 *  offscreen: its views keep their classes and a control in it keeps the
 *  focus, so it still takes Enter and Space (treasuryViewOnScreen). */
function networkViewOnScreen(): boolean {
  const view = document.getElementById("phone-app-settings-network");
  return Boolean(view && treasuryViewOnScreen(view));
}

/** 🔦 Drop an armed CONFIRM: the warning it stands under is no longer being
 *  read (the phone was put away, or a tap came from a phone that is). */
function disarmBeacon(): void {
  if (beaconArmed === null) return;
  beaconArmed = null;
  renderBeaconRow();
}

/** 🔦 The BEACON row of the Network rows and the note, switch, warning and
 *  error under it, from the node that answered the last probe (none while
 *  it does not). Written with textContent, hidden and attributes only,
 *  never innerHTML, so focus stays on the one button from LIGHT BEACON to
 *  CONFIRM to LIGHTING. */
function renderBeaconRow(): void {
  const fp = localNodeLive ? localFingerprint : null;
  const row = beaconRow(fp, { armed: beaconStands(beaconArmed, fp), turning: beaconTurning, error: beaconError });
  setNetworkRow("network-beacon", row.value, row.colour);
  const line = (id: string, text: string | null): void => {
    const el = document.getElementById(id);
    if (!el) return;
    // Emptied as well as hidden: the button's aria-describedby names these,
    // and a description is read from hidden text too.
    el.textContent = text ?? "";
    el.hidden = !text;
  };
  line("beacon-note", row.note);
  line("beacon-warning", row.warning);
  line("beacon-error", row.error);
  const b = row.button;
  if ((b?.act ?? null) !== beaconShownAct) {
    beaconShownAct = b?.act ?? null;
    beaconChangedAt = performance.now();
  }
  const btn = document.getElementById(BEACON_BUTTON_ID) as HTMLButtonElement | null;
  if (!btn) return;
  const hadFocus = document.activeElement === btn;
  btn.hidden = !b;
  if (hadFocus && !b) {
    // A switch that went hands focus to its view, not to the page behind
    // the phone.
    const view = document.getElementById("phone-app-settings-network");
    view?.setAttribute("tabindex", "-1");
    view?.focus({ preventScroll: true });
  }
  btn.textContent = b?.label ?? "";
  btn.dataset.act = b?.act ?? "";
  btn.dataset.danger = b?.danger ? "true" : "false";
  if (b?.busy) {
    btn.setAttribute("aria-disabled", "true");
    btn.setAttribute("aria-busy", "true");
  } else {
    btn.removeAttribute("aria-disabled");
    btn.removeAttribute("aria-busy");
  }
}

/** 🔒 The FAIR ONLY row's switch (fairOnlySwitch.ts), the beacon's rules: a
 *  turn armed and waiting for CONFIRM (for the node whose warning was read,
 *  and no other: a fingerprint that names another disarms it), a turn in
 *  flight, and the last turn's failure. Opening the Network view disarms it
 *  and clears the failure; the node's own memory of the switch rides on its
 *  fingerprint. */
let fairOnlyArmed: FairOnlyArmed | null = null;
let fairOnlyTurning: "on" | "off" | null = null;
let fairOnlyError: string | null = null;
/** When the switch last changed what it does (a tap within BANK_SETTLE_MS of
 *  that is no decision). */
let fairOnlyChangedAt = 0;
/** What the switch did at the last render. */
let fairOnlyShownAct: string | null = null;

/** 🔒 Drop an armed CONFIRM: the warning it stands under is no longer being
 *  read. */
function disarmFairOnly(): void {
  if (fairOnlyArmed === null) return;
  fairOnlyArmed = null;
  renderFairOnlyRow();
}

/** 🔒 The FAIR ONLY row of the Network rows and the note, switch, warning and
 *  error under it, from the node that answered the last probe (none while it
 *  does not). Written with textContent, hidden and attributes only, never
 *  innerHTML, so focus stays on the one button from TURN ON to CONFIRM to
 *  TURNING ON. */
function renderFairOnlyRow(): void {
  const fp = localNodeLive ? localFingerprint : null;
  const row = fairOnlyRow(fp, { armed: fairOnlyArmed, turning: fairOnlyTurning, error: fairOnlyError });
  setNetworkRow("network-fair-only", row.value, row.colour);
  const line = (id: string, text: string | null): void => {
    const el = document.getElementById(id);
    if (!el) return;
    // Emptied as well as hidden: the button's aria-describedby names these,
    // and a description is read from hidden text too.
    el.textContent = text ?? "";
    el.hidden = !text;
  };
  line("fair-only-note", row.note);
  line("fair-only-warning", row.warning);
  line("fair-only-error", row.error);
  const b = row.button;
  if ((b?.act ?? null) !== fairOnlyShownAct) {
    fairOnlyShownAct = b?.act ?? null;
    fairOnlyChangedAt = performance.now();
  }
  const btn = document.getElementById(FAIR_ONLY_BUTTON_ID) as HTMLButtonElement | null;
  if (!btn) return;
  const hadFocus = document.activeElement === btn;
  btn.hidden = !b;
  if (hadFocus && !b) {
    // A switch that went hands focus to its view, not to the page behind
    // the phone.
    const view = document.getElementById("phone-app-settings-network");
    view?.setAttribute("tabindex", "-1");
    view?.focus({ preventScroll: true });
  }
  btn.textContent = b?.label ?? "";
  btn.dataset.act = b?.act ?? "";
  btn.dataset.danger = b?.danger ? "true" : "false";
  if (b?.busy) {
    btn.setAttribute("aria-disabled", "true");
    btn.setAttribute("aria-busy", "true");
  } else {
    btn.removeAttribute("aria-disabled");
    btn.removeAttribute("aria-busy");
  }
}

/** ⛓️ The Network view's controls that ↑/↓ step through: its buttons (the
 *  CHIA switch, RETRY, the override's two), the drawer's summary that opens
 *  the address override, the two room switches and the override's text box.
 *  A disabled control cannot take focus, so it is no stop: a step onto it
 *  would leave focus where it was. */
const NETWORK_VIEW_STOPS =
  'button:not([disabled]), summary, input[type="checkbox"]:not([disabled]), input[type="text"]:not([disabled])';

/** ⛓️ The Network view by keyboard, the Bank's rule. Tab cannot do the
 *  traversal (the app reserves it as the phone's toggle and preventDefaults
 *  every press), so ↑/↓ move between the view's visible controls, wrapping,
 *  and from the view itself ↓ reaches the first. Opening the view lands
 *  focus on it. Enter and Space keep their own meaning: a button's click
 *  (the CHIA switch's held-key guard stays on the switch), a checkbox's
 *  toggle, the drawer opening. A hidden control is skipped: the CHIA switch
 *  while it offers nothing, the collapse chevron, the override while its
 *  drawer is closed. Nothing moves on a phone that is put away (a control
 *  left focused inside it still receives keys), with a modifier held
 *  (Shift+↑ selects in the text box), or on a select or a slider, whose
 *  arrows turn their own values. */
function networkViewKeydown(view: HTMLElement, e: KeyboardEvent): void {
  if (!treasuryViewOnScreen(view)) return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const target = e.target as HTMLElement | null;
  if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type === "range")) return;
  const stops = [...view.querySelectorAll<HTMLElement>(NETWORK_VIEW_STOPS)].filter(networkStopShown);
  if (stops.length === 0) return;
  e.preventDefault();
  const here = stops.indexOf(target as HTMLElement);
  const step = e.key === "ArrowDown" ? 1 : -1;
  stops[here < 0 ? 0 : (here + step + stops.length) % stops.length].focus();
}

/** ⛓️ Whether a control of the Network view is shown, so it can take
 *  focus. A browser that hides a closed drawer's contents with
 *  `content-visibility: hidden` (Chromium does, as the HTML rendering rules
 *  now say) still lays them out, so they have an offsetParent although
 *  they cannot take focus; checkVisibility says they are not shown. A
 *  browser without checkVisibility hides them with `display: none`, and
 *  offsetParent says so. */
function networkStopShown(el: HTMLElement): boolean {
  return typeof el.checkVisibility === "function" ? el.checkVisibility() : el.offsetParent !== null;
}

/** ⛓️ At a helm with the flight stick taken, the stick reads the arrows and
 *  Space in the window's capture phase, before the view's traversal could:
 *  the view is marked `data-stick-aside` while it is on screen, so a key
 *  pressed in it is the view's, and a flight key it was given goes no
 *  further to the world (tvUI.ts wireTvStick). The mark follows the view's
 *  class and the phone's, since the phone closes by many paths. */
function wireNetworkViewStick(view: HTMLElement): void {
  const sync = () => {
    if (treasuryViewOnScreen(view)) view.dataset.stickAside = "1";
    else delete view.dataset.stickAside;
  };
  const observer = new MutationObserver(sync);
  observer.observe(view, { attributes: true, attributeFilter: ["class"] });
  const phone = document.getElementById("spacephone-container");
  if (phone) observer.observe(phone, { attributes: true, attributeFilter: ["class"] });
  sync();
  view.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (treasuryViewOnScreen(view) && isFlightKey(e.code)) e.stopPropagation();
  });
}

/** ⛓️ Ask the node to turn Chia off (`off`, `keep`) or back on for its next
 *  start (`on`), then read its fingerprint again so the CHIA row, the Bank,
 *  the Phone Book row and the dish show what the node now holds, not what
 *  the page hoped. */
async function turnChiaLaneSwitch(turn: ChiaLaneTurn): Promise<void> {
  if (chiaLaneTurning) return;
  chiaLaneTurning = turn;
  chiaLaneArmed = false;
  chiaLaneError = null;
  renderChiaLaneRow();
  const turned = await turnChiaLane(localNodeOrigin, turn === "on");
  chiaLaneTurning = null;
  chiaLaneError = turned.ok ? null : turned.error;
  await refreshLocalFingerprint();
  chiaLaneChangedAt = performance.now();
  renderChiaLaneRow();
}

/** 📖 Ask the node to turn LIST ME on or off for its network, then read its
 *  fingerprint again so the PHONE BOOK row, the switch and the Bank show
 *  what the node now holds, not what the page hoped. */
async function turnListMeSwitch(on: boolean): Promise<void> {
  if (listMeTurning) return;
  // An on goes out for what CONFIRM was armed for, not for whatever node
  // answers when it arrives: the node refuses another's.
  const armedFor = listMeArmed;
  listMeTurning = on ? "on" : "off";
  listMeArmed = null;
  listMeError = null;
  renderListMeRow();
  const turned = await turnListMe(localNodeOrigin, on, on ? armedFor : null);
  listMeTurning = null;
  listMeError = turned.ok ? null : turned.error;
  await refreshLocalFingerprint();
  listMeChangedAt = performance.now();
  renderListMeRow();
}

/** 🤝 LET FRIENDS FIND ME in ACCESS (findMe.ts): the room whose private
 *  invite went unanswered, which the offer stands for; armed and waiting
 *  for CONFIRM (for the network and the node whose warning was read, and no
 *  other: a fingerprint that names another disarms it); a turn in flight;
 *  and the last turn's failure, while its words hold. The player's answer is
 *  kept in this computer's storage, and in `findMeAnswered` for the run where
 *  that storage keeps nothing. */
let findMeFor: string | null = null;
let findMeArmed: ListMeTarget | null = null;
let findMeTurning: FindMeTurn | null = null;
let findMeFailed: FindMeFailure | null = null;
let findMeAnswered = false;
/** What the desktop app answered when it was asked whether it can show a new
 *  wallet's 24 words (askAppForWords), and for which node and network; null
 *  while it has not answered yet. */
let findMeApp: { asked: ListMeTarget; answer: NativeBackupAnswer | null } | null = null;
/** What ACCESS said last of LET FRIENDS FIND ME (sayOfFindMe), and how it says
 *  that anew: the window with the wallet's 24 words has the last word on those
 *  in it (openBankBackupWindow). */
let findMeSaid: { line: string; anew: (answer: NativeBackupAnswer | null) => string } | null = null;
/** When the switch last changed what it does (LIST ME's rule: a tap within
 *  BANK_SETTLE_MS of that is no decision). */
let findMeChangedAt = 0;
/** What the switch did at the last render. */
let findMeShownAct: string | null = null;

/** This computer's own storage, or none where the browser refuses it. */
function findMeStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function accessViewOnScreen(): boolean {
  const view = document.getElementById("phone-app-access");
  return Boolean(view && treasuryViewOnScreen(view));
}

/** A line in ACCESS's feedback, as the app's own handlers write it. */
function sayInAccess(msg: string): void {
  const el = document.getElementById("access-feedback");
  if (el) el.textContent = msg;
}

/** 🤝 A line of LET FRIENDS FIND ME's in ACCESS. `anew` words it again by what
 *  the desktop app's window with the wallet's 24 words answers while the line
 *  stands there. */
function sayOfFindMe(line: string, anew: (answer: NativeBackupAnswer | null) => string): void {
  findMeSaid = { line, anew };
  sayInAccess(line);
}

/** 🤝 One that goes by what the node holds (`say`), and asks for a wallet's 24
 *  words for as long as they are not marked saved. A window that closed without
 *  that leaves it as it stands; with them `saved`, it is said anew. Returns the
 *  line; nothing is said where there is none. */
function sayByNode(say: (fp: LocalFingerprint | null, saved: boolean) => string): string {
  const now = (saved: boolean): string => say(localNodeLive ? localFingerprint : null, saved);
  const line = now(false);
  let stands = line;
  if (line) {
    sayOfFindMe(line, (answer) => {
      if (answer === "saved" || answer === "already_saved") stands = now(true);
      return stands;
    });
  }
  return line;
}

/** 🤝 The offer under ACCESS's feedback line, from the node that answered
 *  the last probe (none while it does not, and none where the offer does
 *  not stand for it). Written with textContent, hidden and attributes only,
 *  never innerHTML, so focus stays on the one button from LET FRIENDS FIND
 *  ME to CONFIRM to the turn. */
function renderFindMe(): void {
  const fp = localNodeLive ? localFingerprint : null;
  const view = findMeView(fp, findMeShell(), { app: hasNativeShell(), offered: findMeFor !== null, armed: listMeStands(findMeArmed, fp), turning: findMeTurning, failed: findMeFailed });
  const panel = document.getElementById(FIND_ME_PANEL_ID);
  if (!panel) return;
  const line = (id: string, text: string | null): void => {
    const el = document.getElementById(id);
    if (!el) return;
    // Emptied as well as hidden: the button's aria-describedby names these,
    // and a description is read from hidden text too.
    el.textContent = text ?? "";
    el.hidden = !text;
  };
  line("find-me-text", view.text);
  line("find-me-warning", view.warning);
  line("find-me-error", view.error);
  const b = view.button;
  const changed = (b?.act ?? null) !== findMeShownAct;
  if (changed) {
    findMeShownAct = b?.act ?? null;
    findMeChangedAt = performance.now();
  }
  const hadFocus = panel.contains(document.activeElement);
  panel.hidden = !view.button;
  if (hadFocus && panel.hidden) {
    // An offer that went hands focus to its view, not to the page behind
    // the phone.
    const access = document.getElementById("phone-app-access");
    access?.setAttribute("tabindex", "-1");
    access?.focus({ preventScroll: true });
  }
  const btn = document.getElementById(FIND_ME_BUTTON_ID) as HTMLButtonElement | null;
  if (btn) {
    btn.textContent = b?.label ?? "";
    btn.dataset.act = b?.act ?? "";
    btn.dataset.danger = b?.danger ? "true" : "false";
    if (b?.busy) {
      btn.setAttribute("aria-disabled", "true");
      btn.setAttribute("aria-busy", "true");
    } else {
      btn.removeAttribute("aria-disabled");
      btn.removeAttribute("aria-busy");
    }
  }
  const later = document.getElementById(FIND_ME_LATER_ID);
  if (later) later.hidden = !view.later;
  // When the switch comes to do something else (the offer first shown,
  // CONFIRM under its warning), it and the words above it are in sight, on a
  // phone that is out of sight for the moment too.
  if (changed && b) bringFindMeIntoView();
}

/** 🤝 The offer stands far down ACCESS, below the room list, and its
 *  warning is long: the view is scrolled to the panel, whole where it fits
 *  and from its top where it does not (findMe.ts `findMeScrollTop`). The
 *  view's own scroll and no other: nothing behind the phone moves. Offsets,
 *  not rectangles, so a phone drawn at another scale scrolls as far. */
function bringFindMeIntoView(): void {
  const panel = document.getElementById(FIND_ME_PANEL_ID);
  const access = document.getElementById("phone-app-access");
  if (!panel || !access || panel.hidden) return;
  const top = panel.offsetParent === access ? panel.offsetTop : panel.offsetTop - access.offsetTop;
  access.scrollTop = findMeScrollTop(top, panel.offsetHeight, access.clientHeight);
}

/** 🤝 An armed CONFIRM is dropped when the phone goes: its warning went
 *  offscreen with it (the beacon switch's rule). */
function disarmFindMe(): void {
  if (findMeArmed === null) return;
  findMeArmed = null;
  renderFindMe();
}

/** 🤝 Whether `roomId` has answered: it is READY in the list, or the player
 *  is in it and the room itself is here (roomIsHere). A JUMP puts them in
 *  one that has not, and they wait for it there. */
function roomHasAnswered(roomId: string): boolean {
  const state = passState(roomId);
  return state === "ready" || (state === "current" && yjsSync?.roomId === roomId && roomIsHere(yjsSync));
}

/** 🤝 Whether a new wallet's 24 words can be shown here: the page runs in
 *  the desktop app, and the app has said so for the node that answers. */
function findMeShell(): boolean {
  return hasNativeShell() && findMeApp?.answer === "not_on" && listMeStands(findMeApp.asked, localNodeLive ? localFingerprint : null);
}

/** 🤝 Ask the desktop app whether it could show a new wallet's 24 words,
 *  before an offer that would make one. By BACK UP's own command, the one
 *  the page has: with no wallet on it opens no window, and answers `not_on`
 *  where the app holds the channel to this node and is on its network, or
 *  why it could not (src-tauri reveal.rs `hello_gate`). A node the app did
 *  not start would not make the wallet at all. Once for a node; an answer
 *  that may pass is asked for again at the next fingerprint round. Not while
 *  the Bank makes a wallet, whose window is the Bank's to open. */
function askAppForWords(fp: LocalFingerprint | null): void {
  const target = listMeTarget(fp);
  if (!target || bankWalletTurning || (findMeApp && listMeStands(findMeApp.asked, fp))) return;
  const asking = { asked: target, answer: null as NativeBackupAnswer | null };
  findMeApp = asking;
  void openBackup().then((answer) => {
    if (findMeApp !== asking) return;
    asking.answer = answer;
    renderFindMe();
    considerFindMe();
  });
}

/** 🤝 The ask that a room of the list has read READY for, by its time
 *  (roomAsked.ts `askedAt`). Entered then, the room has answered, though the
 *  new session's copy of it is still on its way. Asked for anew it has not:
 *  that ask has another time. */
const findMeReadyFor = new Map<string, number>();

/** 🤝 The rooms of the player's list as the offer sees them (findMe.ts
 *  `findMeRoom`). No list gives up a room the player stands in, so that one
 *  has had its time after as long as a room of the list is given. */
function findMeRooms(): FindMeRoom[] {
  const home = homeAtVat()?.roomId;
  return listPasses().map(({ roomId, seed }) => {
    const asked = playerAskedAt(roomId);
    const state = passState(roomId);
    if (asked !== null && state === "ready") findMeReadyFor.set(roomId, asked);
    return {
      roomId,
      asked,
      late: asked !== null && performance.now() - asked >= LOAD_TIMEOUT_MS && (state === "offline" || state === "current"),
      answered: roomHasAnswered(roomId) || (asked !== null && findMeReadyFor.get(roomId) === asked),
      home: roomId === home,
      shares: readShareCard(roomId),
      byCard: () => invitesByCard(decodeBootstrapInput(seed)),
    };
  });
}

/** 🤝 LET FRIENDS FIND ME as things stand: made for a room the player asked
 *  for whose private invite has not answered, handed on to another such room
 *  when that one needs it no longer (it answered, its pass was removed, Share
 *  Card is off there), and gone when there is none. Made only where the step
 *  would do something for the node that answers (findMe.ts `findMeNeeds`),
 *  and until the player has answered it once on this computer, in this window
 *  of the browser or another: one that stands here goes then too. LIST ME
 *  turned in the Network rows while it stands is an answer as well: on, with
 *  a wallet, it is what CONFIRM does. On before there is a wallet it is half of
 *  that: the offer has nothing to show then (`findMeNeeds`) and stands on
 *  unseen, until a wallet is on too or LIST ME is off again. Looked at whenever
 *  one of these may have changed. Offering turns nothing on, and a turn in
 *  flight is left to end. */
function considerFindMe(): void {
  if (findMeTurning) return;
  const fp = localNodeLive ? localFingerprint : null;
  const asked = findMeAnswered || findMeAsked(findMeStore());
  if (findMeFor === null && (asked || !findMeNeeds(fp, hasNativeShell()))) return;
  const listing = fp?.chia_listing;
  if (findMeFor !== null && listing?.on && fp?.chia_wallet?.state === "on") {
    // Turned on by the player where a turn that failed sent them, or by that
    // turn itself, which the page had given up waiting for.
    const words: FindMeWords = wordsOwed(fp, hasNativeShell()) ? "owed" : "none";
    findMeArmed = null;
    findMeFailed = null;
    findMeIsOn(findMeFor, fp.chia_net ?? null, words);
    renderFindMe();
    if (!accessViewOnScreen()) showHint(findMeEndHint(true, words), 8000);
    return;
  }
  const chose = listing?.chosen === true && !listing.on;
  const room = asked || chose ? null : findMeRoom(findMeFor, findMeRooms());
  if (room !== null && findMeNeeds(fp, hasNativeShell()) === "wallet") askAppForWords(fp);
  if (findMeFor === null) {
    if (room === null || !findMeNeeds(fp, findMeShell())) return;
    findMeFor = room;
    renderFindMe();
    // With ACCESS not on screen a hint over the room says where it is.
    if (!accessViewOnScreen()) showHint(FIND_ME_HINT, 8000);
    return;
  }
  if (room === findMeFor) return;
  // Handed on, it stands as it stood: the CONFIRM the player is reading names
  // a node and a network and no room, and a failure is not lost.
  findMeFor = room;
  if (room === null) {
    // What the panel said that still holds goes to the feedback line: why a
    // turn failed, and that a wallet's 24 words want writing down. The room
    // that answered may be taking the player in, the phone put away and the
    // line soon written over: a hint over the room says it then.
    const failed = findMeFailed;
    findMeArmed = null;
    findMeFailed = null;
    const left = sayByNode((now, saved) => findMeLeft(failed, chose, now, hasNativeShell(), saved));
    if (left && !accessViewOnScreen()) showHint(left, 8000);
  }
  renderFindMe();
}

/** 🤝 The same from what the node says now: the offer was answered in another
 *  window of the browser, and this one's last look at the node may be from
 *  before what was turned on there. */
function considerFindMeAfresh(): void {
  void refreshLocalFingerprint().then(considerFindMe, considerFindMe);
}

/** 🤝 The same once the room the player has just asked for has had its time,
 *  and a little: a room they stand in is given up by no list. */
function considerFindMeInTime(): void {
  window.setTimeout(considerFindMe, LOAD_TIMEOUT_MS + 500);
}

/** 🤝 NOT NOW is an answer: nothing is turned on, and the offer is not made
 *  again on this computer. */
function declineFindMe(): void {
  if (findMeTurning || findMeFor === null) return;
  const failed = findMeFailed;
  findMeAnswered = true;
  markFindMeAsked(findMeStore());
  findMeFor = null;
  findMeArmed = null;
  findMeFailed = null;
  renderFindMe();
  sayByNode((now) => findMeLater(now, hasNativeShell(), failed));
}

/** 🤝 Where the room of the invite stands, for what ACCESS says of it once
 *  the turn is done (findMe.ts `findMeDone`). */
function findMeRoomNow(roomId: string): FindMeRoomNow {
  if (passSeed(roomId) === null) return "gone";
  const inside = passState(roomId) === "current";
  if (roomHasAnswered(roomId)) return inside ? "here" : "ready";
  return inside ? "inside" : "listed";
}

/** 🤝 LIST ME is on for the room the offer stood for, by its CONFIRM or by the
 *  player in the Network rows: the offer is answered. The player waits for that
 *  room anew, by this: its cap says so to the node, and the room is asked for
 *  again, by the session that warms it (roomPasses.ts askAgain) or by the one
 *  the player stands in, and once more a little later (FIND_ME_ASK_AGAIN_MS).
 *  Not one that has answered meanwhile, or whose pass is gone. ACCESS says so,
 *  `words` as for findMe.ts `findMeDone`. */
function findMeIsOn(roomId: string, net: ChiaNetwork | null, words: FindMeWords): void {
  findMeAnswered = true;
  markFindMeAsked(findMeStore());
  findMeFor = null;
  const ask = (): void => {
    const now = findMeRoomNow(roomId);
    if (now === "listed") askAgain(roomId);
    else if (now === "inside") yjsSync?.resync();
  };
  const now = findMeRoomNow(roomId);
  if (now === "listed" || now === "inside") {
    askForRoom(roomId);
    ask();
    window.setTimeout(ask, FIND_ME_ASK_AGAIN_MS);
  }
  if (!net) return;
  sayOfFindMe(findMeDone(net, now, words), (answer) => {
    // Turned off by hand before the window closed, LIST ME is not said to be
    // on: what is left to say is of the words.
    const fp = localNodeLive ? localFingerprint : null;
    return fp?.chia_listing?.on === false ? findMeWordsLeft(fp, hasNativeShell()) : findMeDone(net, findMeRoomNow(roomId), answer ?? "bank");
  });
}

/** 🤝 CONFIRM (findMe.ts `letFriendsFindMe`): the SSF wallet where there is
 *  none, then LIST ME, for the node and the network the warning was read
 *  for. The Bank's own switch and the Network rows' are each inert while its
 *  request is out (their turn flags), and a LIST ME that the player turns
 *  there while the wallet is being made is theirs to turn. Each app is
 *  repainted from the fingerprint read after each turn, so it shows what the
 *  node now holds. */
async function turnFindMe(): Promise<void> {
  if (findMeTurning || bankWalletTurning || listMeTurning) return;
  const roomId = findMeFor;
  const armedFor = findMeArmed;
  const shell = findMeShell();
  const before = localNodeLive ? localFingerprint : null;
  const needs = findMeNeeds(before, shell);
  if (!roomId || !needs) return;
  findMeTurning = { needs, step: needs };
  findMeArmed = null;
  findMeFailed = null;
  renderFindMe();
  const result = await letFriendsFindMe({
    armedFor,
    shell,
    fingerprint: () => (localNodeLive ? localFingerprint : null),
    turnWallet: async (target) => {
      bankWalletTurning = true;
      bankWalletArmed = false;
      try {
        return await turnSsfWallet(localNodeOrigin, true, target);
      } finally {
        bankWalletTurning = false;
        bankWalletChangedAt = performance.now();
      }
    },
    turnListMe: async (target) => {
      listMeTurning = "on";
      listMeArmed = null;
      try {
        return await turnListMe(localNodeOrigin, true, target);
      } finally {
        listMeTurning = null;
      }
    },
    refresh: refreshLocalFingerprint,
    step: (step) => {
      findMeTurning = { needs, step };
      renderFindMe();
    },
  });
  findMeTurning = null;
  findMeChangedAt = performance.now();
  const after = localNodeLive ? localFingerprint : null;
  const net = after?.chia_net ?? null;
  // 🏦 A wallet this step made shows its 24 words in the desktop app's own
  // window, masked, with SHOW behind a fresh click of its own (the Bank's
  // rule after CREATE). Only with the offer still on screen: a player who
  // has walked on finds the words in the Bank, and is told so.
  const opens = result.madeWallet && accessViewOnScreen() && backupMode(after, hasNativeShell()) === "native" && opensAfterTurnOn(before, after, bankBackupPage, hasNativeShell());
  const words: FindMeWords = result.madeWallet ? (opens ? "open" : "bank") : wordsOwed(after, hasNativeShell()) ? "owed" : "none";
  if (result.ok) {
    findMeIsOn(roomId, net, words);
  } else {
    findMeFailed = result;
    // The panel says why for as long as the offer stands for what the node
    // now holds. Where it does not, or no node answers, the feedback line
    // says it.
    if (!findMeNeeds(after, findMeShell())) sayByNode((now, saved) => findMeLeft(result, false, now, hasNativeShell(), saved));
    // The room may have answered while the turn ran: then the offer goes.
    considerFindMe();
  }
  renderFindMe();
  renderListMeRow();
  if (document.getElementById("phone-app-bank")?.classList.contains("active")) renderBankApp();
  // With ACCESS out of sight its line goes unread: a hint over the room
  // says how the turn ended, and where a new wallet's words are. An offer
  // that went with the turn's failure has said so itself.
  if (!accessViewOnScreen() && (result.ok || findMeFor !== null)) showHint(findMeEndHint(result.ok, words), 8000);
  if (opens) await openBankBackupWindow();
}

/** 🔦 Ask the node to light its beacon or put it out for its network, then
 *  read its fingerprint again so the row and the switch show what the node
 *  now holds, not what the page hoped. */
async function turnBeaconSwitch(on: boolean): Promise<void> {
  if (beaconTurning) return;
  // An on goes out for what CONFIRM was armed for, not for whatever node
  // answers when it arrives: the node refuses another's.
  const armedFor = beaconArmed;
  beaconTurning = on ? "on" : "off";
  beaconArmed = null;
  beaconError = null;
  renderBeaconRow();
  const turned = await turnBeacon(localNodeOrigin, on, on ? armedFor : null);
  beaconTurning = null;
  beaconError = turned.ok ? null : turned.error;
  await refreshLocalFingerprint();
  beaconChangedAt = performance.now();
  renderBeaconRow();
}

/** 🔒 Ask the node to turn FAIR ONLY tables on or off, then read its
 *  fingerprint again so the row, the switch and the tables' SET FAIR ONLY
 *  show what the node now holds, not what the page hoped. The turn goes out
 *  only for the node CONFIRM was armed on, and only for the turn it was
 *  armed for. */
async function turnFairOnlySwitch(on: boolean): Promise<void> {
  if (fairOnlyTurning) return;
  const armedFor = fairOnlyArmed;
  fairOnlyArmed = null;
  if (!armedFor || armedFor.on !== on || !fairOnlyStands(armedFor, localNodeLive ? localFingerprint : null)) {
    fairOnlyError = FAIR_ONLY_NOT_CONFIRMED;
    fairOnlyChangedAt = performance.now();
    renderFairOnlyRow();
    return;
  }
  fairOnlyTurning = on ? "on" : "off";
  fairOnlyError = null;
  renderFairOnlyRow();
  const turned = await turnFairOnly(localNodeOrigin, armedFor);
  fairOnlyTurning = null;
  fairOnlyError = turned.ok ? null : turned.error;
  await refreshLocalFingerprint();
  fairOnlyChangedAt = performance.now();
  renderFairOnlyRow();
}

/** R1: REACHABILITY row — the node's live self-classification. 'advertised'
 *  is deliberately amber with a caveat: the echo-advertised address is
 *  UNVERIFIED (no external infra to probe inbound UDP), so it is a hint that
 *  usually works once the router forward exists, not a guarantee. */
function renderReachabilityRow(fp: LocalFingerprint | null): void {
  if (!fp) {
    setNetworkRow("network-reachability", "NO NODE", "#ff1744");
    return;
  }
  const port = reachabilityUdpPort(fp);
  switch (fp.reachability) {
    case "port-mapped":
      // "LIKELY": the public route may be a portmapper mapping (inbound works)
      // or a peer-observed reflexive address (inbound may still be blocked) —
      // provenance is inferred, so don't overclaim OPEN (R1 review M1).
      setNetworkRow(
        "network-reachability",
        `LIKELY OPEN — public route detected (UDP ${port})`,
        "#7ddc5a",
      );
      break;
    case "advertised":
      setNetworkRow(
        "network-reachability",
        `ADVERTISED — forward UDP ${port} if joins fail`,
        "#ffb300",
      );
      break;
    case "cgnat":
      setNetworkRow(
        "network-reachability",
        "CGNAT — direct dials impossible, needs relay",
        "#ff1744",
      );
      break;
    case "local-only":
      setNetworkRow(
        "network-reachability",
        `LAN ONLY — set up UDP ${port} forward`,
        "#ff1744",
      );
      break;
    default:
      // Older node / Tauri fallback listener: no classification available.
      setNetworkRow("network-reachability", "--");
      break;
  }
}

/** True when any outgoing direct-addr hint is a public IPv4 an internet peer
 *  could dial. IPv6 hints deliberately don't count — the invite pre-flight
 *  warns specifically about v4 reachability (the common home-NAT path). */
function bootstrapHasPublicIPv4(boot: RoomBootstrap): boolean {
  for (const hint of collectMemberHints(boot)) {
    for (const addr of hint.irohDirectAddrs ?? []) {
      const v4 = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(addr);
      if (v4 && classifyAddress(v4[1]) === "public") return true;
    }
  }
  return false;
}

/** R1 invite pre-flight (lives in the ACCESS app since #52): warn — but the
 *  pass is STILL handed over — when nothing in it is dialable from the
 *  internet: no public IPv4 in the outgoing hints and no UPnP mapping to
 *  catch the dial. The IPv4 hints deliberately STAY in passes (owner
 *  decision: reliability over minimalism; DHT re-resolution keeps them
 *  refreshable), so a missing public v4 here is an honest LAN/IPv6-only
 *  signal. Returns null when the pass looks internet-dialable. */
function inviteReachabilityWarning(
  boot: RoomBootstrap | undefined,
): string | null {
  return boot &&
    !bootstrapHasPublicIPv4(boot) &&
    localFingerprint?.reachability !== "port-mapped"
    ? `⚠ This pass has no internet-reachable IPv4 — LAN/IPv6 only. Forward UDP ${reachabilityUdpPort(localFingerprint)} on the router (auto-advertising is on by default).`
    : null;
}

/** Best-effort physical connection type (Network Information API, Chromium). */
function detectConnectionType(): string {
  const conn = (
    navigator as { connection?: { type?: string; effectiveType?: string } }
  ).connection;
  if (!conn) return "--";
  const parts = [conn.type, conn.effectiveType].filter(Boolean);
  return parts.length ? parts.join(" · ") : "--";
}

function refreshConnectionTypeRow(): void {
  const label = detectConnectionType();
  setNetworkRow("network-connection-type", label);
  if (label.includes("cellular")) {
    setNetworkRow(
      "network-seeding-status",
      "LIKELY CGNAT · LAN seeding only",
      "#ffb300",
    );
  }
}

async function bootstrapNetworking() {
  // Where this boot goes (welcomeOnly.ts bootRoute). A link the player gave is
  // tried once. Every other start is tried again by itself until it gets
  // there, and nothing falls back to a module of the install's own.
  let route: BootRoute = "explicit";
  // 🛰️ The session count as this boot began (welcomeOnly.ts bootYields). The
  // looks for the player's own node below take a moment, and a newer join or
  // leave may take the session meanwhile: Retry-node, a pass the player
  // followed, or a second boot the docking's own retry started. This boot
  // then stands down: it neither joins on top of that session nor cleans up
  // after itself over it. A session that is live by then is never this
  // boot's (it has none until its own join, after which it no longer asks):
  // that covers a boot that began while a newer join was still on its way,
  // whose count this boot took for its own.
  const bootEpoch = sessionEpoch;
  const yields = (): boolean => bootYields(bootEpoch, sessionEpoch, transitInProgress, yjsSync !== null);
  const standDown = (): void => {
    console.info("🛰️ A newer join or leave owns the session: this boot stands down.");
    // Looked at again at the retry's pace, which does nothing while a session
    // is live.
    if (route !== "explicit") scheduleWelcomeRetry(/* failed */ false);
  };
  // True from the moment this boot calls joinRoom: a failure from there on
  // is this boot's own session's (a superseded join returns silently).
  let joining = false;
  try {
    // One-time UI init: phone input behaviors, hooks, and date-stamps
    // (Task 4.1). Internally guarded (phoneOverlayInitialized) so re-entry
    // via Retry-node / Use-link never re-binds listeners (issue #30 T0).
    setupSpacePhoneOverlay();
    // 🔗 An explicit ?seed= link is registered synchronously and bridged
    // asynchronously (setupNetworkDetailsPanel) — wait for the bridged form so
    // the dial goes through the local node, and so the resume/default-station
    // branches below see the override whatever the timing.
    if (urlSeedImport) await urlSeedImport;
    // The one rule for where this boot goes: an explicit ?seed=/Use-link
    // import always wins; a player this page takes to a room, their home (#79)
    // or where they were on another computer, goes there; one with a room to
    // go back to goes back (🧭 lastRoom.ts); and an install that has not
    // reached the welcome room yet docks there (welcomeOnly.ts). The mark keeps
    // that true on a later start, when the identity this run stores has made it
    // no first run: it was saved as the page loaded, before the identity could
    // be (beside IS_FIRST_RUN_INSTALL).
    const last = lastRoomNow();
    // 🧭 With no room to go back to, every start is one to the welcome room, as
    // on a first run. The mark can be off: the player's home came in while the
    // title was up and took it down, and they chose SSF-WELCOME all the same;
    // or the page was in the welcome room before it went on to where they were
    // on another computer, and that room did not answer.
    setOutForWelcome(last);
    route = startRoute(pendingBootstrapOverride?.roomId ?? null, last);
    const override = pendingBootstrapOverride;
    let boot = override ?? (await fetchDefaultBootstrap());
    // Stale-cert self-dial guard (node-restart bug): an override captured
    // before the local node restarted still carries the OLD WT cert hash, so
    // a loopback dial with it fails the TLS handshake on every Retry. The
    // live fingerprint is authoritative for LOCAL dials — refresh the hash
    // (and the WT port, which can drift the same way) before connecting.
    // Remote wtUrls are left alone: their certs aren't ours to know, and
    // non-loopback dial failures keep their RESTRICTED? diagnostics below.
    if (override) {
      try {
        if (classifyAddress(new URL(override.wtUrl).hostname) === "loopback") {
          const fp = await awaitLocalNodeFingerprint();
          // 🛰️ The look took a moment: a room swap may have published its
          // own override meanwhile, and this boot's must not replace it (a
          // Retry-node would then go where this boot was going, not to the
          // room the player chose).
          if (yields()) {
            standDown();
            return;
          }
          if (fp && fp.base64) {
            const wtUrl = new URL(override.wtUrl);
            wtUrl.port = String(fp.port);
            boot = {
              ...override,
              wtUrl: wtUrl.toString(),
              certHashesB64: [fp.base64],
            };
            pendingBootstrapOverride = boot; // future retries stay coherent
          }
        }
      } catch {
        /* malformed wtUrl → the normal dial-failure path reports it */
      }
    }
    if (yields()) {
      standDown();
      return;
    }
    if (!boot) {
      console.warn(
        "⚠️ No running Rust node found. Seamlessly falling back to offline mode.",
      );
      firstRunNodeSilent = true;
      firstRunRepaint?.();
      updateHUDNode("OFFLINE", "#ff1744");
      updateHUDP2P("OFFLINE", "#ff1744");
      setNetworkRow(
        "network-seeding-status",
        "BASIC · join-only (no local node)",
        "#ffb300",
      );
      // 🛰️ The install's own node is not up yet (a slow start, a node started
      // after the game): the start looks again by itself, and goes where it was
      // going once the node answers. It is not left offline until a manual
      // Retry-node.
      if (welcomeDockFailures === 0) {
        logToPhoneSystem(welcomeRetryLine(wayName()));
      }
      scheduleWelcomeRetry();
      return;
    }

    // 🛰️ Default station (defaultStation.ts, welcomeOnly.ts): an install that
    // has not reached the welcome room yet — a first run, or a later start of
    // one that never arrived — docks there instead of an empty freshly-minted
    // home module, with no ?seed=/Use-link override to another room. It rides
    // the imported-pass path exactly: the pass is merged with the LOCAL node
    // (resolveBridgeBootstrap), so the browser dials its own node and the node
    // bridges to the computers on the room's list, since the bundled pass names
    // none (defaultStation.ts), and it is a JOIN, never a claim. An
    // override that is the welcome room itself — a pass to it the player
    // supplied (?seed=, Use-link), or this docking's own, kept for Retry-node
    // — is a docking too, and that pass STANDS: its routes may name a holder
    // of the room, so they are kept (withPassRoutes). The install that HOSTS the welcome room is never
    // seeking: its home IS that room. A welcome link no build should ship,
    // one that names a room and does not decode here, leaves the boot as it
    // was (defaultStation.test.ts parses the shipped one).
    // 🏠 The way home (#79), or to where the player was on another computer, is
    // the same path with the pass to that room, and `bound` is in the welcome
    // room's place throughout. 🧭 So is the way back to the room they were last
    // in here, with the way in it had then.
    if (route === "dock" || route === "bound" || route === "resume") {
      const way =
        route === "resume"
          ? (last?.boot ?? null)
          : decodeBootstrapInput(
              route === "dock" ? DEFAULT_STATION.welcomeRoomLink : (bound?.pass ?? ""),
            );
      if (way) {
        if (override && override.roomId === way.roomId) {
          // A pass resolved while this computer's node was not up yet stays
          // as it was given (resolveBridgeBootstrap), and one whose wtUrl is
          // another computer's would be dialed straight from the page at
          // every retry, node or no node. It is resolved again here, so the
          // docking goes through this computer's node once it runs and the
          // node dials the pass's holders. A loopback one was refreshed
          // above already.
          const direct = (() => {
            try {
              return classifyAddress(new URL(boot.wtUrl).hostname) !== "loopback";
            } catch {
              return false; // unreadable: the dial-failure path reports it
            }
          })();
          boot = withPassRoutes(direct ? await resolveBridgeBootstrap(boot) : boot, way);
        } else {
          boot = await resolveBridgeBootstrap(way);
        }
        // 🛰️ The resolve above looked for the node, and a room swap may
        // have published its own override meanwhile: this boot stands down
        // before it publishes its own, not after (a Retry-node would
        // otherwise return here instead of to the room the player chose).
        if (yields()) {
          standDown();
          return;
        }
        // Persists like every override: a Retry-node stays classified as a
        // join and re-dials the station rather than claiming home.
        pendingBootstrapOverride = boot;
        console.info(
          route === "bound"
            ? `${bound?.why === "home" ? "🏠 Taking the player home" : "🧭 Going on to where the player was on another computer"}: ${wayName()}.`
            : route === "resume"
              ? `🧭 Going back to where the player was last: ${wayName()}.`
              : `🛰️ Docking at ${DEFAULT_STATION.name}, the default station: there is no other room to go to.`,
        );
      } else if (route === "bound") {
        if (boot.roomId !== bound?.roomId) {
          // Neither a pass that reads nor this computer's own room: nothing
          // here leads home, and the boot goes where it would have.
          setBound(null);
          return bootstrapNetworking();
        }
        // No pass, and none needed: home is this computer's own room, which
        // `boot` already is. Joined, never claimed: it has its owner.
      }
    }

    // Room-defaults claim gate (S2 review fix): only the DEFAULT-bootstrap
    // path — our own node's own room — may claim roomInfo owner/name
    // defaults. Imported seeds (?seed= URL, Use-link), the default station and
    // the room the player was last in are JOINS and must never write defaults;
    // see the claimRoomDefaults comment in joinRoomAtEpoch for the initial-sync
    // race this prevents. pendingBootstrapOverride intentionally persists
    // after use, so a Retry-node following a seed import stays classified as
    // a join.
    if (yields()) {
      standDown();
      return;
    }
    joining = true;
    await joinRoom(boot, /* claimRoomDefaults */ () => route === "home");

    // 🛰️ The join above only proves the LOCAL node answered. The station is
    // reached when the room's own state lands over the bridge (roomInfo
    // owner+name: welcomeStateHere), and the session's own seek waits for
    // that and keeps asking for as long as it takes (seekWelcomeIn, started
    // by the join) — the install never boots a module of its own instead
    // (owner direction 2026-11-12). Nothing is held meanwhile: the exterior
    // already shows the station (bundled atlas), and entering early lands in
    // a replica that fills in as the sync arrives.
    welcomeDockFailures = 0;
  } catch (err) {
    // Review fix (T0 of #30): a join can fail AFTER the transport connected
    // (openChannel/start) — tear the half-open session down first
    // (idempotent; no-op when nothing connected) so we never sit
    // connected-but-labeled-OFFLINE. Only CURRENT-session failures reach
    // this catch (superseded joins return silently from joinRoom), so the
    // epoch bump inside leaveRoom cannot cancel a newer in-flight join.
    // 🛰️ A failure BEFORE this boot's own join (a look for the node that
    // threw) is another matter: when a newer join or leave owns the session
    // by now, the session is not this boot's to tear down, and this boot
    // stands down like one that got as far as its join.
    if (!joining && yields()) {
      standDown();
      return;
    }
    const left = leaveRoom();
    const leaveEpoch = sessionEpoch; // the leave's own, claimed in its first step
    await left;
    // 🏠 The room this boot failed in can take a moment to close, and the
    // player may have pressed START AT HOME, or followed a pass, meanwhile:
    // that start owns the session now, and what follows would undo it.
    if (leaveEpoch !== sessionEpoch) {
      standDown();
      return;
    }
    // 🛰️ The start itself could not begin — the player's own node did not take
    // the join. (A room that does not answer is no failure: that session stays
    // and keeps asking, seekRoomIn.) It never falls back to the home module:
    // said once, and tried again by itself at the seek's pace, then on to the
    // offline readouts below. The override stays the room's, so Retry-node goes
    // there too and nothing can claim a local fork of it (review of #156,
    // round 2). 🧭 The room the player was last in stays kept: it was forgotten
    // here once, and the start made a module for them instead. A link the
    // player gave has the readouts alone.
    if (route !== "explicit") {
      console.warn(`${wayName()}: the start could not get there — trying again:`, err);
      if (welcomeDockFailures === 0) {
        logToPhoneSystem(welcomeRetryLine(wayName()));
      }
      scheduleWelcomeRetry();
    }
    console.warn("Failed to bootstrap connection link:", err);
    updateHUDP2P("OFFLINE", "#ff1744");
    const fp = await fetchLocalFingerprint();
    if (fp) {
      updateHUDNode("ONLINE", "#00e676");
    } else {
      updateHUDNode("OFFLINE", "#ff1744");
    }
    // Distinguish "couldn't reach a REMOTE seed" — the classic locked-down
    // network signature (campus/corporate firewalls drop outbound UDP/QUIC
    // while normal web traffic still works).
    try {
      const attempted = pendingBootstrapOverride ?? activeBootstrap;
      if (
        attempted &&
        classifyAddress(new URL(attempted.wtUrl).hostname) !== "loopback"
      ) {
        setNetworkRow(
          "network-seeding-status",
          "RESTRICTED? · UDP/QUIC dial failed",
          "#ff1744",
        );
        const feedback = document.getElementById("network-link-feedback");
        if (feedback)
          feedback.textContent =
            "Could not dial the peer. Networks like universities/offices often block UDP — web pages load, but QUIC games cannot connect.";
      }
    } catch {
      /* diagnostic only */
    }
  }
}

/**
 * Join a room session (issue #30 T0): connect the transport, run the yrs
 * document handshake, and bind every per-room observer/handler against the
 * FRESH Y.Doc. Cleanly re-invokable for a DIFFERENT room after leaveRoom() —
 * T1 adapter transit is exactly leaveRoom() → joinRoom(target).
 * NetworkProvider.onEnvelope/onTick hold a single handler slot, so the
 * re-registration below replaces (never stacks) the previous room's handlers.
 */
async function joinRoom(
  boot: RoomBootstrap,
  claimsDefaults: () => boolean,
): Promise<void> {
  // Claim a fresh session epoch (see the sessionEpoch declaration): only the
  // newest join/leave owns the shared provider + module state.
  const epoch = ++sessionEpoch;
  try {
    await joinRoomAtEpoch(boot, epoch, claimsDefaults);
  } catch (err) {
    if (epoch !== sessionEpoch) {
      // Superseded mid-join: the newer session's leaveRoom yanked our
      // transport out from under us (expected). Stay silent so the failure
      // fallout can't clobber the newer session's HUD/state.
      return;
    }
    // Genuine failure of the CURRENT session — bootstrapNetworking's catch
    // tears down via leaveRoom() and renders the offline fallback.
    throw err;
  }
}

/** Body of joinRoom, bound to the epoch it claimed. After every await it
 *  re-checks the epoch and unwinds whatever it created if superseded.
 *  `claimsDefaults`: true only on the own-room default-bootstrap path and on
 *  the first visit to a module minted here (mintedRoomIds) — gates the
 *  roomInfo owner/name default writes (see below). */
/**
 * 🛰️ #30 SH3: the station a ship's room belongs to right now, from its LIVE
 * docks — the room a dock leads into — never from the atlas alone: atlas
 * edges outlive a cast-off, so the component around the ship's own room can
 * still hold the station it left. Floating free there is none: the ship's
 * own one-module station (never a destination) reaches the directory as
 * `own`, and anything else the atlas says about it is stale.
 */
function shipStationHere(roomId: string): string | null {
  return shipStationsHere(roomId)[0] ?? null;
}

/** Every station the ship's live docks lead into, in door order (two when a
 *  ship is docked into two stations at once): shipStationHere's first is
 *  where it is, and none of them is a destination. */
function shipStationsHere(roomId: string): string[] {
  const out: string[] = [];
  if (!roomId) return out;
  // Every real door, past the snapshot's cap: a flood must not hide a dock,
  // nor a record on a door the room lacks pass for one.
  for (const [, rec] of readPhysicalDoors()) {
    if (rec.paired !== true || !rec.connectedRoomAddress) continue;
    // Only a dock says where the ship is: a permanent gangway leads back into
    // the ship's own group (older docks carry only the two-half chain).
    if (rec.transient !== true && !isDockChain(rec.segments)) continue;
    let partner = "";
    try {
      partner = roomIdFromSeed(rec.connectedRoomAddress);
    } catch {
      continue;
    }
    const st = partner ? stationForRoom(partner) : null;
    // Another lone module's one-room station is no host: two lone modules
    // docked together each stay where they are (stations.dockedStationFor).
    if (st && st.derived && atlasComponent(readAtlas(), st.welcomeRoomId).size <= 1) continue;
    if (st && !out.includes(st.id)) out.push(st.id);
  }
  // No host station: not the ship's own one-room station (the directory
  // hears about that through `own`), so callers fall back to the flight.
  return out;
}

/**
 * 🚏 The ship's live docks as the route's timetable reads them
 * (pilotRoute.LiveDockAt): each berth pairing of the current room (the
 * shipStationHere test) by its far room and when the dock was made. A dock
 * with no stamp (an older client's) counts as made long ago, so it holds the
 * ferry where it is. A dock in another room of the stop's station (a gate
 * change) counts through the same station test the keeper uses
 * (routeKeeper.sameStationReader: the atlas component around the stop's
 * berth room, or a room the directory lists one of its gates in), so the
 * timetable and the keeper always agree on "docked at this stop". 🛟 Each
 * dock carries its door, so a pairing on any door but the route's port
 * holds the stay (pilotRoute.LiveDockAt.held, A5 Rights). Only the room's
 * own doors, each read past the snapshot's cap (doorsDoc.readPhysicalDoors):
 * a peer's flood can neither hide the ferry's dock nor pass for one.
 */
function shipRouteLiveDock(): LiveDockAt {
  const docks: Array<{ roomId: string; dockedAt: number; doorId: string }> = [];
  for (const [doorId, rec] of readPhysicalDoors()) {
    if (rec.paired !== true || !rec.connectedRoomAddress) continue;
    if (rec.transient !== true && !isDockChain(rec.segments)) continue;
    let roomId = "";
    try {
      roomId = roomIdFromSeed(rec.connectedRoomAddress);
    } catch {
      continue;
    }
    if (!roomId) continue;
    const at = rec.dockedAt;
    docks.push({ roomId, dockedAt: typeof at === "number" && Number.isFinite(at) ? at : 0, doorId });
  }
  if (docks.length === 0) return () => null;
  const routePort = readShipRoute()?.shipPort;
  // Only a dock outside the stop's own berth room asks the atlas.
  return liveDockFrom(docks, sameStationReader(), routePort !== undefined ? { routePort } : {});
}

/** Is `roomId` hosted by this machine's node: our home, or a module we
 *  minted? Its replica there is the room's own copy; any other room has a
 *  host elsewhere. */
function roomHostedHere(roomId: string): boolean {
  return roomId === getDefaultRoomId() || moduleLedger().some((e) => e.roomId === roomId);
}

/** 🔑 Does a way into `roomId` that goes by `roomKeyB64` keep that key against
 *  another one, `passKeyB64`, that a pass to the room brings? With the same key,
 *  or none, there is nothing to keep, and the pass's computers come first
 *  (roomCap.ts withPassCards). Otherwise the room's deed says so, or its id,
 *  where they can tell the room's own key (roomDeedDoc.ts keyByDeed). Elsewhere
 *  it does where this computer has the key at first hand: it hosts the room, or
 *  the room is the player's own and another computer of theirs hosts it, or it is
 *  the welcome room, whose key ships with the game. A guest's pass may hold one
 *  that a computer without the room's own made up, and the node goes by one key a
 *  room. */
function keepsRoomKey(roomId: string, roomKeyB64: string | undefined, passKeyB64: string | undefined): boolean {
  if (!passKeyB64 || passKeyB64 === roomKeyB64) return false;
  return keyByDeed(roomId, roomKeyB64, passKeyB64, getIdentityPub()) ?? (roomHostedHere(roomId) || hasDeedHere(roomId) || roomId === DEFAULT_STATION.welcomeRoomId);
}

/** 🔑 The key to ask for `roomId` by, where a door, a pass or a session brings
 *  `offered`. A game that had not the room's own at hand may have made that one up,
 *  and what goes by a room's key is not found by it: the room's list on the DHT,
 *  what a hub keeps for it, a knock. The player's home here and a module that was
 *  made here go by the key that is here, and the welcome room by the one that
 *  ships with the game. For any other, one at hand counts where it is proven to be
 *  the room's own (roomDeedDoc.ts provenKey). The player's list of modules proves
 *  nothing by itself: a door's key can be on it. And an invite's contact cards are
 *  good for the key they came with (`withCards`), since whoever made it reads the
 *  knocks written under that one: only a room of the player's own goes by its own
 *  key there too, and a module that was made here may be somebody else's by now. */
function roomKeyFor(roomId: string, offered: string | undefined, withCards = false): string | undefined {
  const keyIn = (seed: string | null | undefined): string | undefined => (seed ? decodeBootstrapInput(seed)?.roomKeyB64 : undefined);
  const byMaker = !withCards || hasDeedHere(roomId);
  const known =
    roomId === DEFAULT_STATION.welcomeRoomId
      ? keyIn(DEFAULT_STATION.welcomeRoomLink)
      : roomId === getDefaultRoomId()
        ? keptRoomKey(roomId)
        : byMaker
          ? keyIn(moduleLedger().find((e) => e.roomId === roomId)?.seed)
          : undefined;
  if (known) return known;
  // The ledger lets go of a module that was first entered on another computer; the key it was made with is kept.
  const made = byMaker ? keptRoomKey(roomId) : undefined;
  const session = activeBootstrap?.roomId === roomId ? activeBootstrap.roomKeyB64 : undefined;
  const [listed, held, cameBy] = [listedSeed(roomId, Date.now()), passSeed(roomId), cameBySeed(roomId)].map(keyIn);
  const atHand = [listed, made, ...(withCards ? [] : [session, held, cameBy])];
  return provenKey(roomId, atHand, hasStoredIdentity() ? getIdentityPub() : "") ?? offered;
}

/** A pass with the key to ask for its room by (roomKeyFor). */
function byRoomKey(pass: RoomBootstrap, withCards = collectMemberHints(pass).some((h) => h.nodeCard)): RoomBootstrap {
  const key = roomKeyFor(pass.roomId, pass.roomKeyB64, withCards);
  return key && key !== pass.roomKeyB64 ? { ...pass, roomKeyB64: key } : pass;
}

/** 🎫 A pass as it goes into a door, which leaves its cards out (doorsDoc.ts). */
function doorAddress(seed: string): string {
  const pass = decodeBootstrapInput(seed);
  if (!pass) return seed;
  const address = byRoomKey(pass, false);
  return address === pass ? seed : passLink(address);
}

/** 🛰️ Has the active room's shared state arrived (routeKeeper.routeRoomReady)?
 *  Before it has, the replica may be IndexedDB's cached copy, owner and name
 *  included: the route's keeper and its copy-back wait. */
function roomStateArrivedNow(): boolean {
  const sync = yjsSync;
  const roomId = activeBootstrap?.roomId ?? "";
  return !!sync && !!roomId && routeRoomReady(sync, roomHostedHere(roomId));
}

/** 🤝 The route hints of the active room's holders (roomHolders.ts): the
 *  owner's node first, then the computers that most recently filed theirs,
 *  each record signed by its own player's key for this room. Kept for a few
 *  seconds: every outgoing sync envelope asks. */
let holderHintMemo: { roomId: string; at: number; hints: RoomMemberHint[] } | null = null;
function holderRouteHints(roomId: string): RoomMemberHint[] {
  const now = Date.now();
  if (holderHintMemo && holderHintMemo.roomId === roomId && now - holderHintMemo.at < 5_000) return holderHintMemo.hints;
  const hints = holderHintsHere(roomId, roomOwnerInfo(roomId).ownerPub, now);
  holderHintMemo = { roomId, at: now, hints };
  return hints;
}

/** 🤝 The holders' records changed (or the room's state that names its owner
 *  arrived): drop the hint memo, repaint the ACCESS app's list, and mint the
 *  displayed MY PASS again (#338 review: the join mints it before the records
 *  are read). Not over a pass the player generated themselves. Debounced:
 *  records land in bursts. */
let passHintsTimer: ReturnType<typeof setTimeout> | null = null;
function refreshPassHints(): void {
  holderHintMemo = null;
  if (passHintsTimer) clearTimeout(passHintsTimer);
  passHintsTimer = setTimeout(() => {
    passHintsTimer = null;
    renderRoomHoldersSection();
    const out = document.getElementById("access-pass-output") as HTMLInputElement | null;
    if (!out) return;
    const playersOwn = out.value !== "" && out.value !== lastAutoPass && /^(ssf|https?):/.test(out.value);
    if (!playersOwn) void syncAccessPass();
  }, 1_000);
}

/** 🤝 A boot record with the room's holders among its dial hints, after the
 *  record's own; the same record when the room lists none. */
function withHolderHints(record: RoomBootstrap | null, roomId: string): RoomBootstrap | null {
  if (!record || record.roomId !== roomId) return record;
  const holders = holderRouteHints(roomId);
  if (holders.length === 0) return record;
  return { ...record, memberHints: mergeMemberHints(collectMemberHints(record), holders) };
}

/** 🛰️ A welcome-room session's dial record with the routes of the pass the
 *  player holds to the room (MY ROOMS) beside its own (welcomeOnly.ts
 *  welcomeRecordWithHeld). The pass is decoded once per seed: every outgoing
 *  sync envelope asks. */
let heldWelcomeMemo: { seed: string; boot: RoomBootstrap | null } | null = null;
function withHeldWelcomeRoutes(record: RoomBootstrap | null): RoomBootstrap | null {
  const roomId = DEFAULT_STATION.welcomeRoomId;
  if (!record || !roomId || record.roomId !== roomId) return record;
  const seed = passSeed(roomId);
  if (!seed) return record;
  if (heldWelcomeMemo?.seed !== seed) heldWelcomeMemo = { seed, boot: decodeBootstrapInput(seed) };
  return welcomeRecordWithHeld(record, roomId, heldWelcomeMemo.boot, withPassRoutes);
}

/** 🤝 Where the one LIST MY COMPUTER switch is kept; null where storage is
 *  closed (the switch then reads on, and a tap lasts this page only). */
function holderSwitchStore(): SwitchStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
/** The switch as tapped on this page where storage is closed. */
let listComputerHere: boolean | null = null;
/** 🧪 Does this game's node play a player for a test (its `SSF_UNLISTED=1`)?
 *  Such a computer is listed nowhere, whatever the player's switch says: a
 *  record among a room's holders is a route for thirty days, long after the
 *  test is over. */
function nodeIsUnlisted(): boolean {
  return localFingerprint?.unlisted === true;
}
function listsMyComputer(): boolean {
  if (nodeIsUnlisted()) return false;
  return listComputerHere ?? listsThisComputer(holderSwitchStore());
}

/** 🤝 This game files its computer's node among the room's holders
 *  (roomHolders.ts), signed with the player's key, and refreshes it as the
 *  node's routes change; with the switch off it takes the record down. A
 *  visitor's tab then counts that node's copy of the room as the room's own
 *  state (nodeProof.ts), and passes name it. Only once the room's own state
 *  has arrived and is not empty: a filed node is one that held the room. */
function refileHolderNode(): void {
  const sync = yjsSync;
  const roomId = activeBootstrap?.roomId ?? "";
  if (!sync || !roomId) return;
  const ownerPub = roomOwnerInfo(roomId).ownerPub;
  // Only the node this session runs through has the room. A game that
  // joined through another computer's node (a pass that names its address)
  // files nothing for its own, which never bound the room, running already
  // or started since.
  const hint =
    localFingerprint && sessionOnOwnNode(activeBootstrap?.wtUrl) ? getLocalNodeHint(localFingerprint) : null;
  const did = fileMyHolderNode(
    roomId,
    {
      listed: listsMyComputer(),
      holds: roomStateArrivedNow() && roomStateIn(sync.doc),
      owner: ownerPub !== undefined && ownerPub === getIdentityPub(),
      ownerPub,
    },
    hint ? routeHint(hint) : null,
  );
  if (did !== "kept") holderHintMemo = null;
}

/**
 * 🚏🛟 The route's keeper (routeKeeper.ts, build notes A5): once a second, in
 * EVERY game in the ship's room (not only the helm's commander — any rider
 * keeps a running ferry docked on time), it casts off at the timetable's
 * departures and docks at each stop through its gate list, holding at a
 * taken berth. It docks through the room's own docking system in KEEPER MODE
 * (docking.ts redockPortAnswer), and the rider carve-out below lets a rider's
 * game do so for the route's own port only.
 */
const routeKeeper = createRouteKeeper({
  docking: () => {
    const ds = world?.dockingSystem;
    if (!ds) return null;
    return {
      ports: () => ds.listDockPorts(),
      undock: (doorId, opts) => ds.undockPort(doorId, opts),
      dock: (doorId, opts) => ds.redockPortAnswer(doorId, opts),
    };
  },
  shipRoomId: () => activeBootstrap?.roomId ?? "",
  // PR 172's DEPART detaches every other guest berth; a rider's keeper only
  // those this player may release (a dock port is UNDOCKed, never deleted).
  // 🚚 As DETACH does (PR 174): a tombstone, once no station move holds the
  // berth, by the moves its far room knows too (docking.ts detachLegacyBerth).
  // From what DEPART casts off (doorsDoc.readAllDoorsWithPhysical): a flood
  // never hides a real door's berth from it.
  detachGuestBerths: () => {
    const ds = world?.dockingSystem;
    if (!ds) return;
    for (const [doorId, rec] of readAllDoorsWithPhysical()) {
      if (rec.paired !== true) continue;
      if (rec.transient !== true && !isDockChain(rec.segments)) continue;
      if (ds.doorHasPort(doorId) || !ds.canOperateDock(doorId)) continue;
      void ds.detachLegacyBerth(doorId);
    }
  },
  note: noteShipArrival,
  // 🛰️ Never on a stale replica.
  ready: roomStateArrivedNow,
  // 🛟 A5 Rights: a port or guest berth this player may not operate holds
  // the ferry (the keeper waits for someone who may).
  mayRelease: (doorId) => {
    const ds = world?.dockingSystem;
    return !!ds && ds.canOperateDock(doorId);
  },
  // 🚚 A tug mid-tow is the station's engine: the keeper leaves it docked.
  towing: () => isTowing(activeBootstrap?.roomId ?? "", Date.now()),
  othersKeep: () => !!yjsSync && othersKeepRoom(yjsSync.doc, activeBootstrap?.roomId ?? ""),
  offline: () => !navigator.onLine,
  // 📦 Where it waits until it is full.
  full: (route, flight) => !!yjsSync && isFullAt(yjsSync.doc, activeBootstrap?.roomId ?? "", route, flight),
  // And until the loader robots are done with it.
  busy: (route, flight) => !!yjsSync && isBusyAt(yjsSync.doc, activeBootstrap?.roomId ?? "", route, flight),
  // ⛏️ And where its robots dig until it is.
  dig: (route, checkpoints, flight, now) => (yjsSync ? digEntry({ doc: yjsSync.doc, route, checkpoints, flight, now }) : null),
});

/** 🚏🤖 The seams a background room session opens through: the far dock
 *  write's own (wireAdapterTransit sets them). Null until then. */
let roomSessionDeps: RoomSessionDeps | null = null;
/** 🚏🤖 A pass this game holds for a room, by id (the join block's
 *  localSeedFor, as the departures publisher reads it). Null until then. */
let localSeedForRoom: ((roomId: string) => string | undefined) | null = null;

/**
 * 🚪🔥 The rooms next door, kept loaded (neighbourWarm.ts): a background
 * session to each room behind a PUBLIC paired door of the room we stand in,
 * so walking through starts the next room from its synced replica instead of
 * waiting behind the fade for it to arrive.
 */
const neighbourWarmer = createNeighbourWarmer({
  open: (address) => (roomSessionDeps ? openRoomSession(roomSessionDeps, address) : Promise.resolve(null)),
});

/** The current room's public neighbours: every paired PHYSICAL door a guest
 *  may walk OUT of (passage public, not IN ONLY), with the pass the door
 *  holds. Orphan pairing records name no door anyone can walk to. */
function publicNeighbours(): WarmNeighbour[] {
  const out: WarmNeighbour[] = [];
  for (const [doorId, record] of readPhysicalDoors()) {
    if (!record.paired || !record.connectedRoomAddress) continue;
    const policy = readDoorPolicy(doorId);
    if (policy.passage !== "public" || policy.oneWay === "in") continue;
    const roomId = decodeBootstrapInput(record.connectedRoomAddress)?.roomId;
    if (roomId) out.push({ roomId, address: record.connectedRoomAddress });
  }
  return out;
}

let warmRefreshTimer = 0;
/** Re-aim the warmer at the current room's neighbours, once the room's own
 *  door docs are bound and its state has arrived (never from a stale or
 *  half-bound replica). Debounced: a join notifies doors and policy at once. */
function refreshWarmNeighbours(): void {
  window.clearTimeout(warmRefreshTimer);
  warmRefreshTimer = window.setTimeout(() => {
    const roomId = activeBootstrap?.roomId ?? null;
    if (!roomId || doorDocsBoundFor !== roomId || !roomStateArrivedNow()) return;
    neighbourWarmer.setNeighbours(publicNeighbours(), roomId);
  }, 300);
}

/** 🚏🤝 A ferry that calls here is on this computer now, as its docks are
 *  written from here: its room lists this computer among its holders, where
 *  few others are, so whoever else needs the ferry can go by this copy while
 *  its owner's computer is off (roomHolders.fileHolderNodeFromAfar). */
function listAtFerry({ doc, roomId, onOwnNode }: RoomSession): void {
  const hint = localFingerprint && onOwnNode ? getLocalNodeHint(localFingerprint) : null;
  fileHolderNodeFromAfar(doc, roomId, { listed: listsMyComputer() }, hint ? routeHint(hint) : null);
}

/**
 * 🚏🤖 The station's gate keeper (gateKeeper.ts, robot pilot routes open
 * choice 8): once a second, in EVERY game standing in a room with a gate
 * set to AUTO-DOCK FERRIES, it docks a route ferry that calls here with
 * nobody aboard and casts it off at its departure, through a background
 * session to the ferry's room. A rider's own keeper (above) goes first.
 */
const gateKeeper = createGateKeeper({
  ...gateRoom({
    roomId: () => activeBootstrap?.roomId ?? "",
    doc: () => yjsSync?.doc,
    doorPose: (doorId) => world?.dockingSystem?.doorWallLateral(doorId) ?? null,
  }),
  // 🛰️ Never on a stale replica.
  ready: roomStateArrivedNow,
  open: async (address) => {
    const session = roomSessionDeps ? await openRoomSession(roomSessionDeps, address) : null;
    if (session) listAtFerry(session);
    return session;
  },
  ownAddress: resolveOwnRoomAddress,
  othersKeep: (roomId, doc) => othersKeepRoom(doc, roomId),
  offline: () => !navigator.onLine,
  publishTo: (roomId, pub) => {
    const seed = localSeedForRoom?.(roomId);
    if (seed) void writeDepartures(seed, pub);
  },
  note: (doorId, text, tone) => world?.dockingSystem?.noteDockOp(doorId, text, tone),
});

/**
 * 📡 The flight computer's DOCKING app looks at a station's gates itself, over
 * a background session to each room that holds one (gateLink.ts). An ask that
 * waits for its answer keeps its room on the line once the app is closed, so
 * the pilot hears of it anywhere aboard.
 */
const gateLink = createGateLink({
  open: (address) => (roomSessionDeps ? openRoomSession(roomSessionDeps, address) : Promise.resolve(null)),
  ship: () => activeBootstrap?.roomId ?? "",
  onAnswer: (ask, roomId) => {
    if (!ask.answer) return;
    const doc = gateLink.doc(roomId);
    const gate = doc ? dockPortsIn(doc).find((port) => port.doorId === ask.doorId)?.gate : undefined;
    const station = stationForRoom(roomId)?.name ?? readAtlas()[roomId]?.name ?? "The station";
    showHint(answerSays(ask.answer, gate, station), 8000);
  },
  onRead: (roomId, doc) => {
    const read = dockGatesIfCompleteIn(doc);
    if (read) noteGatesInAtlas(roomId, read);
  },
});
installGateLink(gateLink);

/** 🛢️ The hose at a door (hoseUI.ts) has a line of its own to the room behind it, for as
 *  long as the player holds it. */
const hoseLink = createGateLink({
  open: (address) => (roomSessionDeps ? openRoomSession(roomSessionDeps, address) : Promise.resolve(null)),
  ship: () => "",
});
const hose = createHoseUI({
  beyond: () => world?.dockingSystem?.beyondOpenDoor() ?? null,
  editsRoom: () => canEditRoom().ok,
  link: hoseLink,
});

/** 🧑‍🏭 And so has whoever is outside in a space suit, to the rooms that build a module there (siteRooms.ts). */
installSiteLine({
  link: createGateLink({
    open: (address) => (roomSessionDeps ? openRoomSession(roomSessionDeps, address) : Promise.resolve(null)),
    ship: () => "",
  }),
  pass: (roomId) => localSeedForRoom?.(roomId),
});

/** 🚕 And so has whoever is picked up by a ship, to the gates where it docks (rideGates.ts). */
const rideLink = createGateLink({
  open: (address) => (roomSessionDeps ? openRoomSession(roomSessionDeps, address) : Promise.resolve(null)),
  ship: () => "",
});

/** 📠 And so has TYPE on a desk computer, to the room that something is to be faxed to (faxHere.ts). */
const faxLink = createGateLink({
  open: (address) => (roomSessionDeps ? openRoomSession(roomSessionDeps, address) : Promise.resolve(null)),
  ship: () => "",
});

/** ⛽ And so has a ship that fills up by itself at a station of its owner's (autoRefuel.ts), to the
 *  modules there. (Not while the title is up: the player would hear nothing of it.) */
const refuelLink = createGateLink({
  open: (address) => (roomSessionDeps ? openRoomSession(roomSessionDeps, address) : Promise.resolve(null)),
  ship: () => "",
});
const autoRefuel = createAutoRefuel({
  ship: () => (yjsSync && activeBootstrap && !document.body.classList.contains("pre-entry") && flightCapable(isShipReady()) ? { roomId: activeBootstrap.roomId, doc: yjsSync.doc } : null),
  me: getIdentityPub,
  passFor: (roomId) => localSeedForRoom?.(roomId) ?? undefined,
  link: refuelLink,
  tell: (says) => tellNews([{ says }]),
});

/** 🪢 And so have the hoses that players in space suits fitted to this module (hoseFlow.ts), to those at their other ends. */
const flowLink = createGateLink({
  open: (address) => (roomSessionDeps ? openRoomSession(roomSessionDeps, address) : Promise.resolve(null)),
  ship: () => "",
});
const hoseFlow = createHoseFlow({
  isIn: () => yjsSync !== null && activeBootstrap !== null && !document.body.classList.contains("pre-entry"),
  passFor: (roomId) => localSeedForRoom?.(roomId) ?? readAtlas()[roomId]?.seed ?? undefined,
  link: flowLink,
});

/** 🛂 The asks for a gate of this room its owner was told of. */
let asksTold: ReadonlySet<string> = new Set();
/** 🛂 A ship asks to dock at a gate here: its owner is told once, wherever in
 *  the room they are, and answers at the gate's door panel or on a station
 *  helm's GATES page. Run by the room's 1 Hz watch, so one that asked while
 *  the owner was away is told as well, once the title has gone and a hint can
 *  be read. */
function tellOwnerOfAsks(): void {
  if (document.body.classList.contains("pre-entry")) return;
  if (!yjsSync || !world?.dockingSystem?.isRoomOwner()) return;
  const heard = newAsks(readDockAsks().filter((a) => readDoorPolicy(a.doorId).gateAccess === "pass"), asksTold);
  asksTold = heard.told;
  const ask = heard.fresh[0];
  if (!ask) return;
  const gate = readDoorPolicy(ask.doorId).gate;
  showHint(
    heard.fresh.length > 1
      ? `${heard.fresh.length} ships ask to dock here. Answer at each gate's door panel, or under GATES at the station's helm.`
      : `${ask.shipName} asks to dock at ${gate !== undefined ? `gate ${gate}` : "a gate here"}. Answer at its door panel, or under GATES at the station's helm.`,
    8000,
  );
}

/** 🛢️ Have it in the room's record what is in its tanks, with all that was poured in: a player next
 *  door goes by that who holds a hose to them (tanksTold.ts), ⛽ and so does a ship that docks at a gate
 *  here and fills up by itself, when nobody may be here any more. `leaves`: this one goes now. */
function tellNextDoor(leaves = false): void {
  settleCo2();
  const door = [...readAllDoors().values()].some(({ paired }) => paired) || hosesHere().length > 0;
  // (Aboard a ship the fuel changes all the time as it flies, and nobody docks at it then.)
  tellTanks(door || (!flightCapable(isShipReady()) && !!yjsSync && dockPortsIn(yjsSync.doc).length > 0), leaves);
}

/** 🚀 The player's companies have records of their own, and shares on Chia: they are looked after
 *  wherever the player is, also while the room's own state is still on its way. */
function tendVentures(): void {
  try {
    const ventures = document.getElementById("phone-app-ventures");
    lookAt(ventures && treasuryViewOnScreen(ventures) ? openCompany() : "");
    tendCompanies();
    tendHomes();
    tendShares().catch((err) => console.warn("[market] looking after shares failed:", err));
  } catch (err) {
    console.warn("[companies] looking after them failed:", err);
  }
}

/** 🏗️ Keep the room's builds going, once a second in every game here: the
 *  robots go where there is work, what they are done with is joined to the
 *  station or comes off it by a player who may, and whoever started a build
 *  that was called off gets its parts back. 🏭 What was made here of this
 *  player's ore is in the stock, 💧 what melted here of their ice is in the
 *  water, ⛽ and the fuel made here of it in the tanks, a ship fills up at a station of
 *  its owner's, 📦 what they put in a crate
 *  is in there, ✋ what they picked up is gone and what they set down is there, and
 *  they hear what is new for them, ⛏️ and the ship's robots dig for as long as it is
 *  among the rocks. Never from a stale replica. */
function tendBuilds(): void {
  tendVentures();
  if (!roomStateArrivedNow()) return;
  try {
    settleWater();
    settleIceFuel();
    settleMoves();
    void confirmMoves(async (others) => (await yjsSync?.confirmOwnWrites(undefined, undefined, others)) ?? false);
    tellNextDoor();
    hose.tend();
    world?.dockingSystem?.tendHose();
    autoRefuel.tend();
    hoseFlow.tend();
    tendTripOver();
    tellWhatIsNew();
    void tendMats();
    keepPackAppUp();
    keepPlansAppUp();
    tendMarket();
    tendStall();
    const undone = tendRoomChanges();
    if (undone && canEditRoom().ok) tellNews([{ says: putBackWords(undone), about: "changes" }]);
    tendRobots();
    tendMiners();
    tendModuleBuilds();
    world?.dockingSystem?.endBuilds();
  } catch (err) {
    console.warn("[build] tending the builds failed:", err);
  }
}

/** What is new for the player here, each thing once: 📦 a crate that was left for them, 🎁 or a sack,
 *  friends who took what they gave them, 🗄️ something about their drawer, 🧰 or in a trunk, 📚 or on a bookshelf, 🏬 what the
 *  room got as its share, 🛢️ what somebody put into its tanks, 📮 what became of crates that are sent somewhere, and what still waits for them
 *  of what they earned with these, what others ask them to send, 🚕 who offers them a ride or asks for one, 🧬 or of what they had with them as they beamed out of here. (Not for as long as the title is up: they would read none of it,
 *  and it is told only once.) */
function tellWhatIsNew(): void {
  if (document.body.classList.contains("pre-entry")) return;
  const edits = canEditRoom().ok;
  const [left, taken, drawer, trunk, shelf, share, pay, own, came, paid] = [leftForMe(), tendSacks(), tendDrawer(), tendTrunks(), tendShelves(), tendShare(edits), tendPay(), tendLeft(), tendTanks(edits), tendPaid()];
  const beside = (machine: string): FindSpot => world?.dockingSystem?.boxSpot?.(machine) ?? (() => null);
  tendSewing(beside);
  tendMachining(beside);
  tendPiles();
  tendPosters(edits);
  tendOwnSuit();
  tendLoads(beside);
  const news = [
    own && `🧬 ${waitsHere(own)}`,
    left.length > 0 && leftForYou(left, getIdentityPub()), ...tendFreight().map((one) => freightWords(one, getIdentityPub())), ...tendMakes(), ...tendSpinning(), ...tendKnitting(beside), ...tendSkills(),
    taken.length > 0 && takenWords(taken), drawer && drawerNews(drawer), trunk && trunkNews(trunk), shelf && shelfNews(shelf), share && shareNews(share), pay && `📮 ${restWords(pay)}`,
    came && tanksNews(came), paid && paidNews(paid), ...tendAsks(isSoldHere).map(askWords), ...tendJobs().map(jobWords), ...ridesNews(), ...hearOfTickets(ticketsSaid()).map(handedInWords), ...tendGuests().map(newGuestsWords), ...tendFaxes().map(faxNews),
    ...newsToTell().map(({ text }) => text),
  ].filter((words) => typeof words === "string");
  tellNews(news.map((says) => ({ says })));
}

/** 🤝 So near to a mat somebody is there for what is on it, m. */
const AT_MAT = 3;

/** 🤝 What two players swap at a mat changes hands, or is let go again, and they hear of it:
 *  once a second, and whenever either of them says something. (Who has the title up isn't here yet.) */
async function tendMats(): Promise<void> {
  if (document.body.classList.contains("pre-entry")) return;
  try {
    const news = await tendSwaps({
      isHere: isPlayerHere,
      // (Not for as long as the others think so, or a swap might only reach them after that.)
      amHere: () => performance.now() - lastTickSent < PLAYER_QUIET_MS / 3,
      isAt(mat, { key }) {
        const at = FURNITURE.find(({ id }) => id === mat)?.pos;
        const near = (spot?: { x: number; z: number }): boolean => !!at && !!spot && Math.hypot(spot.x - at.x, spot.z - at.z) < AT_MAT;
        return near(world?.getPlayer().getPosition()) || near(foxOf(key));
      },
    });
    tellNews(news.map((one) => ({ says: swapWords(one), about: `swap:${one.other.key}` })));
  } catch (err) {
    console.warn("[swap] tending the swaps failed:", err);
  }
}
// (Not in the middle of what the room is just being told.)
subscribeSwaps(() => { setTimeout(() => void tendMats(), 0); });

/** ⚡ What the station was last told of this room's power; "" before that. */
let powerTold = "";
let powerBeat = 0;

/** Players count for the air for as long as their game moves them, which it says
 *  many times a second: one gone quiet for this long has left, or has the game
 *  in the background. (Their figure stays for some seconds more, and for good in
 *  a tab that draws nothing.) */
const PLAYER_QUIET_MS = 3_000;
const heardOf = (at: number): boolean => performance.now() - at < PLAYER_QUIET_MS;
/** How many others are in the room… */
const othersHere = (): number => [...remoteLastSeen.values()].filter(heardOf).length;
/** …and oneself, as the others count: every game is to say the same. */
const selfHere = (): number => (networkProvider.mode() === "offline" || heardOf(lastTickSent) ? 1 : 0);

/** How many players the station last heard were in this room, itself included. */
const playersSaidHere = (roomId: string): number => playersSaid(readAtlas()[roomId]?.power, Date.now());

/** ⚡🫧 Keep up with the station's power and air, once a second: tell of this
 *  room's when it changed (something was put in or taken out, a solar panel, a
 *  dock's switch, a player come or gone; who is here is said again from time to
 *  time), and work out what the grid it is part of has, what its hydrogen does
 *  (hydrogenHere.ts), 🌫️ how its CO₂ tanks fill (co2Here.ts), and what the others
 *  have of water (waterHere.ts). The rooms kept loaded next door, a docked ship
 *  among them, are asked for the latest they know, and this room's atlas passes it
 *  on to the rooms on its other sides. `atOnce`: between two of those times
 *  (airState.ts airNow). */
function tendPower(atOnce = false): void {
  const roomId = activeBootstrap?.roomId;
  if (!roomId || !atlasHarvestArmed || !roomStateArrivedNow()) return;
  try {
    if (!atOnce) countPlayers(selfHere() + othersHere());
    const said = playersSaidHere(roomId);
    // (⛏️ And whether it is parked among the rocks, so that no helm takes a ship to the orbit that it left.)
    const rocks = yjsSync && parkedAmongRocks(yjsSync.doc);
    const news = JSON.stringify([roomId, powerNewsHere(said), Math.floor(Date.now() / PLAYERS_TOLD_EVERY_MS), rocks]);
    if (news !== powerTold) {
      powerTold = news;
      harvestStationAtlas();
    } else if (!atOnce && ++powerBeat % 3 !== 0) return;
    const atlas = neighbourWarmer.warmDocs().reduce((known, next) => withSharedAtlasOf(next.doc, known, next.roomId), readAtlas());
    notePowerInAtlas(atlas);
    const before = JSON.stringify(gridHere()?.shore);
    const { air, power } = airAndPowerAt(atlas, roomId, readRoomDims(), playersHere(said), Date.now());
    setAirHere(air, atlas);
    setGridHere(power);
    setWaterBeside(waterBeside(atlas, roomId), waterOwed(atlas, roomId), waterMoved(atlas, roomId));
    for (const gas of [hydrogenToTell(power), co2ToTell(air)]) if (gas) notePowerInAtlas(gas);
    // (What the docks' panels show of it.)
    if (JSON.stringify(gridHere()?.shore) !== before) world?.dockingSystem?.refreshPolicyUI();
  } catch (err) {
    console.warn("[power] tending the power failed:", err);
  }
}
setAirLook(() => tendPower(true));

/** 📡 What the station hears of the builds here, or undefined when their
 *  records can't all be read. */
function buildNewsHere(): BuildNews[] | undefined {
  const { builds, partial } = readRoomBuilds();
  // (🛠️ What somebody makes at a bench is news in its own room alone.)
  return partial ? undefined : builds.filter((b) => !isMakeBuild(b)).map(newsOf);
}

/** The one-module station whose welcome room IS this room, straight from
 *  the list (not stationForRoom, which a ship room resolves through its dock). */
function ownStationOf(roomId: string): string | null {
  if (!roomId) return null;
  return listStations().find((st) => st.welcomeRoomId === roomId)?.id ?? null;
}

/** ⚓🚦 A station port's gate number from the station records (the far
 *  room's own door policy is not bound here), or undefined. */
function stationGateOf(roomId: string, doorId: string | undefined): number | undefined {
  if (!roomId || !doorId) return undefined;
  for (const st of listStations()) {
    const b = st.berths?.find((x) => x.roomId === roomId && x.doorId === doorId);
    if (b?.gate !== undefined) return b.gate;
  }
  return undefined;
}

/**
 * 🚏📋 The route port's dock at the timetable's current stop, as the ship's
 * summary reports it (departuresBoard.routeSummaryFields): null when the
 * port is not docked there, else the gate it is docked at when the station
 * records (or the stop itself) name one. The same station test as the
 * keeper and the timetable (shipRouteLiveDock), so a gate-change dock in
 * another room of the stop counts. The port read by name, past the
 * snapshot's cap (doorsDoc.readDoor), as the captain's line reads it
 * (shipPilot.readPilotDock).
 */
function shipRoutePortDock(now: number): { gate?: number } | null {
  const route = readShipRoute();
  const f = route ? readRouteFlight(now) : null;
  const stop = f ? route?.stops[f.stopIndex] : undefined;
  if (!route || !stop) return null;
  const rec = readDoor(route.shipPort);
  if (!rec || rec.paired !== true || !rec.connectedRoomAddress) return null;
  let farRoom = "";
  try {
    farRoom = roomIdFromSeed(rec.connectedRoomAddress);
  } catch {
    return null;
  }
  if (!farRoom || !sameStationReader()(stop, farRoom)) return null;
  const gate = routePortGate(stop, farRoom, rec.farDoor, stationGateOf);
  return gate !== undefined ? { gate } : {};
}

/** 🪐 What this client tells the planet about the ship it stands in: null
 *  when the room is no ready ship, or is a station's own room or a module
 *  bolted into a station (where the helm steers the station: a station room
 *  wearing engine, tank and helm keeps its orbit, it never flies). */
function planetShipStatus(): ShipStatusInput | null {
  const roomId = activeBootstrap?.roomId ?? "";
  // 🚚 The room's own doors, each read past the snapshot's cap: a capped
  // snapshot could leave out the gangway bolting this module into a station,
  // or the ship's live dock, and then this would publish where its flight
  // record left it instead.
  const doors = readPhysicalDoors();
  // 🕹️ A ship flown by hand that lost a part it flies by still coasts, so
  // it stays on the planet's maps, and so does a one-module station's own
  // room flown by hand (Fly and park) until it parks.
  const flownFree = readFlightRecord().status === "free-flight" && [null, "lone-station"].includes(groundedBy());
  if (!roomId || !(isShipReady() || flownFree) || (!flownFree && isStationRoom(roomId, [])) || isBoltedIntoStation(doors, roomId)) return null;
  const now = Date.now();
  // 🚏 A running route's timetable, while it rules the flight (A4): the
  // stored record only catches up at the copy-back.
  const { flight: rec, places } = resolveShipFlight(now);
  const stations = listStations();
  const byId = (id: string | undefined) => (id ? stations.find((st) => st.id === id) : undefined);
  // 🚚 Where the ship is: the station its live dock leads into (a tug docked
  // by hand at a station it has since towed to another planet, say), else
  // where its flight record leaves it, wherever its stations have moved
  // without it (shipPlaceId). It is at that station, or (in open orbit)
  // left its record's. 🚏 A timetable's stay is at its stop (the route's
  // copy places it, below), never where the stored record's rest left it.
  const host = dockedStationFor(roomId, doors.values(), undefined, undefined, doorsNeverWritten());
  const at = host ?? (places ? rec.locationId : shipPlaceId(rec));
  const from = byId(at) ?? byId(rec.locationId);
  const to = byId(rec.destinationId);
  // The ship's own one-room stand-in sits on the default planet until its
  // stations are known: that is no placement, so the entry waits (null).
  const here = currentStation();
  const placed = here && !(here.derived && here.welcomeRoomId === roomId) ? here : null;
  // 🕹️ Flown by hand: the pose says which planet it flies at (the station
  // it left may have moved on, or be gone).
  const free = rec.status === "free-flight" ? readFreePose() : null;
  // 🚚 The timetable flies the route's own copy of each stop, which a stop's
  // station may have left for another planet since: its planet, not the
  // station list's, while it rules, unless a live dock carries the ship
  // along with a station at a stay (stationMove: only a live dock does).
  const carriedBy = places && !places.to ? byId(host ?? undefined) : undefined;
  const planetId = carriedBy
    ? carriedBy.planetId
    : places
      ? planetById(places.from.planetId).id
      : free?.planetId ?? byId(at)?.planetId ?? adriftPlace(at)?.planetId ?? to?.planetId ?? placed?.planetId;
  if (!planetId) return null;
  const roomName = yjsSync?.doc.getMap("roomInfo").get("name");
  // 🚏📋 A ferry on its route goes by its board name, so a newer summary can
  // rename the rows boards hold for it. Peer-written: only a string is a name.
  const name = isRouteRunning(readShipRoute())
    ? ferryName(roomName, roomId)
    : ((typeof roomName === "string" ? roomName : "") || "SHIP").slice(0, 64);
  const out: ShipStatusInput = { roomId, name, planetId, status: rec.status };
  if (from?.welcomeRoomId) out.fromRoom = from.welcomeRoomId;
  if (to?.welcomeRoomId) out.toRoom = to.welcomeRoomId;
  if (rec.departedAt !== undefined) out.departedAt = rec.departedAt;
  if (rec.etaAt !== undefined) out.etaAt = rec.etaAt;
  // 🕹️ Flown by hand: where it is, as last written (readers coast it on).
  if (free) out.free = free;
  // 🚏📋 A9 item 7: a route ferry's gate, next stop, departure and status,
  // for the all-gates boards of other rooms ("as of" this summary's time).
  // 🏁 Just routeIdle for a ship with no running route. Old clients drop
  // the fields.
  Object.assign(
    out,
    routeSummaryFields(readShipRoute(), readRouteFlight(now), readRouteCheckpoints(), shipRoutePortDock(now), now, readEndedRun(now)),
  );
  // 🚚 A timetable leg flies the route's copy of its two stops, which a
  // stop's station may have left for another planet since: said, so a
  // reader without the route draws the leg where it flies (farOrbitView).
  Object.assign(out, legEndFields(places));
  return out;
}

/** 🚏📋 The ships docked in this room, by its own docks. Only its own doors, each read past the
 *  snapshot's cap (doorsDoc.readPhysicalDoors), so a flood never hides a ferry's dock. */
function docksHere(gates = readDockGates()): Map<string, BoardDock[]> {
  const docks = new Map<string, BoardDock[]>();
  for (const [doorId, rec] of readPhysicalDoors()) {
    if (rec.paired !== true || !rec.connectedRoomAddress) continue;
    if (rec.transient !== true && !isDockChain(rec.segments)) continue;
    let ship = "";
    try {
      ship = roomIdFromSeed(rec.connectedRoomAddress);
    } catch {
      continue;
    }
    if (!ship) continue;
    const at = typeof rec.dockedAt === "number" && Number.isFinite(rec.dockedAt) ? rec.dockedAt : 0;
    const gate = gates[doorId];
    // 🛟 Every pairing to the ship, with the ship's door it holds: the board
    // takes the route port's gate and counts the others as holds.
    const d: BoardDock = { dockedAt: at };
    if (gate !== undefined) d.gate = gate;
    if (typeof rec.farDoor === "string" && rec.farDoor) d.farDoor = rec.farDoor;
    docks.set(ship, [...(docks.get(ship) ?? []), d]);
  }
  return docks;
}

/** 🚏📋 One route-walk cache per ferry for this room's boards (by ship room). */
const boardWalkCaches = new Map<string, RouteWalkCache>();

/**
 * 🚏📋 A departures board's view (devices.setDepartureBoardSource, read once
 * a second per board screen and by an open console): the ferries that
 * published to THIS room (departuresDoc), worked out from the clock, then
 * the ship summaries heard around this planet for ferries the map does not
 * hold, "as of" their time. Here is this room's station: this room, its
 * welcome room and its berth rooms, or the stop's station by the keeper's
 * own test. A ferry is docked here by this room's own docks (the far dock
 * write puts a ship's DOCK in the berth room's doc): its route port's
 * pairing gives the gate, and a pairing on another of its doors holds it.
 */
function departureBoardFor(itemId: string): BoardView {
  const now = Date.now();
  const roomId = activeBootstrap?.roomId ?? "";
  const station = currentStation();
  const hereRooms = new Set<string>(
    [roomId, station?.welcomeRoomId ?? "", ...(station?.berths ?? []).map((b) => b.roomId)].filter(Boolean),
  );
  const same = sameStationReader();
  const gates = readDockGates();
  const docks = docksHere(gates);
  const ferries = readDepartureFerries();
  for (const k of [...boardWalkCaches.keys()]) {
    if (!ferries.some((f) => f.shipRoomId === k)) boardWalkCaches.delete(k);
  }
  const stations = listStations();
  const placeOf = (r: string | undefined): string => {
    if (!r) return "?";
    const st = stations.find((x) => x.welcomeRoomId === r || x.berths?.some((b) => b.roomId === r));
    return st?.name ?? "?";
  };
  return departuresBoardView({
    ferries,
    here: {
      isHere: (stop) => (stop.berth !== undefined && hereRooms.has(stop.berth.roomId)) || same(stop, roomId),
      docksOf: (ship) => docks.get(ship) ?? [],
      loadOf: loadOfFerry,
    },
    gate: boardGate(readBoardSetting(itemId), Object.values(gates)),
    summaries: station ? shipsAroundPlanet(station.planetId, now) : [],
    isHereRoom: (r) => hereRooms.has(r),
    placeOf,
    now,
    caches: boardWalkCaches,
  });
}

/** 🚏📋 What the 1 Hz watch last told the planet about a running route's
 *  ship ('' when no route ran), so a timetable step re-publishes once. */
let lastRouteShipStatus = "";
/** …and when it last did: a long hold or pause re-publishes every
 *  ROUTE_SUMMARY_REFRESH_MS, so the boards never age the ferry out. */
let lastRouteShipAt = 0;

/** 🚀 #30 SH3: does this player command the current room's ship? */
function isLocalHelmCommander(): boolean {
  const ownerVal =
    (yjsSync?.doc.getMap("roomInfo").get("owner") as string | undefined) ?? "";
  return ownsOrMay(ownerVal, "fly");
}

/** 🖥 …or fly it: the commander, or whoever typed the flight computer's PIN
 *  (flightComputerDoc.ts), lent the owner's helm until they log out, leave
 *  the room or the PIN changes. Fitting tanks and numbering ports stay the
 *  owner's. */
function isLocalHelmPilot(): boolean {
  return isLocalHelmCommander() || pilotGranted();
}

/** 🚀 #30 SH3: the commander's 1 Hz flight watch (set per join, cleared on leave). */
let shipFlightWatch: number | null = null;
let planetSummaryBeat = 0;

async function joinRoomAtEpoch(
  boot: RoomBootstrap,
  epoch: number,
  claimsDefaults: () => boolean,
): Promise<void> {
  // 2. Connect Network link over WebTransport raw certhash (Task 3.2)
  seenPeers.clear();
  receivedTicks = 0;
  remoteLastSeen.clear();
  world.clearRemotePlayers();
  // ⛓️ N8: the door docs about to be bound are not this room's yet — the cap
  // sent at connect must say UNKNOWN until both are, and the room's state is
  // usable (see the probe's comment).
  doorDocsBoundFor = null;
  roomReplicaSeeded = false;
  // Stable room id for per-room LOCAL state (world.ts activeRoomId).
  // Published BEFORE the connect await (the id is known synchronously) so
  // whatever asks for it during the connect window gets the right room;
  // sequential re-joins overwrite correctly. The bootstrap
  // roomId, NOT the editable display name.
  (window as any).__ssfRoomId = boot.roomId;
  // 🥣 The faucet dish's store listens to this room's node from here on
  // (before the connect await, so the first poll's reply is filed); the leave
  // closes it again before anything else (faucetDish.ts, openFaucetRoom).
  openFaucetRoom(boot.roomId);
  updateHUDNode("ONLINE", "#00e676");
  // Connect with a cert-refresh retry on the LOCAL loopback dial: the node's WT
  // cert regenerates every launch, so a stale hash fails the handshake — on
  // failure we re-read the CURRENT cert and retry before surfacing OFFLINE.
  // Remote dials aren't retried here (their cert isn't ours to refresh — the
  // RESTRICTED? diagnostics in bootstrapNetworking own that path).
  let connectBoot = boot;
  const isLoopback = (() => {
    try {
      return classifyAddress(new URL(boot.wtUrl).hostname) === "loopback";
    } catch {
      return false;
    }
  })();
  let connected = false;
  for (let attempt = 0; attempt < 3 && !connected; attempt++) {
    try {
      await networkProvider.connect(connectBoot);
      connected = true;
    } catch (e) {
      if (epoch !== sessionEpoch) return; // superseded mid-connect
      if (!isLoopback || attempt === 2) throw e;
      const fp = await refreshLocalFingerprint();
      if (fp && fp.base64) {
        connectBoot = {
          ...connectBoot,
          wtUrl: `https://127.0.0.1:${fp.port}`,
          certHashesB64: [fp.base64],
        };
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (epoch !== sessionEpoch) return; // superseded — the transport now belongs to the newer session
  activeBootstrap = connectBoot;
  await syncAccessPass();
  if (epoch !== sessionEpoch) return; // superseded — nothing of ours left to undo

  updateHUDP2P("CONNECTED", "#00e676");

  // Seeding readout: our own node serves on 0.0.0.0 whenever it runs —
  // every player is part of the hosting fabric unless their connection
  // blocks it. "Untested" until the self-test (or a real peer) proves it.
  const seedingFingerprint = await fetchLocalFingerprint();
  if (epoch !== sessionEpoch) return; // superseded — skip UI writes meant for this session
  if (seedingFingerprint) {
    setNetworkRow(
      "network-seeding-status",
      "SEEDING · untested — run Self-Test",
      "#d4a84b",
    );
  } else {
    setNetworkRow(
      "network-seeding-status",
      "BASIC · join-only (no local node)",
      "#ffb300",
    );
  }

  // 3. Initiate yrs state document handshake over Stream (Task 3.3)
  const channel = await networkProvider.openChannel("ysync");
  if (epoch !== sessionEpoch) {
    // Superseded mid-handshake — release the channel we just opened
    // (best-effort; the transport may already be torn down).
    try {
      await channel.writable.close();
    } catch {
      /* superseded transport */
    }
    return;
  }
  // 🦊 A new session has a lane of its own; its node tells it on this stream.
  myTickLane = null;
  const sync = new YjsSync({
    roomId: boot.roomId,
    channel,
    ...ysyncSigner(), // Slice 2: sign outgoing + verify-before-apply on inbound
    // 🤝 A node that holds the room counts as the room's own state
    // (nodeProof.ts, roomHolders.ts), with the owner's game closed.
    ...holderNodeTrust,
    // 🤝 The node dials the room's holders beside the pass's own hints, so
    // a returning visitor reaches the room through any of them while the
    // owner's computer is off.
    // 🛰️ And, in the welcome room, the holders the player's own pass to it
    // names (MY ROOMS): a pass added while the session waits is asked at
    // the next handshake.
    bootRecord: () => withHeldWelcomeRoutes(withHolderHints(networkProvider.getBootRecord(), boot.roomId)),
    // 🌉 The node reports the dial of the record's first computer on this
    // very stream: handed to the same handler as its other reports, for as
    // long as this is the page's session.
    onOtherEnvelope: (env) => {
      if (env.kind === "bridge" && yjsSync === sync) noteBridgeEnvelope(env);
      // 🦊 The lane our ticks carry, once per session: into our players
      // entry, so the room's other pages know which fox is ours.
      if (env.kind === "lane" && yjsSync === sync) {
        const lane = laneFromEnvelope(env);
        if (lane && lane !== myTickLane) {
          myTickLane = lane;
          updateLocalPlayerEntry();
        }
      }
    },
  });
  ssfDocStats.created++; // doc-lifecycle counter (see declaration)
  yjsSync = sync; // publish BEFORE start() so a concurrent leaveRoom can stop us
  // 💾 Tier A restore (room-durability-plan §3.2): apply the cached snapshot
  // BEFORE start(), so the opening SyncStep1 carries a real state vector (the
  // host ships only the missing delta), the restore is silent (no update-echo),
  // and an owned room's cached `owner` suppresses the claimRoomDefaults
  // rename-revert race. CRDT idempotence makes any interleaving safe; a corrupt
  // blob is discarded inside restoreRoomSnapshot (degrades to today's no-cache).
  const restored = await restoreRoomSnapshot(sync.doc, boot.roomId);
  const restoredFromCache = restored !== null;
  // ⛓️ A kept copy is usable room state for the posture probe (#272 review
  // round 4) only if it HELD the host's state when it was taken (round 5): the
  // writer snapshots a visit the host never answered too (our own presence in
  // an otherwise empty room), and that copy's doors are the defaults, which
  // read PUBLIC. For THIS join only: a superseding join reset the flag already.
  if (restored?.synced && epoch === sessionEpoch) roomReplicaSeeded = true;
  if (epoch !== sessionEpoch) {
    // Superseded during the cache read — same unwind as the post-start guard.
    const docWasDestroyed =
      (sync.doc as { isDestroyed?: boolean }).isDestroyed === true;
    try {
      await sync.stop();
    } catch {
      /* superseded transport */
    }
    if (
      !docWasDestroyed &&
      (sync.doc as { isDestroyed?: boolean }).isDestroyed
    ) {
      ssfDocStats.destroyed++; // doc-lifecycle counter (see declaration)
    }
    if (yjsSync === sync) yjsSync = null;
    return;
  }
  // 🚪🔥 A warm neighbour's replica, applied the same silent way (before
  // start()): the room is already known when the channel comes up, so the
  // arrival gate opens at once and the host ships only what changed since.
  if (neighbourWarmer.seedDoc(sync.doc, boot.roomId)) {
    console.log(`🚪🔥 joined ${boot.roomId} from its warm replica`);
    roomReplicaSeeded = true;
  }
  // ✍️ The signed list of what stands here by rights, as this computer has it
  // from the last time: before anybody else's data comes in, who may have
  // taken something out of it since.
  bindRoomChanges(sync.doc, boot.roomId, { ready: () => yjsSync === sync && roomStateArrivedNow(), isHeld: isTableHeld });
  // 🛰️ First run (firstRunSteps.ts): the handshake below asks the node to
  // dial every computer this welcome session's record names. The title
  // counts those computers from the record itself, BEFORE the handshake
  // leaves, so a report that comes back at once (a failure, an answer) is
  // never overwritten by a late "dialing"; the node's reports move each one
  // on from there (noteBridgeEnvelope). One the node is already linked to
  // has no dial to report: the node answers "connected" for it, once, on
  // this session's own stream.
  if (boot.roomId === DEFAULT_STATION.welcomeRoomId) {
    const own = localFingerprint?.iroh_node_id;
    const record = withHeldWelcomeRoutes(
      withHolderHints(networkProvider.getBootRecord(), boot.roomId),
    );
    for (const hint of collectMemberHints(record)) {
      if (hint.irohNodeId && hint.irohNodeId !== own) {
        noteDial(firstRunDial, hint.irohNodeId, "dialing");
      }
    }
    firstRunRepaint?.();
  }
  if (boot.roomId === bound?.roomId) {
    // 🏠🧭 The same count for the room this page takes the player to.
    const own = localFingerprint?.iroh_node_id;
    const record = withHolderHints(networkProvider.getBootRecord(), boot.roomId);
    for (const hint of collectMemberHints(record)) {
      if (hint.irohNodeId !== own) noteDial(boundDial, hint.irohNodeId, "dialing");
    }
  }
  await sync.start();
  if (epoch !== sessionEpoch) {
    // Superseded while the sync spun up. A concurrent leaveRoom may already
    // have stopped us (then this is a harmless double-stop); count the doc
    // as destroyed only if THIS unwind is what actually destroyed it.
    const docWasDestroyed =
      (sync.doc as { isDestroyed?: boolean }).isDestroyed === true;
    try {
      await sync.stop();
    } catch {
      /* superseded transport */
    }
    if (
      !docWasDestroyed &&
      (sync.doc as { isDestroyed?: boolean }).isDestroyed
    ) {
      ssfDocStats.destroyed++; // doc-lifecycle counter (see declaration)
    }
    if (yjsSync === sync) yjsSync = null;
    return;
  }
  // No awaits below this line — the epoch can no longer go stale mid-bind,
  // so every observer/handler below attaches to the CURRENT session's doc.
  // 🏘️ Nor can this: word that the player furnished the module on another
  // computer may have come in while the join waited (forgetMinted).
  const claimRoomDefaults = claimsDefaults();

  // 🚪🔥 A warm session (open, dialling, or already hung up) may have linked
  // this node to the room's host, and the node keeps that peer and does not
  // dial it again, so no bridge `connected` status may ever reach this
  // session. Arm the gate for every room hosted elsewhere and ask again, as
  // the background sessions do: only the host's own VERIFIED answer opens it,
  // never the node's unsigned replica.
  if (!roomHostedHere(boot.roomId)) {
    sync.markPeerLinked();
    sync.resync();
  }

  // 💾 Tier A persist: debounced snapshot writer (flushed again on server-sync
  // and finally in leaveRoom, synchronously before the doc is destroyed).
  // `owned` is sampled at write time — ownership can resolve after join.
  roomCacheHandle?.detach(); // stale handle from a superseded session, if any
  // 💾 Each snapshot records whether the replica HELD the host's state when it
  // was taken (#272 review round 5): seeded from a copy that did, or the state
  // arrived this session (`routeRoomReady`). A visit the host never answered is
  // cached for the next join's state vector, but not believed.
  const seededUsable = roomReplicaSeeded;
  roomCacheHandle = attachRoomCache(
    sync.doc,
    boot.roomId,
    () =>
      ownsOrMay(
        (sync.doc.getMap("roomInfo").get("owner") as string) || "",
        "build",
      ),
    () => seededUsable || routeRoomReady(sync, roomHostedHere(boot.roomId)),
  );
  {
    const cacheEpoch = epoch;
    void sync.whenServerSynced.then(() => {
      if (cacheEpoch === sessionEpoch) roomCacheHandle?.flushNow();
    });
  }

  // 3b. Route NODE-INITIATED envelopes (🐛 0.16.0 blocker fix): remote peers'
  // updates are bridged to us on node-opened streams — feed ysync frames into
  // the shared doc and surface bridge dial-status instead of failing silently.
  networkProvider.onEnvelope(
    (env: { kind?: string; payload?: string; room?: string }) => {
      if (env.kind === "ysync") {
        yjsSync?.ingestEnvelope(env);
        return;
      }
      // 🥣 Faucet lane (#231 onboarding): the node answers the dish's
      // status / take / give requests on the stream they came in on, and that
      // reply reaches faucetDish.ts through onFaucetReply below. A `faucet`
      // envelope on a node-opened stream is NOT the node's answer (the node
      // drops peer-sent ones, but an older node forwards them), so it is
      // ignored here: nothing a room peer sends may set the dish's address.
      if (env.kind === "faucet") return;
      // #231 P6b: the LOCAL node's own contact card (node-local lane: a P6b
      // node drops peer-sent ones, an older node forwards them, so the card
      // counts only with a valid signature by the node we are connected to —
      // #272 review round 15, `acceptNodeCard`). Kept for the passes minted
      // from here on.
      if (env.kind === "card" && typeof env.payload === "string") {
        try {
          const held = localNodeCard ?? readNodeCard();
          const kept = acceptNodeCard(held, JSON.parse(atob(env.payload)), localFingerprint?.iroh_node_id);
          if (kept && kept !== held) {
            localNodeCard = kept;
            writeNodeCard(kept);
          }
        } catch {
          /* malformed card: ignored */
        }
        return;
      }
      // 📌 #315: what other nodes sealed for this room's boards, opened by
      // the LOCAL node (node-local lane: a remote peer's `board` envelope is
      // dropped at the node). Every note and take-down in it is checked as
      // a reader checks the doc, so an older node forwarding a peer's copy
      // can hand us nothing a peer couldn't write into the doc itself.
      if (env.kind === "board" && typeof env.payload === "string") {
        try {
          const bytes = Uint8Array.from(atob(env.payload), (c) => c.charCodeAt(0));
          mergeBoardView(JSON.parse(new TextDecoder().decode(bytes)));
        } catch {
          /* malformed view: ignored */
        }
        return;
      }
      if (env.kind === "bridge") noteBridgeEnvelope(env);
    },
  );

  // Bind shared players map (issue #20 S2): stable per-install identity in
  // the room doc. Rebinds per join like roomInfo/chat below (T0 seam) — the
  // observer attaches to the FRESH doc and our entry is re-upserted, keyed by
  // player id so a Use-link rejoin overwrites instead of duplicating.
  const playersMap = sync.doc.getMap("players");
  (window as any).__players = playersMap; // debug handle (permanent, like __setOutfit)
  // 🦊 Remote foxes wear the outfit of the players entry that claims their
  // lane (peerLooks.ts); read afresh for this room, and on every change.
  peerDress = looksByLane(playersMap.entries());
  if (world) world.refreshPeerLooks();

  // Bind the shared games map (issue #45): per-table game state (checkers
  // v1) in the room doc, keyed by game-table furniture item id. Rebinds per
  // join like players/roomInfo/chat (T0 seam) — gamesDoc attaches its
  // observer to the FRESH doc and re-notifies every subscriber (mounted game
  // UIs + the in-world board mirror in world.ts).
  bindGamesDoc(sync.doc, boot.roomId);

  // 🎰 Bind the shared casino map (#69 G1/G2): chips + cage ledger + roulette
  // table state. Rebinds per join like games/furniture (T0 seam). The
  // computed tables' signature checks past a recount's budget go to
  // WebCrypto once its self-test passes (keypair fastStrictCheck): a page
  // joining a busy table checks its records about ten times sooner.
  void enableFastStrictChecks();
  bindCasinoDoc(sync.doc, boot.roomId, () => sync.resync());

  // 🤖 #77C: bind the shared robot map — per-dock routine config. Same T0 seam.
  bindRobotDoc(sync.doc);
  // 🏗️ The modules being built here, after the robots that build them.
  bindModuleBuildDoc(sync.doc, boot.roomId);

  // 🚏📋 Bind the departures map (build notes A6): the ferries calling at
  // this room, as their riders' games published them, and each board's gate
  // setting. Same T0 seam — the boards re-read on the fresh doc.
  bindDeparturesDoc(sync.doc);

  // 📌 Bind the room boards (#315): the corkboard's and the notice case's
  // signed notes. Same T0 seam. The getters are this join's: the room the
  // notes are signed into, its owner's key (read live, it can land after
  // the doc), the deed, our name, and whether the host's own state has
  // arrived (only then may a board trim what no reader would show): a frame
  // from the live host, or this machine's node's answer for a room it hosts
  // (routeRoomReady, #330 review: an owner alone in their own room never
  // links to a peer, so `linkedSynced` alone would never let them trim).
  bindBoardDoc(sync.doc);
  // 💬 Public chat rooms posted in this module (the desk's CHAT ROOMS).
  bindChatListingsDoc(sync.doc, boot.roomId);
  setBoardDeps({
    roomId: () => boot.roomId,
    ownerPub: () => roomOwnerInfo(boot.roomId).ownerPub,
    isOwner: () => yjsSync === sync && currentRoomDeedIsMine(),
    myName: () => getPlayerName(),
    canTrim: () => yjsSync === sync && routeRoomReady(sync, roomHostedHere(boot.roomId)),
    // From this room's doc, never the scene's FURNITURE (#332 review): the
    // scene can still hold a board the layout removed, or its old kind.
    boardOfItem: (itemId) => boardKindOf(placedFurnitureIn(sync.doc, itemId)?.kind),
  });
  // 🖍 The chalkboards' marks: same seam, and a trim waits for the host's
  // state as a board's does.
  bindChalkDoc(sync.doc);
  setChalkDeps({ canTrim: () => yjsSync === sync && routeRoomReady(sync, roomHostedHere(boot.roomId)) });

  // 🎉 Bind the shared party map: who the guest of honour is, and each cake's
  // candles / gift's lid / speaker's switch. Same T0 seam — a joiner must walk
  // into a party that has already happened and see the candles already out.
  bindPartyDoc(sync.doc);

  // 📺 Bind the shared tv map (#186): what each set shows and who holds its
  // remote. Same T0 seam — a joiner walks in on a movie already running and
  // anchors its clock to the sample it finds.
  bindTvDoc(sync.doc);
  // 📦 The room a FILE is imported or fetched for: the node shares a blob
  // only with that room's members (blobLane.ts). In a room this machine
  // hosts, its node also keeps copies of what the TV plays, for visitors
  // who come after the one who shared it has left.
  setBlobLaneRoom(boot.roomId, roomHostedHere(boot.roomId));
  // 🕹 Bind the shared arcade map (#193): each cabinet's game, and
  // who is at its controls. Same T0 seam.
  bindArcadeDoc(sync.doc);

  // 🛰️ Bind the SHARED station atlas: the doc's `atlas` map two-way merges
  // with the local visitation atlas, so a first-time visitor renders the
  // whole station from space immediately. Seeds don't travel (credential
  // rule in stationAtlas.ts) — the own-room seed rides only while a door's
  // passage policy is public.
  bindStationAtlasDoc(sync.doc, {
    roomId: boot.roomId,
    // 🔑 ACCESS, and only access. Owner ruling: anyone may see a module's
    // OUTSIDE — its size, its position, its connections — so all of that
    // gossips unconditionally (stationAtlas pushAtlasToDoc). What this gates is
    // the SEED: the credential that lets a stranger dial in. It is set per
    // door, in the door's own control panel (PASSAGE), and the same setting is
    // what canPass enforces when someone tries to walk through.
    //
    // This used to iterate the four cardinal NAMES, and readDoorPolicy returns
    // the default `public` for a cardinal the room does not even have — so the
    // predicate was ALWAYS TRUE and no room could be unlisted. Iterate the
    // doors the room actually has, and fail CLOSED when it has none public.
    isPassagePublic: roomPassageIsPublic,
  });

  // Bind the shared furniture-layout map (issue #60 E4): keyed by furniture
  // item id, drives world.reconcileFurniture on every change (incl. the initial
  // sync burst that gives a joiner the host's arrangement). Rebinds per join
  // like players/games/roomInfo (T0 seam).
  forgetRoomPanels(); // before the furniture lands, which queues a look at them
  forgetNews();
  bindWaterDoc(sync.doc, isOfficialRoom(boot.roomId)); // 💧 how full the pools in it are
  bindFurnitureDoc(sync.doc);
  bindCratesDoc(sync.doc); // 📦 …and what is in the crates among it
  bindStallDoc(sync.doc); // 🏷️ …and what of that is for sale
  bindSales(sync.doc, boot.roomId); // 🏷️ what its owner asks for something in it, and what was paid
  bindKnittingDoc(sync.doc); // 🧶 …and what its knitting machines knit
  bindSewingDoc(sync.doc); // ✂️ …and what lies on its sewing benches
  bindMovesDoc(sync.doc); // ✋ …and what of it players picked up and set down
  bindMachiningDoc(sync.doc); // ⚙️ …and what is cut, rolled and bent on its metal machines
  bindSuitDoc(sync.doc); // 👩‍🚀 …and its space suits and its airlock
  bindRadioDoc(sync.doc); // 📻 …and the key to the radio of its station
  bindSpinningDoc(sync.doc); // 🧵 …and what its spinning machines spin
  bindLoadsDoc(sync.doc); // 🧺 …and what players put into both
  bindWarehouseDoc(sync.doc); // 🏬 …and what holds for its racks
  bindGuestsDoc(sync.doc, boot.roomId); // 📒 …and what guests wrote in it
  bindLoaderHere(sync.doc, boot.roomId); // 🤖📦 …and what the robots do that load ferries
  bindSwapsDoc(sync.doc); // 🤝 …and what players say who swap something

  // 🚀 #30 SH2 + SH3: the ship's own doc (fuel level + flight state machine)
  // rides the room doc too. Rebinds per join RIGHT AFTER furniture — a helm
  // that reads fuel truth must see the fresh doc BEFORE its subscribe fires
  // (the helm's REFUEL/DEPART/REDOCK writers all read the CURRENT record
  // through writeFlightRecord's transition gate, so a subscribe firing against
  // the stale doc would refuse legal advances). Fuel-tank capacity is DERIVED
  // from furniture, so the two docs are consumed together in the helm UI;
  // binding shipDoc right after furniture guarantees both observers are
  // installed before the first reconcile. The exterior view reads it too,
  // indirectly: its planet backdrop comes from planetForRoom, whose
  // room-station resolver (set below) places a free-flying ship by its
  // flight record.
  bindShipDoc(sync.doc);
  // ⛏️ …and what its crew has dug of the day's rocks, and its robots.
  bindOreDoc(sync.doc);
  bindRobotDigDoc(sync.doc);
  clearShipArrivalNote(); // the last ship's arrival is not this room's
  bindStationKeepingDoc(sync.doc);
  bindStationMoveDoc(sync.doc);
  bindIceFuelDoc(sync.doc); // 🧊⛽ and what its tanks got out of ice
  bindTapsDoc(sync.doc); // 🛢️ …and what went out of them into gas cans, or came in out of cans
  bindHosesDoc(sync.doc); // 🪢 the hoses on its hull, to other modules

  // Bind the shared door-pairing map (issue #64): keyed by door id, drives
  // world.reconcileDoors so a module another user docks to a door becomes visible
  // + enterable for everyone. Rebinds per join like furniture/games (T0 seam).
  bindDoorsDoc(sync.doc);

  // #67 D1/D1b: per-door policy + rights requests/grants ride the same doc.
  bindDoorPolicy(sync.doc);
  // 🛂 …and so do the ships asking for a gate here, and the answers.
  bindDockAsks(sync.doc);

  // 🪐 After the ship, trim and door records: the summary publishes the
  // first two at once, and whether this room is a ship (not one bolted into
  // a station) is read from this room's doors, never the last room's.
  // The station this room belongs to must be known before the summary's
  // first pull and publish, which pin it (and its planet) against the caps.
  setStationRoomSource(() => activeBootstrap?.roomId ?? "");
  bindPlanetSummaryDoc(sync.doc, {
    currentStation,
    // The stations this install saved go out under its own id, which tells
    // two installs' records of one place apart.
    installId: getStationOwnerId,
    // The trim on the orbit its station flies: a burn on another slot (a
    // tab that places the room elsewhere) never stands in for it.
    localTrim: () => readOrbitTrim(currentStation()),
    ship: planetShipStatus,
    // Only a room known to be no ship withdraws its entry: a ship whose
    // planet is not placed yet also reads null from planetShipStatus.
    // Its trim (localTrim) is read here, so a trim this room takes back spreads.
    currentRoom: () => activeBootstrap?.roomId || null,
    // ⚓🚦 Its gates are news only once this visit's harvest has read them.
    gatesReadHere: () => gatesReadIn !== null && gatesReadIn === activeBootstrap?.roomId,
    notShipRoom: () => {
      const roomId = activeBootstrap?.roomId ?? "";
      if (!roomId) return null;
      return isShipReady() && !isStationRoom(roomId, []) && !isBoltedIntoStation(readPhysicalDoors(), roomId) ? null : roomId;
    },
    // 🚀 A ship by its own record, with a part off too. Bolted into a station
    // it is a room of that station, whatever it was before.
    shipRoom: () => {
      const roomId = activeBootstrap?.roomId ?? "";
      if (!roomId || !hasShipRecord()) return null;
      return isBoltedIntoStation(readPhysicalDoors(), roomId) || atlasComponent(readAtlas(), roomId).size > 1 ? null : roomId;
    },
    // Our own home, and a station this game made (minted from no door), are
    // stations with or without a node to answer for them.
    roomKnown: () => {
      const roomId = activeBootstrap?.roomId ?? "";
      const minted = mintedRoomTemplates.get(roomId);
      return roomReplicaSeeded || roomStateArrivedNow() || roomId === getDefaultRoomId() || (!!minted && !minted.birthWall);
    },
  });

  // 🛰️ #65: exterior attachments (solar panels) ride the room doc too.
  bindExteriorDoc(sync.doc);

  // 🤝 The nodes that hold this room ride its doc, each signed by its own
  // player (roomHolders.ts; T0 seam).
  bindHolderNodes(sync.doc);

  // 🧱 #66 S1: the floor plan (door placements) rides the doc; re-derive the
  // door anchors from the fresh doc immediately (joiners see slid doors).
  bindFloorPlan(sync.doc, readAtlas()[boot.roomId]?.dims);
  world?.reconcileDoorPlacements();
  world?.reconcileRoomShape();

  // 🚪↔🛰️ #28 S4: the door-LAYOUT map (WHICH doors the room has) rides the doc,
  // separate from the pairing map + floor-plan position. Binding re-notifies →
  // world.reconcileDoorLayout runs immediately (a joiner sees the host's door
  // set); an unseeded room keeps the local cardinal defaults.
  // ⛓️ N8: the door-POLICY doc is bound above; with this bind both of the docs
  // the public-room probe reads are this room's, so name it first — the bind's
  // own notify then re-stamps the room cap with the real passage reading.
  doorDocsBoundFor = boot.roomId;
  bindDoorLayoutDoc(sync.doc);
  // 🪟 #80: window layout syncs the same way (rebinds per join at the T0 seam).
  bindWindowLayoutDoc(sync.doc);
  // 🖼️ #80 S6: wall coverings (surface → wallpaper preset) ride the doc too.
  bindWallpaperLayoutDoc(sync.doc);
  // 🎨 #184: air-hockey table skins (item id → theme) ride the doc too, so a
  // joiner sees the host's tables in the right colours on entry.
  bindAirHockeyThemeDoc(sync.doc);
  // 🗄 Where each computer desk's items are (the webcam, the headphones).
  bindDeskGearDoc(sync.doc);
  // 🖥 Which helms carry a flight computer, and its PIN (a salted hash). A
  // PIN typed in another room lends nothing here.
  bindFlightComputerDoc(sync.doc, boot.roomId);

  // 🗺️ #62 P5: this room joins the local station atlas (name + doors + seed).
  // Armed HERE — every doc this harvest reads (doors, doorLayout, floorPlan)
  // is bound above, so the pose snapshot and the pairing map finally describe
  // the same room.
  setAtlasHarvestArmed(true);
  harvestStationAtlas();
  // 📺 #186: the TVs are driven again — every doc the drive reads (tv,
  // furniture) is bound above; leaveRoomNow disarmed it synchronously so no
  // tick during the leave's flush touched the departed room.
  armTvDrive(true);
  // 🛑🛰️ #157: the first-person shells are laid out AROUND THE CURRENT ROOM, so
  // they are re-posed the moment that room changes — not only when a door or
  // shared-atlas event happens to follow. On the first join of a launch neither
  // does: the shells were built at boot in the HOME id's frame, the doors doc
  // notified above before the listeners below exist, and a resume into a
  // warm-cached room syncs nothing new. The window then showed the station
  // laid out around the wrong room while the exterior (rebuilt on every
  // activation) had it right.
  world?.refreshFpNeighbourShells();
  // 🛰️ …and again once the host's state has actually landed: the call above
  // is a no-op on an unsynced replica (see harvestStationAtlas), and a room
  // with no door changes after the sync would otherwise never be harvested
  // this visit. Epoch-guarded like every post-await write; a gate timeout
  // leaves the room unharvested rather than recording an empty replica.
  // 🚪🔥 …and once the live state has truly arrived: a warm or cached join can
  // pass the arrival gate on owner+name before roomStateArrivedNow holds, and
  // a sync that changes no door would never notify the door listeners.
  // ⛓️ The room cap likewise (#272 review round 4): its posture probe says
  // UNKNOWN until the room's state is usable, so the reading the state now
  // allows goes to the node here, door change or none.
  for (const synced of [sync.whenServerSynced, sync.whenLinkedSynced]) {
    void synced.then(() => {
      if (epoch !== sessionEpoch || yjsSync !== sync) return;
      roomPlanArrived(sync.doc);
      // 🪑 Nobody has come to furnish this module yet (its maker will, as they
      // first walk in): what stands in it on screen is from the room we left.
      const listed = readAtlas()[boot.roomId];
      if (listed?.dims && !listed.owner && !sync.doc.getMap("roomInfo").has("owner") && furnitureDocSize() === 0) {
        world?.reconcileFurniture(new Map(), /* empty */ true);
      }
      refreshWarmNeighbours();
      // 🪐 A one-room station held back until its state was here (roomKnown).
      publishPlanetSummary();
      // 📌 A board view the node sent before the host's state arrived.
      retryBoardView();
      // 🤝 This computer's node, filed now the room's state is here, and the
      // pass's hints read again.
      refileHolderNode();
      refreshPassHints();
      void networkProvider.refreshRoomCap();
      // 🏗️ What was picked for a module may be on file before its state is here.
      void furnishAroundPlayer();
    });
  }
  void awaitInitialRoomState(SYNC_GATE_MS).then(() => {
    if (epoch !== sessionEpoch || yjsSync !== sync) return;
    harvestStationAtlas();
    // 🚪🔥 This room's neighbours, warmed for the next crossing.
    refreshWarmNeighbours();
    // 🏗️ A construction robot whose dock left the layout before we came: only
    // once the room's state is here is its absence known. After a gate
    // timeout that is whenever the state lands, still this visit.
    onRoomStateReady(sync, () => {
      if (epoch !== sessionEpoch || yjsSync !== sync) return;
      releaseOrphanedDocks();
    });
    refreshExteriorView();
    // #157: this harvest can rewrite the current room's own edges (hop 1 of
    // every pose) without any doc event — the shells follow it like the
    // exterior does.
    world?.refreshFpNeighbourShells();
  });

  // 🚀 The company that the room is lent to: its book lies in the doc, and what
  // the player has of it goes in there. (And its record from before books.)
  bindCompanyRoom(sync.doc, boot.roomId);
  bindVentures(sync.doc);

  // 📤 Transfer offers: the room's one-time redemption records (nonce marks)
  // ride the same doc.
  bindOffers(sync.doc);
  // 🏦 Treasury caches: signed display records over this room's doc (plan §14).
  // Verify-on-read only — nothing here is authoritative (invariant 5). The
  // genesis pin (§17.5) rejects records from any other network.
  bindTreasuryDoc(sync.doc, {
    verifySig: verifyIdentity,
    // An unconfigured build passes null, which treasuryDoc reads as "no
    // network configured" and closes the cache: no record can match, so none
    // is displayed. Substituting a plausible-looking hex placeholder here
    // would instead make it the live network, and any peer could publish
    // records under it.
    networkGenesisChallenge: treasuryNetwork().genesisChallenge,
  });
  // A new document means a new key space: every treasury cursor, offset and
  // open-detail id was minted against the previous room's map and is junk
  // here. See resetTreasuryNavigation for what applying them anyway did.
  resetTreasuryNavigation();
  // Debug handle alongside __ssfRoomId — the live room doc for console
  // inspection and test harnesses (dev-stage posture, like __ssfIdentity).
  (window as any).__ssfDoc = sync.doc;
  // And whether this room's state is live: `linked` is true once a VERIFIED
  // frame from the room's host has applied, which a cached copy of the room
  // never is (scripts/drill-link.mjs waits on it).
  (window as any).__ssfSync = { linked: () => sync.linkedSynced, server: () => sync.serverSynced };

  // 🤝 Co-present settlement requests ride THIS room's doc — observe per-join
  // (the doc changes each room), tearing down the prior room's observer. When
  // a request lands: the maker auto-picks-up pending ones addressed to their
  // offers, and the app repaints so the receiver sees status + the maker sees
  // the inbox. copresentHandled is reset so a new room starts clean.
  settleReqUnsub?.();
  copresentHandled.clear();
  copresentPinged.clear();
  offerCopresentPending = "";
  {
    const settleDoc = sync.doc;
    settleReqUnsub = subscribeSettleReq(settleDoc, () => {
      if (yjsSync?.doc === settleDoc) {
        notifyNewCopresentRequests();
        renderVenturesApp();
      }
    });
  }

  // Staged room-list (issue #60): restore + background-warm the saved passes
  // once (the node is up here), and tell the manager which room is active so
  // its pass reads CURRENT and the room we LEFT re-warms in the list.
  if (!roomPassesInited) {
    roomPassesInited = true;
    initRoomPasses({
      decode: decodeBootstrapInput,
      resolve: resolveBridgeBootstrap,
      renew: withoutFormerPass,
    });
    // Contacts (keyed identity §8): our card embeds our node reachability (the
    // same local hint passes carry) so a friend can dial us for a DM / mesh link.
    // #231 P6b: the ROUTE alone, never our node's contact card (#272 review
    // round 7): a personal card goes wherever the player pastes it and, with
    // consent, on through friend-of-friend introductions, outside any room;
    // our card rides only in a private room's pass, by that room's switch.
    initContacts({
      myName: () => getPlayerName(),
      myHints: () => {
        const hint = localFingerprint ? getLocalNodeHint(localFingerprint) : null;
        return hint ? routeHint(hint) : null;
      },
    });
    initDirectMessages({
      resolve: resolveBridgeBootstrap,
      myName: () => getPlayerName(),
    });
    /** Computers that may have open what is everybody's (the lobby chat, the
     *  market's board): friends first, then other contacts, then the mesh. */
    const knownHints = (): RoomMemberHint[] => {
      const out: RoomMemberHint[] = [];
      for (const c of listContacts().sort((a, b) => Number(b.friend) - Number(a.friend))) {
        const h = c.hints as RoomMemberHint | undefined;
        if (h && typeof h.irohNodeId === "string") out.push(routeHint(h));
      }
      for (const p of dialCandidates()) if (p.hints) out.push(routeHint(p.hints));
      return out;
    };
    // 💬 Chat rooms (the desk's CHAT ROOMS): the DM transport, our node's
    // route (no card) for invites, and where the lobby can start dialing.
    initChatRooms({
      resolve: resolveBridgeBootstrap,
      myName: () => getPlayerName(),
      myHint: () => {
        const hint = localFingerprint ? getLocalNodeHint(localFingerprint) : null;
        return hint ? routeHint(hint) : null;
      },
      lobbyHints: knownHints,
    });
    // 📋 The market's board: one shared document too, open from when somebody first looks at it, or
    // while they have something listed.
    initMarketBoard({
      resolve: resolveBridgeBootstrap,
      myName: () => getPlayerName(),
      hints: knownHints,
    });
    // 🚕 Rides are on it, too: who asks for one, and who offers to come.
    initRides(ridesHereNow);
    const toModules: FareDeps = {
      passTo: resolveOwnRoomAddress,
      visit: (room, change) => (yjsSync && room.roomId === activeBootstrap?.roomId ? Promise.resolve(roomStateArrivedNow() && change(yjsSync.doc)) : rideLink.visit(room, change)),
    };
    initRideGates({ ...toModules, playerName: getPlayerName });
    initFares(toModules);
    // 📠 And a fax comes out of a printer in another room, often one of a friend's that the player only visited: the atlas has the way there.
    initFaxes({ passTo: async (roomId) => (await resolveOwnRoomAddress(roomId)) ?? localSeedForRoom?.(roomId) ?? null, visit: (room, change) => (room.roomId === activeBootstrap?.roomId ? toModules.visit(room, change) : faxLink.visit(room, change)), link: faxLink, nameOf: roomNameNow, hear: hearPrinter });
    // 📐 And a room that is built from a blueprint goes by the same rules as a piece that is put down in EDIT ROOM.
    initBlueprints({
      edits: () => canEditRoom().ok,
      name: () => roomNameNow(activeBootstrap?.roomId ?? ""),
      theme: () => (yjsSync?.doc.getMap("roomInfo").get("theme") as RoomTheme | undefined) ?? "interior",
      gate: (anew) => (world ? placementGate(world, anew) : () => false),
      built: () => {
        world?.reconcileDoorPlacements();
        world?.updateSideWallCoverage();
      },
    });
    // 🚀 The books of the player's companies, each a shared document of its own as well.
    initCompanyBooks({ resolve: resolveBridgeBootstrap, hints: knownHints });
    setModuleChatSource({
      roomId: () => yjsSync?.roomId ?? null,
      lines: moduleChatLines,
      send: (text, extra) => pushRoomChatLine(text, extra),
    });
    // 💬 BLOCK (on the desk, or in another tab) redraws the phone's room
    // chat, which hides blocked players too.
    // 📞 Calls (the desk's VIDEO CHAT and the call card): our inbox through
    // our node, ringable by contacts who are not blocked.
    initCalls({
      pub: () => getIdentityPub(),
      name: () => getPlayerName(),
      look: () => lookToArray(loadSavedLook() ?? { ...DEFAULT_LOOK }),
      outfit: () => loadSavedOutfitId() ?? "default",
      hint: () => {
        const hint = localFingerprint ? getLocalNodeHint(localFingerprint) : null;
        return hint ? routeHint(hint) : null;
      },
      sign: (b) => signIdentity(b),
      verify: (pub, b, sig) => verifyIdentity(pub, b, sig),
      isContact: (pub) => !!getContact(pub),
      isBlocked: (pub) => isBlocked(pub),
      hintsOf: (pub) => {
        const h = getContact(pub)?.hints as RoomMemberHint | undefined;
        return h && typeof h.irohNodeId === "string" ? [routeHint(h)] : [];
      },
      nameOf: (pub) => getContact(pub)?.name ?? "CLONE",
      transport: nodeCallTransport(resolveBridgeBootstrap),
      store: localStorage,
    }).start();
    // 📻 The radio of the station: nine channels for everybody aboard, and those outside in a space suit.
    const radio = initRadio({
      pub: () => getIdentityPub(),
      name: () => getPlayerName(),
      sign: (bytes) => signIdentity(bytes),
      isSigned: isSignedBy,
      isBlocked: (pub) => isBlocked(pub),
      resolve: resolveBridgeBootstrap,
      hints: () => [...collectMemberHints(activeBootstrap).filter(({ irohNodeId }) => irohNodeId !== localFingerprint?.iroh_node_id), ...knownHints()],
      place: radioPlace,
      isInSuit: () => suitOn() !== null,
      isDocked: isPhoneDocked,
    });
    mountRadioCorner(radio, () => (window as unknown as { __ssfOpenRadio?: () => void }).__ssfOpenRadio?.());
    // The suits show it on their chests, too: the player's own, and those of the others.
    radio.onChange(showRadioOnSuits);
    {
      const card = mountCallCard({
        videoWindowUp: () => isVideoWindowUp(),
        holdPhone: (on) => {
          onPhoneCall = on;
          try {
            world?.getPlayer().setPhoneToEar(on);
          } catch {
            /* no world yet */
          }
          // The room's other pages see our fox hold its phone too.
          updateLocalPlayerEntry();
        },
      });
      window.addEventListener("ssf-video-window", () => card.refresh());
      // 🦊🎙️ YOUR FOX AND VOICE (VIDEO CHAT): the look on our fox, and a
      // call on now changes voice at once.
      setFoxEditorHost({
        applyLook: (look) => applyOwnLook(look),
        voicePicked: (v) => callSound.setVoice(v),
      });
    }
    let blockedSig = listBlocked().join("|");
    onChatRoomsChange(() => {
      const sig = listBlocked().join("|");
      if (sig === blockedSig) return;
      blockedSig = sig;
      try {
        rebuildPhoneChatLog?.();
      } catch {
        /* the room's doc may be gone; the next room draws afresh */
      }
    });
    // 🕸️ Mesh peer store (§7 M1): harvest every contact/friend into the durable
    // trust-weighted pool, and re-harvest whenever contacts change.
    initPeerStore({ selfPub: () => getIdentityPub() });
    harvestContactsIntoMesh();
    subscribeContacts(harvestContactsIntoMesh);
    // Friend-from-roster: contact changes swap the CLONES SEEN row button for
    // the ★ FRIEND badge (and vice versa on removal) without a doc change.
    subscribeContacts(() => renderPhonePlayersList());
    // #67 D1b: policy/request/grant changes repaint an OPEN keypad live — a
    // grant landing while the guest stares at the pane unlocks it in place.
    // ⚓ #163: a port fitted or removed re-dresses the space view too (the world
    // draws the port itself; the exterior's atlas links follow the doors doc).
    subscribeDoorPolicy(() => {
      world?.dockingSystem?.refreshPolicyUI();
      refreshExteriorView();
    });
    // 🛂 A ship asked for a gate here, or the owner answered: an open door
    // panel shows it.
    subscribeDockAsks(() => world?.dockingSystem?.refreshPolicyUI());
    // ⚓🚦 A port fitted, removed or renumbered changes the station's gates; a
    // rights request or grant changes none, so it harvests nothing.
    subscribeDoorPolicyRecords(() => harvestStationAtlas());
    // 🏗️ The modules being built here: World draws them, the rest of the
    // station hears of them, and as one is begun, called off or joined, its
    // door's gate closes or opens (doorPolicy.ts). 🛢️☀️ A fuel tank or a solar
    // panel in hand is World's to draw, and until then or after that the hull's.
    let builtAt = "";
    let newsTold = "";
    let hosesTold = "";
    subscribeModuleBuilds(() => {
      world?.refreshBuilds();
      const news = JSON.stringify(buildNewsHere());
      if (news !== newsTold) {
        newsTold = news;
        harvestStationAtlas();
      }
      const held = JSON.stringify([[...doorsHeld().keys()], hullBuilds().map(({ record }) => jobIdOf(record))]);
      if (held === builtAt) return;
      builtAt = held;
      world?.dockingSystem?.refreshPolicyUI();
      world?.dockingSystem?.refreshProvisionGhost();
      refreshExteriorView(); // its frame takes them in
    });
    // 🤝 A holder's node record landed, moved or went: the pass's hints and
    // the ACCESS app's list (refreshPassHints repaints it).
    subscribeHolderNodes(refreshPassHints);
    // 🚀 News in a company's book: whose the shares are, who may build where, and
    // which modules are lent to it.
    onBooksChange(() => {
      renderVenturesApp();
      renderBankApp();
    });
    subscribeVentures(() => renderVenturesApp());
    // 🏦 PR C: a treasury record landing (proposal, vote, policy cache) repaints
    // an open TREASURY view. Registered once — the listener set is module-level
    // in treasuryDoc, so it survives every rebind.
    subscribeTreasury(() => queueTreasuryRepaint());
    // 📤 An offer mark landing remotely (someone redeemed/revoked while we
    // look at the app) repaints the OFFERS OUT rows and transfer history live.
    subscribeOffers(() => renderVenturesApp());
    // ⚖️ A cupola that raced a door, window or furniture write ends once the
    // merged docs show the clash — after this tick's reconciles have run, so
    // the furniture list it checks matches the doc.
    let cupolaSettleQueued = false;
    const queueCupolaSettle = () => {
      if (cupolaSettleQueued) return;
      cupolaSettleQueued = true;
      setTimeout(() => {
        cupolaSettleQueued = false;
        settleCupolaConflicts();
      }, 0);
    };
    subscribeFurniture(queueCupolaSettle);
    subscribeWindowLayout(queueCupolaSettle);
    subscribeDoorLayout(queueCupolaSettle);
    subscribeExterior(queueCupolaSettle);
    queueCupolaSettle(); // …and a clash already in the docs on join
    // 🖥️ The room's control panel moves by itself when something comes to
    // block it, and on the way into a room where it is blocked. A room that
    // has none gets one. A moment after the last change, so a room set lands
    // whole; the room's owner first, and others who may edit only if it is
    // still needed then.
    let panelSettle = 0;
    const queuePanelSettle = (wait = holdsRoomDeed() ? 800 : 2500) => {
      window.clearTimeout(panelSettle);
      panelSettle = window.setTimeout(() => {
        const said = yjsSync && !roomStateArrivedNow() ? null : settleRoomPanels();
        if (said === null) queuePanelSettle(500);
        else if (said) showHint(said, 5000);
      }, wait);
    };
    subscribeFurniture(() => queuePanelSettle());
    subscribeDoorLayout(() => queuePanelSettle());
    subscribeFloorPlan(() => queuePanelSettle());
    queuePanelSettle();
    // 🧱 #66 S1: door placements re-derive every anchor live (both tabs see
    // the door slide), refresh an open keypad's POSITION row, and re-dress
    // the exterior (a slid door carries its vestibule and dock port along).
    subscribeFloorPlan(() => {
      queueCupolaSettle();
      world?.reconcileDoorPlacements(); // first: the rest reads where the doors are
      // 🔭 A resize or a cupola set / cleared changes what the atlas maps
      // draw of this module (issue 219): harvest it then, not on every door
      // slide the floor plan also carries.
      const shape = JSON.stringify([readRoomDims(), endCupolaWalls()]);
      if (shape !== atlasShapeHarvested) {
        atlasShapeHarvested = shape;
        harvestStationAtlas();
        world?.refreshFpNeighbourShells();
      }
      world?.reconcileRoomShape(); // 📐 resized, or 🔭 a cupola set / cleared
      multiScaleZoom?.roomResized();
      roomEdit.onFloorPlanChanged(); // …and an open edit session's 🔭 label
      world?.dockingSystem?.refreshPolicyUI();
      world?.dockingSystem?.refreshProvisionGhost(); // its room shell shows the cupola
      refreshExteriorView();
    });
    // 🚀 #30 SH1: furniture changes re-dress the hull (engine bells / saddle
    // tanks appear in the exterior as fittings land inside).
    subscribeFurniture(() => refreshExteriorView());
    // 🪢 A hose was fitted to this module, opened or taken off: the rest of the station hears of it.
    subscribeHoses(() => {
      const news = JSON.stringify(hoseNewsIn(sync.doc, boot.roomId));
      if (news === hosesTold) return;
      hosesTold = news;
      harvestStationAtlas();
      refreshExteriorView();
    });
    // ⚖️ Two + ADD presses that raced each other settle to one (every peer
    // reaches the same verdict from the doc alone).
    subscribeFurniture(() => { reconcileConcurrentAdds(); });
    // 🪟 #80 S4: window changes recut the CURRENT room's exterior shell (holes +
    // glass) while at zoom 3 — refreshExteriorView early-returns off-level.
    subscribeWindowLayout(() => refreshExteriorView());
    // 🗺️ #62 P5: door changes update the atlas + the whole-station render.
    subscribeDoors(() => {
      harvestStationAtlas();
      refreshWarmNeighbours(); // 🚪🔥 a door paired, unpaired or re-aimed
      refreshExteriorView();
      // 🛑🛰️ #80 S5: the local room's own edges just changed the atlas → re-pose
      // the station-through-the-window shells (they depend only on the atlas).
      world?.refreshFpNeighbourShells();
      // ⚓ #163: a dock made or released — here, by a peer, or by the far
      // room's write landing — repaints an open door pane's DOCK row and the
      // helm's docking computer.
      world?.dockingSystem?.refreshPolicyUI();
    });
    // The exterior's atlas walk starts from the CURRENT room.
    setExteriorRoomId(() => activeBootstrap?.roomId ?? "");
    // 🪐 …and the station registry's "which station am I in" (holotable).
    setStationRoomSource(() => activeBootstrap?.roomId ?? "");
    // 🚚 …and every station move this install has seen (stationMove.ts), so a
    // moved station stays moved in every room.
    installStationMoveResolver();
    // 🛰️ #30 SH3: the helm flies between the stations the record lists. A
    // station's berth is its welcome room, dockable when this client holds a
    // seed for it (localSeedFor: its own home's address, the atlas's, a pass
    // in ACCESS or the module ledger, or the build's own for the default one).
    // A seed is only this room's when it names this room (atlas entries can
    // come from peers): one naming another room would dock elsewhere.
    const seedNames = (seed: string | undefined, roomId: string): seed is string => {
      if (!seed) return false;
      try { return roomIdFromSeed(seed) === roomId; } catch { return false; }
    };
    const localSeedFor = (roomId: string): string | undefined => {
      // 🏠 The player's own home: its address is their own node's, whatever a
      // peer's copy of the atlas says.
      const home = roomId === getDefaultRoomId() ? ownHomeSeed() : undefined;
      if (home) return home;
      const atlasSeed = readAtlas()[roomId]?.seed;
      if (seedNames(atlasSeed, roomId)) return atlasSeed;
      // 🎫 A pass in ACCESS, or a module built here, that the atlas has no
      // seed for: it takes one only from a visit, or from a door that leads
      // there.
      const held = heldPassFor(roomId);
      if (held) return held;
      // The build's own pass for the default station is trusted as shipped.
      if (roomId === DEFAULT_STATION.welcomeRoomId && DEFAULT_STATION.welcomeRoomLink) return DEFAULT_STATION.welcomeRoomLink;
      // 🚕 A pass that a rider gave, to a gate where they are picked up, or go to. (It is their word alone: last of all.)
      return passFromRide(roomId);
    };
    // A remembered berth names its room only; the pass comes from here.
    setBerthSeedResolver(localSeedFor);
    // 🚏🤖 …and the gate keeper's publishes to a ferry's other stops.
    localSeedForRoom = localSeedFor;
    // ⚓ The station a dock leads into, as the directory's `here` reads it,
    // so DEPART files the right dock under the station it leaves. A dock
    // between two of the ship's own doors leads into none.
    setBerthStationResolver((roomId) =>
      roomId && roomId !== activeBootstrap?.roomId ? stationForRoom(roomId)?.id ?? null : null);
    // ⚓ A station's public berth: its door's own wall and lateral, as the
    // atlas last saw them from inside its room.
    setBerthPoseLookup((roomId, doorId) => {
      const door = readAtlas()[roomId]?.doors[doorId];
      return door?.wall ? { wall: door.wall, lateral: door.lateral } : null;
    });
    setStationDirectory(
      directoryFromStationRecords(
        () => listStations(),
        localSeedFor,
        () => shipStationHere(activeBootstrap?.roomId ?? ""),
        () => ownStationOf(activeBootstrap?.roomId ?? ""),
        (id) => resolveStationAlias(id),
        (id) => portableStationId(id),
        () => shipStationsHere(activeBootstrap?.roomId ?? ""),
      ),
    );
    // 🪐 Stations fly their shared trims, and what changes here goes out:
    // a burn, a flight step, a station the atlas now groups differently.
    installTrimResolver();
    // Stations heard of around other planets count where slots are picked.
    installKnownPlacesResolver();
    subscribeStationKeeping(() => publishPlanetSummary());
    subscribeShip(() => publishPlanetSummary());
    // 🚚 A move this room remembers goes out on the planet summary at once,
    // and an open exterior redraws its planet: the backdrop reads where the
    // station is only when it is built, and an arrival settling (its pin,
    // or a bounce) can move the station to another planet.
    subscribeStationMove(() => {
      publishPlanetSummary();
      refreshExteriorView();
    });
    // A fitted or removed engine, tank or helm makes or unmakes a ship.
    subscribeFurniture(() => publishPlanetSummary());
    // ⚓ A docked module's berth is not structure, so the atlas keeps it apart
    // from the station it is docked at: the current room's live docks place
    // it (the holotable's "you are here", the exterior's planet).
    // 🚀 A ship with no live dock is where its flight record says (cast off,
    // holding, in transit, or arrived berthless), not its own one-room
    // station, so the backdrop keeps the right planet all the way. 🚚 Cast
    // off, that is where it left, whatever its origin did since (shipPlaceId).
    setRoomStationResolver((roomId) => {
      if (!roomId || roomId !== activeBootstrap?.roomId) return null;
      const docked = dockedStationFor(roomId, readPhysicalDoors().values(), undefined, undefined, doorsNeverWritten());
      if (docked) return docked;
      // A saved or built-in station's welcome room, or a module bolted into a
      // station by structure, stays put whatever it wears (a station-keeping
      // helm room wears engine, tank and helm too): only a free-flying ship
      // follows its flight record (flightCapable, the helm's own gate), and
      // one under way keeps following it should a fitting come off mid-trip.
      // 🚏 A running ferry route's timetable, when it rules the flight (A4):
      // its stay is at its stop, never where the stored record's rest left it.
      const { flight, route } = resolveShipFlight();
      if (!followsFlightRecord(flight.status, flightCapable(isShipReady()))) return null;
      return route ? flight.locationId : shipPlaceId(flight);
    });
    // 🚀 The same rule gates the helm: a station room never departs, and never
    // takes its location from the ship's flight record.
    setStationRoomCheck(() => stationRoomCause(activeBootstrap?.roomId ?? "", readPhysicalDoors().values()));
    // 🛰️🛢️☀️ A fuel tank or a solar panel put up on the hull or taken off it
    // (by any player's game) rebuilds an ACTIVE exterior view, and the rest of
    // the station hears of it as well.
    let outsideTold = "";
    subscribeExterior(() => {
      const outside = JSON.stringify(readFittings());
      if (outside !== outsideTold) {
        outsideTold = outside;
        world?.refreshBuilds();
        world?.dockingSystem?.refreshPolicyUI();
        harvestStationAtlas();
        publishPlanetSummary();
      }
      refreshExteriorView();
    });
    // 🔭 The space view snapshots camera.zoom on activation — the placement
    // framing must release FIRST or its wide factor pollutes that baseline
    // and compounds on every later placement (see setPlacementFramingRelease).
    setPlacementFramingRelease(() =>
      world?.dockingSystem?.releasePlacementFraming(),
    );
    // 🌌 Applying a template makes the room BE that thing: stamp the theme
    // into its own doc so the choice persists and reaches every peer.
    setRoomThemeWriter((theme) =>
      yjsSync?.doc.getMap("roomInfo").set("theme", theme),
    );
    // 🛰️ Shared-atlas arrivals do too — a visitor watches the station fill
    // in live as the doc syncs (usually within the first second of joining).
    subscribeSharedAtlas(() => {
      publishPlanetSummary();
      refreshExteriorView();
      // 🛑🛰️ #80 S5: … and the station-through-the-window shells fill in with it.
      world?.refreshFpNeighbourShells();
    });
    // 🚀 #30 SH2/SH3: the helm's writes are owner-gated at the UI — dev-phase
    // honest-client posture (signed enforcement lives in a later slice, plan §7
    // SH5).
    // 🖥 The flight computer's PIN lends the helm (isLocalHelmPilot).
    setHelmOwnerCheck(isLocalHelmPilot);
    setStationHelmCommanderCheck(isLocalHelmPilot);
    // 🖥 …and the room's owner (the edit gate) puts a CRT on a helm and sets
    // its PIN. A CRT counts only on a helm console still in the room.
    setFlightComputerOwnerCheck(isLocalHelmCommander); // whoever sets its PIN could fly
    setHelmPresenceCheck((id) => FURNITURE.some((f) => f.id === id && f.kind === "helm-console"));
    // 🚏 A4: a ferry route's flight and fuel. The route's draw meter and the
    // timetable read the tanks and the current room's live docks; both are
    // module-wide and read whichever ship doc is bound, so once is enough.
    installRouteFlight({ capacity: shipFuelCapacity, liveDock: shipRouteLiveDock });
    // 🚏📋 A6: after each of this game's own route writes (START, a
    // checkpoint, STOP, the finish), publish the ferry to its stops' boards,
    // through a pass this game holds for each berth room. Module-wide like
    // the route itself: it reads whichever ship doc is bound, so it is
    // subscribed once per page (this block's roomPassesInited guard), never
    // per join.
    const departures = createDeparturesPublisher({
      shipRoomId: () => activeBootstrap?.roomId ?? "",
      shipName: () => ferryName(yjsSync?.doc.getMap("roomInfo").get("name"), activeBootstrap?.roomId ?? ""),
      capacity: shipFuelCapacity,
      takesGuests: (port) => !yjsSync || takesGuestsIn(yjsSync.doc, port),
      route: readShipRoute,
      checkpoints: readRouteCheckpoints,
      // 🎫 The passes the helm's "no pass" check counts (berthPassFor): this
      // game's own, else the address a port of the ship remembers there, so
      // a rider who never stood in a stop's room still reaches its board.
      // The publisher reads them as it takes each snapshot, while the ship's
      // room is bound, and keeps them for that snapshot's later sends.
      seedFor: (roomId) => berthPassFor(roomId, world?.dockingSystem?.listDockPorts() ?? []),
      write: writeDepartures,
      // ⛽ Only the room's owner fits or takes off tanks (editMode's gate).
      editsShip: isLocalHelmCommander,
    });
    onRouteWritten((n) => departures.routeWritten(n));
    // ⛽ …and a tank fitted or taken off while the route runs, 🚪 and who may
    // come aboard.
    subscribeFurniture(() => departures.shipChanged());
    subscribeExterior(() => departures.shipChanged());
    subscribeDoorPolicyRecords(() => departures.shipChanged());
    // …and every board in the room reads its rows here.
    setDepartureBoardSource(departureBoardFor);
  }
  // 🪐 Publish again now the room's station, doors and directory are all in
  // place (the bind-time publish ran before them, and on a first join the
  // one-time seams above did not exist yet).
  publishPlanetSummary();
  // 🚀 #30 SH3: commander-side flight auto-advance. The helm panel already
  // ticks the countdown while open, but a flight must complete even if no
  // one has the panel up — otherwise a `in-flight` record with a past
  // `etaAt` would strand the ship (canDepart refuses because status !==
  // 'docked'). Idempotent under contention: whichever commander writes
  // first wins; the second's next tick reads `redocking` and skips. Non-
  // commanders don't advance (owner-writes posture). Runs at 1 Hz — an
  // arrival-latency ceiling of ~1 second is imperceptible next to the
  // 60–90 s minimum travel time.
  // Installed on EVERY join (not in the one-time hook block above): each
  // join replaces the last room's watch and leaveRoomNow clears it, so room
  // hops neither stack callbacks nor leave a flight without its watch.
  if (shipFlightWatch !== null) window.clearInterval(shipFlightWatch);
  // 🚏🛟 A new room is a new ship: the keeper forgets the last one.
  routeKeeper.reset();
  // 🚏🤖 …and the gate keeper hangs up on the last room's ferries.
  gateKeeper.reset();
  gateLink.wake(); // 📡 …and the flight computer of this one may look at gates
  hoseLink.wake();
  refuelLink.wake();
  flowLink.wake();
  rideLink.wake();
  faxLink.wake();
  lastRouteShipStatus = "";
  planetSummaryBeat = 0;
  shipFlightWatch = window.setInterval(() => {
    // 🪐 A ship that sits unchanged still says it is here (a heartbeat:
    // publishPlanetSummary refreshes its stamp once an hour).
    if (++planetSummaryBeat % 600 === 0) publishPlanetSummary();
    // 🚏🛟 A5: every rider's game keeps a running ferry docked on time —
    // before the commander gate, which only the copy-back below needs.
    try {
      routeKeeper.tick();
    } catch (err) {
      console.warn("[route] keeper tick failed:", err);
    }
    // 🚏🤖 …and every game in a room with an AUTO-DOCK FERRIES gate docks a
    // ferry that calls here with nobody aboard (gateKeeper.ts).
    try {
      gateKeeper.tick();
    } catch (err) {
      console.warn("[gate] keeper tick failed:", err);
    }
    tellOwnerOfAsks(); // 🛂 A ship asked for a gate here
    tendBuilds();
    arms?.tend();
    showOwnPack(); // 🎒 …as our fox comes out of the clone vat
    showOwnClothes();
    showOwnSuit();
    tendPower();
    void tendClone();
    void tendPurchases((one) => tellNews([{ says: `🧾 ${missedWords(one, knownRoomName(one.room))}` }]));
    void tendTill();
    // 🚏📋 A9 item 7: a running route moves the ship on the clock with no
    // doc write, so nothing else would re-publish its summary (flight and
    // route fields) at a departure or an arrival. Publish when what this
    // game would say has changed, and once more when the route has ended;
    // while it runs, at least every ROUTE_SUMMARY_REFRESH_MS (a long hold or
    // pause says nothing new, and the boards drop an hour-old row).
    try {
      // 🛰️ Not from a stale replica: wait for the room's state.
      const said = !roomStateArrivedNow() ? lastRouteShipStatus
        : isRouteRunning(readShipRoute()) ? JSON.stringify(planetShipStatus()) : "";
      const now = Date.now();
      if (said !== lastRouteShipStatus || (said !== "" && now - lastRouteShipAt >= ROUTE_SUMMARY_REFRESH_MS)) {
        lastRouteShipStatus = said;
        lastRouteShipAt = now;
        publishPlanetSummary(now);
      }
    } catch (err) {
      console.warn("[route] summary re-publish failed:", err);
    }
    // Move reconciliation runs on every game in the room, commander or not:
    // both writes follow from records everyone shares (the same cancel or
    // pin, ranked as the move it settles), so they need no owner, and a tow
    // or arrival never waits for the owner to come back.
    // 🚚 A DEPART that raced a TOW took the tug away: the tow is cancelled.
    // (🚏 A ferry on its route is where its timetable says.)
    cancelTowLeftBehind(boot.roomId, readResolvedFlight(), Date.now(), dockedToStation);
    // 🚚 Where the ship rests, kept by what this room sees first-hand, so it
    // stays put once its station leaves without it.
    // 🚀 That record is also what tells the ship from a station, so one a
    // game once took for a station gets it at its next dock.
    if (isShipReady()) {
      const addedAtADoor = sync.doc.getMap("roomInfo").get("doorLayout") === "legacy";
      keepRestPlace(boot.roomId, Date.now(), hostStationsFor(boot.roomId, addedAtADoor));
    }
    // 🪐 Where each station's last move settled it, shared once for everyone:
    // every station this game lists, aboard or not.
    if (planetSummaryBeat % 10 === 0) pinSettledArrivals(listStations(), Date.now());
    if (!isLocalHelmPilot()) return;
    // 🚏 A4: while a ferry route runs unpaused its timetable moves the ship
    // with no write, and PR 172's advance stands aside (it runs again while
    // the route is paused). This helm-gated game copies the timetable back
    // into the stored records when due: after STOP once the ship is at its
    // end stop and the keeper's dock there has answered (at once when STOP
    // came during a hold), or when a person's `in-flight` has been landed.
    if (routeRulesFlightNow()) {
      // 🛰️ Never copy a stale replica's timetable back.
      if (roomStateArrivedNow()) {
        // ⛽ A tank that lands mid-run anyway (edit mode and the DEV menu
        // refuse one while the timetable flies the ship, so only from a game
        // that had not yet seen the route): the home refill's ceiling follows.
        raiseRouteFuelCeiling(shipFuelCapacity());
        // 🚚 Handed back to its stored record at its end stop, the ship rests
        // there, docked or not, as an arrival's settle records it: a rest
        // kept from an earlier stop never outlives the route. With no dock,
        // on the route's copy of that stop, where the timetable left it.
        settleRouteFlight({
          dockAnswered: (f) => routeKeeper.dockAnswered(f),
          finished: (end) => {
            const docks = (world?.dockingSystem?.listDockPorts() ?? [])
              .filter((p) => p.state.kind === "docked")
              .map((p) => p.doorId);
            restAtRouteEnd(readFlightRecord().locationId, end, Date.now(), docks);
          },
        });
      }
      return;
    }
    const rec = readFlightRecord();
    // 🕹️ Flown by hand with nobody at the stick here: the coast's zone rules
    // (a ship drifting into a station's approach zone slows at its edge) are
    // written back for everyone.
    if (rec.status === "free-flight") {
      settleFreeCoast();
      return;
    }
    // 🕹️ An AUTO-DOCK whose answer the game that asked never heard (it left
    // the room): a ship docked nowhere flies on from where it came in.
    if (rec.status === "docked" && roomStateArrivedNow()) {
      const ds = world?.dockingSystem ?? null;
      if (ds && recoverFreeDock(ds.listDockPorts())) return;
      // 🅿️ A parked station whose orbit claim lost flies again.
      if (keepStationPark()) return;
    }
    if (rec.status === "in-flight" && flightArrived(rec, Date.now())) {
      // Arrive where the ship flew — even if that station has since dropped
      // out of the directory (never silently home).
      writeFlightRecord({
        status: "redocking",
        locationId: rec.destinationId ?? rec.locationId,
        departedAt: rec.departedAt,
        etaAt: rec.etaAt,
        castOffAt: rec.castOffAt,
        destinationAt: rec.destinationAt,
      });
    }
    // 🛬 Arrived: dock at the destination's berth with the shipped DOCK.
    if (readFlightRecord().status !== "redocking") return;
    const ds = world?.dockingSystem ?? null;
    // ⚓🚦 One note for this room: each gate a retry moves on to, then the end.
    const note = arrivalNoteHere();
    noteShipArrival(
      completeArrival(
        ds
          ? {
              // 🖥 Helm mode, as at the helm: this runs only in the pilot's
              // game (isLocalHelmPilot above), so a PIN pilot who closed the
              // helm still docks on arrival at a port only the owner may use.
              ports: () => ds.listDockPorts({ pilot: true }),
              undock: (doorId) => ds.undockPort(doorId, { pilot: true }),
              // 🚏 A5: the DOCK's answer (docked, or why not), not a bare boolean.
              dock: (doorId) => ds.redockPortAnswer(doorId, { pilot: true }),
            }
          : null,
        { onSettled: note, onProgress: note },
      ),
    );
  }, 1_000);
  setActivePassRoom(boot.roomId);
  // 🏠 #68 real estate: this room joins (or leaves) the personal deeds ledger
  // that powers the VENTURES app's REAL ESTATE section. Also re-run from the
  // roomInfo observer below — the owner value lands async with the sync. Like
  // the pass below, once the pass manager is up: one that joins goes into MY
  // ROOMS too.
  syncDeedsLedgerFromCurrentRoom();
  // 🛰️ Welcome only (welcomeOnly.ts): for an install still on its way here,
  // this room's own state landing IS the arrival, and until it lands the
  // session keeps asking — by whichever path the join came (the docking at a
  // start, Retry-node, GO TO, a pass, a failed room swap falling back here)
  // and however long after the join. After the pass manager is up: the
  // arrival files the pass.
  if (boot.roomId === DEFAULT_STATION.welcomeRoomId && welcomeSeeking()) {
    seekWelcomeIn(epoch, sync);
  } else if (boot.roomId === bound?.roomId) {
    // 🏠🧭 On the way home, or to where the player was on another computer, the
    // session asks for that room the same way.
    seekRoomIn(epoch, sync, wayName(), () => noteBoundReached(sync));
  } else if (boot.roomId === lastRoomNow()?.roomId) {
    // 🧭 …and one that goes back to the room the player was last in, whose copy
    // on this computer may be gone.
    seekRoomIn(epoch, sync, lastRoomName(boot.roomId), () => roomIsHere(sync));
  }
  if (boot.roomId === bound?.roomId && bound.why === "last") fileInMyRooms(bound);
  // 🧭 #79 P4: starts come back here from now on (lastRoom.ts), once the room's
  // own state is here: until then the player was last in another room.
  onRoomHere(sync, () => {
    if (yjsSync !== sync || !activeBootstrap) return;
    noteLastRoom(activeBootstrap, getDefaultRoomId());
    noteBoundReached(sync);
    noteEntered();
    playerIsIn(activeBootstrap.roomId); // 🚪 the ask for it is answered (roomAsked.ts)
    considerFindMe(); // 🤝 LET FRIENDS FIND ME may have stood for this room, which has now answered
  });
  fileHomePass();
  if (boot.roomId === savedHome(getIdentityPub())?.roomId) {
    // 🏠 Home by any way at all: MY ROOMS, a door, or the title's.
    onWelcomeState(sync, () => noteHomeReached(sync));
  }

  // Bind shared room info map updates (Task: Room Name & Room Owner)
  const roomMap = sync.doc.getMap("roomInfo");
  // Ownership-claim race guard (S2 review fix): `roomMap.has('owner')` runs
  // SYNCHRONOUSLY after sync.start(), but start() only SENDS SyncStep1 — the
  // SyncStep2 carrying the room's established state arrives async in the
  // reader loop, so the local replica is always EMPTY here. Without the
  // claimRoomDefaults gate every seed-link joiner saw "no owner", claimed
  // ownership, and reset the room name concurrently with the real values —
  // and Yjs LWW let the joiner's write win on all replicas roughly half the
  // time. Only the own-room default-bootstrap path claims now; a reload of
  // your own room re-claims the same player id (idempotent). Residual known
  // gap (pre-existing, unchanged): the OWN-room claim itself still races the
  // initial sync, so an owner who renamed their room can see the name revert
  // on reload — fixing that needs a sync-complete signal from YjsSync.
  //
  // 🥇 The first visit to a module is written under a number of its own: the
  // player may have made one on another computer before (firstVisit.ts). What was
  // picked for it is read here, once: word of that visit takes it off file.
  let mintedHere = mintedRoomTemplates.get(boot.roomId);
  let firstVisit = mintedHere ? firstVisitWriter(Date.now()) : null;
  const asOwner = (write: () => void): void => {
    if (firstVisit === null) write();
    else asWriter(sync.doc, firstVisit, write);
  };
  const claimDefaults = (): void => {
    sync.doc.transact(() => {
      // S2: the owner is a player ID (stable across reloads), not a display
      // name. Legacy rooms hold 'Local-Clone' here — a marker that records the
      // ABSENCE of an owner and (since 🔒 #141) grants nothing.
      roomMap.set("owner", getPlayerId());
      roomMap.set("name", plainRoomName(boot.roomId) || "Lobby");
      // 🔏 A new module is its maker's by its id, and this is the line that
      // shows it. One from before that waits until its state is here, as it
      // may have changed hands since: see syncDeedsLedgerFromCurrentRoom.
      if (isMadeRoomId(boot.roomId)) beginDeed(sync.doc, boot.roomId, boot.roomKeyB64);
    });
    // 🪐 A ship's shared summary carries this name, and the roomInfo observer
    // that republishes it on a name change is only installed further down.
    publishPlanetSummary();
    // 🛰️🚪 A module added from a berth is born with ONE door. This runs HERE,
    // in the synchronous claim, and not with the other seeds below: those wait
    // on whenServerSynced, while awaitInitialRoomState returns as soon as
    // owner+name exist (which the transaction above just wrote). The walk-in is
    // therefore already being scripted against reconcileDoorLayout's four-door
    // fallback — a seed landing later would delete doors out from under it,
    // possibly the very one the avatar is walking through. Claiming a room this
    // client minted this session cannot clobber remote state, which is the same
    // argument that licenses the owner/name write above.
    // 📐 …and in the size it was built in: its door's place, its furniture and
    // the walk in all go by it.
    if (mintedHere?.dims) writeRoomDims(mintedHere.dims.cols, mintedHere.dims.rows);
    // 🛰️ A room minted with NO berth is a fresh standalone station: it is
    // connected to nothing, so it starts with NO doors and its owner places
    // the first one. Claiming that explicitly is what stops the reconcile
    // reading "empty map" as "un-migrated" and conjuring four cardinals.
    if (mintedHere && !mintedHere.birthWall && doorLayoutDocSize() === 0) {
      seedDoorLayoutEmpty();
    }
    if (mintedHere?.birthWall && doorLayoutDocSize() === 0) {
      hangBirthDoor(
        mintedHere.birthWall,
        mintedHere.birthLateral ?? 0,
        mintedHere.birthDoorId,
      );
      // 🔗 The door that leads here from the other side names this one already.
      for (const [key, fix] of [...pendingFarDoorFixes]) {
        if (fix.targetRoomId === boot.roomId) pendingFarDoorFixes.delete(key);
      }
      // ⚓ #163: docked into being — the birth door wears the other half of
      // the adapter from its first moment (the staged mating half), so the
      // new ship or station can UNDOCK and fly free. The layout record is
      // written first: doorPolicy only accepts doors the room knows. (The id
      // defaults to the wall label exactly as seedDoorLayoutSingle's does.)
      if (mintedHere.birthPort) {
        const birthId = mintedHere.birthDoorId ?? mintedHere.birthWall;
        // ⚓🚦 …numbered like every port (the new room's own gate list; the
        // atlas groups it with its station once harvested).
        const inUse = readGatesInUse();
        const gate = mayNumberNewPort(inUse) ? freeGateNumberHere(boot.roomId, inUse.gates) : null;
        writeDoorPolicy(birthId, { ...readDoorPolicy(birthId), adapter: true, ...(gate !== null ? { gate } : {}) });
      }
      // 🚪 The record seedDoorLayoutSingle writes is AUTHORITATIVE (`placed`),
      // so the door sits centred on `birthWall` whatever the room is called.
      // This stamp used to be load-bearing — a single door only landed centred
      // under the "legacy" arrangement, and the paired ones would have parked
      // it ±PAIR_OFFSET off, or for id 'south' on another wall entirely. It is
      // kept so an OLD client entering this module still poses its door
      // correctly, and as the one trace of a module added at a door, which
      // tells a ship from the station it was built at (hostStationsFor).
      roomMap.set("doorLayout", "legacy");
    }
  };
  if (claimRoomDefaults && !roomMap.has("owner")) asOwner(claimDefaults);
  // E4 furniture seed (issue #60): the owner publishes the initial layout so
  // joiners converge to it — but DEFERRED past the node's initial-state sync.
  // Seeding from the empty pre-sync replica (the same seam the owner/name claim
  // above documents) re-published defaults on every owner reload and, worse,
  // resurrected peer-removed / reverted peer-moved items (review). So wait for
  // whenServerSynced, then seed ONLY if the room is genuinely empty AND we own
  // it — an already-edited room comes back non-empty and is left untouched.
  const furnish = (): Promise<void> => {
    const seedEpoch = epoch;
    // 🏗️ If this room was provisioned from a template at the door panel this
    // session, remember which one — it seeds instead of the lobby default.
    const provisionTemplateId = mintedHere?.templateId;
    const seedDefaults = (): void => {
      if (seedEpoch !== sessionEpoch) return; // superseded by a newer session
      const ownsRoom = roomMap.get("owner") === getPlayerId();
      // 🚪↔🛰️ #28 S4: publish the current cardinal door set so joiners converge
      // (idempotent — no-op once seeded). Position stays in floorPlan; this is
      // membership only.
      // 🚪 #91: hoisted ABOVE the template branch, which returns early — a
      // module provisioned from a template therefore never published its door
      // set at all, and stayed in the "unseeded" state that made the next door
      // edit resurrect a full set of cardinals.
      // 🚪 An empty door doc means ONE of two things, and getting it wrong is
      // destructive (PR #108 review): marking it AUTHORITATIVE-empty makes
      // reconcileDoorLayout's non-unseeded path reap every existing pairing —
      // so an owner RELOADING a legacy room would erase all its connections.
      //
      // • PROVABLY FRESH room (minted this session — it has a provision record
      //   or a claimed berth): born with no doors of its own, so mark it empty.
      //   A connection re-seeds its own door on arrival (the healing in
      //   transitTo), and the owner places the rest.
      // • LEGACY room (no minted record — it predates the doorLayout store):
      //   its empty map means "un-migrated; render the four defaults", NOT
      //   "no doors". MIGRATE it: write the visible default records so the set
      //   becomes authoritative WITHOUT reaping the pairings those doors carry.
      if (ownsRoom && doorLayoutDocSize() === 0) {
        if (mintedHere) seedDoorLayoutEmpty();
        else seedDoorLayoutDefaults(); // legacy: keep the visible four, marked authoritative
      }
      // 🏘️ Somebody has been in the new module already, like the player on
      // another computer: it is furnished, and the rest here is for old lobbies.
      if (mintedHere && (!ownsRoom || furnitureDocSize() > 0)) return;
      // 🏗️ A module minted FROM A TEMPLATE is born with that template's
      // furniture — seed it and skip the lobby default + migration + the
      // outdoor-casino auto-pairing below (all lobby-specific).
      if (provisionTemplateId && ownsRoom && furnitureDocSize() === 0) {
        seedRoomTemplate(provisionTemplateId);
        // 🌌 Stamp the template's visual theme so the module paints as an
        // outdoor-deck (space + warm bright light) — or interior — on this and
        // every future entry, via the roomInfo-theme resolution below.
        const tpl = findTemplate(provisionTemplateId);
        if (tpl) roomMap.set("theme", tpl.theme);
        return;
      }
      // 🪑 The default furnishing of a NEW room. Universal by ruling: this is
      // "what an unfurnished module comes with", not "what a lobby is" — a
      // room-kind guard here would be the same mistake as the retired
      // auto-pairings. Only ever runs on a genuinely empty furniture doc.
      if (ownsRoom && furnitureDocSize() === 0) {
        seedFurnitureDefaults();
      }
      // 🧱 Retired default: the fireplace/bookcase wall no longer ships with
      // the lobby (the paired doors + glassy tile panel own the north wall).
      // Purge the DEFAULT id from already-seeded docs — DEV-spawned hearths
      // use unique ids and are untouched (id-only, harmless when absent).
      deleteFurnitureItem("fireplace-wall");
      // ♟️ Retired default: the checker table left the lobby too. (The wall
      // computer did as well, once. Every module has one now, and a room that
      // lost it then gets it back: editMode.settleRoomPanels.)
      deleteFurnitureItem("game-table");
      // 🛋️ One-time migration to the door-clear floor plan: reposition
      // DEFAULT-id furniture in already-seeded lobbies (marker-gated so a
      // player's later edits persist). V5: upserts MISSING defaults too — old
      // rooms seeded before the clone vat existed get the spawn tube back.
      if (!roomMap.get("lobbyDoorClearV5")) {
        migrateDefaultLayout();
        roomMap.set("lobbyDoorClearV5", true);
      }
      // 🕯️ Additive one-time: give already-migrated lobbies the new ceiling
      // chandelier WITHOUT re-snapping the rest of the layout (a full
      // re-migrate would undo players' furniture moves). Its own marker, so a
      // player who later removes it keeps it gone — deletion persists.
      if (!roomMap.get("lobbyChandelierV1")) {
        writeFurnitureItem({
          id: "lobby-chandelier",
          kind: "chandelier",
          pos: { x: 0, z: 0.5 },
          rot: 0,
          movable: true,
        });
        roomMap.set("lobbyChandelierV1", true);
      }
      // 🛰️ RETIRED (owner ruling 2026-08-13, "no defined rooms to the
      // mechanics of modules"): the claim used to auto-pair this room's
      // 'south' door to the pool room and 'east' to the casino. That wrote
      // two other rooms' identities into whatever room was being claimed —
      // pure room-typing, and the source of the phantom atlas edges (a
      // provisioned module carrying south→pool / east→casino links it never
      // had). Connections are made by the owner at a door's terminal now,
      // exactly like every other connection in the station.
    };
    return sync.whenServerSynced.then(() => asOwner(seedDefaults));
  };
  if (claimRoomDefaults) void furnish();
  visitAsMaker = async (pick) => {
    if (yjsSync !== sync || roomMap.has("owner")) return false;
    mintedHere = pick;
    firstVisit = firstVisitWriter(Date.now());
    asOwner(claimDefaults);
    await furnish();
    return true;
  };

  // 🧬 #165 one-time: the clone vat grew to a 2×2 tank centred on the NW
  // corner square. An unmoved default vat (and the corner cherry tree it
  // would swallow) moves to the new default pose. Unlike the migrations
  // above, this runs on every join, not only the first-claim path: a normal
  // restart resumes the last room as a join, and an un-migrated room would
  // draw the 2×2 tank at the old 1×1 pose, across the tree. It runs on a
  // first claim, as before, or for anyone who may edit the room. It only moves
  // items still at their old defaults, and the marker makes it one-time.
  // Registered after the claim block, so on a first claim it runs after V5,
  // which already writes the new pose into rooms it upgrades.
  const vatMigrationEpoch = epoch;
  void sync.whenServerSynced.then(() => {
    if (vatMigrationEpoch !== sessionEpoch) return; // superseded by a newer session
    if (roomMap.get("cloneVat2x2V1")) return;
    if (!claimRoomDefaults && !canEditRoom().ok) return;
    relocateLegacyDefaultVat();
    roomMap.set("cloneVat2x2V1", true);
  });

  // 🌌 Resolve this room's VISUAL theme: an explicit roomInfo['theme'] (stamped
  // by a template on provision, synced from the host) wins; otherwise fall back
  // to the room's identity so the flagship rooms paint right at the first frame
  // even before roomInfo syncs. `appliedTheme` tracks what we last painted so
  // the roomMap observer only re-applies when the theme genuinely changes.
  // 🌌 A room's look is a SETTING it carries, like its name — stamped by the
  // template that made it (or by the owner), never inferred from which room
  // this is. Unstamped rooms are plain interiors until someone decides
  // otherwise, which they can do in one click from the template picker.
  const resolveTheme = (): RoomTheme =>
    (roomMap.get("theme") as RoomTheme | undefined) ?? "interior";
  // 🛰️🚪 The room's RETIRED door arrangement, kept only so the doc layer can
  // read records written before doors became individually placed. Absent ⇒
  // world picks the default. See the compat shim in doorLayoutDoc.
  const resolveDoorLayout = (): LegacyLayoutKind | undefined => {
    const v = roomMap.get("doorLayout");
    return isLegacyDoorLayoutKind(v) ? v : undefined;
  };
  let appliedTheme: RoomTheme = resolveTheme();
  // 🚪 Track the applied door-layout KIND too: a fresh join paints before the
  //  host's roomInfo['doorLayout'] stamp syncs in, so a later layout-only
  //  update (theme still 'interior') would otherwise be ignored — leaving
  //  compatKind at 'legacy' and posing old records with the wrong arrangement.
  let appliedLayout: LegacyLayoutKind | undefined = resolveDoorLayout();

  // 🏝️ Outdoor casino pool room: seed furniture on first entry (the normal
  // claimRoomDefaults path doesn't run for transit joins, so this is the
  // dedicated first-visit seed path). Also applies the outdoor visual theme.
  // 🛰️ ONE entry path for every room (owner ruling: no room types). Two rooms
  // used to re-seed their own furniture here on entry, keyed on their ids —
  // "this room IS the pool", "this room IS the casino" — which is precisely
  // what a template does now, on demand, in any module: the pool-1/pool-2 and
  // casino-1 templates carry those exact manifests. A room's contents are its
  // doc's business; entering only paints what is already there.
  world?.applyRoomVisuals(undefined, resolveTheme(), resolveDoorLayout());

  // Keyed-identity Slice 1: re-assert our player entry AFTER the initial sync,
  // so our KEYED entry (keyB64 + self-cert) wins over any stale pre-Slice-1
  // entry for the same id that the node holds — the join-time upsert above runs
  // pre-sync, and Yjs LWW would otherwise keep the older keyless version.
  const entryEpoch = epoch;
  void sync.whenServerSynced.then(() => {
    if (entryEpoch === sessionEpoch) updateLocalPlayerEntry();
  });

  const updateRoomUI = () => {
    const nameVal = (roomMap.get("name") as string) || "Lobby";
    const ownerVal = (roomMap.get("owner") as string) || "Local-Clone";

    const nameEl = document.getElementById("room-name-display");
    const ownerEl = document.getElementById("room-owner-display");

    if (nameEl && !document.getElementById("room-name-input")) {
      nameEl.textContent = nameVal;
    }
    if (ownerEl) {
      // Owner is an id since S2 — show the display NAME via the players map.
      ownerEl.textContent = resolveOwnerLabel(ownerVal);
    }
    // #52: the ACCESS app's MY PASS room row mirrors the same doc state.
    // (This also repaints the access-mode selector, whose enabled state is the
    // deed check: it reads roomInfo.owner AND players[owner].keyB64, both maps
    // this function observes.)
    refreshAccessRoomRow();
    // 🤝 The holders list names players through the same two maps (the owner
    // leads it, and each row shows a players-entry name).
    renderRoomHoldersSection();
    // Recategorise the room list: owner (roomInfo) and the owner's pubkey (its
    // players entry) can sync in after entry, moving the current room into its
    // correct section (My Rooms / Friends' / Visited) instead of Unreached.
    renderPassesList();
    // 🏠 Real estate mirrors the same owner value: a deed hand-over landing
    // (either direction) re-harvests the ledger and repaints an open VENTURES
    // app — the recipient watches their new deed appear in place.
    syncDeedsLedgerFromCurrentRoom();
    renderVenturesApp();
    // #231 P6b: sync the Share Card switch to this room's flag.
    refreshShareCardToggle((window as unknown as { __ssfRoomId?: string }).__ssfRoomId);
  };

  // 🔏 Whose the room is has changed, by its deed or by its plain line.
  const ownerChanged = () => {
    harvestStationAtlas();
    // 📌 A new owner is a new notice-case author (#315).
    refreshBoards();
    // 🤝 A new owner's record leads the list and carries its addresses; a
    // former owner's goes back to its id alone.
    refreshPassHints();
    refileHolderNode();
  };
  // …and what somebody took out of the deed, or wrote over that line, comes back.
  const deedReady = () => yjsSync === sync && roomStateArrivedNow();
  const mendDeed = deedMender(sync.doc, boot.roomId, deedReady);
  const tendDeed = () => {
    if (!deedReady()) return;
    standByOffers(boot.roomId);
    mendDeed();
  };
  for (const stateHere of [sync.whenServerSynced, sync.whenLinkedSynced]) {
    void stateHere.then(() => {
      if (yjsSync === sync) syncDeedsLedgerFromCurrentRoom();
      tendDeed();
    });
  }
  sync.doc.getMap(DEED_MAP).observe(() => {
    updateRoomUI();
    ownerChanged();
    queueTreasuryRepaint();
    tendDeed();
  });

  roomMap.observe((_event) => {
    updateRoomUI();
    // 🪐 A ship's shared summary carries the room's name: one that syncs in
    // (or is changed) replaces the "SHIP" stand-in now, not at the heartbeat.
    if (_event.keysChanged.has("name")) publishPlanetSummary();
    // 🗺️ #192: the atlas carries the room's name and owner to the holotable.
    if (_event.keysChanged.has("owner")) ownerChanged();
    else if (_event.keysChanged.has("name")) harvestStationAtlas();
    tendDeed();
    // 🏦 The treasury screen's funding verdict rests on WHO the room's owner
    // is, read live from this map and the players map — so an owner change
    // must repaint it, or a demoted binding keeps its badge until some
    // unrelated treasury write happens along. Coalesced, and a no-op while
    // the view is off screen.
    queueTreasuryRepaint();
    // 🌌 Re-paint the room's backdrop + lighting when its theme syncs in or an
    // owner flips it (a provisioned deck arrives 'interior' pre-sync, then the
    // host's roomInfo['theme'] lands — repaint to outdoor-deck). Guarded so
    // ordinary roomInfo edits (name, owner, access) don't churn the visuals.
    const t = resolveTheme();
    const layout = resolveDoorLayout();
    if (t !== appliedTheme || layout !== appliedLayout) {
      appliedTheme = t;
      appliedLayout = layout;
      world?.applyRoomVisuals(undefined, t, layout);
    }
  });

  // Players-map changes re-render the phone roster AND the room HUD — the
  // owner's players entry can sync in after roomInfo, and name edits must
  // retitle the owner row live.
  playersMap.observe((_event) => {
    renderPhonePlayersList();
    updateRoomUI();
    // 🦊 Only the session's own room dresses the foxes: a room being left
    // still fires here while its sync flushes and closes (leaveRoomNow), and
    // the next room's join may already have read its own entries.
    if (yjsSync === sync) {
      peerDress = looksByLane(playersMap.entries());
      if (world) world.refreshPeerLooks();
    }
    harvestRoomPlayersIntoMesh(playersMap);
    // 🏦 The owner's identity key lives in THIS map (players[owner].keyB64)
    // and can land after roomInfo — the OWNER UNKNOWN → OWNER-SIGNED flip.
    queueTreasuryRepaint();
    tendDeed(); // the owner's key lies in here too
    // 🗺️ #192: the owner's display name rides into the atlas once their
    // entry lands or changes (only theirs: the rest of the roster is noise).
    const owner = sync.doc.getMap("roomInfo").get("owner");
    if (typeof owner === "string" && owner && _event.keysChanged.has(owner)) {
      harvestStationAtlas();
      // 📌 The notice case reads the owner's key from here (#315).
      refreshBoards();
    }
  });

  // Register/refresh our own entry now that the doc is bound (fires the
  // observer above, which paints the roster + HUD).
  updateLocalPlayerEntry();
  updateRoomUI();

  // Backfill retry (v0.29.7): the host's QUIESCENT room state — name, owner,
  // furniture — all ride ONE signed SyncStep2 that transfers only when the host
  // browser answers a SyncStep1 reaching it AFTER the P2P link is up. But the
  // opening SyncStep1 (start()) races the node's dial and is relayed to an empty
  // neighbor set, and the resync-on-'connected' above can be swallowed when a
  // background prefetch already claimed the node's shared dial single-flight (so
  // this session never receives a 'connected' status). Result: movement ticks
  // flow (separate unsigned lane) but the room shows "Lobby" with no furniture
  // forever. Re-issue SyncStep1 until the host's roomInfo lands (owner present),
  // then stop. A room we OWN already set its own owner via claimRoomDefaults, so
  // this no-ops there. Verified: a single post-link resync pulls the full
  // roomInfo/players/furniture SyncStep2.
  //
  // 💾 Tier A counter-fix (plan §3.2): a restored cache has an owner at t=0 with
  // STALE state, so then it asks over the whole first half minute (idempotent
  // SyncStep1s, ~15 tiny frames worst case) instead of stopping on the cache's
  // own echo. 🛰️ Nor does an owner in the copy that this computer's node has
  // say that the room has come: it asks on, more seldom, until somebody who has
  // the room has answered (roomAsk.ts).
  if (!claimRoomDefaults) {
    const askEpoch = epoch;
    const cameIn = performance.now();
    const askTick = () => {
      if (askEpoch !== sessionEpoch || yjsSync !== sync) return; // superseded by a newer join, or left
      const { ask, next } = roomAsk({
        since: performance.now() - cameIn,
        arrived: roomStateArrivedNow(),
        hasOwner: roomMap.has("owner"),
        fromCache: restoredFromCache,
      });
      if (ask) sync.resync();
      if (next !== null) window.setTimeout(askTick, next);
    };
    window.setTimeout(askTick, ASK_FIRST_MS);
  }

  // Bind shared chat array updates to SpacePhone interface (Task Task 3.3/4.1)
  const sharedChat = sync.doc.getArray("chat");
  const rebuildChatLog = () => {
    // Re-populate our scroll container whenever sync modifications occur
    const container = document.getElementById("chat-messages-container");
    if (container) {
      // 🧭 A plan card's SAVE TO PHONE holding the keys keeps them.
      const keys = holdPlanCardFocus(container);
      // Safe clear except original system greet is fine
      container.innerHTML = `<div class="chat-bubble system">📲 SpacePhone connection ready. Welcome to Furlong System Net!</div>`;
      const items: any[] = sharedChat.toArray();
      items.forEach((item) => {
        // ✍️ Slice 1 of the chat rooms plan: a signed line shows its signed
        // name; a line from an older game shows with a mark; a line whose
        // signature fails is never shown.
        const check = checkRoomChatLine(boot.roomId, item);
        if (check === "bad") return;
        // BLOCK (chat rooms) hides a player here as on the desk.
        if (fromBlocked(item, check)) return;
        // S2: classify by stable authorId. Pre-S2 messages carry no authorId
        // and EVERY pre-S2 sender wrote the literal authorName 'Local-Clone',
        // so the fallback renders all legacy messages as 'me' — exactly the
        // pre-S2 behavior (no regression, no improvement). The 2+ player
        // me/them fix only applies to messages written with an authorId.
        const isMe = isOwnRoomChatLine(item, check, getPlayerId());
        const bubble = document.createElement("div");
        bubble.className = `chat-bubble ${isMe ? "outbound" : "inbound"}`;

        const nameSpan = document.createElement("span");
        nameSpan.className = "chat-sender-name";
        nameSpan.textContent = String(item.authorName ?? "");
        if (check === "unsigned") {
          nameSpan.classList.add("chat-unsigned");
          nameSpan.title = "Unsigned: written by an older game, so the name can't be checked";
        }

        const textNode = document.createTextNode(String(item.text ?? ""));

        bubble.appendChild(nameSpan);
        // 🧭 A shared flight plan (additive field; old games show its text).
        // 💬 A chat room invite, likewise, with JOIN.
        const plan = parseFlightPlan(item.plan);
        const invite = check === "signed" ? inviteChatCard(item.invite) : null;
        if (plan) bubble.appendChild(planChatCard(plan));
        else if (invite) bubble.appendChild(invite);
        else bubble.appendChild(textNode);
        container.appendChild(bubble);
      });
      container.scrollTop = container.scrollHeight;
      keys.restore(document.getElementById("chat-input"));
    }
  };
  sharedChat.observe((event) => {
    // 💬 Overhead bubbles from the event's INSERT delta only — robust against
    // the in-transact 200-cap trim (length deltas lie there) and precise about
    // what is genuinely NEW. Gated on serverSynced so the join-time history
    // burst (one big insert delta) never floods bubbles for old messages.
    if (sync.serverSynced) {
      try {
        for (const op of event.changes.delta) {
          const inserted = (op as { insert?: unknown[] }).insert;
          if (!Array.isArray(inserted)) continue;
          for (const item of inserted) {
            const msg = item as {
              authorId?: string;
              text?: string;
              atX?: number;
              atZ?: number;
            };
            if (typeof msg?.text !== "string") continue;
            const check = checkRoomChatLine(boot.roomId, item);
            if (check === "bad" || fromBlocked(item, check)) continue;
            const isSelf =
              (check === "signed" || typeof msg.authorId === "string") &&
              isOwnRoomChatLine(item as Record<string, unknown>, check, getPlayerId());
            spawnChatBubble(msg.text, isSelf, msg.atX, msg.atZ);
          }
        }
      } catch {
        /* bubbles are cosmetic — never break the chat log */
      }
    }
    rebuildChatLog();
    noteModuleChatChanged();
  });
  // Rejoin fix (issue #30 T0): after leaveRoom()→joinRoom() the container
  // still renders the PREVIOUS room's log, and an empty new room never fires
  // the observer. Rebuild once from the fresh doc now — on a first join this
  // is a visual no-op (empty array → the same system greeting the container
  // already holds in index.html). Accepted: this also wipes any PRE-join
  // logToPhoneSystem() lines — rebind semantics; the log mirrors the doc.
  rebuildChatLog();
  noteModuleChatChanged();
  rebuildPhoneChatLog = rebuildChatLog;

  // 4. Set up incoming real-time client movement tick handler.
  // 0.23.0 wire (issue #22): the node prefixes every delivered tick with the
  // sender's 8-byte lane id ([8B sender][13B tick]) so each remote player
  // keys to a stable identity instead of aliasing into `peer-${seq % 4}`.
  networkProvider.onTick((buf) => {
    try {
      let peerId: string;
      let tick: MovementTick;
      if (buf.byteLength === ADDRESSED_TICK_BYTES) {
        const addressed = unpackAddressedTick(buf);
        peerId = `peer-${addressed.senderId}`;
        tick = addressed.tick;
      } else if (buf.byteLength === TICK_BYTES) {
        // Legacy un-addressed tick (pre-0.23.0 node or embedded fallback
        // listener): no sender identity on the wire — collapse into one slot
        // rather than fabricate ids from the seq counter.
        peerId = "peer-legacy";
        tick = unpackTick(buf);
      } else {
        return; // unknown datagram framing — ignore
      }
      // 🎡👂 Another page's tick on any lane is the room heard (roomHearing
      // noteRoomHeard): O(1), no allocation, 20 times a second per peer. The
      // node never hands a page its own ticks back (ssf-p2p-node: the local
      // fan-out skips the sender, and a tick it sent is in its seen-cache
      // before any relay brings it round), so only another page counts.
      noteRoomHeard();
      // 🕹️ Arcade ticks ride the kind-1 lane with flags bit 5 set and a NaN
      // where a mallet keeps its x (arcadeNet.ts): route them on the raw
      // bytes, before anything reads that x as a position.
      const raw = buf.byteLength === ADDRESSED_TICK_BYTES ? buf.subarray(buf.byteLength - TICK_BYTES) : buf;
      if (isArcadeTickFlags(tick.flags)) {
        seenPeers.add(peerId);
        receivedTicks++;
        remoteLastSeen.set(peerId, performance.now());
        // Each session reads only its own wire (arcadeNet.ts).
        routeArcadeTick(peerId, raw);
        routeNativeArcadeTick(peerId, raw);
        return;
      }
      // 🏒 #115: flags bits 6–7 select the tick lane. Mallet/puck ticks are
      // game traffic for the air-hockey session, NOT avatar movement —
      // dispatched BEFORE the avatar bookkeeping so a game tick can never
      // mint a phantom avatar at the table. It still refreshes peer liveness
      // (the sender is demonstrably alive; their avatar stands at the table).
      if (tickKind(tick.flags) !== TICK_KIND_MOVEMENT) {
        seenPeers.add(peerId);
        receivedTicks++;
        remoteLastSeen.set(peerId, performance.now());
        // 🐊 #185: kind 3 is the alligators lane; 1–2 stay air hockey's.
        if (tickKind(tick.flags) === TICK_KIND_ALLIGATORS) routeAlligatorsTick(peerId, tick);
        else routeAirHockeyTick(peerId, tick);
        return;
      }
      seenPeers.add(peerId);
      receivedTicks++;
      remoteLastSeen.set(peerId, performance.now());
      // 👩‍🚀 Outside, in a space suit.
      if (isWalkTick(tick.flags)) {
        world.updateSpacewalker(peerId, readWalkTick(tick));
        return;
      }
      world.updateRemotePlayer(
        peerId,
        tick.x,
        tick.z,
        (tick.flags & 1) === 1,
        (tick.flags & 2) === 2,
        tick.yaw,
        (tick.flags & 4) === 4,
        (tick.flags & 8) === 8,
        (tick.flags & 16) === 16,
        (tick.flags & 32) === 32,
        tick.seq,
      );
    } catch (e) {
      console.warn("Error unpacking incoming remote peer datagram tick:", e);
    }
  });
}

/** How long leaving a room waits for its last local writes to be sent. */
const LEAVE_FLUSH_MS = 1000;

/**
 * Tear down the active room session (issue #30 T0): stop the yrs sync —
 * closing its writer and DESTROYING the Y.Doc (the pre-T0 leak: rejoin used
 * to abandon the old doc with its observers still attached) — then drop the
 * transport. Safe to call when nothing is connected.
 * `activeBootstrap` intentionally survives as last-room memory: Retry-node
 * re-derives the same roomId/roomKey from it via fetchDefaultBootstrap, and
 * the bootstrap error path reports the last attempted seed.
 * Until its room's sync is closed to new writes, the edit and croupier gates
 * refuse (roomLeavesUnderWay).
 */
async function leaveRoom(): Promise<void> {
  roomLeavesUnderWay++;
  let sending = true;
  /** This leave's room can send nothing more: stop gating (once). */
  const closed = (): void => {
    if (!sending) return;
    sending = false;
    roomLeavesUnderWay--;
  };
  try {
    await leaveRoomNow(closed);
  } finally {
    closed();
  }
}

async function leaveRoomNow(closed: () => void): Promise<void> {
  // ⛏️ A last look at the ship's mining robots: another player may have sent it
  // off or docked it since the watch below last ticked.
  try {
    if (yjsSync) tendMiners();
  } catch (err) {
    console.warn("[robots] what they dug till now is not written down:", err);
  }
  // 🛢️ Nobody else may be here to say what the tanks have by now.
  try {
    if (roomStateArrivedNow()) tellNextDoor(true);
  } catch (err) {
    console.warn("[hose] what the tanks have now is not written down:", err);
  }
  vatPlace?.place.drop(); // 🧬 the next in line needn't wait for them
  // 🫧 The station hears that there is one player less in here, or it would count
  // them here and in the next module.
  try {
    onlyStay(othersHere());
    harvestStationAtlas();
  } catch (err) {
    console.warn("[air] the station was not told who stays:", err);
  }
  if (shipFlightWatch !== null) {
    window.clearInterval(shipFlightWatch);
    shipFlightWatch = null;
  }
  // 🚏🛟 The ferry's keeper ticks inside that watch, so it stops with it; a
  // docking pass still awaiting a station's answer is disowned here too
  // (reset bumps its generation), so it writes nothing about a ship this
  // game is leaving while the old doc flushes. The boards' walk caches and
  // the route summary's last word belong to the room we leave.
  routeKeeper.reset();
  // 🚏🤖 The gate keeper's sessions to ferries end with the room too.
  gateKeeper.reset();
  gateLink.close(); // 📡 …and the flight computer's to the gates it looks at
  hoseLink.close(); // 🛢️ …and the hose's to the tanks next door
  refuelLink.close(); // ⛽ …and the one that fills up the ship
  flowLink.close(); // 🪢 …and the one of the hoses outside
  rideLink.close(); // 🚕 …and the one to the gates of a ride
  faxLink.close(); // 📠 …and the one to where something is faxed to
  lastRouteShipStatus = "";
  boardWalkCaches.clear();
  // Invalidate any in-flight joinRoom (see the sessionEpoch declaration).
  const epoch = ++sessionEpoch;
  // 🖥 A flight computer's PIN lends the helm for this visit only.
  endFlightComputerSession();
  // 🚪 The docking pane (and its placement hypothesis — ghost, room shell,
  // wide framing) must not follow the player into the next room: the docking
  // system is a boot-time singleton, so nothing else tears these down on a
  // swap (adversarial review of the placement-context change, 2026-08-12).
  world?.dockingSystem?.dismissPanel();
  // 🧭 F5: no atlas harvests until the next room's docs are ALL bound — the
  // doors doc binds before the layout/floor-plan docs, and a harvest in that
  // window reads the new room's doors at the OLD room's walls.
  setAtlasHarvestArmed(false);
  // ⛓️ N8: likewise, the public-room probe must not read this room's doors for
  // whatever room is joined next.
  doorDocsBoundFor = null;
  roomReplicaSeeded = false;
  // We are now roomless (issue #60 review): clear the active-pass room so a
  // swap that leaves but never re-joins (stranded) can't wedge a pass showing
  // YOU-ARE-HERE with no way to re-enter. A successful join re-sets it; the
  // room we left re-warms so it stays enterable from the list.
  setActivePassRoom(null);
  // 💬 Bubbles anchor to THIS room's avatars — drop them with the room.
  clearChatBubbles();
  // 🥣 The faucet dish's last status, error and pending TAKE/GIVE belong to
  // this room's node session: forget them, so a revisit reads the chain
  // afresh instead of showing stale balances or a stale TAKING… line. The
  // store's gate closes first (synchronously, before any await below), so a
  // reply still in flight, or a request failing to leave during the flush,
  // cannot put the state back once it is cleared (faucetDish.ts).
  closeFaucetRoom();
  {
    const leavingRoomId = activeBootstrap?.roomId ?? networkProvider.getBootRecord()?.roomId;
    if (leavingRoomId) clearFaucetRoom(leavingRoomId);
  }
  // 🤝 Detach this room's settleReq observer before its doc is destroyed.
  settleReqUnsub?.();
  settleReqUnsub = null;
  // 📺 #186: the picture and every set's clock this page keeps belong to
  // THIS room. Tear them down now, synchronously and on every path (sync
  // or not): nothing may keep a player, an interval or a clock
  // registration pointed at the old set, or write under its item id to the
  // next room's map once the doc rebinds. The put-downs go out with the
  // flush below. The IR blaster comes down with them.
  closeTvTheatre();
  stopAiming();
  stopViewfinder(); // 📷 #319: the camera comes down too
  leaveTvRoom(roomTvIds());
  // 🕹 #193: the same for the cabinet — the stage (its frame, its seat
  // renewals) is this room's; a P1 who leaves stands up before the doc goes.
  closeArcadeStage();
  leaveArcadeRoom(roomArcadeIds());
  // What this viewer agreed to fetch was agreed for THIS room: the origins
  // accepted with PLAY FROM, the probe's verdicts and the sets' mount
  // budgets go with it, so a peer in the next room cannot reuse an origin
  // approved here without asking, and a reused set id inherits no spent
  // budget. The node's trust is the probe's, not the room's, and stays.
  forgetMediaConsent();
  // Claim the sync ref BEFORE awaiting so overlapping leaveRoom calls can't
  // double-stop (and double-count) the same session.
  const sync = yjsSync;
  yjsSync = null;
  if (sync) {
    // Claim the room's snapshot writer with it. A leave that overlaps this one
    // finds no sync and returns at once, and its caller may join the next room
    // while this one waits below: that join attaches its own writer, which
    // this leave must leave alone.
    const cache = roomCacheHandle;
    roomCacheHandle = null;
    // 🎰🪙 Hand back this session's slot and coin-pusher operator leases
    // while the room's doc is still the bound casino doc, and send the
    // releases before the doc goes: another of the operator's devices then
    // takes over at once instead
    // of waiting out the lapse and the split window. Frames keep running
    // meanwhile, but nothing is operated or edited in this room while it can
    // still send: the gates refuse until its sync is closed to new writes
    // (roomLeavesUnderWay). stop() doesn't wait for sends in flight, so flush
    // first (bounded: a stalled transport must not hold the swap).
    leaveSlotMachineRoom();
    leaveCoinPusherRoom();
    // 🧮 And this player's chips come down from every computed table they
    // have some on, with the same flush: a felt left behind would be frozen
    // by the next close, with nobody here to reveal its seed (forfeited).
    leaveComputedTables();
    await Promise.race([
      sync.flush(),
      new Promise<void>((resolve) => setTimeout(resolve, LEAVE_FLUSH_MS)),
    ]);
    // 💾 Tier A: final snapshot BEFORE stop() destroys the doc (encode is
    // synchronous; the IndexedDB put is fire-and-forget and survives us).
    try {
      cache?.flushNow();
    } catch {
      /* cache is never fatal */
    }
    cache?.detach();
    const oldDoc = sync.doc;
    // stop() asks the writer to close before it awaits the close, and from
    // then on nothing written to the old doc goes out, so the gates lift
    // here. The close itself can wait on a stalled transport indefinitely.
    const stopping = sync.stop(); // closes the ysync writer + doc.destroy()
    closed();
    try {
      await stopping;
    } catch (err) {
      console.warn("Error stopping yjs room sync:", err);
    }
    if ((oldDoc as { isDestroyed?: boolean }).isDestroyed) {
      ssfDocStats.destroyed++; // doc-lifecycle counter (see declaration)
    } else {
      console.warn("leaveRoom: previous Y.Doc was not destroyed by stop()");
    }
  }
  // A leave that claimed no sync had nothing that could send.
  closed();
  // A leave or join begun while this one waited has claimed the session
  // (sessionEpoch), and the shared link with it: a newer leave drops the link
  // itself, and a newer join is using it. Dropping it here would cut that
  // session off.
  if (epoch !== sessionEpoch) return;
  try {
    await networkProvider.disconnect();
  } catch (err) {
    console.warn("Error disconnecting prior network link:", err);
  }
}

// ── Adapter transit (T1 of issue #30) ─────────────────────────────────────────

/** Full-screen fade curtain covering the room swap (#welcome overlay
 *  pattern: opacity transition on a fixed DOM layer). Lazily created. */
let transitFadeEl: HTMLDivElement | null = null;
const TRANSIT_FADE_MS = 400;
/** Hard cap on the leave→join swap (review fix F3) — generous against the
 *  same-node ~100-300 ms swap; T2's cross-node arrival gate supersedes it. */
const SWAP_WATCHDOG_MS = 15_000;
/** Issue #60 (P1.3): how long the transit curtain waits, AFTER the join, for
 *  the host's room state (roomInfo owner+name) to arrive over the mesh before
 *  entering anyway. A joiner's local node starts with an empty replica; the
 *  host's owner/name land as bridged Yjs updates once the peer dial connects,
 *  so without this the avatar was staged painting default Lobby/Local-Clone
 *  values. On timeout we enter with defaults, which the roomInfo observer
 *  (main.ts ~577) repaints live the moment the real state does arrive. */
const SYNC_GATE_MS = 8_000;
/** 🛰️ The ONE rule for "has this room's shared state arrived": a post-link
 *  SyncStep2 (`linkedSynced`), or the host's roomInfo owner+name — the
 *  reasoning lives in awaitInitialRoomState below. It also gates the atlas
 *  harvest: until this holds the replica is EMPTY, and an empty replica is not
 *  knowledge about the room. */
function initialRoomStateReady(sync: YjsSync): boolean {
  const roomMap = sync.doc.getMap("roomInfo");
  return sync.linkedSynced || (roomMap.has("owner") && roomMap.has("name"));
}

/**
 * Resolve once the freshly-joined room's shared state has converged, or after
 * `timeoutMs` as a fallback (issue #60 P1.3). Ready on EITHER the host's
 * roomInfo `owner`+`name` arriving OR a POST-LINK SyncStep2 landing — one rule
 * for every room, since "this room has no owner recorded" is a state, not a
 * kind of room (owner ruling: no room types).
 * Captures the CURRENT session's doc; if a newer session/leave destroys it
 * mid-wait, the timeout still resolves so the curtain never wedges.
 */
function awaitInitialRoomState(timeoutMs: number): Promise<void> {
  const sync = yjsSync;
  if (!sync) return Promise.resolve();
  const roomMap = sync.doc.getMap("roomInfo");
  // 🛰️ Ready on EITHER signal, for every room alike (owner ruling: no room
  // types). The gate used to name the two flagship rooms as the ones with no
  // owner/name to wait for — but "has no owner yet" is a state any room can
  // be in, not a kind of room, and a room that never gets those keys used to
  // stall the curtain for the full timeout.
  //
  // The convergence signal is `linkedSynced`, NOT `serverSynced`: the plain
  // flag flips on the FIRST SyncStep2, which commonly arrives before the P2P
  // host dial carrying an EMPTY replica (see YjsSync.resync). Acting on that
  // would open the curtain on defaults AND let birth-door healing (beforeArrive)
  // re-seed a door the unsynced host room actually has. `linkedSynced` only
  // opens on a SyncStep2 received after the peer linked — i.e. real host state.
  // Keys present ⇒ we know the room; post-link sync ⇒ we know there are no keys
  // coming. The timeout covers a genuinely ownerless/never-linking room.
  const ready = () => initialRoomStateReady(sync);
  if (ready()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let done = false;
    const observer = () => {
      if (ready()) finish();
    };
    const finish = () => {
      if (done) return;
      done = true;
      try {
        roomMap.unobserve(observer);
      } catch {
        /* doc may be destroyed */
      }
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    // Both signals, always — whichever lands first opens the curtain.
    void sync.whenLinkedSynced.then(finish);
    roomMap.observe(observer);
    // Guard the race between the initial ready() check and observe() attaching.
    if (ready()) finish();
  });
}

/** 🔧 Run `fn` once this room's shared state has arrived
 *  (initialRoomStateReady): at once if it has, else when the roomInfo write
 *  or post-link sync that brings it lands, however long after
 *  awaitInitialRoomState's timeout gave up waiting. Captures `sync`; the
 *  caller's `fn` checks the session is still current, as every post-await
 *  write does. */
function onRoomStateReady(sync: YjsSync, fn: () => void): void {
  if (initialRoomStateReady(sync)) {
    fn();
    return;
  }
  const roomMap = sync.doc.getMap("roomInfo");
  let done = false;
  const check = () => {
    if (done || !initialRoomStateReady(sync)) return;
    done = true;
    try {
      roomMap.unobserve(check);
    } catch {
      /* doc may be destroyed */
    }
    fn();
  };
  roomMap.observe(check);
  void sync.whenLinkedSynced.then(check);
}

/** 🏠 A room that always has an owner and a name: the welcome room, and the
 *  player's home. Two computers that both wait for such a room can link to each
 *  other, and neither brings it (welcomeStateHere). Any other room may have
 *  none, and its state is here after a sync with a linked computer. */
function alwaysOwned(roomId: string): boolean {
  return (
    roomId === DEFAULT_STATION.welcomeRoomId ||
    roomId === homeNow()?.roomId ||
    (bound?.why === "home" && roomId === bound.roomId)
  );
}

/** 🧭 The room itself is here, and no empty copy of it. */
function roomIsHere(sync: YjsSync): boolean {
  return alwaysOwned(sync.roomId) ? welcomeStateHere(sync.doc.getMap("roomInfo")) : initialRoomStateReady(sync);
}

/** 🧭 Run `fn` once it is, however long after the join. */
function onRoomHere(sync: YjsSync, fn: () => void): void {
  if (alwaysOwned(sync.roomId)) onWelcomeState(sync, fn);
  else onRoomStateReady(sync, fn);
}

/** 🛰️ Run `fn` once the welcome room's own state is in `sync`'s doc
 *  (welcomeStateHere: roomInfo owner+name): at once if it is, else when the
 *  write that brings it lands. Narrower than onRoomStateReady on purpose: a
 *  post-link sync with another install that is itself still waiting brings
 *  no state, and is no arrival. Returns the way to stop watching; the watch
 *  ends with the doc too. */
function onWelcomeState(sync: YjsSync, fn: () => void): () => void {
  const roomMap = sync.doc.getMap("roomInfo");
  if (welcomeStateHere(roomMap)) {
    fn();
    return () => {};
  }
  let done = false;
  const check = (): void => {
    if (done || !welcomeStateHere(roomMap)) return;
    stop();
    fn();
  };
  const stop = (): void => {
    if (done) return;
    done = true;
    try {
      roomMap.unobserve(check);
    } catch {
      /* doc may be destroyed */
    }
  };
  roomMap.observe(check);
  return stop;
}

/** 🛰️ Resolve once the welcome room's own state is in `sync`'s doc
 *  (onWelcomeState), or after `timeoutMs`, and stop watching either way: a
 *  seek waits many times on one doc. Never rejects; a doc destroyed mid-wait
 *  resolves on the timer, and the caller checks its session. */
function awaitWelcomeState(sync: YjsSync, timeoutMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    let stop: () => void = () => {};
    const timer = window.setTimeout(() => {
      stop();
      resolve();
    }, timeoutMs);
    stop = onWelcomeState(sync, () => {
      window.clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * 🛰️ Record the arrival, if `sync` is the live session, in the welcome room,
 * and holds its state: the install stops seeking (the mark goes), the pass
 * lands in MY ROOMS so the station is one tap away on every later visit (no
 * prefetch — it is the active room), and the player is welcomed. Once per
 * page; true when the welcome room has been reached, now or earlier.
 */
function noteWelcomeReached(sync: YjsSync | null): boolean {
  if (welcomeReachedThisPage) return true;
  if (
    !sync ||
    yjsSync !== sync ||
    activeBootstrap?.roomId !== DEFAULT_STATION.welcomeRoomId ||
    !welcomeStateHere(sync.doc.getMap("roomInfo"))
  ) {
    return false;
  }
  welcomeReachedThisPage = true;
  firstRunRepaint?.();
  clearWelcomePending(welcomeStore());
  if (welcomeRetryTimer !== null) {
    window.clearTimeout(welcomeRetryTimer);
    welcomeRetryTimer = null;
  }
  addPass(welcomePassForMyRooms());
  logToPhoneSystem(welcomeArrivedLine(DEFAULT_STATION.name));
  return true;
}

/**
 * 🛰️ The welcome room's pass an arrival files in MY ROOMS (welcomeOnly.ts
 * welcomePassToKeep): the bundled link, or the pass the player opened the
 * page with (?seed=) or holds to the room (ADD PASS), as given, with the
 * other's routes and the bundled pass's beside its own. addPass replaces the
 * room's saved pass, so filing the bundled link over the player's own would
 * drop the holder that pass names. Never activeBootstrap: bridged through this
 * computer's node, it names this computer and its addresses, and the pass in
 * MY ROOMS is the seed the atlas harvest hands on for the room.
 */
function welcomePassForMyRooms(): string {
  const roomId = DEFAULT_STATION.welcomeRoomId;
  // Both of the player's own passes, when there are two: the one this page
  // was opened with (the docking's) leads, and the one saved before rides
  // beside it. One alone would drop the other's holder at this filing.
  const supplied = suppliedUrlPass?.roomId === roomId ? suppliedUrlPass.seed : null;
  return welcomePassToKeep([supplied, passSeed(roomId)], DEFAULT_STATION.welcomeRoomLink, {
    decode: decodeBootstrapInput,
    encode: encodeBootstrapSeed,
    withRoutes: withPassRoutes,
  });
}

/**
 * 🛰️ The seek of this welcome-room session (welcomeOnly.ts seekWelcome), for
 * an install still on its way here: wait for the room's state, say when it
 * has not answered, and keep asking until it does. One per session, started
 * by the join itself, so every way into the room has it. Each ask re-issues
 * the sync handshake — its envelope carries the pass's hints, and the node
 * dials every hint it is not already dialing or linked to, so an ask while a
 * dial runs costs nothing. It ends on arrival, or when the session is no
 * longer this one (the player followed a link, or Retry-node docked afresh
 * and seeks itself).
 *
 * It also ends when the link to the player's own node closes under the
 * session (the node restarted or stopped): nothing reconnects a session's
 * transport, so asking on would reach nobody while the phone said it kept
 * trying. The dead session is left and the docking starts again at the
 * retry's pace, which finds the node when it is back.
 */
function seekWelcomeIn(epoch: number, sync: YjsSync): void {
  seekRoomIn(epoch, sync, DEFAULT_STATION.name, () => noteWelcomeReached(sync));
}

/** 🛰️ The seek itself, for the room called `name`: the welcome room, or the
 *  player's home on their way there (#79). `arrived` tells whether the room's
 *  state is here, and records it. */
function seekRoomIn(epoch: number, sync: YjsSync, name: string, arrived: () => boolean): void {
  if (welcomeSeekEpoch === epoch) return;
  welcomeSeekEpoch = epoch;
  const live = (): boolean => epoch === sessionEpoch && yjsSync === sync;
  void seekWelcome({
    name,
    wait: (ms) => awaitWelcomeState(sync, ms),
    linkLost: networkProvider.whenLinkLost(),
    ask: () => sync.resync(),
    arrived,
    current: live,
    say: logToPhoneSystem,
  }).then((end) => {
    if (end !== "link-lost") return;
    console.warn(`${name}: the link to the local node closed while waiting — docking afresh.`);
    logToPhoneSystem(welcomeNodeLostLine(name));
    // A room swap under way owns the session until it ends, and is waited
    // out: it can also END with this dead session still the live one (the
    // link closed after its join), which is then left here like any other
    // (welcomeOnly.ts recoverLostLink).
    void recoverLostLink({
      swapEnded: transitEnded,
      current: live,
      leave: async () => {
        await leaveRoom();
        updateHUDNode("OFFLINE", "#ff1744");
        updateHUDP2P("OFFLINE", "#ff1744");
      },
      retry: () => scheduleWelcomeRetry(),
    }).catch((err) => {
      console.warn(`${name}: leaving the session whose link closed failed:`, err);
    });
  });
}

/** 🛰️ A start that could not begin, or whose link to the player's own node
 *  closed, is tried again by itself, one timer at a time, at the seek's pace,
 *  or sooner while that node may still be starting (startRetryDelayMs;
 *  bootstrapNetworking, seekRoomIn), and goes where a Retry-node would.
 *  Nothing is done when a session is live by then (the player followed a
 *  link, or pressed Retry-node); a room swap under way is looked at again
 *  after it. `failed` false is a boot that stood down for a newer one
 *  (bootstrapNetworking): looked at again at the same pace, and no failure
 *  counted. */
function scheduleWelcomeRetry(failed = true): void {
  if (welcomeRetryTimer !== null) return;
  const wait = startRetryDelayMs(failed ? welcomeDockFailures++ : welcomeDockFailures, localNodeLive);
  welcomeRetryTimer = window.setTimeout(() => {
    welcomeRetryTimer = null;
    if (yjsSync) return;
    if (transitInProgress) {
      scheduleWelcomeRetry();
      return;
    }
    void bootstrapNetworking();
  }, wait);
}

// ── 🏠 The player's home (#79, playerHome.ts) ────────────────────────────────

/** Where a start goes, as things stand now (welcomeOnly.ts bootRoute). */
function startRoute(
  overrideRoomId: string | null,
  last: LastRoom | null,
  boundRoomId: string | null = bound?.roomId ?? null,
): BootRoute {
  return bootRoute({
    seeking: welcomeSeeking(last === null),
    welcomeRoomId: DEFAULT_STATION.welcomeRoomId,
    overrideRoomId,
    last: last && { roomId: last.roomId, own: last.boot === null },
    boundRoomId,
  });
}

/** The name of the room this page's start is on its way to, for the lines
 *  that speak of it. */
function wayName(): string {
  const last = lastRoomNow();
  switch (startRoute(pendingBootstrapOverride?.roomId ?? null, last)) {
    case "bound":
      return bound?.name || (bound?.why === "home" ? "HOME" : "YOUR LAST ROOM");
    case "dock":
      return DEFAULT_STATION.name;
    case "explicit":
      return knownRoomName(pendingBootstrapOverride?.roomId ?? "") || "THAT ROOM";
    default:
      return lastRoomName(last?.roomId ?? getDefaultRoomId());
  }
}

function lastRoomName(roomId: string): string {
  return knownRoomName(roomId) || "YOUR LAST ROOM";
}

/** The pass this computer holds to a room, its own minted ones included. */
function heldSeed(roomId: string): string | null {
  return passSeed(roomId) ?? moduleLedger().find((e) => e.roomId === roomId)?.seed ?? null;
}

/** The way the player came into a room without keeping its pass: the link this
 *  page was opened with, or the record of the room they were in last. */
function cameBySeed(roomId: string): string | null {
  if (suppliedUrlPass?.roomId === roomId) return suppliedUrlPass.seed;
  const last = storedLastRoom();
  return last && decodeBootstrapSeed(last)?.roomId === roomId ? last : null;
}

/** The way into a room, as far as this computer has one. */
function wayInto(roomId: string): string | null {
  return heldSeed(roomId) ?? cameBySeed(roomId) ?? listedSeed(roomId, Date.now());
}

// ── 📻 Which radio (radioDoc.ts) ─────────────────────────────────────────────

let radioAt: RadioPlace & { room: string; until: number } = { name: "", key: null, room: "", until: 0 };

/** The radio of the station that the player is at. A ship that is at none has one of its own. (Asked for twice a second, and worked out
 *  every few seconds, sooner where the key isn't there yet.) */
function radioPlace(): RadioPlace {
  const [room, now] = [activeBootstrap?.roomId ?? "", performance.now()];
  if (radioAt.room === room && now < radioAt.until) return radioAt;
  const place = ((): RadioPlace => {
    if (!activeBootstrap || !room) return { name: "", key: null };
    const station = holotableStation() ?? currentStation();
    const roomId = station?.welcomeRoomId || room;
    const name = (roomId !== room && station?.name) || knownRoomName(roomId) || station?.name || "";
    const seed = roomId === room ? null : wayInto(roomId) ?? readAtlas()[roomId]?.seed;
    const offered = roomId === room ? activeBootstrap.roomKeyB64 : seed ? decodeBootstrapInput(seed)?.roomKeyB64 : undefined;
    const known = { roomId, sure: roomKeyFor(roomId, undefined), offered };
    const key = radioKeyFor(known, neighbourWarmer.warmDocs().map(({ doc }) => doc));
    if (key && roomStateArrivedNow()) tellRadioKey(known, key);
    return { name, key };
  })();
  radioAt = { ...place, room, until: now + (place.key ? 4_000 : 1_000) };
  return radioAt;
}

/** The player's home, or null when they have none this computer can reach. */
function homeNow(): PlayerHome | null {
  return homeOf({
    pub: getIdentityPub(),
    deeds: deedsLedger(),
    passFor: wayInto,
    hostedHere: roomHostedHere,
    gone: isDismantled,
  });
}

/** The home as the clone vat speaks of it: the one the player picked, with its
 *  pass here yet or not, else the one they have without picking (homeNow). */
function homeAtVat(): PlayerHome | null {
  const picked = savedHome(getIdentityPub());
  return picked && !isDismantled(picked.roomId) ? picked : homeNow();
}

/** What this computer calls a room, or '' for one it knows no name of. */
function knownRoomName(roomId: string): string {
  if (roomId === DEFAULT_STATION.welcomeRoomId) return DEFAULT_STATION.name;
  const deed = deedsLedger().find((d) => d.roomId === roomId);
  for (const name of [deed?.name, passName(roomId), readAtlas()[roomId]?.name]) {
    if (givenName(roomId, name)) return givenName(roomId, name);
  }
  return "";
}

/** The room a start takes a player to who presses nothing: where
 *  bootstrapNetworking goes with no pass and no room to be taken to. */
function roomAhead(): string {
  const last = lastRoomNow();
  if (startRoute(null, last, null) === "dock") return DEFAULT_STATION.welcomeRoomId;
  return last?.roomId ?? getDefaultRoomId();
}

/** 🏠🧭 This page takes the player to that room from now on; null for the room
 *  ahead. */
function setBound(to: Bound | null): void {
  bound = to;
  boundReached = false;
  boundDial = newDialTally();
}

/** Home, for a player just loaded from a backup who has not been there on this
 *  computer yet. */
function homeFirst(): Bound | null {
  const pub = getIdentityPub();
  const home = goingHome(pub) ? savedHome(pub) : null;
  return home && { ...home, why: "home" };
}

/** The loading screen of a returning player (titleStart.ts): the room ahead,
 *  START AT HOME where that is another one, and the look for where they were on
 *  their other computers. Null for a player with neither a home nor another
 *  computer, and for a page opened with a pass, which goes where the pass
 *  leads: a room that is still to be gone to waits for the next start. */
function mountReturningTitle(open: () => void): TitleStart | null {
  const host = document.getElementById("welcome-content");
  const pass = pendingBootstrapOverride?.roomId;
  if (pass && pass !== bound?.roomId) setBound(null);
  if (!host || (pass && !bound)) return null;
  const pub = getIdentityPub();
  const others = otherComputers(pub);
  const home = bound?.why === "home" ? bound : homeNow();
  if (!home && !others) return null;
  const ahead = roomAhead();
  const lastRoom = storedLastRoom();
  /** Where the start goes if the room of the other computer stays silent; null
   *  for the room ahead. */
  const instead = homeFirst();
  const onward = (to: Bound): OnwardRoom => ({
    name: to.name,
    isHome: to.roomId === home?.roomId,
    isAhead: to.roomId === ahead,
    // One that was built from here and first entered over there is not.
    here: roomHostedHere(to.roomId) && !keptMint(to.roomId),
    instead: instead ? instead.name || "your home" : knownRoomName(ahead),
  });
  let told = false;
  /** They start here although they were last in `to`: the phone says so, once. */
  const tell = (to: Bound, silent: boolean): void => {
    if (!told) tellOfElsewhere(to, silent);
    told = true;
  };
  /** Notes came in: go on to where the player was last, if that is news. What
   *  comes minutes later is of a computer that is played on beside this one. */
  const heard = (): void => {
    const to = performance.now() < 120_000 ? newsOfElsewhere() : null;
    if (!to) return;
    if (title.goOn(onward(to))) {
      setBound(to);
      void startAfresh(lastRoom);
    } else {
      tell(to, false);
    }
  };
  const stillLooks = others
    ? lookForLastRoom({
        waitsFor: waitsForOthers(pub, Date.now()),
        node: nodeAnswers,
        dht: () => askDht(heard),
        home: () => askHome(heard),
        now: () => performance.now(),
      })
    : () => false;
  const title = mountTitleStart({
    host,
    rooms: {
      ahead: knownRoomName(ahead),
      home: home && home.name,
      homeAhead: home?.roomId === ahead,
      homeHere: home !== null && roomHostedHere(home.roomId),
      stays: clonesCost() && carriedFrom && home?.roomId !== carriedFrom ? staysThere(carriedNow(true), knownRoomName(carriedFrom)) : "",
    },
    homeward: bound?.why === "home",
    onward: bound?.why === "last" ? onward(bound) : null,
    facts: boundFactsNow,
    looking: stillLooks,
    goHome: () => {
      startsAtHome = home && home.roomId;
      setBound(home && { ...home, why: "home" });
      // 🚪 One that was not made on this computer is waited for here.
      if (home && !roomHostedHere(home.roomId)) playerAskedFor(home.roomId);
      void startAfresh();
    },
    goAhead: () => {
      startsAtHome = null;
      setBound(null);
      doneGoingHome(pub);
      void startAfresh(lastRoom);
    },
    giveUp: () => {
      if (bound) tell(bound, true);
      setBound(instead);
      void startAfresh(lastRoom);
      return instead !== null;
    },
    open,
  });
  return title;
}

/** Leave what this page has joined, or is joining, and boot again by the rules
 *  as they stand now. `lastRoom` puts back the room the player was in before
 *  this start (null: none): home may have arrived as they chose the other. */
async function startAfresh(lastRoom?: string | null): Promise<void> {
  if (welcomeRetryTimer !== null) window.clearTimeout(welcomeRetryTimer);
  welcomeRetryTimer = null;
  welcomeDockFailures = 0;
  // From its first step on, a boot or a join under way stands down.
  const left = leaveRoom();
  const epoch = sessionEpoch; // the leave's own, claimed in that step
  // In the same step: closing the room can take a while, and whatever starts
  // meanwhile (the other button, the retry above) goes by the new rules. The
  // link this page was opened with is no longer one, nor worth a wait.
  pendingBootstrapOverride = null;
  urlSeedImport = null;
  // The room just left is not "our own room" (fetchDefaultBootstrap).
  activeBootstrap = null;
  if (lastRoom !== undefined) putLastRoom(lastRoom);
  await left;
  // It did start, and the session is that start's.
  if (epoch !== sessionEpoch) return;
  await bootstrapNetworking();
}

/** The room this page takes the player to is here, and the title opens. Who got
 *  there, by the button, with a backup or from another computer, is no
 *  newcomer: no start sends them to the welcome room any more, nor home first.
 *  True once that is so, while `sync` is the live session. */
function noteBoundReached(sync: YjsSync): boolean {
  if (yjsSync !== sync || !bound || activeBootstrap?.roomId !== bound.roomId) return boundReached;
  if (!roomIsHere(sync)) return false;
  bound = null;
  boundReached = true;
  doneGoingHome(getIdentityPub());
  clearWelcomePending(welcomeStore());
  if (welcomeRetryTimer !== null) window.clearTimeout(welcomeRetryTimer);
  welcomeRetryTimer = null;
  return true;
}

/** Home's own state is here, by whichever way the player came. */
function noteHomeReached(sync: YjsSync): void {
  const roomId = activeBootstrap?.roomId;
  if (yjsSync !== sync || !roomId || !welcomeStateHere(sync.doc.getMap("roomInfo"))) return;
  const pub = getIdentityPub();
  if (goingHome(pub) && savedHome(pub)?.roomId === roomId) {
    doneGoingHome(pub);
    clearWelcomePending(welcomeStore());
  }
  keepHomeFresh();
}

/** While the player is home: its name and the pass to it as they stand now, so
 *  the next start and the next backup find it. `minted` is a pass just made
 *  (mintBootstrapLink), and one to another room is none: the player may have
 *  walked on while it was made. */
function keepHomeFresh(minted: { link?: string; boot?: RoomBootstrap } = {}): void {
  const roomId = activeBootstrap?.roomId;
  const roomInfo = yjsSync?.doc.getMap("roomInfo");
  if (!roomId || !roomInfo || !welcomeStateHere(roomInfo)) return;
  const pass = (minted.boot?.roomId === roomId && minted.link) || null;
  refreshHome(getIdentityPub(), { roomId, name: givenName(roomId, String(roomInfo.get("name"))), pass });
}

/** The home's pass goes into MY ROOMS too, once, where the room is not this
 *  computer's own: home is then a tap away wherever the player starts. */
function fileHomePass(): void {
  const home = homeToFile(getIdentityPub());
  if (home) fileInMyRooms(home);
}

/** The game puts it there, not the player. */
function fileInMyRooms({ roomId, name, pass }: PlayerHome): void {
  if (pass && !roomHostedHere(roomId) && passSeed(roomId) === null) addPass(pass, name, { byItself: true });
}

/** A room's name as the room itself has it, where that is the one open now, else as
 *  this computer knows it; '' for none. */
function roomNameNow(roomId: string): string {
  const live = activeBootstrap?.roomId === roomId ? yjsSync?.doc.getMap("roomInfo") : undefined;
  return givenName(roomId, String(live?.get("name") ?? "")) || knownRoomName(roomId);
}

/** The module the player stands in, `roomId`, is their home from now on. `way`
 *  is the way into it that this computer has, null for none. */
function makeThisHome(roomId: string, way: string | null): void {
  const pub = getIdentityPub();
  saveHome(pub, { roomId, name: roomNameNow(roomId), pass: way });
  dropVatLook(); // the phone was after the home from before
  // …and the pass as this computer would hand it out now, when it is made: the
  // player chose the room, whether its own state is here yet or not.
  void mintBootstrapLink().then(({ link, boot }) => {
    const home = savedHome(pub);
    if (link && home && boot?.roomId === home.roomId) refreshHome(pub, { ...home, pass: link });
  });
}

/** The way into the player's home for a backup: as this computer would hand
 *  out a pass to it now, with the computers the pass on file names beside.
 *  Null while there is no way to tell (the node is off, and nothing on file). */
async function homePassNow(home: PlayerHome): Promise<HomePass | null> {
  const onFile = home.pass ? decodeBootstrapInput(home.pass) : null;
  const held = onFile && byRoomKey(onFile);
  let fresh: RoomBootstrap | null = null;
  if (activeBootstrap?.roomId === home.roomId) {
    // The player may walk on while it is made: it is then the other room's.
    const { boot } = await mintBootstrapLink();
    if (boot?.roomId === home.roomId) fresh = boot;
  }
  const node = await fetchLocalFingerprint();
  if (!fresh && node && roomHostedHere(home.roomId)) {
    const key = held?.roomKeyB64 ?? getOrCreateRoomKeyB64(home.roomId);
    const hint = getLocalNodeHint(node);
    fresh = ownNodeRecord(home.roomId, key, node, hint);
    // That record is for a door, which everyone aboard reads, so it leaves our
    // contact card out. A backup is the player's own secret: the card goes in,
    // to find this computer by once its addresses have changed.
    if (hint) fresh.memberHints = [hint];
  }
  // …unless the room's Share Card is off now, or the room is known to be
  // public: that goes for the pass on file too, which may be an older one.
  return backupPass(fresh, held, {
    publicRoom: roomPostureNow(home.roomId) === true,
    shareOwnCard: readShareCard(home.roomId) && nodeSharesCard(node),
    selfNodeId: node?.iroh_node_id ?? (localNodeCard ?? readNodeCard())?.nodeId,
  });
}

// ── 🧭🖥️ The player's other computers (lastRoomKeeper.ts) ─────────────────────

/** The room the player was in on another computer, later than in the one this
 *  start goes by. Null when there is no such news, or it is of the room the
 *  start goes to anyway. What was said once is no news again. */
function newsOfElsewhere(): Bound | null {
  const note = otherComputers(getIdentityPub())?.note;
  if (!note || note.at <= startGoesBy || isDismantled(note.pass.roomId)) return null;
  startGoesBy = note.at;
  return note.pass.roomId === (bound?.roomId ?? roomAhead()) ? null : wayTo(note);
}

/** The way to the room of a note: the note's own, and beside it what this
 *  computer knows of the room. */
function wayTo({ name, pass }: LastRoomNote): Bound {
  const { roomId } = pass;
  const bundled = roomId === DEFAULT_STATION.welcomeRoomId ? DEFAULT_STATION.welcomeRoomLink : "";
  const held = decodeBootstrapInput(heldSeed(roomId) ?? bundled);
  const both = held && homePass(withPassRoutes({ ...pass, wtUrl: "", certHashesB64: [] }, held));
  return { roomId, name: name || knownRoomName(roomId), pass: homeSeed(both ?? pass), why: "last" };
}

/** Settles once this computer's node answers (refreshLocalFingerprint). */
async function nodeAnswers(): Promise<void> {
  while (!localNodeLive) await new Promise((resolve) => setTimeout(resolve, 250));
}

async function dhtNotesNow(heard: () => void = () => {}): Promise<LastRoomNote[]> {
  if (!localNodeLive) return [];
  return readDhtNotes(localNodeOrigin, Date.now(), (notes) => {
    hearNotes(getIdentityPub(), getPlayerId(), notes);
    heard();
  });
}

/** The start asks the DHT for notes. `heard`: what it has is known now. */
async function askDht(heard: () => void): Promise<boolean> {
  return (await dhtNotesNow(heard)).length > 0;
}

/** …and the player's home. Its first copy may be this computer's own, and what
 *  the others bring comes after it. False when there is none to be had. */
async function askHome(heard: () => void): Promise<boolean> {
  const home = homeNow();
  const doc = home && (await homeLine(home.roomId));
  if (!doc) return false;
  const read = async (): Promise<void> => {
    hearNotes(getIdentityPub(), getPlayerId(), await readAtHome(doc, home.roomId));
    heard();
  };
  doc.getMap(HOME_NOTES_MAP).observe(() => void read());
  await read();
  return true;
}

const homeLine = createHomeLine({
  live: (roomId) =>
    yjsSync && activeBootstrap?.roomId === roomId && welcomeStateHere(yjsSync.doc.getMap("roomInfo"))
      ? yjsSync.doc
      : null,
  open: async (roomId) => {
    const home = homeNow();
    const address = (home?.roomId === roomId && home.pass) || (await resolveOwnRoomAddress(roomId));
    return address && roomSessionDeps ? openRoomSession(roomSessionDeps, address) : null;
  },
});

/** The room the player is in, and the way into it for a note; null where that
 *  can't be told now. */
async function roomHere(): Promise<{ name: string; pass: HomePass } | null> {
  const { boot } = await mintBootstrapLink();
  // The player may walk on while it is made: it is then the other room's, or of
  // one that has not opened yet.
  if (!boot || !yjsSync || boot.roomId !== yjsSync.roomId || !inRoomNow()) return null;
  const pass = notePass(boot, localFingerprint?.iroh_node_id);
  const name = givenName(boot.roomId, String(yjsSync.doc.getMap("roomInfo").get("name") ?? ""));
  return pass && { pass, name: name || knownRoomName(boot.roomId) };
}

const lastRoomKeeper = createLastRoomKeeper({
  pub: getIdentityPub,
  me: getPlayerId,
  here: roomHere,
  readDht: () => {
    moduleExchange.soon(); // 🏘️ what they changed of their modules there, too
    thingsExchange.soon(); // 👥 …and of all the rest
    return dhtNotesNow();
  },
  writeDht: async (note) => {
    if (localNodeLive) await writeDhtNote(localNodeOrigin, note, Date.now());
  },
  placeAtHome: async (note) => {
    const home = homeNow();
    const doc = home && (await homeLine(home.roomId));
    return doc && placeAtHome(doc, home.roomId, note, Date.now());
  },
  now: Date.now,
});
for (const kind of ["keydown", "pointerdown", "wheel"]) {
  window.addEventListener(kind, lastRoomKeeper.used, { capture: true, passive: true });
}
window.addEventListener("pagehide", lastRoomKeeper.left);

/** The room's own state is here, and the loading screen is gone. */
const inRoomNow = (): boolean =>
  yjsSync !== null && roomIsHere(yjsSync) && !document.body.classList.contains("pre-entry");

function noteEntered(): void {
  void furnishAroundPlayer();
  if (!yjsSync || !inRoomNow()) return;
  leaveAtStart(yjsSync.roomId);
  lastRoomKeeper.entered(yjsSync.roomId);
  sayOfElsewhere();
  void listRoomHere();
}

/** 🧬 The player is in the first room of this start. Where they wanted it to be another one than
 *  they were last in, by START AT HOME or a link, what they carried stays in that. Where the
 *  game takes them itself they keep it: to where they were on another computer, say. */
function leaveAtStart(roomId: string): void {
  if (startIsOver) return;
  startIsOver = true;
  if (!clonesCost() || !carriedFrom || roomId === carriedFrom || (roomId !== startsAtHome && roomId !== suppliedUrlPass?.roomId)) return;
  void leaveIn(carriedFrom).then((stayed) => tellStayed(stayed, knownRoomName(carriedFrom)));
}

/** …and they hear of it, as after every beam. */
function tellStayed(stayed: Stayed, room: string): void {
  if (!isNothing(stayed)) tellNews([{ says: `🧬 ${stayedThere(stayed, room)}` }]);
}

/** For the phone, once the player is in a room: a room that opens draws the
 *  chat anew, and what was written there before is gone. */
let wordOfElsewhere = "";
function sayOfElsewhere(): void {
  if (!wordOfElsewhere || !inRoomNow()) return;
  logToPhoneSystem(wordOfElsewhere);
  wordOfElsewhere = "";
}

/** The phone's word on a room the player was last in, on another computer, while
 *  they start elsewhere. `silent`: it has not answered. */
function tellOfElsewhere(to: Bound, silent: boolean): void {
  fileInMyRooms(to);
  const kept = passSeed(to.roomId) === null ? "" : " It is in MY ROOMS.";
  const said = silent
    ? `${to.name ? `${to.name}, where you were on your other computer,` : "The room you were in on your other computer"} has not answered.`
    : `On your other computer you were last in ${to.name || "another room"}.`;
  wordOfElsewhere = `🧭 ${said}${kept}`;
  sayOfElsewhere();
}

// ── 🏘️ The player's modules, on all of their computers (myModules.ts) ────────

/** The way into a module as this computer has it, for the list. */
function moduleWay(roomId: string): ModuleWay {
  const held = decodeBootstrapInput(heldSeed(roomId) ?? cameBySeed(roomId) ?? "");
  const here = roomHostedHere(roomId) ? localFingerprint?.iroh_node_id : undefined;
  const nodes = nodesHere([], here, collectMemberHints(held).map((h) => h.irohNodeId));
  return {
    key: roomKeyFor(roomId, held?.roomKeyB64) ?? (here ? getOrCreateRoomKeyB64(roomId) : undefined),
    ...(nodes.length > 0 ? { nodes } : {}),
  };
}

/** The player is in a room. If it is a module of theirs, the list has the way in
 *  as it is now, by this computer too: it keeps a copy from now on. */
async function listRoomHere(): Promise<void> {
  const here = await roomHere();
  const deed = here && myDeeds().find((d) => d.roomId === here.pass.roomId);
  if (deed) {
    // Theirs already, and no first visit from here: they made that one on
    // another computer, and this start came straight into the module.
    if (!mintedRoomIds.has(deed.roomId) && keptMint(deed.roomId)) forgetMinted(deed.roomId);
    const known = myModule(getIdentityPub(), deed.roomId, Date.now())?.nodes ?? [];
    const others = (here.pass.memberHints ?? []).map((h) => h.irohNodeId);
    listModule({ ...moduleOf(deed), key: roomKeyFor(deed.roomId, here.pass.roomKeyB64), nodes: nodesHere(known, localFingerprint?.iroh_node_id, others) });
  }
  moduleExchange.once();
  thingsExchange.once();
  chipsFollow.look();
}

function listModule(module: Omit<MyModule, "at">): void {
  const pub = getIdentityPub();
  const before = myModule(pub, module.roomId, Date.now());
  if (!sayOfModule(pub, module, Date.now())) return;
  moduleExchange.soon();
  const now = myModule(pub, module.roomId, Date.now());
  if (now && becameTheirs(now, before)) fileListed(now, true);
}

/** A module of the player's is theirs no longer; `by`, where its room says so. */
function giveUpModule(roomId: string, by?: string): void {
  if (giveUp(roomId, Date.now(), by)) moduleExchange.soon();
}

/** Nobody has to furnish the module any more, or it never came to be. */
function forgetMinted(roomId: string): void {
  mintedRoomIds.delete(roomId);
  mintedRoomTemplates.delete(roomId);
  dropMint(roomId);
}

/** The way into a room of a list goes into MY ROOMS; into a module when it becomes
 *  theirs (`first`): a pass the player removes there stays removed. One that is
 *  there learns of the computers that keep the room since. */
function fileListed(room: Pick<MyModule, "roomId" | "name" | "key" | "nodes">, first: boolean): boolean {
  const pass = listedPass(room);
  if (!pass) return false;
  const held = decodeBootstrapInput(passSeed(room.roomId) ?? "");
  if (!held) {
    if (first) fileInMyRooms({ roomId: room.roomId, name: room.name, pass: homeSeed(pass) });
    return true;
  }
  const more = withPassRoutes(held, { ...pass, wtUrl: "", certHashesB64: [] });
  if (collectMemberHints(more).length > collectMemberHints(held).length) addPass(encodeBootstrapSeed(more), "", { byItself: true });
  return true;
}

/** Both of the ways a list of the player's takes. */
const listWays = {
  pub: getIdentityPub,
  node: () => (localNodeLive ? localNodeOrigin : null),
  home: async () => {
    const home = homeNow();
    const doc = home && (await homeLine(home.roomId));
    return doc && { roomId: home.roomId, doc };
  },
  now: Date.now,
};

const moduleExchange = createListExchange(MODULES, {
  ...listWays,
  hasOthers: () => otherComputers(getIdentityPub()) !== null,
  notice: () => listWhatIsHere(moduleWay, Date.now()),
  learned: (news) => {
    const arrived = learnModules(news, { forgetMinted, file: fileListed, unfile: removePass });
    if (arrived.length > 0) logToPhoneSystem(arrivedLine(arrived));
    // The room the player is in may know better whose it is.
    if (news.some((one) => one.now.roomId === activeBootstrap?.roomId && changedHands(one))) syncDeedsLedgerFromCurrentRoom();
    void furnishAroundPlayer();
    renderPassesList();
    renderVenturesApp();
  },
});

// ── 👥 …and their contacts, keys to friends' rooms and open offers (myThings.ts) ──

const thingsHere: HereDeps = {
  decode: decodeBootstrapInput,
  isWelcome: (roomId) => roomId === DEFAULT_STATION.welcomeRoomId,
  file: (room) => void fileListed(room, true),
  said: () => thingsExchange.soon(),
  now: Date.now,
};
followChanges(thingsHere);

const thingsExchange = createListExchange(THINGS, {
  ...listWays,
  // Not before what is here was read from storage, nor while it is somebody else's.
  hasOthers: () => roomPassesInited && !takenOver() && otherComputers(getIdentityPub()) !== null,
  notice: () => listThingsHere(thingsHere),
  learned: (news) => {
    const arrived = thingsArrivedLine(learnThings(news, thingsHere));
    if (arrived) logToPhoneSystem(arrived);
    // An offer among them can be one on this room that ran out long ago.
    if (activeBootstrap && roomStateArrivedNow()) standByOffers(activeBootstrap.roomId);
    chipsFollow.look();
    renderVenturesApp();
  },
});

/** 🎰 …and their chips, with the next key or click. */
const chipsFollow = createChipsFollow({
  me: getPlayerId,
  others: () => myComputers(getIdentityPub(), Date.now()).filter((id) => id !== getPlayerId()),
  // (The id is still that of the player who leaves then, and the list is not.)
  room: () => (!inRoomNow() || takenOver() ? null : roomStateArrivedNow() ? "live" : "copy"),
  came: (chips) => logToPhoneSystem(`🎰 ${chips.toLocaleString()} chips came over from your other computer.`),
  now: Date.now,
});
for (const kind of ["keydown", "pointerdown"]) {
  window.addEventListener(kind, chipsFollow.used, { capture: true, passive: true });
}

/** 🔑 The player's backup (playerBackup.ts), and the home that is in it.
 *  `carried`: the way there is in it, or with no home the way to where they
 *  are now. */
async function makeBackup(): Promise<{ text: string; home: PlayerHome | null; carried: boolean }> {
  const pub = getIdentityPub();
  const home = homeNow();
  // The home in it is their home here too from now on: the computers it is
  // loaded on leave their notes there (lastRoomKeeper.ts).
  if (home && !savedHome(pub)) saveHome(pub, home);
  if (expectOthers(pub, { copied: Date.now() })) noteEntered();
  const vat = home && preferredSpawnVat(home.roomId);
  const key = exportRecoveryKey();
  // As others see the player now, chosen or not: the computer the backup is
  // loaded on may have another player's fox on it.
  const player = {
    name: getPlayerName(),
    look: loadSavedLook() ?? { ...DEFAULT_LOOK },
    outfit: loadSavedOutfitId() ?? "default",
  };
  const here = home ? null : await roomHere();
  const last = here && lastRoomAt() > 0 ? { at: lastRoomAt(), ...here } : null;
  const pass = home && (await homePassNow(home));
  const text = writeBackup(key, {
    ...player,
    ...(home && pass ? { home: { pass, name: home.name, ...(vat ? { vat } : {}) } } : {}),
    ...(last ? { last } : {}),
  });
  return { text, home, carried: pass !== null || last !== null };
}

/** 🔑 This computer becomes the player of a backup or a recovery key: who they
 *  are, and with a backup their name, their fox and their home, which the next
 *  start goes to. Returns the home, or null when none came with it. */
function becomePlayer({ key, who, extras }: LoadedBackup): PlayerHome | null {
  // What this computer kept of the player who leaves stays theirs.
  if (deedsLedger().length > 0) stampDeeds(getIdentityPub());
  if (keptMints().length > 0) stampMints(getIdentityPub());
  const another = !hasStoredIdentity() || getIdentityPub() !== who.pub;
  const leaves = hasStoredIdentity() ? getIdentityPub() : null;
  const newcomer = leaves !== null && !otherComputers(leaves) && myDeeds().length === 0;
  if (!importRecoveryKey(key)) return null;
  if (another) {
    // …and where that player was last says nothing of the one who comes, also
    // when this page closes.
    lastRoomKeeper.stop();
    putLastRoomAt(0);
    takesOver(who.pub, leaves, newcomer);
    thingsExchange.stop();
    moduleExchange.stop();
    mintedRoomIds.clear();
    mintedRoomTemplates.clear();
  }
  expectOthers(who.pub, { heard: Date.now() });
  if (extras) {
    if (extras.name) setPlayerName(extras.name);
    // Nothing of the player who leaves stays on: what the backup lacks, or
    // names from a newer game, is the plain fox.
    saveLook(extras.look ?? { ...DEFAULT_LOOK });
    saveOutfitId(extras.outfit && getOutfitById(extras.outfit) ? extras.outfit : "default");
  }
  if (extras?.last) hearNote(who.pub, { from: "backup", ...extras.last });
  if (!extras?.home) return null;
  const { pass, name, vat } = extras.home;
  // No tank in it: the first one, whatever the player who leaves had picked.
  setPreferredSpawnVat(pass.roomId, vat ?? null);
  const home: PlayerHome = { roomId: pass.roomId, name: givenName(pass.roomId, name), pass: homeSeed(pass) };
  saveHome(getIdentityPub(), home, /* going */ true);
  return home;
}

/** Ease the transit curtain to fully opaque (true) or clear (false).
 *  Resolves after the transition duration (timer, not transitionend — the
 *  event is droppable when the tab is backgrounded mid-transit). */
function transitFadeTo(opaque: boolean): Promise<void> {
  if (!transitFadeEl) {
    transitFadeEl = document.createElement("div");
    transitFadeEl.id = "transit-fade";
    transitFadeEl.style.cssText = `
      position: fixed;
      inset: 0;
      background: #01020a;
      opacity: 0;
      pointer-events: none;
      transition: opacity ${TRANSIT_FADE_MS}ms ease;
      z-index: 8500;
    `;
    document.body.appendChild(transitFadeEl);
    // Flush the initial style so the very first opacity write transitions.
    void transitFadeEl.offsetHeight;
  }
  const el = transitFadeEl;
  // Swallow clicks while covered (nothing behind the curtain is clickable).
  el.style.pointerEvents = opaque ? "auto" : "none";
  el.style.opacity = opaque ? "1" : "0";
  return new Promise((resolve) =>
    window.setTimeout(resolve, TRANSIT_FADE_MS + 50),
  );
}

/** Outcome of a curtain-covered room swap: 'ok', 'busy' (another swap holds
 *  the transit latch — nothing happened), or the failure that was recovered
 *  from (the original room was restored, or torn down to offline when even
 *  the restore failed). */
type RoomSwapResult = "ok" | "busy" | Error;

/** A swap failure that ALSO left us with no room at all (the pass was used
 *  before the first join completed, or the departure-room rejoin failed):
 *  the HUD shows OFFLINE and callers must not claim "returned to your room". */
class StrandedOfflineError extends Error {}

/** Per-caller choreography hooks for performRoomSwap. All run while the
 *  transit curtain is fully opaque. */
interface RoomSwapChoreography {
  /** The last thing in the room the player leaves for that one (🧬 what they
   *  carry is put down there). They go whatever becomes of it, and wait
   *  LEAVING_MS for it at most. */
  beforeLeave?: (roomId: string) => Promise<void>;
  /** Runs after the room state has synced but BEFORE `arrive` stages the
   *  avatar — the seam for any repair the arrival walk-in depends on (the
   *  T1 transit re-seeds a lost birth door here so completeAdapterArrival
   *  finds it). */
  beforeArrive?: () => void;
  /** Arrival — the target room's session is live; stage the avatar (the T1
   *  transit walks in through the arrival door, the #52 ACCESS beam-in
   *  simply places the avatar at the default spawn). */
  arrive: () => void;
  /** Failure — the original room has been restored (or torn down). The T1
   *  transit lights the vestibule 'fault' and walks back in; the beam-in has
   *  nothing to restage (the avatar never moved). */
  fail: () => void;
  /** 🚪🔒 Airlock crossing: seal the player in the vestibule INSTEAD of the
   *  fade (true when sealed; false falls back to the fade). */
  seal?: () => Promise<boolean>;
  /** …and open the seal again: after `arrive`, or behind the fade on a
   *  failure. */
  unseal?: () => void;
}

const LEAVING_MS = 3_000;

/**
 * The curtain-covered room swap shared by the T1 adapter transit (#30) and
 * the #52 ACCESS-app pass transport. Rides entirely on the T0 seam:
 *   decode seed → fade in → leaveRoom() → joinRoom(target) → arrival
 *   choreography → fade out.
 * On ANY failure the original room is rejoined (bootstrap snapshot taken
 * before leaving) and the failure choreography runs — the fade covers both
 * directions. One swap at a time (transitInProgress latch).
 */
async function performRoomSwap(
  seedString: string,
  choreography: RoomSwapChoreography,
): Promise<RoomSwapResult> {
  if (transitInProgress) return "busy";
  const endTransit = holdTransit();
  // Snapshot BEFORE leaving: leaveRoom keeps activeBootstrap as last-room
  // memory, but joinRoom(target) overwrites it — this is the way back.
  const originalBoot = activeBootstrap;
  let leftOriginalRoom = false;
  let sealed = false;
  try {
    const imported = decodeBootstrapInput(seedString);
    if (!imported) {
      throw new Error("Unreadable room seed");
    }
    // 🚪 A door's address carries no contact card (doorsDoc.ts). Where the
    // player's list holds a pass to that room, what it names goes along, with
    // the room key its cards are good for (roomCap.ts withPassCards): the node
    // knocks on a computer through Chia only with its card, and goes by the
    // session of the room the player stands in. An address that has the room's
    // own key, as far as this computer can tell, keeps it against another
    // (keepsRoomKey), and its own computers stay first then: whoever made that
    // pass reads the knocks written under its key alone.
    const held = decodeBootstrapInput(passSeed(imported.roomId) ?? "");
    const joined = held ? (keepsRoomKey(imported.roomId, imported.roomKeyB64, held.roomKeyB64) ? withPassRoutes : withPassCards)(imported, held) : imported;
    const target = await resolveBridgeBootstrap(withListedRoutes(joined, Date.now()));
    // Rooms WE minted (PROVISION NEW MODULE, or one our robots built, maybe
    // before a reload) are first-entries into a fresh unowned room — claim
    // the defaults; everything else joins.
    const kept = keptMint(target.roomId);
    if (kept && !mintedRoomTemplates.has(target.roomId)) {
      mintedRoomTemplates.set(target.roomId, kept);
      mintedRoomIds.add(target.roomId);
    }
    // 🚪🔒 Both doors shut around the player: the swap runs behind the seal,
    // with no fade. Anything else is covered by the curtain as before.
    sealed = (await choreography.seal?.().catch(() => false)) === true;
    if (!sealed) await transitFadeTo(true);
    if (choreography.beforeLeave) {
      await Promise.race([
        choreography.beforeLeave(target.roomId).catch((err) => console.warn("The last thing to do in the room went wrong:", err)),
        delay(LEAVING_MS),
      ]);
    }
    // Swap watchdog (review fix F3): a stalled leave/join would otherwise
    // hold the opaque curtain forever with all input dead. The timeout
    // throws into the catch below, whose recovery path already handles a
    // half-open session (leaveRoom bumps the epoch, so the still-in-flight
    // join unwinds silently through the T0 epoch guard when it resolves).
    const swapPromise = (async () => {
      await leaveRoom();
      leftOriginalRoom = true;
      await joinRoom(target, /* claimRoomDefaults */ () => mintedRoomIds.has(target.roomId));
    })();
    // Detached-rejection guard: if the watchdog wins the race, the late swap
    // rejection must not surface as an unhandled-rejection console error.
    swapPromise.catch(() => {
      /* reported through the race */
    });
    let watchdogId = 0;
    try {
      await Promise.race([
        swapPromise,
        new Promise<never>((_, reject) => {
          watchdogId = window.setTimeout(
            () =>
              reject(
                new Error(
                  `Dock swap watchdog: no arrival within ${SWAP_WATCHDOG_MS / 1000} s`,
                ),
              ),
            SWAP_WATCHDOG_MS,
          );
        }),
      ]);
    } finally {
      window.clearTimeout(watchdogId);
    }
    // Review fix F2: only the FIRST entry into a room we minted claims its
    // defaults — from now on re-entering it is a plain join, so a rename
    // made in that room survives later visits (the pre-sync !has('owner')
    // claim guard always passes on an empty replica and would re-reset it).
    if (mintedRoomIds.delete(target.roomId)) dropMint(target.roomId);
    // Review fix F1: classify every future Retry-node reconnect as a JOIN —
    // bootstrapNetworking claims defaults only when this override is null,
    // and after a transit the current room is never a first-entry: foreign
    // rooms were never ours to claim, and a just-claimed minted room already
    // has its owner written (a re-claim would race the initial sync and
    // steal/reset owner+name — the exact S2 bug the claim gate exists for).
    pendingBootstrapOverride = target;
    // Issue #60 (P1.3): hold the curtain until the host's room state has synced
    // (or the bounded fallback) so the avatar isn't staged in a room still
    // showing the default name/owner (symptoms 1 & 5). Only foreign joins
    // actually wait — a minted/own room already has owner+name written, and a
    // same-node transit's replica is already populated, so both resolve at once.
    await awaitInitialRoomState(SYNC_GATE_MS);
    // 🏘️ What was picked for it may have come in from another computer meanwhile.
    await furnishHere();
    // Any repair the arrival walk-in depends on (birth-door healing) runs
    // BEFORE the avatar is staged, so completeAdapterArrival finds the door.
    choreography.beforeArrive?.();
    // Stage the avatar behind the opaque curtain (or the seal).
    choreography.arrive();
    if (sealed) {
      sealed = false;
      choreography.unseal?.();
    } else {
      await transitFadeTo(false);
    }
    return "ok";
  } catch (err) {
    console.warn("Room swap failed — restoring the departure room:", err);
    await transitFadeTo(true); // no-op visually if already opaque
    // 🚪🔒 The curtain is down: the seal can open behind it.
    if (sealed) {
      sealed = false;
      choreography.unseal?.();
    }
    let stranded = false;
    if (leftOriginalRoom) {
      // Tear down whatever half-open session the failed join left behind
      // (idempotent), then re-dock to the original room — local and fast.
      await leaveRoom();
      if (originalBoot) {
        try {
          await joinRoom(originalBoot, /* claimRoomDefaults */ () => false);
        } catch (rejoinErr) {
          console.warn(
            "Could not rejoin the departure room after a failed transit:",
            rejoinErr,
          );
          await leaveRoom();
          neighbourWarmer.closeAll(); // 🚪🔥 no room left to be next door to
          updateHUDNode("OFFLINE", "#ff1744");
          updateHUDP2P("OFFLINE", "#ff1744");
          stranded = true;
        }
      } else {
        // No departure room existed (pass used before the first join
        // completed / bootstrap never succeeded) — we are genuinely roomless
        // now; say so on the HUD instead of pretending a restore happened.
        neighbourWarmer.closeAll(); // 🚪🔥 no room left to be next door to
        updateHUDNode("OFFLINE", "#ff1744");
        updateHUDP2P("OFFLINE", "#ff1744");
        stranded = true;
      }
    }
    // 🛰️ A swap that leaves the player with no room at all (their own node
    // went away under the swap, so neither the room they chose nor the one
    // they left could be joined) is not left offline until a manual
    // Retry-node. A seek the session had ended when the swap left it, and a
    // leave that was meant is no lost link, so nothing else would join again:
    // the start is tried again by itself at the seek's pace, after the swap is
    // over, and goes where a Retry-node would.
    if (stranded) {
      if (welcomeDockFailures === 0) logToPhoneSystem(welcomeRetryLine(wayName()));
      scheduleWelcomeRetry();
    }
    choreography.fail();
    await transitFadeTo(false);
    const failure = err instanceof Error ? err : new Error(String(err));
    return stranded ? new StrandedOfflineError(failure.message) : failure;
  } finally {
    endTransit();
  }
}

/** Take the transit latch (free: the caller has looked); the function that
 *  comes back lets it go. */
function holdTransit(): () => void {
  transitInProgress = true;
  let ended: () => void = () => {};
  transitEnds = new Promise<void>((resolve) => {
    ended = resolve;
  });
  return () => {
    transitInProgress = false;
    ended();
  };
}

/** 🏗️🏘️ What was picked for the module the player is in, while nobody has furnished
 *  it: they came in before the word of it from their other computer did. */
function pickedForHere(): MintedModule | null {
  if (!yjsSync?.serverSynced || yjsSync.doc.getMap("roomInfo").has("owner")) return null;
  return keptMint(yjsSync.roomId);
}

/** …and now that is made up for, as on a first visit. */
async function furnishHere(): Promise<boolean> {
  const pick = pickedForHere();
  const roomId = yjsSync?.roomId;
  if (!pick || !roomId || !(await visitAsMaker(pick))) return false;
  forgetMinted(roomId);
  return true;
}

/** The same with the player in it. It gets its size, its door and its furniture
 *  now, so the curtain falls, and they stand up in it anew. */
async function furnishAroundPlayer(): Promise<void> {
  if (!pickedForHere() || document.body.classList.contains("pre-entry")) return;
  // On their way through a door they walk on first, and may be elsewhere then.
  while (transitInProgress || world.getPlayer().isInAdapterTransit()) await new Promise((next) => setTimeout(next, 250));
  if (!pickedForHere()) return;
  const endTransit = holdTransit();
  let furnished = false;
  try {
    await transitFadeTo(true);
    furnished = await furnishHere();
    if (furnished) {
      world.wakeAtVat();
      showHint("This is the module your robots built. What you picked for it has come over from your other computer.", 6000);
    }
  } finally {
    await transitFadeTo(false);
    endTransit();
  }
  if (furnished) noteEntered(); // theirs from now on
}

/** Resolves once no room swap is under way; at once when none is. */
async function transitEnded(): Promise<void> {
  while (transitInProgress) await transitEnds;
}

/** 🗺️🎫 #192: the pass this install holds for `roomId`, for the holotable's
 *  BEAM INTO: an ACCESS pass, or a module it minted. Never the atlas's seed
 *  for a room, which may be a neighbour's door record (the stub a harvest
 *  makes for each door): entering by that would pass by the door's own
 *  passage policy and lock. One naming another room is no pass to this one
 *  (beamPassFor). */
function heldPassFor(roomId: string): string | undefined {
  return beamPassFor(roomId, [
    passSeed(roomId),
    moduleLedger().find((e) => e.roomId === roomId)?.seed,
  ]);
}

/** 🏠 The way to this install's own home, for a ship to dock there. Nothing
 *  else holds one: its owner never needed a pass, so it is in no pass list,
 *  ledger or atlas entry. A ship that had docked anywhere since leaving home
 *  knew the home's gates, came back, and could ask none of them. Read from
 *  the node's last fingerprint each time, since a node that starts again has
 *  a new certificate; none until a node has answered. */
function ownHomeSeed(): string | undefined {
  if (!localFingerprint) return undefined;
  const home = getDefaultRoomId();
  return passLink(
    ownNodeRecord(home, getOrCreateRoomKeyB64(home), localFingerprint, getLocalNodeHint(localFingerprint)),
  );
}

/**
 * An address OTHER rooms can reach `roomId` by — what a mirror record, or a
 * far room's end of a dock, must point back at. The rooms that this computer
 * hosts are as a rule not in its pass list, so: pass list → minted-module ledger
 * → a link made here, for the room the player stands in and for this computer's
 * own (`home-…`) → the way they came in by → the list of their modules.
 *
 * 🔑 Never one under a key made up here: whoever goes in by it asks for the
 * room under a key that those who are in it do not have. In a room that is
 * neither the player's nor in their list, it is the session that has the key.
 *
 * 🔒 A page with no node beside it can be in the room through another player's
 * computer (sessionOnOwnNode), which reads what is written there: a pass on file
 * goes out as it is then, and no better key than it has.
 */
async function resolveOwnRoomAddress(roomId: string): Promise<string | null> {
  if (activeBootstrap?.roomId === roomId && !sessionOnOwnNode(activeBootstrap.wtUrl)) return heldSeed(roomId);
  const known = heldSeed(roomId);
  if (known) return doorAddress(known);
  try {
    if (activeBootstrap?.roomId === roomId) {
      const { link, boot } = await mintBootstrapLink();
      // The player may walk on while it is made: it is then the next room's.
      if (link && boot?.roomId === roomId) return doorAddress(link);
    }
    if (roomHostedHere(roomId)) return (await mintBootstrapLink(undefined, roomId)).link ?? null;
  } catch (e) {
    console.warn(`🪞 Could not mint a link for ${roomId}:`, e);
  }
  const way = cameBySeed(roomId) ?? listedSeed(roomId, Date.now());
  return way && doorAddress(way);
}

/** ⚓ The address each room's last DOCK or UNDOCK went out with. A DOCK may be
 *  taken back after the player has walked on, and of a room that they only visited
 *  this computer may know no way in by then, or a poorer one. */
const dockedFrom = new Map<string, string>();

/**
 * ⚓ #163: DOCK / UNDOCK's far end — the docking system asks, we answer with a
 * short background session to the far room's doc (farDoorWrite.ts). `near` is
 * THIS end, captured now: a transit mid-write must not re-aim it.
 */
async function farDockWrite(req: FarDockRequest): Promise<FarDockResult> {
  // The request's own room: a take-back can run after the player walked on.
  const roomId = req.nearRoomId || activeBootstrap?.roomId;
  if (!roomId) return { ok: false, reason: "no-address" };
  // A module made here that nobody has entered yet has no doors to ask: its
  // half is written as it is entered (transitTo's mirror).
  if (req.kind === "dock" && mintedRoomIds.has(roomIdFromSeed(req.farAddress))) {
    return { ok: false, reason: "unreachable", unclaimed: true };
  }
  const address = (roomId !== activeBootstrap?.roomId && dockedFrom.get(roomId)) || (await resolveOwnRoomAddress(roomId));
  if (!address) return { ok: false, reason: "no-address" };
  dockedFrom.set(roomId, address);
  return writeFarDock(req, {
    roomId,
    address,
    doorId: req.nearDoorId,
    wall: req.nearWall,
    lateral: req.nearLateral,
  });
}

/**
 * The adapter transit (T1 of #30), invoked by the World when the avatar
 * reaches the vestibule hold point (mid ADAPTER_HOLD): the shared room swap
 * with door choreography on both ends — reposition at the arrival door and
 * scripted walk-in on success; vestibule 'fault' lights and a walk back in
 * through the departure door on failure. A busy latch stays silent (the
 * door machine falls through to the peek round-trip — review fix F4).
 */
async function transitTo(
  seedString: string,
  departureDoorId: string,
): Promise<void> {
  // #62 P4: capture the departure connection BEFORE the swap tears the room
  // down — the arrival choreography wants the record's farDoor, and the lazy
  // mirror write needs the departure room's own address.
  const depState = world.dockingSystem?.getDockingState(departureDoorId);
  const depPaired = depState?.pairedSuccessfully === true;
  // 🧭 The departure door's WALL, captured while the departure room's records
  // are still bound. After the swap only the door's ID survives, and an id
  // says nothing about position — the arrival used to re-derive this wall
  // from the ARRIVAL room's records under the same id, which is wrong
  // whenever the two rooms disagree and always wrong for a free door.
  const depPose = physicalDoorPoseOrNull(departureDoorId);
  const depWall = depPose?.wall;
  const depLateral = depPose
    ? depPose.tangent === "x" ? depPose.x : depPose.z
    : undefined;
  const depPlace = depWall && depLateral !== undefined
    ? { lateral: depLateral, was: lateralBefore(depWall, depLateral) }
    : undefined;
  const depGeometry = depState?.segments?.length
    ? {
        segments: depState.segments,
        farDoor: depState.farDoor,
        farYawDeg: depState.farYawDeg,
      }
    : null;
  // 🧭 The departure record's description of the FAR door — name, wall,
  // lateral — passed whether or not a chain was assembled: a plain pairing
  // minted at provision names its birth door too, and the WALL is what the
  // arrival trusts (doorMatch.chooseArrivalDoor); the name is a hint.
  const depFarDoor = depState?.farDoor;
  const depFarWall = depState?.farWall;
  const depFarLateral = depState?.farLateral;
  // ⚓ #163: the connection's dock facts, captured NOW like depGeometry — the
  // door-state object is shared across rooms by id, so after the swap it may
  // already describe the ARRIVAL room's door of the same name.
  const depTransient = depState?.transient;
  const depDock = {
    isDock: isDockChain(depState?.segments),
    dockedAt: depState?.dockedAt,
  };
  const depRoomId = activeBootstrap?.roomId ?? null;
  const behind = addressBehind(
    { roomId: depRoomId, doorId: departureDoorId, seed: seedString, isDock: depTransient === true || depDock.isDock },
    wayBack,
  );

  // Vestibule-findings fix (root cause 2): the rooms that this computer hosts are
  // as a rule not in its pass list, so passSeed alone silently killed most
  // mirrors. resolveOwnRoomAddress has the ladder; it is asked PRE-swap, while the
  // departure room's session, which alone may have its key, is still this one.
  const depAddress = depRoomId
    ? depPaired
      ? await resolveOwnRoomAddress(depRoomId)
      : (passSeed(depRoomId) ?? null)
    : null;

  const airlockEligible =
    multiScaleZoom?.getLevel() === 1 &&
    readDoorPolicy(departureDoorId).passage === "public";
  const result = await performRoomSwap(behind, {
    // 🩹 Birth-door healing (owner ask): a room whose door doc was lost — node
    // data loss, or the doorless claim that replaced the lobby-contamination
    // path — arrives marked-authoritative-EMPTY, but the DEPARTURE pairing still
    // knows exactly which door this connection enters through: farDoor was
    // minted at provision, farWall/farLateral ride the record. Re-seed that
    // one door BEFORE the arrival choreography resolves the walk-in, so both
    // the walk-in and the way back work (it used to run after performRoomSwap
    // returned, which was too late — completeAdapterArrival had already skipped
    // the walk-in). Gated purely on DATA — a recorded farDoor (cardinal OR free
    // `d:`) PLUS an authoritative-empty door doc (doorSetIsMarkedEmpty) — never
    // on a room id: there are no room types (owner ruling, 2026-08-13).
    //
    // ⚠️ doorSetIsMarkedEmpty, NOT doorLayoutDocSize() === 0: a bare zero size
    // also matches a legacy UNMARKED room (empty map, no marker), whose missing
    // marker means "un-migrated; render the four defaults". Seeding THAT would
    // convert the legacy fallback into an authoritative one-door set and reap
    // the other three pairings — so we only repair a room that has explicitly
    // stated "I have no doors" (marker present, no records).
    beforeArrive: () => {
      if (
        depState?.farDoor &&
        depState.farWall &&
        doorSetIsMarkedEmpty()
      ) {
        seedDoorLayoutSingle(
          depState.farWall,
          depState.farLateral ?? 0,
          depState.farDoor,
        );
        console.log(
          `🩹 Healed doorless arrival: re-seeded ${depState.farDoor} on ${depState.farWall}.`,
        );
      }
    },
    // 🔗 depRoomId lets the ARRIVAL room's own back-pointing record pick the
    // door (owner's octagon fix) — farDoor/opposite are fallbacks only.
    arrive: () =>
      world.completeAdapterArrival(
        departureDoorId,
        depFarDoor,
        depRoomId ?? undefined,
        depWall,
        depFarWall,
        depFarLateral,
        depPlace,
        depGeometry?.segments,
      ),
    fail: () => world.failAdapterTransit(departureDoorId),
    // 🚪🔒 The airlock crossing (owner request): in first person, through a
    // public door, straight or bent tube, the room is swapped while both
    // doors are shut, with no fade. Read now, while the departure room's
    // policy is still the one bound.
    ...(airlockEligible
      ? {
          seal: () => world.sealAirlock(departureDoorId, () => multiScaleZoom?.isFirstPersonSettled() === true),
          unseal: () => world.unsealAirlock(),
        }
      : {}),
  });
  if (result instanceof Error) {
    showHint("Dock seal failed.");
    return;
  }

  // 🚪 A doorless arrival room has no door to come in through. The mirror
  // write below is keyed on that door, so with none there is nothing to write
  // — and nothing to walk through either (world.completeAdapterArrival warns
  // and skips its own walk-in for the same reason).
  const arrivalInfo = { conflict: false };
  const arrivalDoorId = world.resolveArrivalDoor(
    departureDoorId,
    depFarDoor,
    depRoomId ?? undefined,
    depWall,
    depFarWall,
    depFarLateral,
    depPlace,
    arrivalInfo,
  )?.id;
  if (!arrivalDoorId) return;
  const arrivalRoomId = activeBootstrap?.roomId;

  // 🚪🩹 Back in a room that owes far-door corrections (see pendingFarDoorFixes):
  // apply every one for THIS room now that its doc is bound — only where the
  // record still points at the room the traveler arrived in back then, and
  // only the far-end fields (id, wall, lateral — a lateral-only repair is a
  // repair too, review F3).
  if (arrivalRoomId) {
    for (const [key, fix] of [...pendingFarDoorFixes]) {
      if (fix.roomId !== arrivalRoomId) continue;
      pendingFarDoorFixes.delete(key);
      const rec = readAllDoors().get(fix.doorId);
      // Still the same connection, still carrying the far end we saw when we
      // queued this (compare-and-swap — a record someone else has corrected
      // since is newer than this note and is left alone), and not already
      // what we would write.
      const unchangedSince =
        rec?.paired &&
        rec.farDoor === fix.expect.farDoor &&
        rec.farWall === fix.expect.farWall &&
        (rec.farLateral ?? 0) === (fix.expect.farLateral ?? 0);
      if (
        rec?.paired &&
        roomIdFromSeed(rec.connectedRoomAddress) === fix.targetRoomId &&
        unchangedSince &&
        (rec.farDoor !== fix.farDoor ||
          rec.farWall !== fix.farWall ||
          (rec.farLateral ?? 0) !== (fix.farLateral ?? 0))
      ) {
        writeDoorPairing(fix.doorId, rec.connectedRoomAddress, {
          segments: rec.segments,
          farDoor: fix.farDoor,
          farWall: fix.farWall,
          farLateral: fix.farLateral,
          farYawDeg: rec.farYawDeg,
          transient: rec.transient,
          // ⚓ #163: a dock's stamp survives the rewrite — dropped, an UNDOCK
          // from a trailing clock could read as older than the far end's dock.
          dockedAt: rec.dockedAt,
        });
        console.log(
          `🩹 Far-door correction applied: ${fix.doorId} → ${fix.targetRoomId} now names ${fix.farDoor}${fix.farWall ? ` on ${fix.farWall}` : ""} (was ${rec.farDoor ?? "unnamed"}${rec.farWall ? ` on ${rec.farWall}` : ""}).`,
        );
      }
    }
  }
  // …and note one for the room we just LEFT when the arrival did not land
  // where its record said: a different door, or the same door on a different
  // wall or at a different lateral than the record claims. Every reason it
  // can differ is a reason the record is wrong about its far end: a compass
  // id from a wall-centre hypothetical that this room hangs on another wall,
  // a door that was already taken, a plain pairing that never named one.
  if (depPaired && depRoomId && arrivalRoomId) {
    const pose = physicalDoorPoseOrNull(arrivalDoorId);
    const arrivalWall = pose?.wall;
    const arrivalLateral = pose
      ? pose.tangent === "x" ? pose.x : pose.z
      : undefined;
    const mismatch =
      depFarDoor !== arrivalDoorId ||
      (arrivalWall !== undefined && depFarWall !== arrivalWall) ||
      (arrivalLateral !== undefined &&
        Math.abs((depFarLateral ?? 0) - arrivalLateral) > 1e-6);
    // Never note a repair onto a door that belongs to ANOTHER connection: when
    // every door here was paired elsewhere the chooser's last resort is such a
    // door (it warns), the mirror rightly refuses it, and a repair pointing the
    // departure record at it would manufacture the very duplicate this change
    // exists to prevent (review, round 7).
    const arrivalRec = readAllDoors().get(arrivalDoorId);
    const arrivalIsAnothers =
      !!arrivalRec?.paired &&
      !!arrivalRec.connectedRoomAddress &&
      roomIdFromSeed(arrivalRec.connectedRoomAddress) !== depRoomId;
    // …nor onto a door the chooser itself flagged as another connection's —
    // that covers a back door of a DIFFERENT link to the same room, which the
    // room-id test above cannot see (review, round 8).
    if (mismatch && (arrivalIsAnothers || arrivalInfo.conflict)) {
      console.warn(
        `🩹 No far-door correction noted for ${departureDoorId}: arrived through ${arrivalDoorId}, which belongs to another connection.`,
      );
    } else if (mismatch) {
      const key = `${depRoomId}:${departureDoorId}`;
      pendingFarDoorFixes.delete(key); // re-insert as the newest
      if (pendingFarDoorFixes.size >= MAX_PENDING_FAR_DOOR_FIXES) {
        const oldest = pendingFarDoorFixes.keys().next().value;
        if (oldest !== undefined) pendingFarDoorFixes.delete(oldest);
      }
      pendingFarDoorFixes.set(key, {
        roomId: depRoomId,
        doorId: departureDoorId,
        targetRoomId: arrivalRoomId,
        farDoor: arrivalDoorId,
        farWall: arrivalWall,
        farLateral: arrivalLateral,
        expect: { farDoor: depFarDoor, farWall: depFarWall, farLateral: depFarLateral },
      });
    }
  }
  if (depPaired && depAddress && arrivalRoomId) {
    wayBack = {
      roomId: arrivalRoomId,
      doorId: arrivalDoorId,
      seed: depAddress,
    };
    // 🌌 Resolve the arrival room's theme here too (the arrival doc is bound +
    // synced by now) — passing NO theme would repaint it as a plain interior,
    // clobbering the backdrop the room observer already applied and desyncing
    // appliedTheme so it could not self-heal.
    const arrivalTheme =
      (yjsSync?.doc.getMap("roomInfo").get("theme") as RoomTheme | undefined) ??
      "interior";
    // 🛰️🚪 …and its retired door arrangement, for the same compat reason.
    const arrivalLayoutRaw = yjsSync?.doc.getMap("roomInfo").get("doorLayout");
    const arrivalLayout: LegacyLayoutKind | undefined = isLegacyDoorLayoutKind(
      arrivalLayoutRaw,
    )
      ? arrivalLayoutRaw
      : undefined;
    world.applyRoomVisuals(arrivalDoorId, arrivalTheme, arrivalLayout);
  }

  // Vestibule-findings fix (root cause 1) + #62 P4: LAZY MIRROR for EVERY
  // pairing, plain or assembled — before this, a plain pairing NEVER wrote the
  // far room's record (pre-#62 nothing did), so the return direction
  // structurally did not exist: the far room's doors doc stayed empty and the
  // return gate said "No room docked". Now the first walk-through writes the
  // arrival room's half: address back to the departure room, farDoor pointing
  // at the departure door, and (chains only) reversed segments with negated
  // flex bends (an arc traversed backwards reverses its heading change).
  // Never clobbers an existing pairing on the arrival door.
  if (depPaired && depAddress) {
    // 🔗 Mirror onto the SAME door the player actually arrived through.
    // ⚓ #163: read that one door itself — the capped snapshot could hide it
    // and make a live pairing (or a tombstone) look absent.
    const existing = readDoor(arrivalDoorId);
    // ⏏ #91: an UNDOCKED door leaves a tombstone (a present, unpaired record
    // naming the module that was cast off), and re-pairing it here would undo
    // the owner's undock on the next walk-through. Refuse the mirror only for
    // THAT module: a tombstone must not strand a different connection built
    // later on the same door.
    // 🚪 The cardinal-only conjunct is gone: readAllDoors iterates the map now,
    // so a mirror written under a free `d:` id IS read back, by this client and
    // by every peer. It was never the WIRE that could not hold it.
    //
    // ⚠️ Note what this exercises harder: the write below goes into the ARRIVAL
    // room's doc — a doc this client does not own. That cross-room write is an
    // existing property of the lazy-mirror design, not something introduced
    // here, but free doors make it fire on many more doors.
    // ⚓ #163 (dockRules.mirrorMayWrite): the tombstone is matched by ROOM, not
    // by seed string — two different passes to one module used to slip past
    // it — and a DOCK made after that door's own undock is a deliberate
    // re-dock the mirror completes, while an older one is a stale berth. A
    // DOCK never lands on a tombstoned door whose port was removed: it would
    // re-fit the port below.
    // ⚓🚦 A dock that fits a new port here needs a free gate number; with
    // every number taken, the dock is not completed (as the far DOCK refuses).
    // While this room's gates are not known (a flood hides some of its ports
    // from the gate read, or a port has no number yet), the port is fitted
    // unnumbered (mayNumberNewPort).
    const needsPort = depDock.isDock && !readDoorPolicy(arrivalDoorId).adapter;
    const inUse = needsPort ? readGatesInUse() : null;
    const freeGate = inUse ? freeGateNumberHere(activeBootstrap?.roomId ?? "", inUse.gates) : null;
    const newGate = inUse && mayNumberNewPort(inUse) ? freeGate : null;
    if (
      depRoomId &&
      !(needsPort && freeGate === null) &&
      !doorHeldBy(arrivalDoorId) && // 🏗️ its module's own connection comes
      mirrorMayWrite(existing, depRoomId, depDock, {
        portFlag: readDoorPolicy(arrivalDoorId).adapter === true,
      }) &&
      // ⚓🚦 A dock this gate does not admit is not completed here either
      // (one the door already holds for that ship stands).
      (!depDock.isDock ||
        (existing?.paired === true && roomIdFromSeed(existing.connectedRoomAddress) === depRoomId) ||
        !yjsSync ||
        gateAdmits(gateAccessIn(yjsSync.doc, arrivalDoorId, getIdentityPub() ?? undefined, depRoomId), depRoomId))
    ) {
      // ⚓ ONE transaction for the pairing and, for a dock, its port: were the
      // pairing to land alone (a session cut between two updates), the port
      // would exist only while docked — isPortDoor infers it from the live
      // chain — and vanish at UNDOCK, leaving a berth no one could DOCK again.
      transactDoorWrites(() => {
        writeDoorPairing(arrivalDoorId, depAddress, {
          segments: depGeometry
            ? mirrorSegments(depGeometry.segments)
            : undefined,
          farDoor: departureDoorId,
          // 🧭 The mirror is the one writer that KNOWS the far wall exactly:
          // the traveler just departed through that door and captured its
          // wall before the swap tore the departure room down. This is how a
          // pairing whose INITIATE could not know the far side (free door,
          // unvisited room) becomes fully described after one walk-through.
          farWall: depWall,
          farLateral: depLateral,
          farYawDeg: depGeometry?.farYawDeg,
          // #67 D2: a berth's mirror (into the SHIP's own doc) stays
          // transient — detaching either side casts the whole connection off.
          transient: depTransient,
          // ⚓ …and a dock's mirror carries the dock's stamp.
          dockedAt: depDock.isDock ? depDock.dockedAt : undefined,
        });
        // ⚓ A dock has a half on BOTH doors: the arrival door wears the
        // mating half the connection brought (staged on the far side, or the
        // visiting ship's own), so it can UNDOCK and DOCK from this side too.
        if (needsPort) {
          // ⚓🚦 …numbered, like every new port of the station (unnumbered
          // while this room's gates are not known, above).
          writeDoorPolicy(arrivalDoorId, {
            ...readDoorPolicy(arrivalDoorId),
            adapter: true,
            ...(newGate !== null ? { gate: newGate } : {}),
          });
        }
      });
      console.log(
        `🪞 Mirror pairing written: ${arrivalDoorId} → departure room (${depRoomId}).`,
      );
    }
  } else if (depPaired) {
    console.warn(
      `🪞 Mirror SKIPPED: no resolvable address for departure room ${depRoomId} — the return direction will refuse until one side pairs manually.`,
    );
  }
}

/**
 * ACCESS-app pass acceptance (#52). Dev-phase ruling: using a pass
 * IMMEDIATELY TRANSPORTS the player — the same curtain-covered swap as the
 * adapter transit but with no door walk on either side: on arrival the
 * avatar is simply placed at the room's default spawn in MANUAL control (a
 * "beam-in"). On failure the original room is restored and the avatar stays
 * exactly where it was. `toRoomView`: a player looking at the station from
 * outside sees the room on arrival (lookIntoRoom).
 * 🧬 From the day on that a clone takes anything, only the player goes: what
 * they carry stays in the room that they leave (leftBehind.ts).
 * FUTURE (map slice): once the map table carries room pins, a used pass will
 * instead drop a pin at the room's location on the map with the access
 * permission attached — travel then goes through the map/doors, and this
 * instant beam retires with the dev phase.
 */
async function accessBeamTransport(
  seedString: string,
  toRoomView = false,
): Promise<RoomSwapResult> {
  const from = activeBootstrap?.roomId;
  const name = from ? roomNameNow(from) : "";
  const left: { stayed?: Stayed } = {};
  const result = await performRoomSwap(seedString, {
    beforeLeave: async (to) => {
      if (!clonesCost() || !from || to === from) return;
      left.stayed = await leaveThings({ find: spotForThings, around: world.around, official: isOfficialRoom(from) });
    },
    arrive: () => {
      if (toRoomView) lookIntoRoom();
      world.completeAccessBeamIn();
    },
    fail: () => {
      /* the avatar never left the origin room — nothing to restage */
    },
  });
  if (left.stayed) {
    if (result === "ok") tellStayed(left.stayed, name);
    else toTakeAgain = left.stayed;
  }
  return result;
}

/** A free spot beside the player for what they had with them. */
const spotForThings = (item: FurnitureItem): SpawnSpot | null => (item.kind === "cargo-crate" || item.kind === "gas-can" ? spotFacingPlayer : findSpawnSpot)(world, item);

/** What they put down for a trip that came to nothing. They get it back once the room
 *  that they are in again is here (tendBuilds). */
let toTakeAgain: Stayed | null = null;
function tendTripOver(): void {
  const things = toTakeAgain;
  toTakeAgain = null;
  if (things && things.room === activeBootstrap?.roomId) void takeAgain(things, world.around);
}

/**
 * Wire the adapter-transit choreography once the world's docking system
 * exists (called right after startMorph builds the platform): the swap
 * driver on the World, and the module-minting callback on the docking pane
 * (docking.ts never imports main.ts — existing callback-wiring pattern).
 */
function wireAdapterTransit(): void {
  world.peopleToName = peopleToName;
  world.isPlayerHere = isPlayerHere;
  // 🎬 A new player's clone is still in the film of its making: no turn yet.
  world.vatTurn = () => (arrival?.holdsVat() ? null : vatPlaceHere()?.ask());
  world.onVatStep = onVatStep;
  world.vatGuests = vatGuests;
  world.onAdapterTransit = (seed, departureDoorId) => {
    dropVatLook();
    void transitTo(seed, departureDoorId);
  };
  // Review fix F4: expose the transit latch so a door click during an
  // in-flight swap falls through to the normal peek round-trip instead of
  // spawning a vestibule whose transit would silently early-return.
  world.isTransitBusy = () => transitInProgress;
  // 🗺️✏️ #192: the holotable's BEAM INTO another module of the station is
  // the ACCESS beam, with a pass this install holds; its word goes on a hint,
  // as the ACCESS app's feedback line is out of sight at the table. It is a
  // manual choice like ACCESS's ENTER/JUMP, made at the click: a pasted pass
  // still warming is dropped then, before the table's step-back, where its
  // READY could otherwise carry you off first (beamAfterStepBack).
  world.roomPassFor = (roomId) => heldPassFor(roomId);
  world.onBeamInto = (seed, afterStepBack) =>
    beamAfterStepBack(seed, {
      cancelPending: () => {
        roomWait.clear();
      },
      afterStepBack,
      enter: (s) => {
        const to = decodeBootstrapInput(s)?.roomId;
        if (to && tripIsPlanned(to)) planTrip(to, s);
        else void enterRoomFromPass(s, (msg) => showHint(msg, 4000));
      },
    });
  const provisionModuleSeed = async (
    templateId = "empty",
    parentDoorId?: string,
    placement?: {
      wall: DoorWall;
      lateral: number;
      dims?: RoomDims;
      doorId?: string;
      port?: boolean;
      parts?: ConnectorSegment[];
    },
  ): Promise<string | null> => {
    // 🔏 Its id is worked out from the key of who makes it (roomDeed.ts): the
    // module is theirs before anybody has been in it, and nobody else's.
    const roomKey = generateRoomKeyB64();
    const roomId = madeRoomId(getIdentityPub(), roomSalt(roomKey));
    const minted = await mintBootstrapLink(undefined, roomId, roomKey);
    if (!minted.link) return null;
    mintedRoomIds.add(roomId);
    // 🛰️🚪 A module added from a BERTH is born with exactly ONE door — its way
    // back to this room — centred on a wall that carries the octagon
    // cross-section. A new module is never wider than it is long, so those are
    // west and east (hullSection.narrowAxisFor returns 'x': the barrel's flat
    // END CAPS are north/south); the module's hull is built from its OWN
    // half-extents, so that holds whichever wall of ours it was added from. `west` is the pick:
    // it is an octagon wall and it maps to the same physical wall under every
    // door layout. Which room it LEADS BACK to is the pairing's job, not the
    // compass — so a fixed wall is right for all four parent berths.
    // Minted with no berth (dev menu / standalone station) ⇒ no birthWall, and
    // the room keeps the normal 4-door default: it has nothing to lead back to.
    // 🧭 The owner picks the birth door's wall + lateral in the pane's
    // placement editor; 'west' centred is only the default. A module minted
    // with no parent berth has nothing to lead back to and is born doorless.
    const birthWall: DoorWall | undefined = parentDoorId
      ? (placement?.wall ?? "x-")
      : undefined;
    // 🏗️ Remember the chosen room template so this module is born from it on
    // first claim (see the claimRoomDefaults seed path).
    const born: MintedModule = {
      templateId,
      birthWall,
      birthLateral: placement?.lateral ?? 0,
      dims: placement?.dims,
      birthDoorId: placement?.doorId,
      birthPort: birthWall !== undefined && placement?.port === true,
      parts: placement?.parts,
      pub: getIdentityPub(),
    };
    mintedRoomTemplates.set(roomId, born);
    // #62 P4: the ledger keeps every minted seed (building 9 rooms needs more
    // than a clipboard that holds one) and powers auto-accept.
    addToLedger(roomId, minted.link);
    if (birthWall) {
      keepMint(roomId, born); // it may be days until it is built and entered
      // 🏘️ …on whichever computer the player is at by then.
      listModule({ ...moduleBuilding(roomId, born), ...moduleWay(roomId) });
    }
    return minted.link;
  };
  world.dockingSystem?.onProvisionModule(provisionModuleSeed);
  // 🏗️ A build that could not be started: its module is never entered.
  world.dockingSystem?.onForgetModule((roomId) => {
    forgetMinted(roomId);
    removeFromLedger(roomId);
    giveUpModule(roomId);
  });
  // 🔧 One that came apart, whether the list on this computer had it or not.
  world.dockingSystem?.onTakenApart((roomId) => {
    giveUpModule(roomId);
    removePass(roomId); // …made on another computer of theirs, it had one
  });
  // ⚓ #163: DOCK / UNDOCK tell the far room (farDoorWrite.ts) — its own
  // background session on the local node, like a pass prefetch.
  const farWriteDeps = {
    decode: decodeBootstrapInput,
    resolve: resolveBridgeBootstrap,
    // Our home and every module we minted live on this machine's node: its
    // replica is the room's own copy. Any other room has a host elsewhere.
    hostedHere: roomHostedHere,
    // A dock between two doors of the room we stand in: the bound doc.
    activeRoomDoc: (roomId: string) =>
      roomId === activeBootstrap?.roomId && yjsSync ? yjsSync.doc : null,
  };
  initFarDoorWrite(farWriteDeps);
  // 🚏📋 A6: the ferry's publishes to its stops' boards ride the same seams.
  // 🛰️ A board in the room we stand in waits for the room's shared state.
  initDeparturesWrite({
    ...farWriteDeps,
    activeRoomReady: (roomId: string) =>
      roomId === activeBootstrap?.roomId && roomStateArrivedNow(),
  });
  // 🚏🤖 …and so do the gate keeper's sessions to ferries.
  roomSessionDeps = farWriteDeps;
  world.dockingSystem?.onFarDockWrite(farDockWrite);
  world.dockingSystem?.setHose(hose);
  // 🛂 …and a gate BY PERMISSION that turns the door panel's DOCK away is
  // asked for over the line to its room (docking.ts askForBerth). A gate of
  // this captain's own clears the ship as it is asked.
  world.dockingSystem?.onGateAsk(({ doorId, ship, ...room }) =>
    askOverLine(gateLink, room, doorId, ship),
  );
  // 🚏🛟 A5 "Rights": a running route lets a rider's keeper dock and undock
  // the route's own port toward the current stop, at the timetable's moments.
  world.dockingSystem?.onRouteDockRight((doorId, op, farRoomId) =>
    routeKeeper.mayOperate(doorId, op, farRoomId),
  );
  // #62 P4: auto-accept decider — a pairing may complete without a far-side
  // human only for rooms THIS client minted (the ledger / this session's
  // mints) or its own current room, and only while the DEV toggle is on.
  // Vestibule-findings fix: connection changes (request / approve / assembly)
  // are limited to the room's OWNER — the same gate the room-name editor and
  // edit mode use. 🔒 #141: legacy 'Local-Clone' rooms are NO LONGER editable
  // by everyone — that S2 convention was the wildcard, and it is gone.
  world.dockingSystem?.onOwnerCheck(() => {
    const ownerVal =
      (yjsSync?.doc.getMap("roomInfo").get("owner") as string | undefined) ??
      "";
    return ownsOrMay(ownerVal, "build");
  });
  // 🖥 The helm's own DOCK / UNDOCK pass for whoever the helm lets fly (a
  // flight computer's PIN pilot too); building stays the owner's.
  world.dockingSystem?.onHelmPilotCheck(isLocalHelmPilot);
  world.dockingSystem?.onAutoAcceptCheck((address) => {
    if (!autoAcceptEnabled()) return false;
    try {
      const boot = decodeBootstrapInput(address);
      const rid = boot?.roomId;
      if (!rid) return false;
      return (
        ledgerHasRoom(rid) ||
        mintedRoomIds.has(rid) ||
        rid === activeBootstrap?.roomId
      );
    } catch {
      return false;
    }
  });
  // DEV1 dev-menu hook: the MODULES row self-enables when this handle exists.
  (window as any).__ssfProvisionModule = provisionModuleSeed;

  // 🛰️ #79 P3 DEV: provision a FRESH standalone room (NOT docked to the current
  // one) and beam into it as its OWNER — so it can be authored + hosted as a new
  // shared station. Mints like a module (claimed on first entry, seeded empty),
  // then beam-swaps in via the #52 ACCESS choreography. Returns true on arrival.
  const provisionAndEnterStation = async (): Promise<boolean> => {
    const link = await provisionModuleSeed("empty");
    if (!link) return false;
    const result = await performRoomSwap(link, {
      arrive: () => world.completeAccessBeamIn(),
      fail: () => {
        /* the avatar never left the origin room — nothing to restage */
      },
    });
    return result === "ok";
  };
  (window as unknown as {
    __ssfProvisionStation?: () => Promise<boolean>;
  }).__ssfProvisionStation = provisionAndEnterStation;
}

// ── Player identity in the room doc (issue #20 S2) ───────────────────────────

/** Shape of a `players` map entry. Plain JSON — no Y types nested inside. */
interface PlayerEntry {
  name: string;
  joinedAt: number;
  outfitId: string;
  /** Keyed-identity Slice 1 (additive): the player's Ed25519 public key
   *  (base64url) and a self-signature over the name↔key binding. Lets a peer
   *  verify a display name is backed by a real key (verifyNameCert). The map
   *  is still KEYED by the legacy UUID (getPlayerId) — the pubkey-as-id
   *  migration is a later, dual-read slice. Optional so legacy entries stay
   *  valid. */
  keyB64?: string;
  keySig?: string;
  /** 🦊 The lane id this player's ticks carry in their current session, as
   *  their node told their page (peerLooks.ts): what lets the room's other
   *  pages dress that fox in `outfitId`. Absent until told, and from older
   *  games, whose foxes keep their hue tint. */
  lane?: string;
  /** 🦊 The fox's own look (foxLook.ts), once the player has chosen one:
   *  small numbers every reader cleans (`cleanLook`). */
  look?: FoxLook;
  /** 📞 On a phone call: the fox holds a phone to its ear (peerLooks.ts). */
  phone?: boolean;
  /** 🍅 What the fox is eating, while it does (snack.ts). */
  snack?: Eating;
  /** 🎟️ The tickets that they handed in these last minutes (ticketsHere.ts). */
  tickets?: HandedIn[];
  /** ✋ What the fox has in its arms (arms.ts). */
  arms?: Held;
  /** 🧵 The spool of yarn or roll of fabric in its paws, if it has nothing in its arms (spoolHere.ts). */
  yarn?: MadeKind;
  /** 📖 It is reading that, a book (readingHere.ts). */
  reads?: true;
  /** 🧱 Or metal for a machine (blocksHere.ts), as every game is told of it (machining.ts). */
  blocks?: number | Stock;
  /** 🧑‍🏭 The parts for a module that they have with them outside, and which one they fit (handFitting.ts). */
  fits?: FitSaid;
  /** 🎒 What there is to see of its backpack (backpack.ts). */
  pack?: PackLook;
  /** 🧵 What it wears (garment.ts). */
  wears?: Garment;
  /** 👩‍🚀 The SUIT STAND in this room whose space suit it is in (suitsHere.ts). */
  suit?: string;
}

/** ✋ What the player picks up and sets down (armsUI.ts), once there is a room to do it in. */
let arms: ArmsUI | null = null;
/** 📖 The book that the player has in their paws, if any. */
let reading: ReadingBar | null = null;

/** 🎒 What there is to see of the player's pack: nothing while the clone vat has our fox, on
 *  the room's other pages either. */
const ownPack = (): PackLook | null => (world?.getPlayer().isShapeHeld() ? null : packLook(readPack()));

/** 🎒 That as text: our fox wears it, and our players entry tells those pages, whenever it
 *  changes. */
let packSeen = "";
function showOwnPack(): void {
  const look = ownPack();
  if ((look?.join() ?? "") === packSeen) return;
  packSeen = look?.join() ?? "";
  world.getPlayer().wearPack(look);
  updateLocalPlayerEntry();
}

/** 🧵 And what they have on (closetHere.ts), the same way. */
let clothesSeen: Garment | null = null;
function showOwnClothes(): void {
  const garment = world?.getPlayer().isShapeHeld() ? null : worn();
  if (garment === clothesSeen || JSON.stringify(garment) === JSON.stringify(clothesSeen)) return;
  clothesSeen = garment;
  world.getPlayer().wearClothes(garment);
  updateLocalPlayerEntry();
}

/** 👩‍🚀 And which space suit they are in (suitsHere.ts). */
let suitSeen: string | null = null;
function showOwnSuit(): void {
  const stand = world?.getPlayer().isShapeHeld() ? null : suitOn();
  if (stand === suitSeen) return;
  suitSeen = stand;
  world.getPlayer().wearSuit(stand === null ? null : suitAt(stand));
  showRadioOnSuits();
  updateLocalPlayerEntry();
}
/** 📻 And what the phone on its chest shows: the channel, and the light beside it. */
function showRadioOnSuits(): void {
  const view = getRadio()?.view();
  if (!view || !world) return;
  world.getPlayer().showRadio(chestOf(view));
  world.refreshPeerLooks();
}
/** That of somebody else: green if they are on the same channel as the player. (Whoever says that a key is theirs is taken at their word: it is
 *  only a light.) */
function radioOf(pub: string | undefined): ChestRadio | undefined {
  const [view, them] = [getRadio()?.view(), pub === undefined ? undefined : getRadio()?.view().people.find((one) => one.pub === pub)];
  return view && them ? { channel: them.channel, light: view.isOn && them.channel === view.channel ? "linked" : "alone" } : undefined;
}
/** Who of the others here is in a suit, by its stand: the lane of their ticks, and what they are called. */
function othersInSuits(): Map<string, { lane: string; name: string }> {
  const found = new Map<string, { lane: string; name: string }>();
  for (const raw of (yjsSync?.doc.getMap("players").values() ?? []) as Iterable<Partial<PlayerEntry> | undefined>) {
    const suit = raw?.lane && raw.lane !== myTickLane && world?.isPeerAround(`peer-${raw.lane}`) ? peerDress.get(raw.lane)?.suit : undefined;
    const had = suit === undefined ? undefined : found.get(suit);
    if (suit !== undefined && (!had || raw!.lane! < had.lane)) found.set(suit, { lane: raw!.lane!, name: String(raw!.name || "Somebody").slice(0, PLAYER_NAME_MAX_LENGTH) });
  }
  return found;
}
/** 🚪 Who of the others here has no whole suit on, by name. (Several may sit behind one name, and one that says nothing about itself has none.) */
setSuitless(() => namesOf((lane) => {
  const suit = peerDress.get(lane)?.suit;
  return !suit || missingOf(suitAt(suit)).length > 0;
}));
/** 📺 …and who of them is outside, for the screens of the hatch. */
setOutside(() => namesOf((lane) => world?.isPeerOutside(`peer-${lane}`) === true));
function namesOf(are: (lane: string) => boolean): string[] {
  const names = new Set<string>();
  for (const raw of (yjsSync?.doc.getMap("players").values() ?? []) as Iterable<Partial<PlayerEntry> | undefined>) {
    if (!raw?.lane || raw.lane === myTickLane || !world?.isPeerAround(`peer-${raw.lane}`) || !are(raw.lane)) continue;
    names.add(String(raw.name || "Somebody").slice(0, PLAYER_NAME_MAX_LENGTH));
  }
  return [...names];
}
/** Once a second: is it still theirs? */
function tendOwnSuit(): void {
  const others = suitOn() ? new Map([...othersInSuits()].map(([stand, { lane }]) => [stand, lane])) : new Map<string, string>();
  if (tendSuit(myTickLane, others)) tellNews([{ says: "👩‍🚀 Somebody else got into that space suit in the same moment, so you are out of it again." }]);
  showOwnSuit();
  // 🚪 The air comes back into an airlock for whoever has none with them.
  const bare = tendAirlock();
  if (bare?.length) tellNews([{ says: `🚪 The air comes back into this airlock: ${bare.map((name) => name || "you").join(", ")} ${bare.length === 1 && bare[0] ? "has" : "have"} no space suit on.` }]);
}

/** 🦊 Give our fox a look (foxLook.ts): drawn on our rig, saved on this
 *  computer and mirrored into our players entry for the room's other pages.
 *  The title's fox chooser calls it as the player enters (foxChooser.ts). */
function applyOwnLook(raw: unknown): FoxLook {
  const look = cleanLook(raw);
  saveLook(look);
  if (world) (world.getPlayer() as any).character.setLook(lookParts(look));
  updateLocalPlayerEntry();
  return look;
}

/** 🧑‍🚀 The phone's home screen: the player's name, and their key. */
function refreshIdentityRow(): void {
  const nameEl = document.getElementById("phone-player-name");
  if (nameEl) nameEl.textContent = getPlayerName();
  const keyEl = document.getElementById("phone-identity-key");
  if (keyEl) {
    keyEl.textContent = `🔑 ${getIdentityFingerprint()}`;
    keyEl.title = `Cryptographic identity (keyed-identity): ${getIdentityPub()}`;
  }
}

/**
 * Upsert OUR entry in the current room doc's `players` map. Keyed by the
 * per-install player id, so a leave→rejoin overwrites in place (no duplicate
 * entries) and `joinedAt` is preserved from the existing entry when present.
 * Safe to call any time (no-op offline); the name editor and the outfit
 * switcher both funnel through here so the doc always mirrors local state.
 */
/** 📞 On a phone call (callCard.ts): our fox holds a phone to its ear, and
 *  our players entry says so for the room's other pages. */
let onPhoneCall = false;

/** 🍅 What our fox is eating: our players entry says so for as long as it
 *  takes, and the room's other pages have it eat there too. */
let eating: { snack: Eating; until: number } | null = null;
function tellOfEating(kind: SnackKind): void {
  window.clearTimeout(eating?.until);
  eating = {
    snack: { kind, at: Date.now() },
    until: window.setTimeout(() => { eating = null; updateLocalPlayerEntry(); }, SNACK_S * 1000),
  };
  updateLocalPlayerEntry();
}

/** 🧑‍🏭 What the player has with them outside for a module that they build by hand (fitOutside.ts), as everybody in the room sees it. */
let fitting: FitSaid | null = null;
function tellOfFitting(said: FitSaid | null): void {
  if (JSON.stringify(said) === JSON.stringify(fitting)) return;
  fitting = said;
  updateLocalPlayerEntry();
}

function updateLocalPlayerEntry(): void {
  const sync = yjsSync;
  // (The id is still that of the player who leaves then, and the key is not.)
  if (!sync || takenOver()) return;
  const players = sync.doc.getMap("players");
  const id = getPlayerId();
  const prev = players.get(id) as Partial<PlayerEntry> | undefined;
  const name = getPlayerName();
  const savedLook = loadSavedLook();
  const held = arms?.shown();
  const tickets = handedIn();
  const pack = ownPack();
  const entry: PlayerEntry = {
    name,
    joinedAt: typeof prev?.joinedAt === "number" ? prev.joinedAt : Date.now(),
    outfitId: loadSavedOutfitId() ?? "default",
    // Self-signed name↔key cert (Slice 1): proves the identity key holder
    // claims this name. Re-signed on every upsert so a name edit re-certs.
    keyB64: getIdentityPub(),
    keySig: signNameCert(name),
    ...(myTickLane ? { lane: myTickLane } : {}),
    ...(savedLook ? { look: savedLook } : {}),
    ...(onPhoneCall ? { phone: true } : {}),
    ...(eating ? { snack: eating.snack } : {}),
    ...(tickets ? { tickets } : {}),
    ...(held ? { arms: held } : arms?.yarn ? { yarn: arms.yarn, ...(arms.reads ? { reads: true as const } : {}) } : arms?.blocks ? { blocks: stockSaid(arms.blocks) } : {}),
    ...(fitting ? { fits: fitting } : {}),
    ...(pack ? { pack } : {}),
    ...(clothesSeen ? { wears: clothesSeen } : {}),
    ...(suitSeen ? { suit: suitSeen } : {}),
  };
  sync.doc.transact(() => {
    players.set(id, entry);
  });
}

/**
 * Resolve a `roomInfo.owner` value to a display label. Owners are player ids
 * as of S2 — resolve the NAME through the players map when the entry exists.
 * Legacy docs store the literal 'Local-Clone' (shown as-is); an id with no
 * players entry yet renders shortened rather than as a full UUID.
 */
function resolveOwnerLabel(owner: string): string {
  const entry = yjsSync?.doc.getMap("players").get(owner) as
    | Partial<PlayerEntry>
    | undefined;
  if (entry && typeof entry.name === "string" && entry.name) {
    return entry.name;
  }
  return owner.length > 16 ? `${owner.slice(0, 8)}…` : owner;
}

/** True when WE hold owner authority here: owner is our player id, or the id
 *  this same player had on another computer (🔑 #79: a backup brings the key
 *  along and not the id) — or when the module is lent to a COMPANY whose
 *  managers let us do this there (companyBook.ts RIGHTS, companyBooks.ts).
 *
 *  📋 THE AUTHORITY SPLIT, and this docblock is the one place it is written
 *  out — `roomOwner.ts` points here rather than keeping its own copy, because
 *  two hand-maintained lists are two chances to describe a boundary that has
 *  moved.
 *
 *  The owner, or with the right BUILD:
 *    · room edit mode ......... setRoomEditPermission, and all that asks
 *      canEditRoom() (the shop's prices, the tables' settings, the stores'
 *      rules, the arcade cabinet's game: setArcadeHostPredicate)
 *    · docking + door policy .. dockingSystem.onOwnerCheck (the ships that ask
 *      for a gate too: tellOwnerOfAsks)
 *    · the room-NAME editor ... the roomInfo 'name' write
 *    · the room-cache `owned` flag (keeps a snapshot from being LRU-evicted)
 *  The owner, or with the right FLY:
 *    · the ship's helm ........ setHelmOwnerCheck (REFUEL / DEPART / arrival)
 *    · the station helm ....... setStationHelmCommanderCheck (trim burns — the
 *      same commander as the ship's helm)
 *      (🖥 both also pass a player holding the flight computer's PIN:
 *      isLocalHelmPilot; and setting that PIN takes the same right)
 *
 *  🔒 #142 — RAW DEED HOLDER ONLY, via `currentRoomDeedIsMine()`:
 *    · the deed hand-over          · the sole-croupier election
 *    · the room ACCESS MODE        · which company the module is lent to
 *    · 🔧 #192 taking a module apart (the start of the job and its end:
 *      a module off the station can't be put back) — setRoomDeedCheck
 *    · the arcade cabinet's EJECT, and sitting down over a held P1 seat
 *      (#193 — setArcadeEjectPredicate; the panel paints from it).
 *
 *  In a module that is a company's OWN (roomDeed.ts `corp`) that is whoever
 *  keeps it for them (companyBook.ts keeperOf). They can neither hand it over
 *  nor take it apart: only a sale that its shareholders voted for passes it on.
 *
 *  The reason for the split: a module that is lent stays its owner's. What a
 *  company lets somebody do there can be undone, or done anew, by the next one
 *  who may; what is on the last list can hand the room away or lock it out.
 *  (Until there were signed books, a company was a plain record that anybody
 *  in the room could write, with themselves in it. Nothing goes by that any
 *  more: ventures.ts.)
 *
 *  ✍️ Whoever changes something by one of these signs it, by themselves, and all
 *  games in the room put back what nobody signed who could (roomChanges.ts
 *  AREAS, which says what that is about so far, and what it takes: a new way
 *  to change one of those has to be open to the same people here and there).
 *
 *  🔒 #141: the legacy `owner === 'Local-Clone'` clause is GONE. It granted
 *  owner authority over a room to EVERY peer at once, across every gate in
 *  the list above, so one string made pre-S2 rooms writable by anyone who
 *  walked in. It was a deliberate S2 convention, not an oversight
 *  — which is why removing it is a BREAKING change and not a pure fix.
 *
 *  What breaks, said plainly: a room whose `roomInfo.owner` is the literal
 *  'Local-Clone' (or unset) now has NO ONE who passes this check, including
 *  the person who built it. Those rooms become read-only. There is no
 *  migration, because there is nothing to migrate FROM — the marker records
 *  the absence of an owner, so no owner can be recovered from the doc. A
 *  keyed room id (the ownership-root item on the critical path) is what gives
 *  these rooms a verifiable owner again; until then the refusal is stated in
 *  the UI rather than left to read as a bug.
 *
 *  🔏 A room with a signed deed (roomDeed.ts) has that verifiable owner: there
 *  the deed decides in both halves of the split, and `roomInfo.owner` says no
 *  more than what to call them. (Only such a room can be lent.)
 *
 *  The predicate itself lives in roomOwner.ts so it can be unit-tested — this
 *  is a thin wrapper that supplies the live getters. */
function ownsOrMay(owner: string, right: Right): boolean {
  return isRoomOwner(owner, {
    playerId: getPlayerId(),
    identityPub: getIdentityPub(),
    deedOwner: deedOwnerHere(),
    companyLetsMe: letHere(right),
    ownerHasMyKey: (id) => playerKey(id) === getIdentityPub(),
  });
}

/** 🔏 Whose the room the player is in is by its signed deed (roomDeedDoc.ts). */
function deedOwnerHere(): string | null | undefined {
  return yjsSync ? deedOwnerIn(yjsSync.doc, yjsSync.roomId) : undefined;
}

/** The identity key a player id signed in with, from this room's `players`
 *  map (peer-written: never look the legacy owner marker up, roomOwner.ts). */
function playerKey(id: string): string | undefined {
  return (yjsSync?.doc.getMap("players").get(id) as Partial<PlayerEntry> | undefined)?.keyB64;
}

/** The refusal text for an owner-gated action (roomOwner.ts), bound to this
 *  module's label resolver. */
function ownerGateRefusal(owner: string, action: string): string {
  const deed = deedOwnerHere() === null ? deedIn(yjsSync!.doc, yjsSync!.roomId) : undefined;
  const unread = deed === undefined ? undefined : !deed ? "missing" : deed.lacks ? "book" : "newer";
  return ownerGateRefusalText(owner, action, resolveOwnerLabel, unread);
}

/**
 * Render the 'CLONES SEEN' roster on the phone home screen from the current
 * doc's `players` map. Called from the per-join players observer and on
 * phone setup (offline placeholder). DOM built via textContent — names are
 * remote-controlled strings and must never hit innerHTML.
 *
 * 'SEEN', not 'IN ROOM': nothing ever REMOVES a players entry in S2 (no
 * leave hook, no liveness), so departed players stay listed until S3
 * presence lands heartbeat/lastSeen semantics.
 *
 * v1 scope note (S2): this list IS the visual surface for the players map.
 * Outfits on remote rigs come from the entry that claims the rig's lane
 * (peerLooks.ts); name tags over remote rigs are not drawn yet.
 */
function renderPhonePlayersList(): void {
  const countEl = document.getElementById("phone-players-count");
  const listEl = document.getElementById("phone-players-list");
  if (!countEl || !listEl) return;
  listEl.textContent = "";

  const sync = yjsSync;
  if (!sync) {
    countEl.textContent = "--";
    const offline = document.createElement("li");
    offline.className = "phone-players-empty";
    offline.textContent = "OFFLINE · no room link";
    listEl.appendChild(offline);
    return;
  }

  const players = sync.doc.getMap("players");
  const rows: Array<{ id: string; entry: Partial<PlayerEntry> }> = [];
  players.forEach((value, key) => {
    if (value && typeof value === "object") {
      rows.push({ id: key, entry: value as Partial<PlayerEntry> });
    }
  });
  rows.sort((a, b) => (a.entry.joinedAt ?? 0) - (b.entry.joinedAt ?? 0));

  countEl.textContent = String(rows.length);
  const myId = getPlayerId();
  for (const { id, entry } of rows) {
    const li = document.createElement("li");
    li.className = "phone-players-row";
    const nameSpan = document.createElement("span");
    nameSpan.className = "phone-players-name";
    nameSpan.textContent =
      (entry.name || "Unknown-Clone") + (id === myId ? " (you)" : "");
    const sinceSpan = document.createElement("span");
    sinceSpan.className = "phone-players-since";
    sinceSpan.textContent =
      typeof entry.joinedAt === "number"
        ? new Date(entry.joinedAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })
        : "--:--";
    li.appendChild(nameSpan);
    li.appendChild(sinceSpan);

    // 👥 Friend-from-roster: a keyed entry (identity pub + name↔key self-cert)
    // unlocks one-tap friending straight from CLONES SEEN — verified on click by
    // addContactFromRoomEntry to the same standard as a card import. Legacy
    // keyless entries get no button (nothing verifiable to add). The contacts
    // subscriber re-renders this list, so a successful add swaps the button for
    // the ★ FRIEND badge (and the room list recategorizes into Friends' Rooms).
    if (
      id !== myId &&
      typeof entry.keyB64 === "string" &&
      entry.keyB64 &&
      typeof entry.keySig === "string" &&
      entry.keySig
    ) {
      const pub = entry.keyB64;
      const keySig = entry.keySig;
      const entryName = entry.name || "Unknown-Clone";
      const existing = getContact(pub);
      if (existing?.friend) {
        const badge = document.createElement("span");
        badge.className = "phone-players-friend-badge";
        badge.textContent = "★ FRIEND";
        badge.title = `Friend · key ${contactFingerprint(pub)}`;
        li.appendChild(badge);
      } else {
        const btn = document.createElement("button");
        btn.className = "phone-players-friend-btn";
        btn.textContent = existing ? "★ BEFRIEND" : "+ FRIEND";
        btn.title = existing
          ? `Promote this contact to a friend · key ${contactFingerprint(pub)}`
          : `Add to Contacts as a friend · key ${contactFingerprint(pub)}`;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const res = addContactFromRoomEntry(pub, entryName, keySig, {
            friend: true,
          });
          if (res.ok) {
            logToPhoneSystem(
              `⭐ ${entryName} added to your friends (key ${contactFingerprint(pub)}).`,
            );
            // contacts notify() re-renders this list → badge replaces button.
          } else {
            btn.textContent = "✗ UNVERIFIED";
            btn.disabled = true;
            btn.title = res.error;
          }
        });
        li.appendChild(btn);
      }
    }
    listEl.appendChild(li);
  }
}

// ── 🗺️ Station atlas harvest (#62 P5 findings) ───────────────────────────────
// Every joined room contributes its identity + door records to the local
// atlas — the exterior view's whole-station render and click-to-connect feed
// from it. Called at the T0 seam and on every doors-doc change.

/**
 * 🧭 F5 (redo review): harvest reads each door's LIVE POSE, and the
 * subscribeDoors listener fires inside bindDoorsDoc's bind-time notify — a
 * moment when activeBootstrap already names the NEW room but the doorLayout /
 * floorPlan docs still hold the DEPARTURE room's state. Harvesting there
 * gossips the new room's doors at the old room's walls. The T0 seam arms this
 * flag only after every doc is bound (right before its own explicit harvest),
 * and disarms it when a join begins.
 */
let atlasHarvestArmed = false;
export function setAtlasHarvestArmed(on: boolean): void {
  atlasHarvestArmed = on;
  if (on) return;
  gatesReadIn = null;
  powerTold = "";
  setGridHere(null);
  leaveAir();
  setWaterBeside([]);
}
/** ⚓🚦 The room whose gates this visit has read (its harvest, once the
 *  room's state landed): until then the planet summary does not take the
 *  atlas's copy of them, which may be an earlier visit's, as news. */
let gatesReadIn: string | null = null;
/** 🔭 The size and cupola walls the floor-plan listener last harvested. */
let atlasShapeHarvested = "";

function harvestStationAtlas(): void {
  if (!atlasHarvestArmed) return;
  const roomId = activeBootstrap?.roomId;
  if (!roomId) return;
  // 🛰️ Never harvest an UNSYNCED replica. Before the host's state lands the
  // doc is empty, and recording that as first-hand — "Module", no doors, a
  // fresh local stamp — erased what the atlas already knew about this room (a
  // bundled default station, or gossip) and published the placeholder into
  // the room doc (review of #156). The join schedules a harvest for when the
  // state arrives; door changes after that harvest as before. A room whose
  // host never answers is simply not harvested this visit — the exterior draws
  // the module we stand in from its live geometry, not from the atlas.
  const sync = yjsSync;
  if (!sync || !initialRoomStateReady(sync)) return;
  const name =
    (yjsSync?.doc.getMap("roomInfo").get("name") as string | undefined) ||
    "Module";
  const seed =
    passSeed(roomId) ?? moduleLedger().find((e) => e.roomId === roomId)?.seed;
  // The room's own doors first (each read past the snapshot's cap), then
  // the rest: a flood written ahead of a gangway never pushes it past the
  // atlas's door bound, which would leave the module a station of its own.
  const doors = [...readAllDoorsWithPhysical().entries()]
    .flatMap(([doorId, r]) => {
      if (!r.paired || !r.connectedRoomAddress) return [];
      // 🧭 The door's LIVE physical pose rides into the atlas — its wall and
      // its along-wall centre. This is what lets a peer who has never stood in
      // this room compose the station graph through it: an atlas hop used to
      // pose a neighbour room's door from the CURRENT room's record snapshot,
      // which is only right by coincidence. The harvest-armed gate guarantees
      // the pose snapshot and the doors map describe the SAME room here (F5);
      // a cardinal id can still pose from its name if the snapshot misses.
      const pose = physicalDoorPoseOrNull(doorId);
      return [{
        doorId,
        targetSeed: r.connectedRoomAddress,
        segments: r.segments,
        farDoor: r.farDoor,
        farWall: r.farWall,
        farLateral: r.farLateral,
        farDims: r.farDims,
        farYawDeg: r.farYawDeg,
        // ⚓ A visiting ship's berth: drawn from space, never station structure.
        // This room's own live record is the truth, and doorsDoc keeps the
        // flag only when true, so an absent one here is a KNOWN non-berth:
        // publishing false is what clears a stale marker from a door re-paired
        // as structure. A dock chain counts as a berth either way
        // (harvestIntoAtlas).
        transient: r.transient === true,
        ...(pose
          ? {
              wall: pose.wall,
              lateral: pose.wall === "y-" || pose.wall === "y+" ? pose.x : pose.z,
            }
          : {}),
      }];
    });
  // ⚓🚦 A port fitted before gates existed, or while the room's gates were
  // not known (mayNumberNewPort), has no number: the owner numbers it here,
  // once. Until then (anyone else here) the room's gates are not known, and
  // the harvest says so (null): an older list, even one of none, would hide
  // that port as a legacy berth.
  // The station's other rooms whose gates are not known are read as holding
  // no numbers (they hold none, apart from ports a flood hides), not waited
  // for: two rooms that each have a port with no number, as rooms with ports
  // fitted before gates do, would wait on each other for good.
  const unnumbered = readUnnumberedPorts();
  if (unnumbered.length > 0 && isLocalHelmCommander() && yjsSync) {
    // One transaction: the policy observer (which harvests again) runs only
    // once every port has its number, so none is numbered twice.
    yjsSync.doc.transact(() => {
      for (const doorId of unnumbered) {
        if (readDoorPolicy(doorId).gate !== undefined) continue;
        // Only from a gate read that sees every port: past a flood, a number
        // might be a hidden port's.
        const inUse = readGatesInUse();
        const gate = inUse.complete ? freeGateNumberHere(roomId, inUse.gates) : null;
        if (gate === null) break;
        writeDoorPolicy(doorId, { ...readDoorPolicy(doorId), gate });
      }
    });
  }
  // ⚓🚦 Every dock port's gate, free or docked, for boards and arrivals;
  // not known (null) while a port is unnumbered, or when a flood cut the
  // port scan short: a list missing a port would drop its gate.
  const gates = readDockGatesIfComplete();
  // 🗺️ #192: the module's owner, for the holotable's station atlas — with
  // the name they go by here and their identity key (which still names them
  // back on a fresh player id, as the deed check reads it) when their
  // players entry has synced.
  // The legacy marker names no verifiable owner: it is not carried, nor
  // ever looked up in the players map (#141).
  // roomInfo is peer-written: anything but a string names no owner.
  const ownerValue: unknown = sync.doc.getMap("roomInfo").get("owner");
  const rawOwner = typeof ownerValue === "string" ? ownerValue : "";
  const ownerId = legacyOwnerMarker(rawOwner) ? "" : rawOwner;
  const ownerEntry = ownerId
    ? (sync.doc.getMap("players").get(ownerId) as Partial<PlayerEntry> | undefined)
    : undefined;
  const ownerName = typeof ownerEntry?.name === "string" && ownerEntry.name ? ownerEntry.name : undefined;
  const ownerKey = plainOwnerKey(sync.doc);
  // 🔏 Where its deed says otherwise, somebody wrote over that line, and it is
  // put right in a moment: until then the atlas keeps the owner it has.
  const deedOwner = deedOwnerIn(sync.doc, roomId);
  const overwritten = deedOwner !== undefined && deedOwner !== ownerKey;
  harvestIntoAtlas({
    roomId, name, seed, dims: readRoomDims(), cupola: endCupolaWalls(), tanks: readHullTanks(), panels: readHullPanels(),
    builds: buildNewsHere(), power: powerNewsHere(playersSaidHere(roomId)), rocks: parkedAmongRocks(sync.doc), doors, hoses: hoseNewsIn(sync.doc, roomId),
    ...(gates ?? { gates: null }),
    // null: this synced room has no verifiable owner (clears a stale one),
    // and neither has one whose id the atlas can't carry (cleanAtlasOwner
    // refuses it): left out, the owner would read as unread, keeping a
    // former owner for the card and for taking the module apart.
    ...(overwritten ? {} : { owner: ownerId ? cleanAtlasOwner({ id: ownerId, name: ownerName, key: ownerKey }) ?? null : null }),
  });
  // Before the push below, whose write publishes the planet summary again.
  gatesReadIn = roomId;
  // 🛰️ Every harvest also publishes what we now know into the room doc's
  // shared atlas (geometry + names; seed rules live in stationAtlas.ts).
  pushAtlasToDoc();
}

// ── 🏦 BANK app (#20, de-stubbed with #68) ───────────────────────────────────
// Your ACCOUNT (identity card), RECEIVE (where coins are sent to your station
// node's wallet on its Chia network: its address with COPY and a QR code,
// and the balance the node reads), your PORTFOLIO (venture stakes), and the Registry status. The
// address comes from the node's loopback fingerprint, only while it has a
// wallet loaded; the balance is the wallet half of the faucet dish's status
// answer, so the panel shows a number the node read and says when it has
// none, never a fake one.

/** COPY on RECEIVE shows COPIED for a moment after the clipboard took the
 *  address; a refused clipboard leaves the address selectable instead. */
let bankAddressCopied = false;

/** 🏦 The SSF wallet switch on RECEIVE (#335 stage 1, bankWallet.ts):
 *  CREATE armed and waiting for CONFIRM, a request to the node in flight, and
 *  the last request's failure. Opening the Bank disarms it and clears the
 *  failure; the node's own memory of the switch rides on its fingerprint. */
let bankWalletArmed = false;
let bankWalletTurning = false;
let bankWalletError: string | null = null;
/** When the switch last changed what it does (CREATE became CONFIRM, or a
 *  turn finished). A tap that lands within BANK_SETTLE_MS of that is the
 *  second half of a double-click or a held Enter, not a decision
 *  (bankBackup.ts `freshTap`, the rule SHOW and ⚠ CONFIRM keep too). */
let bankWalletChangedAt = 0;
/** What the switch did at the last render, so a change from any cause (a
 *  tap, a turn finishing, the node's own answer on a fingerprint round)
 *  starts the settle time: a tap aimed at the old action never lands on
 *  the new one. */
let bankWalletShownAct: string | null = null;
/** The origin the last fingerprint answered from: where the switch is sent.
 *  Empty until the node has answered once. */
let localNodeOrigin = "";
/** Whether the node answered the last fingerprint probe. The Bank shows the
 *  wallet, and sends the switch, only while it does: the fingerprint kept
 *  from before is a stopped node's, and so is its origin. */
let localNodeLive = false;

/** Ask the node to turn its SSF wallet on or off, then read its fingerprint
 *  again so the Bank shows what the node now holds, not what the page hoped. */
async function turnBankWallet(on: boolean): Promise<void> {
  if (bankWalletTurning) return;
  const before = localNodeLive ? localFingerprint : null;
  bankWalletTurning = true;
  bankWalletArmed = false;
  bankWalletError = null;
  renderBankApp();
  const turned = await turnSsfWallet(localNodeOrigin, on);
  bankWalletTurning = false;
  bankWalletError = turned.ok ? null : turned.error;
  await refreshLocalFingerprint();
  bankWalletChangedAt = performance.now();
  // 🏦 A wallet that just came on from 24 words nobody has written down yet
  // opens BACK UP, masked, with focus on SHOW: that also takes focus off the
  // switch, which now reads TURN OFF. SHOW keeps the fresh-tap rule, so the
  // CONFIRM's double-click or held Enter cannot reveal the words.
  const after = localNodeLive ? localFingerprint : null;
  // 🖥️ In the native mode the desktop app's backup window opens instead,
  // masked, with SHOW behind a fresh click of its own.
  const shell = hasNativeShell();
  const opens = turned.ok && on && bankViewOnScreen() && opensAfterTurnOn(before, after, bankBackupPage, shell);
  const native = opens && backupMode(after, shell) === "native";
  if (opens && !native) setBankBackup(openBackupPanel(bankBackup, after, performance.now(), shell));
  renderBankApp();
  if (opens && !native) document.getElementById(BACKUP_SHOW_ID)?.focus({ preventScroll: true });
  if (native) void openBankBackupWindow();
  // A wallet just turned on has a balance to read.
  if (turned.ok && on) requestBankBalance();
}

/** 🏦 BACK UP on RECEIVE (bankBackup.ts): the panel, and the 24 words while
 *  they show. The words live only in `bankBackup.words`, and leave it on
 *  HIDE, LATER, a save, five minutes, a fingerprint that no longer matches,
 *  and whenever the Bank is not on screen (`reconcileBackupUi`, run before
 *  every render, at every fingerprint round, on the phone's and the view's
 *  class changes and when the page is hidden). Opening the Bank resets it. */
let bankBackup: BankBackupUi = { ...BACKUP_IDLE };
/** Where this page runs (bankBackup.ts `backupPageKind`): the desktop app's
 *  own page backs up through the app's window, a loopback dev page the node
 *  lists may be shown the words, and elsewhere BACK UP says to open the app. */
const bankBackupPage = backupPageKind(window.location);
let bankBackupExpiryTimer = 0;
let bankBackupClipTimer = 0;

function bankViewOnScreen(): boolean {
  const view = document.getElementById("phone-app-bank");
  return Boolean(view && treasuryViewOnScreen(view));
}

/** Take the next backup state; true when it changed. Keeps the five-minute
 *  timer in step with the words on show. */
function setBankBackup(next: BankBackupUi): boolean {
  if (next === bankBackup) return false;
  bankBackup = next;
  scheduleBankBackupExpiry();
  return true;
}

/** A repaint when the shown words reach five minutes: the render's
 *  reconcile hides them. A timer that fires a little early tries again. */
function scheduleBankBackupExpiry(): void {
  window.clearTimeout(bankBackupExpiryTimer);
  bankBackupExpiryTimer = 0;
  const left = wordsExpireIn(bankBackup, performance.now());
  if (left === null) return;
  bankBackupExpiryTimer = window.setTimeout(() => {
    bankBackupExpiryTimer = 0;
    renderBankApp();
    if (!bankBackupExpiryTimer) scheduleBankBackupExpiry();
  }, left + 20);
}

/** COPY's clipboard is emptied CLIPBOARD_WIPE_MS after the copy. Best
 *  effort: a page without focus (or WebKit without a fresh gesture) may not
 *  write the clipboard, and then the notice says so. */
function scheduleBankClipboardWipe(): void {
  window.clearTimeout(bankBackupClipTimer);
  bankBackupClipTimer = 0;
  if (bankBackup.copy !== "held") return;
  const left = Math.max(0, bankBackup.copiedAt + CLIPBOARD_WIPE_MS - performance.now());
  bankBackupClipTimer = window.setTimeout(() => {
    bankBackupClipTimer = 0;
    if (clipboardWipeDue(bankBackup, performance.now())) wipeBankClipboard();
    else scheduleBankClipboardWipe();
  }, left + 20);
}

/** Empty the clipboard if COPY left the words on it; on every panel tap,
 *  when the Bank leaves the screen, and from the timer. A panel tap tries
 *  again after a timer's or a hidden page's wipe was refused: a tap is the
 *  fresh gesture, with focus, that the browser asks for. */
function wipeBankClipboard(onTap = false): void {
  if (!wipeWanted(bankBackup.copy, onTap)) return;
  window.clearTimeout(bankBackupClipTimer);
  bankBackupClipTimer = 0;
  const copiedAt = bankBackup.copiedAt;
  void wipeClipboard(bankBackup.copy, navigator.clipboard, onTap).then((copy) => {
    if (setBankBackup(afterWipe(bankBackup, copiedAt, copy))) renderBankApp();
  });
}

/** The Bank left the screen: the phone put away by any path, another view,
 *  or the page hidden. The words go, and so does a reveal still in flight. */
function bankBackupLeftScreen(): void {
  wipeBankClipboard();
  if (setBankBackup(reconcileBackupUi(bankBackup, localNodeLive ? localFingerprint : null, performance.now(), false, Date.now(), hasNativeShell()))) {
    renderBankApp();
  }
}

/** SHOW: ask the node for the words of the address the panel opened for.
 *  The answer lands only in the same panel opening, with the Bank on screen. */
async function revealBankBackup(): Promise<void> {
  const started = startReveal(bankBackup, performance.now());
  if (!started || !started.ui.address) return;
  setBankBackup(started.ui);
  renderBankApp();
  const r = await revealWords(localNodeLive ? localNodeOrigin : "", started.ui.address, localFingerprint?.chia_net);
  setBankBackup(applyReveal(bankBackup, started.ticket, r, bankViewOnScreen(), performance.now()));
  if (!r.ok && r.refresh) await refreshLocalFingerprint();
  renderBankApp();
}

/** ⚠ CONFIRM's start: the save goes out in the Bank's state, and the caller
 *  gets back only what it sends and what its answer is matched by. */
function beginBankSave(): { key: number; ticket: number | null } | null {
  const next = startSave(bankBackup);
  if (next === bankBackup || next.key === null) return null;
  setBankBackup(next);
  return { key: next.key, ticket: next.saveTicket };
}

/** ⚠ CONFIRM: tell the node the words are written down. The fingerprint is
 *  read again after a save, or whenever the answer says the wallet may have
 *  changed, so the Bank says what the node now holds. */
async function saveBankBackup(): Promise<void> {
  // Only the key and the ticket wait for the answer: the started state holds
  // the shown words, and a HIDE, LATER or expiry meanwhile must leave this
  // request with no reference to them.
  const started = beginBankSave();
  if (!started) return;
  renderBankApp();
  const r = await markWordsSaved(localNodeLive ? localNodeOrigin : "", started.key, localFingerprint?.chia_net);
  const landed = bankBackup.saving && bankBackup.saveTicket === started.ticket;
  setBankBackup(applySave(bankBackup, started.ticket, r, performance.now()));
  if (r.ok || r.refresh) await refreshLocalFingerprint();
  renderBankApp();
  // Saved: the panel is gone, so focus goes to the view itself.
  const view = document.getElementById("phone-app-bank");
  if (r.ok && landed && view && bankViewOnScreen() && (document.activeElement === document.body || view.contains(document.activeElement))) {
    view.focus({ preventScroll: true });
  }
}

/** COPY: the words onto the clipboard, with the wipe scheduled. */
async function copyBankBackup(): Promise<void> {
  if (!bankBackup.words) return;
  const gen = bankBackup.gen;
  const result = await copyWords(bankBackup.words, navigator.clipboard);
  setBankBackup(afterCopy(bankBackup, result, performance.now()));
  scheduleBankClipboardWipe();
  // The panel the COPY was tapped in went while the write was out (HIDE,
  // LATER, expiry, another SHOW, the phone put away): its words do not stay
  // on the clipboard either, whatever the screen shows now.
  if (!copyStays(bankBackup, gen, bankViewOnScreen())) wipeBankClipboard();
  renderBankApp();
}

/** 🖥️ OPEN BACKUP WINDOW (bankBackup.ts `runBackupWindow`): the desktop
 *  app shows the 24 words in a window of its own, and answers only how it
 *  closed; the page sends the node nothing about the words. One at a time:
 *  a tap while the window is out does nothing. Returns that answer, or null
 *  where it was not asked. */
async function openBankBackupWindow(): Promise<NativeBackupAnswer | null> {
  const answer = await runBackupWindow({
    get: () => bankBackup,
    set: (next) => {
      if (setBankBackup(next)) renderBankApp();
    },
    fingerprint: () => (localNodeLive ? localFingerprint : null),
    shell: hasNativeShell(),
    open: openBackup,
    refresh: refreshLocalFingerprint,
    now: () => performance.now(),
  });
  renderBankApp();
  // 🤝 The window has the last word on the words in what ACCESS says of LET
  // FRIENDS FIND ME too, opened from there, by the Bank's CREATE or by BACK UP:
  // it closed with them marked saved or not, or it would not open. A line that
  // ACCESS has written over since is left alone.
  if (findMeSaid && document.getElementById("access-feedback")?.textContent === findMeSaid.line) {
    sayOfFindMe(findMeSaid.anew(answer), findMeSaid.anew);
  }
  return answer;
}

/** ⛓️ A balance read that came due while the Bank was off screen, and waits
 *  for it to be back (requestBankBalance). */
let bankBalanceOwed = false;

/** Ask the node for a faucet status, whose wallet half is RECEIVE's balance.
 *  The reply lands in the dish's store, whose subscribers repaint the view;
 *  a request that cannot leave (no node, a failed stream) is filed there too,
 *  the way the dish files its own polls, so the screen says why instead of
 *  reading "reading the chain…" for good. Rooms without a dish have no poll
 *  of their own, so this runs on open and on REFRESH. The balance travels
 *  over the room's link to the node, so there is nothing to ask before a room
 *  is joined, and nothing while no wallet is loaded.
 *
 *  ⛓️ It asks only with the Bank on screen (statusAsksForBalance). A read
 *  that comes due while it is not (a wallet turned on whose answer landed
 *  after Tab put the phone away, or the window was minimised: turnBankWallet
 *  waits on the node twice before it gets here) is owed, and sent when the
 *  Bank is back on screen (the screen watch in renderBankApp), so the full
 *  nodes are never asked for a balance nobody can see. */
function requestBankBalance(): void {
  bankBalanceOwed = false;
  const roomId = activeBootstrap?.roomId;
  if (!roomId || !localFingerprint?.chia_address) return;
  // ⛓️ With Chia off the node reads no balance, and RECEIVE shows none.
  if (localFingerprint.chia_lane?.off) return;
  if (!statusAsksForBalance()) {
    bankBalanceOwed = true;
    return;
  }
  // ⛓️ The Bank asks for the wallet's coins by name: off a test network the
  // node reads them for no other status.
  const { seq, sent } = networkProvider.requestFaucet("status", undefined, true);
  sent.catch((e: unknown) => failFaucetRequest(roomId, "status", seq, e));
}

/** ⛓️ Does a faucet status sent now ask the node for the wallet's coins too?
 *  Only while RECEIVE's balance is on screen: the Bank is the phone's view
 *  AND the phone is out (bankViewOnScreen), AND the page itself is not
 *  hidden. Tab puts the phone away without taking `active` off the Bank's
 *  view, so the view's class alone would keep the dish's polls asking for a
 *  balance nobody can see; and a minimised window or a background tab keeps
 *  its timers, the dish's 60-second poll among them, so a phone left out on
 *  the Bank would keep asking for as long as the player is away. With the
 *  Bank off screen, and off a test network, those polls leave the wallet
 *  unread. */
function statusAsksForBalance(): boolean {
  return bankViewOnScreen() && document.visibilityState !== "hidden";
}

function renderBankApp(): void {
  const view = document.getElementById("phone-app-bank");
  if (!view) return;
  // Keyboard focus survives the innerHTML replacement (the TREASURY pattern):
  // Tab is the phone's toggle, not a tab stop, so a control destroyed under
  // the player by a balance landing or the COPIED timer would strand them on
  // body. Controls here carry stable ids; the view itself holds focus right
  // after opening.
  const active = document.activeElement as HTMLElement | null;
  const hadFocus = Boolean(active && view.contains(active));
  const focusedId = hadFocus && active !== view ? active!.id : "";
  // 🏦 BACK UP's words follow the screen and the node before anything is
  // drawn: a render of a Bank that is not on screen (a balance landing
  // behind a put-away phone) draws the grid masked, never the words.
  setBankBackup(reconcileBackupUi(bankBackup, localNodeLive ? localFingerprint : null, performance.now(), treasuryViewOnScreen(view), Date.now(), hasNativeShell()));
  // Same black-inheritance fix as the VENTURES app (portfolio/property rows).
  view.style.color = "#e8d5a3";
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const myPub = getIdentityPub();
  const header = (t: string) =>
    `<div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.6); margin-top:12px;">${t}</div>`;

  const there = companyHere()?.id;
  const rows = myCompanies().flatMap(({ id, name, shares }) => {
    const mine = shares.get(myPub);
    return mine
      ? [`<div style="display:flex; justify-content:space-between; gap:8px; margin-top:5px; font-size:10px;">
      <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🚀 ${esc(name)}${id === there ? ' <span style="color:rgba(212,168,75,0.4); font-size:9px;">· here</span>' : ""}</span>
      <span style="flex-shrink:0; color:#f0c060;">${mine} share${mine === 1 ? "" : "s"} <span style="color:rgba(212,168,75,0.5);">of 100</span></span>
    </div>`]
      : [];
  });

  view.innerHTML = `
    <div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.6);">ACCOUNT</div>
    <div style="border:1px solid rgba(212,168,75,0.2); border-radius:8px; padding:10px 12px; margin-top:5px;">
      <div style="font-size:12px; font-weight:800; color:#f0c060;">${esc(getPlayerName())}</div>
      <div style="font-size:9px; color:rgba(212,168,75,0.5); margin-top:3px;" title="Your account key — share it to receive shares">KEY ${esc(contactFingerprint(myPub))}</div>
      <div style="font-size:8.5px; color:rgba(212,168,75,0.35); margin-top:2px; word-break:break-all;">${esc(myPub)}</div>
    </div>
    ${header("RECEIVE")}
    ${(() => {
      // 🏦 Deposits: the node's receive address on its network as a QR code and as
      // text, the way the faucet dish shows the jar's and XOPTrader's wallet
      // page shows its Base address. The code carries the bare address (no URI
      // scheme: wallet apps read a bare address, schemes are parsed
      // inconsistently); the network warning is in the text beside it.
      //
      // Above it, the SSF wallet switch (bankWallet.ts): what the node holds,
      // and CREATE SSF WALLET → ⚠ CONFIRM to turn it on, or the switch that
      // keeps it on or off at the node's next start. One button with one id
      // whatever it says, so focus stays on it through CONFIRM and TURNING ON.
      const btnStyle = (lit: boolean) =>
        `flex-shrink:0; padding:6px 10px; background:rgba(212,168,75,${lit ? "0.25" : "0.10"}); border:1px solid rgba(212,168,75,0.35); border-radius:4px; color:#f0c060; font:800 9px 'Courier New', monospace; letter-spacing:1px; cursor:pointer;`;
      const liveFp = localNodeLive ? localFingerprint : null;
      const wv = bankWalletView(liveFp, { armed: bankWalletArmed, turning: bankWalletTurning, error: bankWalletError });
      const b = wv.button;
      if ((b?.act ?? null) !== bankWalletShownAct) {
        bankWalletShownAct = b?.act ?? null;
        bankWalletChangedAt = performance.now();
      }
      // ⛓️ The network line above the switch, amber on mainnet (real money).
      const networkHtml = wv.network
        ? `<div id="bank-network" style="font-size:9.5px; margin-top:5px; line-height:1.6; color:${wv.network.warn ? "#ffb300" : "rgba(212,168,75,0.6)"};${wv.network.warn ? " font-weight:800;" : ""}">${esc(wv.network.text)}</div>`
        : "";
      // 📖 Who pays for the Phone Book listing, where that is the lobby
      // dish and not this wallet: off a test network, and on one whose node
      // says so.
      const listingHtml = wv.listing
        ? `<div id="bank-listing-line" style="font-size:9px; margin-top:4px; line-height:1.6; color:rgba(212,168,75,0.6);">${esc(wv.listing)}</div>`
        : "";
      const switchHtml = `${networkHtml}${listingHtml}
        ${wv.text || b ? `<div style="display:flex; gap:8px; align-items:center; margin-top:5px;">
          <span style="flex:1; min-width:0; font-size:10px; color:rgba(212,168,75,${wv.showsAddress ? "0.7" : "0.5"}); line-height:1.6;">${esc(wv.text)}</span>
          ${b ? `<button type="button" id="${BANK_WALLET_BUTTON_ID}" data-act="${b.act}"${b.busy ? ' aria-disabled="true" aria-busy="true"' : ""} style="${btnStyle(false)}${b.danger ? " background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;" : ""}${b.busy ? " cursor:progress; opacity:0.7;" : ""}">${esc(b.label)}</button>` : ""}
        </div>` : ""}
        ${wv.warning ? `<div style="font-size:9px; color:#ffb300; margin-top:4px; line-height:1.6;">${esc(wv.warning)}</div>` : ""}
        ${wv.error ? `<div role="status" style="font-size:8.5px; color:#f0a060; margin-top:4px; line-height:1.6;">${esc(wv.error)}</div>` : ""}
        ${wv.notice ? `<div style="font-size:9px; color:rgba(255,179,0,0.85); margin-top:4px; line-height:1.6;">${esc(wv.notice)}</div>` : ""}`;
      // 🏦 BACK UP (bankBackup.ts), under the switch: the nag with BACK UP
      // above the QR, or the panel in place of the QR, the address and the
      // balance, or the done line. Every control keeps one id whatever it
      // says (SHOW/HIDE, I SAVED/⚠ CONFIRM/SAVING…), so focus stays on it;
      // a busy one is aria-disabled (it keeps focus), and I SAVED before a
      // reveal is really disabled, so ↑/↓ skips it. The words reach the
      // markup only through `backupGridHtml`, as text.
      const bv = bankBackupView(liveFp, bankBackup, bankBackupPage, hasNativeShell());
      const ctl = (id: string, label: string, o: { act?: string; busy?: boolean; danger?: boolean; disabled?: boolean; lit?: boolean } = {}) =>
        `<button type="button" id="${id}"${o.act ? ` data-act="${o.act}"` : ""}${o.busy ? ' aria-disabled="true" aria-busy="true"' : ""}${o.disabled ? " disabled" : ""} style="${btnStyle(Boolean(o.lit))}${o.danger ? " background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;" : ""}${o.busy ? " cursor:progress; opacity:0.7;" : ""}${o.disabled ? " cursor:default; opacity:0.4;" : ""}">${esc(label)}</button>`;
      const line = (text: string, color: string, status = false) =>
        `<div${status ? ' role="status"' : ""} style="font-size:9px; color:${color}; margin-top:4px; line-height:1.6;">${esc(text)}</div>`;
      let backupHtml = "";
      if (bv && !bv.panel) {
        // A `notice` view (no wallet to back up now) carries only the
        // clipboard's notice.
        // 🖥️ In the native mode OPEN BACKUP WINDOW stands where BACK UP
        // does: no grid, SHOW, COPY or CONFIRM here, and no word ever.
        backupHtml = `
        ${bv.line || bv.open || bv.window ? `<div style="display:flex; gap:8px; align-items:center; margin-top:6px;">
          <span style="flex:1; min-width:0; font-size:9px; color:${bv.state === "done" ? "rgba(212,168,75,0.5)" : "#ffb300"}; line-height:1.6;">${esc(bv.line ?? "")}</span>
          ${bv.open ? ctl(BACKUP_ID, "BACK UP") : ""}
          ${bv.window ? ctl(BACKUP_WINDOW_ID, bv.window.label, { busy: bv.window.busy }) : ""}
        </div>` : ""}
        ${bv.windowLine ? line(bv.windowLine, "rgba(212,168,75,0.7)", true) : ""}
        ${bv.elsewhere ? line(bv.elsewhere, "rgba(212,168,75,0.7)") : ""}
        ${bv.atRest.map((t) => line(t, "rgba(212,168,75,0.6)")).join("")}
        ${bv.copyNotice ? line(bv.copyNotice, "#f0a060", true) : ""}
        ${bv.error ? line(bv.error, "#f0a060", true) : ""}`;
      } else if (bv?.panel) {
        const p = bv.panel;
        backupHtml = `
        <div id="bank-backup-panel" style="border:1px solid rgba(255,179,0,0.35); border-radius:8px; padding:8px 10px; margin-top:6px;">
          <div style="font-size:10px; font-weight:800; letter-spacing:1px; color:#ffb300;">${esc(p.title)}</div>
          ${line(p.warning, "#ffb300")}
          ${backupGridHtml(p.words)}
          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">
            ${ctl(BACKUP_SHOW_ID, p.show.label, { act: p.show.act, busy: p.show.busy })}
            ${p.copy ? ctl(BACKUP_COPY_ID, "COPY", { lit: bankBackup.copy === "held" }) : ""}
            ${ctl(BACKUP_SAVED_ID, p.saved.label, { act: p.saved.act, busy: p.saved.busy, danger: p.saved.danger, disabled: p.saved.disabled })}
            ${ctl(BACKUP_LATER_ID, "LATER")}
          </div>
          ${p.armedWarning ? line(p.armedWarning, "#ff8a80") : ""}
          ${p.expired ? line(p.expired, "rgba(212,168,75,0.7)") : ""}
          ${p.keyLine ? line(p.keyLine, "rgba(212,168,75,0.7)") : ""}
          ${p.funding ? `${line(p.funding.text, "rgba(212,168,75,0.7)")}<code style="display:block; margin-top:2px; font-size:8.5px; color:#f0c060; word-break:break-all;">${esc(p.funding.address)}</code>` : ""}
          ${bv.copyNotice ? line(bv.copyNotice, "#f0a060", true) : ""}
          ${bv.error ? line(bv.error, "#f0a060", true) : ""}
        </div>`;
        // The panel stands in for the QR, the address and the balance.
        return `${switchHtml}${backupHtml}`;
      }
      const addr = liveFp?.chia_address;
      const net = liveFp?.chia_net;
      if (!addr || !net || !wv.showsAddress) return `${switchHtml}${backupHtml}`;
      const roomId = activeBootstrap?.roomId ?? null;
      // A status read on another network than the node's (a node restarted
      // on another chain, not yet re-read) is no balance of this address.
      const roomSt = roomId ? latestFaucetStatus(roomId) : null;
      const st = roomSt && roomSt.net?.id === net.id ? roomSt : null;
      const err = roomId ? latestWalletError(roomId) : null;
      const owned = st?.walletMojos ?? null;
      const spendable = st?.walletSpendableMojos ?? owned;
      const confirming = owned !== null && spendable !== null && spendable < owned ? owned - spendable : 0n;
      // The balance is read over the room's link to the node, so there is
      // none before a room is joined. A failed read is shown as such (the
      // store keeps the last error until newer wallet figures are filed: a
      // dish poll that left the wallet unread clears the dish's error, and
      // says nothing about the balance) and a balance kept from before it is
      // dated, not passed off as current.
      const balance = !roomId
        ? "shown once you are in a room (your node answers over the room's link)"
        : owned === null
          ? err ? "not read yet" : "reading the chain…"
          : `${formatMojos(owned, net.ticker)}${st?.walletPartial ? "+ (listing cut short; it holds more)" : ""}${confirming > 0n ? ` (${formatMojos(confirming, net.ticker)} still confirming)` : ""}${err ? " (as of the last successful read)" : ""}`;
      const note = receiveNote(net, liveFp?.chia_listing?.dish === true);
      return `${switchHtml}${backupHtml}
        <div style="display:flex; justify-content:center; margin-top:6px;">${qrSvg(addr, { module: 3, dark: "#040816", light: "#f0c060", label: `QR code of this node's ${net.name} address` })}</div>
        <div style="display:flex; gap:8px; align-items:center; margin-top:6px;">
          <code id="bank-address" style="flex:1; font-size:8.5px; color:#f0c060; word-break:break-all; user-select:all;">${esc(addr)}</code>
          <button type="button" id="bank-copy-address" aria-label="Copy the address" style="${btnStyle(bankAddressCopied)}">${bankAddressCopied ? "COPIED" : "COPY"}</button>
        </div>
        <div style="display:flex; gap:8px; align-items:center; margin-top:6px; font-size:10px;">
          <span style="flex:1; min-width:0;">Balance: <span style="color:#f0c060;">${balance}</span></span>
          ${roomId ? `<button type="button" id="bank-refresh-balance" aria-label="Read the balance again" style="${btnStyle(false)}">REFRESH</button>` : ""}
        </div>
        ${err ? `<div style="font-size:8.5px; color:#f0a060; margin-top:4px; line-height:1.6;">Your node's last answer: ${esc(err)}</div>` : ""}
        <div style="font-size:8.5px; color:rgba(212,168,75,0.5); margin-top:4px; line-height:1.6;">
          <span style="color:${net.test ? "#f0c060" : "#ffb300"}; font-weight:800;">${esc(note.lead)}</span> ${esc(note.text)}
        </div>`;
    })()}
    ${header("PORTFOLIO")}
    ${rows.length ? rows.join("") : '<div style="font-size:10px; color:rgba(212,168,75,0.4); margin-top:5px;">No shares yet — found a company (🚀 VENTURES), or ask somebody to give you some of theirs.</div>'}
    ${(() => {
      // 🎰 #69: chips are PER-CASINO records — and PHYSICAL (owner rule):
      // the BANK shows the chips themselves, never a total. Count them, or
      // walk to the room's CASHIER for the number.
      const chips = readChips(getPlayerId());
      return chips > 0
        ? `${header("CHIPS")}
        <div style="margin-top:5px; font-size:10px;">🎰 This room's casino</div>
        <div style="margin-top:4px;">${chipDotsHtml(chips)}</div>
        <div style="font-size:8.5px; color:rgba(212,168,75,0.35); margin-top:2px;">Count them — the CASHIER's screen shows the number and cashes out.</div>`
        : "";
    })()}
    ${header("PROPERTY")}
    ${
      myDeeds().length
        ? myDeeds()
            .map(
              (
                d,
              ) => `<div style="display:flex; justify-content:space-between; gap:8px; margin-top:5px; font-size:10px;">
          <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🏠 ${esc(d.name)}</span>
          <span style="flex-shrink:0; color:#f0c060; font-size:9px;">${lentTo(d.roomId) ? `🚀 ${esc(lentTo(d.roomId)!.name)}` : "DEED HELD"}</span>
        </div>`,
            )
            .join("")
        : '<div style="font-size:10px; color:rgba(212,168,75,0.4); margin-top:5px;">No deeds yet — modules you own list here (manage them in 🚀 VENTURES → REAL ESTATE).</div>'
    }
    ${header("THE REGISTRY")}
    <div style="font-size:9px; color:rgba(212,168,75,0.5); margin-top:4px; line-height:1.6;">
      ${esc(registryChiaLine((localNodeLive ? localFingerprint : null)?.chia_net, (localNodeLive ? localFingerprint : null)?.chia_lane))} On-Registry share trading appears here when
      the node's account service lands. Shares today are room records — same
      rules, no coins at risk.
    </div>
  `;
  view.querySelector<HTMLButtonElement>("#bank-copy-address")?.addEventListener("click", () => {
    // The address this render shows, so the text, the code and the clipboard
    // agree even if the fingerprint was refreshed under the open view.
    const addr = view.querySelector("#bank-address")?.textContent;
    if (!addr) return;
    navigator.clipboard?.writeText(addr).then(
      () => {
        bankAddressCopied = true;
        // 🏦 The address is on the clipboard now, over any words COPY left
        // there: nothing for BACK UP's wipe to empty any more.
        setBankBackup(afterAddressCopy(bankBackup));
        scheduleBankClipboardWipe();
        renderBankApp();
        window.setTimeout(() => {
          bankAddressCopied = false;
          renderBankApp();
        }, 1500);
      },
      () => {
        // Clipboard refused (permission, insecure context): the address is
        // selectable text above, so the player copies it by hand.
      },
    );
  });
  view.querySelector<HTMLButtonElement>("#bank-refresh-balance")?.addEventListener("click", () => requestBankBalance());
  view.querySelector<HTMLButtonElement>(`#${BANK_WALLET_BUTTON_ID}`)?.addEventListener("click", (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    if (btn.getAttribute("aria-disabled") === "true") return;
    const act = btn.dataset.act;
    // CONFIRM, TURN OFF and KEEP IT ON take a fresh tap: the same button
    // stands where CREATE was, so a double-click or a held Enter would
    // otherwise confirm, or undo, what the player has not read.
    if (act !== "arm" && !freshTap((e as MouseEvent).detail, performance.now(), bankWalletChangedAt)) return;
    if (act === "arm") {
      bankWalletArmed = true;
      bankWalletError = null;
      bankWalletChangedAt = performance.now();
      renderBankApp();
    } else if (act === "confirm" || act === "keep") {
      void turnBankWallet(true);
    } else if (act === "off") {
      void turnBankWallet(false);
    }
  });
  // 🏦 BACK UP (bankBackup.ts). Every tap in the panel first empties a
  // clipboard COPY left the words on.
  view.querySelector<HTMLButtonElement>(`#${BACKUP_ID}`)?.addEventListener("click", () => {
    if (!setBankBackup(openBackupPanel(bankBackup, localNodeLive ? localFingerprint : null, performance.now(), hasNativeShell()))) return;
    renderBankApp();
    view.querySelector<HTMLElement>(`#${BACKUP_SHOW_ID}`)?.focus({ preventScroll: true });
  });
  view.querySelector<HTMLButtonElement>(`#${BACKUP_WINDOW_ID}`)?.addEventListener("click", (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    if (btn.getAttribute("aria-disabled") === "true") return;
    // A fresh tap: not a double-click's second click, and not within
    // BANK_SETTLE_MS of the window's last answer landing.
    if (!freshTap((e as MouseEvent).detail, performance.now(), bankBackup.changedAt)) return;
    void openBankBackupWindow();
  });
  view.querySelector<HTMLButtonElement>(`#${BACKUP_SHOW_ID}`)?.addEventListener("click", (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    if (btn.getAttribute("aria-disabled") === "true") return;
    wipeBankClipboard(true);
    if (btn.dataset.act === "hide") {
      // HIDE acts at once, always: hiding is never the risky way round.
      setBankBackup(hideWords(bankBackup, performance.now()));
      renderBankApp();
      return;
    }
    // SHOW takes a fresh tap: it stands where HIDE, BACK UP's focus, or the
    // switch's CONFIRM just were, so a double-click or a held Enter would
    // otherwise put the words on screen (and on stream) unasked.
    if (!freshTap((e as MouseEvent).detail, performance.now(), bankBackup.changedAt)) return;
    void revealBankBackup();
  });
  view.querySelector<HTMLButtonElement>(`#${BACKUP_COPY_ID}`)?.addEventListener("click", () => {
    void copyBankBackup();
  });
  view.querySelector<HTMLButtonElement>(`#${BACKUP_SAVED_ID}`)?.addEventListener("click", (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    if (btn.disabled || btn.getAttribute("aria-disabled") === "true") return;
    wipeBankClipboard(true);
    if (btn.dataset.act === "arm") {
      setBankBackup(armSave(bankBackup, performance.now()));
      renderBankApp();
      return;
    }
    // ⚠ CONFIRM takes a fresh tap: it stands where I SAVED just was.
    if (!freshTap((e as MouseEvent).detail, performance.now(), bankBackup.changedAt)) return;
    void saveBankBackup();
  });
  view.querySelector<HTMLButtonElement>(`#${BACKUP_LATER_ID}`)?.addEventListener("click", () => {
    wipeBankClipboard(true);
    setBankBackup(closeBackupPanel(bankBackup, performance.now()));
    renderBankApp();
    // Back to BACK UP, not the first button (the switch's TURN OFF).
    (view.querySelector<HTMLElement>(`#${BACKUP_ID}`) ?? view).focus({ preventScroll: true });
  });
  // The grid is not selectable, and a copy from it is refused: COPY is the
  // one deliberate way out.
  view.querySelector<HTMLElement>(`#${BACKUP_GRID_ID}`)?.addEventListener("copy", (e) => e.preventDefault());
  if (!view.dataset.wired) {
    view.dataset.wired = "1";
    // 🏦 BACK UP's words go whenever the Bank leaves the screen, by any path:
    // Tab, the bezel, the auto-enter driver closing the phone, another view,
    // or the page hidden. The phone is only slid offscreen and the view keeps
    // its markup, so without this the words would stay in a DOM nobody sees.
    const phone = document.getElementById("spacephone-container");
    const watch = new MutationObserver(() => {
      if (!treasuryViewOnScreen(view)) bankBackupLeftScreen();
      // ⛓️ Back on screen: the balance read that waited for it.
      else if (bankBalanceOwed) requestBankBalance();
    });
    watch.observe(view, { attributes: true, attributeFilter: ["class"] });
    if (phone) watch.observe(phone, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") bankBackupLeftScreen();
      // ⛓️ Shown again: the balance read that waited for it.
      else if (bankBalanceOwed) requestBankBalance();
    });
    // ↑/↓ move between the view's buttons: Tab cannot (the app reserves it as
    // the phone's toggle and preventDefaults every press), and a COPY only a
    // pointer can reach is decorative. Opening the app lands focus on the view
    // itself, from where ↓ reaches the first button. Nothing acts on a phone
    // that is put away: a control left focused inside it still receives keys.
    view.addEventListener("keydown", (e) => {
      // 🏦 A held Enter repeats its keydown, and each one activates the
      // focused button: on the wallet switch that would CONFIRM what CREATE
      // just armed, then TURN OFF what CONFIRM turned on; on BACK UP it would
      // SHOW the words right after HIDE, or CONFIRM what I SAVED armed. Only
      // a fresh press counts there (bankBackup.ts HELD_KEY_IDS).
      if (heldKeyRepeat(e, (e.target as HTMLElement | null)?.id)) {
        e.preventDefault();
        return;
      }
      if (!treasuryViewOnScreen(view)) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const stops = [...view.querySelectorAll<HTMLElement>("button:not([disabled])")].filter((el) => el.offsetParent !== null);
      if (stops.length === 0) return;
      e.preventDefault();
      const here = stops.indexOf(e.target as HTMLElement);
      const step = e.key === "ArrowDown" ? 1 : -1;
      stops[here < 0 ? 0 : (here + step + stops.length) % stops.length].focus();
    });
  }
  if (hadFocus) {
    // The same control where it still exists and can take focus, else the
    // first one, else the view. A BACK UP control that went or was disabled
    // under it (the panel closed, or I SAVED waits for SHOW again) hands
    // focus to SHOW, BACK UP or the view, never to the switch above it.
    const backupGone = focusedId.startsWith(BACKUP_ID);
    const target =
      (focusedId ? view.querySelector<HTMLElement>(`#${CSS.escape(focusedId)}:not([disabled])`) : null) ??
      (backupGone ? view.querySelector<HTMLElement>(`#${BACKUP_SHOW_ID}, #${BACKUP_ID}, #${BACKUP_WINDOW_ID}`) ?? view : null) ??
      (focusedId ? view.querySelector<HTMLElement>("button:not([disabled])") : null) ??
      view;
    target.focus({ preventScroll: true });
  }
}

// ── 🏦 TREASURY view (PR C) ──────────────────────────────────────────────────
// Read-only company treasury, reached from VENTURES. Everything here is a
// DISPLAY of the room's signed caches (treasuryDoc) — the phone holds no
// treasury key, decides no balance, and declares nothing executable (plan
// §4.1). Each panel carries a badge saying how much checking actually
// happened, because the cache validates record classes differently: signed,
// self-checked (content matches its own fingerprint), or unverified shape.
// Display logic lives in treasuryView.ts so it stays unit-tested.

/** Which proposal detail is open ('' = the list). */
let treasuryDetailId = "";

/**
 * Where the proposal list is paged to.
 *
 * A per-repaint check budget bounds cost but, on its own, made the list
 * censorable: the scan restarted at the beginning every time, so the first
 * two dozen prefix-matching entries — junk included, since rejecting one costs
 * a check too — could hide every real proposal permanently. Paging is what
 * makes the bound survivable rather than exploitable.
 */
let treasuryListCursors: (string | null)[] = [null];

/**
 * The `nextCursor` each paged scan handed back on the last repaint.
 *
 * The click handler runs BEFORE the repaint that would recompute them, so it
 * needs the value from the render it is reacting to — which is exactly the
 * page the player was looking at when they pressed the control.
 */
let lastListNext: string | null = null;
let lastVoteNext: string | null = null;
let lastCheckpointNext: string | null = null;
let lastApprovalNext: string | null = null;

/**
 * How many share classes one page of the COMPANY panel shows, and where that
 * page starts. An offset rather than a cursor stack — see shareClassViews for
 * why this one list is different from the map scans.
 */
const CLASS_PAGE = 24;
let treasuryClassOffset = 0;

// pageRange, pagerNeeded and cursorPastEnd live in treasuryView.ts now, where
// they are unit-tested against real scan shapes. Pinned here only by regexes
// over this file's source, pageRange shipped an inverted "9–8 of 8" for a
// cursor left past the end.

/**
 * Every piece of treasury navigation state, back to the first page.
 *
 * All of it is module-level and until now nothing at the join seam touched
 * it, so it outlived the room it described: a cursor stack built from room
 * A's proposal keys was applied to room B's map on the next paint — keys are
 * content hashes, so roughly half of B's records were skipped and the first
 * screen read "Showing records 5–9 of 9" with a PREVIOUS control — and an
 * open detail id from room A was looked up in room B and reported as no
 * longer in the room's records. A cursor is a key in ONE document's key
 * space; it means nothing in another.
 */
function resetTreasuryNavigation(): void {
  treasuryDetailId = "";
  treasuryListCursors = [null];
  treasuryApprovalCursors = [null];
  treasuryVoteCursors = [null];
  treasuryCheckpointCursors = [null];
  treasuryClassOffset = 0;
  lastListNext = null;
  lastVoteNext = null;
  lastCheckpointNext = null;
  lastApprovalNext = null;
}

/**
 * Where the open proposal's approval rounds are paged to.
 *
 * Same reason as the list, and the same attack: session shells are UNSIGNED
 * and peer-writable, so two dozen self-consistent decoys sorted ahead of the
 * genuine round consume the check budget before sessionsFor can filter them
 * out — and with no way to reach the next page, that round's real progress
 * was permanently invisible. Reset whenever a different proposal is opened,
 * or a page number from one proposal would carry over to another.
 */
let treasuryApprovalCursors: (string | null)[] = [null];

/**
 * Where the open proposal's vote and vote-record scans are paged to.
 *
 * The fifth and last place this was missing. Vote and checkpoint keys are
 * peer-writable too, so a page of decoys sorted ahead of the genuine records
 * hid them with no way through — the panel warned it was partial and offered
 * nothing to do about it, exactly as the proposal list and the approval rounds
 * did before they were paged. One offset for both, because they are counted
 * into a single tally and advancing them apart would make the figures answer
 * different questions.
 */
let treasuryVoteCursors: (string | null)[] = [null];

/** Checkpoints have their OWN key space, so they need their own cursor. */
let treasuryCheckpointCursors: (string | null)[] = [null];

/**
 * How many records one repaint may VERIFY, as opposed to walk past.
 *
 * Verifying a record costs about 1.4 ms — a canonical id or hash recomputed
 * and an ed25519 signature checked. The traversal budget below bounds how far
 * a scan walks, which a cheap skipped key needs, but it never bounded this: a
 * page of 800 verifiable records is over a second of blocked main thread. Nor
 * does treasuryDoc's identity memo rescue it, because a peer who keeps writing
 * NEW records writes new object identities, and every one of those is a miss.
 *
 * 24 keeps the verification cost of a repaint near 35 ms even under a flood,
 * and 24 rows is already more than a phone screen shows at once. What falls
 * outside the budget is not hidden: `truncated` drives an on-screen line
 * saying the view is partial and its contents are an arbitrary subset.
 *
 * The budget is PER REPAINT, not per scan. The list screen runs one scan, so
 * LIST_CHECKS is both; the detail screen runs three and splits DETAIL_CHECKS
 * between them — see DETAIL_PAGE below.
 *
 * The real fix is validating off the render path with cancellation, alongside
 * the per-class index treasuryDoc's scanPrefixed comment describes.
 */
const LIST_CHECKS = 24;

/**
 * The detail screen's budget for the whole repaint, and the per-scan share
 * that adds up to it.
 *
 * DETAIL_CHECKS was handed to each of the three scans — votes, vote records
 * and approval rounds — so it bounded one scan while the repaint did up to
 * THREE times the documented work, and the comment above claiming it bounds a
 * repaint was simply wrong. A peer replacing records under all three prefixes
 * defeats the memo in each of them at once, so the aggregate is exactly the
 * number that matters.
 *
 * Split rather than shared dynamically: a scan's page size has to be FIXED or
 * an offset stops meaning the same thing twice, and resumable paging is what
 * keeps a bound from becoming a way to hide records. Three fixed pages of 8
 * come to the same 24, and DETAIL_PAGE is what every page calculation on that
 * screen uses.
 */
const DETAIL_CHECKS = 24;
const DETAIL_SCANS = 3;
const DETAIL_PAGE = DETAIL_CHECKS / DETAIL_SCANS;

/**
 * Repaint, preserving keyboard focus across the innerHTML replacement.
 *
 * Every repaint — including one triggered by a record arriving from a peer —
 * destroys the focused element. Tab is the phone's toggle rather than a tab
 * stop, so a keyboard player left on `body` is stranded with no way back into
 * the view. Focus is restored to the same control where it still exists, and
 * to the first one otherwise.
 */
function renderTreasuryApp(): void {
  const view = document.getElementById("phone-app-treasury");
  if (!view) return;
  const active = document.activeElement as HTMLElement | null;
  const hadFocus = Boolean(active && view.contains(active));
  // Trust badges are focus stops too — the qualification behind a badge is
  // the whole reason it is readable from the keyboard, so a player parked on
  // one while a peer's record lands must not be thrown to the top of the
  // screen. Their slot name is checked first because it is the most specific
  // identity an element here can carry.
  const key = hadFocus
    ? active?.dataset.treasuryBadge
      ? `[data-treasury-badge="${CSS.escape(active.dataset.treasuryBadge)}"]`
      : active?.dataset.proposalId
        ? `[data-proposal-id="${CSS.escape(active.dataset.proposalId)}"]`
        : active?.dataset.treasuryAction
          ? `[data-treasury-action="${active.dataset.treasuryAction}"]`
          : active?.dataset.phoneApp
            ? `[data-phone-app="${active.dataset.phoneApp}"]`
            : null
    : null;
  paintTreasuryApp(view);
  if (!hadFocus) return;
  const target =
    (key ? view.querySelector<HTMLElement>(key) : null) ??
    view.querySelector<HTMLElement>("[data-treasury-action], [data-phone-app]") ??
    view;
  target.focus({ preventScroll: true });
}

/**
 * Coalesces repaints. The bounded scans cap the work of ONE render, but a
 * peer chooses how often records land, and each Y.Map transaction notifies
 * synchronously — so a stream of small writes could still saturate the main
 * thread with back-to-back scans. Bursts collapse into a single trailing
 * render on the next frame.
 */
/**
 * Minimum gap between PEER-DRIVEN repaints — the room terminal's own cadence
 * (`devices.ts`, "4 Hz is plenty for status + wireframe").
 *
 * ⚠️ Coalescing alone was not enough, and the difference matters. A trailing
 * timer collapses a BURST that lands inside one window; it does nothing about
 * a SUSTAINED stream, because each window admits a fresh full scan. A peer
 * writing once per window therefore bought a complete treasury render ~31
 * times a second, and a cold repaint is budgeted at roughly 35 ms of
 * signature work — more than the main thread has to give. The bounded scans
 * cap the cost of ONE render; only a rate limit caps how many.
 */
const TREASURY_MIN_REPAINT_MS = 250;
let treasuryRepaintQueued = false;
let treasuryLastRepaintAt = 0;
function queueTreasuryRepaint(): void {
  if (treasuryRepaintQueued) return;
  treasuryRepaintQueued = true;
  // First write after a quiet spell still paints on the next frame; only a
  // stream is held to the floor, so an arriving record (the OWNER UNKNOWN →
  // OWNER-SIGNED flip, a vote landing) is never more than 250 ms late.
  const wait = Math.max(
    32,
    TREASURY_MIN_REPAINT_MS - (Date.now() - treasuryLastRepaintAt),
  );
  // A timer rather than requestAnimationFrame: rAF does not fire at all
  // while the tab is hidden, which would leave a queued repaint pending
  // indefinitely instead of merely deferred.
  setTimeout(() => {
    treasuryRepaintQueued = false;
    // Stamped BEFORE the render, so a render that throws cannot leave the
    // floor unset and let the next write start a hot loop.
    treasuryLastRepaintAt = Date.now();
    renderTreasuryApp();
  }, wait);
}

/**
 * Is the treasury view actually on screen?
 *
 * Two conditions, because the view's own class is not enough. Tab closes the
 * phone by toggling `#spacephone-container.active` and never calls
 * showPhoneView, so `#phone-app-treasury` keeps its `active` class while the
 * container is merely slid offscreen — it is never display:none, so the
 * subtree stays laid out. Checking only the view meant a player who opened
 * TREASURY, pressed Tab and walked away still paid a full rebuild, relayout
 * and a page of signature checks for every key any peer wrote, with no
 * treasury screen anywhere in sight. (That was at up to 31 Hz when this was
 * written; the repaint floor above now holds peer-driven renders to 4 Hz, so
 * this check saves less than it did — and is still the difference between
 * paying for an invisible screen and not.)
 *
 * A third: a phone docked at the computer desk is hidden, still active,
 * while another desk app has the screen (`dock-hidden`, phoneDock.ts), so
 * BACK UP's words go then too.
 */
function treasuryViewOnScreen(view: HTMLElement): boolean {
  const phone = document.getElementById("spacephone-container");
  return Boolean(phone?.classList.contains("active"))
    && !phone?.classList.contains("dock-hidden")
    && view.classList.contains("active");
}

function paintTreasuryApp(view: HTMLElement): void {
  // Every treasury record that lands fires this. Re-verifying the whole cache
  // for a view nobody is looking at is wasted signature work, and the app
  // repaints on open anyway — showPhoneView("treasury") always renders.
  //
  // Unconditional: this used to also require `view.dataset.wired`, which is
  // set INSIDE this function, so on a fresh load the latch was unset and the
  // first record any peer synced painted the hidden view in full — the one
  // pass where no memo is warm. The listeners it was protecting are wired
  // below, off the painted path, so nothing needs the paint to have run.
  if (!treasuryViewOnScreen(view)) return;
  // Same black-inheritance fix as the BANK/VENTURES apps.
  view.style.color = "#e8d5a3";
  wireTreasuryView(view);
  paintTreasuryBody(view);
}

/** One-time listener wiring, kept out of the paint so the guard can precede it. */
function wireTreasuryView(view: HTMLElement): void {
  if (!view.dataset.wired) {
    view.dataset.wired = "1";
    const activate = (target: EventTarget | null) => {
      const el = (target as HTMLElement | null)?.closest<HTMLElement>(
        "[data-treasury-action]",
      );
      if (!el) return false;
      const action = el.dataset.treasuryAction;
      if (action === "open") {
        treasuryDetailId = el.dataset.proposalId ?? "";
        // Page numbers are per proposal.
        treasuryApprovalCursors = [null];
        treasuryVoteCursors = [null];
        treasuryCheckpointCursors = [null];
      }
      if (action === "back") treasuryDetailId = "";
      // Forward pushes the cursor the scan just handed back; back pops to the
      // one before. A stack rather than arithmetic because a cursor is a KEY,
      // not a position — which is the point: a position can be pushed forward
      // indefinitely by a peer prepending records between repaints, and a
      // "next" that never arrives is not paging.
      const pageForward = (stack: (string | null)[], next: string | null) => {
        if (next !== null) stack.push(next);
      };
      const pageBack = (stack: (string | null)[]) => {
        if (stack.length > 1) stack.pop();
      };
      if (action === "rounds-next") pageForward(treasuryApprovalCursors, lastApprovalNext);
      if (action === "rounds-prev") pageBack(treasuryApprovalCursors);
      // One control, two key spaces: paged as a pair so the two histories
      // stay the same height. See advanceCursorPair for why.
      if (action === "votes-next" || action === "votes-prev") {
        const pair = { a: treasuryVoteCursors, b: treasuryCheckpointCursors };
        const moved =
          action === "votes-next"
            ? advanceCursorPair(pair, lastVoteNext, lastCheckpointNext)
            : retreatCursorPair(pair);
        treasuryVoteCursors = [...moved.a];
        treasuryCheckpointCursors = [...moved.b];
      }
      if (action === "page-next") pageForward(treasuryListCursors, lastListNext);
      if (action === "page-prev") pageBack(treasuryListCursors);
      // Share classes page by offset, not cursor — one array inside one
      // record, shown in the order the policy declares it. The paint clamps
      // this against the policy's real length before using it, so an offset
      // left past the end after a shrink cannot strand the reader.
      if (action === "classes-next") treasuryClassOffset += CLASS_PAGE;
      if (action === "classes-prev") {
        treasuryClassOffset = Math.max(0, treasuryClassOffset - CLASS_PAGE);
      }
      // renderTreasuryApp preserves focus across the repaint for us.
      renderTreasuryApp();
      return true;
    };
    view.addEventListener("click", (e) => activate(e.target));
    // The rows advertise role="button"/tabindex="0", so they must answer the
    // keyboard too — otherwise the affordance is decorative. Tab cannot do
    // the traversal: the app reserves it globally as the phone's open/close
    // toggle (it preventDefaults every press), so this view carries its own
    // arrow-key movement between controls, and opening it lands focus here.
    view.addEventListener("keydown", (e) => {
      // Nothing here acts on a phone that is put away. The phone only slides
      // offscreen, so a control left focused inside it still receives keys —
      // and moving focus between rows nobody can see is worse than useless.
      if (!treasuryViewOnScreen(view)) return;
      if (e.key === "Enter" || e.key === " ") {
        if (activate(e.target)) e.preventDefault();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const stops = [
        ...view.querySelectorAll<HTMLElement>("[data-treasury-action], [data-phone-app], [tabindex='0']"),
      ].filter((el) => el.offsetParent !== null);
      if (stops.length === 0) return;
      e.preventDefault();
      const here = stops.indexOf(
        (e.target as HTMLElement).closest<HTMLElement>(
          "[data-treasury-action], [data-phone-app], [tabindex='0']",
        ) as HTMLElement,
      );
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = here < 0 ? 0 : (here + step + stops.length) % stops.length;
      stops[next].focus();
    });
  }
}

function paintTreasuryBody(view: HTMLElement): void {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const header = (t: string) =>
    `<div style="font-size:10px; font-weight:800; letter-spacing:1px; color:${TREASURY_LABEL}; margin-top:12px;">${t}</div>`;
  const dim = (t: string) =>
    `<div style="font-size:9px; color:${TREASURY_MUTED}; margin-top:4px; line-height:1.6;">${t}</div>`;
  // `id` names the badge's slot on the screen ("board", "sync", …) so focus
  // can be restored to THIS badge across a repaint. It is the first argument
  // and has no default because a focusable control without a stable identity
  // silently loses keyboard focus on every peer update — passing `null` is
  // how a caller says "not focusable", and there is no way to ask for a
  // focusable badge without naming it.
  //
  // `null` is for badges rendered INSIDE an activating control: a focusable
  // note nested in a role="button" would swallow a tab stop and then bubble
  // Enter/Space into the row's action, and descendants of a button are not
  // reliably exposed with their own semantics. Those callers fold the detail
  // into the row's own accessible label instead.
  const badge = (
    id: string | null,
    tag: { level: string; label: string; detail: string },
    /**
     * Overrides the level's colour. Used by the funding badge alone: the room
     * terminal refuses green on that panel because green reads as "funded,
     * currently", which nothing here establishes — and the phone painted the
     * very same state green. Blue is the terminal's held-record colour.
     */
    colorOverride?: string,
  ) => {
    const focusable = id !== null;
    // UNVERIFIED and NO DATA were a 45%-alpha gold, which composites over the
    // phone's near-black screen to about 2.6:1 — under the 4.5:1 this 8px text
    // needs, and dimmest on exactly the two states a player most needs to
    // read. Opaque, and measured against #04060F: 5.5:1. Still visibly quieter
    // than the ~12:1 SIGNED and SELF-CHECKED badges, so the hierarchy the
    // dimming was for survives without costing legibility.
    const color =
      colorOverride ??
      (tag.level === "signed"
        ? "#7ddb8f"
        : tag.level === "self-checked"
          ? "#f0c060"
          : TREASURY_MUTED);
    // Focusable and labelled: the qualification behind a badge (a signature
    // shows authorship, not authority) is the whole point of showing it, and
    // a title tooltip on an inert span never reaches a keyboard user.
    // The detail rides in data-detail, which .ssf-trust-badge reveals on
    // hover AND focus — a title tooltip never opens from the keyboard.
    const a11y = focusable
      ? ` role="note" tabindex="0" data-treasury-badge="${esc(id!)}" aria-label="${esc(`${tag.label}. ${tag.detail}`)}"`
      : ` aria-hidden="true"`;
    return `<span class="ssf-trust-badge"${a11y} data-detail="${esc(tag.detail)}" style="display:inline-block; padding:1px 6px; border-radius:5px; font-size:8px; font-weight:800; letter-spacing:0.5px; border:1px solid ${color}; color:${color};">${esc(tag.label)}</span>`;
  };
  const row = (label: string, value: string) =>
    `<div style="display:flex; justify-content:space-between; gap:8px; margin-top:5px; font-size:10px;">
      <span style="color:${TREASURY_LABEL};">${label}</span>
      <span style="flex-shrink:0; color:#f0c060; text-align:right;">${value}</span>
    </div>`;

  const bound = treasuryDocBound();
  const net = treasuryNetwork();
  // One gate for every cache read on this screen. A room document alone is
  // not enough: with no network pinned nothing read from it can be tied to a
  // chain, so an unconfigured build would otherwise render a peer's claim —
  // and, for the sync entry, take a height from it — walking straight around
  // the fail-closed boundary. treasuryDoc now refuses these reads on its own
  // side too; keeping the gate here as well leaves the boundary visible at
  // the call site instead of only in the reader.
  const cacheReadable = bound && net.configured;
  // Read once and feed both models from that value.
  const syncResult = cacheReadable ? readChainSyncStatusResult() : null;
  const peerSync = syncResult?.status === "ok" ? syncResult.sync : null;
  // An entry a player wrote but this device cannot read is not the same as
  // nobody having written one — the badge has to be able to say which.
  const sync = syncView(
    peerSync,
    cacheReadable,
    syncResult?.status === "unreadable",
  );
  const { height, source: heightSource } = displayHeight(peerSync);
  // The result form, not the plain read: "held but this device declined to
  // read it" and "held but unreadable" are held records, and reporting either
  // as absence would tell a player there is no policy while one sits in the
  // room they are standing in.
  const policyResult = cacheReadable ? readPolicyCacheResult() : null;
  const policyStatus = policyResult?.status ?? "absent";
  const policyCache = policyResult?.status === "ok" ? policyResult : null;
  // Which company this screen may present, shared by BOTH branches: an open
  // detail must obey the same scope as the list, or a binding or policy
  // changing under it would leave a proposal on screen that the list has
  // since withheld.
  const roomId = activeBootstrap?.roomId ?? "";
  // Which obstacle, not just whether there is one — an unconfigured build and
  // a missing room document are different facts and the player gets told
  // which. The terminal panel derives the same three states.
  // `bound` belongs in here, not only in the early return further down.
  // leaveRoom() destroys the treasury document but deliberately KEEPS
  // activeBootstrap as last-room memory, so a roomId outlives the document it
  // named — and this gate, reading roomId alone, called that readable. The
  // early return below happens to stop anything being painted from it today,
  // which makes this latent rather than live; it is still a gate that depends
  // on a guard 30 lines away to stay honest, and the room terminal has
  // included the document in its own version of this check all along. Two
  // surfaces disagreeing about what "readable" means is how this screen
  // produced a contradiction once already.
  const access: FundingReadAccess = !net.configured
    ? "no-network"
    : !roomId || !bound
      ? "no-room"
      : "readable";
  const readable = access === "readable";
  // Read ONCE, in result form, and share it with the funding panel below: the
  // scope decision and the funding headline must not disagree about whether a
  // binding is here. The plain reader's null hid "held but unusable", which
  // let a peer neutralise the signed binding and have their own policy name
  // the company for the whole screen.
  const bindingResult = readable ? readRoomBindingResult(roomId) : null;
  const heldBinding = bindingResult?.status === "ok" ? bindingResult.binding : null;
  // WHO signed it, read live from the room document — the room-side half of
  // plan §10.1. The cache layer proved authorship under the record's own key
  // and nothing more: any peer can mint a key and write a binding naming any
  // company over this slot. Only the room owner's signature makes it the
  // room's binding, and only that binding may decide which company this
  // screen presents. (Issue #138: readRoomOwnerKey is where an NFT-deed
  // authority head would replace the players-map chain; nothing here moves.)
  const ownerKey = readRoomOwnerKey();
  // WHO signed it, and then WHETHER IT HAS ENDED — both, because either alone
  // lets a record anchor the screen it should not. The signer check answered
  // only the first: an owner-signed binding past its own `expiresAfterHeight`
  // still returned 'owner', so the funding panel below said the record had
  // ended while that same record went on choosing which company's board and
  // proposal list the whole screen presented. `bindingExpiry` is shared with
  // that panel so the two cannot part company again.
  const standing: BindingStanding = bindingStanding(bindingResult, ownerKey, height);
  const scope = companyScope(
    standing === "owner" ? heldBinding : null,
    policyCache?.policy ?? null,
    standing,
  );

  // The local verdict, always first: this device is not verifying the chain,
  // so the whole app is read-only and says so (amendment §6/§15.3).
  const verdictBanner = `
    <div style="border:1px solid rgba(212,168,75,0.25); border-left:3px solid #f0c060; border-radius:6px; padding:8px 10px; background:rgba(212,168,75,0.05);">
      <div style="font-size:10px; font-weight:800; color:#f0c060;">READ-ONLY · NOT VERIFIED HERE</div>
      <div style="font-size:9px; color:${TREASURY_LABEL}; margin-top:3px; line-height:1.6;">${esc(sync.localNote)}</div>
      ${
        net.configured
          ? ""
          : `<div style="font-size:9px; color:${TREASURY_MUTED}; margin-top:4px;">No company network is configured for this build, so nothing shown here is tied to a real chain.</div>`
      }
    </div>`;

  // An in-view return, needed on EVERY branch that can be the whole screen.
  // The phone header's own Back button sits outside this view, arrow-key
  // traversal only searches inside it, and Escape goes to Home rather than to
  // the parent app — so a branch without this leaves a keyboard-only player
  // with no way back to VENTURES. The "not connected" branch had exactly that
  // hole: it is the one screen with nothing else on it, so it offered no
  // focusable element at all. Declared once here rather than pasted per
  // branch, since the copy that was missing is how it went wrong.
  const backToVentures = `
    <div data-phone-app="ventures" role="button" tabindex="0" aria-label="Back to Ventures"
      style="font-size:10px; font-weight:700; color:#f0c060; cursor:pointer; margin-top:8px;">← VENTURES</div>`;

  if (!bound) {
    view.innerHTML = `${verdictBanner}${backToVentures}
      ${header("COMPANY TREASURY")}
      ${dim("Not connected to a room yet — treasury records ride the room you are standing in.")}`;
    return;
  }

  // ── Proposal detail ────────────────────────────────────────────────────
  if (treasuryDetailId) {
    // Gated like every other read on this screen. This was the one that was
    // not, and it is the one that makes a positive claim about the room from
    // what it gets back: the reader answers "the map could not be read" and
    // "no such proposal" with the same `absent`, so an ungated call turned a
    // disabled read into "this proposal was removed".
    const proposalResult = cacheReadable ? readProposalResult(treasuryDetailId) : null;
    const back = `<div data-treasury-action="back" role="button" tabindex="0" style="font-size:10px; font-weight:700; color:#f0c060; cursor:pointer;">← ALL PROPOSALS</div>`;
    if (proposalResult === null || proposalResult.status !== "ok") {
      // A peer can replace the open slot with something malformed or
      // oversized. The record is still there — saying it is "no longer in the
      // room's records" would be the absence claim every other panel refuses.
      // A null result is the read that never ran, which claims less still.
      view.innerHTML = `${verdictBanner}${back}${header("PROPOSAL")}${dim(
        missingProposalNote(
          proposalResult === null ? "unavailable" : proposalResult.status,
        ),
      )}`;
      return;
    }
    const proposal = proposalResult.proposal;
    // The list would withhold this proposal now — a binding or policy landing
    // while the detail was open can change whose company this screen shows.
    // Mirror the list exactly: it withholds every row when no company can be
    // identified, so an open detail must not survive that state either.
    if (scope.mismatch) {
      view.innerHTML = `${verdictBanner}${back}${header("PROPOSAL")}${dim(esc(scope.warning ?? ""))}`;
      return;
    }
    if (scope.companyId === null) {
      view.innerHTML = `${verdictBanner}${back}${header("PROPOSAL")}${dim(
        "Without company details there is no way to tell whose proposal this is, so it is no longer listed here.",
      )}`;
      return;
    }
    if (proposal.companyId !== scope.companyId) {
      view.innerHTML = `${verdictBanner}${back}${header("PROPOSAL")}${dim(
        "This proposal belongs to a different company than the one this room now shows, so it is no longer listed here.",
      )}`;
      return;
    }
    const registrationResult = readRegistrationResult(proposal.proposalId);
    // Only a policy for the SAME company and version governs this proposal.
    const rule = governanceRuleFor(proposal, policyCache?.policy ?? null);
    // A same-company policy at a DIFFERENT revision is why clocks and the
    // board threshold may be missing — say so instead of leaving the player
    // to wonder.
    const otherRevision =
      policyCache && policyCache.policy.companyId === proposal.companyId
        ? policyCache.policy.policyVersion
        : null;
    const windowsResult = readWindowsCacheResult(proposal.proposalId);
    const w = windowsView(
      proposal,
      registrationResult.status === "ok" ? registrationResult.registration : null,
      rule,
      windowsResult.status === "ok" ? windowsResult.windows : null,
      // A record the room holds but the reader could not return is a conflict,
      // not an absence — windowsView cannot tell without being told.
      registrationResult.status === "unreadable",
      windowsResult.status === "unreadable",
    );
    // Bounded reads: votes, vote records and approval rounds all sit in
    // peer-writable slots that nothing prunes, and this screen repaints on
    // every treasury event, so unbounded scans would let spam stall the UI.
    // Two budgets, because the entries do not cost the same — see scanPrefixed.
    // The walk guard is generous on purpose: it is a runaway stop, and any
    // value small enough to be a page becomes a horizon a peer can hide
    // records behind. What bounds a repaint is DETAIL_CHECKS, of which each of
    // the three scans below takes DETAIL_PAGE — they run on every repaint, so
    // the aggregate is the figure that matters, not any one scan's share.
    const DETAIL_SCAN = 50_000;
    // Paged, like the proposal list and the approval rounds. These keys are
    // peer-writable too, so without a way through, decoys sorted ahead of the
    // genuine records hid them for good.
    // Each scan carries its OWN cursor, and they are NOT interchangeable. A
    // cursor is a key from one key space: every `checkpoint:` key sorts before
    // any `vote:` cursor, so handing the vote cursor to the checkpoint scan
    // sent it straight to its end, and the reverse would have restarted the
    // vote scan and re-counted votes already shown. One control still advances
    // both, but each advances along its own keys.
    const scanVotePair = () => ({
      votes: scanVotes(proposal.proposalId, DETAIL_SCAN, DETAIL_PAGE, treasuryVoteCursors[treasuryVoteCursors.length - 1]),
      checkpoints: scanCheckpoints(proposal.proposalId, DETAIL_SCAN, DETAIL_PAGE, treasuryCheckpointCursors[treasuryCheckpointCursors.length - 1]),
    });
    let { votes: voteScan, checkpoints: cpScan } = scanVotePair();
    // Records LEAVING can put a cursor past every remaining key, exactly as
    // they can on the list — and this screen had no rewind, so it printed
    // "Votes: 9–8 of 8" and a tally of 0 for a room still holding a page of
    // verified votes behind the cursor. Rewound as a PAIR, because the two
    // histories must stay the same height (see advanceCursorPair): a side that
    // is not past its end goes back one page with the other, which is what
    // PREVIOUS would have done. Same condition as the list — past the end,
    // never merely empty. An all-rejected page is empty with its keys still
    // there, and rewinding on that is the censorship hole the list closed.
    while (
      (cursorPastEnd(voteScan) || cursorPastEnd(cpScan)) &&
      (treasuryVoteCursors.length > 1 || treasuryCheckpointCursors.length > 1)
    ) {
      const moved = retreatCursorPair({ a: treasuryVoteCursors, b: treasuryCheckpointCursors });
      treasuryVoteCursors = [...moved.a];
      treasuryCheckpointCursors = [...moved.b];
      ({ votes: voteScan, checkpoints: cpScan } = scanVotePair());
    }
    lastVoteNext = voteScan.nextCursor;
    lastCheckpointNext = cpScan.nextCursor;
    // Paged, for the same reason the proposal list is: shells are unsigned and
    // peer-writable, so decoys sorted ahead of the genuine round would
    // otherwise put it permanently out of reach.
    const scanRounds = () =>
      scanSigningSessions(proposal.proposalId, DETAIL_SCAN, DETAIL_PAGE, treasuryApprovalCursors[treasuryApprovalCursors.length - 1]);
    let sessionScan = scanRounds();
    // The same rewind, on this screen's own key space.
    while (cursorPastEnd(sessionScan) && treasuryApprovalCursors.length > 1) {
      treasuryApprovalCursors.pop();
      sessionScan = scanRounds();
    }
    lastApprovalNext = sessionScan.nextCursor;
    // Only the two scans that FEED the vote panel. Including the approval scan
    // made a proposal with many approval rounds tell the VOTES panel its own
    // figures were partial when they were complete — and approval truncation
    // already has its own warning where it belongs.
    const votesPartial = voteScan.truncated || cpScan.truncated;
    // Vote records are keyed by proposal id alone, so one filed under another
    // company must not be counted among this proposal's — and what the filter
    // drops is said on screen, not swallowed.
    const scopedCheckpoints = scopeCheckpoints(cpScan.items, proposal);
    const votes = voteTallyView(voteScan.items, scopedCheckpoints.kept);
    const droppedVoteRecords = droppedRecordsNote(scopedCheckpoints.dropped, "vote record");
    // Rounds and thresholds only count when they belong to THIS proposal's
    // company and policy revision — both are peer-writable.
    const scopedSessions = scopeSessions(sessionScan.items, proposal);
    const droppedRounds = droppedRecordsNote(scopedSessions.dropped, "approval round");
    const approvals = approvalsView(
      scopedSessions.kept,
      boardThresholdFor(proposal, policyCache?.policy ?? null),
      height,
      // Whether these rounds are ALL of them. Anything cut short, paged over,
      // rejected, refused — or set aside as another company's — means the
      // panel must not assert that no round is open. The filter was the gap:
      // the scan-level counts saw a clean page while the one round the room
      // held under this proposal's keys was discarded for its company id, and
      // the panel said "No approval round open in this room" as fact.
      !sessionScan.truncated &&
        sessionScan.rejected === 0 &&
        sessionScan.refusedTooLarge === 0 &&
        sessionScan.matched <= DETAIL_PAGE &&
        scopedSessions.dropped === 0,
    );
    // Only the round whose count is on screen. A scan-wide flag put an
    // "at least" on a complete round whenever some OTHER round — expired,
    // or belonging to another company — happened to hit the signature cap.
    const selectedRoundPartial =
      approvals.selectedSessionId !== null &&
      sessionScan.partialSessionIds.includes(approvals.selectedSessionId);
    const phase = w.windows ? proposalPhase(w.windows, height) : "no-clocks";
    const payload = payloadView(readProposalPayloadResult(proposal.payloadHash).status);

    view.innerHTML = `${verdictBanner}${back}
      <div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:8px;">
        <span style="font-size:13px; font-weight:800; color:#f0c060;">${esc(proposalKindLabel(proposal.kind))}</span>
        ${badge("proposal", trustTag("signed"))}
      </div>
      <div style="font-size:9px; color:${TREASURY_MUTED}; margin-top:2px;">Made under policy version ${proposal.policyVersion}${
        otherRevision !== null && otherRevision !== proposal.policyVersion
          ? ` · the company details held here are version ${otherRevision}, so that board and its clocks do not apply to this proposal`
          : ""
      }</div>
      <div style="font-size:8.5px; color:${TREASURY_MUTED}; margin-top:2px; word-break:break-all;">${esc(proposal.proposalId)}</div>
      ${dim("The proposal itself is signed by its proposer, and that signature was checked on this device.")}

      ${header("CLOCKS")}
      <div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:5px;">
        <span style="font-size:11px; font-weight:800; color:#f0c060;">${esc(phaseLabel(phase))}</span>
        ${badge("clocks", w.trust)}
      </div>
      ${
        w.windows
          ? row("Accepted at", formatHeight(w.windows.acceptedHeight)) +
            row("Voting ends", formatHeight(w.windows.votingEndsHeight)) +
            row("Veto ends", formatHeight(w.windows.vetoEndsHeight)) +
            row("Board may act", formatHeight(w.windows.executableFromHeight)) +
            row("Expires", formatHeight(w.windows.expiresAfterHeight))
          : ""
      }
      ${dim(esc(w.note))}
      ${dim(
        heightSource === "peer-reported"
          ? `Position on the clocks uses a height another player reported (${formatHeight(height ?? 0)}) — not checked here.`
          : "No chain height available on this device, so the phone will not say which window is open.",
      )}

      <div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:12px;">
        <span style="font-size:10px; font-weight:800; letter-spacing:1px; color:${TREASURY_LABEL};">VOTES HELD IN THIS ROOM</span>
        ${badge("votes", votes.trust)}
      </div>
      ${row("Held here", `${votes.held}`)}
      ${row("Yes · No", `${votes.yes} · ${votes.no}`)}
      ${row("Abstain · Veto", `${votes.abstain} · ${votes.veto}`)}
      ${row("Vote records held", `${votes.records}`)}
      ${dim(esc(votes.note))}
      ${dim(esc(votes.caveat))}
      ${droppedVoteRecords ? dim(esc(droppedVoteRecords)) : ""}
      ${
        votesPartial
          ? dim(
              "This room holds more vote records than were read for this screen, so these figures cover only part of what is here.",
            )
          : ""
      }
      ${
        voteScan.refusedTooLarge + cpScan.refusedTooLarge > 0
          ? dim(
              `${voteScan.refusedTooLarge + cpScan.refusedTooLarge} record${voteScan.refusedTooLarge + cpScan.refusedTooLarge === 1 ? " was" : "s were"} too large for this device to read, so ${voteScan.refusedTooLarge + cpScan.refusedTooLarge === 1 ? "it is" : "they are"} not counted here. That is this device's limit, not a fault in the records.`,
            )
          : ""
      }
      ${
        // Reachability for the tally too. Without it the partial warning above
        // told the player their figures were incomplete and gave them no way
        // to see the rest — the same hole the list and the rounds had.
        // TWO ranges, reported separately. These are different key spaces
        // scanned to different depths, so one range against the larger of the
        // two described neither: 8 votes plus 8 vote records rendered 16
        // inputs while claiming "records 1–8 of 8".
        pagerNeeded(voteScan, DETAIL_PAGE, treasuryVoteCursors) ||
        pagerNeeded(cpScan, DETAIL_PAGE, treasuryCheckpointCursors)
          ? `${dim(
              `Votes: ${pageRange(voteScan, DETAIL_PAGE)}. Vote records: ${pageRange(cpScan, DETAIL_PAGE)}. Only these pages were read.`,
            )}
            <div style="display:flex; gap:6px; margin-top:6px;">
              ${
                treasuryVoteCursors.length > 1 || treasuryCheckpointCursors.length > 1
                  ? `<div data-treasury-action="votes-prev" role="button" tabindex="0" aria-label="Previous page of vote records"
                       style="font-size:9px; font-weight:700; color:#f0c060; cursor:pointer; padding:4px 8px; border:1px solid rgba(212,168,75,0.3); border-radius:5px;">‹ PREVIOUS PAGE</div>`
                  : ""
              }
              ${
                lastVoteNext !== null || lastCheckpointNext !== null
                  ? `<div data-treasury-action="votes-next" role="button" tabindex="0" aria-label="Next page of vote records"
                       style="font-size:9px; font-weight:700; color:#f0c060; cursor:pointer; padding:4px 8px; border:1px solid rgba(212,168,75,0.3); border-radius:5px;">NEXT PAGE ›</div>`
                  : ""
              }
            </div>`
          : ""
      }
      ${
        // A rejected record is still a record the room holds. Without this,
        // a slot full of forgeries rendered as a flat "0 held" — absence
        // presented as fact, about entries this screen had just thrown out.
        voteScan.rejected + cpScan.rejected > 0
          ? dim(
              `${voteScan.rejected + cpScan.rejected} record${voteScan.rejected + cpScan.rejected === 1 ? " is" : "s are"} held here that this device could not make sense of — wrong shape, wrong network, or a signature that did not check out — so ${voteScan.rejected + cpScan.rejected === 1 ? "it is" : "they are"} not counted above.`,
            )
          : ""
      }
      ${
        // Whole-map, like the list's own line. Both vote key spaces folded
        // into one figure because the player is being told the room holds
        // junk under this proposal, not which prefix carried it.
        voteScan.malformedKeys + cpScan.malformedKeys > 0
          ? dim(
              `${voteScan.malformedKeys + cpScan.malformedKeys} entr${voteScan.malformedKeys + cpScan.malformedKeys === 1 ? "y is" : "ies are"} filed under a name too long to belong to any vote, so ${voteScan.malformedKeys + cpScan.malformedKeys === 1 ? "it was" : "they were"} not read at all.`,
            )
          : ""
      }
      ${
        voteScan.discoveryCutShort || cpScan.discoveryCutShort
          ? dim(
              "This room holds more entries than this device will search in one go, so there may be votes here that paging cannot reach.",
            )
          : ""
      }

      <div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:12px;">
        <span style="font-size:10px; font-weight:800; letter-spacing:1px; color:${TREASURY_LABEL};">BOARD APPROVALS</span>
        ${badge("approvals", approvals.trust)}
      </div>
      ${
        approvals.sessions > 0
          ? row(
              "Gathered in one round",
              // Never a bare figure when the set behind it was cut short: a
              // partial count read as a complete one is the same invented
              // certainty as reporting a held record as absent.
              selectedRoundPartial
                ? `at least ${approvals.collected} of ${approvals.required ?? "—"}`
                : `${approvals.collected} of ${approvals.required ?? "—"}`,
            ) +
            (selectedRoundPartial
              ? dim(
                  "More approvals for this round are held here than this device would read, so the figure above is a floor, not a total.",
                )
              : "") +
            (approvals.required !== null && !approvals.requiredFromPolicy
              ? dim("The number needed comes from the round itself, not the company policy.")
              : "")
          : ""
      }
      ${dim(esc(approvals.note))}
      ${droppedRounds ? dim(esc(droppedRounds)) : ""}
      ${
        // Reachability, not just disclosure. Rounds are peer-writable, so
        // without a way to page past planted ones the genuine round's progress
        // could be hidden for good — the same hole the proposal list had.
        pagerNeeded(sessionScan, DETAIL_PAGE, treasuryApprovalCursors)
          ? `${dim(
              `Showing rounds ${pageRange(sessionScan, DETAIL_PAGE)} held under this proposal's approval keys. Only this page was read.`,
            )}
            <div style="display:flex; gap:6px; margin-top:6px;">
              ${
                treasuryApprovalCursors.length > 1
                  ? `<div data-treasury-action="rounds-prev" role="button" tabindex="0" aria-label="Previous page of approval rounds"
                       style="font-size:9px; font-weight:700; color:#f0c060; cursor:pointer; padding:4px 8px; border:1px solid rgba(212,168,75,0.3); border-radius:5px;">‹ PREVIOUS PAGE</div>`
                  : ""
              }
              ${
                lastApprovalNext !== null
                  ? `<div data-treasury-action="rounds-next" role="button" tabindex="0" aria-label="Next page of approval rounds"
                       style="font-size:9px; font-weight:700; color:#f0c060; cursor:pointer; padding:4px 8px; border:1px solid rgba(212,168,75,0.3); border-radius:5px;">NEXT PAGE ›</div>`
                  : ""
              }
            </div>`
          : ""
      }
      ${
        sessionScan.refusedTooLarge > 0
          ? dim(
              `${sessionScan.refusedTooLarge} approval round${sessionScan.refusedTooLarge === 1 ? " was" : "s were"} too large for this device to read, so ${sessionScan.refusedTooLarge === 1 ? "it is" : "they are"} not counted above. That is this device's limit, not a fault in the records.`,
            )
          : ""
      }
      ${
        // Same rule as the votes panel: rounds this device rejected are still
        // rounds the room holds, and "no approval round open" would deny them.
        sessionScan.rejected > 0
          ? dim(
              `${sessionScan.rejected} approval round${sessionScan.rejected === 1 ? " is" : "s are"} held here that this device could not make sense of, so ${sessionScan.rejected === 1 ? "it is" : "they are"} not counted above.`,
            )
          : ""
      }
      ${
        sessionScan.malformedKeys > 0
          ? dim(
              `${sessionScan.malformedKeys} entr${sessionScan.malformedKeys === 1 ? "y is" : "ies are"} filed under a name too long to belong to any approval round, so ${sessionScan.malformedKeys === 1 ? "it was" : "they were"} not read at all.`,
            )
          : ""
      }
      ${
        sessionScan.discoveryCutShort
          ? dim(
              "This room holds more entries than this device will search in one go, so there may be approval rounds here that paging cannot reach.",
            )
          : ""
      }
      ${
        sessionScan.truncated
          ? dim(
              "Only part of this room's records was read for this, so an approval round may be held here that is not counted above.",
            )
          : ""
      }

      <div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:12px;">
        <span style="font-size:10px; font-weight:800; letter-spacing:1px; color:${TREASURY_LABEL};">WHAT IT WOULD DO</span>
        ${badge("payload", payload.trust)}
      </div>
      <div style="font-size:11px; font-weight:800; color:${TREASURY_LABEL}; margin-top:5px;">${esc(payload.headline)}</div>
      ${dim(esc(payload.detail))}`;
    return;
  }

  // ── List screen ────────────────────────────────────────────────────────
  // roomId, readable and scope come from above, so this branch and the detail
  // branch always agree about whose company is on screen.
  // bindingResult comes from above — one read, so the funding headline and the
  // company scope can never disagree about whether a binding is here.
  const binding = roomFundingView(
    heldBinding,
    height,
    // Every held-but-unusable state travels, not just the size refusal: a
    // binding this room HAS but this device will not or cannot read is never
    // reported as there being none.
    bindingResult && bindingResult.status !== "ok" && bindingResult.status !== "absent"
      ? bindingResult.status
      : access,
    ownerKey,
  );
  const balances = balanceView();
  const showPolicy = policyCache && !scope.mismatch ? policyCache : null;
  // Bounded read: verifying every proposal in an unbounded, never-pruned map
  // would let ordinary history — or a peer publishing many valid self-signed
  // proposals — stall each repaint. One page at a time, and the page is
  // honest about being one.
  //
  // Two budgets. LIST_SCAN counts ENTRIES TRAVERSED, not records kept, because
  // the map is peer-writable and unpruned so unrelated keys must cost budget
  // or they are free. LIST_CHECKS counts the entries actually VERIFIED, which
  // is the expensive half and the one that decides how long a repaint blocks
  // for; it also caps how many rows this screen can be made to render.
  // LIST_SCAN is a runaway stop on the walk, deliberately far above any real
  // room: a page-sized value there is a horizon, and paging cannot cross one.
  const LIST_SCAN = 50_000;
  // Paged by CURSOR, not merely capped and not by index. A cap alone let a
  // peer bury every real proposal behind two dozen pieces of junk with no way
  // to look past them; an index-based page then let the same peer prepend a
  // page of keys after every "next", pushing the genuine record forward as
  // fast as the reader advanced — see scanPrefixed.
  let page = scanProposals(
    LIST_SCAN, LIST_CHECKS, treasuryListCursors[treasuryListCursors.length - 1],
  );
  // A cursor cannot outrun the list, but records LEAVING can still put it past
  // the end. Rewind on THAT — the cursor being past every matching key — and
  // not on an empty page: `items` holds only ACCEPTED records, so a page whose
  // entries were all rejected or refused is legitimately empty while its keys
  // are still there. Rewinding on that let a peer plant one full invalid page
  // in front of an honest proposal: "next" reached the bad page, this loop
  // bounced straight back, and the honest page after it was unreachable —
  // the censorship hole rebuilt inside the guard meant to prevent stranding.
  // The condition is cursorPastEnd, shared with the detail screen and
  // unit-tested there — not a hand-rolled copy, which is how the detail scans
  // came to have no rewind at all.
  while (cursorPastEnd(page) && treasuryListCursors.length > 1) {
    treasuryListCursors.pop();
    page = scanProposals(
      LIST_SCAN, LIST_CHECKS, treasuryListCursors[treasuryListCursors.length - 1],
    );
  }
  lastListNext = page.nextCursor;
  const truncated = page.truncated;
  const scoped = scopeProposals(page.items, scope.companyId);
  const rows = proposalRows(
    scoped.shown,
    (p) => {
      // Both slots report held-but-unreadable, exactly as the detail screen
      // does — otherwise the same proposal reads NO DATA in the list and
      // "a record is held" when opened.
      const reg = readRegistrationResult(p.proposalId);
      const win = readWindowsCacheResult(p.proposalId);
      return windowsView(
        p,
        reg.status === "ok" ? reg.registration : null,
        governanceRuleFor(p, policyCache?.policy ?? null),
        win.status === "ok" ? win.windows : null,
        reg.status === "unreadable",
        win.status === "unreadable",
      );
    },
    height,
    heightSource,
  );

  view.innerHTML = `${verdictBanner}${backToVentures}

    ${header("THIS ROOM")}
    <div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:5px;">
      <span style="font-size:11px; font-weight:800; color:#f0c060;">${esc(binding.headline)}</span>
      ${badge("funding", binding.trust, binding.trust.level === "signed" ? "#3E92B8" : undefined)}
    </div>
    ${
      binding.bound
        ? row("Company", esc(shortId(binding.companyId ?? ""))) +
          row("Treasury", esc(shortId(binding.treasuryId ?? ""))) +
          row("Funding profile", esc(binding.profileId ?? "—")) +
          row("Policy version", `${binding.policyVersion}`) +
          row("Bound at", formatHeight(binding.boundAtHeight ?? 0)) +
          (binding.expiresAfterHeight !== null
            ? row("Ends at", formatHeight(binding.expiresAfterHeight))
            : "")
        : ""
    }
    ${
      // The signer, ALWAYS named when a record is held. A binding whose
      // author the screen never shows is one a peer can forge without anyone
      // noticing whose key it carries. "Bound by" only when the signer IS the
      // room owner; a record refused, or not yet tied to the owner, is merely
      // "signed by" — the rows above may still show it as the claim it is,
      // but this label must not upgrade it.
      binding.signerLabel
        ? row(binding.signer === "owner" ? "Bound by" : "Signed by", esc(binding.signerLabel))
        : ""
    }
    ${
      // The company-side half of §10.1, stated as not checked, so the owner's
      // signature is never read as the company's consent.
      binding.companyApproval ? row("Company approval", esc(binding.companyApproval)) : ""
    }
    ${dim(esc(binding.detail))}
    ${binding.expiryNote ? dim(esc(binding.expiryNote)) : ""}
    ${dim(esc(binding.readOnlyNote))}
    ${dim(`Not shown yet: ${esc(binding.unavailable.join("; "))}.`)}

    ${header("BALANCES")}
    <div style="font-size:11px; font-weight:800; color:${TREASURY_LABEL}; margin-top:5px;">${esc(balances.headline)}</div>
    ${dim(esc(balances.detail))}

    ${header("COMPANY")}
    ${
      // What the company below rests on, when it is the policy cache alone.
      // Every HELD binding state withholds this block; only an empty slot lets
      // the freely writable policy name the company — which makes deleting
      // the binding a hostile peer's cheapest move, so the fallback says what
      // it is rather than looking like an anchored one.
      scope.note ? dim(esc(scope.note)) : ""
    }
    ${
      scope.warning
        ? dim(esc(scope.warning))
        : showPolicy
        ? (() => {
            const b = boardView(showPolicy.policy);
            const classes = shareClassViews(
              showPolicy.policy, CLASS_PAGE, treasuryClassOffset,
            );
            // The clamped value, so a policy that shrank under the offset
            // leaves the reader on a real page rather than one press from
            // nowhere. Read back rather than recomputed: the view already
            // did the clamping and this must not disagree with it.
            treasuryClassOffset = classes.startIndex;
            return `<div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:5px;">
                <span style="font-size:11px; font-weight:800; color:#f0c060;">Board: ${b.threshold} of ${b.signers} must approve</span>
                ${badge("board", b.trust)}
              </div>
              ${row("Policy version", `${b.policyVersion}`)}
              ${row("Fee ceiling per spend", esc(b.maxFee))}
              <div style="font-size:10px; color:${TREASURY_LABEL}; margin-top:5px;">Policy fingerprint</div>
              <div style="font-size:8.5px; color:#f0c060; margin-top:2px; word-break:break-all; user-select:all;" title="Select to copy — compare every character against the chain">${esc(showPolicy.policyHash)}</div>
              ${classes.items
                .map((c) =>
                  row(
                    `Share class · ${esc(c.id)}`,
                    `${c.votesPerWholeShare} vote${c.votesPerWholeShare === 1 ? "" : "s"} per share${c.grantsRoomAccess ? " · room access" : ""}`,
                  ),
                )
                .join("")}
              ${
                classes.truncated
                  ? `${dim(
                      `Showing share classes ${classes.startIndex + 1}–${classes.startIndex + classes.items.length} of ${classes.total}. How many a policy declares is chosen by whoever wrote it.`,
                    )}
                    <div style="display:flex; gap:6px; margin-top:6px;">
                      ${
                        classes.startIndex > 0
                          ? `<div data-treasury-action="classes-prev" role="button" tabindex="0" aria-label="Previous page of share classes"
                               style="font-size:9px; font-weight:700; color:#f0c060; cursor:pointer; padding:4px 8px; border:1px solid rgba(212,168,75,0.3); border-radius:5px;">‹ PREVIOUS PAGE</div>`
                          : ""
                      }
                      ${
                        classes.hasMore
                          ? `<div data-treasury-action="classes-next" role="button" tabindex="0" aria-label="Next page of share classes"
                               style="font-size:9px; font-weight:700; color:#f0c060; cursor:pointer; padding:4px 8px; border:1px solid rgba(212,168,75,0.3); border-radius:5px;">NEXT PAGE ›</div>`
                          : ""
                      }
                    </div>`
                  : ""
              }
              ${dim(esc(b.note))}`;
          })()
        : // A badge here too. Every other cache-backed panel carries one, and
          // this branch is where the panel is LEAST certain — an absent policy
          // and one the device refused should not both be silent about how
          // much checking happened.
          (() => {
            const held = policyStatus === "too-large" || policyStatus === "unreadable";
            const tag = !readable
              ? { ...trustTag("absent"), detail: "No lookup was possible, so nothing is known either way." }
              : held
                ? {
                    ...trustTag("unverified"),
                    label: "UNREAD",
                    detail:
                      policyStatus === "too-large"
                        ? "A policy is held here, but this device would not read it: it is larger than this device is willing to process."
                        : "A policy is held here, but this device could not make sense of it.",
                  }
                : trustTag("absent");
            return `<div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:5px;">
                <span style="font-size:11px; font-weight:800; color:#f0c060;">${
                  !readable
                    ? "Company details unavailable"
                    : held
                      ? "Company policy cannot be read"
                      : "No company policy"
                }</span>
                ${badge("policy", tag)}
              </div>
              ${dim(
                !readable
                  ? "Company details cannot be read on this device, so nothing is known about the company either way."
                  // A record this device declined to read is NOT an absent
                  // record. The size cap is a local display decision, so a
                  // policy that is perfectly valid on the wire can trip it —
                  // and answering that with "none cached" would deny a policy
                  // the room is holding.
                  : policyStatus === "too-large"
                    ? "A company policy is held in this room, but it is too large for this device to read. That is this device's limit, not a fault in the record."
                    : policyStatus === "unreadable"
                      ? "A company policy is held in this room, but this device cannot make sense of it — wrong shape, wrong network, or damaged."
                      : "No company policy cached in this room yet.",
              )}`;
          })()
    }

    ${header(`PROPOSALS${rows.length ? ` · ${rows.length}` : ""}`)}
    ${
      rows.length
        ? rows
            .map(
              (r) => `<div data-treasury-action="open" data-proposal-id="${esc(r.proposalId)}" role="button" tabindex="0"
                aria-label="${esc(`${r.kindLabel}, policy version ${r.policyVersion}. ${r.phaseLabel}.${r.clockSourceLabel ? ` Clocks ${r.clockSourceLabel.toLowerCase()}.` : ""} ${r.clockTrust.label}: ${r.clockTrust.detail}`)}"
                style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:6px; padding:6px 8px; border:1px solid rgba(212,168,75,0.2); border-radius:6px; cursor:pointer; font-size:10px;">
                <span style="min-width:0;">
                  <span style="font-weight:700; color:#f0c060;">${esc(r.kindLabel)}</span>
                  <span style="display:block; font-size:8.5px; color:${TREASURY_MUTED};">${esc(r.shortId)} · policy v${r.policyVersion}</span>
                </span>
                <span style="flex-shrink:0; font-size:9px; color:${TREASURY_LABEL}; text-align:right;">
                  ${esc(r.phaseLabel)}<br />${badge(null, r.clockTrust)}
                  ${
                    // Both clock paths badge as UNVERIFIED — correctly, since
                    // both rest on peer-written inputs. Without the source
                    // beside it, a window copied wholesale from another player
                    // read exactly like one worked out here.
                    r.clockSourceLabel
                      ? `<br /><span style="font-size:8px; color:${TREASURY_MUTED};">${esc(r.clockSourceLabel)}</span>`
                      : ""
                  }
                </span>
              </div>`,
            )
            .join("") +
          dim(
            heightSource === "peer-reported"
              ? `Where each one sits on its clocks is worked out from a height another player reported (${formatHeight(height ?? 0)}) — this device has not checked it.`
              : "This device has no chain height, so these are listed without saying which window each is in.",
          )
        : scoped.otherCompanies > 0
          ? "" // records exist; the line below explains why none are listed
          : dim(
              !readable
                ? "Proposals cannot be read on this device, so none can be listed — that is not the same as there being none."
                : truncated
                  ? // The scan stopped before the end of the map, so "none"
                    // is a claim this screen cannot make.
                    "No proposals were found in the part of this room's records that was read, and the rest was not looked at."
                  : // PAGE-LOCAL counts, not `matched`. matched is every key
                    // across every page, so a final page of rejects used to
                    // claim that records shown perfectly well on earlier pages
                    // were unreadable.
                    page.rejected + page.refusedTooLarge > 0
                    ? `No proposals could be listed on this page. ${page.rejected + page.refusedTooLarge} record${page.rejected + page.refusedTooLarge === 1 ? " here is" : "s here are"} held but could not be read.`
                    : "No proposals in this room's records yet.",
            )
    }
    ${
      // Both counts, rendered independently and whether or not any row
      // survived. Gating them on `rows.length > 0` hid them exactly when a
      // page was all failures, and gating on the company filter hid them
      // whenever the surviving rows belonged to another company — the two
      // cases where the player most needs to know something was dropped.
      page.refusedTooLarge > 0
        ? dim(
            `${page.refusedTooLarge} record${page.refusedTooLarge === 1 ? " on this page was" : "s on this page were"} too large for this device to read, so ${page.refusedTooLarge === 1 ? "it is" : "they are"} not listed. That is this device's limit, not a fault in the records.`,
          )
        : ""
    }
    ${
      page.rejected > 0
        ? dim(
            `${page.rejected} record${page.rejected === 1 ? " on this page is" : "s on this page are"} held but could not be made sense of — wrong shape, wrong network, or a signature that did not check out — so ${page.rejected === 1 ? "it is" : "they are"} not listed.`,
          )
        : ""
    }
    ${
      // Worded "in this room", not "on this page": unlike the two counts
      // above, this one is found while walking the WHOLE map, and a map-wide
      // figure under a page-local heading would be its own small dishonesty.
      page.malformedKeys > 0
        ? dim(
            `${page.malformedKeys} entr${page.malformedKeys === 1 ? "y is" : "ies are"} filed in this room under a name too long to belong to any proposal, so ${page.malformedKeys === 1 ? "it was" : "they were"} not read at all.`,
          )
        : ""
    }
    ${
      // A different claim from "there is another page", and the stronger one:
      // the search that BUILDS the pages stopped early, so paging cannot be
      // relied on to reach what it missed. Said plainly rather than folded
      // into the ordinary partial-list note, which would present a record
      // nothing can reach as merely one that is further along.
      page.discoveryCutShort
        ? dim(
            "This room holds more entries than this device will search in one go, so there may be proposals here that paging cannot reach.",
          )
        : ""
    }
    ${
      // A way to actually reach what the page does not show. Without this the
      // partial-list warning told the player their view was incomplete and
      // offered them nothing to do about it — which is what made a small
      // junk flood enough to hide every real proposal.
      pagerNeeded(page, LIST_CHECKS, treasuryListCursors)
        ? `${dim(
            `Showing records ${pageRange(page, LIST_CHECKS)} held under this room's proposal keys. Only this page was read.`,
          )}
          <div style="display:flex; gap:6px; margin-top:6px;">
            ${
              // Neutral labels. Pages are ordered by record key, which is a
              // content hash — so the previous page is not the earlier one in
              // any sense a player would mean, and "EARLIER" implied a
              // chronology this ordering does not have. Rows WITHIN a page are
              // sorted by acceptance height; across pages there is no time
              // order at all.
              treasuryListCursors.length > 1
                ? `<div data-treasury-action="page-prev" role="button" tabindex="0" aria-label="Previous page of proposals"
                     style="font-size:9px; font-weight:700; color:#f0c060; cursor:pointer; padding:4px 8px; border:1px solid rgba(212,168,75,0.3); border-radius:5px;">‹ PREVIOUS PAGE</div>`
                : ""
            }
            ${
              lastListNext !== null
                ? `<div data-treasury-action="page-next" role="button" tabindex="0" aria-label="Next page of proposals"
                     style="font-size:9px; font-weight:700; color:#f0c060; cursor:pointer; padding:4px 8px; border:1px solid rgba(212,168,75,0.3); border-radius:5px;">NEXT PAGE ›</div>`
                : ""
            }
          </div>`
        : ""
    }
    ${
      // Page-local, and said so. `scoped` is built from this page's items, so
      // "held in this room" made a partial count sound like the room's total —
      // and on a multi-page list it under-reports, which is the same shape of
      // false certainty as the counts above.
      scoped.scopeUnknown && scoped.otherCompanies > 0
        ? dim(
            `${scoped.otherCompanies} proposal${scoped.otherCompanies === 1 ? "" : "s"} on this page ${scoped.otherCompanies === 1 ? "is" : "are"} held without company details, so there is no way to tell whose ${scoped.otherCompanies === 1 ? "it is" : "they are"} and ${scoped.otherCompanies === 1 ? "it is" : "they are"} not listed.`,
          )
        : scoped.otherCompanies > 0
          ? dim(
              `${scoped.otherCompanies} proposal${scoped.otherCompanies === 1 ? "" : "s"} on this page belong${scoped.otherCompanies === 1 ? "s" : ""} to a different company and ${scoped.otherCompanies === 1 ? "is" : "are"} not listed here.`,
            )
          : ""
    }
    ${
      truncated
        ? dim(
            "This room holds more records than were read for this screen, so the list is partial and in no particular order.",
          )
        : ""
    }

    <div class="ssf-badge-row" style="display:flex; align-items:center; gap:6px; margin-top:12px;">
      <span style="font-size:10px; font-weight:800; letter-spacing:1px; color:${TREASURY_LABEL};">CHAIN VIEW</span>
      ${badge("sync", sync.trust)}
    </div>
    ${
      // WHICH network these records are pinned to, named on the one panel
      // that is about chain trust. `label` was documented as player-facing
      // and configured through VITE_SSF_TREASURY_NETWORK, but nothing read
      // it — so the option changed nothing a player could see, and a build
      // pinned to a test network looked exactly like one pinned to the real
      // one. For a screen about money that is the distinction most worth
      // showing. The unconfigured case keeps its fuller explanation in the
      // banner above and is not repeated here.
      net.configured ? row("Records pinned to", esc(net.label)) : ""
    }
    ${
      // The pin ITSELF, not only its name. `label` is an operator's free-text
      // string with no tie to the genesis the cache is pinned to, so two
      // builds pinned to different networks under one label looked identical
      // on screen, and a build with only the required genesis set read
      // "Records pinned to configured network" — a row naming no network at
      // all. Shown in full and selectable, like the policy fingerprint above,
      // because a shortened hash cannot be compared against anything.
      net.configured && net.genesisChallenge
        ? `<div style="font-size:10px; color:${TREASURY_LABEL}; margin-top:5px;">Network genesis</div>
           <div style="font-size:8.5px; color:#f0c060; margin-top:2px; word-break:break-all; user-select:all;" title="Select to copy — compare every character against your own node's network">${esc(net.genesisChallenge)}</div>`
        : ""
    }
    ${row("This device", "not verifying")}
    ${
      !sync.readable
        ? row("Another player reports", "not read")
        : sync.peerClaim
          ? row(
              "Another player reports",
              `${esc(sync.peerClaim)}${sync.peerHeight !== null ? ` · ${formatHeight(sync.peerHeight)}` : ""}`,
            )
          // "nothing" only when the slot is genuinely empty. A held-but-
          // unreadable claim gets its own wording, or this row would flatly
          // contradict the UNREAD badge the panel just rendered.
          : syncResult?.status === "unreadable"
            ? row("Another player reports", "something unreadable")
            : row("Another player reports", "nothing")
    }
    ${dim("Reports from other players are shown as claims only — your own node's view is what will decide, once that lane ships.")}`;
}

// ── 🚀 VENTURES app (#68) ────────────────────────────────────────────────────
// The list: the player's COMPANIES (companyView.ts has those, and each one's
// page) and REAL ESTATE, every module they have the deed of, with a page for
// each: the company it is lent to, docked links, HAND OVER THE DEED (in person,
// at the module, two-tap confirm), TRANSFER OFFER.
// Plain-language rule: deeds/shares/companies only — no chain jargon.

/** 🏠 Which deed detail is open ('' = none) — exclusive with a company's page. */
let deedDetailRoomId = "";
/** The hand-over of a deed: who is picked in the list, the key of theirs that
 *  CONFIRM shows once a first click armed it, and why nothing came of the last
 *  try. Any repaint keeps it, or the list would fall back to its first player
 *  right before a click lands — only back/open and another pick start over.
 *  🔏 Anybody in the room can write over a player's key there, and the deed
 *  goes to a key: another one than was shown gets nothing. */
let deedHandover: { to: string; key?: string; note?: string } = { to: "" };
// ── 🏠 REAL ESTATE (#68) — personal deeds, harvested by visitation ──────────

/** Is the CURRENT room's `roomInfo.owner` value ME, personally? Deliberately
 *  the RAW owner — NOT the `ownsOrMay` gate: a deed belongs to the personal
 *  owner alone (a company that it is lent to has no say over the deed).
 *  🔒 #141: legacy 'Local-Clone' rooms
 *  no longer count as mine — they counted as EVERYONE's — matching
 *  `categorizeRoom`, which now files them as 'visited'. */
// 📺 #186: the room's TVs, as the phone remote and the leave hand-back see them.
function roomTvIds(): string[] {
  return FURNITURE.filter((i) => isTvKind(i.kind)).map((i) => i.id);
}
function tvLabelFor(itemId: string): string {
  return tvLabel(FURNITURE.find((i) => i.id === itemId)?.kind);
}
/** Installed on the theatre (setTvTheatreDeps) so every way the picture
 *  goes up — the room tick, the IR blaster — applies the same round-trip
 *  lead. */
function tvTheatreDeps() {
  return { rttMs: () => networkProvider.stats().rttMs };
}
// 🕹 #193: the room's arcade cabinets, as the leave stand-up sees them.
function roomArcadeIds(): string[] {
  return FURNITURE.filter((i) => ARCADE_CABINET_KINDS.has(i.kind)).map((i) => i.id);
}

/** The picture up on a set: only for a set still in THIS room, with the
 *  TV drive armed. The blaster's keys can outlive their set by up to a
 *  second (the phone repaints on a timer), and the callbacks stay reachable
 *  through a room leave's awaited flush after the teardown closed the
 *  theatre — opening then would make a theatre no room tick ever closes. */
function openTvTheatreIfPresent(itemId: string): boolean {
  if (!tvDriveArmed() || !roomTvIds().includes(itemId)) return false;
  openTvTheatre(itemId);
  return true;
}

function currentRoomDeedIsMine(): boolean {
  // The decision lives in roomOwner.ts so it can be unit-tested; this wrapper
  // supplies the live getters, exactly as ownsOrMay does.
  //
  // ⚠️ `ownerKeyB64` is passed as a LOOKUP, never as a resolved key. #141's
  // invariant is that the legacy marker must never be RESOLVED — `players` is
  // peer-written and the marker is used as a KEY into it, so resolving it here
  // and handing the result over would reopen the hole with roomOwner.ts still
  // looking correct. isDeedHolder calls this only after refusing the marker.
  return isDeedHolder(
    yjsSync?.doc.getMap("roomInfo").get("owner") as string | undefined,
    {
      playerId: getPlayerId(),
      identityPub: getIdentityPub(),
      deedOwner: deedOwnerHere(),
      ownerKeyB64: playerKey,
    },
  );
}

/** Visitation harvest (the atlas pattern): the room we're IN
 *  upserts a deed when it names us personal owner, and drops out when it
 *  names someone else. Called at the T0 seam and from the roomInfo/players
 *  observers (the owner value lands async with the sync).
 *  🏘️ Where another computer of the player's says otherwise (myModules.ts), the
 *  copy of the room on this one may be from before: then it decides nothing,
 *  until the rest of it comes. */
function syncDeedsLedgerFromCurrentRoom(): void {
  const roomId = activeBootstrap?.roomId;
  if (!roomId || !yjsSync) return;
  keepHomeFresh(); // 🏠 the same observers bring a new name of the player's home
  const ownerVal = yjsSync.doc.getMap("roomInfo").get("owner") as
    | string
    | undefined;
  // Owner not synced yet ⇒ decide NOTHING (never drop a deed on stale silence).
  if (typeof ownerVal !== "string" || !ownerVal) return;
  const mine = currentRoomDeedIsMine();
  const listed = myModule(getIdentityPub(), roomId, Date.now());
  const current = copyIsCurrent(yjsSync.doc, listed);
  // 🔏 By its deed the module is nobody's that this game can tell: a newer one
  // wrote on in it, or somebody took it out. That is not to say it is somebody
  // else's. The first line of one that the player made, their key signs again.
  if (deedOwnerHere() === null) {
    if (current && listed?.is !== "gone" && roomStateArrivedNow()) beginDeed(yjsSync.doc, roomId, activeBootstrap?.roomKeyB64);
    return;
  }
  if (!current && mine !== (listed?.is !== "gone")) return;
  const by = current ? ownerWrite(yjsSync.doc) : listed?.by;
  if (!mine) {
    // One that is off the list already goes by this write from now on: another
    // computer may have it as theirs from a change of owner in between.
    if (listed || myDeeds().some((d) => d.roomId === roomId)) giveUpModule(roomId, by);
    return;
  }
  const name =
    (yjsSync.doc.getMap("roomInfo").get("name") as string | undefined) ||
    "Module";
  const deed: DeedEntry = {
    roomId,
    name,
    lastSeen: Date.now(),
    pub: getIdentityPub(),
  };
  upsertDeed(deed);
  const way = listed?.key ? {} : moduleWay(roomId);
  listModule({ ...moduleOf(deed), ...way, by });
  // 🔏 One from before signed deeds gets its own, with the first line that only
  // this player can sign. Not by a copy of the room that may be from before
  // they gave it away.
  if (current && roomStateArrivedNow()) beginDeed(yjsSync.doc, roomId, activeBootstrap?.roomKeyB64);
}

/** The key in a player's entry in the room the player is in, if a deed can be
 *  given to it. */
function deedRecipientKey(playerId: string): string | undefined {
  const entry = yjsSync?.doc.getMap("players").get(playerId) as
    | Partial<PlayerEntry>
    | undefined;
  const key = entry?.keyB64;
  return typeof key === "string" && isDeedKey(key) ? key : undefined;
}

/** The deed hand-over: a line on the room's signed deed that gives it to the
 *  recipient's key (roomDeedDoc.ts), and `roomInfo.owner` to match. Gated to
 *  the room's RAW personal owner, and the recipient
 *  must hold a KEYED players entry in THIS doc (they've been here; every
 *  owner surface resolves their pub through that entry). All the room's
 *  standing records — passes, policies — ride along; the new owner can change
 *  them. A company that it was lent to has it no more. `to`: the key the player was
 *  shown, which has to be the recipient's still. */
function executeDeedHandover(toPlayerId: string, to: string): boolean {
  if (!yjsSync || !activeBootstrap?.roomId) return false;
  if (!currentRoomDeedIsMine()) return false;
  if (!toPlayerId || toPlayerId === getPlayerId()) return false;
  if (deedRecipientKey(toPlayerId) !== to) return false;
  const { doc, roomId } = yjsSync;
  if (deedIn(doc, roomId)?.co) return false; // 🚀 the company's: they only keep it
  doc.transact(() => {
    giveDeed(doc, roomId, to, activeBootstrap?.roomKeyB64);
    doc.getMap("roomInfo").set("owner", toPlayerId);
  });
  return true;
}

// ── 📤 Transfer offers — phone-side glue (offers.ts owns the artifact) ───────

/** REDEEM box state — module-level so it survives repaints AND app re-opens:
 *  the flow is paste → travel to the asset → redeem, and a phone toggle or a
 *  remote doc change landing mid-journey must not eat the pasted offer. */
let offerRedeemRaw = "";
let offerRedeemNote = "";
/** Feedback line for the cut-an-offer block (copied / saved / refused). */
let offerCutNote = "";
/** 🤝 The nonce of a co-present settle request I (the receiver) have posted and
 *  am waiting on — module state so the preview keeps showing "waiting" across
 *  repaints and app re-opens until it flips to settled/refused. */
let offerCopresentPending = "";
/** 🤝 Nonces the maker's client is actively settling — guards double-settle
 *  (re-entrant observer fires); claimed synchronously before the first await. */
const copresentHandled = new Set<string>();
/** 🤝 Nonces already announced to the maker (one chat-bubble ping per request). */
const copresentPinged = new Set<string>();
/** 🤝 Teardown for THIS room's settleReq observer (re-wired every join). */
let settleReqUnsub: (() => void) | null = null;

/** Maker: one chat-bubble ping when a NEW pending request for one of my offers
 *  lands — so I notice even without the VENTURES app open. */
function notifyNewCopresentRequests(): void {
  if (!yjsSync) return;
  const myPub = getIdentityPub();
  for (const { nonce, req } of listSettleRequests(yjsSync.doc)) {
    if (req.status !== "pending" || copresentPinged.has(nonce)) continue;
    const offer = decodeOffer(req.offer);
    if (!offer || offer.asset.kind !== "deed" || offer.makerPub !== myPub)
      continue;
    copresentPinged.add(nonce);
    logToPhoneSystem(
      `🤝 ${req.requesterName} is here and wants ${offer.asset.roomName || "your module"} — settle it in VENTURES.`,
    );
  }
}

// ── 🤝 Co-present settlement (owner request): the maker hands a deed over from
//    a shared room when the receiver can't travel to the subject module. The
//    maker's client reaches the module with its OWN saved pass (instant-only —
//    if it can't, the request is refused "unreachable"). ────────────────────

/** Read a player's keyed entry from the CURRENT room doc, as the portable owner
 *  record to carry into the module (the name↔key cert is room-agnostic). */
const delay = (ms: number) =>
  new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * Open a room's doc in the BACKGROUND (its own provider + YjsSync, the
 * roomPasses.warm pattern), run `fn` against the synced doc, let the write
 * flush, then tear it all down. Returns fn's result, or null if the room can't
 * be reached / never delivered its owner. `seed` is the maker's OWN saved pass
 * for the module (no seed ever comes from the offer).
 *
 * A settle must judge the module's owner from NETWORK truth, so this
 * DELIBERATELY does not restore the local room-cache snapshot — a stale cached
 * owner could otherwise pass settleDeedInDoc's owner-match and double-spend a
 * deed that changed hands elsewhere. It also always waits for a fresh sync
 * (not gated on owner being empty), and refuses (null) if the owner never
 * arrives rather than acting on a blank doc.
 */
async function withBackgroundRoom<T>(
  seed: string,
  fn: (doc: Y.Doc) => T,
): Promise<T | null> {
  const decoded = decodeBootstrapInput(seed);
  if (!decoded) return null;
  let provider: NetworkProvider | null = null;
  let sync: YjsSync | null = null;
  let cache: RoomCacheHandle | null = null;
  try {
    const boot = await resolveBridgeBootstrap(decoded);
    provider = new NetworkProvider();
    await provider.connect(boot);
    const channel = await provider.openChannel("ysync");
    sync = new YjsSync({
      roomId: boot.roomId,
      channel,
      ...ysyncSigner(),
      bootRecord: () => provider!.getBootRecord(),
    });
    // NOTE: no restoreRoomSnapshot — the owner-match must see network truth.
    // The node hosts the maker's module, so its first answer is the room's
    // state (`routeRoomReady` with hostedHere).
    const maker = sync;
    cache = attachRoomCache(sync.doc, boot.roomId, () => true, () => routeRoomReady(maker, true));
    await sync.start();
    // Converge with the node (which hosts the maker's module), then ALWAYS
    // pull once more and wait — the first SyncStep2 can reflect a partially
    // synced replica, so this maximizes the chance of the freshest owner.
    await Promise.race([sync.whenServerSynced, delay(8000)]);
    sync.resync();
    await delay(2000);
    // Refuse rather than act on a doc whose owner never arrived (a blank owner
    // would make settleDeedInDoc bail, but be explicit).
    if (!sync.doc.getMap("roomInfo").get("owner")) return null;
    const result = fn(sync.doc);
    cache.flushNow(); // persist locally
    await delay(1800); // no send-confirmation API — let the write reach the node
    return result;
  } catch (e) {
    console.warn("[copresent] background room open failed:", e);
    return null;
  } finally {
    try {
      cache?.detach();
    } catch {
      /* ignore */
    }
    try {
      await sync?.stop();
    } catch {
      /* doc may be gone */
    }
    try {
      await provider?.disconnect();
    } catch {
      /* transport may be gone */
    }
  }
}

/**
 * Maker side: settle a co-present request. Verifies the offer is genuinely mine
 * and unspent, reads the requester's keyed entry from the shared room, reaches
 * the subject module (its current doc if I'm in it, else my saved pass in the
 * background), hands the deed over, and marks the request settled/refused.
 */
async function executeCopresentSettle(nonce: string): Promise<void> {
  if (!yjsSync || copresentHandled.has(nonce)) return;
  // Capture the request's OWN doc — the resolution (and any teardown check)
  // must target THIS room even if the maker changes rooms during the
  // background settle, or the receiver is never told the deed moved.
  const roomDoc = yjsSync.doc;
  const roomId = activeBootstrap?.roomId ?? ""; // the room the request lives in (verify runs before any await)
  const req = readSettleRequest(roomDoc, nonce);
  if (!req || req.status !== "pending") return;
  copresentHandled.add(nonce); // claim it — released in finally so a retry can re-run
  const alive = () => !(roomDoc as { isDestroyed?: boolean }).isDestroyed;
  const resolve = (status: "settled" | "refused", error?: string) => {
    if (alive()) resolveSettleRequest(roomDoc, nonce, status, error);
  };
  try {
    const offer = decodeOffer(req.offer);
    if (!offer || offer.asset.kind !== "deed") {
      resolve("refused", "That offer no longer reads as a deed transfer.");
      return;
    }
    // The request's map key MUST be the offer's own nonce — otherwise a present
    // client could pair a victim's signed tuple with a different offer.
    if (offer.nonce !== nonce) {
      resolve("refused", "This request does not match its offer.");
      return;
    }
    if (offer.makerPub !== getIdentityPub()) {
      resolve("refused", "That is not your offer to settle.");
      return;
    }
    // Trust boundary: the owner comes from the SIGNED request (proves the
    // receiver holds the key + signed for THIS room/nonce), NOT from an
    // attacker-writable players lookup.
    const owner = verifiedRequestOwner(roomId, nonce, req);
    if (!owner) {
      resolve(
        "refused",
        "The request could not be verified — ask them to send it again.",
      );
      return;
    }
    // Directed offers: the proven key must be the one it was made out to.
    if (offer.toPub && offer.toPub !== owner.keyB64) {
      resolve("refused", "This offer is made out to someone else.");
      return;
    }

    const moduleId = offer.asset.roomId;
    // Reachable module: I'm standing in it, or I hold a saved pass for it.
    if (moduleId === activeBootstrap?.roomId) {
      const r = settleDeedInDoc(roomDoc, offer, owner);
      resolve(r.ok ? "settled" : "refused", r.ok ? undefined : r.error);
      if (r.ok) {
        logToPhoneSystem(
          `🤝 Handed ${offer.asset.roomName || "the module"} to ${owner.name}.`,
        );
        syncDeedsLedgerFromCurrentRoom();
      }
      return;
    }
    const seed = passSeed(moduleId);
    if (!seed) {
      resolve(
        "refused",
        `Can't reach ${offer.asset.roomName || "that module"} from here — keep a pass to it in your room list to settle remotely.`,
      );
      return;
    }
    logToPhoneSystem(
      `🤝 Settling ${offer.asset.roomName || "the module"} for ${owner.name}…`,
    );
    let by: string | undefined;
    const result = await withBackgroundRoom(seed, (doc) => {
      const settled = settleDeedInDoc(doc, offer, owner);
      by = ownerWrite(doc);
      return settled;
    });
    if (!result) {
      resolve(
        "refused",
        `Couldn't reach ${offer.asset.roomName || "the module"} to settle — try again in a moment.`,
      );
      return;
    }
    resolve(
      result.ok ? "settled" : "refused",
      result.ok ? undefined : result.error,
    );
    if (result.ok) {
      logToPhoneSystem(
        `🤝 Handed ${offer.asset.roomName || "the module"} to ${owner.name}.`,
      );
      giveUpModule(moduleId, by); // I no longer own it — drop it from my REAL ESTATE list
    }
  } finally {
    // Release the latch so a genuine RE-ASK (new pending request for this nonce)
    // can be settled; an already-resolved request short-circuits on status.
    copresentHandled.delete(nonce);
  }
}

// Dev-only test handle for the co-present machinery (like __ssfDoc / __ssfIdentity —
// dev-phase posture; stripped from production builds).
if (import.meta.env.DEV) {
  (window as unknown as { __ssfCopresentTest?: unknown }).__ssfCopresentTest = {
    withBackgroundRoom,
    executeCopresentSettle,
  };
}

/** Bearer where nobody is named: the first redeemer takes it, exactly a Chia offer file. */
const parseOfferRecipient = (value: string): { toPub?: string } => (value.startsWith("pub:") ? { toPub: value.slice(4) } : {});

const OFFER_TTL_CHOICES = [
  { value: "1d", label: "good 1 day", ms: 24 * 60 * 60 * 1000 },
  { value: "7d", label: "good 7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  { value: "30d", label: "good 30 days", ms: 30 * 24 * 60 * 60 * 1000 },
] as const;

function offerTtlMs(value: string): number {
  return (
    OFFER_TTL_CHOICES.find((c) => c.value === value)?.ms ??
    OFFER_TTL_CHOICES[1].ms
  );
}

function offerExpiresIn(ts: number): string {
  const ms = ts - Date.now();
  if (ms <= 0) return "expired";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  if (d > 0) return `${d}d ${h}h left`;
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}m left` : `${Math.max(1, m)}m left`;
}

/** COPY / SAVE of a deed's offer. */
function shipOffer(offer: TransferOffer, mode: "copy" | "save"): void {
  recordOfferMade(offer);
  const encoded = encodeOffer(offer);
  if (mode === "copy") {
    offerCutNote =
      "📋 Offer signed and copied — send it to the recipient any way you like.";
    navigator.clipboard?.writeText(encoded).then(undefined, () => {
      // Post-repaint fallback note (the repaint already painted the optimistic one).
      const note = document.getElementById("offer-cut-note");
      if (note) note.textContent = "Copy failed — use 💾 SAVE FILE instead.";
    });
  } else {
    offerCutNote =
      "💾 Offer signed and saved as a file — send it to the recipient.";
    const blob = new Blob([encoded], { type: "text/plain" });
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob),
      download: offerFileName(offer),
    });
    a.click();
    URL.revokeObjectURL(a.href);
  }
}

/** OFFERS OUT rows for one deed.
 *  `atAsset` = standing in the settlement doc: marks are live and ✗ REVOKE works. */
function offersOutRows(
  match: (o: TransferOffer) => boolean,
  atAsset: boolean,
  esc: (s: string) => string,
  pill: string,
): string {
  const rows = offersMade().filter((e) => match(e.offer));
  if (!rows.length) return "";
  const items = rows
    .map(({ offer }) => {
      const mark = atAsset ? offerMark(offer) : null;
      const status = mark
        ? mark.status === "redeemed"
          ? `✓ redeemed by ${esc(mark.byName || "a clone")}`
          : "✗ revoked"
        : offerExpiresIn(offer.expiresAt);
      const to = offer.toPub
        ? `to ${esc(listContacts().find((c) => c.pub === offer.toPub)?.name ?? contactFingerprint(offer.toPub))}`
        : "⚠ bearer";
      const live = !mark && offer.expiresAt > Date.now();
      return `<div style="display:flex; align-items:center; gap:4px; margin-top:4px; font-size:9px;">
      <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">📤 the deed ${to} · <span style="color:rgba(212,168,75,0.7);">${status}</span></span>
      ${live ? `<button type="button" data-venture-action="offer-recopy" data-nonce="${esc(offer.nonce)}" style="${pill}" title="copy again">📋</button>` : ""}
      ${atAsset && !mark ? `<button type="button" data-venture-action="offer-revoke" data-nonce="${esc(offer.nonce)}" style="${pill} background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;" title="revoke">✗</button>` : ""}
    </div>`;
    })
    .join("");
  return `<div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95); margin-top:12px;">OFFERS OUT</div>${items}${atAsset ? "" : '<div style="font-size:9px; color:rgba(212,168,75,0.65); margin-top:2px;">Revoking is done standing at the asset.</div>'}`;
}

/** What the pages about companies have to know of where the player is (companyView.ts). */
function companiesHere(): Here {
  const doc = yjsSync?.doc;
  const room = yjsSync?.roomId ?? "";
  const people = [...(doc?.getMap("players") ?? [])].flatMap(([id, raw]) => {
    const key = deedRecipientKey(id);
    const name = (raw as Partial<PlayerEntry>).name;
    return key && key !== getIdentityPub() ? [{ key, name: typeof name === "string" && name ? name : "Unknown-Clone" }] : [];
  });
  return {
    room,
    name: (doc?.getMap("roomInfo").get("name") as string | undefined) || "Module",
    mine: doc !== undefined && currentRoomDeedIsMine(),
    deed: doc ? deedIn(doc, room)?.head : undefined,
    people,
    myName: getPlayerName(),
  };
}

function renderVenturesApp(): void {
  const view = document.getElementById("phone-app-ventures");
  if (!view) return;
  // Readable default: template lines without an explicit color used to
  // inherit BLACK on the near-black screen (cap-table names, property rows).
  view.style.color = "#e8d5a3";
  if (!view.dataset.wired) {
    view.dataset.wired = "1";
    // What is typed or picked survives repaints, which any news brings.
    view.addEventListener("input", (e) => {
      if (companyTyped(e.target as HTMLInputElement)) renderVenturesApp();
    });
    view.addEventListener("change", (e) => {
      const sel = e.target as HTMLSelectElement | null;
      if (sel?.id === "deed-transfer-to") {
        const { key, note } = deedHandover;
        deedHandover = { to: sel.value };
        if (key || note) renderVenturesApp(); // that was about the other one
      }
    });
    view.addEventListener("click", (e) => {
      const own = (e.target as HTMLElement).closest<HTMLElement>("[data-company-act]");
      if (own) {
        const before = openCompany();
        companyTap(own.dataset, companiesHere(), (text) => void navigator.clipboard?.writeText(text).catch(() => { /* not allowed */ }), renderVenturesApp);
        renderVenturesApp();
        if (openCompany() !== before) view.scrollTop = 0;
        return;
      }
      const el = (e.target as HTMLElement).closest<HTMLElement>(
        "[data-venture-action]",
      );
      if (!el) return;
      const action = el.dataset.ventureAction;
      const myPub = getIdentityPub();
      if (action === "back") {
        deedDetailRoomId = "";
        deedHandover = { to: "" };
        offerCutNote = "";
      } else if (action === "deed-open") {
        deedDetailRoomId = el.dataset.id ?? "";
        closeCompany();
        deedHandover = { to: "" };
        offerCutNote = "";
      } else if (action === "deed-transfer") {
        const { to, key: shown } = deedHandover;
        const key = deedRecipientKey(to);
        if (!key) {
          deedHandover = {
            to: "",
            note: to ? "hand-over refused — recipient must have visited this room" : "Choose who gets it first.",
          };
        } else if (!shown) {
          deedHandover = { to, key }; // first click ARMS; the repaint shows CONFIRM
        } else if (executeDeedHandover(to, shown)) {
          deedHandover = { to: "" };
          deedDetailRoomId = "";
          syncDeedsLedgerFromCurrentRoom(); // drops the deed we just handed over
        } else {
          deedHandover = {
            to,
            note: "Nothing was handed over: this player's key in here is another one now. Ask them about it before you try again.",
          };
        }
      } else if (action === "deed-offer-copy" || action === "deed-offer-save") {
        // 📤 Sign a deed transfer offer — creation is doc-free (works held-
        // from-afar too); validity proves itself at redemption.
        const d = myDeeds().find((e) => e.roomId === deedDetailRoomId);
        const sel = document.getElementById(
          "deed-offer-to",
        ) as HTMLSelectElement | null;
        const ttlSel = document.getElementById(
          "deed-offer-ttl",
        ) as HTMLSelectElement | null;
        if (!d || !sel || !sel.value) return;
        const offer = makeOffer(
          { kind: "deed", roomId: d.roomId, roomName: d.name },
          getPlayerName(),
          parseOfferRecipient(sel.value),
          { ttlMs: offerTtlMs(ttlSel?.value ?? "7d") },
        );
        shipOffer(offer, action === "deed-offer-copy" ? "copy" : "save");
      } else if (action === "offer-recopy") {
        const entry = offersMade().find(
          (e) => e.offer.nonce === el.dataset.nonce,
        );
        if (entry) {
          offerCutNote = "📋 Offer copied again.";
          navigator.clipboard?.writeText(entry.encoded).then(undefined, () => {
            const note = document.getElementById("offer-cut-note");
            if (note)
              note.textContent =
                "Copy failed — clipboard permission was denied.";
          });
        }
      } else if (action === "offer-revoke") {
        // Standing in the settlement doc (the button only renders there) —
        // the mark kills the string wherever it landed.
        const entry = offersMade().find(
          (e) => e.offer.nonce === el.dataset.nonce,
        );
        if (entry && revokeOffer(entry.offer, getPlayerName())) {
          dropOfferMade(entry.offer.nonce);
          offerCutNote =
            "✗ Offer revoked — the copied string is dead wherever it landed.";
        }
      } else if (action === "offer-check") {
        const input = document.getElementById(
          "offer-redeem-input",
        ) as HTMLTextAreaElement | null;
        offerRedeemRaw = input?.value.trim() ?? "";
        const company = companyInLink(offerRedeemRaw); // 🚀 somebody sent where its book is to be found
        if (company) lookFor(company);
        offerRedeemNote = company
          ? "🔎 Looking for that company. It shows up at the top once somebody who is in it plays at the same time as you."
          : offerRedeemRaw && !decodeOffer(offerRedeemRaw)
            ? "That reads neither as a transfer offer nor as a company's link. Check that all of it was pasted."
            : "";
        if (company) offerRedeemRaw = "";
      } else if (action === "offer-clear") {
        offerRedeemRaw = "";
        offerRedeemNote = "";
      } else if (action === "offer-redeem") {
        const offer = decodeOffer(offerRedeemRaw);
        if (!offer) return;
        const result = redeemDeedOffer(offer, {
          currentRoomId: activeBootstrap?.roomId ?? "",
          myPlayerId: getPlayerId(),
          myPub,
          myName: getPlayerName(),
        });
        if (result.ok) {
          offerRedeemRaw = "";
          offerRedeemNote = "🖋 The deed is yours — recorded at the module.";
          syncDeedsLedgerFromCurrentRoom();
          logToPhoneSystem(offerRedeemNote);
        } else {
          offerRedeemNote = result.error;
        }
      } else if (action === "offer-copresent") {
        // 🤝 Receiver: ask the co-present maker to hand the deed over here. The
        // request is SIGNED (proves I hold the key it will land on), so a third
        // party writing the shared settleReq map can't dictate the new owner.
        const offer = decodeOffer(offerRedeemRaw);
        if (
          !offer ||
          offer.asset.kind !== "deed" ||
          !yjsSync ||
          !activeBootstrap?.roomId
        )
          return;
        postSettleRequest(
          yjsSync.doc,
          offer.nonce,
          buildSettleRequest(
            activeBootstrap.roomId,
            offer.nonce,
            offerRedeemRaw.trim(),
            getPlayerId(),
            getPlayerName(),
          ),
        );
        offerCopresentPending = offer.nonce;
        // offerRedeemNote is esc()'d at render — keep it raw here.
        offerRedeemNote = `Asked ${offer.makerName || "the maker"} to hand it over — waiting for them to settle.`;
      } else if (action === "offer-copresent-cancel") {
        // Receiver: withdraw a pending ask.
        if (yjsSync && offerCopresentPending)
          clearSettleRequest(yjsSync.doc, offerCopresentPending);
        offerCopresentPending = "";
        offerRedeemNote = "";
      } else if (action === "offer-copresent-ack") {
        // Receiver: acknowledge a settled/refused request (clears it from the doc).
        if (yjsSync && el.dataset.nonce)
          clearSettleRequest(yjsSync.doc, el.dataset.nonce);
        offerCopresentPending = "";
        offerRedeemRaw = "";
        offerRedeemNote = "";
      } else if (action === "copresent-settle") {
        // 🤝 Maker: hand the deed over (reaches the module in the background).
        const nonce = el.dataset.nonce;
        if (nonce) void executeCopresentSettle(nonce);
      } else if (action === "copresent-dismiss") {
        // Maker: decline a request (marks it refused for the receiver).
        const nonce = el.dataset.nonce;
        if (nonce && yjsSync) {
          copresentHandled.add(nonce);
          resolveSettleRequest(
            yjsSync.doc,
            nonce,
            "refused",
            "The maker declined for now.",
          );
        }
      }
      renderVenturesApp();
    });
  }

  const myPub = getIdentityPub();
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const pill = PILL;
  const ttlOptions = OFFER_TTL_CHOICES.map(
    (c) =>
      `<option value="${c.value}"${c.value === "7d" ? " selected" : ""}>${c.label}</option>`,
  ).join("");
  const currentRoomId = activeBootstrap?.roomId ?? null;
  const here = companiesHere();
  const company = companyPage(here);
  if (company !== null) {
    paint(view, company);
    return;
  }

  // ── 🏠 Deed detail screen (REAL ESTATE) ──
  const deedDetail = deedDetailRoomId
    ? myDeeds().find((e) => e.roomId === deedDetailRoomId)
    : undefined;
  if (deedDetailRoomId && !deedDetail) deedDetailRoomId = ""; // handed over / dropped — fall to the list
  if (deedDetail) {
    const isHere = deedDetail.roomId === currentRoomId;
    // Live doc values when standing in the module; harvested snapshot otherwise.
    const name = isHere
      ? (yjsSync?.doc.getMap("roomInfo").get("name") as string | undefined) ||
        deedDetail.name
      : deedDetail.name;
    const lent = (isHere ? companyHere() : lentTo(deedDetail.roomId))?.name;
    const isTheirs = isCompanys(deedDetail.roomId); // 🚀 not lent, but the company's own
    const dockedLinks = Object.keys(
      readAtlas()[deedDetail.roomId]?.doors ?? {},
    ).length;
    // 🔏 roomDeed.ts, in words. From afar there is no room to look it up in.
    const signedBy = deedOwnerHere();
    const signed = signedBy === myPub && isTheirs
      ? "🔏 By the deed in this module it belongs to the company."
      : signedBy === myPub
      ? "🔏 The deed in this module is signed with your key. Nobody can take the module or give it away without it."
      : signedBy === null
        ? ownerGateRefusal("", "change")
        : "The deed in this module is not signed yet. The game does that by itself once everything in here has loaded.";

    let transferBlock = "";
    if (isTheirs) {
      transferBlock = "";
    } else if (isHere && currentRoomDeedIsMine()) {
      // Recipients: every KEYED players entry in this doc except me, on my
      // other computers too — they have been here, so their pub resolves on
      // every owner surface.
      const { to, key: shown, note = "" } = deedHandover;
      const options: string[] = [];
      let armed = "";
      yjsSync?.doc.getMap("players").forEach((raw, id) => {
        const key = deedRecipientKey(id);
        if (id === getPlayerId() || !key || key === myPub) return;
        const p = raw as Partial<PlayerEntry>;
        const nm =
          typeof p.name === "string" && p.name ? p.name : "Unknown-Clone";
        if (id === to && key === shown)
          armed = `Hand this module to ${nm} (key ${contactFingerprint(key)})? Tap CONFIRM to sign the deed over.`;
        options.push(
          `<option value="${esc(id)}"${id === to ? " selected" : ""}>${esc(nm)}</option>`,
        );
      });
      transferBlock = options.length
        ? `<div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95); margin-top:12px;">HAND OVER THE DEED</div>
           <div style="display:flex; gap:4px; margin-top:4px;">
             <select id="deed-transfer-to" style="flex:1; min-width:0; font-size:9px; padding:4px 6px; background:rgba(0,0,0,0.35); border:1px solid rgba(212,168,75,0.25); border-radius:5px; color:#f0c060;"><option value="">Choose who gets it</option>${options.join("")}</select>
             <button type="button" data-venture-action="deed-transfer" style="${pill}${armed ? " background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;" : ""}">${armed ? "⚠ CONFIRM" : "🖋 HAND OVER"}</button>
           </div>
           <div id="deed-transfer-note" style="font-size:9px; color:#ffb300; margin-top:3px; min-height:10px;">${esc(armed || note)}</div>
           <div style="font-size:9px; color:rgba(212,168,75,0.65);">The new owner takes the module as it stands — passes and door policies ride along.${lent ? ` It is no longer lent to 🚀 ${esc(lent)} then.` : ""} You cannot take a deed back.</div>`
        : '<div style="font-size:9px; color:rgba(212,168,75,0.65); margin-top:10px;">No one to hand the deed to yet — the recipient must visit this module once (their key signs into the room record).</div>';
    } else if (!isHere) {
      transferBlock = `<div style="font-size:9px; color:rgba(212,168,75,0.65); margin-top:10px;">The deed is kept at the module — travel there to hand it over in person, or cut a transfer offer below. Recorded ${new Date(deedDetail.lastSeen).toLocaleDateString()}.</div>`;
    }

    // ── 📤 TRANSFER OFFER — the remote path: sign it here (works held-from-
    //    afar; creation is doc-free), send it anywhere, the recipient redeems
    //    standing in this module. Any hand-over meanwhile voids it.
    let offerBlock = "";
    if (!isTheirs && (!isHere || currentRoomDeedIsMine())) {
      const recipients: string[] = [];
      for (const c of listContacts())
        recipients.push(
          `<option value="pub:${esc(c.pub)}">👤 ${esc(c.name)}</option>`,
        );
      recipients.push(
        '<option value="bearer">⚠ anyone who holds it (bearer)</option>',
      );
      const lentWarning = lent
        ? `<div style="font-size:9px; color:#ffb300; margin-top:3px;">This module is lent to 🚀 ${esc(lent)}. That ends as it changes hands.</div>`
        : "";
      offerBlock = `
        <div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95); margin-top:12px;">TRANSFER OFFER</div>
        <div style="display:flex; gap:4px; margin-top:4px;">
          <select id="deed-offer-to" style="${FIELD}">${recipients.join("")}</select>
          <select id="deed-offer-ttl" style="${FIELD} flex:0 0 auto; width:auto;">${ttlOptions}</select>
        </div>
        <div style="display:flex; gap:4px; margin-top:4px;">
          <button type="button" data-venture-action="deed-offer-copy" style="${pill}">📋 COPY OFFER</button>
          <button type="button" data-venture-action="deed-offer-save" style="${pill}">💾 SAVE FILE</button>
        </div>
        <div id="offer-cut-note" style="font-size:9px; color:#ffb300; margin-top:3px; min-height:10px;">${esc(offerCutNote)}</div>
        ${lentWarning}
        <div style="font-size:9px; color:rgba(212,168,75,0.65); margin-top:2px;">Signs a transfer of this deed as a gift. Send the copied offer any way you like — the recipient redeems it standing in this module, no need to be online together. You can revoke it there any time; handing the deed over meanwhile voids it.</div>`;
    }
    const offersOut = offersOutRows(
      (o) => o.asset.kind === "deed" && o.asset.roomId === deedDetail.roomId,
      isHere,
      esc,
      pill,
    );
    // Free auditability: the module's own `offers` map is its transfer history.
    const historyRows = isHere
      ? listOfferMarks()
          .filter((r) => r.mark.kind === "deed" && r.mark.status === "redeemed")
          .slice(0, 5)
          .map(
            (r) =>
              `<div style="font-size:9px; color:rgba(212,168,75,0.7); margin-top:3px;">🖋 ${new Date(r.mark.at).toLocaleDateString()} — deed claimed by ${esc(r.mark.byName || "a clone")} <span style="color:rgba(212,168,75,0.5);">${esc(contactFingerprint(r.mark.byPub))}</span></div>`,
          )
          .join("")
      : "";
    const historyBlock = historyRows
      ? `<div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95); margin-top:12px;">TRANSFER HISTORY</div>${historyRows}`
      : "";

    paint(view, `
      <button type="button" data-venture-action="back" style="${pill} margin-bottom:8px;">← REAL ESTATE</button>
      <div style="font-size:14px; font-weight:800; color:#f0c060;">🏠 ${esc(name)}</div>
      <div style="font-size:9px; color:rgba(212,168,75,0.8); margin-top:2px;">DEED · ${esc(plainRoomName(deedDetail.roomId))} · ${isHere ? "you are here" : "held from afar"}</div>
      ${isHere ? `<div style="font-size:9px; color:rgba(212,168,75,0.8); margin-top:4px;">${signed}</div>` : ""}
      <div style="font-size:10px; margin-top:10px;">${isTheirs ? `🚀 It belongs to <b>${esc(lent ?? "a company")}</b>, and you keep it for them: you say who gets in. Its managers say who builds and flies here, and only its shareholders can sell it.` : lent ? `🚀 Lent to <b>${esc(lent)}</b>. Its managers say who builds and flies here. You can take it back on its page.` : isHere && signedBy === null ? "" : "Yours alone. Lend it to a company of yours, on that one's page, and others can build and fly here, too."}</div>
      ${dockedLinks > 0 ? `<div style="font-size:10px; margin-top:4px;">🚪 ${dockedLinks} docked link${dockedLinks === 1 ? "" : "s"}</div>` : ""}
      ${transferBlock}
      ${offerBlock}
      ${offersOut}
      ${historyBlock}
    `);
    return;
  }

  // ── 🏠 REAL ESTATE — every module you personally own (deeds ledger) ──
  const deeds = myDeeds().sort(
    (a, b) =>
      Number(b.roomId === currentRoomId) - Number(a.roomId === currentRoomId) ||
      b.lastSeen - a.lastSeen,
  );
  const deedRows = deeds.map((d) => {
    const isHere = d.roomId === currentRoomId;
    const name = isHere
      ? (yjsSync?.doc.getMap("roomInfo").get("name") as string | undefined) ||
        d.name
      : d.name;
    const lent = lentTo(d.roomId)?.name;
    const tag = lent ? `🚀 ${esc(lent)}` : "YOURS";
    return row(`data-venture-action="deed-open" data-id="${esc(d.roomId)}"`, `🏠 ${esc(name)}`, tag, isHere);
  });

  // ── 📤 REDEEM AN OFFER — the app's front door for incoming transfers.
  //    Paste anywhere; the preview is signed truth; the REDEEM button lights
  //    up only standing in the module. The pasted string lives in module state so travelling
  //    there (repaints, phone toggles) never eats it.
  const pending = offerRedeemRaw ? decodeOffer(offerRedeemRaw) : null;
  let redeemBody = "";
  if (pending) {
    const what =
      pending.asset.kind === "deed"
        ? `🏠 the deed to <b>${esc(pending.asset.roomName || "a module")}</b>`
        : `🚀 <b>${pending.asset.count}</b> share${pending.asset.count === 1 ? "" : "s"} of <b>${esc(pending.asset.ventureName)}</b>`;
    const toMe = !pending.toPub || pending.toPub === myPub;
    const toLine = pending.toPub
      ? pending.toPub === myPub
        ? "made out to <b>you</b>"
        : "made out to <b>someone else</b>"
      : pending.toVentureId
        ? `made out to 🚀 ${esc(pending.toVentureName ?? "a company")}`
        : "⚠ bearer — whoever holds it may take it";
    const settleHere = pending.asset.kind === "deed" && pending.asset.roomId === currentRoomId;
    const mark = settleHere ? offerMark(pending) : null;
    const dead =
      outdated(pending) ??
      (pending.expiresAt <= Date.now()
        ? "This offer has expired."
        : mark
          ? mark.status === "redeemed"
            ? "Already redeemed."
            : "Revoked by the maker."
          : "");
    const whereLine = settleHere
      ? "✓ you are standing at the module"
      : pending.asset.kind === "deed" && !dead
        ? `travel to <b>${esc(pending.asset.roomName || readAtlas()[pending.asset.roomId]?.name || "the module")}</b> to redeem`
        : "";
    // 🤝 CO-PRESENT: a deed offer to me that I can't settle here, but whose
    // MAKER has been in THIS room — ask them to hand it over from where we
    // both stand (they reach the module with their own pass). Live status of
    // my pending ask rides the shared doc.
    let makerHere = false;
    if (pending.asset.kind === "deed" && !settleHere && !dead && toMe) {
      yjsSync?.doc.getMap("players").forEach((raw) => {
        if ((raw as Partial<PlayerEntry>).keyB64 === pending.makerPub)
          makerHere = true;
      });
    }
    const myReq =
      offerCopresentPending === pending.nonce && yjsSync
        ? readSettleRequest(yjsSync.doc, pending.nonce)
        : null;
    if (offerCopresentPending === pending.nonce && !myReq)
      offerCopresentPending = ""; // request gone (expired)
    let copresentBlock = "";
    if (myReq) {
      copresentBlock =
        myReq.status === "settled"
          ? `<div style="margin-top:6px; font-size:9px; color:#69f0ae;">🖋 ${esc(pending.asset.kind === "deed" ? pending.asset.roomName || "The module" : "It")} is yours — the maker handed it over. Ask them for a pass if you'd like to visit.
             <div style="margin-top:4px;"><button type="button" data-venture-action="offer-copresent-ack" data-nonce="${esc(pending.nonce)}" style="${pill}">OK</button></div></div>`
          : myReq.status === "refused"
            ? `<div style="margin-top:6px; font-size:9px; color:#ff8a80;">${esc(myReq.error || "The maker didn't settle it.")}
             <div style="margin-top:4px;"><button type="button" data-venture-action="offer-copresent-ack" data-nonce="${esc(pending.nonce)}" style="${pill}">OK</button></div></div>`
            : `<div style="margin-top:6px; font-size:9px; color:rgba(212,168,75,0.8);">⏳ Waiting for ${esc(pending.makerName || "the maker")} to settle it here…
             <div style="margin-top:4px;"><button type="button" data-venture-action="offer-copresent-cancel" style="${pill}">CANCEL</button></div></div>`;
    }
    const askButton =
      makerHere && !myReq && pending.asset.kind === "deed"
        ? `<button type="button" data-venture-action="offer-copresent" style="${pill} background:rgba(0,230,118,0.08); border-color:rgba(0,230,118,0.3); color:#69f0ae;">🤝 ASK ${esc((pending.makerName || "MAKER").toUpperCase())} TO HAND IT OVER</button>`
        : "";
    redeemBody = `
      <div style="border:1px solid rgba(212,168,75,0.25); border-radius:8px; padding:8px 10px; margin-top:6px; font-size:10px;">
        <div>${what} — a <b>gift</b>${pending.price > 0 ? ' <span style="color:#ff8a80;">(asks a price — priced offers arrive with the Registry)</span>' : ""}</div>
        <div style="margin-top:3px;">from ${esc(pending.makerName || "a clone")} <span style="color:rgba(212,168,75,0.6);">${esc(contactFingerprint(pending.makerPub))}</span> · ${toLine}</div>
        <div style="margin-top:3px; color:rgba(212,168,75,0.8);">${offerExpiresIn(pending.expiresAt)} ${whereLine && ` · ${whereLine}`}${makerHere && !settleHere ? " · 🤝 the maker is in this room" : ""}</div>
        ${dead ? `<div style="margin-top:3px; color:#ff8a80;">${esc(dead)}</div>` : ""}
        ${copresentBlock}
        <div style="display:flex; gap:4px; margin-top:6px;">
          ${settleHere && !dead && toMe ? `<button type="button" data-venture-action="offer-redeem" style="${pill} background:rgba(0,230,118,0.10); border-color:rgba(0,230,118,0.35); color:#69f0ae;">🖋 REDEEM</button>` : ""}
          ${askButton}
          <button type="button" data-venture-action="offer-clear" style="${pill}">CLEAR</button>
        </div>
      </div>`;
  } else {
    redeemBody = `
      <textarea id="offer-redeem-input" rows="2" placeholder="paste a transfer offer (ssf://offer?…) or a company's link (ssf://company?…)" style="width:100%; box-sizing:border-box; margin-top:4px; font-size:9px; padding:4px 6px; background:rgba(0,0,0,0.35); border:1px solid rgba(212,168,75,0.25); border-radius:5px; color:#f0c060; resize:none;">${esc(offerRedeemRaw)}</textarea>
      <div style="margin-top:4px;"><button type="button" data-venture-action="offer-check" style="${pill}">🔎 LOOK</button></div>`;
  }
  const redeemBlock = `
    <div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95); margin-top:14px;">PASTE AN OFFER OR A LINK</div>
    ${redeemBody}
    <div style="font-size:9px; color:#ffb300; margin-top:3px; min-height:10px;">${esc(offerRedeemNote)}</div>`;

  // 🤝 Maker's inbox: co-present hand-over requests for MY deed offers. A
  // pending one shows HAND IT OVER (when I can reach the module — I'm in it or
  // hold a pass) / DECLINE; settled/refused ones linger briefly as receipts.
  const inboxReqs = yjsSync
    ? listSettleRequests(yjsSync.doc)
        .map(({ nonce, req }) => ({
          nonce,
          req,
          offer: decodeOffer(req.offer),
        }))
        .filter(
          (x) =>
            x.offer &&
            x.offer.asset.kind === "deed" &&
            x.offer.makerPub === myPub,
        )
    : [];
  const inboxBlock = inboxReqs.length
    ? `<div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95); margin-top:14px;">HAND-OVER REQUESTS</div>
       ${inboxReqs
         .map(({ nonce, req, offer }) => {
           const mod =
             offer && offer.asset.kind === "deed"
               ? offer.asset.roomName || "your module"
               : "your module";
           if (req.status === "pending") {
             const reachable =
               !!offer &&
               offer.asset.kind === "deed" &&
               (offer.asset.roomId === (activeBootstrap?.roomId ?? "") ||
                 !!passSeed(offer.asset.roomId));
             return `<div style="border:1px solid rgba(212,168,75,0.2); border-radius:8px; padding:8px 10px; margin-top:6px; font-size:10px;">
          <div>👤 <b>${esc(req.requesterName)}</b> wants 🏠 ${esc(mod)}</div>
          ${reachable ? "" : '<div style="margin-top:3px; font-size:9px; color:#ff8a80;">Keep a pass to that module in your room list to settle it from here.</div>'}
          <div style="display:flex; gap:4px; margin-top:6px;">
            ${reachable ? `<button type="button" data-venture-action="copresent-settle" data-nonce="${esc(nonce)}" style="${pill} background:rgba(0,230,118,0.10); border-color:rgba(0,230,118,0.35); color:#69f0ae;">🖋 HAND IT OVER</button>` : ""}
            <button type="button" data-venture-action="copresent-dismiss" data-nonce="${esc(nonce)}" style="${pill} background:rgba(255,23,68,0.10); border-color:rgba(255,23,68,0.35); color:#ff8a80;">DECLINE</button>
          </div></div>`;
           }
           return `<div style="font-size:9px; color:rgba(212,168,75,0.7); margin-top:4px;">${req.status === "settled" ? "🖋" : "✗"} ${esc(mod)} — ${req.status === "settled" ? `handed to ${esc(req.requesterName)}` : "declined"}</div>`;
         })
         .join("")}`
    : "";

  paint(view, `
    <div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95);">YOUR COMPANIES</div>
    ${companyRows()}
    ${heading("REAL ESTATE")}
    ${deedRows.length ? deedRows.join("") : '<div style="font-size:10px; color:rgba(212,168,75,0.7); margin-top:6px;">No deeds yet — modules you personally own list here after you visit them.</div>'}
    ${inboxBlock}
    ${redeemBlock}
    ${companyBlocks(here)}
    <div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.95); margin-top:14px;">COMPANY</div>
    <div data-phone-app="treasury" role="button" tabindex="0" aria-label="Open the company Treasury"
      style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:6px; padding:8px 10px; border:1px solid rgba(212,168,75,0.25); border-radius:6px; cursor:pointer;">
      <span style="font-size:10px; font-weight:700; color:#f0c060;">🏦 TREASURY</span>
      <span style="font-size:9px; color:${TREASURY_MUTED};">board · proposals · funding ›</span>
    </div>
  `);
}

// ── 🤝 ROOM HOLDERS section (roomHolders.ts) — lives in the ACCESS app ───────
// Nobody is picked: every computer that has loaded this room holds a copy and
// serves it. The section shows who the room lists and carries the one switch
// that keeps this computer off the list. It grants nothing and gates nothing.

/** A holder's display name: the players entry whose key filed the record. */
function holderNameOf(pub: string): string {
  const players = yjsSync?.doc.getMap("players");
  if (players) {
    for (const raw of players.values()) {
      const entry = raw as { keyB64?: unknown; name?: unknown } | null;
      if (entry && entry.keyB64 === pub && typeof entry.name === "string" && entry.name) return entry.name;
    }
  }
  return "Unknown-Clone";
}

function renderRoomHoldersSection(): void {
  const accessView = document.getElementById("phone-app-access");
  if (!accessView) return;
  let section = document.getElementById("access-holders-section");
  if (!section) {
    section = document.createElement("div");
    section.id = "access-holders-section";
    section.style.cssText =
      "margin-top:14px; padding-top:10px; border-top:1px solid rgba(212,168,75,0.14); font-size:10px;";
    accessView.appendChild(section);
    // Delegated (bound once; survives re-renders).
    section.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-holder-action]");
      if (!el || el.dataset.holderAction !== "toggle") return;
      if (nodeIsUnlisted()) return; // 🧪 a test's node: the player's switch is left as it is
      const on = !listsMyComputer();
      setListsThisComputer(holderSwitchStore(), on);
      // Storage that took the word is the word; where it is closed, this page keeps it.
      listComputerHere = listsThisComputer(holderSwitchStore()) === on ? null : on;
      refileHolderNode(); // files, or takes down, this computer's record now
      void networkProvider.refreshRoomCap(); // 📋 and the node's entry in every room's list
      holderHintMemo = null;
      renderRoomHoldersSection();
    });
  }

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const pill =
    "display:inline-block; padding:2px 8px; border-radius:6px; font-size:9px; font-weight:700; cursor:pointer; background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.3); color:#f0c060;";
  const roomId = activeBootstrap?.roomId ?? "";
  const listed = listsMyComputer();
  const holders = roomId ? holdersHere(roomId, roomOwnerInfo(roomId).ownerPub) : [];
  // By the node a record names, not by the key that filed it: one identity
  // can play on two computers, and the other one's record is not this one's.
  const mine = holders.some(holderIsThisComputer);
  // The room's list on the DHT (ssf-p2p-node/src/room_list.rs) is open to
  // whoever has the room's key, and the welcome room's ships in the game.
  const whoSees = roomId && roomId === DEFAULT_STATION.welcomeRoomId ? "anyone who has the game" : "whoever has a pass to this room";

  const header = `<div style="font-size:10px; font-weight:800; letter-spacing:1px; color:rgba(212,168,75,0.6);">🤝 ROOM HOLDERS <span style="font-weight:400; color:rgba(212,168,75,0.4);">· who serves this room</span></div>
    <div style="font-size:8.5px; color:rgba(212,168,75,0.4); margin-top:2px;">Every computer that has loaded this room keeps a copy and hands it to visitors, so the room still loads while the owner's computer is off. Nobody is picked. Passes name the owner's computer and the ${MAX_HOLDER_HINTS - 1} most recent others, and ${whoSees} can see which of these computers are online now. The switch below keeps yours off.</div>`;

  const shown = holders.slice(0, MAX_HOLDER_HINTS);
  const rows = shown
    .map(
      (h) => `
    <div style="margin-top:5px; color:#00e676; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="key ${esc(h.pub)}">✔ ${esc(holderNameOf(h.pub))} <span style="color:rgba(212,168,75,0.4);">${esc(h.pub.slice(0, 8))}</span>${holderIsThisComputer(h) ? ' <span style="color:rgba(0,230,118,0.6);">(your computer)</span>' : ""}</div>`,
    )
    .join("");
  const more =
    holders.length > shown.length
      ? `<div style="margin-top:5px; color:rgba(212,168,75,0.4);">and ${holders.length - shown.length} more</div>`
      : "";

  let status: string;
  if (nodeIsUnlisted()) status = "Your computer is not listed: its node was started for a test (SSF_UNLISTED), and the switch below does nothing until it is started without that.";
  else if (!listed) status = "Your computer is not listed: the switch below is off.";
  else if (mine) status = holders.length > shown.length && !shown.some(holderIsThisComputer) ? "Your computer is listed too." : "";
  else if (!localFingerprint?.iroh_node_id) status = "Your game runs without a node of its own here, so it has no copy to hand on.";
  else if (holders.length === 0) status = "No computer is listed yet. Yours is listed once this room has finished loading.";
  else status = "Your computer is listed once this room has finished loading.";
  const statusLine = status
    ? `<div style="margin-top:6px; color:rgba(212,168,75,0.55);">${esc(status)}</div>`
    : "";

  const toggle = `<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:8px;">
      <span style="color:rgba(212,168,75,0.55);">List my computer in the rooms it holds</span>
      <button type="button" data-holder-action="toggle" aria-label="List my computer in the rooms it holds" aria-pressed="${listed}" style="${pill}${listed ? " background:rgba(0,230,118,0.10); border-color:rgba(0,230,118,0.35); color:#00e676;" : ""}">${listed ? "ON" : "OFF"}</button>
    </div>`;

  section.innerHTML = header + rows + more + statusLine + toggle;
}

// ── 💬 QUICK CHAT (owner request, v2: ON the phone) ──────────────────────────
// Enter (game focus) raises the SPACE PHONE ITSELF a sliver (`.peek` on the
// container — same slide transition as a full open): top bezel + a hint line
// + the chat field emerge at the bottom-right. Enter sends (the overhead
// bubble shows); Enter on a BLANK field slides the phone back down; Tab
// expands to the full phone on the CHAT app for history. The REAL #chat-form
// is REPARENTED into a peek slot under the bezel (its submit listener travels
// with it — the settings de-overlay pattern), so send behavior is identical
// in both homes. v1 was a separate lookalike mini bar; the owner wanted the
// phone itself to do the peeking.

let miniChatOpen = false;

/** The peek slot sits INSIDE the phone, directly under the top bezel, so the
 *  `.peek` sliver shows exactly bezel + hint + field. Created once; clicks
 *  already stay off the canvas via the container's own click guard. */
function phonePeekSlot(): HTMLDivElement | null {
  let slot = document.getElementById(
    "phone-peek-chat",
  ) as HTMLDivElement | null;
  if (!slot) {
    const bezel = document.getElementById("phone-bezel");
    if (!bezel) return null;
    slot = document.createElement("div");
    slot.id = "phone-peek-chat";
    slot.innerHTML = `<div id="phone-peek-chat-hint">💬 QUICK CHAT · ENTER sends · blank ENTER closes · TAB full history</div>`;
    bezel.insertAdjacentElement("afterend", slot);
  }
  return slot;
}

function openMiniChat(): void {
  if (miniChatOpen) return;
  const form = document.getElementById("chat-form");
  const phone = document.getElementById("spacephone-container");
  const slot = phonePeekSlot();
  if (!form || !phone || !slot) return;
  miniChatOpen = true;
  slot.appendChild(form);
  phone.classList.add("peek");
  // preventScroll: focusing the input while the phone is still mid-slide
  // (offscreen) otherwise scrolls the WHOLE page up to reveal it — shifting
  // the game canvas 400+px and leaving the layout broken.
  (document.getElementById("chat-input") as HTMLInputElement | null)?.focus({
    preventScroll: true,
  });
}

function closeMiniChat(): void {
  if (!miniChatOpen) return;
  miniChatOpen = false;
  document.getElementById("spacephone-container")?.classList.remove("peek");
  // The form goes home under the messages list (its listeners travel with it).
  const form = document.getElementById("chat-form");
  const chatView = document.getElementById("phone-app-chat");
  if (form && chatView) chatView.appendChild(form);
  (document.getElementById("chat-input") as HTMLInputElement | null)?.blur();
}

function setupSpacePhoneOverlay() {
  // bootstrapNetworking() re-runs via the Retry-node / Use-link buttons;
  // guard so the Tab toggle and form submit listeners bind exactly once
  // (same pattern as networkPanelInitialized).
  if (phoneOverlayInitialized) return;
  phoneOverlayInitialized = true;

  // 💬 Overhead chat bubbles — live-closure deps (world/camera resolve lazily,
  // so init order doesn't matter; every getter null-guards). localPos is
  // shared with the robot-voice init below.
  const localPlayerPos = () => {
    try {
      return world?.getPlayer()?.getPosition() ?? null;
    } catch {
      return null;
    }
  };
  initChatBubbles({
    camera: () => (window as any).gameRenderer?.camera,
    localPos: localPlayerPos,
    remotes: () => {
      try {
        return world?.getRemoteAvatarSnapshots() ?? [];
      } catch {
        return [];
      }
    },
    zoomLevel: () => {
      const zv = (window as any).multiScaleZoom;
      return zv && typeof zv.getLevel === "function" ? zv.getLevel() : 2;
    },
  });

  // 🤖🔊 Robot voice (#77 small talk) — robot lines speak through the
  // speakers with distance falloff off the same localPos dep.
  initRobotVoice({ localPos: localPlayerPos });

  const container = document.getElementById("spacephone-container");
  const chatInput = document.getElementById("chat-input") as HTMLInputElement;
  const chatForm = document.getElementById("chat-form");
  const tipIndicator = document.getElementById("phone-tip-indicator");

  // 📱 Phone shell view router (issue #20 S1) — home screen + per-app views.
  // Policy: Tab always opens the phone to the HOME screen (deterministic,
  // one tap to any app) rather than restoring the last open view.
  type PhoneViewId =
    | "home"
    | "chat"
    | "contacts"
    | "bank"
    | "access"
    | "ventures"
    | "treasury"
    | "settings"
    | "setnet"
    | "setstats"
    | "tools"
    | "tv"
    | "camera"
    | "plans"
    | "pack"
    | "radio"
    | "vatask"
    | "travel";
  const phoneViewMeta: Record<
    PhoneViewId,
    { elId: string; title: string; subtitle: string }
  > = {
    home: {
      elId: "phone-home-screen",
      title: "📱 HOME",
      subtitle: "FurlongOS · Select App",
    },
    chat: {
      elId: "phone-app-chat",
      title: "👨‍🚀 CLONE CHAT",
      subtitle: "Room: Furlong Lobby",
    },
    contacts: {
      elId: "phone-app-contacts",
      title: "👥 CONTACTS",
      subtitle: "FurlongNet Directory",
    },
    bank: {
      elId: "phone-app-bank",
      title: "🏦 BANK",
      subtitle: "Furlong Credit Union",
    },
    access: {
      elId: "phone-app-access",
      title: "🚪 ACCESS",
      subtitle: "Room Passes · FurlongNet",
    },
    ventures: {
      elId: "phone-app-ventures",
      title: "🚀 VENTURES",
      subtitle: "Charters · Shares · Real Estate",
    },
    treasury: {
      elId: "phone-app-treasury",
      title: "🏦 TREASURY",
      subtitle: "Company · Board · Proposals",
    },
    settings: {
      elId: "phone-app-settings",
      title: "⚙️ SETTINGS",
      subtitle: "FurlongOS · System",
    },
    setnet: {
      elId: "phone-app-settings-network",
      title: "🌐 NETWORK",
      subtitle: "Settings · Node & Mesh",
    },
    setstats: {
      elId: "phone-app-settings-stats",
      title: "📊 STATS",
      subtitle: "Settings · Live Readout",
    },
    tools: {
      elId: "phone-app-tools",
      title: "🧰 TOOLS",
      subtitle: "FurlongOS · Utilities",
    },
    // 📡 #258: the IR blaster, the remote of every TV in the room.
    tv: {
      elId: "phone-app-tv",
      title: "📡 IR BLASTER",
      subtitle: "Tools · Aim at a TV",
    },
    // 📷 #319: the viewfinder and the film roll.
    camera: {
      elId: "phone-app-camera",
      title: "📷 CAMERA",
      subtitle: "Film roll · your last 20 shots",
    },
    // 🧭 Flight plans made on a computer desk's MAPS (flightPlansApp.ts), 🚕 and rides (ridesApp.ts).
    plans: {
      elId: "phone-app-plans",
      title: "🧭 PLANS",
      subtitle: "Flight plans · 🚕 rides",
    },
    // 🎒 What the player carries, and the room's crates (packApp.ts).
    pack: {
      elId: "phone-app-pack",
      title: "🎒 PACK",
      subtitle: "Your ore · crates in this room",
    },
    // 📻 The walkie talkie (radioApp.ts).
    radio: {
      elId: "phone-app-radio",
      title: "📻 RADIO",
      subtitle: "Nine channels · everybody on the station",
    },
    // 🧬 What BACK TO MY CLONE VAT asks before the trip (vatTrip.ts).
    vatask: {
      elId: "phone-app-vat-ask",
      title: "🧬 CLONE VAT",
      subtitle: "Access · Back to my clone vat",
    },
    // 🧭 The ways to a module that the player has a pass to (travelPlan.ts).
    travel: {
      elId: "phone-app-travel",
      title: "🧭 TRAVEL",
      subtitle: "Access · The ways there",
    },
  };
  /** Sub-views return to their parent on BACK instead of jumping home. */
  const phoneViewParent: Partial<Record<PhoneViewId, PhoneViewId>> = {
    setnet: "settings",
    setstats: "settings",
    // 🏦 The treasury opens from VENTURES (plan §11), so BACK returns there.
    treasury: "ventures",
    tv: "tools",
    vatask: "access",
    travel: "access",
  };

  // 📦 De-overlay (owner request): the Network Details, stats and room-info
  // boxes move OFF the screen overlay and INTO phone views — reparented at
  // runtime with their ids intact, so every live-updater (updateDebugHUD,
  // setNetworkRow, the room-name editor, chia toggle, RETRY) works unchanged.
  {
    const netHud = document.getElementById("network-details-hud");
    const netView = document.getElementById("phone-app-settings-network");
    if (netHud && netView) {
      netView.appendChild(netHud);
      // Inside the phone the panel is always expanded — the collapse chevron
      // was an overlay-space concern. (Its listener no-ops on a hidden button.)
      netHud.classList.remove("collapsed");
      const chevron = document.getElementById("network-details-toggle");
      if (chevron) chevron.style.display = "none";
    }
    const statsHud = document.getElementById("debug-hud");
    const statsView = document.getElementById("phone-app-settings-stats");
    if (statsHud && statsView) statsView.appendChild(statsHud);
    // 📟 Owner request: version + this device's mesh storage on the Stats
    // page, with a user-selectable disk budget. Honest numbers only: usage
    // comes from navigator.storage.estimate() (the browser store holding the
    // room docs on THIS device); the budget guides future pruning — nothing
    // is deleted automatically yet, and the panel says so.
    if (statsView) {
      const extras = document.createElement("div");
      extras.id = "ssf-stats-extras";
      extras.style.cssText =
        "padding:10px 12px; font-size:10px; color:#e8d5a3; display:flex; flex-direction:column; gap:6px;";
      extras.innerHTML = `
        <div style="display:flex; justify-content:space-between;">
          <span style="color:rgba(212,168,75,0.6); letter-spacing:1px;">VERSION</span>
          <span style="color:#f0c060; font-weight:800;">v${APP_VERSION}</span>
        </div>
        <div style="display:flex; justify-content:space-between; margin-top:4px;">
          <span style="color:rgba(212,168,75,0.6); letter-spacing:1px;">MESH STORAGE (THIS DEVICE)</span>
          <span id="ssf-disk-usage" style="color:#f0c060;">measuring…</span>
        </div>
        <div id="ssf-disk-bar" style="height:8px; border:1px solid rgba(212,168,75,0.25); border-radius:4px; overflow:hidden;">
          <div id="ssf-disk-bar-fill" style="height:100%; width:0%; background:#3E92B8;"></div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <span style="color:rgba(212,168,75,0.6); letter-spacing:1px;">DISK BUDGET</span>
          <select id="ssf-disk-budget" style="background:#0a1220; color:#e8d5a3; border:1px solid rgba(212,168,75,0.35); border-radius:4px; font-family:inherit; font-size:10px; padding:2px 6px;">
            <option value="250">250 MB</option>
            <option value="1000">1 GB</option>
            <option value="5000">5 GB</option>
            <option value="0">Unlimited</option>
          </select>
        </div>
        <div style="font-size:8.5px; color:rgba(212,168,75,0.4); line-height:1.5;">
          Room records sync to this device's browser store. The budget guides
          future clean-up — nothing is removed automatically yet.
        </div>`;
      statsView.appendChild(extras);
      const budgetSel =
        extras.querySelector<HTMLSelectElement>("#ssf-disk-budget");
      if (budgetSel) {
        budgetSel.value = localStorage.getItem("ssf-max-disk-mb") ?? "1000";
        budgetSel.addEventListener("change", () => {
          localStorage.setItem("ssf-max-disk-mb", budgetSel.value);
          void refreshStorageStats();
        });
      }
    }
    const roomHud = document.getElementById("room-info-hud");
    const accessView = document.getElementById("phone-app-access");
    if (roomHud && accessView)
      accessView.insertBefore(roomHud, accessView.firstChild);
  }
  let currentPhoneView: PhoneViewId = "home";
  const backBtn = document.getElementById("phone-back-btn");
  const appTitle = document.getElementById("phone-app-title");
  const appSubtitle = document.getElementById("phone-app-subtitle");

  const showPhoneView = (asked: PhoneViewId) => {
    // 👩‍🚀📻 On the chest of a space suit it is a radio, and the room's chat for whoever has no microphone (Dorkmo 2026-12-31: "the space
    // phone is unavailable due to being in a space suit").
    const onChest = suitOn() !== null;
    const id = onChest && asked !== "chat" ? "radio" : asked;
    currentPhoneView = id;
    (Object.keys(phoneViewMeta) as PhoneViewId[]).forEach((viewId) => {
      const el = document.getElementById(phoneViewMeta[viewId].elId);
      if (el) el.classList.toggle("active", viewId === id);
    });
    if (appTitle) appTitle.textContent = phoneViewMeta[id].title;
    if (appSubtitle) appSubtitle.textContent = onChest && id === "radio" ? "On the chest of your suit" : phoneViewMeta[id].subtitle;
    // Back chevron only makes sense inside an app view
    if (backBtn) backBtn.style.display = id === "home" || (onChest && id === "radio") ? "none" : "flex";
    if (id !== "vatask") vatAsker.stop();
    if (id === "travel") tendTravel();
    if (id === "home" || id === "access" || id === "vatask" || id === "travel") {
      paintVatButton();
      // Land focus in the view so its ↑/↓ traversal reaches the tiles and the
      // buttons without a pointer (Tab is the app's phone toggle, not a tab
      // stop). A phone put in a dock leaves the keys to the computer there.
      const view = document.getElementById(phoneViewMeta[id].elId);
      if (!isPhoneDocked() || container?.contains(document.activeElement)) view?.focus({ preventScroll: true });
    }
    // Chat input focus lives in the chat-view-open path (was: on phone open)
    if (id === "chat") {
      chatInput?.focus();
      // Hidden views report scrollHeight 0 — restore tail-scroll on re-entry
      const messages = document.getElementById("chat-messages-container");
      if (messages) messages.scrollTop = messages.scrollHeight;
    } else {
      chatInput?.blur();
    }
    // ACCESS (#52): MY PASS shows the CURRENT room — repaint on every open
    // (the per-join observers keep it live afterwards; this covers the
    // offline/pre-join state and the first open).
    if (id === "access") {
      refreshAccessRoomRow();
      renderRoomHoldersSection();
      // 🤝 A LET FRIENDS FIND ME armed on an earlier visit waits for no
      // one. Its last failure stays: a turn may have ended with the phone
      // put away, and the hint then sent the player here to read it. The
      // offer stands far down the view, so the view opens on it.
      findMeArmed = null;
      renderFindMe();
      bringFindMeIntoView();
    }
    if (id === "ventures") {
      closeCompany();
      deedDetailRoomId = "";
      deedHandover = { to: "" };
      renderVenturesApp();
    }
    if (id === "bank") {
      // 🏦 A CREATE armed on an earlier visit waits for no one: opening the
      // app starts from the switch, and an old failure is not news.
      bankWalletArmed = false;
      if (!bankWalletTurning) bankWalletError = null;
      // 🏦 BACK UP starts from the nag too: a panel left open on an earlier
      // visit is closed, its key forgotten, and a reveal still in flight is
      // dropped when it lands. Only a clipboard that may hold the words is
      // remembered, so its notice stays until it is dealt with.
      setBankBackup(resetBackupUi(bankBackup));
      renderBankApp();
      // 🏦 RECEIVE's balance is the wallet half of the faucet status answer:
      // ask the node once on open (the store's subscribers repaint the view
      // when the answer, or the failure to ask, lands).
      requestBankBalance();
      // Land focus in the view so its ↑/↓ traversal reaches COPY and REFRESH
      // without a pointer (Tab is the app's phone toggle, not a tab stop).
      const bv = document.getElementById("phone-app-bank");
      if (bv) {
        bv.setAttribute("tabindex", "-1");
        bv.focus({ preventScroll: true });
      }
    }
    if (id === "treasury") {
      treasuryDetailId = "";
      renderTreasuryApp();
      // Land focus in the view so its arrow-key traversal is reachable
      // without a pointer (Tab is the app's phone toggle, not a tab stop).
      const tv = document.getElementById("phone-app-treasury");
      if (tv) {
        tv.setAttribute("tabindex", "-1");
        tv.focus({ preventScroll: true });
      }
    }
    if (id === "contacts") refreshContactsApp();
    if (id === "setstats") void refreshStorageStats(); // 📟 live disk figures
    if (id === "setnet") {
      // ⛓️ A TURN CHIA OFF armed on an earlier visit waits for no one:
      // opening the view starts from the switch, and an old failure is not
      // news (the Bank's rule).
      chiaLaneArmed = false;
      if (!chiaLaneTurning) chiaLaneError = null;
      renderChiaLaneRow();
      // 📖 The same for a LIST ME armed on an earlier visit.
      listMeArmed = null;
      if (!listMeTurning) listMeError = null;
      renderListMeRow();
      // 🔦 And for a beacon armed on an earlier visit.
      beaconArmed = null;
      if (!beaconTurning) beaconError = null;
      renderBeaconRow();
      // 🔒 And for FAIR ONLY tables.
      fairOnlyArmed = null;
      if (!fairOnlyTurning) fairOnlyError = null;
      renderFairOnlyRow();
      // Land focus in the view so its ↑/↓ traversal reaches the CHIA switch
      // and every other control without a pointer (Tab is the app's phone
      // toggle, not a tab stop).
      const nv = document.getElementById("phone-app-settings-network");
      if (nv) {
        nv.setAttribute("tabindex", "-1");
        nv.focus({ preventScroll: true });
      }
    }
    // 📡 #258: the IR blaster, the remote of every set in the room. Repaints
    // itself on tv-map changes while active.
    if (id === "tv") {
      const view = document.getElementById("phone-app-tv");
      if (view) {
        renderTvPhoneApp(view, {
          tvs: () => roomTvIds().map((tvId) => ({ id: tvId, label: tvLabelFor(tvId) })),
          myPub: () => getIdentityPub(),
          myName: () => getPlayerName(),
          // The picture goes up on the set behind the phone, which stays open.
          openTheatre: (tvId) => { openTvTheatreIfPresent(tvId); },
          aim: () => {
            phoneOpener = null; // the room is where aiming leaves focus
            // A device still focused would take the click meant for a TV
            // (onCanvasClick releases it first). Let go now, with no ease:
            // nothing waits on the release.
            deviceFocus.forceRelease();
            closeMiniChat();
            startAiming();
          },
          resolveArchive: resolveArchiveFile,
        });
        // Land focus in the view (the treasury's rule): Tab is the phone's
        // toggle, not a tab stop, so the remote's controls are reached by
        // ↑/↓ from here, and a keyboard-only player can paste and PLAY.
        focusTvApp(view);
      }
    }
    // 🧭 The flight plans on the phone; ↑/↓ reach their buttons.
    if (id === "plans") {
      const view = document.getElementById("phone-app-plans");
      if (view) {
        renderPlansApp(view, plansFor);
        plansFor = {};
        view.focus({ preventScroll: true });
      }
    }
    if (id === "radio") {
      const view = document.getElementById("phone-app-radio");
      const [radio, sound] = [getRadio(), getRadioSound()];
      if (view && !(radio && sound)) view.textContent = "📻 There is no radio before you are in a room.";
      else if (view && radio && sound) {
        renderRadioApp(view, radio, sound);
        if (!isPhoneDocked() || container?.contains(document.activeElement)) view.focus({ preventScroll: true });
      }
    }
    // 🎒 The pack, and the crates here. One that was put down is there to see.
    if (id === "pack") {
      const view = document.getElementById("phone-app-pack");
      if (view) {
        renderPackApp(view, {
          find: (item) => world && (ON_WALLS.includes(item.kind) ? spotOnWall(world, item, window.gameRenderer?.camera.getWorldDirection(new THREE.Vector3())) : (item.kind === "knit-rug" ? spotForRug : spotFacingPlayer)(world, item)),
          foxAt: () => world?.getPlayer().getPosition() ?? null,
          // (In first person the view turns, and the fox doesn't.)
          findAhead: (item) => world && spotAhead(world, item, multiScaleZoom?.isFirstPersonSettled() ? window.gameRenderer?.camera.getWorldDirection(new THREE.Vector3()) : undefined),
          editsRoom: () => canEditRoom().ok,
          laysRugs: () => canEditRoom().ok && !world.around.barred("knit-rug"),
          hangsPosters: () => canEditRoom().ok,
          done: (text) => {
            putPhoneAway();
            showHint(text, 5000);
          },
          handedIn: (text) => {
            putPhoneAway();
            showHint(text, 6000);
            updateLocalPlayerEntry();
            window.setTimeout(updateLocalPlayerEntry, SAID_MS + 50);
          },
          pick: () => {
            putPhoneAway();
            arms?.choose();
          },
          jack: () => {
            putPhoneAway();
            void arms?.getJack();
          },
          people: othersToGive,
          findFor: spotForSack,
          findMat: (friend) => (item) => world && spotForMat(world, item, sideFor(getIdentityPub(), friend.key), foxOf(friend.key)),
          toMat: (mat) => {
            putPhoneAway();
            world.requestDeviceFocus(mat);
          },
          left: cargoLeft,
          fetch: (sack) => {
            putPhoneAway();
            goToSack(sack, world.getPlayer());
          },
          toCrate: (crate) => {
            putPhoneAway();
            world.requestDeviceFocus(crate);
          },
          roomName: (id) => (isDismantled(id) ? null : knownRoomName(id)),
          freeDrawer: () => world && freeDrawerNear(world.getPlayer().getPosition()),
          toDrawer: (berth) => {
            putPhoneAway();
            world.goToDrawer(berth);
          },
        }, giveTo);
        giveTo = null;
        view.focus({ preventScroll: true });
      }
    }
    // 📷 #319: the film roll; TAKE A PHOTO puts the viewfinder up.
    if (id === "camera") {
      const view = document.getElementById("phone-app-camera");
      if (view) {
        const open = cameraOpen;
        cameraOpen = {};
        renderCameraApp(view, { shoot: putCameraUp }, open);
        if (!open.focusShot) {
          view.setAttribute("tabindex", "-1");
          view.focus({ preventScroll: true });
        }
      }
    }
  };

  // 🎁 Whom the PACK view opens on next, to give them something.
  let giveTo: string | null = null;
  /** 🧭 What the player opens PLANS for, as they come from the TRAVEL page: a flight plan, 🚕 or a ride there. */
  let plansFor: PlansFor = {};
  // 📷 #319: what the CAMERA view opens on next (a shot just taken).
  let cameraOpen: { focusShot?: string; notice?: string } = {};
  /** The shutter: the next frame drawn, printed onto the roll, and the
   *  phone back up on it with the new shot's caption box ready. The room is
   *  the one the shutter fired in (#339 review): a frame read after the
   *  room changed may be the next room's, so it is dropped, and a shot
   *  whose viewfinder was put down meanwhile (Escape) goes on the roll
   *  without bringing the phone back up. */
  const takePhoto = async (stillUp: () => boolean): Promise<void> => {
    const roomId = activeBootstrap?.roomId ?? "";
    const roomName = currentRoomDisplayName();
    const sameRoom = () => (activeBootstrap?.roomId ?? "") === roomId;
    const shot = await requestShot();
    if (!sameRoom()) return; // the room change put the camera down already
    const up = stillUp();
    if (up) stopViewfinder();
    let open: typeof cameraOpen;
    if (shot) {
      try {
        const saved = await addShot({ jpeg: shot.blob, width: shot.width, height: shot.height, roomId, roomName });
        open = { focusShot: saved.id };
      } catch {
        open = { notice: "The photo couldn't be saved. Try again." };
      }
    } else {
      open = { notice: "The shot didn't take. Try again." };
    }
    // Put down by the player, a new viewfinder up, or another room since:
    // the phone stays where it is (an open roll repaints by itself).
    if (!up || !sameRoom() || isViewfinding()) return;
    cameraOpen = open;
    closeMiniChat();
    container?.classList.add("active");
    showPhoneView("camera");
  };
  const putCameraUp = (): void => {
    phoneOpener = null; // the room is where the viewfinder leaves focus
    // A device still focused would take the click meant for the shutter.
    deviceFocus.forceRelease();
    closeMiniChat();
    stopAiming();
    startViewfinder(takePhoto);
  };

  // App tiles on the home screen route into their views. Delegated from the
  // phone shell rather than bound per tile, so links rendered INSIDE an app
  // (VENTURES → 🏦 TREASURY) survive that app's innerHTML repaints.
  const phoneShell = document.getElementById("phone-screen") ?? document;
  const routeFrom = (target: EventTarget | null): boolean => {
    const el = (target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-phone-app]",
    );
    const id = el?.dataset.phoneApp as PhoneViewId | undefined;
    if (!id || !(id in phoneViewMeta)) return false;
    showPhoneView(id);
    return true;
  };
  /**
   * The control outside the phone that opened it, if any.
   *
   * The phone is only slid offscreen, never display:none, so focus left inside
   * it stays live and keeps answering arrow keys against rows nobody can see.
   * A keyboard player who reached TREASURY from the room terminal would then
   * have no way back to the terminal.
   */
  let phoneOpener: HTMLElement | null = null;
  const releasePhoneOpener = (): void => {
    const opener = phoneOpener;
    phoneOpener = null;
    // Only if it is still in the document and still focusable: the terminal
    // panel is torn down on unmount, and focusing a detached node silently
    // sends focus to <body> instead.
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  // 🏦 Cross-surface entry point, same posture as __ssfRoomId: the room
  // terminal's FUNDING panel is mounted outside the phone shell, so it cannot
  // use the delegated router. It opens the phone straight to TREASURY.
  (
    window as unknown as { __ssfOpenTreasury?: () => void }
  ).__ssfOpenTreasury = () => {
    // Remember who sent us here, so closing the phone can hand focus back.
    // Only for openers OUTSIDE the phone: a control within it is about to be
    // hidden anyway, and would be a worse place to land than the game.
    const opener = document.activeElement as HTMLElement | null;
    phoneOpener = opener && !phoneShell.contains(opener) ? opener : null;
    // Quick chat first. It leaves the phone in `peek`, and `.peek` is declared
    // after `.active` at equal specificity, so adding `active` alone left the
    // phone at bottom:-386px — mostly offscreen — and this link appeared to do
    // nothing. Closing it also returns the chat form to its home slot, which
    // is what the Tab handler does on the same transition.
    closeMiniChat();
    container?.classList.add("active");
    showPhoneView("treasury");
  };
  // 🎁 And a friend's fox clicked (onCanvasClick) opens it on the PACK page, to give
  // them something.
  (
    window as unknown as { __ssfGiveTo?: (key: string) => void }
  ).__ssfGiveTo = (key) => {
    phoneOpener = null; // the room is where this came from
    giveTo = key;
    closeMiniChat();
    container?.classList.add("active");
    showPhoneView("pack");
  };
  // 📻 And the radio's readout in the corner of the screen, on the RADIO page.
  (window as unknown as { __ssfOpenRadio?: () => void }).__ssfOpenRadio = () => {
    phoneOpener = null;
    if (isAiming()) stopAiming();
    if (isViewfinding()) stopViewfinder();
    closeMiniChat();
    container?.classList.add("active");
    showPhoneView("radio");
  };
  // 👩‍🚀📻 Whoever gets into a space suit puts their phone in the dock on its chest. What was open on it is not to be had there.
  let onChest = false;
  subscribeSuitOn(() => {
    if (onChest === (suitOn() !== null)) return;
    onChest = !onChest;
    if (onChest && isAiming()) stopAiming();
    if (onChest && isViewfinding()) stopViewfinder();
    if (container?.classList.contains("active")) showPhoneView(onChest ? "radio" : "home");
    const radio = getRadio();
    if (!onChest || !radio) return;
    const { isOn, channel } = radio.view();
    showHint(`📻 Your phone is in the dock on the chest of the suit. ${isOn
      ? `Its radio is on channel ${channel}, and whoever is on that one hears you when you speak. 1 to 9 pick another, 0 turns it off, and M mutes you.`
      : "Its radio is off: a key from 1 to 9 turns it on."}`, 12_000);
  });
  // The radio's keys, for as long as one is in a suit. (Out in space walkSession.ts has the keys.)
  window.addEventListener("keydown", (e) => {
    if (suitOn() === null || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || isFormFieldTarget(e.target as HTMLElement | null)) return;
    if (container?.classList.contains("active") || isDeviceFocusActive() || roomEdit.isEditModeActive()) return;
    if (pressRadioKey(e)) e.preventDefault();
  });

  // 📡 #258: a TV clicked (onCanvasClick, or walked up to: world.ts) or T
  // pressed while its picture is up aims the IR blaster at that set and
  // opens the phone on it — same posture as __ssfOpenTreasury. A set with
  // something on gets the picture (from another set, if that had it).
  (
    window as unknown as { __ssfAimTvBlaster?: (itemId: string) => void }
  ).__ssfAimTvBlaster = (itemId) => {
    if (!tvDriveArmed() || !roomTvIds().includes(itemId)) return;
    stopAiming();
    aimTvRemote(itemId);
    if (tvHasSomethingOn(itemId)) openTvTheatreIfPresent(itemId);
    // Who gets focus back when the phone closes (releasePhoneOpener):
    // whatever outside the phone had it. A control inside the phone is no
    // opener: it is about to be hidden.
    const active = document.activeElement as HTMLElement | null;
    phoneOpener = active && !phoneShell.contains(active) ? active : null;
    closeMiniChat();
    container?.classList.add("active");
    showPhoneView("tv");
    irBlink();
  };
  phoneShell.addEventListener("click", (e) => routeFrom(e.target));
  phoneShell.addEventListener("keydown", (e) => {
    const ev = e as KeyboardEvent;
    if (ev.key !== "Enter" && ev.key !== " ") return;
    if (routeFrom(ev.target)) ev.preventDefault();
  });

  if (backBtn) {
    backBtn.addEventListener("click", () => {
      showPhoneView(phoneViewParent[currentPhoneView] ?? "home");
    });
  }

  // Esc returns to home while the phone is open and inside an app view.
  // (Esc is otherwise only used by the room-name inline editor input, which
  // we exclude via the non-chat input guard below. Guard on e.target — not
  // document.activeElement — because the editor's Escape branch replaceWith()s
  // the focused input before the event bubbles here, leaving activeElement
  // pointing at <body>; e.target stays the original input.)
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    // 💬 QUICK CHAT: Esc dismisses the mini bar (even while typing in it).
    if (miniChatOpen) {
      e.preventDefault();
      closeMiniChat();
      return;
    }
    if (!container || !container.classList.contains("active")) return;
    const target = e.target as HTMLElement | null;
    if (target && target !== chatInput && isFormFieldTarget(target)) {
      return; // e.g. room-name editor owns Escape for cancel
    }
    if (suitOn() !== null && currentPhoneView === "radio") {
      e.preventDefault();
      togglePhone(); // there is no other page to go back to
    } else if (currentPhoneView !== "home") {
      e.preventDefault();
      showPhoneView("home");
    }
  });

  const removeTipIndicator = () => {
    if (tipIndicator) {
      tipIndicator.style.opacity = "0";
      setTimeout(() => {
        tipIndicator.remove();
      }, 500);
      try {
        localStorage.setItem("ssf-spacephone-tipped", "true");
      } catch {}
    }
  };

  // Check if tip has been closed globally before
  try {
    if (
      localStorage.getItem("ssf-spacephone-tipped") === "true" &&
      tipIndicator
    ) {
      tipIndicator.remove();
    }
  } catch {}

  if (tipIndicator) {
    // Permit clicking on the indicator itself to pop the SpacePhone as a fallback
    tipIndicator.style.cursor = "pointer";
    tipIndicator.addEventListener("click", (e) => {
      e.stopPropagation();
      removeTipIndicator();
      if (container) {
        container.classList.add("active");
        showPhoneView("home");
        logToPhoneSystem("Entering SpacePhone net...");
      }
    });
  }

  // 📱 Open/close the phone: Tab, or a click on its bezel.
  const togglePhone = (): void => {
    if (tipIndicator) {
      removeTipIndicator();
    }

    // 📡 Aiming (#258): Tab or the phone's tip puts the blaster down and
    // brings the phone back up on it, as it was.
    if (isAiming() && container) {
      stopAiming();
      container.classList.add("active");
      showPhoneView("tv");
      return;
    }
    // 📷 #319: the same for the viewfinder, back to the roll.
    if (isViewfinding() && container) {
      stopViewfinder();
      container.classList.add("active");
      showPhoneView("camera");
      return;
    }

    // 💬 QUICK CHAT: from the mini bar, EXPAND to the full phone on the CHAT
    // app (scrollable history) instead of the home-screen toggle.
    if (miniChatOpen) {
      closeMiniChat();
      if (container && !container.classList.contains("active")) {
        container.classList.add("active");
        showPhoneView("chat");
        logToPhoneSystem("Entering SpacePhone net...");
      }
      return;
    }

    if (container) {
      // Don't OPEN the SpacePhone while editing the room: an open phone
      // latches the #spacephone-container.active guard that swallows the
      // edit-mode ESC handler (editMode.ts) AND the +/- first-person keys
      // (zoom.ts), stranding the player in edit mode with no working exit.
      // An already-open phone may still CLOSE.
      if (
        roomEdit.isEditModeActive() &&
        !container.classList.contains("active")
      )
        return;
      container.classList.toggle("active");
      if (container.classList.contains("active")) {
        // The home screen takes the focus: what had it gets it back when the
        // phone closes (releasePhoneOpener), unless that is in the phone.
        const active = document.activeElement as HTMLElement | null;
        phoneOpener = active && !phoneShell.contains(active) ? active : null;
        // Always land on the home screen (see view-router policy note above)
        showPhoneView("home");
        logToPhoneSystem("Entering SpacePhone net...");
      } else {
        chatInput?.blur();
        // Any control left focused inside the phone lets go too: the phone
        // is only moved offscreen, so a focused control in it keeps taking
        // keys nobody can see — the TV remote's paste box swallowing WASD,
        // its PLAY still answering Enter — whether or not an opener exists
        // to hand focus back to.
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && container.contains(focused)) focused.blur();
        // 🔦 And a beacon CONFIRM armed in the Network view is dropped: its
        // warning went offscreen with the phone. 🔒 A FAIR ONLY one too.
        disarmBeacon();
        disarmFairOnly();
        // 🤝 And a LET FRIENDS FIND ME armed in ACCESS.
        disarmFindMe();
        // Hand focus back to whatever opened the phone from outside it. The
        // phone is only moved offscreen, never display:none, so a control
        // left focused inside it keeps answering the arrow keys against
        // hidden rows — a keyboard player who opened TREASURY from the room
        // terminal could not get back to the terminal at all.
        releasePhoneOpener();
      }
    }
  };

  // 📱🖥 The retro computer desk's dock (phoneDock.ts): docking brings the
  // phone up on its home screen, and taking it out puts it away as Tab does.
  setPhoneDockHost({
    open: (app?: string) => {
      if (!container) return;
      const wasUp = container.classList.contains("active");
      if (roomEdit.isEditModeActive() && !wasUp) return;
      if (isAiming()) stopAiming();
      if (isViewfinding()) stopViewfinder();
      closeMiniChat();
      if (tipIndicator) removeTipIndicator();
      container.classList.add("active");
      // A phone already up goes into the dock as it is, on its open app;
      // 🧭 one on its home screen goes to the app the dock asks for (a
      // helm's: PLANS).
      const wanted = app && Object.prototype.hasOwnProperty.call(phoneViewMeta, app) ? (app as PhoneViewId) : null;
      if (!wasUp) showPhoneView(wanted ?? "home");
      else if (wanted && currentPhoneView === "home") showPhoneView(wanted);
    },
    close: () => {
      if (container?.classList.contains("active")) togglePhone();
    },
  });

  if (container) {
    const bezel = document.getElementById("phone-bezel");
    container.addEventListener("click", (e) => {
      e.stopPropagation();
      // 📱 #223: the bezel is the phone's handle, and a click on it does what
      // Tab does. A put-away phone shows nothing BUT its bezel, so any click
      // on it counts; open or peeking, only the bezel itself does, so the
      // screen and the quick-chat field below it keep their own clicks.
      const putAway =
        !container.classList.contains("active") && !miniChatOpen;
      if (putAway || bezel?.contains(e.target as Node)) togglePhone();
    });
  }

  // 💬 QUICK CHAT opener: Enter (with game focus) pops the mini chat bar.
  // Guards: never while typing in any field, never with the phone or welcome
  // screen open, never during edit mode / device focus (they own the keys).
  window.addEventListener("keydown", (e) => {
    // A held Enter that put the phone away (BACK TO MY CLONE VAT) opens nothing.
    if (e.key !== "Enter" || e.repeat || miniChatOpen) return;
    if (container?.classList.contains("active")) return;
    if (isFormFieldTarget(e.target as HTMLElement | null)) return;
    const welcome = document.getElementById("welcome");
    if (welcome && getComputedStyle(welcome).display !== "none") return;
    if (roomEdit.isEditModeActive() || isDeviceFocusActive()) return;
    e.preventDefault();
    openMiniChat();
  });

  // ✋ G picks up what is right before the fox, or sets down what is in its arms, R turns that,
  // Shift+G lets go of a pallet jack, and Esc stops picking something up (armsUI.ts).
  window.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isFormFieldTarget(e.target as HTMLElement | null)) return;
    if (e.key.toLowerCase() === "g") arms?.key(e.shiftKey);
    else if (e.key.toLowerCase() === "r") arms?.turnIt();
    else if (e.key === "Escape" && !container?.classList.contains("active")) arms?.cancel();
  });

  // Open/Close phone toggle binding Tab key
  window.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      // Suppress the browser's focus-cycling so Tab acts as a pure toggle,
      // and let it close the phone even while the chat input has focus.
      e.preventDefault();
      togglePhone();
    }
  });

  // 📖 The Phone Book icon in the top bar opens the Network rows, where the
  // REACHABILITY line explains the addresses, or the Bank app when the listing
  // fails for want of a coin: its RECEIVE section is the fix (phoneBook.ts).
  document.getElementById("phone-chia-presence")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const opens = (e.currentTarget as HTMLElement).dataset.opens;
    // The bar stays on screen while the IR blaster aims (the shell is slid
    // away under it, `active` off) and while the quick chat peeks: put the
    // blaster down, close the bar and unfold the phone first, or the view
    // would change offscreen (the posture of __ssfOpenTreasury and Tab).
    if (isAiming()) stopAiming();
    closeMiniChat();
    container?.classList.add("active");
    showPhoneView(opens === "bank" ? "bank" : "setnet");
  });

  // Keep phone date-stamp live
  const updatePhoneTime = () => {
    const elTime = document.getElementById("phone-time");
    if (elTime) {
      elTime.textContent = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    }
  };
  setInterval(updatePhoneTime, 10000);
  updatePhoneTime();

  // 🧑‍🚀 Identity row (issue #20 S2): 'YOU: <name> [edit]' on the home screen.
  // Clicking the name (or ✎) swaps it for an inline input — Enter/blur saves
  // via setPlayerName and pushes the change into the room doc's players map;
  // Escape cancels (the phone's own Escape-to-home handler above already
  // ignores keydowns targeted at non-chat inputs, same as the room-name editor).
  const playerNameEl = document.getElementById("phone-player-name");
  const playerNameEditBtn = document.getElementById("phone-player-name-edit");
  refreshIdentityRow();
  const beginPlayerNameEdit = () => {
    if (!playerNameEl || document.getElementById("phone-player-name-input"))
      return;
    const input = document.createElement("input");
    input.type = "text";
    input.id = "phone-player-name-input";
    input.value = getPlayerName();
    input.maxLength = PLAYER_NAME_MAX_LENGTH;
    playerNameEl.replaceWith(input);
    input.focus();
    input.select();
    let finished = false; // guards the Enter→blur double-fire
    const closeEditor = (save: boolean) => {
      if (finished) return;
      finished = true;
      if (save) setPlayerName(input.value); // blank input → name unchanged
      input.replaceWith(playerNameEl);
      refreshIdentityRow();
      if (save) updateLocalPlayerEntry(); // mirror into the room doc (no-op offline)
    };
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        closeEditor(true);
      } else if (ev.key === "Escape") {
        closeEditor(false);
      }
    });
    input.addEventListener("blur", () => closeEditor(true));
  };
  playerNameEl?.addEventListener("click", beginPlayerNameEdit);
  playerNameEditBtn?.addEventListener("click", beginPlayerNameEdit);

  // Roster section starts in the offline placeholder state; the per-join
  // players-map observer repaints it once a doc is bound.
  renderPhonePlayersList();

  // ── 🚪 ACCESS app (#52) — room passes ───────────────────────────────────────
  // MY PASS: mint an invite for the current room (the network panel's old
  // Copy Invite pipeline, R1 pre-flight warning included) and copy it.
  // ENTER WITH PASS: accept a pass — dev-phase ruling: instant transport.
  const accessGenerateBtn = document.getElementById("access-generate-btn");
  const accessOutput = document.getElementById(
    "access-pass-output",
  ) as HTMLInputElement | null;
  const accessInput = document.getElementById(
    "access-pass-input",
  ) as HTMLInputElement | null;
  const accessUseBtn = document.getElementById("access-use-btn");
  const setAccessFeedback = (msg: string) => {
    const el = document.getElementById("access-feedback");
    if (el) el.textContent = msg;
  };

  if (accessGenerateBtn) {
    accessGenerateBtn.addEventListener("click", async () => {
      const minted = await mintBootstrapLink();
      if (!minted.link) {
        setAccessFeedback(minted.error ?? "Pass is not available yet.");
        return;
      }
      if (accessOutput) accessOutput.value = minted.link;
      const warning = inviteReachabilityWarning(minted.boot);
      try {
        await navigator.clipboard.writeText(minted.link);
        setAccessFeedback(
          warning
            ? `Pass copied. ${warning}`
            : "Pass copied. Share this one pass with everyone.",
        );
      } catch {
        setAccessFeedback(
          warning
            ? `Pass ready above (clipboard permission was denied). ${warning}`
            : "Pass ready above. Clipboard permission was denied.",
        );
      }
    });
  }

  // ADD PASS (issue #60 staged room-list): a pasted pass is ADDED to MY ROOMS
  // and warmed in the background — it no longer beams you mid-connect. You
  // enter from the list once the room reads READY.
  if (accessUseBtn && accessInput) {
    accessUseBtn.addEventListener("click", () => {
      const raw = accessInput.value.trim();
      if (!raw) {
        setAccessFeedback("Paste a pass first.");
        return;
      }
      const result = addPass(raw);
      if (!result.ok) {
        setAccessFeedback(result.error);
        return;
      }
      accessInput.value = "";
      // 🛰️ A pass to the welcome room, added while the player stands in it:
      // the live session owns the room, so nothing warms and there is no
      // entry to wait for (the list reads CURRENT). The session's record
      // names the pass's holders from now on (withHeldWelcomeRoutes), and one
      // handshake asks them at once: for an install still waiting there,
      // that pass may be the way in.
      if (
        yjsSync &&
        result.roomId === DEFAULT_STATION.welcomeRoomId &&
        result.roomId === activeBootstrap?.roomId
      ) {
        yjsSync.resync();
        setAccessFeedback(
          welcomePassAddedLine(DEFAULT_STATION.name, !welcomeStateHere(yjsSync.doc.getMap("roomInfo"))),
        );
        return;
      }
      // Streamlined "join now": pasting a pass IS a request to enter that room,
      // so arm an auto-enter — we still wait for it to warm to READY (the
      // sync-before-enter gate, #60) before swapping, so you never land in a
      // half-loaded room, but you no longer have to notice + click ENTER.
      // 🚪 A pass to the room the player stands in warms nothing: it is the
      // live session that takes on the computers it names, their cards and the
      // key those are good for (NetworkProvider takePassRoutes), and asks them
      // at once. So does the record the next start goes by (lastRoom.ts): that
      // of a room which is here already was written before this pass came.
      if (yjsSync && result.roomId === activeBootstrap?.roomId) {
        const pass = decodeBootstrapInput(raw);
        if (pass) activeBootstrap = networkProvider.takePassRoutes(pass, keepsRoomKey(result.roomId, activeBootstrap.roomKeyB64, pass.roomKeyB64)) ?? activeBootstrap;
        // And so does a start tried again meanwhile (Retry-node, a lost link).
        if (pendingBootstrapOverride?.roomId === result.roomId) pendingBootstrapOverride = activeBootstrap;
        if (roomIsHere(yjsSync)) noteLastRoom(activeBootstrap, getDefaultRoomId());
        yjsSync.resync();
        // They are in it: the room is asked for, and nothing takes them in. A
        // wait for it would, once they have left again by a door.
        roomWait.clear();
        askForRoom(result.roomId);
        setAccessFeedback(
          roomIsHere(yjsSync)
            ? "You are in that room already. The pass is kept in your list."
            : "🛰️ You are in that room already, and it has not answered yet. The computers this pass names are asked too, and the room comes up around you once one of them answers.",
        );
        return;
      }
      if (tripIsPlanned(result.roomId)) {
        setAccessFeedback("");
        planTrip(result.roomId, raw);
        return;
      }
      roomWait.forPass(result.roomId);
      setAccessFeedback(
        `🛰️ Connecting to that room — you'll be taken in automatically once it's ready. ` +
          `A first cross-internet connect can take up to ~30s.`,
      );
    });
  }
  const accessUseNote = document.getElementById("access-use-note");
  if (accessUseNote && clonesCost()) accessUseNote.textContent = "Adds the room below and shows you the ways there.";

  // 🛰️ DEFAULT STATION (defaultStation.ts): one tap adds the welcome room's
  // pass and auto-enters it — the ADD PASS path with the bundled link. The
  // whole section hides when a build ships without a default station.
  const accessDefaultSection = document.getElementById(
    "access-default-station-section",
  );
  const accessDefaultBtn = document.getElementById(
    "access-default-station-btn",
  );
  if (!DEFAULT_STATION.welcomeRoomId) {
    if (accessDefaultSection) accessDefaultSection.style.display = "none";
  } else if (accessDefaultBtn) {
    accessDefaultBtn.textContent = `🛰️ GO TO ${DEFAULT_STATION.name}`;
    accessDefaultBtn.addEventListener("click", () => goToWelcome());
  }

  renderPassesList();
  subscribePasses(renderPassesList);
  // Re-categorise rooms when the friends list changes (a room's owner moving
  // in/out of Friends flips it between the FRIENDS' ROOMS and VISITED sections).
  subscribeContacts(renderPassesList);

  /** The phone is put away under the player, mid-read: a control left focused
   *  inside it lets go (togglePhone's rule; the phone is only moved offscreen,
   *  so it would keep taking Enter and Space), and a beacon CONFIRM armed in
   *  the Network view is dropped, its warning no longer on screen. A line half
   *  written in the quick chat stays in its field. */
  const putPhoneAway = (): void => {
    const focused = document.activeElement;
    if (container && focused instanceof HTMLElement && container.contains(focused)) focused.blur();
    disarmBeacon();
    disarmFairOnly();
    disarmFindMe();
    phoneOpener = null; // the room is where this leaves focus
    closeMiniChat(); // the quick chat is the phone too, peeking
    container?.classList.remove("active");
  };
  // 🧬 The vat button asks first, on a page of its own; STOP LOOKING doesn't.
  document.getElementById("phone-vat-btn")?.addEventListener("click", () => {
    if (vatTripStep(vatTripNow()) === "stop") return void backToMyVat(putPhoneAway);
    askVats();
    vatAskedAt = performance.now();
    showPhoneView("vatask");
  });
  for (const yes of [true, false]) {
    document.getElementById(yes ? "vat-ask-yes" : "vat-ask-no")?.addEventListener("click", (e) => {
      e.stopPropagation(); // a click on a phone that was put away takes it out again (#223)
      // The second click of a double-click on the button is no answer.
      if (!freshTap(e.detail, performance.now(), vatAskedAt)) return;
      showPhoneView("access");
      if (yes) {
        saidYes = { roomId: homeAtVat()?.roomId ?? "", pays: vatAskPays, at: performance.now() };
        void backToMyVat(putPhoneAway);
      } else document.getElementById("phone-vat-btn")?.focus({ preventScroll: true });
    });
  }
  document.getElementById("vat-ask-list")?.addEventListener("click", (e) => {
    const vat = (e.target as HTMLElement).closest<HTMLElement>(".vat-other");
    if (!vat) return;
    e.stopPropagation();
    if (vat.getAttribute("aria-disabled") === "true" || !freshTap(e.detail, performance.now(), vatAskedAt)) return;
    showPhoneView("access");
    saidYes = { roomId: vat.dataset.room ?? "", pays: Number(vat.dataset.pays), at: performance.now() };
    void goToOtherVat(vat.dataset.room ?? "", putPhoneAway);
  });
  subscribePasses(paintVatButton);
  // 🧭 The travel plan, from here on the phone and from outside of it.
  showTravelPage = () => {
    if (!container?.classList.contains("active")) phoneOpener = null; // the room is where this came from
    closeMiniChat();
    container?.classList.add("active");
    showPhoneView("travel");
  };
  document.getElementById("travel-route-btn")?.addEventListener("click", (e) => {
    if (!travelTo || !freshTap(e.detail, performance.now(), travelChangedAt)) return;
    if (travelShown?.ship?.button === "planned") {
      plansFor = { plan: true };
      return showPhoneView("plans");
    }
    const isPlanned = planRoute(travelTarget(travelTo.roomId), travelHereNow());
    tendTravel();
    if (!isPlanned && travelShown?.ship?.button === "plan") {
      showHint("All the orbits around that planet are taken on your maps, so no helm of yours can list that station.", 7000);
    }
  });
  document.getElementById("travel-taxi-btn")?.addEventListener("click", () => {
    if (!travelTo || !travelShown?.taxi) return;
    const rideTo = rideThere(travelTarget(travelTo.roomId), travelHereNow());
    if (rideTo) {
      plansFor = { rideTo };
      showPhoneView("plans");
    } else showHint("Your maps can't list that station with its gates now, so you can't ask for a ride there.", 7000);
  });
  document.getElementById("travel-clone-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!travelTo || travelShown?.clone?.button !== "on" || !freshTap(e.detail, performance.now(), travelChangedAt)) return;
    roomWait.clear();
    putPhoneAway();
    saidYes = { roomId: travelTo.roomId, pays: travelShown.clone.fee?.amount ?? 0, at: performance.now() };
    void enterRoomFromPass(travelTo.seed, (msg) => showHint(msg, 4000), /* toRoomView */ true);
  });
  // 🏠 The home screen, ACCESS and its two pages by keyboard: ↑/↓ step
  // through their buttons, as in the Network view, and Space presses the one in
  // focus: none of the four goes on to the room (Space drops a chip at the coin
  // pusher). A held Enter is one press: the vat button's second press calls off
  // what the first began.
  for (const id of ["home", "access", "vatask", "travel"] as const) {
    const view = document.getElementById(phoneViewMeta[id].elId);
    view?.addEventListener("keydown", (e) => {
      const held = e.repeat && (e.key === "Enter" || e.key === " ");
      const target = e.target as HTMLElement | null;
      // A name being edited, the player's or the room's: leaving it would save it.
      if (isFormFieldTarget(target) && target?.closest("#phone-identity-row, #room-info-hud")) return;
      if (held && target instanceof HTMLButtonElement) e.preventDefault();
      else networkViewKeydown(view, e);
      if (["ArrowUp", "ArrowDown", " "].includes(e.key)) e.stopPropagation();
    });
  }

  // Auto-enter driver: when the just-added pass finishes warming, take the user
  // in (and close the phone so the room is right there). OFFLINE surfaces a
  // clear, non-destructive message — the pass stays saved for a manual retry.
  // 🧬 The phone's look for the player's home rides on it too (backToMyVat).
  subscribePasses(() => {
    const rid = roomWait.roomId;
    if (!rid) return;
    const state = passState(rid);
    const forVat = roomWait.forVat;
    if (forVat && (passSeed(rid) === null || homeAtVat()?.roomId !== rid || transitInProgress || world.getPlayer().isInAdapterTransit())) {
      dropVatLook(); // its pass was removed, another home, or on the way to another room
    } else if (state === "ready") {
      roomWait.clear();
      const seed = passSeed(rid);
      if (seed) {
        putPhoneAway();
        if (forVat) void enterRoomFromPass(seed, (msg) => showHint(msg, 4000), /* toRoomView */ true);
        else void enterRoomFromPass(seed);
      }
    } else if (state === "offline" && forVat) {
      roomWait.clear();
      vatIsSilent(rid);
    } else if (state === "offline") {
      roomWait.clear();
      setAccessFeedback(
        localNodeLive
          ? `Couldn't reach that room yet: it may be offline, or your computer is still looking for a way through. ` +
            `It stays in your list and your computer keeps trying: once it reads READY, ENTER takes you in.`
          : `The node on your computer is not answering, so that room has not been reached. ` +
            `It stays in your list: ${passSeed(rid) === DEFAULT_STATION.welcomeRoomLink ? `tap GO TO ${DEFAULT_STATION.name} again` : "paste its pass again"} once the node runs.`,
      );
    } else if (state === "current") {
      roomWait.clear(); // already there
    }
  });
  // 🤝 LET FRIENDS FIND ME (findMe.ts): a private invite that went unanswered,
  // whichever room is waited for above. Where this computer can write no Chia
  // knock yet, the way to one is offered under the line just written. LIST
  // ME's rules: the switch arms CONFIRM, and CONFIRM takes a fresh tap, as
  // does NOT NOW, which is an answer.
  subscribePasses(considerFindMe);
  // An answer given in another window of the browser is one here as well.
  window.addEventListener("storage", (e) => {
    if (e.key === FIND_ME_ASKED_KEY) considerFindMeAfresh();
  });
  const findMeBtn = document.getElementById(FIND_ME_BUTTON_ID) as HTMLButtonElement | null;
  if (findMeBtn) {
    findMeBtn.addEventListener("click", (e) => {
      if (findMeBtn.getAttribute("aria-disabled") === "true") return;
      // Nothing is armed or turned on from a phone that is put away (the
      // beacon switch's rule). The phone is only slid offscreen, so the
      // button may still hold the focus and take Enter or Space with its
      // warning out of sight. An armed CONFIRM is dropped with the tap.
      if (!accessViewOnScreen()) {
        disarmFindMe();
        return;
      }
      // Answered in another window, whose word may reach this one after the
      // tap: the offer goes, and nothing is armed or turned on.
      if (findMeAsked(findMeStore())) {
        considerFindMeAfresh();
        return;
      }
      const act = findMeBtn.dataset.act;
      if (act !== "arm" && !freshTap((e as MouseEvent).detail, performance.now(), findMeChangedAt)) return;
      if (act === "arm") {
        findMeArmed = listMeTarget(localNodeLive ? localFingerprint : null);
        findMeFailed = null;
        findMeChangedAt = performance.now();
        renderFindMe();
        return;
      }
      if (act === "confirm") void turnFindMe();
    });
    // A held Enter or Space repeats its keydown, and each one taps the button.
    findMeBtn.addEventListener("keydown", (e) => {
      if (laneKeyRepeat(e)) e.preventDefault();
    });
  }
  // NOT NOW is an answer for good, so it is taken only where it can be read,
  // and from a tap that was meant for it: the view scrolls to the offer by
  // itself, under a finger that may have been on its way to something else.
  document.getElementById(FIND_ME_LATER_ID)?.addEventListener("click", (e) => {
    if (accessViewOnScreen() && freshTap((e as MouseEvent).detail, performance.now(), findMeChangedAt)) declineFindMe();
  });

  // Room access mode selector (public-doors): the DEED HOLDER sets
  // PUBLIC/PASS/KEYED; the roomInfo observer repaints it live for everyone
  // (setRoomAccessMode is deed-holder-gated since #142, so anyone else's click
  // is inert — a venture shareholder's included).
  const accessModeRow = document.getElementById("access-mode-row");
  if (accessModeRow) {
    accessModeRow.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(
        ".access-mode-btn",
      );
      if (!btn || btn.disabled) return;
      setRoomAccessMode(btn.dataset.accessMode as AccessMode);
      applyAccessModeUI(getRoomAccessMode());
    });
  }

  // 👥 Contacts app wiring (keyed identity §8) — share/import cards, friends.
  setupContactsApp();

  // Inbound broadcast triggers
  if (chatForm && chatInput) {
    // 🧭 A shared flight plan's SAVE TO PHONE from the keys: ↑ from the line.
    const chatLog = document.getElementById("chat-messages-container");
    if (chatLog) wirePlanCardKeys(chatLog, chatInput);
    // Standardize behavior and prevent focused inputs from scrolling/shifting window viewports
    chatInput.addEventListener("focus", () => {
      setTimeout(() => {
        window.scrollTo(0, 0);
        document.body.scrollTop = 0;
      }, 0);
    });

    chatInput.addEventListener("blur", () => {
      setTimeout(() => {
        window.scrollTo(0, 0);
        document.body.scrollTop = 0;
      }, 0);
    });

    // Window scroll reset guard: absolute prevention of focus shifts or keyboard offsets
    window.addEventListener(
      "scroll",
      () => {
        if (window.scrollY !== 0 || window.scrollX !== 0) {
          window.scrollTo(0, 0);
        }
      },
      { passive: true },
    );

    // 🧭 A flight plan shared from MAPS or the PLANS app: a chat line with the
    // plan beside its text (old games show the text alone). No room link, no
    // chat to put it in.
    setPlanSharer((plan: FlightPlan) => pushRoomChatLine(planChatText(plan), { plan }));

    chatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = chatInput.value.trim();
      if (!val) {
        // 💬 QUICK CHAT: Enter on a BLANK field slides the mini bar away
        // ("done chatting"). In the full phone a blank Enter stays a no-op.
        if (miniChatOpen) closeMiniChat();
        return;
      }

      chatInput.value = "";

      if (yjsSync) {
        pushRoomChatLine(val);
      } else {
        // Fallback offline simulator if no node serves connection
        simulateLocalMessage(val);
      }
    });
  }
}

async function fetchLocalFingerprint(): Promise<LocalFingerprint | null> {
  if (localFingerprint) return localFingerprint;
  return refreshLocalFingerprint();
}

/** R1: bypass the cache and re-read the node's fingerprint, updating the
 *  cached copy and the REACHABILITY row. Reachability and direct-addr hints
 *  change minutes after node startup (echo loop, portmapper mapping), so the
 *  panel re-polls this on an interval — a one-shot startup snapshot would
 *  pin the row (and freshly-minted invite hints) to a stale state. */
/** How long one fingerprint probe may take, its body included: a service on
 *  the port that accepts the request and never finishes answering would
 *  otherwise hold the probe for good — no fall-through to the next port,
 *  and no later round to withdraw the trust an earlier fingerprint earned. */
const FINGERPRINT_PROBE_MS = 3_000;
/** The newest probe: an older one still in flight when a newer one has
 *  decided must not restore the trust the newer one withdrew. */
let fingerprintProbeGen = 0;
/** Settles once the newest probe has decided. */
let fingerprintDecided: Promise<void> = Promise.resolve();

async function refreshLocalFingerprint(): Promise<LocalFingerprint | null> {
  const gen = ++fingerprintProbeGen;
  let decided: (by?: Promise<void>) => void = () => {};
  fingerprintDecided = new Promise<void>((done) => { decided = done; });
  let fingerprint: LocalFingerprint | null = null;
  let nodeOrigin = "";
  // The node's HTTP origin as this page finds it: 8080, or 8081 when 8080
  // was taken. A port is the node's only when it answers 200 with a
  // fingerprint that meets the node's contract (nodeFingerprint.ts: 32
  // bytes of hex, the same bytes in base64, a port); anything else on it —
  // no answer, not JSON, `{}`, `{ hex: true }`, or an answer that never
  // completes within the deadline — is a stranger, tried past to the next
  // port rather than ending the probe. Nothing here throws.
  for (const origin of ["http://127.0.0.1:8080", "http://127.0.0.1:8081"]) {
    const ctl = new AbortController();
    const deadline = window.setTimeout(() => ctl.abort(), FINGERPRINT_PROBE_MS);
    try {
      // No redirect: the trust that follows goes to the origin probed, so the
      // answer must be that origin's own. A stranger on 8080 redirecting to
      // the node on 8081 would otherwise have 8080 trusted on the node's
      // fingerprint; with redirects refused the fetch throws and the next
      // port is tried.
      const res = await fetch(`${origin}/api/fingerprint`, { signal: ctl.signal, redirect: "error" });
      if (!res.ok) continue;
      // The body read runs under the same signal: a port that answers the
      // headers and then trickles is cut off at the deadline too.
      const parsed = parseNodeFingerprint(await res.json());
      if (parsed) {
        fingerprint = parsed;
        nodeOrigin = origin;
        break;
      }
    } catch {
      // unreachable, timed out, or not JSON: the next port
    } finally {
      window.clearTimeout(deadline);
    }
  }
  // A newer probe began meanwhile (the panel's interval, a startup retry):
  // its verdict stands, and this older one changes nothing — least of all
  // the trust the newer one withdrew. It waits for that verdict: whoever
  // asked after turning a switch would otherwise be handed the fingerprint
  // from before the turn, and take the turn for one that failed.
  if (gen !== fingerprintProbeGen) {
    const newer = fingerprintDecided;
    decided(newer);
    await newer;
    return localFingerprint;
  }
  decided();
  // Media from the node's origin plays in the theatre without asking
  // (tvConsent.ts) — ONLY while the node answers as ours, with a fingerprint
  // that meets its contract, not merely on a loopback port. The trust is
  // decided afresh on every probe, so a round the node does not answer
  // withdraws it: once the node is gone, whatever next binds its port is a
  // stranger, until a fingerprint says otherwise. And it has a lifetime of
  // its own (TV_NODE_TRUST_MS, one probe interval and a margin): a probe
  // that never runs — a throttled tab, a stalled interval — withdraws it
  // by lapse, so a stranger on the node's port between probes is not
  // trusted for longer than that. (A service impersonating the node
  // deliberately is beyond what this page can tell from here.)
  setOwnMediaOrigins([window.location.origin]);
  setNodeMediaOrigin(fingerprint ? nodeOrigin : null, tvNow(), tvWallNow());
  // 📦 The blob lane rides on the same trust: its token and the node's id
  // from this round's fingerprint, or nothing (blobLane.ts).
  setBlobLaneNode(fingerprint?.blob_cap && fingerprint.iroh_node_id
    ? { origin: nodeOrigin, cap: fingerprint.blob_cap, irohId: fingerprint.iroh_node_id, torrent: fingerprint.torrent === true }
    : null);
  if (!fingerprint) {
    // 🏦 The Bank, though, shows only a node that answers: no wallet, no
    // switch, and nowhere to send one while it is away. BACK UP forgets the
    // words and the key of a node that is gone (and is drawn again, on
    // screen or not, so its markup forgets them too).
    const backupMoved = setBankBackup(reconcileBackupUi(bankBackup, null, performance.now(), bankViewOnScreen(), Date.now(), hasNativeShell()));
    const wasLive = localNodeLive;
    if (localNodeLive) {
      localNodeLive = false;
      localNodeOrigin = "";
      bankWalletArmed = false;
      chiaLaneArmed = false;
      listMeArmed = null;
      beaconArmed = null;
      fairOnlyArmed = null;
      findMeArmed = null;
      findMeApp = null; // the app is asked anew once a node answers
    }
    if (backupMoved || (wasLive && document.getElementById("phone-app-bank")?.classList.contains("active"))) renderBankApp();
    // 🛰️ The title's steps say so too (firstRunSteps.ts): a node that stopped
    // while the title waits is not answering, whatever it said before.
    firstRunNodeSilent = true;
    firstRunRepaint?.();
    // Node unreachable this round: keep the last-known fingerprint (if any)
    // rather than blanking live sessions; the row shows NO NODE when we have
    // never seen one.
    renderReachabilityRow(localFingerprint);
    // 📖 Not the listing icon, though: a cached green would outlive the node,
    // old tooltip and all, so it is withdrawn until the node answers again.
    renderPhoneBookIndicator(null);
    // ⛓️ Nor the Chia switch: there is no node to send it to.
    renderChiaLaneRow();
    renderListMeRow();
    renderBeaconRow();
    renderFairOnlyRow();
    renderFindMe();
    return localFingerprint;
  }
  // 🏦 The Bank's RECEIVE reads the address, the wallet switch and whether
  // Chia is off from the fingerprint: repaint it while open when any changed
  // (a wallet turned on or off here, or by SSF_CHIA_LANE at the node's
  // restart; Chia turned off, or LIST ME turned, in the Network rows).
  const bankSaw = JSON.stringify([localFingerprint?.chia_net?.id ?? null, localFingerprint?.chia_address ?? null, localFingerprint?.chia_wallet ?? null, localFingerprint?.chia_lane ?? null, localFingerprint?.chia_listing ?? null]);
  const wasLive = localNodeLive;
  const wasUnlisted = nodeIsUnlisted();
  localFingerprint = fingerprint;
  // 📖 A LIST ME armed on another node, or on this one's other network (a
  // node restarted between two probes), is armed no longer: CONFIRM is for
  // the warning that was read.
  if (!listMeStands(listMeArmed, fingerprint)) listMeArmed = null;
  // 🔦 The same for a beacon armed on another node or network.
  if (!beaconStands(beaconArmed, fingerprint)) beaconArmed = null;
  // 🔒 And for a FAIR ONLY turn armed on another node.
  if (!fairOnlyStands(fairOnlyArmed, fingerprint)) fairOnlyArmed = null;
  // 🤝 And for a LET FRIENDS FIND ME armed on another node or network. What
  // its last turn failed at goes once it is so no longer (LIST ME turned on
  // in the Network rows, say), and an app that could not show a new wallet's
  // words is asked again.
  if (!listMeStands(findMeArmed, fingerprint)) findMeArmed = null;
  if (findMeFailed && !findMeFailureStands(findMeFailed, fingerprint)) findMeFailed = null;
  if (findMeApp?.answer && findMeApp.answer !== "not_on") findMeApp = null;
  localNodeOrigin = nodeOrigin;
  localNodeLive = true;
  // 🛰️ The title's steps read the node, the Phone Book and the wallet from
  // the fingerprint of a node that answers (firstRunSteps.ts): told once the
  // node counts as live.
  firstRunNodeSilent = false;
  firstRunRepaint?.();
  // 🏦 BACK UP closes on another address, a wallet no longer on or from
  // words, or words marked saved (bankBackup.ts reconcileBackupUi).
  const backupMoved = setBankBackup(reconcileBackupUi(bankBackup, fingerprint, performance.now(), bankViewOnScreen(), Date.now(), hasNativeShell()));
  if (
    backupMoved ||
    ((!wasLive || bankSaw !== JSON.stringify([fingerprint.chia_net?.id ?? null, fingerprint.chia_address ?? null, fingerprint.chia_wallet ?? null, fingerprint.chia_lane ?? null, fingerprint.chia_listing ?? null])) &&
      document.getElementById("phone-app-bank")?.classList.contains("active"))
  ) {
    renderBankApp();
  }
  // 🏠 The node's house key: what this page delegates, as the room's deed
  // holder, for the node to add a seed to its computed tables' rounds
  // (computedTable houseDuty). Kept while the node is away a round.
  setLocalHouse(fingerprint.house ?? null);
  // 🔒 …and what its fold serves: a table moves to a FAIR ONLY game only where
  // the owner's own node says it runs them (computedTable switchFairOnlyOn).
  setLocalHouseFold(fingerprint.house_fold ?? null);
  // 🔒 …and whether its house serves no FAIR ONLY game (its switch off, or
  // something in the way): then this page ends the games its key holds there
  // (computedTable fairOffDuty), the house having stepped down at them.
  setLocalFairOnlyStopped(fingerprint.fair_only !== undefined && (!fingerprint.fair_only.on || fingerprint.fair_only.unable !== undefined));
  setLocalHolderNode(fingerprint.iroh_node_id ?? null); // 🤝 a holder's own node counts as the room's
  renderReachabilityRow(fingerprint);
  renderPhoneBookIndicator(fingerprint);
  renderChiaLaneRow();
  renderListMeRow();
  renderBeaconRow();
  renderFairOnlyRow();
  renderFindMe();
  considerFindMe();
  refileHolderNode(); // 🤝 this computer's node, or its routes, may have changed
  // 🧪 The node was started anew, for a test or no longer for one: every
  // room's cap says whether this computer is listed, as its record among the
  // room's holders just did.
  if (wasUnlisted !== nodeIsUnlisted()) void networkProvider.refreshRoomCap();
  return fingerprint;
}

/** Wait for the local node to be reachable, RE-READING a fresh fingerprint each
 *  attempt. The node sidecar can take a second or two to bind after the app
 *  launches, and its WebTransport cert is regenerated on every node launch — so
 *  a cached/stale hash would fail the loopback handshake. Without this retry a
 *  startup race between the WebView and the node dropped us straight to NODE
 *  OFFLINE with no recovery (the recurring "node offline" on launch). */
async function awaitLocalNodeFingerprint(
  attempts = 12,
  delayMs = 600,
): Promise<LocalFingerprint | null> {
  for (let i = 0; i < attempts; i++) {
    const fp = await refreshLocalFingerprint();
    if (fp && fp.base64) return fp;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, delayMs));
  }
  return null;
}

async function fetchDefaultBootstrap(): Promise<RoomBootstrap | null> {
  const fingerprint = await awaitLocalNodeFingerprint();
  if (!fingerprint) {
    return null;
  }
  const roomId = activeBootstrap?.roomId ?? getDefaultRoomId();
  const roomKeyB64 =
    activeBootstrap?.roomKeyB64 ?? getOrCreateRoomKeyB64(roomId);
  const rawLocalHint = getLocalNodeHint(fingerprint);
  // #231 P6b: no card in a public room's hints (N8 extends to `ck`), and none
  // of ours while this room's Share Card switch is off (#272 review).
  const localHint = rawLocalHint
    ? cardsForPass(
        [rawLocalHint],
        roomIsPublicSpaceNow(roomId),
        readShareCard(roomId) && nodeSharesCard(fingerprint),
        fingerprint.iroh_node_id,
      )[0]
    : rawLocalHint;
  return {
    v: 2,
    roomId,
    roomKeyB64,
    wtUrl: `https://127.0.0.1:${fingerprint.port}`,
    certHashesB64: [fingerprint.base64],
    memberHints: localHint ? [localHint] : undefined,
    irohNodeId: localHint?.irohNodeId,
    irohRelayUrls: localHint?.irohRelayUrls,
    irohDirectAddrs: localHint?.irohDirectAddrs,
  };
}

function buildOutgoingBootstrap(
  parsedWtUrl: string,
  fingerprint: LocalFingerprint,
  roomIdOverride?: string,
  newRoomKey?: string,
): RoomBootstrap {
  // roomIdOverride (T1 of #30): mint against a FRESH room on our own node
  // (PROVISION NEW MODULE) instead of the currently-joined room. The room key
  // is persisted per roomId, so later rejoining reuses it: `newRoomKey`, which
  // that room's id was worked out from.
  const roomId =
    roomIdOverride ?? activeBootstrap?.roomId ?? getDefaultRoomId();
  const roomKeyB64 = roomIdOverride
    ? getOrCreateRoomKeyB64(roomId, newRoomKey)
    : (activeBootstrap?.roomKeyB64 ?? getOrCreateRoomKeyB64(roomId));

  const localHint = getLocalNodeHint(fingerprint);
  // 🤝 The room's holders ride every pass, after our node and the host's
  // (the pass's first hint), so a visitor's node can load the room from any
  // computer that holds it while the owner's is off. A pass minted for a
  // fresh room (roomIdOverride) gets none: the records are signed for the
  // room they were filed in.
  const inherited = collectMemberHints(activeBootstrap);
  const allHints = mergeMemberHints(
    localHint ? [localHint] : [],
    inherited.slice(0, 1),
    holderRouteHints(roomId),
    inherited.slice(1),
  );
  // #231 P6b: a pass to a PUBLIC room (the welcome room, or one anyone may
  // walk into) carries no contact card — N8 extends to `ck`; a private room's
  // pass carries every member card known, so a member who cannot reach
  // another can still find and knock on it by key — ours among them only
  // while this room's Share Card switch is on: the switch is per room, the
  // cached card is not, so a card received elsewhere, or before the switch
  // went off, must not ride out of this room (#272 review).
  const mergedHints = cardsForPass(
    allHints,
    roomIsPublicSpaceNow(roomId),
    readShareCard(roomId) && nodeSharesCard(fingerprint),
    fingerprint.iroh_node_id,
  );
  const primaryHint = localHint ?? mergedHints[0];

  return {
    v: 2,
    roomId,
    roomKeyB64,
    wtUrl: parsedWtUrl,
    certHashesB64: [fingerprint.base64],
    memberHints: mergedHints.length ? mergedHints : undefined,
    irohNodeId: primaryHint?.irohNodeId,
    irohRelayUrls: primaryHint?.irohRelayUrls,
    irohDirectAddrs: primaryHint?.irohDirectAddrs,
    issuedAt: Date.now(),
  };
}

/** A boot record as the pass link it is shared by. */
function passLink(boot: RoomBootstrap): string {
  // 🐛 0.16.0: links minted inside the packaged app carried the origin
  // http://tauri.localhost — a WebView-internal host that resolves NOWHERE
  // outside the app, so shared links silently went nowhere when opened in a
  // browser. Mint a scheme-neutral ssf:// carrier instead (the import box
  // parses any URL with a ?seed= param); dev-server origins stay clickable.
  const origin = window.location.origin;
  const isShareableHttpOrigin =
    origin.startsWith("http") &&
    !origin.includes("tauri.localhost") &&
    !origin.startsWith("tauri://");
  const seedParam = `seed=${encodeURIComponent(encodeBootstrapSeed(boot))}`;
  return isShareableHttpOrigin
    ? `${origin}${window.location.pathname}?${seedParam}`
    : `ssf://room?${seedParam}`;
}

async function mintBootstrapLink(
  rawAddress?: string,
  roomIdOverride?: string,
  newRoomKey?: string,
): Promise<{
  link?: string;
  error?: string;
  scope?: ReturnType<typeof classifyAddress>;
  boot?: RoomBootstrap;
}> {
  const fingerprint = await fetchLocalFingerprint();
  if (!fingerprint) {
    return {
      error: "Local node not reachable — launch the app (or Rust node) first.",
    };
  }

  const override = (rawAddress ?? "").trim();
  let wtUrl = `https://127.0.0.1:${fingerprint.port}`;
  let scope: ReturnType<typeof classifyAddress> = "loopback";

  if (override) {
    const parsed = parseHostAddress(override, fingerprint.port);
    if (!parsed) {
      return {
        error:
          "Enter a valid override address (LAN IP, public IP, or DNS name).",
      };
    }
    wtUrl = parsed.wtUrl;
    scope = classifyAddress(new URL(parsed.wtUrl).hostname);
    setNetworkRow("network-address-type", ADDRESS_TYPE_LABEL[scope]);
    try {
      localStorage.setItem(BOOTSTRAP_ADDRESS_STORAGE_KEY, override);
    } catch {
      // Storage is optional for this flow.
    }
  } else {
    setNetworkRow("network-address-type", "AUTO (node hints)");
  }

  const boot = buildOutgoingBootstrap(wtUrl, fingerprint, roomIdOverride, newRoomKey);
  return {
    link: passLink(boot),
    scope,
    // R1: the minted bootstrap rides along so callers (Copy Invite pre-flight)
    // can inspect the ACTUAL outgoing hints instead of re-deriving them.
    boot,
  };
}

/**
 * Normalise a user-entered host ("192.168.1.20", "my.ddns.net:5000", "::1")
 * into a WebTransport URL, defaulting to the local node's port.
 */
function parseHostAddress(
  raw: string,
  defaultPort: number,
): { wtUrl: string } | null {
  let input = raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  if (!input) return null;
  // Bare IPv6 literals (more than one ':' and no brackets) need bracketing.
  if (input.split(":").length > 2 && !input.includes("[")) {
    input = `[${input}]`;
  }
  try {
    const url = new URL(`https://${input}`);
    if (!url.hostname) return null;
    const port = url.port ? Number(url.port) : defaultPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { wtUrl: `https://${url.hostname}:${port}` };
  } catch {
    return null;
  }
}

/**
 * Sovereign bootstrap: build a share link for OUR OWN node — no existing peer
 * connection required. Primary flow is zero-typing and relies on node hints.
 * Manual address override remains available in diagnostics only.
 */
export async function generateBootstrapLink(): Promise<{
  link?: string;
  error?: string;
}> {
  return mintBootstrapLink();
}

/**
 * Serverless reachability self-test: dial our own node at the address the
 * user entered, from this browser, with the pinned cert hash. Proves LAN
 * reachability directly; public addresses are only a heuristic because many
 * routers refuse hairpin dials from inside the network.
 */
async function testOwnReachability(): Promise<{
  ok: boolean;
  scope: "loopback" | "private" | "public";
  error?: string;
}> {
  const fingerprint = await fetchLocalFingerprint();
  if (!fingerprint) {
    return {
      ok: false,
      scope: "public",
      error: "Local node not reachable — launch the app (or Rust node) first.",
    };
  }
  const addressInput = document.getElementById(
    "network-bootstrap-address",
  ) as HTMLInputElement | null;
  const parsed = parseHostAddress(addressInput?.value ?? "", fingerprint.port);
  if (!parsed) {
    return {
      ok: false,
      scope: "public",
      error: "Enter your reachable address first.",
    };
  }
  const scope = classifyAddress(new URL(parsed.wtUrl).hostname);
  setNetworkRow("network-address-type", ADDRESS_TYPE_LABEL[scope]);
  let wt: { ready: Promise<void>; close: () => void } | null = null;
  try {
    const hashes = [
      {
        algorithm: "sha-256",
        value: Uint8Array.from(atob(fingerprint.base64), (c) =>
          c.charCodeAt(0),
        ),
      },
    ];
    // @ts-ignore — WebTransport types not in lib.dom for this TS config
    wt = new WebTransport(parsed.wtUrl, { serverCertificateHashes: hashes });
    await Promise.race([
      wt!.ready,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("timeout after 4s")), 4000),
      ),
    ]);
    return { ok: true, scope };
  } catch (err) {
    return {
      ok: false,
      scope,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    try {
      wt?.close();
    } catch {
      /* already closed */
    }
  }
}

async function resolveBridgeBootstrap(
  given: RoomBootstrap,
): Promise<RoomBootstrap> {
  const localBoot = await fetchDefaultBootstrap();
  // 🔑 By the room's own key, whatever a door says, where this computer can tell
  // which one that is.
  const imported = byRoomKey(given);
  if (!localBoot) {
    return imported;
  }

  const roomId = imported.roomId || localBoot.roomId || getDefaultRoomId();
  const importedHints = collectMemberHints(imported);
  // #231 P6b (#272 review round 14): our node joins the pass's hints as a
  // ROUTE, never with our card — the pass is the destination room's word on
  // cards (`bridgeMemberHints`).
  const mergedHints = bridgeMemberHints(imported, localBoot);
  const remoteHint = importedHints[0];

  return {
    ...localBoot,
    v: 2,
    roomId,
    roomKeyB64:
      imported.roomKeyB64 ||
      (localBoot.roomId === roomId ? localBoot.roomKeyB64 : undefined) || // that of another room is not this one's
      getOrCreateRoomKeyB64(roomId),
    challenge: imported.challenge ?? localBoot.challenge,
    memberHints: mergedHints.length ? mergedHints : undefined,
    irohNodeId: remoteHint?.irohNodeId,
    irohRelayUrls: remoteHint?.irohRelayUrls,
    irohDirectAddrs: remoteHint?.irohDirectAddrs,
    issuedAt: imported.issuedAt,
    expiresAt: imported.expiresAt,
    sigB64: imported.sigB64,
  };
}

// #231 P6b: the per-room "share my card in this room" switch. Called on room
// changes and panel setup. On by default; the flag is per-room in localStorage
// (`ssf-chia-share-card-<roomId>`) and rides the room cap, where the node
// honours it for cards and its inbox.
function refreshShareCardToggle(roomId: string | undefined) {
  const toggle = document.getElementById(
    "share-card-toggle",
  ) as HTMLInputElement | null;
  const state = document.getElementById("share-card-state");
  if (!toggle) return;
  const on = roomId ? readShareCard(roomId) : true;
  toggle.checked = on;
  toggle.disabled = !roomId;
  if (state) state.textContent = on ? "ON" : "OFF";
}

function setupNetworkDetailsPanel() {
  if (networkPanelInitialized) return;
  networkPanelInitialized = true;

  // #52: the invite mint (Copy Invite) and accept (Use Link) widgets MOVED
  // to the SpacePhone ACCESS app — this panel keeps diagnostics, node status
  // and the reachability rows only (plus a thin moved-note pointer).
  const panel = document.getElementById("network-details-hud");
  const toggle = document.getElementById("network-details-toggle");
  const retryBtn = document.getElementById("network-retry-node-btn");
  const feedback = document.getElementById("network-link-feedback");

  if (retryBtn) {
    retryBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      // Review fix F5: the transit curtain blocks pointer events but not
      // keyboard activation (Enter on a focused button) — a concurrent
      // leave/join here would leave the transit's arrival choreography
      // running against the wrong live session.
      if (transitInProgress) {
        if (feedback)
          feedback.textContent =
            "Adapter transit in progress — try again in a moment.";
        return;
      }
      localFingerprint = null;
      setLocalHolderNode(null);
      if (feedback) feedback.textContent = "Retrying local node handshake...";
      // Full session teardown (issue #30 T0): stop the old YjsSync (destroys
      // its Y.Doc) before reconnecting, instead of a bare disconnect().
      await leaveRoom();
      await bootstrapNetworking();
    });
  }

  // Room Name editing flow (Task: Edit Room Name)
  const nameEl = document.getElementById("room-name-display");
  if (nameEl) {
    nameEl.addEventListener("click", (e) => {
      e.stopPropagation();
      const inputExists = document.getElementById("room-name-input");
      if (inputExists) return;

      const currentName = nameEl.textContent || "Lobby";

      const input = document.createElement("input");
      input.type = "text";
      input.id = "room-name-input";
      input.value = currentName;
      input.maxLength = 24;

      nameEl.replaceWith(input);
      input.focus();

      const saveChanges = () => {
        const newVal = input.value.trim();
        if (newVal) {
          if (yjsSync) {
            const rMap = yjsSync.doc.getMap("roomInfo");
            // 🔒 #141: do NOT substitute 'Local-Clone' for an absent owner —
            // manufacturing the marker is how an unset field became a grant.
            const ownerVal = (rMap.get("owner") as string) || "";
            if (ownsOrMay(ownerVal, "build")) {
              yjsSync.doc.transact(() => {
                rMap.set("name", newVal);
              });
            } else {
              if (feedback)
                feedback.textContent = ownerGateRefusal(ownerVal, "rename");
              setTimeout(() => {
                if (feedback) feedback.textContent = "";
              }, 4000);
            }
          } else {
            nameEl.textContent = newVal;
          }
        }
        input.replaceWith(nameEl);
        // Repaint from the doc: the roomInfo observer fired INSIDE the
        // transact above, while the editor input was still mounted — and
        // updateRoomUI skips #room-name-display whenever #room-name-input
        // exists — so without this the display kept the pre-edit name until
        // the next unrelated doc change.
        if (yjsSync) {
          nameEl.textContent =
            (yjsSync.doc.getMap("roomInfo").get("name") as string) || "Lobby";
        }
      };

      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          saveChanges();
        } else if (ev.key === "Escape") {
          input.replaceWith(nameEl);
        }
      });

      input.addEventListener("blur", () => {
        saveChanges();
      });
    });
  }

  if (panel) {
    panel.addEventListener("click", (e) => {
      e.stopPropagation();
    });
  }

  if (panel && toggle) {
    toggle.addEventListener("click", () => {
      panel.classList.toggle("collapsed");
      toggle.textContent = panel.classList.contains("collapsed") ? "▼" : "▲";
      toggle.setAttribute(
        "aria-label",
        panel.classList.contains("collapsed")
          ? "Expand network details"
          : "Collapse network details",
      );
    });
  }

  // ⛓️ The CHIA row's switch (chiaLane.ts): TURN CHIA OFF arms CONFIRM, and
  // every act but that one takes a fresh tap, since the same button stands
  // where the last one was: a double-click or a held Enter would otherwise
  // confirm, or undo, what the player has not read.
  const laneBtn = document.getElementById(CHIA_LANE_BUTTON_ID) as HTMLButtonElement | null;
  if (laneBtn) {
    laneBtn.addEventListener("click", (e) => {
      if (laneBtn.getAttribute("aria-disabled") === "true") return;
      const act = laneBtn.dataset.act;
      if (act !== "arm" && !freshTap((e as MouseEvent).detail, performance.now(), chiaLaneChangedAt)) return;
      if (act === "arm") {
        chiaLaneArmed = true;
        chiaLaneError = null;
        chiaLaneChangedAt = performance.now();
        renderChiaLaneRow();
        return;
      }
      const turn = laneTurnOf(act);
      if (turn) void turnChiaLaneSwitch(turn);
    });
    // A held Enter or Space repeats its keydown, and each one taps the button.
    laneBtn.addEventListener("keydown", (e) => {
      if (laneKeyRepeat(e)) e.preventDefault();
    });
  }
  // 📖 LIST ME (listMe.ts), the CHIA switch's rules: LIST ME arms CONFIRM,
  // and CONFIRM and UNLIST ME each take a fresh tap.
  const listBtn = document.getElementById(LIST_ME_BUTTON_ID) as HTMLButtonElement | null;
  if (listBtn) {
    listBtn.addEventListener("click", (e) => {
      if (listBtn.getAttribute("aria-disabled") === "true") return;
      const act = listBtn.dataset.act;
      if (act !== "arm" && !freshTap((e as MouseEvent).detail, performance.now(), listMeChangedAt)) return;
      if (act === "arm") {
        listMeArmed = listMeTarget(localNodeLive ? localFingerprint : null);
        listMeError = null;
        listMeChangedAt = performance.now();
        renderListMeRow();
        return;
      }
      const on = listMeTurnOf(act);
      if (on !== null) void turnListMeSwitch(on);
    });
    // A held Enter or Space repeats its keydown, and each one taps the button.
    listBtn.addEventListener("keydown", (e) => {
      if (laneKeyRepeat(e)) e.preventDefault();
    });
  }
  // 🔦 The beacon switch (beaconSwitch.ts), LIST ME's rules: LIGHT BEACON
  // arms CONFIRM, and CONFIRM and PUT OUT each take a fresh tap.
  const beaconBtn = document.getElementById(BEACON_BUTTON_ID) as HTMLButtonElement | null;
  if (beaconBtn) {
    beaconBtn.addEventListener("click", (e) => {
      if (beaconBtn.getAttribute("aria-disabled") === "true") return;
      // Nothing is armed, lit or put out from a phone that is put away. The
      // phone is only slid offscreen, so the button may still hold the focus
      // and take Enter or Space with its warning out of sight: a pass that
      // finished warming puts the phone away under the player (the
      // auto-enter). An armed CONFIRM is dropped with the tap.
      if (!networkViewOnScreen()) {
        disarmBeacon();
        return;
      }
      const act = beaconBtn.dataset.act;
      if (act !== "arm" && !freshTap((e as MouseEvent).detail, performance.now(), beaconChangedAt)) return;
      if (act === "arm") {
        beaconArmed = beaconTarget(localNodeLive ? localFingerprint : null);
        beaconError = null;
        beaconChangedAt = performance.now();
        renderBeaconRow();
        return;
      }
      const lit = beaconTurnOf(act);
      if (lit !== null) void turnBeaconSwitch(lit);
    });
    // A held Enter or Space repeats its keydown, and each one taps the button.
    beaconBtn.addEventListener("keydown", (e) => {
      if (laneKeyRepeat(e)) e.preventDefault();
    });
  }
  // 🔒 The FAIR ONLY switch (fairOnlySwitch.ts), the beacon's rules: TURN ON
  // and TURN OFF each arm CONFIRM, and CONFIRM takes a fresh tap.
  const fairOnlyBtn = document.getElementById(FAIR_ONLY_BUTTON_ID) as HTMLButtonElement | null;
  if (fairOnlyBtn) {
    fairOnlyBtn.addEventListener("click", (e) => {
      if (fairOnlyBtn.getAttribute("aria-disabled") === "true") return;
      // Nothing is armed or turned from a phone that is put away (the
      // beacon's rule): an armed CONFIRM is dropped with the tap.
      if (!networkViewOnScreen()) {
        disarmFairOnly();
        return;
      }
      const act = fairOnlyBtn.dataset.act;
      const arm = fairOnlyArmOf(act);
      if (arm === null && !freshTap((e as MouseEvent).detail, performance.now(), fairOnlyChangedAt)) return;
      if (arm !== null) {
        fairOnlyArmed = fairOnlyArm(arm, localNodeLive ? localFingerprint : null);
        fairOnlyError = null;
        fairOnlyChangedAt = performance.now();
        renderFairOnlyRow();
        return;
      }
      const on = fairOnlyTurnOf(act);
      if (on !== null) void turnFairOnlySwitch(on);
    });
    // A held Enter or Space repeats its keydown, and each one taps the button.
    fairOnlyBtn.addEventListener("keydown", (e) => {
      if (laneKeyRepeat(e)) e.preventDefault();
    });
  }
  // The view's own ↑/↓ traversal (networkViewKeydown), and its stand-aside
  // from the flight stick at a helm (wireNetworkViewStick), wired once: the
  // view is in the page from the start, and the panel is moved into it.
  const netView = document.getElementById("phone-app-settings-network");
  if (netView) {
    netView.addEventListener("keydown", (e) => networkViewKeydown(netView, e));
    wireNetworkViewStick(netView);
  }

  // #231 P6b: the "share my card in this room" switch — writes the per-room
  // flag and re-sends the cap so the node honours it live.
  const shareToggle = document.getElementById(
    "share-card-toggle",
  ) as HTMLInputElement | null;
  if (shareToggle) {
    shareToggle.addEventListener("change", () => {
      const roomId = (window as unknown as { __ssfRoomId?: string })
        .__ssfRoomId;
      const on = shareToggle.checked;
      const state = document.getElementById("share-card-state");
      if (state) state.textContent = on ? "ON" : "OFF";
      // Recorded for this session first, persisted on top (#272 review round
      // 6): a browser that refuses the write (privacy mode, quota) must not
      // leave the switch saying OFF while the cap and the pass builders keep
      // reading the stored ON and the node keeps handing our card out.
      if (roomId) setShareCard(roomId, on);
      void networkProvider.refreshRoomCap();
      considerFindMe(); // 🤝 no knock is written for a room where it is off
      if (feedback) {
        // ⛓️ chiaLane.ts words it, and says so while Chia is off.
        feedback.textContent = shareCardFeedback(on, localNodeLive ? localFingerprint?.chia_lane : undefined);
        setTimeout(() => {
          if (feedback) feedback.textContent = "";
        }, 5000);
      }
    });
    refreshShareCardToggle(
      (window as unknown as { __ssfRoomId?: string }).__ssfRoomId,
    );
  }

  // ?seed= deep-link import (unchanged bootstrap path — only the input it
  // echoes into moved to the phone with #52).
  const urlSeed = new URL(window.location.href).searchParams.get("seed");
  if (urlSeed) {
    const imported = decodeBootstrapSeed(urlSeed);
    if (imported && isPlannedLink(imported.roomId)) {
      linkedTo = { roomId: imported.roomId, seed: urlSeed };
    } else if (imported) {
      // Registered SYNCHRONOUSLY, then refined: the boot reads the override
      // before this resolution can settle (it awaits the local node), so the
      // raw pass claims the slot at once — an explicit link outranks the
      // last-room resume and the default station whatever the timing — and
      // bootstrapNetworking awaits `urlSeedImport` to dial the bridged form.
      pendingBootstrapOverride = imported;
      suppliedUrlPass = { roomId: imported.roomId, seed: urlSeed };
      // 🚪 An invite link is an ask for its room: the player is taken
      // straight in, and waits there for whoever answers.
      playerAskedFor(imported.roomId);
      urlSeedImport = resolveBridgeBootstrap(imported)
        .then((resolved) => {
          // Another room was chosen while this one was looked up.
          if (pendingBootstrapOverride !== imported) return;
          pendingBootstrapOverride = resolved;
          if (feedback) {
            feedback.textContent =
              "Zero-config P2P Seed loaded from URL. Entering lobby...";
          }
        })
        .catch(() => {
          /* the raw pass stays registered — the loopback guard refreshes its cert */
        });
      const accessPassInput = document.getElementById(
        "access-pass-input",
      ) as HTMLInputElement | null;
      if (accessPassInput) {
        accessPassInput.value = window.location.href;
      }
    }
  }

  // (The Copy Invite handler and its R1 pre-flight warning live in the
  //  ACCESS app now — setupSpacePhoneOverlay + inviteReachabilityWarning.)

  // — Bootstrap-a-network controls (sovereign origin; every node seeds) —
  const bootstrapBtn = document.getElementById("network-bootstrap-link-btn");
  const bootstrapAddrInput = document.getElementById(
    "network-bootstrap-address",
  ) as HTMLInputElement | null;
  if (bootstrapAddrInput) {
    try {
      const saved =
        localStorage.getItem(BOOTSTRAP_ADDRESS_STORAGE_KEY) ??
        localStorage.getItem(LEGACY_BOOTSTRAP_ADDRESS_KEY);
      if (saved && !bootstrapAddrInput.value) {
        bootstrapAddrInput.value = saved;
      }
    } catch {
      /* storage unavailable — non-fatal */
    }
  }
  if (bootstrapBtn) {
    bootstrapBtn.addEventListener("click", async () => {
      const minted = await mintBootstrapLink(bootstrapAddrInput?.value ?? "");
      if (!minted.link) {
        if (feedback)
          feedback.textContent =
            minted.error ?? "Override invite generation failed.";
        return;
      }

      // #52: the shareable field lives in the ACCESS app now — write the
      // override-minted pass there so diagnostics keep a copyable artifact.
      const passOutput = document.getElementById(
        "access-pass-output",
      ) as HTMLInputElement | null;
      if (passOutput) {
        passOutput.value = minted.link;
      }

      if (feedback) {
        feedback.textContent =
          "Override invite written to the phone ACCESS app (diagnostics mode).";
      }
    });
  }

  const testBtn = document.getElementById("network-test-reach-btn");
  if (testBtn) {
    testBtn.addEventListener("click", async () => {
      if (feedback) feedback.textContent = "Self-testing reachability…";
      setNetworkRow("network-seeding-status", "TESTING…", "#d4a84b");
      const { ok, scope, error } = await testOwnReachability();
      if (ok && scope === "private") {
        setNetworkRow(
          "network-seeding-status",
          "SEEDING · verified on LAN",
          "#00e676",
        );
        if (feedback)
          feedback.textContent =
            "Reachable on your LAN. Friends outside your network need a public address or port-forward (UDP 4443).";
      } else if (ok && scope === "public") {
        setNetworkRow(
          "network-seeding-status",
          "SEEDING · verified (internet)",
          "#00e676",
        );
        if (feedback)
          feedback.textContent =
            "Self-test reached your node via the public address — internet peers should too.";
      } else if (ok) {
        setNetworkRow(
          "network-seeding-status",
          "NODE UP · loopback only",
          "#d4a84b",
        );
        if (feedback)
          feedback.textContent =
            "That address only works on this device — enter your LAN or public address.";
      } else if (scope === "public") {
        setNetworkRow(
          "network-seeding-status",
          "UNVERIFIED · self-test inconclusive",
          "#ffb300",
        );
        if (feedback)
          feedback.textContent = `Could not reach your public address from inside (${error ?? "no response"}). Many routers block hairpin dials — ask a friend to try the link, and check UDP 4443 forwarding.`;
      } else {
        setNetworkRow(
          "network-seeding-status",
          "BLOCKED · not reachable",
          "#ff1744",
        );
        if (feedback)
          feedback.textContent = `Self-test failed (${error ?? "no response"}). Check the address and that your firewall allows UDP 4443 in.`;
      }
    });
  }

  // Passive network-type readout (Network Information API where available)
  refreshConnectionTypeRow();
  const conn = (navigator as { connection?: EventTarget }).connection;
  conn?.addEventListener?.("change", refreshConnectionTypeRow);

  // R1: keep the REACHABILITY row (and the cached fingerprint feeding invite
  // hints) live. Portmapper mappings and the echo advert appear/heal minutes
  // after node startup, and the node classifies per request — poll gently.
  // This interval is also what renews the node origin's media trust
  // (tvConsent TV_NODE_TRUST_MS is sized to it, with a margin): lengthen one
  // and the other must follow.
  void refreshLocalFingerprint();
  window.setInterval(() => {
    void refreshLocalFingerprint();
  }, 60_000);

  // (The Use Link accept path moved to the ACCESS app with #52 — USE PASS
  //  runs the curtain-covered swap via accessBeamTransport, which already
  //  honors the transit latch the old handler guarded with review fix F5.)
}

/** Keep the ACCESS app's MY PASS field current for the room we just joined
 *  (pre-#52 this fed the network panel's share-link input). Runs per join,
 *  so after a transit/beam the visible pass always belongs to the CURRENT
 *  room without pressing GENERATE. */
/** The pass syncAccessPass last painted: a different one in the field is the
 *  player's own (GENERATE), which refreshPassHints leaves alone. */
let lastAutoPass = "";
/** Moves at every syncAccessPass: only the newest mint paints. */
let autoPassSeq = 0;

async function syncAccessPass(): Promise<void> {
  const passOutput = document.getElementById(
    "access-pass-output",
  ) as HTMLInputElement | null;
  if (!passOutput) {
    return;
  }

  const roomId = activeBootstrap?.roomId ?? "";
  const seq = ++autoPassSeq;
  const before = passOutput.value;
  const minted = await mintBootstrapLink();
  // 🤝 Moved rooms while minting (#338 review): the next room's join paints
  // its own pass. Nor over a newer mint, or a pass GENERATE or the
  // diagnostics override wrote while this one minted (#338 second review).
  if ((activeBootstrap?.roomId ?? "") !== roomId || seq !== autoPassSeq) return;
  if (passOutput.value !== before && passOutput.value !== lastAutoPass) return;
  if (minted.link) {
    passOutput.value = minted.link;
    lastAutoPass = minted.link;
    keepHomeFresh(minted);
  } else {
    passOutput.value =
      minted.error ??
      "Local node not reachable — launch the app (or Rust node) first.";
  }
}

/** Paint the ACCESS app's MY PASS room row (name + roomId) from the live
 *  session (#52). Called when the ACCESS view opens (covers offline/pre-join
 *  states), after a successful beam-in, and from the per-join roomInfo /
 *  players observers so a rename or ownership resolve repaints it live. */
// ── Room access mode (public-doors) ──────────────────────────────────────────
// The room's ENTRY policy, synced in roomInfo and surfaced at every door LED
// + the ACCESS app. PUBLIC = anyone enters; PASS = anyone with the link
// (today's default); KEYED = granted keys only (enforced once keyed identity
// ships — see brainstorming/keyed-identity-contacts-plan.md §9). Owner-set.
type AccessMode = "public" | "pass" | "keyed";

const ACCESS_MODE_COPY: Record<AccessMode, string> = {
  public: "PUBLIC · anyone can enter this room.",
  pass: "PASS · anyone with the link can enter (default).",
  keyed: "KEYED · granted keys only (enforced once keyed identity ships).",
};

function getRoomAccessMode(): AccessMode {
  const m = yjsSync?.doc.getMap("roomInfo").get("accessMode");
  return m === "public" || m === "keyed" ? m : "pass";
}

/** 🔒 #142: access mode is the lock-out surface — set it to `keyed` and nobody
 *  else gets in — so it belongs to the RAW deed holder, and to nobody that a
 *  company lets build there (the split is at `ownsOrMay`). */
function setRoomAccessMode(mode: AccessMode): void {
  if (!yjsSync || !currentRoomDeedIsMine()) return; // deed-holder-gated
  const rm = yjsSync.doc.getMap("roomInfo");
  yjsSync.doc.transact(() => rm.set("accessMode", mode));
}

/** Reflect the current access mode: tint the door LEDs + paint the ACCESS
 *  app's selector (deed-holder-editable, everyone else read-only). */
function applyAccessModeUI(mode: AccessMode): void {
  world.dockingSystem?.setAccessMode(mode);
  const isOwner = currentRoomDeedIsMine();
  const row = document.getElementById("access-mode-row");
  if (row) {
    for (const btn of row.querySelectorAll<HTMLButtonElement>(
      ".access-mode-btn",
    )) {
      const btnMode = btn.dataset.accessMode as AccessMode;
      btn.setAttribute("aria-checked", String(btnMode === mode));
      btn.disabled = !isOwner;
      btn.classList.toggle("is-disabled", !isOwner);
      btn.title = isOwner
        ? `Set room access to ${btnMode}`
        : "Only this module’s deed holder can change access mode";
    }
  }
  const note = document.getElementById("access-mode-note");
  if (note)
    note.textContent = isOwner
      ? ACCESS_MODE_COPY[mode]
      : `${ACCESS_MODE_COPY[mode]} (owner-set)`;
}

function refreshAccessRoomRow(): void {
  applyAccessModeUI(getRoomAccessMode());
  const nameEl = document.getElementById("access-room-name");
  const idEl = document.getElementById("access-room-id");
  if (!nameEl || !idEl) return;
  if (!yjsSync) {
    nameEl.textContent = "OFFLINE";
    idEl.textContent = "no room joined";
    return;
  }
  nameEl.textContent =
    (yjsSync.doc.getMap("roomInfo").get("name") as string | undefined) ||
    "Lobby";
  idEl.textContent = activeBootstrap?.roomId ?? getDefaultRoomId();
}

// ── 👥 Contacts app (keyed identity §8) ──────────────────────────────────────

let contactsAppInited = false;

function setContactsFeedback(msg: string): void {
  const el = document.getElementById("contacts-feedback");
  if (el) el.textContent = msg;
}

/** Bind the Contacts app once: share/import cards, recovery, friend/contact
 *  list actions (delegated). Re-render on any contacts change. */
function setupContactsApp(): void {
  if (contactsAppInited) return;
  contactsAppInited = true;

  const discoverableBox = document.getElementById(
    "contacts-discoverable",
  ) as HTMLInputElement | null;
  if (discoverableBox) {
    discoverableBox.checked = isDiscoverable();
    discoverableBox.addEventListener("change", () => {
      setDiscoverable(discoverableBox.checked);
      setContactsFeedback(
        discoverableBox.checked
          ? "Discoverable — re-share your card so friends can introduce you."
          : "No longer discoverable. New cards you share opt out.",
      );
    });
  }

  document
    .getElementById("contacts-share-btn")
    ?.addEventListener("click", () => {
      const card = encodeMyCard();
      const out = document.getElementById(
        "contacts-my-card",
      ) as HTMLInputElement | null;
      if (out) {
        out.value = card;
        out.select();
      }
      navigator.clipboard?.writeText(card).then(
        () =>
          setContactsFeedback(
            "Your card is copied — share it however you like.",
          ),
        () =>
          setContactsFeedback("Your card is shown above — copy it manually."),
      );
    });

  const addBtn = document.getElementById("contacts-add-btn");
  const addInput = document.getElementById(
    "contacts-add-input",
  ) as HTMLInputElement | null;
  addBtn?.addEventListener("click", () => {
    const raw = addInput?.value.trim();
    if (!raw) {
      setContactsFeedback("Paste a contact card first.");
      return;
    }
    const result = addContactFromCard(raw);
    if (!result.ok) {
      setContactsFeedback(result.error);
      return;
    }
    if (addInput) addInput.value = "";
    setContactsFeedback(
      result.isSelf
        ? "That's your own card."
        : `Added ${result.name} · 🔑 ${contactFingerprint(result.pub)}. Verify the fingerprint out-of-band.`,
    );
  });

  // Backup / restore (destructive — swaps your identity, so it says whose
  // backup was pasted and asks first, #79).
  document
    .getElementById("contacts-export-btn")
    ?.addEventListener("click", () => {
      void makeBackup().then(async ({ text, home, carried }) => {
        const out = document.getElementById(
          "contacts-recovery-out",
        ) as HTMLInputElement | null;
        if (out) {
          out.value = text;
          out.select();
        }
        const copied = await navigator.clipboard?.writeText(text).then(
          () => true,
          () => false,
        );
        const inIt = !home
          ? `It has no home in it yet${carried ? ", and takes you to the room you are in now" : ""}.`
          : carried
            ? `Your home${home.name ? `, ${home.name},` : ""} is in it.`
            : `The way to your home${home.name ? `, ${home.name},` : ""} is missing: this computer's node is not answering. Copy it again once it runs.`;
        setContactsFeedback(
          `${copied ? "Backup copied" : "Your backup is shown above, copy it yourself"}. ${inIt} ` +
            "Keep it somewhere only you control.",
        );
      });
    });
  const restoreIn = document.getElementById(
    "contacts-recovery-in",
  ) as HTMLInputElement | null;
  const restoreBtn = document.getElementById("contacts-import-key-btn");
  const restoreAsk = document.getElementById("contacts-restore-ask");
  const restoreYes = document.getElementById("contacts-restore-yes");
  const restoreNo = document.getElementById("contacts-restore-no");
  /** The pasted backup while the question about it is open, off the screen. */
  let asked: LoadedBackup | null = null;
  const showRestoreAsk = (read: LoadedBackup | null) => {
    asked = read;
    if (restoreAsk) restoreAsk.hidden = read === null;
    for (const el of [restoreIn, restoreBtn]) if (el) el.hidden = read !== null;
  };
  restoreBtn?.addEventListener("click", () => {
    const raw = restoreIn?.value.trim();
    if (!raw) {
      setContactsFeedback("Paste a backup or a recovery key to restore.");
      return;
    }
    const read = readBackup(raw);
    if (!read.ok) {
      setContactsFeedback(backupProblem(read.why));
      return;
    }
    if (restoreIn) restoreIn.value = "";
    const own = read.who.pub === getIdentityPub();
    if (own && !read.extras) {
      setContactsFeedback("That is your own key. You are this player already.");
      return;
    }
    const text = document.getElementById("contacts-restore-text");
    if (text) {
      // 🏠 A backup of one's own has news for a computer that only got the
      // key so far, or an older backup: the way home, above all (#79).
      text.textContent = own
        ? ownBackupInWords(read)
        : `${backupInWords(read, null)} Restoring it replaces you, ` +
          `🔑 ${getIdentityFingerprint()}, on this computer. If you have not saved your ` +
          `own backup, you can't come back.`;
    }
    if (restoreYes) restoreYes.textContent = own ? "Yes, load it" : `Yes, become ${read.who.fingerprint}`;
    setContactsFeedback("");
    showRestoreAsk(read);
    restoreNo?.focus();
  });
  restoreNo?.addEventListener("click", () => {
    showRestoreAsk(null);
    setContactsFeedback(`Nothing changed. You are still 🔑 ${getIdentityFingerprint()}.`);
  });
  restoreYes?.addEventListener("click", () => {
    const read = asked;
    showRestoreAsk(null);
    if (!read) return;
    const own = read.who.pub === getIdentityPub();
    const home = becomePlayer(read);
    // 🏠 The game starts afresh as that player: with a whole backup their name,
    // their fox, and the way home on the loading screen (#79). With a key alone
    // too: whatever is open goes by the key of the one who leaves, and so do the
    // contacts and rooms on the phone (playersHere.ts).
    setContactsFeedback(
      `${own ? "Your backup is loaded." : `You are 🔑 ${getIdentityFingerprint()} now.`} ` +
        (home ? "Taking you home…" : "Starting again…"),
    );
    setTimeout(() => window.location.reload(), 700);
  });

  // Delegated list actions (call, friend toggle, DM, remove) for both lists.
  const onListClick = (e: Event) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(
      "button[data-contact-act]",
    );
    if (!btn) return;
    const pub = btn.dataset.contactPub;
    if (!pub) return;
    switch (btn.dataset.contactAct) {
      case "friend":
        setFriend(pub, true);
        setContactsFeedback("Added to friends.");
        break;
      case "unfriend":
        setFriend(pub, false);
        setContactsFeedback("Removed from friends.");
        break;
      case "remove":
        removeContact(pub);
        setContactsFeedback("Contact removed.");
        break;
      case "dm":
        openDirectMessage(pub);
        break;
      case "call": {
        // 📞 A phone call: sound and the voice-moved fox on the call card,
        // our fox holding its phone to its ear while it lasts.
        const calls = getCalls();
        const why = calls ? calls.ring([pub], { phone: true }) : "CALLS ARE NOT READY YET";
        setContactsFeedback(why ? `Can't call: ${why}` : `Calling ${getContact(pub)?.name ?? "them"}…`);
        break;
      }
    }
  };
  document
    .getElementById("contacts-friends-list")
    ?.addEventListener("click", onListClick);
  document
    .getElementById("contacts-all-list")
    ?.addEventListener("click", onListClick);

  // Keep the app live while it (or anything) mutates the contacts store or the
  // mesh peer store (room harvest densifies the mesh while you're in a room).
  subscribeContacts(() => {
    if (isContactsAppOpen()) refreshContactsApp();
  });
  subscribePeers(() => {
    if (isContactsAppOpen()) refreshContactsApp();
  });
}

function isContactsAppOpen(): boolean {
  const el = document.getElementById("phone-app-contacts");
  return !!el && el.classList.contains("active");
}

function contactRowHtml(
  name: string,
  pub: string,
  opts: { friend: boolean },
): string {
  const fp = contactFingerprint(pub);
  const safeName = escapeHtml(name);
  const safePub = escapeHtml(pub); // defense-in-depth: pub is canonical b64url today, but never trust it into HTML
  const friendBtn = opts.friend
    ? `<button type="button" data-contact-act="unfriend" data-contact-pub="${safePub}" title="Remove from friends">★</button>`
    : `<button type="button" data-contact-act="friend" data-contact-pub="${safePub}" title="Add to friends">☆</button>`;
  const dmBtn = opts.friend
    ? `<button type="button" data-contact-act="dm" data-contact-pub="${safePub}" title="Direct message">💬</button>`
    : "";
  return `<div class="contact-row" role="listitem">
    <span class="contact-name" title="${safePub}">${safeName}</span>
    <span class="contact-fp" title="Identity fingerprint">🔑 ${fp}</span>
    <span class="contact-actions"><button type="button" data-contact-act="call" data-contact-pub="${safePub}" title="Phone call">📞</button>${dmBtn}${friendBtn}<button type="button" data-contact-act="remove" data-contact-pub="${safePub}" title="Remove contact">✕</button></span>
  </div>`;
}

function refreshContactsApp(): void {
  const nameEl = document.getElementById("contacts-my-name");
  const fpEl = document.getElementById("contacts-my-fp");
  if (nameEl) nameEl.textContent = getPlayerName();
  if (fpEl) fpEl.textContent = `🔑 ${getIdentityFingerprint()}`;
  const homeEl = document.getElementById("contacts-backup-home");
  if (homeEl) {
    const home = homeNow();
    homeEl.textContent = home
      ? `🏠 It leads to your home${home.name ? `, ${home.name}` : ""}. To change home, press WAKE UP HERE on a clone vat in another module of yours.`
      : "🏠 You have no home yet, so it leads to the room you are in now. Press WAKE UP HERE on a clone vat in the module you want to start in, then copy a backup.";
  }

  const friends = listFriends();
  const all = listContacts();
  const friendsList = document.getElementById("contacts-friends-list");
  const allList = document.getElementById("contacts-all-list");
  if (friendsList) {
    friendsList.innerHTML = friends.length
      ? friends
          .map((c) => contactRowHtml(c.name, c.pub, { friend: true }))
          .join("")
      : '<div class="phone-access-note">No friends yet — add a contact, then tap ☆ to make them a friend.</div>';
  }
  if (allList) {
    allList.innerHTML = all.length
      ? all
          .map((c) => contactRowHtml(c.name, c.pub, { friend: c.friend }))
          .join("")
      : '<div class="phone-access-note">No contacts yet — share your card and paste one back.</div>';
  }
  const meshNote = document.getElementById("contacts-mesh-note");
  if (meshNote) {
    const n = peerCount();
    const routable = listPeers().filter((p) => p.hints != null).length;
    meshNote.textContent = n
      ? `${n} peer${n === 1 ? "" : "s"} known · ${routable} with a live route. Every verified identity you meet strengthens the network.`
      : "Every verified identity you meet strengthens the peer network.";
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) =>
    ch === "&"
      ? "&amp;"
      : ch === "<"
        ? "&lt;"
        : ch === ">"
          ? "&gt;"
          : ch === '"'
            ? "&quot;"
            : "&#39;",
  );
}

/** 🕸️ Mesh harvest (§7 M1): fold every contact/friend into the peer store.
 *  Friends outrank plain contacts; hints (reachability) carry through. */
function harvestContactsIntoMesh(): void {
  for (const c of listContacts()) {
    recordPeer({
      pub: c.pub,
      name: c.name,
      hints: (c.hints as RoomMemberHint | undefined) ?? null,
      trust: c.friend ? "friend" : "contact",
    });
  }
}

/** 🕸️ Mesh harvest (§7 M1): fold room co-members into the peer store — but
 *  ONLY those whose name↔key self-cert verifies (an unverified keyB64 is an
 *  untrusted claim anyone could write into the map). A room encounter carries
 *  identity, not a route, so it seeds the graph at 'room' trust until a card or
 *  introduction supplies reachability. */
const verifiedCertCache = new Set<string>(); // memo of (keyB64|name|keySig) already verified
function harvestRoomPlayersIntoMesh(players: {
  forEach: (cb: (v: unknown) => void) => void;
}): void {
  players.forEach((value) => { provenPlayer(value); });
}

/** Whose players entry this is, by their key, if that backs the name in it. */
function provenPlayer(value: unknown): Named | null {
  const e = (value ?? {}) as Partial<PlayerEntry>;
  if (!e.keyB64 || !e.keySig || !e.name) return null;
  const player = { key: e.keyB64, name: e.name };
  // Memoize the Ed25519 verify so a busy players map (a name/outfit edit fires
  // the observer) doesn't re-verify every entry each change (review perf).
  const cacheKey = `${e.keyB64}|${e.name}|${e.keySig}`;
  if (verifiedCertCache.has(cacheKey)) return player; // verified + recorded already
  if (!verifyNameCert(e.name, e.keyB64, e.keySig)) return null;
  verifiedCertCache.add(cacheKey);
  recordPeer({ pub: e.keyB64, name: e.name, hints: null, trust: "room" });
  return player;
}

/** 🦊 The others in the room, by their fox's rig, as far as their key backs their name. (A fox
 *  that two entries claim may be either's, so it is nobody's: peerLooks.ts.) */
function foxesHere(): Map<string, Named> {
  const lanes = new Map([...remoteLastSeen].filter(([, at]) => heardOf(at)).map(([peer]) => [laneOfPeerId(peer), peer]));
  const foxes = new Map<string, Named | null>();
  for (const entry of (yjsSync?.doc.getMap("players").values() ?? []) as Iterable<Partial<PlayerEntry> | null>) {
    const peer = typeof entry?.lane === "string" ? lanes.get(entry.lane) : undefined;
    if (peer) foxes.set(peer, foxes.has(peer) ? null : provenPlayer(entry));
  }
  return new Map([...foxes].filter((fox): fox is [string, Named] => fox[1] !== null));
}

/** 🎟️ What the players' entries in the room say of tickets that were handed in. */
const ticketsSaid = (): unknown[] => [...(yjsSync?.doc.getMap("players").values() ?? [])].map((entry) => (entry as Partial<PlayerEntry> | null)?.tickets).filter((says) => says !== undefined);

/** 🎁 Those to give something to (packApp.ts)… */
const othersToGive = (): readonly Named[] => toPickFrom([...foxesHere().values()], [], getIdentityPub());

/** 📦 …and those to pick from who else may open a crate (crateUI.ts): friends, too. */
const peopleToName = (): readonly Named[] =>
  toPickFrom(othersToGive(), listFriends().map(({ pub, name }) => ({ key: pub, name })), getIdentityPub());

/** 🤝 Is the player with this key in the room? */
const isPlayerHere = (player: string): boolean => [...foxesHere().values()].some(({ key }) => key === player);

/** Where the fox of the player with this key is, if they are here. */
function foxOf(player?: string): { x: number; z: number } | undefined {
  const rig = [...foxesHere()].find(([, { key }]) => key === player)?.[0];
  return world?.remotePlayers.get(rig ?? "")?.rig.masterGroup.position;
}

/** 🎁 Where a sack for one of them goes: beside the player, who turns to it. */
const spotForSack = (friend?: Named) => (item: FurnitureItem): SpawnSpot | null => {
  const spot = spotAtHand(world, item, foxOf(friend?.key));
  if (spot) world.getPlayer().faceToward(spot.x, spot.z);
  return spot;
};

/** 🎁 The player whose fox a click meets, no further off than `far`, if there is something in
 *  the pack to give them. */
function friendUnder(ray: THREE.Raycaster, far = Infinity): Named | null {
  const fox = oreTotal(readPack()) > 0 ? world.foxUnder(ray) : null;
  return fox && fox.far < far ? foxesHere().get(fox.id) ?? null : null;
}

// ── ✍️ Room chat lines, signed (chat rooms plan, slice 1) ─────────────────────

/** Push one line into the room's own chat, signed by this player's identity
 *  key over the room, the name, the time, the text and any card riding with
 *  it (chatSign.ts). Every way a line is written comes here: the phone's
 *  chat, MAPS' SHARE IN CHAT and the desk's CHAT ROOMS. False with no room. */
function pushRoomChatLine(text: string, extra: { plan?: FlightPlan; invite?: string } = {}): boolean {
  const sync = yjsSync;
  if (!sync) return false;
  const sharedChat = sync.doc.getArray("chat");
  const authorName = getPlayerName();
  const signed = signRoomChatLine(sync.roomId, { authorName, text, plan: extra.plan, invite: extra.invite });
  sync.doc.transact(() => {
    sharedChat.push([
      {
        // S2: authorId is the stable identity (isMe check); authorName is
        // denormalized for display + legacy readers.
        authorId: getPlayerId(),
        authorName,
        text,
        atTick: localSeq,
        scope: "global",
        // 💬 Bubble anchor (additive; legacy readers ignore): the sender's
        // position at send time — remote clients pop the bubble over the
        // avatar nearest this spot (no lane↔player mapping exists yet).
        ...((): { atX?: number; atZ?: number } => {
          try {
            const p = world?.getPlayer()?.getPosition();
            return p ? { atX: p.x, atZ: p.z } : {};
          } catch {
            return {};
          }
        })(),
        ...(extra.plan ? { plan: extra.plan } : {}),
        ...(extra.invite ? { invite: extra.invite } : {}),
        ...signed,
      },
    ]);
    // 💾 Tier A (plan §3.3): cap chat IN THE DOC so the room doc — and its
    // cached snapshot, and every sync — stays bounded. Concurrent trims
    // delete overlapping ranges idempotently (CRDT-safe).
    const excess = sharedChat.length - 200;
    if (excess > 0) sharedChat.delete(0, excess);
  });
  return true;
}

/** 💬 The module's own chat, as the desk's CHAT ROOMS app reads it: THIS
 *  ROOM in its list. Lines checked as the phone's log checks them. */
function moduleChatLines(): ModuleChatLine[] {
  const sync = yjsSync;
  if (!sync) return [];
  const out: ModuleChatLine[] = [];
  for (const item of sync.doc.getArray("chat").toArray() as Record<string, unknown>[]) {
    const check = checkRoomChatLine(sync.roomId, item);
    if (check === "bad") continue;
    out.push({
      key: check === "signed" ? String(item.key) : "",
      name: String(item.authorName ?? ""),
      text: String(item.text ?? ""),
      at: check === "signed" ? Number(item.ts) : 0,
      mine: isOwnRoomChatLine(item, check, getPlayerId()),
      signed: check === "signed",
      plan: parseFlightPlan(item.plan),
      invite: check === "signed" && typeof item.invite === "string" ? item.invite : null,
    });
  }
  return out;
}

// ── 💬 Direct-message overlay (keyed identity §8) ────────────────────────────

let dmOverlayInited = false;
let dmActivePeer: string | null = null;
let dmActiveSession: DmSession | null = null;
let dmObserver: (() => void) | null = null;

function setupDmOverlay(): void {
  if (dmOverlayInited) return;
  dmOverlayInited = true;
  document
    .getElementById("dm-close")
    ?.addEventListener("click", closeDmOverlay);
  const form = document.getElementById("dm-form") as HTMLFormElement | null;
  const input = document.getElementById("dm-input") as HTMLInputElement | null;
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input?.value ?? "";
    if (!text.trim() || !dmActiveSession) return;
    sendMessage(dmActiveSession, text);
    if (input) input.value = "";
    renderDmMessages(); // local echo is immediate; the observer covers remote
  });
  // Esc closes the DM (capture so it beats the phone's Esc-to-home handler).
  window.addEventListener(
    "keydown",
    (e) => {
      if (
        e.key === "Escape" &&
        !document.getElementById("dm-overlay")?.hasAttribute("hidden")
      ) {
        e.stopPropagation();
        closeDmOverlay();
      }
    },
    true,
  );
}

function setDmStatus(text: string): void {
  const el = document.getElementById("dm-status");
  if (el) el.textContent = text;
}

function renderDmMessages(): void {
  const list = document.getElementById("dm-messages");
  if (!list || !dmActiveSession) return;
  const me = getIdentityPub();
  const msgs: DirectMessage[] = readMessages(dmActiveSession);
  if (!msgs.length) {
    list.innerHTML =
      '<div id="dm-empty">No messages yet — say hello. Messages are signed (authenticated), not encrypted.</div>';
    return;
  }
  list.innerHTML = msgs
    .map((m) => {
      const mine = m.author === me;
      const time = new Date(m.ts).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      return `<div class="dm-msg ${mine ? "dm-mine" : "dm-theirs"}">${escapeHtml(m.text)}<span class="dm-msg-meta">${escapeHtml(mine ? "you" : m.authorName)} · ${time}</span></div>`;
    })
    .join("");
  list.scrollTop = list.scrollHeight;
}

/** Open a friend's private conversation — connects the DM transport (dialing
 *  them via their card hints) and streams the signed history. */
function openDirectMessage(pub: string): void {
  setupDmOverlay();
  const contact = getContact(pub);
  const overlay = document.getElementById("dm-overlay");
  const nameEl = document.getElementById("dm-peer-name");
  const fpEl = document.getElementById("dm-peer-fp");
  if (nameEl) nameEl.textContent = contact?.name ?? "Contact";
  if (fpEl) fpEl.textContent = `🔑 ${contactFingerprint(pub)}`;
  dmActivePeer = pub;
  overlay?.removeAttribute("hidden");
  document.getElementById("dm-messages")!.innerHTML =
    '<div id="dm-empty">Connecting…</div>';
  setDmStatus("connecting");
  (document.getElementById("dm-input") as HTMLInputElement | null)?.focus();

  // Prefer the contact card's own route; fall back to the mesh peer store
  // (§7 M1 consume) — a route another encounter/introduction supplied.
  const hints =
    (contact?.hints as RoomMemberHint | undefined) ?? hintsFor(pub) ?? null;
  openDm(pub, hints).then(
    (session) => {
      if (dmActivePeer !== pub) return; // user already navigated away
      dmActiveSession = session;
      (window as any).__ssfDM.active = session; // debug hook (matches __players etc.)
      setDmStatus("connected");
      gossipIntroductions(session); // §7 M2: densify the mesh over this friend link
      renderDmMessages();
      // Live updates: re-render on any change to the conversation array.
      const obs = () => {
        if (dmActivePeer === pub) renderDmMessages();
      };
      session.messages.observe(obs);
      dmObserver = () => session.messages.unobserve(obs);
    },
    (err) => {
      if (dmActivePeer !== pub) return;
      setDmStatus("offline");
      const list = document.getElementById("dm-messages");
      if (list)
        list.innerHTML = `<div id="dm-empty">Could not reach ${escapeHtml(contact?.name ?? "contact")} — they may be offline. ${escapeHtml(String(err?.message ?? ""))}</div>`;
    },
  );
}

function closeDmOverlay(): void {
  document.getElementById("dm-overlay")?.setAttribute("hidden", "");
  if (dmObserver) {
    dmObserver();
    dmObserver = null;
  }
  const peer = dmActivePeer;
  dmActivePeer = null;
  dmActiveSession = null;
  // Keep the transport warm briefly? No — tear it down so we don't hold a
  // connection per contact. A re-open reconnects (fast; node stays warm).
  if (peer) void closeDm(peer);
}

/**
 * 🤝 §7 M2: gossip signed friend-of-friend introductions over an open DM. We
 * publish introductions for OUR discoverable contacts (the friend learns routes
 * to them), and ingest the ones they publish (trust + consent gated) into the
 * mesh peer store — so the network densifies from every friend connection.
 */
const gossipedSessions = new WeakSet<DmSession>();

function gossipIntroductions(session: DmSession): void {
  if (gossipedSessions.has(session)) return; // once per session (re-open/double-tap guard)
  gossipedSessions.add(session);
  const introsArr = session.sync.doc.getArray<Introduction>("intros");

  // Publish OUR discoverable contacts' introductions once — each carries the
  // subject's OWN signed card (reconstructCard), so consent is subject-proven.
  const mine = makeIntroductions(
    listContacts()
      .map(reconstructCard)
      .filter((c): c is ContactCard => !!c),
  );
  if (mine.length)
    session.sync.doc.transact(() => {
      introsArr.push(mine);
    });

  // Delta-ingest: process only entries past the cursor on each fire (no O(n^2)
  // full re-verify), deduped by (subjectPub, introducerPub).
  const seen = new Set<string>();
  let cursor = 0;
  const ingestNew = () => {
    const all = introsArr.toArray();
    for (; cursor < all.length; cursor++) {
      const intro = all[cursor];
      const key =
        intro && intro.card ? `${intro.card.pub}|${intro.introducerPub}` : "";
      if (!key || seen.has(key)) continue;
      seen.add(key);
      ingestIntroduction(intro, {
        // Trust the introducer iff it's the friend we're DMing, or already a
        // vetted (friend/contact) peer in our store — never an unvetted key.
        isTrustedIntroducer: (introPub) => {
          if (introPub === session.peerPub) return true;
          const p = getPeer(introPub);
          return !!p && (p.trust === "friend" || p.trust === "contact");
        },
        record: ({ pub, name, hints, introducer }) =>
          recordPeer({ pub, name, hints, trust: "introduced", introducer }),
      });
    }
  };
  ingestNew();
  introsArr.observe(ingestNew);
}

// ── MY ROOMS list (issue #60 staged room-list) ───────────────────────────────

/** The room a just-added pass should auto-enter once it warms to READY (the
 *  streamlined "join now" flow), or the home the phone looks for (🧬
 *  backToMyVat). Cleared on enter, on OFFLINE timeout, or when the user makes
 *  a manual choice (ENTER/JUMP another room). */
const roomWait = new RoomWait(askForRoom);

/** 🚪 The player asked for `roomId` just now (roomAsked.ts). A room that is
 *  warmed or joined for the ask tells this computer's node so in the cap it
 *  sends by itself. The room they stand in sends none when they paste its
 *  pass again, as they may while nobody there has answered, so its session
 *  sends one here: a knock queued for it counts as waited for from then on.
 *  Where the room itself is here already, from a copy of it, that one cap is
 *  the whole of it: they are in, and the ask is answered as at a join. */
function askForRoom(roomId: string): void {
  playerAskedFor(roomId);
  considerFindMeInTime();
  if (activeBootstrap?.roomId !== roomId) return;
  void networkProvider.refreshRoomCap(); // it reads the ask as it is called
  if (yjsSync?.roomId === roomId && roomIsHere(yjsSync)) playerIsIn(roomId);
}

/** Enter a room from its pass — the ACCESS beam, now fast because a READY
 *  room is already warm on the node (no minutes-long re-dial). Also the DEV
 *  "jump now" path (immediate, before READY). `say` takes its progress and
 *  failures: the ACCESS app's feedback line unless given (the holotable's
 *  BEAM INTO puts them on a hint, #192). `toRoomView`: accessBeamTransport. */
async function enterRoomFromPass(seed: string, say?: (msg: string) => void, toRoomView = false): Promise<void> {
  const setAccessFeedback = say ?? ((msg: string) => {
    const el = document.getElementById("access-feedback");
    if (el) el.textContent = msg;
  });
  if (world.getPlayer().isInAdapterTransit()) {
    setAccessFeedback(
      "Docking transit in progress — enter once you are through.",
    );
    return;
  }
  const roomId = decodeBootstrapInput(seed)?.roomId;
  const turn = roomId ? await turnAtVatOf(roomId, seed) : {};
  if (!turn) return;
  if (turn.refused) {
    setAccessFeedback(turn.refused);
    showHint(turn.refused, 9000); // (that line may be out of sight)
    return;
  }
  setAccessFeedback("Entering room…");
  const result = await accessBeamTransport(seed, toRoomView);
  if (turn.buys && result !== "ok") callOff(turn.buys);
  if (result === "busy") {
    setAccessFeedback(
      "A transit is already in progress — try again in a moment.",
    );
    return;
  }
  if (result instanceof Error) {
    setAccessFeedback(
      result instanceof StrandedOfflineError
        ? `Entry failed — ${result.message}. No room to return to — node OFFLINE.`
        : `Entry failed — ${result.message}. Returned to your room.`,
    );
    return;
  }
  if (roomId && turn.isPaid) cloneOwed = { roomId, asking: false, buys: turn.buys };
  setAccessFeedback("Welcome aboard.");
  refreshAccessRoomRow();
}

// ── 🧬 The line at the clone vats (vatLine.ts) ────────────────────────────────

/** The player's place in the line of the room they are in. */
let vatPlace: { doc: Y.Doc; place: VatPlace } | null = null;

/** They wait for a vat, in this room or another one, and go on playing meanwhile. */
let vatQueue: { says: string; stop: () => void } | null = null;

const vatLineIn = (doc: Y.Doc | undefined): LineMap | undefined => doc?.getMap(VAT_LINE_MAP) as LineMap | undefined;

/** Undefined while nothing of the room has reached this page: no line then. */
function vatPlaceHere(): VatPlace | undefined {
  const sync = yjsSync;
  if (!sync || (!sync.serverSynced && sync.doc.getMap("furniture").size === 0)) return undefined;
  if (vatPlace?.doc !== sync.doc) {
    vatPlace = {
      doc: sync.doc,
      place: new VatPlace({
        me: getPlayerId(),
        map: () => vatLineIn(sync.doc),
        vats: () => world.vatIds(),
        prefer: () => preferredSpawnVat(sync.roomId),
        settleMs: SETTLE_MS,
        now: () => performance.now(),
        wall: () => Date.now(),
      }),
    };
  }
  return vatPlace.place;
}

function onVatStep(step: "in" | "out" | "gone", vatId: string): void {
  const place = vatPlaceHere();
  if (step === "in") {
    place?.enter(vatId);
    cameOutOf = { roomId: activeBootstrap?.roomId ?? "", vatId };
    noteVatHere();
  } else if (step === "out") place?.leave();
  else place?.drop();
}

/** The player comes out of a vat of the room they are in: one more they can go back to. */
function noteVatHere(): void {
  const roomId = activeBootstrap?.roomId;
  // (Not of the one a player sees who has come to no room yet: world.playerHome.)
  if (!roomId || (roomId === getDefaultRoomId() && !ownModuleMade())) return;
  noteVatUsed(getIdentityPub(), { roomId, name: roomNameNow(roomId), pass: wayInto(roomId), at: Date.now() });
}

/** The others who have a vat of this room, for world.ts to show. */
function vatGuests(): VatGuest[] {
  const place = vatPlaceHere();
  if (!place) return [];
  const line = place.line();
  const players = vatPlace!.doc.getMap("players");
  return [...vatHolders(line)].filter(([, who]) => who !== getPlayerId()).map(([vat, who]) => {
    const lane = (players.get(who) as Partial<PlayerEntry> | undefined)?.lane;
    return { who, vat, peer: lane ? `peer-${lane}` : null, step: line.get(who)?.step };
  });
}

/** The last vat that they came out of. */
let cameOutOf: { roomId: string; vatId: string } | null = null;

/** The player beamed into this room, and its station has yet to give what their clone takes. 🏷️ `buys`:
 *  what they have yet to pay its owner for it. */
let cloneOwed: { roomId: string; asking: boolean; buys?: Purchase } | null = null;

/** …which it does as soon as it is known what it has (cloneHere.ts): looked at once a second. */
async function tendClone(): Promise<void> {
  const owed = cloneOwed;
  if (!owed || owed.asking) return;
  const { roomId, buys } = owed;
  if (activeBootstrap?.roomId !== roomId) {
    cloneOwed = null;
    if (buys) callOff(buys); // they left again before any of it was given
    return;
  }
  owed.asking = true;
  try {
    const took = await payForClone(roomId, cameOutOf?.roomId === roomId ? cameOutOf.vatId : null);
    if (!took) return;
    if (cloneOwed === owed) cloneOwed = null;
    if (buys && yjsSync) void payNow(yjsSync.doc, buys);
    const says = [tookWords(took), buys ? paysWords(buys) : ""].filter(Boolean).join(" ");
    if (says) tellNews([{ says: `🧬 ${says}` }]);
  } finally {
    owed.asking = false;
  }
}

/** How long the look at another room's line may hold a trip up. */
const VAT_LINE_LOOK_MS = 2_500;
/** What a room is asked is on the screen if it takes longer than this. */
const VAT_ASK_SHOWS_MS = 700;

/** A copy of a room that the player isn't in, to read, and to take a place in its line. */
interface RoomCopy {
  doc(): Y.Doc | undefined;
  /** The room has just answered: this is what it says now. */
  fresh: boolean;
  hangUp(): Promise<void>;
}

/** What comes of this, or null where that takes longer than `limitMs`. `says`: what the notice says
 *  meanwhile, which the player can call off. */
function waitNoted<T>(coming: Promise<T>, limitMs: number, says: string): Promise<T | "stopped" | null> {
  return new Promise((done) => {
    const queue = { says: "", stop: () => end("stopped") };
    const end = (answer: T | "stopped" | null): void => {
      clearTimeout(limit);
      clearTimeout(slow);
      if (vatQueue === queue) vatQueue = null;
      paintVatWait();
      done(answer);
    };
    const limit = setTimeout(end, limitMs, null);
    const slow = setTimeout(() => {
      queue.says = says;
      paintVatWait();
    }, VAT_ASK_SHOWS_MS);
    if (says) vatQueue = queue;
    void coming.then(end);
  });
}

/** …which a session of its own opens, for `limitMs` at most, with that notice. Null: no answer. */
async function askRoom(seed: string, limitMs: number, says = ""): Promise<RoomCopy | "stopped" | null> {
  if (!roomSessionDeps) return null;
  const opening = openRoomSession(roomSessionDeps, seed);
  const session = await waitNoted(opening, limitMs, says);
  if (!session || session === "stopped") {
    void opening.then((late) => late?.close());
    return session;
  }
  const before = encodeStateVector(session.doc);
  return {
    doc: () => (session.closed ? undefined : session.doc),
    fresh: true,
    async hangUp() {
      await session.confirm(before, 1_000); // the place is kept for the way there
      session.close();
    },
  };
}

/** 🏷️ What the player last said yes to pay for a clone there, in mojos, as the page that they pressed
 *  had it. It may cost something else by the time they go. */
let saidYes: { roomId: string; pays: number; at: number } | null = null;
/** …which holds for so long: the look for a home that is far off is over by then. */
const YES_HOLDS_MS = 120_000;

/** (Once.) */
function yesTo(roomId: string): number {
  const [yes, now] = [saidYes, performance.now()];
  saidYes = null;
  return yes?.roomId === roomId && now - yes.at < YES_HOLDS_MS ? yes.pays : 0;
}

/** The node gives up on a payment sooner than this. */
const SIGN_LIMIT_MS = 65_000;

/** Their wallet signs a payment of that for a clone there, if it isn't more than what they said yes
 *  to. "stopped": they called it off. In words: why there is none. */
async function signedFor(doc: Y.Doc, roomId: string, fee: Fee, most: number): Promise<Purchase | "stopped" | { refused: string }> {
  const name = knownRoomName(roomId);
  if (fee.amount > most) return { refused: dearerWords(fee, name) };
  const signing = signFor(doc, roomId, "clone", fee);
  const signed = await waitNoted(signing, SIGN_LIMIT_MS, signsWords(fee, name));
  if (signed && signed !== "stopped" && isPurchase(signed)) return signed;
  if (!signed || signed === "stopped") void signing.then((late) => { if (isPurchase(late)) callOff(late); });
  return signed === "stopped" ? signed : { refused: unpaidWords(fee, name, signed ?? SILENT) };
}

/** How the player's turn at a vat came out. */
interface VatTurn {
  /** They stay where they are, and why. */
  refused?: string;
  /** The station there gives what their clone takes, … */
  isPaid?: boolean;
  /** …and they pay this to its owner. Their wallet has signed it: once they are there it is sent
   *  (payNow), or never (callOff). */
  buys?: Purchase;
}

/** The turn at a vat of the room the player beams to. They wait for it where they
 *  are. Null: they called it off. A room that has no vat, or whose line can't be
 *  read from here, is entered at once, and they wait there if they have to.
 *
 *  🧬 From the day on that a clone takes anything (cloneCost.ts) its station has to have a
 *  vat that is ready, which they hear before they leave: as they ask, and once more as
 *  their turn comes. They are not turned away by what an old copy of the room says, and
 *  not let in by none. (A module of their own that nobody has been in yet is theirs to
 *  enter in any case.)
 *
 *  🏷️ What its owner asks for it their wallet signs before they get in line, so that nobody waits for
 *  a vat that they can't pay. */
async function turnAtVatOf(roomId: string, seed: string): Promise<VatTurn | null> {
  vatQueue?.stop();
  const most = yesTo(roomId);
  if (activeBootstrap?.roomId === roomId) return {};
  const name = knownRoomName(roomId);
  const counts = clonesCost() && !isOfficialRoom(roomId) && !mintedRoomIds.has(roomId);
  let copy: RoomCopy | null = passState(roomId) === "ready" && passDoc(roomId)
    ? { doc: () => passDoc(roomId), fresh: false, hangUp: async () => {} }
    : null;
  const ask = async (): Promise<RoomCopy | "stopped" | null> => askRoom(seed, counts ? ROOM_SESSION_OPEN_MS : VAT_LINE_LOOK_MS, counts ? askingWords(name) : "");
  if (!copy && (counts || roomHostedHere(roomId))) {
    const asked = await ask();
    if (asked === "stopped") return null;
    copy = asked;
  }
  if (!copy) return counts ? { refused: whyNoClone("silent", name) } : {};
  const answer = (): VatAnswer => {
    const at = copy?.doc();
    return at ? beamTerms(at, roomId) : "silent";
  };
  if (counts && !isReady(answer()) && !copy.fresh) {
    const asked = await ask(); // somebody may have brought it since
    if (asked === "stopped") return null;
    if (!asked) return { refused: whyNoClone(answer(), name, /* late */ true) };
    copy = asked;
  }
  const { doc, hangUp } = copy;
  let buys: Purchase | undefined;
  /** They stay. (The room answers nothing after it is hung up on.) */
  const stay = async (refused?: string): Promise<VatTurn | null> => {
    if (buys) callOff(buys);
    await hangUp();
    return refused === undefined ? null : { refused };
  };
  const why = (): string => (counts ? whyNoClone(answer(), name) : "");
  let refused = why();
  if (refused) return stay(refused);
  /** Why there is no payment for what is asked, null if they called it off, or "". */
  const pay = async (): Promise<string | null> => {
    const [at, vat] = [doc(), answer()];
    if (buys) callOff(buys);
    buys = undefined;
    if (!counts || !at || typeof vat !== "object" || !vat.fee) return "";
    const signed = await signedFor(at, roomId, vat.fee, most);
    if (signed === "stopped") return null;
    if ("refused" in signed) return signed.refused;
    buys = signed;
    return "";
  };
  const unpaid = await pay();
  if (unpaid !== "") return stay(unpaid ?? undefined);
  const place = new VatPlace({
    me: getPlayerId(),
    map: () => vatLineIn(doc()),
    vats: () => { const at = doc(); return at ? vatTanksIn(at) : []; },
    prefer: () => preferredSpawnVat(roomId),
    settleMs: 0, // of two who go at the same moment, one waits there
    now: () => performance.now(),
    wall: () => Date.now(),
  });
  const goes = await vatTurnComes(place, name, () => !doc() || place.vatless, () => activeBootstrap?.roomId === roomId);
  if (!goes) return stay();
  // Whoever was before them may have had the last of it.
  refused = why();
  if (!refused && buys && isOld(buys)) {
    const keeps = setInterval(() => place.ask(), 1_000); // the vat is still theirs
    const again = await pay();
    clearInterval(keeps);
    if (again === null) {
      place.drop();
      return stay();
    }
    refused = again || why();
  }
  if (refused) {
    place.drop();
    return stay(refused);
  }
  const last = answer();
  await hangUp();
  const isPaid = counts && typeof last === "object" && last.terms === "paid";
  if (isPaid && last.fee) return { isPaid, buys };
  if (buys) callOff(buys); // nothing is asked for it any more
  return { isPaid };
}

/** …and at one of the room they are in. */
async function turnAtVatHere(): Promise<boolean> {
  vatQueue?.stop();
  const place = vatPlaceHere();
  const doc = yjsSync?.doc;
  return !place || world.getPlayer().isVatBound() || vatTurnComes(place, "", () => place.vatless, () => yjsSync?.doc !== doc);
}

/** Waits, with the notice up, until a vat is the player's: true. `free`: there is
 *  nothing to wait for after all. `over`: they went by another way meanwhile. */
function vatTurnComes(place: VatPlace, room: string, free: () => boolean, over: () => boolean): Promise<boolean> {
  if (free() || place.ask()) return Promise.resolve(true);
  return new Promise((done) => {
    const end = (goes: boolean): void => {
      clearInterval(timer);
      if (vatQueue === queue) vatQueue = null;
      if (!goes) place.drop();
      paintVatWait();
      done(goes);
    };
    const queue = { says: waitLine(place.where(), room), stop: () => end(false) };
    const timer = setInterval(() => {
      if (over()) return end(false);
      if (free()) return end(true);
      // One who walks through a door just now goes once they are through.
      if (place.ask() && !transitInProgress && !world.getPlayer().isInAdapterTransit()) return end(true);
      queue.says = waitLine(place.where(), room);
      paintVatWait();
    }, 250);
    vatQueue = queue;
    paintVatWait();
  });
}

/** The notice, on the screen and in ACCESS. */
function paintVatWait(): void {
  paintVatButton();
  const place = world.waitsForVat() ? vatPlaceHere() : undefined;
  const says = vatQueue?.says || (place && waitLine(place.where()));
  let note = document.getElementById("vat-wait-note");
  if (!note) {
    if (!says) return;
    note = document.createElement("div");
    note.id = "vat-wait-note";
    note.setAttribute("role", "status");
    document.body.appendChild(note);
  }
  note.hidden = !says;
  const text = says ? `🧬 ${says}` : "";
  if (note.textContent !== text) note.textContent = text;
}

window.setInterval(() => {
  if (!world) return;
  vatPlace?.place.step();
  if (vatQueue || world.waitsForVat() || document.getElementById("vat-wait-note")?.hidden === false) paintVatWait();
}, 250);

// ── 🧬 BACK TO MY CLONE VAT (vatTrip.ts) ─────────────────────────────────────

/** The home that gave no answer to the last look. */
let vatTripSilentId: string | null = null;

function vatTripNow(home: PlayerHome | null = homeAtVat()): VatTripFacts {
  const roomId = home?.roomId ?? "";
  return {
    home: home && { name: home.name || knownRoomName(roomId) },
    here: !!home && activeBootstrap?.roomId === roomId,
    hosted: roomHostedHere(roomId),
    pass: !!home?.pass || wayInto(roomId) !== null,
    looking: roomWait.forVat && roomWait.roomId === roomId,
    silent: vatTripSilentId === roomId && passState(roomId) !== "ready", // it may have answered since
    ...(vatQueue ? { waiting: vatQueue.says } : {}),
  };
}

/** The button in ACCESS, and what a press of it asks, as things stand. */
function paintVatButton(): void {
  const btn = document.getElementById("phone-vat-btn") as HTMLButtonElement | null;
  const line = document.getElementById("phone-vat-line");
  if (!btn || !line) return;
  const now = vatTripNow();
  if (now.here) vatTripSilentId = null; // got there some other way
  const view = vatButtonView(now);
  btn.textContent = view.label;
  btn.disabled = view.off;
  if (line.textContent !== view.line) line.textContent = view.line;
  paintVatPage(now);
}

/** 🧬 What the vats say that the page may offer (vatAsk.ts): the one at home, and the others.
 *  They are asked as it opens, and not before a clone takes anything. */
const vatAsker = new VatAsker({
  kept: (roomId) => (passState(roomId) === "ready" ? passDoc(roomId) : undefined),
  async open({ roomId, pass }) {
    const seed = pass ?? (await resolveOwnRoomAddress(roomId));
    return seed && roomSessionDeps ? openRoomSession(roomSessionDeps, seed) : null;
  },
  terms: beamTerms,
  changed: paintVatButton,
});
let otherVats: VatToOffer[] = [];
/** When the page came up, or last had something else to press. */
let vatAskedAt = 0;
/** 🏷️ What it says that YES pays, in mojos. */
let vatAskPays = 0;
/** It has the other vats as well where the home takes longer than this to answer. */
const VAT_SLOW_MS = 1_500;
let vatSlow: ReturnType<typeof setTimeout> | undefined;

/** …which are the ones that they used, picked, or have a pass to the module of. */
function vatsBesideHome(): VatToOffer[] {
  const known = (roomId: string): VatToOffer => ({ roomId, name: knownRoomName(roomId), pass: wayInto(roomId) });
  const inReach = ({ roomId, pass }: VatToOffer): boolean => pass !== null || roomHostedHere(roomId);
  const home = homeAtVat()?.roomId;
  const withVat = listPasses().filter(({ roomId }) => {
    const kept = passState(roomId) === "ready" && passDoc(roomId);
    return kept && vatsIn(kept).vats.length > 0;
  });
  return vatsToOffer(
    vatsUsed(getIdentityPub()).map(({ roomId, name, pass }) => ({ roomId, name: knownRoomName(roomId) || name, pass: wayInto(roomId) ?? pass })).filter(inReach),
    roomsWithSpawnVat().map(known).filter(inReach),
    withVat.map(({ roomId }) => known(roomId)),
    // (The official station has a line of its own on the list.)
    (roomId) => roomId === home || roomId === activeBootstrap?.roomId || isOfficialRoom(roomId) || isDismantled(roomId),
  );
}

/** The trip home takes something from the station there. */
const homeCounts = (home: PlayerHome | null): home is PlayerHome => clonesCost() && !!home && !isOfficialRoom(home.roomId);

/** The page is opened: ask them. */
function askVats(): void {
  vatAsker.stop();
  clearTimeout(vatSlow);
  vatSlow = undefined;
  const home = homeAtVat();
  if (!homeCounts(home) || activeBootstrap?.roomId === home.roomId) return;
  otherVats = vatsBesideHome();
  vatAsker.ask([{ ...home, pass: home.pass ?? wayInto(home.roomId) }, ...otherVats]);
  vatSlow = setTimeout(() => {
    vatSlow = undefined;
    paintVatButton();
  }, VAT_SLOW_MS);
}

/** (Only while it is up: the vats are read anew each time.) */
function paintVatPage(now: VatTripFacts): void {
  if (!document.getElementById("phone-app-vat-ask")?.classList.contains("active")) return;
  const [title, text, yes, others, list, note] = ["title", "text", "yes", "others", "list", "note"].map((part) => document.getElementById(`vat-ask-${part}`));
  if (!title || !text || !yes || !others || !list || !note) return;
  const home = homeAtVat();
  const ask = vatAskView(now, homeCounts(home) ? vatAsker.answer(home.roomId) : undefined, vatSlow === undefined, clonesCost() ? staysHere(carriedNow()) : "");
  const says = ask.title ?? "ARE YOU SURE?";
  const label = ask.fee ? `YES, PAY ${coinsOf(ask.fee.amount, ask.fee.net)}` : "YES, TAKE ME THERE";
  const off = String(ask.off);
  if (title.textContent !== says || yes.textContent !== label || yes.dataset.off !== off || yes.hidden !== !!ask.others) vatAskedAt = performance.now();
  vatAskPays = ask.fee?.amount ?? 0;
  if (yes.textContent !== label) yes.textContent = label;
  if (title.textContent !== says) title.textContent = says;
  if (text.textContent !== ask.text) text.textContent = ask.text;
  yes.dataset.off = off;
  (yes as HTMLButtonElement).disabled = ask.off;
  yes.hidden = !!ask.others;
  note.hidden = !ask.others;
  others.hidden = paintOtherVats(list, ask.others ? otherVats : null) === 0;
}

/** The list of them, with SSF-WELCOME at its end, which is always there and free. How many. */
function paintOtherVats(list: HTMLElement, vats: readonly VatToOffer[] | null): number {
  const rows = vats === null ? [] : [
    ...vats.map((vat) => {
      const answer = vatAsker.answer(vat.roomId);
      const pays = (typeof answer === "object" && answer.fee?.amount) || 0;
      return { roomId: vat.roomId, name: vat.name || "A module without a name", says: offerLine(answer), off: !isReady(answer), pays };
    }),
    ...(DEFAULT_STATION.welcomeRoomId && activeBootstrap?.roomId !== DEFAULT_STATION.welcomeRoomId
      ? [{ roomId: DEFAULT_STATION.welcomeRoomId as string, name: DEFAULT_STATION.name as string, says: "Free", off: false, pays: 0 }]
      : []),
  ];
  const drawn = JSON.stringify(rows);
  if (list.dataset.drawn === drawn) return rows.length;
  list.dataset.drawn = drawn;
  const held = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement.dataset.room : undefined;
  // (Whoever is about to press one that just began to cost something, or costs more now, hasn't read it.)
  const paid = new Map([...list.querySelectorAll<HTMLElement>(".vat-other")].map(({ dataset }) => [dataset.room, Number(dataset.pays)]));
  if (rows.some(({ roomId, pays }) => pays > (paid.get(roomId) ?? 0))) vatAskedAt = performance.now();
  document.getElementById("vat-ask-pays")!.hidden = !rows.some(({ pays }) => pays > 0);
  list.replaceChildren(...rows.map(({ roomId, name, says, off, pays }) => {
    const row = document.createElement("div");
    row.setAttribute("role", "listitem");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vat-other";
    button.dataset.room = roomId;
    button.dataset.pays = String(pays);
    button.setAttribute("aria-disabled", String(off));
    const line = document.createElement("span");
    line.className = "vat-other-says";
    line.textContent = says;
    button.append(name, line);
    row.append(button);
    return row;
  }));
  if (held) [...list.querySelectorAll<HTMLElement>(".vat-other")].find(({ dataset }) => dataset.room === held)?.focus({ preventScroll: true });
  return rows.length;
}

/** 🛰️ The way to the official station, for its button in ACCESS and for that list. */
function goToWelcome(say = sayInAccess): void {
  if (activeBootstrap?.roomId === DEFAULT_STATION.welcomeRoomId) {
    say(`You are already aboard ${DEFAULT_STATION.name}.`);
    return;
  }
  const result = addPass(DEFAULT_STATION.welcomeRoomLink);
  if (!result.ok) {
    say(result.error);
    return;
  }
  roomWait.forPass(result.roomId);
  say(
    `🛰️ Connecting to ${DEFAULT_STATION.name} — you'll be taken in automatically once it's ready. ` +
      `A first cross-internet connect can take up to ~30s.`,
  );
}

/** They picked one of those. */
async function goToOtherVat(roomId: string, putPhoneAway: () => void): Promise<void> {
  if (roomId === DEFAULT_STATION.welcomeRoomId) return goToWelcome((msg) => showHint(msg, 6000));
  const vat = otherVats.find((one) => one.roomId === roomId);
  const from = activeBootstrap?.roomId;
  roomWait.clear();
  vatTripSilentId = null;
  putPhoneAway();
  const seed = vat?.pass ?? (await resolveOwnRoomAddress(roomId));
  if (transitInProgress || activeBootstrap?.roomId !== from) return;
  if (!seed) return showHint(whyNoClone("silent", vat?.name ?? ""), 6000);
  return enterRoomFromPass(seed, (msg) => showHint(msg, 4000), /* toRoomView */ true);
}

/** 🧬 They said yes: the player goes back to the clone vat they chose. */
async function backToMyVat(putPhoneAway: () => void): Promise<void> {
  const home = homeAtVat();
  const step = vatTripStep(vatTripNow(home));
  if (step === "stop") {
    roomWait.clear();
    vatQueue?.stop();
    return paintVatButton();
  }
  if (!home || step === "none") return paintVatButton();
  if (transitInProgress || world.getPlayer().isInAdapterTransit()) {
    showHint("You are between two rooms. Try again once you are through.", 4000);
    return;
  }
  // A manual choice of a room, like ACCESS's ENTER.
  roomWait.clear();
  vatTripSilentId = null;
  const say = (msg: string) => showHint(msg, 4000);
  if (step === "wake") {
    putPhoneAway();
    if (await turnAtVatHere()) await wakeInThisRoom();
    return;
  }
  if (step === "look") {
    const added = addPass(vatTripPass(home), home.name);
    if (added.ok) roomWait.forHome(home.roomId, VAT_LOOK_MS, vatIsSilent);
    else say(roomPassesInited ? added.error : "The game is not connected yet. Try again in a moment.");
    return paintVatButton();
  }
  putPhoneAway();
  const from = activeBootstrap?.roomId;
  const pick = roomWait.picks;
  // Its own node keeps the home: asked before the room the player is in is left.
  await refreshLocalFingerprint();
  const seed = localNodeLive ? (home.pass ?? (await resolveOwnRoomAddress(home.roomId))) : null;
  // The player went elsewhere meanwhile, or asked for another room or home.
  if (transitInProgress || activeBootstrap?.roomId !== from) return;
  if (roomWait.picks !== pick || homeAtVat()?.roomId !== home.roomId) return;
  if (seed) {
    putPhoneAway(); // it may have been taken out again
    return enterRoomFromPass(seed, say, /* toRoomView */ true);
  }
  say("Your home is on this computer's own node, which is not answering. Try again once it runs.");
}

/** The home looked for gave no answer. The line under the button says so, or a
 *  hint where that is out of sight. */
function vatIsSilent(roomId: string): void {
  vatTripSilentId = roomId;
  paintVatButton();
  if (!accessViewOnScreen()) showHint(vatButtonView(vatTripNow()).line, 6000);
}

/** The player is off to another room, or has another home now: the look for
 *  this one is over, and a late answer takes them nowhere. */
function dropVatLook(): void {
  const looked = roomWait.endLook();
  paintVatButton();
  if (looked) showHint("The phone stopped looking for your clone vat.", 4000);
}

/** The way home to ask by: the pass kept with the home, which is made anew at
 *  each visit, and the routes of the one in MY ROOMS beside its own. */
function vatTripPass(home: PlayerHome): string {
  const filed = passSeed(home.roomId);
  const own = home.pass && decodeBootstrapInput(home.pass);
  const extra = filed && decodeBootstrapInput(filed);
  if (own && extra) return passLink(withPassRoutes(own, extra));
  return home.pass ?? wayInto(home.roomId) ?? "";
}

/** The player is home already: back into its vat, under the curtain. */
async function wakeInThisRoom(): Promise<void> {
  const endTransit = holdTransit();
  try {
    await transitFadeTo(true);
    lookIntoRoom();
    world.wakeAtVat();
  } finally {
    await transitFadeTo(false);
    endTransit();
  }
}

/** From the views outside the station to the room's own: who asked to be put in
 *  a room wants to see it. */
function lookIntoRoom(): void {
  for (let i = 0; i < 8 && multiScaleZoom && multiScaleZoom.getLevel() > 2; i++) multiScaleZoom.stepIn();
}

// ── 🧭 The travel plan (travelPlan.ts) ────────────────────────────────────────

/** From the day on that a clone takes anything, whoever wants to go to another module sees all
 *  the ways there first. (One of their own that nobody has been in yet they just enter.) */
const tripIsPlanned = (roomId: string): boolean => clonesCost() && !mintedRoomIds.has(roomId);

/** The module that the plan is about, and the way in. */
let travelTo: { roomId: string; seed: string } | null = null;
/** What the page shows, and since when its buttons do what they do now (freshTap). */
let travelShown: TravelView | null = null;
let travelChangedAt = 0;
const travelLine = new TravelLine(() => tendTravel());
/** Takes the phone out with that page up (setupSpacePhoneOverlay). */
let showTravelPage: () => void = () => {};

function planTrip(roomId: string, seed: string): void {
  roomWait.clear();
  if (passState(roomId) !== "ready") askForRoom(roomId);
  travelTo = { roomId, seed };
  travelShown = null;
  travelChangedAt = performance.now();
  showTravelPage();
}

const travelTarget = (roomId: string): TravelTarget => ({ roomId, name: knownRoomName(roomId), reach: travelLine.reach });

/** The station that the player is at, or null while they are on their way. */
function stationNow(): StationRecord | null {
  const [doc, station] = [yjsSync?.doc, currentStation()];
  // (A ship that is docked nowhere has one listed for it that is only made up.)
  const isLoose = !doc || moduleUnderWayIn(doc) || (station?.derived === true && station.welcomeRoomId === activeBootstrap?.roomId && isShipReady());
  return isLoose ? null : station;
}

function travelHereNow(): TravelHere {
  const roomId = activeBootstrap?.roomId ?? "";
  const doc = yjsSync?.doc;
  return {
    roomId,
    station: stationNow(),
    copyOf: (id) => {
      if (id === roomId) return doc;
      const heard = id === travelTo?.roomId ? travelLine.doc : undefined;
      return heard ?? (passState(id) === "ready" ? passDoc(id) : undefined);
    },
    docks: docksHere(),
    stays: staysHere(carriedNow()),
    playerName: getPlayerName(),
  };
}

/** 🚕 Where the player is, for RIDES in PLANS, and in what ship of theirs. */
function ridesHereNow(): RidesHere {
  const roomId = activeBootstrap?.roomId ?? "";
  const isTheirs = world?.dockingSystem?.isRoomOwner() === true && flightCapable(isShipReady());
  return {
    roomId,
    docks: docksHere(),
    station: stationNow(),
    region: planetForRoom(roomId).id,
    ship: isTheirs ? { room: roomId, name: knownRoomName(roomId) || "a ship", tank: shipFuelCapacity(), fuel: readFuelLevel(shipFuelCapacity()) } : null,
    // (Also while the pilot steers it by hand, or it waits for a gate.)
    isUnderWay: readFlightRecord().status !== "docked" || (!!yjsSync?.doc && moduleUnderWayIn(yjsSync.doc)),
  };
}

/** Once a second, and as the module answers. It is called for as long as the page is up. */
function tendTravel(): void {
  const page = document.getElementById("phone-app-travel");
  if (!travelTo || !page || !treasuryViewOnScreen(page)) return travelLine.stop();
  const { roomId, seed } = travelTo;
  travelLine.start(roomId, async () => (roomSessionDeps && roomId !== activeBootstrap?.roomId ? openRoomSession(roomSessionDeps, seed) : null));
  const now = Date.now();
  const view = travelView(travelFacts(travelTarget(roomId), travelHereNow(), now), now);
  if (view.ship?.button !== travelShown?.ship?.button || view.clone?.button !== travelShown?.clone?.button || view.clone?.fee?.amount !== travelShown?.clone?.fee?.amount) {
    travelChangedAt = performance.now();
  }
  travelShown = view;
  paintTravel(view);
}
window.setInterval(() => {
  planLinkedTrip();
  tendTravel();
}, 1000);

/** A link that the page was opened with leads to a new player's first room. Whoever was in one
 *  before starts there, and gets the plan for the trip to the other. */
let linkedTo: { roomId: string; seed: string } | null = null;

function isPlannedLink(roomId: string): boolean {
  const last = lastRoomNow();
  return tripIsPlanned(roomId) && !isOfficialRoom(roomId) && last !== null && last.roomId !== roomId;
}

/** …once they stand in it. */
function planLinkedTrip(): void {
  if (!linkedTo || !roomPassesInited || !world?.isPlayerActive() || !document.body.classList.contains("in-room")) return;
  const { roomId, seed } = linkedTo;
  linkedTo = null;
  if (addPass(seed).ok) planTrip(roomId, seed);
}

function passStatusLabel(state: PassState): string {
  switch (state) {
    case "connecting":
      return '<span class="access-room-spinner"></span>CONNECTING…';
    case "loading":
      return '<span class="access-room-spinner"></span>LOADING…';
    case "ready":
      return "READY";
    case "current":
      return "YOU ARE HERE";
    // "UNREACHABLE", not "NODE OFFLINE": when a warm times out it's almost always
    // the HOST that couldn't be reached (offline / behind NAT), NOT the local
    // node — the old label made people think their own node was broken.
    case "offline":
      return "UNREACHABLE";
  }
}

// ── Room categorisation: My Rooms / Friends' Rooms / Visited / Unreached ──────
type RoomCategory = "mine" | "friend" | "visited" | "unreached";

/** Owner of a room by roomId. The room you're CURRENTLY in reads from the live
 *  session doc; any other (saved-pass) room reads from its background prefetch
 *  doc (empty until it has synced). `signed`: `ownerPub` is by the room's deed,
 *  which counts and not `ownerId`. */
function roomOwnerInfo(roomId: string): {
  ownerId?: string;
  ownerPub?: string;
  signed?: boolean;
} {
  const currentRoomId = (window as unknown as { __ssfRoomId?: string })
    .__ssfRoomId;
  if (roomId === currentRoomId && yjsSync) {
    const doc = yjsSync.doc;
    const ownerId = doc.getMap("roomInfo").get("owner");
    if (typeof ownerId !== "string" || !ownerId) return {};
    // 🔒 #141 defence in depth: never RESOLVE the legacy marker through the
    // peer-written `players` map. There is no honest entry to find — the
    // marker names no player — so any hit is planted, and a resolved pub is
    // exactly what lets a caller conclude the room is theirs. Callers still
    // get `ownerId` for display; they just get no key to match against
    // (ownerKeyIn sees to it).
    return {
      ownerId,
      ownerPub: ownerKeyIn(doc, roomId),
      signed: deedOwnerIn(doc, roomId) !== undefined,
    };
  }
  return passRoomInfo(roomId);
}

/** Which list a room belongs in. Owner unknown (not synced) ⇒ 'unreached' so we
 *  never mis-file a room we haven't actually reached, but for a module we hold
 *  the deed of (`mine`). `friendPubs` is passed in like it (computed once per
 *  render) rather than re-derived per room.
 *  🏘️ One that changed hands on another computer of theirs goes by the list of
 *  their modules, where the copy of it here is from before (theirsByList). */
function categorizeRoom(roomId: string, friendPubs: Set<string>, mine: Set<string>): RoomCategory {
  const { ownerId, ownerPub, signed } = roomOwnerInfo(roomId);
  if (!ownerId) return mine.has(roomId) ? "mine" : "unreached";
  // 🔒 #141: the legacy 'Local-Clone' marker no longer files a room as MINE —
  // it filed every legacy room into every player's "mine" list at once. Those
  // rooms are 'visited', which is what they honestly are.
  //
  // ⚠️ Returned BEFORE `ownerPub` is consulted. That value comes from
  // resolving `ownerId` through the peer-written `players` map, so with the
  // marker as the key an attacker plants their own `keyB64` there and files
  // every legacy room as theirs. Same path as currentRoomDeedIsMine.
  if (!signed && legacyOwnerMarker(ownerId)) return "visited";
  // 🔏 By its deed it is nobody's that this game can tell: the list knows.
  if (signed && !ownerPub) return mine.has(roomId) ? "mine" : "visited";
  const isMine = (!signed && ownerId === getPlayerId()) || (!!ownerPub && ownerPub === getIdentityPub());
  if (isMine !== mine.has(roomId)) {
    const doc = roomId === activeBootstrap?.roomId ? yjsSync?.doc : passDoc(roomId);
    const listed = doc && theirsByList(doc, myModule(getIdentityPub(), roomId, Date.now()));
    if (listed !== undefined) return listed ? "mine" : "visited";
  }
  if (isMine) return "mine";
  if (ownerPub && friendPubs.has(ownerPub)) return "friend";
  return "visited";
}

interface RoomEntry {
  roomId: string;
  name: string;
  seed: string;
  state: PassState;
  /** Saved passes can be removed; the synthesised current-room row cannot. */
  removable: boolean;
}

function currentRoomDisplayName(): string {
  const name = yjsSync?.doc.getMap("roomInfo").get("name");
  return typeof name === "string" && name ? name : "Your room";
}

/** A room's LIVE display name: for the room you're currently IN, read the active
 *  session doc so a local rename shows instantly; otherwise use the pass's stored
 *  name (kept current by roomPasses' roomInfo observer) or the roomId. */
function liveRoomName(roomId: string, fallback: string): string {
  const currentRoomId = (window as unknown as { __ssfRoomId?: string })
    .__ssfRoomId;
  if (roomId === currentRoomId && yjsSync) {
    const n = yjsSync.doc.getMap("roomInfo").get("name");
    if (typeof n === "string" && n) return n;
  }
  return fallback;
}

function buildRoomRow(e: RoomEntry): HTMLElement {
  const row = document.createElement("div");
  row.className = `access-room-item is-${e.state}`;
  row.setAttribute("role", "listitem");

  const info = document.createElement("div");
  info.className = "access-room-info";
  const title = document.createElement("div");
  title.className = "access-room-title";
  title.textContent = e.name || e.roomId;
  title.title = e.roomId;
  const status = document.createElement("div");
  status.className = "access-room-status";
  status.innerHTML = passStatusLabel(e.state);
  info.append(title, status);

  const actions = document.createElement("div");
  actions.className = "access-room-actions";
  if (e.state !== "current") {
    const enter = document.createElement("button");
    // 🧭 The plan says itself where the room doesn't answer.
    const isPlanned = tripIsPlanned(e.roomId);
    const isOn = isPlanned || e.state === "ready";
    enter.className = "access-room-btn" + (isOn ? "" : " is-disabled");
    enter.textContent = "ENTER";
    enter.setAttribute("aria-label", isPlanned ? `The ways to ${e.name}` : `Enter ${e.name}`);
    if (isOn) {
      enter.addEventListener("click", () => {
        if (isPlanned) return planTrip(e.roomId, e.seed);
        roomWait.clear();
        void enterRoomFromPass(e.seed);
      });
    }
    actions.append(enter);
    // DEV escape hatch: jump immediately, before the room finishes loading.
    const jump = document.createElement("button");
    jump.className = "access-room-btn access-room-dev";
    jump.textContent = "JUMP";
    jump.title = "DEV: jump immediately (before READY)";
    jump.setAttribute("aria-label", `DEV jump to ${e.name} now`);
    jump.addEventListener("click", () => {
      roomWait.clear();
      // 🚪 A jump into a room that has not answered is an ask for it, like
      // the paste that put it on this list. One that is ready is there.
      if (e.state !== "ready") playerAskedFor(e.roomId);
      considerFindMeInTime();
      void enterRoomFromPass(e.seed);
    });
    actions.append(jump);
  }

  row.append(info, actions);
  if (e.removable) {
    const remove = document.createElement("button");
    remove.className = "access-room-remove";
    remove.textContent = "✕";
    remove.title = "Remove this pass";
    remove.setAttribute("aria-label", `Remove pass for ${e.name}`);
    remove.addEventListener("click", () => removePass(e.roomId));
    row.append(remove);
  }
  return row;
}

function renderPassesList(): void {
  const container = document.getElementById("access-rooms-list");
  if (!container) return;

  const passes = listPasses();
  // A module of the player's goes by its deed here, as in VENTURES: that has
  // the name they gave it last, on whichever computer (myModules.ts). The copy
  // of the module that this one keeps can be from before.
  const deeds = myDeeds();
  const called = new Map(deeds.map((d) => [d.roomId, givenName(d.roomId, d.name)]));
  const entries: RoomEntry[] = passes.map((p) => ({
    roomId: p.roomId,
    name: liveRoomName(p.roomId, called.get(p.roomId) || p.name || p.roomId),
    seed: p.seed,
    state: passState(p.roomId),
    removable: true,
  }));
  // Always surface the room you're currently in, in its owner's section (your
  // home room → My Rooms; a friend's room you're visiting → Friends'), unless
  // it's already a saved pass (passState marks that one 'current' already).
  const currentRoomId = (window as unknown as { __ssfRoomId?: string })
    .__ssfRoomId;
  if (currentRoomId && !passes.some((p) => p.roomId === currentRoomId)) {
    entries.push({
      roomId: currentRoomId,
      name: currentRoomDisplayName(),
      seed: "",
      state: "current",
      removable: false,
    });
  }
  // 🏘️ …and the player's modules that this computer's own node has. No pass
  // leads to those: they were made here.
  for (const { roomId, name } of deeds) {
    if (!roomHostedHere(roomId) || entries.some((e) => e.roomId === roomId)) continue;
    const seed = heldSeed(roomId) ?? ownHomeSeed();
    if (seed) entries.push({ roomId, name, seed, state: "ready", removable: false });
  }

  if (entries.length === 0) {
    container.innerHTML =
      '<div id="access-rooms-empty">No rooms yet — add a pass above.</div>';
    return;
  }

  const friendPubs = new Set(listFriends().map((f) => f.pub));
  const mine = new Set(deeds.map((d) => d.roomId));
  const buckets: Record<RoomCategory, RoomEntry[]> = {
    mine: [],
    friend: [],
    visited: [],
    unreached: [],
  };
  for (const e of entries)
    buckets[categorizeRoom(e.roomId, friendPubs, mine)].push(e);

  const sections: Array<[RoomCategory, string]> = [
    ["mine", "MY ROOMS"],
    ["friend", "FRIENDS' ROOMS"],
    ["visited", "VISITED"],
    ["unreached", "UNREACHED"],
  ];

  container.textContent = "";
  for (const [cat, label] of sections) {
    const list = buckets[cat];
    if (list.length === 0) continue;
    const head = document.createElement("div");
    head.className = `access-rooms-subhead is-${cat}`;
    head.textContent = `${label} · ${list.length}`;
    container.append(head);
    for (const e of list) container.append(buildRoomRow(e));
  }
}

function encodeBootstrapSeed(boot: RoomBootstrap): string {
  return btoa(latin1Json(boot));
}

function decodeBootstrapSeed(seed: string): RoomBootstrap | null {
  try {
    let parsed = JSON.parse(atob(seed));
    // 🛰️ The welcome pass of earlier builds named one computer. An install that
    // kept it goes by the room and its key alone, as this build's link does.
    if (isFormerWelcomePass(parsed)) parsed = { v: 2, roomId: parsed.roomId, roomKeyB64: parsed.roomKeyB64 };

    // A pass MUST name its own room. The old fallback to getDefaultRoomId() —
    // OUR OWN room — meant a pass that lost its roomId was silently "added" as
    // our current room (ADD PASS appeared to refresh your own room instead of
    // adding the pasted one, and startPrefetch no-oped because it was active).
    // Reject instead, so a malformed pass surfaces as "Invalid pass".
    const roomId =
      typeof parsed.roomId === "string" && parsed.roomId.length > 0
        ? parsed.roomId
        : null;
    if (!roomId) return null;

    const rawWtUrl = typeof parsed.wtUrl === "string" ? parsed.wtUrl : "";
    const certHashesB64 = normalizeStringArray(parsed.certHashesB64);

    const parsedHints: RoomMemberHint[] = [];
    if (Array.isArray(parsed.memberHints)) {
      for (const hint of parsed.memberHints) {
        const normalized = normalizeMemberHint(hint);
        if (normalized) {
          parsedHints.push(normalized);
        }
      }
    }

    if (typeof parsed.irohNodeId === "string" && parsed.irohNodeId.length > 0) {
      parsedHints.push({
        irohNodeId: parsed.irohNodeId,
        irohRelayUrls: normalizeStringArray(
          parsed.irohRelayUrls ?? parsed.relays,
        ),
        irohDirectAddrs: normalizeStringArray(parsed.irohDirectAddrs),
      });
    }

    const memberHints = mergeMemberHints(parsedHints);
    const inferredV2 =
      parsed.v === 2 ||
      (typeof parsed.roomKeyB64 === "string" && parsed.roomKeyB64.length > 0) ||
      memberHints.length > 0;

    let wtUrl = rawWtUrl;
    if (wtUrl) {
      let parsedWtUrl: URL;
      try {
        parsedWtUrl = new URL(wtUrl);
      } catch {
        return null;
      }
      if (parsedWtUrl.protocol !== "https:") {
        return null;
      }
    } else if (!inferredV2) {
      return null;
    }

    if (!wtUrl) {
      // v2 room-key-first invites can omit transport details and rely on always-bridge.
      wtUrl = "https://127.0.0.1:4443";
    }

    if (!inferredV2 && certHashesB64.length === 0) {
      return null;
    }

    const primaryHint = memberHints[0];
    const roomKeyB64 =
      typeof parsed.roomKeyB64 === "string" && parsed.roomKeyB64.length > 0
        ? parsed.roomKeyB64
        : inferredV2
          ? getOrCreateRoomKeyB64(roomId)
          : undefined;

    return {
      v: inferredV2 ? 2 : 1,
      roomId,
      roomKeyB64,
      wtUrl,
      certHashesB64,
      memberHints: memberHints.length ? memberHints : undefined,
      irohNodeId: primaryHint?.irohNodeId,
      irohRelayUrls: primaryHint?.irohRelayUrls,
      irohDirectAddrs: primaryHint?.irohDirectAddrs,
      issuedAt:
        typeof parsed.issuedAt === "number" ? parsed.issuedAt : undefined,
      expiresAt:
        typeof parsed.expiresAt === "number" ? parsed.expiresAt : undefined,
      sigB64:
        typeof parsed.sigB64 === "string" && parsed.sigB64.length > 0
          ? parsed.sigB64
          : undefined,
    };
  } catch {
    return null;
  }
}

function decodeBootstrapInput(input: string): RoomBootstrap | null {
  if (!input) return null;
  try {
    const parsedUrl = new URL(input);
    const seed = parsedUrl.searchParams.get("seed");
    if (seed) {
      return decodeBootstrapSeed(seed);
    }
  } catch {
    // Not a URL; try raw base64 seed.
  }
  return decodeBootstrapSeed(input);
}

function logToPhoneSystem(msg: string) {
  const container = document.getElementById("chat-messages-container");
  if (container) {
    const div = document.createElement("div");
    div.className = "chat-bubble system";
    div.textContent = msg;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
  }
}

function simulateLocalMessage(val: string) {
  // 💬 Offline path never touches the doc, so pop the overhead bubble directly.
  spawnChatBubble(val, /* isSelf */ true);
  const container = document.getElementById("chat-messages-container");
  if (container) {
    const ourBubble = document.createElement("div");
    ourBubble.className = "chat-bubble outbound";
    // S2: label offline-sim bubbles with the real display name. Built via
    // textContent — both the name and the message are user-typed strings.
    const senderSpan = document.createElement("span");
    senderSpan.className = "chat-sender-name";
    senderSpan.textContent = getPlayerName();
    ourBubble.appendChild(senderSpan);
    ourBubble.appendChild(document.createTextNode(val));
    container.appendChild(ourBubble);

    // Cute simulated server response after 1.5 seconds
    setTimeout(() => {
      const resp = document.createElement("div");
      resp.className = "chat-bubble inbound";
      const hints = [
        "Furlong Station: Status clean. Carry on.",
        "Clone-42: Nice voxel suit! Where did you secure it?",
        "Oracle: Keep walking the path, clone. Reaching coordinates...",
        "System: Seeding allowlisted topics.",
        "Spacephone Net: High atmosphere density observed.",
      ];
      const randomHint = hints[Math.floor(Math.random() * hints.length)];
      resp.innerHTML = `<span class="chat-sender-name">Remote-Clone</span>${randomHint}`;
      container.appendChild(resp);
      container.scrollTop = container.scrollHeight;
    }, 1500);

    container.scrollTop = container.scrollHeight;
  }
}

function updateHUDNode(status: string, color: string) {
  const nodeEl = document.getElementById("node-status");
  if (nodeEl) {
    nodeEl.textContent = status;
    nodeEl.style.color = color;
  }
}

function updateHUDP2P(status: string, color: string) {
  const p2pEl = document.getElementById("p2p-status");
  if (p2pEl) {
    p2pEl.textContent = status;
    p2pEl.style.color = color;
  }
}

// M-dep of #33: the fullscreen solar-map overlay is retired — the 'm' hotkey
// and the #solarmap-toggle-btn are gone. The solar map now lives INSIDE the
// world: click the holographic map table (M4) and the same SolarSystemMap
// mounts into the device-focus panel (devices.ts createMapTableUI). The +/-
// zoom keys live in zoom.ts; since #223 the HUD has +/- buttons again too, in
// cameraRig's top-right view cross. Past the planet view both need
// ?devzoom=1.
// 🔍 First-person zoom (firstPersonZoom.ts): the mouse wheel, or a two-finger
// pinch, narrows and widens the view in first person and in a device focus
// (the craps felt, an arcade cabinet, the TV), within set limits. The room
// views keep the wheel unbound. Panels that scroll keep their wheel.
function liveFirstPersonZoom(): FovZoom | null {
  // The phone held up over the view keeps the wheel; one in a dock (the
  // desk terminal draws it on the monitor's glass) is part of the device.
  const phone = document.getElementById("spacephone-container");
  if (phone?.classList.contains("active") && !phone.classList.contains("docked")) return null;
  return deviceFocus.getZoom() ?? (isDeviceFocusActive() ? null : multiScaleZoom?.getFirstPersonZoom() ?? null);
}

function zoomTargetOk(target: EventTarget | null): boolean {
  const canvas = window.gameRenderer?.renderer?.domElement ?? null;
  // Under pointer lock the wheel lands on the locked canvas.
  if (document.pointerLockElement && document.pointerLockElement === canvas) return true;
  const el = target instanceof Element ? target : null;
  // The phone docked on the desk's glass in the room (phoneDock.ts marks it
  // dock-glass) is part of the picture: the wheel over it zooms like the glass
  // around it, while its own scrolling lists and inputs keep the wheel.
  const phone = document.getElementById("spacephone-container");
  if (el && phone?.classList.contains("dock-glass") && phone.contains(el)) return wheelTargetZooms(el, canvas, phone);
  return wheelTargetZooms(el, canvas, document.getElementById("device-ui-host"));
}

function setupFirstPersonZoomInput() {
  window.addEventListener("wheel", (e) => {
    // A touchpad pinch arrives as Ctrl + wheel, so it zooms the view too;
    // outside first person both stay the browser's own.
    // A wheel something under the pointer already took (the holotable map's
    // own zoom, the helm's ALT digits) is not the camera's.
    if (e.defaultPrevented) return;
    const zoom = liveFirstPersonZoom();
    if (!zoom || !zoomTargetOk(e.target)) return;
    e.preventDefault();
    zoom.wheel(wheelPixels(e));
  }, { passive: false });

  let pinching: FovZoom | null = null;
  const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  window.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 2) {
      pinching?.pinchEnd();
      pinching = null;
      return;
    }
    const zoom = liveFirstPersonZoom();
    if (!zoom || !zoomTargetOk(e.touches[0].target) || !zoomTargetOk(e.touches[1].target)) return;
    pinching = zoom;
    zoom.pinchStart(spread(e.touches));
  }, { passive: true });
  window.addEventListener("touchmove", (e) => {
    if (!pinching || e.touches.length !== 2) return;
    if (pinching !== liveFirstPersonZoom()) {
      pinching.pinchEnd();
      pinching = null;
      return;
    }
    // Not the browser's page zoom: the pinch is the camera's.
    if (e.cancelable) e.preventDefault();
    pinching.pinchMove(spread(e.touches));
  }, { passive: false });
  const endPinch = (e: TouchEvent) => {
    if (e.touches.length >= 2) return;
    pinching?.pinchEnd();
    pinching = null;
  };
  window.addEventListener("touchend", endPinch, { passive: true });
  window.addEventListener("touchcancel", endPinch, { passive: true });
}

function setupZoomView() {
  // Mount Multiscale Keyboard Zoom manager
  multiScaleZoom = new MultiScaleZoomView();
  // 🚪🔒 Sealed in the airlock, the view stays first person.
  setCameraModeLock(() => world.getAirlockScene() !== null);
  multiScaleZoom.mount(document.body);
  world.onFirstPersonSeat = (faceAngle) => multiScaleZoom?.requestFirstPerson(faceAngle);
  world.onFirstPersonArrival = (yaw) => multiScaleZoom?.faceFirstPersonHeading(yaw);
  world.onFirstPersonSteer = (yaw, dt, ease) => multiScaleZoom?.steerFirstPersonHeading(yaw, dt, ease);
  world.getFirstPersonHeading = () => multiScaleZoom?.getFirstPersonHeading() ?? null;
  world.onRequestRoomView = (onReady) => multiScaleZoom?.requestRoomView(onReady);
  (window as any).multiScaleZoom = multiScaleZoom;
}

/**
 * Initialize the game
 */
async function init() {
  // DEV: character-viewer mode (`?charview`) — boots straight into an
  // auto-orbiting 360° turntable of the player rig for art review (zero
  // clicks, no room / network / game UI). The normal boot is untouched.
  if (new URLSearchParams(window.location.search).has("charview")) {
    const { startCharView } = await import("./charview");
    startCharView();
    return;
  }

  console.log("🚀 StarStation Furlong - Initializing...");
  nameOwner(); // 🧍🧍 whose the things on this computer are
  onGoneAlong(() => {
    lastRoomKeeper.stop(); // where this one was last says nothing of the next one
    window.location.reload();
  });

  const [rendererModule, worldModule, inputModule] = await Promise.all([
    import("./renderer"),
    import("./world"),
    import("./input"),
  ]);
  rendererApi = rendererModule;

  // Initialize renderer
  const { scene } = rendererModule.initRenderer();
  // ✨ #251 v2: the map table's hologram as Gaussian splats. Spark is a
  // separate chunk, fetched the first time a table asks for it, and the one
  // SparkRenderer the scene needs is made then.
  if (!location.search.includes('nospark')) setSparkProvider(async () => {
    const spark = await import("@sparkjsdev/spark");
    if (import.meta.env.DEV) (window as unknown as { __spark?: unknown }).__spark = spark; // dev console poking
    const sparkRenderer = new spark.SparkRenderer({ renderer: window.gameRenderer.renderer });
    // Splats write no depth. The room's walls, floor and furniture are all
    // transparent materials (the fade-in), sorted by distance in the same
    // pass — whatever sorted after the splats painted over them. Drawn last,
    // the splats depth-test against everything already there instead.
    sparkRenderer.renderOrder = 10_000;
    scene.add(sparkRenderer);
    return { spark, renderer: sparkRenderer };
  });

  // Create world
  world = new worldModule.World(scene);
  (window as any).world = world;
  // 🦊 A remote fox wears the outfit of the players entry that claims the
  // lane its ticks carry (peerLooks.ts); one no entry claims keeps its tint.
  world.setPeerLooks((peerId) => {
    const lane = laneOfPeerId(peerId);
    const found = lane ? peerDress.get(lane) : undefined;
    if (!found) return null;
    const outfit = getOutfitById(found.outfitId) ?? null;
    const look = found.look ? lookParts(found.look) : null;
    const does = { ...(found.phone ? { phone: true } : {}), ...(found.snack ? { snack: found.snack } : {}), ...(found.arms ? { arms: found.arms } : {}), ...(found.yarn ? { yarn: found.yarn } : {}), ...(found.reads ? { reads: found.reads } : {}), ...(found.blocks ? { blocks: found.blocks } : {}), ...(found.fits ? { fits: found.fits } : {}), ...(found.pack ? { pack: found.pack } : {}), ...(found.wears ? { wears: found.wears } : {}), ...(found.suit ? { suit: found.suit, radio: radioOf(found.pub) } : {}) };
    return outfit || look || Object.keys(does).length > 0 ? { outfit, look, ...does } : null;
  });
  world.onEat = tellOfEating;
  world.onFit = tellOfFitting;
  subscribePack(showOwnPack);
  showOwnPack();
  subscribePack(showOwnClothes);
  showOwnClothes();
  setSuitWearers(() => new Map([...othersInSuits()].map(([stand, { name }]) => [stand, name])));
  subscribeSuitOn(showOwnSuit);
  arms = new ArmsUI({
    world, scene, around: world.around,
    // (Not in the airlock either, where the room on screen is a stand-in.)
    atHand: () => hasEntered && (multiScaleZoom?.getLevel() ?? 2) <= 2 && !roomEdit.isEditModeActive() && !isDeviceFocusActive()
      && !world.getAirlockScene() && !isViewfinding() && !isExteriorActive() && !arrival?.isPlaying(),
    changed: updateLocalPlayerEntry,
  });
  world.onPickUp = (id) => arms?.pick(id);
  world.onPutIn = (bay, quote) => void arms?.setItDown(bay, quote);
  reading = new ReadingBar({
    free: () => arms !== null && !arms.up && hasEntered && !isDeviceFocusActive() && !roomEdit.isEditModeActive() && !isExteriorActive(),
    at: () => world.getPlayer().getPosition(),
    pawsFree: () => hasEntered && !isDeviceFocusActive(),
    done: (says) => tellNews([{ says }]),
    gone: (says) => tellNews([{ says }]),
  });

  // 🥣 Faucet dish (#231 onboarding): the fixture's take / give / status
  // requests go to the LOCAL node over the faucet lane, one stream each, and
  // the node's reply comes back ON THAT STREAM, through onFaucetReply below
  // and nowhere else: a `faucet` envelope on a node-opened stream is
  // forwarded traffic a room peer could have sent, and the generic onEnvelope
  // path (joinRoomAtEpoch) ignores it, so nothing a peer sends can pass for
  // the node's answer. The reply lands in faucetDish.ts, which World reads
  // ~1 Hz for the jar level and the mojo in the dish. A slow poll keeps the
  // prop honest for players who never focus the screen (18.75 s blocks).
  // 🏦 The Bank app's RECEIVE balance is read from the same store as the
  // dish: repaint the view while it is open whenever a status lands.
  subscribeFaucet(() => {
    if (document.getElementById("phone-app-bank")?.classList.contains("active")) renderBankApp();
  });
  // 🏠 The clone vat's panel speaks of the player's home (#79), as seen from
  // the room the panel was opened in, which keeps the tank as well. A tank
  // picked in a module of their own makes that home, and so does the first tank
  // a player without a home picks anywhere.
  world.playerHome = (roomId) => {
    // Before a player without a module has come to a room at all, the one they
    // see is nobody's, and no home to come back to.
    if (roomId === getDefaultRoomId() && !ownModuleMade()) return null;
    // Taken down as the panel opens: it can be the record of the last room
    // alone, and that is the next room's once a jump has opened it.
    const way = wayInto(roomId);
    return {
      here: () => homeAtVat()?.roomId === roomId,
      picked: () => savedHome(getIdentityPub())?.roomId === roomId,
      elsewhere: () => {
        const home = homeAtVat();
        return home && home.roomId !== roomId ? home.name || "another module" : null;
      },
      set: () => makeThisHome(roomId, way),
      tankPicked: (on) => {
        const pub = getIdentityPub();
        const mine = activeBootstrap?.roomId === roomId && currentRoomDeedIsMine();
        if (!on) {
          forgetHome(pub, roomId);
          paintVatButton();
        }
        else if (mine || !homeAtVat()) makeThisHome(roomId, way);
      },
    };
  };
  // 🏷️ The node's part in a payment between players (pay.ts).
  setPayLane({ net: () => localFingerprint?.chia_net, ask: (roomId, ask) => networkProvider.requestPay(roomId, ask) });
  // ⛓️📜 …and what it does for a company's shares on Chia (shares.ts).
  setSharesLane((ask) => networkProvider.requestShares(ask));
  // ⛓️🤝 …and for a trade there (chiaOffers.ts).
  setOffersLane((ask) => networkProvider.requestOffer(ask));
  world.onFaucetRequest = (op, amount) => networkProvider.requestFaucet(op, amount, statusAsksForBalance());
  // ⛓️ The dish trusts a status's network only when the fingerprint names it too.
  world.faucetChiaNet = () => localFingerprint?.chia_net;
  // ⛓️ And says Chia is off while the fingerprint does.
  world.faucetChiaLane = () => localFingerprint?.chia_lane;
  networkProvider.onFaucetReply((env: { payload?: string; room?: string; seq?: number }) => {
    if (typeof env.payload !== "string" || typeof env.room !== "string") return;
    // Only the room open right now is filed: the store drops a reply for a
    // room already left (or never joined) at its gate (openFaucetRoom), the
    // same gate a failed request's report passes.
    const reply = parseFaucetReply(env.payload);
    // A status carries the node's snapshot number, so an older look answered
    // late cannot overwrite a newer one; the echoed `seq` ties a take/give
    // reply to the request it answers (see setFaucetReply).
    if (reply) setFaucetReply(env.room, reply, typeof env.seq === "number" ? env.seq : undefined);
  });
  window.setInterval(() => {
    if (world.hasFaucetDish()) networkProvider.requestFaucet("status", undefined, statusAsksForBalance()).sent.catch(() => {});
  }, 60_000);

  // 🖱️ Right-click context menu (MOVE / DELETE on furniture) needs the world
  // OUTSIDE an edit session — same registration idiom as the owner gate below.
  setEditWorldProvider(() => world);

  // ── Room-edit owner gate (E2 of #25, plan §1), on S2's identity:
  // ownsOrMay accepts the local player and whoever the company that the room
  // is lent to lets build — 🔒 #141 removed the legacy 'Local-Clone' owner, so
  // pre-S2 rooms are now READ-ONLY for everyone. The reason string
  // resolves the owner's display name through the players map.
  // 🔒 The party's host-gated writes (a guest's wish may be tidied by the
  // host) ask the same owner seam edit mode does.
  setPartyHostPredicate(() => canEditRoom().ok);
  setPartyIdentity(() => ({ pub: getIdentityPub(), name: getPlayerName() }));
  // 📺 #186: the TV's seams — the identity, and how the picture goes up.
  // Anyone's press controls a set (#258): there is no remote to hold, hand
  // on or take back; every phone's IR blaster is one.
  setTvIdentity(() => ({ pub: getIdentityPub(), name: getPlayerName() }));
  // A set's clock is kept by a PAGE, not a key: two tabs share the identity
  // (the seed is in localStorage) and must not both renew, beat and release.
  setTvPageId(
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `page-${Math.random().toString(36).slice(2, 12)}`,
  );
  // 🕹 #193: two authorities for the cabinet (#142's split, in the
  // ownsOrMay docblock). Curation — the game, the emulator files — is the
  // edit gate's. Unseating P1 (EJECT, sitting down over a held seat) is the
  // DEED holder's alone. The seat is held under my identity from this page.
  setArcadeHostPredicate(() => canEditRoom().ok);
  setArcadeEjectPredicate(() => currentRoomDeedIsMine());
  setArcadeIdentity(() => ({ pub: getIdentityPub(), name: getPlayerName() }));
  setTvTheatreDeps(tvTheatreDeps);
  setTvPictureOpener((itemId) => { openTvTheatreIfPresent(itemId); });
  setTvRemoteOpener((itemId) => {
    (window as unknown as { __ssfAimTvBlaster?: (id: string) => void }).__ssfAimTvBlaster?.(itemId);
  });
  // The theatre fetches a peer-written URL only with this viewer's consent
  // (tvConsent.ts). The page's own origin is this viewer's own machine; the
  // node's origin joins it once the node has identified itself through the
  // fingerprint probe (refreshLocalFingerprint) — a loopback port is never
  // trusted for merely answering, since 8080 may be someone else's service
  // the day the node fell back to 8081.
  setOwnMediaOrigins([window.location.origin]);
  setRoomEditPermission(() => {
    // Leaving: the old room's doc is still bound and its writes still go out,
    // but it isn't this client's room any more (roomLeavesUnderWay).
    if (roomLeavesUnderWay > 0) return { ok: false, reason: "Leaving this room." };
    if (!yjsSync) return { ok: true }; // offline: your room
    // 🔒 #141: an absent owner is NOT the legacy marker and grants nothing.
    const owner =
      (yjsSync.doc.getMap("roomInfo").get("owner") as string | undefined) ?? "";
    return ownsOrMay(owner, "build")
      ? { ok: true }
      : { ok: false, reason: ownerGateRefusal(owner, "edit") };
  });

  // 🗄 Anyone may move a computer desk's items; the room's owner (the edit
  // gate) may lock a desk's drawer (deskGearDoc.ts).
  setDeskOwnerCheck(() => canEditRoom());

  // 🎰🤖 #77B: elect the SOLE auto-croupier operator. Unlike the edit gate above
  // (the owner and whoever a company lets build there), this is the RAW deed
  // holder, so a room has exactly ONE operator and no double-settle.
  // Offline (no sync) ⇒ we are the only client.
  // 🔒 #141: legacy rooms no longer make everyone owner (the wildcard is gone),
  // so currentRoomDeedIsMine already returns false for them. The explicit check
  // below is now redundant — kept because it states the intent directly and
  // costs nothing, rather than relying on a second function to stay correct.
  setSoleCroupierPredicate(() => {
    if (roomLeavesUnderWay > 0) return false; // leaving: see the edit gate above
    if (!yjsSync) return true;
    const owner = yjsSync.doc.getMap("roomInfo").get("owner");
    if (owner === "Local-Clone") return false;
    return currentRoomDeedIsMine();
  });
  // 📒 A table removal heard while the casino doc holds part of an update
  // waits for the rest, unless the table is back in the room by then: a
  // table of the game taken down (other furniture the id came to hold, a
  // sofa or a table of the other game, is not that table back).
  setTableInRoomPredicate((tableId, game) => tableOfGameAmong(FURNITURE, tableId, game));
  // 🛰️ Nor are the tables run on a doc the room's state hasn't reached this
  // visit: it may be the room cache's copy from before this page left, its
  // own table lease in it (croupier tablesAwake).
  setRoomStateArrivedCheck(() => !yjsSync || roomStateArrivedNow());
  // ⛏️ What this game does with the ship or its mining robots is in their
  // records at once.
  watchMiners();

  // 🔧 #192: the same one deed holder has a module taken apart (the start of
  // the job and its end), since one off the station can't be put back.
  setRoomDeedCheck(() => {
    if (roomLeavesUnderWay > 0) return false; // leaving: see the edit gate above
    if (!yjsSync) return true;
    return currentRoomDeedIsMine();
  });

  // ── Outfit v1 (TR3 rig half of #35): re-apply the locally saved outfit and
  // expose a debug console handle. The players entry carries outfitId and,
  // once our node has told us, the lane our ticks carry (peerLooks.ts), so
  // the room's other pages dress our fox in it; a remote fox no entry claims
  // keeps #27's per-peer hue tint.
  const applyOutfitById = (id: string): boolean => {
    const outfit = getOutfitById(id);
    if (!outfit) {
      console.warn(`[outfit] unknown outfit id: ${id}`);
      return false;
    }
    // Player keeps its rig private; reach through for this cosmetic path
    // instead of widening the frozen player/character public API.
    (world.getPlayer() as any).character.setOutfit(outfit);
    saveOutfitId(id);
    updateLocalPlayerEntry(); // S2: mirror outfitId into the room doc's players map
    return true;
  };
  (window as any).__setOutfit = applyOutfitById; // debug handle (permanent)
  // 🦊 The fox's own look (foxLook.ts), chosen on the first-run title
  // (foxChooser.ts): drawn on the local rig at boot from what is saved.
  (window as any).__setLook = applyOwnLook; // debug handle (permanent, like __setOutfit)
  {
    const savedLook = loadSavedLook();
    if (savedLook) (world.getPlayer() as any).character.setLook(lookParts(savedLook));
  }
  const savedOutfitId = loadSavedOutfitId();
  if (
    savedOutfitId &&
    savedOutfitId !== "default" &&
    !applyOutfitById(savedOutfitId)
  ) {
    saveOutfitId("default"); // self-heal a stale/unknown saved id — warn once, not every boot
  }

  // ── Dev-only preview flag (PR-A of #30): `?vestibule=<north|south|east|west>`
  // renders the docking-adapter vestibule outside that door for visual
  // iteration. No gameplay/network/docking wiring — cosmetic preview only.
  const vestibuleDoor = new URLSearchParams(location.search).get("vestibule");
  if (
    vestibuleDoor === "north" ||
    vestibuleDoor === "south" ||
    vestibuleDoor === "east" ||
    vestibuleDoor === "west"
  ) {
    try {
      const adapter = await import("./adapter");
      const vestibule = adapter.buildVestibule(vestibuleDoor);
      scene.add(vestibule);
      (window as any).__vestibule = vestibule; // console handle for visual iteration
      (window as any).__setVestibuleLightState = (
        s: "idle" | "cycling" | "fault",
      ) => adapter.setVestibuleLightState(vestibule, s);
      // Honor the zoom-hide convention (world.ts hides interior detail at zoom >= 3)
      setInterval(() => {
        const zv = (window as any).multiScaleZoom;
        vestibule.visible =
          !zv || typeof zv.getLevel !== "function" || zv.getLevel() < 3;
      }, 250);
    } catch (e) {
      // A failed preview chunk load must never take the whole app down.
      console.warn("vestibule preview failed to load:", e);
    }
  }

  // (The PR-P `?deviceprops=1` preview flag is fully retired: the wall
  // computer graduated with D0+M1 and the storage trunk with TR2 — both are
  // real furniture-registry items now, so the flag would spawn nothing.
  // deviceProps.ts was deleted with it.)

  // Initialize input manager
  inputManager = new inputModule.InputManager();
  setupNetworkDetailsPanel();
  setupZoomView();
  setupFirstPersonZoomInput();

  // Camera rig: the top-right view cross — 45° rotation arrows + zoom (#223).
  // Injected probes keep cameraRig.ts import-cycle-free: it must not import
  // zoom.ts (which imports it for rotated level snaps) nor deviceFocus.ts.
  initCameraRig({
    getZoomLevel: () => (multiScaleZoom ? multiScaleZoom.getLevel() : 2),
    // 🎬 The arrival poses the camera itself while it plays.
    isCameraBusy: () => isDeviceFocusActive() || (arrival?.isPlaying() ?? false),
    // 🎬 The rig adds the slow station drift while the space view is up.
    isExteriorDrifting: () => isExteriorActive(),
    // ➕➖ #223: the HUD cross's zoom buttons, the same steps as +/-.
    zoom: {
      stepIn: () => multiScaleZoom?.stepIn(),
      stepOut: () => multiScaleZoom?.stepOut(),
      canZoomIn: () => multiScaleZoom?.canZoomIn() ?? false,
      canZoomOut: () => multiScaleZoom?.canZoomOut() ?? false,
    },
  });

  // DEV1: temporary Development menu (owner request, demo phase — will be
  // phased out). Removal = delete src/devMenu.ts, the #dev-menu-btn line in
  // index.html, and these three lines.
  const { initDevMenu } = await import("./devMenu");
  initDevMenu(() => world);

  // Single click: expand the platform and enter the lobby
  setupClickToEnter();

  console.log("✅ Initialization complete");
  console.log("👆 Click to Enter");

  // Start game loop
  animate();
}

/**
 * 🎬 Auto-entry (owner request): no button press. The intro title holds the
 * screen while — underneath it — the planet→lobby morph runs, networking
 * comes up and the room doc (furniture, shared atlas, …) starts syncing from
 * the mesh. The overlay fades ONLY once the EXTERIOR view is live, so the
 * first thing ever seen is the station from space (never the old brief
 * third-person interior flash), with the ENTER ROOM bubble as the first
 * interaction. A click during the title skips the minimum dwell — but never
 * outruns the exterior.
 */
/** The browser asks pages to keep motion down. */
function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
}

/**
 * 🎬 Play the arrival (arrivalSequence.ts): space, the approach to the
 * planet, the station from outside, black, and the clone vat opening while
 * the camera comes back to the room view. `onDone` runs once it is over,
 * played out or skipped.
 */
/** 🎬 The room the arrival lands in is here, so its shots can show it: the
 *  welcome room's state has reached this page, or this start does not seek
 *  it (the title's own test, setupClickToEnter's waitsForWelcome). */
function arrivalRoomHere(): boolean {
  if (!welcomeSeeking()) return true;
  const room = activeBootstrap?.roomId ?? pendingBootstrapOverride?.roomId ?? null;
  return room !== null && room !== DEFAULT_STATION.welcomeRoomId;
}

function startArrival(from: FromRect | null, onDone: () => void): void {
  document.body.classList.add("arrival-playing");
  // 🧬 The film of the cloning over it (cloningFilm.ts), of the fox they chose.
  let film: ArrivalFilm | null = null;
  try {
    film = new CloningFilm(loadSavedLook() ?? DEFAULT_LOOK, from);
  } catch (err) {
    console.warn("🎬 the film of the cloning could not be made", err);
  }
  const size = new THREE.Vector2();
  arrival = new ArrivalSequence({
    camera: () => window.gameRenderer.camera,
    setCamera: (c) => {
      (window.gameRenderer as { camera: THREE.Camera }).camera = c;
    },
    viewSize: () => {
      window.gameRenderer.renderer.getSize(size);
      return { width: size.x, height: size.y };
    },
    zoom: {
      getLevel: () => multiScaleZoom?.getLevel() ?? 2,
      stepIn: () => multiScaleZoom?.stepIn(),
      stepOut: () => multiScaleZoom?.stepOut(),
    },
    isPlanetView: () => isExteriorOrbitView(),
    farPass: { setSkyOnly: setFarPassSkyOnly, setEyeDistance: setFarEyeDistance },
    isoOffset: (level, out) => rotatedLevelOffset(level, out),
    vat: () => world?.getSpawnVatCentre() ?? null,
    setInside: (on) => {
      world.seenFromInside = on;
    },
    vatTurn: () => {
      if (!world.waitsForVat()) return "over";
      const place = vatPlaceHere();
      return !place || place.ask() !== null ? "theirs" : "waits";
    },
    vatLine: () => {
      const place = vatPlaceHere();
      return place ? waitLine(place.where()) : "";
    },
    film,
    roomLine: waitingLine(DEFAULT_STATION.name),
    roomHere: arrivalRoomHere,
    moduleZoom: exteriorModuleZoom,
    stationZoom: exteriorStationZoom,
    screen: domArrivalScreen(() => arrival?.skip()),
    onDone: () => {
      arrival = null;
      document.body.classList.remove("arrival-playing");
      onDone();
    },
  });
  (window as any).__arrival = arrival; // debug handle: where the arrival stands (`elapsed()`), `skip()`
}

function setupClickToEnter() {
  const MIN_DWELL_MS = 2800; // long enough to read the title + let sync start
  let dwellDone = false;
  let exteriorReady = false;
  let faded = false;

  // 🆕 #79 P1: a genuine first run (no stored identity seed) holds the title on
  // a New Player / Load-from-Backup choice before the station reveals; a
  // returning install auto-reveals its station as before (proceedChosen = true).
  const firstRun = IS_FIRST_RUN_INSTALL;
  let proceedChosen = !firstRun;
  /** 🎬 The player entered from the fox chooser (a first start's NEW
   *  PLAYER): the arrival plays (arrivalSequence.ts). */
  let arrivalChosen = false;
  /** …and where on the title their fox stood. */
  let foxStood: FromRect | null = null;
  /** 🏠 A returning player's choice of where to start (titleStart.ts). */
  let titleStart: TitleStart | null = null;

  /** Point-and-click navigation arms only once the world is actually
   *  visible — intro clicks can never raycast through the curtain. */
  const armPointer = () => {
    window.addEventListener("click", onCanvasClick);
    window.addEventListener("pointermove", onCanvasPointerMove); // 🏙️ tube hover
    window.addEventListener("pointerout", onPagePointerOut);
  };

  const endPreEntry = () => {
    document.body.classList.remove("pre-entry");
    noteEntered();
  };

  const maybeFade = () => {
    if (faded || !dwellDone || !exteriorReady || !proceedChosen || titleStart?.holds()) return;
    faded = true;
    titleStart?.dispose();
    // 🎬 The arrival, unless the browser asks for less motion: the station
    // is then revealed from space as before.
    const playArrival = arrivalChosen && !prefersReducedMotion();
    // 🎬 Pre-entry ends with the curtain: HUD elements gated on it (the
    // SpacePhone tip) become eligible again — the exterior-active gate keeps
    // them hidden until the player actually enters the room. With the
    // arrival it ends when the arrival does.
    if (!playArrival) endPreEntry();
    const welcome = document.getElementById("welcome");
    if (welcome) {
      welcome.style.transition = "opacity 0.9s ease";
      welcome.style.opacity = "0";
      setTimeout(() => {
        welcome.style.display = "none";
      }, 950);
    }
    if (playArrival) {
      startArrival(foxStood, () => {
        endPreEntry();
        armPointer();
      });
      return;
    }
    armPointer();
  };

  document.getElementById("welcome-content")?.addEventListener("keydown", pressOnce);

  // 🆕 #79 P1: on a first run, replace the "Click to Enter" hint with the
  // New Player / Load-from-Backup choice. New Player reveals the station now;
  // Load-from-Backup's restore is wired in the next slice (no key handling
  // here). A returning install skips this and auto-reveals as before.
  if (firstRun) {
    const content = document.getElementById("welcome-content");
    const hint = content?.querySelector<HTMLElement>(".hint") ?? null;
    if (hint) hint.style.display = "none";
    if (content) {
      const primary = TITLE_BUTTON;
      const secondary = TITLE_BUTTON_QUIET;
      const wrap = document.createElement("div");
      wrap.style.cssText =
        "display:flex; flex-direction:column; gap:12px; margin-top:24px; align-items:center;";
      const btnNew = document.createElement("button");
      btnNew.type = "button";
      btnNew.textContent = "🚀  NEW PLAYER";
      btnNew.style.cssText = primary;
      // 🛰️ First run (firstRunSteps.ts): while this install looks for the
      // welcome room, the title shows where the search stands, one line per
      // step, and NEW PLAYER holds the reveal a short while so the room has a
      // chance to be here. ENTER is there from that moment on, whatever the
      // search says: the room fills in by itself when a computer answers.
      const seeksAtTitle = welcomeSeeking();
      /** This title waits for the welcome room: the install was seeking it
       *  when the page loaded, and the session is that room's or not joined
       *  yet. A page opened with a pass to another room is never held. */
      const waitsForWelcome = (): boolean => {
        if (!seeksAtTitle) return false;
        const room =
          activeBootstrap?.roomId ?? pendingBootstrapOverride?.roomId ?? null;
        return room === null || room === DEFAULT_STATION.welcomeRoomId;
      };
      const steps = document.createElement("div");
      steps.id = "first-run-steps";
      steps.setAttribute("role", "status");
      steps.setAttribute("aria-live", "polite");
      steps.style.cssText =
        "display:none; flex-direction:column; gap:4px; margin-top:6px; width:380px; " +
        "max-width:86vw; text-align:left; " +
        // Not the `font` shorthand: it takes no `inherit` for the family, and
        // a browser drops the whole declaration.
        "font-family:inherit; font-size:12px; font-weight:400; line-height:1.45;";
      const btnEnter = document.createElement("button");
      btnEnter.type = "button";
      btnEnter.id = "first-run-enter";
      btnEnter.textContent = "🧬  BEGIN CLONING";
      btnEnter.style.cssText = secondary;
      btnEnter.style.display = "none";
      /** When NEW PLAYER was chosen and the title began to wait for the room;
       *  null before that. */
      let heldSince: number | null = null;
      let holdTimer: number | null = null;
      /** 🦊 The fox chooser (foxChooser.ts), open from NEW PLAYER until the
       *  player enters. */
      let chooser: FoxChooser | null = null;
      let restoreBox: HTMLElement | null = null;
      let paintedSteps = "";
      const proceed = () => {
        if (holdTimer !== null) window.clearInterval(holdTimer);
        holdTimer = null;
        firstRunRepaint = null;
        // 🦊 The fox the player chose is theirs from here on.
        if (chooser) {
          arrivalChosen = true;
          foxStood = chooser.previewRect();
          // 🏷️ …and so is the name, before the look goes out to the room with
          // it. (Nothing typed: the one they have.)
          setPlayerName(chooser.name());
          refreshIdentityRow();
          applyOwnLook(chooser.look());
          chooser.dispose();
          chooser = null;
        }
        wrap.remove();
        dwellDone = true; // proceed at once — don't wait out the intro dwell
        proceedChosen = true;
        maybeFade();
      };
      /** Light ENTER, or keep it quiet, with what entering means under it. */
      const lightEnter = (mode: string, text: string) => {
        if (btnEnter.dataset.mode === mode) return;
        btnEnter.dataset.mode = mode;
        btnEnter.style.cssText = mode === "quiet" ? secondary : primary;
        note.textContent = text;
      };
      const paintSteps = () => {
        if (!waitsForWelcome()) {
          steps.style.display = "none";
          paintedSteps = "";
          // Another room after all (a pass resolved late): nothing to wait
          // for, but the player may still be choosing their fox.
          if (heldSince !== null) lightEnter("ready", ENTER_READY_NOTE);
          return;
        }
        const facts = firstRunFactsNow();
        const lines = firstRunSteps(facts, DEFAULT_STATION.name);
        // Repainted only when a line changed, so a screen reader is told of
        // changes and not of every tick.
        const painted = lines.map((l) => `${l.mark}:${l.text}`).join("\n");
        if (painted !== paintedSteps) {
          paintedSteps = painted;
          steps.replaceChildren(
            ...lines.map((l) => {
              const row = document.createElement("div");
              row.dataset.step = l.key;
              row.dataset.mark = l.mark;
              row.style.color = STEP_COLOR[l.mark];
              row.textContent = `${stepGlyph(l.mark)}  ${l.text}`;
              return row;
            }),
          );
        }
        steps.style.display = "flex";
        if (heldSince === null) return;
        // 🦊 The player is choosing their fox: the room arriving lights
        // ENTER, it never pulls them in mid-choice (owner, 2026-11-15).
        const mode = enterMode(facts.arrived, performance.now() - heldSince);
        lightEnter(mode, enterNote(mode, DEFAULT_STATION.name));
      };
      btnNew.addEventListener("click", (e) => {
        e.stopPropagation();
        heldSince = performance.now();
        btnNew.style.display = "none";
        btnLoad.style.display = "none";
        restoreBox?.remove();
        // 🦊 The fox chooser fills the wait (foxChooser.ts): the player picks
        // their fox while the search goes on under it, and enters when ready.
        chooser = mountFoxChooser(startingLook(loadSavedLook()), { nameNow: getPlayerName() });
        wrap.insertBefore(chooser.element, btnEnter);
        btnEnter.style.display = "";
        // The button that was pressed is gone: the chooser takes the focus,
        // and Tab goes on from there to ENTER (the keydown below).
        chooser.focus();
        if (!waitsForWelcome()) {
          // Not the welcome room (a pass to another): nothing to wait for.
          lightEnter("ready", ENTER_READY_NOTE);
          return;
        }
        paintSteps();
        // The patience runs on a clock no event reports: look twice a second.
        holdTimer = window.setInterval(paintSteps, 500);
      });
      btnEnter.addEventListener("click", (e) => {
        e.stopPropagation();
        proceed();
      });
      // 🦊 While the fox chooser is open, Tab goes round its rows, RANDOM and
      // ENTER: the window's Tab is the phone's toggle (setupSpacePhoneOverlay)
      // and would leave a keyboard stuck on the first row.
      wrap.addEventListener("keydown", (e) => {
        if (e.key !== "Tab" || !chooser) return;
        e.preventDefault();
        e.stopPropagation();
        const stops = [...chooser.tabStops(), btnEnter];
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const to = stops[nextTabStop(stops.length, at, e.shiftKey)];
        if (to) focusInView(to); // scrolled into the title's view, a short window too
      });
      const btnLoad = document.createElement("button");
      btnLoad.type = "button";
      btnLoad.textContent = "🔑  LOAD FROM BACKUP";
      btnLoad.style.cssText = secondary;
      const note = document.createElement("div");
      note.style.cssText =
        "font:400 11px/1.4 inherit; color:rgba(212,168,75,0.75); min-height:15px; max-width:300px; text-align:center;";
      // 🔑 #79 P2: Load-from-Backup reveals a paste box for the text the
      // SpacePhone's "Backup / restore identity" copies (playerBackup.ts), or
      // a recovery key alone. The key in it is the private identity: it is
      // stored ONLY via importRecoveryKey (localStorage, exactly like a
      // returning install), never logged, and cleared from the field the
      // instant it's applied. Then the page starts again as that player: at
      // their home, when the text leads there.
      let restoreOpen = false;
      btnLoad.addEventListener("click", (e) => {
        e.stopPropagation();
        if (restoreOpen) return;
        restoreOpen = true;
        btnLoad.style.display = "none";
        const box = document.createElement("div");
        box.style.cssText =
          "display:flex; flex-direction:column; gap:8px; align-items:center; width:300px;";
        const ta = document.createElement("textarea");
        ta.rows = 3;
        ta.placeholder = "Paste your backup…";
        ta.autocomplete = "off";
        ta.spellcheck = false;
        ta.style.cssText =
          "width:100%; box-sizing:border-box; resize:none; font:400 11px/1.4 monospace; " +
          "padding:8px; border-radius:8px; border:1px solid rgba(240,180,41,0.4); " +
          "background:rgba(10,7,3,0.75); color:#f0e0b0;";
        ta.addEventListener("click", (ev) => ev.stopPropagation());
        const doRestore = document.createElement("button");
        doRestore.type = "button";
        doRestore.textContent = "↩  LOAD MY PLAYER";
        doRestore.style.cssText = primary;
        // Whose backup it is, asked before this install becomes that player.
        const yes = document.createElement("button");
        yes.type = "button";
        yes.textContent = "✓  YES, LOAD THIS PLAYER";
        yes.style.cssText = primary;
        const back = document.createElement("button");
        back.type = "button";
        back.textContent = "GO BACK";
        back.style.cssText = secondary;
        let asked: LoadedBackup | null = null;
        const askForBackup = () => {
          asked = null;
          for (const el of [ta, doRestore]) el.style.display = "";
          for (const el of [yes, back]) el.style.display = "none";
          note.textContent =
            "Paste the backup you copied from the phone's CONTACTS → Backup / restore identity. " +
            "A recovery key alone works too.";
          ta.focus();
        };
        doRestore.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const read = readBackup(ta.value);
          if (!read.ok) {
            note.textContent = backupProblem(read.why);
            return;
          }
          asked = read;
          ta.value = ""; // scrub the private key from the DOM immediately
          for (const el of [ta, doRestore]) el.style.display = "none";
          for (const el of [yes, back]) el.style.display = "";
          note.textContent = `${backupInWords(read, DEFAULT_STATION.name)} Load this player on this computer?`;
          yes.focus();
        });
        back.addEventListener("click", (ev) => {
          ev.stopPropagation();
          askForBackup();
        });
        yes.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (!asked) return;
          const home = becomePlayer(asked);
          asked = null;
          note.textContent = `You are 🔑 ${getIdentityFingerprint()} again. ${home ? "Taking you home…" : "Loading the station…"}`;
          yes.disabled = true;
          back.disabled = true;
          setTimeout(() => window.location.reload(), 700);
        });
        box.append(ta, doRestore, yes, back);
        restoreBox = box;
        wrap.insertBefore(box, note);
        askForBackup();
      });
      wrap.append(btnNew, btnLoad, btnEnter, note, steps);
      content.appendChild(wrap);
      // The search began with the page: show where it stands from the first
      // frame of the title, and again at every change the page hears of.
      firstRunRepaint = paintSteps;
      paintSteps();
    }
  }

  setTimeout(() => {
    dwellDone = true;
    maybeFade();
  }, MIN_DWELL_MS);
  const skipDwell = () => {
    titleStart?.skip();
    dwellDone = true;
    maybeFade();
  };
  window.addEventListener("click", skipDwell, { once: true });
  // 🏠 Before the boot below: it settles where the boot goes.
  if (!firstRun) titleStart = mountReturningTitle(skipDwell);

  if (hasEntered) return;
  hasEntered = true;

  // 🎬 Solid curtain (owner request): the title screen's frosted glass let
  // the room module show through while it assembled. Solidify the backdrop
  // (same hue, full opacity) the moment the auto-boot starts — NOTHING is
  // visible until the fade reveals the station from space. body.pre-entry
  // gates HUD elements (the SpacePhone tip) that must not float over the
  // title; maybeFade removes it.
  document.body.classList.add("pre-entry");
  const curtain = document.getElementById("welcome");
  if (curtain) curtain.style.background = "rgb(2, 5, 16)";

  // Expand platform (planet → lobby morph) and bring networking up — all
  // behind the title curtain.
  world.startMorph();
  // startMorph built the docking system synchronously — wire the adapter
  // transit driver + PROVISION NEW MODULE minting onto it (T1 of #30).
  wireAdapterTransit();
  // 🛰️ Default station: merge the bundled layout into the local atlas (gossip
  // tier) BEFORE the first exterior frame, so a first run docked at the welcome
  // room sees the whole station from space while its doc is still syncing.
  seedAtlasDefaults(defaultStationAtlas(), withoutFormerPass);
  // #157: startMorph above already built the first-person shells, from the
  // atlas as it stood BEFORE this seed — every atlas write re-poses them.
  world?.refreshFpNeighbourShells();
  bootstrapNetworking();

  // 🛰️ #65 boot flow: once the intro morph settles, open IN the exterior —
  // the station from space with the planet below — and hang the ENTER ROOM
  // bubble over the dome. Clicking it rides the normal zoom-in path (level
  // 3 → 2), the same as pressing [+].
  const bootExterior = () => {
    if (world.isMorphActive()) {
      setTimeout(bootExterior, 200);
      return;
    }
    multiScaleZoom?.bootIntoExterior();
    showEnterRoomBubble(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "+" }));
    });
    exteriorReady = true;
    maybeFade();
  };
  setTimeout(bootExterior, 400); // let startMorph flip isMorphing first
}

function findSlotMachineControl(scene: THREE.Scene): {
  deviceId: string;
  control: "denomination" | "pull" | "service" | "settings";
  value?: number;
} | null {
  const controls: THREE.Object3D[] = [];
  scene.traverse((child) => {
    if (child.userData?.slotControl && child.userData.slotMachineId) {
      controls.push(child);
    }
  });
  const hit = raycaster.intersectObjects(controls, false)[0];
  if (!hit) return null;
  const control = hit.object.userData.slotControl;
  if (control !== "denomination" && control !== "pull" && control !== "service" && control !== "settings") return null;
  return {
    deviceId: hit.object.userData.slotMachineId as string,
    control,
    ...(typeof hit.object.userData.slotValue === "number"
      ? { value: hit.object.userData.slotValue as number }
      : {}),
  };
}

/** 🕹 The ⚙️ low on an arcade cabinet's front (#193): the cabinet it opens. */
function findArcadeControl(scene: THREE.Scene): { deviceId: string; control: "settings" } | null {
  const controls: THREE.Object3D[] = [];
  scene.traverse((child) => {
    if (child.userData?.arcadeControl && child.userData.arcadeCabinetId) controls.push(child);
  });
  const hit = raycaster.intersectObjects(controls, false)[0];
  if (!hit || hit.object.userData.arcadeControl !== "settings") return null;
  return { deviceId: hit.object.userData.arcadeCabinetId as string, control: "settings" };
}

/** 🗄️ A click on a drawer under a bunk bed. False: it is on something else. */
function openDrawer({ object }: PieceHit): boolean {
  const berth = object.userData.drawer as string | undefined;
  if (berth) world.goToDrawer(berth);
  return berth !== undefined;
}

/** 🛏️ A click on a bunk bed in the room view: a berth, wherever on the bed it landed, or a
 *  drawer. (What it would come to on the floor is behind the bed.) A chair may stand in front
 *  of it, or 🎁 a friend's fox. False: it is on neither. */
function onBunkBed(ray: THREE.Raycaster, giveTo: (friend: Named) => void): boolean {
  const piece = pickPiece(ray, world.furnitureGroups);
  if (!piece?.object.userData.ofBunk) return false;
  const friend = friendUnder(ray, piece.distance);
  if (friend) giveTo(friend);
  return friend !== null || openDrawer(piece) || world.sitOnPiece(piece.itemId, piece.point);
}

/** The TV whose set is the nearest device under the ray, if that device is
 *  a TV: a TV behind another device, a door or a keypad is not aimed at
 *  (the click is theirs, as the passes after this one route it). */
function pickTvSet(scene: THREE.Scene, ray: THREE.Raycaster): string | null {
  const deviceMeshes: THREE.Object3D[] = [];
  const doorBodies: THREE.Object3D[] = [];
  const keypads: THREE.Object3D[] = [];
  scene.traverse((child) => {
    if (!child.userData) return;
    if (child.userData.isDevice || child.userData.skipDeviceHit) deviceMeshes.push(child);
    if (child.userData.isDoorBody) doorBodies.push(child);
    if (child.userData.isControlPanel) keypads.push(child);
  });
  const hit = ray.intersectObjects(deviceMeshes, false)[0];
  const deviceId = hit?.object.userData.deviceId as string | undefined;
  if (!deviceId || hit.object.userData.skipDeviceHit) return null;
  if (!isTvKind(FURNITURE.find((i) => i.id === deviceId)?.kind)) return null;
  const nearer = (h: THREE.Intersection | undefined) => h !== undefined && h.distance < hit.distance;
  if (nearer(ray.intersectObjects(doorBodies, false)[0]) || nearer(ray.intersectObjects(keypads, true)[0])) return null;
  return deviceId;
}

/** How far away the nearest door or keypad is that a click in first person is on. (In the
 *  room view the ones on the near side are glass, with the room to be seen behind them.) */
function farToDoor(scene: THREE.Scene, ray: THREE.Raycaster): number {
  if (multiScaleZoom?.getLevel() !== 1) return Infinity;
  const doors: THREE.Object3D[] = [];
  scene.traverse((child) => {
    if (child.userData.isDoorBody || child.userData.isControlPanel) doors.push(child);
  });
  return ray.intersectObjects(doors, true)[0]?.distance ?? Infinity;
}

/** 👁️ #328: the piece of furniture a first-person click is on, or null in
 *  the other views, over bare floor and wall, and when a door or a keypad
 *  stands nearer: those take their own clicks below. */
function firstPersonPiece(scene: THREE.Scene, ray: THREE.Raycaster): PieceHit | null {
  if (multiScaleZoom?.getLevel() !== 1) return null;
  const piece = pickPiece(ray, world.furnitureGroups);
  return piece && piece.distance <= farToDoor(scene, ray) ? piece : null;
}

/** 🏙️ Does the ray meet the ground outside the current room's floor grid
 *  (or never meet it)? Out there a click or a hover is about a door's tube. */
function rayLandsPastFloor(ray: THREE.Ray): boolean {
  const groundT = -ray.origin.y / ray.direction.y;
  if (!(groundT > 0)) return true;
  const gx = ray.origin.x + ray.direction.x * groundT;
  const gz = ray.origin.z + ray.direction.z * groundT;
  const { halfX, halfZ } = roomHalfExtents();
  return Math.abs(gx) > halfX || Math.abs(gz) > halfZ;
}

/**
 * 🏙️ The iso room view's hover pass (owner request): a near-side tube the
 * pointer rests on, out past the floor grid, shows half solid, so you can see
 * the door a click there walks you through (the click pass above). The saved
 * pointer is tested once a frame, after the camera moves (a turn of the view,
 * or the camera following the avatar, slides tubes under a still pointer);
 * only the room's own paired-door tubes are tested.
 */
let hoverPointer: { x: number; y: number; onCanvas: boolean } | null = null;
const hoverRaycaster = new THREE.Raycaster();
const hoverNdc = new THREE.Vector2();
function onCanvasPointerMove(event: PointerEvent): void {
  hoverPointer = {
    x: event.clientX,
    y: event.clientY,
    onCanvas: event.target === window.gameRenderer?.renderer?.domElement,
  };
}
/** The pointer left the page: nothing is under it. */
function onPagePointerOut(event: PointerEvent): void {
  if (event.relatedTarget === null) hoverPointer = null;
}
function hoveredVestibuleDoor(): string | null {
  const p = hoverPointer;
  const api = window.gameRenderer;
  if (!p || !p.onCanvas || !hasEntered || !api || !world) return null;
  if (!multiScaleZoom || multiScaleZoom.getLevel() !== 2) return null;
  if (roomEdit.isEditModeActive() || isDeviceFocusActive() || world.getAirlockScene()) return null;
  hoverNdc.set((p.x / window.innerWidth) * 2 - 1, -(p.y / window.innerHeight) * 2 + 1);
  api.camera.updateMatrixWorld(); // the rig may have moved it this frame
  hoverRaycaster.setFromCamera(hoverNdc, api.camera);
  if (!rayLandsPastFloor(hoverRaycaster.ray)) return null;
  const groups = [...world.getPairedVestibuleGroups().entries()];
  const hit = hoverRaycaster.intersectObjects(groups.map(([, g]) => g), true)[0];
  if (!hit) return null;
  for (const [doorId, group] of groups) {
    let node: THREE.Object3D | null = hit.object;
    while (node && node !== group) node = node.parent;
    if (node) return doorId;
  }
  return null;
}

function onCanvasClick(event: MouseEvent): void {
  if (!hasEntered || !rendererApi) return;
  // 🚪🔒 Sealed in the airlock the room on screen is a stand-in: nothing to click.
  if (world.getAirlockScene()) return;

  // ── First-person pointer-lock click model (#49): the click paired with the
  //    mousedown that freed the cursor from pointer lock is swallowed — its
  //    coordinates are frozen at the lock point and must not raycast.
  //    Subsequent unlocked clicks fall through and interact normally.
  if (
    multiScaleZoom &&
    multiScaleZoom.getLevel() === 1 &&
    multiScaleZoom.consumeFirstPersonUnlockClick()
  ) {
    return;
  }

  // ── 📷 #319: with the viewfinder up, a click on the room is the shutter.
  if (isViewfinding()) {
    shootViewfinder();
    return;
  }

  // ── While the device-focus camera is live, cabinet controls keep the view;
  //    every other canvas click retains #33 D0.3's release behavior.
  const focusRenderer = window.gameRenderer;
  if (isDeviceFocusActive() && focusRenderer) {
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, deviceFocus.getCamera() ?? focusRenderer.camera);
    const gearItem = pickSettingsGear(focusRenderer.scene, raycaster);
    if (gearItem && world.openSettingsCard(gearItem)) return;
    const slotControl = findSlotMachineControl(focusRenderer.scene);
    if (slotControl
      && world.handleSlotMachineControl(
        slotControl.deviceId,
        slotControl.control,
        slotControl.value,
      )) return;
    const arcadeControl = findArcadeControl(focusRenderer.scene);
    if (arcadeControl && world.handleArcadeControl(arcadeControl.deviceId, arcadeControl.control)) return;
  }
  if (isDeviceFocusActive()) {
    deviceFocus.release();
    return;
  }

  // ── Edit mode owns clicks (E2 of #25, routed BEFORE the keypad → door →
  //    device passes per the #33 M2 amendment): a click on a movable item
  //    selects it, a click anywhere else deselects — and navigation is
  //    suppressed entirely (WASD stays live for walking while editing).
  if (roomEdit.isEditModeActive()) {
    roomEdit.handleClick(event);
    return;
  }

  const { camera, scene } = window.gameRenderer;
  const clickPlane = world.getClickPlane();
  if (!clickPlane) return;

  // Normalised device coordinates
  mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);

  // ✋ The player picks out what to pick up. Any other click does what it always does.
  if (arms?.click(raycaster, () => farToDoor(scene, raycaster))) return;

  // ── 👁️ #328: first person looks along the floor, so the door on the far
  //    wall is right behind the cashier, and the slot machine behind a chair.
  //    There the click is for the nearest piece under the pointer, and no pass
  //    below may take it for something further off. Null in the room view,
  //    which looks down and tells things apart by the order of the passes.
  const piece = firstPersonPiece(scene, raycaster);
  const inReach = (itemId: string): boolean => !piece || piece.itemId === itemId;

  // ── 🎁 A friend's fox: give them something out of the pack. In first person whatever is
  //    nearer has the click, 🚪 a door or a keypad, too. In the room view a fox comes after
  //    those and the small things below, and has the click if it stands in front of a machine.
  const giveTo = (friend: Named): void => (window as unknown as { __ssfGiveTo?: (key: string) => void }).__ssfGiveTo?.(friend.key);
  const near = multiScaleZoom?.getLevel() === 1 ? friendUnder(raycaster, piece?.distance ?? farToDoor(scene, raycaster)) : null;
  if (near) return giveTo(near);

  // ── 📡 #258: a TV clicked is the SpacePhone's IR blaster aimed at it, in
  //    first person too (no walk-over, no panel). With the blaster up and
  //    a click on anything else, that click only puts it down.
  if (!multiScaleZoom || multiScaleZoom.getLevel() <= 2) {
    const tvId = pickTvSet(scene, raycaster);
    if (tvId && inReach(tvId)) {
      (window as unknown as { __ssfAimTvBlaster?: (id: string) => void }).__ssfAimTvBlaster?.(tvId);
      return;
    }
  }
  if (isAiming()) {
    stopAiming();
    return;
  }

  const gearItem = pickSettingsGear(scene, raycaster);
  if (gearItem && inReach(gearItem) && world.openSettingsCard(gearItem)) return;

  const slotControl = findSlotMachineControl(scene);
  if (slotControl
    && inReach(slotControl.deviceId)
    && world.handleSlotMachineControl(
      slotControl.deviceId,
      slotControl.control,
      slotControl.value,
    )) return;
  const arcadeControl = findArcadeControl(scene);
  if (arcadeControl
    && inReach(arcadeControl.deviceId)
    && world.handleArcadeControl(arcadeControl.deviceId, arcadeControl.control)) return;

  // ── Intercept Golden Keypad Clicks for our Docking System
  if (world.dockingSystem && !piece) {
    const interactables: THREE.Object3D[] = [];
    scene.traverse((child) => {
      if (child.userData && child.userData.isControlPanel) {
        interactables.push(child);
      }
    });

    const keypadHits = raycaster.intersectObjects(interactables, true);
    if (keypadHits.length > 0) {
      const hit = keypadHits[0];
      const doorId = hit.object.userData.doorId as string;
      if (doorId) {
        console.log(
          `[Raycast Intercept] Golden Terminal Keypad Click on: ${doorId.toUpperCase()}`,
        );
        world.dockingSystem.handlePanelRaycast(doorId);
        return; // Halt navigation routing so player does not walk into the door
      }
    }
  }

  // ── Door-body clicks → walk-through sequence (keypads keep priority) ──────
  if (!piece) {
    const doorBodies: THREE.Object3D[] = [];
    scene.traverse((child) => {
      if (child.userData && child.userData.isDoorBody) {
        doorBodies.push(child);
      }
    });

    const doorHits = raycaster.intersectObjects(doorBodies, false);
    if (doorHits.length > 0) {
      const doorId = doorHits[0].object.userData.doorId as string;
      if (doorId) {
        world.requestDoorWalkthrough(doorId);
        return; // Halt floor-click routing
      }
    }
  }

  // ── 🏊‍♂️ Dive-tower clicks → the dive-board seat. The tower's floor
  //    clickBox is a tiny patch of deck that is ALSO screen-occluded by the
  //    east door glass from most camera angles — so the tall shaft/cabin
  //    meshes themselves are the click target (same affordance as the
  //    vestibule tubes below). The hit's ground x/z lands inside the dive
  //    seat's clickBox, so the normal floor-click routing takes over.
  if (!piece || piece.object.userData.isDiveTower) {
    const towerMeshes: THREE.Object3D[] = [];
    scene.traverse((child) => {
      if (child.userData && child.userData.isDiveTower) {
        towerMeshes.push(child);
      }
    });
    const towerHits = raycaster.intersectObjects(towerMeshes, false);
    if (towerHits.length > 0) {
      // Route via the MESH's world centre (not the hit point): a hit on the
      // board TIP would land outside the dive clickBox, but every tagged
      // mesh's centre projects safely inside it.
      const centre = new THREE.Vector3();
      towerHits[0].object.getWorldPosition(centre);
      world.navigateTo(centre.x, centre.z);
      return; // Halt floor-click routing
    }
  }

  // ── Vestibule clicks → the SAME door walk-through (owner request: small
  //    doors are fiddly click targets; the tube outside them is huge). Both
  //    the plain paired vestibule and assembled connector chains carry
  //    isVestibule + doorId on their group (adapter.ts), so one pass covers
  //    every connection style. Walk up from the hit mesh to the marked group.
  //    Level 2 only: in first person the ray would pass through the wall and
  //    hit the tube outside, turning wall clicks into surprise walkthroughs.
  //    In-room clicks stay floor clicks: the tubes are translucent and a
  //    near-side tube visually overlaps interior floor, so the pass only
  //    claims clicks whose ground point lands OUTSIDE the floor grid —
  //    out where the tube actually lives (🏙️ the room's own size now, not
  //    the 6 m of the old fixed room: a bigger room's near-wall floor stays
  //    a floor click).
  if (multiScaleZoom && multiScaleZoom.getLevel() === 2) {
    if (rayLandsPastFloor(raycaster.ray)) {
      const vestibuleGroups: THREE.Object3D[] = [];
      scene.traverse((child) => {
        if (
          child.userData &&
          child.userData.isVestibule &&
          child.userData.doorId
        ) {
          vestibuleGroups.push(child);
        }
      });
      const vestibuleHits = raycaster.intersectObjects(vestibuleGroups, true);
      if (vestibuleHits.length > 0) {
        let node: THREE.Object3D | null = vestibuleHits[0].object;
        while (node && !(node.userData && node.userData.isVestibule))
          node = node.parent;
        const doorId = node?.userData?.doorId as string | undefined;
        if (doorId) {
          world.requestDoorWalkthrough(doorId);
          return; // Halt floor-click routing
        }
      }
    }
  }

  // ── 👁️ #328: a piece clicked in first person → walk to it and use it, as a
  //    click in the room view does: a device takes the camera from the
  //    player's eye and gives it back there (deviceFocus.ts), and a chair or a
  //    bed is somewhere to sit, wherever on it the click landed. A click on
  //    any other piece is one on the floor under the pointer (a chair's leg on
  //    a rug is still the chair).
  if (piece) {
    if (openDrawer(piece)) return;
    // (🗄️ A machine in a rack that is no device itself is a part of that: buildItemGroup.)
    const deviceId = [piece.itemId, piece.object.userData.deviceId as string].find(findDevice);
    if (!piece.object.userData.skipDeviceHit && deviceId !== undefined) {
      world.requestDeviceFocus(deviceId, piece);
      return;
    }
    if (world.sitOnPiece(piece.itemId, piece.point)) return;
  }

  // ── Device clicks → walk-to + first-person focus (#33 D0; keypads and door
  //    bodies keep priority). The room view's pass: first person's is above.
  if (!multiScaleZoom || multiScaleZoom.getLevel() === 2) {
    if (onBunkBed(raycaster, giveTo)) return;
    const deviceMeshes: THREE.Object3D[] = [];
    scene.traverse((child) => {
      if (
        child.userData &&
        (child.userData.isDevice || child.userData.skipDeviceHit)
      ) {
        deviceMeshes.push(child);
      }
    });

    const deviceHits = raycaster.intersectObjects(deviceMeshes, false);
    const friend = friendUnder(raycaster, deviceHits[0]?.distance);
    if (friend) return giveTo(friend);
    if (
      deviceHits.length > 0 &&
      deviceHits[0].object.userData.skipDeviceHit
    ) {
      // The built-in slot chair deliberately is not a device target, but the
      // floor point behind it is perspective-shifted well outside its seat box.
      // Route through the chair mesh itself so the normal seat picker receives
      // the authored chair coordinates instead of walking across the room.
      const chairPoint = new THREE.Vector3();
      deviceHits[0].object.getWorldPosition(chairPoint);
      world.navigateTo(chairPoint.x, chairPoint.z);
      return;
    }
    if (
      deviceHits.length > 0 &&
      !deviceHits[0].object.userData.skipDeviceHit
    ) {
      const deviceId = deviceHits[0].object.userData.deviceId as string;
      if (deviceId) {
        world.requestDeviceFocus(deviceId, deviceHits[0]);
        return; // Halt floor-click routing
      }
    }
  }

  const hits = raycaster.intersectObject(clickPlane, false);

  for (const hit of hits) {
    if (hit.object.userData.isTile) {
      // 🚶 First person (owner request): a click on BARE floor (no seat, no
      // device) is the MODE TOGGLE back to free look — never a walk command:
      // WASD moves you. The pool's water is a seat too: it takes you in.
      if (
        multiScaleZoom &&
        multiScaleZoom.getLevel() === 1 &&
        !findSeatAt(hit.point.x, hit.point.z)
      ) {
        if (event.target === window.gameRenderer?.renderer?.domElement) {
          multiScaleZoom.requestFirstPersonPointerLock();
        }
        return;
      }
      world.navigateTo(hit.point.x, hit.point.z);
      return;
    }
  }

  // ── #49: a first-person click on INACTIVE space (no keypad / door / device
  //    / floor hit) re-engages pointer lock and resumes look-around. Guarded
  //    to clicks on the 3D canvas itself so DOM/HUD clicks (dev menu, rotate
  //    arrows, panels — which also stopPropagation) can never steal the
  //    cursor. This click is also the user activation the lock request needs.
  if (
    multiScaleZoom &&
    multiScaleZoom.getLevel() === 1 &&
    event.target === window.gameRenderer?.renderer?.domElement
  ) {
    multiScaleZoom.requestFirstPersonPointerLock();
  }
}

/**
 * Main game loop
 */
function animate() {
  requestAnimationFrame(animate);
  // 💬 Reproject overhead chat bubbles onto their avatars every frame.
  updateChatBubbles();

  if (!rendererApi) {
    return;
  }

  const currentTime = performance.now();
  // Clamped: a backgrounded tab pauses rAF, so the first resumed frame sees
  // SECONDS of elapsed time — unclamped, that teleports the player a full
  // bound-width, snaps interpolations, and (before the voxelCharacter clamp)
  // exploded the rig's lerp extrapolation. 100 ms ≈ a 10 fps floor.
  const deltaTime = Math.min((currentTime - lastTime) / 1000, 0.1);

  // 🛰️ Slow station rotation while the space view is up (owner request —
  // a lively drift; the camera orbits, the ENTER bubble tracks).
  if (isExteriorActive()) tickExterior(deltaTime);
  lastTime = currentTime;

  // Update FPS counter
  frameCount++;
  fpsUpdateTime += deltaTime;
  if (fpsUpdateTime >= 0.5) {
    // Update every 0.5 seconds
    const fps = Math.round(frameCount / fpsUpdateTime);
    updateDebugHUD("fps", fps.toString());
    frameCount = 0;
    fpsUpdateTime = 0;
  }

  // Get renderer state
  const { renderer, camera, scene } = window.gameRenderer;

  // Animate the nebula skysphere
  rendererApi.updateNebulaBackground(currentTime / 1000);

  // Update game systems
  if (world) {
    world.update(deltaTime, inputManager);
    arms?.update();
    reading?.update();
  }

  // 🪨 The rocks with ore in them, while this ship is among them or close.
  tickDigField(scene, shipFlightHere);

  // (M4/M-dep: the solar map's tick moved into the map-table DeviceUI —
  // devices.ts createMapTableUI drives it only while the table is open.)

  if (multiScaleZoom) {
    multiScaleZoom.tick();
  }

  // Camera rig: ease the 45°-detent view rotation and steer the ortho room
  // camera while it owns the view (levels 2–4, no device focus). Runs after
  // the zoom tick so a level snap and the rig agree within the same frame.
  updateCameraRig(deltaTime);
  // 🎬 The arrival's shot for this frame, after the rig (which it holds off)
  // and before the render.
  const arrivalThisFrame = arrival !== null;
  arrival?.update(deltaTime);
  // 🏙️ The near tube under the pointer, against where the camera now is.
  world?.setHoveredVestibule(hoveredVestibuleDoor());

  if (hasEntered && !controlsHintShown && world.isPlayerActive()) {
    const controls = document.getElementById("controls");
    if (controls) {
      controls.style.animation = "pulse 1s ease-in-out 3";
    }
    controlsHintShown = true;
  }

  // ── Remote-player reaper: despawn replicas that stopped ticking (issue #22)
  if (world && currentTime - lastReaperSweep >= REMOTE_REAPER_SWEEP_MS) {
    lastReaperSweep = currentTime;
    for (const [peerId, lastSeen] of remoteLastSeen) {
      if (currentTime - lastSeen >= REMOTE_PEER_TIMEOUT_MS) {
        remoteLastSeen.delete(peerId);
        world.removeRemotePlayer(peerId);
      }
    }
  }

  // ── Datagram tick sender & stats HUD (Task 3.2 / 3.4)
  const elProvider = document.getElementById("phone-provider");
  const elSignalBars = document.getElementById("phone-signal-bars");

  if (networkProvider.mode() !== "offline") {
    const stats = networkProvider.stats();
    const debug = networkProvider.debugInfo();
    updateDebugHUD(
      "rtt",
      `${isNaN(stats.rttMs) ? "--" : Math.round(stats.rttMs)} ms`,
    );
    updateDebugHUD(
      "loss",
      `${isNaN(stats.loss) ? "--" : Math.round(stats.loss * 100)} %`,
    );
    updateDebugHUD("net-peers-seen", seenPeers.size.toString());
    updateDebugHUD("net-ticks-recv", receivedTicks.toString());
    updateDebugHUD("net-ping-pong", `${debug.pingSent}/${debug.pongRecv}`);
    updateDebugHUD("net-datagrams", debug.datagramsRecv.toString());
    updateDebugHUD(
      "net-uptime",
      debug.connectedForMs > 0
        ? `${Math.round(debug.connectedForMs / 1000)}s`
        : "--",
    );
    updateDebugHUD("net-endpoint", debug.endpointUrl.replace("https://", ""));

    // Expose the active Iroh Dial Key in the informational rows
    const keyRow = document.getElementById("net-iroh-key");
    if (keyRow) {
      const fullId = localFingerprint?.iroh_node_id || "--";
      keyRow.textContent =
        fullId.length > 20
          ? `${fullId.slice(0, 10)}...${fullId.slice(-10)}`
          : fullId;
      keyRow.title = fullId; // hovering shows full robust public key
    }

    // Dynamic SpacePhone connection tier + signal bars indicator (LTE vs 3G, No Signal fallback)
    const seedingSpan = document.getElementById("network-seeding-status");
    const seedingStatus = seedingSpan?.textContent || "";
    const hasOpenPorts =
      seedingStatus.includes("verified") || seedingStatus.includes("PUBLIC");

    if (elProvider) {
      elProvider.textContent = hasOpenPorts
        ? "FurlongNet LTE"
        : "FurlongNet 3G";
    }

    if (elSignalBars) {
      // Calculate active signal bar colors as a function of peers or latency
      // RTT < 20ms = 5 bars, RTT < 100ms = 4 bars, RTT < 250ms = 3 bars, etc.
      let activeBars = 1;
      const rtt = stats.rttMs;
      if (!isNaN(rtt)) {
        if (rtt < 15) activeBars = 5;
        else if (rtt < 60) activeBars = 4;
        else if (rtt < 150) activeBars = 3;
        else if (rtt < 300) activeBars = 2;
      }

      const barsDivs = elSignalBars.children;
      for (let i = 0; i < barsDivs.length; i++) {
        const bar = barsDivs[i] as HTMLElement;
        if (i < activeBars) {
          bar.style.backgroundColor = "#00e676"; // vibrant green active bars
        } else {
          bar.style.backgroundColor = "rgba(255, 255, 255, 0.2)"; // dimmed background bars
        }
      }
    }

    // Broadcast movement ticks at 20 Hz (50 ms interval) when moving
    if (world.isPlayerActive() && currentTime - lastTickSent >= 50) {
      const localPos = world.getPlayer().getPosition();
      const dir = inputManager.getMoveDirection();
      // #63: broadcast the seated pose over the existing tick lane — bit1 = seated,
      // and the otherwise-unused yaw field carries the seat facing so peers render
      // 'sit_chair' at the right orientation instead of an idle stand at the chair.
      // 🛏️ bunk berths ride two more reserved flag bits (byte layout unchanged —
      // old clients ignore them and degrade to a floor-level sit): bit2 = lying
      // ('sleep' pose), bit3 = elevated (top bunk ⇒ BUNK_TOP_Y on the far side).
      // 🏊 Lido pool rides two more (same graceful degradation — a swimmer
      // degrades to a sit-in-pool at y 0, a diver to a ~1 s walk-across-water):
      // bit4 = swimming ('swim' pose at POOL_SWIM_Y), bit5 = diving (peers
      // replay the parabolic arc locally; yaw carries the arc heading).
      const seated = world.getPlayer().isSeated();
      const lying = world.getPlayer().isLying();
      const elevated = world.getPlayer().getSeatedY() > 0.8;
      const swimming = world.getPlayer().isSwimming();
      const diving = world.getPlayer().isDiving();
      const tickData = {
        flags:
          (dir.x !== 0 || dir.z !== 0 ? 1 : 0) |
          (seated ? 2 : 0) |
          (lying ? 4 : 0) |
          (elevated ? 8 : 0) |
          (swimming ? 16 : 0) |
          (diving ? 32 : 0),
        x: localPos.x,
        z: localPos.z,
        // 🧭 Standing, yaw carries the facing so a turn in place (Q / E)
        // shows to peers; walking peers still take their facing from motion.
        yaw: seated
          ? world.getPlayer().getSeatedFacing()
          : diving
            ? world.getPlayer().getDiveFacing()
            : encodeStandingYaw(world.getPlayer().getFacing()),
        seq: localSeq++,
      };

      const walk = ownWalk();
      const packed = packTick(walk ? walkTick(walk, tickData.seq) : tickData);
      networkProvider.sendTick(packed);
      // 🪑 The counter a peer will see — breaks a seat clash (seatOccupancy).
      world.noteSentTickSeq(tickData.seq);
      lastTickSent = currentTime;
    }
  } else {
    updateDebugHUD("net-uptime", "--");
    updateDebugHUD("net-endpoint", "--");
    updateDebugHUD("rtt", "--");
    updateDebugHUD("loss", "--");
    updateDebugHUD("net-peers-seen", "--");
    updateDebugHUD("net-ticks-recv", "--");
    updateDebugHUD("net-ping-pong", "--");
    updateDebugHUD("net-datagrams", "--");

    const keyRow = document.getElementById("net-iroh-key");
    if (keyRow) {
      keyRow.textContent = "--";
    }

    // Offline / No Signal fallback representation
    if (elProvider) {
      elProvider.textContent = "NO SIGNAL";
    }

    if (elSignalBars) {
      const barsDivs = elSignalBars.children;
      for (let i = 0; i < barsDivs.length; i++) {
        const bar = barsDivs[i] as HTMLElement;
        bar.style.backgroundColor = "rgba(255, 255, 255, 0.15)"; // all bars faded on offline
      }
    }
  }

  // Render — camera stays locked except for the rig's 45° view detents. In
  // space the far pass draws the planet and distant traffic behind the
  // station (farOrbitView.ts); elsewhere this is one plain render.
  // 🚪🔒 While the airlock is sealed only the closed vestibule is drawn: the
  // room is being swapped behind it.
  const airlock = world.getAirlockScene();
  // 🎬 The arrival may change the camera this frame: draw the live one.
  const drawCamera = arrivalThisFrame ? window.gameRenderer.camera : camera;
  // 🔦 At the ore cutter the picture is its drone's, out among the rocks, 👩‍🚀 and outside the airlock the player's own.
  const cutter = cutterShot();
  if (airlock) renderer.render(airlock, drawCamera);
  else if (cutter) cutter.draw(renderer, scene);
  else renderWithFarPass(renderer, scene, drawCamera);
  if (arrivalThisFrame) arrival?.drawOver(renderer);
  // 📷 #319: a shot reads the frame just drawn, before the browser shows it
  // (the drawing buffer isn't kept).
  if (shotPending()) servePendingShot(renderer.domElement);
}

/**
 * Export debug HUD updater for other modules
 */
export { updateDebugHUD };

// Start the game
init().catch(console.error);
