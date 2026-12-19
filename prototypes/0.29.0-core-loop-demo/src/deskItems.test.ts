import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  DEFAULT_PLACES,
  FIXED_ZONES,
  deskPress,
  parsePlace,
  spotFree,
  webcamFacing,
  type DeskPlaces,
} from './deskItems';
import {
  bindDeskGearDoc,
  deskGearKey,
  deskHasWebcam,
  readDeskPlaces,
  resetDeskGearForTest,
  setDeskGearGate,
  setDeskPlace,
  subscribeDeskGear,
} from './deskGearDoc';
import { amberize, cameraErrorText } from './deskCamera';
import { AMBER } from './crtDeskScreen';

const places = (over: Partial<DeskPlaces> = {}): DeskPlaces => ({ ...DEFAULT_PLACES, ...over });

describe('desk items: where they can go', () => {
  it('a new desk has the headphones out and the webcam in the drawer', () => {
    expect(DEFAULT_PLACES.webcam).toEqual({ at: 'drawer' });
    expect(DEFAULT_PLACES.headphones.at).toBe('desk');
    // The default spot is itself a free one.
    const hp = DEFAULT_PLACES.headphones as { x: number; z: number };
    expect(spotFree('headphones', hp.x, hp.z, DEFAULT_PLACES)).toBe(true);
  });

  it('the left of the monitor takes the webcam; the monitor, keyboard and dock do not', () => {
    expect(spotFree('webcam', -0.4, -0.22, places())).toBe(true);
    expect(spotFree('webcam', 0.05, -0.15, places())).toBe(false); // monitor
    expect(spotFree('webcam', 0.0, 0.25, places())).toBe(false); // keyboard
    expect(spotFree('webcam', -0.44, 0.12, places())).toBe(false); // phone dock
    expect(spotFree('webcam', 0.68, -0.02, places())).toBe(false); // switch panel
  });

  it('nothing hangs off the desk or stands on another item', () => {
    expect(spotFree('webcam', -0.88, 0, places())).toBe(false);
    expect(spotFree('webcam', -0.6, 0.41, places())).toBe(false);
    // Over the headphones' default spot.
    expect(spotFree('webcam', -0.62, -0.1, places())).toBe(false);
    // Free once the headphones are put away.
    expect(spotFree('webcam', -0.62, -0.1, places({ headphones: { at: 'drawer' } }))).toBe(true);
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
  });

  it('a full hand puts down on a free spot, away in the drawer, or says why not', () => {
    expect(deskPress('webcam', { what: 'desk', x: -0.4, z: -0.22 }, places())).toEqual({ act: 'put-down', item: 'webcam', x: -0.4, z: -0.22 });
    expect(deskPress('webcam', { what: 'desk', x: 0.05, z: -0.1 }, places())).toEqual({ act: 'no-room' });
    expect(deskPress('headphones', { what: 'drawer' }, places())).toEqual({ act: 'put-away', item: 'headphones' });
    expect(deskPress('webcam', { what: 'item', item: 'headphones' }, places())).toEqual({ act: 'hint' });
    expect(deskPress('webcam', { what: 'other' }, places())).toEqual({ act: 'hint' });
  });

  it('the item in hand does not block its own old spot', () => {
    const hp = DEFAULT_PLACES.headphones as { x: number; z: number };
    expect(deskPress('headphones', { what: 'desk', x: hp.x, z: hp.z }, places()).act).toBe('put-down');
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
    expect(readDeskPlaces('desk-1')).toEqual({ webcam: { at: 'desk', x: -0.4, z: -0.22 }, headphones: { at: 'drawer' } });
  });

  it('the gate can refuse, and a bad record is ignored', () => {
    const doc = new Y.Doc();
    bindDeskGearDoc(doc);
    setDeskGearGate(() => ({ ok: false, reason: 'ONLY THE OWNER' }));
    expect(setDeskPlace('desk-1', 'webcam', { at: 'desk', x: -0.4, z: -0.22 })).toBe('ONLY THE OWNER');
    expect(deskHasWebcam('desk-1')).toBe(false);
    doc.getMap('deskGear').set(deskGearKey('desk-1', 'webcam'), { itemId: 'desk-2', item: 'webcam', place: { at: 'desk', x: 0, z: 0.4 } });
    expect(deskHasWebcam('desk-1')).toBe(false);
    doc.getMap('deskGear').set(deskGearKey('desk-1', 'webcam'), { itemId: 'desk-1', item: 'webcam', place: { at: 'desk', x: 9, z: 0 } });
    expect(deskHasWebcam('desk-1')).toBe(false);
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
