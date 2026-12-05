/**
 * 🏮❄️ Lantern Road's stage 4, the Snow Pass: gusts of wind across the road,
 * ice underfoot, icicles that drop on whoever walks under them, snow
 * spirits whose breath freezes a ninja solid (friends smash them out), and
 * the Snow Daruma at the summit (its snowballs, its roll, its blizzard).
 */
import { describe, expect, it } from 'vitest';
import {
  BLIZZARD_FRAMES, BLIZZARD_ICICLE, BLIZZARD_PUSH, BOSS_DYING_FRAMES, BOSS_ENTER_FRAMES, CLEAR_FRAMES, DAZED_FRAMES,
  FREEZE_FRAMES, FROST_FRAMES, GATE_OPEN_FRAMES, GUST_CALM, GUST_PERIOD, GUST_PUSH, GUST_PUSH_AIR, GUST_WARN, ICE_ACCEL,
  ICE_FREE_POINTS, ICE_MASH, ICE_SMASH, ICICLE_SHAKE, LR_GEAR, LR_NOTE, LR_PLAYER_H, LR_PLAYER_W, LR_ROWS, LR_STAGES,
  LR_TILE, LR_VIEW_W, MAX_HP, PAD_A, PAD_B, PAD_PRESENT, PAD_RIGHT, PAD_UP, ROLL_FRAMES, STAND_FRAMES, SUB,
  THROW_FRAMES, THROWS, TUCK_FRAMES, YUKI_BREATH, bossBody, bossBox, createLanternRoad, enemyBox, gustOf, isIce, isLedge,
  isSolid, levelOf, noteText, restoreLanternRoad, stepLanternRoad, type LrCue, type LrState,
} from './lanternRoad';
import { bot } from './lanternRoadBotKit';

const SNOW_AT = LR_STAGES.findIndex((lv) => lv.id === 'snow');
const SNOW = LR_STAGES[SNOW_AT]!;
const STREET = (LR_ROWS - 2) * LR_TILE * SUB;

const run = (s: LrState, frames: number, pads: (f: number) => readonly number[], cues?: LrCue[]) => {
  for (let f = 0; f < frames; f++) stepLanternRoad(s, pads(f), cues);
};
const only = (pad: number) => [PAD_PRESENT | pad, 0, 0, 0];
const seats = (n: number, pad = 0) => [0, 1, 2, 3].map((seat) => (seat < n ? PAD_PRESENT | pad : 0));
const kinds = (cues: readonly LrCue[]) => cues.map((c) => c.kind);

/** The pass past its card, `n` players on it, no yokai, the wind calm. */
function pass(n = 1, seed = 1): LrState {
  const s = createLanternRoad(seed, SNOW_AT);
  run(s, 2, () => seats(n));
  s.intro = 0;
  s.enemies = [];
  s.items = [];
  s.gust = 0;
  s.players.forEach((p) => { p.hurt = 0; });
  return s;
}

/** A player standing on the ground with their middle at `x` (px), the
 *  picture moved to show them. */
function standAt(s: LrState, seat: number, x: number, face: 1 | -1 = 1): void {
  const lv = levelOf(s);
  const p = s.players[seat]!;
  p.x = x * SUB - LR_PLAYER_W / 2;
  p.y = STREET - LR_PLAYER_H;
  p.vx = 0;
  p.vy = 0;
  p.ground = true;
  p.face = face;
  s.cam = Math.max(0, Math.min(lv.w - LR_VIEW_W, x - LR_VIEW_W / 2));
}

/** Frost breathed right onto a player: frozen on the next frame. */
function frost(s: LrState, seat: number): void {
  const p = s.players[seat]!;
  s.shots.push({ kind: 'frost', x: p.x, y: p.y, vx: 0, vy: 0, t: FROST_FRAMES });
}

/** Columns of the first run of ice on the street. */
function iceRun(): [number, number] {
  const row = LR_ROWS - 2;
  let c0 = 0;
  while (!isIce(SNOW, c0, row)) c0++;
  let c1 = c0;
  while (isIce(SNOW, c1 + 1, row)) c1++;
  return [c0, c1];
}

