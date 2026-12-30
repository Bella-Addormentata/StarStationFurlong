/**
 * 🧶 KNIT-CAD on the computer desk (Dorkmo 2026-12-30: "Perhaps we could have a computer program for designing the
 * output of the knitting machine?", with a picture of it): a grid of 64 stitches by 48 rows to draw on, with tools,
 * the kinds of stitch, a preview of the fabric, the four yarns and what the machine takes for it.
 *
 * What the tools do is knitEditor.ts, and what the player keeps is knitsHere.ts, where the knitting machine has it from.
 * The grid is as amber as the rest of the screen, the brightest yarn first; the preview and the colours to dye the yarns
 * in show as they are.
 *
 * Keys go to the grid only while it has the focus, as with SNAKE: the arrows move the cursor, SPACE makes a stitch, 1 to 4
 * take a yarn and Z takes a step back.
 */

import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import type { LocalPoint } from './crtMapsApp';
import { me } from './cratesHere';
import { DYES, KNIT_H, KNIT_W, REPEATS, STARTS, at, dyeOf, dyesOf, isPurl, takesOf, yarnOf, type Dye, type Stitches, type YarnNo } from './knit';
import { TOOLS, createKnitEditor, type KnitEditor } from './knitEditor';
import { colorsOf, paintFabric } from './knitPaint';
import { dropKnit, keepKnit, keptKnits } from './knitsHere';
import { listed, oreInfo, type DugKind } from './ore';
import { drawPixelText } from './pixelFont';

export interface CrtKnitDeps {
  /** The picture changed: paint the tube again. */
  onPicture(): void;
  /** The desk terminal drawn on the monitor's glass at a slant (crtGlass.ts). */
  localPoint?: LocalPoint;
}
export interface CrtKnitApp {
  /** Esc: a line that is being drawn goes, or the list closes (true); otherwise false, and the desk goes on. */
  escape(): boolean;
  unmount(): void;
}

/** What is on the screen stays there while the desk shows something else, and until the page is closed. */
const edit: KnitEditor = createKnitEditor();

/** The four yarns on an amber screen, and what a purl stitch has across it. */
const SHADES = ['#ffb84d', '#c06a18', '#73390d', '#341704'] as const;
const BARS = ['#c06a18', '#ffb84d', '#c06a18', '#8a4710'] as const;

// ── Drawing the grid ─────────────────────────────────────────────────────────

/** Room for the numbers beside the grid and over it, px. */
const RULER = { left: 24, top: 14 };

/** How big a stitch is on the grid, px, where there is so much room for it. */
export const cellFor = (w: number, h: number): number => {
  const cell = Math.floor(Math.min((w - RULER.left - 2) / KNIT_W, (h - RULER.top - 2) / KNIT_H));
  return Number.isFinite(cell) ? Math.max(3, Math.min(16, cell)) : 3;
};

/** Which stitch is at this point of the grid's canvas, or null for none. */
export function stitchAt(x: number, y: number, cell: number): [number, number] | null {
  const [sx, sy] = [Math.floor((x - RULER.left) / cell), Math.floor((y - RULER.top) / cell)];
  return sx >= 0 && sx < KNIT_W && sy >= 0 && sy < KNIT_H ? [sx, sy] : null;
}

/** …and the nearest one, for a stroke that has left the grid. */
export const nearestStitch = (x: number, y: number, cell: number): [number, number] =>
  [Math.min(KNIT_W - 1, Math.max(0, Math.floor((x - RULER.left) / cell))), Math.min(KNIT_H - 1, Math.max(0, Math.floor((y - RULER.top) / cell)))];

/** The needle and the row of a stitch as a machine counts them: the first row is at the bottom. */
export const needleAndRow = ([x, y]: readonly [number, number]): string => `N:${`${x + 1}`.padStart(2, '0')} R:${`${KNIT_H - y}`.padStart(2, '0')}`;

function drawStitches(ctx: CrtScreenSurface, all: Stitches, x: number, y: number, cell: number, gap: number): void {
  for (let row = 0; row < KNIT_H; row++) {
    for (let n = 0; n < KNIT_W; n++) {
      const stitch = all[at(n, row)];
      ctx.fillStyle = SHADES[yarnOf(stitch)];
      ctx.fillRect(x + n * cell, y + row * cell, cell - gap, cell - gap);
      if (!isPurl(stitch) || cell < 3) continue;
      ctx.fillStyle = BARS[yarnOf(stitch)];
      ctx.fillRect(x + n * cell + 1, y + row * cell + Math.floor((cell - gap) / 2) - (cell > 6 ? 1 : 0), cell - gap - 2, cell > 6 ? 2 : 1);
    }
  }
}

