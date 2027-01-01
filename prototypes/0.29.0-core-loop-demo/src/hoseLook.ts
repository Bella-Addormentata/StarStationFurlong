/**
 * 🪢 How the hoses between the modules look from outside, and the ports that they go on (hoseLine.ts): for whoever is out there in a space suit
 * (hoseOutside.ts), and for the view of the station from space (exteriorView.ts).
 *
 * On a port that has a hose are the parts that one works it by: the red wheel of its valve, the collar, whose color is what goes through it, and
 * the nut of brass that holds the hose. While something flows, rings of its color go along the hose, the way that it goes.
 *
 * Pinned by hoseOutside.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GADGET_SHAPES, gadgetSkin } from './gadgetShapes';
import { STUB, carriesInfo, endKey, hoseCurve, kindsOf, tipOf, type HoseOn, type PortAt, type V3 } from './hoseLine';
import { farFromAll, isOnBoth, keepsTo, spotsAt, type HoseModule } from './hoseSpots';
import { disposeAll } from './platedHull';

/** What one works a hose by, on the port at either of its ends. */
export type HosePart = 'valve' | 'collar' | 'nut';
export const HOSE_TUBE = { r: 0.055, color: 0x46586a } as const;
/** Where each is: so far out from the hull, and so far to the side. */
const PART_AT: Readonly<Record<HosePart, readonly [out: number, aside: number]>> = { collar: [0.16, 0], valve: [0.29, 0.34], nut: [STUB, 0] };
const [BRASS, RED, STEEL, DARK, GREEN] = [0xd9a94a, 0xd8432e, 0xb7c0ca, 0x353e49, 0x39f0a8];
/** How far the rings that show it flow are from each other, m, and how quick they are, m a second. */
const APART = 1.6;
const PACE = 1.1;

const vec = ({ x, y, z }: V3): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** The turn that has y straight out from the hull there, and z along it. */
function turnAt({ out }: PortAt): THREE.Quaternion {
  const y = vec(out);
  const x = new THREE.Vector3(0, 1, 0).cross(y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
}
/** Where such a part is there. */
export function partAt(port: PortAt, part: HosePart): THREE.Vector3 {
  const [out, aside] = PART_AT[part];
  return new THREE.Vector3(aside, out, 0).applyQuaternion(turnAt(port)).add(vec(port.at));
}

const steel = (color: number, metalness = 0.55): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness });
const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
  const one = new THREE.Mesh(geometry, material);
  one.raycast = () => {};
  return one;
};
const pipe = (r: number, long: number, y: number, sides = 16): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, long, sides).translate(0, y, 0);
/** The wheel of a valve, around y. */
const wheel = (): THREE.BufferGeometry => mergeGeometries([
  new THREE.TorusGeometry(0.15, 0.026, 8, 22).rotateX(Math.PI / 2), pipe(0.045, 0.07, 0),
  ...[0, 1, 2].map((i) => new THREE.CylinderGeometry(0.014, 0.014, 0.3, 6).rotateZ(Math.PI / 2).rotateY((i * Math.PI) / 3)),
]);

/** One end of a hose on its port. */
class EndLook {
  readonly group = new THREE.Group();
  private readonly wheel = mesh(wheel(), steel(RED, 0.2));
  private readonly parts: Readonly<Record<HosePart, THREE.Mesh>>;
  private turn: number | null = null;
  constructor(port: PortAt) {
    this.group.position.set(port.at.x, port.at.y, port.at.z);
    this.group.quaternion.copy(turnAt(port));
    const { valve, collar, nut } = PART_AT;
    this.parts = { valve: this.wheel, collar: mesh(pipe(0.12, 0.11, collar[0], 24), steel(DARK, 0.1)), nut: mesh(mergeGeometries([pipe(0.115, 0.13, nut[0], 6), pipe(0.08, 0.1, nut[0] + 0.1)]), steel(BRASS, 0.6)) };
    this.wheel.position.set(valve[1], valve[0], 0);
    this.wheel.rotation.z = -Math.PI / 2;
    this.group.add(...Object.values(this.parts), mesh(new THREE.CylinderGeometry(0.03, 0.03, valve[1], 10).rotateZ(Math.PI / 2).translate(valve[1] / 2, valve[0], 0), steel(STEEL)));
  }
  show(hose: HoseOn): void {
    (this.parts.collar.material as THREE.MeshStandardMaterial).color.setHex(carriesInfo(hose.carries).color);
    this.parts.collar.userData.color = carriesInfo(hose.carries).color;
    this.turn ??= hose.to === null ? 0 : 1;
  }
  /** Light up the part that the pointer is on. */
  light(part: HosePart | null): void {
    for (const [name, { material, userData }] of Object.entries(this.parts) as Array<[HosePart, THREE.Mesh]>) {
      const own = name === 'valve' ? RED : name === 'nut' ? BRASS : (userData.color as number);
      (material as THREE.MeshStandardMaterial).color.setHex(own).lerp(new THREE.Color(0xffffff), name === part ? 0.55 : 0);
    }
  }
  /** The wheel turns as it is opened, and back. */
  tick(dt: number, isOpen: boolean): void {
    this.turn = THREE.MathUtils.damp(this.turn ?? 0, isOpen ? 1 : 0, 5, dt);
    this.wheel.rotation.x = this.turn * Math.PI * 1.5;
  }
}