/** A column of the first chasm on the pass: no ground and no bridge. */
function chasm(): number {
  let col = 0;
  while (isSolid(SNOW, col, LR_ROWS - 2) || isSolid(SNOW, col, LR_ROWS - 1) || isLedge(SNOW, col, LR_ROWS - 2)) col++;
  return col;
}

describe('the Snow Pass', () => {
  it('is stage 4, after Hot Spring Village: windy, icy, with icicles, snow spirits and the Snow Daruma at its gate', () => {
    expect(SNOW_AT).toBe(LR_STAGES.findIndex((lv) => lv.id === 'hot-spring') + 1);
    expect(SNOW.number).toBe(4);
    expect(SNOW.kind).toBe('stage');
    expect(SNOW.title).toBe('SNOW PASS');
    expect(SNOW.boss).toBe('snowman');
    expect(SNOW.windy).toBe(true);
    for (const lv of LR_STAGES) if (lv !== SNOW) expect(lv.windy).toBe(false);
    const s = createLanternRoad(1, SNOW_AT);
    const enemies = new Set(s.enemies.map((e) => e.kind));
    expect(enemies.has('icicle')).toBe(true);
    expect(enemies.has('yuki')).toBe(true);
    const [c0, c1] = iceRun();
    expect(c1 - c0).toBeGreaterThanOrEqual(4);
  });
});

describe('the wind', () => {
  it('comes round in gusts: calm, the snow streaking its way as a warning, then it blows', () => {
    const s = pass(1);
    s.gust = 0;
    const phases: Record<string, number> = { calm: 0, warn: 0, blow: 0 };
    const cues: LrCue[] = [];
    for (let f = 0; f < GUST_PERIOD; f++) {
      stepLanternRoad(s, only(0), cues);
      phases[gustOf(s).phase]! += 1;
    }
    expect(phases).toEqual({ calm: GUST_CALM, warn: GUST_WARN, blow: GUST_PERIOD - GUST_CALM - GUST_WARN });
    expect(kinds(cues).filter((k) => k === 'gust')).toHaveLength(1);
  });

  it('blows into the group\'s faces two times in three, by the game\'s dice (every copy the same)', () => {
    const ways = (seed: number) => {
      const s = pass(1, seed);
      const out: number[] = [];
      for (let g = 0; g < 30; g++) {
        run(s, GUST_PERIOD, () => only(0));
        out.push(s.gustDir);
        standAt(s, 0, 200);
      }
      return out;
    };
    const a = ways(3);
    expect(ways(3)).toEqual(a);
    const back = a.filter((d) => d < 0).length;
    expect(back).toBeGreaterThan(a.length / 2);
    expect(back).toBeLessThan(a.length);
  });

  it('pushes everyone while it blows (harder in the air), not while it\'s calm', () => {
    const s = pass(2);
    standAt(s, 0, 200);
    standAt(s, 1, 260);
    const p = s.players[0]!;
    const q = s.players[1]!;
    q.y = STREET - LR_PLAYER_H - 60 * SUB;
    q.ground = false;
    s.gust = GUST_CALM + GUST_WARN;
    s.gustDir = -1;
    const x0 = p.x;
    const y0 = q.x;
    run(s, 1, () => seats(2));
    expect(gustOf(s).phase).toBe('blow');
    expect(p.x - x0).toBe(-GUST_PUSH);
    expect(q.x - y0).toBe(-GUST_PUSH_AIR);
    // Calm: they stand where they are.
    s.gust = 0;
    standAt(s, 1, 260);
    const x1 = p.x;
    run(s, 30, () => seats(2));
    expect(p.x).toBe(x1);
  });

  it('doesn\'t move a ninja frozen in their ice, in a gust or in the Snow Daruma\'s blizzard', () => {
    // A gust blows: the ice holds them where they stand (on a plank bridge,
    // it would otherwise push them off into the chasm), while their friend
    // is blown along.
    const s = pass(2);
    standAt(s, 0, 200);
    standAt(s, 1, 260);
    s.gust = GUST_CALM + GUST_WARN;
    s.gustDir = -1;
    frost(s, 0);
    run(s, 1, () => seats(2));
    const p = s.players[0]!;
    const q = s.players[1]!;
    expect(p.ice).toBeGreaterThan(0);
    const [px, py, hp, qx] = [p.x, p.y, p.hp, q.x];
    run(s, 60, () => seats(2));
    expect(gustOf(s).phase).toBe('blow');
    expect(p.ice).toBeGreaterThan(0);
    expect([p.x, p.y, p.hp]).toEqual([px, py, hp]);
    expect(q.x).toBe(qx - 60 * GUST_PUSH);
    // The blizzard doesn't either.
    const top = pass(1);
    const b = top.boss;
    Object.assign(b, { stage: 'fight', move: 'blizzard', t: BLIZZARD_FRAMES, maxHp: 20, hp: 20 });
    standAt(top, 0, SNOW.arenaCam + 120);
    top.cam = SNOW.arenaCam;
    frost(top, 0);
    run(top, 1, () => only(0));
    const r = top.players[0]!;
    expect(r.ice).toBeGreaterThan(0);
    top.shots = [];
    r.hurt = 300;
    const rx = r.x;
    run(top, 30, () => only(0));
    expect(b.move).toBe('blizzard');
    expect(r.x).toBe(rx);
  });

  it('drops when the Snow Daruma comes, and nowhere else blows at all', () => {
    const s = pass(1);
    s.boss.stage = 'fight';
    s.gust = GUST_CALM + GUST_WARN + 10;
    expect(gustOf(s).phase).toBe('calm');
    const road = createLanternRoad(1, 0);
    run(road, GUST_PERIOD, () => only(0));
    expect(road.gust).toBe(0);
    expect(gustOf(road).phase).toBe('calm');
  });
});

