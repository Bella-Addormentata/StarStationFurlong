/**
 * 👻 Which pieces of a module that goes up (moduleBuildParts.ts draws it out of some hundred) belong to which of the parts that players fit by
 * hand (buildUnits.ts), so that the next part shows as a ghost right where it goes (Dorkmo, 2026-12-31: "A ghosted part could be displayed where
 * the next part need to be installed").
 *
 * The pieces of a step that are made of one material are shared out among the parts of that material, both in the order they go up in: so a
 * square tube is a whole rib of the frame. Where there are more parts than pieces, several go into the same one, and it is there with the last.
 *
 * Geometry only, nothing drawn. Pinned by fitPieces.test.ts.
 */

import { unitsOfSteps, type BuildUnit } from './buildUnits';
import type { BuildStepCost, MaterialKind } from './moduleBuild';
import type { BuildPart } from './moduleBuildParts';
import type { PartShape } from './moduleHullParts';

/** What a piece is made of, if its step takes that, and otherwise the first of the rest that it takes. */
const MADE_OF: Readonly<Partial<Record<PartShape, MaterialKind>>> = {
  beam: 'beam', ring: 'beam', port: 'beam', truss: 'beam', grate: 'plate', plate: 'plate', cap: 'plate', panel: 'plate', porthole: 'plate', window: 'plate', sidedoor: 'plate',
  blanket: 'insulation', pipe: 'copper', cable: 'copper', conduit: 'copper', antenna: 'copper', bellows: 'copper',
};
const REST: readonly MaterialKind[] = ['beam', 'plate', 'insulation', 'copper'];

export interface FitPieces {
  /** The pieces of a part, by their places in the list, in the order they go up in. */
  of(no: number): readonly number[];
  /** All the parts that go into a piece; none for the truss that only holds the frame up, and for a step that takes no materials. */
  into(piece: number): readonly number[];
}

const NONE: readonly number[] = [];

export function fitPieces(parts: ReadonlyArray<Pick<BuildPart, 'shape' | 'step' | 'jig'>>, steps: readonly Pick<BuildStepCost, 'hours' | 'needs'>[]): FitPieces {
  const units = unitsOfSteps(steps);
  const [of, into] = [new Map<number, number[]>(), new Map<number, number[]>()];
  const add = (to: Map<number, number[]>, key: number, value: number): void => {
    const list = to.get(key);
    if (list) list.push(value);
    else to.set(key, [value]);
  };
  steps.forEach(({ needs }, step) => {
    const takes = REST.filter((kind) => needs[kind] > 0);
    const mine = parts.flatMap((part, i) => (part.step === step && !part.jig ? [{ i, shape: part.shape }] : []));
    const madeOf = ({ shape }: { shape: PartShape }): MaterialKind | undefined => takes.find((kind) => kind === MADE_OF[shape]) ?? takes[0];
    for (const kind of takes) {
      const its = units.filter((unit: BuildUnit) => unit.step === step && unit.kind === kind);
      const own = mine.filter((piece) => madeOf(piece) === kind);
      // (A material that nothing there is made of goes into all of it.)
      const pieces = own.length > 0 ? own : mine;
      const [n, m] = [its.length, pieces.length];
      for (let k = 0; k < Math.max(n, m) && m > 0; k++) {
        const [unit, piece] = m >= n ? [its[Math.floor((k * n) / m)], pieces[k]] : [its[k], pieces[Math.floor((k * m) / n)]];
        add(of, unit.no, piece.i);
        add(into, piece.i, unit.no);
      }
    }
  });
  return { of: (no) => of.get(no) ?? NONE, into: (piece) => into.get(piece) ?? NONE };
}
