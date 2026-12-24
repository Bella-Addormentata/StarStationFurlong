/**
 * ☀️ SOLAR PANELS OUTSIDE on a door panel: the two kinds and their sizes, what
 * the picture shows of them, and the jobs it starts. What it has in common with
 * the fuel tanks' is pinned by hullTankSection.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { setDoorRecords } from './doorLayout';
import { bindDoorLayoutDoc, readAllDoorLayout, writeDoorLayout } from './doorLayoutDoc';
import { bindDoorsDoc } from './doorsDoc';
import { bindExteriorDoc, putOnHull } from './exteriorDoc';
import { bindFloorPlan, roomPlanArrived, writeRoomDims } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import { bindFurnitureDoc } from './furnitureDoc';
import { setChainBoxProvider } from './hull';
import { endHullJob, startPanels, startTanks } from './hullJob';
import { PANEL_SECTION_HTML, PanelSection } from './hullPanelSection';
import { SURFACES, type HullSurface } from './hullSection';
import { TANK_SECTION_HTML } from './hullTankSection';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc, hullBuilds, readRoomBuilds, skipBuildStep } from './moduleBuildDoc';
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

const idsIn = (html: string): string[] => [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);

let doc: Y.Doc;
let parts: Map<string, Part>;
let section: PanelSection;
const part = (id: string): Part => parts.get(`docking-${id}`)!;
const press = (id: string): void => part(id).fire('click');
const tap = (side: HullSurface): void => press(`panel-${side}`);
const words = (id: string): string => part(id).html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const said = (side: HullSurface): string => part(`panel-${side}`).attributes.get('aria-label')!;
const outline = (side: HullSurface): string => part(`panel-${side}-slab`).attributes.get('d')!;
const picked = () => section.picked()!.up;
const paint = (): void => section.render(readRoomBuilds(), true, (id, html) => { parts.get(id)!.html = html; });
const door = (id: string, wall: 'x+' | 'y+'): void => {
  writeDoorLayout({ id, wall, lateral: 0, placed: true });
  setDoorRecords(readAllDoorLayout());
};
const sizes = () => [part('size-wide').textContent, part('size-panel').textContent];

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
  door('south', 'y+');
  parts = new Map(idsIn(PANEL_SECTION_HTML).map((id) => [id, new Part()]));
  vi.stubGlobal('document', { getElementById: (id: string) => parts.get(id) ?? null });
  vi.stubGlobal('alert', (text: string) => { throw new Error(text); });
  section = new PanelSection({ roomId: () => 'hub', refusal: () => null, onPick: () => {}, repaint: paint });
  section.wire();
  part('panels').open = true;
  part('panels').fire('toggle');
  return () => vi.unstubAllGlobals();
});

describe('SOLAR PANELS OUTSIDE', () => {
  it('has parts of its own on a page that has the tanks too', () => {
    const [panels, tanks] = [idsIn(PANEL_SECTION_HTML), idsIn(TANK_SECTION_HTML)];
    expect(panels.filter((id) => tanks.includes(id))).toEqual([]);
    expect(new Set(panels).size).toBe(panels.length);
  });

  it('begins with panels along the hull, all along it', () => {
    expect([part('panels-flat').attributes.get('aria-pressed'), part('panels-wing').attributes.get('aria-pressed')]).toEqual(['true', 'false']);
    expect(sizes()).toEqual(['3 m', '18 m']);
    tap('roof-neg');
    tap('roof-pos');
    expect(picked()).toEqual([
      { kind: 'flat', side: 'roof-neg', wide: 3, long: 18, along: 0 }, { kind: 'flat', side: 'roof-pos', wide: 3, long: 18, along: 0 },
    ]);
    expect(part('panels-start').textContent).toBe('🏗️ BUILD 2 SOLAR PANELS');
    expect(words('panels-up')).toContain('2 solar panels, 3 m wide, 18 m long : 108 m² of solar cells.');
    press('panels-start');
    expect(hullBuilds()[0].record).toMatchObject({ kind: 'panels', name: '2 solar panels' });
    expect(said('roof-neg')).toBe('Upper left: a panel 3 m wide, 18 m long is being built, 0% done');
    while (skipBuildStep()) { /* on to the next step */ }
    expect(endHullJob('hub', hullBuilds()[0].record)).toBeNull();
    paint();
    expect(said('roof-neg')).toBe('Upper left: a panel 3 m wide, 18 m long, with 54 m² of solar cells');
    expect(part('panels-there').textContent).toBe('2, 108 M² OF SOLAR CELLS');
    tap('roof-neg');
    press('panels-take');
    expect(hullBuilds()[0].record).toMatchObject({ kind: 'panelsOff', panels: [{ side: 'roof-neg' }] });
  });

  it('has wings on the walls, the roof and the underside, and keeps the size picked of each kind', () => {
    press('panels-wing');
    expect(sizes()).toEqual(['12 m', '18 m']);
    tap('ridge');
    tap('roof-neg');
    expect(picked()).toEqual([{ kind: 'wing', side: 'ridge', wide: 12, long: 18, along: 0 }]);
    expect(words('panels-side')).toContain('Upper left: a wing goes on a wall, the roof or the underside.');
    expect([outline('roof-neg'), part('panel-roof-neg-mark').textContent]).toEqual(['', '✕']);
    press('panels-all');
    expect(picked().map(({ side }) => side)).toEqual(SURFACES.filter((side) => ['ridge', 'wall-pos', 'floor', 'wall-neg'].includes(side)));
    press('size-panel-more');
    press('size-wide-less');
    expect(sizes()).toEqual(['9 m', '24 m']);
    press('size-wide-less');
    expect([part('size-wide').textContent, part('size-wide-less').disabled]).toEqual(['6 m', true]);
    press('panels-flat');
    expect(sizes()).toEqual(['3 m', '18 m']);
    press('size-panel-less');
    expect(part('size-panel').textContent).toBe('16 m');
    press('panels-wing');
    expect(sizes()).toEqual(['6 m', '24 m']);
    expect(part('panels-start').textContent).toBe('🏗️ BUILD 4 SOLAR WINGS');
  });

  it('goes up to the width that some side takes, and says of the others what they take', () => {
    for (let k = 0; k < 4; k++) press('size-wide-more');
    expect([part('size-wide').textContent, part('size-wide-more').disabled]).toEqual(['4.5 m', true]);
    tap('wall-neg');
    expect(words('panels-side')).toContain('Left wall: this side takes panels 3 m wide at most.');
    door('east', 'x+');
    paint();
    tap('roof-pos');
    expect(words('panels-side')).toMatch(/Upper right: DOOR \d is in the wall next to it, .*: 3 m wide is the most\. A door can be moved/);
  });

  it('shows the module larger where no wing has to be in the picture', () => {
    const hull = () => Math.max(...[...part('panels-hull').attributes.get('points')!.matchAll(/(-?[\d.]+),/g)].map(([, x]) => Number(x)));
    const flat = hull();
    press('panels-wing');
    const wings = hull();
    expect(flat).toBeGreaterThan(1.15 * wings);
    press('panels-flat');
    expect(hull()).toBe(flat);
    expect(startPanels('hub', ['ridge'], { kind: 'wing', wide: 6, long: 6 })).toBeNull();
    paint();
    expect(hull()).toBe(wings);
  });

  it('draws them in the picture, a wing as far as that goes, and lets go of all when it closes', () => {
    press('panels-wing');
    for (const side of ['ridge', 'wall-pos', 'floor', 'wall-neg'] as const) {
      const spots = [...outline(side).matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
      expect(spots).toHaveLength(12);
      for (const [x, y] of spots) expect(Math.abs(x) <= 160 && Math.abs(y) <= 116, side).toBe(true);
      // Cut at the edge, and that far out.
      expect(Math.max(...spots.map(([x, y]) => Math.max(Math.abs(x) / 160, Math.abs(y) / 116))), side).toBe(1);
    }
    tap('ridge');
    section.drop();
    expect([section.picked(), part('panels').open]).toEqual([null, false]);
    part('panels').open = true;
    paint();
    expect([sizes(), section.picked()]).toEqual([['3 m', '18 m'], { up: [], off: [] }]);
  });

  it('shows the tanks that are there as what is in the way, and one being built too', () => {
    putOnHull(doc, { side: 'floor', across: 3, long: 12, along: 0, took: noMaterials(), job: 'hub@1' });
    expect(startTanks('hub', ['ridge'], { across: 6, long: 12 })).toBeNull();
    paint();
    expect([said('floor'), said('ridge'), said('wall-neg')]).toEqual(['Underside: there is a fuel tank already', 'Roof: there is a fuel tank already', 'Left wall: free']);
    expect(Number(part('panel-ridge-round').attributes.get('r'))).toBeGreaterThan(Number(part('panel-floor-round').attributes.get('r')));
    expect(outline('floor')).toBe('');
    tap('floor');
    tap('ridge');
    expect(section.picked()).toEqual({ up: [], off: [] });
    expect(part('panels-there').textContent).toBe('');
    press('panels-all');
    expect(picked()).toHaveLength(6);
  });
});
