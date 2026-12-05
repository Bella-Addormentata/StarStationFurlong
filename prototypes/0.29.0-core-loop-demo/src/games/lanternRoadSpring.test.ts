/**
 * 🏮♨️ Lantern Road's Hot Spring Village, between the Bamboo Grove and the
 * Snow Pass: the hot spring that heals whoever sits in it, the goldfish tub,
 * the curio shop's rarer gear (the squirrel cape and the shuriken pouch, an
 * iron helmet again) doing what it says, and the far gate up to the pass.
 */
import { describe, expect, it } from 'vitest';
import {
  BATH_HEAL, FISH_BACK, FISH_COUNT, FISH_MON, GLIDE_FALL, GOLD_FISH_MON, LEAVE_FRAMES, LR_AWAY_FRAMES, LR_GEAR, LR_NOTE, LR_PLAYER_H,
  LR_PLAYER_W, LR_ROWS, LR_STAGES, LR_TILE, LR_VIEW_W, MAX_HP, PAD_A, PAD_B, PAD_PRESENT, PAD_RIGHT, PAD_UP, SCOOP_AHEAD,
  SCOOP_DIPS, SCOOP_PRICE, STAR_FRAMES, SUB, SWING_FRAMES, TUB_HALF, atTub, createLanternRoad, enemyBox, fishOf,
  isGliding, isSpring, levelOf, noteText, restoreLanternRoad, stepLanternRoad, type LrCue, type LrState,
} from './lanternRoad';
import { bot } from './lanternRoadBotKit';

const SPRING_AT = LR_STAGES.findIndex((lv) => lv.id === 'hot-spring');
const SPRING = LR_STAGES[SPRING_AT]!;
const STREET = (LR_ROWS - 2) * LR_TILE * SUB;

const run = (s: LrState, frames: number, pads: (f: number) => readonly number[], cues?: LrCue[]) => {
  for (let f = 0; f < frames; f++) stepLanternRoad(s, pads(f), cues);
};
const only = (pad: number) => [PAD_PRESENT | pad, 0, 0, 0];
const seats = (n: number, pad = 0) => [0, 1, 2, 3].map((seat) => (seat < n ? PAD_PRESENT | pad : 0));
const kinds = (cues: readonly LrCue[]) => cues.map((c) => c.kind);

/** The village past its card, `n` players in it, its roof coins taken away. */
function village(n = 1, seed = 1): LrState {
  const s = createLanternRoad(seed, SPRING_AT);
  s.items = [];
  run(s, 2, () => seats(n));
  s.intro = 0;
  return s;
}

/** A player standing with their middle at `x` (px) and their feet at
 *  `feet` (SUB; the street), the picture moved to show them. */
function standAt(s: LrState, seat: number, x: number, face: 1 | -1 = 1, feet = STREET): void {
  const lv = levelOf(s);
  const p = s.players[seat]!;
  p.x = x * SUB - LR_PLAYER_W / 2;
  p.y = feet - LR_PLAYER_H;
  p.vx = 0;
  p.vy = 0;
  p.ground = true;
  p.face = face;
  s.cam = Math.max(0, Math.min(lv.w - LR_VIEW_W, x - LR_VIEW_W / 2));
}

const spotOf = (kind: string, gear = 0) => SPRING.spots.find((sp) => sp.kind === kind && (gear === 0 || sp.gear === gear))!;
const TUB = spotOf('fish');

/** Press a button once (and let go), returning the cues of the press. */
function press(s: LrState, pad: number, seat = 0): LrCue[] {
  const cues: LrCue[] = [];
  const pads = [0, 1, 2, 3].map((k) => (s.players[k]!.on ? PAD_PRESENT : 0));
  stepLanternRoad(s, pads.map((p, k) => (k === seat ? p | pad : p)), cues);
  stepLanternRoad(s, pads, cues);
  return cues;
}

/** The hot spring's water: its first and last columns. */
function springCols(): [number, number] {
  const row = SPRING.map[LR_ROWS - 2]!;
  return [row.indexOf('Y'), row.lastIndexOf('Y')];
}

