/**
 * ✋ Picking small things up and setting them down, on the screen (arms.ts): frames on the
 * floor round what can be picked up, the walk up to it, the bar at the top of the screen, and
 * a frame where the piece would stand that the fox has in its arms.
 *
 * armsHere.ts does it, and armsBar.ts has the words. One of these is kept for as long as the
 * game runs (main.ts), and looks at everything once a frame.
 *
 * Pinned by armsUI.test.ts.
 */

import * as THREE from 'three';
import type { Carried, Held } from './arms';
import { barHtml, notDownWords, staysWords } from './armsBar';
import type { BarState } from './armsBar';
import { SLIM, boxAt, farFrom, inBox, pieceBox, rotOnFloor, spotBefore, standBy } from './armsFloor';
import type { Spot } from './armsFloor';
import { isSettled, pickUp, setDown, toPickUp, whyNotDown, whyStays } from './armsHere';
import type { Around, NotDown } from './armsHere';
import { subscribeArms, tendArms } from './armsTab';
import type { DeviceFocusHooks } from './devices';
import { pickPiece } from './firstPersonPick';
import { FloorFrame } from './floorFrame';
import { FURNITURE, FURNITURE_DEFS } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { buildHeld, frontToFox } from './heldView';
import { showHint } from './hud';
import { showLive } from './machinePanel';
import { buildRoomId } from './moduleBuildDoc';
import { inArms, subscribePack } from './orePack';
import { findSpawnSpot } from './spawnSpot';
import type { SpawnSpot } from './spawnSpot';
import type { World } from './world';

const AMBER = 0xf0c060;
const GREEN = 0x2fe6a0;
/** A piece goes as near as can be to the spot right before the fox, and its edge no further
 *  from the fox than this, m. */
const AHEAD = [{ margin: 0, within: 3.5 }] as const;
const REACH = 1.4;
/** So often everything is looked at anew that others may have changed, ms, and what the fox
 *  itself changes as it walks. */
const LOOK_MS = 500;
const STEP_MS = 100;
/** What is no higher than this is part of the floor, m. */
const FLAT = 0.08;
const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
/** The key picks up what is this close to the fox's paws, m from its edge, and those are so
 *  far before it. */
const AT_PAW = 0.9;
const PAWS = 0.6;

const BAR_CSS = `position: fixed; left: 50%; transform: translateX(-50%); z-index: 4700; display: none; align-items: center; flex-wrap: wrap;
  gap: 8px 10px; box-sizing: border-box; width: max-content; max-width: min(560px, calc(100vw - 24px)); padding: 8px 12px; border-radius: 8px;
  background: rgba(4, 8, 22, 0.94); border: 1px solid rgba(240, 192, 96, 0.75); color: #f0c060; font-family: 'SF Mono', 'Monaco', 'Consolas', monospace;
  font-size: 12px; line-height: 1.45; letter-spacing: 0.4px;`;
/** On a screen no wider than this the bar goes under the buttons at the top, px. */
const NARROW = 880;

export interface ArmsDeps {
  world: World;
  scene: THREE.Object3D;
  around: Around;
  /** Is the room on screen as one walks in it: no map, no machine's screen, no edit mode? */
  atHand(): boolean;
  /** What others see in the player's arms is another thing now. */
  changed(): void;
}

/** What a player walks up to, to pick it up, and what their fox was sent there with. */
interface Way {
  id: string;
  hooks: DeviceFocusHooks;
}

export class ArmsUI {
  /** The player picks something out. */
  private choosing = false;
  /** They are on their way to it. */
  private way: Way | null = null;
  /** How the piece in their arms is turned. */
  private turn: Rot = 0;
  /** That piece, as the pack has it, and as everybody sees it. */
  private held: Carried | null = null;
  private seen = 'null';
  private packLooked = false;
  private room = '';
  private busy = false;
  private told = false;

  private readonly frames = new Map<string, FloorFrame>();
  private readonly downFrame: FloorFrame;
  private free: string[] = [];
  private spot: (SpawnSpot & { rot: Rot }) | null = null;
  private why: NotDown | null = null;
  private lookedAt = -Infinity;
  private steppedAt = -Infinity;
  private stood = '';

  private readonly bar: HTMLElement;
  private readonly showBar: () => void;

  constructor(private readonly deps: ArmsDeps) {
    this.downFrame = new FloorFrame(deps.scene);
    this.downFrame.hide();
    this.bar = document.createElement('div');
    this.bar.id = 'arms-bar';
    this.bar.style.cssText = BAR_CSS;
    document.body.appendChild(this.bar);
    this.showBar = showLive(this.bar, { html: () => barHtml(this.barState()), press: async (what) => { await this.press(what); } });
    subscribePack(() => { this.packLooked = false; });
    subscribeArms(() => { this.lookedAt = -Infinity; });
    document.addEventListener('visibilitychange', () => this.tend());
    this.tend();
  }

