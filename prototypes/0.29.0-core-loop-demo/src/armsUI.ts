/**
 * ✋ Picking small things up and setting them down, on the screen (arms.ts): frames on the
 * floor round what can be picked up, the walk up to it, the bar at the top of the screen, and
 * a frame where the piece would stand that the fox has in its arms. 🛒 And the same for big
 * ones with a pallet jack: getting one, lifting with it (jackLift.ts), and letting go of it.
 * 🏬 A crate goes in the bay of a rack that the fox stands before, and comes out of one, 🗄️ and a
 * machine in the slots of one for those. 📮 The bar
 * says where one goes that is sent somewhere, and that it has come there.
 *
 * armsHere.ts does it, and armsBar.ts has the words. One of these is kept for as long as the
 * game runs (main.ts), and looks at everything once a frame.
 *
 * Pinned by armsUI.test.ts.
 */

import * as THREE from 'three';
import { JACK, cargo } from './arms';
import type { Carried, Held } from './arms';
import { barHtml, notDownWords, staysWords } from './armsBar';
import type { BarState } from './armsBar';
import { SLIM, boxAt, farFrom, inBox, pieceBox, rotOnFloor, spotBefore, standBy } from './armsFloor';
import type { Spot } from './armsFloor';
import { dueOf, getJack, isSettled, jackHere, jackInHand, letGo, payOf, pickUp, quoteFor, setDown, toPickUp, whyNotDown, whyStays } from './armsHere';
import type { Around, NotDown } from './armsHere';
import { subscribeArms, tendArms } from './armsTab';
import type { DeviceFocusHooks } from './devices';
import { pickPiece } from './firstPersonPick';
import type { PieceHit } from './firstPersonPick';
import { FloorFrame } from './floorFrame';
import { arrivedWords } from './freight';
import { noteJobs } from './jobsHere';
import { FURNITURE, FURNITURE_DEFS } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { frontToFox, lengthwise } from './heldView';
import { Holding } from './holding';
import { showHint } from './hud';
import { besideFox, isAlong, standAtJack, standToLift, underJack, underLoad } from './jackFloor';
import type { AtJack, LiftFrom } from './jackFloor';
import { Glide, JackLift } from './jackLift';
import type { JackPose } from './jackTrail';
import { showLive } from './machinePanel';
import { buildRoomId } from './moduleBuildDoc';
import { oreTotal, type MadeKind } from './ore';
import { inArms } from './orePack';
import { bayView, baysAhead, pieceInBay } from './rackFloor';
import type { InBay } from './rackFloor';
import { RACK, asBay, bayOf, highOf, rackFor, tallInRack } from './racks';
import { findSpawnSpot } from './spawnSpot';
import type { SpawnSpot } from './spawnSpot';
import { blocksInPaws, subscribeBlocks } from './blocksHere';
import type { Stock } from './machining';
import { inPaws } from './spoolHere';
import type { World } from './world';

const AMBER = 0xf0c060;
const GREEN = 0x2fe6a0;
/** A piece goes as near as can be to the spot right before the fox, and its edge no further
 *  from the fox than this, m. */
const AHEAD = [{ margin: 0, within: 3.5 }] as const;
const REACH = 1.4;
/** 🛒 From a jack it goes this far at most from where it is on that. */
const UNDER = [{ margin: 0, within: 1.6 }] as const;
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
/** 🏬 Whoever puts something in a rack is there for that as long as they go no further than
 *  this, m. */
const STAYS = 1;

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

/** Where a fox stands to pick something up, and where its jack is then, if it has or gets one. */
type Stand = Spot & { faceAngle: number } & Partial<Pick<AtJack, 'jack'> & Pick<LiftFrom, 'turn'>>;

