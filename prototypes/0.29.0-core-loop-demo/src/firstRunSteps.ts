/**
 * 🛰️ First run: what the title screen says while a new install looks for the
 * welcome room (welcomeOnly.ts).
 *
 * The game starts looking the moment the page loads, behind the title. A new
 * player used to see none of it: NEW PLAYER revealed the station at once, and
 * the room they walked into was an empty copy until some computer answered.
 * The title now shows where the search stands, one line per step, under
 * the fox chooser that NEW PLAYER opens (foxChooser.ts), so the wait is
 * spent choosing a fox:
 *
 *  - the room answers: the BEGIN CLONING button lights and says the room is here;
 *    the player is never pulled in mid-choice;
 *  - it has not answered after {@link ENTER_PATIENCE_MS}: BEGIN CLONING lights and
 *    the title says the room is not here yet;
 *  - at any moment: BEGIN CLONING is there and reveals the station as it stands. The
 *    room fills in by itself when a computer answers (welcomeOnly.ts's seek).
 *
 * Pure: facts in, lines out. main.ts gathers the facts (its node's
 * fingerprint, the node's dial reports, the welcome room's arrival) and
 * paints the lines. Nothing here reads the network, a clock or the DOM.
 */

/** The SSF wallet switch as the node reports it (nodeFingerprint.ts
 *  `ChiaWalletState`), repeated here so this module imports nothing. */
export type WalletState = 'unbuilt' | 'off' | 'ready' | 'on';

/** What LIST ME allows of the Phone Book's listing and knocks (listMe.ts
 *  says the same in the Network settings). The beacon is not LIST ME's to
 *  allow: it has a switch of its own (the BEACON row), so `none` is no
 *  listing and no knock, never "nothing written". */
export type ListingReach = 'all' | 'knocks' | 'none';

/** The wallet line where the wallet is on: what the computer can then write
 *  is LIST ME's to say, so the line claims no more than the node reported. */
function walletOnLine(listing: ListingReach | undefined): StepLine {
  switch (listing) {
    case 'all':
      return { key: 'wallet', mark: 'done', text: 'The SSF wallet is on: your computer can knock and list itself.' };
    case 'knocks':
      return { key: 'wallet', mark: 'done', text: 'The SSF wallet is on: your computer can knock. Its listing is held off on this computer.' };
    case 'none':
      // No more than listMe.ts `listMeOffNote` says: a lit beacon is still
      // written with LIST ME off.
      return { key: 'wallet', mark: 'off', text: 'The SSF wallet is on, but LIST ME is off: your computer reads the Phone Book and writes no listing and no knock in it.' };
    default:
      return { key: 'wallet', mark: 'done', text: 'The SSF wallet is on.' };
  }
}

/** What the title knows of the search. */
export interface FirstRunFacts {
  /** The player's own node: not asked yet, answering, or asked and silent. */
  node: 'unknown' | 'up' | 'down';
  /** Chia is off on this computer (the fingerprint's `chia_lane.off`).
   *  `undefined`: the node has not said (an older node, or none yet). */
  chiaOff?: boolean;
  /** The SSF wallet switch, when the node sends one. */
  wallet?: WalletState;
  /** What LIST ME lets a wallet that is on write (the fingerprint's
   *  `chia_listing`): the listing and the knocks, the knocks alone
   *  (`SSF_CHIA_FINDABLE=0` holds the listing off), or neither (LIST ME is
   *  off, as it starts where the coins are real money). `undefined`: the
   *  node has not said. */
  listing?: ListingReach;
  /** Computers the node is dialing for the room now. */
  dialing: number;
  /** Computers whose dial has failed and is not running again. */
  failed: number;
  /** A computer answered: a link stands. */
  linked: boolean;
  /** The welcome room's own state is here (welcomeOnly.ts
   *  `welcomeStateHere`). */
  arrived: boolean;
}

/** How a step stands: finished, under way, waiting on something, or not
 *  available on this computer. */
export type StepMark = 'done' | 'busy' | 'wait' | 'off';

export type StepKey = 'node' | 'chia' | 'wallet' | 'dial' | 'room' | 'look';

export interface StepLine {
  key: StepKey;
  mark: StepMark;
  text: string;
}

/** Facts before anything is known: the page has just loaded. */
export function noFacts(): FirstRunFacts {
  return { node: 'unknown', dialing: 0, failed: 0, linked: false, arrived: false };
}

