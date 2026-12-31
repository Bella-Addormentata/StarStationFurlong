/**
 * ↪️ How tubes are made on a PIPE BENDER (machining.ts; Dorkmo, 2026-12-31: "a pipe bending machine to make square tubing or round tubing").
 * The player takes the metal by its end and pulls it through a die, square or round: steadily, as it gets thin where it is torn along. Then they
 * swing it around a wheel, one bend after the other. Metal springs back a little when it is let go, so each has to be taken a little past its line.
 *
 * Pure: no DOM, no docs. Pinned by bending.test.ts.
 */

import type { HandStep, MetalPart, Spot, StepWords } from './machining';

export type TubePart = Extract<MetalPart, 'squaretube' | 'roundtube'>;

/** How long a tube is, and how wide the wheel that it is bent around, from its middle to the middle of the tube. */
export const LONG = 60;
export const WHEEL = 5;
/** Where a tube has its bends, along it, and how far each goes, in degrees. Square ones are the corners of a hull with eight sides, round
 *  ones a loop. */
export const BENDS: Readonly<Record<TubePart, ReadonlyArray<{ at: number; to: number }>>> = {
  squaretube: [{ at: 14, to: 45 }, { at: 34, to: 45 }],
  roundtube: [{ at: 12, to: 45 }, { at: 26, to: 90 }, { at: 44, to: 45 }],
};

/** The metal: how much of it is through the die, how thin it got at each place, 1 for too thin, and how far it is bent at each bend. */
export interface Tube {
  out: number;
  thin: Float32Array;
  bent: readonly number[];
}

export type BendingKind = 'pull' | 'bend';
export interface BendingStep extends StepWords { does: BendingKind }
export const BENDING: readonly BendingStep[] = [
  { does: 'pull', name: 'PULL IT THROUGH THE DIE', how: 'Take hold of its end, and pull it all the way over. Keep your hand in the green: faster than that it gets thin.' },
  { does: 'bend', name: 'BEND IT', how: 'Take hold of its end, and swing it round into the green. Then let go: it springs back to the line.' },
];

/** As much as sticks out of the die at first. */
const FIRST = 4;
/** The metal as it is after so many steps, all of them done well. */
export const tubeTo = (part: TubePart, steps: number): Tube =>
  ({ out: steps > 0 ? LONG : FIRST, thin: new Float32Array(LONG), bent: BENDS[part].map(({ to }) => (steps > 1 ? to : 0)) });

/** It goes back by so many degrees when it is let go, and is well so close to its line. */
export const SPRING = 7;
export const WELL = { under: 2.5, over: 3 } as const;
const isBent = (part: TubePart, bent: number, i: number): boolean => bent >= BENDS[part][i].to - WELL.under - 1e-6;
const isKinked = (part: TubePart, bent: number, i: number): boolean => bent > BENDS[part][i].to + WELL.over + 1e-6;
/** Which bend is at the wheel: the first that isn't well, or the last. */
export function bendAt(part: TubePart, { bent }: Pick<Tube, 'bent'>): number {
  const next = bent.findIndex((one, i) => !isBent(part, one, i) || isKinked(part, one, i));
  return next < 0 ? bent.length - 1 : next;
}
/** From where to where the end has to be swung for this one, in degrees. */
export const greenFor = (part: TubePart, i: number): { from: number; to: number } => ({ from: BENDS[part][i].to - WELL.under + SPRING, to: BENDS[part][i].to + WELL.over + SPRING });

// ── As text, for the room ────────────────────────────────────────────────────

export function tubeText({ out, thin, bent }: Tube, step: number): string {
  if (step > 0) return `b${bent.map((one) => Math.round(one * 10)).join(',')}`;
  return `p${Math.round(out * 10)},${Array.from(thin, (one) => Math.round(Math.min(2, one) * 10).toString(36)).join('')}`;
}
/** The metal out of that, or as it is before that step if it makes no sense. */
export function readTube(text: string, part: TubePart, step: number): Tube {
  const pulled = step < 1 ? new RegExp(`^p(\\d{1,3}),([0-9a-k]{${LONG}})$`).exec(text) : null;
  if (pulled) return { ...tubeTo(part, 0), out: Math.min(LONG, Math.max(FIRST, Number(pulled[1]) / 10)), thin: Float32Array.from(pulled[2], (one) => parseInt(one, 36) / 10) };
  const bent = step === 1 && /^b[\d,]{1,40}$/.test(text) ? text.slice(1).split(',').map((one) => Number(one) / 10) : [];
  return bent.length === BENDS[part].length && bent.every((one) => one <= MOST_BENT) ? { ...tubeTo(part, 1), bent } : tubeTo(part, step);
}

