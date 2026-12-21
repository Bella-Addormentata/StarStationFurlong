/**
 * ⚙ SETTINGS on the computer desk (Dorkmo 2026-12-20: "perhaps we should put
 * the lock settings into a sub menu of computer settings? can we make a
 * \"settings\" button with a gear, then we can show some icons for other
 * options, starting with the lock menu").
 *
 * The gear on the terminal's bar opens it (crtDeskUI.ts). It shows its
 * options as icons, as a control panel does, and every setting of the desk
 * computer's own lives here (Dorkmo 2026-12-20: "yes lets put all
 * computer's own settings under the settings menu"):
 *  - LOCK, the drawer's lock (deskGearDoc.ts). The drawer starts unlocked;
 *    only the room's owner may lock or unlock it, and anyone else sees which
 *    it is and who can change it.
 *  - DISPLAYS, what the desk's other screens show (Dorkmo 2026-12-21:
 *    "Perhaps we need a new computer settings sub menu for Displays, where
 *    we change which apps or images are on the secondary displays"). Each
 *    secondary display is a section; today that is the second monitor
 *    (crtScreen2.ts), with its apps, the photos on this browser's SpacePhone
 *    film roll (crtScreen2Image.ts), and OFF. It is this player's own choice,
 *    kept in the browser; SHOW on the monitor's chin steps through the same
 *    list.
 * A new option is one entry in SETTINGS_OPTIONS and one page here. The tube
 * in the room shows the page too.
 */

import { AMBER } from './crtDeskScreen';
import type { CrtScreenSurface } from './crtDeskScreen';
import { mayLockDrawers, readDeskPlaces, readDrawerLocked, setDrawerLocked, subscribeDeskGear } from './deskGearDoc';
import {
  SCREEN2_LABEL,
  SCREEN2_MODES,
  screen2ImageId,
  screen2Mode,
  setScreen2Image,
  setScreen2Mode,
  subscribeScreen2Mode,
  type Screen2Mode,
} from './crtScreen2';
import { amberShot, pickShown } from './crtScreen2Image';
import { listShots, onRollChange, shotLabel, type FilmShot } from './filmRoll';
import { PIXEL_ICONS, drawPixelIcon, drawPixelText, type PixelIconId } from './pixelFont';

/** One option on the SETTINGS page. */
export interface SettingsOption {
  id: string;
  icon: PixelIconId;
  label: string;
  blurb: string;
}

/** The options, in order. */
export const SETTINGS_OPTIONS: readonly SettingsOption[] = [
  { id: 'lock', icon: 'drawerLock', label: 'LOCK', blurb: 'Lock the desk’s drawer.' },
  { id: 'displays', icon: 'displays', label: 'DISPLAYS', blurb: 'What the desk’s other screens show.' },
];

/** What each choice for the second monitor puts on it. */
const SCREEN2_SAYS: Record<Screen2Mode, string> = {
  maps: 'THE SOLAR SYSTEM MAP',
  chat: 'THE CONVERSATION LAST OPEN IN CHAT ROOMS',
  call: 'THE FOX ON A CALL, ELSE RECENT CALLS',
  clock: 'A CLOCK AND THE DATE',
  image: 'A PHOTO FROM YOUR SPACEPHONE',
  off: 'NOTHING',
};

/** The second monitor's apps, as DISPLAYS lists them (OFF closes their
 *  row; IMAGE is a row of photos of its own). */
export const DISPLAY_APPS: readonly Screen2Mode[] = SCREEN2_MODES.filter((m) => m !== 'image' && m !== 'off');

/** A photo's thumbnail on the DISPLAYS page. */
const THUMB = { w: 96, h: 72 };

export interface CrtSettingsDeps {
  /** This desk's item id (its drawer's lock, where its second monitor is). */
  itemId: string;
  /** A pixel icon as an image (crtDeskUI.ts keeps them). */
  iconUrl(icon: PixelIconId, color: string): string;
  /** The picture changed: paint the tube again. */
  onPicture(): void;
}

