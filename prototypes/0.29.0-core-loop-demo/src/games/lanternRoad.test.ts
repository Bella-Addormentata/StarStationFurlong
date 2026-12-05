import { describe, expect, it } from 'vitest';
import {
  BOSS_DYING_FRAMES, CLEAR_FRAMES, DYING_FRAMES, END_FRAMES, FLAME_FRAMES, GATE_OPEN_FRAMES, INTRO_FRAMES, LR_PLAYER_H, LR_PLAYER_W,
  LR_ROWS, LR_STAGES, LR_TILE, LR_VIEW_W, MAX_HP, PAD_A, PAD_B, PAD_DOWN, PAD_LEFT, PAD_PRESENT, PAD_RIGHT, PUFF_FRAMES,
  BUBBLE_FRAMES, LR_WATER_Y, LURK_FRAMES, SPOUT_FRAMES, SUB, TAG_FRAMES, WAVE_FRAMES, WET_WAIT, bossBox, checkLanternRoad, createLanternRoad,
  enemyBox, isLedge, isSolid, isTheEnd, isUp, levelOf, raftsOf, restoreLanternRoad, safeSpot, shotBox, staffBox, stepLanternRoad,
  type LrCue, type LrState,
} from './lanternRoad';
import { bot } from './lanternRoadBotKit';

/** Stage 1, the festival street, and the numbers the tests used to import. */
const ROAD = LR_STAGES[0]!;
/** Where the post town and the river are in the run. */
const TOWN_AT = LR_STAGES.findIndex((lv) => lv.id === 'post-town');
const RIVER_AT = LR_STAGES.findIndex((lv) => lv.id === 'river');
const LR_MAP = ROAD.map;
const LR_COLS = ROAD.cols;
const LR_LEVEL_W = ROAD.w;
const LR_GATE_COL = ROAD.gateCol;
const LR_ARENA_CAM = ROAD.arenaCam;

const run = (s: LrState, frames: number, pads: (f: number) => readonly number[]) => {
  for (let f = 0; f < frames; f++) stepLanternRoad(s, pads(f));
};
const only = (pad: number) => [PAD_PRESENT | pad, 0, 0, 0];
const px = (sub: number) => sub / SUB;

/** A road with no enemies in it, to test moving about. */
const quiet = (seed = 1): LrState => {
  const s = createLanternRoad(seed);
  s.enemies = [];
  return s;
};

describe('the road', () => {
  it('is twelve even rows with the gate near the end', () => {
    expect(LR_MAP).toHaveLength(LR_ROWS);
    for (const row of LR_MAP) expect(row).toHaveLength(LR_COLS);
    expect(LR_COLS).toBe(192);
    expect(LR_GATE_COL).toBeGreaterThan(LR_COLS - 16);
    // Ground under the start and under the gate.
    expect(isSolid(ROAD, 2, LR_ROWS - 2)).toBe(true);
    expect(isSolid(ROAD, LR_GATE_COL, LR_ROWS - 2)).toBe(true);
    expect(isLedge(ROAD, 10, 8)).toBe(true);
    // Off either end is a wall.
    expect(isSolid(ROAD, -1, 5)).toBe(true);
    expect(isSolid(ROAD, LR_COLS, 5)).toBe(true);
  });

  it('finds somewhere to stand, even over the river', () => {
    for (const x of [0, 40, 1100, 1700, 3000]) {
      const spot = safeSpot(ROAD, x);
      const col = Math.floor((spot.x + LR_PLAYER_W / 2) / (LR_TILE * SUB));
      const row = (spot.y + LR_PLAYER_H) / (LR_TILE * SUB);
      expect(isSolid(ROAD, col, row) || isLedge(ROAD, col, row)).toBe(true);
      expect(isSolid(ROAD, col, row - 1)).toBe(false);
    }
  });
});

describe('the stages', () => {
  it('compile to twelve even rows each, with a gate near the end and the fight on the last picture', () => {
    expect(LR_STAGES.length).toBeGreaterThanOrEqual(1);
    LR_STAGES.forEach((lv, i) => {
      expect(lv.index).toBe(i);
      expect(lv.map).toHaveLength(LR_ROWS);
      for (const row of lv.map) expect(row).toHaveLength(lv.cols);
      expect(lv.cols % 32).toBe(0);
      expect(lv.w).toBe(lv.cols * LR_TILE);
      expect(lv.gateCol).toBeGreaterThan(lv.cols - 32);
      expect(lv.arenaCam).toBe(lv.w - LR_VIEW_W);
      expect(lv.title.length).toBeGreaterThan(0);
    });
  });

  it('a new game starts on the first, under its name card for a moment', () => {
    const s = quiet();
    expect(s.stage).toBe(0);
    expect(levelOf(s)).toBe(ROAD);
    expect(s.intro).toBe(INTRO_FRAMES);
    run(s, 10, () => only(0));
    expect(s.intro).toBe(INTRO_FRAMES - 10);
    run(s, INTRO_FRAMES, () => only(0));
    expect(s.intro).toBe(0);
  });

  it('a save names its stage, and one naming a stage that is not there is refused', () => {
    const s = quiet();
    run(s, 5, () => only(0));
    const raw = JSON.parse(JSON.stringify(s));
    expect(restoreLanternRoad(raw)?.stage).toBe(0);
    expect(restoreLanternRoad({ ...raw, stage: LR_STAGES.length })).toBeNull();
    expect(restoreLanternRoad({ ...raw, stage: -1 })).toBeNull();
    expect(restoreLanternRoad({ ...raw, intro: INTRO_FRAMES + 1 })).toBeNull();
  });
});

