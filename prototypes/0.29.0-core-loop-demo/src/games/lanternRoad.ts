/**
 * 🏮 Lantern Road: the double-wide cabinet's own four-player game. Up to
 * four friends walk a night street of an old castle town together, jump
 * barrels and rooftops, knock yokai over with a wooden staff, and reach the
 * shrine gate at the end of the road. An original game, inspired by the
 * co-op side-scrollers of the 16-bit years (the README names The Legend of
 * the Mystical Ninja): our own characters, art and level, nothing taken
 * from one.
 *
 * Pure and deterministic: no DOM, no Math.random, no clock, and no maths
 * that can differ between browsers (only integer + − × and shifts; no
 * Math.sin and friends, which JavaScriptCore and V8 may round apart). Every
 * page in the room runs the same frames on the same pads and gets the same
 * game (arcadeNativeSession.ts), and a page that joins late continues from
 * a save state, which is this module's plain-JSON state.
 *
 * THE PICTURE is 512×192 game pixels, 8:3: the double-wide cabinet's two
 * tubes side by side, 256×192 each (lanternRoadPaint.ts draws it). Positions
 * are kept in sixteenths of a pixel (SUB) so speeds can be fractional and
 * still integers.
 *
 * THE PADS are the NES pad bytes the arcade already speaks (arcadeNet
 * PAD_BIT): A jumps, B swings the staff, DOWN with A drops through a
 * bridge or roof. Bit 2 (SELECT's) is not a button here: the session sets
 * it on every seat somebody holds (PRESENT), so joining and leaving are
 * part of the frames like any press, and every copy agrees on who is in.
 * A player who steps up mid-game drops in beside the others in a puff of
 * smoke, at zero; one who steps away goes the same way.
 *
 * THE SHRINE is guarded: when the picture reaches the road's last stretch
 * the camera holds, the street's yokai flee, and the Great Lantern comes
 * down. It drifts over the group, spits fire, and slams down to send shock
 * waves along the street, then sits dazed for a while: that's when staffs
 * do the work. Only once it burns out does the gate open: its seal falls
 * away for a second first, so a group already under it sees it open.
 *
 * THE TOWNS between some stages have no yokai and no boss: stalls to walk
 * up to (UP buys or plays), townsfolk, and a far gate the group goes on by.
 * Coins fill each player's PURSE as well as their score (and beaten yokai
 * sometimes drop one); the purse buys gear at the Outfitter that shows on
 * the ninja who wears it (an iron helmet that takes one hit, a longer
 * staff, sandals that walk faster and jump higher, a charm that makes the
 * yokai drop more coins) and is kept until they step away from the cabinet.
 * Hearts carry on from one stage to the next, so the tea house's are worth
 * buying; a player knocked out comes back with all three.
 *
 * THE BAMBOO GROVE is dark: the players see by the paper lanterns they
 * carry (the painter's), so a group that keeps together sees more. Its
 * coins may be tanuki sitting in disguise, its will-o'-wisps drift at
 * whoever comes near, and the stone lanterns along the way are lit by
 * walking up to them: whoever comes back with nobody else up comes back
 * at the last one lit. In its clearing the Old Tanuki hops, drums its
 * belly to send shock waves out, and hides as one of three teakettles.
 *
 * HOT SPRING VILLAGE, the second town, has a hot spring that gives anyone
 * sitting in it their hearts back, a goldfish tub (a paper scoop, then B
 * dips it: a fish caught is mon, and the paper tears in the end) and a
 * curio shop with rarer gear: a squirrel cape to glide on (hold A while
 * falling) and a pouch of shuriken (UP with B throws one, one in the air
 * at a time).
 *
 * THE SNOW PASS is windy: every so often a gust blows along the road and
 * pushes everyone. Its ice is slippery, its icicles fall on whoever walks
 * under them, and its snow spirits breathe a frost that freezes a ninja
 * solid: friends' staffs smash the ice, or they wiggle free (any button).
 * At the top the Snow Daruma throws snowballs, rolls up into a great
 * snowball and across the summit (jump it; it sits dizzy where it hits),
 * and huffs a blizzard that blows everyone back and brings icicles down.
 *
 * KITE FLIGHT is all sky: each ninja hangs from a kite in their colour and
 * flies eight ways over a sea of clouds while the picture moves on by
 * itself. B throws stars (held, it keeps throwing), A swings the staff.
 * Crows fly at the group, tengu wave fans that blow gales (which carry off
 * stars) and leaves, and thunderclouds flash before they strike straight
 * down. In the storm's eye the Thunder Drummer floats level with the group
 * throwing sparks, and in turn drums lightning down where players were,
 * charges a beam along its height (then sags, winded), or rises to rain
 * sparks; while it drums or rains, its storm stops every star.
 *
 * THE SOUND is not part of the state. A frame can be stepped with a list to
 * collect its CUES on (a jump, a coin, the Great Lantern landing: LrCue),
 * and the state comes out the same with or without one; the cabinet's
 * sound chip (lanternRoadSound.ts) turns the cues and the state into
 * samples for the page at the cabinet. A save state carries no cues, so a
 * page that joins late hears nothing of what happened before it.
 */

import { LR_STAGE_MAPS, type LrBossKind, type LrGauntletBoss, type LrStageId, type LrStageMap } from './lanternRoadMaps';

export type { LrBossKind, LrGauntletBoss, LrStageId } from './lanternRoadMaps';

// ── The picture and the units ────────────────────────────────────────────────

export const LR_VIEW_W = 512;
export const LR_VIEW_H = 192;
/** Sixteenths of a pixel: positions and speeds are integers in these. */
export const SUB = 16;
export const LR_TILE = 16;
const TILE_SUB = LR_TILE * SUB;
export const LR_SEATS = 4;
/** The rules' revision, also the save format's. Bump it with any change
 *  that would make two copies of one match disagree: pages on different
 *  revisions never share a match (arcadeNativeGames nativeMatchGame). */
export const LR_REV = 9;

// ── Pad bits (arcadeNet PAD_BIT) ─────────────────────────────────────────────

export const PAD_A = 1 << 0;
export const PAD_B = 1 << 1;
/** SELECT's bit: set by the session on every seat somebody holds. */
export const PAD_PRESENT = 1 << 2;
export const PAD_UP = 1 << 4;
export const PAD_DOWN = 1 << 5;
export const PAD_LEFT = 1 << 6;
export const PAD_RIGHT = 1 << 7;

// ── Tuning (sub-pixels and frames, 60 a second) ─────────────────────────────

const PLAYER_W = 10 * SUB;
const PLAYER_H = 22 * SUB;
const WALK = 24;
const WALK_ACCEL = 4;
const GRAVITY = 4;
const FALL_MAX = 80;
/** Jump speed: about 55 px high, three and a half tiles. */
const JUMP = 84;
/** In the wind sandals (LR_GEAR.sandals): about 66 px high. */
const JUMP_HIGH = 92;
/** Let go of A while still rising faster than this and the jump is cut. */
const JUMP_CUT = 28;
/** The staff's swing, its reach, and the frames it can hit in. */
export const SWING_FRAMES = 16;
const SWING_HIT_FROM = 4;
const SWING_HIT_TO = 11;
export const SWING_COOL = 6;
const STAFF_REACH = 18 * SUB;
/** The long staff's reach (LR_GEAR.staff). */
const LONG_REACH = 26 * SUB;
/** Top speed in the wind sandals (LR_GEAR.sandals). */
const WALK_FAST = 32;
/** On ice: speeding up and slowing down this much a frame instead. */
export const ICE_ACCEL = 1;
/** Falling in the squirrel cape (LR_GEAR.cape) with A held: no faster than this. */
export const GLIDE_FALL = 14;
export const MAX_HP = 3;
/** A beaten enemy's puff of smoke. */
export const DYING_FRAMES = 24;
const HURT_FRAMES = 90;
const REEL_FRAMES = 20;
const KO_FRAMES = 180;
const RESPAWN_SAFE = 120;
/** A seat must be empty this long before its player leaves the road (a
 *  pad that skips a frame or two must not pull someone out). */
const AWAY_FRAMES = 30;
const DROP_FRAMES = 12;
/** The camera's top speed, px a frame, and the margin players keep. */
const CAM_SPEED = 4;
const EDGE = 4;
/** Enemies only move within this many px of the picture. */
const WAKE_MARGIN = 64;
/** Frames the STAGE CLEAR card stays up before the next stage starts. */
export const CLEAR_FRAMES = 360;
/** After the last stage, THE END is up this long before the next lap. */
export const END_FRAMES = 600;
/** Frames a stage's name card shows over the start of its play. */
export const INTRO_FRAMES = 150;
const CLEAR_BONUS = 1000;
/** Score popups (and puffs of smoke) kept at once. */
const MAX_FX = 24;
/** A puff of smoke where a player drops in or steps away. */
export const PUFF_FRAMES = 24;
/** Frames a player's seat tag shows over their head after they drop in. */
export const TAG_FRAMES = 90;

// ── The stages ───────────────────────────────────────────────────────────────
//
// The maps are data (lanternRoadMaps.ts): stretches of 32 columns, 12 rows
// each, ground on the bottom two. The engine reads a stage through its
// compiled level.

export const LR_ROWS = 12;
/** The river's surface wherever it shows, px (on the road, under the bridge). */
export const LR_WATER_Y = (LR_ROWS - 2) * LR_TILE + 6;
/** On a stage with a boat, a body whose feet go this far into the water
 *  (px) has fallen in. On the others, a body falls off the bottom. */
const SINK_Y = LR_WATER_Y + 12;

/** A part of the boat (a one-way floor), top-left and width in SUB. */
export interface LrRaft {
  x: number;
  y: number;
  w: number;
}

/** Something to do in a town: UP while standing at it. */
export type LrSpotKind = 'tea' | 'fortune' | 'gear' | 'race' | 'fish';

export interface LrSpot {
  kind: LrSpotKind;
  /** Its middle, px. */
  x: number;
  /** The street in front of it, px: UP works with your feet there, not
   *  from the roof above. */
  y: number;
  /** The gear sold there (its LR_GEAR bit), else 0. */
  gear: number;
}

/** A turning wall (the castle's): its column, and its rows top to bottom. */
export interface LrRevolver {
  col: number;
  top: number;
  bottom: number;
}

/** A portcullis (the castle's): its column and rows, and the plates (tiles)
 *  of its stretch that open it. */
export interface LrDoor {
  col: number;
  top: number;
  bottom: number;
  plates: readonly { col: number; row: number }[];
}

/** A run of spears in the floor: its first and last columns, and its row. */
export interface LrSpearRun {
  col: number;
  end: number;
  row: number;
}

/** A stage as the engine reads it. */
export interface LrLevel {
  id: LrStageId;
  /** A stage, fought through, or a town between stages. */
  kind: 'stage' | 'town';
  /** Its place in the run, from 0 (LR_STAGES), and its stage number on the
   *  cards, from 1 (towns don't count: 0). */
  index: number;
  number: number;
  title: string;
  line: string;
  /** Who guards the gate: none in a town. */
  boss: LrBossKind | null;
  bossName: string;
  bossLine: string;
  /** SUB a frame the picture moves on its own (0: it follows the group). */
  scroll: number;
  /** Rows of characters, the stretches side by side. */
  map: readonly string[];
  cols: number;
  /** Its width, px. */
  w: number;
  /** The gate's column: whoever walks through it once it's open clears the stage. */
  gateCol: number;
  /** The picture the boss's fight holds (the stage's last), px. */
  arenaCam: number;
  /** Anyone up who gets this far (px) brings the boss down. */
  arenaTriggerX: number;
  /** The boat's parts where they start, the deck first: they move with
   *  the picture. None on a stage without a boat. */
  rafts: readonly LrRaft[];
  /** The columns of rapids, where the boat rocks. */
  rapids: readonly boolean[];
  /** A town's stalls, left to right. */
  spots: readonly LrSpot[];
  /** A town's Daruma Dash: the start post and the daruma, px (their middles). */
  course: { start: number; end: number } | null;
  /** Dark (the Bamboo Grove): only what the players carry lights it. */
  dark: boolean;
  /** On a dark stage, its stone lanterns, left to right: px, their middles.
   *  The players light them, and they are the group's checkpoints. */
  lamps: readonly number[];
  /** Gusts of wind along the road (the Snow Pass). */
  windy: boolean;
  /** Up in the sky on kites (Kite Flight): everyone flies (stepFlyer). */
  flight: boolean;
  /** The castle's turning walls, left to right (their turns: LrState.spins). */
  revolvers: readonly LrRevolver[];
  /** The castle's portcullises, left to right (how long each stays open:
   *  LrState.gates). */
  doors: readonly LrDoor[];
  /** Runs of spears in the floor, left to right (spearPhase). */
  spears: readonly LrSpearRun[];
  /** Who comes, one after another, once the group reaches the last
   *  picture: a gauntlet's guardians, then the stage's own boss. None in a
   *  town. */
  lineup: readonly LrGauntletBoss[];
}

function compileStage(def: LrStageMap, index: number): LrLevel {
  const map = Array.from({ length: LR_ROWS }, (_, r) => def.stretches.map((s) => s[r] ?? '').join(''));
  const cols = map[0]!.length;
  let gateCol = cols - 4;
  find: for (let col = 0; col < cols; col++) {
    for (let row = 0; row < LR_ROWS; row++) {
      if (map[row]![col] === 'G') {
        gateCol = col;
        break find;
      }
    }
  }
  // The boat: each run of b (the deck) or r (the cabin roof) is a part.
  const rafts: LrRaft[] = [];
  for (const part of ['b', 'r']) {
    for (let row = 0; row < LR_ROWS; row++) {
      const line = map[row]!;
      for (let col = 0; col < cols; col++) {
        if (line[col] !== part || line[col - 1] === part) continue;
        let end = col;
        while (line[end + 1] === part) end++;
        rafts.push({ x: col * TILE_SUB, y: row * TILE_SUB, w: (end - col + 1) * TILE_SUB });
      }
    }
  }
  const rapids = Array.from({ length: cols }, (_, col) => map[LR_ROWS - 1]![col] === '%');
  // A town's stalls and its race.
  const spots: LrSpot[] = [];
  let start = -1;
  let end = -1;
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < LR_ROWS; row++) {
      const c = map[row]![col]!;
      const x = col * LR_TILE + (LR_TILE >> 1);
      const y = (row + 1) * LR_TILE;
      if (c === 'T') spots.push({ kind: 'tea', x, y, gear: 0 });
      else if (c === 'F') spots.push({ kind: 'fortune', x, y, gear: 0 });
      else if (c === 'U') spots.push({ kind: 'fish', x, y, gear: 0 });
      else if (c in GEAR_BY_CHAR) spots.push({ kind: 'gear', x, y, gear: LR_GEAR[GEAR_BY_CHAR[c]!].bit });
      else if (c === 'R') {
        spots.push({ kind: 'race', x, y, gear: 0 });
        start = x;
      } else if (c === 'D') end = x;
    }
  }
  const w = cols * LR_TILE;
  const arenaCam = w - LR_VIEW_W;
  const number = def.kind === 'stage' ? LR_STAGE_MAPS.slice(0, index + 1).filter((d) => d.kind === 'stage').length : 0;
  const lamps: number[] = [];
  if (def.dark) {
    for (let col = 0; col < cols; col++) {
      for (let row = 0; row < LR_ROWS; row++) if (map[row]![col] === 'S') lamps.push(col * LR_TILE + (LR_TILE >> 1));
    }
  }
  // The castle's works: turning walls and portcullises (columns of | and
  // H; a portcullis is opened by the plates of its stretch), and runs of
  // spears in the floor.
  const revolvers: LrRevolver[] = [];
  const doors: LrDoor[] = [];
  const stretch = LR_VIEW_W / LR_TILE;
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < LR_ROWS; row++) {
      const c = map[row]![col];
      if ((c !== '|' && c !== 'H') || map[row - 1]?.[col] === c) continue;
      let bottom = row;
      while (map[bottom + 1]?.[col] === c) bottom++;
      if (c === '|') {
        revolvers.push({ col, top: row, bottom });
        continue;
      }
      const from = col - (col % stretch);
      const plates: { col: number; row: number }[] = [];
      for (let k = from; k < Math.min(cols, from + stretch); k++) {
        for (let r = 0; r < LR_ROWS; r++) if (map[r]![k] === 'P') plates.push({ col: k, row: r });
      }
      doors.push({ col, top: row, bottom, plates });
    }
  }
  const spears: LrSpearRun[] = [];
  for (let row = 0; row < LR_ROWS; row++) {
    const line = map[row]!;
    for (let col = 0; col < cols; col++) {
      if (line[col] !== 'A' || line[col - 1] === 'A') continue;
      let end = col;
      while (line[end + 1] === 'A') end++;
      spears.push({ col, end, row });
    }
  }
  spears.sort((a, b) => a.col - b.col || a.row - b.row);
  const lineup: LrGauntletBoss[] = def.boss
    ? [...(def.gauntlet ?? []), { kind: def.boss, name: def.bossName, line: def.bossLine }]
    : [];
  return {
    id: def.id, kind: def.kind, index, number, title: def.title, line: def.line, boss: def.boss, bossName: def.bossName,
    bossLine: def.bossLine, scroll: def.scroll, map, cols, w, gateCol, arenaCam, arenaTriggerX: arenaCam + 160, rafts,
    rapids, spots, course: start >= 0 && end > start ? { start, end } : null, dark: def.dark, lamps, windy: def.windy,
    flight: def.flight, revolvers, doors, spears, lineup,
  };
}

// ── The purse, the Outfitter's gear, and what a player is told ───────────────

/** What the Outfitter (and the curio shop) sells. Each shows on the ninja
 *  who wears it, and is kept until they step away from the cabinet (the
 *  helmet until it breaks). */
export type LrGearId = 'helmet' | 'staff' | 'sandals' | 'charm' | 'cape' | 'pouch';

export const LR_GEAR: Readonly<Record<LrGearId, { bit: number; price: number; name: string }>> = {
  /** Takes one hit for its wearer, and breaks. */
  helmet: { bit: 1, price: 6, name: 'IRON HELMET' },
  /** Reaches further, iron-tipped. */
  staff: { bit: 2, price: 10, name: 'LONG STAFF' },
  /** Faster on foot, and higher jumps. */
  sandals: { bit: 4, price: 8, name: 'WIND SANDALS' },
  /** The yokai its wearer beats drop a coin more often. */
  charm: { bit: 8, price: 5, name: 'LUCKY CHARM' },
  /** A flying squirrel's: hold A while falling to glide down slowly. */
  cape: { bit: 16, price: 12, name: 'SQUIRREL CAPE' },
  /** UP with B throws a shuriken (one in the air at a time). */
  pouch: { bit: 32, price: 15, name: 'SHURIKEN POUCH' },
};
export const LR_GEAR_IDS: readonly LrGearId[] = ['helmet', 'staff', 'sandals', 'charm', 'cape', 'pouch'];
const GEAR_ALL = 63;
/** The shops' stands on a town's map. */
const GEAR_BY_CHAR: Readonly<Record<string, LrGearId>> = {
  1: 'helmet', 2: 'staff', 3: 'sandals', 4: 'charm', 5: 'cape', 6: 'pouch',
};

/** The gear a bit stands for, or null. */
export const gearOfBit = (bit: number): LrGearId | null => LR_GEAR_IDS.find((id) => LR_GEAR[id].bit === bit) ?? null;
export const hasGear = (p: LrPlayer, id: LrGearId): boolean => (p.gear & LR_GEAR[id].bit) !== 0;

/** The most a purse holds, in mon (coins). */
export const PURSE_MAX = 99;
/** A cup of tea and dango at the tea house: hearts back. */
export const TEA_PRICE = 2;
/** A fortune slip from the fortune stand, and what its slips give. */
export const FORTUNE_PRICE = 1;
const FORTUNE_GREAT = 5;
const FORTUNE_BLESSING = 500;
const FORTUNE_SMALL = 100;
/** Mon for each player on the road when a boss goes down. */
export const BOSS_PURSE = 5;
/** The Daruma Dash's prize, mon and points, once a visit. */
export const RACE_PRIZE = 5;
const RACE_POINTS = 500;
/** A paper scoop at the goldfish tub, and the dips it takes before it tears. */
export const SCOOP_PRICE = 1;
export const SCOOP_DIPS = 3;
/** Mon for a goldfish, and for the golden one (which tears the paper). */
export const FISH_MON = 1;
export const GOLD_FISH_MON = 3;

/** What a player is told over their head (LrPlayer.note): noteText. */
export const LR_NOTE = {
  none: 0, need: 1, yours: 2, full: 3, tea: 4, great: 5, blessing: 6, small: 7, curse: 8, bought: 9, broke: 10,
  dash: 11, caught: 12, winner: 13, wonAlready: 14, soak: 15, scoop: 16, fish: 17, missed: 18, frozen: 19,
} as const;
const NOTE_LAST = 19;
/** Frames a note shows. */
export const NOTE_FRAMES = 120;

/** A note's words: `n` is its number (a price, a prize, the gear's bit). */
export function noteText(note: number, n: number): string {
  switch (note) {
    case LR_NOTE.need: return `NEED ${n} MON`;
    case LR_NOTE.yours: return 'YOURS ALREADY';
    case LR_NOTE.full: return 'HEARTS ARE FULL';
    case LR_NOTE.tea: return 'TEA AND DANGO!';
    case LR_NOTE.great: return `GREAT BLESSING! +${n} MON`;
    case LR_NOTE.blessing: return `BLESSING! +${n}`;
    case LR_NOTE.small: return `SMALL BLESSING +${n}`;
    case LR_NOTE.curse: return 'CURSE! TIE IT TO THE TREE';
    case LR_NOTE.bought: {
      const id = gearOfBit(n);
      return id ? `${LR_GEAR[id].name}!` : '';
    }
    case LR_NOTE.broke: return 'THE HELMET TOOK IT!';
    case LR_NOTE.dash: return 'GO! FREEZE WHEN IT LOOKS';
    case LR_NOTE.caught: return 'CAUGHT! BACK TO THE POST';
    case LR_NOTE.winner: return `WINNER! +${n} MON`;
    case LR_NOTE.wonAlready: return 'YOU WON ALREADY';
    case LR_NOTE.soak: return 'AAH... A HOT SPRING';
    case LR_NOTE.scoop: return `A PAPER SCOOP! B TO DIP`;
    case LR_NOTE.fish: return `GOT ONE! +${n} MON`;
    case LR_NOTE.missed: return n > 0 ? `MISSED! ${n} DIP${n > 1 ? 'S' : ''} LEFT` : 'THE PAPER TORE';
    case LR_NOTE.frozen: return 'FROZEN! WIGGLE FREE';
    default: return '';
  }
}

/** The run's stages, in order. */
export const LR_STAGES: readonly LrLevel[] = LR_STAGE_MAPS.map(compileStage);

/** The stage the state is on. */
export const levelOf = (s: LrState): LrLevel => LR_STAGES[s.stage]!;

const at = (lv: LrLevel, col: number, row: number): string => lv.map[row]?.[col] ?? '.';

/** Walls and the ground (and ice; the castle's turning walls, its spear
 *  floors and its plates): nothing passes. Off either end of the stage too.
 *  A shut portcullis is a wall as well, but that's the state's (shutOut). */
export function isSolid(lv: LrLevel, col: number, row: number): boolean {
  if (col < 0 || col >= lv.cols) return true;
  const c = at(lv, col, row);
  return c === '#' || c === 'B' || c === '_' || c === '|' || c === 'A' || c === 'P';
}

/** Ice: solid, and slippery underfoot. */
export const isIce = (lv: LrLevel, col: number, row: number): boolean => at(lv, col, row) === '_';

/** The hot spring's water (a town's): a tile deep, hearts back for whoever sits in it. */
export const isSpring = (lv: LrLevel, col: number, row: number): boolean => at(lv, col, row) === 'Y';

/** Bridges, roofs and bamboo poles: stood on from above, jumped through
 *  from below. */
export function isLedge(lv: LrLevel, col: number, row: number): boolean {
  const c = at(lv, col, row);
  return c === '=' || c === '^' || c === '-';
}

// ── State ────────────────────────────────────────────────────────────────────

export interface LrPlayer {
  /** On the road (the seat is held). */
  on: boolean;
  /** Top-left of the body, in SUB. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: 1 | -1;
  ground: boolean;
  hp: number;
  /** Frames left of not being hurt again (blinking). */
  hurt: number;
  /** Frames left of reeling from a hit: no walking, jumping or swinging. */
  reel: number;
  /** Frames left of the staff's swing (0: not swinging). */
  swing: number;
  /** Frames before the staff (or a thrown star, on foot) is ready again. */
  cool: number;
  /** On a kite: frames before B held throws the next star. The staff
   *  doesn't wait for it. */
  fire: number;
  /** Knocked out: frames until back on their feet (0: up). */
  ko: number;
  /** Frames the seat has been empty. */
  away: number;
  /** Frames left of dropping through ledges. */
  drop: number;
  /** Walk cycle, frames of walking. */
  step: number;
  score: number;
  /** Last frame's pad: presses count on the frame they start. */
  pad: number;
  /** Frames left of their seat's tag over their head (just dropped in). */
  tag: number;
  /** Mon in their purse: coins picked up, prizes; spent in towns. */
  purse: number;
  /** The gear they wear (LR_GEAR bits). */
  gear: number;
  /** What they're told over their head (LR_NOTE), its number, frames left. */
  note: number;
  noteN: number;
  noteT: number;
  /** Dips left in the paper scoop they hold at the goldfish tub (0: none). */
  scoop: number;
  /** Frozen solid by a snow spirit's breath: frames left (0: not). */
  ice: number;
}

export type LrEnemyKind =
  | 'oni' | 'lantern' | 'kasa' | 'kappa' | 'carp' | 'wisp' | 'tanuki' | 'icicle' | 'yuki' | 'crow' | 'tengu' | 'cloud';

export interface LrEnemy {
  kind: LrEnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: 1 | -1;
  /** On its feet. In the sky: a crow that has turned at someone (it cawed),
   *  a tengu that has reached its post ahead of the group. */
  ground: boolean;
  hp: number;
  /** Frames of being knocked back after a hit (no walking, no hitting). */
  stun: number;
  /** Frames left of going up in smoke (0: alive). */
  dying: number;
  gone: boolean;
  /** A per-enemy timer: the ghost's bob, the umbrella's hop, a kappa's
   *  or a carp's wait in the water, a tanuki's time out of its disguise, an
   *  icicle's shaking (0 until someone walks under it), a snow spirit's
   *  breaths, a crow's flaps, a tengu's time at its post (its fan), a
   *  thundercloud's flashes (cloudPhase). */
  t: number;
  /** Where a lantern ghost or a wisp floats around, where a kappa or a carp
   *  waits in the water, and the height a crow, a tengu or a cloud flies
   *  at (SUB). */
  homeY: number;
  /** Hidden: a kappa or a carp waiting in the water, a tanuki sitting as a
   *  coin, an icicle still hanging (it can't hit or be hit). */
  wet: boolean;
}

