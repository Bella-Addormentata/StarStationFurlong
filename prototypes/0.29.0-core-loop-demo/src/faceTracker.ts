/**
 * 📞 Face tracking for calls (Dorkmo 2026-12-19: the face tracker comes with
 * the game, and loads only when the camera is switched on). Google's
 * MediaPipe Face Landmarker (Apache 2.0) runs in this page on the webcam's
 * picture, and what it sees becomes the fox's pose (callCore.ts FacePose):
 * head angles, each eye, the brows, the mouth and the smile. The picture
 * never leaves the page; only the pose is sent.
 *
 * The tracker's code (168 kB) and its WebAssembly (13.8 MB, 3.8 MB zipped)
 * are bundled from the npm package; the model (3.8 MB) is in
 * public/models. Nothing is fetched from anywhere else.
 */

import type { FacePose } from './callCore';

/** The tracker reads a picture this size (a face is found from about a
 *  fifth of its height). */
export const TRACK_W = 320;
export const TRACK_H = 240;

/** What the tracker gives back for one face (the parts we read). */
export interface FaceResult {
  /** 478 points, x and y 0..1 across the picture. */
  landmarks: { x: number; y: number; z: number }[];
  /** Blendshape scores by name (eyeBlinkLeft, mouthSmileRight, browInnerUp …). */
  scores: Record<string, number>;
  /** The head's 4 × 4 transform, column by column, or null. */
  matrix: number[] | null;
}

/** What the tracker learns of one face's eyes as it watches: how far the
 *  blink score sits when each eye is open. */
export interface EyeCalibration {
  openL: number;
  openR: number;
  /** Where this face's brows rest (scores differ by face). */
  brow0: number;
  /** Frames seen, to learn the resting brow quickly at first. */
  seen: number;
}

export function newEyeCalibration(): EyeCalibration {
  return { openL: 0.15, openR: 0.15, brow0: 0, seen: 0 };
}

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
const deg = (r: number) => (r * 180) / Math.PI;

/** Head angles from the tracker's transform, as FacePose wants them: yaw +
 *  toward the viewer's right, pitch + up, roll + clockwise as the viewer of
 *  the (not mirrored) camera picture sees it. */
