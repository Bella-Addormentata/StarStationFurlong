// sharesOutside.ts: when the game hands what the player shows outside to their Splash program, what it says of that program,
// and what it hears from there.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TESTNET11 } from './chiaNetwork';
import { setOffersLane, type OfferAsk } from './chiaOffers';
import { setPayLane } from './pay';
import { payloadOf } from './payTestKit';
import { forgetOutsideForTest, isSplashAddress, nextOutside, outsideNow, setSplashFriend, setSplashPort, shownOutside, splashCommand, splashFriend, splashNow, splashPort } from './sharesOutside';

const [SECOND, MINUTE, NOW] = [1_000, 60_000, 1_800_000_000_000];
const ACME = 'ac'.repeat(32);
/** What a program says that is linked with two others. */
const LINKED = { runs: true, peers: 2, heard: 0 };
const kept = new Map<string, string>();
const asked: OfferAsk[] = [];
/** What the node answers to each kind of question; null: nothing. */
let says: Partial<Record<OfferAsk['op'], object | null>> = {};
beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => void kept.set(name, value) });
  kept.clear();
  asked.length = 0;
  says = { splash: { ok: true, splash: LINKED }, show: { ok: true, splash: LINKED }, heard: { ok: true, outside: [] } };
  setPayLane({ net: () => TESTNET11, ask: () => Promise.reject(new Error('not here')) });
  setOffersLane((ask) => {
    asked.push(ask);
    const answer = says[ask.op];
    return Promise.resolve(answer ? payloadOf({ op: ask.op, net: 'testnet11', ...answer }) : null);
  });
  forgetOutsideForTest();
});
afterEach(() => {
  setPayLane(null);
  setOffersLane(null);
  vi.unstubAllGlobals();
});
/** A second goes by: what the game asks its node for, and whether there was an answer. */
const tick = async (now: number, texts: readonly string[] = [], assets: readonly string[] = []): Promise<boolean | null> => (await nextOutside(now, texts, () => assets)?.()) ?? null;
/** …and many of them. What was asked for, with the second. */
async function over(from: number, seconds: number, texts: readonly string[], each?: (now: number) => void): Promise<[at: number, what: string][]> {
  const all: [number, string][] = [];
  for (let s = 0; s < seconds; s += 1) {
    const [now, before] = [from + s * SECOND, asked.length];
    each?.(now);
    await tick(now, texts, [ACME]);
    for (const ask of asked.slice(before)) all.push([s, ask.op === 'show' ? ask.text : ask.op]);
  }
  return all;
}

