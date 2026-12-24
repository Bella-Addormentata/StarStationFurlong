/**
 * 🧰 The small panel beside a machine: what the machine does, how it stands,
 * and buttons, for what is in the player's pack and the like. For the plant rack
 * (plantRackUI.ts) and the electrolysis machine (electrolysisUI.ts); what they
 * say is their own (plantRackPanel.ts, electrolysisPanel.ts).
 */

import type { DeviceUI } from './devices';

const PANEL_CSS = `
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

/** `what`: which button it is, where there are more than one. */
export const panelButton = (text: string, what = ''): string => `<button type="button" data-press="${what}" style="padding:11px 12px; border:1px solid rgba(47,230,160,0.75); border-radius:7px; background:rgba(47,230,160,0.14); color:#F0C060; font-family:inherit; font-size:12px; font-weight:800; cursor:pointer;">${text}</button>`;

export interface MachinePanel {
  id: string;
  /** All of it, as things are now. */
  html(): string;
  /** A button of it was pressed: `what` it is (panelButton). */
  press(what: string): Promise<void>;
}

export function createMachinePanel({ id, html, press }: MachinePanel): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let shown = '';

  const show = (): void => {
    if (!panel) return;
    const next = html();
    if (next === shown) return;
    const on = document.activeElement?.getAttribute('data-press') ?? null;
    shown = next;
    panel.innerHTML = next;
    // Who was on a button by the keyboard is on the new one, or on what is left.
    if (on !== null) (panel.querySelector<HTMLElement>(`[data-press="${on}"]`) ?? panel.querySelector<HTMLElement>('[data-press]'))?.focus({ preventScroll: true });
  };

  return {
    mount(host) {
      panel = document.createElement('div');
      panel.id = id;
      panel.style.cssText = PANEL_CSS;
      panel.addEventListener('click', async (e) => {
        e.stopPropagation();
        const button = (e.target as HTMLElement).closest('[data-press]');
        if (!button) return;
        await press(button.getAttribute('data-press')!);
        show();
      });
      host.appendChild(panel);
      show();
    },
    unmount() {
      panel?.remove();
      panel = null;
      shown = '';
    },
    // (Things go on by themselves, and others bring ice.)
    update: show,
  };
}
