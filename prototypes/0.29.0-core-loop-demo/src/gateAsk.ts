/**
 * 🛂 This player's side of asking for a gate (dockAsks.ts), wherever they do
 * it: ASK TO DOCK in the flight computer's DOCKING app (helmCrtDocking.ts),
 * or a first dock from a ship's door panel that a gate BY PERMISSION turned
 * away (docking.ts dockFirst). Either way it goes to the gate's own room, over
 * gateLink.ts's line to it.
 */

import type * as Y from 'yjs';
import { askForGate, askIn } from './dockAsks';
import { gateAdmits } from './dockRules';
import { gateAccessIn } from './doorPolicy';
import type { GateLink, GateRoom } from './gateLink';
import { getPlayerId, getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { deedOwnerIn, plainOwnerKey } from './roomDeedDoc';
import { isRoomOwner } from './roomOwner';
import { ownValue, readAtlas, type AtlasEntry } from './stationAtlas';

/** What came of asking for a gate. */
export type GateAsked =
  /** Its owner has a day to answer. */
  | 'asked'
  /** The ship may dock there now: the gate is the captain's own to give, or
   *  takes the ship as it is. */
  | 'cleared'
  /** It docks no ship by permission now: closed, or kept for another. */
  | 'shut'
  /** The gate's room did not answer, or did not confirm the ask. */
  | 'unheard';

/** A gate to ask for, and the ship that asks. */
export interface GateToAsk {
  /** The gate's room, and an address that reaches it. */
  roomId: string;
  address: string;
  doorId: string;
  /** The ship's room, wherever its pilot stands by the time it is asked. */
  ship: string;
}

/** A module's name, or '' when this game knows none. Reading the station list
 *  parses all of it: whoever names many reads it once, for all of them. */
export function moduleName(roomId: string, atlas: Readonly<Record<string, AtlasEntry>> = readAtlas()): string {
  const name = ownValue(atlas, roomId)?.name;
  return name && name !== 'Module' ? name : '';
}

/** Does this player own the module `roomId`, whose room this is? By the raw
 *  owner: this is what lets one of the captain's own ships in unasked. */
export function ownsRoomIn(doc: Y.Doc | null, roomId: string): boolean {
  const owner = doc?.getMap('roomInfo').get('owner');
  return !!doc && typeof owner === 'string' && isRoomOwner(owner, {
    playerId: getPlayerId(),
    identityPub: getIdentityPub(),
    deedOwner: deedOwnerIn(doc, roomId),
    companyLetsMe: false,
    ownerHasMyKey: () => plainOwnerKey(doc) === getIdentityPub(),
  });
}

/** Whose ship it is, where that is another player's, and what it is called: 🚕 a player asks for whoever comes to
 *  pick them up (rideGates.ts). */
export interface ShipToAsk {
  pub: string;
  captain: string;
  shipName: string;
}

/** Ask for a gate for this ship, in the gate's own room, by what the gate
 *  says there now. One of this player's own needs nobody else's answer: the
 *  ship is cleared at once. An ask that waits for its answer stands as it is. */
export function leaveAsk(doc: Y.Doc, roomId: string, doorId: string, ship: string, now: number = Date.now(), whose?: ShipToAsk): Exclude<GateAsked, 'unheard'> {
  const { pub, captain, shipName } = whose ?? { pub: getIdentityPub() ?? '', captain: getPlayerName(), shipName: moduleName(ship) };
  const gate = gateAccessIn(doc, doorId, pub || undefined, ship, now);
  if (gateAdmits(gate, ship)) return 'cleared';
  if (gate.access !== 'pass') return 'shut';
  const own = ownsRoomIn(doc, roomId);
  const asked = askIn(doc, doorId, ship, now);
  if (own || !asked || asked.answer !== undefined) {
    askForGate(doc, { doorId, ship, shipName, pub, captain }, now, own);
  }
  return own ? 'cleared' : 'asked';
}

/** Ask for a gate over the line to its room, which is called for this when it
 *  is not up. */
export async function askOverLine(link: GateLink, room: GateRoom, doorId: string, ship: string): Promise<GateAsked> {
  let asked: GateAsked = 'unheard';
  const sent = await link.visit(room, (doc) => {
    asked = leaveAsk(doc, room.roomId, doorId, ship);
    return true;
  });
  return sent ? asked : 'unheard';
}
