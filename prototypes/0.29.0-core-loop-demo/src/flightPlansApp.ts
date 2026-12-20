/**
 * 🧭 The SpacePhone's PLANS app: the flight plans kept on the phone
 * (flightPlan.ts), newest first, each with SHARE IN CHAT and DELETE (pressed
 * twice), and the card chat shows for a plan someone shared, with SAVE TO
 * PHONE.
 *
 * Plans are made on a computer desk's MAPS (crtMapsApp.ts) and flown from a
 * ship's helm (devices.ts, LOAD A SAVED PLAN). 🧭📱 While a helm is open
 * (helmPlanLink.ts) each plan also has 🚀 LOAD INTO HELM, which hands it to
 * the helm as its own picker would; the one it has loaded says so.
 *
 * DOM only, every name set as text. By keyboard, as the camera's roll: Tab is
 * the phone's own toggle, so ↑/↓ step through the buttons, wrapping; Enter
 * and Space press one.
 */

import { isFlightKey } from './freeFlightStick';
import {
  PLANS_MAX,
  hasPlan,
  listPlans,
  onPlansChange,
  plansAreLasting,
  removePlan,
  savePlan,
  sharePlan,
  spanText,
  planTitle,
  type FlightPlan,
} from './flightPlan';
import { helmLoadedPlan, helmTakesPlans, loadPlanAtHelm, onHelmPlanLink } from './helmPlanLink';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(cls: string, text: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', (e) => {
    // Kept from the phone's own click handler (main.ts).
    e.stopPropagation();
    onClick();
  });
  return b;
}

/** "SHIP HOP · 23 FUEL · DV 0.57 KM/S · FLIGHT 54s". */
export function planFigures(p: FlightPlan): string {
  return `${p.mode === 'hop' ? 'SHIP HOP' : 'STATION MOVE'} · ${p.fuel} FUEL · DV ${p.dvKmS.toFixed(2)} KM/S · FLIGHT ${spanText(p.flightMs)}`;
}

