/**
 * 🌱 At a plant rack: a small panel beside it says what its plants do and how
 * far they have grown, and takes the ice they need out of the player's pack.
 *
 * What it says is plantRackPanel.ts's.
 */

import type { DeviceUI } from './devices';
import { readPack } from './orePack';
import { rackPanelHtml } from './plantRackPanel';
import { ownWater } from './waterDoc';
import { meltIce, waterIn } from './waterHere';
import { meltRefusal } from './waterPanel';

const PANEL_CSS = `
  position:absolute; top:50%; left:24px; transform:translateY(-50%); width:290px; max-width:calc(100vw - 48px); max-height:90vh; overflow-y:auto;
  box-sizing:border-box; padding:18px; display:flex; flex-direction:column; gap:12px; pointer-events:auto;
  background:rgba(4,8,22,0.94); border:1px solid rgba(212,168,75,0.28); border-radius:12px; box-shadow:0 12px 64px rgba(0,0,0,0.9);
  color:#d4a84b; font-family:'SF Mono','Monaco','Consolas',monospace;
`;

export function createPlantRackUI(itemId: string): DeviceUI {
  let panel: HTMLDivElement | null = null;
  let shown = '';
  let refused = '';

  const show = (): void => {
    if (!panel) return;
    const html = rackPanelHtml({ wants: waterIn(itemId)?.wants ?? 0, sown: ownWater().sown.get(itemId), ice: readPack().ice, refused }, Date.now());
    if (html === shown) return;
    const byKey = document.activeElement?.matches('[data-water]') === true;
    shown = html;
    panel.innerHTML = html;
    if (byKey) panel.querySelector<HTMLElement>('[data-water]')?.focus({ preventScroll: true });
  };

  return {
    mount(host) {
      panel = document.createElement('div');
      panel.id = 'device-plant-rack';
      panel.style.cssText = PANEL_CSS;
      panel.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!(e.target as HTMLElement).closest('[data-water]')) return;
        const put = await meltIce(() => waterIn(itemId)?.wants ?? 0);
        refused = typeof put === 'string' ? meltRefusal(put) : '';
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
    // (The plants grow, and others bring ice.)
    update: show,
  };
}