/** What a player walks up to, to pick it up, and what their fox was sent there with. */
interface Way {
  /** (As it was when they set out.) */
  item: FurnitureItem;
  hooks: DeviceFocusHooks;
  /** 🏬 Or the bay of a rack that they put in what is on their jack, once that has swung round
   *  to it, and what they were told of that (armsHere.ts quoteFor). */
  into?: InBay;
  quote?: string;
  there?: boolean;
}

/** Where a piece goes that is set down, 🏬 in this bay of a rack maybe. */
type Down = SpawnSpot & { rot: Rot; bay?: string };

/** 🏬 Where a fox that is at `from` stands to take this crate out of its rack, with its paws.
 *  Null for what is in none. */
function standAtBay(item: FurnitureItem, from: Spot): Stand | null {
  const view = item.bay === undefined ? null : bayView(item, from);
  return view && { ...view.front, faceAngle: view.faceAngle };
}

/** Is this still there, where it was? Somebody else may have moved it, or have it by now, 🏬 or
 *  have moved the rack that it is in, or have put something in the bay that it is. */
function isThere({ item, into }: Pick<Way, 'item' | 'into'>): boolean {
  const is = into ? pieceInBay(into.bay, into.kind) : FURNITURE.find(({ id }) => id === item.id);
  return is !== undefined && is.pos.x === item.pos.x && is.pos.z === item.pos.z && is.rot === item.rot;
}

export class ArmsUI {
  /** The player picks something out. */
  private choosing = false;
  /** They are on their way to it. */
  private way: Way | null = null;
  /** How the piece in their arms is turned, or on their jack, 🏬 and which it is of the bays
   *  before the fox that a crate goes in. */
  private turn: Rot = 0;
  private bay = 0;
  /** That piece, as the pack has it, and as everybody sees it. */
  private held: Carried | null = null;
  /** 🧵 Or the yarn, or roll of fabric, in their paws (spoolHere.ts). */
  yarn: MadeKind | null = null;
  /** 🧱 Or metal for a machine (blocksHere.ts). */
  blocks: Stock | null = null;
  private seen = 'null';
  private packLooked = false;
  private room = '';
  private busy = false;
  private told = false;
  private updatedAt = NaN;

  private readonly holding: Holding;
  /** 🛒 Where their jack was as they took hold of it, or last got it under something: that is
   *  told to the others, who work out by themselves how it goes on from there. */
  private at: JackPose | undefined;
  /** 🛒 What it lifts just now, and what goes down from it, or is let go. */
  private lift: { by: JackLift; turn: Rot } | null = null;
  private lifted = false;
  private glides: Glide[] = [];

  private readonly frames = new Map<string, FloorFrame>();
  private readonly downFrame: FloorFrame;
  private free: string[] = [];
  private spot: Down | null = null;
  private why: NotDown | null = null;
  /** 🏬 The bay of a rack that it would stand in, or that this is about, and all that the bar said
   *  of that as it was last seen (armsHere.ts quoteFor): the next press is for that. */
  private into: InBay | undefined;
  private quote = '';
  private lookedAt = -Infinity;
  private steppedAt = -Infinity;
  private stood = '';

  private readonly bar: HTMLElement;
  private readonly showBar: () => void;

  constructor(private readonly deps: ArmsDeps) {
    this.holding = new Holding(deps.world.getPlayer());
    this.downFrame = new FloorFrame(deps.scene);
    this.downFrame.hide();
    this.bar = document.createElement('div');
    this.bar.id = 'arms-bar';
    this.bar.style.cssText = BAR_CSS;
    document.body.appendChild(this.bar);
    this.showBar = showLive(this.bar, {
      html: () => {
        this.quote = quoteFor(cargo(this.held), this.deps.around);
        return barHtml(this.barState());
      },
      press: async (what) => { await this.press(what); },
    });
    subscribeBlocks(() => { this.packLooked = false; });
    subscribeArms(() => { this.lookedAt = -Infinity; });
    document.addEventListener('visibilitychange', () => this.tend());
    this.tend();
  }