function computers(n: number): string {
  return n === 1 ? '1 computer' : `${n} computers`;
}

/**
 * The title's lines, in the order the search runs. A step the node says
 * nothing about (an older node sends no Chia or wallet state) has no line:
 * the title never guesses.
 */
export function firstRunSteps(f: FirstRunFacts, roomName: string): StepLine[] {
  const lines: StepLine[] = [];

  // 1. The player's own node: everything else goes through it.
  if (f.node === 'up') {
    lines.push({ key: 'node', mark: 'done', text: "Your computer's node is running." });
  } else if (f.node === 'down') {
    lines.push({
      key: 'node',
      mark: 'wait',
      text: "Your computer's node is not answering yet. The game keeps trying.",
    });
  } else {
    lines.push({ key: 'node', mark: 'busy', text: "Starting your computer's node…" });
  }

  // 2 and 3. The Phone Book and its wallet, only once the node has spoken.
  if (f.node === 'up') {
    if (f.chiaOff === true) {
      lines.push({
        key: 'chia',
        mark: 'off',
        text: 'The Phone Book (Chia) is off on this computer, so it reads no beacons.',
      });
    } else if (f.chiaOff === false) {
      lines.push({
        key: 'chia',
        mark: 'done',
        text: 'The Phone Book (Chia) is on: your computer can read the beacons other players lit.',
      });
      if (f.wallet === 'on') {
        lines.push(walletOnLine(f.listing));
      } else if (f.wallet === 'ready') {
        lines.push({
          key: 'wallet',
          mark: 'off',
          // `ready` is "can be turned on", with a saved wallet or with none
          // (the Bank offers TURN ON or CREATE, or says where one is made):
          // the line promises neither.
          text: 'The SSF wallet is not on: your computer can read the Phone Book but not write in it. The Bank app shows how to turn it on.',
        });
      } else if (f.wallet === 'off') {
        lines.push({
          key: 'wallet',
          mark: 'off',
          text: 'The SSF wallet is held off on this computer: it can read the Phone Book but not write in it.',
        });
      }
    }
  }

  // 4. The dial. Arrival and a link say more than any count does.
  if (f.arrived || f.linked) {
    lines.push({ key: 'dial', mark: 'done', text: 'A computer answered.' });
  } else if (f.node !== 'up') {
    lines.push({ key: 'dial', mark: 'wait', text: `Dialing ${roomName} waits for the node.` });
  } else if (f.dialing > 0) {
    lines.push({
      key: 'dial',
      mark: 'busy',
      text: `Dialing ${computers(f.dialing)} that ${f.dialing === 1 ? 'holds' : 'hold'} ${roomName}…`,
    });
  } else if (f.failed > 0) {
    lines.push({
      key: 'dial',
      mark: 'wait',
      text: `No answer from ${computers(f.failed)} yet. Your computer keeps trying.`,
    });
  } else {
    lines.push({ key: 'dial', mark: 'busy', text: `Looking for computers that hold ${roomName}…` });
  }

  // 5. The room itself.
  if (f.arrived) {
    lines.push({ key: 'room', mark: 'done', text: `${roomName} is here.` });
  } else if (f.linked) {
    // The computer that answered may be another install still waiting for the
    // room (welcomeOnly.ts): a link is not the room.
    lines.push({ key: 'room', mark: 'busy', text: `Asking it for ${roomName}…` });
  } else {
    lines.push({
      key: 'room',
      mark: 'wait',
      text: `${roomName} fills in by itself when a computer answers.`,
    });
  }

  return lines;
}

/** How long after NEW PLAYER the title waits for the room before it lights
 *  BEGIN CLONING and says the room is not here yet. BEGIN CLONING is there throughout. */
export const ENTER_PATIENCE_MS = 45_000;

/** Under BEGIN CLONING when the room is here, or there is no room to wait for. */
export const ENTER_READY_NOTE = 'Begin when your fox is ready.';

/**
 * What the title does about entering:
 *  - `here`: the room is here, BEGIN CLONING is the lit button;
 *  - `lit`: the patience is over, BEGIN CLONING is the lit button;
 *  - `quiet`: still inside the patience, BEGIN CLONING is there but quiet.
 * None enters by itself: the player may be choosing their fox.
 */
export type EnterMode = 'here' | 'lit' | 'quiet';

export function enterMode(arrived: boolean, waitedMs: number): EnterMode {
  if (arrived) return 'here';
  return waitedMs >= ENTER_PATIENCE_MS ? 'lit' : 'quiet';
}

