import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  DEFAULT_PLACES,
  DESK_ITEMS,
  FIXED_ZONES,
  ITEM_SHAPE,
  SMALL_MONITOR_HEIGHT,
  SNAP_REACH,
  boxCorners,
  deskPress,
  itemYaw,
  parsePlace,
  placeFits,
  settlePlaces,
  spotFree,
  stackedOn,
  standsAt,
  webcamFacing,
  wrongStoreText,
  type DeskPlaces,
} from './deskItems';
import { SCREEN2_MODES, nextScreen2Mode, paintScreen2, registerScreen2Painter, resetScreen2ForTest, screen2Mode, setScreen2Mode, subscribeScreen2Mode } from './crtScreen2';
import { CRT_SCREEN_H, CRT_SCREEN_W } from './crtDeskScreen';
import {
  bindDeskGearDoc,
  deskGearKey,
  deskHasWebcam,
  readDeskPlaces,
  mayLockDrawers,
  mayUseDrawer,
  readDrawerLocked,
  resetDeskGearForTest,
  setDeskOwnerCheck,
  setDeskPlace,
  setDrawerLocked,
  subscribeDeskGear,
} from './deskGearDoc';
import { amberize, cameraErrorText } from './deskCamera';
import { AMBER } from './crtDeskScreen';

const places = (over: Partial<DeskPlaces> = {}): DeskPlaces => ({ ...DEFAULT_PLACES, ...over });

describe('desk items: where they can go', () => {
  it('a new desk has its set out, the webcam and the second monitor in the drawer', () => {
    expect(DEFAULT_PLACES.webcam).toEqual({ at: 'drawer' });
    expect(DEFAULT_PLACES.monitor2).toEqual({ at: 'drawer' });
    for (const item of ['monitor', 'keyboard', 'trackball', 'headphones'] as const) {
      const p = DEFAULT_PLACES[item];
      expect(p.at).toBe('desk');
      // Each default spot is itself a free one, the rest where they are.
      if (p.at === 'desk') expect(spotFree(item, p.x, p.z, DEFAULT_PLACES)).toBe(true);
    }
  });

  it('the left of the monitor takes the webcam; the monitor, keyboard and dock do not', () => {
    expect(spotFree('webcam', -0.4, -0.22, places())).toBe(true);
    expect(spotFree('webcam', 0.05, -0.15, places())).toBe(false); // monitor
    expect(spotFree('webcam', 0.0, 0.25, places())).toBe(false); // keyboard
    expect(spotFree('webcam', 0.46, 0.25, places())).toBe(false); // trackball
    expect(spotFree('webcam', -0.44, 0.12, places())).toBe(false); // phone dock
    expect(spotFree('webcam', 0.7, 0.29, places())).toBe(false); // switch panel, at the front right
    // Once the monitor is moved, its old spot is free.
    expect(spotFree('webcam', 0.05, -0.15, places({ monitor: { at: 'desk', x: -0.5, z: -0.15 } }))).toBe(true);
  });

  it('the monitors take their whole box, turned to the seat', () => {
    // Against the monitor's side.
    expect(spotFree('monitor2', 0.5, -0.2, places())).toBe(false);
    // Both back corners take a small monitor, as in Dorkmo's picture: the
    // switch panel and the headphones are at the front.
    expect(spotFree('monitor2', -0.6, -0.15, places())).toBe(true);
    expect(spotFree('monitor3', 0.64, -0.15, places())).toBe(true);
    // Not while the headphones lie there.
    expect(spotFree('monitor2', -0.6, -0.15, places({ headphones: { at: 'desk', x: -0.62, z: -0.1 } }))).toBe(false);
    // Two monitors side by side: the first moved right to make room.
    expect(spotFree('monitor', 0.2, -0.15, places({ trackball: { at: 'drawer' } }))).toBe(true);
    const two = places({ headphones: { at: 'drawer' }, monitor: { at: 'desk', x: 0.2, z: -0.15 } });
    expect(spotFree('monitor2', -0.45, -0.15, two)).toBe(true);
    expect(spotFree('monitor2', -0.15, -0.2, two)).toBe(false);
    // A monitor turned toward the seat reaches further than its square box.
    const yaw = itemYaw('monitor2', -0.6, -0.15);
    expect(yaw).toBeGreaterThan(0.15);
    expect(yaw).toBeCloseTo(webcamFacing(-0.6, -0.15) / 2);
    const box = ITEM_SHAPE.monitor2 as { hw: number; hd: number };
    const xs = boxCorners(-0.6, -0.15, box.hw, box.hd, yaw).map(([x]) => x);
    expect(Math.min(...xs)).toBeLessThan(-0.6 - box.hw);
    // Off the back edge.
    expect(spotFree('monitor', 0.05, -0.3, places())).toBe(false);
  });

  it('the keyboard and trackball move anywhere free, square to the desk', () => {
    expect(itemYaw('keyboard', 0.5, 0.2)).toBe(0);
    expect(itemYaw('trackball', -0.5, 0.2)).toBe(0);
    expect(spotFree('trackball', -0.2, 0.25, places())).toBe(false); // on the keyboard
    expect(spotFree('trackball', -0.2, 0.25, places({ keyboard: { at: 'desk', x: 0.4, z: 0.3 }, trackball: { at: 'drawer' } }))).toBe(true);
    expect(spotFree('keyboard', 0.4, 0.3, places())).toBe(false); // on the trackball
  });

  it('every shape is sized', () => {
    for (const item of DESK_ITEMS) {
      const s = ITEM_SHAPE[item];
      if ('r' in s) expect(s.r).toBeGreaterThan(0);
      else expect(s.hw * s.hd).toBeGreaterThan(0);
    }
  });

  it('nothing hangs off the desk or stands on another item', () => {
    expect(spotFree('webcam', -0.88, 0, places())).toBe(false);
    expect(spotFree('webcam', -0.6, 0.41, places())).toBe(false);
    // Over the headphones' default spot, at the front left.
    expect(spotFree('webcam', -0.72, 0.27, places())).toBe(false);
    // Free once the headphones are put away.
    expect(spotFree('webcam', -0.72, 0.27, places({ headphones: { at: 'drawer' } }))).toBe(true);
    expect(spotFree('webcam', Number.NaN, 0, places())).toBe(false);
  });

  it('the fixed zones lie on the desktop', () => {
    for (const z of FIXED_ZONES) {
      expect(z.x0).toBeLessThan(z.x1);
      expect(z.z0).toBeLessThan(z.z1);
      expect(Math.abs(z.x0)).toBeLessThanOrEqual(0.9);
      expect(Math.abs(z.z1)).toBeLessThanOrEqual(0.42);
    }
  });

  it('the webcam faces the front of the desk', () => {
    const a = webcamFacing(-0.4, -0.22);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(Math.PI / 4);
    expect(webcamFacing(-0.03, 0)).toBeCloseTo(0);
  });

  it('a place from a peer is checked', () => {
    expect(parsePlace({ at: 'drawer', x: 4 })).toEqual({ at: 'drawer' });
    // The second monitor used to wait under the desk: that reads as the drawer now.
    expect(parsePlace({ at: 'under' })).toEqual({ at: 'drawer' });
    expect(parsePlace({ at: 'desk', x: -0.4, z: -0.2 })).toEqual({ at: 'desk', x: -0.4, z: -0.2 });
    expect(parsePlace({ at: 'desk', x: 3, z: 0 })).toBeNull();
    expect(parsePlace({ at: 'desk', x: '0', z: 0 })).toBeNull();
    expect(parsePlace({ at: 'floor' })).toBeNull();
    expect(parsePlace(null)).toBeNull();
  });
});

