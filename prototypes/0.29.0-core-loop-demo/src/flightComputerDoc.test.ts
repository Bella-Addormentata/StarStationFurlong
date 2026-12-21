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
  endFlightComputerSession,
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
  setHelmPresenceCheck,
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
    // The owner takes the computer off the helm: nothing to log in to, and
    // putting it back asks for the PIN again (Copilot's review of #486).
    setHelmCrt('helm-1', false);
    expect(pilotGranted()).toBe(false);
    setHelmCrt('helm-1', true);
    expect(pilotGranted()).toBe(false);
    expect((await enterFlightPin('1234')).ok).toBe(true);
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
    const salt = btoa('\0'.repeat(16));
    const hash = btoa('\0'.repeat(32)); // PBKDF2-SHA256's 256 bits
    m.set('pin', { salt, hash, iter: 50_000_000, t: 1 });
    expect(readPinRecord()).toBeNull();
    m.set('pin', { salt: 'not base64!', hash, iter: 2_000, t: 1 });
    expect(readPinRecord()).toBeNull();
    m.set('pin', { salt, hash, iter: 2_000, t: 1 });
    expect(readPinRecord()).toEqual({ salt, hash, iter: 2_000, t: 1 });
    expect(pinIsSet()).toBe(true);
    // A time no Date can hold reads as none (LOCK prints the date).
    m.set('pin', { salt, hash, iter: 2_000, t: 1e20 });
    expect(readPinRecord()?.t).toBe(0);
  });

  it("reads a record no PIN could open as no PIN, so it can't lock visitors out (Copilot's review of #486)", () => {
    const doc = new Y.Doc();
    bindFlightComputerDoc(doc, 'room-a');
    const m = doc.getMap('flightComputer');
    const salt = btoa('\0'.repeat(16));
    const hash = btoa('\0'.repeat(32));
    for (const bad of [
      { salt: 'A', hash }, // matches the base64 shape but won't decode
      { salt, hash: 'A' },
      { salt, hash: 'AAAA' }, // 3 bytes: never PBKDF2-SHA256's 32
      { salt, hash: btoa('\0'.repeat(31)) },
      { salt, hash: btoa('\0'.repeat(33)) },
      { salt: btoa('\0'.repeat(4)), hash }, // too short a salt
    ]) {
      m.set('pin', { ...bad, iter: 2_000, t: 1 });
      expect(readPinRecord()).toBeNull();
      expect(pinIsSet()).toBe(false);
    }
    // A megabyte of base64 letters is refused by its size.
    m.set('pin', { salt: 'A'.repeat(1_000_000), hash, iter: 2_000, t: 1 });
    expect(pinIsSet()).toBe(false);
  });

  it('opens with the right PIN for a record that left its base64 padding off', async () => {
    const doc = new Y.Doc();
    bindFlightComputerDoc(doc, 'room-a');
    setFlightComputerOwnerCheck(() => true);
    expect(await setFlightPin('4821', 1_000)).toBeNull();
    const m = doc.getMap('flightComputer');
    const rec = m.get('pin') as { salt: string; hash: string; iter: number; t: number };
    expect(rec.hash.endsWith('=')).toBe(true); // 32 bytes: one pad character
    m.set('pin', { ...rec, hash: rec.hash.replace(/=+$/, '') });
    setFlightComputerOwnerCheck(() => false);
    expect((await enterFlightPin('4821')).ok).toBe(true);
  });
});

describe('the PIN and the room session (Copilot\'s review of #486)', () => {
  it('asks again after leaving and coming back to the same room', async () => {
    const doc = new Y.Doc();
    bindFlightComputerDoc(doc, 'room-a');
    setHelmCrt('helm-1', true);
    await setFlightPin('4821', FAST);
    setFlightComputerOwnerCheck(() => false);
    expect((await enterFlightPin('4821')).ok).toBe(true);
    endFlightComputerSession();
    expect(pilotGranted()).toBe(false);
    expect((await enterFlightPin('4821')).ok).toBe(true);
    // Joined again (the same doc, the same room): a new session.
    bindFlightComputerDoc(doc, 'room-a');
    expect(pilotGranted()).toBe(false);
  });

  it('drops a PIN typed or set while the room changed under the hash', async () => {
    const a = new Y.Doc();
    bindFlightComputerDoc(a, 'room-a');
    setHelmCrt('helm-1', true);
    await setFlightPin('4821', FAST);
    setFlightComputerOwnerCheck(() => false);
    const typing = enterFlightPin('4821');
    endFlightComputerSession();
    expect(await typing).toEqual({ ok: false, why: 'THE ROOM CHANGED. TRY AGAIN.' });
    expect(pilotGranted()).toBe(false);
    // The owner sets a PIN, and a join lands before the hash is done: the
    // new room never gets it.
    setFlightComputerOwnerCheck(() => true);
    const setting = setFlightPin('1111', FAST);
    const b = new Y.Doc();
    bindFlightComputerDoc(b, 'room-b');
    expect(await setting).toMatch(/ROOM CHANGED/);
    expect(b.getMap('flightComputer').get('pin')).toBeUndefined();
    expect(readPinRecord()).toBeNull();
  });

  it('counts only CRTs on helms still in the room', async () => {
    bindFlightComputerDoc(new Y.Doc(), 'room-a');
    const standing = new Set(['helm-1']);
    setHelmPresenceCheck((id) => standing.has(id));
    setHelmCrt('helm-1', true);
    await setFlightPin('4821', FAST);
    setFlightComputerOwnerCheck(() => false);
    expect((await enterFlightPin('4821')).ok).toBe(true);
    // The helm is taken away in the room editor; its record stays behind.
    standing.delete('helm-1');
    expect(helmHasCrt('helm-1')).toBe(true);
    expect(pilotGranted()).toBe(false);
    standing.add('helm-1');
    expect(pilotGranted()).toBe(false);
  });
});
