// ridesPage.ts: what RIDES says, and which buttons it has.

import { describe, expect, it } from 'vitest';
import type { Fare, Lift, Ride, Stop } from './marketRides';
import type { RideNews } from './ridesHere';
import { OFF_LIFT, OFF_RIDE, OVER_LIFT, OVER_RIDE, askedWords, hereWords, liftKey, nextFare, requestsShown, rideKey, rideWords, ridesPageHtml, type Asked, type Drives, type RidesPage, type Wants } from './ridesPage';

const NOW = new Date(2027, 0, 15, 8, 0).getTime();
const MINUTE = 60_000;
const [ANN, BEN] = ['A'.repeat(43), 'B'.repeat(43)];
const [hub, mill, docks]: Stop[] = [{ at: 'hub', name: 'Hub <1>', slot: 0 }, { at: 'mill', name: 'Mill', slot: 1 }, { at: 'docks', name: 'Docks', slot: 4 }];
const iron = (units: number): Fare => ({ kind: 'iron', units });
const ride = (over: Partial<Ride> = {}): Ride => ({ region: 'planet-sovereign', from: hub, to: mill, friends: false, picked: null, who: ANN, name: 'Ann <3', entry: { id: 'ride-1234567', rev: 1, from: NOW, until: NOW + 57 * MINUTE }, ...over });
const lift = (over: Partial<Lift> = {}): Lift => ({ rider: ANN, ride: 'ride-1234567', from: 'hub', to: 'mill', fare: iron(10), ship: { room: 'ship', name: 'The <Ben>' }, mins: 6, key: 'K'.repeat(43), comes: 0, who: BEN, name: 'Ben <b>', entry: { id: 'lift-1234567', rev: 1, from: NOW, until: NOW + 30 * MINUTE }, ...over });
const wants = (over: Partial<Wants> = {}): Partial<RidesPage> => ({ wants: { from: hub, hasGate: true, stops: [mill, docks], to: null, friends: false, ride: null, picked: null, offers: [], isAt: null, isPaid: false, has: 50, ...over } });
const drives = (over: Partial<Drives> = {}): Partial<RidesPage> => ({ drives: { ship: null, duty: '', fare: iron(10), setsFare: false, requests: [], more: 0, others: [], coming: null, isPaid: false, hasPasses: false, hasPlan: false, ...over } });
const page = (...over: Partial<RidesPage>[]): RidesPage => Object.assign({ now: NOW, region: 'planet-sovereign', board: '', refused: '', sure: '', isFriend: () => false, ...wants(), ...drives() }, ...over);

