/** 🚪 At an AIRLOCK HATCH: the panel beside it, and what is on the other side of it. What it says is hatchPanel.ts's, airlockHere.ts does it, and
 *  outside walkSession.ts does the rest. */

import { LINES, airIn, phaseOf, untilDone, type Line } from './airlock';
import { isHatchOpen, letAirIn, lockHere, pumpOut, whyNotPumped } from './airlockHere';
import { digSite } from './digSites';
import type { DeviceUI } from './devices';
import { FURNITURE } from './furniture';
import { hatchPanelHtml } from './hatchPanel';
import { createMachinePanel } from './machinePanel';
import { inArms } from './orePack';
import { gasIn } from './suitDoc';
import { airAt, suitAt, suitOn } from './suitsHere';
import { readFlightRecord } from './shipDoc';
import { startWalk, type WalkSession } from './walkSession';
import type { Other } from './walkView';

export interface HatchUIDeps {
  itemId: string;
  roomId: string;
  /** Who else is out there (World draws them). */
  people(): readonly Other[];
}

/** A ship that isn't in one place, or stands on the moon. (A room that is no ship says that it is docked.) */
const away = (): 'moon' | 'flying' | null => {
  const { status, locationId } = readFlightRecord();
  return status !== 'docked' ? 'flying' : digSite(locationId) === 'moon' ? 'moon' : null;
};
/** (What they went out on last is what they want again.) */
let line: Line = 'rope';

export function createHatchUI({ itemId, roomId, people }: HatchUIDeps): DeviceUI {
  let host: HTMLElement | null = null;
  let walk: WalkSession | null = null;
  const goOut = (): void => {
    const [stand, hatch] = [suitOn(), FURNITURE.find(({ id }) => id === itemId)];
    if (!host || walk || !stand || !hatch || !isHatchOpen() || inArms() || away()) return;
    const air = airAt(stand);
    panel.unmount();
    walk = startWalk({ host, roomId, hatch, stand, suit: suitAt(stand), line, air, people });
  };
  const comeIn = (): void => {
    walk?.dispose();
    walk = null;
  };
  const panel = createMachinePanel({
    id: 'device-airlock-hatch',
    html() {
      const [lock, now, stand] = [lockHere(), Date.now(), suitOn()];
      return hatchPanelHtml({
        phase: phaseOf(lock, now), air: airIn(lock, now), left: untilDone(lock, now), whyNot: whyNotPumped(),
        suit: stand === null ? null : { air: airAt(stand), gas: gasIn(stand) }, arms: inArms() !== null, away: away(), line,
      });
    },
    press(what) {
      if (what === 'out') pumpOut();
      else if (what === 'in') letAirIn();
      else if (what === 'go') goOut();
      else line = LINES.find((one) => what === `line:${one}`) ?? line;
    },
  });
  return {
    mount(on) {
      host = on;
      panel.mount(on);
    },
    update(dt) {
      if (!walk) panel.update?.(dt);
      // (Whoever is outside as the ship leaves is taken along.)
      else if (walk.update(dt) || away()) {
        comeIn();
        if (host) panel.mount(host);
      }
    },
    unmount() {
      comeIn();
      panel.unmount();
      host = null;
    },
  };
}
