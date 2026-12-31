/**
 * 📺 What the two screens of an AIRLOCK HATCH show, one on the wall beside the hatch and one on the hull outside (Dorkmo, 2026-12-31: "Can we
 * move the air Lock's menu onto a room module type screen so that we don't have to have a pop up menu", "just display the basic info", and
 * then "can we get rid of some of the buttons on the screen so it is just a display on info without buttons?"): how much air there is,
 * whether the inner doors and the hatch are open, who is outside, and for whoever is at it how their suit is and which line they are on.
 *
 * What is worked there are a lever, a valve and the ends of the lines (hatchParts.ts): what each of them does now, or why it doesn't, is
 * here as well, and hatchUI.ts and walkSession.ts do it. Pinned by hatchScreen.test.ts.
 */

import type * as THREE from 'three';
import { ENOUGH, MOST_LOCK, type Line, type NotPumped, type Phase } from './airlock';
import { spotOf, type HatchPart } from './hatchParts';
import type { HatchNow } from './hatchState';
import { INK, type MachineScreen } from './machineScreen';
import type { ThingPart } from './partsUI';
import { REACH } from './spacewalk';
import { minutesWords } from './suit';

/** Its canvas: upright, as there is room beside the door. */
export const HATCH_SCREEN = { w: 400, h: 540, sharp: 2 } as const;
const { w: W, h: H } = HATCH_SCREEN;
const PAD = 16;
const WIDE = W - 2 * PAD;

export interface HatchView extends HatchNow {
  /** The one on the hull. */
  isOutside: boolean;
  /** What there is for who is at it, or null with nobody there. */
  at: {
    whyNot: NotPumped | null;
    /** The suit that they are in: how long its air lasts, s, and how full its cylinders are, 0 to 1; null for none. */
    suit: { air: number; gas: number } | null;
    /** Something is in their arms. */
    arms: boolean;
    /** The ship that it is in stands on the moon, or is flying. */
    away: 'moon' | 'flying' | null;
    /** What is clipped to them. */
    line: Line;
  } | null;
}

// ── Its words ────────────────────────────────────────────────────────────────

/** Why the pumps don't run. */
export function notPumpedWords(why: NotPumped): string {
  if (typeof why === 'object') return `NO SUIT ON: ${why.without.map((name) => name || 'YOU').join(', ')}`.toUpperCase();
  return { big: `MODULE TOO BIG: ${Math.floor(MOST_LOCK)} × ${Math.floor(MOST_LOCK)} M AT MOST`, vat: 'NOT WITH A CLONE VAT IN HERE', power: 'TOO LITTLE POWER', coming: 'ONE MOMENT' }[why];
}
export const LINE_WORDS: Readonly<Record<Line, string>> = { rope: `TETHER ${REACH.rope} m`, hose: `AIR HOSE ${REACH.hose} m`, free: 'NOT TIED ON' };

/** Why the pumps can't take the air out, or ''. */
function whyFull({ phase, never, at }: HatchView): string {
  const why = (phase === 'air' || phase === 'filling' ? at?.whyNot : null) ?? (phase === 'air' ? never : null);
  return why ? notPumpedWords(why) : '';
}
/** How long they still take, or ''. */
const timeWords = ({ phase, left }: HatchNow): string => (phase === 'pumping' || phase === 'filling' ? `${left} S TO GO` : '');
/** Why one can't go out as they are, or null. */
function whyNotOut({ open, at }: HatchView): string | null {
  const { suit, arms, away, line } = at!;
  if (!open) return 'IT IS SHUT';
  if (!suit) return 'NO SUIT ON';
  return away === 'moon' ? 'NOT ON THE MOON' : away === 'flying' ? 'SHIP IS FLYING' : suit.gas <= 0 && line === 'free' ? 'NO FUEL: TAKE A LINE' : arms ? 'ARMS ARE FULL' : null;
}
const airWords = (air: number): string => (Number.isFinite(air) ? minutesWords(air).replace(/ min.*/, ' min') : 'on hose').toUpperCase();

/** What the lever, the valve, the ends of the lines and the doorway do now. (With the hatch shut the lines are out of reach from inside.) */
export function hatchDoes(view: HatchView): ThingPart<HatchPart>[] {
  const { phase, open, isOutside, at } = view;
  if (!at) return [];
  const full = phase === 'air' || phase === 'filling';
  const part = (act: HatchPart, label: string, why: string | null): ThingPart<HatchPart> => ({ act, label, why, ...spotOf(act, isOutside) });
  return [
    part('lever', open ? 'SHUT THE HATCH' : 'OPEN THE HATCH', phase === 'space' ? null : phase === 'pumping' ? timeWords(view) : 'FIRST PUMP THE AIR OUT'),
    part('valve', full ? 'PUMP THE AIR OUT' : 'LET THE AIR IN', open ? 'FIRST SHUT THE HATCH' : full && at.whyNot ? notPumpedWords(at.whyNot) : null),
    ...(isOutside || open ? (['rope', 'hose'] as const).map((line) => (at.line === line
      ? part(line, `TAKE OFF THE ${line === 'rope' ? 'TETHER' : 'AIR HOSE'}`, isOutside && at.suit && at.suit.gas <= 0 ? 'NO FUEL' : null)
      : part(line, `CLIP ON THE ${LINE_WORDS[line]}`, at.suit ? null : 'NO SUIT ON'))) : []),
    isOutside ? part('door', 'GO IN', null) : part('door', at.line === 'free' && open ? 'GO OUTSIDE, NOT TIED ON' : 'GO OUTSIDE', whyNotOut(view)),
  ];
}
/** Where the arrow keys begin. */
export const isFirstPart = (view: HatchView) => (part: HatchPart): boolean => part === (view.open ? 'door' : view.phase === 'space' ? 'lever' : 'valve');