describe('Hot Spring Village', () => {
  it('sits between the grove and the pass, a town: no yokai, no boss, and stage numbers skip it', () => {
    expect(LR_STAGES.map((lv) => lv.id).slice(SPRING_AT - 1, SPRING_AT + 2)).toEqual(['grove', 'hot-spring', 'snow']);
    expect(LR_STAGES.map((lv) => lv.number).slice(SPRING_AT - 1, SPRING_AT + 2)).toEqual([3, 0, 4]);
    expect(SPRING.kind).toBe('town');
    expect(SPRING.boss).toBeNull();
    expect(SPRING.title).toBe('HOT SPRING VILLAGE');
    const s = village(1);
    expect(s.enemies).toEqual([]);
    run(s, 1200, () => only(PAD_RIGHT));
    expect(s.boss.stage).toBe('wait');
    expect(s.shots).toEqual([]);
  });

  it('has the curio shop\'s three stands (an iron helmet, the cape, the pouch), the goldfish tub and a hot spring', () => {
    expect(SPRING.spots.map((sp) => sp.kind)).toEqual(['gear', 'gear', 'gear', 'fish']);
    expect(SPRING.spots.filter((sp) => sp.kind === 'gear').map((sp) => sp.gear))
      .toEqual([LR_GEAR.helmet.bit, LR_GEAR.cape.bit, LR_GEAR.pouch.bit]);
    expect(SPRING.course).toBeNull();
    // The spring, a run of water a tile deep in the street; nowhere else.
    const [c0, c1] = springCols();
    expect(c1 - c0 + 1).toBeGreaterThanOrEqual(6);
    for (let col = c0; col <= c1; col++) expect(isSpring(SPRING, col, LR_ROWS - 2)).toBe(true);
    for (const lv of LR_STAGES) {
      if (lv === SPRING) continue;
      for (let col = 0; col < lv.cols; col++) expect(isSpring(lv, col, LR_ROWS - 2)).toBe(false);
    }
  });
});

describe('the curio shop', () => {
  it('sells the squirrel cape and the shuriken pouch (and an iron helmet again) for their price', () => {
    for (const id of ['helmet', 'cape', 'pouch'] as const) {
      const s = village(1);
      const p = s.players[0]!;
      const { bit, price, name } = LR_GEAR[id];
      standAt(s, 0, spotOf('gear', bit).x + 4);
      p.purse = price + 2;
      const cues = press(s, PAD_UP);
      expect(p.gear, id).toBe(bit);
      expect(p.purse).toBe(2);
      expect(kinds(cues)).toContain('buy');
      expect(noteText(p.note, p.noteN)).toBe(`${name}!`);
    }
    // The rarer gear costs more than anything at the Outfitter.
    expect(LR_GEAR.cape.price).toBeGreaterThan(LR_GEAR.staff.price);
    expect(LR_GEAR.pouch.price).toBeGreaterThan(LR_GEAR.cape.price);
  });
});

describe('the hot spring', () => {
  it('puts a heart back every second for whoever sits in it, up to full; none on the street', () => {
    const s = village(2);
    s.frame = 0;
    const [c0, c1] = springCols();
    // One steps down into the water, one stays on the street.
    standAt(s, 0, ((c0 + c1 + 1) / 2) * LR_TILE, 1, STREET + LR_TILE * SUB);
    standAt(s, 1, (c0 - 4) * LR_TILE, 1);
    s.players[0]!.hp = 1;
    s.players[1]!.hp = 1;
    const cues: LrCue[] = [];
    run(s, BATH_HEAL, () => seats(2), cues);
    expect(s.players[0]!.hp).toBe(2);
    expect(noteText(s.players[0]!.note, s.players[0]!.noteN)).toBe('AAH... A HOT SPRING');
    expect(kinds(cues).filter((k) => k === 'heal')).toHaveLength(1);
    run(s, BATH_HEAL * 3, () => seats(2));
    expect(s.players[0]!.hp).toBe(MAX_HP);
    expect(s.players[1]!.hp).toBe(1);
  });

  it('is walked into from the street and climbed out of', () => {
    const s = village(1);
    const [c0, c1] = springCols();
    const p = s.players[0]!;
    standAt(s, 0, (c0 - 2) * LR_TILE);
    run(s, 40, () => only(PAD_RIGHT));
    // Down in it, a tile under the street.
    expect(p.y + LR_PLAYER_H).toBe(STREET + LR_TILE * SUB);
    // Out the far side with a hop.
    let f = 0;
    for (; f < 300 && p.x < (c1 + 3) * LR_TILE * SUB; f++) stepLanternRoad(s, only(PAD_RIGHT | (f % 30 < 15 ? PAD_A : 0)));
    expect(p.x).toBeGreaterThan((c1 + 1) * LR_TILE * SUB);
    run(s, 30, () => only(PAD_RIGHT));
    expect(p.ground).toBe(true);
    expect(p.y + LR_PLAYER_H).toBe(STREET);
  });
});

