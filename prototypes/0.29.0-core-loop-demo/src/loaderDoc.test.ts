import { describe, expect, it } from 'vitest';
import { cratesIn } from './cratesDoc';
import { isPile, payIdOf } from './crates';
import { layoutIn } from './furnitureDoc';
import { BACK_MS, HAUL_MS, KEEP_MS, haulsIn, isBusy, isFull, loadNoted, loaderLook } from './loaderDoc';
import type { LoaderView } from './loaderDoc';
import { BO, CAPTAIN, T0, addCrate, addRack, iron, label, pickUp, rooms, standing, stop, view } from './loaderTestKit';
import { KNITS } from './knitTestKit';
import { noOre, oreTotal } from './ore';
import { loadIn } from './robotDigDoc';
import { rollOf } from './rolls';

/** Have the robots at it for so long, a look a second; what they did, in short. */
function work(of: ReturnType<typeof rooms>, more: Partial<LoaderView> = {}, secs = 120, from = T0): string[] {
  const did: string[] = [];
  for (let s = 0; s < secs; s++) {
    const { step } = loaderLook(view(of, { ...more, now: from + s * 1000 }));
    if (step) did.push(`${step.in} ${step.what.split(' ')[0]}`);
    step?.write();
  }
  return did;
}
const taken = (did: string[]): string[] => did.filter((one) => one.endsWith(' take'));

