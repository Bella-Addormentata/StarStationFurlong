/**
 * 🧬 The place in a room where the robots build a clone vat (vatJob.ts). It goes up there as
 * they get on with its four steps: the base and the posts that hold it all meanwhile; the
 * tank, which comes down ring by ring; the pipes up its back; and in the end what wraps it
 * up warm, the cap over that, and its door. Then the vat itself takes its place, which this
 * looks like more and more (furniture.ts buildCloneVat; the measures are vatGauge.ts's).
 * Before they begin, and while they wait for materials, the corners of it are marked on the
 * floor.
 *
 * Local frame (rot 0): the door is at +z, like the vat's.
 */

import * as THREE from 'three';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { stepsDone, type ModuleBuild, type VatBuild } from './moduleBuild';
import { VAT_DOOR_ARC, VAT_DOOR_TOP_Y, VAT_GLASS_BASE_Y, VAT_GLASS_H, VAT_GLASS_R as R, VAT_PAD_Y, VAT_PLINTH_R } from './vatGauge';

const TOP = VAT_GLASS_BASE_Y + VAT_GLASS_H;
const RINGS = 6;
/** The posts, out at the corners of its two by two metres, and as high as the cap. */
const [POST_AT, POST_H] = [0.955, TOP + 0.3];
/** As good as not there. (World shows every part of a piece anew in each frame, so none is
 *  hidden for good, and a size of nothing at all has no inverse.) */
const NONE = 1e-4;

/** How much of the way from `from` to `to` something is, 0 to 1. */
const along = (at: number, from: number, to: number): number => Math.min(1, Math.max(0, (at - from) / (to - from)));
const smooth = (t: number): number => t * t * (3 - 2 * t);

let now: { site: string; done: number; works: boolean } | null = null;

/** How far the robots are with the vat that they build in this room, if they do (World). */
export function showVatSite(build: ModuleBuild<VatBuild> | null): void {
  now = build && { site: build.record.site, done: stepsDone(build), works: build.state === 'working' };
}