  /** Once a second: the player's arms go along to whichever tab they look at (armsTab.ts). */
  tend(): void {
    tendArms(isSettled());
  }

  /** What others see in the player's arms (main.ts players entry), or behind them. */
  shown(): Held | null {
    const [{ held, at }, what] = [this, cargo(this.held)];
    const seen = what && { kind: what.kind, ...(what.crate && { crate: what.crate }), ...(this.turn && { turn: this.turn }) };
    return held?.kind === JACK ? { kind: JACK, ...(seen && { load: seen }), ...(at && { at }) } : seen;
  }

  /** Once a frame. */
  update(now = performance.now()): void {
    const delta = Math.min(0.1, Math.max(0, now - this.updatedAt) / 1000 || 0);
    this.updatedAt = now;
    if (this.room !== buildRoomId()) {
      this.room = buildRoomId();
      this.stop();
      // (What went up or down in there is at rest at once: World takes what is called the same
      // in here, and stands in the same place, as it is.)
      this.lift?.by.end();
      this.lift = null;
      this.glide(Infinity);
      // (And where the jack was in there says nothing in here.)
      this.at = undefined;
      this.straighten();
    }
    if (!this.packLooked) this.lookAtPack();
    const player = this.deps.world.getPlayer();
    // (In the clone vat a fox has nothing in its arms.)
    const shown = player.isVatSpawning() ? null : this.shown();
    const [yarn, blocks] = player.isVatSpawning() ? [null, null] : [this.yarn, this.blocks];
    const seen = JSON.stringify(yarn ?? blocks ?? shown);
    if (seen !== this.seen) {
      this.seen = seen;
      this.holding.show(shown, yarn, blocks);
      this.deps.changed();
      // (It is seen first as it was lifted, and turns from there.)
      if (this.lifted) this.straighten();
      this.lifted = false;
    }
    this.holding.jack?.step(player.getPosition(), player.getDrawnFacing(), player.mesh.rotation.y, player.getDrawnSize(), delta);
    if (this.way && !this.busy && !isThere(this.way)) {
      this.stop();
      showHint(staysWords('gone'));
    }
    // (Whoever turns away on the way there has something else in mind.)
    if (this.way && !player.isBoundFor(this.way.hooks)) this.stop();
    if (this.choosing && !this.deps.atHand()) this.stop();
    this.moveOn(delta);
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
    if (free.length === 0) return showHint(jackInHand() ? 'There is nothing here to lift with it.' : 'There is nothing here that you could carry in your arms.');
    this.stop();
    this.choosing = true;
    this.lookAround();
  }

  /** Walk up to this piece and pick it up, with their jack if they have one. */
  pick(id: string): void {
    const why = whyStays(id, this.deps.around);
    if (why) return showHint(staysWords(why));
    const found = FURNITURE.find((one) => one.id === id);
    const item = found && { ...found };
    const [player, jack] = [this.deps.world.getPlayer(), jackInHand()];
    const from = player.getPosition();
    const stand: Stand | null = !item ? null : jack ? standToLift(item, from) ?? standAtBay(item, from)
      : item.kind === JACK ? standAtJack(item, from) : standAtBay(item, from) ?? standBy(pieceBox(item), from);
    this.stop();
    if (!item || !stand) return showHint(jack ? 'There is no room there to get your pallet jack under it.' : 'There is no way to get to it.');
    this.frame(item, AMBER);
    this.go({ item }, stand, (way) => { if (!this.startLift(item, stand)) void this.arrived(way); });
  }

  /** Walk there, and do this then. */
  private go(to: Omit<Way, 'hooks'>, stand: Stand, there: (way: Way) => void): void {
    const player = this.deps.world.getPlayer();
    const { id, pos: { x, z } } = to.item;
    const way: Way = { ...to, hooks: {
      onArrived: () => {
        // (Whoever sat down gets up first, and may want something else by then.)
        if (this.way !== way) return player.releaseDevice();
        if (stand.jack) this.at = stand.jack;
        there(way);
      },
      requestRelease: () => player.releaseDevice(),
    } };
    this.way = way;
    player.navigateToDevice({
      id, kind: 'cargoCrate', front: { x: stand.x, z: stand.z }, faceAngle: stand.faceAngle,
      eye: new THREE.Vector3(stand.x, 1.6, stand.z), anchor: new THREE.Vector3(x, 0.4, z),
    }, way.hooks);
  }

