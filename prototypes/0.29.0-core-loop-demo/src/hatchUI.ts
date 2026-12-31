/** 🚪 At an AIRLOCK HATCH: the screen beside it, and what is on the other side of it. What it shows is hatchScreen.ts's, airlockHere.ts does
 *  it, and outside walkSession.ts does the rest. */

import type { Line } from './airlock';
import { isHatchOpen, letAirIn, pumpOut, whyNotPumped } from './airlockHere';
import { digSite } from './digSites';
import { deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { focusRay } from './focusRay';
import { FURNITURE } from './furniture';
import { hatchButtons, hatchWords, isFirstAct, paintHatch, type HatchAct, type HatchDesk, type HatchView } from './hatchScreen';
import { hatchNow } from './hatchState';
import { inArms } from './orePack';
import { screenUI } from './screenUI';
import { gasIn } from './suitDoc';
import { airAt, suitAt, suitOn } from './suitsHere';
import { readFlightRecord } from './shipDoc';
import { startWalk, type WalkSession } from './walkSession';
import type { Other } from './walkView';

export interface HatchUIDeps {
  itemId: string;
  roomId: string;
  /** Its screen (hatchBuild.ts). */
  desk: HatchDesk | null;
  /** Who else is out there (World draws them). */
  people(): readonly Other[];
}

/** A ship that isn't in one place, or stands on the moon. (A room that is no ship says that it is docked.) */
const away = (): 'moon' | 'flying' | null => {
  const { status, locationId } = readFlightRecord();
  return status !== 'docked' ? 'flying' : digSite(locationId) === 'moon' ? 'moon' : null;
};
/** (What they were on last is what they want again.) */
let line: Line = 'rope';

export function createHatchUI({ itemId, roomId, desk, people }: HatchUIDeps): DeviceUI {
  let host: HTMLElement | null = null;
  let walk: WalkSession | null = null;
  const view = (): HatchView => {
    const stand = suitOn();
    return {
      ...hatchNow(itemId), isOutside: false,
      at: { whyNot: whyNotPumped(), suit: stand === null ? null : { air: airAt(stand), gas: gasIn(stand) }, arms: inArms() !== null, away: away(), line },
    };
  };
  const goOut = (): void => {
    const [stand, hatch] = [suitOn(), FURNITURE.find(({ id }) => id === itemId)];
    if (!host || walk || !stand || !hatch || !isHatchOpen() || inArms() || away()) return;
    const air = airAt(stand);
    stepBack();
    walk = startWalk({ host, roomId, hatch, stand, suit: suitAt(stand), line, air, people, tookLine: (one) => { line = one; } });
  };
  const comeIn = (): void => {
    walk?.dispose();
    walk = null;
  };
  const screen = screenUI<HatchAct>({
    id: 'hatch-capture',
    label: 'Airlock. Arrow keys go between what is on its screen; Enter presses it. Escape steps back.',
    strip: 'CLICK THE SCREEN · ESC TO STEP BACK',
    screen: desk?.screen ?? null,
    buttons: () => hatchButtons(view()),
    isFirst: isFirstAct,
    paint: (c2d, at) => paintHatch(c2d, view(), at),
    words: (focus) => hatchWords(view(), focus),
    press(act) {
      if (act === 'out') pumpOut();
      else if (act === 'in') letAirIn();
      else if (act === 'go') goOut();
      else if (act !== 'home') line = act.slice(5) as Line;
    },
    ray: focusRay,
    leave: () => deviceFocus.release(),
  });
  const stepUp = (on: HTMLElement): void => {
    if (desk) desk.isUsed = true;
    screen.mount(on);
  };
  const stepBack = (): void => {
    screen.unmount();
    if (desk) desk.isUsed = false;
  };
  return {
    mount(on) {
      host = on;
      stepUp(on);
    },
    update(dt) {
      if (!walk) screen.update(dt);
      // (Whoever is outside as the ship leaves is taken along.)
      else if (walk.update(dt) || away()) {
        comeIn();
        if (host) stepUp(host);
      }
    },
    unmount() {
      comeIn();
      stepBack();
      host = null;
    },
  };
}
