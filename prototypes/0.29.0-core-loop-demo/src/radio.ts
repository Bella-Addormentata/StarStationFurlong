/**
 * 📻 The radio of a station: nine channels for everybody aboard, and those outside in a space suit (Dorkmo 2026-12-31: "space walkers
 * could join a walkie talkie channel with voice communication so they don't have to push to talk", "9 channels that the players can
 * cycle through"). Here is what of it needs neither a network nor a page:
 *
 *  - Which radio it is. All nine channels go over one shared record, held by the nodes of those who have their radio on and by nobody
 *    else (openRecord.ts). It is found, and all that goes over it sealed, by the RADIO KEY, which is worked out from the key of the
 *    station's welcome room. That leads one way only: whoever has the radio key can't get into any room by it.
 *  - The word that everybody with their radio on sends every two seconds: who they are, which channel they are on, and whom of the others
 *    they hear. It is signed by them. So nobody has to be asked who is there, and whoever is gone is off it a few seconds later.
 *  - Their voice, as on a call (callCore.ts sealVoice), under a key of its own for each time that they tune to it.
 *
 * It is an open radio: whoever has the radio key can listen on all nine channels. Someone with a program of their own could do that
 * without saying that they are there, or speak in the name of somebody whose key they have. What is private belongs in a call.
 *
 * Pure. Pinned by radio.test.ts. (radioNet.ts sends and hears, radioHere.ts turns it on and off.)
 */

import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils';
import { MEDIA_MAGIC, MEDIA_MAX, b64url, unb64url, voiceKeyFor } from './callCore';
import { PLAYER_NAME_MAX_LENGTH } from './identity';

export const CHANNELS = 9;
export const ALL_CHANNELS: readonly number[] = Array.from({ length: CHANNELS }, (_, i) => i + 1);
export const isChannel = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= CHANNELS;

/** Everybody says that they are there this often, and is gone after so long without a word, ms. */
export const WORD_MS = 2_000;
export const GONE_MS = 7_000;
/** A word whose clock is off by more than this doesn't count: it may be one that somebody recorded. */
const CLOCK_MS = 10 * 60_000;
/** Somebody is speaking for so long after the last that was heard of them, ms. */
export const SPEAKS_MS = 350;

// ── Which radio ──────────────────────────────────────────────────────────────

/** 32 bytes, as text. */
const isKey = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export const isRadioKey = isKey;