export interface LrItem {
  kind: 'coin' | 'rice';
  /** Centre, in SUB. */
  x: number;
  y: number;
  taken: boolean;
  /** A coin a beaten yokai dropped: frames left before it goes (absent
   *  for the map's own items, which stay until taken). */
  t?: number;
}

/** A score rising off whatever earned it. */
export interface LrPop {
  x: number;
  y: number;
  points: number;
  seat: number;
  t: number;
}

/** Where a player dropped in or stepped away: a puff in their colour. */
export interface LrPuff {
  /** Centre, in SUB. */
  x: number;
  y: number;
  seat: number;
  t: number;
}

export type LrBossStage = 'wait' | 'enter' | 'fight' | 'dying' | 'done';
export type LrBossMove =
  /** The Great Lantern's: */
  | 'drift' | 'spit' | 'shake' | 'fall' | 'dazed' | 'rise'
  /** The River Lord's (and 'dazed'): */
  | 'lurk' | 'leap' | 'spout' | 'beach' | 'slip'
  /** The Old Tanuki's (and 'dazed'): */
  | 'hop' | 'drum' | 'kettle'
  /** The Snow Daruma's (and 'dazed'): */
  | 'stand' | 'throw' | 'tuck' | 'roll' | 'blizzard'
  /** The Thunder Drummer's (and 'dazed'): */
  | 'float' | 'beat' | 'zap' | 'rain'
  /** The Wind-up Samurai's ('dazed': its spring run down): */
  | 'march' | 'raise' | 'slash' | 'wind';

/** The stage's boss: the Great Lantern at the shrine, the River Lord in
 *  the deep pool, the Old Tanuki in the bamboo's clearing, the Snow Daruma
 *  on the summit, the Thunder Drummer in the storm's eye; in the castle's
 *  great hall, brass copies of three of them one after another, then the
 *  Wind-up Samurai (LrLevel.lineup). */
export interface LrBoss {
  kind: LrBossKind;
  /** Waiting for the group, coming, fighting, going down, gone. */
  stage: LrBossStage;
  move: LrBossMove;
  /** Top-left, in SUB. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  /** Frames left of the stage (enter, dying, the gate opening once done)
   *  or of the move. */
  t: number;
  /** Frames until a staff can hit it again (it flashes). */
  hurt: number;
  face: 1 | -1;
  /** Its float's bob, frames (the Thunder Drummer's sway while it floats). */
  wob: number;
  /** The Great Lantern's drifts so far (odd ones end in fire, even ones in
   *  a slam); the River Lord's dives (a leap, a spout, a beaching in turn);
   *  the Old Tanuki's hops (every third ends in its drum or its kettles);
   *  the Snow Daruma's turns (snowballs, a roll, a blizzard in turn); the
   *  Thunder Drummer's (its drums, its beam, its rain in turn). */
  round: number;
  /** The Old Tanuki's teakettle trick while it hides (kettlesOf): the order
   *  the kettles go out in and which fake swaps with it (bits 0-3), and the
   *  fakes knocked over (bits 4 and 5). 0 otherwise. */
  trick: number;
  /** Which of the stage's lineup it is (LrLevel.lineup): 0 but in the
   *  castle's gauntlet. */
  order: number;
}

/** The Great Lantern's fire in the air, the flames where it lands, a slam's
 *  shock waves, the River Lord's bubbles rolling along the deck, a snow
 *  spirit's frosty breath, the Snow Daruma's snowballs and icicles, a
 *  tengu's gale and leaves, the Thunder Drummer's sparks and bolts, and the
 *  Wind-up Samurai's blade running along the floor. */
export interface LrShot {
  kind: 'fire' | 'flame' | 'wave' | 'bubble' | 'frost' | 'snowball' | 'icicle' | 'gale' | 'leaf' | 'spark' | 'bolt'
    | 'blade';
  /** Top-left, in SUB. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Frames left (flames, waves, bubbles, frost, gales, leaves, sparks, and
   *  a bolt's warning then its strike); a fire, a snowball or an icicle is 0
   *  in the air and -1 once spent (on someone, or the ground). */
  t: number;
}

/** A shuriken from a player's pouch (LR_GEAR.pouch), or from a kite, flying level. */
export interface LrStar {
  /** Top-left, in SUB. */
  x: number;
  y: number;
  vx: number;
  /** Whose: they score what it hits. */
  seat: number;
  /** Frames left. */
  t: number;
}

/** A town's goings-on: the far gate's count and the Daruma Dash. */
export interface LrTown {
  /** Frames until the group goes on by the far gate; -1 until one of them reaches it. */
  leave: number;
  /** Frames left of the daruma's turn: its back to the racers (chanting),
   *  or watching them. */
  darT: number;
  watch: boolean;
  /** Seats in the race now, and seats that have won it this visit (bits). */
  racing: number;
  won: number;
  /** The goldfish tub's fish: frames until each is back in it after it was
   *  caught (0: swimming). The first is the golden one. */
  fish: number[];
}

export interface LrState {
  v: typeof LR_REV;
  frame: number;
  phase: 'play' | 'clear';
  /** Frames left of the STAGE CLEAR card. */
  phaseT: number;
  /** The stage being played: its index in LR_STAGES. */
  stage: number;
  /** Frames left of the stage's name card, over the start of play. */
  intro: number;
  /** Times the whole run (every stage) has been cleared. */
  laps: number;
  /** The camera's left edge, in px. */
  cam: number;
  /** Sixteenths of a px past `cam`, while the picture moves on its own. */
  camSub: number;
  rng: number;
  players: LrPlayer[];
  enemies: LrEnemy[];
  items: LrItem[];
  pops: LrPop[];
  puffs: LrPuff[];
  boss: LrBoss;
  shots: LrShot[];
  /** The town's goings-on (idle on a stage). */
  town: LrTown;
  /** The stone lanterns lit on a dark stage: bits, in LrLevel.lamps' order. */
  lit: number;
  /** The players' shuriken in the air (KITE_STARS each in the sky, else one). */
  stars: LrStar[];
  /** On a windy stage: frames into the gusts' round (gustOf), and the way
   *  the coming or blowing gust goes. */
  gust: number;
  gustDir: 1 | -1;
  /** In the castle: frames each portcullis (LrLevel.doors) is held up for
   *  yet (0: it drops), how far up each is (GATE_LIFT: all the way, and out
   *  of the way), and frames each turning wall (LrLevel.revolvers) has left
   *  of its turn. */
  gates: number[];
  lifts: number[];
  spins: number[];
}

// ── Cues: what a frame did that makes a sound ────────────────────────────────

export type LrCueKind =
  /** A player jumps, drops through a ledge, or swings the staff. */
  | 'jump' | 'drop' | 'swing'
  /** The staff lands on a yokai; a yokai goes up in smoke. */
  | 'hit' | 'beaten'
  /** A coin; a rice ball eaten for a heart; one eaten at full hearts, for points. */
  | 'coin' | 'heal' | 'bonus'
  /** A player loses a heart; loses their last one; falls into the river or a gap. */
  | 'hurt' | 'ko' | 'fall'
  /** Something goes into the river or leaps out of it: a player, a kappa, a
   *  carp, the River Lord. */
  | 'splash'
  /** A puff of smoke: someone drops in, steps away, or comes back. */
  | 'puff'
  /** The Great Lantern: comes down, spits fire, trembles before a slam, lands,
   *  takes a hit, burns out; then the gate's seal falls. */
  | 'boss-enter' | 'boss-fire' | 'boss-shake' | 'boss-slam' | 'boss-hit' | 'boss-down' | 'gate'
  /** In a town: gear bought; not enough mon (or nothing to do); the iron
   *  helmet takes a hit and breaks. */
  | 'buy' | 'nope' | 'clang'
  /** The Daruma Dash: the daruma turns round to look; a racer caught moving;
   *  a racer reaches it (and a great blessing). */
  | 'turn' | 'caught' | 'win'
  /** In the dark: a stone lantern lit; a tanuki drops its disguise (or the
   *  Old Tanuki takes one up); the Old Tanuki drums its belly. */
  | 'light' | 'trick' | 'drum'
  /** On the pass: a gust coming (or the Snow Daruma's blizzard); a snow
   *  spirit's breath; a player frozen solid; the ice broken; an icicle or a
   *  snowball shattering. */
  | 'gust' | 'breath' | 'freeze' | 'thaw' | 'shatter'
  /** A shuriken thrown; the paper scoop dipped at the goldfish tub. */
  | 'star' | 'dip'
  /** In the sky: a crow turns at someone; a tengu waves its fan; lightning
   *  strikes (a cloud's or the Thunder Drummer's); its beam goes off. */
  | 'caw' | 'fan' | 'thunder' | 'zap'
  /** In the castle: a turning wall spins; a plate goes down underfoot; a
   *  portcullis drops shut; spears thrust up; the Wind-up Samurai's step,
   *  its key winding it back up, its blade. */
  | 'spin' | 'plate' | 'shut' | 'spear' | 'clank' | 'wind' | 'slash'
  /** The road is cleared; the run's last stage is (THE END). */
  | 'clear' | 'end';

export interface LrCue {
  kind: LrCueKind;
  /** Where along the road, px: the sound chip pans it across the two tubes. */
  x: number;
}

/** The frame's cue list while a frame runs with one (stepLanternRoad). */
let cues: LrCue[] | null = null;

function cue(kind: LrCueKind, xSub: number): void {
  if (cues) cues.push({ kind, x: xSub >> 4 });
}

// ── Bodies ───────────────────────────────────────────────────────────────────

const ENEMY_BOX: Readonly<Record<LrEnemyKind, { w: number; h: number; hp: number; points: number }>> = {
  oni: { w: 12 * SUB, h: 16 * SUB, hp: 2, points: 100 },
  lantern: { w: 12 * SUB, h: 14 * SUB, hp: 1, points: 150 },
  kasa: { w: 12 * SUB, h: 18 * SUB, hp: 2, points: 200 },
  kappa: { w: 12 * SUB, h: 14 * SUB, hp: 2, points: 150 },
  carp: { w: 16 * SUB, h: 10 * SUB, hp: 1, points: 100 },
  wisp: { w: 10 * SUB, h: 12 * SUB, hp: 1, points: 100 },
  tanuki: { w: 14 * SUB, h: 14 * SUB, hp: 2, points: 200 },
  icicle: { w: 8 * SUB, h: 16 * SUB, hp: 1, points: 50 },
  yuki: { w: 12 * SUB, h: 18 * SUB, hp: 2, points: 200 },
  crow: { w: 14 * SUB, h: 10 * SUB, hp: 1, points: 100 },
  tengu: { w: 16 * SUB, h: 22 * SUB, hp: 3, points: 300 },
  cloud: { w: 40 * SUB, h: 16 * SUB, hp: 1, points: 0 },
};

/** The kinds that fly in the sky: they sit in the middle of their tile. */
const isSkyKind = (kind: LrEnemyKind): boolean => kind === 'crow' || kind === 'tengu' || kind === 'cloud';

/** The kinds that live in the river: they wait in the water, leap out, and
 *  go back in when they fall in. */
const isWaterKind = (kind: LrEnemyKind): boolean => kind === 'kappa' || kind === 'carp';
/** The kinds that start hidden: in the water, sitting as a coin, or (an
 *  icicle) hanging out of reach. */
const startsHidden = (kind: LrEnemyKind): boolean => isWaterKind(kind) || kind === 'tanuki' || kind === 'icicle';
/** Where a kappa or a carp waits: its top just under the surface (px). */
const WATER_WAIT_Y = LR_WATER_Y - 4;
/** Frames a kappa or a carp waits in the water before it can leap again. */
export const WET_WAIT = 60;
/** A kappa leaps at a player this close (px across), landing in about AIR frames. */
const KAPPA_REACH = 150;
const KAPPA_LEAP = 72;
const KAPPA_AIR = 32;
const KAPPA_WALK = 10;
/** A carp leaps at a player this close (px across), high, in an arc. */
const CARP_REACH = 110;
const CARP_LEAP = 84;
const CARP_GRAVITY = 3;
/** A wisp drifts at a player this close (px across), SUB a frame across
 *  and up or down. */
const WISP_REACH = 160;
const WISP_DRIFT = 5;
const WISP_CLIMB = 3;
/** A tanuki sitting as a coin gives itself away to a player this close
 *  (px, middle to middle), hops up out of it, and runs at them. */
const TANUKI_NOTICE_X = 28;
const TANUKI_NOTICE_Y = 32;
const TANUKI_REVEAL_HOP = 56;
const TANUKI_RUN = 14;
const TANUKI_HOP = 60;
/** An icicle starts to shake once a player's middle is this near its own
 *  (px across) and below it; it falls ICICLE_SHAKE frames later. */
const ICICLE_NOTICE = 20;
export const ICICLE_SHAKE = 30;
/** A snow spirit drifts at a player this close (px across), SUB a frame
 *  across and up or down, keeping a little over their head. */
const YUKI_REACH = 170;
const YUKI_DRIFT = 4;
const YUKI_CLIMB = 2;
const YUKI_OVER = 20 * SUB;
/** Every YUKI_BREATH frames it breathes frost at a player this close (px
 *  across), drawing its breath for YUKI_TELL frames first. The frost gets
 *  where they were in FROST_AIM frames and lasts FROST_FRAMES. */
export const YUKI_BREATH = 160;
export const YUKI_TELL = 30;
const YUKI_BREATH_REACH = 120;
const FROST_AIM = 40;
export const FROST_FRAMES = 90;
/** Frozen solid: frames until the ice lets go on its own; a press of any
 *  button takes ICE_MASH off, a friend's staff ICE_SMASH. */
export const FREEZE_FRAMES = 300;
export const ICE_MASH = 8;
export const ICE_SMASH = 100;
/** For breaking a friend out. */
export const ICE_FREE_POINTS = 100;

export function enemyBox(kind: LrEnemyKind): { w: number; h: number } {
  return ENEMY_BOX[kind];
}

export const LR_PLAYER_W = PLAYER_W;
export const LR_PLAYER_H = PLAYER_H;
/** Frames a player stays on the road after their seat's PRESENT bit goes. */
export const LR_AWAY_FRAMES = AWAY_FRAMES;

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ground: boolean;
}

/** Move across, stopping at walls. True if it hit one. */
function moveX(lv: LrLevel, b: Body, w: number, h: number, dx: number): boolean {
  if (dx === 0) return false;
  b.x += dx;
  const top = b.y >> 8;
  const bottom = (b.y + h - 1) >> 8;
  if (dx > 0) {
    const col = (b.x + w - 1) >> 8;
    for (let row = top; row <= bottom; row++) {
      if (isSolid(lv, col, row)) {
        b.x = col * TILE_SUB - w;
        return true;
      }
    }
  } else {
    const col = b.x >> 8;
    for (let row = top; row <= bottom; row++) {
      if (isSolid(lv, col, row)) {
        b.x = (col + 1) * TILE_SUB;
        return true;
      }
    }
  }
  return false;
}

/** Move up or down, landing on the ground and on ledges (unless dropping
 *  through them) and bumping heads on the solid. */
function moveY(lv: LrLevel, b: Body, w: number, h: number, dy: number, dropping: boolean): void {
  const left = b.x >> 8;
  const right = (b.x + w - 1) >> 8;
  if (dy > 0) {
    const before = (b.y + h - 1) >> 8;
    b.y += dy;
    const row = (b.y + h - 1) >> 8;
    b.ground = false;
    for (let col = left; col <= right; col++) {
      if (isSolid(lv, col, row) || (!dropping && row > before && isLedge(lv, col, row) && !isSolid(lv, col, row))) {
        b.y = row * TILE_SUB - h;
        b.vy = 0;
        b.ground = true;
        return;
      }
    }
  } else if (dy < 0) {
    b.y += dy;
    b.ground = false;
    const row = b.y >> 8;
    if (row < 0) return;
    for (let col = left; col <= right; col++) {
      if (isSolid(lv, col, row)) {
        b.y = (row + 1) * TILE_SUB;
        b.vy = 0;
        return;
      }
    }
  }
}

/** Is there floor (ground or a ledge) right under this spot (SUB)? */
function floorAt(lv: LrLevel, x: number, feetY: number): boolean {
  const col = x >> 8;
  const row = feetY >> 8;
  return isSolid(lv, col, row) || isLedge(lv, col, row);
}

const overlaps = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean =>
  ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;

// ── The boat ─────────────────────────────────────────────────────────────────
//
// Its parts (the deck, the cabin roof) are one-way floors that move with
// the picture, so where they are is a function of the camera and the frame,
// not state of their own. Whoever stands on one moves with it.

/** How far the boat rocks over rapids, SUB either way. */
const RAPIDS_ROCK = 3 * SUB;
/** A one-way floor catches feet up to this far below its top (it may
 *  have risen past them as it rocked). */
const RAFT_CATCH = 4 * SUB;
const NO_RAFTS: readonly LrRaft[] = [];

/** The rock of a deck spanning `x`..`x + w` (SUB): more of it over rapids, more rock. */
function rapidsRock(lv: LrLevel, x: number, w: number, frame: number): number {
  const c0 = Math.max(0, x >> 8);
  const c1 = Math.min(lv.cols - 1, (x + w - 1) >> 8);
  let n = 0;
  for (let c = c0; c <= c1; c++) if (lv.rapids[c]) n++;
  if (n === 0) return 0;
  return bob(frame, 32, ((RAPIDS_ROCK * n) / (c1 - c0 + 1)) | 0);
}

/** The boat's parts with the camera at `cam` px and `camSub`, on `frame`. */
export function raftsAt(lv: LrLevel, cam: number, camSub: number, frame: number): readonly LrRaft[] {
  if (lv.rafts.length === 0) return NO_RAFTS;
  const dx = cam * SUB + camSub;
  const deck = lv.rafts[0]!;
  const dy = rapidsRock(lv, deck.x + dx, deck.w, frame);
  return lv.rafts.map((r) => ({ x: r.x + dx, y: r.y + dy, w: r.w }));
}

/** The boat's parts now. */
export const raftsOf = (s: LrState): readonly LrRaft[] => raftsAt(levelOf(s), s.cam, s.camSub, s.frame);

/** The part a body stands on, or -1. */
function standingOn(rafts: readonly LrRaft[], b: Body, w: number, h: number): number {
  if (!b.ground) return -1;
  const feet = b.y + h;
  for (let i = 0; i < rafts.length; i++) {
    const r = rafts[i]!;
    if (feet === r.y && b.x < r.x + r.w && r.x < b.x + w) return i;
  }
  return -1;
}

/** Feet coming down onto a part's top land on it; one dropping through the
 *  cabin roof only lands on the deck (the first part). */
function landOnRafts(rafts: readonly LrRaft[], b: Body, w: number, h: number, prevFeet: number, dropping = false): void {
  if (b.vy < 0) return;
  const feet = b.y + h;
  for (let i = 0; i < (dropping ? Math.min(1, rafts.length) : rafts.length); i++) {
    const r = rafts[i]!;
    if (b.x < r.x + r.w && r.x < b.x + w && prevFeet <= r.y + RAFT_CATCH && feet >= r.y) {
      b.y = r.y - h;
      b.vy = 0;
      b.ground = true;
      return;
    }
  }
}

/** Has a body (top `y`, height `h`, SUB) gone into the water or off the bottom? */
function sunk(lv: LrLevel, y: number, h: number): boolean {
  return lv.rafts.length > 0 ? y + h > SINK_Y * SUB : y > LR_ROWS * TILE_SUB;
}

// ── Randomness (seeded, integer: mulberry32) ─────────────────────────────────

