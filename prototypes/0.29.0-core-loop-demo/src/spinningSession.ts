/**
 * 🧵 At a SPINNING MACHINE (spinnerBuild.ts): its CRT is the panel. Players click it, or use the arrow keys and Enter; a click
 * beside it or Esc steps back. What is on the screen is spinScreen.ts's, and spinningHere.ts does it.
 */

import type { FindSpot } from './cratesHere';
import { subscribeCrates } from './cratesDoc';
import { deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { focusRay } from './focusRay';
import { INK } from './machineScreen';
import { mayTakeOut } from './loadsHere';
import { subscribePack } from './orePack';
import { paintSpin, recipesOf, spinButtonAt, spinButtons, spinNav, spinWords, type SpinAct, type SpinButton, type SpinTab, type SpinView } from './spinScreen';
import { subscribeSpinning } from './spinningDoc';
import { spinnerState } from './spinnerState';
import { chooseRecipe, isNewYarn, mayStart, putAllIn, putStuff, startSpinning, stuffHere, takeStuff, takeYarn, yarnDown, type NotSpun } from './spinningHere';
import type { SpinnerHandle } from './spinnerBuild';
import type { Stuff } from './yarn';
import { foundYarns, isKnownYarn } from './yarnsFound';

export interface SpinningUIDeps {
  itemId: string;
  spinner: SpinnerHandle | null;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Free floor near the machine. */
  find: FindSpot;
}

const FLASH_S = 3;
const NAV: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/** Why nothing came of a press, as the screen says it. */
export const spinRefusal = (why: NotSpun): string => ({
  coming: 'THIS ROOM IS STILL COMING IN',
  gone: 'THE MACHINE IS NOT HERE ANY MORE',
  busy: 'IT IS AT WORK ALREADY',
  yarn: 'TAKE THE YARN OUT FIRST',
  enough: 'NO MORE OF THAT FITS IN',
  none: 'YOU HAVE NONE OF THAT WITH YOU',
  gas: 'THE STATION’S TANKS DON’T HAVE ENOUGH OF THAT',
  shut: 'THAT IS FOR WHO PUT SOMETHING IN',
  full: 'YOUR PACK IS FULL',
  unsaved: 'YOUR PACK CANNOT BE SAVED HERE',
  lacks: 'THERE IS SOMETHING MISSING',
}[why]);

export function createSpinningUI({ itemId, spinner, editsRoom, find }: SpinningUIDeps): DeviceUI {
  let capture: HTMLDivElement | null = null;
  let strip: HTMLDivElement | null = null;
  let live: HTMLDivElement | null = null;
  let stops: Array<() => void> = [];
  let [hover, focus]: [SpinAct | null, SpinAct | null] = [null, null];
  let [flash, flashLeft]: [string | null, number] = [null, 0];
  let [tab, page]: [SpinTab | null, number] = [null, 0];
  let sincePaint = 0;

  const view = (state = spinnerState(itemId)): SpinView => ({
    state, now: Date.now(), tab, page, found: foundYarns(), knows: isKnownYarn, isNew: isNewYarn(itemId), here: (stuff) => stuffHere(stuff, state.mix), isAt: true,
    mayStart: mayStart(itemId, editsRoom()), mayTake: mayTakeOut(itemId, editsRoom()), hover, focus, flash,
  });
  const paint = (): void => {
    sincePaint = 0;
    const is = view();
    spinner?.screen.paint((c2d) => paintSpin(c2d, is));
    // The screen is a texture: say the same thing to assistive technology.
    const text = spinWords(is);
    if (live && live.textContent !== text) live.textContent = text;
  };
  const say = (line: string | null): void => { [flash, flashLeft] = [line, line ? FLASH_S : 0]; };

  const press = async (act: SpinAct): Promise<void> => {
    say(null);
    const colon = act.indexOf(':');
    const [verb, of] = colon < 0 ? [act, ''] : [act.slice(0, colon), act.slice(colon + 1)];
    let why: NotSpun | null = null;
    if (verb === 'choose') {
      const { needs } = spinnerState(itemId);
      [tab, page] = [needs && (needs.co2 ?? 0) >= 4 ? 'stretchy' : 'cotton', 0];
    } else if (verb === 'back') tab = null;
    else if (verb === 'tab') [tab, page] = [of as SpinTab, 0];
    else if (verb === 'page') page = Math.max(0, page + Number(of));
    else if (verb === 'none' || verb === 'recipe') {
      const needs = verb === 'none' ? null : recipesOf(tab!, foundYarns())[Number(of)]?.needs;
      if (needs !== undefined) why = chooseRecipe(itemId, needs);
      tab = null;
    } else if (verb === 'in') why = await putStuff(itemId, of as Stuff, 1);
    else if (verb === 'out') why = await takeStuff(itemId, of as Stuff, 1, editsRoom());
    else if (verb === 'all') why = await putAllIn(itemId);
    else if (verb === 'spin') why = await startSpinning(itemId, editsRoom());
    else if (verb === 'take') {
      why = await takeYarn(itemId, editsRoom());
      if (!why) say('IT IS IN YOUR PAWS');
    } else if (verb === 'down' && mayTakeOut(itemId, editsRoom())) say(yarnDown(itemId, find)?.toUpperCase() ?? 'IT IS IN A CRATE BESIDE THE MACHINE');
    if (!capture) return; // (They have stepped back meanwhile.)
    if (why) say(spinRefusal(why));
    // The keyboard stays on a button that works.
    if (focus && !spinButtons(view()).some((b) => b.live && b.act === focus)) focus = spinNav(spinButtons(view()), null, 'down');
    paint();
  };

  /** The button under the pointer; undefined off the screen. */
  const under = (e: MouseEvent): SpinButton | null | undefined => {
    const ray = focusRay(e);
    const at = ray && spinner?.screen.pick(ray);
    return at ? spinButtonAt(spinButtons(view()), at.x, at.y) : undefined;
  };
  const onMove = (e: PointerEvent): void => {
    const button = under(e);
    const next = button?.live ? button.act : null;
    capture!.style.cursor = next ? 'pointer' : 'default';
    if (next === hover) return;
    hover = next;
    paint();
  };
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    const button = under(e);
    if (button === undefined) deviceFocus.release(); // off the screen: step back, as at every device
    else if (button?.live) void press(button.act);
  };
  // In the capture phase, so the arrows drive the screen, not the walk; Esc, WASD and Tab pass through.
  const onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.getElementById('spacephone-container')?.classList.contains('active')) return;
    const target = e.target as HTMLElement | null;
    if (target !== capture && target !== document.body && target !== null) return;
    if (NAV[e.key]) focus = spinNav(spinButtons(view()), focus, NAV[e.key]);
    else if ((e.key === 'Enter' || e.key === ' ') && focus) {
      if (!e.repeat) void press(focus);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
    paint();
  };

  return {
    mount(host) {
      if (spinner) spinner.isUsed = true;
      capture = document.createElement('div');
      capture.id = 'spinning-capture';
      capture.style.cssText = 'position:absolute; inset:0; pointer-events:auto; background:transparent; outline:none;';
      capture.tabIndex = 0;
      capture.setAttribute('role', 'application');
      capture.setAttribute('aria-label', 'Spinning machine. Arrow keys go between what is on its screen; Enter presses it. Escape steps back.');
      capture.addEventListener('click', onClick);
      capture.addEventListener('pointermove', onMove);
      strip = document.createElement('div');
      strip.style.cssText = `position:absolute; top:16px; left:50%; transform:translateX(-50%); max-width:calc(100vw - 32px); padding:8px 16px;
        box-sizing:border-box; text-align:center; pointer-events:none; border-radius:10px; background:rgba(6,9,14,.86);
        border:1px solid rgba(255,180,84,.28); color:${INK.amber}; font:10px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1.5px;`;
      strip.textContent = 'SPINNING MACHINE · CLICK THE SCREEN, OR ARROW KEYS + ENTER · ESC TO STEP BACK';
      live = document.createElement('div');
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap;';
      host.append(capture, strip, live);
      capture.focus({ preventScroll: true });
      window.addEventListener('keydown', onKey, true);
      stops = [subscribePack(paint), subscribeCrates(paint), subscribeSpinning(paint)];
      paint();
    },

    unmount() {
      for (const stop of stops) stop();
      stops = [];
      window.removeEventListener('keydown', onKey, true);
      for (const el of [capture, strip, live]) el?.remove();
      capture = strip = live = null;
      hover = focus = tab = null;
      say(null);
      if (spinner) spinner.isUsed = false;
    },

    update(dt) {
      // (How far it is, and what others take out of the tanks, says nobody.)
      sincePaint += dt;
      if (flashLeft > 0 && (flashLeft -= dt) <= 0) {
        flash = null;
        paint();
      } else if (sincePaint >= 0.5) paint();
    },
  };
}
