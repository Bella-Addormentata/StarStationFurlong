/**
 * 🖥 The retro computer desk's terminal (Dorkmo 2026-12-19): "a retro CRT
 * look with an orangeish theme … a phone dock to access phone info on the
 * large screen. Full screen apps will eventually include video chat, market
 * trading and chat rooms. Should have a pixelated vibe."
 *
 * Stepping up to the desk brings the monitor up full screen over the focus
 * view: a cream CRT whose curved amber screen runs FURLONG-DOS in the desk's
 * own pixel font (pixelFont.ts, as a web font through pixelWebFont.ts), with
 * scanlines, glow and a vignette; on its chin three knobs, the phone dock, a
 * red dot-matrix readout and the power button.
 *
 * Apps run full screen, one at a time, picked from the rail on the left
 * (CRT_DESK_APPS in crtDeskBuild.ts). MAPS shows the solar system on an
 * isometric grid and the known galaxy (crtMapsApp.ts). CHAT ROOMS is the
 * module's own chat, the lobby, the player's own chat rooms and their
 * friends (crtChatApp.ts). PHONE LINK is the dock's: dock the SpacePhone and
 * the phone itself, every app on it, comes up on the big screen
 * (phoneDock.ts). VIDEO CHAT is a camera check through the webcam, once it
 * stands on the desk (crtVideoApp.ts); BUILD lists the modules being built
 * on the station (crtBuildApp.ts); GAMES has SNAKE (crtGamesApp.ts).
 * MARKET has what players sell and look for (crtMarketApp.ts). Each app is one
 * entry in CRT_DESK_APPS and one mount below. ⚙ SETTINGS on
 * the bar opens the desk computer's options as icons, LOCK (the drawer's
 * lock) first (crtSettingsApp.ts). Its PROGRAMS page says which of the apps
 * are on this computer, and so on the rail (deskRail); the first of them is
 * what the terminal starts with (deskHome).
 *
 * DESK on the chin steps the terminal aside for the desk itself: the camera
 * rises over it, the top drawer slides open, and a click picks an item up
 * (the monitor, keyboard, trackball, webcam, headphones or the second
 * monitor) and another puts it down on the desk, or away in the drawer
 * (deskItems.ts, shared through deskGearDoc.ts). Anyone may; the room's
 * owner can lock the drawer, and then only they open it.
 *
 * With the second monitor on the desk, a copy of its picture stands beside
 * the big screen, on the side the monitor stands, and SHOW on its chin picks
 * what it shows (crtScreen2.ts).
 *
 * Over the glass, and over the docked phone, the mouse is a pixel pointer
 * (crtCursor.ts); on the cream case it is the ordinary one.
 *
 * 🪟 In the room (crtGlass.ts, Dorkmo 2026-12-21: "the monitors are readable
 * and usable while simply looking at them in the 3d game, sort of liek craps
 * and routllete"): the terminal is drawn onto the big monitor's own glass,
 * the room round it, the small monitors showing their own pictures (a click
 * on one steps it to its next), the chin's buttons in a bar at the foot of
 * the window, and the wheel zooms the view. FULL SCREEN on that bar puts the
 * terminal over the whole window as before, the small monitors beside it.
 *
 * Keys: Esc on the docked phone's home screen takes the phone out; Esc with
 * no phone in the dock steps back from the desk, as at every device. Tab
 * puts the phone away as always, which takes it out of the dock.
 */

import * as THREE from 'three';
import type { DeviceUI } from './devices';
import { FOCUS_FOV, deviceFocus } from './deviceFocus';
import { CRT_DESK_APPS, CRT_DESK_SETTINGS, CRT_DESK_DRAWER_EYE, CRT_DESK_DRAWER_LOOK, deskHome, deskPrograms, deskRail, type CrtDeskHandle, type DeskKnob } from './crtDeskBuild';
import { AMBER, CRT_SCREEN_H, CRT_SCREEN_W, crtClock } from './crtDeskScreen';
import { PIXEL_ICONS, PIXEL_PHONE_ART, drawPixelIcon, type PixelIcon } from './pixelFont';
import { PIXEL_FONT_FAMILY, ensurePixelWebFont } from './pixelWebFont';
import { dockPhone, isPhoneDocked, placeDockedPhone, setDockFrame, setDockedPhoneHidden, undockPhone, type DockFrame } from './phoneDock';
import { deskView, glassLayoutWidth, quadMatrix3d, setDeskView, unapplyMatrix3d, type DeskView, type PagePoint } from './crtGlass';
import { isFormFieldTarget } from './typingFocus';
import { installCrtCursor, parkCrtCursor, removeCrtCursor } from './crtCursor';
import { mountCrtMaps, paintMapsOnTube, type CrtMapsApp } from './crtMapsApp';
import { mountCrtChat, paintChatOnTube, type CrtChatApp } from './crtChatApp';
import { mountCrtVideo, paintCallOnTube, paintVideoOnTube, type CrtVideoApp } from './crtVideoApp';
import { foxEditorOpen } from './foxEditor';
import { mountCrtBuild, paintBuildOnTube, type BuildDesk, type CrtBuildApp } from './crtBuildApp';
import { mountCrtGames, paintGamesOnTube, type CrtGamesApp } from './crtGamesApp';
import { mountCrtMarket, paintMarketOnTube, type CrtMarketApp } from './crtMarketApp';
import { mountCrtKnit, paintKnitOnTube, type CrtKnitApp } from './crtKnitApp';
import { mountCrtSew, paintSewOnTube, type CrtSewApp } from './crtSewApp';
import type { Named } from './crates';
import { mountCrtType, paintTypeOnTube, type CrtTypeApp } from './crtTypeApp';
import { mountCrtSettings, paintSettingsOnTube, type CrtSettingsApp } from './crtSettingsApp';
import { deskHasWebcam, mayLockDrawers, mayUseDrawer, readDeskPlaces, setDeskPlace, subscribeDeskGear } from './deskGearDoc';
import { ITEM_NAME, ITEM_STORE, SMALL_MONITORS, deskPress, isSmallMonitor, standsAt, wrongStoreText, type DeskItem, type SmallMonitor } from './deskItems';
import { DISPLAY_NUMBER, SCREEN2_LABEL, displayMode, nextDisplayMode, registerScreen2Painter, subscribeDisplays } from './crtScreen2';
import {
  brightnessFactor, brightnessLevel, brightnessPercent, crtScreenKey, knobTurn, stepBrightness, subscribeBrightness,
  type CrtRole, type CrtScreenKey,
} from './crtBrightness';
import { paintScreen2Image } from './crtScreen2Image';
import { paintFuelDisplay, paintRadarDisplay, paintTrajectoryDisplay, type FlightTrack } from './crtFlightDisplays';
import { readCockpitFlight } from './flightGoggles';
import type { GoggleHudData } from './goggleHud';

// The small monitors can show the map or the chat whatever the big screen is running.
registerScreen2Painter('maps', paintMapsOnTube);
registerScreen2Painter('chat', paintChatOnTube);
registerScreen2Painter('call', paintCallOnTube);
registerScreen2Painter('market', paintMarketOnTube);
registerScreen2Painter('image', paintScreen2Image);

// ⛽🛰📡 The craft's flight systems (crtFlightDisplays.ts), read as the helm
// reads them: one look at the sky a quarter second however many monitors
// show them, the other craft round it only while a RADAR has asked lately.
let flightRead: { at: number; contacts: boolean; figures: GoggleHudData | null; track: FlightTrack | null } | null = null;
let radarAskedAt = -Infinity;
function flightNow(contacts = false): { figures: GoggleHudData | null; track: FlightTrack | null } {
  const now = Date.now();
  if (contacts) radarAskedAt = now;
  const want = now - radarAskedAt < 1000 && now >= radarAskedAt;
  if (!flightRead || now - flightRead.at > 250 || now < flightRead.at || (want && !flightRead.contacts)) {
    flightRead = { at: now, contacts: want, ...readCockpitFlight(now, { contacts: want }) };
  }
  return flightRead;
}
registerScreen2Painter('fuel', (ctx, rect) => paintFuelDisplay(ctx, rect, flightNow().figures));
registerScreen2Painter('trajectory', (ctx, rect) => {
  const f = flightNow();
  paintTrajectoryDisplay(ctx, rect, f.figures, f.track);
});
registerScreen2Painter('radar', (ctx, rect) => paintRadarDisplay(ctx, rect, flightNow(true).track));

export interface CrtDeskUIDeps {
  itemId: string;
  /** The desk's 3D piece: its tube shows the app, its dock the phone. */
  handle: CrtDeskHandle | null;
  /** 🏗️ The room and its doors, for BUILD. */
  builds: { desk: BuildDesk | null; roomId(): string };
  /** ✉️ Who is in this room, and the player's friends, for TYPE. */
  people(): readonly Named[];
}

// ── Styles ───────────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-desk-styles';
const FONT = `'${PIXEL_FONT_FAMILY}', 'SF Mono', Monaco, Consolas, monospace`;

/** The scanlines and the phosphor glow, shared by the screen and the docked phone. */
const SCANLINES = 'repeating-linear-gradient(to bottom, rgba(0,0,0,0.24) 0px, rgba(0,0,0,0.24) 1px, transparent 1px, transparent 3px)';
/** A small monitor's picture glows amber past its edge (a filter, kept when
 *  its knobs dim it: showCrtBrightness). */
const SIDE_GLOW = 'drop-shadow(0 0 4px rgba(255,140,40,0.45))';

