// faceTracker.ts: head angles from the tracker's transform, and a face as
// the fox wears it (eyes learnt per face, the mouth from the lips' gap).

import { describe, expect, it } from 'vitest';
import { facePoseFrom, headAngles, newEyeCalibration, type FaceResult } from './faceTracker';

/** A column-major 4 × 4 from a rotation about one axis (x right, y up, z to the camera). */
function rot(axis: 'x' | 'y' | 'z', deg: number): number[] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // Rows of the 3 × 3, then laid out column by column.
  const r = axis === 'x' ? [[1, 0, 0], [0, c, -s], [0, s, c]] : axis === 'y' ? [[c, 0, s], [0, 1, 0], [-s, 0, c]] : [[c, -s, 0], [s, c, 0], [0, 0, 1]];
  const m = new Array(16).fill(0);
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) m[col * 4 + row] = r[row][col];
  m[15] = 1;
  return m;
}

function face(over: Partial<FaceResult> = {}, gap = 0.05): FaceResult {
  const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  landmarks[10] = { x: 0.5, y: 0.2, z: 0 };
  landmarks[152] = { x: 0.5, y: 0.8, z: 0 };
  landmarks[13] = { x: 0.5, y: 0.6, z: 0 };
  landmarks[14] = { x: 0.5, y: 0.6 + gap * 0.6, z: 0 };
  return { landmarks, scores: { eyeBlinkLeft: 0.1, eyeBlinkRight: 0.1 }, matrix: rot('y', 0), ...over };
}

describe('head angles', () => {
  it('reads a turn, a nod and a tilt, each alone', () => {
    // Nose toward the picture's right: the viewer's right.
    expect(headAngles(rot('y', 20)).yaw).toBeCloseTo(20, 3);
    // Positive about x tips the nose down: pitch is + looking up.
    expect(headAngles(rot('x', 15)).pitch).toBeCloseTo(-15, 3);
    // Positive about z is counter-clockwise as the camera sees it; roll is + clockwise.
    expect(headAngles(rot('z', 20)).roll).toBeCloseTo(-20, 3);
    expect(headAngles(null)).toEqual({ yaw: 0, pitch: 0, roll: 0 });
  });
});

describe('the face as the fox wears it', () => {
  it('opens the mouth with the lips’ gap, not for closed lips', () => {
    expect(facePoseFrom(face({}, 0.05), newEyeCalibration()).mouth).toBe(0);
    expect(facePoseFrom(face({}, 0.26), newEyeCalibration()).mouth).toBeGreaterThan(0.95);
  });

  it('shuts one eye at a time, against where this face’s eyes sit open', () => {
    const cal = newEyeCalibration();
    for (let i = 0; i < 20; i++) facePoseFrom(face({ scores: { eyeBlinkLeft: 0.25, eyeBlinkRight: 0.25 } }), cal);
    const open = facePoseFrom(face({ scores: { eyeBlinkLeft: 0.27, eyeBlinkRight: 0.26 } }), cal);
    expect(open.eyeL).toBeGreaterThan(0.9);
    const wink = facePoseFrom(face({ scores: { eyeBlinkLeft: 0.7, eyeBlinkRight: 0.26 } }), cal);
    expect(wink.eyeL).toBeLessThan(0.1);
    expect(wink.eyeR).toBeGreaterThan(0.9);
  });

  it('raises and lowers the brows against where they rest', () => {
    const cal = newEyeCalibration();
    for (let i = 0; i < 30; i++) facePoseFrom(face({ scores: { browDownLeft: 0.3, browDownRight: 0.3 } }), cal);
    expect(Math.abs(facePoseFrom(face({ scores: { browDownLeft: 0.3, browDownRight: 0.3 } }), cal).brow)).toBeLessThan(0.05);
    expect(facePoseFrom(face({ scores: { browInnerUp: 0.6, browDownLeft: 0, browDownRight: 0 } }), cal).brow).toBeGreaterThan(0.8);
    expect(facePoseFrom(face({ scores: { browDownLeft: 0.8, browDownRight: 0.8 } }), cal).brow).toBeLessThan(-0.8);
  });
});
