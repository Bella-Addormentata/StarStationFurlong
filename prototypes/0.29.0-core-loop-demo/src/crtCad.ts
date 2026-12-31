/**
 * 📐 What the two drawing programs of the desk computer have in common, KNIT-CAD (crtKnitApp.ts) and SEW-CAD
 * (crtSewApp.ts): how they look, their panes and buttons, and the list to begin a new drawing or go on with a kept one.
 */

import type { Named } from './crates';
import { AMBER } from './crtDeskScreen';
import type { LocalPoint } from './crtMapsApp';
import { KNIT_H, KNIT_W } from './knit';

const STYLE_ID = 'crt-cad-styles';
const CSS = `
.crtd-content.cad { padding: 10px; overflow: hidden; }
.crtk-box { container-type: inline-size; height: 100%; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.crtk { display: grid; grid-template-columns: 112px minmax(0, 1fr) 224px; grid-template-rows: auto minmax(0, 1fr) auto; gap: 8px; height: 100%; min-height: 0; font-size: 16px; }
.crtk-file { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.crtk .crtd-btn { font-size: 16px; padding: 2px 8px; border-width: 1px; }
.crtk .crtd-btn.on { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; }
.crtk input { font: inherit; width: 13em; padding: 2px 6px; background: ${AMBER.black}; color: ${AMBER.white}; border: 1px solid ${AMBER.mid}; text-transform: uppercase; }
.crtk input:focus { outline: none; border-color: ${AMBER.white}; }
.crtk-col { display: flex; flex-direction: column; gap: 8px; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.crtk-pane { display: flex; flex-direction: column; border: 1px solid ${AMBER.mid}; flex: none; }
.crtk-pane > b { font-weight: normal; padding: 1px 6px; background: rgba(184,102,26,0.35); color: ${AMBER.white}; border-bottom: 1px solid ${AMBER.mid}; }
.crtk-pane > div { display: flex; flex-direction: column; gap: 4px; padding: 6px; }
.crtk-pane .crtd-btn { text-align: left; border-color: transparent; }
.crtk-pane .crtd-btn:hover, .crtk-pane .crtd-btn:focus-visible { border-color: ${AMBER.hot}; }
.crtk-pane .row { display: flex; flex-wrap: wrap; gap: 4px; }
.crtk-pane .row .crtd-btn { border-color: ${AMBER.dim}; }
.crtk-pane canvas { width: 100%; display: block; }
.crtk-field { position: relative; min-width: 0; min-height: 0; border: 1px solid ${AMBER.mid}; display: flex; align-items: center; justify-content: center; overflow: hidden; outline: none; }
.crtk-field:focus-visible { border-color: ${AMBER.white}; }
.crtk-field canvas { cursor: crosshair; touch-action: none; }
.crtk-list { position: absolute; inset: 0; padding: 10px; background: ${AMBER.black}; display: flex; flex-direction: column; gap: 6px; overflow-y: auto; }
.crtk-list .row { display: flex; flex-wrap: wrap; gap: 6px; }
.crtk-list .row .crtd-btn { flex: none; }
.crtk-list .row.kept { flex-wrap: nowrap; }
.crtk-list .row.kept .crtd-btn:first-child { flex: 1; text-align: left; }
.crtk-status { grid-column: 1 / -1; color: ${AMBER.mid}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.crtk-status b { color: ${AMBER.hot}; font-weight: normal; }
/* On a small screen: the drawing first, as wide as there is, and the panes under it, to scroll to. */
@container (max-width: 640px) {
  .crtk { grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); grid-template-rows: auto auto auto auto; height: auto; }
  .crtk-field { grid-column: 1 / -1; grid-row: 2; height: calc(75cqw + 4px); }
  .crtk-status { grid-row: 3; }
  .crtk-col { overflow: visible; }
}
`;

/** Room for the numbers beside a grid of the fabric and over it, px. */
export const RULER = { left: 24, top: 14 };

/** How big a stitch is on the grid, px, where there is so much room for it. */
export const cellFor = (w: number, h: number): number => {
  const cell = Math.floor(Math.min((w - RULER.left - 2) / KNIT_W, (h - RULER.top - 2) / KNIT_H));
  return Number.isFinite(cell) ? Math.max(3, Math.min(16, cell)) : 3;
};

