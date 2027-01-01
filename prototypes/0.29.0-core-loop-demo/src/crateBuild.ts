/**
 * 📦 A crate: an open bin with orange corners, like the storage trunk's, with all that is in
 * it for all to see, a lump of ore, 🧱 a beam, plate, blanket or pipe, 🧵 a spool of yarn, 🧶 a roll of fabric or 📖 a book for each unit, and a
 * plate on its front and back that says whose it is and who else it is for. 🛠️ The box of a
 * machine has a lid on it, and its plate says what is in there. 📈 If that came out broken, the lid
 * lies askew, and sparks fly out. 🧶 And a pile of fabric is no bin at all: its rolls lie on one another in a cradle, each with its own
 * knit all around it (rollBuild.ts). 🏷️ A printed label that its owner stuck on it is under the plate, which goes up a little for that.
 *
 * World shows what is in it with showCrate, and what is on the plate. Local frame (rot 0):
 * the front is at −z, as at every machine. Pinned by crateBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lyingBook } from './bookBuild';
import { isBook } from './bookKinds';
import { CARGO, GADGETS, unitsOf, type CargoKind, type GadgetKind } from './cargo';
import type { Cargo } from './cargo';
import { lyingSpool } from './coneBuild';
import { boxOf, isPile, type Crate } from './crates';
import { plateWords } from './cratePanel';
import type { TagWords } from './crateTag';
import type { Offer } from './dealHere';
import { goesTo } from './freight';
import type { BuildCtx } from './furniture';
import { GADGET_SHAPES, gadgetSkin } from './gadgetShapes';
import { MATERIAL_LOOKS } from './materialShapes';
import { heap } from './minerGear';
import { MATERIALS } from './moduleBuild';
import type { MaterialKind } from './moduleBuild';
import { eachOre, noOre, oreInfo, printsIn, rollsIn, spoolsIn } from './ore';
import { buildRolls, lyingRoll } from './rollBuild';
import type { RollKind } from './rollKinds';
import { colorsOf } from './rolls';
import { TAG, paintTag } from './signPaint';
import { yarnLook } from './yarn';

/** The bin, m, and how thick its sides are. */
const WIDE = 0.86;
const TALL = 0.62;
const SIDE = 0.035;
const FLOOR_Y = 0.13;
/** The plate, and its canvas. */
const PLATE = { wide: 0.5, tall: 0.2, w: 320, h: 128 } as const;
/** 🏷️ How much higher the plate is over a label, and lower that is than the plate would be, m. */
const APART = 0.108;

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

/** Where each unit lies, from the floor up and from the middle out, so that a few of them are
 *  seen over the sides: three layers of four by four, the third without its corners, and the
 *  last few on top of them, over the rim. */
const LAYER_Y = 0.132;
const LAYERS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = (() => {
  const four = [1.5, 0.5, -0.5, -1.5];
  const all = four.flatMap((x) => four.map((z) => [x, z] as const)).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  return [all, all, all.slice(0, 12), [[-0.6, -1], [0.6, -1], [-1, 0], [0, 0.1], [1, 0], [0.1, 1]]];
})();
const SPOTS = LAYERS.flatMap((layer, i) => layer.map(([x, z]) => new THREE.Vector3(x * 0.182, FLOOR_Y + i * LAYER_Y, z * 0.182)));
/** The same from the left to the right: building materials are stacked at one end, each kind by
 *  itself, and the ore is heaped beside them. */
const ACROSS = [...SPOTS.keys()].sort((a, b) => SPOTS[b].x - SPOTS[a].x || SPOTS[b].z - SPOTS[a].z || a - b);
/** All of them, and what lies there. */
const HEAP = new THREE.Box3().setFromPoints([...SPOTS, ...SPOTS.map(({ x, y, z }) => new THREE.Vector3(x, y + 0.075, z))]).expandByScalar(0.1);