describe('desk items: what a click does', () => {
  it('an empty hand picks an item up, wherever it is', () => {
    expect(deskPress(null, { what: 'item', item: 'webcam' }, places())).toEqual({ act: 'take', item: 'webcam' });
    expect(deskPress(null, { what: 'desk', x: 0, z: 0 }, places())).toEqual({ act: 'hint' });
    expect(deskPress(null, null, places())).toEqual({ act: 'none' });
    // The drawer's front while it is shut: nothing to pick up there.
    expect(deskPress(null, { what: 'shut' }, places())).toEqual({ act: 'none' });
    expect(deskPress('webcam', { what: 'shut' }, places())).toEqual({ act: 'hint' });
  });

  it('a full hand puts down on a free spot, away in the drawer, or says why not', () => {
    expect(deskPress('webcam', { what: 'desk', x: -0.4, z: -0.22 }, places())).toEqual({ act: 'put-down', item: 'webcam', x: -0.4, z: -0.22 });
    expect(deskPress('webcam', { what: 'desk', x: 0.05, z: -0.1 }, places())).toEqual({ act: 'no-room' });
    expect(deskPress('headphones', { what: 'drawer' }, places())).toEqual({ act: 'put-away', item: 'headphones', to: 'drawer' });
    expect(deskPress('trackball', { what: 'drawer' }, places())).toEqual({ act: 'put-away', item: 'trackball', to: 'drawer' });
    expect(deskPress('webcam', { what: 'item', item: 'headphones' }, places())).toEqual({ act: 'hint' });
    // Something lying in the drawer is the drawer.
    expect(deskPress('headphones', { what: 'item', item: 'monitor2' }, places())).toEqual({ act: 'put-away', item: 'headphones', to: 'drawer' });
    expect(deskPress('keyboard', { what: 'item', item: 'webcam' }, places())).toEqual({ act: 'wrong-store', item: 'keyboard', to: 'drawer' });
    expect(deskPress('webcam', { what: 'other' }, places())).toEqual({ act: 'hint' });
  });

  it('the second monitor goes in the drawer, the monitor and keyboard stay on the desk', () => {
    expect(deskPress('monitor2', { what: 'drawer' }, places())).toEqual({ act: 'put-away', item: 'monitor2', to: 'drawer' });
    expect(deskPress('monitor', { what: 'drawer' }, places())).toEqual({ act: 'wrong-store', item: 'monitor', to: 'drawer' });
    expect(deskPress('keyboard', { what: 'drawer' }, places())).toEqual({ act: 'wrong-store', item: 'keyboard', to: 'drawer' });
    expect(wrongStoreText('monitor')).toMatch(/NEEDS ITS MONITOR ON THE DESK/);
    expect(wrongStoreText('keyboard')).toMatch(/NEEDS ITS KEYBOARD/);
    expect(wrongStoreText('webcam')).toMatch(/IN THE DRAWER/);
    expect(placeFits('monitor', { at: 'drawer' })).toBe(false);
    expect(placeFits('monitor2', { at: 'drawer' })).toBe(true);
    expect(placeFits('keyboard', { at: 'desk', x: 0, z: 0 })).toBe(true);
  });

  it('the item in hand does not block its own old spot', () => {
    const hp = DEFAULT_PLACES.headphones as { x: number; z: number };
    expect(deskPress('headphones', { what: 'desk', x: hp.x, z: hp.z }, places()).act).toBe('put-down');
  });
});

