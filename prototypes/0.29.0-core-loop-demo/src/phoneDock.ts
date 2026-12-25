/**
 * 📱🖥 The SpacePhone in a desk's dock (Dorkmo 2026-12-19: "a phone dock to
 * access phone info on the large screen").
 *
 * Docking does not copy the phone: the phone itself (#spacephone-container,
 * every app, every live updater, the chat field) moves onto the CRT. A
 * `docked` class pins it over the slot the desk's PHONE LINK window leaves
 * for it, scaled up by a whole number so the desk's pixel font lands on whole
 * screen pixels, in the tube's amber (crtDeskUI.ts carries the styles). The
 * phone stays `active` the whole time, so everything that asks "is the phone
 * out?" keeps its answer.
 *
 * Taking it out: the desk's eject, leaving the desk, or anything that puts
 * the phone away (Tab, its own paths in main.ts). Whichever comes first, the
 * phone leaves the dock and the desk is told.
 *
 * main.ts owns opening and closing the phone and hands this module the two
 * calls (setPhoneDockHost), as it hands the TV's IR blaster its own.
 *
 * 🧭📱 A helm has a dock too (helmPhoneDock.ts, Dorkmo 2026-12-19: "perhaps
 * the flight deck should also have a phone dock like the desk"): there the
 * phone keeps its own size and look in a cradle beside the helm, on its
 * PLANS. Each dock's look goes by its kind's class (`dock-crt`, `dock-helm`).
 */

/** Which dock: the computer desk's CRT, or a helm's cradle. */
export type PhoneDockKind = 'crt' | 'helm';

/** How main.ts opens and puts away the phone. */
export interface PhoneDockHost {
  /** Bring the phone up on its home screen, as Tab does; on `app` instead
   *  when given and the phone was down or on its home screen. */
  open(app?: string): void;
  /** Put it away, as Tab does when it is up. */
  close(): void;
}

/** Is the phone up, and to be seen? One in the dock of a computer is hidden while another of
 *  that one's apps has the screen. */
export function phoneIsUp(): boolean {
  const phone = document.getElementById('spacephone-container');
  return phone?.classList.contains('active') === true && !phone.classList.contains('dock-hidden');
}

let host: PhoneDockHost | null = null;

/** main.ts, once the phone shell is set up. */
export function setPhoneDockHost(h: PhoneDockHost): void {
  host = h;
}

interface Docked {
  slot: HTMLElement;
  container: HTMLElement;
  onUndock: () => void;
  watch: MutationObserver;
  last: string;
  kind: PhoneDockKind;
}

let docked: Docked | null = null;

/** The phone's scale on the CRT: whole numbers only (a pixel font scaled by
 *  1.5 has pixels of two sizes). Twice for a slot of ordinary height, three
 *  times on a tall screen, life size in a very small window. */
export function dockScale(slotHeight: number): number {
  if (slotHeight >= 900) return 3;
  if (slotHeight >= 360) return 2;
  return 1;
}

/** 🪟 Where the slot is on the desk's terminal drawn on the monitor's glass
 *  in the room (crtGlass.ts): in the terminal's own pixels, with the
 *  transform that draws the terminal there. */
export interface DockFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  transform: string;
}

let frameOf: ((slot: HTMLElement) => DockFrame | null) | null = null;

/** The desk's terminal is on the glass (a frame for the slot), or over the
 *  whole window again (null): the docked phone goes where the slot is. */
export function setDockFrame(fn: ((slot: HTMLElement) => DockFrame | null) | null): void {
  frameOf = fn;
  if (docked) {
    docked.last = '';
    place(docked);
  }
}

