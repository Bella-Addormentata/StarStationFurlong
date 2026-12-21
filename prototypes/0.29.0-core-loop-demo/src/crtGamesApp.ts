/**
 * 🕹 GAMES on the computer desk (Dorkmo 2026-12-19: "maybe we need a button
 * for games on the space-dos computer. can we make a basic snake style
 * game?").
 *
 * The window lists the desk's games (SNAKE, for now) beside the one being
 * played. SNAKE's rules are crtSnake.ts; this draws the field in the desk's
 * amber pixels and takes the keys: the arrows or WASD steer, SPACE starts and
 * pauses, ENTER starts again after a crash. Keys go to the field only while
 * it has the focus (it takes it when the window opens, and on a click), so
 * the rail's arrow keys and the room's walk keys are left alone otherwise.
 * The best score is kept in this browser. The tube in the room shows the
 * game too.
 */

import { AMBER } from './crtDeskScreen';
import type { CrtScreenSurface } from './crtDeskScreen';
import { SNAKE_H, SNAKE_W, newSnakeGame, stepSnake, turnSnake, type Dir, type SnakeGame } from './crtSnake';
import { drawPixelText } from './pixelFont';

export interface CrtGamesDeps {
  /** The picture changed: paint the tube again. */
  onPicture(): void;
}

export interface CrtGamesApp {
  /** Esc: a running game pauses (true); otherwise false, and the desk goes on. */
  escape(): boolean;
  unmount(): void;
}

type Phase = 'ready' | 'playing' | 'paused' | 'over';

const BEST_KEY = 'ssf-desk-snake-best';
/** Canvas pixels a cell on the big screen (CSS scales the canvas up crisp). */
const CELL = 8;

