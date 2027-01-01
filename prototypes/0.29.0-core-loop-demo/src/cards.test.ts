/**
 * 📇 Business cards: whoever has one can add whose it is to their contacts, and nobody else by it (cards.ts, cardsHere.ts); what the PACK page says of
 * them (cardPanel.ts), and what they look like (cardPaint.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageKind } from './bookKinds';
import { CARD, paintCard } from './cardPaint';
import { cardsPart, type OwnCard } from './cardPanel';
import { asCard, type BusinessCard } from './cards';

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
  if (!stores.has(name)) stores.set(name, new Map());
  vi.resetModules();
  const [keys, here, books, pack, people, contacts] = await Promise.all([import('./keypair'), import('./cardsHere'), import('./books'), import('./orePack'), import('./identity'), import('./contacts')]);
  people.setPlayerName(name);
  return { ...keys, ...here, ...books, ...pack, ...contacts, me: { key: keys.getIdentityPub(), name } };
}
const copy = <T>(of: T): T => JSON.parse(JSON.stringify(of)) as T;

// (Each game is loaded anew, which takes a while.)
it('Ann’s card adds her to Bo’s contacts, and only hers does', { timeout: 20_000 }, async () => {
  const bo = await game('Bo');
  const ann = await game('Ann');
  expect([ann.cardDraft(), ann.keepCard({ title: 'Taxi pilot', line: 'Any time, anywhere', ink: 'gold' }), ann.cardDraft().title]).toEqual([{ title: '', line: '', ink: 'black' }, true, 'Taxi pilot']);
  const card = ann.cardNow()!;
  expect([card, ann.isTheirs(card)]).toEqual([{ what: 'bizcard', by: ann.me, title: 'Taxi pilot', line: 'Any time, anywhere', ink: 'gold', sig: expect.any(String) }, true]);
  const kind = ann.kindOfPrint(card) as PageKind;
  ann.stowAll({ [kind]: 1 });
  // (Her own is no use to her.)
  expect([ann.addFromCard(kind), ann.listContacts()]).toEqual([false, []]);
  who = 'Bo';
  expect([bo.learnPrint(kind, copy(card)), bo.addFromCard(kind), bo.getContact(ann.me.key)]).toEqual([true, true, { pub: ann.me.key, name: 'Ann', friend: false, addedAt: expect.any(Number) }]);
  // What somebody else wrote on it is not hers, nor is her name over another key.
  for (const other of [{ title: 'Thief' }, { line: undefined }, { ink: 'black' }, { by: { ...ann.me, name: 'Cy' } }, { by: bo.me }] as Array<Partial<BusinessCard>>) expect(bo.isTheirs({ ...card, ...other })).toBe(false);
  const forged = bo.kindOfPrint({ ...card, by: { key: 'B'.repeat(43), name: 'Dot' } }) as PageKind;
  expect([bo.addFromCard(forged), bo.listContacts().length]).toEqual([false, 1]);
  // A friend stays one.
  bo.setFriend(ann.me.key, true);
  bo.addFromCard(kind);
  expect(bo.getContact(ann.me.key)!.friend).toBe(true);
  bo.stowAll({ [kind]: 1 });
  expect([bo.ownCards(), await bo.throwCard(kind), await bo.throwCard(kind), bo.ownCards()]).toEqual([[kind], true, false, []]);
});

const ann = { key: 'A'.repeat(43), name: 'Ann <b>' };
const card: BusinessCard = { what: 'bizcard', by: ann, title: 'Baker <i>', line: 'Deck 2', ink: 'black', sig: 'x'.repeat(86) };

it('a record of one is only what makes sense', () => {
  const plain = { what: 'bizcard', by: ann, ink: 'black', sig: card.sig };
  expect([asCard(copy({ ...card, more: 1 })), asCard({ ...plain, title: ' ', line: 7 })]).toEqual([card, plain]);
  for (const wrong of [null, 7, {}, { ...card, what: 'card' }, { ...card, by: null }, { ...card, ink: 'white' }, { ...card, sig: 'x' }]) expect(asCard(wrong)).toBeNull();
});

describe('on the PACK page', () => {
  const own = (over: Partial<OwnCard> = {}): OwnCard => ({ kind: 'pageabcdefghijkl' as PageKind, card, copies: 1, genuine: true, mine: false, known: null, namesake: false, ...over });
  const says = (...all: OwnCard[]): string => cardsPart(all).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  it('it says whose each is, and what there is to do with it', () => {
    expect(cardsPart([])).toBe('');
    expect(says(own({ copies: 2 }))).toBe(' 📇 BUSINESS CARDS Ann &lt;b&gt; · 2 CARDS Baker &lt;i&gt; Deck 2 ADD ANN &lt;B&gt; TO YOUR CONTACTS ');
    expect(says(own({ known: 'Ann <b>' }))).toContain('✓ One of your contacts. THROW IT AWAY');
    expect(says(own({ known: 'A<n>' }))).toContain('✓ One of your contacts, as A&lt;n&gt;.');
    expect(says(own({ namesake: true }))).toContain('Take care: the Ann &lt;b&gt; among your contacts has another key than this one. ADD');
    // (One that only says it is theirs isn't.)
    expect(says(own({ mine: true, genuine: false }))).toBe(' 📇 BUSINESS CARDS Ann &lt;b&gt; Baker &lt;i&gt; Deck 2 It isn’t signed with the key of Ann &lt;b&gt;, so it isn’t theirs. THROW IT AWAY ');
    expect([says(own({ genuine: false })).includes('ADD'), says(own({ genuine: false })).includes('THROW IT AWAY'), says(own({ mine: true })).includes('Your own, to give away.')]).toEqual([false, true, true]);
  });
  it('those first that are new to them', () => {
    const all = says(own({ mine: true, card: { ...card, title: 'Mine' } }), own({ known: 'Ann', card: { ...card, title: 'Known' } }), own({ card: { ...card, title: 'New' } }));
    expect(['New', 'Known', 'Mine'].map((one) => all.indexOf(one))).toEqual(['New', 'Known', 'Mine'].map((one) => all.indexOf(one)).sort((a, b) => a - b));
  });
  it('and its picture stays within it', () => {
    for (const one of [card, { ...card, by: { ...ann, name: 'W'.repeat(24) }, title: 'W'.repeat(32), line: 'W'.repeat(64) }, { ...card, by: { ...ann, name: '🦊' }, title: undefined, line: undefined }]) {
      const c2d = { fillStyle: '', fillRect: vi.fn() };
      paintCard(c2d as never, one);
      expect(c2d.fillRect.mock.calls.filter(([x, y, w, h]) => x < 0 || y < 0 || x + w > CARD.w || y + h > CARD.h)).toEqual([]);
    }
  });
});
