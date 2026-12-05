/**
 * 🏮🏘 Lantern Road's towns, purse and gear: Firefly Post Town between the
 * road and the river, its stalls (the Outfitter, the tea house, the fortune
 * stand), the Daruma Dash, its far gate, and the gear the Outfitter sells
 * doing what it says on whoever wears it.
 */
import { describe, expect, it } from 'vitest';
import {
  BOSS_DYING_FRAMES, BOSS_PURSE, COIN_WAIT_FRAMES, DARUMA_GRACE, DARUMA_H, DARUMA_WATCH, FORTUNE_PRICE, LEAVE_FRAMES, LR_AWAY_FRAMES, LR_GEAR,
  LR_GEAR_IDS, LR_NOTE, LR_PLAYER_H, LR_PLAYER_W, LR_ROWS, LR_STAGES, LR_TILE, LR_VIEW_W, MAX_HP, NOTE_FRAMES, PAD_B,
  PAD_A, PAD_LEFT, PAD_PRESENT, PAD_RIGHT, PAD_UP, PURSE_MAX, RACE_PRIZE, SUB, TEA_PRICE, bossBox, createLanternRoad, enemyBox, levelOf,
  noteText, restoreLanternRoad, staffBox, stepLanternRoad, type LrCue, type LrState,
} from './lanternRoad';
import { bot } from './lanternRoadBotKit';

const TOWN_AT = LR_STAGES.findIndex((lv) => lv.id === 'post-town');
const RIVER_AT = LR_STAGES.findIndex((lv) => lv.id === 'river');
const TOWN = LR_STAGES[TOWN_AT]!;
const STREET = (LR_ROWS - 2) * LR_TILE * SUB;
/** What the Outfitter sells: the first four pieces (Hot Spring Village's
 *  curio shop has the rest). */
const OUTFITTER = LR_GEAR_IDS.slice(0, 4);

const run = (s: LrState, frames: number, pads: (f: number) => readonly number[], cues?: LrCue[]) => {
  for (let f = 0; f < frames; f++) stepLanternRoad(s, pads(f), cues);
};
const only = (pad: number) => [PAD_PRESENT | pad, 0, 0, 0];
const seats = (n: number, pad = 0) => [0, 1, 2, 3].map((seat) => (seat < n ? PAD_PRESENT | pad : 0));

/** The post town past its card, `n` players in it, its roof coins taken away. */
function town(n = 1, seed = 1): LrState {
  const s = createLanternRoad(seed, TOWN_AT);
  s.items = [];
  run(s, 2, () => seats(n));
  s.intro = 0;
  return s;
}

/** A player standing on the street with their middle at `x` (px), the
 *  picture moved to show them. */
function standAt(s: LrState, seat: number, x: number): void {
  const lv = levelOf(s);
  const p = s.players[seat]!;
  p.x = x * SUB - LR_PLAYER_W / 2;
  p.y = STREET - LR_PLAYER_H;
  p.vx = 0;
  p.vy = 0;
  p.ground = true;
  s.cam = Math.max(0, Math.min(lv.w - LR_VIEW_W, x - LR_VIEW_W / 2));
}

const spotOf = (kind: string, gear = 0) => TOWN.spots.find((sp) => sp.kind === kind && (gear === 0 || sp.gear === gear))!;

/** Press UP once (and let go), returning the cues of the press. */
function pressUp(s: LrState, seat = 0): LrCue[] {
  const cues: LrCue[] = [];
  const pads = [0, 1, 2, 3].map((k) => (s.players[k]!.on ? PAD_PRESENT : 0));
  stepLanternRoad(s, pads.map((p, k) => (k === seat ? p | PAD_UP : p)), cues);
  stepLanternRoad(s, pads, cues);
  return cues;
}
const kinds = (cues: readonly LrCue[]) => cues.map((c) => c.kind);

