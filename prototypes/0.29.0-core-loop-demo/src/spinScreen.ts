/**
 * 📺 What the CRT of a SPINNING MACHINE shows (Dorkmo, 2026-12-31: "we can select different recepies from the screen and it
 * will display how much of each material has been inserted our of the required amount"): the recipe with a row for each
 * thing that it needs, the recipes to choose from, how far it is, and what came out.
 *
 * The layout, the hit test and the painters. spinningSession.ts drives it while a player is at the machine, on their own
 * game only; with nobody there it shows the same without the buttons (spinnerBuild.ts), so that everybody in the room sees
 * what is still missing.
 *
 * Pinned by spinScreen.test.ts.
 */

import { INK, SCREEN_H, SCREEN_W, paintFrame } from './machineScreen';
import { SPOOL_MS, isReady, partSpun } from './spinning';
import type { SpinnerState } from './spinnerState';
import { COTTON_YARNS, MOST_SPOOLS, STRETCHY_YARNS, STUFFS, cssOf, fitsIn, has, isGas, mixKey, spoolsOf, spun, yarnInfo, yarnLook, type Recipe, type Stuff, type YarnKind } from './yarn';

export type SpinTab = 'cotton' | 'stretchy' | 'own';
/** A button: the recipes, or back from there; a tab of them, one of them, or none; more or less of a thing, all that is needed;
 *  begin; and take what is done, or put it down in a crate. */
export type SpinAct = 'choose' | 'back' | `tab:${SpinTab}` | `page:${-1 | 1}` | `recipe:${number}` | 'none' | `in:${Stuff}` | `out:${Stuff}` | 'all' | 'spin' | 'take' | 'down';

export interface SpinView {
  state: SpinnerState;
  now: number;
  /** The recipes to choose from are on the screen: which of them, and which page of those. */
  tab: SpinTab | null;
  page: number;
  /** The player's own ones. */
  found: readonly Recipe[];
  /** Is this yarn one that they know? */
  knows(yarn: YarnKind): boolean;
  /** Did they just find it? */
  isNew: boolean;
  /** How much there is of a thing: in their pack, or left in the station's tanks beside what is in the machine. */
  here(stuff: Stuff): number;
  /** Is somebody at it, on this game? */
  isAt: boolean;
  /** May they have it begin, and take out what is in it? */
  mayStart: boolean;
  mayTake: boolean;
  hover: SpinAct | null;
  focus: SpinAct | null;
  /** A line after a press, or null. */
  flash: string | null;
}

