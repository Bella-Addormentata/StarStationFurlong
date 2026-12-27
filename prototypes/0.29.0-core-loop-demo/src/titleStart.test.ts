/**
 * 🏠 A returning player's loading screen (#79): it names the room ahead and
 * goes on by itself, START AT HOME is on it where home is another room, and on
 * the way home it stays up until home is here or the player starts elsewhere.
 * It takes a player with several computers to the room they were last in on
 * another one, and does not wait for that room for ever.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ENTER_PATIENCE_MS, noFacts, type FirstRunFacts } from './firstRunSteps';
import {
  OFFER_MS, ONWARD_MS, pressOnce, titleState, titleTick, titleView, waySteps, type OnwardRoom, type TitleRooms, type TitleState,
} from './titleStart';

const rooms = (over: Partial<TitleRooms> = {}): TitleRooms => ({
  ahead: 'Casino Royale', home: "Robin's Den", homeAhead: false, homeHere: false, ...over,
});
const up = (over: Partial<FirstRunFacts> = {}): FirstRunFacts => ({ ...noFacts(), node: 'up', ...over });
/** `ms` of the screen's clock, a quarter of a second at a time. */
const run = (s: TitleState, ms: number, held = false): TitleState => {
  for (let t = 0; t < ms; t += 250) s = titleTick(s, 250, { held });
  return s;
};
const labels = (s: TitleState, r = rooms(), f = up()): string[] => titleView(s, r, f).buttons.map((b) => b.label);

describe('the offer', () => {
  it('stands a few seconds, then the station opens by itself', () => {
    let s = titleState('elsewhere');
    expect(s.mode).toBe('offer');
    s = run(s, OFFER_MS - 250);
    expect(s.mode).toBe('offer');
    expect(run(s, 250).mode).toBe('open');
  });

  it('does not run out under the pointer or the keyboard', () => {
    const s = run(titleState('elsewhere'), 4 * OFFER_MS, true);
    expect(s).toEqual(titleState('elsewhere'));
    expect(run(s, OFFER_MS).mode).toBe('open');
  });

  it('does not run out in a stall of a page that is still loading', () => {
    const s = titleTick(titleState('elsewhere'), 60_000, {});
    expect(s.mode).toBe('offer');
    expect(s.left).toBeGreaterThanOrEqual(OFFER_MS - 1_000);
  });

  it('names the room ahead and the home, START AT HOME first', () => {
    const v = titleView(titleState('elsewhere'), rooms(), up());
    expect(v.heading).toBe('Next stop: Casino Royale');
    expect(v.clock).toBe('8 s');
    expect(v.buttons).toEqual([
      { to: 'home', label: '🏠  START AT HOME', strong: true },
      { to: 'now', label: 'GO THERE NOW', strong: false },
    ]);
    expect(v.note).toBe("Your home is Robin's Den.");
    expect(v.steps).toEqual([]);
  });

  it('🧬 says what does not come home with the player, where home is offered', () => {
    const stays = '12 ice stays in Casino Royale until you are there again.';
    expect(titleView(titleState('elsewhere'), rooms({ stays }), up()).note).toBe(`Your home is Robin's Den. ${stays}`);
    expect(titleView(titleState('elsewhere'), rooms({ stays, home: '' }), up()).note).toBe(stays);
    for (const home of [{ home: null }, { homeAhead: true }]) expect(titleView(titleState('elsewhere'), rooms({ stays, ...home }), up()).note).toBe('');
  });

  it('counts down in whole seconds and never shows none left', () => {
    let s = titleState('elsewhere');
    const seen = new Set<string>();
    while (s.mode === 'offer') {
      seen.add(titleView(s, rooms(), up()).clock);
      s = titleTick(s, 250, {});
    }
    expect([...seen]).toEqual(['8 s', '7 s', '6 s', '5 s', '4 s', '3 s', '2 s', '1 s']);
  });

  it('speaks of rooms without a name too, never of their ids', () => {
    const v = titleView(titleState('elsewhere'), rooms({ ahead: '', home: '' }), up());
    expect(v.heading).toBe('Next stop: the room you were last in');
    expect(v.note).toBe('');
  });

  it('is not made where home is the room ahead: nothing to choose, nothing to wait for', () => {
    const s = titleState('home');
    expect(s.mode).toBe('open');
    const r = rooms({ ahead: "Robin's Den", homeAhead: true });
    expect(titleView(s, r, up())).toEqual({ heading: "Next stop: Robin's Den, your home", clock: '', steps: [], buttons: [], note: '' });
    expect(titleView(s, rooms({ ahead: '', home: '', homeAhead: true }), up()).heading).toBe('Next stop: home');
  });
});

