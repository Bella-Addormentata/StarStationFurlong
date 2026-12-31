/**
 * 🖐️ The player at a thing that they work by its parts: they click a lever, a wheel or a hook on it, or go between those with the arrow keys
 * and press Enter; a click beside the thing steps back. There is no window over the game, only a line that says what the part does that they
 * point at, or why it doesn't do that now.
 *
 * Whoever shows it says what the parts are, which one is under the pointer, and what working one does. Pinned by partsUI.test.ts.
 */

import type * as THREE from 'three';
import { INK } from './machineScreen';
import { WAYS, nextButton, type ScreenButton } from './screenButtons';

/** A part, with what working it does, and why it doesn't do that now. (Where it is, is for the arrow keys.) */
export interface ThingPart<A extends string> extends Pick<ScreenButton<A>, 'act' | 'label' | 'x' | 'y' | 'w' | 'h'> { why: string | null }

export interface PartsUIDeps<A extends string> {
  /** Of its element in the page. */
  id: string;
  /** What it is, for who doesn't see it, and the line at the top while they point at nothing. */
  label: string;
  strip: string;
  parts(): readonly ThingPart<A>[];
  /** Where the arrow keys begin. */
  isFirst?(act: A): boolean;
  /** The part there: null for something else of the thing, undefined for nothing of it. */
  pick(ray: THREE.Raycaster): A | null | undefined;
  /** They point at this one now. */
  point(act: A | null): void;
  /** Four times a second, and after each thing they did: show how it is. */
  show(): void;
  /** All that there is to know, in words. */
  words(focus: A | null): string;
  work(act: A): void;
  ray(e: MouseEvent): THREE.Raycaster | null;
  /** They clicked beside it. */
  leave(): void;
}
export interface PartsUI {
  mount(host: HTMLElement): void;
  unmount(): void;
  update(dt: number): void;
}

const SHOW_S = 0.25;
/** A second click this soon is one too many: it would undo the first, ms. */
const TWICE_MS = 450;

/** What the line at the top says of a part. */
export const partWords = <A extends string>({ label, why }: Pick<ThingPart<A>, 'label' | 'why'>): string => (why ? `${label}: ${why}` : label);

const STRIP = `position:absolute; top:16px; left:50%; transform:translateX(-50%); max-width:calc(100vw - 32px); padding:9px 18px; box-sizing:border-box;
  text-align:center; pointer-events:none; border-radius:10px; background:rgba(6,9,14,.86); border:1px solid rgba(255,180,84,.28); font:12px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1.5px;`;

export function partsUI<A extends string>({ id, label, strip: line, parts, isFirst, pick, point, show, words, work, ray, leave }: PartsUIDeps<A>): PartsUI {
  let page: HTMLElement[] = [];
  let [hover, focus]: [A | null, A | null] = [null, null];
  let [sinceShown, workedAt] = [0, -Infinity];

  const tell = (): void => {
    if (page.length === 0) return;
    sinceShown = 0;
    const all = parts();
    const there = (act: A | null): A | null => (all.some((part) => part.act === act) ? act : null);
    [hover, focus] = [there(hover), there(focus)];
    point(hover ?? focus);
    show();
    const [capture, strip, live] = page;
    capture.style.cursor = hover ? 'pointer' : 'default';
    const part = all.find(({ act }) => act === (hover ?? focus));
    const [says, heard] = [part ? partWords(part) : line, words(focus)];
    if (strip.textContent !== says) strip.textContent = says;
    strip.style.color = part?.why ? '#ff8a6c' : part ? INK.bright : INK.amber;
    if (live.textContent !== heard) live.textContent = heard;
  };
  const go = (act: A): void => {
    if (performance.now() - workedAt < TWICE_MS) return;
    if (parts().some((part) => part.act === act && part.why === null)) {
      workedAt = performance.now();
      work(act);
    }
    // (It may have led them away from here.)
    tell();
  };
  const under = (e: MouseEvent): A | null | undefined => {
    const at = ray(e);
    return at ? pick(at) : undefined;
  };
  const onMove = (e: PointerEvent): void => {
    const next = under(e) ?? null;
    if (next === hover) return;
    [hover, focus] = [next, null];
    tell();
  };
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    const act = under(e);
    if (act === undefined) return leave();
    // (A finger points at nothing before.)
    [hover, focus] = [act, null];
    if (act) go(act);
    else tell();
  };
  // In the capture phase, so the arrows go between the parts, and don't walk. Any other key passes through.
  const onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.getElementById('spacephone-container')?.classList.contains('active')) return;
    const target = e.target as HTMLElement | null;
    if (target !== null && target !== document.body && target !== page[0]) return;
    if (WAYS[e.key]) {
      // (Also to one that does nothing now: it says why.)
      focus = nextButton(parts().map((part) => ({ ...part, live: true })), focus ?? hover, WAYS[e.key], isFirst);
      hover = null;
    } else if ((e.key === 'Enter' || e.key === ' ') && (focus ?? hover)) {
      if (!e.repeat) go((focus ?? hover)!);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
    tell();
  };

  return {
    mount(host) {
      const [capture, strip, live] = page = [0, 1, 2].map(() => document.createElement('div'));
      capture.id = id;
      capture.style.cssText = 'position:absolute; inset:0; pointer-events:auto; background:transparent; outline:none;';
      capture.tabIndex = 0;
      capture.setAttribute('role', 'application');
      capture.setAttribute('aria-label', label);
      capture.addEventListener('click', onClick);
      capture.addEventListener('pointermove', onMove);
      strip.style.cssText = STRIP;
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap;';
      host.append(...page);
      capture.focus({ preventScroll: true });
      window.addEventListener('keydown', onKey, true);
      tell();
    },
    unmount() {
      window.removeEventListener('keydown', onKey, true);
      if (page.length > 0) point(null);
      for (const part of page) part.remove();
      page = [];
      hover = focus = null;
    },
    update(dt) {
      if (page.length > 0 && (sinceShown += dt) >= SHOW_S) tell();
    },
  };
}
