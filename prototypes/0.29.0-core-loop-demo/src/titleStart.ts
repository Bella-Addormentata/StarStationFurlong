/**
 * 🏠 A returning player's loading screen: a button to start at home (#79).
 *
 * The screen opens the station by itself, onto the room the player was last
 * in (owner, 2026-07-19 and #79). It still does, and now it names that room.
 * Where the room is not their home it waits a few seconds and offers START AT
 * HOME (owner, 2026-12-22: "a button to the loading splash screen before
 * entering a room").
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
  /** `offer`: the choice stands and the clock runs. `homeward`: on the way
   *  home, the screen waits for it. `open`: nothing holds the screen. */
  mode: 'offer' | 'homeward' | 'open';
  /** What is left of the offer, ms. */
  left: number;
  /** How long the way home has taken so far, ms. */
  waited: number;
}

/** How the screen starts: `ahead` is home itself (nothing to choose), the
 *  player is on their way there already, or it is another room. */
export function titleState(ahead: 'home' | 'homeward' | 'elsewhere'): TitleState {
  const mode = ahead === 'home' ? 'open' : ahead === 'homeward' ? 'homeward' : 'offer';
  return { mode, left: OFFER_MS, waited: 0 };
}

/** `ms` later. `held`: the pointer or the keyboard is on a button, so the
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
  /** The room the station opens onto by itself. */
  ahead: string;
  home: string;
  /** The room ahead is home. */
  homeAhead: boolean;
  /** This computer's own node keeps the home: no other one is asked. */
  homeHere: boolean;
}

export interface TitleButton {
  /** `home`: start there. `now`: open onto the room ahead without the rest of
   *  the wait. `ahead`: leave the way home, for the room ahead. */
  to: 'home' | 'now' | 'ahead';
  label: string;
  strong: boolean;
}

export interface TitleView {
  heading: string;
  /** Beside the heading, for the eye only: a reader is not told each second. */
  clock: string;
  steps: StepLine[];
  buttons: TitleButton[];
  note: string;
}

/** Where the search for home stands: the first run's own lines for the node
 *  and the dial, and one for the room, which here opens the station. No line
 *  for the dial where this computer's own copy of home opened first. */
export function homeSteps(f: FirstRunFacts, rooms: TitleRooms): StepLine[] {
  const home = rooms.home || 'your home';
  const asks = !rooms.homeHere && (f.linked || !f.arrived);
  const lines = firstRunSteps(f, home).filter((l) => l.key === 'node' || (l.key === 'dial' && asks));
  if (f.arrived) lines.push({ key: 'room', mark: 'done', text: `${rooms.home || 'Your home'} is here.` });
  else if (rooms.homeHere && f.node === 'up') lines.push({ key: 'room', mark: 'busy', text: `Opening ${home}…` });
  else if (f.linked) lines.push({ key: 'room', mark: 'busy', text: `Asking it for ${home}…` });
  else lines.push({ key: 'room', mark: 'wait', text: `The station opens by itself when ${home} answers.` });
  return lines;
}