describe('the way home', () => {
  it('holds the screen until home is here, however long that takes', () => {
    let s = run(titleState('homeward'), 3 * ENTER_PATIENCE_MS);
    expect(s.mode).toBe('homeward');
    s = titleTick(s, 250, { arrived: true });
    expect(s.mode).toBe('open');
  });

  it('offers the other room all along, and lights it once home is late', () => {
    const early = titleState('homeward');
    expect(titleView(early, rooms(), up())).toMatchObject({
      heading: "Taking you home to Robin's Den",
      buttons: [{ to: 'ahead', label: 'START AT CASINO ROYALE INSTEAD', strong: false }],
      note: '',
    });
    const late = run(early, ENTER_PATIENCE_MS);
    const v = titleView(late, rooms(), up());
    expect(v.buttons[0].strong).toBe(true);
    expect(v.note).toContain("Robin's Den has not answered yet");
    expect(v.note).toContain('may be off');
    expect(titleView(late, rooms(), { ...noFacts(), node: 'down' }).note).toContain("Your computer's node is not answering");
    expect(labels(early, rooms({ ahead: '' }))).toEqual(['START WHERE YOU LEFT OFF INSTEAD']);
  });

  it('offers only to end the wait, where home is the room ahead as well', () => {
    const same = rooms({ ahead: "Robin's Den", homeAhead: true });
    expect(titleView(titleState('homeward'), same, up())).toMatchObject({
      heading: "Taking you home to Robin's Den",
      buttons: [{ to: 'ahead', label: 'OPEN THE STATION NOW', strong: false }],
    });
    const late = titleView(run(titleState('homeward'), ENTER_PATIENCE_MS), same, up());
    expect(late.buttons).toEqual([{ to: 'ahead', label: 'OPEN THE STATION NOW', strong: true }]);
    expect(late.note).toMatch(/has not answered yet\. .* You can wait, or open the station without it\.$/);
  });

  const den = { name: "Robin's Den", isHome: true, here: false };
  const step = (f: FirstRunFacts, to = den) => waySteps(f, to).map((l) => `${l.key} ${l.mark}`);

  it('says where the search stands, and nothing of Chia or the wallet', () => {
    expect(step(noFacts())).toEqual(['node busy', 'dial wait', 'room wait']);
    expect(step(up({ chiaOff: false, wallet: 'on', dialing: 2 }))).toEqual(['node done', 'dial busy', 'room wait']);
    expect(step(up({ linked: true }))).toEqual(['node done', 'dial done', 'room busy']);
    expect(step(up({ linked: true, arrived: true }))).toEqual(['node done', 'dial done', 'room done']);
    // This computer has a copy from the last visit, and nobody else is on.
    expect(step(up({ failed: 1, arrived: true }))).toEqual(['node done', 'room done']);
  });

  it('asks no other computer for a home this one keeps', () => {
    const here = { ...den, here: true };
    expect(step(noFacts(), here)).toEqual(['node busy', 'room wait']);
    expect(step(up(), here)).toEqual(['node done', 'room busy']);
    expect(waySteps(up(), here)[1].text).toBe("Opening Robin's Den…");
    expect(titleView(titleState('homeward'), rooms({ homeHere: true }), up()).steps).toEqual(waySteps(up(), here));
  });

  it('reads right for a home without a name', () => {
    const bare = rooms({ home: '' });
    expect(titleView(titleState('homeward'), bare, up()).heading).toBe('Taking you home');
    const texts = [noFacts(), up(), up({ linked: true }), up({ linked: true, arrived: true })].flatMap((f) => waySteps(f, { ...den, name: '' }));
    for (const { text } of texts) expect(text).not.toMatch(/undefined|null|\s{2}| \./);
    expect(texts.at(-1)!.text).toBe('Your home is here.');
  });
});

