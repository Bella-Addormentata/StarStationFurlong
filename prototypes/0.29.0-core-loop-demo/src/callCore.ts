/**
 * 📞 Calls, the pure part (Dorkmo 2026-12-19: video calls on the desk, where
 * the friend sees your own fox moved by your face and voice, never a
 * picture of you). The plan: https://claude.ai/artifact/Lwdvk7T2jbrvi7susdaNPB
 *
 * What is here, with no network and no DOM:
 *  - Where a player can be rung: their INBOX, a room worked out from their
 *    public key alone, the way a direct message room is worked out from a
 *    pair of keys. Every game keeps its own inbox open (calls.ts).
 *  - The call's records in an inbox: ring, answer, decline, busy, cancel,
 *    hang-up and key, each signed by its writer's identity key.
 *  - The call key: a fresh key the caller picks, sent to each callee sealed
 *    under a one-time ECDH key pair from the ring and the answer.
 *  - The avatar's pose: one 13-byte packet that rides the node's movement
 *    lane, scrambled under the sender's own key with a 2-byte check.
 *  - Sound frames: sealed per sender, on the node's media lane.
 *
 * Every number a player could feel (ring time, how often a caller may ring)
 * is a constant here.
 */

import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { hmac } from '@noble/hashes/hmac';
import { bytesToHex } from '@noble/hashes/utils';
import type { RoomMemberHint } from './network/protocol';

// ── Numbers ──────────────────────────────────────────────────────────────────

/** A ring nobody answers ends after this long. */
export const RING_MS = 30_000;
/** A caller's rings closer together than this are ignored by the callee. */
export const RING_GAP_MS = 30_000;
/** A record dated further ahead than this is ignored. */
export const AHEAD_MS = 10 * 60_000;
/** A ring dated longer ago than this is not shown (clocks differ a little,
 *  so this is wider than RING_MS: the callee times the ring by its own clock
 *  from when it came). */
export const RING_OLD_MS = 2 * 60_000;
/** Records older than this are dropped from an inbox. */
export const KEEP_MS = 24 * 60 * 60_000;
/** The most people in one call, the caller included. */
export const GROUP_MAX = 4;
/** Pose packets a second. */
export const POSE_HZ = 15;
/** No pose for this long: the far fox goes back to idling. */
export const POSE_STALE_MS = 1_000;

