/**
 * ↔️ THIS MODULE'S LENGTH on a door panel: what its buttons pick, what it says
 * of that, and the job it starts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { setDoorRecords } from './doorLayout';
import { bindDoorLayoutDoc, defaultDoorLayoutRecords, writeDoorLayout } from './doorLayoutDoc';
import { bindDoorsDoc } from './doorsDoc';
import { bindFloorPlan, readRoomDims, roomPlanArrived, writeRoomDims } from './floorPlanDoc';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc, lengthBuild, readRoomBuilds } from './moduleBuildDoc';
import { LengthSection } from './moduleLengthSection';
import { bindRobotDoc } from './robotDoc';
import { bindWindowLayoutDoc } from './windowLayoutDoc';

/** As much of a page as the section touches. */
class Part {
  style: Record<string, string> = {};
  textContent = '';
  html = '';
  open = false;
  disabled = false;
  private readonly heard = new Map<string, () => void>();
  addEventListener(kind: string, hear: () => void): void { this.heard.set(kind, hear); }
  fire(kind: string): void { this.heard.get(kind)?.(); }
}
const IDS = ['', '-size', '-end', '-state', '-start'].map((id) => `docking-own${id}`)
  .concat(['', '-less', '-more'].map((id) => `docking-size-own${id}`));

let parts: Map<string, Part>;
let section: LengthSection;
let refusal: string | null;
let mayChange: boolean;
let picks: Array<ReturnType<LengthSection['picked']>>;
const part = (id: string): Part => parts.get(`docking-${id}`)!;
const press = (id: string): void => part(id).fire('click');
const words = (): string => part('own-state').html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const paint = (): void => section.render(readRoomBuilds(), mayChange, (id, html) => { parts.get(id)!.html = html; });

beforeEach(() => {
  const doc = new Y.Doc();
  for (const bind of [bindFloorPlan, bindFurnitureDoc, bindDoorLayoutDoc, bindWindowLayoutDoc, bindRobotDoc, bindModuleBuildDoc, bindDoorsDoc]) bind(doc);
  roomPlanArrived(doc);
  writeRoomDims(2, 3);
  setDoorRecords(defaultDoorLayoutRecords());
  parts = new Map(IDS.map((id) => [id, new Part()]));
  vi.stubGlobal('document', { getElementById: (id: string) => parts.get(id) ?? null });
  vi.stubGlobal('alert', (text: string) => { throw new Error(text); });
  [refusal, mayChange, picks] = [null, true, []];
  section = new LengthSection({
    roomId: () => 'hub', doorId: () => 'south', refusal: () => refusal, onPick: () => picks.push(section.picked()), repaint: paint,
  });
  section.wire();
  part('own').open = true;
  part('own').fire('toggle');
  return () => vi.unstubAllGlobals();
});

describe("THIS MODULE'S LENGTH", () => {
  it('starts with the size there is, at the end of the door one stands at', () => {
    expect(part('own-size').textContent).toBe('12 m across, 18 m long');
    expect([part('own-end').textContent, part('size-own').textContent]).toEqual(['⇄ THE END WITH DOOR 3', '18 m']);
    expect([part('own-start').style.display, section.picked()]).toEqual(['none', null]);
  });

  it('goes from as long as it is wide to five tiles, and says what each takes', () => {
    press('size-own-less');
    expect([part('size-own').textContent, part('size-own-less').disabled, part('size-own-more').disabled]).toEqual(['12 m', true, false]);
    expect(part('own-start').textContent).toBe('🔧 MAKE IT 12 M LONG');
    expect(words()).toContain('come back to this room');
    for (let k = 0; k < 5; k++) press('size-own-more');
    expect([part('size-own').textContent, part('size-own-more').disabled]).toEqual(['30 m', true]);
    expect(part('own-start').textContent).toBe('🏗️ MAKE IT 30 M LONG');
    expect(words()).toContain('12 m of module goes in there');
    expect(picks.at(-1)).toEqual({ dims: { cols: 2, rows: 3 }, end: 'y+', to: { cols: 2, rows: 5 } });
  });

  it('one that lies along x stays longer than it is wide', () => {
    writeRoomDims(4, 2);
    paint();
    press('size-own-less');
    expect([part('size-own').textContent, part('size-own-less').disabled]).toEqual(['18 m', true]);
    expect(picks.at(-1)).toMatchObject({ end: 'x-', to: { cols: 3, rows: 2 } });
  });

  it('works at either end, and says what is in the way there', () => {
    writeFurnitureItem({ id: 'plant', kind: 'lamp-table', pos: { x: 0.5, z: 7 }, rot: 0, movable: true });
    press('size-own-less');
    expect(words()).toContain("That can't be done now: plant is in the part that would go: move it first.");
    expect(part('own-start').style.display).toBe('none');
    press('own-end');
    expect(part('own-end').textContent).toBe('⇄ THE END WITH DOOR 1');
    expect([part('own-start').style.display, picks.at(-1)!.end]).toEqual(['', 'y-']);
  });

  it('starts the job, and steps aside for it', () => {
    press('size-own-more');
    press('own-start');
    expect(lengthBuild()!.record).toMatchObject({ kind: 'longer', end: 'y+', to: { cols: 2, rows: 4 } });
    expect(section.picked()).toBeNull();
    mayChange = false;
    paint();
    expect(part('own').style.display).toBe('none');
  });

  it('starts nothing that is refused', () => {
    press('size-own-more');
    refusal = 'this module is in flight';
    expect(() => press('own-start')).toThrow("That can't be done now: this module is in flight.");
    paint();
    expect([words().includes('this module is in flight'), part('own-start').style.display, lengthBuild()]).toEqual([true, 'none', null]);
  });

  it('lets go of the pick when the panel closes, the section folds, or the module changes', () => {
    press('size-own-more');
    section.drop();
    expect(section.picked()).toBeNull();
    press('size-own-more');
    part('own').open = false;
    part('own').fire('toggle');
    expect(picks.at(-1)).toBeNull();
    part('own').open = true;
    press('size-own-more');
    expect(section.picked()).not.toBeNull();
    writeRoomDims(2, 4);
    expect(section.picked()).toBeNull();
    paint();
    expect([readRoomDims().rows, part('size-own').textContent]).toEqual([4, '24 m']);
  });

  it('lets go of it, and of its picture, once someone else has the robots at it', () => {
    press('size-own-more');
    mayChange = false;
    paint();
    expect([section.picked(), picks.at(-1)]).toEqual([null, null]);
  });

  it('knows a door by its sign', () => {
    writeDoorLayout({ id: 'south', wall: 'y+', lateral: 0, placed: true, label: 'POOL' });
    paint();
    expect(part('own-end').textContent).toBe('⇄ THE END WITH POOL');
  });
});
