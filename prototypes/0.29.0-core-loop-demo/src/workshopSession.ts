/**
 * 🏭 At the workshop (workshopBuild.ts): the ore in the player's own pack
 * (orePack.ts) becomes building materials, and they go straight to the room's
 * (moduleBuildDoc.ts), for its robots to build with. Made for somebody else's
 * room, they are a gift: nothing is paid for them, and nothing comes back.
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
import { roomStateHere } from './croupier';
import { deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { INK } from './machineScreen';
import type { MachineScreen } from './machineScreen';
import { materialList, noMaterials, stillShort } from './moduleBuild';
import type { MaterialKind } from './moduleBuild';
import { addMaterials, buildRoomId, noteMade, readRoomBuilds, subscribeModuleBuilds } from './moduleBuildDoc';
import { oreList } from './ore';
import { madeFor, readPack, spendOre, subscribePack, withPack } from './orePack';
import { RECIPES, batch, canMake } from './workshop';
import type { WorkshopHandle } from './workshopBuild';
import { paintWorkshop, paintWorkshopIdle, workshopButtonAt, workshopButtons, workshopNav } from './workshopScreen';
import type { WorkshopAct } from './workshopScreen';

export interface WorkshopUIDeps {
  itemId: string;
  screen: MachineScreen | null;
  machine: WorkshopHandle | null;
  /** Units that the ship around it can still carry; no end to them where it is no ship
   *  (devices.ts cargoLeft). */
  left(): number;
}

const FLASH_S = 3;
const NAV: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/** Press a button: ore out of the pack, materials into the room, as many as the
 *  ship around it can carry (`left`). What it says for it, or null when there was
 *  nothing to make. `made` is null when nothing changed. */
export async function pressWorkshop(act: WorkshopAct, left: WorkshopUIDeps['left']): Promise<{ made: MaterialKind | null; line: string } | null> {
  const [kind, much] = act.split(':');
  const recipe = RECIPES.find((r) => r.makes === kind);
  if (!recipe || canMake(recipe, readPack()) < 1) return null;
  if (!roomStateHere()) return { made: null, line: 'THIS ROOM IS STILL COMING IN' };
  const roomId = buildRoomId();
  return withPack(() => {
    // Another tab may have spent the ore first, or the player have left.
    const most = canMake(recipe, readPack());
    if (most < 1 || buildRoomId() !== roomId) return null;
    const n = Math.min(much === 'all' ? most : 1, left() + stillShort(readRoomBuilds())[recipe.makes]);
    if (n < 1) return { made: null, line: 'THE SHIP CAN CARRY NO MORE' };
    const { takes, makes } = batch(recipe, n);
    if (!spendOre(takes, makes, roomId)) return { made: null, line: 'YOUR PACK CANNOT BE SAVED HERE' };
    if (roomId) settleMade();
    else addMaterials(makes);
    return { made: recipe.makes, line: `+${materialList(makes)}`.toUpperCase() };
  });
}

/** What was made for this room of the ore in the player's pack is in the
 *  room's stock: right after a press, and looked at once a second (main.ts
 *  tendBuilds). Never on a copy of the room from before. */
export function settleMade(): void {
  const made = madeFor(buildRoomId());
  if (made && roomStateHere()) noteMade(made.pack, made.all);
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
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const paint = (): void => {
    const pack = readPack();
    const { stock } = readRoomBuilds();
    deps.screen?.paint((c2d) => paintWorkshop(c2d, { pack, stock, hover, focus, flash }));
    // The screen is a texture: say the same thing to assistive technology.
    if (!live) return;
    const button = workshopButtons(pack).find((b) => b.act === focus);
    const text = [
      flash ? `${flash}.` : '',
      `Your pack: ${oreList(pack) || 'no ore'}.`,
      button ? `Selected: make ${materialList({ ...noMaterials(), [button.act.split(':')[0]]: button.makes })}.` : '',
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
    return at ? workshopButtonAt(workshopButtons(readPack()), at.x, at.y) : undefined;
  };

  const press = async (act: WorkshopAct): Promise<void> => {
    const done = await pressWorkshop(act, deps.left);
    if (done?.made) deps.machine?.work(done.made);
    if (!done || !capture) return; // nothing to make, or the player has stepped back
    flash = done.line;
    flashLeft = FLASH_S;
    // The last of the ore: leave the keyboard on a button that still works.
    const left = workshopButtons(readPack()).filter((b) => b.makes > 0);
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
    if (target !== capture && target !== document.body && target !== null) return;
    if (NAV[e.key]) focus = workshopNav(workshopButtons(readPack()), focus, NAV[e.key]);
    else if ((e.key === 'Enter' || e.key === ' ') && focus) {
      if (!e.repeat) void press(focus);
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
      strip.textContent = 'WORKSHOP · CLICK THE SCREEN, OR ARROW KEYS + ENTER · WHAT YOU MAKE GOES TO THIS ROOM · ESC TO STEP BACK';
      live = document.createElement('div');
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap;';
      host.append(capture, strip, live);
      capture.focus({ preventScroll: true });
      window.addEventListener('keydown', onKey, true);
      stops = [subscribePack(paint), subscribeModuleBuilds(paint)];
      paint();
    },

    unmount() {
      for (const stop of stops) stop();
      stops = [];
      window.removeEventListener('keydown', onKey, true);
      for (const el of [capture, strip, live]) el?.remove();
      capture = strip = live = null;
      hover = focus = flash = null;
      deps.screen?.paint(paintWorkshopIdle);
    },

    update(dt) {
      if (flashLeft <= 0) return;
      flashLeft -= dt;
      if (flashLeft > 0) return;
      flash = null;
      paint();
    },
  };
}