  /** 🛒 The fox stands where it gets its jack under this piece. False if it has none. */
  private startLift(item: FurnitureItem, { jack: to, turn }: Stand): boolean {
    const { jack } = this.holding;
    if (!jack || !to || turn === undefined) return false;
    this.lift?.by.end();
    this.lift = { turn, by: new JackLift(jack, item, turn, to, () => [FURNITURE.find(({ id }) => id === item.id), this.deps.world.furnitureGroups.get(item.id)]) };
    return true;
  }

  /** 🛒 What is being lifted goes up, and what was set down goes down, 🏬 or into a rack. */
  private moveOn(delta: number): void {
    const is = this.lift?.by.step(delta);
    if (is === 'over') this.lift = null;
    if (is === 'up' && this.way && !this.busy) void this.arrived(this.way);
    if (this.way?.there && !this.busy && !this.holding.jack?.swings) void this.putDown(this.way.into, this.way.quote, this.way);
    this.glide(delta);
  }

  /** So much time goes by for whatever goes down. */
  private glide(delta: number): void {
    this.glides = this.glides.filter((glide) => !glide.step(delta, FURNITURE.find(({ id }) => id === glide.id), this.deps.world.furnitureGroups.get(glide.id)));
  }

  /** The fox is there, and what it lifts with a jack is up: it has it now, or it stays. */
  private async arrived(way: Way): Promise<void> {
    // (Another tab may be at the pack, and the player off to something else meanwhile.)
    const bound = (): boolean => this.deps.world.getPlayer().isBoundFor(way.hooks);
    this.busy = true;
    try {
      const got = await pickUp(way.item.id, this.deps.around, () => bound() && isThere(way));
      if (typeof got === 'string') {
        if (bound()) showHint(staysWords(got));
      } else {
        noteJobs();
        this.lookAtPack(this.lift?.turn);
        this.lifted = this.lift !== null;
        this.lift?.by.end();
        this.lift = null;
        if (!this.told && cargo(this.held)) {
          this.told = true;
          showHint('✋ Walk to where it should go, through doors too, and set it down there.', 6000);
        }
      }
    } finally {
      this.busy = false;
      if (this.way === way) this.stop();
    }
  }

  /** 🛒 The player wants a pallet jack: the one that stands in this room, or else a new one. */
  async getJack(): Promise<void> {
    if (this.busy) return;
    const player = this.deps.world.getPlayer();
    const [here, at] = [jackHere(), player.getPosition()];
    const item = here === null || whyStays(here, this.deps.around) ? undefined : FURNITURE.find(({ id }) => id === here);
    if (item && standAtJack(item, at)) return this.pick(item.id);
    if (player.getSeatedSeatId() !== null || player.isSwimming()) return showHint('Get up first, and then get your pallet jack.');
    if (!this.held) this.at = besideFox(at, player.getFacing());
    const why = await getJack();
    if (why) showHint(staysWords(why));
  }

  /** 🛒 They let go of it, and it stays where it is, if it can. */
  private async letItGo(): Promise<void> {
    if (this.busy || !jackInHand()) return;
    this.busy = true;
    try {
      const { jack } = this.holding;
      const was = jack?.drawn();
      const left = await letGo(({ id, kind }) => {
        const { rot, ...near } = underJack(jack?.pose ?? besideFox(this.deps.world.getPlayer().getPosition(), 0));
        const spot = findSpawnSpot(this.deps.world, { id, kind, pos: { x: 0, z: 0 }, rot, movable: true }, UNDER, { near });
        return spot && { ...spot, rot };
      });
      const stands = left === 'stands' && jackHere();
      if (stands && was) this.glides.push(new Glide(stands, was));
      if (left === 'away') showHint('🛒 It is put away. There is another one on the PACK page of your phone whenever you need it.', 5000);
      else if (left !== 'stands') showHint(staysWords(left));
    } finally {
      this.busy = false;
    }
  }

