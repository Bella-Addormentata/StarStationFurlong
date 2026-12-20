/**
 * 📞 How calls.ts reaches a room in the game: through this computer's node,
 * the way a chat room is opened (chatRooms.ts openViaNode), with the room's
 * fast lanes (poses on the movement lane, sound on the media lane) handed
 * to the call as well.
 */

import type { CallLink, CallTransport } from './calls';
import type { RoomBootstrap, RoomMemberHint } from './network/protocol';

/** How long the node may take to hand over its copy of a room. */
const SYNC_DEADLINE_MS = 8_000;
/** Ask the room for its state again this often for a while after opening,
 *  in case the node's report that a member linked is missed. */
const RESYNC_EVERY_MS = 4_000;
const RESYNC_FOR_MS = 30_000;

/** The node's report that it linked a member of the room. */
function bridgeLinked(env: { kind?: string; payload?: string }): boolean {
  if (env.kind !== 'bridge' || typeof env.payload !== 'string') return false;
  try {
    return (JSON.parse(atob(env.payload)) as { status?: unknown } | null)?.status === 'connected';
  } catch {
    return false;
  }
}

/** A transport for calls through the local node. `resolve` rewrites a
 *  bootstrap onto it (main.ts resolveBridgeBootstrap). */
export function nodeCallTransport(resolve: (boot: RoomBootstrap) => Promise<RoomBootstrap>): CallTransport {
  return async (roomId: string, nodeKeyB64: string, hints: RoomMemberHint[]): Promise<CallLink> => {
    const imported: RoomBootstrap = {
      v: 2,
      roomId,
      roomKeyB64: nodeKeyB64,
      wtUrl: '',
      certHashesB64: [],
      memberHints: hints.length ? hints : undefined,
      irohNodeId: hints[0]?.irohNodeId,
      irohRelayUrls: hints[0]?.irohRelayUrls,
      irohDirectAddrs: hints[0]?.irohDirectAddrs,
    };
    const boot = await resolve(imported);
    if (!boot.wtUrl) throw new Error('NO NODE ON THIS COMPUTER');
    const [{ NetworkProvider }, { YjsSync }, { ysyncSigner }] = await Promise.all([
      import('./network/NetworkProvider'),
      import('./network/YjsSync'),
      import('./keypair'),
    ]);
    const provider = new NetworkProvider();
    await provider.connect(boot);
    let sync: InstanceType<typeof YjsSync> | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const close = async () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
      try {
        await sync?.stop();
      } catch {
        /* doc may be gone */
      }
      try {
        await provider.disconnect();
      } catch {
        /* transport may be gone */
      }
    };
    try {
      const channel = await provider.openChannel('ysync');
      // A record written before the node dialled anyone reaches nobody: ask
      // (and push) again once the node says a member linked.
      const onOther = (env: { kind?: string; room?: string; payload?: string }) => {
        if (bridgeLinked(env)) {
          sync?.markPeerLinked();
          sync?.resync();
        }
      };
      const live = new YjsSync({ roomId, channel, ...ysyncSigner(), bootRecord: () => provider.getBootRecord(), onOtherEnvelope: onOther });
      sync = live;
      provider.onEnvelope((env: { kind?: string; room?: string; payload?: string }) => {
        if (env.kind === 'ysync') live.ingestEnvelope(env);
        else onOther(env);
      });
      await live.start();
      const started = Date.now();
      timer = setInterval(() => {
        if (Date.now() - started > RESYNC_FOR_MS) {
          if (timer !== null) clearInterval(timer);
          timer = null;
          return;
        }
        live.resync();
      }, RESYNC_EVERY_MS);
      let deadline: ReturnType<typeof setTimeout> | undefined;
      const inTime = await Promise.race([
        live.whenServerSynced.then(() => true),
        new Promise<boolean>((res) => {
          deadline = setTimeout(() => res(false), SYNC_DEADLINE_MS);
        }),
      ]);
      clearTimeout(deadline);
      if (!inTime) throw new Error('THE NODE DID NOT HAND OVER THE ROOM');
      return {
        doc: live.doc,
        sendTick: (b) => provider.sendTick(b),
        onTick: (fn) => provider.onTick(fn),
        sendMedia: (b) => provider.sendMedia(b),
        onMedia: (fn) => provider.onMedia(fn),
        lost: provider.whenLinkLost(),
        close,
      };
    } catch (e) {
      await close();
      throw e;
    }
  };
}
