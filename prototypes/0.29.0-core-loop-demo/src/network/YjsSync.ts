/**
 * YjsSync — room-state sync skeleton (Sprint 3–4 implements this).
 *
 * Rules this class enforces (v006 §8.1/§8.4, Phase 1 Task 3.3):
 *  - State-vector re-handshake: SyncStep1 both ways on EVERY (re)connect —
 *    never blind incremental streaming (the node's yrs host answers SyncStep2).
 *  - Awareness = DISCRETE presence only (join/leave, name, typing/speaking).
 *    Positions ride NetworkProvider.sendTick(), never Awareness, never the doc.
 *  - Signed-delta seam: every state-mutating message goes out in an
 *    SsfEnvelope with sig; the node verifies BEFORE applying (v005 §12.4).
 *  - Chat is session-capped demo storage behind ChatProvider ('yjs-demo').
 */
/**
 * YjsSync — room-state sync (Sprint 3 implements this).
 *
 * Rules this class enforces (v006 §8.1/§8.4, Phase 1 Task 3.3):
 *  - State-vector re-handshake: SyncStep1 both ways on EVERY (re)connect —
 *    never blind incremental streaming (the node's yrs host answers SyncStep2).
 *  - Awareness = DISCRETE presence only (join/leave, name, typing/speaking).
 *    Positions ride NetworkProvider.sendTick(), never Awareness, never the doc.
 *  - Signed-delta seam: every state-mutating message goes out in an
 *    SsfEnvelope with sig; the node verifies BEFORE applying (v005 §12.4).
 *  - Chat is session-capped demo storage behind ChatProvider ('yjs-demo').
 */
import * as Y from 'yjs';
import type { ByteDuplex } from './protocol.ts';
import { canonicalSignBytes } from './signBytes';
import { nodeProofSigner } from './nodeProof';
import { EarlyUpdates } from './earlyUpdates';

export interface YjsSyncOptions {
  roomId: string;
  /** Reliable 'ysync' channel from NetworkProvider.openChannel(). */
  channel: ByteDuplex;
  /** Signs the CANONICAL envelope bytes (v‖roomId‖kind‖seq‖payload, see
   *  signBytes.ts) for an outgoing state-mutating envelope — Slice 2. Returns
   *  the raw Ed25519 signature; YjsSync base64s it onto the wire. */
  sign?: (canonicalBytes: Uint8Array) => Promise<Uint8Array>;
  /** Our raw 32-byte identity pubkey, stamped as the envelope author (Slice 2 —
   *  replaces the Phase-1 dummy zero key). Omit to keep the legacy dummy. */
  authorPub?: () => Uint8Array;
  /** Verify-before-apply (Slice 2): checks a raw signature over the canonical
   *  bytes against the author. When present, an inbound envelope that IS signed
   *  but fails verification is DROPPED before it touches the Y.Doc; an UNSIGNED
   *  envelope (legacy client / the local node's own SyncStep2) is still applied. */
  verify?: (authorBytes: Uint8Array, canonicalBytes: Uint8Array, sigBytes: Uint8Array) => boolean;
  /**
   * Source of the iroh dial hints stamped on outgoing envelopes so the node
   * dials THIS room's host. Defaults to the global active provider's boot —
   * correct for the main session. A BACKGROUND prefetch (issue #60 staged
   * room-list) MUST pass its own provider's boot here, or its envelopes carry
   * the active room's hints and the node dials the wrong peer (the prefetch
   * room then never syncs).
   */
  bootRecord?: () => { memberHints?: unknown; irohNodeId?: unknown; irohRelayUrls?: unknown; irohDirectAddrs?: unknown } | null | undefined;
  /** 🤝 Is this node one that holds the room (roomHolders.ts `holderNodeOk`,
   *  asked once the frame has applied)? A SyncStep2 such a node proved it
   *  built (nodeProof.ts) opens the readiness gate as a live game's signed
   *  frame does, so a room whose owner's game is closed still counts as
   *  synced from any computer that holds it. Needs `verify`. */
  holderNode?: (nodeId: string, doc: Y.Doc, roomId: string) => boolean;
  /** 🛰️ What else the node writes on THIS stream. The node answers a
   *  handshake's dial on the stream the handshake came in on: its `bridge`
   *  reports (dialing / connected / failed) for the record's first computer
   *  arrive here, between the y-sync frames, and nowhere else; so does its
   *  word that a computer the handshake names is linked already. Without a
   *  listener they are dropped, as every other kind is. A listener that
   *  throws does not stop the reader. */
  onOtherEnvelope?: (env: { kind?: string; room?: string; payload?: string }) => void;
}

