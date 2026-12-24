/**
 * 🎰 The slot machine's cabinet (issue #343): a settled spin stands on the
 * reels in the order its player reads them. The paytable's left-reel prizes
 * (BAR, TWO CHERRIES, CHERRY) go by the result's first symbol, so that symbol
 * has to stand on the reel at the seated player's left hand.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as Y from 'yjs';
import { bindCasinoDoc, writeSlotMachineState } from './casinoDoc';
import type { SlotMachineVisualHandle } from './devices';
import { buildItemGroup, buildSeatList } from './furniture';
import { initialSlotMachineState, SLOT_SYMBOLS, type SlotSymbol } from './games/slots';

const MACHINE = 'slot-machine-1';

/** A canvas whose 2-D context draws nothing: the reels and signs paint
 *  through one. */
function fakeCanvas() {
  const ctx = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (target, key) => (key in target ? target[key] : () => undefined),
  });
  return { width: 0, height: 0, getContext: () => ctx };
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: fakeCanvas });
  vi.stubGlobal('window', {});
  bindCasinoDoc(new Y.Doc());
});
afterEach(() => vi.unstubAllGlobals());

it('shows a result from the seated player\'s left to their right', () => {
  const item = { id: MACHINE, kind: 'slot-machine' as const, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true };
  const group = buildItemGroup(item);
  group.updateMatrixWorld(true);
  let first: THREE.Mesh | null = null;
  group.traverse((o) => { if (o.userData.slotMachineVisual) first = o as THREE.Mesh; });
  const carrier = first as unknown as THREE.Mesh;
  // The three drums: the meshes drawn with the same symbol strip.
  const drums = carrier.parent!.children
    .filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.material === carrier.material);
  expect(drums).toHaveLength(3);

  const result: [SlotSymbol, SlotSymbol, SlotSymbol] = ['cherry', 'lemon', 'seven'];
  writeSlotMachineState(MACHINE, {
    ...initialSlotMachineState(), phase: 'settled', round: 2, player: 'player-Bob', bet: 1,
    requestId: 'req-1', seeds: [0, 2, 20], result, credited: 1,
  });
  (carrier.userData.slotMachineVisual as SlotMachineVisualHandle).update(1 / 60);

  // Which way the seat faces says which side is the player's left.
  const [seat] = buildSeatList([item], () => true);
  const ahead = new THREE.Vector3(Math.sin(seat.faceAngle), 0, Math.cos(seat.faceAngle));
  const left = new THREE.Vector3(0, 1, 0).cross(ahead);
  const shown = drums
    .map((drum) => {
      const turn = -drum.rotation.x / (Math.PI * 2) * SLOT_SYMBOLS.length;
      return {
        leftness: drum.getWorldPosition(new THREE.Vector3()).dot(left),
        symbol: SLOT_SYMBOLS[((Math.round(turn) % 7) + 7) % 7],
      };
    })
    .sort((a, b) => b.leftness - a.leftness)
    .map((drum) => drum.symbol);
  expect(shown).toEqual(result);
});

it('is busy from the pull until its last reel has landed', () => {
  const group = buildItemGroup({ id: MACHINE, kind: 'slot-machine', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  let handle!: SlotMachineVisualHandle;
  group.traverse((o) => { if (o.userData.slotMachineVisual) handle = o.userData.slotMachineVisual as SlotMachineVisualHandle; });
  /** How long it goes on by itself from here, in seconds. */
  const goesOn = (): number => {
    let s = 0;
    for (; handle.busy() && s < 60; s += 1 / 60) handle.update(1 / 60);
    return s;
  };
  handle.update(1 / 60);
  expect(handle.busy()).toBe(false);
  handle.pullLever();
  expect(handle.busy()).toBe(true);
  expect(goesOn()).toBeCloseTo(0.7, 1);

  const spin = { ...initialSlotMachineState(), round: 2, player: 'player-Bob', bet: 1, requestId: 'req-1', acceptedAt: Date.now() };
  writeSlotMachineState(MACHINE, { ...spin, phase: 'spinning' });
  handle.update(1 / 60);
  expect(goesOn()).toBeGreaterThan(59);
  writeSlotMachineState(MACHINE, { ...spin, phase: 'settled', seeds: [0, 2, 20], result: ['cherry', 'lemon', 'seven'], credited: 1 });
  handle.update(1 / 60);
  expect(handle.busy()).toBe(true);
  const landing = goesOn();
  expect(landing).toBeGreaterThan(0.3);
  expect(landing).toBeLessThan(10);
});
