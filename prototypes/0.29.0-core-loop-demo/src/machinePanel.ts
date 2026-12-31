/**
 * 🧰 The small panel beside a machine: what the machine does, how it stands,
 * and buttons, for what is in the player's pack and the like. For the plant rack
 * (plantRackUI.ts) and the electrolysis machine (electrolysisUI.ts); what they
 * say is their own (plantRackPanel.ts, electrolysisPanel.ts).
 */

import type { DeviceUI } from './devices';
import { escapeHtml as esc } from './htmlEscape';

export const PANEL_CSS = `
  position:absolute; top:50%; left:24px; transform:translateY(-50%); width:290px; max-width:calc(100vw - 48px); max-height:90vh; overflow-y:auto;
  box-sizing:border-box; padding:18px; display:flex; flex-direction:column; gap:12px; pointer-events:auto;
  background:rgba(4,8,22,0.94); border:1px solid rgba(212,168,75,0.28); border-radius:12px; box-shadow:0 12px 64px rgba(0,0,0,0.9);
  color:#d4a84b; font-family:'SF Mono','Monaco','Consolas',monospace;
`;

export const PANEL_GOOD = 'color:#2fe6a0;';
export const PANEL_BAD = 'color:#ff8a50;';

export const panelTitle = (text: string): string => `<div style="font-size:13px; font-weight:800; letter-spacing:1px; color:#F0C060;">${text}</div>`;

export const panelLine = (text: string, css = 'color:#b8a57a;'): string => `<div style="font-size:11px; line-height:1.5; ${css}">${text}</div>`;

/** A thing with how far along it is, in words and as a bar, 0 to 1. */
export const panelBar = (name: string, says: string, full: number, color: string): string => `<div>
  <div style="display:flex; justify-content:space-between; font-size:11px;"><span>${name}</span><span style="color:#b8a57a;">${says}</span></div>
  <div style="height:6px; margin-top:4px; border-radius:3px; background:rgba(212,168,75,0.14); overflow:hidden;"><div style="height:100%; width:${(100 * full).toFixed(1)}%; background:${color};"></div></div>
</div>`;

/** `what`: which button it is, where there are more than one. (Plain text: it may be a name out
 *  of a room's records, which others write. The words on it are HTML.) */
export const panelButton = (text: string, what = ''): string => `<button type="button" data-press="${esc(what)}" style="padding:11px 12px; border:1px solid rgba(47,230,160,0.75); border-radius:7px; background:rgba(47,230,160,0.14); color:#F0C060; font-family:inherit; font-size:12px; font-weight:800; cursor:pointer;">${text}</button>`;

/** Smaller buttons, side by side. */
export const panelChips = (chips: readonly string[]): string => `<div style="display:flex; flex-wrap:wrap; gap:6px;">${chips.join('')}</div>`;

/** One of them; `on` says whether it is what holds now, where one of them does. */
export const panelChip = (text: string, what: string, on?: boolean, color = '#d4a84b'): string => `<button type="button" data-press="${esc(what)}"${on === undefined ? '' : ` aria-pressed="${on}"`} style="min-height:36px; padding:6px 10px; border:1px solid ${on ? 'rgba(47,230,160,0.9)' : 'rgba(212,168,75,0.4)'}; border-radius:7px; background:${on ? 'rgba(47,230,160,0.18)' : 'rgba(212,168,75,0.08)'}; color:${on ? '#2fe6a0' : color}; font:inherit; font-size:11px; font-weight:800; letter-spacing:0.4px; cursor:pointer;">${text}</button>`;

export interface LivePanel {
  /** All of it, as things are now. */
  html(): string;
  /** A button of it was pressed: `what` it is (panelButton). */
  press(what: string): void | Promise<void>;
  /** The one that has the keys after that, if the one that was pressed is gone and it isn't to be the first. */
  then?(): string;
}

/** Have an element show it, with its buttons. What it gives back brings that up to date,
 *  where there is something new to say. */
export function showLive(host: HTMLElement, { html, press, then }: LivePanel): () => void {
  let shown: string | null = null;
  const show = (): void => {
    const next = html();
    if (next === shown) return;
    const on = host.contains(document.activeElement) ? document.activeElement!.getAttribute('data-press') : null;
    shown = next;
    host.innerHTML = next;
    // Who was on a button by the keyboard is on the new one, or on what is left.
    if (on === null) return;
    const buttons = [...host.querySelectorAll<HTMLElement>('[data-press]')];
    const isCalled = (what?: string) => (button: HTMLElement): boolean => button.getAttribute('data-press') === what;
    (buttons.find(isCalled(on)) ?? buttons.find(isCalled(then?.())) ?? buttons.at(0))?.focus({ preventScroll: true });
  };
  host.addEventListener('click', async (e) => {
    e.stopPropagation();
    const button = (e.target as HTMLElement).closest('[data-press]');
    if (!button) return;
    await press(button.getAttribute('data-press')!);
    show();
  });
  show();
  return show;
}

export function createMachinePanel({ id, ...live }: LivePanel & { id: string }): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let show: (() => void) | null = null;

  return {
    mount(host) {
      panel = document.createElement('div');
      panel.id = id;
      panel.style.cssText = PANEL_CSS;
      host.appendChild(panel);
      show = showLive(panel, live);
    },
    unmount() {
      panel?.remove();
      panel = show = null;
    },
    // (Things go on by themselves, and others bring ice.)
    update: () => show?.(),
  };
}
