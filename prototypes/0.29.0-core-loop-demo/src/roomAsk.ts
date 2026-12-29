/**
 * 🛰️ When a game that came into a room asks again for what the room holds.
 *
 * A room's name, owner, furniture and docks come with the answer to the
 * game's question (YjsSync SyncStep1), and that question is asked once, as
 * the game comes in: before its node has dialed anybody. So it asks again,
 * often at first. The node says when a computer that it dialed is linked, and
 * the game asks then too (main.ts noteBridgeEnvelope), but one that dials
 * this node says nothing to the game, and a report can be missed.
 *
 * And it goes on for as long as nobody who has the room has answered
 * (routeKeeper.routeRoomReady), if less often. Until then the game may show
 * the room from a copy, this browser's or its node's, but goes by it in
 * nothing that it writes: a ferry somebody boarded while every computer that
 * had been inside it was off stood DELAYED for as long as they stayed aboard,
 * also after its owner was back.
 */

/** The first question after the one the game came in with. */
export const ASK_FIRST_MS = 1_500;
/** From one to the next… */
export const ASK_OFTEN_MS = 2_000;
/** …for so long after the game came in. */
export const ASK_OFTEN_FOR_MS = 30_000;
/** And from then on. Within the minute in which a node takes a page's next
 *  question for one of a page that still waits (ssf-p2p-node PAGE_ASKS_AGAIN). */
export const ASK_SELDOM_MS = 10_000;

/** What the game knows of its room as the next question falls due. */
export interface RoomAsk {
  /** How long ago it came in, ms. */
  since: number;
  /** Somebody who has the room has answered, or it is this computer's own
   *  (routeKeeper.routeRoomReady). */
  arrived: boolean;
  /** An owner is on record in it. */
  hasOwner: boolean;
  /** It was filled from this browser's copy as the game came in. */
  fromCache: boolean;
}

/** Whether to ask now, and after how long to look again (null: never). Pure. */
export function roomAsk({ since, arrived, hasOwner, fromCache }: RoomAsk): { ask: boolean; next: number | null } {
  const often = since < ASK_OFTEN_FOR_MS;
  // What a browser's copy lacks comes from whoever links in all that time.
  if (arrived && hasOwner && !(often && fromCache)) return { ask: false, next: null };
  return { ask: true, next: often ? ASK_OFTEN_MS : ASK_SELDOM_MS };
}
