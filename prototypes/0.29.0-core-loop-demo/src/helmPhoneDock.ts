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
 * phone while one is docked here. Local only, as the desk's dock is.
 */

import type { DeviceUI } from './devices';
import { dockPhone, phoneDockKind, placeDockedPhone, undockPhone } from './phoneDock';

const STYLE_ID = 'ssf-helm-phone-dock-style';

/** The phone's own size (index-inline.css #spacephone-container). */
const PHONE_W = 320;
const PHONE_H = 500;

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
#helm-phone-dock .hpd-slot b { color: #f0c060; font-size: 12px; }
#helm-phone-dock .hpd-jaw { position: absolute; top: 120px; width: 8px; height: 90px; border-radius: 3px;
  background: linear-gradient(90deg, #2a2f3c, #11141c); border: 1px solid rgba(212, 168, 75, 0.25); }
#helm-phone-dock .hpd-jaw.l { left: -15px; }
#helm-phone-dock .hpd-jaw.r { right: -15px; }
#helm-phone-dock.in .hpd-slot > .hpd-empty { visibility: hidden; }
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

/** Is the phone in a helm's cradle? (The console's cradle shows one then.) */
export function phoneInHelmDock(): boolean {
  return phoneDockKind() === 'helm';
}

/** The helm's own UI with the phone cradle beside it. */
export function withHelmPhoneDock(inner: DeviceUI): DeviceUI {
  let root: HTMLDivElement | null = null;
  let slot: HTMLDivElement | null = null;
  let btn: HTMLButtonElement | null = null;
  let watch: MutationObserver | null = null;
  let docked = false;

  const show = (): void => {
    root?.classList.toggle('in', docked);
    if (btn) {
      btn.textContent = docked ? '⏏ EJECT' : '📱 DOCK [TAB]';
      btn.title = docked ? 'Take the phone out of the dock' : 'Seat your SpacePhone here, open on its flight plans';
    }
  };
  const onUndocked = (): void => {
    docked = false;
    show();
  };
  const dock = (): void => {
    if (!slot || docked) return;
    docked = dockPhone(slot, onUndocked, { kind: 'helm', app: 'plans' });
    show();
  };
  const eject = (): void => {
    if (docked) undockPhone();
  };
  const onResize = (): void => placeDockedPhone();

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
      head.append(lamp, label, btn);
      slot = document.createElement('div');
      slot.className = 'hpd-slot';
      const empty = document.createElement('div');
      empty.className = 'hpd-empty';
      empty.innerHTML = '<b>🧭 FLIGHT PLANS</b><br>Dock your SpacePhone<br>to load a plan<br>made at a computer desk.';
      const jawL = document.createElement('span');
      jawL.className = 'hpd-jaw l';
      const jawR = document.createElement('span');
      jawR.className = 'hpd-jaw r';
      slot.append(empty, jawL, jawR);
      root.append(head, slot);
      // Clicks here are the dock's, not the room's (main.ts releases the
      // helm on a window click).
      root.addEventListener('click', (e) => e.stopPropagation());
      host.appendChild(root);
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
