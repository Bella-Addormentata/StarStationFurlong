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
import { bringChipsOver, subscribeCasino } from './casinoDoc';

/** The copy of a room on this computer may be from before the player's last bets at
 *  another one. Where nobody who keeps the room answers for it, it counts once
 *  nothing came in for this long. */
const QUIET_MS = 8_000;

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
  /** There may be chips to bring… */
  let due = false;
  /** …since then. */
  let since = 0;
  /** The counts of what they have at their other computers. */
  const counts = new Set<string>();
  const changed = (): void => {
    due = true;
    since = now();
  };
  // Another room, or one of the counts; or a slot machine that they run may be run
  // from another computer of theirs now, which takes no chips to change hands.
  subscribeCasino((keys) => {
    if (!keys || [...keys].some((key) => counts.has(key) || key.startsWith('slot-funding:'))) changed();
  });
  return {
    look() {
      changed();
      for (const id of others()) counts.add(`bal:${id}`);
    },
    used() {
      if (!due) return;
      const where = room();
      if (where === null || (where === 'copy' && now() - since < QUIET_MS)) return;
      const chips = bringChipsOver(others(), me());
      if (chips === null) return;
      due = false;
      if (chips > 0) came(chips);
    },
  };
}
