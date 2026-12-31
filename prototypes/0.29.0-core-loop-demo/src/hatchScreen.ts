/**
 * 📺 What the two screens of an AIRLOCK HATCH show (Dorkmo, 2026-12-31: "Can we move the air Lock's menu onto a room module type screen so
 * that we don't have to have a pop up menu. Do we need a screen on the outside too?"): one on the wall beside the hatch, and one on the
 * hull outside, for whoever is out there. They say no more than it takes ("We can get rid of some of the menu's wordyness and just display
 * the basic info").
 *
 * How much air there is, whether the inner doors and the hatch are open, and who is outside is on both all the time, for everybody. Who is
 * at one sets the pumps there, and picks the rope, the hose or neither: inside before they go out, outside for as long as they are there.
 *
 * The layout, the painters, and the same in words. hatchUI.ts and walkSession.ts do what is pressed. Pinned by hatchScreen.test.ts.
 */

import { ENOUGH, LINES, MOST_LOCK, type Line, type NotPumped, type Phase } from './airlock';
import type { HatchNow } from './hatchState';
import { INK, type MachineScreen } from './machineScreen';
import { paintButton, type AtScreen, type ScreenButton } from './screenButtons';
import { REACH } from './spacewalk';
import { minutesWords } from './suit';

/** Its canvas: upright, as there is room beside the door. */
export const HATCH_SCREEN = { w: 400, h: 540, sharp: 2 } as const;
const { w: W, h: H } = HATCH_SCREEN;
const PAD = 16;
const WIDE = W - 2 * PAD;

/** Set the pumps, pick a line, go outside, or come in. */
export type HatchAct = 'out' | 'in' | `line:${Line}` | 'go' | 'home';
export type HatchButton = ScreenButton<HatchAct>;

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
    line: Line;
  } | null;
}

// ── Its words ────────────────────────────────────────────────────────────────

/** Why the pumps don't run. */
export function notPumpedWords(why: NotPumped): string {
  if (typeof why === 'object') return `NO SUIT ON: ${why.without.map((name) => name || 'YOU').join(', ')}`.toUpperCase();
  return { big: `MODULE TOO BIG: ${Math.floor(MOST_LOCK)} × ${Math.floor(MOST_LOCK)} M AT MOST`, vat: 'NOT WITH A CLONE VAT IN HERE', power: 'TOO LITTLE POWER', coming: 'ONE MOMENT' }[why];
}
export const LINE_WORDS: Readonly<Record<Line, { name: string; far: string }>> = {
  rope: { name: 'TETHER', far: `${REACH.rope} m` }, hose: { name: 'AIR HOSE', far: `${REACH.hose} m` }, free: { name: 'FREE', far: `${REACH.free} m` },
};

/** Why the pumps can't take the air out, or ''. */
function whyFull({ phase, never, at }: HatchView): string {
  const why = (phase === 'air' || phase === 'filling' ? at?.whyNot : null) ?? (phase === 'air' ? never : null);
  return why ? notPumpedWords(why) : '';
}
/** How long they still take, or ''. */
const timeWords = ({ phase, left }: HatchNow): string => (phase === 'pumping' || phase === 'filling' ? `${left} S TO GO` : '');
/** Why one can't go out on the line that is picked, or null. */
function whyNotOut({ at }: HatchView): string | null {
  const { suit, arms, away, line } = at!;
  return away === 'moon' ? 'NOT ON THE MOON' : away === 'flying' ? 'SHIP IS FLYING' : suit!.gas <= 0 && line === 'free' ? 'NO FUEL' : arms ? 'ARMS ARE FULL' : null;
}
const airWords = (air: number): string => (Number.isFinite(air) ? minutesWords(air).replace(/ min.*/, ' min') : 'on hose').toUpperCase();
const doorsWords = ({ phase, air }: HatchNow): readonly [inner: boolean, hatch: boolean] => [air >= ENOUGH, phase === 'space'];
/** Do they pick how they go out, or are held out there? */
const picksLine = ({ phase, isOutside, at }: HatchView): boolean => at !== null && at.suit !== null && (isOutside || phase === 'space');