/** How a lump of ore lies in each spot, every one another way… */
const LUMP_AT = SPOTS.map(({ x, y, z }, i) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y + 0.075, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(i * 1.7, i * 2.4, i * 0.9, 'ZYX')), new THREE.Vector3(1, 0.86, 0.94 + (i % 3) * 0.05),
));
/** …and something that was made: in line, if not quite. */
const MADE_AT = SPOTS.map((at, i) => new THREE.Matrix4().makeRotationY(((i * 5) % 7 - 3) * 0.02).setPosition(at));
const SPOOL_AT = MADE_AT.map((at, i) => (i % 2 ? at : at.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI))));
/** How high each of those is, all of them being as long. (A plate is thicker than others are,
 *  or there would be nothing between one and the next.) */
const MADE_LONG = 0.174;
const MADE_HIGH: Readonly<Record<MaterialKind, number>> = { beam: 0.112, plate: 0.066, insulation: 0.126, copper: 0.104 };
const PLATE_THICK = 2.3;
const SPOOL_THICK = 0.126;
const BOOK_THICK = 0.082;
const GADGET_HIGH: Readonly<Record<GadgetKind, number>> = { motor: 0.112, board: 0.145, block: 0.118, nozzle: 0.126, bell: 0.13, cylinder: 0.1, valve: 0.12, ring: 0.05, panel: 0.05, squaretube: 0.09, roundtube: 0.062, hose: 0.08 };

interface CrateLook {
  fill(cargo: Cargo): void;
  /** 🛠️ Whether there is a lid on it, 📈 and that askew. */
  shut(isBox: boolean, broken: boolean): void;
  /** 🧶 These rolls lie there on one another, and no crate; or null. */
  pile(rolls: readonly RollKind[] | null): void;
  /** What the plate says, in two lines, and in which colors, if not as on any other. */
  say(words: readonly [string, string], colors?: typeof SENT | typeof BROKEN): void;
  /** 🏷️ What is on a label under that, if there is one. */
  tag(words: TagWords | undefined): void;
}

/** 📮 The plate of one that is sent somewhere is seen from afar. */
const SENT = { ground: '#f5c518', edge: '#14181e', ink: '#14181e', small: '#4a3a00' } as const;
/** 📈 And of one with something broken in it, too. */
const BROKEN = { ground: '#14181e', edge: '#ff5a3c', ink: '#f3e6c8', small: '#ff7a5c' } as const;

/** 🧶 What keeps a pile of rolls from rolling away: two rails, with a stop at each end. */
const CRADLE_Y = 0.045;
const cradle = (): THREE.BufferGeometry => boxes([-0.27, 0.27].flatMap((x): Box[] => [
  [0.07, CRADLE_Y, 0.86, x, CRADLE_Y / 2, 0], ...[-1, 1].map((s): Box => [0.07, 0.13, 0.03, x, 0.065, s * 0.425]),
]));