const enc = (s: string) => new TextEncoder().encode(s);
/** WebCrypto's types want bytes over a plain ArrayBuffer, which these are. */
const bs = (u: Uint8Array): BufferSource => u as BufferSource;

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64url(s: string): Uint8Array | null {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

// ── Rooms ────────────────────────────────────────────────────────────────────

/** A player's inbox room: anyone holding their public key can work it out. */
export function inboxRoomIdFor(pub: string): string {
  return `inbox-${bytesToHex(sha512(enc(`ssf-call-inbox:v1|${pub}`))).slice(0, 32)}`;
}

/** The inbox's room key for the node (an address, not a secret). */
export function inboxNodeKeyFor(pub: string): string {
  return b64(sha512(enc(`ssf-call-inbox-key:v1|${pub}`)).subarray(0, 32));
}

/** A call's own room, where the poses and the sound travel. */
export function callRoomIdFor(callId: string): string {
  return `call-${bytesToHex(sha512(enc(`ssf-call-room:v1|${callId}`))).slice(0, 32)}`;
}

export function callNodeKeyFor(callId: string): string {
  return b64(sha512(enc(`ssf-call-room-key:v1|${callId}`)).subarray(0, 32));
}

/** A new call id: 16 random bytes. */
export function newCallId(rand: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return b64url(rand(16));
}

export function isCallId(s: unknown): s is string {
  return typeof s === 'string' && /^[A-Za-z0-9_-]{22}$/.test(s);
}

// ── Records ──────────────────────────────────────────────────────────────────

/** ring, answer, decline, busy and cancel set a call up in the callee's
 *  inbox; key hands the callee the call key there; here (who joined, and
 *  their fox) and hangup go in the call's own room, and hangup in the inbox
 *  too. */
export type CallKind = 'ring' | 'answer' | 'decline' | 'busy' | 'cancel' | 'hangup' | 'key' | 'here';
const KINDS: readonly CallKind[] = ['ring', 'answer', 'decline', 'busy', 'cancel', 'hangup', 'key', 'here'];

/** Someone invited to a call, as the ring lists them. */
export interface CallMember {
  pub: string;
  name: string;
  hint?: RoomMemberHint;
}

export interface CallRecord {
  v: 1;
  kind: CallKind;
  call: string;
  from: string;
  to: string;
  at: number;
  name: string;
  /** Fox look indexes (foxLook.ts order: fur, cream, eyes, eyeColour, ears, size). */
  look?: number[];
  outfit?: string;
  /** The writer's node route (ring, answer). */
  hint?: RoomMemberHint;
  /** The writer's one-time ECDH public key (ring, answer). */
  eph?: string;
  /** Everyone invited, the caller first (ring). Two for a call between two. */
  group?: CallMember[];
  /** The private chat room a group call was started from (ring). */
  room?: string;
  /** The call key, sealed to the callee (key). */
  sealed?: string;
  sig: string;
}

/** The map key a record is kept under in an inbox: one per call, kind and writer. */
export function recordKey(r: Pick<CallRecord, 'call' | 'kind' | 'from'>): string {
  return `${r.call}|${r.kind}|${r.from}`;
}

function cleanText(raw: unknown, max: number): string {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';
}

function cleanHint(raw: unknown): RoomMemberHint | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const h = raw as Record<string, unknown>;
  if (typeof h.irohNodeId !== 'string' || !/^[0-9a-f]{64}$/i.test(h.irohNodeId)) return undefined;
  const strs = (v: unknown, max: number) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 200).slice(0, max) : undefined;
  const out: RoomMemberHint = { irohNodeId: h.irohNodeId };
  const relays = strs(h.irohRelayUrls, 4);
  const addrs = strs(h.irohDirectAddrs, 8);
  if (relays?.length) out.irohRelayUrls = relays;
  if (addrs?.length) out.irohDirectAddrs = addrs;
  return out;
}

function cleanLookArr(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 6) return undefined;
  if (!raw.every((n) => Number.isInteger(n) && n >= 0 && n < 64)) return undefined;
  return raw.slice() as number[];
}

const PUB_RE = /^[A-Za-z0-9_-]{43}$/;

/** A record as it may be signed: fields of its kind only, each cleaned. Null
 *  if a field it needs is missing or wrong. */
export function cleanRecord(raw: unknown): Omit<CallRecord, 'sig'> | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || !KINDS.includes(r.kind as CallKind)) return null;
  if (!isCallId(r.call)) return null;
  if (typeof r.from !== 'string' || !PUB_RE.test(r.from) || typeof r.to !== 'string' || !PUB_RE.test(r.to)) return null;
  if (typeof r.at !== 'number' || !Number.isFinite(r.at) || r.at <= 0) return null;
  const kind = r.kind as CallKind;
  const out: Omit<CallRecord, 'sig'> = { v: 1, kind, call: r.call, from: r.from, to: r.to, at: Math.floor(r.at), name: cleanText(r.name, 32) || 'CLONE' };
  if (kind === 'ring' || kind === 'answer' || kind === 'here') {
    const look = cleanLookArr(r.look);
    if (look) out.look = look;
    const outfit = cleanText(r.outfit, 24);
    if (outfit) out.outfit = outfit;
    const hint = cleanHint(r.hint);
    if (hint) out.hint = hint;
  }
  if (kind === 'ring' || kind === 'answer') {
    // A P-256 point, uncompressed: 65 bytes starting 0x04.
    if (typeof r.eph !== 'string' || !/^B[A-P][A-Za-z0-9_-]{85}$/.test(r.eph)) return null;
    out.eph = r.eph;
  }
  if (kind === 'ring') {
    if (Array.isArray(r.group)) {
      const group: CallMember[] = [];
      for (const m of r.group.slice(0, GROUP_MAX)) {
        if (!m || typeof m !== 'object') return null;
        const mm = m as Record<string, unknown>;
        if (typeof mm.pub !== 'string' || !PUB_RE.test(mm.pub)) return null;
        if (group.some((g) => g.pub === mm.pub)) return null;
        const member: CallMember = { pub: mm.pub, name: cleanText(mm.name, 32) || 'CLONE' };
        const hint = cleanHint(mm.hint);
        if (hint) member.hint = hint;
        group.push(member);
      }
      if (group.length < 2 || group[0].pub !== out.from || !group.some((g) => g.pub === out.to)) return null;
      out.group = group;
    }
    const room = cleanText(r.room, 32);
    if (room) out.room = room;
  }
  if (kind === 'key') {
    if (typeof r.sealed !== 'string' || !/^[A-Za-z0-9_-]{20,400}$/.test(r.sealed)) return null;
    out.sealed = r.sealed;
  }
  return out;
}