/** One hose as it is just now: between its ports, or coiled up at the one that it stays on. */
class HoseLook {
  readonly group = new THREE.Group();
  readonly ends = new Map<string, EndLook>();
  private readonly rings: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  private readonly line: THREE.CatmullRomCurve3 | null = null;
  private readonly long: number = 0;
  private at = 0;

  constructor(public hose: HoseOn, ports: readonly [PortAt | null, PortAt | null], isOn: boolean, far?: (p: V3) => number) {
    const stays = keepsTo(hose);
    for (const i of [0, 1] as const) {
      const port = ports[i];
      if (!port || (!isOn && i !== stays)) continue;
      const end = new EndLook(port);
      this.ends.set(endKey(hose.ends[i]), end);
      this.group.add(end.group);
    }
    if (isOn) {
      this.line = new THREE.CatmullRomCurve3(hoseCurve(ports[0]!, ports[1]!, far).map(vec));
      this.long = this.line.getLength();
      this.group.add(mesh(new THREE.TubeGeometry(this.line, 90, HOSE_TUBE.r, 8), new THREE.MeshStandardMaterial({ color: HOSE_TUBE.color, roughness: 0.75 })));
      this.rings = new THREE.InstancedMesh(new THREE.CylinderGeometry(HOSE_TUBE.r + 0.022, HOSE_TUBE.r + 0.022, 0.26, 12), new THREE.MeshBasicMaterial(), 3 * Math.max(1, Math.round(this.long / APART / 3)));
      this.rings.frustumCulled = false;
      this.rings.raycast = () => {};
      this.group.add(this.rings);
    } else if (ports[stays]) {
      const coil = mesh(GADGET_SHAPES.hose(0.8, 0.2), gadgetSkin());
      const tip = tipOf(ports[stays]!);
      // (It hangs there on its nut, by the edge.)
      coil.position.set(tip.x, tip.y + 0.05, tip.z).add(vec(ports[stays]!.out).setY(0).normalize().multiplyScalar(0.12));
      coil.rotation.set(Math.PI / 2, 0, 0);
      const hangs = new THREE.Group().add(coil);
      hangs.position.copy(coil.position);
      coil.position.set(0, -0.36, 0);
      hangs.rotation.y = Math.atan2(ports[stays]!.out.x, ports[stays]!.out.z);
      this.group.add(hangs);
    }
    this.show(hose);
  }
  show(hose: HoseOn): void {
    this.hose = hose;
    for (const end of this.ends.values()) end.show(hose);
    // (One for each of the three in turn, where it carries them all.)
    const colors = kindsOf(hose.carries).map((kind) => new THREE.Color(carriesInfo(kind).color));
    for (let i = 0; this.rings && i < this.rings.count; i++) this.rings.setColorAt(i, colors[i % colors.length]);
    if (this.rings?.instanceColor) this.rings.instanceColor.needsUpdate = true;
    this.tick(0);
  }
  tick(dt: number): void {
    const { hose: { to }, line, rings } = this;
    for (const end of this.ends.values()) end.tick(dt, to !== null);
    if (!rings || !line) return;
    rings.visible = to !== null;
    if (to === null) return;
    this.at = (this.at + (dt * PACE) / this.long) % 1;
    const [spot, turn, way, m] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Matrix4()];
    for (let i = 0; i < rings.count; i++) {
      const on = (this.at + i / rings.count) % 1;
      const u = to === 1 ? on : 1 - on;
      line.getPointAt(u, spot);
      turn.setFromUnitVectors(new THREE.Vector3(0, 1, 0), line.getTangentAt(u, way));
      rings.setMatrixAt(i, m.compose(spot, turn, new THREE.Vector3(1, 1, 1)));
    }
    rings.instanceMatrix.needsUpdate = true;
  }
}

