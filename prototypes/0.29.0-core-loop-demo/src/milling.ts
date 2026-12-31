/**
 * 🧊 How metal is cut on a MILL (machining.ts). The block lies in a vise, and the cutter turns over it and goes wherever the player takes it.
 * So all there is to know is how far down the metal is in each cell of it, seen from above.
 *
 * Two valve bodies come out of a block: its top is milled flat, then the cutter goes around both, and what is outside of that groove falls off,
 * and in the end the ports are drilled.
 *
 * Pure: no DOM, no docs. Pinned by milling.test.ts.
 */

import type { HandStep, Spot, StepWords } from './machining';

/** The block, in cells, from above. */
export const WIDE = 64;
export const HIGH = 40;
export const CELLS = WIDE * HIGH;

/** What a cell is by now: as it came, milled flat, or cut away. */
export const ROUGH = 0;
export const FLAT = 1;
export const GONE = 2;

/** The metal: its cells, and which of its ports are drilled. */
export interface Milled {
  cells: Uint8Array;
  ports: readonly boolean[];
}

// ── The two valves ───────────────────────────────────────────────────────────

const BODIES: readonly Spot[] = [[19, 20], [45, 20]];
/** A round body, with a pipe end on either side. */
const ROUND = 8.5;
const PIPE = { half: 3.8, long: 15 } as const;
/** How far a place is from the line around them: less than 0 within it. */
export function fromLine([x, y]: Spot): number {
  return Math.min(...BODIES.map(([bx, by]) => {
    const [dx, dy] = [Math.abs(x - bx), Math.abs(y - by)];
    const [ox, oy] = [dx - PIPE.half, dy - PIPE.long];
    const pipe = Math.hypot(Math.max(0, ox), Math.max(0, oy)) + Math.min(0, Math.max(ox, oy));
    return Math.min(Math.hypot(dx, dy) - ROUND, pipe);
  }));
}
/** Where the ports go, and how wide each is. */
export const PORTS: ReadonlyArray<{ at: Spot; wide: number }> = BODIES.flatMap(([x, y]) => [{ at: [x, y] as const, wide: 3.4 }, { at: [x, y - 11.5] as const, wide: 1.9 }, { at: [x, y + 11.5] as const, wide: 1.9 }]);

export type MillingKind = 'face' | 'around' | 'ports';
export interface MillingStep extends StepWords { does: MillingKind }
export const MILLING: readonly MillingStep[] = [
  { does: 'face', name: 'MILL THE TOP FLAT', how: 'Hold the cutter down, and take it over all of the block, to and fro.' },
  { does: 'around', name: 'MILL AROUND THEM', how: 'Take the cutter around both valves, beside the line. What is outside of that falls off.' },
  { does: 'ports', name: 'DRILL THE PORTS', how: 'Hold the drill down on each of the marks, until it is through.' },
];

/** How wide the cutters are, in cells from their middle. */
export const CUTTER: Readonly<Record<MillingKind, number>> = { face: 6.5, around: 2.2, ports: 2.4 };
const middle = (cell: number): Spot => [(cell % WIDE) + 0.5, Math.floor(cell / WIDE) + 0.5];
const eachCell = (does: (cell: number, at: Spot) => void): void => { for (let cell = 0; cell < CELLS; cell++) does(cell, middle(cell)); };

/** So far within the line it may be cut. */
export const WITHIN = 0.95;
/** The cells beside the line that have to go: all that a cutter gets to that stays beside it. */
let groove: readonly number[] | null = null;
export function grooveCells(): readonly number[] {
  if (groove) return groove;
  const beside: Spot[] = [];
  for (let y = 0; y <= HIGH; y += 0.5) for (let x = 0; x <= WIDE; x += 0.5) if (Math.abs(fromLine([x, y]) - CUTTER.around - 0.1) < 0.35) beside.push([x, y]);
  const cells: number[] = [];
  eachCell((cell, at) => {
    const far = fromLine(at);
    if (far > 0.55 && far < 3.4 && beside.some(([x, y]) => Math.hypot(at[0] - x, at[1] - y) < CUTTER.around - 0.1)) cells.push(cell);
  });
  return (groove = cells);
}