describe('players', () => {
  it('join when their seat is held and leave a moment after it empties', () => {
    const s = quiet();
    run(s, 2, () => [PAD_PRESENT, 0, PAD_PRESENT, 0]);
    expect(s.players.map((p) => p.on)).toEqual([true, false, true, false]);
    run(s, 10, () => [PAD_PRESENT, 0, 0, 0]);
    expect(s.players[2]!.on).toBe(true); // a dropped frame or two is not leaving
    run(s, 30, () => [PAD_PRESENT, 0, 0, 0]);
    expect(s.players[2]!.on).toBe(false);
  });

  it('land on the street and walk both ways', () => {
    const s = quiet();
    run(s, 60, () => only(0));
    const p = s.players[0]!;
    expect(p.ground).toBe(true);
    expect((p.y + LR_PLAYER_H) % (LR_TILE * SUB)).toBe(0);
    const x0 = p.x;
    run(s, 60, () => only(PAD_RIGHT));
    expect(px(p.x - x0)).toBeGreaterThan(70);
    expect(p.face).toBe(1);
    run(s, 30, () => only(PAD_LEFT));
    expect(p.face).toBe(-1);
  });

  it('jump about three and a half tiles, lower if A is let go early', () => {
    const high = quiet();
    run(high, 60, () => only(0));
    const ground = high.players[0]!.y;
    let top = ground;
    run(high, 60, () => {
      top = Math.min(top, high.players[0]!.y);
      return only(PAD_A);
    });
    expect(px(ground - top)).toBeGreaterThan(50);
    expect(px(ground - top)).toBeLessThan(60);

    const low = quiet();
    run(low, 60, () => only(0));
    let lowTop = ground;
    run(low, 60, (f) => {
      lowTop = Math.min(lowTop, low.players[0]!.y);
      return only(f < 4 ? PAD_A : 0);
    });
    expect(px(ground - lowTop)).toBeLessThan(25);
  });

  it('stand on a bridge and drop through it with down and A', () => {
    const s = quiet();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    // Over the first bridge (row 8, columns 10–15), falling.
    p.x = 12 * LR_TILE * SUB;
    p.y = 4 * LR_TILE * SUB;
    run(s, 60, () => only(0));
    expect(p.ground).toBe(true);
    expect((p.y + LR_PLAYER_H) / (LR_TILE * SUB)).toBe(8);
    run(s, 2, () => only(PAD_DOWN | PAD_A));
    run(s, 40, () => only(0));
    expect((p.y + LR_PLAYER_H) / (LR_TILE * SUB)).toBe(10);
  });

  it('lose a heart in the river and come back on solid ground', () => {
    const s = quiet();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    s.cam = 1100;
    p.x = (1100 + 200) * SUB;
    p.y = 10 * LR_TILE * SUB;
    run(s, 40, () => only(0));
    expect(p.hp).toBe(MAX_HP - 1);
    expect(p.ground).toBe(true);
  });

  it('stay inside the picture: its edges are walls', () => {
    const s = quiet();
    run(s, 420, () => [PAD_PRESENT | PAD_RIGHT, PAD_PRESENT | PAD_LEFT, PAD_PRESENT, PAD_PRESENT]);
    for (const p of s.players) {
      expect(px(p.x)).toBeGreaterThanOrEqual(s.cam);
      expect(px(p.x + LR_PLAYER_W)).toBeLessThanOrEqual(s.cam + LR_VIEW_W);
    }
    // The leader is held at the right edge, the straggler at the left.
    expect(px(s.players[0]!.x + LR_PLAYER_W)).toBeGreaterThan(s.cam + LR_VIEW_W - 10);
  });

  it('pull the camera along when they all go right', () => {
    const s = quiet();
    // Up to the first barrels, the bots' business to jump.
    run(s, 400, () => [PAD_PRESENT | PAD_RIGHT, PAD_PRESENT | PAD_RIGHT, 0, 0]);
    expect(s.cam).toBeGreaterThan(250);
  });
});

describe('enemies', () => {
  it('go down to two swings of the staff (an oni) and score', () => {
    const s = createLanternRoad(5);
    s.enemies = s.enemies.filter((e) => e.kind === 'oni').slice(0, 1);
    const oni = s.enemies[0]!;
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    // Stand just left of it, facing it.
    p.x = oni.x - 18 * SUB;
    p.y = oni.y + 16 * SUB - LR_PLAYER_H;
    s.cam = Math.max(0, Math.min(LR_LEVEL_W - LR_VIEW_W, Math.floor(px(p.x)) - 200));
    p.hurt = 999;
    let swings = 0;
    run(s, 120, (f) => {
      if (f % 30 === 0) swings++;
      return only(f % 30 === 0 ? PAD_B : 0);
    });
    expect(oni.dying > 0 || oni.gone).toBe(true);
    expect(p.score).toBeGreaterThanOrEqual(100);
    expect(swings).toBeGreaterThanOrEqual(2);
  });

  it('hurt a player who walks into one, then knock them out after three', () => {
    const s = createLanternRoad(5);
    s.enemies = s.enemies.filter((e) => e.kind === 'oni').slice(0, 1);
    const oni = s.enemies[0]!;
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    s.cam = Math.max(0, Math.floor(px(oni.x)) - 200);
    for (let hit = 1; hit <= 3; hit++) {
      p.hurt = 0;
      p.ko = 0;
      p.x = oni.x;
      p.y = oni.y;
      oni.stun = 0;
      run(s, 1, () => only(0));
      expect(p.hp).toBe(MAX_HP - hit);
    }
    expect(p.ko).toBeGreaterThan(0);
    expect(isUp(p)).toBe(false);
    run(s, 200, () => only(0));
    expect(isUp(p)).toBe(true);
    expect(p.hp).toBe(MAX_HP);
  });

  it('only swing in the middle of the swing', () => {
    const s = quiet();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    run(s, 1, () => only(PAD_B));
    expect(staffBox(p)).toBeNull();
    run(s, 5, () => only(0));
    expect(staffBox(p)).not.toBeNull();
  });
});

describe('the gate', () => {
  it('stays shut while its guardian is about', () => {
    const s = quiet();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    p.hurt = 9999;
    s.cam = LR_ARENA_CAM;
    p.x = (LR_GATE_COL - 1) * LR_TILE * SUB;
    p.y = 7 * LR_TILE * SUB;
    run(s, 60, () => only(PAD_RIGHT));
    expect(s.phase).toBe('play');
    expect(s.boss.stage).not.toBe('done');
  });

  it('clears the road, holds the card, then goes on to the post town with scores and hearts kept', () => {
    const s = quiet();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    p.hp = 1;
    s.boss.stage = 'done';
    s.cam = LR_LEVEL_W - LR_VIEW_W;
    p.x = (LR_GATE_COL - 1) * LR_TILE * SUB;
    p.y = 7 * LR_TILE * SUB;
    run(s, 60, () => only(PAD_RIGHT));
    expect(s.phase).toBe('clear');
    const score = p.score;
    expect(score).toBeGreaterThanOrEqual(1000);
    run(s, CLEAR_FRAMES, () => only(0));
    expect(s.phase).toBe('play');
    expect(s.stage).toBe(TOWN_AT);
    expect(levelOf(s).id).toBe('post-town');
    expect(levelOf(s).kind).toBe('town');
    expect(s.laps).toBe(0);
    expect(s.intro).toBeGreaterThan(0);
    expect(s.cam).toBe(0);
    expect(p.score).toBe(score);
    // Hearts carry on: the town's tea house is where they come back.
    expect(p.hp).toBe(1);
    // No yokai and nobody guarding the far gate.
    expect(s.enemies).toEqual([]);
    expect(s.boss.stage).toBe('wait');
    expect(s.town.leave).toBe(-1);
  });

  it('after the last stage, THE END a while, then the first again, a lap on', () => {
    const last = LR_STAGES.length - 1;
    const s = createLanternRoad(3, last);
    s.enemies = [];
    run(s, 2, () => only(0));
    const lv = levelOf(s);
    s.boss.stage = 'done';
    s.cam = lv.arenaCam;
    s.camSub = 0;
    const p = s.players[0]!;
    p.x = (lv.gateCol - 1) * LR_TILE * SUB;
    p.y = 7 * LR_TILE * SUB;
    const cues: LrCue[] = [];
    for (let f = 0; f < 60 && s.phase === 'play'; f++) stepLanternRoad(s, only(PAD_RIGHT), cues);
    expect(s.phase).toBe('clear');
    expect(isTheEnd(s)).toBe(true);
    expect(s.phaseT).toBe(END_FRAMES);
    expect(cues.map((c) => c.kind)).toContain('end');
    expect(cues.map((c) => c.kind)).not.toContain('clear');
    run(s, CLEAR_FRAMES, () => only(0));
    expect(s.stage).toBe(last);
    run(s, END_FRAMES - CLEAR_FRAMES, () => only(0));
    expect(isTheEnd(s)).toBe(false);
    expect(s.stage).toBe(0);
    expect(s.laps).toBe(1);
    expect(s.boss.kind).toBe('lantern');
  });

  it('any other stage\'s card is not THE END', () => {
    const s = createLanternRoad(3, 0);
    s.phase = 'clear';
    s.phaseT = CLEAR_FRAMES;
    expect(isTheEnd(s)).toBe(false);
  });

  it('opens for a moment before the card, even with the group already under it', () => {
    const s = quiet();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    p.hurt = 9999;
    s.cam = LR_ARENA_CAM;
    p.x = (LR_GATE_COL + 1) * LR_TILE * SUB;
    p.y = 7 * LR_TILE * SUB;
    // The guardian burns out with them standing past the gate.
    s.boss.stage = 'dying';
    s.boss.t = 1;
    run(s, 1, () => only(0));
    expect(s.boss.stage).toBe('done');
    expect(s.boss.t).toBe(GATE_OPEN_FRAMES);
    run(s, GATE_OPEN_FRAMES - 1, () => only(0));
    expect(s.phase).toBe('play');
    run(s, 1, () => only(0));
    expect(s.phase).toBe('clear');
  });
});