// ── Where it is ──────────────────────────────────────────────────────────────

const rad = (degrees: number): number => (degrees / 180) * Math.PI;
/** A place on the tube, and which way it goes there, in degrees: 0 is to the right, 90 towards the player. */
export interface OnTube { at: Spot; way: number }
/** The tube from its first end to its last, with the bend `at` around the wheel: that begins at [0, 0], comes in from the left, and has its middle
 *  below that. The wheel is held `held` degrees round just now. */
export function tubeLine(part: TubePart, { bent }: Pick<Tube, 'bent'>, at: number, held = bent[at]): OnTube[] {
  const line: OnTube[] = [];
  let [x, y, way, from] = [0, 0, 0, 0];
  let zero: OnTube = { at: [0, 0], way: 0 };
  const go = (far: number): void => {
    [x, y] = [x + far * Math.cos(rad(way)), y + far * Math.sin(rad(way))];
    line.push({ at: [x, y], way });
  };
  line.push({ at: [0, 0], way: 0 });
  BENDS[part].forEach((bend, i) => {
    go(bend.at - from);
    if (i === at) zero = line[line.length - 1];
    const turn = i === at ? held : bent[i];
    const parts = Math.max(1, Math.ceil(turn / 6));
    for (let n = 0; n < parts && turn > 0; n++) {
      // (Half of the turn on either side of a short way straight on.)
      way += turn / parts / 2;
      const short = 2 * WHEEL * Math.sin(rad(turn / parts / 2));
      [x, y] = [x + short * Math.cos(rad(way)), y + short * Math.sin(rad(way))];
      way += turn / parts / 2;
      line.push({ at: [x, y], way });
    }
    from = bend.at + rad(turn) * WHEEL;
  });
  go(Math.max(2, LONG - from));
  // Seen from the wheel.
  const [cos, sin] = [Math.cos(rad(-zero.way)), Math.sin(rad(-zero.way))];
  return line.map(({ at: [px, py], way: w }) => {
    const [dx, dy] = [px - zero.at[0], py - zero.at[1]];
    return { at: [dx * cos - dy * sin, dx * sin + dy * cos], way: w - zero.way };
  });
}
/** Which way the end is swung, for a pointer that is there: the straight part goes through that. */
export function swungTo([x, y]: Spot): number {
  let way = 0;
  for (let n = 0; n < 12; n++) {
    const to = (Math.atan2(y - WHEEL * (1 - Math.cos(rad(way))), x - WHEEL * Math.sin(rad(way))) / Math.PI) * 180;
    way = Math.min(MOST_HELD, Math.max(0, to < -90 ? 180 : to));
  }
  return way;
}

// ── By hand ──────────────────────────────────────────────────────────────────

/** The machine turns no further than that. */
const MOST_HELD = 130;
const MOST_BENT = MOST_HELD - SPRING;
/** How fast it can be pulled before it gets thin, in cells a second, and how fast the machine goes at all. */
export const STEADY = 24;
const FASTEST = 84;
/** The further the hand is ahead of the end, the faster that comes: so far ahead it may be. */
const PULLS = 5;
export const AHEAD = STEADY / PULLS;
/** How fast it swings, in degrees a second. */
const SWINGS = 150;

export interface BendingHand extends HandStep {
  readonly tube: Tube;
  /** How far round the wheel is held just now, and at which bend. */
  readonly held: number;
  readonly bend: number;
}

/** One of its steps by hand. `slip`: how much of what goes too far gets into the metal (machining.ts slipOf). */
export const createBending = (part: TubePart, no: number, metal: Tube, slip: number): BendingHand => (BENDING[no].does === 'pull' ? pulling(metal, slip) : swinging(part, metal, slip));