export function buildCrate({ m, place, attach }: BuildCtx): void {
  const [half, sideY] = [WIDE / 2, (TALL + FLOOR_Y) / 2];
  const high = TALL - FLOOR_Y;
  const feet = place(boxes([
    ...[-0.29, 0.29].map((x): Box => [0.1, 0.08, WIDE - 0.04, x, 0.04, 0]), [WIDE - 0.02, 0.05, WIDE - 0.02, 0, FLOOR_Y - 0.025, 0],
  ]), m(0x14181e, 0.9, 0.1), 0, 0, 0);
  const sides = place(boxes([
    // (Two of its sides reach into the others, or light shows through the seams.)
    ...[-1, 1].flatMap((s): Box[] => [[WIDE, high, SIDE, 0, sideY, s * (half - SIDE / 2)], [SIDE, high, WIDE - SIDE, s * (half - SIDE / 2), sideY, 0]]),
    // Ribs, clear of the plates.
    ...[-0.31, 0.31].flatMap((x) => [-1, 1].map((s): Box => [0.05, high - 0.08, 0.016, x, sideY, s * (half + 0.004)])),
    ...[-0.2, 0, 0.2].flatMap((z) => [-1, 1].map((s): Box => [0.016, high - 0.08, 0.05, s * (half + 0.004), sideY, z])),
  ]), m(0xb8bec6, 0.65, 0.35), 0, 0, 0);
  const corners = place(boxes([
    ...[-1, 1].flatMap((x) => [-1, 1].flatMap((z): Box[] => [
      [0.09, TALL - 0.08, 0.02, x * (half - 0.045), (TALL + 0.08) / 2, z * (half + 0.006)], [0.02, TALL - 0.08, 0.09, x * (half + 0.006), (TALL + 0.08) / 2, z * (half - 0.045)],
    ])),
    // The rim, over the ends of the corners.
    ...[-1, 1].flatMap((s): Box[] => [[WIDE + 0.054, 0.03, 0.064, 0, TALL, s * (half - 0.005)], [0.064, 0.03, WIDE - 0.074, s * (half - 0.005), TALL, 0]]),
  ]), m(0xe8760a, 0.5, 0.4), 0, 0, 0);

  /** Any number of one thing, up to a crate full of them. */
  const manyOf = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geometry, material, SPOTS.length);
    // (Or it would go by how many there were as it was first looked for.)
    [mesh.boundingBox, mesh.boundingSphere] = [HEAP.clone(), HEAP.getBoundingSphere(new THREE.Sphere())];
    mesh.userData.disposeInstances = () => mesh.dispose();
    attach(mesh);
    return mesh;
  };
  const ore = manyOf(new THREE.IcosahedronGeometry(0.098, 0), m(0xffffff, 0.75, 0.15));
  ore.setColorAt(0, new THREE.Color());
  const made = new Map<CargoKind | MaterialKind, THREE.InstancedMesh>(MATERIALS.map(({ kind }) => {
    const { shape, skin } = MATERIAL_LOOKS[kind];
    return [kind, manyOf(shape(MADE_LONG, MADE_HIGH[kind]).scale(1, kind === 'plate' ? PLATE_THICK : 1, 1), m(...skin))];
  }));
  // 🧵 Spools of yarn, every other one the other way round, and the flecks of those that have some.
  const spool = lyingSpool(MADE_LONG, SPOOL_THICK);
  const [yarn, flecks] = [manyOf(spool.yarn, m(0xffffff, 0.8, 0)), manyOf(spool.flecks, m(0xffffff, 0.6, 0))];
  const cores = manyOf(spool.core, m(0xd8c39a, 0.9, 0));
  // 🧶 Rolls of fabric, with bands of the yarn that there is most of beside the first.
  const roll = lyingRoll(MADE_LONG, SPOOL_THICK);
  const [cloth, bands, tubes] = [manyOf(roll.cloth, m(0xffffff, 0.95, 0)), manyOf(roll.bands, m(0xffffff, 0.95, 0)), manyOf(roll.core, m(0xb99b6b, 0.9, 0))];
  // 📖 Books, and paper that has no cover yet: only what is between two of those.
  const book = lyingBook(MADE_LONG, BOOK_THICK);
  const [covers, leaves] = [manyOf(book.cover, m(0xffffff, 0.8, 0)), manyOf(book.leaves, m(0xf4efe2, 0.95, 0))];
  for (const mesh of [yarn, flecks, cloth, bands, covers]) mesh.setColorAt(0, new THREE.Color());
  for (const { kind } of GADGETS) made.set(kind, manyOf(GADGET_SHAPES[kind](MADE_LONG, GADGET_HIGH[kind]), gadgetSkin()));

  // 🛠️ The lid, with a strap across: as good as not there on any other. (World shows every part of a
  // piece anew in each frame.)
  const lid = [
    place(boxes([[WIDE + 0.03, 0.045, WIDE + 0.03, 0, TALL + 0.036, 0]]), m(0xb8bec6, 0.65, 0.35), 0, 0, 0),
    place(boxes([
      ...[-1, 1].flatMap((s): Box[] => [[WIDE + 0.06, 0.03, 0.07, 0, TALL + 0.054, s * (half - 0.02)], [0.07, 0.03, WIDE + 0.06, s * (half - 0.02), TALL + 0.054, 0]]),
      [WIDE - 0.06, 0.02, 0.1, 0, TALL + 0.062, 0],
    ]), m(0xe8760a, 0.5, 0.4), 0, 0, 0),
  ];
  // 📈 What flies out of it then: a few sparks, each of them there for a moment now and then.
  const sparks = Array.from({ length: 5 }, (_, i) => {
    const [turn, far] = [i * 2.4, half - 0.06 - (i % 2) * 0.1];
    const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.035 - (i % 2) * 0.01), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xfff3c4 : 0xffc23c, toneMapped: false, transparent: true, opacity: 0 }));
    spark.position.set(Math.cos(turn) * far, TALL + 0.11 + (i % 3) * 0.06, Math.sin(turn) * far);
    // (Set as it is drawn: World sees to how solid the room's pieces are before that.)
    spark.onBeforeRender = () => {
      const t = performance.now() / 1000 + i * 1.7;
      (spark.material as THREE.MeshBasicMaterial).opacity = Math.sin(t * 23) + Math.sin(t * 5.3 + i) > 1.1 ? 1 : 0;
    };
    attach(spark);
    return spark;
  });

  const rolls = buildRolls(m);
  rolls.mesh.position.y = CRADLE_Y;
  attach(rolls.mesh);
  const rails = place(cradle(), m(0xe8760a, 0.5, 0.4), 0, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = PLATE.w;
  canvas.height = PLATE.h;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const both = (): THREE.BufferGeometry => mergeGeometries([-1, 1].map((s) => (
    new THREE.PlaneGeometry(PLATE.wide, PLATE.tall).rotateY(s < 0 ? Math.PI : 0).translate(0, sideY, s * (half + 0.014)))));
  const plates = place(both(), new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0 }), 0, 0, 0);
  // 🏷️ (What is on it is painted once there is one.)
  const paper = m(0xffffff, 0.95, 0);
  const tags = place(both().translate(0, -APART, 0), paper, 0, 0, 0);
  tags.scale.setScalar(1e-4);
  let [tagged, piled] = ['', false];

  const tint = new THREE.Color();
  let shown = '';
  const look: CrateLook = {
    fill(cargo) {
      // (Two who fill it at the same time get more into it than it holds, or than is to be seen.)
      const most = SPOTS.length;
      const things: Array<readonly [mesh: THREE.InstancedMesh, color?: number, fleck?: number]> = [
        ...CARGO.flatMap(({ kind, part, gadget }) => (part || gadget ? Array.from({ length: Math.min(most, unitsOf(cargo, kind)) }, () => [made.get(part ?? kind)!] as const) : [])),
        ...spoolsIn(cargo).flatMap((kind) => {
          const { color, fleck } = yarnLook(kind);
          return Array.from({ length: Math.min(most, unitsOf(cargo, kind)) }, () => [yarn, color, fleck?.color] as const);
        }),
        ...rollsIn(cargo).flatMap((kind) => {
          const [color, band] = colorsOf(kind);
          return Array.from({ length: Math.min(most, unitsOf(cargo, kind)) }, () => [cloth, color, band] as const);
        }),
        ...printsIn(cargo).flatMap((kind) => Array.from({ length: Math.min(most, unitsOf(cargo, kind)) }, () => (isBook(kind) ? [covers, oreInfo(kind).color] as const : [leaves] as const))),
        ...heap(eachOre((kind) => cargo[kind]), most, most).map((color) => [ore, color] as const),
      ];
      const all = [ore, yarn, flecks, cores, cloth, bands, tubes, covers, leaves, ...made.values()];
      for (const mesh of all) mesh.count = 0;
      for (const [i, spot] of ACROSS.filter((at) => at < things.length).entries()) {
        const [mesh, color, fleck] = things[i];
        const at = (mesh === ore ? LUMP_AT : mesh === yarn ? SPOOL_AT : MADE_AT)[spot];
        if (color !== undefined) mesh.setColorAt(mesh.count, tint.set(color));
        mesh.setMatrixAt(mesh.count++, at);
        const [inside, over] = mesh === cloth ? [tubes, bands] : mesh === covers ? [leaves, bands] : [cores, flecks];
        if (mesh === yarn || mesh === cloth || mesh === covers) inside.setMatrixAt(inside.count++, at);
        if (fleck === undefined) continue;
        over.setColorAt(over.count, tint.set(fleck));
        over.setMatrixAt(over.count++, at);
      }
      for (const mesh of all) mesh.instanceMatrix.needsUpdate = true;
      for (const { instanceColor } of [ore, yarn, flecks, cloth, bands, covers]) instanceColor!.needsUpdate = true;
    },
    shut(isBox, broken) {
      for (const part of lid) {
        part.scale.setScalar(isBox ? 1 : 1e-4);
        part.rotation.set(broken ? 0.05 : 0, broken ? 0.1 : 0, broken ? 0.09 : 0);
        part.position.set(broken ? 0.02 : 0, broken ? 0.05 : 0, 0);
      }
      for (const spark of sparks) spark.scale.setScalar(isBox && broken ? 1 : 1e-4);
    },
    pile(kinds) {
      piled = kinds !== null;
      for (const part of [feet, sides, corners, plates]) part.scale.setScalar(kinds ? 1e-4 : 1);
      tags.scale.setScalar(tagged && !piled ? 1 : 1e-4);
      rails.scale.setScalar(kinds ? 1 : 1e-4);
      rolls.show(kinds ?? []);
    },
    say(words, colors) {
      if (words.join('\n') === shown) return;
      shown = words.join('\n');
      paintPlate(canvas.getContext('2d')!, PLATE, words, colors);
      map.needsUpdate = true;
    },
    tag(says) {
      const is = says ? JSON.stringify(says) : '';
      if (is === tagged) return;
      tagged = is;
      tags.scale.setScalar(is && !piled ? 1 : 1e-4);
      plates.position.y = is ? APART : 0;
      if (!says) return;
      if (!paper.map) {
        const on = document.createElement('canvas');
        [on.width, on.height] = [TAG.w, TAG.h];
        paper.map = new THREE.CanvasTexture(on);
        paper.map.colorSpace = THREE.SRGBColorSpace;
        paper.needsUpdate = true;
      }
      paintTag((paper.map.image as HTMLCanvasElement).getContext('2d')!, says);
      paper.map.needsUpdate = true;
    },
  };
  look.fill(noOre());
  look.shut(false, false);
  look.pile(null);
  plates.userData.crateLook = look;
}

