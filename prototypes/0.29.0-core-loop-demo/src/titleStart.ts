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
 * A player with several computers was last on one of the others, as often as
 * not (lastRoomKeeper.ts). The screen waits for that to be looked up, and then
 * takes them there the same way, with home and this computer's own last room
 * offered instead. That room may be kept by the other computer alone, which is
 * off now: after ONWARD_MS the start goes where it was going before.
 *
 * The state and the words are pure and tested; `mountTitleStart` draws them.
 */
import { focusInView, nextTabStop } from './foxChooser';
import { ENTER_PATIENCE_MS, STEP_COLOR, firstRunSteps, stepGlyph, type FirstRunFacts, type StepLine } from './firstRunSteps';

/** How long the offer stands before the screen goes on by itself. */
export const OFFER_MS = 8_000;
/** How long the room of another computer has to answer. */
export const ONWARD_MS = 30_000;
/** …and when the screen says that it has not. */
const ONWARD_LATE_MS = 10_000;
/** The most one look at the clock counts for: a page still loading stalls for
 *  seconds, and they are not the player's to choose in. */
const MAX_TICK_MS = 500;

export interface TitleState {
  /** `offer`: the choice stands and the clock runs. `homeward`: on the way
   *  home, the screen waits for it. `onward`: the same for the room they were
   *  last in on another computer. `open`: nothing holds the screen. */
  mode: 'offer' | 'homeward' | 'onward' | 'open';
  /** What is left of the offer, ms. */
  left: number;
  /** How long the way has taken so far, ms. */
  waited: number;
  /** This computer's node answered at the last look. */
  up: boolean;
}

/** What the screen sees at one look. */
export interface TitleLook {
  /** The pointer or the keyboard is on a button: the screen does not close
   *  under it. */
  held?: boolean;
  /** The room they are on their way to is here. */
  arrived?: boolean;
  /** Where they were on their other computers is still being looked up. */
  looking?: boolean;
  /** This computer's node answers. */
  up?: boolean;
}

/** How the screen starts: `ahead` is home itself, or the player has none
 *  (nothing to choose); they are on their way home, or to where they were on
 *  another computer, already; or it is another room. `looking`: where they
 *  were on their other computers is still being looked up. */
export function titleState(ahead: 'home' | 'homeward' | 'onward' | 'elsewhere', looking = false): TitleState {
  if (ahead === 'home') return { mode: looking ? 'offer' : 'open', left: 0, waited: 0, up: false };
  return { mode: ahead === 'elsewhere' ? 'offer' : ahead, left: OFFER_MS, waited: 0, up: false };
}

/** `ms` later. */
export function titleTick(s: TitleState, ms: number, { held, arrived, looking, up = false }: TitleLook): TitleState {
  if (s.mode === 'open') return s;
  if (s.mode === 'offer') {
    const left = held ? s.left : Math.max(0, s.left - Math.min(ms, MAX_TICK_MS));
    return { ...s, up, left, mode: left > 0 || looking ? 'offer' : 'open' };
  }
  if (arrived && !looking) return { ...s, up, mode: 'open' };
  // Through a node that came up only now the room could not answer sooner.
  return { ...s, up, waited: up && !s.up ? Math.min(s.waited, ONWARD_LATE_MS) : s.waited + ms };
}

/** The rooms the screen speaks of, by name; '' for one that has none. */
export interface TitleRooms {
  /** The room the station opens onto by itself. */
  ahead: string;
  /** Null for a player who has none. */
  home: string | null;
  /** The room ahead is home. Never for a player who has none. */
  homeAhead: boolean;
  /** This computer's own node keeps the home: no other one is asked. */
  homeHere: boolean;
  /** 🧬 What the player carries does not come home with them that way (cloneTrip.ts
   *  staysThere); '' where it does. */
  stays?: string;
}

