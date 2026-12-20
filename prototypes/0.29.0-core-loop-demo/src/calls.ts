/**
 * 📞 Calls between players (Dorkmo 2026-12-19, the plan:
 * https://claude.ai/artifact/Lwdvk7T2jbrvi7susdaNPB). The friend sees your
 * own fox, moved by your face and your voice; no picture of you is sent.
 *
 * How a call goes, all through the players' own nodes:
 *  1. Every game keeps its INBOX open: a room worked out from the player's
 *     public key (callCore.ts). A caller opens the callee's inbox through
 *     their own node, dialling the routes on the callee's contact card, and
 *     writes a signed RING there: the call id, who is in it, the caller's
 *     fox and a one-time key.
 *  2. The callee's game sees the ring, if the caller is a contact and not
 *     blocked, and rings. ANSWER writes a signed answer (with the callee's
 *     own one-time key and fox) in the same inbox; DECLINE a decline; a
 *     callee already on a call writes BUSY.
 *  3. The caller sees the answer and writes the call key there, sealed to
 *     the callee. Both open the call's own room, whose fast lane carries
 *     each fox's pose (13 bytes, 15 a second) and, with the node's media
 *     lane, the voice.
 *  4. HANG UP writes a hang-up in the call's room and the inbox. A call of
 *     up to GROUP_MAX goes the same way, the caller ringing each inbox.
 *
 * The inbox's records are signed by their writers; only the inbox's owner
 * tidies it. Who rang and when is kept on this computer only (the log).
 */

import * as Y from 'yjs';
import type { RoomMemberHint } from './network/protocol';
import {
  GROUP_MAX,
  NEUTRAL_POSE,
  POSE_BYTES,
  POSE_HZ,
  POSE_STALE_MS,
  RING_MS,
  callNodeKeyFor,
  callRoomIdFor,
  cleanLog,
  easePose,
  idleBlink,
  inboxNodeKeyFor,
  inboxRoomIdFor,
  isNewer,
  judgeRing,
  membersOf,
  mouthFromLoudness,
  newCallId,
  newCallKey,
  newEphemeral,
  openCallKey,
  openVoice,
  packPose,
  readRecord,
  ReplayWindow,
  recordKey,
  sealCallKey,
  sealVoice,
  senderKey,
  signRecord,
  unpackPose,
  voiceKeyFor,
  type CallKind,
  type CallLogEntry,
  type CallMember,
  type CallRecord,
  type Ephemeral,
  type FacePose,
  type Signer,
  type Verifier,
} from './callCore';

// ── Transport ────────────────────────────────────────────────────────────────

/** A room held open for calls: its shared document and its fast lanes. */
export interface CallLink {
  doc: Y.Doc;
  /** One 13-byte pose on the movement lane. */
  sendTick(bytes: Uint8Array): void;
  /** Poses from the others: [8-byte sender lane][13 bytes], or 13 bytes. */
  onTick(fn: (bytes: Uint8Array) => void): void;
  /** One sealed sound frame on the media lane. */
  sendMedia(bytes: Uint8Array): void;
  /** Sound from the others: [8-byte sender lane][frame]. */
  onMedia(fn: (bytes: Uint8Array) => void): void;
  /** Settles if the link drops by itself; never for our own close(). */
  lost?: Promise<void>;
  close(): Promise<void>;
}

/** How a room is reached: through this computer's node in the game, a
 *  stand-in in tests. */
export type CallTransport = (roomId: string, nodeKeyB64: string, hints: RoomMemberHint[]) => Promise<CallLink>;

export interface CallsDeps {
  pub(): string;
  name(): string;
  /** The fox look as foxLook.ts indexes (fur, cream, eyes, eyeColour, ears, size). */
  look(): number[];
  outfit(): string;
  /** Our node's route, for the others to dial back. Null with no node. */
  hint(): RoomMemberHint | null;
  sign: Signer;
  verify: Verifier;
  isContact(pub: string): boolean;
  isBlocked(pub: string): boolean;
  /** The routes on a contact's card. */
  hintsOf(pub: string): RoomMemberHint[];
  nameOf(pub: string): string;
  transport: CallTransport;
  now?: () => number;
  /** Where the call log is kept (localStorage in the game). */
  store?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
}

// ── What the screens read ────────────────────────────────────────────────────

/** calling: ringing the others. ringing: someone rings us. joining: we
 *  answered, the key is on its way. live: talking. ended: over, the screen
 *  says why until dismissed. */
export type CallPhase = 'calling' | 'ringing' | 'joining' | 'live' | 'ended';

export type PeerState = 'ringing' | 'here' | 'declined' | 'busy' | 'no-answer' | 'left' | 'unreachable';

export interface CallPeerView {
  pub: string;
  name: string;
  look: number[] | null;
  outfit: string;
  state: PeerState;
  /** The fox's pose to draw now (eased; idle when nothing comes). */
  pose: FacePose;
  /** Poses stopped coming: WEAK SIGNAL. */
  weak: boolean;
}

export interface CallView {
  id: string;
  phase: CallPhase;
  way: 'out' | 'in';
  /** Sound only, from the phone (the fox holds a phone to its ear). */
  phone: boolean;
  /** Everyone else in the call, in the ring's order. */
  peers: CallPeerView[];
  startedAt: number;
  liveAt: number;
  endedAt: number;
  /** Why it ended, for the screen: DECLINED, NO ANSWER, CALL ENDED … */
  endText: string;
  /** The private chat room a group call came from. */
  room: string;
}

