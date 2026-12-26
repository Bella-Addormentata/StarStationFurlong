/** 🧬 BACK TO MY CLONE VAT on the SpacePhone: what a press does, what the button says, and what it asks first. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { vatAskView, vatButtonView, vatTripStep, type VatTripFacts } from './vatTrip';

const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');

const facts = (f: Partial<VatTripFacts> = {}): VatTripFacts => ({
  home: { name: 'The Den' },
  here: false,
  hosted: false,
  pass: true,
  looking: false,
  silent: false,
  ...f,
});

describe('BACK TO MY CLONE VAT', () => {
  it('goes straight to a home this computer keeps', () => {
    expect(vatTripStep(facts({ hosted: true, pass: false }))).toBe('beam');
    expect(vatButtonView(facts({ hosted: true }))).toEqual({ label: '🧬 BACK TO MY CLONE VAT', line: 'In The Den.', off: false });
  });

  it('looks for any other home first, and a second press calls that off', () => {
    expect(vatTripStep(facts())).toBe('look');
    const looking = facts({ looking: true });
    expect(vatTripStep(looking)).toBe('stop');
    expect(vatButtonView(looking)).toEqual({ label: '✕ STOP LOOKING', line: 'Looking for The Den. You go there once it answers.', off: false });
  });

  it('says so when the home did not answer, and can be pressed again', () => {
    const silent = facts({ silent: true });
    expect(vatTripStep(silent)).toBe('look');
    expect(vatButtonView(silent)).toMatchObject({ line: 'No answer from The Den. A computer that has it must be on.', off: false });
  });

  it('puts a player who is home back into the vat, whatever else is going on', () => {
    expect(vatTripStep(facts({ here: true, hosted: true }))).toBe('wake');
    expect(vatTripStep(facts({ here: true, pass: false, looking: true }))).toBe('wake');
    expect(vatButtonView(facts({ here: true })).line).toBe('In this module.');
  });

  it('calls the wait for a busy vat off, whichever vat that is', () => {
    const waiting = "Waiting for the clone vat in Kim's Lab: 1 ahead of you, about 10 seconds.";
    for (const f of [facts({ waiting }), facts({ waiting, here: true, hosted: true }), facts({ waiting, home: null, pass: false })]) {
      expect(vatTripStep(f)).toBe('stop');
      expect(vatButtonView(f)).toEqual({ label: '✕ STOP WAITING', line: waiting, off: false });
    }
  });

  it('is off without a home, and says how to get one', () => {
    const none = facts({ home: null, pass: false });
    expect(vatTripStep(none)).toBe('none');
    expect(vatButtonView(none)).toMatchObject({ line: 'You have none yet: press WAKE UP HERE on a clone vat.', off: true });
  });

  it('is off where nothing leads home, and speaks of a home without a name', () => {
    expect(vatButtonView(facts({ pass: false }))).toMatchObject({ line: 'This computer has no pass to The Den.', off: true });
    expect(vatButtonView(facts({ home: { name: '' } })).line).toBe('In your home.');
  });
});

describe('what the phone asks before the trip', () => {
  it('says where the player goes, and how', () => {
    expect(vatAskView(facts({ hosted: true, pass: false }))).toEqual({
      text: 'You leave this room and wake up in your clone vat in The Den.', off: false });
    expect(vatAskView(facts())).toEqual({
      text: 'The phone looks for The Den. Once it answers, you leave this room and wake up in your clone vat there.', off: false });
    expect(vatAskView(facts({ here: true }))).toEqual({
      text: 'Your clone vat is in this module. You wake up in it again.', off: false });
    expect(vatAskView(facts({ home: { name: '' }, hosted: true })).text).toBe('You leave this room and wake up in your clone vat in your home.');
  });

  it('leaves only NO once nothing leads there any more', () => {
    expect(vatAskView(facts({ pass: false }))).toEqual({ text: 'This computer has no pass to The Den.', off: true });
    expect(vatAskView(facts({ home: null, pass: false }))).toMatchObject({ off: true });
  });
});

describe('the button and its question, on the phone', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const wiring = main.slice(main.indexOf('let vatAskedAt = 0;'), main.indexOf('subscribePasses(paintVatButton);'));
  const view = (id: string): string => {
    const at = html.indexOf(`<div id="${id}"`);
    expect(at, id).toBeGreaterThan(0);
    return html.slice(at, html.indexOf('\n        </div>\n', at));
  };

  it('stands at the top of ACCESS, and no longer on the home screen', () => {
    expect(view('phone-home-screen')).not.toContain('phone-vat-btn');
    const access = view('phone-app-access');
    expect(access.indexOf('id="phone-vat-btn"')).toBeGreaterThan(0);
    expect(access.indexOf('id="phone-vat-btn"')).toBeLessThan(access.indexOf('MY PASS'));
  });

  it('asks before the trip, but stops a look at once', () => {
    const press = wiring.slice(0, wiring.indexOf('for (const yes of'));
    expect(press).toContain('if (vatTripStep(vatTripNow()) === "stop") return void backToMyVat(putPhoneAway);');
    expect(press.indexOf('showPhoneView("vatask")')).toBeGreaterThan(press.indexOf('return void backToMyVat'));
    expect(view('phone-app-vat-ask')).toMatch(/id="vat-ask-yes"[\s\S]*id="vat-ask-no"/);
    expect(main).toContain('vatask: "access",'); // BACK is a no
  });

  it('takes no double-click for a yes, and goes only on YES', () => {
    const answer = wiring.slice(wiring.indexOf('for (const yes of'));
    const fresh = answer.indexOf('if (!freshTap(e.detail, performance.now(), vatAskedAt)) return;');
    expect(fresh).toBeGreaterThan(0);
    expect(answer.indexOf('if (yes) void backToMyVat(putPhoneAway);')).toBeGreaterThan(fresh);
    expect(main.split('backToMyVat(').length - 1).toBe(3); // STOP LOOKING, YES and the function itself
  });
});

const body = (from: string, to = '\n}', text = main): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(0);
  return text.slice(at, text.indexOf(to, at));
};

describe('the line at the clone vats (vatLine.ts), in main.ts and world.ts', () => {
  const world = readFileSync(new URL('./world.ts', import.meta.url), 'utf8');

  it('is asked before every trip into another room, and before the player goes back into the vat at home', () => {
    expect(body('async function enterRoomFromPass(')).toMatch(/if \(roomId && !\(await turnAtVatOf\(roomId, seed\)\)\) return;\s+setAccessFeedback\("Entering room…"\);\s+const result = await accessBeamTransport\(/);
    expect(body('async function backToMyVat(')).toContain('if (await turnAtVatHere()) await wakeInThisRoom();');
  });

  it('can be left with STOP WAITING, also by a player without a home', () => {
    const trip = body('async function backToMyVat(');
    expect(trip.indexOf('vatQueue?.stop();')).toBeGreaterThan(0);
    expect(trip.indexOf('vatQueue?.stop();')).toBeLessThan(trip.indexOf('if (!home || step === "none")'));
  });

  it('hears it when a player leaves the room', () => {
    expect(body('async function leaveRoomNow(')).toContain('vatPlace?.place.drop();');
  });

  it('keeps nobody out of a room for longer than its limit', () => {
    const wait = body('private waitForVat(', '\n  }', world);
    expect(wait).toMatch(/const left = this\.vatWait - deltaTime;\s+if \(left > 0\) \{\s+this\.vatWait = left;\s+if \(this\.respawnAtVat\(\)\) return;\s+\}\s+this\.endVatWait\(\);\s+this\.player\.stepOutBesideVat\(\);/);
    // Asked again while it waits, it doesn't start the wait over.
    expect(body('public respawnAtVat(', '\n  }', world)).toMatch(/if \(turn === null\) \{\s+if \(this\.vatWait > 0\) return true;\s+this\.vatWait = ROOM_WAIT_MS \/ 1000;/);
  });
});

describe('the look for the home, in main.ts', () => {

  it('is over once the player walks through a door or makes another module their home', () => {
    expect(body('world.onAdapterTransit = (seed, departureDoorId) => {', '};')).toMatch(/dropVatLook\(\);\s+void transitTo\(/);
    expect(body('function makeThisHome(')).toMatch(/saveHome\(pub, .*\);\s+dropVatLook\(\);/);
    // An answer that comes all the same is weighed before it takes anybody anywhere.
    const driver = body('// Auto-enter driver:', '\n  });');
    const stale = driver.indexOf('if (forVat && (passSeed(rid) === null || homeAtVat()?.roomId !== rid || transitInProgress || world.getPlayer().isInAdapterTransit())) {');
    expect(stale).toBeGreaterThan(0);
    expect(stale).toBeLessThan(driver.indexOf('state === "ready"'));
  });

  it('leaves the player where they are when they went elsewhere while their own node was asked', () => {
    const trip = body('async function backToMyVat(');
    const asked = trip.indexOf('await resolveOwnRoomAddress(home.roomId)');
    const checked = trip.indexOf('if (transitInProgress || activeBootstrap?.roomId !== from) return;');
    expect(asked).toBeGreaterThan(trip.indexOf('const from = activeBootstrap?.roomId;'));
    expect(checked).toBeGreaterThan(asked);
    expect(trip.indexOf('if (roomWait.picks !== pick ||')).toBeGreaterThan(checked); // a door counts too (endLook)
    expect(trip.indexOf('return enterRoomFromPass(seed')).toBeGreaterThan(checked);
  });
});
