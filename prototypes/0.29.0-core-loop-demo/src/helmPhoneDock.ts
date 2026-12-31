/**
 * 📱🧭 A phone dock at the helm (Dorkmo 2026-12-19: "can we also have a way
 * to select a flight plan file from the phone, like we created at the crt
 * desk map app. perhaps the flight deck should also have a phone dock like
 * the desk.").
 *
 * At the helm a cradle stands beside the panel. DOCK (or Tab, which brings
 * the phone up) seats the SpacePhone in it, at its own size and in its own
 * look, open on PLANS, where 🚀 LOAD INTO HELM hands a plan to the helm
 * (helmPlanLink.ts). EJECT, Tab again, or stepping away from the helm takes
 * it out and puts it away. The desk's dock does the moving (phoneDock.ts);
 * this is only the helm's cradle around it.
 *
 * The cradle on the console (furniture.ts buildHelmPhoneCradle) holds a
 * phone while one is docked at that console. Local only, as the desk's dock
 * is.
 *
 * In a narrow or short window (the cradle would sit over the helm's own
 * centred panel, or run off the bottom) it folds to a small pill with its
 * lamp and DOCK button, and a docked phone sits where the phone always
 * stands when it is up (over the panel's edge there, as the phone always
 * is in such a window; EJECT or Tab puts it away).
 *
 * 📻 With the phone in it the pilot's hands are free on the radio (radioHere.ts): while that is on, its readout is at the top of the cradle.
 */

import type { DeviceUI } from './devices';
import { dockPhone, phoneDockKind, placeDockedPhone, undockPhone } from './phoneDock';
import { mountReadout } from './radioReadout';
import { getRadio } from './radioSet';

const STYLE_ID = 'ssf-helm-phone-dock-style';

/** The phone's own size (index-inline.css #spacephone-container). */
const PHONE_W = 320;
const PHONE_H = 500;

/** Below this width the full cradle (right 28 px, 340 px wide) would reach
 *  the helm's centred 400 px panel; below this height the slot runs off the
 *  bottom (top 124 px + head + 500 px phone). */
export const HELM_DOCK_MIN_W = 1140;
export const HELM_DOCK_MIN_H = 680;

/** Fold the cradle to its pill in a window this size? */
export function helmDockCompact(width: number, height: number): boolean {
  return width < HELM_DOCK_MIN_W || height < HELM_DOCK_MIN_H;
}

const CSS = `
#helm-phone-dock {
  position: fixed; right: 28px; top: 124px; z-index: 4990; pointer-events: auto;
  width: ${PHONE_W + 20}px; box-sizing: border-box; padding: 8px 10px 12px;
  background: linear-gradient(180deg, #161a26, #0b0e16 60%, #090b12);
  border: 1px solid rgba(212, 168, 75, 0.35); border-radius: 18px;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  font-family: 'SF Mono', 'Monaco', 'Consolas', monospace; color: #d4a84b;
}
#helm-phone-dock .hpd-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 11px; letter-spacing: 1px; }
#helm-phone-dock .hpd-lamp { width: 8px; height: 8px; border-radius: 50%; background: #5a1410; box-shadow: none; }
#helm-phone-dock.in .hpd-lamp { background: #3cff50; box-shadow: 0 0 6px #3cff50; }
#helm-phone-dock .hpd-btn {
  margin-left: auto; padding: 5px 10px; border-radius: 12px; cursor: pointer;
  border: 1px solid rgba(212, 168, 75, 0.55); background: rgba(212, 168, 75, 0.12); color: #f0c060;
  font: inherit; font-size: 10px; font-weight: 800; letter-spacing: 1px;
}
#helm-phone-dock .hpd-btn:hover, #helm-phone-dock .hpd-btn:focus-visible { background: rgba(212, 168, 75, 0.3); outline: none; }
#helm-phone-dock .hpd-slot {
  position: relative; width: ${PHONE_W}px; height: ${PHONE_H}px; border-radius: 40px 40px 10px 10px;
  background: repeating-linear-gradient(135deg, rgba(212, 168, 75, 0.05) 0 6px, transparent 6px 12px), #05070d;
  border: 1px dashed rgba(212, 168, 75, 0.3); box-sizing: border-box;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  font-size: 11px; color: rgba(212, 168, 75, 0.6); text-align: center; line-height: 1.5;
}
#helm-phone-dock .hpd-radio { display: none; }
#helm-phone-dock.on-air:not(.compact) .hpd-radio { display: block; flex: 1; min-width: 0; }
#helm-phone-dock.on-air:not(.compact) :is(.hpd-label, .hpd-lamp) { display: none; }
#helm-phone-dock .hpd-slot b { color: #f0c060; font-size: 12px; }
#helm-phone-dock .hpd-jaw { position: absolute; top: 120px; width: 8px; height: 90px; border-radius: 3px;
  background: linear-gradient(90deg, #2a2f3c, #11141c); border: 1px solid rgba(212, 168, 75, 0.25); }
#helm-phone-dock .hpd-jaw.l { left: -15px; }
#helm-phone-dock .hpd-jaw.r { right: -15px; }
#helm-phone-dock.in .hpd-slot > .hpd-empty { visibility: hidden; }
/* Folded: the pill alone takes clicks; the slot is only a place for the
   phone, where it stands when it is up (index-inline.css). */
/* Above the phone (z 5000), under the goggles (6000): in a short window the
   phone's top reaches the pill, and EJECT must stay in reach. */
#helm-phone-dock.compact { width: auto; padding: 6px 8px 6px 12px; border-radius: 14px; z-index: 5001; }
#helm-phone-dock.compact .hpd-head { margin-bottom: 0; }
/* Lamp and button only, so the pill stays clear of the panel at 800 px. */
#helm-phone-dock.compact .hpd-label { display: none; }
#helm-phone-dock.compact .hpd-slot {
  position: fixed; right: 40px; bottom: -15px; visibility: hidden; pointer-events: none;
  border: 0; background: none;
}
/* The phone itself in the cradle: its own size and look, over the slot. */
#spacephone-container.docked.dock-helm {
  position: fixed; left: var(--dock-x); top: var(--dock-y); right: auto; bottom: auto;
  width: var(--dock-w); height: var(--dock-h); transition: none;
  box-shadow: 0 0 0 2px rgba(212, 168, 75, 0.25), 0 10px 40px rgba(0, 0, 0, 0.8);
}
`;

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

