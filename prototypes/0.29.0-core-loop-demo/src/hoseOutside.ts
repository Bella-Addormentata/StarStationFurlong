/**
 * 🪢 Somebody in a space suit fits a hose between two modules (walkSession.ts flies them). Dorkmo, 2026-12-31: "should we look into allowing players
 * to install them while on a space walk?"
 *
 * At the hatch they take one out of a crate in the airlock. The free ports on all hulls glow green then: they click one end of it on to one, fly
 * over to another module, with the hose behind them, and click the other end on there. Then it is worked by its parts, at either end: the red wheel
 * of the valve lets fuel, water and CO₂ through, out of that module, or shuts it again; the collar sets it to only one of them; and the nut takes the
 * hose off. H does what comes next with it, too, for whoever has no mouse.
 *
 * 🔗 A module that players built all by hand has none to the next one until they fit it so (pipes.ts): then the two have water and CO₂ together.
 *
 * As with the parts of a module (fitOutside.ts), a hose stays in its crate as far as the records go until both of its ends are on (hosesHere.ts); and
 * one that they take off is in a crate at once. So nothing is ever lost out there, whatever comes in between.
 *
 * Pinned by hoseOutside.test.ts.
 */

import * as THREE from 'three';
import type * as Y from 'yjs';
import type { FindSpot } from './cratesHere';
import type { Fluid } from './gasCan';
import { pushWith, type FitSaid } from './handFitting';
import { partsOf } from './hoseHere';
import { HOSE_TUBE, HosesLook, partAt, type HosePart } from './hoseLook';
import { HOSE_REACH, PIPED, carriesInfo, endKey, heldBack, hoseNews, kindsOf, nextCarried, pumped, reaches, sameEnd, tipOf, type HoseEnd, type HoseOn, type Piped, type PortAt } from './hoseLine';
import { hoseNewsIn, hoseRecordsIn } from './hosesDoc';
import { agreeOn, fitHose, hosesToTake, setHose, takeHoseOff, type HoseRoom, type NotHosed } from './hosesHere';
import { hoseModules, hosesAround, isJoined, isOnBoth, keepsTo, spotsAt, type HoseModule, type SpotOf } from './hoseSpots';
import { listed } from './ore';
import { unpiped } from './pipes';
import { RopeLook } from './ropeLook';
import type { SiteRooms } from './siteRooms';
import type { V3 } from './spacewalk';
import { noteHosesInAtlas, readAtlas } from './stationAtlas';
import { co2ToSpare, tanksThere, toSpare, waterToSpare } from './tanksTold';

/** They reach a port from so far, m. */
const ARM = 5;
/** A hose that they are this near to is what the box tells of, m. */
const NEAR = 9;
/** The pointer is on a part, or a port, that is this near to where it points, m. */
const ON = { part: 0.2, port: 0.45 } as const;
/** So often it is looked at what there is by now, s. */
const LOOK_S = 0.4;

/** Somebody else out there, and what they have with them. */
export interface Hoser { id: string; at: V3; yaw: number; pitch: number; fits?: FitSaid }

export interface HoseDeps {
  roomId: string;
  rooms: SiteRooms;
  /** Where the player is, and whether they are at the hatch. */
  me(): { at: V3; yaw: number; pitch: number };
  atHatch(): boolean;
  people(): readonly Hoser[];
  /** Where somebody who is there has what they carry. */
  paws(at: V3, turned: { yaw: number; pitch: number }): V3;
  say(text: string, lasts?: number): void;
  /** How far a spot is from the nearest hull. */
  far(p: V3): number;
  /** They have a hose with them now, or none any more. */
  carries(said: FitSaid['hose'] | null): void;
  /** They have parts for a module in their paws. */
  isBusy(): boolean;
  /** Where a crate finds a place in the airlock, and whether they may edit that. */
  find: FindSpot;
  edits(): boolean;
}

/** What the pointer is on. */
export interface HoseTarget { end: HoseEnd; part: HosePart | 'port' }

/** For the box that says how it stands. */
export interface HoseWords { name: string; state: string; rows: ReadonlyArray<readonly [string, string]> }