describe('loading', () => {
  it('takes a crate that is sent to a next stop aboard, and nothing else', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    addCrate(of.here, 'crate-b', label('elsewhere'), iron(10));
    addCrate(of.here, 'crate-c', label(), iron(5), 'rack-1:0');
    expect(taken(work(of))).toEqual(['here take']);
    expect(standing(of.ship)).toEqual([[30, 'mine', 'rack-s:0']]);
    expect(standing(of.here)).toEqual([[10, 'elsewhere', undefined], [5, undefined, 'rack-1:0']]);
    // …with who took it along, for whose it is.
    expect(of.here.doc.getMap('crates').get('took:crate-a')).toEqual({ who: { key: 'ship-1', name: 'FERRY 1' }, at: T0 - 5000 });
    expect(haulsIn(of.here.doc)[0].over).toBe('there');
  });

  it('🧶 takes a pile of fabric along, and what is on its rolls', () => {
    const of = rooms();
    const [plain, , isle] = KNITS.map(rollOf);
    const rolls = { ...noOre(), [plain]: 2, [isle]: 1 };
    addCrate(of.here, 'crate-a', label('mine', { pile: true }), rolls);
    // (Only the room that it comes from knows that.)
    for (const [kind, knit] of [[plain, KNITS[0]], [isle, KNITS[2]]] as const) of.here.doc.getMap('rolls').set(kind, knit);
    expect(taken(work(of))).toEqual(['here take']);
    const [pile] = cratesIn(of.ship.doc);
    expect([isPile(pile), pile.ore[plain], pile.ore[isle], oreTotal(pile.ore)]).toEqual([true, 2, 1, 3]);
    expect(of.ship.doc.getMap('rolls').toJSON()).toEqual({ [plain]: KNITS[0], [isle]: KNITS[2] });
  });

  it('is on its way for as long as the robot walks, and in neither room', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    work(of, {}, HAUL_MS / 1000);
    expect([standing(of.here), standing(of.ship)]).toEqual([[], []]);
    expect(loadNoted(of.ship.doc, 'ferry')).toMatchObject({ units: 30, limit: 100, full: false });
    work(of, {}, 5, T0 + HAUL_MS);
    expect(standing(of.ship)).toHaveLength(1);
  });

  it('takes one out of a rack that is marked OUT where a next stop unloads everything', () => {
    const of = rooms();
    addRack(of.here, 'rack-out', true, 4);
    addCrate(of.here, 'crate-a', label(), iron(30), 'rack-out:1');
    addCrate(of.here, 'crate-b', label(), iron(20), 'rack-1:1');
    work(of);
    expect(standing(of.ship)).toEqual([]);
    work(of, { next: [stop('mine'), stop('hub', { unload: 'all' })] });
    expect(standing(of.ship)).toEqual([[30, undefined, 'rack-s:0']]);
  });

  it('is full with a hundred units aboard, or with nothing left that still fits', () => {
    const of = rooms();
    for (const [i, units] of [45, 45, 30].entries()) addCrate(of.here, `crate-${i}`, label('mine', { at: T0 - 1000 + i }), iron(units));
    work(of);
    expect(standing(of.ship).map(([units]) => units)).toEqual([45, 45]);
    expect(loadNoted(of.here.doc, 'ferry')).toEqual({ stay: '1:0', units: 90, limit: 100, full: true });
    expect(isFull(of.ship, '1:0')).toBe(true);
    expect(isFull(of.ship, '1:1')).toBe(false);
    addCrate(of.ship, 'crate-more', label(), iron(10));
    expect(isFull(of.ship, '1:1')).toBe(true);
  });

  it('says for as long as there is something to move', () => {
    const of = rooms();
    addCrate(of.ship, 'crate-a', label('port'), iron(30));
    addCrate(of.here, 'crate-b', label('mine'), iron(30));
    work(of, {}, 4);
    expect([loadNoted(of.here.doc, 'ferry')!.busy, isBusy(of.ship, '1:0'), isBusy(of.ship, '1:1')]).toEqual([true, true, false]);
    work(of);
    expect([standing(of.here).length, standing(of.ship).length]).toEqual([1, 1]);
    expect(isBusy(of.ship, '1:0')).toBe(false);
    // Nobody waits for what has nowhere to go.
    const none = rooms();
    none.here.doc.getMap('furniture').delete('rack-1');
    addCrate(none.ship, 'crate-a', label('port'), iron(30));
    work(none);
    expect([loadNoted(none.here.doc, 'ferry')!.lacks, isBusy(none.ship, '1:0')]).toEqual(['here', false]);
  });

  it('is full where there is no rack aboard for what waits, and says so', () => {
    const of = rooms();
    of.ship.doc.getMap('furniture').delete('rack-s');
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    expect(taken(work(of))).toEqual([]);
    expect(loadNoted(of.here.doc, 'ferry')).toMatchObject({ full: true, lacks: 'aboard' });
  });

  it('🚀 leaves a crate that belongs to a company the company\'s, by its whole name', () => {
    const of = rooms();
    const co = { by: { key: 'book-1', name: 'The Silent Ring Mining and Freight Company' }, co: true } as const;
    addRack(of.here, 'rack-out', true, 4);
    addCrate(of.here, 'crate-1', label(undefined, co), iron(30), 'rack-out:0');
    work(of, { next: [stop('mine', { unload: 'all' })] });
    expect(cratesIn(of.ship.doc).filter(({ stands }) => stands).map(({ label: says, ore }) => [says.by, says.co, ore.iron])).toEqual([[co.by, true, 30]]);
  });

  it('leaves alone what a ferry takes that docked before it', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    addCrate(of.here, 'crate-b', label('hub'), iron(30));
    work(of, { next: [stop('mine'), stop('hub')], before: [[stop('mine')]] });
    expect(standing(of.ship).map(([, to]) => to)).toEqual(['hub']);
  });

  it('works twice as fast with two robots', () => {
    const [one, two] = [rooms(), rooms()];
    for (const of of [one, two]) for (let i = 0; i < 4; i++) addCrate(of.here, `crate-${i}`, label('mine'), iron(10));
    work(one, { robots: 1 }, 26);
    work(two, { robots: 2 }, 26);
    expect([standing(one.ship).length, standing(two.ship).length]).toEqual([2, 4]);
  });

  it('takes nothing up any more shortly before the ferry leaves, but sets down what it has', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(10));
    addCrate(of.here, 'crate-b', label('mine'), iron(10));
    work(of, {}, 6);
    work(of, { robots: 0 }, 30, T0 + 6000);
    expect([standing(of.here).length, standing(of.ship).length]).toEqual([1, 1]);
  });
});

