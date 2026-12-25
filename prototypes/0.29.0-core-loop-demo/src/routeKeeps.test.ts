// routeKeeps.ts tests: what a ship's route needs stays aboard, no tank comes there while it
// flies, and what can't be told keeps nothing. (The rules themselves: routeParts.test.ts.)

import { beforeEach, describe, expect, it, vi } from 'vitest';

const ship = vi.hoisted(() => ({ runs: (): boolean => false, rules: (): boolean => false, tanks: [] as Array<{ kind?: string }> }));
vi.mock('./pilotRoute', () => ({ isRouteRunning: (route: { runs(): boolean }) => route.runs() }));
vi.mock('./shipRoute', () => ({ readShipRoute: () => ship, routeRulesFlightNow: () => ship.rules() }));
vi.mock('./exteriorDoc', () => ({ readHullTanks: () => ship.tanks }));

import { FURNITURE, type FurnitureItem, type FurnitureKind } from './furniture';
import { routeBars, routeKeeps } from './routeKeeps';
import { TANKS_LOCK_REFUSAL } from './routeParts';

const item = (id: string, kind: FurnitureKind): FurnitureItem => ({ id, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });

beforeEach(() => {
  Object.assign(ship, { runs: () => false, rules: () => false, tanks: [] });
  FURNITURE.splice(0, FURNITURE.length, item('helm', 'helm-console'), item('engine', 'engine-block'), item('tank', 'fuel-tank'), item('tank-2', 'fuel-tank'), item('sofa', 'sofa-back'));
});

describe('what a ship’s route keeps aboard', () => {
  it('is nothing at all while it does not run', () => {
    expect(['helm', 'engine', 'tank', 'sofa'].map((id) => routeKeeps(id))).toEqual([null, null, null, null]);
  });

  it('is a helm, an engine and a tank while it does, and whatever they come with', () => {
    ship.runs = () => true;
    expect(routeKeeps('helm')).toContain('this is its last helm');
    expect(routeKeeps('tank')).toContain('keeps this fuel tank aboard. Remove another');
    expect([routeKeeps('tank-2'), routeKeeps('sofa')]).toEqual([null, null]);
    // One that goes with the engine that it is mounted on.
    expect(routeKeeps('sofa', new Set(['sofa', 'engine']))).toContain('engine block');
    ship.tanks = [{ kind: 'fuel' }];
    FURNITURE.splice(3, 1);
    expect(routeKeeps('tank')).toContain('Remove another fuel tank');
  });

  it('is every tank while the timetable flies the ship', () => {
    ship.rules = () => true;
    expect([routeKeeps('tank-2'), routeKeeps('sofa'), routeKeeps('sofa', new Set(['sofa', 'tank']))]).toEqual([TANKS_LOCK_REFUSAL, null, TANKS_LOCK_REFUSAL]);
  });

  it('is no reason not to bring something, but for a tank while the timetable flies the ship', () => {
    ship.runs = () => true;
    expect(routeBars('fuel-tank')).toBe(false);
    ship.rules = () => true;
    expect([routeBars('fuel-tank'), routeBars('helm-console'), routeBars('sofa-back')]).toEqual([true, false, false]);
  });

  it('is nothing where nobody can tell', () => {
    const broken = () => { throw new Error('no doc'); };
    Object.assign(ship, { runs: broken, rules: broken });
    expect([routeKeeps('helm'), routeKeeps('tank'), routeBars('fuel-tank')]).toEqual([null, null, false]);
  });
});