/** The helm console (its furniture item id) whose cradle holds the phone,
 *  when known. */
let dockedAt: string | null = null;

/** Is the phone in the cradle of the helm console `itemId`? Only that
 *  console's cradle shows it: another helm in the room stays empty. */
export function phoneDockedAt(itemId: string): boolean {
  return phoneDockKind() === 'helm' && (dockedAt === null || dockedAt === itemId);
}

/** The helm's own UI with the phone cradle beside it. `helmId` is the
 *  console's furniture item id, so only its cradle holds the phone. */
export function withHelmPhoneDock(inner: DeviceUI, helmId: string | null = null): DeviceUI {
  let root: HTMLDivElement | null = null;
  let slot: HTMLDivElement | null = null;
  let btn: HTMLButtonElement | null = null;
  let watch: MutationObserver | null = null;
  let docked = false;
  let noReadout = (): void => {};

  const show = (): void => {
    root?.classList.toggle('in', docked);
    root?.classList.toggle('on-air', docked && getRadio()?.isOn() === true);
    if (btn) {
      btn.textContent = docked ? '⏏ EJECT' : '📱 DOCK [TAB]';
      btn.title = docked ? 'Take the phone out of the dock' : 'Seat your SpacePhone here, open on its flight plans';
    }
  };
  const onUndocked = (): void => {
    docked = false;
    if (dockedAt === helmId) dockedAt = null;
    show();
  };
  const dock = (): void => {
    if (!slot || docked) return;
    docked = dockPhone(slot, onUndocked, { kind: 'helm', app: 'plans' });
    if (docked) dockedAt = helmId;
    show();
  };
  const eject = (): void => {
    if (docked) undockPhone();
  };
  const fold = (): void => {
    root?.classList.toggle('compact', helmDockCompact(window.innerWidth, window.innerHeight));
  };
  const onResize = (): void => {
    fold();
    placeDockedPhone();
  };

  return {
    mount(host: HTMLElement): void {
      inner.mount(host);
      ensureStyle();
      root = document.createElement('div');
      root.id = 'helm-phone-dock';
      root.setAttribute('role', 'group');
      root.setAttribute('aria-label', 'Phone dock');
      const head = document.createElement('div');
      head.className = 'hpd-head';
      const lamp = document.createElement('span');
      lamp.className = 'hpd-lamp';
      const label = document.createElement('span');
      label.className = 'hpd-label';
      label.textContent = 'PHONE DOCK';
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hpd-btn';
      btn.id = 'helm-phone-dock-btn';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (docked) eject();
        else dock();
      });
      const air = document.createElement('span');
      air.className = 'hpd-radio';
      const [offReadout, offRadio] = [mountReadout(air, ['mute']), getRadio()?.onChange(show)];
      noReadout = () => {
        offReadout();
        offRadio?.();
      };
      head.append(lamp, label, air, btn);
      slot = document.createElement('div');
      slot.className = 'hpd-slot';
      const empty = document.createElement('div');
      empty.className = 'hpd-empty';
      empty.innerHTML = '<b>🧭 FLIGHT PLANS</b><br>Dock your SpacePhone<br>to load a plan<br>made at a computer desk,<br>or to talk on its 📻 RADIO<br>with your hands free.';
      const jawL = document.createElement('span');
      jawL.className = 'hpd-jaw l';
      const jawR = document.createElement('span');
      jawR.className = 'hpd-jaw r';
      slot.append(empty, jawL, jawR);
      root.append(head, slot);
      // Clicks here are the dock's, not the room's (main.ts releases the
      // helm on a window click).
      root.addEventListener('click', (e) => e.stopPropagation());
      fold();
      // On the page itself, not in the helm's overlay (#device-ui-host, its
      // own layer at z 4500), so the folded pill can stand over the phone.
      document.body.appendChild(root);
      window.addEventListener('resize', onResize);
      // Tab brings the phone up: at the helm it comes up in the dock. One
      // already up when the helm opens goes in too.
      const phone = document.getElementById('spacephone-container');
      if (phone) {
        watch = new MutationObserver(() => {
          if (root && !docked && phone.classList.contains('active') && !phone.classList.contains('docked')) dock();
        });
        watch.observe(phone, { attributes: true, attributeFilter: ['class'] });
        if (phone.classList.contains('active') && !phone.classList.contains('docked')) dock();
      }
      show();
    },
    unmount(): void {
      watch?.disconnect();
      watch = null;
      noReadout();
      window.removeEventListener('resize', onResize);
      // Stepping away takes the phone out and puts it away, as at the desk.
      if (docked) undockPhone();
      docked = false;
      root?.remove();
      root = null;
      slot = null;
      btn = null;
      inner.unmount();
    },
    update(dt: number): void {
      inner.update(dt);
    },
  };
}
