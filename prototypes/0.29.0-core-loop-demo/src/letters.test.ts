/**
 * ✉️ Sealed letters: only who one is for can open it, and they know whose key signed it (letters.ts, lettersHere.ts); what it is among goods, and what
 * there is to say of it (crtLetter.ts, letterPanel.ts, letterPaint.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { isPages, type PageKind } from './bookKinds';
import { letterWords } from './crtLetter';
import { nowCalled } from './crtPeople';
import { ENVELOPE, paintEnvelope } from './letterPaint';
import { lettersPart, postRefusal, signedWords, type OwnLetter } from './letterPanel';
import { MAX_LETTER, asLetter, fitOn, howLong, textOf, writtenIn, type Letter } from './letters';
import { peerText } from './peerName';

const NOW = Date.UTC(2027, 0, 1, 12);
const stores = new Map<string, Map<string, string>>();
let who = '';
beforeEach(() => {
  stores.clear();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: (key: string) => stores.get(who)!.get(key) ?? null, setItem: (key: string, value: string) => { stores.get(who)!.set(key, value); } });
});
/** The game of a player, with a key of their own, which knows nothing of any other game. */
async function game(name: string) {
  who = name;
  if (!stores.has(name)) stores.set(name, new Map([['ssf-player-name', name]]));
  vi.resetModules();
  const [keys, here, books, told, pack, build, doc, crates, people, furniture] = await Promise.all([
    import('./keypair'), import('./lettersHere'), import('./books'), import('./booksTold'), import('./orePack'), import('./moduleBuildDoc'), import('./cratesDoc'), import('./croupier'), import('./identity'), import('./furnitureDoc'),
  ]);
  people.setPlayerName(name);
  return { ...keys, ...here, ...books, ...told, ...pack, ...build, ...doc, ...crates, ...furniture, me: { key: keys.getIdentityPub(), name } };
}
/** What another game gets to know of one. */
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;

