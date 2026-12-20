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
 *  - SCREEN 2, what the second monitor shows (crtScreen2.ts), this player's
 *    own choice kept in the browser; SHOW on the monitor's chin steps through
 *    the same list.
 * A new option is one entry in SETTINGS_OPTIONS and one page here. The tube
 * in the room shows the page too.
 */

import { AMBER } from './crtDeskScreen';
import type { CrtScreenSurface } from './crtDeskScreen';
import { mayLockDrawers, readDeskPlaces, readDrawerLocked, setDrawerLocked, subscribeDeskGear } from './deskGearDoc';
import { SCREEN2_LABEL, SCREEN2_MODES, screen2Mode, setScreen2Mode, subscribeScreen2Mode } from './crtScreen2';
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
  { id: 'screen2', icon: 'screen2', label: 'SCREEN 2', blurb: 'What the second monitor shows.' },
];

/** What each choice for the second monitor puts on it. */
const SCREEN2_SAYS: Record<(typeof SCREEN2_MODES)[number], string> = {
  maps: 'THE SOLAR SYSTEM MAP',
  chat: 'THE CONVERSATION LAST OPEN IN CHAT ROOMS',
  call: 'THE FOX ON A CALL, ELSE RECENT CALLS',
  clock: 'A CLOCK AND THE DATE',
  off: 'NOTHING',
};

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
  if (shown.page === 'screen2') {
    drawPixelIcon(ctx, PIXEL_ICONS.screen2, x, y, AMBER.hot, 2);
    drawPixelText(ctx, 'SCREEN 2', x + 40, y + 4, AMBER.white);
    drawPixelText(ctx, `SHOWS ${SCREEN2_LABEL[screen2Mode()]}`, x + 40, y + 18, AMBER.hot);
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
      b.addEventListener('click', () => (o.id === 'lock' ? showLock() : showScreen2()));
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

  /** SCREEN 2: each thing the second monitor can show, this one marked. */
  const drawScreen2 = () => {
    const hadFocus = wrap.contains(document.activeElement);
    const focusedMode = (document.activeElement as HTMLElement | null)?.dataset?.mode;
    wrap.replaceChildren();
    const head = el('div', 'crts-head');
    const img = el('img');
    img.alt = '';
    img.src = deps.iconUrl('screen2', AMBER.hot);
    head.append(img, el('div', 'crtd-big', 'SCREEN 2'));
    const onDesk = readDeskPlaces(deps.itemId).monitor2.at === 'desk';
    wrap.append(
      head,
      el('div', 'crtd-p', `THE SECOND MONITOR SHOWS ${SCREEN2_SAYS[screen2Mode()]}.`),
      el('div', 'crtd-p crtd-dim', onDesk
        ? 'YOUR CHOICE, ON THIS COMPUTER. SHOW ON THE MONITOR’S CHIN STEPS THROUGH THESE TOO.'
        : 'IT IS IN THE DRAWER: DESK ▾ PUTS IT ON THE DESK. YOUR CHOICE IS KEPT FOR WHEN IT IS.'),
    );
    const modes = el('div', 'crts-modes');
    for (const m of SCREEN2_MODES) {
      const on = m === screen2Mode();
      const b = el('button', `crtd-btn${on ? ' on' : ''}`, `${on ? '● ' : '○ '}${SCREEN2_LABEL[m]}`);
      b.type = 'button';
      b.dataset.mode = m;
      b.addEventListener('click', () => setScreen2Mode(m));
      modes.append(b);
    }
    wrap.append(modes);
    const back = el('button', 'crtd-btn', '◂ SETTINGS');
    back.type = 'button';
    back.dataset.k = 'back';
    back.addEventListener('click', () => showIcons());
    wrap.append(back);
    deps.onPicture();
    if (hadFocus) (wrap.querySelector<HTMLElement>(`[data-mode="${focusedMode}"]`) ?? back).focus({ preventScroll: true });
  };

  const showScreen2 = () => {
    shown.page = 'screen2';
    if (ownerTimer) clearInterval(ownerTimer);
    ownerTimer = null;
    drawScreen2();
    wrap.querySelector<HTMLElement>('.crts-modes .on')?.focus({ preventScroll: true });
  };

  const unsub = subscribeDeskGear(() => {
    if (shown.page === 'lock') drawLock();
    else if (shown.page === 'screen2') drawScreen2();
  });
  const unsubScreen2 = subscribeScreen2Mode(() => {
    if (shown.page === 'screen2') drawScreen2();
  });

  showIcons();

  return {
    escape() {
      if (shown.page === null) return false;
      showIcons();
      return true;
    },
    unmount() {
      unsub();
      unsubScreen2();
      if (ownerTimer) clearInterval(ownerTimer);
      ownerTimer = null;
      shown.page = null;
      wrap.remove();
    },
  };
}
