/**
 * 🧑‍🏭 Somebody in a space suit builds a module by hand (walkSession.ts flies them): at the hatch they take the parts that come next out of the
 * crates in the airlock, fly over with them, click on the ghost of a part to set it in its place, and weld it on. Dorkmo, 2026-12-31: "fly back and
 * forth to the airlock to grab the next piece of the new module and then click the ghosted part to install the next part? Perhaps we could have a
 * small hand held welder?"
 *
 * What they have with them stays in its crate as far as the records go, until it is welded on (handFitHere.ts): so nothing is ever lost out there,
 * and whoever goes in with a part still in their paws has put it back.
 *
 * What goes where, and how long it takes, is handFitting.ts's; siteOutside.ts draws the modules, and siteRooms.ts says which there are.
 *
 * Pinned by fitOutside.test.ts.
 */

import * as THREE from 'three';
import { isAllByHand, unitsOfSteps, type BuildUnit } from './buildUnits';
import { cargoList, unitsWords, type Cargo, type CargoKind } from './cargo';
import { boxOf, mayOpen } from './crates';
import { crateOf, crates } from './cratesDoc';
import { FITTERS, goesAs, isMadeToFit } from './fitKinds';
import { fitPart, partsToTake, sitesIn, type NotFitted } from './handFitHere';
import { MOST_PARTS, SPOTS, fitting, isHeld, nextSpot, placesFor, pushWith, spotSeconds, toTake, workAt, type FitSaid, type Fitting, type InHand, type InStock } from './handFitting';
import { getIdentityPub } from './keypair';
import { eachKind, jobIdOf, percentDone, stepName, type Materials } from './moduleBuild';
import { farFrom, type Body } from './hullFitting';
import { noOre } from './ore';
import { SiteOutside } from './siteOutside';
import type { RoomOutside, SiteRooms } from './siteRooms';
import { learn, skillLevel, skillLine } from './skillsHere';
import { ROUND, type V3 } from './spacewalk';
import { toolsHere } from './trunksHere';
import { Arc, WeldLook } from './weldLook';

/** They reach a part or a spot from so far, m, and let go of one that they are so far from. */
const ARM = 5;
const LET_GO = 8;
/** The pointer is on a spot that is this near to where it points, m. */
const ON_SPOT = 0.45;
/** So often it is looked at what there is of the modules by now, s. */
const LOOK_S = 0.5;
/** So many ghosts of what is to come, for whoever has nothing with them yet. */
const COMING = MOST_PARTS;
/** ASSEMBLY that one learns no further by it. */
const TEACHES = 60;

/** Somebody else out there, and what they are at. */
export interface Fitter { id: string; at: V3; fits?: FitSaid }

export interface FitDeps {
  rooms: SiteRooms;
  /** Where the player is, and whether they are at the hatch. */
  at(): V3;
  atHatch(): boolean;
  people(): readonly Fitter[];
  say(text: string, lasts?: number): void;
  /** Nobody flies through these any more: the tube to a module, and its hull once that is whole. */
  solid(bodies: readonly Body[]): void;
  /** They carry something else now, or work on something else. */
  carries(said: FitSaid | null): void;
}

/** What the pointer is on. */
export type Target = { what: 'ghost'; no: number } | { what: 'spot'; i: number };

/** For the box that says how it stands. */
export interface FitWords {
  name: string;
  percent: number;
  /** What is done now, and what that still takes. */
  step: string;
  needs: string;
  has: string;
  /** At the hatch, with paws free for more. */
  mayTake: boolean;
}

interface Site { key: string; room: RoomOutside; look: SiteOutside; /** It isn't built there any more: it was whole. */ isOver: boolean; /** What of it nobody flies through. */ solid: Set<Body> }
interface Work { site: Site; unit: BuildUnit; fit: Fitting; spots: THREE.Vector3[]; look: WeldLook; welder: boolean; isSaving: boolean }

const vec = ({ x, y, z }: V3): THREE.Vector3 => new THREE.Vector3(x, y, z);
const handsWords = (has: ReadonlyArray<Pick<InHand, 'kind'>>): string => {
  const all: Cargo = noOre();
  for (const { kind } of has) all[kind] = (all[kind] ?? 0) + 1;
  return cargoList(all);
};
/** What a module takes, called by the parts that are made to fit. */
const needsWords = (needs: Materials): string => handsWords((['beam', 'plate', 'insulation', 'copper'] as const).flatMap((kind) => Array.from({ length: needs[kind] }, () => ({ kind: FITTERS[kind][0] }))));