describe('unloading', () => {
  const PORT = 'port';
  it('sets down what is sent here first, and then loads', () => {
    const of = rooms();
    addCrate(of.ship, 'crate-a', label(PORT), iron(30));
    addCrate(of.ship, 'crate-b', label('mine'), iron(40));
    addCrate(of.here, 'crate-c', label('mine'), iron(20));
    expect(taken(work(of))).toEqual(['ship take', 'here take']);
    expect(standing(of.here)).toEqual([[30, 'port (FERRY 1)', 'rack-1:0']]);
    expect(standing(of.ship).map(([units]) => units).sort()).toEqual([20, 40]);
  });

  it('pays the owner of the ferry what the crate says, and once', () => {
    const of = rooms();
    addCrate(of.ship, 'crate-a', label(PORT, { pays: iron(5) }), iron(30));
    work(of);
    expect(standing(of.here)).toEqual([[25, 'port (CAPTAIN)', 'rack-1:0']]);
    const pay = cratesIn(of.here.doc).find(({ id }) => id === payIdOf('port', CAPTAIN.key))!;
    expect([pay.ore.iron, pay.label.by]).toEqual([5, CAPTAIN]);
    expect(cratesIn(of.here.doc).find(({ stands, label: { came } }) => stands && came)!.label.paid).toEqual({ who: CAPTAIN, ore: iron(5) });
  });

  it('pays nobody for their own', () => {
    const of = rooms();
    addCrate(of.ship, 'crate-a', label(PORT, { pays: iron(5), by: CAPTAIN }), iron(30));
    work(of);
    expect(standing(of.here)).toEqual([[30, 'port (FERRY 1)', 'rack-1:0']]);
  });

  it('sets everything down, and leaves empty', () => {
    const of = rooms();
    addCrate(of.ship, 'crate-a', label('mine'), iron(30));
    addCrate(of.ship, 'crate-b', label(), iron(40));
    addCrate(of.here, 'crate-c', label('mine'), iron(20));
    work(of, { stay: { name: '1:0', stop: stop(PORT, { unload: 'all', load: 'none' }) } });
    expect(standing(of.ship)).toEqual([]);
    expect(standing(of.here).map(([units, to]) => [units, to]).sort()).toEqual([[20, 'mine'], [30, 'mine'], [40, undefined]]);
  });

  it('never takes back what it just set down, and does at another stay', () => {
    const of = rooms();
    addCrate(of.ship, 'crate-a', label('mine'), iron(30));
    const passes = { stay: { name: '1:0', stop: stop(PORT, { unload: 'pass' }) } };
    expect(taken(work(of, passes))).toEqual(['ship take']);
    expect(standing(of.here)).toEqual([[30, 'mine', 'rack-1:0']]);
    expect(taken(work(of, { stay: { name: '1:2', stop: stop(PORT) } }, 60, T0 + 600_000))).toEqual(['here take']);
    expect(standing(of.ship)).toEqual([[30, 'mine', 'rack-s:0']]);
  });

  it('unloads everything that it came with, and not what it takes along from here', () => {
    const of = rooms();
    addRack(of.here, 'rack-out', true, 4);
    addCrate(of.ship, 'crate-a', label(), iron(10));
    addCrate(of.here, 'crate-b', label('mine'), iron(20));
    addCrate(of.here, 'crate-c', label(), iron(30), 'rack-out:0');
    for (const unload of ['all', 'pass'] as const) {
      const stay = { name: unload, stop: stop(PORT, { unload }) };
      const next = [stop('mine', { unload: 'all' })];
      work(of, { stay, next }, 300, unload === 'all' ? T0 : T0 + 900_000);
      if (unload === 'all') expect([standing(of.ship).map(([units]) => units).sort(), standing(of.here).map(([units]) => units)]).toEqual([[20, 30], [10]]);
      else expect(standing(of.ship)).toHaveLength(0);
    }
  });

  it('passes one without an address on into a rack marked OUT only, and one that arrived never', () => {
    const of = rooms();
    addCrate(of.ship, 'crate-a', label(), iron(30));
    addCrate(of.ship, 'crate-b', label(PORT), iron(20));
    const passes = { stay: { name: '1:0', stop: stop(PORT, { unload: 'pass' }) } };
    work(of, passes);
    expect(standing(of.here)).toEqual([[20, 'port (FERRY 1)', 'rack-1:0']]);
    expect(loadNoted(of.here.doc, 'ferry')!.lacks).toBe('here');
    addRack(of.here, 'rack-out', true, 4);
    work(of, passes, 60, T0 + 200_000);
    expect(standing(of.here).map(([, , bay]) => bay).sort()).toEqual(['rack-1:0', 'rack-out:0']);
  });

  it('tells the room that the crate came from that it has arrived, the next time it is there', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    work(of);
    const mine = { ...rooms().here, room: 'mine' };
    work({ here: mine, ship: of.ship }, { stay: { name: '1:1', stop: stop('mine') }, next: [stop('port')] }, 60, T0 + 600_000);
    expect(standing(mine)).toEqual([[30, 'mine (FERRY 1)', 'rack-1:0']]);
    work(of, { stay: { name: '1:2', stop: stop(PORT) } }, 5, T0 + 1200_000);
    expect(of.here.doc.getMap('crates').get('there:crate-a')).toEqual({ who: { key: 'ship-1', name: 'FERRY 1' }, at: T0 - 5000 });
  });
});