export type InboxState = 'off' | 'opening' | 'open' | 'offline';

// ── Numbers ──────────────────────────────────────────────────────────────────

const MAP = 'calls';
const LOG_KEY = 'ssf-call-log';
const LOG_SEEN_KEY = 'ssf-call-log-seen';
/** An answered call whose key has not come by then ends. */
const KEY_WAIT_MS = 20_000;
/** A peer whose poses stopped this long ago has gone. */
const PEER_GONE_MS = 20_000;
/** An ended call's screen clears by itself after this long. */
const ENDED_SHOW_MS = 8_000;
/** Links of a finished call stay open this long so its last records travel. */
const LINGER_MS = 2_500;
/** The inbox is tidied this often, and records older than PRUNE_AFTER_MS go. */
const PRUNE_EVERY_MS = 60_000;
const PRUNE_AFTER_MS = 10 * 60_000;
/** An inbox that would not open is tried again after this long (doubling). */
const RETRY_FIRST_MS = 10_000;
const RETRY_MAX_MS = 120_000;

interface Peer {
  pub: string;
  name: string;
  hint?: RoomMemberHint;
  look: number[] | null;
  outfit: string;
  state: PeerState;
  /** Their one-time key from their answer (caller side). */
  eph: string;
  poseKey: Uint8Array | null;
  voiceKey: CryptoKey | null;
  lastCounter: number | null;
  /** Sound frames already taken from them. */
  voiceSeen: ReplayWindow;
  target: FacePose;
  shown: FacePose;
  lastPoseAt: number;
  joinedAt: number;
  seed: number;
}

interface Call {
  id: string;
  way: 'out' | 'in';
  phase: CallPhase;
  phone: boolean;
  room: string;
  /** The ring (the callee keeps it: the caller's one-time key is in it). */
  ring: CallRecord | null;
  members: CallMember[];
  eph: Ephemeral | null;
  /** Settles once `eph` is made. */
  ephReady: Promise<void>;
  key: Uint8Array | null;
  myPoseKey: Uint8Array | null;
  myVoiceKey: CryptoKey | null;
  peers: Map<string, Peer>;
  /** Caller: the callees' inboxes, open to ring them. */
  dialed: Map<string, CallLink>;
  /** The call's own room. */
  link: CallLink | null;
  linkOpening: boolean;
  lanes: Map<string, string>;
  startedAt: number;
  liveAt: number;
  endedAt: number;
  endText: string;
  timers: ReturnType<typeof setTimeout>[];
  poseTimer: ReturnType<typeof setInterval> | null;
  poseCounter: number;
  unobserve: (() => void)[];
}

const laneOf = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < 8; i++) s += b[i].toString(16).padStart(2, '0');
  return s;
};

const hashSeed = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

/** The call desk: one per page. */
export class Calls {
  readonly deps: CallsDeps;
  private inbox: CallLink | null = null;
  private inboxState_: InboxState = 'off';
  private inboxError_ = '';
  private inboxRetry: ReturnType<typeof setTimeout> | null = null;
  private retryMs = RETRY_FIRST_MS;
  private pruneTimer: ReturnType<typeof setInterval> | null = null;
  private unobserveInbox: (() => void) | null = null;
  private call: Call | null = null;
  private lastRing = new Map<string, number>();
  private seenRings = new Set<string>();
  private listeners = new Set<() => void>();
  private voiceListeners = new Set<(pub: string, counter: number, frame: Uint8Array) => void>();
  private local: FacePose = { ...NEUTRAL_POSE };
  private lastFrameAt = 0;
  private stopped = false;
  private logMemory: CallLogEntry[] | null = null;

