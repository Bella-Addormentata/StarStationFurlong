/** 🧬 BACK TO MY CLONE VAT on the SpacePhone: what a press does, what the button says, and what it asks first. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TESTNET11 } from './chiaNetwork';
import type { CloneStores, CloneTerms } from './cloneCost';
import { vatAskView, vatButtonView, vatTripStep, type VatTripFacts } from './vatTrip';

const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
const body = (from: string, to = '\n}', text = main): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(0);
  return text.slice(at, text.indexOf(to, at));
};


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

describe('the question from the day on that a clone takes something', () => {
  const vat = (terms: CloneTerms, stores: Partial<CloneStores> = {}) => ({ terms, stores: { vats: 1, full: 0, ice: 9, co2: 9, hydrogen: 9000, ...stores } });

  it('says what the station at home gives for it', () => {
    for (const at of [facts(), facts({ hosted: true })]) {
      expect(vatAskView(at, vat('paid'))).toEqual({
        text: 'You leave this room and wake up in your clone vat in The Den. The station there gives 5 ice, 8 CO₂ and 5 kWh of hydrogen for your clone.', off: false });
      expect(vatAskView(at, vat('paid', { full: 1 })).text).toContain('The vat there stands full, so your clone takes nothing else.');
      expect(vatAskView(at, vat('free'))).toEqual({ text: 'You leave this room and wake up in your clone vat in The Den.', off: false });
    }
  });

  it('has the other vats instead where the one at home is not ready, or does not answer', () => {
    expect(vatAskView(facts(), vat('short', { ice: 1, co2: 8, hydrogen: 0 }))).toEqual({
      title: 'YOUR VAT IS NOT READY',
      text: "The Den can't make a clone now: it needs 4 ice and 5 kWh of hydrogen. You can still go there by ship, by ferry or through a door.",
      off: true, others: true });
    expect(vatAskView(facts({ home: { name: '' } }), vat('no vat', { vats: 0 })).text).toBe(
      'Your home has no clone vat, so nobody can beam there. Go there by ship, by ferry or through a door.');
    expect(vatAskView(facts(), 'silent')).toEqual({
      title: 'NO ANSWER', text: "The Den doesn't answer. Try again once a computer that has it is on.", off: true, others: true });
  });

  it('says what the owner of that module asks for it, and what that takes', () => {
    const fee = { net: TESTNET11, key: 'k', amount: 20_000_000_000, owed: 0 };
    const ask = vatAskView(facts(), { ...vat('paid'), fee });
    expect(ask).toEqual({ text: expect.stringMatching(/for your clone\. Its owner asks 0\.02 TXCH for it\. Your wallet pays that once you are there, .* Only the owner can give it back\.$/), off: false, fee });
    const dear = vatAskView(facts(), { ...vat('paid'), unpayable: '0.02 TXCH' });
    expect(dear).toEqual({
      title: "YOU CAN'T PAY THERE",
      text: 'A clone in The Den costs 0.02 TXCH, which no wallet on this computer can pay. You can still go there by ship, by ferry or through a door.',
      off: true, others: true });
  });

  it('has them too while the home takes its time to answer, but not at once', () => {
    const asking = { title: 'ONE MOMENT', text: 'Asking The Den whether its clone vat is ready.', off: true };
    expect(vatAskView(facts(), 'asking')).toEqual(asking);
    expect(vatAskView(facts(), 'asking', true)).toEqual({ ...asking, others: true });
  });

  it('says what stays here, wherever they go, but not where they go nowhere', () => {
    const stays = '12 ice stays here until you come back.';
    expect(vatAskView(facts({ hosted: true }), undefined, false, stays).text).toBe(`You leave this room and wake up in your clone vat in The Den. ${stays}`);
    expect(vatAskView(facts(), undefined, false, stays).text).toMatch(new RegExp(` ${stays}$`));
    for (const its of ['asking', 'silent', vat('paid'), vat('short')] as const) expect(vatAskView(facts(), its, false, stays).text).toMatch(new RegExp(`\\. ${stays}$`));
    for (const f of [facts({ here: true, hosted: true }), facts({ home: null, pass: false }), facts({ pass: false })]) expect(vatAskView(f, undefined, false, stays).text).not.toContain('12 ice');
  });

  it('is as before in the home itself, which takes nothing, and where nothing leads there', () => {
    expect(vatAskView(facts({ here: true }), 'silent')).toEqual(vatAskView(facts({ here: true })));
    expect(vatAskView(facts({ pass: false }), 'silent')).toEqual(vatAskView(facts({ pass: false })));
  });
});

describe('the button and its question, on the phone', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const wiring = main.slice(main.indexOf('document.getElementById("phone-vat-btn")?.addEventListener("click", () => {'), main.indexOf('subscribePasses(paintVatButton);'));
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
    const answer = wiring.slice(wiring.indexOf('for (const yes of'), wiring.indexOf('"vat-ask-list"'));
    const fresh = answer.indexOf('if (!freshTap(e.detail, performance.now(), vatAskedAt)) return;');
    expect(fresh).toBeGreaterThan(0);
    // (With the price that the button had, and no other.)
    expect(answer.indexOf('pays: vatAskPays, at: performance.now() };\n        void backToMyVat(putPhoneAway);')).toBeGreaterThan(fresh);
    expect(main.split('backToMyVat(').length - 1).toBe(3); // STOP LOOKING, YES and the function itself
  });

  it('asks the vats as it opens, and takes a press on one of the others only where that is ready', () => {
    const press = wiring.slice(0, wiring.indexOf('for (const yes of'));
    expect(press.indexOf('askVats();')).toBeGreaterThan(0);
    expect(press.indexOf('askVats();')).toBeLessThan(press.indexOf('showPhoneView("vatask")'));
    expect(main).toContain('if (id !== "vatask") vatAsker.stop();');
    const list = wiring.slice(wiring.indexOf('"vat-ask-list"'));
    const ready = list.indexOf('if (vat.getAttribute("aria-disabled") === "true" || !freshTap(e.detail, performance.now(), vatAskedAt)) return;');
    expect(ready).toBeGreaterThan(0);
    expect(list.indexOf('pays: Number(vat.dataset.pays), at: performance.now() };\n    void goToOtherVat(vat.dataset.room ?? "", putPhoneAway);')).toBeGreaterThan(ready);
    expect(view('phone-app-vat-ask')).toMatch(/id="vat-ask-others" hidden>[\s\S]*id="vat-ask-list"[\s\S]*id="vat-ask-note" hidden>/);
  });

  it('counts a press as fresh only once the page has stood as it is for a moment', () => {
    expect(body('function paintVatPage(')).toContain('if (title.textContent !== says || yes.textContent !== label || yes.dataset.off !== off || yes.hidden !== !!ask.others) vatAskedAt = performance.now();');
    expect(body('function paintOtherVats(')).toContain('if (rows.some(({ roomId, pays }) => pays > (paid.get(roomId) ?? 0))) vatAskedAt = performance.now();');
  });

  it('has the price on YES, and on each of the others', () => {
    const page = body('function paintVatPage(');
    expect(page).toContain('const label = ask.fee ? `YES, PAY ${coinsOf(ask.fee.amount, ask.fee.net)}` : "YES, TAKE ME THERE";');
    expect(page).toContain('vatAskPays = ask.fee?.amount ?? 0;');
    expect(html).toContain('>YES, TAKE ME THERE</button>');
    const others = body('function paintOtherVats(');
    expect(others).toContain('button.dataset.pays = String(pays);');
    expect(others).toContain('document.getElementById("vat-ask-pays")!.hidden = !rows.some(({ pays }) => pays > 0);');
    expect(html).toMatch(/id="vat-ask-pays" hidden>[^<]* Only the owner of that vat can give it back\.</);
  });
});

describe('the line at the clone vats (vatLine.ts), in main.ts and world.ts', () => {
  const world = readFileSync(new URL('./world.ts', import.meta.url), 'utf8');

  it('is asked before every trip into another room, and before the player goes back into the vat at home', () => {
    const trip = body('async function enterRoomFromPass(');
    expect(trip).toMatch(/const turn = roomId \? await turnAtVatOf\(roomId, seed\) : \{\};\s+if \(!turn\) return;\s+if \(turn\.refused\) \{\s+setAccessFeedback\(turn\.refused\);\s+showHint\(turn\.refused, 9000\);[^\n]*\s+return;\s+\}\s+setAccessFeedback\("Entering room…"\);\s+const result = await accessBeamTransport\(/);
    expect(body('async function backToMyVat(')).toContain('if (await turnAtVatHere()) await wakeInThisRoom();');
  });

  it('finds out why there is no clone to be had before it hangs up: a line that is closed says nothing', () => {
    const turn = body('async function turnAtVatOf(');
    expect(turn).toMatch(/let refused = why\(\);\s+if \(refused\) return stay\(refused\);/);
    const again = turn.indexOf('  refused = why();');
    expect(again).toBeGreaterThan(turn.indexOf('await vatTurnComes('));
    expect(turn).toMatch(/const last = answer\(\);\s+await hangUp\(\);/);
    expect(turn.indexOf('const last = answer();')).toBeGreaterThan(again);
  });

  it('🏷️ has what the owner asks signed before the wait, never for more than they said yes to, and sent only once they are there', () => {
    const turn = body('async function turnAtVatOf(');
    const [yes, signs, waits] = ['const most = yesTo(roomId);', 'const unpaid = await pay();', 'await vatTurnComes('].map((part) => turn.indexOf(part));
    expect(yes).toBeGreaterThan(0);
    expect(signs).toBeGreaterThan(yes);
    expect(waits).toBeGreaterThan(signs);
    // Whichever way they stay, it is called off; and so it is where the trip breaks off.
    expect(turn).toMatch(/const stay = async \(refused\?: string\): Promise<VatTurn \| null> => \{\s+if \(buys\) callOff\(buys\);/);
    const waited = turn.slice(waits);
    expect(waited).not.toContain('return null');
    expect(waited).not.toContain('return { refused');
    expect(waited).toMatch(/if \(isPaid && last\.fee\) return \{ isPaid, buys \};\s+if \(buys\) callOff\(buys\);/);
    expect(body('async function signedFor(')).toMatch(/if \(fee\.amount > most\) return \{ refused: dearerWords\(fee, name\) \};\s+const signing = signFor\(/);
    expect(body('async function signedFor(')).toContain('if (!signed || signed === "stopped") void signing.then((late) => { if (isPurchase(late)) callOff(late); });');
    expect(body('async function enterRoomFromPass(')).toMatch(/const result = await accessBeamTransport\(seed, toRoomView\);\s+if \(turn\.buys && result !== "ok"\) callOff\(turn\.buys\);/);
    const tends = body('async function tendClone(');
    expect(tends.indexOf('void payNow(yjsSync.doc, buys)')).toBeGreaterThan(tends.indexOf('if (!took) return;'));
    expect(tends).toMatch(/cloneOwed = null;\s+if \(buys\) callOff\(buys\);/);
    expect(main.split('payNow(').length - 1).toBe(1);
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