/** How much of it a module could let out, as its records have it. */
function toGive(doc: Y.Doc, carries: Piped): number {
  if (!tanksThere(doc)) return Infinity;
  return carries === 'water' ? waterToSpare(doc) : carries === 'carbondioxide' ? co2ToSpare(doc) : Math.min(...Object.values(toSpare(doc)));
}

const vec = ({ x, y, z }: V3): THREE.Vector3 => new THREE.Vector3(x, y, z);

const WHY: Readonly<Record<NotHosed, string>> = {
  coming: 'This room is still on its way. Try again in a moment.',
  none: 'The hose isn’t in its crate any more.',
  taken: 'There is a hose on that port already.',
  'not yours': 'Only who may edit one of the two modules can do that.',
  gone: 'Somebody has taken it off already.',
  open: 'Shut the valve first: the collar only turns while nothing goes through.',
  back: 'Another hose brings the same back from there. Shut that one first.',
  many: 'There are too many crates in the airlock to put it into one. It stays on.',
  'no floor': 'No crate of yours in the airlock has room for it, and there is no place for a new one. It stays on.',
  unsaved: 'This computer can’t keep what you do just now.',
};
const HOW_TO = 'Hoses are made at a WORKBENCH, out of round tubes, valves and insulation. Carry the crate with one into the airlock.';

export class HoseOutside {
  readonly group = new THREE.Group();
  private readonly modules: HoseModule[];
  private readonly spot: SpotOf;
  private readonly looks: HosesLook;
  private hoses: HoseOn[] = [];
  /** The one that they have with them: the crate that it is in by the records, and the port that its one end is on. */
  private hand: { crate: string; from?: HoseEnd } | null = null;
  /** The modules that are joined for good and have none between them yet, two by two. */
  private bare: Array<readonly [string, string, boolean]> = [];
  private readonly lines = new Map<string, { from: string; look: RopeLook }>();
  private readonly read = new Map<string, string>();
  private lookIn = 0;
  private isAtIt = false;
  private isDone = false;
  /** Where a port is that is too far from them yet: they turn to it (walkSession.ts). */
  sought: THREE.Vector3 | null = null;

  constructor(private readonly deps: HoseDeps) {
    this.modules = hoseModules(deps.roomId);
    this.spot = spotsAt(this.modules);
    this.looks = new HosesLook(this.modules, true, deps.far);
    this.group.add(this.looks.group);
    this.look();
  }

  /** They have a hose with them. */
  get has(): boolean {
    return this.hand !== null;
  }
  /** How hard their thrusters push them with that. */
  get push(): number {
    return pushWith(this.hand ? 1 : 0);
  }

  // ── What there is ──────────────────────────────────────────────────────────

  private rooms(): HoseRoom[] {
    return this.deps.rooms.now().map(({ room, doc, tell }) => ({ room, doc, ...(tell ? { tell } : { edits: () => this.deps.edits() }) }));
  }
  private name(room: string): string {
    return this.modules.find((one) => one.room === room)?.name || (room === this.deps.roomId ? 'the airlock’s module' : 'the other module');
  }

  private look(): void {
    const rooms = this.rooms();
    let isNew = false;
    for (const { room, doc } of rooms) {
      const news = hoseNewsIn(doc, room);
      const is = JSON.stringify(news);
      if (this.read.get(room) === is) continue;
      this.read.set(room, is);
      isNew = true;
      // (main.ts sees to the one that they went out from.)
      if (room !== this.deps.roomId) noteHosesInAtlas(room, news);
    }
    if (isNew) rooms.forEach((a, i) => rooms.slice(i + 1).forEach((b) => agreeOn(a, b)));
    this.hoses = hosesAround(this.modules, rooms.map(({ doc }) => hoseNews(hoseRecordsIn(doc))));
    this.looks.show(this.hoses);
    const atlas = readAtlas();
    this.bare = this.modules.flatMap(({ room }) => unpiped(atlas, room).flatMap(({ room: to, lacks, shut }) => (lacks.length === PIPED.length && room < to && this.modules.some((one) => one.room === to) ? [[room, to, shut.length > 0] as const] : [])));
    if (this.hand && !this.isAtIt && hosesToTake().length === 0) {
      this.drop();
      this.deps.say(WHY.none);
    }
    this.looks.glow(new Set(this.hand ? this.usable().map(({ end }) => endKey(end)) : []));
  }

