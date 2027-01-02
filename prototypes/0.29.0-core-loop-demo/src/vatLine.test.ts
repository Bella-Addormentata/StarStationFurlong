/** 🧬 The line at the clone vats: who is next, who is gone, and what the notice says. */
import { describe, expect, it } from 'vitest';
import {
  BEAT_MS, GONE_MS, HOLD_MAX_MS, LineWatch, SETTLE_MS, VAT_REFILL_MS, VatPlace, asPlace, standing, vatHolders, waitLine,
  type VatPlaceEntry,
} from './vatLine';

const line = (entries: Record<string, Partial<VatPlaceEntry>>): Map<string, VatPlaceEntry> =>
  new Map(Object.entries(entries).map(([id, p]) => [id, { at: 0, beat: 0, ...p }]));

describe('who is next', () => {
  it('takes the vat at once when nobody has it', () => {
    expect(standing(line({ me: {} }), ['v1'], 'me')).toMatchObject({ take: 'v1', ahead: 0 });
  });

  it('takes the vat the player picked where that is free, and any other one before waiting', () => {
    expect(standing(line({ me: {} }), ['v1', 'v2'], 'me', 'v2').take).toBe('v2');
    expect(standing(line({ kim: { vat: 'v2', step: 'in' }, me: { at: 5 } }), ['v1', 'v2'], 'me', 'v2').take).toBe('v1');
    expect(standing(line({ me: {} }), ['v1'], 'me', 'gone').take).toBe('v1');
  });

  it('🧬 takes a tank of the quad vat that the player picked, any that is free, and has four out of it at once', () => {
    const tanks = ['q#1', 'q#2', 'q#3', 'q#4', 'v1'];
    expect(standing(line({ kim: { vat: 'q#1', step: 'in' }, me: { at: 5 } }), tanks, 'me', 'q').take).toBe('q#2');
    expect(standing(line({ me: {} }), ['v1', ...tanks.slice(0, 4)], 'me', 'q').take).toBe('q#1');
    const four = line({ a: { at: 1, vat: 'q#1' }, b: { at: 2, vat: 'q#2' }, c: { at: 3, vat: 'q#3' }, me: { at: 4 }, d: { at: 5 } });
    expect(standing(four, tanks.slice(0, 4), 'me')).toMatchObject({ take: 'q#4' });
    expect(standing(four, tanks.slice(0, 4), 'd')).toMatchObject({ take: null });
  });

  it('waits for those who came first, about ten seconds for each', () => {
    const l = line({ kim: { at: 1, vat: 'v1', step: 'in' }, sam: { at: 2 }, me: { at: 3 } });
    expect(standing(l, ['v1'], 'me')).toEqual({ take: null, ahead: 2, seconds: 20 });
    expect(standing(l, ['v1'], 'sam')).toEqual({ take: null, ahead: 1, seconds: 10 });
  });

  it('is through in half the time with a second vat', () => {
    const l = line({ a: { at: 1, vat: 'v1' }, b: { at: 2, vat: 'v2' }, c: { at: 3 }, d: { at: 4 }, me: { at: 5 } });
    expect(standing(l, ['v1', 'v2'], 'me')).toEqual({ take: null, ahead: 4, seconds: 20 });
  });

  it('lets only the first in line take a vat, also where two are free', () => {
    const l = line({ kim: { at: 1 }, me: { at: 2 } });
    expect(standing(l, ['v1', 'v2'], 'kim').take).toBe('v1');
    expect(standing(l, ['v1', 'v2'], 'me').take).toBeNull();
  });

  it('gives a vat that two took at once to the one who came first, by id where that is the same', () => {
    const l = line({ zoe: { at: 7, vat: 'v1' }, ann: { at: 7, vat: 'v1' } });
    expect(vatHolders(l).get('v1')).toBe('ann');
    expect(standing(l, ['v1'], 'ann').take).toBe('v1');
    expect(standing(l, ['v1'], 'zoe')).toMatchObject({ take: null, ahead: 1 });
  });

  it('leaves whoever has a vat with it, also behind somebody who came first and waits', () => {
    const l = line({ kim: { at: 1 }, me: { at: 2, vat: 'v1' } });
    expect(standing(l, ['v1'], 'me')).toMatchObject({ take: 'v1', ahead: 0 });
    expect(standing(l, ['v1'], 'kim')).toMatchObject({ take: null, ahead: 1 });
  });

  it('does not count somebody whose vat is not in the room any more', () => {
    expect(standing(line({ kim: { at: 1, vat: 'removed', step: 'in' }, me: { at: 2 } }), ['v1'], 'me')).toMatchObject({ take: 'v1', ahead: 0 });
  });

  it('has nothing to take in a room without a vat', () => {
    expect(standing(line({ me: {} }), [], 'me')).toEqual({ take: null, ahead: 0, seconds: 10 });
  });

  it('reads nothing into an entry that is none', () => {
    for (const raw of [null, 7, 'x', {}, { at: 1 }, { at: NaN, beat: 1 }, { at: '1', beat: 1 }]) expect(asPlace(raw)).toBeNull();
    expect(asPlace({ at: 1, beat: 2, vat: 5, step: 'in' })).toEqual({ at: 1, beat: 2 });
    expect(asPlace({ at: 1, beat: 2, vat: 'v1', step: 'odd' })).toEqual({ at: 1, beat: 2, vat: 'v1' });
  });
});

