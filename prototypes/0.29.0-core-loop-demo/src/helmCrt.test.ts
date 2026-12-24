/**
 * 🖥 The flight computer at a helm: its cockpit's readouts and labels
 * (helmCrtControls.ts), the tube's pictures (helmCrtScreen.ts), the LOCK
 * app's words and the owner's INSTALL CRT COMPUTER button (helmCrtUI.ts).
 * The room record and the PIN are flightComputerDoc.test.ts.
 */

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

// The helm's focus controller listens on window at load: not needed here.
vi.mock('./deviceFocus', () => ({ deviceFocus: { release() {} }, isDeviceFocusActive: () => false }));

import { COCKPIT_ACTIONS, TRIM_DIRS, cockpitLabel, cockpitReadouts, fuelBlocks } from './helmCrtControls';
import { HELM_CRT_APPS, HELM_SETTINGS_OPTIONS, paintHelmCrtIdle, paintHelmCrtInUse, paintHelmLed, paintLinesApp } from './helmCrtScreen';
import { lockSummary, withCrtInstall } from './helmCrtUI';
import { CRT_SCREEN_H, CRT_SCREEN_W, LED_H, LED_W } from './crtDeskScreen';
import { PIXEL_ICONS } from './pixelFont';
import {
  bindFlightComputerDoc,
  helmHasCrt,
  resetFlightComputerForTest,
  setFlightComputerOwnerCheck,
  setHelmCrt,
} from './flightComputerDoc';
import type { DeviceUI } from './devices';
import type { GoggleHudData } from './goggleHud';

afterEach(() => {
  resetFlightComputerForTest();
  vi.unstubAllGlobals();
});

/** A canvas as far as the tube's painters use it: the rectangles drawn. */
function surface() {
  const rects: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
  const ctx = {
    fillStyle: '#000' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, fill: String(this.fillStyle) });
    },
  };
  return { ctx, rects };
}

const hud = (over: Partial<GoggleHudData> = {}): GoggleHudData => ({
  craft: 'FERRY',
  mode: 'docked',
  planet: 'MARS',
  altitudeKm: 420,
  speedKms: 3.4,
  headingDeg: 7,
  periodS: 5_400,
  fuel: 50,
  capacity: 100,
  tanks: [{ kind: 'fuel', holds: 50 }, { kind: 'fuel', holds: 50 }],
  engines: 1,
  ...over,
});