function nextRandom(s: LrState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

// ── A new road ───────────────────────────────────────────────────────────────

/** Every yokai on a stage where the map puts it; from the second lap on,
 *  each takes another hit (two from the third), but for an icicle or a
 *  thundercloud. */
function spawnEnemies(lv: LrLevel, laps = 0): LrEnemy[] {
  const tougher = Math.min(2, laps);
  const out: LrEnemy[] = [];
  for (let row = 0; row < LR_ROWS; row++) {
    for (let col = 0; col < lv.cols; col++) {
      const c = at(lv, col, row);
      const kind: LrEnemyKind | null = c === 'w' ? 'oni' : c === 'g' ? 'lantern' : c === 'h' ? 'kasa'
        : c === 'k' ? 'kappa' : c === 'f' ? 'carp' : c === 'i' ? 'wisp' : c === 't' ? 'tanuki'
        : c === 'v' ? 'icicle' : c === 'y' ? 'yuki' : c === 'x' ? 'crow' : c === 'j' ? 'tengu' : c === 'q' ? 'cloud' : null;
      if (!kind) continue;
      const box = ENEMY_BOX[kind];
      const wet = startsHidden(kind);
      const x = col * TILE_SUB + ((TILE_SUB - box.w) >> 1);
      // A tanuki sits where a coin would, in the middle of its tile; an
      // icicle hangs from the top of its tile (under whatever is above).
      const y = isWaterKind(kind) ? WATER_WAIT_Y * SUB
        : kind === 'tanuki' || isSkyKind(kind) ? row * TILE_SUB + ((TILE_SUB - box.h) >> 1)
        : kind === 'icicle' ? row * TILE_SUB : (row + 1) * TILE_SUB - box.h;
      out.push({
        kind, x, y, vx: 0, vy: 0, face: -1, ground: false,
        hp: box.hp + (kind === 'icicle' || kind === 'cloud' ? 0 : tougher), stun: 0, dying: 0, gone: false,
        t: kind === 'icicle' ? 0 : (col * 7 + row * 13) & 63, homeY: y, wet,
      });
    }
  }
  // Left to right, so every copy updates them in the same order.
  out.sort((a, b) => a.x - b.x || a.y - b.y);
  return out;
}

function spawnItems(lv: LrLevel): LrItem[] {
  const out: LrItem[] = [];
  for (let col = 0; col < lv.cols; col++) {
    for (let row = 0; row < LR_ROWS; row++) {
      const c = at(lv, col, row);
      if (c !== 'c' && c !== 'o') continue;
      out.push({ kind: c === 'c' ? 'coin' : 'rice', x: col * TILE_SUB + (TILE_SUB >> 1), y: row * TILE_SUB + (TILE_SUB >> 1), taken: false });
    }
  }
  return out;
}

function newPlayer(): LrPlayer {
  return {
    on: false, x: 0, y: 0, vx: 0, vy: 0, face: 1, ground: false, hp: MAX_HP, hurt: 0, reel: 0, swing: 0, cool: 0, fire: 0,
    ko: 0, away: 0, drop: 0, step: 0, score: 0, pad: 0, tag: 0, purse: 0, gear: 0, note: 0, noteN: 0, noteT: 0,
    scoop: 0, ice: 0,
  };
}

/** The goldfish in a town's tub (LrTown.fish). */
export const FISH_COUNT = 5;

const newTown = (): LrTown => ({ leave: -1, darT: 0, watch: false, racing: 0, won: 0, fish: new Array<number>(FISH_COUNT).fill(0) });

/** The road at its first frame. `seed` is the match's (every copy uses the
 *  same one); `stage` is where the run starts (the first, unless a test
 *  wants another). */
export function createLanternRoad(seed: number, stage = 0): LrState {
  const first = Math.max(0, Math.min(LR_STAGES.length - 1, stage | 0));
  const lv = LR_STAGES[first]!;
  return {
    v: LR_REV, frame: 0, phase: 'play', phaseT: 0, stage: first, intro: INTRO_FRAMES, laps: 0, cam: 0, camSub: 0,
    rng: seed | 0,
    players: Array.from({ length: LR_SEATS }, newPlayer),
    enemies: spawnEnemies(lv),
    items: spawnItems(lv),
    pops: [],
    puffs: [],
    boss: newBoss(lv),
    shots: [],
    town: newTown(),
    lit: 0,
    stars: [],
    gust: 0,
    gustDir: -1,
    gates: lv.doors.map(() => 0),
    lifts: lv.doors.map(() => 0),
    spins: lv.revolvers.map(() => 0),
  };
}

// ── Players ──────────────────────────────────────────────────────────────────

/** A place to stand near `px` (a column with floor and room above it),
 *  searched outward from there; the body's top-left in SUB. */
export function safeSpot(lv: LrLevel, px: number): { x: number; y: number } {
  const start = Math.max(0, Math.min(lv.cols - 1, (px / LR_TILE) | 0));
  for (let k = 0; k < lv.cols; k++) {
    const col = start + (k & 1 ? (k + 1) >> 1 : -(k >> 1));
    if (col < 0 || col >= lv.cols) continue;
    for (let row = 2; row < LR_ROWS; row++) {
      // Not on a turning wall's top, nor under a portcullis.
      if ((isSolid(lv, col, row) || isLedge(lv, col, row)) && !isSolid(lv, col, row - 1) && !isSolid(lv, col, row - 2)
        && !isLedge(lv, col, row - 1) && at(lv, col, row - 1) !== 'H' && at(lv, col, row) !== '|') {
        return { x: col * TILE_SUB + ((TILE_SUB - PLAYER_W) >> 1), y: row * TILE_SUB - PLAYER_H };
      }
    }
  }
  return { x: start * TILE_SUB, y: 0 };
}

/** Where a player comes back on the road, px: at the town gate (a step
 *  apart by seat) while the picture is still there, else beside the others
 *  who are up, else the middle of the picture; in the dark, back from a
 *  knock-out with nobody else up, at the last stone lantern lit. In the
 *  castle, never past a portcullis that's down or a turning wall from the
 *  others (or, alone, from where they fell). */
function placeX(s: LrState, seat: number, fromKo = false): number {
  if (s.cam === 0) return 40 + seat * 20;
  let sum = 0;
  let n = 0;
  for (let k = 0; k < LR_SEATS; k++) {
    const o = s.players[k]!;
    if (k === seat || !isUp(o)) continue;
    sum += (o.x + (PLAYER_W >> 1)) >> 4;
    n++;
  }
  const lv = levelOf(s);
  if (n === 0 && fromKo && lv.dark && s.boss.stage === 'wait') {
    // In the dark with nobody else up: back at the last stone lantern lit
    // (or the stage's start), and the picture follows them there.
    return checkpointX(s, lv) + (seat * 2 - 3) * 10;
  }
  const at = n > 0 ? ((sum / n) | 0) + (seat * 2 - 3) * 10 : s.cam + (LR_VIEW_W >> 1) + (seat - 2) * 24 + 12;
  const x = Math.max(s.cam + 24, Math.min(s.cam + LR_VIEW_W - 24, at));
  if (lv.doors.length === 0 && lv.revolvers.length === 0) return x;
  const p = s.players[seat]!;
  const from = n > 0 ? (sum / n) | 0 : fromKo ? (p.x + (PLAYER_W >> 1)) >> 4 : x;
  return sameSide(s, lv, x, from);
}

/** `x` (px) brought back to `from`'s side of any portcullis that's down,
 *  and any turning wall, between them (into the tile beside it). */
function sameSide(s: LrState, lv: LrLevel, x: number, from: number): number {
  const bars = lv.revolvers.map((w) => w.col);
  lv.doors.forEach((d, i) => {
    if (gateShut(s, i)) bars.push(d.col);
  });
  for (const col of bars) {
    const x0 = col * LR_TILE;
    const x1 = x0 + LR_TILE;
    if (from < x0 + (LR_TILE >> 1)) {
      if (x >= x0) x = x0 - (LR_TILE >> 1);
    } else if (x < x1) {
      x = x1 + (LR_TILE >> 1);
    }
  }
  return x;
}

/** A dark stage's checkpoint: the furthest stone lantern lit, else the
 *  stage's start, px. */
function checkpointX(s: LrState, lv: LrLevel): number {
  for (let i = lv.lamps.length - 1; i >= 0; i--) if (s.lit & (1 << i)) return lv.lamps[i]!;
  return 40;
}

/** Somewhere to stand near `px`: on the boat's deck where there is one; in
 *  the sky, somewhere to fly (skyY). */
function spotNear(s: LrState, px: number, seat = 0): { x: number; y: number } {
  const lv = levelOf(s);
  if (lv.flight) return { x: px * SUB - (PLAYER_W >> 1), y: skyY(s, seat) };
  if (lv.rafts.length === 0) return safeSpot(lv, px);
  const deck = raftsOf(s)[0]!;
  const x = Math.max(deck.x + 4 * SUB, Math.min(deck.x + deck.w - 4 * SUB - PLAYER_W, px * SUB - (PLAYER_W >> 1)));
  return { x, y: deck.y - PLAYER_H };
}

/** Back on the road, in a puff of smoke, with their seat's tag over them.
 *  Brought back out of the picture (at a stone lantern behind it), the
 *  picture goes back with them. */
function placePlayer(s: LrState, seat: number, fromKo = false): void {
  const p = s.players[seat]!;
  const x = placeX(s, seat, fromKo);
  if (x < s.cam + 24 || x > s.cam + LR_VIEW_W - 24) {
    const lv = levelOf(s);
    s.cam = Math.max(0, Math.min(lv.w - LR_VIEW_W, x - (LR_VIEW_W >> 2)));
    s.camSub = 0;
  }
  const spot = spotNear(s, x, seat);
  p.x = spot.x;
  p.y = spot.y;
  p.vx = 0;
  p.vy = 0;
  p.ground = false;
  p.swing = 0;
  p.cool = 0;
  p.fire = 0;
  p.drop = 0;
  p.reel = 0;
  p.ice = 0;
  p.tag = TAG_FRAMES;
  addPuff(s, p, seat);
}

/** Someone stepped up to the seat: a new player, from zero (in a town,
 *  not in the race, and free to win it whoever won it from this seat). */
function startPlayer(s: LrState, seat: number): void {
  const p = s.players[seat]!;
  s.town.racing &= ~(1 << seat);
  s.town.won &= ~(1 << seat);
  p.on = true;
  p.score = 0;
  p.purse = 0;
  p.gear = 0;
  p.note = 0;
  p.noteN = 0;
  p.noteT = 0;
  p.scoop = 0;
  p.hp = MAX_HP;
  p.ko = 0;
  p.away = 0;
  p.hurt = RESPAWN_SAFE;
  p.face = 1;
  placePlayer(s, seat);
}

/** Up: on the road and not knocked out. */
export const isUp = (p: LrPlayer): boolean => p.on && p.ko === 0;

function hurtPlayer(p: LrPlayer, fromLeft: boolean): void {
  if (p.gear & LR_GEAR.helmet.bit) {
    // The iron helmet takes the blow, and breaks: knocked back, no heart lost.
    p.gear &= ~LR_GEAR.helmet.bit;
    p.hurt = HURT_FRAMES;
    p.reel = REEL_FRAMES;
    p.swing = 0;
    p.vx = fromLeft ? 32 : -32;
    p.vy = -48;
    p.ground = false;
    tell(p, LR_NOTE.broke);
    cue('clang', p.x);
    return;
  }
  p.hp -= 1;
  p.hurt = HURT_FRAMES;
  p.reel = REEL_FRAMES;
  p.swing = 0;
  p.vx = fromLeft ? 32 : -32;
  p.vy = -48;
  p.ground = false;
  if (p.hp <= 0) {
    p.hp = 0;
    p.ko = KO_FRAMES;
    p.vx = 0;
  }
  cue(p.ko > 0 ? 'ko' : 'hurt', p.x);
}

function addPop(s: LrState, x: number, y: number, points: number, seat: number): void {
  s.pops.push({ x, y, points, seat, t: 40 });
  if (s.pops.length > MAX_FX) s.pops.splice(0, s.pops.length - MAX_FX);
}

function addPuff(s: LrState, p: LrPlayer, seat: number): void {
  addPuffAt(s, p.x + (PLAYER_W >> 1), p.y + (PLAYER_H >> 1), seat);
}

/** A puff of smoke in a seat's colour, its middle at x, y (SUB). */
function addPuffAt(s: LrState, x: number, y: number, seat: number): void {
  s.puffs.push({ x, y, seat, t: PUFF_FRAMES });
  if (s.puffs.length > MAX_FX) s.puffs.splice(0, s.puffs.length - MAX_FX);
  cue('puff', x);
}

/** The seat's PRESENT bit: in when it's held, out (in a puff) once it has
 *  been empty a moment. True while the player is on the road. */
function presence(s: LrState, seat: number, pad: number): boolean {
  const p = s.players[seat]!;
  if (pad & PAD_PRESENT) {
    p.away = 0;
    if (!p.on) startPlayer(s, seat);
  } else if (p.on && ++p.away >= AWAY_FRAMES) {
    p.on = false;
    if (p.ko === 0) addPuff(s, p, seat);
    // Their stars go with them: none lands for whoever takes the seat next.
    if (s.stars.some((st) => st.seat === seat)) s.stars = s.stars.filter((st) => st.seat !== seat);
  }
  return p.on;
}

/** Any of these, pressed while frozen, wiggles some of the ice loose. */
const WIGGLE = PAD_A | PAD_B | PAD_UP | PAD_DOWN | PAD_LEFT | PAD_RIGHT;
/** Out of the ice: frames before anything can hurt them again. */
const THAW_SAFE = 40;

function stepPlayer(s: LrState, seat: number, pad: number): void {
  const p = s.players[seat]!;
  const pressed = pad & ~p.pad;
  p.pad = pad;
  if (!presence(s, seat, pad)) return;
  if (p.tag > 0) p.tag--;
  if (p.noteT > 0 && --p.noteT === 0) p.note = 0;
  if (p.ko > 0) {
    if (--p.ko === 0) {
      p.hp = MAX_HP;
      p.hurt = RESPAWN_SAFE;
      placePlayer(s, seat, true);
    }
    return;
  }
  if (p.hurt > 0) p.hurt--;
  if (p.reel > 0) p.reel--;
  if (p.cool > 0) p.cool--;
  if (p.fire > 0) p.fire--;
  if (p.drop > 0) p.drop--;
  const lv = levelOf(s);
  if (lv.flight) {
    stepFlyer(s, seat, pad, pressed);
    return;
  }

  // Frozen solid: no walking, jumping or staff, and held where they are
  // (in mid-air too) until the ice lets go; every press wiggles a little
  // more of it loose.
  const frozen = p.ice > 0;
  if (frozen) {
    p.ice = Math.max(0, p.ice - 1 - (pressed & WIGGLE ? ICE_MASH : 0));
    p.vx = 0;
    p.vy = 0;
    p.swing = 0;
    p.step = 0;
    if (p.ice === 0) thaw(s, seat);
  } else {
    // Walk: accelerate toward the pad's direction (slower mid-swing on the
    // ground; slowly either way on ice).
    const dir = (pad & PAD_RIGHT ? 1 : 0) - (pad & PAD_LEFT ? 1 : 0);
    const knocked = p.reel > 0;
    if (!knocked) {
      const walk = p.gear & LR_GEAR.sandals.bit ? WALK_FAST : WALK;
      const top = p.swing > 0 && p.ground ? walk >> 1 : walk;
      const target = dir * top;
      const accel = p.ground && standsOnIce(lv, p) ? ICE_ACCEL : WALK_ACCEL;
      if (p.vx < target) p.vx = Math.min(target, p.vx + accel);
      else if (p.vx > target) p.vx = Math.max(target, p.vx - accel);
      if (dir !== 0 && p.swing === 0) p.face = dir > 0 ? 1 : -1;
    }
    p.step = p.ground && p.vx !== 0 ? p.step + 1 : 0;

    // Jump, or drop through a ledge with DOWN held.
    if (pressed & PAD_A && p.ground && !knocked) {
      // Down through a bridge, a roof or the boat's cabin roof (never its deck).
      if (pad & PAD_DOWN && (standsOnLedge(lv, p) || standingOn(raftsOf(s), p, PLAYER_W, PLAYER_H) > 0)) {
        p.drop = DROP_FRAMES;
        p.ground = false;
        cue('drop', p.x);
      } else {
        p.vy = -(p.gear & LR_GEAR.sandals.bit ? JUMP_HIGH : JUMP);
        p.ground = false;
        cue('jump', p.x);
      }
    }
    if (!(pad & PAD_A) && p.vy < -JUMP_CUT) p.vy = -JUMP_CUT;
    // B: the staff; with UP held, a shuriken from the pouch; at the
    // goldfish tub with a paper scoop, a dip.
    if (pressed & PAD_B && p.swing === 0 && p.cool === 0 && !knocked) {
      if (p.scoop > 0 && atTub(lv, p)) {
        dipScoop(s, seat);
      } else if (pad & PAD_UP && p.gear & LR_GEAR.pouch.bit && throwStar(s, seat)) {
        p.cool = SWING_COOL;
      } else {
        p.swing = SWING_FRAMES;
        cue('swing', p.x);
      }
    } else if (p.swing > 0 && --p.swing === 0) {
      p.cool = SWING_COOL;
    }
    // UP at a turning wall (in the castle) spins it; at a stall (in a
    // town): buy, rest, draw a fortune, join the race.
    if (pressed & PAD_UP && p.ground && !knocked && !(lv.revolvers.length > 0 && spinWall(s, lv, seat))) {
      useSpot(s, seat);
    }
  }

  const fromX = p.x;
  const onBefore = lv.doors.length > 0 && onAnyPlate(lv, p);
  if (!frozen) {
    p.vy = Math.min(FALL_MAX, p.vy + GRAVITY);
    // The squirrel cape: A held on the way down is a glide.
    if (p.gear & LR_GEAR.cape.bit && pad & PAD_A && !p.ground && p.vy > GLIDE_FALL) p.vy = GLIDE_FALL;
    const prevFeet = p.y + PLAYER_H;
    if (moveX(lv, p, PLAYER_W, PLAYER_H, p.vx)) p.vx = 0;
    // The wind pushes (walls still stop it).
    const push = windOn(s, p);
    if (push !== 0) moveX(lv, p, PLAYER_W, PLAYER_H, push);
    moveY(lv, p, PLAYER_W, PLAYER_H, p.vy, p.drop > 0);
    if (lv.rafts.length > 0 && !p.ground) landOnRafts(raftsOf(s), p, PLAYER_W, PLAYER_H, prevFeet, p.drop > 0);
  }
  // Everyone stays in the picture: its edges are walls.
  const minX = (s.cam + EDGE) * SUB;
  const maxX = (s.cam + LR_VIEW_W - EDGE) * SUB - PLAYER_W;
  if (p.x < minX) {
    p.x = minX;
    if (p.vx < 0) p.vx = 0;
  } else if (p.x > maxX) {
    p.x = maxX;
    if (p.vx > 0) p.vx = 0;
  }
  // A portcullis that's down stops them; a plate clicks down underfoot.
  if (lv.doors.length > 0) {
    if (shutOut(s, lv, p, PLAYER_W, PLAYER_H, fromX)) p.vx = 0;
    if (!onBefore && onAnyPlate(lv, p)) cue('plate', p.x);
  }
  // Into the river or a gap between roofs: a heart, and back on solid
  // ground (out of any ice).
  if (sunk(lv, p.y, PLAYER_H)) {
    if (lv.rafts.length > 0) cue('splash', p.x);
    p.hp -= 1;
    p.hurt = HURT_FRAMES;
    if (p.hp <= 0) {
      p.hp = 0;
      p.ko = KO_FRAMES;
    }
    cue(p.ko > 0 ? 'ko' : 'fall', p.x);
    placePlayer(s, seat);
  }
}

// ── Kite flight ──────────────────────────────────────────────────────────────
//
// In the sky every ninja hangs from a kite: the pad flies them eight ways,
// nothing is solid and nothing falls; the top of the sky, the clouds below
// and the picture's edges hold them in.

/** Where a flyer's body may go, SUB: its top at the highest, and at the
 *  lowest, with its feet in the cloud tops. */
export const SKY_TOP = 28 * SUB;
export const SKY_LOW = 166 * SUB - PLAYER_H;
/** SUB a frame across and up or down (faster in the wind sandals), and how
 *  quickly a kite gets going or stops. */
const FLY = 24;
const FLY_FAST = 32;
const FLY_V = 20;
const FLY_V_FAST = 24;
const FLY_ACCEL = 3;
/** Stars a flyer may have in the air at once, the frames between them
 *  while B is held, and how long one flies: far enough to cross the
 *  picture from its left edge while the picture moves on (3.5 px a frame
 *  across it, not 4.5). */
export const KITE_STARS = 3;
export const KITE_FIRE = 10;
export const KITE_STAR_FRAMES = 150;
/** SUB a frame a tengu's gale blows whoever it catches. */
export const GALE_SHOVE = 24;

/** `v` moved toward `to` by at most `step`. */
const approach = (v: number, to: number, step: number): number => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

/** Seven eighths of `v`, toward zero (a knock-back easing off). */
const ease = (v: number): number => ((v * 7) / 8) | 0;

/** Where a flyer comes in, SUB (the top of their body): one above the
 *  other by seat at the start; else level with the others who are up. */
function skyY(s: LrState, seat: number): number {
  if (s.cam === 0) return (44 + seat * 24) * SUB;
  let sum = 0;
  let n = 0;
  for (let k = 0; k < LR_SEATS; k++) {
    const o = s.players[k]!;
    if (k === seat || !isUp(o)) continue;
    sum += o.y;
    n++;
  }
  const y = n > 0 ? ((sum / n) | 0) + (seat * 2 - 3) * 8 * SUB : (72 + (seat - 2) * 12) * SUB;
  return Math.max(SKY_TOP, Math.min(SKY_LOW, y));
}

/** A frame on a kite: fly toward the pad's way, A swings the staff, B
 *  throws stars (held, one every KITE_FIRE frames, KITE_STARS in the air at
 *  most; the stars keep their own time, so A held B or not swings as soon
 *  as the staff is ready), and a tengu's gale blows them along. */
function stepFlyer(s: LrState, seat: number, pad: number, pressed: number): void {
  const p = s.players[seat]!;
  const knocked = p.reel > 0;
  if (knocked) {
    p.vx = ease(p.vx);
    p.vy = ease(p.vy);
  } else {
    const dx = (pad & PAD_RIGHT ? 1 : 0) - (pad & PAD_LEFT ? 1 : 0);
    const dy = (pad & PAD_DOWN ? 1 : 0) - (pad & PAD_UP ? 1 : 0);
    const fast = (p.gear & LR_GEAR.sandals.bit) !== 0;
    p.vx = approach(p.vx, dx * (fast ? FLY_FAST : FLY), FLY_ACCEL);
    p.vy = approach(p.vy, dy * (fast ? FLY_V_FAST : FLY_V), FLY_ACCEL);
    if (dx !== 0 && p.swing === 0) p.face = dx > 0 ? 1 : -1;
  }
  p.step = 0;
  p.ground = false;
  if (p.swing > 0) {
    if (--p.swing === 0) p.cool = SWING_COOL;
  } else if (pressed & PAD_A && p.cool === 0 && !knocked) {
    p.swing = SWING_FRAMES;
    cue('swing', p.x);
  } else if (pad & PAD_B && p.cool === 0 && p.fire === 0 && !knocked && throwStar(s, seat, KITE_STARS, KITE_STAR_FRAMES)) {
    p.fire = KITE_FIRE;
  }
  p.x += p.vx;
  p.y += p.vy;
  // A tengu's gale carries whoever it catches along with it.
  const gale = SHOT_BOX.gale;
  for (const sh of s.shots) {
    if (sh.kind !== 'gale' || sh.t <= 0 || !overlaps(p.x, p.y, PLAYER_W, PLAYER_H, sh.x, sh.y, gale.w, gale.h)) continue;
    p.x += sh.vx < 0 ? -GALE_SHOVE : GALE_SHOVE;
    break;
  }
  // The top of the sky, the clouds below, and the picture's edges.
  if (p.y < SKY_TOP) {
    p.y = SKY_TOP;
    if (p.vy < 0) p.vy = 0;
  } else if (p.y > SKY_LOW) {
    p.y = SKY_LOW;
    if (p.vy > 0) p.vy = 0;
  }
  const minX = (s.cam + EDGE) * SUB;
  const maxX = (s.cam + LR_VIEW_W - EDGE) * SUB - PLAYER_W;
  if (p.x < minX) {
    p.x = minX;
    if (p.vx < 0) p.vx = 0;
  } else if (p.x > maxX) {
    p.x = maxX;
    if (p.vx > 0) p.vx = 0;
  }
}

/** Gliding on the squirrel cape: falling with A held (the painter spreads it). */
export const isGliding = (p: LrPlayer): boolean =>
  isUp(p) && (p.gear & LR_GEAR.cape.bit) !== 0 && p.ice === 0 && !p.ground && (p.pad & PAD_A) !== 0 && p.vy >= GLIDE_FALL;

/** Standing on ice (any of the tiles under their feet). */
function standsOnIce(lv: LrLevel, p: LrPlayer): boolean {
  const row = (p.y + PLAYER_H) >> 8;
  for (let col = p.x >> 8; col <= (p.x + PLAYER_W - 1) >> 8; col++) if (isIce(lv, col, row)) return true;
  return false;
}

/** Frozen solid by a snow spirit's breath: stuck, and safe, till it breaks. */
function freeze(p: LrPlayer): void {
  p.ice = FREEZE_FRAMES;
  p.vx = 0;
  p.swing = 0;
  p.reel = 0;
  tell(p, LR_NOTE.frozen);
  cue('freeze', p.x);
}

/** Out of the ice. */
function thaw(s: LrState, seat: number): void {
  const p = s.players[seat]!;
  p.ice = 0;
  p.hurt = Math.max(p.hurt, THAW_SAFE);
  if (p.note === LR_NOTE.frozen) {
    p.note = 0;
    p.noteT = 0;
  }
  cue('thaw', p.x);
}

/** Staffs on frozen friends: each swing's first hitting frame knocks a
 *  chunk off the ice, and the smash that breaks it scores. */
function smashIce(s: LrState): void {
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const p = s.players[seat]!;
    if (SWING_FRAMES - p.swing !== SWING_HIT_FROM) continue;
    const staff = staffBox(p);
    if (!staff) continue;
    for (let k = 0; k < LR_SEATS; k++) {
      const q = s.players[k]!;
      if (k === seat || !isUp(q) || q.ice === 0) continue;
      if (!overlaps(staff.x, staff.y, staff.w, staff.h, q.x, q.y, PLAYER_W, PLAYER_H)) continue;
      q.ice = Math.max(0, q.ice - ICE_SMASH);
      cue('hit', q.x);
      if (q.ice === 0) {
        thaw(s, k);
        p.score += ICE_FREE_POINTS;
        addPop(s, q.x + (PLAYER_W >> 1), q.y, ICE_FREE_POINTS, seat);
      }
    }
  }
}

function standsOnLedge(lv: LrLevel, p: LrPlayer): boolean {
  const feet = p.y + PLAYER_H;
  const row = feet >> 8;
  const l = p.x >> 8;
  const r = (p.x + PLAYER_W - 1) >> 8;
  let ledge = false;
  for (let col = l; col <= r; col++) {
    if (isSolid(lv, col, row)) return false;
    if (isLedge(lv, col, row)) ledge = true;
  }
  return ledge;
}

/** The staff's reach while it can hit, or null. */
export function staffBox(p: LrPlayer): { x: number; y: number; w: number; h: number } | null {
  if (!isUp(p) || p.swing === 0) return null;
  const into = SWING_FRAMES - p.swing;
  if (into < SWING_HIT_FROM || into > SWING_HIT_TO) return null;
  const y = p.y + 4 * SUB;
  const h = 14 * SUB;
  const reach = p.gear & LR_GEAR.staff.bit ? LONG_REACH : STAFF_REACH;
  return p.face > 0
    ? { x: p.x + PLAYER_W - 2 * SUB, y, w: reach, h }
    : { x: p.x - reach + 2 * SUB, y, w: reach, h };
}

// ── The camera ───────────────────────────────────────────────────────────────

function stepCamera(s: LrState): void {
  const lv = levelOf(s);
  // On the river the picture moves on its own (scrollStage).
  if (lv.scroll > 0) return;
  // The boss's fight slides the picture onto its arena and holds it there
  // (stragglers are walked along by its left edge).
  const stage = s.boss.stage;
  if (stage === 'enter' || stage === 'fight' || stage === 'dying') {
    s.cam = Math.min(lv.arenaCam, s.cam + CAM_SPEED);
    return;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of s.players) {
    if (!isUp(p)) continue;
    const cx = (p.x + (PLAYER_W >> 1)) >> 4;
    if (cx < lo) lo = cx;
    if (cx > hi) hi = cx;
  }
  if (lo === Infinity) return;
  let target = ((lo + hi) >> 1) - (LR_VIEW_W >> 1);
  target = Math.max(0, Math.min(lv.w - LR_VIEW_W, target));
  // Never so far that someone ends up outside the picture.
  target = Math.min(target, lo - (PLAYER_W >> 5) - EDGE);
  target = Math.max(target, hi + (PLAYER_W >> 5) + EDGE - LR_VIEW_W);
  target = Math.max(0, Math.min(lv.w - LR_VIEW_W, target));
  if (target > s.cam) s.cam = Math.min(target, s.cam + CAM_SPEED);
  else if (target < s.cam) s.cam = Math.max(target, s.cam - CAM_SPEED);
}

/** On the river and in the sky: once the stage's card has gone, the
 *  picture moves on at the stage's pace, carrying the boat (or, in the sky,
 *  every kite: let go of the stick and you keep your place in the picture),
 *  until it reaches the boss's arena. */
function scrollStage(s: LrState): void {
  const lv = levelOf(s);
  if (lv.scroll === 0 || s.intro > 0 || s.cam >= lv.arenaCam) return;
  const from = s.cam * SUB + s.camSub;
  const sub = s.camSub + lv.scroll;
  s.cam = Math.min(lv.arenaCam, s.cam + (sub >> 4));
  s.camSub = s.cam === lv.arenaCam ? 0 : sub & 15;
  if (!lv.flight) return;
  const moved = s.cam * SUB + s.camSub - from;
  for (const p of s.players) if (isUp(p)) p.x += moved;
}

/** Everyone standing on the boat moves with it: `before` is where its
 *  parts were last frame. */
function carryRiders(s: LrState, before: readonly LrRaft[]): void {
  const after = raftsOf(s);
  const carry = (b: Body, w: number, h: number) => {
    const i = standingOn(before, b, w, h);
    if (i < 0) return;
    b.x += after[i]!.x - before[i]!.x;
    b.y += after[i]!.y - before[i]!.y;
  };
  for (const p of s.players) if (isUp(p)) carry(p, PLAYER_W, PLAYER_H);
  for (const e of s.enemies) {
    if (e.gone || e.dying > 0 || e.wet || e.kind === 'lantern' || e.kind === 'carp') continue;
    const box = ENEMY_BOX[e.kind];
    carry(e, box.w, box.h);
  }
}

// ── Enemies ──────────────────────────────────────────────────────────────────

