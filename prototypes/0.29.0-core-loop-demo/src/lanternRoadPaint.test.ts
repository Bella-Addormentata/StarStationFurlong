/**
 * 🏮 Lantern Road's painter, the parts that are arithmetic rather than
 * pixels: where the seat tags and notes of players standing together go.
 */
import { describe, expect, it } from 'vitest';
import {
  LR_NOTE, LR_PLAYER_W, NOTE_FRAMES, PAD_PRESENT, SUB, TAG_FRAMES, createLanternRoad, stepLanternRoad,
} from './games/lanternRoad';
import { noteLifts, tagLifts } from './lanternRoadPaint';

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
