/**
 * 🛢️ The hose at a door, on the door's own panel (docking.ts): who may take something out of this
 * module's tanks takes it from the wall, sees what the tanks have on both sides, and sends some over
 * (hoseHere.ts). There is a line to the other room for as long as they hold it.
 *
 * What it says is hosePanel.ts's. Pinned by hoseUI.test.ts.
 */

import { moveRefusal } from './cratePanel';
import { allTanks } from './gasCanHere';
import type { GateLink } from './gateLink';
import { bringOver, isOnItsWay, sendOver, tanksBeyond, type FarSide, type Flow } from './hoseHere';
import { FLOWS, SHARES, hoseHtml, hoseShutHtml, noHoseHtml, sentWords, type HoseState, type Share } from './hosePanel';
import type { LivePanel } from './machinePanel';

/** The module that a door leads to. */
export interface Beyond extends Pick<FarSide, 'roomId' | 'joined'> {
  /** 🪢 It is joined to this one for good, and no hose goes there yet, or one that is shut (pipes.ts). */
  noHose?: 'none' | 'shut';
  /** A pass for its room, as the door has it. */
  address: string;
  name: string;
}

export interface HoseDeps {
  /** What is behind the door whose panel is open; null while none is, or nothing is there. */
  beyond(): Beyond | null;
  editsRoom(): boolean;
  /** Lines to other rooms, for the hose alone. */
  link: Pick<GateLink, 'want' | 'state' | 'doc' | 'write'>;
}

export interface Hose extends LivePanel {
  /** Once a second: see that there is a line for as long as somebody holds it, and that what went
   *  out here got there. */
  tend(): void;
}

export function createHoseUI({ beyond, editsRoom, link }: HoseDeps): Hose {
  /** The room that it reaches into, while the player holds it. */
  let held = '';
  let share: Share = 'all';
  let said: HoseState['said'] = null;
  /** What went out here, while it is not over there yet. */
  let under = '';
  let busy = false;

  /** The other side, while the player holds the hose there and may. */
  const far = (): (Beyond & FarSide) | null => {
    const there = beyond();
    if (!there || there.noHose || there.roomId !== held || !editsRoom()) return null;
    return { ...there, doc: () => link.doc(there.roomId), write: (change) => link.write(there.roomId, change) };
  };
  const putAway = (): void => {
    held = '';
    link.want([]);
  };
  const isThere = (name: string, what: string): HoseState['said'] => ({ text: `${name} has it: ${what}.`, good: true });

  return {
    html() {
      const there = beyond();
      if (!there || !editsRoom()) return '';
      if (there.noHose) return noHoseHtml(there.name, there.noHose === 'shut');
      const on = far();
      if (!on) return hoseShutHtml(there.name);
      const doc = on.doc();
      const state = link.state(on.roomId);
      return hoseHtml({
        name: on.name, joined: on.joined, line: doc ? 'live' : state === 'failed' ? 'failed' : 'opening',
        there: doc && tanksBeyond(on, doc), here: allTanks(), share, said,
      });
    },
    async press(what) {
      const [verb, of, units] = what.split(':');
      if (verb === 'shut') putAway();
      else if (verb === 'open') {
        const there = beyond();
        if (!there || there.noHose || !editsRoom()) return;
        [held, said, under] = [there.roomId, null, ''];
        link.want([there]);
      } else if (verb === 'share') share = SHARES.find((one) => one.share === of)?.share ?? share;
      else if (verb === 'send' && !busy) {
        const [on, flow] = [far(), FLOWS.find((one) => one === of)];
        if (!on || !flow) return;
        busy = true;
        said = null;
        try {
          const sent = await sendOver(flow as Flow, Number(units) || 0, on, () => far() !== null);
          // (Whoever has put it away by then has no use for it.)
          if (held !== on.roomId) return;
          if (typeof sent === 'string') said = { text: moveRefusal(sent), good: false };
          else if (sent.units > 0) {
            const what = sentWords(flow, sent.units);
            said = sent.there ? isThere(on.name, what) : { text: `${what} went out here, and ${on.name} has not said yet that it has it. It gets there as soon as somebody answers, or when you go there.`, good: false };
            under = sent.there ? '' : what;
          }
        } finally {
          busy = false;
        }
      }
    },
    tend() {
      const on = far();
      if (!on) {
        if (held) putAway();
        return;
      }
      link.want([on]);
      if (busy || !on.doc()) return;
      if (isOnItsWay(on)) {
        busy = true;
        void bringOver(on).finally(() => { busy = false; });
      } else if (under) {
        said = isThere(on.name, under);
        under = '';
      }
    },
  };
}
