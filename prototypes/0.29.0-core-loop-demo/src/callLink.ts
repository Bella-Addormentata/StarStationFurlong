/**
 * 📞 How calls.ts reaches a room in the game: through this computer's node,
 * the way a chat room is opened (openRecord.ts), with the room's
 * fast lanes (poses on the movement lane, sound on the media lane) handed
 * to the call as well.
 */

import type { CallLink, CallTransport } from './calls';
import type { RoomMemberHint } from './network/protocol';
import { openRecord, type Resolve } from './openRecord';

/** A transport for calls through the local node. `resolve` rewrites a
 *  bootstrap onto it (main.ts resolveBridgeBootstrap). */
export function nodeCallTransport(resolve: Resolve): CallTransport {
  return async (roomId: string, nodeKeyB64: string, hints: RoomMemberHint[]): Promise<CallLink> => {
    const { doc, provider, lost, close } = await openRecord(resolve, { id: roomId, nodeKeyB64, hints });
    return {
      doc,
      sendTick: (b) => provider.sendTick(b),
      onTick: (fn) => provider.onTick(fn),
      sendMedia: (b) => provider.sendMedia(b),
      onMedia: (fn) => provider.onMedia(fn),
      lost,
      close,
    };
  };
}
