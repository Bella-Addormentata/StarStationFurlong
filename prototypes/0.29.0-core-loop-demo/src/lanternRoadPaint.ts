/**
 * 🏮 Lantern Road's picture (games/lanternRoad.ts): the night street, the
 * four players, the yokai, the Great Lantern at the shrine, and the score
 * panel, drawn with Canvas2D onto the double-wide cabinet's screen.
 *
 * The game is 512×192 game pixels (8:3), the two tubes side by side; the
 * screen canvas is twice that, so every game pixel is a 2×2 block, and the
 * tube's CRT pass (arcadeCrt.ts) draws one scanline per game row. The
 * picture is only ever read off the state, never written back: every page
 * draws the same frame the same way, and a far-off watcher can skip frames.
 *
 * Sprites are tiny pixel maps in strings (one character per pixel, a
 * palette per character), each drawn once into a sprite sheet canvas per
 * colourway and blitted after that. The sky, the far hills and the town
 * behind the street are drawn once too and scrolled at their own pace.
 */

import type { NativeBoardLine, NativeHud } from './arcadeNativeGames';
import {
  BEATS, BOLT_STRIKE, BOLT_W, BOLT_WARN, BOSS_DYING_FRAMES, CLANK_EVERY, DARUMA_WATCH, DYING_FRAMES, END_FRAMES,
  FREEZE_FRAMES, GALE_FRAMES, GATE_LIFT, GATE_OPEN_FRAMES, INTRO_FRAMES, KETTLE_FRAMES, KETTLE_SLIDE, LR_GEAR,
  LR_PLAYER_H, LR_PLAYER_W, LR_ROWS, LR_SEATS, LR_TILE, LR_VIEW_H, LR_VIEW_W, LR_WATER_Y, MAX_HP, NOTE_FRAMES, PAD_B,
  PUFF_FRAMES, RAISE_FRAMES, RUNDOWN_FRAMES, SCOOP_AHEAD, SCOOP_PRICE, SLASH_FRAMES, SPEAR_H, SPEAR_UP, SPEAR_WARN,
  SPIN_FRAMES, STAR_H, STAR_W, SUB, SWING_FRAMES, TAG_FRAMES, TENGU_FAN, TENGU_TELL, THROWS, THUNDER_MOUTH_X,
  THUNDER_MOUTH_Y, TUB_HALF, TUCK_FRAMES, WIND_FRAMES, YUKI_BREATH, YUKI_TELL, ZAP_CHARGE, ZAP_FRAMES, atTub, bossBody,
  bossBox, bossCard, cloudBolt, cloudPhase, enemyBox, fishOf, gateWants, gearOfBit, gustOf, isCopy, isGliding, isLedge,
  isSolid, isSpring, isTheEnd, isUp, kettleBox, kettlesOf, levelOf, noteText, raftsOf, shotBox, spearPhase,
  tanukiLanding, thunderBeam, type LrBoss, type LrBossKind, type LrEnemy, type LrGearId, type LrLevel, type LrPlayer,
  type LrShot, type LrStageId, type LrStar, type LrState,
} from './games/lanternRoad';

/** The screen canvas the picture is drawn for (2× the game). */
export const LR_CANVAS_W = LR_VIEW_W * 2;
export const LR_CANVAS_H = LR_VIEW_H * 2;

/** The four seats' colours: the double-wide cabinet's panels, left to right. */
export const SEAT_COLOURS: readonly { main: string; dark: string; light: string }[] = [
  { main: '#ff3b3b', dark: '#a3162a', light: '#ff9a8a' },
  { main: '#3b8bff', dark: '#1d4fa8', light: '#9cc4ff' },
  { main: '#2fe6a0', dark: '#138a5c', light: '#a6f5d6' },
  { main: '#ffd23b', dark: '#b88a10', light: '#fff0a8' },
];

const FONT = "'SF Mono','Consolas','Monaco',monospace";
const INK = '#160c1e';

// ── Sprites ──────────────────────────────────────────────────────────────────

/** A player, facing right, 16×24: the head and body, then the legs. */
const PLAYER_TOP = [
  '................',
  '.....kkkkkk.....',
  '....kccccccck...',
  '...kccccccccck..',
  '.wwkwwwwwwwwwk..',
  'w..kcsssssssck..',
  '...kcssskssskck.',
  '...kcsssssssck..',
  '....kcsssssck...',
  '.....kkkkkkk....',
  '....kdcccccdk...',
  '...kdccccccdsk..',
  '..ksdccccccdssk.',
  '..kskbbbbbbkkk..',
  '...kdccccccdk...',
  '...kddcccdddk...',
];
const LEGS: Readonly<Record<'stand' | 'stride' | 'pass' | 'jump', readonly string[]>> = {
  stand: [
    '....kdddkdddk...',
    '....kddk.kddk...',
    '....kddk.kddk...',
    '....kddk.kddk...',
    '....kffk.kffk...',
    '...kfffk.kfffk..',
    '...kkkkk.kkkkk..',
    '................',
  ],
  stride: [
    '....kdddkdddk...',
    '...kddk...kddk..',
    '...kddk...kddk..',
    '..kddk.....kddk.',
    '..kffk.....kffk.',
    '.kfffk.....kfffk',
    '.kkkkk.....kkkkk',
    '................',
  ],
  pass: [
    '....kdddkdddk...',
    '.....kddddk.....',
    '.....kddddk.....',
    '....kddkkddk....',
    '....kffk.kffk...',
    '...kfffk.kfffk..',
    '...kkkkk.kkkkk..',
    '................',
  ],
  jump: [
    '....kddddddk....',
    '...kddk..kddk...',
    '..kddk....kffk..',
    '..kffk....kkkk..',
    '..kkkk..........',
    '................',
    '................',
    '................',
  ],
};

const ONI_TOP = [
  '..k.........k...',
  '.kwk.......kwk..',
  '.kwkkkkkkkkkwk..',
  '..krrrrrrrrrk...',
  '.krrrrrrrrrrrk..',
  '.krrrwwkrrwwkrk.',
  '.krrrwkkrrwkkrk.',
  '.krrrrrrrrrrrk..',
  '.krrkwkwkwkwrk..',
  '..krrkkkkkkrrk..',
  '...kyyyyyyyyk...',
  '...kykykykyk....',
];
const ONI_LEGS = [
  [
    '...krrk..krrk...',
    '...krrk..krrk...',
    '..krrrk..krrrk..',
    '..kkkkk..kkkkk..',
  ],
  [
    '...krrkkrrk.....',
    '...krrkkrrk.....',
    '..krrrkkrrrk....',
    '..kkkkkkkkkk....',
  ],
];

const LANTERN = [
  '......kkkk......',
  '.....kbbbbk.....',
  '...kkkkkkkkkk...',
  '..kppppppppppk..',
  '.kqqqqqqqqqqqqk.',
  '.kppkkkpppppppk.',
  '.kpkwwwkppppppk.',
  '.kqkwkwkqqqqqqk.',
  '.kpkwwwkppppppk.',
  '.kppkkkpppppppk.',
  '.kqqqqqqqkkkqqk.',
  '.kpppppppkttkpk.',
  '..kppppppkttkk..',
  '...kkkkkkkttk...',
  '.....kbbbbk.ttk.',
  '......kkkk..kk..',
];

const KASA = [
  '.......kk.......',
  '......kuuk......',
  '.....kuvuuk.....',
  '....kuuvuuuk....',
  '...kuuuvuuuuk...',
  '..kuuukkkuuuuk..',
  '.kuuukwwwkuuuuk.',
  '.kuuukwkwkuuuuk.',
  'kuuuukwwwkuuuuuk',
  'kuuuuukkkuuuuuuk',
  'kvvvvkttkvvvvvvk',
  'kkkkkkttkkkkkkkk',
  '......ktk.......',
  '.......kk.......',
  '.......kk.......',
  '.......ss.......',
  '.......ss.......',
  '......kssk......',
  '.....kggggk.....',
  '.....kkkkkk.....',
];

/** A kappa, facing right: the dish on its head, its beak, its shell. */
const KAPPA_TOP = [
  '.....kkkkkk.....',
  '...kkxwwwwxkk...',
  '..kGkxwwwwxkGk..',
  '..kGGkkkkkkGGk..',
  '.kGGGGGGGGGGGGk.',
  '.kGGGwwkGGGwwkk.',
  '.kGGGwwkGGGwwkGk',
  '.kGGGGGGGGGGyyyk',
  '..kGGGGGGGGkyyk.',
  '..knnGGGGGGnnk..',
  '.knnnGGllGGnnnk.',
  '.knnnGGllGGnnnk.',
];
const KAPPA_LEGS = [
  [
    '..knnGGllGGnnk..',
    '...kGGk..kGGk...',
    '..kGGGk..kGGGk..',
    '..kkkkk..kkkkk..',
  ],
  [
    '..knnGGllGGnnk..',
    '....kGGkkGGk....',
    '...kGGGkkGGGk...',
    '...kkkkkkkkkk...',
  ],
];

/** A carp, facing right: orange and white, a red patch. */
const CARP = [
  '......kkkk......',
  'kk..kkqqqqkk....',
  'kqkkqqqqqwwqkk..',
  'kqqqqrrqqwwwqqk.',
  '.kqqqrrrqqwqqkqk',
  '.kqqqqqqqqqqqqqk',
  'kqqqqqqwwqqqqqk.',
  'kqkkqqqqwwqqkk..',
  'kk..kkqqqqkk....',
  '......kkkk......',
];

/** Every sprite map, for the tests: rows of one width, known characters. */
export const SPRITE_MAPS: Readonly<Record<string, readonly string[]>> = {
  kappa: [...KAPPA_TOP, ...KAPPA_LEGS[0]!],
  kappaStep: [...KAPPA_TOP, ...KAPPA_LEGS[1]!],
  carp: CARP,
  player: [...PLAYER_TOP, ...LEGS.stand],
  playerStride: [...PLAYER_TOP, ...LEGS.stride],
  playerPass: [...PLAYER_TOP, ...LEGS.pass],
  playerJump: [...PLAYER_TOP, ...LEGS.jump],
  oni: [...ONI_TOP, ...ONI_LEGS[0]!],
  oniStep: [...ONI_TOP, ...ONI_LEGS[1]!],
  lantern: LANTERN,
  kasa: KASA,
};

type Palette = Readonly<Record<string, string>>;

const BASE: Palette = {
  k: INK,
  s: '#f7cfa6',
  w: '#fff4e0',
  b: '#6b4426',
  f: '#4a3324',
  r: '#e0453a',
  y: '#f2c230',
  p: '#ffd9a0',
  q: '#f0a860',
  t: '#ff4f6d',
  u: '#8a4bd6',
  v: '#5a2c99',
  g: '#a8743c',
  G: '#5cae5a',
  l: '#cfe6a0',
  n: '#7a5a2a',
  x: '#b8c4d0',
};

/** One sprite drawn into its own small canvas, facing right and left. */
interface Sprite {
  right: HTMLCanvasElement;
  left: HTMLCanvasElement;
  w: number;
  h: number;
}

const spriteCache = new Map<string, Sprite>();

function sprite(key: string, rows: readonly string[], palette: Palette): Sprite {
  let s = spriteCache.get(key);
  if (s) return s;
  const w = rows[0]!.length;
  const h = rows.length;
  const make = (flip: boolean) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    for (let y = 0; y < h; y++) {
      const row = rows[y]!;
      for (let x = 0; x < w; x++) {
        const colour = palette[row[x]!];
        if (!colour) continue;
        g.fillStyle = colour;
        g.fillRect(flip ? w - 1 - x : x, y, 1, 1);
      }
    }
    return c;
  };
  s = { right: make(false), left: make(true), w, h };
  spriteCache.set(key, s);
  return s;
}

const seatPalette = (seat: number): Palette => {
  const c = SEAT_COLOURS[seat]!;
  return { ...BASE, c: c.main, d: c.dark };
};

// ── The backdrop: drawn once, scrolled ───────────────────────────────────────

interface Backdrop {
  /** Fixed behind everything. */
  sky: HTMLCanvasElement;
  /** Far off, scrolled slowly. */
  hills: HTMLCanvasElement;
  /** Nearest the street (the town behind it; across the river, the far
   *  bank), scrolled faster. */
  near: HTMLCanvasElement;
}

/** Each stage's backdrop, drawn the first time it shows. */
const backdrops = new Map<LrStageId, Backdrop>();

function backdropFor(id: LrStageId): Backdrop {
  let b = backdrops.get(id);
  if (!b) {
    b = id === 'river' ? buildRiverBackdrop() : id === 'post-town' ? buildTownBackdrop()
      : id === 'grove' ? buildGroveBackdrop() : id === 'hot-spring' ? buildSpringBackdrop()
        : id === 'snow' ? buildSnowBackdrop() : id === 'kites' ? buildSkyBackdrop()
          : id === 'castle' ? buildCastleBackdrop() : buildBackdrop();
    backdrops.set(id, b);
  }
  return b;
}

/** A repeatable pseudo-random number from a seed (for the scenery only). */
const hash = (n: number): number => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function buildBackdrop(): Backdrop {
  // The dusk sky, the stars and the moon: fixed behind everything.
  const [sky, s] = canvas(LR_VIEW_W, LR_VIEW_H);
  const grad = s.createLinearGradient(0, 0, 0, LR_VIEW_H);
  grad.addColorStop(0, '#0b0826');
  grad.addColorStop(0.45, '#2a1650');
  grad.addColorStop(0.75, '#6b2a5e');
  grad.addColorStop(1, '#c8586a');
  s.fillStyle = grad;
  s.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(hash(i * 3 + 1) * LR_VIEW_W);
    const y = Math.floor(hash(i * 3 + 2) * LR_VIEW_H * 0.55);
    s.fillStyle = hash(i * 3 + 3) > 0.8 ? '#fff6d8' : 'rgba(255,240,220,0.55)';
    s.fillRect(x, y, 1, 1);
  }
  const moon = s.createRadialGradient(392, 44, 4, 392, 44, 46);
  moon.addColorStop(0, 'rgba(255,236,190,0.45)');
  moon.addColorStop(1, 'rgba(255,236,190,0)');
  s.fillStyle = moon;
  s.fillRect(330, 0, 130, 100);
  s.fillStyle = '#ffeec2';
  s.beginPath();
  s.arc(392, 44, 17, 0, Math.PI * 2);
  s.fill();
  s.fillStyle = 'rgba(214,190,150,0.55)';
  for (const [x, y, r] of [[386, 38, 4], [398, 50, 3], [395, 36, 2]] as const) {
    s.beginPath();
    s.arc(x, y, r, 0, Math.PI * 2);
    s.fill();
  }

  // Far hills with one snowy peak: 512 wide, repeating.
  const [hills, h] = canvas(LR_VIEW_W, LR_VIEW_H);
  h.fillStyle = '#3a1f5c';
  h.beginPath();
  h.moveTo(0, LR_VIEW_H);
  for (let x = 0; x <= LR_VIEW_W; x += 8) {
    const y = 118 - 14 * Math.sin((x / LR_VIEW_W) * Math.PI * 4) - 8 * Math.sin((x / LR_VIEW_W) * Math.PI * 10 + 1);
    h.lineTo(x, y);
  }
  h.lineTo(LR_VIEW_W, LR_VIEW_H);
  h.fill();
  // The big mountain.
  h.fillStyle = '#4b2a72';
  h.beginPath();
  h.moveTo(120, LR_VIEW_H);
  h.lineTo(228, 62);
  h.lineTo(250, 58);
  h.lineTo(272, 62);
  h.lineTo(390, LR_VIEW_H);
  h.fill();
  h.fillStyle = '#efe6ff';
  h.beginPath();
  h.moveTo(228, 62);
  h.lineTo(250, 58);
  h.lineTo(272, 62);
  h.lineTo(286, 80);
  h.lineTo(276, 76);
  h.lineTo(266, 84);
  h.lineTo(254, 76);
  h.lineTo(242, 85);
  h.lineTo(232, 76);
  h.lineTo(214, 80);
  h.fill();

  // The town behind the street: roofs, a pagoda, warm windows. Repeating.
  const [town, t] = canvas(LR_VIEW_W, LR_VIEW_H);
  const base = 160;
  let x = 0;
  let n = 0;
  while (x < LR_VIEW_W) {
    const w = 40 + Math.floor(hash(n * 7 + 11) * 36);
    const hgt = 26 + Math.floor(hash(n * 7 + 12) * 22);
    const top = base - hgt;
    t.fillStyle = '#24163d';
    t.fillRect(x, top, w, hgt);
    // A tiled roof with upturned ends.
    t.fillStyle = '#1a1030';
    t.beginPath();
    t.moveTo(x - 6, top + 2);
    t.lineTo(x + 4, top - 10);
    t.lineTo(x + w - 4, top - 10);
    t.lineTo(x + w + 6, top + 2);
    t.lineTo(x + w + 6, top);
    t.lineTo(x + w - 2, top - 6);
    t.lineTo(x + 2, top - 6);
    t.lineTo(x - 6, top);
    t.fill();
    // Paper windows, some lit.
    for (let wx = x + 5; wx + 8 < x + w - 4; wx += 13) {
      const lit = hash(n * 31 + wx) > 0.35;
      t.fillStyle = lit ? '#ffb85c' : '#3a2a52';
      t.fillRect(wx, top + 8, 8, 9);
      t.fillStyle = lit ? '#e08a3a' : '#2c1f42';
      t.fillRect(wx + 3, top + 8, 1, 9);
      t.fillRect(wx, top + 12, 8, 1);
    }
    x += w + 10;
    n++;
  }
  // A five-roofed pagoda.
  const px = 300;
  t.fillStyle = '#1e1234';
  t.fillRect(px - 3, 18, 6, 12);
  for (let i = 0; i < 5; i++) {
    const y = 30 + i * 22;
    const half = 14 + i * 4;
    t.fillStyle = '#24163d';
    t.fillRect(px - half + 6, y, (half - 6) * 2, 22);
    t.fillStyle = '#1a1030';
    t.beginPath();
    t.moveTo(px - half - 6, y + 4);
    t.lineTo(px - half + 2, y - 2);
    t.lineTo(px + half - 2, y - 2);
    t.lineTo(px + half + 6, y + 4);
    t.fill();
    t.fillStyle = '#ffb85c';
    t.fillRect(px - 2, y + 9, 4, 6);
  }
  t.fillStyle = '#24163d';
  t.fillRect(0, base, LR_VIEW_W, LR_VIEW_H - base);
  return { sky, hills, near: town };
}

/** A layer that repeats every 512 px, scrolled to `offset`. */
function scrolled(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement, offset: number, y = 0): void {
  const o = ((Math.floor(offset) % LR_VIEW_W) + LR_VIEW_W) % LR_VIEW_W;
  ctx.drawImage(layer, -o, y);
  ctx.drawImage(layer, LR_VIEW_W - o, y);
}

// ── Tiles ────────────────────────────────────────────────────────────────────

const tileCache = new Map<string, HTMLCanvasElement>();

function tile(kind: string): HTMLCanvasElement {
  let c = tileCache.get(kind);
  if (c) return c;
  const [cv, g] = canvas(LR_TILE, LR_TILE);
  c = cv;
  const T = LR_TILE;
  const dot = (x: number, y: number, colour: string) => {
    g.fillStyle = colour;
    g.fillRect(x, y, 1, 1);
  };
  if (kind === 'gtop' || kind === 'gdirt') {
    // The grove's floor: dark earth, moss and fallen leaves on top.
    g.fillStyle = '#2a2016';
    g.fillRect(0, 0, T, T);
    for (let i = 0; i < 10; i++) dot(Math.floor(hash(i + 1099) * T), Math.floor(hash(i + 1199) * T), '#3a2c1e');
    for (let i = 0; i < 6; i++) dot(Math.floor(hash(i + 1299) * T), Math.floor(hash(i + 1399) * T), '#1a140e');
    if (kind === 'gtop') {
      g.fillStyle = '#2a4a24';
      g.fillRect(0, 0, T, 4);
      g.fillStyle = '#3e6a32';
      g.fillRect(0, 0, T, 1);
      for (let x = 1; x < T; x += 5) g.fillRect(x, 1, 1, 2);
      g.fillStyle = '#1a3018';
      g.fillRect(0, 4, T, 1);
      dot(4, 2, '#a89a4a');
      dot(11, 1, '#8a7a3a');
      dot(12, 1, '#8a7a3a');
    }
  } else if (kind === 'stop' || kind === 'sdirt') {
    // The pass: grey mountain rock, and snow lying deep on top of it.
    g.fillStyle = '#5a6272';
    g.fillRect(0, 0, T, T);
    for (let i = 0; i < 10; i++) dot(Math.floor(hash(i + 2801) * T), Math.floor(hash(i + 2901) * T), '#6c7686');
    for (let i = 0; i < 6; i++) dot(Math.floor(hash(i + 3001) * T), Math.floor(hash(i + 3101) * T), '#444c5a');
    if (kind === 'stop') {
      g.fillStyle = '#f4f8fc';
      g.fillRect(0, 0, T, 5);
      // Its edge: ragged, a lump hanging down here and there.
      for (const [x, w, h] of [[1, 3, 2], [6, 2, 1], [10, 4, 3], [15, 1, 1]] as const) g.fillRect(x, 5, w, h);
      g.fillStyle = '#c4d2e2';
      g.fillRect(0, 4, T, 1);
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, T, 1);
      dot(4, 2, '#dce6f0');
      dot(12, 1, '#dce6f0');
    }
  } else if (kind === 'ctop' || kind === 'cdirt' || kind === 'cspear' || kind === 'cplate' || kind === 'cplate-down') {
    // The castle: dark stone blocks, polished floorboards on top; in a
    // spear floor, the slots they come up through; a brass plate let into
    // the floor, down and glowing while it's stood on.
    g.fillStyle = '#2e2a36';
    g.fillRect(0, 0, T, T);
    g.fillStyle = '#221e2a';
    g.fillRect(0, 9, T, 1);
    g.fillRect(6, 0, 1, 9);
    g.fillRect(13, 10, 1, 6);
    for (let i = 0; i < 6; i++) dot(Math.floor(hash(i + 4801) * T), Math.floor(hash(i + 4901) * T), '#3a3644');
    if (kind !== 'cdirt') {
      g.fillStyle = '#6a3e24';
      g.fillRect(0, 0, T, 5);
      g.fillStyle = '#8e5a34';
      g.fillRect(0, 0, T, 1);
      g.fillStyle = '#4a2a18';
      g.fillRect(0, 5, T, 1);
      g.fillRect(9, 1, 1, 4);
    }
    if (kind === 'cspear') {
      g.fillStyle = '#100a0e';
      for (const x of [2, 7, 12]) g.fillRect(x, 1, 3, 3);
    } else if (kind === 'cplate' || kind === 'cplate-down') {
      const down = kind === 'cplate-down';
      g.fillStyle = INK;
      g.fillRect(1, 0, T - 2, 5);
      g.fillStyle = down ? '#ffd870' : '#c8963a';
      g.fillRect(2, down ? 2 : 1, T - 4, down ? 2 : 3);
      g.fillStyle = down ? '#fff4c0' : '#f0c868';
      g.fillRect(2, down ? 2 : 1, T - 4, 1);
      g.fillStyle = INK;
      g.fillRect(7, down ? 2 : 1, 2, 2);
    }
  } else if (kind === 'ice') {
    // Ice: glassy, pale on top with streaks of shine, deep blue under.
    g.fillStyle = '#4a7aa8';
    g.fillRect(0, 0, T, T);
    g.fillStyle = '#6a9cc8';
    g.fillRect(0, 0, T, 9);
    g.fillStyle = '#a8d4f0';
    g.fillRect(0, 0, T, 4);
    g.fillStyle = '#e8f8ff';
    g.fillRect(0, 0, T, 1);
    g.fillRect(3, 2, 5, 1);
    g.fillRect(11, 1, 3, 1);
    g.fillStyle = 'rgba(220,245,255,0.5)';
    g.fillRect(6, 6, 6, 1);
    g.fillRect(1, 11, 3, 1);
    dot(13, 12, '#8ab8e0');
    dot(9, 14, '#8ab8e0');
  } else if (kind === 's=') {
    // A plank bridge on the pass: boards lashed on rope, snow on them.
    g.fillStyle = INK;
    g.fillRect(0, 0, T, 6);
    g.fillStyle = '#7a5a3a';
    g.fillRect(0, 1, T, 4);
    g.fillStyle = '#4a3420';
    g.fillRect(5, 1, 1, 4);
    g.fillRect(11, 1, 1, 4);
    g.fillStyle = '#f4f8fc';
    g.fillRect(0, 0, T, 2);
    g.fillRect(2, 2, 3, 1);
    g.fillRect(12, 2, 2, 1);
    // The rope under it, sagging a little.
    g.fillStyle = '#c8b080';
    g.fillRect(0, 7, T, 1);
    g.fillRect(4, 8, 8, 1);
  } else if (kind.startsWith('-')) {
    // A bamboo pole lashed across: joints along it, rope at its ends.
    g.fillStyle = INK;
    g.fillRect(0, 0, T, 7);
    g.fillStyle = '#3a6a2e';
    g.fillRect(0, 1, T, 5);
    g.fillStyle = '#7ab04e';
    g.fillRect(0, 1, T, 1);
    g.fillStyle = '#284a20';
    g.fillRect(0, 5, T, 1);
    g.fillStyle = '#9ac070';
    g.fillRect(9, 1, 1, 5);
    g.fillStyle = '#1e3a18';
    g.fillRect(10, 1, 1, 5);
    for (const [end, x] of [['L', 1], ['R', T - 4]] as const) {
      if (!kind.includes(end)) continue;
      g.fillStyle = '#c8b080';
      g.fillRect(x, 0, 3, 7);
      g.fillStyle = '#8a7048';
      g.fillRect(x, 2, 3, 1);
      g.fillRect(x, 4, 3, 1);
    }
  } else if (kind === 'top' || kind === 'dirt') {
    g.fillStyle = '#5a3a2c';
    g.fillRect(0, 0, T, T);
    for (let i = 0; i < 10; i++) dot(Math.floor(hash(i + 99) * T), Math.floor(hash(i + 199) * T), '#6e4a36');
    for (let i = 0; i < 6; i++) dot(Math.floor(hash(i + 299) * T), Math.floor(hash(i + 399) * T), '#462c22');
    if (kind === 'top') {
      // A stone kerb along the street.
      g.fillStyle = '#9a8f9e';
      g.fillRect(0, 0, T, 4);
      g.fillStyle = '#c7bdc9';
      g.fillRect(0, 0, T, 1);
      g.fillStyle = '#6a5f70';
      g.fillRect(0, 4, T, 1);
      g.fillRect(7, 1, 1, 3);
      g.fillRect(15, 1, 1, 3);
    }
  } else if (kind === '=') {
    // A vermilion bridge: deck planks and a rail.
    g.fillStyle = '#7a3a24';
    g.fillRect(0, 0, T, 5);
    g.fillStyle = '#a65a34';
    g.fillRect(0, 0, T, 2);
    g.fillStyle = '#5a2a1a';
    g.fillRect(0, 5, T, 1);
    g.fillRect(4, 0, 1, 5);
    g.fillRect(12, 0, 1, 5);
    g.fillStyle = '#d23a2a';
    g.fillRect(0, 6, T, 2);
    g.fillRect(2, 8, 2, 8);
    g.fillRect(12, 8, 2, 8);
    g.fillStyle = 'rgba(0,0,0,0)';
  } else if (kind === '^') {
    // Kawara roof tiles: rows of round ends under a ridge.
    g.fillStyle = '#2e3a5e';
    g.fillRect(0, 0, T, T);
    g.fillStyle = '#4a5a86';
    g.fillRect(0, 0, T, 2);
    for (let y = 3; y < T; y += 4) {
      for (let x = (y >> 2) & 1 ? 0 : 2; x < T; x += 4) {
        g.fillStyle = '#3c4a74';
        g.fillRect(x, y, 3, 3);
        g.fillStyle = '#1e2640';
        g.fillRect(x, y + 3, 3, 1);
      }
    }
  } else if (kind === 'B') {
    // A sake barrel, bound with rope.
    g.fillStyle = '#b07a44';
    g.fillRect(1, 0, T - 2, T);
    g.fillStyle = '#8a5a30';
    g.fillRect(1, 0, 2, T);
    g.fillRect(T - 3, 0, 2, T);
    g.fillStyle = '#d8c09a';
    g.fillRect(1, 2, T - 2, 2);
    g.fillRect(1, T - 4, T - 2, 2);
    g.fillStyle = '#f2ecdf';
    g.fillRect(5, 6, 6, 5);
    g.fillStyle = INK;
    g.fillRect(7, 7, 2, 3);
    g.fillRect(0, 0, 1, T);
    g.fillRect(T - 1, 0, 1, T);
  }
  tileCache.set(kind, c);
  return c;
}

// ── Scenery on the street ────────────────────────────────────────────────────

function drawLantern(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  const sway = Math.sin(t / 40 + x) * 1.5;
  ctx.strokeStyle = '#2a1a1a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 8, 0);
  ctx.lineTo(x + 8 + sway, y);
  ctx.stroke();
  const glow = ctx.createRadialGradient(x + 8 + sway, y + 9, 2, x + 8 + sway, y + 9, 26);
  glow.addColorStop(0, 'rgba(255,170,80,0.45)');
  glow.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 20 + sway, y - 18, 56, 56);
  ctx.fillStyle = INK;
  ctx.fillRect(x + 4 + sway, y, 8, 2);
  ctx.fillRect(x + 4 + sway, y + 16, 8, 2);
  ctx.fillStyle = '#e8382a';
  ctx.fillRect(x + 2 + sway, y + 2, 12, 14);
  ctx.fillStyle = '#ff7a4a';
  ctx.fillRect(x + 4 + sway, y + 3, 4, 12);
  ctx.fillStyle = '#a81e1e';
  for (let r = 5; r < 16; r += 4) ctx.fillRect(x + 2 + sway, y + r, 12, 1);
}

function drawStoneLantern(ctx: CanvasRenderingContext2D, x: number, groundY: number, lit = true, t = 0): void {
  const grey = '#8a8296';
  const dark = '#5c5468';
  ctx.fillStyle = dark;
  ctx.fillRect(x + 3, groundY - 4, 10, 4);
  ctx.fillStyle = grey;
  ctx.fillRect(x + 6, groundY - 16, 4, 12);
  ctx.fillRect(x + 2, groundY - 20, 12, 4);
  ctx.fillStyle = lit ? ((t >> 3) & 1 ? '#ffd88a' : '#ffcf70') : '#1c1a26';
  ctx.fillRect(x + 4, groundY - 27, 8, 7);
  ctx.fillStyle = grey;
  ctx.fillRect(x + 3, groundY - 27, 2, 7);
  ctx.fillRect(x + 11, groundY - 27, 2, 7);
  ctx.fillStyle = dark;
  ctx.fillRect(x, groundY - 31, 16, 4);
  ctx.fillStyle = grey;
  ctx.fillRect(x + 6, groundY - 34, 4, 3);
}

/** The shrine gate (a torii) standing over column `col`: sealed with a
 *  rope and a paper charm while its guardian is about, then aglow. */
/** The shrine gate. `open` runs 0 (sealed) to 1 (open): as its guardian
 *  burns out the seal drops away and the light comes up between the posts. */
function drawGate(ctx: CanvasRenderingContext2D, x: number, groundY: number, open: number, t: number): void {
  if (open > 0) {
    const glow = ctx.createLinearGradient(0, groundY - 72, 0, groundY);
    glow.addColorStop(0, 'rgba(255,214,120,0)');
    glow.addColorStop(1, `rgba(255,214,120,${(0.35 + 0.1 * Math.sin(t / 15)) * open})`);
    ctx.fillStyle = glow;
    ctx.fillRect(x - 18, groundY - 72, 42, 72);
  }
  const red = '#e0342a';
  const dark = '#9a1e1a';
  ctx.fillStyle = dark;
  ctx.fillRect(x - 26, groundY - 6, 10, 6);
  ctx.fillRect(x + 22, groundY - 6, 10, 6);
  ctx.fillStyle = red;
  ctx.fillRect(x - 24, groundY - 96, 6, 92);
  ctx.fillRect(x + 24, groundY - 96, 6, 92);
  ctx.fillRect(x - 32, groundY - 78, 68, 6);
  ctx.fillStyle = INK;
  ctx.fillRect(x - 40, groundY - 102, 84, 6);
  ctx.fillStyle = red;
  ctx.fillRect(x - 36, groundY - 96, 76, 6);
  // The tablet.
  ctx.fillStyle = '#2a1a1a';
  ctx.fillRect(x - 4, groundY - 90, 14, 12);
  ctx.fillStyle = '#ffd36a';
  ctx.fillRect(x - 2, groundY - 88, 10, 8);
  if (open >= 1) return;
  // The seal: a straw rope sagging between the posts, paper streamers, and
  // a glowing charm in the middle. Opening, it falls and fades, and the
  // charm throws sparks as it goes.
  ctx.save();
  if (open > 0) {
    ctx.globalAlpha = 1 - open;
    ctx.fillStyle = '#ffe08a';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + open * 2;
      const r = 4 + open * 26;
      ctx.fillRect(x + 4 + Math.cos(a) * r, groundY - 45 + Math.sin(a) * r * 0.7, 2, 2);
    }
    ctx.translate(0, Math.round(open * open * 40));
  }
  ctx.strokeStyle = '#d8c48a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 18, groundY - 60);
  ctx.quadraticCurveTo(x + 3, groundY - 48, x + 24, groundY - 60);
  ctx.stroke();
  ctx.fillStyle = '#fff8e8';
  for (const k of [-10, 16]) {
    ctx.fillRect(x + k, groundY - 55, 2, 3);
    ctx.fillRect(x + k + 2, groundY - 52, 2, 3);
    ctx.fillRect(x + k, groundY - 49, 2, 3);
  }
  const pulse = 0.5 + 0.3 * Math.sin(t / 10);
  ctx.fillStyle = `rgba(255,120,90,${pulse * 0.5})`;
  ctx.fillRect(x - 3, groundY - 56, 13, 22);
  ctx.fillStyle = '#f4ead2';
  ctx.fillRect(x - 1, groundY - 54, 9, 18);
  ctx.fillStyle = '#c0281e';
  ctx.fillRect(x + 2, groundY - 51, 3, 3);
  ctx.fillRect(x + 1, groundY - 46, 5, 1);
  ctx.fillRect(x + 3, groundY - 45, 1, 6);
  ctx.restore();
}

/** A tile's width of water at screen `x` (its column `col`): at night on the
 *  street, at dawn on the river, and white over the rapids. */
function drawWater(ctx: CanvasRenderingContext2D, x: number, col: number, t: number, dawn = false, rapids = false): void {
  const top = LR_WATER_Y;
  ctx.fillStyle = rapids ? '#4a7ab0' : dawn ? '#3a5a92' : '#1c2a5a';
  ctx.fillRect(x, top, LR_TILE, LR_VIEW_H - top);
  ctx.fillStyle = dawn ? '#7a9ac8' : '#2e4a8a';
  ctx.fillRect(x, top, LR_TILE, 2);
  ctx.fillStyle = dawn ? 'rgba(255,226,180,0.65)' : 'rgba(255,214,140,0.5)';
  const k = ((Math.floor(t / 10 + col) % 4) + 4) % 4;
  ctx.fillRect(x + k * 3, top + 5 + (k & 1) * 4, 5, 1);
  if (!rapids) return;
  // White water: a stone every third tile, foam piling up on it, crests
  // tumbling along the top and streaks running under.
  if (col % 3 === 0) {
    ctx.fillStyle = INK;
    ctx.fillRect(x + 3, top - 3, 10, 6);
    ctx.fillStyle = '#5a5a66';
    ctx.fillRect(x + 4, top - 2, 8, 4);
    ctx.fillStyle = '#8a8a96';
    ctx.fillRect(x + 5, top - 2, 4, 1);
    ctx.fillStyle = 'rgba(244,250,255,0.9)';
    ctx.fillRect(x + 1, top + 1, 3, 2);
    ctx.fillRect(x + 12, top + 1, 3, 2);
  }
  const j = ((Math.floor(t / 3) + col * 5) % 8 + 8) % 8;
  ctx.fillStyle = 'rgba(244,250,255,0.9)';
  ctx.fillRect(x + ((j * 2) % 16) - 2, top - 2, 7, 2);
  ctx.fillRect(x + ((j * 2 + 8) % 16) - 2, top - 1, 5, 2);
  ctx.fillStyle = 'rgba(244,250,255,0.6)';
  ctx.fillRect(x + ((j * 5) % 14), top + 5 + (j & 3), 5, 1);
  ctx.fillRect(x + ((j * 3 + 7) % 14), top + 11, 6, 1);
  ctx.fillRect(x + ((j * 7 + 3) % 14), top + 17, 4, 1);
}