/** The bytes a record's signature covers: every field it carries, in one
 *  fixed order, under the call domain. */
export function recordSignBytes(r: Omit<CallRecord, 'sig'>): Uint8Array {
  const c = cleanRecord(r);
  if (!c) throw new Error('not a call record');
  return enc(JSON.stringify({
    k: 'ssf-call:v1',
    kind: c.kind, call: c.call, from: c.from, to: c.to, at: c.at, name: c.name,
    look: c.look ?? null, outfit: c.outfit ?? null, hint: c.hint ?? null, eph: c.eph ?? null,
    group: c.group ?? null, room: c.room ?? null, sealed: c.sealed ?? null,
  }));
}

export type Signer = (bytes: Uint8Array) => string;
export type Verifier = (pub: string, bytes: Uint8Array, sig: string) => boolean;

export function signRecord(r: Omit<CallRecord, 'sig'>, sign: Signer): CallRecord {
  const c = cleanRecord(r);
  if (!c) throw new Error('not a call record');
  return { ...c, sig: sign(recordSignBytes(c)) };
}

/** A record read from an inbox, cleaned and checked, or null. */
export function readRecord(raw: unknown, verify: Verifier, now = Date.now()): CallRecord | null {
  const c = cleanRecord(raw);
  if (!c) return null;
  const sig = (raw as { sig?: unknown }).sig;
  if (typeof sig !== 'string') return null;
  if (c.at > now + AHEAD_MS) return null;
  if (!verify(c.from, recordSignBytes(c), sig)) return null;
  return { ...c, sig };
}

/** The people in a call, from its ring: the group it lists, or the caller
 *  and the callee. */
export function membersOf(ring: CallRecord): CallMember[] {
  if (ring.group) return ring.group.map((m) => ({ ...m }));
  return [
    { pub: ring.from, name: ring.name, ...(ring.hint ? { hint: ring.hint } : {}) },
    { pub: ring.to, name: 'CLONE' },
  ];
}

// ── Who may ring ─────────────────────────────────────────────────────────────

export interface RingRules {
  isContact(pub: string): boolean;
  isBlocked(pub: string): boolean;
  /** When we last showed a ring from this caller, by our own clock, or 0. */
  lastRingFrom(pub: string): number;
}

export type RingVerdict = 'show' | 'not-contact' | 'blocked' | 'too-soon' | 'old';

/** Whether a ring may ring: from a contact, not blocked, not closer than
 *  RING_GAP_MS to their last one, and not from long ago. */
export function judgeRing(ring: CallRecord, rules: RingRules, now = Date.now()): RingVerdict {
  if (rules.isBlocked(ring.from)) return 'blocked';
  if (!rules.isContact(ring.from)) return 'not-contact';
  if (now - ring.at > RING_OLD_MS) return 'old';
  const last = rules.lastRingFrom(ring.from);
  // Our own clock, not the ring's: a caller cannot write an earlier time to
  // slip past the gap.
  if (last && now - last < RING_GAP_MS) return 'too-soon';
  return 'show';
}

