/**
 * 🤖 PoolWaiter — drink-service robot (here: the LOBBY's roaming waiter).
 *
 * A humanoid waiter android — synthetic face and torso, medium-brown hair,
 * white headset, red service outfit, and white-plated mechanical limbs —
 * patrols a fixed ping-pong route through the lobby aisles, carrying a wooden
 * tray of cocktails. When the fox walks up FACING it (close, heading roughly
 * at the bot), the bot stops, turns to the fox, and one drink flies from the
 * tray into the fox's paw, is sipped over five seconds, and drunk (shrinks
 * away). Drinks refill on a timer and a cooldown prevents back-to-back grabs.
 *
 * Purely LOCAL ambience (like the room's other decor pieces) — not networked:
 * every client simulates its own waiter, and only the local fox is served.
 * (Same bot as the pool room's waiter on the pool branch — the patrol route
 * is a constructor parameter so each room hands it its own floor plan.)
 */
import * as THREE from "three";
import type { Player } from "./player";
import {
  CELL_SIZE, findPath, worldToCol, worldToRow, colToWorld, rowToWorld, nearestReachableCell, walkableGridRevision,
  walkable, robotClear, nearestReachableOnGrid, nearestReachableMatching, stepOffFurniture,
  reachableCells, GRID_SIZE, robotFits, insideObstacle,
} from "./pathfinding";
import { backOffStep, occupied, segmentFree, steerStep, type XZ } from "./robotSpace";
import type { WorkoutPose } from "./voxelCharacter";
import { JackView } from "./jackView";
import { buildMinerGear, type MinerGear } from "./minerGear";
import { oreTotal, type OreCount } from "./ore";
import type { RobotRoutine, RobotStep } from "./robotDoc";
import type { Berth, Holds, LineRobot, XYZ } from "./dockLine";
import { FOREARM, HANGING, UPPER_ARM, bendTo, type ArmBend } from "./robotReach";
import { FURNITURE, type FurnitureItem } from "./furniture";
import { readSpeaker } from "./partyDoc";
import { isSpeakerPlaying, speakerBeat } from "./partyAudio";

const WALK_SPEED = 1.15; // leisurely service pace (fox walks 2.8)
const LOAD_SPEED = 2.2; // 📦 a loader robot's: there and back in the time that a crate takes
const TURN_RATE = 9; // exponential turn smoothing factor
/** Whole-bot scale: native build is 1.8 tall; ×1.4 ≈ 2.5 = 75% of the fox's
 *  measured 3.33 bbox height. The tray + drinks ride the same scale. */
const ROBOT_SCALE = 1.4;
/** 🦵 Hip pivot height — squats drop the hips (and torso) by the thigh-fold
 *  shortening so the feet stay planted while the knees bend. */
const HIP_Y = 0.98;
const SHOULDER_AT = { x: 0.27, y: 1.6 } as const;
/** 🗨️ World-space anchor for the bot's overhead lines — just above the
 *  scaled hair and headset (≈2.9), co-owned with the geometry so a rebuild
 *  that changes the bot's height updates the bubbles with it. */
export const ROBOT_BUBBLE_Y = 3.3;
const SERVE_RANGE = 1.6; // fox this close AND facing the bot → serve
const FACING_DOT = 0.55; // min cos(angle fox-heading → bot) to count as 迎面
const ABORT_RANGE = 3.0; // fox wandered off before the sip → finish quietly
const OFFER_TIME = 0.5; // bot stops and turns to the fox
const FLY_TIME = 0.6; // drink arcs tray → the fox's paw
const SIP_TIME = 5.0; // held in the paw, sipped over five seconds
const SIP_CYCLES = 3; // paw-to-muzzle raises across the sip
const GULP_TIME = 0.3; // drink shrinks away (drunk!)
const SERVE_COOLDOWN = 6; // s before the next drink can be grabbed
const BACK_OFF_SPEED = 0.7; // 🤖↔🦊 step-back pace to the serve standoff
const BLOCKED_TURN_SECS = 2; // 🤖↔🦊 patrol held up this long → turn back
/** 🧭 Last straight hop allowed off the planned route onto a goal that isn't
 *  clear floor itself (a dock, a croupier post or a stand beside a table). */
const FINAL_HOP = 0.8;
/** 🔌 A robot this near to its place in line walks straight onto it. */
const STRAIGHT_IN = 1.6;
const REACH_SECS = 0.6; // 🔌 a hand goes up to the bar, or onto a shoulder
/** 🔌 Its light strips: cyan, and green while it charges. */
const LIT = new THREE.Color(0x35e6ff);
const CHARGING = new THREE.Color(0x2fe6a0);
/** 🧭 Longest walk over cramped floor (cells beside furniture) allowed at the
 *  end of a route onto a post. Further than this and the post counts as out
 *  of reach: the robot waits on the nearest clear floor instead of edging
 *  down a narrow aisle. */
const APPROACH_MAX = 2.5;
const DOCK_AFTER_SECS = 12; // 🔌 idle this long with no fox near → return to dock
const DOCK_WAKE_RANGE = 4.5; // 🔌 a fox this close wakes the bot off the dock
const REFILL_TIME = 14; // s until an emptied tray slot is restocked
const SMALLTALK_RANGE = 3.2; // 🗨️ #77: fox newly this close → one greeting line
const SMALLTALK_COOLDOWN_SECS = 45; // per bot — greet, don't pester
// (The glass is anchored to the fox's actual PAW via getPawWorldPos — the
//  rig's drink-hold arm pose decides where waist/muzzle land, so no fixed
//  hand/mouth heights are needed here.)
const DRINK_ARC_LIFT = 0.35; // parabola apex above the fly chord

/**
 * 🛋️ LOBBY patrol route (world coords, ping-pong). Hand-authored through the
 * open aisles of the default floor plan: the x ±2.6 corridors either side of
 * the central sofa/coffee-table cluster, joined by the south promenade in
 * front of the wall computer (clear of the SE bar corner and the crowded
 * north band with the map table / bunk / clone vat).
 */
export const LOBBY_PATROL: Array<[number, number]> = [
  [-2.6, -2.8],
  [2.6, -2.8],
  [2.6, 2.3],
  [2.2, 4.3], // south promenade — clear of the relocated armchairs (z 5.15)
  [-2.4, 4.3],
];

/**
 * 🏝️ POOL-ROOM patrol route (world coords, ping-pong). Hand-authored on the
 * open deck: south promenade in front of the loungers → east lane INSIDE the
 * parasol café sets (poles at x 4.6) → north deck, passing in FRONT of the
 * dive tower (base at 0, -4.35). The west edge is the infinity drop — no
 * corridor there.
 */
export const POOL_PATROL: Array<[number, number]> = [
  [-4.2, 3.9],
  [1.2, 4.05],
  [3.7, 3.8],
  [3.95, 2.6],
  [3.95, -2.6],
  [3.3, -3.95],
  [1.2, -3.5],
  [-1.2, -3.5],
  [-3.2, -3.9],
  [-4.6, -3.9],
];

/** 🎰 CASINO patrol route (world coords, ping-pong). The central floor is
 * occupied by two dense table columns, so service stays in the open east
 * aisle and turns along the north/south promenades without clipping booths. */
export const CASINO_PATROL: Array<[number, number]> = [
  [3.25, -4.2],
  [3.4, -2.2],
  [3.4, 0],
  [3.4, 2.2],
  [3.25, 4.15],
];

/** 🗨️ #77 small talk — one line, edge-triggered, when a fox first steps into
 *  SMALLTALK_RANGE (per-bot cooldown). Spoken through the sayHandler, so it
 *  rides the same bubble + speaker-voice pipeline as scripted 'say' lines.
 *  Pool picked by what the bot is doing; croupier/custom/parked bots never
 *  small-talk (their paths return before the patrol/dock tail). */
const SMALLTALK_PATROL: readonly string[] = [
  "Welcome aboard, traveler!",
  "Lovely orbit tonight, isn't it?",
  "Care for a drink? Just wave me down.",
  "The wheel's been lucky today. Feeling bold?",
  "Enjoy your stay on Furlong Station!",
];
const SMALLTALK_CHARGING: readonly string[] = [
  "Recharging… back on duty in a jiffy.",
  "Low on volts, high on spirits.",
  "Just topping up my cells — don't mind me.",
];
/** 🏋️ #77 coach routine — the demo class the bot loops: announce a move,
 *  demonstrate its reps, rest, next move. `repSecs` paces ONE full rep; every
 *  rep's pose derives from a half-sine so it starts and ends at neutral. */
const COACH_MOVES = [
  { name: 'squat', call: 'Squats — follow me! Eight reps!', reps: 8, repSecs: 2.0 },
  { name: 'jack', call: 'Jumping jacks! Arms up — eight!', reps: 8, repSecs: 0.9 },
  { name: 'lunge', call: 'Lunges — alternate legs, nice and low!', reps: 8, repSecs: 1.8 },
] as const;
/** Rep count words, spoken as each rep begins ("One!" … "Eight!"). */
const COUNT_WORDS: readonly string[] = [
  'One!', 'Two!', 'Three!', 'Four!', 'Five!', 'Six!', 'Seven!', 'Eight!',
];
/** Squat/lunge pacing: ease DOWN (40%), HOLD at the bottom (25%), ease back
 *  UP (35%) — the hold is what makes the rep read as a real squat instead of
 *  a bounce. Jumping jacks keep a plain half-sine (they ARE a bounce). */
function holdCurve(t: number): number {
  if (t < 0.4) return Math.sin((t / 0.4) * (Math.PI / 2));
  if (t > 0.65) return Math.sin(((1 - t) / 0.35) * (Math.PI / 2));
  return 1;
}
/** THE per-move rep curve — one source for the robot's demo and the fox's
 *  mirror, so the two rigs can't fall out of step. */
function curveFor(name: (typeof COACH_MOVES)[number]['name'], t: number): number {
  return name === 'jack' ? Math.sin(Math.PI * t) : holdCurve(t);
}
const COACH_ANNOUNCE_SECS = 1.6; // beat between the call and the first rep
const COACH_REST_SECS = 4;
const COACH_REST_LINES: readonly string[] = [
  'And done — shake it out!',
  'Great set! Breathe…',
  'Nice form! Quick breather.',
];
/** 🎉 Party dancer routine (owner request 2026-09-25): a birthday
 *  celebration dance on the dance floor, run while the party speaker plays.
 *  Four moves loop in time with the music — step-touch, hands-up wave, a full
 *  spin, and a punch-the-air cheer with a shouted line. Every move's pose is
 *  a half-sine per beat, so it starts and ends at neutral and the joins are
 *  clean. Off the music the dancer waits on the floor and asks for a song. */
/** Fallback tempo when no speaker reports a beat (the doc switch is on but
 *  this client's voice is between rounds) — otherwise the dancer keeps time
 *  to the speaker's playback (partyAudio speakerBeat). */
const DANCE_BPM = 100;
/** 👙 Bikini colours: the service red, and the dancer's black (owner request 2026-09-26). */
const BIKINI_RED = 0xe0243a;
const BIKINI_BLACK = 0x15151a;
const DANCE_STEPS: ReadonlyArray<{ move: 'groove' | 'hands' | 'turn' | 'cheer'; beats: number }> = [
  { move: 'groove', beats: 8 },
  { move: 'hands', beats: 8 },
  { move: 'groove', beats: 4 },
  { move: 'turn', beats: 4 },
  { move: 'cheer', beats: 8 },
];
const DANCE_CHEERS: readonly string[] = [
  'Happy birthday, Dorkmo!',
  'Make a wish!',
  'Everybody on the dance floor!',
  'Three cheers for the birthday fox!',
  'Cake soon — keep dancing!',
];
const DANCE_WAIT_LINES: readonly string[] = [
  "Start the music and I'll dance!",
  'The floor is ready — hit play on the speaker!',
];
const DANCE_WAIT_EVERY = 25; // seconds between asks while the music is off

/** Proximity invite (the coach's flavour of small talk). */
const COACH_INVITES: readonly string[] = [
  'Join me for a set?',
  'Workout time — follow along if you like!',
  'A fit clone is a happy clone. Care to try?',
];

/** 🍹 Spoken once as a serve begins (the OFFER turn-to-face) — the #77
 *  "stopping to ask if a person would like a drink" beat. One line per serve;
 *  SERVE_COOLDOWN already spaces repeat serves. */
const SERVE_LINES: readonly string[] = [
  "Care for a drink? Fresh off the tray!",
  "One cosmic cooler, just for you.",
  "You look thirsty — here you go!",
  "A refreshment for the distinguished guest.",
  "Compliments of the house — enjoy!",
];

/** Cocktail colours (glass body / garnish) — matches the reference tray. */
const DRINKS: Array<{ body: number; garnish: number }> = [
  { body: 0xd94a4a, garnish: 0x74c04e }, // strawberry red / lime
  { body: 0xf2d24e, garnish: 0xd94a4a }, // lemonade yellow / cherry
  { body: 0xe8833a, garnish: 0xf2d24e }, // sunset orange / lemon
  { body: 0x74c04e, garnish: 0xffffff }, // lime green / cream
];

