// radio.ts: which radio a station has, the words that go over it, and who hears whom.

import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha512';
import { describe, expect, it } from 'vitest';
import { MEDIA_MAX, b64url, openVoice, sealVoice, unb64url } from './callCore';
import { PLAYER_NAME_MAX_LENGTH } from './identity';
import { ALL_CHANNELS, Words, channelOf, isChannel, isHeardOn, isRadioKey, isWord, newSession, radioKeyOf, radioVoiceKey, recordOfRadio, shortOf, voiceKind, type Word } from './radio';

ed.etc.sha512Sync = (...m: Uint8Array[]) => sha512(ed.etc.concatBytes(...m));

const secret = ed.utils.randomPrivateKey();
const pub = b64url(ed.getPublicKey(secret));
const sign = (bytes: Uint8Array): string => b64url(ed.sign(bytes, secret));
const isSigned = (key: string, bytes: Uint8Array, sig: string): boolean => ed.verify(unb64url(sig)!, bytes, unb64url(key)!);

const roomKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const radioKey = radioKeyOf('room-w', roomKey)!;
const word = (more: Partial<Word> = {}): Word => ({ pub, name: 'Ada', channel: 3, isMuted: false, session: newSession(), at: 1_000_000, hears: ['abcdefgh'], ...more });

describe('which radio it is', () => {
  it('goes by the welcome room and its key, however that is written', () => {
    expect(isRadioKey(radioKey)).toBe(true);
    expect(radioKeyOf('room-w', roomKey.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'))).toBe(radioKey);
    expect(radioKeyOf('room-x', roomKey)).not.toBe(radioKey);
    expect(radioKeyOf('room-w', 'short')).toBeNull();
  });
  it('has a record that says nothing of the key, and has another key itself', () => {
    const { id, nodeKeyB64 } = recordOfRadio(radioKey);
    expect(id).toMatch(/^radio-[0-9a-f]{32}$/);
    expect(atob(nodeKeyB64)).toHaveLength(32);
    expect([radioKey, roomKey]).not.toContain(nodeKeyB64);
  });
});

describe('the words', () => {
  const words = new Words(radioKey);
  it('come out as they went in', async () => {
    const said = word();
    const frame = await words.seal(said, sign);
    expect(isWord(frame)).toBe(true);
    expect(channelOf(frame)).toBeNull();
    expect(await words.open(frame, said.at + 1000, isSigned)).toEqual(said);
  });
  it('fit, with the longest name and most others there can be', async () => {
    const said = word({ name: '👩‍🚀'.repeat(PLAYER_NAME_MAX_LENGTH), isMuted: true, hears: Array.from({ length: 60 }, (_, i) => `${10_000_000 + i}`) });
    const frame = await words.seal(said, sign);
    expect(frame.length).toBeLessThanOrEqual(MEDIA_MAX);
    const read = await words.open(frame, said.at, isSigned);
    expect(read?.hears).toEqual(said.hears.slice(0, 24));
    expect(read?.name.length).toBe(PLAYER_NAME_MAX_LENGTH);
  });
  it('are none of another radio, of another player, or of another day', async () => {
    const said = word();
    const frame = await words.seal(said, sign);
    expect(await new Words(radioKeyOf('room-x', roomKey)!).open(frame, said.at, isSigned)).toBeNull();
    expect(await words.open(frame, said.at + 11 * 60_000, isSigned)).toBeNull();
    const other = b64url(ed.getPublicKey(ed.utils.randomPrivateKey()));
    expect(await words.open(await words.seal(word({ pub: other }), sign), said.at, isSigned)).toBeNull();
    const broken = frame.slice();
    broken[broken.length - 1] ^= 1;
    expect(await words.open(broken, said.at, isSigned)).toBeNull();
  });
});

describe('the channels', () => {
  it('are nine', () => {
    expect(ALL_CHANNELS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect([0, 1, 9, 10, 1.5, '1'].map(isChannel)).toEqual([false, true, true, false, false, false]);
  });
  it('each have voices of their own, that open under the key of who speaks', async () => {
    const [mine, theirs] = await Promise.all([radioVoiceKey(radioKey, { pub, session: 'a' }), radioVoiceKey(radioKey, { pub, session: 'b' })]);
    const frame = await sealVoice(Uint8Array.of(1, 2, 3), 7, mine, voiceKind(4));
    expect(channelOf(frame)).toBe(4);
    expect(await openVoice(frame, mine, voiceKind(4))).toEqual({ counter: 7, frame: Uint8Array.of(1, 2, 3) });
    expect(await openVoice(frame, mine, voiceKind(5))).toBeNull();
    expect(await openVoice(frame, theirs, voiceKind(4))).toBeNull();
    expect(channelOf(await sealVoice(Uint8Array.of(1), 1, mine))).toBeNull(); // a call's
  });
  it('link the player with whoever is on theirs and hears them', () => {
    const hears = [shortOf(pub)];
    expect(isHeardOn(3, pub, [word({ hears })])).toBe(true);
    expect(isHeardOn(3, pub, [word({ hears, channel: 4 }), word()])).toBe(false);
  });
});
