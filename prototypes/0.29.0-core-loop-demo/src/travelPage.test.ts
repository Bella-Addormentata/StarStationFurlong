/**
 * 🧭 The TRAVEL page (travelPage.ts), and the ways into it (main.ts, a source scan): none of them
 * is there before the day on that a clone takes anything.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TESTNET11 } from './chiaNetwork';
import { paintTravel } from './travelPage';
import type { TravelView } from './travelPlan';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const html = read('../index.html');
const main = read('./main.ts');

/** As much of an element as the page touches. */
class Part {
  children: Part[] = [];
  className = '';
  hidden = false;
  writes = 0;
  attributes = new Map<string, string>();
  private text = '';
  get textContent(): string { return this.text; }
  set textContent(text: string) { this.text = text; this.writes++; }
  get lastElementChild(): Part { return Object.assign(this.children.at(-1)!, { remove: () => { this.children.pop(); } }); }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  append(...more: Part[]): void { this.children.push(...more); }
}

const parts = new Map<string, Part>();
const real = globalThis.document;
beforeAll(() => {
  // (Only what index.html has.)
  for (const [, id] of html.matchAll(/id="(travel-[a-z-]+)"/g)) parts.set(id, new Part());
  globalThis.document = { getElementById: (id: string) => parts.get(id) ?? null, createElement: () => new Part() } as unknown as Document;
});
afterAll(() => { globalThis.document = real; });

const view = (over: Partial<TravelView> = {}): TravelView => ({ name: "Kim's Lab", where: 'Around Mars', note: '', ferries: null, ship: null, taxi: null, clone: null, ...over });
const text = (id: string): string | null => { const part = parts.get(`travel-${id}`)!; return part.hidden ? null : part.textContent; };
const ride = (ferry: string, isPast = false) => ({ ferry, times: 'Leaves at 14:05.', gate: 'Wait at gate 1.', isPast });

describe('the TRAVEL page', () => {
  it('shows each way there, and hides what has nothing to say', () => {
    paintTravel(view());
    expect(['name', 'where', 'note', 'ferries', 'ship', 'clone'].map(text)).toEqual(["Kim's Lab", 'Around Mars', null, null, null, null]);
    paintTravel(view({ note: 'It is docked here.', ferries: { rides: [], none: 'None.' }, ship: { text: '14 fuel.', button: 'plan' }, clone: { text: 'No vat.', button: 'none' } }));
    expect(['note', 'ferry-none', 'ship-text', 'route-btn', 'clone-text', 'clone-btn'].map(text)).toEqual(['It is docked here.', 'None.', '14 fuel.', '🧭 PLAN ROUTE', 'No vat.', null]);
    paintTravel(view({ ship: { text: 'In PLANS.', button: 'planned' }, clone: { text: 'It needs 3 ice.', button: 'off' } }));
    expect(['ferries', 'route-btn', 'clone-text'].map(text)).toEqual([null, '🧭 SHOW IN PLANS', 'It needs 3 ice.']);
    expect([parts.get('travel-taxi')!.hidden, text('taxi-text')]).toEqual([true, null]);
    paintTravel(view({ taxi: 'Others fly there.' }));
    expect([parts.get('travel-taxi')!.hidden, text('taxi-text'), parts.get('travel-taxi-btn')!.hidden]).toEqual([false, 'Others fly there.', false]);
    paintTravel(view({ clone: { text: 'It needs 3 ice.', button: 'off' } }));
    const clone = parts.get('travel-clone-btn')!;
    expect([clone.hidden, clone.attributes.get('aria-disabled')]).toEqual([false, 'true']);
    paintTravel(view({ ship: { text: 'None.', button: 'none' }, clone: { text: 'Ready.', button: 'on' } }));
    expect([text('route-btn'), text('clone-btn'), clone.attributes.get('aria-disabled')]).toEqual([null, '🧬 CLONE THERE', 'false']);
    paintTravel(view({ clone: { text: 'Its owner asks.', button: 'on', fee: { net: TESTNET11, key: 'k', amount: 20_000_000_000, owed: 0 } } }));
    expect(text('clone-btn')).toBe('🧬 CLONE THERE FOR 0.02 TXCH');
  });

  it('keeps a ferry\'s row as the times in it change', () => {
    const list = parts.get('travel-ferry-list')!;
    paintTravel(view({ ferries: { rides: [ride('THE SHUTTLE'), ride('THE NIGHT FERRY', true)], none: '' } }));
    const [first, second] = list.children;
    expect([list.children.length, first.className, second.className, second.children.map((line) => line.textContent)])
      .toEqual([2, 'travel-ride', 'travel-ride is-past', ['THE NIGHT FERRY', 'Leaves at 14:05.', 'Wait at gate 1.']]);
    paintTravel(view({ ferries: { rides: [{ ...ride('THE SHUTTLE'), times: 'Leaves at 14:06.' }], none: '' } }));
    expect([list.children.length, list.children[0] === first, first.children.map((line) => [line.textContent, line.writes])])
      .toEqual([1, true, [['THE SHUTTLE', 1], ['Leaves at 14:06.', 2], ['Wait at gate 1.', 1]]]);
  });
});

