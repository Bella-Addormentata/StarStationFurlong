// crtMarketJobs.ts tests: which jobs are shown and in which order, and what is said of one. (The pages
// themselves are tried in a browser.)

import { describe, expect, it, vi } from 'vitest';

vi.mock('./keypair', () => ({ getIdentityPub: () => 'me', hasStoredIdentity: () => true }));

import { endWords, jobHow, jobsInOrder, type JobRow } from './crtMarketJobs';
import type { Where } from './market';
import type { Brought } from './marketJobs';
import type { Way, Whereabouts } from './marketList';
import { noOre } from './ore';

const NOW = 1_800_000_000_000;
const at = (way: Way, station = 'Half Crown base', room = 'Main hall', placeId = station): Whereabouts => ({ way, room, station, planet: '', placeId });
const spot: Where = { region: 'planet-sovereign', place: { room: 'hall', roomName: 'Main hall', station: 'moon', stationName: 'Half Crown base' } };
const head = { id: 'e', rev: 1, from: NOW - 60_000, until: NOW + 1 };
let sent = NOW - 3_600_000;
const row = (from: Whereabouts, to: Whereabouts, { iron = 0, owner = 'ann', has = null as null | 'on the way' | 'came' } = {}): JobRow => ({
  job: { sent: sent += 1, again: 0, what: 'crate', from: spot, to: spot, pays: { ...noOre(), iron }, owner, name: owner, entry: head },
  at: spot, last: NOW, from, to,
  has: has && ({ owner, sent, who: 'cyd', name: 'Cyd', came: has === 'came', entry: head } as Brought),
});
const all = { from: 'everywhere', to: 'everywhere', places: [] as string[] } as const;

describe('the jobs on the list', () => {
  it('has what is still to be brought first, the nearest of it at the top, and then what pays the most', () => {
    const [far, near, nearPaid, walk, taken] = [row(at('planet'), at('here'), { iron: 50 }), row(at('ferry'), at('planet')), row(at('ferry'), at('planet'), { iron: 3 }), row(at('station'), at('ferry')), row(at('here'), at('ferry'), { iron: 9, has: 'on the way' })];
    const newer = row(at('ferry'), at('planet'));
    expect(jobsInOrder([taken, far, near, newer, nearPaid, walk], all)).toEqual([walk, nearPaid, newer, near, far, taken]);
  });

  it('is from where, and to where, one looks', () => {
    const [here, there] = [row(at('station', 'Home'), at('unmapped', 'Aris yard')), row(at('unmapped', 'Aris yard'), at('here', 'Home'))];
    const shown = (over: object) => jobsInOrder([here, there], { ...all, ...over });
    expect([shown({ from: 'station' }), shown({ to: 'station' }), shown({ from: 'station', to: 'station' })]).toEqual([[here], [there], []]);
    expect([shown({ from: 'mine', places: ['Aris yard'] }), shown({ to: 'mine', places: ['Aris yard'] }), shown({ to: 'mine' })]).toEqual([[there], [here], []]);
  });

  it('shows one that has arrived, as somebody says, to nobody but whose it is', () => {
    const [mine, theirs] = [row(at('ferry'), at('here'), { owner: 'me', has: 'came' }), row(at('ferry'), at('here'), { has: 'came' })];
    expect(jobsInOrder([mine, theirs], all)).toEqual([mine]);
  });
});

describe('what is said of one', () => {
  it('names each end by its station, or by what is nearer', () => {
    const ends = (one: Whereabouts) => [endWords(one, true), endWords(one, false)];
    expect([at('here'), at('station'), at('ferry'), at('unmapped', '', 'Tank farm')].map(ends)).toEqual([
      ['HERE', 'THIS STATION'], ['MAIN HALL', 'THIS STATION'], ['HALF CROWN BASE', 'HALF CROWN BASE'], ['TANK FARM', 'TANK FARM']]);
  });

  it('is how one gets to it, where it goes, and when one is paid', () => {
    expect([
      row(at('here'), at('ferry'), { iron: 2 }), row(at('station'), at('unmapped')), row(at('here'), at('station'), { iron: 1 }),
    ].map((one) => jobHow(one, NOW))).toEqual([
      'IT IS IN THIS ROOM: PICK IT UP. A FERRY THAT CALLS HERE GOES WHERE IT IS SENT. YOU ARE PAID AS SOON AS YOU SET IT DOWN THERE.',
      'IT IS ON THIS STATION. YOU CAN WALK THERE AND PICK IT UP.',
      'IT IS IN THIS ROOM: PICK IT UP. IT GOES TO THIS STATION: BRING IT HERE. YOU ARE PAID AS SOON AS YOU SET IT DOWN THERE.',
    ]);
    // From elsewhere it can be brought here; and no ferry that calls here is of any use for the rest of the way.
    expect(jobHow(row(at('unmapped'), at('here')), NOW)).toMatch(/IT GOES TO THIS STATION: BRING IT HERE\.$/);
    expect(jobHow(row(at('unmapped'), at('ferry')), NOW)).not.toMatch(/WHERE IT IS SENT/);
  });

  it('or who has it, and for how long', () => {
    const says = (owner: string, has: null | 'on the way' | 'came') => jobHow(row(at('here'), at('ferry'), { owner, has }), NOW);
    expect([says('ann', 'on the way'), says('me', 'on the way'), says('me', 'came'), says('me', null)]).toEqual([
      'CYD TOOK IT 1 MIN AGO. IT IS UP AGAIN IF THEY SET IT DOWN ON THE WAY.', 'CYD TOOK IT 1 MIN AGO. IT IS UP AGAIN IF THEY SET IT DOWN ON THE WAY.',
      'CYD SAYS IT IS THERE. IT IS OFF THE LIST ONCE YOU HAVE BEEN THERE.', 'IT WAITS FOR SOMEBODY WHO GOES THERE.',
    ]);
  });
});
