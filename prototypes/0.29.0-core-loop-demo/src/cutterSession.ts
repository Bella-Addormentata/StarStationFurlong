/**
 * 🔦 At the ore cutter (oreCutterBuild.ts): what the player does there.
 *
 * With the ship among the rocks that have ore in them (digSites.ts), the
 * console's drone flies out and the picture is its own (cutterView.ts). A ring
 * marks where each seam is to be cut next. Hold the pointer on it and move
 * along the glowing crystals: with the five of a unit cut through, it comes
 * loose and flies into the ore pack (orePack.ts), and the ship's record says it
 * is gone (oreDoc.ts), for everybody aboard. How a beam cuts is oreDig.ts's.
 *
 * Drag anywhere else to swing round the rock, wheel or pinch to go nearer,
 * the arrows on the strip (or Q and E) for another rock. WASD and the arrow
 * keys swing, Space cuts at the middle of the picture, N goes to the next
 * seam. Esc brings the drone home, as at every machine.
 *
 * Anywhere else the console's screen says where the rocks are.
 */

import type * as THREE from 'three';
import { cutterShot, setCutterShot, CutterView } from './cutterView';
import { createCutterSound } from './cutterSound';
import type { CutterSound } from './cutterSound';
import { deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { INK, SCREEN_H, SCREEN_W, paintFrame, paintPack } from './machineScreen';
import type { MachineScreen } from './machineScreen';
import { ORES, oreInfo, oreList, oreTotal } from './ore';
import { catchUp, coolBy, heatBy, isLoose, newCut } from './oreDig';
import type { Cut } from './oreDig';
import { ON_BEAT_MS, cuttingAt, othersCutting } from './oreDoc';
import type { Dug } from './oreDoc';
import { bringIn } from './oreHaul';
import { paintCutterIdle } from './oreCutterBuild';
import { PACK_LIMIT, packRoom, readPack, subscribePack } from './orePack';
import { digField, siteAhead } from './digField';
import { siteWords } from './digSites';
import { CRYSTALS, courseAt } from './oreRocks';
import type { OreSeam } from './oreRocks';
import type { RockModel } from './oreRocks3d';
import { robotsDigging } from './robotDigDoc';
import { isLeft, leftIn, nearestSeam, richest, whereToStart } from './seamsLeft';

export interface CutterUIDeps {
  itemId: string;
  /** The console's screen (null if the build carried none). */
  screen: MachineScreen | null;
}

/** A press this near a seam's next crystals takes hold of the seam, m: a
 *  little outside its ring. */
const REACH_M = 1.2;
/** Swinging by the keys, radians a second. */
const KEY_TURN = 0.75;
/** A line on the strip stays this long, ms. */
const SAY_MS = 4200;
/** A beam off for less than this is still at its seam, for the others, ms. */
const PAUSE_MS = 3000;

const SWING: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0], ArrowUp: [0, 1], w: [0, 1], ArrowDown: [0, -1], s: [0, -1],
};

function paintNoRocks(c2d: CanvasRenderingContext2D, coming: boolean): void {
  const pack = readPack();
  paintFrame(c2d, 'ORE CUTTER', coming ? 'STAND BY' : 'NO ROCK IN REACH');
  c2d.textAlign = 'center';
  c2d.fillStyle = INK.bright;
  c2d.font = 'bold 27px monospace';
  const big = coming ? ['ROCKS COMING IN'] : ['THERE IS ORE', `${siteWords('ring')} and`.toUpperCase(), siteWords('moon').toUpperCase()];
  for (const [i, text] of big.entries()) c2d.fillText(text, SCREEN_W / 2, (coming ? 118 : 88) + i * 34);
  c2d.fillStyle = INK.dim;
  c2d.font = '19px monospace';
  c2d.fillText(coming ? 'The drone flies when they are in reach.' : 'Pick one at the helm and DEPART.', SCREEN_W / 2, coming ? 164 : 196);
  c2d.textAlign = 'left';
  c2d.font = 'bold 18px monospace';
  c2d.fillStyle = INK.amber;
  c2d.fillText('YOUR PACK', 40, 244);
  c2d.textAlign = 'right';
  c2d.fillText(`${oreTotal(pack)} / ${PACK_LIMIT}`, SCREEN_W - 40, 244);
  paintPack(c2d, ORES.map((o) => ({ n: pack[o.kind], css: o.css })), PACK_LIMIT, 40, 262, SCREEN_W - 80, 26);
  c2d.textAlign = 'center';
  c2d.fillStyle = INK.dim;
  c2d.font = '15px monospace';
  c2d.fillText(oreList(pack) || 'empty', SCREEN_W / 2, SCREEN_H - 52);
}

