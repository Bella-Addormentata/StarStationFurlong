/**
 * ✂️ The SEWING BENCH in words (sewingPanel.ts), and from where the player looks at their work (sewingUI.ts).
 */
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';

vi.hoisted(() => { (globalThis as { window?: unknown }).window ??= { addEventListener: () => {}, location: { search: '' } }; });
import { FOCUS_FOV } from './deviceFocus';
import { readyCuts } from './cuts';
import { KNIT_H, KNIT_W } from './knit';
import { KNITS } from './knitTestKit';
import { rollOf } from './rolls';
import { MAT_AT, STITCH_AT, TOP } from './sewingBuild';
import { cutBy, nextOf, noStage, seamsOf, type Sewing, type Stage } from './sewing';
import { piecesOf } from './garment';
import { sewRefusal, sewingPanelHtml, workBarHtml, type SewingState } from './sewingPanel';
import { regionOf, workView } from './sewingUI';

const [ann, bo] = [{ key: 'ann', name: 'Ann' }, { key: 'bo', name: 'Bo <b>' }];
const cuts = readyCuts().map((cut, i) => ({ id: `own${i}`, cut }));
const [sweater] = readyCuts();
const sewing: Sewing = { by: bo, at: 1, roll: 'crate-a', knit: KNITS[1], cut: sweater };
const all = piecesOf(sweater.shape);
const [ONE, TWO] = [KNITS[1], KNITS[2]].map(rollOf);
const state = (over: Partial<SewingState> = {}): SewingState => ({ on: null, own: false, now: 0, blocked: null, mayStop: false, sure: false, rolls: [], roll: null, cuts, sewn: null, notOn: null, level: 0, shears: false, refused: '', picture: () => 'pic', ...over });
const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const presses = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

it('without a roll it says where one comes from, and with one what can be made of that', () => {
  const bare = sewingPanelHtml(state());
  expect([presses(bare), words(bare).includes('You have no fabric with you. Take a roll off a pile or out of a crate, and carry it here in your paws.')]).toEqual([[], true]);
  const rolls = [{ id: ONE, knit: KNITS[1] }, { id: TWO, knit: { ...KNITS[2], name: '<i>' } }];
  const html = sewingPanelHtml(state({ rolls, roll: TWO }));
  expect(presses(html)).toEqual([`roll:${ONE}`, `roll:${TWO}`, ...cuts.map(({ id }) => `sew:${id}`)]);
  expect([html.includes('<i>'), words(html).includes('Draw one of your own with SEW-CAD')]).toEqual([false, true]);
  // The player's own first; and none of it whose pieces are on one another.
  const own = { id: 'mine', cut: { ...sweater, by: ann, name: 'MINE' } };
  const crooked = { id: 'odd', cut: { ...own.cut, lay: { ...sweater.lay, left: sweater.lay.right } } };
  const more = sewingPanelHtml(state({ rolls, roll: ONE, cuts: [own, crooked, ...cuts] }));
  expect(presses(more).slice(2, 4)).toEqual(['sew:mine', 'sew:own0']);
  expect(words(more)).toMatch(/YOUR GARMENTS MINE ✂️ MAKE IT MINE Not all of its pieces can be cut out as they lie.* IT COMES WITH SWEATER/);
});

it('says who is at work on it, how far that is, and lets who may clear it do so at the second press', () => {
  const stage: Stage = { ...noStage(1), cut: ['front', 'back'] };
  const html = sewingPanelHtml(state({ on: { sewing, stage } }));
  expect(words(html)).toMatch(/BO &lt;B&gt; IS AT WORK ON SWEATER .*2 \/ 8/);
  expect(presses(html)).toEqual([]);
  expect(presses(sewingPanelHtml(state({ on: { sewing, stage }, mayStop: true })))).toEqual(['off']);
  expect(words(sewingPanelHtml(state({ on: { sewing, stage }, mayStop: true, sure: true })))).toContain('PRESS AGAIN: ONLY WHAT IT IS MADE OF IS LEFT THEN');
  const done = { sewing, stage: { ...stage, cut: all, sewn: 4 } };
  expect(words(sewingPanelHtml(state({ on: done, own: true, mayStop: true, blocked: 'there is no floor' })))).toMatch(/YOU ARE AT WORK .* Done\. Its box can’t be put down yet: there is no floor\.$/);
});

