/**
 * 🌀 The metal in a LATHE as it is to be seen (latheBuild.ts): a body around the machine's axis, as far out as it is at each place
 * (turning.ts), and as wide open inside. While somebody drills or bores it, it is cut open along its middle, so that they see what they do.
 *
 * It lies along x, its chuck end at 0 and the rest towards −x, and its nearer side towards −z.
 */

import * as THREE from 'three';
import { METAL } from './metalLook';
import { LONG, OVER, PLACES, UNDER, placeAt, type Turned, type TurningStep } from './turning';

const AROUND = 40;
const COLUMNS = AROUND + 1;
const [OUTER, INNER, END, CUT] = [0, PLACES * COLUMNS, 2 * PLACES * COLUMNS, 2 * PLACES * COLUMNS + 2 * COLUMNS];
const ALL = CUT + 4 * PLACES;

const quads = (): number[] => {
  const index: number[] = [];
  for (let i = 0; i < PLACES - 1; i++) {
    for (let j = 0; j < AROUND; j++) {
      const [a, b, c, d] = [i * COLUMNS + j, i * COLUMNS + j + 1, (i + 1) * COLUMNS + j, (i + 1) * COLUMNS + j + 1];
      index.push(OUTER + a, OUTER + b, OUTER + c, OUTER + c, OUTER + b, OUTER + d, INNER + a, INNER + c, INNER + b, INNER + b, INNER + c, INNER + d);
    }
    // Where it is cut open, on the nearer side and on the other: [inside, outside] of each.
    const [near, far] = [CUT + 4 * i, CUT + 4 * i + 2];
    index.push(near, near + 1, near + 4, near + 4, near + 1, near + 5, far, far + 4, far + 1, far + 1, far + 4, far + 5);
  }
  for (let j = 0; j < AROUND; j++) index.push(END + 2 * j, END + 2 * j + 1, END + 2 * j + 2, END + 2 * j + 2, END + 2 * j + 1, END + 2 * j + 3);
  return index;
};

export interface TurnedShape {
  geometry: THREE.BufferGeometry;
  /** Show it like this, `size` m for each half of a block's thickness, `share` of its length. `step`: which step somebody is at just now. */
  show(metal: Turned, size: number, share?: number, step?: TurningStep | null): void;
}

export function createTurnedShape(): TurnedShape {
  const [at, normal, color] = [new Float32Array(3 * ALL), new Float32Array(3 * ALL), new Float32Array(3 * ALL)];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setIndex(quads());
  const tints = Object.fromEntries(Object.entries({ ...METAL, inside: 0x7d726b, cut: 0xaab6c2 }).map(([name, hex]) => [name, new THREE.Color(hex)])) as Record<keyof typeof METAL | 'inside' | 'cut', THREE.Color>;
  const put = (v: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, { r, g, b }: THREE.Color): void => {
    at.set([x, y, z], 3 * v);
    normal.set([nx, ny, nz], 3 * v);
    color.set([r, g, b], 3 * v);
  };
  return {
    geometry,
    show({ out, hole }, size, share = 1, step = null) {
      const open = step?.does === 'bore' || step?.does === 'drill';
      const [from, sweep] = open ? [Math.PI / 2, Math.PI] : [0, 2 * Math.PI];
      /** Where they are at work it says how that is there. */
      const told = (i: number, inner: boolean): THREE.Color | null => {
        if (!step || step.does === 'drill' || inner !== open || placeAt(i) < step.from - LONG / PLACES) return null;
        const over = open ? step.line(placeAt(i)) - hole[i] : out[i] - step.line(placeAt(i));
        return over < -UNDER ? tints.deep : over <= OVER ? tints.good : step.does === 'roll' ? tints.hot : null;
      };
      const slope = (face: Float32Array, i: number): number => (face[Math.min(PLACES - 1, i + 1)] - face[Math.max(0, i - 1)]) / (placeAt(Math.min(PLACES - 1, i + 1)) - placeAt(Math.max(0, i - 1)));
      for (let i = 0; i < PLACES; i++) {
        const x = -placeAt(i) * size * share;
        const [outside, inside] = [told(i, false) ?? (out[i] > 0.995 ? tints.rough : tints.bright), told(i, true)];
        for (const [first, face, side, tint] of [[OUTER, out, 1, outside], [INNER, hole, -1, inside ?? tints.inside]] as const) {
          const steep = slope(face, i);
          const long = side / Math.hypot(steep, 1);
          for (let j = 0; j < COLUMNS; j++) {
            const turn = from + (sweep * j) / AROUND;
            const [c, s] = [Math.cos(turn), -Math.sin(turn)];
            put(first + i * COLUMNS + j, x, face[i] * size * c, face[i] * size * s, steep * long, c * long, s * long, tint);
          }
        }
        // (Closed, there is nothing cut: all of it lies in the middle.)
        const [near, far] = open ? [-size, size] : [0, 0];
        put(CUT + 4 * i, x, 0, hole[i] * near, 0, 1, 0, inside ?? tints.cut);
        put(CUT + 4 * i + 1, x, 0, out[i] * near, 0, 1, 0, tints.cut);
        put(CUT + 4 * i + 2, x, 0, hole[i] * far, 0, 1, 0, inside ?? tints.cut);
        put(CUT + 4 * i + 3, x, 0, out[i] * far, 0, 1, 0, tints.cut);
      }
      const [last, x] = [PLACES - 1, -LONG * size * share];
      for (let j = 0; j < COLUMNS; j++) {
        const turn = from + (sweep * j) / AROUND;
        const [c, s] = [Math.cos(turn), -Math.sin(turn)];
        put(END + 2 * j, x, hole[last] * size * c, hole[last] * size * s, -1, 0, 0, tints.bright);
        put(END + 2 * j + 1, x, out[last] * size * c, out[last] * size * s, -1, 0, 0, out[last] > 0.995 ? tints.rough : tints.bright);
      }
      for (const name of ['position', 'normal', 'color']) geometry.getAttribute(name).needsUpdate = true;
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x / 2, 0, 0), LONG * size);
    },
  };
}