describe('who is still there', () => {
  it('counts an entry until it was not renewed for a while, whatever the clock of its player says', () => {
    const w = new LineWatch();
    const at = (beat: number): [string, unknown][] => [['kim', { at: 1, beat }]];
    const ahead = 5 * 60_000; // Kim's clock is five minutes ahead
    expect(w.live(at(ahead), 0, 0).size).toBe(1);
    expect(w.live(at(ahead), GONE_MS - 1, GONE_MS - 1).size).toBe(1);
    expect(w.live(at(ahead), GONE_MS, GONE_MS).size).toBe(0);
    expect(w.live(at(ahead + BEAT_MS), GONE_MS + 1, GONE_MS + 1).size).toBe(1);
  });

  it('does not wait for an entry that somebody left there long ago', () => {
    const w = new LineWatch();
    const old: [string, unknown][] = [['kim', { at: 1, beat: 1_000 }]];
    expect(w.live(old, 0, 3_600_000).size).toBe(0);
    // …but it was only their clock: they renew it.
    expect(w.live([['kim', { at: 1, beat: 4_000 }]], 3_000, 3_603_000).size).toBe(1);
  });

  it('lets nobody keep a vat for good', () => {
    const w = new LineWatch();
    const has = (t: number): [string, unknown][] => [['kim', { at: 1, beat: t, vat: 'v1', step: 'in' }]];
    for (let t = 0; t < HOLD_MAX_MS; t += BEAT_MS) expect(w.live(has(t), t, t).size, String(t)).toBe(1);
    expect(w.live(has(HOLD_MAX_MS), HOLD_MAX_MS, HOLD_MAX_MS).size).toBe(0);
  });
});

/** Games in one room: each has its own copy of the map, and hears of a change `lag` ms later. */
class Room {
  t = 0;
  private news: { at: number; to: Map<string, unknown>; id: string; value: unknown }[] = [];
  private copies = new Map<string, Map<string, unknown>>();
  constructor(readonly vats: string[], readonly lag = 80) {}

  player(me: string, opts: { clock?: number; settle?: number } = {}): VatPlace {
    const copy = new Map<string, unknown>([...(this.copies.values().next().value ?? [])]);
    this.copies.set(me, copy);
    const tell = (id: string, value: unknown): void => {
      for (const [who, to] of this.copies) if (who !== me) this.news.push({ at: this.t + this.lag, to, id, value });
    };
    return new VatPlace({
      me,
      map: () => ({
        get: (id) => copy.get(id),
        set: (id, place) => { copy.set(id, place); tell(id, place); },
        delete: (id) => { copy.delete(id); tell(id, undefined); },
        entries: () => [...copy],
      }),
      vats: () => this.vats,
      prefer: () => null,
      settleMs: opts.settle ?? SETTLE_MS,
      now: () => this.t,
      wall: () => 1_000_000 + this.t + (opts.clock ?? 0),
    });
  }

  pass(ms: number): void {
    this.t += ms;
    const due = this.news.filter((n) => n.at <= this.t);
    this.news = this.news.filter((n) => n.at > this.t);
    for (const { to, id, value } of due) if (value === undefined) to.delete(id); else to.set(id, value);
  }
}

/** Runs the games as main.ts does: ask until there is a vat, come out of it, wait for it to fill. */
function run(room: Room, places: Record<string, { place: VatPlace; from?: number; until?: number }>, ms: number) {
  const came: { who: string; vat: string; t: number }[] = [];
  const state = new Map<string, number>();
  const has = new Map<string, string>();
  let most = 0;
  for (; room.t < ms; room.pass(20)) {
    for (const [who, { place, from = 0, until = Infinity }] of Object.entries(places)) {
      if (room.t < from || room.t >= until) continue;
      const since = state.get(who);
      if (since === undefined) {
        const vat = place.ask();
        if (vat) { place.enter(vat); state.set(who, room.t); has.set(who, vat); came.push({ who, vat, t: room.t }); }
      } else {
        if (room.t - since >= 5_500) place.leave();
        place.step();
      }
    }
    for (const vat of room.vats) most = Math.max(most, Object.entries(places).filter(([who, p]) => p.place.inVat && has.get(who) === vat && room.t < (p.until ?? Infinity)).length);
  }
  return { came, most };
}

