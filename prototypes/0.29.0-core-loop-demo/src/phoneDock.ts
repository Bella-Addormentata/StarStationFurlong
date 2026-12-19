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
 */

/** How main.ts opens and puts away the phone. */
export interface PhoneDockHost {
  /** Bring the phone up on its home screen, as Tab does. */
  open(): void;
  /** Put it away, as Tab does when it is up. */
  close(): void;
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

function place(d: Docked): void {
  const r = d.slot.getBoundingClientRect();
  const key = `${r.left}|${r.top}|${r.width}|${r.height}`;
  if (key === d.last) return;
  d.last = key;
  const s = dockScale(r.height);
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

/**
 * Put the phone in the dock: over `slot`, up on its home screen. `onUndock`
 * runs once when it leaves the dock, by whatever path. False when the phone
 * cannot be had (no phone shell on the page, or main.ts not set up yet).
 */
export function dockPhone(slot: HTMLElement, onUndock: () => void): boolean {
  const container = document.getElementById('spacephone-container');
  if (!container || !host) return false;
  if (docked) undockPhone();
  const watch = new MutationObserver(() => {
    // Put away by its own paths (Tab, a room change): out of the dock.
    if (docked && !container.classList.contains('active')) undockPhone();
  });
  const d: Docked = { slot, container, onUndock, watch, last: '' };
  docked = d;
  place(d);
  container.classList.add('docked');
  host.open();
  if (!container.classList.contains('active')) {
    // The phone would not come up (edit mode keeps it down): no dock.
    container.classList.remove('docked');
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
  d.container.classList.remove('docked', 'dock-hidden');
  for (const v of ['--dock-x', '--dock-y', '--dock-w', '--dock-h', '--dock-scale']) d.container.style.removeProperty(v);
  if (d.container.classList.contains('active')) host?.close();
  d.onUndock();
}
