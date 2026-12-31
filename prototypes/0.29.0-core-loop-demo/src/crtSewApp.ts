/**
 * 🧵 SEW-CAD on the computer desk (Dorkmo 2026-12-30: "maybe we could have a garment design program to use the fabric in
 * fun ways?", with a picture of it): how a garment is cut, where its pieces lie on the fabric, and what a fox looks like
 * in it.
 *
 * What the buttons do is cutEditor.ts, and what the player keeps is cutsHere.ts, where the SEWING BENCH has it from. The
 * fabric that it lies on is one that they drew, one that every machine has, or a roll in this room or
 * in their pack.
 *
 * Keys go to the drawing only while it has the focus: N takes the next piece, the arrows move it, Q and E turn it, and Z
 * takes a step back.
 */

import { crates } from './cratesDoc';
import { me } from './cratesHere';
import { byLine, RULER, button, cellFor, createCadList, el, ensureCadStyles, keptWords, nameInput, pane, pointOn, statusLine } from './crtCad';
import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import type { LocalPoint } from './crtMapsApp';
import { createCutEditor, type CutEditor, type Fabric } from './cutEditor';
import { READY_NAMES, type ReadyCut } from './cuts';
import { dropCut, keptCuts, saveCut } from './cutsHere';
import { COLLAR_LONG, MAX_CUT_NAME, MOST, PIECE_NAMES, TURN, lyingAt, onFabric, outlineOf, piecesOf, piecesOn, yieldOf, type PieceId, type Shape, type Spot, type Trait } from './garment';
import { paintGarment } from './garmentPicture';
import { KNIT_H, KNIT_W, at, blank, lookOf, unpackStitches, yarnNoOf, type Stitches } from './knit';
import { knitPicture } from './knitPaint';
import { keptKnits } from './knitsHere';
import { PATTERNS } from './knitting';
import { rollsIn } from './ore';
import { readPack } from './orePack';
import { knitOn } from './rolls';
import { drawPixelText, pixelTextWidth } from './pixelFont';

export interface CrtSewDeps {
  /** The picture changed: paint the tube again. */
  onPicture(): void;
  /** The desk terminal drawn on the monitor's glass at a slant (crtGlass.ts). */
  localPoint?: LocalPoint;
}
export interface CrtSewApp {
  /** Esc: a piece that is being moved goes back, or the list closes (true); otherwise false, and the desk goes on. */
  escape(): boolean;
  unmount(): void;
}

/** What is on the screen stays there while the desk shows something else, and until the page is closed. */
let edit: CutEditor | null = null;
const theEditor = (): CutEditor => (edit ??= createCutEditor());

/** The four yarns on an amber screen, on a piece and on what is left over. */
const ON_PIECE = ['#c98a3a', '#8a4e16', '#5a2e0c', '#3a1b06'] as const;
const LEFT_OVER = ['#3b1f09', '#2c1505', '#221003', '#180a02'] as const;

// ── Drawing the fabric ───────────────────────────────────────────────────────

let last: { of: string; stitches: Stitches } | null = null;
function stitchesOf({ stitches }: Fabric): Stitches {
  if (last?.of !== stitches) last = { of: stitches, stitches: unpackStitches(stitches) ?? blank() };
  return last.stitches;
}

/** The fabric, stitch by stitch. */
function drawStitches(ctx: CrtScreenSurface, colorOf: (i: number) => string, x: number, y: number, cell: number): void {
  for (let row = 0; row < KNIT_H; row++) {
    // (What is the same goes on in one.)
    let from = 0;
    for (let n = 1; n <= KNIT_W; n++) {
      if (n < KNIT_W && colorOf(at(n, row)) === colorOf(at(from, row))) continue;
      ctx.fillStyle = colorOf(at(from, row));
      ctx.fillRect(x + from * cell, y + row * cell, (n - from) * cell, cell);
      from = n;
    }
  }
}

/** SEW-CAD on the desk's tube in the room: the pieces on their fabric, small. */
export function paintSewOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const cell = Math.max(1, Math.floor(Math.min(rect.w / KNIT_W, (rect.h - 10) / KNIT_H)));
  const [on, all] = [piecesOn(theEditor()), stitchesOf(theEditor().fabric)];
  drawStitches(ctx, (i) => (on[i] ? ON_PIECE : LEFT_OVER)[yarnNoOf(all[i])], rect.x + Math.floor((rect.w - KNIT_W * cell) / 2), rect.y + Math.floor((rect.h - 10 - KNIT_H * cell) / 2), cell);
  drawPixelText(ctx, theEditor().name, rect.x + 2, rect.y + rect.h - 8, AMBER.hot);
}