export function buildVatSite(ctx: BuildCtx): void {
  const { itemId, m, flat, place, attach } = ctx;
  const steel = (): THREE.MeshStandardMaterial => m(0x8a93a0, 0.45, 0.6);
  const body = (): THREE.MeshStandardMaterial => m(0x2a3444, 0.55, 0.45);
  const amber = (): THREE.MeshStandardMaterial => m(0xd99a2b, 0.7, 0.1);
  const upright = (geo: THREE.BufferGeometry, high: number): THREE.BufferGeometry => geo.translate(0, high / 2, 0);
  /** What grows up from where it stands. */
  const grows = (mesh: THREE.Mesh) => (t: number): void => {
    mesh.scale.set(t > 0 ? 1 : NONE, Math.max(NONE, t), t > 0 ? 1 : NONE);
  };
  /** What comes down from where the posts end to where it stays. */
  const lowers = (thing: THREE.Object3D, y: number, from = 0.7) => (t: number): void => {
    thing.scale.setScalar(t > 0 ? 1 : NONE);
    thing.position.y = y + from * (1 - smooth(t));
  };

  // (High enough to be seen on any rug.)
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    place(upright(new THREE.BoxGeometry(0.36, 0.032, 0.05), 0.032), amber(), sx * 0.8, 0, sz * 0.955);
    place(upright(new THREE.BoxGeometry(0.05, 0.032, 0.36), 0.032), amber(), sx * 0.955, 0, sz * 0.8);
  }

  // The base, and the posts with a frame round their top.
  const base = [
    grows(place(upright(new THREE.CylinderGeometry(VAT_PLINTH_R + 0.05, VAT_PLINTH_R + 0.05, 0.03, 36), 0.03), m(0x3d4a5e, 0.6, 0.4), 0, 0, 0)),
    grows(place(upright(new THREE.CylinderGeometry(VAT_PLINTH_R - 0.02, VAT_PLINTH_R, VAT_PAD_Y - 0.01, 36), VAT_PAD_Y - 0.01), body(), 0, 0, 0)),
  ];
  const posts = [-1, 1].flatMap((sx) => [-1, 1].map((sz) =>
    grows(place(upright(new THREE.BoxGeometry(0.06, POST_H, 0.06), POST_H), steel(), sx * POST_AT, 0, sz * POST_AT))));
  const frame = [0, 1, 2, 3].map((i) => {
    const [sin, cos] = [Math.round(Math.sin((i * Math.PI) / 2)), Math.round(Math.cos((i * Math.PI) / 2))];
    return lowers(place(new THREE.BoxGeometry(2 * POST_AT + 0.06, 0.06, 0.06), steel(), sin * POST_AT, 0, cos * POST_AT, (i * Math.PI) / 2), POST_H - 0.03, 0);
  });

  // The tank, open at the front: rings of glass, each with a hoop at its top.
  const glass = (): THREE.MeshStandardMaterial => {
    const mat = m(0x9bd4e8, 0.05, 0.1);
    mat.side = THREE.DoubleSide;
    mat.userData.baseOpacity = 0.22;
    return mat;
  };
  const [gap, high] = [Math.PI * 2 - VAT_DOOR_ARC, VAT_GLASS_H / RINGS];
  const rings = Array.from({ length: RINGS }, (_, i) => {
    const ring = new THREE.Group();
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(R + 0.01, 0.012, 6, 40, gap), steel());
    // (A torus begins at +x and goes round by y. Laid flat it goes on towards -z from there.)
    hoop.rotation.set(-Math.PI / 2, 0, VAT_DOOR_ARC / 2 - Math.PI / 2);
    hoop.position.y = high / 2;
    ring.add(new THREE.Mesh(new THREE.CylinderGeometry(R, R, high, 40, 1, true, VAT_DOOR_ARC / 2, gap), glass()), hoop);
    attach(ring);
    const y = VAT_GLASS_BASE_Y + high * (i + 0.5);
    return lowers(ring, y, POST_H - y);
  });

  // The pipes up the back.
  const pipes = [-1, 1].map((sx) => grows(place(upright(new THREE.CylinderGeometry(0.045, 0.045, TOP, 8), TOP), m(0xe8760a, 0.5, 0.4), sx * 0.42, 0, -(R + 0.09))));
  const collars = [-1, 1].map((sx) => lowers(place(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8), steel(), sx * 0.42, 0, -(R + 0.09)), TOP - 0.03, 0.2));

  // What wraps it up, and the cap over that with its lights.
  const wrap = grows(place(upright(new THREE.CylinderGeometry(R + 0.06, R + 0.06, 0.22, 36), 0.22), m(0xb98a4a, 0.95, 0), 0, TOP - 0.02, 0));
  const cap = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.3, 16), m(0x3d4a5e, 0.5, 0.5));
  dome.position.y = 0.28;
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.02), flat(0x39ff6a));
  lamp.position.set(0, -0.115, R + 0.125);
  cap.add(new THREE.Mesh(new THREE.CylinderGeometry(R + 0.1, R + 0.12, 0.26, 36), body()), dome, lamp);
  attach(cap);
  const capDown = lowers(cap, TOP + 0.11, 0.8);

  // The door, which turns shut.
  const doorHigh = VAT_DOOR_TOP_Y - VAT_GLASS_BASE_Y;
  const door = new THREE.Group();
  door.add(new THREE.Mesh(new THREE.CylinderGeometry(R + 0.012, R + 0.012, doorHigh, 20, 1, true, -VAT_DOOR_ARC / 2, VAT_DOOR_ARC), glass()));
  for (const edge of [-VAT_DOOR_ARC / 2, VAT_DOOR_ARC / 2]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.035, doorHigh, 0.035), steel());
    rail.position.set(Math.sin(edge) * (R + 0.02), 0, Math.cos(edge) * (R + 0.02));
    door.add(rail);
  }
  door.position.y = VAT_GLASS_BASE_Y + doorHigh / 2;
  attach(door);

  /** Where they weld, by the step they are at. */
  const spark = place(new THREE.OctahedronGeometry(0.05), flat(0xfff3c4), 0, 0, 0);
  const sparksAt = (done: number): number => [0.1 + POST_H * along(done, 0.3, 1), VAT_GLASS_BASE_Y + VAT_GLASS_H * along(done, 1, 2), 0.1 + TOP * along(done, 2, 3), TOP][Math.min(3, Math.floor(done))];

  const show = (done: number): void => {
    for (const set of base) set(along(done, 0, 0.3));
    posts.forEach((set, i) => set(smooth(along(done, 0.3 + i * 0.1, 0.6 + i * 0.1))));
    for (const set of frame) set(done >= 0.95 ? 1 : 0);
    rings.forEach((set, i) => set(along(done, 1 + i / RINGS, 1 + (i + 1) / RINGS)));
    pipes.forEach((set, i) => set(along(done, 2 + i * 0.4, 2.5 + i * 0.4)));
    for (const set of collars) set(along(done, 2.9, 3));
    wrap(along(done, 3, 3.3));
    capDown(along(done, 3.3, 3.6));
    door.scale.setScalar(done > 3.6 ? 1 : NONE);
    door.rotation.y = Math.PI * (1 - smooth(along(done, 3.6, 3.95)));
  };

  /** How far it is shown to be; it goes on evenly from one news of it to the next. */
  let shown: number | null = null;
  let t = 0;
  const anim: PropAnimHandle = {
    update(dt) {
      const at = now?.site === itemId ? now : null;
      t += dt;
      if (at && shown !== at.done) {
        shown = shown === null || Math.abs(at.done - shown) > 1 ? at.done : shown + (at.done - shown) * Math.min(1, dt * 2);
        if (Math.abs(at.done - shown) < 1e-4) shown = at.done;
        show(shown);
      }
      const done = shown ?? 0;
      const round = t * 0.35 + Math.floor(t * 1.3) * 2.1;
      spark.scale.setScalar(at?.works && Math.sin(t * 31) + Math.sin(t * 47) > 0.2 ? 0.5 + 0.5 * Math.abs(Math.sin(t * 90)) : NONE);
      spark.position.set(Math.sin(round) * (R + 0.08), sparksAt(done), Math.cos(round) * (R + 0.08));
    },
  };
  show(0);
  anim.update(0);
  spark.userData.propAnim = anim;
}
