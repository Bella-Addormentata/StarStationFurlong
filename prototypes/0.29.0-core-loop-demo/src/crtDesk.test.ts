import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { FURNITURE_DEFS } from './furniture';
import { CRT_DESK_APPS, CRT_DESK_SETTINGS, deskHome, deskPrograms, deskRail } from './crtDeskBuild';
import { SETTINGS_OPTIONS, lockPageText, paintSettingsOnTube, programLineText, programsPageText } from './crtSettingsApp';
import { CRT_SCREEN_H, CRT_SCREEN_W, LED_H, LED_W, crtClock, idleAppsLine, paintCrtLed, paintCrtScreen } from './crtDeskScreen';
import { bindDeskGearDoc, deskProgramKey, readProgramInstalled, resetDeskGearForTest, setDeskOwnerCheck, setProgramInstalled, subscribeDeskGear } from './deskGearDoc';
import { dockScale } from './phoneDock';
import { PIXEL_ICONS } from './pixelFont';

/** A canvas stand-in that records what is filled. */
function recorder() {
  const rects: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
  const images: number[][] = [];
  const surface = {
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) { rects.push({ x, y, w, h, fill: String(this.fillStyle) }); },
    drawImage(_i: CanvasImageSource, x: number, y: number, w: number, h: number) { images.push([x, y, w, h]); },
  };
  return { surface, rects, images };
}

