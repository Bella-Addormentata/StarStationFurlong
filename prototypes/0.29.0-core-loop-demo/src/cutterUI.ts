/**
 * ⚙️ At a FABRIC CUTTER: a panel beside it with what it cuts out, or what of the player's waits for that.
 *
 * What it says is cutterPanel.ts's, and sewingHere.ts does it.
 */

import { cutterPanelHtml } from './cutterPanel';
import type { DeviceUI } from './devices';
import { readAllFurniture } from './furnitureDoc';
import { garmentPicture } from './garmentPicture';
import { createMachinePanel } from './machinePanel';
import { nextOf } from './sewing';
import { cuttingAt, sewingAt } from './sewingDoc';
import { letCut, mayCallOffSewing, ownAt, stopCutter } from './sewingHere';

export interface CutterUIDeps {
  itemId: string;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** They go to another device, and leave this one for that. */
  goTo(id: string): void;
}

export function createCutterUI({ itemId, editsRoom, goTo }: CutterUIDeps): DeviceUI {
  return createMachinePanel({
    id: 'device-fabric-cutter',
    html() {
      const here = cuttingAt(itemId);
      const benches = [...readAllFurniture()].filter(([, { kind }]) => kind === 'sewing-bench').map(([id]) => id);
      return cutterPanelHtml({
        on: here?.on ?? null, own: !!here && ownAt(here.bench) !== null, mayStop: !!here && mayCallOffSewing(here.on.sewing, editsRoom()), now: Date.now(), picture: garmentPicture,
        waits: benches.flatMap((bench) => {
          const on = ownAt(bench);
          const next = on && !on.stage.cutter && nextOf(on.sewing, on.stage);
          return next && 'cut' in next && !on.sewing.cut.shape.suit ? [{ bench, on: on! }] : [];
        }),
        bench: benches.find((id) => !sewingAt(id)) ?? null, benches: benches.length,
      });
    },
    async press(what) {
      if (what.startsWith('cut:')) letCut(what.slice('cut:'.length), itemId);
      else if (what.startsWith('go:')) goTo(what.slice('go:'.length));
      else if (what === 'off') {
        const here = cuttingAt(itemId);
        if (here && mayCallOffSewing(here.on.sewing, editsRoom())) stopCutter(here.bench);
      }
    },
  });
}
