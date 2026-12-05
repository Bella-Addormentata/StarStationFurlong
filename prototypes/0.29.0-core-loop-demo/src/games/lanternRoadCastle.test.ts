/**
 * 🏮⚙️ Lantern Road's stage 6, the last: the Clockwork Castle. Turning
 * walls that spin whoever leans on them through to their other side,
 * portcullises that want two ninjas on their plates, runs of spears that
 * thrust up out of the floor in turn, a gauntlet of brass copies of the
 * road's, the grove's and the pass's guardians, and the Wind-up Samurai;
 * then THE END, and the road again, harder.
 */
import { describe, expect, it } from 'vitest';
import {
  BOSS_BONUS, BOSS_DYING_FRAMES, BOSS_ENTER_FRAMES, CLANK_EVERY, COPY_BONUS, END_FRAMES, GATE_HOLD, GATE_LIFT,
  GATE_OPEN_FRAMES, LR_GEAR, LR_PLAYER_H, LR_PLAYER_W, LR_ROWS, LR_STAGES, LR_TILE, LR_VIEW_W, MARCH_FRAMES, MAX_HP,
  PAD_A, PAD_B, PAD_LEFT, PAD_PRESENT, PAD_RIGHT, PAD_UP, RAISE_FRAMES, RUNDOWN_FRAMES, SLASHES, SLASH_FLY, SLASH_FRAMES,
  SPEAR_H, SPEAR_PERIOD, SPEAR_STAGGER, SPEAR_UP, SPEAR_WARN, SPIN_FRAMES, SUB, WIND_FRAMES, bossBody, bossBox, bossCard,
  createLanternRoad, enemyBox, gateShut, gateWants, isCopy, isSolid, isTheEnd, restoreLanternRoad, safeSpot, shotBox,
  spearPhase, stepLanternRoad, type LrCue, type LrState,
} from './lanternRoad';
import { bot } from './lanternRoadBotKit';

const CASTLE_AT = LR_STAGES.findIndex((lv) => lv.id === 'castle');
const CASTLE = LR_STAGES[CASTLE_AT]!;
/** A player's width, px. */
const PW = LR_PLAYER_W / SUB;
/** The floor's top, SUB. */
const FLOOR = (LR_ROWS - 2) * LR_TILE * SUB;

const run = (s: LrState, frames: number, pads: (f: number) => readonly number[], cues?: LrCue[]) => {
  for (let f = 0; f < frames; f++) stepLanternRoad(s, pads(f), cues);
};
const only = (pad: number) => [PAD_PRESENT | pad, 0, 0, 0];
const seats = (n: number, pad = 0) => [0, 1, 2, 3].map((seat) => (seat < n ? PAD_PRESENT | pad : 0));
const bots = (s: LrState, n: number, f: number) => [0, 1, 2, 3].map((seat) => (seat < n ? bot(s, seat, f) : 0));
const kinds = (cues: readonly LrCue[]) => cues.map((c) => c.kind);

/** The castle past its card, `n` players up, no yokai or coins about. */
function castle(n = 1, seed = 1): LrState {
  const s = createLanternRoad(seed, CASTLE_AT);
  run(s, 2, () => seats(n));
  s.intro = 0;
  s.enemies = [];
  s.items = [];
  s.players.forEach((p) => {
    p.hurt = 0;
  });
  return s;
}

/** `seat` standing on the floor, its left `x` px along the castle. */
function standAt(s: LrState, seat: number, x: number, face: 1 | -1 = 1): void {
  const p = s.players[seat]!;
  p.x = x * SUB;
  p.y = FLOOR - LR_PLAYER_H;
  p.vx = 0;
  p.vy = 0;
  p.ground = true;
  p.face = face;
}

/** The picture with `x` px in its middle (as far as the castle goes). */
function look(s: LrState, x: number): void {
  s.cam = Math.max(0, Math.min(CASTLE.w - LR_VIEW_W, x - LR_VIEW_W / 2));
  s.camSub = 0;
}

describe('the Clockwork Castle', () => {
  it('is stage 6, the last, after Kite Flight: turning walls, portcullises and their plates, spears, and a gauntlet', () => {
    expect(CASTLE_AT).toBe(LR_STAGES.length - 1);
    expect(CASTLE_AT).toBe(LR_STAGES.findIndex((lv) => lv.id === 'kites') + 1);
    expect(CASTLE.number).toBe(6);
    expect(CASTLE.kind).toBe('stage');
    expect(CASTLE.title).toBe('CLOCKWORK CASTLE');
    expect(CASTLE.boss).toBe('samurai');
    expect(CASTLE.lineup.map((g) => g.kind)).toEqual(['lantern', 'tanuki', 'snowman', 'samurai']);
    expect(CASTLE.lineup.map((g) => g.name)).toEqual([
      'THE BRASS LANTERN', 'THE BRASS TANUKI', 'THE BRASS DARUMA', 'THE WIND-UP SAMURAI',
    ]);
    expect(CASTLE.revolvers.length).toBe(3);
    expect(CASTLE.doors.length).toBe(2);
    expect(CASTLE.spears.length).toBe(6);
    // Walls and portcullises five tiles tall on the floor: past any jump.
    for (const w of [...CASTLE.revolvers, ...CASTLE.doors]) {
      expect(w.bottom - w.top + 1).toBe(5);
      expect(isSolid(CASTLE, w.col, w.bottom + 1)).toBe(true);
    }
    // Each portcullis has two plates before it, in its own stretch.
    for (const d of CASTLE.doors) {
      expect(d.plates.length).toBe(2);
      for (const pl of d.plates) {
        expect(pl.col).toBeLessThan(d.col);
        expect(Math.floor(pl.col / 32)).toBe(Math.floor(d.col / 32));
      }
    }
    // Nowhere else has any of the castle's works, or more than one guardian.
    for (const lv of LR_STAGES) {
      if (lv === CASTLE) continue;
      expect(lv.revolvers.length + lv.doors.length + lv.spears.length).toBe(0);
      expect(lv.lineup.length).toBeLessThanOrEqual(1);
    }
    const s = createLanternRoad(1, CASTLE_AT);
    expect(s.gates).toEqual([0, 0]);
    expect(s.lifts).toEqual([0, 0]);
    expect(s.spins).toEqual([0, 0, 0]);
  });
});

