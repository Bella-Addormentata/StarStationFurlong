/**
 * 🖥 The flight computer: FURLONG-DOS at a helm (Dorkmo 2026-12-20: "can we
 * allow for the addition of one of the CRT computers with furlong-dos on to
 * the flight deck desk, then we can move the pop up settings menus to the
 * CRT screen. Then we can create a new app for flight controls. and then can
 * we add an optional PIN code for the computer to allow anyone with the PIN
 * to access the computer and then take control of the fligth controls and
 * ship").
 *
 * With a CRT on the helm console (flightComputerDoc.ts helmHasCrt), stepping
 * up to the helm brings the CRT up full screen, the computer desk's own
 * monitor (crtDeskUI.ts's styles), instead of the helm's panels popping up
 * over the room. Its apps, on the rail:
 *  - FLIGHT: those panels, in the tube's amber: the ship's status, fuel and
 *    docking, flight plans, DEPART, the route, and a station's STATION
 *    KEEPING. They stay mounted while another app is up, so the helm keeps
 *    ticking and a phone's LOAD INTO HELM still reaches it;
 *  - FLIGHT CONTROLS: the cockpit (helmCrtControls.ts);
 *  - DOCKING: the docking scope, and a station's gates to dock at
 *    (helmCrtDocking.ts);
 *  - PHONE LINK: the desk's phone dock;
 *  - MAPS: the desk's map.
 * ⚙ SETTINGS, the gear beside the clock (as at the desk), holds the
 * computer's own options as icons (Dorkmo 2026-12-20: "yes lets put all
 * computer's own settings under the settings menu"): LOCK, the PIN, which
 * the room's owner sets, changes or takes away and whoever typed it can log
 * out of; and REMOVE, which takes the CRT off the helm again (the owner).
 *
 * With a PIN set, the computer boots to a login (a keypad) for everyone but
 * the room's owner. The right PIN lends the owner's helm: today only the
 * owner flies, and main.ts asks flightComputerDoc.pilotGranted too.
 *
 * The chin: three knobs, the phone dock, GOGGLES (the red outside view,
 * flightGoggles.ts), the red readout and POWER.
 *
 * Keys: Esc on the docked phone's home screen takes the phone out; Esc in
 * another app goes back to FLIGHT; otherwise Esc steps back from the helm as
 * always. The helm's own keys (F and K, the trim stick's arrows, the flight
 * stick) work as they did, since FLIGHT stays mounted.
 */

import type { DeviceUI, HelmDockingDeps } from './devices';
import { deviceFocus } from './deviceFocus';
import { clearCrtPhoneBrightness, crtBrightnessKey, crtBrightnessKnob, ensureCrtDeskStyles, crtIconUrl, showCrtBrightness } from './crtDeskUI';
import { crtScreenKey, subscribeBrightness } from './crtBrightness';
import { AMBER, crtClock } from './crtDeskScreen';
import { PIXEL_ICONS, PIXEL_PHONE_ART } from './pixelFont';
import { PIXEL_FONT_FAMILY, ensurePixelWebFont } from './pixelWebFont';
import { dockPhone, isPhoneDocked, placeDockedPhone, setDockedPhoneHidden, undockPhone } from './phoneDock';
import { isFormFieldTarget } from './typingFocus';
import { installCrtCursor, parkCrtCursor, removeCrtCursor } from './crtCursor';
import { mountCrtMaps, paintMapsOnTube, type CrtMapsApp } from './crtMapsApp';
import { gogglesOn, putOnGoggles, takeOffGoggles } from './flightGoggles';
import { gogglesWorn } from './goggleState';
import { stickKeysTaken } from './freeFlightStick';
import { HELM_CRT_APPS, HELM_SETTINGS_OPTIONS, paintLinesApp } from './helmCrtScreen';
import { helmCrtHandle } from './helmCrtBuild';
import { mountHelmControls, type HelmControlsApp } from './helmCrtControls';
import { mountHelmDocking, type HelmDockingApp } from './helmCrtDocking';
import {
  PIN_MAX,
  PIN_MIN,
  clearFlightPin,
  enterFlightPin,
  flightComputerOpen,
  helmHasCrt,
  logOutFlightComputer,
  ownsFlightComputer,
  pilotGranted,
  pinIsSet,
  pinShapeOk,
  pinWaitLeft,
  readPinRecord,
  setFlightPin,
  setHelmCrt,
  subscribeFlightComputer,
} from './flightComputerDoc';

export interface HelmCrtUIDeps {
  /** The helm console's furniture item id. */
  itemId: string;
  /** The helm's own UI (the panels that used to pop up), built fresh. */
  flight: () => DeviceUI;
  /** The module's docking, as those panels have it (none: no DOCK here). */
  docking: HelmDockingDeps | null;
  /** Does this player own the module, and so set its gates? */
  ownsHere: () => boolean;
  /** Step back and open this helm again (its CRT just came off). */
  reopen: () => void;
}

const STYLE_ID = 'helm-crt-styles';
const FONT = `'${PIXEL_FONT_FAMILY}', 'SF Mono', Monaco, Consolas, monospace`;

/** The tube's amber, laid over the helm's own blue-and-gold panels. */
const AMBER_FILTER = 'sepia(1) saturate(2.4) hue-rotate(-12deg) brightness(1.08) contrast(1.06)';

