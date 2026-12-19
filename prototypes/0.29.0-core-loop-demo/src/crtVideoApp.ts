/**
 * 📷 VIDEO CHAT on the computer desk (Dorkmo 2026-12-19): "lets add an
 * optional webcam item to the desk. this will be the basis for the video
 * chat option."
 *
 * The webcam is optional: it waits in the desk's drawer until someone takes
 * it out and stands it on the desk (the DESK view, crtDeskUI.ts; where it
 * is, deskGearDoc.ts). Without it on the desk this window says so and opens
 * the drawer. With it, it is a camera check: CAMERA ON asks the browser for the player's camera and shows
 * them, in the desk's amber pixels (deskCamera.ts), as other clones will see
 * them; the webcam's lamp on the desk lights while it is on. The picture
 * stays on this computer. Calling a friend is the next step, built on this.
 *
 * The camera is turned off whenever the window goes: another app, stepping
 * back from the desk, or the webcam taken off.
 */

import { AMBER } from './crtDeskScreen';
import type { CrtScreenSurface } from './crtDeskScreen';
import { CAM_H, CAM_W, openDeskCamera, type DeskCamera } from './deskCamera';
import { deskHasWebcam, subscribeDeskGear } from './deskGearDoc';
import { drawPixelIcon, drawPixelText, fitPixelText, type PixelIcon } from './pixelFont';

/** The webcam on its stand, as the rail and the window draw it. */
export const WEBCAM_ICON: PixelIcon = {
  w: 16,
  h: 16,
  rows: [
    '................',
    '..###########...',
    '.#...........#..',
    '.#...#####.#.#..',
    '.#..#.....#..#..',
    '.#.#..+++..#.#..',
    '.#.#.+++++.#.#..',
    '.#.#..+++..#.#..',
    '.#..#.....#..#..',
    '.#...#####...#..',
    '..###########...',
    '.......##.......',
    '.......##.......',
    '.......##.......',
    '....########....',
    '................',
  ],
};

export interface CrtVideoDeps {
  /** The desk this window is on (its webcam is looked up by id). */
  itemId: string;
  /** A new picture, or a new state: paint the tube again. */
  onPicture(): void;
  /** The camera went on or off: the webcam's lamp on the desk follows. */
  onLive(live: boolean): void;
  /** Open the desk's drawer (the DESK view). */
  openDrawer(): void;
}

export interface CrtVideoApp {
  /** Turn the camera off (and forget a start still waiting on the browser). */
  stop(): void;
  unmount(): void;
}

