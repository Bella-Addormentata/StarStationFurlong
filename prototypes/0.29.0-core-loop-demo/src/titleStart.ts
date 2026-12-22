/**
 * 🏠 A returning player's loading screen: a button to start at home (#79).
 *
 * The screen opens the station by itself, onto the room the player was last
 * in (owner, 2026-07-19 and #79). It still does. Where that room is not their
 * home it now names it, waits a few seconds, and offers START AT HOME (owner,
 * 2026-12-22: "a button to the loading splash screen before entering a room").
 *
 * On the way home, by that button or because the player was just loaded from a
 * backup, the screen stays up until home is here: this computer may hold no
 * copy of it yet, and an empty one would look like a home that was cleared
 * out. It says where the search stands and offers the other room instead, so
 * it never holds a player who would rather start there.
 *
 * The state and the words are pure and tested; `mountTitleStart` draws them.
 */
import { focusInView, nextTabStop } from './foxChooser';
import { ENTER_PATIENCE_MS, STEP_COLOR, firstRunSteps, stepGlyph, type FirstRunFacts, type StepLine } from './firstRunSteps';

/** How long the offer stands before the screen goes on by itself. */
export const OFFER_MS = 8_000;
/** The most one look at the clock counts for: a page still loading stalls for
 *  seconds, and they are not the player's to choose in. */
const MAX_TICK_MS = 500;

export interface TitleState {
  /** `offer`: START AT HOME stands and the clock runs. `homeward`: on the way
   *  home, the screen waits for it. `open`: nothing holds the screen. */
  mode: 'offer' | 'homeward' | 'open';
  /** What is left of the offer, ms. */
  left: number;
  /** How long the way home has taken so far, ms. */
  waited: number;
}

export function titleState(homeward: boolean): TitleState {
  return { mode: homeward ? 'homeward' : 'offer', left: OFFER_MS, waited: 0 };
}

/** `ms` later. `held`: the pointer or the keyboard is on the button, so the
 *  screen does not close under it. `arrived`: home is here. */
export function titleTick(s: TitleState, ms: number, held: boolean, arrived: boolean): TitleState {
  if (s.mode === 'offer') {
    const left = held ? s.left : Math.max(0, s.left - Math.min(ms, MAX_TICK_MS));
    return { ...s, left, mode: left > 0 ? 'offer' : 'open' };
  }
  if (s.mode === 'homeward') return arrived ? { ...s, mode: 'open' } : { ...s, waited: s.waited + ms };
  return s;
}

/** The rooms the screen speaks of, by name; '' for one that has none. */
export interface TitleRooms {
  ahead: string;
  home: string;
  /** This computer's own node keeps the home: no other one is asked. */
  homeHere: boolean;
}

export interface TitleView {
  heading: string;
  /** Beside the heading, for the eye only: a reader is not told each second. */
  clock: string;
  steps: StepLine[];
  button: { to: 'home' | 'ahead'; label: string; strong: boolean };
  note: string;
}

/** Where the search for home stands: the first run's own lines for the node
 *  and the dial, and one for the room, which here opens the station. */
export function homeSteps(f: FirstRunFacts, rooms: TitleRooms): StepLine[] {
  const home = rooms.home || 'your home';
  const lines = firstRunSteps(f, home).filter((l) => l.key === 'node' || (l.key === 'dial' && !rooms.homeHere));
  if (f.arrived) lines.push({ key: 'room', mark: 'done', text: `${rooms.home || 'Your home'} is here.` });
  else if (rooms.homeHere && f.node === 'up') lines.push({ key: 'room', mark: 'busy', text: `Opening ${home}…` });
  else if (f.linked) lines.push({ key: 'room', mark: 'busy', text: `Asking it for ${home}…` });
  else lines.push({ key: 'room', mark: 'wait', text: `The station opens by itself when ${home} answers.` });
  return lines;
}

export function titleView(s: TitleState, rooms: TitleRooms, facts: FirstRunFacts): TitleView {
  if (s.mode !== 'homeward') {
    return {
      heading: `Next stop: ${rooms.ahead || 'the room you were last in'}`,
      clock: `${Math.ceil(s.left / 1000)} s`,
      steps: [],
      button: { to: 'home', label: '🏠  START AT HOME', strong: true },
      note: rooms.home,
    };
  }
  const late = s.waited >= ENTER_PATIENCE_MS;
  return {
    heading: rooms.home ? `Taking you home to ${rooms.home}` : 'Taking you home',
    clock: '',
    steps: homeSteps(facts, rooms),
    button: {
      to: 'ahead',
      label: rooms.ahead ? `START AT ${rooms.ahead.toUpperCase()} INSTEAD` : 'START WHERE YOU LEFT OFF INSTEAD',
      strong: late,
    },
    note: !late
      ? ''
      : facts.node !== 'up'
        ? "Your computer's node is not answering, and home can only be reached through it."
        : `${rooms.home || 'Your home'} has not answered yet. The computer that keeps it may be off. You can wait, or start elsewhere: START AT HOME is on this screen every time.`,
  };
}

