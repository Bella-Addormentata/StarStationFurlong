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
 * 🚕 The other tab is RIDES (ridesApp.ts): to have oneself flown somewhere, or fly others.
 *
 * DOM only, every name set as text. By keyboard: phoneKeys.ts.
 */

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
import { onScreen, pressOnce, wireButtonKeys } from './phoneKeys';
import { keepRidesUp, ridesPart, usesRides } from './ridesApp';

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
let tab: 'plans' | 'rides' = 'plans';

const TABS = [['plans', '🧭 FLIGHT PLANS'], ['rides', '🚕 RIDES']] as const;
function tabRow(host: HTMLElement): HTMLElement {
  const row = el('div', 'plan-buttons plans-tabs');
  for (const [name, text] of TABS) {
    const one = button('plan-btn', text, '', () => {
      if (tab === name) return;
      tab = name;
      paint(host);
    });
    one.dataset.planKey = `tab:${name}`;
    one.setAttribute('aria-pressed', String(tab === name));
    row.append(one);
  }
  return row;
}

function paint(host: HTMLElement, whereTo?: string): void {
  if (!host.classList.contains('active')) return;
  // Keep the focused button across the repaint.
  const active = document.activeElement;
  const held = active instanceof HTMLElement && host.contains(active) ? active.dataset.planKey ?? null : null;
  host.replaceChildren(tabRow(host));
  if (tab === 'rides') host.append(ridesPart(whereTo));
  else paintPlans(host);
  if (held) {
    const again = [...host.querySelectorAll<HTMLElement>('[data-plan-key]')].find((b) => b.dataset.planKey === held);
    (again ?? host).focus({ preventScroll: true });
  }
}

function paintPlans(host: HTMLElement): void {
  const plans = listPlans();
  if (armedDelete && !plans.some((p) => p.id === armedDelete)) armedDelete = null;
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
    pressOnce(del);
    row.append(share, del);
    card.append(row);
    host.append(card);
  }
}

/** What they open it for: a ride to this station (its welcome room), or a flight plan. */
export interface PlansFor {
  rideTo?: string;
  plan?: true;
}

/** Show the phone's plans in `host` (the PLANS view, made active first), or RIDES for whoever is on one, or drives
 *  others: but not at a helm, which takes a plan from here. */
export function renderPlansApp(host: HTMLElement, { rideTo, plan }: PlansFor = {}): void {
  notice = '';
  armedDelete = null;
  tab = rideTo || (!plan && !helmTakesPlans() && usesRides()) ? 'rides' : 'plans';
  if (wiredHost !== host) {
    wiredHost = host;
    wireButtonKeys(host);
  }
  const repaint = (): void => { if (wiredHost && tab === 'plans') paint(wiredHost); };
  unsubscribe ??= onPlansChange(repaint);
  // A helm opening or closing, or loading a plan, changes the buttons.
  unsubscribeHelm ??= onHelmPlanLink(repaint);
  paint(host, rideTo);
}

/** Once a second (main.ts tendBuilds): others ask for rides and offer them all the time. */
export function keepPlansAppUp(): void {
  if (tab === 'rides' && wiredHost && onScreen(wiredHost)) keepRidesUp();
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
