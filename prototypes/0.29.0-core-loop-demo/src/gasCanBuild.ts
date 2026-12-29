/**
 * 🛢️ A gas can (gasCan.ts), after Dorkmo's picture of one (2026-12-28): a white cylinder that has
 * seen some use, strapped into a tall frame of steel on a pallet, with a collar round its valve, a
 * hand wheel and a gauge on top.
 *
 * World shows what is in it with showCan: the stripe round it has the color of the tanks that are
 * for that (hullTank.ts), the needle of the gauge says how full it is, and a plate on the frame says
 * whose it is. Local frame (rot 0): the front is at −z, as at every machine. Pinned by
 * gasCanBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Crate } from './crates';
import { paintPlate } from './crateBuild';
import type { Offer } from './dealHere';
import { goesTo } from './freight';
import type { BuildCtx } from './furniture';
import { fluidsIn, fullness } from './gasCan';
import { canPlate } from './gasCanPanel';
import { noOre } from './ore';
import { boxPart, inColors, painted, tubePart } from './paintedParts';
import type { Painted } from './paintedParts';

const STEEL = 0x68758f;
const LIT = 0x7f8ca8;
const DARK = 0x434e63;
const HOLE = 0x10141c;
const RIVET = 0xa3afc6;
const DECK = 0x515c71;
const RUST = 0x7d6258;
const WHITE = 0xe6e6e0;
const BRASS = 0xb5813c;
const COPPER = 0xc8713f;
const WHEEL = 0x55607a;

/** The frame, m: from the middle to the outside of its posts, how thick those are, the top of the
 *  pallet under it, and how high it all is. */
const OUT = 0.47;
const POST = 0.07;
const DECK_Y = 0.165;
const TOP = 1.88;
const AT = OUT - POST / 2;
/** Where the rails are, half way up. */
const RAIL_Y = 0.96;
/** The cylinder: how thick it is, where it begins and ends to be straight, and where its valve is. */
const BODY = { r: 0.335, low: 0.36, high: 1.42, foot: 0.25, shoulder: 1.575 } as const;
const STRAP_Y = 1.075;
const STRIPE_Y = 1.25;
/** The clamps over the seam down its side. */
const CLAMPS_Y = [0.58, 1.17] as const;

const ENDS = [-1, 1] as const;
const CORNERS = ENDS.flatMap((x) => ENDS.map((z) => [x, z] as const));

/** A bar from one place to another, `wide` across and `flat` the other way. */
function bar(from: THREE.Vector3, to: THREE.Vector3, wide: number, flat: number): THREE.BufferGeometry {
  const along = to.clone().sub(from);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
  return new THREE.BoxGeometry(wide, along.length(), flat).applyQuaternion(turn).translate(...from.clone().add(to).multiplyScalar(0.5).toArray());
}

/** A plate with three corners, as big as this, in the corner of a frame: upright, with one edge along
 *  a post and one along a rail. `side`: along x, or z. */
function gusset(size: number, x: number, y: number, z: number, to: number, up: number, side: 'x' | 'z'): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(to * size, 0), new THREE.Vector2(0, up * size)]);
  const plate = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false }).translate(0, 0, -0.006);
  return (side === 'x' ? plate : plate.rotateY(-Math.PI / 2)).translate(x, y, z);
}

/** Parts that are made of triangles one by one go with others only if those are, too. */
const loose = (shape: THREE.BufferGeometry): THREE.BufferGeometry => (shape.index ? shape.toNonIndexed() : shape);
const all = (parts: readonly Painted[]): THREE.BufferGeometry => painted(parts.map(([shape, color]) => [loose(shape), color] as const));

/** One side of the frame has these on it, on the outside: each at so far along it, and so high. */
function onSide(way: 'x' | 'z', end: number, along: number, y: number, wide: number, high: number, thick: number, out = OUT): THREE.BufferGeometry {
  return way === 'z' ? boxPart(wide, high, thick, along, y, end * (out + thick / 2)) : boxPart(thick, high, wide, end * (out + thick / 2), y, along);
}

