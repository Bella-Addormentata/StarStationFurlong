import { describe, expect, it } from 'vitest';
import { SNAKE_H, SNAKE_STEP_START, SNAKE_W, newSnakeGame, placeFood, stepSnake, turnSnake } from './crtSnake';

const zero = () => 0;

describe('snake', () => {
  it('starts four long in the middle, heading right, food on a free cell', () => {
    const g = newSnakeGame(zero);
    expect(g.body).toHaveLength(4);
    expect(g.dir).toBe('right');
    expect(g.stepMs).toBe(SNAKE_STEP_START);
    expect(g.body.some((c) => c.x === g.food.x && c.y === g.food.y)).toBe(false);
  });

  it('moves one cell a step and keeps its length', () => {
    const g = newSnakeGame(zero);
    g.food = { x: 0, y: 0 };
    const head = { ...g.body[0]! };
    expect(stepSnake(g, zero)).toBe('moved');
    expect(g.body[0]).toEqual({ x: head.x + 1, y: head.y });
    expect(g.body).toHaveLength(4);
  });

  it('ignores a turn straight back, takes two quick turns in order', () => {
    const g = newSnakeGame(zero);
    g.food = { x: 0, y: 0 };
    turnSnake(g, 'left');
    expect(g.queue).toEqual([]);
    turnSnake(g, 'up');
    turnSnake(g, 'left');
    expect(g.queue).toEqual(['up', 'left']);
    const head = { ...g.body[0]! };
    stepSnake(g, zero);
    stepSnake(g, zero);
    expect(g.body[0]).toEqual({ x: head.x - 1, y: head.y - 1 });
  });

  it('eats, grows one longer and scores', () => {
    const g = newSnakeGame(zero);
    const head = g.body[0]!;
    g.food = { x: head.x + 1, y: head.y };
    expect(stepSnake(g, zero)).toBe('ate');
    expect(g.score).toBe(1);
    stepSnake(g, zero);
    expect(g.body).toHaveLength(5);
  });

  it('speeds up every fifth pellet', () => {
    const g = newSnakeGame(zero);
    for (let i = 0; i < 5; i++) {
      const h = g.body[0]!;
      g.food = { x: h.x + 1, y: h.y };
      stepSnake(g, zero);
    }
    expect(g.score).toBe(5);
    expect(g.stepMs).toBeLessThan(SNAKE_STEP_START);
  });

  it('dies at the wall', () => {
    const g = newSnakeGame(zero);
    g.food = { x: 0, y: 0 };
    let r = 'moved';
    for (let i = 0; i < SNAKE_W && r !== 'died'; i++) r = stepSnake(g, zero);
    expect(r).toBe('died');
    expect(g.over).toBe(true);
    expect(g.body[0]!.x).toBe(SNAKE_W - 1);
  });

  it('dies running into itself', () => {
    const g = newSnakeGame(zero);
    g.food = { x: 0, y: 0 };
    g.body = [{ x: 5, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 6 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }];
    g.dir = 'up';
    turnSnake(g, 'right');
    g.queue = ['down'];
    g.dir = 'right';
    // Heading down from (5,5) lands on (5,6), its own body.
    expect(stepSnake(g, zero)).toBe('died');
  });

  it('may follow its own tail, which moves away', () => {
    const g = newSnakeGame(zero);
    g.food = { x: 0, y: 0 };
    g.body = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }];
    g.dir = 'left';
    expect(stepSnake(g, zero)).toBe('moved');
  });

  it('puts food only on free cells', () => {
    const body = [];
    for (let y = 0; y < SNAKE_H; y++) for (let x = 0; x < SNAKE_W; x++) if (!(x === 7 && y === 3)) body.push({ x, y });
    expect(placeFood(body, () => 0.99)).toEqual({ x: 7, y: 3 });
    body.push({ x: 7, y: 3 });
    expect(placeFood(body, zero)).toBeNull();
  });
});
