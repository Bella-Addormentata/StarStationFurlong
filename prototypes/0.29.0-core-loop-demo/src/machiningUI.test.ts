/**
 * ⚙️ At a LATHE (machiningUI.ts): blocks go in by a click, the tool goes to where the player points for as long as they hold it, and what they
 * have cut is written down as they let go.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));
const focus = vi.hoisted(() => ({ release: vi.fn(), lookFrom: vi.fn(() => true) }));
vi.mock('./deviceFocus', () => ({ FOCUS_FOV: 50, deviceFocus: focus }));
vi.mock('./focusRay', () => ({ focusRay: () => ({ ray: {} }) }));
const sound = vi.hoisted(() => ({ beam: vi.fn(), crack: vi.fn(), refuse: vi.fn(), dispose: vi.fn() }));
vi.mock('./cutterSound', () => ({ createCutterSound: () => sound }));

import { blocksInPaws, takeBlocks } from './blocksHere';
import { bindCratesDoc, noteCrateCount, writeCrate } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindLoadsDoc } from './loadsDoc';
import type { Spot } from './machining';
import { bindMachiningDoc, metalAt, noteMetalStage } from './machiningDoc';
import { createMachiningUI } from './machiningUI';
import type { LiveWork, MetalTop } from './metalLook';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre } from './ore';
import { LONG, TURNING, turnedText, turnedTo } from './turning';
import { bindWarehouseDoc } from './warehouseDoc';

const store = new Map<string, string>();
let live: LiveWork | null = null;
let [spot, over, pointed] = [null as Spot | null, true, 0];
const top = {
  itemId: 'lathe', update: () => undefined, spotAt: () => spot, setLive: (to: LiveWork | null) => { live = to; }, view: () => ({ eye: 'eye', look: 'look' }), pick: () => over, point: (units: number) => { pointed = units; },
} as unknown as MetalTop;

type Handler = (e: unknown) => unknown;
const made: Array<{ id: string; innerHTML: string; style: Record<string, string>; on: Map<string, Handler> }> = [];
const el = (id: string) => made.filter((one) => one.id === id).at(-1)!;
/** The panel, as far as it needs a document. */
function atLathe(edits = true) {
  const ui = createMachiningUI({ itemId: 'lathe', top, editsRoom: () => edits, find: () => ({ x: 9, z: 9 }) });
  ui.mount({ append: () => undefined, appendChild: () => undefined } as unknown as HTMLElement);
  const press = (host: string, what: string) => el(host).on.get('click')!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } });
  const point = (kind: 'down' | 'move' | 'up', at: Spot | null = null) => {
    spot = at;
    return el('machining-capture').on.get(`pointer${kind}`)!({ button: 0, pointerId: 1, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {} });
  };
  return { ui, press, point };
}
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

beforeEach(async () => {
  vi.clearAllMocks();
  store.clear();
  made.length = 0;
  [live, spot, over, pointed] = [null, null, true, 0];
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => store.delete(k) });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('window', { innerWidth: 1600, innerHeight: 900, addEventListener() {}, location: { search: '' } });
  vi.stubGlobal('document', {
    activeElement: null,
    createElement: () => {
      const one = { id: '', innerHTML: '', style: {}, on: new Map<string, Handler>(), addEventListener: (kind: string, does: Handler) => { one.on.set(kind, does); }, querySelector: () => null, contains: () => false, remove: () => undefined, setPointerCapture: () => undefined };
      made.push(one);
      return one;
    },
  });
  setRoomStateArrivedCheck(() => true);
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  for (const bind of [bindCratesDoc, bindMovesDoc, bindWarehouseDoc, bindLoadsDoc, bindMachiningDoc]) bind(doc);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  writeFurnitureItem({ id: 'lathe', kind: 'lathe', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  writeCrate('crate-ann', { by: player.me, at: 1, opens: [] }, { id: 'crate-ann', kind: 'cargo-crate', pos: { x: 4, z: 2 }, rot: 0, movable: true });
  noteCrateCount('crate-ann', 'stock', { in: { ...noOre(), block: 4, pipe: 1 }, out: noOre() });
  takeBlocks('crate-ann', 2);
});