describe('turning walls', () => {
  const W = CASTLE.revolvers[0]!;
  /** Its left and right, px. */
  const L = W.col * LR_TILE;
  const R = L + LR_TILE;

  it('stop anyone walking into one, and no jump gets over one, even in the wind sandals', () => {
    const s = castle(1);
    standAt(s, 0, L - 60);
    look(s, L - 60);
    s.players[0]!.gear |= LR_GEAR.sandals.bit;
    run(s, 240, (f) => only(PAD_RIGHT | (f % 60 < 40 ? PAD_A : 0)));
    expect(s.players[0]!.x + LR_PLAYER_W).toBeLessThanOrEqual(L * SUB);
    expect(isSolid(CASTLE, W.col, W.top)).toBe(true);
  });

  it('UP leaning on one, on the floor, spins it: round to its other side, as far from it, on the way', () => {
    const s = castle(1);
    const p = s.players[0]!;
    standAt(s, 0, L - PW - 3);
    look(s, L);
    const cues: LrCue[] = [];
    run(s, 1, () => only(PAD_UP), cues);
    expect(kinds(cues)).toContain('spin');
    expect(p.x).toBe((R + 3) * SUB);
    expect(p.face).toBe(1);
    expect(s.spins[0]).toBeGreaterThan(0);
    // Nobody turns it again until it has gone round.
    run(s, 1, () => only(0));
    run(s, 1, () => only(PAD_UP));
    expect(p.x).toBe((R + 3) * SUB);
    run(s, SPIN_FRAMES, () => only(0));
    expect(s.spins[0]).toBe(0);
    // From this side it takes them back.
    run(s, 1, () => only(PAD_UP));
    expect(p.x).toBe((L - 3) * SUB - LR_PLAYER_W);
    expect(p.face).toBe(-1);
  });

  it('takes everyone on the floor leaning on it round together, either side, but not one a step off it or in the air', () => {
    const s = castle(4);
    const [p0, p1, p2, p3] = s.players;
    standAt(s, 0, L - PW - 2);
    standAt(s, 1, R + 1, -1);
    standAt(s, 2, L - PW - 9);
    standAt(s, 3, L - PW);
    p3!.y -= 30 * SUB;
    p3!.ground = false;
    look(s, L);
    run(s, 1, () => [PAD_PRESENT | PAD_UP, PAD_PRESENT, PAD_PRESENT, PAD_PRESENT]);
    expect(p0!.x).toBe((R + 2) * SUB);
    expect(p1!.x).toBe((L - 1) * SUB - LR_PLAYER_W);
    expect(p1!.face).toBe(-1);
    expect(p2!.x).toBe((L - PW - 9) * SUB);
    expect(p3!.x).toBe((L - PW) * SUB);
  });

  it('takes everyone leaning on it round or nobody: one whose way out is past the picture\'s edge holds it', () => {
    const s = castle(2);
    const [p0, p1] = s.players;
    // Both on its left, the first right against it, the second 4 px off it.
    standAt(s, 0, L - PW);
    standAt(s, 1, L - PW - 4);
    // The picture's right edge just past it: room on its far side for the
    // first (who comes out right against it), not for the second.
    const edge = () => {
      s.cam = R + 2 + 4 + PW - LR_VIEW_W;
      s.camSub = 0;
    };
    edge();
    const cues: LrCue[] = [];
    run(s, 1, () => [PAD_PRESENT | PAD_UP, PAD_PRESENT, 0, 0], cues);
    expect(kinds(cues)).not.toContain('spin');
    expect(s.spins[0]).toBe(0);
    expect(p0!.x).toBe((L - PW) * SUB);
    expect(p1!.x).toBe((L - PW - 4) * SUB);
    // Once the second steps off it, it turns for the first.
    run(s, 1, () => seats(2));
    standAt(s, 1, L - PW - 20);
    edge();
    run(s, 1, () => [PAD_PRESENT | PAD_UP, PAD_PRESENT, 0, 0], cues);
    expect(kinds(cues)).toContain('spin');
    expect(p0!.x).toBe(R * SUB);
    expect(p1!.x).toBe((L - PW - 20) * SUB);
  });

  it('someone dropping in where a wall stands comes in on the floor beside it, on the group\'s side, never on its top', () => {
    const s = castle(1);
    // Seat 4 drops in 30 px to the right of the group: here, in the wall.
    standAt(s, 0, L - 30 + 3);
    look(s, L);
    run(s, 1, () => [PAD_PRESENT, 0, 0, PAD_PRESENT]);
    const q = s.players[3]!;
    expect(q.on).toBe(true);
    expect(q.y + LR_PLAYER_H).toBe(FLOOR);
    expect(q.x + LR_PLAYER_W).toBeLessThanOrEqual(L * SUB);
    // And with the group past it, on its far side.
    const t = castle(1);
    standAt(t, 0, R + 30 - 3 - PW);
    look(t, R);
    run(t, 1, () => [PAD_PRESENT, PAD_PRESENT, 0, 0]);
    const r = t.players[1]!;
    expect(r.y + LR_PLAYER_H).toBe(FLOOR);
    expect(r.x).toBeGreaterThanOrEqual(R * SUB);
    // Somewhere to stand is never a wall's top.
    for (const w of CASTLE.revolvers) {
      const spot = safeSpot(CASTLE, w.col * LR_TILE + LR_TILE / 2);
      expect(spot.y + LR_PLAYER_H).toBe(FLOOR);
    }
  });

  it('won\'t turn while its other side is out of the picture: the group comes first', () => {
    const s = castle(1);
    standAt(s, 0, L - PW - 3);
    s.cam = R + 4 - LR_VIEW_W;
    const cues: LrCue[] = [];
    run(s, 1, () => only(PAD_UP), cues);
    expect(s.players[0]!.x).toBe((L - PW - 3) * SUB);
    expect(kinds(cues)).not.toContain('spin');
    expect(s.spins[0]).toBe(0);
  });
});