describe('small monitors stack two high', () => {
  const left = { at: 'desk' as const, x: -0.6, z: -0.15 };
  const right = { at: 'desk' as const, x: 0.64, z: -0.15 };

  it('one goes on top of another standing on the desk', () => {
    const p = places({ monitor2: left });
    expect(deskPress('monitor3', { what: 'item', item: 'monitor2' }, p)).toEqual({ act: 'stack', item: 'monitor3', on: 'monitor2' });
    // Only small monitors stack, and only on small monitors.
    expect(deskPress('webcam', { what: 'item', item: 'monitor2' }, p)).toEqual({ act: 'hint' });
    expect(deskPress('monitor3', { what: 'item', item: 'monitor' }, p)).toEqual({ act: 'hint' });
    expect(placeFits('monitor3', { at: 'on', on: 'monitor2' })).toBe(true);
    expect(placeFits('monitor3', { at: 'on', on: 'monitor3' })).toBe(false);
    expect(placeFits('webcam', { at: 'on', on: 'monitor2' })).toBe(false);
  });

  it('two high is as high as they go', () => {
    const p = places({ monitor2: left, monitor3: { at: 'on', on: 'monitor2' } });
    // Onto the top one, or onto the one that already carries it.
    expect(deskPress('monitor4', { what: 'item', item: 'monitor3' }, p)).toEqual({ act: 'too-high', item: 'monitor3' });
    expect(deskPress('monitor4', { what: 'item', item: 'monitor2' }, p)).toEqual({ act: 'too-high', item: 'monitor2' });
    // The one taken off it goes back on.
    expect(deskPress('monitor3', { what: 'item', item: 'monitor2' }, p)).toEqual({ act: 'stack', item: 'monitor3', on: 'monitor2' });
  });

  it('the top one comes off first', () => {
    const p = places({ monitor2: left, monitor3: { at: 'on', on: 'monitor2' } });
    expect(deskPress(null, { what: 'item', item: 'monitor2' }, p)).toEqual({ act: 'top-first', item: 'monitor2', top: 'monitor3' });
    expect(deskPress(null, { what: 'item', item: 'monitor3' }, p)).toEqual({ act: 'take', item: 'monitor3' });
  });

  it('a stacked one stands where its base does, one monitor higher, and takes no desk of its own', () => {
    const p = places({ monitor2: left, monitor3: { at: 'on', on: 'monitor2' } });
    expect(stackedOn(p, 'monitor2')).toBe('monitor3');
    expect(stackedOn(p, 'monitor3')).toBeNull();
    expect(standsAt(p, 'monitor2')).toEqual({ x: left.x, z: left.z, level: 0 });
    expect(standsAt(p, 'monitor3')).toEqual({ x: left.x, z: left.z, level: 1 });
    expect(standsAt(p, 'monitor4')).toBeNull();
    expect(SMALL_MONITOR_HEIGHT).toBeGreaterThan(0.2);
    // The right corner is still free for the other stack.
    expect(spotFree('monitor4', right.x, right.z, p)).toBe(true);
    expect(spotFree('monitor4', left.x, left.z, p)).toBe(false);
  });

  it('a place on another monitor from a peer is checked', () => {
    expect(parsePlace({ at: 'on', on: 'monitor2' })).toEqual({ at: 'on', on: 'monitor2' });
    expect(parsePlace({ at: 'on', on: 'monitor' })).toBeNull();
    expect(parsePlace({ at: 'on', on: 'shelf' })).toBeNull();
    expect(parsePlace({ at: 'on' })).toBeNull();
  });

  it('settles the stacks the same way for every reader', () => {
    // Its base in the drawer: it comes down onto the desk.
    const away = settlePlaces(places({ monitor3: { at: 'on', on: 'monitor2' } }));
    expect(away.monitor3.at).toBe('desk');
    if (away.monitor3.at === 'desk') expect(spotFree('monitor3', away.monitor3.x, away.monitor3.z, away)).toBe(true);
    // Two put on one base at once: the first keeps it, the other comes down beside it.
    const two = places({ monitor2: left, monitor3: { at: 'on', on: 'monitor2' }, monitor4: { at: 'on', on: 'monitor2' } });
    const out = settlePlaces(two, { monitor3: 5, monitor4: 2 });
    expect(out.monitor4).toEqual({ at: 'on', on: 'monitor2' });
    expect(out.monitor3.at).toBe('desk');
    expect(settlePlaces(two, { monitor3: 5, monitor4: 2 })).toEqual(out);
    // Three high: the top one comes down.
    const three = settlePlaces(places({ monitor2: left, monitor3: { at: 'on', on: 'monitor2' }, monitor4: { at: 'on', on: 'monitor3' } }));
    expect(three.monitor3).toEqual({ at: 'on', on: 'monitor2' });
    expect(three.monitor4.at).not.toBe('on');
    // ... beside its stack, where one knocked off the stack's base comes
    // down too, not from the middle of the desk.
    const roomy = { monitor: { at: 'desk' as const, x: -0.45, z: -0.14 }, trackball: { at: 'drawer' as const }, monitor2: right, monitor3: { at: 'on' as const, on: 'monitor2' as const } };
    const high = settlePlaces(places({ ...roomy, monitor4: { at: 'on', on: 'monitor3' } }));
    const beside = settlePlaces(places({ ...roomy, monitor4: { at: 'on', on: 'monitor2' } }), { monitor3: 1, monitor4: 2 });
    expect(high.monitor4).toEqual(beside.monitor4);
    expect(high.monitor4.at).toBe('desk');
    if (high.monitor4.at === 'desk') expect(high.monitor4.x).toBeGreaterThan(0.15);
    // Each on the other: the one put there first comes down, and the later
    // one stays on it.
    const ring = { monitor2: { at: 'on' as const, on: 'monitor3' as const }, monitor3: { at: 'on' as const, on: 'monitor2' as const } };
    const loop = settlePlaces(places(ring), { monitor2: 9, monitor3: 2 });
    expect(loop.monitor3.at).toBe('desk');
    expect(loop.monitor2).toEqual({ at: 'on', on: 'monitor3' });
    const other = settlePlaces(places(ring), { monitor2: 2, monitor3: 9 });
    expect(other.monitor2.at).toBe('desk');
    expect(other.monitor3).toEqual({ at: 'on', on: 'monitor2' });
    // One on a member of the ring is decided after it, as on any base.
    const ringed = settlePlaces(places({ ...ring, monitor4: { at: 'on', on: 'monitor2' } }), { monitor2: 2, monitor3: 5, monitor4: 9 });
    expect(ringed.monitor2.at).toBe('desk');
    expect(ringed.monitor3).toEqual({ at: 'on', on: 'monitor2' });
    expect(ringed.monitor4.at).toBe('desk');
    // A full stack each side stays as it is.
    const full = places({ monitor2: left, monitor3: { at: 'on', on: 'monitor2' }, monitor4: right, monitor5: { at: 'on', on: 'monitor4' } });
    expect(settlePlaces(full)).toEqual(full);
  });

  it('one put on a monitor that came down off a stack stays on it', () => {
    // Two put on one base at once: monitor4 came down beside it ...
    const race = { monitor2: left, monitor3: { at: 'on' as const, on: 'monitor2' as const }, monitor4: { at: 'on' as const, on: 'monitor2' as const } };
    const seen = settlePlaces(places(race), { monitor3: 2, monitor4: 5 });
    expect(seen.monitor4.at).toBe('desk');
    // ... where a player sees it free to stack on, and does.
    expect(deskPress('monitor5', { what: 'item', item: 'monitor4' }, seen)).toEqual({ act: 'stack', item: 'monitor5', on: 'monitor4' });
    const after = settlePlaces(places({ ...race, monitor5: { at: 'on', on: 'monitor4' } }), { monitor3: 2, monitor4: 5, monitor5: 9 });
    expect(after.monitor5).toEqual({ at: 'on', on: 'monitor4' });
    expect(after.monitor4).toEqual(seen.monitor4);
    expect(after.monitor3).toEqual({ at: 'on', on: 'monitor2' });
    // Whatever order the items come in, every reader settles it the same.
    expect(settlePlaces(places({ monitor5: { at: 'on', on: 'monitor4' }, ...race }), { monitor3: 2, monitor4: 5, monitor5: 9 })).toEqual(after);
  });

  it('a put-down on a taken spot slides to the nearest free one, if it is near', () => {
    // A little into the monitor's side: slides out beside it.
    const near = deskPress('monitor2', { what: 'desk', x: -0.56, z: -0.15 }, places());
    expect(near.act).toBe('put-down');
    if (near.act === 'put-down') {
      expect(spotFree('monitor2', near.x, near.z, places())).toBe(true);
      expect(Math.hypot(near.x + 0.56, near.z + 0.15)).toBeLessThanOrEqual(SNAP_REACH + 1e-9);
    }
    // A free spot stays where it was clicked.
    expect(deskPress('monitor2', { what: 'desk', x: -0.613, z: -0.151 }, places())).toEqual({ act: 'put-down', item: 'monitor2', x: -0.613, z: -0.151 });
    // Far into the monitor: no room.
    expect(deskPress('monitor2', { what: 'desk', x: 0.05, z: -0.15 }, places())).toEqual({ act: 'no-room' });
  });

  it('a move that would not stay is refused, and a monitor that came down is put down where it stands', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    expect(setDeskPlace('desk-1', 'monitor2', left)).toBeNull();
    expect(setDeskPlace('desk-1', 'monitor3', { at: 'on', on: 'monitor2' })).toBeNull();
    // Three high would not stay: refused, nothing written.
    expect(setDeskPlace('desk-1', 'monitor4', { at: 'on', on: 'monitor3' })).toMatch(/WON'T STAY/);
    expect(readDeskPlaces('desk-1').monitor4).toEqual({ at: 'drawer' });
    // A peer put it there at the same moment: it comes down beside the stack ...
    doc.getMap('deskGear').set(deskGearKey('desk-1', 'monitor4'), { itemId: 'desk-1', item: 'monitor4', place: { at: 'on', on: 'monitor3' }, t: 1 });
    const shown = readDeskPlaces('desk-1').monitor4;
    expect(shown.at).toBe('desk');
    // ... where a player takes monitor3 off and puts it on top of it: monitor4
    // is put down where it stands, and monitor3 stays on it.
    expect(setDeskPlace('desk-1', 'monitor3', { at: 'on', on: 'monitor4' })).toBeNull();
    const after = readDeskPlaces('desk-1');
    expect(after.monitor3).toEqual({ at: 'on', on: 'monitor4' });
    expect(after.monitor4).toEqual(parsePlace(shown));
    expect(after.monitor2).toEqual(left);
    // monitor4 now carries monitor3: it can't be moved (or put away) until
    // monitor3 is off, even by a player who had picked it up before.
    expect(setDeskPlace('desk-1', 'monitor4', { at: 'drawer' })).toMatch(/OFF THE TOP FIRST/);
    expect(readDeskPlaces('desk-1').monitor3).toEqual({ at: 'on', on: 'monitor4' });
    resetDeskGearForTest();
  });

  it('a monitor that lost its spot to an earlier one is put down where it shows when one is stacked on it', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    // Two players put monitor2 and monitor3 on the same spot at once: the
    // earlier keeps it, the later shows beside it.
    const map = doc.getMap('deskGear');
    map.set(deskGearKey('desk-1', 'monitor2'), { itemId: 'desk-1', item: 'monitor2', place: left, t: 1 });
    map.set(deskGearKey('desk-1', 'monitor3'), { itemId: 'desk-1', item: 'monitor3', place: left, t: 2 });
    const shown = readDeskPlaces('desk-1').monitor3;
    expect(shown).not.toEqual(left);
    expect(setDeskPlace('desk-1', 'monitor4', { at: 'on', on: 'monitor3' })).toBeNull();
    // Moving monitor2 away leaves the spot monitor3 was put on: it stays
    // where it was stacked on, carrying monitor4.
    expect(setDeskPlace('desk-1', 'monitor2', { at: 'drawer' })).toBeNull();
    const after = readDeskPlaces('desk-1');
    expect(after.monitor3).toEqual(parsePlace(shown));
    expect(after.monitor4).toEqual({ at: 'on', on: 'monitor3' });
    resetDeskGearForTest();
  });

  it('in the room doc too', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    expect(setDeskPlace('desk-1', 'monitor2', left)).toBeNull();
    expect(setDeskPlace('desk-1', 'monitor3', { at: 'on', on: 'monitor2' })).toBeNull();
    expect(readDeskPlaces('desk-1').monitor3).toEqual({ at: 'on', on: 'monitor2' });
    expect(setDeskPlace('desk-1', 'monitor3', { at: 'on', on: 'monitor3' })).toMatch(/DOESN'T GO/);
    // Its base can't be put away under it ...
    expect(setDeskPlace('desk-1', 'monitor2', { at: 'drawer' })).toMatch(/TAKE MONITOR 3 OFF THE TOP FIRST/);
    // ... but put away by a peer at the same moment, it comes down onto the desk.
    doc.getMap('deskGear').set(deskGearKey('desk-1', 'monitor2'), { itemId: 'desk-1', item: 'monitor2', place: { at: 'drawer' }, t: Date.now() + 1 });
    expect(readDeskPlaces('desk-1').monitor3.at).toBe('desk');
    resetDeskGearForTest();
  });
});

