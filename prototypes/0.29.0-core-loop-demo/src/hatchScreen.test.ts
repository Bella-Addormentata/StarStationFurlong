/** 📺 What the screens of an AIRLOCK HATCH show (hatchScreen.ts), and that one gets to all of it by clicks and by the arrow keys. */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { LINES } from './airlock';
import { HATCH_DESK, farOff, seenWhole } from './hatchBuild';
import { HATCH_SCREEN, hatchButtons, hatchWords, isFirstAct, paintHatch, type HatchAct, type HatchView } from './hatchScreen';
import { buttonAt, nextButton } from './screenButtons';

const AT = { whyNot: null, suit: { air: 600, gas: 1 }, arms: false, away: null, line: 'rope' } as const;
const open: HatchView = { phase: 'space', air: 0, left: 0, never: null, others: [], isOutside: false, at: AT };
const view = ({ at, ...as }: Partial<Omit<HatchView, 'at'>> & { at?: Partial<NonNullable<HatchView['at']>> | null } = {}): HatchView => ({ ...open, ...as, at: at === null ? null : { ...AT, ...at } });
const lives = (is: HatchView): HatchAct[] => hatchButtons(is).filter(({ live }) => live).map(({ act }) => act);
/** What is written on it, by a canvas that draws nothing. */
function written(is: HatchView): string {
  const texts: string[] = [];
  paintHatch(new Proxy({}, { get: (_, key) => (key === 'fillText' ? (text: string) => { texts.push(text); } : () => undefined), set: () => true }) as CanvasRenderingContext2D, is);
  return texts.join(' | ');
}
const PICK = LINES.map((line): HatchAct => `line:${line}`);

it('pumps the air out, lets it in again, and lets somebody in a suit out', () => {
  expect(lives(view({ phase: 'air', air: 1 }))).toEqual(['out']);
  expect(lives(view({ phase: 'pumping', air: 0.5, left: 10 }))).toEqual(['in']);
  expect(written(view({ phase: 'pumping', air: 0.5, left: 10 }))).toContain('10 S TO GO');
  expect(lives(view())).toEqual(['in', ...PICK, 'go']);
  expect(lives(view({ at: { suit: null } }))).toEqual(['in']);
  expect(lives(view({ phase: 'filling', air: 0.2, left: 8 }))).toEqual(['out']);
});

it('outside it does the same, changes the line, and lets one in', () => {
  expect(lives(view({ isOutside: true }))).toEqual(['in', ...PICK, 'home']);
  expect(lives(view({ isOutside: true, phase: 'air', air: 1 }))).toEqual(['out', ...PICK, 'home']);
  // With somebody in there who has no suit on, the air stays in: the button says so.
  const bare = view({ isOutside: true, phase: 'air', air: 1, at: { whyNot: { without: ['Bo'] } } });
  expect([lives(bare), hatchButtons(bare)[0].label]).toEqual([[...PICK, 'home'], 'NO SUIT ON: BO']);
  expect(written(view({ isOutside: true, at: { line: 'hose', suit: { air: Infinity, gas: 0.42 } } }))).toMatch(/SUIT ON HOSE \| FUEL 42%/);
});

it('says in few words why somebody can’t go out', () => {
  for (const [at, why] of [[{ arms: true }, 'ARMS ARE FULL'], [{ away: 'moon' }, 'NOT ON THE MOON'], [{ away: 'flying' }, 'SHIP IS FLYING'], [{ line: 'free', suit: { air: 600, gas: 0 } }, 'NO FUEL']] as const) {
    const is = view({ at });
    expect([lives(is), hatchButtons(is).at(-1)!.label]).toEqual([['in', ...PICK], why]);
  }
  // With nothing to burn one can still go on a rope.
  expect(lives(view({ at: { suit: { air: 600, gas: 0 } } }))).toContain('go');
});

