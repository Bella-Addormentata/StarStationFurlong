/**
 * 🌀 How metal is cut on a LATHE (machining.ts). The work turns, and the tool takes off whatever sticks out further than its tip. So all there
 * is to know of it is how far it goes out at each place along it, on the outside and inside.
 *
 * The player holds the tool to it, and follows a line. The deeper the tool goes, the slower it is, as on a real one. The steps are those of
 * a real nozzle too: turn the outside, drill through, bore the inside; and of a gas cylinder, whose end is rolled shut while it glows.
 *
 * Lengths here are in halves of the thickness of a new block. Along: 0 is at the chuck.
 *
 * Pure: no DOM, no docs. Pinned by turning.test.ts.
 */

import type { HandStep, MetalPart, Spot, StepWords } from './machining';

export type TurnedPart = Extract<MetalPart, 'nozzle' | 'bell' | 'cylinder' | 'ring'>;

/** How long the work is, and at how many places it is known. */
export const LONG = 2.4;
export const PLACES = 97;
const EACH = LONG / (PLACES - 1);
export const placeAt = (i: number): number => i * EACH;
const nearest = (x: number): number => Math.min(PLACES - 1, Math.max(0, Math.round(x / EACH)));

/** So much more than the line may be left, and it may be cut so much too deep. */
export const OVER = 0.06;
export const UNDER = 0.08;
/** What is filled up is so much over the line then. */
const WELDED = 0.12;

/** The metal: how far it goes out at each place, and how wide the hole in it is there. */
export interface Turned {
  out: Float32Array;
  hole: Float32Array;
}

type Line = (x: number) => number;
/** A smooth line through these: [along as a share of the length, how far out]. */
const through = (...points: ReadonlyArray<readonly [number, number]>): Line => (x) => {
  const at = Math.min(1, Math.max(0, x / LONG));
  const next = points.findIndex(([along]) => along >= at);
  if (next <= 0) return points[next < 0 ? points.length - 1 : 0][1];
  const [[a, from], [b, to]] = [points[next - 1], points[next]];
  const t = (at - a) / (b - a);
  return from + (to - from) * t * t * (3 - 2 * t);
};

/** Turning takes off the outside, boring widens the hole, a drill makes that, and a roller pushes the hot end in. */
export type TurningKind = 'turn' | 'bore' | 'drill' | 'roll';
export interface TurningStep extends StepWords {
  does: TurningKind;
  /** The line to follow; for a drill, how thick it is. */
  line: Line;
  /** From where on it goes: a drill comes from the free end, and stops there. */
  from: number;
}

const TURN = 'Hold the cutter to the metal, and take it down to the line. The deeper you go, the slower it is.';
const BORE = 'You see it cut open now. Go in from the open end, and widen the hole out to the line.';
const DRILL = 'Hold the drill, and push it in along the middle. Pull it back out when chips jam it.';

