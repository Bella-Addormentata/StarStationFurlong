/**
 * ✈️ Paper planes: how one flies (planes.ts), what it looks like (planeBuild.ts), that the page in it is thrown and picked up once (planesHere.ts, sackUI.ts), and
 * what the PACK page says of it (planePanel.ts).
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const [me, said] = vi.hoisted(() => [{ key: 'ann-key', name: 'Ann' }, [] as string[]]);
vi.mock('./identity', () => ({ getPlayerId: () => me.name, getPlayerName: () => me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => me.key, hasStoredIdentity: () => true }));
vi.mock('./hud', () => ({ showHint: (text: string) => { said.push(text); }, updateDebugHUD: () => undefined }));

import { PAPER, type PageKind } from './bookKinds';
import { kindOfPrint } from './books';
import { asCrateLabel, isPlane, isSack, nameOf, type Crate, type CrateLabel } from './crates';
import { bindCratesDoc, crateOf, crates } from './cratesDoc';
import { mayPutOut, putOutAgain } from './cratesHere';
import { outRefusal } from './cratePanel';
import { setRoomStateArrivedCheck } from './croupier';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE, FURNITURE_DEFS, buildItemGroup, deckAt, type FurnitureItem } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { rebuildObstacles } from './obstacles';
import { noOre, type SomeOre } from './ore';
import { PACK_LIMIT, readPack } from './orePack';
import { rebakeWalkableGrid } from './pathfinding';
import { PLANE, fliesClear, flyPlanes, showPlane, solidAhead } from './planeBuild';
import { planePart, throwRefusal } from './planePanel';
import { MOST_PLANES, headingOf, pickedUpWords, poseAt, secondsOf, type Way } from './planes';
import { foldable, throwPlane } from './planesHere';
import type { Player } from './player';
import { neededFor } from './rackFloor';
import { goToSack } from './sackUI';
import { whoseWords } from './sacks';
import { takeOut, tendSacks } from './sacksHere';

const [ann, bo] = ['Ann', 'Bo'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
const SIGN = kindOfPrint({ what: 'sign', title: 'Bar <this> way', picto: 'left', ink: 'black', look: 'frame', by: ann }) as PageKind;
const BOOK = kindOfPrint({ what: 'skill', skill: 'metalwork', vol: 1, title: 'Metalwork 1', by: ann, to: 5 } as never) as PageKind;

const stores = new Map<string, Map<string, string>>();
let full = false;
function play(who: typeof ann, pack?: SomeOre): void {
  Object.assign(me, who);
  if (pack || !stores.has(who.key)) stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ ...noOre(), ...pack, id: who.name })]]));
}
/** As the room is drawn. */
function follow(): void {
  FURNITURE.splice(0, FURNITURE.length, ...[...readAllFurniture()].map(([id, { kind, x, z, rot, movable }]): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable })));
  rebuildObstacles();
  rebakeWalkableGrid();
}
const planes = (): Crate[] => crates().filter(({ id, stands }) => stands && isPlane(id));
const [HERE, THERE] = [{ x: -4, z: -4 }, { x: 1, z: 0 }];
const FLEW = { ...HERE, to: THERE };
const throws = (kind = SIGN, left = Infinity, now?: number) => throwPlane(kind, () => HERE, () => THERE, () => left, now);

let doc: Y.Doc;
function bindAll(to: Y.Doc): void {
  doc = to;
  bindFloorPlan(doc); // 12 × 12 m
  bindDoorLayoutDoc(doc);
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
}

beforeEach(() => {
  full = false;
  said.length = 0;
  stores.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(me.key)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  bindAll(new Y.Doc());
  writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
  play(ann, { [SIGN]: 2, [PAPER]: 3, [BOOK]: 1 });
  follow();
});