  constructor(deps: CallsDeps) {
    this.deps = deps;
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  // ── Listeners ──────────────────────────────────────────────────────────────

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private tell(): void {
    for (const fn of [...this.listeners]) {
      try {
        fn();
      } catch (e) {
        console.error('[calls] listener threw:', e);
      }
    }
  }

  // ── The inbox ─────────────────────────────────────────────────────────────

  inboxState(): InboxState {
    return this.inboxState_;
  }

  inboxError(): string {
    return this.inboxError_;
  }

  /** Open our own inbox, and keep it open. */
  start(): void {
    this.stopped = false;
    if (this.inbox || this.inboxState_ === 'opening') return;
    void this.openInbox();
  }

  private async openInbox(): Promise<void> {
    if (this.stopped) return;
    const pub = this.deps.pub();
    this.inboxState_ = 'opening';
    this.tell();
    try {
      const link = await this.deps.transport(inboxRoomIdFor(pub), inboxNodeKeyFor(pub), []);
      if (this.stopped || pub !== this.deps.pub()) {
        void link.close();
        return;
      }
      this.inbox = link;
      this.inboxState_ = 'open';
      this.inboxError_ = '';
      this.retryMs = RETRY_FIRST_MS;
      const map = link.doc.getMap<unknown>(MAP);
      const obs = (ev: Y.YMapEvent<unknown>) => {
        for (const k of ev.keysChanged) this.take(map.get(k), 'inbox');
      };
      map.observe(obs);
      this.unobserveInbox = () => map.unobserve(obs);
      for (const v of map.values()) this.take(v, 'inbox');
      this.prune();
      this.pruneTimer = setInterval(() => this.prune(), PRUNE_EVERY_MS);
      void link.lost?.then(() => {
        if (this.inbox !== link) return;
        this.dropInbox('LINK LOST');
      });
    } catch (e) {
      this.inboxState_ = 'offline';
      this.inboxError_ = String((e as Error)?.message ?? e).toUpperCase().slice(0, 80);
      this.scheduleInboxRetry();
    }
    this.tell();
  }

  private dropInbox(why: string): void {
    const link = this.inbox;
    this.unobserveInbox?.();
    this.unobserveInbox = null;
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    this.pruneTimer = null;
    this.inbox = null;
    this.inboxState_ = 'offline';
    this.inboxError_ = why;
    void link?.close();
    this.scheduleInboxRetry();
    this.tell();
  }

  private scheduleInboxRetry(): void {
    if (this.stopped || this.inboxRetry) return;
    const wait = this.retryMs;
    this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
    this.inboxRetry = setTimeout(() => {
      this.inboxRetry = null;
      if (!this.inbox) void this.openInbox();
    }, wait);
  }

  /** Try the inbox again now (the screen's RETRY). */
  retryInbox(): void {
    if (this.inbox || this.inboxState_ === 'opening') return;
    if (this.inboxRetry) clearTimeout(this.inboxRetry);
    this.inboxRetry = null;
    this.retryMs = RETRY_FIRST_MS;
    void this.openInbox();
  }

  /** Tidy our inbox: records that are not records, and old ones. */
  private prune(): void {
    const link = this.inbox;
    if (!link) return;
    const map = link.doc.getMap<unknown>(MAP);
    const now = this.now();
    const drop: string[] = [];
    for (const [k, v] of map.entries()) {
      const r = readRecord(v, this.deps.verify, now);
      if (!r || recordKey(r) !== k) drop.push(k);
      else if (now - r.at > PRUNE_AFTER_MS && r.call !== this.call?.id) drop.push(k);
    }
    if (drop.length) link.doc.transact(() => drop.forEach((k) => map.delete(k)));
  }

  /** Close everything: the inbox, any call (an identity switch, leaving). */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.inboxRetry) clearTimeout(this.inboxRetry);
    this.inboxRetry = null;
    if (this.call && this.call.phase !== 'ended') this.end(this.call, 'CALL ENDED', true);
    this.dropCall();
    const link = this.inbox;
    this.unobserveInbox?.();
    this.unobserveInbox = null;
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    this.pruneTimer = null;
    this.inbox = null;
    this.inboxState_ = 'off';
    await link?.close();
    this.tell();
  }

  // ── Records ────────────────────────────────────────────────────────────────

  private write(link: CallLink | null, kind: CallKind, call: Call, to: string, extra: Partial<CallRecord> = {}): void {
    if (!link) return;
    const r = signRecord(
      { v: 1, kind, call: call.id, from: this.deps.pub(), to, at: this.now(), name: this.deps.name(), ...extra },
      this.deps.sign,
    );
    link.doc.getMap<unknown>(MAP).set(recordKey(r), r);
  }

  private foxFields(): Partial<CallRecord> {
    const hint = this.deps.hint();
    return { look: this.deps.look(), outfit: this.deps.outfit(), ...(hint ? { hint } : {}) };
  }

  /** A record seen in our inbox, a callee's inbox we dialled, or a call's room. */
  private take(raw: unknown, where: 'inbox' | 'dialed' | 'room'): void {
    const r = readRecord(raw, this.deps.verify, this.now());
    if (!r) return;
    const me = this.deps.pub();
    const call = this.call && this.call.id === r.call ? this.call : null;
    switch (r.kind) {
      case 'ring':
        if (where === 'inbox' && r.to === me && r.from !== me) this.takeRing(r);
        return;
      case 'answer':
        if (r.from === me && where === 'inbox' && this.call?.id === r.call && this.call.phase === 'ringing') {
          // Answered in another window of ours.
          this.end(this.call, 'ANSWERED ELSEWHERE', false, 'in');
          return;
        }
        if (call && call.way === 'out' && where === 'dialed') void this.takeAnswer(call, r);
        return;
      case 'decline':
        if (r.from === me && where === 'inbox' && call?.phase === 'ringing') {
          this.end(call, 'DECLINED', false, 'missed');
          return;
        }
        this.takeNo(call, r, where);
        return;
      case 'busy':
        this.takeNo(call, r, where);
        return;
      case 'cancel':
        if (call && call.way === 'in' && r.from === call.ring?.from && (call.phase === 'ringing' || call.phase === 'joining')) {
          this.end(call, call.phase === 'ringing' ? 'MISSED CALL' : 'THEY HUNG UP', false, call.phase === 'ringing' ? 'missed' : 'in');
        }
        return;
      case 'key':
        if (call && call.way === 'in' && where === 'inbox' && r.to === me && r.from === call.ring?.from) void this.takeKey(call, r);
        return;
      case 'here':
        if (call && where === 'room' && r.from !== me) {
          const p = call.peers.get(r.from);
          if (!p) return;
          if (r.look) p.look = r.look;
          if (r.outfit) p.outfit = r.outfit;
          if (p.state === 'ringing' || p.state === 'no-answer') p.state = 'here';
          if (!p.joinedAt) p.joinedAt = this.now();
          this.tell();
        }
        return;
      case 'hangup':
        if (call && r.from !== me) {
          const p = call.peers.get(r.from);
          if (p && p.state !== 'left') {
            p.state = 'left';
            this.checkAllGone(call);
            this.tell();
          }
        }
        return;
    }
  }

  /** Whether a call is no longer the one on (checked after each wait). */
  private over(call: Call): boolean {
    return this.call !== call || call.phase === 'ended';
  }

  /** A callee we rang declined, or is on another call. */
  private takeNo(call: Call | null, r: CallRecord, where: 'inbox' | 'dialed' | 'room'): void {
    if (!call || call.way !== 'out' || where !== 'dialed') return;
    const p = call.peers.get(r.from);
    if (!p || p.state !== 'ringing') return;
    p.state = r.kind === 'busy' ? 'busy' : 'declined';
    this.checkAllGone(call);
    this.tell();
  }

  // ── Ringing out ────────────────────────────────────────────────────────────

  /** The call on now, or the one just ended, as the screens show it. */
  view(): CallView | null {
    const c = this.call;
    if (!c) return null;
    return {
      id: c.id,
      phase: c.phase,
      way: c.way,
      phone: c.phone,
      peers: [...c.peers.values()].map((p) => ({
        pub: p.pub,
        name: p.name,
        look: p.look,
        outfit: p.outfit,
        state: p.state,
        pose: p.shown,
        weak: c.phase === 'live' && p.state === 'here' && this.now() - p.lastPoseAt > POSE_STALE_MS,
      })),
      startedAt: c.startedAt,
      liveAt: c.liveAt,
      endedAt: c.endedAt,
      endText: c.endText,
      room: c.room,
    };
  }

  busy(): boolean {
    return !!this.call && this.call.phase !== 'ended';
  }

  /** Why these players can't be rung now, or '' if they can. `hints` adds
   *  routes the contact cards lack (a private chat room's members). */
  whyNot(pubs: string[], hints?: Map<string, RoomMemberHint[]>): string {
    if (this.busy()) return 'ALREADY ON A CALL';
    if (!this.inbox) return this.inboxState_ === 'opening' ? 'STILL CONNECTING, TRY AGAIN IN A MOMENT' : this.inboxError_ || 'NO NODE ON THIS COMPUTER';
    const others = [...new Set(pubs)].filter((p) => p !== this.deps.pub());
    if (!others.length) return 'NOBODY TO CALL';
    if (others.length > GROUP_MAX - 1) return `${GROUP_MAX} AT MOST ON A CALL`;
    for (const p of others) {
      if (this.deps.isBlocked(p)) return `${this.deps.nameOf(p).toUpperCase()} IS BLOCKED`;
      if (!this.deps.hintsOf(p).length && !hints?.get(p)?.length) return `NO ROUTE TO ${this.deps.nameOf(p).toUpperCase()}`;
    }
    return '';
  }

  /** Ring one player, or up to three for a group call. Returns why not, or ''. */
  ring(pubs: string[], opts: { phone?: boolean; room?: string; hints?: Map<string, RoomMemberHint[]> } = {}): string {
    const why = this.whyNot(pubs, opts.hints);
    if (why) return why;
    const others = [...new Set(pubs)].filter((p) => p !== this.deps.pub());
    this.dropCall();
    const now = this.now();
    const me = this.deps.pub();
    const myHint = this.deps.hint();
    const members: CallMember[] = [
      { pub: me, name: this.deps.name(), ...(myHint ? { hint: myHint } : {}) },
      ...others.map((p) => {
        const h = opts.hints?.get(p)?.[0] ?? this.deps.hintsOf(p)[0];
        return { pub: p, name: this.deps.nameOf(p), ...(h ? { hint: h } : {}) };
      }),
    ];
    const call = this.newCall(newCallId(), 'out', members, now, !!opts.phone, opts.room ?? '');
    call.key = newCallKey();
    this.call = call;
    this.tell();
    call.ephReady = newEphemeral().then((e) => {
      call.eph = e;
    });
    this.deriveMine(call);
    void call.ephReady.then(() => Promise.all(others.map((p) => this.dial(call, p, opts.hints?.get(p)))));
    call.timers.push(
      setTimeout(() => {
        if (this.call !== call || call.phase === 'ended') return;
        for (const p of call.peers.values()) {
          if (p.state !== 'ringing') continue;
          p.state = 'no-answer';
          this.write(call.dialed.get(p.pub) ?? null, 'cancel', call, p.pub);
        }
        this.checkAllGone(call);
        this.tell();
      }, RING_MS),
    );
    return '';
  }

  private newCall(id: string, way: 'out' | 'in', members: CallMember[], now: number, phone: boolean, room: string): Call {
    const me = this.deps.pub();
    const peers = new Map<string, Peer>();
    for (const m of members) {
      if (m.pub === me) continue;
      peers.set(m.pub, {
        pub: m.pub,
        name: m.name,
        hint: m.hint,
        look: null,
        outfit: '',
        state: 'ringing',
        eph: '',
        poseKey: null,
        voiceKey: null,
        lastCounter: null,
        voiceSeen: new ReplayWindow(),
        target: { ...NEUTRAL_POSE },
        shown: { ...NEUTRAL_POSE },
        lastPoseAt: 0,
        joinedAt: 0,
        seed: hashSeed(m.pub),
      });
    }
    return {
      id, way, phase: way === 'out' ? 'calling' : 'ringing', phone, room, ring: null, members, eph: null, ephReady: Promise.resolve(), key: null,
      myPoseKey: null, myVoiceKey: null, peers, dialed: new Map(), link: null, linkOpening: false, lanes: new Map(),
      startedAt: now, liveAt: 0, endedAt: 0, endText: '', timers: [], poseTimer: null, poseCounter: -1, unobserve: [],
    };
  }

  /** Open a callee's inbox and ring them there. */
  private async dial(call: Call, pub: string, extraHints?: RoomMemberHint[]): Promise<void> {
    const peer = call.peers.get(pub);
    if (!peer) return;
    const hints = [...(extraHints ?? []), ...this.deps.hintsOf(pub)];
    const mine = this.deps.hint();
    let link: CallLink;
    try {
      link = await this.deps.transport(inboxRoomIdFor(pub), inboxNodeKeyFor(pub), mine ? [...hints, mine] : hints);
    } catch {
      if (this.call === call && peer.state === 'ringing') {
        peer.state = 'unreachable';
        this.checkAllGone(call);
        this.tell();
      }
      return;
    }
    if (this.call !== call || call.phase === 'ended' || peer.state !== 'ringing') {
      void link.close();
      return;
    }
    call.dialed.set(pub, link);
    const map = link.doc.getMap<unknown>(MAP);
    const obs = (ev: Y.YMapEvent<unknown>) => {
      for (const k of ev.keysChanged) this.take(map.get(k), 'dialed');
    };
    map.observe(obs);
    call.unobserve.push(() => map.unobserve(obs));
    for (const v of map.values()) this.take(v, 'dialed');
    this.write(link, 'ring', call, pub, {
      ...this.foxFields(),
      eph: call.eph!.pub,
      group: call.members.length > 2 || call.room ? call.members : undefined,
      ...(call.room ? { room: call.room } : {}),
    });
    void link.lost?.then(() => {
      if (this.call === call && call.dialed.get(pub) === link && peer.state === 'ringing') {
        peer.state = 'unreachable';
        this.checkAllGone(call);
        this.tell();
      }
    });
  }

  private deriveMine(call: Call): void {
    if (!call.key) return;
    const me = this.deps.pub();
    call.myPoseKey = senderKey(call.key, 'pose', me);
    void voiceKeyFor(call.key, me).then((k) => {
      if (this.call === call) call.myVoiceKey = k;
    });
    for (const p of call.peers.values()) this.derivePeer(call, p);
  }

  private derivePeer(call: Call, p: Peer): void {
    if (!call.key || p.poseKey) return;
    p.poseKey = senderKey(call.key, 'pose', p.pub);
    void voiceKeyFor(call.key, p.pub).then((k) => {
      p.voiceKey = k;
    });
  }

  /** A callee answered: seal the call key to them and join the call's room. */
  private async takeAnswer(call: Call, r: CallRecord): Promise<void> {
    const p = call.peers.get(r.from);
    if (!p || !r.eph || p.eph) return;
    if (p.state !== 'ringing' && p.state !== 'no-answer') return;
    p.eph = r.eph;
    p.state = 'here';
    p.joinedAt = this.now();
    if (r.look) p.look = r.look;
    if (r.outfit) p.outfit = r.outfit;
    if (r.hint) p.hint = r.hint;
    await call.ephReady;
    if (this.over(call) || !call.key || !call.eph) return;
    let sealed: string;
    try {
      sealed = await sealCallKey(call.key, call.eph, r.eph, call.id);
    } catch {
      // Their one-time key is not a point on the curve: they cannot join.
      if (this.over(call)) return;
      p.state = 'unreachable';
      this.checkAllGone(call);
      this.tell();
      return;
    }
    if (this.over(call)) return;
    this.write(call.dialed.get(r.from) ?? null, 'key', call, r.from, { sealed });
    this.goLive(call);
    this.tell();
  }

  // ── Ringing in ─────────────────────────────────────────────────────────────

  /** Whether a ring was already ended in our inbox: cancelled or hung up by
   *  its caller, or declined, refused as busy or hung up by us (another
   *  window, an earlier visit). Only signed records count, under their own
   *  key: anyone can write in an inbox. */
  private closedInInbox(ring: CallRecord): boolean {
    const map = this.inbox?.doc.getMap<unknown>(MAP);
    if (!map) return false;
    const me = this.deps.pub();
    for (const [k, raw] of map.entries()) {
      if (!k.startsWith(`${ring.call}|`)) continue;
      const r = readRecord(raw, this.deps.verify, this.now());
      if (!r || r.call !== ring.call || recordKey(r) !== k) continue;
      if ((r.kind === 'cancel' || r.kind === 'hangup') && r.from === ring.from && r.to === me) return true;
      if ((r.kind === 'decline' || r.kind === 'busy' || r.kind === 'hangup') && r.from === me && r.to === ring.from) return true;
    }
    return false;
  }

  private takeRing(r: CallRecord): void {
    if (this.seenRings.has(r.call)) return;
    const now = this.now();
    const verdict = judgeRing(r, {
      isContact: (p) => this.deps.isContact(p),
      isBlocked: (p) => this.deps.isBlocked(p),
      lastRingFrom: (p) => this.lastRing.get(p) ?? 0,
    }, now);
    if (verdict !== 'show') return;
    this.seenRings.add(r.call);
    if (this.seenRings.size > 200) this.seenRings.delete(this.seenRings.values().next().value as string);
    if (this.closedInInbox(r)) return;
    this.lastRing.set(r.from, now);
    if (this.busy()) {
      const fake = this.newCall(r.call, 'in', membersOf(r), now, false, '');
      this.write(this.inbox, 'busy', fake, r.from);
      this.logCall({ call: r.call, with: [{ pub: r.from, name: r.name }], way: 'missed', at: now, secs: 0 });
      this.tell();
      return;
    }
    this.dropCall();
    const members = membersOf(r).map((m) => (m.pub === r.from ? { ...m, name: r.name, ...(r.hint ? { hint: r.hint } : {}) } : m));
    const call = this.newCall(r.call, 'in', members, now, false, r.room ?? '');
    call.ring = r;
    const caller = call.peers.get(r.from);
    if (caller) {
      caller.look = r.look ?? null;
      caller.outfit = r.outfit ?? '';
      caller.state = 'here';
      caller.joinedAt = now;
    }
    this.call = call;
    call.timers.push(
      setTimeout(() => {
        if (this.call === call && call.phase === 'ringing') this.end(call, 'MISSED CALL', false, 'missed');
      }, RING_MS),
    );
    this.tell();
  }

  /** Answer the call that rings. `phone`: sound only, from the phone. */
  answer(opts: { phone?: boolean } = {}): void {
    const call = this.call;
    if (!call || call.phase !== 'ringing' || !call.ring) return;
    call.phase = 'joining';
    call.phone = !!opts.phone;
    this.tell();
    call.ephReady = newEphemeral().then((e) => {
      call.eph = e;
    });
    void (async () => {
      await call.ephReady;
      if (this.over(call) || !call.eph) return;
      this.write(this.inbox, 'answer', call, call.ring!.from, { ...this.foxFields(), eph: call.eph.pub });
      this.openRoom(call);
      // The key may be in the inbox already (a resync); look again.
      const map = this.inbox?.doc.getMap<unknown>(MAP);
      const k = recordKey({ call: call.id, kind: 'key', from: call.ring!.from });
      if (map?.has(k)) this.take(map.get(k), 'inbox');
    })();
    call.timers.push(
      setTimeout(() => {
        if (this.call === call && call.phase === 'joining') this.end(call, 'NO LINK TO THE CALL', true);
      }, KEY_WAIT_MS),
    );
    // Others rung with us who never came: only the caller hears their
    // answers, so once their ring is surely over they count as not coming,
    // and a call left with nobody here ends.
    call.timers.push(
      setTimeout(() => {
        if (this.call !== call || call.phase === 'ended') return;
        let changed = false;
        for (const p of call.peers.values()) {
          if (p.state !== 'ringing') continue;
          p.state = 'no-answer';
          changed = true;
        }
        if (!changed) return;
        this.checkAllGone(call);
        this.tell();
      }, Math.max(0, RING_MS + KEY_WAIT_MS - (this.now() - call.startedAt))),
    );
  }

  decline(): void {
    const call = this.call;
    if (!call || call.phase !== 'ringing' || !call.ring) return;
    this.write(this.inbox, 'decline', call, call.ring.from);
    this.end(call, 'DECLINED', false, 'missed');
  }

  private async takeKey(call: Call, r: CallRecord): Promise<void> {
    if (call.key || !call.eph || !call.ring?.eph || !r.sealed) return;
    const key = await openCallKey(r.sealed, call.eph, call.ring.eph, call.id);
    if (!key || this.call !== call || call.phase === 'ended' || call.key) return;
    call.key = key;
    this.deriveMine(call);
    this.goLive(call);
    this.tell();
  }

  // ── The call's room ───────────────────────────────────────────────────────

  private goLive(call: Call): void {
    if (call.phase === 'ended') return;
    if (call.phase !== 'live') {
      call.phase = 'live';
      call.liveAt = this.now();
    }
    this.openRoom(call);
  }

  private openRoom(call: Call): void {
    if (call.link || call.linkOpening) return;
    call.linkOpening = true;
    const me = this.deps.pub();
    const hints: RoomMemberHint[] = [];
    for (const m of call.members) if (m.pub !== me && m.hint) hints.push(m.hint);
    for (const p of call.peers.values()) if (p.hint && !hints.some((h) => h.irohNodeId === p.hint!.irohNodeId)) hints.push(p.hint);
    const mine = this.deps.hint();
    if (mine) hints.push(mine);
    void this.deps
      .transport(callRoomIdFor(call.id), callNodeKeyFor(call.id), hints)
      .then((link) => {
        call.linkOpening = false;
        if (this.call !== call || call.phase === 'ended') {
          void link.close();
          return;
        }
        call.link = link;
        const map = link.doc.getMap<unknown>(MAP);
        const obs = (ev: Y.YMapEvent<unknown>) => {
          for (const k of ev.keysChanged) this.take(map.get(k), 'room');
        };
        map.observe(obs);
        call.unobserve.push(() => map.unobserve(obs));
        for (const v of map.values()) this.take(v, 'room');
        this.write(link, 'here', call, me, this.foxFields());
        link.onTick((b) => this.takePose(call, b));
        link.onMedia((b) => void this.takeVoice(call, b));
        call.poseTimer = setInterval(() => this.sendPose(call), Math.round(1000 / POSE_HZ));
        void link.lost?.then(() => {
          if (this.call === call && call.link === link && call.phase !== 'ended') this.end(call, 'LINK LOST', false);
        });
        this.tell();
      })
      .catch(() => {
        call.linkOpening = false;
        if (this.call === call && call.phase !== 'ended') this.end(call, 'NO LINK TO THE CALL', true);
      });
  }

  // ── Poses ─────────────────────────────────────────────────────────────────

  /** What our camera and microphone see now; sent 15 times a second. */
  setLocalPose(p: FacePose): void {
    this.local = { ...p };
  }

  localPose(): FacePose {
    return this.local;
  }

  private sendPose(call: Call): void {
    if (this.call !== call || call.phase !== 'live' || !call.link || !call.myPoseKey) return;
    // Counts from 0 each call (a fresh key each call), never wrapping in one.
    call.poseCounter += 1;
    call.link.sendTick(packPose({ ...this.local, phone: call.phone }, call.poseCounter, call.myPoseKey));
    // A peer gone quiet for long has left.
    const now = this.now();
    for (const p of call.peers.values()) {
      if (p.state === 'here' && p.joinedAt && now - Math.max(p.lastPoseAt, p.joinedAt) > PEER_GONE_MS) {
        p.state = 'left';
        this.checkAllGone(call, 'LINK LOST');
        this.tell();
      }
    }
  }

  private peerFor(call: Call, lane: string, tryKey: (p: Peer) => boolean): Peer | null {
    const known = lane ? call.lanes.get(lane) : undefined;
    if (known) {
      const p = call.peers.get(known);
      if (p && tryKey(p)) return p;
    }
    for (const p of call.peers.values()) {
      if (p.pub === known) continue;
      if (tryKey(p)) {
        if (lane) call.lanes.set(lane, p.pub);
        return p;
      }
    }
    return null;
  }

  private takePose(call: Call, bytes: Uint8Array): void {
    if (this.call !== call) return;
    const lane = bytes.length === POSE_BYTES + 8 ? laneOf(bytes) : '';
    const body = bytes.length === POSE_BYTES + 8 ? bytes.subarray(8) : bytes;
    if (body.length !== POSE_BYTES) return;
    let got: ReturnType<typeof unpackPose> = null;
    const p = this.peerFor(call, lane, (peer) => {
      if (!peer.poseKey) return false;
      got = unpackPose(body, peer.poseKey, peer.lastCounter);
      return !!got;
    });
    if (!p || !got) return;
    const { counter, pose } = got as { counter: number; pose: FacePose };
    if (!isNewer(counter, p.lastCounter)) return;
    p.lastCounter = counter;
    p.target = pose;
    p.lastPoseAt = this.now();
    if (p.state === 'ringing' || p.state === 'no-answer') {
      p.state = 'here';
      p.joinedAt ||= this.now();
      this.tell();
    }
  }

  /** Ease every far fox toward its last pose; call once a frame. */
  frame(nowMs = this.now()): void {
    const c = this.call;
    const dt = this.lastFrameAt ? Math.min(0.25, (nowMs - this.lastFrameAt) / 1000) : 0;
    this.lastFrameAt = nowMs;
    if (!c) return;
    for (const p of c.peers.values()) {
      const stale = nowMs - p.lastPoseAt > POSE_STALE_MS;
      let target = p.target;
      if (stale) {
        const blink = idleBlink(nowMs, p.seed);
        target = { ...NEUTRAL_POSE, eyeL: 1 - blink, eyeR: 1 - blink, phone: p.target.phone };
      } else if (!p.target.face) {
        // No camera there: the voice moves the mouth, and the fox blinks.
        const blink = idleBlink(nowMs, p.seed);
        target = { ...p.target, mouth: Math.max(p.target.mouth, mouthFromLoudness(p.target.loud)), eyeL: 1 - blink, eyeR: 1 - blink };
      }
      p.shown = easePose(p.shown, target, dt);
    }
  }

  // ── Sound ─────────────────────────────────────────────────────────────────

  /** Whether sound can go out now (a live call with its key). */
  canSendVoice(): boolean {
    const c = this.call;
    return !!c && c.phase === 'live' && !!c.link && !!c.myVoiceKey;
  }

  /** One encoded frame of our voice to everyone on the call. */
  async sendVoice(frame: Uint8Array, counter: number): Promise<void> {
    const c = this.call;
    if (!c || c.phase !== 'live' || !c.link || !c.myVoiceKey) return;
    const sealed = await sealVoice(frame, counter, c.myVoiceKey);
    if (this.call === c && c.link) c.link.sendMedia(sealed);
  }

  onVoice(fn: (pub: string, counter: number, frame: Uint8Array) => void): () => void {
    this.voiceListeners.add(fn);
    return () => this.voiceListeners.delete(fn);
  }

  private async takeVoice(call: Call, bytes: Uint8Array): Promise<void> {
    if (this.call !== call || bytes.length < 8 + 14) return;
    const lane = laneOf(bytes);
    const body = bytes.subarray(8);
    const known = call.lanes.get(lane);
    const order = [...call.peers.values()].sort((a, b) => (a.pub === known ? -1 : b.pub === known ? 1 : 0));
    for (const p of order) {
      if (!p.voiceKey) continue;
      const got = await openVoice(body, p.voiceKey);
      if (!got) continue;
      if (this.call !== call) return;
      call.lanes.set(lane, p.pub);
      // A frame played back by a node in the middle is played once only.
      if (!p.voiceSeen.accept(got.counter)) return;
      for (const fn of [...this.voiceListeners]) {
        try {
          fn(p.pub, got.counter, got.frame);
        } catch (e) {
          console.error('[calls] voice listener threw:', e);
        }
      }
      return;
    }
  }

  // ── Ending ────────────────────────────────────────────────────────────────

  /** Hang up (or stop ringing out). */
  hangUp(): void {
    const call = this.call;
    if (!call || call.phase === 'ended') return;
    if (call.phase === 'ringing') {
      this.decline();
      return;
    }
    this.end(call, call.phase === 'calling' ? 'CALL CANCELLED' : 'CALL ENDED', true);
  }

  /** Every other person has gone: the call ends. */
  private checkAllGone(call: Call, why = ''): void {
    if (call.phase === 'ended') return;
    const peers = [...call.peers.values()];
    if (peers.some((p) => p.state === 'ringing' || p.state === 'here')) return;
    if (call.way === 'in' && call.phase === 'ringing') return;
    const states = new Set(peers.map((p) => p.state));
    const text = why
      || (states.has('left') ? (peers.length > 1 ? 'EVERYONE LEFT' : 'THEY HUNG UP')
        : states.size === 1 && states.has('declined') ? 'DECLINED'
          : states.size === 1 && states.has('busy') ? 'BUSY ON ANOTHER CALL'
            : states.size === 1 && states.has('unreachable') ? "COULDN'T REACH THEM"
              : 'NO ANSWER');
    this.end(call, text, false);
  }

  private end(call: Call, text: string, tellOthers: boolean, way?: CallLogEntry['way']): void {
    if (call.phase === 'ended') return;
    const now = this.now();
    const wasLive = call.phase === 'live';
    if (tellOthers) {
      const me = this.deps.pub();
      if (call.phase === 'calling' || call.way === 'out') {
        for (const [pub, link] of call.dialed) {
          const p = call.peers.get(pub);
          this.write(link, p?.state === 'ringing' ? 'cancel' : 'hangup', call, pub);
        }
      }
      if (call.way === 'in' && call.ring) this.write(this.inbox, 'hangup', call, call.ring.from);
      this.write(call.link, 'hangup', call, me);
    }
    call.phase = 'ended';
    call.endedAt = now;
    call.endText = text;
    for (const t of call.timers) clearTimeout(t);
    call.timers = [];
    if (call.poseTimer) clearInterval(call.poseTimer);
    call.poseTimer = null;
    const secs = wasLive && call.liveAt ? (now - call.liveAt) / 1000 : 0;
    const withs = [...call.peers.values()].map((p) => ({ pub: p.pub, name: p.name }));
    this.logCall({ call: call.id, with: withs, way: way ?? (call.way === 'out' ? 'out' : wasLive || call.key ? 'in' : 'missed'), at: call.startedAt, secs });
    const links = [...call.dialed.values(), ...(call.link ? [call.link] : [])];
    const unobs = call.unobserve;
    call.unobserve = [];
    call.dialed = new Map();
    call.link = null;
    setTimeout(() => {
      unobs.forEach((u) => u());
      links.forEach((l) => void l.close());
    }, LINGER_MS);
    call.timers.push(
      setTimeout(() => {
        if (this.call === call) {
          this.call = null;
          this.tell();
        }
      }, ENDED_SHOW_MS),
    );
    this.tell();
  }

  /** Clear an ended call's screen. */
  dismiss(): void {
    if (this.call?.phase === 'ended') this.dropCall();
    this.tell();
  }

  private dropCall(): void {
    const c = this.call;
    if (!c) return;
    if (c.phase !== 'ended') this.end(c, 'CALL ENDED', true);
    for (const t of c.timers) clearTimeout(t);
    this.call = null;
  }

  // ── The log ───────────────────────────────────────────────────────────────

  private readLog(): CallLogEntry[] {
    if (this.logMemory) return this.logMemory;
    let raw: unknown = [];
    try {
      raw = JSON.parse(this.deps.store?.getItem(LOG_KEY) ?? '[]');
    } catch {
      raw = [];
    }
    this.logMemory = cleanLog(raw);
    return this.logMemory;
  }

  private logCall(e: CallLogEntry): void {
    const list = cleanLog([e, ...this.readLog().filter((x) => x.call !== e.call)]);
    this.logMemory = list;
    try {
      this.deps.store?.setItem(LOG_KEY, JSON.stringify(list));
    } catch {
      /* this session only */
    }
  }

  /** Calls made, taken and missed, newest first. */
  log(): CallLogEntry[] {
    return this.readLog().slice();
  }

  /** Missed calls since the log was last looked at. */
  missedCount(): number {
    let seen = 0;
    try {
      seen = Number(this.deps.store?.getItem(LOG_SEEN_KEY) ?? 0) || 0;
    } catch {
      seen = 0;
    }
    return this.readLog().filter((e) => e.way === 'missed' && e.at > seen).length;
  }

  markLogSeen(): void {
    const had = this.missedCount();
    try {
      this.deps.store?.setItem(LOG_SEEN_KEY, String(this.now()));
    } catch {
      /* this session only */
    }
    // Only a change is news: a screen that marks the log seen as it draws
    // is not drawn again for nothing.
    if (had) this.tell();
  }
}

// ── The page's one call desk ────────────────────────────────────────────────

let desk: Calls | null = null;

export function initCalls(deps: CallsDeps): Calls {
  void desk?.stop();
  desk = new Calls(deps);
  return desk;
}

export function getCalls(): Calls | null {
  return desk;
}