export const TURNING: Readonly<Record<TurnedPart, readonly TurningStep[]>> = {
  nozzle: [
    { does: 'turn', name: 'TURN THE OUTSIDE', how: TURN, from: 0, line: through([0, 0.62], [0.2, 0.62], [0.43, 0.35], [0.5, 0.35], [0.72, 0.6], [1, 0.86]) },
    { does: 'drill', name: 'DRILL THE THROAT', how: DRILL, from: 0, line: () => 0.16 },
    { does: 'bore', name: 'BORE THE INSIDE', how: BORE, from: 0.45 * LONG, line: through([0, 0.16], [0.47, 0.16], [0.72, 0.44], [1, 0.74]) },
  ],
  bell: [
    { does: 'turn', name: 'TURN THE OUTSIDE', how: TURN, from: 0, line: through([0, 0.5], [0.1, 0.5], [0.28, 0.3], [0.33, 0.3], [0.55, 0.62], [0.78, 0.83], [1, 0.95]) },
    { does: 'drill', name: 'DRILL THE THROAT', how: DRILL, from: 0, line: () => 0.14 },
    { does: 'bore', name: 'BORE THE INSIDE', how: BORE, from: 0.28 * LONG, line: through([0, 0.14], [0.3, 0.14], [0.55, 0.49], [0.78, 0.71], [1, 0.84]) },
  ],
  cylinder: [
    { does: 'turn', name: 'SKIM THE OUTSIDE', how: TURN, from: 0, line: () => 0.88 },
    { does: 'drill', name: 'DRILL IT HOLLOW', how: DRILL, from: 0.12 * LONG, line: () => 0.7 },
    { does: 'roll', name: 'ROLL THE END SHUT', how: 'The end glows. Push it in with the roller, down to the line, until it is a dome with a neck.', from: 0.45 * LONG, line: through([0, 0.88], [0.5, 0.88], [0.84, 0.27], [1, 0.27]) },
    { does: 'drill', name: 'DRILL THE NECK', how: DRILL, from: 0.66 * LONG, line: () => 0.12 },
  ],
  // (Two grooves, for the seal and for the lock, and a thin wall: the most exact work of all of these.)
  ring: [
    { does: 'turn', name: 'TURN THE GROOVES', how: TURN, from: 0, line: through([0, 0.94], [0.24, 0.94], [0.3, 0.8], [0.4, 0.8], [0.46, 0.94], [0.58, 0.94], [0.64, 0.84], [0.74, 0.84], [0.8, 0.94], [1, 0.9]) },
    { does: 'drill', name: 'DRILL IT THROUGH', how: DRILL, from: 0, line: () => 0.5 },
    { does: 'bore', name: 'BORE IT WIDE', how: BORE, from: 0, line: through([0, 0.71], [0.7, 0.71], [0.8, 0.78], [1, 0.78]) },
  ],
};

/** How thick the wall of a cylinder is once its end is rolled shut. */
const WALL = 0.17;

export const newBlock = (): Turned => ({ out: new Float32Array(PLACES).fill(1), hole: new Float32Array(PLACES) });
const everyPlace = (does: (i: number, x: number) => void): void => { for (let i = 0; i < PLACES; i++) does(i, placeAt(i)); };
/** A step done just as it should be. */
function finish(metal: Turned, { does, line, from }: TurningStep): void {
  everyPlace((i, x) => {
    if (x < from - EACH / 2) return;
    if (does === 'turn' || does === 'roll') metal.out[i] = line(x);
    else metal.hole[i] = Math.max(metal.hole[i], line(x));
    // (Rolled shut, it is as thick there as it was.)
    if (does === 'roll') metal.hole[i] = Math.min(metal.hole[i], Math.max(0, line(x) - WALL));
  });
}
/** The metal as it is after so many steps, all of them done well. */
export function turnedTo(part: TurnedPart, steps: number): Turned {
  const metal = newBlock();
  for (const step of TURNING[part].slice(0, steps)) finish(metal, step);
  return metal;
}

// ── As text, for the room ────────────────────────────────────────────────────

/** Two signs for each place and side, in thousandths. */
const sign = (value: number): string => Math.min(1295, Math.max(0, Math.round(value * 1000))).toString(36).padStart(2, '0');
export const turnedText = ({ out, hole }: Turned): string => [...out, ...hole].map(sign).join('');
/** The metal out of that, or as it is before that step if it makes no sense. */
export function readTurned(text: string, part: TurnedPart, step: number): Turned {
  if (text.length !== 4 * PLACES || !/^[0-9a-z]+$/.test(text)) return turnedTo(part, step);
  const all = Float32Array.from({ length: 2 * PLACES }, (_, i) => parseInt(text.slice(2 * i, 2 * i + 2), 36) / 1000);
  return { out: all.slice(0, PLACES), hole: all.slice(PLACES) };
}

// ── By hand ──────────────────────────────────────────────────────────────────

