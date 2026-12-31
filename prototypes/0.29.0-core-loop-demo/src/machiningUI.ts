/**
 * ⚙️ At a LATHE or a MILL: a panel beside it, with the place that metal blocks are put in to click on, and then the metal from above, with the
 * tool going to where the pointer is.
 *
 * What it says is machiningPanel.ts's, how the tools go is turning.ts's and milling.ts's, and machiningHere.ts writes it down.
 */

import { blocksInPaws } from './blocksHere';
import type { FindSpot } from './cratesHere';
import { createCutterSound, type CutterSound } from './cutterSound';
import { FOCUS_FOV, deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { focusRay } from './focusRay';
import { PANEL_CSS, showLive } from './machinePanel';
import { isMetalPart, type HandStep, type MetalPart, type Spot } from './machining';
import { metalAt, type OnMetal } from './machiningDoc';
import {
  blocksDown, blocksInMachine, callOffMetal, knowsBy, likeLastTime, mayCallOffMetal, mayCut, metalBlocked, metalMachine, noteMetal, noteSlip, ownMetal, partFor, putBlocks, setUp, slipHere, startCutting,
  stepDone, stepsOf, weldUp, type NotCut,
} from './machiningHere';
import { cutRefusal, machiningPanelHtml, metalBarHtml } from './machiningPanel';
import type { MetalTop } from './metalLook';
import { createMilling, readMilled } from './milling';
import { skillLevel } from './skillsHere';
import { toolsHere } from './trunksHere';
import { createTurning, readTurned } from './turning';

export interface MachiningUIDeps {
  itemId: string;
  top: MetalTop | null;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Free floor near the machine. */
  find: FindSpot;
}

const BAR_CSS = `position:absolute; top:12px; left:50%; transform:translateX(-50%); width:660px; max-width:calc(100vw - 24px); box-sizing:border-box; padding:10px 14px;
  display:none; flex-wrap:wrap; align-items:center; gap:10px; pointer-events:auto; background:rgba(4,8,22,0.94); border:1px solid rgba(212,168,75,0.28); border-radius:12px;
  color:#d4a84b; font-family:'SF Mono','Monaco','Consolas',monospace;`;

/** The next step of that, by hand. */
const handFor = ({ job: { part }, stage: { step, metal } }: OnMetal, slip: number): HandStep =>
  (part === 'valve' ? createMilling(step, readMilled(metal, step), slip) : createTurning(part, step, readTurned(metal, part, step), slip));

export function createMachiningUI({ itemId, top, editsRoom, find }: MachiningUIDeps): DeviceUI {
  let [refused, sure, made] = ['', false, null as MetalPart | null];
  let [panel, bar, capture] = [null, null, null] as Array<HTMLDivElement | null>;
  let [showPanel, showBar] = [null, null] as Array<(() => void) | null>;
  let sound: CutterSound | null = null;
  /** A weld is on its way: the machine waits for that. */
  let welding = false;

  // ── The work ──
  let work: { of: string; at: number; no: number; hand: HandStep } | null = null;
  /** Which finger holds the tool, and where that points. */
  let [pointer, pointed]: [number | null, Spot | null] = [null, null];
  const own = (): OnMetal | null => {
    const on = ownMetal(itemId);
    return on && on.stage.step < stepsOf(on.job.part) ? on : null;
  };
  function takeUp(on: OnMetal): void {
    const of = `${on.job.at} ${on.stage.step} ${on.stage.pipes}`;
    if (work?.of === of) return;
    work = { of, at: on.job.at, no: on.stage.step, hand: handFor(on, slipHere()) };
    // (Each step begins with the tool out of the metal.)
    pointer = null;
    show();
  }
  const show = (): void => top?.setLive(work && { no: work.no, hand: work.hand, down: pointer !== null });
  function putAway(): void {
    if (work) noteMetal(itemId, work.hand.metal());
    work = null;
    pointer = null;
    sound?.beam(null);
    show();
  }
  const spotAt = (e: MouseEvent): Spot | null => {
    const ray = focusRay(e);
    return ray && top ? top.spotAt(ray.ray) : null;
  };
  const lift = (e?: PointerEvent): void => {
    if (pointer === null || (e && e.pointerId !== pointer)) return;
    pointer = null;
    work?.hand.aim(pointed, false);
    sound?.beam(null);
    if (work) noteMetal(itemId, work.hand.metal());
    show();
  };
  const onDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (e.button !== 0) return;
    if (!work) {
      const ray = focusRay(e);
      // (Beside it they step back, as at every device.)
      if (!ray || !top?.pick(ray)) return deviceFocus.release();
      if (!metalAt(itemId) && blocksInPaws()) void press('put');
      return;
    }
    if (pointer !== null) return;
    sound ??= createCutterSound();
    pointed = spotAt(e);
    pointer = e.pointerId;
    capture?.setPointerCapture?.(e.pointerId);
    [sure, refused] = [false, ''];
    work.hand.aim(pointed, true);
    show();
  };
  const onMove = (e: PointerEvent): void => {
    if (!work) {
      const ray = focusRay(e);
      const over = !!ray && !metalAt(itemId) && !!top?.pick(ray);
      const units = over ? blocksInPaws()?.units ?? 0 : 0;
      top?.point(units);
      capture!.style.cursor = units > 0 ? 'pointer' : 'default';
      return;
    }
    if (pointer !== null && e.pointerId !== pointer) return;
    pointed = spotAt(e);
    work.hand.aim(pointed, pointer !== null);
  };
  const swallow = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
  };

  /** The machine runs, and the tool goes on to where the pointer is. */
  function run(dt: number): void {
    if (!work || welding) return;
    const was = work.hand.flaws;
    work.hand.tick(dt);
    if (pointer !== null) sound?.beam(work.hand.tool.cuts);
    if (work.hand.flaws > was) noteSlip(itemId);
    if (!work.hand.done) return;
    sound?.beam(null);
    sound?.crack(true);
    const [on, metal] = [own(), work.hand.metal()];
    work = null;
    pointer = null;
    stepDone(itemId, metal, find);
    if (on && !own()) made = on.job.part;
    show();
  }

  /** Show the metal to who is at work, and the panel to who is not. */
  let at: string | null = null;
  function tend(): void {
    const on = own();
    if (on) takeUp(on);
    else if (work) putAway();
    const next = on ? 'work' : 'panel';
    if (next !== at && panel && bar && capture) {
      // (The first time the camera may be on its way still: then it is asked again.)
      const view = on && top ? top.view(window.innerWidth / Math.max(1, window.innerHeight), FOCUS_FOV) : null;
      const moved = view ? deviceFocus.lookFrom(view.eye, view.look) : deviceFocus.lookFrom(null) || at === null;
      if (moved) at = next;
      panel.style.display = on ? 'none' : 'flex';
      bar.style.display = on ? 'flex' : 'none';
      capture.style.cursor = on ? 'crosshair' : 'default';
    }
    (on ? showBar : showPanel)?.();
  }

  const why = (no: NotCut | null): string => (no ? cutRefusal(no) : '');
  async function press(what: string): Promise<void> {
    const wasSure = sure;
    [refused, sure] = ['', false];
    if (what.startsWith('part:')) {
      const part = what.slice('part:'.length);
      if (isMetalPart(part)) refused = why(setUp(itemId, part));
      made = null;
    } else if (what === 'put') {
      top?.point(0);
      refused = why(await putBlocks(itemId));
      if (!refused) made = null;
    } else if (what === 'begin') {
      refused = why(await startCutting(itemId, editsRoom()));
      if (!refused) made = null;
    } else if (what === 'down') {
      const not = blocksDown(itemId, find);
      refused = not ? `It can’t be put down here: ${not}.` : '';
    } else if (what === 'off') {
      const on = metalAt(itemId);
      if (on && wasSure && mayCallOffMetal(on.job, editsRoom())) {
        work = null;
        callOffMetal(itemId, find);
        show();
      } else sure = !!on;
    } else if (what === 'again') {
      const on = own();
      if (on && likeLastTime(itemId, find)) {
        work = null;
        made = on.job.part;
        show();
      }
    } else if (what === 'weld' && work && !welding) {
      const { hand } = work;
      // (It is as it was, if nothing comes of it.)
      const before = hand.metal();
      hand.weld();
      welding = true;
      const not = await weldUp(itemId, hand.metal(), editsRoom).finally(() => { welding = false; });
      if (not) {
        refused = why(not);
        noteMetal(itemId, before);
        if (work?.hand === hand) work = null;
      }
    } else if (what === 'later') deviceFocus.release();
    tend();
  }

  return {
    mount(host) {
      [panel, bar, capture] = [document.createElement('div'), document.createElement('div'), document.createElement('div')];
      panel.id = 'device-metal-machine';
      panel.style.cssText = PANEL_CSS;
      bar.id = 'machining-bar';
      bar.style.cssText = BAR_CSS;
      capture.id = 'machining-capture';
      capture.style.cssText = 'position:absolute; inset:0; pointer-events:auto; background:transparent; touch-action:none;';
      capture.addEventListener('pointerdown', onDown);
      capture.addEventListener('pointermove', onMove);
      capture.addEventListener('pointerup', lift);
      capture.addEventListener('pointercancel', lift);
      for (const kind of ['click', 'contextmenu']) capture.addEventListener(kind, swallow);
      host.append(capture, panel, bar);
      at = null;
      showPanel = showLive(panel, {
        html() {
          const on = metalAt(itemId);
          return machiningPanelHtml({
            machine: metalMachine(itemId) ?? 'lathe', on, own: ownMetal(itemId) !== null, blocked: metalBlocked(itemId), mayStop: !!on && mayCallOffMetal(on.job, editsRoom()), sure,
            part: partFor(itemId) ?? 'nozzle', units: blocksInMachine(itemId), mayCut: mayCut(itemId, editsRoom()), hand: blocksInPaws()?.units ?? 0,
            made, level: skillLevel('metalwork'), gauge: toolsHere().has('gauge'), refused,
          });
        },
        press,
      });
      showBar = showLive(bar, {
        html() {
          const on = own();
          return on && work ? metalBarHtml(on, work.hand, { again: knowsBy(on.job.part), sure, refused }) : '';
        },
        press,
      });
      tend();
    },
    unmount() {
      putAway();
      top?.point(0);
      sound?.dispose();
      sound = null;
      for (const one of [panel, bar, capture]) one?.remove();
      [panel, bar, capture, showPanel, showBar] = [null, null, null, null, null];
    },
    update(dt) {
      run(dt);
      tend();
    },
  };
}
