/**
 * 🏮 Lantern Road's painter, the parts that are arithmetic rather than
 * pixels: where the seat tags and notes of players standing together go,
 * and what lights the dark in the Bamboo Grove.
 */
import { describe, expect, it } from 'vitest';
import {
  CLOUD_PERIOD, LR_NOTE, LR_PLAYER_W, LR_STAGES, LR_VIEW_W, NOTE_FRAMES, PAD_PRESENT, SUB, TAG_FRAMES, ZAP_CHARGE, ZAP_FRAMES,
  cloudBolt, createLanternRoad, levelOf, stepLanternRoad, thunderBeam,
} from './games/lanternRoad';
import {
  LAMP_LIGHT, PLAYER_LIGHT, SPIRIT_LIGHT, darknessOf, lightsOf, noteLifts, paintLanternRoad, spiritRise, tagLifts,
} from './lanternRoadPaint';

/** Four players just joined, standing where `xs` says (game pixels). */
function standing(xs: readonly number[]) {
  const s = createLanternRoad(1);
  stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT, PAD_PRESENT, PAD_PRESENT]);
  s.players.forEach((p, seat) => {
    p.x = xs[seat]! * SUB;
    p.y = 100 * SUB;
    p.tag = TAG_FRAMES;
  });
  return s;
}

describe('seat tags', () => {
  it('stay put for players standing apart', () => {
    expect(tagLifts(standing([40, 80, 120, 160]))).toEqual([0, 0, 0, 0]);
  });

  it('stack for players standing in one spot, in seat order', () => {
    const lifts = tagLifts(standing([100, 100, 104, 300]));
    expect(lifts[0]).toBe(0);
    expect(lifts[1]).toBeGreaterThan(0);
    expect(lifts[2]).toBeGreaterThan(lifts[1]!);
    expect(lifts[3]).toBe(0);
  });

  it('stack by where the tags are printed, one that has risen included', () => {
    // A tag rises 4 pixels over its first frames: a player standing a tag's
    // height lower, whose tag has risen, prints it right over a new one.
    const s = standing([100, 100, 300, 400]);
    s.players[1]!.y = 109 * SUB;
    s.players[1]!.tag = TAG_FRAMES - 16;
    expect(tagLifts(s)[1]).toBeGreaterThan(0);
    // And one that hasn't risen yet still clears it.
    s.players[1]!.tag = TAG_FRAMES;
    expect(tagLifts(s)[1]).toBe(0);
  });

  it('only count tags that are showing', () => {
    const s = standing([100, 100 + LR_PLAYER_W / SUB / 2, 100, 100]);
    s.players[0]!.tag = 0;
    s.players[2]!.on = false;
    s.players[3]!.ko = 60;
    expect(tagLifts(s)).toEqual([0, 0, 0, 0]);
  });
});

describe('notes over players', () => {
  /** Players standing where `xs` says, tags gone, each with a fresh note. */
  function noted(xs: readonly number[], notes: readonly number[]) {
    const s = standing(xs);
    s.players.forEach((p, seat) => {
      p.tag = 0;
      p.note = notes[seat]!;
      p.noteN = 5;
      p.noteT = NOTE_FRAMES;
    });
    return s;
  }

  it('stay put for players standing apart', () => {
    const s = noted([20, 140, 260, 380], [LR_NOTE.tea, LR_NOTE.need, LR_NOTE.bought, LR_NOTE.curse]);
    expect(noteLifts(s, 0)).toEqual([0, 0, 0, 0]);
  });

  it('stack for players standing together, in seat order', () => {
    const s = noted([100, 112, 300, 450], [LR_NOTE.need, LR_NOTE.yours, LR_NOTE.tea, 0]);
    const lifts = noteLifts(s, 0);
    expect(lifts[0]).toBe(0);
    expect(lifts[1]).toBeGreaterThan(0);
    expect(lifts[2]).toBe(0);
    expect(lifts[3]).toBe(0);
  });

  it('print the same words in the same spot once', () => {
    // Racers starting together all hear the same call.
    const s = noted([100, 104, 110, 300], [LR_NOTE.dash, LR_NOTE.dash, LR_NOTE.dash, LR_NOTE.dash]);
    expect(noteLifts(s, 0)).toEqual([0, -1, -1, 0]);
  });

  it('stack by where they print at the screen edge, and only while showing', () => {
    // Two notes pushed in from the right edge land on each other.
    const s = noted([470, 500, 100, 100], [LR_NOTE.tea, LR_NOTE.full, 0, 0]);
    expect(noteLifts(s, 0)[1]).toBeGreaterThan(0);
    s.players[0]!.noteT = 0;
    expect(noteLifts(s, 0)[1]).toBe(0);
  });
});

