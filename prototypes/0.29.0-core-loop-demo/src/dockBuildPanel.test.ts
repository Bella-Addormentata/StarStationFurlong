/** 🔧 BUILD A ROBOT, on a charging dock's console (dockBuildPanel.ts). */
import { expect, it } from 'vitest';
import { dockBuildHtml, type DockBuild } from './dockBuildPanel';
import { noMaterials } from './moduleBuild';
import { ROBOT } from './recipes';

const MIN = 60_000;
const html = (over: Partial<DockBuild> = {}): string => dockBuildHtml({
  building: [], broken: [], level: 30, tools: new Set(), spare: ROBOT.takes, full: false, fits: true, owner: true, pressedOnce: null, ...over,
}, (s) => s.replace(/"/g, '&quot;'));
const buttons = (text: string): string[] => [...text.matchAll(/data-[a-z-]+/g)].map(([name]) => name);
const words = (text: string): string => text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

it('says what a robot takes of what there is, and for how long, and has a button for it', () => {
  expect(words(html())).toBe('BUILD A ROBOT 🔩 3/3 🛡️ 2/2 🟫 1/1 🟠 4/4 ⏱ 8 min 📈 ASSEMBLY 30 🔧 BUILD A ROBOT It can do any job. Its dock goes on with it when nobody is here.');
  expect(buttons(html())).toEqual(['data-build-robot']);
});

it('📈 is done sooner by who is good at it, and says how often it comes out broken', () => {
  expect(words(html({ level: 100 }))).toContain('⏱ 6 min 📈 ASSEMBLY 100');
  expect(words(html({ level: 12 }))).toMatch(/18 in 100 come out broken as you make them now, and none from ASSEMBLY 30 on\. It grows with what you make\.$/);
});

it('📈 repairs one that came out broken: its owner, or whoever is good at it', () => {
  const broken = [{ id: 'built-a', number: 1, took: ROBOT.takes }];
  const beginner = html({ broken, level: 0 });
  expect(words(beginner)).toMatch(/^⚠️ ROBOT 1 came out broken, and does nothing until it is repaired\. That always works\. To repair it takes 1 steel beam, 1 hull plate and 1 copper pipe of the room’s materials\. Somebody with ASSEMBLY 30 or more repairs it with a single copper pipe\. Yours is 0\. 🔧 REPAIR IT TAKE IT APART BUILD A ROBOT/);
  expect(buttons(beginner)).toEqual(['data-repair-robot', 'data-cancel-robot', 'data-build-robot']);
  expect(words(html({ broken, level: 0, pressedOnce: 'built-a' }))).toContain('PRESS AGAIN: ALL COMES BACK BUT 1 STEEL BEAM, 1 HULL PLATE AND 1 COPPER PIPE');
  const none = html({ broken, level: 0, spare: noMaterials() });
  expect([words(none).includes('and the room is short of 1 steel beam, 1 hull plate and 1 copper pipe.'), buttons(none)]).toEqual([true, ['data-cancel-robot']]);
  // A guest only looks on, unless they are good at it.
  expect([buttons(html({ broken, level: 29, owner: false })), buttons(html({ broken, level: 30, owner: false }))]).toEqual([[], ['data-repair-robot']]);
  expect(words(html({ broken, level: 30, owner: false }))).toMatch(/To repair it takes 1 copper pipe of the room’s materials\. 🔧 REPAIR IT$/);
});

it('has none where there is too little, and says how much is missing and where it comes from', () => {
  const text = html({ spare: { ...noMaterials(), beam: 1, copper: 9 } });
  expect(buttons(text)).toEqual([]);
  expect(words(text)).toContain('The room is short of 2 steel beams, 2 hull plates and 1 insulation blanket for one. A workshop makes them out of ore');
});

it('has none where the dock is full, and says so where the line has no floor for one more', () => {
  const full = html({ full: true, spare: noMaterials() });
  expect(buttons(full)).toEqual([]);
  expect(words(full)).toContain('This dock has all the robots that it takes.');
  const tight = html({ fits: false });
  expect(buttons(tight)).toEqual(['data-build-robot']);
  expect(words(tight)).toContain('There is no floor for one more in line here');
});

it('says how far each is, the one that it is at and those that wait, and calls one off with two presses', () => {
  const building = [{ id: 'built-a', number: 2, part: 0.504, ms: 3.9 * MIN }, { id: 'built-"b', number: 3, part: 0, ms: 12 * MIN }];
  const text = html({ building });
  expect(words(text)).toContain('🔧 ROBOT 2: 50%, ready in 4 min ✕ CANCEL 🔧 ROBOT 3: up next, ready in 12 min ✕ CANCEL');
  expect(buttons(text)).toEqual(['data-cancel-robot', 'data-cancel-robot', 'data-build-robot']);
  expect(text).toContain('data-cancel-robot="built-&quot;b"');
  expect(words(text)).toContain('🔧 BUILD ONE MORE');
  expect(words(html({ building, pressedOnce: 'built-a' }))).toContain('ready in 4 min PRESS AGAIN: ITS MATERIALS COME BACK');
  // It has only begun: no "up next" for the one that the dock is at.
  expect(words(html({ building: [{ id: 'built-a', number: 1, part: 0, ms: 8 * MIN }] }))).toContain('ROBOT 1: 0%, ready in 8 min');
});

it('only has a guest look on', () => {
  expect(html({ owner: false })).toBe('');
  const text = html({ owner: false, building: [{ id: 'built-a', number: 1, part: 0.25, ms: 6 * MIN }] });
  expect([buttons(text), words(text)]).toEqual([[], 'ROBOTS BEING BUILT 🔧 ROBOT 1: 25%, ready in 6 min']);
});
