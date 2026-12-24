/**
 * 📱🧭 The helm's phone dock and the link that lets the phone's PLANS load a
 * flight plan into the helm (helmPlanLink.ts, phoneDock.ts kinds,
 * helmPhoneDock.ts).
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FlightPlan } from './flightPlan';
import {
  helmLoadedPlan,
  helmTakesPlans,
  loadPlanAtHelm,
  onHelmPlanLink,
  setHelmLoadedPlan,
  setHelmPlanLoader,
} from './helmPlanLink';
import { dockPhone, phoneDockKind, setPhoneDockHost, undockPhone } from './phoneDock';
import { helmDockCompact, phoneDockedAt, withHelmPhoneDock } from './helmPhoneDock';
import type { DeviceUI } from './devices';
import { statusLines } from './goggleHud';
import type { GoggleHudData } from './goggleHud';

const plan = (id: string): FlightPlan => ({
  v: 1,
  id,
  name: '',
  mode: 'hop',
  from: { kind: 'station', id: 'alpha', name: 'Alpha' },
  to: { kind: 'station', id: 'beta', name: 'Beta' },
  fuel: 25,
  dvKmS: 0.5,
  flightMs: 60_000,
  made: 0,
} as unknown as FlightPlan);

afterEach(() => {
  setHelmPlanLoader(null);
  vi.unstubAllGlobals();
});

describe('the helm lending the phone its plan loader', () => {
  it('takes plans only while a helm is open, and answers as the helm does', () => {
    expect(helmTakesPlans()).toBe(false);
    expect(loadPlanAtHelm(plan('p1'))).toBeNull();
    const seen: string[] = [];
    setHelmPlanLoader((p) => {
      seen.push(p.id);
      return p.id === 'p1' ? { ok: true, to: 'Beta' } : { ok: false, why: 'Not from here.' };
    });
    expect(helmTakesPlans()).toBe(true);
    expect(loadPlanAtHelm(plan('p1'))).toEqual({ ok: true, to: 'Beta' });
    expect(loadPlanAtHelm(plan('p2'))).toEqual({ ok: false, why: 'Not from here.' });
    expect(seen).toEqual(['p1', 'p2']);
    // A helm that throws is a refusal, not a broken phone.
    setHelmPlanLoader(() => { throw new Error('boom'); });
    expect(loadPlanAtHelm(plan('p1'))).toMatchObject({ ok: false });
    setHelmPlanLoader(null);
    expect(helmTakesPlans()).toBe(false);
  });

  it('says what the helm has loaded, telling only changes, and forgets it when the helm closes', () => {
    let told = 0;
    const off = onHelmPlanLink(() => { told++; });
    const loader = () => ({ ok: true as const, to: 'Beta' });
    setHelmPlanLoader(loader);
    expect(told).toBe(1);
    const p = plan('p1');
    setHelmLoadedPlan({ plan: p, destId: 'beta', destName: 'Beta' });
    expect(helmLoadedPlan()?.destId).toBe('beta');
    expect(told).toBe(2);
    setHelmLoadedPlan({ plan: p, destId: 'beta', destName: 'Beta' });
    expect(told).toBe(2);
    setHelmPlanLoader(null);
    expect(helmLoadedPlan()).toBeNull();
    expect(told).toBe(3);
    off();
    setHelmPlanLoader(loader);
    expect(told).toBe(3);
  });
});

describe('a phone dock of each kind', () => {
  /** A stand-in for the phone shell and the dock's slot. */
  const stage = (slot: { left: number; top: number; width: number; height: number }) => {
    const classes = new Set<string>();
    const vars = new Map<string, string>();
    const container = {
      classList: {
        add: (...c: string[]) => c.forEach((x) => classes.add(x)),
        remove: (...c: string[]) => c.forEach((x) => classes.delete(x)),
        contains: (c: string) => classes.has(c),
      },
      style: {
        setProperty: (k: string, v: string) => vars.set(k, v),
        removeProperty: (k: string) => vars.delete(k),
      },
    };
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'spacephone-container' ? container : null) });
    vi.stubGlobal('MutationObserver', class { observe(): void {} disconnect(): void {} });
    const opened: Array<string | undefined> = [];
    setPhoneDockHost({
      open: (app) => { opened.push(app); classes.add('active'); },
      close: () => { classes.delete('active'); },
    });
    const el = { getBoundingClientRect: () => slot } as unknown as HTMLElement;
    return { classes, vars, opened, el };
  };

  it("seats the phone at its own size in a helm's cradle, on PLANS", () => {
    const s = stage({ left: 900, top: 120, width: 320, height: 500 });
    let undocked = 0;
    expect(dockPhone(s.el, () => { undocked++; }, { kind: 'helm', app: 'plans' })).toBe(true);
    expect(phoneDockKind()).toBe('helm');
    expect(s.opened).toEqual(['plans']);
    expect([...s.classes].sort()).toEqual(['active', 'dock-helm', 'docked']);
    expect(s.vars.get('--dock-scale')).toBe('1');
    expect(s.vars.get('--dock-w')).toBe('320px');
    expect(s.vars.get('--dock-h')).toBe('500px');
    undockPhone();
    expect(undocked).toBe(1);
    expect(phoneDockKind()).toBeNull();
    expect(s.classes.size).toBe(0);
    expect(s.vars.size).toBe(0);
  });

  it("keeps the desk's dock as it was: scaled by whole numbers, its own class", () => {
    const s = stage({ left: 10, top: 10, width: 400, height: 400 });
    expect(dockPhone(s.el, () => {})).toBe(true);
    expect(phoneDockKind()).toBe('crt');
    expect(s.opened).toEqual([undefined]);
    expect(s.classes.has('dock-crt')).toBe(true);
    expect(s.vars.get('--dock-scale')).toBe('2');
    expect(s.vars.get('--dock-w')).toBe('200px');
    undockPhone();
  });

  it("dresses only the desk's dock in amber: no CRT rule reaches a docked phone of another kind", () => {
    const css = readFileSync(fileURLToPath(new URL('./crtDeskUI.ts', import.meta.url)), 'utf8');
    const rules = css.match(/#spacephone-container\.docked[^\s{,:]*/g) ?? [];
    expect(rules.length).toBeGreaterThan(5);
    for (const r of rules) expect(r.startsWith('#spacephone-container.docked.dock-crt')).toBe(true);
  });
});