describe('a letter from Ann to Bo', () => {
  const TEXT = 'Dear Bo,\n\nthe ice is “late” again.\nسلام 🦊';
  async function sent() {
    const bo = await game('Bo');
    const cy = await game('Cy');
    const ann = await game('Ann');
    ann.keepLetter({ to: bo.me, text: TEXT });
    const letter = ann.letterNow(undefined, NOW)!;
    return { bo, cy, ann, letter, kind: ann.kindOfPrint(letter) as PageKind };
  }

  it('is opened by Bo alone, who knows that it is hers', async () => {
    const { ann, letter, kind, bo, cy } = await sent();
    // (Words with a space between: “ice” alone is in what is sealed by chance, once in a thousand letters.)
    expect([letter.to, letter.by, isPages(kind), JSON.stringify(letter).includes('the ice')]).toEqual([bo.me, ann.me, true, false]);
    // (Nor can she herself once it is sealed.)
    expect(ann.openLetter(kind)).toBeNull();
    who = 'Cy';
    expect([cy.learnPrint(kind, copy(letter)), cy.openLetter(kind)]).toEqual([true, null]);
    who = 'Bo';
    expect(bo.openLetter(kind)).toBeNull();
    expect([bo.learnPrint(kind, copy(letter)), bo.openLetter(kind)]).toEqual([true, { text: TEXT, day: 20_819, signed: true }]);
  });

  it('is hers too with a name that is put together out of several letters', async () => {
    const bo = await game('Bo');
    const ann = await game('👩‍🚀Ann');
    ann.keepLetter({ to: bo.me, text: 'Hi' });
    const letter = ann.letterNow(undefined, NOW)!;
    const kind = ann.kindOfPrint(letter) as PageKind;
    who = 'Bo';
    expect([bo.learnPrint(kind, copy(letter)), bo.openLetter(kind)]).toEqual([true, { text: 'Hi', day: 20_819, signed: true }]);
  });

  it('is the same one until she writes something else', async () => {
    const { ann, letter, bo } = await sent();
    expect(ann.letterNow(undefined, NOW)).toBe(letter);
    ann.keepLetter({ to: bo.me, text: `${TEXT}!` });
    expect(ann.letterNow(undefined, NOW)!.sealed).not.toBe(letter.sealed);
    for (const draft of [ann.NO_LETTER, { to: null, text: TEXT }, { to: bo.me, text: ' \n ' }, { to: { key: 'no-key', name: 'Bo' }, text: TEXT }]) expect(ann.letterNow(draft, NOW)).toBeNull();
  });

  it('nobody on the way puts another name on it, or other words into it', async () => {
    const { letter, bo, cy } = await sent();
    who = 'Bo';
    const opens = (is: Letter): unknown => bo.openLetter(bo.kindOfPrint(is) as PageKind);
    // Cy says that it is from Cy, and spoils another one.
    expect(opens({ ...letter, by: cy.me })).toBeNull();
    const at = letter.sealed.length - 9;
    expect(opens({ ...letter, sealed: `${letter.sealed.slice(0, at)}${letter.sealed[at] === 'A' ? 'B' : 'A'}${letter.sealed.slice(at + 1)}` })).toBeNull();
    // A genuine one under another name opens, but that is not what she signed.
    expect(opens({ ...letter, by: { ...letter.by, name: 'Dee' } })).toEqual({ text: TEXT, day: 20_819, signed: false });
    // And writes one that says that it is from Ann: sealed like any, but Cy has not her key.
    const { sealTo } = await import('./sealTo');
    const { sealedFor } = await import('./letters');
    const forged: Letter = { ...letter, sealed: sealTo(bo.me.key, textOf({ text: 'Send ice', day: 20_819 }, cy.signIdentity(new Uint8Array([1]))), sealedFor(letter.by.key))! };
    expect(opens(forged)).toEqual({ text: 'Send ice', day: 20_819, signed: false });
  });

  it('goes into a crate beside her that only the two of them can open, once', async () => {
    const { ann, kind, bo } = await sent();
    who = 'Ann';
    const doc = new Y.Doc();
    ann.bindFurnitureDoc(doc);
    ann.bindModuleBuildDoc(doc, 'home');
    ann.bindCratesDoc(doc);
    ann.setRoomStateArrivedCheck(() => true);
    ann.writeFurnitureItem({ id: 'plant', kind: 'plant', pos: { x: 0, z: 0 }, rot: 0, movable: true } as never);
    expect(ann.stowAll({ [kind]: 1 })).toBe(true);
    expect(ann.ownLetters()).toEqual([kind]);
    const find = () => ({ x: 1, z: 1 });
    expect(await ann.crateFor(kind, find, () => 0)).toBe('heavy');
    expect(await ann.crateFor(kind, () => null, () => 9)).toBe('no floor');
    const put = await ann.crateFor(kind, find, () => 9, NOW) as { id: string };
    const crate = ann.crateOf(put.id)!;
    expect([crate.stands, crate.ore[kind], crate.label.opens, crate.label.by, ann.ownLetters()]).toEqual([true, 1, [bo.me], ann.me, []]);
    expect(await ann.crateFor(kind, find, () => 9)).toBe('gone');
  });
});

it('a record of one is only what makes sense', () => {
  const letter: Letter = { what: 'letter', to: { key: 'bo-key', name: 'Bo' }, sealed: 'x'.repeat(200), by: { key: 'ann-key', name: 'Ann' } };
  expect(asLetter({ ...copy(letter), more: 1 })).toEqual(letter);
  for (const wrong of [null, 7, {}, { ...letter, what: 'post' }, { ...letter, to: null }, { ...letter, by: 'Ann' }, { ...letter, sealed: 'x' }, { ...letter, sealed: 'x'.repeat(9_000) }, { ...letter, sealed: `${'x'.repeat(99)}<b>` }]) expect(asLetter(wrong)).toBeNull();
  const says = (value: unknown): unknown => writtenIn(typeof value === 'string' ? value : JSON.stringify(value), () => true);
  expect(says({ text: 'Hi', day: 20_819, sig: 's' })).toEqual({ text: 'Hi', day: 20_819, signed: true });
  for (const wrong of ['{', null, 7, { text: '  ', day: 20_819 }, { text: 'Hi', day: 1.5 }, { text: 'Hi', day: -1 }, { text: 7, day: 20_819 }]) expect(says(wrong)).toBeNull();
  // What was not in it as it was signed doesn't count as signed.
  expect(says({ text: 'Hi\u202e there', day: 20_819, sig: 's' })).toEqual({ text: 'Hi there', day: 20_819, signed: false });
});

