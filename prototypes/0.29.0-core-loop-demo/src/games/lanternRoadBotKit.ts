/**
 * 🏮🤖 Bots that play Lantern Road, for its tests (games/lanternRoad.test.ts)
 * and the cabinet's: simple players that read the state and press the pad,
 * good enough to get through every stage alone or four together. Not part
 * of the game.
 */

import {
  BEAM_H, BOLT_W, LR_PLAYER_H, LR_PLAYER_W, LR_ROWS, LR_TILE, LR_VIEW_W, PAD_A, PAD_B, PAD_DOWN, PAD_LEFT, PAD_PRESENT,
  PAD_RIGHT, PAD_UP, SKY_LOW, SKY_TOP, SUB, bossBox, cloudPhase, enemyBox, isLedge, isSolid, isUp, kettleBox, kettlesOf,
  levelOf, raftsOf, shotBox, thunderMouth, type LrPlayer, type LrState,
} from './lanternRoad';

/** A simple player: run right, jump at walls and gaps, swing often. At the
 *  shrine: go to the Great Lantern, face it, swing, and jump its waves. On
 *  the river: riverBot. In the grove's clearing: tanukiBot. In the sky:
 *  kiteBot. */
export function bot(s: LrState, seat: number, f: number): number {
  const lv = levelOf(s);
  if (lv.flight) return kiteBot(s, seat, f);
  if (lv.rafts.length > 0) return riverBot(s, seat, f);
  const p = s.players[seat]!;
  let pad = PAD_PRESENT | PAD_RIGHT;
  if (f % 20 === seat * 5) pad |= PAD_B;
  if (!isUp(p)) return pad;
  const b = s.boss;
  if (b.stage === 'fight' && b.kind === 'tanuki') return tanukiBot(s, seat, f);
  if (b.stage === 'fight') {
    const mid = p.x + LR_PLAYER_W / 2;
    const bossMid = b.x + bossBox().w / 2;
    const gap = bossMid - mid;
    pad = PAD_PRESENT | (f % 16 === seat * 4 ? PAD_B : 0);
    // Close in, but a body's width short, and face it.
    if (Math.abs(gap) > (bossBox().w / 2 + 6 * SUB)) pad |= gap > 0 ? PAD_RIGHT : PAD_LEFT;
    else if (p.face !== (gap > 0 ? 1 : -1)) pad |= gap > 0 ? PAD_RIGHT : PAD_LEFT;
    const wave = s.shots.some((sh) => sh.kind === 'wave' && Math.abs(sh.x - p.x) < 40 * SUB
      && (sh.vx > 0) === (sh.x < p.x));
    if (p.ground && wave && !(p.pad & PAD_A)) pad |= PAD_A;
    else if (!p.ground && p.vy < 0) pad |= PAD_A;
    return pad;
  }
  const col = Math.floor((p.x + LR_PLAYER_W) / (LR_TILE * SUB));
  const feetRow = Math.floor((p.y + LR_PLAYER_H) / (LR_TILE * SUB));
  const wall = isSolid(lv, col + 1, feetRow - 1) || isSolid(lv, col + 1, feetRow - 2);
  const gap = !isSolid(lv, col + 1, feetRow) && !isLedge(lv, col + 1, feetRow) && !isSolid(lv, col + 2, feetRow + 1);
  // Hold A through the jump; let go to land and press again.
  if (p.ground && (wall || gap) && !(p.pad & PAD_A)) pad |= PAD_A;
  else if (!p.ground && p.vy < 0) pad |= PAD_A;
  return pad;
}

/** Walk toward `x` (SUB), stopping within `near`; face `faceX` once there. */
function walkTo(p: LrPlayer, x: number, near: number, faceX = x): number {
  const mid = p.x + LR_PLAYER_W / 2;
  if (Math.abs(x - mid) > near) return x > mid ? PAD_RIGHT : PAD_LEFT;
  const want = faceX > mid ? 1 : -1;
  return p.face !== want ? (want > 0 ? PAD_RIGHT : PAD_LEFT) : 0;
}

/** On the river: keep to the deck at a spot of its own, turn on any kappa
 *  that comes aboard, swing often, and jump what rolls along the deck. At
 *  the pool: stay clear of the River Lord while it lurks or leaps, beat it
 *  while it spouts or lies on the deck, then step off onto the landing and
 *  walk to the gate. */
