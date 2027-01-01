/**
 * 📡 A live look at a station's gates, from the ship (the flight computer's
 * DOCKING app, helmCrtDocking.ts). What this game's station list says of a
 * gate is as old as its last visit, so the app opens a background session to
 * each room that holds one (roomSession.ts) and reads the gate itself: free
 * or taken, who may dock, and the station's answer to this ship's ask
 * (dockAsks.ts), which is written over the same session.
 *
 * `want` names the rooms to look at and hangs up on every other. An ask the
 * station has not answered yet keeps its room on the line for WAIT_MS after
 * the app closes, so the answer is told while the pilot walks about the ship
 * (`onAnswer`). A room that does not confirm a change is called afresh, so no
 * gate is read from a copy that holds what its room may not. Leaving the ship
 * hangs up on everything (`close`), and nobody is called again until the next
 * room is joined (`wake`): the app may still be up while the player is on
 * their way.
 */

import * as Y from 'yjs';
import { askIn, type DockAsk } from './dockAsks';
import { dockPortsIn } from './doorPolicy';
import type { RoomSession } from './roomSession';

/** A room that holds gates, and a pass this game holds for it. */
export interface GateRoom {
  roomId: string;
  address: string;
}

export type GateLinkState = 'opening' | 'live' | 'failed';

/** Most rooms looked at at once: a station's docks sit in one or two of its
 *  modules, and each room is a session of its own. */
export const MAX_GATE_ROOMS = 4;
/** How long an unanswered ask keeps its room on the line, the app closed. */
export const WAIT_MS = 30 * 60_000;
/** How long after a call that failed the next one goes out. */
export const RETRY_MS = 20_000;
/** How long the room's node may take to acknowledge a write. */
const ACK_MS = 6_000;
/** What a gate is read from: a change in any of these is news. */
const MAPS = ['doorPolicy', 'doorLayout', 'doors', 'doorGrants', 'dockAsks', 'roomInfo'] as const;

/** The rooms to look at, of a station with gates in more of them than can be:
 *  `first`, the one the player asked after, ahead of the others. */
export function roomsLookedAt(rooms: readonly GateRoom[], first = ''): GateRoom[] {
  return [...rooms.filter((r) => r.roomId === first), ...rooms.filter((r) => r.roomId !== first)].slice(0, MAX_GATE_ROOMS);
}

export interface GateLinkDeps {
  open: (address: string) => Promise<RoomSession | null>;
  /** The ship's room: whose asks are waited on. */
  ship: () => string;
  /** The station answered an ask of this ship's. */
  onAnswer?: (ask: DockAsk, roomId: string) => void;
  /** A room on the line as its node has it: when it answers, whenever it
   *  changes, and with a change of ours once the node has that. */
  onRead?: (roomId: string, doc: Y.Doc) => void;
  now?: () => number;
}

export interface GateLink {
  want(rooms: readonly GateRoom[]): void;
  state(roomId: string): GateLinkState | null;
  /** The room's live copy, or null while it is not on the line. */
  doc(roomId: string): Y.Doc | null;
  /** Change a room on the line. True once its node has the change. */
  write(roomId: string, change: (doc: Y.Doc) => boolean): Promise<boolean>;
  /** Change a room that need not be on the line: it is called for this alone,
   *  and hung up on after. An ask left there waits for its answer as any does. */
  visit(room: GateRoom, change: (doc: Y.Doc) => boolean): Promise<boolean>;
  /** Call the rooms that did not answer again, now. */
  retry(): void;
  subscribe(listener: () => void): () => void;
  /** Hang up on everything, and call nobody until `wake`. */
  close(): void;
  /** A room is joined: its ship may look at gates again. */
  wake(): void;
}