// ── Players and enemies ──────────────────────────────────────────────────────

function legsFor(p: LrPlayer): keyof typeof LEGS {
  if (!p.ground) return 'jump';
  if (p.vx === 0) return 'stand';
  return (p.step >> 3) & 1 ? 'stride' : 'pass';
}

/** The staff: across the back at rest, then up, out and down in a swing. */
function drawStaff(ctx: CanvasRenderingContext2D, p: LrPlayer, sx: number, sy: number): void {
  const f = p.face;
  const hand = { x: sx + (f > 0 ? 12 : 3), y: sy + 12 };
  const long = (p.gear & LR_GEAR.staff.bit) !== 0;
  let ang: number; // radians from pointing forward, up is negative
  let len = long ? 27 : 20;
  if (p.swing === 0) {
    ang = -2.2; // over the shoulder, pointing back and up
  } else {
    const into = SWING_FRAMES - p.swing;
    if (into < 4) ang = -2.2 + (into / 4) * 0.9;
    else if (into < 11) ang = -1.3 + ((into - 4) / 7) * 1.9;
    else ang = 0.6;
    len = (into >= 4 && into < 11 ? 24 : 20) + (long ? 8 : 0);
  }
  const dx = Math.cos(ang) * len * f;
  const dy = Math.sin(ang) * len;
  ctx.strokeStyle = '#3a2414';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hand.x - dx * 0.25, hand.y - dy * 0.25);
  ctx.lineTo(hand.x + dx, hand.y + dy);
  ctx.stroke();
  ctx.strokeStyle = '#c08a4a';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (long) {
    // The iron tip.
    ctx.fillStyle = INK;
    ctx.fillRect(Math.round(hand.x + dx * 0.88) - 2, Math.round(hand.y + dy * 0.88) - 2, 5, 5);
    ctx.fillStyle = '#b8c0cc';
    ctx.fillRect(Math.round(hand.x + dx * 0.88) - 1, Math.round(hand.y + dy * 0.88) - 1, 3, 3);
  }
  if (p.swing > 0) {
    const into = SWING_FRAMES - p.swing;
    if (into >= 4 && into < 11) {
      // The swoosh.
      ctx.strokeStyle = 'rgba(255,250,230,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const cx = hand.x;
      const cy = hand.y;
      const a0 = -1.3;
      const a1 = -1.3 + ((into - 4) / 7) * 1.9;
      for (let i = 0; i <= 8; i++) {
        const a = a0 + ((a1 - a0) * i) / 8;
        const px = cx + Math.cos(a) * (len + 2) * f;
        const py = cy + Math.sin(a) * (len + 2);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
}

/** What a player was just told, over their head in their colour, rising a
 *  little and fading at the end. Over their seat tag if that shows too. */
/** Room a note needs: notes closer than this stack. */
const NOTE_GAP_Y = 9;

/** About how wide a note's words print (bold 7 px), game pixels. */
const noteWidth = (words: string): number => words.length * 5 + 2;

/** Where a seat's note prints, before any lift: its middle and baseline,
 *  game pixels on the screen (null: no note showing). */
function noteSpot(
  s: LrState, seat: number, cam: number, tagLift: number,
): { x: number; y: number; w: number; words: string } | null {
  const p = s.players[seat]!;
  if (!p.on || p.note === 0 || p.noteT <= 0) return null;
  const words = noteText(p.note, p.noteN);
  if (!words) return null;
  const w = noteWidth(words);
  const half = (w >> 1) + 2;
  const x = Math.max(half, Math.min(LR_VIEW_W - half, Math.round(p.x / SUB) - cam + 5));
  const rise = Math.min(6, (NOTE_FRAMES - p.noteT) >> 2);
  const y = Math.round(p.y / SUB) - 8 - rise - (p.tag > 0 ? 10 + tagLift : 0);
  return { x, y, w, words };
}

/**
 * How far above its usual spot each seat's note goes: players standing
 * together (racers at the post, friends at a stall) get notes at once, so
 * they stack instead of printing over each other, and the same words in
 * the same spot print once (-1: not printed). Game pixels, by seat
 * (exported for its tests).
 */
export function noteLifts(s: LrState, cam: number, tagLift: readonly number[] = tagLifts(s)): number[] {
  const lifts = new Array<number>(LR_SEATS).fill(0);
  const placed: Array<{ x: number; y: number; w: number; words: string }> = [];
  const near = (q: { x: number; w: number }, x: number, w: number) => Math.abs(q.x - x) < ((q.w + w) >> 1) + 2;
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const at = noteSpot(s, seat, cam, tagLift[seat] ?? 0);
    if (!at) continue;
    if (placed.some((q) => q.words === at.words && near(q, at.x, at.w) && Math.abs(q.y - at.y) < NOTE_GAP_Y * 2)) {
      lifts[seat] = -1;
      continue;
    }
    let lift = 0;
    while (placed.some((q) => near(q, at.x, at.w) && Math.abs(q.y - (at.y - lift)) < NOTE_GAP_Y)) lift += NOTE_GAP_Y;
    placed.push({ ...at, y: at.y - lift });
    lifts[seat] = lift;
  }
  return lifts;
}

/** Where each seat's note prints this frame (null: none), for the
 *  townsfolk's bubbles and the score pops to keep clear of. */
function noteBoxes(s: LrState, cam: number, tagLift: readonly number[], lift: readonly number[]): Array<Box | null> {
  const boxes: Array<Box | null> = [];
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const at = lift[seat]! >= 0 ? noteSpot(s, seat, cam, tagLift[seat]!) : null;
    boxes.push(at ? { x: at.x - (at.w >> 1), y: at.y - lift[seat]! - 8, w: at.w, h: 10 } : null);
  }
  return boxes;
}

function drawNote(ctx: CanvasRenderingContext2D, s: LrState, seat: number, cam: number, tagLift: number, lift: number): void {
  if (lift < 0) return;
  const at = noteSpot(s, seat, cam, tagLift);
  if (!at) return;
  const p = s.players[seat]!;
  ctx.globalAlpha = Math.min(1, p.noteT / 20);
  text(ctx, at.words, at.x, at.y - lift, 7, SEAT_COLOURS[seat]!.light, 'center');
  ctx.globalAlpha = 1;
}

/** Room a seat tag needs: tags closer than this stack. */
const TAG_GAP_X = 16;
const TAG_GAP_Y = 9;

/** How far a seat tag has risen, `TAG_FRAMES - tag` frames after it showed. */
const tagRise = (tag: number): number => Math.min(4, (TAG_FRAMES - tag) >> 2);

/**
 * How far above its usual spot each seat's tag goes: players who drop in
 * (or come back) together stand in one spot, so their tags stack instead of
 * printing over each other. Measured where drawPlayer prints them, rise and
 * all. Game pixels, by seat (exported for its tests).
 */
export function tagLifts(s: LrState): number[] {
  const lifts = new Array<number>(LR_SEATS).fill(0);
  const placed: Array<{ x: number; y: number }> = [];
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const p = s.players[seat]!;
    if (!p.on || p.ko > 0 || p.tag <= 0) continue;
    const x = Math.round(p.x / SUB);
    const y = Math.round(p.y / SUB) - tagRise(p.tag);
    let lift = 0;
    while (placed.some((q) => Math.abs(q.x - x) < TAG_GAP_X && Math.abs(q.y - (y - lift)) < TAG_GAP_Y)) lift += TAG_GAP_Y;
    placed.push({ x, y: y - lift });
    lifts[seat] = lift;
  }
  return lifts;
}

/** How high a knocked-out player's spirit has floated, in game pixels, `ko`
 *  frames before they're back: up 1 px every 3 frames to 30 px. Its light
 *  in the dark goes up with it. */
export function spiritRise(ko: number): number {
  return Math.min(30, Math.floor((180 - ko) / 3));
}

function drawPlayer(ctx: CanvasRenderingContext2D, s: LrState, seat: number, cam: number, lift = 0): void {
  const p = s.players[seat]!;
  if (!p.on) return;
  const sx = Math.round(p.x / SUB) - cam - 3;
  const sy = Math.round(p.y / SUB) - 2;
  if (p.ko > 0) {
    // Knocked out: their spirit floats up, see-through, until they're back.
    const rise = spiritRise(p.ko);
    ctx.globalAlpha = 0.35 + 0.15 * Math.sin(s.frame / 6);
    const spr = sprite(`p${seat}:jump`, SPRITE_MAPS.playerJump!, seatPalette(seat));
    ctx.drawImage(p.face > 0 ? spr.right : spr.left, sx, sy - rise);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff6c8';
    for (let i = 0; i < 3; i++) {
      const a = s.frame / 10 + (i * Math.PI * 2) / 3;
      ctx.fillRect(sx + 8 + Math.cos(a) * 9, sy - rise + 2 + Math.sin(a) * 3, 2, 2);
    }
    return;
  }
  const frozen = p.ice > 0;
  // Blinking (their seat tag still shows).
  if (p.hurt > 0 && !frozen && (s.frame >> 2) & 1) {
    drawSeatTag(ctx, p, seat, sx, sy, lift);
    return;
  }
  const legs = frozen ? 'stand' : legsFor(p);
  const key = legs === 'stand' ? 'player' : legs === 'stride' ? 'playerStride' : legs === 'pass' ? 'playerPass' : 'playerJump';
  const sandals = (p.gear & LR_GEAR.sandals.bit) !== 0;
  const spr = sandals
    ? sprite(`p${seat}s:${key}`, SPRITE_MAPS[key]!, { ...seatPalette(seat), f: '#7ac8f0' })
    : sprite(`p${seat}:${key}`, SPRITE_MAPS[key]!, seatPalette(seat));
  const flying = levelOf(s).flight;
  if (flying) drawKite(ctx, s, p, seat, sx, sy);
  if (p.gear & LR_GEAR.cape.bit) drawCape(ctx, p, sx, sy, !flying && isGliding(p), s.frame);
  if (p.swing === 0) drawStaff(ctx, p, sx, sy);
  if (levelOf(s).dark) drawCarriedLantern(ctx, p, sx, sy, s.frame);
  if (sandals && p.ground && p.vx !== 0) {
    // The wind at their heels.
    ctx.fillStyle = 'rgba(220,245,255,0.75)';
    const back = p.face > 0 ? sx - 2 : sx + 14;
    const k = (s.frame >> 2) & 3;
    ctx.fillRect(back - p.face * k, sy + 20, 4, 1);
    ctx.fillRect(back - p.face * (k + 3), sy + 17, 3, 1);
  }
  ctx.drawImage(p.face > 0 ? spr.right : spr.left, sx, sy);
  drawWorn(ctx, p, sx, sy);
  // The staff in a swing; else a paper scoop in hand, if they have one.
  if (p.swing > 0) drawStaff(ctx, p, sx, sy);
  else if (p.scoop > 0) drawScoop(ctx, s, p, sx, sy);
  if (frozen) drawIceBlock(ctx, p, sx, sy, s.frame);
  // Over everything of theirs, the kite's paper included.
  drawSeatTag(ctx, p, seat, sx, sy, lift);
}

/** Just dropped in (or back): their seat over their head, in their colour,
 *  `lift` px higher to clear the tags of others standing with them. */
function drawSeatTag(ctx: CanvasRenderingContext2D, p: LrPlayer, seat: number, sx: number, sy: number, lift: number): void {
  if (p.tag === 0) return;
  ctx.globalAlpha = Math.min(1, p.tag / 20);
  const ty = sy - 6 - lift - tagRise(p.tag);
  text(ctx, `${seat + 1}P`, sx + 8, ty, 8, SEAT_COLOURS[seat]!.light, 'center');
  ctx.fillStyle = SEAT_COLOURS[seat]!.light;
  if (lift > 0) ctx.fillRect(sx + 8, ty + 2, 1, lift);
  ctx.fillRect(sx + 7, sy - 3, 3, 1);
  ctx.fillRect(sx + 8, sy - 2, 1, 1);
  ctx.globalAlpha = 1;
}

/** The gear that shows on the ninja's outfit: the iron helmet over the hood,
 *  the lucky charm at the belt, the shuriken pouch at the back of it. (The
 *  sandals are in the sprite's colours, the long staff is drawStaff's, the
 *  cape drawCape's.) */
function drawWorn(ctx: CanvasRenderingContext2D, p: LrPlayer, sx: number, sy: number): void {
  const f = p.face;
  // Columns of the 16-wide sprite, facing right; mirrored facing left.
  const at = (col: number, w: number) => (f > 0 ? sx + col : sx + 16 - col - w);
  if (p.gear & LR_GEAR.helmet.bit) {
    ctx.fillStyle = INK;
    ctx.fillRect(at(3, 11), sy, 11, 5);
    ctx.fillRect(at(2, 13), sy + 4, 13, 2);
    ctx.fillStyle = '#8a92a2';
    ctx.fillRect(at(4, 9), sy + 1, 9, 3);
    ctx.fillRect(at(3, 11), sy + 4, 11, 1);
    ctx.fillStyle = '#c8d0dc';
    ctx.fillRect(at(5, 3), sy + 1, 3, 1);
    // The crest at the front.
    ctx.fillStyle = '#ffd36a';
    ctx.fillRect(at(11, 2), sy - 3, 2, 4);
    ctx.fillRect(at(10, 4), sy - 3, 4, 1);
  }
  if (p.gear & LR_GEAR.charm.bit) {
    ctx.fillStyle = INK;
    ctx.fillRect(at(9, 4), sy + 14, 4, 6);
    ctx.fillStyle = '#d23a2a';
    ctx.fillRect(at(10, 2), sy + 15, 2, 4);
    ctx.fillStyle = '#ffd36a';
    ctx.fillRect(at(10, 2), sy + 14, 2, 1);
  }
  if (p.gear & LR_GEAR.pouch.bit) {
    // A leather pouch at the back of the belt, a star's point showing.
    ctx.fillStyle = INK;
    ctx.fillRect(at(1, 5), sy + 13, 5, 6);
    ctx.fillStyle = '#7a4a2a';
    ctx.fillRect(at(2, 3), sy + 14, 3, 4);
    ctx.fillStyle = '#a8703a';
    ctx.fillRect(at(2, 3), sy + 14, 3, 1);
    ctx.fillStyle = '#d8e0ea';
    ctx.fillRect(at(3, 1), sy + 12, 1, 2);
  }
}

/** The flying-squirrel cape, behind the ninja: hanging down their back
 *  (swaying as they run), or spread wide between arms and legs in a glide. */
function drawCape(ctx: CanvasRenderingContext2D, p: LrPlayer, sx: number, sy: number, spread: boolean, t: number): void {
  const f = p.face;
  if (spread) {
    // Out to either side, the edge scalloped, rippling in the air.
    const ripple = (t >> 2) & 1;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(sx - 7, sy + 8);
    ctx.lineTo(sx + 23, sy + 8);
    ctx.lineTo(sx + 21, sy + 17 + ripple);
    ctx.quadraticCurveTo(sx + 15, sy + 13, sx + 8, sy + 18);
    ctx.quadraticCurveTo(sx + 1, sy + 13, sx - 5, sy + 17 + ripple);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9a7048';
    ctx.beginPath();
    ctx.moveTo(sx - 5, sy + 9);
    ctx.lineTo(sx + 21, sy + 9);
    ctx.lineTo(sx + 20, sy + 15 + ripple);
    ctx.quadraticCurveTo(sx + 15, sy + 12, sx + 8, sy + 16);
    ctx.quadraticCurveTo(sx + 1, sy + 12, sx - 4, sy + 15 + ripple);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#d8b888';
    ctx.fillRect(sx - 4, sy + 9, 26, 1);
    return;
  }
  // Folded: from the shoulders down the back, flaring out at the hem
  // (and out behind them as they run).
  const flare = p.ground && p.vx !== 0 ? 2 + ((p.step >> 3) & 1) : !p.ground ? 3 : 1;
  const shoulder = f > 0 ? sx + 4 : sx + 12;
  const hem = shoulder - f * (4 + flare);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(shoulder, sy + 8);
  ctx.lineTo(shoulder - f * 3, sy + 8);
  ctx.lineTo(hem - f * 1, sy + 20);
  ctx.lineTo(hem + f * 2, sy + 19);
  ctx.lineTo(hem + f * 4, sy + 20);
  ctx.lineTo(shoulder, sy + 19);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#9a7048';
  ctx.beginPath();
  ctx.moveTo(shoulder - f * 1, sy + 9);
  ctx.lineTo(shoulder - f * 3, sy + 9);
  ctx.lineTo(hem, sy + 18);
  ctx.lineTo(shoulder - f * 1, sy + 18);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#d8b888';
  ctx.fillRect(Math.min(shoulder, shoulder - f * 3), sy + 8, 3, 1);
}

function drawEnemy(ctx: CanvasRenderingContext2D, e: LrEnemy, s: LrState, cam: number): void {
  if (e.gone) return;
  const box = enemyBox(e.kind);
  const bx = Math.round(e.x / SUB) - cam;
  const by = Math.round(e.y / SUB);
  if (bx < -32 || bx > LR_VIEW_W + 32) return;
  if (e.kind === 'icicle') {
    // Hanging, falling, or in bits on the ground.
    drawIcicle(ctx, e, bx, by);
    return;
  }
  if (e.kind === 'cloud') {
    // A thundercloud fades away when it goes.
    if (e.dying > 0) ctx.globalAlpha = e.dying / DYING_FRAMES;
    drawStormCloud(ctx, e, bx, by);
    ctx.globalAlpha = 1;
    return;
  }
  if (e.dying > 0) {
    // A puff of smoke.
    const k = DYING_FRAMES - e.dying;
    ctx.fillStyle = `rgba(240,230,255,${(e.dying / DYING_FRAMES) * 0.8})`;
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(bx + box.w / 32 + Math.cos(a) * k * 0.6, by + box.h / 32 + Math.sin(a) * k * 0.4, 3 + k / 6, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  if (e.stun > 0 && (s.frame >> 1) & 1) ctx.globalAlpha = 0.5;
  let spr: Sprite;
  if (e.kind === 'oni') {
    const stepping = e.vx !== 0 && (e.t >> 4) & 1;
    spr = sprite(stepping ? 'oniStep' : 'oni', SPRITE_MAPS[stepping ? 'oniStep' : 'oni']!, BASE);
    ctx.drawImage(e.face > 0 ? spr.right : spr.left, bx - 2, by);
  } else if (e.kind === 'kappa') {
    if (e.wet) {
      drawWetKappa(ctx, e, s, bx);
    } else {
      const stepping = e.vx !== 0 && (e.t >> 3) & 1;
      spr = sprite(stepping ? 'kappaStep' : 'kappa', SPRITE_MAPS[stepping ? 'kappaStep' : 'kappa']!, BASE);
      ctx.drawImage(e.face > 0 ? spr.right : spr.left, bx - 2, by - 2);
    }
  } else if (e.kind === 'carp') {
    if (!e.wet) drawCarp(ctx, e, bx, by);
  } else if (e.kind === 'wisp') {
    drawWisp(ctx, e, s, bx, by);
  } else if (e.kind === 'tanuki') {
    drawTanuki(ctx, e, s, bx, by);
  } else if (e.kind === 'yuki') {
    drawYuki(ctx, e, s, bx, by);
  } else if (e.kind === 'crow') {
    drawCrow(ctx, e, bx, by);
  } else if (e.kind === 'tengu') {
    drawTengu(ctx, e, bx, by);
  } else if (e.kind === 'lantern') {
    const glow = ctx.createRadialGradient(bx + 6, by + 7, 2, bx + 6, by + 7, 22);
    glow.addColorStop(0, 'rgba(255,190,110,0.35)');
    glow.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(bx - 16, by - 15, 44, 44);
    spr = sprite('lantern', LANTERN, BASE);
    ctx.drawImage(e.face > 0 ? spr.left : spr.right, bx - 2, by - 1);
  } else {
    spr = sprite('kasa', KASA, BASE);
    ctx.drawImage(e.face > 0 ? spr.left : spr.right, bx - 2, by - 2);
  }
  ctx.globalAlpha = 1;
}

function drawItems(ctx: CanvasRenderingContext2D, s: LrState, cam: number): void {
  for (const it of s.items) {
    if (it.taken) continue;
    // A dropped coin blinks as its wait runs out.
    if (it.t !== undefined && it.t < 90 && (it.t >> 3) & 1) continue;
    const x = it.x / SUB - cam;
    const y = it.y / SUB + Math.sin(s.frame / 12 + it.x) * 1.5;
    if (x < -10 || x > LR_VIEW_W + 10) continue;
    if (it.kind === 'coin') {
      // A mon: a round coin with a square hole.
      drawCoinAt(ctx, x, y, Math.abs(Math.cos(s.frame / 14 + it.x / 50)));
    } else {
      // A rice ball with its nori.
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x + 7, y + 5);
      ctx.lineTo(x - 7, y + 5);
      ctx.fill();
      ctx.fillStyle = '#fbf8f0';
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 6, y + 4);
      ctx.lineTo(x - 6, y + 4);
      ctx.fill();
      ctx.fillStyle = '#1c3a26';
      ctx.fillRect(x - 3, y, 6, 5);
    }
  }
}

// ── The Great Lantern and its fire ───────────────────────────────────────────