describe('several players at once', () => {
  it('come out one after the other, though they all start in the same moment', () => {
    const room = new Room(['v1']);
    const { came, most } = run(room, { ann: { place: room.player('ann') }, bo: { place: room.player('bo') }, cy: { place: room.player('cy') } }, 60_000);
    expect(came.map((c) => c.who).sort()).toEqual(['ann', 'bo', 'cy']);
    expect(most).toBe(1);
    expect(came[1].t - came[0].t).toBeGreaterThanOrEqual(5_500 + VAT_REFILL_MS);
    expect(came[1].t - came[0].t).toBeLessThan(11_000);
  });

  it('use every vat there is', () => {
    const room = new Room(['v1', 'v2']);
    const { came, most } = run(room, { ann: { place: room.player('ann') }, bo: { place: room.player('bo') }, cy: { place: room.player('cy') }, di: { place: room.player('di') } }, 60_000);
    expect(most).toBe(1);
    expect(came).toHaveLength(4);
    expect(came[1].t - came[0].t).toBeLessThan(2_000);
    expect(new Set(came.slice(0, 2).map((c) => c.vat)).size).toBe(2);
  });

  it('keep their order, whoever has a clock that is off', () => {
    const room = new Room(['v1']);
    const { came } = run(room, { ann: { place: room.player('ann') }, bo: { place: room.player('bo', { clock: -40 * 60_000 }), from: 1_000 }, cy: { place: room.player('cy'), from: 4_000 } }, 60_000);
    expect(came.map((c) => c.who)).toEqual(['ann', 'bo', 'cy']);
  });

  it('do not wait long for one whose game is gone', () => {
    const room = new Room(['v1']);
    const { came } = run(room, { ann: { place: room.player('ann'), until: 2_000 }, bo: { place: room.player('bo'), from: 1_000 } }, 40_000);
    expect(came.map((c) => c.who)).toEqual(['ann', 'bo']);
    expect(came[1].t).toBeLessThan(2_000 + GONE_MS + 1_000);
  });
});

describe('a place in the line', () => {
  it('is kept on the way there from another room', () => {
    const room = new Room(['v1']);
    expect(room.player('ann', { settle: 0 }).ask()).toBe('v1'); // she goes at once…
    const kim = room.player('kim');
    room.pass(1_000);
    expect(kim.ask()).toBeNull();
    room.pass(SETTLE_MS + 100);
    expect(kim.ask()).toBeNull(); // …and he sees that the vat is hers
    expect(kim.where()).toMatchObject({ take: null, ahead: 1 });
    const there = room.player('ann'); // the same player, in the room by now
    expect(there.ask()).toBeNull();
    room.pass(SETTLE_MS);
    expect(there.ask()).toBe('v1');
  });

  it('leaves the vat to one of two who set out at the same moment', () => {
    const room = new Room(['v1']);
    const setOut = ['ann', 'bo'].map((who) => room.player(who, { settle: 0 }));
    expect(setOut.map((p) => p.ask())).toEqual(['v1', 'v1']);
    room.pass(1_000);
    const { came, most } = run(room, { ann: { place: room.player('ann') }, bo: { place: room.player('bo') } }, 30_000);
    expect(most).toBe(1);
    expect(came.map((c) => c.who)).toEqual(['ann', 'bo']);
  });

  it('is given up without a trace', () => {
    const room = new Room(['v1'], 0);
    const [ann, kim] = [room.player('ann'), room.player('kim')];
    expect([ann.ask(), ann.stands]).toEqual([null, true]);
    room.pass(1);
    expect(kim.ask()).toBeNull();
    ann.drop();
    expect(ann.stands).toBe(false);
    room.pass(1);
    kim.ask();
    room.pass(SETTLE_MS);
    expect(kim.ask()).toBe('v1');
  });
});

describe('the notice', () => {
  it('says how many come first and about how long that is', () => {
    expect(waitLine({ ahead: 2, seconds: 20 }, "Kim's Lab")).toBe("Waiting for the clone vat in Kim's Lab: 2 ahead of you, about 20 seconds.");
    expect(waitLine({ ahead: 1, seconds: 10 })).toBe('Waiting for the clone vat: 1 ahead of you, about 10 seconds.');
    expect(waitLine({ ahead: 0, seconds: 10 }, "Kim's Lab")).toBe('');
  });
});