it('says why the pumps don’t run', () => {
  const is = (whyNot: NonNullable<HatchView['at']>['whyNot'], never: HatchView['never'] = null): string => written(view({ phase: 'air', air: 1, never, at: { whyNot } }));
  expect(is({ without: ['', 'Bo'] })).toContain('NO SUIT ON: YOU, BO');
  expect(is('power')).toContain('TOO LITTLE POWER');
  expect(is('big', 'big')).toMatch(/NO AIRLOCK.*MODULE TOO BIG: 6 × 6 M AT MOST/);
  expect(hatchButtons(view({ phase: 'air', air: 1, never: 'big', at: { whyNot: 'big' } }))).toEqual([]);
  // (Whoever only walks by learns that as well.)
  expect(written(view({ phase: 'air', air: 1, never: 'vat', at: null }))).toContain('CLONE VAT');
});

it('shows everybody how it stands, without a button', () => {
  const is = view({ at: null, others: ['Bo', 'Cy'] });
  expect(hatchButtons(is)).toEqual([]);
  expect(written(is)).toMatch(/OPEN TO SPACE.*0%.*INNER DOORS \| LOCKED \| HATCH \| OPEN.*OUTSIDE: BO, CY/);
  expect(hatchWords(view({ others: ['Bo'] }), 'go')).toBe('Air 0%, inner doors locked, hatch open, suit air 10 MIN, fuel 100%, on: TETHER, outside: Bo, selected: GO OUTSIDE');
});

it('each button is on the glass, over no other one, and the arrow keys come to all that work', () => {
  for (const is of [view(), view({ phase: 'air', air: 1 }), view({ isOutside: true }), view({ at: { arms: true } })]) {
    const all = hatchButtons(is);
    for (const [i, b] of all.entries()) {
      expect([b.x >= 0, b.y >= 47, b.x + b.w <= HATCH_SCREEN.w, b.y + b.h <= HATCH_SCREEN.h]).toEqual([true, true, true, true]);
      expect(buttonAt(all, b.x + b.w / 2, b.y + b.h / 2)).toBe(b);
      for (const c of all.slice(i + 1)) expect(b.x + b.w <= c.x || c.x + c.w <= b.x || b.y + b.h <= c.y || c.y + c.h <= b.y).toBe(true);
    }
    const seen = new Set<HatchAct>();
    const next = [nextButton(all, null, 'down', isFirstAct)!];
    while (next.length > 0) {
      const at = next.pop()!;
      if (seen.has(at)) continue;
      seen.add(at);
      for (const key of ['left', 'right', 'up', 'down'] as const) next.push(nextButton(all, at, key)!);
    }
    expect([...seen].sort()).toEqual(lives(is).sort());
  }
});

it('one sees all of it, on a phone that is held upright, too, and beside the door where there is room', () => {
  const { x, y, z, w, aside } = HATCH_DESK;
  const height = (w * HATCH_SCREEN.h) / HATCH_SCREEN.w;
  for (const turned of [0, Math.PI / 2]) {
    const about = (px: number, pz: number): THREE.Vector3 => new THREE.Vector3(px, y, pz).applyAxisAngle(new THREE.Vector3(0, 1, 0), turned);
    for (const aspect of [1.78, 1, 0.46]) {
      const { eye, anchor } = seenWhole({ eye: about(x - aside, z + 0.95), anchor: about(x - aside, z) }, aspect);
      const camera = new THREE.PerspectiveCamera(50, aspect, 0.01, 10);
      camera.position.copy(eye);
      camera.lookAt(anchor);
      camera.updateMatrixWorld();
      const at = (sx: number, sy: number): THREE.Vector3 => about(x + (sx * w) / 2, z).setY(y + (sy * height) / 2).project(camera);
      for (const [sx, sy] of [[-1, -1], [1, 1]]) for (const v of [at(sx, sy).x, at(sx, sy).y]) expect(Math.abs(v)).toBeLessThanOrEqual(0.97);
      expect(at(0, 0).x).toBeCloseTo(aspect > 1.5 ? aside / (eye.distanceTo(anchor) * Math.tan(THREE.MathUtils.degToRad(25)) * aspect) : at(0, 0).x, 6);
      if (aspect < 0.5) expect(Math.abs(at(0, 0).x)).toBeLessThan(0.05);
    }
  }
  expect(farOff(0.4, 50, 0.4, 0.7)).toBeGreaterThan(farOff(0.4, 50, 2, 0.7));
});
