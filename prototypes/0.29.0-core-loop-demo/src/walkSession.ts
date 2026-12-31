/**
 * 👩‍🚀 Out in space: the player flies about around the station in their suit (hatchUI.ts lets them out).
 *
 * How they move is spacewalk.ts's, and what they see walkView.ts's. Here is what they do: W and S push ahead and back, A and D to the sides,
 * R and F up and down, dragging or the arrow keys turn, X or Space brakes, Q pulls in on the rope or the hose, E goes in at the hatch, V
 * looks through the visor, and Esc flies home. A gamepad does the same, and on a touch screen there are buttons.
 *
 * What the thrusters burn is out of the cylinders of the suit, and written down as they go (suitDoc.ts). The way home always works.
 */

import type { Line } from './airlock';
import { isHatchOpen } from './airlockHere';
import { setCutterShot, cutterShot } from './cutterView';
import type { FurnitureItem } from './furniture';
import { hatchSpot } from './hatchSpot';
import { DOOR_AT, HOSE_AT, REEL_AT } from './hatchBuild';
import { farFrom } from './hullFitting';
import { INK } from './machineScreen';
import { REACH, apart, atHatch, setOut, stepWalk, type Asks, type Outside, type V3, type Walk } from './spacewalk';
import { stationOutside } from './stationOutside';
import { minutesWords } from './suit';
import type { SuitOn } from './suitBuild';
import { gasIn, noteGasIn } from './suitDoc';
import { suitOn } from './suitsHere';
import { WalkView, type Other } from './walkView';
import { setOwnWalk } from './walkTick';
import { createWalkSound, type WalkSound } from './walkSound';

/** How fast the keys turn one, radians a second, and a drag, radians a pixel. */
const KEY_TURN = 1.3;
const DRAG = 0.0042;
/** So often it is written down how much gas is left, ms. */
const NOTE_MS = 5000;
const SAY_MS = 5000;
/** This much air or fuel is low. */
const LOW = { air: 60, gas: 0.15 } as const;

export interface WalkDeps {
  host: HTMLElement;
  roomId: string;
  hatch: FurnitureItem;
  /** The stand of the suit that they are in, and what that is made of. */
  stand: string;
  suit: SuitOn;
  line: Line;
  air: number;
  /** Who else is out there. */
  people(): readonly Other[];
}

/** What is around somebody who comes out of that hatch. */
export function outsideOf(hatch: FurnitureItem, bodies: ReturnType<typeof stationOutside>['bodies']): { around: Outside; reel(line: Exclude<Line, 'free'>): V3 } {
  const { x, y, z, rotY } = hatchSpot(hatch);
  const [s, c] = [Math.sin(rotY), Math.cos(rotY)];
  const at = ([px, py, pz]: readonly [number, number, number]): V3 => ({ x: x + px * c + pz * s, y: y + py, z: z - px * s + pz * c });
  const far = (p: V3): number => bodies.reduce((least, body) => Math.min(least, farFrom(body, p)), Infinity);
  // Everything there is, from above and from below.
  let [over, below] = [8, -5];
  while (over < 60 && bodies.some((body) => 'r' in body && Math.max(body.from.y, body.to.y) + body.r > over - 2.5)) over += 1;
  while (below > -60 && bodies.some((body) => 'r' in body && Math.min(body.from.y, body.to.y) - body.r < below + 2.5)) below -= 1;
  const flat = bodies.flatMap((body) => ('r' in body ? [] : body.outline.map(({ y }) => y)));
  return {
    around: { door: at([DOOR_AT[0], DOOR_AT[1], 1]), out: { x: s, y: 0, z: c }, reel: at(REEL_AT), far, over: Math.max(over, Math.max(...flat) + 2.5), below: Math.min(below, Math.min(...flat) - 2.5) },
    reel: (line) => at(line === 'rope' ? REEL_AT : HOSE_AT),
  };
}

