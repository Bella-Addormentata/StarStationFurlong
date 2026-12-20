// callCore.ts: inbox rooms, signed call records, who may ring, the call key,
// pose packets and sealed sound frames.

import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { utf8ToBytes } from '@noble/hashes/utils';
import { describe, expect, it } from 'vitest';
import {
  AHEAD_MS,
  NEUTRAL_POSE,
  POSE_BYTES,
  POSE_JUMP_MAX,
  RING_GAP_MS,
  RING_OLD_MS,
  RING_MS,
  callRoomIdFor,
  cleanLog,
  cleanRecord,
  easePose,
  idleBlink,
  inboxNodeKeyFor,
  inboxRoomIdFor,
  isCallId,
  isMediaDatagram,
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
  poseIndex,
  readRecord,
  ReplayWindow,
  recordKey,
  sealCallKey,
  sealVoice,
  senderKey,
  signRecord,
  talkTime,
  unpackPose,
  voiceKeyFor,
  type CallRecord,
  type FacePose,
  type RingRules,
} from './callCore';

ed.etc.sha512Sync = (...m: Uint8Array[]) => sha512(ed.etc.concatBytes(...m));

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string): Uint8Array => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

function player(name: string) {
  const seed = sha256(utf8ToBytes(`ssf-call-test|${name}`));
  const pub = b64url(ed.getPublicKey(seed));
  return { pub, name, sign: (b: Uint8Array) => b64url(ed.sign(b, seed)) };
}
const verify = (pub: string, bytes: Uint8Array, sig: string) => {
  try {
    return ed.verify(unb64url(sig), bytes, unb64url(pub));
  } catch {
    return false;
  }
};

const fox = player('Fox');
const owl = player('Owl');
const cat = player('Cat');
const HINT = { irohNodeId: 'c'.repeat(64), irohDirectAddrs: ['10.0.0.3:4444'] };
const EPH = 'BA' + 'x'.repeat(85); // 87 characters: the shape of a P-256 point (0x04 …) in base64url

function ring(at = 1_000_000, extra: Partial<CallRecord> = {}): CallRecord {
  return signRecord(
    { v: 1, kind: 'ring', call: 'A'.repeat(22), from: fox.pub, to: owl.pub, at, name: 'Fox', look: [1, 0, 2, 3, 1, 0], outfit: 'spacesuit', hint: HINT, eph: EPH, ...extra },
    fox.sign,
  );
}

describe('rooms', () => {
  it('works out the same inbox from a public key on every page, and a different one for another key', () => {
    expect(inboxRoomIdFor(fox.pub)).toBe(inboxRoomIdFor(fox.pub));
    expect(inboxRoomIdFor(fox.pub)).toMatch(/^inbox-[0-9a-f]{32}$/);
    expect(inboxRoomIdFor(fox.pub)).not.toBe(inboxRoomIdFor(owl.pub));
    expect(atob(inboxNodeKeyFor(fox.pub)).length).toBe(32);
    expect(callRoomIdFor('A'.repeat(22))).toMatch(/^call-[0-9a-f]{32}$/);
  });

  it('makes call ids of 16 random bytes', () => {
    const id = newCallId();
    expect(isCallId(id)).toBe(true);
    expect(newCallId()).not.toBe(id);
    expect(isCallId('short')).toBe(false);
  });
});