// ── The call key ─────────────────────────────────────────────────────────────

export interface Ephemeral {
  pub: string;
  priv: CryptoKey;
}

/** A one-time ECDH key pair (P-256: every browser's WebCrypto has it). */
export async function newEphemeral(): Promise<Ephemeral> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { pub: b64url(raw), priv: pair.privateKey };
}

async function sharedWrapKey(mine: Ephemeral, theirPub: string, callId: string): Promise<CryptoKey> {
  const raw = unb64url(theirPub);
  if (!raw || raw.length !== 65) throw new Error('bad call key');
  const theirs = await crypto.subtle.importKey('raw', bs(raw), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.priv, 256);
  const ikm = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc(`ssf-call-wrap:v1|${callId}`), info: enc('wrap') },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** A new call key (32 random bytes). */
export function newCallKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

/** The call key sealed for one callee (the caller's ring key, their answer key). */
export async function sealCallKey(callKey: Uint8Array, mine: Ephemeral, theirPub: string, callId: string): Promise<string> {
  const wrap = await sharedWrapKey(mine, theirPub, callId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc(callId) }, wrap, bs(callKey)));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return b64url(out);
}

/** The call key out of a key record, or null if it is not ours to open. */
export async function openCallKey(sealed: string, mine: Ephemeral, theirPub: string, callId: string): Promise<Uint8Array | null> {
  const raw = unb64url(sealed);
  if (!raw || raw.length < 12 + 32 + 16) return null;
  try {
    const wrap = await sharedWrapKey(mine, theirPub, callId);
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bs(raw.subarray(0, 12)), additionalData: enc(callId) }, wrap, bs(raw.subarray(12))));
    return pt.length === 32 ? pt : null;
  } catch {
    return null;
  }
}

/** One sender's key for one purpose, from the call key (HMAC as the KDF). */
export function senderKey(callKey: Uint8Array, purpose: 'pose' | 'voice', pub: string): Uint8Array {
  return hmac(sha256, callKey, enc(`ssf-call-${purpose}:v1|${pub}`));
}

// ── The avatar's pose ────────────────────────────────────────────────────────

/** What the tracker and the microphone saw, as the far fox is drawn from it. */
export interface FacePose {
  /** Degrees. Yaw + turns the head to the viewer's right, pitch + looks up,
   *  roll + tips the head clockwise as the viewer sees it. */
  yaw: number;
  pitch: number;
  roll: number;
  /** 0 shut .. 1 open: the player's own left and right eye. */
  eyeL: number;
  eyeR: number;
  /** -1 frowning .. 1 raised. */
  brow: number;
  /** 0 shut .. 1 wide open. */
  mouth: number;
  /** 0 .. 1. */
  smile: number;
  /** The voice's loudness, 0 .. 1. */
  loud: number;
  /** A face is in view (else only the voice moves the fox). */
  face: boolean;
  muted: boolean;
  camera: boolean;
  /** On the phone, not at a desk: the far fox holds a phone to its ear. */
  phone: boolean;
}

export const NEUTRAL_POSE: Readonly<FacePose> = Object.freeze({
  yaw: 0, pitch: 0, roll: 0, eyeL: 1, eyeR: 1, brow: 0, mouth: 0, smile: 0.4, loud: 0, face: false, muted: false, camera: false, phone: false,
});

export const POSE_BYTES = 13;
const ANGLE_MAX = 60;
/** How far ahead of the last pose taken a pose may be (two minutes of
 *  poses): a link that is down longer than that has left the call anyway,
 *  and a forged pose that got lucky cannot hold a fox still for longer. */
export const POSE_JUMP_MAX = POSE_HZ * 120;

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);
/** -max..max in `bits` bits (an odd number of steps, so 0 is exact). */
const toSigned = (v: number, max: number, bits: number) => {
  const top = (1 << (bits - 1)) - 1;
  return Math.round(clamp(v / max, -1, 1) * top) + top;
};
const fromSigned = (q: number, max: number, bits: number) => {
  const top = (1 << (bits - 1)) - 1;
  return ((Math.min(q, 2 * top) - top) / top) * max;
};
const toUnit = (v: number, bits: number) => Math.round(clamp(v, 0, 1) * ((1 << bits) - 1));
const fromUnit = (q: number, bits: number) => q / ((1 << bits) - 1);