/** The road at the shrine with `n` players standing on the street. */
function atShrine(n: number, seed = 3): LrState {
  const s = quiet(seed);
  const pads = [0, 1, 2, 3].map((seat) => (seat < n ? PAD_PRESENT : 0));
  run(s, 2, () => pads);
  s.cam = LR_ARENA_CAM;
  s.players.forEach((p, seat) => {
    if (!p.on) return;
    p.x = (LR_ARENA_CAM + 180 + seat * 40) * SUB;
    p.y = (LR_ROWS - 2) * LR_TILE * SUB - LR_PLAYER_H;
    p.hurt = 0;
  });
  return s;
}

describe('the Great Lantern', () => {
  it('comes down once the group reaches the shrine, holds the picture, and the yokai flee', () => {
    const s = createLanternRoad(5);
    run(s, 2, () => only(0));
    expect(s.boss.stage).toBe('wait');
    const p = s.players[0]!;
    p.hurt = 9999;
    s.cam = LR_ARENA_CAM - 200;
    p.x = (LR_ARENA_CAM + 120) * SUB;
    p.y = 7 * LR_TILE * SUB;
    run(s, 10, () => only(0));
    expect(s.boss.stage).toBe('wait');
    p.x = (LR_ARENA_CAM + 170) * SUB;
    run(s, 1, () => only(0));
    expect(s.boss.stage).toBe('enter');
    expect(s.boss.maxHp).toBe(16 + 4);
    // Every yokai still on the street goes up in smoke, no points for it.
    expect(s.enemies.every((e) => e.gone || e.dying > 0)).toBe(true);
    expect(p.score).toBe(0);
    // The picture slides onto the shrine and stays, however they walk.
    run(s, 130, () => only(PAD_LEFT));
    expect(s.boss.stage).toBe('fight');
    expect(s.cam).toBe(LR_ARENA_CAM);
    expect(px(p.x)).toBeGreaterThanOrEqual(LR_ARENA_CAM);
  });

  it('takes more hits with more players', () => {
    const one = atShrine(1);
    const four = atShrine(4);
    run(one, 2, () => only(0));
    run(four, 2, () => [PAD_PRESENT, PAD_PRESENT, PAD_PRESENT, PAD_PRESENT]);
    expect(four.boss.maxHp - one.boss.maxHp).toBe(12);
  });

  it('spits fire that burns where it lands, and slams down to send waves both ways', () => {
    const s = atShrine(2);
    for (const p of s.players) p.hurt = 99999;
    const seen = new Set<string>();
    let waves = 0;
    let flames = 0;
    run(s, 900, () => {
      seen.add(s.boss.move);
      flames = Math.max(flames, s.shots.filter((sh) => sh.kind === 'flame').length);
      waves = Math.max(waves, s.shots.filter((sh) => sh.kind === 'wave').length);
      return [PAD_PRESENT, PAD_PRESENT, 0, 0];
    });
    for (const move of ['drift', 'spit', 'shake', 'fall', 'dazed', 'rise']) expect(seen.has(move), move).toBe(true);
    expect(flames).toBeGreaterThan(0);
    expect(waves).toBe(2);
  });

  it('hurts a player who stands in a flame', () => {
    const s = atShrine(1);
    const p = s.players[0]!;
    run(s, 2, () => only(0));
    // A flame right where they stand.
    s.shots.push({ kind: 'flame', x: p.x, y: p.y + LR_PLAYER_H - 12 * SUB, vx: 0, vy: 0, t: FLAME_FRAMES });
    run(s, 1, () => only(0));
    expect(p.hp).toBe(MAX_HP - 1);
  });

  const STREET = (LR_ROWS - 2) * LR_TILE * SUB;

  it('spends a fireball on the player it hits, so it never lands as a flame', () => {
    const s = atShrine(1);
    const p = s.players[0]!;
    run(s, 2, () => only(0));
    // Falling onto their head: it hits this frame and would reach the street the next.
    const fire = shotBox('fire');
    s.shots.push({ kind: 'fire', x: p.x, y: STREET - fire.h - 5, vx: 0, vy: 0, t: 0 });
    run(s, 1, () => only(0));
    expect(p.hp).toBe(MAX_HP - 1);
    expect(s.shots).toEqual([expect.objectContaining({ kind: 'fire', t: -1 })]);
    run(s, 1, () => only(0));
    expect(s.shots).toEqual([]);
  });

  /** A wave rolling at a player who stands on the street at the shrine. */
  function waveAt(jump: boolean): LrState {
    const s = atShrine(1);
    const p = s.players[0]!;
    run(s, 2, () => only(0));
    const wave = shotBox('wave');
    s.shots.push({ kind: 'wave', x: p.x - wave.w - 24 * SUB, y: STREET - wave.h, vx: 40, vy: 0, t: WAVE_FRAMES });
    run(s, 50, (f) => only(jump && f < 16 ? PAD_A : 0));
    return s;
  }

  it('knocks down a player who stands in a wave', () => {
    expect(waveAt(false).players[0]!.hp).toBe(MAX_HP - 1);
  });

  it('rolls under a player who jumps it', () => {
    const s = waveAt(true);
    const p = s.players[0]!;
    expect(p.hp).toBe(MAX_HP);
    // It went on past them.
    expect(s.shots.some((sh) => sh.kind === 'wave' && sh.x > p.x + LR_PLAYER_W)).toBe(true);
  });

  it('goes down to staffs while it sits dazed, then burns out and opens the gate', () => {
    const s = atShrine(1);
    const p = s.players[0]!;
    run(s, 2, () => only(0));
    p.hurt = 999999;
    const b = s.boss;
    // Skip ahead to it sitting dazed on the street, right in front of them.
    b.stage = 'fight';
    b.move = 'dazed';
    b.t = 150;
    b.maxHp = 20;
    b.hp = 20;
    b.x = p.x + LR_PLAYER_W + 4 * SUB;
    b.y = (LR_ROWS - 2) * LR_TILE * SUB - bossBox().h;
    const hp = b.hp;
    run(s, 140, (f) => only(f % 24 === 0 ? PAD_B : 0));
    expect(b.hp).toBeLessThan(hp);
    expect(p.score).toBeGreaterThan(0);
    // Finish it off.
    b.hp = 1;
    b.move = 'dazed';
    b.t = 150;
    b.hurt = 0;
    run(s, 30, (f) => only(f % 24 === 0 ? PAD_B : 0));
    expect(b.stage).toBe('dying');
    expect(p.score).toBeGreaterThanOrEqual(3000);
    expect(s.shots).toEqual([]);
    run(s, BOSS_DYING_FRAMES, () => only(0));
    expect(b.stage).toBe('done');
    // Now the gate lets them through.
    p.x = (LR_GATE_COL - 1) * LR_TILE * SUB;
    run(s, 60, () => only(PAD_RIGHT));
    expect(s.phase).toBe('clear');
  });
});