  /** Set down what the player has in their arms, or on their jack, where the frame is, 🏬 or in
   *  this `bay` of a rack. With a jack the fox goes where that points at the bay first, if there
   *  is room for that. `quote`: what they were told of that (armsHere.ts quoteFor). */
  async setItDown(bay?: string, quote = this.quote): Promise<void> {
    if (this.busy) return;
    // (The bay as the player sees it, and no other: by now somebody else may have put something
    // in there, or have moved the rack.)
    const what = cargo(this.held);
    const into = bay === undefined ? this.into : pieceInBay(bay, what?.kind);
    if (bay !== undefined && !into) return showHint(staysWords('gone'));
    const stand = into && this.holding.jack && !whyNotDown(this.deps.around, what, 'rack') && standToLift(into, this.deps.world.getPlayer().getPosition());
    if (!stand) return this.putDown(into, quote);
    this.stop();
    this.frame(into, GREEN);
    this.go({ item: into, into, quote }, stand, (way) => {
      this.holding.jack?.swingTo(stand.jack);
      way.there = true;
    });
  }

  /** `way`: the fox went there for it. (Another tab may have the pack for a while. In a rack it
   *  goes only while the player is still there for that, and so is the rack, and all is as they
   *  were told: what it is, and what of it is for the room.) */
  private async putDown(into?: InBay, quote?: string, way?: Way): Promise<void> {
    const player = this.deps.world.getPlayer();
    const { x, z } = player.getPosition();
    const still = (): boolean => (way ? player.isBoundFor(way.hooks) : !into || Math.hypot(player.getPosition().x - x, player.getPosition().z - z) < STAYS)
      && (!into || quoteFor(cargo(inArms()), this.deps.around) === quote);
    this.busy = true;
    try {
      const was = this.holding.jack?.drawn();
      const down = await setDown(({ kind }) => {
        const spot = still() && (!into || isThere({ item: into, into })) ? this.ahead(kind, into) : null;
        if (spot && !was) player.faceToward(spot.x, spot.z);
        return spot;
      }, this.deps.around);
      if (typeof down !== 'string') {
        noteJobs();
        if (was) this.glides.push(new Glide(down.id, was));
        if (down.came) showHint(arrivedWords({ id: down.id, label: down.what.crate!.label }, down.got, down.rest), oreTotal(down.rest) > 0 ? 8000 : 5000);
      } else if (still()) showHint(into && down === 'no floor' ? staysWords('gone') : notDownWords(down));
    } finally {
      this.busy = false;
      if (way && this.way === way) this.stop();
    }
  }

  /** The key for all of it: sets down what is in the arms, or on the jack, picks up what is
   *  right before the fox, or else asks what. Together with Shift (`lets`) it lets go of the
   *  jack. */
  key(lets = false): void {
    if (!this.deps.atHand() || this.way) return;
    if (lets) void this.letItGo();
    else if (cargo(this.held)) void this.setItDown();
    else if (this.choosing) this.stop();
    else {
      const near = this.atPaw();
      if (near) this.pick(near);
      else this.choose();
    }
  }

  /** What is in the arms, or on the jack, is turned by a quarter: the bar's button, and a key.
   *  🏬 What has its frame in a rack goes in the next of the bays there instead. */
  turnIt(): void {
    if (!this.held || this.way || !this.deps.atHand()) return;
    if (this.spot?.bay === undefined) this.turn = ((this.turn + 1) % 4) as Rot;
    else this.bay++;
    // (The frame goes there at once: whoever sets it down next means that one.)
    this.steppedAt = -Infinity;
    this.stood = '';
  }