/** The marks on its floor that keep one from slipping, where one can see it round the cylinder. */
function tread(): Painted[] {
  const line = Array.from({ length: 9 }, (_, i) => (i - 4) * 0.095);
  return line.flatMap((x, i) => line.flatMap((z, j): Painted[] => (Math.hypot(x, z) < 0.29 ? [] : [
    [new THREE.PlaneGeometry(0.05, 0.012).rotateX(-Math.PI / 2).rotateY(((i + j) % 2 ? 1 : -1) * (Math.PI / 4)).translate(x, DECK_Y + 0.0075, z), LIT],
  ])));
}

/** Where the paint is off its posts and rails: one long stretch each, here and there on each side. */
const WORN = [[-0.44, 1.52, 0.09], [-0.43, 0.62, 0.13], [0.45, 1.3, 0.1], [0.43, 0.45, 0.07], [0.44, 1.62, 0.05]] as const;
const WORN_RAILS = [[-0.2, TOP - 0.05, 0.1], [0.24, TOP - 0.035, 0.06], [0.33, RAIL_Y + 0.012, 0.05]] as const;
function worn(): Painted[] {
  return (['x', 'z'] as const).flatMap((side, i) => ENDS.flatMap((end): Painted[] => [
    ...WORN.map(([along, y, tall]): Painted => [onSide(side, end, along * (i ? 1 : -1), y + end * 0.05, 0.014, tall, 0.001), RUST]),
    ...WORN_RAILS.map(([along, y, wide]): Painted => [onSide(side, end, along * (i ? 1 : -1), y, wide, 0.012, 0.001, OUT - 0.007), RUST]),
  ]));
}

function frame(): Painted[] {
  const tall = TOP - DECK_Y;
  const long = 2 * OUT;
  const rail = (y: number, high: number, wide: number, color: number): Painted[] => ENDS.flatMap((s): Painted[] => [
    [boxPart(long - POST, high, wide, 0, y, s * AT), color], [boxPart(wide, high, long - POST, s * AT, y, 0), color],
  ]);
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const [low, half, up] = [DECK_Y + 0.09, RAIL_Y, TOP - 0.16];
  return [
    // The pallet: blocks at its corners and in the middle of each side, with room for forks between them.
    ...CORNERS.flatMap(([x, z]): Painted[] => [
      [boxPart(0.17, 0.115, 0.17, x * (OUT - 0.075), 0.075, z * (OUT - 0.075)), STEEL], [boxPart(0.2, 0.018, 0.2, x * (OUT - 0.08), 0.009, z * (OUT - 0.08)), LIT],
    ]),
    ...ENDS.flatMap((s): Painted[] => [[boxPart(0.13, 0.115, 0.08, 0, 0.075, s * (OUT - 0.05)), DARK], [boxPart(0.08, 0.115, 0.13, s * (OUT - 0.05), 0.075, 0), DARK]]),
    ...rail(0.014, 0.022, 0.06, DARK),
    [boxPart(long + 0.02, 0.03, long + 0.02, 0, DECK_Y - 0.018, 0), LIT],
    [boxPart(long - 0.08, 0.012, long - 0.08, 0, DECK_Y, 0), DECK],
    ...tread(),
    // The posts, the rails, and what holds them together.
    ...CORNERS.flatMap(([x, z]): Painted[] => [
      [boxPart(POST, tall, POST, x * AT, DECK_Y + tall / 2, z * AT), STEEL],
      [boxPart(0.12, 0.12, 0.12, x * (OUT - 0.045), TOP - 0.045, z * (OUT - 0.045)), LIT],
      [boxPart(0.095, 0.13, 0.095, x * (OUT - 0.04), RAIL_Y, z * (OUT - 0.04)), LIT],
      [boxPart(0.088, 0.13, 0.088, x * (OUT - 0.04), DECK_Y + 0.065, z * (OUT - 0.04)), LIT],
      [tubePart(0.028, 0.004, x * (OUT - 0.045), TOP + 0.016, z * (OUT - 0.045)), HOLE],
      ...(['x', 'z'] as const).flatMap((side): Painted[] => {
        const [across, end] = side === 'z' ? [x, z] : [z, x];
        const spot = across * (OUT - 0.045);
        return [
          [onSide(side, end, spot, TOP - 0.045, 0.03, 0.062, 0.004, OUT + 0.015), HOLE],
          ...[RAIL_Y - 0.035, RAIL_Y + 0.035, DECK_Y + 0.03, DECK_Y + 0.1].map((y): Painted => [onSide(side, end, spot, y, 0.016, 0.016, 0.006, OUT + 0.007), RIVET]),
          [gusset(0.13, x * (OUT - 0.09), TOP - 0.1, z * AT, -x, -1, 'x'), STEEL],
          [gusset(0.12, x * (OUT - 0.08), DECK_Y + 0.006, z * AT, -x, 1, 'x'), STEEL],
        ];
      }),
      [gusset(0.13, x * AT, TOP - 0.1, z * (OUT - 0.09), -z, -1, 'z'), STEEL],
      [gusset(0.12, x * AT, DECK_Y + 0.006, z * (OUT - 0.08), -z, 1, 'z'), STEEL],
    ]),
    ...rail(TOP - 0.045, 0.06, 0.055, STEEL),
    ...rail(RAIL_Y, 0.055, 0.05, STEEL),
    ...worn(),
    // Braces, across its sides and its back: none at the front, where one gets at it.
    ...ENDS.flatMap((x): Painted[] => [
      [bar(v(x * AT, up, 0.36), v(x * AT, half + 0.06, -0.36), 0.02, 0.045), DARK], [bar(v(x * AT, half - 0.06, -0.36), v(x * AT, low, 0.36), 0.02, 0.045), DARK],
    ]),
    [bar(v(-0.36, up, AT), v(0.36, half + 0.06, AT), 0.045, 0.02), DARK], [bar(v(0.36, half - 0.06, AT), v(-0.36, low, AT), 0.045, 0.02), DARK],
    // The strap round the cylinder, with its buckle, and where it is bolted to the rails.
    [new THREE.CylinderGeometry(BODY.r + 0.012, BODY.r + 0.012, 0.06, 32, 1, true).translate(0, STRAP_Y, 0), DARK],
    ...ENDS.flatMap((x): Painted[] => [
      [boxPart(0.09, 0.075, 0.03, x * (BODY.r + 0.045), STRAP_Y + 0.02, 0.06), STEEL], [boxPart(0.02, 0.02, 0.02, x * (BODY.r + 0.05), STRAP_Y + 0.02, 0.04), RIVET],
    ]),
    [boxPart(0.035, 0.085, 0.05, 0.1, STRAP_Y, -(BODY.r + 0.006)), STEEL], [boxPart(0.035, 0.085, 0.05, 0.02, STRAP_Y, -(BODY.r + 0.016)), STEEL],
  ];
}

