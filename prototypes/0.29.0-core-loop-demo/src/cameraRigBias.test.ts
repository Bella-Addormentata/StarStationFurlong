/**
 * 🧭 The room view's angle through a door (#102): a crossing turns the camera
 * by what the station turned under the player, the short way round, on top of
 * the player's own 45° steps.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { addStationBias, getCameraYaw, resetStationBias, rotateIsoOffset, updateCameraRig } from './cameraRig';

const deg = (d: number) => (d * Math.PI) / 180;
/** The angle the view is drawn at now, in degrees. */
const drawn = (): number => {
  const v = rotateIsoOffset(new THREE.Vector3(0, 0, 1));
  return (Math.atan2(v.x, v.z) * 180) / Math.PI;
};
const settle = (): void => { for (let i = 0; i < 200; i++) updateCameraRig(1 / 60); };

beforeEach(() => resetStationBias());

describe('the station bias', () => {
  it('turns the view by a crossing\'s angle, whatever it is, and back again', () => {
    addStationBias(deg(-90 - 40.1));
    settle();
    expect(drawn()).toBeCloseTo(-130.1, 6);
    expect(getCameraYaw()).toBeCloseTo(deg(-130.1), 9);
    addStationBias(deg(90 + 40.1));
    settle();
    expect(drawn()).toBeCloseTo(0, 6);
  });

  it('turns the short way past half a circle', () => {
    addStationBias(deg(170));
    settle();
    addStationBias(deg(30)); // 200°, kept as −160°
    let last = 170;
    for (let i = 0; i < 200; i++) {
      updateCameraRig(1 / 60);
      const on = (drawn() + 360) % 360;
      expect(on).toBeGreaterThanOrEqual(last - 1e-9);
      last = on;
    }
    expect(last).toBeCloseTo(200, 6);
  });
});
