/**
 * 🤖 The robot dock's console (devices.ts createRobotDockUI): each press asks
 * again for the right to program the robot, which may have gone since the
 * screen was drawn.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { createRobotDockUI } from './devices';
import { bindRobotDoc, readRobotConfig, writeRobotConfig } from './robotDoc';

/** As much of an element as the console asks for, and what it hears. */
let press: Record<string, () => void>;
let panel: { innerHTML: string };

beforeEach(() => {
  bindRobotDoc(new Y.Doc());
  press = {};
  const button = (name: string, value = '1') => ({
    dataset: { [name]: value },
    addEventListener: (_: string, heard: () => void) => { press[name] = heard; },
  });
  const drawn = {
    innerHTML: '', style: {}, addEventListener: () => {}, remove: () => {},
    querySelector: (what: string) => (what === '[data-park]' ? button('park') : null),
    querySelectorAll: (what: string) =>
      what === '[data-routine]' ? [button('routine', 'idle')] : what === '[data-add]' ? [button('add', 'say')] : [],
  };
  panel = drawn;
  vi.stubGlobal('document', { createElement: () => drawn });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('leaves the robot as it is once the right to program it is gone', () => {
  const [parked, before] = [{ routine: 'serve', parked: true }, { routine: 'serve' }] as const;
  let may = true;
  const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => may });
  writeRobotConfig('d1', before);
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  press.park();
  expect(readRobotConfig('d1')).toEqual(parked);
  expect(panel.innerHTML).toContain('Program this dock');

  may = false; // with the screen open, and nothing to draw it again
  for (const name of ['park', 'routine', 'add']) press[name]();
  expect(readRobotConfig('d1')).toEqual(parked);
  expect(panel.innerHTML).toContain('Only the room owner can program this robot');
  ui.unmount();
});