const HELD: Readonly<Record<string, Partial<Record<keyof Asks, number>>>> = {
  KeyW: { ahead: 1 }, KeyS: { ahead: -1 }, KeyA: { right: -1 }, KeyD: { right: 1 }, KeyR: { up: 1 }, KeyF: { up: -1 },
  ArrowLeft: { turn: 1 }, ArrowRight: { turn: -1 }, ArrowUp: { tilt: 1 }, ArrowDown: { tilt: -1 },
};
const BRAKE = ['KeyX', 'Space'];

const STYLE = `
#walk-ui { position:absolute; inset:0; pointer-events:auto; touch-action:none; outline:none; cursor:grab; color:${INK.amber}; font-family:'SF Mono','Monaco','Consolas',monospace; user-select:none; -webkit-user-select:none; }
#walk-ui .dark { position:absolute; inset:0; background:#000; pointer-events:none; transition:opacity .7s ease-out; }
#walk-ui .visor { position:absolute; inset:0; pointer-events:none; display:none; box-shadow:inset 0 0 18vmin 6vmin #0b0d10; border-radius:0;
  background:radial-gradient(ellipse 74% 78% at 50% 48%, rgba(255,190,90,.05) 60%, rgba(10,11,14,.55) 88%, #0b0d10 100%); }
#walk-ui.inside .visor { display:block; }
#walk-ui .box { position:absolute; box-sizing:border-box; padding:11px 14px; border-radius:12px; background:rgba(6,9,14,.72); border:1px solid rgba(255,180,84,.28); font-size:12px; letter-spacing:1px; }
#walk-ui .gauges { left:20px; bottom:20px; width:min(270px,calc(100vw - 40px)); display:flex; flex-direction:column; gap:9px; }
#walk-ui .gauges div { display:flex; justify-content:space-between; gap:10px; }
#walk-ui .bar { height:10px; background:#18202c; border:1px solid #465062; border-radius:4px; overflow:hidden; display:block !important; }
#walk-ui .bar i { display:block; height:100%; }
#walk-ui .low { color:#ff8a50; }
#walk-ui .say { position:absolute; top:74px; left:50%; transform:translateX(-50%); width:max-content; max-width:min(600px,calc(100vw - 32px)); text-align:center; font-size:13px; line-height:1.45; color:${INK.bright}; text-shadow:0 1px 6px #000,0 0 2px #000; pointer-events:none; }
#walk-ui .does { top:16px; left:50%; transform:translateX(-50%); display:flex; flex-wrap:wrap; justify-content:center; gap:8px; padding:8px; width:max-content; max-width:calc(100vw - 24px); }
#walk-ui button { font:700 12px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1px; color:${INK.bright}; cursor:pointer; background:rgba(255,180,84,.12); border:1px solid rgba(255,180,84,.45); border-radius:8px; padding:9px 12px; }
#walk-ui button:hover, #walk-ui button:focus-visible { background:rgba(255,180,84,.3); outline:none; }
#walk-ui button.go { border-color:rgba(47,230,160,.8); background:rgba(47,230,160,.2); }
#walk-ui button[hidden] { display:none; }
#walk-ui .pad { display:none; right:16px; bottom:112px; grid-template-columns:repeat(3,52px); gap:6px; padding:8px; }
#walk-ui .pad button { padding:0; height:46px; font-size:16px; touch-action:none; }
@media (pointer:coarse) { #walk-ui .pad { display:grid; } #walk-ui .keys { display:none; } }
#walk-ui .hush { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
@media (pointer:coarse) and (max-width:640px) { #walk-ui .box.gauges { bottom:300px; } }
@media (max-width:640px) { #walk-ui .does { top:120px; } #walk-ui .say { top:180px; } #walk-ui .gauges { bottom:104px; width:200px; } }`;

