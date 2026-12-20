/**
 * ⚙ SETTINGS on the computer desk (Dorkmo 2026-12-20: "perhaps we should put
 * the lock settings into a sub menu of computer settings? can we make a
 * \"settings\" button with a gear, then we can show some icons for other
 * options, starting with the lock menu").
 *
 * The gear on the terminal's bar opens it (crtDeskUI.ts). It shows its
 * options as icons, as a control panel does: LOCK first, the drawer's lock
 * (deskGearDoc.ts). The drawer starts unlocked; only the room's owner may
 * lock or unlock it, and anyone else sees which it is and who can change it.
 * A new option is one entry in SETTINGS_OPTIONS and one page here. The tube
 * in the room shows the page too.
 */

import { AMBER } from './crtDeskScreen';
import type { CrtScreenSurface } from './crtDeskScreen';
import { mayLockDrawers, readDrawerLocked, setDrawerLocked, subscribeDeskGear } from './deskGearDoc';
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
];

export interface CrtSettingsDeps {
  /** This desk's item id (its drawer's lock). */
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
  SETTINGS_OPTIONS.forEach((o, i) => {
    const ox = x + i * 44;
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
      b.addEventListener('click', () => showLock());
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

  const unsub = subscribeDeskGear(() => {
    if (shown.page === 'lock') drawLock();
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
      if (ownerTimer) clearInterval(ownerTimer);
      ownerTimer = null;
      shown.page = null;
      wrap.remove();
    },
  };
}