describe('the goldfish tub', () => {
  /** A player at the tub's middle with a purse. */
  function atTheTub(purse = 5): LrState {
    const s = village(1);
    standAt(s, 0, TUB.x);
    s.players[0]!.purse = purse;
    return s;
  }
  /** Only these fish in the tub (the others swimming back in later). */
  const keep = (s: LrState, ...fish: number[]) => {
    for (let i = 0; i < FISH_COUNT; i++) s.town.fish[i] = fish.includes(i) ? 0 : FISH_BACK;
  };
  /** Turn and step so that the scoop, dipped next frame, goes in on fish `i`. */
  function over(s: LrState, i: number): void {
    s.frame += 1;
    const f = fishOf(s).find((fi) => fi.i === i)!;
    s.frame -= 1;
    const face = f.x < TUB.x ? -1 : 1;
    standAt(s, 0, f.x - face * SCOOP_AHEAD, face);
    expect(atTub(SPRING, s.players[0]!)).not.toBeNull();
  }

  it('sells a paper scoop for a mon; one at a time', () => {
    const s = atTheTub();
    const p = s.players[0]!;
    const cues = press(s, PAD_UP);
    expect(p.scoop).toBe(SCOOP_DIPS);
    expect(p.purse).toBe(5 - SCOOP_PRICE);
    expect(kinds(cues)).toContain('buy');
    expect(noteText(p.note, p.noteN)).toBe('A PAPER SCOOP! B TO DIP');
    const again = press(s, PAD_UP);
    expect(p.purse).toBe(5 - SCOOP_PRICE);
    expect(p.note).toBe(LR_NOTE.yours);
    expect(kinds(again)).toContain('nope');
    // None without the mon.
    const broke = atTheTub(0);
    press(broke, PAD_UP);
    expect(broke.players[0]!.scoop).toBe(0);
    expect(broke.players[0]!.note).toBe(LR_NOTE.need);
  });

  it('a dip right over a fish catches it, for a mon; it swims back in a while later', () => {
    const s = atTheTub();
    const p = s.players[0]!;
    press(s, PAD_UP);
    keep(s, 2);
    over(s, 2);
    const score = p.score;
    const cues = press(s, PAD_B);
    expect(kinds(cues)).toContain('dip');
    expect(kinds(cues)).toContain('coin');
    expect(p.scoop).toBe(SCOOP_DIPS - 1);
    expect(p.purse).toBe(5 - SCOOP_PRICE + FISH_MON);
    expect(p.score).toBe(score + FISH_MON * 100);
    expect(noteText(p.note, p.noteN)).toBe(`GOT ONE! +${FISH_MON} MON`);
    expect(fishOf(s).map((f) => f.i)).toEqual([]);
    // No staff came out for it.
    expect(p.swing).toBe(0);
    run(s, FISH_BACK, () => only(0));
    expect(fishOf(s).map((f) => f.i)).toContain(2);
  });

  it('a dip with no fish under it wears the paper; the last one tears it, and then B is the staff again', () => {
    const s = atTheTub();
    const p = s.players[0]!;
    press(s, PAD_UP);
    keep(s);
    press(s, PAD_B);
    expect(noteText(p.note, p.noteN)).toBe('MISSED! 2 DIPS LEFT');
    run(s, 10, () => only(0));
    press(s, PAD_B);
    expect(noteText(p.note, p.noteN)).toBe('MISSED! 1 DIP LEFT');
    run(s, 10, () => only(0));
    press(s, PAD_B);
    expect(p.scoop).toBe(0);
    expect(noteText(p.note, p.noteN)).toBe('THE PAPER TORE');
    run(s, 10, () => only(0));
    press(s, PAD_B);
    expect(p.swing).toBe(SWING_FRAMES - 1);
  });

  it('the golden one is worth more, but it tears the paper', () => {
    const s = atTheTub();
    const p = s.players[0]!;
    press(s, PAD_UP);
    keep(s, 0);
    over(s, 0);
    const cues = press(s, PAD_B);
    expect(kinds(cues)).toContain('bonus');
    expect(p.purse).toBe(5 - SCOOP_PRICE + GOLD_FISH_MON);
    expect(p.scoop).toBe(0);
    expect(noteText(p.note, p.noteN)).toBe(`GOT ONE! +${GOLD_FISH_MON} MON`);
  });

  it('only from in front of the tub: away from it, B with a scoop is the staff', () => {
    const s = atTheTub();
    const p = s.players[0]!;
    press(s, PAD_UP);
    standAt(s, 0, TUB.x + TUB_HALF + 12);
    expect(atTub(SPRING, p)).toBeNull();
    press(s, PAD_B);
    expect(p.scoop).toBe(SCOOP_DIPS);
    expect(p.swing).toBe(SWING_FRAMES - 1);
  });

  it('a scoop stays in the village: none on the road on', () => {
    const s = atTheTub();
    press(s, PAD_UP);
    expect(s.players[0]!.scoop).toBe(SCOOP_DIPS);
    // Off to the pass.
    standAt(s, 0, SPRING.gateCol * LR_TILE + 8);
    run(s, LEAVE_FRAMES + 2, () => only(0));
    expect(levelOf(s).id).toBe('snow');
    expect(s.players[0]!.scoop).toBe(0);
  });
});

