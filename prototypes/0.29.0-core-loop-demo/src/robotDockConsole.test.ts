/**
 * 🤖 The robot dock's console (devices.ts createRobotDockUI): each press asks
 * again for the right to program the robot, which may have gone since the
 * screen was drawn. ⛏️ And a mining robot's: the ore out of its hopper.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { setRoomStateArrivedCheck } from './croupier';
import { createRobotDockUI, tendMiners } from './devices';
import { bindOreDoc } from './oreDoc';
import { readPack } from './orePack';
import { bindRobotDigDoc, diggerAt, tendRobotDig } from './robotDigDoc';
import { bindRobotDoc, readRobotConfig, subscribeRobot, writeRobotConfig } from './robotDoc';

/** As much of an element as the console asks for, and what it hears. */
let press: Record<string, () => void>;
let panel: { innerHTML: string };
/** The part of it that is redrawn on its own, and a press in there. */
let work: { innerHTML: string };
let pressIn: (dataset: Record<string, string>) => void;

beforeEach(() => {
  bindRobotDoc(new Y.Doc());
  press = {};
  const button = (name: string, value = '1') => ({
    dataset: { [name]: value },
    addEventListener: (_: string, heard: () => void) => { press[name] = heard; },
  });
  work = { innerHTML: '', style: {} } as typeof work;
  const drawn = {
    innerHTML: '', style: {}, remove: () => {},
    addEventListener: (_: string, heard: (e: unknown) => void) => {
      pressIn = (dataset) => heard({ stopPropagation: () => {}, target: { closest: () => ({ dataset }) } });
    },
    querySelector: (what: string) => (what === '[data-park]' ? button('park') : what === '[data-work]' ? work : null),
    querySelectorAll: (what: string) =>
      what === '[data-routine]' ? [button('routine', 'idle')] : what === '[data-add]' ? [button('add', 'say')] : [],
  };
  panel = drawn;
  vi.stubGlobal('document', { createElement: () => drawn });
});
afterEach(() => {
  vi.useRealTimers();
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

it('leaves all else a robot is set to as it is while its script is edited', () => {
  writeRobotConfig('d1', { routine: 'custom', ore: 'iron', parked: true });
  const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => true });
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  press.add();
  const { script, ...rest } = readRobotConfig('d1')!;
  expect([script?.length, rest]).toEqual([1, { routine: 'custom', ore: 'iron', parked: true }]);
  ui.unmount();
});

it('has a mining robot written down where its ship is, once the room is all here', () => {
  const ship = new Y.Doc();
  for (const bind of [bindRobotDoc, bindOreDoc, bindRobotDigDoc]) bind(ship);
  const off = subscribeRobot((mine) => { if (mine) tendMiners(); }); // main.ts
  ship.getMap('furniture').set('d1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
  setRoomStateArrivedCheck(() => false);
  writeRobotConfig('d1', { routine: 'dig' });
  expect(diggerAt('d1')).toBeNull();
  setRoomStateArrivedCheck(() => true);
  tendMiners();
  expect(diggerAt('d1')?.doing).toBe('away'); // the ship is at a station
  off();
});

it('starts and stops a mining robot at once, and gives its ore to the owner alone', async () => {
  const NOON = 20_810 * 86_400_000 + 43_200_000;
  vi.useFakeTimers({ toFake: ['Date'], now: NOON });
  const store = new Map<string, string>();
  let full = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      store.set(k, v);
    },
  });
  const ship = new Y.Doc();
  for (const bind of [bindRobotDoc, bindOreDoc, bindRobotDigDoc]) bind(ship);
  const off = subscribeRobot((mine) => { if (mine) tendMiners(); }); // main.ts
  ship.getMap('furniture').set('d1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
  let may = true;
  const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => may });
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  expect(work.innerHTML).toBe('');
  writeRobotConfig('d1', { routine: 'dig' });
  tendRobotDig({});
  expect(work.innerHTML).toContain('a unit a minute');
  pressIn({ digOre: 'iron' });
  expect(readRobotConfig('d1')).toEqual({ routine: 'dig', ore: 'iron' });
  tendRobotDig({}); // the console's own word is that this ship is at a station
  vi.setSystemTime(NOON + 12 * 60_000);
  press.park();
  expect(readRobotConfig('d1')).toEqual({ routine: 'dig', ore: 'iron', parked: true });
  vi.setSystemTime(NOON + 60 * 60_000);
  expect(diggerAt('d1')).toMatchObject({ doing: 'idle', ore: { iron: 12, silica: 0 } });

  // Set to something else, it still has the ore.
  press.routine();
  expect(work.innerHTML).toContain('It has ore in its hopper from when it was mining.');
  may = false;
  pressIn({ takeOre: 'iron' });
  pressIn({ digOre: '' });
  await Promise.resolve();
  expect([readPack().iron, readRobotConfig('d1')?.ore]).toEqual([0, 'iron']);
  may = true;
  setRoomStateArrivedCheck(() => false);
  pressIn({ takeOre: 'iron' });
  await vi.waitFor(() => expect(panel.innerHTML).toContain('This room is still coming in'));
  setRoomStateArrivedCheck(() => true);
  full = true;
  pressIn({ takeOre: 'iron' });
  await vi.waitFor(() => expect(panel.innerHTML).toContain('so the ore stays in the hopper'));
  expect(diggerAt('d1')?.ore.iron).toBe(12);
  full = false;
  pressIn({ takeOre: 'iron' });
  await vi.waitFor(() => expect(readPack().iron).toBe(12));
  expect(work.innerHTML).toBe('');
  pressIn({ digOre: '' });
  expect(readRobotConfig('d1')).toEqual({ routine: 'idle', parked: true });
  ui.unmount();
  off();
});
