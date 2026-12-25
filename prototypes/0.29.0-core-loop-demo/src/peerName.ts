/** A name another player's game wrote, as one short line of `most` characters at most, or
 *  `fallback` for none. (Escape it all the same before it goes into HTML.) */
export function peerName(value: unknown, most: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  // Cut before the replace: a name may be megabytes long.
  const line = value.slice(0, 4 * most).replace(/[\p{C}\s]+/gu, ' ').trim();
  return [...line].slice(0, most).join('').trim() || fallback;
}
