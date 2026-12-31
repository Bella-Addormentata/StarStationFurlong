/**
 * 👩‍🚀 Out in space: the player flies about around the station in their suit (hatchUI.ts lets them out).
 *
 * 🖐️ At the hatch they work what is on the hull there (hatchParts.ts) by clicking on it: its lever, its valve, the ends of the tether and of
 * the air hose, and the doorway to go in. With C they hold on there, and have all of it before them, with the screen.
 *
 * How they move is spacewalk.ts's, and what they see walkView.ts's. Here is what they do: W and S push ahead and back, A and D to the sides,
 * R and F up and down, dragging or the arrow keys turn, X or Space brakes, Q pulls in on the rope or the hose, E goes in at the hatch, V
 * looks through the visor, and Esc flies home. A gamepad does the same, and on a touch screen there are buttons.
 *
 * 🧑‍🏭 And they build modules by hand out there (fitOutside.ts): G takes parts at the hatch, sets one in at its ghost, and welds it on while it is
 * held. A click on the ghost and a button held down on the glowing spots do the same.
 *
 * 🪢 And they fit hoses between the modules (hoseOutside.ts): H, or the button for it, does what comes next, and a click works each of a hose's parts.
 *
 * 📻 With the gauges is the readout of their radio (radioReadout.ts): 1 to 9 pick a channel, 0 turns it off, and M mutes them.
 *
 * What the thrusters burn is out of the cylinders of the suit, and written down as they go (suitDoc.ts). The way home always works.
 */

import * as THREE from 'three';
import type { Line } from './airlock';
import { isHatchOpen, letAirIn, pumpOut, setHatch, whyNotPumped } from './airlockHere';
import { setCutterShot, cutterShot } from './cutterView';
import { FitOutside, type Target } from './fitOutside';
import type { FurnitureItem } from './furniture';
import type { FitSaid } from './handFitting';
import type { FindSpot } from './cratesHere';
import { HoseOutside, type HoseTarget } from './hoseOutside';
import { hatchSpot } from './hatchSpot';
import { DOOR_AT, hatchDeskOf } from './hatchBuild';
import { sideOf, type HatchPart } from './hatchParts';
import { hatchDoes, hatchWords, isFirstPart, paintHatch, type HatchView } from './hatchScreen';
import { hatchNow } from './hatchState';
import { farFrom } from './hullFitting';
import { INK } from './machineScreen';
import { partWords, partsUI } from './partsUI';
import { chestOf } from './radioPanel';
import { mountReadout, pressRadioKey } from './radioReadout';
import { getRadio } from './radioSet';
import { NOTHING, REACH, ROUND, apart, atHatch, changeLine, pullUpTo, setOut, stepWalk, turnsTo, type Asks, type Outside, type V3, type Walk } from './spacewalk';
import { siteRooms } from './siteRooms';
import { stationOutside } from './stationOutside';
import { minutesWords } from './suit';
import type { SuitOn } from './suitBuild';
import { gasIn, noteGasIn } from './suitDoc';
import { suitOn } from './suitsHere';
import { WalkView, pawsOf, type Other } from './walkView';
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
  /** They changed it out there. */
  tookLine(line: Line): void;
  /** What they have with them for a module that they build by hand (fitOutside.ts), and 🪢 the hose (hoseOutside.ts), for the others. */
  fits(said: FitSaid | null): void;
  /** Where a crate finds a place in the airlock, and may they edit that? */
  find: FindSpot;
  edits(): boolean;
}

/** How high and how low one is past everything there is. */
function lanesAround(bodies: ReturnType<typeof stationOutside>['bodies']): Pick<Outside, 'over' | 'below'> {
  let [over, below] = [8, -5];
  while (over < 60 && bodies.some((body) => 'r' in body && Math.max(body.from.y, body.to.y) + body.r > over - 2.5)) over += 1;
  while (below > -60 && bodies.some((body) => 'r' in body && Math.min(body.from.y, body.to.y) - body.r < below + 2.5)) below -= 1;
  const flat = bodies.flatMap((body) => ('r' in body ? [] : body.outline.map(({ y }) => y)));
  return { over: Math.max(over, Math.max(...flat) + 2.5), below: Math.min(below, Math.min(...flat) - 2.5) };
}