function u8ToB64(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function b64ToU8(b64: string): Uint8Array {
  const binaryString = atob(b64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/** Constant-length byte equality (both are 32-byte pubkeys in practice). */
function bytesEq(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Does `p` settle (either way) within `ms`? Never rejects; clears its timer. */
function settlesWithin(p: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const done = () => {
      clearTimeout(timer);
      resolve(true);
    };
    p.then(done, done);
  });
}

type Deletes = ReturnType<typeof Y.createDeleteSetFromStructStore>;

/** Does `held` delete all that `wanted` does? (`wanted` in clock order, as Yjs
 *  builds it; the other is a peer's, in whatever order it came.) */
function coversDeletes(held: Deletes, wanted: Deletes): boolean {
  for (const [client, ranges] of wanted.clients) {
    const has = [...(held.clients.get(client) ?? [])].sort((a, b) => a.clock - b.clock);
    let i = 0;
    for (const { clock, len } of ranges) {
      for (let at = clock; at < clock + len; at = has[i].clock + has[i].len) {
        while (i < has.length && has[i].clock + has[i].len <= at) i++;
        if (i >= has.length || has[i].clock > at) return false;
      }
    }
  }
  return true;
}

/** How far `structs` carry `client`'s own from `from` on, without a gap: what
 *  comes after a gap, a peer only keeps back until the gap is filled. */
function carriedTo(structs: ReturnType<typeof Y.decodeUpdate>['structs'], client: number, from: number): number {
  let at = from;
  const own = structs.filter((s) => s.id.client === client && !(s instanceof Y.Skip));
  for (const s of own.sort((a, b) => a.id.clock - b.id.clock)) {
    if (s.id.clock > at) break;
    at = Math.max(at, s.id.clock + s.length);
  }
  return at;
}

/** How long after a reply that lacks a write confirmOwnWrites asks again. */
const REASK_MS = 1_000;

export class YjsSync {
  readonly doc: Y.Doc;
  /**
   * Resolves once the node's INITIAL state response (the first SyncStep2) has
   * been applied — i.e. this replica has converged with whatever the node
   * holds for the room. Distinct from start() (which only SENDS SyncStep1):
   * callers that must not act on the empty pre-sync replica await this. Used
   * by the E4 furniture seed so it never re-publishes defaults over a room
   * that already has a synced layout (issue #60 review). Never rejects; if the
   * node never answers it simply never resolves (callers gate side effects on
   * it, so "no sync" degrades to "no action", which is safe).
   */
  readonly whenServerSynced: Promise<void>;
  #resolveServerSynced!: () => void;
  #serverSynced = false;
  #active = false;

  /** 🛰️ Resolves once the doc has applied a frame (SyncStep2 OR Update) from
   *  the LINKED HOST — correlated by a VERIFIED signature, not timing, not a
   *  bare author field. The plain `whenServerSynced` fires on the FIRST
   *  SyncStep2, which commonly lands before the P2P host dial and carries an
   *  empty replica. Worse, the post-link `resync()` is ALSO answered by the
   *  local node from its own (still possibly empty) replica. The node's frame
   *  is UNSIGNED (it holds no identity key); the host browser SIGNS every frame
   *  it emits (YjsSync.#emitEnvelope). So this gate opens only on a post-link
   *  frame whose signature cryptographically verified against a non-self author
   *  — proof the bytes came from the host's live replica, not the node's, and
   *  not a forgery carrying an unsigned nonzero author. Update frames count too:
   *  a node-served room's host pushes its state as a signed Update. Never
   *  rejects; if no verified host frame arrives (ownerless room / solo station)
   *  the caller's timeout is the fallback, which is safe. */
  readonly whenLinkedSynced: Promise<void>;
  #resolveLinkedSynced!: () => void;
  #linkedSynced = false;
  #peerLinked = false;

  /** The room this doc belongs to (what room chat lines are signed into). */
  get roomId(): string {
    return this.opts.roomId;
  }

  /** True once the node's initial SyncStep2 has applied (the promise above,
   *  as a synchronous probe — Tier A's backfill logic reads it). */
  get serverSynced(): boolean {
    return this.#serverSynced;
  }

  /** True once a VERIFIED host frame (SyncStep2 or Update) has applied — the
   *  synchronous probe form of `whenLinkedSynced`. */
  get linkedSynced(): boolean {
    return this.#linkedSynced;
  }

  /** Record that the P2P bridge to the room host has linked (called from the
   *  bridge `connected` handler, alongside `resync()`). From this point we watch
   *  for the host's OWN SyncStep2 — a SIGNED one — to open the readiness gate.
   *  The local node answers every SyncStep1 from its own (possibly empty)
   *  replica with an UNSIGNED frame, so an unsigned SyncStep2 is never enough. */
  markPeerLinked(): void {
    this.#peerLinked = true;
  }
  #writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  #seq = 1;
  /** Local-update sends in flight (signed + written) — see flush(). */
  #pending = new Set<Promise<void>>();
  /** ⚓ #163 confirmOwnWrites waiters, fed every SyncStep2 a node sends. */
  #ackWaiters: Array<(update: Uint8Array) => void> = [];
  /** How far a reply has shown the node to hold what this doc wrote itself. */
  #ackedTo = 0;
  /** What came before an update that it rests on, and waits for it. */
  readonly #early: EarlyUpdates;

  constructor(private readonly opts: YjsSyncOptions) {
    this.doc = new Y.Doc();
    this.#early = new EarlyUpdates(this.doc, (update) => Y.applyUpdate(this.doc, update, 'server-origin'));
    this.whenServerSynced = new Promise<void>((resolve) => {
      this.#resolveServerSynced = resolve;
    });
    this.whenLinkedSynced = new Promise<void>((resolve) => {
      this.#resolveLinkedSynced = resolve;
    });
  }

  /** Kick off the y-sync state machine over the reliable channel:
   *  write SyncStep1(doc state vector), answer inbound SyncStep1/2/Update. */
  async start(): Promise<void> {
    if (this.#active) return;
    this.#active = true;

    this.#writer = this.opts.channel.writable.getWriter();

    // 1. Send initial SyncStep1 state vector (Task 3.3)
    this.#sendSyncStep1();

    // 2. Start reactive ydoc mutation update pipeline (Task 3.3)
    this.doc.on('update', (update, origin) => {
      if (origin === 'server-origin') return; // avoid infinite loop
      // Tracked so flush() can wait for it; behaviour is otherwise unchanged
      // (a failed send is reported, never thrown into the doc observer).
      const sent = this.#sendUpdateMessage(update);
      this.#pending.add(sent);
      sent.then(
        () => this.#pending.delete(sent),
        (e) => {
          this.#pending.delete(sent);
          console.warn('YjsSync failed to send an update:', e);
        },
      );
    });

    // 3. Start reader loop in background
    this.#readIncoming();
  }

  /** Re-issue the opening SyncStep1 handshake AFTER start(). The initial
   *  SyncStep1 (start(), step 1) is a one-shot: it fires the instant the local
   *  WebTransport is up, which is BEFORE the node's P2P dial to the room host
   *  finishes. At that moment the node's neighbor set is empty, so the frame is
   *  relayed to nobody and the host never answers with SyncStep2. The host's
   *  room state (roster, roomInfo.name, furniture) is STATIC — it only ships in
   *  reply to a SyncStep1 — so it never transfers, while the continuous tick
   *  lane (movement) still flows. Re-issuing SyncStep1 once the node reports a
   *  peer LINKED (bridge `connected`) reaches the now-present host and pulls its
   *  full state. Safe to call repeatedly: a SyncStep1 is idempotent. */
  resync(): void {
    if (!this.#active || !this.#writer) return;
    void this.#sendSyncStep1();
  }

  async stop(): Promise<void> {
    this.#active = false;
    this.#early.stop();
    if (this.#writer) {
      try {
        await this.#writer.close();
      } catch {}
    }
    this.doc.destroy();
  }

  /** Resolves once every local update emitted so far has been signed and
   *  handed to the transport. stop() does not wait for them, so a caller that
   *  writes and then tears its session down must await this first. */
  async flush(): Promise<void> {
    while (this.#pending.size > 0) {
      await Promise.allSettled([...this.#pending]);
    }
  }

  /**
   * ⚓ #163: prove the node APPLIED this doc's own writes — the acknowledgment
   * a short-lived far-room session (farDoorWrite.ts) needs before it may say
   * "done" and hang up. Sends a SyncStep1 carrying `since`, a state vector
   * captured BEFORE the writes, wound back for this doc's own client to where
   * a reply last showed the node to be, and resolves true once a SyncStep2
   * brings back every struct this client has made since, with no gap. The node
   * answers a SyncStep1 from its replica, and the writes went out first on the
   * same ordered stream (flush() runs before the probe is emitted, so signing
   * cannot reorder them) — they are in that reply iff the node applied them.
   * An earlier write that never got there counts too: a retry that finds its
   * change already made here adds nothing, and is no more done than the first.
   * A delete makes no struct, so the reply must also delete all that this doc
   * does (a SyncStep2 carries its whole delete set).
   * A reply that lacks something is asked for again: another player's frame
   * can reach this doc before the node has applied it, and what was written
   * on top of it waits there until it has. Only a node's reply counts:
   * another player's game answers too, but Yjs puts what that game keeps
   * back in this way into its reply as well.
   * False on timeout — and the deadline covers the flush as well: a transport
   * whose write never completes must not hold the caller (a far session, and
   * with it that room's queue) past `timeoutMs`. Additive: no other path
   * changes behaviour. Without `since` it is all that this doc wrote so far that
   * is asked for, and nothing that others did, but for `others`: of those clients
   * the node has to have all that this doc has.
   */
  async confirmOwnWrites(since: Uint8Array = Y.encodeStateVector(this.doc), timeoutMs = 5000, others: readonly number[] = []): Promise<boolean> {
    if (!this.#active || !this.#writer) return false;
    const deadline = Date.now() + timeoutMs;
    if (!(await settlesWithin(this.flush(), timeoutMs))) return false;
    const me = this.doc.clientID;
    const from = this.#ackedTo;
    const clock = Y.getState(this.doc.store, me);
    const known = Y.decodeStateVector(since);
    const deleted = Y.createDeleteSetFromStructStore(this.doc.store);
    if (from > 0) known.set(me, from);
    else known.delete(me);
    const theirs = others.filter((client) => client !== me).map((client) => ({ client, clock: Y.getState(this.doc.store, client) }));
    for (const { client } of theirs) known.delete(client);
    const probe = Y.encodeStateVector(known);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let again: ReturnType<typeof setTimeout> | null = null;
      const ask = () => {
        again = null;
        // Hung up meanwhile: there is nobody left to ask.
        if (!this.#active) return;
        this.#emitEnvelope('ysync', this.#packYSyncPayload(0, 0, probe))
          .catch((e) => console.warn('YjsSync failed to ask for its writes back:', e));
      };
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        if (again !== null) clearTimeout(again);
        this.#ackWaiters = this.#ackWaiters.filter((w) => w !== waiter);
        resolve(ok);
      };
      const waiter = (update: Uint8Array) => {
        let mine = false;
        try {
          const { structs, ds } = Y.decodeUpdate(update);
          mine = carriedTo(structs, me, from) >= clock && coversDeletes(ds, deleted)
            && theirs.every((they) => carriedTo(structs, they.client, 0) >= they.clock);
        } catch {
          /* undecodable — not an ack */
        }
        if (!mine) {
          again ??= setTimeout(ask, REASK_MS);
          return;
        }
        this.#ackedTo = Math.max(this.#ackedTo, clock);
        finish(true);
      };
      this.#ackWaiters.push(waiter);
      timer = setTimeout(() => finish(false), Math.max(0, deadline - Date.now()));
      ask();
    });
  }

  /** Feed an envelope that arrived on a NODE-INITIATED stream (remote peers'
   *  updates bridged through the local node) into the y-sync state machine.
   *  0.16.0 dead-ended these — see NetworkProvider.#listenIncomingStreams. */
  ingestEnvelope(wireEnvelope: { v?: number; kind?: string; room?: string; seq?: number; author?: string; payload?: string; sig?: string; iroh_node_id?: string; node_proof?: unknown }): void {
    if (!this.#active) return;
    if (wireEnvelope.kind !== 'ysync' || typeof wireEnvelope.payload !== 'string') return;
    if (wireEnvelope.room && wireEnvelope.room !== this.opts.roomId) return;
    const ver = this.#verifyEnvelope(wireEnvelope);
    if (ver === null) return; // Slice 2: drop signed-but-invalid
    try {
      const payload = b64ToU8(wireEnvelope.payload);
      this.#processInboundYsync(
        payload,
        this.#envelopeAuthor(wireEnvelope),
        ver.verified,
        this.#nodeProofOf(wireEnvelope, payload),
      );
    } catch (e) {
      console.warn('YjsSync failed ingesting bridged envelope:', e);
    }
  }

  /** Slice 2 verify-before-apply. Returns NULL when the envelope must be
   *  DROPPED (a signed envelope whose signature fails); otherwise a
   *  `verified` flag: true only when a real signature was cryptographically
   *  checked against its author — the caller may then TRUST that author as a
   *  host identity. An unsigned/legacy/local-node envelope is allowed through
   *  but `verified` is FALSE, so a forged nonzero author with a MISSING sig can
   *  never be mistaken for the host (PR #108 review). */
  #verifyEnvelope(env: { v?: number; kind?: string; seq?: number; author?: string; payload?: string; sig?: string }): { verified: boolean } | null {
    if (!this.opts.verify) return { verified: false }; // legacy/prefetch: applied, never trusted as host
    if (typeof env.sig !== 'string' || typeof env.author !== 'string' || typeof env.payload !== 'string') return { verified: false }; // unsigned → allow, but not host-proof
    let authorBytes: Uint8Array;
    try { authorBytes = b64ToU8(env.author); } catch { return { verified: false }; }
    // A 32-byte all-zero author is the Phase-1 dummy → treat as unsigned/legacy.
    if (authorBytes.length !== 32 || authorBytes.every((b) => b === 0)) return { verified: false };
    try {
      const payload = b64ToU8(env.payload);
      const canonical = canonicalSignBytes(env.v ?? 1, this.opts.roomId, env.kind ?? 'ysync', env.seq ?? 0, payload);
      const ok = this.opts.verify(authorBytes, canonical, b64ToU8(env.sig));
      if (!ok) console.warn(`[YjsSync] dropped envelope with INVALID signature (room ${this.opts.roomId}, seq ${env.seq})`);
      return ok ? { verified: true } : null; // signed+valid ⇒ trusted author; signed+invalid ⇒ drop
    } catch (e) {
      console.warn('[YjsSync] verify error, dropping envelope:', e);
      return null;
    }
  }

  async #sendSyncStep1() {
    if (!this.#writer) return;

    // Build standard Yjs SyncStep1 binary message
    // messageType (0 = Sync), syncSubtype (0 = SyncStep1), then state vector bytes
    const sv = Y.encodeStateVector(this.doc);

    // Simple y-sync format payload
    const payload = this.#packYSyncPayload(0, 0, sv);

    await this.#emitEnvelope('ysync', payload);
    console.log(`📤 YjsSync -> SyncStep1 state vector handshake dispatched over WebTransport`);

    // Half-handshake fix (two local tabs never synced): the node answers our
    // SyncStep1 from ITS replica but never sends its own SyncStep1 back, so
    // nothing ever asked US for our state — after a node restart its replica
    // stayed empty and every sibling tab's handshake got an empty diff
    // forever. Push our full state as a standard Update alongside the
    // handshake: the node merges it (idempotent CRDT), sibling tabs get it
    // via the node's local fan-out, and the mesh relay carries it outward —
    // which also re-arms the node's served replica (C2 durability) after a
    // restart. Skipped for an empty doc (a fresh guest has nothing to offer).
    const baseline = Y.encodeStateAsUpdate(this.doc);
    if (baseline.length > 2) {
      await this.#sendUpdateMessage(baseline);
      console.log(`📤 YjsSync -> baseline state pushed to the node replica (${baseline.length}B)`);
    }
  }

  async #sendUpdateMessage(update: Uint8Array) {
    if (!this.#writer) return;

    // messageType (0 = Sync), syncSubtype (2 = Update), then update bytes
    const payload = this.#packYSyncPayload(0, 2, update);

    await this.#emitEnvelope('ysync', payload);
  }

  async #emitEnvelope(_kind: string, payload: Uint8Array) {
    if (!this.#writer) return;

    // Carry iroh dial hints from THIS sync's bootstrap so the local node can
    // construct EndpointAddr with relay/direct hints for outbound dialing.
    // A background prefetch supplies its own room's boot via opts.bootRecord;
    // the main session omits it and falls back to the global active provider.
    let boot = this.opts.bootRecord?.();
    if (!boot) {
      const provider = (window as any).networkProvider as { getBootRecord?: () => any } | undefined;
      boot = provider?.getBootRecord?.();
    }

    const memberHints = Array.isArray(boot?.memberHints)
      ? boot.memberHints.filter((hint: any) => typeof hint?.irohNodeId === 'string' && hint.irohNodeId.length > 0)
      : [];
    const primaryHint = memberHints[0] ?? (boot?.irohNodeId
      ? {
          irohNodeId: boot.irohNodeId,
          irohRelayUrls: Array.isArray(boot.irohRelayUrls) ? boot.irohRelayUrls : undefined,
          irohDirectAddrs: Array.isArray(boot.irohDirectAddrs) ? boot.irohDirectAddrs : undefined,
        }
      : undefined);

    // Slice 2: capture seq BEFORE signing so the canonical bytes and the wire
    // envelope agree; sign the canonical v‖room‖kind‖seq‖payload (not payload
    // alone) and stamp our REAL pubkey author.
    const v = 1;
    const seq = this.#seq++;
    let sigStr: string | undefined = undefined;
    if (this.opts.sign) {
      const canonical = canonicalSignBytes(v, this.opts.roomId, 'ysync', seq, payload);
      const sigData = await this.opts.sign(canonical);
      sigStr = u8ToB64(sigData);
    }
    const authorBytes = this.opts.authorPub?.() ?? new Uint8Array(32); // dummy if unwired

    const wireEnvelope: Record<string, unknown> = {
      v,
      room: this.opts.roomId,
      kind: 'ysync',
      seq,
      author: u8ToB64(authorBytes),
      payload: u8ToB64(payload),
      sig: sigStr,
      iroh_node_id: primaryHint?.irohNodeId,
      iroh_relay_urls: primaryHint?.irohRelayUrls,
      iroh_direct_addrs: primaryHint?.irohDirectAddrs,
    };
    // M4: carry the FULL roster's dial hints (was primaryHint / memberHints[0]
    // only, a single point of dial failure) so the node bootstrap-dials EVERY
    // reachable member — any live one bootstraps us, then transitive gossip
    // meshes the rest.
    // #231 P6b: only the dial hints ride here — never a member's contact
    // card. The node relays this envelope to the whole mesh; cards reach the
    // node over the loopback `cap` lane alone.
    if (memberHints.length > 0) {
      wireEnvelope.iroh_member_hints = memberHints.map((h: any) => ({
        irohNodeId: h.irohNodeId,
        irohRelayUrls: Array.isArray(h.irohRelayUrls) ? h.irohRelayUrls : undefined,
        irohDirectAddrs: Array.isArray(h.irohDirectAddrs) ? h.irohDirectAddrs : undefined,
      }));
    }
    // M3: bootstrap dials are room co-members, so tag them ROOM tier (advisory
    // ordering — the node's hard gate is sig-Valid). Friend/direct tiers flow via
    // the DM dial path where the browser holds the identity↔node mapping.
    if (primaryHint) {
      wireEnvelope.trust_tier = 2;
    }

    const jsonBytes = new TextEncoder().encode(JSON.stringify(wireEnvelope));
    const lenBytes = new Uint8Array(4);
    const dv = new DataView(lenBytes.buffer);
    dv.setUint32(0, jsonBytes.byteLength, true);

    const packet = new Uint8Array(4 + jsonBytes.byteLength);
    packet.set(lenBytes, 0);
    packet.set(jsonBytes, 4);

    try {
      await this.#writer.write(packet);
    } catch (e) {
      console.warn('YjsSync failed to write envelope to WT stream:', e);
    }
  }

  #packYSyncPayload(type: number, subtype: number, data: Uint8Array): Uint8Array {
    // Basic VarInt encoder for type and subtype
    const writeVarUint = (val: number): number[] => {
      const buf: number[] = [];
      let num = val;
      while (num >= 0x80) {
        buf.push((num & 0x7f) | 0x80);
        num >>>= 7;
      }
      buf.push(num & 0x7f);
      return buf;
    };

    const typeBytes = writeVarUint(type);
    const subtypeBytes = writeVarUint(subtype);
    const lengthBytes = writeVarUint(data.length);

    const res = new Uint8Array(typeBytes.length + subtypeBytes.length + lengthBytes.length + data.length);
    let offset = 0;
    res.set(typeBytes, offset); offset += typeBytes.length;
    res.set(subtypeBytes, offset); offset += subtypeBytes.length;
    res.set(lengthBytes, offset); offset += lengthBytes.length;
    res.set(data, offset);
    return res;
  }

  async #readIncoming() {
    const reader = this.opts.channel.readable.getReader();
    let buffer = new Uint8Array(0);

    try {
      while (this.#active) {
        const { value, done } = await reader.read();
        if (done) break;

        // Append read chunk to local parser buffer
        const newBuf = new Uint8Array(buffer.length + value.length);
        newBuf.set(buffer, 0);
        newBuf.set(value, buffer.length);
        buffer = newBuf;

        // Parse u32 framed packets. (Not one more once the room is left: that may happen while
        // they are on their way, or by the one before.)
        while (this.#active && buffer.length >= 4) {
          const dv = new DataView(buffer.buffer, buffer.byteOffset, 4);
          const len = dv.getUint32(0, true);

          if (buffer.length < 4 + len) {
            break; // need more data
          }

          const payloadBytes = buffer.subarray(4, 4 + len);
          buffer = buffer.subarray(4 + len);

          // Decode SsfEnvelope from base64 representation on the wire safely
          const wireEnvelope = JSON.parse(new TextDecoder().decode(payloadBytes));

          if (wireEnvelope.kind === 'ysync') {
            const ver = this.#verifyEnvelope(wireEnvelope);
            if (ver !== null) {
              const payload = b64ToU8(wireEnvelope.payload);
              this.#processInboundYsync(
                payload,
                this.#envelopeAuthor(wireEnvelope),
                ver.verified,
                this.#nodeProofOf(wireEnvelope, payload),
              );
            }
          } else if (this.opts.onOtherEnvelope) {
            try {
              this.opts.onOtherEnvelope(wireEnvelope);
            } catch (e) {
              console.warn('YjsSync: the listener for the other envelopes of the stream threw:', e);
            }
          }
        }
      }
    } catch (e) {
      console.warn('YjsSync reader loop error:', e);
    } finally {
      reader.releaseLock();
    }
  }

  /** Decode an envelope's author pubkey bytes, or null when absent/dummy —
   *  the local node holds no identity key, so ITS SyncStep2 always decodes to
   *  null here; the host browser's frames carry its real (signed) pubkey. */
  #envelopeAuthor(env: { author?: string }): Uint8Array | null {
    if (typeof env.author !== 'string') return null;
    let bytes: Uint8Array;
    try { bytes = b64ToU8(env.author); } catch { return null; }
    if (bytes.length !== 32 || bytes.every((b) => b === 0)) return null;
    return bytes;
  }

  /** 🤝 The check of a node's proof on this frame, run only if the
   *  readiness gate would need it (nodeProof.ts). Null without a proof. */
  #nodeProofOf(env: { seq?: unknown; iroh_node_id?: unknown; node_proof?: unknown }, payload: Uint8Array): (() => string | null) | null {
    const verify = this.opts.verify;
    if (!verify || !this.opts.holderNode || env.node_proof === undefined) return null;
    return () => nodeProofSigner(env, this.opts.roomId, payload, Date.now(), verify, b64ToU8);
  }

  #processInboundYsync(payload: Uint8Array, author: Uint8Array | null = null, verified = false, nodeProof: (() => string | null) | null = null) {
    let cursor = 0;

    const readVarUint = (): number => {
      let value = 0;
      let shift = 0;
      while (cursor < payload.length) {
        const byte = payload[cursor++];
        value |= (byte & 0x7f) << shift;
        if ((byte & 0x80) === 0) {
          break;
        }
        shift += 7;
      }
      return value;
    };

    const type = readVarUint();
    if (type !== 0) return; // not structured y-sync type

    const subtype = readVarUint();
    const len = readVarUint();
    const data = payload.subarray(cursor, cursor + len);

    if (subtype === 0) {
      // Received SyncStep1 (state vector). Generate SyncStep2 with missing diff blocks
      const ourUpdate = Y.encodeStateAsUpdate(this.doc, data);
      
      const responsePayload = this.#packYSyncPayload(0, 1, ourUpdate);
      this.#emitEnvelope('ysync', responsePayload);
      console.log(`📤 YjsSync -> SyncStep2 difference blocks sent to hrs Tauri node`);

    } else if (subtype === 1 || subtype === 2) {
      // Received SyncStep2 or Update. (Not one of them waits before the host's first word: the
      // room is read right after that, with all that is in it.)
      this.#early.take(data, subtype === 1 || (this.#peerLinked && !this.#linkedSynced));
      // The first SyncStep2 (initial state) marks convergence with the node.
      if (subtype === 1 && !this.#serverSynced) {
        this.#serverSynced = true;
        this.#resolveServerSynced();
      }
      // ⚓ #163: a SyncStep2 may be the reply confirmOwnWrites is waiting for,
      // if a node sent it: its frames name no author, and every game's do.
      if (subtype === 1 && author === null && this.#ackWaiters.length > 0) {
        for (const waiter of [...this.#ackWaiters]) waiter(data);
      }
      // 🛰️ The readiness gate opens only on a frame from the LINKED HOST —
      // correlated by a VERIFIED signature, not timing, not a bare author field.
      // The local node also answers the post-link resync() from its own
      // (possibly still-empty) replica, and its frame is UNSIGNED; a forged
      // envelope can carry a nonzero author with NO signature and pass the old
      // check. Requiring `verified` (a real signature that passed
      // #verifyEnvelope) proves the bytes came from the host's live replica.
      // Both SyncStep2 AND Update count: a node-served ownerless room may never
      // send a signed SyncStep2, but its host pushes the room state as a signed
      // Update — accepting either is what lets those rooms converge at all.
      const fromHost =
        verified &&
        author !== null &&
        !bytesEq(author, this.opts.authorPub?.() ?? new Uint8Array(32));
      if ((subtype === 1 || subtype === 2) && this.#peerLinked && fromHost && !this.#linkedSynced) {
        this.#linkedSynced = true;
        this.#resolveLinkedSynced();
      }
      // 🤝 Or a SyncStep2 a node that holds the room proved it built from
      // its copy (the owner's game closed, any holder's node still serving).
      // The holders are read after the frame applied: on a first visit, the
      // room's own records of them come in this very frame, and an empty
      // copy brings none.
      if (subtype === 1 && this.#peerLinked && !this.#linkedSynced && nodeProof) {
        const node = nodeProof();
        if (node && this.opts.holderNode?.(node, this.doc, this.opts.roomId)) {
          this.#linkedSynced = true;
          this.#resolveLinkedSynced();
        }
      }
      console.log(`✅ YjsSync Handshake Complete for Y.Doc room replica!`);
    }
  }
}
