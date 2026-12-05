/**
 * 🏮🪁 Lantern Road's stage 5, Kite Flight: every ninja on a kite over the
 * clouds, flying eight ways while the picture moves on by itself, stars
 * thrown with B held; crows, tengu whose fans blow gales, thunderclouds
 * that strike, and the Thunder Drummer in the eye of the storm.
 */
import { describe, expect, it } from 'vitest';
import {
  BEAT_FRAMES, BEATS, BOLT_STRIKE, BOLT_W, BOLT_WARN, BOSS_DYING_FRAMES, BOSS_ENTER_FRAMES, CLEAR_FRAMES, CLOUD_PERIOD,
  DAZED_FRAMES, FLOAT_FRAMES, GALE_FRAMES, GATE_OPEN_FRAMES, INTRO_FRAMES, KITE_FIRE, KITE_STAR_FRAMES, KITE_STARS,
  LR_GEAR, LR_PLAYER_H, LR_PLAYER_W, LR_ROWS, LR_SEATS, LR_STAGES, LR_VIEW_W, MAX_HP, PAD_A, PAD_B, PAD_DOWN, PAD_LEFT,
  PAD_PRESENT, PAD_RIGHT, PAD_UP, RAIN_EVERY, RAIN_FRAMES, SKY_LOW, SKY_TOP, SPARK_AT, SPARK_FRAMES, SUB, SWING_COOL,
  SWING_FRAMES, TENGU_FAN, TENGU_WAVES, THUNDER_LOW, THUNDER_TOP, ZAP_CHARGE, ZAP_FRAMES, bossBody, bossBox, cloudBolt,
  cloudPhase, createLanternRoad, enemyBox, isLedge, isSolid, restoreLanternRoad, stepLanternRoad, thunderBeam,
  thunderMouth, type LrCue, type LrEnemy, type LrEnemyKind, type LrState,
} from './lanternRoad';
import { bot } from './lanternRoadBotKit';

const KITES_AT = LR_STAGES.findIndex((lv) => lv.id === 'kites');
const KITES = LR_STAGES[KITES_AT]!;

const run = (s: LrState, frames: number, pads: (f: number) => readonly number[], cues?: LrCue[]) => {
  for (let f = 0; f < frames; f++) stepLanternRoad(s, pads(f), cues);
};
const only = (pad: number) => [PAD_PRESENT | pad, 0, 0, 0];
const seats = (n: number, pad = 0) => [0, 1, 2, 3].map((seat) => (seat < n ? PAD_PRESENT | pad : 0));
const kinds = (cues: readonly LrCue[]) => cues.map((c) => c.kind);

/** The sky past its card, `n` players up, no yokai or coins about; with
 *  `still`, the card is put back up so the picture waits (a while). */
function sky(n = 1, still = false, seed = 1): LrState {
  const s = createLanternRoad(seed, KITES_AT);
  run(s, 2, () => seats(n));
  s.intro = still ? INTRO_FRAMES : 0;
  s.enemies = [];
  s.items = [];
  s.players.forEach((p) => { p.hurt = 0; });
  return s;
}

/** Where the picture's left edge is, SUB. */
const left = (s: LrState) => s.cam * SUB + s.camSub;
/** A kite at rest, its flyer's middle `x` px across the picture and the
 *  top of them `y` px down it. */
function flyAt(s: LrState, seat: number, x: number, y: number, face: 1 | -1 = 1): void {
  const p = s.players[seat]!;
  p.x = left(s) + x * SUB - LR_PLAYER_W / 2;
  p.y = y * SUB;
  p.vx = 0;
  p.vy = 0;
  p.face = face;
}
/** How far across the picture a flyer is (their left), SUB. */
const across = (s: LrState, seat: number) => s.players[seat]!.x - left(s);

const SPAWNED = createLanternRoad(1, KITES_AT).enemies;
/** One of the sky's yokai with its middle `x` px across the picture and
 *  `y` px down it. */
function yokai(s: LrState, kind: LrEnemyKind, x: number, y: number, t = 1): LrEnemy {
  const box = enemyBox(kind);
  const e = { ...SPAWNED.find((en) => en.kind === kind)! };
  e.x = left(s) + x * SUB - box.w / 2;
  e.y = y * SUB - box.h / 2;
  e.homeY = e.y;
  e.t = t;
  s.enemies.push(e);
  return e;
}