  /** Nothing is picked out any more, nor walked up to, nor lifted. True if something was. */
  cancel(): boolean {
    const was = this.choosing || this.way !== null;
    if (was) this.stop();
    return was;
  }

  /** A click in the room, along this ray. True if it was for a piece to pick up: the nearest
   *  one there. If that has to stay, the player hears why. It is not for what is behind a door
   *  or a keypad (`farToDoor`: how far away that is). */
  click(ray: THREE.Raycaster, farToDoor: () => number): boolean {
    if (!this.choosing) return false;
    const hit = this.hit(ray);
    const floor = ray.ray.intersectPlane(FLOOR, new THREE.Vector3());
    if (farToDoor() < Math.min(hit?.distance ?? Infinity, floor?.distanceTo(ray.ray.origin) ?? Infinity)) return false;
    // (Whoever clicks on a rug may mean the frame that is on it.)
    const flat = !hit || (hit.point.y < FLAT && !this.free.includes(hit.itemId));
    const id = !flat ? hit.itemId : floor ? this.items().find((item) => item.bay === undefined && inBox(floor, pieceBox(item), 0.06))?.id : undefined;
    if (id === undefined) return false;
    this.pick(id);
    return true;
  }

  /** The piece that a click along this ray is on. (One sees through a rack. If it has to stay, a
   *  click on one of its bars is for what can be picked up right behind that.) */
  private hit(ray: THREE.Raycaster): PieceHit | null {
    const all = this.deps.world.furnitureGroups;
    const racks = FURNITURE.filter(({ id, kind }) => kind === RACK && !this.free.includes(id)).map(({ id }) => id);
    const hit = pickPiece(ray, new Map([...all].filter(([id]) => !racks.includes(id))));
    return hit && this.free.includes(hit.itemId) ? hit : pickPiece(ray, all);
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
      .map((item) => ({ id: item.id, far: farFrom(paws, pieceBox(item)), high: highOf(item) }))
      .filter(({ far }) => far < AT_PAW)
      .sort((a, b) => a.far - b.far || b.high - a.high)[0]?.id;
  }

  private async press(what: string): Promise<void> {
    if (what === 'cancel') this.stop();
    else if (what === 'turn') this.turnIt();
    else if (what === 'down') await this.setItDown();
    else if (what === 'choose') this.choose();
    else if (what === 'leave') await this.letItGo();
  }

  /** `turned`: how what is new on the jack is turned there, if it was lifted. */
  private lookAtPack(turned?: Rot): void {
    this.packLooked = true;
    const [was, held] = [cargo(this.held), inArms()];
    const is = cargo(held);
    if (is && (is.id !== was?.id || is.kind !== was.kind)) this.turn = turned ?? (held?.kind === JACK ? lengthwise : frontToFox)(is.kind);
    this.held = held;
    this.yarn = inPaws();
    const blocks = blocksInPaws();
    this.blocks = blocks && { kind: blocks.kind, units: blocks.units };
    this.stood = '';
  }

  /** 🛒 What is on the jack lies along its forks, so that it goes through a door. */
  private straighten(): void {
    const load = jackInHand(this.held)?.load;
    if (load && !isAlong(load.kind, this.turn)) this.turn = ((this.turn + 1) % 4) as Rot;
  }

  private barState(): BarState {
    const [jack, into, bay] = [jackInHand(this.held), asBay(this.way?.into?.bay), asBay(this.spot?.bay)];
    if (into) return { putting: into.no, kind: this.way!.item.kind };
    if (this.way && jack) return { lifting: { kind: this.way.item.kind } };
    if (!this.held || this.choosing) return { choosing: jack ? 'jack' : 'arms' };
    const [what, { around }] = [cargo(this.held), this.deps];
    return { held: this.held, why: this.why, there: payOf(what, around), ...(bay && { bay: bay.no, due: oreTotal(dueOf(what, around).ore) }) };
  }