  private onPort(end: HoseEnd): HoseOn | undefined {
    return this.hoses.find(({ ends }) => ends.some((one) => sameEnd(one, end)));
  }
  /** Is that end of it to be seen there? (One that doesn't reach hangs on one of its ports.) */
  private isThere(hose: HoseOn, end: HoseEnd): boolean {
    return isOnBoth(hose, this.spot) || sameEnd(hose.ends[keepsTo(hose)], end);
  }

  private ports(): Array<{ end: HoseEnd; at: PortAt; far: number }> {
    const { at } = this.deps.me();
    return this.modules.flatMap(({ room, ports }) => ports.map((one, port) => ({ end: { room, port }, at: one, far: vec(tipOf(one)).distanceTo(vec(at)) })));
  }
  /** The ports that the end in their paws could go on. */
  private usable(): ReturnType<HoseOutside['ports']> {
    const from = this.hand?.from;
    const start = from && this.spot(from);
    return this.ports().filter(({ end, at }) => !this.onPort(end) && (!start || (end.room !== from.room && reaches(start, at)))).sort((a, b) => a.far - b.far);
  }
  /** The ends of hoses out there, the nearest first. */
  private fitted(): Array<{ end: HoseEnd; hose: HoseOn; at: PortAt; far: number }> {
    return this.ports().flatMap((one) => { const hose = this.onPort(one.end); return hose && this.isThere(hose, one.end) ? [{ ...one, hose }] : []; }).sort((a, b) => a.far - b.far);
  }

  // ── What they do ───────────────────────────────────────────────────────────

  /** What H does just now. */
  private next(): { label: string; does(): void } | null {
    if (this.hand) {
      const [port] = this.usable();
      return port && port.far <= ARM ? { label: 'CLIP IT ON (H)', does: () => void this.clip(port.end) } : null;
    }
    if (this.mayTake()) return { label: 'TAKE A HOSE (H)', does: () => this.take() };
    const [near] = this.fitted();
    return near && near.far <= ARM && isOnBoth(near.hose, this.spot) ? { label: near.hose.to === null ? 'OPEN THE HOSE (H)' : 'SHUT THE HOSE (H)', does: () => void this.turn(near.hose, near.end) } : null;
  }
  get button(): string | null {
    return this.isAtIt || this.deps.isBusy() ? null : this.next()?.label ?? null;
  }

  press(): void {
    const { deps } = this;
    if (this.isAtIt) return;
    if (deps.isBusy()) return deps.say('You have no paw free: weld on what you have first, or go in once to put it back.');
    const next = this.next();
    if (next) return next.does();
    if (!this.hand) return deps.say(this.ofOthers() < hosesToTake().length ? 'There is a hose in the airlock. Take it at the hatch.' : HOW_TO);
    const [port] = this.usable();
    if (port) return this.seek(port.at, port.far);
    deps.say(this.modules.length > 1 ? 'No free port of another module is in reach of this hose.' : 'There is no other module here for it to go to.');
  }

  /** So many of those in the crates others have in their paws. */
  private ofOthers(): number {
    return this.deps.people().filter(({ fits }) => fits?.hose).length;
  }
  private mayTake(): boolean {
    return this.hand === null && this.deps.atHatch() && this.ofOthers() < hosesToTake().length;
  }
  private take(): void {
    this.hand = { crate: hosesToTake()[this.ofOthers()] };
    this.deps.say(`You take a hose. Its ends go on the ports that glow green, on two modules up to ${HOSE_REACH} m apart: click on one of them there.`, 9000);
    this.tell();
  }
  /** It is in its crate again. (By the records it never left that.) */
  drop(): void {
    if (!this.hand) return;
    this.hand = null;
    this.tell();
  }

  private seek(at: PortAt, far: number): void {
    this.sought = vec(tipOf(at));
    this.deps.say(`That port is ${Math.ceil(far)} m off, right ahead of you: fly closer.`);
  }