describe('portcullises', () => {
  const D = CASTLE.doors[0]!;
  /** Its left, px. */
  const X0 = D.col * LR_TILE;
  const [A, B] = [...D.plates].sort((a, c) => a.col - c.col) as [typeof D.plates[0], typeof D.plates[0]];
  /** Where a player stands (their left, px) with their middle over a plate. */
  const onPlate = (pl: { col: number }) => pl.col * LR_TILE + LR_TILE / 2 - PW / 2;
  const bit = (pl: { col: number }) => 1 << D.plates.findIndex((q) => q.col === pl.col);

  it('are down at first, in the way from either side, though nothing is solid there', () => {
    const s = castle(1);
    expect(gateShut(s, 0)).toBe(true);
    for (let row = D.top; row <= D.bottom; row++) expect(isSolid(CASTLE, D.col, row)).toBe(false);
    standAt(s, 0, X0 - 40);
    look(s, X0);
    run(s, 120, () => only(PAD_RIGHT));
    expect(s.players[0]!.x).toBe(X0 * SUB - LR_PLAYER_W);
    standAt(s, 0, X0 + LR_TILE + 30, -1);
    run(s, 120, () => only(PAD_LEFT));
    expect(s.players[0]!.x).toBe((X0 + LR_TILE) * SUB);
    expect(gateShut(s, 0)).toBe(true);
  });

  it('two on its plates lift one while two or more are still this side of it: one plate is not enough', () => {
    const s = castle(3);
    standAt(s, 0, onPlate(A));
    standAt(s, 1, X0 - 30);
    standAt(s, 2, X0 - 50);
    look(s, X0 - 60);
    const cues: LrCue[] = [];
    run(s, 60, () => seats(3), cues);
    expect(gateWants(s, CASTLE, 0)).toMatchObject({ need: 2, down: 1, plates: bit(A) });
    expect(s.lifts[0]).toBe(0);
    expect(kinds(cues)).not.toContain('gate');
    standAt(s, 1, onPlate(B));
    run(s, 1, () => seats(3), cues);
    expect(gateWants(s, CASTLE, 0)).toMatchObject({ need: 2, down: 2, plates: bit(A) | bit(B) });
    expect(kinds(cues)).toContain('gate');
    // It winds up, in the way until it's all the way up.
    expect(gateShut(s, 0)).toBe(true);
    run(s, GATE_LIFT, () => seats(3));
    expect(gateShut(s, 0)).toBe(false);
    run(s, 80, () => [PAD_PRESENT, PAD_PRESENT, PAD_PRESENT | PAD_RIGHT, 0]);
    expect(s.players[2]!.x).toBeGreaterThan((X0 + LR_TILE) * SUB);
  });

  it('alone this side of it, one plate lifts it', () => {
    const s = castle(2);
    standAt(s, 0, onPlate(B));
    standAt(s, 1, X0 + LR_TILE + 20);
    look(s, X0);
    run(s, 1, () => seats(2));
    expect(gateWants(s, CASTLE, 0)).toMatchObject({ need: 1, down: 1 });
    run(s, GATE_LIFT, () => seats(2));
    expect(gateShut(s, 0)).toBe(false);
  });

  it('a plate clicks down underfoot', () => {
    const s = castle(1);
    standAt(s, 0, onPlate(A) - 24);
    look(s, X0 - 100);
    const cues: LrCue[] = [];
    for (let f = 0; f < 60 && !kinds(cues).includes('plate'); f++) stepLanternRoad(s, only(PAD_RIGHT), cues);
    expect(kinds(cues)).toContain('plate');
    expect(gateWants(s, CASTLE, 0).plates).toBe(bit(A));
  });

  it('stays up GATE_HOLD frames once its plates are let go, then drops shut, but never onto anyone under it', () => {
    const s = castle(1);
    standAt(s, 0, onPlate(B));
    look(s, X0);
    run(s, GATE_LIFT + 1, () => only(0));
    expect(gateShut(s, 0)).toBe(false);
    standAt(s, 0, X0 - 30);
    const cues: LrCue[] = [];
    run(s, GATE_HOLD - 1, () => only(0), cues);
    expect(gateShut(s, 0)).toBe(false);
    run(s, 1 + GATE_LIFT / 4, () => only(0), cues);
    expect(s.lifts[0]).toBe(0);
    expect(kinds(cues)).toContain('shut');

    // Up again, and someone under it as its time runs out: it waits for them.
    standAt(s, 0, onPlate(B));
    run(s, GATE_LIFT + 1, () => only(0));
    standAt(s, 0, X0 + 3);
    run(s, GATE_HOLD + 60, () => only(0));
    expect(s.lifts[0]).toBe(GATE_LIFT);
    // Its time stood still while they were under it: through, it holds a
    // while yet, then comes down behind them.
    standAt(s, 0, X0 + LR_TILE + 20);
    run(s, GATE_HOLD - 1, () => only(0));
    expect(gateShut(s, 0)).toBe(false);
    run(s, 1 + GATE_LIFT / 4, () => only(0));
    expect(s.lifts[0]).toBe(0);
  });

  it('pushes anyone in it while it\'s down out of its nearer side', () => {
    const s = castle(1);
    look(s, X0);
    standAt(s, 0, X0 + 2);
    run(s, 1, () => only(0));
    expect(s.players[0]!.x).toBe(X0 * SUB - LR_PLAYER_W);
    standAt(s, 0, X0 + 5);
    run(s, 1, () => only(0));
    expect(s.players[0]!.x).toBe((X0 + LR_TILE) * SUB);
  });

  it('nobody comes in past one that\'s down: someone dropping in, or back from a knock-out alone, stays on this side', () => {
    const s = castle(1);
    // Seat 4 drops in 30 px to the right of the group at the door: past it.
    standAt(s, 0, X0 - PW);
    look(s, X0);
    run(s, 1, () => [PAD_PRESENT, 0, 0, PAD_PRESENT]);
    expect(gateShut(s, 0)).toBe(true);
    const q = s.players[3]!;
    expect(q.y + LR_PLAYER_H).toBe(FLOOR);
    expect(q.x + LR_PLAYER_W).toBeLessThanOrEqual(X0 * SUB);
    // Once it's up, beside the group is wherever the step puts them.
    const t = castle(1);
    standAt(t, 0, X0 - PW);
    look(t, X0);
    t.gates[0] = GATE_HOLD;
    t.lifts[0] = GATE_LIFT;
    run(t, 1, () => [PAD_PRESENT, 0, 0, PAD_PRESENT]);
    expect(t.players[3]!.x).toBeGreaterThanOrEqual((X0 + LR_TILE) * SUB);
    // Alone, knocked out at the door with the picture's middle past it:
    // back where they fell, on this side.
    const u = castle(1);
    const p = u.players[0]!;
    standAt(u, 0, X0 - PW - 4);
    u.cam = X0 + LR_TILE - 200;
    u.camSub = 0;
    Object.assign(p, { hp: 0, ko: 1 });
    run(u, 1, () => only(0));
    expect(p.ko).toBe(0);
    expect(p.x + LR_PLAYER_W).toBeLessThanOrEqual(X0 * SUB);
  });

  it('keeps yokai out too, and stops a star', () => {
    const s = castle(1);
    look(s, X0);
    const oni = { ...createLanternRoad(1, CASTLE_AT).enemies.find((e) => e.kind === 'oni')! };
    oni.x = (X0 - 30) * SUB;
    oni.y = FLOOR - enemyBox('oni').h;
    oni.face = 1;
    s.enemies.push(oni);
    standAt(s, 0, X0 - 120);
    s.players[0]!.gear |= LR_GEAR.pouch.bit;
    let past = false;
    for (let f = 0; f < 200; f++) {
      stepLanternRoad(s, only(f === 0 ? PAD_UP | PAD_B : f < 4 ? PAD_UP : 0));
      if (oni.x + enemyBox('oni').w > X0 * SUB) past = true;
      for (const st of s.stars) if (st.x > (X0 + LR_TILE) * SUB) past = true;
      if (f === 0) expect(s.stars.length).toBe(1);
    }
    expect(past).toBe(false);
    expect(s.stars.length).toBe(0);
  });
});