/** Its collar has holes for hands, and is open to the front: walls between two bands. */
function collar(): Painted[] {
  const [r, low, high, open] = [0.235, 1.5, 1.84, 0.62];
  // (So far round it from the front, by the left.)
  const wall = (from: number, long: number, y: number, tall: number): Painted =>
    [new THREE.CylinderGeometry(r, r, tall, Math.max(3, Math.round(long * 7)), 1, true, Math.PI + from, long).translate(0, y, 0), WHITE];
  const rim = (from: number, long: number, y: number, thick: number): Painted =>
    [new THREE.TorusGeometry(r, thick, 6, Math.max(6, Math.round(long * 7)), long).rotateX(Math.PI / 2).rotateY(Math.PI / 2 + from + long).translate(0, y, 0), WHITE];
  const round = 2 * Math.PI - 2 * open;
  const holes = [[open + 0.35, 0.95], [2 * Math.PI - open - 1.3, 0.95]] as const;
  const solid = [[open, 0.35], [open + 1.3, 2 * Math.PI - 2 * open - 2.6], [2 * Math.PI - open - 0.35, 0.35]] as const;
  const middle = (high + low) / 2 + 0.02;
  return [
    wall(open, round, high - 0.045, 0.09), wall(open, round, low + 0.075, 0.15),
    ...solid.map(([from, long]) => wall(from, long, middle, 0.12)),
    // Its rim, and that of each hole.
    rim(open, round, high, 0.011),
    ...holes.map(([from, long]) => rim(from, long, middle + 0.06, 0.008)),
  ];
}

/** How high the valve is over the cylinder, where its outlet is. */
const OUTLET_Y = BODY.shoulder + 0.1;
const GAUGE = { x: -0.115, y: OUTLET_Y + 0.085, z: -0.02, r: 0.058 } as const;

