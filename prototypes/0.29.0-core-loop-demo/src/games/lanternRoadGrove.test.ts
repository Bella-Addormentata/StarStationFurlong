/**
 * 🏮🎋 Lantern Road's stage 3, the Bamboo Grove at midnight: bamboo poles
 * to stand on, will-o'-wisps, tanuki sitting as coins, the stone lanterns
 * the group lights (its checkpoints), and the Old Tanuki in the clearing
 * (its hops, its drum, its teakettles).
 */
import { describe, expect, it } from 'vitest';
import {
  BOSS_DYING_FRAMES, BOSS_ENTER_FRAMES, CLEAR_FRAMES, DAZED_FRAMES, DRUM_FRAMES, GATE_OPEN_FRAMES, HOP_WAIT, KETTLE_FRAMES,
  KETTLE_SLIDE, KETTLE_SWAP_AT, LR_PLAYER_H, LR_PLAYER_W, LR_ROWS, LR_STAGES, LR_TILE, LR_VIEW_W, MAX_HP, PAD_A, PAD_B,
  PAD_DOWN, PAD_PRESENT, PAD_RIGHT, SUB, bossBox, createLanternRoad, enemyBox, isLedge, kettleBox, kettlesOf,
  kettlesSliding, levelOf, restoreLanternRoad, staffBox, stepLanternRoad, tanukiLanding, type LrCue, type LrState,
} from './lanternRoad';
import { bot } from './lanternRoadBotKit';

const GROVE_AT = LR_STAGES.findIndex((lv) => lv.id === 'grove');
const GROVE = LR_STAGES[GROVE_AT]!;
const STREET = (LR_ROWS - 2) * LR_TILE * SUB;

const run = (s: LrState, frames: number, pads: (f: number) => readonly number[], cues?: LrCue[]) => {
  for (let f = 0; f < frames; f++) stepLanternRoad(s, pads(f), cues);
};
const only = (pad: number) => [PAD_PRESENT | pad, 0, 0, 0];
const seats = (n: number, pad = 0) => [0, 1, 2, 3].map((seat) => (seat < n ? PAD_PRESENT | pad : 0));
const kinds = (cues: readonly LrCue[]) => cues.map((c) => c.kind);
const mid = (s: LrState, seat = 0) => (s.players[seat]!.x + LR_PLAYER_W / 2) / SUB;