describe('the look for where they were on another computer', () => {
  it('holds a screen that has nothing else to wait for, and can be left', () => {
    const same = rooms({ ahead: "Robin's Den", homeAhead: true });
    let s = titleState('home', true);
    s = titleTick(s, 5_000, { arrived: true, looking: true });
    expect(s.mode).toBe('offer');
    expect(titleView(s, same, up(), { looking: true })).toEqual({
      heading: "Next stop: Robin's Den, your home",
      clock: '',
      steps: [{ key: 'look', mark: 'busy', text: 'Checking where you were on your other computers…' }],
      buttons: [{ to: 'now', label: 'GO THERE NOW', strong: false }],
      note: '',
    });
    expect(titleTick(s, 250, { arrived: true }).mode).toBe('open');
  });

  it('outlasts the offer and the way home, and changes neither', () => {
    let s = titleState('elsewhere', true);
    for (let t = 0; t < 2 * OFFER_MS; t += 250) s = titleTick(s, 250, { looking: true });
    expect(s).toMatchObject({ mode: 'offer', left: 0 });
    const v = titleView(s, rooms(), up(), { looking: true });
    expect(v.clock).toBe('');
    expect(v.buttons.map((b) => b.to)).toEqual(['home', 'now']);
    expect(titleTick(s, 250, {}).mode).toBe('open');
    const home = titleTick(titleState('homeward', true), 250, { arrived: true, looking: true });
    expect(home.mode).toBe('homeward');
    expect(titleView(home, rooms(), up({ arrived: true }), { looking: true }).steps.at(-1)?.key).toBe('look');
    expect(titleTick(home, 250, { arrived: true }).mode).toBe('open');
  });

  it('is for a player without a home too, who is offered none', () => {
    const none = rooms({ home: null });
    expect(titleView(titleState('home', true), none, up(), { looking: true })).toMatchObject({
      heading: 'Next stop: Casino Royale', buttons: [{ to: 'now' }], note: '',
    });
    expect(titleState('home').mode).toBe('open');
  });
});

