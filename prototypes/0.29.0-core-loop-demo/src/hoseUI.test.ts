// hoseUI.ts tests: the hose at a door does what its buttons say, between two modules with real records.

import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { ann, build, dockIn, each, enter, game, passTo, playTanks, rooms } from './gasCanTestKit';
import { bareDoor } from './hoseLine';
import { hoseNewsIn, noteHoses } from './hosesDoc';
import { createHoseUI, type Beyond } from './hoseUI';
import { noteIceFuel } from './iceFuelDoc';
import { isPiped } from './pipes';
import { writeFuelLevel } from './shipDoc';
import { harvestIntoAtlas, readAtlas } from './stationAtlas';
import { tanksThere, tellTanks } from './tanksTold';

playTanks(player);

const ferry: Beyond = { roomId: 'ferry', address: 'ssf://ferry', name: 'Ferry', joined: false };
/** What is behind the door whose panel is open. */
let behind: Beyond | null;
let edits: boolean;
/** The line to the ferry: up, and does its node say that it has what is written there? */
let line: { state: 'opening' | 'live' | 'failed'; has: boolean; copy: Y.Doc | null };
const want = vi.fn();
let answers: Array<() => void> | null;

const hose = () => {
  const ui = createHoseUI({
    beyond: () => behind, editsRoom: () => edits,
    link: {
      want,
      state: () => line.state,
      doc: () => (line.state === 'live' ? line.copy ?? rooms.get('ferry')!.doc : null),
      write: async (_, change) => {
        if (!change(line.copy ?? rooms.get('ferry')!.doc)) return false;
        if (answers) await new Promise<void>((done) => { answers!.push(done); });
        return line.has;
      },
    },
  });
  const words = (): string => ui.html().replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const buttons = (): string[] => [...ui.html().matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
  return { ui, words, buttons, wants: () => want.mock.calls.at(-1)?.[0].map(({ roomId }: Beyond) => roomId) };
};
const there = (): number[] => tanksThere(rooms.get('ferry')!.doc)!.map(({ has }) => has);

beforeEach(() => {
  [behind, edits, line, answers] = [ferry, true, { state: 'live', has: true, copy: null }, null];
  want.mockClear();
  writeFuelLevel(40, 300);
  tellTanks(true, false, 0, () => 0);
  build('station', { engine: 9 });
  noteIceFuel('Zoe', 700);
  dockIn(rooms.get('ferry')!.doc, 'station');
});

it('hangs at a door with something behind it, for who may take out of the tanks here', async () => {
  const { ui, words, buttons } = hose();
  expect([words(), buttons()]).toEqual(['🛢️ HOSE TO FERRY', ['open']]);
  edits = false;
  expect(ui.html()).toBe('');
  await ui.press('open');
  [edits, behind] = [true, null];
  expect(ui.html()).toBe('');
  await ui.press('open');
  behind = ferry;
  expect(buttons()).toEqual(['open']);
  expect(want).not.toHaveBeenCalled();
});

it('🪢 is not there where no hose goes to the module next door yet, and says so', async () => {
  behind = { ...ferry, joined: true, noHose: 'none' };
  const { ui, words, buttons } = hose();
  expect([words(), buttons()]).toEqual(['🪢 No hose goes to Ferry yet: fit one outside, in a space suit.', []]);
  behind = { ...behind, noHose: 'shut' };
  expect([words(), buttons()]).toEqual(['🪢 The hose to Ferry is shut: its red wheel is outside.', []]);
  await ui.press('open');
  ui.tend();
  expect(want).not.toHaveBeenCalled();
  // One that comes off while somebody has it in hand.
  behind = { ...ferry, joined: true };
  await ui.press('open');
  behind = { ...behind, noHose: 'none' };
  ui.tend();
  expect(want).toHaveBeenLastCalledWith([]);
});

it('🪢 sends nothing where somebody over there has just shut it, before the station has heard of that', async () => {
  const fitted = { id: 'hose-1', at: 9, by: ann, ends: [{ room: 'station', port: 0 }, { room: 'ferry', port: 1 }], carries: 'all' } as const;
  for (const [id, to] of [['station', 'ferry'], ['ferry', 'station']]) {
    noteHoses(rooms.get(id)!.doc, [bareDoor('station', 'ferry', 5), { ...fitted, to: 1 }]);
    harvestIntoAtlas({ roomId: id, name: id, doors: [{ doorId: 'd', targetSeed: passTo(to), farDoor: 'd' }], hoses: hoseNewsIn(rooms.get(id)!.doc, id) });
  }
  // (As docking.ts has it.)
  behind = { ...ferry, joined: true, get noHose() { return isPiped(readAtlas(), 'station', 'ferry', 'fuel') ? undefined : 'shut' as const; } };
  const { ui, words } = hose();
  await ui.press('open');
  await ui.press('send:fuel:20');
  const had = each();
  expect(words()).toContain('Ferry has it: 20 ');
  noteHoses(rooms.get('ferry')!.doc, [{ ...fitted, at: 10, to: null }]);
  await ui.press('send:fuel:20');
  expect([each(), words()]).toEqual([had, '🪢 The hose to Ferry is shut: its red wheel is outside.']);
});

it('has a line to the other room for as long as somebody holds it', async () => {
  const { ui, words, buttons, wants } = hose();
  ui.tend();
  expect(want).not.toHaveBeenCalled();
  line.state = 'opening';
  await ui.press('open');
  expect([wants(), words()]).toEqual([['ferry'], expect.stringContaining('Fastening it')]);
  line.state = 'failed';
  expect(words()).toContain('Nobody answers over there.');
  line.state = 'live';
  ui.tend();
  expect([wants(), buttons()]).toEqual([['ferry'], ['share:tenth', 'share:half', 'share:all', 'send:fuel:260', 'send:hydrogen:260', 'send:oxygen:260', 'shut']]);
  // (Everybody's lines were hung up meanwhile.)
  want.mockClear();
  ui.tend();
  expect(wants()).toEqual(['ferry']);
  await ui.press('shut');
  expect([wants(), buttons()]).toEqual([[], ['open']]);
  // The panel is closed, another door's opened, or the player may no longer change anything here.
  for (const goes of [() => { behind = null; }, () => { behind = { ...ferry, roomId: 'shuttle' }; }, () => { edits = false; }]) {
    [behind, edits] = [ferry, true];
    await ui.press('open');
    goes();
    ui.tend();
    expect(wants()).toEqual([]);
    [behind, edits] = [ferry, true];
    expect(buttons()).toEqual(['open']);
  }
});

it('sends what the button says, and says when it is there', async () => {
  const { ui, words, buttons } = hose();
  await ui.press('open');
  await ui.press('share:half');
  expect(buttons()).toContain('send:fuel:130');
  await ui.press('send:fuel:130');
  expect([each(), there(), words()]).toEqual([[570, 570], [170, 170], expect.stringContaining('Ferry has it: 130 hydrogen and 130 oxygen.')]);
  // No more than it said, though more would fit; and nothing else than there are buttons for.
  await ui.press('send:oxygen:7');
  await ui.press('send:helium:7');
  await ui.press('send:oxygen:much');
  expect([each(), there(), words()]).toEqual([[570, 563], [170, 177], expect.not.stringContaining('has it')]);
  // Put away and taken again, it says nothing of before.
  await ui.press('send:oxygen:1');
  await ui.press('shut');
  await ui.press('open');
  expect(words()).not.toContain('has it');
});

it('says so where it can’t', async () => {
  const { ui, words } = hose();
  await ui.press('open');
  await ui.press('send:fuel:1');
  game.full = true;
  await ui.press('send:fuel:9');
  ui.tend();
  expect([each(), there(), words()]).toEqual([[699, 699], [41, 41], expect.stringContaining('Your pack cannot be saved in this browser')]);
});

it('sends nothing for somebody who has walked off before it was their turn at the pack', async () => {
  let turn = (): void => undefined;
  vi.stubGlobal('navigator', { locks: { request: async (...given: unknown[]) => {
    await new Promise<void>((now) => { turn = now; });
    return (given.at(-1) as () => unknown)();
  } } });
  const { ui } = hose();
  await ui.press('open');
  const sent = ui.press('send:fuel:20');
  behind = null;
  turn();
  await sent;
  expect([each(), there()]).toEqual([[700, 700], [40, 40]]);
});

it('says nothing of it at another door', async () => {
  const { ui, words } = hose();
  await ui.press('open');
  answers = [];
  const sent = ui.press('send:fuel:20');
  await vi.waitFor(() => expect(answers!.length).toBe(1));
  behind = { ...ferry, roomId: 'shuttle', name: 'Shuttle' };
  await ui.press('open');
  answers.forEach((done) => done());
  await sent;
  expect([there(), words()]).toEqual([[60, 60], expect.not.stringMatching(/has it|went out/)]);
});

it('sees that what was cut off gets there', async () => {
  const { ui, words } = hose();
  await ui.press('open');
  const { doc } = rooms.get('ferry')!;
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  line = { state: 'live', has: false, copy };
  await ui.press('send:fuel:60');
  expect([each(), there(), words()]).toEqual([[640, 640], [40, 40], expect.stringContaining('60 hydrogen and 60 oxygen went out here, and Ferry has not said yet that it has it.')]);
  // The line is down, and up again.
  line = { state: 'opening', has: true, copy: null };
  ui.tend();
  expect([there(), words()]).toEqual([[40, 40], expect.not.stringContaining('has it:')]);
  line.state = 'live';
  answers = [];
  ui.tend();
  expect(there()).toEqual([100, 100]);
  ui.tend();
  // (Its node has not said so yet.)
  expect([answers.length, words()]).toEqual([1, expect.not.stringContaining('has it:')]);
  answers.forEach((done) => done());
  await vi.waitFor(() => {
    ui.tend();
    expect(words()).toContain('Ferry has it: 60 hydrogen and 60 oxygen.');
  });
  expect([there(), answers.length]).toEqual([[100, 100], 1]);
  // That is told once, and what is said after it stays.
  game.full = true;
  await ui.press('send:fuel:9');
  ui.tend();
  expect(words()).toContain('Your pack cannot be saved in this browser');
});

it('says of no other module that it has what was cut off', async () => {
  const { ui, words } = hose();
  await ui.press('open');
  line.has = false;
  await ui.press('send:fuel:60');
  line.has = true;
  behind = { ...ferry, roomId: 'shuttle', name: 'Shuttle' };
  await ui.press('open');
  ui.tend();
  expect(words()).not.toContain('has it');
});

it('sends once, however often the button is pressed meanwhile', async () => {
  const { ui } = hose();
  await ui.press('open');
  answers = [];
  const first = ui.press('send:fuel:20');
  await vi.waitFor(() => expect(answers!.length).toBe(1));
  await ui.press('send:fuel:20');
  ui.tend();
  answers.forEach((done) => done());
  await first;
  expect([each(), there(), answers.length]).toEqual([[680, 680], [60, 60], 1]);
  // Who has walked off by then sends nothing more, and nothing is said.
  answers = null;
  behind = null;
  await ui.press('send:fuel:20');
  expect(each()).toEqual([680, 680]);
  enter('ferry');
  expect(each()).toEqual([60, 60]);
});