describe('the post town', () => {
  it('sits between the road and the river, a town: no yokai, no boss, and stage numbers skip it', () => {
    expect(LR_STAGES.map((lv) => lv.id).slice(0, 3)).toEqual(['road', 'post-town', 'river']);
    expect(LR_STAGES.map((lv) => lv.number).slice(0, 3)).toEqual([1, 0, 2]);
    expect(TOWN.kind).toBe('town');
    expect(TOWN.boss).toBeNull();
    const s = town(1);
    expect(s.enemies).toEqual([]);
    // Walk the whole street: nothing comes.
    run(s, 1200, () => only(PAD_RIGHT));
    expect(s.boss.stage).toBe('wait');
    expect(s.shots).toEqual([]);
  });

  it('has its stalls: the tea house, the fortune stand, the Outfitter\'s four stands, the race\'s post', () => {
    expect(TOWN.spots.map((sp) => sp.kind)).toEqual(['tea', 'fortune', 'gear', 'gear', 'gear', 'gear', 'race']);
    expect(TOWN.spots.filter((sp) => sp.kind === 'gear').map((sp) => sp.gear))
      .toEqual(OUTFITTER.map((id) => LR_GEAR[id].bit));
    // Left to right, a picture's width apart at most from the far gate for the race.
    const course = TOWN.course!;
    expect(course.start).toBeLessThan(course.end);
    expect(course.start).toBe(spotOf('race').x);
    expect(course.start).toBeGreaterThanOrEqual(TOWN.w - LR_VIEW_W + 24);
    expect(TOWN.gateCol * LR_TILE).toBeGreaterThan(course.end);
    // No stage that isn't a town has any.
    for (const lv of LR_STAGES) if (lv.kind === 'stage') expect([lv.spots, lv.course]).toEqual([[], null]);
  });
});

describe('the purse', () => {
  it('fills with coins as the score does, a mon a coin, up to its top', () => {
    for (const charm of [false, true]) {
      const s = createLanternRoad(1);
      s.enemies = [];
      run(s, 2, () => only(0));
      const p = s.players[0]!;
      // The charm brings more coins, not more mon a coin.
      if (charm) p.gear = LR_GEAR.charm.bit;
      const coin = s.items.find((it) => it.kind === 'coin')!;
      p.x = coin.x - LR_PLAYER_W / 2;
      p.y = coin.y - LR_PLAYER_H / 2;
      s.cam = Math.max(0, (coin.x >> 4) - LR_VIEW_W / 2);
      run(s, 1, () => only(0));
      expect(coin.taken).toBe(true);
      expect(p.purse).toBe(1);
      expect(p.score).toBe(50);
    }
    const s = createLanternRoad(1);
    run(s, 2, () => only(0));
    const p = s.players[0]!;
    p.purse = PURSE_MAX;
    const coin = s.items.find((it) => it.kind === 'coin')!;
    p.x = coin.x - LR_PLAYER_W / 2;
    p.y = coin.y - LR_PLAYER_H / 2;
    s.cam = Math.max(0, (coin.x >> 4) - LR_VIEW_W / 2);
    run(s, 1, () => only(0));
    expect(p.purse).toBe(PURSE_MAX);
  });

  it('gets mon for everyone on the road when a boss goes down', () => {
    const s = createLanternRoad(3);
    s.enemies = [];
    run(s, 2, () => seats(2));
    const lv = levelOf(s);
    s.cam = lv.arenaCam;
    const [p, q] = s.players;
    for (const [k, pl] of [p!, q!].entries()) {
      pl.x = (lv.arenaCam + 180 + k * 40) * SUB;
      pl.y = STREET - LR_PLAYER_H;
      pl.hurt = 999999;
    }
    q!.purse = 3;
    const b = s.boss;
    b.stage = 'fight';
    b.move = 'dazed';
    b.t = 150;
    b.maxHp = 20;
    b.hp = 1;
    b.x = p!.x + LR_PLAYER_W + 4 * SUB;
    b.y = STREET - bossBox().h;
    run(s, 30, (f) => [PAD_PRESENT | (f % 24 === 0 ? PAD_B : 0), PAD_PRESENT, 0, 0]);
    expect(b.stage).toBe('dying');
    expect(p!.purse).toBe(BOSS_PURSE);
    expect(q!.purse).toBe(3 + BOSS_PURSE);
    run(s, BOSS_DYING_FRAMES, () => seats(2));
    expect(b.stage).toBe('done');
  });

  it('goes, with the gear, when a player steps away: back at the seat they start again with nothing', () => {
    const s = town(1);
    const p = s.players[0]!;
    p.purse = 12;
    p.gear = LR_GEAR.staff.bit | LR_GEAR.charm.bit;
    run(s, LR_AWAY_FRAMES + 5, () => seats(0));
    expect(p.on).toBe(false);
    run(s, 2, () => seats(1));
    expect(p.on).toBe(true);
    expect([p.purse, p.gear, p.score]).toEqual([0, 0, 0]);
  });
});

