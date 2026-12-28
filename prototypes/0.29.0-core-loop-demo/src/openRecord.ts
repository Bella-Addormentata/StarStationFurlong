/**
 * 🔌 A shared record that is no module's own, opened through this computer's node: a chat room
 * (chatRooms.ts), a call (callLink.ts) or the market's board (marketBoard.ts).
 *
 * The node holds a copy of it, and passes on what is written there to every node that is linked in
 * the same record, as it does for a module. It dials those that the `hints` name. A record that is
 * everybody's (`commons`) needs none: its key ships with the game, and the node finds the others that
 * have it open on its list on the DHT (room_list.rs).
 */

import type { RoomBootstrap, RoomMemberHint } from './network/protocol';
import type { NetworkProvider } from './network/NetworkProvider';
import type * as Y from 'yjs';

export interface OpenRecord {
  doc: Y.Doc;
  /** Its link to the node, for the lanes beside the record. */
  provider: NetworkProvider;
  /** Settles if the link drops by itself (the node went away); never for our own close(). */
  lost: Promise<void>;
  close(): Promise<void>;
}

/** Rewrites a bootstrap onto the local node (main.ts resolveBridgeBootstrap). */
export type Resolve = (boot: RoomBootstrap) => Promise<RoomBootstrap>;

export interface RecordAt {
  id: string;
  /** The key that the node goes by. */
  nodeKeyB64: string;
  /** Computers to dial. */
  hints: RoomMemberHint[];
  /** It is everybody's. */
  commons?: boolean;
}

/** How long the node may take to hand over its copy. */
const SYNC_DEADLINE_MS = 8_000;
/** After opening, ask for the others' state again this often for a while, in case the node's report
 *  that a member linked is missed (roomPasses.ts does the same). */
const RESYNC_EVERY_MS = 4_000;
const RESYNC_FOR_MS = 30_000;
/** How long closing it waits for what was written just now to be sent. */
const FLUSH_MS = 1_000;

/** The node's report that it linked a member. */
function bridgeLinked(env: { kind?: string; payload?: string }): boolean {
  if (env.kind !== 'bridge' || typeof env.payload !== 'string') return false;
  try {
    return (JSON.parse(atob(env.payload)) as { status?: unknown } | null)?.status === 'connected';
  } catch {
    return false;
  }
}

export async function openRecord(resolve: Resolve, { id, nodeKeyB64, hints, commons }: RecordAt): Promise<OpenRecord> {
  const boot = await resolve({
    v: 2,
    roomId: id,
    roomKeyB64: nodeKeyB64,
    wtUrl: '',
    certHashesB64: [],
    memberHints: hints.length ? hints : undefined,
    irohNodeId: hints[0]?.irohNodeId,
    irohRelayUrls: hints[0]?.irohRelayUrls,
    irohDirectAddrs: hints[0]?.irohDirectAddrs,
  });
  if (!boot.wtUrl) throw new Error('NO NODE ON THIS COMPUTER');
  const [{ NetworkProvider }, { YjsSync }, { ysyncSigner }] = await Promise.all([
    import('./network/NetworkProvider'),
    import('./network/YjsSync'),
    import('./keypair'),
  ]);
  const provider = new NetworkProvider();
  if (commons) provider.markCommons();
  await provider.connect(boot);
  let sync: InstanceType<typeof YjsSync> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const close = async () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    try {
      // (To stop doesn't wait for that by itself.)
      if (sync) await Promise.race([sync.flush(), new Promise((resolve) => setTimeout(resolve, FLUSH_MS))]);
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
    // The opening ask goes out before the node has dialled anyone, so it reaches nobody, as does
    // what is written before that: ask again once the node says a member linked. That report can
    // come on the provider's stream or on the sync channel.
    const onOther = (env: { kind?: string; room?: string; payload?: string }) => {
      if (bridgeLinked(env)) {
        sync?.markPeerLinked();
        sync?.resync();
      }
    };
    const live = new YjsSync({ roomId: id, channel, ...ysyncSigner(), bootRecord: () => provider.getBootRecord(), onOtherEnvelope: onOther });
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
    // The node's own copy first: nothing is written against an empty record (whoever comes back to a
    // chat would number their messages from 1 again).
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const inTime = await Promise.race([
      live.whenServerSynced.then(() => true),
      new Promise<boolean>((res) => {
        deadline = setTimeout(() => res(false), SYNC_DEADLINE_MS);
      }),
    ]);
    clearTimeout(deadline);
    if (!inTime) throw new Error('THE NODE DID NOT HAND OVER THE ROOM');
    return { doc: live.doc, provider, lost: provider.whenLinkLost(), close };
  } catch (e) {
    await close();
    throw e;
  }
}