describe('the way to where they were on another computer', () => {
  const pool: OnwardRoom = { name: 'Pool', isHome: false, isAhead: false, here: false, instead: 'Casino Royale' };
  const view = (s: TitleState, r = rooms(), to = pool, f = up()) => titleView(s, r, f, { onward: to });
  const early = titleState('onward');
  const late = run(early, 10_000);

  it('is said, with home and this computer\'s own last room on offer', () => {
    expect(view(early)).toMatchObject({
      heading: 'Taking you to Pool, where you were on your other computer',
      clock: '',
      note: '',
      buttons: [
        { to: 'home', label: '🏠  START AT HOME', strong: false },
        { to: 'ahead', label: 'START AT CASINO ROYALE INSTEAD', strong: false },
      ],
    });
    expect(view(early).steps).toEqual(waySteps(up(), pool));
  });

  it('opens when that room is here', () => {
    expect(titleTick(early, 250, { arrived: true }).mode).toBe('open');
    expect(titleTick(early, 250, { arrived: true, looking: true }).mode).toBe('onward');
  });

  it('says that the room is silent, and where the start goes then, before it does', () => {
    expect(run(early, ONWARD_MS)).toMatchObject({ mode: 'onward', waited: ONWARD_MS });
    const v = view(late);
    expect(v.note).toBe('Pool has not answered yet. The computer that keeps it may be off. If that stays so, you start at Casino Royale.');
    expect(v.buttons.map((b) => b.strong)).toEqual([true, false]);
    expect(view(late, rooms(), pool, { ...noFacts(), node: 'down' }).note).toBe(
      "Your computer's node is not answering, and Pool can only be reached through it. If that stays so, you start at Casino Royale.",
    );
  });

  it('gives the room its time once this computer\'s node is there, however late that was', () => {
    let s = titleTick(run(early, 28_000), 250, { up: true });
    expect(s.waited).toBe(10_000);
    s = titleTick(s, 250, { up: true });
    expect(s.waited).toBe(10_250);
    // One that was there from the first look on changes nothing.
    expect(titleTick(titleTick(early, 250, { up: true }), 250, { up: true }).waited).toBe(250);
  });

  it('offers no room twice', () => {
    // Home is where this computer was: START AT HOME says it.
    expect(view(early, rooms({ ahead: "Robin's Den", homeAhead: true })).buttons.map((b) => b.to)).toEqual(['home']);
    // They were at home, on the other computer.
    const den = { ...pool, name: "Robin's Den", isHome: true };
    const v = view(early, rooms(), den);
    expect(v.heading).toBe("Taking you home to Robin's Den, where you were on your other computer");
    expect(v.buttons.map((b) => b.to)).toEqual(['ahead']);
    // No home at all.
    expect(view(late, rooms({ home: null })).buttons).toEqual([{ to: 'ahead', label: 'START AT CASINO ROYALE INSTEAD', strong: true }]);
    // The start was to go home first, and this computer was last where they were on the other one.
    expect(view(early, rooms({ ahead: 'Pool' }), { ...pool, isAhead: true, instead: "Robin's Den" }).buttons.map((b) => b.to)).toEqual(['home']);
  });

  it('offers the other room where both have the same name, and does not call it by that', () => {
    const other = { to: 'ahead', label: 'START WHERE THIS COMPUTER WAS INSTEAD' };
    expect(view(late, rooms({ ahead: 'Pool', home: null })).buttons).toEqual([{ ...other, strong: true }]);
    expect(view(early, rooms({ ahead: 'Pool' })).buttons).toMatchObject([{ to: 'home' }, other]);
  });

  it('reads right for rooms without a name', () => {
    const bare = { ...pool, name: '', instead: '' };
    const v = view(late, rooms({ ahead: '', home: '' }), bare);
    expect(v.heading).toBe('Taking you to the room you were last in on your other computer');
    expect(v.note).toBe(
      'The room you were last in has not answered yet. The computer that keeps it may be off. If that stays so, you start at the room this computer was in.',
    );
    expect(v.buttons.map((b) => b.label)).toEqual(['🏠  START AT HOME', 'START WHERE THIS COMPUTER WAS INSTEAD']);
    expect(view(early, rooms(), { ...bare, isHome: true }).heading).toBe('Taking you home, where you were on your other computer');
  });
});

describe('Enter held down', () => {
  const press = (over: { key?: string; repeat?: boolean; tagName?: string } = {}): boolean => {
    const { tagName = 'BUTTON', ...key } = over;
    let stopped = false;
    pressOnce({ key: 'Enter', repeat: true, target: { tagName } as unknown as EventTarget, preventDefault: () => { stopped = true; }, ...key });
    return !stopped;
  };

  it('presses a button once, and not the one that takes its place', () => {
    expect(press({ repeat: false })).toBe(true);
    expect(press()).toBe(false);
  });

  it('is left alone where it presses nothing, and so is every other key', () => {
    expect(press({ tagName: 'TEXTAREA' })).toBe(true);
    expect(press({ key: 'ArrowDown' })).toBe(true);
  });
});

