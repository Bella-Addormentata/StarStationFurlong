/** 🏗️ What the door panel and a construction robot's console show of a build. */
import { describe, expect, it } from 'vitest';
import { moduleBill, noMaterials, progressAt, reachOf, standardSteps, type Materials, type ModuleBuild } from './moduleBuild';
import { buildBoxHtml, buildNeedsHtml, robotBuildHtml } from './moduleBuildPanel';

const mats = (m: Partial<Materials>): Materials => ({ ...noMaterials(), ...m });
const build = (hours: number, over: Partial<ModuleBuild> = {}, name = 'Grand Lobby'): ModuleBuild => ({
  record: {
    roomId: 'module-a', name, doorId: 'east', steps: standardSteps(), startedAt: 0,
    pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=module-a' },
  },
  state: 'working', crew: ['dock-1', 'dock-2'], progress: progressAt(standardSteps(), hours),
  have: moduleBill(), reach: reachOf(standardSteps(), moduleBill()), hours, since: { at: 0, hours }, ...over,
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
    const text = words(buildBoxHtml(build(12, { state: 'materials', crew: [], have, reach: reachOf(standardSteps(), have) })));
    expect(text).toContain('Out of materials. This step needs 8 steel beams and 8 hull plates more.');
    expect(text).toContain('🔩 16/24');
    expect(text).toContain('🛡️ 0/32');
  });

  it("takes a peer's name for a module as text", () => {
    expect(buildBoxHtml(build(1, {}, '<img src=x onerror=alert(1)>'))).not.toContain('<img');
    expect(robotBuildHtml([build(1, {}, '<img src=x>')], 'dock-1', false)).not.toContain('<img');
  });

  it('says before the start what a module takes, and for how long', () => {
    const none = words(buildNeedsHtml({ spare: noMaterials(), robots: [] }));
    expect(none).toContain('One robot takes 48 min, four take 12.');
    expect(none).toContain('No construction robot here yet');
    expect(none).toContain('🔩 0/24');
    const ready = words(buildNeedsHtml({ spare: moduleBill(), robots: ['a', 'b', 'c'] }));
    expect(ready).toContain('3 construction robots here');
    expect(ready).toContain('about 16 min.');
  });
});

describe("a construction robot's console", () => {
  it('lists what the room is building and which one this robot is on', () => {
    const second = { ...build(0, { state: 'queued', crew: [] }, 'Casino') };
    const text = words(robotBuildHtml([build(24), second], 'dock-1', false));
    expect(text).toContain('🏗️ Grand Lobby, 50% · this robot is on it: 2 robots at work, about 12 min to go.');
    expect(text).toContain('🏗️ Casino, 0%: Waiting its turn: the robots are on Grand Lobby.');
    expect(words(robotBuildHtml([build(24)], 'dock-9', false))).not.toContain('this robot is on it');
    expect(words(robotBuildHtml([build(24)], 'dock-9', true))).toContain('This robot is parked');
    expect(words(robotBuildHtml([], 'dock-1', false))).toContain('No module is being built from this room.');
  });
});