function nearestUp(s: LrState, x: number): LrPlayer | null {
  let best: LrPlayer | null = null;
  let bestD = Infinity;
  for (const p of s.players) {
    if (!isUp(p)) continue;
    const d = Math.abs(p.x - x);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** A bob of ±`amp` over `period` frames (a power of two), integer only. */
function bob(t: number, period: number, amp: number): number {
  const half = period >> 1;
  const k = t & (period - 1);
  const tri = k < half ? k : period - k; // 0 → half → 0
  return ((tri * 2 - half) * amp) / half | 0;
}

function stepEnemy(s: LrState, e: LrEnemy): void {
  if (e.gone) return;
  if (e.dying > 0) {
    if (--e.dying === 0) e.gone = true;
    return;
  }
  const lv = levelOf(s);
  const box = ENEMY_BOX[e.kind];
  const px = e.x >> 4;
  if (px < s.cam - WAKE_MARGIN || px > s.cam + LR_VIEW_W + WAKE_MARGIN) return;
  e.t = (e.t + 1) & 0xffff;
  if (e.stun > 0) e.stun--;

  // The floaters: through everything but a portcullis that's down.
  const floatFrom = e.x;
  if (e.kind === 'lantern') {
    // Floats toward the nearest player, bobbing.
    const target = nearestUp(s, e.x);
    if (e.stun > 0) {
      e.x += e.vx;
      e.vx = (e.vx * 7) >> 3;
    } else if (target) {
      const dx = target.x - e.x;
      e.face = dx < 0 ? -1 : 1;
      if (Math.abs(dx) < 220 * SUB) e.x += e.face * 6;
    }
    e.y = e.homeY + bob(e.t, 128, 12 * SUB);
    if (lv.doors.length > 0) shutOut(s, lv, e, box.w, box.h, floatFrom);
    return;
  }
  if (e.kind === 'wisp' || e.kind === 'yuki') {
    if (e.kind === 'wisp') stepWisp(s, e);
    else stepYuki(s, e);
    if (lv.doors.length > 0) shutOut(s, lv, e, box.w, box.h, floatFrom);
    return;
  }
  if (e.kind === 'icicle') {
    stepIcicle(s, e);
    return;
  }
  if (e.kind === 'crow') {
    stepCrow(s, e);
    return;
  }
  if (e.kind === 'tengu') {
    stepTengu(s, e);
    return;
  }
  if (e.kind === 'cloud') {
    stepCloud(s, e);
    return;
  }
  if (e.wet) {
    if (e.kind === 'tanuki') sitAsCoin(s, e);
    else waitInWater(s, e);
    return;
  }
  if (e.kind === 'carp') {
    // A carp's leap: an arc through everything, and back into the water.
    e.vy = Math.min(FALL_MAX, e.vy + CARP_GRAVITY);
    e.x += e.vx;
    e.y += e.vy;
    if (e.vy > 0 && e.y >= e.homeY) {
      backInWater(e);
      cue('splash', e.x);
    }
    return;
  }

  e.vy = Math.min(FALL_MAX, e.vy + GRAVITY);
  if (e.stun > 0) {
    e.vx = (e.vx * 7) >> 3;
  } else if (e.kind === 'kappa') {
    // On board: it waddles at the nearest player, and waits at an edge.
    if (e.ground) {
      const target = nearestUp(s, e.x);
      if (target) e.face = target.x < e.x ? -1 : 1;
      const ahead = e.face > 0 ? e.x + box.w + 2 * SUB : e.x - 2 * SUB;
      e.vx = floorUnder(s, ahead, e.y + box.h + 2 * SUB) ? e.face * KAPPA_WALK : 0;
    }
  } else if (e.kind === 'tanuki') {
    // Out of its disguise: it runs at the nearest player (waiting at an
    // edge), and hops at them when close.
    if (e.ground) {
      const target = nearestUp(s, e.x);
      if (target) e.face = target.x < e.x ? -1 : 1;
      const ahead = e.face > 0 ? e.x + box.w + 2 * SUB : e.x - 2 * SUB;
      e.vx = floorUnder(s, ahead, e.y + box.h + 2 * SUB) ? e.face * TANUKI_RUN : 0;
      if (target && Math.abs(target.x - e.x) < 56 * SUB && (e.t & 31) === 0) {
        e.vy = -TANUKI_HOP;
        e.ground = false;
      }
    }
  } else if (e.kind === 'oni') {
    e.vx = e.face * 8;
    // Turn round at a ledge's end (or the boat's), too.
    if (e.ground) {
      const ahead = e.face > 0 ? e.x + box.w + 2 * SUB : e.x - 2 * SUB;
      if (!floorUnder(s, ahead, e.y + box.h + 2 * SUB)) e.face = e.face > 0 ? -1 : 1;
    }
  } else {
    // The umbrella hops at the nearest player, every second or so.
    if (e.ground) {
      e.vx = 0;
      if ((e.t & 63) === 0) {
        const target = nearestUp(s, e.x);
        if (target) e.face = target.x < e.x ? -1 : 1;
        e.vx = e.face * 16;
        e.vy = -64 - (nextRandom(s) & 15);
        e.ground = false;
      }
    }
  }
  const prevFeet = e.y + box.h;
  const fromX = e.x;
  if (moveX(lv, e, box.w, box.h, e.vx) && e.stun === 0) e.face = e.face > 0 ? -1 : 1;
  moveY(lv, e, box.w, box.h, e.vy, false);
  if (lv.doors.length > 0 && shutOut(s, lv, e, box.w, box.h, fromX) && e.stun === 0) e.face = e.face > 0 ? -1 : 1;
  if (lv.rafts.length > 0 && !e.ground) landOnRafts(raftsOf(s), e, box.w, box.h, prevFeet);
  if (sunk(lv, e.y, box.h)) {
    // A kappa knocked into the river swims off to try again; the rest are gone.
    if (e.kind === 'kappa') backInWater(e);
    else e.gone = true;
    if (lv.rafts.length > 0) cue('splash', e.x);
  }
}

/** A will-o'-wisp floats through everything (but a portcullis that's down):
 *  at a player who comes near, across and up or down to them, bobbing; a
 *  staff knocks it back. */
function stepWisp(s: LrState, e: LrEnemy): void {
  const box = ENEMY_BOX.wisp;
  if (e.stun > 0) {
    e.x += e.vx;
    e.vx = (e.vx * 7) >> 3;
  } else {
    const target = nearestUp(s, e.x);
    if (target && Math.abs(target.x - e.x) < WISP_REACH * SUB) {
      const dx = target.x + (PLAYER_W >> 1) - (e.x + (box.w >> 1));
      if (dx !== 0) e.face = dx < 0 ? -1 : 1;
      e.x += Math.max(-WISP_DRIFT, Math.min(WISP_DRIFT, dx));
      // Toward their head's height, and never down into the ground.
      e.homeY += Math.max(-WISP_CLIMB, Math.min(WISP_CLIMB, target.y - e.homeY));
      e.homeY = Math.max(16 * SUB, Math.min(STREET_Y - box.h - 8 * SUB, e.homeY));
    }
  }
  e.y = e.homeY + bob(e.t, 64, 4 * SUB);
}

/** A snow spirit floats through everything like a wisp, a little over the
 *  head of whoever it drifts at, and every YUKI_BREATH frames breathes a
 *  frost at them that freezes whoever it touches. */
function stepYuki(s: LrState, e: LrEnemy): void {
  const box = ENEMY_BOX.yuki;
  const target = nearestUp(s, e.x);
  if (e.stun > 0) {
    e.x += e.vx;
    e.vx = (e.vx * 7) >> 3;
  } else if (target && Math.abs(target.x - e.x) < YUKI_REACH * SUB) {
    const dx = target.x + (PLAYER_W >> 1) - (e.x + (box.w >> 1));
    if (dx !== 0) e.face = dx < 0 ? -1 : 1;
    // Not right on top of them: it hangs back a little to breathe.
    if (Math.abs(dx) > 40 * SUB) e.x += Math.max(-YUKI_DRIFT, Math.min(YUKI_DRIFT, dx));
    e.homeY += Math.max(-YUKI_CLIMB, Math.min(YUKI_CLIMB, target.y - YUKI_OVER - e.homeY));
    e.homeY = Math.max(16 * SUB, Math.min(STREET_Y - box.h - 8 * SUB, e.homeY));
  }
  e.y = e.homeY + bob(e.t, 64, 3 * SUB);
  if (e.stun > 0 || e.t % YUKI_BREATH !== 0 || !target) return;
  const mx = e.x + (box.w >> 1) + e.face * 4 * SUB;
  const my = e.y + 8 * SUB;
  const fb = SHOT_BOX.frost;
  const dx = target.x + (PLAYER_W >> 1) - mx;
  if (Math.abs(dx) > YUKI_BREATH_REACH * SUB) return;
  const dy = target.y + (PLAYER_H >> 1) - my;
  addShot(s, {
    kind: 'frost', x: mx - (fb.w >> 1), y: my - (fb.h >> 1), vx: (dx / FROST_AIM) | 0, vy: (dy / FROST_AIM) | 0, t: FROST_FRAMES,
  });
  cue('breath', mx);
}

/** An icicle hangs (out of reach, harmless) until a player walks under it,
 *  shakes ICICLE_SHAKE frames, and falls: it hurts whoever it lands on and
 *  shatters on the ground. A staff can smash it as it falls. */
function stepIcicle(s: LrState, e: LrEnemy): void {
  const box = ENEMY_BOX.icicle;
  const mid = e.x + (box.w >> 1);
  if (e.wet) {
    // t has just gone up: from 0, nobody had come under it yet.
    if (e.t === 1 && !s.players.some((p) => isUp(p) && p.y > e.y
      && Math.abs(p.x + (PLAYER_W >> 1) - mid) < ICICLE_NOTICE * SUB)) {
      e.t = 0;
      return;
    }
    if (e.t >= ICICLE_SHAKE) {
      e.wet = false;
      e.vy = 0;
    }
    return;
  }
  e.vy = Math.min(FALL_MAX, e.vy + GRAVITY);
  e.y += e.vy;
  const lv = levelOf(s);
  const row = (e.y + box.h) >> 8;
  const col = mid >> 8;
  if (isSolid(lv, col, row) || isLedge(lv, col, row) || e.y > LR_ROWS * TILE_SUB) {
    if (row < LR_ROWS) e.y = row * TILE_SUB - box.h;
    shatter(e);
  }
}

// The sky's yokai. They fly through everything, and go once they leave the
// picture by its left edge (a tengu by its top or its right).

/** SUB a frame a crow flies (at the group, leftward), how far ahead of a
 *  player (px) it turns at them, and how fast it climbs or dives to them. */
const CROW_FLY = 20;
const CROW_EYE = 120;
const CROW_TURN = 8;
/** A tengu keeps to its post this far in from the picture's right edge (px),
 *  flies there this fast, and climbs or dives toward a player this fast. */
const TENGU_POST = 120;
/** How much further in (px) a second tengu keeps its post. */
const TENGU_STEP = 56;
const TENGU_FLY = 24;
const TENGU_CLIMB = 6;
/** Frames between its fan's waves at its post (it raises the fan for the
 *  last TENGU_TELL of them), and the waves before it flies off. */
export const TENGU_FAN = 100;
export const TENGU_TELL = 24;
export const TENGU_WAVES = 4;
/** A fan's gale: how fast it blows across, for how long; its leaves'. */
const GALE_SPEED = 40;
export const GALE_FRAMES = 100;
const LEAF_SPEED = 44;
const LEAF_SPREAD = 10;
export const LEAF_FRAMES = 110;
/** A thundercloud's drift (SUB a frame), and its round: calm, then flashing
 *  CLOUD_WARN frames, then striking BOLT_STRIKE frames (cloudPhase). */
const CLOUD_DRIFT = 4;
export const CLOUD_PERIOD = 200;
export const CLOUD_WARN = 50;
export const BOLT_STRIKE = 16;
/** A bolt's width, and where the sky meets the clouds below (SUB): where
 *  lightning stops. */
export const BOLT_W = 12 * SUB;
export const SKY_FLOOR = 168 * SUB;

/** Gone once it's off the picture's left edge. */
function offLeft(s: LrState, e: LrEnemy): boolean {
  return e.x + ENEMY_BOX[e.kind].w < (s.cam - 16) * SUB;
}

/** A crow flies left at the group, flapping up and down. Coming up on a
 *  player ahead of it, it caws and turns to their height. */
function stepCrow(s: LrState, e: LrEnemy): void {
  const box = ENEMY_BOX.crow;
  if (e.stun > 0) {
    e.x += e.vx;
    e.vx = ease(e.vx);
  } else {
    e.x -= CROW_FLY;
  }
  e.face = -1;
  // The nearest player it hasn't passed yet.
  let target: LrPlayer | null = null;
  for (const p of s.players) if (isUp(p) && p.x < e.x && (!target || p.x > target.x)) target = p;
  if (target && e.stun === 0 && e.x - target.x < CROW_EYE * SUB) {
    if (!e.ground) {
      e.ground = true;
      cue('caw', e.x);
    }
    const want = target.y + (PLAYER_H >> 1) - (box.h >> 1);
    e.homeY += Math.max(-CROW_TURN, Math.min(CROW_TURN, want - e.homeY));
  }
  e.homeY = Math.max(SKY_TOP, Math.min(SKY_LOW + PLAYER_H - box.h, e.homeY));
  e.y = e.homeY + bob(e.t, 32, 4 * SUB);
  if (offLeft(s, e)) e.gone = true;
}

/** A tengu flies in to its post ahead of the group and keeps there as the
 *  picture moves, at a player's height. Every TENGU_FAN frames it waves its
 *  fan: a gale that blows across at the group (carrying them, and their
 *  stars, off) and two leaves that cut. After TENGU_WAVES it flies off. */
function stepTengu(s: LrState, e: LrEnemy): void {
  const box = ENEMY_BOX.tengu;
  e.face = -1;
  if (e.stun > 0) {
    // Reeling: its fan's count waits for it (no wave goes by unwaved).
    e.t = (e.t - 1) & 0xffff;
    e.x += e.vx;
    e.vx = ease(e.vx);
    e.y = e.homeY;
    return;
  }
  if (e.ground && e.t >= TENGU_FAN * TENGU_WAVES + TENGU_TELL) {
    // Off up and away, over the picture's top or right edge.
    e.x += TENGU_FLY + levelOf(s).scroll;
    e.homeY -= TENGU_FLY;
    e.y = e.homeY;
    if (e.x > (s.cam + LR_VIEW_W + 16) * SUB || e.y + box.h < 0) e.gone = true;
    return;
  }
  // Its post; a step further in if another tengu keeps that one.
  let post = (s.cam + LR_VIEW_W - TENGU_POST) * SUB;
  if (s.enemies.some((o) => o !== e && o.kind === 'tengu' && o.ground && !o.gone && o.dying === 0
    && o.t < TENGU_FAN * TENGU_WAVES + TENGU_TELL && Math.abs(o.x - post) < 8 * SUB)) post -= TENGU_STEP * SUB;
  e.x = approach(e.x, post, TENGU_FLY + levelOf(s).scroll);
  if (!e.ground && e.x === post) {
    e.ground = true;
    e.t = 0;
  }
  const target = nearestUp(s, e.x);
  if (target) {
    const want = target.y + (PLAYER_H >> 1) - (box.h >> 1);
    e.homeY += Math.max(-TENGU_CLIMB, Math.min(TENGU_CLIMB, want - e.homeY));
    e.homeY = Math.max(SKY_TOP, Math.min(SKY_LOW + PLAYER_H - box.h, e.homeY));
  }
  e.y = e.homeY + bob(e.t, 64, 3 * SUB);
  if (!e.ground || e.t === 0 || e.t % TENGU_FAN !== 0) return;
  // The fan: a gale from in front of it, and a leaf above and below.
  const gale = SHOT_BOX.gale;
  const mid = e.y + (box.h >> 1);
  addShot(s, { kind: 'gale', x: e.x - gale.w + 4 * SUB, y: mid - (gale.h >> 1), vx: -GALE_SPEED, vy: 0, t: GALE_FRAMES });
  for (const vy of [-LEAF_SPREAD, LEAF_SPREAD]) {
    addShot(s, { kind: 'leaf', x: e.x - 6 * SUB, y: mid - 4 * SUB, vx: -LEAF_SPEED, vy, t: LEAF_FRAMES });
  }
  cue('fan', e.x);
}

/** Where a thundercloud is in its round. */
export function cloudPhase(e: LrEnemy): 'calm' | 'warn' | 'strike' {
  const k = e.t % CLOUD_PERIOD;
  if (k >= CLOUD_PERIOD - BOLT_STRIKE) return 'strike';
  return k >= CLOUD_PERIOD - BOLT_STRIKE - CLOUD_WARN ? 'warn' : 'calm';
}

/** A thundercloud's lightning while it strikes: straight down from it to
 *  the clouds below (SUB), or null. */
export function cloudBolt(e: LrEnemy): { x: number; y: number; w: number; h: number } | null {
  if (e.kind !== 'cloud' || e.gone || e.dying > 0 || cloudPhase(e) !== 'strike') return null;
  const box = ENEMY_BOX.cloud;
  const y = e.y + box.h - 2 * SUB;
  return { x: e.x + (box.w >> 1) - (BOLT_W >> 1), y, w: BOLT_W, h: Math.max(0, SKY_FLOOR - y) };
}

/** A thundercloud drifts, flashes for CLOUD_WARN frames, and strikes:
 *  nothing hurts it, and only its lightning hurts. */
function stepCloud(s: LrState, e: LrEnemy): void {
  e.x -= CLOUD_DRIFT;
  e.y = e.homeY + bob(e.t, 128, 2 * SUB);
  if (e.t % CLOUD_PERIOD === CLOUD_PERIOD - BOLT_STRIKE) {
    const sx = (e.x >> 4) - s.cam;
    if (sx > -40 && sx < LR_VIEW_W) cue('thunder', e.x);
  }
  if (offLeft(s, e)) e.gone = true;
}

/** An icicle breaks on the ground (or on someone). */
function shatter(e: LrEnemy): void {
  e.dying = DYING_FRAMES;
  e.vy = 0;
  cue('shatter', e.x);
}

/** A tanuki sitting as a coin: a player coming near makes it give itself
 *  away, hop up out of the disguise, and run at them. */
function sitAsCoin(s: LrState, e: LrEnemy): void {
  const box = ENEMY_BOX.tanuki;
  const cx = e.x + (box.w >> 1);
  const cy = e.y + (box.h >> 1);
  for (const p of s.players) {
    if (!isUp(p)) continue;
    const px = p.x + (PLAYER_W >> 1);
    if (Math.abs(px - cx) > TANUKI_NOTICE_X * SUB || Math.abs(p.y + (PLAYER_H >> 1) - cy) > TANUKI_NOTICE_Y * SUB) continue;
    e.wet = false;
    e.face = px < cx ? -1 : 1;
    e.vx = 0;
    e.vy = -TANUKI_REVEAL_HOP;
    e.ground = false;
    e.t = 0;
    cue('trick', cx);
    return;
  }
}

/** Is there floor (ground, a ledge or the boat) right under this spot (SUB)? */
function floorUnder(s: LrState, x: number, feetY: number): boolean {
  if (floorAt(levelOf(s), x, feetY)) return true;
  for (const r of raftsOf(s)) if (x >= r.x && x < r.x + r.w && feetY >= r.y && feetY < r.y + TILE_SUB) return true;
  return false;
}

/** A kappa or a carp in the water: after a wait, it leaps at a player who
 *  comes near, from inside the picture. */
function waitInWater(s: LrState, e: LrEnemy): void {
  if (e.t < WET_WAIT) return;
  const sx = (e.x >> 4) - s.cam;
  if (sx < 24 || sx > LR_VIEW_W - 24) return;
  const target = nearestUp(s, e.x);
  if (!target) return;
  const dx = target.x + (PLAYER_W >> 1) - (e.x + (ENEMY_BOX[e.kind].w >> 1));
  if (e.kind === 'kappa') {
    if (Math.abs(dx) > KAPPA_REACH * SUB) return;
    // At where the player will be: the boat moves on with the picture.
    const lead = s.cam < levelOf(s).arenaCam ? levelOf(s).scroll * KAPPA_AIR : 0;
    e.vx = Math.max(-28, Math.min(28, ((dx + lead) / KAPPA_AIR) | 0));
    e.vy = -KAPPA_LEAP;
  } else {
    if (Math.abs(dx) > CARP_REACH * SUB) return;
    e.vx = dx < 0 ? -12 : 12;
    e.vy = -CARP_LEAP;
  }
  e.face = dx < 0 ? -1 : 1;
  e.wet = false;
  e.ground = false;
  e.stun = 0;
  cue('splash', e.x);
}

/** Back under the surface where it fell in, to wait before the next leap. */
function backInWater(e: LrEnemy): void {
  e.y = e.homeY;
  e.vx = 0;
  e.vy = 0;
  e.stun = 0;
  e.ground = false;
  e.wet = true;
  e.t = 0;
}

/** Can a staff (or a shuriken) hit it now? */
const hittable = (e: LrEnemy): boolean => !e.gone && e.dying === 0 && e.stun === 0 && !e.wet && e.kind !== 'cloud';

function hitEnemies(s: LrState): void {
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const p = s.players[seat]!;
    const staff = staffBox(p);
    if (!staff) continue;
    for (const e of s.enemies) {
      if (!hittable(e)) continue;
      const box = ENEMY_BOX[e.kind];
      if (!overlaps(staff.x, staff.y, staff.w, staff.h, e.x, e.y, box.w, box.h)) continue;
      strikeEnemy(s, e, seat, p.face);
    }
  }
}

/** A blow from `seat`'s staff or shuriken, from the `dir` side: knocked
 *  back, and beaten when it runs out of hits (an icicle shatters). */
function strikeEnemy(s: LrState, e: LrEnemy, seat: number, dir: 1 | -1): void {
  const p = s.players[seat]!;
  const box = ENEMY_BOX[e.kind];
  e.hp -= 1;
  e.stun = 18;
  if (e.kind !== 'icicle') e.vx = dir * 40;
  // Knocked up off its feet; a flyer only back (still at its post).
  if (e.kind !== 'lantern' && e.kind !== 'icicle' && !isSkyKind(e.kind)) {
    e.vy = -40;
    e.ground = false;
  }
  cue('hit', e.x);
  if (e.hp <= 0) {
    e.dying = DYING_FRAMES;
    p.score += box.points;
    addPop(s, e.x + (box.w >> 1), e.y, box.points, seat);
    cue(e.kind === 'icicle' ? 'shatter' : 'beaten', e.x);
    if (e.kind !== 'icicle') dropCoin(s, e, p);
  }
}

/** A beaten yokai drops a coin one time in DROP_ODDS, or in LUCKY_ODDS when
 *  the player who beat it wears the lucky charm (the game's dice: every
 *  copy drops the same coins). */
const DROP_ODDS = 4;
const LUCKY_ODDS = 2;
/** Frames a dropped coin waits to be picked up (it blinks at the end). */
export const COIN_WAIT_FRAMES = 360;
/** Most dropped coins about at once. */
const MAX_DROPS = 8;

function dropCoin(s: LrState, e: LrEnemy, p: LrPlayer): void {
  const odds = p.gear & LR_GEAR.charm.bit ? LUCKY_ODDS : DROP_ODDS;
  if (nextRandom(s) % odds !== 0) return;
  let about = 0;
  for (const it of s.items) if (it.t !== undefined) about++;
  if (about >= MAX_DROPS) return;
  const box = ENEMY_BOX[e.kind];
  s.items.push({ kind: 'coin', x: e.x + (box.w >> 1), y: e.y + (box.h >> 1), taken: false, t: COIN_WAIT_FRAMES });
}

/** Dropped coins wait their while; taken or gone, they leave the list. */
function ageDrops(s: LrState): void {
  let done = false;
  for (const it of s.items) {
    if (it.t === undefined) continue;
    it.t--;
    if (it.t <= 0 || it.taken) done = true;
  }
  if (done) s.items = s.items.filter((it) => it.t === undefined || (it.t > 0 && !it.taken));
}

function touchEnemies(s: LrState): void {
  for (const p of s.players) {
    // The frozen are safe in their ice.
    if (!isUp(p) || p.hurt > 0 || p.ice > 0) continue;
    for (const e of s.enemies) {
      if (e.gone || e.dying > 0 || e.stun > 0 || e.wet) continue;
      if (e.kind === 'cloud') {
        // A thundercloud is only cloud: its lightning is what hurts.
        const bolt = cloudBolt(e);
        if (!bolt || !overlaps(p.x, p.y, PLAYER_W, PLAYER_H, bolt.x, bolt.y, bolt.w, bolt.h)) continue;
        hurtPlayer(p, bolt.x + (bolt.w >> 1) < p.x + (PLAYER_W >> 1));
        break;
      }
      const box = ENEMY_BOX[e.kind];
      if (!overlaps(p.x, p.y, PLAYER_W, PLAYER_H, e.x + SUB * 2, e.y + SUB * 2, box.w - SUB * 4, box.h - SUB * 3)) continue;
      hurtPlayer(p, e.x + (box.w >> 1) < p.x + (PLAYER_W >> 1));
      if (e.kind === 'icicle') shatter(e);
      break;
    }
  }
}

function collectItems(s: LrState): void {
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const p = s.players[seat]!;
    if (!isUp(p)) continue;
    for (const it of s.items) {
      if (it.taken) continue;
      const r = (it.kind === 'coin' ? 5 : 6) * SUB;
      if (!overlaps(p.x, p.y, PLAYER_W, PLAYER_H, it.x - r, it.y - r, r * 2, r * 2)) continue;
      it.taken = true;
      if (it.kind === 'coin') {
        p.purse = Math.min(PURSE_MAX, p.purse + 1);
        p.score += 50;
        addPop(s, it.x, it.y - r, 50, seat);
        cue('coin', it.x);
      } else if (p.hp < MAX_HP) {
        p.hp += 1;
        cue('heal', it.x);
      } else {
        p.score += 300;
        addPop(s, it.x, it.y - r, 300, seat);
        cue('bonus', it.x);
      }
    }
  }
}

// ── The bosses ───────────────────────────────────────────────────────────────
//
// Each stage's gate has a guardian on the stage's last picture: the Great
// Lantern at the shrine, the River Lord in the deep pool. They come, fight,
// go down and open the gate the same way; their moves are their own.

/** The street's top, SUB: where the Great Lantern lands and where fire
 *  burns. The boat's deck is level with it, so waves and bubbles roll there. */
const STREET_Y = (LR_ROWS - 2) * TILE_SUB;
export const BOSS_ENTER_FRAMES = 120;
/** Hits it takes: more for more players, more each lap (capped). */
const BOSS_HP = 16;
const BOSS_HP_PER_PLAYER = 4;
const BOSS_HP_PER_LAP = 4;
/** Frames after a hit before the next one lands (from anyone). */
const BOSS_HIT_GAP = 12;
/** The Thunder Drummer's: stars reach it from anywhere in the sky, so its
 *  storm takes longer to gather after each blow. */
const THUNDER_HIT_GAP = 24;
const hitGap = (kind: LrBossKind): number => (kind === 'thunder' ? THUNDER_HIT_GAP : BOSS_HIT_GAP);
const BOSS_HIT_POINTS = 50;
export const BOSS_DYING_FRAMES = 150;
/** Its seal falling away once it is gone: the gate opens before anyone
 *  can go through, even a group already standing under it. */
export const GATE_OPEN_FRAMES = 60;
/** Every player on the road gets this when it goes down. */
export const BOSS_BONUS = 3000;
export const DAZED_FRAMES = 150;
const MAX_SHOTS = 16;
const WAVE_SPEED = 40;
export const WAVE_FRAMES = 110;

// The Great Lantern.
const BOSS_W = 48 * SUB;
const BOSS_H = 56 * SUB;
/** Its top while it floats: low enough to reach with a jump and a swing. */
const BOSS_FLOAT_Y = 30 * SUB;
const DRIFT_FRAMES = 150;
const DRIFT_SPEED = 10;
const SPIT_FRAMES = 100;
const SHAKE_FRAMES = 40;
const FALL_ACCEL = 6;
const RISE_SPEED = 12;
const FIRE_GRAVITY = 2;
export const FLAME_FRAMES = 50;

// The River Lord, a catfish as long as a cart.
const CATFISH_W = 64 * SUB;
const CATFISH_H = 28 * SUB;
/** Its top while it lurks: all of it under the surface. */
const CATFISH_HIDE_Y = (LR_WATER_Y + 4) * SUB;
/** Its top while it spouts: its head and back out of the water. */
const CATFISH_SURFACE_Y = (LR_WATER_Y - 16) * SUB;
/** Its top as it floats, beaten. */
const CATFISH_FLOAT_Y = (LR_WATER_Y - 12) * SUB;
/** Out of the water enough for a staff to reach (its top above this). */
const CATFISH_EXPOSED_Y = (LR_WATER_Y - 6) * SUB;
export const LURK_FRAMES = 100;
const LURK_SWIM = 14;
/** SUB a frame once it is late for a spout, still swimming to its end. */
const LURK_HURRY = 40;
/** How far past the deck's middle the group must be before a spout changes
 *  ends: about the middle, it keeps the end it is swimming for. */
