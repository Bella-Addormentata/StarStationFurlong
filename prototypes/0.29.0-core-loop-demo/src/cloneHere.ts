/**
 * 🧬 What a station has for clones (cloneCost.ts), added up from its water (water.ts), CO₂
 * (co2.ts) and hydrogen (hydrogen.ts): the one that the player is on, or one that they are
 * about to beam to, out of the copy that this computer has of a room of it. And the station
 * gives what a clone takes: the one who comes out sees to that, in the room they are in then.
 *
 * What a clone takes of the water is counted under the name of its player's pack, as
 * `took:<pack>.vat` (waterDoc.ts). Of the gases only the latest word on a tank counts
 * (gasWords.ts), so two who come out at the very same moment may use up the gas of one.
 *
 * Pinned by cloneHere.test.ts.
 */

import type * as Y from 'yjs';
import { CLONE_TAKES, cloneTerms, type CloneStores } from './cloneCost';
import type { VatTerms } from './cloneTrip';
import { wholeCo2 } from './co2';
import { co2Here, takeCo2 } from './co2Here';
import { roomStateHere } from './croupier';
import { isOfficialRoom } from './defaultStation';
import { PIPED, type Piped } from './hoseLine';
import { hydrogenHere, takeHydrogen } from './hydrogenHere';
import { airNow, stationHeard } from './airState';
import { getIdentityPub } from './keypair';
import { buildDoc, buildRoomId } from './moduleBuildDoc';
import { keepPack, withPack } from './orePack';
import { pipedWith } from './pipes';
import { cleanPower } from './power';
import { feeOf } from './purchases';
import { airAndPowerAt } from './stationAir';
import { atlasComponent, ownValue, readAtlas, withSharedAtlasOf, type AtlasEntry } from './stationAtlas';
import { clonePaidAt, noteClonePaid } from './vatHistory';
import { shareWater } from './water';
import { noteEmptied, noteLent, noteTook, tookOf, vatsHere, vatsIn, waterOf } from './waterDoc';
import { lentHere, waterBeside, waterHere, waterOwed } from './waterHere';

/** Null while the room, its air or its power is not known yet. (`vats`: those in it. Whoever
 *  asks stands at one, or came out here.) */
export function cloneStoresHere(): CloneStores | null {
  const [co2, hydrogen] = [co2Here(), hydrogenHere()];
  if (!roomStateHere() || co2 === undefined || hydrogen === undefined) return null;
  const { vats, full } = vatsHere();
  return { vats: vats.length, full: full.length, ice: waterHere().forClones, co2: co2 ?? 0, hydrogen: hydrogen ?? 0 };
}

/** 🪢 Which module's tanks a clone in that room gets what it takes from: its own, where a vat is, or
 *  hoses go to one for all that it takes (pipes.ts); or else those of a vat of the station, if there is
 *  one that it has its water from. */
function suppliesOf(atlas: Record<string, AtlasEntry>, roomId: string, ownVats: number): string {
  if (ownVats > 0) return roomId;
  const vats = [...atlasComponent(atlas, roomId)].sort().filter((id) => id !== roomId && (cleanPower(ownValue(atlas, id)?.power)?.vats ?? 0) > 0);
  const near = (...kinds: Piped[]): string | undefined => {
    const groups = kinds.map((kind) => pipedWith(atlas, roomId, kind));
    return vats.find((id) => groups.every((group) => group.includes(id)));
  };
  return near(...PIPED) ? roomId : near('water') ?? vats[0] ?? roomId;
}