/** What is around somebody who comes out of that hatch, where on its pole the lines come from, and where it is itself. */
export function outsideOf(hatch: FurnitureItem, bodies: ReturnType<typeof stationOutside>['bodies']): { around: Outside; reel(line: Exclude<Line, 'free'>): V3; hull: V3 } {
  const { x, y, z, rotY } = hatchSpot(hatch);
  const { hooks } = sideOf(true);
  const [s, c] = [Math.sin(rotY), Math.cos(rotY)];
  const at = ([px, py, pz]: readonly [number, number, number]): V3 => ({ x: x + px * c + pz * s, y: y + py, z: z - px * s + pz * c });
  const far = (p: V3): number => bodies.reduce((least, body) => Math.min(least, farFrom(body, p)), Infinity);
  return {
    around: { door: at([DOOR_AT[0], DOOR_AT[1], 1]), out: { x: s, y: 0, z: c }, reel: at(hooks.rope), far, ...lanesAround(bodies) },
    reel: (line) => at(hooks[line]),
    hull: { x, y, z },
  };
}

/** So far from a part they weld on it, m. */
const BY_IT = 2.4;

const HELD: Readonly<Record<string, Partial<Record<keyof Asks, number>>>> = {
  KeyW: { ahead: 1 }, KeyS: { ahead: -1 }, KeyA: { right: -1 }, KeyD: { right: 1 }, KeyR: { up: 1 }, KeyF: { up: -1 },
  ArrowLeft: { turn: 1 }, ArrowRight: { turn: -1 }, ArrowUp: { tilt: 1 }, ArrowDown: { tilt: -1 },
};
const BRAKE = ['KeyX', 'Space'];
const OWN_KEYS: Readonly<Record<string, string>> = { KeyE: 'in', KeyV: 'view', KeyC: 'hold' };
/** A pointer that moves no more than this is a click, pixels. */
const CLICK = 6;
const TOO_FAR = 'Go to the hatch first.';
const FIT = 'KeyG';
const HOSE = 'KeyH';