describe('the squirrel cape', () => {
  /** A player high over the road, falling, A held or not. */
  function falling(cape: boolean, holdA: boolean): number[] {
    const s = createLanternRoad(1, 0);
    run(s, 2, () => only(0));
    s.enemies = [];
    const p = s.players[0]!;
    if (cape) p.gear = LR_GEAR.cape.bit;
    standAt(s, 0, 200);
    p.y = 20 * SUB;
    p.ground = false;
    const ys: number[] = [];
    for (let f = 0; f < 40; f++) {
      stepLanternRoad(s, only(holdA ? PAD_A : 0));
      ys.push(p.y);
      if (f > 10 && cape && holdA) expect(isGliding(p)).toBe(true);
    }
    return ys;
  }

  it('A held on the way down is a glide: no faster than a slow drift', () => {
    const glide = falling(true, true);
    for (let i = 1; i < glide.length; i++) expect(glide[i]! - glide[i - 1]!).toBeLessThanOrEqual(GLIDE_FALL);
    // Without it, or letting go of A, they drop like a stone.
    const drop = falling(true, false);
    expect(falling(false, true)).toEqual(drop);
    expect(drop[20]! - drop[0]!).toBeGreaterThan(3 * (glide[20]! - glide[0]!));
  });

  it('carries them across a gap they couldn\'t jump: from the roof of the inn, further than a plain jump', () => {
    // From high up, a glide goes a long way before it lands.
    const reach = (cape: boolean) => {
      const s = createLanternRoad(1, 0);
      run(s, 2, () => only(0));
      s.enemies = [];
      const p = s.players[0]!;
      if (cape) p.gear = LR_GEAR.cape.bit;
      standAt(s, 0, 100);
      p.y = 30 * SUB;
      p.ground = false;
      const from = p.x;
      for (let f = 0; f < 400 && !p.ground; f++) stepLanternRoad(s, only(PAD_A | PAD_RIGHT));
      return p.x - from;
    };
    expect(reach(true)).toBeGreaterThan(reach(false) * 2);
  });
});

