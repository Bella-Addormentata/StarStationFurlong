/**
 * 🎰🖥️ The player's chips, at whichever of their computers they play (owner,
 * 2026-12-23: "Contacts and chips on every computer"). A room counts chips by
 * what it knows each computer as (identity.ts `getPlayerId`, casinoDoc.ts CHIP
 * LEDGER), so the ones a player won at one computer were not there for them at the
 * next. They are where the player is now: with a key or a click in a room, what it
 * has for them at their other computers comes to this one. Which those are is on
 * the list that goes along with the player (myThings.ts).
 *
 * That takes a key or a click each time: two computers left on in one room would go
 * on taking the chips from each other.
 */
import { bringChipsOver, subscribeCasinoKey } from './casinoDoc';

/** In a room that nobody else has answered for, the copy of it on this computer
 *  may be from before the player's last bets at another one. It counts after this
 *  long, for there may be nobody. */
const ALONE_MS = 15_000;

export interface ChipsFollowDeps {
  /** What a room knows this computer as… */
  me(): string;
  /** …and the player's other ones. */
  others(): readonly string[];
  /** The room the player is in: as it is now, or only the copy of it that this
   *  computer has. Null while they are in none. */
  room(): 'live' | 'copy' | null;
  /** So many came over just now. */
  came(chips: number): void;
  now(): number;
}

export interface ChipsFollow {
  /** The player is in a room, or another computer of theirs is known. */
  look(): void;
  /** They pressed or clicked something. */
  used(): void;
}

export function createChipsFollow({ me, others, room, came, now }: ChipsFollowDeps): ChipsFollow {
  /** There may be chips to bring. */
  let due = true;
  /** Since when there is only a copy to go by. */
  let alone: number | null = null;
  const watched = new Set<string>();
  /** The counts changed, or they are another room's now. */
  const changed = (): void => {
    due = true;
    alone = null;
  };
  return {
    look() {
      changed();
      for (const id of others()) {
        if (watched.has(id)) continue;
        watched.add(id);
        subscribeCasinoKey(`bal:${id}`, changed);
      }
    },
    used() {
      if (!due) return;
      const where = room();
      if (where === null) return;
      if (where === 'copy' && now() - (alone ??= now()) < ALONE_MS) return;
      const chips = bringChipsOver(others(), me());
      if (chips === null) return;
      due = false;
      if (chips > 0) came(chips);
    },
  };
}
