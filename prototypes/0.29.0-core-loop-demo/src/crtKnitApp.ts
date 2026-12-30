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

import { RULER, button, cellFor, createCadList, css, el, ensureCadStyles, keptWords, nameInput, pane, pointOn, statusLine } from './crtCad';
import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import type { LocalPoint } from './crtMapsApp';
import { me } from './cratesHere';
import { DYES, KNIT_H, KNIT_W, MAX_KNIT_NAME, REPEATS, STARTS, at, dyeOf, dyesOf, isPurl, takesOf, yarnOf, type Dye, type Start, type Stitches, type YarnNo } from './knit';
import { TOOLS, createKnitEditor, type KnitEditor } from './knitEditor';
import { looksOf, paintFabric } from './knitPaint';
import { dropKnit, keepKnit, keptKnits } from './knitsHere';
import { isRare, listed, oreInfo, type DugKind } from './ore';
import { rareWhere } from './rareWords';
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

/** …with its name, and where there is some of that, if it is rare. */
export function aboutDye(dye: Dye, now: number): string {
  const rare = dye.ores.find(isRare);
  return `${dye.name}: ${dyeWord(dye)}${rare ? `, ${rareWhere(rare, now).toUpperCase()}` : ''}`;
}

/** What a machine takes for it, a line each: 4 COTTON, 1 IRON ORE, 1 CO₂. */
export function takesWords({ cotton, ores, co2 }: ReturnType<typeof takesOf>): string[] {
  return [`${cotton} cotton`, ...oresIn(Object.entries(ores) as Array<[DugKind, number]>, co2)].map((word) => word.toUpperCase());
}

// ── Styles ───────────────────────────────────────────────────────────────────

const CSS = `
.crtk-yarn { display: flex; align-items: center; gap: 8px; }
.crtk-yarn i, .crtk-dye i { flex: none; width: 18px; height: 14px; border: 1px solid ${AMBER.black}; box-shadow: 0 0 0 1px ${AMBER.mid}; }
.crtk-yarn + .crtk-yarn { margin-top: -3px; }
.crtk-pane .row .crtk-dye { padding: 2px; }
.crtk-dye i { width: 13px; }
.crtk-dye { display: flex; }
.crtk-pane .row.repeat { flex-wrap: nowrap; }
.crtk-pane .row.repeat .crtd-btn { flex: 1; padding: 2px 0; text-align: center; }
.crtk-takes { white-space: pre-line; }
`;

// ── The window ───────────────────────────────────────────────────────────────

const ICONS = { pencil: '✎ PENCIL', line: '╱ LINE', fill: '▣ FILL', erase: '▱ ERASE' } as const;

export function mountCrtKnit(host: HTMLElement, deps: CrtKnitDeps): CrtKnitApp {
  ensureCadStyles('crt-knit-styles', CSS);
  host.classList.add('cad');
  const [box, root] = [el('div', 'crtk-box'), el('div', 'crtk')];
  box.append(root);
  host.append(box);
  /** What came of the last button, until the next. */
  let said = '';
  let cursor: [number, number] | null = null;
  let cell = 3;

  // ── FILE ──
  const file = el('div', 'crtk-file');
  const name = nameInput('What this knit is called', MAX_KNIT_NAME, (to) => {
    edit.rename(to);
    refresh();
  }, () => field.focus({ preventScroll: true }));
  const open = button('NEW / OPEN', () => (list.isOpen ? list.close() : list.open()));
  const save = button('SAVE', act(() => {
    const kept = keepKnit(edit.knit(me()), edit.id);
    if (typeof kept === 'object') edit.kept(kept.id);
    return keptWords(kept, 'THE KNITTING MACHINE');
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
  const list = createCadList(field, {
    starts: STARTS,
    begin: (start) => edit.begin(start as Start),
    kept: () => keptKnits().map(({ id, knit }) => ({ id, says: `${knit.name}  ·  ${dyesOf(knit).map((dye) => dye.name).join(', ')}` })),
    take: (id) => {
      const one = keptKnits().find((kept) => kept.id === id);
      if (one) edit.open(one.knit, id);
    },
    drop: dropKnit,
    changed: () => {
      said = '';
      refresh();
    },
  });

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
    open.classList.toggle('on', list.isOpen);
    for (const { yarn, b, own, words } of yarns) {
      b.classList.toggle('on', edit.yarn === yarn);
      own.style.background = css(dyeOf(edit.yarns[yarn]).color);
      words.textContent = `YARN ${yarn + 1}`;
    }
    const dye = dyeOf(edit.yarns[edit.yarn]);
    dyeTitle.textContent = `YARN ${edit.yarn + 1} IS`;
    dyeWords.textContent = aboutDye(dye, Date.now());
    for (const { dye: one, b } of dyes) b.classList.toggle('on', one === dye);
    takes.textContent = takesWords(takesOf(edit.knit(me()))).join('\n');
    paintFabric(preview, edit.stitches, looksOf(edit.yarns));
    drawGrid();
    showStatus();
    deps.onPicture();
  }
  function showStatus(): void {
    status.replaceChildren(...statusLine([
      ['CURSOR', cursor ? needleAndRow(cursor) : '-- --'], ['ACTIVE', edit.tool === 'erase' ? 'ERASE' : `${edit.purl ? 'PURL' : 'KNIT'} (Y${edit.yarn + 1})`], ['GRID', `${KNIT_W}x${KNIT_H}`],
      ['STATUS', said || (edit.changed ? 'NOT KEPT YET' : 'READY')],
    ]));
  }
  /** A button's work, with what there is to say of it. */
  function act(what: () => string | void): () => void {
    return () => {
      said = what() ?? '';
      refresh();
    };
  }

  // ── The pointer and the keys ──
  const pointAt = (e: PointerEvent): { x: number; y: number } => pointOn(grid, e, deps.localPoint);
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
  field.addEventListener('click', () => { if (!list.isOpen) field.focus({ preventScroll: true }); });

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
      if (!list.isOpen) return false;
      list.close();
      return true;
    },
    unmount() {
      edit.drop();
      sizer?.disconnect();
      host.classList.remove('cad');
      box.remove();
    },
  };
}