function pulling(metal: Tube, slip: number): BendingHand {
  const { thin } = metal;
  let out = metal.out;
  let aimed: { at: Spot; down: boolean } | null = null;
  let [speed, hand] = [0, [FIRST, 0] as Spot];
  const bad = (): number => thin.reduce((n, one) => n + (one > 1 ? 1 : 0), 0);
  let flaws = bad();
  return {
    get tube() { return { out, thin, bent: metal.bent }; },
    held: 0,
    bend: 0,
    aim(at, down) { aimed = at && { at, down }; },
    tick(dt) {
      const time = Math.min(0.1, dt);
      // (All the way over there it comes right out.)
      speed = aimed?.down ? Math.min(FASTEST, Math.max(0, (aimed.at[0] > LONG - 1.5 ? LONG + 3 : aimed.at[0]) - out) * PULLS) : 0;
      hand = aimed?.down ? [out, 0] : aimed?.at ?? hand;
      const to = Math.min(LONG, out + speed * time);
      const worn = Math.max(0, speed / STEADY - 1) * slip;
      for (let cell = Math.floor(out); cell < to && cell < LONG; cell++) thin[cell] = Math.max(thin[cell], worn);
      if (to > out) flaws = bad();
      out = to;
      if (out >= LONG) speed = 0;
    },
    get tool() { return { at: hand, cuts: Math.min(1, speed / STEADY / 1.6) }; },
    get part() { return (out - FIRST) / (LONG - FIRST); },
    get done() { return out >= LONG && flaws === 0; },
    get flaws() { return flaws; },
    weld() {
      for (let cell = 0; cell < LONG; cell++) if (thin[cell] > 1) thin[cell] = 0;
      flaws = 0;
    },
    get says() { return speed > STEADY * 1.15 ? 'fast' as const : null; },
    metal: () => tubeText({ out, thin, bent: metal.bent }, 0),
  };
}

function swinging(part: TubePart, metal: Tube, slip: number): BendingHand {
  const bent = [...metal.bent];
  let aimed: { at: Spot; down: boolean } | null = null;
  let [bend, held, cuts] = [bendAt(part, { bent }), 0, 0];
  held = bent[bend];
  let hand: Spot = [LONG - BENDS[part][bend].at, 0];
  const kinks = (): number => bent.filter((one, i) => isKinked(part, one, i)).length;
  /** A steady hand doesn't go so far past the green. */
  const steadied = (way: number): number => { const { to } = greenFor(part, bend); return way > to ? to + (way - to) * slip : way; };
  const letGo = (): void => {
    held = bent[bend];
    bend = bendAt(part, { bent });
    held = bent[bend];
  };
  return {
    get tube() { return { out: LONG, thin: metal.thin, bent }; },
    get held() { return held; },
    get bend() { return bend; },
    aim(at, down) {
      if (aimed?.down && !down) letGo();
      aimed = at && { at, down };
    },
    tick(dt) {
      cuts = 0;
      if (aimed) hand = aimed.at;
      if (!aimed?.down || isKinked(part, bent[bend], bend)) return;
      const to = steadied(swungTo(aimed.at));
      const most = SWINGS * Math.min(0.1, dt);
      const was = held;
      // (Back it goes only as far as it is bent by now.)
      held = Math.max(bent[bend], held + Math.max(-most, Math.min(most, to - held)));
      if (held - SPRING > bent[bend]) [bent[bend], cuts] = [held - SPRING, Math.min(1, Math.max(0, held - was) / most + 0.2)];
    },
    get tool() { return { at: hand, cuts }; },
    get part() { return Math.min(1, bent.reduce((sum, one, i) => sum + (isBent(part, one, i) ? 1 : (0.9 * one) / BENDS[part][i].to), 0) / bent.length); },
    get done() { return !aimed?.down && kinks() === 0 && bent.every((one, i) => isBent(part, one, i)); },
    get flaws() { return kinks(); },
    weld() {
      bent.forEach((one, i) => { if (isKinked(part, one, i)) bent[i] = 0; });
      letGo();
    },
    get says() { const { from, to } = greenFor(part, bend); return aimed?.down && held >= from && held <= to ? 'let go' as const : null; },
    metal: () => tubeText({ out: LONG, thin: metal.thin, bent }, 1),
  };
}
