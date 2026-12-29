/**
 * 📮 Sending something from its panel: who asks for it, where it can go, what it is for sale for there, and
 * what whoever takes it there gets, 📋 and who hears of it; at a crate (crateUI.ts) or 🛢️ a gas can
 * (gasCanUI.ts). What those say is cratePanel.ts's, and deliverHere.ts does it.
 */

import { moveRefusal, type Sending } from './cratePanel';
import { isCan, type Crate, type Place } from './crates';
import { crateOf } from './cratesDoc';
import { isMine, payFor } from './cratesHere';
import { askedAt, goesFor, sendWithPrice } from './deliverHere';
import { payWithCan } from './gasCanHere';
import { listOf, setOnList } from './jobsHere';
import { asOreCount, noOre, type OreCount } from './ore';

/** So long what others ask for stays the same, ms: a panel asks in every frame. */
const LOOK_MS = 1000;
/** So many who ask are on a panel. */
const MOST_ASKED = 4;

/** `stops`: those to pick from where it goes. `left`: units that the ship around it can still carry. */
export function sendingAt(itemId: string, { stops, left }: { stops(): readonly Place[]; left(): number }) {
  let looked = { at: -Infinity, asked: [] as ReturnType<typeof askedAt>, sells: [] as ReturnType<typeof goesFor>, list: 'off' as Sending['list'] };
  let refused = '';
  const look = (crate: Crate, now = performance.now()): typeof looked => {
    if (now - looked.at >= LOOK_MS) looked = { at: now, asked: isMine(crate) ? askedAt(crate).slice(0, MOST_ASKED) : [], sells: isMine(crate) ? goesFor(crate) : [], list: listOf(crate) };
    return looked;
  };
  const state = (crate: Crate): Sending => {
    const { asked, sells, list } = look(crate);
    const calls = stops();
    const others = asked.map(({ place }) => place).filter(({ room }, i, all) => !calls.some((stop) => stop.room === room) && all.findIndex((one) => one.room === room) === i);
    return { stops: [...calls, ...others], calls: calls.map(({ room }) => room), asked, sells, list };
  };
  const pay = async (pays: OreCount): Promise<void> => {
    if (!isCan(itemId)) return payFor(itemId, pays);
    const why = await payWithCan(itemId, pays, left);
    if (why) refused = why === 'coming' || why === 'unsaved' ? moveRefusal(why) : NOT_PAID[why];
  };
  return {
    refused: (): string => refused,
    state,
    /** A button was pressed. (It may be none of these.) */
    async press(what: string): Promise<void> {
      const [verb, of, n] = what.split(':');
      refused = '';
      if (verb === 'pay' || verb === 'list') looked.at = -Infinity;
      if (verb === 'list') return setOnList(itemId, of === 'on');
      if (verb === 'pay') return pay(asOreCount({ [of]: Number(n) }) ?? noOre());
      const [crate, room] = [crateOf(itemId), what.slice('send:'.length)];
      if (!crate || verb !== 'send') return;
      const place = room === '' ? null : state(crate).stops.find((one) => one.room === room);
      if (place === undefined) return;
      const why = sendWithPrice(itemId, place);
      if (why) refused = `It goes along without its price, as MARKET says: ${why}`;
      looked.at = -Infinity;
      // (Nobody is to bring it any more: what they would have got is the owner's again.)
      if (place === null && isCan(itemId)) await pay(noOre());
    },
  };
}

/** Why what whoever takes a gas can along gets is not what the player pressed. */
const NOT_PAID = {
  gone: 'There is not that much in your pack any more.',
  full: 'Your pack has no room for what goes along with it now.',
  load: 'The ship can carry no more.',
} as const;