const SPOUT_SIDE_MARGIN = 24 * SUB;
const LEAP_SPEED = 100;
const LEAP_DRIFT = 6;
const BEACH_SPEED = 76;
const BEACH_AIR = 36;
export const SPOUT_FRAMES = 120;
/** SUB a frame it comes up and goes down when it spouts. */
const SURFACE_SPEED = 16;
const SLIP_SPEED = 12;
const BUBBLE_SPEED = 36;
export const BUBBLE_FRAMES = 160;

// The Old Tanuki, as tall as a gatepost.
const TANUKI_W = 40 * SUB;
const TANUKI_H = 44 * SUB;
/** Frames it crouches between hops; how hard it hops, the frames a hop is
 *  in the air (it aims to land where the group is), its top speed across. */
export const HOP_WAIT = 24;
const HOP_SPEED = 76;
const HOP_AIR = 38;
const HOP_MAX_VX = 48;
/** It drums its belly this long, a shock wave each way at each beat, then
 *  sits winded (dazed). */
export const DRUM_FRAMES = 130;
const DRUM_BEATS: readonly number[] = [110, 80, 50];
/** As one of three teakettles: out from the middle to their spots, then two
 *  of them change places; found by a staff, or out laughing at the end. */
export const KETTLE_FRAMES = 420;
export const KETTLE_SLIDE = 40;
export const KETTLE_SWAP_AT = 100;
const KETTLE_W = 20 * SUB;
const KETTLE_H = 18 * SUB;
/** The kettles' spots across the clearing: their middles, px from its left. */
const KETTLE_SPOTS: readonly number[] = [96, 256, 416];
/** The spots the three kettles go out to (the real one's first). */
const KETTLE_ORDERS: readonly (readonly number[])[] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const KETTLE_FOUND_POINTS = 100;

// The Snow Daruma, two great snowballs as tall as the Great Lantern.
const SNOWMAN_W = 56 * SUB;
const SNOWMAN_H = 64 * SUB;
/** Rolled up into a snowball (tucking in, rolling): this across, on the
 *  ground under the middle of it. Low enough to jump. */
const SNOWBALL_D = 40 * SUB;
/** Where it comes rolling in from: this far right of where it stops (px). */
const SNOWMAN_ROLL_IN = 240;
/** It stands this long between its turns, facing the group. */
export const STAND_FRAMES = 60;
/** Its snowballs: three, thrown at these frames left of its throw. */
export const THROW_FRAMES = 96;
export const THROWS: readonly number[] = [80, 56, 32];
const SNOWBALL_GRAVITY = 2;
/** Frames a snowball takes to come down on a player's middle: a lob of
 *  SNOWBALL_FLIGHT at most SNOWBALL_SPEED across; one further off goes up
 *  higher and longer, SNOWBALL_FLIGHT_MAX frames at the most (faster across
 *  beyond that), so it comes down on them wherever they stand. */
const SNOWBALL_FLIGHT = 46;
const SNOWBALL_FLIGHT_MAX = 76;
const SNOWBALL_SPEED = 56;
/** Tucking in (the tell), then rolling across the summit until it hits the
 *  far side (or ROLL_FRAMES run out) and sits dizzy. */
export const TUCK_FRAMES = 36;
export const ROLL_FRAMES = 240;
const ROLL_SPEED = 52;
/** Its blizzard: everyone blown back from it, an icicle down every
 *  BLIZZARD_ICICLE frames. */
export const BLIZZARD_FRAMES = 200;
export const BLIZZARD_ICICLE = 25;
export const BLIZZARD_PUSH = 10;

// The Thunder Drummer: a storm cloud with a face, a ring of drums round it.
const THUNDER_W = 60 * SUB;
const THUNDER_H = 48 * SUB;
/** Its place in the storm's eye: its middle, px across the picture, and how
 *  far it sways either side of it while it floats. */
const THUNDER_HOME_X = 396;
const THUNDER_SWAY = 20 * SUB;
/** Its top's highest and lowest, SUB, and how fast it rises or sinks. */
export const THUNDER_TOP = 18 * SUB;
export const THUNDER_LOW = 170 * SUB - THUNDER_H;
const THUNDER_DRIFT = 6;
/** How fast it climbs for its rain, SUB a frame: from its lowest to the
 *  top well inside RAIN_FRAMES. */
const RAIN_RISE = 16;
/** Its mouth, px from its top left: where its sparks and beam come from,
 *  and where it's drawn. */
export const THUNDER_MOUTH_X = 22;
export const THUNDER_MOUTH_Y = 33;
/** It floats level with the group, throwing a spark at each of SPARK_AT
 *  frames left of it; then in turn drums, charges its beam, or rains. */
export const FLOAT_FRAMES = 140;
export const SPARK_AT: readonly number[] = [100, 50];
/** A spark flies at where its player was, at most SPARK_SPEED SUB a frame,
 *  getting there in no less than SPARK_AIM frames. */
const SPARK_AIM = 48;
const SPARK_SPEED = 48;
export const SPARK_FRAMES = 160;
/** Its drums: a beat at each of BEATS frames left, each calling a bolt down
 *  where a player is, BOLT_WARN frames before it strikes. */
export const BEAT_FRAMES = 170;
export const BEATS: readonly number[] = [150, 115, 80, 45];
export const BOLT_WARN = 40;
/** Its beam: crackling, still, for ZAP_CHARGE frames, then along its
 *  height from its mouth across the picture; then it sags, winded. */
export const ZAP_FRAMES = 110;
export const ZAP_CHARGE = 50;
export const BEAM_H = 14 * SUB;
/** Its rain: up to the top of the sky, a spark falling every RAIN_EVERY
 *  frames. */
export const RAIN_FRAMES = 170;
export const RAIN_EVERY = 14;
const RAIN_FALL = 28;

// The Wind-up Samurai: clockwork armour three ninjas tall, a great key
// turning in its back.
const SAMURAI_W = 40 * SUB;
const SAMURAI_H = 72 * SUB;
/** Where it stands once it has marched in (its middle, px across the
 *  hall), and how far right of there it comes in from. */
const SAMURAI_HOME_X = 380;
const SAMURAI_WALK_IN = 160;
/** It marches at the group MARCH_FRAMES (a clank every CLANK_EVERY frames),
 *  stopping MARCH_STOP px short of their middle; raises its sword
 *  RAISE_FRAMES; then slashes, and a blade runs along the floor at
 *  SLASH_SPEED for SLASH_FLY frames (jump it). Every SLASHES slashes its
 *  spring runs down: it slumps RUNDOWN_FRAMES (the time to beat it), then
 *  its key winds it back up for WIND_FRAMES, turning every WIND_TURN. */
export const MARCH_FRAMES = 130;
const MARCH_SPEED = 10;
const MARCH_STOP = 56;
export const CLANK_EVERY = 26;
export const RAISE_FRAMES = 36;
export const SLASH_FRAMES = 30;
const SLASH_SPEED = 48;
export const SLASH_FLY = 120;
export const SLASHES = 3;
export const RUNDOWN_FRAMES = 170;
export const WIND_FRAMES = 60;
const WIND_TURN = 15;
/** A gauntlet's copy going down: every player on the road gets this (and
 *  a few mon); the stage's own boss is worth the full BOSS_BONUS. */
export const COPY_BONUS = 1000;
const COPY_PURSE = 2;

const SHOT_BOX: Readonly<Record<LrShot['kind'], { w: number; h: number }>> = {
  fire: { w: 8 * SUB, h: 8 * SUB },
  flame: { w: 10 * SUB, h: 12 * SUB },
  wave: { w: 14 * SUB, h: 10 * SUB },
  bubble: { w: 12 * SUB, h: 12 * SUB },
  frost: { w: 12 * SUB, h: 10 * SUB },
  snowball: { w: 10 * SUB, h: 10 * SUB },
  icicle: { w: 8 * SUB, h: 16 * SUB },
  gale: { w: 26 * SUB, h: 40 * SUB },
  leaf: { w: 8 * SUB, h: 8 * SUB },
  spark: { w: 10 * SUB, h: 10 * SUB },
  // From just under the score panel down to the clouds.
  bolt: { w: 12 * SUB, h: 152 * SUB },
  blade: { w: 16 * SUB, h: 14 * SUB },
};

export function bossBox(kind: LrBossKind = 'lantern'): { w: number; h: number } {
  if (kind === 'catfish') return { w: CATFISH_W, h: CATFISH_H };
  if (kind === 'thunder') return { w: THUNDER_W, h: THUNDER_H };
  if (kind === 'snowman') return { w: SNOWMAN_W, h: SNOWMAN_H };
  if (kind === 'samurai') return { w: SAMURAI_W, h: SAMURAI_H };
  return kind === 'tanuki' ? { w: TANUKI_W, h: TANUKI_H } : { w: BOSS_W, h: BOSS_H };
}

/** Where the boss's body is now, SUB: its box, or the Snow Daruma's
 *  snowball while it is rolled up. */
export function bossBody(b: LrBoss): { x: number; y: number; w: number; h: number } {
  if (b.kind === 'snowman' && (b.move === 'tuck' || b.move === 'roll') && b.stage === 'fight') {
    return { x: b.x + ((SNOWMAN_W - SNOWBALL_D) >> 1), y: STREET_Y - SNOWBALL_D, w: SNOWBALL_D, h: SNOWBALL_D };
  }
  const box = bossBox(b.kind);
  return { x: b.x, y: b.y, w: box.w, h: box.h };
}

export function kettleBox(): { w: number; h: number } {
  return { w: KETTLE_W, h: KETTLE_H };
}

export function shotBox(kind: LrShot['kind']): { w: number; h: number } {
  return SHOT_BOX[kind];
}

/** Where the Snow Daruma stops when it has rolled in: its left, SUB. */
const snowmanHome = (lv: LrLevel): number => (lv.arenaCam + 368) * SUB - (SNOWMAN_W >> 1);

/** The Thunder Drummer's place in the storm's eye: its left, SUB; and the
 *  top it comes down to. */
const thunderHome = (lv: LrLevel): number => (lv.arenaCam + THUNDER_HOME_X) * SUB - (THUNDER_W >> 1);
const THUNDER_HOME_Y = 92 * SUB - (THUNDER_H >> 1);

/** Where the Wind-up Samurai stands once it has marched in: its left, SUB. */
const samuraiHome = (lv: LrLevel): number => (lv.arenaCam + SAMURAI_HOME_X) * SUB - (SAMURAI_W >> 1);

/** The stage's boss waiting for the group: the `order`th of its lineup. */
function newBoss(lv: LrLevel, order = 0): LrBoss {
  // A town has no boss: a Great Lantern that never comes stands in.
  const kind = lv.lineup[order]?.kind ?? 'lantern';
  const start = kind === 'catfish' ? { move: 'lurk' as const, x: (lv.arenaCam + 224) * SUB, y: CATFISH_HIDE_Y }
    : kind === 'tanuki' ? { move: 'hop' as const, x: (lv.arenaCam + 320) * SUB - (TANUKI_W >> 1), y: -TANUKI_H }
    : kind === 'snowman' ? { move: 'stand' as const, x: snowmanHome(lv) + SNOWMAN_ROLL_IN * SUB, y: STREET_Y - SNOWMAN_H }
    : kind === 'thunder' ? { move: 'float' as const, x: thunderHome(lv), y: -THUNDER_H }
    : kind === 'samurai' ? { move: 'march' as const, x: samuraiHome(lv) + SAMURAI_WALK_IN * SUB, y: STREET_Y - SAMURAI_H }
    : { move: 'drift' as const, x: (lv.arenaCam + 360) * SUB, y: -BOSS_H };
  return {
    kind, stage: 'wait', move: start.move, x: start.x, y: start.y, vx: 0, vy: 0,
    hp: 0, maxHp: 0, t: 0, hurt: 0, face: -1, wob: 0, round: 0, trick: 0, order,
  };
}

/** The name and line on a boss's card and bar: in a gauntlet, its own. */
export function bossCard(lv: LrLevel, b: LrBoss): { name: string; line: string } {
  const who = lv.lineup[b.order];
  return who ? { name: who.name, line: who.line } : { name: lv.bossName, line: lv.bossLine };
}

/** One of a gauntlet's copies, not the stage's own boss (its last). */
export const isCopy = (lv: LrLevel, b: LrBoss): boolean => b.order < lv.lineup.length - 1;

/** Its hits: more for every player on the road and every lap (up to four);
 *  a gauntlet's copy has half of what the stage's own boss has. */
function bossHp(s: LrState, lv: LrLevel, order: number): number {
  const on = s.players.filter((p) => p.on).length;
  const hp = BOSS_HP + BOSS_HP_PER_PLAYER * Math.max(1, on) + BOSS_HP_PER_LAP * Math.min(4, s.laps);
  return order < lv.lineup.length - 1 ? hp >> 1 : hp;
}

/** The guardian comes: the yokai flee, and its coming shakes anyone frozen
 *  out of the ice (the snow spirits' frost blows away with them), so nobody
 *  is frozen while the picture slides onto the arena, walking stragglers
 *  along by its edge. */
function enterBoss(s: LrState, lv: LrLevel): void {
  const b = s.boss;
  b.stage = 'enter';
  b.t = BOSS_ENTER_FRAMES;
  b.maxHp = bossHp(s, lv, b.order);
  b.hp = b.maxHp;
  for (const e of s.enemies) if (!e.gone && e.dying === 0) e.dying = DYING_FRAMES;
  if (s.shots.some((sh) => sh.kind === 'frost')) s.shots = s.shots.filter((sh) => sh.kind !== 'frost');
  for (let seat = 0; seat < LR_SEATS; seat++) if (isUp(s.players[seat]!) && s.players[seat]!.ice > 0) thaw(s, seat);
  cue('boss-enter', b.x + (bossBox(b.kind).w >> 1));
}

/** The middle of the players who are up, SUB, or null. */
function groupCentre(s: LrState): number | null {
  let sum = 0;
  let n = 0;
  for (const p of s.players) {
    if (!isUp(p)) continue;
    sum += p.x + (PLAYER_W >> 1);
    n++;
  }
  return n > 0 ? (sum / n) | 0 : null;
}

/** A player who is up, picked with the game's dice, or null. */
function randomUp(s: LrState): LrPlayer | null {
  const up = s.players.filter(isUp);
  return up.length ? up[nextRandom(s) % up.length]! : null;
}

function addShot(s: LrState, shot: LrShot): void {
  if (s.shots.length < MAX_SHOTS) s.shots.push(shot);
}

function startMove(b: LrBoss, move: LrBossMove, t: number): void {
  b.move = move;
  b.t = t;
}

/** A slam's two shock waves, out along the street (or the deck) both ways. */
function slamWaves(s: LrState, b: LrBoss): void {
  const wave = SHOT_BOX.wave;
  const y = STREET_Y - wave.h;
  const w = bossBox(b.kind).w;
  addShot(s, { kind: 'wave', x: b.x - wave.w, y, vx: -WAVE_SPEED, vy: 0, t: WAVE_FRAMES });
  addShot(s, { kind: 'wave', x: b.x + w, y, vx: WAVE_SPEED, vy: 0, t: WAVE_FRAMES });
}

function stepBoss(s: LrState): void {
  const lv = levelOf(s);
  if (!lv.boss) return;
  const b = s.boss;
  if (b.hurt > 0) b.hurt--;
  if (b.stage === 'wait') {
    // The group reaches the last picture (on the river, the picture brings
    // them): the yokai flee, and the guardian comes.
    const here = lv.scroll > 0
      ? s.cam >= lv.arenaCam && s.players.some(isUp)
      : s.players.some((p) => isUp(p) && p.x + (PLAYER_W >> 1) >= lv.arenaTriggerX * SUB);
    if (!here) return;
    enterBoss(s, lv);
    return;
  }
  if (b.stage === 'enter') {
    b.t--;
    if (b.kind === 'lantern') {
      b.y = BOSS_FLOAT_Y - (((BOSS_FLOAT_Y + BOSS_H) * b.t) / BOSS_ENTER_FRAMES | 0);
    } else if (b.kind === 'tanuki') {
      // Down out of the bamboo, faster and faster, onto the clearing.
      const k = BOSS_ENTER_FRAMES - b.t;
      b.y = -TANUKI_H + ((STREET_Y * k * k) / (BOSS_ENTER_FRAMES * BOSS_ENTER_FRAMES) | 0);
      if (b.t === 0) cue('boss-slam', b.x + (TANUKI_W >> 1));
    } else if (b.kind === 'snowman') {
      // In from the right as a great snowball, slowing to a stop.
      b.x = snowmanHome(lv) + ((SNOWMAN_ROLL_IN * SUB * b.t * b.t) / (BOSS_ENTER_FRAMES * BOSS_ENTER_FRAMES) | 0);
      b.y = STREET_Y - SNOWMAN_H;
    } else if (b.kind === 'thunder') {
      // Down out of the top of the sky, slowing as it comes.
      b.x = thunderHome(lv);
      b.y = THUNDER_HOME_Y - (((THUNDER_HOME_Y + THUNDER_H) * b.t * b.t) / (BOSS_ENTER_FRAMES * BOSS_ENTER_FRAMES) | 0);
    } else if (b.kind === 'samurai') {
      // Marching in from the right, clanking.
      b.x = samuraiHome(lv) + ((SAMURAI_WALK_IN * SUB * b.t) / BOSS_ENTER_FRAMES | 0);
      b.y = STREET_Y - SAMURAI_H;
      b.face = -1;
      if (b.t > 0 && b.t % CLANK_EVERY === 0) cue('clank', b.x + (SAMURAI_W >> 1));
    } else {
      // Up out of the pool to look at them, and back under.
      const k = BOSS_ENTER_FRAMES - b.t;
      const half = BOSS_ENTER_FRAMES >> 1;
      const up = k < half ? k : BOSS_ENTER_FRAMES - k;
      b.y = CATFISH_HIDE_Y - (((CATFISH_HIDE_Y - CATFISH_SURFACE_Y) * up) / half | 0);
    }
    if (b.t <= 0) {
      b.stage = 'fight';
      b.wob = 0;
      if (b.kind === 'lantern') {
        startMove(b, 'drift', DRIFT_FRAMES);
      } else if (b.kind === 'tanuki') {
        b.y = STREET_Y - TANUKI_H;
        startMove(b, 'hop', HOP_WAIT);
      } else if (b.kind === 'snowman') {
        b.x = snowmanHome(lv);
        startMove(b, 'stand', STAND_FRAMES);
      } else if (b.kind === 'thunder') {
        b.y = THUNDER_HOME_Y;
        startMove(b, 'float', FLOAT_FRAMES);
      } else if (b.kind === 'samurai') {
        b.x = samuraiHome(lv);
        startMove(b, 'march', MARCH_FRAMES);
      } else {
        // Its first dive is a leap.
        b.round = 1;
        startMove(b, 'lurk', LURK_FRAMES);
      }
    }
    return;
  }
  if (b.stage === 'dying') {
    // The River Lord rolls over and floats, belly to the sky: from up in a
    // leap it falls to the water first.
    if (b.kind === 'catfish') {
      if (b.y < CATFISH_FLOAT_Y) {
        b.vy = Math.min(FALL_MAX, b.vy + GRAVITY);
        b.y = Math.min(CATFISH_FLOAT_Y, b.y + b.vy);
      } else {
        b.vy = 0;
        b.y = Math.max(CATFISH_FLOAT_Y, b.y - 4);
      }
    }
    if (--b.t <= 0) {
      if (b.order + 1 < lv.lineup.length) {
        // A gauntlet: the next of it comes.
        s.boss = newBoss(lv, b.order + 1);
        enterBoss(s, lv);
        return;
      }
      b.stage = 'done';
      b.t = GATE_OPEN_FRAMES;
      cue('gate', lv.gateCol * TILE_SUB);
    }
    return;
  }
  if (b.stage === 'done') {
    if (b.t > 0) b.t--;
    return;
  }
  if (b.stage !== 'fight') return;
  if (b.t > 0) b.t--;
  if (b.kind === 'lantern') stepGreatLantern(s, lv, b);
  else if (b.kind === 'catfish') stepRiverLord(s, lv, b);
  else if (b.kind === 'tanuki') stepOldTanuki(s, lv, b);
  else if (b.kind === 'thunder') stepThunderDrummer(s, lv, b);
  else if (b.kind === 'samurai') stepWindUpSamurai(s, lv, b);
  else stepSnowDaruma(s, lv, b);
}

// The Great Lantern drifts over the group, spits fire, and every other
// round trembles, falls, sends two shock waves out, and sits dazed.

function spitFire(s: LrState, b: LrBoss): void {
  const target = randomUp(s);
  if (!target) return;
  const fire = SHOT_BOX.fire;
  const mx = b.x + (BOSS_W >> 1) - (fire.w >> 1);
  const my = b.y + BOSS_H - 14 * SUB;
  const vx = Math.max(-48, Math.min(48, ((target.x + (PLAYER_W >> 1) - mx) / 44) | 0));
  addShot(s, { kind: 'fire', x: mx, y: my, vx, vy: -20, t: 0 });
  cue('boss-fire', mx);
}

function stepGreatLantern(s: LrState, lv: LrLevel, b: LrBoss): void {
  const minX = (lv.arenaCam + 12) * SUB;
  const maxX = (lv.arenaCam + LR_VIEW_W - 12) * SUB - BOSS_W;
  const float = () => {
    b.wob = (b.wob + 1) & 0xffff;
    b.y = BOSS_FLOAT_Y + bob(b.wob + 16, 64, 6 * SUB);
  };
  switch (b.move) {
    case 'drift': {
      // Over the middle of the group, bobbing.
      const centre = groupCentre(s);
      if (centre !== null) {
        const want = Math.max(minX, Math.min(maxX, centre - (BOSS_W >> 1)));
        const dx = Math.max(-DRIFT_SPEED, Math.min(DRIFT_SPEED, want - b.x));
        b.x += dx;
        if (dx !== 0) b.face = dx < 0 ? -1 : 1;
      }
      float();
      if (b.t === 0) {
        b.round = (b.round + 1) & 0xffff;
        if (b.round & 1) {
          startMove(b, 'spit', SPIT_FRAMES);
        } else {
          startMove(b, 'shake', SHAKE_FRAMES);
          cue('boss-shake', b.x + (BOSS_W >> 1));
        }
      }
      break;
    }
    case 'spit':
      float();
      if (b.t === 75 || b.t === 50 || b.t === 25) spitFire(s, b);
      if (b.t === 0) startMove(b, 'drift', DRIFT_FRAMES);
      break;
    case 'shake':
      // It trembles (the painter shakes it): a slam is coming.
      if (b.t === 0) {
        b.vy = 0;
        startMove(b, 'fall', 0);
      }
      break;
    case 'fall':
      b.vy = Math.min(FALL_MAX + 40, b.vy + FALL_ACCEL);
      b.y += b.vy;
      if (b.y >= STREET_Y - BOSS_H) {
        // It lands: shock waves run out along the street both ways.
        b.y = STREET_Y - BOSS_H;
        b.vy = 0;
        slamWaves(s, b);
        startMove(b, 'dazed', DAZED_FRAMES);
        cue('boss-slam', b.x + (BOSS_W >> 1));
      }
      break;
    case 'dazed':
      if (b.t === 0) startMove(b, 'rise', 0);
      break;
    case 'rise':
      b.y -= RISE_SPEED;
      if (b.y <= BOSS_FLOAT_Y) {
        b.y = BOSS_FLOAT_Y;
        b.wob = 0;
        startMove(b, 'drift', DRIFT_FRAMES);
      }
      break;
    default:
      startMove(b, 'drift', DRIFT_FRAMES);
  }
}

// The River Lord lurks under the boat (only its fin and the bubbles show
// where), then in turn: leaps up through the group and back in; surfaces at
// one end of the deck and spits bubbles that roll along it; leaps onto the
// deck itself, sends waves along it, and lies there dazed, the time to hit
// it, before it slips back in. A staff reaches it whenever it is out of the
// water; it only hurts in the air.

/** What a dive leads to: a leap, a spout, then a beaching, round again. */
const nextDive = (round: number): LrBossMove => (round % 3 === 1 ? 'leap' : round % 3 === 2 ? 'spout' : 'beach');

/** The boat's deck in the pool, or null (no boat). */
const deckOf = (s: LrState): LrRaft | null => raftsOf(s)[0] ?? null;

/** Where it waits under the water before its next move (its left, SUB). */
function lurkSpot(s: LrState, lv: LrLevel, b: LrBoss): number {
  const deck = deckOf(s);
  const left = deck ? deck.x : lv.arenaCam * SUB;
  const right = deck ? deck.x + deck.w - CATFISH_W : (lv.arenaCam + LR_VIEW_W) * SUB - CATFISH_W;
  const mid = (left + right + CATFISH_W) >> 1;
  const centre = groupCentre(s) ?? mid;
  if (nextDive(b.round) === 'spout') {
    // At the end of the deck away from the group, to spit along it at them;
    // with the group about the middle, the end it is already heading for.
    if (centre < mid - SPOUT_SIDE_MARGIN) return right;
    if (centre > mid + SPOUT_SIDE_MARGIN) return left;
    return b.face > 0 ? right : left;
  }
  return Math.max(left, Math.min(right, centre - (CATFISH_W >> 1)));
}

function spitBubble(s: LrState, b: LrBoss): void {
  const bubble = SHOT_BOX.bubble;
  const x = b.face > 0 ? b.x + CATFISH_W - 8 * SUB : b.x - bubble.w + 8 * SUB;
  addShot(s, { kind: 'bubble', x, y: STREET_Y - bubble.h, vx: b.face * BUBBLE_SPEED, vy: 0, t: BUBBLE_FRAMES });
  cue('boss-fire', x);
}

function backUnder(b: LrBoss): void {
  b.y = CATFISH_HIDE_Y;
  b.vx = 0;
  b.vy = 0;
  b.round = (b.round + 1) & 0xffff;
  startMove(b, 'lurk', LURK_FRAMES);
  cue('splash', b.x + (CATFISH_W >> 1));
}

