import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RADAR_RANGES,
  radarTagX,
  orbitRingPx,
  paintFuelDisplay,
  paintRadarDisplay,
  paintTrajectoryDisplay,
  radarRange,
  tankShares,
  type FlightTrack,
} from './crtFlightDisplays';
import {
  DISPLAYS,
  DISPLAY_DEFAULT,
  SCREEN2_MODES,
  displayImageId,
  displayMode,
  nextDisplayMode,
  paintScreen2,
  registerScreen2Painter,
  resetScreen2ForTest,
  screen2Mode,
  setDisplayImage,
  setDisplayMode,
  subscribeDisplays,
  type Display,
} from './crtScreen2';
import { DISPLAY_APPS, DISPLAY_FLIGHT, displayWhere } from './crtSettingsApp';
import { DEFAULT_PLACES, type DeskPlaces } from './deskItems';
import { AMBER, CRT_SCREEN_H, CRT_SCREEN_W } from './crtDeskScreen';
import type { GoggleHudData } from './goggleHud';
import { drawPixelText } from './pixelFont';
import type { Tank } from './propellants';

/** A small monitor's picture, under its bar (crtScreen2.ts). */
const RECT = { x: 2, y: 13, w: 252, h: 177 };

function recorder() {
  const rects: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
  const surface = {
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) { rects.push({ x, y, w, h, fill: String(this.fillStyle) }); },
  };
  return { surface, rects };
}

function expectInside(rects: ReturnType<typeof recorder>['rects'], r = RECT): void {
  for (const p of rects) {
    expect(p.x).toBeGreaterThanOrEqual(r.x);
    expect(p.y).toBeGreaterThanOrEqual(r.y);
    expect(p.x + p.w).toBeLessThanOrEqual(r.x + r.w);
    expect(p.y + p.h).toBeLessThanOrEqual(r.y + r.h);
  }
}

const fuelTanks = (...holds: number[]): Tank[] => holds.map((n) => ({ kind: 'fuel', holds: n }));
/** As much as goes round a hull: four tanks for hydrogen, three for oxygen. */
const APART: Tank[] = [
  ...Array.from({ length: 4 }, (): Tank => ({ kind: 'hydrogen', holds: 48_000 })), ...Array.from({ length: 3 }, (): Tank => ({ kind: 'oxygen', holds: 96_000 })),
];

const figures = (over: Partial<GoggleHudData> = {}): GoggleHudData => ({
  craft: 'FERRY OF THE LONG WAY ROUND THE OUTER STATIONS',
  mode: 'transfer',
  planet: 'MARS',
  altitudeKm: 412.5,
  speedKms: 3.38,
  headingDeg: 271,
  periodS: 7020,
  fuel: 140,
  capacity: 300,
  tanks: fuelTanks(100, 100, 100),
  engines: 2,
  trim: { dRadiusKm: 1.25, dPhaseDeg: -0.4 },
  burn: 'RAISE',
  free: { zone: 'approach', relSpeedKms: 0.21, capKms: 0.5, nearest: 'STATION WITH A VERY LONG NAME INDEED', parked: false, stick: true },
  flight: { to: 'STATION WITH A VERY LONG NAME INDEED', phase: 'fly', wait: 0, remaining: 640, pct: 0.37 },
  note: 'A MOVE IS UNDER WAY ROUND THE PLANET TO THE NEXT SLOT',
  plan: { title: 'THE MORNING RUN', to: 'STATION 2' },
  ...over,
});

const track = (over: Partial<FlightTrack> = {}): FlightTrack => ({
  planet: 'MARS',
  planetRadiusKm: 3390,
  here: { radiusKm: 3802.5, angle: 1.2 },
  contacts: [
    { name: 'STATION WITH A VERY LONG NAME INDEED', kind: 'station', x: 3, z: -4, km: 5 },
    { name: 'FERRY', kind: 'ship', x: -30, z: 10, km: Math.hypot(30, 10) },
    { name: 'TUG', kind: 'ship', x: 0.5, z: 0.2, km: Math.hypot(0.5, 0.2) },
    { name: 'FAR', kind: 'station', x: 2000, z: 0, km: 2000 },
  ],
  ...over,
});

