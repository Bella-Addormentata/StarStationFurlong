/**
 * 💬 CHAT ROOMS on the computer desk's big screen (chat rooms plan, slice 3;
 * Dorkmo 2026-12-19: "how we can implement the peer to peer chat rooms on
 * the space computer").
 *
 * One column lists every conversation: THIS ROOM (the module's own chat),
 * the LOBBY every player is in, the rooms the player has joined, and their
 * friends for direct messages, each with an unread count. Under them, the
 * public rooms posted in this module, to join with one click. The rest of
 * the window is the conversation and the line to type on.
 *
 *  - NEW ROOM makes a private room (invite only) or a public one.
 *  - INVITE shows the room's ssf://chat link, to copy, or post as a card
 *    with JOIN in this module's chat or the lobby.
 *  - JOIN BY LINK takes a pasted invite.
 *  - In the lobby every message has ▲ and ▼; 20 more downs than ups fold
 *    it to one line a reader can still open (Dorkmo 2026-12-19).
 *  - A name opens that player's key, with BLOCK, which hides them in every
 *    room on this computer. BLOCKED under the list (and MUTED in a room
 *    the player moderates) lists them again, to undo.
 *  - Keys: ↑/↓ walk every button and field here (a one-line field is left
 *    with ↑/↓, a box of lines at its first or last line), ←/→ the buttons;
 *    Tab and Shift+Tab walk them like a form and are kept from the phone.
 *    An open panel keeps the keys inside it.
 *  - MY CARD posts the player's contact card, so others can add them and
 *    start a direct message. Only on purpose: a card holds their node's
 *    addresses, and a plain message carries only a name and a key.
 *  - CALL ROOM in a private room rings its members who are the player's
 *    contacts, up to 3 (4 foxes on a call); CALL on a direct message rings
 *    that friend. The call card (callCard.ts) carries the call from there.
 *
 * Everything the rooms do is in chatRooms.ts; this file only draws it.
 */

import { AMBER, crtClock, type CrtScreenSurface } from './crtDeskScreen';
import { drawPixelText, fitPixelText } from './pixelFont';
import {
  LIVE_MAX,
  LOBBY_ID,
  connectRoom,
  createRoom,
  decodeInvite,
  deleteMessage,
  encodeInvite,
  getModuleChat,
  getRoom,
  chatRoomId,
  inviteFor,
  isBlocked,
  isListedHere,
  isModerator,
  listBlocked,
  joinListing,
  joinFromInviteText,
  joinRoom,
  leaveRoom,
  listRooms,
  listRoomHere,
  markModuleChatRead,
  markRoomRead,
  maySetTopic,
  moduleListings,
  moduleUnreadCount,
  muteWriter,
  onChatRoomsChange,
  roomCallMembers,
  roomError,
  roomState,
  roomView,
  sendCard,
  sendText,
  setBlocked,
  setRoomMuted,
  setTopic,
  unlistRoomHere,
  unreadCount,
  voteOn,
  type JoinedRoom,
} from './chatRooms';
import { TEXT_MAX } from './chatLog';
import { GROUP_MAX } from './callCore';
import { getCalls } from './calls';
import {
  addContactFromCard,
  contactFingerprint,
  getContact,
  listFriends,
  myContactCard,
  subscribeContacts,
  verifyContactCard,
  type ContactCard,
} from './contacts';
import { getOpenSession, openDm, readMessages, sendMessage, type DmSession } from './directMessages';
import { hintsFor } from './peerStore';
import { getIdentityPub } from './keypair';
import { hasPlan, parseFlightPlan, planChatText, savePlan, type FlightPlan } from './flightPlan';
import type { RoomMemberHint } from './network/protocol';

// ── What is kept between visits ─────────────────────────────────────────────

/** 'module', 'room:<id>' or 'dm:<key>'. */
type ConvId = string;

const kept: { sel: ConvId; opened: Set<string> } = { sel: '', opened: new Set() };

type ConvKind = 'module' | 'lobby' | 'private' | 'public' | 'dm';

interface Conv {
  id: ConvId;
  kind: ConvKind;
  label: string;
  mark: string;
  unread: number;
  muted: boolean;
}

/** One message as this app draws it, whatever conversation it is from. */
interface Msg {
  key: string;
  writer: string;
  name: string;
  at: number;
  mine: boolean;
  kind: 'text' | 'card' | 'join';
  text: string;
  card: Record<string, unknown> | null;
  unsigned: boolean;
  hash: string;
  votes: { up: number; down: number; mine: number; folded: boolean } | null;
}

function roomOf(c: ConvId): JoinedRoom | undefined {
  return c.startsWith('room:') ? getRoom(c.slice(5)) : undefined;
}

function conversations(): Conv[] {
  const out: Conv[] = [];
  const mod = getModuleChat();
  if (mod?.roomId()) out.push({ id: 'module', kind: 'module', label: 'THIS ROOM', mark: '▸', unread: moduleUnreadCount(), muted: false });
  for (const r of listRooms()) {
    out.push({
      id: `room:${r.id}`,
      kind: r.lobby ? 'lobby' : r.public ? 'public' : 'private',
      label: r.name,
      mark: r.lobby || r.public ? '#' : '■',
      unread: unreadCount(r.id),
      muted: r.muted,
    });
  }
  for (const f of listFriends()) out.push({ id: `dm:${f.pub}`, kind: 'dm', label: f.name, mark: '@', unread: 0, muted: false });
  return out;
}

function pickDefault(): ConvId {
  return getModuleChat()?.roomId() ? 'module' : `room:${LOBBY_ID}`;
}

// ── Direct messages ─────────────────────────────────────────────────────────

const dmSessions = new Map<string, DmSession>();
/** Takes each cached session's observer off, when the session is dropped. */
const dmUnobserve = new Map<string, () => void>();
const dmErrors = new Map<string, string>();
const dmOpening = new Set<string>();
/** The mounted app's redraw: a session outlives a visit to CHAT ROOMS, so
 *  its observer calls whichever mount is up now, and none after unmount. */
let dmRedraw: (() => void) | null = null;

function dropDm(pub: string): void {
  dmUnobserve.get(pub)?.();
  dmUnobserve.delete(pub);
  dmSessions.delete(pub);
}

/** A friend's DM session, opening it if need be. A failed open stays failed
 *  (its reason and RETRY on screen) until the player presses RETRY. */