describe('the shuriken pouch', () => {
  /** The road with one oni ahead of a player wearing the pouch. */
  function road(): LrState {
    const s = createLanternRoad(1, 0);
    run(s, 2, () => only(0));
    s.intro = 0;
    const oni = s.enemies.find((e) => e.kind === 'oni')!;
    s.enemies = [oni];
    standAt(s, 0, 150, 1);
    oni.x = 230 * SUB;
    oni.y = STREET - enemyBox('oni').h;
    oni.vx = 0;
    s.players[0]!.gear = LR_GEAR.pouch.bit;
    s.players[0]!.hurt = 0;
    return s;
  }

  it('UP with B throws a star level from the hand; it beats the first yokai it meets', () => {
    const s = road();
    const p = s.players[0]!;
    const oni = s.enemies[0]!;
    const hp = oni.hp;
    const cues = press(s, PAD_UP | PAD_B);
    expect(kinds(cues)).toContain('star');
    expect(p.swing).toBe(0);
    expect(s.stars).toHaveLength(1);
    expect(s.stars[0]!.seat).toBe(0);
    expect(s.stars[0]!.vx).toBeGreaterThan(0);
    let f = 0;
    for (; f < STAR_FRAMES && s.stars.length > 0; f++) stepLanternRoad(s, only(0));
    expect(s.stars).toEqual([]);
    expect(oni.hp).toBe(hp - 1);
  });

  it('one star in the air a player: UP with B while it flies, or without the pouch, is the staff', () => {
    const s = road();
    const p = s.players[0]!;
    s.enemies = [];
    press(s, PAD_UP | PAD_B);
    expect(s.stars).toHaveLength(1);
    run(s, 8, () => only(0));
    press(s, PAD_UP | PAD_B);
    expect(s.stars).toHaveLength(1);
    expect(p.swing).toBe(SWING_FRAMES - 1);
    const plain = road();
    plain.players[0]!.gear = 0;
    press(plain, PAD_UP | PAD_B);
    expect(plain.stars).toEqual([]);
    expect(plain.players[0]!.swing).toBe(SWING_FRAMES - 1);
  });

  it('a player who steps away takes their star with them: it never lands for whoever takes the seat next', () => {
    const s = road();
    const p = s.players[0]!;
    const oni = s.enemies[0]!;
    s.enemies = [];
    // Player 2 keeps the game going.
    run(s, 2, () => [PAD_PRESENT, PAD_PRESENT, 0, 0]);
    press(s, PAD_UP | PAD_B);
    expect(s.stars).toHaveLength(1);
    let at = 0;
    for (let f = 0; f < LR_AWAY_FRAMES + 5 && p.on; f++) {
      at = s.stars[0]?.x ?? 0;
      stepLanternRoad(s, [0, PAD_PRESENT, 0, 0]);
    }
    expect(p.on).toBe(false);
    // Still flying as they went, and gone with them.
    expect(at).toBeGreaterThan(0);
    expect(s.stars).toEqual([]);
    // Someone new sits down, a yokai right where the star was going: untouched.
    oni.x = at + 8 * SUB;
    s.enemies = [oni];
    const hp = oni.hp;
    run(s, 10, () => [PAD_PRESENT, PAD_PRESENT, 0, 0]);
    expect(oni.hp).toBe(hp);
    expect(p.score).toBe(0);
  });

  it('a star that meets nothing flies off the picture and is gone', () => {
    const s = road();
    s.enemies = [];
    press(s, PAD_UP | PAD_B);
    run(s, STAR_FRAMES, () => only(0));
    expect(s.stars).toEqual([]);
  });
});