  /** Nobody picks anything out, or walks up to it, and nothing is lifted any more. */
  private stop(): void {
    const [{ way }, player] = [this, this.deps.world.getPlayer()];
    this.choosing = false;
    this.way = null;
    this.free = [];
    this.lift?.by.drop();
    for (const frame of this.frames.values()) frame.remove();
    this.frames.clear();
    if (way && player.isBoundFor(way.hooks)) player.releaseDevice();
  }

  private frame(item: FurnitureItem, color: number): void {
    if (!this.frames.has(item.id)) this.frames.set(item.id, new FloorFrame(this.deps.scene));
    this.frames.get(item.id)!.show(pieceBox(item), color, item.bay === undefined ? undefined : { from: highOf(item), tall: tallInRack(item.kind) });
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
    for (const item of this.items()) this.frame(item, AMBER);
  }

  /** Where the piece in the arms would stand, or the one on the jack, and why it can't. */
  private lookAhead(now: number, look: boolean): void {
    const what = cargo(this.held);
    if (!what || this.way || !this.deps.atHand()) {
      this.downFrame.hide();
      this.spot = null;
      this.into = undefined;
      this.stood = '';
      return;
    }
    const player = this.deps.world.getPlayer();
    const { x, z } = player.getPosition();
    const stood = [Math.round(x * 5), Math.round(z * 5), Math.round(player.getFacing() * 5), this.turn].join(' ');
    if (!look && (stood === this.stood || now - this.steppedAt < STEP_MS)) return;
    this.steppedAt = now;
    this.stood = stood;
    const into = this.bayAhead(what);
    if (!into) this.bay = 0;
    this.into = into;
    this.why = whyNotDown(this.deps.around, what, into ? 'rack' : 'floor');
    this.spot = this.why ? null : this.ahead(what.kind, into);
    if (!this.why && !this.spot) this.why = 'no floor';
    if (this.spot) this.downFrame.show(boxAt(what.kind, this.spot, this.spot.rot), GREEN, this.spot.bay === undefined ? undefined : { from: highOf({ kind: what.kind, bay: this.spot.bay }), tall: tallInRack(what.kind) });
    else this.downFrame.hide();
  }

  /** 🏬 The bay of a rack before the fox that this goes in, if it is a crate, 🗄️ or a machine: the
   *  next one with each press of the key that turns things. */
  private bayAhead({ kind }: Held): InBay | undefined {
    const player = this.deps.world.getPlayer();
    const bays = rackFor(kind) ? baysAhead(player.getPosition(), player.getFacing(), kind) : [];
    const bay = bays.at(this.bay % Math.max(1, bays.length));
    return bay && pieceInBay(bayOf(bay.rack, bay.no), kind);
  }

  /** Where a piece like this goes: 🏬 in this bay of a rack, or right before the fox, or under
   *  the forks of its jack, or else as near to that as can be. */
  private ahead(kind: FurnitureKind, into?: InBay): Down | null {
    if (into) return { ...into.pos, rot: into.rot, bay: into.bay };
    const player = this.deps.world.getPlayer();
    const [at, facing, jack] = [player.getPosition(), player.getFacing(), this.holding.jack?.pose];
    const under = jack && underLoad(jack, kind, this.turn);
    const rot = under?.rot ?? rotOnFloor(facing, this.turn);
    const spot = findSpawnSpot(this.deps.world, { id: 'in-arms', kind, pos: { x: 0, z: 0 }, rot, movable: true }, under ? UNDER : AHEAD, {
      near: under ?? spotBefore(at, facing, kind, rot), pad: FURNITURE_DEFS[kind].footprint ? 0 : SLIM, ok: (spot) => !!under || farFrom(at, boxAt(kind, spot, rot)) <= REACH,
    });
    return spot && { ...spot, rot };
  }
}