describe('the flight displays', () => {
  it('fills the tanks in order', () => {
    expect(tankShares(150, fuelTanks(100, 100, 100))).toEqual([1, 0.5, 0]);
    expect(tankShares(400, fuelTanks(100, 100, 100))).toEqual([1, 1, 1]);
    expect(tankShares(-5, fuelTanks(100, 100))).toEqual([0, 0]);
    expect(tankShares(Number.NaN, fuelTanks(100, 100))).toEqual([0, 0]);
    expect(tankShares(50, [])).toEqual([]);
    // 🛢️ One round the hull takes as much as it holds.
    expect(tankShares(1300, fuelTanks(100, 2400, 2400))).toEqual([1, 0.5, 0]);
  });

  it('fills those for hydrogen or oxygen with what the ones for both have no room for', () => {
    const tanks: Tank[] = [...fuelTanks(100, 300), { kind: 'hydrogen', holds: 1200 }, { kind: 'oxygen', holds: 1200 }, { kind: 'oxygen', holds: 2400 }];
    const shares = (fuel: number, hydrogen: number, oxygen: number): number[] =>
      tankShares(fuel, tanks, [{ one: 'hydrogen', level: hydrogen, holds: 1600 }, { one: 'oxygen', level: oxygen, holds: 4000 }]);
    expect(shares(250, 250, 250)).toEqual([1, 0.5, 0, 0, 0]);
    expect(shares(1000, 1000, 2800)).toEqual([1, 1, 0.5, 1, 0.5]);
    // All there is of the one is in its own, when there is none of the other.
    expect(shares(0, 600, 0)).toEqual([0, 0, 0.5, 0, 0]);
  });

  it("the radar's range holds the three nearest, with a little room", () => {
    expect(radarRange([])).toBe(50);
    expect(radarRange([0.5])).toBe(1);
    expect(radarRange([0.9])).toBe(2);
    expect(radarRange([3, 1, 2, 900])).toBe(5);
    expect(radarRange([Number.NaN, -1, 8])).toBe(10);
    expect(radarRange([9e9])).toBe(RADAR_RANGES[RADAR_RANGES.length - 1]);
    // Up to across the highest orbit slots: a station on Sovereign II's
    // slot 15 seen from slot 0 is over 185,000 km away.
    expect(radarRange([60000])).toBe(100000);
    expect(radarRange([185000])).toBe(500000);
    expect(RADAR_RANGES[RADAR_RANGES.length - 1]).toBeGreaterThanOrEqual(2 * 192000);
  });

  it("a contact's name stays on the scope, clear of the list beside it", () => {
    expect(radarTagX(100, 30, 200)).toBe(104);
    // Near the right edge: left of the mark.
    expect(radarTagX(180, 30, 200)).toBe(146);
    expect(radarTagX(180, 30, 200) + 30).toBeLessThanOrEqual(200);
  });

  it("on a transfer TRAJECTORY draws no arrow along the ring", () => {
    const now = Date.UTC(2026, 11, 21, 2, 0, 0);
    // The arrow is the only hot amber on the plot (the figures start right
    // of it, the transfer's progress bar runs along the foot under it).
    const hotOnPlot = (mode: GoggleHudData['mode']) => {
      const r = recorder();
      paintTrajectoryDisplay(r.surface, RECT, figures({ mode }), track(), now);
      return r.rects.filter((p) => p.fill === AMBER.hot && p.x < RECT.x + 4 + 124 && p.y < RECT.y + RECT.h - 10).length;
    };
    expect(hotOnPlot('orbit')).toBeGreaterThan(5);
    expect(hotOnPlot('transfer')).toBe(0);
  });

  it("the craft's ring sits clear of the planet and inside the room it has", () => {
    const low = orbitRingPx(200, 30, 80);
    const high = orbitRingPx(36000, 30, 80);
    expect(low).toBeGreaterThan(30);
    expect(high).toBeGreaterThan(low);
    expect(high).toBeLessThanOrEqual(80);
    expect(orbitRingPx(1e9, 30, 80)).toBeLessThanOrEqual(80);
    expect(orbitRingPx(Number.NaN, 30, 80)).toBe(35);
  });

  it('paints inside the picture, with figures, with none, and with no tanks', () => {
    const now = Date.UTC(2026, 11, 21, 2, 0, 0);
    for (const d of [figures(), figures({ fuel: 5, burn: null, free: null, flight: null, plan: null, note: null, trim: null }), figures({ tanks: fuelTanks(...Array(9).fill(100)), fuel: 450, capacity: 900 }), figures({ tanks: fuelTanks(...Array(8).fill(24_000)), fuel: 190_000, capacity: 192_000 }), figures({ tanks: APART, propellants: [{ one: 'hydrogen', level: 190_000, holds: 192_000 }, { one: 'oxygen', level: 290_000, holds: 288_000 }], fuel: 190_000, capacity: 192_000 }), figures({ tanks: [], fuel: 0, capacity: 0 }), null]) {
      for (const t of [now, now + 500]) {
        const fuel = recorder();
        paintFuelDisplay(fuel.surface, RECT, d, t);
        expectInside(fuel.rects);
        expect(fuel.rects.length).toBeGreaterThan(10);
        const traj = recorder();
        paintTrajectoryDisplay(traj.surface, RECT, d, d ? track() : null, t);
        expectInside(traj.rects);
        expect(traj.rects.length).toBeGreaterThan(10);
      }
    }
    for (const t of [track(), track({ contacts: [] }), track({ planet: null }), null]) {
      const radar = recorder();
      paintRadarDisplay(radar.surface, RECT, t, now);
      expectInside(radar.rects);
      expect(radar.rects.length).toBeGreaterThan(10);
    }
  });

  it("FUEL has each tank's letter under its gauge, and a line for hydrogen and for oxygen", () => {
    /** Whether a picture has these words anywhere. */
    const reads = (over: Partial<GoggleHudData>) => {
      const picture = recorder();
      paintFuelDisplay(picture.surface, RECT, figures({ burn: null, ...over }), 0);
      const has = new Set(picture.rects.map(({ x, y, w, h }) => `${x} ${y} ${w} ${h}`));
      return (words: string): boolean => {
        const written = recorder();
        drawPixelText(written.surface, words, 0, 0, AMBER.mid);
        const [first, ...rest] = written.rects;
        return picture.rects.some((at) => at.w === first.w && at.h === first.h
          && rest.every(({ x, y, w, h }) => has.has(`${at.x + x - first.x} ${at.y + y - first.y} ${w} ${h}`)));
      };
    };
    const both = reads({ tanks: fuelTanks(100, 100, 100) });
    expect(['T1', 'T2', 'T3', 'H2', 'O3', 'H 1', 'O 2'].filter(both)).toEqual(['T1', 'T2', 'T3']);
    const apart = reads({
      tanks: [...fuelTanks(100), { kind: 'hydrogen', holds: 1200 }, { kind: 'oxygen', holds: 2400 }], fuel: 700, capacity: 1300,
      propellants: [{ one: 'hydrogen', level: 700, holds: 1300 }, { one: 'oxygen', level: 1900, holds: 2500 }],
    });
    expect(['T1', 'T2', 'T3', 'H2', 'O3', 'H 700 / 1300', 'O 1900 / 2500'].filter(apart)).toEqual(['T1', 'H2', 'O3', 'H 700 / 1300', 'O 1900 / 2500']);
  });

  it('FUEL goes by all the tanks, also those past the ones it draws', () => {
    // Five small tanks, one for hydrogen, and past these a fuel tank and one for oxygen.
    const tanks: Tank[] = [...fuelTanks(...Array(5).fill(100)), { kind: 'hydrogen', holds: 1200 }, ...fuelTanks(2400), { kind: 'oxygen', holds: 1200 }];
    /** How high each gauge is filled. */
    const fills = (level: number): number[] => {
      const { surface, rects } = recorder();
      paintFuelDisplay(surface, RECT, figures({
        tanks, fuel: level, capacity: 4100, burn: null, propellants: [{ one: 'hydrogen', level, holds: 4100 }, { one: 'oxygen', level, holds: 4100 }],
      }), 0);
      return rects.filter(({ w, h, fill }) => w === 10 && h > 1 && fill !== AMBER.deep).map(({ h }) => h);
    };
    const [full] = fills(4100);
    expect(fills(4100)).toEqual(Array(6).fill(full));
    expect(fills(3500)).toEqual([...Array(5).fill(full), full / 2]);
    // Up to 2,900 there is room in those for both.
    expect(fills(2900)).toEqual(Array(5).fill(full));
  });

  it('FUEL shows less in a tank with less in it', () => {
    const lit = (fuel: number) => {
      const r = recorder();
      paintFuelDisplay(r.surface, RECT, figures({ fuel, burn: null }), 0);
      return r.rects.reduce((n, p) => n + p.w * p.h, 0);
    };
    expect(lit(300)).toBeGreaterThan(lit(60));
  });
});