describe('records', () => {
  it('signs and reads back a ring with everything it carries', () => {
    const r = ring();
    const back = readRecord(JSON.parse(JSON.stringify(r)), verify, 1_000_000);
    expect(back).toEqual(r);
    expect(back?.look).toEqual([1, 0, 2, 3, 1, 0]);
    expect(back?.hint).toEqual(HINT);
    expect(recordKey(r)).toBe(`${'A'.repeat(22)}|ring|${fox.pub}`);
  });

  it('refuses a record changed after signing, or signed by someone else', () => {
    const r = ring();
    expect(readRecord({ ...r, name: 'Owl' }, verify, 1_000_000)).toBeNull();
    expect(readRecord({ ...r, to: cat.pub }, verify, 1_000_000)).toBeNull();
    expect(readRecord({ ...r, look: [0, 0, 0, 0, 0, 0] }, verify, 1_000_000)).toBeNull();
    const forged = { ...r, sig: owl.sign(new Uint8Array([1])) };
    expect(readRecord(forged, verify, 1_000_000)).toBeNull();
  });

  it('refuses a record dated too far ahead', () => {
    const r = ring(1_000_000 + AHEAD_MS + 1);
    expect(readRecord(r, verify, 1_000_000)).toBeNull();
    expect(readRecord(ring(1_000_000 + AHEAD_MS - 1), verify, 1_000_000)).not.toBeNull();
  });

  it('needs a one-time key on a ring and an answer, and a sealed key on a key record', () => {
    const base = { v: 1, call: 'A'.repeat(22), from: fox.pub, to: owl.pub, at: 5, name: 'Fox' };
    expect(cleanRecord({ ...base, kind: 'ring' })).toBeNull();
    expect(cleanRecord({ ...base, kind: 'answer', eph: EPH })).not.toBeNull();
    // Not a P-256 point's shape: too short, or not starting 0x04.
    expect(cleanRecord({ ...base, kind: 'answer', eph: EPH.slice(1) })).toBeNull();
    expect(cleanRecord({ ...base, kind: 'answer', eph: 'Bx' + 'x'.repeat(85) })).toBeNull();
    expect(cleanRecord({ ...base, kind: 'key' })).toBeNull();
    expect(cleanRecord({ ...base, kind: 'key', sealed: 'k'.repeat(80) })?.sealed).toBe('k'.repeat(80));
    expect(cleanRecord({ ...base, kind: 'decline' })).not.toBeNull();
    expect(cleanRecord({ ...base, kind: 'shout' })).toBeNull();
  });

  it('keeps only the fields of its kind and strips control characters from names', () => {
    const c = cleanRecord({ v: 1, kind: 'decline', call: 'A'.repeat(22), from: fox.pub, to: owl.pub, at: 5, name: 'Fo\u0007x', look: [1, 1, 1, 1, 1, 1], eph: EPH });
    expect(c).toEqual({ v: 1, kind: 'decline', call: 'A'.repeat(22), from: fox.pub, to: owl.pub, at: 5, name: 'Fox' });
  });

  it('reads a group ring: caller first, the callee in it, no one twice, at most four', () => {
    const group = [
      { pub: fox.pub, name: 'Fox', hint: HINT },
      { pub: owl.pub, name: 'Owl' },
      { pub: cat.pub, name: 'Cat' },
    ];
    const r = ring(1_000_000, { group, room: 'den' });
    expect(membersOf(readRecord(r, verify, 1_000_000)!).map((m) => m.name)).toEqual(['Fox', 'Owl', 'Cat']);
    expect(cleanRecord({ ...r, group: [group[1], group[0]] })).toBeNull();
    expect(cleanRecord({ ...r, group: [group[0], group[2]] })).toBeNull();
    expect(cleanRecord({ ...r, group: [group[0], group[1], group[1]] })).toBeNull();
  });

  it('lists the caller and the callee for a call between two', () => {
    expect(membersOf(ring()).map((m) => m.pub)).toEqual([fox.pub, owl.pub]);
  });
});

describe('who may ring', () => {
  const rules = (o: Partial<RingRules> = {}): RingRules => ({
    isContact: () => true,
    isBlocked: () => false,
    lastRingFrom: () => 0,
    ...o,
  });

  it('shows a ring from a contact', () => {
    expect(judgeRing(ring(), rules(), 1_000_000)).toBe('show');
  });

  it('ignores strangers, blocked players, old rings and rings too close together', () => {
    expect(judgeRing(ring(), rules({ isContact: () => false }), 1_000_000)).toBe('not-contact');
    expect(judgeRing(ring(), rules({ isBlocked: () => true }), 1_000_000)).toBe('blocked');
    expect(judgeRing(ring(), rules(), 1_000_000 + RING_OLD_MS + 1)).toBe('old');
    expect(judgeRing(ring(), rules(), 1_000_000 + RING_MS + 1)).toBe('show');
    expect(judgeRing(ring(), rules({ lastRingFrom: () => 1_000_000 - RING_GAP_MS + 1 }), 1_000_000)).toBe('too-soon');
    expect(judgeRing(ring(), rules({ lastRingFrom: () => 1_000_000 - RING_GAP_MS }), 1_000_000)).toBe('show');
  });

  it('counts the gap between rings by our own clock, not the time a ring says', () => {
    // A second call that claims to be older than the one just shown still waits.
    const earlier = ring(1_000_000 - 60_000);
    expect(judgeRing(earlier, rules({ lastRingFrom: () => 1_000_000 - 1_000 }), 1_000_000)).toBe('too-soon');
    expect(judgeRing(earlier, rules({ lastRingFrom: () => 1_000_000 - RING_GAP_MS }), 1_000_000)).toBe('show');
  });
});