const STYLE = `
#walk-ui { position:absolute; inset:0; pointer-events:auto; touch-action:none; outline:none; cursor:grab; color:${INK.amber}; font-family:'SF Mono','Monaco','Consolas',monospace; user-select:none; -webkit-user-select:none; }
#walk-ui .dark { position:absolute; inset:0; background:#000; pointer-events:none; transition:opacity .7s ease-out; }
#walk-ui .visor { position:absolute; inset:0; pointer-events:none; display:none; box-shadow:inset 0 0 18vmin 6vmin #0b0d10; border-radius:0;
  background:radial-gradient(ellipse 74% 78% at 50% 48%, rgba(255,190,90,.05) 60%, rgba(10,11,14,.55) 88%, #0b0d10 100%); }
#walk-ui.inside .visor { display:block; }
#walk-ui.at-hatch { cursor:default; }
#walk-ui.at-hatch .visor, #walk-ui.at-hatch .box, #walk-ui.at-hatch .say { display:none; }
#walk-ui.points { cursor:pointer; }
#walk-ui .box { position:absolute; box-sizing:border-box; padding:11px 14px; border-radius:12px; background:rgba(6,9,14,.72); border:1px solid rgba(255,180,84,.28); font-size:12px; letter-spacing:1px; }
#walk-ui .gauges { left:20px; bottom:20px; width:min(270px,calc(100vw - 40px)); display:flex; flex-direction:column; gap:9px; }
#walk-ui .gauges > div { display:flex; justify-content:space-between; gap:10px; }
#walk-ui .bar { height:10px; background:#18202c; border:1px solid #465062; border-radius:4px; overflow:hidden; display:block !important; }
#walk-ui .bar i { display:block; height:100%; }
#walk-ui .low { color:#ff8a50; }
#walk-ui .say { position:absolute; top:74px; left:50%; transform:translateX(-50%); width:max-content; max-width:min(600px,calc(100vw - 32px)); text-align:center; font-size:13px; line-height:1.45; color:${INK.bright}; text-shadow:0 1px 6px #000,0 0 2px #000; pointer-events:none; }
#walk-ui .does { top:16px; left:50%; transform:translateX(-50%); display:flex; flex-wrap:wrap; justify-content:center; gap:8px; padding:8px; width:max-content; max-width:calc(100vw - 24px); }
#walk-ui button { font:700 12px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1px; color:${INK.bright}; cursor:pointer; background:rgba(255,180,84,.12); border:1px solid rgba(255,180,84,.45); border-radius:8px; padding:9px 12px; }
#walk-ui button:hover, #walk-ui button:focus-visible { background:rgba(255,180,84,.3); outline:none; }
#walk-ui .radio > * { flex:1; }
@media (pointer:fine) { #walk-ui .radio :is([data-radio=down], [data-radio=up]) { display:none; } }
#walk-ui .radio button { padding:0 7px; }
#walk-ui button.go { border-color:rgba(47,230,160,.8); background:rgba(47,230,160,.2); }
#walk-ui button[hidden] { display:none; }
#walk-ui .pad { display:none; right:16px; bottom:112px; grid-template-columns:repeat(3,52px); gap:6px; padding:8px; }
#walk-ui .pad button { padding:0; height:46px; font-size:16px; touch-action:none; }
@media (pointer:coarse) { #walk-ui .pad { display:grid; } #walk-ui .keys { display:none; } }
#walk-ui .fit { right:20px; bottom:58px; width:min(300px,calc(100vw - 40px)); display:flex; flex-direction:column; gap:7px; line-height:1.4; }
#walk-ui .fit[hidden] { display:none; }
#walk-ui .fit div { display:flex; justify-content:space-between; gap:10px; }
#walk-ui .fit .has { color:#39f0a8; }
#walk-ui .hush { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
#walk-ui .stack { display:contents; }
@media (pointer:coarse), (max-width:640px) { #walk-ui .stack { position:absolute; left:20px; bottom:20px; display:flex; flex-direction:column; gap:10px; } #walk-ui .stack .box { position:static; } #walk-ui .stack .fit { order:-1; width:200px; gap:5px; padding:9px 12px; font-size:11px; letter-spacing:.5px; } }
@media (max-width:640px) { #walk-ui .does { top:120px; } #walk-ui .say { top:262px; } #walk-ui .stack { bottom:104px; } #walk-ui .gauges { width:200px; } }
@media (pointer:coarse) and (max-width:640px) { #walk-ui .stack { display:contents; } #walk-ui .stack .box { position:absolute; left:12px; } #walk-ui .stack .gauges { bottom:112px; width:calc(100vw - 222px); font-size:11px; letter-spacing:0; padding:9px 10px; } #walk-ui .stack .fit { right:12px; bottom:292px; width:auto; } #walk-ui .radio :is(.radio-ch, .radio-who) { display:none; } #walk-ui .radio > * { gap:4px; } }
@media (pointer:coarse) and (max-height:480px) { #walk-ui .say { max-width:calc(100vw - 460px); } }`

const PAD: ReadonlyArray<readonly [code: string, sign: string, name: string]> = [
  ['KeyR', '⤒', 'Up'], ['KeyW', '▲', 'Ahead'], ['KeyX', '■', 'Brake'], ['KeyA', '◀', 'Left'], ['KeyS', '▼', 'Back'], ['KeyD', '▶', 'Right'], ['KeyF', '⤓', 'Down'],
];
const PUSHES = 'W A S D R F push you, drag to turn. X brakes';
const RADIO = '1 to 9 pick a channel of the radio, M mutes you.';
const START: Readonly<Record<Line, string>> = { rope: `${PUSHES}, Q pulls you in. ${RADIO}`, hose: `${PUSHES}, Q pulls you in. ${RADIO}`, free: `${PUSHES}: nothing else does. ${RADIO}` };

export interface WalkSession {
  /** Every frame. True once they are in again. */
  update(dt: number): boolean;
  dispose(): void;
}