  /** The end in their paws goes on that port. */
  private async clip(end: HoseEnd): Promise<void> {
    const { hand, deps } = this;
    if (!hand) return;
    const { from } = hand;
    if (from && sameEnd(from, end)) {
      this.hand = { crate: hand.crate };
      deps.say('You unclip it: all of the hose is in your paws again.');
      return this.tell();
    }
    if (this.onPort(end)) return deps.say(WHY.taken);
    if (!from) {
      if (this.modules.length < 2) return deps.say('There is no other module here for it to go to.');
      this.hand = { crate: hand.crate, from: end };
      deps.rooms.call([end.room]);
      deps.say(`One end is on. Take the other one to a green port of another module: the hose is ${HOSE_REACH} m long.`, 8000);
      return this.tell();
    }
    if (from.room === end.room) return deps.say('Its other end is on this module already. This one goes to another module.');
    const [a, b] = [from, end].map((one) => this.spot(one));
    if (!a || !b || !reaches(a, b)) return deps.say(`The hose is too short to get there: it is ${HOSE_REACH} m long.`);
    const rooms = await this.both([from, end]);
    if (!rooms) return;
    const here = hosesToTake();
    const is = await this.does(() => fitHose(here.includes(hand.crate) ? hand.crate : here[0] ?? hand.crate, [from, end], rooms));
    if (is === null) return;
    if (typeof is === 'string') {
      if (is === 'none') this.drop();
      if (is === 'taken') this.hand = { crate: hand.crate };
      deps.say(WHY[is]);
      return this.tell();
    }
    this.hand = null;
    deps.say(isJoined(from.room, end.room)
      ? '✅ The hose is on, and still shut. Turn the red wheel at either end: then the two have water and CO₂ together, and ships that fill up get fuel out of both.'
      : '✅ The hose is on, and still shut. The red wheel at either end lets fuel, water and CO₂ out of the module there, into the other one. The collar sets it to only one of them.', 10_000);
    this.tell();
  }

  /** The records of both, if there is a line to them; or they hear that there is none yet. */
  private async both(ends: readonly [HoseEnd, HoseEnd]): Promise<[HoseRoom, HoseRoom] | null> {
    const rooms = this.rooms();
    const [a, b] = ends.map(({ room }) => rooms.find((one) => one.room === room));
    if (a && b) return [a, b];
    this.deps.rooms.call(ends.map(({ room }) => room));
    this.deps.say(`${this.name(ends[a ? 1 : 0].room)} doesn’t answer yet. Try again in a moment.`);
    return null;
  }
  /** Those of the two that can be read. */
  private some({ ends }: HoseOn): HoseRoom[] {
    this.deps.rooms.call(ends.map(({ room }) => room));
    const rooms = this.rooms().filter(({ room }) => ends.some((end) => end.room === room));
    if (rooms.length === 0) this.deps.say(`${this.name(ends[0].room)} doesn’t answer yet. Try again in a moment.`);
    return rooms;
  }
  /** One thing at a time. Null once they are in again. */
  private async does<T>(what: () => Promise<T>): Promise<T | NotHosed | null> {
    this.isAtIt = true;
    const is = await what().catch((): NotHosed => 'unsaved');
    this.isAtIt = false;
    this.lookIn = 0;
    return this.isDone ? null : is;
  }