/** 🔌 Where it charges, and which way it faces there. */
type DockTarget = Pick<Berth, "x" | "z" | "faceAngle"> & Partial<Berth>;

type ServePhase = "NONE" | "OFFER" | "FLY" | "SIP" | "GULP";

interface DrinkSlot {
  group: THREE.Group;
  /** Tray-local rest position (restored on refill). */
  home: THREE.Vector3;
  consumed: boolean;
  refillAt: number;
}

export class PoolWaiter implements LineRobot {
  public group = new THREE.Group();

  private scene: THREE.Scene;
  private legL!: THREE.Group;
  private legR!: THREE.Group;
  private body!: THREE.Group;
  private tray!: THREE.Group;
  /** 🏋️ Shoulder-pivoted arm groups (rotation zero = tray-carry pose). */
  private armL!: THREE.Group;
  private armR!: THREE.Group;
  /** 🔌 In each arm, by its side (right is +x): what reaches out over the pose
   *  that the routine gives the arm, and the elbow (reachOut). */
  private hands!: Record<"R" | "L", { side: 1 | -1; arm: THREE.Group; reach: THREE.Group; elbow: THREE.Group }>;
  private lights!: THREE.MeshStandardMaterial;
  /** 🦵 Knee-pivoted shin subgroups (inside legL/legR) — squat knee bend. */
  private shinL!: THREE.Group;
  private shinR!: THREE.Group;
  private drinks: DrinkSlot[] = [];

  private time = 0;
  private heading = 0;
  private patrolIndex = 0;
  private patrolDir: 1 | -1 = 1;

  private servePhase: ServePhase = "NONE";
  private serveTimer = 0;
  private serveDrink: DrinkSlot | null = null;
  /** Fox being served — its drink-hold arm pose is released on finish. */
  private servedPlayer: Player | null = null;
  /** Scratch vector for the paw-anchor lookup (no per-frame allocation). */
  private pawTmp = new THREE.Vector3();
  private flyFrom = new THREE.Vector3();
  /** World scale the drink inherits from the ×ROBOT_SCALE bot when handed to
   *  the scene — the GULP shrink starts from here, and it keeps the drink the
   *  same size in the fox's paw as it was on the tray. */
  private flyScale = 1;
  private cooldown = 0;

  /** Waypoint loop this bot walks (ping-pong) — per-room floor plan. */
  private patrol: Array<[number, number]>;

  /** 🔌 #77 Phase A: charging-dock target (world pos + facing), set per room by
   *  the world from a placed 'charging-dock' item; null ⇒ pure patrol (no dock
   *  behaviour). When idle past DOCK_AFTER_SECS with no fox near, the bot walks
   *  here and plays a charge pose until a fox approaches. */
  private dockTarget: DockTarget | null = null;
  /** 🔌 Its place in the line at its dock (dockLine.ts), which the world hands
   *  over every frame: what to have a hand on, whether that has power, and how
   *  many are in front. */
  private link: { holds: Holds | null; live: boolean; nth: number } = { holds: null, live: false, nth: 0 };
  private mayWake = true;
  private someoneBehind = false;
  /** On its way to its dock or at it, and standing at it as it should. */
  private docking = false;
  private inPlace = false;
  /** How far its hand is there, 0 to 1, which hand, and what it is on. */
  private reach = 0;
  private reachWith: "R" | "L" = "R";
  private reachTo = new THREE.Vector3();
  /** 🔌 Its dock itself, and its number among the robots there. */
  private home: { x: number; z: number; nth: number } | null = null;
  /** 👙 The bikini's one shared material: red on duty, black for the dancer. */
  private bikiniMat!: THREE.MeshStandardMaterial;
  /** 🎰🤖 #77 Phase B: the roulette wheel-head post (world pos + facing). When
   *  set (the room has a roulette table), the bot leaves patrol/dock, walks to
   *  the head of the wheel, and stands the table as the croupier. Overrides dock
   *  and serving — one bot per client, croupier duty first. */
  private croupierPost: { x: number; z: number; faceAngle: number } | null = null;
  /** 🎲 Whether the bot stood its croupier post on its last frame there
   *  (updateCroupierPost), and the seconds left of the stickman's toss its
   *  right arm swings (tossGesture). */
  private postArrived = false;
  private tossLeft = 0;
  private static readonly TOSS_SWING_S = 0.6;
  /** 🚀 Ship pilot routine (robot pilot routes, design §2a): where the robot
   *  captain stands now — the helm, or inside the berth door — or null for
   *  its charging dock. The WORLD works it out from the ship's shared
   *  timetable (shipPilot.pilotPost) and pushes it here; the walk itself is
   *  local to this game, like every robot's. */
  private pilotPost: { x: number; z: number; faceAngle: number } | null = null;
  /** 🏗️ Construction routine: where the robot works — inside the door to the
   *  module it builds or takes apart — or null for its charging dock. The
   *  WORLD hands it over while there is work (world.updateModuleBuilds). */
  private workPost: { x: number; z: number; faceAngle: number } | null = null;
  /** ⛏️ Mining routine: what the robot wears for it, from when it first does
   *  (the hat goes where its headband is), and whether its drone is out among
   *  the rocks. */
  private gear: MinerGear | null = null;
  private headband!: THREE.Mesh;
  private droneOut = false;
  /** 📦 Loader routine: where the robot fetches a crate, or brings it to, or null for its charging
   *  dock (world.updateLoaders); whether it is there; and its pallet jack, from when it first has
   *  one, with a crate on it or without. */
  private loadPost: { x: number; z: number; faceAngle: number } | null = null;
  private atLoadPost = false;
  private jack: JackView | null = null;
  private jackLoaded = false;
  private activity: "PATROL" | "DOCK" | "CROUPIER" = "PATROL";
  private idleTimer = 0;
  /** 🤖 #77C s3: owner-programmed routine (the dock's console writes it, synced).
   *  'serve' = patrol + serve + dock when idle (default); 'croupier' = only run a
   *  roulette table (else wait at the dock); 'idle' = just wait at the dock;
   *  'custom' = loop the owner-authored `script`. */
  private routine: RobotRoutine = "serve";
  /** 🤖 STOP/START: when true the bot parks on its dock (off), overriding the
   *  routine + croupier duty. Set from the dock console via the world. */
  private parked = false;
  /** 🤖 #77C s4: the custom step list (routine 'custom') + loop cursor/timer, and
   *  the world-provided handler that renders a 'say' bubble over the bot. */
  private script: RobotStep[] = [];
  private scriptIndex = 0;
  private scriptTimer = 0;
  private saidThisStep = false;
  /** 🍹🔇 The OFFER line landed (false ⇒ dropped by the quiet window; the
   *  exchange holds and retries until the bot has actually asked). */
  private offerSaid = false;
  /** Returns whether the line was actually delivered (the world drops lines
   *  during its room-entry quiet window) — droppers must not burn cooldowns. */
  private sayHandler: ((text: string, x: number, z: number) => boolean) | null = null;
  /** 🗨️ #77 small talk: greet once when a fox newly enters range, then hold off. */
  private smalltalkCooldown = 0;
  private foxWasNear = false;
  /** 🏋️ coach-routine state: which move, where in its announce/reps/rest
   *  cycle, and the once-per-phase say latch. */
  private coachMove = 0;
  private coachPhase: 'announce' | 'reps' | 'rest' = 'announce';
  private coachTimer = 0;
  private coachRep = 0;
  private coachSaid = false;
  /** 🎥 Camera-facing yaw while coaching (world-provided; null = dock facing). */
  private stageYaw: number | null = null;
  /** 🏋️ The class stage — open floor nearest room centre (lazy, per class). */
  private coachStage: { x: number; z: number } | null = null;
  /** 🎉 dance-routine state: the spot on the floor, beats into the current
   *  move, which move, whether its cheer went out, and the wait-line clock. */
  private danceSpot: { x: number; z: number } | null = null;
  /** What the cached spot was derived from (floor pose | dock pose). */
  private danceSpotKey = "";
  private danceStepIdx = 0;
  private danceStepBeat = 0;
  private danceCheerSaid = false;
  private danceWaitTimer = DANCE_WAIT_EVERY;
  /** Heading at the start of the turn phrase — the turn is a function of
   *  the phrase's progress, not of frame time. */
  private danceTurnFrom = 0;
  /** 🧭 #77C in-room nav: the A*-routed world-space waypoints toward the current
   *  walk goal (routes around furniture / through door openings instead of
   *  clipping straight through), and the goal they were computed for. */
  private path: Array<{ x: number; z: number }> = [];
  private pathGoalKey = "";
  /** 🧭 Where the planned route ends: the goal itself, or the nearest clear
   *  floor to it when the goal is under furniture (null ⇒ nowhere to go). */
  private routeEnd: { x: number; z: number } | null = null;
  /** 🧭 Set while a swerve has the robot off its planned cells. */
  private offRoute = false;
  /** 🤖↔🦊 Where every avatar in the room stands (local fox + peers), handed
   *  over by the world each frame — the robot never walks over them. */
  private avatars: readonly XZ[] = [];
  /** 🤖↔🦊 How long the current walk has been held up by someone in the way. */
  private blockedSecs = 0;

  constructor(
    scene: THREE.Scene,
    patrol: Array<[number, number]> = LOBBY_PATROL,
    spawnPos?: { x: number; z: number },
  ) {
    this.scene = scene;
    this.patrol = patrol;
    this.group.name = "pool-waiter";
    this.build();
    this.group.scale.setScalar(ROBOT_SCALE);
    // #77C: a dock robot spawns AT its dock; the ambient waiter starts on its
    // patrol route.
    const [sx, sz] = spawnPos ? [spawnPos.x, spawnPos.z] : this.patrol[0];
    this.group.position.set(sx, 0, sz);
    scene.add(this.group);
    this.docking = spawnPos !== undefined;
  }

  /** 🤖↔🦊 Avatar positions to keep clear of (the world refreshes them every
   *  frame before update; the robot only reads them). */
  public setAvatars(avatars: readonly XZ[]): void {
    this.avatars = avatars;
  }

  /** 🔌 The robots that stand in line at a dock, for one on its rounds. */
  public setInLine(spots: readonly XZ[]): void {
    this.inLine = spots;
  }
  private inLine: readonly XZ[] = [];

  /** Clear floor at (x,z) — a robot-clear cell, with the robot's whole body
   *  clear of furniture at that exact spot — where a swerve or step-back may
   *  go. */
  private static isFree(x: number, z: number): boolean {
    return robotClear[worldToRow(z)]?.[worldToCol(x)] === true && robotFits(x, z);
  }

  /** World-space footprint of the bot (x,z) — used to pick the nearest robot
   *  for a croupier post (#77C multi-robot). */
  public getPosition(): { x: number; z: number } {
    return { x: this.group.position.x, z: this.group.position.z };
  }

  // ── Voxel build (front = +z at rotation 0) ─────────────────────────────────