/** The grove past its card, `n` players in it. */
function grove(n = 1, seed = 1): LrState {
  const s = createLanternRoad(seed, GROVE_AT);
  run(s, 2, () => seats(n));
  s.intro = 0;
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

/** The grove at its clearing, the Old Tanuki down and hopping, no yokai. */
function clearing(n = 1, seed = 1): LrState {
  const s = grove(n, seed);
  s.enemies = [];
  s.items = [];
  for (let seat = 0; seat < n; seat++) standAt(s, seat, GROVE.arenaTriggerX + 4 + seat * 12);
  s.cam = GROVE.arenaCam;
  run(s, 1, () => seats(n));
  expect(s.boss.stage).toBe('enter');
  run(s, BOSS_ENTER_FRAMES, () => seats(n));
  expect(s.boss.stage).toBe('fight');
  return s;
}

/** Keep the players out of the way, at the clearing's left edge. */
const aside = (s: LrState) => s.players.forEach((p, seat) => { if (p.on) standAt(s, seat, GROVE.arenaCam + 20 + seat * 4); s.cam = GROVE.arenaCam; });

describe('the bamboo grove', () => {
  it('is stage 3, after the river: dark, with stone lanterns to light and the Old Tanuki at its gate', () => {
    expect(GROVE_AT).toBe(LR_STAGES.findIndex((lv) => lv.id === 'river') + 1);
    expect(GROVE.number).toBe(3);
    expect(GROVE.kind).toBe('stage');
    expect(GROVE.dark).toBe(true);
    expect(GROVE.boss).toBe('tanuki');
    expect(GROVE.title).toBe('BAMBOO GROVE');
    expect(GROVE.lamps).toHaveLength(4);
    // Left to right, the first at the start.
    expect([...GROVE.lamps].sort((a, b) => a - b)).toEqual(GROVE.lamps);
    expect(GROVE.lamps[0]).toBeLessThan(64);
    // Only a dark stage has lamps to light, and only it is dark.
    for (const lv of LR_STAGES) if (lv.id !== 'grove') expect([lv.dark, lv.lamps.length]).toEqual([false, 0]);
    expect(createLanternRoad(1, GROVE_AT).lit).toBe(0);
    const s = grove(1);
    expect(s.enemies.filter((e) => e.kind === 'wisp').length).toBeGreaterThanOrEqual(6);
    expect(s.enemies.filter((e) => e.kind === 'tanuki').length).toBeGreaterThanOrEqual(5);
  });

  it('has bamboo poles to stand on and drop through', () => {
    const row = GROVE.map.findIndex((line) => line.includes('-'));
    const col = GROVE.map[row]!.indexOf('-');
    expect(isLedge(GROVE, col, row)).toBe(true);
    const s = grove(1);
    s.enemies = [];
    const p = s.players[0]!;
    standAt(s, 0, col * LR_TILE + 12);
    p.y = row * LR_TILE * SUB - LR_PLAYER_H;
    run(s, 30, () => only(0));
    expect(p.ground).toBe(true);
    expect(p.y).toBe(row * LR_TILE * SUB - LR_PLAYER_H);
    run(s, 2, () => only(PAD_DOWN | PAD_A));
    run(s, 10, () => only(0));
    expect(p.y).toBeGreaterThan(row * LR_TILE * SUB - LR_PLAYER_H);
  });
});

describe('the grove\'s yokai', () => {
  it('a will-o\'-wisp drifts at a player who comes near, and one staff hit beats it', () => {
    const s = grove(1);
    const wisp = s.enemies.find((e) => e.kind === 'wisp')!;
    s.enemies = [wisp];
    s.items = [];
    const wx = wisp.x;
    standAt(s, 0, wx / SUB - 220);
    run(s, 40, () => only(0));
    expect(wisp.x).toBe(wx);
    // Nearer: it comes, across and down to them.
    standAt(s, 0, wx / SUB - 110);
    const y = wisp.homeY;
    run(s, 40, () => only(0));
    expect(wisp.x).toBeLessThan(wx);
    expect(wisp.homeY).toBeGreaterThan(y);
    // Still in the air, over the ground.
    run(s, 400, () => only(0));
    expect(wisp.y + enemyBox('wisp').h).toBeLessThan(STREET);
    // A staff beats it, for its points.
    const fresh = grove(1);
    const w2 = fresh.enemies.find((e) => e.kind === 'wisp')!;
    fresh.enemies = [w2];
    standAt(fresh, 0, (w2.x + enemyBox('wisp').w / 2) / SUB - 14);
    const p = fresh.players[0]!;
    p.y = w2.y + enemyBox('wisp').h - LR_PLAYER_H + 6 * SUB;
    p.ground = false;
    p.vy = 0;
    const cues: LrCue[] = [];
    const before = p.score;
    run(fresh, 6, (f) => only(f === 0 ? PAD_B : 0), cues);
    expect(w2.dying).toBeGreaterThan(0);
    expect(p.score).toBe(before + 100);
    expect(kinds(cues)).toContain('beaten');
  });

  it('a tanuki sits as a coin, harmless, until someone comes near: then it springs out and runs at them', () => {
    const s = grove(1);
    const tan = s.enemies.find((e) => e.kind === 'tanuki')!;
    s.enemies = [tan];
    s.items = [];
    const at = { x: tan.x, y: tan.y };
    expect(tan.wet).toBe(true);
    // In the air in the middle of its tile, like the coins beside it.
    expect(tan.y + enemyBox('tanuki').h).toBeLessThan(STREET);
    standAt(s, 0, tan.x / SUB - 80);
    const cues: LrCue[] = [];
    run(s, 60, () => only(0), cues);
    expect([tan.wet, tan.x, tan.y]).toEqual([true, at.x, at.y]);
    // Walk up to it.
    for (let f = 0; f < 120 && tan.wet; f++) stepLanternRoad(s, only(PAD_RIGHT), cues);
    expect(tan.wet).toBe(false);
    expect(kinds(cues)).toContain('trick');
    expect(tan.vy).toBeLessThan(0);
    expect(tan.face).toBe(-1);
    // Down on the ground it runs at them.
    standAt(s, 0, tan.x / SUB - 70);
    s.players[0]!.hurt = 9999;
    run(s, 30, () => only(0));
    const x = tan.x;
    run(s, 30, () => only(0));
    expect(tan.x).toBeLessThan(x);
  });

  it('a tanuki out of its disguise takes two hits', () => {
    const s = grove(1);
    const tan = s.enemies.find((e) => e.kind === 'tanuki')!;
    s.enemies = [tan];
    tan.wet = false;
    tan.y = STREET - enemyBox('tanuki').h;
    tan.ground = true;
    const p = s.players[0]!;
    const before = p.score;
    const hitOnce = () => {
      standAt(s, 0, tan.x / SUB - 8);
      tan.vx = 0;
      run(s, 1, () => only(PAD_B));
      run(s, 24, () => only(0));
    };
    hitOnce();
    expect([tan.hp, tan.dying]).toEqual([1, 0]);
    hitOnce();
    expect(tan.dying).toBeGreaterThan(0);
    expect(p.score).toBe(before + 200);
  });
});

describe('the stone lanterns', () => {
  it('light as a player walks up to one, for points, and stay lit', () => {
    const s = grove(1);
    s.enemies = [];
    s.items = [];
    // The first is at the start: lit at once.
    run(s, 2, () => only(0));
    expect(s.lit).toBe(1);
    const x = GROVE.lamps[1]!;
    standAt(s, 0, x - 60);
    const score = s.players[0]!.score;
    const cues: LrCue[] = [];
    for (let f = 0; f < 120 && !(s.lit & 2); f++) stepLanternRoad(s, only(PAD_RIGHT), cues);
    expect(s.lit).toBe(3);
    expect(kinds(cues)).toContain('light');
    expect(s.players[0]!.score).toBe(score + 100);
    // Walking on past and back again lights nothing more.
    run(s, 60, () => only(PAD_RIGHT));
    expect(s.lit).toBe(3);
    expect(s.players[0]!.score).toBe(score + 100);
  });

  it('bring a player knocked out alone back at the last one lit', () => {
    const s = grove(1);
    s.enemies = [];
    s.lit = 0b0011;
    const p = s.players[0]!;
    standAt(s, 0, GROVE.lamps[2]! + 120);
    p.hp = 0;
    p.ko = 1;
    run(s, 1, () => only(0));
    expect(p.ko).toBe(0);
    expect(Math.abs(mid(s) - GROVE.lamps[1]!)).toBeLessThanOrEqual(LR_TILE * 2);
    expect(p.hp).toBe(MAX_HP);
    // The picture goes back with them, at once, and they stay there: not
    // pulled along by the picture's edge to where they fell.
    expect(mid(s)).toBeGreaterThan(s.cam + 24);
    expect(mid(s)).toBeLessThan(s.cam + LR_VIEW_W - 24);
    for (let f = 0; f < 300; f++) {
      run(s, 1, () => only(0));
      expect(Math.abs(mid(s) - GROVE.lamps[1]!)).toBeLessThanOrEqual(LR_TILE * 2);
      expect(mid(s)).toBeGreaterThan(s.cam);
      expect(mid(s)).toBeLessThan(s.cam + LR_VIEW_W);
    }
  });

  it('don\'t pull a player back with friends up, nor after a fall', () => {
    const s = grove(2);
    s.enemies = [];
    s.lit = 0b0001;
    const far = GROVE.lamps[2]! + 200;
    standAt(s, 1, far);
    standAt(s, 0, far + 30);
    const p = s.players[0]!;
    p.hp = 0;
    p.ko = 1;
    run(s, 1, () => seats(2));
    expect(Math.abs(mid(s) - far)).toBeLessThan(60);
    // Alone, in a stream: back up nearby.
    const solo = grove(1);
    solo.enemies = [];
    solo.lit = 0b0001;
    const gap = GROVE.map[LR_ROWS - 2]!.indexOf('.', 40);
    expect(gap).toBeGreaterThan(40);
    standAt(solo, 0, gap * LR_TILE + 8);
    solo.players[0]!.y = STREET + 4 * LR_TILE * SUB;
    run(solo, 2, () => only(0));
    expect(solo.players[0]!.hp).toBe(MAX_HP - 1);
    expect(Math.abs(mid(solo) - gap * LR_TILE)).toBeLessThan(LR_VIEW_W / 2);
  });
});

describe('the Old Tanuki', () => {
  it('comes down out of the bamboo when the group reaches the clearing', () => {
    const s = grove(1);
    s.enemies = [];
    standAt(s, 0, GROVE.arenaTriggerX - 20);
    s.cam = GROVE.arenaCam;
    run(s, 2, () => only(0));
    expect(s.boss.stage).toBe('wait');
    const cues: LrCue[] = [];
    for (let f = 0; f < 120 && s.boss.stage === 'wait'; f++) stepLanternRoad(s, only(PAD_RIGHT), cues);
    expect(s.boss.stage).toBe('enter');
    expect(s.boss.y).toBeLessThan(0);
    run(s, BOSS_ENTER_FRAMES, () => only(0), cues);
    expect(s.boss.stage).toBe('fight');
    expect(s.boss.move).toBe('hop');
    expect(s.boss.y + bossBox('tanuki').h).toBe(STREET);
    expect(kinds(cues)).toContain('boss-slam');
    // Its life: as the other bosses'.
    expect(s.boss.maxHp).toBe(16 + 4);
  });

  it('hops three times, drums (a wave each way at each of three beats) and sits winded; then hides as a kettle', () => {
    const s = clearing(1);
    const b = s.boss;
    const seen: string[] = [];
    const cues: LrCue[] = [];
    let waves = 0;
    for (let f = 0; f < 3000 && seen.filter((m) => m === 'kettle').length < 1; f++) {
      aside(s);
      s.players[0]!.hurt = 9999;
      const before = s.shots.length;
      stepLanternRoad(s, only(0), cues);
      if (s.shots.length > before) waves += s.shots.length - before;
      if (seen[seen.length - 1] !== b.move) seen.push(b.move);
    }
    expect(seen).toEqual(['hop', 'drum', 'dazed', 'hop', 'kettle']);
    expect(waves).toBe(6);
    expect(kinds(cues).filter((k) => k === 'drum')).toHaveLength(3);
    expect(b.round).toBe(6);
  });

  it('can be hit only while it sits winded (or caught out), and its body hurts while it hops or drums', () => {
    const s = clearing(1);
    const b = s.boss;
    const p = s.players[0]!;
    const box = bossBox('tanuki');
    // On the ground, crouched to hop: a staff does nothing, its body hurts.
    b.t = HOP_WAIT;
    standAt(s, 0, (b.x - 6 * SUB) / SUB, 1);
    s.cam = GROVE.arenaCam;
    p.hurt = 0;
    const hp = b.hp;
    run(s, 1, () => only(PAD_B));
    run(s, 8, () => only(0));
    expect(b.hp).toBe(hp);
    standAt(s, 0, (b.x + 4 * SUB) / SUB, 1);
    s.cam = GROVE.arenaCam;
    b.t = HOP_WAIT;
    p.hurt = 0;
    run(s, 1, () => only(0));
    expect(p.hp).toBe(MAX_HP - 1);
    // Winded: a staff hurts it, and it doesn't hurt back.
    b.y = STREET - box.h;
    b.vx = 0;
    b.vy = 0;
    b.move = 'dazed';
    b.t = DAZED_FRAMES;
    p.hurt = 0;
    p.reel = 0;
    p.cool = 0;
    p.swing = 0;
    p.hp = MAX_HP;
    standAt(s, 0, (b.x - 6 * SUB) / SUB, 1);
    s.cam = GROVE.arenaCam;
    run(s, 1, () => only(PAD_B));
    run(s, 8, () => only(0));
    expect(b.hp).toBe(hp - 1);
    expect(p.hp).toBe(MAX_HP);
    expect(box.w).toBe(40 * SUB);
  });

  it('as three kettles: out from the middle, then two change places; a fake knocked over goes, the real one is caught out', () => {
    const s = clearing(1);
    const b = s.boss;
    aside(s);
    // Straight to its kettles.
    b.round = 5;
    b.y = STREET - bossBox('tanuki').h - 4 * SUB;
    b.vy = 8;
    run(s, 4, () => only(0));
    expect(b.move).toBe('kettle');
    const pots = kettlesOf(s);
    expect(pots).toHaveLength(3);
    expect(pots.filter((k) => k.real)).toHaveLength(1);
    // All in the middle as it starts, then out to three spots.
    const xs = (list: typeof pots) => list.map((k) => k.x);
    expect(new Set(xs(pots)).size).toBe(1);
    run(s, KETTLE_SLIDE, () => only(0));
    const out = kettlesOf(s);
    expect(new Set(xs(out)).size).toBe(3);
    // Before the swap nothing moves; after it, two have changed places.
    run(s, KETTLE_SWAP_AT - KETTLE_SLIDE - 4, () => only(0));
    expect(xs(kettlesOf(s))).toEqual(xs(out));
    run(s, KETTLE_SLIDE + 8, () => only(0));
    const swapped = kettlesOf(s);
    expect(swapped[0]!.x).not.toBe(out[0]!.x);
    expect(new Set(xs(swapped))).toEqual(new Set(xs(out)));
    // Knock over a fake: it goes up in smoke, the others stay where they are.
    const fake = swapped.find((k) => !k.real)!;
    let puffs = 0;
    const hitPot = (k: { x: number }) => {
      standAt(s, 0, k.x / SUB - 8, 1);
      s.cam = GROVE.arenaCam;
      const cues: LrCue[] = [];
      run(s, 1, () => only(PAD_B), cues);
      run(s, 12, () => only(0), cues);
      puffs = s.puffs.length;
      aside(s);
      run(s, 20, () => only(0));
      return cues;
    };
    let cues = hitPot(fake);
    expect(kinds(cues)).toContain('nope');
    expect(kettlesOf(s)).toHaveLength(2);
    expect(kettlesOf(s).every((k) => k.id !== fake.id)).toBe(true);
    expect(xs(kettlesOf(s))).toEqual(xs(swapped.filter((k) => k.id !== fake.id)));
    expect(puffs).toBeGreaterThan(0);
    // The real one: caught out, it sits winded where the kettle was, and pays.
    const real = kettlesOf(s).find((k) => k.real)!;
    const score = s.players[0]!.score;
    cues = hitPot(real);
    expect(kinds(cues)).toContain('trick');
    expect(b.move).toBe('dazed');
    expect(kettlesOf(s)).toEqual([]);
    expect(Math.abs(b.x + bossBox('tanuki').w / 2 - (real.x + kettleBox().w / 2))).toBeLessThanOrEqual(8 * SUB);
    // 100 for finding it (and the same swing's hit on it, sat there winded).
    expect(s.players[0]!.score - score).toBeGreaterThanOrEqual(100);
  });

  it('kettles can\'t be knocked over while they slide out, and left alone it pops out and hops on', () => {
    const s = clearing(1);
    const b = s.boss;
    aside(s);
    b.round = 5;
    b.y = STREET - bossBox('tanuki').h - 4 * SUB;
    b.vy = 8;
    run(s, 4, () => only(0));
    expect(b.move).toBe('kettle');
    // Straight into the middle with a staff as they go out.
    const middle = kettlesOf(s)[0]!;
    standAt(s, 0, middle.x / SUB - 8, 1);
    s.cam = GROVE.arenaCam;
    run(s, 1, () => only(PAD_B));
    expect(kettlesOf(s)).toHaveLength(3);
    expect(b.move).toBe('kettle');
    aside(s);
    run(s, KETTLE_FRAMES, () => only(0));
    expect(b.move).toBe('hop');
    expect(b.trick).toBe(0);
  });

  it('nor while two of them change places: only once they stand still again', () => {
    const s = clearing(1);
    const b = s.boss;
    aside(s);
    b.round = 5;
    b.y = STREET - bossBox('tanuki').h - 4 * SUB;
    b.vy = 8;
    run(s, 4, () => only(0));
    expect(b.move).toBe('kettle');
    expect(kettlesSliding(b)).toBe(true);
    // Out at their spots, standing still: open to staffs.
    run(s, KETTLE_SLIDE, () => only(0));
    expect(kettlesSliding(b)).toBe(false);
    // Into the swap: the real one is on the move.
    while (KETTLE_FRAMES - b.t < KETTLE_SWAP_AT + 10) run(s, 1, () => only(0));
    expect(kettlesSliding(b)).toBe(true);
    const moving = kettlesOf(s);
    const swing = (k: { x: number }, frames = 12) => {
      standAt(s, 0, k.x / SUB + kettleBox().w / SUB / 2 - 14, 1);
      s.cam = GROVE.arenaCam;
      s.players[0]!.swing = 0;
      s.players[0]!.cool = 0;
      run(s, 1, () => only(PAD_B));
      run(s, frames, () => only(0));
      aside(s);
    };
    // A swing at each, as quick as they come, all inside the swap.
    for (const k of moving) swing(k, 8);
    expect(kettlesSliding(b)).toBe(true);
    expect(b.move).toBe('kettle');
    expect(b.trick & 0x30).toBe(0);
    expect(kettlesOf(s)).toHaveLength(3);
    // Settled again, the real one is there to be found.
    while (kettlesSliding(b)) run(s, 1, () => only(0));
    swing(kettlesOf(s).find((k) => k.real)!);
    expect(b.move).toBe('dazed');
  });

  it('the kettles are the same on every copy, and differ from game to game', () => {
    const where = (seed: number) => {
      const s = clearing(1, seed);
      aside(s);
      s.boss.round = 5;
      s.boss.y = STREET - bossBox('tanuki').h - 4 * SUB;
      s.boss.vy = 8;
      run(s, 4 + KETTLE_SWAP_AT + KETTLE_SLIDE, () => only(0));
      return kettlesOf(s).map((k) => `${k.id}:${k.x}`).join(' ');
    };
    expect(where(5)).toBe(where(5));
    const all = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(where));
    expect(all.size).toBeGreaterThan(2);
  });

  it('beaten: it goes, the gate opens, and the run goes on to the next lap', () => {
    const s = clearing(1);
    const b = s.boss;
    b.hp = 1;
    b.move = 'dazed';
    b.t = DAZED_FRAMES;
    standAt(s, 0, (b.x - 6 * SUB) / SUB, 1);
    s.cam = GROVE.arenaCam;
    const score = s.players[0]!.score;
    run(s, 1, () => only(PAD_B));
    run(s, 8, () => only(0));
    expect(b.stage).toBe('dying');
    expect(s.players[0]!.score).toBeGreaterThan(score);
    run(s, BOSS_DYING_FRAMES + GATE_OPEN_FRAMES, () => only(0));
    expect(b.stage).toBe('done');
    // On through the gate.
    standAt(s, 0, GROVE.gateCol * LR_TILE - 20);
    s.cam = GROVE.arenaCam;
    for (let f = 0; f < 120 && s.phase === 'play'; f++) stepLanternRoad(s, only(PAD_RIGHT));
    expect(s.phase).toBe('clear');
    run(s, CLEAR_FRAMES + 1, () => only(0));
    if (GROVE_AT === LR_STAGES.length - 1) expect([s.stage, s.laps]).toEqual([0, 1]);
    else expect(s.stage).toBe(GROVE_AT + 1);
  });

  it('its drum is three beats long', () => {
    expect(DRUM_FRAMES).toBeGreaterThan(110);
  });
});

