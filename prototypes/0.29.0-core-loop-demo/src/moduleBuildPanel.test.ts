/** 🏗️ What the door panel and a construction robot's console show of a build. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DIMS } from './floorPlanDoc';
import { cellsOn, type HullPanel } from './hullPanel';
import type { HullTank } from './hullTank';
import { noMaterials, progressAt, reachOf, type DoorBuild, type Materials, type ModuleBuild, type PanelsUp, type TanksUp } from './moduleBuild';
import {
  apartNeedsHtml, buildBoxHtml, buildNeedsHtml, jobNeedsHtml, lengthNeedsHtml, lengthText, robotBuildHtml, takeApartHtml, hullOffHtml, hullText,
  hullUpHtml, vatOfferHtml,
} from './moduleBuildPanel';
import { apartSteps, buildSteps, lengthSteps, moduleBill, hullSteps } from './moduleSize';

const mats = (m: Partial<Materials>): Materials => ({ ...noMaterials(), ...m });
const record = (over: Partial<DoorBuild> = {}): DoorBuild => ({
  kind: 'new', roomId: 'module-a', name: 'Grand Lobby', dims: DEFAULT_DIMS, doorId: 'east', steps: buildSteps(), startedAt: 0,
  pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=module-a' }, ...over,
});
const build = (hours: number, over: Partial<ModuleBuild> = {}, name = 'Grand Lobby'): ModuleBuild => ({
  record: record({ name }),
  state: 'working', crew: ['dock-1', 'dock-2'], progress: progressAt(buildSteps(), hours),
  have: moduleBill(), reach: reachOf(buildSteps(), moduleBill()), hours, since: { at: 0, hours }, ...over,
});
/** The words alone, one line to an element. */
const words = (html: string) => html.replace(/<[^>]*>/g, '\n').replace(/\s*\n\s*/g, '\n').trim();

