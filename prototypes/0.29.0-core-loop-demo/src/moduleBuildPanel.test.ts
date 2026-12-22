/** 🏗️ What the door panel and a construction robot's console show of a build. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DIMS } from './floorPlanDoc';
import { noMaterials, progressAt, reachOf, type DoorBuild, type Materials, type ModuleBuild } from './moduleBuild';
import { apartNeedsHtml, buildBoxHtml, buildNeedsHtml, jobNeedsHtml, robotBuildHtml, takeApartHtml } from './moduleBuildPanel';
import { apartSteps, buildSteps, moduleBill } from './moduleSize';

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
    expect(none).toContain('The width is for good');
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
    const garden = { name: 'Garden <3', dims: DEFAULT_DIMS, blocked: null };
    const text = words(apartNeedsHtml(room, garden));
    expect(text).toContain('🔧 Garden &lt;3\n, 12 m across, 12 m long');
    expect(text).toContain('Its 24 steel beams, 32 hull plates, 8 insulation blankets and 16 copper pipes come back to this room, and what is inside goes with it.');
    expect(text).toContain('One robot takes 24 min, four take 6.');
    const stays = words(apartNeedsHtml(room, { ...garden, blocked: 'it belongs to Sam' }));
    expect(stays).toContain("It can't be taken apart now: it belongs to Sam.");
    expect(stays).not.toContain('come back to this room');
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
    const lab = { roomId: 'lab"1', name: 'Lab', dims: { cols: 2, rows: 3 }, blocked: null };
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
});