describe('the ice', () => {
  it('is solid but slippery: slow to get going, and slow to stop', () => {
    const slide = (onIce: boolean) => {
      const s = pass(1);
      const [c0] = iceRun();
      standAt(s, 0, (onIce ? c0 + 2 : c0 - 8) * LR_TILE);
      const p = s.players[0]!;
      run(s, 4, () => only(PAD_RIGHT));
      const start = p.vx;
      run(s, 30, () => only(PAD_RIGHT));
      const x = p.x;
      let stop = 0;
      while (p.vx !== 0 && stop < 100) {
        stepLanternRoad(s, only(0));
        stop++;
      }
      expect(p.y + LR_PLAYER_H).toBe(STREET);
      return { start, stop, slid: p.x - x };
    };
    const ice = slide(true);
    const ground = slide(false);
    expect(ice.start).toBe(4 * ICE_ACCEL);
    expect(ground.start).toBeGreaterThan(ice.start * 3);
    expect(ice.stop).toBeGreaterThan(ground.stop * 3);
    expect(ice.slid).toBeGreaterThan(ground.slid * 3);
  });
});

describe('icicles', () => {
  /** The pass with just the first icicle, and a player `dx` px from under it. */
  function under(dx: number): { s: LrState; ice: LrState['enemies'][number] } {
    const s = pass(1);
    const ice = createLanternRoad(1, SNOW_AT).enemies.find((e) => e.kind === 'icicle')!;
    s.enemies = [ice];
    standAt(s, 0, ice.x / SUB + enemyBox('icicle').w / SUB / 2 + dx);
    return { s, ice };
  }

  it('hang harmless and out of reach while nobody is under them', () => {
    const { s, ice } = under(60);
    const y = ice.y;
    run(s, 200, () => only(0));
    expect(ice.wet).toBe(true);
    expect(ice.y).toBe(y);
    expect(s.players[0]!.hp).toBe(MAX_HP);
  });

  it('shake once someone walks under, drop, and hurt whoever they land on, shattering', () => {
    const { s, ice } = under(0);
    const p = s.players[0]!;
    run(s, ICICLE_SHAKE - 2, () => only(0));
    expect(ice.wet).toBe(true);
    const cues: LrCue[] = [];
    let f = 0;
    for (; f < 120 && ice.dying === 0; f++) stepLanternRoad(s, only(0), cues);
    expect(ice.dying).toBeGreaterThan(0);
    expect(p.hp).toBe(MAX_HP - 1);
    expect(kinds(cues)).toContain('shatter');
  });

  it('can be smashed with a staff as they fall, for points', () => {
    const { s, ice } = under(0);
    const p = s.players[0]!;
    // Under it, it shakes; out from under it a step, and a swing timed for
    // when it comes down past them.
    run(s, ICICLE_SHAKE + 2, () => only(0));
    expect(ice.wet).toBe(false);
    const score = p.score;
    standAt(s, 0, ice.x / SUB + enemyBox('icicle').w / SUB / 2 - 14);
    const h = enemyBox('icicle').h;
    let swung = false;
    let f = 0;
    for (; f < 60 && ice.dying === 0; f++) {
      const swing = !swung && ice.y + h >= STREET - 40 * SUB;
      if (swing) swung = true;
      stepLanternRoad(s, only(swing ? PAD_B : 0));
    }
    expect(ice.dying).toBeGreaterThan(0);
    expect(ice.y + h).toBeLessThan(STREET);
    expect(p.hp).toBe(MAX_HP);
    expect(p.score).toBeGreaterThan(score);
  });
});