/** KNIT-CAD on the desk's tube in the room: the whole knit, small. */
export function paintKnitOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const cell = Math.max(1, Math.floor(Math.min(rect.w / KNIT_W, (rect.h - 10) / KNIT_H)));
  const [x, y] = [rect.x + Math.floor((rect.w - KNIT_W * cell) / 2), rect.y + Math.floor((rect.h - 10 - KNIT_H * cell) / 2)];
  drawStitches(ctx, edit.stitches, x, y, cell, 0);
  drawPixelText(ctx, edit.name, rect.x + 2, rect.y + rect.h - 8, AMBER.hot);
}

// ── In words ─────────────────────────────────────────────────────────────────

const oresIn = (ores: Array<[DugKind, number]>, co2: number): string[] => [...ores.map(([kind, n]) => `${n} ${oreInfo(kind).name}`), ...(co2 > 0 ? [`${co2} CO₂`] : [])];

/** What dyes a yarn: "1 IRON ORE". */
export const dyeWord = ({ ores, co2 = 0 }: Dye): string => listed(oresIn(ores.map((kind) => [kind, 1]), co2)).toUpperCase() || 'NOTHING MORE';

/** What a machine takes for it, a line each: 4 COTTON, 1 IRON ORE, 1 CO₂. */
export function takesWords({ cotton, ores, co2 }: ReturnType<typeof takesOf>): string[] {
  return [`${cotton} cotton`, ...oresIn(Object.entries(ores) as Array<[DugKind, number]>, co2)].map((word) => word.toUpperCase());
}

// ── Styles ───────────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-knit-styles';
const CSS = `
.crtd-content.knit { padding: 10px; overflow: hidden; }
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
.crtk-yarn { display: flex; align-items: center; gap: 8px; }
.crtk-yarn i, .crtk-dye i { flex: none; width: 18px; height: 14px; border: 1px solid ${AMBER.black}; box-shadow: 0 0 0 1px ${AMBER.mid}; }
.crtk-pane .row .crtk-dye { padding: 4px; }
.crtk-dye { display: flex; }
.crtk-pane .row.repeat { flex-wrap: nowrap; }
.crtk-pane .row.repeat .crtd-btn { flex: 1; padding: 2px 0; text-align: center; }
.crtk-takes { white-space: pre-line; }
.crtk-field { position: relative; min-width: 0; min-height: 0; border: 1px solid ${AMBER.mid}; display: flex; align-items: center; justify-content: center; overflow: hidden; outline: none; }
.crtk-field:focus-visible { border-color: ${AMBER.white}; }
.crtk-field canvas { cursor: crosshair; touch-action: none; }
.crtk-list { position: absolute; inset: 0; padding: 10px; background: ${AMBER.black}; display: flex; flex-direction: column; gap: 6px; overflow-y: auto; }
.crtk-list .row { display: flex; gap: 6px; }
.crtk-list .row .crtd-btn { flex: none; }
.crtk-list .row .crtd-btn:first-child:nth-last-child(2) { flex: 1; text-align: left; }
.crtk-status { grid-column: 1 / -1; color: ${AMBER.mid}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.crtk-status b { color: ${AMBER.hot}; font-weight: normal; }
/* On a small screen: the grid first, as wide as there is, and the panes under it, to scroll to. */
@container (max-width: 640px) {
  .crtk { grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); grid-template-rows: auto auto auto auto; height: auto; }
  .crtk-field { grid-column: 1 / -1; grid-row: 2; height: calc(75cqw + 4px); }
  .crtk-status { grid-row: 3; }
  .crtk-col { overflow: visible; }
}
`;

