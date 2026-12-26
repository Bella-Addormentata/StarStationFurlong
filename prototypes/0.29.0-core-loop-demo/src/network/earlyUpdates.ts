/**
 * An update that comes before one it rests on waits for that one.
 *
 * Each update goes from node to node, and from a node to its pages, on a stream of its own, so a
 * small one overtakes a big one that was sent right before it. Yjs takes in at once what it can
 * of such an update, and that is what it takes *away*; what it puts in its place waits until the
 * other one is here. So for a moment whatever it changes is gone: a piece of furniture that
 * somebody set down anew vanishes from the room, and with it the panel of whoever stands at it.
 *
 * Here the whole of it waits. To a room that is the same as if it had been on its way for that
 * much longer. If what it rests on never comes, it goes into the doc as it is, after EARLY_MS:
 * Yjs then keeps the rest of it back, and what looks for that (casinoDoc.ts casinoWhole) finds
 * it there as before.
 *
 * Used by YjsSync.ts, pinned by earlyUpdates.test.ts.
 */
import * as Y from 'yjs';

/** How long one waits at most. The other is on its way already: it takes as long as a packet
 *  that is lost once and sent again. */
export const EARLY_MS = 1_000;

/** What `doc` has to have before all of `update` can go into it: the writes of which games, up to
 *  where. Nothing if it has all that; or if there is a gap in the update itself, as it is then
 *  all that somebody has who waits for the rest themselves. */
export function restsOn(update: Uint8Array, doc: Y.Doc): Map<number, number> {
  const needs = new Map<number, number>();
  /** How far each game's writes go with what this one brings. */
  const brings = new Map<number, number>();
  const rests = (client: number, clock: number): void => {
    // (What it brings may be older than what the doc has.)
    if (clock > Math.max(brings.get(client) ?? 0, Y.getState(doc.store, client))) needs.set(client, Math.max(clock, needs.get(client) ?? 0));
  };
  // (A gap in the update itself is one of these, too, and counts as if it brought that.)
  const { structs } = Y.decodeUpdate(update);
  for (const { id: { client, clock }, length } of structs) {
    rests(client, clock);
    brings.set(client, clock + length);
  }
  for (const one of structs) {
    if (!(one instanceof Y.Item)) continue;
    for (const on of [one.origin, one.rightOrigin, one.parent]) if (on instanceof Y.ID) rests(on.client, on.clock + 1);
  }
  return needs;
}

interface Early {
  update: Uint8Array;
  needs: Map<number, number>;
  timer: ReturnType<typeof setTimeout>;
}

export class EarlyUpdates {
  /** In the order they came. */
  #waiting: Early[] = [];

  constructor(private readonly doc: Y.Doc, private readonly apply: (update: Uint8Array) => void) {}

  /** One has come: it goes into the doc as soon as what it rests on is there, or `atOnce`. */
  take(update: Uint8Array, atOnce = false): void {
    const needs = atOnce ? new Map<number, number>() : restsOn(update, this.doc);
    if (needs.size > 0) {
      const early: Early = { update, needs, timer: setTimeout(() => this.take(this.#next(early), true), EARLY_MS) };
      this.#waiting.push(early);
      return;
    }
    this.apply(update);
    // Is that what another one waited for? And one for that?
    const ready = ({ needs: on }: Early): boolean => [...on].every(([client, clock]) => Y.getState(this.doc.store, client) >= clock);
    for (let next = this.#waiting.find(ready); next; next = this.#waiting.find(ready)) this.apply(this.#next(next));
  }

  /** The room is left: nothing goes into its doc any more. */
  stop(): void {
    for (const { timer } of this.#waiting.splice(0)) clearTimeout(timer);
  }

  /** It is this one's turn: it waits no more. */
  #next(early: Early): Uint8Array {
    clearTimeout(early.timer);
    this.#waiting.splice(this.#waiting.indexOf(early), 1);
    return early.update;
  }
}