/** The river with nothing in it but the boat, past its card. */
const calmRiver = (seed = 1): LrState => {
  const s = createLanternRoad(seed, RIVER_AT);
  s.enemies = [];
  s.items = [];
  s.intro = 0;
  return s;
};
const deck = (s: LrState) => raftsOf(s)[0]!;

describe('the river', () => {
  it('starts everyone on the boat, which waits for the card, then moves with the picture', () => {
    const s = createLanternRoad(1, RIVER_AT);
    s.enemies = [];
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    expect(p.y + LR_PLAYER_H).toBe(deck(s).y);
    const x0 = p.x;
    run(s, 60, () => only(0));
    expect(s.cam).toBe(0);
    expect(p.x).toBe(x0);
    run(s, INTRO_FRAMES, () => only(0));
    // Twelve sixteenths a frame: the player rides along without walking.
    const camAt = s.cam * SUB + s.camSub;
    const before = p.x;
    run(s, 160, () => only(0));
    expect(s.cam * SUB + s.camSub - camAt).toBe(160 * levelOf(s).scroll);
    expect(p.x - before).toBe(160 * levelOf(s).scroll);
    expect(p.y + LR_PLAYER_H).toBe(deck(s).y);
    expect(p.ground).toBe(true);
  });

  it('a player can walk the deck, jump onto the cabin roof, and land back on the deck', () => {
    const s = calmRiver();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    const roof = raftsOf(s)[1]!;
    expect(roof.y).toBeLessThan(deck(s).y);
    // Under the roof, jump: up through it, and down onto it.
    p.x = roof.x + 2 * LR_TILE * SUB;
    run(s, 2, () => only(0));
    run(s, 40, (f) => only(f < 20 ? PAD_A : 0));
    expect(p.y + LR_PLAYER_H).toBe(raftsOf(s)[1]!.y);
    expect(p.ground).toBe(true);
    // Off the roof's end and down onto the deck.
    run(s, 90, () => only(PAD_RIGHT));
    expect(p.y + LR_PLAYER_H).toBe(deck(s).y);
  });

  it('DOWN with A drops through the cabin roof onto the deck, but never through the deck', () => {
    const s = calmRiver();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    const roof = raftsOf(s)[1]!;
    p.x = roof.x + 2 * LR_TILE * SUB;
    p.y = roof.y - LR_PLAYER_H;
    run(s, 2, () => only(0));
    expect(p.y + LR_PLAYER_H).toBe(raftsOf(s)[1]!.y);
    const cues: LrCue[] = [];
    stepLanternRoad(s, only(PAD_DOWN | PAD_A), cues);
    expect(cues.map((c) => c.kind)).toContain('drop');
    run(s, 40, () => only(PAD_DOWN));
    expect(p.y + LR_PLAYER_H).toBe(deck(s).y);
    expect(p.ground).toBe(true);
    // On the deck, DOWN with A is a jump, and back down on the deck.
    const hp = p.hp;
    const jump: LrCue[] = [];
    stepLanternRoad(s, only(PAD_DOWN | PAD_A), jump);
    expect(jump.map((c) => c.kind)).toEqual(['jump']);
    run(s, 60, () => only(0));
    expect(p.y + LR_PLAYER_H).toBe(deck(s).y);
    expect(p.hp).toBe(hp);
  });

  it('an oni on the boat walks the deck end to end rather than turning on the spot', () => {
    const s = calmRiver();
    run(s, 2, () => only(0));
    const d = deck(s);
    const box = enemyBox('oni');
    s.enemies = [{
      kind: 'oni', x: d.x + 40 * SUB, y: d.y - box.h, vx: 0, vy: 0, face: 1, ground: true, hp: 2, stun: 0, dying: 0,
      gone: false, t: 0, homeY: 0, wet: false,
    }];
    const oni = s.enemies[0]!;
    const start = oni.x - deck(s).x;
    run(s, 60, () => [0, 0, 0, 0]);
    expect(oni.gone).toBe(false);
    expect(oni.x - deck(s).x - start).toBeGreaterThan(20 * SUB);
    expect(oni.y + box.h).toBe(deck(s).y);
  });

  it('the boat rocks over the rapids, with its riders on it', () => {
    const s = calmRiver();
    run(s, 2, () => only(0));
    const lv = levelOf(s);
    const first = lv.rapids.indexOf(true);
    expect(first).toBeGreaterThan(0);
    // Move the picture on until the deck is over the rapids.
    s.cam = first * LR_TILE;
    s.players[0]!.x = deck(s).x + 40 * SUB;
    s.players[0]!.y = deck(s).y - LR_PLAYER_H;
    const ys = new Set<number>();
    run(s, 64, () => {
      ys.add(deck(s).y);
      return only(0);
    });
    expect(ys.size).toBeGreaterThan(4);
    for (const y of ys) expect(Math.abs(y - (lv.rafts[0]!.y))).toBeLessThanOrEqual(3 * SUB);
    expect(s.players[0]!.y + LR_PLAYER_H).toBe(deck(s).y);
  });

  it('a player who falls in loses a heart with a splash and is back on the deck', () => {
    const s = calmRiver();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    p.hurt = 0;
    // Walk off the stern.
    p.x = deck(s).x + 2 * SUB;
    const cues: LrCue[] = [];
    for (let f = 0; f < 90 && p.hp === MAX_HP; f++) stepLanternRoad(s, only(PAD_LEFT), cues);
    expect(p.hp).toBe(MAX_HP - 1);
    expect(cues.map((c) => c.kind)).toContain('splash');
    expect(p.y + LR_PLAYER_H).toBe(deck(s).y);
    expect(p.x).toBeGreaterThanOrEqual(deck(s).x);
  });

  it('a kappa waits in the water, leaps aboard at a player, and swims off when knocked back in', () => {
    const s = calmRiver();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    p.hurt = 9999;
    const d = deck(s);
    // A kappa in the water just ahead of the player.
    const fresh = createLanternRoad(1, RIVER_AT).enemies.find((e) => e.kind === 'kappa')!;
    const k = { ...fresh, x: p.x + 60 * SUB, t: 0 };
    s.enemies = [k];
    expect(k.wet).toBe(true);
    run(s, 30, () => only(0));
    expect(k.wet).toBe(true); // it waits a moment first
    let leapt = -1;
    for (let f = 0; f < 200 && !(k.ground && !k.wet); f++) {
      stepLanternRoad(s, only(0));
      if (leapt < 0 && !k.wet) leapt = f;
    }
    expect(leapt).toBeGreaterThanOrEqual(0);
    // Aboard: standing on the deck, and carried along with it.
    expect(k.y + enemyBox('kappa').h).toBe(deck(s).y);
    expect(k.x).toBeGreaterThanOrEqual(d.x);
    // Knocked off past the bow into the river: back in the water, waiting again.
    k.x = deck(s).x + deck(s).w + 2 * SUB;
    k.stun = 18;
    k.vx = 40;
    k.vy = -20;
    k.ground = false;
    for (let f = 0; f < 60 && !k.wet; f++) stepLanternRoad(s, only(0));
    expect(k.wet).toBe(true);
    expect(k.gone).toBe(false);
  });

  it('a carp leaps in an arc out of the water and back in, and a staff beats it', () => {
    const s = calmRiver();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    p.hurt = 9999;
    const fresh = createLanternRoad(1, RIVER_AT).enemies.find((e) => e.kind === 'carp')!;
    const c = { ...fresh, x: p.x + 30 * SUB, t: WET_WAIT };
    s.enemies = [c];
    stepLanternRoad(s, only(0));
    expect(c.wet).toBe(false);
    let top = c.y;
    let back = -1;
    const cues: LrCue[] = [];
    for (let f = 0; f < 120; f++) {
      cues.length = 0;
      stepLanternRoad(s, only(0), cues);
      top = Math.min(top, c.y);
      if (c.wet) {
        back = f;
        break;
      }
    }
    expect(back).toBeGreaterThan(20);
    expect(c.homeY - top).toBeGreaterThan(40 * SUB);
    // Back in with a splash, as it came out.
    expect(cues.map((cu) => cu.kind)).toContain('splash');
    // Swung at in the air beside a player: one hit does it.
    c.wet = false;
    c.x = p.x + LR_PLAYER_W;
    c.y = p.y + 4 * SUB;
    c.vx = 0;
    c.vy = -8;
    p.face = 1;
    run(s, 12, (f) => only(f === 0 ? PAD_B : 0));
    expect(c.dying > 0 || c.gone).toBe(true);
  });
});