export interface CrtSettingsApp {
  /** Esc: an option's page goes back to the icons (true); otherwise false. */
  escape(): boolean;
  unmount(): void;
}

/** What the lock page says, from the lock and who is looking. */
export function lockPageText(locked: boolean, owner: boolean): { state: string; who: string; button: string | null } {
  return {
    state: locked ? 'THE DRAWER IS LOCKED.' : 'THE DRAWER IS UNLOCKED.',
    who: locked
      ? owner
        ? 'ONLY YOU CAN OPEN IT. EVERYONE CAN STILL MOVE WHAT IS ON THE DESK.'
        : "ONLY THE ROOM'S OWNER CAN OPEN IT. YOU CAN STILL MOVE WHAT IS ON THE DESK."
      : owner
        ? 'ANYONE AT THE DESK CAN TAKE THINGS OUT OF IT AND PUT THEM AWAY.'
        : "ANYONE AT THE DESK CAN USE IT. ONLY THE ROOM'S OWNER CAN LOCK IT.",
    button: owner ? (locked ? '🔓 UNLOCK THE DRAWER' : '🔒 LOCK THE DRAWER') : null,
  };
}

// ── Styles ───────────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-settings-styles';
const CSS = `
.crts { display: flex; flex-direction: column; gap: 16px; height: 100%; min-height: 0; overflow-y: auto; }
.crts-grid { display: flex; flex-wrap: wrap; gap: 18px; }
.crts-opt { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 116px; padding: 12px 6px 10px;
  background: transparent; border: 2px solid ${AMBER.dim}; color: ${AMBER.hot}; font: inherit; cursor: pointer; text-shadow: inherit; }
.crts-opt:hover, .crts-opt:focus-visible { border-color: ${AMBER.hot}; outline: none; }
.crts-opt img { width: 64px; height: 64px; image-rendering: pixelated; }
.crts-head { display: flex; align-items: center; gap: 14px; }
.crts-head img { width: 48px; height: 48px; image-rendering: pixelated; }
.crts .crtd-btn { align-self: flex-start; }
.crts-modes { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-start; }
.crts-modes .crtd-btn.on { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; }
.crts-sec { display: flex; flex-direction: column; gap: 10px; padding: 10px 14px 14px; border: 2px solid ${AMBER.dim}; }
.crts-sec-h { color: ${AMBER.white}; font-size: 24px; }
.crts-group { display: flex; flex-direction: column; gap: 6px; }
.crts-off { margin-left: 14px; }
.crts-label { color: ${AMBER.mid}; font-size: 16px; letter-spacing: 1px; }
.crts-shots { display: flex; flex-wrap: wrap; gap: 10px; }
.crts-shot { display: flex; align-items: center; justify-content: center; width: ${THUMB.w + 8}px; height: ${THUMB.h + 8}px; padding: 0;
  background: ${AMBER.black}; border: 2px solid ${AMBER.dim}; cursor: pointer; }
.crts-shot canvas { image-rendering: pixelated; }
.crts-shot:hover, .crts-shot:focus-visible { border-color: ${AMBER.hot}; outline: none; }
.crts-shot.on { border-color: ${AMBER.white}; box-shadow: 0 0 0 2px ${AMBER.hot}; }
.crts-shot i { color: ${AMBER.mid}; font-style: normal; font-size: 14px; }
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

// ── The tube ─────────────────────────────────────────────────────────────────

/** Which page the tube shows: the icons, or an option's page. */
const shown: { page: string | null; itemId: string } = { page: null, itemId: '' };

/** SETTINGS on the desk's tube in the room. */
export function paintSettingsOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const x = rect.x + 5;
  let y = rect.y + 4;
  if (shown.page === 'lock') {
    const locked = readDrawerLocked(shown.itemId);
    drawPixelIcon(ctx, PIXEL_ICONS.drawerLock, x, y, AMBER.hot, 2);
    drawPixelText(ctx, 'LOCK', x + 40, y + 4, AMBER.white);
    drawPixelText(ctx, locked ? 'DRAWER LOCKED' : 'DRAWER UNLOCKED', x + 40, y + 18, locked ? AMBER.white : AMBER.hot);
    return;
  }
  if (shown.page === 'displays') {
    drawPixelIcon(ctx, PIXEL_ICONS.displays, x, y, AMBER.hot, 2);
    drawPixelText(ctx, 'DISPLAYS', x + 40, y + 4, AMBER.white);
    drawPixelText(ctx, `SCREEN 2: ${SCREEN2_LABEL[screen2Mode()]}`, x + 40, y + 18, AMBER.hot);
    return;
  }
  SETTINGS_OPTIONS.forEach((o, i) => {
    const ox = x + i * 56;
    drawPixelIcon(ctx, PIXEL_ICONS[o.icon], ox + 4, y, AMBER.hot, 2);
    drawPixelText(ctx, o.label, ox + 4, y + 36, AMBER.white);
  });
  y += 52;
  drawPixelText(ctx, 'PICK AN OPTION', x, y, AMBER.mid);
}

// ── The window ───────────────────────────────────────────────────────────────

export function mountCrtSettings(host: HTMLElement, deps: CrtSettingsDeps): CrtSettingsApp {
  ensureStyles();
  host.classList.remove('slot');
  shown.page = null;
  shown.itemId = deps.itemId;
  const wrap = el('div', 'crts');
  host.append(wrap);
  let ownerTimer: ReturnType<typeof setInterval> | null = null;
  let lastOwner: boolean | null = null;

  const showIcons = () => {
    shown.page = null;
    if (ownerTimer) clearInterval(ownerTimer);
    ownerTimer = null;
    wrap.replaceChildren();
    wrap.append(el('div', 'crtd-big', 'SETTINGS'), el('div', 'crtd-p', 'This desk computer’s options. Pick one.'));
    const grid = el('div', 'crts-grid');
    for (const o of SETTINGS_OPTIONS) {
      const b = el('button', 'crts-opt');
      b.type = 'button';
      b.dataset.k = o.id;
      b.title = o.blurb;
      const img = el('img');
      img.alt = '';
      img.src = deps.iconUrl(o.icon, AMBER.hot);
      b.append(img, el('span', '', o.label));
      b.addEventListener('click', () => (o.id === 'lock' ? showLock() : showDisplays()));
      grid.append(b);
    }
    wrap.append(grid);
    deps.onPicture();
    grid.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  };

  const drawLock = () => {
    const owner = mayLockDrawers().ok;
    lastOwner = owner;
    const t = lockPageText(readDrawerLocked(deps.itemId), owner);
    const hadFocus = wrap.contains(document.activeElement);
    wrap.replaceChildren();
    const head = el('div', 'crts-head');
    const img = el('img');
    img.alt = '';
    img.src = deps.iconUrl('drawerLock', AMBER.hot);
    head.append(img, el('div', 'crtd-big', 'LOCK'));
    wrap.append(head, el('div', 'crtd-p', t.state), el('div', 'crtd-p crtd-dim', t.who));
    if (t.button) {
      const b = el('button', 'crtd-btn', t.button);
      b.type = 'button';
      b.dataset.k = 'lock';
      b.addEventListener('click', () => {
        const why = setDrawerLocked(deps.itemId, !readDrawerLocked(deps.itemId));
        // A refusal (the room changed hands a moment ago) shows as the page again.
        if (why) lastOwner = null;
        drawLock();
        wrap.querySelector<HTMLElement>('[data-k="lock"]')?.focus({ preventScroll: true });
      });
      wrap.append(b);
    }
    const back = el('button', 'crtd-btn', '◂ SETTINGS');
    back.type = 'button';
    back.dataset.k = 'back';
    back.addEventListener('click', () => showIcons());
    wrap.append(back);
    deps.onPicture();
    if (hadFocus && !wrap.contains(document.activeElement)) back.focus({ preventScroll: true });
  };

  const showLock = () => {
    shown.page = 'lock';
    drawLock();
    wrap.querySelector<HTMLElement>('[data-k="lock"], [data-k="back"]')?.focus({ preventScroll: true });
    // The room can change hands while the page is up: its button follows.
    if (ownerTimer) clearInterval(ownerTimer);
    ownerTimer = setInterval(() => {
      if (mayLockDrawers().ok !== lastOwner) drawLock();
    }, 1000);
  };

  // The film roll's photos for IMAGES, newest first (null until read), and
  // each one's amber thumbnail: drawn once, kept while the page is mounted.
  let shots: FilmShot[] | null = null;
  const thumbs = new Map<string, HTMLCanvasElement | 'pending' | 'bad'>();
  let rollGen = 0;
  let mounted = true;

  /** A thumbnail's button shows its picture, or a mark while it develops. */
  const fillThumb = (b: HTMLElement, id: string) => {
    const t = thumbs.get(id);
    b.replaceChildren(t instanceof HTMLCanvasElement ? t : el('i', '', t === 'bad' ? '?' : '…'));
  };

  const readRoll = async () => {
    const mine = ++rollGen;
    const list = await listShots();
    if (!mounted || mine !== rollGen) return;
    shots = list;
    for (const id of [...thumbs.keys()]) if (!list.some((s) => s.id === id)) thumbs.delete(id);
    if (shown.page === 'displays') drawDisplays();
    for (const shot of list) {
      if (thumbs.has(shot.id)) continue;
      thumbs.set(shot.id, 'pending');
      let t: HTMLCanvasElement | 'bad' = 'bad';
      try {
        t = (await amberShot(shot, THUMB))?.picture ?? 'bad';
      } catch {
        t = 'bad';
      }
      if (!mounted) return;
      if (thumbs.get(shot.id) !== 'pending') continue;
      thumbs.set(shot.id, t);
      const b = [...wrap.querySelectorAll<HTMLElement>('.crts-shot')].find((e) => e.dataset.shot === shot.id);
      if (b) fillThumb(b, shot.id);
    }
  };

  /** A button on the DISPLAYS page; `f` names it, to keep focus on it when
   *  the page is drawn again. */
  const button = (cls: string, text: string, f: string, onClick: () => void) => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.dataset.f = f;
    b.addEventListener('click', onClick);
    return b;
  };

  /** DISPLAYS: each of the desk's other screens, with what it can show and
   *  what it shows now marked. Today the second monitor is the one. */
  const drawDisplays = () => {
    const hadFocus = wrap.contains(document.activeElement);
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.f;
    const scrolled = wrap.scrollTop;
    wrap.replaceChildren();
    const head = el('div', 'crts-head');
    const img = el('img');
    img.alt = '';
    img.src = deps.iconUrl('displays', AMBER.hot);
    head.append(img, el('div', 'crtd-big', 'DISPLAYS'));
    wrap.append(head);

    // One section a display. Its first line names it and what it shows now
    // (for a screen reader too: the marked button says it to the eye).
    const mode = screen2Mode();
    const sec = el('div', 'crts-sec');
    sec.dataset.display = 'screen2';
    const onDesk = readDeskPlaces(deps.itemId).monitor2.at === 'desk';
    const name = el('div', 'crts-sec-h', 'SECOND MONITOR');
    name.title = `It shows ${SCREEN2_SAYS[mode].toLowerCase()}.`;
    name.setAttribute('aria-label', `Second monitor: it shows ${SCREEN2_SAYS[mode].toLowerCase()}.`);
    sec.append(
      name,
      el('div', 'crtd-p crtd-dim', onDesk
        ? 'YOUR CHOICE, ON THIS COMPUTER ONLY. SHOW ON THE MONITOR’S CHIN STEPS THROUGH THESE TOO.'
        : 'IT IS IN THE DRAWER: DESK ▾ PUTS IT ON THE DESK. YOUR CHOICE IS KEPT FOR WHEN IT IS.'),
    );

    const appsGroup = el('div', 'crts-group');
    const apps = el('div', 'crts-modes');
    for (const m of DISPLAY_APPS) {
      const on = m === mode;
      apps.append(button(`crtd-btn${on ? ' on' : ''}`, `${on ? '● ' : '○ '}${SCREEN2_LABEL[m]}`, `mode:${m}`, () => setScreen2Mode(m)));
    }
    const off = mode === 'off';
    apps.append(button(`crtd-btn crts-off${off ? ' on' : ''}`, `${off ? '● ' : '○ '}${SCREEN2_LABEL.off}`, 'mode:off', () => setScreen2Mode('off')));
    appsGroup.append(el('div', 'crts-label', 'APPS'), apps);
    sec.append(appsGroup);

    const imagesGroup = el('div', 'crts-group');
    imagesGroup.append(el('div', 'crts-label', 'IMAGES · FROM YOUR SPACEPHONE’S PHOTOS'));
    sec.append(imagesGroup);
    if (shots === null) {
      imagesGroup.append(el('div', 'crtd-p crtd-dim', 'READING THE FILM ROLL…'));
    } else if (shots.length === 0) {
      imagesGroup.append(el('div', 'crtd-p crtd-dim', 'NO PHOTOS YET. TAKE ONE WITH YOUR SPACEPHONE’S CAMERA AND IT SHOWS UP HERE.'));
    } else {
      const showing = mode === 'image' ? pickShown(shots, screen2ImageId())?.id : undefined;
      const row = el('div', 'crts-shots');
      for (const shot of shots) {
        const on = shot.id === showing;
        const b = button(`crts-shot${on ? ' on' : ''}`, '', `shot:${shot.id}`, () => setScreen2Image(shot.id));
        b.dataset.shot = shot.id;
        const label = shot.caption ? `${shotLabel(shot)} · ${shot.caption}` : shotLabel(shot);
        b.title = label;
        b.setAttribute('aria-label', `${on ? 'Showing' : 'Show'} the photo ${label}`);
        b.setAttribute('aria-pressed', String(on));
        fillThumb(b, shot.id);
        row.append(b);
      }
      imagesGroup.append(row);
    }
    wrap.append(sec);

    const back = button('crtd-btn', '◂ SETTINGS', 'back', () => showIcons());
    back.dataset.k = 'back';
    wrap.append(back);
    wrap.scrollTop = scrolled;
    deps.onPicture();
    if (hadFocus) {
      const again = [...wrap.querySelectorAll<HTMLElement>('[data-f]')].find((e) => e.dataset.f === focused);
      (again ?? back).focus({ preventScroll: true });
    }
  };

  const showDisplays = () => {
    shown.page = 'displays';
    if (ownerTimer) clearInterval(ownerTimer);
    ownerTimer = null;
    drawDisplays();
    wrap.querySelector<HTMLElement>('.crts-sec .on, .crts-sec button')?.focus({ preventScroll: true });
    void readRoll();
  };

  const unsub = subscribeDeskGear(() => {
    if (shown.page === 'lock') drawLock();
    else if (shown.page === 'displays') drawDisplays();
  });
  const unsubScreen2 = subscribeScreen2Mode(() => {
    if (shown.page === 'displays') drawDisplays();
  });
  const unsubRoll = onRollChange(() => {
    if (shown.page === 'displays') void readRoll();
  });

  showIcons();

  return {
    escape() {
      if (shown.page === null) return false;
      showIcons();
      return true;
    },
    unmount() {
      mounted = false;
      rollGen++;
      unsub();
      unsubScreen2();
      unsubRoll();
      if (ownerTimer) clearInterval(ownerTimer);
      ownerTimer = null;
      shown.page = null;
      wrap.remove();
    },
  };
}
