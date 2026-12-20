/**
 * 📷 The desk webcam's picture: the player's real camera, seen the way the
 * desk sees everything, in amber pixels (Dorkmo 2026-12-19: "an optional
 * webcam item to the desk. this will be the basis for the video chat
 * option").
 *
 * openDeskCamera asks the browser for the camera (the browser asks the
 * player), and turns each frame into a CAM_W × CAM_H picture in the desk's
 * amber, levelled and dithered (amberize), mirrored like a mirror. Nothing
 * leaves this computer: the picture is drawn on the desk's screen and its
 * tube and nowhere else. Calls are the next step; this is what they will
 * send.
 */

import { AMBER } from './crtDeskScreen';

/** The picture's size: a small 4:3 frame, sharp pixels when scaled up. */
export const CAM_W = 160;
export const CAM_H = 120;
/** Frames a second: enough to see yourself move, light on a slow computer. */
export const CAM_FPS = 12;

/** The amber steps the picture is dithered into, darkest first. */
const LEVELS: readonly [number, number, number][] = [
  AMBER.black, AMBER.deep, AMBER.dim, AMBER.mid, AMBER.hot, AMBER.white,
].map((hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]);

/** A 4 × 4 ordered-dither threshold map, as old screens did it. */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * Turn an RGBA picture into the desk's amber, in place in `out` (which may
 * be `src`). Brightness is levelled first (the darkest and brightest 2 % set
 * aside) so a dim room still reads, then dithered into the amber steps.
 */
export function amberize(src: Uint8ClampedArray, w: number, h: number, out: Uint8ClampedArray = src): Uint8ClampedArray {
  const n = w * h;
  const lum = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const l = (src[p]! * 77 + src[p + 1]! * 150 + src[p + 2]! * 29) >> 8;
    lum[i] = l;
    hist[l]!++;
  }
  // Level: the 2nd and 98th percentiles become black and white.
  const cut = Math.floor(n * 0.02);
  let lo = 0;
  for (let acc = 0; lo < 255; lo++) { acc += hist[lo]!; if (acc > cut) break; }
  let hi = 255;
  for (let acc = 0; hi > 0; hi--) { acc += hist[hi]!; if (acc > cut) break; }
  // A flat picture (a covered lens) stays flat and dark instead of noise.
  const span = Math.max(hi - lo, 48);
  const steps = LEVELS.length - 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = Math.min(1, Math.max(0, (lum[i]! - lo) / span));
      const t = (BAYER4[(y & 3) * 4 + (x & 3)]! + 0.5) / 16;
      const k = Math.min(steps, Math.floor(v * steps + t));
      const c = LEVELS[k]!;
      const p = i * 4;
      out[p] = c[0];
      out[p + 1] = c[1];
      out[p + 2] = c[2];
      out[p + 3] = 255;
    }
  }
  return out;
}

/** Why the camera did not open, in the desk's words. */
export function cameraErrorText(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return "THE CAMERA IS BLOCKED. ALLOW IT IN THE BROWSER'S SETTINGS FOR THIS SITE";
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'NO CAMERA FOUND ON THIS COMPUTER';
    case 'NotReadableError':
    case 'AbortError':
      return 'THE CAMERA IS BUSY IN ANOTHER APP';
    case 'NoMediaDevices':
      return "THIS BROWSER WON'T SHARE A CAMERA HERE";
    default:
      return 'THE CAMERA DID NOT START';
  }
}

/** A live camera: its amber picture, redrawn CAM_FPS times a second. */
export interface DeskCamera {
  /** CAM_W × CAM_H, the amber picture. */
  readonly canvas: HTMLCanvasElement;
  /** 📞 The camera itself, for the face tracker (faceTracker.ts): its
   *  picture stays in this page. */
  readonly video: HTMLVideoElement;
  /** Turn the camera off (the browser's camera light goes out). */
  stop(): void;
}

/**
 * Ask for the camera and start the picture. Rejects with an Error whose
 * message is cameraErrorText's when it can't. `onFrame` runs after each
 * new picture.
 */
export async function openDeskCamera(onFrame?: () => void): Promise<DeskCamera> {
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!media?.getUserMedia) throw new Error(cameraErrorText({ name: 'NoMediaDevices' }));
  let stream: MediaStream;
  try {
    stream = await media.getUserMedia({ video: { width: { ideal: 320 }, height: { ideal: 240 } }, audio: false });
  } catch (err) {
    throw new Error(cameraErrorText(err));
  }
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  try {
    await video.play();
  } catch {
    // Some browsers resolve play() late for a muted stream; frames still come.
  }

  const grab = document.createElement('canvas');
  grab.width = CAM_W;
  grab.height = CAM_H;
  const gctx = grab.getContext('2d', { willReadFrequently: true });
  const canvas = document.createElement('canvas');
  canvas.width = CAM_W;
  canvas.height = CAM_H;
  const octx = canvas.getContext('2d');
  if (octx) {
    octx.fillStyle = AMBER.black;
    octx.fillRect(0, 0, CAM_W, CAM_H);
  }

  let stopped = false;
  const frame = () => {
    if (stopped || !gctx || !octx) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return;
    // Crop the middle to 4:3, mirrored, as a mirror shows you.
    const want = CAM_W / CAM_H;
    let sw = vw;
    let sh = vh;
    if (vw / vh > want) sw = Math.round(vh * want);
    else sh = Math.round(vw / want);
    gctx.save();
    gctx.translate(CAM_W, 0);
    gctx.scale(-1, 1);
    gctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, CAM_W, CAM_H);
    gctx.restore();
    const img = gctx.getImageData(0, 0, CAM_W, CAM_H);
    amberize(img.data, CAM_W, CAM_H);
    octx.putImageData(img, 0, 0);
    onFrame?.();
  };
  const timer = setInterval(frame, Math.round(1000 / CAM_FPS));

  return {
    canvas,
    video,
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
    },
  };
}