describe('the call key', () => {
  it('reaches the callee through the two one-time keys and nobody else', async () => {
    const mine = await newEphemeral();
    const theirs = await newEphemeral();
    const stranger = await newEphemeral();
    expect(mine.pub).toMatch(/^[A-Za-z0-9_-]{80,100}$/);
    const key = newCallKey();
    const call = newCallId();
    const sealed = await sealCallKey(key, mine, theirs.pub, call);
    expect(await openCallKey(sealed, theirs, mine.pub, call)).toEqual(key);
    expect(await openCallKey(sealed, stranger, mine.pub, call)).toBeNull();
    expect(await openCallKey(sealed, theirs, mine.pub, newCallId())).toBeNull();
  });

  it('gives each sender a different pose key', () => {
    const key = newCallKey();
    expect(senderKey(key, 'pose', fox.pub)).not.toEqual(senderKey(key, 'pose', owl.pub));
    expect(senderKey(key, 'pose', fox.pub)).not.toEqual(senderKey(key, 'voice', fox.pub));
  });
});

describe('the pose packet', () => {
  const pose: FacePose = { yaw: 21, pitch: -12, roll: 8, eyeL: 0.2, eyeR: 1, brow: 0.5, mouth: 0.7, smile: 0.9, loud: 0.6, face: true, muted: false, camera: true, phone: true };

  it('is 13 bytes and comes back close to what was sent', () => {
    const key = senderKey(newCallKey(), 'pose', fox.pub);
    const bytes = packPose(pose, 513, key);
    expect(bytes.length).toBe(POSE_BYTES);
    const back = unpackPose(bytes, key, 500)!;
    expect(back.counter).toBe(513);
    // Angles to within a degree, the rest to a 31st or better.
    expect(Math.abs(back.pose.yaw - 21)).toBeLessThan(0.5);
    expect(Math.abs(back.pose.pitch + 12)).toBeLessThan(0.5);
    expect(Math.abs(back.pose.roll - 8)).toBeLessThan(0.5);
    expect(Math.abs(back.pose.eyeL - 0.2)).toBeLessThan(1 / 62);
    expect(back.pose.eyeR).toBe(1);
    expect(Math.abs(back.pose.brow - 0.5)).toBeLessThan(0.04);
    expect(Math.abs(back.pose.mouth - 0.7)).toBeLessThan(1 / 126);
    expect(Math.abs(back.pose.smile - 0.9)).toBeLessThan(1 / 62);
    expect(back.pose.loud).toBeCloseTo(0.6, 2);
    expect(back.pose).toMatchObject({ face: true, muted: false, camera: true, phone: true });
    const still = unpackPose(packPose(NEUTRAL_POSE, 1, key), key)!.pose;
    expect(still).toMatchObject({ yaw: 0, pitch: 0, roll: 0, brow: 0, eyeL: 1, eyeR: 1, mouth: 0, face: false, muted: false, camera: false, phone: false });
  });

  it('is refused under another key or with any bit changed', () => {
    const key = senderKey(newCallKey(), 'pose', fox.pub);
    const bytes = packPose(pose, 7, key);
    expect(unpackPose(bytes, senderKey(newCallKey(), 'pose', fox.pub))).toBeNull();
    for (let i = 0; i < POSE_BYTES * 8; i++) {
      const bad = bytes.slice();
      bad[i >> 3] ^= 1 << (i & 7);
      expect(unpackPose(bad, key)).toBeNull();
    }
  });

  it('never repeats for the same pose, since the node drops a repeat', () => {
    const key = senderKey(newCallKey(), 'pose', fox.pub);
    expect(packPose(NEUTRAL_POSE, 1, key)).not.toEqual(packPose(NEUTRAL_POSE, 2, key));
  });

  it('runs its keystream on the full index, so it differs after the low 16 bits wrap', () => {
    const key = senderKey(newCallKey(), 'pose', fox.pub);
    const a = packPose(NEUTRAL_POSE, 5, key);
    const b = packPose(NEUTRAL_POSE, 5 + 0x10000, key);
    expect([a[0], a[1]]).toEqual([b[0], b[1]]);
    expect(a.subarray(2)).not.toEqual(b.subarray(2));
    // Read after the wrap, it comes back with its full index.
    expect(unpackPose(b, key, 0x10000 - 3)?.counter).toBe(0x10005);
    expect(unpackPose(a, key, 0)?.counter).toBe(5);
    // Read as if before the wrap, the check does not fit.
    expect(unpackPose(b, key, 0)).toBeNull();
  });

  it('clamps angles beyond the range and junk numbers', () => {
    const key = senderKey(newCallKey(), 'pose', fox.pub);
    const back = unpackPose(packPose({ ...pose, yaw: 400, pitch: Number.NaN, mouth: 9 }, 1, key), key)!.pose;
    expect(back.yaw).toBeCloseTo(60, 5);
    expect(back.pitch).toBe(0);
    expect(back.mouth).toBe(1);
  });

  it('finds the full index from the low 16 bits nearest the last one', () => {
    expect(poseIndex(5, null)).toBe(5);
    expect(poseIndex(6, 5)).toBe(6);
    expect(poseIndex(2, 0xfffe)).toBe(0x10002);
    expect(poseIndex(0xfffe, 0x10002)).toBe(0xfffe);
    expect(poseIndex(0x10, 0x30005)).toBe(0x30010);
  });

  it('takes indexes in order, and not too far ahead', () => {
    expect(isNewer(5, null)).toBe(true);
    expect(isNewer(POSE_JUMP_MAX + 1, null)).toBe(false);
    expect(isNewer(6, 5)).toBe(true);
    expect(isNewer(5, 5)).toBe(false);
    expect(isNewer(4, 5)).toBe(false);
    expect(isNewer(0x10002, 0xfffe)).toBe(true);
    expect(isNewer(5 + POSE_JUMP_MAX, 5)).toBe(true);
    expect(isNewer(6 + POSE_JUMP_MAX, 5)).toBe(false);
  });
});

