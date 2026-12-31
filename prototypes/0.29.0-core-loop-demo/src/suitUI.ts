/**
 * 👩‍🚀 At a SUIT STAND: a panel beside it with the parts of the space suit that hangs there, those that the player could hang on, and getting
 * into it. What it says is suitPanel.ts's, and suitsHere.ts and benchHere.ts do it.
 */

import { cargo } from './arms';
import { setDown, type Around } from './armsHere';
import { notDownWords } from './armsBar';
import { hangOn, mayTakeTool, partsToHang, takeOffStand } from './benchHere';
import type { FindSpot } from './cratesHere';
import { boxOf } from './crates';
import { partsOn, standWith } from './cratesDoc';
import type { DeviceUI } from './devices';
import { garmentPicture } from './garmentPicture';
import { hydrogenHere } from './hydrogenHere';
import { createMachinePanel } from './machinePanel';
import { inArms } from './orePack';
import { partIn, type SuitPart } from './suit';
import { gasIn, letsAll, wearerOf } from './suitDoc';
import { hangRefusal, notInWords, suitPanelHtml } from './suitPanel';
import { airAt, fill, fillTakes, getIn, getOut, lend, mayLend, suitAt, whyNotFilled, whyNotIn } from './suitsHere';

export interface SuitUIDeps {
  itemId: string;
  around: Around;
  /** Where a box may stand near it. */
  find: FindSpot;
  /** They got into it: they leave the panel for that. */
  gotIn(): void;
}

export function createSuitUI({ itemId, around, find, gotIn }: SuitUIDeps): DeviceUI {
  let refused = '';
  /** What is in the player's arms, if it is a part of a suit. */
  const carried = (): { part: SuitPart; broken: boolean; box: NonNullable<ReturnType<typeof boxOf>> } | null => {
    const crate = cargo(inArms())?.crate;
    const box = crate ? boxOf(crate) : null;
    const part = partIn(box);
    return part && box ? { part, broken: box.broken === true, box } : null;
  };
  return createMachinePanel({
    id: 'device-suit-stand',
    html() {
      const edits = around.editsRoom();
      const hand = carried();
      return suitPanelHtml({
        on: suitAt(itemId), mayTake: new Set([...partsOn(itemId)].filter(([, crate]) => mayTakeTool(crate, edits)).map(([part]) => part)),
        boxes: [
          ...(hand ? [{ id: '', part: hand.part, broken: hand.broken, garment: hand.box.garment ?? null }] : []),
          ...partsToHang().map(({ crate, part, broken }) => ({ id: crate.id, part, broken, garment: boxOf(crate)?.garment ?? null })),
        ],
        air: airAt(itemId), gas: gasIn(itemId), hydrogen: hydrogenHere() ?? null, fillTakes: fillTakes(itemId),
        wearer: wearerOf(itemId), whyNotIn: whyNotIn(itemId, edits), whyNotFilled: whyNotFilled(itemId, edits),
        lets: letsAll(itemId), mayLend: mayLend(itemId, edits), refused, picture: garmentPicture,
      });
    },
    async press(what) {
      refused = '';
      const edits = around.editsRoom();
      if (what === 'in') {
        const why = getIn(itemId, edits);
        if (why) refused = notInWords(why);
        else gotIn();
      } else if (what === 'out') getOut();
      else if (what === 'fill') fill(itemId, edits);
      else if (what === 'lend') lend(itemId, !letsAll(itemId), edits);
      else if (what.startsWith('off:')) {
        const crate = partsOn(itemId).get(what.slice('off:'.length) as SuitPart);
        const why = crate && standWith(crate) === itemId ? takeOffStand(crate.id, find, edits) : null;
        if (why) refused = `It stays on: ${why}.`;
      } else if (what.startsWith('on:')) {
        let id = what.slice('on:'.length);
        if (!id) {
          // (Out of their arms it is set down beside the stand first.)
          const down = await setDown(find, around);
          if (typeof down === 'string') {
            refused = notDownWords(down);
            return;
          }
          id = down.id;
        }
        const why = await hangOn(id, itemId);
        if (why) refused = hangRefusal(why);
      }
    },
  });
}
