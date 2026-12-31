/**
 * 🪢 A rope or a hose in space: points in a row that keep their distance and drift on, held at both ends (walkView.ts draws it).
 *
 * Pure. Pinned by walkTick.test.ts.
 */

import type { V3 } from './spacewalk';

const POINTS = 30;
/** How much straighter it gets each time. */
const STIFF = 0.25;
/** How much of its drift is left after a second. */
const KEEPS = 0.55;

export class RopeLine {
  /** Where it is, x, y and z for each point. */
  readonly at = new Float32Array(POINTS * 3);
  private readonly was = new Float32Array(POINTS * 3);

  /** It lies straight at first. */
  constructor(from: V3, to: V3, private readonly slack = 1.06) {
    for (let i = 0; i < POINTS; i++) {
      const k = i / (POINTS - 1);
      this.at.set([from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, from.z + (to.z - from.z) * k], i * 3);
    }
    this.was.set(this.at);
  }

  /** A moment later: from the reel, which gives out as much as it takes, to whoever it is tied to. `far`: how far a spot is from the
   *  station, 0 inside it; it stays that much out of it. */
  step(from: V3, to: V3, dt: number, far?: (p: V3) => number): void {
    const { at, was } = this;
    const keep = KEEPS ** dt;
    for (let i = 3; i < at.length - 3; i++) {
      const v = (at[i] - was[i]) * keep;
      was[i] = at[i];
      at[i] += Math.max(-0.4, Math.min(0.4, v));
    }
    const piece = ((Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) + 0.4) * this.slack) / (POINTS - 1);
    for (let round = 0; round < 10; round++) {
      at.set([from.x, from.y, from.z], 0);
      at.set([to.x, to.y, to.z], at.length - 3);
      for (let a = 0; a < at.length - 3; a += 3) {
        const [dx, dy, dz] = [at[a + 3] - at[a], at[a + 4] - at[a + 1], at[a + 5] - at[a + 2]];
        const long = Math.hypot(dx, dy, dz);
        if (long < 1e-6) continue;
        // (A rope pulls, and pushes only a little.)
        const k = ((long - piece) / long) * (long > piece ? 0.5 : 0.08);
        if (a > 0) {
          at[a] += dx * k;
          at[a + 1] += dy * k;
          at[a + 2] += dz * k;
        }
        if (a + 3 < at.length - 3) {
          at[a + 3] -= dx * k;
          at[a + 4] -= dy * k;
          at[a + 5] -= dz * k;
        }
      }
    }
    // It would rather be straight.
    for (let i = 3; i < at.length - 3; i++) at[i] += ((at[i - 3] + at[i + 3]) / 2 - at[i]) * STIFF;
    if (!far) return;
    for (let a = 3; a < at.length - 3; a += 3) {
      // (The reel is on the hull, and in the ring of a docking port even a little way in.)
      if (Math.hypot(at[a] - from.x, at[a + 1] - from.y, at[a + 2] - from.z) > 1.2) this.keepOut(a, far);
    }
  }

  private keepOut(a: number, far: (p: V3) => number): void {
    const { at, was } = this;
    const p = { x: at[a], y: at[a + 1], z: at[a + 2] };
    if (far(p) > 0.12) return;
    // Up or down out of it, whichever is nearer.
    for (const by of [0.3, 0.6, 1.2, 2.4, 4]) {
      for (const y of [p.y + by, p.y - by]) {
        if (far({ ...p, y }) <= 0.12) continue;
        at[a + 1] = p.y + (y - p.y) * 0.5;
        was[a + 1] = at[a + 1];
        return;
      }
    }
  }
}