const words = (...over: Partial<RidesPage>[]): string => ridesPageHtml(page(...over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const half = (which: 'GET A RIDE' | 'DRIVE OTHERS', ...over: Partial<RidesPage>[]): string => {
  const all = words(...over);
  const at = ['🚕 GET A RIDE', '🚖 DRIVE OTHERS'].map((title) => all.indexOf(title)).sort((a, b) => a - b);
  return [all.slice(at[0], at[1]), all.slice(at[1])].find((part) => part.includes(which))!.trim();
};
const buttons = (...over: Partial<RidesPage>[]): string[] => [...ridesPageHtml(page(...over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const hop = (wait: number, flies: number, fuelCost: number) => ({ departAt: NOW + wait * MINUTE, arriveAt: NOW + (wait + flies) * MINUTE, fuelCost });

describe('for whoever wants a ride', () => {
  it('has the stations to choose from, and asks once one is chosen', () => {
    expect(half('GET A RIDE')).toBe('🚕 GET A RIDE Somebody who flies a ship of their own comes for you and takes you there. Where to? Mill Docks FRIENDS ONLY Everybody who is on duty around here can offer to come. You pick one of them, and they get a pass to both stations.');
    expect(buttons()).toEqual(['to:mill', 'to:docks', 'friends']);
    expect(half('GET A RIDE', wants({ to: mill, friends: true }))).toMatch(/Where to\? Mill Docks 1 min in flight\. A ship can leave every 5 min\. FRIENDS ONLY Only your friends see that they can come\. You pick one of them, and they get a pass to both stations\. 🚕 ASK FOR A RIDE TO MILL$/);
    expect(buttons(wants({ to: mill }))).toEqual(['to:mill', 'to:docks', 'friends', 'ask']);
    expect(buttons({ ...wants({ to: mill }), board: 'LOOKING FOR THE BOARD...' })).toEqual(['to:mill', 'to:docks', 'friends']);
  });

  it('says why there is none to be had', () => {
    expect(half('GET A RIDE', wants({ from: null }))).toBe('🚕 GET A RIDE You can ask for a ride once you are at a station.');
    expect(half('GET A RIDE', wants({ hasGate: false }))).toBe('🚕 GET A RIDE No ship can come for you here: Hub &lt;1&gt; has no gate for one that you have a pass to.');
    expect(half('GET A RIDE', wants({ stops: [] }))).toMatch(/^🚕 GET A RIDE You have a pass to no other station around \S.* that has a gate for a ship\.$/);
  });

  it('has who offers to come, and asks once more about somebody who is no friend', () => {
    expect(half('GET A RIDE', wants({ ride: ride() }))).toBe('🚕 GET A RIDE Hub &lt;1&gt; → Mill You asked for that. It stands for 57 min. Nobody has offered to come yet. You will hear of it. TAKE IT BACK');
    expect(half('GET A RIDE', wants({ ride: ride({ friends: true }) }))).toContain('You asked for that, of friends only.');
    const one = wants({ ride: ride(), offers: [lift()] });
    expect(half('GET A RIDE', one)).toContain('57 min. Ben &lt;b&gt; , with The &lt;Ben&gt; For 10 iron ore. There about 6 min after you say yes. GO WITH BEN &lt;B&gt; TAKE IT BACK');
    expect(half('GET A RIDE', one, { isFriend: (key) => key === BEN })).toContain('Ben &lt;b&gt; , a friend of yours, with The');
    expect(half('GET A RIDE', wants({ ride: ride(), offers: [lift({ fare: null, mins: 0 })] }))).toContain('For nothing. They are at your station.');
    const key = `${BEN}:lift-1234567:1`;
    expect([liftKey(lift()), buttons(one)]).toEqual([key, [`pick:${key}`, 'back']]);
    expect(buttons(one, { sure: key })).toEqual([`yes:${key}`, 'no', 'back']);
    expect(half('GET A RIDE', one, { sure: key })).toContain('Ben &lt;b&gt; is not a friend of yours. They get a pass to a module at both of these stations, and keep it. YES, GO WITH BEN &lt;B&gt; NO TAKE IT BACK');
    // Another fare makes it another offer, for whoever has just pressed the button.
    expect(liftKey(lift({ entry: { ...lift().entry, rev: 2 } }))).not.toBe(key);
  });

  it('says who comes, and when', () => {
    const picked = { who: BEN, lift: 'lift-1234567', fare: iron(10) };
    expect(half('GET A RIDE', wants({ ride: ride({ picked }), picked: lift() }))).toMatch(/→ Mill You said yes to Ben &lt;b&gt;\. Their game answers in a moment\. TAKE IT BACK$/);
    expect(half('GET A RIDE', wants({ ride: ride({ picked }) }))).toContain('You said yes to an offer.');
    const on = wants({ ride: ride({ picked }), picked: lift({ comes: 2 }), offers: [lift()] });
    expect(half('GET A RIDE', on)).toMatch(/→ Mill Ben &lt;b&gt; comes for you with The &lt;Ben&gt;, there at about 08:06\. They ask for 10 iron ore\. It goes into the fare box as you come aboard, and Ben &lt;b&gt; gets it as you arrive together\. ✓ WE ARE THERE CALL IT OFF$/);
    expect(half('GET A RIDE', wants({ ride: ride({ picked }), picked: lift({ comes: 2, mins: 0 }) }))).toContain(', and is at your station. They');
    // …until they are there.
    const isAt = (at: Wants['isAt']): string => half('GET A RIDE', wants({ ride: ride({ picked }), picked: lift({ comes: 2 }), isAt: at }));
    expect(isAt({ gate: 2, module: 'The <Hall>' })).toContain('→ Mill Ben &lt;b&gt; is here: The &lt;Ben&gt; is docked at gate 2 of The &lt;Hall&gt;. Go aboard. They ask for 10 iron ore. It');
    expect(isAt({})).toContain('is docked at a gate. Go aboard.');
    expect(isAt('aboard')).toContain('→ Mill You are aboard The &lt;Ben&gt;, with Ben &lt;b&gt;. They ask');
    expect(hereWords(lift(), { gate: 2, module: 'Hall' })).toBe('🚕 Ben <b> is here: The <Ben> is docked at gate 2 of Hall. Go aboard.');
    // …and what they get.
    const fare = (over: Partial<Wants>, what: Partial<Lift> = {}): string => half('GET A RIDE', wants({ ride: ride({ picked }), picked: lift({ comes: 2, ...what }), ...over }));
    expect(fare({ has: 10 })).not.toContain('with you');
    expect(fare({ has: 9 })).toContain('as you arrive together. You have only 9 iron ore with you. ✓');
    expect(fare({ has: 0 })).toContain('as you arrive together. You have none of that with you. ✓');
    expect(fare({ isPaid: true, has: 0 })).toContain('there at about 08:06. 10 iron ore is in the fare box. Ben &lt;b&gt; gets it as you arrive together. ✓');
    expect(fare({ has: 0 }, { fare: null })).toContain('there at about 08:06. They ask for nothing. ✓');
    expect(buttons(on)).toEqual([OVER_RIDE, OFF_RIDE]);
    expect(buttons(on, { sure: OFF_RIDE })).toEqual([`yes:${OFF_RIDE}`, 'no']);
    expect(words(on, { sure: OFF_RIDE })).toContain('Then you don’t go together after all. YES, CALL IT OFF WITH BEN &lt;B&gt; NO');
    expect(buttons(on, { sure: OVER_RIDE })).toEqual([`yes:${OVER_RIDE}`, 'no']);
    expect(words(on, { sure: OVER_RIDE })).toContain('Then your ride together is over, for both of you. YES, WE ARE THERE NO');
    expect(words(wants({ ride: ride({ picked }), picked: lift({ comes: 2 }), isPaid: true }), { sure: OVER_RIDE })).toContain('for both of you. Ben &lt;b&gt; gets the fare. YES');
    // (That is about the other ride.)
    expect(buttons(on, { sure: OFF_LIFT })).toEqual([OVER_RIDE, OFF_RIDE]);
  });
});

describe('for whoever drives', () => {
  const ship = { name: 'The <Ship>', tank: 100, fuel: 0, at: docks };
  const way = { there: hop(4, 1, 33), on: hop(9, 2, 31) };
  const on = (over: Partial<Drives> = {}) => drives({ ship, duty: 'planet-sovereign', ...over });

  it('goes on duty aboard a ship of their own', () => {
    expect(half('DRIVE OTHERS')).toBe('🚖 DRIVE OTHERS Aboard a ship of your own that has an engine, a fuel tank and a helm, you can go on duty here and take others along.');
    expect(half('DRIVE OTHERS', drives({ ship }))).toMatch(/^🚖 DRIVE OTHERS You are aboard The &lt;Ship&gt;\. On duty, you hear of everybody around \S.* who asks for a ride, and can offer to come for them\. GO ON DUTY$/);
    expect(buttons(wants({ stops: [] }), drives({ ship }))).toEqual(['duty']);
  });

  it('has what they ask for, and who wants a ride', () => {
    expect(half('DRIVE OTHERS', on())).toMatch(/^🚖 DRIVE OTHERS You are on duty around \S.*, until you say so or close the game\. GO OFF DUTY For a ride you ask for 10 iron ore ASK FOR SOMETHING ELSE Nobody asks for a ride now\. You will hear of it\.$/);
    expect(half('DRIVE OTHERS', on({ setsFare: true }))).toMatch(/For a ride you ask for 10 iron ore NOTHING IRON ORE .* WILLEMITE −10 −1 \+1 \+10 THAT IS IT Nobody/);
    expect(words(on()).startsWith('🚖 DRIVE OTHERS')).toBe(true);
    expect(words(on(), wants({ ride: ride() })).startsWith('🚕 GET A RIDE')).toBe(true);
    expect(half('DRIVE OTHERS', on({ fare: null, setsFare: true }))).toMatch(/For a ride you ask for nothing NOTHING IRON ORE .* WILLEMITE THAT IS IT Nobody asks/);
    const asks = on({ requests: [{ ride: ride(), offered: null, way }], more: 3 });
    expect(half('DRIVE OTHERS', asks)).toMatch(/ ELSE Ann &lt;3 Hub &lt;1&gt; → Mill To them: leaves in 4 min, 1 min in flight, 33 fuel\. With them: 2 min in flight, 31 fuel\. OFFER TO COME FOR 10 IRON ORE And 3 more\.$/);
    expect(half('DRIVE OTHERS', asks, { isFriend: (key) => key === ANN })).toContain('Ann &lt;3 , a friend of yours');
    expect(rideKey(ride())).toBe(`${ANN}:ride-1234567:1`);
    expect(buttons(asks).slice(0, 3)).toEqual(['duty', 'fares', `offer:${rideKey(ride())}`]);
    expect(half('DRIVE OTHERS', on({ requests: [{ ride: ride(), offered: null, way: { there: null, on: hop(0, 2, 101) } }] }))).toMatch(/To them: you are at their station\. With them: 2 min in flight, 101 fuel\. Your ship has too little fuel for that\. A station fills it up to 100\.$/);
    expect(half('DRIVE OTHERS', on({ requests: [{ ride: ride(), offered: null, way: { there: hop(0, 2, 120), on: hop(5, 1, 20) } }] }))).toMatch(/leaves right away, 2 min in flight, 120 fuel\. With them: 1 min in flight, 20 fuel\. Your ship has too little fuel for that\. A station fills it up to 100\.$/);
    // (With more tanks the station fills no more; what they have aboard counts.)
    const far = { requests: [{ ride: ride(), offered: null, way: { there: null, on: hop(0, 2, 140) } }] };
    expect(half('DRIVE OTHERS', on({ ...far, ship: { name: 'S', tank: 300, fuel: 139, at: hub } }))).toMatch(/A station fills it up to 100\.$/);
    expect(half('DRIVE OTHERS', on({ ...far, ship: { name: 'S', tank: 300, fuel: 140, at: hub } }))).toMatch(/140 fuel\. OFFER TO COME FOR 10 IRON ORE$/);
  });

  it('says what they offered, and has it changed or taken back', () => {
    const offered = (fare: Fare | null) => on({ requests: [{ ride: ride(), offered: lift({ fare }), way }] });
    const [mine, key] = [`unoffer:${liftKey(lift())}`, `offer:${rideKey(ride())}`];
    expect(half('DRIVE OTHERS', offered(iron(10)))).toMatch(/You offered to come for 10 iron ore\. They will say\. TAKE IT BACK$/);
    expect(buttons(offered(iron(10)))).toEqual(expect.arrayContaining([mine]));
    expect(buttons(offered(iron(10)))).not.toContain(key);
    expect(half('DRIVE OTHERS', offered(null))).toMatch(/You offered to come for nothing\. They will say\. OFFER IT FOR 10 IRON ORE INSTEAD TAKE IT BACK$/);
    expect(buttons(offered(null))).toEqual(expect.arrayContaining([key, mine]));
  });

  it('has what else they offered, on duty or not', () => {
    const away = { lift: lift(), ride: ride({ picked: { who: ANN, lift: 'lift-another', fare: null } }) };
    expect(half('DRIVE OTHERS', on({ others: [away] }))).toMatch(/ELSE Nobody asks for a ride now\. You will hear of it\. Ann &lt;3 Hub &lt;1&gt; → Mill You offered to come for 10 iron ore\. They said yes to somebody else\. TAKE IT BACK$/);
    expect(half('DRIVE OTHERS', drives({ others: [{ ...away, ride: ride() }] }))).toMatch(/take others along\. Ann &lt;3 Hub &lt;1&gt; → Mill You offered to come for 10 iron ore\. TAKE IT BACK$/);
    expect(half('DRIVE OTHERS', drives({ others: [{ ...away, ride: ride({ picked: { who: BEN, lift: 'lift-1234567', fare: iron(10) } }) }] }))).toMatch(/for 10 iron ore\. TAKE IT BACK$/);
    expect(words(drives({ others: [{ ...away, ride: null }] }))).toMatch(/^🚖 DRIVE OTHERS .* Somebody You offered to come for 10 iron ore\. TAKE IT BACK/);
    expect(buttons(drives({ others: [away] }), wants({ stops: [] }))).toEqual([`unoffer:${liftKey(lift())}`]);
  });

  it('can offer nothing from elsewhere', () => {
    const requests = [{ ride: ride(), offered: null, way: null }];
    expect(half('DRIVE OTHERS', on({ ship: null, requests }))).toMatch(/ ELSE Go aboard your ship to offer somebody a ride\. Ann &lt;3 Hub &lt;1&gt; → Mill$/);
    expect(half('DRIVE OTHERS', on({ ship: { ...ship, at: null }, requests }))).toMatch(/ ELSE You can offer somebody a ride once your ship is at a station\. Ann &lt;3 Hub &lt;1&gt; → Mill$/);
    expect(half('DRIVE OTHERS', on({ requests }))).toMatch(/→ Mill Your ship can’t get there from here within a day\.$/);
    const late = { ...way, there: hop(1440, 1, 7) };
    expect(half('DRIVE OTHERS', on({ requests: [{ ride: ride(), offered: null, way: late }] }))).toMatch(/Your ship can’t get there from here within a day\.$/);
  });

  it('says whom they come for', () => {
    const coming = { lift: lift({ comes: 2 }), ride: ride() };
    expect(half('DRIVE OTHERS', on({ coming }))).toBe('🚖 DRIVE OTHERS Hub &lt;1&gt; → Mill You come for Ann &lt;3, for 10 iron ore. Fly to Hub &lt;1&gt;, dock, and take them along. The fare box is empty. The fare goes in as Ann &lt;3 comes aboard with it. Their game gives you a pass to both stations as soon as it can. ✓ WE ARE THERE CALL IT OFF');
    expect(half('DRIVE OTHERS', on({ ship: null, coming, hasPasses: true }))).toContain('take them along. You have a pass to both stations. ✓');
    expect(half('DRIVE OTHERS', on({ coming, isPaid: true, hasPasses: true, hasPlan: true }))).toContain('You take Ann &lt;3 along, for 10 iron ore. Fly to Mill, and dock. 10 iron ore is in the fare box. You get it as you arrive together. You have a pass to both stations, and where to fly is under FLIGHT PLANS. ✓');
    expect(half('DRIVE OTHERS', on({ coming: { ...coming, ride: null } }))).toContain('🚖 DRIVE OTHERS You come for them, for 10 iron ore. Fly there, dock');
    expect(half('DRIVE OTHERS', on({ coming: { ...coming, lift: lift({ comes: 2, fare: null }) } }))).not.toContain('fare box');
    // (Whoever isn't on duty any more still comes.)
    expect(words(drives({ coming })).startsWith('🚖 DRIVE OTHERS Hub')).toBe(true);
    expect(buttons(drives({ coming }), wants({ stops: [] }))).toEqual([OVER_LIFT, OFF_LIFT]);
    expect(buttons(drives({ coming }), wants({ stops: [] }), { sure: OFF_LIFT })).toEqual([`yes:${OFF_LIFT}`, 'no']);
    expect(buttons(drives({ coming }), wants({ stops: [] }), { sure: OVER_LIFT })).toEqual([`yes:${OVER_LIFT}`, 'no']);
  });

  it('asks for another fare', () => {
    expect(['1', '10', '-1', '-10'].map((what) => nextFare(iron(10), what)?.units)).toEqual([11, 20, 9, 1]);
    expect([nextFare(iron(45), '10'), nextFare(iron(20), 'ice'), nextFare(null, 'gold'), nextFare(iron(3), 'none'), nextFare(null, '10')]).toEqual([iron(50), { kind: 'ice', units: 20 }, { kind: 'gold', units: 10 }, null, null]);
  });
});

it('has only so many requests at once, and those first that their ship can do', () => {
  const [ship, there] = [{ name: 'S', tank: 100, fuel: 0, at: hub }, hop(1, 1, 30)];
  const all: Asked[] = Array.from({ length: 14 }, (_, i) => ({ ride: ride({ name: `${i}` }), offered: null, way: i % 7 === 0 ? null : { there, on: hop(5, 1, i % 7 === 1 ? 101 : 30) } }));
  const names = (of: readonly Asked[]): string[] => of.map((one) => one.ride.name);
  const { requests, more } = requestsShown(all, ship, NOW);
  expect([names(requests), more]).toEqual([['2', '3', '4', '5', '6', '9', '10', '11', '12', '13', '0', '1'], 2]);
  expect(names(requestsShown(all.map((one, i) => (i === 8 ? { ...one, offered: lift() } : one)), ship, NOW).requests).slice(0, 3)).toEqual(['8', '2', '3']);
  expect(names(requestsShown(all, null, NOW).requests)).toEqual(names(all.slice(0, 12)));
  expect(requestsShown(all.slice(2, 3), ship, NOW)).toEqual({ requests: [all[2]], more: 0 });
});

it('says what the board does, and why nothing came of a button', () => {
  expect(words({ board: 'READING THE BOARD...', refused: 'THAT <OFFER> IS OVER.' })).toMatch(/^READING THE BOARD\.\.\. THAT &lt;OFFER&gt; IS OVER\. 🚕 GET A RIDE/);
});

it('has words for all that is new', () => {
  const [one, name] = [lift({ comes: 2 }), 'Ann'];
  const all: RideNews[] = [{ what: 'offer', lift: one }, { what: 'comes', lift: one }, { what: 'comes', lift: { ...one, mins: 0 } }, { what: 'gone', name }, { what: 'there', name }, { what: 'picked', lift: one, name }, { what: 'off', lift: one, name }, { what: 'late', lift: one, name }, { what: 'other', lift: one, name }];
  expect(all.map(rideWords)).toEqual([
    '🚕 Ben <b> offers to come for you, for 10 iron ore. Look at RIDES in PLANS on your phone.',
    '🚕 Ben <b> comes for you with The <Ben>, there at about 08:06.',
    '🚕 Ben <b> comes for you with The <Ben>, and is at your station.',
    '🚕 Ann can\'t come for you after all. Others can offer again.',
    '🚕 Ann says that your ride is over: you are there.',
    '🚕 Ann takes your offer. Fly there and pick them up: RIDES in PLANS on your phone says where they are.',
    '🚕 Ann called the ride off.',
    '🚕 Your ship can\'t be with Ann in the time that you said any more, so your offer is taken back. You can make another one.',
    '🚕 You don\'t come for Ann any more, as another computer of yours has it.',
  ]);
  const asked = '🚕 Ann <3 asks for a ride from Hub <1> to Mill. Look at RIDES in PLANS on your phone.';
  expect([0, 1, 2, 3].map((n) => askedWords(Array<Ride>(n).fill(ride())))).toEqual([[], [asked], [asked, asked], ['🚕 3 players ask for rides around here. Look at RIDES in PLANS on your phone.']]);
});