describe('the screen in the game (main.ts)', () => {
  const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8');
  const between = (from: string, to: string): string => {
    const at = main.indexOf(from);
    expect(at, from).toBeGreaterThan(0);
    return main.slice(at, main.indexOf(to, at));
  };

  it('holds the reveal while the choice stands or the way home lasts', () => {
    expect(between('  const maybeFade = () => {', '\n  };\n')).toContain('titleStart?.holds()) return;');
  });

  it('hears a held Enter on all of the title, the buttons of a first start too', () => {
    const setup = between('\nfunction setupClickToEnter() {', '\n}\n');
    const heard = setup.indexOf('document.getElementById("welcome-content")?.addEventListener("keydown", pressOnce);');
    expect(heard).toBeGreaterThan(0);
    expect(setup.indexOf('\n  if (firstRun) {')).toBeGreaterThan(heard);
  });

  it('settles where the boot goes before the boot begins', () => {
    const setup = between('\nfunction setupClickToEnter() {', '\n}\n');
    const mounted = setup.indexOf('if (!firstRun) titleStart = mountReturningTitle(skipDwell);');
    expect(mounted).toBeGreaterThan(0);
    expect(setup.indexOf('\n  bootstrapNetworking();')).toBeGreaterThan(mounted);
  });

  it('START AT HOME, then the other room: the first leave may end last, and undoes nothing of the second start', () => {
    const afresh = between('async function startAfresh(', '\n}\n');
    const leaves = afresh.indexOf('const left = leaveRoom();');
    const waits = afresh.indexOf('await left;');
    expect(leaves).toBeGreaterThan(0);
    // The rules change in the leave's own first step…
    for (const rule of ['const epoch = sessionEpoch;', 'pendingBootstrapOverride = null;', 'urlSeedImport = null;', 'activeBootstrap = null;', 'putLastRoom(lastRoom);']) {
      expect(afresh.indexOf(rule), rule).toBeGreaterThan(leaves);
      expect(afresh.lastIndexOf(rule), rule).toBeLessThan(waits);
    }
    // …and all that comes after the wait is this start's own boot, if it is still the newest.
    expect(afresh.slice(waits)).toMatch(/^await left;\s+(?:\/\/[^\n]*\s+)*if \(epoch !== sessionEpoch\) return;\s+await bootstrapNetworking\(\);\s*$/);
  });

  it('a link that is still being looked up brings nobody back from the room they chose meanwhile', () => {
    const link = between('  const urlSeed = new URL(window.location.href)', '\n  }\n');
    const settles = link.slice(link.indexOf('resolveBridgeBootstrap(imported)'));
    expect(settles).toMatch(/\.then\(\(resolved\) => \{\s+(?:\/\/[^\n]*\s+)*if \(pendingBootstrapOverride !== imported\) return;\s+pendingBootstrapOverride = resolved;/);
    // The slot it looks at is the one it took itself, in the same step.
    expect(link.indexOf('pendingBootstrapOverride = imported;')).toBeGreaterThan(0);
    expect(link.indexOf('pendingBootstrapOverride = imported;')).toBeLessThan(link.indexOf('urlSeedImport ='));
  });

  it('a boot that failed cleans up after itself only, when a start was chosen meanwhile', () => {
    const boot = between('async function bootstrapNetworking() {', '\n}\n');
    const cleanUp = boot.slice(boot.indexOf('const left = leaveRoom();'));
    const asks = cleanUp.search(/await left;\s+(?:\/\/[^\n]*\s+)*if \(leaveEpoch !== sessionEpoch\) \{\s+standDown\(\);\s+return;\s+\}/);
    expect(asks).toBeGreaterThan(0);
    expect(cleanUp.indexOf('scheduleWelcomeRetry();')).toBeGreaterThan(asks);
  });

  it('never claims the room\'s defaults on the way home: it has its owner', () => {
    const boot = between('async function bootstrapNetworking() {', '\n}\n');
    expect(boot).toContain('if (route === "dock" || route === "bound" || route === "resume") {');
    expect(boot).toContain('/* claimRoomDefaults */ () => route === "home");');
  });
});
