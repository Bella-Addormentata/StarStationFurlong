/** 🧬🏠 What the clone vat's panel says of the player's home, and which button it has for it (#79). */
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { CloneVatHome } from './devices';
import type { LivePanel } from './machinePanel';

const { createCloneVatUI } = await import('./devices');

/** The panel as it is drawn once: its text, and its buttons' ids. */
function panel(
  home: Partial<Record<'here' | 'picked', boolean>> & { elsewhere?: string } | null, mine = false, stock: LivePanel | null = null,
): { text: string; buttons: string[]; places: string[] } {
  const el = { id: '', innerHTML: '', style: { cssText: '' }, addEventListener: () => {}, querySelector: () => null, remove: () => {} };
  vi.stubGlobal('document', { createElement: () => el });
  const deps: CloneVatHome | null = home && {
    here: () => home.here ?? false,
    picked: () => home.picked ?? false,
    elsewhere: () => home.elsewhere ?? null,
    set: () => {},
    tankPicked: () => {},
  };
  createCloneVatUI({ isMySpawn: () => mine, isEffectiveSpawn: () => false, setMySpawn: () => {}, home: deps, stock })
    .mount({ appendChild: () => {} } as unknown as HTMLElement);
  return {
    text: el.innerHTML.replace(/<[^>]*>/g, '').replace(/\s+/g, ' '),
    buttons: [...el.innerHTML.matchAll(/<button type="button" id="([^"]*)"/g)].map((m) => m[1]),
    places: [...el.innerHTML.matchAll(/<div id="([^"]*)"/g)].map((m) => m[1]),
  };
}

afterAll(() => vi.unstubAllGlobals());

it('🧬 has a place for what there is for clones only from the day on that they take anything', () => {
  expect(panel({}).places).toEqual([]);
  expect(panel({}, false, { html: () => 'Ready for 1 clone', press: () => {} }).places).toEqual(['vat-stock']);
});

describe('the home on the clone vat\'s panel', () => {
  it('is this module, once the player picked it', () => {
    const { text, buttons } = panel({ here: true, picked: true }, true);
    expect(text).toContain('This module is your home: START AT HOME on the loading screen brings you here, and so does BACK TO MY CLONE VAT in the SpacePhone\'s ACCESS.');
    expect(buttons).toEqual(['vat-spawn-toggle']);
  });

  it('is this module before they picked one, and says so: it follows them to their next one', () => {
    const { text, buttons } = panel({ here: true }, true);
    expect(text).toContain('You have not picked a home yet. Until you do, START AT HOME on the loading screen and BACK TO MY CLONE VAT in the SpacePhone\'s ACCESS bring you here');
    expect(text).not.toContain('This module is your home');
    expect(text).toContain('copy a backup');
    // The tank was picked before homes existed; this keeps the module.
    expect(buttons).toEqual(['vat-home-set', 'vat-spawn-toggle']);
    // Without a tank here, WAKE UP HERE does both.
    expect(panel({ here: true }).buttons).toEqual(['vat-spawn-toggle']);
  });

  it('is another module by its name, and this one can be made it', () => {
    const { text, buttons } = panel({ elsewhere: 'The <Den>' }, true);
    expect(text).toContain('Your home is The &lt;Den&gt;.');
    expect(text).not.toContain('copy a backup');
    expect(buttons).toEqual(['vat-home-set', 'vat-spawn-toggle']);
  });

  it('is not spoken of where there is none', () => {
    expect(panel({}).text).not.toMatch(/\bhome\b/i);
    expect(panel(null, true)).toEqual({ text: expect.not.stringMatching(/\bhome\b/i), buttons: ['vat-spawn-toggle'], places: [] });
  });
});