function riverBot(s: LrState, seat: number, f: number): number {
  const p = s.players[seat]!;
  let pad = PAD_PRESENT;
  if (!isUp(p)) return pad;
  const deck = raftsOf(s)[0]!;
  const mid = p.x + LR_PLAYER_W / 2;
  const lo = deck.x + 10 * SUB;
  const hi = deck.x + deck.w - 10 * SUB;
  const clampX = (x: number) => Math.max(lo, Math.min(hi, x));
  const b = s.boss;
  const jumpIf = (danger: boolean) => {
    if (p.ground && danger && !(p.pad & PAD_A)) pad |= PAD_A;
    else if (!p.ground && p.vy < 0) pad |= PAD_A;
  };
  const rolling = s.shots.some((sh) => (sh.kind === 'wave' || sh.kind === 'bubble')
    && Math.abs(sh.x + shotBox(sh.kind).w / 2 - mid) < 44 * SUB && (sh.vx > 0) === (sh.x < p.x));
  if (b.stage === 'done') {
    // Off the bow and along the landing to the gate.
    return pad | PAD_RIGHT | (f % 20 === 0 ? PAD_B : 0);
  }
  if (b.stage === 'fight') {
    const cx = b.x + bossBox('catfish').w / 2;
    if (b.move === 'dazed' || b.move === 'spout' || b.move === 'slip') {
      // In close, a body's width off, facing it, swinging.
      const side = mid < cx ? -1 : 1;
      pad |= walkTo(p, clampX(cx + side * (bossBox('catfish').w / 2 + 2 * SUB)), 6 * SUB, cx);
      if (f % 12 === seat * 3) pad |= PAD_B;
    } else {
      // Out of the way of where it will come up: the end of the deck away from it.
      const spot = cx > deck.x + deck.w / 2 ? lo + seat * 12 * SUB : hi - seat * 12 * SUB;
      pad |= walkTo(p, spot, 8 * SUB);
    }
    jumpIf(rolling);
    return pad;
  }
  // Riding: a kappa on board is the first thing; else a spot of our own.
  let target = clampX(deck.x + deck.w / 2 + (seat - 1.5) * 40 * SUB);
  let faceX = target + SUB * 32;
  let best = Infinity;
  for (const e of s.enemies) {
    if (e.gone || e.dying > 0 || e.wet || e.kind === 'carp') continue;
    const ex = e.x + 6 * SUB;
    if (ex < lo - 16 * SUB || ex > hi + 16 * SUB || Math.abs(e.y - p.y) > 40 * SUB) continue;
    const d = Math.abs(ex - mid);
    if (d < best) {
      best = d;
      target = clampX(ex + (ex < mid ? 20 : -20) * SUB);
      faceX = ex;
    }
  }
  pad |= walkTo(p, target, 6 * SUB, faceX);
  if (f % 14 === seat * 3) pad |= PAD_B;
  jumpIf(rolling);
  return pad;
}

/** In the grove's clearing: keep clear of where the Old Tanuki comes down
 *  and of its body while it drums, jump the waves, beat it while it sits,
 *  and while it hides, knock over the kettles (each bot takes one). */
function tanukiBot(s: LrState, seat: number, f: number): number {
  const p = s.players[seat]!;
  const b = s.boss;
  const lv = levelOf(s);
  let pad = PAD_PRESENT;
  const mid = p.x + LR_PLAYER_W / 2;
  const box = bossBox('tanuki');
  const cx = b.x + box.w / 2;
  const lo = (lv.arenaCam + 16) * SUB;
  const hi = (lv.arenaCam + LR_VIEW_W - 16) * SUB;
  const clampX = (x: number) => Math.max(lo, Math.min(hi, x));
  if (b.move === 'kettle') {
    const pots = kettlesOf(s).sort((a, c) => a.x - c.x);
    const pot = pots[seat % Math.max(1, pots.length)];
    if (pot) {
      const kx = pot.x + kettleBox().w / 2;
      const side = mid < kx ? -1 : 1;
      pad |= walkTo(p, clampX(kx + side * (kettleBox().w / 2 + 8 * SUB)), 4 * SUB, kx);
      if (f % 12 === seat * 3) pad |= PAD_B;
    }
  } else if (b.move === 'dazed') {
    const side = mid < cx ? -1 : 1;
    pad |= walkTo(p, clampX(cx + side * (box.w / 2 + 2 * SUB)), 6 * SUB, cx);
    if (f % 10 === seat * 2) pad |= PAD_B;
  } else {
    // Where it will come down (or where it sits drumming): stand well off
    // it, on the side with more room.
    const street = (LR_ROWS - 2) * LR_TILE * SUB;
    const land = b.y + box.h < street ? cx + b.vx * 20 : cx;
    const away = (box.w / 2) + (36 + seat * 14) * SUB;
    const spot = land - lo > hi - land ? land - away : land + away;
    pad |= walkTo(p, clampX(spot), 6 * SUB, cx);
  }
  const rolling = s.shots.some((sh) => sh.kind === 'wave' && Math.abs(sh.x + shotBox('wave').w / 2 - mid) < 40 * SUB
    && (sh.vx > 0) === (sh.x < p.x));
  if (p.ground && rolling && !(p.pad & PAD_A)) pad |= PAD_A;
  else if (!p.ground && p.vy < 0) pad |= PAD_A;
  return pad;
}

