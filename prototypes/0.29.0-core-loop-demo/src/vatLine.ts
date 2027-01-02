/**
 * 🧬 The line at the clone vats (Dorkmo, 2026-12-26: "how do we manage multiple
 * people cloning at the same time? should we have a "waiting for clone vat"
 * notice on the spacephone").
 *
 * A vat makes one clone at a time. Whoever is to come out of one in a room has a
 * place in the room's line, a shared map with one entry for each player:
 *
 *  - without `vat` they wait. The one who came first takes the first vat that is
 *    free, the one they picked (spawnPoint.ts) before others;
 *  - with `vat` it is theirs, and they are on their way to it from another room;
 *  - `step: 'in'` while it drains and opens and they walk out, and 'out' while it
 *    shuts and fills again. Then the entry goes.
 *
 * Every game plays the room's vats from these entries, so that all see who comes
 * out. There is no server to give the turns: two who take one vat at the same
 * moment both see it a moment later, and it is the one's who came first.
 *
 * An entry is renewed every few seconds, and one that isn't any more is that of a
 * player who has gone. How long ago that was, each game measures by its own clock,
 * from when it saw the entry change, since computers' clocks differ. Older games
 * have no entries: they come out at once, as before.
 *
 * 🧬 A quad vat has four tanks, and each counts as a vat here (vatSpots.ts).
 *
 * Here are the rules and the words. main.ts asks and shows, world.ts holds the
 * clone back until it is its turn.
 */

import { vatOfTank } from './vatSpots';

/** The room's shared map, by player id (identity.ts). */
export const VAT_LINE_MAP = 'vatLine';

/** What one clone takes, from the full tank to the full tank: what the notice counts with. */
export const VAT_TURN_S = 10;
/** The door shutting and the tank filling again (furniture.ts), after which the next one may. */
export const VAT_REFILL_MS = 4_000;
/** An entry is renewed this often… */
export const BEAT_MS = 3_000;
/** …and one that wasn't for this long is that of somebody who is gone. */
export const GONE_MS = 12_000;
/** Nobody has a vat for longer than this, whatever is the matter there. */
export const HOLD_MAX_MS = 30_000;
/** At a start of the game, and for one who has left their room already, the wait
 *  ends after this. They step out beside the vat then. */
export const ROOM_WAIT_MS = 30_000;
/** In the room, a vat they took is theirs only once this long nobody was seen to
 *  have taken it at the same moment: the word of that takes a while to get here. */
export const SETTLE_MS = 500;

export interface VatPlaceEntry {
  /** When they came into the line: the order. */
  at: number;
  /** When it was last renewed, by the clock of the player's computer. */
  beat: number;
  vat?: string;
  step?: 'in' | 'out';
}

/** The entry as it stands in the map, or null for anything else there. */
export function asPlace(raw: unknown): VatPlaceEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const { at, beat, vat, step } = raw as Record<string, unknown>;
  if (typeof at !== 'number' || !Number.isFinite(at) || typeof beat !== 'number' || !Number.isFinite(beat)) return null;
  const theirs = typeof vat === 'string' && vat !== '' ? vat : undefined;
  return {
    at,
    beat,
    ...(theirs ? { vat: theirs } : {}),
    ...(theirs && (step === 'in' || step === 'out') ? { step } : {}),
  };
}

type Line = ReadonlyMap<string, VatPlaceEntry>;

const earlier = (a: [string, VatPlaceEntry], b: [string, VatPlaceEntry]): number =>
  a[1].at - b[1].at || (a[0] < b[0] ? -1 : 1);

/** Whose each vat is that somebody has. */
export function vatHolders(line: Line): Map<string, string> {
  const whose = new Map<string, string>();
  for (const [id, { vat }] of [...line].sort(earlier)) if (vat && !whose.has(vat)) whose.set(vat, id);
  return whose;
}

export interface Standing {
  /** The vat they can take now, or null: they wait. */
  take: string | null;
  /** How many come before them. */
  ahead: number;
  /** About how long that takes. */
  seconds: number;
}

/** Where `me` stands in the line, in a room with these vats. `prefer`: the one they picked, a tank or a vat with
 *  several. */
export function standing(line: Line, vats: readonly string[], me: string, prefer: string | null = null): Standing {
  const whose = vatHolders(line);
  const theirs = vats.find((v) => whose.get(v) === me);
  if (theirs) return { take: theirs, ahead: 0, seconds: VAT_TURN_S };
  const free = vats.filter((v) => !whose.has(v));
  const busy = vats.length - free.length;
  // One whose vat went to somebody before them waits like the rest.
  const waiting = [...line].filter(([id, { vat }]) => !vat || (vats.includes(vat) && whose.get(vat) !== id)).sort(earlier);
  const before = Math.max(0, waiting.findIndex(([id]) => id === me));
  const ahead = busy + before;
  return {
    take: before === 0 && free.length > 0 ? free.find((v) => v === prefer) ?? free.find((v) => vatOfTank(v) === prefer) ?? free[0] : null,
    ahead,
    seconds: VAT_TURN_S * Math.max(1, Math.floor(ahead / Math.max(1, vats.length))),
  };
}

/** Which entries are those of players who are still there, as one game sees it. */
export class LineWatch {
  private seen = new Map<string, { beat: number; vat?: string; at: number; since: number }>();

