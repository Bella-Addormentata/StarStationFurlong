/**
 * 🧵 The garments that every SEWING BENCH and SEW-CAD come with (garment.ts), for whoever has drawn none, or wants to begin
 * with one.
 *
 * Pure. Pinned by cutEditor.test.ts.
 */

import type { Named } from './crates';
import { nest, type Cut, type Shape } from './garment';

export const READY = {
  SWEATER: { length: 4, hem: 0, sleeve: 6, cuff: 0, neck: 1, vee: 0, wide: 1, collar: 0 },
  VEST: { length: 4, hem: 1, sleeve: 0, cuff: 0, neck: 3, vee: 1, wide: 1, collar: 0 },
  DRESS: { length: 8, hem: 4, sleeve: 0, cuff: 0, neck: 2, vee: 0, wide: 1, collar: 0 },
  'CROP TEE': { length: 1, hem: 2, sleeve: 1, cuff: 1, neck: 1, vee: 0, wide: 2, collar: 0 },
} as const satisfies Record<string, Shape>;
export type ReadyCut = keyof typeof READY;
export const READY_NAMES = Object.keys(READY) as ReadyCut[];

const MAKER: Named = { key: 'pattern', name: 'the bench' };
export const isReady = ({ by }: Pick<Cut, 'by'>): boolean => by.key === MAKER.key;

let made: Cut[] | null = null;
/** All of them, with their pieces laid out. */
export const readyCuts = (): readonly Cut[] => (made ??= READY_NAMES.map((name) => ({ name, by: MAKER, shape: READY[name], lay: nest(READY[name])! })));
