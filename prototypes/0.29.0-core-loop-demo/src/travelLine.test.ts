/** 🧭 The line to the module of a travel plan (travelLine.ts): open while the page is up. */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import * as Y from 'yjs';
import { CALL_AGAIN_MS, TravelLine, type OpenLine } from './travelLine';

let line: TravelLine;
let changed: Mock<() => void>;
/** The calls that wait for an answer, the first one first. */
let calls: Array<(answer: OpenLine | null) => void>;
const call = (): Promise<OpenLine | null> => new Promise((done) => calls.push(done));
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

function answer(): { doc: Y.Doc; close: Mock<() => void>; cut: () => void; lost: Promise<void> } {
  let cut = (): void => {};
  const lost = new Promise<void>((done) => { cut = done; });
  return { doc: new Y.Doc(), close: vi.fn(() => {}), cut, lost };
}

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  changed = vi.fn(() => {});
  line = new TravelLine(changed);
});
afterEach(() => { vi.useRealTimers(); });

describe('the line of a travel plan', () => {
  it('has what the module says from its answer on, until the page is closed', async () => {
    line.start('lab', call);
    expect([line.reach, line.doc]).toEqual(['asking', undefined]);
    const module = answer();
    calls[0](module);
    await settle();
    expect([line.reach, line.doc, changed.mock.calls.length]).toEqual(['answered', module.doc, 1]);
    // (The page comes up for the same one again: it is still there.)
    line.start('lab', call);
    expect([line.doc, calls.length]).toEqual([module.doc, 1]);
    line.stop();
    line.stop();
    expect([line.reach, line.doc, module.close.mock.calls.length]).toEqual(['asking', undefined, 1]);
  });

  it('calls again where nobody answers, or where the line breaks', async () => {
    line.start('lab', call);
    calls[0](null);
    await settle();
    expect([line.reach, calls.length]).toEqual(['silent', 1]);
    await vi.advanceTimersByTimeAsync(CALL_AGAIN_MS);
    expect([line.reach, calls.length]).toEqual(['silent', 2]); // (and says so until one does)
    const module = answer();
    calls[1](module);
    await settle();
    expect(line.reach).toBe('answered');
    module.cut();
    await settle();
    expect(calls).toHaveLength(3);
    calls[2](null);
    await settle();
    expect([line.reach, line.doc]).toEqual(['silent', undefined]);
  });

  it('hangs up on an answer that comes too late, and calls no more', async () => {
    line.start('lab', call);
    line.stop();
    const late = answer();
    calls[0](late);
    await settle();
    expect([line.reach, line.doc, late.close.mock.calls.length, changed.mock.calls.length]).toEqual(['asking', undefined, 1, 0]);
    // Nor is the module of the plan before heard in the next one.
    line.start('lab', call);
    line.start('den', call);
    const [before, now] = [answer(), answer()];
    calls[1](before);
    calls[2](now);
    await settle();
    expect([line.doc, before.close.mock.calls.length, now.close.mock.calls.length]).toEqual([now.doc, 1, 0]);
    line.stop();
    await vi.advanceTimersByTimeAsync(5 * CALL_AGAIN_MS);
    expect(calls).toHaveLength(3);
  });

  it('takes a call that breaks off for no answer', async () => {
    line.start('lab', () => Promise.reject(new Error('no node')));
    await settle();
    expect(line.reach).toBe('silent');
    line.stop();
  });
});