const WHY: Readonly<Record<NotFitted, string>> = {
  coming: 'This room is still on its way. Try again in a moment.',
  gone: 'This module isn’t being built any more.',
  on: 'Somebody was quicker: there is one in that place already.',
  none: 'That part isn’t in its crate any more.',
  unsaved: 'This computer can’t keep what you do just now.',
};

const tooFar = (far: number): string => `The green ghost is ${Math.ceil(far)} m off, right ahead of you: fly closer.`;

/** A hand welder that one may use out there: one in the trunk of the airlock, or in its crate there. */
export const welderHere = (): boolean =>
  toolsHere().has('welder') || crates().some((crate) => crate.stands && boxOf(crate)?.kind === 'welder' && mayOpen(crate.label, getIdentityPub()));

export class FitOutside {
  readonly group = new THREE.Group();
  private readonly sites = new Map<string, Site>();
  private hands: InHand[] = [];
  private work: Work | null = null;
  private lookIn = 0;
  private near: Site | null = null;
  /** Which spot is burning now. */
  private burns: number | null = null;
  private readonly arcs = new Map<string, Arc>();
  private isDone = false;
  /** Where what they have goes, while they are too far from there: they turn to it (walkSession.ts). */
  sought: THREE.Vector3 | null = null;

  constructor(private readonly deps: FitDeps) {
    this.lookAt(0);
  }

  /** They hold on to what they are fitting. */
  get holdsOn(): boolean {
    return this.work !== null;
  }
  /** The spot that they are at, or that comes next. */
  get worksAt(): THREE.Vector3 | null {
    const { work } = this;
    return work && work.spots[this.burns ?? Math.max(0, nextSpot(work.fit))];
  }
  get isWelding(): boolean {
    return this.burns !== null && this.work?.welder === true;
  }
  /** Hulls that are nearly closed, with the player outside: neither they nor what looks after them is to get through the plates by itself. */
  shut(): Body[] {
    return [...this.sites.values()].flatMap(({ look: { body, now }, solid }) => (now.step >= 2 && !solid.has(body) && farFrom(body, this.deps.at()) > 0 ? [body] : []));
  }
  /** How hard their thrusters push them, with all that they carry. */
  get push(): number {
    return pushWith(this.hands.length + (this.work ? 1 : 0));
  }

  // ── What there is ──────────────────────────────────────────────────────────

  private lookAt(dt: number): void {
    this.lookIn -= dt;
    if (this.lookIn > 0) return;
    this.lookIn = LOOK_S;
    this.read();
  }

  /** `own`: what the player put on just now. */
  private read(own: readonly number[] = []): void {
    const seen = new Set<string>();
    for (const room of this.deps.rooms.now()) {
      for (const build of sitesIn(room.doc)) {
        const key = `${room.room} ${jobIdOf(build.record)}`;
        seen.add(key);
        const had = this.sites.get(key);
        if (had) {
          had.room = room;
          had.look.show(build, own);
          continue;
        }
        const door = room.door(build.record.doorId);
        if (!door) continue;
        const look = new SiteOutside(build, door, room.at);
        this.group.add(look.group);
        this.sites.set(key, { key, room, look, isOver: false, solid: new Set() });
      }
      // (One that was whole is joined to its door by now, and stays where it is.)
      for (const site of [...this.sites.values()]) {
        if (site.room.room !== room.room || seen.has(site.key) || site.isOver) continue;
        if (this.isWhole(site)) site.isOver = true;
        else this.drop(site);
      }
    }
    for (const site of this.sites.values()) {
      // (Whoever is still in there gets out of it first.)
      const { look: { body, tubes }, solid } = site;
      const now = [...tubes, ...(this.isWhole(site) ? [body] : [])].filter((one) => !solid.has(one) && farFrom(one, this.deps.at()) >= ROUND);
      if (now.length === 0) continue;
      now.forEach((one) => solid.add(one));
      this.deps.solid(now);
    }
    this.checkHands();
    this.choose();
  }

  private isWhole = ({ look }: Site): boolean => look.now.step >= look.build.record.steps.length;

  private drop(site: Site): void {
    if (this.work?.site === site) this.letGo('gone');
    if (this.near === site) this.near = null;
    site.look.dispose();
    this.sites.delete(site.key);
  }

