/** A name another player's game wrote, as one short line of `most` characters at most, or
 *  `fallback` for none. (Escape it all the same before it goes into HTML.) */
export function peerName(value: unknown, most: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  // Cut before the replace: a name may be megabytes long.
  const line = value.slice(0, 4 * most).replace(/[\p{C}\s]+/gu, ' ').trim();
  return [...line].slice(0, most).join('').trim() || fallback;
}

/** …and something longer that they wrote, in `rows` lines at most, none of them empty after another empty one; '' for nothing.
 *  (Of what can't be seen only what joins letters, or keeps them apart, stays.) */
export function peerText(value: unknown, most: number, rows: number): string {
  if (typeof value !== 'string') return '';
  const lines = value.slice(0, 4 * most).split(/\r\n|[\r\n]/).map((line) => line.replace(/(?![\u200c\u200d])[\p{C}\s]+/gu, ' ').trim());
  const all = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim().split('\n').slice(0, rows).join('\n');
  return [...all].slice(0, most).join('').trim();
}