describe('portcullises and floating yokai', () => {
  const D = CASTLE.doors[0]!;
  const X0 = D.col * LR_TILE;

  it('keep floating yokai out while they\'re down: a ghost and a wisp wait behind one, then come through once it\'s up', () => {
    const s = castle(1);
    look(s, X0);
    standAt(s, 0, X0 - 60);
    const from = (stage: string, kind: string) => ({
      ...createLanternRoad(1, LR_STAGES.findIndex((lv) => lv.id === stage)).enemies.find((e) => e.kind === kind)!,
    });
    const ghost = from('castle', 'lantern');
    const wisp = from('grove', 'wisp');
    ghost.x = (X0 + LR_TILE + 30) * SUB;
    wisp.x = (X0 + LR_TILE + 20) * SUB;
    for (const e of [ghost, wisp]) {
      e.homeY = FLOOR - LR_PLAYER_H;
      e.y = e.homeY;
      e.face = -1;
    }
    s.enemies.push(ghost, wisp);
    run(s, 240, () => only(0));
    expect(gateShut(s, 0)).toBe(true);
    for (const e of [ghost, wisp]) expect(e.x).toBeGreaterThanOrEqual((X0 + LR_TILE) * SUB);
    expect(s.players[0]!.hp).toBe(MAX_HP);
    // Up: through they float.
    s.gates[0] = GATE_HOLD;
    s.lifts[0] = GATE_LIFT;
    run(s, 120, () => only(0));
    expect(gateShut(s, 0)).toBe(false);
    for (const e of [ghost, wisp]) expect(e.x).toBeLessThan(X0 * SUB);
  });
});