const STYLE = `
#cutter-ui { position:absolute; inset:0; pointer-events:auto; touch-action:none; outline:none; cursor:default;
  color:${INK.amber}; font-family:'SF Mono','Monaco','Consolas',monospace; user-select:none; -webkit-user-select:none; }
#cutter-ui.out { cursor:grab; }
#cutter-ui.on { cursor:crosshair; }
#cutter-ui .dark { position:absolute; inset:0; background:#000; opacity:0; pointer-events:none; transition:opacity .45s ease-out; }
#cutter-ui .strip { position:absolute; top:14px; left:50%; transform:translateX(-50%); display:none; align-items:center; gap:10px;
  width:max-content; max-width:calc(100vw - 24px); box-sizing:border-box; padding:6px 8px; border-radius:12px;
  background:rgba(6,9,14,.72); border:1px solid rgba(255,180,84,.28); }
#cutter-ui.out .strip, #cutter-ui.out .foot { display:flex; }
#cutter-ui .name { min-width:min(250px,42vw); text-align:center; font-size:12px; letter-spacing:1px; }
#cutter-ui .name b { display:block; color:${INK.bright}; font-size:15px; letter-spacing:2px; }
#cutter-ui button { font:700 12px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1px; color:${INK.bright}; cursor:pointer;
  background:rgba(255,180,84,.12); border:1px solid rgba(255,180,84,.45); border-radius:8px; padding:9px 12px; }
#cutter-ui button:hover, #cutter-ui button:focus-visible { background:rgba(255,180,84,.3); outline:none; }
#cutter-ui .say { position:absolute; top:84px; left:50%; transform:translateX(-50%); width:max-content; max-width:min(560px,calc(100vw - 32px)); text-align:center;
  font-size:13px; line-height:1.45; color:${INK.bright}; text-shadow:0 1px 6px #000,0 0 2px #000; }
/* Bottom left: the SpacePhone has the right. */
#cutter-ui .foot { position:absolute; bottom:20px; left:20px; display:none; flex-direction:column; gap:10px;
  box-sizing:border-box; padding:12px 14px; border-radius:12px; white-space:nowrap;
  background:rgba(6,9,14,.72); border:1px solid rgba(255,180,84,.28); font-size:12px; letter-spacing:1px; }
#cutter-ui .foot div { display:flex; align-items:center; gap:12px; }
#cutter-ui .foot div .bar { flex:1; min-width:120px; gap:0; height:14px; background:#18202c; border:1px solid #465062; border-radius:4px; overflow:hidden; display:flex; }
#cutter-ui .bar i { display:block; height:100%; transition:width .3s; }
#cutter-ui .aim { position:absolute; left:50%; top:50%; width:26px; height:26px; margin:-13px 0 0 -13px; border-radius:50%;
  border:1.5px solid rgba(255,217,160,.75); box-shadow:0 0 6px #000; display:none; pointer-events:none; }
#cutter-ui.out.keys .aim { display:block; }
#cutter-ui .hush { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
/* A phone held upright: under the view's own buttons, and over the SpacePhone. */
@media (max-width:640px) {
  #cutter-ui .strip { top:124px; }
  #cutter-ui .say { top:196px; }
  #cutter-ui .foot { bottom:104px; }
}`;

