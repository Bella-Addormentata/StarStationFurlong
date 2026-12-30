/** 🔌 The robots that share a dock, on its console (dockCrewPanel.ts). */
import { expect, it } from 'vitest';
import { dockCrewHtml, type DockCrew } from './dockCrewPanel';
import { MAX_AT_DOCK } from './robotDoc';

const html = (over: Partial<DockCrew> = {}): string => dockCrewHtml({
  robots: [{ id: 'a', does: 'serves' }, { id: 'b', does: 'digs' }], picked: 'b',
  others: [{ id: 'd2', number: 2, robots: 1, ready: 1 }], room: 2, owner: true, pressedOnce: null, ...over,
}, (s) => s.replace(/"/g, '&quot;'));
const buttons = (text: string): string[] => [...text.matchAll(/data-[a-z-]+/g)].map(([name]) => name);

it('has the owner pick a robot, move it, send it away and bring the others', () => {
  expect(buttons(html())).toEqual(['data-pick-robot', 'data-pick-robot', 'data-move-to', 'data-send-away', 'data-bring-all']);
  expect(html()).toMatch(/2 OF 8.*ROBOT 2 TO DOCK 2.*SEND ROBOT 2 AWAY/s);
  expect(html({ pressedOnce: 'b' })).toContain('PRESS AGAIN TO SEND ROBOT 2 AWAY');
  expect(html({ pressedOnce: 'a' })).not.toContain('PRESS AGAIN');
});

it('only has a guest look at them', () => {
  expect(buttons(html({ owner: false }))).toEqual(['data-pick-robot', 'data-pick-robot']);
});

it('says what a dock with one robot is good for, one with none, and one that is full', () => {
  const one = html({ robots: [{ id: 'a', does: 'serves' }], picked: 'a' });
  expect(buttons(one)).toEqual(['data-move-to', 'data-bring-all']);
  expect(one).toContain('Several robots can share a dock');
  expect(html({ robots: [], picked: null })).toMatch(/No robot charges here yet\. Have the dock build one, or bring one over\..*BRING THE OTHER/s);
  expect(html({ robots: [], picked: null, others: [] })).toContain('Have the dock build one.');
  const guest = html({ robots: [], picked: null, owner: false });
  expect([buttons(guest), guest.includes('Have the dock')]).toEqual([[], false]);
  const all = Array.from({ length: MAX_AT_DOCK }, (_, i) => ({ id: `r${i}`, does: '' }));
  expect(buttons(html({ robots: all, picked: 'r0' }))).not.toContain('data-bring-all');
  expect(buttons(html({ others: [{ id: 'd2', number: 2, robots: MAX_AT_DOCK, ready: 1 }] }))).not.toContain('data-move-to');
});

it('tells of a line that has no room for all of them, and escapes what a peer wrote', () => {
  expect(html({ room: 1 })).toContain('room for 1 robot in line');
  expect(html({ robots: [{ id: '"><b>', does: '' }, { id: 'b', does: '' }] })).toContain('data-pick-robot="&quot;><b>"');
});

it('🔧 takes one that was built apart, says who had it built and what comes back, and lets go of none that is not ready', () => {
  const took = { beam: 3, plate: 2, insulation: 1, copper: 4 };
  const robot = (ready: boolean) => ({ id: 'a', does: 'serves', made: { by: '<i>Robin</i>', took, ready } });
  const one = { robots: [robot(true)], picked: 'a' };
  // The only one there can go, as it was built: a dock's own robot has its dock to go with.
  expect(buttons(html(one))).toEqual(['data-move-to', 'data-send-away', 'data-bring-all']);
  expect(html(one)).toContain('Built for <i>Robin</i>. Taken apart, it gives 3 steel beams, 2 hull plates, 1 insulation blanket and 4 copper pipes back to the room.');
  expect(html(one)).toContain('🔧 TAKE THIS ROBOT APART');
  expect(html({ ...one, pressedOnce: 'a' })).toContain('PRESS AGAIN: IT IS GONE, ITS MATERIALS COME BACK');
  const guest = html({ ...one, owner: false });
  expect([buttons(guest), guest.includes('Built for')]).toEqual([[], true]);
  const unready = html({ robots: [robot(false), { id: 'b', does: 'digs' }], picked: 'a', room: 1 });
  expect(buttons(unready)).toEqual(['data-pick-robot', 'data-pick-robot', 'data-bring-all']);
  expect([unready.includes('Built for'), unready.includes('room for 1 robot')], 'it takes no place in line yet').toEqual([false, false]);
  // Those that another dock has yet to finish stay there.
  expect(html({ others: [{ id: 'd2', number: 2, robots: 3, ready: 1 }] })).toContain('BRING THE OTHER ROBOT HERE');
  expect(buttons(html({ others: [{ id: 'd2', number: 2, robots: 3, ready: 0 }] }))).not.toContain('data-bring-all');
});