  /** The wheel at that end: it lets something out of the module there, or shuts it. */
  private async turn(hose: HoseOn, end: HoseEnd): Promise<void> {
    if (!isOnBoth(hose, this.spot)) return this.deps.say('Its other end is on a module that isn’t near any more. It works again as soon as that is back.');
    const rooms = this.some(hose);
    if (rooms.length === 0) return;
    const to = hose.to !== null ? null : sameEnd(hose.ends[0], end) ? 1 : 0;
    const why = await this.does(() => setHose(hose, { to }, rooms));
    if (this.isDone) return;
    if (why) return this.deps.say(why === 'not yours' && to !== null ? `Only who may edit ${this.name(end.room)} lets something out of it.` : WHY[why]);
    this.look();
    this.deps.say(to === null ? 'You shut it: nothing goes through.' : this.openWords(hose, to, rooms), 9000);
  }
  private openWords({ ends, carries }: HoseOn, to: 0 | 1, rooms: readonly HoseRoom[]): string {
    const [from, into] = [ends[to === 0 ? 1 : 0].room, ends[to].room];
    const [a, b] = [this.name(from), this.name(into)];
    const goes = pumped(carries, isJoined(from, into));
    if (goes.length === 0) {
      return `Open: ${[...carries === 'fuel' ? [] : [`${a} and ${b} have ${carries === 'all' ? 'water and CO₂' : carriesInfo(carries).name} together now`], ...carries === 'all' ? ['ships that fill up get fuel out of both'] : []].join(', and ')}.`;
    }
    const nameOf = (kinds: readonly Piped[]): string => listed(kinds.map((kind) => carriesInfo(kind).name));
    const hasTank = (kind: Piped) => (room: string): boolean => !rooms.some((one) => one.room === room && this.tank(one, partsOf(kind)) === null);
    const fits = goes.filter((kind) => [from, into].every(hasTank(kind)));
    if (fits.length === 0) {
      const lacks = [from, into].find((room) => !goes.some((kind) => hasTank(kind)(room)));
      return lacks === undefined ? 'It is open, but the two have no tanks for the same things.' : `It is open, but ${this.name(lacks)} has no tank for ${goes.length > 1 ? 'any of it' : nameOf(goes)}.`;
    }
    const source = rooms.find(({ room }) => room === from);
    const some = fits.filter((kind) => !source || toGive(source.doc, kind) >= 1);
    if (some.length === 0) {
      const stays = fits.includes('fuel') ? ': the last 100 fuel stay there, and so does fuel it got for free' : '';
      return `It is open, but ${a} has no ${nameOf(fits).replace(' and ', ' or ')} to spare${stays}. The wheel at the other end sends it the other way.`;
    }
    return `Open: ${nameOf(some)} ${some.length > 1 ? 'go' : 'goes'} from ${a} to ${b} ${some.length > 1 ? 'by themselves' : 'by itself'}, for as long as somebody is in one of the two.`;
  }
  private async setCollar(hose: HoseOn): Promise<void> {
    const rooms = this.some(hose);
    if (rooms.length === 0) return;
    const carries = nextCarried(hose.carries);
    const why = await this.does(() => setHose(hose, { carries }, rooms));
    if (this.isDone) return;
    if (why) return this.deps.say(WHY[why]);
    this.look();
    this.deps.say(`${carriesInfo(carries).icon} It is set to ${carriesInfo(carries).name} now.`);
  }
  private async unscrew(hose: HoseOn, end: HoseEnd): Promise<void> {
    const { deps } = this;
    if (this.hand) return deps.say('You have a hose in your paws already.');
    const rooms = this.some(hose);
    if (rooms.length === 0) return;
    const other = isOnBoth(hose, this.spot) ? hose.ends.find((one) => !sameEnd(one, end)) : undefined;
    const is = await this.does(() => takeHoseOff(hose, rooms, deps.find));
    if (is === null) return;
    if (typeof is === 'string') return deps.say(WHY[is]);
    this.hand = { crate: is.crate, ...(other && { from: other }) };
    deps.say(other ? 'It is off here. Clip this end on somewhere else, or fly over and unclip the other one.' : 'You have the hose in your paws again.', 8000);
    this.tell();
  }

  // ── The pointer ────────────────────────────────────────────────────────────