describe('what goes wrong on the way', () => {
  it('puts a crate back that the ferry left behind', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30), 'rack-1:2');
    work(of, {}, 5);
    expect(work(of, { stay: null }, BACK_MS / 1000 - 10, T0 + 5000)).toEqual([]);
    work(of, { stay: null }, 20, T0 + BACK_MS);
    expect(standing(of.here)).toEqual([[30, 'mine', 'rack-1:2']]);
    expect(of.here.doc.getMap('crates').has('took:crate-a')).toBe(false);
    // …and takes it along the next time.
    work(of, { stay: { name: '1:2', stop: stop('port') } }, 30, T0 + 900_000);
    expect([standing(of.here), standing(of.ship)]).toEqual([[], [[30, 'mine', 'rack-s:0']]]);
  });

  it('leaves it to a player who picked it up in the same moment', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    work(of, {}, 4);
    expect(haulsIn(of.here.doc)).toHaveLength(1);
    // (They had not heard of the robot, and have the last word.)
    of.here.doc.getMap('crates').set('pack:crate-a:bopack', { in: iron(0), out: iron(30), by: BO.key });
    of.here.doc.getMap('moves').set('crate-a', 'bopack:7:1');
    work(of, {}, 30, T0 + 4000);
    expect(standing(of.ship)).toEqual([]);
    expect(haulsIn(of.here.doc)[0].over).toBe('off');
    expect(cratesIn(of.here.doc)[0]).toMatchObject({ ore: iron(0), owes: iron(0) });
  });

  it.each([['nobody else has what was in it', 0, 30], ['a player has some of it', 12, 18], ['a player has it all', 30, 0]])(
    'goes on with one that a robot took up after all, as another computer has it by now, if %s', (_, theirs, brings) => {
      const of = rooms();
      addCrate(of.here, 'crate-a', label('mine'), iron(30));
      work(of, {}, 4);
      const [moves, last] = [of.here.doc.getMap('moves'), of.here.doc.getMap('moves').get('crate-a')];
      // (Two set it down there, one had a robot take it up, and the word of the other came in late…)
      moves.set('crate-a', 'bopack:7:1');
      work(of, {}, 1, T0 + 4000);
      expect(haulsIn(of.here.doc)[0].over).toBe('off');
      // …and the word of a third one later still.
      moves.set('crate-a', last);
      if (theirs > 0) of.here.doc.getMap('crates').set('pack:crate-a:bopack', { in: iron(0), out: iron(theirs), by: BO.key });
      expect(work(of, {}, 60, T0 + 5000).filter((did) => did === 'here on')).toHaveLength(brings > 0 ? 1 : 0);
      expect(standing(of.ship).map(([units]) => units)).toEqual(brings > 0 ? [brings] : []);
      expect([haulsIn(of.here.doc)[0].over, cratesIn(of.here.doc)[0]]).toMatchObject([brings > 0 ? 'there' : 'off', { stands: false, ore: iron(0) }]);
    });

  it('goes by the same name wherever it goes, whichever computer set it down', () => {
    const names = [1, 2].map((client) => {
      const of = rooms();
      addCrate(of.here, 'crate-a', label('mine'), iron(30));
      of.here.doc.getMap('moves').set('crate-a', `loaderin:${T0 - 9000}:${client}`);
      work(of, {}, 4);
      return haulsIn(of.here.doc)[0].as;
    });
    expect(names[0]).toBe(names[1]);
  });

  it('brings only what a player did not take out of it in the same moment', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    work(of, {}, 4);
    of.here.doc.getMap('crates').set('pack:crate-a:bopack', { in: iron(0), out: iron(12), by: BO.key });
    work(of, {}, 30, T0 + 4000);
    expect(standing(of.ship).map(([units]) => units)).toEqual([18]);
  });

  it('forgets the crates that robots brought and took away again, a day later', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    work(of);
    const mine = { ...rooms().here, room: 'mine' };
    work({ here: mine, ship: of.ship }, { stay: { name: '1:1', stop: stop('mine') }, next: [stop('port')] }, 60, T0 + 600_000);
    expect(cratesIn(of.ship.doc)).toHaveLength(1);
    work(of, { stay: { name: '1:9', stop: stop('port') } }, 5, T0 + KEEP_MS + 700_000);
    expect(cratesIn(of.ship.doc)).toHaveLength(0);
    expect([...of.ship.doc.getMap('moves').keys()]).toEqual([]);
    expect(haulsIn(of.here.doc)).toEqual([]);
    // (What a player put down is kept, as ever.)
    expect(cratesIn(of.here.doc).map(({ id }) => id)).toEqual(['crate-a']);
  });

  it('lets a player pick up what it brought, and count it', () => {
    const of = rooms();
    addCrate(of.here, 'crate-a', label('mine'), iron(30));
    work(of);
    const [{ id }] = cratesIn(of.ship.doc);
    expect(pickUp(of.ship, id, 'bopack', 3)).toMatchObject({ iron: 30 });
    work(of, {}, 30, T0 + 200_000);
    expect([standing(of.ship), loadIn(of.ship.doc).units]).toEqual([[], 0]);
    expect(layoutIn(of.ship.doc).has(id)).toBe(false);
  });
});
