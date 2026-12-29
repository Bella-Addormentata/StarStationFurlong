// sackUI.ts tests: whoever clicks a sack that is for them, or theirs, goes there and has what is
// in it; anybody else is told whose it is.

import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const [me, said] = vi.hoisted(() => [{ key: 'ann-key', name: 'Ann' }, [] as string[]]);
vi.mock('./identity', () => ({ getPlayerId: () => me.name, getPlayerName: () => me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => me.key, hasStoredIdentity: () => true }));
vi.mock('./hud', () => ({ showHint: (text: string) => { said.push(text); }, updateDebugHUD: () => undefined }));

import { bindCratesDoc, crateOf } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import type { FurnitureItem } from './furniture';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { rebuildObstacles } from './obstacles';
import { oreOf } from './ore';
import { PACK_LIMIT, readPack } from './orePack';
import { rebakeWalkableGrid } from './pathfinding';
import type { Player } from './player';
import { goToSack } from './sackUI';
import { give, sackFor } from './sacksHere';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
let full = false;
let id = '';

function play(who: typeof ann, ore: Parameters<typeof oreOf>[0]): void {
  Object.assign(me, who);
  stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf(ore), id: who.name })]]));
}
function follow(...more: FurnitureItem[]): void {
  FURNITURE.splice(0, FURNITURE.length, ...[...readAllFurniture()].map(([one, { kind, x, z, rot, movable }]): FurnitureItem => ({ id: one, kind, pos: { x, z }, rot, movable })), ...more);
  rebuildObstacles();
  rebakeWalkableGrid();
}
/** A fox at a corner of the room, which is on its way at once and arrives when told to. */
function fox() {
  type Way = Parameters<Player['navigateToDevice']>;
  let sent: { to: Way[0]; hooks: Way[1] } | null = null;
  const releaseDevice = vi.fn();
  const player = { getPosition: () => ({ x: -4, z: -4 }), releaseDevice, navigateToDevice: (...[to, hooks]: Way) => { sent = { to, hooks }; } } as unknown as Player;
  return { player, releaseDevice, sent: () => sent };
}
const heard = (): string[] => said.splice(0);

beforeEach(async () => {
  full = false;
  said.length = 0;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(me.key)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  const doc = new Y.Doc();
  bindFloorPlan(doc); // 12 × 12 m
  bindDoorLayoutDoc(doc);
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
  play(ann, { iron: 20 });
  await give(bo, 'iron', 8, () => Infinity, () => ({ x: 1, z: 0 }));
  id = sackFor(bo.key)!.id;
  follow();
});

it('sends the fox there, which looks at it, and has what is in it once it is there', async () => {
  play(bo, {});
  const { player, releaseDevice, sent } = fox();
  goToSack(id, player);
  const { to, hooks } = sent()!;
  expect([to.id, to.kind, to.anchor.x, to.anchor.z]).toEqual([id, 'giftSack', 1, 0]);
  const [dx, dz] = [1 - to.front.x, 0 - to.front.z];
  expect(Math.hypot(dx, dz)).toBeGreaterThan(0.3);
  expect(Math.hypot(dx, dz)).toBeLessThan(1.2);
  expect([Math.sin(to.faceAngle) * dx + Math.cos(to.faceAngle) * dz > 0.3, readPack().iron, heard()]).toEqual([true, 0, []]);
  await hooks.onArrived();
  expect([readPack().iron, crateOf(id)?.stands, heard()]).toEqual([8, false, ['🎁 You have 8 iron ore from Ann.']]);
  expect(releaseDevice).toHaveBeenCalledTimes(1);
  hooks.requestRelease();
  expect(releaseDevice).toHaveBeenCalledTimes(2);
  // It is gone by now, for a click that comes too late; and one that nothing is known of stays shut.
  follow({ id: 'sack-x', kind: 'gift-sack', pos: { x: 1, z: 0 }, rot: 0, movable: true });
  const late = fox();
  for (const one of [id, 'sack-x']) goToSack(one, late.player);
  expect([heard(), late.sent()]).toEqual([[], null]);
});

it('gives it back to who gave it', async () => {
  const { player, sent } = fox();
  goToSack(id, player);
  await sent()!.hooks.onArrived();
  expect([readPack().iron, heard()]).toEqual([20, ['🎁 You took 8 iron ore back.']]);
});

it('says why nothing came of it: it is for somebody else, or there is no room, no way there, or nothing can be kept', async () => {
  const { player, sent } = fox();
  play(cy, {});
  goToSack(id, player);
  expect(heard()).toEqual(['🎁 This sack is for Bo, from Ann.']);
  play(bo, { silica: PACK_LIMIT });
  goToSack(id, player);
  expect(heard()).toEqual(['Your pack is full, so 8 iron ore stay in the sack.']);
  play(bo, {});
  // Sofas all around it.
  follow(...[[1, -1], [1, 1], [-0.5, 0], [2.5, 0]].map(([x, z], i): FurnitureItem => ({ id: `s${i}`, kind: i < 2 ? 'sofa-back' : 'armchair-left', pos: { x, z }, rot: 0, movable: true, footprintOverride: { x0: x - 1.5, x1: x + 1.5, z0: z - 0.5, z1: z + 0.5 } })));
  goToSack(id, player);
  expect([heard(), sent()]).toEqual([['There is no way to get to it.'], null]);
  follow();
  goToSack(id, player);
  full = true;
  await sent()!.hooks.onArrived();
  expect([heard(), readPack().iron, crateOf(id)?.stands]).toEqual([['Your pack cannot be saved in this browser, so everything stays where it is.'], 0, true]);
});
