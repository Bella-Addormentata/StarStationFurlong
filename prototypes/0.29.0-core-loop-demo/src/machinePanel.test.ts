// machinePanel.ts tests: a button may be called whatever somebody wrote in a room's records, and
// who is on one by the keyboard stays there as the panel is drawn anew.

import { afterEach, expect, it, vi } from 'vitest';
import { panelButton, panelChip, showLive } from './machinePanel';

afterEach(() => vi.unstubAllGlobals());

const odd = `a"b'<c>&`;

it('🧰 has no HTML in what a button is called', () => {
  for (const html of [panelButton('GO', odd), panelChip('GO', odd), panelChip('GO', odd, true)]) {
    expect(html).toContain('data-press="a&quot;b&#39;&lt;c&gt;&amp;"');
  }
});

it('🧰 keeps who is on a button by the keyboard on that one, or else on the first there is', () => {
  let names = ['first', odd];
  const button = (name: string) => ({ name, getAttribute: () => name, focus: () => { page.activeElement = buttons.find((one) => one.name === name)!; } });
  let buttons: ReturnType<typeof button>[] = [];
  const page: { activeElement: (typeof buttons)[number] | null } = { activeElement: null };
  vi.stubGlobal('document', page);
  const host = {
    set innerHTML(_: string) { buttons = names.map(button); },
    addEventListener: () => undefined,
    contains: (part: unknown) => buttons.includes(part as (typeof buttons)[number]),
    querySelectorAll: () => buttons,
  };
  const show = showLive(host as unknown as HTMLElement, { html: () => names.join(), press: () => undefined });
  names = ['other', 'first', odd];
  show();
  expect(page.activeElement).toBeNull();
  page.activeElement = buttons[2];
  names = ['other', odd];
  show();
  expect([page.activeElement, page.activeElement.name]).toEqual([buttons[1], odd]);
  names = ['other'];
  show();
  expect(page.activeElement).toBe(buttons[0]);
  names = [];
  show();
  expect(buttons).toEqual([]);
});