export interface SpinButton {
  act: SpinAct;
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

const PAD = 16;
const WIDE = SCREEN_W - 2 * PAD;
const TABS: ReadonlyArray<{ tab: SpinTab; label: string }> = [{ tab: 'cotton', label: 'COTTON' }, { tab: 'stretchy', label: 'STRETCHY' }, { tab: 'own', label: 'MY OWN' }];
const A_PAGE = 9;
const [FOOT_Y, FOOT_H] = [324, 36];

/** The recipes under a tab. */
export const recipesOf = (tab: SpinTab, found: readonly Recipe[]): readonly Recipe[] => (tab === 'cotton' ? COTTON_YARNS : tab === 'stretchy' ? STRETCHY_YARNS : found);
const pagesOf = (tab: SpinTab, found: readonly Recipe[]): number => Math.max(1, Math.ceil(recipesOf(tab, found).length / A_PAGE));

/** The things that have a row: what the recipe needs and what else is in it, or without one all that there are. */
export function rowsOf({ needs, mix }: Pick<SpinnerState, 'needs' | 'mix'>): Stuff[] {
  return STUFFS.map(({ stuff }) => stuff).filter((stuff) => !needs || has(needs, stuff) > 0 || has(mix, stuff) > 0);
}
interface Row { stuff: Stuff; x: number; y: number; w: number; h: number }
function rowPlaces(rows: readonly Stuff[]): Row[] {
  const [cols, h] = [rows.length > 5 ? 2 : 1, 34];
  const w = (WIDE - (cols - 1) * 8) / cols;
  const down = Math.ceil(rows.length / cols);
  return rows.map((stuff, i) => ({ stuff, x: PAD + Math.floor(i / down) * (w + 8), y: 98 + (i % down) * (h + 4), w, h }));
}

export function spinButtons(view: SpinView): SpinButton[] {
  const { state, tab, page, found, here, mayStart, mayTake } = view;
  const { run, made, needs, mix } = state;
  if (run) return [];
  if (made) return [
    { act: 'take', label: 'TAKE IT', live: mayTake, x: PAD, y: FOOT_Y - 6, w: 200, h: 42 },
    { act: 'down', label: 'PUT IT DOWN IN A CRATE', live: mayTake, x: PAD + 208, y: FOOT_Y - 6, w: WIDE - 208, h: 42 },
  ];
  if (tab) {
    const [all, pages] = [recipesOf(tab, found), pagesOf(tab, found)];
    const at = Math.min(page, pages - 1);
    return [
      ...TABS.map((one, i): SpinButton => ({ act: `tab:${one.tab}`, label: one.label, live: true, on: one.tab === tab, x: PAD + (i * (WIDE + 8)) / 3, y: 56, w: (WIDE + 8) / 3 - 8, h: 32 })),
      ...all.slice(at * A_PAGE, (at + 1) * A_PAGE).map(({ yarn, needs: of }, i): SpinButton => ({
        act: `recipe:${at * A_PAGE + i}`, label: shortName(yarn, tab), live: true, on: needs !== null && mixKey(needs) === mixKey(of),
        x: PAD + ((i % 3) * (WIDE + 8)) / 3, y: 98 + Math.floor(i / 3) * 72, w: (WIDE + 8) / 3 - 8, h: 66,
      })),
      { act: 'none', label: 'NO RECIPE', live: true, on: needs === null, x: PAD, y: FOOT_Y, w: 150, h: FOOT_H },
      ...(pages > 1 ? [
        { act: 'page:-1', label: '◀', live: at > 0, x: PAD + 158, y: FOOT_Y, w: 60, h: FOOT_H },
        { act: 'page:1', label: '▶', live: at < pages - 1, x: PAD + 226, y: FOOT_Y, w: 60, h: FOOT_H },
      ] satisfies SpinButton[] : []),
      { act: 'back', label: 'BACK', live: true, x: SCREEN_W - PAD - 150, y: FOOT_Y, w: 150, h: FOOT_H },
    ];
  }
  const more = (stuff: Stuff): number => Math.min(fitsIn(mix, stuff, needs), here(stuff));
  const rows = rowsOf(state);
  return [
    { act: 'choose', label: 'RECIPES', live: true, x: SCREEN_W - PAD - 112, y: 54, w: 112, h: 36 },
    ...rowPlaces(rows).flatMap(({ stuff, x, y, w, h }): SpinButton[] => [
      { act: `out:${stuff}`, label: '−', live: has(mix, stuff) > 0 && (isGas(stuff) || mayTake), x: x + w - 82, y: y + 2, w: 38, h: h - 4 },
      { act: `in:${stuff}`, label: '+', live: more(stuff) > 0, x: x + w - 40, y: y + 2, w: 38, h: h - 4 },
    ]),
    ...(needs ? [{ act: 'all', label: 'PUT IN ALL IT NEEDS', live: rows.some((stuff) => more(stuff) > 0), x: PAD, y: FOOT_Y, w: 230, h: FOOT_H } satisfies SpinButton] : []),
    { act: 'spin', label: 'SPIN IT', live: mayStart && isReady(mix, needs), x: SCREEN_W - PAD - 230, y: FOOT_Y, w: 230, h: FOOT_H },
  ];
}

/** The button at a point of the screen, whether it can be pressed or not, or null. */
export const spinButtonAt = (buttons: readonly SpinButton[], x: number, y: number): SpinButton | null =>
  buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ?? null;

/** An arrow key between the buttons that can be pressed: the nearest one that way. */
export function spinNav(buttons: readonly SpinButton[], from: SpinAct | null, key: 'left' | 'right' | 'up' | 'down'): SpinAct | null {
  const live = buttons.filter((b) => b.live);
  const here = live.find((b) => b.act === from);
  if (!here) return (live.find((b) => b.act === 'spin' || b.act === 'all') ?? live[0])?.act ?? null;
  const middle = (b: SpinButton): [number, number] => [b.x + b.w / 2, b.y + b.h / 2];
  const [x, y] = middle(here);
  const upright = key === 'up' || key === 'down';
  const ahead = (b: SpinButton): number => { const [bx, by] = middle(b); return { left: x - bx, right: bx - x, up: y - by, down: by - y }[key]; };
  const aside = (b: SpinButton): number => { const [bx, by] = middle(b); return Math.abs(upright ? bx - x : by - y); };
  const there = live.filter((b) => ahead(b) > 4 && (upright || aside(b) < 20)).sort((a, b) => ahead(a) + 0.4 * aside(a) - ahead(b) - 0.4 * aside(b));
  return (there[0] ?? here).act;
}

// ── In words ─────────────────────────────────────────────────────────────────

const nameOf = (stuff: Stuff): string => STUFFS.find((one) => one.stuff === stuff)!.name;
/** Its name on a button under a tab, which says the rest. */
function shortName(yarn: YarnKind, tab: SpinTab): string {
  const name = yarnInfo(yarn).name.replace(/ yarn$/, '');
  return (tab === 'own' ? name : name.replace(/ (cotton|stretchy)$/, '')).toUpperCase();
}
const spools = (n: number): string => `${n} ${n === 1 ? 'SPOOL' : 'SPOOLS'}`;

/** What comes of what is in it. */
export function outcomeOf({ state: { needs, mix }, knows }: Pick<SpinView, 'state' | 'knows'>): string {
  const made = spun(mix);
  if (needs && !isReady(mix, needs)) {
    const missing = STUFFS.filter(({ stuff }) => has(mix, stuff) < has(needs, stuff));
    return missing.length > 0 ? `STILL NEEDS ${missing.map(({ stuff, name }) => `${has(needs, stuff) - has(mix, stuff)} ${name}`).join(', ')}` : 'TAKE OUT WHAT IS TOO MUCH';
  }
  if (!made) return 'IT SPINS COTTON, OR CO₂ WITH HYDROGEN';
  return `${spools(made.spools)} OF ${knows(made.yarn) ? yarnInfo(made.yarn).name.toUpperCase() : 'A YARN THAT YOU DON’T KNOW YET'}`;
}
/** m:ss */
const clock = (ms: number): string => `${Math.floor(Math.ceil(ms / 1000) / 60)}:${`${Math.ceil(ms / 1000) % 60}`.padStart(2, '0')}`;

/** All of it in words, for who doesn't see it. */
export function spinWords(view: SpinView): string {
  const { state: { needs, mix, run, made }, now, tab, isNew, focus, flash, knows } = view;
  const button = spinButtons(view).find(({ act }) => act === focus);
  const inIt = rowsOf({ needs, mix }).filter((stuff) => needs || has(mix, stuff) > 0).map((stuff) => `${nameOf(stuff)} ${has(mix, stuff)}${needs ? ` of ${has(needs, stuff)}` : ''}`);
  const says = run ? `It spins ${spools(spoolsOf(run.mix))}. ${Math.round(100 * partSpun(run, now))} percent done.`
    : made ? `Done: ${spools(made.spools)} of ${yarnInfo(made.yarn).name}.${isNew ? ' That is a new recipe of yours.' : ''}`
      : tab ? 'Choose a recipe.'
        : `${needs ? `Recipe: ${yarnInfo(spun(needs)!.yarn).name}` : 'No recipe'}. In it: ${inIt.join(', ') || 'nothing'}. ${outcomeOf({ state: view.state, knows })}.`;
  const [verb, of] = (button?.act ?? '').split(':');
  const does = verb === 'in' ? `put in one ${nameOf(of as Stuff)}` : verb === 'out' ? `take out one ${nameOf(of as Stuff)}` : button?.label;
  return [flash ? `${flash}.` : '', says, does ? `Selected: ${does.toLowerCase()}.` : ''].filter(Boolean).join(' ');
}

// ── Painting it ──────────────────────────────────────────────────────────────

/** A cone of that yarn. */
function paintCone(c2d: CanvasRenderingContext2D, yarn: YarnKind | null, x: number, y: number, tall: number): void {
  const [top, foot] = [tall * 0.16, tall * 0.38];
  const across = (at: number): number => foot + (top - foot) * at;
  c2d.fillStyle = INK.faint;
  c2d.fillRect(x - tall * 0.08, y - tall * 0.6, tall * 0.16, tall * 1.18);
  const look = yarn && yarnLook(yarn);
  c2d.fillStyle = look ? cssOf(look.color) : INK.panel;
  c2d.beginPath();
  c2d.moveTo(x - top, y - tall / 2);
  c2d.lineTo(x + top, y - tall / 2);
  c2d.lineTo(x + foot, y + tall / 2);
  c2d.lineTo(x - foot, y + tall / 2);
  c2d.closePath();
  c2d.fill();
  c2d.strokeStyle = INK.dim;
  c2d.lineWidth = 1.5;
  c2d.stroke();
  if (!look) {
    c2d.fillStyle = INK.dim;
    c2d.font = `bold ${Math.round(tall * 0.6)}px monospace`;
    c2d.textAlign = 'center';
    c2d.fillText('?', x, y + 1);
    return;
  }
  for (const at of [0.2, 0.42, 0.64, 0.86]) {
    const [r, py] = [across(at) - 1, y + tall / 2 - at * tall];
    c2d.strokeStyle = look.fleck ? cssOf(look.fleck.color) : 'rgba(0,0,0,0.22)';
    c2d.lineWidth = look.fleck ? tall * 0.07 : 1.5;
    c2d.beginPath();
    c2d.moveTo(x - r, py + 2);
    c2d.lineTo(x + r, py - 2);
    c2d.stroke();
  }
}

/** Text in no more than two lines that fit. */
function twoLines(c2d: CanvasRenderingContext2D, text: string, x: number, y: number, w: number): void {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (c2d.measureText(next).width <= w || lines.at(-1) === '') lines[lines.length - 1] = next;
    else lines.push(word);
  }
  const seen = lines.length > 3 ? [...lines.slice(0, 2), `${lines[2]}…`] : lines;
  seen.forEach((line, i) => c2d.fillText(line, x, y + (i - (seen.length - 1) / 2) * 14, w));
}