/** All of it, for who doesn't see it. */
export function hatchWords(view: HatchView, focus: HatchAct | null): string {
  const [inner, hatch] = doorsWords(view);
  const { at, others } = view;
  const button = hatchButtons(view).find(({ act }) => act === focus);
  return [
    `Air ${Math.round(view.air * 100)}%`, `inner doors ${inner ? 'open' : 'locked'}`, `hatch ${hatch ? 'open' : 'shut'}`, timeWords(view), whyFull(view),
    ...(picksLine(view) ? [`suit air ${airWords(at!.suit!.air)}`, `fuel ${Math.round(at!.suit!.gas * 100)}%`, `on: ${LINE_WORDS[at!.line].name}`, (!view.isOutside && whyNotOut(view)) || ''] : []),
    others.length > 0 ? `outside: ${others.join(', ')}` : '', button ? `selected: ${button.label}` : '',
  ].filter(Boolean).join(', ');
}

// ── What is on it ────────────────────────────────────────────────────────────

const [AIR_Y, TILES_Y, PUMP_Y, STATUS_Y, SUIT_Y, LINES_Y, GO_Y, FOOT_Y] = [58, 156, 216, 292, 292, 326, 408, 508];

export function hatchButtons(view: HatchView): HatchButton[] {
  const { phase, never, isOutside, at } = view;
  if (!at) return [];
  const full = phase === 'air' || phase === 'filling';
  const why = picksLine(view) && !isOutside ? whyNotOut(view) : null;
  return [
    ...(never && phase === 'air' ? [] : [{ act: full ? 'out' : 'in', label: !full ? 'LET AIR IN' : isOutside && at.whyNot ? notPumpedWords(at.whyNot) : 'PUMP AIR OUT', live: !full || !at.whyNot, x: PAD, y: PUMP_Y, w: WIDE, h: 54 } satisfies HatchButton]),
    ...(picksLine(view) ? LINES.map((one, i): HatchButton => ({ act: `line:${one}`, label: LINE_WORDS[one].name, live: true, on: one === at.line, x: PAD + (i * (WIDE + 8)) / 3, y: LINES_Y, w: (WIDE + 8) / 3 - 8, h: 64 })) : []),
    ...(isOutside ? [{ act: 'home', label: 'GO IN', live: true, x: PAD, y: GO_Y, w: WIDE, h: 72 } satisfies HatchButton]
      : picksLine(view) ? [{ act: 'go', label: why ?? 'GO OUTSIDE', live: !why, x: PAD, y: GO_Y, w: WIDE, h: 72 } satisfies HatchButton] : []),
  ];
}
/** Where the arrow keys begin. */
export const isFirstAct = (act: HatchAct): boolean => act === 'go' || act === 'out';

const RED = '#ff7a5c';
const PHASES: Readonly<Record<Phase, { name: string; css: string }>> = {
  air: { name: 'FULL OF AIR', css: INK.good }, pumping: { name: 'PUMPING OUT', css: INK.amber }, space: { name: 'OPEN TO SPACE', css: RED }, filling: { name: 'FILLING UP', css: INK.amber },
};

function paintTile(c2d: CanvasRenderingContext2D, name: string, says: string, css: string, x: number): void {
  const w = (WIDE - 8) / 2;
  c2d.fillStyle = INK.panel;
  c2d.fillRect(x, TILES_Y, w, 46);
  c2d.fillStyle = css;
  c2d.fillRect(x, TILES_Y, 5, 46);
  c2d.textAlign = 'left';
  c2d.fillStyle = INK.dim;
  c2d.font = '13px monospace';
  c2d.fillText(name, x + 14, TILES_Y + 13);
  c2d.fillStyle = css;
  c2d.font = 'bold 19px monospace';
  c2d.fillText(says, x + 14, TILES_Y + 32);
}

