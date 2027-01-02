/**
 * 🗂️ Furniture drive-handle registration — the ONE list of handle kinds a
 * furniture mesh can carry on `userData`, and the sink World files each into.
 *
 * Two paths register a furniture item's group into World:
 *  - `World.registerFurnitureGroup` — the lobby build and the E4 reconcile
 *    (a synced item landing at runtime), and
 *  - devMenu's `registerSpawnedGroup` — the DEV-menu runtime spawn, which
 *    reaches into World's private collections on purpose.
 * Each used to carry its own copy of this list, and the copies drifted:
 * devMenu never filed `slotMachineVisual`, so a DEV-spawned slot machine had
 * no reel drive (#117). Both paths now call `registerFurnitureHandles`, so a
 * new handle kind cannot land in one path only — add the `userData` key to
 * the function below and its sink to `FurnitureHandleSinks`; `tsc` then fails
 * wherever a sink is missing (World's `furnitureHandleSinks()` literal), and
 * `furnitureHandles.test.ts` fails if either path grows a private copy again.
 *
 * Scope: filing only. The mesh list, reveal/opacity and light fades stay with
 * the callers — the two paths differ there by design (the lobby build rides
 * the morph fade-in; a runtime spawn reveals immediately).
 *
 * Lifecycle: registration is two-path, removal is one-path —
 * `World.removeFurnitureVisuals` must delete from EVERY sink below, or a
 * removed item leaves a live driven handle (#45 F1). A kind added here
 * without its inverse delete there is a leak; the test pins that mirror too.
 */
import type * as THREE from 'three';
import type {
  WallScreenHandle,
  TrunkLidHandle,
  GameTableTopHandle,
  CloneVatHandle,
  FaucetDishHandle,
  SlotMachineVisualHandle,
  CoinPusherVisualHandle,
  ArcadeCabinetVisualHandle,
  PropAnimHandle,
  AirHockeyVisualHandle,
  TvScreenHandle,
  ArcadeScreenHandle,
  AlligatorsVisualHandle,
} from './devices';
import type { CasinoTableVisualHandle } from './casinoTable3d';
import type { MapHologramHandle } from './mapHologram';
import type { ChalkboardHandle } from './chalkboardBuild';
import type { CrtDeskHandle } from './crtDeskBuild';
import { tankId } from './vatSpots';

/**
 * The per-item drive collections World owns, seen as the sinks the handle
 * list files into. World's fields are private, so World cannot satisfy this
 * interface structurally; `World.furnitureHandleSinks()` hands out the live
 * collections (not copies) under these names. Filing into the result IS
 * filing into World.
 */
export interface FurnitureHandleSinks {
  /** Live wall-computer screens, keyed by item id (M1 — driven at ~1 Hz). */
  wallScreens: Map<string, WallScreenHandle>;
  /** Holo-ring spinners (M4 map table) — one entry PER MESH tagged
   *  `userData.holoSpin` (a table may carry several rings), not per item. */
  holoSpinners: Array<{ mesh: THREE.Mesh; speed: number }>;
  /** 🔮 Map-table holograms (#251), keyed by item id — driven every frame. */
  mapHolograms: Map<string, MapHologramHandle>;
  /** Animated trunk lids, keyed by item id (TR2 — driven every frame). */
  trunkLids: Map<string, TrunkLidHandle>;
  /** Flippable game-table tops, keyed by item id (#45 — driven every frame). */
  gameTableTops: Map<string, GameTableTopHandle>;
  /** 🧬 Clone-vat tanks, keyed by item id (driven every frame like the lids). */
  cloneVats: Map<string, CloneVatHandle>;
  /** 🎰 Slot-machine cabinet visuals (reels/lamps), keyed by item id. */
  slotMachineVisuals: Map<string, SlotMachineVisualHandle>;
  /** 🪙 Coin-pusher cabinet visuals (pusher sweep, chips, hole lamps), keyed by item id. */
  coinPusherVisuals: Map<string, CoinPusherVisualHandle>;
  /** 🕹️ Arcade-cabinet screens, keyed by item id — handed to the cabinet's
   *  focus UI (arcadeNesCabinet.ts), which paints the menu and the game. */
  arcadeCabinetVisuals: Map<string, ArcadeCabinetVisualHandle>;
  /** 💃 Dance-floor light waves, keyed by item id (driven every frame). */
  propAnims: Map<string, PropAnimHandle>;
  /** 🏒 Air-hockey table visuals (mallets/puck/scoreboard), keyed by item id.
   *  Both registration paths read the filed handle back and hand it, with the
   *  item's pose, to the session layer (airHockeySession.ts), which drives it. */
  airHockeyVisuals: Map<string, AirHockeyVisualHandle>;
  /** 📺 Smart-TV screens, keyed by item id (#186 — redrawn at ~2 Hz from the room record). */
  tvScreens: Map<string, TvScreenHandle>;
  /** 🕹 Arcade cabinet screens, keyed by item id (#193 — the attract card, "P1 · name"). */
  arcadeScreens: Map<string, ArcadeScreenHandle>;
  /** 🐊 Insatiable-alligators table visuals (#185), keyed by item id — handed
   *  on with the item's pose to alligatorsSession.ts, as air hockey's are. */
  alligatorsVisuals: Map<string, AlligatorsVisualHandle>;
  /** 🎲🎡 #226: craps / roulette table pieces (felt, chips, dice, wheel),
   *  keyed by item id — driven every frame by casinoTableSession.ts. */
  casinoTableVisuals: Map<string, CasinoTableVisualHandle>;
  /** ⛓️🥣 Faucet dish fixtures (jar level + the mojo in the dish), keyed by item id — driven at ~1 Hz. */
  faucetDishes: Map<string, FaucetDishHandle>;
  /** 🖍 Chalkboards, keyed by item id — driven every frame (the board's
   *  timers and face), and handed to the focused board's session. */
  chalkboards: Map<string, ChalkboardHandle>;
  /** 🖥 Retro computer desks, keyed by item id — driven every frame (the
   *  tube's picture and the dock), and handed to the focused desk's UI. */
  crtDesks: Map<string, CrtDeskHandle>;
}