describe('Kite Flight', () => {
  it('is stage 5, after the Snow Pass: over the clouds, nothing solid, the Thunder Drummer at its end', () => {
    expect(KITES_AT).toBe(LR_STAGES.findIndex((lv) => lv.id === 'snow') + 1);
    expect(KITES.number).toBe(5);
    expect(KITES.kind).toBe('stage');
    expect(KITES.title).toBe('KITE FLIGHT');
    expect(KITES.boss).toBe('thunder');
    expect(KITES.flight).toBe(true);
    expect(KITES.scroll).toBeGreaterThan(0);
    for (const lv of LR_STAGES) if (lv !== KITES) expect(lv.flight).toBe(false);
    for (let col = 0; col < KITES.cols; col++) {
      for (let row = 0; row < LR_ROWS; row++) expect(isSolid(KITES, col, row) || isLedge(KITES, col, row)).toBe(false);
    }
    const s = createLanternRoad(1, KITES_AT);
    expect([...new Set(s.enemies.map((e) => e.kind))].sort()).toEqual(['cloud', 'crow', 'tengu']);
    expect(s.items.filter((it) => it.kind === 'coin').length).toBeGreaterThan(20);
  });

  it('starts everyone on a kite in the sky, one above the other; nothing falls', () => {
    const s = createLanternRoad(1, KITES_AT);
    run(s, 2, () => seats(4));
    const ys = s.players.map((p) => p.y);
    for (let seat = 1; seat < LR_SEATS; seat++) expect(ys[seat]).toBeGreaterThan(ys[seat - 1]!);
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(SKY_TOP);
      expect(y).toBeLessThanOrEqual(SKY_LOW);
    }
    run(s, 120, () => seats(4));
    expect(s.players.map((p) => p.y)).toEqual(ys);
    expect(s.players.every((p) => !p.ground)).toBe(true);
  });

  it('the picture moves on by itself once the card has gone, and carries every kite along with it', () => {
    const s = createLanternRoad(1, KITES_AT);
    s.enemies = [];
    s.items = [];
    run(s, 2, () => seats(2));
    const xs = s.players.map((p) => p.x);
    run(s, 60, () => seats(2));
    expect(s.cam).toBe(0);
    expect(s.players.map((p) => p.x)).toEqual(xs);
    run(s, INTRO_FRAMES, () => seats(2));
    const at = left(s);
    const before = s.players.map((p) => p.x);
    run(s, 160, () => seats(2));
    expect(left(s) - at).toBe(160 * KITES.scroll);
    for (const seat of [0, 1]) expect(s.players[seat]!.x - before[seat]!).toBe(160 * KITES.scroll);
  });
});