  /** What is there under the pointer, that no hull is in front of. */
  pick(ray: THREE.Ray): HoseTarget | null {
    if (this.deps.isBusy()) return null;
    let [best, least]: [HoseTarget | null, number] = [null, Infinity];
    const see = (end: HoseEnd, part: HoseTarget['part'], at: THREE.Vector3, most: number): void => {
      const off = ray.distanceToPoint(at);
      // (From far off a little is a lot.)
      const long = at.distanceTo(ray.origin);
      if (off > Math.max(most, long * 0.02) || off + long * 0.001 >= least || this.isHidden(ray.origin, at)) return;
      [best, least] = [{ end, part }, off + long * 0.001];
    };
    for (const { end, at } of this.ports()) {
      const hose = this.onPort(end);
      if (hose && this.isThere(hose, end)) for (const part of ['valve', 'collar', 'nut'] as const) see(end, part, partAt(at, part), ON.part);
      else see(end, 'port', vec(tipOf(at)), ON.port);
    }
    return best;
  }
  private isHidden(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const long = from.distanceTo(to);
    for (let off = 0.4; off < long - 0.5; off += 0.4) {
      if (this.deps.far(from.clone().lerp(to, off / long)) <= 0) return true;
    }
    return false;
  }

  /** Light it up, and say what it is. */
  point(at: HoseTarget | null): string | null {
    this.looks.light(at && at.part !== 'port' ? { key: endKey(at.end), part: at.part } : null);
    if (!at) return null;
    const hose = this.onPort(at.end);
    if (at.part === 'port' || !hose) {
      if (hose) return `A hose belongs here that hangs at ${this.name(hose.ends[keepsTo(hose)].room)} now.`;
      if (!this.hand) return `A port for a hose, on ${this.name(at.end.room)}.`;
      return this.hand.from && sameEnd(this.hand.from, at.end) ? 'Click to unclip the hose.' : 'Click to clip the hose on here.';
    }
    const { icon, name } = carriesInfo(hose.carries);
    if (at.part === 'nut') return 'The nut. Click to take the hose off.';
    if (at.part === 'collar') return hose.to === null ? `The collar is set to ${icon} ${name}. Click for ${carriesInfo(nextCarried(hose.carries)).name}.` : `${icon} It carries ${name}. ${WHY.open}`;
    if (hose.to !== null) return 'The valve is open. Click to shut it.';
    const isFor = pumped(hose.carries, isJoined(hose.ends[0].room, hose.ends[1].room)).length === 0;
    return `The valve is shut. Click to ${isFor ? 'open it' : `let ${name} out of ${this.name(at.end.room)}`}.`;
  }

  /** They click on it. */
  click({ end, part }: HoseTarget): void {
    if (this.isAtIt) return;
    const at = this.spot(end);
    if (!at) return;
    const far = vec(tipOf(at)).distanceTo(vec(this.deps.me().at));
    if (far > ARM) return this.seek(at, far);
    const hose = this.onPort(end);
    if (part === 'port' || !hose) {
      if (this.hand) void this.clip(end);
      else this.deps.say(this.point({ end, part }) ?? '');
    } else if (part === 'valve') void this.turn(hose, end);
    else if (part === 'collar') void this.setCollar(hose);
    else void this.unscrew(hose, end);
  }

  // ── Every frame ────────────────────────────────────────────────────────────

  /** The hose gets no longer than it is: whoever has its one end is held back there. */
  hold(walk: { at: V3; v: V3 }): void {
    const from = this.hand?.from && this.spot(this.hand.from);
    if (from) heldBack(walk, tipOf(from));
  }

  tick(dt: number): void {
    this.lookIn -= dt;
    if (this.lookIn <= 0) {
      this.lookIn = LOOK_S;
      this.look();
    }
    this.looks.tick(dt);
    const { me, people, paws } = this.deps;
    const seen = new Set<string>();
    const all = [{ id: '', ...me(), from: this.hand?.from }, ...people().map(({ id, at, yaw, pitch, fits }) => ({ id: `@${id}`, at, yaw, pitch, from: fits?.hose?.from }))];
    for (const { id, from, at, yaw, pitch } of all) {
      const port = from && this.spot(from);
      if (!port) continue;
      seen.add(id);
      const [tip, paw] = [tipOf(port), paws(at, { yaw, pitch })];
      let line = this.lines.get(id);
      if (line?.from !== endKey(from)) {
        line?.look.dispose();
        line = { from: endKey(from), look: new RopeLook(tip, paw, HOSE_TUBE) };
        this.lines.set(id, line);
        this.group.add(line.look.mesh);
      }
      line.look.rope.step(tip, paw, dt, this.deps.far);
      line.look.show();
    }
    for (const [id, { look }] of [...this.lines]) {
      if (seen.has(id)) continue;
      look.dispose();
      this.lines.delete(id);
    }
  }