/** "MADE 08:02 · BY DORKMO" (with the date when not today). */
export function planMade(p: FlightPlan, now = Date.now()): string {
  const d = new Date(p.made);
  const today = new Date(now);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const sameDay = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
  const when = sameDay ? hhmm : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hhmm}`;
  return `MADE ${when}${p.by ? ` · BY ${p.by.toUpperCase()}` : ''}`;
}

// ── The app ──────────────────────────────────────────────────────────────────

let wiredHost: HTMLElement | null = null;
let unsubscribe: (() => void) | null = null;
let unsubscribeHelm: (() => void) | null = null;
let armedDelete: string | null = null;
let notice = '';

function paint(host: HTMLElement): void {
  if (!host.classList.contains('active')) return;
  const plans = listPlans();
  if (armedDelete && !plans.some((p) => p.id === armedDelete)) armedDelete = null;
  // Keep the focused button across the repaint.
  const active = document.activeElement;
  const held = active instanceof HTMLElement && host.contains(active) ? active.dataset.planKey ?? null : null;
  host.replaceChildren();
  host.append(el('div', 'plans-count', `FLIGHT PLANS · ${plans.length} OF ${PLANS_MAX}`));
  if (!plansAreLasting()) host.append(el('div', 'plans-notice', 'Storage is blocked: these plans last until the game closes.'));
  if (notice) host.append(el('div', 'plans-notice', notice));
  const atHelm = helmTakesPlans();
  if (atHelm && plans.length > 0 && !notice) host.append(el('div', 'plans-notice', 'At the helm: LOAD INTO HELM flies a plan from here.'));
  if (plans.length === 0) {
    host.append(el('div', 'plans-empty', 'No flight plans yet. Make one in MAPS at a computer desk, or save one someone shares in chat.'));
  }
  const loadedId = atHelm ? helmLoadedPlan()?.plan.id ?? null : null;
  for (const p of plans) {
    const card = el('div', 'plan-card');
    card.append(
      el('div', 'plan-title', planTitle(p)),
      el('div', 'plan-figures', planFigures(p)),
      el('div', 'plan-made', planMade(p)),
    );
    const row = el('div', 'plan-buttons');
    if (atHelm) {
      const isLoaded = loadedId === p.id;
      const load = button(`plan-btn plan-load${isLoaded ? ' loaded' : ''}`, isLoaded ? '✓ LOADED AT THE HELM' : '🚀 LOAD INTO HELM',
        'Set the helm on this plan: DEPART flies it', () => {
          const answer = loadPlanAtHelm(p);
          notice = !answer ? 'No helm open right now.'
            : answer.ok ? `Loaded ${planTitle(p)} at the helm: DEPART flies it to ${answer.to}.`
            : answer.why;
          paint(host);
        });
      load.dataset.planKey = `load:${p.id}`;
      row.append(load);
    }
    const share = button('plan-btn', '💬 SHARE IN CHAT', 'Post this plan in the room chat', () => {
      notice = sharePlan(p) ? `Shared ${planTitle(p)} in the room chat.` : 'No room chat to share in right now.';
      paint(host);
    });
    share.dataset.planKey = `share:${p.id}`;
    const armed = armedDelete === p.id;
    const del = button(`plan-btn${armed ? ' armed' : ''}`, armed ? '🗑 SURE? DELETE' : '🗑 DELETE', 'Delete this plan from the phone', () => {
      if (armedDelete === p.id) {
        armedDelete = null;
        notice = '';
        removePlan(p.id);
      } else {
        armedDelete = p.id;
        paint(host);
      }
    });
    del.dataset.planKey = `delete:${p.id}`;
    // A key held down repeats its click: the second press must be a new one.
    del.addEventListener('keydown', (e) => {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    });
    row.append(share, del);
    card.append(row);
    host.append(card);
  }
  if (held) {
    const again = [...host.querySelectorAll<HTMLElement>('[data-plan-key]')].find((b) => b.dataset.planKey === held);
    (again ?? host).focus({ preventScroll: true });
  }
}

/** PLANS is on screen: its view is up and the phone is out. */
function plansOnScreen(host: HTMLElement): boolean {
  if (!host.classList.contains('active')) return false;
  const phone = host.closest<HTMLElement>('#spacephone-container');
  return !phone || phone.classList.contains('active');
}

function wire(host: HTMLElement): void {
  if (wiredHost === host) return;
  wiredHost = host;
  host.setAttribute('tabindex', '-1'); // focusable by script, never a tab stop
  // At a helm with the flight stick taken, the stick reads the arrows and
  // Space in the window's capture phase: the view is marked
  // `data-stick-aside` while it is on screen, so a key pressed in it is the
  // list's, and a flight key goes no further to the world (as the camera
  // roll does, cameraApp.ts wireCameraStick).
  const sync = () => {
    if (plansOnScreen(host)) host.dataset.stickAside = '1';
    else delete host.dataset.stickAside;
  };
  const observer = new MutationObserver(sync);
  observer.observe(host, { attributes: true, attributeFilter: ['class'] });
  const phone = host.closest<HTMLElement>('#spacephone-container');
  if (phone) observer.observe(phone, { attributes: true, attributeFilter: ['class'] });
  sync();
  host.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (plansOnScreen(host) && isFlightKey(e.code)) e.stopPropagation();
  });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button')];
    if (buttons.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = at < 0
      ? (e.key === 'ArrowDown' ? 0 : buttons.length - 1)
      : (at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]!.focus({ preventScroll: true });
    buttons[next]!.scrollIntoView({ block: 'nearest' }); // as the camera roll does
  });
}

/** Show the phone's plans in `host` (the PLANS view, made active first). */
export function renderPlansApp(host: HTMLElement): void {
  notice = '';
  armedDelete = null;
  wire(host);
  unsubscribe ??= onPlansChange(() => {
    if (wiredHost) paint(wiredHost);
  });
  // A helm opening or closing, or loading a plan, changes the buttons.
  unsubscribeHelm ??= onHelmPlanLink(() => {
    if (wiredHost) paint(wiredHost);
  });
  paint(host);
}

// ── A plan in chat ───────────────────────────────────────────────────────────

/** The card a chat bubble shows for a shared plan: its route and figures,
 *  and SAVE TO PHONE (SAVED once the phone has it). */
export function planChatCard(p: FlightPlan): HTMLElement {
  const card = el('div', 'chat-plan');
  card.append(
    el('div', 'chat-plan-head', '🧭 FLIGHT PLAN'),
    el('div', 'chat-plan-title', planTitle(p)),
    el('div', 'chat-plan-figures', planFigures(p)),
  );
  const save = button('chat-plan-save', '', 'Keep this plan on your SpacePhone', () => {
    if (!hasPlan(p.id)) savePlan(p);
    showSaved(save);
  });
  save.dataset.planId = p.id;
  showSaved(save);
  watchPlanCards();
  card.append(save);
  return card;
}

/**
 * The chat's plan cards from the keys (Tab is the phone's own): ↑ from the
 * chat line goes to the newest card's SAVE TO PHONE, ↑ and ↓ step between
 * the cards, and ↓ past the newest comes back to the line. A card saved from
 * the keys hands them back to the line.
 */
export function wirePlanCardKeys(log: HTMLElement, input: HTMLInputElement): void {
  const stops = () => [...log.querySelectorAll<HTMLButtonElement>('.chat-plan-save:not([disabled])')];
  const go = (b: HTMLButtonElement) => {
    b.focus({ preventScroll: true });
    b.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const list = stops();
    if (list.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    go(list[list.length - 1]!);
  });
  log.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const t = e.target as HTMLElement;
    if (!t.classList?.contains('chat-plan-save')) return;
    e.preventDefault();
    e.stopPropagation();
    const list = stops();
    const at = list.indexOf(t as HTMLButtonElement);
    if (e.key === 'ArrowDown' && (at < 0 || at === list.length - 1)) {
      input.focus({ preventScroll: true });
      return;
    }
    const next = at < 0 ? list.length - 1 : Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1));
    if (list[next]) go(list[next]!);
  });
  // Capture: the button's own click stops there. Saved, it is disabled and
  // lets go of the keys: back to the line, once the click is done.
  log.addEventListener(
    'click',
    (e) => {
      const t = e.target as HTMLElement;
      if (!t.classList?.contains('chat-plan-save')) return;
      setTimeout(() => {
        if (document.activeElement === document.body || document.activeElement === t) input.focus({ preventScroll: true });
      }, 0);
    },
    true,
  );
}

/** Which card's SAVE TO PHONE has the keys in the chat log, taken before the
 *  log is drawn again (main.ts draws it afresh on every message). `restore`
 *  gives the keys to that card's new button, or to the chat line when the
 *  card is gone or saved. */
export function holdPlanCardFocus(log: HTMLElement): { restore(input: HTMLElement | null): void } {
  const had = typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null);
  const id = had && log.contains(had) && had.classList.contains('chat-plan-save') ? (had.dataset.planId ?? '') : null;
  return {
    restore(input) {
      if (id === null) return;
      const again = [...log.querySelectorAll<HTMLButtonElement>('button.chat-plan-save:not([disabled])')]
        .filter((b) => b.dataset.planId === id)
        .pop();
      (again ?? input)?.focus({ preventScroll: true });
      again?.scrollIntoView({ block: 'nearest' });
    },
  };
}

/** A card's SAVE TO PHONE as the phone stands: SAVED while it holds the plan. */
function showSaved(save: HTMLButtonElement): void {
  const saved = hasPlan(save.dataset.planId ?? '');
  save.textContent = saved ? '✓ ON YOUR PHONE' : '💾 SAVE TO PHONE';
  save.disabled = saved;
}

/** One watch for every card in the page: a plan deleted in PLANS, or pushed
 *  out by newer ones, can be saved again from its card. Cards are found
 *  afresh each time, so a card the chat log drops needs no unsubscribing. */
let cardsWatched = false;
function watchPlanCards(): void {
  if (cardsWatched) return;
  cardsWatched = true;
  onPlansChange(() => {
    if (typeof document === 'undefined') return;
    document.querySelectorAll<HTMLButtonElement>('button.chat-plan-save[data-plan-id]').forEach(showSaved);
  });
}