interface Line {
  room: GateRoom;
  state: GateLinkState;
  /** The call under way, or the last one: over once the room has answered or
   *  has not. */
  called: Promise<void>;
  session: RoomSession | null;
  unwatch: (() => void) | null;
  retry: ReturnType<typeof setTimeout> | null;
  hangUp: ReturnType<typeof setTimeout> | null;
  wanted: boolean;
  /** The gates here this ship asked for that have not answered yet. */
  waiting: Set<string>;
  /** Writes the room's node has not acknowledged yet, and visits under way. */
  writing: number;
  /** The session a write went unconfirmed on (lookAfresh). */
  doubted: RoomSession | null;
  /** There is news to tell (onRead) once no write is on its way any more. */
  untold: boolean;
  closed: boolean;
}

export function createGateLink(deps: GateLinkDeps): GateLink {
  const lines = new Map<string, Line>();
  const listeners = new Set<() => void>();
  const now = deps.now ?? (() => Date.now());
  /** Between two rooms: nobody is called. */
  let asleep = false;

  const notify = (): void => {
    for (const l of [...listeners]) {
      try { l(); } catch (e) { console.error('[gateLink] listener threw:', e); }
    }
  };

  const drop = (line: Line): void => {
    if (line.closed) return;
    line.closed = true;
    if (line.retry) clearTimeout(line.retry);
    if (line.hangUp) clearTimeout(line.hangUp);
    line.unwatch?.();
    if (line.writing === 0) line.session?.close();
    if (lines.get(line.room.roomId) === line) lines.delete(line.room.roomId);
  };

  /** Let go of a room nobody looks at, unless an ask there still waits, or a
   *  write to it (an ask taken back, say) is still on its way. */
  const settle = (line: Line): void => {
    if (line.wanted || line.closed || line.writing > 0) return;
    if (line.waiting.size === 0) {
      drop(line);
      return;
    }
    line.hangUp ??= setTimeout(() => drop(line), WAIT_MS);
  };

  /** This ship's asks as the room holds them now: the answers told once.
   *  Each is read at its own gate, so no crowd of other ships' hides it. */
  const readWaiting = (line: Line, doc: Y.Doc): void => {
    const ship = deps.ship();
    for (const doorId of new Set([...dockPortsIn(doc).map((p) => p.doorId), ...line.waiting])) {
      const ask = askIn(doc, doorId, ship, now());
      if (ask && ask.answer === undefined) {
        line.waiting.add(doorId);
        continue;
      }
      // Answered since; or taken back, or too old to count.
      if (!line.waiting.delete(doorId) || !ask) continue;
      try { deps.onAnswer?.(ask, line.room.roomId); } catch (e) { console.error('[gateLink] onAnswer threw:', e); }
    }
  };

  const tellRead = (line: Line): void => {
    line.untold = false;
    if (!line.session) return;
    try { deps.onRead?.(line.room.roomId, line.session.doc); } catch (e) { console.error('[gateLink] onRead threw:', e); }
  };

  const watch = (line: Line, doc: Y.Doc): (() => void) => {
    const heard = (_event: unknown, tr: Y.Transaction): void => {
      if (line.closed) return;
      readWaiting(line, doc);
      // The copy here has our own changes in it before the room does.
      if (line.writing > 0) line.untold ||= !tr.local;
      else if (!tr.local) tellRead(line);
      notify();
      settle(line);
    };
    const maps = MAPS.map((name) => doc.getMap(name));
    for (const m of maps) m.observe(heard);
    return () => { for (const m of maps) m.unobserve(heard); };
  };

  /** Hang up on the room's session, and stay on its line. */
  const letGo = (line: Line): void => {
    const session = line.session;
    line.unwatch?.();
    line.unwatch = null;
    line.session = null;
    session?.close();
  };

  /** No answer from the room, or its link went away: call it again later. */
  const noAnswer = (line: Line): void => {
    line.state = 'failed';
    line.retry = setTimeout(() => call(line), RETRY_MS);
  };

  const call = (line: Line): void => {
    if (line.retry) clearTimeout(line.retry);
    line.retry = null;
    line.state = 'opening';
    line.called = deps.open(line.room.address).catch(() => null).then((session) => {
      if (line.closed) {
        session?.close();
        return;
      }
      line.session = session;
      if (session) {
        line.state = 'live';
        line.unwatch = watch(line, session.doc);
        readWaiting(line, session.doc);
        tellRead(line);
        void session.lost.then(() => {
          if (line.closed || line.session !== session) return;
          letGo(line);
          noAnswer(line);
          notify();
        });
      } else {
        noAnswer(line);
      }
      notify();
      settle(line);
    });
  };

  const hangUpAll = (): void => {
    for (const line of [...lines.values()]) drop(line);
  };

  const start = (room: GateRoom, wanted: boolean): Line => {
    const line: Line = {
      room, state: 'opening', called: Promise.resolve(), session: null, unwatch: null, retry: null, hangUp: null,
      wanted, waiting: new Set(), writing: 0, doubted: null, untold: false, closed: false,
    };
    lines.set(room.roomId, line);
    call(line);
    return line;
  };

  /** Keep a line until `run` is through with it, whoever looks away meanwhile. */
  const holding = async (line: Line, run: () => Promise<boolean>): Promise<boolean> => {
    line.writing += 1;
    try {
      return await run();
    } finally {
      line.writing -= 1;
      if (line.untold && line.writing === 0 && line.session !== line.doubted) tellRead(line);
      if (!line.closed) {
        settle(line);
        if (line.writing === 0) lookAfresh(line);
      } else if (line.writing === 0) {
        // Hung up on meanwhile: its session waited for this alone.
        line.session?.close();
      }
    }
  };

  /** After a change the room did not confirm: the copy here holds it and the
   *  room may not, so the room is read again on a session of its own. */
  const lookAfresh = (line: Line): void => {
    const doubted = line.doubted;
    line.doubted = null;
    if (line.closed || !doubted || line.session !== doubted) return;
    letGo(line);
    call(line);
    notify();
  };

  const write = async (line: Line | undefined, change: (doc: Y.Doc) => boolean): Promise<boolean> => {
    const session = line?.session;
    if (!line || !session || session.closed) return false;
    const since = Y.encodeStateVector(session.doc);
    return holding(line, async () => {
      if (!change(session.doc)) return false;
      if (!await session.confirm(since, ACK_MS)) {
        line.doubted = session;
        return false;
      }
      line.untold = true;
      return true;
    });
  };

  return {
    want(rooms) {
      if (asleep) return;
      const next = new Map(roomsLookedAt(rooms.filter((r) => r.roomId && r.address)).map((r) => [r.roomId, r]));
      for (const line of [...lines.values()]) {
        line.wanted = next.has(line.room.roomId);
        // (The next call goes by the way there as it is known now.)
        line.room = next.get(line.room.roomId) ?? line.room;
        if (line.wanted && line.hangUp) {
          clearTimeout(line.hangUp);
          line.hangUp = null;
        }
        settle(line);
      }
      for (const [roomId, room] of next) if (!lines.has(roomId)) start(room, true);
    },
    state: (roomId) => lines.get(roomId)?.state ?? null,
    doc(roomId) {
      const session = lines.get(roomId)?.session;
      return session && !session.closed ? session.doc : null;
    },
    write: (roomId, change) => write(lines.get(roomId), change),
    async visit(room, change) {
      if (asleep || !room.roomId || !room.address) return false;
      const line = lines.get(room.roomId) ?? start(room, false);
      return holding(line, async () => {
        const callAgain = (): void => {
          line.room = room;
          call(line);
        };
        if (line.state === 'failed') callAgain();
        await line.called;
        // It was calling already, by another way there than this one.
        if (line.state === 'failed' && !line.closed && line.room.address !== room.address) {
          callAgain();
          await line.called;
        }
        return write(line, change);
      });
    },
    retry() {
      for (const line of lines.values()) if (line.state === 'failed') call(line);
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    close() {
      asleep = true;
      hangUpAll();
      notify();
    },
    wake() {
      hangUpAll();
      asleep = false;
    },
  };
}

// ── The one link of this game ────────────────────────────────────────────────

let installed: GateLink | null = null;

/** main.ts hands over the link it made (it knows how to call a room). Null
 *  takes it back: the DOCKING app then goes by the station list alone. */
export function installGateLink(link: GateLink | null): void {
  installed = link;
}

export function helmGateLink(): GateLink | null {
  return installed;
}
