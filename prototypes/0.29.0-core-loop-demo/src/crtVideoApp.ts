/**
 * 📷📞 VIDEO CHAT on the computer desk (Dorkmo 2026-12-19): "lets add an
 * optional webcam item to the desk. this will be the basis for the video
 * chat option", then the calls themselves (the plan:
 * https://claude.ai/artifact/Lwdvk7T2jbrvi7susdaNPB): the friend sees your
 * own fox, moved by your face and your voice, never a picture of you.
 *
 * The window: your fox (copying you while the camera is on, beside the
 * camera's private amber picture), your contacts with CALL, recent calls;
 * on a call, the far foxes, the talk time, MUTE, CAMERA and HANG UP. The
 * call itself (calls.ts) goes on when this window goes: it carries on from
 * the call card (callCard.ts), moved by the voice alone.
 *
 * The webcam is optional: it waits in the desk's drawer until someone takes
 * it out and stands it on the desk (deskGearDoc.ts). The camera is turned
 * off whenever the window goes: another app, stepping back from the desk,
 * or the webcam taken off.
 */

import { NEUTRAL_POSE, idleBlink, mouthFromLoudness, talkTime, type FacePose } from './callCore';
import { CallFox } from './callFox';
import { callMedia } from './callMedia';
import { bindHoldToTalk, callSound, soundSupported } from './callAudio';
import { closeFoxEditor, openFoxEditor } from './foxEditor';
import { VOICES, loadVoice } from './voiceChange';
import { getCalls, type CallPeerView, type CallView } from './calls';
import { isBlocked } from './chatRooms';
import { listContacts, subscribeContacts, type Contact } from './contacts';
import { AMBER } from './crtDeskScreen';
import type { CrtScreenSurface } from './crtDeskScreen';
import { deskHasWebcam, mayUseDrawer, subscribeDeskGear } from './deskGearDoc';
import { lookToArray, loadSavedLook, DEFAULT_LOOK } from './foxLook';
import { loadSavedOutfitId } from './outfits';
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
const STYLE_CSS = `
.crtv { display: flex; gap: 28px; align-items: flex-start; height: 100%; padding: 4px 6px; }
.crtv-view { position: relative; flex: none; width: min(52%, 480px); aspect-ratio: 4 / 3; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 18px; border: 2px solid ${AMBER.mid}; background: ${AMBER.black}; overflow: hidden; }
.crtv-view canvas { position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: pixelated; }
.crtv-view canvas.crtv-inset { inset: auto 6px 6px auto; width: 30%; height: 30%; border: 2px solid ${AMBER.hot}; }
.crtv-view canvas.crtv-cam { inset: 6px 6px auto auto; width: 30%; height: 30%; border: 2px solid #ff3a1c; z-index: 1; }
.crtv-cell canvas.crtv-cam { inset: 4px 4px auto auto; width: 40%; height: 40%; }
.crtv-camtag { position: absolute; top: calc(6px + 30% + 2px); right: 6px; z-index: 1; font-size: 12px; color: #ff3a1c; background: rgba(13,9,4,0.7); padding: 0 3px; }
.crtv-cell .crtv-camtag { top: calc(4px + 40% + 2px); right: 4px; }
.crtv-grid { position: absolute; inset: 0; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 1fr; }
.crtv-cell { position: relative; border: 1px solid ${AMBER.dim}; }
.crtv-cell canvas { position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: pixelated; }
.crtv-tag { position: absolute; left: 6px; bottom: 4px; z-index: 1; font-size: 16px; color: ${AMBER.white}; background: rgba(13,9,4,0.7); padding: 1px 4px; }
.crtv-weak { position: absolute; left: 6px; top: 4px; z-index: 1; font-size: 16px; color: ${AMBER.hot}; background: rgba(13,9,4,0.7); padding: 1px 4px; }
.crtv-view img { width: 96px; height: 96px; image-rendering: pixelated; }
.crtv-tally { position: absolute; top: 8px; left: 10px; z-index: 1; color: #ff3a1c; text-shadow: 0 0 6px rgba(255,50,20,0.8); }
.crtv-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 14px; align-items: flex-start; }
.crtv-rule { align-self: stretch; height: 2px; background: ${AMBER.dim}; flex: none; }
.crtv-small { font-size: 10px; padding: 6px 10px; }
.crtv-row { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
.crtv-list { align-self: stretch; display: flex; flex-direction: column; gap: 6px; }
.crtv-item { display: flex; align-items: center; gap: 12px; justify-content: space-between; }
.crtv-item .crtd-btn { font-size: 16px; padding: 4px 10px; }
.crtv-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLE_CSS;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** Our own fox's pose as our screen shows it: the tracker's, or idling
 *  with the voice on the mouth. */
export function selfPoseNow(now = performance.now()): FacePose {
  const p = callMedia.localPose();
  if (p.face) return p;
  const blink = idleBlink(now, 7);
  return { ...NEUTRAL_POSE, ...p, eyeL: 1 - blink, eyeR: 1 - blink, mouth: Math.max(p.mouth, mouthFromLoudness(p.loud)) };
}

export function myLookArray(): number[] {
  return lookToArray(loadSavedLook() ?? { ...DEFAULT_LOOK });
}

export function myOutfit(): string {
  return loadSavedOutfitId() ?? 'default';
}

/** How a peer stands, in a word for the screen. */
export function peerWord(p: CallPeerView, phase: CallView['phase']): string {
  switch (p.state) {
    case 'ringing':
      return phase === 'ringing' ? 'INVITED' : 'RINGING…';
    case 'here':
      return p.weak ? 'WEAK SIGNAL' : 'ON THE CALL';
    case 'declined':
      return 'DECLINED';
    case 'busy':
      return 'BUSY';
    case 'no-answer':
      return 'NO ANSWER';
    case 'left':
      return 'LEFT';
    case 'unreachable':
      return "CAN'T REACH";
  }
}

// ── What the tube shows (the window up on this computer's desk) ────────────

const tube: { webcam: boolean; main: HTMLCanvasElement | null; line: string; tally: boolean } = { webcam: false, main: null, line: '', tally: false };

/** The VIDEO CHAT window on the desk's tube in the room. */
export function paintVideoOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const cols = Math.floor((rect.w - 6) / 6);
  // A 4:3 picture as big as the window lets it be, a line of text under it.
  const ph = Math.min(rect.h - 14, Math.floor(((rect.w - 4) * 3) / 4));
  const pw = Math.floor((ph * 4) / 3);
  const px = rect.x + Math.floor((rect.w - pw) / 2);
  const py = rect.y + 2;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(px, py, pw, ph);
  if (tube.main && ctx.drawImage) {
    ctx.drawImage(tube.main, px, py, pw, ph);
    if (tube.tally) {
      ctx.fillStyle = '#ff3a1c';
      ctx.fillRect(px + 3, py + 3, 3, 3);
    }
  } else {
    drawPixelIcon(ctx, WEBCAM_ICON, px + Math.floor(pw / 2) - 16, py + Math.floor(ph / 2) - 20, AMBER.dim, 2);
  }
  drawPixelText(ctx, fitPixelText(tube.line || 'VIDEO CHAT', cols), rect.x + 3, py + ph + 2, AMBER.hot);
}

// ── The second monitor's CALL (crtScreen2.ts) ───────────────────────────────

let screenFox: CallFox | null = null;

/**
 * SHOW ▸ CALL on the desk's second monitor: the far fox while a call is up
 * (the first of a group call, and how many more), whatever the big screen
 * runs; with no call, the last few calls and the missed ones.
 */
export function paintCallOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const cols = Math.floor((rect.w - 6) / 6);
  const c = getCalls();
  const v = c?.view() ?? null;
  const left = rect.x + 3;
  if (!c || !v || v.phase === 'ended') {
    if (screenFox) {
      screenFox.dispose();
      screenFox = null;
    }
    let y = rect.y + 2;
    const missed = c?.missedCount() ?? 0;
    drawPixelText(ctx, fitPixelText(v?.endText || 'NO CALL', cols), left, y, AMBER.white);
    y += 14;
    if (missed) {
      drawPixelText(ctx, fitPixelText(`${missed} MISSED`, cols), left, y, AMBER.hot);
      y += 12;
    }
    drawPixelText(ctx, 'RECENT CALLS', left, y, AMBER.mid);
    y += 12;
    const log = c?.log() ?? [];
    if (!log.length) drawPixelText(ctx, 'NONE YET', left, y, AMBER.dim);
    for (const e of log.slice(0, 8)) {
      if (y > rect.y + rect.h - 10) break;
      const who = e.with.map((w) => w.name).join(', ').toUpperCase();
      const how = e.way === 'missed' ? 'MISSED' : e.way === 'in' ? 'IN' : 'OUT';
      drawPixelText(ctx, fitPixelText(`${how} ${who}${e.secs ? ` ${talkTime(e.secs)}` : ''}`, cols), left, y, e.way === 'missed' ? AMBER.hot : AMBER.mid);
      y += 10;
    }
    return;
  }
  c.frame();
  const now = c.view() ?? v;
  const far = now.peers.find((p) => p.state === 'here') ?? now.peers[0];
  const ph = Math.min(rect.h - 14, Math.floor(((rect.w - 4) * 3) / 4));
  const pw = Math.floor((ph * 4) / 3);
  const px = rect.x + Math.floor((rect.w - pw) / 2);
  const py = rect.y + 2;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(px, py, pw, ph);
  if (far && ctx.drawImage) {
    screenFox ??= new CallFox();
    screenFox.setFox(far.look, far.outfit);
    screenFox.draw(far.pose);
    ctx.drawImage(screenFox.canvas, px, py, pw, ph);
  }
  const more = now.peers.filter((p) => p.pub !== far?.pub && p.state === 'here').length;
  const time = now.phase === 'live' && now.liveAt ? ` ${talkTime((Date.now() - now.liveAt) / 1000)}` : '';
  const text = far ? `${far.name.toUpperCase()}${more ? ` +${more}` : ''} · ${peerWord(far, now.phase)}${time}` : 'CALL';
  drawPixelText(ctx, fitPixelText(text, cols), left, py + ph + 2, AMBER.hot);
}

// ── The window ───────────────────────────────────────────────────────────────

let windowsUp = 0;

/** Is a VIDEO CHAT window up (the call card stays out of its way)? */
export function isVideoWindowUp(): boolean {
  return windowsUp > 0;
}

function tellWindow(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('ssf-video-window'));
}

export function mountCrtVideo(host: HTMLElement, deps: CrtVideoDeps): CrtVideoApp {
  ensureStyles();
  windowsUp++;
  tellWindow();
  let gone = false;
  /** RECENT CALLS was on screen (its missed calls are seen when the window goes). */
  let logShown = false;
  let wrap: HTMLDivElement | null = null;
  const selfFox = new CallFox();
  const farFoxes = new Map<string, CallFox>();
  let lastCameraLive = false;
  let lastPeers = '';
  let drawTimer: ReturnType<typeof setInterval> | null = null;
  let lastTimer = '';
  let timerEl: HTMLElement | null = null;

  const calls = () => getCalls();

  const farFox = (p: CallPeerView): CallFox => {
    let f = farFoxes.get(p.pub);
    if (!f) farFoxes.set(p.pub, (f = new CallFox()));
    f.setFox(p.look, p.outfit);
    return f;
  };

  const setLive = (live: boolean) => {
    if (live === lastCameraLive) return;
    lastCameraLive = live;
    deps.onLive(live);
  };

  const stopCamera = () => {
    callMedia.stopCamera();
    setLive(false);
  };

  /** Draw every fox on the screen (15 a second). */
  const draw = () => {
    if (gone) return;
    const c = calls();
    c?.frame();
    const v = c?.view() ?? null;
    selfFox.setFox(myLookArray(), myOutfit());
    selfFox.draw(selfPoseNow(), { mirror: true });
    let main: HTMLCanvasElement | null = selfFox.canvas;
    if (v) {
      const shown = v.peers.filter((p) => p.state === 'here' || p.state === 'ringing' || v.phase === 'ended');
      for (const p of shown) farFox(p).draw(p.pose);
      if (shown[0]) main = farFox(shown[0]).canvas;
      // The talk time ticks without a rebuild.
      const t = v.phase === 'live' && v.liveAt ? talkTime((Date.now() - v.liveAt) / 1000) : '';
      if (timerEl && t !== lastTimer) {
        lastTimer = t;
        timerEl.textContent = t;
      }
      const sig = v.peers.map((p) => `${p.pub}:${p.state}:${p.weak}`).join(',');
      if (sig !== lastPeers) {
        lastPeers = sig;
        render();
        return;
      }
    }
    tube.main = main;
    deps.onPicture();
  };

  const startDrawing = () => {
    if (!drawTimer) drawTimer = setInterval(draw, 66);
  };

  function viewFor(v: CallView | null, webcam: boolean): HTMLDivElement {
    const view = el('div', 'crtv-view');
    if (!v) {
      view.append(selfFox.canvas);
      const cam = callMedia.cameraCanvas();
      if (cam) {
        cam.classList.remove('crtv-cam');
        cam.classList.add('crtv-inset');
        view.append(cam, el('div', 'crtv-tally', '● CAMERA'));
      }
      view.append(el('div', 'crtv-tag', callMedia.cameraOn() ? (callMedia.faceInView() ? 'YOUR FOX' : 'YOUR FOX · NO FACE IN VIEW') : 'YOUR FOX'));
      void webcam;
      return view;
    }
    const peers = v.peers.filter((p) => p.state === 'here' || p.state === 'ringing' || v.phase === 'ended');
    if (peers.length <= 1) {
      const p = peers[0] ?? v.peers[0];
      if (p) {
        view.append(farFox(p).canvas, el('div', 'crtv-tag', p.name.toUpperCase()));
        if (p.weak) view.append(el('div', 'crtv-weak', 'WEAK SIGNAL'));
      }
      selfFox.canvas.classList.add('crtv-inset');
      if (v.phase === 'live' || v.phase === 'joining') view.append(selfFox.canvas);
      privateCamera(view);
    } else {
      const grid = el('div', 'crtv-grid');
      for (const p of peers.slice(0, 3)) {
        const cell = el('div', 'crtv-cell');
        cell.append(farFox(p).canvas, el('div', 'crtv-tag', p.name.toUpperCase()));
        if (p.weak) cell.append(el('div', 'crtv-weak', 'WEAK SIGNAL'));
        grid.append(cell);
      }
      const me = el('div', 'crtv-cell');
      selfFox.canvas.classList.remove('crtv-inset');
      me.append(selfFox.canvas, el('div', 'crtv-tag', 'YOU'));
      privateCamera(me);
      grid.append(me);
      view.append(grid);
    }
    return view;
  }

  /** On a call, the camera's own picture stays in a corner, for you only:
   *  it is how you see that your face is in view. */
  function privateCamera(into: HTMLElement): void {
    const cam = callMedia.cameraCanvas();
    if (!cam) return;
    cam.classList.remove('crtv-inset');
    cam.classList.add('crtv-cam');
    into.append(cam, el('div', 'crtv-camtag', '● ONLY YOU SEE THIS'));
  }

  function button(label: string, k: string, on: () => void, cls = 'crtd-btn'): HTMLButtonElement {
    const b = el('button', cls, label);
    b.type = 'button';
    b.dataset.k = k;
    b.addEventListener('click', on);
    return b;
  }

  function cameraButton(webcam: boolean): HTMLElement[] {
    if (!webcam) {
      const note = el('div', 'crtd-p crtd-dim', 'NO WEBCAM ON THIS DESK: YOUR FOX MOVES WITH YOUR VOICE ONLY.');
      // The room's owner may have locked the drawer the webcam is kept in.
      if (!mayUseDrawer(deps.itemId)) return [note, el('div', 'crtd-p crtd-dim', "THE DRAWER IS LOCKED: ONLY THE ROOM'S OWNER OPENS IT.")];
      return [note, button('▾ OPEN THE DRAWER', 'open', () => deps.openDrawer(), 'crtd-btn crtv-small')];
    }
    const on = callMedia.cameraOn();
    const busy = callMedia.cameraBusy();
    const b = button(on ? '■ CAMERA OFF' : busy ? '… CAMERA ON' : '▸ CAMERA ON', 'camera', () => {
      if (callMedia.cameraOn()) stopCamera();
      else
        void callMedia.startCamera(() => draw()).then(() => {
          if (gone || !deskHasWebcam(deps.itemId)) stopCamera();
          else setLive(callMedia.cameraOn());
        });
    });
    b.disabled = busy && !on;
    return [b];
  }

  function contactRows(): HTMLElement {
    const list = el('div', 'crtv-list');
    const c = calls();
    const people = listContacts()
      .filter((x: Contact) => !isBlocked(x.pub))
      .sort((a, b) => Number(b.friend) - Number(a.friend) || a.name.localeCompare(b.name));
    if (!people.length) {
      list.append(el('div', 'crtd-p crtd-dim', 'NO CONTACTS YET. ADD A FRIEND’S CARD IN THE PHONE’S CONTACTS, THEN CALL THEM HERE.'));
      return list;
    }
    for (const p of people.slice(0, 12)) {
      const row = el('div', 'crtv-item');
      row.append(el('div', 'crtv-name', `${p.friend ? '★ ' : ''}${p.name.toUpperCase()}`));
      const why = c?.whyNot([p.pub]) ?? 'NO NODE ON THIS COMPUTER';
      const b = button('▸ CALL', `call:${p.pub}`, () => {
        const err = calls()?.ring([p.pub]);
        if (err) {
          note = err;
          render();
        }
      });
      b.disabled = !!why;
      b.title = why || `Call ${p.name}`;
      row.append(b);
      list.append(row);
    }
    return list;
  }

  function recentRows(): HTMLElement | null {
    const c = calls();
    const log = c?.log().slice(0, 4) ?? [];
    if (!log.length) return null;
    const list = el('div', 'crtv-list');
    for (const e of log) {
      const who = e.with.map((w) => w.name.toUpperCase()).join(', ');
      const mark = e.way === 'missed' ? '✕ MISSED' : e.way === 'out' ? '↗' : '↘';
      const row = el('div', 'crtv-item');
      row.append(el('div', `crtv-name${e.way === 'missed' ? '' : ' crtd-dim'}`, `${mark} ${who}${e.secs ? ` · ${talkTime(e.secs)}` : ''}`));
      list.append(row);
    }
    return list;
  }

  let note = '';

  function render(): void {
    if (gone) return;
    const active = document.activeElement as HTMLElement | null;
    const focusKey = wrap && active && wrap.contains(active) ? active.dataset.k ?? '' : null;
    const webcam = deskHasWebcam(deps.itemId);
    if (!webcam && callMedia.cameraOn()) stopCamera();
    setLive(callMedia.cameraOn());
    tube.webcam = webcam;
    tube.tally = callMedia.cameraOn();
    const c = calls();
    const v = c?.view() ?? null;
    lastPeers = v ? v.peers.map((p) => `${p.pub}:${p.state}:${p.weak}`).join(',') : '';
    host.classList.remove('slot');
    wrap?.remove();
    selfFox.canvas.classList.remove('crtv-inset');
    wrap = el('div', 'crtv');
    const col = el('div', 'crtv-col');
    timerEl = null;
    lastTimer = '';
    const names = v ? v.peers.map((p) => p.name.toUpperCase()).join(', ') : '';

    if (!v) {
      tube.line = callMedia.cameraOn() ? 'CAMERA CHECK · LIVE' : 'VIDEO CHAT';
      col.append(el('div', 'crtd-big', 'VIDEO CHAT'));
      col.append(el('div', 'crtd-p', 'Friends see your fox, moved by your face and your voice. No picture of you is sent.'));
      col.append(el('div', 'crtv-row'));
      (col.lastChild as HTMLElement).append(...cameraButton(webcam));
      col.append(el('div', 'crtd-p crtd-dim', callMedia.note || (callMedia.cameraOn() ? 'THE CAMERA’S PICTURE STAYS ON THIS COMPUTER.' : 'YOUR PICTURE STAYS ON THIS COMPUTER.')));
      const fox = el('div', 'crtv-row');
      fox.append(
        button('▸ YOUR FOX AND VOICE', 'fox', () => openFoxEditor(), 'crtd-btn crtv-small'),
        el('div', 'crtd-p crtd-dim', `VOICE: ${VOICES.find((x) => x.id === loadVoice())?.name ?? 'TUNED'}`),
      );
      col.append(fox);
      col.append(el('div', 'crtv-rule'), el('div', 'crtd-p', 'CALL A CONTACT'));
      const state = c?.inboxState() ?? 'off';
      if (state !== 'open') {
        const line = el('div', 'crtv-row');
        line.append(el('div', 'crtd-p crtd-dim', state === 'opening' ? 'CONNECTING TO YOUR NODE…' : `CALLS ARE OFF: ${c?.inboxError() || 'NO NODE ON THIS COMPUTER'}`));
        if (state === 'offline') line.append(button('↻ RETRY', 'retry', () => calls()?.retryInbox(), 'crtd-btn crtv-small'));
        col.append(line);
      }
      if (note) col.append(el('div', 'crtd-p', note));
      col.append(contactRows());
      const recent = recentRows();
      if (recent) {
        col.append(el('div', 'crtv-rule'), el('div', 'crtd-p', `RECENT CALLS${(c?.missedCount() ?? 0) ? ` · ${c!.missedCount()} MISSED` : ''}`), recent);
        logShown = true;
      }
      if (webcam) col.append(button('▾ DESK: PUT THE WEBCAM AWAY OR MOVE IT', 'away', () => {
        stopCamera();
        deps.openDrawer();
      }, 'crtd-btn crtv-small'));
    } else if (v.phase === 'calling') {
      tube.line = `CALLING ${names}…`;
      col.append(el('div', 'crtd-big crtd-blink', 'CALLING…'));
      for (const p of v.peers) col.append(el('div', 'crtd-p', `${p.name.toUpperCase()} · ${peerWord(p, v.phase)}`));
      col.append(button('■ CANCEL', 'hang', () => calls()?.hangUp()));
      col.append(el('div', 'crtv-row'));
      (col.lastChild as HTMLElement).append(...cameraButton(webcam));
    } else if (v.phase === 'ringing') {
      const caller = v.peers.find((p) => p.state === 'here') ?? v.peers[0];
      tube.line = `${caller?.name.toUpperCase() ?? 'A CLONE'} IS CALLING`;
      col.append(el('div', 'crtd-big crtd-blink', 'INCOMING CALL'));
      col.append(el('div', 'crtd-p', `${caller?.name.toUpperCase() ?? 'A CLONE'} IS CALLING${v.peers.length > 1 ? ` WITH ${v.peers.filter((p) => p !== caller).map((p) => p.name.toUpperCase()).join(', ')}` : ''}.`));
      const row = el('div', 'crtv-row');
      row.append(button('▸ ANSWER', 'answer', () => calls()?.answer()), button('■ DECLINE', 'decline', () => calls()?.decline()));
      col.append(row);
      col.append(el('div', 'crtv-row'));
      (col.lastChild as HTMLElement).append(...cameraButton(webcam));
    } else if (v.phase === 'joining' || v.phase === 'live') {
      tube.line = v.phase === 'joining' ? 'CONNECTING…' : `ON A CALL · ${names}`;
      col.append(el('div', 'crtd-big', v.phase === 'joining' ? 'CONNECTING…' : 'ON A CALL'));
      timerEl = el('div', 'crtd-p', v.phase === 'live' && v.liveAt ? talkTime((Date.now() - v.liveAt) / 1000) : '');
      col.append(timerEl);
      for (const p of v.peers) col.append(el('div', 'crtd-p', `${p.name.toUpperCase()} · ${peerWord(p, v.phase)}`));
      const row = el('div', 'crtv-row');
      row.append(button(callMedia.muted() ? '▸ UNMUTE' : '■ MUTE', 'mute', () => callMedia.setMuted(!callMedia.muted())));
      row.append(...cameraButton(webcam));
      col.append(row);
      const ptt = el('div', 'crtv-row');
      ptt.append(button(callSound.pushToTalk ? '■ PUSH TO TALK: ON' : '▸ PUSH TO TALK: OFF', 'ptt', () => {
        callSound.pushToTalk = !callSound.pushToTalk;
        callSound.talking = false;
        render();
      }, 'crtd-btn crtv-small'));
      if (callSound.pushToTalk) {
        const hold = button('● HOLD TO TALK', 'talk', () => {}, 'crtd-btn crtv-small');
        const show = (t: boolean) => {
          hold.style.background = t ? AMBER.hot : '';
          hold.style.color = t ? AMBER.black : '';
        };
        show(callSound.talking);
        bindHoldToTalk(hold, show);
        ptt.append(hold);
      }
      col.append(ptt);
      if (callMedia.micNote) col.append(el('div', 'crtd-p crtd-dim', `${callMedia.micNote}: YOUR FOX STAYS STILL.`));
      else if (!soundSupported() || callSound.note) col.append(el('div', 'crtd-p crtd-dim', `${callSound.note || 'SOUND IS NOT IN THIS BROWSER'}: YOUR FOX STILL MOVES WITH YOUR VOICE.`));
      else col.append(el('div', 'crtd-p crtd-dim', 'HEADPHONES KEEP THEIR VOICE OUT OF YOUR MICROPHONE.'));
      if (callMedia.note) col.append(el('div', 'crtd-p crtd-dim', callMedia.note));
      col.append(button('■ HANG UP', 'hang', () => calls()?.hangUp()));
    } else {
      tube.line = v.endText;
      col.append(el('div', 'crtd-big', v.endText));
      if (v.liveAt) col.append(el('div', 'crtd-p crtd-dim', `TALKED ${talkTime((v.endedAt - v.liveAt) / 1000)}`));
      const row = el('div', 'crtv-row');
      const back = v.peers.map((p) => p.pub);
      const why = calls()?.whyNot(back) ?? 'NO NODE';
      if (!why && back.length) {
        row.append(button(v.way === 'in' && !v.liveAt ? '▸ CALL BACK' : '▸ CALL AGAIN', 'again', () => {
          calls()?.dismiss();
          const err = calls()?.ring(back, v.room ? { room: v.room } : {});
          if (err) note = err;
          render();
        }));
      }
      row.append(button('OK', 'ok', () => calls()?.dismiss()));
      col.append(row);
    }

    wrap.append(viewFor(v, webcam), col);
    host.append(wrap);
    tube.main = v ? (farFoxes.get(v.peers[0]?.pub ?? '')?.canvas ?? selfFox.canvas) : selfFox.canvas;
    if (focusKey !== null) {
      const again = wrap.querySelector<HTMLButtonElement>(`button[data-k="${CSS.escape(focusKey)}"]:not([disabled])`)
        ?? wrap.querySelector<HTMLButtonElement>('button:not([disabled])');
      again?.focus({ preventScroll: true });
    }
    // Foxes of people no longer on the screen go.
    const keep = new Set(v?.peers.map((p) => p.pub) ?? []);
    for (const [pub, f] of farFoxes) if (!keep.has(pub)) {
      f.dispose();
      farFoxes.delete(pub);
    }
    deps.onPicture();
  }

  const unsubGear = subscribeDeskGear(() => {
    note = '';
    render();
  });
  const unsubCalls = getCalls()?.onChange(() => render()) ?? (() => {});
  const unsubMedia = callMedia.onChange(() => render());
  const unsubContacts = subscribeContacts(() => render());
  render();
  startDrawing();

  return {
    stop() {
      if (!callMedia.cameraOn() && !callMedia.cameraBusy()) return;
      stopCamera();
      render();
    },
    unmount() {
      if (gone) return;
      gone = true;
      windowsUp = Math.max(0, windowsUp - 1);
      tellWindow();
      unsubGear();
      unsubCalls();
      unsubMedia();
      unsubContacts();
      if (drawTimer) clearInterval(drawTimer);
      drawTimer = null;
      // The fox menu is this window's: it goes with it, unsaved.
      closeFoxEditor();
      // A hold to talk ends with the window that had the button.
      callSound.talking = false;
      // The missed calls the window listed count as seen once it goes.
      if (logShown) getCalls()?.markLogSeen();
      stopCamera();
      tube.main = null;
      wrap?.remove();
      wrap = null;
      selfFox.dispose();
      for (const f of farFoxes.values()) f.dispose();
      farFoxes.clear();
    },
  };
}
