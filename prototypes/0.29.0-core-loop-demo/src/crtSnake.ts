/**
 * 🐍 SNAKE for the computer desk's GAMES (Dorkmo 2026-12-19: "maybe we need a
 * button for games on the space-dos computer. can we make a basic snake style
 * game?").
 *
 * The old game everyone knows, in the desk's own amber: steer a line round a
 * walled field, eat the pellets, grow one longer each time, and don't run
 * into a wall or yourself. It speeds up a little every fifth pellet.
 *
 * Pure rules (crtSnake.test.ts); crtGamesApp.ts draws it and takes the keys.
 */

export const SNAKE_W = 32;
export const SNAKE_H = 20;
/** Milliseconds a step, at the start and at its fastest. */
export const SNAKE_STEP_START = 150;
export const SNAKE_STEP_MIN = 70;

export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Cell { x: number; y: number }

export interface SnakeGame {
  /** Head first. */
  body: Cell[];
  dir: Dir;
  /** Turns pressed and not yet taken, at most two (so a quick double turn works). */
  queue: Dir[];
  food: Cell;
  score: number;
  /** Segments still to add, one a step. */
  grow: number;
  over: boolean;
  /** Milliseconds a step, now. */
  stepMs: number;
}

const DELTA: Record<Dir, Cell> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

/** A pellet on a free cell, or null when the snake fills the field. */
export function placeFood(body: readonly Cell[], rand: () => number): Cell | null {
  const taken = new Set(body.map((c) => c.y * SNAKE_W + c.x));
  const free = SNAKE_W * SNAKE_H - taken.size;
  if (free <= 0) return null;
  let k = Math.floor(rand() * free);
  for (let i = 0; i < SNAKE_W * SNAKE_H; i++) {
    if (taken.has(i)) continue;
    if (k-- === 0) return { x: i % SNAKE_W, y: Math.floor(i / SNAKE_W) };
  }
  return null;
}

/** A new game: four long in the middle, heading right. */
export function newSnakeGame(rand: () => number = Math.random): SnakeGame {
  const y = Math.floor(SNAKE_H / 2);
  const x = Math.floor(SNAKE_W / 2) - 4;
  const body = [3, 2, 1, 0].map((i) => ({ x: x + i, y }));
  return { body, dir: 'right', queue: [], food: placeFood(body, rand) ?? { x: 0, y: 0 }, score: 0, grow: 0, over: false, stepMs: SNAKE_STEP_START };
}

/** Steer. A turn straight back is ignored, as is a repeat of the last one. */
export function turnSnake(g: SnakeGame, d: Dir): void {
  if (g.over) return;
  const last = g.queue.length > 0 ? g.queue[g.queue.length - 1]! : g.dir;
  if (d === last || d === OPPOSITE[last]) return;
  if (g.queue.length < 2) g.queue.push(d);
}

/** One step. Returns what happened: 'ate', 'died' or 'moved'. */
export function stepSnake(g: SnakeGame, rand: () => number = Math.random): 'ate' | 'died' | 'moved' {
  if (g.over) return 'died';
  const next = g.queue.shift();
  if (next) g.dir = next;
  const d = DELTA[g.dir];
  const head = g.body[0]!;
  const to = { x: head.x + d.x, y: head.y + d.y };
  if (to.x < 0 || to.y < 0 || to.x >= SNAKE_W || to.y >= SNAKE_H) {
    g.over = true;
    return 'died';
  }
  // The tail moves out of the way this step unless the snake is growing.
  const checked = g.grow > 0 ? g.body : g.body.slice(0, -1);
  if (checked.some((c) => c.x === to.x && c.y === to.y)) {
    g.over = true;
    return 'died';
  }
  g.body.unshift(to);
  if (g.grow > 0) g.grow--;
  else g.body.pop();
  if (to.x === g.food.x && to.y === g.food.y) {
    g.score++;
    g.grow++;
    if (g.score % 5 === 0) g.stepMs = Math.max(SNAKE_STEP_MIN, g.stepMs - 12);
    const food = placeFood(g.body, rand);
    if (!food) {
      // The field is full: nothing left to eat, and nowhere to go.
      g.over = true;
      return 'ate';
    }
    g.food = food;
    return 'ate';
  }
  return 'moved';
}