// ── In words ─────────────────────────────────────────────────────────────────

/** What can be chosen, as it is called, and what the numbers of some of it mean. */
export const TRAIT_WORDS: ReadonlyArray<{ trait: Trait; label: string; is?: readonly string[] }> = [
  { trait: 'length', label: 'LENGTH' }, { trait: 'hem', label: 'FLARE' }, { trait: 'sleeve', label: 'SLEEVE' }, { trait: 'cuff', label: 'CUFF' },
  { trait: 'neck', label: 'NECK ↕' }, { trait: 'wide', label: 'NECK ↔' }, { trait: 'vee', label: 'NECK', is: ['O', 'V'] }, { trait: 'collar', label: 'COLLAR', is: ['NO', 'LO', 'HI'] },
];

/** How far a piece is turned: "+15°", "−90°". */
export function turnWord(turn: number): string {
  const degrees = ((turn * TURN + 180) % 360) - 180;
  return degrees === 0 ? '0°' : degrees === -180 ? '180°' : `${degrees > 0 ? '+' : '−'}${Math.abs(degrees)}°`;
}

/** What is wrong with how it lies, or null: "LEFT SLEEVE CAN'T BE CUT OUT THERE". */
export function layoutWord({ auto, fits, wrong }: Pick<CutEditor, 'auto' | 'fits' | 'wrong'>): string | null {
  if (auto && fits === false) return 'TOO BIG FOR ONE ROLL';
  return wrong.size > 0 ? `${wrong.size === 1 ? PIECE_NAMES[[...wrong][0]] : `${wrong.size} PIECES`} CAN'T BE CUT OUT THERE` : null;
}

// ── Styles ───────────────────────────────────────────────────────────────────

const CSS = `
.crtk.sew { grid-template-columns: 148px minmax(0, 1fr) 212px; }
.crtk.sew .crtk-field canvas { cursor: default; }
.crts-trait { display: flex; align-items: center; gap: 4px; }
.crts-trait span { flex: 1; white-space: nowrap; }
.crts-trait b { font-weight: normal; min-width: 26px; text-align: center; color: ${AMBER.white}; }
.crtk-pane .crts-trait .crtd-btn { padding: 0 6px; border-color: ${AMBER.dim}; }
.crtk-pane .crts-trait .crtd-btn:disabled { opacity: 0.35; }
.crts-shift { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.crtk-pane .crts-shift .crtd-btn, .crtk-pane .crts-turn .crtd-btn { padding: 0; text-align: center; border-color: ${AMBER.dim}; }
.crts-turn { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px; align-items: center; text-align: center; }
.crts-yield { height: 10px; border: 1px solid ${AMBER.mid}; padding: 1px; }
.crts-yield i { display: block; height: 100%; background: ${AMBER.hot}; }
.crts-fabrics { max-height: 106px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.crts-fabrics .crtd-btn { flex: none; display: flex; align-items: center; gap: 6px; padding: 2px 4px; white-space: nowrap; overflow: hidden; }
.crts-fabrics img { flex: none; width: 24px; height: 18px; image-rendering: pixelated; border: 1px solid ${AMBER.black}; }
.crts-specs { white-space: pre-line; }
@container (max-width: 640px) {
  .crtk.sew { grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); }
}
`;

// ── The window ───────────────────────────────────────────────────────────────

/** The two pictures of the fox, px each. */
const FIT = { w: 198, h: 290 };