const CSS = `
.crtd { position: fixed; inset: 0; pointer-events: auto; display: flex; align-items: center; justify-content: center;
  background: radial-gradient(ellipse at 50% 45%, rgba(10,6,3,0.35) 0%, rgba(6,4,2,0.82) 70%);
  font-family: ${FONT}; font-size: 20px; line-height: 1; user-select: none; }
.crtd * { box-sizing: border-box; }
.crtd { --room: 97vw; }
.crtd.two { --room: calc(97vw - 322px); gap: 22px; }
.crtd.two.both { --room: calc(97vw - 2 * 262px); }
.crtd-monitor { position: relative; display: flex; flex-direction: column;
  width: min(var(--room), calc(95vh * 1.45)); height: min(95vh, calc(var(--room) / 1.45));
  padding: 1.6% 2.2% 0; border-radius: 28px 28px 20px 20px;
  background: linear-gradient(180deg, #e6dcc1 0%, #d8ceb2 55%, #c6bb9d 100%);
  box-shadow: inset 0 3px 0 #f4ecd6, inset 0 -8px 0 #a99e80, inset 6px 0 0 #ddd3b8, inset -6px 0 0 #b9ae90, 0 30px 90px rgba(0,0,0,0.65); }
.crtd-glass { flex: 1; min-height: 0; padding: 14px; border-radius: 34px / 40px;
  background: #0a0502; box-shadow: inset 0 0 0 5px #b3a88a, inset 0 0 0 9px #8f856a, inset 0 0 40px #000; }
.crtd-screen { position: relative; height: 100%; display: flex; flex-direction: column; overflow: hidden;
  border-radius: 26px / 32px; color: ${AMBER.hot};
  background: radial-gradient(ellipse at 50% 42%, #331a06 0%, #1d0e03 58%, #0d0601 100%);
  text-shadow: 0 0 6px rgba(255,140,40,0.55), 0 0 1px rgba(255,190,110,0.8); }
.crtd-screen::before { content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 5; background: ${SCANLINES}; }
.crtd-screen::after { content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 6;
  background: radial-gradient(ellipse at 50% 50%, transparent 58%, rgba(0,0,0,0.6) 100%),
    linear-gradient(155deg, rgba(255,240,210,0.07) 0%, transparent 35%);
  animation: crtd-flicker 4s steps(40) infinite; }
@keyframes crtd-flicker { 0%, 100% { opacity: 1; } 47% { opacity: 0.94; } 50% { opacity: 1; } 73% { opacity: 0.97; } }
.crtd-bar { display: flex; align-items: center; justify-content: space-between; height: 30px; padding: 0 14px; flex: none;
  background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; }
.crtd-body { flex: 1; min-height: 0; display: flex; }
.crtd-rail { width: 104px; flex: none; display: flex; flex-direction: column; gap: 8px; padding: 12px 8px;
  border-right: 2px solid ${AMBER.dim}; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.crtd-rail > .crtd-app-btn { flex: none; }
.crtd-app-btn { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px 2px 6px;
  background: transparent; border: 2px solid transparent; color: ${AMBER.hot}; font: inherit; cursor: pointer; text-shadow: inherit; }
.crtd-app-btn:hover, .crtd-app-btn:focus-visible { border-color: ${AMBER.mid}; outline: none; }
.crtd-app-btn.on { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; }
.crtd-app-btn.later { color: ${AMBER.mid}; }
.crtd-app-btn[hidden] { display: none; }
.crtd-app-btn img { width: 48px; height: 48px; image-rendering: pixelated; }
.crtd-main { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 12px; }
.crtd-window { flex: 1; min-height: 0; display: flex; flex-direction: column; border: 2px solid ${AMBER.mid}; background: rgba(18,8,1,0.55); }
.crtd-title { display: flex; align-items: center; justify-content: space-between; height: 30px; padding: 0 6px 0 10px; flex: none;
  background: ${AMBER.mid}; color: ${AMBER.black}; text-shadow: none; }
.crtd-boxes { display: flex; gap: 6px; }
.crtd-box { width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; padding: 0;
  border: 2px solid ${AMBER.black}; background: ${AMBER.hot}; color: ${AMBER.black}; font: inherit; font-size: 20px; cursor: default; }
.crtd-box.close { cursor: pointer; }
.crtd-box.close:hover, .crtd-box.close:focus-visible { background: ${AMBER.black}; color: ${AMBER.hot}; border-color: ${AMBER.hot}; outline: none; }
.crtd-content { position: relative; flex: 1; min-height: 0; overflow: auto; padding: 20px; }
.crtd-content.slot { padding: 0; overflow: hidden; }
.crtd-bar-r { display: flex; align-items: center; gap: 14px; }
.crtd-gear { display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 8px; font: inherit; font-size: 16px; cursor: pointer;
  background: transparent; color: ${AMBER.black}; border: 2px solid ${AMBER.black}; text-shadow: none; }
.crtd-gear img { width: 16px; height: 16px; image-rendering: pixelated; }
.crtd-gear:hover, .crtd-gear:focus-visible, .crtd-gear.on { background: ${AMBER.black}; color: ${AMBER.hot}; outline: none; }
.crtd-status { display: flex; align-items: center; gap: 28px; height: 30px; padding: 0 14px; flex: none;
  border-top: 2px solid ${AMBER.dim}; color: ${AMBER.mid}; }
.crtd-status b { color: ${AMBER.hot}; font-weight: normal; }
.crtd-btn { font: inherit; font-size: 20px; padding: 8px 14px; cursor: pointer; background: transparent;
  color: ${AMBER.white}; border: 2px solid ${AMBER.hot}; text-shadow: inherit; }
.crtd-btn:hover, .crtd-btn:focus-visible { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; outline: none; }
.crtd-big { font-size: 40px; color: ${AMBER.white}; }
.crtd-dim { color: ${AMBER.mid}; }
.crtd-p { line-height: 1.5; max-width: 36em; }
.crtd-blink { animation: crtd-blink 1s steps(1) infinite; }
@keyframes crtd-blink { 50% { opacity: 0; } }
.crtd-phone { display: flex; gap: 36px; align-items: center; height: 100%; padding: 10px 20px; }
.crtd-phone img { width: 144px; height: 240px; image-rendering: pixelated; flex: none; }
.crtd-col { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
.crtd-later { display: flex; flex-direction: column; gap: 20px; align-items: flex-start; padding: 10px 20px; }
.crtd-later img { width: 96px; height: 96px; image-rendering: pixelated; }
.crtd-chin { flex: none; height: 9%; min-height: 54px; display: flex; align-items: center; gap: 2.4%; padding: 0 3% 0 4%; }
/* A narrower monitor (the small ones beside it, or a small window): the
   chin's buttons keep their room; the knob that turns nothing gives way and
   the brightness knobs, the dock's slot and the readout come smaller. */
.crtd-monitor { container-type: inline-size; }
@container (max-width: 900px) {
  .crtd-chin { gap: 10px; padding: 0 12px; }
  .crtd-chin .crtd-knob:not(.turns) { display: none; }
  .crtd-chin .crtd-knob.turns { width: 26px; height: 26px; }
  .crtd-chin .crtd-knob.turns::after { left: 11px; top: 3px; width: 4px; height: 9px; transform-origin: 2px 10px; }
  .crtd-chin .crtd-slot { width: 46px; }
  .crtd-chin .crtd-slot .ph { left: 1px; }
  .crtd-chin .crtd-led { font-size: 16px; }
}
/* A phone-wide window: the buttons take a second row rather than run off the side. */
@container (max-width: 640px) {
  .crtd-chin { flex-wrap: wrap; justify-content: center; height: auto; gap: 6px 10px; padding: 6px 8px; }
  .crtd-chin .crtd-led { margin-left: 0; }
}
.crtd-knob { width: 34px; height: 34px; border-radius: 50%; flex: none;
  background: radial-gradient(circle at 38% 35%, #f1e9d3 0%, #cfc5a8 45%, #9e9478 100%);
  box-shadow: 0 2px 3px rgba(0,0,0,0.35), inset 0 -2px 2px rgba(0,0,0,0.2); position: relative; }
.crtd-knob::after { content: ''; position: absolute; left: 15px; top: 4px; width: 4px; height: 12px; background: #6b6250;
  transform-origin: 2px 13px; transform: rotate(var(--knob-turn, 0deg)); }
/* 🔆 The first two knobs turn the brightness (crtBrightness.ts). */
button.crtd-knob { padding: 0; border: 0; font: inherit; cursor: pointer; }
button.crtd-knob:focus-visible { outline: 2px dashed #6b6250; outline-offset: 3px; }
.crtd-dock { display: flex; align-items: center; gap: 10px; padding: 6px 12px; cursor: pointer; font: inherit; font-size: 10px;
  color: #5b523f; background: #cfc5a8; border: 2px solid #a99e80; border-radius: 6px; box-shadow: inset 0 2px 0 #e6dcc1; }
.crtd-dock:hover, .crtd-dock:focus-visible { border-color: #6b6250; outline: none; }
.crtd-slot { position: relative; width: 70px; height: 14px; border-radius: 3px; background: #0b0b0c; box-shadow: inset 0 2px 3px #000; }
.crtd-slot .ph { position: absolute; left: 13px; bottom: 6px; width: 44px; height: 30px; border-radius: 4px 4px 0 0;
  background: #24272c; border: 2px solid #3a3e44; display: none; }
.crtd-slot .ph::after { content: ''; position: absolute; inset: 3px 4px 4px; background: #f29a2e; box-shadow: 0 0 8px #f29a2e; }
.crtd-dock.in .crtd-slot .ph { display: block; }
.crtd-lamp { width: 8px; height: 8px; border-radius: 50%; background: #ff2a10; box-shadow: 0 0 6px #ff2a10; }
.crtd-dock.in .crtd-lamp { background: #3cff50; box-shadow: 0 0 6px #3cff50; }
.crtd-led { margin-left: auto; padding: 6px 10px; border-radius: 4px; background: #1a0202; border: 3px solid #2d241f;
  color: #ff3a1c; font-size: 20px; line-height: 1.1; text-shadow: 0 0 6px rgba(255,50,20,0.8); white-space: pre; }
.crtd-power { display: flex; align-items: center; gap: 8px; font: inherit; font-size: 10px; color: #5b523f; cursor: pointer;
  background: #cfc5a8; border: 2px solid #a99e80; border-radius: 6px; padding: 8px 10px; }
.crtd-power:hover, .crtd-power:focus-visible { border-color: #6b6250; outline: none; }
.crtd-power i { width: 10px; height: 10px; border-radius: 50%; background: #ffb347; box-shadow: 0 0 8px #ff8a20; }
.crtd-drawer-btn { display: flex; align-items: center; gap: 8px; padding: 8px 12px; cursor: pointer; font: inherit; font-size: 10px;
  color: #5b523f; background: #cfc5a8; border: 2px solid #a99e80; border-radius: 6px; box-shadow: inset 0 2px 0 #e6dcc1; }
.crtd-drawer-btn:hover, .crtd-drawer-btn:focus-visible { border-color: #6b6250; outline: none; }
.crtd-drawer-btn i { width: 26px; height: 6px; border-radius: 2px; background: #6b6250; box-shadow: inset 0 -2px 0 #4a4436; }
/* 🖥🖥 The small monitors beside the big screen (crtScreen2.ts), standing on
   the same desk, on the side each stands: a column each side, a stacked one
   above the one it stands on, the column's foot level with the big one's. */
.crtd-side { display: none; flex: none; flex-direction: column; gap: 12px;
  align-self: flex-end; margin-bottom: calc(50vh - min(95vh, calc(var(--room) / 1.45)) / 2); }
.crtd-side.on { display: flex; }
.crtd-side.left { order: -1; }
.crtd-side-unit { display: flex; flex-direction: column; width: 300px; padding: 14px 14px 0;
  border-radius: 18px 18px 12px 12px;
  background: linear-gradient(180deg, #e6dcc1 0%, #d8ceb2 55%, #c6bb9d 100%);
  box-shadow: inset 0 3px 0 #f4ecd6, inset 0 -6px 0 #a99e80, inset 4px 0 0 #ddd3b8, inset -4px 0 0 #b9ae90, 0 24px 60px rgba(0,0,0,0.6); }
.crtd.both .crtd-side-unit { width: 240px; padding: 10px 10px 0; }
.crtd.both .crtd-side-glass canvas { width: 204px; height: 153px; }
.crtd-side.many .crtd-side-unit { width: 200px; padding: 8px 8px 0; }
.crtd-side.many .crtd-side-glass canvas { width: 168px; height: 126px; }
.crtd-side.many .crtd-side-chin { height: 34px; }
/* A column never runs above the window: past its height it scrolls. */
.crtd-side.many { max-height: calc(50vh + min(95vh, calc(var(--room) / 1.45)) / 2 - 8px); overflow-y: auto; }
.crtd-side-glass { position: relative; padding: 8px; border-radius: 20px / 24px; background: #0a0502;
  box-shadow: inset 0 0 0 4px #b3a88a, inset 0 0 0 7px #8f856a, inset 0 0 30px #000; }
.crtd-side-glass canvas { display: block; width: 256px; height: 192px; margin: 0 auto; image-rendering: pixelated;
  border-radius: 6px / 8px; filter: ${SIDE_GLOW}; }
.crtd-side-glass::after { content: ''; position: absolute; inset: 8px; pointer-events: none; border-radius: 6px / 8px;
  background: ${SCANLINES.replace(/1px/g, '0.5px').replace(/3px/g, '1.5px')},
    radial-gradient(ellipse at 50% 50%, transparent 60%, rgba(0,0,0,0.55) 100%); }
.crtd-side-chin { display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 4px; }
.crtd-side-chin .crtd-knob { width: 24px; height: 24px; }
.crtd-side-chin .crtd-knob::after { left: 10px; top: 3px; width: 3px; height: 8px; transform-origin: 2px 9px; }
.crtd-show { margin-left: auto; display: flex; align-items: center; gap: 8px; padding: 6px 10px; cursor: pointer; font: inherit; font-size: 10px;
  color: #5b523f; background: #cfc5a8; border: 2px solid #a99e80; border-radius: 6px; box-shadow: inset 0 2px 0 #e6dcc1; }
.crtd-show:hover, .crtd-show:focus-visible { border-color: #6b6250; outline: none; }
.crtd-side-lamp { width: 8px; height: 8px; border-radius: 50%; background: #ffb347; box-shadow: 0 0 6px #ff8a20; }
/* A narrower window: both columns take the small units; narrower still, the
   big screen keeps the whole width (SETTINGS ▸ DISPLAYS still picks what
   each small one shows). A short window: small units, and a column taller
   than the window scrolls. */
@media (max-width: 1180px) {
  .crtd.two.both { --room: calc(97vw - 2 * 222px); }
  .crtd.both .crtd-side-unit { width: 200px; padding: 8px 8px 0; }
  .crtd.both .crtd-side-glass canvas { width: 168px; height: 126px; }
  .crtd.both .crtd-side-chin { height: 34px; }
}
@media (max-width: 1000px) {
  .crtd .crtd-side.on { display: none; }
  .crtd.two, .crtd.two.both { --room: 97vw; }
}
@media (max-height: 700px) {
  .crtd .crtd-side .crtd-side-unit { width: 200px; padding: 8px 8px 0; }
  .crtd .crtd-side .crtd-side-glass canvas { width: 168px; height: 126px; }
  .crtd .crtd-side .crtd-side-chin { height: 34px; }
  .crtd-side { max-height: calc(50vh + min(95vh, calc(var(--room) / 1.45)) / 2 - 8px); overflow-y: auto; }
}
/* 🪟 In the room (crtGlass.ts): no cream case and no curtain over the room.
   The root is the room's pointer layer; the terminal is laid out at its own
   size and drawn onto the big monitor's glass by a transform; the chin's
   buttons wait in a bar at the foot of the window; the small monitors are
   the room's own. */
.crtd.glass { display: block; background: none; }
.crtd.glass .crtd-monitor { display: contents; }
.crtd.glass .crtd-glass { position: absolute; left: 0; top: 0; flex: none; padding: 0; border-radius: 0;
  background: none; box-shadow: none; transform-origin: 0 0; visibility: hidden; }
.crtd.glass:not(.drawer-view) .crtd-glass.on { visibility: visible; }
.crtd.glass .crtd-screen { border-radius: 3.5% / 5%; }
.crtd.glass .crtd-bar > span:first-child { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; }
.crtd.glass .crtd-bar-sub { display: none; }
.crtd.glass .crtd-status { gap: 18px; white-space: nowrap; overflow: hidden; }
.crtd.glass .crtd-side, .crtd.glass .crtd-parked { display: none !important; }
.crtd.glass .crtd-chin { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); height: auto; min-height: 0;
  gap: 12px; padding: 8px 12px; background: rgba(34,26,14,0.9); border: 2px solid #8f856a; border-radius: 10px;
  box-shadow: 0 10px 30px rgba(0,0,0,0.5);
  /* A phone-wide window: the bar stays inside it and its buttons take a second row. */
  box-sizing: border-box; width: max-content; max-width: calc(100vw - 16px); flex-wrap: wrap; justify-content: center; }
.crtd.glass .crtd-chin .crtd-knob { display: none; }
.crtd.glass .crtd-led { margin-left: 0; font-size: 16px; }
.crtd-view { display: flex; align-items: center; gap: 8px; padding: 8px 12px; cursor: pointer; font: inherit; font-size: 10px;
  color: #5b523f; background: #cfc5a8; border: 2px solid #a99e80; border-radius: 6px; box-shadow: inset 0 2px 0 #e6dcc1; }
.crtd-view:hover, .crtd-view:focus-visible { border-color: #6b6250; outline: none; }
.crtd-room-tip { position: fixed; z-index: 3; display: none; padding: 6px 10px; pointer-events: none;
  max-width: calc(100vw - 16px); box-sizing: border-box; white-space: normal; overflow-wrap: anywhere;
  font-family: ${FONT}; font-size: 16px; line-height: 1.2; color: ${AMBER.hot}; background: rgba(18,8,1,0.92);
  border: 2px solid ${AMBER.mid}; text-shadow: 0 0 6px rgba(255,140,40,0.55); }
.crtd-room-tip.on { display: block; }
/* 🗄 The DESK view: the room's own 3D desk, the drawer open, a pointer layer over it. */
.crtd.drawer-view { visibility: hidden; }
.crtd-capture { position: absolute; inset: 0; pointer-events: auto; background: transparent; touch-action: none; }
.crtd-drawer-hud { position: fixed; right: 18px; bottom: 18px; display: flex; align-items: center; gap: 18px;
  padding: 10px 14px; max-width: min(560px, 60vw); pointer-events: auto; font-family: ${FONT}; font-size: 20px; line-height: 1.2;
  color: ${AMBER.hot}; background: rgba(18,8,1,0.9); border: 2px solid ${AMBER.mid};
  text-shadow: 0 0 6px rgba(255,140,40,0.55); }
.crtd-drawer-hud .crtd-col { gap: 4px; }
.crtd-drawer-hud .say { color: ${AMBER.white}; }

/* 📱 The SpacePhone in the dock (phoneDock.ts): the phone itself over the
   PHONE LINK window, scaled by a whole number, in the tube's amber and the
   desk's pixel font. Its own bezel stays in the dock. Only in the desk's
   dock (dock-crt): a helm's cradle keeps the phone as it is. */
#spacephone-container.docked.dock-crt {
  position: fixed; left: var(--dock-x); top: var(--dock-y); right: auto; bottom: auto;
  width: var(--dock-w); height: var(--dock-h);
  transform: var(--dock-glass, translate(0px, 0px)) scale(var(--dock-scale)); transform-origin: 0 0;
  border: 0; border-radius: 0; box-shadow: none; background: #120801;
  transition: none; backdrop-filter: none;
  filter: sepia(1) saturate(2.4) hue-rotate(-12deg) brightness(1.08) contrast(1.06) brightness(var(--crt-bright, 1));
}
#spacephone-container.docked.dock-crt.dock-hidden { visibility: hidden; }
#spacephone-container.docked.dock-crt #phone-bezel { display: none; }
#spacephone-container.docked.dock-crt, #spacephone-container.docked.dock-crt * {
  font-family: ${FONT} !important; letter-spacing: 0 !important; }
#spacephone-container.docked.dock-crt #phone-screen, #spacephone-container.docked.dock-crt #phone-screen * { font-size: 10px !important; line-height: 1.2 !important; }
#spacephone-container.docked.dock-crt #phone-app-title { font-size: 20px !important; line-height: 1 !important; }
#spacephone-container.docked.dock-crt #phone-screen .phone-app-tile-icon { font-size: 30px !important; }
#spacephone-container.docked.dock-crt #phone-app-grid { grid-template-columns: repeat(auto-fill, minmax(88px, 1fr)); }
#spacephone-container.docked.dock-crt .phone-app-tile { aspect-ratio: 3 / 2; }
#spacephone-container.docked.dock-crt #phone-vat-trip { display: flex; align-items: center; gap: 10px; text-align: left; }
#spacephone-container.docked.dock-crt #phone-vat-btn { width: auto; flex: none; }
#spacephone-container.docked.dock-crt #phone-vat-line { margin-top: 0; }
#spacephone-container.docked.dock-crt #phone-app-vat-ask.active { gap: 6px; padding: 8px 12px; }
#spacephone-container.docked.dock-crt #vat-ask-icon { display: none; }
#spacephone-container.docked.dock-crt #vat-ask-title { font-size: 20px !important; line-height: 1 !important; }
/* At the desk the phone lives in the dock: no sliver of it below the
   monitor, and the room's own controls wait behind it. */
body.crt-desk-open #spacephone-container:not(.docked),
body.crt-desk-open #phone-tip-indicator,
body.crt-desk-open #camera-rotate-hud,
body.crt-desk-open #dev-menu-btn { visibility: hidden; }
#spacephone-container.docked.dock-crt::after { content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 10;
  background: ${SCANLINES.replace(/1px/g, '0.5px').replace(/3px/g, '1.5px')}; }
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

/** An icon as an image (one pixel per cell; CSS scales it up crisp). */
const iconUrls = new Map<string, string>();
function iconUrl(ic: PixelIcon, color: string): string {
  const key = `${ic.rows.join('')}|${color}`;
  const hit = iconUrls.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = ic.w;
  cv.height = ic.h;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';
  drawPixelIcon(ctx, ic, 0, 0, color);
  const url = cv.toDataURL('image/png');
  iconUrls.set(key, url);
  return url;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

// ── 🔆 Brightness knobs (crtBrightness.ts) ───────────────────────────────────

/** What a knob's tip and label call its screen. */
function knobScreenName(role: CrtRole): string {
  return role === 'monitor' || role === 'helm' ? 'the screen' : `screen ${DISPLAY_NUMBER[role]}`;
}

/**
 * A brightness knob for a chin: a click turns monitor `role` of the
 * furniture `itemId` one step down (`dir` −1, the first knob) or up (+1, the
 * second). Its pointer follows (showCrtBrightness). The helm's terminal uses
 * it too. A big screen's knobs answer the keys - and = as well
 * (crtBrightnessKey).
 */
export function crtBrightnessKnob(itemId: string, role: CrtRole, dir: -1 | 1): HTMLButtonElement {
  const b = el('button', 'crtd-knob turns');
  b.type = 'button';
  const key = crtScreenKey(itemId, role);
  b.dataset.crtKnob = key;
  b.dataset.knobRole = role;
  b.dataset.knobDir = String(dir);
  const name = knobScreenName(role);
  const keyHint = role === 'monitor' || role === 'helm' ? (dir < 0 ? ' [-]' : ' [=]') : '';
  b.title = dir < 0 ? `Dimmer: turn ${name} down${keyHint}` : `Brighter: turn ${name} up${keyHint}`;
  b.addEventListener('click', () => stepBrightness(key, dir));
  b.setAttribute('aria-label', knobLabel(key, role, dir));
  return b;
}

function knobLabel(key: CrtScreenKey, role: CrtRole, dir: -1 | 1): string {
  return `Brightness ${dir < 0 ? 'down' : 'up'}, ${knobScreenName(role)}, now ${brightnessPercent(brightnessLevel(key))}%`;
}

/**
 * The keys for a big screen's knobs: - turns it down a step, = (or +) up.
 * True when the key was one of them (the caller then keeps it from
 * anything else). Never from a text field, nor with Ctrl, ⌘ or Alt.
 */
export function crtBrightnessKey(e: KeyboardEvent, key: CrtScreenKey): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const target = e.target as HTMLElement | null;
  if (target && isFormFieldTarget(target)) return false;
  const dir = e.key === '-' || e.key === '_' ? -1 : e.key === '=' || e.key === '+' ? 1 : 0;
  if (dir === 0) return false;
  e.preventDefault();
  e.stopImmediatePropagation();
  const was = brightnessLevel(key);
  const now = stepBrightness(key, dir);
  if (now !== was) announceBrightness(`Brightness ${brightnessPercent(now)}%`);
  return true;
}

/** The screen reader's place for what the keys change: one empty, hidden
 *  polite region for every terminal, made when a CRT's terminal opens
 *  (showCrtBrightness), so it is there before its first words. */
function brightnessLive(): { el: HTMLElement; fresh: boolean } {
  const have = document.getElementById(BRIGHT_LIVE_ID);
  if (have) return { el: have, fresh: false };
  const live = document.createElement('div');
  live.id = BRIGHT_LIVE_ID;
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;padding:0;';
  document.body.append(live);
  return { el: live, fresh: true };
}

/** Say a change the keys made to a screen reader, politely: focus stays
 *  where it was, so nothing else would say it. Should the region be new
 *  (nothing opened it), the words wait a moment for it to be heard. */
function announceBrightness(text: string): void {
  const live = brightnessLive();
  if (live.fresh) setTimeout(() => { live.el.textContent = text; }, 150);
  else live.el.textContent = text;
}

/** Turn every knob inside `root` to its screen's brightness, and dim or lift
 *  every picture marked with data-crt-bright to match. The terminal's own
 *  screen (data-crt-main) also sets the phone's, for while it sits in the
 *  dock over it (`--crt-bright`, crtDeskUI's dock-crt filter). */
const BRIGHT_LIVE_ID = 'crt-brightness-live';

export function showCrtBrightness(root: HTMLElement): void {
  brightnessLive();
  for (const k of root.querySelectorAll<HTMLElement>('[data-crt-knob]')) {
    const key = k.dataset.crtKnob ?? '';
    k.style.setProperty('--knob-turn', `${knobTurn(brightnessLevel(key))}deg`);
    k.setAttribute('aria-label', knobLabel(key, (k.dataset.knobRole ?? 'monitor') as CrtRole, k.dataset.knobDir === '-1' ? -1 : 1));
  }
  for (const p of root.querySelectorAll<HTMLElement>('[data-crt-bright]')) {
    const f = brightnessFactor(brightnessLevel(p.dataset.crtBright ?? ''));
    // A picture with a filter of its own (a small monitor's glow) keeps it,
    // dimmed with the picture it comes from.
    const own = p.dataset.crtFilter;
    p.style.filter = f === 1 ? '' : own ? `${own} brightness(${f})` : `brightness(${f})`;
    if (p.dataset.crtMain !== undefined) document.getElementById('spacephone-container')?.style.setProperty('--crt-bright', String(f));
  }
}

/** The terminal is gone: the phone's brightness goes back to its own. */
export function clearCrtPhoneBrightness(): void {
  document.getElementById('spacephone-container')?.style.removeProperty('--crt-bright');
}

// ── The terminal ─────────────────────────────────────────────────────────────

export function createCrtDeskUI(deps: CrtDeskUIDeps): DeviceUI {
  let root: HTMLDivElement | null = null;
  let content: HTMLDivElement | null = null;
  let titleText: HTMLSpanElement | null = null;
  let statusDock: HTMLElement | null = null;
  let dockBtn: HTMLButtonElement | null = null;
  let led: HTMLDivElement | null = null;
  let clockEl: HTMLSpanElement | null = null;
  const railBtns = new Map<string, HTMLButtonElement>();
  /** What this computer starts with, and where Esc goes back to. */
  const home = () => deskHome(deskPrograms(deps.itemId));
  let app = 'phone';
  let docked = false;
  let clock = '';

  const leave = () => deviceFocus.release();

  const paintLed = () => {
    if (led) led.textContent = `${docked ? 'PHONE DOCKED' : 'DOCK EMPTY  '}\nSYS OK ${clock}`;
  };

  const showDock = () => {
    dockBtn?.classList.toggle('in', docked);
    if (dockBtn) dockBtn.setAttribute('aria-label', docked ? 'Take the phone out of the dock' : 'Dock your phone');
    if (statusDock) statusDock.textContent = docked ? 'DOCK ■ PHONE IN' : 'DOCK □ EMPTY';
    deps.handle?.setDocked(docked);
    paintLed();
  };

  /** The terminal's own buttons, in screen order, that can take focus now. */
  const focusStops = (): HTMLElement[] =>
    root ? [...root.querySelectorAll<HTMLElement>('button:not([disabled])')].filter((b) => b.offsetParent !== null) : [];

  /** Somewhere for the keys to start: the first of `preferred` that is shown,
   *  else the first stop. preventScroll: the overlay must not drag the page. */
  const focusInside = (preferred?: HTMLElement | null) => {
    const stops = focusStops();
    const to = preferred && stops.includes(preferred) ? preferred : stops[0];
    to?.focus({ preventScroll: true });
  };

  /** ↑/↓ (and ←/→) walk the terminal's buttons, as at the room computer:
   *  Tab belongs to the phone, so the browser never cycles focus. Enter and
   *  Space are the buttons' own. The docked phone is outside the terminal,
   *  so its own arrow-key lists are untouched. */
  const onTraverse = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    // The arrows move the caret in a text field (CHAT ROOMS' line).
    if (e.target && isFormFieldTarget(e.target as HTMLElement)) return;
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    const stops = focusStops();
    if (stops.length === 0) return;
    e.preventDefault();
    const here = stops.indexOf(document.activeElement as HTMLElement);
    const to = stops[here < 0 ? 0 : (here + step + stops.length) % stops.length]!;
    to.focus({ preventScroll: true });
    // A short window clips the rail: bring the button into view there only.
    to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const onUndocked = () => {
    docked = false;
    showDock();
    // PHONE LINK was up for the phone alone, on a computer without it: back
    // to what the computer starts with.
    const gone = root !== null && app === 'phone' && !deskPrograms(deps.itemId).includes('phone');
    if (gone) app = home();
    if (gone || app === 'phone') renderApp();
    else if (root) renderRail();
    // Out of the dock: the keys come back to the terminal, on DOCK PHONE.
    if (root) focusInside((gone ? railBtns.get(app) : content?.querySelector<HTMLElement>('.crtd-btn')) ?? dockBtn);
  };

  const dock = () => {
    if (docked || !content) return;
    // DOCK PHONE pressed from the keys goes with the window's contents: the
    // keys move to the dock under the screen. (Focus on the phone, or
    // nowhere, as after Tab, is left alone.)
    const fromContent = content.contains(document.activeElement);
    if (app !== 'phone') { app = 'phone'; renderApp(); }
    const slot = content;
    slot.classList.add('slot');
    slot.replaceChildren();
    docked = dockPhone(slot, onUndocked);
    showDock();
    renderApp();
    if (fromContent) focusInside(docked ? dockBtn : content.querySelector<HTMLElement>('.crtd-btn'));
  };

  const eject = () => {
    if (docked) undockPhone();
  };

  const renderPhoneLink = (c: HTMLDivElement) => {
    if (docked) {
      // The phone is over this slot; leave it empty.
      c.classList.add('slot');
      // In the DESK view the phone waits hidden; leaving it shows it again.
      setDockedPhoneHidden(drawerView);
      placeDockedPhone();
      return;
    }
    c.classList.remove('slot');
    const wrap = el('div', 'crtd-phone');
    const art = el('img');
    art.src = iconUrl(PIXEL_PHONE_ART, AMBER.hot);
    art.alt = '';
    const col = el('div', 'crtd-col');
    col.append(
      el('div', 'crtd-big', 'NO PHONE IN THE DOCK'),
      el('div', 'crtd-p', 'Dock your SpacePhone and the phone itself comes up here on the big screen: chat, contacts, bank, access, ventures, settings, camera and tools.'),
    );
    const btn = el('button', 'crtd-btn', '▸ DOCK PHONE');
    btn.type = 'button';
    btn.addEventListener('click', dock);
    const hint = el('div', 'crtd-p crtd-dim', 'The dock under the screen works too. ⏏ or TAB takes it out again.');
    col.append(btn, hint);
    wrap.append(art, col);
    c.append(wrap);
  };

  /** Can this app run on this desk now? VIDEO CHAT needs the webcam on it. */
  const ready = (a: (typeof CRT_DESK_APPS)[number]): boolean =>
    a.installed && (a.needs !== 'webcam' || deskHasWebcam(deps.itemId));

  const renderLater = (c: HTMLDivElement, a: (typeof CRT_DESK_APPS)[number]) => {
    c.classList.remove('slot');
    const wrap = el('div', 'crtd-later');
    const img = el('img');
    img.src = iconUrl(PIXEL_ICONS[a.icon], AMBER.hot);
    img.alt = '';
    const note = el('div', 'crtd-big');
    note.append(document.createTextNode('NOT INSTALLED YET'), el('span', 'crtd-blink', '_'));
    wrap.append(
      img,
      el('div', 'crtd-big', a.title),
      el('div', 'crtd-p', a.blurb),
      note,
      el('div', 'crtd-p crtd-dim', 'This desk keeps its place on the rail. It comes in a later update.'),
    );
    c.append(wrap);
  };

  /** The rail's buttons: which are on this computer, the one up, and which
   *  can run on this desk now. */
  function renderRail(): void {
    const listed = deskRail(deskPrograms(deps.itemId), app, docked);
    const from = document.activeElement;
    let lostFocus = false;
    for (const [id, b] of railBtns) {
      const hide = !listed.some((a) => a.id === id);
      if (hide && b === from) lostFocus = true;
      b.hidden = hide;
    }
    if (gearBtn) {
      gearBtn.classList.toggle('on', app === 'settings');
      const img = gearBtn.querySelector('img');
      if (img) img.src = iconUrl(PIXEL_ICONS.settings, app === 'settings' ? AMBER.hot : AMBER.black);
    }
    for (const [id, b] of railBtns) {
      b.classList.toggle('on', id === app);
      const img = b.querySelector('img');
      const def = CRT_DESK_APPS.find((x) => x.id === id)!;
      if (img) img.src = iconUrl(PIXEL_ICONS[def.icon], id === app ? AMBER.black : ready(def) ? AMBER.hot : AMBER.mid);
      b.classList.toggle('later', !ready(def));
      b.title = ready(def) ? def.title : def.installed ? `${def.title} · needs the webcam on the desk` : `${def.title} · not installed yet`;
    }
    // The button that had the keys left the rail: they go to the one that is up.
    if (lostFocus) focusInside(railBtns.get(app) ?? gearBtn);
  }

  function renderApp(): void {
    if (!content) return;
    const a = app === 'settings' ? CRT_DESK_SETTINGS : (CRT_DESK_APPS.find((x) => x.id === app) ?? CRT_DESK_APPS[0]!);
    if (titleText) titleText.textContent = `${a.title}${a.id === 'phone' && docked ? ' · DOCKED' : ''}`;
    renderRail();
    if (a.id === 'maps' && mapsApp) {
      // Already up: nothing to build again.
      deps.handle?.setApp(app, paintMapsOnTube);
      return;
    }
    if (a.id === 'rooms' && chatApp) {
      deps.handle?.setApp(app, paintChatOnTube);
      return;
    }
    if (a.id === 'video' && videoApp) {
      deps.handle?.setApp(app, paintVideoOnTube);
      return;
    }
    if (a.id === 'build' && buildApp) {
      deps.handle?.setApp(app, paintBuildOnTube);
      return;
    }
    if (a.id === 'games' && gamesApp) {
      deps.handle?.setApp(app, paintGamesOnTube);
      return;
    }
    if (a.id === 'market' && marketApp) {
      deps.handle?.setApp(app, paintMarketOnTube);
      return;
    }
    if (a.id === 'knit' && knitApp) {
      deps.handle?.setApp(app, paintKnitOnTube);
      return;
    }
    if (a.id === 'sew' && sewApp) {
      deps.handle?.setApp(app, paintSewOnTube);
      return;
    }
    if (a.id === 'type' && typeApp) {
      deps.handle?.setApp(app, paintTypeOnTube);
      return;
    }
    if (a.id === 'settings' && settingsApp) {
      deps.handle?.setApp(app, paintSettingsOnTube);
      return;
    }
    // Focus inside the old app (MAPS left with Esc from one of its buttons)
    // would fall to the page, out of reach of the rail's arrow keys: it goes
    // to the rail's button for the app now up instead.
    const hadFocus = content.contains(document.activeElement);
    unmountApps();
    content.replaceChildren();
    if (hadFocus) railBtns.get(a.id)?.focus({ preventScroll: true });
    if (a.id !== 'phone') setDockedPhoneHidden(true);
    const tubePainter = a.id === 'maps' ? paintMapsOnTube : a.id === 'rooms' ? paintChatOnTube : a.id === 'video' ? paintVideoOnTube : a.id === 'build' ? paintBuildOnTube : a.id === 'games' ? paintGamesOnTube : a.id === 'market' ? paintMarketOnTube : a.id === 'knit' ? paintKnitOnTube : a.id === 'sew' ? paintSewOnTube : a.id === 'type' ? paintTypeOnTube : a.id === 'settings' ? paintSettingsOnTube : null;
    if (a.id === 'phone') renderPhoneLink(content);
    else if (a.id === 'maps') {
      content.classList.remove('slot');
      mapsApp = mountCrtMaps(content, { localPoint: glassLocal });
    } else if (a.id === 'rooms') {
      content.classList.remove('slot');
      chatApp = mountCrtChat(content);
    } else if (a.id === 'video') {
      content.classList.remove('slot');
      videoApp = mountCrtVideo(content, {
        itemId: deps.itemId,
        onPicture: () => { if (app === 'video') deps.handle?.setApp('video', paintVideoOnTube); },
        onLive: (live) => deps.handle?.setCameraLive(live),
        openDrawer: () => enterDrawer(),
      });
    } else if (a.id === 'build') {
      content.classList.remove('slot');
      buildApp = mountCrtBuild(content, {
        ...deps.builds,
        onPicture: () => { if (app === 'build') deps.handle?.setApp('build', paintBuildOnTube); },
      });
    } else if (a.id === 'games') {
      content.classList.remove('slot');
      gamesApp = mountCrtGames(content, {
        onPicture: () => { if (app === 'games') deps.handle?.setApp('games', paintGamesOnTube); },
      });
    } else if (a.id === 'market') {
      content.classList.remove('slot');
      marketApp = mountCrtMarket(content, {
        onPicture: () => { if (app === 'market') deps.handle?.setApp('market', paintMarketOnTube); },
      });
    } else if (a.id === 'knit') {
      content.classList.remove('slot');
      knitApp = mountCrtKnit(content, {
        localPoint: glassLocal,
        onPicture: () => { if (app === 'knit') deps.handle?.setApp('knit', paintKnitOnTube); },
      });
    } else if (a.id === 'sew') {
      content.classList.remove('slot');
      sewApp = mountCrtSew(content, {
        localPoint: glassLocal,
        onPicture: () => { if (app === 'sew') deps.handle?.setApp('sew', paintSewOnTube); },
      });
    } else if (a.id === 'type') {
      content.classList.remove('slot');
      typeApp = mountCrtType(content, {
        itemId: deps.itemId,
        onPicture: () => { if (app === 'type') deps.handle?.setApp('type', paintTypeOnTube); },
        openDrawer: () => enterDrawer(),
        people: deps.people,
      });
    } else if (a.id === 'settings') {
      content.classList.remove('slot');
      settingsApp = mountCrtSettings(content, {
        itemId: deps.itemId,
        iconUrl: (icon, color) => iconUrl(PIXEL_ICONS[icon], color),
        onPicture: () => { if (app === 'settings') deps.handle?.setApp('settings', paintSettingsOnTube); },
      });
    } else renderLater(content, a);
    deps.handle?.setApp(app, tubePainter);
  }

  /** Take down whichever app window is up. */
  function unmountApps(): void {
    mapsApp?.unmount();
    mapsApp = null;
    videoApp?.unmount();
    videoApp = null;
    buildApp?.unmount();
    buildApp = null;
    gamesApp?.unmount();
    gamesApp = null;
    marketApp?.unmount();
    marketApp = null;
    knitApp?.unmount();
    knitApp = null;
    sewApp?.unmount();
    sewApp = null;
    typeApp?.unmount();
    typeApp = null;
    chatApp?.unmount();
    chatApp = null;
    settingsApp?.unmount();
    settingsApp = null;
  }

  const pick = (id: string) => {
    if (id === app) return;
    app = id;
    renderApp();
  };

  /** Esc: the docked phone's home screen takes the phone out; what is open
   *  in an app closes first; an app other than the computer's first goes back
   *  to that one, which takes a docked phone out; otherwise the desk lets go
   *  as usual. */
  const onKey = (e: KeyboardEvent) => {
    if (!root) return;
    // 🔆 - and = turn the big screen's brightness, as its knobs do.
    if (!foxEditorOpen() && crtBrightnessKey(e, crtScreenKey(deps.itemId, 'monitor'))) return;
    if (e.key !== 'Escape') return;
    // YOUR FOX AND VOICE (VIDEO CHAT) is up: its Esc closes it alone.
    if (foxEditorOpen()) return;
    const target = e.target as HTMLElement | null;
    if (target && isFormFieldTarget(target)) return;
    // The DRAWER view: Esc puts back what is in hand, then goes back to the screen.
    if (drawerView) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (held) dropHeld();
      else leaveDrawer();
      return;
    }
    if (docked && app === 'phone') {
      const home = document.getElementById('phone-home-screen');
      if (!home?.classList.contains('active')) return; // the phone's own Esc goes home first
      e.preventDefault();
      e.stopImmediatePropagation();
      eject();
      return;
    }
    const closed = escapeInApp();
    const back = home();
    // Nothing left to go back to. A phone still in the dock comes out first:
    // the desk doesn't let go by Esc while it holds one (deviceFocus.ts).
    if (!closed && app === back && !docked) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (closed) return;
    if (app === back) eject();
    else pick(back);
  };

  /** Esc inside the app that is up: true when something there closed. */
  function escapeInApp(): boolean {
    // An open panel in CHAT ROOMS (a new room, an invite) closes first.
    if (chatApp?.escape()) return true;
    // A CANCEL pressed once in BUILD is let go first.
    if (buildApp?.escape()) return true;
    // A game being played pauses first.
    if (gamesApp?.escape()) return true;
    // A page of MARKET goes back to its first one.
    if (marketApp?.escape()) return true;
    // A line being drawn in KNIT-CAD, a piece being moved in SEW-CAD, or a list there, goes first.
    if (knitApp?.escape() || sewApp?.escape()) return true;
    // An option's page in SETTINGS goes back to the icons first.
    return settingsApp?.escape() === true;
  }

  // ── 🗄 The DRAWER view (Dorkmo: "open the desk's drawer and pick up and put
  // away desk items. click to pick up and click to put down") ──
  //
  // The terminal steps aside, the camera rises over the desk and the top
  // drawer slides open. A click on an item picks it up (one at a time); it
  // follows the pointer over the desktop with a ring that says whether it
  // fits there; a click on a free spot puts it down, a click on the drawer
  // puts it away. Where things are is the room doc's (deskGearDoc.ts), so
  // everyone in the room sees it; what is in hand is this player's alone.
  let drawerView = false;
  let held: DeskItem | null = null;
  // 🪟 The terminal on the big monitor's glass in the room (crtGlass.ts):
  // the element drawn there, its own size (set once a visit, and again when
  // the window is resized), and the transform it has now.
  let glassEl: HTMLDivElement | null = null;
  let glassSize: { w: number; h: number } | null = null;
  let glassTransform: string | null = null;
  let viewBtn: HTMLButtonElement | null = null;
  let roomTip: HTMLDivElement | null = null;
  let mountHost: HTMLElement | null = null;
  let capture: HTMLDivElement | null = null;
  let hud: HTMLDivElement | null = null;
  let hudSay: HTMLDivElement | null = null;
  let hudHand: HTMLDivElement | null = null;
  /** Checks who owns the room while the DESK view is up (a deed can change hands). */
  let ownerTimer: number | null = null;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const say = (text: string) => {
    if (hudSay) hudSay.textContent = text;
  };
  const showHand = () => {
    if (hudHand) hudHand.textContent = held ? `IN HAND: ${ITEM_NAME[held]}` : 'HANDS FREE';
  };

  const aim = (e: { clientX: number; clientY: number }): boolean => {
    const cam = deviceFocus.getCamera();
    if (!cam) return false;
    const canvas = window.gameRenderer?.renderer?.domElement;
    const rect = canvas?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    if (rect.width <= 0 || rect.height <= 0) return false;
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    return true;
  };

  const follow = (e: PointerEvent) => {
    const h = deps.handle;
    if (!h || !capture || !aim(e)) return;
    const at = h.pick(ray);
    if (held) {
      const places = readDeskPlaces(deps.itemId);
      if (at?.what === 'desk') {
        const verdict = deskPress(held, at, places);
        // Where it would go: the spot under the pointer, or the free one it slides to.
        if (verdict.act === 'put-down') h.setHand({ at: 'desk', x: verdict.x, z: verdict.z, ok: true });
        else h.setHand({ at: 'desk', x: at.x, z: at.z, ok: false });
      } else if (at?.what === 'item' && isSmallMonitor(held) && isSmallMonitor(at.item) && at.item !== held && places[at.item].at !== 'drawer') {
        // A small monitor over another: held above it, to stack.
        const verdict = deskPress(held, at, places);
        const base = verdict.act === 'stack' ? verdict.on : places[at.item].at === 'on' ? (places[at.item] as { on: SmallMonitor }).on : at.item;
        h.setHand({ at: 'on', on: base, ok: verdict.act === 'stack' });
        capture.style.cursor = verdict.act === 'stack' ? 'grabbing' : 'not-allowed';
        return;
      } else if (at?.what === 'drawer' || (at?.what === 'item' && at.item !== held && readDeskPlaces(deps.itemId)[at.item].at === 'drawer')) {
        // Over the drawer, or over something lying in it (the same click).
        h.setHand({ at: 'drawer' });
        capture.style.cursor = 'grabbing';
        return;
      }
      capture.style.cursor = at?.what === 'desk' ? 'grabbing' : 'default';
    } else {
      capture.style.cursor = at?.what === 'item' ? 'grab' : 'default';
    }
  };

  const take = (item: DeskItem | null) => {
    held = item;
    deps.handle?.setHeld(item);
    showHand();
  };

  /** Back where it came from: nothing was written while it was in hand. */
  const dropHeld = () => {
    if (!held) return;
    take(null);
    say('PUT BACK WHERE IT WAS.');
  };

  const LOCKED = "THE DRAWER IS LOCKED: ONLY THE ROOM'S OWNER OPENS IT.";
  const pickHint = (): string =>
    !mayUseDrawer(deps.itemId)
      ? `CLICK ANYTHING ON THE DESK TO PICK IT UP. ${LOCKED}`
      : mayLockDrawers().ok
        ? 'CLICK ANYTHING ON THE DESK OR IN THE DRAWER TO PICK IT UP. LOCK IT IN SETTINGS ▸ LOCK.'
        : 'CLICK ANYTHING ON THE DESK OR IN THE DRAWER TO PICK IT UP.';
  /** Where the item in hand can go. */
  const whereTo = (item: DeskItem): string => {
    if (ITEM_STORE[item] !== 'drawer') return 'CLICK A FREE SPOT ON THE DESK.';
    const spot = isSmallMonitor(item) ? 'A FREE SPOT ON THE DESK, ANOTHER SMALL MONITOR TO STACK IT ON' : 'A FREE SPOT ON THE DESK';
    return mayUseDrawer(deps.itemId) ? `CLICK ${spot}, OR THE OPEN DRAWER.` : `CLICK ${spot}. THE DRAWER IS LOCKED.`;
  };
  /** The drawer open in this view when this player may use it (the owner
   *  locks it in SETTINGS ▸ LOCK; the room can change hands meanwhile). */
  const syncDrawer = () => {
    const h = deps.handle;
    if (!drawerView || !h) return;
    // Locked while this player holds something taken from the drawer: it
    // goes back in, and they are told why.
    if (held && !mayUseDrawer(deps.itemId) && readDeskPlaces(deps.itemId)[held].at === 'drawer') {
      const name = ITEM_NAME[held];
      take(null);
      say(`THE ROOM'S OWNER LOCKED THE DRAWER: THE ${name} WENT BACK IN IT.`);
    }
    h.setDrawerOpen(mayUseDrawer(deps.itemId));
  };
  const onDeskText = (item: DeskItem): string =>
    item === 'webcam'
      ? 'WEBCAM ON THE DESK: VIDEO CHAT CAN SEE YOU.'
      : isSmallMonitor(item)
        ? `${ITEM_NAME[item]} ON THE DESK: SHOW ON ITS CHIN, OR SETTINGS ▸ DISPLAYS, PICKS WHAT IT SHOWS.`
        : `${ITEM_NAME[item]} ON THE DESK.`;

  const onDown = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const h = deps.handle;
    if (e.button !== 0 || !h || !aim(e)) return;
    const at = h.pick(ray);
    // The drawer's front, shut: locked to this player, say so (the hint on
    // screen may be from before the owner locked it).
    if (at?.what === 'shut' && !mayUseDrawer(deps.itemId)) {
      say(held ? `${LOCKED} ${whereTo(held)}` : LOCKED);
      return;
    }
    const press = deskPress(held, at, readDeskPlaces(deps.itemId));
    switch (press.act) {
      case 'take': {
        if (readDeskPlaces(deps.itemId)[press.item].at === 'drawer' && !mayUseDrawer(deps.itemId)) {
          say(LOCKED);
          return;
        }
        take(press.item);
        say(`PUT THE ${ITEM_NAME[press.item]} DOWN: ${whereTo(press.item)}`);
        break;
      }
      case 'put-down':
      case 'put-away': {
        // Locked while it was in hand: keep holding it, there is the desk.
        if (press.act === 'put-away' && !mayUseDrawer(deps.itemId)) {
          say(`${LOCKED} ${whereTo(press.item)}`);
          return;
        }
        const why = setDeskPlace(deps.itemId, press.item, press.act === 'put-down' ? { at: 'desk', x: press.x, z: press.z } : { at: press.to });
        if (why) {
          // Back where it was, and why (the drop's own line would hide it).
          take(null);
          say(`${why.toUpperCase()} PUT BACK WHERE IT WAS.`);
          return;
        }
        const name = ITEM_NAME[press.item];
        take(null);
        say(press.act === 'put-away' ? `${name} PUT AWAY IN THE DRAWER.` : onDeskText(press.item));
        break;
      }
      case 'stack': {
        const why = setDeskPlace(deps.itemId, press.item, { at: 'on', on: press.on });
        take(null);
        say(why ? `${why.toUpperCase()} PUT BACK WHERE IT WAS.` : `${ITEM_NAME[press.item]} STACKED ON ${ITEM_NAME[press.on]}.`);
        if (why) return;
        break;
      }
      case 'too-high':
        say('TWO HIGH IS AS HIGH AS THEY GO: PICK A MONITOR WITH NOTHING ON IT.');
        break;
      case 'top-first':
        say(`TAKE ${ITEM_NAME[press.top]} OFF THE TOP FIRST.`);
        break;
      case 'no-room':
        say('NO ROOM THERE: IT WOULD STAND ON SOMETHING OR HANG OFF THE EDGE.');
        break;
      case 'wrong-store':
        say(wrongStoreText(press.item));
        break;
      case 'hint':
        say(held ? whereTo(held) : pickHint());
        break;
      case 'none':
        break;
    }
    follow(e);
  };

  function enterDrawer(): void {
    const h = deps.handle;
    if (drawerView || !root || !mountHost || !h) return;
    if (!deviceFocus.lookFrom(h.toWorld(CRT_DESK_DRAWER_EYE), h.toWorld(CRT_DESK_DRAWER_LOOK))) return;
    drawerView = true;
    gamesApp?.escape();
    // The terminal is hidden: no camera may run (or start) behind it.
    videoApp?.stop();
    root.classList.add('drawer-view');
    if (docked) setDockedPhoneHidden(true);
    h.setDrawerOpen(mayUseDrawer(deps.itemId));
    capture = el('div', 'crtd-capture');
    capture.id = 'crt-desk-drawer';
    capture.addEventListener('pointerdown', onDown);
    capture.addEventListener('pointermove', follow);
    for (const type of ['click', 'contextmenu'] as const) {
      capture.addEventListener(type, (ev) => { ev.preventDefault(); ev.stopPropagation(); });
    }
    hud = el('div', 'crtd-drawer-hud');
    const col = el('div', 'crtd-col');
    hudHand = el('div', '');
    hudSay = el('div', 'say');
    col.append(hudHand, hudSay);
    const back = el('button', 'crtd-btn', '▴ BACK TO THE SCREEN');
    back.type = 'button';
    back.addEventListener('click', (ev) => {
      ev.stopPropagation();
      leaveDrawer();
    });
    hud.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    hud.append(col, back);
    showHand();
    syncDrawer();
    ownerTimer = window.setInterval(syncDrawer, 1000);
    say(pickHint());
    mountHost.append(capture, hud);
    back.focus({ preventScroll: true });
  }

  function leaveDrawer(): void {
    if (!drawerView) return;
    drawerView = false;
    take(null);
    deps.handle?.setDrawerOpen(false);
    deviceFocus.lookFrom(null);
    capture?.remove();
    capture = null;
    hud?.remove();
    hud = null;
    hudSay = null;
    hudHand = null;
    if (ownerTimer !== null) window.clearInterval(ownerTimer);
    ownerTimer = null;
    if (root) {
      root.classList.remove('drawer-view');
      if (docked && app === 'phone') {
        setDockedPhoneHidden(false);
        placeDockedPhone();
      }
      focusInside(drawerBtn);
    }
  }

  // ── 🪟 In the room ──────────────────────────────────────────────────────────

  const inRoom = () => root?.classList.contains('glass') === true;

  /** Draw the terminal onto the big monitor's glass as the camera sees it now. */
  function projectGlass(): void {
    const h = deps.handle;
    const cam = deviceFocus.getCamera();
    if (!glassEl || !h || !cam || drawerView) return;
    const canvas = window.gameRenderer?.renderer?.domElement;
    const rect = canvas?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    cam.updateMatrixWorld();
    const quad = h.glassQuad();
    const pts: PagePoint[] = [];
    for (const v of quad) {
      const p = v.clone().project(cam);
      // Behind the camera, or past its far plane: nothing to draw on.
      if (!(p.z > -1 && p.z < 1)) break;
      pts.push({ x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height });
    }
    if (pts.length === 4 && !glassSize) {
      // Its own size, from how wide the glass looks at the view's own zoom
      // (a zoom kept from another device would size it for that one); its
      // height the glass's.
      const across = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      const unzoomed = (across * Math.tan((cam.fov * Math.PI) / 360)) / Math.tan((FOCUS_FOV * Math.PI) / 360);
      const w = glassLayoutWidth(unzoomed);
      const tall = Math.round((w * quad[0].distanceTo(quad[3])) / quad[0].distanceTo(quad[1]));
      glassSize = { w, h: tall };
      glassEl.style.width = `${w}px`;
      glassEl.style.height = `${tall}px`;
    }
    const t = pts.length === 4 && glassSize ? quadMatrix3d(glassSize.w, glassSize.h, pts) : null;
    glassEl.classList.toggle('on', t !== null);
    if (t && t !== glassTransform) glassEl.style.transform = t;
    glassTransform = t;
  }

  /** Where PHONE LINK's slot is on the glass, for the docked phone (phoneDock.ts). */
  const dockFrame = (slot: HTMLElement): DockFrame | null => {
    const at = inGlass(slot);
    return at && glassTransform ? { ...at, w: slot.offsetWidth, h: slot.offsetHeight, transform: glassTransform } : null;
  };
  /** Where an element inside the terminal sits in the terminal's own box
   *  (before the glass's transform), its scrolled ancestors taken into
   *  account. Null outside the room view or the terminal. */
  const inGlass = (el: HTMLElement): { x: number; y: number } | null => {
    if (!inRoom() || drawerView || !glassEl || !glassTransform || !glassEl.contains(el)) return null;
    let x = 0;
    let y = 0;
    let n: HTMLElement | null = el;
    while (n && n !== glassEl) {
      x += n.offsetLeft;
      y += n.offsetTop;
      n = n.offsetParent as HTMLElement | null;
    }
    if (n !== glassEl) return null;
    for (let p = el.parentElement; p && p !== glassEl; p = p.parentElement) {
      x -= p.scrollLeft;
      y -= p.scrollTop;
    }
    return { x, y };
  };
  /** A page point in an element's own box, through the glass's transform
   *  (MAPS picks and drags by it). The root covers the window from its top
   *  left, so a page point is a point in the root. */
  const glassLocal = (el: HTMLElement, e: { clientX: number; clientY: number }): { x: number; y: number } | null => {
    const at = inGlass(el);
    const g = at && glassTransform ? unapplyMatrix3d(glassTransform, e.clientX, e.clientY) : null;
    return at && g ? { x: g.x - at.x, y: g.y - at.y } : null;
  };

  /** The small monitor standing under the pointer, in the room. */
  const roomMonitorAt = (e: { clientX: number; clientY: number }): SmallMonitor | null => {
    const h = deps.handle;
    if (!h || !aim(e)) return null;
    const at = h.pick(ray);
    if (at?.what !== 'item' || !isSmallMonitor(at.item)) return null;
    return readDeskPlaces(deps.itemId)[at.item].at === 'drawer' ? null : at.item;
  };

  /** 🔆 The brightness knob under the pointer, on a monitor out on the desk. */
  const roomKnobAt = (e: { clientX: number; clientY: number }): DeskKnob | null => {
    const h = deps.handle;
    return h && aim(e) ? h.knobAt(ray) : null;
  };

  /** Over a small monitor or a knob in the room: a hand, and what a click does. */
  const roomMove = (e: { clientX: number; clientY: number; target: EventTarget | null }) => {
    if (!root || !inRoom() || drawerView) return;
    const knob = e.target === root ? roomKnobAt(e) : null;
    const k = e.target === root && !knob ? roomMonitorAt(e) : null;
    root.style.cursor = k || knob ? 'pointer' : '';
    if (!roomTip) return;
    roomTip.classList.toggle('on', k !== null || knob !== null);
    if (knob) {
      const level = brightnessPercent(brightnessLevel(crtScreenKey(deps.itemId, knob.screen)));
      const which = knob.screen === 'monitor' ? 'SCREEN 1' : `SCREEN ${DISPLAY_NUMBER[knob.screen]}`;
      roomTip.textContent = `${which} · BRIGHTNESS ${level}% ${knob.dir < 0 ? '▾ CLICK TO DIM' : '▴ CLICK TO BRIGHTEN'}`;
    } else if (k) {
      roomTip.textContent = `SCREEN ${DISPLAY_NUMBER[k]} · ${SCREEN2_LABEL[displayMode(k)]} ▸ CLICK FOR THE NEXT`;
    } else {
      return;
    }
    // Measured with the new words at the window's left, where it has the
    // whole width (it wraps on a narrow window rather than run off it).
    roomTip.style.left = '0px';
    roomTip.style.top = '0px';
    roomTip.style.left = `${Math.max(8, Math.min(e.clientX + 16, window.innerWidth - roomTip.offsetWidth - 8))}px`;
    roomTip.style.top = `${Math.max(8, Math.min(e.clientY + 18, window.innerHeight - roomTip.offsetHeight - 8))}px`;
  };

  /** A click in the room round the glass: a knob turns its monitor's
   *  brightness; a small monitor steps to its next picture (as SHOW on its
   *  chin does); off the desk altogether, step back, as at every device. */
  const roomClick = (e: MouseEvent) => {
    const knob = roomKnobAt(e);
    if (knob) {
      stepBrightness(crtScreenKey(deps.itemId, knob.screen), knob.dir);
      roomMove(e);
      return;
    }
    const k = roomMonitorAt(e);
    if (k) {
      nextDisplayMode(k);
      roomMove(e);
      return;
    }
    const h = deps.handle;
    if (h && aim(e) && h.pick(ray)) return;
    leave();
  };

  /** On the glass in the room, or over the whole window (this browser's choice). */
  const applyView = (v: DeskView) => {
    if (!root) return;
    root.classList.toggle('glass', v === 'room');
    if (viewBtn) {
      viewBtn.replaceChildren(el('span', '', v === 'room' ? '□ FULL SCREEN' : '◂ IN THE ROOM'));
      viewBtn.title = v === 'room'
        ? 'The terminal over the whole window, the small monitors beside it'
        : 'The terminal on the monitor’s own glass, in the room';
    }
    glassSize = null;
    glassTransform = null;
    if (glassEl) {
      glassEl.classList.remove('on');
      for (const k of ['transform', 'width', 'height'] as const) glassEl.style[k] = '';
    }
    roomTip?.classList.remove('on');
    root.style.cursor = '';
    setDockFrame(v === 'room' ? dockFrame : null);
    if (v === 'room') projectGlass();
    renderSide();
    if (docked) placeDockedPhone();
  };

  /** One small monitor beside the big screen: its picture and its SHOW. */
  function sideUnit(k: SmallMonitor): SideUnit {
    const have = sideUnits.get(k);
    if (have) return have;
    const unit = el('div', 'crtd-side-unit');
    unit.dataset.monitor = k;
    unit.setAttribute('aria-label', ITEM_NAME[k].toLowerCase().replace(/^m/, 'M'));
    const glassEl = el('div', 'crtd-side-glass');
    const canvas = el('canvas');
    canvas.width = CRT_SCREEN_W;
    canvas.height = CRT_SCREEN_H;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.imageSmoothingEnabled = false;
    canvas.dataset.crtBright = crtScreenKey(deps.itemId, k);
    canvas.dataset.crtFilter = SIDE_GLOW;
    glassEl.append(canvas);
    const chinEl = el('div', 'crtd-side-chin');
    chinEl.append(crtBrightnessKnob(deps.itemId, k, -1), crtBrightnessKnob(deps.itemId, k, 1));
    const show = el('button', 'crtd-show');
    show.type = 'button';
    show.title = `What screen ${DISPLAY_NUMBER[k]} shows: an app, the clock, the flight systems, a photo, or nothing`;
    const label = el('span');
    show.append(label);
    // SHOW steps through what it shows; SETTINGS ▸ DISPLAYS picks it too,
    // and either way the label and the copy follow.
    show.addEventListener('click', () => nextDisplayMode(k));
    chinEl.append(show, el('span', 'crtd-side-lamp'));
    unit.append(glassEl, chinEl);
    showCrtBrightness(unit);
    const made = { unit, ctx, label, show };
    sideUnits.set(k, made);
    return made;
  }

  /** The small monitors beside the big screen while they stand on the desk:
   *  a column on each side they stand, each stack top first. */
  function renderSide(): void {
    if (!root || !sideL || !sideR) return;
    const p = readDeskPlaces(deps.itemId);
    const mainX = p.monitor.at === 'desk' ? p.monitor.x : 0;
    const standing = SMALL_MONITORS.map((k) => ({ k, at: standsAt(p, k) })).filter((m): m is { k: SmallMonitor; at: NonNullable<typeof m.at> } => m.at !== null);
    // Farther out first, so each column reads as the desk does; a stack's top above its base.
    const left = standing.filter((m) => m.at.x < mainX).sort((a, b) => a.at.x - b.at.x || b.at.level - a.at.level);
    const right = standing.filter((m) => m.at.x >= mainX).sort((a, b) => b.at.x - a.at.x || b.at.level - a.at.level);
    for (const [k, u] of sideUnits) {
      if (!standing.some((m) => m.k === k)) {
        u.unit.remove();
        sideUnits.delete(k);
      }
    }
    for (const [col, list] of [[sideL, left], [sideR, right]] as const) {
      col.classList.toggle('on', list.length > 0);
      col.classList.toggle('many', list.length > 2);
      // Only when the column changes: replacing it all would take the
      // keyboard's focus off a SHOW that was just pressed.
      const want = list.map((m) => sideUnit(m.k).unit);
      if (want.length !== col.children.length || want.some((u, i) => col.children[i] !== u)) col.replaceChildren(...want);
    }
    for (const m of standing) {
      const u = sideUnit(m.k);
      const says = SCREEN2_LABEL[displayMode(m.k)];
      u.label.textContent = `SHOW ▸ ${says}`;
      // Its name starts with what it says and adds which monitor, so two on
      // the same picture differ and speech input still finds it.
      u.show.setAttribute('aria-label', `SHOW ▸ ${says}, screen ${DISPLAY_NUMBER[m.k]}`);
    }
    const on = standing.length > 0;
    const was = `${root.classList.contains('two')}|${root.classList.contains('both')}`;
    root.classList.toggle('two', on);
    root.classList.toggle('both', left.length > 0 && right.length > 0);
    if (on) copySide();
    // The big screen just grew or shrank: the docked phone follows its window.
    if (was !== `${root.classList.contains('two')}|${root.classList.contains('both')}` && docked) placeDockedPhone();
  }
  function copySide(): void {
    const screens = deps.handle?.screens;
    if (!screens) return;
    for (const [k, u] of sideUnits) u.ctx?.drawImage(screens[k], 0, 0);
  }

  const onResize = () => {
    // The glass's own size follows the window's.
    glassSize = null;
    placeDockedPhone();
  };

  /** At the desk the phone lives in the dock: brought up by Tab or any of
   *  its own paths, it goes straight in. (Taking it out puts it away, so this
   *  never fights an eject.) */
  let phoneWatch: MutationObserver | null = null;
  /** MAPS, while it is up. */
  let mapsApp: CrtMapsApp | null = null;
  /** CHAT ROOMS, while it is up. */
  let chatApp: CrtChatApp | null = null;
  /** VIDEO CHAT, while it is up. */
  let videoApp: CrtVideoApp | null = null;
  /** BUILD, while it is up. */
  let buildApp: CrtBuildApp | null = null;
  /** GAMES, while it is up. */
  let gamesApp: CrtGamesApp | null = null;
  /** MARKET, while it is up. */
  let marketApp: CrtMarketApp | null = null;
  let knitApp: CrtKnitApp | null = null;
  let sewApp: CrtSewApp | null = null;
  /** TYPE, while its window is up (crtTypeApp.ts). */
  let typeApp: CrtTypeApp | null = null;
  /** SETTINGS, while it is up, and the bar's gear that opens it. */
  let settingsApp: CrtSettingsApp | null = null;
  let gearBtn: HTMLButtonElement | null = null;
  /** The small monitors beside the big screen: a column each side, and each
   *  monitor's picture and SHOW. */
  type SideUnit = { unit: HTMLDivElement; ctx: CanvasRenderingContext2D | null; label: HTMLSpanElement; show: HTMLButtonElement };
  let sideL: HTMLDivElement | null = null;
  let sideR: HTMLDivElement | null = null;
  const sideUnits = new Map<SmallMonitor, SideUnit>();
  let unScreen2: (() => void) | null = null;
  let unBright: (() => void) | null = null;
  /** The chin's DESK button. */
  let drawerBtn: HTMLButtonElement | null = null;
  /** Stops following the desk's items and programs (the rail's VIDEO comes and
   *  goes with the webcam, and the rail with what is on the computer). */
  let unwatchGear: (() => void) | null = null;
  /** Takes away the arrow parked at the screen's edge. */
  let unpark: (() => void) | null = null;
  const watchPhone = () => {
    const phone = document.getElementById('spacephone-container');
    if (!phone) return;
    const sync = () => {
      if (root && !docked && phone.classList.contains('active') && !phone.classList.contains('docked')) dock();
    };
    phoneWatch = new MutationObserver(sync);
    phoneWatch.observe(phone, { attributes: true, attributeFilter: ['class'] });
    // A phone already up when the player steps in goes in too: undocked, the
    // desk's CSS hides it while it still holds the keys.
    sync();
  };

  return {
    mount(host: HTMLElement): void {
      ensureStyles();
      void ensurePixelWebFont();
      // Over the glass the player's mouse is the screen's own pixel pointer.
      installCrtCursor();
      clock = crtClock(new Date());
      root = el('div', 'crtd');
      root.id = 'crt-desk-terminal';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-label', 'Retro computer desk');
      // The world never sees a click on the monitor. In the room the wheel
      // is the view's zoom (main.ts), where nothing under it scrolls.
      for (const type of ['pointerdown', 'mousedown', 'click', 'wheel'] as const) {
        root.addEventListener(type, (e) => {
          if (type === 'wheel' && inRoom()) return;
          e.stopPropagation();
        });
      }
      // A click in the room around the monitor steps back, as at every device
      // (in the room, a small monitor clicked steps its picture instead).
      root.addEventListener('click', (e) => {
        if (e.target !== root) return;
        if (inRoom()) roomClick(e);
        else leave();
      });
      root.addEventListener('pointermove', roomMove);
      // On the glass, or the view zooming: no tip for a monitor in the room.
      const noTip = () => {
        roomTip?.classList.remove('on');
        if (root) root.style.cursor = '';
      };
      root.addEventListener('wheel', noTip, { passive: true });
      root.addEventListener('keydown', onTraverse);

      const monitor = el('div', 'crtd-monitor');
      const glass = el('div', 'crtd-glass');
      glassEl = glass;
      glass.addEventListener('pointerover', noTip);
      const screen = el('div', 'crtd-screen');
      screen.dataset.crtBright = crtScreenKey(deps.itemId, 'monitor');
      screen.dataset.crtMain = '';

      const bar = el('div', 'crtd-bar');
      const name = el('span', '', '■ FURLONG-DOS 3.1');
      name.append(el('span', 'crtd-bar-sub', ' · DESK TERMINAL'));
      bar.append(name);
      clockEl = el('span', '', clock);
      // ⚙ SETTINGS, beside the clock, as on an old desktop's bar.
      gearBtn = el('button', 'crtd-gear');
      gearBtn.type = 'button';
      gearBtn.title = 'Settings: this desk computer’s options';
      const gearImg = el('img');
      gearImg.alt = '';
      gearImg.src = iconUrl(PIXEL_ICONS.settings, AMBER.black);
      gearBtn.append(gearImg, el('span', '', 'SETTINGS'));
      gearBtn.addEventListener('click', () => pick('settings'));
      const barRight = el('div', 'crtd-bar-r');
      barRight.append(gearBtn, clockEl);
      bar.append(barRight);

      const body = el('div', 'crtd-body');
      const rail = el('nav', 'crtd-rail');
      rail.setAttribute('aria-label', 'Apps');
      for (const a of CRT_DESK_APPS) {
        const b = el('button', `crtd-app-btn${a.installed ? '' : ' later'}`);
        b.type = 'button';
        b.title = a.installed ? a.title : `${a.title} · not installed yet`;
        const img = el('img');
        img.alt = '';
        b.append(img, el('span', '', a.label));
        b.addEventListener('click', () => pick(a.id));
        railBtns.set(a.id, b);
        rail.append(b);
      }
      const main = el('div', 'crtd-main');
      const win = el('div', 'crtd-window');
      const title = el('div', 'crtd-title');
      titleText = el('span');
      const boxes = el('div', 'crtd-boxes');
      boxes.append(el('span', 'crtd-box', '_'), el('span', 'crtd-box', '□'));
      const close = el('button', 'crtd-box close', '×');
      close.type = 'button';
      close.title = 'Step back from the desk';
      close.addEventListener('click', leave);
      boxes.append(close);
      title.append(titleText, boxes);
      content = el('div', 'crtd-content');
      win.append(title, content);
      main.append(win);
      body.append(rail, main);

      const status = el('div', 'crtd-status');
      statusDock = el('b');
      status.append(statusDock, el('span', '', 'TAB PHONE IN/OUT'), el('span', '', 'ESC BACK'));

      screen.append(bar, body, status);
      glass.append(screen);

      const chin = el('div', 'crtd-chin');
      chin.append(crtBrightnessKnob(deps.itemId, 'monitor', -1), crtBrightnessKnob(deps.itemId, 'monitor', 1), el('div', 'crtd-knob'));
      dockBtn = el('button', 'crtd-dock');
      dockBtn.type = 'button';
      const slot = el('div', 'crtd-slot');
      slot.append(el('div', 'ph'));
      dockBtn.append(el('span', 'crtd-lamp'), slot, el('span', '', 'DOCK ⏏'));
      dockBtn.addEventListener('click', () => (docked ? eject() : dock()));
      drawerBtn = el('button', 'crtd-drawer-btn');
      drawerBtn.type = 'button';
      drawerBtn.title = 'Look over the desk: move what is on it, open the drawer';
      drawerBtn.append(el('i'), el('span', '', 'DESK ▾'));
      drawerBtn.addEventListener('click', () => enterDrawer());
      led = el('div', 'crtd-led');
      const power = el('button', 'crtd-power');
      power.type = 'button';
      power.title = 'Step back from the desk';
      power.append(el('i'), el('span', '', 'POWER'));
      power.addEventListener('click', leave);
      // 🪟 In the room, or over the whole window.
      viewBtn = el('button', 'crtd-view');
      viewBtn.type = 'button';
      viewBtn.addEventListener('click', () => {
        const next: DeskView = inRoom() ? 'screen' : 'room';
        setDeskView(next);
        applyView(next);
      });
      chin.append(dockBtn, drawerBtn, viewBtn, led, power);

      monitor.append(glass, chin);
      root.append(monitor);

      sideL = el('div', 'crtd-side left');
      sideL.setAttribute('aria-label', 'Small monitors left of the screen');
      sideR = el('div', 'crtd-side');
      sideR.setAttribute('aria-label', 'Small monitors right of the screen');
      unScreen2 = subscribeDisplays(() => renderSide());
      unBright = subscribeBrightness(() => {
        if (root) showCrtBrightness(root);
      });
      root.append(sideL, sideR);
      roomTip = el('div', 'crtd-room-tip');
      roomTip.setAttribute('aria-hidden', 'true');
      root.append(roomTip);
      host.appendChild(root);
      showCrtBrightness(root);
      applyView(deskView());
      mountHost = host;
      document.body.classList.add('crt-desk-open');
      // Off the glass the screen's arrow waits at its nearest edge.
      unpark = parkCrtCursor(screen);

      docked = isPhoneDocked();
      app = docked ? 'phone' : home();
      showDock();
      renderApp();
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', onResize);
      watchPhone();
      // The webcam put on or taken off (here, or by someone else in the room):
      // the rail's VIDEO follows, and VIDEO CHAT redraws itself. A program
      // added or removed: the rail follows, and one that is up stays up.
      unwatchGear = subscribeDeskGear(() => {
        if (!root) return;
        renderRail();
        renderSide();
        // The owner locked or unlocked the drawer while it is in view.
        syncDrawer();
      });
      renderSide();
      if (!docked) focusInside(railBtns.get(app) ?? gearBtn);
    },

    unmount(): void {
      leaveDrawer();
      unwatchGear?.();
      unwatchGear = null;
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      phoneWatch?.disconnect();
      phoneWatch = null;
      // Leaving the desk takes the phone with you (root cleared first, so
      // the undock moves no focus into a terminal on its way out).
      const leaving = root;
      root = null;
      setDockFrame(null);
      if (docked) undockPhone();
      unmountApps();
      deps.handle?.setCameraLive(false);
      deps.handle?.setApp(null);
      deps.handle?.setDocked(false);
      leaving?.remove();
      document.body.classList.remove('crt-desk-open');
      removeCrtCursor();
      unpark?.();
      unpark = null;
      content = null;
      mountHost = null;
      sideL = null;
      sideR = null;
      sideUnits.clear();
      glassEl = null;
      glassSize = null;
      glassTransform = null;
      viewBtn = null;
      roomTip = null;
      railBtns.clear();
      gearBtn = null;
      unScreen2?.();
      unScreen2 = null;
      unBright?.();
      unBright = null;
      clearCrtPhoneBrightness();
    },

    update(): void {
      const now = crtClock(new Date());
      if (now !== clock) {
        clock = now;
        if (clockEl) clockEl.textContent = clock;
        paintLed();
      }
      // In the room: the terminal stays on the glass as the view eases and zooms.
      if (inRoom() && !drawerView) projectGlass();
      // The monitor eases with the window; keep the phone on its slot.
      if (docked) placeDockedPhone();
      // The small monitors' pictures, as the desk's tubes paint them (the
      // room's own monitors show them in the room).
      if (root?.classList.contains('two') && !inRoom()) copySide();
    },
  };
}

// 🖥 The flight computer's terminal at a helm (helmCrtUI.ts) is this monitor too.
export { ensureStyles as ensureCrtDeskStyles, iconUrl as crtIconUrl };