/** A program's own styles, after those that both have. */
export function ensureCadStyles(id: string, css: string): void {
  for (const [name, text] of [[STYLE_ID, CSS], [id, css]]) {
    if (document.getElementById(name)) continue;
    const style = document.createElement('style');
    style.id = name;
    style.textContent = text;
    document.head.appendChild(style);
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export function button(text: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', `crtd-btn ${cls}`.trim(), text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export const pane = (title: string, ...inside: HTMLElement[]): HTMLElement => {
  const [box, body] = [el('div', 'crtk-pane'), el('div')];
  body.append(...inside);
  box.append(el('b', '', title), body);
  return box;
};

export const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** Where to write what the drawing is called. Enter and Esc go back to the drawing. */
export function nameInput(label: string, max: number, onName: (name: string) => void, onDone: () => void): HTMLInputElement {
  const name = el('input');
  name.maxLength = max;
  name.autocomplete = 'off';
  name.spellcheck = false;
  name.setAttribute('aria-label', label);
  name.addEventListener('input', () => onName(name.value));
  name.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      onDone();
    }
  });
  return name;
}

/** What the line at the bottom says: what each is, and the word for it. */
export const statusLine = (all: ReadonlyArray<readonly [what: string, is: string]>): HTMLElement[] =>
  all.flatMap(([what, is], i) => [el('span', '', `${i > 0 ? ' | ' : ''}${what}: `), el('b', '', is)]);

/** Where a pointer is on a canvas, in its own pixels, also where the desk's glass is drawn at a slant. */
export function pointOn(canvas: HTMLCanvasElement, e: { clientX: number; clientY: number }, localPoint?: LocalPoint): { x: number; y: number } {
  const p = localPoint?.(canvas, e);
  if (p && canvas.offsetWidth > 0) return { x: (p.x / canvas.offsetWidth) * canvas.width, y: (p.y / canvas.offsetHeight) * canvas.height };
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
}

/** The list over the drawing: what a new one can begin with, and the ones that were kept, each with a button that deletes
 *  it, at the second press. */
export interface CadList {
  readonly isOpen: boolean;
  open(): void;
  close(): void;
}
export function createCadList(field: HTMLElement, { starts, begin, kept, take, drop, changed }: {
  starts: readonly string[];
  begin(start: string): void;
  kept(): Array<{ id: string; says: string }>;
  take(id: string): void;
  drop(id: string): void;
  /** It opened or closed. */
  changed(): void;
}): CadList {
  let list: HTMLElement | null = null;
  let armed: string | null = null;
  const close = (): void => {
    list?.remove();
    [list, armed] = [null, null];
    changed();
  };
  const then = (what: () => void) => (): void => {
    what();
    close();
    field.focus({ preventScroll: true });
  };
  const open = (): void => {
    const had = list;
    list = el('div', 'crtk-list');
    const all = kept();
    const news = el('div', 'row');
    news.append(...starts.map((start) => button(start, then(() => begin(start)))));
    list.append(el('div', '', 'START A NEW ONE'), news, el('div', '', all.length > 0 ? 'OR GO ON WITH ONE THAT YOU KEPT' : 'NOTHING IS KEPT YET. SAVE KEEPS WHAT IS ON THE SCREEN.'), ...all.map(({ id, says }) => {
      const row = el('div', 'row kept');
      row.append(button(says, then(() => take(id))), button(armed === id ? 'DELETE IT?' : '✕', () => {
        if (armed === id) {
          drop(id);
          armed = null;
        } else armed = id;
        open();
      }));
      return row;
    }));
    had?.remove();
    field.append(list);
    list.querySelector('button')?.focus({ preventScroll: true });
    changed();
  };
  return { get isOpen() { return list !== null; }, open, close };
}

/** 📒 Whose a kept drawing is, if it came out of somebody's recipe book (recipesHere.ts). */
export const byLine = (by: Named, me: string): string => (by.key === me ? '' : `  ·  BY ${by.name.toUpperCase()}`);

/** What came of SAVE. */
export const keptWords = (kept: object | 'many' | 'unsaved', for_: string): string =>
  (typeof kept === 'object' ? `KEPT, FOR ${for_}` : kept === 'many' ? 'THERE IS NO ROOM FOR MORE: DELETE ONE UNDER OPEN' : 'THIS BROWSER CAN KEEP NOTHING');
