// drawerUI.ts tests: where a fox stands for a drawer under a bunk bed, and what its panel's
// buttons do.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import { boxAt, farFrom, inBox, pieceBox } from './armsFloor';
import { DRAWERS, berthOf } from './crates';
import { bindCratesDoc, drawerAt } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { DRAWER } from './drawerBuild';
import { createDrawerUI, drawerView, isOpenToMe } from './drawerUI';
import { claimDrawer, freeDrawer, ownDrawers } from './drawersHere';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE, rotXZ } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { rebuildObstacles } from './obstacles';
import { noOre, oreOf } from './ore';
import { readPack } from './orePack';
import { canWalkTo, rebakeWalkableGrid, walkCanEndAt } from './pathfinding';
import { rebuildSeats } from './seats';

const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });

describe('🗄️ where a fox stands at a drawer', () => {
  function furnish(...items: FurnitureItem[]): void {
    FURNITURE.splice(0, FURNITURE.length, ...items);
    rebuildObstacles();
    rebakeWalkableGrid();
    rebuildSeats();
  }
  beforeEach(() => {
    bindFloorPlan(new Y.Doc()); // 12 × 12 m
    bindDoorLayoutDoc(new Y.Doc());
  });
  /** The middle of a drawer's front on this side of the bed. */
  const frontOf = ({ pos, rot }: FurnitureItem, no: 0 | 1, side: number): { x: number; z: number } => {
    const at = rotXZ(DRAWER.x[no], side * 0.5, rot);
    return { x: pos.x + at.x, z: pos.z + at.z };
  };

  it('is before it, on the side of the bed with the shorter way, whichever way the bed stands', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      const bed = piece('bunk', 'bunk-bed', 0.5, -0.5, rot);
      furnish(bed);
      const box = pieceBox(bed);
      for (const no of DRAWERS) {
        for (const side of [1, -1] as const) {
          const out = rotXZ(0.2, side * 3, rot);
          const from = { x: bed.pos.x + out.x, z: bed.pos.z + out.z };
          const view = drawerView(bed, no, from)!;
          const told = `rot ${rot}, drawer ${no}, side ${side}`;
          expect(view.side, told).toBe(side);
          expect([walkCanEndAt(view.front.x, view.front.z), canWalkTo(from, view.front), farFrom(view.front, box) < 0.96], told).toEqual([true, true, true]);
          const front = frontOf(bed, no, side);
          expect(Math.hypot(view.front.x - front.x, view.front.z - front.z), told).toBeLessThan(1.2);
          // It is seen from above, no further out than there is floor, and looked down at.
          expect([view.eye.y > view.anchor.y + 1, inBox(view.eye, box), Math.hypot(view.anchor.x - front.x, view.anchor.z - front.z) < 0.2], told).toEqual([true, false, true]);
          expect(farFrom(view.eye, box), told).toBeLessThan(1.01);
          // And the fox looks at the half of the bed that it is under.
          const { faceAngle: way, front: at } = view;
          const [dx, dz] = [front.x - at.x, front.z - at.z];
          expect((Math.sin(way) * dx + Math.cos(way) * dz) / Math.hypot(dx, dz), told).toBeGreaterThan(0.6);
        }
      }
    }
  });

  it('is on the other side where one is up against the wall, however near the fox is to that', () => {
    // As in the first room: the wall is at 6 m, and nobody gets in behind the bed.
    const bed = piece('bunk', 'bunk-bed', 5.4, 0, 1);
    furnish(bed);
    for (const from of [{ x: 5.6, z: 3 }, { x: 5.6, z: -3 }, { x: 0, z: 0 }]) {
      for (const no of DRAWERS) {
        const view = drawerView(bed, no, from)!;
        expect([view.side, view.front.x < 4.9, view.eye.x < 4.9]).toEqual([-1, true, true]);
      }
    }
  });

  it('is at an end of the bed where neither side has floor, and the drawer stays in', () => {
    const bed = piece('bunk', 'bunk-bed', 0, 0);
    furnish(bed, piece('w1', 'sofa-back', -0.5, 1.1), piece('w2', 'sofa-back', 0.5, 1.1), piece('w3', 'sofa-back', -0.5, -1.1), piece('w4', 'sofa-back', 0.5, -1.1));
    for (const [no, x] of [[0, -4], [1, 4]] as const) {
      const view = drawerView(bed, no, { x, z: 0 })!;
      expect([view.side, Math.sign(view.front.x), Math.abs(view.front.x) > 1.2, view.eye.y]).toEqual([0, Math.sign(x), true, 1.5]);
      expect([view.eye.x, view.eye.z]).toEqual([view.front.x, view.front.z]);
    }
  });

  it('is not before the other drawer of the bed, where that has floor before it and this one has none', () => {
    const bed = piece('bunk', 'bunk-bed', 0, 0);
    furnish(bed, piece('w1', 'sofa-back', 1.25, 1.1), piece('w2', 'sofa-back', 1.25, -1.1));
    const sides = [{ x: -3, z: 3 }, { x: -3, z: -3 }].map((from) => DRAWERS.map((no) => drawerView(bed, no, from)!.side));
    expect(sides).toEqual([[1, 0], [-1, 0]]);
  });

  it('is nowhere if there is no way to it at all', () => {
    const bed = piece('bunk', 'bunk-bed', 0, 0);
    furnish(
      bed, piece('w1', 'sofa-back', -1, 1.1), piece('w2', 'sofa-back', 1, 1.1), piece('w3', 'sofa-back', -1, -1.1), piece('w4', 'sofa-back', 1, -1.1),
      piece('w5', 'sofa-back', 1.6, 0, 1), piece('w6', 'sofa-back', -1.6, 0, 1),
    );
    expect(DRAWERS.map((no) => drawerView(bed, no, { x: 4, z: 4 }))).toEqual([null, null]);
    expect(boxAt('bunk-bed', bed.pos, 0)).toEqual(pieceBox(bed));
  });
});

