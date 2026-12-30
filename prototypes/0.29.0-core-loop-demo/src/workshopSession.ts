/**
 * 🏭 At the workshop (workshopBuild.ts): the ore in the player's own pack
 * (orePack.ts) becomes building materials, and they go straight to the room's
 * (moduleBuildDoc.ts), for its robots to build with. Made for somebody else's
 * room, they are a gift: nothing is paid for them, and nothing comes back.
 * Or they go into a crate of the player's own that stands there, 🛠️ which is what
 * whoever may not edit the room works out of at its benches (benchHere.ts): so for
 * them that is what the machine does, unless they pick the room.
 *
 * 🛠️ A button on it opens the panel of what else is made here: a WORKBENCH, the one
 * thing that it takes no WORKBENCH for (benchUI.ts).
 *
 * Aboard a ship they count towards what it can carry, but for those that a build
 * there waits for.
 *
 * The pack keeps the count of what was made for which room, and the room's
 * record follows it. So nothing made is ever lost, however a press ends: with
 * two tabs at it at once, on an older copy of the room, or cut short.
 *
 * It is worked on the machine's own screen, like the cashier: click it, or the
 * arrow keys and Enter; a click off the screen or Esc steps back.
 */

import * as THREE from 'three';
import { crateToFill } from './benchHere';
import { workingAt, type BenchUIDeps } from './benchUI';
import { asCargo, partsIn } from './cargo';
import { CRATE_LIMIT } from './crates';
import { atOnce, crateCountOf, noteCrateCount, subscribeCrates } from './cratesDoc';
import { settleCrates, settleMade } from './cratesHere';
import { roomStateHere } from './croupier';
import { deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { createMachinePanel } from './machinePanel';
import { INK } from './machineScreen';
import type { MachineScreen } from './machineScreen';
import { materialList, noMaterials, stillShort } from './moduleBuild';
import type { MaterialKind, Materials } from './moduleBuild';
import { addMaterials, buildRoomId, makeBuilds, readRoomBuilds, subscribeModuleBuilds } from './moduleBuildDoc';
import { oreList, oreTotal } from './ore';
import { makeInto, readPack, spendOre, subscribePack, withPack } from './orePack';
import { paidOf } from './skills';
import { countFromBefore, learnMetal, oreSaved, skillLevel } from './skillsHere';
import { noteGiven } from './warehouseHere';
import { RECIPES, batch } from './workshop';
import type { WorkshopHandle } from './workshopBuild';
import { canMakeWith, footButtons, paintWorkshop, paintWorkshopIdle, workshopButtonAt, workshopButtons, workshopNav } from './workshopScreen';
import type { Metalwork, WorkshopAct, WorkshopTo } from './workshopScreen';

export interface WorkshopUIDeps {
  itemId: string;
  screen: MachineScreen | null;
  machine: WorkshopHandle | null;
  /** Units that the ship around it can still carry; no end to them where it is no ship
   *  (devices.ts cargoLeft). */
  left(): number;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** 🛠️ What it takes to make a WORKBENCH here. */
  bench: BenchUIDeps;
}

const FLASH_S = 3;
const BENCH_PANEL = 'device-workshop-bench';
const NAV: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/** 📈 The player's own, at this moment. */
const metalwork = (): Metalwork => ({ level: skillLevel('metalwork'), saved: oreSaved() });

/** Press a button: ore out of the pack, materials into the room, or into a crate of
 *  the player's own (`to`), as many as the ship around it can carry (`left`). What it
 *  says for it, or null when there was nothing to make. `made` is null when nothing
 *  changed. */
export async function pressWorkshop(act: WorkshopAct, left: WorkshopUIDeps['left'], to: WorkshopTo = 'room'): Promise<{ made: MaterialKind | null; line: string } | null> {
  const [kind, much] = act.split(':');
  const recipe = RECIPES.find((r) => r.makes === kind);
  if (!recipe || canMakeWith(recipe, readPack(), metalwork()) < 1) return null;
  if (!roomStateHere()) return { made: null, line: 'THIS ROOM IS STILL COMING IN' };
  const roomId = buildRoomId();
  return withPack(() => {
    countFromBefore();
    // Another tab may have spent the ore first, or the player have left.
    const metal = metalwork();
    const most = canMakeWith(recipe, readPack(), metal);
    /** 📈 So many of them, but for the ore of some of them (skills.ts), and what they learned by it. */
    const make = (n: number) => {
      const { paid, saved } = paidOf(n, metal.level, metal.saved);
      return { takes: batch(recipe, paid).takes, makes: batch(recipe, n).makes, saved };
    };
    const learned = (makes: Materials, saved: number, line: string): string => {
      const level = learnMetal(makes, saved);
      return level === null ? line : `${line}. METALWORK ${level}`;
    };
    if (most < 1 || buildRoomId() !== roomId) return null;
    // (Or filled the ship up, which this one may not have heard yet.)
    settleCrates();
    if (to === 'crate' && roomId) {
      const crate = crateToFill();
      if (typeof crate === 'string') return { made: null, line: crate === 'none' ? 'PUT A CRATE OF YOUR OWN DOWN HERE FIRST' : 'YOUR CRATE HERE IS FULL' };
      const units = Math.min(much === 'all' ? most : 1, left(), CRATE_LIMIT - oreTotal(crate.ore));
      if (units < 1) return { made: null, line: 'THE SHIP CAN CARRY NO MORE' };
      const { takes, makes, saved } = make(units);
      const done = makeInto(crate, roomId, takes, asCargo(makes), (pack) => crateCountOf(crate.id, pack));
      if (!done) return { made: null, line: 'YOUR PACK CANNOT BE SAVED HERE' };
      atOnce(() => {
        noteCrateCount(crate.id, done.pack, done.all);
        noteGiven(done.pack, done.gave);
      });
      return { made: recipe.makes, line: learned(makes, saved, `+${materialList(makes)}, IN YOUR CRATE`.toUpperCase()) };
    }
    const n = Math.min(much === 'all' ? most : 1, left() + stillShort(readRoomBuilds())[recipe.makes]);
    if (n < 1) return { made: null, line: 'THE SHIP CAN CARRY NO MORE' };
    const { takes, makes, saved } = make(n);
    if (!spendOre(takes, makes, roomId)) return { made: null, line: 'YOUR PACK CANNOT BE SAVED HERE' };
    if (roomId) settleMade();
    else addMaterials(makes);
    return { made: recipe.makes, line: learned(makes, saved, `+${materialList(makes)}`.toUpperCase()) };
  });
}

export function createWorkshopUI(deps: WorkshopUIDeps): DeviceUI {
  let capture: HTMLDivElement | null = null;
  let strip: HTMLDivElement | null = null;
  let live: HTMLDivElement | null = null;
  let stops: Array<() => void> = [];
  let hover: WorkshopAct | null = null;
  let focus: WorkshopAct | null = null;
  let flash: string | null = null;
  let flashLeft = 0;
  /** Where what they make goes: to who may edit the room, to that. */
  let to: WorkshopTo = deps.editsRoom() ? 'room' : 'crate';
  /** 🛠️ What else is made here, and the panel for that while it is open. */
  const bench = workingAt(deps.bench);
  let panel: DeviceUI | null = null;
  let layer: HTMLElement | null = null;
  const showBench = (open: boolean): void => {
    if (open === (panel !== null) || !layer) return;
    if (open) {
      panel = createMachinePanel({ id: BENCH_PANEL, ...bench.panel });
      panel.mount(layer);
    } else {
      bench.leave();
      panel?.unmount();
      panel = null;
    }
  };
  const inPanel = (): HTMLElement | null => document.getElementById(BENCH_PANEL);
  /** The building materials that are where that goes. */
  const stockThere = () => {
    if (to === 'room') return readRoomBuilds().stock;
    const crate = crateToFill();
    return typeof crate === 'string' ? noMaterials() : partsIn(crate.ore);
  };
  const buttonsNow = () => [...workshopButtons(readPack(), metalwork()), ...footButtons(to)];
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const paint = (): void => {
    const pack = readPack();
    deps.screen?.paint((c2d) => paintWorkshop(c2d, { pack, metal: metalwork(), to, stock: stockThere(), hover, focus, flash }));
    // The screen is a texture: say the same thing to assistive technology.
    if (!live) return;
    const button = buttonsNow().find((b) => b.act === focus);
    const text = [
      flash ? `${flash}.` : '',
      `Your pack: ${oreList(pack) || 'no ore'}.`,
      button ? `Selected: ${button.act.includes(':') ? `make ${materialList({ ...noMaterials(), [button.act.split(':')[0]]: button.makes })}` : button.label.toLowerCase()}.` : '',
    ].filter(Boolean).join(' ');
    if (live.textContent !== text) live.textContent = text;
  };

  /** The button under the pointer; undefined off the screen. */
  const under = (e: MouseEvent): ReturnType<typeof workshopButtonAt> | undefined => {
    const camera = deviceFocus.getCamera() ?? window.gameRenderer?.camera;
    if (!camera || !deps.screen) return undefined;
    ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const at = deps.screen.pick(ray);
    return at ? workshopButtonAt(buttonsNow(), at.x, at.y) : undefined;
  };

  const press = async (act: WorkshopAct, byKey = false): Promise<void> => {
    if (act === 'bench') {
      showBench(panel === null);
      // (The arrow keys lead back to the screen.)
      if (byKey) inPanel()?.querySelector('button')?.focus({ preventScroll: true });
      return;
    }
    if (act === 'to') {
      to = to === 'room' ? 'crate' : 'room';
      return paint();
    }
    const done = await pressWorkshop(act, deps.left, to);
    if (done?.made) deps.machine?.work(done.made);
    if (!done || !capture) return; // nothing to make, or the player has stepped back
    flash = done.line;
    flashLeft = FLASH_S;
    // The last of the ore: leave the keyboard on a button that still works.
    const left = buttonsNow().filter((b) => b.makes > 0);
    if (focus && !left.some((b) => b.act === focus)) focus = left[0]?.act ?? null;
    paint();
  };

  const onMove = (e: PointerEvent): void => {
    const button = under(e);
    const next = button && button.makes > 0 ? button.act : null;
    capture!.style.cursor = next ? 'pointer' : 'default';
    if (next === hover) return;
    hover = next;
    paint();
  };
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    const button = under(e);
    if (button === undefined) deviceFocus.release(); // off the screen: step back, as at every device
    else if (button && button.makes > 0) void press(button.act);
  };
  // In the capture phase, so the arrows drive the screen, not the walk; Esc,
  // WASD and Tab pass through.
  const onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.getElementById('spacephone-container')?.classList.contains('active')) return;
    const target = e.target as HTMLElement | null;
    if (NAV[e.key] && inPanel()?.contains(target)) capture?.focus({ preventScroll: true });
    else if (target !== capture && target !== document.body && target !== null) return;
    if (NAV[e.key]) focus = workshopNav(buttonsNow(), focus, NAV[e.key]);
    else if ((e.key === 'Enter' || e.key === ' ') && focus) {
      if (!e.repeat) void press(focus, true);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
    paint();
  };

  return {
    mount(host) {
      capture = document.createElement('div');
      capture.id = 'workshop-capture';
      capture.style.cssText = 'position:absolute; inset:0; pointer-events:auto; background:transparent; outline:none;';
      capture.tabIndex = 0;
      capture.setAttribute('role', 'application');
      capture.setAttribute('aria-label', 'Workshop. Arrow keys choose what to make from the ore in your pack; Enter makes it. Escape steps back.');
      capture.addEventListener('click', onClick);
      capture.addEventListener('pointermove', onMove);
      strip = document.createElement('div');
      strip.style.cssText = `position:absolute; top:16px; left:50%; transform:translateX(-50%); max-width:calc(100vw - 32px); padding:8px 16px;
        box-sizing:border-box; text-align:center; pointer-events:none; border-radius:10px; background:rgba(6,9,14,.86);
        border:1px solid rgba(255,180,84,.28); color:${INK.amber}; font:10px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1.5px;`;
      strip.textContent = 'WORKSHOP · CLICK THE SCREEN, OR ARROW KEYS + ENTER · ESC TO STEP BACK';
      live = document.createElement('div');
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap;';
      host.append(capture, strip, live);
      capture.focus({ preventScroll: true });
      window.addEventListener('keydown', onKey, true);
      stops = [subscribePack(paint), subscribeModuleBuilds(paint), subscribeCrates(paint)];
      layer = host;
      // (Whoever has begun something is back at work on it, and others see that there is something to help with.)
      showBench(makeBuilds(deps.itemId).length > 0);
      paint();
    },

    unmount() {
      showBench(false);
      layer = null;
      for (const stop of stops) stop();
      stops = [];
      window.removeEventListener('keydown', onKey, true);
      for (const el of [capture, strip, live]) el?.remove();
      capture = strip = live = null;
      hover = focus = flash = null;
      deps.screen?.paint(paintWorkshopIdle);
    },

    update(dt) {
      if (panel) {
        bench.tend();
        panel.update(dt);
      }
      if (flashLeft <= 0) return;
      flashLeft -= dt;
      if (flashLeft > 0) return;
      flash = null;
      paint();
    },
  };
}