  /** Once a second: the player's arms go along to whichever tab they look at (armsTab.ts). */
  tend(): void {
    tendArms(isSettled());
  }

  /** What others see in the player's arms (main.ts players entry). */
  shown(): Held | null {
    if (!this.held) return null;
    const { kind, crate } = this.held;
    return { kind, ...(crate && { crate }), ...(this.turn && { turn: this.turn }) };
  }

  /** Once a frame. */
  update(now = performance.now()): void {
    if (!this.packLooked) this.lookAtPack();
    const player = this.deps.world.getPlayer();
    // (In the clone vat a fox has nothing in its arms.)
    const shown = player.isVatSpawning() ? null : this.shown();
    if (JSON.stringify(shown) !== this.seen) {
      this.seen = JSON.stringify(shown);
      player.hold(shown && buildHeld(shown));
      this.deps.changed();
    }
    if (this.room !== buildRoomId()) {
      this.room = buildRoomId();
      this.stop();
    }
    // (Whoever turns away on the way there has something else in mind.)
    if (this.way && !player.isBoundFor(this.way.hooks)) this.stop();
    if (this.choosing && !this.deps.atHand()) this.stop();
    const look = now - this.lookedAt >= LOOK_MS;
    if (look) this.lookedAt = now;
    if (this.choosing && look) this.lookAround();
    this.lookAhead(now, look);
    const up = (this.choosing || this.held !== null) && this.deps.atHand();
    this.bar.style.display = up ? 'flex' : 'none';
    if (!up) return;
    this.bar.style.top = window.innerWidth <= NARROW ? '122px' : '16px';
    this.showBar();
  }

  /** The player wants to pick something up: they are shown what. */
  choose(): void {
    const free = toPickUp(this.deps.around);
    if (typeof free === 'string') return showHint(staysWords(free));
    if (free.length === 0) return showHint('There is nothing here that you could carry in your arms.');
    this.stop();
    this.choosing = true;
    this.lookAround();
  }

  /** Walk up to this piece and pick it up. */
  pick(id: string): void {
    const why = whyStays(id, this.deps.around);
    if (why) return showHint(staysWords(why));
    const item = FURNITURE.find((one) => one.id === id);
    const player = this.deps.world.getPlayer();
    const stand = item && standBy(pieceBox(item), player.getPosition());
    this.stop();
    if (!stand) return showHint('There is no way to get to it.');
    const { x, z } = item.pos;
    const way: Way = { id, hooks: {
      // (Whoever sat down gets up first, and may want something else by then.)
      onArrived: () => { if (this.way === way) void this.arrived(way); else player.releaseDevice(); },
      requestRelease: () => player.releaseDevice(),
    } };
    this.way = way;
    this.frame(item);
    player.navigateToDevice({
      id, kind: 'cargoCrate', front: { x: stand.x, z: stand.z }, faceAngle: stand.faceAngle,
      eye: new THREE.Vector3(stand.x, 1.6, stand.z), anchor: new THREE.Vector3(x, 0.4, z),
    }, way.hooks);
  }

  private async arrived(way: Way): Promise<void> {
    // (Another tab may be at the pack, and the player off to something else meanwhile.)
    const still = (): boolean => this.deps.world.getPlayer().isBoundFor(way.hooks);
    this.busy = true;
    try {
      const got = await pickUp(way.id, this.deps.around, still);
      if (typeof got === 'string') {
        if (still()) showHint(staysWords(got));
      } else if (!this.told) {
        this.told = true;
        showHint('✋ Walk to where it should go, through doors too, and set it down there.', 6000);
      }
    } finally {
      this.busy = false;
      if (this.way === way) this.stop();
    }
  }