/** How fast a tool goes in the air, and in metal at most, a second. */
const FREE = 7;
const IN_METAL = 1.1;
/** How much of it comes off in a second, by its section: an engine bell is larger, so that takes longer. */
const TAKES_OFF: Readonly<Record<TurnedPart, number>> = { nozzle: 0.12, cylinder: 0.12, bell: 0.075, ring: 0.12 };
/** The end is soft as it glows. */
const SOFT = 2;
/** Its tip is so wide to either side, and goes up so steeply from there. */
const TIP = 0.013;
const STEEP = 2.4;
const REACH = 6;
/** With so much of it off, what is left goes by itself: nobody has to look for the last bit of it. */
const NEARLY = 0.99;
/** A drill goes in so fast, and then chips jam it after so far, until it was so far out again. */
const DRILLS = 0.42;
const JAMS = 0.75;
const CLEARS = 0.35;

export interface TurningHand extends HandStep {
  readonly turned: Turned;
}

/** One of its steps by hand. `slip`: how much of what goes past the line gets into the metal (machining.ts slipOf). */
export function createTurning(part: TurnedPart, no: number, metal: Turned, slip: number): TurningHand {
  const step = TURNING[part][no];
  return step.does === 'drill' ? drilling(step, metal) : following(part, step, metal, slip, turnedTo(part, no));
}

/** `before`: the metal as this step begins. */
function following(part: TurnedPart, step: TurningStep, metal: Turned, slip: number, before: Turned): TurningHand {
  const { does, line, from } = step;
  const inside = does === 'bore';
  const face = inside ? metal.hole : metal.out;
  const was = inside ? before.hole : before.out;
  // (Boring is the same the other way round.)
  const way = inside ? -1 : 1;
  const counts = Array.from({ length: PLACES }, (_, i) => i).filter((i) => placeAt(i) >= from - EACH / 2);
  const first = counts[0];
  const lines = Float32Array.from({ length: PLACES }, (_, i) => line(placeAt(i)));
  /** How far it is over the line there. */
  const over = (i: number): number => way * (face[i] - lines[i]);
  const muchIs = (): number => counts.reduce((sum, i) => sum + Math.max(0, over(i) - OVER), 0);
  const atFirst = Math.max(1e-6, counts.reduce((sum, i) => sum + Math.max(0, way * (was[i] - lines[i]) - OVER), 0));
  const tooDeep = (): number[] => counts.filter((i) => over(i) < -UNDER);
  const takesOff = TAKES_OFF[part] * (does === 'roll' ? SOFT : 1);

  let aimed: { at: Spot; down: boolean } | null = null;
  let [x, r] = [LONG + 0.12, inside ? 0.06 : 1.1];
  let cuts = 0;
  /** What the last cut took longer than there was time for. */
  let owed = 0;
  /** Where the tool can be at a place along it, without cutting: outside of all that is near there, or in the hole. */
  const clear = (at: number): number => {
    let far = inside ? Infinity : 0;
    for (let i = nearest(at) - 1; i <= nearest(at) + 1; i++) if (i >= 0 && i < PLACES && at <= LONG + EACH) far = inside ? Math.min(far, face[i]) : Math.max(far, face[i]);
    return inside ? Math.max(0.02, Math.min(far, 1.2) - 0.03) : far + 0.05;
  };
  /** It is so far down there now. */
  const taken = (i: number, to: number): void => {
    face[i] = to;
    if (does === 'roll') metal.hole[i] = Math.min(metal.hole[i], Math.max(0, face[i] - WALL));
  };
  /** Cut with the tip there. How much came off, by its section. */
  const cut = (tx: number, tr: number): number => {
    let off = 0;
    const mid = nearest(tx);
    if (tx > LONG + REACH * EACH) return 0;
    for (let i = Math.max(first, mid - REACH); i <= Math.min(PLACES - 1, mid + REACH); i++) {
      const tip = way * tr + Math.max(0, Math.abs(placeAt(i) - tx) - TIP) * STEEP;
      const lined = way * lines[i];
      const to = tip >= lined ? tip : lined - (lined - tip) * slip;
      const is = way * face[i];
      if (to >= is) continue;
      off += (is - to) * EACH;
      taken(i, way * to);
    }
    return off;
  };
  return {
    turned: metal,
    aim(at, down) { aimed = at && { at: [Math.min(LONG + 0.3, Math.max(0, at[0])), Math.max(0, at[1])], down }; },
    tick(dt) {
      const time = Math.min(0.1, dt);
      let [left, off] = [time - owed, 0];
      while (left > 1e-5 && aimed) {
        const { at: [ax, ar], down } = aimed;
        const [wx, wr] = [ax, down ? ar : inside ? Math.min(ar, clear(x), clear(ax)) : Math.max(ar, clear(x), clear(ax))];
        const far = Math.hypot(wx - x, wr - r);
        if (far < 1e-4) break;
        const go = Math.min(1, (EACH / 2) / far);
        [x, r] = [x + (wx - x) * go, r + (wr - r) * go];
        const took = down ? cut(x, r) : 0;
        off += took;
        left -= Math.max((far * go) / (took > 0 ? IN_METAL : FREE), took / takesOff);
      }
      if (off > 0 && 1 - muchIs() / atFirst >= NEARLY) for (const i of counts) if (over(i) > 0) taken(i, lines[i]);
      owed = Math.max(0, -left);
      // (It cuts on while it is at that.)
      cuts = off > 0 ? Math.min(1, off / (time + owed) / takesOff) : owed > 0 ? cuts : 0;
    },
    get tool() { return { at: [x, r] as Spot, cuts }; },
    get part() { return Math.min(1, Math.max(0, 1 - muchIs() / atFirst)); },
    get done() { return muchIs() === 0 && tooDeep().length === 0; },
    get flaws() { return tooDeep().length; },
    weld() {
      const bad = tooDeep();
      for (const i of counts) if (bad.some((one) => Math.abs(one - i) <= 2)) face[i] = Math.max(way * face[i], way * lines[i] + WELDED) * way;
    },
    says: null,
    metal: () => turnedText(metal),
  };
}

