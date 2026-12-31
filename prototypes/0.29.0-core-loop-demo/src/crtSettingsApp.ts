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
 *    we change which apps or images are on the secondary displays"). The
 *    secondary displays are the desk's four small monitors, MONITOR 2 to 5
 *    (deskItems.ts SMALL_MONITORS; Dorkmo 2026-12-21: "Perhaps we could allow
 *    for monitors to be stacked. then maybe we can have some flight systems
 *    focused displays available in the settings. like fuel levels and
 *    trajectory info etc."). A tab a monitor says where it is and what it
 *    shows; the picked one lists its apps, the flight displays FUEL,
 *    TRAJECTORY and RADAR (crtFlightDisplays.ts), the photos on this
 *    browser's SpacePhone film roll (crtScreen2Image.ts), and OFF. It is this
 *    player's own choice, kept in the browser; SHOW on a monitor's chin steps
 *    through the same list.
 *  - PROGRAMS, which programs are on this computer (Dorkmo 2026-12-31: an
 *    "add and remove programs" style menu "to change when programs are
 *    installed and show up on the side bar? That way a computer can be
 *    focused on what it is normally used for"). One line a program, ADD or
 *    REMOVE beside it. It is the computer's own, the same for everybody
 *    (deskGearDoc.ts), so only the room's owner changes it, as with the lock;
 *    anyone else sees what is on it. Removing one only takes it off the side
 *    bar: what a player made or set in it is kept where it always was. The
 *    small monitors go by DISPLAYS alone.
 * A new option is one entry in SETTINGS_OPTIONS and one page here. The tube
 * in the room shows the page too.
 */

import { AMBER } from './crtDeskScreen';
import type { CrtScreenSurface } from './crtDeskScreen';
import { CRT_DESK_APPS, deskPrograms } from './crtDeskBuild';
import {
  mayChangePrograms, mayLockDrawers, readDeskPlaces, readDrawerLocked, setDrawerLocked, setProgramInstalled, subscribeDeskGear,
} from './deskGearDoc';
import {
  DISPLAYS,
  DISPLAY_NUMBER,
  SCREEN2_LABEL,
  SCREEN2_MODES,
  displayImageId,
  displayMode,
  setDisplayImage,
  setDisplayMode,
  subscribeDisplays,
  type Display,
  type Screen2Mode,
} from './crtScreen2';
import { stackedOn, type DeskPlaces } from './deskItems';
import { amberShot, pickShown } from './crtScreen2Image';
import { BRIGHTNESS_MAX, brightnessLevel, brightnessPercent, crtScreenKey, stepBrightness, subscribeBrightness } from './crtBrightness';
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
  { id: 'programs', icon: 'programs', label: 'PROGRAMS', blurb: 'Add and remove this computer’s programs.' },
];

/** What each choice for a small monitor puts on it. */
const SCREEN2_SAYS: Record<Screen2Mode, string> = {
  maps: 'THE SOLAR SYSTEM MAP',
  chat: 'THE CONVERSATION LAST OPEN IN CHAT ROOMS',
  call: 'THE FOX ON A CALL, ELSE RECENT CALLS',
  market: 'WHAT IS NEW ON THE MARKET, BY YOUR FILTERS THERE',
  clock: 'A CLOCK AND THE DATE',
  fuel: 'THE CRAFT’S FUEL TANKS',
  trajectory: 'THE CRAFT’S ORBIT AND COURSE',
  radar: 'THE TRAFFIC ROUND THE CRAFT',
  image: 'A PHOTO FROM YOUR SPACEPHONE',
  off: 'NOTHING',
};

/** The flight displays (crtFlightDisplays.ts), a row of their own. */
export const DISPLAY_FLIGHT: readonly Screen2Mode[] = ['fuel', 'trajectory', 'radar'];

/** The desk's apps, as DISPLAYS lists them (OFF closes their row; the
 *  flight displays and IMAGE are rows of their own). */
export const DISPLAY_APPS: readonly Screen2Mode[] = SCREEN2_MODES.filter(
  (m) => m !== 'image' && m !== 'off' && !DISPLAY_FLIGHT.includes(m),
);

/** Where a small monitor is, as its tab on DISPLAYS says it. */
export function displayWhere(places: DeskPlaces, d: Display): string {
  const p = places[d];
  if (p.at === 'on') return `ON MONITOR ${DISPLAY_NUMBER[p.on]}`;
  if (p.at === 'drawer') return 'IN THE DRAWER';
  const top = stackedOn(places, d);
  return top ? `ON THE DESK, MONITOR ${DISPLAY_NUMBER[top]} ON IT` : 'ON THE DESK';
}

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

/** What the PROGRAMS page says over its list, from who is looking, and
 *  under it, from how many programs are on the computer. */
export function programsPageText(owner: boolean, count: number): { over: string; under: string | null } {
  if (!owner) return { over: "ONLY THE ROOM'S OWNER CAN ADD AND REMOVE PROGRAMS.", under: null };
  const starts = count === 0 ? 'WITH NONE, IT STARTS WITH SETTINGS.' : 'IT STARTS WITH THE FIRST ONE ON THE SIDE BAR.';
  return {
    over: 'WHAT IS ON THE SIDE BAR, FOR EVERYBODY WHO USES THIS COMPUTER.',
    under: `${starts} REMOVING A PROGRAM DELETES NOTHING THAT WAS MADE WITH IT.`,
  };
}

/** What a program's line says under its name. */
export function programLineText(app: { id: string; blurb: string }, installed: boolean): string {
  if (installed) return app.blurb;
  return app.id === 'phone' ? 'Removed. It still comes up while a phone is in the dock.' : 'Removed.';
}

// ── Styles ───────────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-settings-styles';
const CSS = `
.crts { display: flex; flex-direction: column; gap: 16px; height: 100%; min-height: 0; overflow-y: auto; container: crts / inline-size; }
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
.crts-modes .crtd-btn[aria-disabled="true"] { opacity: 0.45; }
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
.crts-tabs { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
.crts-tab { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 6px 10px 8px;
  background: transparent; border: 2px solid ${AMBER.dim}; color: ${AMBER.hot}; font: inherit; cursor: pointer; text-shadow: inherit; text-align: left; }
.crts-tab b { color: ${AMBER.white}; font-weight: normal; }
.crts-tab i { color: ${AMBER.mid}; font-style: normal; font-size: 14px; }
.crts-tab.away span { color: ${AMBER.mid}; }
.crts-tab:hover, .crts-tab:focus-visible { border-color: ${AMBER.hot}; outline: none; }
.crts-tab.on { border-color: ${AMBER.white}; box-shadow: 0 0 0 2px ${AMBER.hot}; }
.crts-progs { display: flex; flex-direction: column; border: 2px solid ${AMBER.dim}; }
.crts-prog { display: flex; align-items: center; gap: 14px; padding: 8px 12px; }
.crts-prog + .crts-prog { border-top: 2px solid ${AMBER.dim}; }
.crts-prog img { width: 32px; height: 32px; flex: none; image-rendering: pixelated; }
.crts-prog > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.crts-prog b { color: ${AMBER.white}; font-weight: normal; }
.crts-prog i { color: ${AMBER.mid}; font-style: normal; font-size: 16px; line-height: 1.2; }
.crts-prog.off b { color: ${AMBER.mid}; }
.crts-prog .crtd-btn { flex: none; align-self: center; width: 112px; padding: 6px 0; }
/* On the monitor's glass in the room the page is small: every option's icon
   and name in one row, and the PROGRAMS list with names alone. */
@container crts (max-width: 480px) {
  .crts .crtd-big { font-size: 30px; }
  .crts-grid { gap: 8px; }
  .crts-opt { width: 100px; padding: 8px 0; }
  .crts-opt img { width: 48px; height: 48px; }
  .crts-wide { display: none; }
  .crts-prog { gap: 10px; padding: 6px 8px; }
  .crts-prog:not(.off) i { display: none; }
  .crts-says { font-size: 16px; line-height: 1.3; }
}
/* The keyboard's place, apart from the picked monitor's mark. */
.crts-tab:focus-visible { outline: 2px dashed ${AMBER.white}; outline-offset: 4px; }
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
    const places = readDeskPlaces(shown.itemId);
    DISPLAYS.forEach((d, i) => {
      const inDrawer = places[d].at === 'drawer';
      const line = `SCREEN ${DISPLAY_NUMBER[d]}: ${SCREEN2_LABEL[displayMode(d)]}${inDrawer ? ' (DRAWER)' : ''}`;
      drawPixelText(ctx, line, x + 40, y + 18 + i * 10, inDrawer ? AMBER.mid : AMBER.hot);
    });
    return;
  }
  if (shown.page === 'programs') {
    const on = deskPrograms(shown.itemId);
    drawPixelIcon(ctx, PIXEL_ICONS.programs, x, y, AMBER.hot, 2);
    drawPixelText(ctx, 'PROGRAMS', x + 40, y + 4, AMBER.white);
    // Two columns, in the side bar's order.
    CRT_DESK_APPS.forEach((a, i) => {
      const is = on.includes(a.id);
      drawPixelText(ctx, `${is ? '■' : '□'} ${a.label}`, x + 40 + (i % 2) * 72, y + 18 + Math.floor(i / 2) * 11, is ? AMBER.hot : AMBER.mid);
    });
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
      b.addEventListener('click', () => (o.id === 'lock' ? showLock() : o.id === 'programs' ? showPrograms() : showDisplays()));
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
    watchOwner(drawLock);
  };

  /** The room can change hands while a page is up: its buttons follow. */
  const watchOwner = (draw: () => void) => {
    if (ownerTimer) clearInterval(ownerTimer);
    ownerTimer = setInterval(() => {
      if (mayLockDrawers().ok !== lastOwner) draw();
    }, 1000);
  };

  /** PROGRAMS: a line for each program there is, in the side bar's order,
   *  with ADD or REMOVE for the room's owner. */
  const drawPrograms = () => {
    const owner = mayChangePrograms().ok;
    lastOwner = owner;
    const hadFocus = wrap.contains(document.activeElement);
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.f;
    const scrolled = wrap.scrollTop;
    const on = deskPrograms(deps.itemId);
    wrap.replaceChildren();
    const head = el('div', 'crts-head');
    const img = el('img');
    img.alt = '';
    img.src = deps.iconUrl('programs', AMBER.hot);
    const name = el('div', 'crtd-big');
    name.append(el('span', 'crts-wide', 'ADD AND REMOVE '), 'PROGRAMS');
    head.append(img, name);
    const list = el('div', 'crts-progs');
    for (const a of CRT_DESK_APPS) {
      const is = on.includes(a.id);
      const line = el('div', `crts-prog${is ? '' : ' off'}`);
      line.dataset.program = a.id;
      const icon = el('img');
      icon.alt = '';
      icon.src = deps.iconUrl(a.icon, is ? AMBER.hot : AMBER.dim);
      const words = el('div');
      words.append(el('b', '', a.title), el('i', '', programLineText(a, is)));
      line.append(icon, words);
      if (owner) {
        // What the button showed is what it does, also when another of the
        // owner's games changed the list in between.
        const b = button('crtd-btn', is ? 'REMOVE' : 'ADD', `program:${a.id}`, () => {
          const why = setProgramInstalled(deps.itemId, a.id, !is);
          // A refusal (the room changed hands a moment ago) shows as the page again.
          if (why) drawPrograms();
        });
        b.setAttribute('aria-label', `${is ? 'Remove' : 'Add'} ${a.title}`);
        line.append(b);
      }
      list.append(line);
    }
    const back = button('crtd-btn', '◂ SETTINGS', 'back', () => showIcons());
    back.dataset.k = 'back';
    const says = programsPageText(owner, on.length);
    wrap.append(head, el('div', 'crtd-p crtd-dim crts-says', says.over), list);
    if (says.under) wrap.append(el('div', 'crtd-p crtd-dim crts-says', says.under));
    wrap.append(back);
    wrap.scrollTop = scrolled;
    deps.onPicture();
    if (hadFocus) {
      const again = [...wrap.querySelectorAll<HTMLElement>('[data-f]')].find((e) => e.dataset.f === focused);
      (again ?? back).focus({ preventScroll: true });
    }
  };

  const showPrograms = () => {
    shown.page = 'programs';
    drawPrograms();
    wrap.scrollTop = 0;
    wrap.querySelector<HTMLElement>('[data-f]')?.focus({ preventScroll: true });
    watchOwner(drawPrograms);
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

  /** The small monitor DISPLAYS has open (its tab is marked). */
  let picked: Display = 'monitor2';

  /** A row of choices on the picked monitor's section. */
  const modeRow = (label: string, modes: readonly Screen2Mode[], mode: Screen2Mode, withOff: boolean) => {
    const group = el('div', 'crts-group');
    const row = el('div', 'crts-modes');
    for (const m of modes) {
      const on = m === mode;
      row.append(button(`crtd-btn${on ? ' on' : ''}`, `${on ? '● ' : '○ '}${SCREEN2_LABEL[m]}`, `mode:${m}`, () => setDisplayMode(picked, m)));
    }
    if (withOff) {
      const off = mode === 'off';
      row.append(button(`crtd-btn crts-off${off ? ' on' : ''}`, `${off ? '● ' : '○ '}${SCREEN2_LABEL.off}`, 'mode:off', () => setDisplayMode(picked, 'off')));
    }
    group.append(el('div', 'crts-label', label), row);
    return group;
  };

  /** The picked monitor's brightness, as its knobs turn it: here too, for
   *  the keys and for a window too narrow to show the small monitors. */
  const brightnessRow = () => {
    const key = crtScreenKey(deps.itemId, picked);
    const level = brightnessLevel(key);
    const pct = brightnessPercent(level);
    const group = el('div', 'crts-group');
    const row = el('div', 'crts-modes');
    const n = DISPLAY_NUMBER[picked];
    const down = button('crtd-btn', '▾ DIMMER', 'bright:-1', () => stepBrightness(key, -1));
    down.setAttribute('aria-label', `Dimmer: monitor ${n}, now ${pct}%`);
    if (level <= 0) down.setAttribute('aria-disabled', 'true');
    const up = button('crtd-btn', '▴ BRIGHTER', 'bright:1', () => stepBrightness(key, 1));
    up.setAttribute('aria-label', `Brighter: monitor ${n}, now ${pct}%`);
    if (level >= BRIGHTNESS_MAX) up.setAttribute('aria-disabled', 'true');
    row.append(down, up);
    group.append(el('div', 'crts-label', `BRIGHTNESS · ${pct}% · THE KNOBS ON ITS CHIN TURN IT TOO`), row);
    return group;
  };

  /** DISPLAYS: a tab for each of the desk's small monitors, saying where it
   *  is and what it shows; under them, the picked one's choices, with what it
   *  shows now marked. */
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

    const places = readDeskPlaces(deps.itemId);
    // Plain buttons that pick a monitor (aria-pressed), walked by the
    // terminal's own arrows like every other button on the page.
    const tabs = el('div', 'crts-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Which monitor');
    for (const d of DISPLAYS) {
      const on = d === picked;
      const m = displayMode(d);
      const where = displayWhere(places, d);
      const t = button(`crts-tab${on ? ' on' : ''}${places[d].at === 'drawer' ? ' away' : ''}`, '', `tab:${d}`, () => {
        picked = d;
        drawDisplays();
      });
      t.setAttribute('aria-pressed', String(on));
      t.setAttribute('aria-label', `Monitor ${DISPLAY_NUMBER[d]}, ${where.toLowerCase()}: it shows ${SCREEN2_SAYS[m].toLowerCase()}.`);
      t.append(el('b', '', `MONITOR ${DISPLAY_NUMBER[d]}`), el('span', '', SCREEN2_LABEL[m]), el('i', '', where));
      tabs.append(t);
    }
    wrap.append(tabs);

    // The picked monitor's section. Its first line names it and what it
    // shows now (for a screen reader too: the marked button says it to the eye).
    const mode = displayMode(picked);
    const sec = el('div', 'crts-sec');
    sec.dataset.display = picked;
    const name = el('div', 'crts-sec-h', `MONITOR ${DISPLAY_NUMBER[picked]}`);
    name.title = `It shows ${SCREEN2_SAYS[mode].toLowerCase()}.`;
    name.setAttribute('aria-label', `Monitor ${DISPLAY_NUMBER[picked]}: it shows ${SCREEN2_SAYS[mode].toLowerCase()}.`);
    sec.append(
      name,
      el('div', 'crtd-p crtd-dim', places[picked].at === 'drawer'
        ? 'IT IS IN THE DRAWER: DESK ▾ PUTS IT ON THE DESK, OR ON ANOTHER SMALL MONITOR. YOUR CHOICE IS KEPT FOR WHEN IT IS.'
        : 'YOUR CHOICE, ON THIS COMPUTER ONLY. SHOW ON THE MONITOR’S CHIN STEPS THROUGH THESE TOO.'),
    );
    sec.append(brightnessRow());
    sec.append(modeRow('APPS', DISPLAY_APPS, mode, true));
    sec.append(modeRow('FLIGHT · THE CRAFT THIS ROOM IS PART OF', DISPLAY_FLIGHT, mode, false));

    const imagesGroup = el('div', 'crts-group');
    imagesGroup.append(el('div', 'crts-label', 'IMAGES · FROM YOUR SPACEPHONE’S PHOTOS'));
    sec.append(imagesGroup);
    if (shots === null) {
      imagesGroup.append(el('div', 'crtd-p crtd-dim', 'READING THE FILM ROLL…'));
    } else if (shots.length === 0) {
      imagesGroup.append(el('div', 'crtd-p crtd-dim', 'NO PHOTOS YET. TAKE ONE WITH YOUR SPACEPHONE’S CAMERA AND IT SHOWS UP HERE.'));
    } else {
      const showing = mode === 'image' ? pickShown(shots, displayImageId(picked))?.id : undefined;
      const row = el('div', 'crts-shots');
      for (const shot of shots) {
        const on = shot.id === showing;
        const b = button(`crts-shot${on ? ' on' : ''}`, '', `shot:${shot.id}`, () => setDisplayImage(picked, shot.id));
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
    wrap.querySelector<HTMLElement>('.crts-tab.on')?.focus({ preventScroll: true });
    void readRoll();
  };

  const unsub = subscribeDeskGear(() => {
    if (shown.page === 'lock') drawLock();
    else if (shown.page === 'displays') drawDisplays();
    else if (shown.page === 'programs') drawPrograms();
  });
  const unsubScreen2 = subscribeDisplays(() => {
    if (shown.page === 'displays') drawDisplays();
  });
  const unsubRoll = onRollChange(() => {
    if (shown.page === 'displays') void readRoll();
  });
  const unsubBright = subscribeBrightness(() => {
    if (shown.page === 'displays') drawDisplays();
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
      unsubBright();
      if (ownerTimer) clearInterval(ownerTimer);
      ownerTimer = null;
      shown.page = null;
      wrap.remove();
    },
  };
}