export class HosesLook {
  readonly group = new THREE.Group();
  private readonly looks = new Map<string, HoseLook>();
  private caps: THREE.InstancedMesh | null = null;
  private halo: THREE.InstancedMesh | null = null;
  private readonly spot: ReturnType<typeof spotsAt>;
  private lit = '';
  private clock = 0;

  /** `ports`: also those that have none (nobody sees those from far off). `far`: how far a spot is from the hulls, for the hoses to go around them. */
  constructor(private readonly modules: readonly HoseModule[], ports: boolean, private readonly far = farFromAll(modules)) {
    this.group.name = 'hoses';
    this.spot = spotsAt(modules);
    const all = modules.flatMap((one) => one.ports);
    const stub = (list: readonly PortAt[]): THREE.InstancedMesh => this.each(list, mergeGeometries([pipe(0.18, 0.05, 0.02, 20), pipe(0.06, STUB, STUB / 2)]), steel(STEEL));
    if (!ports || all.length === 0) return;
    this.caps = this.each(all, mergeGeometries([pipe(0.095, 0.09, STUB, 16), pipe(0.05, 0.05, STUB + 0.06, 6)]), steel(DARK, 0.3));
    this.halo = this.each(all, new THREE.TorusGeometry(0.26, 0.032, 8, 26).rotateX(Math.PI / 2).translate(0, STUB, 0), new THREE.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0.9 }));
    this.halo.visible = false;
    this.group.add(stub(all), this.caps, this.halo);
  }
  private each(ports: readonly PortAt[], geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh {
    const many = new THREE.InstancedMesh(geometry, material, ports.length);
    many.frustumCulled = false;
    many.raycast = () => {};
    ports.forEach((port, i) => many.setMatrixAt(i, new THREE.Matrix4().compose(vec(port.at), turnAt(port), new THREE.Vector3(1, 1, 1))));
    return many;
  }
  /** Only on those of its ports are any. */
  private only(many: THREE.InstancedMesh | null, has: (key: string) => boolean): void {
    if (!many) return;
    let i = 0;
    for (const { room, ports } of this.modules) {
      ports.forEach((at, port) => {
        const size = has(endKey({ room, port })) ? 1 : 1e-4;
        many.setMatrixAt(i++, new THREE.Matrix4().compose(vec(at.at), turnAt(at), new THREE.Vector3(size, size, size)));
      });
    }
    many.instanceMatrix.needsUpdate = true;
  }

  /** Those that there are by now. */
  show(hoses: readonly HoseOn[]): void {
    for (const [id, look] of [...this.looks]) {
      const is = hoses.find((one) => one.id === id);
      if (is && JSON.stringify(is.ends) === JSON.stringify(look.hose.ends)) continue;
      disposeAll(look.group);
      look.group.removeFromParent();
      this.looks.delete(id);
    }
    let news = false;
    for (const hose of hoses) {
      const had = this.looks.get(hose.id);
      if (had) {
        if (had.hose.at !== hose.at) had.show(hose);
        continue;
      }
      const look = new HoseLook(hose, [this.spot(hose.ends[0]), this.spot(hose.ends[1])], isOnBoth(hose, this.spot), this.far);
      this.looks.set(hose.id, look);
      this.group.add(look.group);
      news = true;
    }
    if (news || this.looks.size !== this.capped) this.only(this.caps, (key) => !this.isOn(key));
    this.capped = this.looks.size;
  }
  private capped = -1;
  private isOn = (key: string): boolean => [...this.looks.values()].some(({ ends }) => ends.has(key));

  /** Have these ports glow: one can clip a hose on there. */
  glow(keys: ReadonlySet<string>): void {
    if (!this.halo) return;
    const isLit = [...keys].join('|');
    if (isLit !== this.lit) this.only(this.halo, (key) => keys.has(key));
    this.lit = isLit;
    this.halo.visible = keys.size > 0;
  }
  light(at: { key: string; part: HosePart } | null): void {
    for (const { ends } of this.looks.values()) for (const [key, end] of ends) end.light(at?.key === key ? at.part : null);
  }
  tick(dt: number): void {
    this.clock += dt;
    if (this.halo) (this.halo.material as THREE.MeshBasicMaterial).opacity = 0.75 + 0.25 * Math.sin(this.clock * 4);
    for (const look of this.looks.values()) look.tick(dt);
  }
  dispose(): void {
    disposeAll(this.group);
    this.group.removeFromParent();
    this.looks.clear();
  }
}
