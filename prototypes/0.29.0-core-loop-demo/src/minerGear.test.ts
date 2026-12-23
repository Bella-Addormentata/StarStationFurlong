// minerGear.ts tests: the ore on a mining robot's back, and when the robot
// (poolWaiter.ts) wears what.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildMinerGear, heap } from './minerGear';
import { noOre, oreInfo } from './ore';
import { CASINO_PATROL, PoolWaiter } from './poolWaiter';

const [IRON, SILICA] = [oreInfo('iron').color, oreInfo('silica').color];
const of = (colors: number[], color: number): number => colors.filter((c) => c === color).length;

describe('the ore in a hopper', () => {
  it('is a heap as high as there is of it, in the mix there is', () => {
    expect(heap(noOre())).toEqual([]);
    expect(heap({ iron: 0, silica: 1 })).toEqual([SILICA]);
    expect(heap({ iron: 25, silica: 0 })).toEqual(Array.from({ length: 6 }, () => IRON));
    expect(heap({ iron: 25, silica: 25 }).slice(0, 4)).toEqual([IRON, SILICA, IRON, SILICA]);
    for (const [iron, silica, irons, silicas] of [[50, 0, 12, 0], [25, 25, 6, 6], [40, 10, 10, 2], [4, 46, 1, 11], [30, 11, 7, 3]]) {
      const colors = heap({ iron, silica });
      expect([of(colors, IRON), of(colors, SILICA)]).toEqual([irons, silicas]);
    }
    expect(heap({ iron: 60, silica: 0 })).toHaveLength(12); // more than fits
  });

  it('is drawn to the very edge of the picture, though there was none as it was first drawn', () => {
    const { hopper, fill } = buildMinerGear();
    const lumps = hopper.children.find((o) => o instanceof THREE.InstancedMesh)!;
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.PerspectiveCamera(60, 1, 0.1, 100).projectionMatrix);
    hopper.position.set(5 * Math.tan(Math.PI / 6) - 0.1, 0, -5); // just inside of it
    hopper.updateMatrixWorld(true);
    fill(noOre());
    view.intersectsObject(lumps);
    fill({ iron: 50, silica: 0 });
    expect(view.intersectsObject(lumps)).toBe(true);
  });
});

describe('a mining robot', () => {
  const scene = new THREE.Scene();
  const bot = new PoolWaiter(scene, CASINO_PATROL, { x: 3.25, z: 0 });
  bot.setDock({ x: 3.25, z: 0, faceAngle: 0 });
  const worn = (): string[] => ['minerClothes', 'minerHopper', 'minerControl'].filter((name) => scene.getObjectByName(name)?.visible);
  const lumps = (): number => (scene.getObjectByName('minerHopper')!.children.find((o) => o instanceof THREE.InstancedMesh) as THREE.InstancedMesh).count;
  const wait = (s: number): void => {
    for (let t = 0; t < s; t += 1 / 30) bot.update(1 / 30, null);
  };

  it('has none of it on before it ever mines', () => {
    bot.setMining(false, noOre());
    wait(1);
    expect(worn()).toEqual([]);
  });

  it('steers its drone from its dock, with the ore on its back', () => {
    bot.setRoutine('dig');
    bot.setMining(true, { iron: 10, silica: 15 });
    wait(20);
    expect(worn()).toEqual(['minerClothes', 'minerHopper', 'minerControl']);
    expect(lumps()).toBe(6);
    expect(Math.hypot(bot.getPosition().x - 3.25, bot.getPosition().z)).toBeLessThan(0.3);
    bot.setMining(false, { iron: 10, silica: 15 }); // the rocks are bare
    wait(1);
    expect(worn()).toEqual(['minerClothes', 'minerHopper']);
  });

  it('puts the control box away as it is stopped', () => {
    bot.setMining(true, noOre());
    wait(1);
    bot.setParked(true);
    bot.setMining(false, noOre());
    wait(1);
    expect(worn()).toEqual(['minerClothes', 'minerHopper']);
    bot.setParked(false);
  });

  it('carries what it has left through whatever it does next, till it is taken', () => {
    bot.setRoutine('serve');
    bot.setMining(false, { iron: 3, silica: 0 });
    wait(1);
    expect(worn()).toEqual(['minerHopper']);
    bot.setMining(false, noOre());
    expect(worn()).toEqual([]);
    expect(() => bot.dispose()).not.toThrow();
    expect(scene.children).toEqual([]);
  });
});