function putBits(out: Uint8Array, at: number, v: number, n: number): number {
  for (let i = 0; i < n; i++) if ((v >> i) & 1) out[(at + i) >> 3] |= 1 << ((at + i) & 7);
  return at + n;
}

function getBits(b: Uint8Array, at: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) if ((b[(at + i) >> 3] >> ((at + i) & 7)) & 1) v |= 1 << i;
  return v;
}

const indexBytes = (index: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, index >>> 0, true);
  return b;
};

function poseStream(key: Uint8Array, index: number): Uint8Array {
  return hmac(sha256, key, Uint8Array.of(0x6b, ...indexBytes(index)));
}

function poseCheck(key: Uint8Array, index: number, head: Uint8Array): Uint8Array {
  return hmac(sha256, key, Uint8Array.of(0x63, ...indexBytes(index), ...head)).subarray(0, 4);
}

/** The pose's bits: angles in 7 bits (under a degree a step), eyes, brows
 *  and smile in 5, the mouth in 6, loudness in 4 and four flags: 55 bits. */
function poseBody(p: FacePose): Uint8Array {
  const b = new Uint8Array(7);
  let at = 0;
  at = putBits(b, at, toSigned(p.yaw, ANGLE_MAX, 7), 7);
  at = putBits(b, at, toSigned(p.pitch, ANGLE_MAX, 7), 7);
  at = putBits(b, at, toSigned(p.roll, ANGLE_MAX, 7), 7);
  at = putBits(b, at, toUnit(p.eyeL, 5), 5);
  at = putBits(b, at, toUnit(p.eyeR, 5), 5);
  at = putBits(b, at, toSigned(p.brow, 1, 5), 5);
  at = putBits(b, at, toUnit(p.mouth, 6), 6);
  at = putBits(b, at, toUnit(p.smile, 5), 5);
  at = putBits(b, at, toUnit(p.loud, 4), 4);
  putBits(b, at, (p.face ? 1 : 0) | (p.muted ? 2 : 0) | (p.camera ? 4 : 0) | (p.phone ? 8 : 0), 4);
  return b;
}

function poseFromBody(b: Uint8Array): FacePose {
  const flags = getBits(b, 51, 4);
  return {
    yaw: fromSigned(getBits(b, 0, 7), ANGLE_MAX, 7),
    pitch: fromSigned(getBits(b, 7, 7), ANGLE_MAX, 7),
    roll: fromSigned(getBits(b, 14, 7), ANGLE_MAX, 7),
    eyeL: fromUnit(getBits(b, 21, 5), 5),
    eyeR: fromUnit(getBits(b, 26, 5), 5),
    brow: fromSigned(getBits(b, 31, 5), 1, 5),
    mouth: fromUnit(getBits(b, 36, 6), 6),
    smile: fromUnit(getBits(b, 42, 5), 5),
    loud: fromUnit(getBits(b, 47, 4), 4),
    face: (flags & 1) !== 0, muted: (flags & 2) !== 0, camera: (flags & 4) !== 0, phone: (flags & 8) !== 0,
  };
}

/** A pose's full index from the 16 low bits it carries: the one nearest the
 *  last index taken (the first pose of a call counts from 0). */
export function poseIndex(low: number, last: number | null): number {
  const ref = last ?? 0;
  let i = ref - (ref % 0x10000) + (low & 0xffff);
  if (i < ref - 0x8000) i += 0x10000;
  else if (i > ref + 0x8000) i -= 0x10000;
  return i;
}

/** One pose as 13 bytes: the low 16 bits of its index in the clear, seven
 *  scrambled bytes and a 4-byte check. The keystream and the check run on
 *  the full 32-bit index, which counts from 0 each call and never wraps in
 *  one (nine years at 15 a second), so no keystream is used twice. */