export function startWalk({ host, roomId, hatch, stand, suit, line: first, air, people, tookLine, fits, find, edits }: WalkDeps): WalkSession {
  const station = stationOutside(roomId);
  const { around, reel, hull } = outsideOf(hatch, station.bodies);
  const desk = hatchDeskOf(station.group.children.find(({ userData }) => userData.hatch === hatch.id));
  const walk: Walk = setOut(around, first, air, gasIn(stand));
  if (desk) desk.line = first;
  const view = new WalkView(station, roomId, suit, reel, people);
  setCutterShot(view);
  let sound: WalkSound | null = null;
  const held = new Set<string>();
  const touched = new Map<number, string>();
  let drag: { id: number; x: number; y: number; far: number } | null = null;
  let [turned, tilted] = [0, 0];
  let [sayUntil, notedAt, goesIn, warned] = [0, performance.now(), false, ''];
  let shut = !isHatchOpen();
  let crossWas: number | null = null;

  const root = document.createElement('div');
  root.id = 'walk-ui';
  root.tabIndex = 0;
  root.setAttribute('role', 'application');
  root.setAttribute('aria-label', 'Out in space. W, A, S, D, R and F push, the arrow keys turn, X brakes, Q pulls in on the rope, E goes in at the hatch, C holds on at its lever, its valve and the ends of the lines, G takes parts for a module there, sets one in at its place and welds it on while it is held, H takes a hose there, clips it on at a port of a module and turns its valve, V changes the view, 1 to 9 pick a channel of the radio, 0 turns it off, M mutes you, Escape flies home.');
  root.innerHTML = `<style>${STYLE}</style>
    <div class="visor"></div>
    <div class="box does"><button type="button" class="go" data-act="in" hidden>GO IN (E)</button><button type="button" data-act="take" class="go take" hidden>TAKE PARTS (G)</button><button type="button" data-act="hose" class="go hoses" hidden>TAKE A HOSE (H)</button><button type="button" data-act="hold" class="desk" hidden>HOLD ON (C)</button><button type="button" data-act="pull" class="pull">PULL IN (Q)</button><button type="button" data-act="home">FLY HOME (ESC)</button><button type="button" data-act="view">VISOR (V)</button></div>
    <div class="say"></div>
    <div class="stack"><div class="box gauges">
      <div><span>🌬️ AIR</span><span class="air"></span></div><div class="bar"><i class="airBar"></i></div>
      <div><span>🔥 FUEL</span><span class="gas"></span></div><div class="bar"><i class="gasBar"></i></div>
      <div><span class="speed"></span><span class="off"></span></div>
      <div class="radio"></div>
    </div>
    <div class="box fit" hidden>
      <div><span class="site"></span><span class="percent"></span></div><div class="bar"><i class="siteBar"></i></div>
      <div class="step"></div><div class="needs"></div><div class="has"></div>
    </div>
    <div class="box fit hose" hidden></div></div>
    <div class="box pad">${PAD.map(([code, sign, name]) => `<button type="button" data-hold="${code}" aria-label="${name}">${sign}</button>`).join('')}</div>
    <div class="hush" role="status" aria-live="polite"></div>
    <div class="dark" style="opacity:1"></div>`;
  const part = (name: string): HTMLElement => root.querySelector<HTMLElement>(`.${name}`)!;
  const [says, hush, dark, airIs, airBar, gasIs, gasBar, speedIs, offIs, inButton, deskButton, pullButton, takeButton, fitBox, siteIs, percentIs, siteBar, stepIs, needsIs, hasIs, hoseButton, hoseBox] = ['say', 'hush', 'dark', 'air', 'airBar', 'gas', 'gasBar', 'speed', 'off', 'go', 'desk', 'pull', 'take', 'fit', 'site', 'percent', 'siteBar', 'step', 'needs', 'has', 'hoses', 'hose'].map(part);
  const say = (text: string, lasts = SAY_MS): void => {
    says.textContent = hush.textContent = text;
    sayUntil = performance.now() + lasts;
  };
  /** (It stays as it is while nothing changes.) */
  const show = (element: HTMLElement, text: string): void => { if (element.textContent !== text) element.textContent = text; };

  const goIn = (): void => {
    if (!atHatch(walk, around)) say(TOO_FAR);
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
    else if (what === 'hold') stepUp();
    else if (what === 'take') pressFit();
    else if (what === 'hose') hoses.press();
  };

  // ── 🧑‍🏭 The modules that are being built ──────────────────────────────────────

  const rooms = siteRooms(roomId, around.door);
  let has: { fit: FitSaid | null; hose: FitSaid['hose'] | null } = { fit: null, hose: null };
  const carries = (more: Partial<typeof has>): void => {
    has = { ...has, ...more };
    const said = has.fit || has.hose ? { kinds: [], ...has.fit, ...(has.hose && { hose: has.hose }) } : null;
    view.carry(said);
    fits(said);
    sound?.clank();
  };
  const fit = new FitOutside({
    rooms, at: () => walk.at, atHatch: () => atHatch(walk, around), people, say,
    solid(bodies) {
      station.bodies.push(...bodies);
      Object.assign(around, lanesAround(station.bodies));
    },
    carries: (said) => carries({ fit: said }),
  });
  // 🪢 …and the hoses.
  const hoses = new HoseOutside({
    roomId, rooms, me: () => walk, atHatch: () => atHatch(walk, around), people, paws: pawsOf, say, far: around.far,
    carries: (said) => carries({ hose: said }), isBusy: () => has.fit !== null, find, edits,
  });
  station.group.add(fit.group, hoses.group);
  /** G, but not with a hose in their paws. */
  const pressFit = (): void => (hoses.has ? say('You have a hose in your paws: clip it on first, or go in once to put it back.') : fit.press());
  /** The pointer that they hold down to weld, and on which spot it is. */
  let welds: { id: number; at: PointerEvent; spot: number } | null = null;
  const targetAt = (e: MouseEvent): Target | null => (walk.home || hoses.has ? null : fit.pick(rayTo(e).ray));
  const hoseAt = (e: MouseEvent): HoseTarget | null => (walk.home ? null : hoses.pick(rayTo(e).ray));

  // ── 🖐️ What there is to work on the hull ───────────────────────────────────

  const ray = new THREE.Raycaster();
  const rayTo = ({ clientX, clientY }: MouseEvent): THREE.Raycaster => {
    ray.setFromCamera(new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, 1 - (clientY / window.innerHeight) * 2), view.camera);
    return ray;
  };
  const shown = (): HatchView => ({ ...hatchNow(hatch.id), isOutside: true, at: { whyNot: whyNotPumped(), suit: { air: walk.air, gas: walk.gas }, arms: false, away: null, line: walk.line } });
  const take = (line: Line): void => {
    changeLine(walk, line, air);
    tookLine(walk.line);
    if (desk) desk.line = walk.line;
  };
  const works: Readonly<Record<HatchPart, () => void>> = {
    lever: () => setHatch(!isHatchOpen()),
    valve: () => { const { phase } = hatchNow(hatch.id); if (phase === 'air' || phase === 'filling') pumpOut(); else letAirIn(); },
    rope: () => take(walk.line === 'rope' ? 'free' : 'rope'),
    hose: () => take(walk.line === 'hose' ? 'free' : 'hose'),
    door: () => { goesIn = true; },
  };
  const wordsOf = (part: HatchPart): string => { const does = hatchDoes(shown()).find(({ act: one }) => one === part); return does ? partWords(does) : ''; };
  /** They click on it as they fly by. */
  const workOn = (part: HatchPart): void => {
    if (walk.home) return;
    if (!atHatch(walk, around)) return say(TOO_FAR);
    if (hatchDoes(shown()).some((does) => does.act === part && does.why === null)) works[part]();
    say(wordsOf(part), 4000);
  };
  /** The part of a hose that a mouse is on. */
  let onHose = '';
  const pointHose = (at: HoseTarget | null): void => {
    const is = JSON.stringify(at);
    if (is === onHose) return;
    onHose = is;
    const words = hoses.point(at);
    if (words) say(words, 4000);
  };
  let pointed: HatchPart | null = null;
  const pointAt = (part: HatchPart | null): void => {
    if (part === pointed) return;
    pointed = part;
    desk?.point(part);
    root.classList.toggle('points', part !== null);
    if (part) say(wordsOf(part), 4000);
  };
  const at = partsUI<HatchPart>({
    id: 'hatch-outside-capture',
    label: 'Airlock, from outside. Arrow keys go between the lever, the valve, the ends of the tether and the air hose, and the way in; Enter works what is selected. Escape lets go.',
    strip: 'AIRLOCK · ESC TO LET GO',
    parts: () => hatchDoes(shown()),
    isFirst: (part) => isFirstPart(shown())(part),
    pick: (from) => desk?.pick(from),
    point: (part) => desk?.point(part),
    show: () => desk?.screen.paint((c2d) => paintHatch(c2d, shown())),
    words: (focus) => hatchWords(shown(), focus),
    work: (part) => works[part](),
    ray: rayTo,
    leave: () => letGoOfIt(),
  });
  let holdsOn = false;
  const stepUp = (): void => {
    if (holdsOn || !desk || walk.home) return;
    if (!atHatch(walk, around)) return say(TOO_FAR);
    pointAt(null);
    holdsOn = desk.isUsed = true;
    letGo();
    view.desk = { hull, out: around.out };
    root.classList.add('at-hatch');
    at.mount(root);
  };
  const letGoOfIt = (): void => {
    if (!holdsOn || !desk) return;
    holdsOn = desk.isUsed = false;
    at.unmount();
    view.desk = null;
    root.classList.remove('at-hatch');
    root.focus({ preventScroll: true });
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
    if (pressRadioKey(e)) {
      // (It is at hand while they hold on at the hatch, too.)
    } else if (holdsOn) {
      // (The arrow keys go between the parts. Whoever flies on lets go of it.)
      const goesOn = HELD[e.code] && !e.code.startsWith('Arrow');
      if (!goesOn && !['Escape', 'KeyC', 'KeyE', FIT, HOSE].includes(e.code)) return;
      letGoOfIt();
      if (goesOn) held.add(e.code);
      else if (e.code === 'KeyE') goIn();
      else if (e.code === FIT) pressFit();
      else if (e.code === HOSE) hoses.press();
    } else if (e.key === 'Escape') flyHome();
    else if (OWN_KEYS[e.code]) { if (!e.repeat) act(OWN_KEYS[e.code]); }
    else if (e.code === FIT) {
      if (!e.repeat && !walk.home) pressFit();
      held.add(FIT);
    } else if (e.code === HOSE) {
      if (!e.repeat && !walk.home) hoses.press();
    } else if (HELD[e.code] || BRAKE.includes(e.code) || e.code === 'KeyQ') held.add(e.code);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onKeyUp = (e: KeyboardEvent): void => { held.delete(e.code); };
  const letGo = (): void => {
    held.clear();
    touched.clear();
    drag = null;
    welds = null;
  };
  const onDown = (e: PointerEvent): void => {
    e.stopPropagation();
    if (holdsOn) return;
    sound ??= createWalkSound();
    const button = (e.target as HTMLElement).closest('button');
    const hold = button?.dataset.act === 'pull' ? 'KeyQ' : button?.dataset.hold;
    if (hold) touched.set(e.pointerId, hold);
    if (button && !hold) return;
    root.setPointerCapture(e.pointerId);
    const target = hold ? null : targetAt(e);
    if (target?.what === 'spot') welds = { id: e.pointerId, at: e, spot: target.i };
    else if (!hold && !drag) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: 0 };
  };
  const onMove = (e: PointerEvent): void => {
    e.stopPropagation();
    // (With a mouse: what is under it that they can get hold of.)
    if (welds?.id === e.pointerId) welds.at = e;
    else if (!drag && !holdsOn && e.pointerType === 'mouse') {
      pointAt((e.target === root && atHatch(walk, around) && desk?.pick(rayTo(e))) || null);
      const target = !pointed && e.target === root ? targetAt(e) : null;
      const hose = !pointed && !target && e.target === root ? hoseAt(e) : null;
      pointHose(hose);
      if (!pointed) root.classList.toggle('points', target !== null || hose !== null);
    }
    if (drag?.id !== e.pointerId) return;
    // (As if one took hold of what one sees.)
    turned += (e.clientX - drag.x) * DRAG;
    tilted += (e.clientY - drag.y) * DRAG;
    drag.far += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
    [drag.x, drag.y] = [e.clientX, e.clientY];
  };
  const onUp = (e: PointerEvent): void => {
    e.stopPropagation();
    touched.delete(e.pointerId);
    if (welds?.id === e.pointerId) welds = null;
    if (drag?.id !== e.pointerId) return;
    const isClick = drag.far < CLICK && e.type === 'pointerup';
    drag = null;
    if (!isClick) return;
    const part = desk?.pick(rayTo(e));
    const target = part ? null : targetAt(e);
    if (part) workOn(part);
    else if (target?.what === 'ghost') fit.place(target.no);
    else if (!target) {
      const hose = hoseAt(e);
      if (hose) hoses.click(hose);
    }
  };
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    act((e.target as HTMLElement).closest('button')?.dataset.act);
    if (!holdsOn) root.focus({ preventScroll: true });
  };
  const stop = (e: Event): void => e.stopPropagation();

  /** They have turned away from what they are fitting. */
  let looksAway = false;
  /** The button of the gamepad that is G is down. */
  let padFits = false;
  let padHose = false;
  /** What the keys, the buttons, the pointer and a gamepad ask for. */
  const asked = (dt: number): Asks => {
    if (holdsOn) return NOTHING;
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
      const fits = press(3) > 0.5;
      if (fits && !padFits && !walk.home) pressFit();
      padFits = fits;
      // 🪢 Its cross: ▴ is H. 📻 ◂ and ▸ change the channel, ▾ mutes.
      const hose = press(12) > 0.5;
      if (hose && !padHose && !walk.home) hoses.press();
      padHose = hose;
      const cross = [14, 15, 13].find((i) => press(i) > 0.5) ?? null;
      if (cross !== null && cross !== crossWas) {
        if (cross === 13) pressRadioKey({ code: 'KeyM', repeat: false });
        else getRadio()?.step(cross === 15 ? 1 : -1);
      }
      crossWas = cross;
    }
    // (What they carry has to be pushed along, too.)
    for (const way of ['ahead', 'right', 'up'] as const) asks[way] *= fit.push * hoses.push;
    // They hold on to what they are fitting, get near it, and look at it until they look elsewhere themselves.
    const spot = fit.worksAt;
    if (!spot) {
      looksAway = false;
      // Where it goes, if they were too far from there: they turn to that, unless they look around themselves.
      const sought = fit.sought ?? hoses.sought;
      if (sought) {
        const to = turnsTo(walk, sought, 1.8 * dt);
        if (Math.abs(asks.turn) + Math.abs(asks.tilt) > 0.004 || Math.abs(to.turn) + Math.abs(to.tilt) < 0.004) fit.sought = hoses.sought = null;
        else Object.assign(asks, to);
      }
    } else {
      fit.sought = null;
      if (Math.abs(asks.ahead) + Math.abs(asks.right) + Math.abs(asks.up) < 0.05) {
        pullUpTo(walk, spot, BY_IT, dt);
        const next = { x: walk.at.x + walk.v.x * 0.2, y: walk.at.y + walk.v.y * 0.2, z: walk.at.z + walk.v.z * 0.2 };
        if (fit.shut().some((hull) => farFrom(hull, next) < ROUND)) walk.v = { x: 0, y: 0, z: 0 };
      }
      looksAway ||= Math.abs(asks.turn) + Math.abs(asks.tilt) > 0.004;
      if (!looksAway) Object.assign(asks, turnsTo(walk, spot, 1.8 * dt));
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
  const tellOfHose = (): boolean => {
    const [is, button] = holdsOn || walk.home ? [null, null] : [hoses.words(), hoses.button];
    hoseButton.hidden = button === null;
    if (button) show(hoseButton, button);
    hoseBox.hidden = is === null;
    if (!is) return false;
    const rows = [[is.name, is.state], ...is.rows];
    const key = JSON.stringify(rows);
    if (hoseBox.dataset.shows === key) return true;
    hoseBox.dataset.shows = key;
    hoseBox.replaceChildren(...rows.map((row) => {
      const line = document.createElement('div');
      line.append(...row.map((text) => Object.assign(document.createElement('span'), { textContent: text })));
      return line;
    }));
    return true;
  };
  const tellOfSite = (): void => {
    const is = tellOfHose() || holdsOn || walk.home ? null : fit.words();
    fitBox.hidden = is === null;
    takeButton.hidden = !is?.mayTake;
    if (!is) return;
    show(siteIs, `🏗️ ${is.name}`);
    show(percentIs, `${is.percent}%`);
    siteBar.style.cssText = `width:${is.percent}%; background:#39f0a8`;
    show(stepIs, is.step);
    show(needsIs, is.needs && `IT TAKES ${is.needs}`);
    show(hasIs, is.has && `YOU HAVE ${is.has}`);
  };
  const tell = (): void => {
    const all = Math.max(1, air);
    const { line } = walk;
    show(airIs, line === 'hose' ? 'FROM THE HOSE' : minutesWords(walk.air));
    airBar.style.cssText = `width:${line === 'hose' ? 100 : (100 * walk.air) / all}%; background:${walk.air < LOW.air ? '#ff8a50' : '#7fd0ff'}`;
    airIs.classList.toggle('low', walk.air < LOW.air);
    show(gasIs, `${Math.round(walk.gas * 100)}%`);
    gasBar.style.cssText = `width:${100 * walk.gas}%; background:${walk.gas < LOW.gas ? '#ff8a50' : '#ffb454'}`;
    gasIs.classList.toggle('low', walk.gas < LOW.gas);
    show(speedIs, `${Math.hypot(walk.v.x, walk.v.y, walk.v.z).toFixed(1)} m/s`);
    show(offIs, line === 'free' ? `${Math.round(apart(walk.at, around.door))} m OFF` : `${Math.round(apart(walk.at, around.reel))} OF ${REACH[line]} m`);
    inButton.hidden = !atHatch(walk, around);
    deskButton.hidden = inButton.hidden || !desk || walk.home !== null;
    pullButton.hidden = line === 'free';
    tellOfSite();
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
  const radio = getRadio();
  const showRadio = (): void => { if (radio) view.showRadio(chestOf(radio.view())); };
  const noRadio = [mountReadout(part('radio'), ['down', 'up', 'mute']), radio?.onChange(showRadio)];
  showRadio();
  root.focus({ preventScroll: true });
  requestAnimationFrame(() => { dark.style.opacity = '0'; });
  say(START[first], 14000);

  return {
    update(frame) {
      const dt = Math.min(0.1, frame);
      // (The suit is not theirs any more: the stand is gone, or the room.)
      if (suitOn() !== stand) return true;
      if (holdsOn) walk.v = { x: 0, y: 0, z: 0 };
      const there = stepWalk(walk, asked(dt), dt, around);
      if (walk.home) {
        letGoOfIt();
        // (The suit flies them, and no hose is to hold them back.)
        hoses.drop();
      }
      hoses.hold(walk);
      if (holdsOn) at.update(dt);
      if (walk.bump > 0.4) sound?.bump(walk.bump);
      sound?.tick(walk.burn ? Math.hypot(walk.burn.x, walk.burn.y, walk.burn.z) : 0, fit.isWelding);
      setOwnWalk({ ...walk.at, yaw: walk.yaw, pitch: walk.pitch, line: walk.line, burns: walk.burn !== null });
      view.worksAt = fit.worksAt;
      view.shut = fit.shut();
      view.tick(walk, dt);
      if (welds) {
        // (It stays on a spot until that is done, also as the picture sways.)
        const target = targetAt(welds.at);
        if (target?.what === 'spot') welds.spot = target.i;
      }
      fit.tick(dt, { works: held.has(FIT) || padFits, spot: welds?.spot ?? null }, view.camera);
      hoses.tick(dt);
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
      letGoOfIt();
      hoses.dispose();
      fit.dispose();
      if (cutterShot() === view) setCutterShot(null);
      view.dispose();
      sound?.dispose();
      for (const off of noRadio) off?.();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', letGo);
      root.remove();
    },
  };
}