export function mountCrtSew(host: HTMLElement, deps: CrtSewDeps): CrtSewApp {
  const edit = theEditor();
  ensureCadStyles('crt-sew-styles', CSS);
  host.classList.add('cad');
  const [box, root] = [el('div', 'crtk-box'), el('div', 'crtk sew')];
  box.append(root);
  host.append(box);
  let said = '';
  let cursor: Spot | null = null;
  let cell = 3;

  // ── FILE ──
  const file = el('div', 'crtk-file');
  const name = nameInput('What this garment is called', MAX_CUT_NAME, (to) => {
    edit.rename(to);
    refresh();
  }, () => field.focus({ preventScroll: true }));
  const open = button('NEW / OPEN', () => (list.isOpen ? list.close() : list.open()));
  const save = button('SAVE', act(() => {
    const kept = saveCut(edit.cut(me()), edit.id);
    if (typeof kept === 'object') edit.kept(kept.id);
    return keptWords(kept, 'THE SEWING BENCH');
  }));
  const undo = button('UNDO', act(() => edit.undo()));
  file.append(name, save, open, undo);

  // ── SHAPE, TRANSFORM and LAYOUT ──
  const traits = TRAIT_WORDS.map(({ trait, label, is }) => {
    const [row, value] = [el('div', 'crts-trait'), el('b')];
    const less = button('−', act(() => edit.change(trait, -1)));
    const more = button('+', act(() => edit.change(trait, 1)));
    less.setAttribute('aria-label', `${label}: less`);
    more.setAttribute('aria-label', `${label}: more`);
    row.append(el('span', '', label), less, value, more);
    return { trait, is, row, value, less, more };
  });
  const turned = el('span');
  const turns = el('div', 'crts-turn');
  turns.append(button('−5°', act(() => edit.turn(-1))), turned, button('+5°', act(() => edit.turn(1))));
  const shifts = el('div', 'crts-shift');
  shifts.append(...([['◀', -1, 0], ['▲', 0, -1], ['▼', 0, 1], ['▶', 1, 0]] as const).map(([sign, x, y]) => button(sign, act(() => edit.shift(x, y)))));
  const auto = button('▦ AUTO NEST', act(() => edit.nest(!edit.auto)));
  const [yields, bar, filled] = [el('span'), el('div', 'crts-yield'), el('i')];
  bar.append(filled);
  const left = el('div', 'crtk-col');
  left.append(pane('SHAPE', ...traits.map(({ row }) => row)), pane('TRANSFORM', turns, shifts), pane('LAYOUT', auto, yields, bar));

  // ── The fabric ──
  const field = el('div', 'crtk-field');
  field.tabIndex = 0;
  field.setAttribute('role', 'application');
  field.setAttribute('aria-label', 'The pieces on the fabric. N takes the next one, the arrows move it, Q and E turn it.');
  const grid = el('canvas');
  field.append(grid);
  const ctx = grid.getContext('2d');

  // ── The fox in it, and the fabrics ──
  const fitting = el('canvas');
  [fitting.width, fitting.height] = [FIT.w * 2, FIT.h];
  const fabrics = el('div', 'crts-fabrics');
  const [next, specs] = [button('', act(() => edit.select(nextPiece()))), el('div', 'crts-specs')];
  const right = el('div', 'crtk-col');
  right.append(pane('FITTING', fitting), pane('FABRIC SELECT', fabrics), pane('PIECE SPECS', next, specs));
  const status = el('div', 'crtk-status');
  root.append(file, left, field, right, status);

  const nextPiece = (): PieceId => {
    const ids = piecesOf(edit.shape);
    return ids[(edit.piece ? ids.indexOf(edit.piece) + 1 : 0) % ids.length];
  };

  /** What it can lie on: their own patterns and those of every machine, which are in amber, as they have no colours yet, and
   *  the rolls that are in this room, or that they have with them. */
  function allFabrics(): Fabric[] {
    const rolls = rollsIn(readPack(), ...crates().filter(({ stands }) => stands).map(({ ore }) => ore)).flatMap((kind) => knitOn(kind) ?? []);
    const all = [...keptKnits().map(({ knit }) => knit), ...rolls, ...PATTERNS];
    return all.filter((one, i) => all.findIndex((other) => isSame(one, other)) === i);
  }
  const isSame = (a: Fabric, b: Fabric): boolean => lookOf(a) === lookOf(b);
  const choices = allFabrics().map((fabric) => {
    const b = button('', act(() => { edit.fabric = fabric; }));
    const [img, src] = [el('img'), knitPicture(fabric)];
    img.alt = '';
    if (src) b.append(Object.assign(img, { src }));
    b.append(el('span', '', fabric.name));
    b.title = fabric.name;
    return { fabric, b };
  });
  fabrics.append(...choices.map(({ b }) => b));
  // (The one that it was on last time may be gone.)
  if (!choices.some(({ fabric }) => isSame(fabric, edit.fabric))) edit.fabric = choices[0].fabric;

  // ── OPEN ──
  const list = createCadList(field, {
    starts: READY_NAMES,
    begin: (start) => edit.begin(start as ReadyCut),
    kept: () => keptCuts().map(({ id, cut, read }) => ({ id, says: `${cut.name}  ·  ${piecesOf(cut.shape).length} PIECES${byLine(cut.by, read)}` })),
    take: (id) => {
      const one = keptCuts().find((kept) => kept.id === id);
      if (one) edit.open(one.cut, id);
    },
    drop: dropCut,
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
    const all = stitchesOf(edit.fabric);
    const fabric = (colors: readonly string[]): void => drawStitches(ctx, (i) => colors[yarnNoOf(all[i])], RULER.left, RULER.top, cell);
    fabric(LEFT_OVER);
    ctx.fillStyle = 'rgba(184,102,26,0.28)';
    for (let n = 8; n < KNIT_W; n += 8) ctx.fillRect(RULER.left + n * cell, RULER.top, 1, KNIT_H * cell);
    for (let row = 8; row < KNIT_H; row += 8) ctx.fillRect(RULER.left, RULER.top + row * cell, KNIT_W * cell, 1);
    for (let n = 0; n <= KNIT_W; n += 8) drawPixelText(ctx, `${n}`, RULER.left + Math.min(n * cell, KNIT_W * cell - 10), 2, AMBER.hot);
    for (let row = 0; row <= KNIT_H; row += 8) drawPixelText(ctx, `${row}`.padStart(2, '0'), 4, RULER.top + Math.min(row * cell, KNIT_H * cell - 8), AMBER.hot);
    const px = ([x, y]: Spot): [number, number] => [RULER.left + x * cell, RULER.top + y * cell];
    const trace = (spots: readonly Spot[]): void => {
      ctx.beginPath();
      for (const spot of spots) ctx.lineTo(...px(spot));
      ctx.closePath();
    };
    for (const id of [...piecesOf(edit.shape)].sort((a, b) => Number(a === edit.piece) - Number(b === edit.piece))) {
      const spots = lyingAt(edit.shape, id, edit.lay[id]!);
      const [wrong, inHand] = [edit.wrong.has(id), id === edit.piece];
      // (There is nothing in the middle of a collar.)
      const [mx, my] = px(onFabric(edit.lay[id]!, [0, id === 'collar' ? outlineOf(edit.shape, id).size.h / 2 - COLLAR_LONG / 2 : 0]));
      trace(spots);
      // (What of the fabric is on it is brighter.)
      ctx.save();
      ctx.clip();
      fabric(ON_PIECE);
      ctx.restore();
      trace(spots);
      if (inHand) {
        ctx.fillStyle = 'rgba(255,213,140,0.30)';
        ctx.fill();
      }
      ctx.lineWidth = inHand ? 2 : 1.5;
      ctx.strokeStyle = wrong ? '#ff6a3c' : inHand ? AMBER.white : AMBER.hot;
      ctx.setLineDash(wrong ? [3, 3] : []);
      ctx.stroke();
      // The seam, a little inside.
      trace(spots.map(([x, y]) => { const [dx, dy] = [edit.lay[id]!.x - x, edit.lay[id]!.y - y]; const far = Math.hypot(dx, dy) || 1; return [x + (dx / far) * 0.9, y + (dy / far) * 0.9]; }));
      ctx.lineWidth = 1;
      ctx.strokeStyle = AMBER.black;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      const words = PIECE_NAMES[id].split(' ');
      words.forEach((word, i) => {
        const [w, y] = [pixelTextWidth(word), Math.round(my - words.length * 5 + i * 10)];
        ctx.fillStyle = AMBER.black;
        ctx.fillRect(Math.round(mx - w / 2) - 2, y - 1, w + 4, 10);
        drawPixelText(ctx, word, Math.round(mx - w / 2), y, wrong ? '#ff6a3c' : AMBER.white);
      });
      if (!inHand) continue;
      const [xs, ys] = [spots.map(([x]) => x), spots.map(([, y]) => y)];
      const [[x0, y0], [x1, y1]] = [px([Math.min(...xs), Math.min(...ys)]), px([Math.max(...xs), Math.max(...ys)])];
      ctx.strokeStyle = AMBER.white;
      ctx.setLineDash([2, 3]);
      ctx.strokeRect(x0 - 3.5, y0 - 3.5, x1 - x0 + 7, y1 - y0 + 7);
      ctx.setLineDash([]);
      ctx.fillStyle = AMBER.white;
      for (const [x, y] of [[x0 - 4, y0 - 4], [x1 + 3, y0 - 4], [x0 - 4, y1 + 3], [x1 + 3, y1 + 3]]) ctx.fillRect(x - 2, y - 2, 5, 5);
    }
  }

  /** The fox is drawn once for all that changes at a time. */
  let due = 0;
  let shown = '';
  function drawFox(): void {
    due = 0;
    const { shape, lay, fabric } = edit;
    const is = JSON.stringify([shape, lay, lookOf(fabric)]);
    if (is === shown) return;
    shown = is;
    const c = fitting.getContext('2d');
    for (const back of [false, true]) c?.putImageData(new ImageData(paintGarment(FIT, { cut: { shape, lay }, knit: fabric }, { back, close: true }), FIT.w, FIT.h), back ? FIT.w : 0, 0);
  }

  function refresh(): void {
    if (document.activeElement !== name && name.value !== edit.name) name.value = edit.name;
    undo.disabled = !edit.canUndo;
    open.classList.toggle('on', list.isOpen);
    for (const { trait, is, row, value, less, more } of traits) {
      const now = edit.shape[trait];
      value.textContent = is ? is[now] : `${now}`;
      const idle = trait === 'cuff' && edit.shape.sleeve === 0;
      less.disabled = idle || now === 0;
      more.disabled = idle || now === MOST[trait];
      row.style.opacity = idle ? '0.5' : '';
    }
    const [piece, part] = [edit.piece, yieldOf({ shape: edit.shape })];
    turned.textContent = piece ? turnWord(edit.lay[piece]!.turn) : '--';
    for (const b of [...turns.querySelectorAll('button'), ...shifts.querySelectorAll('button')]) b.disabled = !piece;
    auto.classList.toggle('on', edit.auto);
    yields.textContent = `YIELD: ${Math.round(part * 100)}%`;
    filled.style.width = `${Math.min(100, Math.round(part * 100))}%`;
    for (const { fabric, b } of choices) b.classList.toggle('on', isSame(fabric, edit.fabric));
    next.textContent = piece ? `${PIECE_NAMES[piece]} ▸` : 'TAKE A PIECE ▸';
    specs.textContent = piece ? specsOf(edit.shape, piece) : `${piecesOf(edit.shape).length} PIECES OUT OF ONE ROLL`;
    drawGrid();
    showStatus();
    if (due === 0) due = requestAnimationFrame(drawFox);
    deps.onPicture();
  }
  function showStatus(): void {
    const { piece, wrong, auto: nests, fits } = edit;
    status.replaceChildren(...statusLine([
      ['CURSOR', cursor ? `X:${cursor[0].toFixed(1)} Y:${cursor[1].toFixed(1)}` : '-- --'], ['PIECE', piece ? PIECE_NAMES[piece] : 'NONE'],
      ['STATUS', said || layoutWord({ auto: nests, fits, wrong }) || (edit.changed ? 'NOT KEPT YET' : 'READY')],
    ]));
  }
  function act(what: () => string | void): () => void {
    return () => {
      said = what() ?? '';
      refresh();
    };
  }

  // ── The pointer and the keys ──
  const spotAt = (e: PointerEvent): Spot => {
    const p = pointOn(grid, e, deps.localPoint);
    return [(p.x - RULER.left) / cell, (p.y - RULER.top) / cell];
  };
  const isOn = ([x, y]: Spot): boolean => x >= 0 && y >= 0 && x <= KNIT_W && y <= KNIT_H;
  let pointer: number | null = null;
  grid.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || pointer !== null) return;
    pointer = e.pointerId;
    grid.setPointerCapture(e.pointerId);
    said = '';
    edit.down(spotAt(e));
    refresh();
  });
  grid.addEventListener('pointermove', (e) => {
    const spot = spotAt(e);
    cursor = isOn(spot) ? spot : null;
    if (pointer === e.pointerId) {
      const was = edit.lay;
      edit.move(spot);
      if (edit.lay !== was) return refresh();
    }
    showStatus();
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
    showStatus();
  });
  const KEYS: Record<string, () => void> = {
    ArrowUp: () => edit.shift(0, -1), ArrowDown: () => edit.shift(0, 1), ArrowLeft: () => edit.shift(-1, 0), ArrowRight: () => edit.shift(1, 0),
    n: () => edit.select(nextPiece()), q: () => edit.turn(-1), e: () => edit.turn(1), z: () => edit.undo(),
  };
  field.addEventListener('keydown', (e) => {
    const does = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (e.target !== field || e.altKey || e.metaKey || !does) return;
    e.preventDefault();
    e.stopPropagation();
    act(does)();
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
  const on = choices.find(({ fabric }) => isSame(fabric, edit.fabric))?.b;
  if (on) fabrics.scrollTop = on.offsetTop - fabrics.offsetTop;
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
      edit.up();
      cancelAnimationFrame(due);
      sizer?.disconnect();
      host.classList.remove('cad');
      box.remove();
    },
  };
}

/** How big a piece is, in stitches. */
const specsOf = (shape: Shape, id: PieceId): string => {
  const { w, h } = outlineOf(shape, id).size;
  return `${Math.round(w)} BY ${Math.round(h)} STITCHES`;
};