function stepRiverLord(s: LrState, lv: LrLevel, b: LrBoss): void {
  switch (b.move) {
    case 'lurk': {
      b.y = CATFISH_HIDE_Y;
      const dive = nextDive(b.round);
      const spot = lurkSpot(s, lv, b);
      // Its time up but not yet at its end of the deck for a spout: it hurries.
      const swim = b.t > 0 ? LURK_SWIM : LURK_HURRY;
      const dx = Math.max(-swim, Math.min(swim, spot - b.x));
      b.x += dx;
      if (dx !== 0) b.face = dx < 0 ? -1 : 1;
      if (b.t > 0) break;
      // A spout only from its end of the deck: from anywhere else the
      // bubbles could roll away from the group.
      if (dive === 'spout' && b.x !== spot) break;
      cue('splash', b.x + (CATFISH_W >> 1));
      if (dive === 'leap') {
        b.vx = b.face * LEAP_DRIFT;
        b.vy = -LEAP_SPEED;
        startMove(b, 'leap', 0);
      } else if (dive === 'spout') {
        // Face along the deck, toward its far end.
        const deck = deckOf(s);
        const mid = deck ? deck.x + (deck.w >> 1) : (lv.arenaCam + (LR_VIEW_W >> 1)) * SUB;
        b.face = b.x + (CATFISH_W >> 1) < mid ? 1 : -1;
        startMove(b, 'spout', SPOUT_FRAMES);
      } else {
        // Up and onto the deck, onto the middle of the group.
        const centre = groupCentre(s) ?? b.x + (CATFISH_W >> 1);
        b.vx = Math.max(-24, Math.min(24, ((centre - (CATFISH_W >> 1) - b.x) / BEACH_AIR) | 0));
        b.vy = -BEACH_SPEED;
        startMove(b, 'beach', 0);
      }
      break;
    }
    case 'leap':
      b.vy = Math.min(FALL_MAX, b.vy + GRAVITY);
      b.x += b.vx;
      b.y += b.vy;
      if (b.vy > 0 && b.y >= CATFISH_HIDE_Y) backUnder(b);
      break;
    case 'spout':
      // Up, three bubbles along the deck, and down.
      if (b.t > 24) b.y = Math.max(CATFISH_SURFACE_Y, b.y - SURFACE_SPEED);
      else b.y = Math.min(CATFISH_HIDE_Y, b.y + SURFACE_SPEED);
      if (b.t === 90 || b.t === 66 || b.t === 42) spitBubble(s, b);
      if (b.t === 0) backUnder(b);
      break;
    case 'beach': {
      b.vy = Math.min(FALL_MAX, b.vy + GRAVITY);
      b.x += b.vx;
      b.y += b.vy;
      const deck = deckOf(s);
      if (b.vy > 0 && deck && b.x < deck.x + deck.w && deck.x < b.x + CATFISH_W
        && b.y + CATFISH_H >= deck.y && b.y + CATFISH_H - b.vy <= deck.y + RAFT_CATCH) {
        // It lands across the deck: waves both ways, then it lies there.
        b.x = Math.max(deck.x, Math.min(deck.x + deck.w - CATFISH_W, b.x));
        b.y = deck.y - CATFISH_H;
        b.vx = 0;
        b.vy = 0;
        slamWaves(s, b);
        startMove(b, 'dazed', DAZED_FRAMES);
        cue('boss-slam', b.x + (CATFISH_W >> 1));
      } else if (b.vy > 0 && b.y >= CATFISH_HIDE_Y) {
        backUnder(b);
      }
      break;
    }
    case 'dazed':
      if (b.t === 0) startMove(b, 'slip', 0);
      break;
    case 'slip':
      // Over the side and under.
      b.y += SLIP_SPEED;
      if (b.y >= CATFISH_HIDE_Y) backUnder(b);
      break;
    default:
      startMove(b, 'lurk', LURK_FRAMES);
  }
}

// The Old Tanuki hops at the group three times, then in turn drums its
// belly (a shock wave each way at every beat) and sits winded, or hides as
// one of three teakettles until a staff finds it. It can be hit while it
// sits (winded, or found out); its body hurts while it hops or drums.

/** What the hop that makes `round` hops leads to: another hop, its drum,
 *  or its kettles (every third, in turn, the drum first). */
const afterHop = (round: number): 'hop' | 'drum' | 'kettle' =>
  round % 3 !== 0 ? 'hop' : ((round / 3) & 1) === 1 ? 'drum' : 'kettle';

function stepOldTanuki(s: LrState, lv: LrLevel, b: LrBoss): void {
  const ground = STREET_Y - TANUKI_H;
  const minX = (lv.arenaCam + 8) * SUB;
  const maxX = (lv.arenaCam + LR_VIEW_W - 8) * SUB - TANUKI_W;
  switch (b.move) {
    case 'hop': {
      if (b.y < ground) {
        // In the air, landing with a thud.
        b.vy = Math.min(FALL_MAX, b.vy + GRAVITY);
        b.x = Math.max(minX, Math.min(maxX, b.x + b.vx));
        b.y = Math.min(ground, b.y + b.vy);
        if (b.y < ground) break;
        b.vx = 0;
        b.vy = 0;
        b.round = (b.round + 1) & 0xffff;
        cue('boss-slam', b.x + (TANUKI_W >> 1));
        const next = afterHop(b.round);
        if (next === 'hop') startMove(b, 'hop', HOP_WAIT);
        else if (next === 'drum') startMove(b, 'drum', DRUM_FRAMES);
        else hideAsKettle(s, lv, b);
        break;
      }
      if (b.t > 0) break;
      // Up, at the group's middle; before the kettles, at the clearing's.
      const target = afterHop(b.round + 1) === 'kettle'
        ? (lv.arenaCam + KETTLE_SPOTS[1]!) * SUB
        : groupCentre(s) ?? b.x + (TANUKI_W >> 1);
      const want = Math.max(minX, Math.min(maxX, target - (TANUKI_W >> 1)));
      b.vx = Math.max(-HOP_MAX_VX, Math.min(HOP_MAX_VX, ((want - b.x) / HOP_AIR) | 0));
      if (b.vx !== 0) b.face = b.vx < 0 ? -1 : 1;
      b.vy = -HOP_SPEED;
      b.y += b.vy;
      break;
    }
    case 'drum':
      if (DRUM_BEATS.includes(b.t)) {
        slamWaves(s, b);
        cue('drum', b.x + (TANUKI_W >> 1));
      }
      if (b.t === 0) startMove(b, 'dazed', DAZED_FRAMES);
      break;
    case 'kettle':
      if (b.t === 0) popOut(s, lv, b, false);
      break;
    case 'dazed':
      if (b.t === 0) startMove(b, 'hop', HOP_WAIT);
      break;
    default:
      startMove(b, 'hop', HOP_WAIT);
  }
}

/** Frames ahead tanukiLanding looks: a hop is down in about HOP_AIR. */
const LANDING_LOOK = HOP_AIR * 4;

/** Where the Old Tanuki comes down from the hop it is in, SUB (its middle),
 *  or null when it isn't in the air (or won't be down within LANDING_LOOK
 *  frames, as no hop of its own is): the painter puts its shadow there. */
export function tanukiLanding(s: LrState): number | null {
  const b = s.boss;
  const ground = STREET_Y - TANUKI_H;
  if (b.kind !== 'tanuki' || b.stage !== 'fight' || b.move !== 'hop' || b.y >= ground) return null;
  const lv = levelOf(s);
  const minX = (lv.arenaCam + 8) * SUB;
  const maxX = (lv.arenaCam + LR_VIEW_W - 8) * SUB - TANUKI_W;
  let { x, y, vy } = b;
  for (let f = 0; f < LANDING_LOOK && y < ground; f++) {
    vy = Math.min(FALL_MAX, vy + GRAVITY);
    x = Math.max(minX, Math.min(maxX, x + b.vx));
    y = Math.min(ground, y + vy);
  }
  return y < ground ? null : x + (TANUKI_W >> 1);
}

/** Puff! It is one of three teakettles in the middle of the clearing. */
function hideAsKettle(s: LrState, lv: LrLevel, b: LrBoss): void {
  b.trick = (nextRandom(s) % KETTLE_ORDERS.length) * 2 + (nextRandom(s) & 1);
  b.x = (lv.arenaCam + KETTLE_SPOTS[1]!) * SUB - (TANUKI_W >> 1);
  b.y = STREET_Y - TANUKI_H;
  startMove(b, 'kettle', KETTLE_FRAMES);
  cue('trick', b.x + (TANUKI_W >> 1));
}

/** Out of the real kettle: found by a staff (it sits there, caught out), or
 *  with its time up (it hops on). The fakes go with it. */
function popOut(s: LrState, lv: LrLevel, b: LrBoss, found: boolean): void {
  const real = kettlesOf(s)[0];
  const mid = real ? real.x + (KETTLE_W >> 1) : b.x + (TANUKI_W >> 1);
  const minX = (lv.arenaCam + 8) * SUB;
  const maxX = (lv.arenaCam + LR_VIEW_W - 8) * SUB - TANUKI_W;
  b.x = Math.max(minX, Math.min(maxX, mid - (TANUKI_W >> 1)));
  b.y = STREET_Y - TANUKI_H;
  b.trick = 0;
  cue('trick', mid);
  startMove(b, found ? 'dazed' : 'hop', found ? DAZED_FRAMES : HOP_WAIT);
}

/** A teakettle while the Old Tanuki hides: one is it (`real`), two are fakes. */
export interface LrKettle {
  /** Which of the three: 0 is the real one. */
  id: number;
  /** Top-left, SUB. */
  x: number;
  y: number;
  real: boolean;
}

/** The kettles standing while the Old Tanuki hides (none otherwise), the
 *  real one first. Where they are follows from its trick and its timer:
 *  out from the middle to their spots over KETTLE_SLIDE frames, then from
 *  KETTLE_SWAP_AT frames in, the real one and a fake change places. */
export function kettlesOf(s: LrState): LrKettle[] {
  const b = s.boss;
  if (b.kind !== 'tanuki' || b.stage !== 'fight' || b.move !== 'kettle') return [];
  const lv = levelOf(s);
  const spot = (k: number) => (lv.arenaCam + KETTLE_SPOTS[k]!) * SUB - (KETTLE_W >> 1);
  const slide = (from: number, to: number, k: number) => from + (((to - from) * Math.max(0, Math.min(k, KETTLE_SLIDE))) / KETTLE_SLIDE | 0);
  const order = KETTLE_ORDERS[((b.trick & 15) >> 1) % KETTLE_ORDERS.length]!;
  const partner = 1 + (b.trick & 1);
  const elapsed = KETTLE_FRAMES - b.t;
  const out: LrKettle[] = [];
  for (let id = 0; id < 3; id++) {
    if (id > 0 && b.trick & (8 << id)) continue;
    let x = slide(spot(1), spot(order[id]!), elapsed);
    if (elapsed >= KETTLE_SWAP_AT && (id === 0 || id === partner)) {
      x = slide(spot(order[id]!), spot(order[id === 0 ? partner : 0]!), elapsed - KETTLE_SWAP_AT);
    }
    out.push({ id, x, y: STREET_Y - KETTLE_H, real: id === 0 });
  }
  return out;
}

/** The kettles are on the move: going out to their spots, or two of them
 *  changing places. Staffs can't knock them over till they stand still. */
export function kettlesSliding(b: LrBoss): boolean {
  const elapsed = KETTLE_FRAMES - b.t;
  return elapsed < KETTLE_SLIDE || (elapsed >= KETTLE_SWAP_AT && elapsed < KETTLE_SWAP_AT + KETTLE_SLIDE);
}

/** Staffs on the teakettles, once they stand at their spots: a fake goes
 *  up in smoke, the real one is the Old Tanuki found out. */
function hitKettles(s: LrState): void {
  if (!kettlesOut(s.boss)) return;
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const staff = staffBox(s.players[seat]!);
    if (!staff) continue;
    for (const k of kettlesOf(s)) {
      if (!overlaps(staff.x, staff.y, staff.w, staff.h, k.x, k.y, KETTLE_W, KETTLE_H)) continue;
      knockKettle(s, seat, k);
      return;
    }
  }
}

/** The kettles are out and standing still, to be knocked over (by a
 *  staff or a shuriken). */
const kettlesOut = (b: LrBoss): boolean =>
  b.kind === 'tanuki' && b.stage === 'fight' && b.move === 'kettle' && !kettlesSliding(b);

/** A kettle knocked by `seat`: a fake goes up in smoke, the real one is the
 *  Old Tanuki found out. */
function knockKettle(s: LrState, seat: number, k: LrKettle): void {
  const b = s.boss;
  const p = s.players[seat]!;
  if (k.real) {
    p.score += KETTLE_FOUND_POINTS;
    addPop(s, k.x + (KETTLE_W >> 1), k.y, KETTLE_FOUND_POINTS, seat);
    popOut(s, levelOf(s), b, true);
  } else {
    b.trick |= 8 << k.id;
    addPuffAt(s, k.x + (KETTLE_W >> 1), k.y + (KETTLE_H >> 1), seat);
    cue('nope', k.x);
  }
}

// ── Shuriken ─────────────────────────────────────────────────────────────────

export const STAR_W = 6 * SUB;
export const STAR_H = 6 * SUB;
const STAR_SPEED = 72;
export const STAR_FRAMES = 60;

/** UP with B in the shuriken pouch: a star flies from the hand, level, if
 *  none of theirs is in the air already (on a kite, B alone, `most` of
 *  them, flying `frames`). True if one was thrown. */
function throwStar(s: LrState, seat: number, most = 1, frames = STAR_FRAMES): boolean {
  let mine = 0;
  for (const st of s.stars) if (st.seat === seat) mine++;
  if (mine >= most) return false;
  const p = s.players[seat]!;
  const x = p.face > 0 ? p.x + PLAYER_W - 2 * SUB : p.x - STAR_W + 2 * SUB;
  s.stars.push({ x, y: p.y + 7 * SUB, vx: p.face * STAR_SPEED, seat, t: frames });
  cue('star', p.x);
  return true;
}

/** The stars fly on: one hits the first yokai, boss or teakettle it meets,
 *  and stops at a wall or the picture's edge. */
function stepStars(s: LrState): void {
  if (s.stars.length === 0) return;
  const lv = levelOf(s);
  const b = s.boss;
  for (const st of s.stars) {
    st.x += st.vx;
    st.t--;
    const row = (st.y + (STAR_H >> 1)) >> 8;
    const col = (st.vx > 0 ? st.x + STAR_W - 1 : st.x) >> 8;
    if (isSolid(lv, col, row) || (lv.doors.length > 0 && shutAt(s, lv, col, row))
      || st.x + STAR_W < s.cam * SUB || st.x > (s.cam + LR_VIEW_W) * SUB) {
      st.t = 0;
      continue;
    }
    const dir: 1 | -1 = st.vx > 0 ? 1 : -1;
    // A tengu's gale blows a star away.
    if (s.shots.some((sh) => sh.kind === 'gale' && sh.t > 0
      && overlaps(st.x, st.y, STAR_W, STAR_H, sh.x, sh.y, SHOT_BOX.gale.w, SHOT_BOX.gale.h))) {
      st.t = 0;
      continue;
    }
    const e = s.enemies.find((en) => hittable(en)
      && overlaps(st.x, st.y, STAR_W, STAR_H, en.x, en.y, ENEMY_BOX[en.kind].w, ENEMY_BOX[en.kind].h));
    if (e) {
      strikeEnemy(s, e, st.seat, dir);
      st.t = 0;
      continue;
    }
    if (kettlesOut(b)) {
      const k = kettlesOf(s).find((kt) => overlaps(st.x, st.y, STAR_W, STAR_H, kt.x, kt.y, KETTLE_W, KETTLE_H));
      if (k) {
        knockKettle(s, st.seat, k);
        st.t = 0;
      }
      continue;
    }
    const body = bossBody(b);
    // The Thunder Drummer's storm stops a star even while nothing lands;
    // so does the Wind-up Samurai's armour.
    const stops = bossExposed(b) || b.kind === 'thunder' || b.kind === 'samurai';
    if (b.stage === 'fight' && stops && overlaps(st.x, st.y, STAR_W, STAR_H, body.x, body.y, body.w, body.h)) {
      // It lands if the boss isn't still flashing from the last blow.
      if (b.hurt === 0 && bossExposed(b)) strikeBoss(s, st.seat, st.x + (STAR_W >> 1), st.y);
      st.t = 0;
    }
  }
  s.stars = s.stars.filter((st) => st.t > 0);
}

// The Snow Daruma stands and stares, then in turn throws three snowballs,
// tucks in and rolls across the summit (to sit dizzy where it hits the
// far side), or huffs a blizzard that blows everyone back from it while
// icicles come down. Staffs reach it whenever it isn't rolled up; only its
// roll hurts to touch.

function stepSnowDaruma(s: LrState, lv: LrLevel, b: LrBoss): void {
  const minX = (lv.arenaCam + 8) * SUB;
  const maxX = (lv.arenaCam + LR_VIEW_W - 8) * SUB - SNOWMAN_W;
  const mid = b.x + (SNOWMAN_W >> 1);
  switch (b.move) {
    case 'stand': {
      const c = groupCentre(s);
      if (c !== null && c !== mid) b.face = c < mid ? -1 : 1;
      if (b.t > 0) break;
      const turn = b.round % 3;
      b.round = (b.round + 1) & 0xffff;
      if (turn === 0) {
        startMove(b, 'throw', THROW_FRAMES);
      } else if (turn === 1) {
        startMove(b, 'tuck', TUCK_FRAMES);
        cue('boss-shake', mid);
      } else {
        startMove(b, 'blizzard', BLIZZARD_FRAMES);
        cue('gust', mid);
      }
      break;
    }
    case 'throw':
      if (THROWS.includes(b.t)) throwSnowball(s, b);
      if (b.t === 0) startMove(b, 'stand', STAND_FRAMES);
      break;
    case 'tuck':
      if (b.t > 0) break;
      // Off toward the far side of the summit from where it stands.
      b.vx = mid < (lv.arenaCam + (LR_VIEW_W >> 1)) * SUB ? ROLL_SPEED : -ROLL_SPEED;
      b.face = b.vx > 0 ? 1 : -1;
      startMove(b, 'roll', ROLL_FRAMES);
      break;
    case 'roll':
      b.x = Math.max(minX, Math.min(maxX, b.x + b.vx));
      if (b.x === minX || b.x === maxX || b.t === 0) {
        b.vx = 0;
        startMove(b, 'dazed', DAZED_FRAMES);
        cue('boss-slam', b.x + (SNOWMAN_W >> 1));
      }
      break;
    case 'blizzard':
      if (b.t > 0 && b.t % BLIZZARD_ICICLE === 0) dropIcicle(s, lv);
      if (b.t === 0) startMove(b, 'stand', STAND_FRAMES);
      break;
    case 'dazed':
      if (b.t === 0) startMove(b, 'stand', STAND_FRAMES);
      break;
    default:
      startMove(b, 'stand', STAND_FRAMES);
  }
}

/** A snowball lobbed at a player, from its raised twig of an arm. */
function throwSnowball(s: LrState, b: LrBoss): void {
  const target = randomUp(s);
  if (!target) return;
  const ball = SHOT_BOX.snowball;
  const mx = b.x + (SNOWMAN_W >> 1) + b.face * 22 * SUB - (ball.w >> 1);
  const my = b.y + 18 * SUB;
  // Its middle onto theirs, `frames` from now: across at an even pace, and
  // up just enough to fall onto them then (it gains SNOWBALL_GRAVITY a frame).
  const dx = target.x + (PLAYER_W >> 1) - (ball.w >> 1) - mx;
  const dy = target.y + (PLAYER_H >> 1) - (ball.h >> 1) - my;
  const frames = Math.max(SNOWBALL_FLIGHT, Math.min(SNOWBALL_FLIGHT_MAX, Math.ceil(Math.abs(dx) / SNOWBALL_SPEED)));
  const vx = (dx / frames) | 0;
  const vy = ((dy - (SNOWBALL_GRAVITY * frames * (frames + 1)) / 2) / frames) | 0;
  addShot(s, { kind: 'snowball', x: mx, y: my, vx, vy, t: 0 });
  cue('boss-fire', mx);
}

/** An icicle down from over the summit: on someone, or anywhere. */
function dropIcicle(s: LrState, lv: LrLevel): void {
  const ice = SHOT_BOX.icicle;
  const pick = nextRandom(s);
  const target = pick & 1 ? randomUp(s) : null;
  const x = target
    ? target.x + (PLAYER_W >> 1)
    : (lv.arenaCam + 24 + ((pick >>> 1) % (LR_VIEW_W - 48))) * SUB;
  addShot(s, { kind: 'icicle', x: x - (ice.w >> 1), y: -ice.h, vx: 0, vy: 0, t: 0 });
}

// The Wind-up Samurai marches at the group, raises its sword and slashes a
// blade along the floor; every third slash its spring runs down and it
// slumps (the time to beat it) until its key winds it back up. Staffs and
// stars land but while its sword is up or coming down (stars clatter off
// it then); its body hurts but while it's run down.

function stepWindUpSamurai(s: LrState, lv: LrLevel, b: LrBoss): void {
  const minX = (lv.arenaCam + 16) * SUB;
  const maxX = (lv.arenaCam + LR_VIEW_W - 16) * SUB - SAMURAI_W;
  const mid = b.x + (SAMURAI_W >> 1);
  switch (b.move) {
    case 'march': {
      const centre = groupCentre(s);
      if (centre !== null) {
        b.face = centre < mid ? -1 : 1;
        if (Math.abs(centre - mid) > MARCH_STOP * SUB) b.x = Math.max(minX, Math.min(maxX, b.x + b.face * MARCH_SPEED));
      }
      if (b.t > 0 && b.t % CLANK_EVERY === 0) cue('clank', mid);
      if (b.t === 0) {
        startMove(b, 'raise', RAISE_FRAMES);
        cue('boss-shake', mid);
      }
      break;
    }
    case 'raise':
      if (b.t === 0) {
        startMove(b, 'slash', SLASH_FRAMES);
        slashBlade(s, b);
      }
      break;
    case 'slash':
      if (b.t > 0) break;
      b.round = (b.round + 1) & 0xffff;
      if (b.round % SLASHES === 0) {
        // Its spring has run down: it slumps where it stands.
        startMove(b, 'dazed', RUNDOWN_FRAMES);
        cue('boss-slam', mid);
      } else {
        startMove(b, 'march', MARCH_FRAMES);
      }
      break;
    case 'dazed':
      if (b.t === 0) startMove(b, 'wind', WIND_FRAMES);
      break;
    case 'wind':
      if (b.t % WIND_TURN === 0) cue('wind', mid);
      if (b.t === 0) startMove(b, 'march', MARCH_FRAMES);
      break;
    default:
      startMove(b, 'march', MARCH_FRAMES);
  }
}

/** Its blade, off its sword along the floor the way it faces. */
function slashBlade(s: LrState, b: LrBoss): void {
  const blade = SHOT_BOX.blade;
  const x = b.face > 0 ? b.x + SAMURAI_W : b.x - blade.w;
  addShot(s, { kind: 'blade', x, y: STREET_Y - blade.h, vx: b.face * SLASH_SPEED, vy: 0, t: SLASH_FLY });
  cue('slash', x);
}

// The Thunder Drummer floats level with the group, swaying, and throws
// sparks at them; then in turn it beats its drums (each beat brings a bolt
// down where a player is, after a warning), charges a beam along its height
// (and sags, winded, after it), or rises to the top of the sky and rains
// sparks. Its storm stops every star while it drums or rains; stars and
// staffs land the rest of the time. Its body hurts unless it's winded.

/** The middle height of the players who are up, SUB, or null. */
function groupMidY(s: LrState): number | null {
  let sum = 0;
  let n = 0;
  for (const p of s.players) {
    if (!isUp(p)) continue;
    sum += p.y + (PLAYER_H >> 1);
    n++;
  }
  return n > 0 ? (sum / n) | 0 : null;
}

/** Its middle toward `midY` (SUB), `speed` SUB a frame at most, inside the
 *  sky. */
function driftTo(b: LrBoss, midY: number, speed = THUNDER_DRIFT): void {
  b.y += Math.max(-speed, Math.min(speed, midY - (b.y + (THUNDER_H >> 1))));
  b.y = Math.max(THUNDER_TOP, Math.min(THUNDER_LOW, b.y));
}

function stepThunderDrummer(s: LrState, lv: LrLevel, b: LrBoss): void {
  const mid = b.x + (THUNDER_W >> 1);
  b.face = -1;
  switch (b.move) {
    case 'float': {
      b.wob = (b.wob + 1) & 0xffff;
      b.x = thunderHome(lv) + bob(b.wob, 256, THUNDER_SWAY);
      const y = groupMidY(s);
      if (y !== null) driftTo(b, y);
      if (SPARK_AT.includes(b.t)) throwSpark(s, b);
      if (b.t > 0) break;
      const turn = b.round % 3;
      b.round = (b.round + 1) & 0xffff;
      if (turn === 0) {
        startMove(b, 'beat', BEAT_FRAMES);
      } else if (turn === 1) {
        startMove(b, 'zap', ZAP_FRAMES);
        cue('boss-shake', mid);
      } else {
        startMove(b, 'rain', RAIN_FRAMES);
        cue('gust', mid);
      }
      break;
    }
    case 'beat':
      if (BEATS.includes(b.t)) callBolt(s, b);
      if (b.t === 0) startMove(b, 'float', FLOAT_FRAMES);
      break;
    case 'zap':
      if (b.t === ZAP_FRAMES - ZAP_CHARGE) cue('zap', mid);
      if (b.t === 0) startMove(b, 'dazed', DAZED_FRAMES);
      break;
    case 'rain':
      driftTo(b, THUNDER_TOP + (THUNDER_H >> 1), RAIN_RISE);
      if (b.t > 0 && b.t % RAIN_EVERY === 0) rainSpark(s, lv);
      if (b.t === 0) startMove(b, 'float', FLOAT_FRAMES);
      break;
    case 'dazed':
      // Winded: it sinks toward the clouds, smoking.
      b.y = Math.min(THUNDER_LOW, b.y + 4);
      if (b.t === 0) startMove(b, 'float', FLOAT_FRAMES);
      break;
    default:
      startMove(b, 'float', FLOAT_FRAMES);
  }
}

/** Its mouth, SUB: on its left, the side it faces the group from. */
export const thunderMouth = (b: LrBoss): { x: number; y: number } => ({
  x: b.x + THUNDER_MOUTH_X * SUB, y: b.y + THUNDER_MOUTH_Y * SUB,
});

/** A spark at where a player is now, from its mouth. */
function throwSpark(s: LrState, b: LrBoss): void {
  const target = randomUp(s);
  if (!target) return;
  const sp = SHOT_BOX.spark;
  const m = thunderMouth(b);
  const dx = target.x + (PLAYER_W >> 1) - m.x;
  const dy = target.y + (PLAYER_H >> 1) - m.y;
  // Straight at them, no faster than SPARK_SPEED either way.
  const steps = Math.max(SPARK_AIM, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / SPARK_SPEED));
  addShot(s, {
    kind: 'spark', x: m.x - (sp.w >> 1), y: m.y - (sp.h >> 1), vx: (dx / steps) | 0, vy: (dy / steps) | 0, t: SPARK_FRAMES,
  });
  cue('boss-fire', m.x);
}

