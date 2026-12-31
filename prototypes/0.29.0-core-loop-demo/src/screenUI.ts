/**
 * 🖥 The player at a screen that is part of a thing (machineScreen.ts): they click what is on its glass, or go between that with the arrow
 * keys and press Enter; a click beside it steps back. There is no window over the game, only a line that says how it is done.
 *
 * Whoever shows it says what the buttons are, how it is painted, and what a press does. Pinned by screenUI.test.ts.
 */

import type * as THREE from 'three';
import { INK, type MachineScreen } from './machineScreen';
import { WAYS, buttonAt, nextButton, type AtScreen, type ScreenButton } from './screenButtons';

export interface ScreenUIDeps<A extends string> {
  /** Of its element in the page. */
  id: string;
  /** What it is, for who doesn't see it, and the line at the top. */
  label: string;
  strip: string;
  screen: MachineScreen | null;
  buttons(): readonly ScreenButton<A>[];
  /** Where the arrow keys begin. */
  isFirst?(act: A): boolean;
  paint(c2d: CanvasRenderingContext2D, at: AtScreen<A>): void;
  /** All that it says, in words: it is a texture. */
  words(focus: A | null): string;
  press(act: A): void;
  ray(e: MouseEvent): THREE.Raycaster | null;
  /** They clicked beside it. */
  leave(): void;
}
export interface ScreenUI {
  mount(host: HTMLElement): void;
  unmount(): void;
  update(dt: number): void;
}

/** So often it is painted anew, s: what is on it goes on by itself. */
const PAINT_S = 0.25;
/** A second click this soon is one too many: it would press what has come in place of the button, ms. */
const TWICE_MS = 450;

export function screenUI<A extends string>({ id, label, strip: line, screen, buttons, isFirst, paint: draw, words, press, ray, leave }: ScreenUIDeps<A>): ScreenUI {
  let parts: HTMLElement[] = [];
  let [hover, focus]: [A | null, A | null] = [null, null];
  let [sincePaint, pressedAt] = [0, -Infinity];

  const paint = (): void => {
    sincePaint = 0;
    // The keyboard stays on a button that works.
    if (focus && !buttons().some((b) => b.live && b.act === focus)) focus = nextButton(buttons(), null, 'down', isFirst);
    screen?.paint((c2d) => draw(c2d, { hover, focus }));
    const [live, text] = [parts[2], words(focus)];
    if (live && live.textContent !== text) live.textContent = text;
  };
  const go = (act: A): void => {
    if (performance.now() - pressedAt < TWICE_MS) return;
    pressedAt = performance.now();
    press(act);
    // (It may have led them away from here.)
    if (parts.length > 0) paint();
  };
  /** The button under the pointer; undefined off the screen. */
  const under = (e: MouseEvent): ScreenButton<A> | null | undefined => {
    const at = ray(e);
    const spot = at && screen?.pick(at);
    return spot ? buttonAt(buttons(), spot.x, spot.y) : undefined;
  };
  const onMove = (e: PointerEvent): void => {
    const button = under(e);
    const next = button?.live ? button.act : null;
    parts[0].style.cursor = next ? 'pointer' : 'default';
    if (next === hover) return;
    hover = next;
    paint();
  };
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    const button = under(e);
    if (button === undefined) leave();
    else if (button?.live) go(button.act);
  };
  // In the capture phase, so the arrows drive the screen, and not the walk. Any other key passes through.
  const onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.getElementById('spacephone-container')?.classList.contains('active')) return;
    const target = e.target as HTMLElement | null;
    if (target !== null && target !== document.body && target !== parts[0]) return;
    if (WAYS[e.key]) focus = nextButton(buttons(), focus, WAYS[e.key], isFirst);
    else if ((e.key === 'Enter' || e.key === ' ') && focus) {
      if (!e.repeat) go(focus);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (parts.length > 0) paint();
  };

  return {
    mount(host) {
      const [capture, strip, live] = parts = [0, 1, 2].map(() => document.createElement('div'));
      capture.id = id;
      capture.style.cssText = 'position:absolute; inset:0; pointer-events:auto; background:transparent; outline:none;';
      capture.tabIndex = 0;
      capture.setAttribute('role', 'application');
      capture.setAttribute('aria-label', label);
      capture.addEventListener('click', onClick);
      capture.addEventListener('pointermove', onMove);
      strip.style.cssText = `position:absolute; top:16px; left:50%; transform:translateX(-50%); max-width:calc(100vw - 32px); padding:8px 16px;
        box-sizing:border-box; text-align:center; pointer-events:none; border-radius:10px; background:rgba(6,9,14,.86);
        border:1px solid rgba(255,180,84,.28); color:${INK.amber}; font:10px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1.5px;`;
      strip.textContent = line;
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap;';
      host.append(...parts);
      capture.focus({ preventScroll: true });
      window.addEventListener('keydown', onKey, true);
      paint();
    },
    unmount() {
      window.removeEventListener('keydown', onKey, true);
      for (const part of parts) part.remove();
      parts = [];
      hover = focus = null;
    },
    update(dt) {
      if (parts.length > 0 && (sincePaint += dt) >= PAINT_S) paint();
    },
  };
}