function dmSession(pub: string): DmSession | null {
  const have = dmSessions.get(pub);
  // The phone's DM window closes its transport when it shuts: open again.
  if (have && getOpenSession(pub) === have) return have;
  if (have) dropDm(pub);
  if (dmOpening.has(pub) || dmErrors.has(pub)) return null;
  dmOpening.add(pub);
  const hints = (getContact(pub)?.hints as RoomMemberHint | undefined) ?? hintsFor(pub) ?? null;
  openDm(pub, hints).then(
    (s) => {
      dmSessions.set(pub, s);
      const obs = () => dmRedraw?.();
      s.messages.observe(obs);
      dmUnobserve.set(pub, () => s.messages.unobserve(obs));
    },
    (e: unknown) => dmErrors.set(pub, String((e as Error)?.message ?? 'NO LINK').toUpperCase().slice(0, 80)),
  ).finally(() => {
    dmOpening.delete(pub);
    dmRedraw?.();
  });
  return null;
}

/** Names seen with keys in this session, for the BLOCKED and MUTED lists
 *  (a blocked player's lines are hidden, so their name is not on screen). */
const seenNames = new Map<string, string>();

function nameFor(pub: string): string {
  return getContact(pub)?.name ?? seenNames.get(pub) ?? 'SOMEONE';
}

// ── Messages per conversation ───────────────────────────────────────────────

function moduleMsgs(): Msg[] {
  const mod = getModuleChat();
  if (!mod) return [];
  return mod
    .lines()
    .filter((l) => !(l.key && isBlocked(l.key)))
    .map((l, i) => ({
      key: `m${i}:${l.at}:${l.key.slice(0, 8)}`,
      writer: l.key,
      name: l.name,
      at: l.at,
      mine: l.mine,
      kind: l.plan || l.invite ? ('card' as const) : ('text' as const),
      text: l.text,
      card: l.plan ? { type: 'plan', plan: l.plan } : l.invite ? { type: 'invite', link: l.invite } : null,
      unsigned: !l.signed,
      hash: '',
      votes: null,
    }));
}

function roomMsgs(id: string): Msg[] {
  const v = roomView(id);
  if (!v) return [];
  const r = getRoom(id);
  return v.lines.map((l) => ({
    key: l.hash,
    writer: l.writer,
    name: l.name,
    at: l.at,
    mine: l.mine,
    kind: l.kind,
    text: l.text,
    card: l.card,
    unsigned: false,
    hash: l.hash,
    votes: r?.lobby ? { up: l.up, down: l.down, mine: l.myVote, folded: l.folded } : null,
  }));
}

function dmMsgs(pub: string): Msg[] {
  const s = dmSession(pub);
  if (!s) return [];
  const me = getIdentityPub();
  return readMessages(s).map((m) => ({
    key: m.sig,
    writer: m.author,
    name: m.author === me ? 'you' : m.authorName,
    at: m.ts,
    mine: m.author === me,
    kind: 'text' as const,
    text: m.text,
    card: null,
    unsigned: false,
    hash: '',
    votes: null,
  }));
}