describe("the helm's cradle", () => {
  /** A bare stand-in element: enough DOM for the cradle to build itself. */
  class El {
    id = '';
    className = '';
    textContent = '';
    innerHTML = '';
    title = '';
    type = '';
    kids: El[] = [];
    removed = false;
    private names = new Set<string>();
    private on = new Map<string, (e: unknown) => void>();
    classList = {
      add: (...c: string[]) => c.forEach((x) => this.names.add(x)),
      remove: (...c: string[]) => c.forEach((x) => this.names.delete(x)),
      contains: (c: string) => this.names.has(c),
      toggle: (c: string, on?: boolean) => {
        const want = on ?? !this.names.has(c);
        if (want) this.names.add(c);
        else this.names.delete(c);
        return want;
      },
    };
    vars = new Map<string, string>();
    style = {
      setProperty: (k: string, v: string) => this.vars.set(k, v),
      removeProperty: (k: string) => this.vars.delete(k),
    };
    append(...c: El[]): void { this.kids.push(...c); }
    appendChild(c: El): void { this.kids.push(c); }
    setAttribute(): void {}
    addEventListener(t: string, f: (e: unknown) => void): void { this.on.set(t, f); }
    remove(): void { this.removed = true; }
    getBoundingClientRect() { return { left: 900, top: 160, width: 320, height: 500 }; }
    click(): void { this.on.get('click')?.({ stopPropagation: () => {} }); }
    find(id: string): El | null {
      if (this.id === id) return this;
      for (const k of this.kids) {
        const f = k.find(id);
        if (f) return f;
      }
      return null;
    }
  }

  const stage = (width: number, height: number) => {
    const phone = new El();
    phone.id = 'spacephone-container';
    const head = new El();
    const body = new El();
    const view = { innerWidth: width, innerHeight: height, resize: null as null | (() => void) };
    vi.stubGlobal('document', {
      getElementById: (id: string) => (id === 'spacephone-container' ? phone : head.find(id) ?? body.find(id)),
      createElement: () => new El(),
      head,
      body,
      activeElement: null,
    });
    vi.stubGlobal('window', {
      get innerWidth() { return view.innerWidth; },
      get innerHeight() { return view.innerHeight; },
      addEventListener: (t: string, f: () => void) => { if (t === 'resize') view.resize = f; },
      removeEventListener: (t: string) => { if (t === 'resize') view.resize = null; },
    });
    vi.stubGlobal('MutationObserver', class { observe(): void {} disconnect(): void {} });
    setPhoneDockHost({
      open: () => { phone.classList.add('active'); },
      close: () => { phone.classList.remove('active'); },
    });
    const inner: DeviceUI = { mount: () => {}, unmount: () => {}, update: () => {} };
    const host = new El();
    return { phone, host, body, view, inner };
  };

  it('folds to a pill where the full cradle would cover the helm panel or run off the bottom', () => {
    expect(helmDockCompact(1280, 800)).toBe(false);
    expect(helmDockCompact(1139, 800)).toBe(true);
    expect(helmDockCompact(800, 900)).toBe(true);
    expect(helmDockCompact(1600, 679)).toBe(true);
  });

  it('holds the phone in the console it was docked at only, and lets go when the helm closes', () => {
    const s = stage(1280, 800);
    const ui = withHelmPhoneDock(s.inner, 'helm-a');
    ui.mount(s.host as unknown as HTMLElement);
    const root = s.body.find('helm-phone-dock');
    expect(root?.classList.contains('compact')).toBe(false);
    s.body.find('helm-phone-dock-btn')?.click();
    expect(phoneDockKind()).toBe('helm');
    expect(phoneDockedAt('helm-a')).toBe(true);
    expect(phoneDockedAt('helm-b')).toBe(false);
    expect(s.phone.vars.get('--dock-x')).toBe('900px');
    // A narrower window folds it, the phone still docked.
    s.view.innerWidth = 900;
    s.view.resize?.();
    expect(root?.classList.contains('compact')).toBe(true);
    expect(phoneDockedAt('helm-a')).toBe(true);
    ui.unmount();
    expect(phoneDockKind()).toBeNull();
    expect(phoneDockedAt('helm-a')).toBe(false);
    expect(s.phone.classList.contains('active')).toBe(false);
    expect(root?.removed).toBe(true);
  });

  it('opens folded in a small window', () => {
    const s = stage(800, 600);
    const ui = withHelmPhoneDock(s.inner, 'helm-a');
    ui.mount(s.host as unknown as HTMLElement);
    expect(s.body.find('helm-phone-dock')?.classList.contains('compact')).toBe(true);
    ui.unmount();
  });
});

describe("the goggles' HUD with a plan loaded", () => {
  const data = (extra: Partial<GoggleHudData> = {}): GoggleHudData => ({
    craft: 'Yard', mode: 'docked', planet: 'Sovereign II', altitudeKm: 400, speedKms: 7.67, headingDeg: 90,
    periodS: 5556, fuel: 100, capacity: 100, tanks: [{ kind: 'fuel', holds: 100 }], engines: 1, ...extra,
  });

  it('names where DEPART will fly, until a flight is under way', () => {
    expect(statusLines(data({ plan: { title: 'Alpha → Beta', to: 'Beta' } }))).toEqual([
      'MODE DOCKED', 'PLANET SOVEREIGN II', 'PERIOD 92.6 MIN', 'PLAN → BETA', 'DEPART FLIES IT',
    ]);
    const flying = statusLines(data({
      mode: 'transfer',
      plan: { title: 'Alpha → Beta', to: 'Beta' },
      flight: { to: 'Beta', phase: 'fly', wait: 0, remaining: 30, pct: 50 },
    }));
    expect(flying).not.toContain('PLAN → BETA');
  });
});