function ensureStyles(): void {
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

function button(text: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', `crtd-btn ${cls}`.trim(), text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

const pane = (title: string, ...inside: HTMLElement[]): HTMLElement => {
  const [box, body] = [el('div', 'crtk-pane'), el('div')];
  body.append(...inside);
  box.append(el('b', '', title), body);
  return box;
};
const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

// ── The window ───────────────────────────────────────────────────────────────

const ICONS = { pencil: '✎ PENCIL', line: '╱ LINE', fill: '▣ FILL', erase: '▱ ERASE' } as const;

export function mountCrtKnit(host: HTMLElement, deps: CrtKnitDeps): CrtKnitApp {
  ensureStyles();
  host.classList.add('knit');
  const [box, root] = [el('div', 'crtk-box'), el('div', 'crtk')];
  box.append(root);
  host.append(box);
  /** What came of the last button, until the next. */
  let said = '';
  let cursor: [number, number] | null = null;
  let cell = 3;

  // ── FILE ──
  const file = el('div', 'crtk-file');
  const name = el('input');
  name.maxLength = 24;
  name.autocomplete = 'off';
  name.spellcheck = false;
  name.setAttribute('aria-label', 'What this knit is called');
  name.addEventListener('input', () => {
    edit.rename(name.value);
    refresh();
  });
  name.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      field.focus({ preventScroll: true });
    }
  });
  const open = button('NEW / OPEN', () => (list ? closeList() : openList()));
  const save = button('SAVE', act(() => {
    const kept = keepKnit(edit.knit(me()), edit.id);
    if (typeof kept === 'object') {
      edit.kept(kept.id);
      return 'KEPT, FOR THE KNITTING MACHINE';
    }
    return kept === 'many' ? 'THERE IS NO ROOM FOR MORE: DELETE ONE UNDER OPEN' : 'THIS BROWSER CAN KEEP NOTHING';
  }));
  const undo = button('UNDO', act(() => edit.undo()));
  file.append(name, save, open, undo);

  // ── TOOLS and STITCH ──
  const tools = TOOLS.map((tool) => ({ tool, b: button(ICONS[tool], act(() => edit.pick({ tool }))) }));
  const mirror = button('◫ MIRROR', act(() => edit.pick({ mirror: !edit.mirror })));
  const repeats = el('div', 'row repeat');
  repeats.append(...REPEATS.map((size) => button(`${size}`, act(() => {
    edit.repeat(size);
    return `THE TOP LEFT ${size} BY ${size}, OVER AND OVER`;
  }))));
  const knits = button('V KNIT', act(() => edit.pick({ purl: false })));
  const purls = button('─ PURL', act(() => edit.pick({ purl: true })));
  const left = el('div', 'crtk-col');
  left.append(pane('TOOLS', ...tools.map(({ b }) => b), mirror), pane('REPEAT', repeats), pane('STITCH', knits, purls));

  // ── The grid ──
  const field = el('div', 'crtk-field');
  field.tabIndex = 0;
  field.setAttribute('role', 'application');
  field.setAttribute('aria-label', 'The knit, 64 stitches by 48 rows');
  const grid = el('canvas');
  field.append(grid);
  const ctx = grid.getContext('2d');

  // ── The fabric, the yarns, the machine ──
  const preview = el('canvas');
  const yarns = ([0, 1, 2, 3] as YarnNo[]).map((yarn) => {
    const b = button('', act(() => edit.pick({ yarn })), 'crtk-yarn');
    const [amber, own, words] = [el('i'), el('i'), el('span')];
    amber.style.background = SHADES[yarn];
    b.append(amber, own, words);
    return { yarn, b, own, words };
  });
  const dyes = DYES.map((dye) => {
    const b = button('', act(() => edit.dye(dye.id)), 'crtk-dye');
    const swatch = el('i');
    swatch.style.background = css(dye.color);
    b.title = dye.name;
    b.setAttribute('aria-label', dye.name);
    b.append(swatch);
    return { dye, b };
  });
  const [dyeTitle, dyeRow, dyeWords] = [el('b'), el('div', 'row'), el('span')];
  dyeRow.append(...dyes.map(({ b }) => b));
  const dyePane = pane('', dyeRow, dyeWords);
  dyePane.firstElementChild!.replaceWith(dyeTitle);
  const takes = el('div', 'crtk-takes');
  const right = el('div', 'crtk-col');
  right.append(pane('FABRIC PREVIEW', preview), pane('YARN CARRIERS', ...yarns.map(({ b }) => b)), dyePane);
  left.append(pane('IT TAKES', takes));

  const status = el('div', 'crtk-status');
  root.append(file, left, field, right, status);

  // ── OPEN ──
  let list: HTMLElement | null = null;
  let armed: string | null = null;
  function closeList(): void {
    list?.remove();
    list = null;
    armed = null;
    refresh();
  }
  function opened(): void {
    said = '';
    closeList();
    field.focus({ preventScroll: true });
  }
  function openList(): void {
    const had = list;
    list = el('div', 'crtk-list');
    const kept = keptKnits();
    const news = el('div', 'row');
    news.append(...STARTS.map((start) => button(start, () => {
      edit.begin(start);
      opened();
    })));
    list.append(el('div', '', 'START A NEW ONE'), news, el('div', '', kept.length > 0 ? 'OR GO ON WITH ONE THAT YOU KEPT' : 'NOTHING IS KEPT YET. SAVE KEEPS WHAT IS ON THE SCREEN.'), ...kept.map(({ id, knit }) => {
      const row = el('div', 'row');
      row.append(button(`${knit.name}  ·  ${dyesOf(knit).map((dye) => dye.name).join(', ')}`, () => {
        edit.open(knit, id);
        opened();
      }), button(armed === id ? 'DELETE IT?' : '✕', () => {
        if (armed === id) {
          dropKnit(id);
          armed = null;
        } else armed = id;
        openList();
      }));
      return row;
    }));
    had?.remove();
    field.append(list);
    list.querySelector('button')?.focus({ preventScroll: true });
    refresh();
  }

  // ── Showing it ──
  function drawGrid(): void {
    if (!ctx) return;
    ctx.fillStyle = AMBER.black;
    ctx.fillRect(0, 0, grid.width, grid.height);
    drawStitches(ctx, edit.stitches, RULER.left, RULER.top, cell, cell > 4 ? 1 : 0);
    const small = cell >= 5 ? 5 : 10;
    for (let n = 1; n <= KNIT_W; n++) {
      if (n !== 1 && n % small !== 0) continue;
      drawPixelText(ctx, `${n}`.padStart(2, '0'), RULER.left + (n - 1) * cell - 3, 2, AMBER.hot);
    }
    for (let row = 1; row <= KNIT_H; row++) {
      if (row !== 1 && row % (cell >= 5 ? 4 : 8) !== 0) continue;
      drawPixelText(ctx, `${row}`.padStart(2, '0'), 4, RULER.top + (KNIT_H - row) * cell + Math.floor(cell / 2) - 4, AMBER.hot);
    }
    if (edit.mirror) {
      ctx.fillStyle = AMBER.white;
      for (let y = 0; y < KNIT_H * cell; y += 6) ctx.fillRect(RULER.left + (KNIT_W / 2) * cell - 1, RULER.top + y, 1, 3);
    }
    if (cursor) {
      const [x, y] = [RULER.left + cursor[0] * cell, RULER.top + cursor[1] * cell];
      ctx.fillStyle = AMBER.white;
      for (const [dx, dy, w, h] of [[-2, -2, cell + 3, 1], [-2, cell, cell + 3, 1], [-2, -2, 1, cell + 3], [cell, -2, 1, cell + 3]]) ctx.fillRect(x + dx, y + dy, w, h);
    }
  }

  function refresh(): void {
    if (document.activeElement !== name && name.value !== edit.name) name.value = edit.name;
    for (const { tool, b } of tools) b.classList.toggle('on', edit.tool === tool);
    mirror.classList.toggle('on', edit.mirror);
    knits.classList.toggle('on', !edit.purl);
    purls.classList.toggle('on', edit.purl);
    undo.disabled = !edit.canUndo;
    open.classList.toggle('on', list !== null);
    for (const { yarn, b, own, words } of yarns) {
      b.classList.toggle('on', edit.yarn === yarn);
      own.style.background = css(dyeOf(edit.yarns[yarn]).color);
      words.textContent = `YARN ${yarn + 1}`;
    }
    const dye = dyeOf(edit.yarns[edit.yarn]);
    dyeTitle.textContent = `YARN ${edit.yarn + 1} IS`;
    dyeWords.textContent = `${dye.name}: ${dyeWord(dye)}`;
    for (const { dye: one, b } of dyes) b.classList.toggle('on', one === dye);
    takes.textContent = takesWords(takesOf(edit.knit(me()))).join('\n');
    paintFabric(preview, edit.stitches, colorsOf(edit.yarns));
    drawGrid();
    showStatus();
    deps.onPicture();
  }
  function showStatus(): void {
    status.replaceChildren(...[
      ['CURSOR', cursor ? needleAndRow(cursor) : '-- --'], ['ACTIVE', edit.tool === 'erase' ? 'ERASE' : `${edit.purl ? 'PURL' : 'KNIT'} (Y${edit.yarn + 1})`], ['GRID', `${KNIT_W}x${KNIT_H}`],
      ['STATUS', said || (edit.changed ? 'NOT KEPT YET' : 'READY')],
    ].flatMap(([what, is], i) => [`${i > 0 ? ' | ' : ''}${what}: `, el('b', '', is)]));
  }
  /** A button's work, with what there is to say of it. */
  function act(what: () => string | void): () => void {
    return () => {
      said = what() ?? '';
      refresh();
    };
  }

  // ── The pointer and the keys ──
  const pointAt = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const p = deps.localPoint?.(grid, e);
    if (p && grid.offsetWidth > 0) return { x: (p.x / grid.offsetWidth) * grid.width, y: (p.y / grid.offsetHeight) * grid.height };
    const r = grid.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * grid.width, y: ((e.clientY - r.top) / r.height) * grid.height };
  };
  let pointer: number | null = null;
  grid.addEventListener('pointerdown', (e) => {
    const p = pointAt(e);
    const stitch = stitchAt(p.x, p.y, cell);
    if (e.button !== 0 || !stitch || pointer !== null) return;
    pointer = e.pointerId;
    grid.setPointerCapture(e.pointerId);
    said = '';
    cursor = stitch;
    edit.down(stitch);
    refresh();
  });
  grid.addEventListener('pointermove', (e) => {
    const p = pointAt(e);
    const next = pointer === e.pointerId ? nearestStitch(p.x, p.y, cell) : stitchAt(p.x, p.y, cell);
    if (next?.join() === cursor?.join()) return;
    cursor = next;
    if (pointer === e.pointerId && next) {
      edit.move(next);
      refresh();
    } else {
      drawGrid();
      showStatus();
    }
  });
  const letGo = (e: PointerEvent): void => {
    if (pointer !== e.pointerId) return;
    pointer = null;
    edit.up();
    refresh();
  };
  grid.addEventListener('pointerup', letGo);
  grid.addEventListener('pointercancel', letGo);
  grid.addEventListener('pointerleave', () => {
    if (pointer !== null) return;
    cursor = null;
    drawGrid();
    showStatus();
  });

  const STEPS: Record<string, readonly [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  field.addEventListener('keydown', (e) => {
    if (e.target !== field || e.altKey || e.metaKey) return;
    const [step, yarn] = [STEPS[e.key], ['1', '2', '3', '4'].indexOf(e.key)];
    if (step) {
      const [x, y] = cursor ?? [KNIT_W / 2, KNIT_H / 2];
      cursor = [Math.min(KNIT_W - 1, Math.max(0, x + step[0])), Math.min(KNIT_H - 1, Math.max(0, y + step[1]))];
    } else if (yarn >= 0) edit.pick({ yarn: yarn as YarnNo });
    else if (e.key === ' ' && cursor) {
      edit.down(cursor);
      edit.up();
    } else if (e.key.toLowerCase() === 'z') edit.undo();
    else return;
    e.preventDefault();
    e.stopPropagation();
    said = '';
    refresh();
  });
  field.addEventListener('click', () => { if (!list) field.focus({ preventScroll: true }); });

  const fit = (): void => {
    cell = cellFor(field.clientWidth, field.clientHeight);
    [grid.width, grid.height] = [RULER.left + KNIT_W * cell + 2, RULER.top + KNIT_H * cell + 2];
    drawGrid();
  };
  const sizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
  sizer?.observe(field);
  fit();
  refresh();
  field.focus({ preventScroll: true });

  return {
    escape() {
      if (edit.drop()) {
        pointer = null;
        refresh();
        return true;
      }
      if (!list) return false;
      closeList();
      return true;
    },
    unmount() {
      edit.drop();
      sizer?.disconnect();
      host.classList.remove('knit');
      box.remove();
    },
  };
}
