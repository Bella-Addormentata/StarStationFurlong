/**
 * 🔧 Labor on the orbital clock: each robot's record on its own clock, a crew
 * read out of them the same on every client, and nothing credited for the
 * time after the work ran out.
 */
import { describe, expect, it } from 'vitest';
import { MAX_CREW, isLabor, jobDueAt, jobLaborMs, laborMsFor, laborRanOut, readLabor, startWork, stopWork, workedMs, type Labor, type LaborJob } from './labor';

const MIN = 60_000;
const job: LaborJob = { roomId: 'room-b', startedAt: 0, laborHours: 24 };
const both = new Set(['d1', 'd2']);

describe('labor on the orbital clock', () => {
  it('counts a labor hour as one real minute of one robot', () => {
    expect(laborMsFor(1)).toBe(MIN);
  });

  it('runs with its robots, each on its own clock, and never reads the clock backwards', () => {
    const d1 = startWork(job, 'd1', undefined, 0);
    const one = readLabor(job, [d1], both);
    expect(one.crew).toEqual(['d1']);
    expect(workedMs(one, 10 * MIN)).toBe(10 * MIN);
    expect(jobDueAt(one)).toBe(24 * MIN);
    // A second robot from minute 10: the rest goes twice as fast.
    const d2 = startWork(job, 'd2', undefined, 10 * MIN);
    const two = readLabor(job, [d1, d2], both);
    expect(two).toMatchObject({ doneMs: 10 * MIN, asOf: 10 * MIN, crew: ['d1', 'd2'] });
    expect(jobDueAt(two)).toBe(17 * MIN);
    expect(workedMs(two, 12 * MIN)).toBe(14 * MIN);
    // Never past the total.
    expect(workedMs(two, 99 * MIN)).toBe(24 * MIN);
    // A clock behind the last record adds nothing, and stops nothing early.
    expect(workedMs(two, 5 * MIN)).toBe(10 * MIN);
    expect(stopWork(d2, 5 * MIN)).toMatchObject({ ms: 0, asOf: 10 * MIN, working: false });
    // A robot no longer set to it (stopped, or its dock gone) works no more.
    expect(readLabor(job, [d1, d2], new Set(['d1'])).crew).toEqual(['d1']);
  });

  it('keeps what each robot did while all of them are stopped', () => {
    const d1 = stopWork(startWork(job, 'd1', undefined, 0), 12 * MIN);
    const d2 = stopWork(startWork(job, 'd2', undefined, 10 * MIN), 12 * MIN);
    const paused = readLabor(job, [d1, d2], both);
    expect(paused).toMatchObject({ doneMs: 14 * MIN, asOf: 12 * MIN, crew: [] });
    expect(jobDueAt(paused)).toBeNull();
    expect(workedMs(paused, 50 * MIN)).toBe(14 * MIN);
    // One back at minute 20 picks up where it was.
    const again = startWork(job, 'd1', d1, 20 * MIN);
    expect(again).toMatchObject({ ms: 12 * MIN, asOf: 20 * MIN, working: true });
    expect(workedMs(readLabor(job, [again, d2], both), 21 * MIN)).toBe(15 * MIN);
  });

  it('is due as of the last record once it is all done, robots there or not', () => {
    const work = ['d1', 'd2'].map((id) => stopWork(startWork(job, id, undefined, 0), 30 * MIN));
    const done = readLabor(job, work, both);
    expect(done).toMatchObject({ doneMs: 24 * MIN, asOf: 30 * MIN });
    expect(jobDueAt(done)).toBe(30 * MIN);
  });

  it('counts none of an earlier job on the same module', () => {
    const old = stopWork(startWork(job, 'd1', undefined, 0), 30 * MIN);
    const later = { ...job, startedAt: 40 * MIN };
    expect(readLabor(later, [old], both).doneMs).toBe(0);
    expect(startWork(later, 'd1', old, 41 * MIN)).toMatchObject({ ms: 0, startedAt: 40 * MIN });
  });

  it('settles a crew whose labor ran out at that time, never for the wait since', () => {
    const d1 = startWork(job, 'd1', undefined, 0);
    const d2 = startWork(job, 'd2', undefined, 0);
    expect(laborRanOut(job, [d1, d2], both, 11 * MIN)).toEqual([]);
    // Ran out at minute 12; the eight minutes since were spent on their docks.
    expect(laborRanOut(job, [d1, d2], both, 20 * MIN)).toEqual([
      { ...d1, ms: 12 * MIN, asOf: 12 * MIN, working: false },
      { ...d2, ms: 12 * MIN, asOf: 12 * MIN, working: false },
    ]);
    // A start after it ran out (edits that crossed) moves the job's last
    // record past the end, but the crew together is never credited past the
    // job's labor: the earliest started first.
    const late = startWork(job, 'd2', undefined, 30 * MIN);
    const settled = laborRanOut(job, [d1, late], both, 40 * MIN);
    expect(settled).toEqual([
      { ...d1, ms: 24 * MIN, asOf: 24 * MIN, working: false },
      { ...late, working: false },
    ]);
    expect(readLabor(job, settled, both).doneMs).toBe(24 * MIN);
  });

  it('settles in whole ms, so that no robot worked longer than its job was open', () => {
    const now = 1_766_000_000_000;
    for (let part = 1; part < 35; part++) {
      const some = { ...job, startedAt: now, laborHours: (24 * part) / 35 };
      const crew = ['d1', 'd2'].map((id) => startWork(some, id, undefined, now));
      const settled = laborRanOut(some, crew, both, now + 99 * MIN);
      expect(settled.every((w) => isLabor(w) && Number.isInteger(w.ms))).toBe(true);
      expect(readLabor(some, settled, both).doneMs).toBe(jobLaborMs(some));
    }
  });

  it('counts a crew of so many at most, the earliest started first', () => {
    const ids = Array.from({ length: MAX_CREW + 2 }, (_, i) => `d${String(i).padStart(2, '0')}`);
    // The last two started first, the rest together.
    const work = ids.map((id, i) => startWork(job, id, undefined, i < MAX_CREW ? MIN : 0));
    const { crew } = readLabor(job, work, new Set(ids));
    expect(crew).toEqual([...ids.slice(0, MAX_CREW - 2), ...ids.slice(MAX_CREW)]);
  });

  it('reads only well-formed records', () => {
    const work = (over: Partial<Labor> = {}): Labor =>
      ({ roomId: 'room-b', dockId: 'd1', startedAt: 0, ms: 5 * MIN, asOf: 10 * MIN, working: true, ...over });
    expect([work(), work({ working: false }), work({ ms: 10 * MIN })].every(isLabor)).toBe(true);
    const bad = [
      // Longer at it than the job has been open.
      work({ ms: 10 * MIN + 1 }), work({ startedAt: 11 * MIN, ms: 0 }),
      work({ ms: -1 }), work({ asOf: Infinity }), work({ dockId: '' }), work({ dockId: 'x'.repeat(200) }), work({ working: 'yes' as never }), null, 'x',
    ];
    expect(bad.filter(isLabor)).toEqual([]);
  });
});