describe('what the player shows outside', () => {
  it('goes to their Splash program at once, and again and again, more and more seldom, every other time in capitals', async () => {
    expect(shownOutside('one')).toEqual({ times: 0 });
    expect(await over(NOW, 3, ['one', 'two'])).toEqual([[0, 'one'], [1, 'two']]);
    expect(asked[0]).toEqual({ op: 'show', text: 'one', port: 4000 });
    expect([shownOutside('one'), shownOutside('two')]).toEqual([{ times: 1, at: NOW }, { times: 1, at: NOW + SECOND }]);
    const later = await over(NOW + 3 * SECOND, 100 * 60, ['one']);
    const minutes = later.map(([s, what]) => [(s + 3) / 60, what]);
    // (As it is, it follows soon: not everybody reads capitals.)
    expect(minutes).toEqual([[2, 'ONE'], [4, 'one'], [8, 'ONE'], [10, 'one'], [18, 'ONE'], [20, 'one'], [36, 'ONE'], [38, 'one'], [68, 'ONE'], [70, 'one'], [100, 'ONE']]);
    expect(shownOutside('one')).toEqual({ times: 12, at: NOW + 100 * MINUTE });
    // What isn't shown any more isn't handed over, and begins anew when it is.
    expect(await over(NOW + 3 * 60 * MINUTE, 60, [])).toEqual([]);
    expect(shownOutside('one')).toEqual({ times: 0 });
    expect(await over(NOW + 4 * 60 * MINUTE, 60, ['one'])).toEqual([[0, 'one']]);
  });

  it('is tried once a minute while no program answers, and all of it goes out as soon as one does', async () => {
    says.show = { ok: false, why: 'nosplash', error: 'no Splash program answers at port 4000 of this computer' };
    expect(await over(NOW, 150, ['one', 'two', 'three'])).toEqual([[0, 'one'], [60, 'one'], [120, 'one']]);
    for (const text of ['one', 'two']) expect(shownOutside(text)).toEqual({ times: 0, why: 'nosplash' });
    says.show = { ok: true, splash: LINKED };
    expect(await over(NOW + 150 * SECOND, 60, ['one', 'two', 'three'])).toEqual([[30, 'one'], [31, 'two'], [32, 'three']]);
    expect(shownOutside('one')).toEqual({ times: 1, at: NOW + 180 * SECOND });
  });

  it('reached nobody where the program is linked with nobody', async () => {
    says.show = { ok: true, splash: { ...LINKED, peers: 0 } };
    expect(await over(NOW, 90, ['one', 'two'])).toEqual([[0, 'one'], [60, 'one']]);
    expect(shownOutside('two')).toEqual({ times: 0, why: 'alone' });
    // (One that doesn't tell how many there are may have reached somebody.)
    says.show = { ok: true, splash: { runs: true, heard: 0 } };
    expect(await over(NOW + 90 * SECOND, 60, ['one', 'two'])).toEqual([[30, 'one'], [31, 'two']]);
    expect(shownOutside('two')).toEqual({ times: 1, at: NOW + 121 * SECOND });
  });

  it('goes out as soon as somebody sees that the program is there, or is linked with others', async () => {
    says = { ...says, show: { ok: false, why: 'nosplash' }, splash: { ok: true, splash: { runs: false, heard: 0 } } };
    const looks = (now: number): void => void splashNow(now);
    expect(await over(NOW, 8, ['one'], looks)).toEqual([[0, 'one'], [1, 'splash'], [6, 'splash']]);
    says = { ...says, show: { ok: true, splash: LINKED }, splash: { ok: true, splash: { runs: true, peers: 0, heard: 0 } } };
    expect(await over(NOW + 8 * SECOND, 5, ['one'], looks)).toEqual([[3, 'splash']]);
    expect(shownOutside('one')).toEqual({ times: 0, why: 'alone' });
    says.splash = { ok: true, splash: LINKED };
    expect(await over(NOW + 13 * SECOND, 5, ['one'], looks)).toEqual([[3, 'splash'], [4, 'one']]);
    // …and hears at once that it is gone again.
    says.splash = { ok: true, splash: { runs: false, heard: 0 } };
    await over(NOW + 18 * SECOND, 6, ['one'], looks);
    expect(shownOutside('one')).toEqual({ times: 1, at: NOW + 17 * SECOND, why: 'nosplash' });
  });

  it('is said to be refused, with the reason, and the others go out all the same', async () => {
    says.show = { ok: false, why: 'refused', error: "your Splash program did not take it: Invalid offer format: does not start with 'offer1'" };
    expect(await tick(NOW, ['one', 'two'])).toBe(true);
    expect(shownOutside('one')).toEqual({ times: 0, why: 'refused', words: "your Splash program did not take it: Invalid offer format: does not start with 'offer1'" });
    says.show = { ok: true, splash: LINKED };
    expect(await over(NOW + SECOND, 62, ['one', 'two'])).toEqual([[0, 'two'], [59, 'one']]);
    expect(shownOutside('one')).toEqual({ times: 1, at: NOW + MINUTE });
    // One that was there, and refuses it now, was there all the same.
    says.show = { ok: false, why: 'nosplash' };
    await over(NOW + 3 * MINUTE, 1, ['one', 'two']);
    expect(shownOutside('two').why).toBe('nosplash');
    says.show = { ok: false, why: 'refused', error: 'x' };
    expect(await over(NOW + 4 * MINUTE, 3, ['one', 'two'])).toEqual([[0, 'ONE'], [1, 'TWO']]);
    expect(shownOutside('two')).toEqual({ times: 1, at: NOW + SECOND, why: 'refused', words: 'x' });
    // (Its reason is no reason why nobody hears of anything.)
    says.splash = { ok: true, splash: { runs: false, heard: 0 } };
    splashNow(NOW + 4 * MINUTE + 3 * SECOND);
    await tick(NOW + 4 * MINUTE + 3 * SECOND, ['one', 'two']);
    expect(shownOutside('two')).toEqual({ times: 1, at: NOW + SECOND, why: 'nosplash' });
  });

  it('is not said to be anything where the node itself gives no answer', async () => {
    for (const nothing of [null, { ok: false, why: 'chain' }]) {
      says.show = nothing;
      expect(await tick(NOW, ['one'])).toBe(false);
      expect(shownOutside('one')).toEqual({ times: 0 });
    }
  });
});