describe('flying', () => {
  it('the stick flies a kite eight ways, easing up to speed and to a stop', () => {
    const s = sky(1);
    const p = s.players[0]!;
    flyAt(s, 0, 200, 90);
    const x0 = across(s, 0);
    run(s, 1, () => only(PAD_RIGHT));
    const v1 = p.vx;
    expect(v1).toBeGreaterThan(0);
    run(s, 20, () => only(PAD_RIGHT));
    expect(p.vx).toBeGreaterThan(v1);
    const top = p.vx;
    run(s, 10, () => only(PAD_RIGHT));
    expect(p.vx).toBe(top);
    expect(across(s, 0)).toBeGreaterThan(x0);
    // Let go: it slows, then stops.
    run(s, 1, () => only(0));
    expect(p.vx).toBeGreaterThan(0);
    expect(p.vx).toBeLessThan(top);
    run(s, 20, () => only(0));
    expect(p.vx).toBe(0);
    for (const [pad, dx, dy] of [
      [PAD_UP, 0, -1], [PAD_DOWN, 0, 1], [PAD_LEFT, -1, 0], [PAD_RIGHT, 1, 0],
      [PAD_UP | PAD_RIGHT, 1, -1], [PAD_UP | PAD_LEFT, -1, -1], [PAD_DOWN | PAD_RIGHT, 1, 1], [PAD_DOWN | PAD_LEFT, -1, 1],
    ] as const) {
      flyAt(s, 0, 200, 90);
      const x = across(s, 0);
      const y = p.y;
      run(s, 20, () => only(pad));
      expect(Math.sign(across(s, 0) - x), `${pad}`).toBe(dx);
      expect(Math.sign(p.y - y), `${pad}`).toBe(dy);
    }
  });

  it('the wind sandals fly faster, every way', () => {
    const s = sky(2);
    s.players[1]!.gear = LR_GEAR.sandals.bit;
    flyAt(s, 0, 100, 60);
    flyAt(s, 1, 100, 120);
    run(s, 40, () => seats(2, PAD_RIGHT));
    expect(s.players[1]!.vx).toBeGreaterThan(s.players[0]!.vx);
    expect(across(s, 1)).toBeGreaterThan(across(s, 0));
    flyAt(s, 0, 200, 140);
    flyAt(s, 1, 300, 140);
    run(s, 30, () => seats(2, PAD_UP));
    expect(s.players[1]!.y).toBeLessThan(s.players[0]!.y);
  });

  it('the top of the sky, the clouds below and the picture\'s edges hold a kite in', () => {
    const s = sky(1);
    const p = s.players[0]!;
    flyAt(s, 0, 200, 90);
    run(s, 200, () => only(PAD_UP));
    expect(p.y).toBe(SKY_TOP);
    run(s, 200, () => only(PAD_DOWN));
    expect(p.y).toBe(SKY_LOW);
    run(s, 400, () => only(PAD_LEFT));
    expect(across(s, 0)).toBeGreaterThanOrEqual(0);
    expect(across(s, 0)).toBeLessThan(8 * SUB);
    run(s, 400, () => only(PAD_RIGHT));
    expect(across(s, 0) + LR_PLAYER_W).toBeLessThanOrEqual(LR_VIEW_W * SUB);
    expect(across(s, 0) + LR_PLAYER_W).toBeGreaterThan((LR_VIEW_W - 8) * SUB);
  });

  it('B held throws a star every few frames, three in the air at most, no pouch needed', () => {
    const s = sky(1, true);
    const p = s.players[0]!;
    expect(p.gear & LR_GEAR.pouch.bit).toBe(0);
    flyAt(s, 0, 40, 90);
    const thrown: number[] = [];
    let first = null as LrState['stars'][number] | null;
    let firstGone = -1;
    for (let f = 0; f < 140; f++) {
      const cues: LrCue[] = [];
      stepLanternRoad(s, only(PAD_B), cues);
      if (kinds(cues).includes('star')) thrown.push(f);
      first ??= s.stars[0]!;
      if (firstGone < 0 && !s.stars.includes(first)) firstGone = f;
      expect(s.stars.length).toBeLessThanOrEqual(KITE_STARS);
      if (f === 2 * KITE_FIRE) expect(s.stars).toHaveLength(KITE_STARS);
    }
    expect(thrown.slice(0, 3)).toEqual([0, KITE_FIRE, 2 * KITE_FIRE]);
    // The fourth waits for the first to fly all the way across the picture.
    expect(firstGone).toBeGreaterThan(90);
    expect(firstGone).toBeLessThanOrEqual(KITE_STAR_FRAMES);
    expect(thrown[3]).toBe(firstGone + 1);
    expect(s.stars.every((st) => st.seat === 0 && st.vx > 0)).toBe(true);
  });

  it('a star thrown from the left of the picture as it moves on crosses all of it before it\'s spent', () => {
    const s = sky(1);
    flyAt(s, 0, 12, 90);
    run(s, 1, () => only(PAD_B));
    const star = s.stars[0]!;
    const start = left(s);
    let reach = 0;
    for (let f = 0; f < KITE_STAR_FRAMES && s.stars.includes(star); f++) {
      reach = Math.max(reach, star.x - left(s));
      stepLanternRoad(s, only(0));
    }
    expect(left(s)).toBeGreaterThan(start);
    expect(s.stars).not.toContain(star);
    expect(reach).toBeGreaterThanOrEqual((LR_VIEW_W - 8) * SUB);
  });

  it('A swings the staff from a kite: a crow in reach is beaten', () => {
    const s = sky(1, true);
    flyAt(s, 0, 100, 90);
    const crow = yokai(s, 'crow', 125, 101);
    const cues: LrCue[] = [];
    run(s, 1, () => only(PAD_A), cues);
    expect(s.players[0]!.swing).toBeGreaterThan(0);
    run(s, 8, () => only(0), cues);
    expect(kinds(cues)).toContain('swing');
    expect(crow.dying).toBeGreaterThan(0);
    expect(s.players[0]!.hp).toBe(MAX_HP);
  });

  it('the staff rests a moment between swings on a kite too, however fast A is pressed', () => {
    const s = sky(1, true);
    flyAt(s, 0, 100, 90);
    const swings: number[] = [];
    for (let f = 0; f < 120; f++) {
      const cues: LrCue[] = [];
      stepLanternRoad(s, only(f % 2 === 0 ? PAD_A : 0), cues);
      if (kinds(cues).includes('swing')) swings.push(f);
    }
    expect(swings.length).toBeGreaterThan(3);
    for (let k = 1; k < swings.length; k++) {
      expect(swings[k]! - swings[k - 1]!).toBeGreaterThanOrEqual(SWING_FRAMES + SWING_COOL);
    }
  });

  it('with B held, the staff still swings the moment A is pressed: the stars keep their own time', () => {
    const s = sky(1, true);
    flyAt(s, 0, 100, 90);
    const swings: number[] = [];
    const thrown: number[] = [];
    for (let f = 0; f < 120; f++) {
      const cues: LrCue[] = [];
      stepLanternRoad(s, only(PAD_B | (f % 30 === 5 ? PAD_A : 0)), cues);
      if (kinds(cues).includes('swing')) swings.push(f);
      if (kinds(cues).includes('star')) thrown.push(f);
    }
    // Every tap of A swings, however recently a star flew...
    expect(swings).toEqual([5, 35, 65, 95]);
    expect(thrown.length).toBeGreaterThanOrEqual(KITE_STARS);
    expect(thrown.some((t) => swings.some((w) => t < w && w - t < KITE_FIRE))).toBe(true);
    // ...and no star flies while the staff is out or resting.
    for (const w of swings) expect(thrown.filter((t) => t >= w && t < w + SWING_FRAMES + SWING_COOL)).toEqual([]);
  });

  it('a knocked-out ninja comes back in the sky by the others, and a newcomer flies in beside them', () => {
    const s = sky(2);
    const [a, b] = s.players as [LrState['players'][0], LrState['players'][0]];
    flyAt(s, 0, 200, 60);
    flyAt(s, 1, 240, 140);
    b.hp = 0;
    b.ko = 1;
    run(s, 1, () => seats(2));
    expect(b.ko).toBe(0);
    expect(b.hp).toBe(MAX_HP);
    expect(b.ground).toBe(false);
    expect(Math.abs(b.y - a.y)).toBeLessThanOrEqual(8 * SUB);
    expect(across(s, 1)).toBeGreaterThan(0);
    expect(across(s, 1)).toBeLessThan(LR_VIEW_W * SUB);
    run(s, 1, () => seats(3));
    const c = s.players[2]!;
    expect(c.on).toBe(true);
    expect(c.y).toBeGreaterThanOrEqual(SKY_TOP);
    expect(c.y).toBeLessThanOrEqual(SKY_LOW);
    expect(Math.abs(c.x - a.x)).toBeLessThan(60 * SUB);
  });
});

