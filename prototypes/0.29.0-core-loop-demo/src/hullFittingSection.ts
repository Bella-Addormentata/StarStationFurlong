/**
 * 🧲 TANKS OUTSIDE and SOLAR PANELS OUTSIDE, on the panel of any of this
 * module's doors: the module seen from one end with its eight sides to tap,
 * the size of what is to be built there, and what that takes or gives back
 * (hullJob.ts has the job). Folded in like the module's length, for whoever may
 * change the room. While one is unfolded the room view shows the outside: what
 * is there, the robots at theirs, and what is picked (docking.ts, world.ts).
 *
 * What the two have in common is here; hullTankSection.ts and
 * hullPanelSection.ts have the rest.
 */

import { readFittings } from './exteriorDoc';
import { SIDE_NAMES, aFitting, isPanel, placeFitting, viewedFrom, type HullFitting, type HullPlan } from './hullFitting';
import { hullHits, hullNow } from './hullJob';
import { panelReach, panelSlabs, type PanelSize } from './hullPanel';
import {
  DEFAULT_WALL_HEIGHT, SURFACES, SURFACE_BY_EDGE, middleOfSide, type HullSurface, type OctagonProfile, type SectionPoint,
} from './hullSection';
import { TANK_COLOR, tankKind, tankMiddle, type TankSize } from './hullTank';
import { goesUp, percentDone } from './moduleBuild';
import { hullBuilds, inHand, type RoomBuilds } from './moduleBuildDoc';
import { hullOffHtml, hullUpHtml } from './moduleBuildPanel';
import { endName } from './moduleLengthDoc';

export interface FittingSectionDeps {
  roomId(): string;
  /** Why what is outside can't change like this now through the local player, or
   *  null. */
  refusal(change: Partial<HullPicks>): string | null;
  /** There is something else to be seen outside, or nothing any more (picked). */
  onPick(): void;
  repaint(): void;
}

/** What is picked: to be built, and to come off. */
export interface HullPicks {
  up: readonly HullFitting[];
  off: readonly HullFitting[];
}

const GOLD = '#f0c060';
const FAINT = 'rgba(212,168,75,0.45)';
const RED = '#ff8a80';
const GREEN = '#00e676';
const SHORT = '#ffb300';
const LINK = 'border:1px solid rgba(212,168,75,0.3); border-radius:5px; background:rgba(212,168,75,0.10); color:#d4a84b; font-size:9px; font-weight:700; padding:3px 8px; cursor:pointer;';
const START = 'align-self:flex-start; border-radius:6px; font-size:10px; font-weight:800; padding:5px 12px; cursor:pointer;';

/** A spot on the picture, from its middle. */
type Spot = readonly [x: number, y: number];

/** The picture's half-width and half-height, and its corners. */
const [WIDE, HIGH] = [160, 116];
const CORNERS: readonly Spot[] = [[WIDE, HIGH], [-WIDE, HIGH], [-WIDE, -HIGH], [WIDE, -HIGH]];

/** What one section goes by: `docking-tanks` for it, `docking-tank-ridge` for
 *  a side of it. */
export type Ware = 'tank' | 'panel';

/** A side to tap: a slice of the whole picture, so that a finger finds it. A
 *  tank is a circle on it, a panel an outline. */
const sideHtml = (ware: Ware, side: HullSurface): string => `
              <g id="docking-${ware}-${side}" class="docking-side" role="button" tabindex="0">
                <polygon id="docking-${ware}-${side}-slice" fill="transparent"/>
                <circle id="docking-${ware}-${side}-round" stroke-width="1.5"/>
                <path id="docking-${ware}-${side}-slab" stroke-width="1.5" stroke-linejoin="round"/>
                <text id="docking-${ware}-${side}-mark" text-anchor="middle" dominant-baseline="central" font-size="9" font-weight="700"></text>
              </g>`;