describe('the program', () => {
  it('is looked for as long as somebody asks, every five seconds', async () => {
    expect(await over(NOW, 10, [])).toEqual([]);
    says.splash = { ok: true, splash: { ...LINKED, hook: 'http://127.0.0.1:8080/api/splash', heard: 7, last: NOW / 1000 - 5 } };
    expect(splashNow(NOW)).toBeUndefined();
    expect(await over(NOW, 12, [], (now) => void splashNow(now))).toEqual([[0, 'splash'], [5, 'splash'], [10, 'splash']]);
    expect(splashNow(NOW + 12 * SECOND)).toEqual({ runs: true, peers: 2, hook: 'http://127.0.0.1:8080/api/splash', heard: 7, last: NOW - 5 * SECOND });
    // Nobody begins with what was so a while ago.
    expect(splashNow(NOW + MINUTE)).toBeUndefined();
    says.splash = null;
    expect(await tick(NOW + MINUTE)).toBe(false);
    expect(splashNow(NOW + MINUTE)).toBeNull();
    // (A node of an older version knows no such question.)
    says.splash = { ok: false, why: 'refused', error: 'unknown request' };
    expect(await tick(NOW + MINUTE)).toBe(false);
    expect(splashNow(NOW + MINUTE)).toBeNull();
    says.splash = { ok: true, splash: LINKED };
    await tick(NOW + MINUTE);
    expect(splashNow(NOW + MINUTE)).toEqual(LINKED);
    expect(splashNow(NOW + 2 * MINUTE)).toBeUndefined();
  });

  it('is at the port that the player says, and what was said of another one is forgotten', async () => {
    expect(splashPort()).toBe(4000);
    await tick(NOW, ['one']);
    for (const no of [0, -1, 1.5, 65_535, NaN]) setSplashPort(no);
    expect(splashPort()).toBe(4000);
    // (An answer that comes from the one before is of no interest any more.)
    says.show = { ok: false, why: 'nosplash' };
    const late = nextOutside(NOW + 2 * MINUTE, ['one'], () => [])!();
    setSplashPort(4100);
    await late;
    expect([splashPort(), shownOutside('one'), splashNow(NOW)]).toEqual([4100, { times: 0 }, undefined]);
    says.show = { ok: true, splash: LINKED };
    await tick(NOW + 2 * MINUTE, ['one']);
    expect(asked.at(-1)).toEqual({ op: 'show', text: 'one', port: 4100 });
    // The game remembers it, and nothing else that lies there.
    forgetOutsideForTest();
    expect(splashPort()).toBe(4100);
    for (const odd of ['', 'x', '0', '70000']) {
      forgetOutsideForTest();
      kept.set('ssf-splash-port', odd);
      expect([odd, splashPort()]).toEqual([odd, 4000]);
    }
  });

  it('is another one at another port, whatever the one before is like', async () => {
    const none = { runs: false, heard: 0 };
    says = { ...says, show: { ok: false, why: 'nosplash' }, splash: { ok: true, splash: none } };
    splashNow(NOW);
    for (let i = 0; i < 2; i += 1) await tick(NOW, ['one']);
    // (The same number again is no other port.)
    setSplashPort(4000);
    expect([shownOutside('one'), splashNow(NOW + SECOND)]).toEqual([{ times: 0, why: 'nosplash' }, none]);
    splashNow(NOW + 3 * SECOND);
    splashNow(NOW + 5 * SECOND);
    const late = nextOutside(NOW + 5 * SECOND, ['one'], () => [])!();
    setSplashPort(4100);
    expect([shownOutside('one'), splashNow(NOW + 5 * SECOND)]).toEqual([{ times: 0 }, undefined]);
    await late;
    expect([asked.at(-1), splashNow(NOW + 5 * SECOND), shownOutside('one')]).toEqual([{ op: 'splash', port: 4000 }, undefined, { times: 0 }]);
  });

  it('is started with a line that has an address and nothing else in it, whoever the player got that from', () => {
    const ID = '12D3KooWQYhTNQdmr3ArTeUHRYzFg94BKyTkoWBDWez9kSCVe2Xo';
    const line = 'splash --testnet --listen-offer-submission 127.0.0.1:4000 --listen-metrics 127.0.0.1:4001 --offer-hook http://127.0.0.1:8080/api/splash --listen-address /ip4/0.0.0.0/tcp/11511 --identity-file splash-identity.json --known-peer ';
    const HOOK = 'http://127.0.0.1:8080/api/splash';
    // Whoever is the first one names nobody.
    expect(splashCommand(HOOK)).toBe(`${line}/ip4/127.0.0.1/tcp/9/p2p/${ID}`);
    const good = [`/ip4/203.0.113.5/tcp/11511/p2p/${ID}`, `/ip6/2001:db8::1/tcp/11511/p2p/${ID}`, `/dns4/splash.example.org/tcp/4001/p2p/${ID}`, `/dns/example.org/tcp/1/p2p/QmYyQSo1c1Ym7orWxLYvCrM2EmxFTANf8wXmmE7DWjhx5N`];
    for (const address of good) {
      expect([address, isSplashAddress(address)]).toEqual([address, true]);
      setSplashFriend(address);
      expect(splashCommand(HOOK)).toBe(`${line}${address}`);
    }
    const [last] = good.slice(-1);
    for (const bad of [
      '/ip4/203.0.113.5/tcp/11511', `/ip4/203.0.113.5/udp/11511/p2p/${ID}`, `${good[0]}; rm -rf ~`, `${good[0]} --offer-hook http://example.org`, `/dns4/$(id)/tcp/1/p2p/${ID}`, `/ip4/203.0.113.5/tcp/1/p2p/${ID}\nid`,
      `/dns4/a b/tcp/1/p2p/${ID}`, `/ip4/203.0.113.5/tcp/1/p2p/`, `x${good[0]}`, 'x',
    ]) {
      setSplashFriend(bad);
      expect([bad, isSplashAddress(bad), splashFriend()]).toEqual([bad, false, last]);
    }
    forgetOutsideForTest();
    expect(splashFriend()).toBe(last);
    setSplashFriend('');
    expect([splashFriend(), splashCommand(HOOK).endsWith(ID)]).toEqual(['', true]);
    kept.set('ssf-splash-friend', 'x; id');
    forgetOutsideForTest();
    expect(splashFriend()).toBe('');
  });

  it('is there for this session, where the browser keeps nothing', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full'); } });
    setSplashPort(4100);
    expect(splashPort()).toBe(4100);
  });
});