describe('the River Lord', () => {
  /** Players spread along the deck at the pool, the fight about to start. */
  const pool = (players = 2): LrState => {
    const s = calmRiver();
    run(s, 2, () => [0, 1, 2, 3].map((k) => (k < players ? PAD_PRESENT : 0)));
    s.cam = levelOf(s).arenaCam;
    s.camSub = 0;
    s.players.forEach((p, k) => {
      if (!p.on) return;
      p.x = deck(s).x + (60 + k * 70) * SUB;
      p.y = deck(s).y - LR_PLAYER_H;
      p.hurt = 9999;
    });
    return s;
  };

  it('comes up out of the pool once the picture gets there, and the yokai flee', () => {
    const s = pool();
    const e = createLanternRoad(1, RIVER_AT).enemies[0]!;
    s.enemies = [{ ...e, x: (s.cam + 100) * SUB }];
    stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT, 0, 0]);
    expect(s.boss.stage).toBe('enter');
    expect(s.boss.maxHp).toBe(16 + 4 * 2);
    expect(s.enemies[0]!.dying).toBeGreaterThan(0);
    let highest = s.boss.y;
    for (let f = 0; f < 130 && s.boss.stage === 'enter'; f++) {
      stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT, 0, 0]);
      highest = Math.min(highest, s.boss.y);
    }
    expect(highest).toBeLessThan((LR_WATER_Y - 6) * SUB);
    expect(s.boss.stage).toBe('fight');
    expect(s.boss.move).toBe('lurk');
  });

  it('leaps, spouts bubbles along the deck, then beaches itself and lies dazed', () => {
    const s = pool();
    const seen: string[] = [];
    let bubbles = 0;
    let waves = 0;
    for (let f = 0; f < 60 * 20 && seen.filter((m) => m === 'dazed').length < 1; f++) {
      stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT, 0, 0]);
      if (seen[seen.length - 1] !== s.boss.move) seen.push(s.boss.move);
      bubbles = Math.max(bubbles, s.shots.filter((sh) => sh.kind === 'bubble').length);
      waves = Math.max(waves, s.shots.filter((sh) => sh.kind === 'wave').length);
    }
    expect(seen).toEqual(['lurk', 'leap', 'lurk', 'spout', 'lurk', 'beach', 'dazed']);
    expect(bubbles).toBeGreaterThan(0);
    expect(waves).toBe(2);
    // Lying on the deck.
    expect(s.boss.y + bossBox('catfish').h).toBe(deck(s).y);
  });

  it('spouts from the end of the deck away from the group, wherever on the deck the group stands', () => {
    /** The fight on, a spout next, the River Lord under the group's end of the deck. */
    const spoutNext = (at: 'left' | 'middle' | 'right'): LrState => {
      const s = pool();
      run(s, 200, () => [PAD_PRESENT, PAD_PRESENT, 0, 0]);
      expect(s.boss.stage).toBe('fight');
      const d = deck(s);
      const span = d.w - LR_PLAYER_W;
      const from = at === 'left' ? 10 * SUB : at === 'right' ? span - 50 * SUB : (span >> 1) - 20 * SUB;
      s.players.forEach((p, k) => {
        if (!p.on) return;
        p.x = d.x + from + k * 40 * SUB;
        p.y = d.y - LR_PLAYER_H;
        p.vx = 0;
      });
      s.shots = [];
      const b = s.boss;
      b.round = 2;
      b.move = 'lurk';
      b.t = LURK_FRAMES;
      b.y = (LR_WATER_Y + 4) * SUB;
      b.x = at === 'left' ? d.x : at === 'right' ? d.x + d.w - bossBox('catfish').w : d.x + ((d.w - bossBox('catfish').w) >> 1);
      return s;
    };
    for (const at of ['left', 'right'] as const) {
      const s = spoutNext(at);
      const d = deck(s);
      const b = s.boss;
      let waited = 0;
      while (b.move === 'lurk' && waited < 600) {
        stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT, 0, 0]);
        waited++;
      }
      expect(b.move).toBe('spout');
      // Past its lurk, but not for long: it swam the deck's length.
      expect(waited).toBeGreaterThan(LURK_FRAMES);
      expect(waited).toBeLessThan(LURK_FRAMES * 2);
      expect(b.x).toBe(at === 'left' ? d.x + d.w - bossBox('catfish').w : d.x);
      expect(b.face).toBe(at === 'left' ? -1 : 1);
      // Every bubble rolls toward the group.
      const rolled: number[] = [];
      run(s, SPOUT_FRAMES, () => [PAD_PRESENT, PAD_PRESENT, 0, 0]);
      for (const sh of s.shots) if (sh.kind === 'bubble') rolled.push(Math.sign(sh.vx));
      expect(rolled.length).toBeGreaterThan(0);
      expect(new Set(rolled)).toEqual(new Set([at === 'left' ? -1 : 1]));
    }
    // About the middle, it keeps the end it is heading for and never waits long.
    const s = spoutNext('middle');
    let waited = 0;
    while (s.boss.move === 'lurk' && waited < 600) {
      stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT, 0, 0]);
      waited++;
    }
    expect(s.boss.move).toBe('spout');
    expect(waited).toBeLessThan(LURK_FRAMES * 2);
  });

  it('can only be hit out of the water, and its bubbles roll along the deck at the players', () => {
    const s = pool(1);
    run(s, 130, () => only(0));
    expect(s.boss.move).toBe('lurk');
    const p = s.players[0]!;
    // Under the water a swing goes through nothing.
    p.x = s.boss.x;
    const hp = s.boss.hp;
    run(s, 12, (f) => only(f === 0 ? PAD_B : 0));
    expect(s.boss.hp).toBe(hp);
    // A bubble on the deck knocks a player down: jump it.
    p.hurt = 0;
    p.x = deck(s).x + 100 * SUB;
    s.shots = [{ kind: 'bubble', x: p.x + 40 * SUB, y: deck(s).y - shotBox('bubble').h, vx: -36, vy: 0, t: BUBBLE_FRAMES }];
    run(s, 30, () => only(0));
    expect(p.hp).toBe(MAX_HP - 1);
    expect(s.shots.filter((sh) => sh.kind === 'bubble')).toHaveLength(0);
  });

  it('goes down to staffs while it lies on the deck, floats belly up, and the landing gate opens', () => {
    const s = pool(1);
    const b = s.boss;
    run(s, 130, () => only(0));
    b.hp = 2;
    b.move = 'dazed';
    b.t = 150;
    b.x = deck(s).x + 120 * SUB;
    b.y = deck(s).y - bossBox('catfish').h;
    const p = s.players[0]!;
    p.x = b.x - LR_PLAYER_W - 2 * SUB;
    p.face = 1;
    run(s, 40, (f) => only(f % 16 === 0 ? PAD_B : 0));
    expect(b.stage).toBe('dying');
    expect(p.score).toBeGreaterThanOrEqual(3000);
    run(s, BOSS_DYING_FRAMES + GATE_OPEN_FRAMES, () => only(0));
    expect(b.stage).toBe('done');
    // Onto the landing and through the gate.
    run(s, 300, () => only(PAD_RIGHT));
    expect(s.phase).toBe('clear');
  });

  it('beaten at the top of a leap, it falls to the water to float before it goes', () => {
    const s = pool(1);
    const b = s.boss;
    run(s, 130, () => only(0));
    b.hp = 1;
    b.move = 'leap';
    b.vy = 0;
    b.y = (LR_WATER_Y - 80) * SUB;
    const p = s.players[0]!;
    p.x = b.x - LR_PLAYER_W - 2 * SUB;
    p.y = b.y + 8 * SUB;
    p.face = 1;
    p.ground = false;
    p.swing = 10;
    run(s, 1, () => only(0));
    expect(b.stage).toBe('dying');
    run(s, BOSS_DYING_FRAMES / 2, () => only(0));
    expect(b.y).toBe((LR_WATER_Y - 12) * SUB);
  });
});