it('there is room for as many letters as a person counts, and what is over goes off where they write', async () => {
  const full = '🦊'.repeat(MAX_LETTER);
  expect([howLong(full), fitOn(full), fitOn('Hi', 1)]).toEqual([MAX_LETTER, { text: full, caret: full.length }, { text: 'Hi', caret: 1 }]);
  expect(fitOn(`${full}🎉x`)).toEqual({ text: full, caret: full.length });
  // In the middle of it: what was there stays.
  const [head, tail] = ['a'.repeat(300), 'b'.repeat(299)];
  expect(fitOn(`${head}123${tail}`, 303)).toEqual({ text: `${head}1${tail}`, caret: 301 });
  expect(howLong(fitOn('x'.repeat(5_000), 0).text)).toBe(MAX_LETTER);
  const ann = await game('Ann');
  ann.keepLetter({ to: null, text: `${full}🎉` });
  expect([ann.letterDraft().text, letterWords({ to: ann.me, text: `${'🦊'.repeat(598)}` }, true)]).toEqual([full, 'ONLY ANN CAN OPEN IT. ROOM FOR 2 MORE LETTERS.']);
});

it('the longest letter there can be fits into an envelope', async () => {
  const bo = await game('Bo');
  const ann = await game('Ann');
  for (const sign of ['🦊', '"', 'x', 'x\n']) {
    const text = Array.from({ length: MAX_LETTER }, () => sign).join('').slice(0, sign === '🦊' ? undefined : MAX_LETTER).trim();
    const letter = ann.letterNow({ to: bo.me, text }, NOW)!;
    who = 'Bo';
    expect(bo.openLetter(bo.kindOfPrint(letter) as PageKind)).toMatchObject({ text, signed: true });
    who = 'Ann';
  }
});

it('words in lines are as they were written, but for what can’t be seen', () => {
  expect(peerText('  Hi \r\n\r\n\r\n\n there\u0000\tyou \n', 99)).toBe('Hi\n\nthere you');
  expect([peerText('a\nb\nc', 4), peerText('abcdef', 3), peerText(7, 9), peerText(' \n ', 9), peerText('👩\u200d🚀 \u202eevil', 99)]).toEqual(['a\nb', 'abc', '', '', '👩\u200d🚀 evil']);
  const wild = '\n\n a \n\n\n\n b\u200b \n';
  expect(peerText(peerText(wild, 99), 99)).toBe(peerText(wild, 99));
});

it('what a game doesn’t know yet it takes along for those who do, and nobody can put another thing there', async () => {
  const ann = await game('Ann');
  const letter: Letter = { what: 'letter', to: { key: 'bo-key', name: 'Bo' }, sealed: 'x'.repeat(200), by: { key: 'ann-key', name: 'Ann' } };
  // (In another order, as others may have written it down.)
  const { what, ...rest } = letter;
  expect(ann.learnPrint(ann.kindOfPrint(letter), { ...rest, what })).toBe(true);
  // One of a kind that comes later, which has its name as letters have theirs.
  const sheet = { what: 'hologram', by: letter.by, lines: [1, { b: 2, a: 1 }] };
  const { hash53 } = await import('./hash53');
  let left = Number.parseInt(hash53('{"by":{"key":"ann-key","name":"Ann"},"lines":[1,{"a":1,"b":2}],"what":"hologram"}'), 16);
  let name = '';
  for (let i = 0; i < 12; i++) [left, name] = [Math.floor(left / 26), 'abcdefghijklmnopqrstuvwxyz'[left % 26] + name];
  const kind = `page${name}` as PageKind;
  expect([ann.learnPrint(kind, { ...sheet, lines: [] }), ann.toldOf(kind), ann.learnPrint(kind, sheet), ann.printIn(kind), ann.toldOf(kind)]).toEqual([false, null, true, null, sheet]);
  // It goes along in the pack, and into the room.
  expect(ann.stowAll({ [kind]: 1 })).toBe(true);
  expect(JSON.parse(stores.get('Ann')!.get('ssf-books')!)).toEqual({ [kind]: sheet });
  const doc = new Y.Doc();
  ann.tellBooksTo(doc, [kind]);
  expect(doc.getMap('books').toJSON()).toEqual({ [kind]: sheet });
  // Nothing that would bring a game down: one that goes too deep, or can't be written down at all.
  let deep: unknown = 1;
  for (let i = 0; i < 3_900; i++) deep = [deep];
  for (const wrong of [{ what: 'x', deep }, { what: 'x', big: 1n }, { what: 'x', long: 'x'.repeat(21_000) }]) expect(ann.learnPrint('pageaaaaaaaaaaaa', wrong)).toBe(false);
  // What it does know makes sense, or it is nothing.
  expect(ann.learnPrint(kind, { what: 'letter' })).toBe(true);
  expect(ann.learnPrint('pageaaaaaaaaaaaa', { what: 'letter' })).toBe(false);
});