describe('desk items in the room doc', () => {
  afterEach(() => resetDeskGearForTest());

  it('unbound or unknown desks read the defaults', () => {
    expect(readDeskPlaces('desk-1')).toEqual(DEFAULT_PLACES);
    expect(deskHasWebcam('desk-1')).toBe(false);
    bindDeskGearDoc(new Y.Doc());
    expect(readDeskPlaces('desk-1')).toEqual(DEFAULT_PLACES);
  });

  it('offline from the start, the desk keeps its items in a document of its own', () => {
    let calls = 0;
    const off = subscribeDeskGear(() => calls++);
    expect(setDeskPlace('desk-1', 'webcam', { at: 'desk', x: -0.4, z: -0.22 })).toBeNull();
    expect(deskHasWebcam('desk-1')).toBe(true);
    expect(calls).toBeGreaterThan(0);
    // Joining a room binds the room's document: its own places, not the visit's.
    bindDeskGearDoc(new Y.Doc());
    expect(deskHasWebcam('desk-1')).toBe(false);
    off();
  });

  it('moving an item is shared and tells the listeners', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    let calls = 0;
    const off = subscribeDeskGear(() => calls++);
    expect(setDeskPlace('desk-1', 'webcam', { at: 'desk', x: -0.4, z: -0.22 })).toBeNull();
    expect(calls).toBe(1);
    expect(deskHasWebcam('desk-1')).toBe(true);
    expect(deskHasWebcam('desk-2')).toBe(false);
    expect(readDeskPlaces('desk-1').headphones).toEqual(DEFAULT_PLACES.headphones);
    // A second copy of the room sees it.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    resetDeskGearForTest();
    bindDeskGearDoc(other);
    expect(readDeskPlaces('desk-1').webcam).toEqual({ at: 'desk', x: -0.4, z: -0.22 });
    off();
  });

  it('two items move at once without undoing each other', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    bindDeskGearDoc(a);
    setDeskPlace('desk-1', 'webcam', { at: 'desk', x: -0.4, z: -0.22 });
    resetDeskGearForTest();
    bindDeskGearDoc(b);
    setDeskPlace('desk-1', 'headphones', { at: 'drawer' });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(readDeskPlaces('desk-1')).toEqual({ ...DEFAULT_PLACES, webcam: { at: 'desk', x: -0.4, z: -0.22 }, headphones: { at: 'drawer' } });
  });

  it('two items put on one free spot at once settle the same way for everyone', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const spot = { at: 'desk' as const, x: -0.4, z: -0.22 };
    bindDeskGearDoc(a);
    expect(setDeskPlace('desk-1', 'webcam', spot)).toBeNull();
    resetDeskGearForTest();
    bindDeskGearDoc(b);
    expect(setDeskPlace('desk-1', 'trackball', spot)).toBeNull();
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const fromB = readDeskPlaces('desk-1');
    resetDeskGearForTest();
    bindDeskGearDoc(a);
    const fromA = readDeskPlaces('desk-1');
    expect(fromA).toEqual(fromB);
    // One keeps the spot, the other stays on the desk next to it.
    const onSpot = (['webcam', 'trackball'] as const).filter((k) => JSON.stringify(fromA[k]) === JSON.stringify(spot));
    expect(onSpot).toHaveLength(1);
    const moved = fromA[onSpot[0] === 'webcam' ? 'trackball' : 'webcam'];
    expect(moved.at).toBe('desk');
  });

  it('settles a crowded spot by who came first, and the monitor before the rest', () => {
    const spot = { at: 'desk' as const, x: -0.4, z: -0.22 };
    const crowd = places({ webcam: spot, trackball: spot });
    expect(settlePlaces(crowd, { webcam: 2, trackball: 1 }).trackball).toEqual(spot);
    expect(settlePlaces(crowd, { webcam: 1, trackball: 2 }).webcam).toEqual(spot);
    // The monitor never leaves the desk: it keeps a spot it shares, put there later or not.
    const mon = { at: 'desk' as const, x: 0.2, z: -0.15 };
    const kept = settlePlaces(places({ monitor: mon, monitor2: mon }), { monitor: 9, monitor2: 1 });
    expect(kept.monitor).toEqual(mon);
    expect(kept.monitor2).not.toEqual(mon);
    // The monitor and the keyboard on one spot where the loser's own is taken
    // too: both go back where a new desk keeps them, the rest around them.
    const clash = { at: 'desk' as const, x: 0.01, z: 0.19 };
    const both = settlePlaces(places({ monitor: clash, keyboard: clash }), { monitor: 1, keyboard: 2 });
    expect([both.monitor, both.keyboard]).toEqual([DEFAULT_PLACES.monitor, DEFAULT_PLACES.keyboard]);
    // The trackball, put on the keyboard's own spot meanwhile, gives way.
    const onKeys = settlePlaces(places({ monitor: clash, keyboard: clash, trackball: DEFAULT_PLACES.keyboard }), { monitor: 1, keyboard: 2, trackball: 3 });
    expect([onKeys.monitor, onKeys.keyboard]).toEqual([DEFAULT_PLACES.monitor, DEFAULT_PLACES.keyboard]);
    expect(onKeys.trackball).not.toEqual(DEFAULT_PLACES.keyboard);
    const tb = onKeys.trackball;
    if (tb.at === 'desk') expect(spotFree('trackball', tb.x, tb.z, onKeys)).toBe(true);
    // Nothing to settle: as it was.
    expect(settlePlaces(DEFAULT_PLACES)).toEqual(DEFAULT_PLACES);
  });

  it('an item that loses a spot goes to the nearest free spot on the desk, the drawer only when the desk is full', () => {
    const spot = { at: 'desk' as const, x: -0.4, z: -0.22 };
    const crowd = places({ webcam: spot, trackball: spot });
    const out = settlePlaces(crowd, { webcam: 2, trackball: 1 });
    expect(out.trackball).toEqual(spot);
    const w = out.webcam;
    expect(w.at).toBe('desk');
    if (w.at === 'desk') {
      // Free where it went, and near where it was put.
      expect(spotFree('webcam', w.x, w.z, out)).toBe(true);
      expect(Math.hypot(w.x - spot.x, w.z - spot.z)).toBeLessThan(0.3);
    }
    // The same for every reader.
    expect(settlePlaces(crowd, { webcam: 2, trackball: 1 })).toEqual(out);
    // No room left for the second monitor beside the monitor (a small
    // monitor in each back corner): the drawer.
    const full = places({ monitor2: DEFAULT_PLACES.monitor, monitor3: { at: 'desk', x: -0.6, z: -0.15 }, monitor4: { at: 'desk', x: 0.64, z: -0.15 } });
    expect(settlePlaces(full, { monitor: 9, monitor2: 1 }).monitor2).toEqual({ at: 'drawer' });
  });

  it('a bad record is ignored', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    doc.getMap('deskGear').set(deskGearKey('desk-1', 'webcam'), { itemId: 'desk-2', item: 'webcam', place: { at: 'desk', x: 0, z: 0.4 } });
    expect(deskHasWebcam('desk-1')).toBe(false);
    doc.getMap('deskGear').set(deskGearKey('desk-1', 'webcam'), { itemId: 'desk-1', item: 'webcam', place: { at: 'desk', x: 9, z: 0 } });
    expect(deskHasWebcam('desk-1')).toBe(false);
    // A monitor in the drawer is not a place this game would write.
    doc.getMap('deskGear').set(deskGearKey('desk-1', 'monitor'), { itemId: 'desk-1', item: 'monitor', place: { at: 'drawer' } });
    expect(readDeskPlaces('desk-1').monitor).toEqual(DEFAULT_PLACES.monitor);
    expect(setDeskPlace('desk-1', 'keyboard', { at: 'drawer' })).toMatch(/DOESN'T GO/);
    // A second monitor stored under the desk before it moved to the drawer.
    doc.getMap('deskGear').set(deskGearKey('desk-1', 'monitor2'), { itemId: 'desk-1', item: 'monitor2', place: { at: 'under' } });
    expect(readDeskPlaces('desk-1').monitor2).toEqual({ at: 'drawer' });
  });
});