  /** `now` runs by itself (performance.now), `wall` is the computer's clock. */
  live(entries: Iterable<[string, unknown]>, now: number, wall: number): Map<string, VatPlaceEntry> {
    const line = new Map<string, VatPlaceEntry>();
    const seen: typeof this.seen = new Map();
    for (const [id, raw] of entries) {
      const place = asPlace(raw);
      if (!place) continue;
      const was = this.seen.get(id);
      const at = !was
        // Seen for the first time, it may have lain there since long ago. If it is
        // only their clock that is off, the next renewal shows it.
        ? (wall - place.beat > GONE_MS ? -Infinity : now)
        : was.beat === place.beat ? was.at : now;
      const since = was && was.vat === place.vat ? was.since : now;
      seen.set(id, { beat: place.beat, vat: place.vat, at, since });
      if (now - at < GONE_MS && (!place.vat || now - since < HOLD_MAX_MS)) line.set(id, place);
    }
    this.seen = seen;
    return line;
  }
}

/** Somebody else who has a vat of the room, for world.ts. */
export interface VatGuest {
  who: string;
  /** Their fox here, or null where that is not known. */
  peer: string | null;
  vat: string;
  step?: 'in' | 'out';
}

/** What the line needs of a shared map (a Y.Map, or a test's own). */
export interface LineMap {
  get(id: string): unknown;
  set(id: string, place: VatPlaceEntry): void;
  delete(id: string): void;
  entries(): Iterable<[string, unknown]>;
}

export interface VatPlaceDeps {
  me: string;
  /** Undefined while the room is not to be had. */
  map(): LineMap | undefined;
  /** The room's vats, in the order in which they are taken. */
  vats(): readonly string[];
  /** The one the player picked there. */
  prefer(): string | null;
  /** How long a vat they took has to be theirs before they go. */
  settleMs: number;
  now(): number;
  wall(): number;
}

/** The player's own place in one room's line. `step` it a few times a second. */
export class VatPlace {
  private readonly watch = new LineWatch();
  private mine: VatPlaceEntry | null = null;
  private takenAt = 0;
  private beatAt = 0;
  private outAt = 0;

  constructor(private readonly d: VatPlaceDeps) {}

  /** They are in the line, wait or not. */
  get stands(): boolean {
    return this.mine !== null;
  }

  /** The room has no vat, so there is nothing to wait for. */
  get vatless(): boolean {
    return this.d.vats().length === 0;
  }

  /** They come out of a vat just now, or it shuts behind them. */
  get inVat(): boolean {
    return this.mine?.step !== undefined;
  }

  line(): Map<string, VatPlaceEntry> {
    return this.watch.live(this.d.map()?.entries() ?? [], this.d.now(), this.d.wall());
  }

  where(): Standing {
    return standing(this.line(), this.d.vats(), this.d.me, this.d.prefer());
  }

  /** Come into the line, or go on with the place from before the trip here. The vat
   *  that is theirs now, or null: not yet. */
  ask(): string | null {
    const map = this.d.map();
    if (!map) return null;
    const line = this.line();
    if (!this.mine || this.mine.step) {
      const kept = line.get(this.d.me);
      const last = Math.max(0, ...[...line].filter(([id]) => id !== this.d.me).map(([, p]) => p.at));
      this.put(kept && !kept.step ? { at: kept.at, beat: 0, ...(kept.vat ? { vat: kept.vat } : {}) } : { at: Math.max(this.d.wall(), last + 1), beat: 0 });
      line.set(this.d.me, this.mine!);
      this.takenAt = this.d.now();
    }
    const mine = this.mine!;
    if (mine.vat && vatHolders(line).get(mine.vat) !== this.d.me) this.put({ at: mine.at, beat: 0 }); // somebody was before them
    line.set(this.d.me, this.mine!);
    const { take } = standing(line, this.d.vats(), this.d.me, this.d.prefer());
    if (take && this.mine!.vat !== take) {
      this.put({ at: mine.at, beat: 0, vat: take });
      this.takenAt = this.d.now();
    }
    this.step();
    return take && this.d.now() - this.takenAt >= this.d.settleMs ? take : null;
  }

  /** The tank begins to drain around them. */
  enter(vat: string): void {
    this.put({ at: this.mine?.at ?? this.d.wall(), beat: 0, vat, step: 'in' });
  }

  /** They are clear of the door. */
  leave(): void {
    if (this.mine?.step !== 'in') return;
    this.outAt = this.d.now();
    this.put({ ...this.mine, step: 'out' });
  }

  /** Out of the line, and the vat is somebody else's. */
  drop(): void {
    if (!this.mine) return;
    this.mine = null;
    this.d.map()?.delete(this.d.me);
  }

  /** Renew the entry while it stands, and take it away once the tank is full again. */
  step(): void {
    if (!this.mine) return;
    if (this.mine.step === 'out' && this.d.now() - this.outAt >= VAT_REFILL_MS) this.drop();
    else if (this.d.now() - this.beatAt >= BEAT_MS) this.put(this.mine);
  }

  private put(place: VatPlaceEntry): void {
    this.beatAt = this.d.now();
    this.mine = { ...place, beat: this.d.wall() };
    this.d.map()?.set(this.d.me, this.mine);
  }
}

/** "Waiting for the clone vat in Kim's Lab: 2 ahead of you, about 20 seconds." Nothing
 *  once nobody is: the vat is theirs in a moment. */
export function waitLine({ ahead, seconds }: Pick<Standing, 'ahead' | 'seconds'>, room = ''): string {
  return ahead > 0 ? `Waiting for the clone vat${room ? ` in ${room}` : ''}: ${ahead} ahead of you, about ${seconds} seconds.` : '';
}