/** All of it, for who doesn't see it. */
export function hatchWords(view: HatchView, focus: HatchPart | null): string {
  const { at, others, air, open } = view;
  const part = hatchDoes(view).find(({ act }) => act === focus);
  return [
    `Air ${Math.round(air * 100)}%`, `inner doors ${air >= ENOUGH ? 'open' : 'locked'}`, `hatch ${open ? 'open' : 'shut'}`, timeWords(view), whyFull(view),
    ...(at?.suit ? [`suit air ${airWords(at.suit.air)}`, `fuel ${Math.round(at.suit.gas * 100)}%`, LINE_WORDS[at.line]] : []),
    others.length > 0 ? `outside: ${others.join(', ')}` : '', part ? `selected: ${part.label}${part.why ? `, ${part.why}` : ''}` : '',
  ].filter(Boolean).join(', ');
}

// ── What is on it ────────────────────────────────────────────────────────────

const [AIR_Y, TILES_Y, MODULE_Y, SUIT_Y, FOOT_Y] = [58, 158, 238, 402, 508];
const RED = '#ff7a5c';
const PHASES: Readonly<Record<Phase, { name: string; css: string }>> = {
  air: { name: 'FULL OF AIR', css: INK.good }, pumping: { name: 'PUMPING OUT', css: INK.amber }, space: { name: 'NO AIR', css: RED }, filling: { name: 'FILLING UP', css: INK.amber },
};

/** Two of these are beside each other. */
function paintTile(c2d: CanvasRenderingContext2D, name: string, says: string, css: string, x: number, y: number): void {
  const w = (WIDE - 8) / 2;
  c2d.fillStyle = INK.panel;
  c2d.fillRect(x, y, w, 58);
  c2d.fillStyle = css;
  c2d.fillRect(x, y, 6, 58);
  c2d.textAlign = 'left';
  c2d.fillStyle = INK.dim;
  c2d.font = '15px monospace';
  c2d.fillText(name, x + 16, y + 17, w - 22);
  c2d.fillStyle = css;
  c2d.font = 'bold 25px monospace';
  c2d.fillText(says, x + 16, y + 40, w - 22);
}

/** The airlock from the side, with the air in it: its inner door at the left, and space at the right. */
function paintModule(c2d: CanvasRenderingContext2D, view: HatchNow): void {
  const [x, y, w, h] = [70, MODULE_Y + 12, 232, 120];
  c2d.fillStyle = '#070b16';
  c2d.fillRect(PAD, y - 12, WIDE, h + 24);
  c2d.fillStyle = INK.dim;
  for (const [sx, sy] of [[326, 4], [352, 28], [338, 60], [366, 84], [320, 108], [372, -2], [348, 100]]) c2d.fillRect(sx, y + sy, 2, 2);
  // The rest of the station.
  c2d.fillStyle = INK.panel;
  c2d.fillRect(PAD, y + 20, x - PAD, h - 40);
  c2d.fillStyle = `rgba(127,208,255,${(0.08 + 0.34 * view.air).toFixed(3)})`;
  c2d.fillRect(x, y, w, h);
  c2d.strokeStyle = INK.dim;
  c2d.lineWidth = 5;
  c2d.strokeRect(x, y, w, h);
  // (A door that is open is a way through.)
  const door = (at: number, open: boolean, css: string): void => {
    c2d.fillStyle = open ? INK.bg : css;
    c2d.fillRect(at - 5, y + 30, 10, h - 34);
    if (!open) return;
    c2d.fillStyle = css;
    c2d.fillRect(at - 5, y + 24, 10, 8);
  };
  const inner = view.air >= ENOUGH;
  door(x, inner, inner ? INK.good : RED);
  door(x + w, view.open, view.open ? RED : INK.good);
  // Which way the air goes.
  if (view.phase !== 'pumping' && view.phase !== 'filling') return;
  const way = view.phase === 'pumping' ? -1 : 1;
  c2d.fillStyle = INK.amber;
  for (const ax of [128, 186, 244]) {
    c2d.beginPath();
    c2d.moveTo(ax - 12, y + h / 2 - way * 12);
    c2d.lineTo(ax + 12, y + h / 2 - way * 12);
    c2d.lineTo(ax, y + h / 2 + way * 12);
    c2d.closePath();
    c2d.fill();
  }
}