export const newBillet = (): Milled => ({ cells: new Uint8Array(CELLS), ports: PORTS.map(() => false) });
/** The metal as it is after so many steps, all of them done well. */
export function milledTo(steps: number): Milled {
  const cells = new Uint8Array(CELLS);
  eachCell((cell, at) => { cells[cell] = steps > 1 && fromLine(at) > 0 ? GONE : steps > 0 ? FLAT : ROUGH; });
  return { cells, ports: PORTS.map(() => steps > 2) };
}

// ── As text, for the room ────────────────────────────────────────────────────

/** Three cells in each sign, and the ports at the end. */
export function milledText({ cells, ports }: Milled): string {
  let text = '';
  for (let i = 0; i < CELLS; i += 3) text += (cells[i] + 3 * (cells[i + 1] ?? 0) + 9 * (cells[i + 2] ?? 0)).toString(36);
  return text + ports.map((done) => (done ? '1' : '0')).join('');
}
/** The metal out of that, or as it is before that step if it makes no sense. */
export function readMilled(text: string, step: number): Milled {
  const long = Math.ceil(CELLS / 3);
  if (text.length !== long + PORTS.length || !/^[0-9a-q]+[01]+$/.test(text)) return milledTo(step);
  const cells = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) cells[i] = Math.floor(parseInt(text[Math.floor(i / 3)], 36) / 3 ** (i % 3)) % 3;
  return { cells, ports: [...text.slice(long)].map((one) => one === '1') };
}

// ── By hand ──────────────────────────────────────────────────────────────────

/** How fast a cutter goes in the air, and in metal at most, in cells a second, and how many cells it takes off in one. */
const FREE = 190;
const IN_METAL: Readonly<Record<MillingKind, number>> = { face: 42, around: 17, ports: 0 };
const TAKES_OFF: Readonly<Record<MillingKind, number>> = { face: 420, around: 62, ports: 0 };
/** How long a port takes, s, and how far from its mark the drill still finds it. */
export const PORT_S = 0.8;
const FINDS = 2.6;
/** The top is flat with so little of it left as nobody sees. */
const FLAT_ENOUGH = 0.985;

export interface MillingHand extends HandStep {
  readonly milled: Milled;
  /** How far the drill is in, 0 to 1. */
  readonly deep: number;
}

/** One of its steps by hand. `slip`: how much of what goes past the line gets into the metal (machining.ts slipOf). */
export const createMilling = (no: number, metal: Milled, slip: number): MillingHand =>
  (MILLING[no].does === 'ports' ? drilling(metal) : cutting(MILLING[no].does, metal, slip));

/** Where the cutter gets to of where the hand wants it: a steady hand keeps beside the line. */
function steadied(at: Spot, slip: number): Spot {
  const past = CUTTER.around - fromLine(at);
  if (past <= 0 || slip >= 1) return at;
  const d = 0.05;
  const [gx, gy] = [fromLine([at[0] + d, at[1]]) - fromLine([at[0] - d, at[1]]), fromLine([at[0], at[1] + d]) - fromLine([at[0], at[1] - d])];
  const long = Math.hypot(gx, gy);
  // (Far within there is no side to it. Nobody is taken that far.)
  const back = Math.min(past * (1 - slip), 3);
  return long < 1e-6 ? at : [at[0] + (gx / long) * back, at[1] + (gy / long) * back];
}