describe('dropping in and out', () => {
  it('a player who steps up mid-road drops in beside the others, from zero, in a puff', () => {
    const s = quiet();
    run(s, 2, () => only(0));
    const lead = s.players[0]!;
    lead.score = 1234;
    s.cam = 1500;
    lead.x = (1500 + 300) * SUB;
    lead.y = 0;
    run(s, 60, () => only(0));
    // Seat 3 was played earlier by someone else, who left a score behind.
    s.players[3]!.score = 999;
    run(s, 1, () => [PAD_PRESENT, 0, 0, PAD_PRESENT]);
    const p = s.players[3]!;
    expect(p.on).toBe(true);
    expect(p.score).toBe(0);
    expect(p.tag).toBeGreaterThan(TAG_FRAMES - 3);
    expect(Math.abs(px(p.x) - px(lead.x))).toBeLessThan(60);
    expect(s.puffs.some((puff) => puff.seat === 3 && puff.t === PUFF_FRAMES)).toBe(true);
    // The tag fades.
    run(s, TAG_FRAMES, () => [PAD_PRESENT, 0, 0, PAD_PRESENT]);
    expect(p.tag).toBe(0);
  });

  it('a player who steps away goes in a puff', () => {
    const s = quiet();
    run(s, 2, () => [PAD_PRESENT, PAD_PRESENT, 0, 0]);
    s.puffs = [];
    run(s, 40, () => [PAD_PRESENT, 0, 0, 0]);
    expect(s.players[1]!.on).toBe(false);
    expect(s.puffs.filter((puff) => puff.seat === 1)).toHaveLength(1);
  });
});