/** The line under the BEGIN CLONING button. It speaks of the room, never of who
 *  answered: a computer may have answered that does not hold the room yet
 *  (another install still waiting for it), and the steps above say so. */
export function enterNote(mode: EnterMode, roomName: string): string {
  if (mode === 'here') return `${roomName} is here. ${ENTER_READY_NOTE}`;
  if (mode === 'lit') {
    return `${roomName} is not here yet. Begin now: it fills in by itself when a computer that holds it answers.`;
  }
  return `Finding ${roomName}. You can begin at any time; the room fills in by itself when a computer that holds it answers.`;
}

/** The title's background behind the lines (`index-inline.css`
 *  `#welcome`: opaque from the first paint), as red, green, blue. */
export const TITLE_BACKGROUND: readonly [number, number, number] = [2, 5, 16];

/** The colour of a line, by its mark. Opaque, and each at least 4.5 to 1
 *  against [`TITLE_BACKGROUND`] (the lines are 12 px text): a line that says
 *  why Chia or the wallet is not available must read as well as the others.
 *  `off` is the dimmest, and has its own glyph besides. */
export const STEP_COLOR: Readonly<Record<StepMark, string>> = {
  done: '#9fe0a0',
  busy: '#f0d090',
  wait: '#aa873f',
  off: '#957739',
};

/** The mark drawn before a line. */
export function stepGlyph(mark: StepMark): string {
  if (mark === 'done') return '✓';
  if (mark === 'busy') return '…';
  if (mark === 'off') return '–';
  return '○';
}

/** Dial reports the node sends for one computer (the `bridge` envelope's
 *  `status`). Anything else is ignored. */
export type DialReport = 'dialing' | 'connected' | 'failed';

/** The dial state the title keeps: who is being dialed, who failed, and
 *  whether anyone answered. Keyed by the node id the report names. */
export interface DialTally {
  dialing: Set<string>;
  failed: Set<string>;
  linked: boolean;
}

export function newDialTally(): DialTally {
  return { dialing: new Set(), failed: new Set(), linked: false };
}

/**
 * Note one dial report. A computer is in one place at a time: dialing again
 * takes it out of the failed ones, failing takes it out of the dialing ones,
 * and an answer takes it out of both. A report that names nobody is ignored.
 */
export function noteDial(t: DialTally, target: string | undefined, status: string | undefined): void {
  if (!target) return;
  if (status === 'dialing') {
    t.failed.delete(target);
    t.dialing.add(target);
  } else if (status === 'failed') {
    t.dialing.delete(target);
    t.failed.add(target);
  } else if (status === 'connected') {
    t.dialing.delete(target);
    t.failed.delete(target);
    t.linked = true;
  }
}

/**
 * How long after a dial report the same report for the same computer counts
 * as the node's second copy of it.
 *
 * The node tells every page of a room when a dial ends, on a stream it opens
 * to each: a page that came to the room while another page's dial was running
 * has no dial of its own to hear from. The page whose question began the dial
 * is told on its own stream as well, so it hears the end twice, a moment
 * apart. A dial cannot end the same way twice this fast: each takes seconds
 * at the least.
 */
export const REPORT_ECHO_MS = 2_000;

/** How many computers' last reports are remembered ({@link isReportEcho}). */
export const REPORT_LOG_MAX = 256;

/** The last report heard for each computer. */
export type ReportLog = Map<string, { what: string; at: number }>;

/**
 * Whether this report is the node's second copy of the one just heard: the
 * same computer, status and detail within {@link REPORT_ECHO_MS}. Notes the
 * report either way, so the next one is measured against it. A report that
 * names no computer or no status is never a copy, and is not noted.
 */
export function isReportEcho(
  log: ReportLog,
  target: string | undefined,
  status: string | undefined,
  detail: string | undefined,
  nowMs: number,
): boolean {
  if (!target || !status) return false;
  const what = `${status}\n${detail ?? ''}`;
  const last = log.get(target);
  // Re-set, so the most lately heard computers are the ones kept.
  log.delete(target);
  log.set(target, { what, at: nowMs });
  if (log.size > REPORT_LOG_MAX) {
    const oldest = log.keys().next().value;
    if (oldest !== undefined) log.delete(oldest);
  }
  if (!last || last.what !== what) return false;
  const since = nowMs - last.at;
  return since >= 0 && since < REPORT_ECHO_MS;
}
