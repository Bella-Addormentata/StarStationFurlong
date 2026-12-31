/**
 * ✂️ At a SEWING BENCH: a panel beside it to choose a roll and a garment, and then the table from above, with the scissors and
 * the needle where the pointer is.
 *
 * What it says is sewingPanel.ts's, how the scissors and the needle go is sewing.ts's, and sewingHere.ts writes it down.
 */

import * as THREE from 'three';
import type { NotOn } from './closetHere';
import { crateOf } from './cratesDoc';
import { boxOf } from './crates';
import type { FindSpot } from './cratesHere';
import { readyCuts, suitCuts } from './cuts';
import { keptCuts, subscribeCuts } from './cutsHere';
import { FOCUS_FOV, deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { lyingAt, outlineOf, type Cut, type Garment, type Shape, type Spot } from './garment';
import { garmentPicture } from './garmentPicture';
import { KNIT_H, KNIT_W, lookOf, type Knit } from './knit';
import { knitPicture } from './knitPaint';
import { PANEL_CSS, showLive } from './machinePanel';
import { ownRolls } from './pilesHere';
import { isRoll, type RollKind } from './rollKinds';
import { knitOn } from './rolls';
import { createCutting, createStitching, nextOf, type Cutting, type Next, type Stitching } from './sewing';
import { MAT_AT, STITCH_AT, TOP, type SewingTop } from './sewingBuild';
import { MAT } from './sewingPaint';
import { sewingAt, type OnBench } from './sewingDoc';
import { asLastTime, callOffSewing, cutOut, freeCutters, handBefore, letCut, lineIt, mayCallOffSewing, ownAt, sewSeam, sewingBlocked, startSewing, stopCutter } from './sewingHere';
import { lineRefusal, sewRefusal, sewingPanelHtml, workBarHtml } from './sewingPanel';
import { skillLevel } from './skillsHere';
import { toolsHere } from './trunksHere';

export interface SewingUIDeps {
  itemId: string;
  top: SewingTop | null;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Free floor near the bench. */
  find: FindSpot;
  /** Put on what is in this box. Null once it is on. */
  putOn(id: string): Promise<NotOn | null>;
}

const BAR_CSS = `position:absolute; top:12px; left:50%; transform:translateX(-50%); width:620px; max-width:calc(100vw - 24px); box-sizing:border-box; padding:10px 14px;
  display:flex; flex-wrap:wrap; align-items:center; gap:10px; pointer-events:auto; background:rgba(4,8,22,0.94); border:1px solid rgba(212,168,75,0.28); border-radius:12px;
  color:#d4a84b; font-family:'SF Mono','Monaco','Consolas',monospace;`;

/** What of the table there is to see while at work: from where to where on the fabric, in stitches. */
export interface Region { x: number; y: number; w: number; h: number }
const ALL_OF_IT: Region = { x: KNIT_W / 2, y: KNIT_H / 2, ...MAT };
/** All of the mat while something is cut out, and the piece itself while that is sewn. */
export function regionOf(shape: Shape, next: NonNullable<Next>): Region {
  if (!('sew' in next)) return ALL_OF_IT;
  const { w, h } = outlineOf(shape, next.sew.piece).size;
  // (A folded piece lies to the right of the middle.)
  const wide = next.sew.folded ? w / 2 : w;
  return { x: KNIT_W / 2 + (next.sew.folded ? wide / 2 : 0), y: KNIT_H / 2, w: Math.max(30, wide + 8), h: Math.max(22, h + 6) };
}

/** Where the player looks from then, so that all of that is to be seen under the bar, whatever the window is like, m on the bench. */
export function workView(aspect: number, { x, y, w, h }: Region = ALL_OF_IT): { eye: { x: number; y: number; z: number }; look: { x: number; y: number; z: number } } {
  const half = Math.tan((FOCUS_FOV / 2 / 180) * Math.PI);
  const far = Math.max((h * STITCH_AT) / 2 / half * 1.12, (w * STITCH_AT) / 2 / half / Math.max(0.2, aspect)) * 1.13;
  const [mx, mz] = [MAT_AT.x - (x - KNIT_W / 2) * STITCH_AT, MAT_AT.z - (y - KNIT_H / 2) * STITCH_AT + far * 0.045];
  return { eye: { x: mx, y: TOP + far, z: mz - far * 0.12 }, look: { x: mx, y: TOP, z: mz } };
}

export function createSewingUI({ itemId, top, editsRoom, find, putOn }: SewingUIDeps): DeviceUI {
  let [refused, sure, roll] = ['', false, null as RollKind | null];
  let sewn: { id: string; garment: Garment } | null = null;
  let notOn: NotOn | null = null;
  let [panel, bar, capture] = [null, null, null] as Array<HTMLDivElement | null>;
  let [showPanel, showBar] = [null, null] as Array<(() => void) | null>;
  let unsubscribe = (): void => {};

  // ── The pictures of foxes, one of them a frame ──
  const pictures = new Map<string, string>();
  let asked: { key: string; of: { knit: Knit; cut: Cut } }[] = [];
  const picture = (of: { knit: Knit; cut?: Cut } | Garment): string => {
    if (!of.cut) return knitPicture(of.knit);
    if ('edges' in of || 'by' in of) return garmentPicture(of as Garment);
    const { knit, cut } = of as { knit: Knit; cut: Cut };
    const key = `${lookOf(knit)}:${JSON.stringify([cut.shape, cut.lay])}`;
    if (!pictures.has(key) && !asked.some((one) => one.key === key)) asked.push({ key, of: { knit, cut } });
    return pictures.get(key) ?? '';
  };
  let cuts: Array<{ id: string; cut: Cut }> = [];
  const readCuts = (): void => { cuts = [...keptCuts().map(({ id, cut }) => ({ id, cut })), ...readyCuts().map((cut, i) => ({ id: `own${i}`, cut })), ...suitCuts().map((cut) => ({ id: `suit-${cut.shape.suit}`, cut }))]; };

  // ── The work ──
  /** What the hand is at: a line to cut, or a seam. */
  let work: { of: string; next: NonNullable<Next>; cutting: Cutting | null; stitching: Stitching | null } | null = null;
  let last: string | null = null;
  let pointer: number | null = null;
  const own = (): OnBench | null => {
    const on = ownAt(itemId);
    return on && !on.stage.cutter && nextOf(on.sewing, on.stage) ? on : null;
  };
  function takeUp(on: OnBench): void {
    const next = nextOf(on.sewing, on.stage)!;
    const of = `${on.sewing.at} ${'cut' in next ? next.cut : 'sew' in next ? next.no : 'line'}`;
    if (work?.of === of) return;
    work = {
      of, next,
      cutting: 'cut' in next ? createCutting(lyingAt(on.sewing.cut.shape, next.cut, on.sewing.cut.lay[next.cut]!)) : null,
      stitching: 'sew' in next ? createStitching(next.sew.holes) : null,
    };
    showHand();
  }
  /** `to`: where the needle is, with the thread on it. */
  const showHand = (to: Spot | null = null): void => top?.setLive(work?.cutting ? { cut: work.cutting } : work?.stitching ? { through: work.stitching.through, to } : null);

  const ray = new THREE.Raycaster();
  const spotAt = (e: { clientX: number; clientY: number }): Spot | null => {
    const cam = deviceFocus.getCamera() ?? window.gameRenderer?.camera;
    const rect = window.gameRenderer?.renderer?.domElement?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    if (!cam || !top || rect.width <= 0 || rect.height <= 0) return null;
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), cam);
    const at = top.spotAt(ray.ray);
    // (A seam is on a piece in the middle of the mat.)
    return at && work?.stitching ? [at[0] - KNIT_W / 2, at[1] - KNIT_H / 2] : at;
  };
  /** The tool goes with the pointer: the scissors to where the cut is, if they are cutting. */
  const follow = (at: Spot | null): void => {
    if (!work || !at) return top?.setHand(null);
    const { cutting } = work;
    if (cutting) top?.setHand('scissors', cutting.lost ? cutting.at ?? at : at, pointer !== null && !cutting.lost);
    else top?.setHand('needle', [at[0] + KNIT_W / 2, at[1] + KNIT_H / 2], pointer !== null);
  };
  /** Write down what is done. */
  function wrote(): void {
    if (!work) return;
    const { next, cutting, stitching } = work;
    if ('cut' in next && cutting?.done) cutOut(itemId, next.cut, cutting.edge());
    else if (stitching?.done) {
      const on = own();
      sewSeam(itemId, find);
      noteSewn(on);
    }
  }
  /** What was on the bench is in its box now, if that was the last of it. */
  function noteSewn(was: OnBench | null): void {
    if (!was || sewingAt(itemId)) return;
    const crate = crateOf(was.sewing.roll);
    const garment = crate && boxOf(crate)?.garment;
    if (garment) sewn = { id: was.sewing.roll, garment };
  }
  const onDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    const at = spotAt(e);
    if (e.button !== 0 || pointer !== null || !work || !at) return;
    if (work.cutting && !work.cutting.press(at)) return;
    work.stitching?.press(at);
    pointer = e.pointerId;
    capture?.setPointerCapture?.(e.pointerId);
    sure = false;
    after(at);
  };
  const onMove = (e: PointerEvent): void => {
    if (pointer !== null && e.pointerId !== pointer) return;
    if (pointer !== null) {
      const points = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const point of points.length > 0 ? points : [e]) {
        const at = spotAt(point);
        if (at) (work?.cutting ?? work?.stitching)?.move(at);
      }
    }
    after(spotAt(e));
  };
  const letGo = (e?: PointerEvent): void => {
    e?.stopPropagation();
    if (pointer === null || (e && e.pointerId !== pointer)) return;
    (work?.cutting ?? work?.stitching)?.lift();
    pointer = null;
    after(e ? spotAt(e) : null);
  };
  function after(at: Spot | null): void {
    const { cutting, stitching } = work ?? {};
    const to = stitching && pointer !== null ? at : null;
    const is = `${cutting?.part} ${cutting?.lost} ${cutting?.from} ${stitching?.through} ${to}`;
    if (is !== last) showHand(to);
    last = is;
    if (cutting?.done || stitching?.done) {
      pointer = null;
      wrote();
      work = null;
      tend();
    }
    follow(at);
  }
  const swallow = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
  };

  /** Show the table to who is at work, and the panel to who is not. */
  let at: string | null = null;
  function tend(): void {
    const on = own();
    if (on) takeUp(on);
    else if (work) {
      work = null;
      top?.setLive(null);
      top?.setHand(null);
    }
    // (All pieces are cut out from the same place.)
    const next = on && work ? ('sew' in work.next ? `seam ${work.next.sew.piece}` : 'mat') : 'panel';
    if (next !== at && panel && bar && capture) {
      // (The first time the camera may be on its way still: then it is asked again.)
      const view = on && work ? workView(window.innerWidth / Math.max(1, window.innerHeight), regionOf(on.sewing.cut.shape, work.next)) : null;
      const moved = view ? top !== null && deviceFocus.lookFrom(top.toWorld(view.eye), top.toWorld(view.look)) : deviceFocus.lookFrom(null) || at === null;
      if (moved) at = next;
      panel.style.display = view ? 'none' : 'flex';
      bar.style.display = view ? 'flex' : 'none';
      capture.style.display = view ? 'block' : 'none';
    }
    if (on) showBar?.();
    else showPanel?.();
  }

  async function press(what: string): Promise<void> {
    const wasSure = sure;
    [refused, sure, notOn] = ['', false, null];
    if (what.startsWith('roll:')) {
      const of = what.slice('roll:'.length);
      roll = isRoll(of) ? of : null;
    }
    else if (what.startsWith('sew:')) {
      const cut = cuts.find(({ id }) => id === what.slice('sew:'.length))?.cut;
      const why = cut && roll ? await startSewing(itemId, roll, cut) : null;
      refused = why ? sewRefusal(why) : '';
    } else if (what === 'off') {
      const on = sewingAt(itemId);
      if (on && wasSure && mayCallOffSewing(on.sewing, editsRoom())) callOffSewing(itemId, find);
      else sure = !!on;
    } else if (what === 'again') {
      const on = own();
      if (asLastTime(itemId, find)) noteSewn(on);
    } else if (what === 'line') {
      const why = await lineIt(itemId, editsRoom);
      refused = why ? lineRefusal(why) : '';
    } else if (what === 'cutter') letCut(itemId);
    else if (what === 'hand') stopCutter(itemId);
    else if (what === 'later') deviceFocus.release();
    else if (what === 'more') sewn = null;
    else if (what === 'wear' && sewn) {
      notOn = await putOn(sewn.id);
      if (!notOn) sewn = null;
    }
    tend();
  }

  return {
    mount(host) {
      readCuts();
      unsubscribe = subscribeCuts(readCuts);
      [panel, bar, capture] = [document.createElement('div'), document.createElement('div'), document.createElement('div')];
      panel.id = 'device-sewing-bench';
      panel.style.cssText = PANEL_CSS;
      bar.id = 'sewing-bar';
      bar.style.cssText = `${BAR_CSS} display:none;`;
      capture.id = 'sewing-capture';
      capture.style.cssText = 'position:absolute; inset:0; pointer-events:auto; background:transparent; touch-action:none; cursor:none; display:none;';
      capture.addEventListener('pointerdown', onDown);
      capture.addEventListener('pointermove', onMove);
      capture.addEventListener('pointerup', letGo);
      capture.addEventListener('pointercancel', letGo);
      capture.addEventListener('pointerleave', () => { if (pointer === null) top?.setHand(null); });
      for (const kind of ['click', 'contextmenu']) capture.addEventListener(kind, swallow);
      host.append(capture, panel, bar);
      at = null;
      showPanel = showLive(panel, {
        html() {
          const on = sewingAt(itemId);
          const rolls = on ? [] : ownRolls().flatMap((id) => { const knit = knitOn(id); return knit ? [{ id, knit }] : []; });
          if (!rolls.some(({ id }) => id === roll)) roll = rolls[0]?.id ?? null;
          return sewingPanelHtml({
            on, own: !!on && ownAt(itemId) !== null, now: Date.now(), blocked: sewingBlocked(itemId), mayStop: !!on && mayCallOffSewing(on.sewing, editsRoom()), sure,
            rolls, roll, cuts, sewn: sewn?.garment ?? null, notOn, level: skillLevel('tailoring'), shears: toolsHere().has('shears'), refused, picture,
          });
        },
        press,
      });
      showBar = showLive(bar, {
        html() {
          const on = own();
          return on ? workBarHtml(on, { lost: work?.cutting?.lost ?? false, begun: work?.cutting?.from != null, again: handBefore(on.sewing.cut) !== null, cutter: !on.sewing.cut.shape.suit && freeCutters().length > 0, sure, refused }) : '';
        },
        press,
      });
      tend();
    },
    unmount() {
      letGo();
      unsubscribe();
      work = null;
      top?.setLive(null);
      top?.setHand(null);
      for (const one of [panel, bar, capture]) one?.remove();
      [panel, bar, capture, showPanel, showBar] = [null, null, null, null, null];
    },
    update() {
      const one = asked.shift();
      if (one) pictures.set(one.key, garmentPicture(one.of));
      tend();
    },
  };
}
