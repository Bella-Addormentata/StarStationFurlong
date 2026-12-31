/**
 * 🏭 What the workshop's own screen shows: the ore in the player's pack, and
 * one row to each thing it makes, with how many of them there are where they go. The
 * layout, the hit test and the painters; workshopSession.ts drives it while a
 * player is at the machine, on their own game only.
 */

import { whereToDig } from './digSites';
import { INK, SCREEN_W, paintFrame, paintPack } from './machineScreen';
import { MATERIALS } from './moduleBuild';
import type { MaterialInfo, MaterialKind, Materials } from './moduleBuild';
import { ORES, oreList, oreTotal } from './ore';
import type { OreCount } from './ore';
import { PACK_LIMIT } from './orePack';
import { mostOf } from './skills';
import { RECIPES, canMake } from './workshop';
import type { Recipe } from './workshop';

/** One button: which recipe, and one of it or all the pack makes; or along the foot, where that goes
 *  ('to'), and what else is made here ('bench'). */
export type WorkshopAct = `${MaterialKind}:${'one' | 'all'}` | 'to' | 'bench';
/** Where it goes: to the room's building materials, or into a crate of the player's own that stands there. */
export type WorkshopTo = 'room' | 'crate';

export interface WorkshopButton {
  act: WorkshopAct;
  label: string;
  /** How many it makes: 0 when it can't be pressed. */
  makes: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 📈 How good the player is at it, and what they saved up towards the next piece that costs no ore (skills.ts). */
export interface Metalwork {
  level: number;
  saved: number;
}
export const BEGINNER: Metalwork = { level: 0, saved: 0 };

export interface WorkshopView {
  pack: OreCount;
  metal: Metalwork;
  /** Where what is made goes, and the building materials there. */
  to: WorkshopTo;
  stock: Materials;
  hover: WorkshopAct | null;
  /** The keyboard's button. */
  focus: WorkshopAct | null;
  /** A line after a press, or null. */
  flash: string | null;
}

const PAD = 20;
const ROW_Y = 102;
const ROW_H = 58;
const BUTTON_H = 44;
const ONE_W = 92;
const ALL_W = 112;

export function materialInfo(kind: MaterialKind): MaterialInfo {
  return MATERIALS.find((m) => m.kind === kind)!;
}

/** 📈 How many of a recipe this ore makes, with that skill. */
export const canMakeWith = (recipe: Recipe, pack: OreCount, { level, saved }: Metalwork): number => mostOf(canMake(recipe, pack), level, saved);

export function workshopButtons(pack: OreCount, metal: Metalwork): WorkshopButton[] {
  return RECIPES.flatMap((recipe, i) => {
    const most = canMakeWith(recipe, pack, metal);
    const y = ROW_Y + i * ROW_H + (ROW_H - BUTTON_H) / 2;
    const all = { x: SCREEN_W - PAD - ALL_W, y, w: ALL_W, h: BUTTON_H };
    return [
      { act: `${recipe.makes}:one` as const, label: 'MAKE 1', makes: Math.min(1, most), x: all.x - 10 - ONE_W, y, w: ONE_W, h: BUTTON_H },
      { act: `${recipe.makes}:all` as const, label: most > 0 ? `MAKE ${most}` : 'MAKE ALL', makes: most, ...all },
    ];
  });
}

/** …and those along the foot. */
export function footButtons(to: WorkshopTo): WorkshopButton[] {
  const [y, h] = [ROW_Y + 4 * ROW_H + 4, 28];
  const wide = (SCREEN_W - 2 * PAD - 10) / 2;
  return [
    { act: 'to', label: `INTO: ${to === 'room' ? 'THIS ROOM’S STOCK' : 'YOUR OWN CRATE'}`, makes: 1, x: PAD, y, w: wide, h },
    { act: 'bench', label: 'METAL BLOCKS, WORKBENCH', makes: 1, x: PAD + wide + 10, y, w: wide, h },
  ];
}

/** The button at a point of the screen, pressable or not, or null. */
export function workshopButtonAt(buttons: readonly WorkshopButton[], x: number, y: number): WorkshopButton | null {
  return buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ?? null;
}

/** An arrow key between the buttons that can be pressed: along the row, or to
 *  the nearest one of the row above or below. */
export function workshopNav(
  buttons: readonly WorkshopButton[], from: WorkshopAct | null, key: 'left' | 'right' | 'up' | 'down',
): WorkshopAct | null {
  const live = buttons.filter((b) => b.makes > 0);
  const here = live.find((b) => b.act === from);
  if (!here) return live[0]?.act ?? null;
  const ways = {
    left: (b: WorkshopButton) => b.y === here.y && b.x < here.x,
    right: (b: WorkshopButton) => b.y === here.y && b.x > here.x,
    up: (b: WorkshopButton) => b.y < here.y,
    down: (b: WorkshopButton) => b.y > here.y,
  };
  const there = live.filter(ways[key]).sort((a, b) => Math.hypot(a.x - here.x, a.y - here.y) - Math.hypot(b.x - here.x, b.y - here.y));
  return (there[0] ?? here).act;
}

/** What one of a recipe takes, in words. */
export function takesText(recipe: Recipe): string {
  return oreList(recipe.needs);
}

/** With nobody at it. */
export function paintWorkshopIdle(c2d: CanvasRenderingContext2D): void {
  paintFrame(c2d, 'WORKSHOP');
  c2d.textAlign = 'center';
  c2d.fillStyle = INK.bright;
  c2d.font = 'bold 30px monospace';
  c2d.fillText('ORE IN', SCREEN_W / 2, 100);
  c2d.fillText('BUILDING MATERIALS OUT', SCREEN_W / 2, 142);
  c2d.fillStyle = INK.dim;
  c2d.font = '20px monospace';
  for (const [i, recipe] of RECIPES.entries()) {
    c2d.fillText(`${takesText(recipe)}: 1 ${materialInfo(recipe.makes).one}`, SCREEN_W / 2, 190 + i * 29);
  }
  c2d.fillStyle = INK.amber;
  c2d.font = '22px monospace';
  c2d.fillText('STEP UP TO BEGIN', SCREEN_W / 2, 326);
}

export function paintWorkshop(c2d: CanvasRenderingContext2D, view: WorkshopView): void {
  paintFrame(c2d, 'WORKSHOP', `METALWORK ${view.metal.level}   YOUR PACK ${oreTotal(view.pack)} / ${PACK_LIMIT}`);
  paintPack(c2d, ORES.map((o) => ({ n: view.pack[o.kind], css: o.css })), PACK_LIMIT, PAD, 58, SCREEN_W - 2 * PAD, 18);
  c2d.textAlign = 'left';
  c2d.font = view.flash ? 'bold 16px monospace' : '14px monospace';
  c2d.fillStyle = view.flash ? INK.good : INK.dim;
  c2d.fillText(view.flash ?? (oreList(view.pack) || `No ore. It is dug ${whereToDig()}.`), PAD, 92);
  for (const [i, recipe] of RECIPES.entries()) {
    const y = ROW_Y + i * ROW_H;
    c2d.fillStyle = INK.panel;
    c2d.fillRect(PAD - 8, y + 3, SCREEN_W - 2 * PAD + 16, ROW_H - 6);
    c2d.textAlign = 'left';
    c2d.fillStyle = INK.bright;
    c2d.font = 'bold 18px monospace';
    c2d.fillText(materialInfo(recipe.makes).one.toUpperCase(), PAD + 4, y + 21);
    c2d.font = '15px monospace';
    c2d.fillStyle = INK.dim;
    c2d.fillText(takesText(recipe), PAD + 4, y + 41);
    c2d.textAlign = 'right';
    c2d.fillStyle = INK.amber;
    c2d.fillText(`${view.to === 'room' ? 'room' : 'crate'} has ${view.stock[recipe.makes]}`, SCREEN_W - PAD - ALL_W - 20 - ONE_W, y + 41);
  }
  for (const b of [...workshopButtons(view.pack, view.metal), ...footButtons(view.to)]) {
    const live = b.makes > 0;
    const lit = live && (view.hover === b.act || view.focus === b.act);
    c2d.fillStyle = live ? (lit ? 'rgba(255,180,84,0.42)' : 'rgba(255,180,84,0.16)') : 'rgba(255,255,255,0.03)';
    c2d.fillRect(b.x, b.y, b.w, b.h);
    c2d.lineWidth = view.focus === b.act && live ? 4 : 2;
    c2d.strokeStyle = live ? INK.amber : INK.faint;
    c2d.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
    c2d.textAlign = 'center';
    c2d.fillStyle = live ? INK.bright : INK.faint;
    c2d.font = `bold ${b.h < BUTTON_H ? 14 : 17}px monospace`;
    c2d.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
  }
}