describe('a whole game', () => {
  it('four bots reach the shrine, put out the Great Lantern and go through the gate', () => {
    const s = createLanternRoad(42);
    let f = 0;
    while (s.phase === 'play' && f < 60 * 60 * 6) {
      const frame = f;
      stepLanternRoad(s, [0, 1, 2, 3].map((seat) => bot(s, seat, frame)));
      f++;
    }
    expect(s.phase).toBe('clear');
    expect(s.boss.stage).toBe('done');
  });

  it('four bots ride the river, beat the River Lord and land at the gate', () => {
    const s = createLanternRoad(42, RIVER_AT);
    expect(levelOf(s).id).toBe('river');
    let f = 0;
    while (s.phase === 'play' && f < 60 * 60 * 6) {
      const frame = f;
      stepLanternRoad(s, [0, 1, 2, 3].map((seat) => bot(s, seat, frame)));
      f++;
    }
    expect(s.phase).toBe('clear');
    expect(s.boss.kind).toBe('catfish');
    expect(s.boss.stage).toBe('done');
  });

  it('one bot alone can ride the river too', () => {
    const s = createLanternRoad(9, RIVER_AT);
    let f = 0;
    while (s.phase === 'play' && f < 60 * 60 * 8) {
      const frame = f;
      stepLanternRoad(s, [bot(s, 0, frame), 0, 0, 0]);
      f++;
    }
    expect(s.phase).toBe('clear');
  });

  it('one bot alone can do it too', () => {
    const s = createLanternRoad(9);
    let f = 0;
    while (s.phase === 'play' && f < 60 * 60 * 8) {
      const frame = f;
      stepLanternRoad(s, [bot(s, 0, frame), 0, 0, 0]);
      f++;
    }
    expect(s.phase).toBe('clear');
  });

  it('is the same game from the same pads, and a save state carries on exactly', () => {
    const pads = (s: LrState, f: number) => [0, 1, 2, 3].map((seat) => (f > seat * 90 ? bot(s, seat, f) : 0));
    const a = createLanternRoad(7);
    const b = createLanternRoad(7);
    for (let f = 0; f < 1500; f++) {
      stepLanternRoad(a, pads(a, f));
      stepLanternRoad(b, pads(b, f));
    }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    // Save, carry the state over as JSON, and keep going on both.
    const c = restoreLanternRoad(JSON.parse(JSON.stringify(a)))!;
    expect(c).not.toBeNull();
    for (let f = 1500; f < 3000; f++) {
      stepLanternRoad(a, pads(a, f));
      stepLanternRoad(c, pads(c, f));
      if (f % 32 === 0) expect(checkLanternRoad(c)).toBe(checkLanternRoad(a));
    }
    expect(JSON.stringify(c)).toBe(JSON.stringify(a));
  });

  it('on the river too: the same pads give the same ride, and a save mid-river carries on exactly', () => {
    const pads = (s: LrState, f: number) => [0, 1, 2, 3].map((seat) => (f > seat * 90 ? bot(s, seat, f) : 0));
    const a = createLanternRoad(11, RIVER_AT);
    const b = createLanternRoad(11, RIVER_AT);
    for (let f = 0; f < 2000; f++) {
      stepLanternRoad(a, pads(a, f));
      stepLanternRoad(b, pads(b, f));
    }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.cam).toBeGreaterThan(0);
    const c = restoreLanternRoad(JSON.parse(JSON.stringify(a)))!;
    expect(c).not.toBeNull();
    for (let f = 2000; f < 5000; f++) {
      stepLanternRoad(a, pads(a, f));
      stepLanternRoad(c, pads(c, f));
      if (f % 32 === 0) expect(checkLanternRoad(c)).toBe(checkLanternRoad(a));
    }
    expect(JSON.stringify(c)).toBe(JSON.stringify(a));
    expect(a.boss.stage).not.toBe('wait');
  });

  it('a different seed is a different game (the umbrellas hop differently)', () => {
    const a = createLanternRoad(1);
    const b = createLanternRoad(2);
    expect(a.rng).not.toBe(b.rng);
  });
});

describe('cues', () => {
  /** The cues of `frames` frames on one pad. */
  const cuesOf = (s: LrState, pad: number, frames = 1): LrCue[] => {
    const out: LrCue[] = [];
    for (let f = 0; f < frames; f++) stepLanternRoad(s, only(pad), out);
    return out;
  };
  const kinds = (cues: readonly LrCue[]): string[] => cues.map((c) => c.kind);

  it('say what a frame did, and where: a jump, a swing, a drop, a coin, a rice ball', () => {
    const s = quiet();
    run(s, 60, () => only(0));
    const p = s.players[0]!;
    const jump = cuesOf(s, PAD_A);
    expect(kinds(jump)).toEqual(['jump']);
    expect(jump[0]!.x).toBe(p.x >> 4);
    run(s, 60, () => only(0));
    expect(kinds(cuesOf(s, PAD_B))).toEqual(['swing']);
    expect(kinds(cuesOf(s, PAD_B, 20))).toEqual([]); // held: one swing
    // A coin, a rice ball at full hearts (points), one with a heart gone (a heal).
    const at = () => ({ x: p.x + (LR_PLAYER_W >> 1), y: p.y + (LR_PLAYER_H >> 1), taken: false });
    s.items.push({ kind: 'coin', ...at() });
    expect(kinds(cuesOf(s, 0))).toEqual(['coin']);
    s.items.push({ kind: 'rice', ...at() });
    expect(kinds(cuesOf(s, 0))).toEqual(['bonus']);
    p.hp = 1;
    s.items.push({ kind: 'rice', ...at() });
    expect(kinds(cuesOf(s, 0))).toEqual(['heal']);
    // Standing on the first bridge: down and A drops through it.
    p.x = 12 * LR_TILE * SUB;
    p.y = 4 * LR_TILE * SUB;
    run(s, 60, () => only(0));
    expect(kinds(cuesOf(s, PAD_DOWN | PAD_A))).toEqual(['drop']);
  });

  it('a yokai hit by the staff, then beaten; a player hurt, knocked out, back in a puff', () => {
    const s = createLanternRoad(5);
    s.enemies = s.enemies.filter((e) => e.kind === 'oni').slice(0, 1);
    const oni = s.enemies[0]!;
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    p.x = oni.x - 18 * SUB;
    p.y = oni.y + 16 * SUB - LR_PLAYER_H;
    s.cam = Math.max(0, Math.min(LR_LEVEL_W - LR_VIEW_W, Math.floor(px(p.x)) - 200));
    p.hurt = 999;
    const heard: LrCue[] = [];
    for (let f = 0; f < 120; f++) stepLanternRoad(s, only(f % 30 === 0 ? PAD_B : 0), heard);
    expect(kinds(heard).filter((k) => k === 'hit')).toHaveLength(2);
    expect(kinds(heard)).toContain('beaten');
    // Placed where the oni stood as the staff landed: within its reach of the player.
    expect(Math.abs(heard.find((c) => c.kind === 'hit')!.x - (p.x >> 4))).toBeLessThan(40);

    // Walking into one, three times: hurt, hurt, ko; then back on their feet in a puff.
    const t = createLanternRoad(5);
    t.enemies = t.enemies.filter((e) => e.kind === 'oni').slice(0, 1);
    const foe = t.enemies[0]!;
    run(t, 2, () => only(0));
    const q = t.players[0]!;
    t.cam = Math.max(0, Math.floor(px(foe.x)) - 200);
    const hits: string[] = [];
    for (let hit = 1; hit <= 3; hit++) {
      q.hurt = 0;
      q.ko = 0;
      q.x = foe.x;
      q.y = foe.y;
      foe.stun = 0;
      hits.push(...kinds(cuesOf(t, 0)));
    }
    expect(hits).toEqual(['hurt', 'hurt', 'ko']);
    const back = cuesOf(t, 0, 200);
    expect(kinds(back)).toContain('puff');
  });

  it('a fall into the river, and a last-heart fall that is the knock-out', () => {
    const s = quiet();
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    const drop = () => {
      s.cam = 1100;
      p.x = (1100 + 200) * SUB;
      p.y = 10 * LR_TILE * SUB;
      return kinds(cuesOf(s, 0, 40));
    };
    const heard = drop();
    expect(heard).toContain('fall');
    expect(heard).toContain('puff');
    expect(heard).not.toContain('ko');
    // On their last heart the fall is the knock-out: one sound, not two.
    p.hp = 1;
    p.hurt = 0;
    const last = drop();
    expect(last).toContain('ko');
    expect(last).not.toContain('fall');
    expect(p.ko).toBeGreaterThan(0);
  });

  it('the Great Lantern coming down, its fire, its shake and slam, its hits, its end, the gate, the clear', () => {
    const s = atShrine(2);
    s.enemies = createLanternRoad(3).enemies; // the street's yokai, to flee
    for (const p of s.players) p.hurt = 99999;
    const heard: LrCue[] = [];
    for (let f = 0; f < 900; f++) stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT, 0, 0], heard);
    const seen = new Set(kinds(heard));
    for (const kind of ['boss-enter', 'boss-fire', 'boss-shake', 'boss-slam']) expect(seen.has(kind), kind).toBe(true);
    // One enter, and the yokai fleeing score no 'beaten' (they are all gone).
    expect(kinds(heard).filter((k) => k === 'boss-enter')).toHaveLength(1);
    expect(seen.has('beaten')).toBe(false);
    expect(s.enemies).toEqual([]);

    const t = atShrine(1);
    const p = t.players[0]!;
    run(t, 2, () => only(0));
    p.hurt = 999999;
    const b = t.boss;
    b.stage = 'fight';
    b.move = 'dazed';
    b.t = 150;
    b.maxHp = 2;
    b.hp = 2;
    b.x = p.x + LR_PLAYER_W + 4 * SUB;
    b.y = (LR_ROWS - 2) * LR_TILE * SUB - bossBox().h;
    const fight: LrCue[] = [];
    for (let f = 0; f < 60; f++) stepLanternRoad(t, only(f % 24 === 0 ? PAD_B : 0), fight);
    expect(kinds(fight)).toEqual(['swing', 'boss-hit', 'swing', 'boss-hit', 'boss-down', 'swing']);
    expect(b.stage).toBe('dying');
    const end = cuesOf(t, 0, BOSS_DYING_FRAMES + GATE_OPEN_FRAMES);
    expect(kinds(end)).toEqual(['gate']);
    expect(end[0]!.x).toBe(LR_GATE_COL * LR_TILE);
    p.x = (LR_GATE_COL - 1) * LR_TILE * SUB;
    const through = cuesOf(t, PAD_RIGHT, 60);
    expect(kinds(through)).toContain('clear');
    expect(t.phase).toBe('clear');
  });

  it('leave the state exactly as it is without them, through the Great Lantern, the card and into the post town', () => {
    const silent = createLanternRoad(7);
    const heard = createLanternRoad(7);
    const cues: LrCue[] = [];
    let cleared = -1;
    const pads = (s: LrState, f: number) => [0, 1, 2, 3].map((seat) => {
      // Seat 4 steps away during the card and comes back on the next lap.
      if (seat === 3 && cleared >= 0 && f > cleared + 60 && f < cleared + CLEAR_FRAMES + 60) return 0;
      return f > seat * 90 ? bot(s, seat, f) : 0;
    });
    let f = 0;
    for (; f < 60 * 60 * 8 && (cleared < 0 || f < cleared + CLEAR_FRAMES + 300); f++) {
      stepLanternRoad(silent, pads(silent, f));
      stepLanternRoad(heard, pads(heard, f), cues);
      if (f % 32 === 0) expect(checkLanternRoad(heard), `frame ${f}`).toBe(checkLanternRoad(silent));
      if (cleared < 0 && silent.phase === 'clear') cleared = f;
    }
    expect(cleared).toBeGreaterThan(0);
    expect(silent.stage).toBe(TOWN_AT);
    expect(silent.players[3]!.on).toBe(true);
    expect(JSON.stringify(heard)).toBe(JSON.stringify(silent));
    const seen = new Set<string>(cues.map((c) => c.kind));
    for (const kind of ['jump', 'swing', 'hit', 'beaten', 'coin', 'boss-enter', 'boss-slam', 'boss-hit', 'boss-down', 'gate', 'clear', 'puff']) {
      expect(seen.has(kind), kind).toBe(true);
    }
    // And every cue is placed somewhere on the road.
    for (const c of cues) {
      expect(Number.isInteger(c.x)).toBe(true);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(LR_LEVEL_W + 64);
    }
  });
});