describe('the Outfitter', () => {
  it('sells the gear at a stand for its price, on in a puff of smoke, once', () => {
    for (const id of OUTFITTER) {
      const s = town(1);
      const p = s.players[0]!;
      const { bit, price, name } = LR_GEAR[id];
      standAt(s, 0, spotOf('gear', bit).x + 4);
      p.purse = price + 3;
      const cues = pressUp(s);
      expect(p.gear, id).toBe(bit);
      expect(p.purse).toBe(3);
      expect(kinds(cues)).toContain('buy');
      expect(kinds(cues)).toContain('puff');
      expect([p.note, p.noteN]).toEqual([LR_NOTE.bought, bit]);
      expect(noteText(p.note, p.noteN)).toBe(`${name}!`);
      // Already theirs: nothing more to pay.
      const again = pressUp(s);
      expect(p.purse).toBe(3);
      expect(p.note).toBe(LR_NOTE.yours);
      expect(kinds(again)).toContain('nope');
    }
  });

  it('says how much it takes when the purse is short, and sells nothing', () => {
    const s = town(1);
    const p = s.players[0]!;
    standAt(s, 0, spotOf('gear', LR_GEAR.staff.bit).x);
    p.purse = LR_GEAR.staff.price - 1;
    const cues = pressUp(s);
    expect(p.gear).toBe(0);
    expect(p.purse).toBe(LR_GEAR.staff.price - 1);
    expect(noteText(p.note, p.noteN)).toBe(`NEED ${LR_GEAR.staff.price} MON`);
    expect(kinds(cues)).toContain('nope');
    // The note goes after a while.
    run(s, NOTE_FRAMES, () => only(0));
    expect(p.note).toBe(LR_NOTE.none);
  });

  it('only on a fresh press of UP, at a stand, on the ground', () => {
    const s = town(1);
    const p = s.players[0]!;
    p.purse = 50;
    // Between stands: nothing.
    const between = (spotOf('gear', LR_GEAR.helmet.bit).x + spotOf('gear', LR_GEAR.staff.bit).x) / 2;
    standAt(s, 0, between);
    pressUp(s);
    expect([p.gear, p.purse]).toEqual([0, 50]);
    // Holding UP at a stand buys once.
    standAt(s, 0, spotOf('gear', LR_GEAR.helmet.bit).x);
    run(s, 30, () => only(PAD_UP));
    expect(p.gear).toBe(LR_GEAR.helmet.bit);
    expect(p.purse).toBe(50 - LR_GEAR.helmet.price);
    // In the air over a stand: nothing.
    standAt(s, 0, spotOf('gear', LR_GEAR.sandals.bit).x);
    run(s, 1, () => only(0));
    p.ground = false;
    p.vy = -60;
    run(s, 1, () => only(PAD_UP));
    expect(p.gear & LR_GEAR.sandals.bit).toBe(0);
  });

  it('not from the roof above a stand, nor the tea house\'s', () => {
    const s = town(1);
    const p = s.players[0]!;
    p.purse = 50;
    p.hp = 1;
    /** Standing on the roof over the stall at `x` (px). */
    const onRoof = (x: number) => {
      standAt(s, 0, x);
      const roof = TOWN.map.findIndex((line) => line[(x / LR_TILE) | 0] === '^');
      expect(roof).toBeGreaterThan(0);
      p.y = roof * LR_TILE * SUB - LR_PLAYER_H;
    };
    onRoof(spotOf('gear', LR_GEAR.staff.bit).x);
    let cues = pressUp(s);
    expect(p.ground).toBe(true);
    expect([p.gear, p.purse, p.note]).toEqual([0, 50, 0]);
    onRoof(spotOf('tea').x);
    cues = pressUp(s);
    expect([p.hp, p.purse]).toEqual([1, 50]);
    expect(kinds(cues)).not.toContain('heal');
    // Down on the street in front of it, the same press buys.
    standAt(s, 0, spotOf('tea').x);
    pressUp(s);
    expect([p.hp, p.purse]).toEqual([MAX_HP, 50 - TEA_PRICE]);
  });
});