export function packPose(p: FacePose, index: number, key: Uint8Array): Uint8Array {
  const out = new Uint8Array(POSE_BYTES);
  out[0] = index & 0xff;
  out[1] = (index >>> 8) & 0xff;
  const body = poseBody(p);
  const ks = poseStream(key, index);
  for (let i = 0; i < 7; i++) out[2 + i] = body[i] ^ ks[i];
  out.set(poseCheck(key, index, out.subarray(0, 9)), 9);
  return out;
}

/** A pose back out of 13 bytes, or null if the key does not fit them.
 *  `last`: the index of the last pose taken from this sender. */
export function unpackPose(bytes: Uint8Array, key: Uint8Array, last: number | null = null): { counter: number; pose: FacePose } | null {
  if (bytes.length !== POSE_BYTES) return null;
  const index = poseIndex(bytes[0] | (bytes[1] << 8), last);
  if (index < 0 || index > 0xffffffff) return null;
  const chk = poseCheck(key, index, bytes.subarray(0, 9));
  let diff = 0;
  for (let i = 0; i < 4; i++) diff |= chk[i] ^ bytes[9 + i];
  if (diff) return null;
  const ks = poseStream(key, index);
  const b = new Uint8Array(7);
  for (let i = 0; i < 7; i++) b[i] = bytes[2 + i] ^ ks[i];
  return { counter: index, pose: poseFromBody(b) };
}

/** Whether a pose's index is after the last one taken and not too far
 *  ahead of it (POSE_JUMP_MAX). */
export function isNewer(index: number, last: number | null): boolean {
  if (last === null) return index >= 0 && index <= POSE_JUMP_MAX;
  return index > last && index - last <= POSE_JUMP_MAX;
}

/** Sound frames already played, per sender: an old frame played back by a
 *  node in the middle is dropped. Frames may come a little out of order. */
export class ReplayWindow {
  static readonly SIZE = 256;
  private top = -1;
  private seen = new Set<number>();

  /** True the first time a counter is seen (and not far behind the newest). */
  accept(n: number): boolean {
    if (this.top >= 0 && n <= this.top - ReplayWindow.SIZE) return false;
    if (this.seen.has(n)) return false;
    this.seen.add(n);
    if (n > this.top) {
      this.top = n;
      if (this.seen.size > ReplayWindow.SIZE) for (const s of this.seen) if (s <= this.top - ReplayWindow.SIZE) this.seen.delete(s);
    }
    return true;
  }
}

/** Ease a shown pose toward a target over `dt` seconds (0.08 s time constant),
 *  so 15 poses a second look smooth and one lost packet does not show. */
export function easePose(shown: FacePose, target: FacePose, dt: number): FacePose {
  const k = 1 - Math.exp(-Math.max(0, dt) / 0.08);
  const mix = (a: number, b: number) => a + (b - a) * k;
  return {
    yaw: mix(shown.yaw, target.yaw), pitch: mix(shown.pitch, target.pitch), roll: mix(shown.roll, target.roll),
    eyeL: mix(shown.eyeL, target.eyeL), eyeR: mix(shown.eyeR, target.eyeR), brow: mix(shown.brow, target.brow),
    mouth: mix(shown.mouth, target.mouth), smile: mix(shown.smile, target.smile), loud: mix(shown.loud, target.loud),
    face: target.face, muted: target.muted, camera: target.camera, phone: target.phone,
  };
}

/** A fox with no face to follow still blinks: 0 open .. 1 shut, about every 4 s. */
export function idleBlink(tMs: number, seed = 0): number {
  const period = 4200 + (seed % 7) * 230;
  const phase = (tMs + seed * 977) % period;
  return phase < 140 ? Math.sin((phase / 140) * Math.PI) : 0;
}

/** The mouth from the voice alone: opens with loudness above the room's hush. */
export function mouthFromLoudness(loud: number): number {
  return clamp((loud - 0.06) / 0.5, 0, 1);
}

// ── Sound frames ─────────────────────────────────────────────────────────────