/** A section's markup. `sizes`: the controls of the size to be built. */
export const sectionHtml = (ware: Ware, title: string, sizes: string): string => `
        <style>
          .docking-side { cursor:pointer; outline:none; }
          .docking-side:focus-visible circle, .docking-side:focus-visible path { stroke:#fff; stroke-width:3; }
        </style>
        <details id="docking-${ware}s" name="docking-module" style="display:none; border-top:1px solid rgba(212,168,75,0.14); padding-top:8px;">
          <summary style="cursor:pointer; color:rgba(212,168,75,0.6); font-size:10px; letter-spacing:1px; user-select:none;">${title} <span id="docking-${ware}s-there" style="letter-spacing:0; color:${FAINT};"></span></summary>
          <div style="display:flex; flex-direction:column; gap:7px; margin-top:8px; font-size:9.5px; line-height:1.4; color:rgba(212,168,75,0.7);">
            <svg viewBox="${-WIDE} ${-HIGH} ${2 * WIDE} ${2 * HIGH}" style="width:100%; border-radius:8px; background:rgba(0,0,0,0.28); touch-action:manipulation; user-select:none;">
              <polygon id="docking-${ware}s-hull" fill="rgba(120,130,140,0.25)" stroke="rgba(190,200,210,0.7)" stroke-width="1.5"/>
              <text id="docking-${ware}s-doors-neg" text-anchor="start" dominant-baseline="central" font-size="8" fill="${FAINT}"></text>
              <text id="docking-${ware}s-doors-pos" text-anchor="end" dominant-baseline="central" font-size="8" fill="${FAINT}"></text>${SURFACES.map((side) => sideHtml(ware, side)).join('')}
            </svg>
            <div id="docking-${ware}s-side" style="min-height:27px;"></div>
            ${sizes}
            <button id="docking-${ware}s-all" type="button" style="align-self:flex-start; ${LINK}"></button>
            <div id="docking-${ware}s-up" style="display:flex; flex-direction:column; gap:4px;"></div>
            <button id="docking-${ware}s-start" type="button" style="${START} border:1px solid #d4a84b; background:rgba(212,168,75,0.2); color:${GOLD};"></button>
            <div id="docking-${ware}s-off" style="display:flex; flex-direction:column; gap:4px;"></div>
            <button id="docking-${ware}s-take" type="button" style="${START} border:1px solid ${RED}; background:rgba(0,0,0,0.25); color:${RED};"></button>
          </div>
        </details>`;

/** The kinds there are of what a section builds, one of them picked: a row of
 *  buttons. */
export type Kinds<K extends string> = ReadonlyArray<readonly [kind: K, name: string, title: string]>;

export const kindsHtml = (ware: Ware, kinds: Kinds<string>): string => `<div style="display:flex; flex-wrap:wrap; gap:6px;">
              ${kinds.map(([kind, name, title]) => `<button id="docking-${ware}s-${kind}" type="button" title="${title}" style="${LINK}">${name}</button>`).join('\n              ')}
            </div>`;

export function paintKinds<K extends string>(ware: Ware, kinds: Kinds<K>, picked: K): void {
  for (const [kind] of kinds) {
    const on = kind === picked;
    dress(`docking-${ware}s-${kind}`, {
      'aria-pressed': String(on),
      style: `${LINK} ${on ? `border-color:${GOLD}; background:rgba(212,168,75,0.35); color:${GOLD};` : 'opacity:0.7;'}`,
    });
  }
}

export function onKindPress<K extends string>(ware: Ware, kinds: Kinds<K>, press: (kind: K) => void): void {
  for (const [kind] of kinds) byId(`docking-${ware}s-${kind}`)?.addEventListener('click', () => press(kind));
}

export const byId = <T extends Element = HTMLElement>(id: string): T | null => document.getElementById(id) as unknown as T | null;

/** Give an element these values. Only what is new is written: the panel paints
 *  twice a second. */