describe('crows', () => {
  it('fly in from ahead; near a player they caw, turn to their height, and fly into them', () => {
    const s = sky(1, true);
    const p = s.players[0]!;
    flyAt(s, 0, 100, 120);
    const crow = yokai(s, 'crow', 400, 90);
    const x0 = crow.x;
    const cues: LrCue[] = [];
    run(s, 60, () => only(0), cues);
    expect(crow.x).toBeLessThan(x0);
    expect(kinds(cues)).not.toContain('caw');
    for (let f = 0; f < 300 && p.hp === MAX_HP; f++) stepLanternRoad(s, only(0), cues);
    expect(kinds(cues)).toContain('caw');
    expect(p.hp).toBe(MAX_HP - 1);
  });

  it('a star beats one, for points', () => {
    const s = sky(1, true);
    flyAt(s, 0, 100, 90);
    const crow = yokai(s, 'crow', 300, 101);
    const cues: LrCue[] = [];
    run(s, 40, () => only(PAD_B), cues);
    expect(crow.dying).toBeGreaterThan(0);
    expect(kinds(cues)).toContain('beaten');
    expect(s.players[0]!.score).toBe(100);
  });
});

describe('tengu', () => {
  it('fly in to a post ahead of the group and keep it as the picture moves on', () => {
    const s = sky(1);
    flyAt(s, 0, 100, 90);
    const tengu = yokai(s, 'tengu', 560, 90);
    for (let f = 0; f < 200 && !tengu.ground; f++) stepLanternRoad(s, only(0));
    expect(tengu.ground).toBe(true);
    const at = tengu.x - left(s);
    expect(at).toBeGreaterThan((LR_VIEW_W / 2) * SUB);
    expect(at + enemyBox('tengu').w).toBeLessThan(LR_VIEW_W * SUB);
    run(s, 60, () => only(0));
    expect(tengu.x - left(s)).toBe(at);
  });

  it('wave their fans every so often: a gale and two leaves at the group; after the last wave they fly off', () => {
    const s = sky(1);
    const p = s.players[0]!;
    flyAt(s, 0, 100, 90);
    const tengu = yokai(s, 'tengu', 560, 90);
    for (let f = 0; f < 200 && !tengu.ground; f++) stepLanternRoad(s, only(0));
    const fans: number[] = [];
    let f = 0;
    for (; f < 2000 && !tengu.gone; f++) {
      p.hurt = 30;
      const cues: LrCue[] = [];
      stepLanternRoad(s, only(0), cues);
      if (!kinds(cues).includes('fan')) continue;
      fans.push(f);
      if (fans.length > 1) continue;
      const gale = s.shots.filter((sh) => sh.kind === 'gale');
      const leaves = s.shots.filter((sh) => sh.kind === 'leaf');
      expect(gale).toHaveLength(1);
      expect(gale[0]!.vx).toBeLessThan(0);
      expect(leaves).toHaveLength(2);
      expect(leaves.every((l) => l.vx < 0)).toBe(true);
      expect(Math.sign(leaves[0]!.vy) * Math.sign(leaves[1]!.vy)).toBe(-1);
    }
    expect(fans).toHaveLength(TENGU_WAVES);
    for (let k = 1; k < fans.length; k++) expect(fans[k]! - fans[k - 1]!).toBe(TENGU_FAN);
    // Off over the picture's top or right edge, and gone.
    expect(tengu.gone).toBe(true);
    expect(tengu.dying).toBe(0);
    expect(f - fans[fans.length - 1]!).toBeLessThan(TENGU_FAN);
  });

  it('a tengu sent reeling just before a wave still waves all its waves: its fan waits for it', () => {
    const s = sky(1);
    const p = s.players[0]!;
    flyAt(s, 0, 100, 90);
    const tengu = yokai(s, 'tengu', 560, 90);
    for (let f = 0; f < 200 && !tengu.ground; f++) stepLanternRoad(s, only(0));
    let fans = 0;
    let stunned = false;
    for (let f = 0; f < 2000 && !tengu.gone; f++) {
      p.hurt = 30;
      if (!stunned && tengu.t === TENGU_FAN - 1) {
        // As a blow leaves it (reeling, knocked back).
        tengu.stun = 18;
        tengu.vx = 40;
        stunned = true;
      }
      const cues: LrCue[] = [];
      stepLanternRoad(s, only(0), cues);
      if (kinds(cues).includes('fan')) fans++;
    }
    expect(stunned).toBe(true);
    expect(tengu.gone).toBe(true);
    expect(fans).toBe(TENGU_WAVES);
  });

  it('a gale carries whoever it catches back with it, and blows stars away', () => {
    const s = sky(2, true);
    flyAt(s, 0, 200, 80);
    flyAt(s, 1, 200, 150);
    const x0 = across(s, 0);
    const x1 = across(s, 1);
    s.shots.push({ kind: 'gale', x: left(s) + 220 * SUB, y: 70 * SUB, vx: -40, vy: 0, t: GALE_FRAMES });
    run(s, 60, () => seats(2));
    expect(across(s, 0)).toBeLessThan(x0 - 30 * SUB);
    expect(across(s, 1)).toBe(x1);
    expect(s.players[0]!.hp).toBe(MAX_HP);
    // A star thrown into one is gone long before its time.
    const t = sky(1, true);
    flyAt(t, 0, 100, 80);
    t.shots.push({ kind: 'gale', x: left(t) + 200 * SUB, y: 70 * SUB, vx: -40, vy: 0, t: GALE_FRAMES });
    run(t, 1, () => only(PAD_B));
    expect(t.stars).toHaveLength(1);
    let f = 0;
    for (; f < KITE_STAR_FRAMES && t.stars.length > 0; f++) stepLanternRoad(t, only(0));
    expect(f).toBeLessThan(30);
    expect(t.shots.some((sh) => sh.kind === 'gale')).toBe(true);
  });

  it('take three hits, knocked back by each', () => {
    const s = sky(1, true);
    const p = s.players[0]!;
    flyAt(s, 0, 100, 80);
    const tengu = yokai(s, 'tengu', 240, 91);
    tengu.ground = true;
    const cues: LrCue[] = [];
    let hits = 0;
    let back = false;
    for (let f = 0; f < 200 && tengu.dying === 0; f++) {
      p.hurt = 30;
      s.shots = [];
      const x = tengu.x;
      const c: LrCue[] = [];
      stepLanternRoad(s, only(PAD_B), c);
      if (kinds(c).includes('hit')) {
        hits++;
        back ||= tengu.x > x;
      }
      cues.push(...c);
    }
    expect(hits).toBe(3);
    expect(back).toBe(true);
    expect(tengu.dying).toBeGreaterThan(0);
    expect(kinds(cues)).toContain('beaten');
    expect(p.score).toBe(300);
  });
});