// ── Styles ──────────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-chat-styles';
const CHAT_CSS = `
.crtd-content.chat { padding: 0; overflow: hidden; }
.crtc { display: flex; height: 100%; font-size: 20px; }
.crtc button { font: inherit; color: ${AMBER.hot}; background: transparent; cursor: pointer; text-shadow: inherit; border: 2px solid ${AMBER.dim}; }
.crtc button:hover:not(:disabled), .crtc button:focus-visible { border-color: ${AMBER.hot}; outline: none; }
.crtc button:disabled { color: ${AMBER.dim}; border-color: ${AMBER.deep}; cursor: default; }
.crtc-list { width: clamp(220px, 30%, 320px); flex: none; display: flex; flex-direction: column; gap: 4px; padding: 10px;
  border-right: 2px solid ${AMBER.dim}; overflow-y: auto; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.crtc-head-l { color: ${AMBER.mid}; margin: 8px 0 2px; }
.crtc-head-l:first-child { margin-top: 0; }
.crtc .crtc-conv { display: flex; gap: 8px; align-items: baseline; text-align: left; padding: 3px 6px; border-color: transparent; }
.crtc .crtc-conv .lbl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crtc .crtc-conv .n { color: ${AMBER.black}; background: ${AMBER.hot}; padding: 0 4px; text-shadow: none; }
.crtc .crtc-conv.muted { color: ${AMBER.mid}; }
.crtc .crtc-conv.on { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; }
.crtc .crtc-conv.on .n { background: ${AMBER.black}; color: ${AMBER.hot}; }
.crtc-listing { display: flex; gap: 6px; align-items: center; padding: 2px 0 2px 6px; }
.crtc-listing .lbl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crtc-listing .sub { color: ${AMBER.mid}; }
.crtc .crtc-small { padding: 2px 8px; }
.crtc-tools { display: flex; flex-direction: column; gap: 6px; margin-top: auto; padding-top: 10px; }
.crtc-tools button { padding: 4px 8px; text-align: left; }
.crtc-main { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; }
.crtc-top { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 12px; border-bottom: 2px solid ${AMBER.dim}; }
.crtc-title { color: ${AMBER.white}; }
.crtc-sub { color: ${AMBER.mid}; flex-basis: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crtc-top .gap { flex: 1; }
.crtc-top button { padding: 2px 8px; }
.crtc-msgs { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; display: flex; flex-direction: column; gap: 6px;
  scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; user-select: text; }
.crtc-msg { display: flex; gap: 10px; align-items: baseline; line-height: 1.3; }
.crtc-msg .t { color: ${AMBER.dim}; flex: none; }
.crtc-msg .body { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.crtc .crtc-msg .who { border: 0; padding: 0; color: ${AMBER.white}; }
.crtc .crtc-msg .who:hover, .crtc .crtc-msg .who:focus-visible { text-decoration: underline; }
.crtc-msg.mine .who { color: ${AMBER.hot}; }
.crtc-msg .unsigned { color: ${AMBER.mid}; }
.crtc-msg.join { color: ${AMBER.mid}; }
.crtc-msg .acts { flex: none; display: flex; gap: 4px; }
.crtc .crtc-msg .acts button { padding: 0 5px; border-color: ${AMBER.deep}; }
.crtc .crtc-msg .acts button.on { background: ${AMBER.hot}; color: ${AMBER.black}; border-color: ${AMBER.hot}; text-shadow: none; }
.crtc .crtc-fold { border: 0; padding: 0; color: ${AMBER.mid}; text-align: left; }
.crtc-card { margin-top: 4px; padding: 6px 8px; border: 2px solid ${AMBER.mid}; display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.crtc-card .h { color: ${AMBER.mid}; }
.crtc-card .n { color: ${AMBER.white}; }
.crtc-card button { padding: 2px 8px; }
.crtc-empty { color: ${AMBER.mid}; line-height: 1.4; max-width: 34em; }
.crtc-state { flex: none; padding: 4px 12px; color: ${AMBER.mid}; border-top: 2px solid ${AMBER.deep}; display: flex; gap: 10px; align-items: center; }
.crtc-state[hidden] { display: none; }
.crtc-state button { padding: 0 8px; }
.crtc-form { flex: none; display: flex; gap: 8px; padding: 8px 12px; border-top: 2px solid ${AMBER.dim}; }
.crtc input, .crtc textarea { font: inherit; color: ${AMBER.white}; background: rgba(0,0,0,0.35); border: 2px solid ${AMBER.dim};
  padding: 4px 8px; text-shadow: inherit; caret-color: ${AMBER.hot}; outline: none; min-width: 0; }
.crtc input:focus, .crtc textarea:focus { border-color: ${AMBER.hot}; }
.crtc input::placeholder, .crtc textarea::placeholder { color: ${AMBER.dim}; }
.crtc-form input { flex: 1; }
.crtc-form button { padding: 2px 12px; }
.crtc-panel { position: absolute; inset: 0; z-index: 2; display: flex; align-items: flex-start; justify-content: center; padding: 40px 20px;
  background: rgba(18,8,1,0.88); }
.crtc-panel[hidden] { display: none; }
.crtc-box { width: min(100%, 640px); border: 2px solid ${AMBER.hot}; background: ${AMBER.black}; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
.crtc-box .h { color: ${AMBER.white}; }
.crtc-box .p { line-height: 1.3; }
.crtc-box .p.dim { color: ${AMBER.mid}; }
.crtc-box .row { display: flex; flex-wrap: wrap; gap: 8px; }
.crtc-box .row button { padding: 4px 10px; }
.crtc-box .row button.on { background: ${AMBER.hot}; color: ${AMBER.black}; border-color: ${AMBER.hot}; text-shadow: none; }
.crtc-box input, .crtc-box textarea { width: 100%; }
.crtc-box textarea { height: 4.6em; resize: none; }
.crtc-box .err { color: ${AMBER.white}; }
.crtc-box .err:empty { display: none; }
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CHAT_CSS;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(cls: string, text: string, title: string, onClick: () => void, fk?: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (title) b.title = title;
  if (fk) b.dataset.fk = fk;
  b.addEventListener('click', onClick);
  return b;
}

function clock(at: number): string {
  return at > 0 ? crtClock(new Date(at)) : '--:--';
}

function convTitle(c: Conv | undefined): string {
  if (!c) return 'CHAT ROOMS';
  return `${c.mark} ${c.label}`;
}

// ── The app ─────────────────────────────────────────────────────────────────

export interface CrtChatApp {
  unmount(): void;
  /** Esc: close an open panel. True when it did. */
  escape(): boolean;
}

/** Put CHAT ROOMS up in `host` (the terminal's window). */
export function mountCrtChat(host: HTMLElement): CrtChatApp {
  ensureStyles();
  host.classList.add('chat');
  const root = el('div', 'crtc');
  const list = el('nav', 'crtc-list');
  list.setAttribute('aria-label', 'Conversations');
  const main = el('div', 'crtc-main');
  const top = el('div', 'crtc-top');
  const msgs = el('div', 'crtc-msgs');
  msgs.setAttribute('role', 'log');
  const state = el('div', 'crtc-state');
  const form = el('form', 'crtc-form');
  const input = el('input');
  input.type = 'text';
  input.maxLength = TEXT_MAX;
  input.autocomplete = 'off';
  input.spellcheck = false;
  const send = el('button', '', 'SEND');
  send.type = 'submit';
  form.append(input, send);
  const panel = el('div', 'crtc-panel');
  panel.hidden = true;
  main.append(top, msgs, state, form, panel);
  root.append(list, main);
  host.append(root);

  if (!kept.sel) kept.sel = pickDefault();
  let alive = true;
  let raf = 0;
  let lastMsgsSig = '';
  let note = '';

  const redraw = () => {
    if (!alive || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (alive) render();
    });
  };

  /** Keep keyboard focus on the same control across a redraw. */
  const keepFocus = (draw: () => void) => {
    const fk = (document.activeElement as HTMLElement | null)?.dataset?.fk;
    draw();
    if (fk) root.querySelector<HTMLElement>(`[data-fk="${CSS.escape(fk)}"]`)?.focus({ preventScroll: true });
  };

  const select = (id: ConvId) => {
    kept.sel = id;
    note = '';
    lastMsgsSig = '';
    closePanel();
    const r = roomOf(id);
    if (r) void connectRoom(r.id);
    render();
    // Straight to the line to type on, when it takes text now.
    if (!input.disabled) input.focus({ preventScroll: true });
  };

  // ── The column ──
  const renderList = (convs: Conv[]) => {
    keepFocus(() => {
      list.replaceChildren();
      const head = (t: string) => list.append(el('div', 'crtc-head-l', t));
      const item = (c: Conv) => {
        const b = button(`crtc-conv${c.id === kept.sel ? ' on' : ''}${c.muted ? ' muted' : ''}`, '', '', () => select(c.id), `conv:${c.id}`);
        b.append(el('span', '', c.mark), el('span', 'lbl', c.label));
        if (c.muted) b.append(el('span', '', '(MUTED)'));
        else if (c.unread > 0 && c.id !== kept.sel) b.append(el('span', 'n', String(Math.min(c.unread, 99))));
        b.title = c.kind === 'module' ? "This module's own chat" : c.kind === 'dm' ? 'Direct message' : `${c.kind === 'lobby' ? 'Everyone' : c.kind === 'public' ? 'Public room' : 'Private room'}`;
        list.append(b);
      };
      head('CONVERSATIONS');
      convs.filter((c) => c.kind !== 'dm').forEach(item);
      const dms = convs.filter((c) => c.kind === 'dm');
      if (dms.length) {
        head('FRIENDS');
        dms.forEach(item);
      }
      const listings = moduleListings().filter((l) => !getRoom(l.id));
      if (listings.length) {
        head('POSTED IN THIS MODULE');
        for (const l of listings.slice(0, 8)) {
          const row = el('div', 'crtc-listing');
          const lbl = el('span', 'lbl', `# ${l.name}`);
          if (l.topic) lbl.append(el('span', 'sub', ` · ${l.topic}`));
          row.append(
            lbl,
            button('crtc-small', 'JOIN', `Join ${l.name}`, () => {
              const res = joinListing(l);
              if (res.ok) select(`room:${res.room.id}`);
            }, `listing:${l.id}`),
          );
          list.append(row);
        }
      }
      const tools = el('div', 'crtc-tools');
      tools.append(
        button('', '+ NEW ROOM', 'Make a chat room', () => openNewRoom(), 'tool:new'),
        button('', '▸ JOIN BY LINK', 'Paste an invite link', () => openJoin(), 'tool:join'),
      );
      const blocked = listBlocked().length;
      if (blocked > 0) tools.append(button('', `▸ BLOCKED (${blocked})`, 'Players you blocked, to unblock', () => openBlocked(), 'tool:blocked'));
      list.append(tools);
    });
  };

  // ── Calls (VIDEO CHAT's, rung from here) ──
  /** Ring, and say on the head line how it went: the call card (or VIDEO
   *  CHAT) carries the call itself. */
  const startCall = (pubs: string[], opts: { room?: string; hints?: Map<string, RoomMemberHint[]> }) => {
    const calls = getCalls();
    const why = calls ? calls.ring(pubs, opts) : 'CALLS ARE NOT READY YET';
    note = why || 'RINGING. THE CALL CARD SHOWS WHO ANSWERS.';
    render();
  };

  /** CALL ROOM: a group call with the room's members who are contacts (only
   *  contacts ring each other), the ones who joined last first. */
  const callRoom = (r: JoinedRoom) => {
    const members = roomCallMembers(r.id).filter((m) => !!getContact(m.pub));
    if (!members.length) {
      note = roomView(r.id) ? 'NOBODY HERE TO CALL: ONLY YOUR CONTACTS CAN BE RUNG, AND ONLY ONCE THEY HAVE JOINED.' : 'WAIT FOR THE ROOM TO CONNECT, THEN CALL.';
      render();
      return;
    }
    const picked = members.slice(0, GROUP_MAX - 1);
    startCall(
      picked.map((m) => m.pub),
      { room: r.id, hints: new Map(picked.map((m) => [m.pub, [m.hint]])) },
    );
  };

  // ── The conversation's head ──
  const renderTop = (c: Conv | undefined) => {
    keepFocus(() => {
      top.replaceChildren();
      top.append(el('span', 'crtc-title', convTitle(c)), el('span', 'gap'));
      const r = c ? roomOf(c.id) : undefined;
      let sub = '';
      if (!c) sub = 'PICK A CONVERSATION.';
      else if (c.kind === 'module') sub = "THE MODULE'S OWN CHAT. EVERYONE IN THIS ROOM SEES IT.";
      else if (c.kind === 'dm') {
        sub = 'DIRECT MESSAGE. SIGNED, NOT SEALED.';
        const pub = c.id.slice(3);
        top.append(button('', 'CALL', 'Call them as your fox', () => startCall([pub], {}), 'top:call'));
      } else if (r) {
        const topic = roomView(r.id)?.topic ?? '';
        if (r.lobby) sub = 'EVERY PLAYER IS HERE. 20 MORE ▼ THAN ▲ FOLDS A MESSAGE.';
        else sub = `${r.public ? 'PUBLIC' : 'PRIVATE · INVITE ONLY'}${topic ? ` · ${topic}` : ''}`;
        if (!r.lobby) top.append(button('', 'INVITE', 'Show the invite link', () => openInvite(r), 'top:invite'));
        if (!r.public && !r.lobby) top.append(button('', 'CALL ROOM', `Call the members who are your contacts, ${GROUP_MAX} on a call at most`, () => callRoom(r), 'top:call'));
        if (r.public && !r.lobby && r.creator === getIdentityPub()) {
          top.append(
            isListedHere(r.id)
              ? button('', 'UNPOST', 'Take it off this module\'s list', () => { unlistRoomHere(r.id); render(); }, 'top:unlist')
              : button('', 'POST HERE', 'List it in this module, for anyone here to join', () => {
                  const res = listRoomHere(r.id, roomView(r.id)?.topic ?? '');
                  note = res.ok ? 'POSTED IN THIS MODULE.' : res.error;
                  render();
                }, 'top:list'),
          );
        }
        if (maySetTopic(r.id)) top.append(button('', 'TOPIC', 'Set the topic', () => openTopic(r), 'top:topic'));
        const mutedHere = isModerator(r.id) ? (roomView(r.id)?.muted.size ?? 0) : 0;
        if (mutedHere > 0) top.append(button('', `MUTED (${mutedHere})`, 'Writers you muted for everyone, to unmute', () => openMuted(r), 'top:muted'));
        top.append(button('', 'MY CARD', 'Post your contact card so others can add you', () => openMyCard(r), 'top:card'));
        if (r.lobby) top.append(button('', r.muted ? 'UNMUTE' : 'MUTE', r.muted ? 'Count the lobby again' : 'Stop counting the lobby', () => setRoomMuted(r.id, !r.muted), 'top:mute'));
        else top.append(button('', 'LEAVE', 'Leave this room', () => openLeave(r), 'top:leave'));
      }
      top.append(el('span', 'crtc-sub', note || sub));
    });
  };

  // ── Messages ──
  const cardEl = (card: Record<string, unknown>): HTMLElement => {
    const box = el('div', 'crtc-card');
    if (card.type === 'invite' && typeof card.link === 'string') {
      const inv = decodeInvite(card.link);
      if (!inv) return el('span', 'unsigned', '(AN INVITE THAT CANNOT BE READ)');
      const id = chatRoomId(inv.key, inv.creator, inv.public);
      const have = !!getRoom(id);
      box.append(el('span', 'h', inv.public ? 'PUBLIC CHAT ROOM' : 'PRIVATE CHAT ROOM'), el('span', 'n', inv.name));
      const b = button('', have ? '✓ JOINED · OPEN' : '▸ JOIN', 'Add this room to your list', () => {
        const res = joinRoom(inv);
        if (res.ok) select(`room:${res.room.id}`);
      }, `card:join:${id}`);
      box.append(b);
      return box;
    }
    if (card.type === 'contact') {
      const c = card.card as ContactCard;
      if (!verifyContactCard(c)) return el('span', 'unsigned', '(A CONTACT CARD THAT DOES NOT CHECK OUT)');
      const known = !!getContact(c.pub);
      box.append(el('span', 'h', 'CONTACT CARD'), el('span', 'n', `${c.name} · KEY ${contactFingerprint(c.pub)}`));
      if (c.pub !== getIdentityPub()) {
        box.append(
          button('', known ? '✓ IN CONTACTS' : '+ ADD CONTACT', 'Add to your SpacePhone contacts', () => {
            const res = addContactFromCard(JSON.stringify(c));
            note = res.ok ? `${res.name.toUpperCase()} IS IN YOUR CONTACTS. FRIEND THEM ON THE PHONE TO MESSAGE.` : res.error.toUpperCase();
            render();
          }, `card:contact:${c.pub}`),
        );
      }
      return box;
    }
    if (card.type === 'plan') {
      const p = parseFlightPlan(card.plan) as FlightPlan | null;
      if (!p) return el('span', 'unsigned', '(A FLIGHT PLAN THAT CANNOT BE READ)');
      box.append(el('span', 'h', 'FLIGHT PLAN'), el('span', 'n', planChatText(p).replace(/^🧭 FLIGHT PLAN: /, '')));
      const saved = hasPlan(p.id);
      const b = button('', saved ? '✓ ON YOUR PHONE' : 'SAVE TO PHONE', 'Keep this plan on your SpacePhone', () => {
        savePlan(p);
        render();
      }, `card:plan:${p.id}`);
      b.disabled = saved;
      box.append(b);
      return box;
    }
    return el('span', 'unsigned', '(A CARD THIS GAME DOES NOT KNOW)');
  };

  const msgEl = (m: Msg, c: Conv): HTMLElement => {
    if (m.writer && m.name && !m.unsigned) seenNames.set(m.writer, m.name);
    const row = el('div', `crtc-msg${m.mine ? ' mine' : ''}${m.kind === 'join' ? ' join' : ''}`);
    row.append(el('span', 't', clock(m.at)));
    const body = el('div', 'body');
    if (m.kind === 'join') {
      body.textContent = `— ${m.name} JOINED —`;
      row.append(body);
      return row;
    }
    const who = m.writer && !m.mine && c.kind !== 'dm'
      ? button('who', m.name, 'This player', () => openPlayer(m.writer, m.name), `who:${m.key}`)
      : el('span', 'who', m.name);
    body.append(who);
    if (m.unsigned) body.append(el('span', 'unsigned', ' (UNSIGNED)'));
    body.append(document.createTextNode(': '));
    if (m.votes?.folded && !kept.opened.has(m.key)) {
      body.append(button('crtc-fold', `▸ FOLDED BY VOTES (▲${m.votes.up} ▼${m.votes.down}). CLICK TO READ.`, 'Read it anyway', () => {
        kept.opened.add(m.key);
        lastMsgsSig = '';
        render();
      }, `fold:${m.key}`));
    } else if (m.kind === 'card' && m.card) {
      if (m.text && c.kind !== 'module') body.append(document.createTextNode(m.text));
      body.append(cardEl(m.card));
    } else body.append(document.createTextNode(m.text));
    row.append(body);
    const acts = el('span', 'acts');
    const r = roomOf(c.id);
    if (m.votes && r && !m.mine) {
      const v = m.votes;
      const up = button(v.mine > 0 ? 'on' : '', `▲${v.up}`, 'Upvote', () => vote(r.id, m.hash, v.mine > 0 ? 0 : 1), `up:${m.key}`);
      const down = button(v.mine < 0 ? 'on' : '', `▼${v.down}`, 'Downvote: 20 more downs than ups folds it', () => vote(r.id, m.hash, v.mine < 0 ? 0 : -1), `down:${m.key}`);
      acts.append(up, down);
    } else if (m.votes) {
      acts.append(el('span', 't', `▲${m.votes.up} ▼${m.votes.down}`));
    }
    if (r && m.hash && (m.mine || isModerator(r.id))) {
      acts.append(button('', '×', m.mine ? 'Delete your message' : 'Remove this message for everyone', () => {
        const res = deleteMessage(r.id, m.hash);
        if (!res.ok) note = res.error;
        render();
      }, `del:${m.key}`));
    }
    if (acts.childNodes.length) row.append(acts);
    return row;
  };

  const vote = (id: string, hash: string, v: 1 | -1 | 0) => {
    const res = voteOn(id, hash, v);
    if (!res.ok) note = res.error;
    render();
  };

  const currentMsgs = (c: Conv | undefined): Msg[] => {
    if (!c) return [];
    if (c.kind === 'module') return moduleMsgs();
    if (c.kind === 'dm') return dmMsgs(c.id.slice(3));
    const r = roomOf(c.id);
    return r ? roomMsgs(r.id) : [];
  };

  const emptyText = (c: Conv | undefined): string => {
    if (!c) return '';
    if (c.kind === 'module') return 'NOTHING SAID IN THIS ROOM YET. WHAT YOU SAY HERE ALSO SHOWS ON EVERYONE\'S PHONE.';
    if (c.kind === 'dm') return 'NO MESSAGES YET. SAY HELLO.';
    const r = roomOf(c.id);
    if (r?.lobby) return 'THE LOBBY IS QUIET. EVERY PLAYER IS IN IT: SAY HELLO, POST YOUR CARD, OR AN INVITE TO A ROOM.';
    return 'NOTHING NEW SINCE YOU JOINED. INVITE SOMEONE WITH INVITE.';
  };

  const renderMsgs = (c: Conv | undefined, list2: Msg[]) => {
    const sig = `${kept.sel}|${list2.map((m) => `${m.key}:${m.votes ? `${m.votes.up}.${m.votes.down}.${m.votes.mine}.${m.votes.folded}` : ''}:${kept.opened.has(m.key)}`).join(',')}`;
    if (sig === lastMsgsSig) return;
    lastMsgsSig = sig;
    const atBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 40;
    keepFocus(() => {
      msgs.replaceChildren();
      if (!list2.length) msgs.append(el('div', 'crtc-empty', emptyText(c)));
      for (const m of list2) if (c) msgs.append(msgEl(m, c));
    });
    if (atBottom || !msgs.dataset.seen) {
      msgs.scrollTop = msgs.scrollHeight;
      msgs.dataset.seen = '1';
    }
  };

  // ── Connection state and the line to type on ──
  const renderState = (c: Conv | undefined) => {
    state.replaceChildren();
    let text = '';
    let retry: (() => void) | null = null;
    const r = c ? roomOf(c.id) : undefined;
    if (r) {
      const s = roomState(r.id);
      // The room on screen connects even when muted: muting only keeps
      // it quiet in the background.
      if (s === 'idle') void connectRoom(r.id);
      if (s === 'connecting' || s === 'idle') text = 'CONNECTING…';
      else if (s === 'offline') {
        text = `NO LINK: ${roomError(r.id) || 'THE ROOM COULD NOT BE REACHED'}.`;
        retry = () => void connectRoom(r.id);
      }
    } else if (c?.kind === 'dm') {
      const pub = c.id.slice(3);
      const err = dmErrors.get(pub);
      if (err) {
        text = `NO LINK: ${err}. THEY MAY BE OFFLINE.`;
        retry = () => {
          dmErrors.delete(pub);
          render();
        };
      } else if (!dmSessions.has(pub)) text = 'CONNECTING…';
    } else if (c?.kind === 'module' && !getModuleChat()?.roomId()) text = 'NOT IN A ROOM.';
    state.hidden = !text;
    if (text) {
      state.append(el('span', '', text));
      if (retry) state.append(button('', 'RETRY', 'Try again', retry, 'state:retry'));
    }
    const can = canSend(c);
    input.disabled = !can;
    send.disabled = !can;
    input.placeholder = !c ? '' : can ? `SAY SOMETHING IN ${convTitle(c)}` : '';
  };

  const canSend = (c: Conv | undefined): boolean => {
    if (!c) return false;
    if (c.kind === 'module') return !!getModuleChat()?.roomId();
    if (c.kind === 'dm') return dmSessions.has(c.id.slice(3));
    const r = roomOf(c.id);
    return !!r && roomState(r.id) === 'live';
  };

  function render(): void {
    if (!alive) return;
    const convs = conversations();
    if (!convs.some((c) => c.id === kept.sel)) kept.sel = pickDefault();
    const c = convs.find((x) => x.id === kept.sel);
    const list2 = currentMsgs(c);
    // What is on screen is read.
    const newest = list2.reduce((m, x) => Math.max(m, x.at), 0);
    if (c && newest > 0 && document.visibilityState !== 'hidden') {
      if (c.kind === 'module') {
        const id = getModuleChat()?.roomId();
        if (id) markModuleChatRead(id, newest);
      } else {
        const r = roomOf(c.id);
        if (r && newest > r.lastRead) markRoomRead(r.id, newest);
      }
    }
    renderList(conversations());
    renderTop(c);
    renderMsgs(c, list2);
    renderState(c);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value;
    if (!text.trim()) return;
    const convs = conversations();
    const c = convs.find((x) => x.id === kept.sel);
    if (!c) return;
    let error = '';
    if (c.kind === 'module') {
      if (!getModuleChat()?.send(text.trim())) error = 'NOT IN A ROOM.';
    } else if (c.kind === 'dm') {
      const s = dmSessions.get(c.id.slice(3));
      if (s) sendMessage(s, text);
      else error = 'NOT CONNECTED YET.';
    } else {
      const r = roomOf(c.id);
      const res = r ? sendText(r.id, text) : { ok: false as const, error: 'NO SUCH ROOM.' };
      if (!res.ok) error = res.error;
    }
    note = error;
    if (!error) input.value = '';
    lastMsgsSig = '';
    render();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      input.blur();
    }
  });
  // Esc in a panel's own field closes the panel (the terminal leaves keys
  // typed in a field alone).
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePanel();
      input.focus({ preventScroll: true });
    }
  });

  // ── Panels ──
  function closePanel(): void {
    panel.hidden = true;
    panel.replaceChildren();
  }

  const showPanel = (title: string, build: (box: HTMLDivElement) => HTMLElement | null) => {
    panel.replaceChildren();
    const box = el('div', 'crtc-box');
    box.setAttribute('role', 'dialog');
    box.append(el('div', 'h', title));
    const first = build(box);
    panel.append(box);
    panel.hidden = false;
    (first ?? box.querySelector<HTMLElement>('input, textarea, button'))?.focus({ preventScroll: true });
  };

  const row = (...items: HTMLElement[]) => {
    const r = el('div', 'row');
    r.append(...items);
    return r;
  };

  function openNewRoom(): void {
    let isPublic = false;
    showPanel('NEW CHAT ROOM', (box) => {
      const name = el('input');
      name.placeholder = 'ROOM NAME';
      name.maxLength = 32;
      const priv = button('on', 'PRIVATE', 'Invite only', () => setKind(false));
      const pub = button('', 'PUBLIC', 'Anyone can join; you can post it in a module', () => setKind(true));
      const what = el('div', 'p dim');
      const setKind = (p: boolean) => {
        isPublic = p;
        priv.classList.toggle('on', !p);
        pub.classList.toggle('on', p);
        what.textContent = p
          ? 'PUBLIC: ANYONE WITH THE LINK OR THE LISTING JOINS. YOU CAN POST IT IN A MODULE, DELETE MESSAGES AND MUTE A WRITER FOR EVERYONE.'
          : 'PRIVATE: ONLY PEOPLE YOU (OR ANOTHER MEMBER) INVITE CAN JOIN. MESSAGES ARE SIGNED, NOT SEALED YET.';
      };
      setKind(false);
      const err = el('div', 'err');
      const make = () => {
        const r = createRoom(name.value, isPublic);
        if (!r) {
          err.textContent = 'YOU ARE IN TOO MANY ROOMS. LEAVE ONE FIRST.';
          return;
        }
        closePanel();
        select(`room:${r.id}`);
      };
      name.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') make();
      });
      box.append(name, row(priv, pub), what, err, row(button('', 'MAKE IT', 'Make the room', make), button('', 'CANCEL', '', closePanel)));
      return name;
    });
  }

  function openJoin(): void {
    showPanel('JOIN A ROOM BY LINK', (box) => {
      const text = el('textarea');
      text.placeholder = 'PASTE AN SSF://CHAT INVITE';
      const err = el('div', 'err');
      const go = () => {
        const res = joinFromInviteText(text.value);
        if (!res.ok) {
          err.textContent = res.error;
          return;
        }
        closePanel();
        select(`room:${res.room.id}`);
      };
      box.append(text, err, row(button('', 'JOIN', 'Join the room', go), button('', 'CANCEL', '', closePanel)));
      return text;
    });
  }

  function openInvite(r: JoinedRoom): void {
    const inv = inviteFor(r.id);
    if (!inv) return;
    const link = encodeInvite(inv);
    showPanel(`INVITE TO ${r.name}`, (box) => {
      const out = el('input');
      out.readOnly = true;
      out.value = link;
      const msg = el('div', 'err');
      const copy = button('', 'COPY LINK', 'Copy the invite link', () => {
        out.select();
        const done = () => (msg.textContent = 'COPIED.');
        navigator.clipboard?.writeText(link).then(done, () => {
          document.execCommand?.('copy');
          done();
        }) ?? done();
      });
      const mod = getModuleChat();
      const postHere = button('', "POST IN THIS ROOM'S CHAT", "As a card with JOIN, in this module's chat", () => {
        msg.textContent = mod?.send(`💬 Join my ${r.public ? 'public' : 'private'} chat room ${r.name} (computer desk, CHAT ROOMS)`, { invite: link })
          ? "POSTED IN THIS ROOM'S CHAT."
          : 'NOT IN A ROOM.';
      });
      postHere.disabled = !mod?.roomId();
      const postLobby = button('', 'POST IN THE LOBBY', 'As a card with JOIN, for every player', () => {
        const res = sendCard(LOBBY_ID, { type: 'invite', link });
        msg.textContent = res.ok ? 'POSTED IN THE LOBBY.' : res.error;
      });
      postLobby.disabled = roomState(LOBBY_ID) !== 'live';
      box.append(
        el('div', 'p', r.public ? 'ANYONE WITH THIS LINK CAN JOIN.' : 'ANYONE WITH THIS LINK CAN JOIN, AND READ WHAT IS SAID FROM THEN ON. SHARE IT WITH PEOPLE YOU TRUST.'),
        out,
        row(copy, postHere, postLobby),
        msg,
        el('div', 'p dim', r.public ? '' : 'POSTED IN THE LOBBY, A PRIVATE ROOM IS OPEN TO EVERY PLAYER WHO SEES IT.'),
        row(button('', 'DONE', '', closePanel)),
      );
      return copy;
    });
  }

  function openTopic(r: JoinedRoom): void {
    showPanel(`TOPIC OF ${r.name}`, (box) => {
      const t = el('input');
      t.maxLength = 120;
      t.value = roomView(r.id)?.topic ?? '';
      const err = el('div', 'err');
      const set = () => {
        const res = setTopic(r.id, t.value);
        if (!res.ok) {
          err.textContent = res.error;
          return;
        }
        closePanel();
        render();
      };
      t.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') set();
      });
      box.append(t, err, row(button('', 'SET', 'Set the topic', set), button('', 'CANCEL', '', closePanel)));
      return t;
    });
  }

  function openMyCard(r: JoinedRoom): void {
    showPanel('POST YOUR CONTACT CARD', (box) => {
      const err = el('div', 'err');
      const post = () => {
        const card = myContactCard();
        const res = sendCard(r.id, { type: 'contact', card });
        if (!res.ok) {
          err.textContent = res.error;
          return;
        }
        closePanel();
        render();
      };
      box.append(
        el('div', 'p', `YOUR CARD GOES INTO ${r.name} FOR EVERYONE THERE: YOUR NAME, YOUR KEY, AND YOUR NODE'S ADDRESSES, SO THEY CAN ADD YOU AND MESSAGE YOU.`),
        el('div', 'p dim', 'A PLAIN MESSAGE CARRIES ONLY YOUR NAME AND KEY. POST YOUR CARD ONLY WHERE YOU WANT TO BE FOUND.'),
        err,
        row(button('', 'POST MY CARD', 'Post it', post), button('', 'CANCEL', '', closePanel)),
      );
      return null;
    });
  }

  function openLeave(r: JoinedRoom): void {
    showPanel(`LEAVE ${r.name}?`, (box) => {
      box.append(
        el('div', 'p', r.creator === getIdentityPub() ? 'YOU MADE THIS ROOM. IT GOES ON FOR WHOEVER IS STILL IN IT; YOU NEED AN INVITE TO COME BACK.' : 'YOU NEED AN INVITE TO COME BACK.'),
        row(
          button('', 'LEAVE', 'Leave the room', () => {
            if (r.public && isListedHere(r.id) && r.creator === getIdentityPub()) unlistRoomHere(r.id);
            leaveRoom(r.id);
            closePanel();
            select(pickDefault());
          }),
          button('', 'STAY', '', closePanel),
        ),
      );
      return null;
    });
  }

  /** Everyone this player blocked, each with UNBLOCK. */
  function openBlocked(): void {
    showPanel('BLOCKED PLAYERS', (box) => {
      box.append(el('div', 'p dim', 'HIDDEN IN EVERY CHAT ROOM ON THIS COMPUTER. NOBODY ELSE WAS TOLD.'));
      let first: HTMLElement | null = null;
      for (const pub of listBlocked()) {
        const b = button('', 'UNBLOCK', `Show ${nameFor(pub)} again`, () => {
          setBlocked(pub, false);
          lastMsgsSig = '';
          if (listBlocked().length) openBlocked();
          else closePanel();
          render();
        });
        first ??= b;
        box.append(row(el('span', 'p', `${nameFor(pub)} · KEY ${contactFingerprint(pub)}`), b));
      }
      box.append(row(button('', 'CLOSE', '', closePanel)));
      return first;
    });
  }

  /** Writers this player muted for everyone in a room they made, each with
   *  UNMUTE FOR EVERYONE. */
  function openMuted(r: JoinedRoom): void {
    showPanel(`MUTED IN ${r.name}`, (box) => {
      box.append(el('div', 'p dim', 'NOBODY IN THE ROOM SEES THEIR MESSAGES.'));
      let first: HTMLElement | null = null;
      for (const pub of roomView(r.id)?.muted ?? []) {
        const b = button('', 'UNMUTE FOR EVERYONE', `Let ${nameFor(pub)} be seen again`, () => {
          const res = muteWriter(r.id, pub, false);
          note = res.ok ? '' : res.error;
          lastMsgsSig = '';
          if (res.ok && (roomView(r.id)?.muted.size ?? 0) > 0) openMuted(r);
          else closePanel();
          render();
        });
        first ??= b;
        box.append(row(el('span', 'p', `${nameFor(pub)} · KEY ${contactFingerprint(pub)}`), b));
      }
      box.append(row(button('', 'CLOSE', '', closePanel)));
      return first;
    });
  }

  function openPlayer(writer: string, name: string): void {
    const c = conversations().find((x) => x.id === kept.sel);
    const r = c ? roomOf(c.id) : undefined;
    if (name) seenNames.set(writer, name);
    showPanel(name.toUpperCase(), (box) => {
      const blocked = isBlocked(writer);
      box.append(
        el('div', 'p', `KEY ${contactFingerprint(writer)}${getContact(writer) ? ' · IN YOUR CONTACTS' : ''}`),
        el('div', 'p dim', 'NAMES ARE NOT UNIQUE: THE KEY IS WHO THEY ARE. BLOCK HIDES THEM IN EVERY CHAT ROOM ON THIS COMPUTER; NOBODY ELSE IS TOLD. BLOCKED, UNDER THE LIST, UNDOES IT.'),
      );
      const acts = row(
        button('', blocked ? 'UNBLOCK' : 'BLOCK', blocked ? 'Show them again' : 'Hide them everywhere', () => {
          setBlocked(writer, !blocked);
          closePanel();
          lastMsgsSig = '';
          render();
        }),
      );
      if (r && isModerator(r.id)) {
        const muted = roomView(r.id)?.muted.has(writer) ?? false;
        acts.append(button('', muted ? 'UNMUTE FOR EVERYONE' : 'MUTE FOR EVERYONE', 'As this room\'s creator', () => {
          const res = muteWriter(r.id, writer, !muted);
          note = res.ok ? '' : res.error;
          closePanel();
          render();
        }));
      }
      acts.append(button('', 'CLOSE', '', closePanel));
      box.append(acts);
      return null;
    });
  }

  // ── Keys ──
  // The desk walks only its buttons with the arrows, and Tab is the phone's
  // there. In here the fields are stops too, and Tab walks them like a form.
  const stopsNow = (): HTMLElement[] => {
    const open = !panel.hidden;
    const scope: HTMLElement = open ? panel : root;
    return [...scope.querySelectorAll<HTMLElement>('button, input, textarea')].filter(
      (x) => !(x as HTMLButtonElement | HTMLInputElement).disabled && x.offsetParent !== null && (open || !panel.contains(x)),
    );
  };
  root.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    const field = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
    let step = 0;
    if (e.key === 'Tab') step = e.shiftKey ? -1 : 1;
    else if (e.shiftKey) return;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const down = e.key === 'ArrowDown';
      if (t instanceof HTMLTextAreaElement) {
        // A box of lines keeps ↑/↓ for its caret except at its ends.
        const collapsed = t.selectionStart === t.selectionEnd;
        if (!collapsed || (down ? t.selectionEnd !== t.value.length : t.selectionStart !== 0)) return;
      }
      step = down ? 1 : -1;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (field) return; // the caret's
      step = e.key === 'ArrowRight' ? 1 : -1;
    } else return;
    const stops = stopsNow();
    if (stops.length === 0) return;
    e.preventDefault();
    e.stopPropagation(); // not the desk's walk, and not the phone's Tab
    const here = stops.indexOf(t);
    const to = stops[here < 0 ? (step > 0 ? 0 : stops.length - 1) : (here + step + stops.length) % stops.length]!;
    to.focus({ preventScroll: true });
    to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  // ── Live ──
  dmRedraw = redraw;
  const offRooms = onChatRoomsChange(redraw);
  const offContacts = subscribeContacts(redraw);
  const tick = window.setInterval(redraw, 15_000);
  // Every room not muted comes up, for its unread count (the lobby and the
  // one picked first; past LIVE_MAX the rest wait until opened).
  const sel = roomOf(kept.sel);
  if (sel) void connectRoom(sel.id);
  for (const r of listRooms().filter((x) => !x.muted && x.id !== sel?.id).slice(0, LIVE_MAX - 1)) void connectRoom(r.id);
  render();

  return {
    unmount() {
      alive = false;
      if (dmRedraw === redraw) dmRedraw = null;
      if (raf) cancelAnimationFrame(raf);
      window.clearInterval(tick);
      offRooms();
      offContacts();
      root.remove();
      host.classList.remove('chat');
    },
    escape() {
      if (!panel.hidden) {
        closePanel();
        return true;
      }
      return false;
    },
  };
}

