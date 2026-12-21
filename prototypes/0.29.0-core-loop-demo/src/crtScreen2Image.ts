/**
 * 🖼 A photo on the desk's second monitor (Dorkmo 2026-12-21: "Perhaps we
 * need a new computer settings sub menu for Displays, where we change which
 * apps or images are on the secondary displays").
 *
 * IMAGE (crtScreen2.ts) shows one shot from this browser's film roll, the
 * SpacePhone CAMERA's own photos (filmRoll.ts), picked in SETTINGS ▸
 * DISPLAYS; each small monitor shows a photo of its own. With none picked, or the picked one gone from the roll, it shows
 * the newest. It is drawn the way the desk draws a picture: levelled and
 * dithered into the screen's amber (deskCamera.ts amberize), fitted whole
 * inside the screen. Like everything a desk's screens show, it is this
 * player's own: the photo stays on their computer and nobody else sees it.
 *
 * The shot is read and drawn once, then kept until another is picked or the
 * roll changes; until then the screen says what it waits for.
 */

import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { amberize } from './deskCamera';
import { listShots, onRollChange, type FilmShot } from './filmRoll';
import { drawPixelText, pixelTextWidth } from './pixelFont';
import { DISPLAYS, displayImageId, displayMode, subscribeDisplays, type Display } from './crtScreen2';

type Box = { w: number; h: number };
type Fit = { x: number; y: number; w: number; h: number };

/** How much of a screen a picture of `w` × `h` takes, fitted whole inside
 *  `box` and centred (whole pixels). */
export function fitInside(w: number, h: number, box: Box): Fit {
  if (!(w > 0) || !(h > 0) || !(box.w > 0) || !(box.h > 0)) return { x: 0, y: 0, w: 0, h: 0 };
  const k = Math.min(box.w / w, box.h / h);
  const fw = Math.max(1, Math.min(box.w, Math.round(w * k)));
  const fh = Math.max(1, Math.min(box.h, Math.round(h * k)));
  return { x: Math.floor((box.w - fw) / 2), y: Math.floor((box.h - fh) / 2), w: fw, h: fh };
}

/** Which shot IMAGE shows: the picked one while it is on the roll, else the
 *  newest (`shots` newest first, as listShots gives them), else none. */
export function pickShown<T extends { id: string }>(shots: readonly T[], picked: string | null): T | null {
  return (picked ? shots.find((s) => s.id === picked) : undefined) ?? shots[0] ?? null;
}

/** The picture's size on the second monitor (its glass under the bar). */
const BOX: Box = { w: 252, h: 177 };

/** A shot drawn in the screen's amber, fitted whole inside `box`: the
 *  picture is `fit.w` × `fit.h`, to stand at `fit.x`, `fit.y` in the box.
 *  Null where there is no canvas to draw on. */
export async function amberShot(shot: Pick<FilmShot, 'jpeg'>, box: Box): Promise<{ picture: HTMLCanvasElement; fit: Fit } | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
  const bitmap = await createImageBitmap(shot.jpeg);
  try {
    const fit = fitInside(bitmap.width, bitmap.height, box);
    if (fit.w === 0) return null;
    const picture = document.createElement('canvas');
    picture.width = fit.w;
    picture.height = fit.h;
    const ctx = picture.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, fit.w, fit.h);
    const data = ctx.getImageData(0, 0, fit.w, fit.h);
    amberize(data.data, fit.w, fit.h);
    ctx.putImageData(data, 0, 0);
    return { picture, fit };
  } finally {
    bitmap.close();
  }
}

/** What the screen holds: a picture, or why there is none. */
type Held =
  | { state: 'loading' }
  | { state: 'empty' }
  | { state: 'bad'; id: string }
  | { state: 'ready'; id: string; picture: HTMLCanvasElement; fit: Fit };

/** Each display's picture, and its load's generation: bumped on every new
 *  load, so a slow one finished late is dropped. */
const shown = new Map<Display, { held: Held; generation: number }>();
const slot = (d: Display) => {
  let s = shown.get(d);
  if (!s) {
    s = { held: { state: 'loading' }, generation: 0 };
    shown.set(d, s);
  }
  return s;
};
/** While IMAGE follows the picks and the roll: how to stop. */
let unwatch: (() => void) | null = null;

/** Find the shot to show on `d` again (a new pick, or the roll changed);
 *  draw it only if it is another shot than the one already up. */
function reload(d: Display): void {
  const at = slot(d);
  const mine = ++at.generation;
  void (async () => {
    let id = '';
    try {
      const shot = pickShown(await listShots(), displayImageId(d));
      if (mine !== at.generation) return;
      if (!shot) {
        at.held = { state: 'empty' };
        return;
      }
      id = shot.id;
      if ((at.held.state === 'ready' || at.held.state === 'bad') && at.held.id === id) return;
      at.held = { state: 'loading' };
      const drawn = await amberShot(shot, BOX);
      if (mine !== at.generation) return;
      at.held = drawn ? { state: 'ready', id, ...drawn } : { state: 'bad', id };
    } catch (err) {
      console.warn('[screen2] could not draw the photo', err);
      if (mine === at.generation) at.held = { state: 'bad', id };
    }
  })();
}

/** Start following the picks and the roll (once, the first time IMAGE
 *  paints anywhere). */
function watch(): void {
  if (unwatch) return;
  const offMode = subscribeDisplays((d) => {
    if (displayMode(d) === 'image') reload(d);
  });
  const offRoll = onRollChange(() => {
    for (const d of DISPLAYS) if (displayMode(d) === 'image') reload(d);
  });
  unwatch = () => {
    offMode();
    offRoll();
  };
}

/** What the screen says while there is no picture to show. */
export function imageWaitText(state: Exclude<Held['state'], 'ready'>): string[] {
  switch (state) {
    case 'empty': return ['NO PHOTOS YET', 'TAKE ONE WITH YOUR', 'SPACEPHONE’S CAMERA'];
    case 'bad': return ['THAT PHOTO WON’T SHOW', 'PICK ANOTHER IN', 'SETTINGS ▸ DISPLAYS'];
    default: return ['DEVELOPING…'];
  }
}

/** IMAGE on a small monitor: its photo in amber. */
export function paintScreen2Image(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }, display: Display = 'monitor2'): void {
  watch();
  if (!shown.has(display)) reload(display);
  const held = slot(display).held;
  if (held.state === 'ready' && ctx.drawImage) {
    const k = Math.min(rect.w / BOX.w, rect.h / BOX.h);
    const ox = rect.x + Math.floor((rect.w - BOX.w * k) / 2);
    const oy = rect.y + Math.floor((rect.h - BOX.h * k) / 2);
    ctx.globalAlpha = 1;
    ctx.drawImage(held.picture, ox + held.fit.x * k, oy + held.fit.y * k, held.fit.w * k, held.fit.h * k);
    return;
  }
  const lines = imageWaitText(held.state === 'ready' ? 'loading' : held.state);
  const top = rect.y + Math.floor(rect.h / 2) - lines.length * 6;
  lines.forEach((line, i) => {
    drawPixelText(ctx, line, rect.x + Math.floor((rect.w - pixelTextWidth(line)) / 2), top + i * 12, i === 0 ? AMBER.hot : AMBER.mid);
  });
}

/** Tests: forget the picture. */
export function resetScreen2ImageForTest(): void {
  unwatch?.();
  unwatch = null;
  for (const s of shown.values()) s.generation++;
  shown.clear();
}