const PAD: ReadonlyArray<readonly [code: string, sign: string, name: string]> = [
  ['KeyR', '⤒', 'Up'], ['KeyW', '▲', 'Ahead'], ['KeyX', '■', 'Brake'], ['KeyA', '◀', 'Left'], ['KeyS', '▼', 'Back'], ['KeyD', '▶', 'Right'], ['KeyF', '⤓', 'Down'],
];
const START: Readonly<Record<Line, string>> = {
  rope: 'You are on a rope of 30 m. W and S push ahead and back, A and D to the sides, R and F up and down. Drag to turn. X brakes, Q pulls you in.',
  hose: 'You are on a hose of 15 m, with air for as long as you like. W, A, S, D, R and F push you, drag to turn. X brakes, Q pulls you in.',
  free: 'You are free. W, A, S, D, R and F push you, drag to turn, and X brakes: nothing else does out here. Your suit flies home by itself if your air gets low.',
};

export interface WalkSession {
  /** Every frame. True once they are in again. */
  update(dt: number): boolean;
  dispose(): void;
}

export function startWalk({ host, roomId, hatch, stand, suit, line, air, people }: WalkDeps): WalkSession {
  const station = stationOutside(roomId);
  const { around, reel } = outsideOf(hatch, station.bodies);
  const walk: Walk = setOut(around, line, air, gasIn(stand));
  const view = new WalkView(station, roomId, suit, reel, people);
  setCutterShot(view);
  let sound: WalkSound | null = null;
  const held = new Set<string>();
  const touched = new Map<number, string>();
  let drag: { id: number; x: number; y: number } | null = null;
  let [turned, tilted] = [0, 0];
  let [sayUntil, notedAt, goesIn, warned] = [0, performance.now(), false, ''];
  let shut = !isHatchOpen();

  const root = document.createElement('div');
  root.id = 'walk-ui';
  root.tabIndex = 0;
  root.setAttribute('role', 'application');
  root.setAttribute('aria-label', 'Out in space. W, A, S, D, R and F push, the arrow keys turn, X brakes, Q pulls in on the rope, E goes in at the hatch, V changes the view, Escape flies home.');
  root.innerHTML = `<style>${STYLE}</style>
    <div class="visor"></div>
    <div class="box does"><button type="button" class="go" data-act="in" hidden>GO IN (E)</button><button type="button" data-act="pull"${line === 'free' ? ' hidden' : ''}>PULL IN (Q)</button><button type="button" data-act="home">FLY HOME (ESC)</button><button type="button" data-act="view">VISOR (V)</button></div>
    <div class="say"></div>
    <div class="box gauges">
      <div><span>🌬️ AIR</span><span class="air"></span></div><div class="bar"><i class="airBar"></i></div>
      <div><span>🔥 FUEL</span><span class="gas"></span></div><div class="bar"><i class="gasBar"></i></div>
      <div><span class="speed"></span><span class="off"></span></div>
    </div>
    <div class="box pad">${PAD.map(([code, sign, name]) => `<button type="button" data-hold="${code}" aria-label="${name}">${sign}</button>`).join('')}</div>
    <div class="hush" role="status" aria-live="polite"></div>
    <div class="dark" style="opacity:1"></div>`;
  const part = (name: string): HTMLElement => root.querySelector<HTMLElement>(`.${name}`)!;
  const [says, hush, dark, airIs, airBar, gasIs, gasBar, speedIs, offIs, inButton] = ['say', 'hush', 'dark', 'air', 'airBar', 'gas', 'gasBar', 'speed', 'off', 'go'].map(part);
  const say = (text: string, lasts = SAY_MS): void => {
    says.textContent = hush.textContent = text;
    sayUntil = performance.now() + lasts;
  };
  /** (It stays as it is while nothing changes.) */
  const show = (element: HTMLElement, text: string): void => { if (element.textContent !== text) element.textContent = text; };

  const goIn = (): void => {
    if (!atHatch(walk, around)) say('Go to the hatch first: it is where your rope comes from.');
    else goesIn = true;
  };
  const flyHome = (): void => {
    if (walk.home) return;
    walk.home = { why: 'asked', since: 0 };
    say('Your suit flies you home.');
  };
  const look = (): void => {
    view.inside = !view.inside;
    root.classList.toggle('inside', view.inside);
  };
  const act = (what: string | undefined): void => {
    if (what === 'in') goIn();
    else if (what === 'home') flyHome();
    else if (what === 'view') look();
  };

  // ── Hands ──────────────────────────────────────────────────────────────────

  const ours = (e: KeyboardEvent): boolean => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.getElementById('spacephone-container')?.classList.contains('active')) return false;
    const target = e.target as HTMLElement | null;
    return target === null || target === document.body || root.contains(target);
  };
  // In the capture phase: here the keys fly the player, and don't walk their feet.
  const onKeyDown = (e: KeyboardEvent): void => {
    if (!ours(e) || (e.key === 'Enter' && e.target instanceof HTMLButtonElement)) return;
    // (On the way home already, Esc steps back as it does at every machine.)
    if (e.key === 'Escape' && walk.home) return;
    sound ??= createWalkSound();
    if (e.key === 'Escape') flyHome();
    else if (e.code === 'KeyE' || e.code === 'KeyV') { if (!e.repeat) act(e.code === 'KeyE' ? 'in' : 'view'); }
    else if (HELD[e.code] || BRAKE.includes(e.code) || e.code === 'KeyQ') held.add(e.code);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onKeyUp = (e: KeyboardEvent): void => { held.delete(e.code); };
  const letGo = (): void => {
    held.clear();
    touched.clear();
    drag = null;
  };
  const onDown = (e: PointerEvent): void => {
    e.stopPropagation();
    sound ??= createWalkSound();
    const button = (e.target as HTMLElement).closest('button');
    const hold = button?.dataset.act === 'pull' ? 'KeyQ' : button?.dataset.hold;
    if (hold) touched.set(e.pointerId, hold);
    if (button && !hold) return;
    root.setPointerCapture(e.pointerId);
    if (!hold && !drag) drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onMove = (e: PointerEvent): void => {
    e.stopPropagation();
    if (drag?.id !== e.pointerId) return;
    // (As if one took hold of what one sees.)
    turned += (e.clientX - drag.x) * DRAG;
    tilted += (e.clientY - drag.y) * DRAG;
    [drag.x, drag.y] = [e.clientX, e.clientY];
  };
  const onUp = (e: PointerEvent): void => {
    e.stopPropagation();
    touched.delete(e.pointerId);
    if (drag?.id === e.pointerId) drag = null;
  };
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    act((e.target as HTMLElement).closest('button')?.dataset.act);
    root.focus({ preventScroll: true });
  };
  const stop = (e: Event): void => e.stopPropagation();

  /** What the keys, the buttons, the pointer and a gamepad ask for. */
  const asked = (dt: number): Asks => {
    const codes = [...held, ...touched.values()];
    const asks: Asks = { ahead: 0, right: 0, up: 0, turn: turned, tilt: tilted, brake: codes.some((code) => BRAKE.includes(code)), pull: codes.includes('KeyQ') };
    [turned, tilted] = [0, 0];
    for (const code of codes) {
      const { ahead = 0, right = 0, up = 0, turn = 0, tilt = 0 } = HELD[code] ?? {};
      asks.ahead += ahead;
      asks.right += right;
      asks.up += up;
      asks.turn += turn * KEY_TURN * dt;
      asks.tilt += tilt * KEY_TURN * dt;
    }
    const pad = navigator.getGamepads?.().find((one) => one?.connected);
    if (pad) {
      const axis = (i: number): number => { const v = pad.axes[i] ?? 0; return Math.abs(v) < 0.15 ? 0 : v; };
      const press = (i: number): number => pad.buttons[i]?.value ?? 0;
      asks.right += axis(0);
      asks.ahead -= axis(1);
      asks.turn -= axis(2) * KEY_TURN * 1.3 * dt;
      asks.tilt -= axis(3) * KEY_TURN * dt;
      asks.up += press(7) - press(6);
      asks.brake ||= press(0) > 0.5;
      asks.pull ||= press(2) > 0.5;
      if (press(1) > 0.5 && atHatch(walk, around)) goesIn = true;
    }
    return asks;
  };

  // ── What it says ───────────────────────────────────────────────────────────

  const warn = (what: string, text: string): void => {
    if (warned === what) return;
    warned = what;
    sound?.warn();
    say(text, 8000);
  };
  const tell = (): void => {
    const all = Math.max(1, air);
    show(airIs, line === 'hose' ? 'FROM THE HOSE' : minutesWords(walk.air));
    airBar.style.cssText = `width:${line === 'hose' ? 100 : (100 * walk.air) / all}%; background:${walk.air < LOW.air ? '#ff8a50' : '#7fd0ff'}`;
    airIs.classList.toggle('low', walk.air < LOW.air);
    show(gasIs, `${Math.round(walk.gas * 100)}%`);
    gasBar.style.cssText = `width:${100 * walk.gas}%; background:${walk.gas < LOW.gas ? '#ff8a50' : '#ffb454'}`;
    gasIs.classList.toggle('low', walk.gas < LOW.gas);
    show(speedIs, `${Math.hypot(walk.v.x, walk.v.y, walk.v.z).toFixed(1)} m/s`);
    show(offIs, line === 'free' ? `${Math.round(apart(walk.at, around.door))} m OFF` : `${Math.round(apart(walk.at, around.reel))} OF ${REACH[line]} m`);
    inButton.hidden = !atHatch(walk, around);
    if (walk.home?.why === 'air') warn('air', 'Your air is low: your suit flies you home.');
    else if (walk.home?.why === 'far') warn('far', 'That is as far as it goes: your suit flies you back.');
    else if (!walk.home && walk.gas <= 0) warn('gas', line === 'free' ? 'Your cylinders are empty, but for what it takes to fly home: press Esc.' : 'Your cylinders are empty. Pull yourself in with Q, or press Esc.');
    else if (!walk.home && walk.gas < LOW.gas) warn('low', 'You have little fuel left.');
    if (sayUntil && performance.now() > sayUntil) {
      sayUntil = 0;
      says.textContent = '';
    }
  };
  const note = (): void => {
    notedAt = performance.now();
    if (suitOn() === stand && Math.abs(gasIn(stand) - walk.gas) > 0.001) noteGasIn(stand, walk.gas);
  };

  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onUp);
  root.addEventListener('click', onClick);
  root.addEventListener('wheel', stop);
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', letGo);
  host.append(root);
  root.focus({ preventScroll: true });
  requestAnimationFrame(() => { dark.style.opacity = '0'; });
  say(START[line], 14000);

  return {
    update(frame) {
      const dt = Math.min(0.1, frame);
      // (The suit is not theirs any more: the stand is gone, or the room.)
      if (suitOn() !== stand) return true;
      const there = stepWalk(walk, asked(dt), dt, around);
      if (walk.bump > 0.4) sound?.bump(walk.bump);
      sound?.tick(walk.burn ? Math.hypot(walk.burn.x, walk.burn.y, walk.burn.z) : 0);
      setOwnWalk({ ...walk.at, yaw: walk.yaw, pitch: walk.pitch, line, burns: walk.burn !== null });
      view.tick(walk, dt);
      tell();
      if (shut !== !isHatchOpen()) {
        shut = !shut;
        if (shut) say('There is air in the airlock again. The hatch lets you in all the same.', 8000);
      }
      if (performance.now() - notedAt > NOTE_MS) note();
      return there || goesIn;
    },
    dispose() {
      note();
      setOwnWalk(null);
      if (cutterShot() === view) setCutterShot(null);
      view.dispose();
      sound?.dispose();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', letGo);
      root.remove();
    },
  };
}