describe('the desk is for anyone, the drawer lock for the room\'s owner', () => {
  afterEach(() => resetDeskGearForTest());
  const notOwner = () => setDeskOwnerCheck(() => ({ ok: false, reason: 'NOT YOURS' }));
  const owner = () => setDeskOwnerCheck(() => ({ ok: true }));

  it('anyone moves the items on the desk and uses the drawer, which starts unlocked', () => {
    bindDeskGearDoc(new Y.Doc());
    notOwner();
    expect(readDrawerLocked('desk-1')).toBe(false);
    expect(mayUseDrawer('desk-1')).toBe(true);
    expect(setDeskPlace('desk-1', 'monitor', { at: 'desk', x: -0.5, z: -0.15 })).toBeNull();
    expect(setDeskPlace('desk-1', 'webcam', { at: 'desk', x: 0.05, z: -0.15 })).toBeNull();
    expect(setDeskPlace('desk-1', 'monitor2', { at: 'desk', x: 0.5, z: -0.2 })).toBeNull();
    expect(setDeskPlace('desk-1', 'headphones', { at: 'drawer' })).toBeNull();
    const p = readDeskPlaces('desk-1');
    expect([p.monitor.at, p.webcam.at, p.monitor2.at, p.headphones.at]).toEqual(['desk', 'desk', 'desk', 'drawer']);
  });

  it('only the owner locks and unlocks', () => {
    bindDeskGearDoc(new Y.Doc());
    notOwner();
    expect(mayLockDrawers().ok).toBe(false);
    expect(setDrawerLocked('desk-1', true)).toMatch(/OWNER/);
    expect(readDrawerLocked('desk-1')).toBe(false);
    owner();
    expect(setDrawerLocked('desk-1', true)).toBeNull();
    expect(readDrawerLocked('desk-1')).toBe(true);
    expect(readDrawerLocked('desk-2')).toBe(false);
    notOwner();
    expect(setDrawerLocked('desk-1', false)).toMatch(/OWNER/);
    expect(readDrawerLocked('desk-1')).toBe(true);
    owner();
    expect(setDrawerLocked('desk-1', false)).toBeNull();
    expect(readDrawerLocked('desk-1')).toBe(false);
  });

  it('a locked drawer keeps others out of it, not off the desk', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    let calls = 0;
    const off = subscribeDeskGear(() => calls++);
    expect(setDrawerLocked('desk-1', true)).toBeNull();
    expect(calls).toBe(1);
    notOwner();
    expect(mayUseDrawer('desk-1')).toBe(false);
    // Out of the drawer: no.
    expect(setDeskPlace('desk-1', 'webcam', { at: 'desk', x: -0.4, z: -0.22 })).toMatch(/LOCKED/);
    expect(setDeskPlace('desk-1', 'monitor2', { at: 'desk', x: 0.5, z: -0.2 })).toMatch(/LOCKED/);
    // Into the drawer: no.
    expect(setDeskPlace('desk-1', 'headphones', { at: 'drawer' })).toMatch(/LOCKED/);
    // Around the desk: yes.
    expect(setDeskPlace('desk-1', 'headphones', { at: 'desk', x: -0.4, z: -0.22 })).toBeNull();
    expect(setDeskPlace('desk-1', 'monitor', { at: 'desk', x: -0.5, z: -0.15 })).toBeNull();
    expect(readDeskPlaces('desk-1').webcam).toEqual({ at: 'drawer' });
    // The owner still uses it.
    owner();
    expect(mayUseDrawer('desk-1')).toBe(true);
    expect(setDeskPlace('desk-1', 'webcam', { at: 'desk', x: 0.4, z: -0.2 })).toBeNull();
    // Shared: a second copy of the room sees the lock.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    off();
    resetDeskGearForTest();
    bindDeskGearDoc(other);
    expect(readDrawerLocked('desk-1')).toBe(true);
  });

  it('two visitors crowding one spot while it is locked both keep their items on the desk', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const spot = { at: 'desk' as const, x: -0.4, z: -0.22 };
    bindDeskGearDoc(a);
    expect(setDrawerLocked('desk-1', true)).toBeNull();
    // The headphones came out before the lock; the trackball is on the desk.
    a.getMap('deskGear').set(deskGearKey('desk-1', 'headphones'), { itemId: 'desk-1', item: 'headphones', place: { at: 'desk', x: 0.66, z: 0.28 }, t: 1 });
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    notOwner();
    expect(setDeskPlace('desk-1', 'headphones', spot)).toBeNull();
    resetDeskGearForTest();
    notOwner();
    bindDeskGearDoc(b);
    expect(setDeskPlace('desk-1', 'trackball', spot)).toBeNull();
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const fromB = readDeskPlaces('desk-1');
    resetDeskGearForTest();
    bindDeskGearDoc(a);
    const fromA = readDeskPlaces('desk-1');
    expect(fromA).toEqual(fromB);
    // Neither went into the locked drawer, and they don't overlap.
    expect(fromA.headphones.at).toBe('desk');
    expect(fromA.trackball.at).toBe('desk');
    expect(fromA.headphones).not.toEqual(fromA.trackball);
  });

  it('locking or unlocking moves nothing, a crowded spot included', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    const spot = { at: 'desk' as const, x: -0.4, z: -0.22 };
    const map = doc.getMap('deskGear');
    map.set(deskGearKey('desk-1', 'webcam'), { itemId: 'desk-1', item: 'webcam', place: spot, t: 2 });
    map.set(deskGearKey('desk-1', 'trackball'), { itemId: 'desk-1', item: 'trackball', place: spot, t: 1 });
    const before = readDeskPlaces('desk-1');
    expect(setDrawerLocked('desk-1', true)).toBeNull();
    expect(readDeskPlaces('desk-1')).toEqual(before);
    expect(setDrawerLocked('desk-1', false)).toBeNull();
    expect(readDeskPlaces('desk-1')).toEqual(before);
    expect(before.webcam.at).toBe('desk');
  });

  it('a lock record from a peer is checked', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    const map = doc.getMap('deskGear');
    map.set('desk-1|lock', { itemId: 'desk-2', locked: true });
    expect(readDrawerLocked('desk-1')).toBe(false);
    map.set('desk-1|lock', { itemId: 'desk-1', locked: 'yes' });
    expect(readDrawerLocked('desk-1')).toBe(false);
    map.set('desk-1|lock', 'locked');
    expect(readDrawerLocked('desk-1')).toBe(false);
    map.set('desk-1|lock', { itemId: 'desk-1', locked: true });
    expect(readDrawerLocked('desk-1')).toBe(true);
    // The lock record is not an item: places read as before.
    expect(readDeskPlaces('desk-1')).toEqual(DEFAULT_PLACES);
  });

  it('when the owner check throws, nobody is the owner', () => {
    bindDeskGearDoc(new Y.Doc());
    setDeskOwnerCheck(() => { throw new Error('no room'); });
    expect(mayLockDrawers().ok).toBe(false);
    expect(setDrawerLocked('desk-1', true)).toMatch(/OWNER/);
  });
});