describe('in the air', () => {
  const ways: Way[] = [{ from: HERE, to: THERE }, { from: THERE, to: HERE }, { from: { x: 0, z: 0 }, to: { x: 0, z: 1 } }, { from: { x: 2, z: 2 }, to: { x: 2, z: 2 } }];
  it('it goes from the paw to where it lies, straight ahead and never under the floor', () => {
    for (const way of ways) {
      const all = Array.from({ length: 101 }, (_, i) => poseAt(way, (i / 100) * secondsOf(way)));
      expect([all[0], poseAt(way, -5)].map(({ x, y, z, lies }) => [x, y, z, lies])).toEqual([0, 1].map(() => [way.from.x, 1.15, way.from.z, false]));
      expect(all[100]).toMatchObject({ x: way.to.x, z: way.to.z, pitch: 0, roll: 0, lies: true });
      expect(poseAt(way, Infinity)).toEqual(all[100]);
      const gone = all.map(({ x, z }) => Math.hypot(x - way.from.x, z - way.from.z));
      for (let i = 1; i < all.length; i++) {
        expect(gone[i]).toBeGreaterThanOrEqual(gone[i - 1]);
        expect(all[i].y).toBeGreaterThanOrEqual(all[100].y - 1e-9);
        // (No jump: nobody could follow it with their eyes.)
        expect(Math.hypot(all[i].x - all[i - 1].x, all[i].y - all[i - 1].y, all[i].z - all[i - 1].z)).toBeLessThan(0.15);
        expect(Math.abs(all[i].pitch)).toBeLessThanOrEqual(0.8);
      }
      expect(Math.max(...all.map(({ y }) => y))).toBeGreaterThan(1.15);
    }
    expect([headingOf({ from: { x: 0, z: 0 }, to: { x: 0, z: 3 } }), headingOf({ from: { x: 0, z: 0 }, to: { x: 3, z: 0 } })]).toEqual([0, Math.PI / 2]);
  });

  const drawn = () => {
    const piece = buildItemGroup({ id: 'sack-plane_a', kind: 'paper-plane', pos: THERE, rot: 0, movable: true });
    let plane: THREE.Object3D | null = null;
    piece.traverse((part) => { if (part.userData.planeLook) plane = part; });
    return { piece, plane: plane! as THREE.Object3D };
  };
  it('each game shows it fly once: as it was thrown, and not again when the room is drawn anew', () => {
    const { piece, plane } = drawn();
    const crate = (id: string, over: Partial<CrateLabel> = {}, ore: SomeOre = { [SIGN]: 1 }) => ({ id, label: { by: ann, at: Date.now(), opens: 'all', flew: FLEW, ...over }, ore: { ...noOre(), ...ore }, owes: noOre(), stands: true }) as Crate;
    const at = (of = plane) => [of.position.x, of.position.z].map((one) => Math.round(one * 100) / 100 + 0);
    const one = crate('sack-plane_a');
    showPlane(piece, one, 0, 1_000);
    expect([at(), plane.position.y]).toEqual([[-5, -4], 1.15]);
    flyPlanes(2_500);
    expect([at()[0] > -4 && at()[0] < 0, plane.position.y > 0.1, plane.rotation.y]).toEqual([true, true, headingOf({ from: HERE, to: THERE })]);
    const anew = drawn();
    showPlane(anew.piece, one, 0, 2_600);
    expect(at(anew.plane)[0]).toBeGreaterThan(at()[0]);
    flyPlanes(9_000);
    expect([at(anew.plane), anew.plane.position.y]).toEqual([[0, 0], 0.03]);
    const third = drawn();
    showPlane(third.piece, one, 0, 9_100);
    expect(at(third.plane)).toEqual([0, 0]);
    // Thrown again, it flies again.
    const again = drawn();
    showPlane(again.piece, { ...one, label: { ...one.label, at: one.label.at + 5_000 } }, 0, 9_200);
    expect(at(again.plane)).toEqual([-5, -4]);
    flyPlanes(20_000);
    expect(at(again.plane)).toEqual([0, 0]);
    // Who moves or turns it in EDIT ROOM while it flies has it lie there at once.
    for (const edit of [(one: THREE.Group) => { one.rotation.y = Math.PI / 2; }, (one: THREE.Group) => { one.position.x += 1; }]) {
      for (const sees of [(one: THREE.Object3D, is: Crate) => showPlane(one, is, 0, 31_000), () => flyPlanes(31_000)]) {
        const moved = drawn();
        const is = crate(`sack-plane_${Math.random().toString(36).slice(2, 8)}`);
        showPlane(moved.piece, is, 0, 30_000);
        expect(at(moved.plane)).toEqual([-5, -4]);
        edit(moved.piece as THREE.Group);
        sees(moved.piece, is);
        expect([at(moved.plane), moved.plane.position.y]).toEqual([[0, 0], 0.03]);
      }
    }
    // …and so it does for who hears of that and of the throw in one.
    const late = drawn();
    late.piece.position.x += 1;
    showPlane(late.piece, crate('sack-plane_late'), 0, 30_000);
    expect([at(late.plane), late.plane.position.y, late.plane.rotation.y]).toEqual([[0, 0], 0.03, headingOf({ from: HERE, to: THERE })]);
    // One that has lain there for long, or that nobody says was thrown, lies there.
    for (const other of [crate('sack-plane_b', { at: Date.now() - 600_000 }), crate('sack-plane_c', { flew: undefined })]) {
      const { piece: here, plane: lies } = drawn();
      showPlane(here, other, 0, 10_000);
      expect([at(lies), lies.position.y]).toEqual([[0, 0], 0.03]);
    }
  });
  it('beside a pool it lies on the deck, which is higher than the floor', () => {
    const pool = [{ kind: 'lazy-pool' as const, pos: { x: 1, z: 0 } }];
    expect([deckAt(pool, { x: -4, z: -4 }), deckAt(pool, { x: -4.5, z: -4 }), deckAt([{ kind: 'sofa-back', pos: { x: 0, z: 0 } }], HERE)]).toEqual([0.158, 0, 0]);
    const way = { from: HERE, to: THERE, floor: 0.158 };
    expect([poseAt(way, 0).y, poseAt(way, Infinity).y]).toEqual([1.15, 0.188]);
    const { piece, plane } = drawn();
    showPlane(piece, { id: 'sack-plane_e', label: { by: ann, at: 1, opens: 'all', flew: FLEW }, ore: noOre(), owes: noOre(), stands: true } as Crate, 0.158);
    expect(plane.position.y).toBe(0.188);
  });
  it('whatever any part of it touches on its way is in its way', () => {
    // (A crumb there.)
    const at = ({ x, y, z }: THREE.Vector3) => [x, y, z, x + 1e-4, y, z, x, y, z + 1e-4];
    for (const way of [...ways.slice(0, 3), { from: HERE, to: THERE, floor: 0.158 }]) {
      expect(fliesClear(way, [])).toBe(true);
      const { piece, plane } = drawn();
      piece.position.set(way.to.x, 0, way.to.z);
      const edges = new THREE.Box3();
      for (let part = 0.01; part < 1; part += 0.07) {
        const { x, y, z, pitch, roll } = poseAt(way, part * secondsOf(way));
        plane.position.set(x - way.to.x, y, z - way.to.z);
        plane.rotation.set(-pitch, headingOf(way), roll, 'YXZ');
        piece.updateMatrixWorld(true);
        plane.traverse((mesh) => {
          if (!(mesh instanceof THREE.Mesh)) return;
          for (let i = 0; i < mesh.geometry.attributes.position.count; i += 3) {
            const corner = mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
            edges.expandByPoint(corner);
            const gone = (corner.x - way.from.x) * Math.sin(headingOf(way)) + (corner.z - way.from.z) * Math.cos(headingOf(way));
            if (gone > 0 && corner.y > (way.floor ?? 0) + 0.06) expect(fliesClear(way, at(corner.setY(corner.y - 0.005)))).toBe(false);
          }
        });
      }
      expect(edges.max.y).toBeLessThan(1.75);
    }
    // A shelf that its nose would go through, something low where it comes down, and a rug there.
    const way = ways[2];
    const board = (y: number, tall: number) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2, tall, 0.3), new THREE.MeshBasicMaterial());
      box.position.set(0, y, 0.6);
      return solidAhead([new THREE.Group().add(box)], way.from, 0);
    };
    expect([board(1.45, 0.02), board(0.05, 0.1), board(0.018, 0.036), board(1.72, 0.02)].map((solid) => fliesClear(way, solid))).toEqual([false, false, true, true]);
  });
  it('it is no bigger than it says, and what is printed on the page is to be seen on its wings', () => {
    const { piece, plane } = drawn();
    const size = new THREE.Box3().setFromObject(plane).getSize(new THREE.Vector3());
    expect([size.x, size.z].map((one) => Math.round(one * 100) / 100)).toEqual([PLANE.wide, PLANE.long]);
    // (World has every mesh of a piece that is to be seen `visible`, each frame.)
    const printed = () => {
      piece.traverse((part) => { if (part instanceof THREE.Mesh) part.visible = true; });
      let lines = false;
      plane.traverseVisible((part) => { if (part === print) lines = true; });
      return lines;
    };
    const print = plane.children[1].children[0];
    // All of it is hidden with the room.
    plane.traverse((part) => expect(part instanceof THREE.Mesh || part instanceof THREE.Group).toBe(true));
    const of = (ore: SomeOre) => showPlane(piece, { id: 'sack-plane_d', label: { by: ann, at: 1, opens: 'all' }, ore: { ...noOre(), ...ore }, owes: noOre(), stands: true } as Crate);
    of({ [SIGN]: 1 });
    expect(printed()).toBe(true);
    of({ [PAPER]: 1 });
    expect(printed()).toBe(false);
    expect([FURNITURE_DEFS['paper-plane'].footprint, FURNITURE_DEFS['paper-plane'].device?.kind]).toEqual([null, 'giftSack']);
  });
});

