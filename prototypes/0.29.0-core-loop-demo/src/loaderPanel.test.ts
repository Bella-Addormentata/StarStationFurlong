// loaderPanel.ts tests: what the console of a loader robot says.

import { expect, it } from 'vitest';
import { loaderConsoleHtml } from './loaderPanel';
import type { LoaderConsole } from './loaderPanel';

const says = (over: Partial<LoaderConsole> = {}): string =>
  loaderConsoleHtml({ parked: false, gates: [2], docks: 1, racks: 3, out: 1, ferries: [], ...over }).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const load = { stay: '1:0', units: 60, limit: 100, full: false };

it('says at which gates it works, and which crates it takes', () => {
  expect(says()).toMatch(/^📦 It waits for a ferry at gate 2\. .* in a rack marked OUT \(1 of 3 here;/);
  expect(says({ gates: [1, 2, 5] })).toContain('at gates 1, 2 and 5.');
});

it('says what it is still missing', () => {
  expect(says({ gates: [] })).toContain('at a gate with AUTO-DOCK FERRIES: turn that on');
  expect(says({ gates: [], docks: 0 })).toContain('there is no dock on this module');
  expect(says({ racks: 0 })).toContain('there is none in this module');
  expect(says({ parked: true })).toMatch(/^⏸ This robot is parked/);
});

it('says how it is with each ferry that is docked here', () => {
  const ferries = [{ name: 'BOAT <b>', gate: 2, load }];
  expect(says({ ferries })).toContain('BOAT &lt;b> at gate 2 has 60 of 100 units aboard.'.replace('&lt;b>', '&lt;b&gt;'));
  expect(says({ ferries: [{ name: 'BOAT', load: { ...load, full: true } }] })).toContain('BOAT has 60 of 100 units aboard, and takes no more.');
  expect(says({ ferries: [{ name: 'BOAT', load: { ...load, lacks: 'here' } }] })).toContain('no free bay for them in a rack here');
  expect(says({ ferries: [{ name: 'BOAT', load: { ...load, lacks: 'aboard' } }] })).toContain('no cargo rack aboard');
  expect(says({ ferries: [{ name: 'BOAT', load: null }] })).toContain('BOAT: nothing to load or unload.');
});
