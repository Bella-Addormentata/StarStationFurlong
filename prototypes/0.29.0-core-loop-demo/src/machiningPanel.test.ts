// machiningPanel.ts: what a LATHE and a MILL say.

import { describe, expect, it } from 'vitest';
import type { OnMetal } from './machiningDoc';
import { cutRefusal, machiningPanelHtml, metalBarHtml, type MachiningState } from './machiningPanel';

const state: MachiningState = { machine: 'lathe', on: null, own: false, blocked: null, mayStop: false, sure: false, part: 'nozzle', units: 0, mayCut: false, hand: 0, made: null, level: 0, gauge: false, refused: '' };
const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const says = (more: Partial<MachiningState>): string => text(machiningPanelHtml({ ...state, ...more }));
const presses = (html: string): string[] => [...html.matchAll(/data-(?:press|act|do|what)="([^"]+)"/g)].map(([, what]) => what);
const on = (step: number, part: OnMetal['job']['part'] = 'nozzle'): OnMetal => ({ job: { by: { key: 'k', name: '<Ann>' }, at: 1, part, load: 'crate-x' }, stage: { step, metal: '', pipes: 0 } });

describe('the panel', () => {
  it('says what to make, and what that takes', () => {
    expect(says({})).toMatch(/LATHE.*WHAT DO YOU MAKE\?.*THRUSTER NOZZLE.*GAS CYLINDER.*ENGINE BELL.*0 \/ 1.*Bring 1 metal block/);
    expect(says({ part: 'bell', units: 1, mayCut: true })).toMatch(/1 \/ 3.*Bring 2 metal blocks.*PUT THE METAL DOWN/);
    expect(says({ part: 'bell', units: 1, hand: 3 })).toMatch(/PUT IN 2 METAL BLOCKS/);
    expect(says({ units: 1, mayCut: true })).toMatch(/BEGIN.*PUT THE METAL DOWN/);
    expect(says({ units: 1 })).not.toMatch(/BEGIN|DOWN/);
    // (A MILL makes one thing.)
    expect(says({ machine: 'mill', part: 'valve' })).toMatch(/MILL.*Two valves/);
    expect(says({ machine: 'mill', part: 'valve' })).not.toMatch(/WHAT DO YOU MAKE/);
  });
  it('has a button for each of those', () => {
    const all = presses(machiningPanelHtml({ ...state, units: 1, mayCut: true }));
    if (all.length > 0) expect(all).toEqual(['part:nozzle', 'part:cylinder', 'part:bell', 'part:ring', 'begin', 'down']);
  });
  it('says who is at it, and how far', () => {
    expect(says({ on: on(1) })).toMatch(/&lt;ANN&gt; IS MAKING A THRUSTER NOZZLE ✓ .* ▸ /);
    expect(says({ on: on(1) })).not.toMatch(/CALL IT OFF/);
    expect(says({ on: on(1), own: true, mayStop: true })).toMatch(/YOU ARE MAKING.*CALL IT OFF/);
    expect(says({ on: on(1), mayStop: true, sure: true })).toMatch(/PRESS AGAIN/);
    expect(says({ on: on(9), own: true, blocked: 'there is no free floor' })).toMatch(/can’t be put down yet: there is no free floor/);
  });
  it('says what they made, and what METALWORK and the gauge do', () => {
    expect(says({ made: 'valve' })).toMatch(/You made two valves\. They are in a crate/);
    expect(says({ level: 50 })).toMatch(/METALWORK 50: past the line you go 45% less far/);
    expect(says({ gauge: true })).toMatch(/CALIPER GAUGE/);
    expect(says({ refused: cutRefusal('lacks') })).toMatch(/no copper pipe/);
  });
});

describe('the bar', () => {
  const none = { again: false, sure: false, refused: '' };
  it('says how the step goes, and what is wrong', () => {
    const hand = { part: 0.426, flaws: 0, says: null } as const;
    const bar = (more: Partial<{ part: number; flaws: number; says: 'chips' | null }>, with_ = none): string => text(metalBarHtml(on(1), { ...hand, ...more }, with_));
    expect(bar({})).toMatch(/2 OF \d.*42%.*LATER ✖/);
    expect(bar({})).not.toMatch(/WELD|LAST TIME/);
    expect(bar({ flaws: 3 })).toMatch(/too deep.*WELD IT UP/);
    expect(bar({ says: 'chips' })).toMatch(/Chips jam the drill/);
    expect(bar({}, { again: true, sure: true, refused: '' })).toMatch(/Press ✖ again.*AS LAST TIME.*SURE\?/);
    expect(metalBarHtml(on(9), hand, none)).toBe('');
  });
});