export function dress(id: string, as: Record<string, string>): void {
  const el = byId<Element>(id);
  if (el) for (const [name, value] of Object.entries(as)) if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

export function say(id: string, text: string): void {
  const el = byId(id);
  if (el && el.textContent !== text) el.textContent = text;
}

/** A side of the module: free for one of the size picked, or not, with one on
 *  it, or with one the robots are putting there or taking off. `other`: there
 *  is one of the other section's. */
type Side = { side: HullSurface } & (
  | { is: 'free' | 'there' | 'other'; at: HullFitting }
  | { is: 'shut'; why: string }
  | { is: 'building' | 'leaving'; at: HullFitting; percent: number });

const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);

export abstract class FittingSection<S extends TankSize | PanelSize> {
  /** What each side is picked for: one to be built there, or to come off. */
  private readonly picks = new Map<HullSurface, 'up' | 'off'>();
  /** The side tapped last. */
  private at: HullSurface | null = null;
  /** The size as this module takes it, and its sides, as last read. */
  protected read: { size: S; sides: Side[] } | null = null;
  /** What the room view shows for this, or null while there is nothing to. */
  private shown: HullPicks | null = null;

  constructor(private readonly ware: Ware, private readonly deps: FittingSectionDeps) {}

  /** The size picked, as this module takes it. */
  protected abstract sizeOn(plan: HullPlan): S;
  /** Nothing picked yet. */
  protected abstract unpick(): void;
  protected abstract paintSizes(plan: HullPlan, size: S): void;
  /** Hear the size's buttons. */
  protected abstract wireSizes(): void;
  protected abstract startUp(roomId: string, sides: readonly HullSurface[], size: S): string | null;
  protected abstract startOff(roomId: string, sides: readonly HullSurface[]): string | null;
  /** What there is on the module, in capitals; "4 FUEL TANKS". */
  protected abstract tally(there: readonly HullFitting[]): string;
  protected abstract count(of: readonly HullFitting[]): string;
  /** "a fuel tank 3 m thick, 12 m long, for 2,400 units"; `short` for one that
   *  is not there yet. */
  protected abstract tell(one: HullFitting, short: boolean): string;
  /** What more there is to say of a module that is to have just these in the
   *  end, of the section's own. `change`: those to be built, or to come off. */
  protected inAll(_of: readonly HullFitting[], _change: readonly HullFitting[]): string {
    return '';
  }
  /** How far round the hull the picture reaches, in metres. */
  protected abstract reach(plan: HullPlan, size: S): number;

  private readonly isMine = (f: HullFitting): boolean => isPanel(f) === (this.ware === 'panel');

  private id(rest = ''): string {
    return `docking-${this.ware}s${rest && `-${rest}`}`;
  }

