/**
 * ⚙️ The FABRIC CUTTER in words (cutterPanel.ts).
 */
import { expect, it } from 'vitest';
import { cutterPanelHtml, type CutterState } from './cutterPanel';
import { readyCuts } from './cuts';
import { PATTERNS } from './knitting';
import { cutBy, noStage, type Sewing } from './sewing';

const [cut] = readyCuts();
const sewing: Sewing = { by: { key: 'bo', name: 'Bo <b>' }, at: 1, roll: 'crate-a', knit: PATTERNS[1], cut };
const on = { sewing, stage: { ...noStage(1), cutter: { id: 'cutter', at: 1000 } } };
const state = (over: Partial<CutterState> = {}): CutterState => ({ on: null, own: false, mayStop: false, now: 1000, waits: [], bench: null, benches: 0, picture: () => 'pic', ...over });
const words = (over: Partial<CutterState>): string => cutterPanelHtml(state(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const presses = (over: Partial<CutterState>): string[] => [...cutterPanelHtml(state(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

it('says what it takes, and cuts out what of the player’s waits', () => {
  expect(words({})).toMatch(/^⚙️ FABRIC CUTTER .* There is no SEWING BENCH in this room\./);
  expect(words({ benches: 2 })).toContain('Nothing of yours waits for it');
  expect([presses({ benches: 1 }), presses({ benches: 1, bench: 'bench' }), presses({ benches: 1, waits: [{ bench: 'bench', on }] })]).toEqual([[], ['go:bench'], ['cut:bench']]);
});

it('says what it is at, whose that is, and who may stop it', () => {
  expect(words({ on })).toMatch(/IT CUTS OUT BO &lt;B&gt;’S SWEATER FRONT 2 min to go/);
  expect(words({ on, own: true, now: 1000 + cutBy(sewing, on.stage, 1000)!.left - 5000 })).toMatch(/YOUR SWEATER RIGHT SLEEVE 5 s to go/);
  expect([presses({ on }), presses({ on, mayStop: true }), presses({ on, mayStop: true, now: 9e9 })]).toEqual([[], ['off'], []]);
});
