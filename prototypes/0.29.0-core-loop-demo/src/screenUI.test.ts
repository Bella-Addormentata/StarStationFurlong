/** 🖥 The player at a screen in the room (screenUI.ts): clicks and keys press its buttons, and a click beside it steps back. */
import type * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import type { MachineScreen } from './machineScreen';
import type { ScreenButton } from './screenButtons';
import { screenUI, type ScreenUI } from './screenUI';

type Act = 'a' | 'b';
const button = (act: Act, x: number, live = true): ScreenButton<Act> => ({ act, label: act, live, x, y: 0, w: 10, h: 10 });
/** An element that keeps what listens to it. */
const element = () => {
  const on: Record<string, (e: unknown) => void> = {};
  return { on, style: {}, textContent: '', setAttribute() {}, focus() {}, remove() {}, addEventListener: (type: string, does: (e: unknown) => void) => { on[type] = does; } };
};
let made: Array<ReturnType<typeof element>> = [];
let keys: ((e: unknown) => void) | null = null;
let [now, buttons]: [number, ScreenButton<Act>[]] = [0, []];
const [press, leave, painted] = [vi.fn(), vi.fn(), vi.fn()];
let ui: ScreenUI;
/** Where the pointer is on the glass; null beside it. */
const click = (x: number | null): void => made[0].on.click({ x, stopPropagation() {} });
const key = (name: string, target: unknown = null): boolean => {
  let ours = false;
  keys?.({ key: name, target, preventDefault: () => { ours = true; }, stopImmediatePropagation() {} });
  return ours;
};
beforeEach(() => {
  [made, now, buttons] = [[], 1000, [button('a', 0), button('b', 20)]];
  for (const mock of [press, leave, painted]) mock.mockReset();
  vi.stubGlobal('document', { body: 'body', getElementById: () => null, createElement: () => { const one = element(); made.push(one); return one; } });
  vi.stubGlobal('window', { addEventListener: (_: string, does: typeof keys) => { keys = does; }, removeEventListener: () => { keys = null; } });
  vi.stubGlobal('performance', { now: () => now });
  const screen: MachineScreen = { paint: painted, pick: (ray) => { const { x } = ray as unknown as { x: number | null }; return x === null ? null : { x, y: 5 }; } };
  ui = screenUI<Act>({ id: 'one', label: '', strip: '', screen, buttons: () => buttons, paint() {}, words: (focus) => `at ${focus}`, press, leave, ray: (e) => e as unknown as THREE.Raycaster });
  ui.mount({ append() {} } as unknown as HTMLElement);
});

it('a click presses what works, and beside the glass it steps back', () => {
  buttons = [button('a', 0), button('b', 20, false)];
  click(5);
  expect(press.mock.calls).toEqual([['a']]);
  now += 1000;
  for (const x of [25, 15]) click(x);
  expect([press.mock.calls.length, leave.mock.calls.length]).toEqual([1, 0]);
  click(null);
  expect(leave).toHaveBeenCalledTimes(1);
});

it('a double click presses once: what comes in place of a button is not pressed with it', () => {
  click(5);
  now += 200;
  click(5);
  expect(press).toHaveBeenCalledTimes(1);
  now += 500;
  click(5);
  expect(press).toHaveBeenCalledTimes(2);
});

it('the arrow keys and Enter do it as well, others pass through', () => {
  expect([key('Enter'), key('w'), key('ArrowRight', 'a field'), key('ArrowRight')]).toEqual([false, false, false, true]);
  key('ArrowRight');
  expect([made[2].textContent, key(' ')]).toEqual(['at b', true]);
  expect(press.mock.calls).toEqual([['b']]);
  // (It is gone: the keyboard goes to one that is there.)
  buttons = [button('a', 0)];
  ui.update(1);
  expect(made[2].textContent).toBe('at a');
});

it('goes on painting, until they step back', () => {
  painted.mockClear();
  for (let i = 0; i < 10; i++) ui.update(0.1);
  expect(painted.mock.calls.length).toBeGreaterThanOrEqual(3);
  ui.unmount();
  painted.mockClear();
  ui.update(1);
  expect([keys, painted.mock.calls.length]).toEqual([null, 0]);
});