/** First byte of a media datagram on the node's media lane. */
export const MEDIA_MAGIC = 0xe7;
export const MEDIA_OPUS = 1;
const MEDIA_HEAD = 6;
/** The node takes media datagrams of up to this many bytes. */
export const MEDIA_MAX = 1000;

async function voiceCryptoKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', bs(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** A sender's sound key, ready to seal or open with. */
export async function voiceKeyFor(callKey: Uint8Array, pub: string): Promise<CryptoKey> {
  return voiceCryptoKey(senderKey(callKey, 'voice', pub));
}

function voiceIv(counter: number): Uint8Array {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setUint32(0, counter >>> 0, true);
  iv[4] = 0x76;
  return iv;
}

/** One encoded sound frame sealed for the media lane: magic, kind, a u32
 *  counter (the frame's place in time), then the sealed bytes. (`kind`: a call's,
 *  or that of a radio channel, radio.ts.) */
export async function sealVoice(frame: Uint8Array, counter: number, key: CryptoKey, kind = MEDIA_OPUS): Promise<Uint8Array> {
  const head = new Uint8Array(MEDIA_HEAD);
  head[0] = MEDIA_MAGIC;
  head[1] = kind;
  new DataView(head.buffer).setUint32(2, counter >>> 0, true);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: bs(voiceIv(counter)), additionalData: bs(head), tagLength: 64 }, key, bs(frame)));
  const out = new Uint8Array(MEDIA_HEAD + ct.length);
  out.set(head);
  out.set(ct, MEDIA_HEAD);
  if (out.length > MEDIA_MAX) throw new Error('sound frame too big');
  return out;
}

/** A sealed sound frame opened, or null if this key does not open it. */
export async function openVoice(bytes: Uint8Array, key: CryptoKey, kind = MEDIA_OPUS): Promise<{ counter: number; frame: Uint8Array } | null> {
  if (bytes.length < MEDIA_HEAD + 8 || bytes[0] !== MEDIA_MAGIC || bytes[1] !== kind) return null;
  const counter = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(2, true);
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bs(voiceIv(counter)), additionalData: bs(bytes.subarray(0, MEDIA_HEAD)), tagLength: 64 },
      key,
      bs(bytes.subarray(MEDIA_HEAD)),
    );
    return { counter, frame: new Uint8Array(pt) };
  } catch {
    return null;
  }
}

/** Whether a datagram from the node is a media frame: [8-byte lane][magic …]. */
export function isMediaDatagram(d: Uint8Array): boolean {
  return d.length >= 8 + MEDIA_HEAD + 8 && d[8] === MEDIA_MAGIC;
}

// ── The call log ─────────────────────────────────────────────────────────────

export interface CallLogEntry {
  call: string;
  with: { pub: string; name: string }[];
  /** 'out' I rang; 'in' I answered; 'missed' rang and nobody here answered. */
  way: 'out' | 'in' | 'missed';
  at: number;
  /** Seconds talked, 0 if never connected. */
  secs: number;
}

export const LOG_MAX = 50;

export function cleanLog(raw: unknown): CallLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: CallLogEntry[] = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    if (!isCallId(r.call) || !['out', 'in', 'missed'].includes(r.way as string)) continue;
    if (typeof r.at !== 'number' || !Number.isFinite(r.at)) continue;
    const withs = Array.isArray(r.with)
      ? r.with
          .filter((w): w is { pub: string; name: string } => !!w && typeof (w as { pub?: unknown }).pub === 'string' && PUB_RE.test((w as { pub: string }).pub))
          .slice(0, GROUP_MAX)
          .map((w) => ({ pub: w.pub, name: cleanText(w.name, 32) || 'CLONE' }))
      : [];
    if (!withs.length) continue;
    out.push({ call: r.call, with: withs, way: r.way as CallLogEntry['way'], at: r.at, secs: typeof r.secs === 'number' && r.secs > 0 ? Math.floor(r.secs) : 0 });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, LOG_MAX);
}

/** "2:05" for a talk time. */
export function talkTime(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