describe('the ways into it', () => {
  it('are there from the first day on, and not for a module that is still to be entered first', () => {
    expect(main).toContain('const tripIsPlanned = (roomId: string): boolean => clonesCost() && !mintedRoomIds.has(roomId);');
    // A pasted invite, ENTER, BEAM INTO and a link: every one asks that before it opens a plan.
    const asked = [...main.matchAll(/^.*\bplanTrip\(.*$/gm)].map(([line]) => line.trim());
    expect(asked).toEqual([
      'if (to && tripIsPlanned(to)) planTrip(to, s);',
      'planTrip(result.roomId, raw);',
      'function planTrip(roomId: string, seed: string): void {',
      'if (addPass(seed).ok) planTrip(roomId, seed);',
      'if (isPlanned) return planTrip(e.roomId, e.seed);',
    ]);
    expect(main).toMatch(/if \(tripIsPlanned\(result\.roomId\)\) \{\s*setAccessFeedback\(""\);\s*planTrip\(result\.roomId, raw\);/);
    expect(main).toContain('const isPlanned = tripIsPlanned(e.roomId);');
  });

  it('is a link only for whoever was in a room before: a new player goes where it leads', () => {
    const rule = main.slice(main.indexOf('function isPlannedLink('), main.indexOf('function planLinkedTrip('));
    expect(rule).toContain('return tripIsPlanned(roomId) && !isOfficialRoom(roomId) && last !== null && last.roomId !== roomId;');
    expect(main).toMatch(/if \(imported && isPlannedLink\(imported\.roomId\)\) \{\s*linkedTo = \{ roomId: imported\.roomId, seed: urlSeed \};\s*\} else if \(imported\) \{/);
  });

  it('has ASK FOR A RIDE open RIDES in PLANS, with that station', () => {
    const press = main.slice(main.indexOf('getElementById("travel-taxi-btn")'));
    expect(press.slice(0, press.indexOf('\n  });'))).toMatch(/if \(!travelTo \|\| !travelShown\?\.taxi\) return;\s*const rideTo = rideThere\(travelTarget\(travelTo\.roomId\), travelHereNow\(\)\);\s*if \(rideTo\) \{\s*plansFor = \{ rideTo \};\s*showPhoneView\("plans"\);\s*\} else showHint\(/);
    expect(main).toMatch(/renderPlansApp\(view, plansFor\);\s*plansFor = \{\};/);
    // (SHOW IN PLANS is about a flight plan, whatever else is there.)
    expect(main).toMatch(/button === "planned"\) \{\s*plansFor = \{ plan: true \};\s*return showPhoneView\("plans"\);/);
    // …which is looked after wherever the player is, and brought up to date while it is on screen.
    expect(main).toContain('initRides(ridesHereNow);');
    expect(main).toMatch(/keepPackAppUp\(\);\s*keepPlansAppUp\(\);/);
    // Only the owner of a ship drives others in it, and only one that can fly.
    const reads = main.slice(main.indexOf('function ridesHereNow('), main.indexOf('/** Once a second, and as the module answers.'));
    expect(reads).toContain('world?.dockingSystem?.isRoomOwner() === true && flightCapable(isShipReady())');
    expect(reads).toMatch(/station: stationNow\(\),\s*region: planetForRoom\(roomId\)\.id,\s*ship: isTheirs \? \{ room: roomId,/);
  });

  it('asks the module once more as CLONE THERE is pressed', () => {
    const press = main.slice(main.indexOf('getElementById("travel-clone-btn")'));
    expect(press.slice(0, press.indexOf('});'))).toMatch(/travelShown\?\.clone\?\.button !== "on"[\s\S]*putPhoneAway\(\);\s*saidYes = \{ roomId: travelTo\.roomId, pays: travelShown\.clone\.fee\?\.amount \?\? 0, at: performance\.now\(\) \};\s*void enterRoomFromPass\(travelTo\.seed,/);
    expect(main).toMatch(/view\.clone\?\.fee\?\.amount !== travelShown\?\.clone\?\.fee\?\.amount\) \{\s*travelChangedAt = performance\.now\(\);/);
  });
});