function paintButton(c2d: CanvasRenderingContext2D, b: SpinButton, { hover, focus }: Pick<SpinView, 'hover' | 'focus'>, text: number): void {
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

function line(c2d: CanvasRenderingContext2D, text: string, y: number, font: string, color: string = INK.bright): void {
  c2d.textAlign = 'center';
  c2d.font = font;
  c2d.fillStyle = color;
  c2d.fillText(text, SCREEN_W / 2, y, WIDE);
}

function paintRun(c2d: CanvasRenderingContext2D, { state, now, knows }: SpinView): void {
  const run = state.run!;
  const [{ yarn, spools: n }, part] = [spun(run.mix)!, partSpun(run, now)];
  line(c2d, `SPINNING ${spools(n)}`, 80, 'bold 26px monospace');
  for (let i = 0; i < n; i++) paintCone(c2d, part * n >= i + 1 && knows(yarn) ? yarn : null, SCREEN_W / 2 + (i - (n - 1) / 2) * 56, 150, 56);
  line(c2d, knows(yarn) ? yarnInfo(yarn).name.toUpperCase() : 'NOBODY KNOWS YET WHAT IT WILL BE', 216, '18px monospace', INK.amber);
  c2d.fillStyle = INK.panel;
  c2d.fillRect(PAD + 24, 244, WIDE - 48, 26);
  c2d.fillStyle = INK.good;
  c2d.fillRect(PAD + 24, 244, (WIDE - 48) * part, 26);
  c2d.strokeStyle = INK.faint;
  c2d.lineWidth = 2;
  c2d.strokeRect(PAD + 24, 244, WIDE - 48, 26);
  line(c2d, part >= 1 ? 'DONE IN A MOMENT' : `${clock((1 - part) * n * SPOOL_MS)} TO GO`, 300, 'bold 20px monospace');
  line(c2d, `BEGUN BY ${run.by.name.toUpperCase()}`, 330, '14px monospace', INK.dim);
}

function paintMade(c2d: CanvasRenderingContext2D, { state, isAt, isNew, mayTake, last }: SpinView & { last: string | undefined }): void {
  const { yarn, spools: n } = state.made!;
  line(c2d, isNew ? 'YOU FOUND A NEW YARN!' : 'DONE', 80, 'bold 26px monospace', INK.good);
  const seen = Math.min(n, MOST_SPOOLS);
  for (let i = 0; i < seen; i++) paintCone(c2d, yarn, SCREEN_W / 2 + (i - (seen - 1) / 2) * 56, 150, 62);
  line(c2d, `${spools(n)} OF`, 214, '18px monospace', INK.amber);
  line(c2d, yarnInfo(yarn).name.toUpperCase(), 242, 'bold 20px monospace');
  if (isNew) line(c2d, 'IT IS UNDER “MY OWN” AMONG THE RECIPES NOW', 274, '15px monospace', INK.dim);
  else if (!mayTake && isAt) line(c2d, `IT IS FOR WHO PUT SOMETHING IN${last ? `: ${last.toUpperCase()}` : ''}`, 274, '15px monospace', INK.dim);
}

export function paintSpin(c2d: CanvasRenderingContext2D, view: SpinView): void {
  const { state, tab, isAt, here, flash } = view;
  const { needs, mix, run, made } = state;
  paintFrame(c2d, 'SPINNING MACHINE', isAt ? '' : 'STEP UP TO USE IT');
  if (run) return paintRun(c2d, view);
  const buttons = isAt ? spinButtons(view) : [];
  if (made) {
    paintMade(c2d, { ...view, last: state.last?.by.name });
    for (const b of buttons) paintButton(c2d, b, view, 17);
    if (flash) line(c2d, flash, 300, 'bold 16px monospace', INK.amber);
    return;
  }
  if (tab && isAt) {
    const all = recipesOf(tab, view.found);
    for (const b of buttons) {
      const [verb, no] = b.act.split(':');
      paintButton(c2d, b, view, verb === 'recipe' ? 0 : 16);
      if (verb !== 'recipe') continue;
      paintCone(c2d, all[Number(no)].yarn, b.x + 24, b.y + b.h / 2, 38);
      c2d.textAlign = 'left';
      c2d.fillStyle = INK.bright;
      c2d.font = 'bold 13px monospace';
      twoLines(c2d, b.label, b.x + 46, b.y + b.h / 2, b.w - 52);
    }
    if (all.length === 0) {
      line(c2d, 'NOTHING YET', 170, 'bold 22px monospace');
      line(c2d, 'CHOOSE “NO RECIPE” AND PUT IN WHATEVER YOU LIKE:', 206, '15px monospace', INK.dim);
      line(c2d, 'WHAT YOU FIND THAT WAY IS KEPT HERE.', 228, '15px monospace', INK.dim);
    }
    return;
  }
  // The recipe, a row for each thing, and what comes of it.
  const yarn = needs ? spun(needs)!.yarn : null;
  const seen = yarn ?? (spun(mix) && view.knows(spun(mix)!.yarn) ? spun(mix)!.yarn : null);
  paintCone(c2d, seen, PAD + 16, 72, 32);
  c2d.textAlign = 'left';
  c2d.fillStyle = INK.bright;
  c2d.font = 'bold 18px monospace';
  c2d.fillText(yarn ? yarnInfo(yarn).name.toUpperCase() : 'A MIX WITHOUT A RECIPE', PAD + 40, 73, WIDE - 40 - (isAt ? 122 : 0));
  const rows = rowPlaces(rowsOf(state));
  const narrow = rows.length > 5;
  for (const { stuff, x, y, w, h } of rows) {
    const [is, of] = [has(mix, stuff), needs ? has(needs, stuff) : 0];
    const done = needs !== null && is === of;
    c2d.fillStyle = INK.panel;
    c2d.fillRect(x, y, w, h);
    if (needs && of > 0) {
      c2d.fillStyle = done ? 'rgba(123,228,149,0.18)' : 'rgba(255,180,84,0.16)';
      c2d.fillRect(x, y, (w * Math.min(is, of)) / of, h);
    }
    c2d.textAlign = 'left';
    c2d.fillStyle = done || is > 0 ? INK.bright : INK.dim;
    c2d.font = `bold ${narrow ? 13 : 17}px monospace`;
    c2d.fillText(nameOf(stuff), x + 8, y + h / 2 + 1, narrow ? 88 : 150);
    const edge = x + w - (isAt ? 90 : 8);
    c2d.textAlign = 'right';
    c2d.fillStyle = done ? INK.good : is > of && needs ? '#ff8a50' : is > 0 ? INK.amber : INK.dim;
    c2d.font = `bold ${narrow ? 16 : 20}px monospace`;
    c2d.fillText(needs ? `${is}/${of}` : `${is}`, edge, y + h / 2 + 1);
    if (!isAt || narrow) continue;
    c2d.fillStyle = INK.dim;
    c2d.font = '13px monospace';
    c2d.fillText(isGas(stuff) ? `${here(stuff)} in the tanks` : `${here(stuff)} in your pack`, edge - 58, y + h / 2 + 1);
  }
  for (const b of buttons) paintButton(c2d, b, view, b.h < 34 ? 20 : 16);
  line(c2d, flash ?? outcomeOf(view), 306, flash ? 'bold 15px monospace' : '15px monospace', flash ? INK.amber : isReady(mix, needs) ? INK.good : INK.dim);
  if (!isAt) line(c2d, needs ? 'ANYBODY CAN PUT SOME IN' : 'WITH A RECIPE, OR WITHOUT ONE', SCREEN_H - 28, '16px monospace', INK.amber);
}