// ── Styles ───────────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-video-styles';
const CSS = `
.crtv { display: flex; gap: 28px; align-items: flex-start; height: 100%; padding: 4px 6px; }
.crtv-view { position: relative; flex: none; width: min(52%, 480px); aspect-ratio: 4 / 3; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 18px; border: 2px solid ${AMBER.mid}; background: ${AMBER.black}; }
.crtv-view canvas { position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: pixelated; }
.crtv-view img { width: 96px; height: 96px; image-rendering: pixelated; }
.crtv-tally { position: absolute; top: 8px; left: 10px; z-index: 1; color: #ff3a1c; text-shadow: 0 0 6px rgba(255,50,20,0.8); }
.crtv-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 16px; align-items: flex-start; }
.crtv-rule { align-self: stretch; height: 2px; background: ${AMBER.dim}; }
.crtv-small { font-size: 10px; padding: 6px 10px; }
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

const iconUrls = new Map<string, string>();
function iconUrl(ic: PixelIcon, color: string): string {
  const key = `${ic.rows.join('')}|${color}`;
  const hit = iconUrls.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = ic.w;
  cv.height = ic.h;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';
  drawPixelIcon(ctx, ic, 0, 0, color);
  const url = cv.toDataURL('image/png');
  iconUrls.set(key, url);
  return url;
}

// ── What the tube shows (the window up on this computer's desk) ────────────

const tube: { webcam: boolean; camera: DeskCamera | null; note: string } = { webcam: false, camera: null, note: '' };

/** The VIDEO CHAT window on the desk's tube in the room. */
export function paintVideoOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const cols = Math.floor((rect.w - 6) / 6);
  if (!tube.webcam) {
    drawPixelIcon(ctx, WEBCAM_ICON, rect.x + 4, rect.y + 6, AMBER.dim, 2);
    drawPixelText(ctx, 'NO WEBCAM', rect.x + 44, rect.y + 10, AMBER.white);
    drawPixelText(ctx, 'ON THIS DESK', rect.x + 44, rect.y + 20, AMBER.hot);
    return;
  }
  // A 4:3 picture as big as the window lets it be, a line of text under it.
  const ph = Math.min(rect.h - 14, Math.floor(((rect.w - 4) * 3) / 4));
  const pw = Math.floor((ph * 4) / 3);
  const px = rect.x + Math.floor((rect.w - pw) / 2);
  const py = rect.y + 2;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(px, py, pw, ph);
  if (tube.camera && ctx.drawImage) {
    ctx.drawImage(tube.camera.canvas, px, py, pw, ph);
    ctx.fillStyle = '#ff3a1c';
    ctx.fillRect(px + 3, py + 3, 3, 3);
  } else {
    drawPixelIcon(ctx, WEBCAM_ICON, px + Math.floor(pw / 2) - 16, py + Math.floor(ph / 2) - 20, AMBER.dim, 2);
    drawPixelText(ctx, 'CAMERA OFF', px + Math.floor(pw / 2) - 30, py + Math.floor(ph / 2) + 16, AMBER.mid);
  }
  const line = tube.camera ? 'CAMERA CHECK · LIVE' : tube.note || 'CAMERA CHECK';
  drawPixelText(ctx, fitPixelText(line, cols), rect.x + 3, py + ph + 2, AMBER.hot);
}

// ── The window ───────────────────────────────────────────────────────────────

export function mountCrtVideo(host: HTMLElement, deps: CrtVideoDeps): CrtVideoApp {
  ensureStyles();
  let gone = false;
  let camera: DeskCamera | null = null;
  let starting = false;
  let note = '';
  let wrap: HTMLDivElement | null = null;
  let picture: HTMLCanvasElement | null = null;
  let pctx: CanvasRenderingContext2D | null = null;
  /** Bumped by every stop, so a camera that opens after it is closed at once. */
  let ask = 0;

  const setLive = (live: boolean) => {
    tube.camera = live ? camera : null;
    deps.onLive(live);
  };

  const stopCamera = () => {
    ask++;
    starting = false;
    if (camera) {
      camera.stop();
      camera = null;
      setLive(false);
    }
  };

  const onFrame = () => {
    if (camera && pctx) pctx.drawImage(camera.canvas, 0, 0);
    deps.onPicture();
  };

  const startCamera = async () => {
    if (camera || starting) return;
    starting = true;
    note = 'ASKING FOR THE CAMERA…';
    render();
    const mine = ++ask;
    try {
      const cam = await openDeskCamera(onFrame);
      if (gone || mine !== ask || !deskHasWebcam(deps.itemId)) {
        cam.stop();
        return;
      }
      camera = cam;
      note = '';
      setLive(true);
    } catch (err) {
      if (gone || mine !== ask) return;
      note = `${(err as Error).message}.`;
    } finally {
      if (mine === ask) starting = false;
    }
    if (!gone) render();
  };

  function render(): void {
    if (gone) return;
    // A button pressed from the keys is rebuilt here: the keys stay on its
    // new self (or, while CAMERA ON waits for the browser, on the next
    // button that works), never fall to the page.
    const active = document.activeElement as HTMLElement | null;
    const focusKey = wrap && active && wrap.contains(active) ? active.dataset.k ?? '' : null;
    const webcam = deskHasWebcam(deps.itemId);
    if (!webcam) stopCamera();
    tube.webcam = webcam;
    tube.note = note;
    host.classList.remove('slot');
    wrap?.remove();
    wrap = el('div', 'crtv');
    const view = el('div', 'crtv-view');
    const col = el('div', 'crtv-col');
    picture = null;
    pctx = null;
    if (camera) {
      picture = el('canvas');
      picture.width = CAM_W;
      picture.height = CAM_H;
      pctx = picture.getContext('2d');
      pctx?.drawImage(camera.canvas, 0, 0);
      view.append(picture, el('div', 'crtv-tally', '● LIVE'));
    } else {
      const img = el('img');
      img.src = iconUrl(WEBCAM_ICON, webcam ? AMBER.mid : AMBER.dim);
      img.alt = '';
      view.append(img, el('div', 'crtd-dim', webcam ? 'CAMERA OFF' : 'NO WEBCAM'));
    }
    if (!webcam) {
      col.append(
        el('div', 'crtd-big', 'NO WEBCAM ON THIS DESK'),
        el('div', 'crtd-p', 'Video chat needs the webcam on the desk. It is in the desk’s drawer: open it, click the webcam to pick it up, then click a free spot on the desk to put it down.'),
      );
      const open = el('button', 'crtd-btn', '▾ OPEN THE DRAWER');
      open.type = 'button';
      open.dataset.k = 'open';
      open.addEventListener('click', () => deps.openDrawer());
      col.append(open);
    } else {
      col.append(
        el('div', 'crtd-big', 'CAMERA CHECK'),
        el('div', 'crtd-p', 'Look into the webcam on the desk: this is how other clones will see you, in amber, 160 × 120.'),
      );
      const toggle = el('button', 'crtd-btn', camera ? '■ CAMERA OFF' : starting ? '… CAMERA ON' : '▸ CAMERA ON');
      toggle.type = 'button';
      toggle.dataset.k = 'toggle';
      toggle.disabled = starting && !camera;
      toggle.addEventListener('click', () => {
        if (camera) {
          stopCamera();
          render();
        } else void startCamera();
      });
      col.append(toggle);
      col.append(el('div', 'crtd-p crtd-dim', note || 'YOUR PICTURE STAYS ON THIS COMPUTER.'));
      col.append(
        el('div', 'crtv-rule'),
        el('div', 'crtd-p', 'CALLS'),
        el('div', 'crtd-p crtd-dim', 'Calling a friend face to face comes next, over the same links as your messages to them.'),
      );
      const away = el('button', 'crtd-btn crtv-small', '▾ DESK: PUT IT AWAY OR MOVE IT');
      away.type = 'button';
      away.dataset.k = 'away';
      away.addEventListener('click', () => {
        stopCamera();
        deps.openDrawer();
      });
      col.append(away);
    }
    wrap.append(view, col);
    host.append(wrap);
    if (focusKey !== null) {
      const again = wrap.querySelector<HTMLButtonElement>(`button[data-k="${focusKey}"]:not([disabled])`)
        ?? wrap.querySelector<HTMLButtonElement>('button:not([disabled])');
      again?.focus({ preventScroll: true });
    }
    deps.onPicture();
  }

  const unsubscribe = subscribeDeskGear(() => {
    // The webcam went on or came off this desk (here, in the editor, or a peer).
    note = '';
    render();
  });
  render();

  return {
    stop() {
      if (!camera && !starting) return;
      stopCamera();
      note = '';
      render();
    },
    unmount() {
      gone = true;
      unsubscribe();
      stopCamera();
      tube.camera = null;
      wrap?.remove();
      wrap = null;
    },
  };
}