describe('snow spirits', () => {
  it('drift at a player and every few seconds breathe a frost that freezes them solid', () => {
    const s = pass(1);
    const yuki = createLanternRoad(1, SNOW_AT).enemies.find((e) => e.kind === 'yuki')!;
    s.enemies = [yuki];
    standAt(s, 0, yuki.x / SUB - 70);
    const p = s.players[0]!;
    const cues: LrCue[] = [];
    let f = 0;
    for (; f < YUKI_BREATH * 2 && p.ice === 0; f++) stepLanternRoad(s, only(0), cues);
    expect(kinds(cues)).toContain('breath');
    expect(kinds(cues)).toContain('freeze');
    expect(p.ice).toBeGreaterThan(FREEZE_FRAMES - 60);
    expect(noteText(p.note, p.noteN)).toBe('FROZEN! WIGGLE FREE');
    expect(p.hp).toBe(MAX_HP);
  });

  it('take two hits', () => {
    const s = pass(1);
    const yuki = createLanternRoad(1, SNOW_AT).enemies.find((e) => e.kind === 'yuki')!;
    s.enemies = [yuki];
    expect(yuki.hp).toBe(2);
  });
});

describe('frozen solid', () => {
  it('a frozen ninja can\'t walk, jump or swing, and nothing hurts them; the ice lets go on its own', () => {
    const s = pass(1);
    standAt(s, 0, 200);
    const p = s.players[0]!;
    frost(s, 0);
    const cues: LrCue[] = [];
    // RIGHT held from now on: only a fresh press wiggles.
    run(s, 1, () => only(PAD_RIGHT), cues);
    expect(p.ice).toBe(FREEZE_FRAMES);
    expect(kinds(cues)).toContain('freeze');
    // An oni walks right into them: nothing.
    const oni = createLanternRoad(1, 0).enemies.find((e) => e.kind === 'oni')!;
    oni.x = p.x;
    oni.y = STREET - enemyBox('oni').h;
    s.enemies = [oni];
    const x = p.x;
    run(s, 60, () => only(PAD_RIGHT));
    expect(p.x).toBe(x);
    expect(p.hp).toBe(MAX_HP);
    s.enemies = [];
    const thaw: LrCue[] = [];
    run(s, FREEZE_FRAMES - 61, () => only(PAD_RIGHT), thaw);
    expect(p.ice).toBe(1);
    run(s, 1, () => only(PAD_RIGHT), thaw);
    expect(p.ice).toBe(0);
    expect(kinds(thaw)).toContain('thaw');
    expect(p.note).toBe(LR_NOTE.none);
    // A moment safe as they come out.
    expect(p.hurt).toBeGreaterThan(0);
    run(s, 10, () => only(PAD_RIGHT));
    expect(p.x).toBeGreaterThan(x);
  });

  it('frozen in mid-air, they hang there in their ice (over a chasm too) and drop once it lets go', () => {
    const s = pass(1);
    const p = s.players[0]!;
    standAt(s, 0, chasm() * LR_TILE + 8);
    // Up over the gap, mid-jump.
    p.y -= 40 * SUB;
    p.ground = false;
    p.vx = 24;
    p.vy = -20;
    frost(s, 0);
    run(s, 1, () => only(0));
    expect(p.ice).toBe(FREEZE_FRAMES);
    const { x, y } = p;
    const cues: LrCue[] = [];
    run(s, 120, () => only(0), cues);
    expect([p.x, p.y, p.vy, p.hp]).toEqual([x, y, 0, MAX_HP]);
    expect(kinds(cues)).not.toContain('fall');
    p.ice = 1;
    run(s, 10, () => only(0));
    expect(p.ice).toBe(0);
    expect(p.y).toBeGreaterThan(y);
  });

  it('every press wiggles some of the ice loose', () => {
    const s = pass(1);
    standAt(s, 0, 200);
    const p = s.players[0]!;
    frost(s, 0);
    run(s, 1, () => only(0));
    let f = 0;
    for (; f < FREEZE_FRAMES && p.ice > 0; f++) stepLanternRoad(s, only(f % 2 === 0 ? PAD_A : 0));
    expect(f).toBeLessThan(FREEZE_FRAMES / 4);
    expect(f).toBeGreaterThanOrEqual(Math.floor(FREEZE_FRAMES / (ICE_MASH / 2 + 1)) - 2);
  });

  it('a friend\'s staff smashes them out, for points', () => {
    const s = pass(2);
    standAt(s, 0, 200);
    standAt(s, 1, 186, 1);
    const p = s.players[0]!;
    const friend = s.players[1]!;
    frost(s, 0);
    run(s, 1, () => seats(2));
    expect(p.ice).toBe(FREEZE_FRAMES);
    const score = friend.score;
    const cues: LrCue[] = [];
    let swings = 0;
    for (let f = 0; f < 200 && p.ice > 0; f++) {
      const swing = f % 24 === 0;
      if (swing) swings++;
      stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT | (swing ? PAD_B : 0), 0, 0], cues);
    }
    expect(p.ice).toBe(0);
    expect(swings).toBe(Math.ceil(FREEZE_FRAMES / ICE_SMASH));
    expect(friend.score).toBe(score + ICE_FREE_POINTS);
    expect(kinds(cues)).toContain('thaw');
    // Their staff never hurt the one in the ice.
    expect(p.hp).toBe(MAX_HP);
  });

  it('a frozen ninja can\'t glide or throw stars', () => {
    const s = pass(1);
    standAt(s, 0, 200);
    const p = s.players[0]!;
    p.gear = LR_GEAR.pouch.bit | LR_GEAR.cape.bit;
    frost(s, 0);
    run(s, 1, () => only(0));
    stepLanternRoad(s, only(PAD_UP | PAD_B));
    expect(s.stars).toEqual([]);
  });
});