  /** Somebody may have taken it out of its crate, or the crate away. */
  private checkHands(): void {
    const left = new Map<string, number>();
    const own = this.work ? [this.work.fit.part, ...this.hands] : this.hands;
    const kept = own.filter(({ crate, kind }) => {
      const key = `${crate} ${kind}`;
      const n = left.get(key) ?? partsToTake(crateOf(crate), kind);
      left.set(key, n - 1);
      return n > 0;
    });
    if (kept.length === own.length) return;
    if (this.work && kept[0] !== this.work.fit.part) this.dropWork();
    this.hands = kept.filter((one) => one !== this.work?.fit.part);
    this.deps.say(WHY.none);
    this.tell();
  }

  /** The nearest one that there is something to do at. */
  private choose(): void {
    const at = vec(this.deps.at());
    const far = ({ look }: Site): number => look.view.group.getWorldPosition(new THREE.Vector3()).distanceTo(at);
    this.near = this.work?.site ?? [...this.sites.values()].filter((site) => !site.isOver && !this.isWhole(site)).sort((a, b) => far(a) - far(b))[0] ?? null;
    for (const site of this.sites.values()) site.look.haunt(site === this.near ? this.ghosts(site) : []);
  }

  /** The places that nobody is at, robots or players. */
  private free(site: Site): BuildUnit[] {
    const taken = new Set(this.deps.people().flatMap(({ fits }) => (fits?.at?.job === site.look.job ? [fits.at.no] : [])));
    if (this.work?.site === site) taken.add(this.work.unit.no);
    return site.look.now.open.filter(({ no }) => !taken.has(no));
  }

  private ghosts(site: Site): Array<{ no: number; mine: boolean }> {
    const free = this.free(site);
    const mine = placesFor(free, this.hands).flatMap((unit) => (unit ? [{ no: unit.no, mine: true }] : []));
    return mine.length > 0 ? mine : free.slice(0, COMING).map(({ no }) => ({ no, mine: false }));
  }

  // ── What they do ───────────────────────────────────────────────────────────

  private stock(): InStock[] {
    return crates().flatMap((crate) => Object.values(FITTERS).flat().flatMap((kind) => { const units = partsToTake(crate, kind); return units > 0 ? [{ crate: crate.id, kind, units }] : []; }));
  }

  /** All that is still to be fitted there, in order. */
  private toCome({ look }: Site): BuildUnit[] {
    const { now, build: { record: { steps } } } = look;
    return [...this.free(this.near!), ...unitsOfSteps(steps).filter(({ no, step }) => step > now.step && !now.on.has(no))];
  }

  /** What comes next for whoever is at the hatch, beside what the others out there have with them. */
  private nextTo(site: Site): InHand[] {
    const stock = this.stock();
    const others: CargoKind[] = [];
    for (const { fits } of this.deps.people()) {
      others.push(...(fits?.kinds ?? []));
      // (One that somebody is fitting is in its crate yet, too, and its place isn't free any more.)
      const at = fits?.at;
      const unit = at && [...this.sites.values()].find(({ look }) => look.job === at.job)?.look.now.open.find(({ no }) => no === at.no);
      const its = unit && stock.find(({ kind, units }) => goesAs(kind) === unit.kind && units > 0);
      if (its) its.units -= 1;
    }
    return toTake(this.toCome(site), stock, this.hands, others);
  }

  /** Take what comes next, out of the crates in the airlock. */
  take(): boolean {
    const site = this.near;
    if (this.work || !this.deps.atHatch() || !site) return false;
    const taken = this.nextTo(site);
    if (taken.length === 0) return false;
    this.hands.push(...taken);
    this.deps.say(`You take ${handsWords(taken)}. ${this.places().some((unit) => unit) ? 'The green ghost is where it goes: click on it there.' : 'Other parts have to go on first.'}`, 7000);
    this.tell();
    this.choose();
    return true;
  }

  private places(): Array<BuildUnit | null> {
    return this.near ? placesFor(this.free(this.near), this.hands) : [];
  }

  /** G: they take something at the hatch, or set in what they have where they are. */
  press(): void {
    if (this.work || this.take()) return;
    const { near, deps } = this;
    if (!near) return deps.say(this.sites.size > 0 ? 'All of it is on: there is nothing left to do here.' : 'No module is being built out here. One is begun at a door of a room, on its panel.');
    const here = vec(deps.at());
    const [first] = this.places().flatMap((unit) => (unit ? [{ no: unit.no, far: near.look.farFrom(unit.no, here) }] : [])).sort((a, b) => a.far - b.far);
    if (first && first.far <= ARM) return this.place(first.no);
    if (first) return this.seek(near, first.no, first.far);
    deps.say(this.missing(near));
  }