const CSS = `
/* The helm's panels in the FLIGHT window: in place, in the tube's font and amber. */
.hcrt-flight { position: relative; flex: 1; min-height: 0; overflow-y: auto; padding: 12px 18px;
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  filter: ${AMBER_FILTER}; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.hcrt-flight[hidden] { display: none; }
.hcrt-flight #device-helm-pane, .hcrt-flight #device-station-helm-pane {
  position: static !important; transform: none !important; width: 100% !important; max-width: 880px;
  max-height: none !important; overflow: visible !important; background: transparent !important;
  border: 0 !important; box-shadow: none !important; padding: 0 !important; }
.hcrt-flight > button { position: static !important; transform: none !important; order: -1; box-shadow: none !important; }
.hcrt-flight, .hcrt-flight * { font-family: ${FONT} !important; letter-spacing: 0 !important; }
.hcrt-flight * { font-size: 20px !important; line-height: 1.2 !important; }
.hcrt-flight button, .hcrt-flight select { border-radius: 0 !important; }
.hcrt-flight canvas { image-rendering: pixelated; }
/* The goggles' own button is the chin's here. */
body.helm-crt-open #helm-goggles-btn { display: none; }
#helm-crt-terminal .crtd-rail[hidden] { display: none; }
#helm-crt-terminal .crtd-bar-r { display: flex; align-items: center; gap: 14px; }
#helm-crt-terminal .crtd-gear { display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; font: inherit; font-size: 16px; cursor: pointer;
  background: transparent; color: ${AMBER.black}; border: 2px solid ${AMBER.black}; text-shadow: none; }
#helm-crt-terminal .crtd-gear[hidden] { display: none; }
#helm-crt-terminal .crtd-gear img { width: 16px; height: 16px; image-rendering: pixelated; }
#helm-crt-terminal .crtd-gear:hover, #helm-crt-terminal .crtd-gear:focus-visible, #helm-crt-terminal .crtd-gear.on { background: ${AMBER.black}; color: ${AMBER.hot}; outline: none; }
.hcrt-opts { display: flex; flex-wrap: wrap; gap: 18px; }
.hcrt-opt { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 116px; padding: 12px 6px 10px;
  background: transparent; border: 2px solid ${AMBER.dim}; color: ${AMBER.hot}; font: inherit; cursor: pointer; text-shadow: inherit; }
.hcrt-opt:hover, .hcrt-opt:focus-visible { border-color: ${AMBER.hot}; outline: none; }
.hcrt-opt img { width: 64px; height: 64px; image-rendering: pixelated; }
.hcrt-head { display: flex; align-items: center; gap: 14px; }
.hcrt-head img { width: 48px; height: 48px; image-rendering: pixelated; }
.crtd-content.hcrt-app[hidden] { display: none; }
/* LOCK and the login. */
.hcrt-lock { display: flex; flex-direction: column; gap: 18px; align-items: flex-start; max-width: 44em; }
.hcrt-row { display: flex; gap: 14px; flex-wrap: wrap; align-items: center; }
.hcrt-say { color: ${AMBER.white}; min-height: 1.2em; }
.hcrt-say.bad { color: #ff6a3c; }
.hcrt-login { display: flex; gap: 40px; align-items: center; justify-content: center; height: 100%; padding: 10px; }
.hcrt-login img { width: 96px; height: 96px; image-rendering: pixelated; flex: none; }
.hcrt-pin { font-size: 40px; letter-spacing: 8px; color: ${AMBER.white}; min-width: 8ch; border-bottom: 2px solid ${AMBER.hot}; padding: 2px 4px; }
.hcrt-keys { display: grid; grid-template-columns: repeat(3, 64px); gap: 8px; }
.hcrt-keys .crtd-btn { padding: 8px 0; text-align: center; }
/* 🖤 The flight deck's monitor is black and gray where the desk's is cream
   (helmCrtBuild.ts HELM_CRT_CASE, the same case in the room). */
#helm-crt-terminal .crtd-monitor {
  background: linear-gradient(180deg, #55585e 0%, #474a4f 55%, #36383c 100%);
  box-shadow: inset 0 3px 0 #6e7278, inset 0 -8px 0 #232427, inset 6px 0 0 #5a5d63, inset -6px 0 0 #2f3135, 0 30px 90px rgba(0,0,0,0.65); }
#helm-crt-terminal .crtd-glass { box-shadow: inset 0 0 0 5px #2c2e32, inset 0 0 0 9px #18191b, inset 0 0 40px #000; }
#helm-crt-terminal .crtd-knob { background: radial-gradient(circle at 38% 35%, #c3c6cb 0%, #8c9096 45%, #55585e 100%); }
#helm-crt-terminal .crtd-knob::after { background: #232427; }
#helm-crt-terminal .crtd-dock, #helm-crt-terminal .crtd-power, #helm-crt-terminal .hcrt-goggles {
  color: #d9dbde; background: #3a3d42; border-color: #26282b; box-shadow: inset 0 2px 0 #55585e; }
#helm-crt-terminal .crtd-dock:hover, #helm-crt-terminal .crtd-dock:focus-visible,
#helm-crt-terminal .crtd-power:hover, #helm-crt-terminal .crtd-power:focus-visible,
#helm-crt-terminal .hcrt-goggles:hover, #helm-crt-terminal .hcrt-goggles:focus-visible { border-color: #a9acb2; }
#helm-crt-terminal .crtd-led { border-color: #18191b; }
/* The chin's GOGGLES. */
.hcrt-goggles { display: flex; align-items: center; gap: 8px; padding: 8px 12px; cursor: pointer; font: inherit; font-size: 10px;
  color: #5b523f; background: #cfc5a8; border: 2px solid #a99e80; border-radius: 6px; box-shadow: inset 0 2px 0 #e6dcc1; }
.hcrt-goggles:hover, .hcrt-goggles:focus-visible { border-color: #6b6250; outline: none; }
.hcrt-goggles i { width: 26px; height: 10px; border-radius: 5px; background: #2a0402; box-shadow: inset 4px 0 0 #ff2a1c, inset -4px 0 0 #ff2a1c; }
/* 🕹 FLIGHT CONTROLS (helmCrtControls.ts). */
.hcc { display: flex; flex-direction: column; gap: 10px; }
.hcc-status:empty { display: none; }
.hcc-readout { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 4px 18px; }
.hcc-cell { display: flex; flex-direction: column; gap: 4px; border-left: 4px solid ${AMBER.mid}; padding-left: 10px; }
.hcc-k { color: ${AMBER.mid}; }
.hcc-v { color: ${AMBER.white}; font-size: 40px; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hcc-v.long { font-size: 20px; line-height: 2; white-space: normal; }
.hcc-fuel { color: ${AMBER.hot}; }
.hcc-low { color: #ff6a3c; animation: crtd-blink 1s steps(1) infinite; }
.hcc-status { color: ${AMBER.white}; min-height: 1.2em; line-height: 1.3; }
.hcc-lower { display: flex; gap: 22px; flex-wrap: wrap; align-items: flex-start; }
.hcc-pad-box { display: flex; flex-direction: column; gap: 8px; }
.hcc-pad-box[hidden] { display: none; }
.hcc-sub { color: ${AMBER.mid}; border-bottom: 2px solid ${AMBER.dim}; padding-bottom: 4px; }
.hcc-pad { display: grid; grid-template-columns: repeat(3, 74px); grid-auto-rows: 46px; gap: 6px; }
.hcc-pad-btn { font: inherit; font-size: 20px; cursor: pointer; background: transparent; color: ${AMBER.white};
  border: 2px solid ${AMBER.hot}; text-shadow: inherit; touch-action: none; padding: 0; }
.hcc-pad-btn.hcc-trim { font-size: 10px; }
.hcc-pad-btn:hover:not(:disabled), .hcc-pad-btn:focus-visible, .hcc-pad-btn.held { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; outline: none; }
.hcc-pad-btn:disabled { border-color: ${AMBER.dim}; color: ${AMBER.dim}; cursor: default; }
.hcc-trim-hub { border-radius: 50%; margin: 10px; background: radial-gradient(circle at 35% 35%, ${AMBER.white}, ${AMBER.hot} 55%, ${AMBER.dim}); }
.hcc-note { color: ${AMBER.mid}; font-size: 10px; max-width: 234px; }
.hcc-actions { flex: 1; min-width: 300px; display: flex; flex-direction: column; gap: 8px; }
.hcc-act { text-align: left; }
.hcc-act:disabled { border-color: ${AMBER.dim}; color: ${AMBER.dim}; cursor: default; }
.hcc-act:disabled:hover { background: transparent; color: ${AMBER.dim}; text-shadow: inherit; }
.hcc-act[hidden], .hcc-dest[hidden] { display: none; }
.hcc-dest { display: flex; gap: 12px; align-items: center; }
.hcc-dest select { flex: 1; min-width: 0; text-overflow: ellipsis; font: inherit; font-size: 20px; color: ${AMBER.white}; background: ${AMBER.black};
  border: 2px solid ${AMBER.hot}; padding: 4px 6px; }
/* ⚓ DOCKING (helmCrtDocking.ts). */
.hdk { display: flex; flex-direction: column; gap: 16px; }
.hdk-top { display: flex; gap: 22px; align-items: flex-start; flex-wrap: wrap; }
.hdk-scope { width: 380px; height: 260px; flex: none; image-rendering: pixelated; border: 2px solid ${AMBER.mid}; }
.hdk-state { flex: 1; min-width: 320px; display: flex; flex-direction: column; gap: 10px; }
.hdk-title { color: ${AMBER.white}; line-height: 1.2; }
.hdk-sub { line-height: 1.3; }
.hdk-checks { color: ${AMBER.mid}; line-height: 1.4; }
.hdk-checks:empty { display: none; }
.hdk-checks .bad { color: #ff6a3c; }
.hdk-acts { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.hdk-acts:empty, .hdk-acts[hidden] { display: none; }
.hdk-station > .hdk-acts, .hdk-station > .hdk-gates, .hdk-station .hdk-scope, .hdk-station .hdk-state > :not(.hdk-title) { display: none; }
.hdk .crtd-btn[hidden], .hdk-line:empty { display: none; }
.hdk .crtd-btn:disabled { border-color: ${AMBER.dim}; color: ${AMBER.dim}; cursor: default; }
.hdk .crtd-btn:disabled:hover { background: transparent; text-shadow: inherit; }
.hdk .hcc-status { white-space: pre-line; }
.hdk-gates { display: flex; flex-direction: column; gap: 8px; }
.hdk-head { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; border-bottom: 2px solid ${AMBER.dim}; }
.hdk-tabs { display: flex; gap: 4px; }
.hdk-tab { font: inherit; font-size: 20px; padding: 6px 12px; cursor: pointer; background: transparent; color: ${AMBER.mid};
  border: 2px solid ${AMBER.dim}; border-bottom: 0; text-shadow: inherit; }
.hdk-tab.on { color: ${AMBER.white}; border-color: ${AMBER.hot}; }
.hdk-tab:hover, .hdk-tab:focus-visible { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; outline: none; }
.hdk-line { color: ${AMBER.mid}; }
.hdk-line.live { color: ${AMBER.hot}; }
.hdk-small { padding: 4px 10px; }
.hdk-row { display: grid; grid-template-columns: 5em minmax(8em, 1fr) minmax(10em, 1.3fr) 12em; gap: 14px; align-items: center;
  min-height: 40px; padding: 2px 8px; border-bottom: 1px solid ${AMBER.deep}; }
.hdk-row .crtd-btn { justify-self: end; }
.hdk-gate { color: ${AMBER.white}; }
.hdk-module { color: ${AMBER.mid}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hdk-row[data-status="taken"] .hdk-says, .hdk-row[data-status="closed"] .hdk-says, .hdk-row[data-status="reserved"] .hdk-says,
.hdk-row[data-status="no-pass"] .hdk-says { color: ${AMBER.mid}; }
.hdk-row[data-status="refused"] .hdk-says { color: #ff6a3c; }
.hdk-row[data-status="here"] { background: ${AMBER.deep}; }
.hdk-row.picked { box-shadow: inset 4px 0 0 ${AMBER.hot}; }
.hdk-hint { color: ${AMBER.mid}; line-height: 1.4; max-width: 44em; }
.hdk-hint:empty { display: none; }
`;