/** On a kite: keep to a lane of our own toward the left of the picture
 *  with B held, line up with the nearest yokai ahead (or the Thunder
 *  Drummer while stars land on it), swing at anything close, and get out
 *  of the way: of lightning (a cloud's or a called bolt's) across, of the
 *  Drummer's beam and of sparks and leaves coming at us up or down. Once
 *  the Drummer is beaten, on to the gate. */
export function kiteBot(s: LrState, seat: number, f: number): number {
  const p = s.players[seat]!;
  let pad = PAD_PRESENT;
  if (!isUp(p)) return pad;
  const lv = levelOf(s);
  const b = s.boss;
  const mx = p.x + LR_PLAYER_W / 2;
  const my = p.y + LR_PLAYER_H / 2;
  const lane = (44 + seat * 30) * SUB;
  let wantX = (s.cam + 64 + seat * 24) * SUB;
  let wantY = lane;
  if (b.stage === 'done') {
    wantX = (lv.gateCol * LR_TILE + 48) * SUB;
  } else if (b.stage === 'fight') {
    const box = bossBox('thunder');
    const open = b.move !== 'beat' && b.move !== 'rain';
    wantX = (s.cam + 150 + seat * 24) * SUB;
    if (open) wantY = b.y + box.h / 2 + (seat - 1.5) * 6 * SUB;
  } else {
    let best = Infinity;
    for (const e of s.enemies) {
      if (e.gone || e.dying > 0 || (e.kind !== 'crow' && e.kind !== 'tengu')) continue;
      const box = enemyBox(e.kind);
      if (e.x < p.x || e.x > (s.cam + LR_VIEW_W) * SUB) continue;
      if (e.x - p.x < best) {
        best = e.x - p.x;
        wantY = e.y + box.h / 2;
      }
    }
  }
  // Lightning across our way: a cloud flashing or striking, a bolt called down.
  const columns: number[] = [];
  for (const e of s.enemies) {
    if (e.kind === 'cloud' && !e.gone && e.dying === 0 && cloudPhase(e) !== 'calm') columns.push(e.x + enemyBox('cloud').w / 2);
  }
  for (const sh of s.shots) if (sh.kind === 'bolt') columns.push(sh.x + BOLT_W / 2);
  for (const c of columns) {
    if (Math.abs(c - mx) < BOLT_W / 2 + 12 * SUB) wantX = c + (c > mx ? -30 : 30) * SUB;
  }
  // The beam along the Drummer's height.
  if (b.stage === 'fight' && b.move === 'zap' && b.t > 0) {
    const beamY = thunderMouth(b).y;
    if (Math.abs(beamY - my) < BEAM_H / 2 + LR_PLAYER_H / 2 + 6 * SUB) {
      wantY = beamY > (SKY_TOP + SKY_LOW + LR_PLAYER_H) / 2 ? beamY - 36 * SUB : beamY + 36 * SUB;
    }
  }
  // Sparks and leaves heading our way: up or down out of their line.
  for (const sh of s.shots) {
    if (sh.kind !== 'spark' && sh.kind !== 'leaf') continue;
    const box = shotBox(sh.kind);
    const sx = sh.x + box.w / 2;
    const sy = sh.y + box.h / 2;
    const coming = (sh.vx <= 0 && sx > mx - 8 * SUB) || (sh.vx > 0 && sx < mx + 8 * SUB);
    if (!coming || Math.abs(sx - mx) > 56 * SUB || Math.abs(sy - my) > 18 * SUB) continue;
    wantY = sy > my || sy > SKY_LOW ? my - 30 * SUB : my + 30 * SUB;
  }
  wantY = Math.max(SKY_TOP + LR_PLAYER_H / 2, Math.min(SKY_LOW + LR_PLAYER_H / 2, wantY));
  if (wantX - mx > 4 * SUB) pad |= PAD_RIGHT;
  else if (mx - wantX > 4 * SUB) pad |= PAD_LEFT;
  if (wantY - my > 3 * SUB) pad |= PAD_DOWN;
  else if (my - wantY > 3 * SUB) pad |= PAD_UP;
  // Stars always; the staff for anything right on us.
  pad |= PAD_B;
  const close = s.enemies.some((e) => !e.gone && e.dying === 0 && e.kind !== 'cloud'
    && Math.abs(e.x - p.x) < 24 * SUB && Math.abs(e.y - p.y) < 20 * SUB);
  if (close && f % 8 === seat * 2) pad |= PAD_A;
  return pad;
}