describe('the gear', () => {
  it('the iron helmet takes one hit and breaks; the next costs a heart', () => {
    const s = createLanternRoad(1);
    s.enemies = [];
    run(s, 60, () => only(0));
    const p = s.players[0]!;
    p.gear = LR_GEAR.helmet.bit;
    p.hurt = 0;
    const oni = () => {
      const box = enemyBox('oni');
      s.enemies = [{
        kind: 'oni', x: p.x, y: p.y + LR_PLAYER_H - box.h, vx: 0, vy: 0, face: -1, ground: true, hp: 2, stun: 0,
        dying: 0, gone: false, t: 0, homeY: 0, wet: false,
      }];
    };
    oni();
    const cues: LrCue[] = [];
    run(s, 1, () => only(0), cues);
    expect(p.hp).toBe(MAX_HP);
    expect(p.gear).toBe(0);
    expect(p.hurt).toBeGreaterThan(0);
    expect(p.note).toBe(LR_NOTE.broke);
    expect(kinds(cues)).toContain('clang');
    expect(kinds(cues)).not.toContain('hurt');
    s.enemies = [];
    run(s, 120, () => only(0));
    p.hurt = 0;
    oni();
    run(s, 1, () => only(0));
    expect(p.hp).toBe(MAX_HP - 1);
  });

  it('the long staff reaches further', () => {
    const s = createLanternRoad(1);
    run(s, 60, () => only(0));
    const p = s.players[0]!;
    p.swing = 10;
    const short = staffBox(p)!.w;
    p.gear = LR_GEAR.staff.bit;
    const long = staffBox(p)!.w;
    expect(long - short).toBe(8 * SUB);
    // Facing left it reaches out the other way as far.
    p.face = -1;
    expect(staffBox(p)!.x).toBe(p.x - long + 2 * SUB);
  });

  it('the wind sandals walk faster', () => {
    const walked = (sandals: boolean) => {
      const s = createLanternRoad(1);
      s.enemies = [];
      run(s, 60, () => only(0));
      const p = s.players[0]!;
      if (sandals) p.gear = LR_GEAR.sandals.bit;
      const x0 = p.x;
      run(s, 40, () => only(PAD_RIGHT));
      return { d: p.x - x0, vx: p.vx };
    };
    const plain = walked(false);
    const fast = walked(true);
    expect(plain.vx).toBe(24);
    expect(fast.vx).toBe(32);
    expect(fast.d).toBeGreaterThan(plain.d * 1.25);
  });

  it('the wind sandals jump higher', () => {
    const jumped = (sandals: boolean) => {
      const s = createLanternRoad(1);
      s.enemies = [];
      run(s, 60, () => only(0));
      const p = s.players[0]!;
      if (sandals) p.gear = LR_GEAR.sandals.bit;
      const y0 = p.y;
      let top = p.y;
      for (let f = 0; f < 60; f++) {
        stepLanternRoad(s, only(PAD_A));
        top = Math.min(top, p.y);
      }
      return (y0 - top) / SUB;
    };
    const plain = jumped(false);
    const high = jumped(true);
    expect(plain).toBeGreaterThan(50);
    expect(high - plain).toBeGreaterThanOrEqual(10);
  });
});

