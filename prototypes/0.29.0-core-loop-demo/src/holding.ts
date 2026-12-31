/**
 * ✋ What a fox has with it, kept up on its rig (voxelCharacter.ts hold): a piece in its arms, 🧵 a
 * spool of yarn, roll of fabric or 📖 book in its paws (spoolHere.ts), 🧱 or metal for a machine (blocksHere.ts), 🧑‍🏭 or parts for a module, out in space (handFitting.ts), or 🛒 a pallet jack that it has by the handle. For the player's own (armsUI.ts), and for
 * everybody else's in the room (world.ts dressPeer).
 *
 * Pinned by holding.test.ts.
 */

import { JACK } from './arms';
import type { Held } from './arms';
import { PAPER, isPrint, type BookKind, type PageKind } from './bookKinds';
import { bookIn } from './books';
import { buildLoad } from './fitLoad';
import type { FitSaid } from './handFitting';
import { buildBlocks, buildHeld, buildPrint, buildRoll, buildSpool } from './heldView';
import type { HeldView } from './heldView';
import { JackView } from './jackView';
import type { Stock } from './machining';
import type { MadeKind } from './ore';
import { isRoll } from './rollKinds';

export class Holding {
  /** The jack, for as long as it has one. */
  jack: JackView | null = null;
  /** 📖 A book that this game had not been told of yet as it was shown. */
  private unknown: { kind: BookKind | PageKind; again(): void } | null = null;

  constructor(private readonly rig: { hold(held: HeldView | null): void }) {}

  /** It has this from now on, or nothing but a spool of that yarn, or that roll or book, which it `reads`, or metal for
   *  a machine, or parts for a module, if that. A jack stays the same one whatever is on it, and goes on from where it is. */
  show(held: Held | null, yarn: MadeKind | null = null, blocks: Stock | null = null, reads = false, fits: FitSaid | null = null): void {
    this.unknown = !held && isPrint(yarn) && yarn !== PAPER && !bookIn(yarn) ? { kind: yarn, again: () => this.show(held, yarn, blocks, reads, fits) } : null;
    this.jack = held?.kind === JACK ? this.jack ?? new JackView() : null;
    if (held) this.jack?.show(held);
    this.rig.hold(this.jack ?? (held ? buildHeld(held) : yarn ? (isRoll(yarn) ? buildRoll(yarn) : isPrint(yarn) ? buildPrint(yarn, reads) : buildSpool(yarn)) : blocks ? buildBlocks(blocks) : fits ? buildLoad(fits) : null));
  }

  /** Once a frame: 📖 by now it may be known what that book looks like. */
  tend(): void {
    if (this.unknown && bookIn(this.unknown.kind)) this.unknown.again();
  }
}