function valve(): Painted[] {
  const y = OUTLET_Y;
  const wheel = Array.from({ length: 6 }, (_, i) => (i * Math.PI) / 3);
  const pipe = new THREE.CatmullRomCurve3([[0.14, -0.13, -0.03], [0.14, -0.04, -0.03], [0.115, -0.005, -0.02], [0.03, 0, 0]].map(([x, up, z]) => new THREE.Vector3(x, y + up, z)));
  return [
    [tubePart(0.07, 0.03, 0, y - 0.095, 0, false, 18), WHITE],
    [tubePart(0.034, 0.06, 0, y - 0.055, 0, false, 6), BRASS],
    [tubePart(0.026, 0.12, 0, y, 0, false, 12), BRASS],
    [tubePart(0.036, 0.045, 0, y + 0.055, 0, false, 6), BRASS],
    // The outlet, to the front, with its thread.
    [new THREE.CylinderGeometry(0.03, 0.03, 0.09, 6).rotateX(Math.PI / 2).translate(0, y, -0.055), BRASS],
    [new THREE.CylinderGeometry(0.034, 0.034, 0.06, 14).rotateX(Math.PI / 2).translate(0, y, -0.125), COPPER],
    ...[-0.105, -0.12, -0.135, -0.15].map((z): Painted => [new THREE.TorusGeometry(0.034, 0.005, 5, 14).translate(0, y, z), COPPER]),
    [new THREE.CylinderGeometry(0.022, 0.022, 0.004, 12).rotateX(Math.PI / 2).translate(0, y, -0.157), HOLE],
    // The hand wheel.
    [tubePart(0.014, 0.04, 0, y + 0.09, 0, false, 8), BRASS],
    [tubePart(0.056, 0.022, 0, y + 0.112, 0, false, 18), WHEEL],
    ...wheel.map((a): Painted => [tubePart(0.02, 0.026, Math.cos(a) * 0.061, y + 0.112, Math.sin(a) * 0.061, false, 8), WHEEL]),
    [tubePart(0.012, 0.02, 0, y + 0.128, 0, false, 6), COPPER],
    // The pipe beside it, and the gauge on its other side.
    [new THREE.TubeGeometry(pipe, 12, 0.012, 7), COPPER], [tubePart(0.02, 0.03, 0.14, y - 0.125, -0.03, false, 8), COPPER],
    [tubePart(0.013, 0.115, -0.06, y + 0.01, 0, true, 8), BRASS], [tubePart(0.013, 0.05, GAUGE.x, y + 0.02, 0, false, 8), BRASS],
    [new THREE.CylinderGeometry(GAUGE.r, GAUGE.r, 0.035, 20).rotateX(Math.PI / 2).translate(GAUGE.x, GAUGE.y, GAUGE.z), BRASS],
    [new THREE.CircleGeometry(GAUGE.r - 0.007, 20).rotateY(Math.PI).translate(GAUGE.x, GAUGE.y, GAUGE.z - 0.0185), 0xf7f5ec],
    // (From a quarter to eight to a quarter past four, as one reads it; the last of it is red.)
    ...Array.from({ length: 9 }, (_, i): Painted => {
      const a = needleAt(i / 8);
      return [new THREE.BoxGeometry(0.004, 0.011, 0.001).translate(0, GAUGE.r - 0.016, 0).rotateZ(a).translate(GAUGE.x, GAUGE.y, GAUGE.z - 0.0195), i > 6 ? 0xc0392b : 0x20242c];
    }),
  ];
}

/** How the needle is turned, seen from behind it, for a can this full. */
const needleAt = (full: number): number => (0.5 - full) * -1.5 * Math.PI;