  /** The panel's markup is there: hear its buttons. */
  public wire(): void {
    byId(this.id())?.addEventListener('toggle', () => this.repaint());
    for (const side of SURFACES) {
      const el = byId(`docking-${this.ware}-${side}`);
      el?.addEventListener('click', () => this.tap(side));
      el?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        this.tap(side);
      });
    }
    this.wireSizes();
    byId(this.id('all'))?.addEventListener('click', () => {
      const free = this.free();
      const all = free.every((side) => this.picks.has(side));
      for (const side of free) if (all) this.picks.delete(side); else this.picks.set(side, 'up');
      this.repaint();
    });
    byId(this.id('start'))?.addEventListener('click', () => {
      const { size } = this.read ?? {};
      const up = this.shown?.up ?? [];
      const sides = up.map(({ side }) => side);
      if (size) this.start(sides, this.deps.refusal({ up }) ?? this.startUp(this.deps.roomId(), sides, size));
    });
    byId(this.id('take'))?.addEventListener('click', () => {
      const off = this.shown?.off ?? [];
      const sides = off.map(({ side }) => side);
      this.start(sides, this.deps.refusal({ off }) ?? this.startOff(this.deps.roomId(), sides));
    });
  }

  protected repaint(): void {
    this.deps.repaint();
  }

  /** What is picked, while there is something to be seen of it: the section
   *  is unfolded. */
  public picked(): HullPicks | null {
    return this.shown;
  }

  /** Let go of what is picked, and fold: the panel closes, or opens at
   *  another door. */
  public drop(): void {
    this.picks.clear();
    this.unpick();
    [this.at, this.read, this.shown] = [null, null, null];
    const section = byId<HTMLDetailsElement>(this.id());
    if (section) section.open = false;
  }

  private free(): HullSurface[] {
    return (this.read?.sides ?? []).filter(({ is }) => is === 'free').map(({ side }) => side);
  }

  private tap(side: HullSurface): void {
    this.at = side;
    const is = this.read?.sides.find((s) => s.side === side)?.is;
    if (this.picks.has(side)) this.picks.delete(side);
    else if (is === 'free') this.picks.set(side, 'up');
    else if (is === 'there') this.picks.set(side, 'off');
    this.repaint();
  }

  /** The robots have a job on these sides now, or can't. */
  private start(sides: readonly HullSurface[], refusal: string | null): void {
    if (refusal) alert(`That can't be done now: ${refusal}.`);
    else for (const side of sides) this.picks.delete(side);
    this.repaint();
  }

  /** `mayChange`: this player may, and the end caps are on. */
  public render(room: RoomBuilds, mayChange: boolean, paint: (id: string, html: string) => void): void {
    const section = byId<HTMLDetailsElement>(this.id());
    if (!section) return;
    section.style.display = mayChange ? '' : 'none';
    const there = readFittings().filter(this.isMine);
    say(this.id('there'), there.length > 0 ? `${there.length}, ${this.tally(there)}` : '');
    if (!mayChange || !section.open) {
      this.show(null);
      return;
    }
    const plan = hullNow();
    const sides = this.look(plan, there);
    const up = sides.flatMap((s) => (s.is === 'free' && this.picks.has(s.side) ? [s.at] : []));
    const off = sides.flatMap((s) => (s.is === 'there' && this.picks.has(s.side) ? [s.at] : []));
    this.show({ up, off });
    this.draw(plan, sides);

    this.paintSizes(plan, this.read!.size);
    const free = this.free();
    const all = byId(this.id('all'));
    if (all) all.style.display = free.length > 0 ? '' : 'none';
    say(this.id('all'), free.every((side) => this.picks.has(side)) ? 'PICK NONE' : 'PICK ALL THAT FIT');

    const blocked = [up.length > 0 ? this.deps.refusal({ up }) : null, off.length > 0 ? this.deps.refusal({ off }) : null];
    paint(this.id('side'), this.sideHtml(plan, sides));
    const stay = sides.flatMap((s) => (s.is === 'there' || s.is === 'building' ? [s.at] : []));
    paint(this.id('up'), up.length > 0 ? hullUpHtml(room, up, blocked[0], this.inAll([...stay, ...up], up)) : '');
    paint(this.id('off'), off.length > 0 ? hullOffHtml(room, off, blocked[1], this.inAll(stay.filter((f) => !off.includes(f)), off)) : '');
    for (const [id, picked, why, text] of [
      ['start', up, blocked[0], '🏗️ BUILD'], ['take', off, blocked[1], '🔧 TAKE OFF'],
    ] as const) {
      const button = byId(this.id(id));
      if (button) button.style.display = picked.length > 0 && !why ? '' : 'none';
      say(this.id(id), `${text} ${this.count(picked).toUpperCase()}`);
    }
  }

  private show(picks: HullPicks | null): void {
    if (JSON.stringify(picks) === JSON.stringify(this.shown)) return;
    this.shown = picks;
    this.deps.onPick();
  }

  /** Read the module's sides again. What a side was picked for can be done
   *  with by now, by this player or another one. */
  private look(plan: HullPlan, there: readonly HullFitting[]): Side[] {
    const size = this.sizeOn(plan);
    const hits = hullHits(this.deps.roomId());
    const work = hullBuilds().flatMap((job) => inHand(job.record).map((at) => ({ job, at })));
    const sides = SURFACES.map((side): Side => {
      const other = plan.fittings.find((f) => f.side === side && !this.isMine(f));
      if (other) return { side, is: 'other', at: other };
      const mine = work.find(({ at }) => at.side === side);
      if (mine) return { side, is: goesUp(mine.job.record) ? 'building' : 'leaving', at: mine.at, percent: percentDone(mine.job) };
      const at = there.find((f) => f.side === side);
      if (at) return { side, is: 'there', at };
      const place = placeFitting<HullFitting>(plan, { ...size, side }, hits);
      return 'at' in place ? { side, is: 'free', at: place.at } : { side, is: 'shut', why: place.refusal };
    });
    for (const { side, is } of sides) {
      const stands = this.picks.get(side) === 'up' ? is === 'free' || is === 'shut' : is === 'there';
      if (!stands) this.picks.delete(side);
    }
    this.read = { size, sides };
    return sides;
  }

  private draw(plan: HullPlan, sides: readonly Side[]): void {
    const { profile, taken } = plan;
    const middle = DEFAULT_WALL_HEIGHT / 2;
    const reach = this.reach(plan, this.read!.size);
    const metre = Math.min((WIDE - 4) / (profile.narrowHalf + reach), (HIGH - 4) / (profile.ridgeY - middle + reach));
    const at = ({ a, y }: SectionPoint): Spot => [a * metre, (middle - y) * metre];
    dress(this.id('hull'), { points: points(profile.outline.map(at)) });
    for (const [side, sign] of [['neg', -1], ['pos', 1]] as const) {
      const names = [...new Set(taken.filter((t) => t.door && t.side === `wall-${side}`).map(({ name }) => name))];
      dress(this.id(`doors-${side}`), { x: (sign * (profile.narrowHalf * metre - 5)).toFixed(1), y: '0' });
      say(this.id(`doors-${side}`), names.length === 0 ? '' : `${names[0].length > 9 ? `${names[0].slice(0, 8)}…` : names[0]}${names.length > 1 ? ` +${names.length - 1}` : ''}`);
    }
    const edges = edgesOf(profile);
    for (const s of sides) {
      const picked = this.picks.has(s.side);
      const one = s.is === 'shut' ? ({ ...this.read!.size, side: s.side, along: 0 } as unknown as HullFitting) : s.at;
      const id = `docking-${this.ware}-${s.side}`;
      const { fill, stroke, dash, mark } = lookOf(s, picked, isPanel(one) ? '#35508f' : TANK_COLOR[tankKind(one)]);
      const paint = { fill, stroke, 'stroke-dasharray': dash };
      dress(id, { 'aria-label': `${capital(SIDE_NAMES[s.side])}: ${this.wordsOf(s)}`, 'aria-pressed': String(picked) });
      dress(`${id}-slice`, { points: points(slice(at(edges[s.side][0]), at(edges[s.side][1]))) });
      const [x, y] = at(isPanel(one) ? besidePanel(profile, one) : tankMiddle(profile, one)).map((v) => v.toFixed(1));
      if (isPanel(one)) {
        // A wing reaches out of the picture: it is cut there.
        const cut = ([px, py]: Spot): Spot => [clamp(px, WIDE), clamp(py, HIGH)];
        // On a slope there is no place for a wing to be drawn at.
        const slabs = s.is === 'shut' && s.why.startsWith('a wing goes') ? [] : panelSlabs(profile, one);
        dress(`${id}-round`, { r: '0', stroke: 'none' });
        dress(`${id}-slab`, { d: slabs.map(({ outline }) => `M${points(outline.map((p) => cut(at(p)))).replace(/ /g, 'L')}Z`).join(''), ...paint });
      } else {
        dress(`${id}-round`, { cx: x, cy: y, r: ((one.across / 2) * metre).toFixed(1), ...paint });
        dress(`${id}-slab`, { d: '' });
      }
      dress(`${id}-mark`, { x, y, fill: stroke });
      say(`${id}-mark`, mark);
    }
  }

  private wordsOf(s: Side): string {
    const picked = this.picks.has(s.side);
    switch (s.is) {
      case 'free': return picked ? `picked for a ${this.ware}` : 'free';
      case 'shut': return s.why;
      case 'other': return `there is ${aFitting(s.at)} already`;
      case 'there': return `${this.tell(s.at, false)}${picked ? ', picked to come off' : ''}`;
      case 'building': return `${this.tell(s.at, true)} is being built, ${s.percent}% done`;
      case 'leaving': return `its ${this.ware} is coming off, ${s.percent}% done`;
    }
  }

  /** Which way the picture looks, and what there is to say of the side tapped
   *  last. */
  private sideHtml({ profile, taken }: HullPlan, sides: readonly Side[]): string {
    const side = sides.find((s) => s.side === this.at);
    const seen = `<div>This module seen from ${esc(endName(viewedFrom(profile.narrowAxis)))}. Tap a side to have a ${this.ware} built there, or one that is there taken off.</div>`;
    if (!side) return seen;
    const shut = side.is === 'shut';
    const door = shut && taken.some((t) => t.door && side.why.includes(t.name));
    return `${seen}
      <div style="color:${shut ? SHORT : GOLD};">${esc(`${capital(SIDE_NAMES[side.side])}: ${this.wordsOf(side)}`)}.${door ? ' A door can be moved or taken out in EDIT ROOM.' : ''}</div>`;
  }
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const clamp = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