  /** Why there is nothing to do with what they have. */
  private missing(site: Site): string {
    const free = this.free(site);
    if (free.length === 0) return 'Robots or other players are at all that comes next. Wait a moment.';
    const [{ kind }] = free;
    const what = unitsWords(FITTERS[kind][0], 2).replace(/^2 /, '');
    const other = FITTERS[kind][1] ? `, or ${unitsWords(FITTERS[kind][1], 2).replace(/^2 /, '')},` : '';
    if (this.hands.length >= MOST_PARTS) return `First it takes ${what}${other} and you have as much as you can carry. Go in once to put that back.`;
    if (!this.stock().some((one) => FITTERS[kind].includes(one.kind))) return `Next it takes ${what}${other} and no crate in the airlock has any.`;
    return `Next it takes ${what}${other}: there are some in the airlock. Take them at the hatch.`;
  }

  /** It is too far from here: they get to hear how far, and to see where. */
  private seek({ look }: Site, no: number, far: number): void {
    const spots = look.spotsOf(no, SPOTS, vec(this.deps.at()));
    this.sought = spots.reduce((sum, spot) => sum.add(spot), new THREE.Vector3()).divideScalar(spots.length);
    this.deps.say(tooFar(far));
  }

  /** Set the part for that place in there. */
  place(no: number): void {
    const { near, deps } = this;
    if (!near || this.work) return;
    const i = this.places().findIndex((unit) => unit?.no === no);
    if (i < 0) return deps.say(this.hands.length > 0 ? 'Nothing that you have goes there. Yours goes where the ghost is green.' : this.missing(near));
    const here = vec(deps.at());
    const far = near.look.farFrom(no, here);
    if (far > ARM) return this.seek(near, no, far);
    const unit = this.places()[i]!;
    const [part] = this.hands.splice(i, 1);
    const welder = welderHere();
    const spots = near.look.spotsOf(no, SPOTS, here);
    const look = new WeldLook(spots);
    this.group.add(look.group);
    this.work = { site: near, unit, fit: fitting(no, part, spotSeconds(part.kind, welder, skillLevel('assembly'))), spots, look, welder, isSaving: false };
    deps.say(`${welder ? 'Weld it on: hold the button down on each glowing spot, or hold G.' : 'Bolt it on: hold the button down on each glowing spot, or hold G. A HAND WELDER is three times as quick.'}${isMadeToFit(part.kind) ? '' : ` ${unitsWords(part.kind, 2).replace(/^2 /, '').replace(/^./, (c) => c.toUpperCase())} have to be cut to fit, and that takes longer.`}`, 9000);
    this.tell();
    this.choose();
  }

  /** What is there under the pointer. */
  pick(ray: THREE.Ray): Target | null {
    if (this.work) {
      const [best] = this.work.spots.map((spot, i) => ({ i, off: ray.distanceToPoint(spot) })).filter(({ i, off }) => off < ON_SPOT && this.work!.fit.done[i] < 1).sort((a, b) => a.off - b.off);
      return best ? { what: 'spot', i: best.i } : null;
    }
    const hit = this.near?.look.pick(ray);
    return hit ? { what: 'ghost', no: hit.no } : null;
  }

  /** Every frame. `works`: they hold G; `spot`: or the pointer on that one. */
  tick(dt: number, { works, spot }: { works: boolean; spot: number | null }, eye: THREE.Camera): void {
    this.lookAt(dt);
    this.weld(dt, works, spot, eye);
    for (const { look, isOver } of this.sites.values()) {
      const others = this.deps.people().flatMap(({ fits }) => (fits?.at?.job === look.job && !look.now.on.has(fits.at.no) ? [fits.at.no] : []));
      look.hold(isOver ? [] : [...(this.work?.site.look === look ? [this.work.unit.no] : []), ...others]);
      look.tick(dt);
    }
    this.showOthers(dt);
  }

  private weld(dt: number, works: boolean, spot: number | null, eye: THREE.Camera): void {
    this.burns = null;
    const { work } = this;
    if (!work) return;
    const here = vec(this.deps.at());
    const far = Math.min(...work.spots.map((one) => one.distanceTo(here)));
    if (!work.isSaving) {
      if (work.site.look.now.on.has(work.unit.no)) return this.letGo('on');
      if (far > LET_GO) return this.letGo(null);
      const at = spot !== null && work.fit.done[spot] < 1 ? spot : works ? nextSpot(work.fit) : -1;
      if (at >= 0 && far <= ARM + 1) {
        this.burns = at;
        workAt(work.fit, at, dt);
        if (isHeld(work.fit)) void this.finish(work);
      }
    }
    work.look.tick(dt, work.fit.done, nextSpot(work.fit), eye, work.welder ? this.burns : null, here.sub(work.spots[Math.max(0, this.burns ?? 0)]).normalize());
  }

