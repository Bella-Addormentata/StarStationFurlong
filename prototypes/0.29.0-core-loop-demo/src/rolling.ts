/**
 * 📜 How hull plates are rolled on a SHEET ROLLER (machining.ts; Dorkmo, 2026-12-31: "a metal sheet roller to produce flat panels").
 * They lie end to end on its bed, and the player takes a heavy roll over them, to and fro. Each time that it goes over a place it presses that
 * thinner. They are uneven as they come: some places take it twice and others once, and what is rolled over and over gets too thin.
 *
 * Then the sheet is cut into panels, along the marks on it.
 *
 * Pure: no DOM, no docs. Pinned by rolling.test.ts.
 */

import type { HandStep, Spot, StepWords } from './machining';

/** The sheet, in cells, from above. */
export const WIDE = 56;
export const HIGH = 26;
export const CELLS = WIDE * HIGH;

/** Where it is cut: across, and as many panels as there were plates. */
export const MARKS: readonly number[] = [14, 28, 42];

/** The metal: by how much each cell is too thick, 1 at most, 0 for just right, and less than that for too thin; and how much of each
 *  of the marks is cut. */
export interface Rolled {
  thick: Float32Array;
  cut: ReadonlyArray<Uint8Array>;
}

export type RollingKind = 'roll' | 'cut';
export interface RollingStep extends StepWords { does: RollingKind }
export const ROLLING: readonly RollingStep[] = [
  { does: 'roll', name: 'ROLL IT FLAT', how: 'Hold the roll down, and take it to and fro over the metal, until all of it is green. The dark places are thicker.' },
  { does: 'cut', name: 'CUT THE PANELS', how: 'Take the shear along each of the marks, from one edge to the other.' },
];

/** How far the roll reaches from its middle: along the sheet, where it presses, and across. */
export const ROLL = { along: 2, across: 6.5 } as const;
/** What going over a place takes off, and how much of that where it is thin enough already. */
const PRESS = 0.6;
const ON_THIN = 0.3;
/** Just right up to here, and too thin from here on. */
export const RIGHT = 0.12;
export const TOO_THIN = -0.75;
const THINNEST = -1;

/** As thick as the plates are where they come from, 0.3 to 1: the same each time. */
function asItCame(cell: number): number {
  const [x, y] = [cell % WIDE, Math.floor(cell / WIDE)];
  const wave = Math.sin(x * 0.31 + 1.3) * Math.cos(y * 0.36 - 0.4) + 0.6 * Math.sin(x * 0.13 - y * 0.27);
  return Math.min(1, Math.max(0.3, 0.62 + 0.26 * wave));
}
const uncut = (): Uint8Array[] => MARKS.map(() => new Uint8Array(HIGH));
export const newPlates = (): Rolled => ({ thick: Float32Array.from({ length: CELLS }, (_, cell) => asItCame(cell)), cut: uncut() });
/** The metal as it is after so many steps, all of them done well. */
export const rolledTo = (steps: number): Rolled =>
  (steps < 1 ? newPlates() : { thick: new Float32Array(CELLS), cut: steps > 1 ? uncut().map((one) => one.fill(1)) : uncut() });

// ── As text, for the room ────────────────────────────────────────────────────

/** A sign for each cell while it is rolled, and then one for each that is cut. */
export function rolledText({ thick, cut }: Rolled, step: number): string {
  if (step > 0) return `c${cut.map((mark) => [...mark].join('')).join('')}`;
  let text = 'r';
  for (const one of thick) text += Math.round(((one - THINNEST) / (1 - THINNEST)) * 35).toString(36);
  return text;
}
/** The metal out of that, or as it is before that step if it makes no sense. */
export function readRolled(text: string, step: number): Rolled {
  if (step < 1 && text.length === CELLS + 1 && /^r[0-9a-z]+$/.test(text)) return { thick: Float32Array.from(text.slice(1), (one) => THINNEST + (parseInt(one, 36) / 35) * (1 - THINNEST)), cut: uncut() };
  if (step === 1 && text.length === MARKS.length * HIGH + 1 && /^c[01]+$/.test(text)) return { thick: new Float32Array(CELLS), cut: MARKS.map((_, i) => Uint8Array.from(text.slice(1 + i * HIGH, 1 + (i + 1) * HIGH), Number)) };
  return rolledTo(step);
}

// ── By hand ──────────────────────────────────────────────────────────────────

/** How fast the roll goes over the metal at most, in cells a second, and the shear, and both of them in the air. */
const FREE = 190;
const ROLLS = 46;
const SHEARS = 30;
/** How far from a mark the shear still finds it. */
const FINDS = 3;
/** With so few cells left the rest goes by itself: nobody sees those. */
const FLAT_ENOUGH = 0.985;

export interface RollingHand extends HandStep { readonly rolled: Rolled }

/** One of its steps by hand. `slip`: how much of what goes too far gets into the metal (machining.ts slipOf). */
export const createRolling = (no: number, metal: Rolled, slip: number): RollingHand => (ROLLING[no].does === 'roll' ? pressing(metal, slip) : shearing(metal));

