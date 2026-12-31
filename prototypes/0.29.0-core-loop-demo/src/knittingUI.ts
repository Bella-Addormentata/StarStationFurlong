/**
 * 🧶 At a KNITTING MACHINE: a panel beside it with the patterns that the player drew, and the four places on the machine
 * itself, where they put yarn on by hand: they click one with a spool in their paws, or one with yarn on it to take that off.
 *
 * What the panel says is knittingPanel.ts's, and knittingHere.ts does it.
 */

import type { FindSpot } from './cratesHere';
import { deviceFocus } from './deviceFocus';
import type { DeviceUI } from './devices';
import { focusRay } from './focusRay';
import { getIdentityPub } from './keypair';
import type { YarnNo } from './knit';
import type { KnitPlaces } from './knitBuild';
import { onMachine } from './knitterState';
import { knittingAt } from './knittingDoc';
import { callOffKnit, knitBlocked, mayCallOffKnit, putSpool, startKnitting, takeSpool } from './knittingHere';
import { knitRefusal, knittingPanelHtml, patternOf, placeRefusal } from './knittingPanel';
import { knitPicture } from './knitPaint';
import { keptKnits } from './knitsHere';
import { createMachinePanel } from './machinePanel';
import { readPack } from './orePack';
import { yarnInPaws, takeInPaws } from './spoolHere';
import { isYarn } from './yarn';

export interface KnittingUIDeps {
  itemId: string;
  /** The places for yarn on the machine that stands there. */
  places: KnitPlaces | null;
  /** May the player edit the room? */
  editsRoom(): boolean;
  /** Free floor near the machine. */
  find: FindSpot;
}

export function createKnittingUI({ itemId, places, editsRoom, find }: KnittingUIDeps): DeviceUI {
  let [refused, sure] = ['', false];
  /** They click a place: what is in their paws goes there, or, with nothing in them or more of the same than there is room
   *  for, what is on it comes off. */
  const click = async (no: YarnNo): Promise<void> => {
    const [hand, there] = [yarnInPaws(), onMachine(itemId).places[no]];
    if (!hand && !there) refused = placeRefusal('none');
    else {
      const why = await (hand ? putSpool(itemId, no, hand, editsRoom()) : takeSpool(itemId, no, editsRoom()));
      refused = why ? placeRefusal(why) : '';
      // (What comes off is in their paws.)
      if (!why && !hand) takeInPaws(there);
    }
  };
  const panel = createMachinePanel({
    id: 'device-knitting-machine',
    html() {
      const on = knittingAt(itemId);
      return knittingPanelHtml({
        on, me: getIdentityPub(), now: Date.now(), blocked: knitBlocked(itemId), mayStop: !!on && mayCallOffKnit(on, editsRoom()), sure,
        kept: on ? [] : keptKnits(), ...onMachine(itemId), hand: yarnInPaws(), pack: readPack(), refused, picture: knitPicture,
      });
    },
    async press(what) {
      const wasSure = sure;
      [refused, sure] = ['', false];
      if (what.startsWith('knit:')) {
        const pattern = patternOf(what.slice('knit:'.length), keptKnits());
        const why = pattern ? await startKnitting(itemId, pattern) : null;
        refused = why ? knitRefusal(why) : '';
      } else if (what.startsWith('place:')) await click(Number(what.slice('place:'.length)) as YarnNo);
      else if (what.startsWith('hold:')) {
        const kind = what.slice('hold:'.length);
        takeInPaws(isYarn(kind) ? kind : null);
      } else if (what === 'off') {
        const on = knittingAt(itemId);
        if (on && wasSure && mayCallOffKnit(on, editsRoom())) callOffKnit(itemId, find);
        else sure = !!on;
      }
    },
  });

  let capture: HTMLDivElement | null = null;
  const under = (e: MouseEvent): YarnNo | null => {
    const ray = knittingAt(itemId) ? null : focusRay(e);
    return ray && places ? places.pick(ray) : null;
  };
  return {
    mount(host) {
      capture = document.createElement('div');
      capture.style.cssText = 'position:absolute; inset:0; pointer-events:auto; background:transparent;';
      capture.addEventListener('pointermove', (e) => {
        const no = under(e);
        capture!.style.cursor = no === null ? 'default' : 'pointer';
        places?.point(no, yarnInPaws());
      });
      capture.addEventListener('click', (e) => {
        e.stopPropagation();
        const no = under(e);
        // (Beside all of them they step back, as at every device.)
        if (no === null) deviceFocus.release();
        else {
          places?.point(null, null);
          void click(no);
        }
      });
      host.append(capture);
      panel.mount(host);
    },
    unmount() {
      places?.point(null, null);
      capture?.remove();
      capture = null;
      panel.unmount();
    },
    update: (dt) => panel.update(dt),
  };
}