/** The airlock from the side, with the air in it: its inner door at the left, and space at the right. */
function paintModule(c2d: CanvasRenderingContext2D, view: HatchNow): void {
  const [x, y, w, h] = [70, 330, 232, 140];
  const [inner, hatch] = doorsWords(view);
  c2d.fillStyle = '#070b16';
  c2d.fillRect(PAD, y - 12, WIDE, h + 24);
  c2d.fillStyle = INK.dim;
  for (const [sx, sy] of [[326, 334], [352, 358], [338, 400], [366, 424], [320, 448], [372, 328], [348, 440]]) c2d.fillRect(sx, sy, 2, 2);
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
  door(x, inner, inner ? INK.good : RED);
  door(x + w, hatch, hatch ? RED : INK.good);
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

export function paintHatch(c2d: CanvasRenderingContext2D, view: HatchView, at: AtScreen<HatchAct> = { hover: null, focus: null }): void {
  const { phase, air, never, isOutside, others } = view;
  const { name, css } = never && phase === 'air' ? { name: 'NO AIRLOCK', css: INK.dim } : PHASES[phase];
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
  c2d.font = 'bold 16px monospace';
  c2d.fillText(name, W - PAD, 23);

  // The air, to be read from across the room.
  c2d.textAlign = 'left';
  c2d.fillStyle = INK.dim;
  c2d.font = '16px monospace';
  const time = timeWords(view);
  c2d.fillText(isOutside ? 'AIR INSIDE' : 'AIR', PAD, AIR_Y + (time ? 14 : 28));
  c2d.fillStyle = INK.bright;
  c2d.font = 'bold 18px monospace';
  c2d.fillText(time, PAD, AIR_Y + 38);
  c2d.textAlign = 'right';
  c2d.fillStyle = css;
  c2d.font = 'bold 52px monospace';
  c2d.fillText(`${Math.round(air * 100)}%`, W - PAD, AIR_Y + 26);
  c2d.fillStyle = INK.panel;
  c2d.fillRect(PAD, AIR_Y + 58, WIDE, 24);
  c2d.fillStyle = css;
  c2d.fillRect(PAD, AIR_Y + 58, WIDE * air, 24);
  c2d.strokeStyle = INK.faint;
  c2d.lineWidth = 2;
  c2d.strokeRect(PAD, AIR_Y + 58, WIDE, 24);
  const [inner, hatch] = doorsWords(view);
  paintTile(c2d, 'INNER DOORS', inner ? 'OPEN' : 'LOCKED', inner ? INK.good : RED, PAD);
  paintTile(c2d, 'HATCH', hatch ? 'OPEN' : 'SHUT', hatch ? RED : INK.good, PAD + (WIDE + 8) / 2);
  for (const b of hatchButtons(view)) {
    const isLine = b.act.startsWith('line');
    paintButton(c2d, b, at, isLine ? 0 : 24);
    if (!isLine) continue;
    const { name, far } = LINE_WORDS[b.act.slice(5) as Line];
    c2d.textAlign = 'center';
    c2d.fillStyle = b.on ? INK.good : INK.bright;
    c2d.font = 'bold 18px monospace';
    c2d.fillText(name, b.x + b.w / 2, b.y + 22, b.w - 8);
    c2d.fillStyle = INK.dim;
    c2d.font = '15px monospace';
    c2d.fillText(far, b.x + b.w / 2, b.y + 46);
  }
  // (While the pumps run there is time, and the picture of it goes on.)
  if (picksLine(view)) {
    const { air: suitAir, gas } = view.at!.suit!;
    c2d.font = 'bold 18px monospace';
    c2d.textAlign = 'left';
    c2d.fillStyle = suitAir > 60 ? INK.good : RED;
    c2d.fillText(`SUIT ${airWords(suitAir)}`, PAD, SUIT_Y + 14);
    c2d.textAlign = 'right';
    c2d.fillStyle = gas > 0.1 ? INK.good : RED;
    c2d.fillText(`FUEL ${Math.round(gas * 100)}%`, W - PAD, SUIT_Y + 14);
  } else if (!isOutside || !view.at) paintModule(c2d, view);
  // (Outside the button says it.)
  if (!isOutside || !view.at) {
    c2d.textAlign = 'left';
    c2d.fillStyle = RED;
    c2d.font = 'bold 18px monospace';
    c2d.fillText(picksLine(view) ? '' : whyFull(view), PAD, STATUS_Y + 4, WIDE);
  }

  c2d.textAlign = 'center';
  c2d.font = 'bold 20px monospace';
  c2d.fillStyle = others.length > 0 ? INK.amber : INK.dim;
  const foot = others.length > 0 ? `OUTSIDE: ${others.join(', ')}`.toUpperCase() : '';
  c2d.fillText(foot, W / 2, FOOT_Y, WIDE);
}

/** A screen of a hatch, and whether somebody is at it on this game: then what they do paints it. */
export interface HatchDesk {
  readonly screen: MachineScreen;
  isUsed: boolean;
  painted?: string;
}
/** Every frame: with nobody at it here it says how it stands, for everybody. */
export function tendDesk(desk: HatchDesk, says: HatchNow, isOutside: boolean): void {
  const now = desk.isUsed ? '' : JSON.stringify([says.phase, Math.round(says.air * 100), says.left, says.never, says.others]);
  if (now === desk.painted) return;
  desk.painted = now;
  if (now) desk.screen.paint((c2d) => paintHatch(c2d, { ...says, isOutside, at: null }));
}