  private tell(): void {
    this.sought = null;
    this.lookIn = 0;
    this.deps.carries(this.hand && (this.hand.from ? { from: this.hand.from } : {}));
  }

  /** What is in a module's tanks of that, as its records have it. Null where it has none for it. */
  private tank({ doc }: Pick<HoseRoom, 'doc'>, parts: readonly Fluid[]): { has: number; holds: number } | null {
    const tanks = tanksThere(doc);
    // (Nobody has looked yet.)
    if (!tanks) return { has: NaN, holds: NaN };
    const all = parts.flatMap((kind) => tanks.filter((one) => one.kind === kind && one.holds > 0));
    return all.length < parts.length ? null : { has: Math.min(...all.map(({ has }) => has)), holds: Math.min(...all.map(({ holds }) => holds)) };
  }

  /** …in a few words. */
  private tankWords(one: HoseRoom | undefined, kinds: readonly Piped[]): string {
    const all = kinds.map((kind) => [kind, one ? this.tank(one, partsOf(kind)) : undefined] as const);
    if (all.every(([, tank]) => tank === null)) return 'NO TANK';
    if (all.some(([, tank]) => tank === undefined || Number.isNaN(tank?.has))) return '…';
    return all.length === 1 ? `${all[0][1]!.has} OF ${all[0][1]!.holds}` : all.flatMap(([kind, tank]) => (tank ? [`${carriesInfo(kind).icon} ${tank.has}`] : [])).join(' ');
  }

  /** How the one in their paws stands, or the one that they are near, or that there is none where there should be. */
  words(): HoseWords | null {
    const { hand } = this;
    const lacking = this.bare.slice(0, 2).map(([a, b, isShut]) => [`${this.name(a)} ↔ ${this.name(b)}`, isShut ? 'SHUT' : 'NO HOSE'] as const);
    if (hand) {
      const from = hand.from && this.spot(hand.from);
      if (!from) return { name: '🪢 A HOSE', state: 'IN YOUR PAWS', rows: lacking };
      return { name: '🪢 A HOSE', state: `${Math.round(vec(tipOf(from)).distanceTo(vec(this.deps.me().at)))} OF ${HOSE_REACH} m`, rows: [['ONE END IS ON', this.name(hand.from!.room)]] };
    }
    const [near] = this.fitted();
    if (!near || near.far > NEAR) {
      const isNear = this.ports().some(({ end, far }) => far <= NEAR && this.bare.some(([a, b]) => a === end.room || b === end.room));
      return isNear ? { name: '🪢 NO WATER, FUEL OR CO₂', state: '', rows: lacking } : null;
    }
    const { hose } = near;
    const { icon, name } = carriesInfo(hose.carries);
    const title = hose.carries === 'all' ? '🪢 A HOSE' : `🪢 ${icon} ${name.toUpperCase()}`;
    if (!isOnBoth(hose, this.spot)) return { name: title, state: 'HANGS HERE', rows: [['ITS OTHER END IS NOT NEAR', '']] };
    this.deps.rooms.call(hose.ends.map(({ room }) => room));
    const rooms = this.rooms();
    const row = ({ room }: HoseEnd): readonly [string, string] => [this.name(room), this.tankWords(rooms.find((is) => is.room === room), kindsOf(hose.carries))];
    const { to, ends } = hose;
    const [a, b] = to === 0 ? [ends[1], ends[0]] : ends;
    const isFor = pumped(hose.carries, isJoined(a.room, b.room)).length === 0 ? '▲▼ FOR BOTH' : '▼';
    return { name: title, state: to === null ? 'SHUT' : 'OPEN', rows: [row(a), [to === null ? '✕' : isFor, ''], row(b)] };
  }

  dispose(): void {
    this.isDone = true;
    if (this.hand) this.deps.carries(null);
    this.hand = null;
    for (const { look } of this.lines.values()) look.dispose();
    this.lines.clear();
    this.looks.dispose();
    this.group.removeFromParent();
  }
}