export function paintHatch(c2d: CanvasRenderingContext2D, view: HatchView): void {
  const { phase, air, never, open, isOutside, others, at } = view;
  const { name, css } = never && phase === 'air' ? { name: 'NO AIRLOCK', css: INK.dim } : open ? { name: 'OPEN TO SPACE', css: RED } : PHASES[phase];
  c2d.fillStyle = INK.bg;
  c2d.fillRect(0, 0, W, H);
  c2d.fillStyle = INK.panel;
  c2d.fillRect(0, 0, W, 44);
  c2d.fillStyle = css;
  c2d.fillRect(0, 44, W, 3);
  c2d.textBaseline = 'middle';
  c2d.textAlign = 'left';
  c2d.fillStyle = INK.amber;
  c2d.font = 'bold 24px monospace';
  c2d.fillText('AIRLOCK', PAD, 23);
  c2d.textAlign = 'right';
  c2d.fillStyle = css;
  c2d.font = 'bold 18px monospace';
  c2d.fillText(name, W - PAD, 23);

  // The air, to be read from across the room.
  c2d.textAlign = 'left';
  c2d.fillStyle = INK.dim;
  c2d.font = '18px monospace';
  const time = timeWords(view);
  c2d.fillText(isOutside ? 'AIR INSIDE' : 'AIR', PAD, AIR_Y + (time ? 14 : 28));
  c2d.fillStyle = INK.bright;
  c2d.font = 'bold 22px monospace';
  c2d.fillText(time, PAD, AIR_Y + 40);
  c2d.textAlign = 'right';
  c2d.fillStyle = css;
  c2d.font = 'bold 58px monospace';
  c2d.fillText(`${Math.round(air * 100)}%`, W - PAD, AIR_Y + 28);
  c2d.fillStyle = INK.panel;
  c2d.fillRect(PAD, AIR_Y + 62, WIDE, 26);
  c2d.fillStyle = css;
  c2d.fillRect(PAD, AIR_Y + 62, WIDE * air, 26);
  c2d.strokeStyle = INK.faint;
  c2d.lineWidth = 2;
  c2d.strokeRect(PAD, AIR_Y + 62, WIDE, 26);

  const [inner, right] = [air >= ENOUGH, PAD + (WIDE + 8) / 2];
  paintTile(c2d, 'INNER DOORS', inner ? 'OPEN' : 'LOCKED', inner ? INK.good : RED, PAD, TILES_Y);
  paintTile(c2d, 'HATCH', open ? 'OPEN' : 'SHUT', open ? RED : INK.good, right, TILES_Y);
  paintModule(c2d, view);

  // The suit of who is there. Without one, it is why the pumps don't run.
  const why = whyFull(view);
  if (at?.suit) {
    const { air: suitAir, gas } = at.suit;
    paintTile(c2d, 'SUIT AIR', airWords(suitAir), suitAir > 60 ? INK.good : RED, PAD, SUIT_Y);
    paintTile(c2d, 'FUEL', `${Math.round(gas * 100)}%`, gas > 0.1 ? INK.good : RED, right, SUIT_Y);
  }
  c2d.textAlign = 'center';
  c2d.font = 'bold 21px monospace';
  c2d.fillStyle = RED;
  if (why) c2d.fillText(why, W / 2, at?.suit ? 482 : 430, WIDE);
  else if (at?.suit) {
    c2d.fillStyle = at.line === 'free' ? INK.amber : INK.good;
    c2d.fillText(LINE_WORDS[at.line], W / 2, 482, WIDE);
  }
  c2d.fillStyle = INK.amber;
  c2d.fillText(others.length > 0 ? `OUTSIDE: ${others.join(', ')}`.toUpperCase() : '', W / 2, FOOT_Y + 5, WIDE);
}

/** A hatch as whoever is at it works it (hatchBuild.ts). */
export interface HatchDesk {
  readonly screen: MachineScreen;
  /** The part that a ray meets, null for something else of it, undefined for nothing. */
  pick(ray: THREE.Raycaster): HatchPart | null | undefined;
  /** They point at this one. */
  point(part: HatchPart | null): void;
  /** Somebody is at it on this game: then what they do paints it. */
  isUsed: boolean;
  /** What is clipped to them: that end doesn't hang on the pole. */
  line: Line;
  painted?: string;
}
/** Every frame: with nobody at it here it says how it stands, for everybody. */
export function tendDesk(desk: HatchDesk, says: HatchNow, isOutside: boolean): void {
  const now = desk.isUsed ? '' : JSON.stringify([says.phase, says.open, Math.round(says.air * 100), says.left, says.never, says.others]);
  if (now === desk.painted) return;
  desk.painted = now;
  if (now) desk.screen.paint((c2d) => paintHatch(c2d, { ...says, isOutside, at: null }));
}