/** The room the player was last in on another computer. */
export interface OnwardRoom {
  name: string;
  /** It is their home. */
  isHome: boolean;
  /** It is the room ahead: the start was to go home first. */
  isAhead: boolean;
  /** This computer's own node keeps it. */
  here: boolean;
  /** The room this start goes to if that one stays silent. */
  instead: string;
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

/** What a room is called within a sentence, and at the start of one. */
function called(name: string, isHome: boolean): [string, string] {
  if (name) return [name, name];
  return isHome ? ['your home', 'Your home'] : ['the room you were last in', 'The room you were last in'];
}

/** Where the search for a room stands: the first run's own lines for the node
 *  and the dial, and one for the room, which here opens the station. No line
 *  for the dial where this computer's own copy opened first, or where it keeps
 *  the room itself (`here`). */
export function waySteps(f: FirstRunFacts, to: { name: string; isHome: boolean; here: boolean }): StepLine[] {
  const [room, Room] = called(to.name, to.isHome);
  const asks = !to.here && (f.linked || !f.arrived);
  const lines = firstRunSteps(f, room).filter((l) => l.key === 'node' || (l.key === 'dial' && asks));
  if (f.arrived) lines.push({ key: 'room', mark: 'done', text: `${Room} is here.` });
  else if (to.here && f.node === 'up') lines.push({ key: 'room', mark: 'busy', text: `Opening ${room}…` });
  else if (f.linked) lines.push({ key: 'room', mark: 'busy', text: `Asking it for ${room}…` });
  else lines.push({ key: 'room', mark: 'wait', text: `The station opens by itself when ${room} answers.` });
  return lines;
}

const LOOKING: StepLine = { key: 'look', mark: 'busy', text: 'Checking where you were on your other computers…' };

export function titleView(
  s: TitleState,
  rooms: TitleRooms,
  facts: FirstRunFacts,
  { looking = false, onward = null }: { looking?: boolean; onward?: OnwardRoom | null } = {},
): TitleView {
  if (s.mode === 'onward' && onward) return onwardView(s, rooms, facts, onward, looking);
  if (s.mode !== 'homeward') {
    const ahead = `Next stop: ${rooms.ahead || (rooms.homeAhead ? 'home' : 'the room you were last in')}`;
    const choice = rooms.home !== null && !rooms.homeAhead;
    const buttons: TitleButton[] = choice ? [{ to: 'home', label: '🏠  START AT HOME', strong: true }] : [];
    if (choice || s.mode === 'offer') buttons.push({ to: 'now', label: 'GO THERE NOW', strong: false });
    return {
      heading: rooms.homeAhead && rooms.ahead ? `${ahead}, your home` : ahead,
      clock: choice && s.left > 0 ? `${Math.ceil(s.left / 1000)} s` : '',
      steps: looking ? [LOOKING] : [],
      buttons,
      note: choice ? [rooms.home && `Your home is ${rooms.home}.`, rooms.stays].filter(Boolean).join(' ') : '',
    };
  }
  const late = s.waited >= ENTER_PATIENCE_MS;
  // Home can be the room ahead too (a player who was there last loads their
  // own backup): then there is no other room to offer, only the wait to end.
  const other = rooms.ahead ? `START AT ${rooms.ahead.toUpperCase()} INSTEAD` : 'START WHERE YOU LEFT OFF INSTEAD';
  return {
    heading: rooms.home ? `Taking you home to ${rooms.home}` : 'Taking you home',
    clock: '',
    steps: [...waySteps(facts, { name: rooms.home ?? '', isHome: true, here: rooms.homeHere }), ...(looking ? [LOOKING] : [])],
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

function onwardView(s: TitleState, rooms: TitleRooms, facts: FirstRunFacts, to: OnwardRoom, looking: boolean): TitleView {
  const [room, Room] = called(to.name, to.isHome);
  const late = s.waited >= ONWARD_LATE_MS;
  const buttons: TitleButton[] = [];
  if (rooms.home !== null && !to.isHome) buttons.push({ to: 'home', label: '🏠  START AT HOME', strong: late });
  // Where the room ahead is home, START AT HOME says it already.
  if (!to.isAhead && !rooms.homeAhead) {
    // By name only where that tells it from the room they are on the way to.
    const named = rooms.ahead !== '' && rooms.ahead !== to.name;
    const label = named ? `START AT ${rooms.ahead.toUpperCase()} INSTEAD` : 'START WHERE THIS COMPUTER WAS INSTEAD';
    buttons.push({ to: 'ahead', label, strong: late && buttons.length === 0 });
  }
  const way = `Taking you${to.isHome ? ' home' : ''}${to.name ? ` to ${to.name}` : ''}`;
  return {
    heading:
      to.name || to.isHome
        ? `${way}, where you were on your other computer`
        : `${way} to the room you were last in on your other computer`,
    clock: '',
    steps: [...waySteps(facts, to), ...(looking ? [LOOKING] : [])],
    buttons,
    note: [
      late && `${
        facts.node !== 'up'
          ? `Your computer's node is not answering, and ${room} can only be reached through it.`
          : `${Room} has not answered yet. The computer that keeps it may be off.`
      } If that stays so, you start at ${to.instead || 'the room this computer was in'}.`,
      buttons.some((b) => b.to === 'home') && rooms.stays && `At home: ${rooms.stays}`,
    ].filter(Boolean).join(' '),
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

/** Enter held down presses a button of the title once: by the time the key
 *  repeats, another button has the place and the focus of the one it pressed. */
export function pressOnce(e: Pick<KeyboardEvent, 'key' | 'repeat' | 'target' | 'preventDefault'>): void {
  if (e.key === 'Enter' && e.repeat && (e.target as Element | null)?.tagName === 'BUTTON') e.preventDefault();
}

export interface TitleStartDeps {
  /** `#welcome-content`. */
  host: HTMLElement;
  rooms: TitleRooms;
  /** Already on the way home as the page loads. */
  homeward: boolean;
  /** …or to where the player was on another computer. */
  onward: OnwardRoom | null;
  facts(): FirstRunFacts;
  /** Where the player was on their other computers is being looked up. */
  looking(): boolean;
  /** START AT HOME was pressed. */
  goHome(): void;
  /** The way was left, for the room ahead. */
  goAhead(): void;
  /** The room of the other computer did not answer: the start goes where it
   *  was going before. True where that is home, which the screen waits for. */
  giveUp(): boolean;
  /** Nothing holds the screen any more: open the station. */
  open(): void;
}

export interface TitleStart {
  /** The screen stays up. */
  holds(): boolean;
  /** A click beside the buttons: the offer is not waited out. */
  skip(): void;
  /** The player was last in this room, on another computer: the screen takes
   *  them there. False where it no longer can: it is closing, or they have
   *  chosen. */
  goOn(room: OnwardRoom): boolean;
  /** The screen is closing: its buttons and its clock stop. */
  dispose(): void;
}

export function mountTitleStart(deps: TitleStartDeps): TitleStart {
  const nothingToChoose = deps.rooms.homeAhead || deps.rooms.home === null;
  let onward = deps.onward;
  let state = titleState(
    onward ? 'onward' : deps.homeward ? 'homeward' : nothingToChoose ? 'home' : 'elsewhere',
    deps.looking(),
  );
  /** A button was pressed: nothing that is looked up changes that. */
  let chosen = false;
  const looking = (): boolean => !chosen && deps.looking();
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
    chosen = true;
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
    const v = titleView(state, deps.rooms, deps.facts(), { looking: looking(), onward });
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
    const { node, arrived } = deps.facts();
    let next = titleTick(state, now - last, { held, arrived, looking: looking(), up: node === 'up' });
    last = now;
    // …and says so for a moment before it opens onto the room ahead.
    if (next.mode === 'onward' && next.waited >= ONWARD_MS) next = titleState(deps.giveUp() ? 'homeward' : 'home', true);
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
      if (state.mode !== 'offer') return;
      if (looking()) state = { ...state, left: 0 };
      else letGo();
    },
    goOn: (room) => {
      if (done || chosen) return false;
      onward = room;
      state = titleState('onward');
      for (const el of [row, clock]) el.style.visibility = '';
      return true; // drawn at the next look, when the way there has begun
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
