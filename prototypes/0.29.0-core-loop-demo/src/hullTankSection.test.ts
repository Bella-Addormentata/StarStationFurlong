/**
 * 🛢️ TANKS OUTSIDE on a door panel: what a tap on a side of the module picks,
 * what the section says of it, and the jobs it starts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { setDoorRecords } from './doorLayout';
import { bindDoorLayoutDoc, readAllDoorLayout, writeDoorLayout } from './doorLayoutDoc';
import { bindDoorsDoc } from './doorsDoc';
import { bindExteriorDoc, putOnHull, readHullTanks } from './exteriorDoc';
import { bindFloorPlan, roomPlanArrived, writeRoomDims } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import { bindFurnitureDoc } from './furnitureDoc';
import { setChainBoxProvider } from './hull';
import { SURFACES, type HullSurface } from './hullSection';
import { SIDE_NAMES } from './hullFitting';
import type { HullPicks } from './hullFittingSection';
import { endHullJob, startTanksOff } from './hullJob';
import { TANK_KINDS, tankHolds, type HullTank } from './hullTank';
import { TANK_SECTION_HTML, TankSection } from './hullTankSection';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc, readRoomBuilds, skipBuildStep, hullBuilds } from './moduleBuildDoc';
import { bindRobotDoc } from './robotDoc';
import { bindWindowLayoutDoc } from './windowLayoutDoc';

(globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

/** As much of a page as the section touches. */
class Part {
  style: Record<string, string> = {};
  textContent = '';
  html = '';
  open = false;
  disabled = false;
  readonly attributes = new Map<string, string>();
  private readonly heard = new Map<string, (e: object) => void>();
  addEventListener(kind: string, hear: (e: object) => void): void { this.heard.set(kind, hear); }
  fire(kind: string, e: object = {}): void { this.heard.get(kind)?.(e); }
  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
}

let doc: Y.Doc;
let parts: Map<string, Part>;
let section: TankSection;
let refusal: (change: Partial<HullPicks>) => string | null;
let mayChange: boolean;
let picks: Array<HullPicks | null>;
const part = (id: string): Part => parts.get(`docking-${id}`)!;
const press = (id: string): void => part(id).fire('click');
const tap = (side: HullSurface): void => press(`tank-${side}`);
const words = (id: string): string => part(id).html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const said = (side: HullSurface): string => part(`tank-${side}`).attributes.get('aria-label')!;
const shown = (id: string): boolean => part(id).style.display !== 'none';
const paint = (): void => section.render(readRoomBuilds(), mayChange, (id, html) => { parts.get(id)!.html = html; });
const doors = (...at: Array<[id: string, wall: 'x+' | 'x-' | 'y+' | 'y-', label?: string]>): void => {
  for (const [id, wall, label] of at) writeDoorLayout({ id, wall, lateral: 0, placed: true, ...(label && { label }) });
  setDoorRecords(readAllDoorLayout());
};
const open = (): void => {
  part('tanks').open = true;
  part('tanks').fire('toggle');
};
/** The job under way, worked and ended. */
function worked(): void {
  while (skipBuildStep()) { /* on to the next step */ }
  expect(endHullJob('hub', hullBuilds()[0].record)).toBeNull();
  paint();
}

/** A module 12 m across and 18 m long, with a door in one end. */
beforeEach(() => {
  doc = new Y.Doc();
  for (const bind of [
    bindFloorPlan, bindFurnitureDoc, bindDoorLayoutDoc, bindWindowLayoutDoc, bindRobotDoc, bindModuleBuildDoc, bindDoorsDoc, bindExteriorDoc,
  ]) bind(doc);
  roomPlanArrived(doc);
  writeRoomDims(2, 3);
  FURNITURE.length = 0;
  setChainBoxProvider(() => []);
  doors(['south', 'y+', 'POOL']);
  parts = new Map([...TANK_SECTION_HTML.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, new Part()]));
  vi.stubGlobal('document', { getElementById: (id: string) => parts.get(id) ?? null });
  vi.stubGlobal('alert', (text: string) => { throw new Error(text); });
  [refusal, mayChange, picks] = [() => null, true, []];
  section = new TankSection({ roomId: () => 'hub', refusal: (change) => refusal(change), onPick: () => picks.push(section.picked()), repaint: paint });
  section.wire();
  return () => vi.unstubAllGlobals();
});