describe('the cockpit (FLIGHT CONTROLS)', () => {
  it('names the helm\'s own buttons without their key hints or emoji', () => {
    expect(cockpitLabel('🚀 DEPART [D]')).toBe('DEPART');
    expect(cockpitLabel('🕹️ Fly by hand  [H]')).toBe('FLY BY HAND');
    expect(cockpitLabel('FUEL & DOCKING [F]')).toBe('FUEL & DOCKING');
  });

  it('reads the craft as the goggles\' HUD does', () => {
    expect(cockpitReadouts(null)).toEqual([['STATUS', 'NO SIGNAL']]);
    const rows = new Map(cockpitReadouts(hud()));
    expect([...rows.keys()]).toEqual(['MODE', 'ALT', 'SPEED', 'HDG', 'PERIOD', 'PLANET', 'TANKS', 'ENGINES']);
    expect(rows.get('HDG')).toBe('007');
    expect(rows.get('PLANET')).toBe('MARS');
    expect(rows.get('TANKS')).toBe('2');
    expect(rows.get('ENGINES')).toBe('1');
    expect(new Map(cockpitReadouts(hud({ headingDeg: 359.7 }))).get('HDG')).toBe('000');
    const blank = new Map(cockpitReadouts(hud({ altitudeKm: null, speedKms: null, headingDeg: null, periodS: null, planet: null })));
    for (const k of ['ALT', 'SPEED', 'HDG', 'PERIOD', 'PLANET']) expect(blank.get(k)).toBe('---');
  });

  it('draws the tanks as blocks', () => {
    expect(fuelBlocks(50, 100, 12)).toBe('■'.repeat(6) + '□'.repeat(6));
    expect(fuelBlocks(500, 100, 4)).toBe('■■■■');
    expect(fuelBlocks(10, 0, 4)).toBe('□□□□');
    expect(fuelBlocks(Number.NaN, 100, 4)).toBe('□□□□');
  });

  it('presses only controls the helm\'s panels really have', () => {
    const src = ['devices.ts', 'helmFreeFlight.ts', 'stationHelm.ts']
      .map((f) => readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'))
      .join('\n');
    // DOCKING presses the helm's own buttons too (helmCrtDocking.ts).
    const docking = readFileSync(new URL('./helmCrtDocking.ts', import.meta.url), 'utf8').match(/#helm-[\w-]+/g) ?? [];
    expect(docking.length).toBeGreaterThan(5);
    for (const sel of [...COCKPIT_ACTIONS.flatMap((a) => a.sel.split(', ')), ...docking]) {
      const id = /^#([\w-]+)$/.exec(sel)?.[1];
      const dock = /^\[data-helm-dock="(\w+)"\]$/.exec(sel)?.[1];
      if (id) expect(new RegExp(`id(="| = ')${id}["']`).test(src), sel).toBe(true);
      else if (dock) expect(src).toContain('data-helm-dock="${verb}"');
      else expect(['[data-sk-tab="ship"]', '[data-sk-tab="keep"][aria-pressed="false"]']).toContain(sel);
    }
    for (const mark of ['data-helm-why="depart"', 'data-helm-why="free"', 'data-helm-note']) expect(src).toContain(mark);
    expect(src).toContain('data-sk-tab="${id}" aria-pressed="${id === on}"');
    for (const face of ['keep', 'ship']) expect(src, face).toContain(`${"$"}{tab('${face}', on, `);
    for (const dir of TRIM_DIRS) expect(src, dir).toMatch(new RegExp(`data-sk-dir(="|=\\\\?")?${dir}|'${dir}'`));
  });
});

describe('the flight computer\'s tube', () => {
  it('has an icon for every app, with SETTINGS and the login off the rail', () => {
    expect(HELM_CRT_APPS.filter((a) => a.rail !== false).map((a) => a.id)).toEqual(['flight', 'controls', 'docking', 'phone', 'maps']);
    expect(HELM_CRT_APPS.filter((a) => a.rail === false).map((a) => a.id)).toEqual(['settings', 'login']);
    for (const a of HELM_CRT_APPS) expect(PIXEL_ICONS[a.icon], a.id).toBeDefined();
  });

  it('keeps the computer\'s own options under SETTINGS, LOCK first', () => {
    expect(HELM_SETTINGS_OPTIONS.map((o) => o.id)).toEqual(['lock', 'remove']);
    for (const o of HELM_SETTINGS_OPTIONS) expect(PIXEL_ICONS[o.icon], o.id).toBeDefined();
  });

  it('draws only the rail\'s apps on the tube\'s rail', () => {
    const s = surface();
    paintHelmCrtInUse(s.ctx, { app: 'settings', docked: false, clock: '12:00', blink: false, paintApp: null });
    // The rail's highlight is an 18 px square at x 2: none for SETTINGS.
    expect(s.rects.some((r) => r.x === 2 && r.w === 18 && r.h === 18)).toBe(false);
    const flight = surface();
    paintHelmCrtInUse(flight.ctx, { app: 'flight', docked: false, clock: '12:00', blink: false, paintApp: null });
    expect(flight.rects.some((r) => r.x === 2 && r.w === 18 && r.h === 18)).toBe(true);
  });

  it('says on its idle screen whether the PIN is needed, inside the screen', () => {
    const open = surface();
    paintHelmCrtIdle(open.ctx, { clock: '14:32', blink: true, locked: false }, null);
    const locked = surface();
    paintHelmCrtIdle(locked.ctx, { clock: '14:32', blink: true, locked: true }, null);
    expect(JSON.stringify(open.rects)).not.toBe(JSON.stringify(locked.rects));
    for (const r of [...open.rects, ...locked.rects]) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(CRT_SCREEN_W);
      expect(r.y + r.h).toBeLessThanOrEqual(CRT_SCREEN_H);
    }
  });

  it('keeps an app\'s lines inside its window, and the readout inside the LED', () => {
    const s = surface();
    const rect = { x: 40, y: 30, w: 120, h: 40 };
    paintLinesApp(['FLIGHT CONTROLS', 'ALT 420 KM AND A LONG LINE THAT RUNS PAST THE EDGE', 'SPEED', 'MORE', 'AND MORE'])(s.ctx, rect);
    expect(s.rects.length).toBeGreaterThan(0);
    for (const r of s.rects) {
      expect(r.x).toBeGreaterThanOrEqual(rect.x);
      expect(r.x + r.w).toBeLessThanOrEqual(rect.x + rect.w);
      expect(r.y + r.h).toBeLessThanOrEqual(rect.y + rect.h);
    }
    const led = surface();
    paintHelmLed(led.ctx, true, '23:59');
    for (const r of led.rects) {
      expect(r.x + r.w).toBeLessThanOrEqual(LED_W);
      expect(r.y + r.h).toBeLessThanOrEqual(LED_H);
    }
  });
});

describe('the LOCK app', () => {
  it('tells each player what the PIN means for them', () => {
    expect(lockSummary({ set: false, owner: true, granted: false })).toMatch(/ONLY YOU.*SET A PIN/);
    expect(lockSummary({ set: false, owner: false, granted: false })).toMatch(/ONLY THE ROOM OWNER/);
    expect(lockSummary({ set: true, owner: true, granted: false })).toMatch(/ANYONE WHO TYPES IT/);
    expect(lockSummary({ set: true, owner: false, granted: true })).toMatch(/LOGGED IN/);
  });
});

/** Just enough of a page for one button. */
function fakePage() {
  type Btn = {
    id: string;
    type: string;
    textContent: string;
    title: string;
    style: { cssText: string; display: string };
    clicks: Array<(e: { stopPropagation(): void }) => void>;
    addEventListener(kind: string, fn: (e: { stopPropagation(): void }) => void): void;
    remove(): void;
    removed: boolean;
  };
  const made: Btn[] = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const b: Btn = {
        id: '',
        type: '',
        textContent: '',
        title: '',
        style: { cssText: '', display: '' },
        clicks: [],
        addEventListener(kind, fn) {
          if (kind === 'click') this.clicks.push(fn);
        },
        remove() {
          this.removed = true;
        },
        removed: false,
      };
      made.push(b);
      return b;
    },
  });
  const host = { children: [] as unknown[], appendChild(c: unknown) { this.children.push(c); } };
  const inner: DeviceUI & { mounted: number; ticks: number } = {
    mounted: 0,
    ticks: 0,
    mount() { this.mounted++; },
    unmount() { this.mounted--; },
    update() { this.ticks++; },
  };
  return { made, host: host as unknown as HTMLElement, inner };
}