describe('the Snow Daruma', () => {
  /** The pass at its summit, the Snow Daruma rolled in and standing. */
  function summit(n = 1, seed = 1): LrState {
    const s = pass(n, seed);
    for (let seat = 0; seat < n; seat++) standAt(s, seat, SNOW.arenaTriggerX + 4 + seat * 12);
    s.cam = SNOW.arenaCam;
    run(s, 1, () => seats(n));
    expect(s.boss.stage).toBe('enter');
    run(s, BOSS_ENTER_FRAMES, () => seats(n));
    expect(s.boss.stage).toBe('fight');
    return s;
  }
  /** Players out of the way, at the summit's left edge, safe a while. */
  const aside = (s: LrState) => s.players.forEach((p, seat) => {
    if (!p.on) return;
    standAt(s, seat, SNOW.arenaCam + 20 + seat * 4);
    s.cam = SNOW.arenaCam;
  });

  it('rolls in from the right as a great snowball when the group reaches the summit, and stands', () => {
    const s = pass(1);
    standAt(s, 0, SNOW.arenaTriggerX + 4);
    s.cam = SNOW.arenaCam;
    run(s, 1, () => only(0));
    expect(s.boss.stage).toBe('enter');
    const x0 = s.boss.x;
    run(s, BOSS_ENTER_FRAMES / 2, () => only(0));
    expect(s.boss.x).toBeLessThan(x0);
    run(s, BOSS_ENTER_FRAMES / 2, () => only(0));
    expect(s.boss.stage).toBe('fight');
    expect(s.boss.move).toBe('stand');
    expect(s.boss.maxHp).toBe(16 + 4);
    // The wind has dropped.
    expect(gustOf(s).phase).toBe('calm');
  });

  it('its coming shakes anyone frozen out of the ice and blows the frost away, before the picture slides onto the summit', () => {
    const s = pass(2);
    const a = s.players[0]!;
    standAt(s, 0, SNOW.arenaCam - 60);
    standAt(s, 1, SNOW.arenaCam - 20);
    frost(s, 0);
    run(s, 1, () => seats(2));
    expect(a.ice).toBe(FREEZE_FRAMES);
    // Another breath on its way to them.
    s.shots.push({ kind: 'frost', x: a.x + 40 * SUB, y: a.y, vx: -8, vy: 0, t: FROST_FRAMES });
    const x = a.x;
    // Their friend reaches the summit, leaving them at the picture's left.
    standAt(s, 1, SNOW.arenaTriggerX + 4);
    expect(a.x).toBeGreaterThan(s.cam * SUB);
    const cues: LrCue[] = [];
    run(s, 1, () => seats(2), cues);
    expect(s.boss.stage).toBe('enter');
    expect(a.ice).toBe(0);
    expect(kinds(cues)).toContain('thaw');
    expect(s.shots.filter((sh) => sh.kind === 'frost')).toEqual([]);
    for (let f = 0; f < BOSS_ENTER_FRAMES; f++) {
      stepLanternRoad(s, seats(2));
      expect(a.ice).toBe(0);
    }
    // The picture slid onto the summit, walking them along by its edge.
    expect(s.cam).toBe(SNOW.arenaCam);
    expect(a.x).toBeGreaterThan(x);
  });

  it('stands, then in turn throws three snowballs, tucks in and rolls across to sit dizzy, or blows a blizzard', () => {
    const s = summit(1);
    const b = s.boss;
    const moves: string[] = [b.move];
    for (let f = 0; f < 3 * STAND_FRAMES + THROW_FRAMES + TUCK_FRAMES + ROLL_FRAMES + DAZED_FRAMES + BLIZZARD_FRAMES + 60; f++) {
      s.players[0]!.hurt = 30;
      s.players[0]!.hp = MAX_HP;
      stepLanternRoad(s, only(0));
      if (b.move !== moves[moves.length - 1]) moves.push(b.move);
    }
    expect(moves.slice(0, 9)).toEqual(['stand', 'throw', 'stand', 'tuck', 'roll', 'dazed', 'stand', 'blizzard', 'stand']);
  });

  it('lobs its three snowballs onto a player who stands still, however far across the summit; they burst where they come down', () => {
    // From where it stands on the right, and from the far left where its
    // roll leaves it, at a player across the whole summit.
    const left = (SNOW.arenaCam + 8) * SUB;
    for (const [from, away] of [[0, -40], [0, -100], [0, -150], [0, -250], [0, -340], [left, 150], [left, 300], [left, 440]] as const) {
      const s = summit(1);
      const b = s.boss;
      const p = s.players[0]!;
      if (from) b.x = from;
      const mid = (b.x + bossBox('snowman').w / 2) / SUB;
      let thrown = 0;
      let hits = 0;
      const cues: LrCue[] = [];
      for (let f = 0; f < STAND_FRAMES + THROW_FRAMES + 80; f++) {
        standAt(s, 0, mid + away, away < 0 ? 1 : -1);
        s.cam = SNOW.arenaCam;
        p.hurt = 0;
        p.hp = MAX_HP;
        const before = s.shots.filter((sh) => sh.kind === 'snowball').length;
        stepLanternRoad(s, only(0), cues);
        if (s.shots.filter((sh) => sh.kind === 'snowball' && sh.t === 0).length > before) thrown++;
        if (p.hp < MAX_HP) hits++;
      }
      expect(thrown, `${from ? 'left' : 'right'} ${away}`).toBe(THROWS.length);
      expect(hits, `${from ? 'left' : 'right'} ${away}`).toBe(THROWS.length);
      expect(kinds(cues)).toContain('shatter');
    }
  });

  it('its roll hurts; standing, its body doesn\'t', () => {
    const s = summit(1);
    const b = s.boss;
    const p = s.players[0]!;
    // Right up against it while it stands.
    standAt(s, 0, b.x / SUB + 10, 1);
    s.cam = SNOW.arenaCam;
    run(s, 20, () => only(0));
    expect(p.hp).toBe(MAX_HP);
    // In the way of its roll.
    b.round = 1;
    b.t = 0;
    aside(s);
    let f = 0;
    for (; f < STAND_FRAMES + TUCK_FRAMES + ROLL_FRAMES && b.move !== 'dazed'; f++) stepLanternRoad(s, only(0));
    expect(p.hp).toBe(MAX_HP - 1);
    expect(b.move).toBe('dazed');
    // It sat down dizzy at the far side.
    expect(b.x).toBe((SNOW.arenaCam + 8) * SUB);
  });

  it('a staff reaches it whenever it isn\'t rolled up', () => {
    for (const move of ['stand', 'throw', 'blizzard', 'dazed', 'tuck', 'roll'] as const) {
      const s = summit(1);
      const b = s.boss;
      const p = s.players[0]!;
      b.move = move;
      b.t = 30;
      b.hurt = 0;
      b.vx = 0;
      const body = bossBody(b);
      standAt(s, 0, body.x / SUB - 12, 1);
      s.cam = SNOW.arenaCam;
      p.hurt = 60;
      const hp = b.hp;
      for (let f = 0; f < 10; f++) stepLanternRoad(s, only(f === 0 ? PAD_B : 0));
      expect(b.hp, move).toBe(move === 'tuck' || move === 'roll' ? hp : hp - 1);
    }
  });

  it('a star from the pouch hits it too', () => {
    const s = summit(1);
    const b = s.boss;
    const p = s.players[0]!;
    p.gear = LR_GEAR.pouch.bit;
    standAt(s, 0, (b.x + bossBox('snowman').w / 2) / SUB - 120, 1);
    s.cam = SNOW.arenaCam;
    p.hurt = 120;
    const hp = b.hp;
    stepLanternRoad(s, only(PAD_UP | PAD_B));
    expect(s.stars).toHaveLength(1);
    run(s, 60, () => only(0));
    expect(b.hp).toBe(hp - 1);
  });

  it('its blizzard blows everyone back from it while icicles come down', () => {
    const s = summit(2);
    const b = s.boss;
    b.round = 2;
    b.t = 0;
    run(s, 1, () => seats(2));
    expect(b.move).toBe('blizzard');
    const mid = b.x + bossBox('snowman').w / 2;
    standAt(s, 0, mid / SUB - 80, 1);
    standAt(s, 1, mid / SUB + 80, -1);
    s.cam = SNOW.arenaCam;
    s.players.forEach((p) => { p.hurt = 300; });
    const left = s.players[0]!.x;
    const right = s.players[1]!.x;
    run(s, 5, () => seats(2));
    expect(s.players[0]!.x).toBe(left - 5 * BLIZZARD_PUSH);
    expect(s.players[1]!.x).toBe(right + 5 * BLIZZARD_PUSH);
    let icicles = 0;
    for (let f = 0; f < BLIZZARD_FRAMES; f++) {
      const before = s.shots.filter((sh) => sh.kind === 'icicle').length;
      stepLanternRoad(s, seats(2));
      if (s.shots.filter((sh) => sh.kind === 'icicle').length > before) icicles++;
    }
    expect(icicles).toBeGreaterThanOrEqual(Math.floor(BLIZZARD_FRAMES / BLIZZARD_ICICLE) - 1);
    expect(b.move).toBe('stand');
  });

  it('beaten: it melts, the gate opens, and the run goes on', () => {
    const s = summit(1);
    const b = s.boss;
    const p = s.players[0]!;
    b.hp = 1;
    b.move = 'dazed';
    b.t = 60;
    standAt(s, 0, b.x / SUB - 12, 1);
    s.cam = SNOW.arenaCam;
    p.hurt = 60;
    const cues: LrCue[] = [];
    for (let f = 0; f < 10; f++) stepLanternRoad(s, only(f === 0 ? PAD_B : 0), cues);
    expect(b.stage).toBe('dying');
    expect(kinds(cues)).toContain('boss-down');
    run(s, BOSS_DYING_FRAMES, () => only(0));
    expect(b.stage).toBe('done');
    run(s, GATE_OPEN_FRAMES, () => only(0));
    standAt(s, 0, SNOW.gateCol * LR_TILE + 8);
    s.cam = SNOW.arenaCam;
    run(s, 2, () => only(0));
    expect(s.phase).toBe('clear');
    run(s, CLEAR_FRAMES, () => only(0));
    expect(s.stage).not.toBe(SNOW_AT);
  });
});

