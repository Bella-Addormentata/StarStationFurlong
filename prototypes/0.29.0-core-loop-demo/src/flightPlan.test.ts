// flightPlan.ts: a plan checked field by field, the phone's store, and what a
// ship's helm makes of a plan.

import { beforeEach, describe, expect, it } from 'vitest';
import {
  PLANS_MAX,
  hasPlan,
  listPlans,
  onPlansChange,
  parseFlightPlan,
  planChatText,
  plansAreLasting,
  planForHelm,
  removePlan,
  resetPlansForTest,
  savePlan,
  sharePlan,
  setPlanSharer,
  type FlightPlan,
} from './flightPlan';

let store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

const plan = (over: Partial<FlightPlan> = {}): FlightPlan => ({
  v: 1,
  id: 'plan-1',
  made: Date.UTC(2026, 11, 19, 14),
  by: 'Dorkmo',
  from: { kind: 'station', id: 'shared:room-home', name: 'HOME', planetId: 'planet-sovereign' },
  to: { kind: 'station', id: 'shared:room-high', name: 'HIGH', planetId: 'planet-sovereign' },
  mode: 'hop',
  fuel: 23,
  dvKmS: 0.57,
  flightMs: 54_000,
  ...over,
});

beforeEach(() => {
  store = new Map();
  resetPlansForTest();
  setPlanSharer(null);
});

describe('a plan read off chat or storage', () => {
  it('takes a whole plan and refuses one with any field wrong', () => {
    expect(parseFlightPlan(plan())).toEqual(plan());
    expect(parseFlightPlan(JSON.parse(JSON.stringify(plan())))).toEqual(plan());
    for (const bad of [
      null, 'plan', { ...plan(), v: 2 }, { ...plan(), id: '' }, { ...plan(), mode: 'warp' },
      { ...plan(), fuel: -1 }, { ...plan(), fuel: Number.NaN }, { ...plan(), dvKmS: 'fast' },
      { ...plan(), from: { ...plan().from, kind: 'moon' } }, { ...plan(), to: { ...plan().to, name: 'X'.repeat(65) } },
      { ...plan(), by: 7 }, { ...plan(), to: plan().from },
    ]) {
      expect(parseFlightPlan(bad)).toBeNull();
    }
  });

  it('takes a place named as long as a station may be (64)', () => {
    const long = plan({ to: { ...plan().to, name: 'X'.repeat(64) } });
    expect(parseFlightPlan(long)).toEqual(long);
  });

  it('says itself in one chat line', () => {
    expect(planChatText(plan())).toBe('🧭 FLIGHT PLAN: HOME → HIGH · SHIP HOP · 23 FUEL');
  });
});

describe('the phone\'s plans', () => {
  it('keeps the newest first, replaces one with the same id, and drops the oldest past the cap', () => {
    savePlan(plan({ id: 'a' }));
    savePlan(plan({ id: 'b' }));
    savePlan(plan({ id: 'a', fuel: 30 }));
    expect(listPlans().map((p) => [p.id, p.fuel])).toEqual([['a', 30], ['b', 23]]);
    for (let i = 0; i < PLANS_MAX + 3; i++) savePlan(plan({ id: `n${i}` }));
    expect(listPlans()).toHaveLength(PLANS_MAX);
    expect(hasPlan('b')).toBe(false);
    // What storage holds is read back after a reload.
    resetPlansForTest();
    expect(listPlans()[0]!.id).toBe(`n${PLANS_MAX + 2}`);
  });

  it('builds each change on what storage holds now, so another tab\'s plans are kept', () => {
    savePlan(plan({ id: 'here' }));
    // Another tab of the game saves one of its own…
    store.set('ssf-flight-plans', JSON.stringify([plan({ id: 'there' }), plan({ id: 'here' })]));
    expect(hasPlan('there')).toBe(true);
    // …and this tab's next save and delete keep it.
    savePlan(plan({ id: 'here-2' }));
    removePlan('here');
    expect(listPlans().map((p) => p.id)).toEqual(['here-2', 'there']);
  });

  it('keeps plans for the session when the browser blocks storage', () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new Error('SecurityError'); },
    });
    try {
      expect(listPlans()).toEqual([]);
      expect(savePlan(plan({ id: 'a' }))).toBe(true);
      expect(listPlans().map((p) => p.id)).toEqual(['a']);
      expect(plansAreLasting()).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', saved);
    }
  });

  it('removes one, tells its listeners, and skips junk in storage', () => {
    let changes = 0;
    onPlansChange(() => { changes++; });
    savePlan(plan({ id: 'a' }));
    removePlan('a');
    expect(listPlans()).toEqual([]);
    expect(changes).toBe(2);
    store.set('ssf-flight-plans', JSON.stringify([{ junk: true }, plan({ id: 'ok' })]));
    resetPlansForTest();
    expect(listPlans().map((p) => p.id)).toEqual(['ok']);
  });

  it('shares through the chat main.ts installs, and says when there is none', () => {
    expect(sharePlan(plan())).toBe(false);
    const sent: FlightPlan[] = [];
    setPlanSharer((p) => { sent.push(p); return true; });
    expect(sharePlan(plan())).toBe(true);
    expect(sent).toEqual([plan()]);
    // A plan others' games would not read never goes out.
    expect(sharePlan(plan({ fuel: -1 }))).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('refuses to keep a plan it would not read back after a reload', () => {
    expect(savePlan(plan({ to: { ...plan().to, name: 'X'.repeat(65) } }))).toBe(false);
    expect(listPlans()).toEqual([]);
    expect(savePlan(plan())).toBe(true);
    resetPlansForTest();
    expect(listPlans()).toEqual([plan()]);
  });
});

describe('a plan at a ship\'s helm', () => {
  const local = (id: string) => id.replace('shared:room-', '');
  const at = { id: 'home', name: 'HOME' };

  it('puts the picker on its destination when the ship is where it starts', () => {
    expect(planForHelm(plan(), at, ['high', 'other'], local)).toEqual({ ok: true, destId: 'high' });
  });

  it('says why it cannot fly one from here', () => {
    const why = (p: FlightPlan, choices = ['high']) => {
      const r = planForHelm(p, at, choices, local);
      return r.ok ? '' : r.why;
    };
    expect(why(plan(), [])).toBe('HIGH isn\'t a destination from here right now.');
    expect(why(plan({ from: { ...plan().from, id: 'shared:room-far', name: 'FAR' } }))).toBe('This plan starts at FAR, and the ship is at HOME.');
    expect(why(plan({ mode: 'move' }))).toContain('station move');
    // 🧭 …but one made of an invite holds from any station, and says so on the phone and in chat.
    const anywhere = plan({ from: { ...plan().from, id: 'shared:room-far', name: 'FAR' }, anyStart: true });
    expect(planForHelm(parseFlightPlan(JSON.parse(JSON.stringify(anywhere)))!, at, ['high'], local)).toEqual({ ok: true, destId: 'high' });
    expect(why(anywhere, [])).toBe('HIGH isn\'t a destination from here right now.');
    expect(parseFlightPlan({ ...plan(), anyStart: 'yes' })).toEqual(plan());
    expect(why(plan({ to: { kind: 'planet', id: 'planet-aris', name: 'ARIS PRIME', planetId: 'planet-aris' } }))).toContain('low orbit around ARIS PRIME');
  });
});