function ensureStyles(): void {
  ensureCrtDeskStyles();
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

/** What LOCK says about the PIN, for whoever is looking. */
export function lockSummary(s: { set: boolean; owner: boolean; granted: boolean }): string {
  if (!s.set) {
    return s.owner
      ? 'NO PIN IS SET. ONLY YOU, THE ROOM OWNER, CAN FLY THIS SHIP. SET A PIN TO LEND THE HELM TO ANYONE WHO KNOWS IT.'
      : 'NO PIN IS SET. ONLY THE ROOM OWNER CAN FLY THIS SHIP.';
  }
  if (s.owner) return 'A PIN IS SET. ANYONE WHO TYPES IT HERE CAN FLY THIS SHIP UNTIL THEY LOG OUT OR YOU CHANGE IT.';
  return s.granted ? 'YOU ARE LOGGED IN WITH THE PIN: THE HELM IS YOURS TO FLY.' : 'A PIN IS SET.';
}

export function createHelmCrtUI(deps: HelmCrtUIDeps): DeviceUI {
  let root: HTMLDivElement | null = null;
  let win: HTMLDivElement | null = null;
  let titleText: HTMLSpanElement | null = null;
  let statusLeft: HTMLElement | null = null;
  let dockBtn: HTMLButtonElement | null = null;
  let led: HTMLDivElement | null = null;
  let clockEl: HTMLSpanElement | null = null;
  let rail: HTMLElement | null = null;
  /** The FLIGHT app's own window: the helm's panels, mounted while open. */
  let flightHost: HTMLDivElement | null = null;
  let flightUI: DeviceUI | null = null;
  /** Every other app's window. */
  let appHost: HTMLDivElement | null = null;
  const railBtns = new Map<string, HTMLButtonElement>();
  let app = 'flight';
  let docked = false;
  let clock = '';
  /** The computer is open to this player (no PIN, the owner, or the PIN typed). */
  let open = false;
  let mapsApp: CrtMapsApp | null = null;
  let controlsApp: HelmControlsApp | null = null;
  let dockingApp: HelmDockingApp | null = null;
  let tubeT = 0;
  let unwatch: (() => void) | null = null;
  let unBright: (() => void) | null = null;
  let unpark: (() => void) | null = null;
  let phoneWatch: MutationObserver | null = null;
  /** The PIN being typed at the login or at LOCK. */
  let typed = '';
  /** SETTINGS' page: its icons (null), or an option's page. */
  let settingsPage: 'lock' | 'remove' | null = null;
  /** The bar's gear, which opens SETTINGS. */
  let gearBtn: HTMLButtonElement | null = null;
  /** LOCK's step: showing, typing a new PIN, typing it again. */
  let lockStep: 'show' | 'new' | 'again' = 'show';
  let firstPin = '';
  let say = '';
  let sayBad = false;
  let busy = false;
  /** The login's wait, in whole seconds, as last drawn. */
  let waitShown = 0;
  /** The CRT came off: the helm is being opened again (once). */
  let reopening = false;
  /** Whether the screen was last drawn for the room's owner. */
  let ownerShown = false;
  /** The first frame looks again at the CRT and the PIN: they may have
   *  changed while the player walked up. */
  let firstFrame = true;

  const tube = () => helmCrtHandle(deps.itemId);
  const leave = () => deviceFocus.release();

  const paintLed = () => {
    if (led) led.textContent = `${pinIsSet() ? 'PIN LOCKED' : 'PIN OFF   '}\nFLT OK ${clock}`;
  };

  const showDock = () => {
    dockBtn?.classList.toggle('in', docked);
    if (dockBtn) dockBtn.setAttribute('aria-label', docked ? 'Take the phone out of the dock' : 'Dock your phone');
    tube()?.setDocked(docked);
    paintStatus();
  };

  const paintStatus = () => {
    if (!statusLeft) return;
    const who = ownsFlightComputer() ? 'OWNER' : pilotGranted() ? 'PIN PILOT' : 'VISITOR';
    statusLeft.textContent = `${who} · ${docked ? 'DOCK ■ PHONE IN' : 'DOCK □ EMPTY'}`;
  };

  // ── The helm itself (FLIGHT) ──
  const mountFlight = () => {
    if (flightUI || !flightHost) return;
    flightUI = deps.flight();
    flightUI.mount(flightHost);
  };
  const unmountFlight = () => {
    flightUI?.unmount();
    flightUI = null;
    flightHost?.replaceChildren();
  };

  // ── The phone dock (PHONE LINK) ──
  const onUndocked = () => {
    docked = false;
    showDock();
    if (app === 'phone') renderApp();
  };
  const dock = () => {
    if (docked || !appHost || !open) return;
    if (app !== 'phone') {
      app = 'phone';
      renderApp();
    }
    const slot = appHost;
    slot.classList.add('slot');
    slot.replaceChildren();
    docked = dockPhone(slot, onUndocked);
    showDock();
    renderApp();
  };
  const eject = () => {
    if (docked) undockPhone();
  };
  const watchPhone = () => {
    const phone = document.getElementById('spacephone-container');
    if (!phone) return;
    const sync = () => {
      if (root && open && !docked && phone.classList.contains('active') && !phone.classList.contains('docked')) dock();
    };
    phoneWatch = new MutationObserver(sync);
    phoneWatch.observe(phone, { attributes: true, attributeFilter: ['class'] });
    sync();
  };

  const renderPhoneLink = (c: HTMLDivElement) => {
    if (docked) {
      c.classList.add('slot');
      setDockedPhoneHidden(false);
      placeDockedPhone();
      return;
    }
    c.classList.remove('slot');
    const wrap = el('div', 'crtd-phone');
    const art = el('img');
    art.src = crtIconUrl(PIXEL_PHONE_ART, AMBER.hot);
    art.alt = '';
    const col = el('div', 'crtd-col');
    col.append(
      el('div', 'crtd-big', 'NO PHONE IN THE DOCK'),
      el('div', 'crtd-p', 'Dock your SpacePhone and it comes up here on the big screen. In its PLANS, LOAD INTO HELM hands a flight plan to this helm.'),
    );
    const btn = el('button', 'crtd-btn', '▸ DOCK PHONE');
    btn.type = 'button';
    btn.addEventListener('click', dock);
    col.append(btn, el('div', 'crtd-p crtd-dim', 'The dock under the screen works too. ⏏ or TAB takes it out again.'));
    wrap.append(art, col);
    c.append(wrap);
  };

  // ── LOCK ──
  const setSay = (text: string, bad = false) => {
    say = text;
    sayBad = bad;
  };

  const keypad = (onDone: () => void): HTMLDivElement => {
    const keys = el('div', 'hcrt-keys');
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'OK']) {
      const b = el('button', 'crtd-btn', k);
      b.type = 'button';
      b.dataset.key = k;
      b.addEventListener('click', () => pressKey(k, onDone));
      keys.append(b);
    }
    return keys;
  };
  let keyDone: (() => void) | null = null;
  const pressKey = (k: string, onDone: () => void) => {
    if (busy) return;
    if (k === 'CLR') typed = '';
    else if (k === 'OK') {
      onDone();
      return;
    } else if (typed.length < PIN_MAX) typed += k;
    renderApp();
  };

  const tryLogin = () => {
    if (busy) return;
    const pin = typed;
    typed = '';
    busy = true;
    setSay('CHECKING…');
    renderApp();
    void enterFlightPin(pin).then((answer) => {
      busy = false;
      if (answer.ok) {
        setSay('ACCESS GRANTED.');
        sync();
      } else {
        setSay(answer.why, true);
        renderApp();
      }
    });
  };

  const renderLogin = (c: HTMLDivElement) => {
    c.classList.remove('slot');
    keyDone = tryLogin;
    const wrap = el('div', 'hcrt-login');
    const img = el('img');
    img.src = crtIconUrl(PIXEL_ICONS.lock, AMBER.hot);
    img.alt = '';
    const col = el('div', 'crtd-col');
    const wait = pinWaitLeft();
    const shown = el('div', 'hcrt-pin', typed ? '●'.repeat(typed.length) : '_');
    const sayEl = el('div', `hcrt-say${sayBad ? ' bad' : ''}`, wait > 0 ? `TOO MANY TRIES. WAIT ${Math.ceil(wait / 1000)} S.` : say);
    col.append(
      el('div', 'crtd-big', 'FLIGHT COMPUTER LOCKED'),
      el('div', 'crtd-p', 'Type the PIN to fly this ship. The room owner gives it out.'),
      shown,
      sayEl,
    );
    wrap.append(img, col, keypad(tryLogin));
    c.append(wrap);
  };

  const startNewPin = () => {
    lockStep = 'new';
    typed = '';
    firstPin = '';
    setSay(`TYPE A NEW PIN: ${PIN_MIN} TO ${PIN_MAX} DIGITS. NEVER ONE YOU USE FOR ANYTHING REAL.`);
    renderApp();
  };

  const pinTyped = () => {
    if (busy) return;
    if (lockStep === 'new') {
      if (!pinShapeOk(typed)) {
        setSay(`A PIN IS ${PIN_MIN} TO ${PIN_MAX} DIGITS.`, true);
        typed = '';
        renderApp();
        return;
      }
      firstPin = typed;
      typed = '';
      lockStep = 'again';
      setSay('TYPE IT AGAIN.');
      renderApp();
      return;
    }
    if (lockStep === 'again') {
      if (typed !== firstPin) {
        lockStep = 'new';
        typed = '';
        firstPin = '';
        setSay('THE TWO DID NOT MATCH. TYPE A NEW PIN.', true);
        renderApp();
        return;
      }
      const pin = typed;
      typed = '';
      firstPin = '';
      busy = true;
      setSay('SETTING THE PIN…');
      renderApp();
      void setFlightPin(pin).then((why) => {
        busy = false;
        lockStep = 'show';
        setSay(why ?? 'PIN SET. IT IS A GAME LOCK: NEVER REUSE A REAL PIN.', why !== null);
        renderApp();
      });
    }
  };

  const renderLock = (c: HTMLDivElement) => {
    c.classList.remove('slot');
    const owner = ownsFlightComputer();
    const set = pinIsSet();
    const box = el('div', 'hcrt-lock');
    const head = el('div', 'hcrt-head');
    const img = el('img');
    img.alt = '';
    img.src = crtIconUrl(PIXEL_ICONS.lock, AMBER.hot);
    head.append(img, el('div', 'crtd-big', set ? 'LOCK · PIN SET' : 'LOCK · NO PIN'));
    box.append(head);
    box.append(el('div', 'crtd-p', lockSummary({ set, owner, granted: pilotGranted() })));
    if (set) {
      const rec = readPinRecord();
      if (rec?.t) box.append(el('div', 'crtd-p crtd-dim', `SET ${crtClock(new Date(rec.t))} ON ${new Date(rec.t).toISOString().slice(0, 10)}`));
    }
    if (owner && lockStep !== 'show') {
      keyDone = pinTyped;
      box.append(el('div', 'hcrt-pin', typed ? '●'.repeat(typed.length) : '_'));
      box.append(el('div', `hcrt-say${sayBad ? ' bad' : ''}`, say));
      const row = el('div', 'hcrt-row');
      row.append(keypad(pinTyped));
      const cancel = el('button', 'crtd-btn', '▸ CANCEL');
      cancel.type = 'button';
      cancel.addEventListener('click', () => {
        lockStep = 'show';
        typed = '';
        setSay('');
        renderApp();
      });
      row.append(cancel);
      box.append(row);
      c.append(box);
      return;
    }
    keyDone = null;
    const row = el('div', 'hcrt-row');
    const button = (label: string, onClick: () => void) => {
      const b = el('button', 'crtd-btn', label);
      b.type = 'button';
      b.addEventListener('click', onClick);
      row.append(b);
    };
    if (owner) {
      button(set ? '▸ CHANGE PIN' : '▸ SET A PIN', startNewPin);
      if (set) {
        button('▸ REMOVE PIN', () => {
          const why = clearFlightPin();
          setSay(why ?? 'PIN REMOVED. ONLY YOU CAN FLY THIS SHIP AGAIN.', why !== null);
          renderApp();
        });
      }
    } else if (pilotGranted()) {
      button('▸ LOG OUT', () => {
        logOutFlightComputer();
        setSay('LOGGED OUT.');
        sync();
      });
    }
    box.append(row);
    if (say) box.append(el('div', `hcrt-say${sayBad ? ' bad' : ''}`, say));
    box.append(backToSettings());
    c.append(box);
  };

  /** ◂ SETTINGS: from an option's page back to the icons. */
  const backToSettings = (): HTMLButtonElement => {
    const back = el('button', 'crtd-btn', '◂ SETTINGS');
    back.type = 'button';
    back.dataset.k = 'back';
    back.addEventListener('click', () => openSettings(null));
    return back;
  };

  /** SETTINGS ▸ REMOVE: the owner takes the CRT off this helm. */
  const renderRemove = (c: HTMLDivElement) => {
    keyDone = null;
    const owner = ownsFlightComputer();
    const box = el('div', 'hcrt-lock');
    const head = el('div', 'hcrt-head');
    const img = el('img');
    img.alt = '';
    img.src = crtIconUrl(PIXEL_ICONS.power, AMBER.hot);
    head.append(img, el('div', 'crtd-big', 'REMOVE'));
    box.append(head);
    box.append(el('div', 'crtd-p', owner
      ? 'TAKE THIS COMPUTER OFF THE HELM. ITS PANELS POP UP OVER THE ROOM AGAIN, AND THE PIN STAYS SET FOR WHEN A CRT GOES BACK ON.'
      : "ONLY THE ROOM'S OWNER CAN TAKE THIS COMPUTER OFF THE HELM."));
    if (owner) {
      const b = el('button', 'crtd-btn', '▸ TAKE THE CRT OFF THIS HELM');
      b.type = 'button';
      b.dataset.k = 'remove';
      b.addEventListener('click', () => {
        const why = setHelmCrt(deps.itemId, false);
        if (why) {
          setSay(why, true);
          renderApp();
        }
        // Otherwise the helm opens again as it was (sync).
      });
      box.append(b);
    }
    if (say) box.append(el('div', `hcrt-say${sayBad ? ' bad' : ''}`, say));
    box.append(backToSettings());
    c.append(box);
  };

  /** ⚙ SETTINGS: the computer's own options as icons, or one's page. */
  const renderSettings = (c: HTMLDivElement) => {
    c.classList.remove('slot');
    if (settingsPage === 'lock') {
      renderLock(c);
      return;
    }
    if (settingsPage === 'remove') {
      renderRemove(c);
      return;
    }
    keyDone = null;
    const box = el('div', 'hcrt-lock');
    box.append(el('div', 'crtd-big', 'SETTINGS'), el('div', 'crtd-p', 'This flight computer\u2019s options. Pick one.'));
    const grid = el('div', 'hcrt-opts');
    for (const o of HELM_SETTINGS_OPTIONS) {
      const b = el('button', 'hcrt-opt');
      b.type = 'button';
      b.dataset.k = o.id;
      b.title = o.blurb;
      const img = el('img');
      img.alt = '';
      img.src = crtIconUrl(PIXEL_ICONS[o.icon], AMBER.hot);
      b.append(img, el('span', '', o.label));
      b.addEventListener('click', () => openSettings(o.id));
      grid.append(b);
    }
    box.append(grid);
    c.append(box);
  };

  /** Open SETTINGS on `page` (null: its icons), the keys on its first button. */
  function openSettings(page: 'lock' | 'remove' | null): void {
    if (!open) return;
    settingsPage = page;
    lockStep = 'show';
    typed = '';
    setSay('');
    app = 'settings';
    renderApp();
    const first = appHost?.querySelector<HTMLElement>(page === null ? '.hcrt-opt' : '.crtd-btn:not([data-k="back"])')
      ?? appHost?.querySelector<HTMLElement>('[data-k="back"]');
    first?.focus({ preventScroll: true });
  }

  // ── The rail and the windows ──
  function renderRail(): void {
    if (rail) rail.hidden = !open;
    if (gearBtn) {
      gearBtn.hidden = !open;
      gearBtn.classList.toggle('on', app === 'settings');
      const img = gearBtn.querySelector('img');
      if (img) img.src = crtIconUrl(PIXEL_ICONS.settings, app === 'settings' ? AMBER.hot : AMBER.black);
    }
    for (const [id, b] of railBtns) {
      b.classList.toggle('on', id === app);
      const img = b.querySelector('img');
      const def = HELM_CRT_APPS.find((x) => x.id === id)!;
      if (img) img.src = crtIconUrl(PIXEL_ICONS[def.icon], id === app ? AMBER.black : AMBER.hot);
    }
  }

  /** What the tube shows for the app up (small lines in its window). */
  function tubeLines(): string[] {
    if (!open) return ['LOCKED', 'PIN NEEDED'];
    if (app === 'controls' && controlsApp) return controlsApp.tubeLines();
    if (app === 'settings') {
      if (settingsPage === 'lock') return ['LOCK', pinIsSet() ? 'PIN SET' : 'NO PIN', ownsFlightComputer() ? 'OWNER' : pilotGranted() ? 'PIN PILOT' : 'VISITOR'];
      if (settingsPage === 'remove') return ['REMOVE', 'TAKE THE CRT OFF'];
      return ['SETTINGS', HELM_SETTINGS_OPTIONS.map((o) => o.label).join(' · ')];
    }
    const rows = flightHost ? [...flightHost.querySelectorAll('#device-helm-pane div > span:first-child, #device-station-helm-pane div > span:first-child')] : [];
    const lines = rows.slice(0, 8).map((s) => `${(s.textContent ?? '').trim()} ${(s.nextElementSibling?.textContent ?? '').trim()}`.toUpperCase());
    return lines.length > 0 ? lines : ['FLIGHT'];
  }

  function paintTube(): void {
    const t = tube();
    if (!t) return;
    if (app === 'maps' && open) t.setApp('maps', paintMapsOnTube);
    else if (dockingApp && open) t.setApp('docking', dockingApp.paintTube);
    else t.setApp(open ? app : 'login', paintLinesApp(tubeLines()));
  }

  function renderApp(): void {
    if (!win || !appHost || !flightHost) return;
    ownerShown = ownsFlightComputer();
    renderRail();
    const def = HELM_CRT_APPS.find((x) => x.id === app) ?? HELM_CRT_APPS[0]!;
    if (titleText) titleText.textContent = open ? `${def.title}${def.id === 'phone' && docked ? ' · DOCKED' : ''}` : 'LOGIN';
    paintStatus();
    paintLed();
    const showFlight = open && app === 'flight';
    flightHost.hidden = !showFlight;
    appHost.hidden = showFlight;
    if (app !== 'phone' || !open) setDockedPhoneHidden(true);
    if (!open) {
      teardownApps();
      appHost.replaceChildren();
      renderLogin(appHost);
      paintTube();
      return;
    }
    if (app === 'flight') {
      teardownApps();
      appHost.replaceChildren();
      paintTube();
      return;
    }
    if (app === 'maps' && mapsApp) return;
    if (app === 'controls' && controlsApp) return;
    if (app === 'docking' && dockingApp) return;
    teardownApps();
    appHost.replaceChildren();
    appHost.classList.remove('slot');
    if (app === 'phone') renderPhoneLink(appHost);
    else if (app === 'maps') mapsApp = mountCrtMaps(appHost);
    else if (app === 'controls') controlsApp = mountHelmControls(appHost, { flightHost, goggles: putOnGoggles });
    else if (app === 'docking') dockingApp = mountHelmDocking(appHost, { flightHost, docking: deps.docking, ownsHere: deps.ownsHere });
    else if (app === 'settings') renderSettings(appHost);
    paintTube();
  }

  function teardownApps(): void {
    mapsApp?.unmount();
    mapsApp = null;
    controlsApp?.unmount();
    controlsApp = null;
    dockingApp?.unmount();
    dockingApp = null;
    appHost?.classList.remove('maps');
    keyDone = null;
  }

  const pick = (id: string) => {
    if (!open) return;
    if (id === 'settings') {
      openSettings(null);
      return;
    }
    lockStep = 'show';
    settingsPage = null;
    if (id === app) return;
    app = id;
    setSay('');
    renderApp();
  };

  /** The room changed under the computer: a PIN set or taken away, a grant
   *  begun or ended, the CRT taken off. */
  function sync(): void {
    if (!root) return;
    if (!helmHasCrt(deps.itemId)) {
      if (!reopening) {
        reopening = true;
        deps.reopen();
      }
      return;
    }
    const nowOpen = flightComputerOpen();
    if (nowOpen !== open) {
      open = nowOpen;
      typed = '';
      if (open) {
        app = 'flight';
        // Shown before it mounts: a station's helm puts the keys on its trim
        // stick as it mounts, and a hidden stick can't take them.
        renderApp();
        mountFlight();
        focusApp();
      } else {
        // Access ended (the PIN changed, say): the goggles come off too, or
        // their view would go on flying over the login.
        if (gogglesOn()) takeOffGoggles();
        if (docked) undockPhone();
        unmountFlight();
        lockStep = 'show';
      }
    }
    renderApp();
  }

  /** Esc: the docked phone's home screen takes the phone out; an app other
   *  than FLIGHT goes back to it; otherwise the helm lets go as usual. Digits
   *  and Enter type at a keypad. */
  const onKey = (e: KeyboardEvent) => {
    if (!root) return;
    // The goggles over the screen have the keys (Esc takes them off).
    if (gogglesWorn()) return;
    // Locked, Esc steps back from the helm, wherever focus sits: a phone
    // opened on the way here stays active behind the login (it can't dock),
    // and would otherwise take the Esc, from a text field of its own too.
    if (!open && e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      leave();
      return;
    }
    const target = e.target as HTMLElement | null;
    // A text field keeps its keys; a select (FLIGHT CONTROLS' destination)
    // keeps only ↑ ↓, so the app keys and Esc still work from it.
    const onSelect = target?.tagName === 'SELECT';
    if (target && !onSelect && isFormFieldTarget(target)) return;
    // 🔆 - and = turn the screen's brightness, as its first two knobs do: at
    // the login too, and in FLIGHT, where the arrows and WASD fly.
    if (crtBrightnessKey(e, crtScreenKey(deps.itemId, 'helm'))) return;
    // Locked: the login is all there is. No goggles, and no phone (it could
    // not dock, and an undocked phone hides behind the CRT and takes Esc).
    if (!open && (e.key.toLowerCase() === 'g' || e.key === 'Tab')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (keyDone && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pressKey(e.key, keyDone);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Enter') keyDone();
        else {
          typed = typed.slice(0, -1);
          renderApp();
        }
        return;
      }
    }
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    // [ and ] step through the apps: Tab is the phone's, and the arrows fly
    // and trim in FLIGHT.
    if (open && plain && (e.key === '[' || e.key === ']')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const ids = HELM_CRT_APPS.filter((a) => a.rail !== false).map((a) => a.id);
      const at = ids.indexOf(app);
      pick(ids[(at + (e.key === ']' ? 1 : -1) + ids.length) % ids.length]!);
      focusApp();
      return;
    }
    // In the other apps the arrows walk the rail and the app's buttons, as
    // at the desk, unless the stick has them.
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (onSelect && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
    if (step !== 0 && open && plain && !e.shiftKey && app !== 'flight' && !stickKeysTaken()) {
      const stops = focusStops();
      const here = stops.indexOf(document.activeElement as HTMLElement);
      const inside = here >= 0 || !document.activeElement || document.activeElement === document.body;
      if (inside && stops.length > 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const to = stops[here < 0 ? 0 : (here + step + stops.length) % stops.length]!;
        to.focus({ preventScroll: true });
        to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        return;
      }
    }
    if (e.key !== 'Escape') return;
    if (docked && app === 'phone') {
      const home = document.getElementById('phone-home-screen');
      if (!home?.classList.contains('active')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      eject();
      return;
    }
    if (open && app === 'settings' && settingsPage !== null) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openSettings(null);
      return;
    }
    if (open && app !== 'flight') {
      e.preventDefault();
      e.stopImmediatePropagation();
      pick('flight');
      focusApp();
      return;
    }
    // A docked phone stays active while hidden behind another app, so the
    // phone would take this Esc: step back from the helm here instead.
    if (docked) {
      e.preventDefault();
      e.stopImmediatePropagation();
      leave();
    }
  };

  /** What the arrows walk: the rail's apps and the open app's controls. */
  function focusStops(): HTMLElement[] {
    const stops: HTMLElement[] = [];
    if (gearBtn && !gearBtn.hidden) stops.push(gearBtn);
    if (rail && !rail.hidden) stops.push(...railBtns.values());
    if (appHost && !appHost.hidden) {
      for (const n of appHost.querySelectorAll<HTMLElement>('button, select')) {
        if ((n as HTMLButtonElement).disabled || n.hidden || n.offsetParent === null) continue;
        stops.push(n);
      }
    }
    return stops;
  }

  /** After a switch: the keys start on the app's first control. In FLIGHT
   *  a station's trim stick takes them (its arrows are its own, as on the
   *  bare helm); otherwise the rail's button holds them. */
  function focusApp(): void {
    if (app === 'flight') {
      const well = open ? flightHost?.querySelector<HTMLElement>('#sk-well') : null;
      (well ?? railBtns.get(app))?.focus({ preventScroll: true });
      return;
    }
    const inApp = focusStops().filter((n) => appHost?.contains(n));
    const first = inApp.find((n) => n.tagName === 'BUTTON') ?? inApp[0];
    (first ?? railBtns.get(app))?.focus({ preventScroll: true });
  }

  const onResize = () => placeDockedPhone();

  return {
    mount(host: HTMLElement): void {
      ensureStyles();
      void ensurePixelWebFont();
      installCrtCursor();
      clock = crtClock(new Date());
      open = flightComputerOpen();
      root = el('div', 'crtd');
      root.id = 'helm-crt-terminal';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-label', 'Flight computer');
      for (const type of ['pointerdown', 'mousedown', 'click', 'wheel'] as const) {
        root.addEventListener(type, (e) => e.stopPropagation());
      }
      root.addEventListener('click', (e) => { if (e.target === root) leave(); });

      const monitor = el('div', 'crtd-monitor');
      const glass = el('div', 'crtd-glass');
      const screen = el('div', 'crtd-screen');
      screen.dataset.crtBright = crtScreenKey(deps.itemId, 'helm');
      screen.dataset.crtMain = '';
      const bar = el('div', 'crtd-bar');
      bar.append(el('span', '', '■ FURLONG-DOS 3.1 · FLIGHT COMPUTER'));
      clockEl = el('span', '', clock);
      // ⚙ SETTINGS beside the clock, as at the desk: the PIN, and taking the
      // CRT off.
      gearBtn = el('button', 'crtd-gear');
      gearBtn.type = 'button';
      gearBtn.title = 'Settings: this flight computer\u2019s options';
      const gearImg = el('img');
      gearImg.alt = '';
      gearImg.src = crtIconUrl(PIXEL_ICONS.settings, AMBER.black);
      gearBtn.append(gearImg, el('span', '', 'SETTINGS'));
      gearBtn.addEventListener('click', () => openSettings(null));
      const barRight = el('div', 'crtd-bar-r');
      barRight.append(gearBtn, clockEl);
      bar.append(barRight);

      const body = el('div', 'crtd-body');
      rail = el('nav', 'crtd-rail');
      rail.setAttribute('aria-label', 'Apps');
      for (const a of HELM_CRT_APPS) {
        if (a.rail === false) continue;
        const b = el('button', 'crtd-app-btn');
        b.type = 'button';
        b.title = a.title;
        const img = el('img');
        img.alt = '';
        b.append(img, el('span', '', a.label));
        b.addEventListener('click', () => pick(a.id));
        railBtns.set(a.id, b);
        rail.append(b);
      }
      const main = el('div', 'crtd-main');
      win = el('div', 'crtd-window');
      const title = el('div', 'crtd-title');
      titleText = el('span');
      const boxes = el('div', 'crtd-boxes');
      boxes.append(el('span', 'crtd-box', '_'), el('span', 'crtd-box', '□'));
      const close = el('button', 'crtd-box close', '×');
      close.type = 'button';
      close.title = 'Step back from the helm';
      close.addEventListener('click', leave);
      boxes.append(close);
      title.append(titleText, boxes);
      flightHost = el('div', 'hcrt-flight');
      // Clicks in the helm's panels stay theirs (they stop at the panel).
      appHost = el('div', 'crtd-content hcrt-app');
      win.append(title, flightHost, appHost);
      main.append(win);
      body.append(rail, main);

      const status = el('div', 'crtd-status');
      statusLeft = el('b');
      status.append(statusLeft, el('span', '', 'TAB PHONE IN/OUT'), el('span', '', '[ ] APPS'), el('span', '', 'ESC BACK'));
      screen.append(bar, body, status);
      glass.append(screen);

      const chin = el('div', 'crtd-chin');
      // 🔆 The first knob turns the picture down, the second up (crtBrightness.ts).
      chin.append(crtBrightnessKnob(deps.itemId, 'helm', -1), crtBrightnessKnob(deps.itemId, 'helm', 1), el('div', 'crtd-knob'));
      dockBtn = el('button', 'crtd-dock');
      dockBtn.type = 'button';
      const slot = el('div', 'crtd-slot');
      slot.append(el('div', 'ph'));
      dockBtn.append(el('span', 'crtd-lamp'), slot, el('span', '', 'DOCK ⏏'));
      dockBtn.addEventListener('click', () => (docked ? eject() : dock()));
      const goggles = el('button', 'hcrt-goggles');
      goggles.type = 'button';
      goggles.title = 'Put on the flight goggles: a red outside view of the craft with its HUD [G]';
      goggles.append(el('i'), el('span', '', 'GOGGLES'));
      goggles.addEventListener('click', () => {
        // Locked: the login is all there is, the goggles' HUD too.
        if (open) putOnGoggles();
      });
      led = el('div', 'crtd-led');
      const power = el('button', 'crtd-power');
      power.type = 'button';
      power.title = 'Step back from the helm';
      power.append(el('i'), el('span', '', 'POWER'));
      power.addEventListener('click', leave);
      chin.append(dockBtn, goggles, led, power);
      monitor.append(glass, chin);
      root.append(monitor);
      host.appendChild(root);
      document.body.classList.add('crt-desk-open', 'helm-crt-open');
      unpark = parkCrtCursor(screen);

      if (open) mountFlight();
      docked = open && isPhoneDocked();
      showDock();
      renderApp();
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', onResize);
      watchPhone();
      unwatch = subscribeFlightComputer(sync);
      showCrtBrightness(root);
      unBright = subscribeBrightness(() => {
        if (root) showCrtBrightness(root);
      });
      focusApp();
    },

    unmount(): void {
      unwatch?.();
      unBright?.();
      unBright = null;
      clearCrtPhoneBrightness();
      unwatch = null;
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      phoneWatch?.disconnect();
      phoneWatch = null;
      const leaving = root;
      root = null;
      if (docked) undockPhone();
      teardownApps();
      unmountFlight();
      tube()?.setApp(null);
      tube()?.setDocked(false);
      leaving?.remove();
      document.body.classList.remove('crt-desk-open', 'helm-crt-open');
      removeCrtCursor();
      unpark?.();
      unpark = null;
      win = null;
      flightHost = null;
      appHost = null;
      rail = null;
      railBtns.clear();
      gearBtn = null;
      settingsPage = null;
    },

    update(dt: number): void {
      if (firstFrame) {
        firstFrame = false;
        // The CRT came off while the player walked up: open the bare helm.
        if (!helmHasCrt(deps.itemId) || flightComputerOpen() !== open) sync();
        if (!root) return;
      }
      flightUI?.update(dt);
      controlsApp?.update(dt);
      dockingApp?.update(dt);
      const now = crtClock(new Date());
      if (now !== clock) {
        clock = now;
        if (clockEl) clockEl.textContent = clock;
        paintLed();
      }
      if (docked) placeDockedPhone();
      // The login's wait counts down, a second at a time.
      const wait = open ? 0 : Math.ceil(pinWaitLeft() / 1000);
      if (wait !== waitShown) {
        waitShown = wait;
        renderApp();
      }
      tubeT += dt;
      if (tubeT >= 1) {
        tubeT = 0;
        // Who owns the room can change with no record of ours changing (the
        // room's owner resolved, a deed handed over), and a helm taken away
        // ends a grant: look again each second.
        if (flightComputerOpen() !== open) sync();
        // With no PIN the computer stays open either way, but SETTINGS and
        // the status line follow the deed (SET A PIN, REMOVE, OWNER).
        else if (ownsFlightComputer() !== ownerShown) renderApp();
        if (app !== 'maps') paintTube();
      }
    },
  };
}