function drawBoss(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number): void {
  if (b.stage === 'wait' || b.stage === 'done') return;
  const { w: bw, h: bh } = bossBox();
  const W = bw / SUB;
  const H = bh / SUB;
  let bx = Math.round(b.x / SUB) - cam;
  const by = Math.round(b.y / SUB);
  const dying = b.stage === 'dying';
  const k = dying ? BOSS_DYING_FRAMES - b.t : 0; // frames into burning out
  if ((b.move === 'shake' && b.stage === 'fight') || dying) bx += (s.frame >> 1) & 1 ? 1 : -1;
  const cx = bx + W / 2;
  const cy = by + H / 2;

  ctx.globalAlpha = dying ? Math.max(0, b.t / BOSS_DYING_FRAMES) : 1;
  const glow = ctx.createRadialGradient(cx, cy, 6, cx, cy, 58);
  glow.addColorStop(0, 'rgba(255,150,70,0.45)');
  glow.addColorStop(1, 'rgba(255,150,70,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 58, cy - 58, 116, 116);

  // The hanger and the top cap.
  ctx.fillStyle = INK;
  ctx.fillRect(bx + 20, by - 5, 8, 2);
  ctx.fillRect(bx + 20, by - 5, 2, 5);
  ctx.fillRect(bx + 26, by - 5, 2, 5);
  ctx.fillRect(bx + 9, by, 30, 7);
  ctx.fillStyle = '#5a3a24';
  ctx.fillRect(bx + 10, by + 1, 28, 5);
  // The paper body, rounder in the middle, with its bamboo ribs.
  ctx.fillStyle = INK;
  ctx.fillRect(bx + 3, by + 6, W - 6, 42);
  ctx.fillRect(bx, by + 12, W, 30);
  ctx.fillStyle = '#e0382a';
  ctx.fillRect(bx + 4, by + 7, W - 8, 40);
  ctx.fillRect(bx + 1, by + 13, W - 2, 28);
  ctx.fillStyle = '#ff7a4a';
  ctx.fillRect(bx + 5, by + 9, 5, 36);
  ctx.fillStyle = '#a81e1e';
  for (let r = by + 11; r < by + 46; r += 6) ctx.fillRect(bx + 2, r, W - 4, 1);

  // One great eye: shut tight on a hit, crossed when dazed.
  const dazed = b.move === 'dazed' && b.stage === 'fight';
  const flash = b.hurt > 0;
  const ex = bx + 15;
  const ey = by + 14;
  if (dazed || dying) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ex + 3, ey + 1);
    ctx.lineTo(ex + 15, ey + 11);
    ctx.moveTo(ex + 15, ey + 1);
    ctx.lineTo(ex + 3, ey + 11);
    ctx.stroke();
  } else if (flash) {
    ctx.fillStyle = INK;
    ctx.fillRect(ex, ey + 5, 18, 3);
  } else {
    ctx.fillStyle = INK;
    ctx.fillRect(ex, ey, 18, 13);
    ctx.fillStyle = '#fff4e0';
    ctx.fillRect(ex + 1, ey + 1, 16, 11);
    ctx.fillStyle = INK;
    ctx.fillRect(ex + 6 + b.face * 4, ey + 3, 6, 7);
    ctx.fillStyle = '#ffe08a';
    ctx.fillRect(ex + 7 + b.face * 4, ey + 4, 2, 2);
  }
  // The mouth: wide open around each spit, a fiery tongue inside.
  const spitting = b.stage === 'fight' && b.move === 'spit' && [75, 50, 25].some((at) => Math.abs(b.t - at) < 7);
  const open = spitting ? 11 : dazed ? 3 : 6;
  const mx = bx + 12;
  const my = by + 32;
  ctx.fillStyle = INK;
  ctx.fillRect(mx, my, 24, open + 2);
  ctx.fillStyle = '#3a0a10';
  ctx.fillRect(mx + 1, my + 1, 22, open);
  if (open > 4) {
    ctx.fillStyle = '#ffb030';
    ctx.fillRect(mx + 7, my + open - 3, 10, 3);
  }
  ctx.fillStyle = '#fff4e0';
  for (let tx = mx + 2; tx < mx + 22; tx += 5) ctx.fillRect(tx, my + 1, 3, 2);
  // The bottom cap and a tassel.
  ctx.fillStyle = INK;
  ctx.fillRect(bx + 9, by + 47, 30, 7);
  ctx.fillStyle = '#5a3a24';
  ctx.fillRect(bx + 10, by + 48, 28, 5);
  ctx.fillStyle = '#ffd36a';
  ctx.fillRect(bx + 22, by + 54, 4, 4 + ((s.frame >> 3) & 1));
  if (flash && (s.frame >> 1) & 1) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(bx + 1, by + 7, W - 2, 40);
  }
  if (dazed) {
    // Stars round its cap.
    ctx.fillStyle = '#fff6c8';
    for (let i = 0; i < 3; i++) {
      const a = s.frame / 9 + (i * Math.PI * 2) / 3;
      ctx.fillRect(cx + Math.cos(a) * 18 - 1, by - 8 + Math.sin(a) * 4, 3, 3);
    }
  }
  ctx.globalAlpha = 1;
  if (dying) {
    // It burns out: smoke and sparks thrown wide.
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + i;
      const r = 6 + k * 0.5;
      ctx.fillStyle = i & 1 ? `rgba(255,190,90,${Math.max(0, 1 - k / 90)})` : `rgba(230,220,250,${Math.max(0, 0.8 - k / 150)})`;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7, 3 + k / 30, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawShot(ctx: CanvasRenderingContext2D, sh: LrShot, s: LrState, cam: number): void {
  const { w, h } = shotBox(sh.kind);
  const x = Math.round(sh.x / SUB) - cam;
  const y = Math.round(sh.y / SUB);
  const W = w / SUB;
  const H = h / SUB;
  if (sh.kind === 'fire') {
    const flick = (s.frame >> 1) & 1;
    ctx.fillStyle = 'rgba(255,120,40,0.35)';
    ctx.beginPath();
    ctx.arc(x + W / 2, y + H / 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff6a2a';
    ctx.beginPath();
    ctx.arc(x + W / 2, y + H / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = flick ? '#fff2a0' : '#ffd040';
    ctx.fillRect(x + W / 2 - 1, y + H / 2 - 1, 3, 3);
    return;
  }
  if (sh.kind === 'bubble') {
    drawBubble(ctx, sh, s, cam);
    return;
  }
  if (sh.kind === 'frost' || sh.kind === 'snowball' || sh.kind === 'icicle') {
    drawSnowShot(ctx, sh, s, cam);
    return;
  }
  if (sh.kind === 'gale' || sh.kind === 'leaf' || sh.kind === 'spark' || sh.kind === 'bolt') {
    drawSkyShot(ctx, sh, s, cam);
    return;
  }
  if (sh.kind === 'blade') {
    drawBlade(ctx, sh, s, cam);
    return;
  }
  if (sh.kind === 'flame') {
    // A little fire burning on the street, dying down at the end.
    const life = Math.min(1, sh.t / 15);
    const tall = Math.round(H * (0.6 + 0.4 * life)) - ((s.frame >> 2) & 1);
    const base = y + H;
    ctx.globalAlpha = Math.max(0.2, life);
    ctx.fillStyle = '#e8402a';
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.lineTo(x + W / 2, base - tall);
    ctx.lineTo(x + W, base);
    ctx.fill();
    ctx.fillStyle = '#ffb030';
    ctx.beginPath();
    ctx.moveTo(x + 2, base);
    ctx.lineTo(x + W / 2, base - tall * 0.6);
    ctx.lineTo(x + W - 2, base);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }
  // A shock wave: a crest of pale spirit fire rolling along the street.
  const fade = Math.min(1, sh.t / 20);
  const lead = sh.vx > 0 ? x + W : x;
  ctx.globalAlpha = fade;
  ctx.fillStyle = 'rgba(160,210,255,0.5)';
  ctx.fillRect(x, y + H - 3, W, 3);
  ctx.fillStyle = '#cfe8ff';
  for (let i = 0; i < 4; i++) {
    const hgt = H - i * 2 - ((s.frame + i) & 1);
    const col = sh.vx > 0 ? lead - 3 - i * 3 : lead + i * 3;
    ctx.fillRect(col, y + H - hgt, 3, hgt);
  }
  ctx.globalAlpha = 1;
}

/** Puffs of smoke in a player's colour, where they dropped in or left. */
function drawPuffs(ctx: CanvasRenderingContext2D, s: LrState, cam: number): void {
  for (const puff of s.puffs) {
    const k = PUFF_FRAMES - puff.t;
    const cx = puff.x / SUB - cam;
    const cy = puff.y / SUB;
    ctx.fillStyle = SEAT_COLOURS[puff.seat]!.light;
    ctx.globalAlpha = Math.max(0, puff.t / PUFF_FRAMES) * 0.8;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * (4 + k * 0.5), cy + Math.sin(a) * (3 + k * 0.4), 2 + k / 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// ── The river ────────────────────────────────────────────────────────────────

function buildRiverBackdrop(): Backdrop {
  // Dawn: the night going out of the sky, the sun coming up over the hills.
  const [sky, s] = canvas(LR_VIEW_W, LR_VIEW_H);
  const grad = s.createLinearGradient(0, 0, 0, LR_VIEW_H);
  grad.addColorStop(0, '#26306a');
  grad.addColorStop(0.34, '#5c5c9c');
  grad.addColorStop(0.6, '#e2908e');
  grad.addColorStop(0.82, '#ffc890');
  grad.addColorStop(1, '#ffe2b0');
  s.fillStyle = grad;
  s.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  for (let i = 0; i < 28; i++) {
    const x = Math.floor(hash(i * 5 + 3) * LR_VIEW_W);
    const y = Math.floor(hash(i * 5 + 4) * LR_VIEW_H * 0.28);
    s.fillStyle = hash(i * 5 + 5) > 0.7 ? 'rgba(255,246,216,0.8)' : 'rgba(255,240,220,0.35)';
    s.fillRect(x, y, 1, 1);
  }
  const sun = s.createRadialGradient(150, 116, 8, 150, 116, 90);
  sun.addColorStop(0, 'rgba(255,236,180,0.7)');
  sun.addColorStop(1, 'rgba(255,236,180,0)');
  s.fillStyle = sun;
  s.fillRect(60, 26, 180, 180);
  s.fillStyle = '#fff2c8';
  s.beginPath();
  s.arc(150, 116, 15, 0, Math.PI * 2);
  s.fill();
  // Thin pink clouds across the sun's light.
  for (let i = 0; i < 7; i++) {
    const cx = Math.floor(hash(i * 7 + 21) * LR_VIEW_W);
    const cy = 44 + Math.floor(hash(i * 7 + 22) * 56);
    const cw = 40 + Math.floor(hash(i * 7 + 23) * 60);
    s.fillStyle = 'rgba(255,196,196,0.5)';
    s.fillRect(cx, cy, cw, 2);
    s.fillRect(cx + 8, cy - 2, cw - 20, 2);
    s.fillStyle = 'rgba(255,232,214,0.45)';
    s.fillRect(cx + 4, cy + 2, cw - 10, 1);
  }

  // Far hills in the morning mist: two ranges, the nearer darker.
  const [hills, h] = canvas(LR_VIEW_W, LR_VIEW_H);
  const range = (base: number, amp: number, colour: string, seed: number) => {
    h.fillStyle = colour;
    h.beginPath();
    h.moveTo(0, LR_VIEW_H);
    for (let x = 0; x <= LR_VIEW_W; x += 8) {
      const y = base - amp * Math.sin((x / LR_VIEW_W) * Math.PI * 2 * (2 + seed) + seed)
        - (amp / 2) * Math.sin((x / LR_VIEW_W) * Math.PI * 2 * (5 + seed) + 2 * seed);
      h.lineTo(x, y);
    }
    h.lineTo(LR_VIEW_W, LR_VIEW_H);
    h.fill();
  };
  range(112, 14, '#9a88b8', 0);
  range(128, 10, '#7a76a6', 1);
  const mist = h.createLinearGradient(0, 104, 0, 146);
  mist.addColorStop(0, 'rgba(255,232,224,0)');
  mist.addColorStop(0.6, 'rgba(255,232,224,0.4)');
  mist.addColorStop(1, 'rgba(255,232,224,0.1)');
  h.fillStyle = mist;
  h.fillRect(0, 104, LR_VIEW_W, 42);

  // The far bank: willows, reeds and farmhouses; under it the river's far
  // water, the sun's light lying across it.
  const [bank, b] = canvas(LR_VIEW_W, LR_VIEW_H);
  const water = b.createLinearGradient(0, 150, 0, LR_VIEW_H);
  water.addColorStop(0, '#8a9cc4');
  water.addColorStop(1, '#4a6a9c');
  b.fillStyle = water;
  b.fillRect(0, 150, LR_VIEW_W, LR_VIEW_H - 150);
  for (let i = 0; i < 18; i++) {
    const y = 153 + i;
    const half = 3 + i * 1.6;
    b.fillStyle = `rgba(255,230,180,${0.55 - i * 0.025})`;
    b.fillRect(150 - half + ((i * 37) % 7) - 3, y, 2 + ((i * 13) % 5), 1);
    b.fillRect(150 + half - ((i * 29) % 6), y, 2 + ((i * 7) % 4), 1);
  }
  // The bank itself, its edge uneven.
  b.fillStyle = '#3e5c3e';
  b.beginPath();
  b.moveTo(0, 152);
  for (let x = 0; x <= LR_VIEW_W; x += 4) b.lineTo(x, 142 + Math.floor(hash(x + 501) * 4));
  b.lineTo(LR_VIEW_W, 152);
  b.fill();
  let x = 6;
  let n = 0;
  while (x < LR_VIEW_W) {
    const kind = hash(n * 13 + 77);
    if (kind < 0.45) {
      // A willow: a trunk and its hanging strands.
      b.fillStyle = '#3a2a1e';
      b.fillRect(x + 9, 116, 3, 30);
      b.fillStyle = '#56804a';
      b.beginPath();
      b.arc(x + 10, 114, 12, 0, Math.PI * 2);
      b.fill();
      b.fillStyle = '#6a9a56';
      for (let k = -10; k <= 10; k += 2) b.fillRect(x + 10 + k, 112, 1, 18 + Math.floor(hash(x + k + 9) * 14) - Math.abs(k));
      x += 30;
    } else if (kind < 0.75) {
      // A farmhouse with a thatched roof, smoke from it.
      b.fillStyle = '#7a5e44';
      b.fillRect(x, 130, 30, 14);
      b.fillStyle = '#e8d8b0';
      b.fillRect(x + 4, 134, 6, 6);
      b.fillRect(x + 18, 134, 6, 6);
      b.fillStyle = '#6a5434';
      b.beginPath();
      b.moveTo(x - 4, 131);
      b.lineTo(x + 15, 116);
      b.lineTo(x + 34, 131);
      b.fill();
      b.fillStyle = 'rgba(240,232,240,0.5)';
      for (let k = 0; k < 4; k++) b.fillRect(x + 20 + k * 2, 108 - k * 6, 3, 3);
      x += 44;
    } else {
      // Reeds.
      b.fillStyle = '#4a6a3a';
      for (let k = 0; k < 7; k++) b.fillRect(x + k * 3, 134 + ((k * 5) % 7), 1, 12);
      x += 24;
    }
    n++;
  }
  // Reeds along the water's edge.
  b.fillStyle = '#35503a';
  for (let rx = 0; rx < LR_VIEW_W; rx += 5) b.fillRect(rx + Math.floor(hash(rx + 901) * 4), 146, 1, 6);
  return { sky, hills, near: bank };
}

/** Paper lanterns set floating on the river (here and there, by column),
 *  bobbing as the boat goes by. */
function drawFloatingLanterns(ctx: CanvasRenderingContext2D, c0: number, c1: number, cam: number, t: number): void {
  for (let col = c0; col <= c1; col++) {
    if (hash(col * 31 + 7) > 0.1) continue;
    const x = Math.round(col * LR_TILE - cam + 5 + Math.sin(t / 50 + col) * 2);
    const y = Math.round(LR_WATER_Y - 5 + Math.sin(t / 23 + col * 2) * 0.8);
    const glow = ctx.createRadialGradient(x + 3, y + 3, 1, x + 3, y + 3, 12);
    glow.addColorStop(0, 'rgba(255,200,120,0.4)');
    glow.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 9, y - 9, 24, 24);
    ctx.fillStyle = '#5a3a24';
    ctx.fillRect(x - 1, y + 5, 9, 2);
    ctx.fillStyle = '#ffe2a8';
    ctx.fillRect(x, y, 7, 5);
    ctx.fillStyle = '#e0453a';
    ctx.fillRect(x + 3, y + 1, 1, 3);
    ctx.fillStyle = '#5a3a24';
    ctx.fillRect(x, y - 1, 7, 1);
  }
}

/** The river's bridges stand on posts down into the water. */
function drawBridgePosts(ctx: CanvasRenderingContext2D, lv: LrLevel, c0: number, c1: number, cam: number): void {
  for (let row = 0; row < LR_ROWS - 2; row++) {
    const line = lv.map[row]!;
    for (let col = Math.max(0, c0 - 8); col <= c1; col++) {
      if (line[col] !== '=' || line[col - 1] === '=') continue;
      let end = col;
      while (line[end + 1] === '=') end++;
      for (const px of [col * LR_TILE + 2, (end + 1) * LR_TILE - 5]) {
        const x = px - cam;
        const top = (row + 1) * LR_TILE;
        ctx.fillStyle = '#7a2a1a';
        ctx.fillRect(x, top, 3, LR_WATER_Y + 6 - top);
        ctx.fillStyle = '#b84a2e';
        ctx.fillRect(x, top, 1, LR_WATER_Y + 6 - top);
      }
    }
  }
}

/** The boat: the cabin under its roof, the hull and the deck, the wake,
 *  and the old boatman poling at the stern. Behind everyone on board. */
function drawBoat(ctx: CanvasRenderingContext2D, s: LrState, cam: number): void {
  const rafts = raftsOf(s);
  const deck = rafts[0];
  if (!deck) return;
  const x = Math.round(deck.x / SUB) - cam;
  const y = Math.round(deck.y / SUB);
  const w = deck.w / SUB;
  const roof = rafts[1];
  if (roof) {
    const rx = Math.round(roof.x / SUB) - cam;
    const ry = Math.round(roof.y / SUB);
    const rw = roof.w / SUB;
    const wallH = y - ry - 5;
    // Paper walls with a lattice, lit from inside.
    ctx.fillStyle = '#efe0bc';
    ctx.fillRect(rx + 3, ry + 5, rw - 6, wallH);
    ctx.fillStyle = 'rgba(255,196,110,0.3)';
    ctx.fillRect(rx + 3, ry + 5, rw - 6, wallH);
    ctx.fillStyle = '#a88a5a';
    for (let lx = rx + 3; lx < rx + rw - 3; lx += 7) ctx.fillRect(lx, ry + 5, 1, wallH);
    ctx.fillRect(rx + 3, ry + 5 + (wallH >> 1), rw - 6, 1);
    ctx.fillStyle = '#4a2e1a';
    ctx.fillRect(rx + 1, ry + 3, 3, y - ry - 3);
    ctx.fillRect(rx + rw - 4, ry + 3, 3, y - ry - 3);
    // The thatched roof, overhanging.
    ctx.fillStyle = INK;
    ctx.fillRect(rx - 5, ry - 1, rw + 10, 7);
    ctx.fillStyle = '#9a7a44';
    ctx.fillRect(rx - 4, ry, rw + 8, 5);
    ctx.fillStyle = '#c8a460';
    ctx.fillRect(rx - 4, ry, rw + 8, 1);
    ctx.fillStyle = '#6a5230';
    for (let tx = rx - 3; tx < rx + rw + 4; tx += 3) ctx.fillRect(tx, ry + 3, 1, 2);
    // A lantern under the front eave.
    const lx = rx + rw + 1;
    ctx.fillStyle = INK;
    ctx.fillRect(lx + 2, ry + 5, 1, 3);
    ctx.fillStyle = '#ff9a4a';
    ctx.fillRect(lx, ry + 8, 5, 6);
    ctx.fillStyle = '#ffe0a0';
    ctx.fillRect(lx + 1, ry + 9, 2, 3);
  }
  // The hull: dark planks from the deck down into the water, the bow
  // rising at the front.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(x - 6, y - 2);
  ctx.lineTo(x + w + 4, y - 2);
  ctx.lineTo(x + w + 14, y - 9);
  ctx.lineTo(x + w + 9, y + 4);
  ctx.lineTo(x + w - 4, y + 14);
  ctx.lineTo(x + 4, y + 14);
  ctx.lineTo(x - 6, y + 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#6b4426';
  ctx.beginPath();
  ctx.moveTo(x - 4, y);
  ctx.lineTo(x + w + 4, y);
  ctx.lineTo(x + w + 11, y - 6);
  ctx.lineTo(x + w + 7, y + 4);
  ctx.lineTo(x + w - 5, y + 12);
  ctx.lineTo(x + 5, y + 12);
  ctx.lineTo(x - 4, y + 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#4a2e1a';
  ctx.fillRect(x - 2, y + 5, w + 6, 1);
  ctx.fillRect(x + 2, y + 9, w - 2, 1);
  ctx.fillStyle = '#a8743c';
  ctx.fillRect(x - 5, y - 1, w + 9, 2);
  ctx.fillStyle = '#d8b07a';
  ctx.fillRect(x - 5, y - 1, w + 9, 1);
  // The river laps over the hull's foot, and while the boat moves, its wake.
  ctx.fillStyle = 'rgba(58,90,146,0.6)';
  ctx.fillRect(x - 8, LR_WATER_Y + 1, w + 24, y + 15 - LR_WATER_Y);
  if (s.cam < levelOf(s).arenaCam && s.intro === 0) {
    ctx.fillStyle = 'rgba(244,250,255,0.8)';
    for (let i = 0; i < 5; i++) {
      const k = (s.frame * 2 + i * 13) % 60;
      ctx.fillRect(x - 8 - k, LR_WATER_Y + 1 + (i & 1) * 3, 6 - (k >> 4), 1);
    }
  }
  drawBoatman(ctx, x + 1, y, s.frame);
}

/** An old boatman in a straw hat, leaning into his pole and swinging it
 *  forward again. */
function drawBoatman(ctx: CanvasRenderingContext2D, x: number, deckY: number, t: number): void {
  const k = (t % 120) / 120;
  const lean = Math.round(Math.sin(k * Math.PI * 2) * 2);
  ctx.strokeStyle = '#8a6a3a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 13 + lean, deckY - 30);
  ctx.lineTo(x - 12 + lean * 3, LR_WATER_Y + 12);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.fillRect(x + 3, deckY - 8, 2, 8);
  ctx.fillRect(x + 7, deckY - 8, 2, 8);
  ctx.fillStyle = '#3a5a8a';
  ctx.fillRect(x + 2 + lean, deckY - 18, 8, 11);
  ctx.fillStyle = '#2a3a5a';
  ctx.fillRect(x + 2 + lean, deckY - 11, 8, 2);
  ctx.fillStyle = '#f0c8a0';
  ctx.fillRect(x + 3 + lean, deckY - 23, 6, 5);
  ctx.fillRect(x + 9 + lean, deckY - 16, 3, 2);
  ctx.fillStyle = '#d8b060';
  ctx.beginPath();
  ctx.moveTo(x - 2 + lean, deckY - 22);
  ctx.lineTo(x + 6 + lean, deckY - 29);
  ctx.lineTo(x + 14 + lean, deckY - 22);
  ctx.fill();
  ctx.fillStyle = '#a8843c';
  ctx.fillRect(x - 2 + lean, deckY - 22, 16, 1);
}

/** A kappa in the river: just its dish and eyes above the surface. */
function drawWetKappa(ctx: CanvasRenderingContext2D, e: LrEnemy, s: LrState, bx: number): void {
  const spr = sprite('kappa', SPRITE_MAPS.kappa!, BASE);
  const y = LR_WATER_Y - 8 + ((e.t >> 4) & 1);
  ctx.save();
  ctx.beginPath();
  ctx.rect(bx - 4, y - 2, 24, LR_WATER_Y + 1 - (y - 2));
  ctx.clip();
  ctx.drawImage(e.face > 0 ? spr.right : spr.left, bx - 2, y);
  ctx.restore();
  ctx.fillStyle = 'rgba(230,240,255,0.7)';
  const r = 5 + ((s.frame >> 3) & 3);
  ctx.fillRect(bx + 6 - r, LR_WATER_Y + 1, r * 2, 1);
}

/** A carp in the air, nose up as it rises and down as it falls. */
function drawCarp(ctx: CanvasRenderingContext2D, e: LrEnemy, bx: number, by: number): void {
  const spr = sprite('carp', CARP, BASE);
  const tilt = Math.max(-0.7, Math.min(0.7, e.vy / 90)) * e.face;
  ctx.save();
  ctx.translate(bx + 8, by + 5);
  ctx.rotate(tilt);
  ctx.drawImage(e.face > 0 ? spr.right : spr.left, -8, -5);
  ctx.restore();
}

/** The River Lord: a great whiskered catfish. Under the water while it
 *  lurks (its fin cutting the surface, bubbles where it will come up), half
 *  out when it spouts, in the air when it leaps, lying on the deck when
 *  dazed, and belly up when beaten. */
function drawRiverLord(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number): void {
  if (b.stage === 'wait' || b.stage === 'done') return;
  const { w: bw, h: bh } = bossBox('catfish');
  const W = bw / SUB;
  const H = bh / SUB;
  const bx = Math.round(b.x / SUB) - cam;
  const by = Math.round(b.y / SUB);
  const cx = bx + W / 2;
  const fight = b.stage === 'fight';
  const dying = b.stage === 'dying';
  if (fight && b.move === 'lurk') {
    // A dark shape under the surface, its fin cutting through.
    ctx.fillStyle = 'rgba(14,26,40,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, LR_WATER_Y + 12, W / 2 - 2, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(cx - 6, LR_WATER_Y + 1);
    ctx.lineTo(cx - 2 * b.face, LR_WATER_Y - 8);
    ctx.lineTo(cx + 6, LR_WATER_Y + 1);
    ctx.fill();
    ctx.fillStyle = '#3a4a32';
    ctx.beginPath();
    ctx.moveTo(cx - 4, LR_WATER_Y + 1);
    ctx.lineTo(cx - 2 * b.face, LR_WATER_Y - 6);
    ctx.lineTo(cx + 4, LR_WATER_Y + 1);
    ctx.fill();
    if (b.t < 45) {
      // Bubbles rising where it is about to come up.
      ctx.fillStyle = 'rgba(230,245,255,0.85)';
      for (let i = 0; i < 6; i++) {
        const k = (s.frame * 2 + i * 11) % 24;
        ctx.fillRect(cx - 20 + i * 8 + ((i * 7) % 5), LR_WATER_Y - (k >> 3), 2, 2);
      }
    }
    return;
  }
  ctx.save();
  ctx.globalAlpha = dying ? Math.max(0.15, b.t / BOSS_DYING_FRAMES) : 1;
  const flop = fight && b.move === 'dazed' ? ((s.frame >> 3) & 1) : 0;
  ctx.translate(cx, by + H / 2 - flop);
  const airborne = fight && (b.move === 'leap' || b.move === 'beach');
  if (airborne) ctx.rotate(Math.max(-0.45, Math.min(0.45, b.vy / 220)) * b.face);
  ctx.scale(b.face, dying ? -1 : 1);
  // Facing right from here: the tail at the left, the head at the right.
  const olive = '#5a6a44';
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-33, -11);
  ctx.lineTo(-22, 0);
  ctx.lineTo(-33, 11);
  ctx.fill();
  ctx.fillStyle = '#3a4a32';
  ctx.beginPath();
  ctx.moveTo(-31, -8);
  ctx.lineTo(-23, 0);
  ctx.lineTo(-31, 8);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-8, -9);
  ctx.lineTo(0, -17);
  ctx.lineTo(8, -9);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-2, 1, 27, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(17, 1, 15, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3a4a32';
  ctx.beginPath();
  ctx.moveTo(-6, -9);
  ctx.lineTo(0, -15);
  ctx.lineTo(6, -9);
  ctx.fill();
  ctx.fillStyle = olive;
  ctx.beginPath();
  ctx.ellipse(-2, 1, 26, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(17, 1, 14, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d8d0a8';
  ctx.beginPath();
  ctx.ellipse(4, 8, 24, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#46553a';
  for (const [sx, sy] of [[-14, -4], [-6, -6], [2, -3], [-18, 2], [8, -6]] as const) ctx.fillRect(sx, sy, 3, 2);
  // A fin under the belly.
  ctx.fillStyle = '#3a4a32';
  ctx.beginPath();
  ctx.moveTo(10, 8);
  ctx.lineTo(4, 15);
  ctx.lineTo(16, 10);
  ctx.fill();
  // The eye: crossed when it is dazed or beaten, shut tight on a hit.
  const dazed = fight && b.move === 'dazed';
  if (dazed || dying) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, -6);
    ctx.lineTo(25, -1);
    ctx.moveTo(25, -6);
    ctx.lineTo(20, -1);
    ctx.stroke();
  } else if (b.hurt > 0) {
    ctx.fillStyle = INK;
    ctx.fillRect(19, -4, 6, 2);
  } else {
    ctx.fillStyle = INK;
    ctx.fillRect(20, -6, 5, 5);
    ctx.fillStyle = '#ffe060';
    ctx.fillRect(21, -5, 3, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(23, -4, 1, 2);
  }
  // The mouth: wide, gaping when it spits.
  const spitting = fight && b.move === 'spout' && [90, 66, 42].some((at) => Math.abs(b.t - at) < 6);
  ctx.fillStyle = INK;
  if (spitting) {
    ctx.beginPath();
    ctx.ellipse(28, 4, 4, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7a2a2a';
    ctx.beginPath();
    ctx.ellipse(28, 4, 3, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillRect(22, 4, 10, 1);
  }
  // Whiskers, swaying.
  const sway = Math.sin(s.frame / 12) * 2;
  ctx.strokeStyle = '#2a2a1a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(29, 2);
  ctx.quadraticCurveTo(40, -2 + sway, 44, -10 + sway);
  ctx.moveTo(29, 5);
  ctx.quadraticCurveTo(40, 10 - sway, 42, 18 - sway);
  ctx.moveTo(27, 6);
  ctx.quadraticCurveTo(32, 12, 30, 16 + sway);
  ctx.stroke();
  if (b.hurt > 0 && (s.frame >> 1) & 1) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(4, 1, 30, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // In the water to its waist: the river over the part below the surface.
  if (by + H > LR_WATER_Y && !airborne) {
    ctx.fillStyle = 'rgba(58,90,146,0.78)';
    ctx.fillRect(bx - 6, LR_WATER_Y + 1, W + 20, by + H - LR_WATER_Y + 4);
    ctx.fillStyle = 'rgba(230,240,255,0.7)';
    ctx.fillRect(bx - 4 + ((s.frame >> 2) & 3), LR_WATER_Y, W + 12, 1);
  }
  if (dazed) {
    ctx.fillStyle = '#fff6c8';
    for (let i = 0; i < 3; i++) {
      const a = s.frame / 9 + (i * Math.PI * 2) / 3;
      ctx.fillRect(cx + b.face * 18 + Math.cos(a) * 10 - 1, by - 6 + Math.sin(a) * 3, 3, 3);
    }
  }
}

/** One of the River Lord's bubbles, rolling along the deck. */
function drawBubble(ctx: CanvasRenderingContext2D, sh: LrShot, s: LrState, cam: number): void {
  if (sh.t <= 0) return;
  const { w } = shotBox('bubble');
  const r = w / SUB / 2;
  const x = Math.round(sh.x / SUB) - cam + r;
  const y = Math.round(sh.y / SUB) + r - ((s.frame >> 3) & 1);
  ctx.globalAlpha = Math.min(1, sh.t / 20);
  ctx.fillStyle = 'rgba(170,220,255,0.35)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(225,245,255,0.95)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, r - 0.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(Math.round(x - r * 0.45), Math.round(y - r * 0.5), 2, 2);
  ctx.globalAlpha = 1;
}

// ── The Bamboo Grove ─────────────────────────────────────────────────────────

/** A bamboo leaf: a thin blade from (x, y), out `len` px toward `dir`. */
function bambooLeaf(g: CanvasRenderingContext2D, x: number, y: number, dir: number, len: number, droop: number): void {
  g.beginPath();
  g.moveTo(x, y);
  g.quadraticCurveTo(x + dir * len * 0.5, y - 2 + droop * 0.3, x + dir * len, y + droop);
  g.quadraticCurveTo(x + dir * len * 0.45, y + 2.5 + droop * 0.4, x, y);
  g.fill();
}

/** A standing bamboo stalk `w` wide from the top of the picture to `foot`,
 *  its joints every `joint` px from `from`, with sprays of leaves. */
function bambooStalk(
  g: CanvasRenderingContext2D, x: number, w: number, foot: number, joint: number, from: number,
  colours: { stalk: string; shine: string; node: string; leaf: string }, seed: number,
): void {
  g.fillStyle = colours.stalk;
  g.fillRect(x, 0, w, foot);
  g.fillStyle = colours.shine;
  g.fillRect(x + 1, 0, 1, foot);
  for (let y = from; y < foot; y += joint) {
    g.fillStyle = colours.node;
    g.fillRect(x - 1, y, w + 2, 2);
    g.fillStyle = colours.shine;
    g.fillRect(x, y - 1, w, 1);
  }
  g.fillStyle = colours.leaf;
  for (let k = 0; k < 5; k++) {
    const y = 6 + Math.floor(hash(seed * 17 + k) * (foot * 0.6));
    const dir = hash(seed * 23 + k) > 0.5 ? 1 : -1;
    const at = dir > 0 ? x + w : x;
    for (let j = 0; j < 3; j++) bambooLeaf(g, at, y + j * 3, dir, 9 + j * 3, 3 + j * 2);
  }
}

function buildGroveBackdrop(): Backdrop {
  // Midnight under the bamboo: a deep blue sky through the leaves, a few
  // stars, the moon low between the stalks.
  const [sky, s] = canvas(LR_VIEW_W, LR_VIEW_H);
  const grad = s.createLinearGradient(0, 0, 0, LR_VIEW_H);
  grad.addColorStop(0, '#02030a');
  grad.addColorStop(0.55, '#08122a');
  grad.addColorStop(1, '#12263c');
  s.fillStyle = grad;
  s.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  for (let i = 0; i < 40; i++) {
    s.fillStyle = hash(i * 5 + 701) > 0.75 ? '#e8f0ff' : 'rgba(220,230,255,0.45)';
    s.fillRect(Math.floor(hash(i * 5 + 702) * LR_VIEW_W), Math.floor(hash(i * 5 + 703) * 90), 1, 1);
  }
  const moon = s.createRadialGradient(150, 58, 3, 150, 58, 44);
  moon.addColorStop(0, 'rgba(210,225,255,0.4)');
  moon.addColorStop(1, 'rgba(210,225,255,0)');
  s.fillStyle = moon;
  s.fillRect(100, 10, 100, 100);
  s.fillStyle = '#e6eeff';
  s.beginPath();
  s.arc(150, 58, 14, 0, Math.PI * 2);
  s.fill();
  s.fillStyle = 'rgba(170,186,220,0.55)';
  for (const [x, y, r] of [[145, 53, 3], [156, 63, 4], [152, 50, 2]] as const) {
    s.beginPath();
    s.arc(x, y, r, 0, Math.PI * 2);
    s.fill();
  }

  // Far stalks, blue in the dark, repeating every 512 px.
  const [hills, h] = canvas(LR_VIEW_W, LR_VIEW_H);
  const far = { stalk: '#122038', shine: '#1a2c4a', node: '#0c162a', leaf: '#0f1c32' };
  for (let i = 0; i < 22; i++) {
    const x = Math.floor(hash(i * 5 + 501) * LR_VIEW_W);
    for (const at of [x, x - LR_VIEW_W, x + LR_VIEW_W]) {
      bambooStalk(h, at, 3, LR_VIEW_H, 24, Math.floor(hash(i + 551) * 24), far, i);
    }
  }

  // Near stalks, green, thicker, over a bank of undergrowth.
  const [near, n] = canvas(LR_VIEW_W, LR_VIEW_H);
  const green = { stalk: '#1d3a26', shine: '#2e5a3a', node: '#0e2216', leaf: '#16301e' };
  for (let i = 0; i < 12; i++) {
    const x = Math.floor(hash(i * 7 + 601) * LR_VIEW_W);
    const w = 5 + Math.floor(hash(i * 7 + 602) * 4);
    for (const at of [x, x - LR_VIEW_W, x + LR_VIEW_W]) {
      bambooStalk(n, at, w, 164, 30, Math.floor(hash(i + 651) * 30), green, i + 40);
    }
  }
  n.fillStyle = '#0a1810';
  for (let x = 0; x < LR_VIEW_W; x += 6) {
    const top = 146 + Math.floor(hash(x + 801) * 8);
    n.fillRect(x, top, 6, LR_VIEW_H - top);
  }
  return { sky, hills, near };
}

/** A tall bamboo stalk standing in the grove, from the top of the picture
 *  to the ground (a pole is lashed to it). */
function drawStalk(ctx: CanvasRenderingContext2D, x: number, groundY: number): void {
  ctx.fillStyle = INK;
  ctx.fillRect(x - 1, 0, 6, groundY);
  ctx.fillStyle = '#3a6a32';
  ctx.fillRect(x, 0, 4, groundY);
  ctx.fillStyle = '#6aa04a';
  ctx.fillRect(x + 1, 0, 1, groundY);
  for (let y = 10; y < groundY; y += 26) {
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y, 6, 2);
    ctx.fillStyle = '#9ac070';
    ctx.fillRect(x, y - 1, 4, 1);
  }
}

/** Is the stone lantern at column `col` lit? Always, on a stage that isn't dark. */
function lampLit(s: LrState, lv: LrLevel, col: number): boolean {
  if (!lv.dark) return true;
  const i = lv.lamps.indexOf(col * LR_TILE + (LR_TILE >> 1));
  return i >= 0 && (s.lit & (1 << i)) !== 0;
}

/** A will-o'-wisp: a pale blue flame with a tail behind it, two dark eyes. */
function drawWisp(ctx: CanvasRenderingContext2D, e: LrEnemy, s: LrState, bx: number, by: number): void {
  const cx = bx + 5;
  const cy = by + 7;
  const flick = Math.sin(s.frame / 3 + e.x) * 1.2;
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 16);
  glow.addColorStop(0, 'rgba(160,220,255,0.55)');
  glow.addColorStop(1, 'rgba(160,220,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 16, cy - 16, 32, 32);
  // The tail, streaming away from where it drifts.
  const back = -e.face;
  ctx.fillStyle = 'rgba(150,210,255,0.6)';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 4);
  ctx.quadraticCurveTo(cx + back * 8, cy - 6 + flick, cx + back * 13, cy - 9 - flick);
  ctx.quadraticCurveTo(cx + back * 7, cy + 2, cx, cy + 4);
  ctx.fill();
  ctx.fillStyle = '#9ad8ff';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 5, 5.5 + flick * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8f8ff';
  ctx.beginPath();
  ctx.ellipse(cx + e.face, cy + 0.5, 3, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#183048';
  ctx.fillRect(cx - 2 + e.face, cy - 1, 1, 2);
  ctx.fillRect(cx + 1 + e.face, cy - 1, 1, 2);
}

/** A mon coin, turning: the items' coin, and what a tanuki sits as. */
function drawCoinAt(ctx: CanvasRenderingContext2D, x: number, y: number, squash: number): void {
  ctx.fillStyle = '#7a5a10';
  ctx.fillRect(x - 4 * squash - 1, y - 5, 8 * squash + 2, 10);
  ctx.fillStyle = '#ffd34a';
  ctx.fillRect(x - 4 * squash, y - 4, 8 * squash, 8);
  ctx.fillStyle = '#fff2a0';
  ctx.fillRect(x - 4 * squash, y - 4, Math.max(1, 2 * squash), 3);
  if (squash > 0.4) {
    ctx.fillStyle = '#5a3a08';
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }
}

/** A little green leaf (what a tanuki changes with), at (x, y), turned `a`. */
function drawLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, size = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.scale(size, size);
  ctx.fillStyle = '#2e6a2a';
  ctx.beginPath();
  ctx.ellipse(0, 0, 4, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6ab04a';
  ctx.fillRect(-3, -0.5, 6, 1);
  ctx.fillStyle = '#4a2a14';
  ctx.fillRect(3, -0.5, 2, 1);
  ctx.restore();
}

const TANUKI_FUR = '#8a6438';
const TANUKI_DARK = '#3a2614';
const TANUKI_CREAM = '#ecd6a8';

/** A tanuki, facing right from its box's top-left: sitting as a coin (with
 *  the odd leaf on top giving it away), springing out of it in a scatter of
 *  leaves, then running. */
function drawTanuki(ctx: CanvasRenderingContext2D, e: LrEnemy, s: LrState, bx: number, by: number): void {
  const box = enemyBox('tanuki');
  const W = box.w / SUB;
  const H = box.h / SUB;
  if (e.wet) {
    const x = bx + W / 2;
    const y = by + H / 2 + Math.sin(s.frame / 12 + e.x) * 1.5;
    drawCoinAt(ctx, x, y, Math.abs(Math.cos(s.frame / 14 + e.x / 50)));
    // Every so often a leaf shows on top: the disguise isn't perfect.
    if ((s.frame + (e.x >> 6)) % 150 < 14) drawLeaf(ctx, x, y - 7, -0.4);
    return;
  }
  if (e.t < 20) {
    // Leaves scattering where the coin was.
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 + 0.3;
      drawLeaf(ctx, bx + W / 2 + Math.cos(a) * e.t * 0.9, by + H / 2 + Math.sin(a) * e.t * 0.6 + e.t * 0.2, a + e.t * 0.2, 0.8);
    }
  }
  const run = e.vx !== 0 && e.ground ? (e.t >> 2) & 1 : 0;
  ctx.save();
  ctx.translate(bx + W / 2, by + H);
  ctx.scale(e.face, 1);
  // Tail, behind: bushy, ringed.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(-6, -6, 4, 4.5, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_FUR;
  ctx.beginPath();
  ctx.ellipse(-6, -6, 3, 3.5, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_DARK;
  ctx.fillRect(-9, -7, 3, 1);
  ctx.fillRect(-8, -4, 3, 1);
  // Legs.
  ctx.fillStyle = TANUKI_DARK;
  ctx.fillRect(-4 + run, -3, 3, 3);
  ctx.fillRect(2 - run, -3, 3, 3);
  // Body.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(0, -6, 6.5, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_FUR;
  ctx.beginPath();
  ctx.ellipse(0, -6, 5.5, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_CREAM;
  ctx.beginPath();
  ctx.ellipse(1.5, -5, 3, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Head, ears, the dark mask over its eyes, a nose.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(4, -11, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(0, -16, 2, 2);
  ctx.fillRect(5, -16, 2, 2);
  ctx.fillStyle = TANUKI_FUR;
  ctx.beginPath();
  ctx.arc(4, -11, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_CREAM;
  ctx.fillRect(4, -10, 4, 3);
  ctx.fillStyle = TANUKI_DARK;
  ctx.fillRect(1, -13, 7, 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(5, -13, 1, 1);
  ctx.fillStyle = INK;
  ctx.fillRect(8, -10, 1, 1);
  ctx.restore();
}

/** The Old Tanuki: a tanuki as tall as a gatepost, in a straw hat, with a
 *  belly it drums. Facing right from its box's bottom middle. */
function drawOldTanuki(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number): void {
  if (b.stage === 'wait' || b.stage === 'done') return;
  const fight = b.stage === 'fight';
  if (fight && b.move === 'kettle') {
    drawKettles(ctx, b, s, cam);
    return;
  }
  const { w: bw, h: bh } = bossBox('tanuki');
  const W = bw / SUB;
  const H = bh / SUB;
  const bx = Math.round(b.x / SUB) - cam;
  const by = Math.round(b.y / SUB);
  const cx = bx + W / 2;
  const foot = by + H;
  if (b.stage === 'dying') {
    drawTanukiGone(ctx, b, s, cam, cx, foot);
    return;
  }
  const ground = (LR_ROWS - 2) * LR_TILE;
  const crouch = fight && b.move === 'hop' && foot >= ground && b.t > 0 && b.t < 10;
  const air = foot < ground - 1;
  const dazed = fight && b.move === 'dazed';
  const beat = fight && b.move === 'drum' ? drumBeat(b.t) : -1;
  if (b.stage === 'enter') {
    // Leaves falling with it out of the bamboo.
    for (let i = 0; i < 6; i++) {
      const lx = cx - 30 + i * 12 + Math.sin(s.frame / 9 + i) * 4;
      const ly = ((s.frame * 1.5 + i * 31) % 150) + Math.max(0, by - 60);
      drawLeaf(ctx, lx, ly, s.frame / 10 + i, 1);
    }
  }
  // Its shadow where it will come down, growing as it falls.
  const land = tanukiLanding(s);
  if (land !== null) {
    const k = Math.max(0.35, 1 - (ground - foot) / 110);
    const lx = Math.round(land / SUB) - cam;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.ellipse(lx, ground - 1, 20 * k, 3.5 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,236,190,${0.25 + 0.35 * k})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(lx, ground - 1, 22 * k, 4.5 * k, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(cx + (dazed ? Math.sin(s.frame / 8) * 1.5 : 0), foot);
  ctx.scale(b.face * (crouch ? 1.1 : air ? 0.94 : 1), crouch ? 0.88 : air ? 1.06 : 1);
  // The tail, behind it.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(-17, -13, 8, 11, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_FUR;
  ctx.beginPath();
  ctx.ellipse(-17, -13, 7, 10, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_DARK;
  for (const [x, y] of [[-21, -18], [-19, -12], [-16, -6]] as const) ctx.fillRect(x, y, 6, 2);
  // Feet.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(-8, -2, 7, 3.5, 0, 0, Math.PI * 2);
  ctx.ellipse(10, -2, 7, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_DARK;
  ctx.beginPath();
  ctx.ellipse(-8, -2.5, 6, 2.5, 0, 0, Math.PI * 2);
  ctx.ellipse(10, -2.5, 6, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // The body, and the great belly it drums (it ripples on a beat).
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(1, -17, 17, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_FUR;
  ctx.beginPath();
  ctx.ellipse(1, -17, 16, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  const ripple = beat >= 0 && beat < 6 ? 1.5 - beat * 0.25 : 0;
  ctx.fillStyle = '#c8a878';
  ctx.beginPath();
  ctx.ellipse(3, -15, 11 + ripple, 11 + ripple * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_CREAM;
  ctx.beginPath();
  ctx.ellipse(3, -15.5, 10 + ripple, 10 + ripple * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillRect(-2, -22, 4, 2);
  // Arms: up for the next beat, down on the belly on it; up in the air.
  const armUp = beat > 6 || (b.move === 'drum' && beat < 0) || air;
  const arm = (x: number, y: number, a: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = TANUKI_FUR;
    ctx.beginPath();
    ctx.ellipse(0, 0, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // The paw at its end.
    ctx.fillStyle = TANUKI_DARK;
    ctx.beginPath();
    ctx.arc(5, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  if (armUp) {
    arm(-13, -30, -1.9);
    arm(17, -30, -1.25);
  } else {
    arm(-12, -18, 0.25);
    arm(18, -18, Math.PI - 0.25);
  }
  if (beat >= 0 && beat < 8) {
    // DON: lines off the belly.
    ctx.strokeStyle = 'rgba(255,240,200,0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const dir of [-1, 1]) {
      ctx.moveTo(3 + dir * 15, -16);
      ctx.lineTo(3 + dir * (19 + beat), -18 - beat * 0.5);
      ctx.moveTo(3 + dir * 15, -12);
      ctx.lineTo(3 + dir * (19 + beat), -10 + beat * 0.5);
    }
    ctx.stroke();
  }
  // The head.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(5, -36, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_FUR;
  ctx.beginPath();
  ctx.arc(5, -36, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TANUKI_CREAM;
  ctx.beginPath();
  ctx.ellipse(9, -31, 6, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  // The mask over its eyes, and the eyes: crossed when dazed, shut on a hit.
  ctx.fillStyle = TANUKI_DARK;
  ctx.beginPath();
  ctx.ellipse(6, -38, 9, 3.5, -0.1, 0, Math.PI * 2);
  ctx.fill();
  if (dazed) {
    ctx.strokeStyle = '#fff4e0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const ex of [2, 10]) {
      ctx.moveTo(ex - 2, -40);
      ctx.lineTo(ex + 2, -36);
      ctx.moveTo(ex + 2, -40);
      ctx.lineTo(ex - 2, -36);
    }
    ctx.stroke();
  } else if (b.hurt > 0) {
    ctx.fillStyle = '#fff4e0';
    ctx.fillRect(0, -38, 4, 1);
    ctx.fillRect(8, -38, 4, 1);
  } else {
    ctx.fillStyle = '#fff4e0';
    ctx.fillRect(1, -40, 3, 3);
    ctx.fillRect(9, -40, 3, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(2, -39, 2, 2);
    ctx.fillRect(10, -39, 2, 2);
  }
  ctx.fillStyle = INK;
  ctx.fillRect(13, -33, 3, 2);
  ctx.fillRect(8, -29, 5, 1);
  // The straw hat, tied under its chin.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-11, -43);
  ctx.lineTo(6, -55);
  ctx.lineTo(22, -43);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#c8a050';
  ctx.beginPath();
  ctx.moveTo(-9, -44);
  ctx.lineTo(6, -54);
  ctx.lineTo(20, -44);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#9a7432';
  for (let i = 0; i < 3; i++) ctx.fillRect(-4 + i * 7, -46 + (i === 1 ? -2 : 0), 1, 3);
  if (b.hurt > 0 && (s.frame >> 1) & 1) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.ellipse(1, -22, 19, 22, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (dazed) {
    // Stars round its hat.
    ctx.fillStyle = '#fff6c8';
    for (let i = 0; i < 3; i++) {
      const a = s.frame / 9 + (i * Math.PI * 2) / 3;
      ctx.fillRect(cx + b.face * 5 + Math.cos(a) * 14 - 1, foot - 56 + Math.sin(a) * 3, 3, 3);
    }
  }
}

/** Frames since the drum's last beat (DRUM_BEATS), or -1 before the first. */
function drumBeat(t: number): number {
  let since = -1;
  for (const beat of [110, 80, 50]) if (t <= beat) since = beat - t;
  return since;
}

/** Beaten: it sits a moment, then goes up in smoke, and what is left is a
 *  little tanuki with a leaf, running off; its hat stays on the ground. */
function drawTanukiGone(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number, cx: number, foot: number): void {
  const k = BOSS_DYING_FRAMES - b.t;
  if (k < 50) {
    ctx.save();
    ctx.globalAlpha = k < 40 ? 1 : 1 - (k - 40) / 10;
    // The big one, swaying, eyes crossed: drawn as it was, dazed.
    drawOldTanuki(ctx, { ...b, stage: 'fight', move: 'dazed', hurt: 0 }, s, cam);
    ctx.restore();
  }
  if (k >= 36 && k < 70) {
    const p = (k - 36) / 34;
    ctx.fillStyle = `rgba(240,236,255,${0.85 * (1 - p)})`;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * (6 + p * 26), foot - 22 + Math.sin(a) * (5 + p * 18), 6 + p * 8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (k >= 50) {
    // The hat where it sat.
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(cx - 14, foot);
    ctx.lineTo(cx + 2, foot - 10);
    ctx.lineTo(cx + 18, foot);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c8a050';
    ctx.beginPath();
    ctx.moveTo(cx - 12, foot - 1);
    ctx.lineTo(cx + 2, foot - 9);
    ctx.lineTo(cx + 16, foot - 1);
    ctx.closePath();
    ctx.fill();
    // The little one runs off with its leaf.
    const run = (k - 56) * 2.4;
    if (k >= 56) {
      const little: LrEnemy = {
        kind: 'tanuki', x: 0, y: 0, vx: 1, vy: 0, face: 1, hp: 1, stun: 0, dying: 0, t: 40 + k, homeY: 0,
        ground: true, wet: false, gone: false,
      };
      drawTanuki(ctx, little, s, cx + 4 + run, foot - enemyBox('tanuki').h / SUB);
      drawLeaf(ctx, cx + 15 + run, foot - 18, -0.5 + Math.sin(k / 4) * 0.3, 1.1);
    }
  }
}

/** The teakettles while the Old Tanuki hides as one: iron, a lid, a
 *  handle; the real one now and then shows a bit of tail. A puff of smoke
 *  as it changes. */
function drawKettles(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number): void {
  const { w, h } = kettleBox();
  const W = w / SUB;
  const H = h / SUB;
  const into = KETTLE_FRAMES - b.t;
  const tell = into > KETTLE_SLIDE && (into % 70) < 9;
  for (const k of kettlesOf(s)) {
    const x = Math.round(k.x / SUB) - cam;
    const y = Math.round(k.y / SUB);
    const cx = x + W / 2;
    if (k.real && tell) {
      // A striped tail, out at the back for a moment.
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(x - 1, y + H - 5, 5, 3.5, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = TANUKI_FUR;
      ctx.beginPath();
      ctx.ellipse(x - 1, y + H - 5, 4, 2.5, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = TANUKI_DARK;
      ctx.fillRect(x - 4, y + H - 6, 2, 2);
    }
    // The handle.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, y + 6, 7, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.strokeStyle = '#8a8a9c';
    ctx.lineWidth = 1;
    ctx.stroke();
    // The spout.
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(x + W - 4, y + 9);
    ctx.lineTo(x + W + 4, y + 4);
    ctx.lineTo(x + W + 5, y + 7);
    ctx.lineTo(x + W - 3, y + 13);
    ctx.fill();
    // The pot: iron, with rows of little bumps.
    ctx.beginPath();
    ctx.ellipse(cx, y + 11, W / 2, H / 2 - 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#56566a';
    ctx.beginPath();
    ctx.ellipse(cx, y + 11, W / 2 - 1, H / 2 - 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6e6e84';
    ctx.beginPath();
    ctx.ellipse(cx - 3, y + 9, 4, 2, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2e2e3a';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) ctx.fillRect(cx - 7 + c * 3 + (r & 1), y + 8 + r * 3, 1, 1);
    }
    ctx.fillStyle = '#7a7a8c';
    ctx.fillRect(cx - 6, y + 7, 3, 1);
    // The lid and its knob.
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 5, y + 2, 10, 3);
    ctx.fillRect(cx - 1, y, 2, 2);
    ctx.fillStyle = '#5a5a6a';
    ctx.fillRect(cx - 4, y + 3, 8, 1);
  }
  if (into < 14) {
    const p = into / 14;
    const mid = Math.round(b.x / SUB) - cam + bossBox('tanuki').w / SUB / 2;
    ctx.fillStyle = `rgba(240,236,255,${0.85 * (1 - p)})`;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      ctx.beginPath();
      ctx.arc(mid + Math.cos(a) * (8 + p * 30), 150 + Math.sin(a) * (6 + p * 10), 6 + p * 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** A light in the dark, in game pixels on the screen: its middle and reach. */
export interface LrLight {
  x: number;
  y: number;
  r: number;
}

/** How far a player's paper lantern lights, a stone lantern's, a
 *  knocked-out player's spirit's, a wisp's. */
export const PLAYER_LIGHT = 56;
export const LAMP_LIGHT = 72;
export const SPIRIT_LIGHT = 18;
const WISP_LIGHT = 22;
const WAVE_LIGHT = 14;

/** What lights a dark stage's picture: each player's lantern (a knocked-out
 *  player's spirit, dimly), the stone lanterns lit, the wisps, the shock
 *  waves rolling along the ground, and the gate once it opens. Pure, for
 *  the tests. */
export function lightsOf(s: LrState, cam: number): LrLight[] {
  const lv = levelOf(s);
  const ground = (LR_ROWS - 2) * LR_TILE;
  const out: LrLight[] = [];
  for (const p of s.players) {
    if (!p.on) continue;
    // A knocked-out player's spirit lights dimly, where it has floated up to.
    const y = Math.round(p.y / SUB) + 11 - (p.ko > 0 ? spiritRise(p.ko) : 0);
    out.push({ x: Math.round(p.x / SUB) - cam + 5, y, r: p.ko > 0 ? SPIRIT_LIGHT : PLAYER_LIGHT });
  }
  lv.lamps.forEach((x, i) => {
    if (s.lit & (1 << i)) out.push({ x: x - cam, y: ground - 24, r: LAMP_LIGHT });
  });
  for (const e of s.enemies) {
    if (e.kind !== 'wisp' || e.gone) continue;
    const box = enemyBox('wisp');
    const fade = e.dying > 0 ? e.dying / DYING_FRAMES : 1;
    out.push({ x: Math.round((e.x + box.w / 2) / SUB) - cam, y: Math.round((e.y + box.h / 2) / SUB), r: Math.round(WISP_LIGHT * fade) });
  }
  for (const sh of s.shots) {
    if (sh.kind !== 'wave') continue;
    const box = shotBox('wave');
    out.push({ x: Math.round((sh.x + box.w / 2) / SUB) - cam, y: Math.round(sh.y / SUB) + 4, r: WAVE_LIGHT });
  }
  if (s.boss.stage === 'done') {
    const open = 1 - s.boss.t / GATE_OPEN_FRAMES;
    out.push({ x: lv.gateCol * LR_TILE - cam + 8, y: ground - 36, r: Math.round(64 * open) });
  }
  return out.filter((l) => l.r > 0 && l.x + l.r > 0 && l.x - l.r < LR_VIEW_W);
}

/** How dark it is, 0 to 1: deep under the bamboo, and less so as the
 *  picture opens onto the moonlit clearing at the end. */
export function darknessOf(s: LrState): number {
  const lv = levelOf(s);
  if (!lv.dark) return 0;
  const open = Math.max(0, Math.min(1, (s.cam - (lv.arenaCam - LR_VIEW_W)) / LR_VIEW_W));
  return 0.9 - 0.38 * open;
}

/** The rings of a light, from its edge in: how far out, how much light. */
const LIGHT_RINGS: readonly (readonly [number, number])[] = [[1, 0.35], [0.75, 0.6], [0.5, 1]];

let darkLayer: [HTMLCanvasElement, CanvasRenderingContext2D] | null = null;

/** The dark over everything on the stage but the panel and the cards, with
 *  holes where the lights are: stepped rings, an old console's way. */
function drawDarkness(ctx: CanvasRenderingContext2D, s: LrState, cam: number): void {
  const dark = darknessOf(s);
  if (dark <= 0) return;
  if (!darkLayer) darkLayer = canvas(LR_VIEW_W, LR_VIEW_H);
  const [layer, g] = darkLayer;
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.clearRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  g.fillStyle = `rgba(3,5,14,${dark})`;
  g.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  // The moon shows through, between the stalks (it's on the sky, which doesn't scroll).
  g.globalAlpha = 0.85;
  g.beginPath();
  g.arc(150, 58, 15, 0, Math.PI * 2);
  g.fill();
  for (const [i, l] of lightsOf(s, cam).entries()) {
    const r = l.r * (1 + Math.sin(s.frame / 7 + i * 1.7) * 0.025);
    for (const [k, a] of LIGHT_RINGS) {
      g.globalAlpha = a;
      g.beginPath();
      g.arc(l.x, l.y, r * k, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  ctx.drawImage(layer, 0, 0);
}

/** A player's paper lantern on a dark stage, hanging from their back hand. */
function drawCarriedLantern(ctx: CanvasRenderingContext2D, p: LrPlayer, sx: number, sy: number, t: number): void {
  const f = p.face;
  const hand = { x: sx + (f > 0 ? 3 : 12), y: sy + 13 };
  const sway = p.vx !== 0 && p.ground ? Math.sin(t / 5) * 1.5 : 0;
  const lx = hand.x - f * 3 + sway;
  const ly = hand.y + 3;
  const glow = ctx.createRadialGradient(lx, ly + 3, 1, lx, ly + 3, 14);
  glow.addColorStop(0, 'rgba(255,200,110,0.55)');
  glow.addColorStop(1, 'rgba(255,200,110,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(lx - 14, ly - 11, 28, 28);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(hand.x, hand.y);
  ctx.lineTo(lx, ly);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.fillRect(lx - 3, ly, 6, 8);
  ctx.fillStyle = '#ffd890';
  ctx.fillRect(lx - 2, ly + 1, 4, 6);
  ctx.fillStyle = '#ff9a3a';
  ctx.fillRect(lx - 2, ly + 3, 4, 1);
  ctx.fillRect(lx - 2, ly + 5, 4, 1);
  ctx.fillStyle = '#fff4d0';
  ctx.fillRect(lx - 1, ly + 1, 1, 2);
}

/** Bamboo leaves drifting down through the grove (only the light shows them). */
function drawFallingLeaves(ctx: CanvasRenderingContext2D, cam: number, t: number): void {
  for (let i = 0; i < 14; i++) {
    const speed = 0.3 + hash(i + 901) * 0.3;
    const x = ((hash(i + 911) * 700 - cam * 0.9 + Math.sin(t / 40 + i) * 12) % 560 + 560) % 560 - 24;
    const y = ((t * speed + hash(i + 921) * 200) % 200) - 8;
    drawLeaf(ctx, x, y, Math.sin(t / 25 + i) * 0.9, 0.8);
  }
}

// ── Towns ────────────────────────────────────────────────────────────────────

function buildTownBackdrop(): Backdrop {
  // A warm summer night: deep blue going green at the hills, stars, a thin moon.
  const [sky, s] = canvas(LR_VIEW_W, LR_VIEW_H);
  const grad = s.createLinearGradient(0, 0, 0, LR_VIEW_H);
  grad.addColorStop(0, '#070a24');
  grad.addColorStop(0.5, '#132a4a');
  grad.addColorStop(0.8, '#1f4a52');
  grad.addColorStop(1, '#3a6a56');
  s.fillStyle = grad;
  s.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  for (let i = 0; i < 110; i++) {
    const x = Math.floor(hash(i * 3 + 501) * LR_VIEW_W);
    const y = Math.floor(hash(i * 3 + 502) * LR_VIEW_H * 0.6);
    s.fillStyle = hash(i * 3 + 503) > 0.85 ? '#fff6d8' : 'rgba(220,240,255,0.5)';
    s.fillRect(x, y, 1, 1);
  }
  // The thin moon, cut by the sky's own colour.
  s.fillStyle = 'rgba(255,240,200,0.18)';
  s.beginPath();
  s.arc(96, 38, 22, 0, Math.PI * 2);
  s.fill();
  s.fillStyle = '#fff0c8';
  s.beginPath();
  s.arc(96, 38, 11, 0, Math.PI * 2);
  s.fill();
  s.fillStyle = '#0d1636';
  s.beginPath();
  s.arc(101, 35, 10, 0, Math.PI * 2);
  s.fill();

  // Rolling hills with terraced fields, a farmhouse light here and there.
  const [hills, h] = canvas(LR_VIEW_W, LR_VIEW_H);
  const range = (base: number, amp: number, colour: string, k: number) => {
    h.fillStyle = colour;
    h.beginPath();
    h.moveTo(0, LR_VIEW_H);
    for (let x = 0; x <= LR_VIEW_W; x += 8) {
      h.lineTo(x, base - amp * Math.sin((x / LR_VIEW_W) * Math.PI * 2 * (2 + k) + k)
        - (amp / 3) * Math.sin((x / LR_VIEW_W) * Math.PI * 2 * (6 + k)));
    }
    h.lineTo(LR_VIEW_W, LR_VIEW_H);
    h.fill();
  };
  range(112, 16, '#16323a', 0);
  range(128, 10, '#1a3c34', 1);
  h.fillStyle = 'rgba(120,180,120,0.12)';
  for (let y = 122; y < 150; y += 5) h.fillRect(0, y, LR_VIEW_W, 1);
  for (let i = 0; i < 9; i++) {
    h.fillStyle = '#ffc870';
    h.fillRect(Math.floor(hash(i + 611) * LR_VIEW_W), 120 + Math.floor(hash(i + 612) * 20), 2, 1);
  }

  // The town's back street: low houses with lit windows, strings of little
  // lanterns between them. Repeating.
  const [near, t] = canvas(LR_VIEW_W, LR_VIEW_H);
  const base = 160;
  let x = 0;
  let n = 0;
  while (x < LR_VIEW_W) {
    const w = 44 + Math.floor(hash(n * 7 + 711) * 30);
    const hgt = 22 + Math.floor(hash(n * 7 + 712) * 16);
    const top = base - hgt;
    t.fillStyle = '#1c2a3a';
    t.fillRect(x, top, w, hgt);
    t.fillStyle = '#121c2a';
    t.beginPath();
    t.moveTo(x - 6, top + 2);
    t.lineTo(x + 4, top - 9);
    t.lineTo(x + w - 4, top - 9);
    t.lineTo(x + w + 6, top + 2);
    t.fill();
    for (let wx = x + 5; wx + 8 < x + w - 4; wx += 12) {
      const lit = hash(n * 31 + wx + 7) > 0.25;
      t.fillStyle = lit ? '#ffc870' : '#2a3a4a';
      t.fillRect(wx, top + 7, 7, 8);
      t.fillStyle = lit ? '#d8963a' : '#1c2a3a';
      t.fillRect(wx + 3, top + 7, 1, 8);
    }
    // Little lanterns strung to the next roof.
    t.strokeStyle = 'rgba(40,30,30,0.9)';
    t.beginPath();
    t.moveTo(x + w, top - 4);
    t.quadraticCurveTo(x + w + 5, top + 4, x + w + 10, top - 2);
    t.stroke();
    for (let k = 0; k < 3; k++) {
      t.fillStyle = k === 1 ? '#ff7a4a' : '#ffb04a';
      t.fillRect(x + w + 2 + k * 3, top - 1 + (k === 1 ? 2 : 0), 2, 3);
    }
    x += w + 10;
    n++;
  }
  t.fillStyle = '#1c2a3a';
  t.fillRect(0, base, LR_VIEW_W, LR_VIEW_H - base);
  return { sky, hills, near };
}

/** What the townsfolk say to a player who comes near, in the order they
 *  stand along the street (the map's n's, then the Outfitter's K). */
const TOWN_LINES: Readonly<Record<string, readonly string[]>> = {
  'post-town': [
    'WELCOME TO FIREFLY POST TOWN!',
    'PRESS UP AT A STALL TO USE IT.',
    'COINS FILL YOUR PURSE, TOO.',
    'THE OUTFITTER! LOOK SHARP.',
    'KAPPA AHEAD! KEEP TO THE BOAT.',
    'DARUMA DASH! UP AT THE POST.',
  ],
  'hot-spring': [
    'WELCOME TO HOT SPRING VILLAGE!',
    'A SOAK IN THE SPRING HEALS!',
    'CAPE ON? HOLD JUMP TO GLIDE.',
    'A POUCH? UP+STAFF THROWS STARS',
    'THE PASS IS COLD AND WINDY.',
    'FROZEN FRIEND? SMASH THE ICE!',
  ],
};
/** What the goldfish keeper says. */
const FISH_LINE = 'GOLDFISH! UP FOR A SCOOP.';
/** What each town's shopkeeper says, and the board over their shop. */
const KEEPER_LINE: Readonly<Record<string, string>> = {
  'post-town': 'GEAR YOU CAN SEE ON YOU!',
  'hot-spring': 'RARE THINGS FOR THE PASS!',
};
const SHOP_SIGN: Readonly<Record<string, string>> = { 'post-town': 'OUTFITTER', 'hot-spring': 'CURIOS' };
/** Where a town's far gate says the road goes on to. */
const GATE_BOARD: Readonly<Record<string, string>> = { 'post-town': 'RIVER', 'hot-spring': 'PASS' };

/** Townsfolk looks, by their place along the street. */
const FOLK: readonly { robe: string; dark: string; sash: string; hair: string; hat?: 'straw' | 'band'; small?: boolean }[] = [
  { robe: '#2c4a8a', dark: '#1c2f5c', sash: '#e8d8b0', hair: '#1a1418' },
  { robe: '#7a7a86', dark: '#55555e', sash: '#3a3a42', hair: '#e8e8f0' },
  { robe: '#8a3a6a', dark: '#5c2246', sash: '#e0342a', hair: '#1a1418' },
  { robe: '#a8743c', dark: '#74501e', sash: '#3a2a1e', hair: '#2a1e18', hat: 'straw' },
  { robe: '#e0663a', dark: '#a8441e', sash: '#ffd36a', hair: '#1a1418', small: true },
  { robe: '#2e8a5a', dark: '#1c5c3a', sash: '#fff4e0', hair: '#1a1418', hat: 'band' },
];
const KEEPER = { robe: '#26304a', dark: '#161c2e', sash: '#f4ead2', hair: '#1a1418', hat: 'band' as const };

/** A townsperson standing with their feet on `groundY`, facing `face`. */
function drawFolk(ctx: CanvasRenderingContext2D, x: number, groundY: number, look: typeof FOLK[number], face: 1 | -1, bob: number): void {
  const k = look.small ? 0.8 : 1;
  const top = groundY - Math.round(22 * k) - bob;
  const cx = x + 8;
  // The robe: wider at the hem.
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 6, top + 9, 12, groundY - top - 10);
  ctx.fillRect(cx - 7, groundY - 5, 14, 4);
  ctx.fillStyle = look.robe;
  ctx.fillRect(cx - 5, top + 10, 10, groundY - top - 12);
  ctx.fillRect(cx - 6, groundY - 5, 12, 3);
  ctx.fillStyle = look.dark;
  ctx.fillRect(cx - 5, top + 10, 2, groundY - top - 12);
  // The collar and the sash.
  ctx.fillStyle = '#f4ead2';
  ctx.fillRect(cx - 1 + face, top + 10, 2, 3);
  ctx.fillStyle = look.sash;
  ctx.fillRect(cx - 5, top + 15, 10, 2);
  // Feet.
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 4, groundY - 2, 3, 2);
  ctx.fillRect(cx + 1, groundY - 2, 3, 2);
  // The head, the hair, and an eye on the side they face.
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 4, top, 8, 10);
  ctx.fillStyle = '#f7cfa6';
  ctx.fillRect(cx - 3, top + 2, 6, 7);
  ctx.fillStyle = look.hair;
  ctx.fillRect(cx - 3, top + 1, 6, 2);
  ctx.fillRect(cx - 3 - face, top + 2, 2, 4);
  if (look.hair === '#1a1418' && !look.hat) ctx.fillRect(cx - 2 - face * 3, top - 1, 3, 2); // a bun
  ctx.fillStyle = INK;
  ctx.fillRect(cx + face * 2 - (face > 0 ? 0 : 1), top + 4, 1, 2);
  if (look.hat === 'straw') {
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 8, top + 1, 16, 2);
    ctx.fillRect(cx - 4, top - 3, 8, 4);
    ctx.fillStyle = '#e0c070';
    ctx.fillRect(cx - 7, top + 1, 14, 1);
    ctx.fillRect(cx - 3, top - 2, 6, 3);
  } else if (look.hat === 'band') {
    ctx.fillStyle = '#fff4e0';
    ctx.fillRect(cx - 4, top + 2, 8, 1);
  }
}

/** A speech bubble over (x, y), its tail pointing down there. */
/** A box on the screen, game pixels. */
interface Box { x: number; y: number; w: number; h: number }

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A speech bubble with its tail at x, y; not drawn where it would cover
 *  one of `clear` (the players' notes). */
function drawSpeech(ctx: CanvasRenderingContext2D, line: string, x: number, y: number, clear: readonly Box[] = []): void {
  ctx.font = `bold 7px ${FONT}`;
  const w = Math.ceil(ctx.measureText(line).width) + 8;
  const left = Math.max(2, Math.min(LR_VIEW_W - w - 2, Math.round(x - w / 2)));
  const box = { x: left - 1, y: y - 13, w: w + 2, h: 15 };
  if (clear.some((b) => overlaps(box, b))) return;
  ctx.fillStyle = INK;
  ctx.fillRect(left - 1, y - 13, w + 2, 12);
  ctx.fillRect(x - 2, y - 2, 4, 3);
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(left, y - 12, w, 10);
  ctx.fillRect(x - 1, y - 2, 2, 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.fillText(line, left + 4, y - 4);
}

/** The house under a run of roof (a one-way ledge you can stand on): plaster
 *  and timber, lit paper windows; the tea house's curtain and bench, a
 *  shop's signboard (`sign`), the inn's curtain by the hot spring. */
function drawTownHouse(
  ctx: CanvasRenderingContext2D, x0: number, x1: number, roofRow: number, kind: 'tea' | 'shop' | 'inn' | 'house', sign = '',
): void {
  const top = (roofRow + 1) * LR_TILE;
  const ground = (LR_ROWS - 2) * LR_TILE;
  ctx.fillStyle = INK;
  ctx.fillRect(x0 + 2, top, x1 - x0 - 4, ground - top);
  ctx.fillStyle = '#e8dcc0';
  ctx.fillRect(x0 + 3, top, x1 - x0 - 6, ground - top);
  ctx.fillStyle = '#4a3424';
  for (let x = x0 + 3; x < x1 - 3; x += 24) ctx.fillRect(x, top, 2, ground - top);
  ctx.fillRect(x0 + 3, top, x1 - x0 - 6, 2);
  // Lit paper windows high up.
  for (let x = x0 + 9; x + 10 < x1 - 4; x += 24) {
    ctx.fillStyle = '#ffd890';
    ctx.fillRect(x, top + 4, 10, 7);
    ctx.fillStyle = '#c8964a';
    ctx.fillRect(x + 4, top + 4, 1, 7);
    ctx.fillRect(x, top + 7, 10, 1);
  }
  if (kind === 'tea') {
    // A blue curtain over the door with a dango on it, a red bench, a parasol.
    const door = Math.round((x0 + x1) / 2) - 12;
    ctx.fillStyle = '#3a2a1e';
    ctx.fillRect(door, top + 12, 24, ground - top - 12);
    ctx.fillStyle = '#ffcf80';
    ctx.fillRect(door + 2, top + 18, 20, ground - top - 18);
    ctx.fillStyle = '#2c4a8a';
    ctx.fillRect(door - 2, top + 12, 28, 9);
    ctx.fillStyle = '#1c2f5c';
    ctx.fillRect(door + 8, top + 12, 1, 9);
    ctx.fillRect(door + 17, top + 12, 1, 9);
    ctx.fillStyle = '#fff4e0';
    for (const [dx, c] of [[3, '#ffb0c0'], [6, '#fff4e0'], [9, '#a8d878']] as const) {
      ctx.fillStyle = c;
      ctx.fillRect(door + 9 + dx - 3, top + 14, 2, 2);
    }
    ctx.fillStyle = INK;
    ctx.fillRect(door + 9, top + 15, 9, 1);
    const bench = x1 + 2;
    ctx.fillStyle = INK;
    ctx.fillRect(bench - 1, ground - 9, 26, 4);
    ctx.fillStyle = '#d23a2a';
    ctx.fillRect(bench, ground - 8, 24, 2);
    ctx.fillStyle = '#5a2a1a';
    ctx.fillRect(bench + 2, ground - 6, 2, 6);
    ctx.fillRect(bench + 20, ground - 6, 2, 6);
    // The parasol.
    ctx.fillStyle = '#5a2a1a';
    ctx.fillRect(bench + 26, ground - 40, 1, 40);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(bench + 8, ground - 34);
    ctx.lineTo(bench + 26, ground - 46);
    ctx.lineTo(bench + 44, ground - 34);
    ctx.fill();
    ctx.fillStyle = '#e0342a';
    ctx.beginPath();
    ctx.moveTo(bench + 10, ground - 35);
    ctx.lineTo(bench + 26, ground - 45);
    ctx.lineTo(bench + 42, ground - 35);
    ctx.fill();
  } else if (kind === 'shop') {
    // The Outfitter: its shop open to the street, racks inside, and its
    // signboard standing up on the roof.
    const mid = Math.round((x0 + x1) / 2);
    ctx.fillStyle = '#3a2a1e';
    ctx.fillRect(x0 + 6, top + 4, x1 - x0 - 12, ground - top - 4);
    for (let x = x0 + 10; x + 12 < x1 - 8; x += 18) {
      ctx.fillStyle = '#6a5a4a';
      ctx.fillRect(x, top + 16, 12, 1);
      ctx.fillStyle = hash(x) > 0.5 ? '#8a8a96' : '#7a5a3a';
      ctx.fillRect(x + 2, top + 17, 3, 5);
      ctx.fillStyle = hash(x + 1) > 0.5 ? '#2c4a8a' : '#a83a2a';
      ctx.fillRect(x + 7, top + 17, 3, 6);
    }
    const board = (roofRow * LR_TILE) - 15;
    ctx.fillStyle = INK;
    ctx.fillRect(mid - 30, board + 11, 2, 5);
    ctx.fillRect(mid + 28, board + 11, 2, 5);
    ctx.fillRect(mid - 36, board, 72, 12);
    ctx.fillStyle = '#c89a5a';
    ctx.fillRect(mid - 35, board + 1, 70, 10);
    ctx.font = `bold 8px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#2a1a10';
    ctx.fillText(sign, mid, board + 9);
  } else if (kind === 'inn') {
    drawInnCurtain(ctx, x0, x1, roofRow);
  }
}

/** The Outfitter's counter along its front, from `x0` to `x1` (px): the
 *  keeper stands behind it, the players in front. */
function drawCounter(ctx: CanvasRenderingContext2D, x0: number, x1: number): void {
  const ground = (LR_ROWS - 2) * LR_TILE;
  ctx.fillStyle = INK;
  ctx.fillRect(x0, ground - 12, x1 - x0, 12);
  ctx.fillStyle = '#8a6a4a';
  ctx.fillRect(x0 + 1, ground - 11, x1 - x0 - 2, 11);
  ctx.fillStyle = '#a8845a';
  ctx.fillRect(x0 + 1, ground - 11, x1 - x0 - 2, 2);
  ctx.fillStyle = '#6a4a30';
  for (let x = x0 + 12; x < x1 - 4; x += 16) ctx.fillRect(x, ground - 8, 1, 8);
}

/** The fortune stand: a little stall with a box of slips, and a tree hung
 *  with the bad ones, tied up and left behind. */
function drawFortuneStand(ctx: CanvasRenderingContext2D, cx: number, t: number): void {
  const ground = (LR_ROWS - 2) * LR_TILE;
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 18, ground - 36, 36, 4);
  ctx.fillStyle = '#7a3a24';
  ctx.fillRect(cx - 17, ground - 35, 34, 2);
  ctx.fillStyle = '#5a2a1a';
  ctx.fillRect(cx - 15, ground - 32, 2, 32);
  ctx.fillRect(cx + 13, ground - 32, 2, 32);
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 16, ground - 14, 32, 3);
  ctx.fillStyle = '#a8743c';
  ctx.fillRect(cx - 15, ground - 13, 30, 13);
  // The box of slips, a slip sticking out.
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 5, ground - 26, 10, 12);
  ctx.fillStyle = '#c8964a';
  ctx.fillRect(cx - 4, ground - 25, 8, 10);
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(cx - 1, ground - 30, 2, 5);
  // A red banner: one mon.
  ctx.fillStyle = '#e0342a';
  ctx.fillRect(cx + 7, ground - 31, 5, 14);
  ctx.fillStyle = '#ffd36a';
  ctx.fillRect(cx + 9, ground - 28, 1, 1);
  ctx.fillRect(cx + 8, ground - 26, 3, 1);
  // The tree, white slips tied to its branches, fluttering.
  const tx = cx + 34;
  ctx.fillStyle = '#3a2a1e';
  ctx.fillRect(tx, ground - 30, 3, 30);
  ctx.fillRect(tx - 8, ground - 24, 10, 2);
  ctx.fillRect(tx + 2, ground - 20, 10, 2);
  ctx.fillStyle = '#2e5a3a';
  for (const [dx, dy, r] of [[1, -34, 9], [-7, -28, 6], [9, -26, 6]] as const) {
    ctx.beginPath();
    ctx.arc(tx + dx, ground + dy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#fffaf0';
  for (let i = 0; i < 6; i++) {
    const flutter = ((t >> 4) + i) & 1;
    ctx.fillRect(tx - 9 + i * 4, ground - 24 + (i % 2) * 4 + flutter, 2, 3);
  }
}

/** An Outfitter's stand: its gear in a display box under the eaves, over
 *  the heads of whoever stands at it, and its price beside it. */
function drawGearStand(ctx: CanvasRenderingContext2D, cx: number, bit: number, t: number): void {
  const id = gearOfBit(bit);
  if (!id) return;
  const top = 8 * LR_TILE + 1;
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 9, top, 18, 14);
  ctx.fillStyle = '#c89a5a';
  ctx.fillRect(cx - 8, top + 1, 16, 12);
  ctx.fillStyle = '#2a1e16';
  ctx.fillRect(cx - 7, top + 2, 14, 10);
  drawGearIcon(ctx, id, cx, top + 7, t);
  // The price: a coin and the number.
  ctx.fillStyle = 'rgba(16,10,24,0.8)';
  ctx.fillRect(cx + 10, top + 2, 19, 10);
  coinIcon(ctx, cx + 11, top + 3);
  text(ctx, String(LR_GEAR[id].price), cx + 19, top + 10, 7, '#ffd36a');
}

/** A small mon: a round coin with a square hole. */
function coinIcon(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = '#7a5a10';
  ctx.fillRect(x, y + 1, 7, 5);
  ctx.fillRect(x + 1, y, 5, 7);
  ctx.fillStyle = '#ffd34a';
  ctx.fillRect(x + 1, y + 1, 5, 5);
  ctx.fillStyle = '#5a3a08';
  ctx.fillRect(x + 3, y + 3, 1, 1);
}

/** A piece of gear as the Outfitter shows it, centred on (cx, cy). */
function drawGearIcon(ctx: CanvasRenderingContext2D, id: LrGearId, cx: number, cy: number, t: number): void {
  const shine = ((t >> 3) & 15) === 0;
  if (id === 'helmet') {
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 5, cy - 2, 10, 6);
    ctx.fillRect(cx - 6, cy + 2, 12, 3);
    ctx.fillStyle = '#8a92a2';
    ctx.fillRect(cx - 4, cy - 1, 8, 4);
    ctx.fillRect(cx - 5, cy + 3, 10, 1);
    ctx.fillStyle = shine ? '#ffffff' : '#c8d0dc';
    ctx.fillRect(cx - 3, cy - 1, 2, 1);
    ctx.fillStyle = '#ffd36a';
    ctx.fillRect(cx - 1, cy - 5, 2, 4);
    ctx.fillRect(cx - 3, cy - 5, 6, 1);
  } else if (id === 'staff') {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy + 5);
    ctx.lineTo(cx + 5, cy - 4);
    ctx.stroke();
    ctx.strokeStyle = '#c08a4a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = shine ? '#ffffff' : '#a8b0bc';
    ctx.fillRect(cx + 3, cy - 6, 3, 3);
  } else if (id === 'sandals') {
    for (const dx of [-5, 1]) {
      ctx.fillStyle = INK;
      ctx.fillRect(cx + dx - 1, cy, 6, 4);
      ctx.fillStyle = '#7ac8f0';
      ctx.fillRect(cx + dx, cy + 1, 4, 2);
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(cx + dx + 1, cy - 1, 2, 2);
    }
    ctx.fillStyle = shine ? '#ffffff' : 'rgba(220,245,255,0.8)';
    ctx.fillRect(cx - 6, cy - 4, 4, 1);
    ctx.fillRect(cx - 4, cy - 2, 3, 1);
  } else if (id === 'cape') {
    // The flying-squirrel cape, spread as if gliding.
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 3);
    ctx.lineTo(cx + 7, cy - 3);
    ctx.lineTo(cx + 6, cy + 4);
    ctx.quadraticCurveTo(cx, cy + 1, cx - 6, cy + 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#9a7048';
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 2);
    ctx.lineTo(cx + 5, cy - 2);
    ctx.lineTo(cx + 5, cy + 2);
    ctx.quadraticCurveTo(cx, cy, cx - 5, cy + 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = shine ? '#ffffff' : '#d8b888';
    ctx.fillRect(cx - 5, cy - 2, 10, 1);
  } else if (id === 'pouch') {
    // A leather pouch, a shuriken out on top of it.
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 5, cy - 1, 10, 7);
    ctx.fillStyle = '#7a4a2a';
    ctx.fillRect(cx - 4, cy, 8, 5);
    ctx.fillStyle = '#a8703a';
    ctx.fillRect(cx - 4, cy, 8, 2);
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 1, cy - 6, 3, 5);
    ctx.fillRect(cx - 3, cy - 4, 7, 1);
    ctx.fillStyle = shine ? '#ffffff' : '#c8d0dc';
    ctx.fillRect(cx, cy - 6, 1, 4);
    ctx.fillRect(cx - 2, cy - 4, 5, 1);
  } else {
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 3, cy - 3, 7, 9);
    ctx.fillStyle = '#d23a2a';
    ctx.fillRect(cx - 2, cy - 2, 5, 7);
    ctx.fillStyle = '#ffd36a';
    ctx.fillRect(cx, cy - 5, 1, 3);
    ctx.fillRect(cx - 1, cy + 1, 3, 1);
    ctx.fillStyle = shine ? '#ffffff' : '#ff8a6a';
    ctx.fillRect(cx - 1, cy - 1, 1, 2);
  }
}

/** The Daruma Dash's start post, its banner flying while there's a race. */
function drawRacePost(ctx: CanvasRenderingContext2D, cx: number, racing: boolean, t: number): void {
  const ground = (LR_ROWS - 2) * LR_TILE;
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 2, ground - 40, 4, 40);
  ctx.fillStyle = '#8a6a4a';
  ctx.fillRect(cx - 1, ground - 39, 2, 39);
  const flap = racing ? ((t >> 3) & 1) : 0;
  ctx.fillStyle = INK;
  ctx.fillRect(cx + 1, ground - 40, 26, 12 + flap);
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(cx + 2, ground - 39, 24, 10 + flap);
  ctx.fillStyle = '#e0342a';
  ctx.fillRect(cx + 2, ground - 39, 4, 10 + flap);
  ctx.font = `bold 6px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.fillText('START', cx + 7, ground - 32);
  // A line across the street.
  ctx.fillStyle = 'rgba(255,250,240,0.6)';
  ctx.fillRect(cx - 8, ground + 1, 16, 2);
}

/** The daruma at the Dash's finish: its back to the racers while it chants,
 *  its face to them (eyes wide) while it watches. */
function drawDaruma(ctx: CanvasRenderingContext2D, cx: number, town: LrState['town'], t: number): void {
  const ground = (LR_ROWS - 2) * LR_TILE;
  const watching = town.watch && town.racing !== 0;
  // A wobble as it turns.
  const turning = town.racing !== 0 && town.watch && town.darT > DARUMA_WATCH - 6;
  const tilt = turning ? ((t >> 1) & 1 ? 1 : -1) : 0;
  const top = ground - 30;
  ctx.fillStyle = '#3a2a1e';
  ctx.fillRect(cx - 14, ground - 4, 28, 4);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(cx + tilt, top + 14, 13, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d82a22';
  ctx.beginPath();
  ctx.ellipse(cx + tilt, top + 14, 12, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  if (watching) {
    // Its face: white, two big eyes, bold brows, a gold beard pattern.
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.ellipse(cx + tilt, top + 11, 8, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 6 + tilt, top + 8, 4, 4);
    ctx.fillRect(cx + 2 + tilt, top + 8, 4, 4);
    ctx.fillRect(cx - 7 + tilt, top + 5, 5, 1);
    ctx.fillRect(cx + 2 + tilt, top + 5, 5, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 5 + tilt, top + 9, 1, 1);
    ctx.fillRect(cx + 3 + tilt, top + 9, 1, 1);
    ctx.fillStyle = '#ffd36a';
    ctx.fillRect(cx - 5 + tilt, top + 20, 10, 2);
    ctx.fillRect(cx - 3 + tilt, top + 23, 6, 1);
  } else {
    // Its back: gold sweeps.
    ctx.fillStyle = '#ffd36a';
    ctx.fillRect(cx - 4 + tilt, top + 6, 8, 2);
    ctx.fillRect(cx - 6 + tilt, top + 12, 12, 2);
    ctx.fillRect(cx - 3 + tilt, top + 18, 6, 2);
    ctx.fillStyle = '#ff6a5a';
    ctx.fillRect(cx - 8 + tilt, top + 4, 2, 6);
  }
  if (town.racing === 0) return;
  const wx = Math.max(48, Math.min(LR_VIEW_W - 48, cx));
  if (watching) {
    text(ctx, 'KORONDA!', wx, top - 8, 9, '#ff6a5a', 'center');
  } else {
    // The chant, a syllable at a time.
    const said = ['DA', 'DA RU', 'DA RU MA', 'DA RU MA SAN', 'DA RU MA SAN GA...'];
    const k = Math.min(said.length - 1, ((t >> 4) % (said.length + 2)));
    text(ctx, said[k]!, wx, top - 8, 7, '#fff4e0', 'center');
  }
}

/** The town's far gate: a wooden checkpoint gate, its doors open, the count
 *  over it once someone is there. */
function drawTownGate(ctx: CanvasRenderingContext2D, x: number, groundY: number, leave: number, t: number, to: string): void {
  const wood = '#4a3424';
  ctx.fillStyle = INK;
  ctx.fillRect(x - 28, groundY - 84, 8, 84);
  ctx.fillRect(x + 20, groundY - 84, 8, 84);
  ctx.fillStyle = wood;
  ctx.fillRect(x - 27, groundY - 83, 6, 83);
  ctx.fillRect(x + 21, groundY - 83, 6, 83);
  // The doors, swung open against the posts.
  ctx.fillStyle = '#6a4a30';
  ctx.fillRect(x - 21, groundY - 70, 5, 70);
  ctx.fillRect(x + 16, groundY - 70, 5, 70);
  ctx.fillStyle = '#3a2a1e';
  for (let y = groundY - 64; y < groundY; y += 12) {
    ctx.fillRect(x - 21, y, 5, 1);
    ctx.fillRect(x + 16, y, 5, 1);
  }
  // The little roof across the top.
  ctx.fillStyle = INK;
  ctx.fillRect(x - 36, groundY - 96, 72, 12);
  ctx.fillStyle = '#2e3a5e';
  ctx.fillRect(x - 35, groundY - 95, 70, 9);
  ctx.fillStyle = '#4a5a86';
  ctx.fillRect(x - 35, groundY - 95, 70, 2);
  ctx.fillStyle = wood;
  ctx.fillRect(x - 28, groundY - 84, 56, 5);
  // The board: where the road goes on.
  ctx.fillStyle = INK;
  ctx.fillRect(x - 15, groundY - 79, 30, 10);
  ctx.fillStyle = '#f4ead2';
  ctx.fillRect(x - 14, groundY - 78, 28, 8);
  ctx.font = `bold 5px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.fillText('ON TO THE', x, groundY - 74);
  ctx.fillText(to, x, groundY - 70);
  // Lanterns either side.
  for (const dx of [-32, 28]) {
    const glow = 0.5 + 0.2 * Math.sin(t / 12 + dx);
    ctx.fillStyle = `rgba(255,190,110,${glow * 0.4})`;
    ctx.fillRect(x + dx - 5, groundY - 66, 14, 18);
    ctx.fillStyle = '#ffb04a';
    ctx.fillRect(x + dx, groundY - 62, 4, 9);
  }
  if (leave >= 0) {
    const secs = Math.ceil(leave / 60);
    text(ctx, secs > 1 ? `ON THE ROAD IN ${secs}` : 'ON THE ROAD!', x, groundY - 104, 9, '#ffd36a', 'center');
  }
}

/** Fireflies over the street: drifting, blinking, in the picture's own place. */
function drawFireflies(ctx: CanvasRenderingContext2D, cam: number, t: number): void {
  for (let i = 0; i < 26; i++) {
    const home = hash(i * 13 + 901) * 1536;
    const x = Math.round(((home - cam * 0.9) % 560 + 560) % 560 - 24 + Math.sin(t / 47 + i) * 18);
    const y = Math.round(70 + hash(i * 13 + 902) * 80 + Math.sin(t / 31 + i * 2) * 10);
    const on = Math.sin(t / 19 + i * 1.7);
    if (on < 0) continue;
    ctx.fillStyle = `rgba(200,255,120,${on * 0.25})`;
    ctx.fillRect(x - 2, y - 2, 5, 5);
    ctx.fillStyle = `rgba(230,255,160,${0.4 + on * 0.6})`;
    ctx.fillRect(x, y, 1, 1);
  }
}

/** A town's buildings, stalls and townsfolk, behind the street. */
function drawTownScenery(ctx: CanvasRenderingContext2D, s: LrState, lv: LrLevel, c0: number, c1: number, cam: number, t: number): void {
  const map = lv.map;
  const ground = (LR_ROWS - 2) * LR_TILE;
  // Houses under the runs of roof.
  for (let row = 0; row < LR_ROWS; row++) {
    const line = map[row]!;
    for (let col = 0; col < lv.cols; col++) {
      if (line[col] !== '^' || line[col - 1] === '^') continue;
      let end = col;
      while (line[end + 1] === '^') end++;
      if (end < c0 - 2 || col > c1 + 2) continue;
      const under = (ch: string) => {
        for (let c = col; c <= end; c++) for (let r = row + 1; r < LR_ROWS; r++) if (map[r]![c] === ch) return true;
        return false;
      };
      // The house that stands by the hot spring is its inn.
      const inn = springsOf(lv).some(([from]) => from > end && from - end <= 6);
      const kind = under('T') ? 'tea' : under('1') || under('K') ? 'shop' : inn ? 'inn' : 'house';
      drawTownHouse(ctx, col * LR_TILE - cam, (end + 1) * LR_TILE - cam, row, kind, SHOP_SIGN[lv.id] ?? '');
    }
  }
  drawSpringBack(ctx, lv, cam, t);
  for (let col = c0; col <= c1; col++) {
    for (let row = 0; row < LR_ROWS; row++) {
      const ch = map[row]![col];
      const x = col * LR_TILE - cam;
      const cx = x + LR_TILE / 2;
      if (ch === 'F') drawFortuneStand(ctx, cx, t);
      else if (ch === 'R') drawRacePost(ctx, cx, s.town.racing !== 0, t);
      else if (ch === 'D') drawDaruma(ctx, cx, s.town, t);
      else if (ch === 'K') drawFolk(ctx, x, ground - 6, KEEPER, nearestFace(s, cx + cam), 0);
      else if (ch === 'U') drawGoldfishTub(ctx, s, cx, t);
    }
  }
  // The Outfitter's counter, and its stands' gear on show over it.
  const stands = lv.spots.filter((sp) => sp.kind === 'gear');
  if (stands.length > 0) {
    drawCounter(ctx, stands[0]!.x - 20 - cam, stands[stands.length - 1]!.x + 34 - cam);
    for (const sp of stands) if (sp.x - cam > -40 && sp.x - cam < LR_VIEW_W + 40) drawGearStand(ctx, sp.x - cam, sp.gear, t);
  }
  // The townsfolk, each turned to whoever is nearest.
  folkOf(lv).forEach((f, i) => {
    const x = f.col * LR_TILE - cam;
    if (x < -20 || x > LR_VIEW_W + 20) return;
    const bob = ((t + i * 17) >> 5) & 1;
    drawFolk(ctx, x, ground, FOLK[i % FOLK.length]!, nearestFace(s, x + 8 + cam), bob);
  });
}

/** Which way a townsperson at `x` (px) turns: toward the nearest player up. */
function nearestFace(s: LrState, x: number): 1 | -1 {
  let best = Infinity;
  let face: 1 | -1 = -1;
  for (const p of s.players) {
    if (!p.on || p.ko > 0) continue;
    const d = (p.x + LR_PLAYER_W / 2) / SUB - x;
    if (Math.abs(d) < best) {
      best = Math.abs(d);
      face = d < 0 ? -1 : 1;
    }
  }
  return face;
}

/** The townsfolk along a town's street (its n's), left to right. */
const folkCache = new Map<string, { col: number }[]>();
function folkOf(lv: LrLevel): { col: number }[] {
  let folk = folkCache.get(lv.id);
  if (!folk) {
    folk = [];
    for (let col = 0; col < lv.cols; col++) for (let row = 0; row < LR_ROWS; row++) if (lv.map[row]![col] === 'n') folk.push({ col });
    folkCache.set(lv.id, folk);
  }
  return folk;
}

/** What the townsfolk (and the Outfitter) say to a player standing near. */
function drawTownTalk(ctx: CanvasRenderingContext2D, s: LrState, lv: LrLevel, cam: number, notes: readonly Box[]): void {
  const ground = (LR_ROWS - 2) * LR_TILE;
  const by = (x: number, p: LrPlayer) => p.on && p.ko === 0 && Math.abs((p.x + LR_PLAYER_W / 2) / SUB - x) < 36;
  // Someone near is being told something: the townsfolk let them hear it.
  const near = (x: number) => s.players.some((p) => by(x, p)) && !s.players.some((p) => by(x, p) && p.noteT > 0);
  const lines = TOWN_LINES[lv.id] ?? [];
  folkOf(lv).forEach((f, i) => {
    const x = f.col * LR_TILE + 8;
    if (x - cam < -40 || x - cam > LR_VIEW_W + 40 || !near(x)) return;
    const line = lines[i];
    if (line) drawSpeech(ctx, line, x - cam, ground - 30, notes);
  });
  for (let col = 0; col < lv.cols; col++) {
    for (let row = 0; row < LR_ROWS; row++) {
      if (lv.map[row]![col] !== 'K') continue;
      const x = col * LR_TILE + 8;
      const line = KEEPER_LINE[lv.id];
      if (line && near(x)) drawSpeech(ctx, line, x - cam, ground - 38, notes);
    }
  }
  for (const tub of lv.spots) {
    if (tub.kind !== 'fish') continue;
    const x = tub.x + TUB_HALF;
    if (x - cam > -60 && x - cam < LR_VIEW_W + 60 && near(tub.x)) drawSpeech(ctx, FISH_LINE, x - cam, ground - 30, notes);
  }
}

// ── Hot Spring Village ───────────────────────────────────────────────────────

function buildSpringBackdrop(): Backdrop {
  // Dusk in the hills: violet going to a warm glow, the first stars.
  const [sky, s] = canvas(LR_VIEW_W, LR_VIEW_H);
  const grad = s.createLinearGradient(0, 0, 0, LR_VIEW_H);
  grad.addColorStop(0, '#1e1838');
  grad.addColorStop(0.45, '#4a2e5a');
  grad.addColorStop(0.75, '#a8586a');
  grad.addColorStop(1, '#e89a6a');
  s.fillStyle = grad;
  s.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  for (let i = 0; i < 50; i++) {
    const x = Math.floor(hash(i * 3 + 1501) * LR_VIEW_W);
    const y = Math.floor(hash(i * 3 + 1502) * LR_VIEW_H * 0.35);
    s.fillStyle = hash(i * 3 + 1503) > 0.8 ? '#fff6d8' : 'rgba(255,240,230,0.45)';
    s.fillRect(x, y, 1, 1);
  }

  // Snowy peaks (the pass is next), steam rising out of the valleys.
  const [hills, h] = canvas(LR_VIEW_W, LR_VIEW_H);
  const peaks = (base: number, step: number, tall: number, rock: string, snow: string, k: number) => {
    for (let x = -step; x < LR_VIEW_W + step; x += step) {
      const top = base - tall * (0.6 + 0.4 * hash(x * 7 + k));
      const half = step * (0.7 + 0.3 * hash(x * 11 + k));
      h.fillStyle = rock;
      h.beginPath();
      h.moveTo(x - half, base + 30);
      h.lineTo(x, top);
      h.lineTo(x + half, base + 30);
      h.fill();
      // Snow down from the peak, ragged at its edge.
      h.fillStyle = snow;
      h.beginPath();
      h.moveTo(x, top);
      const cap = (base - top) * 0.45;
      h.lineTo(x - half * (cap / (base + 30 - top)), top + cap);
      h.lineTo(x - 3, top + cap - 4);
      h.lineTo(x + 2, top + cap + 2);
      h.lineTo(x + half * (cap / (base + 30 - top)), top + cap);
      h.fill();
    }
  };
  peaks(118, 96, 70, '#3a3450', '#d8cce0', 1601);
  peaks(132, 70, 44, '#2c2a40', '#b8acc8', 1701);
  for (let i = 0; i < 7; i++) {
    const x = hash(i + 1801) * LR_VIEW_W;
    for (let k = 0; k < 4; k++) {
      h.fillStyle = `rgba(255,240,240,${0.1 - k * 0.02})`;
      h.beginPath();
      h.ellipse(x + k * 4, 138 - k * 12, 10 + k * 5, 6 + k * 2, 0, 0, Math.PI * 2);
      h.fill();
    }
  }

  // The inns along the back street: dark timber, lit paper windows,
  // snow along the eaves, steam over the fences. Repeating.
  const [near, t] = canvas(LR_VIEW_W, LR_VIEW_H);
  const base = 160;
  let x = 0;
  let n = 0;
  while (x < LR_VIEW_W) {
    const w = 56 + Math.floor(hash(n * 5 + 1901) * 28);
    const storeys = hash(n * 5 + 1902) > 0.45 ? 2 : 1;
    const top = base - 20 - storeys * 14;
    t.fillStyle = '#2a1e22';
    t.fillRect(x, top, w, base - top);
    for (let st = 0; st < storeys; st++) {
      const wy = top + 6 + st * 14;
      for (let wx = x + 4; wx + 9 < x + w - 3; wx += 12) {
        const lit = hash(n * 37 + wx + st) > 0.2;
        t.fillStyle = lit ? '#ffc878' : '#3a2e32';
        t.fillRect(wx, wy, 9, 7);
        t.fillStyle = lit ? '#c8884a' : '#2a1e22';
        t.fillRect(wx + 4, wy, 1, 7);
      }
      // A roof over each storey, snow along it.
      t.fillStyle = '#1a1420';
      t.fillRect(x - 4, top - 4 + st * 14, w + 8, 4);
      t.fillStyle = '#e8e0f0';
      t.fillRect(x - 4, top - 5 + st * 14, w + 8, 1);
    }
    t.fillStyle = '#1a1420';
    t.beginPath();
    t.moveTo(x - 6, top - 3);
    t.lineTo(x + 6, top - 13);
    t.lineTo(x + w - 6, top - 13);
    t.lineTo(x + w + 6, top - 3);
    t.fill();
    t.fillStyle = '#f0e8f4';
    t.fillRect(x + 6, top - 14, w - 12, 2);
    // A bamboo fence, steam drifting over it.
    t.fillStyle = '#5a5a2e';
    for (let fx = x + w + 1; fx < x + w + 15; fx += 3) t.fillRect(fx, base - 16, 2, 16);
    t.fillStyle = 'rgba(255,240,235,0.12)';
    t.beginPath();
    t.ellipse(x + w + 8, base - 22, 10, 6, 0, 0, Math.PI * 2);
    t.ellipse(x + w + 4, base - 32, 7, 5, 0, 0, Math.PI * 2);
    t.fill();
    x += w + 16;
    n++;
  }
  t.fillStyle = '#2a1e22';
  t.fillRect(0, base, LR_VIEW_W, LR_VIEW_H - base);
  return { sky, hills, near };
}

/** The hot spring's runs of water on a town's map: [first col, last col]. */
const springCache = new Map<string, [number, number][]>();
function springsOf(lv: LrLevel): [number, number][] {
  let runs = springCache.get(lv.id);
  if (!runs) {
    runs = [];
    const row = LR_ROWS - 2;
    for (let col = 0; col < lv.cols; col++) {
      if (!isSpring(lv, col, row) || isSpring(lv, col - 1, row)) continue;
      let end = col;
      while (isSpring(lv, end + 1, row)) end++;
      runs.push([col, end]);
    }
    springCache.set(lv.id, runs);
  }
  return runs;
}

/** The spring behind whoever sits in it: its stone sides, the water, and
 *  the snow monkeys having a soak. */
function drawSpringBack(ctx: CanvasRenderingContext2D, lv: LrLevel, cam: number, t: number): void {
  const top = (LR_ROWS - 2) * LR_TILE;
  for (const [c0, c1] of springsOf(lv)) {
    const x0 = c0 * LR_TILE - cam;
    const x1 = (c1 + 1) * LR_TILE - cam;
    if (x1 < -20 || x0 > LR_VIEW_W + 20) continue;
    // Its stone sides and floor.
    ctx.fillStyle = '#3a3440';
    ctx.fillRect(x0, top, x1 - x0, LR_TILE);
    ctx.fillStyle = '#4a4452';
    for (let x = x0; x < x1; x += 8) ctx.fillRect(x + ((x >> 3) & 1) * 3, top + 2, 6, 4);
    // The water, steaming.
    ctx.fillStyle = '#3e8aa6';
    ctx.fillRect(x0, top + 5, x1 - x0, LR_TILE - 5);
    ctx.fillStyle = '#6ab8cc';
    ctx.fillRect(x0, top + 5, x1 - x0, 1);
    // Big rocks at either end.
    for (const [rx, k] of [[x0 - 4, 0], [x1 - 8, 1]] as const) {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(rx + 6, top + 2, 9, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = k ? '#6a6472' : '#7a7482';
      ctx.beginPath();
      ctx.ellipse(rx + 6, top + 1, 8, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f0eef4';
      ctx.fillRect(rx + 2, top - 4, 8, 2);
    }
  }
  for (let col = 0; col < lv.cols; col++) {
    if (lv.map[LR_ROWS - 3]![col] !== 'M') continue;
    const x = col * LR_TILE - cam + 8;
    if (x < -20 || x > LR_VIEW_W + 20) continue;
    drawMonkey(ctx, x, top + 6, t + col * 13);
  }
}

/** A snow monkey up to its shoulders in the water, eyes shut, a folded
 *  towel on its head. `waterY` is the surface. */
function drawMonkey(ctx: CanvasRenderingContext2D, x: number, waterY: number, t: number): void {
  const bob = (t >> 5) & 1;
  const y = waterY - bob;
  // Shoulders and head: grey-brown fur.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(x, y + 1, 9, 5, 0, Math.PI, 0);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y - 7, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#9a8a7a';
  ctx.beginPath();
  ctx.ellipse(x, y + 1, 8, 4, 0, Math.PI, 0);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y - 7, 6, 0, Math.PI * 2);
  ctx.fill();
  // The red face, eyes shut with content.
  ctx.fillStyle = '#e07a74';
  ctx.beginPath();
  ctx.ellipse(x, y - 6, 4, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillRect(x - 3, y - 7, 2, 1);
  ctx.fillRect(x + 1, y - 7, 2, 1);
  ctx.fillRect(x - 1, y - 4, 2, 1);
  // The towel.
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(x - 4, y - 14, 8, 3);
  ctx.fillStyle = '#c8d8e8';
  ctx.fillRect(x - 4, y - 12, 8, 1);
}

/** The spring's water over whoever sits in it (so they're in it to the
 *  waist), and steam rising off it. */
function drawSpringFront(ctx: CanvasRenderingContext2D, lv: LrLevel, cam: number, t: number): void {
  const top = (LR_ROWS - 2) * LR_TILE;
  for (const [c0, c1] of springsOf(lv)) {
    const x0 = c0 * LR_TILE - cam;
    const x1 = (c1 + 1) * LR_TILE - cam;
    if (x1 < -20 || x0 > LR_VIEW_W + 20) continue;
    ctx.fillStyle = 'rgba(62,138,166,0.72)';
    ctx.fillRect(x0, top + 6, x1 - x0, LR_TILE - 6);
    ctx.fillStyle = 'rgba(160,220,235,0.8)';
    for (let x = x0 + ((t >> 3) % 6); x < x1 - 3; x += 9) ctx.fillRect(x, top + 6, 3, 1);
    // Steam: wisps rising off it, swelling and fading.
    for (let i = 0; i < Math.max(3, (x1 - x0) >> 4); i++) {
      const life = (t + i * 23) % 90;
      const sx = x0 + 8 + ((i * 37) % Math.max(8, x1 - x0 - 16)) + Math.sin((t + i * 40) / 25) * 3;
      const sy = top + 4 - life * 0.5;
      const k = 1 - life / 90;
      ctx.fillStyle = `rgba(255,255,255,${0.16 * k})`;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 6 + life / 10, 4 + life / 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${0.2 * k})`;
      ctx.beginPath();
      ctx.ellipse(sx + Math.sin((t + i * 17) / 11) * 2, sy - 1, 3 + life / 16, 2 + life / 24, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** The goldfish tub: a wide, shallow wooden tub at the street, its fish
 *  darting about, the keeper beside it and a banner with the price. */
function drawGoldfishTub(ctx: CanvasRenderingContext2D, s: LrState, cx: number, t: number): void {
  const ground = (LR_ROWS - 2) * LR_TILE;
  const cam = s.cam;
  const half = TUB_HALF + 2;
  // The keeper, a step behind its right end.
  drawFolk(ctx, cx + half - 2, ground - 4, FISH_KEEPER, nearestFace(s, cx + cam), 0);
  // The banner on its pole.
  const px = cx - half - 6;
  ctx.fillStyle = INK;
  ctx.fillRect(px - 1, ground - 46, 3, 46);
  ctx.fillStyle = '#8a6a4a';
  ctx.fillRect(px, ground - 45, 1, 45);
  const flap = (t >> 4) & 1;
  ctx.fillStyle = INK;
  ctx.fillRect(px + 2, ground - 46, 12, 30 + flap);
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(px + 3, ground - 45, 10, 28 + flap);
  // A goldfish on it, and a mon.
  ctx.fillStyle = '#e8402a';
  ctx.fillRect(px + 5, ground - 41, 5, 3);
  ctx.fillRect(px + 10, ground - 42, 2, 5);
  ctx.fillStyle = INK;
  ctx.fillRect(px + 6, ground - 41, 1, 1);
  coinIcon(ctx, px + 5, ground - 33);
  text(ctx, String(SCOOP_PRICE), px + 8, ground - 20, 7, '#2a1a10', 'center');
  // The tub: hooped staves, the water inside it, seen from a little above.
  ctx.fillStyle = INK;
  ctx.fillRect(cx - half - 1, ground - 15, half * 2 + 2, 15);
  ctx.fillStyle = '#8a6a44';
  ctx.fillRect(cx - half, ground - 10, half * 2, 10);
  ctx.fillStyle = '#6a4e30';
  for (let x = cx - half + 4; x < cx + half; x += 6) ctx.fillRect(x, ground - 10, 1, 10);
  ctx.fillStyle = '#3a3a46';
  ctx.fillRect(cx - half, ground - 7, half * 2, 1);
  ctx.fillRect(cx - half, ground - 3, half * 2, 1);
  ctx.fillStyle = '#c8a070';
  ctx.fillRect(cx - half, ground - 14, half * 2, 2);
  ctx.fillStyle = '#2a78a0';
  ctx.fillRect(cx - half + 1, ground - 12, half * 2 - 2, 2);
  ctx.fillStyle = '#4aa0c8';
  ctx.fillRect(cx - half + 1, ground - 12, half * 2 - 2, 1);
  // The fish, just under the surface.
  for (const f of fishOf(s)) {
    const fx = f.x - cam;
    const big = f.gold ? 1 : 0;
    ctx.fillStyle = f.gold ? '#ffd040' : f.i % 2 ? '#e8402a' : '#ff7a3a';
    ctx.fillRect(fx - 2 - big, ground - 12, 4 + big * 2, 2);
    ctx.fillRect(fx - f.dir * (3 + big) - (f.dir > 0 ? 1 : 0), ground - 13 + ((t >> 2) & 1), 2, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(fx + f.dir * (1 + big) - (f.dir > 0 ? 0 : 1), ground - 12, 1, 1);
  }
}

/** The goldfish keeper's look. */
const FISH_KEEPER = { robe: '#2c6aa8', dark: '#1c4a78', sash: '#fff4e0', hair: '#2a1e18', hat: 'band' as const };

/** A paper scoop in a player's hand: held up, or dipped in the tub in
 *  front of them while B is held. */
function drawScoop(ctx: CanvasRenderingContext2D, s: LrState, p: LrPlayer, sx: number, sy: number): void {
  const dipped = (p.pad & PAD_B) !== 0 && atTub(levelOf(s), p) !== null;
  const hand = { x: sx + (p.face > 0 ? 12 : 3), y: sy + 13 };
  const ground = (LR_ROWS - 2) * LR_TILE;
  const at = dipped
    ? { x: Math.round(p.x / SUB + LR_PLAYER_W / SUB / 2) - s.cam + p.face * SCOOP_AHEAD, y: ground - 13 }
    : { x: hand.x + p.face * 6, y: hand.y - 7 };
  ctx.strokeStyle = '#c84a3a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(hand.x, hand.y);
  ctx.lineTo(at.x, at.y + 2);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(at.x, at.y, 4, dipped ? 1.5 : 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = p.scoop > 1 ? '#fffaf0' : '#e8e0d0';
  ctx.beginPath();
  ctx.ellipse(at.x, at.y, 3, dipped ? 1 : 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  if (dipped) {
    ctx.fillStyle = 'rgba(200,240,255,0.8)';
    ctx.fillRect(at.x - 5, at.y + 1, 2, 1);
    ctx.fillRect(at.x + 4, at.y + 1, 2, 1);
  }
}

/** The inn by the hot spring: a curtain over the door with the hot
 *  spring's mark (a bowl, three wisps of steam). */
function drawInnCurtain(ctx: CanvasRenderingContext2D, x0: number, x1: number, roofRow: number): void {
  const top = (roofRow + 1) * LR_TILE;
  const ground = (LR_ROWS - 2) * LR_TILE;
  const door = Math.round((x0 + x1) / 2) - 13;
  ctx.fillStyle = '#3a2a1e';
  ctx.fillRect(door, top + 12, 26, ground - top - 12);
  ctx.fillStyle = '#ffcf80';
  ctx.fillRect(door + 2, top + 20, 22, ground - top - 20);
  ctx.fillStyle = '#7a2a3a';
  ctx.fillRect(door - 2, top + 12, 30, 12);
  ctx.fillStyle = '#5a1a2a';
  ctx.fillRect(door + 9, top + 12, 1, 12);
  ctx.fillRect(door + 18, top + 12, 1, 12);
  ctx.strokeStyle = '#fff4e0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(door + 13, top + 20, 5, 2, 0, 0, Math.PI);
  for (const dx of [-3, 0, 3]) {
    ctx.moveTo(door + 13 + dx, top + 19);
    ctx.quadraticCurveTo(door + 12 + dx, top + 16, door + 14 + dx, top + 14);
  }
  ctx.stroke();
}

// ── The Snow Pass ────────────────────────────────────────────────────────────

function buildSnowBackdrop(): Backdrop {
  // A grey afternoon up in the mountains, snow on the way.
  const [sky, s] = canvas(LR_VIEW_W, LR_VIEW_H);
  const grad = s.createLinearGradient(0, 0, 0, LR_VIEW_H);
  grad.addColorStop(0, '#6a7e9a');
  grad.addColorStop(0.55, '#a8b8cc');
  grad.addColorStop(1, '#dce4ec');
  s.fillStyle = grad;
  s.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  // Low cloud in bands.
  for (let i = 0; i < 9; i++) {
    s.fillStyle = 'rgba(240,244,250,0.18)';
    s.beginPath();
    s.ellipse(hash(i + 2101) * LR_VIEW_W, 20 + hash(i + 2102) * 60, 60 + hash(i + 2103) * 50, 7, 0, 0, Math.PI * 2);
    s.fill();
  }

  // Jagged peaks under snow, blue in their shadows.
  const [hills, h] = canvas(LR_VIEW_W, LR_VIEW_H);
  const range = (base: number, step: number, tall: number, rock: string, snow: string, shade: string, k: number) => {
    for (let x = -step; x < LR_VIEW_W + step; x += step) {
      const top = base - tall * (0.55 + 0.45 * hash(x * 13 + k));
      const l = step * (0.6 + 0.4 * hash(x * 17 + k));
      const r = step * (0.6 + 0.4 * hash(x * 19 + k));
      h.fillStyle = rock;
      h.beginPath();
      h.moveTo(x - l, base + 40);
      h.lineTo(x, top);
      h.lineTo(x + r, base + 40);
      h.fill();
      h.fillStyle = snow;
      h.beginPath();
      h.moveTo(x, top);
      h.lineTo(x - l * 0.55, top + (base - top) * 0.6);
      h.lineTo(x - l * 0.2, top + (base - top) * 0.5);
      h.lineTo(x + r * 0.1, top + (base - top) * 0.7);
      h.lineTo(x + r * 0.5, top + (base - top) * 0.55);
      h.fill();
      h.fillStyle = shade;
      h.beginPath();
      h.moveTo(x, top);
      h.lineTo(x + r * 0.1, top + (base - top) * 0.7);
      h.lineTo(x + r * 0.5, top + (base - top) * 0.55);
      h.fill();
    }
  };
  range(110, 110, 80, '#6a7a90', '#f2f6fa', '#c4d0de', 2201);
  range(132, 80, 50, '#56667c', '#e6edf4', '#b4c2d2', 2301);

  // Pines heavy with snow along the slope below the road. Repeating.
  const [near, t] = canvas(LR_VIEW_W, LR_VIEW_H);
  const base = 160;
  t.fillStyle = '#e8eef4';
  t.fillRect(0, base - 18, LR_VIEW_W, LR_VIEW_H - base + 18);
  t.fillStyle = '#d0dae6';
  for (let x = 0; x < LR_VIEW_W; x += 24) t.fillRect(x + Math.floor(hash(x + 2401) * 12), base - 17, 10, 1);
  for (let i = 0; i < 22; i++) {
    const x = Math.floor(hash(i + 2501) * LR_VIEW_W);
    const tall = 26 + Math.floor(hash(i + 2502) * 26);
    const foot = base - 12 + Math.floor(hash(i + 2503) * 8);
    t.fillStyle = '#3a2a22';
    t.fillRect(x - 1, foot - 6, 3, 6);
    for (let k = 0; k < 3; k++) {
      const ty = foot - 4 - k * (tall / 3.4);
      const w = (tall / 2.4) * (1 - k * 0.24);
      t.fillStyle = '#1e3a34';
      t.beginPath();
      t.moveTo(x - w, ty);
      t.lineTo(x, ty - tall / 2.6);
      t.lineTo(x + w, ty);
      t.fill();
      t.fillStyle = '#f4f8fc';
      t.beginPath();
      t.moveTo(x - w * 0.8, ty - 2);
      t.lineTo(x, ty - tall / 2.6);
      t.lineTo(x + w * 0.5, ty - 3);
      t.lineTo(x, ty - tall / 4);
      t.fill();
    }
  }
  return { sky, hills, near };
}

/** A tile's width of the torrent far down in the pass's chasm: dark, cold
 *  water, slabs of ice going by on it. */
function drawColdWater(ctx: CanvasRenderingContext2D, x: number, col: number, t: number): void {
  const top = LR_WATER_Y;
  ctx.fillStyle = '#1a2e42';
  ctx.fillRect(x, top, LR_TILE, LR_VIEW_H - top);
  ctx.fillStyle = '#4a7a9a';
  ctx.fillRect(x, top, LR_TILE, 1);
  const k = ((Math.floor(t / 5) + col * 7) % 24 + 24) % 24;
  if (k < 18) {
    ctx.fillStyle = '#dcecf8';
    ctx.fillRect(x + k - 4, top, 7, 2);
    ctx.fillStyle = '#9ab8d0';
    ctx.fillRect(x + k - 4, top + 2, 7, 1);
  }
  ctx.fillStyle = 'rgba(200,230,250,0.45)';
  ctx.fillRect(x + ((col * 5 + (t >> 3)) % 12), top + 8, 4, 1);
  ctx.fillRect(x + ((col * 3 + (t >> 2)) % 12), top + 15, 3, 1);
}

/** Snow falling over the pass; in a gust it streaks along with the wind,
 *  and the Snow Daruma's blizzard blows it out from its middle. */
function drawSnowfall(ctx: CanvasRenderingContext2D, s: LrState, cam: number, t: number): void {
  const gust = gustOf(s);
  const b = s.boss;
  const blizzard = b.kind === 'snowman' && b.stage === 'fight' && b.move === 'blizzard';
  const blowing = gust.phase === 'blow';
  const W = LR_VIEW_W + 40;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 70; i++) {
    const fall = 0.35 + hash(i + 2601) * 0.4;
    const drift = blowing ? gust.dir * (1.5 + hash(i + 2602)) * gust.t + gust.dir * 30 : Math.sin(t / 50 + i) * 6 - t * 0.15;
    const x = ((hash(i + 2603) * W - cam * 0.8 + drift) % W + W) % W - 20;
    const y = ((hash(i + 2604) * LR_VIEW_H + t * fall) % LR_VIEW_H);
    const size = hash(i + 2605) > 0.7 ? 2 : 1;
    ctx.fillRect(Math.round(x), Math.round(y), size, size);
  }
  // Streaks: a few as a gust comes (its way), many while it blows.
  const streaks = blizzard ? 34 : gust.phase === 'warn' ? 6 : blowing ? 26 : 0;
  if (streaks === 0) return;
  const mid = blizzard ? b.x / SUB + bossBox('snowman').w / SUB / 2 - cam : 0;
  for (let i = 0; i < streaks; i++) {
    const speed = 5 + hash(i + 2701) * 4;
    const y = 20 + Math.floor(hash(i + 2702) * 150);
    const len = 6 + Math.floor(hash(i + 2703) * 10);
    let x: number;
    if (blizzard) {
      // Out either way from its middle.
      const dir = i & 1 ? 1 : -1;
      const run = ((hash(i + 2704) * 300 + t * speed) % 300);
      x = mid + dir * (20 + run) - (dir < 0 ? len : 0);
    } else {
      const run = ((hash(i + 2704) * (LR_VIEW_W + 60) + gust.dir * t * speed) % (LR_VIEW_W + 60) + (LR_VIEW_W + 60)) % (LR_VIEW_W + 60);
      x = run - 30;
    }
    // White over a blue-grey shadow, to show on the sky and on the rock.
    ctx.fillStyle = 'rgba(70,100,140,0.45)';
    ctx.fillRect(Math.round(x) + 1, y + 1, len, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(Math.round(x), y, len, 1);
  }
}

/** An icicle: hanging (shaking once someone is under it), falling, or
 *  shattering where it came down. */
function drawIcicle(ctx: CanvasRenderingContext2D, e: LrEnemy, bx: number, by: number): void {
  if (e.dying > 0) {
    const k = DYING_FRAMES - e.dying;
    ctx.globalAlpha = e.dying / DYING_FRAMES;
    ctx.fillStyle = '#e8f8ff';
    for (let i = 0; i < 6; i++) {
      const a = Math.PI + (i * Math.PI) / 5;
      ctx.fillRect(bx + 4 + Math.cos(a) * k * 0.9, by + 14 + Math.sin(a) * k * 0.7 + k * k * 0.03, 2, 2);
    }
    ctx.globalAlpha = 1;
    return;
  }
  const shake = e.wet && e.t > 0 ? ((e.t >> 1) & 1 ? 1 : -1) : 0;
  const x = bx + shake;
  ctx.fillStyle = '#5a8ab0';
  ctx.beginPath();
  ctx.moveTo(x - 1, by);
  ctx.lineTo(x + 9, by);
  ctx.lineTo(x + 4, by + 17);
  ctx.fill();
  ctx.fillStyle = '#cfeeff';
  ctx.beginPath();
  ctx.moveTo(x, by);
  ctx.lineTo(x + 8, by);
  ctx.lineTo(x + 4, by + 15);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + 2, by + 1, 1, 7);
  if (e.wet && e.t > 0 && (e.t >> 2) & 1) {
    // Bits of snow shaken off it.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + 1, by + 3 + (e.t & 7), 1, 1);
    ctx.fillRect(x + 7, by + 6 + ((e.t + 3) & 7), 1, 1);
  }
}

/** A snow spirit: a little hooded ghost of the snow, a pale face in a
 *  white hood, long black hair, a wisp of a tail; it puffs its cheeks as it
 *  draws its breath. */
function drawYuki(ctx: CanvasRenderingContext2D, e: LrEnemy, s: LrState, bx: number, by: number): void {
  const cx = bx + 6;
  const glow = ctx.createRadialGradient(cx, by + 8, 2, cx, by + 8, 18);
  glow.addColorStop(0, 'rgba(190,230,255,0.4)');
  glow.addColorStop(1, 'rgba(190,230,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 18, by - 10, 36, 36);
  const drawing = e.stun === 0 && e.t % YUKI_BREATH > YUKI_BREATH - YUKI_TELL;
  ctx.save();
  ctx.translate(cx, by);
  ctx.scale(e.face, 1);
  // The tail, swaying.
  const sway = Math.sin(s.frame / 8 + e.x) * 2;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-6, 9);
  ctx.quadraticCurveTo(-4 + sway, 16, sway - 2, 20);
  ctx.quadraticCurveTo(4 + sway, 15, 6, 9);
  ctx.fill();
  ctx.fillStyle = '#f4faff';
  ctx.beginPath();
  ctx.moveTo(-5, 9);
  ctx.quadraticCurveTo(-3 + sway, 15, sway - 2, 18);
  ctx.quadraticCurveTo(3 + sway, 14, 5, 9);
  ctx.fill();
  // The hood and cloak.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(0, 6, 7, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4faff';
  ctx.beginPath();
  ctx.ellipse(0, 6, 6, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c8dcf0';
  ctx.fillRect(-6, 9, 12, 1);
  // The face, the hair down either side of it.
  ctx.fillStyle = '#1a1a2a';
  ctx.fillRect(-4, 1, 8, 9);
  ctx.fillStyle = '#d8f0ff';
  ctx.fillRect(-2, 2, 6, 7);
  ctx.fillStyle = INK;
  ctx.fillRect(0, 4, 1, 2);
  ctx.fillRect(3, 4, 1, 2);
  if (drawing) {
    ctx.fillStyle = '#9ad0f0';
    ctx.beginPath();
    ctx.arc(3, 7, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    const k = (s.frame >> 2) & 3;
    ctx.fillRect(6 + k, 6 - k, 1, 1);
    ctx.fillRect(7 + k, 8 + (k >> 1), 1, 1);
  } else {
    ctx.fillStyle = '#5a7aa8';
    ctx.fillRect(1, 7, 2, 1);
  }
  ctx.restore();
}

/** Frozen solid: a block of ice round the ninja, cracking as it gives. */
function drawIceBlock(ctx: CanvasRenderingContext2D, p: LrPlayer, sx: number, sy: number, t: number): void {
  const x = sx - 2;
  const y = sy - 3;
  const w = 20;
  const h = 27;
  ctx.fillStyle = 'rgba(160,215,250,0.55)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#e8f8ff';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(x + 3, y + 3, 1, 8);
  ctx.fillRect(x + 4, y + 2, 4, 1);
  ctx.fillRect(x + w - 5, y + h - 9, 1, 5);
  // Cracks, more as it gives.
  const cracks = p.ice < FREEZE_FRAMES / 3 ? 3 : p.ice < (FREEZE_FRAMES * 2) / 3 ? 2 : p.ice < FREEZE_FRAMES - 20 ? 1 : 0;
  ctx.strokeStyle = '#4a7aa8';
  ctx.beginPath();
  if (cracks > 0) {
    ctx.moveTo(x + 2, y + 9);
    ctx.lineTo(x + 7, y + 12);
    ctx.lineTo(x + 6, y + 16);
  }
  if (cracks > 1) {
    ctx.moveTo(x + w - 2, y + 5);
    ctx.lineTo(x + w - 7, y + 9);
    ctx.lineTo(x + w - 5, y + 14);
  }
  if (cracks > 2) {
    ctx.moveTo(x + 8, y + h - 1);
    ctx.lineTo(x + 11, y + h - 7);
    ctx.lineTo(x + 15, y + h - 8);
  }
  ctx.stroke();
  // A sparkle running round it.
  const k = (t >> 2) % (2 * (w + h));
  const px = k < w ? x + k : k < w + h ? x + w - 1 : k < 2 * w + h ? x + w - 1 - (k - w - h) : x;
  const py = k < w ? y : k < w + h ? y + (k - w) : k < 2 * w + h ? y + h - 1 : y + h - 1 - (k - 2 * w - h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(px, py, 1, 1);
}

/** A shuriken from a pouch, spinning as it flies. */
function drawStar(ctx: CanvasRenderingContext2D, st: LrStar, s: LrState, cam: number): void {
  const x = st.x / SUB - cam + STAR_W / SUB / 2;
  const y = st.y / SUB + STAR_H / SUB / 2;
  const a = (s.frame * 0.6) * (st.vx > 0 ? 1 : -1);
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.rotate(a);
  ctx.fillStyle = INK;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i & 1 ? 1.8 : 4.6;
    const b = (i * Math.PI) / 4;
    if (i === 0) ctx.moveTo(Math.cos(b) * r, Math.sin(b) * r);
    else ctx.lineTo(Math.cos(b) * r, Math.sin(b) * r);
  }
  ctx.fill();
  ctx.fillStyle = '#c8d0dc';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i & 1 ? 1.2 : 3.6;
    const b = (i * Math.PI) / 4;
    if (i === 0) ctx.moveTo(Math.cos(b) * r, Math.sin(b) * r);
    else ctx.lineTo(Math.cos(b) * r, Math.sin(b) * r);
  }
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillRect(-0.5, -0.5, 1, 1);
  ctx.restore();
  // A glint trailing it.
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillRect(Math.round(x) - (st.vx > 0 ? 8 : -5), Math.round(y), 3, 1);
}

/** A snow spirit's breath, a snowball, or an icicle coming down (its
 *  shadow on the ground under it). */
function drawSnowShot(ctx: CanvasRenderingContext2D, sh: LrShot, s: LrState, cam: number): void {
  const { w, h } = shotBox(sh.kind);
  const x = Math.round(sh.x / SUB) - cam;
  const y = Math.round(sh.y / SUB);
  const W = w / SUB;
  const H = h / SUB;
  if (sh.kind === 'frost') {
    const fade = Math.min(1, sh.t / 20);
    ctx.globalAlpha = fade;
    // A puff of freezing breath: blue at its edge, white in it, a trail of
    // crystals behind.
    const back = sh.vx > 0 ? -1 : 1;
    ctx.fillStyle = 'rgba(120,180,230,0.5)';
    for (let i = 1; i <= 3; i++) ctx.fillRect(Math.round(x + W / 2 + back * (W / 2 + i * 3)), Math.round(y + H / 2 + ((s.frame + i) & 2) - 1), 2, 2);
    ctx.fillStyle = 'rgba(70,130,200,0.75)';
    ctx.beginPath();
    ctx.ellipse(x + W / 2, y + H / 2, W / 2 + 1.5, H / 2 + 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(214,240,255,0.9)';
    ctx.beginPath();
    ctx.ellipse(x + W / 2, y + H / 2, W / 2, H / 2 - 1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i++) {
      const a = s.frame / 6 + i * 1.3;
      ctx.fillRect(Math.round(x + W / 2 + Math.cos(a) * (W / 2 - 1)), Math.round(y + H / 2 + Math.sin(a) * (H / 2 - 1)), 1, 1);
    }
    ctx.fillStyle = '#e8f8ff';
    ctx.fillRect(x + W / 2 - 1, y + H / 2 - 1, 2, 2);
    ctx.globalAlpha = 1;
    return;
  }
  if (sh.kind === 'snowball') {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x + W / 2, y + H / 2, W / 2 + 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4f8fc';
    ctx.beginPath();
    ctx.arc(x + W / 2, y + H / 2, W / 2 - 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c4d0de';
    ctx.fillRect(x + W / 2, y + H / 2 + 1, 3, 2);
    return;
  }
  // An icicle falling straight: its shadow first.
  const ground = (LR_ROWS - 2) * LR_TILE;
  const k = Math.max(0.25, Math.min(1, 1 - (ground - (y + H)) / 150));
  ctx.fillStyle = `rgba(30,40,70,${0.25 + 0.35 * k})`;
  ctx.beginPath();
  ctx.ellipse(x + W / 2, ground - 1, 5 * k + 1, 1.5 * k + 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5a8ab0';
  ctx.beginPath();
  ctx.moveTo(x - 1, y);
  ctx.lineTo(x + W + 1, y);
  ctx.lineTo(x + W / 2, y + H + 1);
  ctx.fill();
  ctx.fillStyle = '#cfeeff';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + W, y);
  ctx.lineTo(x + W / 2, y + H - 1);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + 2, y + 1, 1, 6);
}

// The Snow Daruma.
const SNOW = '#f4f8fc';
const SNOW_SHADE = '#c4d2e2';
const SNOW_DEEP = '#9aaec6';

/** Its body and head (and bucket, scarf and twig arms), standing on `foot`
 *  at `cx`: the pose from its move. */
function drawSnowDaruma(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number): void {
  if (b.stage === 'wait' || b.stage === 'done') return;
  const { w: bw } = bossBox('snowman');
  const W = bw / SUB;
  const ground = (LR_ROWS - 2) * LR_TILE;
  const cx = Math.round(b.x / SUB) - cam + W / 2;
  const fight = b.stage === 'fight';
  // Its shadow.
  ctx.fillStyle = 'rgba(40,60,90,0.3)';
  ctx.beginPath();
  ctx.ellipse(cx, ground, 28, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  if (b.stage === 'dying') {
    drawSnowDarumaMelting(ctx, b, s, cx, ground);
    return;
  }
  const rolled = (b.stage === 'enter' && b.t > 16) || (fight && b.move === 'roll');
  if (rolled) {
    drawRollingSnowball(ctx, b, s, cx, ground);
    return;
  }
  const flash = b.hurt > 0 && (s.frame >> 1) & 1;
  const tuck = fight && b.move === 'tuck' ? Math.min(1, (TUCK_FRAMES - b.t) / 12) : 0;
  const pop = b.stage === 'enter' ? 1 - b.t / 16 : 1;
  const dazed = fight && b.move === 'dazed';
  const blowing = fight && b.move === 'blizzard';
  // The throw: an arm up with a snowball in it, for a while before each.
  const throwing = fight && b.move === 'throw' && THROWS.some((at) => b.t > at && b.t - at < 18);
  ctx.save();
  ctx.translate(cx, ground);
  ctx.scale(b.face * (1 + tuck * 0.12) * (0.7 + 0.3 * pop), (1 - tuck * 0.22) * (0.7 + 0.3 * pop));
  // The twig arms, behind the body.
  ctx.strokeStyle = '#4a3020';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-20, -30);
  ctx.lineTo(-34, blowing ? -40 : -22);
  ctx.moveTo(-28, blowing ? -36 : -25);
  ctx.lineTo(-31, blowing ? -44 : -31);
  if (throwing) {
    ctx.moveTo(20, -32);
    ctx.lineTo(27, -52);
    ctx.moveTo(24, -44);
    ctx.lineTo(30, -46);
  } else {
    ctx.moveTo(20, -30);
    ctx.lineTo(34, blowing ? -40 : -22);
    ctx.moveTo(28, blowing ? -36 : -25);
    ctx.lineTo(32, blowing ? -44 : -31);
  }
  ctx.stroke();
  if (throwing) {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(27, -56, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = SNOW;
    ctx.beginPath();
    ctx.arc(27, -56, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // The body.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(0, -24, 25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = SNOW;
  ctx.beginPath();
  ctx.arc(0, -24, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = SNOW_SHADE;
  ctx.beginPath();
  ctx.arc(0, -24, 24, 0.1, Math.PI * 0.9);
  ctx.arc(-4, -28, 22, Math.PI * 0.85, 0.15, true);
  ctx.fill();
  ctx.fillStyle = '#2a2a34';
  for (const by of [-34, -24, -14]) ctx.fillRect(-1, by, 3, 3);
  // The head, tilted when dizzy.
  ctx.save();
  ctx.translate(0, -56 + tuck * 10);
  if (dazed) ctx.rotate(Math.sin(s.frame / 9) * 0.25);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = SNOW;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = SNOW_SHADE;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0.3, Math.PI * 0.8);
  ctx.arc(-2, -3, 14, Math.PI * 0.75, 0.35, true);
  ctx.fill();
  // The face: a daruma's fierce brows and round coal eyes.
  ctx.fillStyle = INK;
  if (dazed) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const ex of [-1, 8]) {
      ctx.moveTo(ex - 3, -6);
      ctx.lineTo(ex + 2, -1);
      ctx.moveTo(ex + 2, -6);
      ctx.lineTo(ex - 3, -1);
    }
    ctx.stroke();
  } else {
    ctx.fillRect(-4, -6, 5, 5);
    ctx.fillRect(6, -6, 5, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-3, -5, 1, 1);
    ctx.fillRect(7, -5, 1, 1);
    ctx.fillStyle = INK;
    ctx.fillRect(-6, -10, 7, 2);
    ctx.fillRect(5, -10, 7, 2);
    ctx.fillRect(-6, -11, 2, 1);
    ctx.fillRect(10, -11, 2, 1);
  }
  if (blowing) {
    // Cheeks full, blowing the blizzard out.
    ctx.fillStyle = '#e8b8c0';
    ctx.fillRect(-9, 1, 4, 3);
    ctx.fillRect(10, 1, 4, 3);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(3, 6, 3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // A grin of coal bits.
    for (let i = 0; i < 5; i++) ctx.fillRect(-4 + i * 3, 6 + (i === 0 || i === 4 ? -1 : 0), 2, 2);
  }
  // The bucket for a hat: knocked askew when dizzy.
  ctx.save();
  ctx.translate(1, -13);
  if (dazed) ctx.rotate(-0.35);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-12, 2);
  ctx.lineTo(-9, -12);
  ctx.lineTo(9, -12);
  ctx.lineTo(12, 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#8a5a34';
  ctx.beginPath();
  ctx.moveTo(-11, 1);
  ctx.lineTo(-8, -11);
  ctx.lineTo(8, -11);
  ctx.lineTo(11, 1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5a3a20';
  ctx.fillRect(-10, -3, 20, 2);
  ctx.fillRect(-8, -9, 16, 2);
  ctx.fillStyle = '#b07a48';
  ctx.fillRect(-6, -10, 2, 10);
  ctx.restore();
  ctx.restore();
  // The red scarf at its neck, its end flapping.
  const flap = Math.sin(s.frame / 6) * 2;
  ctx.fillStyle = INK;
  ctx.fillRect(-17, -45 + tuck * 8, 34, 7);
  ctx.fillStyle = '#d23a2a';
  ctx.fillRect(-16, -44 + tuck * 8, 32, 5);
  ctx.fillStyle = '#a82418';
  ctx.fillRect(-16, -41 + tuck * 8, 32, 1);
  ctx.fillStyle = '#d23a2a';
  ctx.beginPath();
  ctx.moveTo(-12, -40 + tuck * 8);
  ctx.lineTo(-22 + flap, -30 + tuck * 8);
  ctx.lineTo(-16 + flap, -28 + tuck * 8);
  ctx.lineTo(-7, -40 + tuck * 8);
  ctx.fill();
  if (flash) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.arc(0, -24, 25, 0, Math.PI * 2);
    ctx.arc(0, -56, 16, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (dazed) {
    // Stars round its bucket.
    ctx.fillStyle = '#fff6c8';
    for (let i = 0; i < 3; i++) {
      const a = s.frame / 9 + (i * Math.PI * 2) / 3;
      ctx.fillRect(cx + Math.cos(a) * 18 - 1, ground - 82 + Math.sin(a) * 4, 3, 3);
    }
  }
}

/** Rolled up into a great snowball, tumbling over and over. */
function drawRollingSnowball(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cx: number, ground: number): void {
  const r = 20;
  const cy = ground - r;
  const turn = (b.x / SUB) / r;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = SNOW;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = SNOW_SHADE;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0.2, Math.PI * 0.8);
  ctx.arc(cx - 2, cy - 3, r - 2, Math.PI * 0.75, 0.25, true);
  ctx.fill();
  // Coal, twigs and the scarf going round with it.
  for (let i = 0; i < 4; i++) {
    const a = turn + (i * Math.PI) / 2;
    const px = cx + Math.cos(a) * (r - 6);
    const py = cy + Math.sin(a) * (r - 6);
    if (i === 1) {
      ctx.strokeStyle = '#4a3020';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * 12, py + Math.sin(a) * 12);
      ctx.stroke();
    } else if (i === 3) {
      ctx.fillStyle = '#d23a2a';
      ctx.fillRect(Math.round(px) - 3, Math.round(py) - 2, 6, 4);
    } else {
      ctx.fillStyle = '#2a2a34';
      ctx.fillRect(Math.round(px) - 1, Math.round(py) - 1, 3, 3);
    }
  }
  // Snow thrown up behind it.
  if (b.stage === 'fight') {
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    const back = b.vx > 0 ? -1 : 1;
    for (let i = 0; i < 4; i++) {
      const k = (s.frame + i * 5) % 16;
      ctx.fillRect(cx + back * (r + k), ground - 2 - ((k * (16 - k)) >> 3), 2, 2);
    }
  }
}

/** Beaten: it slumps and melts into a puddle; the bucket and the scarf are
 *  left lying in it. */
function drawSnowDarumaMelting(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cx: number, ground: number): void {
  const k = 1 - b.t / BOSS_DYING_FRAMES;
  const melt = Math.max(0, (k - 0.1) / 0.9);
  // The puddle, spreading.
  ctx.fillStyle = 'rgba(140,190,230,0.75)';
  ctx.beginPath();
  ctx.ellipse(cx, ground - 1, 14 + melt * 24, 2 + melt * 2, 0, 0, Math.PI * 2);
  ctx.fill();
  if (melt < 1) {
    const sy = 1 - melt * 0.92;
    ctx.save();
    ctx.translate(cx + (k < 0.1 ? Math.sin(s.frame) * 1.5 : 0), ground);
    ctx.scale(1 + melt * 0.4, sy);
    ctx.fillStyle = SNOW;
    ctx.beginPath();
    ctx.arc(0, -24, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -54, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = SNOW_DEEP;
    ctx.fillRect(-24, -6, 48, 6);
    ctx.restore();
    // Drips.
    ctx.fillStyle = '#9ad0f0';
    for (let i = 0; i < 5; i++) {
      const dy = ((s.frame * 2 + i * 13) % 30);
      ctx.fillRect(cx - 20 + i * 10, ground - 48 * sy + dy, 1, 2);
    }
  }
  // What it leaves: the bucket on its side, the scarf, two coal eyes.
  const left = Math.min(1, melt * 1.4);
  ctx.globalAlpha = left;
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 24, ground - 11, 16, 11);
  ctx.fillStyle = '#8a5a34';
  ctx.fillRect(cx - 23, ground - 10, 14, 9);
  ctx.fillStyle = '#5a3a20';
  ctx.fillRect(cx - 19, ground - 10, 2, 9);
  ctx.fillRect(cx - 13, ground - 10, 2, 9);
  ctx.fillStyle = '#d23a2a';
  ctx.fillRect(cx + 4, ground - 3, 20, 3);
  ctx.fillRect(cx + 20, ground - 6, 4, 4);
  ctx.fillStyle = '#2a2a34';
  ctx.fillRect(cx - 4, ground - 3, 3, 3);
  ctx.fillRect(cx + 1, ground - 2, 3, 2);
  ctx.globalAlpha = 1;
}

// ── The score panel and the cards ────────────────────────────────────────────

// ── Kite Flight ──────────────────────────────────────────────────────────────

/** Puffs of cloud scattered across a layer that repeats every 512 px: each
 *  is drawn on both sides of the seam so the repeat never shows. */
function wrapPuffs(
  g: CanvasRenderingContext2D, n: number, seed: number, y: number, yVar: number, r: number, rVar: number, fill: string,
): void {
  g.fillStyle = fill;
  for (let i = 0; i < n; i++) {
    const x = hash(seed + i * 3) * LR_VIEW_W;
    const py = y + hash(seed + i * 3 + 1) * yVar;
    const pr = r + hash(seed + i * 3 + 2) * rVar;
    for (const o of [-LR_VIEW_W, 0, LR_VIEW_W]) {
      g.beginPath();
      g.arc(x + o, py, pr, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function buildSkyBackdrop(): Backdrop {
  // A clear afternoon high over the clouds, the sun up ahead.
  const [sky, s] = canvas(LR_VIEW_W, LR_VIEW_H);
  const grad = s.createLinearGradient(0, 0, 0, LR_VIEW_H);
  grad.addColorStop(0, '#2a62c6');
  grad.addColorStop(0.5, '#6aa6e8');
  grad.addColorStop(0.8, '#b8daf4');
  grad.addColorStop(1, '#f4e2c2');
  s.fillStyle = grad;
  s.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  const sun = s.createRadialGradient(436, 50, 6, 436, 50, 76);
  sun.addColorStop(0, 'rgba(255,250,222,0.8)');
  sun.addColorStop(1, 'rgba(255,250,222,0)');
  s.fillStyle = sun;
  s.fillRect(356, 0, 156, 130);
  s.fillStyle = '#fffbe8';
  s.beginPath();
  s.arc(436, 50, 13, 0, Math.PI * 2);
  s.fill();
  // High wisps of cloud.
  for (let i = 0; i < 8; i++) {
    s.fillStyle = 'rgba(255,255,255,0.3)';
    s.beginPath();
    s.ellipse(hash(i + 3101) * LR_VIEW_W, 20 + hash(i + 3102) * 56, 36 + hash(i + 3103) * 44, 1.5 + hash(i + 3104) * 2, 0, 0, Math.PI * 2);
    s.fill();
  }

  // Far peaks standing out of the sea of clouds, banks of cloud round them.
  const [hills, h] = canvas(LR_VIEW_W, LR_VIEW_H);
  for (let i = 0; i < 4; i++) {
    const x = 40 + i * 128 + hash(i + 3201) * 60;
    const top = 96 + hash(i + 3202) * 26;
    const half = 46 + hash(i + 3203) * 30;
    h.fillStyle = '#86a0c6';
    h.beginPath();
    h.moveTo(x - half, 162);
    h.lineTo(x - 6, top + 2);
    h.lineTo(x, top);
    h.lineTo(x + 7, top + 3);
    h.lineTo(x + half, 162);
    h.fill();
    h.fillStyle = '#eef4fc';
    h.beginPath();
    h.moveTo(x - 6, top + 2);
    h.lineTo(x, top);
    h.lineTo(x + 7, top + 3);
    h.lineTo(x + 14, top + 14);
    h.lineTo(x + 5, top + 10);
    h.lineTo(x - 2, top + 15);
    h.lineTo(x - 9, top + 9);
    h.lineTo(x - 15, top + 13);
    h.fill();
  }
  wrapPuffs(h, 30, 3301, 146, 10, 9, 12, '#d6e2f4');
  h.fillStyle = '#d6e2f4';
  h.fillRect(0, 154, LR_VIEW_W, LR_VIEW_H - 154);

  // The sea of clouds: billows lit from above, lilac in their shadows.
  const [near, t] = canvas(LR_VIEW_W, LR_VIEW_H);
  wrapPuffs(t, 34, 3401, 160, 8, 11, 12, '#c4cceb');
  wrapPuffs(t, 34, 3501, 156, 8, 10, 10, '#f6f8ff');
  wrapPuffs(t, 20, 3601, 154, 6, 5, 6, '#ffffff');
  t.fillStyle = '#c4cceb';
  t.fillRect(0, 172, LR_VIEW_W, LR_VIEW_H - 172);
  wrapPuffs(t, 24, 3701, 176, 12, 8, 8, '#d8def4');
  return { sky, hills, near };
}

/** The cloud tops nearest of all, in front of the flyers' feet: drawn once,
 *  scrolled faster than the picture. */
let skyFront: HTMLCanvasElement | null = null;

function drawCloudSea(ctx: CanvasRenderingContext2D, cam: number, t: number): void {
  if (!skyFront) {
    const [c, g] = canvas(LR_VIEW_W, LR_VIEW_H);
    wrapPuffs(g, 26, 3801, 184, 6, 8, 8, '#e4e8fa');
    wrapPuffs(g, 26, 3901, 182, 6, 6, 6, '#ffffff');
    g.fillStyle = '#e4e8fa';
    g.fillRect(0, 188, LR_VIEW_W, 4);
    skyFront = c;
  }
  scrolled(ctx, skyFront, cam * 1.25 + t * 0.25);
}

/** A puff of cloud in the sky (the map's @), flown through. */
function drawCloudPuff(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = '#c8d2ee';
  for (const [dx, dy, r] of [[-12, 4, 7], [-3, 1, 9], [8, 3, 8], [16, 6, 5]] as const) {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy + 1, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  for (const [dx, dy, r] of [[-12, 3, 6], [-3, -1, 8], [8, 2, 7], [16, 5, 4]] as const) {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A bank of cloud the sky's gate stands on. */
function drawGateCloud(ctx: CanvasRenderingContext2D, x: number, groundY: number): void {
  ctx.fillStyle = '#c8d2ee';
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(x + 3 + i * 11, groundY + 4 - (3 - Math.abs(i)) * 2, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(x + 3 + i * 11, groundY + 2 - (3 - Math.abs(i)) * 2, 8, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A flyer's kite: paper in their seat's colour on a bamboo cross, their
 *  seat's crest, a tail of bows streaming out behind, and the strings down
 *  to their hands. Over their head, tilting with how they fly. */
function drawKite(ctx: CanvasRenderingContext2D, s: LrState, p: LrPlayer, seat: number, sx: number, sy: number): void {
  const c = SEAT_COLOURS[seat]!;
  const f = p.face;
  const cx = sx + 8 - f * 3;
  const cy = sy - 7;
  const t = s.frame + seat * 17;
  const tilt = f * 0.14 - Math.max(-0.16, Math.min(0.16, p.vy / 120)) * f + Math.sin(t / 13) * 0.05;
  // The tail.
  const tx = cx - f * 10;
  const ty = cy + 7;
  ctx.strokeStyle = c.dark;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  for (let i = 1; i <= 5; i++) ctx.lineTo(tx - f * i * 5, ty + i * 2 + Math.sin(t / 5 + i) * 2);
  ctx.stroke();
  for (let i = 1; i <= 4; i++) {
    const bx = Math.round(tx - f * i * 5);
    const by = Math.round(ty + i * 2 + Math.sin(t / 5 + i) * 2);
    ctx.fillStyle = i & 1 ? '#fff4e0' : c.light;
    ctx.fillRect(bx - 2, by - 1, 4, 2);
  }
  // The strings down to the hands.
  ctx.strokeStyle = 'rgba(255,244,224,0.8)';
  ctx.beginPath();
  ctx.moveTo(cx - 6, cy + 7);
  ctx.lineTo(sx + 4, sy + 11);
  ctx.moveTo(cx + 6, cy + 7);
  ctx.lineTo(sx + 12, sy + 11);
  ctx.stroke();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  ctx.fillStyle = INK;
  ctx.fillRect(-12, -10, 24, 19);
  ctx.fillStyle = c.main;
  ctx.fillRect(-11, -9, 22, 17);
  ctx.fillStyle = c.light;
  ctx.fillRect(-11, -9, 22, 2);
  ctx.fillStyle = c.dark;
  ctx.fillRect(-11, 6, 22, 2);
  // The bamboo cross behind the paper.
  ctx.strokeStyle = 'rgba(60,30,10,0.45)';
  ctx.beginPath();
  ctx.moveTo(-11, -9);
  ctx.lineTo(11, 8);
  ctx.moveTo(11, -9);
  ctx.lineTo(-11, 8);
  ctx.stroke();
  // The seat's crest: a ring and a dot on a white disc.
  ctx.fillStyle = '#fff4e0';
  ctx.beginPath();
  ctx.arc(0, -1, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = c.dark;
  ctx.beginPath();
  ctx.arc(0, -1, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff4e0';
  ctx.beginPath();
  ctx.arc(0, -1, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = c.main;
  ctx.fillRect(-1, -2, 2, 2);
  ctx.restore();
}

/** A crow: flapping, its beak open once it has turned at someone. */
function drawCrow(ctx: CanvasRenderingContext2D, e: LrEnemy, bx: number, by: number): void {
  const up = (e.t >> 2) & 1;
  ctx.fillStyle = INK;
  ctx.beginPath();
  if (up) {
    ctx.moveTo(bx + 4, by + 4);
    ctx.lineTo(bx + 10, by - 6);
    ctx.lineTo(bx + 13, by - 4);
    ctx.lineTo(bx + 11, by + 4);
  } else {
    ctx.moveTo(bx + 4, by + 5);
    ctx.lineTo(bx + 10, by + 14);
    ctx.lineTo(bx + 13, by + 12);
    ctx.lineTo(bx + 11, by + 5);
  }
  ctx.fill();
  // Body and tail.
  ctx.fillStyle = '#1c1830';
  ctx.beginPath();
  ctx.ellipse(bx + 8, by + 5, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(bx + 12, by + 4);
  ctx.lineTo(bx + 17, by + 2);
  ctx.lineTo(bx + 17, by + 8);
  ctx.fill();
  ctx.fillStyle = '#3c3c64';
  ctx.fillRect(bx + 6, by + 3, 5, 1);
  // Head and beak, looking ahead (left).
  ctx.fillStyle = '#1c1830';
  ctx.beginPath();
  ctx.arc(bx + 2.5, by + 3.5, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c8b070';
  if (e.ground) {
    ctx.fillRect(bx - 4, by + 1, 4, 1);
    ctx.fillRect(bx - 3, by + 4, 3, 1);
    ctx.fillStyle = '#d0404a';
    ctx.fillRect(bx - 2, by + 2, 2, 2);
  } else {
    ctx.beginPath();
    ctx.moveTo(bx, by + 2);
    ctx.lineTo(bx - 4, by + 3.5);
    ctx.lineTo(bx, by + 5);
    ctx.fill();
  }
  ctx.fillStyle = '#fff4e0';
  ctx.fillRect(bx + 1, by + 2, 1, 1);
}

/** A tengu: red face, long nose, white mane, a little black cap, black
 *  wings beating slowly, a fan of white feathers in hand: held up for a
 *  moment before it sweeps it down at the group. */
function drawTengu(ctx: CanvasRenderingContext2D, e: LrEnemy, bx: number, by: number): void {
  const beat = Math.sin(e.t / 6) * 3;
  // Wings.
  ctx.fillStyle = '#16121e';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(bx + 8, by + 9);
    ctx.lineTo(bx + 8 + side * 13, by + 1 - beat);
    ctx.lineTo(bx + 8 + side * 15, by + 8 - beat);
    ctx.lineTo(bx + 8 + side * 11, by + 13 - beat / 2);
    ctx.lineTo(bx + 8 + side * 4, by + 15);
    ctx.fill();
  }
  ctx.fillStyle = '#3a3448';
  for (const side of [-1, 1]) ctx.fillRect(bx + 8 + side * 9 - (side < 0 ? 2 : 0), by + 5 - Math.round(beat), 2, 6);
  // Robe, with the white pompoms of its sash.
  ctx.fillStyle = INK;
  ctx.fillRect(bx + 3, by + 9, 11, 13);
  ctx.fillStyle = '#3a3a8a';
  ctx.fillRect(bx + 4, by + 10, 9, 11);
  ctx.fillStyle = '#5a5ab0';
  ctx.fillRect(bx + 4, by + 10, 9, 2);
  ctx.fillStyle = '#fff4e0';
  ctx.fillRect(bx + 6, by + 13, 2, 2);
  ctx.fillRect(bx + 9, by + 13, 2, 2);
  // Head: the white mane behind, the red face, the nose out in front.
  ctx.fillStyle = '#f4f0ea';
  ctx.beginPath();
  ctx.arc(bx + 10, by + 5, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d8402e';
  ctx.beginPath();
  ctx.arc(bx + 8, by + 5, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(bx - 3, by + 5, 8, 2);
  ctx.fillStyle = '#a82a20';
  ctx.fillRect(bx - 3, by + 6, 8, 1);
  ctx.fillStyle = INK;
  ctx.fillRect(bx + 5, by + 3, 3, 1);
  ctx.fillRect(bx + 4, by + 2, 2, 1);
  ctx.fillStyle = '#fff4e0';
  ctx.fillRect(bx + 6, by + 4, 2, 1);
  ctx.fillStyle = INK;
  ctx.fillRect(bx + 6, by + 4, 1, 1);
  // The little black cap.
  ctx.fillRect(bx + 7, by - 1, 4, 3);
  // The fan: raised for a moment, swept down, or held at its chest.
  const k = e.t % TENGU_FAN;
  const raised = e.ground && e.t > 0 && k >= TENGU_FAN - TENGU_TELL;
  const swept = e.ground && e.t >= TENGU_FAN && k < 10;
  const a = raised ? -2.2 : swept ? 0.5 : -0.9;
  const hx = bx + 3;
  const hy = by + 12;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(a);
  ctx.fillStyle = '#6a4a2a';
  ctx.fillRect(-1, -1, 7, 2);
  for (let i = -2; i <= 2; i++) {
    ctx.save();
    ctx.translate(6, 0);
    ctx.rotate(i * 0.32);
    ctx.fillStyle = INK;
    ctx.fillRect(0, -1.5, 9, 3);
    ctx.fillStyle = '#f6f2ec';
    ctx.fillRect(0, -1, 8, 2);
    ctx.fillStyle = '#b8b4c0';
    ctx.fillRect(6, -1, 2, 2);
    ctx.restore();
  }
  ctx.restore();
  if (swept) {
    // The swoosh of it.
    ctx.strokeStyle = `rgba(255,255,255,${0.7 - k / 15})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hx, hy, 14, Math.PI * 0.6, Math.PI * 1.3);
    ctx.stroke();
  }
}

/** How far past the picture's edges a bolt or a beam is still drawn, px. */
const BOLT_MARGIN = 10;

/** A jagged bolt of lightning straight down from `top` to `bottom` around
 *  `x` (game px), flickering frame to frame; brighter while it `strikes`.
 *  Only the part in the picture is drawn (a peer's save could put its top
 *  anywhere), its jags where they'd be on the whole of it. */
function drawBolt(ctx: CanvasRenderingContext2D, x: number, top: number, bottom: number, t: number, w: number): void {
  const skip = Math.max(0, Math.ceil((-BOLT_MARGIN - top) / 10));
  const from = top + skip * 10;
  const to = Math.min(bottom, LR_VIEW_H + BOLT_MARGIN);
  if (from > to || x < -w - BOLT_MARGIN || x > LR_VIEW_W + w + BOLT_MARGIN) return;
  const seed = (t >> 1) * 7 + Math.round(x);
  const points: [number, number][] = [];
  for (let y = from, i = skip; y < to; y += 10, i++) points.push([x + (hash(seed + i) - 0.5) * w * 0.7, y]);
  points.push([x, to]);
  ctx.strokeStyle = 'rgba(255,240,140,0.4)';
  ctx.lineWidth = w * 0.6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.stroke();
  ctx.strokeStyle = '#fff4a0';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // A splash of light where it meets the clouds.
  if (bottom > to) return;
  ctx.fillStyle = 'rgba(255,248,200,0.6)';
  ctx.beginPath();
  ctx.ellipse(x, bottom, w * 0.9, 3, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** A thundercloud: a dark scowling cloud, flashing inside as it warns,
 *  lightning under it as it strikes. */
function drawStormCloud(ctx: CanvasRenderingContext2D, e: LrEnemy, bx: number, by: number): void {
  const phase = cloudPhase(e);
  const flash = phase === 'strike' || (phase === 'warn' && (e.t >> 2) & 1);
  const shade = flash ? '#6e7296' : '#40445e';
  const body = flash ? '#a4a8c8' : '#626682';
  const top = flash ? '#d0d4ec' : '#7c809e';
  ctx.fillStyle = shade;
  ctx.fillRect(bx + 3, by + 9, 34, 8);
  for (const [dx, dy, r] of [[7, 10, 7], [17, 6, 9], [28, 7, 8], [35, 11, 5]] as const) {
    ctx.beginPath();
    ctx.arc(bx + dx, by + dy + 1, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = body;
  for (const [dx, dy, r] of [[7, 9, 6], [17, 5, 8], [28, 6, 7], [35, 10, 4]] as const) {
    ctx.beginPath();
    ctx.arc(bx + dx, by + dy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = top;
  ctx.fillRect(bx + 12, by + 1, 8, 1);
  ctx.fillRect(bx + 24, by + 2, 6, 1);
  // A scowl.
  ctx.fillStyle = phase === 'calm' ? INK : '#fff07a';
  ctx.fillRect(bx + 13, by + 9, 4, 1);
  ctx.fillRect(bx + 22, by + 9, 4, 1);
  ctx.fillStyle = INK;
  ctx.fillRect(bx + 12, by + 7, 4, 1);
  ctx.fillRect(bx + 23, by + 7, 4, 1);
  if (phase === 'warn') {
    // Crackling underneath.
    ctx.strokeStyle = '#fff07a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const k = (e.t >> 1) & 3;
    ctx.moveTo(bx + 14 + k * 3, by + 16);
    ctx.lineTo(bx + 17 + k * 3, by + 20);
    ctx.lineTo(bx + 15 + k * 3, by + 21);
    ctx.lineTo(bx + 19 + k * 3, by + 25);
    ctx.stroke();
  }
}

/** The thunderclouds' lightning, in front of the flyers. */
function drawCloudBolts(ctx: CanvasRenderingContext2D, s: LrState, cam: number): void {
  for (const e of s.enemies) {
    const bolt = cloudBolt(e);
    if (!bolt) continue;
    drawBolt(ctx, (bolt.x + bolt.w / 2) / SUB - cam, bolt.y / SUB, (bolt.y + bolt.h) / SUB, s.frame + e.x, BOLT_W / SUB);
  }
}

/** A tengu's gale, its leaves, the Thunder Drummer's sparks, and a bolt it
 *  called down (a crackle at the top, a flicker down its line, then the
 *  strike). */
function drawSkyShot(ctx: CanvasRenderingContext2D, sh: LrShot, s: LrState, cam: number): void {
  const { w, h } = shotBox(sh.kind);
  const x = sh.x / SUB - cam;
  const y = sh.y / SUB;
  const W = w / SUB;
  const H = h / SUB;
  if (sh.kind === 'gale') {
    const fade = Math.min(1, sh.t / 20, (GALE_FRAMES - sh.t + 4) / 10);
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(240,248,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(x + W / 2, y + H / 2, W / 2, H / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      const ly = y + 6 + i * 9 + Math.sin((s.frame + i * 9) / 4) * 2;
      const lx = x + 2 + ((s.frame * 2 + i * 7) % 8);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.quadraticCurveTo(lx + W * 0.4, ly - 5, lx + W * 0.8, ly);
      ctx.stroke();
    }
    drawLeaf(ctx, x + 6 + ((s.frame >> 1) % 12), y + 12, s.frame / 4, 0.8);
    drawLeaf(ctx, x + 16 - ((s.frame >> 1) % 10), y + 28, -s.frame / 5, 0.8);
    ctx.globalAlpha = 1;
    return;
  }
  if (sh.kind === 'leaf') {
    drawLeaf(ctx, x + W / 2, y + H / 2, s.frame / 3 + sh.vy, 1.4);
    return;
  }
  if (sh.kind === 'spark') {
    const cx = x + W / 2;
    const cy = y + H / 2;
    ctx.fillStyle = 'rgba(255,230,90,0.35)';
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd83a';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 1, cy - 1, 2, 2);
    ctx.strokeStyle = '#fff6b0';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const a = hash(s.frame * 3 + i + Math.round(sh.x)) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 4, cy + Math.sin(a) * 4);
      ctx.lineTo(cx + Math.cos(a + 0.3) * 8, cy + Math.sin(a + 0.3) * 8);
      ctx.stroke();
    }
    return;
  }
  // A bolt: warning, then the strike.
  const cx = x + W / 2;
  if (sh.t > BOLT_STRIKE) {
    const k = 1 - (sh.t - BOLT_STRIKE) / BOLT_WARN;
    ctx.globalAlpha = 0.25 + 0.35 * k * ((s.frame >> 1) & 1);
    ctx.strokeStyle = '#fff4a0';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.lineTo(cx, y + H);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff07a';
    const r = 2 + k * 4;
    ctx.beginPath();
    ctx.arc(cx, y + 2, r, 0, Math.PI * 2);
    ctx.fill();
    // Where it will land, a glow on the clouds.
    ctx.fillStyle = `rgba(255,240,140,${0.25 + 0.3 * k})`;
    ctx.beginPath();
    ctx.ellipse(cx, y + H, 6 + k * 4, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  drawBolt(ctx, cx, y, y + H, s.frame + Math.round(sh.x), W);
}

const STORM = '#4c5072';
const STORM_SHADE = '#363a56';
const STORM_LIT = '#7076a0';

/** The Thunder Drummer: a great scowling storm cloud with horns, a hoop of
 *  six drums turning round it and a drumstick in each little cloud of a
 *  fist. It drums (a drum flashes as each beat calls a bolt down), charges
 *  its beam (its mouth glowing), rains (dark streaks under it, the hoop
 *  spinning), sags winded (eyes spinning, smoke), and blows away when it's
 *  beaten. Its storm crackles round it while no star can land. */
function drawThunderDrummer(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number): void {
  if (b.stage === 'wait' || b.stage === 'done') return;
  const { w, h } = bossBox('thunder');
  const W = w / SUB;
  const H = h / SUB;
  const x = Math.round(b.x / SUB) - cam;
  const y = Math.round(b.y / SUB);
  const cx = x + W / 2;
  const cy = y + H / 2;
  const t = s.frame;
  const fight = b.stage === 'fight';
  const dying = b.stage === 'dying' ? 1 - b.t / BOSS_DYING_FRAMES : 0;
  const beating = fight && b.move === 'beat' && BEATS.some((k) => b.t <= k && b.t > k - 8);
  const winded = fight && b.move === 'dazed';
  // Its mouth, from its middle: where the rules send its sparks and beam.
  const mx = THUNDER_MOUTH_X - W / 2;
  const my = THUNDER_MOUTH_Y - H / 2;
  if (fight && b.move === 'rain') {
    // Rain streaking down from under it.
    ctx.strokeStyle = 'rgba(80,96,150,0.55)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 14; i++) {
      const rx = x + 4 + ((i * 37 + t * 3) % (W - 8));
      const ry = y + H - 6 + ((i * 23 + t * 6) % 60);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 2, ry + 7);
      ctx.stroke();
    }
  }
  ctx.save();
  ctx.translate(cx, cy);
  if (dying > 0) {
    ctx.globalAlpha = Math.max(0, 1 - dying * 1.1);
    ctx.translate(dying * 30, -dying * 40);
    ctx.scale(1 - dying * 0.5, 1 - dying * 0.5);
  }
  // The hoop of drums, turning behind it.
  const spin = t / (fight && b.move === 'rain' ? 10 : 40) + (dying > 0 ? dying * 6 : 0);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(0, 0, 38, 33, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#c0902e';
  ctx.lineWidth = 2;
  ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const a = spin + (i * Math.PI) / 3;
    const dx = Math.cos(a) * 38;
    const dy = Math.sin(a) * 33;
    const lit = beating && i === Math.floor(b.t / 8) % 6;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(dx, dy, 7, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = lit ? '#fff4c0' : '#c4382a';
    ctx.beginPath();
    ctx.ellipse(dx, dy, 6, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = lit ? '#ffffff' : '#f2e2bc';
    ctx.beginPath();
    ctx.ellipse(dx, dy, 3.5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e0b040';
    ctx.fillRect(dx - 6, dy - 0.5, 1, 1);
    ctx.fillRect(dx + 5, dy - 0.5, 1, 1);
  }
  // The storm cloud itself.
  const puffs: readonly (readonly [number, number, number])[] = [
    [-18, 4, 13], [-6, -8, 15], [10, -6, 14], [20, 6, 12], [0, 10, 14], [-14, 14, 9], [14, 16, 9],
  ];
  ctx.fillStyle = STORM_SHADE;
  for (const [dx, dy, r] of puffs) {
    ctx.beginPath();
    ctx.arc(dx, dy + 2, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = STORM;
  for (const [dx, dy, r] of puffs) {
    ctx.beginPath();
    ctx.arc(dx, dy, r - 1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = STORM_LIT;
  for (const [dx, dy, r] of puffs.slice(0, 4)) {
    ctx.beginPath();
    ctx.arc(dx - 2, dy - r * 0.45, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  // Horns.
  ctx.fillStyle = '#f2e6b0';
  ctx.beginPath();
  ctx.moveTo(-14, -18);
  ctx.lineTo(-20, -30);
  ctx.lineTo(-9, -21);
  ctx.moveTo(6, -19);
  ctx.lineTo(10, -31);
  ctx.lineTo(13, -18);
  ctx.fill();
  // The face, looking at the group (left).
  if (winded || dying > 0) {
    // Dizzy: spirals for eyes, mouth hanging open.
    ctx.strokeStyle = '#fff4e0';
    ctx.lineWidth = 1.2;
    for (const ex of [-14, 0]) {
      ctx.beginPath();
      for (let k = 0; k < 14; k++) {
        const a = k * 0.9 + t / 6;
        const r = k * 0.35;
        if (k === 0) ctx.moveTo(ex + Math.cos(a) * r, -4 + Math.sin(a) * r);
        else ctx.lineTo(ex + Math.cos(a) * r, -4 + Math.sin(a) * r);
      }
      ctx.stroke();
    }
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(mx, my, 6, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const glare = fight && (b.move === 'zap' || beating) ? '#fff07a' : '#ffd83a';
    for (const ex of [-15, -1]) {
      ctx.fillStyle = '#fff4e0';
      ctx.beginPath();
      ctx.ellipse(ex, -4, 5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = glare;
      ctx.beginPath();
      ctx.arc(ex - 2, -3, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.fillRect(ex - 3, -4, 2, 2);
    }
    // Heavy brows, angled down to the middle.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-21, -12);
    ctx.lineTo(-10, -8);
    ctx.moveTo(-6, -8);
    ctx.lineTo(5, -12);
    ctx.stroke();
    // The mouth: a toothy grin, wide open and glowing while it charges.
    const charging = fight && b.move === 'zap';
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(mx, my, charging ? 9 : 10, charging ? 6 : 4, 0, 0, Math.PI * 2);
    ctx.fill();
    if (charging) {
      const k = Math.min(1, (ZAP_FRAMES - b.t) / ZAP_CHARGE);
      ctx.fillStyle = `rgba(255,244,160,${0.4 + 0.6 * k})`;
      ctx.beginPath();
      ctx.ellipse(mx, my, 4 + 4 * k, 2 + 3 * k, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#fff4e0';
      for (let k = 0; k < 4; k++) ctx.fillRect(mx - 7 + k * 4, my - 3, 2, 2);
    }
  }
  // Its fists, little clouds, each with a drumstick: down on a beat.
  for (const side of [-1, 1]) {
    const fx = side * 30;
    const fy = 18 + (beating ? 4 : -2) + Math.sin(t / 9 + side) * 1.5;
    ctx.strokeStyle = '#7a4a22';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + side * 6, fy - (beating ? 2 : 12));
    ctx.stroke();
    ctx.fillStyle = STORM;
    ctx.beginPath();
    ctx.arc(fx, fy, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (fight && b.hurt > 0 && (t >> 1) & 1) {
    // A blow: it flashes white.
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, W / 2, H / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (fight && (b.move === 'beat' || b.move === 'rain')) {
    // Its storm crackles round it: no star gets through.
    ctx.strokeStyle = 'rgba(255,240,140,0.85)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const a = hash(t * 5 + i) * Math.PI * 2;
      const r = 30;
      let px = cx + Math.cos(a) * r;
      let py = cy + Math.sin(a) * r * 0.8;
      ctx.beginPath();
      ctx.moveTo(px, py);
      for (let k = 0; k < 3; k++) {
        px += Math.cos(a + (hash(t + i * 7 + k) - 0.5) * 2) * 5;
        py += Math.sin(a + (hash(t + i * 11 + k) - 0.5) * 2) * 5;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
  if (winded) {
    // Smoke rising off it.
    ctx.fillStyle = 'rgba(200,204,220,0.5)';
    for (let i = 0; i < 3; i++) {
      const k = (t / 2 + i * 13) % 40;
      ctx.beginPath();
      ctx.arc(cx - 10 + i * 10 + Math.sin((t + i * 20) / 10) * 3, y - k * 0.6, 3 + k / 10, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** The Thunder Drummer's beam: along its height from its mouth to the
 *  picture's left edge, crackling. Only the part in the picture is drawn
 *  (a peer's save could put the Drummer anywhere), its crackle where it'd
 *  be on the whole of it. */
function drawThunderBeam(ctx: CanvasRenderingContext2D, s: LrState, cam: number): void {
  const beam = thunderBeam(s);
  if (!beam) return;
  const mouth = (beam.x + beam.w) / SUB - cam;
  const skip = Math.max(0, Math.ceil((mouth - LR_VIEW_W - BOLT_MARGIN) / 8));
  const x0 = Math.max(beam.x / SUB - cam, -BOLT_MARGIN);
  const x1 = mouth - skip * 8;
  if (x1 < x0) return;
  const mid = (beam.y + beam.h / 2) / SUB;
  const half = beam.h / SUB / 2;
  const t = s.frame;
  ctx.fillStyle = 'rgba(255,236,120,0.35)';
  ctx.fillRect(x0, mid - half, x1 - x0, half * 2);
  ctx.fillStyle = 'rgba(255,248,190,0.7)';
  ctx.fillRect(x0, mid - half / 2, x1 - x0, half);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let px = x1, i = skip; px >= x0; px -= 8, i++) {
    const py = mid + (hash(t * 13 + i) - 0.5) * half * 1.2;
    if (i === skip) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

// ── The Clockwork Castle ─────────────────────────────────────────────────────

const LACQUER = '#7a2418';
const LACQUER_DARK = '#4a140e';
const BRASS = '#c8963a';
const BRASS_LIT = '#f0c868';
const BRASS_DARK = '#7a5420';
const IRON = '#3e3e4c';
const IRON_LIT = '#70707e';
const ARMOUR = '#8a2a1c';
const ARMOUR_DARK = '#5a1a12';
const ARMOUR_LIT = '#b8442c';

/** A gear: `teeth` teeth round a wheel of radius `r`, turned `a`, with
 *  `hole` showing through its hub and spokes. */
function gear(
  g: CanvasRenderingContext2D, x: number, y: number, r: number, teeth: number, a: number, fill: string, hole: string,
): void {
  const step = Math.PI / teeth;
  g.fillStyle = fill;
  g.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const rr = i % 2 === 0 ? r : r * 0.8;
    const a0 = a + i * step - step / 2;
    const a1 = a0 + step;
    if (i === 0) g.moveTo(x + Math.cos(a0) * rr, y + Math.sin(a0) * rr);
    else g.lineTo(x + Math.cos(a0) * rr, y + Math.sin(a0) * rr);
    g.lineTo(x + Math.cos(a1) * rr, y + Math.sin(a1) * rr);
  }
  g.closePath();
  g.fill();
  g.fillStyle = hole;
  g.beginPath();
  g.arc(x, y, r * 0.2, 0, Math.PI * 2);
  g.fill();
  if (r < 6) return;
  for (let k = 0; k < 4; k++) {
    const ang = a + (k * Math.PI) / 2 + Math.PI / 4;
    g.beginPath();
    g.arc(x + Math.cos(ang) * r * 0.5, y + Math.sin(ang) * r * 0.5, r * 0.17, 0, Math.PI * 2);
    g.fill();
  }
}

function buildCastleBackdrop(): Backdrop {
  // The castle's inner wall at night, and a high round window with the
  // moon in it: fixed behind everything.
  const [sky, s] = canvas(LR_VIEW_W, LR_VIEW_H);
  const grad = s.createLinearGradient(0, 0, 0, LR_VIEW_H);
  grad.addColorStop(0, '#0c0612');
  grad.addColorStop(0.6, '#1c1020');
  grad.addColorStop(1, '#2c1a1c');
  s.fillStyle = grad;
  s.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  for (let i = 0; i < 40; i++) {
    s.fillStyle = 'rgba(255,220,190,0.05)';
    s.fillRect(Math.floor(hash(i + 4101) * LR_VIEW_W), Math.floor(hash(i + 4201) * LR_VIEW_H), 1, 3);
  }
  const glow = s.createRadialGradient(410, 46, 6, 410, 46, 60);
  glow.addColorStop(0, 'rgba(170,190,255,0.22)');
  glow.addColorStop(1, 'rgba(170,190,255,0)');
  s.fillStyle = glow;
  s.fillRect(330, 0, 160, 120);
  s.fillStyle = INK;
  s.beginPath();
  s.arc(410, 46, 25, 0, Math.PI * 2);
  s.fill();
  s.fillStyle = '#26305a';
  s.beginPath();
  s.arc(410, 46, 22, 0, Math.PI * 2);
  s.fill();
  s.fillStyle = '#f2ecd0';
  s.beginPath();
  s.arc(416, 40, 10, 0, Math.PI * 2);
  s.fill();
  s.fillStyle = INK;
  for (const d of [-11, 0, 11]) {
    s.fillRect(410 + d - 1, 24, 2, 44);
    s.fillRect(388, 46 + d - 1, 44, 2);
  }

  // Far off in the dark: the great gears of the castle's works. Repeating.
  const [hills, h] = canvas(LR_VIEW_W, LR_VIEW_H);
  const far: readonly (readonly [number, number, number, number])[] = [
    [60, 74, 46, 16], [146, 36, 26, 10], [226, 100, 40, 14], [336, 56, 50, 18], [446, 108, 32, 12], [500, 30, 22, 9],
  ];
  for (const [x, y, r, n] of far) {
    for (const dx of [-LR_VIEW_W, 0, LR_VIEW_W]) gear(h, x + dx, y, r, n, hash(x) * Math.PI, '#261818', '#120a10');
  }
  h.fillStyle = '#1a1014';
  h.fillRect(0, 140, LR_VIEW_W, LR_VIEW_H - 140);

  // Nearer: wooden pillars, a beam along the top, paper screens between
  // them and banners with the castle's gear crest. Repeating.
  const [near, n] = canvas(LR_VIEW_W, LR_VIEW_H);
  for (let x = 0; x < LR_VIEW_W; x += 128) {
    // A paper screen between this pillar and the next.
    n.fillStyle = '#3a2a24';
    n.fillRect(x + 14, 104, 114, 56);
    n.fillStyle = '#c8b894';
    n.fillRect(x + 16, 106, 110, 52);
    n.fillStyle = '#8a7258';
    for (let gx = x + 16; gx < x + 126; gx += 11) n.fillRect(gx, 106, 1, 52);
    for (let gy = 106; gy < 158; gy += 13) n.fillRect(x + 16, gy, 110, 1);
    n.fillStyle = 'rgba(255,200,120,0.18)';
    n.fillRect(x + 16, 106, 110, 52);
    // A banner hanging from the beam.
    const bx = x + 60;
    n.fillStyle = INK;
    n.fillRect(bx - 1, 30, 22, 48);
    n.fillStyle = '#26305a';
    n.fillRect(bx, 31, 20, 44);
    n.fillStyle = '#1a2244';
    n.fillRect(bx, 70, 20, 5);
    gear(n, bx + 10, 48, 7, 8, 0.2, '#f2ecd0', '#26305a');
    // The pillar.
    n.fillStyle = INK;
    n.fillRect(x, 20, 16, 140);
    n.fillStyle = '#5a2418';
    n.fillRect(x + 1, 20, 14, 140);
    n.fillStyle = '#7a3622';
    n.fillRect(x + 3, 20, 3, 140);
    n.fillStyle = BRASS_DARK;
    n.fillRect(x + 1, 150, 14, 3);
    n.fillRect(x + 1, 40, 14, 2);
  }
  n.fillStyle = INK;
  n.fillRect(0, 18, LR_VIEW_W, 12);
  n.fillStyle = '#4a1c12';
  n.fillRect(0, 19, LR_VIEW_W, 9);
  n.fillStyle = '#6a2a1a';
  n.fillRect(0, 19, LR_VIEW_W, 2);
  for (let x = 8; x < LR_VIEW_W; x += 32) {
    n.fillStyle = BRASS;
    n.fillRect(x, 22, 3, 3);
  }
  return { sky, hills, near };
}

/** Gears turning on the castle's walls behind the play, meshing in pairs. */
function drawCastleGears(ctx: CanvasRenderingContext2D, cam: number, t: number): void {
  const span = 384;
  const first = Math.floor((cam - 80) / span);
  for (let k = first; k * span < cam + LR_VIEW_W + 80; k++) {
    const x = k * span + 200 + Math.floor(hash(k + 4301) * 90) - cam;
    const y = 58 + Math.floor(hash(k + 4401) * 20);
    gear(ctx, x, y, 20, 12, t / 90, '#4a3420', '#1c1018');
    gear(ctx, x + 29, y + 14, 12, 8, -t / 54 + 0.2, '#5a4026', '#1c1018');
    ctx.fillStyle = BRASS_DARK;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.arc(x + 29, y + 14, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Is a player standing on the plate at this tile? */
function plateDown(s: LrState, col: number, row: number): boolean {
  return s.players.some((p) => isUp(p) && p.ground && p.y + LR_PLAYER_H === row * LR_TILE * SUB
    && Math.floor((p.x + LR_PLAYER_W / 2) / (LR_TILE * SUB)) === col);
}

/** The castle's turning walls: a lacquered panel in an iron frame with a
 *  brass UP plaque, turning edge-on and round while it spins. */
function drawRevolvers(ctx: CanvasRenderingContext2D, s: LrState, lv: LrLevel, cam: number, t: number): void {
  lv.revolvers.forEach((r, i) => {
    const x = r.col * LR_TILE - cam;
    if (x < -24 || x > LR_VIEW_W + 8) return;
    const top = r.top * LR_TILE;
    const h = (r.bottom + 1 - r.top) * LR_TILE;
    const spin = s.spins[i] ?? 0;
    const k = spin > 0 ? 1 - spin / SPIN_FRAMES : 0;
    const cx = x + LR_TILE / 2;
    const half = Math.max(1, 7 * Math.abs(Math.cos(Math.PI * k)));
    // Its head beam and the pin it turns on.
    ctx.fillStyle = INK;
    ctx.fillRect(cx - 10, top - 5, 20, 5);
    ctx.fillStyle = IRON;
    ctx.fillRect(cx - 9, top - 4, 18, 3);
    ctx.fillStyle = IRON_LIT;
    ctx.fillRect(cx - 9, top - 4, 18, 1);
    // The panel.
    ctx.fillStyle = INK;
    ctx.fillRect(cx - half - 1, top, half * 2 + 2, h);
    ctx.fillStyle = k > 0.5 ? LACQUER_DARK : LACQUER;
    ctx.fillRect(cx - half, top + 1, half * 2, h - 2);
    ctx.fillStyle = 'rgba(255,190,150,0.25)';
    ctx.fillRect(cx - half, top + 1, Math.max(1, half / 3), h - 2);
    if (half > 4) {
      ctx.fillStyle = BRASS;
      for (let y = top + 5; y < top + h - 3; y += 10) {
        ctx.fillRect(cx - half + 1, y, 2, 2);
        ctx.fillRect(cx + half - 3, y, 2, 2);
      }
      gear(ctx, cx, top + 16, 4.5, 8, t / 40, BRASS_LIT, LACQUER_DARK);
      // The plaque: UP turns it.
      const py = top + h - 34;
      ctx.fillStyle = INK;
      ctx.fillRect(cx - 6, py - 1, 12, 13);
      ctx.fillStyle = BRASS;
      ctx.fillRect(cx - 5, py, 10, 11);
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.moveTo(cx, py + 2);
      ctx.lineTo(cx + 3, py + 6);
      ctx.lineTo(cx - 3, py + 6);
      ctx.fill();
      ctx.fillRect(cx - 1, py + 6, 2, 3);
    }
    if (spin > 0) {
      // Air stirred by its turn.
      ctx.strokeStyle = `rgba(255,236,200,${0.5 * (1 - k)})`;
      ctx.lineWidth = 1;
      for (const dy of [-18, 0, 18]) {
        ctx.beginPath();
        ctx.ellipse(cx, top + h / 2 + dy, 12, 5, 0, Math.PI * (0.1 + k * 2), Math.PI * (0.7 + k * 2));
        ctx.stroke();
      }
    }
  });
}

/** The castle's portcullises: an iron grille wound up into its housing as
 *  it opens, and over it a lamp for each plate it wants, lit for each one
 *  stood on (green while it's up). */
function drawPortcullises(ctx: CanvasRenderingContext2D, s: LrState, lv: LrLevel, cam: number, t: number): void {
  lv.doors.forEach((d, i) => {
    const x = d.col * LR_TILE - cam;
    if (x < -24 || x > LR_VIEW_W + 8) return;
    const top = d.top * LR_TILE;
    const h = (d.bottom + 1 - d.top) * LR_TILE;
    const lift = (s.lifts[i] ?? 0) / GATE_LIFT;
    // Its posts.
    ctx.fillStyle = INK;
    ctx.fillRect(x - 3, top - 2, 4, h + 2);
    ctx.fillRect(x + LR_TILE - 1, top - 2, 4, h + 2);
    ctx.fillStyle = '#4a2a1a';
    ctx.fillRect(x - 2, top - 2, 2, h + 2);
    ctx.fillRect(x + LR_TILE, top - 2, 2, h + 2);
    // The grille, wound up by its lift.
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, top, LR_TILE, h);
    ctx.clip();
    const gy = top - Math.round(lift * h);
    ctx.fillStyle = 'rgba(10,6,14,0.35)';
    ctx.fillRect(x, gy, LR_TILE, h);
    for (const bx of [1, 6, 11]) {
      ctx.fillStyle = INK;
      ctx.fillRect(x + bx, gy, 4, h);
      ctx.fillStyle = IRON;
      ctx.fillRect(x + bx + 1, gy, 2, h - 3);
      ctx.fillStyle = IRON_LIT;
      ctx.fillRect(x + bx + 1, gy, 1, h - 3);
      // Its spike at the foot.
      ctx.fillStyle = IRON_LIT;
      ctx.beginPath();
      ctx.moveTo(x + bx, gy + h - 4);
      ctx.lineTo(x + bx + 2, gy + h);
      ctx.lineTo(x + bx + 4, gy + h - 4);
      ctx.fill();
    }
    for (let by = gy + 8; by < gy + h - 6; by += 16) {
      ctx.fillStyle = INK;
      ctx.fillRect(x, by, LR_TILE, 4);
      ctx.fillStyle = IRON;
      ctx.fillRect(x, by + 1, LR_TILE, 2);
    }
    ctx.restore();
    // Its housing.
    ctx.fillStyle = INK;
    ctx.fillRect(x - 5, top - 14, LR_TILE + 10, 13);
    ctx.fillStyle = '#4a2a1a';
    ctx.fillRect(x - 4, top - 13, LR_TILE + 8, 11);
    ctx.fillStyle = IRON;
    ctx.fillRect(x - 4, top - 13, LR_TILE + 8, 2);
    ctx.fillRect(x - 4, top - 4, LR_TILE + 8, 2);
    // Its lamps.
    const { need, down } = gateWants(s, lv, i);
    const lamps = Math.max(1, need);
    const up = lift >= 1;
    for (let k = 0; k < lamps; k++) {
      const lx = x + LR_TILE / 2 + (lamps === 1 ? 0 : k === 0 ? -4 : 4);
      const lit = up || k < down;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(lx, top - 8, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = up ? '#7af07a' : lit ? '#ffd36a' : '#3a2418';
      ctx.beginPath();
      ctx.arc(lx, top - 8, 2, 0, Math.PI * 2);
      ctx.fill();
      if (lit && ((t >> 3) & 1 || up)) {
        ctx.fillStyle = up ? 'rgba(122,240,122,0.3)' : 'rgba(255,211,106,0.3)';
        ctx.beginPath();
        ctx.arc(lx, top - 8, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

/** Runs of spears: their tips rattling in the slots as a warning, then
 *  thrust up out of the floor. */
function drawSpears(ctx: CanvasRenderingContext2D, s: LrState, lv: LrLevel, cam: number, t: number): void {
  const most = SPEAR_H / SUB;
  lv.spears.forEach((run, i) => {
    const x0 = run.col * LR_TILE - cam;
    const x1 = (run.end + 1) * LR_TILE - cam;
    if (x1 < -8 || x0 > LR_VIEW_W + 8) return;
    const floor = run.row * LR_TILE;
    const { phase, t: k } = spearPhase(s, i);
    let reach = 0;
    // The warning: the tips peep out and rattle, higher as they're about to come.
    if (phase === 'warn') reach = k > SPEAR_WARN - 12 ? 5 + ((t >> 1) & 1) : 2 + ((t >> 2) & 1);
    else if (phase === 'up') reach = Math.min(most, (k + 1) * 6, (SPEAR_UP - k) * 5);
    if (reach <= 0) return;
    for (let x = x0 + 2; x < x1; x += 5) {
      const jig = phase === 'warn' ? ((t + x) >> 1) & 1 : 0;
      ctx.fillStyle = INK;
      ctx.fillRect(x, floor - reach, 3, reach);
      ctx.fillStyle = '#8a8a98';
      ctx.fillRect(x + 1, floor - reach + 3, 1, Math.max(0, reach - 3));
      ctx.fillStyle = '#e8eef8';
      ctx.beginPath();
      ctx.moveTo(x, floor - reach + 4 + jig);
      ctx.lineTo(x + 1.5, floor - reach - 1 + jig);
      ctx.lineTo(x + 3, floor - reach + 4 + jig);
      ctx.fill();
    }
    if (phase === 'up' && k < 6) {
      ctx.fillStyle = `rgba(255,255,255,${0.4 - k * 0.06})`;
      ctx.fillRect(x0, floor - most - 2, x1 - x0, most + 2);
    }
  });
}

/** The wind-up key in a clockwork back, seen side on: a shaft out of
 *  (x, y) toward -x, and its bow turning about it. */
function drawKey(ctx: CanvasRenderingContext2D, x: number, y: number, turn: number, flash: boolean): void {
  const c = Math.cos(turn);
  ctx.fillStyle = INK;
  ctx.fillRect(x - 11, y - 2, 12, 4);
  ctx.fillStyle = flash ? '#fff4e0' : BRASS;
  ctx.fillRect(x - 10, y - 1, 11, 2);
  for (const side of [-1, 1]) {
    const ly = y + side * 6 * Math.abs(c);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(x - 14, ly, 4, Math.max(1, 5 * Math.abs(c)), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = flash ? '#fff4e0' : c * side > 0 ? BRASS_LIT : BRASS;
    ctx.beginPath();
    ctx.ellipse(x - 14, ly, 3, Math.max(0.5, 4 * Math.abs(c)), 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A katana from the hand at (hx, hy), its blade along `angle`. */
function drawKatana(ctx: CanvasRenderingContext2D, hx: number, hy: number, angle: number, flash: boolean): void {
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(angle);
  ctx.fillStyle = INK;
  ctx.fillRect(-8, -2, 42, 4);
  ctx.fillStyle = '#2a1a1a';
  ctx.fillRect(-7, -1, 7, 2);
  ctx.fillStyle = '#f2ecd0';
  for (let k = -6; k < 0; k += 2) ctx.fillRect(k, -1, 1, 1);
  ctx.fillStyle = BRASS;
  ctx.fillRect(0, -3, 2, 6);
  ctx.fillStyle = flash ? '#ffffff' : '#c8d2e2';
  ctx.fillRect(2, -1, 31, 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(2, 0, 30, 1);
  ctx.restore();
}

/** The Wind-up Samurai: lacquered armour, a horned helmet, a mask with
 *  lamp eyes, a long sword, and the great key turning in its back. */
function drawWindUpSamurai(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number): void {
  if (b.stage === 'wait' || b.stage === 'done') return;
  const W = bossBox('samurai').w / SUB;
  const ground = (LR_ROWS - 2) * LR_TILE;
  const cx = Math.round(b.x / SUB) - cam + W / 2;
  const t = s.frame;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, ground, 22, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  if (b.stage === 'dying') {
    drawSamuraiFalling(ctx, b, cx, ground);
    return;
  }
  const fight = b.stage === 'fight';
  const move = fight ? b.move : 'march';
  const flash = b.hurt > 0 && ((t >> 1) & 1) === 1;
  const marching = move === 'march';
  const step = marching ? Math.sin((t / CLANK_EVERY) * Math.PI) : 0;
  const slump = move === 'dazed' ? Math.min(1, (RUNDOWN_FRAMES - b.t) / 16)
    : move === 'wind' ? Math.max(0, 1 - (WIND_FRAMES - b.t) / 40) : 0;
  const raise = move === 'raise' ? Math.min(1, (RAISE_FRAMES - b.t) / 10) : 0;
  const armour = flash ? '#fff4e0' : ARMOUR;
  ctx.save();
  ctx.translate(cx, ground);
  ctx.scale(b.face, 1);
  // Its legs: iron greaves and black boots, one up for each clanking step.
  for (const side of [-1, 1]) {
    const lift = Math.max(0, step * side) * 4;
    const lx = side * 7;
    ctx.fillStyle = INK;
    ctx.fillRect(lx - 5, -23 - lift, 10, 23);
    ctx.fillStyle = flash ? '#fff4e0' : IRON;
    ctx.fillRect(lx - 4, -22 - lift, 8, 16);
    ctx.fillStyle = IRON_LIT;
    ctx.fillRect(lx - 4, -22 - lift, 8, 1);
    ctx.fillRect(lx - 4, -14 - lift, 8, 1);
    ctx.fillStyle = '#1a1418';
    ctx.fillRect(lx - 5, -5 - lift, 11, 5);
  }
  // From the hips up it slumps forward as its spring runs down.
  ctx.save();
  ctx.translate(0, -22);
  ctx.rotate(slump * 0.32 - raise * 0.1);
  // The key in its back: turning as it goes, fast while it winds, still
  // once run down.
  const turn = move === 'dazed' ? 0.5 : move === 'wind' ? t / 3 : t / 12;
  drawKey(ctx, -14, -26, turn, flash);
  // The skirt of plates.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-20, 1);
  ctx.lineTo(20, 1);
  ctx.lineTo(16, -13);
  ctx.lineTo(-16, -13);
  ctx.fill();
  ctx.fillStyle = armour;
  ctx.beginPath();
  ctx.moveTo(-18, 0);
  ctx.lineTo(18, 0);
  ctx.lineTo(15, -12);
  ctx.lineTo(-15, -12);
  ctx.fill();
  ctx.fillStyle = ARMOUR_DARK;
  for (const y of [-8, -4]) ctx.fillRect(-17, y, 34, 1);
  ctx.fillRect(-1, -12, 2, 12);
  ctx.fillStyle = BRASS_LIT;
  for (let x = -14; x <= 14; x += 4) {
    ctx.fillRect(x, -10, 1, 1);
    ctx.fillRect(x + 1, -6, 1, 1);
    ctx.fillRect(x, -2, 1, 1);
  }
  // The chest, laced in gold, the castle's gear crest on it.
  ctx.fillStyle = INK;
  ctx.fillRect(-15, -36, 30, 25);
  ctx.fillStyle = armour;
  ctx.fillRect(-14, -35, 28, 23);
  ctx.fillStyle = flash ? '#fff4e0' : ARMOUR_LIT;
  ctx.fillRect(-14, -35, 28, 2);
  ctx.fillStyle = ARMOUR_DARK;
  for (const y of [-29, -23, -17]) ctx.fillRect(-14, y, 28, 1);
  ctx.fillStyle = BRASS_LIT;
  for (let x = -12; x <= 12; x += 3) {
    ctx.fillRect(x, -31, 1, 1);
    ctx.fillRect(x + 1, -25, 1, 1);
    ctx.fillRect(x, -19, 1, 1);
  }
  gear(ctx, 2, -24, 5, 8, t / 30, BRASS, ARMOUR_DARK);
  // Shoulder plates.
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 15, -34);
    ctx.rotate(side * 0.18);
    ctx.fillStyle = INK;
    ctx.fillRect(-6, 0, 12, 15);
    ctx.fillStyle = armour;
    ctx.fillRect(-5, 1, 10, 13);
    ctx.fillStyle = ARMOUR_DARK;
    ctx.fillRect(-5, 5, 10, 1);
    ctx.fillRect(-5, 9, 10, 1);
    ctx.fillStyle = BRASS_LIT;
    ctx.fillRect(-4, 2, 8, 1);
    ctx.restore();
  }
  // Its head: neck guard, iron helmet, brass horns, the mask, lamp eyes.
  ctx.save();
  ctx.translate(0, -36);
  ctx.rotate(slump * 0.35);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(-14, 1);
  ctx.lineTo(14, 1);
  ctx.lineTo(9, -8);
  ctx.lineTo(-9, -8);
  ctx.fill();
  ctx.fillStyle = flash ? '#fff4e0' : IRON;
  ctx.beginPath();
  ctx.moveTo(-12, 0);
  ctx.lineTo(12, 0);
  ctx.lineTo(8, -7);
  ctx.lineTo(-8, -7);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(0, -10, 10, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = flash ? '#fff4e0' : '#2e2e3a';
  ctx.beginPath();
  ctx.arc(0, -10, 9, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = IRON_LIT;
  for (let k = -6; k <= 6; k += 3) ctx.fillRect(k, -18 + Math.abs(k) / 2, 1, 7);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-2, -17);
  ctx.quadraticCurveTo(-10, -26, -16, -30);
  ctx.moveTo(2, -17);
  ctx.quadraticCurveTo(10, -26, 16, -30);
  ctx.stroke();
  ctx.strokeStyle = BRASS_LIT;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#241418';
  ctx.fillRect(-5, -10, 13, 9);
  ctx.fillStyle = '#3a2028';
  ctx.fillRect(-5, -4, 13, 3);
  ctx.fillStyle = '#f2ecd0';
  ctx.fillRect(1, -3, 6, 1);
  const lit = move === 'dazed' ? 0 : move === 'wind' ? (t >> 2) & 1 : 1;
  ctx.fillStyle = lit ? '#ffe36a' : '#3a2a20';
  ctx.fillRect(0, -9, 3, 2);
  ctx.fillRect(5, -9, 3, 2);
  if (lit && move === 'raise') {
    ctx.fillStyle = 'rgba(255,227,106,0.35)';
    ctx.fillRect(-1, -10, 10, 4);
  }
  ctx.restore();
  // Its sword arm: low and ready as it marches, up for the tell, swept
  // down in the slash, the tip on the floor once run down.
  let hx = 13;
  let hy = -18;
  let angle = 0.55;
  if (move === 'raise') {
    hx = 13 - raise * 9;
    hy = -18 - raise * 30;
    angle = 0.55 - raise * 2.55;
  } else if (move === 'slash') {
    const k = Math.min(1, (SLASH_FRAMES - b.t) / 5);
    hx = 4 + k * 12;
    hy = -48 + k * 34;
    angle = -2 + k * 2.9;
    if (k < 1 || b.t > SLASH_FRAMES - 10) {
      ctx.strokeStyle = 'rgba(230,244,255,0.6)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(4, -20, 32, -2.2, 0.9);
      ctx.stroke();
    }
  } else if (move === 'dazed') {
    hx = 11;
    hy = -8;
    angle = 1.15;
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(9, -30);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  ctx.strokeStyle = armour;
  ctx.lineWidth = 4;
  ctx.stroke();
  drawKatana(ctx, hx, hy, angle, flash);
  ctx.restore();
  // Run down: a sprung spring and a wisp of steam over it.
  if (move === 'dazed') {
    const k = (t % 40) / 40;
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = '#e8e4f0';
    ctx.beginPath();
    ctx.arc(-14 + k * 6, -70 - k * 14, 3 + k * 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** Beaten: it sags into a heap and comes apart, springs, gears and plates
 *  flying, the helmet tumbling off. */
function drawSamuraiFalling(ctx: CanvasRenderingContext2D, b: LrBoss, cx: number, ground: number): void {
  const k = 1 - b.t / BOSS_DYING_FRAMES;
  const age = k * BOSS_DYING_FRAMES;
  const sink = Math.min(1, k * 1.8);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, (1 - k) / 0.3));
  ctx.translate(cx, ground);
  ctx.scale(b.face * (1 + sink * 0.3), 1 - sink * 0.6);
  ctx.fillStyle = INK;
  ctx.fillRect(-19, -46, 38, 46);
  ctx.fillStyle = ARMOUR;
  ctx.fillRect(-18, -45, 36, 44);
  ctx.fillStyle = ARMOUR_DARK;
  for (const y of [-38, -30, -22, -14]) ctx.fillRect(-18, y, 36, 1);
  ctx.fillStyle = IRON;
  ctx.fillRect(-14, -8, 28, 8);
  ctx.restore();
  // The pieces.
  for (let i = 0; i < 12; i++) {
    const a = age - i * 3;
    if (a < 0) continue;
    const px = cx + (hash(i * 7 + 4501) - 0.5) * 2.6 * a;
    const py = ground - 44 - (1.6 + hash(i * 7 + 4502) * 2.2) * a + 0.05 * a * a;
    if (py > ground) continue;
    ctx.globalAlpha = Math.max(0, 1 - k * 0.8);
    if (i % 3 === 0) {
      gear(ctx, px, py, 3.5, 7, a / 5, BRASS, INK);
    } else if (i % 3 === 1) {
      ctx.strokeStyle = IRON_LIT;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let z = 0; z < 6; z++) ctx.lineTo(px + (z & 1 ? 2 : -2), py - z * 1.5);
      ctx.stroke();
    } else {
      ctx.fillStyle = ARMOUR;
      ctx.fillRect(px - 3, py - 2, 6, 4);
    }
  }
  ctx.globalAlpha = 1;
  // The helmet, tumbling off to one side.
  const hk = Math.min(1, k * 1.4);
  const hx = cx - b.face * hk * 46;
  const hy = ground - 64 * (1 - hk) - Math.sin(hk * Math.PI) * 22 - 6 * hk;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(-b.face * hk * 3.6);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(0, 0, 10, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#2e2e3a';
  ctx.beginPath();
  ctx.arc(0, 0, 9, Math.PI, 0);
  ctx.fill();
  ctx.strokeStyle = BRASS_LIT;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-2, -7);
  ctx.quadraticCurveTo(-10, -16, -15, -19);
  ctx.moveTo(2, -7);
  ctx.quadraticCurveTo(10, -16, 15, -19);
  ctx.stroke();
  ctx.restore();
}

/** The Wind-up Samurai's blade: a crescent of cold light running along the
 *  floor, a trail behind it. */
function drawBlade(ctx: CanvasRenderingContext2D, sh: LrShot, s: LrState, cam: number): void {
  const { w, h } = shotBox('blade');
  const x = Math.round(sh.x / SUB) - cam;
  const y = Math.round(sh.y / SUB);
  const W = w / SUB;
  const H = h / SUB;
  const dir = sh.vx > 0 ? 1 : -1;
  ctx.globalAlpha = Math.min(1, sh.t / 12);
  const trail = ctx.createLinearGradient(x + W / 2 - dir * 34, 0, x + W / 2, 0);
  trail.addColorStop(0, 'rgba(180,220,255,0)');
  trail.addColorStop(1, 'rgba(180,220,255,0.45)');
  ctx.fillStyle = trail;
  ctx.fillRect(Math.min(x + W / 2 - dir * 34, x + W / 2), y + H - 6, 34, 6);
  ctx.save();
  ctx.translate(x + W / 2, y + H);
  ctx.scale(dir, 1);
  ctx.strokeStyle = 'rgba(150,200,255,0.6)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(-6, 0, H - 1, -1.4, -0.1);
  ctx.stroke();
  ctx.strokeStyle = '#f4fbff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(2 + ((s.frame >> 1) & 1), -3, 2, 2);
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** A gauntlet's copy is brass: its painter's own drawing, washed in brass
 *  on a layer of its own, then laid over the picture. */
let brassLayer: [HTMLCanvasElement, CanvasRenderingContext2D] | null = null;
function drawBrass(ctx: CanvasRenderingContext2D, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): void {
  if (!brassLayer || brassLayer[0].width !== w || brassLayer[0].height !== h) brassLayer = canvas(w, h);
  const [layer, g] = brassLayer;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(w / LR_VIEW_W, 0, 0, h / LR_VIEW_H, 0, 0);
  g.imageSmoothingEnabled = false;
  draw(g);
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = 0.55;
  g.fillStyle = BRASS;
  g.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  g.globalAlpha = 0.2;
  g.fillStyle = BRASS_LIT;
  g.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H * 0.45);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  ctx.drawImage(layer, 0, 0, LR_VIEW_W, LR_VIEW_H);
}

/** A copy's wind-up key, up out of the top of it (not while it's in
 *  hiding, rolled up or going down). */
function drawCopyKey(ctx: CanvasRenderingContext2D, b: LrBoss, s: LrState, cam: number): void {
  if (b.stage !== 'enter' && b.stage !== 'fight') return;
  if (b.move === 'kettle' || b.move === 'tuck' || b.move === 'roll') return;
  const body = bossBody(b);
  const x = Math.round((body.x + body.w / 2) / SUB) - cam;
  const y = Math.round(body.y / SUB) + (b.kind === 'snowman' ? 4 : 2);
  const c = Math.cos(s.frame / (b.move === 'dazed' ? 60 : 10));
  ctx.fillStyle = INK;
  ctx.fillRect(x - 2, y - 9, 4, 10);
  ctx.fillStyle = BRASS;
  ctx.fillRect(x - 1, y - 8, 2, 9);
  for (const side of [-1, 1]) {
    const lx = x + side * 6 * Math.abs(c);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(lx, y - 12, Math.max(1, 5 * Math.abs(c)), 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c * side > 0 ? BRASS_LIT : BRASS;
    ctx.beginPath();
    ctx.ellipse(lx, y - 12, Math.max(0.5, 4 * Math.abs(c)), 3, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** THE END: after the castle, over a while of fireworks, the players'
 *  scores, then word of the next lap. */
function drawTheEnd(ctx: CanvasRenderingContext2D, s: LrState): void {
  const k = END_FRAMES - s.phaseT;
  const fade = Math.min(1, k / 40);
  ctx.globalAlpha = fade;
  ctx.fillStyle = 'rgba(8,4,18,0.8)';
  ctx.fillRect(0, 0, LR_VIEW_W, LR_VIEW_H);
  for (let n = 0; n < 8; n++) {
    const age = k - n * 64;
    if (age < 0 || age > 96) continue;
    const bx = 50 + hash(n * 17 + 4603) * 412;
    const by = 28 + hash(n * 17 + 4605) * 46;
    const r = Math.min(1, age / 28) * (22 + hash(n + 4607) * 12);
    ctx.globalAlpha = fade * Math.max(0, 1 - age / 96);
    ctx.fillStyle = SEAT_COLOURS[n % LR_SEATS]!.light;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + n;
      ctx.fillRect(bx + Math.cos(a) * r, by + Math.sin(a) * r + age * 0.08, 2, 2);
    }
  }
  ctx.globalAlpha = fade;
  text(ctx, 'THE END', LR_VIEW_W / 2, 86, 30, '#ffd36a', 'center');
  text(ctx, 'THE CASTLE’S CLOCKS STAND STILL · THE ROAD IS SAFE AGAIN', LR_VIEW_W / 2, 104, 8, '#fff4e0', 'center');
  const on = s.players.map((p, seat) => ({ p, seat })).filter(({ p }) => p.on);
  on.forEach(({ p, seat }, i) => {
    const x = LR_VIEW_W / 2 + (i - (on.length - 1) / 2) * 110;
    text(ctx, `${seat + 1}P ${String(p.score).padStart(6, '0')}`, x, 132, 10, SEAT_COLOURS[seat]!.main, 'center');
  });
  if (k > END_FRAMES / 2 && (k >> 4) & 1) {
    text(ctx, `LAP ${s.laps + 2} · THE YOKAI COME BACK STRONGER`, LR_VIEW_W / 2, 162, 9, '#ffb07a', 'center');
  }
  ctx.globalAlpha = 1;
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, colour: string, align: CanvasTextAlign = 'left'): void {
  ctx.font = `bold ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.fillText(s, x + 1, y + 1);
  ctx.fillStyle = colour;
  ctx.fillText(s, x, y);
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, full: boolean): void {
  ctx.fillStyle = full ? '#ff4f6d' : 'rgba(255,255,255,0.18)';
  ctx.fillRect(x, y + 1, 2, 2);
  ctx.fillRect(x + 3, y + 1, 2, 2);
  ctx.fillRect(x, y + 2, 5, 2);
  ctx.fillRect(x + 1, y + 4, 3, 1);
  ctx.fillRect(x + 2, y + 5, 1, 1);
  if (full) {
    ctx.fillStyle = '#ffc0cc';
    ctx.fillRect(x + 1, y + 1, 1, 1);
  }
}

function drawPanel(ctx: CanvasRenderingContext2D, s: LrState): void {
  ctx.fillStyle = 'rgba(8,4,18,0.55)';
  ctx.fillRect(0, 0, LR_VIEW_W, 13);
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const p = s.players[seat]!;
    const c = SEAT_COLOURS[seat]!;
    const x = seat * 128 + 6;
    text(ctx, `${seat + 1}P`, x, 10, 9, c.main);
    if (!p.on) {
      if ((s.frame >> 5) & 1) text(ctx, 'STEP UP!', x + 22, 10, 8, 'rgba(255,240,220,0.7)');
      continue;
    }
    if (p.ko > 0) {
      text(ctx, `KO ${Math.ceil(p.ko / 60)}`, x + 22, 10, 8, '#ffc0cc');
    } else {
      for (let i = 0; i < MAX_HP; i++) heart(ctx, x + 22 + i * 7, 3, i < p.hp);
    }
    // The purse.
    coinIcon(ctx, x + 46, 3);
    text(ctx, String(p.purse), x + 55, 10, 8, '#ffd36a');
    text(ctx, String(p.score).padStart(6, '0'), x + 116, 10, 9, '#fff4e0', 'right');
  }
}

/** The cabinet's best, on the dirt under the street: the table's, or a
 *  player's now if they've gone past it. */
function drawHi(ctx: CanvasRenderingContext2D, s: LrState, hi: number): void {
  const best = s.players.reduce((top, p) => (p.on ? Math.max(top, p.score) : top), hi);
  const beaten = best > hi && hi > 0;
  ctx.fillStyle = 'rgba(8,4,18,0.55)';
  ctx.fillRect(LR_VIEW_W / 2 - 38, LR_VIEW_H - 13, 76, 11);
  text(ctx, `HI ${String(best).padStart(6, '0')}`, LR_VIEW_W / 2, LR_VIEW_H - 4, 8,
    beaten && (s.frame >> 4) & 1 ? '#fff4e0' : '#ffd36a', 'center');
}

function drawPops(ctx: CanvasRenderingContext2D, s: LrState, cam: number, notes: ReadonlyArray<Box | null> = []): void {
  for (const pop of s.pops) {
    const x = pop.x / SUB - cam;
    let y = pop.y / SUB;
    // Rising through a note its player is being told: it goes over the note.
    const note = notes[pop.seat];
    if (note && x > note.x - 8 && x < note.x + note.w + 8 && y > note.y && y < note.y + note.h + 8) y = note.y - 1;
    ctx.globalAlpha = Math.min(1, pop.t / 12);
    text(ctx, `+${pop.points}`, x, y, 8, SEAT_COLOURS[pop.seat]!.light, 'center');
  }
  ctx.globalAlpha = 1;
}

/** The Great Lantern's name as it comes down, then its fire left, under the
 *  score panel. */
function drawBossBar(ctx: CanvasRenderingContext2D, s: LrState): void {
  const b = s.boss;
  if (b.stage !== 'enter' && b.stage !== 'fight' && b.stage !== 'dying') return;
  const lv = levelOf(s);
  const look = isCopy(lv, b) ? BRASS_BAR : BOSS_BAR[b.kind];
  const card = bossCard(lv, b);
  if (b.stage === 'enter') {
    ctx.globalAlpha = Math.min(1, b.t / 30);
    ctx.fillStyle = 'rgba(10,4,24,0.6)';
    ctx.fillRect(0, 118, LR_VIEW_W, 40);
    text(ctx, card.name, LR_VIEW_W / 2, 140, 16, look.title, 'center');
    text(ctx, card.line, LR_VIEW_W / 2, 152, 8, '#fff4e0', 'center');
    ctx.globalAlpha = 1;
  }
  const w = 200;
  const x = (LR_VIEW_W - w) / 2;
  const fill = b.maxHp > 0 ? Math.max(0, Math.min(1, b.hp / b.maxHp)) : 0;
  text(ctx, card.name.replace(/^THE /, ''), x - 6, 23, 7, look.label, 'right');
  ctx.fillStyle = INK;
  ctx.fillRect(x - 1, 16, w + 2, 7);
  ctx.fillStyle = look.empty;
  ctx.fillRect(x, 17, w, 5);
  ctx.fillStyle = b.hurt > 0 && (s.frame >> 1) & 1 ? '#fff4e0' : look.bar;
  ctx.fillRect(x, 17, Math.round(w * fill), 5);
  ctx.fillStyle = look.shine;
  ctx.fillRect(x, 17, Math.round(w * fill), 1);
}

/** Each boss's colours for its name card and its life bar. */
const BOSS_BAR: Record<LrBossKind, { title: string; label: string; empty: string; bar: string; shine: string }> = {
  lantern: { title: '#ff9a5a', label: '#ffb07a', empty: '#3a1020', bar: '#ff6a2a', shine: '#ffd36a' },
  catfish: { title: '#7ae0c0', label: '#a0f0d8', empty: '#0c2a30', bar: '#3ab89a', shine: '#c8fff0' },
  tanuki: { title: '#e8c070', label: '#f0d498', empty: '#2a1a10', bar: '#b8823a', shine: '#ffe6a8' },
  snowman: { title: '#e8f4ff', label: '#c8e0ff', empty: '#1a2a3a', bar: '#9ac8f0', shine: '#ffffff' },
  thunder: { title: '#ffe36a', label: '#fff0a0', empty: '#1c1c3c', bar: '#f0c430', shine: '#fffbe0' },
  samurai: { title: '#ff8a6a', label: '#ffb09a', empty: '#2a0e0c', bar: '#d8442c', shine: '#ffd0a0' },
};

/** A gauntlet's brass copies' colours, whoever they copy. */
const BRASS_BAR = { title: '#f0c868', label: '#f0d498', empty: '#2a1e0c', bar: '#c8963a', shine: '#fff0b0' };

/** The stage's name over the start of its play, fading out at the end. */
function drawIntro(ctx: CanvasRenderingContext2D, s: LrState): void {
  const lv = levelOf(s);
  const shown = INTRO_FRAMES - s.intro;
  ctx.globalAlpha = Math.min(1, s.intro / 30, (shown + 1) / 12);
  const band = ctx.createLinearGradient(0, 52, 0, 128);
  band.addColorStop(0, 'rgba(10,4,24,0)');
  band.addColorStop(0.25, 'rgba(10,4,24,0.7)');
  band.addColorStop(0.75, 'rgba(10,4,24,0.7)');
  band.addColorStop(1, 'rgba(10,4,24,0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, 52, LR_VIEW_W, 76);
  // From the second lap on, the stage's card says which lap it is.
  const stage = s.laps > 0 ? `STAGE ${lv.number} · LAP ${s.laps + 1}` : `STAGE ${lv.number}`;
  text(ctx, lv.kind === 'town' ? 'A REST ON THE ROAD' : stage, LR_VIEW_W / 2, 76, 10, '#fff4e0', 'center');
  text(ctx, lv.title, LR_VIEW_W / 2, 98, 20, '#ffd36a', 'center');
  text(ctx, lv.line, LR_VIEW_W / 2, 112, 8, '#ffb07a', 'center');
  ctx.globalAlpha = 1;
}

function drawClear(ctx: CanvasRenderingContext2D, s: LrState): void {
  ctx.fillStyle = 'rgba(10,4,24,0.6)';
  ctx.fillRect(0, 40, LR_VIEW_W, 100);
  text(ctx, 'STAGE CLEAR!', LR_VIEW_W / 2, 74, 22, '#ffd36a', 'center');
  text(ctx, `STAGE ${levelOf(s).number} · ${levelOf(s).title} · LAP ${s.laps + 1}`, LR_VIEW_W / 2, 92, 9, '#fff4e0', 'center');
  const on = s.players.map((p, seat) => ({ p, seat })).filter(({ p }) => p.on);
  on.forEach(({ p, seat }, i) => {
    const x = LR_VIEW_W / 2 + (i - (on.length - 1) / 2) * 110;
    text(ctx, `${seat + 1}P ${String(p.score).padStart(6, '0')}`, x, 120, 10, SEAT_COLOURS[seat]!.main, 'center');
  });
}

// ── The frame ────────────────────────────────────────────────────────────────

/**
 * Draw the state onto a `w`×`h` canvas context (the cabinet's screen, 2×
 * the game). Leaves the context's transform as it found it.
 */
export function paintLanternRoad(
  ctx: CanvasRenderingContext2D, s: LrState, w = LR_CANVAS_W, h = LR_CANVAS_H, hud?: NativeHud,
): void {
  const lv = levelOf(s);
  const backdrop = backdropFor(lv.id);
  ctx.save();
  ctx.setTransform(w / LR_VIEW_W, 0, 0, h / LR_VIEW_H, 0, 0);
  ctx.imageSmoothingEnabled = false;
  const cam = s.cam;
  const t = s.frame;
  const river = lv.rafts.length > 0;

  ctx.drawImage(backdrop.sky, 0, 0);
  scrolled(ctx, backdrop.hills, cam * 0.15);
  const castle = lv.id === 'castle';
  if (castle) drawCastleGears(ctx, cam, t);
  scrolled(ctx, backdrop.near, cam * 0.45);

  const c0 = Math.max(0, Math.floor(cam / LR_TILE) - 4);
  const map = lv.map;
  const c1 = Math.min(lv.cols - 1, Math.ceil((cam + LR_VIEW_W) / LR_TILE) + 4);
  // Water wherever the street gives way: at dawn on the river, white over
  // the rapids; on the pass, a cold torrent far down in the chasm.
  const snow = lv.id === 'snow';
  const sky = lv.flight;
  for (let col = c0; col <= c1; col++) {
    if (sky || isSolid(lv, col, LR_ROWS - 1)) continue;
    if (snow) drawColdWater(ctx, col * LR_TILE - cam, col, t);
    else drawWater(ctx, col * LR_TILE - cam, col, t, river, lv.rapids[col] === true);
  }
  if (river) {
    drawFloatingLanterns(ctx, c0, c1, cam, t);
    drawBridgePosts(ctx, lv, c0, c1, cam);
  }
  // Scenery behind the players.
  for (let col = c0; col <= c1; col++) {
    for (let row = 0; row < LR_ROWS; row++) {
      const ch = map[row]![col];
      const x = col * LR_TILE - cam;
      if (ch === 'l') drawLantern(ctx, x, row * LR_TILE, t);
      else if (ch === '@') drawCloudPuff(ctx, x + 8, row * LR_TILE + 8);
      else if (ch === 'S') drawStoneLantern(ctx, x, (row + 1) * LR_TILE, lampLit(s, lv, col), t);
      else if (ch === '-') {
        // The standing stalks a pole is lashed to.
        if (map[row]![col - 1] !== '-') drawStalk(ctx, x + 1, (LR_ROWS - 2) * LR_TILE);
        if (map[row]![col + 1] !== '-') drawStalk(ctx, x + 11, (LR_ROWS - 2) * LR_TILE);
      }
    }
  }
  const town = lv.kind === 'town';
  if (town) {
    drawTownScenery(ctx, s, lv, c0, c1, cam, t);
    drawTownGate(ctx, lv.gateCol * LR_TILE - cam + 8, (LR_ROWS - 2) * LR_TILE, s.town.leave, t, GATE_BOARD[lv.id] ?? 'ROAD');
  } else {
    const open = s.boss.stage === 'done' ? 1 - s.boss.t / GATE_OPEN_FRAMES : 0;
    if (sky) drawGateCloud(ctx, lv.gateCol * LR_TILE - cam + 8, (LR_ROWS - 2) * LR_TILE);
    drawGate(ctx, lv.gateCol * LR_TILE - cam + 8, (LR_ROWS - 2) * LR_TILE, open, t);
  }
  // The street, bridges, roofs and barrels (in the grove, its floor and
  // poles; on the pass, snow on rock, ice, and plank bridges).
  const ground = lv.id === 'grove' ? 'g' : snow ? 's' : castle ? 'c' : '';
  for (let col = c0; col <= c1; col++) {
    for (let row = 0; row < LR_ROWS; row++) {
      const x = col * LR_TILE - cam;
      const y = row * LR_TILE;
      if (isSolid(lv, col, row)) {
        const ch = map[row]![col];
        // A turning wall is drawn whole, turning (drawRevolvers).
        if (ch === '|') continue;
        // Under something solid (or the hot spring's water), no kerb.
        const covered = (isSolid(lv, col, row - 1) && map[row - 1]![col] !== 'B' && map[row - 1]![col] !== '|')
          || isSpring(lv, col, row - 1);
        if (ch === 'B') ctx.drawImage(tile('B'), x, y);
        else if (ch === 'A') ctx.drawImage(tile('cspear'), x, y);
        else if (ch === 'P') ctx.drawImage(tile(plateDown(s, col, row) ? 'cplate-down' : 'cplate'), x, y);
        else if (ch === '_') ctx.drawImage(tile('ice'), x, y);
        else ctx.drawImage(tile(ground + (covered ? 'dirt' : 'top')), x, y);
      } else if (isLedge(lv, col, row)) {
        const ch = map[row]![col]!;
        const kind = ch === '-' ? `-${map[row]![col - 1] !== '-' ? 'L' : ''}${map[row]![col + 1] !== '-' ? 'R' : ''}`
          : ch === '=' && snow ? 's=' : ch;
        ctx.drawImage(tile(kind), x, y);
      }
    }
  }

  if (castle) {
    drawSpears(ctx, s, lv, cam, t);
    drawRevolvers(ctx, s, lv, cam, t);
    drawPortcullises(ctx, s, lv, cam, t);
  }
  if (river) drawBoat(ctx, s, cam);
  if (town) drawFireflies(ctx, cam, t);
  if (lv.dark) drawFallingLeaves(ctx, cam, t);
  drawItems(ctx, s, cam);
  for (const e of s.enemies) drawEnemy(ctx, e, s, cam);
  const drawGuard = (g: CanvasRenderingContext2D) => {
    if (s.boss.kind === 'catfish') drawRiverLord(g, s.boss, s, cam);
    else if (s.boss.kind === 'tanuki') drawOldTanuki(g, s.boss, s, cam);
    else if (s.boss.kind === 'snowman') drawSnowDaruma(g, s.boss, s, cam);
    else if (s.boss.kind === 'thunder') drawThunderDrummer(g, s.boss, s, cam);
    else if (s.boss.kind === 'samurai') drawWindUpSamurai(g, s.boss, s, cam);
    else drawBoss(g, s.boss, s, cam);
  };
  // A gauntlet's copy is brass, with a key in it.
  if (isCopy(lv, s.boss) && s.boss.stage !== 'wait' && s.boss.stage !== 'done') {
    drawBrass(ctx, w, h, drawGuard);
    drawCopyKey(ctx, s.boss, s, cam);
  } else {
    drawGuard(ctx);
  }
  // Fire, snowballs and falling icicles come down in front of the players;
  // in the sky, everything flies in front of them.
  const inFront = (sh: LrShot) => sky || sh.kind === 'fire' || sh.kind === 'snowball' || sh.kind === 'icicle';
  for (const sh of s.shots) if (!inFront(sh)) drawShot(ctx, sh, s, cam);
  const lifts = tagLifts(s);
  for (let seat = 0; seat < LR_SEATS; seat++) drawPlayer(ctx, s, seat, cam, lifts[seat]);
  for (const sh of s.shots) if (inFront(sh)) drawShot(ctx, sh, s, cam);
  if (sky) {
    drawCloudBolts(ctx, s, cam);
    drawThunderBeam(ctx, s, cam);
  }
  for (const st of s.stars) drawStar(ctx, st, s, cam);
  if (sky) drawCloudSea(ctx, cam, t);
  if (town) drawSpringFront(ctx, lv, cam, t);
  drawPuffs(ctx, s, cam);
  if (snow) drawSnowfall(ctx, s, cam, t);
  if (lv.dark) drawDarkness(ctx, s, cam);
  const noteLift = noteLifts(s, cam, lifts);
  const notes = noteBoxes(s, cam, lifts, noteLift);
  if (town) drawTownTalk(ctx, s, lv, cam, notes.filter((b): b is Box => b !== null));
  for (let seat = 0; seat < LR_SEATS; seat++) drawNote(ctx, s, seat, cam, lifts[seat]!, noteLift[seat]!);
  drawPops(ctx, s, cam, notes);
  drawPanel(ctx, s);
  if (hud) drawHi(ctx, s, hud.hi);
  drawBossBar(ctx, s);
  if (s.intro > 0 && s.phase === 'play') drawIntro(ctx, s);
  if (s.phase === 'clear') {
    if (isTheEnd(s)) drawTheEnd(ctx, s);
    else drawClear(ctx, s);
  }
  ctx.restore();
}

/** The idle cabinet's card while nobody plays: the title over the street. */
/** The idle cabinet's street: the town at the road's start, two lanterns,
 *  and the context scaled to game pixels (the caller restores it). */
function idleStreet(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const backdrop = backdropFor('road');
  ctx.save();
  ctx.setTransform(w / LR_VIEW_W, 0, 0, h / LR_VIEW_H, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(backdrop.sky, 0, 0);
  scrolled(ctx, backdrop.hills, 0);
  scrolled(ctx, backdrop.near, 0);
  for (let col = 0; col < LR_VIEW_W / LR_TILE; col++) {
    ctx.drawImage(tile('top'), col * LR_TILE, (LR_ROWS - 2) * LR_TILE);
    ctx.drawImage(tile('dirt'), col * LR_TILE, (LR_ROWS - 1) * LR_TILE);
  }
  drawLantern(ctx, 120, 30, 0);
  drawLantern(ctx, 376, 30, 0);
}

export function paintLanternRoadTitle(ctx: CanvasRenderingContext2D, line: string, blink: boolean, w = LR_CANVAS_W, h = LR_CANVAS_H): void {
  idleStreet(ctx, w, h);
  // A dark band so the words read over the town's lit windows.
  const band = ctx.createLinearGradient(0, 52, 0, 142);
  band.addColorStop(0, 'rgba(10,4,24,0)');
  band.addColorStop(0.2, 'rgba(10,4,24,0.72)');
  band.addColorStop(0.8, 'rgba(10,4,24,0.72)');
  band.addColorStop(1, 'rgba(10,4,24,0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, 52, LR_VIEW_W, 90);
  text(ctx, 'LANTERN ROAD', LR_VIEW_W / 2, 84, 30, '#ffd36a', 'center');
  text(ctx, '1 TO 4 PLAYERS · TOGETHER TO THE SHRINE', LR_VIEW_W / 2, 104, 9, '#fff4e0', 'center');
  if (blink) text(ctx, line, LR_VIEW_W / 2, 132, 12, '#7CFFB0', 'center');
  for (let seat = 0; seat < LR_SEATS; seat++) {
    const spr = sprite(`p${seat}:player`, SPRITE_MAPS.player!, seatPalette(seat));
    ctx.drawImage(spr.right, 196 + seat * 30, (LR_ROWS - 2) * LR_TILE - LR_PLAYER_H / SUB - 2);
  }
  ctx.restore();
}

/** Ranks' colours on the score page: gold, silver, bronze, then paper. */
const RANK_COLOURS = ['#ffd36a', '#dfe6f0', '#e0a070'];

/**
 * The idle cabinet's other page: the cabinet's best ten, in two columns,
 * over the same street. Names are players' own text, drawn as text (never
 * markup), cut to fit.
 */
export function paintLanternRoadScores(
  ctx: CanvasRenderingContext2D, board: readonly NativeBoardLine[], line: string, blink: boolean,
  w = LR_CANVAS_W, h = LR_CANVAS_H,
): void {
  idleStreet(ctx, w, h);
  ctx.fillStyle = 'rgba(10,4,24,0.78)';
  ctx.fillRect(28, 14, LR_VIEW_W - 56, 134);
  ctx.fillStyle = '#e0342a';
  ctx.fillRect(28, 14, LR_VIEW_W - 56, 2);
  ctx.fillRect(28, 146, LR_VIEW_W - 56, 2);
  text(ctx, 'LANTERN ROAD · BEST ON THIS CABINET', LR_VIEW_W / 2, 32, 11, '#ffd36a', 'center');
  board.slice(0, 10).forEach((row, i) => {
    const col = i < 5 ? 0 : 1;
    const x = col === 0 ? 52 : 276;
    const y = 54 + (i % 5) * 18;
    const colour = RANK_COLOURS[i] ?? '#fff4e0';
    const name = row.name.toUpperCase().slice(0, 12);
    text(ctx, `${i + 1}`.padStart(2, ' '), x, y, 10, colour);
    text(ctx, name, x + 22, y, 10, colour);
    text(ctx, String(row.score).padStart(6, '0'), x + 184, y, 10, colour, 'right');
  });
  if (blink) text(ctx, line, LR_VIEW_W / 2, 168, 11, '#7CFFB0', 'center');
  ctx.restore();
}

/** The size of a player's body in game pixels (for the tests). */
export const PLAYER_BOX_PX = { w: LR_PLAYER_W / SUB, h: LR_PLAYER_H / SUB };