describe('coins the yokai drop', () => {
  /** An oni with one hit left in front of player 0, on the road. */
  function facingOni(seed: number, charm: boolean): LrState {
    const s = createLanternRoad(seed);
    s.enemies = [];
    s.items = [];
    run(s, 60, () => only(0));
    const p = s.players[0]!;
    if (charm) p.gear = LR_GEAR.charm.bit;
    p.hurt = 9999;
    p.face = 1;
    const box = enemyBox('oni');
    s.enemies = [{
      kind: 'oni', x: p.x + LR_PLAYER_W + 4 * SUB, y: p.y + LR_PLAYER_H - box.h, vx: 0, vy: 0, face: -1, ground: true,
      hp: 1, stun: 0, dying: 0, gone: false, t: 0, homeY: 0, wet: false,
    }];
    return s;
  }
  /** Beat it with the staff: did it drop a coin? */
  function drops(seed: number, charm: boolean): boolean {
    const s = facingOni(seed, charm);
    run(s, 12, (f) => only(f === 0 ? PAD_B : 0));
    expect(s.enemies[0]!.dying > 0 || s.enemies.length === 0).toBe(true);
    return s.items.some((it) => it.kind === 'coin' && it.t !== undefined);
  }

  it('one beaten yokai in four drops a coin, one in two for the lucky charm, the same on every copy', () => {
    let plain = 0;
    let lucky = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const a = drops(seed, false);
      expect(drops(seed, false)).toBe(a);
      if (a) plain++;
      if (drops(seed, true)) lucky++;
    }
    expect(plain).toBeGreaterThan(30);
    expect(plain).toBeLessThan(70);
    expect(lucky).toBeGreaterThan(80);
    expect(lucky).toBeLessThan(120);
  });

  it('is a mon and fifty points to whoever takes it; left alone it goes after a while', () => {
    const s = facingOni(1, false);
    s.enemies = [];
    const p = s.players[0]!;
    const here = { kind: 'coin' as const, x: p.x + LR_PLAYER_W / 2, y: p.y + LR_PLAYER_H / 2, taken: false, t: COIN_WAIT_FRAMES };
    const far = { ...here, x: here.x + 200 * SUB, y: here.y - 60 * SUB };
    s.items = [here, far];
    run(s, 1, () => only(0));
    expect([p.purse, p.score]).toEqual([1, 50]);
    expect(s.items).toEqual([far]);
    run(s, COIN_WAIT_FRAMES, () => only(0));
    expect(s.items).toEqual([]);
  });

  it('no more than eight wait about at once', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = facingOni(seed, true);
      const p = s.players[0]!;
      s.items = Array.from({ length: 8 }, (_, k) => ({
        kind: 'coin' as const, x: p.x - (40 + k * 12) * SUB, y: p.y - 60 * SUB, taken: false, t: COIN_WAIT_FRAMES,
      }));
      run(s, 12, (f) => only(f === 0 ? PAD_B : 0));
      expect(s.items.length).toBe(8);
    }
  });

  it('a save while a dropped coin waits carries on exactly, and one waiting too long is refused', () => {
    const s = facingOni(3, true);
    const p = s.players[0]!;
    s.items = [{ kind: 'coin', x: p.x + 120 * SUB, y: p.y, taken: false, t: 100 }];
    const raw = JSON.parse(JSON.stringify(s));
    // (A restored state is the object it was given: run on a copy, so the
    // refusals below patch the save as it was.)
    const copy = restoreLanternRoad(JSON.parse(JSON.stringify(raw)))!;
    expect(copy).not.toBeNull();
    run(s, 200, (f) => only(f % 40 === 0 ? PAD_B : PAD_RIGHT));
    run(copy, 200, (f) => only(f % 40 === 0 ? PAD_B : PAD_RIGHT));
    expect(JSON.stringify(copy)).toBe(JSON.stringify(s));
    expect(restoreLanternRoad({ ...raw, items: [{ ...raw.items[0], t: COIN_WAIT_FRAMES + 1 }] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, items: [{ ...raw.items[0], kind: 'rice' }] })).toBeNull();
  });
});