describe('🗄️ the panel at a drawer', () => {
  const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];
  const stores = new Map<string, Map<string, string>>();
  function play(who: typeof bo, ore: Parameters<typeof oreOf>[0]): void {
    player.me = who;
    stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf(ore), id: who.name })]]));
  }
  /** The panel, as far as it needs a document. */
  function at(berth = 'bunk:0', edits = false, left = Infinity) {
    let on: ((e: unknown) => Promise<void>) | undefined;
    const panel = { style: {}, innerHTML: '', addEventListener: (_: string, press: typeof on) => { on = press; }, querySelector: () => null, contains: () => false, remove: vi.fn() };
    vi.stubGlobal('document', { activeElement: null, createElement: () => panel });
    const ui = createDrawerUI({ berth, left: () => left, editsRoom: () => edits });
    ui.mount({ appendChild: () => undefined } as unknown as HTMLElement);
    return { ui, panel, press: (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } }) };
  }

  beforeEach(() => {
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
      setItem: (k: string, v: string) => { stores.get(player.me.key)!.set(k, v); },
    });
    vi.stubGlobal('navigator', {});
    setRoomStateArrivedCheck(() => true);
    const doc = new Y.Doc();
    bindFurnitureDoc(doc);
    bindModuleBuildDoc(doc, 'home');
    bindCratesDoc(doc);
    for (const id of ['bunk', 'other']) writeFurnitureItem(piece(id, 'bunk-bed', 3, 3));
    // (With nothing in either pack of what was here before: the room would get that back.)
    play(bo, {});
    play(ann, { iron: 20 });
  });

  it('has a free one claimed, filled, moved to another bed and given up', async () => {
    const { panel, press, ui } = at();
    expect([panel.innerHTML.includes('A FREE DRAWER'), isOpenToMe('bunk:0')]).toEqual([true, true]);
    await press('in:iron'); // (There is nothing of that yet.)
    await press('free');
    expect(drawerAt('bunk:0')).toBeUndefined();
    await press('claim');
    expect([drawerAt('bunk:0')?.label.by, isOpenToMe('bunk:0'), panel.innerHTML.includes('YOUR DRAWER')]).toEqual([ann, true, true]);
    await press('amount:10');
    await press('in:iron');
    expect([drawerAt('bunk:0')?.ore, readPack(), panel.innerHTML.includes('GIVE THE DRAWER UP')]).toEqual([oreOf({ iron: 10 }), oreOf({ iron: 10 }), false]);
    ui.unmount();

    const next = at(berthOf('other', 1));
    expect(next.panel.innerHTML).toContain('Yours can move here, with 10 iron ore in it');
    await next.press('claim');
    expect([drawerAt('bunk:0'), drawerAt('other:1')?.ore]).toEqual([undefined, oreOf({ iron: 10 })]);
    await next.press('out:iron');
    await next.press('free');
    expect([drawerAt('other:1'), readPack(), next.panel.innerHTML.includes('A FREE DRAWER')]).toEqual([undefined, oreOf({ iron: 20 }), true]);
  });

  it('stays shut for another player, who puts something in, takes that back until they leave, and can free it if the room is theirs to edit', async () => {
    claimDrawer('bunk:0');
    play(bo, { ice: 9 });
    const { panel, press, ui } = at();
    expect([isOpenToMe('bunk:0'), panel.innerHTML.includes('FREE THIS DRAWER')]).toEqual([false, false]);
    await press('in:ice');
    await press('amount:1');
    await press('out:ice');
    expect([drawerAt('bunk:0')?.ore, readPack()]).toEqual([oreOf({ ice: 8 }), oreOf({ ice: 1 })]);
    await press('free');
    expect(drawerAt('bunk:0')).toBeDefined();
    ui.unmount();
    expect(panel.remove).toHaveBeenCalled();
    await press('out:ice'); // (One that had to wait for its turn.)
    await at().press('out:ice');
    expect(drawerAt('bunk:0')?.ore).toEqual(oreOf({ ice: 8 }));
    const owner = at('bunk:0', true);
    expect(owner.panel.innerHTML).toContain('FREE THIS DRAWER');
    await owner.press('free');
    expect([drawerAt('bunk:0'), isOpenToMe('bunk:0')]).toEqual([undefined, true]);
  });

  it('gives nobody who put something in for one player as much out of the next one’s', async () => {
    claimDrawer('bunk:0');
    play(bo, { iron: 9 });
    const { panel, press } = at('bunk:0', true);
    await press('in:iron');
    expect(panel.innerHTML).toContain('TAKE BACK what you just put in');
    // It is freed while Bo is still there, and Cy has it now.
    await press('free');
    play({ key: 'cy-key', name: 'Cy' }, { iron: 12 });
    const cy = at();
    await cy.press('claim');
    await cy.press('in:iron');
    player.me = bo;
    await press('amount:all');
    expect([panel.innerHTML.includes('CY’S DRAWER'), panel.innerHTML.includes('TAKE BACK')]).toEqual([true, false]);
    await press('out:iron');
    expect([drawerAt('bunk:0')?.ore, readPack()]).toEqual([oreOf({ iron: 12 }), noOre()]);
    // What Bo put in for Ann is still theirs to take back, should Ann have it again.
    freeDrawer(drawerAt('bunk:0')!.id, true);
    player.me = ann;
    claimDrawer('bunk:0');
    player.me = bo;
    await press('out:iron');
    expect([drawerAt('bunk:0')?.ore, readPack()]).toEqual([noOre(), oreOf({ iron: 9 })]);
  });

  it('moves nothing for a press that waits for the pack while the drawer goes to another bed', async () => {
    claimDrawer('bunk:0');
    play(bo, { iron: 9 });
    const { panel, press } = at();
    await press('amount:1');
    await press('in:iron');
    let turn = (): void => {};
    const wait = new Promise<void>((go) => { turn = go; });
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { await wait; return run(); } } });
    const pressed = ['in:iron', 'out:iron', 'in:iron'].map(press);
    player.me = ann;
    claimDrawer('other:0');
    player.me = bo;
    turn();
    await Promise.all(pressed);
    expect([drawerAt('other:0')?.ore, readPack()]).toEqual([oreOf({ iron: 1 }), oreOf({ iron: 8 })]);
    // (The panel is at a free one now.)
    expect(panel.innerHTML).toContain('A FREE DRAWER');
  });

  it('takes no more than the ship can carry', async () => {
    claimDrawer('bunk:0');
    const { panel, press } = at('bunk:0', false, 7);
    await press('in:iron');
    expect([drawerAt('bunk:0')?.ore, readPack().iron]).toEqual([oreOf({ iron: 7 }), 13]);
    expect(at('bunk:0', false, 0).panel.innerHTML).toContain('The ship can carry no more ore');
    expect(panel.innerHTML).not.toContain('can carry no more');
  });

  it('says why nothing came of a button, until the next', async () => {
    const { panel, press } = at();
    setRoomStateArrivedCheck(() => false);
    await press('claim');
    expect([panel.innerHTML.includes('This room is still coming in'), drawerAt('bunk:0')]).toEqual([true, undefined]);
    setRoomStateArrivedCheck(() => true);
    await press('claim');
    expect([panel.innerHTML.includes('still coming in'), drawerAt('bunk:0')?.ore]).toEqual([false, noOre()]);
    setRoomStateArrivedCheck(() => false);
    await press('in:iron');
    expect(panel.innerHTML).toContain('still coming in');
    setRoomStateArrivedCheck(() => true);
    await press('amount:1');
    expect(panel.innerHTML).not.toContain('still coming in');
  });

  it('says nothing of a claim that came too early once somebody else had the drawer in between', async () => {
    const { panel, press } = at();
    setRoomStateArrivedCheck(() => false);
    await press('claim');
    setRoomStateArrivedCheck(() => true);
    player.me = bo;
    claimDrawer('bunk:0');
    const { id } = drawerAt('bunk:0')!;
    player.me = ann;
    await press('amount:1');
    player.me = bo;
    freeDrawer(id, false);
    player.me = ann;
    await press('');
    expect([panel.innerHTML.includes('A FREE DRAWER'), panel.innerHTML.includes('still coming in')]).toEqual([true, false]);
  });

  it('has nothing to claim any more once the bed was taken away', async () => {
    const { panel, press, ui } = at();
    deleteFurnitureItem('bunk');
    ui.update(0.1);
    expect([panel.innerHTML.includes('taken this bunk bed away'), panel.innerHTML.includes('data-press')]).toEqual([true, false]);
    await press('claim'); // (Pressed just before that.)
    expect(ownDrawers()).toEqual([]);
  });

  it('is somebody else’s drawer once they were faster', async () => {
    const { panel, press } = at();
    player.me = bo;
    claimDrawer('bunk:0');
    player.me = ann;
    await press('claim');
    expect([drawerAt('bunk:0')?.label.by, panel.innerHTML.includes('BO’S DRAWER')]).toEqual([bo, true]);
  });
});
