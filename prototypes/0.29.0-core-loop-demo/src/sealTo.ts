/**
 * 🔏 A few lines for one player alone, on a record that everybody reads (the market's board): only who has the secret
 * can open them.
 *
 * Whoever is to get them says a public key first (`keyOf`), out of a secret that never leaves their computers. The
 * writer makes a key pair for that one time, and what the two public keys have in common only the two secrets know
 * (ECDH, on the curve that the players' identities are on). Out of that come a pad as long as the text and a key for
 * the seal. This is ECIES as in SEC 1, with XOR and HMAC: no pad is used twice, as no two texts have the same pair.
 *
 * It doesn't say who wrote it. That is up to the record that has it, which is signed.
 *
 * Pure: no DOM, no docs. Pinned by sealTo.test.ts.
 */

import * as ed from '@noble/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha512';
import { b64url, unb64url } from './callCore';

const KEY = 32;
const TAG = 16;
/** (As much as HKDF gives with SHA-512, and more than fits on the board.) */
export const MOST_SEALED = 8_000;

const pairOf = (secret: Uint8Array) => {
  ed.etc.sha512Sync ??= (...parts: Uint8Array[]) => sha512(ed.etc.concatBytes(...parts));
  const { scalar, pointBytes } = ed.utils.getExtendedPublicKey(secret);
  return { scalar, pub: pointBytes };
};

/** The public key that goes with a secret of 32 bytes. */
export const keyOf = (secret: Uint8Array): string => b64url(pairOf(secret).pub);

/** The pad and the seal's key for this pair, or null where there is no such key. `about`: what it is for, so that nobody
 *  can put it somewhere else. */
function sharedOf(scalar: bigint, theirs: Uint8Array, once: Uint8Array, to: Uint8Array, about: string, length: number): { pad: Uint8Array; seal: Uint8Array } | null {
  try {
    // (Times eight, as the curve has a few points that are the same for every secret.)
    const point = ed.ExtendedPoint.fromHex(theirs).clearCofactor();
    if (point.is0()) return null;
    const info = ed.etc.concatBytes(once, to, new TextEncoder().encode(about));
    const all = hkdf(sha512, point.multiply(scalar).toRawBytes(), 'ssf-sealed-to:v1', info, KEY + length);
    return { seal: all.subarray(0, KEY), pad: all.subarray(KEY) };
  } catch {
    return null;
  }
}
const under = (text: Uint8Array, pad: Uint8Array): Uint8Array => text.map((byte, i) => byte ^ pad[i]);
const tagOf = (seal: Uint8Array, text: Uint8Array): Uint8Array => hmac(sha512, seal, text).subarray(0, TAG);

/** The text for whoever said that key, or null where that is none, or the text is too long. */
export function sealTo(key: string, text: string, about: string): string | null {
  const [to, plain] = [unb64url(key), new TextEncoder().encode(text)];
  if (to?.length !== KEY || plain.length > MOST_SEALED) return null;
  const { scalar, pub: once } = pairOf(ed.etc.randomBytes(KEY));
  const shared = sharedOf(scalar, to, once, to, about, plain.length);
  if (!shared) return null;
  const sealed = under(plain, shared.pad);
  return b64url(ed.etc.concatBytes(once, tagOf(shared.seal, sealed), sealed));
}

/** What it says, or null where it is for somebody else, or about something else, or was changed. */
export function openSealed(secret: Uint8Array, text: string, about: string): string | null {
  const bytes = unb64url(text);
  if (!bytes || bytes.length < KEY + TAG || bytes.length > KEY + TAG + MOST_SEALED) return null;
  const [once, tag, sealed] = [bytes.subarray(0, KEY), bytes.subarray(KEY, KEY + TAG), bytes.subarray(KEY + TAG)];
  const { scalar, pub: to } = pairOf(secret);
  const shared = sharedOf(scalar, once, once, to, about, sealed.length);
  if (!shared || tagOf(shared.seal, sealed).some((byte, i) => byte !== tag[i])) return null;
  return new TextDecoder().decode(under(sealed, shared.pad));
}