describe('the tea house and the fortune stand', () => {
  it('tea and dango put hearts back for their price, not when hearts are full or the purse short', () => {
    const s = town(1);
    const p = s.players[0]!;
    standAt(s, 0, spotOf('tea').x);
    p.hp = 1;
    p.purse = TEA_PRICE + 1;
    let cues = pressUp(s);
    expect([p.hp, p.purse, p.note]).toEqual([MAX_HP, 1, LR_NOTE.tea]);
    expect(kinds(cues)).toContain('heal');
    cues = pressUp(s);
    expect([p.purse, p.note]).toEqual([1, LR_NOTE.full]);
    expect(kinds(cues)).toContain('nope');
    p.hp = 2;
    pressUp(s);
    expect([p.hp, p.purse]).toEqual([2, 1]);
    expect(noteText(p.note, p.noteN)).toBe(`NEED ${TEA_PRICE} MON`);
  });

  it('heals what the road took: hearts come into the town as they left the road, and go on from it', () => {
    const s = createLanternRoad(5, 0);
    run(s, 2, () => seats(2));
    const [p, q] = [s.players[0]!, s.players[1]!];
    p.hp = 1;
    const lv = levelOf(s);
    s.enemies = [];
    s.boss.stage = 'done';
    s.cam = lv.arenaCam;
    p.x = (lv.gateCol - 1) * LR_TILE * SUB;
    p.y = 7 * LR_TILE * SUB;
    for (let f = 0; f < 600 && s.phase !== 'clear'; f++) stepLanternRoad(s, seats(2, PAD_RIGHT));
    expect(s.phase).toBe('clear');
    // Knocked out as the road ends: back with all of them in the town.
    q.hp = 0;
    q.ko = 30;
    for (let f = 0; f < 3000 && s.stage !== TOWN_AT; f++) stepLanternRoad(s, seats(2, PAD_RIGHT));
    expect(s.stage).toBe(TOWN_AT);
    expect([p.hp, q.hp, q.ko]).toEqual([1, MAX_HP, 0]);
    s.intro = 0;
    standAt(s, 0, spotOf('tea').x);
    p.purse = TEA_PRICE;
    pressUp(s);
    expect([p.hp, p.purse]).toEqual([MAX_HP, 0]);
  });

  it('a fortune costs a mon, is drawn with the game\'s dice (two copies draw the same), and every kind turns up', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 64; seed++) {
      const draw = () => {
        const s = town(1, seed);
        const p = s.players[0]!;
        standAt(s, 0, spotOf('fortune').x);
        p.purse = 10;
        pressUp(s);
        return { note: p.note, words: noteText(p.note, p.noteN), purse: p.purse, score: p.score };
      };
      const a = draw();
      expect(draw()).toEqual(a);
      seen.add(a.note);
      if (a.note === LR_NOTE.great) expect(a.purse).toBe(10 - FORTUNE_PRICE + 5);
      else expect(a.purse).toBe(10 - FORTUNE_PRICE);
      // The slip says what it gave.
      if (a.note === LR_NOTE.great) expect(a.words).toBe('GREAT BLESSING! +5 MON');
      if (a.note === LR_NOTE.blessing) expect([a.score, a.words]).toEqual([500, 'BLESSING! +500']);
      if (a.note === LR_NOTE.small) expect([a.score, a.words]).toEqual([100, 'SMALL BLESSING +100']);
    }
    expect([...seen].sort((x, y) => x - y)).toEqual([LR_NOTE.great, LR_NOTE.blessing, LR_NOTE.small, LR_NOTE.curse]);
  });
});