  private mat(
    color: number,
    rough = 0.7,
    metal = 0.25,
    emissive = 0x000000,
    emissiveIntensity = 0,
  ): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: rough,
      metalness: metal,
      emissive,
      emissiveIntensity,
    });
  }

  private box(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** 🏋️ Cylindrical limb segment (owner request: rounded, high-contrast limbs
   *  so the coach's exercise moves read clearly). Same contract as box(). */
  private tube(
    parent: THREE.Object3D,
    radius: number,
    height: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 12),
      mat,
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** Rounded part (shoulder caps, chest plates, the head). Same contract. */
  private ball(
    parent: THREE.Object3D,
    radius: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 10), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** Tapered segment (waist / hips / ribcage) — top and bottom radii differ. */
  private taper(
    parent: THREE.Object3D,
    rTop: number,
    rBottom: number,
    height: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBottom, height, 16),
      mat,
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private build(): void {
    // 💃 Android livery (owner reference: a humanoid android with a human
    // face and long medium-brown hair under white headphones, fully mechanical
    // white-plated limbs with dark joint segments, bare skin torso — dressed
    // in a red bikini). Same rig as before: hip-pivoted legs with knee shins,
    // shoulder-pivoted arms, one bobbing body group, the tray at the hands —
    // so every routine animates unchanged.
    const SKIN = this.mat(0xf0c2a2, 0.55, 0.05); // synthetic skin
    const PLATE = this.mat(0xf9fafc, 0.32, 0.2); // white limb plating (low metalness: no env map here)
    const MECH = this.mat(0x22262b, 0.55, 0.35); // dark joint mechanics
    const RED = this.mat(BIKINI_RED, 0.45, 0.1); // red bikini (black on a dancer — see setRoutine)
    this.bikiniMat = RED;
    const GLOW = this.mat(0x35e6ff, 0.4, 0.1, 0x35e6ff, 1.6); // cyan light strips
    this.lights = GLOW;
    const HAIR = this.mat(0x8a5a33, 0.6, 0.1); // long medium-brown hair
    const BROW = this.mat(0x5a381e, 0.7, 0.05); // brows a shade darker than the hair
    const EYE = this.mat(0xffffff, 0.3, 0.0);
    const IRIS = this.mat(0x3d8fe0, 0.3, 0.1, 0x1e5fb0, 0.35); // blue eyes
    const LIPS = this.mat(0xd9535e, 0.5, 0.05);
    const SOLE = this.mat(0x191c20, 0.6, 0.3); // boot soles
    const WOODY = this.mat(0x8a5a2e, 0.8, 0.05); // tray timber
    this.machine = new Set([PLATE, MECH, GLOW, SOLE]);

    // Legs — hip-pivoted groups so they can swing while walking. Mechanical:
    // white plated thigh + shin, dark hip / knee / ankle joints, white
    // sneaker-boot on a dark lit sole.
    for (const side of [-1, 1] as const) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.13, HIP_Y, 0);
      this.tube(leg, 0.075, 0.1, MECH, 0, -0.05, 0); // hip joint
      this.tube(leg, 0.066, 0.4, PLATE, 0, -0.29, 0); // thigh plate
      this.tube(leg, 0.052, 0.06, MECH, 0, -0.475, 0); // knee joint
      // 🦵 Shin subgroup pivoted at the KNEE so a squat bends like a human
      // leg — thigh folds forward, shin counter-rotates to stay upright.
      const shin = new THREE.Group();
      shin.position.set(0, -0.48, 0);
      leg.add(shin);
      this.tube(shin, 0.056, 0.3, PLATE, 0, -0.17, 0); // shin plate
      this.tube(shin, 0.045, 0.06, MECH, 0, -0.35, 0); // ankle joint
      this.box(shin, 0.15, 0.08, 0.27, PLATE, 0, -0.44, 0.05); // sneaker
      this.box(shin, 0.155, 0.03, 0.28, SOLE, 0, -0.49, 0.05); // sole
      this.box(shin, 0.16, 0.012, 0.012, GLOW, 0, -0.478, 0.197); // toe light
      this.group.add(leg);
      if (side < 0) {
        this.legL = leg;
        this.shinL = shin;
      } else {
        this.legR = leg;
        this.shinR = shin;
      }
    }

    // Body group (hips → bare waist → chest → head) — bobs as one while
    // walking. The bare torso is an HOURGLASS of tapered segments: hips flare
    // out under the bikini bottom, the waist pinches, the ribcage widens
    // again under the bust — with a soft 2×3 ab grid on the midriff.
    this.body = new THREE.Group();
    this.group.add(this.body);
    const ABS = this.mat(0xdfae8c, 0.6, 0.05); // ab shading (a shade under skin)
    this.box(this.body, 0.3, 0.12, 0.16, RED, 0, 1.06, 0.01); // bikini bottom
    for (const side of [-1, 1] as const) {
      this.ball(this.body, 0.08, SKIN, side * 0.15, 1.07, 0); // rounded hip
      this.ball(this.body, 0.088, RED, side * 0.072, 1.04, -0.065); // glute (under the bikini)
      this.ball(this.body, 0.05, SKIN, side * 0.085, 0.985, -0.06); // under-curve into the thigh
    }
    this.taper(this.body, 0.105, 0.165, 0.14, SKIN, 0, 1.19, 0); // hip flare
    this.taper(this.body, 0.14, 0.1, 0.2, SKIN, 0, 1.36, 0); // waist pinch
    this.taper(this.body, 0.15, 0.14, 0.12, SKIN, 0, 1.52, 0); // ribcage
    for (let row = 0; row < 3; row++) {
      const y = 1.4 - row * 0.065;
      const r = row === 0 ? 0.128 : row === 1 ? 0.112 : 0.108; // follow the pinch
      for (const side of [-1, 1] as const) {
        this.box(this.body, 0.048, 0.04, 0.02, ABS, side * 0.035, y, r); // ab pad
      }
    }
    this.box(this.body, 0.34, 0.035, 0.17, RED, 0, 1.56, -0.02); // bikini back strap
    for (const side of [-1, 1] as const) {
      this.ball(this.body, 0.085, RED, side * 0.088, 1.55, 0.075); // bikini cup
      this.ball(this.body, 0.06, MECH, side * 0.225, 1.62, 0); // shoulder joint
    }
    // A real neck: skin column on a dark mechanical collar, long enough to
    // show between the shoulders and the jaw.
    this.tube(this.body, 0.052, 0.03, MECH, 0, 1.6, 0); // collar
    this.tube(this.body, 0.046, 0.18, SKIN, 0, 1.7, 0); // neck
    // Shoulder-pivoted arms: white plated upper arm and forearm, dark elbow
    // joint and mechanical hand. Group rotation (0,0,0) is the tray-carry
    // pose (same pivot geometry as before, so the coach's raises still read).
    const buildArm = (side: 1 | -1) => {
      const arm = new THREE.Group();
      arm.position.set(side * SHOULDER_AT.x, SHOULDER_AT.y, 0);
      this.body.add(arm);
      const reach = new THREE.Group();
      arm.add(reach);
      const upper = this.tube(reach, 0.05, 0.3, PLATE, 0, -0.16, 0.1);
      upper.rotation.x = -0.55; // upper arm angled forward-down
      // 🔌 The elbow bends too, for a hand on the charger or a shoulder
      // (robotReach.ts has these lengths).
      const elbow = new THREE.Group();
      elbow.position.set(side * UPPER_ARM.x, UPPER_ARM.y, UPPER_ARM.z);
      reach.add(elbow);
      this.tube(elbow, 0.048, 0.05, MECH, 0, 0, 0).rotation.x = -1.35;
      const fore = this.tube(elbow, 0.052, 0.28, PLATE, side * -0.02, -0.03, 0.08);
      fore.rotation.x = -1.35; // forearm reaching level to the tray
      this.tube(elbow, 0.057, 0.02, GLOW, side * -0.02, -0.052, 0.178).rotation.x = -1.35; // wrist light
      this.tube(elbow, 0.04, 0.08, MECH, side * FOREARM.x, FOREARM.y, FOREARM.z); // hand
      return { side, arm, reach, elbow };
    };
    this.hands = { R: buildArm(1), L: buildArm(-1) };
    this.armR = this.hands.R.arm;
    this.armL = this.hands.L.arm;
    // Slim power pack low on the back (the hair falls over the upper back).
    this.box(this.body, 0.24, 0.2, 0.08, PLATE, 0, 1.32, -0.15);
    this.box(this.body, 0.02, 0.14, 0.012, GLOW, 0, 1.32, -0.195);
    // Head (lifted to sit on the neck): round skin face with eyes, brows,
    // a small nose and lips; long medium-brown hair (cap, a tapering fall down the
    // back, two front strands set beside — not over — the neck); white
    // headphones — ear cups on the sides, a band over the crown.
    this.ball(this.body, 0.15, SKIN, 0, 1.93, 0);
    this.ball(this.body, 0.158, HAIR, 0, 1.97, -0.03); // hair cap
    this.box(this.body, 0.3, 0.26, 0.1, HAIR, 0, 1.85, -0.14); // hair fall — upper
    this.box(this.body, 0.22, 0.28, 0.08, HAIR, 0, 1.59, -0.15); // hair fall — tapering ends
    for (const side of [-1, 1] as const) {
      this.box(this.body, 0.055, 0.3, 0.1, HAIR, side * 0.165, 1.8, -0.02); // front strands
      this.ball(this.body, 0.024, EYE, side * 0.058, 1.95, 0.128); // eye
      this.ball(this.body, 0.014, IRIS, side * 0.058, 1.95, 0.147); // iris
      this.box(this.body, 0.06, 0.012, 0.02, BROW, side * 0.058, 1.995, 0.14); // brow
      const cup = this.tube(this.body, 0.07, 0.05, PLATE, side * 0.165, 1.94, 0.01); // ear cup
      cup.rotation.z = Math.PI / 2;
    }
    this.box(this.body, 0.022, 0.05, 0.03, SKIN, 0, 1.905, 0.15); // nose
    this.headband = this.box(this.body, 0.35, 0.03, 0.03, PLATE, 0, 2.07, 0.12);
    this.box(this.body, 0.07, 0.024, 0.02, LIPS, 0, 1.86, 0.145); // lips

    // Tray held out front, with four cocktails.
    this.tray = new THREE.Group();
    this.tray.position.set(0, 1.22, 0.46);
    this.body.add(this.tray);
    this.box(this.tray, 0.6, 0.035, 0.38, WOODY, 0, 0, 0);
    this.box(this.tray, 0.6, 0.05, 0.03, WOODY, 0, 0.02, 0.185);
    this.box(this.tray, 0.6, 0.05, 0.03, WOODY, 0, 0.02, -0.185);
    const slots: Array<[number, number]> = [
      [-0.2, -0.08],
      [0.02, -0.08],
      [-0.09, 0.09],
      [0.16, 0.09],
    ];
    DRINKS.forEach((spec, i) => {
      const drink = new THREE.Group();
      drink.name = `waiter-drink-${i}`;
      const glass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.038, 0.16, 8),
        this.mat(spec.body, 0.35, 0.02),
      );
      glass.position.y = 0.1;
      glass.castShadow = true;
      drink.add(glass);
      const straw = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 0.14, 5),
        this.mat(0xf2f5f7, 0.8, 0),
      );
      straw.position.set(0.02, 0.22, 0);
      straw.rotation.z = -0.3;
      drink.add(straw);
      const garnish = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 7, 5),
        this.mat(spec.garnish, 0.7, 0.02),
      );
      garnish.position.set(-0.045, 0.185, 0);
      drink.add(garnish);
      const [dx, dz] = slots[i];
      drink.position.set(dx, 0.02, dz);
      this.tray.add(drink);
      this.drinks.push({
        group: drink,
        home: drink.position.clone(),
        consumed: false,
        refillAt: 0,
      });
    });
  }

  // ── Per-frame update ───────────────────────────────────────────────────────

  /** `player` is null while the local player is not active in the room. */
  update(dt: number, player: Player | null): void {
    this.docking = false;
    this.inPlace = false;
    this.act(dt, player);
    this.reachOut(dt);
  }

  private act(dt: number, player: Player | null): void {
    this.time += dt;
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.smalltalkCooldown > 0)
      this.smalltalkCooldown = Math.max(0, this.smalltalkCooldown - dt);
    this.refill();

    // One player↔bot distance per frame — shared by small talk and the
    // dock-wake check below (foxDistance is allocation-free).
    const foxDist = player ? this.foxDistance(player) : Infinity;
    this.maybeSmalltalk(foxDist);

    if (this.servePhase !== "NONE") {
      this.tray.visible = true; // 🍹 the tray only shows while serving drinks
      this.updateServe(dt, player);
      return;
    }

    // 🤖 STOP/START (owner request): a PARKED bot walks back to its dock and
    // stands on it, OFF — overriding routine + croupier duty. (A mid-serve above
    // finishes first, then the next frame parks.)
    if (this.parked) {
      this.tray.visible = false;
      this.activity = "DOCK";
      if (this.dockTarget) this.updateDock(dt);
      else this.idlePose();
      return;
    }

    // 🎰🤖 #77 Phase B: croupier duty takes priority. With a wheel-head post set
    // (the room has a roulette table), the bot walks to the head of the wheel and
    // stands the table — no patrol, no dock, no serving.
    if (this.croupierPost) {
      this.tray.visible = false; // a croupier carries no drink tray
      this.activity = "CROUPIER";
      this.updateCroupierPost(dt);
      return;
    }

    // 🚀 A 'pilot' robot (the Ship pilot routine) goes where the ship's
    // timetable puts its captain — the helm in flight and before a
    // departure, the berth door at a stop — and otherwise waits on its dock.
    // Never serves or croupiers (world's croupier eligibility skips it).
    if (this.routine === "pilot") {
      this.tray.visible = false;
      this.updatePilot(dt);
      return;
    }

    // 🏗️ A 'build' robot works at the door to the module it is building or
    // taking apart, and otherwise waits on its dock. Never serves or
    // croupiers.
    if (this.routine === "build") {
      this.tray.visible = false;
      this.updateWork(dt);
      return;
    }

    // ⛏️ A 'dig' robot stands on its dock and steers its drone from there.
    // Never serves or croupiers.
    if (this.routine === "dig") {
      this.tray.visible = false;
      this.updateDig(dt);
      return;
    }

    // 📦 A 'load' robot goes back and forth between the gate and the racks with its pallet jack
    // while a ferry is loaded, and otherwise waits on its dock. Never serves or croupiers.
    if (this.routine === "load") {
      this.tray.visible = false;
      this.updateLoad(dt);
      return;
    }

    // 🏋️ #77: a 'coach' robot runs its class — never serves or croupiers
    // (world's croupier eligibility skips it too).
    if (this.routine === "coach") {
      this.tray.visible = false;
      this.updateCoach(dt);
      return;
    }

    // 🎉 A 'dance' robot lives on the dance floor — never serves or croupiers.
    if (this.routine === "dance") {
      this.tray.visible = false;
      this.updateDance(dt);
      return;
    }

    // 🤖 #77C s4: a 'custom' robot runs its owner-authored step loop (walk / say /
    // wait) — never serves or croupiers.
    if (this.routine === "custom") {
      this.tray.visible = false;
      this.updateScript(dt);
      return;
    }

    // 🤖 #77C s3: OFF-DUTY per routine → wait at the dock. An 'idle' robot always
    // waits; a 'croupier' robot waits whenever it has no wheel to run. Only a
    // 'serve' robot falls through to the patrol/serve behaviour below.
    if (this.routine === "idle" || this.routine === "croupier") {
      this.tray.visible = false;
      this.activity = "DOCK";
      if (this.dockTarget) this.updateDock(dt);
      else this.idlePose();
      return;
    }

    // 🔌 #77 Phase A: idle→dock. A fox within range (or no dock at all) keeps
    // the bot awake on patrol/serve; otherwise idle accrues and, past the
    // threshold, the bot heads to its charging dock and holds a charge pose.
    // (🔌 Of several that share a dock, one at a time: dockLine.ts.)
    const foxNear = foxDist < DOCK_WAKE_RANGE;
    if (!this.mayWake && this.dockTarget) {
      this.idleTimer = 0;
      this.activity = "DOCK";
    } else if (foxNear || !this.dockTarget) {
      this.idleTimer = 0;
      this.activity = "PATROL";
    } else {
      this.idleTimer += dt;
      if (this.idleTimer > DOCK_AFTER_SECS) this.activity = "DOCK";
    }

    if (this.activity === "DOCK") {
      this.tray.visible = false; // docked/charging — tray stowed
      this.updateDock(dt);
    } else {
      this.tray.visible = true; // patrolling/serve-ready — tray out
      this.updatePatrol(dt);
      if (player) this.maybeBeginServe(player);
    }
  }

  /** 🗨️ #77: greet a fox the moment it steps into range — edge-triggered on
   *  the far→near transition (so standing beside the bot doesn't re-fire)
   *  with a per-bot cooldown. Runs every frame so `foxWasNear` tracks reality
   *  on every routine path; the speak itself is gated on an EXPLICIT idle
   *  predicate — only a 'serve' bot that isn't mid-serve, parked or standing
   *  a table makes small talk. */
  private maybeSmalltalk(foxDist: number): void {
    const near = foxDist < SMALLTALK_RANGE;
    const entered = near && !this.foxWasNear;
    this.foxWasNear = near;
    if (!entered || this.smalltalkCooldown > 0) return;
    if (
      this.servePhase !== "NONE" ||
      this.parked ||
      this.croupierPost ||
      (this.routine !== "serve" && this.routine !== "coach")
    ) {
      return;
    }
    // 🏋️ A coach's own call-outs outrank the invite (one bubble anchor per
    // bot — a same-frame pair would clobber each other): invite only during
    // REST, once the rest line has had ~1.5 s on screen; until then keep the
    // edge armed so the invite lands in that window.
    if (
      this.routine === "coach" &&
      !(this.coachPhase === "rest" && this.coachSaid && this.coachTimer >= 1.5)
    ) {
      this.foxWasNear = false;
      return;
    }
    // 🏋️ A coach invites you to the class; a server makes small talk.
    // 🔇 A line dropped by the room-entry quiet window burns nothing: re-arm
    // the edge so the greeting retries — it lands right as the window opens
    // (the "speak ~1 s after entering" behaviour, owner request).
    const delivered = this.sayRandom(
      this.routine === "coach"
        ? COACH_INVITES
        : this.activity === "DOCK"
          ? SMALLTALK_CHARGING
          : SMALLTALK_PATROL,
    );
    if (delivered) this.smalltalkCooldown = SMALLTALK_COOLDOWN_SECS;
    else this.foxWasNear = false;
  }

  /** One line through the world's bubble+voice seam. Returns whether it was
   *  actually delivered (false ⇒ the room-entry quiet window dropped it, and
   *  the caller should retry). With no seam wired at all there is nothing to
   *  wait for, so that counts as delivered — callers never stall on it. */
  private say(text: string): boolean {
    if (!this.sayHandler) return true;
    const p = this.group.position;
    return this.sayHandler(text, p.x, p.z);
  }

  /** One random line from `pool`. */
  private sayRandom(pool: readonly string[]): boolean {
    return this.say(pool[Math.floor(Math.random() * pool.length)]);
  }

  /** 🏋️ The coach's stage: the open floor nearest the ROOM CENTRE (owner
   *  request — the class happens mid-room, not beside the charger) that the
   *  bot can actually WALK to — a merely walkable centre can sit behind a
   *  furniture partition, and walkTo's straight-line fallback would clip
   *  through it to a stage nobody can join. No reachable cell ⇒ the class is
   *  held right where the bot stands. Computed once per class (reset when
   *  the routine changes) so a furniture edit mid-class doesn't teleport it. */
  private findCoachStage(): { x: number; z: number } {
    const here = { x: this.group.position.x, z: this.group.position.z };
    return nearestReachableCell(0, 0, 12, here) ?? here;
  }

  /** 🏋️ Walk to the stage (room centre), then loop the class: announce a
   *  move → demonstrate its reps → rest → next move. Call-outs ride the say
   *  seam, so they bubble AND speak. */
  private updateCoach(dt: number): void {
    if (!this.coachStage) this.coachStage = this.findCoachStage();
    if (!this.walkTo(dt, this.coachStage.x, this.coachStage.z, 0.15)) {
      this.resetExercisePose();
      return;
    }
    // 🎥 The class is staged for the SCREEN: face the camera when the world
    // provides the stage yaw (workout-video framing), else fall back to the
    // dock's room-facing.
    const face = this.stageYaw ?? this.awayFromDock();
    if (face !== undefined) this.turnToward(face, dt);

    const move = COACH_MOVES[this.coachMove];
    // 🔇 Every phase opens with a line — the call, the rep's count ("One!" …
    // "Eight!", owner request), the rest quip — and the class WAITS for it:
    // the phase clock only runs once the line is delivered. So neither the
    // entry quiet window nor an empty room can silently eat a step of the
    // announce → eight counted reps → rest sequence; the class simply holds
    // at its next line until someone is there to hear it.
    if (!this.coachSaid) {
      this.coachSaid =
        this.coachPhase === "announce"
          ? this.say(move.call)
          : this.coachPhase === "reps"
            ? this.say(COUNT_WORDS[Math.min(this.coachRep, COUNT_WORDS.length - 1)])
            : this.sayRandom(COACH_REST_LINES);
      if (!this.coachSaid) {
        this.idlePose();
        return;
      }
    }
    this.coachTimer += dt;
    switch (this.coachPhase) {
      case "announce":
        this.idlePose();
        if (this.coachTimer >= COACH_ANNOUNCE_SECS) this.setCoachPhase("reps");
        break;
      case "reps": {
        const t = Math.min(1, this.coachTimer / move.repSecs);
        this.animateMove(move.name, t); // animateMove eases t itself
        if (t >= 1) {
          this.coachRep += 1;
          this.coachTimer = 0;
          this.coachSaid = false; // re-arm the count for the next rep
          if (this.coachRep >= move.reps) this.setCoachPhase("rest");
        }
        break;
      }
      case "rest":
        this.idlePose();
        if (this.coachTimer >= COACH_REST_SECS) {
          this.coachMove = (this.coachMove + 1) % COACH_MOVES.length;
          this.setCoachPhase("announce");
        }
        break;
    }
  }

  /** 🎉 Is the party speaker playing — the shared switch on any speaker in the
   *  room, or this client's own entry round? */
  private musicOn(): boolean {
    return FURNITURE.some(
      (i) => i.kind === "party-speaker" && (readSpeaker(i.id).on || isSpeakerPlaying(i.id)),
    );
  }

  /** 🎉 Where to dance: ON the dance floor, at the reachable point of it
   *  nearest the bot's OWN dock (owner rulings 2026-09-26: on the floor, but
   *  by its own station — two dancers take the sides nearest their docks).
   *  Candidates are the clamped dock point and then the pad's inner cells,
   *  and only a cell INSIDE the pad counts — a reachable cell beside it is
   *  not the floor (Copilot review, PR #169); with none, the bot waits. No
   *  floor → the coach's stage. */
  /** The room's dance floors, nearest this bot's dock first (or the bot
   *  itself, dockless): with several sets in one room each dancer takes its
   *  own set's floor, not the first one in the list, and a floor it cannot
   *  reach is passed over for the next (Copilot review, PR #169). */
  private danceFloorsByDistance(): FurnitureItem[] {
    const from = this.home ?? this.dockTarget ?? { x: this.group.position.x, z: this.group.position.z };
    return FURNITURE.filter((i) => i.kind === "dance-floor")
      .map((i) => ({ i, d: Math.hypot(i.pos.x - from.x, i.pos.z - from.z) }))
      .sort((a, b) => a.d - b.d)
      .map((e) => e.i);
  }

  private findDanceSpot(): { x: number; z: number } | null {
    const here = { x: this.group.position.x, z: this.group.position.z };
    const floors = this.danceFloorsByDistance();
    if (floors.length === 0) return this.findCoachStage();
    const d = this.home ?? this.dockTarget;
    const nth = this.home?.nth ?? 0; // 🔌 those who share a dock each have a spot of their own
    const INSET = 1.5; // the pad is ±2 m; stay half a metre inside its edge
    const clamp = (v: number, c: number) => Math.max(c - INSET, Math.min(c + INSET, v));
    for (const floor of floors) {
      const onPad = (p: { x: number; z: number }) =>
        Math.abs(p.x - floor.pos.x) <= INSET + 0.26 && Math.abs(p.z - floor.pos.z) <= INSET + 0.26;
      const candidates: Array<{ x: number; z: number }> = [
        { x: d ? clamp(d.x, floor.pos.x) : floor.pos.x, z: d ? clamp(d.z, floor.pos.z) : floor.pos.z },
        { x: floor.pos.x, z: floor.pos.z },
      ];
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        candidates.push({ x: floor.pos.x + ox * 1.0, z: floor.pos.z + oz * 1.0 });
      }
      const spots: Array<{ x: number; z: number }> = [];
      for (const c of candidates) {
        const cell = nearestReachableCell(c.x, c.z, 1, here);
        if (!cell || !onPad(cell) || spots.some((s) => Math.hypot(s.x - cell.x, s.z - cell.z) < 0.9)) continue;
        spots.push(cell);
        if (spots.length > nth) return cell;
      }
      if (spots.length > 0) return spots[nth % spots.length];
    }
    return null;
  }

  /**
   * 🎉 Walk onto the floor (the side nearest the dock), then dance while the music plays. The dance is one
   * continuous GROOVE — knees flexing on every beat so the whole body rides
   * up and down, weight swaying side to side every two beats, arms swinging
   * loosely against the sway — with the phrase's feature (hands up, a slow
   * full turn, punching the air with a shouted line) blended in over its
   * first beat and out over its last. Nothing snaps to neutral between
   * beats (owner feedback 2026-09-26: the first cut looked like calisthenics).
   * Off the music, wait on the spot and ask for a song now and then.
   */
  private updateDance(dt: number): void {
    // The spot is cached, but re-derived whenever the floor or the dock it was
    // derived FROM moves or goes, or the walkable grid is rebaked (something
    // may now stand on the cell) — a furniture edit re-applies the same
    // routine without touching it (Copilot review, PR #169).
    // Every floor, in the order they are tried: a move of any of them, or of
    // the dock the order comes from, re-derives the spot.
    const floors = this.danceFloorsByDistance().map((f) => `${f.pos.x},${f.pos.z}`).join(";") || "-";
    const d = this.home ?? this.dockTarget;
    const key = `${floors}|${d ? `${d.x},${d.z},${this.home?.nth ?? 0}` : "-"}|${walkableGridRevision()}`;
    if (key !== this.danceSpotKey) {
      this.danceSpot = this.findDanceSpot();
      this.danceSpotKey = key;
    }
    if (!this.danceSpot) {
      // No reachable cell on the pad: wait where we are, off the music.
      this.resetExercisePose();
      this.idlePose();
      return;
    }
    if (!this.walkTo(dt, this.danceSpot.x, this.danceSpot.z, 0.15)) {
      this.resetExercisePose();
      return;
    }
    // Stopped short (the pad is out of reach on clear floor): wait there
    // rather than dance off the floor.
    if (
      Math.hypot(this.group.position.x - this.danceSpot.x, this.group.position.z - this.danceSpot.z) > 0.15
    ) {
      this.resetExercisePose();
      this.idlePose();
      return;
    }
    const face = this.stageYaw ?? this.awayFromDock() ?? 0;
    if (!this.musicOn()) {
      this.resetExercisePose();
      this.idlePose();
      this.turnToward(face, dt);
      this.danceStepIdx = 0;
      this.danceStepBeat = 0;
      this.danceCheerSaid = false;
      this.danceWaitTimer += dt;
      if (this.danceWaitTimer >= DANCE_WAIT_EVERY && this.sayRandom(DANCE_WAIT_LINES)) this.danceWaitTimer = 0;
      return;
    }
    this.danceWaitTimer = DANCE_WAIT_EVERY; // ask again the moment it stops
    // 🕺 Keep time to the MUSIC: the first speaker with a live beat sets the
    // phrase and the position in it, so the knees land on the recording's
    // beats and every client dancing to the same file is in step. With no
    // beat to read (between rounds), free-run at the fallback tempo.
    const live = FURNITURE.map((i) => (i.kind === "party-speaker" ? speakerBeat(i.id) : null)).find((b) => b !== null) ?? null;
    const total = DANCE_STEPS.reduce((n, st) => n + st.beats, 0);
    const prevIdx = this.danceStepIdx;
    if (live) {
      let rem = live.beat % total;
      let idx = 0;
      while (rem >= DANCE_STEPS[idx].beats) {
        rem -= DANCE_STEPS[idx].beats;
        idx = (idx + 1) % DANCE_STEPS.length;
      }
      this.danceStepIdx = idx;
      this.danceStepBeat = rem;
    } else {
      this.danceStepBeat += dt / (60 / DANCE_BPM);
      if (this.danceStepBeat >= DANCE_STEPS[this.danceStepIdx].beats) {
        this.danceStepBeat -= DANCE_STEPS[this.danceStepIdx].beats;
        this.danceStepIdx = (this.danceStepIdx + 1) % DANCE_STEPS.length;
      }
    }
    if (this.danceStepIdx !== prevIdx) {
      this.danceCheerSaid = false;
      this.danceTurnFrom = this.heading;
    }
    const step = DANCE_STEPS[this.danceStepIdx];
    const b = this.danceStepBeat;
    const TAU = Math.PI * 2;
    // The phrase's feature fades in over its first beat and out over its last.
    const edge = Math.max(0, Math.min(1, Math.min(b, step.beats - b)));
    const e = edge * edge * (3 - 2 * edge);

    // ── The groove, always on ──
    const bounce = 0.5 - 0.5 * Math.cos(TAU * b); // 0 on the beat, 1 between beats
    const sway = Math.sin(Math.PI * b); // ±1 across two beats: weight left, weight right
    const bend = 0.16 + 0.26 * bounce; // knees never lock
    const drop = 0.48 * (1 - Math.cos(bend));
    this.legL.rotation.x = -bend - 0.22 * Math.max(0, sway); // the unweighted foot lifts a little
    this.legR.rotation.x = -bend - 0.22 * Math.max(0, -sway);
    this.shinL.rotation.x = bend;
    this.shinR.rotation.x = bend;
    this.legL.position.y = HIP_Y - drop;
    this.legR.position.y = HIP_Y - drop;
    this.legL.rotation.z = -0.05;
    this.legR.rotation.z = 0.05;
    this.body.position.y = -drop;
    this.body.position.x = 0.035 * sway;
    this.body.rotation.z = 0.06 * sway;
    this.body.rotation.x = -0.03 * bounce;
    // Arms hang loose and swing against the sway, elbows a touch out.
    let armLX = 0.4 * sway - 0.15;
    let armRX = -0.4 * sway - 0.15;
    let armLZ = -0.18 - 0.08 * bounce;
    let armRZ = 0.18 + 0.08 * bounce;
    let yaw = face + 0.08 * sway; // the hips turn a touch with the weight

    switch (step.move) {
      case "hands": {
        // Hands up over the head, waving side to side with the sway.
        const wave = 0.35 * sway;
        armLZ += e * (-2.25 + wave - armLZ);
        armRZ += e * (2.25 + wave - armRZ);
        armLX += e * (0.1 - armLX);
        armRX += e * (0.1 - armRX);
        break;
      }
      case "turn": {
        // One smooth full turn across the phrase, as a function of where the
        // phrase IS (smoothstep: from rest, fastest mid-turn, back to rest) —
        // so it stays in step with the music however the frames fall.
        const pr = Math.min(1, b / step.beats);
        this.heading = this.danceTurnFrom + TAU * pr * pr * (3 - 2 * pr);
        yaw = this.heading;
        armLZ += e * (-0.7 - armLZ);
        armRZ += e * (0.7 - armRZ);
        break;
      }
      case "cheer": {
        // A fist in the air on the first and fifth beats, shouting the line
        // on the first; the other arm stays in the groove.
        if (!this.danceCheerSaid) this.danceCheerSaid = this.sayRandom(DANCE_CHEERS);
        const pulse = (at: number) => {
          const t = b - at;
          return t > 0 && t < 1.6 ? Math.sin((Math.PI * t) / 1.6) : 0;
        };
        const up = pulse(0) + pulse(4);
        const left = b < 4;
        if (left) armLX += up * (-2.6 - armLX);
        else armRX += up * (-2.6 - armRX);
        this.body.position.y += 0.05 * up;
        break;
      }
      case "groove":
      default:
        break;
    }
    this.armL.rotation.x = armLX;
    this.armR.rotation.x = armRX;
    this.armL.rotation.z = armLZ;
    this.armR.rotation.z = armRZ;
    if (step.move === "turn") this.group.rotation.y = this.heading;
    else this.turnToward(yaw, dt);
  }

  /** 🎉 Whether this bot is on stage for the camera — coaching or dancing —
   *  so the world feeds it the stage yaw. */
  public isPerforming(): boolean {
    return (this.routine === "coach" || this.routine === "dance") && !this.parked;
  }

  /** 🎥 Camera-facing yaw for the coach's class (set per frame by the world;
   *  null = face the dock's room direction). */
  public setStageYaw(yaw: number | null): void {
    this.stageYaw = yaw;
  }

  /** 🏋️ Whether this bot is running the coach routine (drives stage facing
   *  and the follow-the-coach slot in the world). */
  public isCoaching(): boolean {
    return this.routine === "coach" && !this.parked; // STOP ⇒ class is off
  }

  /** 🏋️ The fox follower's mirror of the CURRENT rep (#77 follow-the-coach)
   *  — non-null only mid-reps. Chibi-scaled amplitudes live HERE, beside
   *  animateMove's robot numbers, so retuning a move can't desync the two
   *  rigs. The world adds only follower policy (who mirrors, when). */
  public getFollowerPose(): WorkoutPose | null {
    if (this.routine !== "coach" || this.coachPhase !== "reps") return null;
    const move = COACH_MOVES[this.coachMove];
    const t = Math.min(1, this.coachTimer / move.repSecs);
    const k = curveFor(move.name, t);
    if (move.name === "squat") {
      // Deep sink + arms straight out; no torso lean — on the big-headed
      // chibi fox a lean reads as a bow, not a rep (owner feedback).
      return { dip: -0.18 * k, armLX: -1.4 * k, armRX: -1.4 * k, armZ: 0, legZ: 0 };
    }
    if (move.name === "jack") {
      return { dip: 0.05 * k, armLX: 0, armRX: 0, armZ: 2.1 * k, legZ: 0.3 * k };
    }
    // Lunge — same split/arm-drive pattern as the robot's rep.
    const frontIsL = this.coachRep % 2 === 0;
    return {
      dip: -0.14 * k,
      armZ: 0,
      legZ: 0,
      legLX: (frontIsL ? -0.85 : 0.55) * k,
      legRX: (frontIsL ? 0.55 : -0.85) * k,
      armLX: (frontIsL ? 0.45 : -0.9) * k,
      armRX: (frontIsL ? -0.9 : 0.45) * k,
    };
  }

  /** 🏋️ The class's line-up spots — one either side of the coach, spaced
   *  along the stage (perpendicular to the camera), formation owned by the
   *  class itself. Callers filter for walkability/pathing. */
  public getFollowerSlots(): Array<{ x: number; z: number }> {
    const yaw = this.stageYaw ?? 0;
    const p = this.group.position;
    return [1, -1].map((side) => ({
      x: p.x + Math.sin(yaw + side * (Math.PI / 2)) * 1.9,
      z: p.z + Math.cos(yaw + side * (Math.PI / 2)) * 1.9,
    }));
  }

  private setCoachPhase(phase: "announce" | "reps" | "rest"): void {
    this.coachPhase = phase;
    this.coachTimer = 0;
    this.coachSaid = false;
    if (phase === "reps") this.coachRep = 0;
    if (phase === "rest") this.resetExercisePose(); // once, on entry — not per frame
  }

  /** One rep of `move`, `t` ∈ [0,1] through it. Squat/lunge ride holdCurve
   *  (down–hold–up, like a real rep); jacks ride a bouncy half-sine. Every
   *  curve returns to 0, so each rep starts and ends at the neutral stance. */
  private animateMove(name: (typeof COACH_MOVES)[number]["name"], t: number): void {
    const k = curveFor(name, t); // THE curve — shared with getFollowerPose
    if (name === "squat") {
      // 🦵 A HUMAN squat: thighs fold forward, shins counter-rotate to stay
      // upright, and hips + torso drop by the thigh-fold shortening so the
      // feet stay planted. Arms come straight out for counterbalance.
      const bend = 1.05 * k; // thigh fold angle
      const drop = 0.48 * (1 - Math.cos(bend)); // fold shortening ⇒ hip drop
      this.legL.rotation.x = -bend;
      this.legR.rotation.x = -bend;
      this.shinL.rotation.x = bend;
      this.shinR.rotation.x = bend;
      this.legL.position.y = HIP_Y - drop;
      this.legR.position.y = HIP_Y - drop;
      this.body.position.y = -drop;
      this.armL.rotation.x = -1.4 * k;
      this.armR.rotation.x = -1.4 * k;
    } else if (name === "jack") {
      this.body.position.y = 0.08 * k; // the hop
      this.legL.rotation.z = -0.4 * k; // legs splay outward
      this.legR.rotation.z = 0.4 * k;
      this.armL.rotation.z = -2.4 * k; // arms sweep sideways overhead
      this.armR.rotation.z = 2.4 * k;
    } else {
      // lunge — alternate the leading leg each rep, held low at the bottom,
      // with a bent front knee and a runner's opposite-arm drive.
      const frontIsL = this.coachRep % 2 === 0;
      const front = frontIsL ? this.legL : this.legR;
      const back = frontIsL ? this.legR : this.legL;
      const frontShin = frontIsL ? this.shinL : this.shinR;
      front.rotation.x = -0.85 * k;
      frontShin.rotation.x = 0.55 * k; // 🦵 front knee bends into the step
      back.rotation.x = 0.55 * k;
      const driveArm = frontIsL ? this.armR : this.armL;
      const trailArm = frontIsL ? this.armL : this.armR;
      driveArm.rotation.x = -0.9 * k;
      trailArm.rotation.x = 0.45 * k;
      this.body.position.y = -0.18 * k;
    }
  }

  /** Clear every joint an exercise touches (walk/idle manage leg X). */
  private resetExercisePose(): void {
    this.armL.rotation.set(0, 0, 0);
    this.armR.rotation.set(0, 0, 0);
    this.legL.rotation.z = 0;
    this.legR.rotation.z = 0;
    this.shinL.rotation.x = 0;
    this.shinR.rotation.x = 0;
    this.legL.position.y = HIP_Y;
    this.legR.position.y = HIP_Y;
    this.body.position.y = 0;
    this.body.position.x = 0;
    this.body.rotation.x = 0;
    this.body.rotation.z = 0;
  }

  /** 🔌 Point the bot at a charging dock (world pos + facing). The world calls
   *  this after locating a 'charging-dock' item; a room without one stays on
   *  pure patrol. Passing null clears the dock and returns the bot to patrol. */
  public setDock(dock: DockTarget | null, someoneBehind = false): void {
    this.dockTarget = dock;
    this.someoneBehind = someoneBehind;
    if (!dock && this.activity === "DOCK") {
      this.activity = "PATROL";
      this.idleTimer = 0;
    }
  }

  /** 🔧 Stand there with nothing in its hands, turned this way, while it is put
   *  together (robotSite.ts): nothing else moves it as long as it isn't updated. */
  public standStill(faceAngle: number): void {
    this.group.rotation.y = this.heading = faceAngle;
    this.tray.visible = false;
  }

  /** 🔧 The plates, joints and lights of it: what is there before it has a face,
   *  hair and all else that goes over the machine. */
  private machine = new Set<THREE.Material>();
  public isMachine(part: THREE.Mesh): boolean {
    return this.machine.has(part.material as THREE.Material);
  }

  /** 🔌 Which dock it belongs to, and its number among the robots there. Those
   *  who share one set out on their rounds from different ends of the room. */
  public setHome(x: number, z: number, nth: number): void {
    if (!this.home) this.patrolIndex = (nth * 2) % this.patrol.length;
    this.home = { x, z, nth };
  }

  // ── 🔌 In line at the dock (dockLine.ts LineRobot) ─────────────────────────

  public isDocking(): boolean {
    return this.docking;
  }

  public isInPlace(): boolean {
    return this.inPlace;
  }

  public isHolding(): boolean {
    return this.reach > 0.95 && this.link.holds !== null;
  }

  public hasHopper(): boolean {
    return this.gear?.hopper.visible === true;
  }

  public serving(): "out" | "in" | null {
    if (this.routine !== "serve" || this.parked || this.croupierPost) return null;
    return this.docking ? "in" : "out";
  }

  /** Over its shoulders, or on the rim of the hopper that is behind them. */
  public shoulders(): Holds {
    const [y, z] = this.hasHopper() ? [1.8, -0.36] : [1.71, -0.02];
    const at = (side: number): XYZ => {
      const [x, up] = [side * (SHOULDER_AT.x - 0.02), y + this.body.position.y];
      const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
      const { x: px, z: pz } = this.group.position;
      return { x: px + (x * cos + z * sin) * ROBOT_SCALE, y: up * ROBOT_SCALE, z: pz + (z * cos - x * sin) * ROBOT_SCALE };
    };
    return [at(1), at(-1)];
  }

  public setLink(holds: Holds | null, live: boolean, nth: number): void {
    this.link = { holds, live, nth };
  }

  public setMayWake(may: boolean): void {
    this.mayWake = may;
  }

  private awayFromDock(): number | undefined {
    return this.dockTarget ? this.dockTarget.faceAngle + Math.PI : undefined;
  }

  /** `at` in the room, from the shoulder on this side, in the body's own measure. */
  private fromShoulder(at: XYZ, side: number): THREE.Vector3 {
    const { x, z } = this.group.position;
    const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
    const [dx, dz] = [(at.x - x) / ROBOT_SCALE, (at.z - z) / ROBOT_SCALE];
    return new THREE.Vector3(
      dx * cos - dz * sin - side * SHOULDER_AT.x,
      at.y / ROBOT_SCALE - this.body.position.y - SHOULDER_AT.y,
      dx * sin + dz * cos,
    );
  }

  /** 🔌 Have a hand on the charger's bar, or on the shoulder of the robot in
   *  front, while it stands in line, and the other down at its side. It goes over
   *  whatever the routine does with the arms, and leaves that as it is. */
  private reachOut(dt: number): void {
    const holds = this.inPlace ? this.link.holds : null;
    if (holds) {
      if (this.reach === 0) {
        // Whichever arm has the shorter way: round a corner that is not the same one.
        const ways = (["R", "L"] as const).flatMap((hand) =>
          holds.map((at) => ({ hand, far: this.fromShoulder(at, this.hands[hand].side).length() })));
        this.reachWith = ways.reduce((a, b) => (b.far < a.far - 0.01 ? b : a)).hand;
      }
      const { side } = this.hands[this.reachWith];
      const [a, b] = holds;
      const near = this.fromShoulder(a, side).lengthSq() <= this.fromShoulder(b, side).lengthSq() + 0.01 ? a : b;
      this.reachTo.set(near.x, near.y, near.z);
    }
    this.reach = THREE.MathUtils.clamp(this.reach + (holds ? dt : -dt) / REACH_SECS, 0, 1);
    const part = this.reach * this.reach * (3 - 2 * this.reach);

    const [with_, free] = this.reachWith === "R" ? [this.hands.R, this.hands.L] : [this.hands.L, this.hands.R];
    // ⛏️ The box that steers its drone goes over to the free hand.
    const control = this.gear?.control;
    if (control) control.position.set(0, 1.26, 0.44).lerp(new THREE.Vector3(free.side * 0.33, 1.2, 0.2), part);
    if (part === 0) {
      for (const { reach, elbow } of [with_, free]) {
        reach.quaternion.identity();
        elbow.rotation.x = 0;
      }
    } else {
      this.bend(with_, bendTo(this.fromShoulder(this.reachTo, with_.side), with_.side), part);
      this.bend(free, control?.visible ? bendTo(new THREE.Vector3(free.side * 0.03, -0.41, 0.16), free.side) : HANGING, part);
    }

    // Its lights are green while it charges, brighter as it passes down the line.
    const charges = this.link.live && this.isHolding();
    this.lights.emissive.copy(charges ? CHARGING : LIT);
    this.lights.color.copy(this.lights.emissive);
    this.lights.emissiveIntensity = charges ? 1.5 + 0.9 * Math.sin(performance.now() / 320 - this.link.nth * 1.1) : 1.6;
  }

  private bend({ arm, reach, elbow }: PoolWaiter["hands"]["R"], to: ArmBend, part: number): void {
    // What the routine has the shoulder turned by is taken off again.
    const turn = arm.quaternion.clone().invert().multiply(to.shoulder);
    reach.quaternion.identity().slerp(turn, part);
    elbow.rotation.x = to.elbow * part;
  }

  /** 🤖 #77C s3: set the owner-programmed routine (from the dock's console). */
  public setRoutine(routine: RobotRoutine): void {
    // 👙 The dancer wears black; every other routine keeps the red.
    this.bikiniMat.color.setHex(routine === "dance" ? BIKINI_BLACK : BIKINI_RED);
    this.bikiniMat.roughness = routine === "dance" ? 0.35 : 0.45;
    if (routine !== this.routine) {
      // 🏋️ Leaving coach mid-rep must not strand raised arms / splayed legs;
      // entering restarts the class from the first move's announce, with the
      // stage re-picked (furniture may have moved since the last class).
      this.resetExercisePose();
      this.setCoachPhase("announce");
      this.coachMove = 0;
      this.coachStage = null;
      this.danceSpot = null;
      this.danceSpotKey = ""; // with the spot — or coming back to 'dance' waits forever on a stale key
      this.danceStepIdx = 0;
      this.danceStepBeat = 0;
      this.danceCheerSaid = false;
    }
    this.routine = routine;
  }

  /** 🤖 STOP/START: park the bot on its dock (true) or release it to its routine
   *  (false). Parking heads it to the dock immediately. */
  public setParked(parked: boolean): void {
    if (parked && !this.parked) {
      this.activity = "DOCK";
      this.endTossSwing();
      // 🏋️ STOP can land mid-rep: clear the exercise joints so the bot doesn't
      // walk home with raised arms / splayed legs, and put the class back at
      // the first move's announce so START opens a fresh class.
      this.resetExercisePose();
      this.setCoachPhase("announce");
      this.coachMove = 0;
    }
    this.parked = parked;
  }

  /** 🤖 #77C s4: set the custom step list. Resets the loop only when the script
   *  actually changed, so a re-apply mid-loop doesn't restart it. */
  public setScript(steps: RobotStep[]): void {
    if (JSON.stringify(steps) === JSON.stringify(this.script)) return;
    this.script = steps;
    this.scriptIndex = 0;
    this.scriptTimer = 0;
    this.saidThisStep = false;
    this.path = [];
    this.pathGoalKey = "";
  }

  /** 🤖 #77C s4: the world provides the 'say' renderer (a bubble over the
   *  bot). It returns whether the line was delivered (false ⇒ quiet window). */
  public setSayHandler(fn: (text: string, x: number, z: number) => boolean): void {
    this.sayHandler = fn;
  }

  /** 🤖 #77C s4: advance the custom step loop (walk / say / wait). */
  private updateScript(dt: number): void {
    if (this.script.length === 0) {
      this.idlePose();
      return;
    }
    const step = this.script[this.scriptIndex % this.script.length];
    const advance = (): void => {
      this.scriptIndex = (this.scriptIndex + 1) % this.script.length;
      this.scriptTimer = 0;
      this.saidThisStep = false;
      this.path = [];
      this.pathGoalKey = "";
    };
    if (step.kind === "goto") {
      // Owner-authored spots may land anywhere: stop on clear floor near one
      // under furniture rather than walk into it.
      if (this.walkTo(dt, step.x, step.z, 0.15, true)) advance();
    } else if (step.kind === "say") {
      // 🔇 Retry until delivered (the entry quiet window drops lines; an empty
      // room drops them all) — the step holds here until its line lands, then
      // stays briefly so the line is readable before the next step. A bot
      // with no say seam counts as delivered (see say()), so it can't stall.
      if (!this.saidThisStep) this.saidThisStep = this.say(step.text);
      this.idlePose();
      if (this.saidThisStep) {
        this.scriptTimer += dt;
        if (this.scriptTimer >= 2.5) advance();
      }
    } else {
      // wait
      this.idlePose();
      this.scriptTimer += dt;
      if (this.scriptTimer >= step.secs) advance();
    }
  }

  /** Stand still (a dockless off-duty robot) — legs settled, a slow idle bob. */
  private idlePose(): void {
    this.legL.rotation.x = 0;
    this.legR.rotation.x = 0;
    this.body.position.y = Math.sin(this.time * 1.6) * 0.01;
  }

  /** 🎰🤖 Point the bot at a table's operator slot (world pos + facing) — the
   *  roulette wheel-head or the craps stickman. The world calls this after
   *  locating the table's reserved (`role`) stand; null clears it and returns
   *  the bot to patrol/dock. Croupier duty overrides both. */
  public setCroupierPost(
    post: { x: number; z: number; faceAngle: number } | null,
  ): void {
    // (The world sends a fresh post every frame: only a moved or cleared one
    // is a new post, to walk to again.)
    const was = this.croupierPost;
    if (!post || !was || post.x !== was.x || post.z !== was.z) {
      this.postArrived = false;
      this.endTossSwing();
    }
    this.croupierPost = post;
    if (!post && this.activity === "CROUPIER") {
      this.activity = "PATROL";
      this.idleTimer = 0;
    }
  }

  /** 🚀 Point the robot captain at its post (world pos + facing): the helm
   *  or the berth door; null sends it back to its dock. Only a 'pilot'
   *  robot reads it. The world re-sends it about twice a second, so a moved
   *  helm or a new stop is followed without a reconcile. */
  public setPilotPost(post: { x: number; z: number; faceAngle: number } | null): void {
    this.pilotPost = post;
  }

  /** 🚀 Walk to the captain's post and stand it (facing the helm or the
   *  door, a small attentive bob); with no post, wait on the dock. */
  private updatePilot(dt: number): void {
    const post = this.pilotPost;
    if (!post) {
      this.activity = "DOCK";
      if (this.dockTarget) this.updateDock(dt);
      else this.idlePose();
      return;
    }
    this.activity = "PATROL";
    if (this.walkTo(dt, post.x, post.z, 0.15)) {
      this.turnToward(post.faceAngle, dt);
      this.legL.rotation.x = 0;
      this.legR.rotation.x = 0;
      this.body.position.y = Math.sin(this.time * 2.0) * 0.015;
    }
  }

  /** 🏗️ Point the construction robot at its work spot (world pos + facing the
   *  door), or null to send it back to its dock. Re-sent about twice a
   *  second, like the captain's post. */
  public setWorkPost(post: { x: number; z: number; faceAngle: number } | null): void {
    this.workPost = post;
  }

  /** 🏗️ Walk to the work spot and work on the module behind the door: face
   *  it, the left arm braced on the hatch, the right working a wrench in
   *  short strokes. With no spot, wait on the dock, arms down. */
  private updateWork(dt: number): void {
    const post = this.workPost;
    if (!post || !this.walkTo(dt, post.x, post.z, 0.15)) {
      this.armL.rotation.set(0, 0, 0);
      this.armR.rotation.set(0, 0, 0);
      if (!post) {
        this.activity = "DOCK";
        if (this.dockTarget) this.updateDock(dt);
        else this.idlePose();
      } else {
        this.activity = "PATROL";
      }
      return;
    }
    this.activity = "PATROL";
    this.turnToward(post.faceAngle, dt);
    this.legL.rotation.x = 0;
    this.legR.rotation.x = 0;
    const stroke = Math.sin(this.time * 7);
    this.armL.rotation.set(-1.5, 0, -0.1);
    this.armR.rotation.set(-1.9 + 0.35 * stroke, 0, 0.12);
    this.body.position.y = 0.012 * Math.abs(stroke);
  }

  /** ⛏️ Whether the robot's drone is out among the rocks, and the ore in its
   *  hopper (world.updateMiners, twice a second). A robot that has gone over to
   *  something else still carries what it has. */
  public setMining(droneOut: boolean, ore: OreCount): void {
    const mines = this.routine === "dig";
    const carries = oreTotal(ore) > 0;
    if (!this.gear) {
      if (!mines && !carries) return;
      this.gear = buildMinerGear();
      this.body.add(this.gear.clothes, this.gear.hopper, this.gear.control);
    }
    const { clothes, hopper, control } = this.gear;
    clothes.visible = mines;
    this.headband.visible = !mines;
    hopper.visible = mines || carries;
    control.visible &&= droneOut;
    this.gear.fill(ore);
    this.droneOut = droneOut;
  }

  /** ⛏️ On the dock, the control box in both hands, swaying with the drone;
   *  with none out, wait there like any other. */
  private updateDig(dt: number): void {
    this.activity = "DOCK";
    let there = true;
    if (this.dockTarget) there = this.updateDock(dt);
    else this.idlePose();
    const steers = there && this.droneOut;
    if (this.gear) this.gear.control.visible = steers;
    this.body.rotation.z = steers ? 0.03 * Math.sin(this.time * 0.9) : 0;
    this.armL.rotation.x = steers ? 0.05 * Math.sin(this.time * 4.3) : 0;
    this.armR.rotation.x = steers ? 0.05 * Math.sin(this.time * 3.1) : 0;
  }

  /** 📦 Where the loader robot is to go now, with a crate on its jack or without; null: nothing to
   *  do. Re-sent about twice a second. */
  public setLoading(post: { x: number; z: number; faceAngle: number } | null, loaded: boolean): void {
    const was = this.loadPost;
    if (post?.x !== was?.x || post?.z !== was?.z || loaded !== this.jackLoaded) this.atLoadPost = false;
    this.loadPost = post;
    this.jackLoaded = loaded;
    if (this.routine !== "load") this.putJackAway();
  }

  /** 📦 …and is it there? */
  public isAtLoadPost(): boolean {
    return this.atLoadPost;
  }

  private putJackAway(): void {
    if (!this.jack) return;
    this.jack.dispose();
    this.jack = null;
    this.armR.rotation.set(0, 0, 0);
  }

  /** 📦 Walk there at a good pace, the jack behind it by its handle. With nothing to do the jack is
   *  put away, and it waits on its dock. */
  private updateLoad(dt: number): void {
    const post = this.loadPost;
    if (!post) {
      this.putJackAway();
      this.activity = "DOCK";
      if (this.dockTarget) this.updateDock(dt);
      else this.idlePose();
      return;
    }
    this.activity = "PATROL";
    this.atLoadPost = this.walkTo(dt, post.x, post.z, 0.25, false, LOAD_SPEED);
    if (this.atLoadPost) {
      this.turnToward(post.faceAngle, dt);
      this.legL.rotation.x = 0;
      this.legR.rotation.x = 0;
      this.body.position.y = 0;
    }
    if (!this.jack) {
      this.jack = new JackView();
      this.scene.add(this.jack.group);
    }
    const { x, z } = this.group.position;
    this.jack.show({ kind: "pallet-jack", ...(this.jackLoaded && { load: { kind: "cargo-crate" } }) });
    this.jack.group.position.set(x, 0, z);
    this.jack.step({ x, z }, this.heading, 0, ROBOT_SCALE, dt);
    // The arm that has the handle, behind it: its elbow is bent for a tray, so it only turns down.
    this.armR.rotation.set(1.25, 0, 0.1);
  }

  /** 🎰 Walk to the wheel-head, then stand it: face the wheel with a small
   *  "dealing" idle bob. */
  private updateCroupierPost(dt: number): void {
    const post = this.croupierPost;
    if (!post) return;
    this.postArrived = this.walkTo(dt, post.x, post.z, 0.12);
    if (this.postArrived) {
      // Posted: face the wheel, legs settle, a small croupier idle.
      this.turnToward(post.faceAngle, dt);
      this.legL.rotation.x = 0;
      this.legR.rotation.x = 0;
      this.body.position.y = Math.sin(this.time * 2.2) * 0.02;
      if (this.tossLeft > 0) {
        // 🎲 The stickman's toss: the right arm swings out and back.
        this.tossLeft = Math.max(0, this.tossLeft - dt);
        this.armR.rotation.x = this.tossLeft > 0
          ? -1.3 * Math.sin(Math.PI * (1 - this.tossLeft / PoolWaiter.TOSS_SWING_S))
          : 0;
      }
    } else this.endTossSwing();
  }

  /** 🎲 Whether the bot stands its croupier post now: on duty, not parked,
   *  and within 0.2 m of it (walkTo also arrives at the nearest clear floor
   *  to a post it can't reach). */
  public atCroupierPost(): boolean {
    const post = this.croupierPost;
    if (!post || this.parked || this.activity !== "CROUPIER" || !this.postArrived) return false;
    const p = this.group.position;
    return Math.hypot(post.x - p.x, post.z - p.z) <= 0.2;
  }

  /** 🎲 The stickman tossed the dice at the table this bot stands: swing the
   *  right arm, if it stands its post. */
  public tossGesture(): void {
    if (this.atCroupierPost()) this.tossLeft = PoolWaiter.TOSS_SWING_S;
  }

  /** A swing cut short puts the arm back (other poses set their own). */
  private endTossSwing(): void {
    if (this.tossLeft <= 0) return;
    this.tossLeft = 0;
    this.armR.rotation.x = 0;
  }

  /**
   * 🧭 #77C: walk toward (tx,tz) along an A*-routed path so the bot rounds
   * furniture / passes through door openings instead of clipping straight
   * through — the review's straight-line-through-tables gap. Recomputes the
   * route only when the goal changes (planRoute: clear floor first, never a
   * straight line through furniture). A `soft` goal (patrol waypoint) under
   * furniture or past a too-narrow aisle is swapped for the nearest clear
   * floor. Returns true once within `arriveDist` (or at that nearest floor,
   * or when there's nowhere to go); animates the leg swing while moving.
   */
  private walkTo(
    dt: number,
    tx: number,
    tz: number,
    arriveDist: number,
    soft = false,
    speed = WALK_SPEED,
    around = this.avatars,
  ): boolean {
    const pos = this.group.position;
    if (Math.hypot(tx - pos.x, tz - pos.z) < arriveDist) {
      this.path = [];
      return true;
    }
    // The goal AND the grid it was planned on: a rebake (furniture added,
    // moved, removed) invalidates the route.
    const key = `${tx.toFixed(1)},${tz.toFixed(1)}${soft ? "~" : ""}@${walkableGridRevision()}`;
    if (key !== this.pathGoalKey) {
      this.pathGoalKey = key;
      this.planRoute(pos, tx, tz, soft);
    }
    const end = this.routeEnd;
    if (!end) return true; // walled in — nowhere to walk to
    if (
      this.path.length === 0 &&
      (end.x !== tx || end.z !== tz) &&
      Math.hypot(end.x - pos.x, end.z - pos.z) < Math.max(arriveDist, 0.12)
    ) {
      return true; // as close as the floor allows
    }
    // Drop waypoints already reached, then aim at the next one (or the
    // route's end once the planned cells run out).
    let target = this.path[0] ?? end;
    let dx = target.x - pos.x;
    let dz = target.z - pos.z;
    let dist = Math.hypot(dx, dz);
    // 🤖↔🦊 A route point somebody is standing on counts as passed when the
    // straight line on to the following point is clear floor, so the robot
    // heads round them instead of over them without cutting a furniture
    // corner. Otherwise the point stays and steerStep swerves or waits.
    // A point near enough counts as reached only when the line on from here
    // misses every table corner; otherwise walk right onto it first.
    const onwardClear = (): boolean =>
      segmentFree(pos, this.path[1] ?? end, (x, z) => !insideObstacle(x, z));
    while (
      this.path.length > 0 &&
      ((dist < CELL_SIZE * 0.5 && (dist < 0.02 || onwardClear())) ||
        (occupied(target, around) &&
          segmentFree(pos, this.path[1] ?? end, PoolWaiter.isFree)))
    ) {
      this.path.shift();
      target = this.path[0] ?? end;
      dx = target.x - pos.x;
      dz = target.z - pos.z;
      dist = Math.hypot(dx, dz);
    }
    if (dist > 0.001) {
      // 🤖↔🦊 Keep out of everyone's personal space: swerve round a player in
      // the way, or stand and wait when there's no room to pass.
      const dir = steerStep(
        pos,
        { x: dx / dist, z: dz / dist },
        around,
        PoolWaiter.isFree,
        undefined,
        // Look no further than the point it is walking to (the next
        // waypoint, or the spot it is walking onto).
        dist,
      );
      if (!dir) {
        this.blockedSecs += dt;
        this.legL.rotation.x = 0;
        this.legR.rotation.x = 0;
        this.body.position.y = 0;
        return false;
      }
      this.blockedSecs = 0;
      // A swerve takes the robot off its planned cells: once it walks
      // straight again, replan from where it is rather than cut back to
      // the old route across a table corner.
      if (dir !== undefined && (dir.x !== dx / dist || dir.z !== dz / dist)) {
        this.offRoute = true;
      } else if (this.offRoute) {
        this.offRoute = false;
        this.pathGoalKey = "";
      }
      const nx = dir.x;
      const nz = dir.z;
      this.turnToward(Math.atan2(nx, nz), dt);
      const step = Math.min(speed * dt, dist);
      pos.x += nx * step;
      pos.z += nz * step;
      const pace = speed > WALK_SPEED ? 8.5 : 5.2;
      const swing = Math.sin(this.time * pace) * 0.45;
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing;
      this.body.position.y = Math.abs(Math.sin(this.time * pace)) * 0.025;
    }
    return false;
  }

  /** 🔌 Where a robot steps to that leaves its place in line for `goal`: to the
   *  side of it that is nearer there, clear of those before and behind it. */
  private stepOutOfLine(pos: XZ, goal: XZ): XZ | null {
    const berth = this.dockTarget;
    if (!berth?.aside?.length || !this.someoneBehind) return null;
    if (Math.hypot(pos.x - berth.x, pos.z - berth.z) > 0.3 || Math.hypot(goal.x - berth.x, goal.z - berth.z) < 0.5) return null;
    const far = (at: XZ): number => Math.hypot(at.x - goal.x, at.z - goal.z);
    return berth.aside.reduce((a, b) => (far(b) < far(a) ? b : a));
  }

  /**
   * 🧭 Plan this.path / this.routeEnd from `pos` to (tx,tz).
   *
   * Leg 1 runs over the robot-clear grid (a cell of floor between the robot
   * and any furniture) to the clear cell nearest the goal; an aisle too
   * narrow for that is not squeezed through. A `soft` goal (a patrol
   * waypoint) ends there: as near as clear floor allows. A post the robot
   * must stand ON (croupier post, dock, stand, stage) gets leg 2 over the
   * plain walk grid from there, the short careful approach to a spot beside
   * a table. Either way the route only ever crosses walkable cells, plus a
   * last hop of at most FINAL_HOP onto a goal that is itself under
   * furniture (a dock) — never a straight line through a table.
   */
  private planRoute(
    pos: { x: number; z: number },
    tx: number,
    tz: number,
    soft: boolean,
  ): void {
    const goal = { x: tx, z: tz };
    const berth = this.dockTarget;
    if (berth && !soft) {
      // 🔌 Straight on to its place in line, or up to the one in front.
      const onto = Math.hypot(berth.x - tx, berth.z - tz) < 0.01 && Math.hypot(tx - pos.x, tz - pos.z) < STRAIGHT_IN;
      if (onto && segmentFree(pos, goal, (x, z) => !insideObstacle(x, z))) {
        this.path = [];
        this.routeEnd = goal;
        return;
      }
    }
    const out = this.stepOutOfLine(pos, goal);
    if (out) {
      this.planRoute(out, tx, tz, soft);
      this.path.unshift(out);
      this.routeEnd ??= out;
      return;
    }
    const path: Array<{ x: number; z: number }> = [];
    // Departure: a robot on cramped floor (beside a table, at a post) walks
    // the plain grid to the nearest clear floor, never cutting across a
    // table to reach it. One standing on furniture itself (its dock) first
    // steps off it, crossing nothing but that furniture. A robot with no
    // clear floor reachable at all (furniture dropped round it) stays put.
    let at: { x: number; z: number } | null = { x: pos.x, z: pos.z };
    if (!walkable[worldToRow(pos.z)]?.[worldToCol(pos.x)]) {
      at = stepOffFurniture(pos.x, pos.z, 4);
      if (at) path.push(at);
    }
    if (!at) {
      this.path = [];
      this.routeEnd = null;
      return;
    }
    const onClear = (r: number, c: number): boolean => robotClear[r]?.[c] === true;
    const entry = nearestReachableMatching(at, walkable, onClear);
    if (!entry) {
      this.path = path;
      this.routeEnd = path.length > 0 ? at : null;
      return;
    }
    path.push(...entry.path);
    at = entry.cell;
    const cellKey = (p: { x: number; z: number }): number =>
      worldToRow(p.z) * GRID_SIZE + worldToCol(p.x);
    const clearLeg = (from: { x: number; z: number }, to: { x: number; z: number }) =>
      cellKey(from) === cellKey(to)
        ? []
        : findPath(worldToRow(from.z), worldToCol(from.x), worldToRow(to.z), worldToCol(to.x), robotClear);
    const goalCell = { x: colToWorld(worldToCol(tx)), z: rowToWorld(worldToRow(tz)) };
    const clearReach = reachableCells(at, robotClear);
    // A goal off the grid (a script goto outside the room) must not alias
    // another cell through its flattened key.
    if (robotClear[worldToRow(tz)]?.[worldToCol(tx)] === true && clearReach.has(cellKey(goal))) {
      path.push(...clearLeg(at, goalCell));
      at = goalCell;
    } else {
      // A post (hard goal) on cramped floor: find the reachable clear cell
      // with the shortest walk to it, from any side, and walk the last
      // stretch over plain floor if that is at most APPROACH_MAX. Otherwise,
      // and for soft goals, stop on the clear floor nearest the goal.
      let approach: Array<{ x: number; z: number }> | null = null;
      let approachFrom: { x: number; z: number } | null = null;
      // A post whose exact spot is under furniture is out of reach, even
      // when its cell's centre is still walkable.
      if (!soft && walkable[worldToRow(tz)]?.[worldToCol(tx)] && !insideObstacle(tx, tz)) {
        // Every reachable clear cell within APPROACH_MAX of the post is a
        // candidate start for the last stretch; take the shortest walk.
        const gr = worldToRow(tz);
        const gc = worldToCol(tx);
        const ring = Math.ceil(APPROACH_MAX / CELL_SIZE);
        let best = APPROACH_MAX + 1e-6;
        for (let r = gr - ring; r <= gr + ring; r++) {
          for (let c = gc - ring; c <= gc + ring; c++) {
            if (!clearReach.has(r * GRID_SIZE + c)) continue;
            const from = { x: colToWorld(c), z: rowToWorld(r) };
            if (Math.hypot(from.x - goalCell.x, from.z - goalCell.z) > best) continue;
            const leg = findPath(r, c, gr, gc, walkable);
            let len = 0;
            let prev = from;
            for (const p of leg) {
              len += Math.hypot(p.x - prev.x, p.z - prev.z);
              prev = p;
            }
            if (leg.length > 0 && len < best) {
              best = len;
              approach = leg;
              approachFrom = from;
            }
          }
        }
      }
      if (approach && approachFrom) {
        path.push(...clearLeg(at, approachFrom), ...approach);
        at = goalCell;
      } else {
        const near = nearestReachableOnGrid(tx, tz, at, robotClear) ?? at;
        path.push(...clearLeg(at, near));
        at = near;
      }
    }
    // The robot leaves from its exact spot, not its cell's centre: when the
    // straight line to the first waypoint would clip a table corner, go by
    // the centre of its own cell or a neighbouring one, whichever is nearest
    // with both legs clear of furniture. No safe way out: stay put.
    const first = path[0] ?? at;
    const noFurniture = (x: number, z: number): boolean => !insideObstacle(x, z);
    if (
      walkable[worldToRow(pos.z)]?.[worldToCol(pos.x)] === true &&
      !segmentFree(pos, first, noFurniture)
    ) {
      const r0 = worldToRow(pos.z);
      const c0 = worldToCol(pos.x);
      const vias: Array<{ x: number; z: number }> = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (walkable[r0 + dr]?.[c0 + dc]) vias.push({ x: colToWorld(c0 + dc), z: rowToWorld(r0 + dr) });
        }
      }
      vias.sort((a, b) => Math.hypot(a.x - pos.x, a.z - pos.z) - Math.hypot(b.x - pos.x, b.z - pos.z));
      const via = vias.find((v) => segmentFree(pos, v, noFurniture) && segmentFree(v, first, noFurniture));
      if (!via) {
        this.path = [];
        this.routeEnd = null;
        return;
      }
      path.unshift(via);
    }
    this.path = path;
    // The last hop onto a post or dock crosses walkable floor only (a dock
    // pad is floor, not an obstacle), so a goal under furniture (a table
    // moved over a post, a dock or a script spot) stops on the floor beside
    // it. A soft goal (patrol waypoint) only hops over clear floor, so it
    // never brushes a table it was rerouted away from.
    // Checked against the furniture itself, not just cells: a soft hop must
    // keep the robot's whole body clear; a hop onto a post may come as
    // close as the post itself does but never enter furniture.
    const hopFree = soft
      ? (x: number, z: number): boolean =>
          robotClear[worldToRow(z)]?.[worldToCol(x)] === true && robotFits(x, z)
      : (x: number, z: number): boolean =>
          walkable[worldToRow(z)]?.[worldToCol(x)] === true && !insideObstacle(x, z);
    this.routeEnd =
      Math.hypot(at.x - tx, at.z - tz) <= FINAL_HOP && segmentFree(at, goal, hopFree)
        ? goal
        : at;
  }

  private foxDistance(player: Player): number {
    // Read the mesh position directly (getPosition() clones a Vector3, and
    // this runs per frame per bot).
    const p = player.mesh.position;
    return Math.hypot(p.x - this.group.position.x, p.z - this.group.position.z);
  }

  /** 🔌 Walk to the dock, then hold a charge pose (legs still, slow recharge
   *  bob, facing the dock). Yields the moment a fox comes near (handled in
   *  update, which flips activity back to PATROL). Is it there? */
  private updateDock(dt: number): boolean {
    const dock = this.dockTarget;
    if (!dock) return false;
    this.docking = true;
    // 🔌 Up from behind, not through those who stand in front.
    const { x, z } = this.group.position;
    const { via } = dock;
    if (via && Math.hypot(dock.x - x, dock.z - z) > 0.3 && (x - dock.x) * (via.x - dock.x) + (z - dock.z) * (via.z - dock.z) < 0.15) {
      if (!this.walkTo(dt, via.x, via.z, 0.25)) return false;
    }
    if (!this.walkTo(dt, dock.x, dock.z, 0.01)) return false;
    // Charging: face the dock, legs settle, a slow recharge bob.
    this.turnToward(dock.faceAngle, dt);
    this.inPlace = Math.hypot(dock.x - x, dock.z - z) < 0.2 && Math.cos(dock.faceAngle - this.heading) > 0.98;
    this.legL.rotation.x = 0;
    this.legR.rotation.x = 0;
    this.body.position.y = Math.sin(this.time * 1.6) * 0.012;
    return true;
  }

  private updatePatrol(dt: number): void {
    const [tx, tz] = this.patrol[this.patrolIndex];
    // 🤖↔🦊 Someone standing on the waypoint, or a player blocking the aisle
    // for a while: turn back along the route rather than push through. (🔌 Or
    // through the robots in line at a dock.)
    const around = this.inLine.length > 0 ? [...this.avatars, ...this.inLine] : this.avatars;
    if (occupied({ x: tx, z: tz }, around) || this.blockedSecs > BLOCKED_TURN_SECS) {
      this.blockedSecs = 0;
      this.patrolDir = -this.patrolDir as 1 | -1;
      const next = this.patrolIndex + this.patrolDir;
      if (next >= 0 && next < this.patrol.length) this.patrolIndex = next;
      return;
    }
    if (this.walkTo(dt, tx, tz, 0.1, true, WALK_SPEED, around)) {
      // Reached this waypoint → ping-pong to the next.
      const next = this.patrolIndex + this.patrolDir;
      if (next < 0 || next >= this.patrol.length)
        this.patrolDir = -this.patrolDir as 1 | -1;
      this.patrolIndex += this.patrolDir;
    }
  }

  private turnToward(target: number, dt: number): void {
    let delta = target - this.heading;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta <= -Math.PI) delta += Math.PI * 2;
    this.heading += delta * Math.min(1, TURN_RATE * dt);
    this.group.rotation.y = this.heading;
  }

  /** 迎面: fox close, on dry ground, and its heading points at the bot. */
  private maybeBeginServe(player: Player): void {
    if (this.cooldown > 0) return;
    if (player.isSwimming() || player.getSeatedSeatId() !== null) return;
    const drink = this.drinks.find((d) => !d.consumed);
    if (!drink) return; // tray empty — keep patrolling until a refill lands

    const pp = player.mesh.position;
    if (Math.abs(pp.y) > 0.05) return; // mid-bridge / mid-hop — not table-side
    const bp = this.group.position;
    const dx = bp.x - pp.x;
    const dz = bp.z - pp.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist > SERVE_RANGE) return;
    const fa = player.getFacing();
    const dot = (Math.sin(fa) * dx + Math.cos(fa) * dz) / (dist || 1);
    if (dot < FACING_DOT) return;

    this.serveDrink = drink;
    this.servedPlayer = player;
    this.servePhase = "OFFER";
    this.serveTimer = 0;
    this.legL.rotation.x = 0;
    this.legR.rotation.x = 0;
    this.body.position.y = 0;
    // 🍹 One service line as the bot turns to offer (#77 "ask if a person
    // would like a drink"). Retried from updateServe until delivered.
    this.offerSaid = this.sayRandom(SERVE_LINES);
  }

  private updateServe(dt: number, player: Player | null): void {
    const drink = this.serveDrink;
    if (!player || !drink) {
      this.finishServe(true);
      return;
    }
    // 🔇 No silent service: the OFFER clock only runs once the offer line
    // has been delivered (retry each frame until it is).
    if (this.servePhase === "OFFER" && !this.offerSaid) {
      this.offerSaid = this.sayRandom(SERVE_LINES);
      if (!this.offerSaid) return;
    }
    this.serveTimer += dt;
    const pp = player.mesh.position;
    const bp = this.group.position;
    const dx = pp.x - bp.x;
    const dz = pp.z - bp.z;
    const dist = Math.sqrt(dx * dx + dz * dz);

    // Keep facing the fox throughout the exchange.
    if (dist > 0.01) this.turnToward(Math.atan2(dx / dist, dz / dist), dt);

    // 🤖↔🦊 Hand the drink over from a polite distance: a fox that walked
    // right up to the tray gets a step back, so the robot never stands in
    // its avatar (or in front of the table it's playing at).
    const backStep = BACK_OFF_SPEED * dt;
    const back = backOffStep(bp, pp, this.avatars, PoolWaiter.isFree, backStep);
    if (back) {
      bp.x += back.x * backStep;
      bp.z += back.z * backStep;
      this.pathGoalKey = ""; // moved off route: replan when walking resumes
    }

    // Fox wandered off before the sip — quietly put everything back.
    if (
      dist > ABORT_RANGE &&
      (this.servePhase === "OFFER" || this.servePhase === "FLY")
    ) {
      this.finishServe(true);
      return;
    }

    // 🐾 The drink rides IN the fox's right paw: the rig's drink-hold pose
    // raises the arm (0 = reaching forward, 1 = paw at the muzzle) and the
    // glass is glued to the paw's world position every frame — so the whole
    // pick-up-with-the-paw → lift-to-the-mouth → five-second sip reads on
    // the character itself, and a wandering fox carries its drink along.
    const paw = player.getPawWorldPos(this.pawTmp);

    switch (this.servePhase) {
      case "OFFER":
        if (this.serveTimer >= OFFER_TIME) {
          // Hand the drink to the scene so it can travel to the fox. attach()
          // keeps the world transform — zero the inherited rotation so the
          // glass flies upright, and remember the inherited ×ROBOT_SCALE.
          drink.group.getWorldPosition(this.flyFrom);
          this.scene.attach(drink.group);
          drink.group.rotation.set(0, 0, 0);
          this.flyScale = drink.group.scale.x;
          player.setDrinkHold(0); // 🐾 fox reaches its paw out for the glass
          this.servePhase = "FLY";
          this.serveTimer = 0;
        }
        break;
      case "FLY": {
        // Tray → the fox's outstretched paw.
        const t = Math.min(1, this.serveTimer / FLY_TIME);
        const s = t * t * (3 - 2 * t);
        drink.group.position.lerpVectors(this.flyFrom, paw, s);
        drink.group.position.y += DRINK_ARC_LIFT * 4 * t * (1 - t);
        if (t >= 1) {
          this.servePhase = "SIP";
          this.serveTimer = 0;
        }
        break;
      }
      case "SIP": {
        // Five seconds in the paw: the ARM lifts glass-to-muzzle SIP_CYCLES
        // times (the rig converges to the drink-hold pose), tipping the glass
        // back while it is up, lowering it between sips.
        const t = Math.min(1, this.serveTimer / SIP_TIME);
        const raise = 0.5 - 0.5 * Math.cos(t * Math.PI * 2 * SIP_CYCLES);
        player.setDrinkHold(raise);
        drink.group.position.copy(paw);
        drink.group.position.y += 0.06; // glass base sits on the paw pad
        drink.group.rotation.z = 0.8 * raise; // tips back while at the muzzle
        if (t >= 1) {
          this.servePhase = "GULP";
          this.serveTimer = 0;
        }
        break;
      }
      case "GULP": {
        // Last swallow at the muzzle — the empty glass shrinks away.
        const t = Math.min(1, this.serveTimer / GULP_TIME);
        player.setDrinkHold(1);
        drink.group.position.copy(paw);
        drink.group.position.y += 0.06;
        drink.group.scale.setScalar(Math.max(0.001, this.flyScale * (1 - t)));
        if (t >= 1) this.finishServe(false);
        break;
      }
      default:
        this.finishServe(true);
    }
  }

  /** aborted=true puts the drink back on the tray; false marks it drunk. */
  private finishServe(aborted: boolean): void {
    // 🐾 Release the fox's drink-hold arm pose (normal animation resumes).
    this.servedPlayer?.setDrinkHold(null);
    this.servedPlayer = null;
    const drink = this.serveDrink;
    if (drink) {
      if (aborted) {
        this.restock(drink);
      } else {
        drink.consumed = true;
        drink.refillAt = this.time + REFILL_TIME;
        drink.group.visible = false;
        this.tray.add(drink.group); // park it (hidden) back in the tray
        drink.group.position.copy(drink.home);
        drink.group.rotation.set(0, 0, 0);
        drink.group.scale.setScalar(1);
      }
    }
    this.serveDrink = null;
    this.servePhase = "NONE";
    this.serveTimer = 0;
    this.cooldown = SERVE_COOLDOWN;
  }

  private restock(drink: DrinkSlot): void {
    this.tray.add(drink.group);
    drink.group.position.copy(drink.home);
    drink.group.rotation.set(0, 0, 0);
    drink.group.scale.setScalar(1);
    drink.group.visible = true;
    drink.consumed = false;
  }

  private refill(): void {
    for (const drink of this.drinks) {
      if (drink.consumed && this.time >= drink.refillAt) this.restock(drink);
    }
  }

  /** Remove from the scene and free GPU resources (room swap). */
  dispose(): void {
    // Pull any mid-flight drink back under the tray first so the traverse
    // below reaches (and disposes) every mesh.
    for (const drink of this.drinks) {
      if (drink.group.parent !== this.tray) this.restock(drink);
    }
    this.putJackAway();
    this.scene.remove(this.group);
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
    });
  }
}