function cutting(does: 'face' | 'around', metal: Milled, slip: number): MillingHand {
  const { cells } = metal;
  const wide = CUTTER[does];
  const counts = does === 'face' ? Array.from({ length: CELLS }, (_, i) => i) : grooveCells();
  const to = does === 'face' ? FLAT : GONE;
  const leftIs = (): number => counts.reduce((n, cell) => n + (cells[cell] < to ? 1 : 0), 0);
  const tooDeep = (): number[] => {
    const bad: number[] = [];
    if (does === 'around') eachCell((cell, at) => { if (cells[cell] === GONE && fromLine(at) < -WITHIN) bad.push(cell); });
    return bad;
  };
  let aimed: { at: Spot; down: boolean } | null = null;
  let [x, y] = [WIDE / 2, -4];
  let cuts = 0;
  let [left, bad] = [leftIs(), tooDeep().length];
  /** What the last cut took longer than there was time for. */
  let owed = 0;
  const cut = (at: Spot): number => {
    let off = 0;
    for (let cy = Math.max(0, Math.floor(at[1] - wide)); cy <= Math.min(HIGH - 1, Math.ceil(at[1] + wide)); cy++) {
      for (let cx = Math.max(0, Math.floor(at[0] - wide)); cx <= Math.min(WIDE - 1, Math.ceil(at[0] + wide)); cx++) {
        const cell = cy * WIDE + cx;
        if (cells[cell] >= to || Math.hypot(cx + 0.5 - at[0], cy + 0.5 - at[1]) > wide) continue;
        cells[cell] = to;
        off++;
      }
    }
    return off;
  };
  return {
    milled: metal,
    deep: 0,
    aim(at, down) { aimed = at && { at: [Math.min(WIDE + 6, Math.max(-6, at[0])), Math.min(HIGH + 6, Math.max(-6, at[1]))], down }; },
    tick(dt) {
      const all = Math.min(0.1, dt);
      let [time, off] = [all - owed, 0];
      while (time > 1e-5 && aimed) {
        const { at, down } = aimed;
        const [wx, wy] = down && does === 'around' ? steadied(at, slip) : at;
        const far = Math.hypot(wx - x, wy - y);
        if (far < 1e-3) break;
        const go = Math.min(1, 0.4 / far);
        [x, y] = [x + (wx - x) * go, y + (wy - y) * go];
        const took = down ? cut([x, y]) : 0;
        off += took;
        time -= Math.max((far * go) / (took > 0 ? IN_METAL[does] : FREE), took / TAKES_OFF[does]);
      }
      if (off > 0) {
        [left, bad] = [leftIs(), tooDeep().length];
        // The last bits of it go by themselves.
        if (does === 'face' && 1 - left / CELLS >= FLAT_ENOUGH) {
          cells.fill(FLAT);
          left = 0;
        }
        // …and what is outside of the groove falls off.
        if (does === 'around' && left === 0 && bad === 0) eachCell((cell, at) => { if (fromLine(at) > 0) cells[cell] = GONE; });
      }
      owed = Math.max(0, -time);
      cuts = off > 0 ? Math.min(1, off / (all + owed) / TAKES_OFF[does]) : owed > 0 ? cuts : 0;
    },
    get tool() { return { at: [x, y] as Spot, cuts }; },
    get part() { return 1 - left / counts.length; },
    get done() { return left === 0 && bad === 0; },
    get flaws() { return bad; },
    weld() {
      if (does === 'around') eachCell((cell, at) => { if (cells[cell] === GONE && fromLine(at) < 0) cells[cell] = FLAT; });
      [left, bad] = [leftIs(), 0];
      if (does === 'around' && left === 0) eachCell((cell, at) => { if (fromLine(at) > 0) cells[cell] = GONE; });
    },
    says: null,
    metal: () => milledText(metal),
  };
}

function drilling(metal: Milled): MillingHand {
  let ports = [...metal.ports];
  let aimed: { at: Spot; down: boolean } | null = null;
  let at: Spot = [WIDE / 2, -4];
  let [into, deep, cuts] = [-1, 0, 0];
  /** Which mark is under the drill. */
  const under = (spot: Spot): number => PORTS.findIndex((port, i) => !ports[i] && Math.hypot(port.at[0] - spot[0], port.at[1] - spot[1]) <= FINDS);
  return {
    get milled() { return { cells: metal.cells, ports }; },
    get deep() { return deep; },
    aim(to, down) { aimed = to && { at: to, down }; },
    tick(dt) {
      cuts = 0;
      const is = aimed ? under(aimed.at) : -1;
      if (aimed) at = is >= 0 && aimed.down ? PORTS[is].at : aimed.at;
      if (is < 0 || !aimed?.down || is !== into) [into, deep] = [aimed?.down ? is : -1, 0];
      if (into < 0) return;
      deep = Math.min(1, deep + Math.min(0.1, dt) / PORT_S);
      cuts = 1;
      if (deep < 1) return;
      ports = ports.map((done, i) => done || i === into);
      [into, deep] = [-1, 0];
    },
    get tool() { return { at, cuts }; },
    get part() { return ports.filter(Boolean).length / PORTS.length; },
    get done() { return ports.every(Boolean); },
    flaws: 0,
    weld() { /* a drill finds its mark */ },
    says: null,
    metal: () => milledText({ cells: metal.cells, ports }),
  };
}
