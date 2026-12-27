/**
 * 🧭 The line to the module that a travel plan is about (travelPlan.ts). It stays open while the
 * page is up, so that the plan goes by what the module says now: a gate that opens, a vat that
 * somebody fills. A module that doesn't answer is called again.
 *
 * Pinned by travelLine.test.ts.
 */

import type { RoomSession } from './roomSession';
import type { TravelFacts } from './travelPlan';

export type OpenLine = Pick<RoomSession, 'doc' | 'lost' | 'close'>;

/** So long after a call without an answer. */
export const CALL_AGAIN_MS = 10_000;

export class TravelLine {
  /** Has the module answered since the page came up? */
  reach: TravelFacts['reach'] = 'asking';
  private to: string | null = null;
  private line: OpenLine | null = null;
  /** Which opening of the page this is: whoever answers to one before is not heard. */
  private round = 0;

  constructor(private readonly changed: () => void) {}

  /** What the module says, while the line is open. */
  get doc(): OpenLine['doc'] | undefined {
    return this.line?.doc;
  }

  /** The page of the plan for this module is up. `call` opens a line to it, or answers null
   *  where nobody does. (The same one as before: that line is kept.) */
  start(roomId: string, call: () => Promise<OpenLine | null>): void {
    if (this.to === roomId) return;
    this.stop();
    this.to = roomId;
    void this.keep(call, this.round);
  }

  /** …and it is closed. */
  stop(): void {
    if (this.to === null) return;
    this.to = null;
    this.round++;
    this.line?.close();
    this.line = null;
    this.reach = 'asking';
  }

  private async keep(call: () => Promise<OpenLine | null>, round: number): Promise<void> {
    const isOver = (): boolean => round !== this.round;
    while (!isOver()) {
      const line = await call().catch(() => null);
      if (isOver()) return line?.close();
      this.line = line;
      this.reach = line ? 'answered' : 'silent';
      this.changed();
      // (A line that this game closes itself is never lost, and nobody waits any more then.)
      await (line ? line.lost : new Promise((done) => setTimeout(done, CALL_AGAIN_MS)));
    }
  }
}