describe('the Daruma Dash', () => {
  /** A town with player 0 in the race at the post. */
  function racing(n = 1): LrState {
    const s = town(n);
    standAt(s, 0, TOWN.course!.start);
    const cues = pressUp(s);
    expect(kinds(cues)).toContain('turn');
    return s;
  }

  it('UP at the post joins: the daruma turns its back and chants', () => {
    const s = racing();
    expect(s.town.racing).toBe(1);
    expect(s.town.watch).toBe(false);
    expect(s.town.darT).toBeGreaterThan(0);
    expect(s.players[0]!.note).toBe(LR_NOTE.dash);
    // Nobody racing: it stays turned away.
    const idle = town(1);
    run(idle, 600, () => only(0));
    expect(idle.town.watch).toBe(false);
  });

  it('turns round and back, and sends a racer it sees moving back to the post', () => {
    const s = racing();
    const p = s.players[0]!;
    const course = TOWN.course!;
    // Walk on while its back is turned, then keep walking as it turns.
    let turned = -1;
    const cues: LrCue[] = [];
    for (let f = 0; f < 400 && turned < 0; f++) {
      stepLanternRoad(s, only(PAD_RIGHT), cues);
      if (s.town.watch) turned = f;
    }
    expect(turned).toBeGreaterThan(0);
    expect((p.x + LR_PLAYER_W / 2) / SUB).toBeGreaterThan(course.start + 20);
    run(s, DARUMA_GRACE + 1, () => only(PAD_RIGHT), cues);
    expect(kinds(cues)).toContain('caught');
    expect(Math.abs((p.x + LR_PLAYER_W / 2) / SUB - course.start)).toBeLessThanOrEqual(LR_TILE);
    expect(p.note).toBe(LR_NOTE.caught);
    expect(s.town.racing).toBe(1); // still in it
  });

  it('lets a racer who stands still, or stops within the grace, stay where they are', () => {
    const s = racing();
    const p = s.players[0]!;
    run(s, 40, () => only(PAD_RIGHT));
    // It turns: they let go at once, and slow to a stop inside the grace.
    s.town.watch = false;
    s.town.darT = 1;
    run(s, 1, () => only(PAD_RIGHT));
    expect(s.town.watch).toBe(true);
    const x = p.x;
    run(s, DARUMA_WATCH - 2, () => only(0));
    expect(p.note).not.toBe(LR_NOTE.caught);
    expect(p.x).toBeGreaterThan(x);
    expect(p.vx).toBe(0);
  });

  it('pays a racer who reaches it, once a visit', () => {
    const s = racing();
    const p = s.players[0]!;
    p.purse = 2;
    const course = TOWN.course!;
    standAt(s, 0, course.end - 12);
    s.town.watch = false;
    s.town.darT = 100;
    const cues: LrCue[] = [];
    run(s, 4, () => only(PAD_RIGHT), cues);
    expect(kinds(cues)).toContain('win');
    expect(p.purse).toBe(2 + RACE_PRIZE);
    expect(p.score).toBe(500);
    expect([s.town.racing, s.town.won]).toEqual([0, 1]);
    expect(noteText(p.note, p.noteN)).toBe(`WINNER! +${RACE_PRIZE} MON`);
    standAt(s, 0, course.start);
    pressUp(s);
    expect([s.town.racing, p.note]).toEqual([0, LR_NOTE.wonAlready]);
  });

  it('sends a racer back who reaches it running, on the frame its grace runs out', () => {
    const s = racing();
    const p = s.players[0]!;
    const course = TOWN.course!;
    // Half a pixel short of a touch, running at it, as its grace runs out.
    standAt(s, 0, course.end - 11);
    p.x += 8;
    p.vx = 24;
    s.town.watch = true;
    s.town.darT = DARUMA_WATCH - DARUMA_GRACE + 1;
    const cues: LrCue[] = [];
    run(s, 1, () => only(PAD_RIGHT), cues);
    expect(kinds(cues)).toContain('caught');
    expect(kinds(cues)).not.toContain('win');
    expect([s.town.racing, s.town.won]).toEqual([1, 0]);
    expect(Math.abs((p.x + LR_PLAYER_W / 2) / SUB - course.start)).toBeLessThanOrEqual(LR_TILE);
  });

  it('counts a touch, not a jump over its head: the win comes once the racer is down beside it', () => {
    const s = racing();
    const p = s.players[0]!;
    const course = TOWN.course!;
    // Over its head, falling, its back turned.
    standAt(s, 0, course.end);
    p.y = STREET - LR_PLAYER_H - (DARUMA_H + 24) * SUB;
    p.ground = false;
    p.vy = 0;
    s.town.watch = false;
    s.town.darT = 200;
    let won = -1;
    const cues: LrCue[] = [];
    for (let f = 0; f < 60 && won < 0; f++) {
      stepLanternRoad(s, only(0), cues);
      if (s.town.won & 1) won = f;
    }
    expect(won).toBeGreaterThan(0);
    // Its feet below the daruma's head at the touch.
    expect(p.y + LR_PLAYER_H).toBeGreaterThan(STREET - DARUMA_H * SUB);
    expect(kinds(cues)).toContain('win');
  });

  it('doesn\'t count a racer who lands well past it: they have to come back and touch it', () => {
    const s = racing();
    const p = s.players[0]!;
    const course = TOWN.course!;
    s.town.watch = false;
    s.town.darT = 400;
    // Down on the far side of it, out of reach.
    standAt(s, 0, course.end + 24);
    run(s, 20, () => only(0));
    expect([s.town.won, s.town.racing]).toEqual([0, 1]);
    // Back to it: a win.
    for (let f = 0; f < 60 && !(s.town.won & 1); f++) stepLanternRoad(s, only(PAD_LEFT));
    expect(s.town.won).toBe(1);
    expect(Math.abs((p.x + LR_PLAYER_W / 2) / SUB - course.end)).toBeLessThanOrEqual(10);
  });

  it('lets the next player at a winner\'s seat race (and win) again', () => {
    const s = racing();
    const course = TOWN.course!;
    standAt(s, 0, course.end - 12);
    s.town.watch = false;
    s.town.darT = 100;
    run(s, 4, () => only(PAD_RIGHT));
    expect(s.town.won).toBe(1);
    // The winner steps away; someone else steps up at the seat.
    run(s, LR_AWAY_FRAMES + 2, () => [0, 0, 0, 0]);
    expect(s.players[0]!.on).toBe(false);
    run(s, 2, () => only(0));
    expect(s.players[0]!.on).toBe(true);
    expect([s.town.racing, s.town.won]).toEqual([0, 0]);
    standAt(s, 0, course.start);
    pressUp(s);
    expect([s.town.racing, s.players[0]!.note]).toEqual([1, LR_NOTE.dash]);
  });

  it('lets a racer go who walks back behind the post', () => {
    const s = racing();
    standAt(s, 0, TOWN.course!.start - 40);
    run(s, 2, () => only(0));
    expect(s.town.racing).toBe(0);
  });
});

