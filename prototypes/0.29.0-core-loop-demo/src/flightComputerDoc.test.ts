/**
 * 🖥🔐 The flight computer's doc: a CRT per helm and the room's PIN
 * (flightComputerDoc.ts).
 */

import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PIN_TRIES,
  PIN_WAIT_MS,
  bindFlightComputerDoc,
  clearFlightPin,
  enterFlightPin,
  flightComputerOpen,
  helmHasCrt,
  logOutFlightComputer,
  pilotGranted,
  pinIsSet,
  pinShapeOk,
  pinWaitLeft,
  readPinRecord,
  resetFlightComputerForTest,
  setFlightComputerOwnerCheck,
  setFlightPin,
  setHelmCrt,
  subscribeFlightComputer,
} from './flightComputerDoc';

/** Few rounds: the tests hash a lot. */
const FAST = 1_000;

afterEach(() => resetFlightComputerForTest());

describe('a CRT on a helm', () => {
  it('stands only where the owner put it, and comes off again', () => {
    const doc = new Y.Doc();
    bindFlightComputerDoc(doc, 'room-a');
    expect(helmHasCrt('helm-1')).toBe(false);
    let told = 0;
    subscribeFlightComputer(() => { told++; });
    expect(setHelmCrt('helm-1', true)).toBeNull();
    expect(helmHasCrt('helm-1')).toBe(true);
    expect(helmHasCrt('helm-2')).toBe(false);
    expect(told).toBeGreaterThan(0);
    expect(setHelmCrt('helm-1', false)).toBeNull();
    expect(helmHasCrt('helm-1')).toBe(false);
  });

  it('refuses anyone but the owner', () => {
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    setFlightComputerOwnerCheck(() => false);
    expect(setHelmCrt('helm-1', true)).toMatch(/OWNER/);
    expect(helmHasCrt('helm-1')).toBe(false);
  });

  it("ignores a record that doesn't name its helm", () => {
    const doc = new Y.Doc();
    bindFlightComputerDoc(doc, 'room-a');
    doc.getMap('flightComputer').set('helm-1|crt', { itemId: 'helm-2', on: true, t: 1 });
    expect(helmHasCrt('helm-1')).toBe(false);
    doc.getMap('flightComputer').set('helm-1|crt', { itemId: 'helm-1', on: 'yes', t: 1 });
    expect(helmHasCrt('helm-1')).toBe(false);
  });

  it('works offline before any room is joined', () => {
    expect(setHelmCrt('helm-1', true)).toBeNull();
    expect(helmHasCrt('helm-1')).toBe(true);
  });
});

describe('the PIN', () => {
  it('keeps only a salted hash, and lends the helm to whoever types it', async () => {
    const doc = new Y.Doc();
    bindFlightComputerDoc(doc, 'room-a');
    expect(setHelmCrt('helm-1', true)).toBeNull();
    expect(flightComputerOpen()).toBe(true);
    expect(await setFlightPin('4821', FAST)).toBeNull();
    const rec = readPinRecord()!;
    expect(rec.iter).toBe(FAST);
    expect(JSON.stringify(doc.getMap('flightComputer').toJSON())).not.toContain('4821');
    // A visitor: locked out until the PIN.
    setFlightComputerOwnerCheck(() => false);
    expect(flightComputerOpen()).toBe(false);
    expect(pilotGranted()).toBe(false);
    expect(await enterFlightPin('1111')).toEqual({ ok: false, why: 'ACCESS DENIED.' });
    expect(await enterFlightPin('4821')).toEqual({ ok: true });
    expect(pilotGranted()).toBe(true);
    expect(flightComputerOpen()).toBe(true);
    logOutFlightComputer();
    expect(pilotGranted()).toBe(false);
  });

  it('ends a grant when the PIN changes, is taken away, the CRT comes off, or the room changes', async () => {
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    setHelmCrt('helm-1', true);
    await setFlightPin('4821', FAST);
    expect((await enterFlightPin('4821')).ok).toBe(true);
    await setFlightPin('9999', FAST);
    expect(pilotGranted()).toBe(false);
    expect((await enterFlightPin('9999')).ok).toBe(true);
    expect(clearFlightPin()).toBeNull();
    expect(pinIsSet()).toBe(false);
    expect(pilotGranted()).toBe(false);
    // No PIN: the computer is open, but nobody is lent the helm.
    expect(flightComputerOpen()).toBe(true);
    await setFlightPin('1234', FAST);
    expect((await enterFlightPin('1234')).ok).toBe(true);
    expect(pilotGranted()).toBe(true);
    // The owner takes the computer off the helm: nothing to log in to.
    setHelmCrt('helm-1', false);
    expect(pilotGranted()).toBe(false);
    setHelmCrt('helm-1', true);
    expect(pilotGranted()).toBe(true);
    bindFlightComputerDoc(new Y.Doc(), 'room-b');
    expect(pilotGranted()).toBe(false);
  });

  it('only the owner sets or clears it', async () => {
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    setFlightComputerOwnerCheck(() => false);
    expect(await setFlightPin('4821', FAST)).toMatch(/OWNER/);
    setFlightComputerOwnerCheck(() => true);
    await setFlightPin('4821', FAST);
    setFlightComputerOwnerCheck(() => false);
    expect(clearFlightPin()).toMatch(/OWNER/);
    expect(pinIsSet()).toBe(true);
  });

  it('is 4 to 8 digits', async () => {
    expect(pinShapeOk('123')).toBe(false);
    expect(pinShapeOk('1234')).toBe(true);
    expect(pinShapeOk('12345678')).toBe(true);
    expect(pinShapeOk('123456789')).toBe(false);
    expect(pinShapeOk('12a4')).toBe(false);
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    expect(await setFlightPin('12', FAST)).toMatch(/4 TO 8/);
  });

  it('makes the keypad wait after too many wrong tries', async () => {
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    await setFlightPin('4821', FAST);
    setFlightComputerOwnerCheck(() => false);
    const t0 = 1_000_000;
    for (let i = 1; i < PIN_TRIES; i++) expect((await enterFlightPin('0000', t0)).ok).toBe(false);
    expect(await enterFlightPin('0000', t0)).toEqual({ ok: false, why: `ACCESS DENIED. WAIT ${PIN_WAIT_MS / 1000} S.` });
    expect(pinWaitLeft(t0)).toBe(PIN_WAIT_MS);
    // Even the right PIN waits.
    expect((await enterFlightPin('4821', t0 + 1_000)).ok).toBe(false);
    expect((await enterFlightPin('4821', t0 + PIN_WAIT_MS)).ok).toBe(true);
  });

  it("refuses a peer's record that would spin the hash for minutes, or isn't one", () => {
    const doc = new Y.Doc();
    bindFlightComputerDoc(doc, 'room-a');
    const m = doc.getMap('flightComputer');
    m.set('pin', { salt: 'AAAA', hash: 'AAAA', iter: 50_000_000, t: 1 });
    expect(readPinRecord()).toBeNull();
    m.set('pin', { salt: 'not base64!', hash: 'AAAA', iter: 2_000, t: 1 });
    expect(readPinRecord()).toBeNull();
    m.set('pin', { salt: 'AAAA', hash: 'AAAA', iter: 2_000, t: 1 });
    expect(readPinRecord()).toEqual({ salt: 'AAAA', hash: 'AAAA', iter: 2_000, t: 1 });
  });
});