// ── The tube ────────────────────────────────────────────────────────────────

/** CHAT ROOMS on the monitor in the room: the conversation's name and its
 *  last lines, in the tube's own pixel font. */
export function paintChatOnTube(ctx: CrtScreenSurface, rect: { x: number; y: number; w: number; h: number }): void {
  const convs = conversations();
  const c = convs.find((x) => x.id === kept.sel) ?? convs[0];
  const cols = Math.floor((rect.w - 6) / 6);
  drawPixelText(ctx, fitPixelText(convTitle(c), cols), rect.x + 3, rect.y + 2, AMBER.white);
  ctx.fillStyle = AMBER.dim;
  ctx.fillRect(rect.x + 2, rect.y + 13, rect.w - 4, 1);
  let lines: Msg[] = [];
  try {
    if (c?.kind === 'module') lines = moduleMsgs();
    else if (c && c.kind !== 'dm') {
      const r = roomOf(c.id);
      lines = r ? roomMsgs(r.id) : [];
    }
  } catch {
    lines = [];
  }
  const rows = Math.max(1, Math.floor((rect.h - 18) / 10));
  const shown = lines.filter((m) => m.kind !== 'join').slice(-rows);
  shown.forEach((m, i) => {
    const y = rect.y + 16 + i * 10;
    const end = drawPixelText(ctx, fitPixelText(`${m.name}:`, 12), rect.x + 3, y, m.mine ? AMBER.hot : AMBER.white);
    const left = Math.floor((rect.x + rect.w - 3 - end - 4) / 6);
    const text = m.votes?.folded ? '▸ FOLDED' : m.kind === 'card' ? '[CARD]' : m.text;
    drawPixelText(ctx, fitPixelText(text, left), end + 4, y, AMBER.hot);
  });
  if (shown.length === 0) drawPixelText(ctx, 'NO MESSAGES YET', rect.x + 3, rect.y + 18, AMBER.mid);
}