describe('the far gate', () => {
  /** A town with player 0 at the gate and the others at the race's post. */
  function atGate(n: number): LrState {
    const s = town(n);
    const gateX = TOWN.gateCol * LR_TILE + LR_TILE / 2;
    for (let seat = 1; seat < n; seat++) standAt(s, seat, TOWN.course!.start + seat * 20);
    standAt(s, 0, gateX);
    return s;
  }

  it('the group goes on to the river a while after the first of them reaches it, gear, purses and hearts kept', () => {
    const s = atGate(2);
    const p = s.players[0]!;
    p.purse = 7;
    p.gear = LR_GEAR.sandals.bit;
    p.hp = 2;
    const cues: LrCue[] = [];
    run(s, 1, () => seats(2), cues);
    expect(s.town.leave).toBe(LEAVE_FRAMES);
    expect(kinds(cues)).toContain('gate');
    run(s, LEAVE_FRAMES - 1, () => seats(2));
    expect(s.stage).toBe(TOWN_AT);
    run(s, 1, () => seats(2));
    expect(s.stage).toBe(RIVER_AT);
    expect(s.intro).toBeGreaterThan(0);
    expect([p.purse, p.gear, p.hp]).toEqual([7, LR_GEAR.sandals.bit, 2]);
    expect(s.town.leave).toBe(-1);
  });

  it('at once, nearly, when everyone is there', () => {
    const s = atGate(2);
    run(s, 1, () => seats(2));
    standAt(s, 1, TOWN.gateCol * LR_TILE - 4);
    run(s, 61, () => seats(2));
    expect(s.stage).toBe(RIVER_AT);
  });
});

describe('a whole town', () => {
  it('four bots walk through it and on to the river', () => {
    const s = createLanternRoad(5, TOWN_AT);
    let f = 0;
    for (; f < 3000 && s.stage === TOWN_AT; f++) stepLanternRoad(s, [0, 1, 2, 3].map((seat) => (f > seat * 30 ? bot(s, seat, f) : 0)));
    expect(s.stage).toBe(RIVER_AT);
    // Bots never buy: the roof coins are in their purses.
    expect(s.players.reduce((n, p) => n + p.purse, 0)).toBeLessThanOrEqual(TOWN.map.join('').split('c').length - 1);
  });

  it('a save mid-town, in the race and after a purchase, carries on exactly', () => {
    const s = town(2, 9);
    s.players[1]!.purse = 20;
    standAt(s, 1, spotOf('gear', LR_GEAR.charm.bit).x);
    pressUp(s, 1);
    standAt(s, 0, TOWN.course!.start);
    pressUp(s, 0);
    const copy = restoreLanternRoad(JSON.parse(JSON.stringify(s)))!;
    expect(copy).not.toBeNull();
    const pads = (f: number) => [PAD_PRESENT | (f % 50 < 30 ? PAD_RIGHT : 0), PAD_PRESENT | (f % 70 === 0 ? PAD_UP : 0), 0, 0];
    run(s, 900, pads);
    run(copy, 900, pads);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(s));
  });

  it('a save with a purse, gear, a note or a town out of range is refused', () => {
    const s = town(1);
    const raw = JSON.parse(JSON.stringify(s));
    expect(restoreLanternRoad(raw)).not.toBeNull();
    const player = (patch: Record<string, unknown>) => ({ ...raw, players: raw.players.map((p: object, k: number) => (k === 0 ? { ...p, ...patch } : p)) });
    expect(restoreLanternRoad(player({ purse: PURSE_MAX + 1 }))).toBeNull();
    expect(restoreLanternRoad(player({ purse: -1 }))).toBeNull();
    expect(restoreLanternRoad(player({ gear: 64 }))).toBeNull();
    expect(restoreLanternRoad(player({ note: 99 }))).toBeNull();
    expect(restoreLanternRoad(player({ noteT: NOTE_FRAMES + 1 }))).toBeNull();
    expect(restoreLanternRoad({ ...raw, town: undefined })).toBeNull();
    expect(restoreLanternRoad({ ...raw, town: { ...raw.town, leave: LEAVE_FRAMES + 1 } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, town: { ...raw.town, racing: 16 } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, town: { ...raw.town, watch: 1 } })).toBeNull();
  });
});