/** The cylinder itself, with where it is up and round it as `uv`, for what is painted on it. */
function cylinder(): THREE.BufferGeometry {
  const { r, low, high, foot, shoulder } = BODY;
  const dome = (from: number, to: number, y: number, edge: number): THREE.Vector2[] => Array.from({ length: 7 }, (_, i) => {
    const a = from + ((to - from) * i) / 6;
    return new THREE.Vector2(edge + (r - edge) * Math.cos(a), y + (y < 1 ? low - foot : shoulder - high) * Math.sin(a));
  });
  // (With a seam where each dome is welded on.)
  const seam = (y: number): THREE.Vector2[] => [[r, y - 0.014], [r + 0.007, y - 0.008], [r + 0.007, y + 0.008], [r, y + 0.014]].map(([x, at]) => new THREE.Vector2(x, at));
  const line = [
    new THREE.Vector2(0.01, foot), ...dome(-Math.PI / 2, 0, low, 0.08), ...seam(low + 0.02), ...seam(high - 0.02), ...dome(0, Math.PI / 2, high, 0.05), new THREE.Vector2(0.001, shoulder),
  ];
  const body = new THREE.LatheGeometry(line, 32);
  const [at, uv] = [body.getAttribute('position'), body.getAttribute('uv')];
  for (let i = 0; i < at.count; i++) uv.setY(i, (at.getY(i) - foot) / (shoulder - foot));
  return body;
}

/** What is painted on it: white, worn and rusty here and there, with a yellow stripe over the one that
 *  shows what is in it. */
const PAINT = { w: 512, h: 384 } as const;
function paintBody(c2d: CanvasRenderingContext2D, seed: number): void {
  const { w, h } = PAINT;
  const up = (y: number): number => h * (1 - (y - BODY.foot) / (BODY.shoulder - BODY.foot));
  let at = seed;
  const some = (): number => {
    at = (at * 16807) % 2147483647;
    return at / 2147483647;
  };
  c2d.fillStyle = '#e4e4dd';
  c2d.fillRect(0, 0, w, h);
  // Darker towards the foot, and by the seams.
  for (let i = 0; i < 26; i++) {
    c2d.fillStyle = `rgba(120,126,136,${0.05 + some() * 0.07})`;
    c2d.fillRect(some() * w, some() * h, 14 + some() * 60, 3 + some() * 18);
  }
  c2d.fillStyle = '#e3b02f';
  c2d.fillRect(0, up(STRIPE_Y + 0.115), w, (h * 0.055) / (BODY.shoulder - BODY.foot));
  const rust = (x: number, y: number, long: number, strong: number): void => {
    const run = c2d.createLinearGradient(0, y, 0, y + long);
    run.addColorStop(0, `rgba(139,84,45,${strong})`);
    run.addColorStop(1, 'rgba(139,84,45,0)');
    c2d.fillStyle = run;
    c2d.fillRect(x, y, 2 + some() * 4, long);
  };
  for (let i = 0; i < 34; i++) rust(some() * w, up(i % 2 ? BODY.low + 0.02 : BODY.high - 0.02) + some() * 6, 8 + some() * 34, 0.25 + some() * 0.4);
  for (let i = 0; i < 22; i++) rust(some() * w, some() * h, 4 + some() * 14, 0.2 + some() * 0.35);
  for (let i = 0; i < 18; i++) {
    c2d.strokeStyle = `rgba(94,98,106,${0.25 + some() * 0.3})`;
    c2d.lineWidth = 1;
    const [x, y] = [some() * w, some() * h];
    c2d.beginPath();
    c2d.moveTo(x, y);
    c2d.lineTo(x + 6 + some() * 14, y - some() * 9);
    c2d.stroke();
  }
}

/** Some are worn in one way and some in another, and all that are alike share one picture. */
const SKINS = 4;
const skins = new Map<number, THREE.CanvasTexture>();
function skinOf(itemId: string): THREE.CanvasTexture {
  const which = [...itemId].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 99991, 7) % SKINS;
  let map = skins.get(which);
  if (!map) {
    const paint = document.createElement('canvas');
    [paint.width, paint.height] = [PAINT.w, PAINT.h];
    paintBody(paint.getContext('2d')!, 1 + which * 7919);
    map = new THREE.CanvasTexture(paint);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.userData.sharedCache = true;
    skins.set(which, map);
  }
  return map;
}

/** The plate, and its canvas. */
const PLATE = { wide: 0.5, tall: 0.18, w: 356, h: 128 } as const;
const EMPTY = '#5b6270';

interface CanLook {
  show(can: Pick<Crate, 'label' | 'ore'> | undefined, offers?: readonly Offer[]): void;
}