describe('spears', () => {
  const RUN = CASTLE.spears[0]!;
  /** Its left, px. */
  const S0 = RUN.col * LR_TILE;

  it('take turns: down, rattling a warning, then thrust up a while; each run SPEAR_STAGGER frames on from the last', () => {
    const s = castle(1);
    s.frame = SPEAR_PERIOD * 100;
    expect(spearPhase(s, 0)).toEqual({ phase: 'warn', t: 0 });
    s.frame += SPEAR_WARN;
    expect(spearPhase(s, 0)).toEqual({ phase: 'up', t: 0 });
    s.frame += SPEAR_UP;
    expect(spearPhase(s, 0)).toEqual({ phase: 'down', t: 0 });
    s.frame += SPEAR_PERIOD - SPEAR_WARN - SPEAR_UP;
    expect(spearPhase(s, 0)).toEqual({ phase: 'warn', t: 0 });
    for (let i = 1; i < CASTLE.spears.length; i++) {
      for (let k = 0; k < SPEAR_PERIOD; k += 7) {
        s.frame = SPEAR_PERIOD * 100 + k;
        expect(spearPhase(s, i)).toEqual(spearPhase(s, i - 1, SPEAR_STAGGER));
      }
    }
    // Looking ahead is the same as getting there.
    const later = { ...s, frame: s.frame + 40 };
    expect(spearPhase(s, 2, 40)).toEqual(spearPhase(later, 2));
  });

  it('hurt whoever is over them as they come up, throwing them off toward the nearer end; harmless rattling or down', () => {
    const s = castle(1);
    const p = s.players[0]!;
    standAt(s, 0, S0 + 4);
    look(s, S0);
    // The step after this one is the first of the warning.
    s.frame = SPEAR_PERIOD * 100 - 1;
    run(s, SPEAR_WARN, () => only(0));
    expect(spearPhase(s, 0).phase).toBe('warn');
    expect(p.hp).toBe(MAX_HP);
    const cues: LrCue[] = [];
    run(s, 1, () => only(0), cues);
    expect(spearPhase(s, 0)).toEqual({ phase: 'up', t: 0 });
    expect(kinds(cues)).toContain('spear');
    expect(p.hp).toBe(MAX_HP - 1);
    expect(p.vx).toBeLessThan(0);

    // Down, all the way along them: nothing.
    const t = castle(1);
    standAt(t, 0, S0 + 4);
    look(t, S0);
    t.frame = SPEAR_PERIOD * 100 + SPEAR_WARN + SPEAR_UP - 1;
    run(t, SPEAR_PERIOD - SPEAR_WARN - SPEAR_UP, () => only(0));
    expect(spearPhase(t, 0).phase).toBe('down');
    expect(t.players[0]!.hp).toBe(MAX_HP);
  });

  it('reach SPEAR_H out of the floor: high enough in a jump, they miss', () => {
    const s = castle(1);
    const p = s.players[0]!;
    standAt(s, 0, S0 + 20);
    look(s, S0);
    // Up at the top of a jump as they come up.
    p.y = FLOOR - SPEAR_H - LR_PLAYER_H - 2 * SUB;
    p.ground = false;
    p.vy = -4;
    s.frame = SPEAR_PERIOD * 100 + SPEAR_WARN - 1;
    run(s, 1, () => only(0));
    expect(spearPhase(s, 0)).toEqual({ phase: 'up', t: 0 });
    expect(p.hp).toBe(MAX_HP);
  });
});

/** The group at the great hall: the first of the gauntlet coming. */
function greatHall(n = 1, seed = 1): LrState {
  const s = castle(n, seed);
  s.cam = CASTLE.arenaCam;
  for (let seat = 0; seat < n; seat++) standAt(s, seat, CASTLE.arenaTriggerX + seat * 14);
  run(s, 1, () => seats(n));
  expect(s.boss.stage).toBe('enter');
  return s;
}