describe('the door panel', () => {
  it('ticks the steps off and says what the robots are at', () => {
    const text = words(buildBoxHtml(build(16)));
    expect(text).toContain('✓ FRAME');
    expect(text).toContain('▸ RINGS AND FLOOR');
    expect(text).toContain('· HULL AND WIRING');
    expect(text).toContain('· FIT-OUT');
    expect(text).toContain('33%');
    expect(text).toContain('2 robots at work, about 16 min to go.');
    expect(text).toMatch(/🔩 24\/24\n🛡️ 32\/32\n🟫 8\/8\n🟠 16\/16/u);
  });

  it('says what a build is out of', () => {
    const have = mats({ beam: 16 });
    const text = words(buildBoxHtml(build(12, { state: 'materials', crew: [], have, reach: reachOf(buildSteps(), have) })));
    expect(text).toContain('Out of materials. This step needs 8 steel beams and 8 hull plates more.');
    expect(text).toContain('🔩 16/24');
    expect(text).toContain('🛡️ 0/32');
  });

  it('says of a module coming apart what is left to do, and what comes back', () => {
    const steps = apartSteps(DEFAULT_DIMS);
    const text = words(buildBoxHtml(build(12, {
      record: record({ kind: 'apart', steps, back: moduleBill() }), progress: progressAt(steps, 12), have: noMaterials(), reach: reachOf(steps, noMaterials()),
    })));
    expect(text).toContain('🏗️ TAKING Grand Lobby APART');
    expect(text).toContain('✓ FITTINGS OFF');
    expect(text).toContain('▸ HULL OFF');
    expect(text).toContain('50%');
    expect(text).toContain('2 robots at work, about 6 min to go.');
    expect(text).toContain('Comes back to this room at the end: 24 steel beams, 32 hull plates, 8 insulation blankets and 16 copper pipes.');
  });

  it("takes a peer's name for a module as text", () => {
    expect(buildBoxHtml(build(1, {}, '<img src=x onerror=alert(1)>'))).not.toContain('<img');
    expect(robotBuildHtml([build(1, {}, '<img src=x>')], 'dock-1', false)).not.toContain('<img');
  });

  it('says before the start what a module takes, and for how long', () => {
    const none = words(buildNeedsHtml({ spare: noMaterials(), robots: [] }, DEFAULT_DIMS));
    expect(none).toContain('The diameter is for good');
    expect(none).toContain('One robot takes 48 min, four take 12.');
    expect(none).toContain('No construction robot here yet');
    expect(none).toContain('🔩 0/24');
    const ready = words(buildNeedsHtml({ spare: moduleBill(), robots: ['a', 'b', 'c'] }, DEFAULT_DIMS));
    expect(ready).toContain('3 construction robots here');
    expect(ready).toContain('about 16 min.');
    // A larger one takes more of everything.
    const large = words(buildNeedsHtml({ spare: moduleBill(), robots: ['a', 'b', 'c'] }, { cols: 5, rows: 5 }));
    expect(large).toContain('One robot takes 253 min, four take 64.');
    expect(large).toMatch(/🔩 24\/\d{3}/u);
  });

  it('asks for no materials where a job takes none', () => {
    const text = words(jobNeedsHtml({ spare: noMaterials(), robots: ['a'] }, apartSteps(DEFAULT_DIMS)));
    expect(text).toContain('One robot takes 24 min, four take 6.');
    expect(text).not.toMatch(/🔩|before all the materials/u);
  });

  it('says of the module joined there what taking it apart gives back, or why it stays', () => {
    const room = { spare: noMaterials(), robots: ['a', 'b'] };
    const garden = { name: 'Garden <3', dims: DEFAULT_DIMS, outside: [], ice: 0, crated: 0, blocked: null };
    const text = words(apartNeedsHtml(room, garden));
    expect(text).toContain('🔧 Garden &lt;3\n, 12 m across, 12 m long');
    expect(text).toContain('Its 24 steel beams, 32 hull plates, 8 insulation blankets and 16 copper pipes come back to this room, and what is inside goes with it.');
    expect(text).toContain('One robot takes 24 min, four take 6.');
    const stays = words(apartNeedsHtml(room, { ...garden, blocked: 'it belongs to Sam' }));
    expect(stays).toContain("It can't be taken apart now: it belongs to Sam.");
    expect(stays).not.toContain('come back to this room');
    // …and what is on its outside.
    const tank = { side: 'ridge', across: 3, long: 12, along: 0 } as const;
    const fuelled = words(apartNeedsHtml(room, { ...garden, outside: [tank, { ...tank, side: 'floor' }] }));
    expect(fuelled).toContain('Its 32 steel beams, 46 hull plates, 12 insulation blankets and 20 copper pipes come back to this room, those of the 2 fuel tanks on it too, and');
    expect(fuelled).toContain('One robot takes 32 min');
    // …and the water in it.
    expect(words(apartNeedsHtml(room, { ...garden, ice: 1200 })))
      .toContain('and what is inside goes with it. So does the water of the 1,200 ice that went in there, unless that is taken out there first.');
    expect(text).not.toContain('water');
    // …and what is in its crates, which may be somebody else's.
    expect(words(apartNeedsHtml(room, { ...garden, crated: 45 }))).toContain('goes with it. 📦 There is something in crates there: 45 units. Have that taken out first.');
    expect(words(apartNeedsHtml(room, { ...garden, crated: 1 }))).toContain(': 1 unit. Have');
    expect(text).not.toContain('crates');
  });

  it("says what another length of this module takes or gives back, or why it can't have it", () => {
    const room = { spare: mats({ beam: 6 }), robots: ['a', 'b'] };
    const at = (rows: number, blocked: string | null = null) =>
      words(lengthNeedsHtml(room, { dims: { cols: 2, rows: 3 }, to: { cols: 2, rows } }, 'the end with DOOR 3', blocked));
    expect(at(3)).toContain('put 6 m of module in there or take it out');
    const longer = at(5);
    expect(longer).toContain('The cap at the end with DOOR 3 comes off, 12 m of module goes in there, and the cap goes back on.');
    expect(longer).toContain('🔩 6/20');
    expect(longer).toContain('You can start before all the materials are here');
    const shorter = at(2);
    expect(shorter).toContain('6 m of module comes out there');
    expect(shorter).toContain('10 steel beams, 12 hull plates, 4 insulation blankets and 7 copper pipes come back to this room.');
    expect(shorter).not.toContain('before all the materials');
    const blocked = at(2, 'sofa-<b> is in the part that would go: move it first');
    expect(blocked).toContain("That can't be done now: sofa-&lt;b> is in the part that would go: move it first.");
    expect(blocked).not.toMatch(/come back to this room|One robot/);
  });

  it('says which end is off while the robots are at it, and what the length was', () => {
    const [dims, to] = [DEFAULT_DIMS, { cols: 2, rows: 4 }];
    const steps = lengthSteps(dims, to);
    const about = lengthText({ dims, to }, 'the end with <POOL>');
    const text = words(buildBoxHtml(build(4, {
      record: { kind: 'longer', roomId: 'hub', name: 'Hub', dims, to, end: 'y+', steps, startedAt: 0 }, progress: progressAt(steps, 4),
    }), { about }));
    expect(text).toContain('🏗️ MAKING Hub LONGER');
    expect(text).toContain('The cap at the end with &lt;POOL> comes off, and the module gets 24 m long: it was 12 m.');
    expect(text).toMatch(/✓ END CAP OFF\n▸ FRAME\n· FLOOR\n· HULL AND WIRING\n· FIT-OUT\n· END CAP ON/u);
  });

  describe('of fuel tanks outside', () => {
    const tank = (side: HullTank['side'], across = 3, long = 12): HullTank => ({ side, across, long, along: 0 });
    const ROUND = [tank('ridge'), tank('roof-pos'), tank('floor')];
    const room = { spare: noMaterials(), robots: ['a', 'b'] };
    const job = (tanks: HullTank[]): TanksUp => ({
      kind: 'tanks', roomId: 'hub', name: `${tanks.length} fuel tanks`, dims: DEFAULT_DIMS, tanks, steps: hullSteps(tanks), startedAt: 0,
    });

    it('says where they go, by the names the picture has, and what they will hold', () => {
      const about = hullText(job(ROUND), 'the end with <POOL>');
      expect(about).toBe('3 m thick, 12 m long: roof, upper right and underside, as seen from the end with <POOL>. Room for 7,200 units of fuel.');
      const record = job(ROUND);
      const text = words(buildBoxHtml(build(5, { record, progress: progressAt(record.steps, 5) }), { about }));
      expect(text).toContain('🏗️ BUILDING 3 fuel tanks');
      expect(text).toContain('as seen from the end with &lt;POOL>.');
      expect(text).toMatch(/✓ BRACKETS\n▸ SHELL\n· FOIL AND STRAPS\n· PIPES/u);
      expect(hullText(job([tank('ridge', 6, 30), tank('floor')]), 'the bare end'))
        .toBe('6 m thick, 30 m long: roof; 3 m thick, 12 m long: underside, as seen from the bare end. Room for 26,400 units of fuel.');
    });

    it('says what those picked hold and take, or what is in the way of them', () => {
      const up = words(hullUpHtml(room, ROUND, null));
      expect(up).toContain('3 fuel tanks, 3 m thick, 12 m long\n: room for 7,200 units of fuel.');
      expect(up).toContain('🔩 0/12');
      expect(up).toContain('One robot takes 23 min, four take 6.');
      const not = words(hullUpHtml(room, ROUND, 'a <b> is off'));
      expect(not).toContain("That can't be done now: a &lt;b> is off.");
      expect(not).not.toMatch(/One robot|🔩/u);
    });

    it('⚗️ tells those for hydrogen or oxygen alone from the others', () => {
      const four: HullTank[] = [{ ...tank('ridge'), kind: 'hydrogen' }, tank('floor'), { ...tank('wall-neg'), kind: 'oxygen' }, { ...tank('roof-pos'), kind: 'hydrogen' }];
      expect(hullText(job(four), 'the bare end')).toBe('3 m thick, 12 m long, for hydrogen: roof and upper right; 3 m thick, 12 m long: underside; '
        + '3 m thick, 12 m long, for oxygen: left wall, as seen from the bare end. Room for 2,400 units of fuel, 9,600 of hydrogen and 9,600 of oxygen.');
      expect(words(hullUpHtml(room, four, null, 'The module then has <b>.'))).toContain(
        '2 hydrogen tanks, 3 m thick, 12 m long; 1 fuel tank, 3 m thick, 12 m long; 1 oxygen tank, 3 m thick, 12 m long\n'
        + ': room for 2,400 units of fuel, 9,600 of hydrogen and 9,600 of oxygen. The module then has');
      expect(words(hullOffHtml(room, [four[2]], null, 'The module then has less.'))).toContain('1 oxygen tank to come off\n: room for 9,600 units of oxygen less. The module then has less.');
    });

    it('💧 counts what those for water have room for by the ice', () => {
      const water: HullTank = { ...tank('ridge', 6, 30), kind: 'water' };
      expect(hullText(job([water, tank('floor')]), 'the bare end')).toBe('6 m thick, 30 m long, for water: roof; 3 m thick, 12 m long: underside, '
        + 'as seen from the bare end. Room for 2,400 units of fuel and the water of 800 ice.');
      expect(words(hullOffHtml(room, [water], null))).toContain('1 water tank to come off\n: room for the water of 800 ice less.');
    });

    it('🌫️ calls CO₂ by its name', () => {
      const co2: HullTank = { ...tank('ridge', 6, 30), kind: 'co2' };
      expect(hullText(job([co2, tank('floor'), { ...tank('wall-neg'), kind: 'water' }]), 'the bare end')).toBe('6 m thick, 30 m long, for CO₂: roof; '
        + '3 m thick, 12 m long: underside; 3 m thick, 12 m long, for water: left wall, as seen from the bare end. '
        + 'Room for 2,400 units of fuel, the water of 80 ice and 480 CO₂.');
    });

    it('says what comes back of those taken off', () => {
      const off = words(hullOffHtml(room, [tank('ridge')], null));
      expect(off).toContain('1 fuel tank');
      expect(off).toContain('4 steel beams, 7 hull plates, 2 insulation blankets and 2 copper pipes come back to this room');
      expect(off).toContain('One robot takes 4 min');
      expect(words(hullOffHtml(room, [tank('ridge')], 'the route needs it'))).not.toContain('come back');
    });
  });

  it('of solar panels outside says how many square metres of cells there are to be', () => {
    const room = { spare: noMaterials(), robots: ['a', 'b'] };
    const flat = (side: HullPanel['side']): HullPanel => ({ kind: 'flat', side, wide: 3, long: 12, along: 0 });
    const wing: HullPanel = { kind: 'wing', side: 'ridge', wide: 12, long: 18, along: 0 };
    const panels = [flat('roof-neg'), flat('roof-pos'), wing];
    const record: PanelsUp = { kind: 'panels', roomId: 'hub', name: '3 solar panels', dims: DEFAULT_DIMS, panels, steps: hullSteps(panels), startedAt: 0 };
    const about = hullText(record, 'the bare end');
    expect(about).toBe(
      `3 m wide, 12 m long: upper left and upper right; 12 m wide, 18 m long: roof, as seen from the bare end. ${72 + cellsOn(wing)} m² of solar cells.`,
    );
    const text = words(buildBoxHtml(build(1, { record, progress: progressAt(record.steps, 1) }), { about }));
    expect(text).toContain('🏗️ BUILDING 3 solar panels');
    expect(text).toMatch(/▸ MOUNTS\n· FRAMES\n· SOLAR CELLS\n· WIRING/u);
    expect(words(hullUpHtml(room, panels, null))).toContain(
      `2 solar panels, 3 m wide, 12 m long; 1 solar wing, 12 m wide, 18 m long\n: ${72 + cellsOn(wing)} m² of solar cells.`,
    );
    expect(words(hullOffHtml(room, [wing], null))).toContain('1 solar wing to come off');
  });
});