  /** Set down what the player has in their arms, where the frame is. */
  async setItDown(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const down = await setDown(({ kind }) => {
        const spot = this.ahead(kind);
        if (spot) this.deps.world.getPlayer().faceToward(spot.x, spot.z);
        return spot;
      }, this.deps.around);
      if (typeof down === 'string') showHint(notDownWords(down));
    } finally {
      this.busy = false;
    }
  }

  /** The key for all of it: sets down what is in the arms, picks up what is right before the
   *  fox, or else asks what. */
  key(): void {
    if (!this.deps.atHand() || this.way) return;
    if (this.held) void this.setItDown();
    else if (this.choosing) this.stop();
    else {
      const near = this.atPaw();
      if (near) this.pick(near);
      else this.choose();
    }
  }

  /** What is in the arms is turned by a quarter: the bar's button, and a key. */
  turnIt(): void {
    if (this.held && this.deps.atHand()) this.turn = ((this.turn + 1) % 4) as Rot;
  }

  /** Nothing is picked out any more. True if something was. */
  cancel(): boolean {
    const was = this.choosing;
    if (was) this.stop();
    return was;
  }

  /** A click in the room, along this ray. True if it was for a piece to pick up: the nearest
   *  one there. If that has to stay, the player hears why. It is not for what is behind a door
   *  or a keypad (`farToDoor`: how far away that is). */
  click(ray: THREE.Raycaster, farToDoor: () => number): boolean {
    if (!this.choosing) return false;
    const hit = pickPiece(ray, this.deps.world.furnitureGroups);
    const floor = ray.ray.intersectPlane(FLOOR, new THREE.Vector3());
    if (farToDoor() < Math.min(hit?.distance ?? Infinity, floor?.distanceTo(ray.ray.origin) ?? Infinity)) return false;
    // (Whoever clicks on a rug may mean the frame that is on it.)
    const flat = !hit || (hit.point.y < FLAT && !this.free.includes(hit.itemId));
    const id = !flat ? hit.itemId : floor ? this.items().find((item) => inBox(floor, pieceBox(item), 0.06))?.id : undefined;
    if (id === undefined) return false;
    this.pick(id);
    return true;
  }

  private items(): FurnitureItem[] {
    return FURNITURE.filter(({ id }) => this.free.includes(id));
  }

  /** What can be picked up right before the fox. */
  private atPaw(): string | undefined {
    const free = toPickUp(this.deps.around);
    if (typeof free === 'string') return undefined;
    const player = this.deps.world.getPlayer();
    const [{ x, z }, facing] = [player.getPosition(), player.getFacing()];
    const paws: Spot = { x: x + Math.sin(facing) * PAWS, z: z + Math.cos(facing) * PAWS };
    return FURNITURE.filter(({ id }) => free.includes(id))
      .map((item) => ({ id: item.id, far: farFrom(paws, pieceBox(item)) }))
      .filter(({ far }) => far < AT_PAW)
      .sort((a, b) => a.far - b.far)[0]?.id;
  }

  private async press(what: string): Promise<void> {
    if (what === 'cancel') this.stop();
    else if (what === 'turn') this.turnIt();
    else if (what === 'down') await this.setItDown();
  }

  private lookAtPack(): void {
    this.packLooked = true;
    const held = inArms();
    if (held && (held.id !== this.held?.id || held.kind !== this.held.kind)) this.turn = frontToFox(held.kind);
    this.held = held;
    this.stood = '';
  }

  private barState(): BarState {
    return this.held && !this.choosing ? { choosing: false, held: this.held, why: this.why } : { choosing: true };
  }

  /** Nobody picks anything out, or walks up to it. */
  private stop(): void {
    const [{ way }, player] = [this, this.deps.world.getPlayer()];
    this.choosing = false;
    this.way = null;
    this.free = [];
    for (const frame of this.frames.values()) frame.remove();
    this.frames.clear();
    if (way && player.isBoundFor(way.hooks)) player.releaseDevice();
  }

  private frame(item: FurnitureItem): void {
    if (!this.frames.has(item.id)) this.frames.set(item.id, new FloorFrame(this.deps.scene));
    this.frames.get(item.id)!.show(pieceBox(item), AMBER);
  }

  /** Frames round whatever can be picked up now. */
  private lookAround(): void {
    const free = toPickUp(this.deps.around);
    if (typeof free === 'string') return this.stop();
    this.free = free;
    for (const [id, frame] of this.frames) {
      if (free.includes(id)) continue;
      frame.remove();
      this.frames.delete(id);
    }
    for (const item of this.items()) this.frame(item);
  }

  /** Where the piece in the arms would stand, and why it can't. */
  private lookAhead(now: number, look: boolean): void {
    if (!this.held || !this.deps.atHand()) {
      this.downFrame.hide();
      this.stood = '';
      return;
    }
    const player = this.deps.world.getPlayer();
    const { x, z } = player.getPosition();
    const stood = [Math.round(x * 5), Math.round(z * 5), Math.round(player.getFacing() * 5), this.turn].join(' ');
    if (!look && (stood === this.stood || now - this.steppedAt < STEP_MS)) return;
    this.steppedAt = now;
    this.stood = stood;
    this.why = whyNotDown(this.deps.around, this.held);
    this.spot = this.why ? null : this.ahead(this.held.kind);
    if (!this.why && !this.spot) this.why = 'no floor';
    if (this.spot) this.downFrame.show(boxAt(this.held.kind, this.spot, this.spot.rot), GREEN);
    else this.downFrame.hide();
  }

  /** Where a piece like this goes: right before the fox, or else as near to that as can be. */
  private ahead(kind: FurnitureKind): (SpawnSpot & { rot: Rot }) | null {
    const player = this.deps.world.getPlayer();
    const [at, facing] = [player.getPosition(), player.getFacing()];
    const rot = rotOnFloor(facing, this.turn);
    const spot = findSpawnSpot(this.deps.world, { id: 'in-arms', kind, pos: { x: 0, z: 0 }, rot, movable: true }, AHEAD, {
      near: spotBefore(at, facing, kind, rot), pad: FURNITURE_DEFS[kind].footprint ? 0 : SLIM, ok: (spot) => farFrom(at, boxAt(kind, spot, rot)) <= REACH,
    });
    return spot && { ...spot, rot };
  }
}