/** Where there is room for a word by a panel: past a flat one, and beside the
 *  joint of a wing. */
function besidePanel(profile: OctagonProfile, panel: PanelSize & { side: HullSurface }): SectionPoint {
  const { at, out } = middleOfSide(profile, panel.side);
  const [off, aside] = panel.kind === 'wing' ? [2, 2.4] : [panelReach(panel) + 0.9, 0];
  return { a: at.a + out.a * off - Math.abs(out.y) * aside, y: at.y + out.y * off + Math.abs(out.a) * aside };
}

/** The two corners of each side of the octagon. */
function edgesOf({ outline, edges }: OctagonProfile): Record<HullSurface, [SectionPoint, SectionPoint]> {
  return Object.fromEntries(edges.map(({ from, to }, i) => [SURFACE_BY_EDGE[i], [outline[from], outline[to]]])) as Record<HullSurface, [SectionPoint, SectionPoint]>;
}

const points = (spots: readonly Spot[]): string => spots.map((spot) => spot.map((v) => v.toFixed(1)).join(',')).join(' ');

/** What is seen of the picture between these two ways out from its middle. */
function slice(from: Spot, to: Spot): Spot[] {
  const out = ([x, y]: Spot): Spot => {
    const far = Math.min(WIDE / Math.abs(x), HIGH / Math.abs(y));
    return [x * far, y * far];
  };
  const turn = (p: Spot, q: Spot): number => Math.sign(p[0] * q[1] - p[1] * q[0]);
  const between = CORNERS.filter((c) => turn(from, c) === turn(from, to) && turn(c, to) === turn(from, to));
  return [[0, 0], out(from), ...between, out(to)];
}

/** `solid`: the color of one that is there. */
function lookOf(s: Side, picked: boolean, solid: string): { fill: string; stroke: string; dash: string; mark: string } {
  switch (s.is) {
    case 'free': return picked ? { fill: 'rgba(240,192,96,0.45)', stroke: GOLD, dash: '', mark: '' } : { fill: 'none', stroke: 'rgba(212,168,75,0.6)', dash: '3 3', mark: '' };
    case 'shut': return { fill: 'none', stroke: picked ? SHORT : 'rgba(212,168,75,0.22)', dash: '2 4', mark: '✕' };
    case 'other': return { fill: 'rgba(150,160,170,0.3)', stroke: 'rgba(190,200,210,0.6)', dash: '', mark: '' };
    case 'there': return picked ? { fill: 'rgba(255,138,128,0.25)', stroke: RED, dash: '', mark: '✕' } : { fill: solid, stroke: GOLD, dash: '', mark: '' };
    case 'building': return { fill: 'rgba(0,230,118,0.15)', stroke: GREEN, dash: '4 2', mark: `${s.percent}%` };
    case 'leaving': return { fill: `${solid}59`, stroke: RED, dash: '4 2', mark: `${s.percent}%` };
  }
}