it('⚙️ says how far a FABRIC CUTTER is with it, and lets its maker take over', () => {
  const on = { sewing, stage: { ...noStage(1), cutter: { id: 'cutter', at: 1000 } } };
  const { left } = cutBy(sewing, on.stage, 1000)!;
  const html = sewingPanelHtml(state({ on, own: true, now: 1000, mayStop: true }));
  expect(words(html)).toMatch(/0 \/ 8 ⚙️ The FABRIC CUTTER is at it, 2 min to go\./);
  expect(presses(html)).toEqual(['hand', 'off']);
  expect(words(sewingPanelHtml(state({ on, now: 1000 + left - 4000 })))).toMatch(/3 \/ 8 .* 4 s to go/);
  expect(presses(sewingPanelHtml(state({ on, now: 1000 })))).toEqual([]);
});

it('🔧 says what the shears in the trunk do, for whoever begins something', () => {
  const says = (over: Partial<SewingState>): boolean => words(sewingPanelHtml(state(over))).includes('TAILOR’S SHEARS in the trunk your scissors go only half as far astray.');
  expect([says({}), says({ shears: true }), says({ shears: true, on: { sewing, stage: noStage(1) } })]).toEqual([false, true, false]);
});

it('offers to put on what was just sewn, and says why that isn’t so', () => {
  const sewn = { cut: sweater, knit: KNITS[1], by: ann };
  expect(presses(sewingPanelHtml(state({ sewn })))).toEqual(['wear', 'more']);
  expect(words(sewingPanelHtml(state({ sewn, notOn: 'clothes' })))).toContain('12 clothes');
  for (const why of ['coming', 'gone', 'busy', 'no roll', 'crooked', 'unsaved'] as const) expect(sewRefusal(why)).toMatch(/\.$/);
});

it('the bar says what is next, and how', () => {
  const plain = { lost: false, begun: false, again: false, cutter: false, sure: false };
  const bar = (stage: Stage, over = {}): string => words(workBarHtml({ sewing, stage }, { ...plain, ...over }));
  expect(bar(noStage(1))).toMatch(/^✂️ CUT OUT: FRONT 1 OF 8 Press on its chalk line/);
  expect(bar(noStage(1), { begun: true })).toContain('Go on around it');
  expect(bar(noStage(1), { begun: true, lost: true })).toContain('The scissors wait where you left the line');
  expect(bar({ ...noStage(1), cut: all, sewn: 2 })).toMatch(/^🪡 SEW: LEFT SLEEVE 7 OF 8 .*from hole to hole/);
  expect([bar(noStage(1), { sure: true }), bar({ ...noStage(1), cut: ['front'] }, { sure: true })]).toEqual([expect.stringContaining('the roll lies beside the bench again then'), expect.stringContaining('only what it is made of is left then')]);
  // (A machine cuts, and doesn't sew.)
  expect([presses(workBarHtml({ sewing, stage: noStage(1) }, { ...plain, cutter: true })), presses(workBarHtml({ sewing, stage: { ...noStage(1), cut: all } }, { ...plain, cutter: true }))]).toEqual([['cutter', 'later', 'off'], ['later', 'off']]);
  expect(presses(workBarHtml({ sewing, stage: noStage(1) }, { ...plain, again: true }))).toEqual(['again', 'later', 'off']);
});

it('all of what is worked on is to be seen under the bar, in a wide window and on a phone', () => {
  const spots: Array<[number, number]> = [];
  for (const [w, h] of [[1280, 720], [1920, 1080], [900, 900], [390, 844]]) {
    const cam = new THREE.PerspectiveCamera(FOCUS_FOV, w / h, 0.01, 50);
    const steps: Stage[] = [noStage(1), ...seamsOf(sweater.shape).map((_, sewn): Stage => ({ ...noStage(1), cut: all, sewn }))];
    for (const stage of steps) {
      const next = nextOf(sewing, stage)!;
      const { eye, look } = workView(w / h, regionOf(sweater.shape, next));
      cam.position.set(eye.x, eye.y, eye.z);
      cam.lookAt(look.x, look.y, look.z);
      cam.updateMatrixWorld();
      const on: ReadonlyArray<readonly [number, number]> = 'cut' in next ? [[0, 0], [KNIT_W, 0], [0, KNIT_H], [KNIT_W, KNIT_H]] : 'line' in next ? [] : next.sew.holes.map(([x, y]) => [x + KNIT_W / 2, y + KNIT_H / 2] as const);
      for (const [x, y] of on) {
        const at = new THREE.Vector3(MAT_AT.x - (x - KNIT_W / 2) * STITCH_AT, TOP, MAT_AT.z - (y - KNIT_H / 2) * STITCH_AT).project(cam);
        spots.push([(at.x + 1) / 2 * w, (1 - at.y) / 2 * h]);
        expect([Math.abs(at.x) < 1, at.y > -1]).toEqual([true, true]);
        // (The bar is about 80 px high on a wide window; it wraps on a narrow one, where there is much room over the mat.)
        expect(spots.at(-1)![1]).toBeGreaterThan(w > 600 ? 84 : 150);
      }
    }
  }
});
