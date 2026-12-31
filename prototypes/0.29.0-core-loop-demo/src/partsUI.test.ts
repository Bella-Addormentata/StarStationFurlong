/** 🖐️ The player at a thing that they work by its parts (partsUI.ts): clicks and keys work them, and a click beside it steps back. */
import type * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { partsUI, type PartsUI, type ThingPart } from './partsUI';

type Act = 'a' | 'b';
const part = (act: Act, x: number, why: string | null = null): ThingPart<Act> => ({ act, label: `DO ${act}`, why, x, y: 0, w: 10, h: 10 });
/** An element that keeps what listens to it. */
const element = () => {
  const on: Record<string, (e: unknown) => void> = {};
  return { on, style: {} as Record<string, string>, textContent: '', setAttribute() {}, focus() {}, remove() {}, addEventListener: (type: string, does: (e: unknown) => void) => { on[type] = does; } };
};
let made: Array<ReturnType<typeof element>> = [];
let keys: ((e: unknown) => void) | null = null;
let [now, parts]: [number, ThingPart<Act>[]] = [0, []];
const [work, leave, show, point] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
let ui: PartsUI;
/** On that part, on something else of the thing (null), or beside it. */
const click = (on?: Act | null): void => made[0].on.click({ on, stopPropagation() {} });
const move = (on?: Act | null): void => made[0].on.pointermove({ on });
const says = (): string => made[1].textContent;
const key = (name: string, target: unknown = null): boolean => {
  let ours = false;
  keys?.({ key: name, target, preventDefault: () => { ours = true; }, stopImmediatePropagation() {} });
  return ours;
};
beforeEach(() => {
  [made, now, parts] = [[], 1000, [part('a', 0), part('b', 20)]];
  for (const mock of [work, leave, show, point]) mock.mockReset();
  vi.stubGlobal('document', { body: 'body', getElementById: () => null, createElement: () => { const one = element(); made.push(one); return one; } });
  vi.stubGlobal('window', { addEventListener: (_: string, does: typeof keys) => { keys = does; }, removeEventListener: () => { keys = null; } });
  vi.stubGlobal('performance', { now: () => now });
  ui = partsUI<Act>({
    id: 'one', label: '', strip: 'A THING', parts: () => parts, pick: (ray) => (ray as unknown as { on?: Act | null }).on, point, show,
    words: (focus) => `at ${focus}`, work, leave, ray: (e) => e as unknown as THREE.Raycaster,
  });
  ui.mount({ append() {} } as unknown as HTMLElement);
});

it('says what the part does that is pointed at, or why it doesn’t', () => {
  parts = [part('a', 0), part('b', 20, 'NOT NOW')];
  expect(says()).toBe('A THING');
  move('a');
  expect([says(), made[0].style.cursor, point.mock.calls.at(-1)]).toEqual(['DO a', 'pointer', ['a']]);
  move('b');
  expect(says()).toBe('DO b: NOT NOW');
  move();
  expect([says(), point.mock.calls.at(-1)]).toEqual(['A THING', [null]]);
});

it('a click works what can be worked, and beside the thing it steps back', () => {
  parts = [part('a', 0), part('b', 20, 'NOT NOW')];
  click('a');
  expect(work.mock.calls).toEqual([['a']]);
  now += 1000;
  // (A finger that never pointed at it reads why, too.)
  click('b');
  expect([work.mock.calls.length, says()]).toEqual([1, 'DO b: NOT NOW']);
  click(null);
  expect([leave.mock.calls.length, says()]).toEqual([0, 'A THING']);
  click();
  expect(leave).toHaveBeenCalledTimes(1);
});

it('a double click works it once: the second would undo that', () => {
  click('a');
  now += 200;
  click('a');
  expect(work).toHaveBeenCalledTimes(1);
  now += 500;
  click('a');
  expect(work).toHaveBeenCalledTimes(2);
});

it('the arrow keys and Enter do it as well, others pass through', () => {
  expect([key('Enter'), key('w'), key('ArrowRight', 'a field'), key('ArrowRight')]).toEqual([false, false, false, true]);
  key('ArrowRight');
  expect([made[2].textContent, says(), key(' ')]).toEqual(['at b', 'DO b', true]);
  expect(work.mock.calls).toEqual([['b']]);
  // (It is out of reach now.)
  parts = [part('a', 0)];
  ui.update(1);
  expect([made[2].textContent, says()]).toEqual(['at null', 'A THING']);
});

it('goes on showing how it is, until they step back', () => {
  show.mockClear();
  for (let i = 0; i < 10; i++) ui.update(0.1);
  expect(show.mock.calls.length).toBeGreaterThanOrEqual(3);
  ui.unmount();
  show.mockClear();
  ui.update(1);
  expect([keys, show.mock.calls.length, point.mock.calls.at(-1)]).toEqual([null, 0, [null]]);
});