describe('installing the CRT at a helm', () => {
  it('offers the owner a button that puts it on and opens the helm again', () => {
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    setFlightComputerOwnerCheck(() => true);
    const page = fakePage();
    let reopened = 0;
    const ui = withCrtInstall(page.inner, 'helm-1', () => reopened++);
    ui.mount(page.host);
    expect(page.inner.mounted).toBe(1);
    const btn = page.made[0];
    expect(btn.id).toBe('helm-crt-install-btn');
    expect(btn.style.display).toBe('');
    btn.clicks[0]({ stopPropagation() {} });
    expect(helmHasCrt('helm-1')).toBe(true);
    // Once, though the record's own notice arrives too.
    expect(reopened).toBe(1);
    ui.unmount();
    expect(btn.removed).toBe(true);
    expect(page.inner.mounted).toBe(0);
  });

  it('opens the CRT at once if one went on while the player walked up (Copilot\'s review of #486)', () => {
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    const page = fakePage();
    let reopened = 0;
    const ui = withCrtInstall(page.inner, 'helm-1', () => reopened++);
    // Chosen before the walk; the CRT goes on before the helm mounts.
    expect(setHelmCrt('helm-1', true)).toBeNull();
    ui.mount(page.host);
    ui.update(0.016);
    expect(reopened).toBe(1);
    expect(page.inner.ticks).toBe(0);
    ui.update(0.016);
    expect(reopened).toBe(1);
    ui.unmount();
  });

  it('hides it from everyone else, who still get the CRT when the owner puts one on', () => {
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    let owner = false;
    setFlightComputerOwnerCheck(() => owner);
    const page = fakePage();
    let reopened = 0;
    const ui = withCrtInstall(page.inner, 'helm-1', () => reopened++);
    ui.mount(page.host);
    const btn = page.made[0];
    expect(btn.style.display).toBe('none');
    btn.clicks[0]({ stopPropagation() {} });
    expect(helmHasCrt('helm-1')).toBe(false);
    expect(btn.textContent).toMatch(/OWNER/);
    ui.update(0.016);
    expect(page.inner.ticks).toBe(1);
    // The owner (here: the same room, another player) installs it.
    owner = true;
    ui.update(0.016);
    expect(btn.style.display).toBe('');
    expect(setHelmCrt('helm-1', true)).toBeNull();
    expect(reopened).toBe(1);
    // Another helm's CRT leaves this one alone.
    ui.unmount();
    reopened = 0;
    const page2 = fakePage();
    const other = withCrtInstall(page2.inner, 'helm-2', () => reopened++);
    other.mount(page2.host);
    setHelmCrt('helm-1', false);
    expect(reopened).toBe(0);
    other.unmount();
  });
});
