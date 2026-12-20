/**
 * 💬 A chat room invite posted in a module's chat, as a card with JOIN
 * (chat rooms plan, "Finding the members": "An invite can be pasted, or
 * posted in any chat as a card with a JOIN button"). The phone's chat log
 * draws it; the desk's CHAT ROOMS app draws its own in the amber style.
 *
 * The line carries the invite link itself (`invite`), signed with the rest
 * of the line (chatSign.ts), so an older game shows the line's text, which
 * names the room.
 */

import { decodeInvite, getRoom, chatRoomId, joinRoom, onChatRoomsChange, type ChatInvite } from './chatRooms';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** The line's text for an invite: what an older game shows. */
export function inviteChatText(inv: ChatInvite): string {
  return `💬 Join my ${inv.public ? 'public' : 'private'} chat room ${inv.name} (computer desk, CHAT ROOMS)`;
}

function showJoined(btn: HTMLButtonElement): void {
  const inv = decodeInvite(btn.dataset.invite ?? '');
  const joined = !!inv && !!getRoom(chatRoomId(inv.key, inv.creator, inv.public));
  btn.textContent = joined ? '✓ IN YOUR ROOMS' : '💬 JOIN';
  btn.disabled = joined;
}

let watched = false;
function watchCards(): void {
  if (watched) return;
  watched = true;
  onChatRoomsChange(() => {
    if (typeof document === 'undefined') return;
    document.querySelectorAll<HTMLButtonElement>('button.chat-invite-join[data-invite]').forEach(showJoined);
  });
}

/** The card for an invite link, or null when it is not one. */
export function inviteChatCard(link: unknown): HTMLElement | null {
  if (typeof link !== 'string') return null;
  const inv = decodeInvite(link);
  if (!inv) return null;
  const card = el('div', 'chat-plan chat-invite');
  card.append(
    el('div', 'chat-plan-head', inv.public ? '💬 PUBLIC CHAT ROOM' : '💬 PRIVATE CHAT ROOM'),
    el('div', 'chat-plan-title', inv.name),
    el('div', 'chat-plan-figures', 'Opens on any computer desk, in CHAT ROOMS.'),
  );
  const join = el('button', 'chat-plan-save chat-invite-join');
  join.type = 'button';
  join.title = 'Add this room to your chat rooms';
  join.dataset.invite = link;
  join.addEventListener('click', () => {
    joinRoom(inv);
    showJoined(join);
  });
  showJoined(join);
  watchCards();
  card.append(join);
  return card;
}