describe('thunderclouds', () => {
  it('drift on, flash a warning, then strike straight down: only the lightning hurts', () => {
    const s = sky(1, true);
    const p = s.players[0]!;
    const cloud = yokai(s, 'cloud', 300, 40, 1);
    const box = enemyBox('cloud');
    // Into the cloud itself: harmless.
    const inside = () => {
      p.x = cloud.x + box.w / 2 - LR_PLAYER_W / 2;
      p.y = cloud.y;
    };
    for (let f = 0; f < 30; f++) {
      inside();
      stepLanternRoad(s, only(0));
    }
    expect(p.hp).toBe(MAX_HP);
    expect(cloudBolt(cloud)).toBeNull();
    // Under it while it flashes, then strikes.
    const under = () => {
      p.x = cloud.x + box.w / 2 - LR_PLAYER_W / 2;
      p.y = 130 * SUB;
    };
    const x0 = cloud.x;
    const seen = new Set<string>();
    const cues: LrCue[] = [];
    for (let f = 0; f < CLOUD_PERIOD && cloudPhase(cloud) !== 'strike'; f++) {
      under();
      seen.add(cloudPhase(cloud));
      stepLanternRoad(s, only(0), cues);
      if (cloudPhase(cloud) !== 'strike') expect(p.hp).toBe(MAX_HP);
    }
    expect([...seen]).toEqual(['calm', 'warn']);
    expect(cloud.x).toBeLessThan(x0);
    expect(p.hp).toBe(MAX_HP - 1);
    expect(kinds(cues)).toContain('thunder');
    const bolt = cloudBolt(cloud)!;
    expect(bolt.w).toBe(BOLT_W);
    expect(bolt.y + bolt.h).toBeGreaterThan(p.y + LR_PLAYER_H);
  });

  it('nothing hurts a cloud: stars fly through it', () => {
    const s = sky(1, true);
    flyAt(s, 0, 100, 40);
    const cloud = yokai(s, 'cloud', 200, 50, 1);
    run(s, 1, () => only(PAD_B));
    const star = s.stars[0]!;
    run(s, 40, () => only(0));
    expect(cloud.dying).toBe(0);
    expect(cloud.hp).toBe(enemyBox('cloud') && SPAWNED.find((e) => e.kind === 'cloud')!.hp);
    expect(star.x).toBeGreaterThan(cloud.x + enemyBox('cloud').w);
    expect(s.stars).toContain(star);
  });
});