/** A drum beat: a bolt called down where a player is now, striking
 *  BOLT_WARN frames later. */
function callBolt(s: LrState, b: LrBoss): void {
  cue('drum', b.x + (THUNDER_W >> 1));
  const target = randomUp(s);
  if (!target) return;
  // (One more: the shots step on this same frame.)
  addShot(s, {
    kind: 'bolt', x: target.x + (PLAYER_W >> 1) - (BOLT_W >> 1), y: 16 * SUB, vx: 0, vy: 0, t: BOLT_WARN + BOLT_STRIKE + 1,
  });
}

/** A spark falling from the top of the sky: over a player, or anywhere
 *  across the picture short of the Drummer (the game's dice). */
function rainSpark(s: LrState, lv: LrLevel): void {
  const sp = SHOT_BOX.spark;
  const pick = nextRandom(s);
  const target = pick & 1 ? randomUp(s) : null;
  const x = target ? target.x + (PLAYER_W >> 1) : (lv.arenaCam + 16 + ((pick >>> 1) % 320)) * SUB;
  addShot(s, { kind: 'spark', x: x - (sp.w >> 1), y: 14 * SUB, vx: 0, vy: RAIN_FALL, t: SPARK_FRAMES });
}

/** The Thunder Drummer's beam while it fires: from its mouth to the
 *  picture's left edge along its height (SUB), or null. */
export function thunderBeam(s: LrState): { x: number; y: number; w: number; h: number } | null {
  const b = s.boss;
  if (b.kind !== 'thunder' || b.stage !== 'fight' || b.move !== 'zap' || b.t > ZAP_FRAMES - ZAP_CHARGE || b.t === 0) return null;
  const m = thunderMouth(b);
  const x = s.cam * SUB;
  return { x, y: m.y - (BEAM_H >> 1), w: Math.max(0, m.x - x), h: BEAM_H };
}

/** Can a staff reach it, and does its body hurt? */
function bossExposed(b: LrBoss): boolean {
  if (b.kind === 'tanuki') return b.move === 'dazed';
  if (b.kind === 'samurai') return b.move !== 'raise' && b.move !== 'slash';
  if (b.kind === 'thunder') return b.move !== 'beat' && b.move !== 'rain';
  if (b.kind === 'snowman') return b.move !== 'tuck' && b.move !== 'roll';
  return b.kind === 'lantern' || b.y < CATFISH_EXPOSED_Y;
}

function bossHurts(b: LrBoss): boolean {
  if (b.kind === 'lantern' || b.kind === 'thunder' || b.kind === 'samurai') return b.move !== 'dazed';
  if (b.kind === 'tanuki') return b.move === 'hop' || b.move === 'drum';
  if (b.kind === 'snowman') return b.move === 'roll';
  return b.move === 'leap' || b.move === 'beach';
}

/** The wind on a player this frame, SUB across: a gust on a windy stage,
 *  or the Snow Daruma's blizzard blowing them back from it. None on a ninja
 *  frozen in their ice: it holds them where they stand. */
function windOn(s: LrState, p: LrPlayer): number {
  if (p.ice > 0) return 0;
  const b = s.boss;
  if (b.kind === 'snowman' && b.stage === 'fight' && b.move === 'blizzard') {
    return (p.x + (PLAYER_W >> 1) < b.x + (SNOWMAN_W >> 1) ? -1 : 1) * BLIZZARD_PUSH;
  }
  if (gustOf(s).phase !== 'blow') return 0;
  return s.gustDir * (p.ground ? GUST_PUSH : GUST_PUSH_AIR);
}

/** A fire, a snowball or an icicle: in the air at 0, spent at -1. */
const isLobbed = (kind: LrShot['kind']): boolean => kind === 'fire' || kind === 'snowball' || kind === 'icicle';

function stepShots(s: LrState): void {
  if (s.shots.length === 0) return;
  // Off the picture, they're gone (a boss's are in its arena, the picture).
  const left = (s.cam - 32) * SUB;
  const right = (s.cam + LR_VIEW_W + 32) * SUB;
  for (const sh of s.shots) {
    if (sh.kind === 'snowball' || sh.kind === 'icicle') {
      // Lobbed, or falling straight: it shatters where it comes down.
      if (sh.t < 0) continue;
      sh.vy = Math.min(FALL_MAX, sh.vy + (sh.kind === 'snowball' ? SNOWBALL_GRAVITY : GRAVITY));
      sh.x += sh.vx;
      sh.y += sh.vy;
      if (sh.y + SHOT_BOX[sh.kind].h >= STREET_Y) {
        sh.y = STREET_Y - SHOT_BOX[sh.kind].h;
        sh.t = -1;
        cue('shatter', sh.x);
      }
    } else if (sh.kind === 'frost' || sh.kind === 'gale' || sh.kind === 'leaf' || sh.kind === 'spark') {
      // A breath, a gale, a leaf or a spark flies on, through everything.
      sh.x += sh.vx;
      sh.y += sh.vy;
      sh.t--;
    } else if (sh.kind === 'bolt') {
      // Its warning, then the strike.
      if (--sh.t === BOLT_STRIKE) cue('thunder', sh.x);
    } else if (sh.kind === 'fire') {
      // Spent on someone last frame: it goes, and never lands as a flame.
      if (sh.t < 0) continue;
      sh.vy = Math.min(FALL_MAX, sh.vy + FIRE_GRAVITY);
      sh.x += sh.vx;
      sh.y += sh.vy;
      if (sh.y + SHOT_BOX.fire.h >= STREET_Y) {
        // It lands and burns a while where it fell.
        const flame = SHOT_BOX.flame;
        sh.kind = 'flame';
        sh.x += (SHOT_BOX.fire.w - flame.w) >> 1;
        sh.y = STREET_Y - flame.h;
        sh.vx = 0;
        sh.vy = 0;
        sh.t = FLAME_FRAMES;
      }
    } else if (sh.kind === 'flame') {
      sh.t--;
    } else {
      // Waves and bubbles roll on.
      sh.x += sh.vx;
      sh.t--;
    }
  }
  s.shots = s.shots.filter((sh) =>
    (isLobbed(sh.kind) ? sh.t >= 0 : sh.t > 0) && sh.x > left && sh.x < right);
}

/** Staffs on the boss: one hit at a time, then it flashes. */
function hitBoss(s: LrState): void {
  const b = s.boss;
  if (b.stage === 'fight' && b.move === 'kettle') {
    hitKettles(s);
    return;
  }
  if (!bossOpen(b)) return;
  const body = bossBody(b);
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const staff = staffBox(s.players[seat]!);
    if (!staff || !overlaps(staff.x, staff.y, staff.w, staff.h, body.x, body.y, body.w, body.h)) continue;
    strikeBoss(s, seat, staff.x + (staff.w >> 1), staff.y);
    return;
  }
}

/** Can a blow land on the boss now? */
const bossOpen = (b: LrBoss): boolean => b.stage === 'fight' && b.hurt === 0 && bossExposed(b);

/** A blow on the boss from `seat`'s staff or shuriken (its score pops at
 *  x, y): it flashes a while, and goes down when it runs out of hits. */
function strikeBoss(s: LrState, seat: number, x: number, y: number): void {
  const b = s.boss;
  const p = s.players[seat]!;
  const box = bossBox(b.kind);
  b.hp -= 1;
  b.hurt = hitGap(b.kind);
  p.score += BOSS_HIT_POINTS;
  addPop(s, x, y, BOSS_HIT_POINTS, seat);
  cue('boss-hit', b.x + (box.w >> 1));
  if (b.hp > 0) return;
  // It goes down: its fire, bubbles and snowballs go with it, and everyone
  // on the road shares the win.
  b.hp = 0;
  b.stage = 'dying';
  b.t = BOSS_DYING_FRAMES;
  b.vx = 0;
  b.vy = 0;
  s.shots = [];
  cue('boss-down', b.x + (box.w >> 1));
  const copy = isCopy(levelOf(s), b);
  const bonus = copy ? COPY_BONUS : BOSS_BONUS;
  for (let k = 0; k < LR_SEATS; k++) {
    const q = s.players[k]!;
    if (!q.on) continue;
    q.score += bonus;
    q.purse = Math.min(PURSE_MAX, q.purse + (copy ? COPY_PURSE : BOSS_PURSE));
    addPop(s, q.x + (PLAYER_W >> 1), q.y, bonus, k);
  }
}

/** Its body (when it hurts) and its shots hurt; a snow spirit's frost
 *  freezes instead. The frozen are safe in their ice. */
function touchBoss(s: LrState): void {
  const b = s.boss;
  if (b.stage !== 'fight' && s.shots.length === 0) return;
  const body = bossBody(b);
  const beam = thunderBeam(s);
  for (const p of s.players) {
    if (!isUp(p) || p.hurt > 0 || p.ice > 0) continue;
    const mid = p.x + (PLAYER_W >> 1);
    if (b.stage === 'fight' && bossHurts(b)
      && overlaps(p.x, p.y, PLAYER_W, PLAYER_H, body.x + 6 * SUB, body.y + 6 * SUB, body.w - 12 * SUB, body.h - 8 * SUB)) {
      hurtPlayer(p, body.x + (body.w >> 1) < mid);
      continue;
    }
    if (beam && overlaps(p.x, p.y, PLAYER_W, PLAYER_H, beam.x, beam.y, beam.w, beam.h)) {
      hurtPlayer(p, false);
      continue;
    }
    for (const sh of s.shots) {
      const sb = SHOT_BOX[sh.kind];
      if (isLobbed(sh.kind) && sh.t < 0) continue;
      if (sh.t <= 0 && !isLobbed(sh.kind)) continue;
      // A gale only blows; a bolt only hurts once it strikes.
      if (sh.kind === 'gale' || (sh.kind === 'bolt' && sh.t > BOLT_STRIKE)) continue;
      if (sh.kind === 'bolt') {
        if (!overlaps(p.x, p.y, PLAYER_W, PLAYER_H, sh.x, sh.y, sb.w, sb.h)) continue;
        hurtPlayer(p, sh.x + (sb.w >> 1) < mid);
        break;
      }
      if (!overlaps(p.x, p.y, PLAYER_W, PLAYER_H, sh.x + SUB, sh.y + SUB, sb.w - 2 * SUB, sb.h - SUB)) continue;
      if (sh.kind === 'frost') {
        freeze(p);
        sh.t = 0; // spent
        break;
      }
      hurtPlayer(p, sh.x + (sb.w >> 1) < mid);
      if (isLobbed(sh.kind)) {
        sh.t = -1; // spent
        if (sh.kind !== 'fire') cue('shatter', sh.x);
      } else if (sh.kind === 'bubble' || sh.kind === 'leaf' || sh.kind === 'spark') {
        sh.t = 0; // popped, or spent on them
      }
      break;
    }
  }
}

// ── Towns ────────────────────────────────────────────────────────────────────
//
// No yokai and no boss: stalls to walk up to, UP to buy or play, and a far
// gate. The group goes on LEAVE_FRAMES after the first of them reaches it
// (at once, nearly, when they all have).

/** How near a stall's middle a player stands to use it, px. */
const SPOT_REACH = 12;
/** How far your feet may be from a stall's street, px. */
const SPOT_STEP = 2;
/** How near the far gate's middle counts as there, px. */
const GATE_REACH = 20;
export const LEAVE_FRAMES = 600;
const LEAVE_ALL_FRAMES = 60;
/** The daruma watches this long once it turns round; a racer who moves
 *  after the first DARUMA_GRACE frames of it goes back to the post. */
export const DARUMA_WATCH = 80;
export const DARUMA_GRACE = 10;
/** Its back is turned (it chants) DARUMA_CHANT frames, and up to
 *  DARUMA_CHANT_SPAN more, picked with the game's dice. */
const DARUMA_CHANT = 70;
const DARUMA_CHANT_SPAN = 110;
/** A racer this near the daruma's middle (either side) has reached it, px. */
const DARUMA_REACH = 10;
/** The daruma's height, px: feet above its head don't touch it. */
export const DARUMA_H = 30;
/** A racer this far behind the start post has left the race, px. */
const RACE_LEAVE = 24;

function tell(p: LrPlayer, note: number, n = 0): void {
  p.note = note;
  p.noteN = n;
  p.noteT = NOTE_FRAMES;
}

/** Pay `price` from the purse, or say how much it takes. */
function pay(p: LrPlayer, price: number): boolean {
  if (p.purse < price) {
    tell(p, LR_NOTE.need, price);
    cue('nope', p.x);
    return false;
  }
  p.purse -= price;
  return true;
}

/** UP at a stall: the nearest one within reach, standing on the street in
 *  front of it (not on a roof above it), if any. */
function useSpot(s: LrState, seat: number): void {
  const lv = levelOf(s);
  if (lv.spots.length === 0) return;
  const p = s.players[seat]!;
  const mid = (p.x + (PLAYER_W >> 1)) >> 4;
  const feet = (p.y + PLAYER_H) >> 4;
  let spot: LrSpot | null = null;
  for (const sp of lv.spots) {
    if (Math.abs(feet - sp.y) > SPOT_STEP) continue;
    const d = Math.abs(sp.x - mid);
    if (d <= SPOT_REACH && (!spot || d < Math.abs(spot.x - mid))) spot = sp;
  }
  if (!spot) return;
  if (spot.kind === 'gear') buyGear(s, seat, spot.gear);
  else if (spot.kind === 'tea') drinkTea(p);
  else if (spot.kind === 'fortune') drawFortune(s, seat);
  else if (spot.kind === 'fish') buyScoop(p);
  else joinRace(s, seat);
}

/** The Outfitter: on in a puff of smoke, ninja style. */
function buyGear(s: LrState, seat: number, bit: number): void {
  const p = s.players[seat]!;
  const id = gearOfBit(bit);
  if (!id) return;
  if (p.gear & bit) {
    tell(p, LR_NOTE.yours);
    cue('nope', p.x);
    return;
  }
  if (!pay(p, LR_GEAR[id].price)) return;
  p.gear |= bit;
  tell(p, LR_NOTE.bought, bit);
  addPuff(s, p, seat);
  cue('buy', p.x);
}

/** The tea house: tea and dango, hearts back. */
function drinkTea(p: LrPlayer): void {
  if (p.hp >= MAX_HP) {
    tell(p, LR_NOTE.full);
    cue('nope', p.x);
    return;
  }
  if (!pay(p, TEA_PRICE)) return;
  p.hp = MAX_HP;
  tell(p, LR_NOTE.tea);
  cue('heal', p.x);
}

/** The fortune stand: a slip drawn with the game's dice, so every copy
 *  draws the same one. One in eight a great blessing (mon back and more),
 *  two a blessing, three a small one, two a curse. */
function drawFortune(s: LrState, seat: number): void {
  const p = s.players[seat]!;
  if (!pay(p, FORTUNE_PRICE)) return;
  const draw = nextRandom(s) % 8;
  if (draw === 0) {
    p.purse = Math.min(PURSE_MAX, p.purse + FORTUNE_GREAT);
    tell(p, LR_NOTE.great, FORTUNE_GREAT);
    cue('win', p.x);
  } else if (draw < 3) {
    p.score += FORTUNE_BLESSING;
    tell(p, LR_NOTE.blessing, FORTUNE_BLESSING);
    cue('bonus', p.x);
  } else if (draw < 6) {
    p.score += FORTUNE_SMALL;
    tell(p, LR_NOTE.small, FORTUNE_SMALL);
    cue('coin', p.x);
  } else {
    tell(p, LR_NOTE.curse);
    cue('nope', p.x);
  }
}

// ── The goldfish tub ─────────────────────────────────────────────────────────

/** The tub's water reaches this far either side of its middle, px: a
 *  player in front of any of it can dip. */
export const TUB_HALF = 22;
/** A dip catches a fish whose middle is this near the scoop's, px. */
const FISH_REACH = 6;
/** The scoop goes in this far in front of the player's middle, px. */
export const SCOOP_AHEAD = 6;
/** Frames a fish caught is gone before the keeper tips another in. */
export const FISH_BACK = 300;
/** Frames each fish takes to swim the tub and back. The first is the golden one: quick. */
const FISH_LAPS: readonly number[] = [92, 150, 190, 124, 170];

/** A goldfish in the tub, where it swims this frame. */
export interface LrFish {
  /** Which (LrTown.fish): 0 is the golden one. */
  i: number;
  /** Its middle, px; the way it swims. */
  x: number;
  dir: 1 | -1;
  gold: boolean;
}

/** The fish in the stage's tub now (none without one), from the frame:
 *  each swims across and back at its own pace. */
export function fishOf(s: LrState): LrFish[] {
  const tub = levelOf(s).spots.find((sp) => sp.kind === 'fish');
  if (!tub) return [];
  const out: LrFish[] = [];
  for (let i = 0; i < FISH_COUNT; i++) {
    if (s.town.fish[i]! > 0) continue;
    const lap = FISH_LAPS[i]!;
    const half = lap >> 1;
    const k = (s.frame + i * 37) % lap;
    const along = k < half ? k : lap - k;
    out.push({ i, x: tub.x - TUB_HALF + 3 + (((TUB_HALF * 2 - 6) * along) / half | 0), dir: k < half ? 1 : -1, gold: i === 0 });
  }
  return out;
}

/** The goldfish tub a player stands in front of (on its street), or null. */
export function atTub(lv: LrLevel, p: LrPlayer): LrSpot | null {
  const mid = (p.x + (PLAYER_W >> 1)) >> 4;
  const feet = (p.y + PLAYER_H) >> 4;
  return lv.spots.find((sp) => sp.kind === 'fish' && Math.abs(sp.x - mid) <= TUB_HALF && Math.abs(feet - sp.y) <= SPOT_STEP) ?? null;
}

/** UP at the tub: a paper scoop for a mon. */
function buyScoop(p: LrPlayer): void {
  if (p.scoop > 0) {
    tell(p, LR_NOTE.yours);
    cue('nope', p.x);
    return;
  }
  if (!pay(p, SCOOP_PRICE)) return;
  p.scoop = SCOOP_DIPS;
  tell(p, LR_NOTE.scoop);
  cue('buy', p.x);
}

/** B at the tub with a scoop: a dip, right in front of them. A fish under
 *  it is caught (the golden one tears the paper, but it's worth it); every
 *  dip wears the paper, and the last tears it. */
function dipScoop(s: LrState, seat: number): void {
  const p = s.players[seat]!;
  p.scoop -= 1;
  p.cool = SWING_COOL;
  cue('dip', p.x);
  const at = ((p.x + (PLAYER_W >> 1)) >> 4) + p.face * SCOOP_AHEAD;
  let best: LrFish | null = null;
  for (const f of fishOf(s)) {
    if (Math.abs(f.x - at) <= FISH_REACH && (!best || Math.abs(f.x - at) < Math.abs(best.x - at))) best = f;
  }
  if (!best) {
    tell(p, LR_NOTE.missed, p.scoop);
    return;
  }
  s.town.fish[best.i] = FISH_BACK;
  const mon = best.gold ? GOLD_FISH_MON : FISH_MON;
  if (best.gold) p.scoop = 0;
  p.purse = Math.min(PURSE_MAX, p.purse + mon);
  p.score += mon * 100;
  addPop(s, best.x * SUB, p.y - 4 * SUB, mon * 100, seat);
  tell(p, LR_NOTE.fish, mon);
  cue(best.gold ? 'bonus' : 'coin', best.x * SUB);
}

// ── The hot spring ───────────────────────────────────────────────────────────

/** Sitting in the hot spring: a heart back every BATH_HEAL frames. */
export const BATH_HEAL = 60;

/** In the spring: standing on its floor, a tile under the street. */
function inSpring(lv: LrLevel, p: LrPlayer): boolean {
  return p.ground && isSpring(lv, (p.x + (PLAYER_W >> 1)) >> 8, ((p.y + PLAYER_H) >> 8) - 1);
}

function soak(s: LrState, lv: LrLevel): void {
  if (s.frame % BATH_HEAL !== 0) return;
  for (const p of s.players) {
    if (!isUp(p) || p.hp >= MAX_HP || !inSpring(lv, p)) continue;
    p.hp += 1;
    tell(p, LR_NOTE.soak);
    cue('heal', p.x);
  }
}

/** The Daruma Dash's start post: in the race (the daruma starts chanting
 *  if nobody was in it). */
function joinRace(s: LrState, seat: number): void {
  const p = s.players[seat]!;
  const t = s.town;
  const bit = 1 << seat;
  if (t.won & bit) {
    tell(p, LR_NOTE.wonAlready);
    cue('nope', p.x);
    return;
  }
  if (t.racing & bit) return;
  if (t.racing === 0) {
    t.watch = false;
    t.darT = DARUMA_CHANT + (nextRandom(s) % DARUMA_CHANT_SPAN);
  }
  t.racing |= bit;
  tell(p, LR_NOTE.dash);
  cue('turn', p.x);
}

/**
 * The Daruma Dash, red light and green light: while the daruma's back is
 * turned the racers run at it; when it turns round, anyone it sees moving
 * (walking or in the air) after a moment's grace goes back to the start
 * post. The first touch wins RACE_PRIZE mon, once a visit for each player.
 */
function stepDaruma(s: LrState, lv: LrLevel): void {
  const course = lv.course;
  if (!course) return;
  const t = s.town;
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const bit = 1 << seat;
    if (!(t.racing & bit)) continue;
    const p = s.players[seat]!;
    // Out of the race: gone from the seat, or walked back behind the post.
    if (!isUp(p) || ((p.x + (PLAYER_W >> 1)) >> 4) < course.start - RACE_LEAVE) t.racing &= ~bit;
  }
  if (t.racing === 0) {
    t.watch = false;
    t.darT = 0;
    return;
  }
  if (t.darT > 0) t.darT--;
  if (t.darT === 0) {
    t.watch = !t.watch;
    t.darT = t.watch ? DARUMA_WATCH : DARUMA_CHANT + (nextRandom(s) % DARUMA_CHANT_SPAN);
    if (t.watch) cue('turn', course.end * SUB);
  }
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const bit = 1 << seat;
    if (!(t.racing & bit)) continue;
    const p = s.players[seat]!;
    // Seen moving (walking, or in the air) once the grace is up: back to
    // the start post, even with a hand out to the daruma.
    if (t.watch && t.darT <= DARUMA_WATCH - DARUMA_GRACE && (p.vx !== 0 || !p.ground)) {
      const spot = safeSpot(lv, course.start);
      p.x = spot.x;
      p.y = spot.y;
      p.vx = 0;
      p.vy = 0;
      p.ground = true;
      p.swing = 0;
      addPuff(s, p, seat);
      tell(p, LR_NOTE.caught);
      cue('caught', p.x);
      continue;
    }
    // A touch: beside it, and low enough to touch it (over its head, or
    // landing past it, doesn't count).
    if (Math.abs(((p.x + (PLAYER_W >> 1)) >> 4) - course.end) <= DARUMA_REACH && p.y + PLAYER_H > STREET_Y - DARUMA_H * SUB) {
      t.racing &= ~bit;
      t.won |= bit;
      p.purse = Math.min(PURSE_MAX, p.purse + RACE_PRIZE);
      p.score += RACE_POINTS;
      addPop(s, p.x + (PLAYER_W >> 1), p.y, RACE_POINTS, seat);
      tell(p, LR_NOTE.winner, RACE_PRIZE);
      cue('win', p.x);
    }
  }
}

/** A town's frame: the race, the spring, the tub, then the far gate. */
function stepTown(s: LrState, lv: LrLevel): void {
  stepDaruma(s, lv);
  soak(s, lv);
  for (let i = 0; i < FISH_COUNT; i++) if (s.town.fish[i]! > 0) s.town.fish[i] = s.town.fish[i]! - 1;
  const t = s.town;
  const gateX = lv.gateCol * LR_TILE + (LR_TILE >> 1);
  const there = (p: LrPlayer): boolean => isUp(p) && ((p.x + (PLAYER_W >> 1)) >> 4) >= gateX - GATE_REACH;
  if (t.leave < 0) {
    if (s.players.some(there)) {
      t.leave = LEAVE_FRAMES;
      cue('gate', gateX * SUB);
    }
    return;
  }
  const up = s.players.filter(isUp);
  if (up.length > 0 && up.every(there)) t.leave = Math.min(t.leave, LEAVE_ALL_FRAMES);
  if (--t.leave <= 0) nextStage(s);
}

// ── The wind ─────────────────────────────────────────────────────────────────
//
// On a windy stage the gusts come round every GUST_PERIOD frames: calm for
// GUST_CALM, then the snow streaks show which way the next one goes for
// GUST_WARN, then it blows for the rest. They stop when the boss comes.

export const GUST_PERIOD = 480;
export const GUST_CALM = 240;
export const GUST_WARN = 60;
/** SUB a frame a gust pushes, on the ground and in the air. */
export const GUST_PUSH = 8;
export const GUST_PUSH_AIR = 12;

export type LrGustPhase = 'calm' | 'warn' | 'blow';

/** The gusts now: calm, a gust coming, or blowing, the way it goes, and
 *  frames into its phase. */
export function gustOf(s: LrState): { phase: LrGustPhase; dir: 1 | -1; t: number } {
  const g = s.gust;
  if (!levelOf(s).windy || s.boss.stage !== 'wait' || g < GUST_CALM) return { phase: 'calm', dir: s.gustDir, t: g };
  if (g < GUST_CALM + GUST_WARN) return { phase: 'warn', dir: s.gustDir, t: g - GUST_CALM };
  return { phase: 'blow', dir: s.gustDir, t: g - GUST_CALM - GUST_WARN };
}

/** The gusts' round goes on; each one's way is picked with the game's
 *  dice as it is about to come (into the group's faces two times in three). */
function stepWind(s: LrState, lv: LrLevel): void {
  if (!lv.windy || s.boss.stage !== 'wait') return;
  s.gust = (s.gust + 1) % GUST_PERIOD;
  if (s.gust !== GUST_CALM) return;
  s.gustDir = nextRandom(s) % 3 === 0 ? 1 : -1;
  cue('gust', (s.cam + (LR_VIEW_W >> 1)) * SUB);
}

// ── The frame ────────────────────────────────────────────────────────────────

/** Everyone at the start of the next stage, scores kept: after the last,
 *  the first again, a lap on. */
function nextStage(s: LrState): void {
  if (s.stage + 1 < LR_STAGES.length) {
    startStage(s, s.stage + 1);
  } else {
    s.laps += 1;
    startStage(s, 0);
  }
}