describe('what is for sale outside', () => {
  const offer = { id: 'x', text: 'offer1x', give: { asset: ACME, amount: 5_000 }, want: { amount: 1e11 }, at: NOW / 1000 };
  const looks = (now: number): void => void outsideNow(now);

  it('is asked for every twenty seconds while somebody looks, and at once when the game knows of more companies', async () => {
    expect(await over(NOW, 30, [])).toEqual([]);
    says.heard = { ok: true, outside: [offer] };
    expect(await over(NOW, 45, [], looks)).toEqual([[0, 'heard'], [20, 'heard'], [40, 'heard']]);
    expect(outsideNow(NOW + 45 * SECOND)).toEqual([{ ...offer, ends: Infinity, at: NOW }]);
    expect(asked.at(-1)).toEqual({ op: 'heard', assets: [ACME] });
    await tick(NOW + 46 * SECOND, [], [ACME, 'other']);
    expect(asked.at(-1)).toEqual({ op: 'heard', assets: [ACME, 'other'] });
    expect(await tick(NOW + 47 * SECOND, [], [ACME, 'other'])).toBeNull();
    // Of no company there is nothing to ask, and of very many the first ones are asked about.
    expect(await tick(NOW + 47 * SECOND, [], [])).toBeNull();
    await tick(NOW + 47 * SECOND, [], Array.from({ length: 70 }, (_, i) => `${i}`));
    expect(asked.at(-1)).toMatchObject({ op: 'heard', assets: { length: 64 } });
  });

  it('stays what it was while the node gives no answer, and is nothing where that knows no such thing', async () => {
    says.heard = { ok: true, outside: [offer] };
    looks(NOW);
    await tick(NOW, [], [ACME]);
    says.heard = null;
    looks(NOW + 20 * SECOND);
    expect(await tick(NOW + 20 * SECOND, [], [ACME])).toBe(false);
    expect(outsideNow(NOW + 20 * SECOND)).toHaveLength(1);
    says.heard = { ok: false, why: 'refused', error: 'unknown request' };
    expect(await tick(NOW + 21 * SECOND, [], [ACME])).toBe(true);
    expect(outsideNow(NOW + 21 * SECOND)).toEqual([]);
    expect(await tick(NOW + 22 * SECOND, [], [ACME])).toBeNull();
  });
});