describe('the replay window for sound', () => {
  it('takes each counter once, a little out of order, and nothing far behind', () => {
    const w = new ReplayWindow();
    expect(w.accept(1000)).toBe(true);
    expect(w.accept(1000)).toBe(false);
    expect(w.accept(1002)).toBe(true);
    expect(w.accept(1001)).toBe(true);
    expect(w.accept(1001)).toBe(false);
    for (let n = 1003; n < 1600; n++) expect(w.accept(n)).toBe(true);
    expect(w.accept(1100)).toBe(false);
    expect(w.accept(1599 - ReplayWindow.SIZE + 1)).toBe(false);
    expect(w.accept(1700)).toBe(true);
    expect(w.accept(1650)).toBe(true);
  });
});

describe('the far fox', () => {
  it('eases toward the target and lands there', () => {
    let shown: FacePose = { ...NEUTRAL_POSE };
    const target: FacePose = { ...NEUTRAL_POSE, yaw: 30, mouth: 1 };
    shown = easePose(shown, target, 1 / 60);
    expect(shown.yaw).toBeGreaterThan(0);
    expect(shown.yaw).toBeLessThan(30);
    for (let i = 0; i < 120; i++) shown = easePose(shown, target, 1 / 60);
    expect(shown.yaw).toBeCloseTo(30, 2);
    expect(shown.mouth).toBeCloseTo(1, 2);
  });

  it('blinks now and then when idle, and opens the mouth with the voice', () => {
    let shut = 0;
    for (let t = 0; t < 10_000; t += 10) if (idleBlink(t, 3) > 0.5) shut++;
    expect(shut).toBeGreaterThan(5);
    expect(shut).toBeLessThan(60);
    expect(mouthFromLoudness(0.02)).toBe(0);
    expect(mouthFromLoudness(0.9)).toBe(1);
  });
});

describe('sound frames', () => {
  it('seals a frame for the media lane and opens it with the sender key only', async () => {
    const callKey = newCallKey();
    const key = await voiceKeyFor(callKey, fox.pub);
    const frame = new Uint8Array(80).map((_, i) => i * 3);
    const sealed = await sealVoice(frame, 4242, key);
    expect(sealed[0]).toBe(0xe7);
    expect(sealed.length).toBe(6 + 80 + 8);
    const back = await openVoice(sealed, key);
    expect(back?.counter).toBe(4242);
    expect(back?.frame).toEqual(frame);
    expect(await openVoice(sealed, await voiceKeyFor(callKey, owl.pub))).toBeNull();
    const bad = sealed.slice();
    bad[3] ^= 1;
    expect(await openVoice(bad, key)).toBeNull();
  });

  it('tells a media datagram from a pose tick', () => {
    const lane = new Uint8Array(8);
    expect(isMediaDatagram(new Uint8Array([...lane, 0xe7, 1, 0, 0, 0, 0, ...new Uint8Array(20)]))).toBe(true);
    expect(isMediaDatagram(new Uint8Array(21))).toBe(false);
  });
});

describe('the call log', () => {
  it('keeps good entries newest first and drops junk', () => {
    const log = cleanLog([
      { call: 'A'.repeat(22), with: [{ pub: owl.pub, name: 'Owl' }], way: 'out', at: 5, secs: 65.4 },
      { call: 'B'.repeat(22), with: [{ pub: cat.pub, name: 'Cat' }], way: 'missed', at: 9, secs: 0 },
      { call: 'C'.repeat(22), with: [], way: 'in', at: 7 },
      { call: 'bad', with: [{ pub: cat.pub, name: 'Cat' }], way: 'in', at: 7 },
      'junk',
    ]);
    expect(log.map((e) => e.way)).toEqual(['missed', 'out']);
    expect(log[1].secs).toBe(65);
    expect(talkTime(125)).toBe('2:05');
  });
});