describe('the dark in the Bamboo Grove', () => {
  const GROVE_AT = LR_STAGES.findIndex((lv) => lv.id === 'grove');

  it('is only in the grove, deep under the bamboo and less so in the moonlit clearing', () => {
    for (let i = 0; i < LR_STAGES.length; i++) {
      if (i !== GROVE_AT) expect(darknessOf(createLanternRoad(1, i))).toBe(0);
    }
    const s = createLanternRoad(1, GROVE_AT);
    const deep = darknessOf(s);
    expect(deep).toBeGreaterThan(0.8);
    s.cam = levelOf(s).arenaCam;
    expect(darknessOf(s)).toBeLessThan(deep - 0.3);
    expect(darknessOf(s)).toBeGreaterThan(0.4);
  });

  it('is lit by each player\'s lantern, the stone lanterns once lit, the wisps and the shock waves', () => {
    const s = createLanternRoad(1, GROVE_AT);
    stepLanternRoad(s, [PAD_PRESENT, PAD_PRESENT, 0, 0]);
    const lv = levelOf(s);
    s.enemies = s.enemies.filter((e) => e.kind === 'wisp').slice(0, 1);
    s.enemies[0]!.x = 300 * SUB;
    s.lit = 0;
    const at = (cam: number) => lightsOf(s, cam);
    const players = at(0).filter((l) => l.r === PLAYER_LIGHT);
    expect(players).toHaveLength(2);
    expect(Math.abs(players[0]!.x - (s.players[0]!.x / SUB + LR_PLAYER_W / SUB / 2))).toBeLessThanOrEqual(1);
    // An unlit stone lantern gives no light; a lit one does, where it stands.
    expect(at(0).filter((l) => l.r === LAMP_LIGHT)).toHaveLength(0);
    s.lit = 1;
    const lamp = at(0).find((l) => l.r === LAMP_LIGHT)!;
    expect(lamp.x).toBe(lv.lamps[0]);
    // The wisp glows dimly; a knocked-out player's spirit too.
    expect(at(0).some((l) => l.r > 0 && l.r < 30 && Math.abs(l.x - 305) < 4)).toBe(true);
    s.players[1]!.ko = 60;
    expect(at(0).filter((l) => l.r === PLAYER_LIGHT)).toHaveLength(1);
    // A wave rolling along the ground shows itself.
    s.shots = [{ kind: 'wave', x: 200 * SUB, y: 150 * SUB, vx: 40, vy: 0, t: 30 }];
    expect(at(0).some((l) => Math.abs(l.x - 207) <= 1 && l.r > 0)).toBe(true);
    // Lights off the picture are left out; the picture's moved, so are they.
    expect(at(LR_VIEW_W * 3).filter((l) => l.r === PLAYER_LIGHT)).toHaveLength(0);
  });

  it('keeps a knocked-out player\'s light on their spirit as it floats up', () => {
    const s = createLanternRoad(1, GROVE_AT);
    stepLanternRoad(s, [PAD_PRESENT, 0, 0, 0]);
    s.enemies = [];
    const p = s.players[0]!;
    const lantern = lightsOf(s, 0).find((l) => l.r === PLAYER_LIGHT)!;
    const spirit = (ko: number) => {
      p.ko = ko;
      return lightsOf(s, 0).find((l) => l.r === SPIRIT_LIGHT)!;
    };
    // Just knocked out, the spirit is where they fell; it floats 30 px up
    // over the next 90 frames and stays there, its light going with it.
    expect(spirit(180).y).toBe(lantern.y);
    expect(spirit(150).y).toBe(lantern.y - 10);
    expect(spirit(90).y).toBe(lantern.y - 30);
    expect(spirit(1).y).toBe(lantern.y - 30);
    expect(spiritRise(90)).toBe(30);
    expect(spirit(60).x).toBe(lantern.x);
  });
});

describe('a save from a peer', () => {
  const KITES_AT = LR_STAGES.findIndex((lv) => lv.id === 'kites');

  /** A stand-in canvas (and document to make them) that draws nothing
   *  and counts what it's asked to do. */
  function countingCanvas() {
    const seen = { calls: 0 };
    const stub: unknown = new Proxy(function () {}, {
      get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : stub),
      apply: () => {
        seen.calls++;
        return stub;
      },
      set: () => true,
    });
    return { ctx: stub as CanvasRenderingContext2D, seen };
  }

  it('paints in a frame\'s work whatever it says: a bolt from far above the sky, the beam from far off', () => {
    const { ctx, seen } = countingCanvas();
    const g = globalThis as { document?: unknown };
    const was = g.document;
    g.document = { createElement: () => ctx };
    try {
      const s = createLanternRoad(1, KITES_AT);
      stepLanternRoad(s, [PAD_PRESENT, 0, 0, 0]);
      paintLanternRoad(ctx, s);
      const usual = seen.calls;
      // A thundercloud in the picture, striking, its top far above the sky.
      const cloud = { ...createLanternRoad(1, KITES_AT).enemies.find((e) => e.kind === 'cloud')! };
      cloud.x = (s.cam + 200) * SUB;
      cloud.y = -0x7fffffff;
      cloud.homeY = cloud.y;
      cloud.t = CLOUD_PERIOD - 1;
      expect(cloudBolt(cloud)).not.toBeNull();
      s.enemies.push(cloud);
      // The Thunder Drummer firing its beam from far off to the right.
      Object.assign(s.boss, { kind: 'thunder', stage: 'fight', move: 'zap', t: ZAP_FRAMES - ZAP_CHARGE, x: 0x7fffffff });
      expect(thunderBeam(s)!.w / SUB).toBeGreaterThan(1e8);
      seen.calls = 0;
      paintLanternRoad(ctx, s);
      expect(seen.calls).toBeLessThan(usual * 2);
    } finally {
      g.document = was;
    }
  });
});