describe('in a room', () => {
  const fox = () => {
    let arrive = async (): Promise<void> => {};
    const player = { getPosition: () => HERE, releaseDevice() {}, navigateToDevice: (_: unknown, hooks: { onArrived(): Promise<void> }) => { arrive = hooks.onArrived; } } as unknown as Player;
    return { player, arrives: () => arrive() };
  };

  it('out of any loose page, and not out of the pages of a book', async () => {
    expect(foldable()).toEqual([SIGN, PAPER]);
    expect([await throws(BOOK), await throws(), readPack()[SIGN]]).toEqual(['gone', null, 1]);
    const [{ id, label, ore }] = planes();
    expect([isSack(id), nameOf(id), /^sack-\w{1,16}$/.test(id), readAllFurniture().get(id), whoseWords({ id, label }), ore[SIGN]]).toEqual([true, 'paper plane', true, expect.objectContaining({ kind: 'paper-plane', ...THERE }), 'Ann\'s paper plane', 1]);
    expect(label).toEqual({ by: ann, at: expect.any(Number), opens: 'all', flew: FLEW });
    // (Written down as a sack: an older version would take anything else out of a room again.)
    expect(doc.getMap('furniture').get(id)).toMatchObject({ kind: 'gift-sack', ...THERE });
    expect(asCrateLabel(label)).toEqual(label);
    for (const flew of [7, null, {}, HERE, { ...FLEW, x: '1' }, { ...FLEW, x: Infinity }, { ...FLEW, to: { x: 1e6, z: 0 } }, { ...FLEW, to: null }, { to: THERE }]) expect(asCrateLabel({ ...label, flew })).toEqual({ by: ann, at: label.at, opens: 'all' });
  });

  it('it starts from where the fox is by then, as its way does that was looked at', async () => {
    let free = (): void => {};
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { free = () => done(what()); }) } });
    const at = { ...HERE };
    const seen: Array<{ x: number; z: number }> = [];
    const one = throwPlane(SIGN, () => ({ ...at }), () => { seen.push({ ...at }); return THERE; }, () => Infinity);
    at.x = -2;
    free();
    expect([await one, seen]).toEqual([null, [{ x: -2, z: -4 }]]);
    vi.stubGlobal('navigator', {});
    expect(planes().find(({ ore }) => ore[SIGN] === 1)!.label.flew).toEqual({ x: -2, z: -4, to: THERE });
    expect(await throwPlane(SIGN, () => null, () => THERE, () => Infinity)).toBe('coming');
  });

  it('a story on one page is one as well, and a longer one isn’t', () => {
    const story = (pages: number) => kindOfPrint({ what: 'story', title: '', pages: Array.from({ length: pages }, (_, i) => ({ text: `Page ${i}` })), by: ann } as never) as PageKind;
    const [short, long] = [story(1), story(2)];
    expect(foldable({ ...noOre(), [short]: 1, [long]: 1 })).toEqual([short]);
  });

  it('whoever clicks it goes there and has the page, and nobody has it twice', async () => {
    await throws();
    follow();
    const [{ id }] = planes();
    play(bo, {});
    const { player, arrives } = fox();
    goToSack(id, player);
    await arrives();
    expect([readPack()[SIGN], planes(), readAllFurniture().has(id), said.splice(0)]).toEqual([1, [], false, [expect.stringMatching(/^✈️ You unfolded a paper plane of Ann’s: 1 sign “Bar ‹this› way”. You have it in your pack\.$/)]]);
    await arrives();
    expect([readPack()[SIGN], said.splice(0)]).toEqual([1, ['Somebody else has picked it up already.']]);
    // And throws it back. Each has records of their own for that, and not more of them with each throw.
    expect([await throws(), readPack()[SIGN] ?? 0, planes()[0].id === id]).toEqual([null, 0, false]);
    follow();
    const back = fox();
    play(ann);
    goToSack(planes()[0].id, back.player);
    await back.arrives();
    expect([readPack()[SIGN], said.splice(0)[0]]).toEqual([2, expect.stringMatching(/^✈️ You unfolded a paper plane of Bo’s/)]);
    // With a full pack it stays where it is.
    await throws(PAPER);
    follow();
    expect([planes()[0].id, crates().length]).toEqual([id, 2]);
    play(bo, { iron: PACK_LIMIT });
    goToSack(planes()[0].id, back.player);
    expect([said.splice(0), planes().length]).toEqual([['✈️ Your pack is full, so the paper plane stays where it is.'], 1]);
  });

  it('nobody is told that it is a present, and one that is empty is swept away', async () => {
    await throws();
    play(bo, {});
    expect(tendSacks()).toEqual([]);
    const [{ id }] = planes();
    expect(crateOf(id)!.stands).toBe(true);
    follow();
    const { player, arrives } = fox();
    goToSack(id, player);
    await arrives();
    play(ann);
    expect(tendSacks()).toEqual([]);
  });

  it('one that was put away comes out again for anybody, and who plays an older version has a sack', async () => {
    await throws();
    const [{ id }] = planes();
    for (const who of [bo, ann]) {
      play(who);
      expect(mayPutOut(crateOf(id)!, false)).toBe(false);
      deleteFurnitureItem(id);
      expect([planes(), mayPutOut(crateOf(id)!, false), putOutAgain(id, () => THERE)]).toEqual([[], true, { id }]);
    }
    deleteFurnitureItem(id);
    writeFurnitureItem({ id, kind: 'gift-sack', pos: THERE, rot: 0, movable: true });
    follow();
    expect([planes().length, readAllFurniture().get(id)!.kind]).toEqual([1, 'paper-plane']);
    const { player, arrives } = fox();
    play(bo, {});
    goToSack(id, player);
    await arrives();
    expect([readPack()[SIGN], mayPutOut(crateOf(id)!, true)]).toEqual([1, false]);
  });

  it('if two pick it up in the same moment both have the page, and the plane isn’t used or shown any more', async () => {
    await throws();
    const [{ id }] = planes();
    const before = Y.encodeStateAsUpdate(doc);
    const elsewhere = new Y.Doc();
    Y.applyUpdate(elsewhere, before);
    play(bo, {});
    await takeOut(id);
    const here = doc;
    bindAll(elsewhere);
    play({ key: 'cy-key', name: 'Cy' }, {});
    expect([await takeOut(id), readPack()[SIGN]]).toEqual([expect.anything(), 1]);
    Y.applyUpdate(here, Y.encodeStateAsUpdate(elsewhere));
    bindAll(here);
    play(ann);
    expect([crateOf(id)!.owes[SIGN], mayPutOut(crateOf(id)!, true), await throws(), planes()[0].id === id]).toEqual([1, false, null, false]);
  });

  it('furniture may stand beside one, as long as a fox gets to it from somewhere', async () => {
    await throws();
    follow();
    const [{ id }] = planes();
    const front = { x: THERE.x, z: THERE.z + 0.75 };
    const [needs] = neededFor(id, front, () => true);
    expect([needs, ...needs.or!].every(({ x, z }) => Math.abs(Math.hypot(x - THERE.x, z - THERE.z) - 0.75) < 1e-9)).toBe(true);
    expect([needs.or!.length, neededFor(id, front, () => false)]).toEqual([7, []]);
  });

  it('not without a page, with a ship that is full, where there is no floor for it, or with too many here', async () => {
    expect([await throws(SIGN, 0), await throwPlane(SIGN, () => HERE, () => null, () => Infinity)]).toEqual(['heavy', 'no floor']);
    full = true;
    expect([await throws(), planes()]).toEqual(['unsaved', []]);
    full = false;
    setRoomStateArrivedCheck(() => false);
    expect(await throws()).toBe('coming');
    setRoomStateArrivedCheck(() => true);
    play(ann, { [PAPER]: MOST_PLANES + 1 });
    for (let i = 0; i < MOST_PLANES; i++) expect(await throws(PAPER)).toBeNull();
    expect([await throws(PAPER), readPack()[PAPER], planes().length]).toEqual(['many', 1, MOST_PLANES]);
    // (Nor does one that was put away come out again then.)
    const [{ id }] = planes();
    deleteFurnitureItem(id);
    expect([await throws(PAPER), putOutAgain(id, () => THERE), planes().length, outRefusal('many', nameOf(id))]).toEqual([null, 'many', MOST_PLANES, throwRefusal('many')]);
    expect((['gone', 'unsaved', 'heavy', 'many', 'no floor', 'coming', 'bare'] as const).map(throwRefusal).every((words) => words.length > 20 && !words.includes('undefined'))).toBe(true);
  });
});

it('the PACK page asks which page, once one wants to fold one', () => {
  const all: Array<{ kind: PageKind; title: string }> = [{ kind: SIGN, title: 'Bar <this> way' }, { kind: PAPER, title: '' }];
  const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const presses = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
  expect([planePart({ all: [], picks: false, refused: '' }), presses(planePart({ all, picks: false, refused: '' }))]).toEqual(['', ['fold']]);
  const asks = planePart({ all, picks: true, refused: 'No.' });
  expect([words(asks), presses(asks)]).toEqual(['✈️ FOLD A PAPER PLANE Out of which page? It flies where your fox looks, and whoever picks it up has the page. BAR &lt;THIS&gt; WAY A BLANK PAGE No.', ['fold', `throw:${SIGN}`, `throw:${PAPER}`]]);
  expect(pickedUpWords({ took: { ...noOre(), [PAPER]: 1 }, rest: noOre() }, { by: bo, at: 1, opens: 'all' }, true)).toBe('✈️ You unfolded your paper plane: 1 stack of paper.');
});