function readBest(): number {
  try {
    const n = Number(globalThis.localStorage?.getItem(BEST_KEY) ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function writeBest(n: number): void {
  try {
    globalThis.localStorage?.setItem(BEST_KEY, String(n));
  } catch {
    // Storage blocked: the best lasts this visit.
  }
}

const KEY_DIR: Record<string, Dir> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right',
};

// ── Styles ───────────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-games-styles';
const CSS = `
/* The app measures its own width (crtg-box) so it lays out the same on the
   glass in the room, over the whole window and on a phone-wide window. */
.crtg-box { container-type: inline-size; height: 100%; min-height: 0; }
.crtg { display: flex; gap: 22px; height: 100%; min-height: 0; }
.crtg-list { flex: none; width: 190px; display: flex; flex-direction: column; gap: 10px; }
.crtg-list .crtd-btn { text-align: left; }
.crtg-list .crtd-btn.on { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; }
.crtg-play { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 10px; align-items: center; }
.crtg-field { position: relative; flex: 1; min-height: 0; width: 100%; display: flex; align-items: center; justify-content: center; outline: none; cursor: pointer; }
.crtg-field canvas { image-rendering: pixelated; border: 2px solid ${AMBER.mid}; }
.crtg-field:focus-visible canvas { border-color: ${AMBER.white}; }
.crtg-line { display: flex; gap: 28px; flex: none; }
.crtg-help { flex: none; font-size: 10px; color: ${AMBER.mid}; }
/* Too narrow for the list beside the field: the games go above it in one
   short row (the window's title already says GAMES), the score line smaller,
   so the field keeps what height there is. */
@container (max-width: 400px) {
  .crtg { flex-direction: column; gap: 8px; }
  .crtg-list { width: auto; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .crtg-list > div { display: none; }
  .crtg-list .crtd-btn { font-size: 16px; padding: 2px 10px; }
  .crtg-play { gap: 6px; }
  .crtg-line { flex-wrap: wrap; justify-content: center; gap: 2px 14px; font-size: 16px; white-space: nowrap; }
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

// ── Drawing (the big screen's canvas and the tube share it) ─────────────────

const shown: { game: SnakeGame | null; phase: Phase; best: number; blink: boolean } = {
  game: null,
  phase: 'ready',
  best: 0,
  blink: true,
};

/** The field, `cell` pixels a cell, with its top-left at (x, y). */
function drawField(ctx: CrtScreenSurface, x: number, y: number, cell: number): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = AMBER.black;
  ctx.fillRect(x, y, SNAKE_W * cell, SNAKE_H * cell);
  const g = shown.game;
  if (!g) return;
  // A faint dot at every other cell, as on an old screen's grid.
  ctx.fillStyle = AMBER.deep;
  for (let gy = 1; gy < SNAKE_H; gy += 2) {
    for (let gx = 1; gx < SNAKE_W; gx += 2) ctx.fillRect(x + gx * cell + Math.floor(cell / 2), y + gy * cell + Math.floor(cell / 2), 1, 1);
  }
  const gap = cell >= 6 ? 1 : 0;
  if (shown.blink || shown.phase !== 'playing') {
    ctx.fillStyle = AMBER.white;
    const f = g.food;
    const c = Math.max(1, Math.floor(cell / 3));
    ctx.fillRect(x + f.x * cell + c, y + f.y * cell, cell - 2 * c, cell);
    ctx.fillRect(x + f.x * cell, y + f.y * cell + c, cell, cell - 2 * c);
  }
  g.body.forEach((b, i) => {
    ctx.fillStyle = i === 0 ? AMBER.white : g.over ? AMBER.mid : AMBER.hot;
    ctx.fillRect(x + b.x * cell + gap, y + b.y * cell + gap, cell - 2 * gap, cell - 2 * gap);
  });
}

function phaseLine(): string {
  switch (shown.phase) {
    case 'ready': return 'SPACE TO START';
    case 'paused': return 'PAUSED · SPACE';
    case 'over': return 'CRASHED · ENTER';
    default: return '';
  }
}

/** GAMES on the desk's tube in the room. */
export function paintGamesOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const cell = Math.max(2, Math.floor(Math.min((rect.w - 4) / SNAKE_W, (rect.h - 14) / SNAKE_H)));
  const fw = SNAKE_W * cell;
  const fx = rect.x + Math.floor((rect.w - fw) / 2);
  const fy = rect.y + 2;
  drawField(ctx, fx, fy, cell);
  const score = `SNAKE ${shown.game?.score ?? 0}  BEST ${shown.best}`;
  drawPixelText(ctx, score, rect.x + 3, fy + SNAKE_H * cell + 2, AMBER.hot);
  const line = phaseLine();
  if (line) drawPixelText(ctx, line, fx + Math.floor((fw - line.length * 6) / 2), fy + Math.floor((SNAKE_H * cell) / 2) - 4, AMBER.white);
}

// ── The window ───────────────────────────────────────────────────────────────

/**
 * How big to draw the field in a space of `w` × `h` screen pixels: at the
 * usual CELL canvas pixels a cell, scaled up by the largest whole number that
 * fits (`k`); where not even that fits (the glass at its narrowest, a
 * phone-wide window), fewer canvas pixels a cell, one to one, so the cells
 * stay square and crisp (never under 2, which a field with no room at all
 * gets too).
 */
export function snakeFit(w: number, h: number): { cell: number; k: number } {
  if (!(w > 0 && h > 0)) return { cell: 2, k: 1 };
  const k = Math.floor(Math.min(w / (SNAKE_W * CELL), h / (SNAKE_H * CELL)));
  if (k >= 1) return { cell: CELL, k };
  return { cell: Math.max(2, Math.floor(Math.min(w / SNAKE_W, h / SNAKE_H))), k: 1 };
}

export function mountCrtGames(host: HTMLElement, deps: CrtGamesDeps): CrtGamesApp {
  ensureStyles();
  host.classList.remove('slot');
  let gone = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let blinkTimer: ReturnType<typeof setInterval> | null = null;
  shown.game = newSnakeGame();
  shown.phase = 'ready';
  shown.best = readBest();

  const wrap = el('div', 'crtg');
  const list = el('div', 'crtg-list');
  list.append(el('div', 'crtd-dim', 'GAMES'));
  const snakeBtn = el('button', 'crtd-btn on', '▸ SNAKE');
  snakeBtn.type = 'button';
  snakeBtn.addEventListener('click', () => field.focus({ preventScroll: true }));
  list.append(snakeBtn, el('div', 'crtd-p crtd-dim', 'More games come later.'));

  const play = el('div', 'crtg-play');
  const field = el('div', 'crtg-field');
  field.tabIndex = 0;
  field.setAttribute('role', 'application');
  field.setAttribute('aria-label', 'Snake: arrows or WASD steer, space starts and pauses');
  const canvas = el('canvas');
  canvas.width = SNAKE_W * CELL;
  canvas.height = SNAKE_H * CELL;
  const ctx = canvas.getContext('2d');
  field.append(canvas);
  const line = el('div', 'crtg-line');
  const scoreEl = el('span', '');
  const bestEl = el('span', 'crtd-dim');
  const stateEl = el('span', 'crtd-blink');
  line.append(scoreEl, bestEl, stateEl);
  const help = el('div', 'crtg-help', 'ARROWS OR WASD STEER · SPACE START / PAUSE · ENTER NEW GAME · ESC BACK');
  play.append(field, line, help);
  wrap.append(list, play);
  const box = el('div', 'crtg-box');
  box.append(wrap);
  host.append(box);

  // The field as big as the window lets it be (snakeFit): the cells stay
  // square, and in a small window they are drawn smaller, not squeezed.
  let cell = CELL;
  const fit = () => {
    // Not shown (the window hidden): nothing to measure until it is again.
    if (!field.offsetParent) return;
    const f = snakeFit(field.clientWidth - 4, field.clientHeight - 4);
    if (f.cell !== cell) {
      cell = f.cell;
      canvas.width = SNAKE_W * cell;
      canvas.height = SNAKE_H * cell;
      if (ctx) drawField(ctx, 0, 0, cell);
    }
    canvas.style.width = `${canvas.width * f.k}px`;
    canvas.style.height = `${canvas.height * f.k}px`;
  };
  const sizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
  sizer?.observe(field);

  const draw = () => {
    if (ctx) drawField(ctx, 0, 0, cell);
    const g = shown.game!;
    scoreEl.textContent = `SCORE ${g.score}`;
    bestEl.textContent = `BEST ${shown.best}`;
    stateEl.textContent = phaseLine();
    deps.onPicture();
  };

  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const tick = () => {
    timer = null;
    if (gone || shown.phase !== 'playing') return;
    const g = shown.game!;
    stepSnake(g);
    if (g.score > shown.best) {
      shown.best = g.score;
      writeBest(g.score);
    }
    if (g.over) shown.phase = 'over';
    else timer = setTimeout(tick, g.stepMs);
    draw();
  };

  const start = () => {
    if (shown.phase === 'over' || shown.phase === 'ready') {
      if (shown.phase === 'over') shown.game = newSnakeGame();
      shown.phase = 'playing';
    } else if (shown.phase === 'paused') shown.phase = 'playing';
    stopTimer();
    timer = setTimeout(tick, shown.game!.stepMs);
    draw();
  };

  const pause = () => {
    if (shown.phase !== 'playing') return;
    shown.phase = 'paused';
    stopTimer();
    draw();
  };

  field.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const dir = KEY_DIR[e.key];
    if (dir) {
      e.preventDefault();
      e.stopPropagation();
      if (shown.phase === 'over') return;
      turnSnake(shown.game!, dir);
      if (shown.phase !== 'playing') start();
      return;
    }
    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      e.stopPropagation();
      if (shown.phase === 'playing') pause();
      else start();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (shown.phase !== 'playing') start();
    }
  });
  // A click on the field takes the keys (and starts a game waiting to).
  field.addEventListener('click', () => {
    field.focus({ preventScroll: true });
    if (shown.phase === 'ready') start();
  });
  // The keys left for somewhere else: the game waits.
  field.addEventListener('blur', () => pause());

  blinkTimer = setInterval(() => {
    shown.blink = !shown.blink;
    draw();
  }, 400);

  fit();
  draw();
  field.focus({ preventScroll: true });

  return {
    escape() {
      if (shown.phase !== 'playing') return false;
      pause();
      return true;
    },
    unmount() {
      gone = true;
      sizer?.disconnect();
      stopTimer();
      if (blinkTimer) clearInterval(blinkTimer);
      blinkTimer = null;
      if (shown.phase === 'playing') shown.phase = 'paused';
      box.remove();
    },
  };
}
