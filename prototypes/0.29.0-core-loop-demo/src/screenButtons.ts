/**
 * 🖱️ Buttons on a machine's own screen (machineScreen.ts): which of them is at a point, which one an arrow key goes to, and how they look.
 *
 * Pinned by spinScreen.test.ts and hatchScreen.test.ts.
 */

import { INK } from './machineScreen';

export interface ScreenButton<A extends string = string> {
  act: A;
  label: string;
  /** Can it be pressed? */
  live: boolean;
  /** It is the one that is chosen. */
  on?: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The button under the pointer, and the keyboard's. */
export interface AtScreen<A extends string = string> { hover: A | null; focus: A | null }

export type Way = 'left' | 'right' | 'up' | 'down';
export const WAYS: Readonly<Record<string, Way>> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/** The button at a point of the screen, whether it can be pressed or not, or null. */
export const buttonAt = <A extends string>(buttons: readonly ScreenButton<A>[], x: number, y: number): ScreenButton<A> | null =>
  buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ?? null;

/** An arrow key between the buttons that can be pressed: the nearest one that way. From nowhere it goes to one that `isFirst`. */
export function nextButton<A extends string>(buttons: readonly ScreenButton<A>[], from: A | null, key: Way, isFirst: (act: A) => boolean = () => true): A | null {
  const live = buttons.filter((b) => b.live);
  const here = live.find((b) => b.act === from);
  if (!here) return (live.find((b) => isFirst(b.act)) ?? live[0])?.act ?? null;
  const middle = (b: ScreenButton<A>): [number, number] => [b.x + b.w / 2, b.y + b.h / 2];
  const [x, y] = middle(here);
  const upright = key === 'up' || key === 'down';
  const ahead = (b: ScreenButton<A>): number => { const [bx, by] = middle(b); return { left: x - bx, right: bx - x, up: y - by, down: by - y }[key]; };
  const aside = (b: ScreenButton<A>): number => { const [bx, by] = middle(b); return Math.abs(upright ? bx - x : by - y); };
  const there = live.filter((b) => ahead(b) > 4 && (upright || aside(b) < 20)).sort((a, b) => ahead(a) + 0.4 * aside(a) - ahead(b) - 0.4 * aside(b));
  return (there[0] ?? here).act;
}

/** Its label is so high; 0 for none. */
export function paintButton<A extends string>(c2d: CanvasRenderingContext2D, b: ScreenButton<A>, { hover, focus }: AtScreen<A>, text: number): void {
  const lit = b.live && (hover === b.act || focus === b.act);
  c2d.fillStyle = b.on ? 'rgba(123,228,149,0.2)' : b.live ? (lit ? 'rgba(255,180,84,0.42)' : 'rgba(255,180,84,0.14)') : 'rgba(255,255,255,0.03)';
  c2d.fillRect(b.x, b.y, b.w, b.h);
  c2d.lineWidth = focus === b.act && b.live ? 4 : 2;
  c2d.strokeStyle = b.on ? INK.good : b.live ? INK.amber : INK.faint;
  c2d.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
  if (text === 0) return;
  c2d.textAlign = 'center';
  c2d.fillStyle = b.live ? INK.bright : INK.faint;
  c2d.font = `bold ${text}px monospace`;
  c2d.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1, b.w - 8);
}
