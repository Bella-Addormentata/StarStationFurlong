/** 🔌 The robots that share a dock, on its console (dockCrewPanel.ts). */
import { expect, it } from 'vitest';
import { dockCrewHtml, type DockCrew } from './dockCrewPanel';
import { MAX_AT_DOCK } from './robotDoc';

const html = (over: Partial<DockCrew> = {}): string => dockCrewHtml({
  robots: [{ id: 'a', does: 'serves' }, { id: 'b', does: 'digs' }], picked: 'b',
  others: [{ id: 'd2', number: 2, robots: 1 }], room: 2, owner: true, pressedOnce: null, ...over,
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
  expect(html({ robots: [], picked: null })).toContain('No robot charges here now');
  const all = Array.from({ length: MAX_AT_DOCK }, (_, i) => ({ id: `r${i}`, does: '' }));
  expect(buttons(html({ robots: all, picked: 'r0' }))).not.toContain('data-bring-all');
  expect(buttons(html({ others: [{ id: 'd2', number: 2, robots: MAX_AT_DOCK }] }))).not.toContain('data-move-to');
});

it('tells of a line that has no room for all of them, and escapes what a peer wrote', () => {
  expect(html({ room: 1 })).toContain('room for 1 robot in line');
  expect(html({ robots: [{ id: '"><b>', does: '' }, { id: 'b', does: '' }] })).toContain('data-pick-robot="&quot;><b>"');
});
