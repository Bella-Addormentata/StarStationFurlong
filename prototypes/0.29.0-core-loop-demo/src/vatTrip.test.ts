/** 🧬 BACK TO MY CLONE VAT on the SpacePhone: what a press does, and what the button says. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { vatButtonView, vatTripStep, type VatTripFacts } from './vatTrip';

const facts = (f: Partial<VatTripFacts> = {}): VatTripFacts => ({
  home: { name: 'The Den' },
  here: false,
  hosted: false,
  pass: true,
  ready: false,
  looking: false,
  silent: false,
  ...f,
});

describe('BACK TO MY CLONE VAT', () => {
  it('goes straight to a home this computer keeps, or one that is here already', () => {
    expect(vatTripStep(facts({ hosted: true, pass: false }))).toBe('beam');
    expect(vatTripStep(facts({ ready: true }))).toBe('beam');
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
    // It has answered since.
    expect(vatButtonView(facts({ silent: true, ready: true })).line).toBe('In The Den.');
  });

  it('puts a player who is home back into the vat, whatever else is going on', () => {
    expect(vatTripStep(facts({ here: true, hosted: true }))).toBe('wake');
    expect(vatTripStep(facts({ here: true, pass: false, looking: true }))).toBe('wake');
    expect(vatButtonView(facts({ here: true })).line).toBe('In this module.');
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

describe('the look for the home, in main.ts', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  const body = (from: string, to = '\n}'): string => {
    const at = main.indexOf(from);
    expect(at, from).toBeGreaterThan(0);
    return main.slice(at, main.indexOf(to, at));
  };

  it('is over once the player walks through a door or makes another module their home', () => {
    expect(body('world.onAdapterTransit = (seed, departureDoorId) => {', '};')).toMatch(/dropVatLook\(\);\s+void transitTo\(/);
    expect(body('function makeThisHome(')).toMatch(/saveHome\(pub, .*\);\s+dropVatLook\(\);/);
    // An answer that comes all the same is weighed before it takes anybody anywhere.
    const driver = body('// Auto-enter driver:', '\n  });');
    const stale = driver.indexOf('if (forVat && (homeAtVat()?.roomId !== rid || transitInProgress || world.getPlayer().isInAdapterTransit())) {');
    expect(stale).toBeGreaterThan(0);
    expect(stale).toBeLessThan(driver.indexOf('state === "ready"'));
  });

  it('leaves the player where they are when they went elsewhere while their own node was asked', () => {
    const trip = body('async function backToMyVat(');
    const asked = trip.indexOf('await resolveOwnRoomAddress(home.roomId)');
    const checked = trip.indexOf('if (transitInProgress || activeBootstrap?.roomId !== from) return;');
    expect(asked).toBeGreaterThan(trip.indexOf('const from = activeBootstrap?.roomId;'));
    expect(checked).toBeGreaterThan(asked);
    expect(trip.indexOf('return enterRoomFromPass(seed')).toBeGreaterThan(checked);
  });
});