describe('the Thunder Drummer', () => {
  /** The sky at the storm's eye, the Drummer come down and floating. */
  function storm(n = 1, seed = 1): LrState {
    const s = sky(n, false, seed);
    s.cam = KITES.arenaCam;
    s.camSub = 0;
    for (let seat = 0; seat < n; seat++) flyAt(s, seat, 80 + seat * 20, 50 + seat * 30);
    run(s, 1, () => seats(n));
    expect(s.boss.stage).toBe('enter');
    run(s, BOSS_ENTER_FRAMES, () => seats(n));
    expect(s.boss.stage).toBe('fight');
    return s;
  }

  it('comes down out of the top of the sky when the picture reaches the storm; the yokai flee and the picture stops', () => {
    const s = sky(1);
    s.cam = KITES.arenaCam - 1;
    flyAt(s, 0, 100, 90);
    const crow = yokai(s, 'crow', 400, 60);
    expect(s.boss.stage).toBe('wait');
    const cues: LrCue[] = [];
    run(s, 1, () => only(0), cues);
    expect(s.cam).toBe(KITES.arenaCam);
    expect(s.boss.stage).toBe('enter');
    expect(kinds(cues)).toContain('boss-enter');
    expect(crow.dying).toBeGreaterThan(0);
    const y0 = s.boss.y;
    expect(y0 + bossBox('thunder').h).toBeLessThanOrEqual(0);
    run(s, BOSS_ENTER_FRAMES / 2, () => only(0));
    expect(s.boss.y).toBeGreaterThan(y0);
    run(s, BOSS_ENTER_FRAMES / 2, () => only(0));
    expect(s.boss.stage).toBe('fight');
    expect(s.boss.move).toBe('float');
    expect(s.boss.maxHp).toBe(16 + 4);
    run(s, 60, () => only(0));
    expect(s.cam).toBe(KITES.arenaCam);
  });

  it('floats, then in turn drums, charges its beam (and sags, winded, after it), or rains', () => {
    const s = storm(1);
    const b = s.boss;
    const moves: string[] = [b.move];
    for (let f = 0; f < 3 * FLOAT_FRAMES + BEAT_FRAMES + ZAP_FRAMES + DAZED_FRAMES + RAIN_FRAMES + 60; f++) {
      s.players[0]!.hurt = 30;
      s.players[0]!.hp = MAX_HP;
      stepLanternRoad(s, only(0));
      if (b.move !== moves[moves.length - 1]) moves.push(b.move);
    }
    expect(moves.slice(0, 8)).toEqual(['float', 'beat', 'float', 'zap', 'dazed', 'float', 'rain', 'float']);
  });

  it('throws sparks at a player while it floats, from its mouth', () => {
    const s = storm(1);
    const p = s.players[0]!;
    const cues: LrCue[] = [];
    run(s, FLOAT_FRAMES - SPARK_AT[0]!, () => only(0), cues);
    const spark = s.shots.find((sh) => sh.kind === 'spark')!;
    expect(spark).toBeDefined();
    expect(kinds(cues)).toContain('boss-fire');
    expect(spark.vx).toBeLessThan(0);
    // Out of its mouth (a step or so on).
    const m = thunderMouth(s.boss);
    expect(Math.abs(spark.x + 5 * SUB - m.x)).toBeLessThanOrEqual(Math.abs(spark.vx) + 2 * SUB);
    expect(Math.abs(spark.y + 5 * SUB - m.y)).toBeLessThanOrEqual(Math.abs(spark.vy) + 2 * SUB);
    for (let f = 0; f < SPARK_FRAMES && p.hp === MAX_HP; f++) stepLanternRoad(s, only(0));
    expect(p.hp).toBe(MAX_HP - 1);
    // Spent on them.
    expect(spark.t).toBe(0);
    run(s, 1, () => only(0));
    expect(s.shots).not.toContain(spark);
  });

  it('each drum beat calls a bolt down over a player: it strikes BOLT_WARN frames later, so keep moving', () => {
    for (const dodge of [false, true]) {
      const s = storm(1);
      const b = s.boss;
      const p = s.players[0]!;
      b.move = 'beat';
      b.t = BEATS[0]! + 1;
      const cues: LrCue[] = [];
      run(s, 1, () => only(0), cues);
      expect(kinds(cues)).toContain('drum');
      const bolt = s.shots.find((sh) => sh.kind === 'bolt')!;
      expect(bolt.x + BOLT_W / 2).toBe(p.x + LR_PLAYER_W / 2);
      const pad = dodge ? PAD_LEFT : 0;
      run(s, BOLT_WARN - 1, () => only(pad), cues);
      expect(p.hp).toBe(MAX_HP);
      expect(kinds(cues)).not.toContain('thunder');
      run(s, 1, () => only(pad), cues);
      expect(kinds(cues)).toContain('thunder');
      if (!dodge) {
        expect(p.hp).toBe(MAX_HP - 1);
        continue;
      }
      // Out from under it in time: it strikes where they were.
      run(s, BOLT_STRIKE, () => only(pad));
      expect(p.hp).toBe(MAX_HP);
    }
  });

  it('its beam crackles a while, then fires across the picture at its height: above or below it is safe', () => {
    const s = storm(2);
    const b = s.boss;
    const [p, q] = s.players as [LrState['players'][0], LrState['players'][0]];
    b.move = 'zap';
    b.t = ZAP_FRAMES;
    const cues: LrCue[] = [];
    run(s, ZAP_CHARGE - 1, () => seats(2), cues);
    expect(thunderBeam(s)).toBeNull();
    expect(kinds(cues)).not.toContain('zap');
    // Where it will fire: at its mouth's height, from its mouth to the
    // picture's left edge.
    const mouth = thunderMouth(b).y;
    p.x = left(s) + 100 * SUB;
    p.y = mouth - LR_PLAYER_H / 2;
    q.x = left(s) + 140 * SUB;
    q.y = mouth - 20 * SUB - LR_PLAYER_H;
    run(s, 1, () => seats(2), cues);
    const beam = thunderBeam(s)!;
    expect(beam).not.toBeNull();
    expect(kinds(cues)).toContain('zap');
    expect(beam.x).toBe(left(s));
    expect(beam.x + beam.w).toBe(thunderMouth(b).x);
    expect(beam.x + beam.w).toBeLessThanOrEqual(b.x + bossBox('thunder').w);
    expect(p.hp).toBe(MAX_HP - 1);
    expect(q.hp).toBe(MAX_HP);
    run(s, ZAP_FRAMES - ZAP_CHARGE, () => seats(2));
    expect(thunderBeam(s)).toBeNull();
    expect(b.move).toBe('dazed');
  });

  it('its rain: it rises to the top of the sky, and sparks fall', () => {
    const s = storm(1);
    const b = s.boss;
    b.move = 'rain';
    b.t = RAIN_FRAMES;
    const y0 = b.y;
    for (let f = 0; f < RAIN_EVERY * 4 + 1; f++) {
      s.players[0]!.hurt = 30;
      stepLanternRoad(s, only(0));
    }
    expect(b.y).toBeLessThan(y0);
    const rain = s.shots.filter((sh) => sh.kind === 'spark' && sh.vx === 0 && sh.vy > 0);
    expect(rain.length).toBeGreaterThanOrEqual(3);
  });

  it('from as low as it goes, its rain still takes it all the way to the top', () => {
    const s = storm(1);
    const b = s.boss;
    const p = s.players[0]!;
    p.y = SKY_LOW;
    b.y = THUNDER_LOW;
    b.move = 'rain';
    b.t = RAIN_FRAMES;
    let top = -1;
    for (let f = 0; f < RAIN_FRAMES && b.move === 'rain'; f++) {
      p.hurt = 30;
      p.hp = MAX_HP;
      stepLanternRoad(s, only(0));
      if (top < 0 && b.y === THUNDER_TOP) top = f;
    }
    expect(top).toBeGreaterThan(0);
    // Up there with plenty of its rain still to fall.
    expect(top).toBeLessThan(RAIN_FRAMES * 2 / 3);
  });

  it('stars stop at its storm: they land while it floats, charges or sits winded, never while it drums or rains', () => {
    for (const [move, lands] of [['float', true], ['zap', true], ['dazed', true], ['beat', false], ['rain', false]] as const) {
      const s = storm(1);
      const b = s.boss;
      const p = s.players[0]!;
      b.move = move;
      b.t = 100;
      const body = bossBody(b);
      p.x = body.x - 60 * SUB;
      p.y = body.y + body.h / 2 - 10 * SUB;
      p.face = 1;
      const cues: LrCue[] = [];
      run(s, 1, () => only(PAD_B), cues);
      expect(s.stars).toHaveLength(1);
      for (let f = 0; f < 40 && s.stars.length > 0; f++) {
        p.hurt = 30;
        stepLanternRoad(s, only(0), cues);
      }
      expect(s.stars, move).toEqual([]);
      expect(b.hp, move).toBe(lands ? b.maxHp - 1 : b.maxHp);
      expect(kinds(cues).includes('boss-hit'), move).toBe(lands);
    }
  });

  it('after a blow, its storm takes a while to gather: stars meanwhile stop at it and don\'t land', () => {
    const s = storm(1);
    const b = s.boss;
    const p = s.players[0]!;
    b.t = 95;
    const body = bossBody(b);
    p.x = body.x - 60 * SUB;
    p.y = body.y + body.h / 2 - 10 * SUB;
    const cues: LrCue[] = [];
    run(s, 3 * KITE_FIRE + 1, () => only(PAD_B), cues);
    for (let f = 0; f < 40 && s.stars.length > 0; f++) stepLanternRoad(s, only(0), cues);
    expect(kinds(cues).filter((k) => k === 'star')).toHaveLength(4);
    expect(kinds(cues).filter((k) => k === 'boss-hit')).toHaveLength(2);
    expect(b.hp).toBe(b.maxHp - 2);
  });

  it('its storm hurts to fly into, except while it sits winded', () => {
    for (const [move, hurts] of [['float', true], ['beat', true], ['zap', true], ['rain', true], ['dazed', false]] as const) {
      const s = storm(1);
      const b = s.boss;
      const p = s.players[0]!;
      b.move = move;
      b.t = 100;
      const body = bossBody(b);
      p.x = body.x + body.w / 2 - LR_PLAYER_W / 2;
      p.y = body.y + body.h / 2 - LR_PLAYER_H / 2;
      run(s, 1, () => only(0));
      expect(p.hp, move).toBe(hurts ? MAX_HP - 1 : MAX_HP);
    }
  });

  it('beaten: it blows away, the gate opens, and the run goes on', () => {
    const s = storm(1);
    const b = s.boss;
    const p = s.players[0]!;
    b.hp = 1;
    b.move = 'dazed';
    b.t = 60;
    const body = bossBody(b);
    p.x = body.x - 40 * SUB;
    p.y = body.y + body.h / 2 - 10 * SUB;
    p.face = 1;
    p.hurt = 60;
    const cues: LrCue[] = [];
    for (let f = 0; f < 30 && b.stage === 'fight'; f++) stepLanternRoad(s, only(f === 0 ? PAD_B : 0), cues);
    expect(b.stage).toBe('dying');
    expect(kinds(cues)).toContain('boss-down');
    run(s, BOSS_DYING_FRAMES, () => only(0));
    expect(b.stage).toBe('done');
    run(s, GATE_OPEN_FRAMES, () => only(0));
    for (let f = 0; f < 600 && s.phase === 'play'; f++) stepLanternRoad(s, only(PAD_RIGHT));
    expect(s.phase).toBe('clear');
    run(s, CLEAR_FRAMES, () => only(0));
    expect(s.stage).not.toBe(KITES_AT);
  });
});