describe("a construction robot's console", () => {
  it('lists what the room is building and which one this robot is on', () => {
    const second = { ...build(0, { state: 'queued', crew: [] }, 'Casino') };
    const text = words(robotBuildHtml([build(24), second], 'dock-1', false));
    expect(text).toContain('🏗️ BUILDING Grand Lobby, 50% · this robot is on it: 2 robots at work, about 12 min to go.');
    expect(text).toContain('🏗️ BUILDING Casino, 0%: Waiting its turn: the robots are on Grand Lobby.');
    expect(words(robotBuildHtml([build(24)], 'dock-9', false))).not.toContain('this robot is on it');
    expect(words(robotBuildHtml([build(24)], 'dock-9', true))).toContain('This robot is parked');
    expect(words(robotBuildHtml([], 'dock-1', false))).toContain('Nothing to build here now.');
  });

  it('offers the modules joined here to be taken apart, and asks once more', () => {
    const lab = { roomId: 'lab"1', name: 'Lab', dims: { cols: 2, rows: 3 }, outside: [], ice: 0, crated: 0, blocked: null };
    const room = { builds: [build(24)], robots: ['a', 'b'] };
    const offer = takeApartHtml(room, [lab, { ...lab, roomId: 'pool', name: 'Pool', blocked: 'it belongs to Sam' }], null);
    expect(words(offer)).toBe([
      '🔧 Lab, 12 m across, 18 m long, about 17 min to take apart.', 'TAKE APART',
      "🔧 Pool, 12 m across, 18 m long: can't be taken apart now, it belongs to Sam.",
    ].join('\n'));
    expect(offer).toContain('data-take-apart="lab&quot;1"');
    const sure = words(takeApartHtml(room, [lab], lab.roomId));
    expect(sure).toContain("It can't be put back afterwards, and what is inside goes with it.");
    expect(sure).toContain('PRESS AGAIN');
    // One the robots are on already has its own line above.
    expect(takeApartHtml(room, [{ ...lab, roomId: 'module-a' }], null)).toBe('');
  });

  it('🧬 offers a clone vat to be built, with what that takes and what there is of it', () => {
    const offer = vatOfferHtml({ robots: ['a', 'b'], spare: mats({ beam: 8, copper: 4 }) });
    expect(words(offer)).toContain('🧬 A clone vat, in this room\nBUILD IT');
    expect(offer).toContain('data-build-vat="one" ');
    expect(words(offer)).toMatch(/🔩 8\/8\n🛡️ 0\/8\n🟫 0\/8\n🟠 4\/16/u);
    expect(words(offer)).toContain('12 min');
  });

  it('🧬 and a quad vat, with what its clones take, and how much it is itself', () => {
    const offer = vatOfferHtml({ robots: ['a', 'b'], spare: mats({ beam: 8, copper: 4 }) });
    const quad = offer.slice(offer.indexOf('data-build-vat="quad" '));
    expect(offer.match(/data-build-vat/g)).toHaveLength(2);
    expect(words(quad)).toContain('Four tanks in a row. A clone takes 1 ice, 1 CO₂ and 2 kWh of hydrogen there, where one out of a clone vat takes 5 ice, 8 CO₂ and 5 kWh of hydrogen. It needs 10 by 2 m of floor and 12 kW.');
    expect(words(quad)).toMatch(/🔩 8\/400\n🛡️ 0\/500\n🟫 0\/300\n🟠 4\/400/u);
    expect(words(quad)).toContain('240 min');
  });
});