/**
 * 🖥 A helm with no CRT yet: its own panels, plus, for the room's owner, an
 * 🖥 INSTALL CRT COMPUTER button beside the goggles' that puts one on the
 * console and opens the helm again on it. Anyone at the helm when the CRT
 * goes on (the owner elsewhere, or a peer's record arriving) gets the CRT
 * the same way.
 */
export function withCrtInstall(inner: DeviceUI, itemId: string, reopen: () => void): DeviceUI {
  let button: HTMLButtonElement | null = null;
  let unwatch: (() => void) | null = null;
  let reopening = false;
  const again = () => {
    if (reopening) return;
    reopening = true;
    reopen();
  };
  return {
    mount(host: HTMLElement): void {
      inner.mount(host);
      reopening = false;
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'helm-crt-install-btn';
      button.textContent = '🖥 INSTALL CRT COMPUTER';
      button.title = 'Put a FURLONG-DOS computer on this helm: its panels move onto the screen, with FLIGHT CONTROLS and an optional PIN';
      button.style.cssText = "position:absolute; top:14px; right:224px; pointer-events:auto; padding:7px 14px; border-radius:18px; border:1px solid #ffb000; background:rgba(26,16,0,0.92); color:#ffb000; font-family:'SF Mono','Monaco','Consolas',monospace; font-size:11px; font-weight:800; letter-spacing:1px; cursor:pointer; box-shadow:0 0 14px rgba(255,176,0,0.3), 0 6px 24px rgba(0,0,0,0.8);";
      button.style.display = ownsFlightComputer() ? '' : 'none';
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        const why = setHelmCrt(itemId, true);
        if (why) {
          if (button) button.textContent = `🖥 ${why.toUpperCase()}`;
          return;
        }
        again();
      });
      host.appendChild(button);
      unwatch = subscribeFlightComputer(() => {
        if (helmHasCrt(itemId)) again();
      });
    },
    unmount(): void {
      unwatch?.();
      unwatch = null;
      button?.remove();
      button = null;
      inner.unmount();
    },
    update(dt: number): void {
      // A CRT put on while the player walked up: open it instead.
      if (button && helmHasCrt(itemId)) {
        again();
        return;
      }
      inner.update(dt);
      // Room ownership can change while standing here (an edit mode left).
      if (button) {
        const shown = ownsFlightComputer() ? '' : 'none';
        if (button.style.display !== shown) button.style.display = shown;
      }
    },
  };
}