describe('each small monitor shows its own thing', () => {
  afterEach(() => {
    resetScreen2ForTest();
    vi.unstubAllGlobals();
  });

  it('the second monitor the map, as it always did; the new ones the flight systems', () => {
    expect(DISPLAYS).toEqual(['monitor2', 'monitor3', 'monitor4', 'monitor5']);
    expect(DISPLAYS.map((d) => displayMode(d))).toEqual(['maps', 'fuel', 'trajectory', 'radar']);
    expect(screen2Mode()).toBe('maps');
  });

  it('a pick on one leaves the others, and listeners hear which', () => {
    const heard: Display[] = [];
    const off = subscribeDisplays((d) => heard.push(d));
    setDisplayMode('monitor4', 'clock');
    expect(displayMode('monitor4')).toBe('clock');
    expect(displayMode('monitor3')).toBe('fuel');
    expect(nextDisplayMode('monitor3')).toBe('trajectory');
    expect(heard).toEqual(['monitor4', 'monitor3']);
    // Not a display, or not a choice: ignored.
    setDisplayMode('monitor9' as Display, 'clock');
    setDisplayMode('monitor5', 'tv' as never);
    expect(displayMode('monitor5')).toBe('radar');
    expect(heard).toHaveLength(2);
    off();
    setDisplayMode('monitor5', 'off');
    expect(heard).toHaveLength(2);
  });

  it('each keeps its own photo', () => {
    setDisplayImage('monitor3', 'shot-a');
    setDisplayImage('monitor5', 'shot-b');
    expect(displayImageId('monitor2')).toBeNull();
    expect(displayImageId('monitor3')).toBe('shot-a');
    expect(displayImageId('monitor5')).toBe('shot-b');
    expect(displayMode('monitor3')).toBe('image');
    expect(displayMode('monitor4')).toBe(DISPLAY_DEFAULT.monitor4);
  });

  it('kept in the browser, the second monitor under the keys it always had', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
    setDisplayMode('monitor2', 'clock');
    setDisplayImage('monitor4', 'shot-c');
    expect(kept.get('ssf-desk-screen2')).toBe('clock');
    expect(kept.get('ssf-desk-screen4')).toBe('image');
    expect(kept.get('ssf-desk-screen4-image')).toBe('shot-c');
    // A new visit reads them back; a bad value is the default.
    resetScreen2ForTest();
    kept.set('ssf-desk-screen5', 'tv');
    expect(displayMode('monitor2')).toBe('clock');
    expect(displayMode('monitor4')).toBe('image');
    expect(displayImageId('monitor4')).toBe('shot-c');
    expect(displayMode('monitor5')).toBe('radar');
  });

  it("names its screen on the bar and tells its painter which monitor it is", () => {
    let got: Display | null = null;
    registerScreen2Painter('radar', (_ctx, _rect, d) => { got = d; });
    const r = recorder();
    paintScreen2(r.surface, 'radar', new Date(2026, 11, 21), 'monitor4');
    expect(got).toBe('monitor4');
    for (const p of r.rects) {
      expect(p.x + p.w).toBeLessThanOrEqual(CRT_SCREEN_W);
      expect(p.y + p.h).toBeLessThanOrEqual(CRT_SCREEN_H);
    }
  });

  it('DISPLAYS lists the apps, then the flight displays, then the photos', () => {
    expect(DISPLAY_APPS).toEqual(['maps', 'chat', 'call', 'market', 'clock']);
    expect(DISPLAY_FLIGHT).toEqual(['fuel', 'trajectory', 'radar']);
    // Every choice is on the page somewhere (IMAGE as the photos, OFF on the apps' row).
    for (const m of SCREEN2_MODES) expect([...DISPLAY_APPS, ...DISPLAY_FLIGHT, 'image', 'off']).toContain(m);
  });

  it("each monitor's tab says where it is", () => {
    const places: DeskPlaces = {
      ...DEFAULT_PLACES,
      monitor2: { at: 'desk', x: -0.6, z: -0.15 },
      monitor3: { at: 'on', on: 'monitor2' },
      monitor4: { at: 'desk', x: 0.64, z: -0.15 },
    };
    expect(displayWhere(places, 'monitor2')).toBe('ON THE DESK, MONITOR 3 ON IT');
    expect(displayWhere(places, 'monitor3')).toBe('ON MONITOR 2');
    expect(displayWhere(places, 'monitor4')).toBe('ON THE DESK');
    expect(displayWhere(places, 'monitor5')).toBe('IN THE DRAWER');
  });
});