export function titleView(s: TitleState, rooms: TitleRooms, facts: FirstRunFacts): TitleView {
  if (s.mode !== 'homeward') {
    const ahead = `Next stop: ${rooms.ahead || (rooms.homeAhead ? 'home' : 'the room you were last in')}`;
    if (rooms.homeAhead) {
      return { heading: rooms.ahead ? `${ahead}, your home` : ahead, clock: '', steps: [], buttons: [], note: '' };
    }
    return {
      heading: ahead,
      clock: `${Math.ceil(s.left / 1000)} s`,
      steps: [],
      buttons: [
        { to: 'home', label: '🏠  START AT HOME', strong: true },
        { to: 'now', label: 'GO THERE NOW', strong: false },
      ],
      note: rooms.home ? `Your home is ${rooms.home}.` : '',
    };
  }
  const late = s.waited >= ENTER_PATIENCE_MS;
  // Home can be the room ahead too (a player who was there last loads their
  // own backup): then there is no other room to offer, only the wait to end.
  const other = rooms.ahead ? `START AT ${rooms.ahead.toUpperCase()} INSTEAD` : 'START WHERE YOU LEFT OFF INSTEAD';
  return {
    heading: rooms.home ? `Taking you home to ${rooms.home}` : 'Taking you home',
    clock: '',
    steps: homeSteps(facts, rooms),
    buttons: [{ to: 'ahead', label: rooms.homeAhead ? 'OPEN THE STATION NOW' : other, strong: late }],
    note: !late
      ? ''
      : facts.node !== 'up'
        ? "Your computer's node is not answering, and home can only be reached through it."
        : `${rooms.home || 'Your home'} has not answered yet. The computer that keeps it may be off. You can wait, or ${
            rooms.homeAhead ? 'open the station without it.' : 'start elsewhere: START AT HOME is on this screen every time.'
          }`,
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
  /** The way home was left, for the room ahead. */
  goAhead(): void;
  /** Nothing holds the screen any more: open the station. */
  open(): void;
}

export interface TitleStart {
  /** The screen stays up. */
  holds(): boolean;
  /** A click beside the buttons: the offer is not waited out. */
  skip(): void;
  /** The screen is closing: its buttons and its clock stop. */
  dispose(): void;
}

export function mountTitleStart(deps: TitleStartDeps): TitleStart {
  let state = titleState(deps.homeward ? 'homeward' : deps.rooms.homeAhead ? 'home' : 'elsewhere');
  let done = false;
  let last = performance.now();
  let painted = '';
  let buttons: HTMLButtonElement[] = [];

  const wrap = document.createElement('div');
  wrap.id = 'title-start';
  wrap.style.cssText = 'display:flex; flex-direction:column; gap:12px; margin-top:24px; align-items:center;';
  const text = 'font-family:inherit; font-size:14px; line-height:1.45; color:#f0d090;';
  const heading = document.createElement('div');
  heading.style.cssText = `${text} max-width:86vw; text-align:center;`;
  const said = document.createElement('span');
  said.setAttribute('role', 'status');
  const clock = document.createElement('span');
  clock.setAttribute('aria-hidden', 'true');
  clock.style.cssText = 'display:inline-block; margin-left:0.8em; color:#aa873f;';
  heading.append(said, clock);
  const steps = document.createElement('div');
  steps.setAttribute('role', 'status');
  steps.style.cssText =
    'display:flex; flex-direction:column; gap:4px; width:380px; max-width:86vw; text-align:left; ' +
    'font-family:inherit; font-size:12px; line-height:1.45;';
  const row = document.createElement('div');
  row.style.cssText = 'display:flex; flex-direction:column; gap:12px; align-items:center;';
  const note = document.createElement('div');
  note.setAttribute('role', 'status');
  note.style.cssText = `${text} font-size:12px; max-width:min(380px, 86vw); color:rgba(212,168,75,0.85); text-align:center;`;
  wrap.append(heading, row, note, steps);
  deps.host.appendChild(wrap);

  /** Nothing holds the screen any more. It keeps the words it had, without
   *  the buttons and the clock: the station can take a moment yet. */
  const letGo = (): void => {
    state = { ...state, mode: 'open' };
    for (const el of [row, clock]) el.style.visibility = 'hidden';
  };

  const pressed = (to: TitleButton['to']): void => {
    if (done || state.mode === 'open') return;
    if (to === 'home') {
      state = titleState('homeward');
      deps.goHome();
      paint();
      return;
    }
    if (to === 'ahead') deps.goAhead();
    letGo();
    deps.open();
  };

  function paint(): void {
    const v = titleView(state, deps.rooms, deps.facts());
    if (clock.textContent !== v.clock) clock.textContent = v.clock;
    // The rest only when it changed: a screen reader is told of changes and
    // not of every tick, and a button is not rebuilt under a finger.
    const now = JSON.stringify([v.heading, v.steps, v.buttons, v.note]);
    if (now === painted) return;
    painted = now;
    said.textContent = v.heading;
    clock.style.display = v.clock ? 'inline-block' : 'none';
    steps.replaceChildren(
      ...v.steps.map((l) => {
        const line = document.createElement('div');
        line.dataset.step = l.key;
        line.style.color = STEP_COLOR[l.mark];
        line.textContent = `${stepGlyph(l.mark)}  ${l.text}`;
        return line;
      }),
    );
    steps.style.display = v.steps.length ? 'flex' : 'none';
    note.textContent = v.note;
    note.style.display = v.note ? '' : 'none';
    // The same buttons keep their elements, and the focus with them.
    if (buttons.map((b) => b.dataset.to).join() !== v.buttons.map((b) => b.to).join()) {
      const focused = buttons.some((b) => b === document.activeElement);
      buttons = v.buttons.map((b) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.dataset.to = b.to;
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          pressed(b.to);
        });
        return el;
      });
      row.replaceChildren(...buttons);
      if (focused) buttons[0]?.focus();
    }
    buttons.forEach((el, i) => {
      el.textContent = v.buttons[i].label;
      el.style.cssText = `${v.buttons[i].strong ? TITLE_BUTTON : TITLE_BUTTON_QUIET} max-width:86vw;`;
    });
  }

  // A mouse that merely rested where a button came up holds nothing: the
  // screen still goes on by itself.
  let moved = false;
  const onMove = (e: PointerEvent): void => {
    if (e.movementX !== 0 || e.movementY !== 0) moved = true;
  };
  const look = (): void => {
    if (done || state.mode === 'open') return;
    const now = performance.now();
    const held = buttons.some((b) => (moved && b.matches(':hover')) || b.matches(':focus-visible'));
    const next = titleTick(state, now - last, held, deps.facts().arrived);
    last = now;
    if (next.mode !== 'open') state = next;
    paint(); // the way home ends on "… is here"
    if (next.mode !== 'open') return;
    letGo();
    deps.open();
  };
  const timer = window.setInterval(look, 250);
  // The window's Tab is the phone's toggle: here it goes round the buttons.
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Tab' || buttons.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    focusInView(buttons[nextTabStop(buttons.length, at, e.shiftKey)]);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointermove', onMove);
  paint();

  return {
    holds: () => !done && state.mode !== 'open',
    skip: () => {
      if (state.mode === 'offer') letGo();
    },
    dispose: () => {
      done = true;
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointermove', onMove);
      for (const b of buttons) b.disabled = true;
    },
  };
}