export function headAngles(m: number[] | null): { yaw: number; pitch: number; roll: number } {
  if (!m || m.length < 16) return { yaw: 0, pitch: 0, roll: 0 };
  // The tracker's frame: x right, y up, z toward the camera. Taken apart
  // yaw, then pitch, then roll (three.js 'YXZ').
  const pitch = Math.asin(-clamp(m[9], -1, 1));
  const yaw = Math.atan2(m[8], m[10]);
  const roll = Math.atan2(m[1], m[5]);
  return { yaw: deg(yaw), pitch: -deg(pitch), roll: -deg(roll) };
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** The face as the fox wears it. The mouth is read from the lips' gap
 *  against the face's height (landmarks 13, 14 over 10, 152): the tracker's
 *  own jawOpen score stayed low on a wide yawn in the tests. */
export function facePoseFrom(r: FaceResult, eyes: EyeCalibration): Pick<FacePose, 'yaw' | 'pitch' | 'roll' | 'eyeL' | 'eyeR' | 'brow' | 'mouth' | 'smile'> {
  const s = (k: string) => r.scores[k] ?? 0;
  const { yaw, pitch, roll } = headAngles(r.matrix);
  // Eyes: each one's blink score against where it sits open, learnt slowly
  // (an open eye's score differs by face, light and camera).
  const blinkL = s('eyeBlinkLeft');
  const blinkR = s('eyeBlinkRight');
  eyes.openL = blinkL < eyes.openL ? eyes.openL * 0.8 + blinkL * 0.2 : eyes.openL * 0.995 + blinkL * 0.005;
  eyes.openR = blinkR < eyes.openR ? eyes.openR * 0.8 + blinkR * 0.2 : eyes.openR * 0.995 + blinkR * 0.005;
  const shut = (b: number, open: number) => clamp((b - open - 0.08) / 0.3, 0, 1);
  const eyeL = 1 - shut(blinkL, eyes.openL);
  const eyeR = 1 - shut(blinkR, eyes.openR);
  const lm = r.landmarks;
  let mouth = 0;
  if (lm.length > 152) {
    const face = dist(lm[10], lm[152]);
    // Closed lips, even smiling, part about 0.05 to 0.08 of the face's
    // height; a wide yawn about 0.26.
    if (face > 0) mouth = clamp((dist(lm[13], lm[14]) / face - 0.07) / 0.17, 0, 1);
  }
  const smile = clamp((s('mouthSmileLeft') + s('mouthSmileRight')) / 2 * 1.2, 0, 1);
  // Brows: raised and lowered against where this face's brows rest, learnt
  // fast for the first second and slowly after.
  const raw = s('browInnerUp') * 1.4 + (s('browOuterUpLeft') + s('browOuterUpRight')) / 2 - (s('browDownLeft') + s('browDownRight')) / 2 * 1.6;
  const rate = eyes.seen < 15 ? 0.3 : 0.01;
  eyes.brow0 = eyes.seen === 0 ? raw : eyes.brow0 * (1 - rate) + raw * rate;
  eyes.seen++;
  const brow = clamp((raw - eyes.brow0) * 1.5, -1, 1);
  return { yaw, pitch, roll, eyeL, eyeR, brow, mouth, smile };
}

// ── The tracker itself ───────────────────────────────────────────────────────

export interface FaceTracker {
  /** Track one picture of the video; null when no face is in it. */
  track(video: HTMLVideoElement): FaceResult | null;
  close(): void;
}

let loading: Promise<FaceTracker> | null = null;

/** Load the tracker (once; later calls share it). Rejects with a short
 *  reason for the screen. */
export function loadFaceTracker(): Promise<FaceTracker> {
  if (!loading) {
    loading = makeTracker().catch((e) => {
      loading = null;
      throw e;
    });
  }
  return loading;
}

async function makeTracker(): Promise<FaceTracker> {
  const [vision, loader, binary] = await Promise.all([
    import('@mediapipe/tasks-vision'),
    import('@mediapipe/tasks-vision/vision_wasm_internal.js?url'),
    import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'),
  ]);
  const model = `${import.meta.env.BASE_URL ?? '/'}models/face_landmarker.task`;
  let landmarker;
  try {
    landmarker = await vision.FaceLandmarker.createFromOptions(
      { wasmLoaderPath: loader.default, wasmBinaryPath: binary.default },
      {
        baseOptions: { modelAssetPath: model, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      },
    );
  } catch (e) {
    console.warn('[faceTracker] could not start:', e);
    throw new Error('THE FACE TRACKER WOULD NOT START');
  }
  // The tracker is handed a 2D canvas, not the video: in a browser drawing
  // without a GPU it found no face in a video element given directly.
  const canvas = document.createElement('canvas');
  canvas.width = TRACK_W;
  canvas.height = TRACK_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let last = 0;
  return {
    track(video: HTMLVideoElement): FaceResult | null {
      if (!ctx || !video.videoWidth) return null;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const want = TRACK_W / TRACK_H;
      let sw = vw;
      let sh = vh;
      if (vw / vh > want) sw = Math.round(vh * want);
      else sh = Math.round(vw / want);
      ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, TRACK_W, TRACK_H);
      // The tracker's clock must only go forward.
      const t = Math.max(last + 1, performance.now());
      last = t;
      const out = landmarker.detectForVideo(canvas, t);
      const lm = out.faceLandmarks?.[0];
      if (!lm?.length) return null;
      const scores: Record<string, number> = {};
      for (const c of out.faceBlendshapes?.[0]?.categories ?? []) scores[c.categoryName] = c.score;
      const m = out.facialTransformationMatrixes?.[0]?.data;
      return { landmarks: lm, scores, matrix: m ? Array.from(m) : null };
    },
    close() {
      // Kept loaded (one per page) for the next CAMERA ON.
    },
  };
}
