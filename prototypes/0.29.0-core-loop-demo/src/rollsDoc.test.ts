/**
 * 🧶 `rolls` in a room's doc (rollsDoc.ts): what is on the rolls of fabric that are here, for whoever comes in, however they got here.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { Knit } from './knit';
import { KNITS } from './knitTestKit';
import { noOre } from './ore';
import { rollOf } from './rolls';
import { ROLLS_KEPT, forgetRolls, tellOfRollsIn, tellRollsTo } from './rollsDoc';

const [PLAIN, STRIPES, ISLE] = KNITS;
const [plain, stripes, isle] = [PLAIN, STRIPES, ISLE].map(rollOf);
let doc: Y.Doc;
const said = (of = doc): Record<string, Knit> => of.getMap('rolls').toJSON() as Record<string, Knit>;
beforeEach(() => { doc = new Y.Doc(); });
/** Another game, that has not heard of any. */
async function game() {
  vi.resetModules();
  return { ...(await import('./rollsDoc')), ...(await import('./rolls')) };
}

it('is told of those that somebody brings, once, and tells others', async () => {
  tellOfRollsIn(doc, { ...noOre(), iron: 2, [isle]: 3 });
  expect(said()).toEqual({ [isle]: ISLE });
  const before = Y.encodeStateVector(doc);
  tellRollsTo(doc, [isle]);
  // (Nor of one that this game knows nothing of.)
  tellRollsTo(doc, ['rollaaaaaaaaaaaa']);
  expect(Y.encodeStateVector(doc)).toEqual(before);
  const other = await game();
  expect(other.knitOn(isle)).toBeNull();
  other.hearRollsOf(doc);
  expect([other.knitOn(isle), other.knitOn(stripes)]).toEqual([ISLE, null]);
  // One comes, and another one goes, in one go: there are as many as before.
  doc.transact(() => { doc.getMap('rolls').delete(isle); tellRollsTo(doc, [stripes]); });
  other.hearRollsOf(doc);
  expect(other.knitOn(stripes)).toEqual(STRIPES);
});

it('says nothing that is not so', async () => {
  for (const [key, value] of [[plain, ISLE], [stripes, 'x'], ['rollaaaaaaaaaaaa', PLAIN], ['odd', PLAIN]] as const) doc.getMap('rolls').set(key, value);
  const { hearRollsOf, knitOn } = await game();
  hearRollsOf(doc);
  expect([knitOn(plain), knitOn(stripes), knitOn('rollaaaaaaaaaaaa')]).toEqual([null, null, null]);
});

it('forgets those that lie nowhere here once there are very many', () => {
  tellRollsTo(doc, [plain, isle]);
  forgetRolls(doc, [plain]);
  expect(Object.keys(said())).toHaveLength(2);
  const many = Array.from({ length: ROLLS_KEPT }, (_, i) => rollOf({ ...ISLE, name: `NO ${i}` }));
  tellRollsTo(doc, many);
  expect(Object.keys(said())).toHaveLength(ROLLS_KEPT + 2);
  // (A few that lie nowhere may be in somebody's paws.)
  forgetRolls(doc, many.slice(10));
  expect(Object.keys(said())).toHaveLength(ROLLS_KEPT + 2);
  forgetRolls(doc, [plain, many[7]]);
  expect(Object.keys(said()).sort()).toEqual([plain, many[7]].sort());
});