/** The fighting guardian's last hit, from seat 0's staff, while it's dazed. */
function beat(s: LrState, n: number, cues?: LrCue[]): void {
  const b = s.boss;
  expect(b.stage).toBe('fight');
  b.hp = 1;
  b.move = 'dazed';
  b.t = 60;
  b.hurt = 0;
  b.y = FLOOR - bossBox(b.kind).h;
  standAt(s, 0, bossBody(b).x / SUB - PW - 4);
  s.players[0]!.hurt = 60;
  for (let f = 0; f < 30 && b.stage === 'fight'; f++) stepLanternRoad(s, f === 0 ? [PAD_PRESENT | PAD_B, ...seats(n).slice(1)] : seats(n), cues);
  expect(b.stage).toBe('dying');
}

describe('the gauntlet', () => {
  it('brass copies of three guardians come first, one at a time, each with half the hits and a smaller bonus', () => {
    const s = greatHall(2);
    const q = s.players[1]!;
    const expectNext = (order: number, name: string) => {
      const b = s.boss;
      expect(b.order).toBe(order);
      expect(b.kind).toBe(CASTLE.lineup[order]!.kind);
      expect(b.stage).toBe('enter');
      expect(bossCard(CASTLE, b).name).toBe(name);
    };
    expectNext(0, 'THE BRASS LANTERN');
    expect(isCopy(CASTLE, s.boss)).toBe(true);
    expect(s.boss.maxHp).toBe((16 + 2 * 4) / 2);
    const names = ['THE BRASS TANUKI', 'THE BRASS DARUMA'];
    for (let order = 0; order < 3; order++) {
      run(s, BOSS_ENTER_FRAMES, () => seats(2));
      const score = q.score;
      const cues: LrCue[] = [];
      beat(s, 2, cues);
      expect(q.score - score).toBe(COPY_BONUS);
      expect(kinds(cues)).toContain('boss-down');
      // Gone: the next comes, and the gate stays sealed (walking to it does nothing).
      standAt(s, 1, CASTLE.gateCol * LR_TILE - 4);
      run(s, BOSS_DYING_FRAMES, () => seats(2, PAD_RIGHT), cues);
      expect(kinds(cues)).not.toContain('gate');
      expect(s.phase).toBe('play');
      if (order < 2) {
        expectNext(order + 1, names[order]!);
        expect(s.boss.maxHp).toBe((16 + 2 * 4) / 2);
      }
    }
    expectNext(3, 'THE WIND-UP SAMURAI');
    expect(isCopy(CASTLE, s.boss)).toBe(false);
    expect(s.boss.maxHp).toBe(16 + 2 * 4);
    run(s, BOSS_ENTER_FRAMES, () => seats(2));
    const score = q.score;
    const cues: LrCue[] = [];
    beat(s, 2, cues);
    expect(q.score - score).toBe(BOSS_BONUS);
    run(s, BOSS_DYING_FRAMES, () => seats(2), cues);
    expect(s.boss.stage).toBe('done');
    expect(kinds(cues)).toContain('gate');
  });
});