describe('a whole grove', () => {
  for (const n of [4, 1]) {
    it(`${n === 1 ? 'one bot gets' : 'four bots get'} through it, lanterns lit and the Old Tanuki beaten`, () => {
      const s = createLanternRoad(3, GROVE_AT);
      let beaten = false;
      let kettles = false;
      let f = 0;
      for (; f < 60 * 60 * 6 && s.stage === GROVE_AT; f++) {
        stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (seat < n ? bot(s, seat, f) : 0)));
        if (s.boss.stage === 'dying') beaten = true;
        if (s.boss.move === 'kettle') kettles = true;
        if (s.stage === GROVE_AT) expect(s.lit).toBeLessThan(16);
      }
      expect(beaten).toBe(true);
      expect(kettles).toBe(true);
      expect(s.stage).not.toBe(GROVE_AT);
      // Alone, a knock-out is a walk back from the last stone lantern lit.
      expect(f).toBeLessThan(60 * 60 * (n === 1 ? 5 : 3));
    });
  }

  it('a save in the dark, and one with the kettles out, carry on exactly; a bad lamp or trick is refused', () => {
    const s = createLanternRoad(9, GROVE_AT);
    for (let f = 0; f < 900; f++) stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(s, seat, f) : 0)));
    expect(s.lit).toBeGreaterThan(0);
    const same = (a: LrState) => {
      const b = restoreLanternRoad(JSON.parse(JSON.stringify(a)))!;
      expect(b).not.toBeNull();
      for (let f = 900; f < 1500; f++) {
        stepLanternRoad(a, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(a, seat, f) : 0)));
        stepLanternRoad(b, [0, 1, 2, 3].map((seat) => (seat < 2 ? bot(b, seat, f) : 0)));
      }
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    };
    same(s);
    const k = clearing(1, 4);
    aside(k);
    k.boss.round = 5;
    k.boss.y = STREET - bossBox('tanuki').h - 4 * SUB;
    k.boss.vy = 8;
    run(k, 60, () => only(0));
    expect(k.boss.move).toBe('kettle');
    same(k);
    const raw = JSON.parse(JSON.stringify(k));
    expect(restoreLanternRoad({ ...raw, lit: 16 })).toBeNull();
    expect(restoreLanternRoad({ ...raw, boss: { ...raw.boss, trick: 64 } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, boss: { ...raw.boss, trick: 12 } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, boss: { ...raw.boss, move: 'drift' } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, boss: { ...raw.boss, vy: -0x7fffffff } })).toBeNull();
    const road = JSON.parse(JSON.stringify(createLanternRoad(1, 0)));
    expect(restoreLanternRoad({ ...road, lit: 1 })).toBeNull();
    expect(restoreLanternRoad({ ...road, boss: { ...road.boss, trick: 1 } })).toBeNull();
  });
});

describe('the Old Tanuki\'s shadow', () => {
  it('falls where it will land, and no forecast runs on without end', () => {
    const s = clearing(1);
    const b = s.boss;
    while (b.move !== 'hop' || b.y >= STREET - bossBox('tanuki').h) run(s, 1, () => only(0));
    const land = tanukiLanding(s)!;
    expect(land).not.toBeNull();
    while (b.y < STREET - bossBox('tanuki').h && b.move === 'hop') run(s, 1, () => only(0));
    expect(Math.abs(b.x + bossBox('tanuki').w / 2 - land)).toBeLessThanOrEqual(SUB);
    // A hop no tanuki makes (from a peer's save, say): no shadow, and quickly.
    b.move = 'hop';
    b.y = -0x7fffff00;
    b.vy = -0x7fffff00;
    const t0 = Date.now();
    expect(tanukiLanding(s)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(50);
  });
});

describe('a staff box', () => {
  it('reaches the kettles from a step away', () => {
    const s = grove(1);
    standAt(s, 0, 100, 1);
    s.players[0]!.swing = 10;
    const box = staffBox(s.players[0]!)!;
    expect(box.x + box.w).toBeGreaterThan(100 * SUB + 8 * SUB);
  });
});