it('takes the metal at a click on its chuck, and then shows the player the work from above', async () => {
  const { ui, point } = atLathe();
  expect([el('device-metal-machine').style.display, el('machining-bar').style.display]).toEqual(['flex', 'none']);
  point('move');
  expect([pointed, el('machining-capture').style.cursor]).toEqual([2, 'pointer']);
  point('down');
  await settle();
  expect([metalAt('lathe')?.job.part, blocksInPaws()?.units]).toEqual(['nozzle', 1]);
  ui.update!(0.016);
  expect([el('device-metal-machine').style.display, el('machining-bar').style.display, live?.no, live?.down]).toEqual(['none', 'flex', 0, false]);
  expect(focus.lookFrom).toHaveBeenLastCalledWith('eye', 'look');
  expect(el('machining-bar').innerHTML).toMatch(/TURN THE OUTSIDE/);
  // Beside it they step back.
  ui.unmount();
  expect([live, sound.dispose.mock.calls.length]).toEqual([null, 0]);
});

it('steps back at a click beside the machine', () => {
  const { point } = atLathe();
  over = false;
  point('down');
  expect(focus.release).toHaveBeenCalledOnce();
});

it('cuts for as long as the player holds the tool, writes that down as they let go, and welds what is too deep', async () => {
  const { ui, point, press } = atLathe();
  point('down');
  await settle();
  ui.update!(0.016);
  const cut = (at: Spot, seconds: number): void => {
    point('move', at);
    for (let i = 0; i < seconds * 60; i++) ui.update!(1 / 60);
  };
  point('down', [LONG + 0.1, 0.9]);
  expect(live!.down).toBe(true);
  cut([1.5, 0.9], 6);
  expect([metalAt('lathe')!.stage.metal, sound.beam.mock.calls.some(([heat]) => heat > 0)]).toEqual(['', true]);
  // Far too deep.
  cut([1.0, 0.1], 8);
  point('up');
  expect(live!.down).toBe(false);
  const cutOnce = metalAt('lathe')!.stage.metal;
  expect(cutOnce).not.toBe('');
  ui.update!(1);
  expect(el('machining-bar').innerHTML).toMatch(/WELD IT UP/);
  await press('machining-bar', 'weld');
  await settle();
  ui.update!(1);
  expect(metalAt('lathe')!.stage.metal).not.toBe(cutOnce);
  expect(el('machining-bar').innerHTML).not.toMatch(/WELD IT UP/);
  // With the only pipe gone there is nothing to weld with, and all is as it was.
  point('down', [LONG + 0.1, 0.9]);
  cut([1.0, 0.1], 8);
  point('up');
  const deep = metalAt('lathe')!.stage.metal;
  await press('machining-bar', 'weld');
  await settle();
  ui.update!(1);
  expect([metalAt('lathe')!.stage.metal === deep, /no copper pipe/.test(el('machining-bar').innerHTML)]).toEqual([true, true]);
});

it('goes on to the next step, and says in the end what they made', async () => {
  const { ui, point, press } = atLathe();
  point('down');
  await settle();
  for (let no = 0; no < TURNING.nozzle.length; no++) {
    expect(metalAt('lathe')!.stage.step).toBe(no);
    ui.unmount();
    // (As it was left: it is done at once.)
    noteMetalStage('lathe', { step: no, metal: turnedText(turnedTo('nozzle', no + 1)), pipes: 0 });
    ui.mount({ append: () => undefined } as unknown as HTMLElement);
    ui.update!(0.016);
  }
  expect(metalAt('lathe')).toBeNull();
  ui.update!(1);
  expect(el('device-metal-machine').innerHTML).toMatch(/You made a thruster nozzle/);
  // The next one, called off at the second press.
  await press('device-metal-machine', 'put');
  await settle();
  ui.update!(0.016);
  await press('machining-bar', 'off');
  expect(metalAt('lathe')).not.toBeNull();
  await press('machining-bar', 'off');
  expect(metalAt('lathe')).toBeNull();
});