describe('the second monitor', () => {
  afterEach(() => resetScreen2ForTest());

  function recorder() {
    const rects: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
    const surface = {
      fillStyle: '' as string | CanvasGradient | CanvasPattern,
      globalAlpha: 1,
      fillRect(x: number, y: number, w: number, h: number) { rects.push({ x, y, w, h, fill: String(this.fillStyle) }); },
    };
    return { surface, rects };
  }

  it('steps through what it shows, the map first', () => {
    expect(screen2Mode()).toBe('maps');
    const seen = [screen2Mode()];
    for (let i = 0; i < SCREEN2_MODES.length; i++) seen.push(nextScreen2Mode());
    expect(seen).toEqual([...SCREEN2_MODES, SCREEN2_MODES[0]]);
  });

  it('SETTINGS picks what it shows too, and SHOW and SETTINGS hear of each other', () => {
    let heard = 0;
    const off = subscribeScreen2Mode(() => heard++);
    setScreen2Mode('clock');
    expect(screen2Mode()).toBe('clock');
    expect(nextScreen2Mode()).toBe('fuel');
    expect(heard).toBe(2);
    // Not a choice: ignored.
    setScreen2Mode('tv' as never);
    expect(screen2Mode()).toBe('fuel');
    expect(heard).toBe(2);
    off();
    setScreen2Mode('maps');
    expect(heard).toBe(2);
  });

  it("paints inside its canvas: dark when off, the clock, an app's picture inside the window", () => {
    for (const mode of SCREEN2_MODES) {
      const { surface, rects } = recorder();
      paintScreen2(surface, mode, new Date(2026, 11, 19, 18, 52, 7));
      for (const r of rects) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(CRT_SCREEN_W);
        expect(r.y + r.h).toBeLessThanOrEqual(CRT_SCREEN_H);
      }
      if (mode === 'off') expect(rects).toHaveLength(1);
      else expect(rects.length).toBeGreaterThan(20);
    }
    let got: { x: number; y: number; w: number; h: number } | null = null;
    registerScreen2Painter('maps', (_ctx, rect) => { got = rect; });
    paintScreen2(recorder().surface, 'maps');
    expect(got).not.toBeNull();
    expect(got!.y).toBeGreaterThan(10);
  });
});