describe('TANKS OUTSIDE', () => {
  it('shows nothing until it is unfolded, and then the module from one end with eight sides to tap', () => {
    paint();
    expect([section.picked(), picks, shown('tanks')]).toEqual([null, [], true]);
    open();
    expect(section.picked()).toEqual({ up: [], off: [] });
    expect(words('tanks-side')).toContain('This module seen from the end with POOL.');
    for (const side of SURFACES) expect(said(side)).toBe(`${SIDE_NAMES[side][0].toUpperCase()}${SIDE_NAMES[side].slice(1)}: free`);
    expect(part('tanks-hull').attributes.get('points')!.split(' ')).toHaveLength(8);
    // The slices to tap fill the picture, which is 320 by 232, and end with it.
    const areas = SURFACES.map((side) => {
      const at = part(`tank-${side}-slice`).attributes.get('points')!.split(' ').map((p) => p.split(',').map(Number));
      for (const [x, y] of at) expect(Math.abs(x) <= 160 && Math.abs(y) <= 116, side).toBe(true);
      return Math.abs(at.reduce((sum, [x, y], i) => sum + x * at[(i + 1) % at.length][1] - y * at[(i + 1) % at.length][0], 0)) / 2;
    });
    expect(areas.reduce((sum, a) => sum + a) / (320 * 232)).toBeCloseTo(1, 3);
    // As thick as fits the module, and as long as it is.
    expect([part('size-thick').textContent, part('size-tank').textContent]).toEqual(['3 m', '18 m']);
    expect([shown('tanks-start'), shown('tanks-take')]).toEqual([false, false]);
  });

  it('has a tank built on each side tapped, by a finger or a key', () => {
    open();
    tap('ridge');
    let used = 0;
    part('tank-floor').fire('keydown', { key: 'Enter', preventDefault: () => used++ });
    part('tank-roof-neg').fire('keydown', { key: 'Tab', preventDefault: () => used++ });
    expect(used).toBe(1);
    expect((section.picked()!.up as HullTank[]).map(({ side, across, long, along }) => [side, across, long, along])).toEqual([['ridge', 3, 18, 0], ['floor', 3, 18, 0]]);
    expect(part('tank-ridge').attributes.get('aria-pressed')).toBe('true');
    expect([part('tanks-start').textContent, words('tanks-up')]).toEqual(['🏗️ BUILD 2 FUEL TANKS', expect.stringContaining('2 fuel tanks, 3 m thick, 18 m long')]);
    tap('floor'); // another tap lets go of it
    press('tanks-start');
    expect(hullBuilds()[0].record).toMatchObject({ kind: 'tanks', name: '1 fuel tank', tanks: [{ side: 'ridge', across: 3, long: 18, along: 0 }] });
    expect(section.picked()).toEqual({ up: [], off: [] });
    expect(said('ridge')).toBe('Roof: a fuel tank 3 m thick, 18 m long is being built, 0% done');
    worked();
    expect(said('ridge')).toBe('Roof: a fuel tank 3 m thick, 18 m long, for 3,600 units of fuel');
    expect(part('tanks-there').textContent).toBe('1, FOR 3,600 UNITS OF FUEL');
  });

  it('goes from the thinnest to half the module, and from six metres to all of it', () => {
    open();
    press('size-thick-more');
    press('size-thick-more');
    expect([part('size-thick').textContent, part('size-thick-more').disabled]).toEqual(['6 m', true]);
    for (let k = 0; k < 3; k++) press('size-thick-less');
    expect([part('size-thick').textContent, part('size-thick-less').disabled]).toEqual(['1.5 m', true]);
    for (let k = 0; k < 6; k++) press('size-tank-less');
    expect([part('size-tank').textContent, part('size-tank-less').disabled, part('size-tank-more').disabled]).toEqual(['6 m', true, false]);
    tap('wall-neg');
    expect(section.picked()!.up).toEqual([{ side: 'wall-neg', across: 1.5, long: 6, along: 0 }]);
    // On a smaller module, as large as that takes.
    press('size-tank-more');
    writeRoomDims(1, 1);
    paint();
    expect(section.picked()!.up).toEqual([{ side: 'wall-neg', across: 1.5, long: 6, along: 0 }]);
  });

  it('picks all that fit, and none again', () => {
    doors(['east', 'x+']);
    open();
    expect(part('tanks-all').textContent).toBe('PICK ALL THAT FIT');
    press('tanks-all');
    // Not the wall with a door in its middle.
    expect(section.picked()!.up.map(({ side }) => side)).toEqual(SURFACES.filter((side) => side !== 'wall-pos'));
    expect(part('tanks-all').textContent).toBe('PICK NONE');
    // Fat ones leave no room beside that wall: those two wait for a thinner size.
    press('size-thick-more');
    expect(section.picked()!.up.map(({ side }) => side)).toEqual(SURFACES.filter((side) => !side.endsWith('-pos')));
    press('size-thick-less');
    expect(section.picked()!.up).toHaveLength(7);
    press('tanks-all');
    expect(section.picked()!.up).toEqual([]);
  });

  describe('⚗️ for hydrogen or oxygen alone', () => {
    const pressed = () => TANK_KINDS.filter((kind) => part(`tanks-${kind}`).attributes.get('aria-pressed') === 'true');
    const about = () => part('tanks-about').textContent;

    it('begins with tanks for both, and says what each kind is good for', () => {
      open();
      expect([pressed(), about()]).toEqual([['fuel'], 'A fuel tank has hydrogen and oxygen in it, all that an engine burns.']);
      press('tanks-hydrogen');
      expect(pressed()).toEqual(['hydrogen']);
      expect(about()).toBe('For hydrogen alone, 2 times as much as a fuel tank has room for. An engine burns as much oxygen: two of these go with one oxygen tank of their size.');
      press('tanks-oxygen');
      expect(pressed()).toEqual(['oxygen']);
      expect(about()).toBe('For oxygen alone, 4 times as much as a fuel tank has room for. An engine burns as much hydrogen: one of these goes with two hydrogen tanks of its size.');
      // As big as those that go with it, so that the two kinds hold as much.
      const holds = (kind?: 'hydrogen' | 'oxygen') => tankHolds({ across: 3, long: 12, kind });
      expect([2 * holds('hydrogen'), holds('oxygen')]).toEqual([4 * holds(), 4 * holds()]);
    });

    it('builds one, and says how much fuel the module has room for with it', () => {
      FURNITURE.push({ id: 'small', kind: 'fuel-tank', pos: { x: 0, z: 0 }, rot: 0, movable: true });
      open();
      press('tanks-hydrogen');
      press('size-thick-more');
      press('size-thick-less');
      tap('ridge');
      tap('floor');
      // The picks are of the kind and the size there is a word on.
      expect(section.picked()!.up).toEqual([{ side: 'ridge', across: 3, long: 18, along: 0, kind: 'hydrogen' }, { side: 'floor', across: 3, long: 18, along: 0, kind: 'hydrogen' }]);
      expect(part('tanks-start').textContent).toBe('🏗️ BUILD 2 HYDROGEN TANKS');
      expect(words('tanks-up')).toContain('2 hydrogen tanks, 3 m thick, 18 m long : room for 14,400 units of hydrogen. '
        + 'The module then has room for 100 units of fuel in all, and for 14,400 of hydrogen with no oxygen to burn it with.');
      press('tanks-start');
      expect(hullBuilds()[0].record).toMatchObject({ kind: 'tanks', name: '2 hydrogen tanks', tanks: [{ side: 'ridge', kind: 'hydrogen' }, { side: 'floor', kind: 'hydrogen' }] });
      expect(said('ridge')).toBe('Roof: a hydrogen tank 3 m thick, 18 m long is being built, 0% done');
      // Those on their way count.
      press('tanks-oxygen');
      tap('wall-neg');
      expect(part('tanks-start').textContent).toBe('🏗️ BUILD 1 OXYGEN TANK');
      expect(words('tanks-up')).toContain('room for 14,400 units of oxygen. The module then has room for 14,500 units of fuel in all.');
      worked();
      expect(said('ridge')).toBe('Roof: a hydrogen tank 3 m thick, 18 m long, for 7,200 units of hydrogen');
      expect(part('tanks-there').textContent).toBe('2, FOR 14,400 UNITS OF HYDROGEN');
    });

    it('says what is left of it when one is to come off', () => {
      const put = (side: HullSurface, kind?: 'hydrogen' | 'oxygen') =>
        putOnHull(doc, { side, across: 3, long: 12, along: 0, ...(kind && { kind }), took: noMaterials(), job: 'hub@1' });
      put('ridge');
      put('floor', 'hydrogen');
      put('wall-neg', 'oxygen');
      open();
      expect(part('tanks-there').textContent).toBe('3, FOR 2,400 UNITS OF FUEL, 4,800 OF HYDROGEN AND 9,600 OF OXYGEN');
      tap('floor');
      tap('ridge');
      expect(part('tanks-take').textContent).toBe('🔧 TAKE OFF 1 FUEL TANK AND 1 HYDROGEN TANK');
      expect(words('tanks-off')).toContain('room for 2,400 units of fuel and 4,800 of hydrogen less. '
        + 'The module then has room for 0 units of fuel in all, and for 9,600 of oxygen with no hydrogen to burn it with.');
      tap('wall-neg');
      expect(words('tanks-off')).toContain('9,600 of oxygen less.');
      expect(words('tanks-off')).not.toContain('The module then');
      press('tanks-take');
      expect(hullBuilds()[0].record).toMatchObject({ kind: 'tanksOff', name: '1 fuel tank, 1 hydrogen tank and 1 oxygen tank' });
    });

    it('💧 builds one for water, which is no matter of the fuel there is room for', () => {
      putOnHull(doc, { side: 'floor', across: 3, long: 12, along: 0, kind: 'oxygen', took: noMaterials(), job: 'hub@1' });
      open();
      press('tanks-water');
      expect(pressed()).toEqual(['water']);
      expect(about()).toMatch(/^For water: ice melts into it at the wall computer\./);
      tap('ridge');
      expect(section.picked()!.up).toEqual([{ side: 'ridge', across: 3, long: 18, along: 0, kind: 'water' }]);
      expect(part('tanks-start').textContent).toBe('🏗️ BUILD 1 WATER TANK');
      expect(words('tanks-up')).toContain('1 water tank, 3 m thick, 18 m long : room for the water of 120 ice.');
      expect(words('tanks-up')).not.toContain('The module then');
      press('tanks-start');
      press('tanks-hydrogen');
      tap('wall-neg');
      expect(words('tanks-up')).toContain('The module then has room for 7,200 units of fuel in all, and for 2,400 of oxygen');
      tap('wall-neg');
      expect(hullBuilds()[0].record).toMatchObject({ kind: 'tanks', name: '1 water tank', tanks: [{ side: 'ridge', kind: 'water' }] });
      worked();
      expect(said('ridge')).toBe('Roof: a water tank 3 m thick, 18 m long, for the water of 120 ice');
      expect(part('tanks-there').textContent).toBe('2, FOR 9,600 UNITS OF OXYGEN AND THE WATER OF 120 ICE');
      tap('ridge');
      expect(words('tanks-off')).toContain('1 water tank to come off : room for the water of 120 ice less.');
      expect(words('tanks-off')).not.toContain('The module then');
    });

    it('🌫️ builds one for CO₂, which is no matter of the fuel either', () => {
      open();
      press('tanks-co2');
      expect(pressed()).toEqual(['co2']);
      expect(about()).toMatch(/^For CO₂: an air scrubber fills it/);
      tap('ridge');
      expect(section.picked()!.up).toEqual([{ side: 'ridge', across: 3, long: 18, along: 0, kind: 'co2' }]);
      expect(part('tanks-start').textContent).toBe('🏗️ BUILD 1 CO₂ TANK');
      expect(words('tanks-up')).toContain('1 CO₂ tank, 3 m thick, 18 m long : room for 72 CO₂.');
      expect(words('tanks-up')).not.toContain('The module then');
      press('tanks-start');
      expect(hullBuilds()[0].record).toMatchObject({ kind: 'tanks', name: '1 CO₂ tank', tanks: [{ side: 'ridge', kind: 'co2' }] });
      worked();
      expect(said('ridge')).toBe('Roof: a CO₂ tank 3 m thick, 18 m long, for 72 CO₂');
      expect(part('tanks-there').textContent).toBe('1, FOR 72 CO₂');
      tap('ridge');
      expect(words('tanks-off')).toContain('1 CO₂ tank to come off : room for 72 CO₂ less.');
    });

    it('💧 is told what it wants to do, so that it can be refused for what it is', () => {
      putOnHull(doc, { side: 'floor', across: 3, long: 12, along: 0, kind: 'water', took: noMaterials(), job: 'hub@1' });
      const asked: Array<Partial<HullPicks>> = [];
      refusal = (change) => { asked.push(change); return null; };
      open();
      tap('floor');
      tap('ridge');
      const [up, off] = [[expect.objectContaining({ side: 'ridge' })], [expect.objectContaining({ side: 'floor', kind: 'water' })]];
      expect(asked).toEqual([{ off }, { up }, { off }]);
      asked.length = 0;
      press('tanks-take');
      expect(asked[0]).toEqual({ off });
      asked.length = 0;
      press('tanks-start');
      expect(asked[0]).toEqual({ up });
    });

    it('goes back to tanks for both when the panel closes', () => {
      open();
      press('tanks-oxygen');
      section.drop();
      open();
      expect(pressed()).toEqual(['fuel']);
    });
  });

  it('says why a side takes none, and what to do about a door', () => {
    doors(['east', 'x+', 'LAB <1>']);
    open();
    tap('wall-pos');
    expect(section.picked()!.up).toEqual([]);
    expect(part('tanks-side').html).toContain('Right wall: LAB &lt;1> is in the way: 6 m is the longest that fits. A door can be moved or taken out in EDIT ROOM.');
    expect(part('tank-wall-pos-mark').textContent).toBe('✕');
    expect(part('tanks-doors-pos').textContent).toBe('LAB <1>');
    tap('roof-neg');
    expect(words('tanks-side')).toContain('Upper left: picked for a tank.');
  });

  it('has those that are there taken off, for their materials', () => {
    for (const side of ['ridge', 'floor'] as const) putOnHull(doc, { side, across: 3, long: 12, along: 0, took: noMaterials(), job: 'hub@1' });
    open();
    expect(part('tanks-there').textContent).toBe('2, FOR 4,800 UNITS OF FUEL');
    tap('floor');
    tap('roof-pos');
    expect(section.picked()).toMatchObject({ up: [{ side: 'roof-pos' }], off: [{ side: 'floor' }] });
    expect([part('tanks-start').textContent, part('tanks-take').textContent]).toEqual(['🏗️ BUILD 1 FUEL TANK', '🔧 TAKE OFF 1 FUEL TANK']);
    expect(words('tanks-off')).toContain('come back to this room');
    press('tanks-take');
    expect(hullBuilds()[0].record).toMatchObject({ kind: 'tanksOff', tanks: [{ side: 'floor' }] });
    expect(section.picked()).toMatchObject({ up: [{ side: 'roof-pos' }], off: [] });
    expect(said('floor')).toBe('Underside: its tank is coming off, 0% done');
    worked();
    expect([said('floor'), readHullTanks().length]).toEqual(['Underside: free', 1]);
  });

  it('knows one that another player has put in the place of one coming off', () => {
    const tank = (side: HullSurface, job: string) => putOnHull(doc, { side, across: 3, long: 12, along: 0, took: noMaterials(), job });
    tank('ridge', 'hub@1');
    tank('floor', 'hub@1');
    startTanksOff('hub', ['ridge', 'floor']);
    tank('ridge', 'hub@2');
    open();
    expect([said('ridge'), said('floor')]).toEqual([
      'Roof: a fuel tank 3 m thick, 12 m long, for 2,400 units of fuel', 'Underside: its tank is coming off, 0% done',
    ]);
    tap('ridge');
    expect(section.picked()).toMatchObject({ up: [], off: [{ side: 'ridge' }] });
    press('tanks-take');
    expect([hullBuilds().length, said('ridge')]).toEqual([2, 'Roof: its tank is coming off, 0% done']);
  });

  it('starts nothing that is refused, and says why', () => {
    putOnHull(doc, { side: 'floor', across: 3, long: 12, along: 0, took: noMaterials(), job: 'hub@1' });
    open();
    tap('ridge');
    tap('floor');
    refusal = ({ off }) => (off?.length ? 'the route needs <it>' : null);
    paint();
    expect([shown('tanks-start'), shown('tanks-take')]).toEqual([true, false]);
    expect(part('tanks-off').html).toContain("That can't be done now: the route needs &lt;it>.");
    expect(() => press('tanks-take')).toThrow("That can't be done now: the route needs <it>.");
    refusal = () => 'this module is in flight';
    expect(() => press('tanks-start')).toThrow('this module is in flight');
    paint();
    expect([shown('tanks-start'), shown('tanks-take'), hullBuilds()]).toEqual([false, false, []]);
  });

  it('lets go of what is picked when the panel closes, the section folds, or someone else was quicker', () => {
    open();
    tap('ridge');
    section.drop();
    expect([section.picked(), part('tanks').open]).toEqual([null, false]);
    open();
    expect(section.picked()).toEqual({ up: [], off: [] });
    tap('ridge');
    tap('floor');
    putOnHull(doc, { side: 'ridge', across: 3, long: 12, along: 0, took: noMaterials(), job: 'hub@1' });
    paint();
    expect(section.picked()).toMatchObject({ up: [{ side: 'floor' }], off: [] });
    part('tanks').open = false;
    part('tanks').fire('toggle');
    expect(picks.at(-1)).toBeNull();
  });

  it('is not there for one who may not change the room', () => {
    mayChange = false;
    open();
    expect([shown('tanks'), section.picked()]).toEqual([false, null]);
  });
});
