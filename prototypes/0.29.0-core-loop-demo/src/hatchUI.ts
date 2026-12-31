/** 🚪 At an AIRLOCK HATCH: the player works its lever, its valve and the ends of its lines (hatchParts.ts), and goes out through it. What each
 *  of them does is hatchScreen.ts's, airlockHere.ts does it, and outside walkSession.ts does the rest. */

import type { Line } from './airlock';
import { isHatchOpen, letAirIn, pumpOut, setHatch, whyNotPumped } from './airlockHere';
import { digSite } from './digSites';
import { deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { focusRay } from './focusRay';
import { FURNITURE } from './furniture';
import type { HatchPart } from './hatchParts';
import type { FitSaid } from './handFitting';
import type { FindSpot } from './cratesHere';
import { hatchDoes, hatchWords, isFirstPart, paintHatch, type HatchDesk, type HatchView } from './hatchScreen';
import { hatchNow } from './hatchState';
import { inArms } from './orePack';
import { partsUI } from './partsUI';
import { gasIn } from './suitDoc';
import { airAt, suitAt, suitOn } from './suitsHere';
import { readFlightRecord } from './shipDoc';
import { startWalk, type WalkSession } from './walkSession';
import type { Other } from './walkView';

export interface HatchUIDeps {
  itemId: string;
  roomId: string;
  /** What one works it by (hatchBuild.ts). */
  desk: HatchDesk | null;
  /** Who else is out there (World draws them). */
  people(): readonly Other[];
  /** The parts for a module that they have with them out there (handFitting.ts), and 🪢 the hose, for the others to see. */
  fits(said: FitSaid | null): void;
  /** Where a crate finds a place in this room, and may they edit it? */
  find: FindSpot;
  edits(): boolean;
}

/** A ship that isn't in one place, or stands on the moon. (A room that is no ship says that it is docked.) */
const away = (): 'moon' | 'flying' | null => {
  const { status, locationId } = readFlightRecord();
  return status !== 'docked' ? 'flying' : digSite(locationId) === 'moon' ? 'moon' : null;
};

export function createHatchUI({ itemId, roomId, desk, people, fits, find, edits }: HatchUIDeps): DeviceUI {
  let host: HTMLElement | null = null;
  let walk: WalkSession | null = null;
  /** What is clipped to them. Whoever steps back from the hatch hangs it on the pole again. */
  let line: Line = 'free';
  const view = (): HatchView => {
    const [stand, now] = [suitOn(), hatchNow(itemId)];
    // (With the hatch shut or the suit off nothing is.)
    if (!stand || !now.open) line = 'free';
    if (desk) desk.line = line;
    return { ...now, isOutside: false, at: { whyNot: whyNotPumped(), suit: stand === null ? null : { air: line === 'hose' ? Infinity : airAt(stand), gas: gasIn(stand) }, arms: inArms() !== null, away: away(), line } };
  };
  const goOut = (): void => {
    const [stand, hatch] = [suitOn(), FURNITURE.find(({ id }) => id === itemId)];
    if (!host || walk || !stand || !hatch || !isHatchOpen() || inArms() || away()) return;
    const air = airAt(stand);
    stepBack();
    walk = startWalk({ host, roomId, hatch, stand, suit: suitAt(stand), line, air, people, fits, find, edits, tookLine: (one) => { line = one; } });
  };
  const comeIn = (): void => {
    walk?.dispose();
    walk = null;
  };
  const works: Readonly<Record<HatchPart, () => void>> = {
    lever: () => setHatch(!isHatchOpen()),
    valve: () => { if (hatchNow(itemId).phase === 'air' || hatchNow(itemId).phase === 'filling') pumpOut(); else letAirIn(); },
    rope: () => { line = line === 'rope' ? 'free' : 'rope'; },
    hose: () => { line = line === 'hose' ? 'free' : 'hose'; },
    door: goOut,
  };
  const at = partsUI<HatchPart>({
    id: 'hatch-capture',
    label: 'Airlock. Arrow keys go between the lever, the valve, the ends of the tether and the air hose, and the hatch; Enter works what is selected. Escape steps back.',
    strip: 'AIRLOCK · ESC TO STEP BACK',
    parts: () => hatchDoes(view()),
    isFirst: (part) => isFirstPart(view())(part),
    pick: (ray) => desk?.pick(ray),
    point: (part) => desk?.point(part),
    show: () => desk?.screen.paint((c2d) => paintHatch(c2d, view())),
    words: (focus) => hatchWords(view(), focus),
    work: (part) => works[part](),
    ray: focusRay,
    leave: () => deviceFocus.release(),
  });
  const stepUp = (on: HTMLElement): void => {
    if (desk) desk.isUsed = true;
    at.mount(on);
  };
  const stepBack = (): void => {
    at.unmount();
    if (desk) [desk.isUsed, desk.line] = [false, 'free'];
  };
  return {
    mount(on) {
      host = on;
      stepUp(on);
    },
    update(dt) {
      if (!walk) at.update(dt);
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
