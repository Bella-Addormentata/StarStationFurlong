/**
 * 🧬 Asks the modules of other vats whether they are ready (cloneTrip.ts), while the page is
 * open that offers them. A room that this computer keeps a copy of (roomPasses.ts) is read as
 * it is at that moment. For any other a session is opened for as long as it takes to read it
 * (roomSession.ts), a few at a time.
 *
 * Pinned by vatAsk.test.ts.
 */

import type * as Y from 'yjs';
import type { VatAnswer, VatToOffer } from './cloneTrip';

/** So many are asked at the same time. */
export const ASKED_AT_ONCE = 3;

export interface VatAskDeps {
  /** The copy that is kept of a room, if it is up to date. */
  kept(roomId: string): Y.Doc | undefined;
  /** Opens a copy to read, or null: nobody answers, or there is no way there. */
  open(vat: VatToOffer): Promise<{ doc: Y.Doc; close(): void } | null>;
  terms(doc: Y.Doc, roomId: string): Exclude<VatAnswer, string>;
  /** One of them has answered. */
  changed(): void;
}

export class VatAsker {
  private readonly said = new Map<string, VatAnswer>();
  private toAsk: VatToOffer[] = [];
  private asking = 0;
  /** Which opening of the page this is: whoever answers to one before is not heard. */
  private round = 0;

  constructor(private readonly deps: VatAskDeps) {}

  /** The page opens: ask all of these anew, the first ones first. */
  ask(vats: readonly VatToOffer[]): void {
    this.stop();
    this.toAsk = vats.filter(({ roomId }) => !this.deps.kept(roomId));
    for (const { roomId } of this.toAsk) this.said.set(roomId, 'asking');
    while (this.asking < ASKED_AT_ONCE && this.toAsk.length > 0) void this.next(this.round);
  }

  /** The page is closed. */
  stop(): void {
    this.round++;
    this.toAsk = [];
    this.asking = 0;
    this.said.clear();
  }

  answer(roomId: string): VatAnswer {
    const kept = this.deps.kept(roomId);
    return kept ? this.deps.terms(kept, roomId) : this.said.get(roomId) ?? 'silent';
  }

  private async next(round: number): Promise<void> {
    this.asking++;
    for (let vat = this.toAsk.shift(); vat; vat = round === this.round ? this.toAsk.shift() : undefined) {
      const copy = await this.deps.open(vat).catch(() => null);
      const answer = copy ? this.deps.terms(copy.doc, vat.roomId) : 'silent';
      copy?.close();
      if (round !== this.round) return;
      this.said.set(vat.roomId, answer);
      this.deps.changed();
    }
    if (round === this.round) this.asking--;
  }
}