export function createOreCutterUI(deps: CutterUIDeps): DeviceUI {
  let root: HTMLDivElement | null = null;
  const parts = {} as Record<'dark' | 'name' | 'say' | 'bar' | 'pack' | 'live', HTMLElement>;
  let view: CutterView | null = null;
  let sound: CutterSound | null = null;
  let stopPack: (() => void) | null = null;
  /** The console's screen as last painted, so it is painted on a change. */
  let shown = '';
  let sayUntil = 0;

  // What the player holds.
  const pointers = new Map<number, { x: number; y: number }>();
  let holding: 'seam' | 'rock' | null = null;
  let spread = 0;
  const keys = new Set<string>();
  let byKeys = false;

  // What is being cut: the seam under the beam, the one the drone hangs over,
  // and every seam's own cut.
  let seam: number | null = null;
  let overSeam: number | null = null;
  const cuts = new Map<string, { cut: Cut; model: RockModel; index: number }>();
  /** The one that got the beam's heat this frame. */
  let heated: Cut | null = null;
  /** A unit is on its way into the pack. */
  let hauling = false;
  let toldOn: { id: string; at: number } | null = null;
  let offSince = 0;

  const say = (text: string, now = performance.now()): void => {
    parts.say.textContent = text;
    parts.live.textContent = text;
    sayUntil = now + SAY_MS;
  };
  const packFull = (): string => {
    const pack = readPack();
    const to = [oreTotal(pack) > pack.ice && 'to a workshop', pack.ice > 0 && 'to melt the ice at a wall computer or make fuel of it at an electrolysis machine'].filter(Boolean);
    return `Your pack is full: ${oreList(pack)}. Take it home ${to.join(', and ')}.`;
  };
  const guide = (): string => (byKeys
    ? 'WASD to swing round, Space to cut at the middle. Follow the crystals.'
    : 'Hold on a ringed seam and follow the crystals. Drag anywhere else to swing round.');

  const dug = (): Dug => view!.field.dug();
  const goneOf = (s: OreSeam): number => dug().get(s.id) ?? 0;
  /** The cut of a seam of the rock the drone is at. */
  const cutOf = (index: number): Cut => {
    const model = view!.rock;
    const s = model.rock.seams[index];
    let is = cuts.get(s.id);
    if (!is) cuts.set(s.id, (is = { cut: newCut(goneOf(s)), model, index }));
    catchUp(is.cut, goneOf(s));
    return is.cut;
  };

  // ── What the strips say ────────────────────────────────────────────────────

  const showRock = (): void => {
    if (!view) return;
    const { rock } = view.rock;
    const left = leftIn(rock, dug());
    const text = `${rock.name.toUpperCase()} · ${view.rockIndex + 1} OF ${view.field.models.length}|${oreList(left) ? `${oreList(left)} left` : 'dug out'}`;
    if (parts.name.dataset.is === text) return;
    parts.name.dataset.is = text;
    const [name, rest] = text.split('|');
    parts.name.replaceChildren(Object.assign(document.createElement('b'), { textContent: name }), rest);
  };
  const showPack = (): void => {
    const pack = readPack();
    parts.pack.textContent = `PACK ${oreTotal(pack)} / ${PACK_LIMIT}`;
    for (const [i, o] of ORES.entries()) (parts.bar.children[i] as HTMLElement).style.width = `${(100 * pack[o.kind]) / PACK_LIMIT}%`;
    parts.bar.title = oreList(pack) || 'empty';
    shown = '';
  };

  // ── Going places ───────────────────────────────────────────────────────────

  const front = (s: OreSeam) => courseAt(s, Math.min(s.units, goneOf(s) + 0.5));
  const goToRock = (index: number, seamIndex?: number): void => {
    if (!view) return;
    letGo();
    const rock = view.field.models[index].rock;
    view.flyTo(index, front(rock.seams[seamIndex ?? richest(rock, dug())]));
    showRock();
  };
  const stepRock = (by: number): void => {
    if (view) goToRock((view.rockIndex + by + view.field.models.length) % view.field.models.length);
  };
  /** The next seam round this rock with ore left, or the next rock with any. */
  const nextSeam = (): void => {
    if (!view) return;
    const { rock } = view.rock;
    const rocks = view.field.models;
    for (let i = 1; i <= rock.seams.length; i++) {
      const s = ((overSeam ?? -1) + i) % rock.seams.length;
      if (!isLeft(rock.seams[s], dug())) continue;
      overSeam = s;
      view.glideTo(front(rock.seams[s]));
      return;
    }
    const other = rocks.findIndex((m) => m.rock.seams.some((s) => isLeft(s, dug())));
    if (other >= 0) goToRock(other);
    else say('Every rock here is dug out for today. There are new ones at midnight UTC.');
  };

  // ── The beam ───────────────────────────────────────────────────────────────

  const tellOthers = (id: string | null, now: number): void => {
    if (!view) return;
    if (id === null) {
      if (toldOn) cuttingAt(view.field.day, null, now);
      toldOn = null;
    } else if (toldOn?.id !== id || now - toldOn.at > ON_BEAT_MS) {
      cuttingAt(view.field.day, id, now);
      toldOn = { id, at: now };
    }
  };

  function letGo(): void {
    if (seam !== null) offSince = Date.now();
    seam = null;
    holding = null;
    keys.delete(' ');
    view?.strike(null, 'iron', false);
    sound?.beam(null);
    root?.classList.remove('on');
  }

  /** The seam whose next crystals are nearest a spot on the rock, and how far
   *  off that is. */
  const seamNear = (spot: THREE.Vector3): { seam: number; off: number } | null => {
    let best: { seam: number; off: number } | null = null;
    for (const [i, s] of view!.rock.rock.seams.entries()) {
      if (!isLeft(s, dug())) continue;
      for (const at of view!.crystals(i, goneOf(s))) {
        const off = at ? spot.distanceTo(at) : Infinity;
        if (off < (best?.off ?? Infinity)) best = { seam: i, off };
      }
    }
    return best;
  };

  /** Where the beam points now, in the picture. */
  const aimPoint = (): { x: number; y: number } | null => {
    if (keys.has(' ')) return { x: 0, y: 0 };
    const p = holding === 'seam' ? [...pointers.values()][0] : undefined;
    return p ? { x: (p.x / window.innerWidth) * 2 - 1, y: -(p.y / window.innerHeight) * 2 + 1 } : null;
  };

  const dig = (dt: number, now: number): void => {
    heated = null;
    const aim = view!.flying ? null : aimPoint();
    const spot = aim && view!.groundAt(aim.x, aim.y);
    if (spot) {
      const near = seamNear(spot);
      if (near && near.off < REACH_M) seam = near.seam;
    }
    const seams = view!.rock.rock.seams;
    if (seam !== null && !isLeft(seams[seam], dug())) {
      finishSeam(seam);
      return;
    }
    if (!spot || seam === null) {
      view!.strike(spot, seam === null ? 'iron' : seams[seam].ore, false);
      sound?.beam(spot ? 0 : null);
      if (seam !== null && !aim) letGo();
      return;
    }
    const s = seams[seam];
    if (packRoom() < 1) {
      letGo();
      pointers.clear();
      sound?.refuse();
      say(packFull());
      return;
    }
    overSeam = seam;
    const cut = cutOf(seam);
    const off = view!.crystals(seam, cut.gone).map((at) => (at ? spot.distanceTo(at) : Infinity));
    const before = cut.lost;
    heatBy(cut, dt, off);
    heated = cut;
    const biting = cut.lost - before < dt * 0.3;
    view!.strike(spot, s.ore, biting);
    sound?.beam(Math.max(...cut.heat.slice(0, CRYSTALS).filter((h) => h < 1), 0.05));
    tellOthers(s.id, now);
    if (isLoose(cut) && !hauling) void haul(seam, s, cut);
  };

  const haul = async (index: number, s: OreSeam, cut: Cut): Promise<void> => {
    const from = view!;
    const model = from.rock;
    hauling = true;
    const got = await bringIn(cut, s, from.field.day, () => view === from).finally(() => { hauling = false; });
    if (got === 'left' || view !== from) return;
    if (got === 'refused') {
      letGo();
      say(packRoom() < 1 ? packFull() : 'Your pack cannot be saved in this browser, so the ore stays on the rock.');
      return;
    }
    const { unit, clean } = got;
    toldOn = { id: s.id, at: Date.now() };
    model.setHeat(index, unit, null);
    if (from.rock === model) from.burst(index, unit, clean);
    sound?.crack(clean);
    say(`${clean ? 'Clean cut! ' : ''}+1 ${oreInfo(s.ore).name}. Pack ${oreTotal(readPack())} of ${PACK_LIMIT}.`);
    showRock();
  };

  const finishSeam = (index: number): void => {
    const { rock } = view!.rock;
    letGo();
    const next = nearestSeam(rock, dug(), index);
    if (next === null) {
      say(`${rock.name} is dug out. Q and E, or the arrows above, fly to another rock.`);
      return;
    }
    say('That seam is dug out. Here is the next one.');
    overSeam = next;
    view!.glideTo(front(rock.seams[next]));
  };

  /** Show how hot everything is, and let all cool that the beam is not on, on
   *  the other rocks too. */
  const showHeat = (dt: number): void => {
    for (const { cut, model, index } of cuts.values()) {
      catchUp(cut, goneOf(model.rock.seams[index]));
      if (!cut.heat.some((h) => h > 0)) continue;
      if (cut !== heated) coolBy(cut, dt);
      model.setHeat(index, cut.gone, cut.heat.slice(0, CRYSTALS));
      model.setHeat(index, cut.gone + 1, cut.heat.slice(CRYSTALS));
    }
    for (const [i, s] of view!.rock.rock.seams.entries()) view!.mark(i, goneOf(s), cuts.get(s.id)?.cut.heat ?? null, i === seam);
  };

  // ── The drone out, and home ────────────────────────────────────────────────

  const launch = (): void => {
    const field = digField()!;
    view = new CutterView(field);
    setCutterShot(view);
    root!.classList.add('out');
    parts.dark.style.transition = 'none';
    parts.dark.style.opacity = '1';
    requestAnimationFrame(() => {
      parts.dark.style.transition = '';
      parts.dark.style.opacity = '0';
    });
    const atWork = [...othersCutting(field.day).values(), ...robotsDigging().values()];
    const start = whereToStart(field.models.map((m) => m.rock), field.dug(), atWork);
    overSeam = start.seam;
    goToRock(start.rock, start.seam);
    say(guide());
    sayUntil += 5000;
  };

  const recall = (): void => {
    if (!view) return;
    tellOthers(null, Date.now());
    letGo();
    for (const { cut, model, index } of cuts.values()) {
      model.setHeat(index, cut.gone, null);
      model.setHeat(index, cut.gone + 1, null);
    }
    cuts.clear();
    if (cutterShot() === view) setCutterShot(null);
    view.dispose(window.gameRenderer.scene);
    view = null;
    overSeam = null;
    root?.classList.remove('out');
    shown = '';
  };

  // ── Hands ──────────────────────────────────────────────────────────────────

  const onDown = (e: PointerEvent): void => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    if (!view) return;
    sound ??= createCutterSound();
    byKeys = false;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    root!.setPointerCapture(e.pointerId);
    if (pointers.size > 1) {
      letGo(); // two fingers: nearer or farther
      holding = 'rock';
      spread = 0;
      return;
    }
    holding = 'seam';
    const aim = e.button === 0 && !view.flying ? aimPoint() : null;
    const spot = aim && view.groundAt(aim.x, aim.y);
    const near = spot && seamNear(spot);
    if (near && near.off < REACH_M) {
      root!.classList.add('on');
      seam = near.seam;
    } else {
      holding = 'rock';
    }
  };
  const onMove = (e: PointerEvent): void => {
    e.stopPropagation();
    const was = pointers.get(e.pointerId);
    if (!view || !was) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, now);
    if (pointers.size > 1) {
      const [a, b] = [...pointers.values()];
      const wide = Math.hypot(a.x - b.x, a.y - b.y);
      if (spread > 0 && wide > 0) view.climb(spread / wide);
      spread = wide;
    } else if (holding === 'rock') {
      view.drag(now.x - was.x, now.y - was.y, window.innerHeight);
    }
  };
  const onUp = (e: PointerEvent): void => {
    e.stopPropagation();
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size === 0) letGo();
  };
  const onWheel = (e: WheelEvent): void => {
    e.stopPropagation();
    e.preventDefault();
    view?.climb(Math.exp(e.deltaY * 0.0012));
  };
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    const act = (e.target as HTMLElement).closest('button')?.dataset.act;
    if (act === 'home') deviceFocus.release();
    else if (act === 'back') stepRock(-1);
    else if (act === 'on') stepRock(1);
    else if (act === 'seam') nextSeam();
    else if (!view) deviceFocus.release(); // off the console: step back, as at every device
    if (view) root?.focus({ preventScroll: true });
  };

  const ours = (e: KeyboardEvent): boolean => {
    if (!view || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (document.getElementById('spacephone-container')?.classList.contains('active')) return false;
    const target = e.target as HTMLElement | null;
    return target === null || target === document.body || target === root || (target instanceof HTMLButtonElement && root!.contains(target));
  };
  // In the capture phase: here WASD swings the drone, not the player's feet.
  const onKeyDown = (e: KeyboardEvent): void => {
    if (!ours(e)) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === 'Enter' && e.target instanceof HTMLButtonElement) return;
    if (SWING[key]) {
      byKeys = true;
      keys.add(key);
    } else if (key === ' ') {
      byKeys = true;
      sound ??= createCutterSound();
      // Held down it repeats: a beam that went off by itself stays off.
      if (!e.repeat) keys.add(key);
    } else if (key === 'q' || key === 'e') {
      if (!e.repeat) stepRock(key === 'q' ? -1 : 1);
    } else if (key === 'n') {
      if (!e.repeat) nextSeam();
    } else {
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === ' ' && keys.has(' ')) letGo();
    keys.delete(key);
  };
  const onBlur = (): void => {
    keys.clear();
    pointers.clear();
    letGo();
  };

  return {
    mount(host) {
      root = document.createElement('div');
      root.id = 'cutter-ui';
      root.tabIndex = 0;
      root.setAttribute('role', 'application');
      root.setAttribute('aria-label', 'Ore cutter. W, A, S and D swing round the rock, Space cuts at the middle, N goes to the next seam, Q and E to another rock. Escape steps back.');
      root.innerHTML = `<style>${STYLE}</style>
        <div class="dark"></div>
        <div class="aim"></div>
        <div class="strip">
          <button type="button" data-act="back" aria-label="Previous rock">◀</button>
          <div class="name"></div>
          <button type="button" data-act="on" aria-label="Next rock">▶</button>
        </div>
        <div class="say"></div>
        <div class="foot">
          <div><span class="pack"></span><div class="bar">${ORES.map((o) => `<i style="background:${o.css}"></i>`).join('')}</div></div>
          <div><button type="button" data-act="seam">NEXT SEAM</button><button type="button" data-act="home">STEP BACK</button></div>
        </div>
        <div class="hush" role="status" aria-live="polite"></div>`;
      for (const name of ['dark', 'name', 'say', 'bar', 'pack'] as const) parts[name] = root.querySelector<HTMLElement>(`.${name}`)!;
      parts.live = root.querySelector<HTMLElement>('.hush')!;
      root.addEventListener('pointerdown', onDown);
      root.addEventListener('pointermove', onMove);
      root.addEventListener('pointerup', onUp);
      root.addEventListener('pointercancel', onUp);
      root.addEventListener('wheel', onWheel, { passive: false });
      root.addEventListener('click', onClick);
      root.addEventListener('contextmenu', (e) => e.preventDefault());
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('keyup', onKeyUp, true);
      window.addEventListener('blur', onBlur);
      host.append(root);
      root.focus({ preventScroll: true });
      stopPack = subscribePack(showPack);
      showPack();
    },

    update(dt) {
      if (!root) return;
      const field = digField();
      if (view && (field !== view.field || !field.settled)) {
        const dayTurned = field && field.day !== view.field.day;
        recall();
        say(!dayTurned ? 'The ship is leaving the rocks, and the drone is back in its bay.'
          : field.site === 'moon' ? 'A new day on the moon: new rocks are coming up out of the ground.'
            : 'A new day at the Ring: those rocks drift on, and new ones are coming in.');
      }
      if (!view && field?.settled) launch();
      if (!view) {
        const coming = siteAhead() !== null;
        const key = `${coming}`;
        if (shown !== key) {
          shown = key;
          deps.screen?.paint((c2d) => paintNoRocks(c2d, coming));
        }
        return;
      }
      const now = Date.now();
      const swing = [...keys].reduce((sum, k) => [sum[0] + (SWING[k]?.[0] ?? 0), sum[1] + (SWING[k]?.[1] ?? 0)], [0, 0]);
      if (swing[0] || swing[1]) view.turn(swing[0] * KEY_TURN * dt, swing[1] * KEY_TURN * dt);
      dig(dt, now);
      if (seam === null && toldOn && now - offSince > PAUSE_MS) tellOthers(null, now);
      const s = seam === null ? null : view.rock.rock.seams[seam];
      view.tick(dt, s ? { seam: seam!, gone: goneOf(s) } : null);
      showHeat(dt);
      showRock();
      root.classList.toggle('keys', byKeys);
      if (sayUntil && performance.now() > sayUntil) {
        sayUntil = 0;
        parts.say.textContent = '';
      }
    },

    unmount() {
      recall();
      stopPack?.();
      sound?.dispose();
      sound = null;
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      root?.remove();
      root = null;
      pointers.clear();
      keys.clear();
      deps.screen?.paint(paintCutterIdle);
    },
  };
}