describe('the webcam picture', () => {
  const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

  it('turns any picture into the amber steps', () => {
    const w = 8;
    const h = 8;
    const px = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      px[i * 4] = (i * 37) % 256;
      px[i * 4 + 1] = (i * 91) % 256;
      px[i * 4 + 2] = (i * 13) % 256;
      px[i * 4 + 3] = 255;
    }
    amberize(px, w, h);
    const allowed = new Set(Object.values(AMBER).map((c) => hex(c).join(',')));
    for (let i = 0; i < w * h; i++) {
      expect(allowed.has(`${px[i * 4]},${px[i * 4 + 1]},${px[i * 4 + 2]}`)).toBe(true);
      expect(px[i * 4 + 3]).toBe(255);
    }
  });

  it('keeps dark dark and bright bright, and a flat picture flat', () => {
    const w = 4;
    const h = 4;
    const px = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const v = i < 8 ? 10 : 245;
      px.set([v, v, v, 255], i * 4);
    }
    const out = amberize(px, w, h, new Uint8ClampedArray(px.length));
    expect([out[0], out[1], out[2]]).toEqual(hex(AMBER.black));
    expect([out[15 * 4], out[15 * 4 + 1], out[15 * 4 + 2]]).toEqual(hex(AMBER.white));
    const flat = new Uint8ClampedArray(w * h * 4).fill(128);
    amberize(flat, w, h);
    const seen = new Set<string>();
    for (let i = 0; i < w * h; i++) seen.add(`${flat[i * 4]}`);
    expect(seen.size).toBeLessThanOrEqual(2);
  });

  it('says why the camera did not start', () => {
    expect(cameraErrorText({ name: 'NotAllowedError' })).toMatch(/BLOCKED/);
    expect(cameraErrorText({ name: 'NotFoundError' })).toMatch(/NO CAMERA/);
    expect(cameraErrorText({ name: 'NotReadableError' })).toMatch(/BUSY/);
    expect(cameraErrorText(null)).toMatch(/DID NOT START/);
  });
});