describe('save states from a peer', () => {
  it('refuses anything that is not a state', () => {
    const good = createLanternRoad(3);
    run(good, 30, () => only(PAD_RIGHT));
    expect(restoreLanternRoad(JSON.parse(JSON.stringify(good)))).not.toBeNull();
    const bad = (patch: (s: Record<string, unknown>) => void) => {
      const s = JSON.parse(JSON.stringify(good)) as Record<string, unknown>;
      patch(s);
      return restoreLanternRoad(s);
    };
    expect(restoreLanternRoad(null)).toBeNull();
    expect(restoreLanternRoad('state')).toBeNull();
    expect(bad((s) => { s.v = 1; })).toBeNull();
    expect(bad((s) => { s.players = []; })).toBeNull();
    expect(bad((s) => { (s.players as Array<Record<string, unknown>>)[0]!.x = 1.5; })).toBeNull();
    expect(bad((s) => { (s.players as Array<Record<string, unknown>>)[0]!.hp = 99; })).toBeNull();
    expect(bad((s) => { (s.enemies as unknown[]).push({ kind: 'dragon' }); })).toBeNull();
    expect(bad((s) => { s.items = new Array(1000).fill((s.items as unknown[])[0]); })).toBeNull();
    expect(bad((s) => { s.cam = -5; })).toBeNull();
    expect(bad((s) => { s.phase = 'boss'; })).toBeNull();
    // Past the puff of smoke's last frame: the painter would draw a
    // negative radius.
    expect(bad((s) => { (s.enemies as Array<Record<string, unknown>>)[0]!.dying = 255; })).toBeNull();
    expect(bad((s) => { (s.enemies as Array<Record<string, unknown>>)[0]!.dying = DYING_FRAMES; })).not.toBeNull();
    // The guardian, its fire and the puffs are checked too: the painter
    // reads their timers as fractions.
    expect(bad((s) => { (s.boss as Record<string, unknown>).stage = 'asleep'; })).toBeNull();
    expect(bad((s) => { (s.boss as Record<string, unknown>).hp = 50; })).toBeNull();
    expect(bad((s) => { Object.assign(s.boss as object, { stage: 'dying', t: BOSS_DYING_FRAMES + 1 }); })).toBeNull();
    expect(bad((s) => { s.shots = [{ kind: 'flame', x: 0, y: 0, vx: 0, vy: 0, t: FLAME_FRAMES + 1 }]; })).toBeNull();
    expect(bad((s) => { s.shots = [{ kind: 'flame', x: 0, y: 0, vx: 0, vy: 0, t: FLAME_FRAMES }]; })).not.toBeNull();
    expect(bad((s) => { s.puffs = [{ x: 0, y: 0, seat: 0, t: PUFF_FRAMES + 1 }]; })).toBeNull();
    expect(bad((s) => { s.puffs = [{ x: 0, y: 0, seat: 9, t: 1 }]; })).toBeNull();
  });

  it('carries a save taken mid-fight on exactly', () => {
    const pads = (s: LrState, f: number) => [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(s, seat, f) : 0));
    const a = atShrine(2, 11);
    for (let f = 0; f < 700; f++) stepLanternRoad(a, pads(a, f));
    expect(a.boss.stage).toBe('fight');
    const c = restoreLanternRoad(JSON.parse(JSON.stringify(a)))!;
    expect(c).not.toBeNull();
    for (let f = 700; f < 1600; f++) {
      stepLanternRoad(a, pads(a, f));
      stepLanternRoad(c, pads(c, f));
    }
    expect(JSON.stringify(c)).toBe(JSON.stringify(a));
  });
});