function drilling({ line, from }: TurningStep, metal: Turned): TurningHand {
  const [{ hole }, thick] = [metal, line(0)];
  const counts = Array.from({ length: PLACES }, (_, i) => i).filter((i) => placeAt(i) >= from - EACH / 2);
  const open = (i: number): boolean => hole[i] >= thick - 1e-3;
  /** How far in it is drilled by now. */
  let deep = LONG;
  for (let i = PLACES - 1; i >= counts[0] && open(i); i--) deep = placeAt(i - 1);
  let aimed: { at: Spot; down: boolean } | null = null;
  let x = LONG + 0.2;
  let [cuts, chips, jammedAt] = [0, 0, null as number | null];
  return {
    turned: metal,
    aim(at, down) { aimed = at && { at, down }; },
    tick(dt) {
      let left = Math.min(0.1, dt);
      const whole = left;
      const [was, bottom] = [x, deep];
      // Let go, it stays where it is: only who holds it can move it.
      const to = aimed?.down ? Math.min(LONG + 0.3, Math.max(placeAt(counts[0]) - EACH, aimed.at[0])) : x;
      if (to > x) x = Math.min(to, x + FREE * 0.5 * left);
      else if (to < x) {
        const air = Math.min(x - Math.max(to, Math.min(x, deep)), FREE * 0.5 * left);
        x -= air;
        left -= air / (FREE * 0.5);
        if (jammedAt === null && to < x && left > 0) {
          x = Math.max(to, x - DRILLS * left);
          chips += Math.max(0, deep - x);
          deep = Math.min(deep, x);
        }
      }
      for (const i of counts) if (placeAt(i) > deep - EACH / 2) hole[i] = Math.max(hole[i], thick);
      if (jammedAt === null && chips >= JAMS && !counts.every(open)) jammedAt = x;
      if (jammedAt !== null && x - jammedAt >= CLEARS) [jammedAt, chips] = [null, 0];
      cuts = whole > 0 && deep < bottom ? Math.min(1, (was - x) / whole / DRILLS) : 0;
    },
    get tool() { return { at: [x, 0] as Spot, cuts }; },
    get part() { return Math.min(1, counts.filter(open).length / counts.length); },
    get done() { return counts.every(open); },
    flaws: 0,
    weld() { /* a drill goes nowhere else */ },
    get says() { return jammedAt === null ? null : 'chips' as const; },
    metal: () => turnedText(metal),
  };
}
