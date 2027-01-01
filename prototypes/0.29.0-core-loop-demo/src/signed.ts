/**
 * ✍️ Is that the signature of whoever it says it is from? Of what comes out of a printer and bears somebody's word: a ticket (tickets.ts), a diploma
 * (diplomas.ts) and a business card (cards.ts). A panel asks that each time it is drawn, and it takes a moment to find out, so the answer is kept.
 * It counts only as it is written down in the one right way: then the same paper has one name.
 *
 * Pinned by tickets.test.ts.
 */

import type { Named } from './crates';
import { verifyIdentityStrict } from './keypair';

const looked = new Map<string, boolean>();
export function isSignedBy({ key }: Named, bytes: Uint8Array, sig: string): boolean {
  const of = `${key} ${sig} ${new TextDecoder().decode(bytes)}`;
  let is = looked.get(of);
  if (is === undefined) {
    if (looked.size > 500) looked.clear();
    looked.set(of, is = verifyIdentityStrict(key, bytes, sig));
  }
  return is;
}
/** As long as a signature is, as it is written down. */
export const isSignature = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{86}$/.test(value);
/** …before there is one. */
export const UNSIGNED = 'x'.repeat(86);