function place(d: Docked): void {
  // On the glass: the phone is drawn through the terminal's own transform,
  // over the slot as the terminal lays it out.
  const f = d.kind === 'crt' && frameOf ? frameOf(d.slot) : null;
  if (f) {
    const key = `glass|${f.transform}|${f.x}|${f.y}|${f.w}|${f.h}`;
    if (key === d.last) return;
    d.last = key;
    const s = dockScale(f.h);
    const style = d.container.style;
    style.setProperty('--dock-x', '0px');
    style.setProperty('--dock-y', '0px');
    style.setProperty('--dock-w', `${Math.floor(f.w / s)}px`);
    style.setProperty('--dock-h', `${Math.floor(f.h / s)}px`);
    style.setProperty('--dock-scale', String(s));
    style.setProperty('--dock-glass', `${f.transform} translate(${Math.round(f.x)}px, ${Math.round(f.y)}px)`);
    // Marks the phone as part of the room's picture (main.ts: the wheel over it zooms the view).
    d.container.classList.add('dock-glass');
    return;
  }
  d.container.style.removeProperty('--dock-glass');
  d.container.classList.remove('dock-glass');
  const r = d.slot.getBoundingClientRect();
  const key = `${r.left}|${r.top}|${r.width}|${r.height}`;
  if (key === d.last) return;
  d.last = key;
  // In a helm's cradle the phone is its own size.
  const s = d.kind === 'crt' ? dockScale(r.height) : 1;
  const style = d.container.style;
  style.setProperty('--dock-x', `${Math.round(r.left)}px`);
  style.setProperty('--dock-y', `${Math.round(r.top)}px`);
  style.setProperty('--dock-w', `${Math.floor(r.width / s)}px`);
  style.setProperty('--dock-h', `${Math.floor(r.height / s)}px`);
  style.setProperty('--dock-scale', String(s));
}

/** Is a phone in a dock? */
export function isPhoneDocked(): boolean {
  return docked !== null;
}

/** Which dock holds the phone, if any. */
export function phoneDockKind(): PhoneDockKind | null {
  return docked?.kind ?? null;
}

/**
 * Put the phone in the dock: over `slot`, up on its home screen (or on
 * `opts.app`). `onUndock` runs once when it leaves the dock, by whatever
 * path. False when the phone cannot be had (no phone shell on the page, or
 * main.ts not set up yet).
 */
export function dockPhone(
  slot: HTMLElement,
  onUndock: () => void,
  opts: { kind?: PhoneDockKind; app?: string } = {},
): boolean {
  const container = document.getElementById('spacephone-container');
  if (!container || !host) return false;
  if (docked) undockPhone();
  const watch = new MutationObserver(() => {
    // Put away by its own paths (Tab, a room change): out of the dock.
    if (docked && !container.classList.contains('active')) undockPhone();
  });
  const kind = opts.kind ?? 'crt';
  const d: Docked = { slot, container, onUndock, watch, last: '', kind };
  docked = d;
  place(d);
  container.classList.add('docked', `dock-${kind}`);
  host.open(opts.app);
  if (!container.classList.contains('active')) {
    // The phone would not come up (edit mode keeps it down): no dock.
    container.classList.remove('docked', `dock-${kind}`);
    docked = null;
    return false;
  }
  watch.observe(container, { attributes: true, attributeFilter: ['class'] });
  return true;
}

/** Keep the docked phone over its slot (the window was resized, the slot moved). */
export function placeDockedPhone(): void {
  if (docked) place(docked);
}

/** Hide the docked phone while another app has the screen, or show it again. */
export function setDockedPhoneHidden(hidden: boolean): void {
  if (!docked) return;
  docked.container.classList.toggle('dock-hidden', hidden);
  if (hidden) {
    // Nothing hidden keeps the keys (the phone's arrow-key lists, its chat field).
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && docked.container.contains(focused)) focused.blur();
  }
}

/** Take the phone out of the dock and put it away. */
export function undockPhone(): void {
  const d = docked;
  if (!d) return;
  docked = null;
  d.watch.disconnect();
  d.container.classList.remove('docked', 'dock-hidden', 'dock-glass', `dock-${d.kind}`);
  for (const v of ['--dock-x', '--dock-y', '--dock-w', '--dock-h', '--dock-scale', '--dock-glass']) d.container.style.removeProperty(v);
  if (d.container.classList.contains('active')) host?.close();
  d.onUndock();
}