const within = ([x, y]: Spot): Spot => [Math.min(WIDE + 4, Math.max(-4, x)), Math.min(HIGH + 4, Math.max(-4, y))];

function pressing(metal: Rolled, slip: number): RollingHand {
  const { thick } = metal;
  let aimed: { at: Spot; down: boolean } | null = null;
  let [x, y, cuts] = [-3, HIGH / 2, 0];
  let [left, bad, much] = [0, 0, 1];
  const count = (): void => {
    [left, bad, much] = [0, 0, 0];
    for (const one of thick) {
      if (one > RIGHT) [left, much] = [left + 1, much + one];
      if (one < TOO_THIN) bad++;
    }
  };
  count();
  const all = newPlates().thick.reduce((sum, one) => sum + one, 0);
  /** The roll goes on by so much along the sheet: that is what presses. */
  const press = (far: number): boolean => {
    const off = (PRESS * far) / (2 * ROLL.along);
    let any = false;
    for (let cy = Math.max(0, Math.ceil(y - ROLL.across - 0.5)); cy <= Math.min(HIGH - 1, Math.floor(y + ROLL.across - 0.5)); cy++) {
      for (let cx = Math.max(0, Math.ceil(x - ROLL.along - 0.5)); cx <= Math.min(WIDE - 1, Math.floor(x + ROLL.along - 0.5)); cx++) {
        const cell = cy * WIDE + cx;
        const was = thick[cell];
        const over = Math.max(0, off - Math.max(0, was));
        thick[cell] = Math.max(THINNEST, Math.max(0, was) - (off - over) + Math.min(0, was) - over * ON_THIN * slip);
        any = true;
      }
    }
    return any;
  };
  return {
    rolled: metal,
    aim(at, down) { aimed = at && { at: within(at), down }; },
    tick(dt) {
      let time = Math.min(0.1, dt);
      const whole = time;
      let on = 0;
      while (time > 1e-5 && aimed) {
        const { at: [wx, wy], down } = aimed;
        const far = Math.hypot(wx - x, wy - y);
        if (far < 1e-3) break;
        const speed = down ? ROLLS : FREE;
        const go = Math.min(1, 0.4 / far, (time * speed) / far);
        const along = Math.abs(wx - x) * go;
        [x, y] = [x + (wx - x) * go, y + (wy - y) * go];
        if (down && along > 0 && press(along)) on += along;
        time -= (far * go) / speed;
      }
      cuts = whole > 0 ? Math.min(1, on / whole / ROLLS) : 0;
      if (on === 0) return;
      count();
      // The last bits of it go by themselves.
      if (left > 0 && 1 - left / CELLS >= FLAT_ENOUGH) {
        for (let cell = 0; cell < CELLS; cell++) thick[cell] = Math.min(thick[cell], RIGHT);
        [left, much] = [0, 0];
      }
    },
    get tool() { return { at: [x, y] as Spot, cuts }; },
    get part() { return Math.max(0, Math.min(1, 1 - much / all)); },
    get done() { return left === 0 && bad === 0; },
    get flaws() { return bad; },
    weld() {
      for (let cell = 0; cell < CELLS; cell++) if (thick[cell] < TOO_THIN) thick[cell] = 0;
      count();
    },
    says: null,
    metal: () => rolledText(metal, 0),
  };
}

function shearing(metal: Rolled): RollingHand {
  const { cut } = metal;
  let aimed: { at: Spot; down: boolean } | null = null;
  let [x, y, cuts] = [WIDE / 2, -3, 0];
  const isLeft = (mark: number): boolean => cut[mark].some((one) => one === 0);
  /** Which mark is under it. */
  const under = (at: number): number => MARKS.findIndex((mark, i) => isLeft(i) && Math.abs(mark - at) <= FINDS);
  return {
    rolled: metal,
    aim(at, down) { aimed = at && { at: within(at), down }; },
    tick(dt) {
      let time = Math.min(0.1, dt);
      cuts = 0;
      while (time > 1e-5 && aimed) {
        const { at: [ax, ay], down } = aimed;
        const mark = down ? under(ax) : -1;
        const on = mark >= 0 && Math.abs(MARKS[mark] - x) < 0.05;
        // (Onto the mark first, and then along it.)
        const [wx, wy] = mark < 0 ? [ax, ay] : [MARKS[mark], on ? ay : y];
        const far = Math.hypot(wx - x, wy - y);
        if (far < 1e-3) break;
        const speed = on ? SHEARS : FREE;
        const go = Math.min(1, 0.4 / far, (time * speed) / far);
        [x, y] = [x + (wx - x) * go, y + (wy - y) * go];
        const cell = Math.floor(y);
        if (on && cell >= 0 && cell < HIGH) [cut[mark][cell], cuts] = [1, 1];
        time -= (far * go) / speed;
      }
    },
    get tool() { return { at: [x, y] as Spot, cuts }; },
    get part() { return cut.reduce((sum, mark) => sum + mark.reduce((n, one) => n + one, 0), 0) / (MARKS.length * HIGH); },
    get done() { return !MARKS.some((_, i) => isLeft(i)); },
    flaws: 0,
    weld() { /* it finds its mark */ },
    says: null,
    metal: () => rolledText(metal, 1),
  };
}