/** The same for the station around the room that `doc` is a copy of, where the player isn't. */
export function cloneStoresOf(doc: Y.Doc, roomId: string, now = Date.now(), known = readAtlas()): CloneStores {
  const atlas = withSharedAtlasOf(doc, known, roomId);
  const beside = [...atlasComponent(atlas, roomId)].filter((id) => id !== roomId);
  const { vats, full } = vatsIn(doc);
  const from = suppliesOf(atlas, roomId, vats.length);
  // (How big the room is, and who is in it, matters for its air, not for what is in the tanks.)
  const { air, power } = airAndPowerAt(atlas, from, { cols: 2, rows: 2 }, 0, now);
  // (Of this room's own water its records know more than what the station last heard of it.)
  const here = ownValue(atlas, roomId) ?? { roomId, name: '', doors: {}, lastSeen: 0 };
  const wet = { ...atlas, [roomId]: { ...here, power: { use: 0, make: 0, ...cleanPower(here.power), water: waterOf(doc) } } };
  const water = cleanPower(ownValue(wet, from)?.power)?.water ?? { brought: 0, pools: [] };
  return {
    vats: vats.length + beside.reduce((sum, id) => sum + (cleanPower(atlas[id]?.power)?.vats ?? 0), 0),
    full: full.length,
    ice: shareWater([...waterBeside(wet, from), { roomId: from, water }], from, waterOwed(wet, from)).forClones,
    co2: air?.co2?.hold ? wholeCo2(air.co2.held) : 0,
    hydrogen: power?.hydrogen?.hold ? power.hydrogen.held : 0,
  };
}

/** What a beam to that room comes to for the player, and what there is. 🏷️ Its owner may ask
 *  something of them, but not for one that is free of itself. */
export function beamTerms(doc: Y.Doc, roomId: string, now = Date.now()): VatTerms {
  const stores = cloneStoresOf(doc, roomId, now);
  const terms = cloneTerms({ how: 'beam', official: isOfficialRoom(roomId), paidAt: clonePaidAt(getIdentityPub(), roomId), stores }, now);
  const fee = terms === 'paid' ? feeOf(doc, roomId, 'clone') : undefined;
  return { terms, stores, ...(fee && ('unpayable' in fee ? fee : { fee })) };
}

/** What was given for a clone. `full`: the water in a vat that stood full from before the first
 *  day, and nothing else. */
export interface CloneTook {
  ice: number;
  co2: number;
  hydrogen: number;
  full?: true;
}

/**
 * The player beamed here, and their station gives what the clone takes that they are now: what
 * that was. Null while it is not known yet what there is, or where they are in another room by
 * now. `vat`: the one that they came out of, as far as that is known.
 *
 * Whatever somebody else was faster with it goes without: they are here, and nobody is sent
 * back. What the plants hold is not touched.
 */
export function payForClone(roomId: string, vat: string | null, now = Date.now()): Promise<CloneTook | null> {
  return withPack(() => {
    const stores = (): CloneStores | null => (buildRoomId() === roomId ? cloneStoresHere() : null);
    if (!stores()) return null;
    // (🪢 As of now: somebody may have shut a hose a moment ago.)
    airNow();
    const here = stores();
    if (!here) return null;
    // (🪢 It may be the tanks around a vat elsewhere that it comes out of.)
    const atlas = stationHeard() ?? readAtlas();
    const from = suppliesOf(atlas, roomId, here.vats);
    const has = from === roomId ? here : cloneStoresOf(buildDoc(), roomId, now, atlas);
    noteClonePaid(getIdentityPub(), roomId, now);
    const { full } = vatsHere();
    if (full.length > 0) {
      noteEmptied(vat !== null && full.includes(vat) ? vat : full[0], now);
      return { ice: 0, co2: 0, hydrogen: 0, full: true };
    }
    const ice = Math.min(CLONE_TAKES.ice, has.ice);
    // (A pack that can't be kept has another name each time, which counts as well.)
    const name = `${keepPack() ?? getIdentityPub().slice(0, 16)}.vat`;
    if (ice > 0) {
      const lent = Object.entries(lentHere(atlas, from, ice));
      buildDoc().transact(() => {
        noteTook(name, tookOf(name) + ice);
        for (const [room, units] of lent) noteLent(name, room, units);
      });
    }
    const some = (take: (amount: number, at: number, from: string) => boolean, amount: number): number => (amount > 0 && take(amount, now, from) ? amount : 0);
    return {
      ice,
      co2: some(takeCo2, Math.min(CLONE_TAKES.co2, has.co2)),
      hydrogen: some(takeHydrogen, Math.min(CLONE_TAKES.hydrogen, Math.floor(has.hydrogen))),
    };
  });
}