describe('the Wind-up Samurai', () => {
  /** The great hall with the samurai coming: the guardian before it just gone. */
  function coming(n = 1): LrState {
    const s = greatHall(n);
    s.boss.order = CASTLE.lineup.length - 2;
    s.boss.kind = CASTLE.lineup[s.boss.order]!.kind;
    s.boss.stage = 'dying';
    s.boss.t = 1;
    return s;
  }

  /** The samurai marched in and fighting, the group by the hall's left. */
  function guard(n = 1): LrState {
    const s = coming(n);
    run(s, 1, () => seats(n));
    expect(s.boss.kind).toBe('samurai');
    for (let seat = 0; seat < n; seat++) standAt(s, seat, CASTLE.arenaCam + 40 + seat * 20);
    run(s, BOSS_ENTER_FRAMES, () => seats(n));
    expect(s.boss.stage).toBe('fight');
    return s;
  }

  it('marches in from the right, clanking, to its place in the hall', () => {
    const s = coming(1);
    const cues: LrCue[] = [];
    run(s, 1, () => only(0), cues);
    const b = s.boss;
    expect(b.kind).toBe('samurai');
    expect(b.stage).toBe('enter');
    expect(kinds(cues)).toContain('boss-enter');
    const x0 = b.x;
    expect(x0).toBeGreaterThan((CASTLE.arenaCam + LR_VIEW_W) * SUB - bossBox('samurai').w);
    run(s, BOSS_ENTER_FRAMES, () => only(0), cues);
    expect(b.x).toBeLessThan(x0);
    expect(kinds(cues).filter((k) => k === 'clank').length).toBeGreaterThanOrEqual(Math.floor(BOSS_ENTER_FRAMES / CLANK_EVERY) - 1);
    expect(b.stage).toBe('fight');
    expect(b.move).toBe('march');
    expect(b.y + bossBox('samurai').h).toBe(FLOOR);
    expect(b.maxHp).toBe(16 + 4);
  });

  it('marches, raises its sword and slashes; every third slash its spring runs down, then its key winds it up again', () => {
    const s = guard(1);
    const b = s.boss;
    const p = s.players[0]!;
    const moves: string[] = [b.move];
    const cues: LrCue[] = [];
    const frames = SLASHES * (MARCH_FRAMES + RAISE_FRAMES + SLASH_FRAMES) + RUNDOWN_FRAMES + WIND_FRAMES;
    for (let f = 0; f < frames + 30; f++) {
      p.hurt = 30;
      p.hp = MAX_HP;
      stepLanternRoad(s, only(0), cues);
      if (b.move !== moves[moves.length - 1]) moves.push(b.move);
    }
    expect(moves.slice(0, 12)).toEqual([
      'march', 'raise', 'slash', 'march', 'raise', 'slash', 'march', 'raise', 'slash', 'dazed', 'wind', 'march',
    ]);
    expect(kinds(cues).filter((k) => k === 'slash').length).toBe(SLASHES);
    expect(kinds(cues)).toContain('wind');
    expect(kinds(cues)).toContain('boss-slam');
  });

  it('marches toward the group, but stops a little way short of anyone standing close', () => {
    const s = guard(1);
    const b = s.boss;
    const p = s.players[0]!;
    const x0 = b.x;
    run(s, 60, () => {
      p.hurt = 30;
      return only(0);
    });
    expect(b.face).toBe(-1);
    expect(b.x).toBeLessThan(x0);
    // Close by it: it holds its ground.
    const t = guard(1);
    const c = t.boss;
    standAt(t, 0, (c.x + bossBox('samurai').w / 2) / SUB - 40 - PW / 2);
    const x1 = c.x;
    run(t, 60, () => only(0));
    expect(c.x).toBe(x1);
    expect(t.players[0]!.hp).toBe(MAX_HP);
  });

  it('its slash sends a blade along the floor the way it faces: it hurts whoever it reaches, and a jump clears it', () => {
    for (const jump of [false, true]) {
      const s = guard(1);
      const b = s.boss;
      const p = s.players[0]!;
      b.move = 'raise';
      b.t = 1;
      const cues: LrCue[] = [];
      run(s, 1, () => only(0), cues);
      expect(b.move).toBe('slash');
      expect(kinds(cues)).toContain('slash');
      const blade = s.shots.find((sh) => sh.kind === 'blade')!;
      const box = shotBox('blade');
      expect(blade.vx).toBeLessThan(0);
      expect(blade.y + box.h).toBe(FLOOR);
      expect(blade.x + box.w).toBeLessThanOrEqual(b.x);
      let jumped = false;
      for (let f = 0; f < SLASH_FLY && s.shots.includes(blade); f++) {
        const near = Math.abs(blade.x + box.w / 2 - (p.x + LR_PLAYER_W / 2)) < 30 * SUB;
        const press = jump && near && p.ground && !jumped;
        if (press) jumped = true;
        stepLanternRoad(s, only(jump && (press || !p.ground) ? PAD_A : 0), cues);
        if (p.hurt > 0) break;
      }
      expect(p.hp).toBe(jump ? MAX_HP : MAX_HP - 1);
    }
  });

  it('a staff lands while it marches, is run down or winds up; never while its sword is up or coming down', () => {
    for (const [move, lands] of [['march', true], ['dazed', true], ['wind', true], ['raise', false], ['slash', false]] as const) {
      const s = guard(1);
      const b = s.boss;
      const p = s.players[0]!;
      b.move = move;
      b.t = 25;
      standAt(s, 0, b.x / SUB - PW - 4);
      p.hurt = 60;
      const hp = b.hp;
      run(s, 20, (f) => only(f === 0 ? PAD_B : 0));
      expect(b.hp, move).toBe(lands ? hp - 1 : hp);
    }
  });

  it('stars clatter off it while its sword is up, and land otherwise', () => {
    for (const [move, lands] of [['raise', false], ['march', true]] as const) {
      const s = guard(1);
      const b = s.boss;
      const p = s.players[0]!;
      b.move = move;
      b.t = 25;
      standAt(s, 0, b.x / SUB - 80);
      p.gear |= LR_GEAR.pouch.bit;
      p.hurt = 60;
      const hp = b.hp;
      run(s, 24, (f) => only(f === 0 ? PAD_UP | PAD_B : f < 4 ? PAD_UP : 0));
      expect(s.stars.length).toBe(0);
      expect(b.hp, move).toBe(lands ? hp - 1 : hp);
    }
  });

  it('its armour hurts to walk into, except while it\'s run down', () => {
    for (const [move, hurts] of [['march', true], ['wind', true], ['dazed', false]] as const) {
      const s = guard(1);
      const b = s.boss;
      const p = s.players[0]!;
      b.move = move;
      b.t = 25;
      standAt(s, 0, b.x / SUB + 12);
      run(s, 2, () => only(0));
      expect(p.hp, move).toBe(hurts ? MAX_HP - 1 : MAX_HP);
    }
  });
});