/** The loading screen's buttons: the lit one and the quiet one. */
export const TITLE_BUTTON =
  'padding:12px 30px; font:700 15px/1 inherit; letter-spacing:1.5px; color:#1a1206; ' +
  'background:linear-gradient(180deg,#ffd879,#f0b429); border:2px solid #ffe9a8; ' +
  'border-radius:12px; cursor:pointer; box-shadow:0 4px 18px rgba(240,180,41,0.4);';
export const TITLE_BUTTON_QUIET =
  'padding:9px 22px; font:600 12px/1 inherit; letter-spacing:1px; color:#f0d090; ' +
  'background:rgba(20,14,6,0.55); border:1px solid rgba(240,180,41,0.4); ' +
  'border-radius:10px; cursor:pointer;';

export interface TitleStartDeps {
  /** `#welcome-content`. */
  host: HTMLElement;
  rooms: TitleRooms;
  /** Already on the way home as the page loads. */
  homeward: boolean;
  facts(): FirstRunFacts;
  /** START AT HOME was pressed. */
  goHome(): void;
  /** The other room was picked on the way home. */
  goAhead(): void;
  /** Nothing holds the screen any more: open the station. */
  open(): void;
}

export interface TitleStart {
  /** The screen stays up. */
  holds(): boolean;
  /** A click beside the button: the offer is not waited out. */
  skip(): void;
  /** The facts moved. */
  repaint(): void;
  /** Whether the screen opened, or is about to, onto the player's home. */
  home(): boolean;
  /** The screen is closing: its button and its clock stop. */
  dispose(): void;
}

export function mountTitleStart(deps: TitleStartDeps): TitleStart {
  let state = titleState(deps.homeward);
  let home = deps.homeward;
  let done = false;
  let last = performance.now();
  let painted = '';

  const wrap = document.createElement('div');
  wrap.id = 'title-start';
  wrap.style.cssText = 'display:flex; flex-direction:column; gap:12px; margin-top:24px; align-items:center;';
  const text = 'font-family:inherit; font-size:14px; line-height:1.45; color:#f0d090;';
  const heading = document.createElement('div');
  heading.style.cssText = text;
  const said = document.createElement('span');
  said.setAttribute('role', 'status');
  const clock = document.createElement('span');
  clock.setAttribute('aria-hidden', 'true');
  clock.style.cssText = 'display:inline-block; min-width:3em; color:#aa873f;';
  heading.append(said, clock);
  const steps = document.createElement('div');
  steps.setAttribute('role', 'status');
  steps.setAttribute('aria-live', 'polite');
  steps.style.cssText =
    'display:flex; flex-direction:column; gap:4px; width:380px; max-width:86vw; text-align:left; ' +
    'font-family:inherit; font-size:12px; line-height:1.45;';
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'title-start-btn';
  const note = document.createElement('div');
  note.setAttribute('role', 'status');
  note.style.cssText = `${text} font-size:12px; max-width:380px; color:rgba(212,168,75,0.85); text-align:center;`;
  wrap.append(heading, button, note, steps);
  deps.host.appendChild(wrap);

  const paint = (): void => {
    const v = titleView(state, deps.rooms, deps.facts());
    if (clock.textContent !== v.clock) clock.textContent = v.clock;
    // The rest only when it changed: a screen reader is told of changes and
    // not of every tick, and the button is not rebuilt under a finger.
    const now = JSON.stringify([v.heading, v.steps, v.button, v.note]);
    if (now === painted) return;
    painted = now;
    said.textContent = v.heading;
    steps.replaceChildren(
      ...v.steps.map((l) => {
        const row = document.createElement('div');
        row.dataset.step = l.key;
        row.style.color = STEP_COLOR[l.mark];
        row.textContent = `${stepGlyph(l.mark)}  ${l.text}`;
        return row;
      }),
    );
    steps.style.display = v.steps.length ? 'flex' : 'none';
    button.textContent = v.button.label;
    button.dataset.to = v.button.to;
    button.style.cssText = v.button.strong ? TITLE_BUTTON : TITLE_BUTTON_QUIET;
    note.textContent = v.note;
  };

  const look = (): void => {
    if (done) return;
    const now = performance.now();
    const held = button.matches(':hover') || button.matches(':focus-visible');
    const before = state.mode;
    state = titleTick(state, now - last, held, deps.facts().arrived);
    last = now;
    paint();
    if (before !== 'open' && state.mode === 'open') deps.open();
  };
  const timer = window.setInterval(look, 250);

  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (done) return;
    if (button.dataset.to === 'home') {
      home = true;
      state = titleState(true);
      deps.goHome();
      paint();
    } else {
      home = false;
      state = { ...state, mode: 'open' };
      deps.goAhead();
      deps.open();
    }
  });
  // The window's Tab is the phone's toggle: here it goes to the button.
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
    if (nextTabStop(1, document.activeElement === button ? 0 : -1, e.shiftKey) === 0) focusInView(button);
  };
  window.addEventListener('keydown', onKey, true);
  paint();

  return {
    holds: () => !done && state.mode !== 'open',
    skip: () => {
      if (state.mode === 'offer') state = { ...state, mode: 'open' };
    },
    repaint: look,
    home: () => home,
    dispose: () => {
      done = true;
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKey, true);
      button.disabled = true;
    },
  };
}