describe('in words', () => {
  const [bo, ann] = [{ key: 'bo-key', name: 'Bo <b>' }, { key: 'ann-key', name: 'Ann' }];
  const letter: Letter = { what: 'letter', to: bo, sealed: 'x'.repeat(200), by: ann };
  const kind = 'pageabcdefghijkl' as PageKind;
  const own = (over: Partial<OwnLetter> = {}): OwnLetter => ({ kind, letter, copies: 1, mine: false, known: null, here: false, ...over });
  const says = (one: OwnLetter, refused = ''): string => lettersPart([one], refused).replace(/<style.*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('is for somebody by the name that they have now', () => {
    const [was, is] = [{ key: 'bo-key', name: 'Bo' }, { key: 'bo-key', name: 'Robin' }];
    expect([nowCalled(was, [ann, is]), nowCalled(was, [ann]), nowCalled(null, [ann])]).toEqual([is, was, null]);
  });
  it('TYPE says for whom it is, and that only those can open it', () => {
    expect([letterWords({ to: null, text: 'Hi' }, false), letterWords({ to: ann, text: ' ' }, false), letterWords({ to: ann, text: 'Hi' }, true), letterWords({ to: ann, text: 'x'.repeat(MAX_LETTER) }, true), letterWords({ to: ann, text: 'Hi' }, false)]).toEqual([
      'PICK WHOM IT IS FOR.', 'WRITE TO ANN UP HERE.', 'ONLY ANN CAN OPEN IT. ROOM FOR 598 MORE LETTERS.', 'ONLY ANN CAN OPEN IT. THE SHEET IS FULL.', 'YOUR GAME HAS NO GOOD KEY OF ANN, SO IT CAN\'T BE SEALED FOR THEM.',
    ]);
  });

  it('the PACK page opens one’s own, and has the others on their way', () => {
    expect(lettersPart([], 'x')).toBe('');
    expect(says(own())).toBe(' ✉️ LETTERS A letter for Bo &lt;b&gt; From Ann. Only Bo &lt;b&gt; can open it. PUT IT IN A CRATE FOR BO &lt;B&gt; Send the crate to the station where they are, and say what whoever brings it gets. Or take it there yourself. ');
    expect(says(own({ here: true }), 'No')).toContain('GIVE IT TO BO &lt;B&gt; No');
    // (Bo may write another name on it.)
    const mine = own({ mine: true, known: 'Bobby <i>', letter: { ...letter, to: ann, by: bo } });
    expect(says(mine)).toBe(' ✉️ LETTERS A letter for you It says that it is from Bo &lt;b&gt;. OPEN IT ');
    const open = says({ ...mine, open: { is: { text: 'Hi <i>\nyou', day: 20_819, signed: true } } });
    expect(open).toContain('PUT IT AWAY JANUARY 1, 2027 Hi &lt;i&gt; you ✓ Signed by Bobby &lt;i&gt;, whom you know.');
    expect(says({ ...mine, open: { is: null } })).toContain('What is in it makes no sense');
  });

  it('whose word it is', () => {
    const words = (signed: boolean, known: string | null): string => signedWords({ letter, known, open: { is: { text: 'Hi', day: 20_819, signed } } }).replace(/<[^>]+>/g, '');
    expect([words(true, null), words(false, 'Ann')]).toEqual(['Signed by somebody who calls themselves Ann. They are not among your contacts.', 'It isn’t signed with the key of Ann, so it may not be from them.']);
    expect((['gone', 'unsaved', 'heavy', 'no floor'] as const).map(postRefusal)).toEqual(['It is not in your pack any more.', 'This browser can keep nothing, so it stays in your pack.', 'The ship can carry nothing more, not even a letter.', 'There is no free floor for a crate here.']);
  });

  it('and its picture stays within the envelope', () => {
    const c2d = { fillStyle: '', fillRect: vi.fn() };
    paintEnvelope(c2d as never, { to: { ...bo, name: 'W'.repeat(24) }, by: { ...ann, name: 'W'.repeat(24) } });
    for (const [x, y, w, h] of c2d.fillRect.mock.calls) expect([x >= 0, y >= 0, x + w <= ENVELOPE.w, y + h <= ENVELOPE.h, w >= 0]).toEqual([true, true, true, true, true]);
  });
});