describe('the far gate', () => {
  it('the group goes on up to the Snow Pass a while after the first reaches it, gear, purses and hearts kept', () => {
    const s = village(2);
    const p = s.players[0]!;
    p.gear = LR_GEAR.cape.bit | LR_GEAR.pouch.bit;
    p.purse = 7;
    s.players[1]!.hp = 2;
    standAt(s, 0, SPRING.gateCol * LR_TILE + 8);
    standAt(s, 1, SPRING.gateCol * LR_TILE - 200);
    run(s, 2, () => seats(2));
    expect(s.town.leave).toBeGreaterThan(0);
    run(s, LEAVE_FRAMES, () => seats(2));
    expect(levelOf(s).id).toBe('snow');
    expect(p.gear).toBe(LR_GEAR.cape.bit | LR_GEAR.pouch.bit);
    expect(p.purse).toBe(7);
    expect(s.players[1]!.hp).toBe(2);
  });
});

describe('a whole village', () => {
  it('four bots walk through it and on up to the pass', () => {
    const s = createLanternRoad(2, SPRING_AT);
    let f = 0;
    for (; f < 60 * 60 && s.stage === SPRING_AT; f++) stepLanternRoad(s, [0, 1, 2, 3].map((seat) => bot(s, seat, f)));
    expect(levelOf(s).id).toBe('snow');
  });

  it('a save with a scoop, a fish out and a star in the air carries on exactly; one out of range is refused', () => {
    const s = village(2, 5);
    standAt(s, 0, TUB.x);
    s.players[0]!.purse = 4;
    press(s, PAD_UP);
    press(s, PAD_B);
    s.town.fish[3] = 120;
    s.players[1]!.gear = LR_GEAR.pouch.bit;
    standAt(s, 1, TUB.x - 60, -1);
    stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT | PAD_UP | PAD_B, 0, 0]);
    expect(s.stars).toHaveLength(1);
    const raw = JSON.parse(JSON.stringify(s));
    // (A restored state is the object it was given: run on a copy, so the
    // refusals below patch the save as it was.)
    const b = restoreLanternRoad(JSON.parse(JSON.stringify(raw)))!;
    expect(b).not.toBeNull();
    for (let f = 0; f < 600; f++) {
      const pads = [0, 1, 2, 3].map((seat) => (seat < 2 ? PAD_PRESENT | (f % 7 === 0 ? PAD_B : 0) | (f > 300 ? PAD_RIGHT : 0) : 0));
      stepLanternRoad(s, pads);
      stepLanternRoad(b, pads);
    }
    expect(JSON.stringify(b)).toBe(JSON.stringify(s));
    const player = (patch: Record<string, unknown>) => ({ ...raw, players: raw.players.map((p: object, k: number) => (k === 0 ? { ...p, ...patch } : p)) });
    expect(restoreLanternRoad(player({ scoop: SCOOP_DIPS + 1 }))).toBeNull();
    expect(restoreLanternRoad({ ...raw, town: { ...raw.town, fish: [0, 0, 0, 0] } })).toBeNull();
    expect(restoreLanternRoad({ ...raw, town: { ...raw.town, fish: [0, 0, 0, 0, FISH_BACK + 1] } })).toBeNull();
    const star = raw.stars[0];
    expect(star.t).toBeLessThanOrEqual(STAR_FRAMES);
    expect(restoreLanternRoad({ ...raw, stars: [{ ...star, t: STAR_FRAMES }] })).not.toBeNull();
    expect(restoreLanternRoad({ ...raw, stars: [{ ...star, seat: 4 }] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, stars: [{ ...star, vx: 5 }] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, stars: [{ ...star, t: STAR_FRAMES + 1 }] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, stars: [star, star, star, star, star] })).toBeNull();
    // On foot it's one star a seat: two of one seat's is refused, one of
    // each seat's isn't.
    expect(restoreLanternRoad({ ...raw, stars: [star, star] })).toBeNull();
    expect(restoreLanternRoad({ ...raw, stars: [0, 1, 2, 3].map((seat) => ({ ...star, seat })) })).not.toBeNull();
  });
});