describe('a whole flight', () => {
  for (const n of [4, 2, 1]) {
    it(`${n === 1 ? 'one bot gets' : `${n} bots get`} over the clouds and the Thunder Drummer beaten`, () => {
      const s = createLanternRoad(1, KITES_AT);
      let beaten = false;
      const moves = new Set<string>();
      let f = 0;
      for (; f < 60 * 60 * 5 && s.stage === KITES_AT; f++) {
        stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (seat < n ? bot(s, seat, f) : 0)));
        if (s.boss.stage === 'fight') moves.add(s.boss.move);
        if (s.boss.stage === 'dying') beaten = true;
      }
      expect(beaten).toBe(true);
      expect(s.stage).not.toBe(KITES_AT);
      expect([...moves].sort()).toEqual(['beat', 'dazed', 'float', 'rain', 'zap']);
      expect(f).toBeLessThan(60 * 60 * 2);
    });
  }

  it('a save mid-flight, stars in the air, carries on exactly; one out of range is refused', () => {
    const s = createLanternRoad(4, KITES_AT);
    for (let f = 0; f < 900; f++) stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(s, seat, f) : 0)));
    expect(s.stars.length).toBeGreaterThan(0);
    s.shots.push({ kind: 'gale', x: left(s) + 300 * SUB, y: 60 * SUB, vx: -40, vy: 0, t: GALE_FRAMES });
    const raw = JSON.parse(JSON.stringify(s));
    // (A restored state is the object it was given: run on a copy, so the
    // refusals below patch the save as it was.)
    const b = restoreLanternRoad(JSON.parse(JSON.stringify(raw)))!;
    expect(b).not.toBeNull();
    for (let f = 900; f < 1800; f++) {
      stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(s, seat, f) : 0)));
      stepLanternRoad(b, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(b, seat, f) : 0)));
    }
    expect(JSON.stringify(b)).toBe(JSON.stringify(s));
    const star = { x: 0, y: 0, vx: 72, seat: 0, t: 1 };
    expect(restoreLanternRoad({ ...raw, stars: [{ ...star, t: KITE_STAR_FRAMES }] })).not.toBeNull();
    expect(restoreLanternRoad({ ...raw, stars: [{ ...star, t: KITE_STAR_FRAMES + 1 }] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, stars: Array.from({ length: LR_SEATS * KITE_STARS + 1 }, () => star) })).toBeNull();
    // KITE_STARS a seat in the sky, no more.
    const flock = (n: number, seat: number) => Array.from({ length: n }, () => ({ ...star, seat }));
    expect(restoreLanternRoad({ ...raw, stars: [0, 1, 2, 3].flatMap((seat) => flock(KITE_STARS, seat)) })).not.toBeNull();
    expect(restoreLanternRoad({ ...raw, stars: flock(KITE_STARS + 1, 2) })).toBeNull();
    const firing = (fire: number) => ({ ...raw, players: raw.players.map((p: object, k: number) => (k === 0 ? { ...p, fire } : p)) });
    expect(restoreLanternRoad(firing(KITE_FIRE))).not.toBeNull();
    expect(restoreLanternRoad(firing(KITE_FIRE + 1))).toBeNull();
    const shot = (kind: string, t: number) => ({ ...raw, shots: [{ kind, x: 0, y: 0, vx: 0, vy: 0, t }] });
    expect(restoreLanternRoad(shot('bolt', BOLT_WARN + BOLT_STRIKE))).not.toBeNull();
    expect(restoreLanternRoad(shot('bolt', BOLT_WARN + BOLT_STRIKE + 1))).toBeNull();
    expect(restoreLanternRoad(shot('gale', GALE_FRAMES + 1))).toBeNull();
    expect(restoreLanternRoad({ ...raw, boss: { ...raw.boss, move: 'stand' } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, boss: { ...raw.boss, hurt: 24 } })).not.toBeNull();
    expect(restoreLanternRoad({ ...raw, boss: { ...raw.boss, hurt: 25 } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, enemies: [...raw.enemies, { ...raw.enemies[0], kind: 'eagle' }] })).toBeNull();
  });
});