/**
 * File every drive handle `mesh.userData` carries into its sink under
 * `itemId`. Called for each Mesh of a freshly built item group (the callers
 * traverse and narrow to `THREE.Mesh` — a spinner entry stores the Mesh).
 *
 * The checks mirror how the builders stow handles (furniture.ts): handle
 * objects file by truthiness; `holoSpin` is a bare number (the spin speed), so
 * it files by type — a 0-speed ring is still a registered ring. Per-item maps
 * take the last carrier mesh seen (Map.set); the builders stow one carrier
 * per kind per item, so in practice there is exactly one.
 */
export function registerFurnitureHandles(
  sinks: FurnitureHandleSinks,
  itemId: string,
  mesh: THREE.Mesh,
): void {
  const d = mesh.userData;
  if (d.wallScreen) sinks.wallScreens.set(itemId, d.wallScreen as WallScreenHandle);
  if (typeof d.holoSpin === 'number') sinks.holoSpinners.push({ mesh, speed: d.holoSpin });
  if (d.mapHologram) sinks.mapHolograms.set(itemId, d.mapHologram as MapHologramHandle);
  if (d.trunkLid) sinks.trunkLids.set(itemId, d.trunkLid as TrunkLidHandle);
  if (d.gameTableTop) sinks.gameTableTops.set(itemId, d.gameTableTop as GameTableTopHandle);
  if (d.cloneVat) sinks.cloneVats.set(tankId(itemId, d.vatTank as number | undefined), d.cloneVat as CloneVatHandle); // 🧬 a quad vat has four
  if (d.slotMachineVisual) {
    sinks.slotMachineVisuals.set(itemId, d.slotMachineVisual as SlotMachineVisualHandle);
  }
  if (d.coinPusherVisual) {
    sinks.coinPusherVisuals.set(itemId, d.coinPusherVisual as CoinPusherVisualHandle);
  }
  if (d.arcadeCabinet) {
    sinks.arcadeCabinetVisuals.set(itemId, d.arcadeCabinet as ArcadeCabinetVisualHandle);
  }
  if (d.propAnim) sinks.propAnims.set(itemId, d.propAnim as PropAnimHandle);
  if (d.airHockey) sinks.airHockeyVisuals.set(itemId, d.airHockey as AirHockeyVisualHandle);
  if (d.tvScreen) sinks.tvScreens.set(itemId, d.tvScreen as TvScreenHandle);
  if (d.arcadeScreen) sinks.arcadeScreens.set(itemId, d.arcadeScreen as ArcadeScreenHandle);
  if (d.alligators) sinks.alligatorsVisuals.set(itemId, d.alligators as AlligatorsVisualHandle);
  if (d.casinoTable) sinks.casinoTableVisuals.set(itemId, d.casinoTable as CasinoTableVisualHandle);
  if (d.faucetDish) sinks.faucetDishes.set(itemId, d.faucetDish as FaucetDishHandle);
  if (d.chalkboard) sinks.chalkboards.set(itemId, d.chalkboard as ChalkboardHandle);
  if (d.crtDesk) sinks.crtDesks.set(itemId, d.crtDesk as CrtDeskHandle);
}