/** Everyone at the start of `stage`, scores, purses, gear and hearts kept
 *  (a knocked-out player comes back with all their hearts). */
function startStage(s: LrState, stage: number): void {
  s.stage = stage;
  const lv = levelOf(s);
  s.intro = INTRO_FRAMES;
  s.cam = 0;
  s.camSub = 0;
  s.enemies = spawnEnemies(lv, s.laps);
  s.items = spawnItems(lv);
  s.pops = [];
  s.puffs = [];
  s.boss = newBoss(lv);
  s.shots = [];
  s.town = newTown();
  s.lit = 0;
  s.stars = [];
  s.gust = 0;
  s.gustDir = -1;
  s.gates = lv.doors.map(() => 0);
  s.lifts = lv.doors.map(() => 0);
  s.spins = lv.revolvers.map(() => 0);
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const p = s.players[seat]!;
    // A paper scoop doesn't leave the tub.
    p.scoop = 0;
    if (!p.on) continue;
    // Hearts carry on, so a rice ball, the tea house and the bath count.
    if (p.ko > 0 || p.hp <= 0) p.hp = MAX_HP;
    p.ko = 0;
    p.hurt = RESPAWN_SAFE;
    p.face = 1;
    placePlayer(s, seat);
  }
}

/**
 * Run one frame on the four seats' pads (seat 0 first). Mutates `s`. What
 * the frame did that makes a sound is pushed onto `sounds`, if given; the
 * state is the same either way.
 */
/** THE END: the card after the run's last stage. */
export const isTheEnd = (s: LrState): boolean => s.phase === 'clear' && s.stage === LR_STAGES.length - 1;

export function stepLanternRoad(s: LrState, pads: readonly number[], sounds?: LrCue[]): void {
  const outer = cues;
  cues = sounds ?? null;
  try {
    stepFrame(s, pads);
  } finally {
    cues = outer;
  }
}

function stepFrame(s: LrState, pads: readonly number[]): void {
  s.frame = (s.frame + 1) >>> 0;
  for (const pop of s.pops) {
    pop.t -= 1;
    pop.y -= 8;
  }
  if (s.pops.length && s.pops[0]!.t <= 0) s.pops = s.pops.filter((p) => p.t > 0);
  for (const puff of s.puffs) puff.t -= 1;
  if (s.puffs.length && s.puffs[0]!.t <= 0) s.puffs = s.puffs.filter((p) => p.t > 0);

  if (s.phase === 'clear') {
    // The card is up: players come and go, nobody moves.
    for (let seat = 0; seat < LR_SEATS; seat++) {
      const pad = (pads[seat] ?? 0) & 0xff;
      s.players[seat]!.pad = pad;
      presence(s, seat, pad);
    }
    if (--s.phaseT <= 0) {
      s.phase = 'play';
      s.phaseT = 0;
      nextStage(s);
    }
    return;
  }

  // The picture moves on (on the river), and the boat with it.
  const lv = levelOf(s);
  const before = lv.rafts.length > 0 ? raftsAt(lv, s.cam, s.camSub, (s.frame - 1) >>> 0) : null;
  scrollStage(s);
  if (before) carryRiders(s, before);
  stepWind(s, lv);
  for (let seat = 0; seat < LR_SEATS; seat++) stepPlayer(s, seat, (pads[seat] ?? 0) & 0xff);
  if (lv.doors.length > 0 || lv.revolvers.length > 0 || lv.spears.length > 0) stepCastle(s, lv);
  stepCamera(s);
  for (const e of s.enemies) stepEnemy(s, e);
  stepBoss(s);
  stepShots(s);
  stepStars(s);
  hitEnemies(s);
  smashIce(s);
  hitBoss(s);
  touchEnemies(s);
  touchBoss(s);
  collectItems(s);
  ageDrops(s);
  if (lv.lamps.length > 0) lightLamps(s, lv);
  if (s.enemies.length > 0 && s.enemies.every((e) => e.gone)) s.enemies = [];
  else if (s.frame % 600 === 0) s.enemies = s.enemies.filter((e) => !e.gone);

  if (s.intro > 0) s.intro--;
  if (lv.kind === 'town') {
    stepTown(s, lv);
    return;
  }
  // Through the stage's gate, once its guardian is gone and the gate is open:
  // the stage is cleared.
  const gateX = (lv.gateCol * TILE_SUB) + (TILE_SUB >> 1);
  if (s.boss.stage === 'done' && s.boss.t === 0 && s.players.some((p) => isUp(p) && p.x + (PLAYER_W >> 1) >= gateX)) {
    const last = s.stage === LR_STAGES.length - 1;
    s.phase = 'clear';
    s.phaseT = last ? END_FRAMES : CLEAR_FRAMES;
    for (let seat = 0; seat < LR_SEATS; seat++) {
      const p = s.players[seat]!;
      if (!p.on) continue;
      p.score += CLEAR_BONUS;
      p.vx = 0;
      p.swing = 0;
    }
    cue(last ? 'end' : 'clear', gateX);
  }
}

// ── Stone lanterns ───────────────────────────────────────────────────────────

/** A player whose middle comes this near a stone lantern lights it, px. */
const LAMP_REACH = 12;
const LAMP_POINTS = 100;

/** On a dark stage: a player walking up to a stone lantern lights it, and
 *  it stays lit, the group's checkpoint (placeX). */
function lightLamps(s: LrState, lv: LrLevel): void {
  for (let i = 0; i < lv.lamps.length; i++) {
    const bit = 1 << i;
    if (s.lit & bit) continue;
    const x = lv.lamps[i]!;
    for (let seat = 0; seat < LR_SEATS; seat++) {
      const p = s.players[seat]!;
      if (!isUp(p) || Math.abs(((p.x + (PLAYER_W >> 1)) >> 4) - x) > LAMP_REACH) continue;
      s.lit |= bit;
      p.score += LAMP_POINTS;
      addPop(s, x * SUB, STREET_Y - 36 * SUB, LAMP_POINTS, seat);
      cue('light', x * SUB);
      break;
    }
  }
}

// ── The Clockwork Castle ─────────────────────────────────────────────────────
//
// Turning walls: UP beside one, on the floor, and it spins round, taking
// whoever leans on it (either side) through to its other side. Portcullises:
// up while enough of their stretch's plates are stood on (two; one with only
// one player left this side of it) and a while after, and never down on
// anyone. Runs of spears thrust up out of their floors in turn.

/** How near a turning wall's face counts as leaning on it, px. */
const SPIN_REACH = 4;
/** Frames a turning wall takes to go round (nobody can turn it meanwhile). */
export const SPIN_FRAMES = 24;
/** Frames a portcullis stays up once its plates are let go. */
export const GATE_HOLD = 300;
/** Frames it takes to wind all the way up (until then it's in the way),
 *  and how much of that it drops a frame. */
export const GATE_LIFT = 20;
const GATE_DROP = 4;
/** A run of spears: down, then rattling SPEAR_WARN frames, then up
 *  SPEAR_UP frames, every SPEAR_PERIOD; each run SPEAR_STAGGER frames
 *  further into its turn than the one before it. How high they reach out
 *  of the floor, SUB. */
export const SPEAR_PERIOD = 150;
export const SPEAR_WARN = 30;
export const SPEAR_UP = 36;
export const SPEAR_STAGGER = 50;
export const SPEAR_H = 20 * SUB;

export type LrSpearPhase = 'down' | 'warn' | 'up';

/** Where run `i` of the stage's spears (LrLevel.spears) is in its turn, and
 *  how many frames it has been there; `ahead` frames from now, to look
 *  ahead (they keep time with the game's frame count, nothing else). */
export function spearPhase(s: LrState, i: number, ahead = 0): { phase: LrSpearPhase; t: number } {
  const k = (s.frame + ahead + i * SPEAR_STAGGER) % SPEAR_PERIOD;
  if (k < SPEAR_WARN) return { phase: 'warn', t: k };
  if (k < SPEAR_WARN + SPEAR_UP) return { phase: 'up', t: k - SPEAR_WARN };
  return { phase: 'down', t: k - SPEAR_WARN - SPEAR_UP };
}

/** Portcullis `i` isn't all the way up: it's in the way. */
export const gateShut = (s: LrState, i: number): boolean => (s.lifts[i] ?? 0) < GATE_LIFT;

/** The turning wall (index) a player leans on, either side, or -1. */
function wallBeside(lv: LrLevel, p: LrPlayer): number {
  for (let i = 0; i < lv.revolvers.length; i++) {
    const w = lv.revolvers[i]!;
    if (p.y + PLAYER_H <= w.top * TILE_SUB || p.y >= (w.bottom + 1) * TILE_SUB) continue;
    const left = w.col * TILE_SUB;
    const before = left - (p.x + PLAYER_W);
    const after = p.x - (left + TILE_SUB);
    if ((before >= 0 && before <= SPIN_REACH * SUB) || (after >= 0 && after <= SPIN_REACH * SUB)) return i;
  }
  return -1;
}

/** Where a player leaning on wall `i` comes out on its other side: as far
 *  from it as they were, SUB. */
function roundWall(lv: LrLevel, i: number, p: LrPlayer): number {
  const left = lv.revolvers[i]!.col * TILE_SUB;
  const before = left - (p.x + PLAYER_W);
  return before >= 0 ? left + TILE_SUB + before : left - (p.x - (left + TILE_SUB)) - PLAYER_W;
}

/** UP beside a turning wall, on the floor: it spins, and everyone on the
 *  floor leaning on it goes round to its other side, together or not at
 *  all: it won't turn while anyone's way out is out of the picture (the
 *  group comes first). True if it turned. */
function spinWall(s: LrState, lv: LrLevel, seat: number): boolean {
  const p = s.players[seat]!;
  const i = wallBeside(lv, p);
  if (i < 0 || s.spins[i]! > 0) return false;
  const minX = (s.cam + EDGE) * SUB;
  const maxX = (s.cam + LR_VIEW_W - EDGE) * SUB - PLAYER_W;
  const riders = s.players.filter((q) => q === p || (isUp(q) && q.ground && q.reel === 0 && wallBeside(lv, q) === i));
  const outs = riders.map((q) => roundWall(lv, i, q));
  if (outs.some((x) => x < minX || x > maxX)) return false;
  s.spins[i] = SPIN_FRAMES;
  cue('spin', lv.revolvers[i]!.col * TILE_SUB + (TILE_SUB >> 1));
  riders.forEach((q, k) => {
    const x = outs[k]!;
    q.face = x > q.x ? 1 : -1;
    q.x = x;
    q.vx = 0;
  });
  return true;
}

/** Standing on a plate (its tile's top, their middle over it). */
const onPlate = (p: LrPlayer, plate: { col: number; row: number }): boolean =>
  p.ground && p.y + PLAYER_H === plate.row * TILE_SUB && (p.x + (PLAYER_W >> 1)) >> 8 === plate.col;

/** On any of the stage's plates. */
const onAnyPlate = (lv: LrLevel, p: LrPlayer): boolean => lv.doors.some((d) => d.plates.some((pl) => onPlate(p, pl)));

/** Out of any portcullis that's in the way, back the way the body came
 *  (else out the nearer side). True if it was in one. */
function shutOut(s: LrState, lv: LrLevel, b: Body, w: number, h: number, fromX: number): boolean {
  let moved = false;
  for (let i = 0; i < lv.doors.length; i++) {
    if (!gateShut(s, i)) continue;
    const d = lv.doors[i]!;
    const x0 = d.col * TILE_SUB;
    const x1 = x0 + TILE_SUB;
    if (!overlaps(b.x, b.y, w, h, x0, d.top * TILE_SUB, TILE_SUB, (d.bottom + 1 - d.top) * TILE_SUB)) continue;
    const back = fromX + w <= x0 ? true : fromX >= x1 ? false : b.x + (w >> 1) < x0 + (TILE_SUB >> 1);
    b.x = back ? x0 - w : x1;
    moved = true;
  }
  return moved;
}

/** Is this tile in a portcullis that's in the way? */
function shutAt(s: LrState, lv: LrLevel, col: number, row: number): boolean {
  for (let i = 0; i < lv.doors.length; i++) {
    const d = lv.doors[i]!;
    if (d.col === col && row >= d.top && row <= d.bottom && gateShut(s, i)) return true;
  }
  return false;
}

/** What portcullis `i` wants: plates stood on, two (one with only one
 *  player this side of it, none once everyone's through); its plates
 *  stood on now (each plate a bit, by its place in LrDoor.plates); and
 *  whether anyone is under it. */
export function gateWants(s: LrState, lv: LrLevel, i: number): { need: number; down: number; plates: number; under: boolean } {
  const d = lv.doors[i]!;
  const x0 = d.col * TILE_SUB;
  const mid = x0 + (TILE_SUB >> 1);
  let behind = 0;
  let under = false;
  for (const p of s.players) {
    if (!isUp(p)) continue;
    if (p.x + (PLAYER_W >> 1) < mid) behind++;
    if (p.x < x0 + TILE_SUB && p.x + PLAYER_W > x0) under = true;
  }
  let down = 0;
  let plates = 0;
  d.plates.forEach((plate, k) => {
    if (!s.players.some((p) => isUp(p) && onPlate(p, plate))) return;
    down++;
    plates |= 1 << k;
  });
  return { need: Math.min(2, behind), down, plates, under };
}

/** A frame of the castle's works: the walls' turns run down, each
 *  portcullis goes up for its plates (or comes down a while after), and
 *  the spears thrust up through whoever is over them. */
function stepCastle(s: LrState, lv: LrLevel): void {
  for (let i = 0; i < s.spins.length; i++) if (s.spins[i]! > 0) s.spins[i]!--;
  for (let i = 0; i < lv.doors.length; i++) {
    const mid = lv.doors[i]!.col * TILE_SUB + (TILE_SUB >> 1);
    const { need, down, under } = gateWants(s, lv, i);
    if (need > 0 && down >= need) {
      if (s.gates[i] === 0 && s.lifts[i] === 0) cue('gate', mid);
      s.gates[i] = GATE_HOLD;
    } else if (s.gates[i]! > 0 && !under) {
      s.gates[i]!--;
    }
    if (s.gates[i]! > 0) {
      s.lifts[i] = Math.min(GATE_LIFT, s.lifts[i]! + 1);
    } else if (s.lifts[i]! > 0 && !under) {
      s.lifts[i] = Math.max(0, s.lifts[i]! - GATE_DROP);
      if (s.lifts[i] === 0) cue('shut', mid);
    }
  }
  for (let i = 0; i < lv.spears.length; i++) {
    const run = lv.spears[i]!;
    const { phase, t } = spearPhase(s, i);
    if (phase !== 'up') continue;
    const x0 = run.col * TILE_SUB;
    const x1 = (run.end + 1) * TILE_SUB;
    if (t === 0 && x1 > (s.cam - 16) * SUB && x0 < (s.cam + LR_VIEW_W + 16) * SUB) cue('spear', (x0 + x1) >> 1);
    const top = run.row * TILE_SUB - SPEAR_H;
    for (const p of s.players) {
      if (!isUp(p) || p.hurt > 0) continue;
      if (!overlaps(p.x, p.y, PLAYER_W, PLAYER_H, x0 + 2 * SUB, top, x1 - x0 - 4 * SUB, SPEAR_H)) continue;
      // Thrown up and off them, toward the nearer end of the run.
      hurtPlayer(p, p.x + (PLAYER_W >> 1) > (x0 + x1) >> 1);
    }
  }
}

// ── Checks and save states ───────────────────────────────────────────────────

/** A 6-bit fingerprint of the whole state: copies in step compare these. */
export function checkLanternRoad(s: LrState): number {
  const text = JSON.stringify(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 6) ^ (h >>> 12) ^ (h >>> 18) ^ (h >>> 24)) & 0x3f;
}

const isInt = (v: unknown, lo = -0x7fffffff, hi = 0x7fffffff): v is number =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isFace = (v: unknown): v is 1 | -1 => v === 1 || v === -1;
/** No more than this in a save state (the road has fewer of each). */
const MAX_LIST = 256;

function isPlayer(v: unknown): v is LrPlayer {
  if (!isObj(v)) return false;
  return isBool(v.on) && isInt(v.x) && isInt(v.y) && isInt(v.vx) && isInt(v.vy) && isFace(v.face)
    && isBool(v.ground) && isInt(v.hp, 0, MAX_HP) && isInt(v.hurt, 0, 0xffff) && isInt(v.reel, 0, 0xff)
    && isInt(v.swing, 0, SWING_FRAMES)
    && isInt(v.cool, 0, 0xff) && isInt(v.fire, 0, KITE_FIRE) && isInt(v.ko, 0, 0xffff) && isInt(v.away, 0, 0xffff) && isInt(v.drop, 0, 0xff)
    && isInt(v.step, 0, 0x7fffffff) && isInt(v.score, 0, Number.MAX_SAFE_INTEGER) && isInt(v.pad, 0, 0xff)
    && isInt(v.tag, 0, TAG_FRAMES) && isInt(v.purse, 0, PURSE_MAX) && isInt(v.gear, 0, GEAR_ALL)
    && isInt(v.note, 0, NOTE_LAST) && isInt(v.noteN, 0, 0xffff) && isInt(v.noteT, 0, NOTE_FRAMES)
    && isInt(v.scoop, 0, SCOOP_DIPS) && isInt(v.ice, 0, FREEZE_FRAMES);
}

function isTown(v: unknown): v is LrTown {
  return isObj(v) && isInt(v.leave, -1, LEAVE_FRAMES) && isInt(v.darT, 0, Math.max(DARUMA_WATCH, DARUMA_CHANT + DARUMA_CHANT_SPAN))
    && isBool(v.watch) && isInt(v.racing, 0, (1 << LR_SEATS) - 1) && isInt(v.won, 0, (1 << LR_SEATS) - 1)
    && Array.isArray(v.fish) && v.fish.length === FISH_COUNT && v.fish.every((t) => isInt(t, 0, FISH_BACK));
}

function isStar(v: unknown, life: number): v is LrStar {
  return isObj(v) && isInt(v.x) && isInt(v.y) && (v.vx === STAR_SPEED || v.vx === -STAR_SPEED)
    && isInt(v.seat, 0, LR_SEATS - 1) && isInt(v.t, 1, life);
}

/** The stars a stage can have in the air: on a kite, KITE_STARS a seat,
 *  each flying up to KITE_STAR_FRAMES; on foot, the pouch's one a seat, up
 *  to STAR_FRAMES. */
function areStars(v: unknown, flight: boolean): v is LrStar[] {
  const most = flight ? KITE_STARS : 1;
  const life = flight ? KITE_STAR_FRAMES : STAR_FRAMES;
  if (!listOf(v, (x): x is LrStar => isStar(x, life), LR_SEATS * most)) return false;
  const mine = new Array<number>(LR_SEATS).fill(0);
  return v.every((st) => ++mine[st.seat]! <= most);
}

function isEnemy(v: unknown): v is LrEnemy {
  if (!isObj(v)) return false;
  return ENEMY_KINDS.includes(v.kind)
    && isInt(v.x) && isInt(v.y) && isInt(v.vx) && isInt(v.vy) && isFace(v.face) && isBool(v.ground)
    && isInt(v.hp, -8, 8) && isInt(v.stun, 0, 0xff) && isInt(v.dying, 0, DYING_FRAMES) && isBool(v.gone)
    && isInt(v.t, 0, 0xffff) && isInt(v.homeY) && isBool(v.wet) && (!v.wet || startsHidden(v.kind as LrEnemyKind));
}

function isItem(v: unknown): v is LrItem {
  return isObj(v) && (v.kind === 'coin' || v.kind === 'rice') && isInt(v.x) && isInt(v.y) && isBool(v.taken)
    && (v.t === undefined || (v.kind === 'coin' && isInt(v.t, 1, COIN_WAIT_FRAMES)));
}

function isPuff(v: unknown): v is LrPuff {
  return isObj(v) && isInt(v.x) && isInt(v.y) && isInt(v.seat, 0, LR_SEATS - 1) && isInt(v.t, 0, PUFF_FRAMES);
}

const ENEMY_KINDS: readonly unknown[] = [
  'oni', 'lantern', 'kasa', 'kappa', 'carp', 'wisp', 'tanuki', 'icicle', 'yuki', 'crow', 'tengu', 'cloud',
];
const BOSS_STAGES: readonly unknown[] = ['wait', 'enter', 'fight', 'dying', 'done'];
const BOSS_MOVES: Readonly<Record<LrBossKind, readonly unknown[]>> = {
  lantern: ['drift', 'spit', 'shake', 'fall', 'dazed', 'rise'],
  catfish: ['lurk', 'leap', 'spout', 'beach', 'dazed', 'slip'],
  tanuki: ['hop', 'drum', 'kettle', 'dazed'],
  snowman: ['stand', 'throw', 'tuck', 'roll', 'dazed', 'blizzard'],
  thunder: ['float', 'beat', 'zap', 'rain', 'dazed'],
  samurai: ['march', 'raise', 'slash', 'dazed', 'wind'],
};

/** The stage's boss, as a save carries it: its kind the one its place in
 *  the stage's lineup says. */
function isBoss(v: unknown, lv: LrLevel): v is LrBoss {
  if (!isObj(v) || !isInt(v.order, 0, Math.max(0, lv.lineup.length - 1))) return false;
  const kind = lv.lineup[v.order as number]?.kind ?? 'lantern';
  if (v.kind !== kind) return false;
  // Its timer's top depends on the stage: the painter reads it as a fraction.
  const tMax = v.stage === 'enter' ? BOSS_ENTER_FRAMES : v.stage === 'dying' ? BOSS_DYING_FRAMES
    : v.stage === 'done' ? GATE_OPEN_FRAMES
    : Math.max(DRIFT_FRAMES, SPIT_FRAMES, SHAKE_FRAMES, DAZED_FRAMES, LURK_FRAMES, SPOUT_FRAMES, HOP_WAIT, DRUM_FRAMES,
      KETTLE_FRAMES, STAND_FRAMES, THROW_FRAMES, TUCK_FRAMES, ROLL_FRAMES, BLIZZARD_FRAMES, FLOAT_FRAMES, BEAT_FRAMES,
      ZAP_FRAMES, RAIN_FRAMES, MARCH_FRAMES, RAISE_FRAMES, SLASH_FRAMES, RUNDOWN_FRAMES, WIND_FRAMES);
  return BOSS_STAGES.includes(v.stage) && BOSS_MOVES[kind].includes(v.move)
    && isInt(v.x) && isInt(v.y) && isInt(v.vx, -0xffff, 0xffff) && isInt(v.vy, -0xffff, 0xffff) && isInt(v.maxHp, 0, 999)
    && isInt(v.hp, 0, v.maxHp as number)
    && isInt(v.t, 0, tMax) && isInt(v.hurt, 0, hitGap(kind)) && isFace(v.face) && isInt(v.wob, 0, 0xffff)
    && isInt(v.round, 0, 0xffff) && isInt(v.trick, 0, kind === 'tanuki' ? 63 : 0)
    && ((v.trick as number) & 15) >> 1 < KETTLE_ORDERS.length;
}

const SHOT_KINDS: readonly unknown[] = [
  'fire', 'flame', 'wave', 'bubble', 'frost', 'snowball', 'icicle', 'gale', 'leaf', 'spark', 'bolt', 'blade',
];

/** How long each kind of shot lasts at most (0: lobbed, 0 in the air). */
const SHOT_FRAMES: Readonly<Record<LrShot['kind'], number>> = {
  fire: 0, flame: FLAME_FRAMES, wave: WAVE_FRAMES, bubble: BUBBLE_FRAMES, frost: FROST_FRAMES, snowball: 0, icicle: 0,
  gale: GALE_FRAMES, leaf: LEAF_FRAMES, spark: SPARK_FRAMES, bolt: BOLT_WARN + BOLT_STRIKE, blade: SLASH_FLY,
};

function isShot(v: unknown): v is LrShot {
  if (!isObj(v) || !SHOT_KINDS.includes(v.kind)) return false;
  const tMax = SHOT_FRAMES[v.kind as LrShot['kind']];
  return isInt(v.x) && isInt(v.y) && isInt(v.vx, -0xffff, 0xffff) && isInt(v.vy, -0xffff, 0xffff)
    && isInt(v.t, -1, tMax);
}

function isPop(v: unknown): v is LrPop {
  return isObj(v) && isInt(v.x) && isInt(v.y) && isInt(v.points, 0, 1e9) && isInt(v.seat, 0, LR_SEATS - 1) && isInt(v.t, -1, 0xff);
}

const listOf = <T>(v: unknown, item: (x: unknown) => x is T, max = MAX_LIST): v is T[] =>
  Array.isArray(v) && v.length <= max && v.every(item);

/** A save state as a peer sent it: the state if it is one, else null. The
 *  shape is checked all the way down, so nothing else reaches a frame. */
export function restoreLanternRoad(raw: unknown): LrState | null {
  if (!isObj(raw)) return null;
  const s = raw;
  if (s.v !== LR_REV || !isInt(s.frame, 0, 0xffffffff) || (s.phase !== 'play' && s.phase !== 'clear')
    || !isInt(s.phaseT, 0, Math.max(CLEAR_FRAMES, END_FRAMES)) || !isInt(s.laps, 0, 0xffffff)
    || !isInt(s.stage, 0, LR_STAGES.length - 1) || !isInt(s.intro, 0, INTRO_FRAMES)
    || !isInt(s.cam, 0, LR_STAGES[s.stage as number]!.w - LR_VIEW_W) || !isInt(s.camSub, 0, SUB - 1)
    || !isInt(s.rng)) return null;
  const lv = LR_STAGES[s.stage as number]!;
  if (!Array.isArray(s.players) || s.players.length !== LR_SEATS || !s.players.every(isPlayer)) return null;
  if (!listOf(s.enemies, isEnemy) || !listOf(s.items, isItem) || !listOf(s.pops, isPop, MAX_FX)) return null;
  if (!listOf(s.puffs, isPuff, MAX_FX) || !isBoss(s.boss, lv) || !listOf(s.shots, isShot, MAX_SHOTS)) return null;
  if (!isTown(s.town) || !isInt(s.lit, 0, 2 ** lv.lamps.length - 1)) return null;
  if (!areStars(s.stars, lv.flight) || !isInt(s.gust, 0, GUST_PERIOD - 1) || !isFace(s.gustDir)) return null;
  // The castle's works: one count for each of its portcullises and turning walls.
  const counts = (v: unknown, n: number, hi: number) => Array.isArray(v) && v.length === n && v.every((t) => isInt(t, 0, hi));
  if (!counts(s.gates, lv.doors.length, GATE_HOLD) || !counts(s.lifts, lv.doors.length, GATE_LIFT)
    || !counts(s.spins, lv.revolvers.length, SPIN_FRAMES)) return null;
  return s as unknown as LrState;
}
