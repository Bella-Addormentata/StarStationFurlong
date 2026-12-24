/**
 * ⚡ Lights down and machines dark, and everything back as it was (powerDim.ts).
 */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Dimmer } from './powerDim';

const glow = () => new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 1.5 });
const mesh = (material: THREE.Material | THREE.Material[]) => new THREE.Mesh(new THREE.BoxGeometry(), material);

it('turns down what shines, however often, and puts it back', () => {
  const [lamp, screen, dial] = [new THREE.PointLight(0xffffff, 0.8), new THREE.MeshBasicMaterial({ color: 0x80ff40 }), glow()];
  const was = screen.color.clone();
  const machine = new THREE.Group();
  machine.add(lamp, mesh(screen), mesh([dial, new THREE.MeshStandardMaterial()]));
  const dimmer = new Dimmer();
  for (const left of [0.8, 0.5, 0.25, 0.25, 0.25]) dimmer.thing(machine, left);
  expect(lamp.intensity).toBeCloseTo(0.2);
  expect(screen.color.r).toBeCloseTo(was.r / 4);
  expect(dial.emissiveIntensity).toBeCloseTo(0.375);
  dimmer.thing(machine, 1);
  expect(lamp.intensity).toBe(0.8);
  expect(screen.color.equals(was)).toBe(true);
  expect(dial.emissiveIntensity).toBe(1.5);
});

it('follows whoever sets it meanwhile, and leaves theirs', () => {
  const lamp = new THREE.PointLight(0xffffff, 1);
  const dimmer = new Dimmer();
  dimmer.light(lamp, 0.5);
  lamp.intensity = 2;
  dimmer.light(lamp, 0.5);
  expect(lamp.intensity).toBe(1);
  dimmer.light(lamp, 1);
  expect(lamp.intensity).toBe(2);
});

it('two that share a material turn it down once', () => {
  const shared = glow();
  const machine = new THREE.Group();
  machine.add(mesh(shared), mesh(shared));
  new Dimmer().thing(machine, 0.5);
  expect(shared.emissiveIntensity).toBe(0.75);
});

it('dark all the way comes back as well', () => {
  const lamp = new THREE.PointLight(0xffffff, 1);
  const dimmer = new Dimmer();
  dimmer.light(lamp, 0);
  dimmer.light(lamp, 0);
  dimmer.light(lamp, 1);
  expect(lamp.intensity).toBe(1);
});