describe('the retro computer desk', () => {
  it('is a 2 × 1 floor piece whose player stands clear of it', () => {
    const def = FURNITURE_DEFS['computer-desk'];
    expect(def.footprint).toEqual({ w: 2, d: 1 });
    expect(def.wallMount).toBeUndefined();
    expect(def.device?.kind).toBe('deskComputer');
    // The stand-point is past the footprint's front edge, facing the desk.
    expect(def.device!.front.z).toBeGreaterThan(def.footprint!.d / 2);
    expect(def.device!.faceAngle).toBe(Math.PI);
  });

  it('lists PHONE LINK, MAPS and CHAT ROOMS first, then VIDEO CHAT (calls work with or without the webcam), BUILD, GAMES, KNIT-CAD, SEW-CAD, TYPE and MARKET', () => {
    expect(CRT_DESK_APPS.map((a) => a.id)).toEqual(['phone', 'maps', 'rooms', 'video', 'build', 'games', 'knit', 'sew', 'type', 'market']);
    expect(CRT_DESK_APPS.filter((a) => a.installed).map((a) => a.id)).toEqual(['phone', 'maps', 'rooms', 'video', 'build', 'games', 'knit', 'sew', 'type', 'market']);
    expect(CRT_DESK_APPS.filter((a) => a.needs === 'webcam').map((a) => a.id)).toEqual([]);
    for (const a of CRT_DESK_APPS) expect(PIXEL_ICONS[a.icon]).toBeDefined();
  });

  it('opens SETTINGS from the bar, not the rail: the drawer lock, the displays, then the programs', () => {
    expect(CRT_DESK_SETTINGS.rail).toBe(false);
    expect(PIXEL_ICONS[CRT_DESK_SETTINGS.icon]).toBeDefined();
    expect(CRT_DESK_APPS.map((a) => a.id)).not.toContain('settings');
    expect(SETTINGS_OPTIONS.map((o) => o.id)).toEqual(['lock', 'displays', 'programs']);
    for (const o of SETTINGS_OPTIONS) expect(PIXEL_ICONS[o.icon]).toBeDefined();
    // On the tube: the rail leaves SETTINGS off, the window names it, and
    // its page stays inside the glass.
    const apps = [...CRT_DESK_APPS, CRT_DESK_SETTINGS];
    const withIt = recorder();
    paintCrtScreen(withIt.surface, { apps, app: 'settings', docked: false, clock: '09:05', blink: false, paintApp: paintSettingsOnTube }, {} as CanvasImageSource);
    const without = recorder();
    paintCrtScreen(without.surface, { apps: CRT_DESK_APPS, app: 'settings', docked: false, clock: '09:05', blink: false, paintApp: paintSettingsOnTube }, {} as CanvasImageSource);
    for (const r of withIt.rects) {
      expect(r.x + r.w).toBeLessThanOrEqual(CRT_SCREEN_W);
      expect(r.y + r.h).toBeLessThanOrEqual(CRT_SCREEN_H);
    }
    // The rail draws the same icons either way (only the window's title differs).
    const railRects = (rs: Array<{ x: number }>) => rs.filter((r) => r.x < 22).length;
    expect(railRects(withIt.rects)).toBe(railRects(without.rects));
  });

  it("the LOCK page says who may lock the drawer, and gives only the owner the button", () => {
    expect(lockPageText(false, true)).toEqual({ state: 'THE DRAWER IS UNLOCKED.', who: expect.stringMatching(/ANYONE/), button: '🔒 LOCK THE DRAWER' });
    expect(lockPageText(true, true).button).toBe('🔓 UNLOCK THE DRAWER');
    expect(lockPageText(true, true).who).toMatch(/ONLY YOU/);
    expect(lockPageText(false, false).button).toBeNull();
    expect(lockPageText(true, false)).toEqual({ state: 'THE DRAWER IS LOCKED.', who: expect.stringMatching(/ROOM'S OWNER/), button: null });
  });

  it('paints the idle screen inside the canvas, with the wallpaper once it is loaded', () => {
    const { surface, rects, images } = recorder();
    paintCrtScreen(surface, { apps: CRT_DESK_APPS, app: null, docked: false, clock: '14:32', blink: true }, {} as CanvasImageSource);
    expect(rects.length).toBeGreaterThan(50);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(CRT_SCREEN_W);
      expect(r.y + r.h).toBeLessThanOrEqual(CRT_SCREEN_H);
    }
    expect(images).toHaveLength(1);
  });

  it('paints the app in use, and never the wallpaper over it', () => {
    for (const app of CRT_DESK_APPS) {
      for (const docked of [false, true]) {
        const { surface, rects, images } = recorder();
        paintCrtScreen(surface, { apps: CRT_DESK_APPS, app: app.id, docked, clock: '09:05', blink: false }, {} as CanvasImageSource);
        expect(images).toHaveLength(0);
        for (const r of rects) {
          expect(r.x + r.w, app.id).toBeLessThanOrEqual(CRT_SCREEN_W);
          expect(r.y + r.h, app.id).toBeLessThanOrEqual(CRT_SCREEN_H);
        }
      }
    }
  });

  it('keeps the readout inside its panel', () => {
    const { surface, rects } = recorder();
    paintCrtLed(surface, true, '23:59');
    for (const r of rects) {
      expect(r.x + r.w).toBeLessThanOrEqual(LED_W);
      expect(r.y + r.h).toBeLessThanOrEqual(LED_H);
    }
  });

  it('keeps a 24-hour clock', () => {
    expect(crtClock(new Date(2026, 11, 19, 7, 4))).toBe('07:04');
    expect(crtClock(new Date(2026, 11, 19, 23, 59))).toBe('23:59');
  });

  it('scales the docked phone by whole numbers only', () => {
    expect(dockScale(200)).toBe(1);
    expect(dockScale(360)).toBe(2);
    expect(dockScale(700)).toBe(2);
    expect(dockScale(900)).toBe(3);
  });

  it("counts the Bank as off screen while another desk app hides the docked phone", () => {
    // main.ts cannot be imported (it starts the game): take the function out
    // and run it against stand-ins. Off screen is what wipes BACK UP's words.
    const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
    const file = ts.createSourceFile('main.ts', main, ts.ScriptTarget.Latest, true);
    const fn = file.statements.find((x) => ts.isFunctionDeclaration(x) && x.name?.text === 'treasuryViewOnScreen');
    expect(fn).toBeDefined();
    const js = ts.transpileModule(fn!.getText(file), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const phone = new Set<string>();
    const list = (set: Set<string>) => ({ classList: { contains: (c: string) => set.has(c) } });
    const realm = vm.createContext({ document: { getElementById: (id: string) => (id === 'spacephone-container' ? list(phone) : null) } });
    const onScreen = vm.runInContext(`${js}\ntreasuryViewOnScreen;`, realm) as (v: unknown) => boolean;
    const view = list(new Set(['active']));
    phone.add('active');
    phone.add('docked');
    expect(onScreen(view)).toBe(true);
    phone.add('dock-hidden');
    expect(onScreen(view)).toBe(false);
    phone.delete('dock-hidden');
    phone.delete('active');
    expect(onScreen(view)).toBe(false);
  });
});

describe("the programs on a desk's computer", () => {
  afterEach(() => resetDeskGearForTest());
  const ALL = CRT_DESK_APPS.map((a) => a.id);
  const ids = (apps: readonly { id: string }[]) => apps.map((a) => a.id);

  it('are all of them until the owner removes one, on that desk alone', () => {
    expect(deskPrograms('desk-1')).toEqual(ALL);
    bindDeskGearDoc(new Y.Doc());
    expect(deskPrograms('desk-1')).toEqual(ALL);
    let told = 0;
    subscribeDeskGear(() => { told++; });
    expect(setProgramInstalled('desk-1', 'maps', false)).toBeNull();
    expect(told).toBe(1);
    expect(deskPrograms('desk-1')).toEqual(ALL.filter((id) => id !== 'maps'));
    expect(deskPrograms('desk-2')).toEqual(ALL);
    // Back again, at its own place; what is so already is not written again.
    expect(setProgramInstalled('desk-1', 'maps', true)).toBeNull();
    expect(setProgramInstalled('desk-1', 'maps', true)).toBeNull();
    expect(told).toBe(2);
    expect(deskPrograms('desk-1')).toEqual(ALL);
  });

  it("are the room owner's to pick", () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    setDeskOwnerCheck(() => ({ ok: false, reason: 'NOT YOURS' }));
    expect(setProgramInstalled('desk-1', 'maps', false)).toMatch(/OWNER/);
    expect(doc.getMap('deskGear').size).toBe(0);
    expect(programsPageText(false, 9)).toEqual({ over: expect.stringMatching(/ONLY THE ROOM'S OWNER/), under: null });
    expect(programsPageText(true, 9).over).not.toMatch(/OWNER/);
  });

  it('removed at two computers at once are both gone, for everybody', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    bindDeskGearDoc(a);
    setProgramInstalled('desk-1', 'maps', false);
    bindDeskGearDoc(b);
    setProgramInstalled('desk-1', 'games', false);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    for (const doc of [a, b]) {
      bindDeskGearDoc(doc);
      expect(deskPrograms('desk-1')).toEqual(ALL.filter((id) => id !== 'maps' && id !== 'games'));
    }
  });

  it('a bad record removes nothing', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    const map = doc.getMap('deskGear');
    for (const bad of [null, 'no', { itemId: 'desk-2', app: 'maps', installed: false }, { itemId: 'desk-1', app: 'games', installed: false }, { itemId: 'desk-1', app: 'maps', installed: 0 }]) {
      map.set(deskProgramKey('desk-1', 'maps'), bad);
      expect(readProgramInstalled('desk-1', 'maps')).toBe(true);
    }
  });

  it('are what the side bar lists, with the one that is up, and the phone while it is docked', () => {
    expect(ids(deskRail(['knit', 'sew'], 'knit', false))).toEqual(['knit', 'sew']);
    // Removed while somebody is in it: listed until they leave it.
    expect(ids(deskRail(['knit', 'sew'], 'maps', false))).toEqual(['maps', 'knit', 'sew']);
    expect(ids(deskRail(['knit', 'sew'], 'settings', true))).toEqual(['phone', 'knit', 'sew']);
    expect(ids(deskRail([], 'settings', false))).toEqual([]);
  });

  it('say what the computer starts with: the first of them, or SETTINGS', () => {
    expect(deskHome(ALL)).toBe('phone');
    expect(deskHome(['knit', 'sew'])).toBe('knit');
    expect(deskHome([])).toBe('settings');
    expect(programsPageText(true, 0).under).toMatch(/STARTS WITH SETTINGS/);
    expect(programLineText({ id: 'phone', blurb: 'x' }, false)).toMatch(/dock/);
    expect(programLineText({ id: 'maps', blurb: 'x' }, true)).toBe('x');
  });

  it('are named on the idle screen, as many as fit', () => {
    expect(idleAppsLine(['KNIT', 'SEW'], 33)).toBe('APPS: KNIT · SEW');
    expect(idleAppsLine([], 33)).toBe('NO PROGRAMS ON IT');
    const all = idleAppsLine(CRT_DESK_APPS.map((a) => a.label), 33);
    expect(all).toMatch(/^APPS: PHONE · MAPS · .* \+\d$/);
    expect([...all].length).toBeLessThanOrEqual(33);
  });

  it('are painted inside the glass: a short side bar, an empty one, and the PROGRAMS page', () => {
    for (const app of [null, 'settings', 'knit']) {
      for (const programs of [[], ['knit', 'sew'], ALL]) {
        const { surface, rects } = recorder();
        const apps = [...deskRail(programs, app, false), CRT_DESK_SETTINGS];
        paintCrtScreen(surface, { apps, app, docked: false, clock: '09:05', blink: true, paintApp: paintSettingsOnTube }, null);
        expect(rects.length).toBeGreaterThan(50);
        for (const r of rects) {
          expect(r.x + r.w).toBeLessThanOrEqual(CRT_SCREEN_W);
          expect(r.y + r.h).toBeLessThanOrEqual(CRT_SCREEN_H);
        }
      }
    }
  });
});

describe("the desk's pixel mouse pointer", () => {
  it('has three shapes, each drawn only in outline, fill and clear, with its hotspot on the art', async () => {
    const { CRT_CURSORS } = await import('./crtCursor');
    for (const [kind, art] of Object.entries(CRT_CURSORS)) {
      const w = art.rows[0]!.length;
      for (const row of art.rows) {
        expect(row.length, kind).toBe(w);
        expect(row, kind).toMatch(/^[o#.]+$/);
      }
      expect(art.hotspot.x).toBeLessThan(w);
      expect(art.hotspot.y).toBeLessThan(art.rows.length);
      // Small enough for every browser's pointer at four device pixels a cell.
      expect((w + 2) * 4).toBeLessThanOrEqual(128);
      expect((art.rows.length + 2) * 4).toBeLessThanOrEqual(128);
    }
    // The arrow's tip and the hand's fingertip are where they click.
    expect(CRT_CURSORS.arrow.rows[0]![0]).toBe('o');
    expect(CRT_CURSORS.hand.rows[0]![CRT_CURSORS.hand.hotspot.x]).toBe('o');
  });

  it('paints inside its size: halo, then outline, then fill', async () => {
    const { CRT_CURSORS, crtCursorSize, paintCrtCursor } = await import('./crtCursor');
    const art = CRT_CURSORS.arrow;
    const size = crtCursorSize(art, 2);
    expect(size).toEqual({ w: 28, h: 38 });
    const { surface, rects } = recorder();
    paintCrtCursor(surface, art, 2);
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(size.w);
      expect(r.y + r.h).toBeLessThanOrEqual(size.h);
    }
    const fills = [...new Set(rects.map((r) => r.fill))];
    expect(fills).toEqual(['rgba(242,154,46,0.3)', '#120801', '#f29a2e']);
    // The tip's outline cell sits one halo cell in.
    expect(rects).toContainEqual({ x: 2, y: 2, w: 2, h: 2, fill: '#120801' });
  });

  it("follows the page's own pointer: hand, text bar or arrow", async () => {
    const { crtCursorKind } = await import('./crtCursor');
    expect(crtCursorKind('pointer', false)).toBe('hand');
    expect(crtCursorKind('text', false)).toBe('text');
    expect(crtCursorKind('auto', true)).toBe('text');
    expect(crtCursorKind('auto', false)).toBe('arrow');
    expect(crtCursorKind('default', true)).toBe('arrow');
    expect(crtCursorKind('not-allowed', false)).toBe('arrow');
  });
});

describe('the pointer parked at the screen edge', () => {
  it('stops just inside the nearest edge, and stays put when already inside', async () => {
    const { parkOnScreen } = await import('./crtCursor');
    const W = 800;
    const H = 600;
    // Inside: untouched.
    expect(parkOnScreen(400, 300, W, H, 26, 32, 1)).toEqual({ x: 400, y: 300 });
    // Off each side, level with the middle: on that edge.
    expect(parkOnScreen(-50, 300, W, H, 26, 32, 1)).toEqual({ x: 1, y: 300 });
    expect(parkOnScreen(900, 300, W, H, 26, 32, 1)).toEqual({ x: 799, y: 300 });
    expect(parkOnScreen(400, -10, W, H, 26, 32, 1)).toEqual({ x: 400, y: 1 });
    expect(parkOnScreen(400, 700, W, H, 26, 32, 1)).toEqual({ x: 400, y: 599 });
  });

  it('follows a rounded corner instead of sitting in the clipped-off square', async () => {
    const { parkOnScreen } = await import('./crtCursor');
    const W = 800;
    const H = 600;
    for (const [x, y, cx, cy] of [[-100, -100, 26, 32], [900, -100, 774, 32], [-100, 700, 26, 568], [900, 700, 774, 568]]) {
      const p = parkOnScreen(x!, y!, W, H, 26, 32, 1);
      // On the corner's arc, one in from the edge.
      expect(Math.hypot((p.x - cx!) / 25, (p.y - cy!) / 31)).toBeCloseTo(1, 6);
      // And on the side of the centre the mouse is.
      expect(Math.sign(p.x - cx!)).toBe(Math.sign(x! - cx!));
      expect(Math.sign(p.y - cy!)).toBe(Math.sign(y! - cy!));
    }
    // Straight out from a corner's straight part: just its edge.
    expect(parkOnScreen(10, -40, W, H, 26, 32, 1).y).toBeGreaterThan(1);
    // A square screen has square corners.
    expect(parkOnScreen(-100, -100, W, H, 0, 0, 1)).toEqual({ x: 1, y: 1 });
  });
});

describe('MAPS', () => {
  const W = 380;
  const H = 230;
  const station = (id: string, planetId: string, orbitSlot: number) => ({
    id, name: id.toUpperCase(), planetId, orbitSlot, welcomeRoomId: `room-${id}`,
  });

  it('puts the sun, both planets, the pockets, the belt and every station on the map, the stations round their planets', async () => {
    const { solarPlotBodies } = await import('./map');
    const { solarMapSpots } = await import('./crtMaps');
    const bodies = solarPlotBodies([station('home', 'planet-sovereign', 0), station('depot', 'planet-aris', 2)]);
    const spots = solarMapSpots(bodies, Date.UTC(2026, 11, 19), 'home');
    const byId = new Map(spots.map((s) => [s.id, s]));
    expect(byId.get('star-sol')).toMatchObject({ kind: 'star', x: 0, z: 0 });
    for (const id of ['planet-aris', 'planet-sovereign']) {
      const p = byId.get(id)!;
      expect(p.kind).toBe('planet');
      // On its ring round the sun.
      expect(Math.hypot(p.x, p.z)).toBeCloseTo(p.ring!.r, 6);
    }
    expect(byId.get('lagrange-l4')!.kind).toBe('lagrange');
    expect(byId.get('belt-ring')!.kind).toBe('belt');
    const home = byId.get('home')!;
    const sov = byId.get('planet-sovereign')!;
    expect(home).toMatchObject({ kind: 'station', parentId: 'planet-sovereign', here: true });
    expect(home.ring).toMatchObject({ x: sov.x, z: sov.z });
    expect(Math.hypot(home.x - sov.x, home.z - sov.z)).toBeCloseTo(home.ring!.r, 6);
    // The planet the player's station goes round is marked too; the other is not.
    expect(sov.here).toBe(true);
    expect(byId.get('planet-aris')!.here).toBe(false);
    expect(byId.get('depot')).toMatchObject({ parentId: 'planet-aris', here: false });
  });

  it('follows a moving station: round no planet on the way between planets, round the new one after', async () => {
    const { solarPlotBodies } = await import('./map');
    const { solarMapSpots } = await import('./crtMaps');
    const bodies = solarPlotBodies([station('home', 'planet-sovereign', 0)]);
    const moving = (place: { parentId?: string; angle: number; radius: number }) =>
      bodies.map((b) => (b.id === 'home' ? { ...b, placeAt: () => place } : b));
    const t = Date.UTC(2026, 11, 19);
    // On the way: in open space, so no ring, no planet, and neither planet is home.
    const away = new Map(solarMapSpots(moving({ angle: 1, radius: 140 }), t, 'home').map((s) => [s.id, s]));
    expect(away.get('home')!.parentId).toBeUndefined();
    expect(away.get('home')!.ring).toBeUndefined();
    expect(away.get('home')!.here).toBe(true);
    expect(away.get('planet-sovereign')!.here).toBe(false);
    expect(away.get('planet-aris')!.here).toBe(false);
    // Arrived at ARIS PRIME: it goes round ARIS PRIME now, not its old planet.
    const there = new Map(solarMapSpots(moving({ parentId: 'planet-aris', angle: 1, radius: 40 }), t, 'home').map((s) => [s.id, s]));
    expect(there.get('home')).toMatchObject({ parentId: 'planet-aris', ring: { r: 40 } });
    expect(there.get('planet-aris')!.here).toBe(true);
    expect(there.get('planet-sovereign')!.here).toBe(false);
  });

  it('prices a trip as the game does: a ship hop round one planet, a station move between planets', async () => {
    const { tripLines, tripQuote } = await import('./crtMapsFuel');
    const { planRecordHop } = await import('./stationDirectory');
    const { quoteMove, quoteTow } = await import('./stationMove');
    const home = station('home', 'planet-sovereign', 0);
    const high = station('high', 'planet-sovereign', 3);
    const depot = station('depot', 'planet-aris', 1);
    const stations = [home, high, depot];
    const now = Date.UTC(2026, 11, 19, 12);
    const end = (r: typeof home) => ({ kind: 'station' as const, id: r.id, name: r.name, record: r });
    const ctx = { stations, now, modulesOf: (s: typeof home) => (s.id === 'home' ? 3 : 0) };

    // Round one planet: the hop the departures board would price.
    const hop = tripQuote(end(home), end(high), ctx);
    const want = planRecordHop(home, high, now)!;
    expect(hop).toMatchObject({ kind: 'hop', fuel: want.fuelCost, departAt: want.departAt, arriveAt: want.arriveAt });
    if (hop.kind !== 'hop') throw new Error('not a hop');
    expect(hop.deltaVKmS).toBeGreaterThan(0);
    expect(tripLines(hop, now).tag).toBe(`${want.fuelCost} FUEL`);
    // A planet stands for its low orbit (slot 0), which HOME already flies.
    expect(tripQuote(end(high), { kind: 'planet', id: 'planet-sovereign', name: 'SOVEREIGN II' }, ctx).kind).toBe('hop');
    expect(tripQuote(end(home), { kind: 'planet', id: 'planet-sovereign', name: 'SOVEREIGN II' }, ctx).kind).toBe('none');

    // Between planets: HOME's helm price for its 3 modules, thrusters and tug.
    const move = tripQuote(end(home), end(depot), ctx);
    expect(move).toMatchObject({ kind: 'move', modules: 3, counted: true });
    if (move.kind !== 'move') throw new Error('not a move');
    expect(move.thrusters!.fuel).toBe(quoteMove(home, stations, 'planet-aris', 3, now)!.fuel);
    expect(move.tug!.fuel).toBe(quoteTow(home, stations, 'planet-aris', 3, now)!.fuel);
    expect(tripLines(move, now).lines[0]).toContain('OF 3 MODULES');
    // A station the atlas can't count is priced as one module, and says so.
    const one = tripQuote(end(depot), end(home), ctx);
    expect(one).toMatchObject({ kind: 'move', modules: 1, counted: false });

    // A planet with no free orbit takes no counted station: no price, as
    // the helm would refuse the move (an uncounted start still prices one).
    const { MAX_ORBIT_SLOTS } = await import('./stations');
    const full = [home, high, ...Array.from({ length: MAX_ORBIT_SLOTS }, (_, i) => station(`aris-${i}`, 'planet-aris', i))];
    const fullCtx = { ...ctx, stations: full };
    expect(tripQuote(end(home), { kind: 'planet', id: 'planet-aris', name: 'ARIS PRIME' }, fullCtx))
      .toEqual({ kind: 'none', why: 'NO FREE ORBIT AROUND ARIS PRIME FOR A STATION NOW.' });
    expect(tripQuote(end(high), { kind: 'planet', id: 'planet-aris', name: 'ARIS PRIME' }, fullCtx).kind).toBe('move');

    // The same place, and places no route reaches.
    expect(tripQuote(end(home), end(home), ctx).kind).toBe('same');
    expect(tripQuote(end(home), { kind: 'other', id: 'belt-ring', name: 'THE SILENT RING' }, ctx))
      .toEqual({ kind: 'none', why: 'NO ROUTES TO THE SILENT RING YET.' });
    // …unless the map says what there is to say of it.
    expect(tripQuote({ kind: 'other', id: 'belt-ring', name: 'THE SILENT RING', why: 'PICK IT AT A HELM.' }, end(home), ctx)).toEqual({ kind: 'none', why: 'PICK IT AT A HELM.' });
  });

  it('says a span by its two largest units', async () => {
    const { spanText } = await import('./crtMapsFuel');
    expect(spanText(54_000)).toBe('54s');
    expect(spanText(192_000)).toBe('3m 12s');
    expect(spanText((5 * 3600 + 7 * 60) * 1000)).toBe('5h 07m');
    expect(spanText((2 * 86_400 + 5 * 3600) * 1000)).toBe('2d 05h');
  });

  it('draws the plane isometrically: a circle twice as wide as tall, four quarter turns back where it started', async () => {
    const { isoProject } = await import('./crtMaps');
    const view = { rot: 0, zoom: 1, fx: 0, fz: 0 };
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < 360; i++) {
      const a = (i / 360) * Math.PI * 2;
      const p = isoProject(view, 200, 100, Math.cos(a) * 50, Math.sin(a) * 50);
      xs.push(p.sx);
      ys.push(p.sy);
    }
    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);
    expect(width / height).toBeCloseTo(2, 2);
    const p0 = isoProject(view, 200, 100, 30, -12, 5);
    const p4 = isoProject({ ...view, rot: 4 }, 200, 100, 30, -12, 5);
    expect(p4).toEqual(p0);
    // A quarter turn moves it; height lifts it straight up the picture.
    expect(isoProject({ ...view, rot: 1 }, 200, 100, 30, -12)).not.toEqual(isoProject(view, 200, 100, 30, -12));
    expect(isoProject(view, 200, 100, 30, -12, 7).sy).toBeCloseTo(isoProject(view, 200, 100, 30, -12).sy - 7, 9);
  });

  it('fits the whole system in the picture when zoomed out', async () => {
    const { SOLAR_EXTENT, fitZoom, isoProject } = await import('./crtMaps');
    const zoom = fitZoom(W, H, SOLAR_EXTENT);
    for (const [x, z] of [[SOLAR_EXTENT, 0], [-SOLAR_EXTENT, 0], [0, SOLAR_EXTENT], [0, -SOLAR_EXTENT], [212, 212], [-212, -212]]) {
      const p = isoProject({ rot: 0, zoom, fx: 0, fz: 0 }, W, H, x!, z!);
      expect(p.sx).toBeGreaterThanOrEqual(0);
      expect(p.sx).toBeLessThanOrEqual(W);
      expect(p.sy).toBeGreaterThanOrEqual(0);
      expect(p.sy).toBeLessThanOrEqual(H);
    }
  });

  it('paints the solar map only inside its rectangle, and a click finds what it drew', async () => {
    const { solarPlotBodies } = await import('./map');
    const { SOLAR_EXTENT, fitZoom, hitSpot, paintSolarMap, solarMapSpots } = await import('./crtMaps');
    const spots = solarMapSpots(solarPlotBodies([station('home', 'planet-sovereign', 0)]), Date.UTC(2026, 11, 19), 'home');
    const rect = { x: 10, y: 20, w: W, h: H };
    const { surface, rects } = recorder();
    const hits = paintSolarMap(surface, rect, spots, { rot: 1, zoom: fitZoom(W, H, SOLAR_EXTENT), fx: 0, fz: 0 }, { selected: 'planet-aris', t: 2 });
    expect(rects.length).toBeGreaterThan(500);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(rect.x);
      expect(r.y).toBeGreaterThanOrEqual(rect.y);
      expect(r.x + r.w).toBeLessThanOrEqual(rect.x + rect.w);
      expect(r.y + r.h).toBeLessThanOrEqual(rect.y + rect.h);
    }
    for (const id of ['star-sol', 'planet-aris', 'planet-sovereign', 'home', 'lagrange-l4', 'belt-ring']) {
      const hit = hits.find((h) => h.id === id);
      expect(hit, id).toBeDefined();
      expect(hitSpot(hits, hit!.x + 1, hit!.y)).toBe(id);
    }
    expect(hitSpot(hits, -500, -500)).toBeNull();
  });

  it('paints known space with SOL PRIME charted and the core, the same stars every time', async () => {
    const { GALAXY_EXTENT, fitZoom, galaxyStars, paintKnownSpace } = await import('./crtMaps');
    expect(galaxyStars()).toBe(galaxyStars());
    expect(galaxyStars().length).toBeGreaterThan(2000);
    const rect = { x: 0, y: 0, w: W, h: H };
    const { surface, rects } = recorder();
    const hits = paintKnownSpace(surface, rect, { rot: 0, zoom: fitZoom(W, H, GALAXY_EXTENT), fx: 0, fz: 0 }, {});
    expect(hits.map((h) => h.id)).toEqual(['sol-prime', 'galactic-core']);
    for (const r of rects) {
      expect(r.x + r.w).toBeLessThanOrEqual(W);
      expect(r.y + r.h).toBeLessThanOrEqual(H);
    }
  });

  it('shows on the tube in the room, inside the app window', () => {
    const { surface, rects } = recorder();
    const seen: Array<{ x: number; y: number; w: number; h: number }> = [];
    paintCrtScreen(surface, {
      apps: CRT_DESK_APPS, app: 'maps', docked: false, clock: '14:32', blink: true,
      paintApp: (_ctx, r) => { seen.push(r); },
    }, null);
    expect(seen).toHaveLength(1);
    const r = seen[0]!;
    expect(r.x).toBeGreaterThan(0);
    expect(r.y).toBeGreaterThan(0);
    expect(r.x + r.w).toBeLessThanOrEqual(CRT_SCREEN_W);
    expect(r.y + r.h).toBeLessThanOrEqual(CRT_SCREEN_H);
    for (const rr of rects) expect(rr.x + rr.w).toBeLessThanOrEqual(CRT_SCREEN_W);
  });
});