/** Two lines of words on a plate: the first big, or all there is. */
export function paintPlate(
  c2d: CanvasRenderingContext2D, { w, h }: { w: number; h: number }, [first, then]: readonly [string, string],
  { ground, edge, ink, small }: { ground: string; edge?: string; ink: string; small: string } = { ground: '#14181e', edge: '#e8760a', ink: '#f3e6c8', small: '#ffb454' },
): void {
  c2d.fillStyle = ground;
  c2d.fillRect(0, 0, w, h);
  if (edge) {
    c2d.strokeStyle = edge;
    c2d.lineWidth = 6;
    c2d.strokeRect(5, 5, w - 10, h - 10);
  }
  c2d.textAlign = 'center';
  c2d.textBaseline = 'middle';
  const write = (text: string, y: number, most: number, color: string): void => {
    let size = most;
    do c2d.font = `bold ${size}px monospace`; while (c2d.measureText(text).width > w - 36 && --size > 12);
    c2d.fillStyle = color;
    c2d.fillText(text, w / 2, y, w - 36);
  };
  write(first, then ? h * 0.36 : h / 2, 46, ink);
  if (then) write(then, h * 0.72, 32, small);
}

/** Show what is in a crate, whose it is, 🏷️ and what of it is for sale; nothing in it and a blank plate for one that
 *  says nothing of itself. */
export function showCrate(item: THREE.Object3D, crate: Pick<Crate, 'label' | 'ore'> | undefined, offers: readonly Offer[] = []): void {
  const box = crate ? boxOf(crate) : null;
  const pile = crate && isPile(crate) ? rollsIn(crate.ore).flatMap((kind) => Array.from({ length: crate.ore[kind] }, () => kind)) : null;
  const colors = crate && goesTo(crate.label) !== null ? SENT : box?.broken ? BROKEN : undefined;
  item.traverse((part) => {
    const look = part.userData.crateLook as CrateLook | undefined;
    look?.fill(box || pile ? noOre() : crate?.ore ?? noOre());
    look?.shut(box !== null, box?.broken === true);
    look?.pile(pile);
    look?.say(crate ? plateWords(crate, offers) : ['', ''], colors);
    look?.tag(crate?.label.tag);
  });
}