/** The radio key of the station whose welcome room this is, by that room's own key. */
export function radioKeyOf(welcomeRoomId: string, roomKeyB64: string): string | null {
  const key = unb64url(roomKeyB64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  return key && key.length === 32 ? b64url(hmac(sha256, key, utf8ToBytes(`ssf-radio:v1|${welcomeRoomId}`))) : null;
}
/** The record that it goes over, and the key that the nodes go by. */
export function recordOfRadio(radioKey: string): { id: string; nodeKeyB64: string } {
  const made = (what: string): Uint8Array => sha512(utf8ToBytes(`ssf-radio-${what}:v1|${radioKey}`)).subarray(0, 32);
  return { id: `radio-${bytesToHex(made('record')).slice(0, 32)}`, nodeKeyB64: btoa(String.fromCharCode(...made('key'))) };
}

// ── What goes over it ────────────────────────────────────────────────────────

/** The second byte of what is on the media lane: a word, or a voice on one of the channels. (A call's is callCore.ts MEDIA_OPUS.) */
const WORD = 0x10;
export const voiceKind = (channel: number): number => WORD + channel;
/** Which channel a voice is on, or null if it is something else. */
export function channelOf(frame: Uint8Array): number | null {
  const channel = frame[0] === MEDIA_MAGIC ? frame[1] - WORD : 0;
  return isChannel(channel) ? channel : null;
}
export const isWord = (frame: Uint8Array): boolean => frame[0] === MEDIA_MAGIC && frame[1] === WORD;

/** What somebody says of themselves. */
export interface Word {
  /** Their identity key. */
  pub: string;
  name: string;
  /** 0: they have just turned it off. */
  channel: number;
  isMuted: boolean;
  /** Drawn anew each time that they tune to a radio: their voice goes by it. */
  session: string;
  /** By their clock, ms. */
  at: number;
  /** Whom they have heard lately, on any channel: the first letters of their keys (shortOf). */
  hears: string[];
}
/** So many of those does one name. */
const MOST_HEARD = 24;
export const shortOf = (pub: string): string => pub.slice(0, 8);

type Told = readonly [pub: string, name: string, channel: number, isMuted: 0 | 1, session: string, at: number, hears: string];
const toldBytes = (record: string, told: Told): Uint8Array => utf8ToBytes(`ssf-radio-word:v1|${record}|${JSON.stringify(told)}`);

async function sealKey(radioKey: string): Promise<CryptoKey> {
  const raw = hmac(sha256, utf8ToBytes(radioKey), utf8ToBytes('ssf-radio-seal:v1'));
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const HEAD = Uint8Array.of(MEDIA_MAGIC, WORD);
const NONCE = 12;

/** The words of one radio, sealed and signed, and read again. */
export class Words {
  private readonly record: string;
  private readonly key: Promise<CryptoKey>;
  constructor(radioKey: string) {
    this.record = recordOfRadio(radioKey).id;
    this.key = sealKey(radioKey);
  }
  async seal({ pub, name, channel, isMuted, session, at, hears }: Word, sign: (bytes: Uint8Array) => string): Promise<Uint8Array> {
    const told: Told = [pub, name.slice(0, PLAYER_NAME_MAX_LENGTH), channel, isMuted ? 1 : 0, session, at, hears.slice(0, MOST_HEARD).join('')];
    const text = utf8ToBytes(JSON.stringify([...told, sign(toldBytes(this.record, told))]));
    const nonce = crypto.getRandomValues(new Uint8Array(NONCE));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: HEAD }, await this.key, text as BufferSource));
    const frame = concatBytes(HEAD, nonce, sealed);
    if (frame.length > MEDIA_MAX) throw new Error('a word that is too long');
    return frame;
  }
  /** What it says, if it is one of this radio, and signed by who says it. */
  async open(frame: Uint8Array, now: number, isSigned: (pub: string, bytes: Uint8Array, sig: string) => Promise<boolean> | boolean): Promise<Word | null> {
    if (!isWord(frame)) return null;
    try {
      const nonce = frame.slice(HEAD.length, HEAD.length + NONCE);
      const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: HEAD }, await this.key, frame.slice(HEAD.length + NONCE));
      const [sig, word] = asWord(JSON.parse(new TextDecoder().decode(text)));
      if (!word || Math.abs(word.at - now) > CLOCK_MS) return null;
      const { pub, name, channel, isMuted, session, at, hears } = word;
      return (await isSigned(pub, toldBytes(this.record, [pub, name, channel, isMuted ? 1 : 0, session, at, hears.join('')]), sig)) ? word : null;
    } catch {
      return null;
    }
  }
}

function asWord(raw: unknown): [sig: string, word: Word | null] {
  if (!Array.isArray(raw) || raw.length !== 8) return ['', null];
  const [pub, name, channel, muted, session, at, hears, sig] = raw as unknown[];
  const isGood = isKey(pub) && typeof name === 'string' && name.length <= PLAYER_NAME_MAX_LENGTH && (channel === 0 || isChannel(channel)) && (muted === 0 || muted === 1)
    && typeof session === 'string' && /^[A-Za-z0-9_-]{22}$/.test(session) && Number.isSafeInteger(at)
    && typeof hears === 'string' && hears.length % 8 === 0 && hears.length <= 8 * MOST_HEARD && typeof sig === 'string';
  if (!isGood) return ['', null];
  return [sig as string, { pub: pub as string, name: name as string, channel: channel as number, isMuted: muted === 1, session, at: at as number, hears: (hears as string).match(/.{8}/g) ?? [] }];
}

export const newSession = (): string => b64url(crypto.getRandomValues(new Uint8Array(16)));

/** The key that somebody's voice is sealed under for as long as they are tuned to it. A new one each time: no two frames may ever go under
 *  the same key and number. */
export const radioVoiceKey = (radioKey: string, { pub, session }: Pick<Word, 'pub' | 'session'>): Promise<CryptoKey> =>
  voiceKeyFor(hmac(sha256, utf8ToBytes(radioKey), utf8ToBytes(`ssf-radio-voice:v1|${session}`)), pub);

// ── The light ────────────────────────────────────────────────────────────────

/** off: it is turned off. looking: the way to the others is not open yet. alone: nobody else is on this channel, or none who hears the
 *  player. linked: somebody is, and does: that is the green one. */
export type Light = 'off' | 'looking' | 'alone' | 'linked';
export const LIGHTS: Readonly<Record<Light, string>> = { linked: '#39ff6a', alone: '#ffb23e', looking: '#ffb23e', off: '#3a2f26' };

/** Is there anybody on that channel who hears this player? */
export const isHeardOn = (channel: number, pub: string, others: Iterable<Word>): boolean =>
  [...others].some((word) => word.channel === channel && word.hears.includes(shortOf(pub)));