describe('THE END', () => {
  it('the Wind-up Samurai beaten, the last gate opens: through it is THE END, then the road again, a lap on and harder', () => {
    const s = greatHall(1);
    s.boss.order = CASTLE.lineup.length - 1;
    s.boss.kind = 'samurai';
    run(s, BOSS_ENTER_FRAMES, () => only(0));
    beat(s, 1);
    const cues: LrCue[] = [];
    run(s, BOSS_DYING_FRAMES + GATE_OPEN_FRAMES, () => only(0), cues);
    expect(s.boss.stage).toBe('done');
    for (let f = 0; f < 900 && s.phase === 'play'; f++) stepLanternRoad(s, only(PAD_RIGHT), cues);
    expect(s.phase).toBe('clear');
    expect(isTheEnd(s)).toBe(true);
    expect(s.phaseT).toBe(END_FRAMES);
    expect(kinds(cues)).toContain('end');
    expect(kinds(cues)).not.toContain('clear');
    // A later lap's ending, for the yokai a lap after that.
    const later = restoreLanternRoad(JSON.parse(JSON.stringify(s)))!;
    later.laps = 4;
    run(s, END_FRAMES, () => only(0));
    run(later, END_FRAMES, () => only(0));
    expect(s.stage).toBe(0);
    expect(s.laps).toBe(1);
    expect(later.laps).toBe(5);
    // Every yokai takes a hit more on the second lap, two more from the third on.
    const hits = (st: LrState) => st.enemies.map((e) => e.hp);
    const first = hits(createLanternRoad(1));
    expect(hits(s)).toEqual(first.map((h) => h + 1));
    expect(hits(later)).toEqual(first.map((h) => h + 2));
  });
});

describe('a whole castle', () => {
  for (const n of [4, 2, 1]) {
    it(`${n === 1 ? 'one bot gets' : `${n} bots get`} through its works, the gauntlet and the Wind-up Samurai to THE END`, () => {
      const s = createLanternRoad(1, CASTLE_AT);
      const cues: LrCue[] = [];
      const order: string[] = [];
      let f = 0;
      for (; f < 60 * 60 * 5 && s.phase === 'play'; f++) {
        stepLanternRoad(s, bots(s, n, f), cues);
        if (s.boss.stage === 'fight' && order[order.length - 1] !== s.boss.kind) order.push(s.boss.kind);
      }
      expect(isTheEnd(s)).toBe(true);
      expect(order).toEqual(['lantern', 'tanuki', 'snowman', 'samurai']);
      const k = kinds(cues);
      expect(k.filter((c) => c === 'spin').length).toBeGreaterThanOrEqual(CASTLE.revolvers.length);
      expect(k).toContain('plate');
      expect(k).toContain('spear');
      expect(f).toBeLessThan(60 * 60 * 4);
    });
  }

  it('a save mid-castle carries on exactly; counts out of range, or a guardian out of its lineup, are refused', () => {
    const s = createLanternRoad(2, CASTLE_AT);
    let f = 0;
    for (; f < 60 * 60 * 2 && !s.lifts.some((l) => l > 0); f++) stepLanternRoad(s, bots(s, 2, f));
    expect(s.lifts.some((l) => l > 0)).toBe(true);
    const raw = JSON.parse(JSON.stringify(s));
    // (A restored state is the object it was given: run on a copy, so the
    // refusals below patch the save as it was.)
    const b = restoreLanternRoad(JSON.parse(JSON.stringify(raw)))!;
    expect(b).not.toBeNull();
    for (let g = f; g < f + 1200; g++) {
      stepLanternRoad(s, bots(s, 2, g));
      stepLanternRoad(b, bots(b, 2, g));
    }
    expect(JSON.stringify(b)).toBe(JSON.stringify(s));
    expect(restoreLanternRoad({ ...raw, gates: [GATE_HOLD, 0], lifts: [GATE_LIFT, 0], spins: [SPIN_FRAMES, 0, 0] })).not.toBeNull();
    expect(restoreLanternRoad({ ...raw, gates: [GATE_HOLD + 1, 0] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, gates: [0] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, lifts: [GATE_LIFT + 1, 0] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, spins: [SPIN_FRAMES + 1, 0, 0] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, spins: [0, 0] })).toBeNull();
    // The guardian is the one its place in the lineup says.
    const boss = (over: Record<string, unknown>) => ({ ...raw, boss: { ...raw.boss, hurt: 0, t: 0, ...over } });
    expect(restoreLanternRoad(boss({ order: 3, kind: 'samurai', move: 'march' }))).not.toBeNull();
    expect(restoreLanternRoad(boss({ order: 0, kind: 'samurai', move: 'march' }))).toBeNull();
    expect(restoreLanternRoad(boss({ order: 4, kind: 'samurai', move: 'march' }))).toBeNull();
    expect(restoreLanternRoad(boss({ order: 3, kind: 'samurai', move: 'drift' }))).toBeNull();
    expect(restoreLanternRoad(boss({ order: 1, kind: 'tanuki', move: 'hop' }))).not.toBeNull();
    // A blade lasts SLASH_FLY frames.
    const blade = (t: number) => ({ ...raw, shots: [{ kind: 'blade', x: 0, y: 0, vx: -48, vy: 0, t }] });
    expect(restoreLanternRoad(blade(SLASH_FLY))).not.toBeNull();
    expect(restoreLanternRoad(blade(SLASH_FLY + 1))).toBeNull();
    // THE END's card is longer than a stage's.
    expect(restoreLanternRoad({ ...raw, phase: 'clear', phaseT: END_FRAMES })).not.toBeNull();
    expect(restoreLanternRoad({ ...raw, phase: 'clear', phaseT: END_FRAMES + 1 })).toBeNull();
    // A stage without the castle's works carries none of their counts.
    const road = JSON.parse(JSON.stringify(createLanternRoad(1)));
    expect(restoreLanternRoad(road)).not.toBeNull();
    expect(restoreLanternRoad({ ...road, gates: [0] })).toBeNull();
    expect(restoreLanternRoad({ ...road, spins: [0] })).toBeNull();
  });
});