export function buildGasCan({ itemId, m, flat, place }: BuildCtx): void {
  // (Its collar, its foot and its strap are walls that are seen from both sides.)
  const metal = inColors(m(0xffffff, 0.55, 0.25));
  metal.side = THREE.DoubleSide;
  place(all([
    ...frame(), ...collar(), ...valve(),
    // The ring that it stands on, with room to look under it.
    [new THREE.CylinderGeometry(0.285, 0.295, 0.035, 28, 1, true).translate(0, DECK_Y + 0.02, 0), WHITE],
    ...[0, 1, 2, 3, 4, 5].map((i): Painted => [new THREE.CylinderGeometry(0.27, 0.286, 0.1, 4, 1, true, (i * Math.PI) / 3, 0.62).translate(0, DECK_Y + 0.08, 0), WHITE]),
    // The seam down its side, and the clamps over that.
    ...[boxPart(0.014, BODY.high - BODY.low - 0.06, 0.012, 0, (BODY.high + BODY.low) / 2, -BODY.r - 0.002),
      ...CLAMPS_Y.flatMap((y) => [boxPart(0.12, 0.07, 0.012, 0, y, -BODY.r - 0.004), boxPart(0.04, 0.074, 0.026, 0, y, -BODY.r - 0.008)])]
      .map((shape): Painted => [shape.rotateY(0.72), WHITE]),
    ...CLAMPS_Y.flatMap((y) => ENDS.map((s): Painted => [boxPart(0.014, 0.014, 0.012, s * 0.042, y, -BODY.r - 0.008).rotateY(0.72), RIVET])),
  ]), metal, 0, 0, 0);

  const skin = m(0xffffff, 0.45, 0.05);
  skin.map = skinOf(itemId);
  place(cylinder(), skin, 0, 0, 0);

  const stripe = m(0xffffff, 0.45, 0.05);
  place(new THREE.CylinderGeometry(BODY.r + 0.0015, BODY.r + 0.0015, 0.055, 32, 1, true).translate(0, STRIPE_Y, 0), stripe, 0, 0, 0);
  const needle = place(mergeGeometries([new THREE.BoxGeometry(0.006, 0.042, 0.002).translate(0, 0.013, 0), new THREE.BoxGeometry(0.012, 0.012, 0.003)]), flat(0x20242c), GAUGE.x, GAUGE.y, GAUGE.z - 0.021);

  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [PLATE.w, PLATE.h];
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  // (On the rail at the front, and on the one at the back.)
  const plate = place(mergeGeometries(ENDS.map((s) => new THREE.PlaneGeometry(PLATE.wide, PLATE.tall).rotateY(s < 0 ? Math.PI : 0).translate(0, RAIL_Y, s * (OUT + 0.012)))),
    new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0 }), 0, 0, 0);
  place(painted(ENDS.map((s): Painted => [boxPart(PLATE.wide + 0.03, PLATE.tall + 0.03, 0.02, 0, RAIL_Y, s * OUT), DARK])), inColors(m(0xffffff, 0.6, 0.35)), 0, 0, 0);

  let shown = '';
  const look: CanLook = {
    show(can, offers) {
      const ore = can?.ore ?? noOre();
      stripe.color.set(fluidsIn({ ore })[0]?.css ?? EMPTY);
      needle.rotation.z = needleAt(fullness(ore));
      const [words, sent] = [can ? canPlate(can, offers) : (['', ''] as const), !!can && goesTo(can.label) !== null];
      if (words.join('\n') === shown) return;
      shown = words.join('\n');
      paintPlate(canvas.getContext('2d')!, PLATE, words, sent
        ? { ground: '#f5c518', edge: '#14181e', ink: '#14181e', small: '#4a3a00' }
        : { ground: '#14181e', edge: '#7e8aa0', ink: '#f3e6c8', small: '#ffd27a' });
      map.needsUpdate = true;
    },
  };
  look.show(undefined);
  plate.userData.canLook = look;
}

/** Show what is in a can, and whose it is: an empty one with a blank plate for one that says nothing
 *  of itself. `offers`: 🏷️ what its owner sells of it (dealHere.ts). */
export function showCan(item: THREE.Object3D, can: Pick<Crate, 'label' | 'ore'> | undefined, offers?: readonly Offer[]): void {
  item.traverse((part) => { (part.userData.canLook as CanLook | undefined)?.show(can, offers); });
}