describe('a whole pass', () => {
  for (const n of [4, 2, 1]) {
    it(`${n === 1 ? 'one bot gets' : `${n} bots get`} over it and the Snow Daruma beaten`, () => {
      const s = createLanternRoad(1, SNOW_AT);
      let beaten = false;
      let froze = 0;
      let thawed = 0;
      const moves = new Set<string>();
      let f = 0;
      for (; f < 60 * 60 * 5 && s.stage === SNOW_AT; f++) {
        const cues: LrCue[] = [];
        stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (seat < n ? bot(s, seat, f) : 0)), cues);
        froze += kinds(cues).filter((k) => k === 'freeze').length;
        thawed += kinds(cues).filter((k) => k === 'thaw').length;
        if (s.boss.stage === 'fight') moves.add(s.boss.move);
        if (s.boss.stage === 'dying') beaten = true;
      }
      expect(beaten).toBe(true);
      expect(s.stage).not.toBe(SNOW_AT);
      expect([...moves].sort()).toEqual(['blizzard', 'dazed', 'roll', 'stand', 'throw', 'tuck']);
      expect(thawed).toBe(froze);
      expect(f).toBeLessThan(60 * 60 * (n === 1 ? 3 : 2));
    });
  }

  it('a save in a gust, with someone frozen and a star in the air, carries on exactly; one out of range is refused', () => {
    const s = createLanternRoad(4, SNOW_AT);
    for (let f = 0; f < 700; f++) stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(s, seat, f) : 0)));
    // Player 1 frozen, player 0 throwing a star.
    for (const p of s.players.slice(0, 2)) Object.assign(p, { ko: 0, hp: MAX_HP, hurt: 0, reel: 0, swing: 0, cool: 0, pad: 0 });
    s.players[0]!.gear = LR_GEAR.pouch.bit;
    s.players[1]!.ice = FREEZE_FRAMES - 40;
    stepLanternRoad(s, [PAD_PRESENT | PAD_UP | PAD_B, PAD_PRESENT, 0, 0]);
    expect(s.players[1]!.ice).toBeGreaterThan(0);
    expect(s.stars).toHaveLength(1);
    s.gust = GUST_CALM + GUST_WARN + 5;
    const raw = JSON.parse(JSON.stringify(s));
    // (A restored state is the object it was given: run on a copy, so the
    // refusals below patch the save as it was.)
    const b = restoreLanternRoad(JSON.parse(JSON.stringify(raw)))!;
    expect(b).not.toBeNull();
    for (let f = 700; f < 1600; f++) {
      stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(s, seat, f) : 0)));
      stepLanternRoad(b, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(b, seat, f) : 0)));
    }
    expect(JSON.stringify(b)).toBe(JSON.stringify(s));
    const player = (patch: Record<string, unknown>) => ({ ...raw, players: raw.players.map((p: object, k: number) => (k === 1 ? { ...p, ...patch } : p)) });
    expect(restoreLanternRoad(player({ ice: FREEZE_FRAMES + 1 }))).toBeNull();
    expect(restoreLanternRoad(player({ ice: -1 }))).toBeNull();
    expect(restoreLanternRoad({ ...raw, gust: GUST_PERIOD })).toBeNull();
    expect(restoreLanternRoad({ ...raw, gustDir: 0 })).toBeNull();
    expect(restoreLanternRoad({ ...raw, boss: { ...raw.boss, move: 'kettle' } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, shots: [{ kind: 'frost', x: 0, y: 0, vx: 0, vy: 0, t: FROST_FRAMES + 1 }] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, enemies: [...raw.enemies, { ...raw.enemies[0], kind: 'snowflake' }] })).toBeNull();
  });
});
