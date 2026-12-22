/**
 * 🛢️ FUEL TANKS OUTSIDE, on the panel of any of this module's doors: the
 * module seen from one end with its eight sides to tap, how thick and how long
 * the tanks are to be, and what that takes or gives back (hullTankJob.ts has
 * the job). Folded in like the module's length, for whoever may change the
 * room. While it is unfolded the room view shows the outside: the tanks that
 * are there, the robots at theirs, and those picked (docking.ts, world.ts).
 */

import { readHullTanks } from './exteriorDoc';
import { DEFAULT_WALL_HEIGHT, SURFACES, SURFACE_BY_EDGE, type HullSurface, type OctagonProfile, type SectionPoint } from './hullSection';
import {
  SIDE_NAMES, TANK_ACROSS, TANK_GAP, TANK_LONG_MIN, TANK_LONG_STEP, longestIn, placeTank, tankCount, tankHolds, tankMiddle, tankSizeText,
  thickestOn, viewedFrom, type HullPlan, type HullTank, type TankSize,
} from './hullTank';
import { hullNow, startTanks, startTanksOff, tankHits } from './hullTankJob';
import { percentDone } from './moduleBuild';
import { tankBuilds, tanksInHand, type RoomBuilds } from './moduleBuildDoc';
import { fuelText, tanksOffHtml, tanksUpHtml } from './moduleBuildPanel';
import { endName } from './moduleLengthDoc';
import { onSizePress, paintMetres, sizeControl } from './sizeControl';

export interface TankSectionDeps {
  roomId(): string;
  /** Why the tanks outside can't change now through the local player, or null.
   *  `off`: the sides whose tanks come off. */
  refusal(off: readonly HullSurface[]): string | null;
  /** There is something else to be seen outside, or nothing any more (picked). */
  onPick(): void;
  repaint(): void;
}

/** What is picked: tanks to be built, and tanks to come off. */
export interface TankPicks {
  up: HullTank[];
  off: HullTank[];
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

/** A side to tap: a slice of the whole picture, so that a finger finds it. */
const sideHtml = (side: HullSurface): string => `
              <g id="docking-tank-${side}" class="docking-tank" role="button" tabindex="0">
                <polygon id="docking-tank-${side}-slice" fill="transparent"/>
                <circle id="docking-tank-${side}-round" stroke-width="1.5"/>
                <text id="docking-tank-${side}-mark" text-anchor="middle" dominant-baseline="central" font-size="9" font-weight="700"></text>
              </g>`;

export const TANK_SECTION_HTML = `
        <style>
          .docking-tank { cursor:pointer; outline:none; }
          .docking-tank:focus-visible circle { stroke:#fff; stroke-width:3; }
        </style>
        <details id="docking-tanks" name="docking-module" style="display:none; border-top:1px solid rgba(212,168,75,0.14); padding-top:8px;">
          <summary style="cursor:pointer; color:rgba(212,168,75,0.6); font-size:10px; letter-spacing:1px; user-select:none;">🛢️ FUEL TANKS OUTSIDE <span id="docking-tanks-there" style="letter-spacing:0; color:${FAINT};"></span></summary>
          <div style="display:flex; flex-direction:column; gap:7px; margin-top:8px; font-size:9.5px; line-height:1.4; color:rgba(212,168,75,0.7);">
            <svg viewBox="${-WIDE} ${-HIGH} ${2 * WIDE} ${2 * HIGH}" style="width:100%; border-radius:8px; background:rgba(0,0,0,0.28); touch-action:manipulation; user-select:none;">
              <polygon id="docking-tanks-hull" fill="rgba(120,130,140,0.25)" stroke="rgba(190,200,210,0.7)" stroke-width="1.5"/>
              <text id="docking-tanks-doors-neg" text-anchor="start" dominant-baseline="central" font-size="8" fill="${FAINT}"></text>
              <text id="docking-tanks-doors-pos" text-anchor="end" dominant-baseline="central" font-size="8" fill="${FAINT}"></text>${SURFACES.map(sideHtml).join('')}
            </svg>
            <div id="docking-tanks-side" style="min-height:27px;"></div>
            <div style="display:flex; align-items:center; gap:4px; font-size:10px;">
              ${sizeControl('thick', 'THICK', 'How thick the tanks to be built are, half as thick as the module at most.')}
              <span style="flex:1;"></span>
              ${sizeControl('tank', 'LONG', 'How long the tanks to be built are, never longer than the module.')}
            </div>
            <button id="docking-tanks-all" type="button" style="align-self:flex-start; ${LINK}"></button>
            <div id="docking-tanks-up" style="display:flex; flex-direction:column; gap:4px;"></div>
            <button id="docking-tanks-start" type="button" style="${START} border:1px solid #d4a84b; background:rgba(212,168,75,0.2); color:${GOLD};"></button>
            <div id="docking-tanks-off" style="display:flex; flex-direction:column; gap:4px;"></div>
            <button id="docking-tanks-take" type="button" style="${START} border:1px solid ${RED}; background:rgba(0,0,0,0.25); color:${RED};"></button>
          </div>
        </details>`;

const byId = <T extends Element = HTMLElement>(id: string): T | null => document.getElementById(id) as unknown as T | null;

/** Give an element of the picture these values. Only what is new is written:
 *  the panel paints twice a second. */
function dress(id: string, as: Record<string, string>): void {
  const el = byId<Element>(id);
  if (el) for (const [name, value] of Object.entries(as)) if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

function say(id: string, text: string): void {
  const el = byId(id);
  if (el && el.textContent !== text) el.textContent = text;
}

/** A side of the module: free for a tank of the size picked, or not, with a
 *  tank on it, or with one the robots are putting there or taking off. */
type Side = { side: HullSurface } & (
  | { is: 'free'; tank: HullTank }
  | { is: 'shut'; why: string }
  | { is: 'there'; tank: HullTank }
  | { is: 'building' | 'leaving'; tank: HullTank; percent: number });

const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);

export class TankSection {
  /** What each side is picked for: a tank to be built there, or to come off. */
  private readonly picks = new Map<HullSurface, 'up' | 'off'>();
  private size: { across: number; long?: number } = { across: 3 };
  /** The side tapped last. */
  private at: HullSurface | null = null;
  /** The size as this module takes it, and its sides, as last read. */
  private read: { size: TankSize; sides: Side[] } | null = null;
  /** What the room view shows for this, or null while there is nothing to. */
  private shown: TankPicks | null = null;