  private async finish(work: Work): Promise<void> {
    work.isSaving = true;
    const { site, unit, fit } = work;
    const { room, look } = site;
    const before = look.now.step;
    const why = await fitPart({ room: room.room, doc: room.doc, job: look.job, ...(room.tell && { tell: room.tell }) }, unit.no, fit.part).catch((): NotFitted => 'unsaved');
    if (this.isDone || this.work !== work) return;
    if (why) return this.letGo(why);
    const level = learn('assembly', 1, TEACHES);
    this.dropWork();
    this.read([unit.no]);
    this.tell();
    this.deps.say([this.onWords(site, before), ...(level === null ? [] : [skillLine('assembly', level)])].join(' '), 6000);
  }

  private onWords(site: Site, before: number): string {
    const { now, build: { record: { kind, name, steps } } } = site.look;
    if (now.step >= steps.length) return `✅ That was the last part: ${name} is whole. ${site.room.tell ? `It is joined to its door as soon as somebody is in ${site.room.name || 'the room'} there.` : 'It is joined to its door now.'}${isAllByHand(site.look.build.record) ? ` 🪢 No robot ran a hose there: fit one between the two, or ${name} gets no water, fuel or CO₂.` : ''}`;
    if (now.step > before) return `✅ ${stepName(kind, before)} is done. Next: ${stepName(kind, now.step)}.`;
    return this.hands.length > 0 ? 'It is on. On to the next one.' : 'It is on. There are more in the airlock.';
  }

  /** They don't go on with it: it is in their paws again. */
  private letGo(why: NotFitted | null): void {
    const { work } = this;
    if (!work) return;
    this.dropWork();
    if (why !== 'none') this.hands.unshift(work.fit.part);
    this.deps.say(why ? WHY[why] : 'You let go of it, and have it in your paws again.');
    this.tell();
    this.lookIn = 0;
  }

  private dropWork(): void {
    this.work?.look.dispose();
    this.work = null;
    this.burns = null;
  }

  private tell(): void {
    const { hands, work } = this;
    const kinds = hands.map(({ kind }) => kind);
    this.deps.carries(kinds.length > 0 || work ? { kinds, ...(work && { at: { job: work.site.look.job, no: work.unit.no, ...(work.welder && { welds: true as const }) } }) } : null);
  }

  /** The sparks where the others are at it. */
  private showOthers(dt: number): void {
    const busy = new Set<string>();
    for (const { id, at, fits } of this.deps.people()) {
      const site = fits?.at && [...this.sites.values()].find(({ look, isOver }) => !isOver && look.job === fits.at!.job);
      if (!site || !fits.at!.welds || site.look.pieces.of(fits.at!.no).length === 0) continue;
      busy.add(id);
      let arc = this.arcs.get(id);
      if (!arc) {
        this.arcs.set(id, (arc = new Arc()));
        this.group.add(arc.group);
      }
      const here = vec(at);
      const [spot] = site.look.spotsOf(fits.at!.no, 1, here);
      arc.burn(dt, spot, here.sub(spot).normalize());
    }
    for (const [id, arc] of [...this.arcs]) {
      if (busy.has(id)) continue;
      arc.dispose();
      this.arcs.delete(id);
    }
  }

  /** How it stands, for whoever is near one. */
  words(): FitWords | null {
    const site = this.near;
    if (!site) return null;
    const { now, build } = site.look;
    const needs = eachKind((kind) => now.open.filter((unit) => unit.kind === kind).length);
    const { step } = now;
    return {
      name: build.record.name, percent: percentDone(build), step: `${step + 1} OF ${build.record.steps.length} · ${stepName(build.record.kind, step)}`,
      needs: needsWords(needs), has: handsWords(this.hands),
      mayTake: !this.work && this.hands.length < MOST_PARTS && this.deps.atHatch() && this.nextTo(site).length > 0,
    };
  }

  dispose(): void {
    this.isDone = true;
    const has = this.hands.length > 0 || this.work !== null;
    this.dropWork();
    for (const site of [...this.sites.values()]) this.drop(site);
    for (const arc of this.arcs.values()) arc.dispose();
    this.arcs.clear();
    this.group.removeFromParent();
    if (has) this.deps.carries(null);
    this.hands = [];
    this.deps.rooms.close();
  }
}