  constructor(private readonly deps: TankSectionDeps) {}

  /** The panel's markup is there: hear its buttons. */
  public wire(): void {
    byId('docking-tanks')?.addEventListener('toggle', () => this.deps.repaint());
    for (const side of SURFACES) {
      const el = byId(`docking-tank-${side}`);
      el?.addEventListener('click', () => this.tap(side));
      el?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        this.tap(side);
      });
    }
    onSizePress('thick', (by) => {
      const across = TANK_ACROSS[TANK_ACROSS.indexOf(this.read?.size.across ?? 0) + by];
      if (across) this.size.across = across;
      this.deps.repaint();
    });
    onSizePress('tank', (by) => {
      if (this.read) this.size.long = this.read.size.long + by * TANK_LONG_STEP;
      this.deps.repaint();
    });
    byId('docking-tanks-all')?.addEventListener('click', () => {
      const free = this.free();
      const all = free.every((side) => this.picks.has(side));
      for (const side of free) if (all) this.picks.delete(side); else this.picks.set(side, 'up');
      this.deps.repaint();
    });
    byId('docking-tanks-start')?.addEventListener('click', () => {
      const { size } = this.read ?? {};
      const sides = (this.shown?.up ?? []).map(({ side }) => side);
      if (size) this.start(sides, this.deps.refusal([]) ?? startTanks(this.deps.roomId(), sides, size));
    });
    byId('docking-tanks-take')?.addEventListener('click', () => {
      const sides = (this.shown?.off ?? []).map(({ side }) => side);
      this.start(sides, this.deps.refusal(sides) ?? startTanksOff(this.deps.roomId(), sides));
    });
  }

  /** What is picked, while there is something to be seen of it: the section
   *  is unfolded. */
  public picked(): TankPicks | null {
    return this.shown;
  }

  /** Let go of what is picked, and fold: the panel closes, or opens at
   *  another door. */
  public drop(): void {
    this.picks.clear();
    this.size = { across: 3 };
    [this.at, this.read, this.shown] = [null, null, null];
    const section = byId<HTMLDetailsElement>('docking-tanks');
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
    this.deps.repaint();
  }

  /** The robots have a job on these sides now, or can't. */
  private start(sides: readonly HullSurface[], refusal: string | null): void {
    if (refusal) alert(`That can't be done now: ${refusal}.`);
    else for (const side of sides) this.picks.delete(side);
    this.deps.repaint();
  }

  /** `mayChange`: this player may, and the end caps are on. */
  public render(room: RoomBuilds, mayChange: boolean, paint: (id: string, html: string) => void): void {
    const section = byId<HTMLDetailsElement>('docking-tanks');
    if (!section) return;
    section.style.display = mayChange ? '' : 'none';
    const tanks = readHullTanks();
    const fuel = tanks.reduce((sum, tank) => sum + tankHolds(tank), 0);
    say('docking-tanks-there', tanks.length > 0 ? `${tanks.length}, FOR ${fuelText(fuel).toUpperCase()}` : '');
    if (!mayChange || !section.open) {
      this.show(null);
      return;
    }
    const plan = hullNow();
    const sides = this.look(plan, tanks);
    const up = sides.flatMap((s) => (s.is === 'free' && this.picks.has(s.side) ? [s.tank] : []));
    const off = sides.flatMap((s) => (s.is === 'there' && this.picks.has(s.side) ? [s.tank] : []));
    this.show({ up, off });
    this.draw(plan, sides);

    const { size } = this.read!;
    paintMetres('thick', size.across, TANK_ACROSS[0], thickestOn(plan.profile));
    paintMetres('tank', size.long, TANK_LONG_MIN, longestOn(plan));
    const free = this.free();
    const all = byId('docking-tanks-all');
    if (all) all.style.display = free.length > 0 ? '' : 'none';
    say('docking-tanks-all', free.every((side) => this.picks.has(side)) ? 'PICK NONE' : 'PICK ALL THAT FIT');

    const blocked = [up.length > 0 ? this.deps.refusal([]) : null, off.length > 0 ? this.deps.refusal(off.map(({ side }) => side)) : null];
    paint('docking-tanks-side', this.sideHtml(plan, sides));
    paint('docking-tanks-up', up.length > 0 ? tanksUpHtml(room, up, blocked[0]) : '');
    paint('docking-tanks-off', off.length > 0 ? tanksOffHtml(room, off, blocked[1]) : '');
    for (const [id, picked, why, text] of [
      ['docking-tanks-start', up, blocked[0], '🏗️ BUILD'], ['docking-tanks-take', off, blocked[1], '🔧 TAKE OFF'],
    ] as const) {
      const button = byId(id);
      if (button) button.style.display = picked.length > 0 && !why ? '' : 'none';
      say(id, `${text} ${tankCount(picked.length).toUpperCase()}`);
    }
  }

  private show(picks: TankPicks | null): void {
    if (JSON.stringify(picks) === JSON.stringify(this.shown)) return;
    this.shown = picks;
    this.deps.onPick();
  }

  /** Read the module's sides again. What a side was picked for can be done
   *  with by now, by this player or another one. */
  private look(plan: HullPlan, tanks: readonly HullTank[]): Side[] {
    const size: TankSize = { across: Math.min(this.size.across, thickestOn(plan.profile)), long: Math.min(this.size.long ?? Infinity, longestOn(plan)) };
    const hits = tankHits(this.deps.roomId());
    const inHand = tankBuilds().flatMap((job) => tanksInHand(job.record).map((tank) => ({ job, tank })));
    const sides = SURFACES.map((side): Side => {
      const work = inHand.find(({ tank }) => tank.side === side);
      if (work) return { side, is: work.job.record.kind === 'tanks' ? 'building' : 'leaving', tank: work.tank, percent: percentDone(work.job) };
      const there = tanks.find((t) => t.side === side);
      if (there) return { side, is: 'there', tank: there };
      const place = placeTank(plan, side, size, hits);
      return 'tank' in place ? { side, is: 'free', tank: place.tank } : { side, is: 'shut', why: place.refusal };
    });
    for (const { side, is } of sides) {
      const stands = this.picks.get(side) === 'up' ? is === 'free' || is === 'shut' : is === 'there';
      if (!stands) this.picks.delete(side);
    }
    this.read = { size, sides };
    return sides;
  }

  private draw({ profile, taken }: HullPlan, sides: readonly Side[]): void {
    const most = thickestOn(profile);
    const middle = DEFAULT_WALL_HEIGHT / 2;
    const metre = Math.min(
      (WIDE - 4) / (profile.narrowHalf + TANK_GAP + most), (HIGH - 4) / (profile.ridgeY - middle + TANK_GAP + most),
    );
    const at = ({ a, y }: SectionPoint): Spot => [a * metre, (middle - y) * metre];
    dress('docking-tanks-hull', { points: points(profile.outline.map(at)) });
    for (const [side, sign] of [['neg', -1], ['pos', 1]] as const) {
      const names = [...new Set(taken.filter((t) => t.door && t.side === `wall-${side}`).map(({ name }) => name))];
      dress(`docking-tanks-doors-${side}`, { x: (sign * (profile.narrowHalf * metre - 5)).toFixed(1), y: '0' });
      say(`docking-tanks-doors-${side}`, names.length === 0 ? '' : `${names[0].length > 9 ? `${names[0].slice(0, 8)}…` : names[0]}${names.length > 1 ? ` +${names.length - 1}` : ''}`);
    }
    const edges = edgesOf(profile);
    for (const s of sides) {
      const picked = this.picks.has(s.side);
      const across = s.is === 'shut' ? this.read!.size.across : s.tank.across;
      const [x, y] = at(tankMiddle(profile, { side: s.side, across })).map((v) => v.toFixed(1));
      const { fill, stroke, dash, mark } = lookOf(s, picked);
      dress(`docking-tank-${s.side}`, {
        'aria-label': `${capital(SIDE_NAMES[s.side])}: ${this.wordsOf(s)}`, 'aria-pressed': String(picked),
      });
      dress(`docking-tank-${s.side}-slice`, { points: points(slice(at(edges[s.side][0]), at(edges[s.side][1]))) });
      dress(`docking-tank-${s.side}-round`, { cx: x, cy: y, r: ((across / 2) * metre).toFixed(1), fill, stroke, 'stroke-dasharray': dash });
      dress(`docking-tank-${s.side}-mark`, { x, y, fill: stroke });
      say(`docking-tank-${s.side}-mark`, mark);
    }
  }

  private wordsOf(s: Side): string {
    const picked = this.picks.has(s.side);
    switch (s.is) {
      case 'free': return picked ? 'picked for a tank' : 'free';
      case 'shut': return s.why;
      case 'there': return `a tank ${tankSizeText(s.tank)}, for ${fuelText(tankHolds(s.tank))}${picked ? ', picked to come off' : ''}`;
      case 'building': return `a tank ${tankSizeText(s.tank)} is being built, ${s.percent}% done`;
      case 'leaving': return `its tank is coming off, ${s.percent}% done`;
    }
  }

  /** Which way the picture looks, and what there is to say of the side tapped
   *  last. */
  private sideHtml({ profile, taken }: HullPlan, sides: readonly Side[]): string {
    const side = sides.find((s) => s.side === this.at);
    const seen = `<div>This module seen from ${esc(endName(viewedFrom(profile.narrowAxis)))}. Tap a side to have a tank built there, or one that is there taken off.</div>`;
    if (!side) return seen;
    const shut = side.is === 'shut';
    const door = shut && taken.some((t) => t.door && side.why.includes(t.name));
    return `${seen}
      <div style="color:${shut ? SHORT : GOLD};">${esc(`${capital(SIDE_NAMES[side.side])}: ${this.wordsOf(side)}`)}.${door ? ' A door can be moved or taken out in EDIT ROOM.' : ''}</div>`;
  }
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** The longest tank this module has the room for along any side; the shortest
 *  there is, where it has none for any. */
const longestOn = ({ run }: HullPlan): number => Math.max(TANK_LONG_MIN, longestIn(run[1] - run[0]));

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

function lookOf(s: Side, picked: boolean): { fill: string; stroke: string; dash: string; mark: string } {
  switch (s.is) {
    case 'free': return picked ? { fill: 'rgba(240,192,96,0.45)', stroke: GOLD, dash: '', mark: '' } : { fill: 'none', stroke: 'rgba(212,168,75,0.6)', dash: '3 3', mark: '' };
    case 'shut': return { fill: 'none', stroke: picked ? SHORT : 'rgba(212,168,75,0.22)', dash: '2 4', mark: '✕' };
    case 'there': return picked ? { fill: 'rgba(255,138,128,0.25)', stroke: RED, dash: '', mark: '✕' } : { fill: '#c99538', stroke: GOLD, dash: '', mark: '' };
    case 'building': return { fill: 'rgba(0,230,118,0.15)', stroke: GREEN, dash: '4 2', mark: `${s.percent}%` };
    case 'leaving': return { fill: 'rgba(201,149,56,0.35)', stroke: RED, dash: '4 2', mark: `${s.percent}%` };
  }
}
