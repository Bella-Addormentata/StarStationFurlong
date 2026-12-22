/**
 * 🕹 FLIGHT CONTROLS, the flight computer's cockpit (Dorkmo 2026-12-20:
 * "Then we can create a new app for flight controls").
 *
 * Big amber readouts of what the craft is doing (the goggles' own figures,
 * flightGoggles.readCockpitFigures), and the helm's main controls as big
 * pixel buttons:
 *  - DEPART, UNDOCK, DOCK, UNDOCK & FLY BY HAND, TAKE THE STICK, PARK,
 *    AUTO-DOCK, DOCK NOW and REFUEL;
 *  - a flight stick pad (THRUST, TURN, SLIDE, BRAKE), held down to fly while
 *    the stick is taken (freeFlightStick.setScreenStick);
 *  - the station's trim pad (RAISE, LOWER, AHEAD, BACK) on a station's helm;
 *  - the way between the station's face and the ship's.
 *
 * Every button is the FLIGHT app's own control, which stays mounted under
 * the cockpit (helmCrtUI.ts): a press here clicks it there, its label and
 * whether it can be pressed are read from it. So every check, refusal and
 * write stays the helm's own, and the COMMANDER ONLY rule with it (the PIN
 * lends it: flightComputerDoc.ts).
 */

import type { GoggleHudData } from './goggleHud';
import { fuelGauge, hudPeriod, hudRange, hudSpeed, modeLabel, statusLines } from './goggleHud';
import { readCockpitFigures } from './flightGoggles';
import { onScreenStickDropped, setScreenStick, stickKeysTaken } from './freeFlightStick';
import type { StickInput } from './freeFlight';

/** The helm's own controls the cockpit shows, in order: the selector in the
 *  FLIGHT app and the cockpit's short name for it when the helm's label is
 *  long. */
export const COCKPIT_ACTIONS: ReadonlyArray<{ sel: string; key: string }> = [
  { sel: '#helm-depart-btn', key: 'depart' },
  { sel: '[data-helm-dock="undock"]', key: 'let-go' },
  { sel: '[data-helm-dock="dock"]', key: 'dock-again' },
  { sel: '#helm-free-btn', key: 'free' },
  { sel: '#helm-free-stick', key: 'stick' },
  { sel: '#helm-free-park', key: 'park' },
  { sel: '#helm-free-dock', key: 'dock' },
  { sel: '#helm-redock-btn', key: 'redock' },
  { sel: '#helm-refuel-btn', key: 'refuel' },
  { sel: '[data-sk-tab="ship"]', key: 'ship-face' },
  // The ship's face has a button back; the station's GATES, a tab.
  { sel: '#helm-keep-back, [data-sk-tab="keep"][aria-pressed="false"]', key: 'keep-face' },
];

/** The station's trim pad: the FLIGHT app's trim buttons. */
export const TRIM_DIRS = ['raise', 'back', 'ahead', 'lower'] as const;

/** The readouts, label and value, for `d` (null: nothing to read). */
export function cockpitReadouts(d: GoggleHudData | null): Array<[string, string]> {
  if (!d) return [['STATUS', 'NO SIGNAL']];
  const out: Array<[string, string]> = [['MODE', modeLabel(d.mode)]];
  out.push(['ALT', d.altitudeKm === null ? '---' : hudRange(d.altitudeKm)]);
  out.push(['SPEED', d.speedKms === null ? '---' : hudSpeed(d.speedKms)]);
  out.push(['HDG', d.headingDeg === null ? '---' : String(Math.round(d.headingDeg) % 360).padStart(3, '0')]);
  out.push(['PERIOD', d.periodS === null ? '---' : hudPeriod(d.periodS)]);
  out.push(['PLANET', d.planet ?? '---']);
  out.push(['TANKS', String(d.tanks.length)]);
  out.push(['ENGINES', String(d.engines)]);
  return out;
}

/** A label as the cockpit shows it: the helm's own, upper case, emoji and
 *  key hints left out ("🕹️ UNDOCK & FLY BY HAND" → "UNDOCK & FLY BY HAND"). */
export function cockpitLabel(text: string): string {
  return text
    .replace(/\[[A-Z]\]/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/** Make `b` stand for `src`, one of the FLIGHT app's own buttons: its label,
 *  and whether it can be pressed. Not shown while the helm shows none. */
export function followButton(b: HTMLButtonElement, src: HTMLButtonElement | null): void {
  b.hidden = !src;
  if (!src) return;
  const label = `▸ ${cockpitLabel(src.textContent ?? '')}`;
  if (b.textContent !== label) b.textContent = label;
  b.disabled = src.disabled;
}

/** …and `sel` (in `box`) for `pick`, the helm's destination picker. */
export function followPicker(box: HTMLElement, sel: HTMLSelectElement, pick: HTMLSelectElement | null): void {
  box.hidden = !pick;
  if (!pick) return;
  const opts = [...pick.options].map((o) => `${o.value}\u0000${o.textContent ?? ''}\u0000${o.disabled ? 1 : 0}`).join('\u0001');
  if (sel.dataset.opts !== opts) {
    sel.dataset.opts = opts;
    sel.replaceChildren(
      ...[...pick.options].map((o) => {
        const c = el('option', '', cockpitLabel(o.textContent ?? ''));
        c.value = o.value;
        c.disabled = o.disabled;
        return c;
      }),
    );
  }
  if (sel.value !== pick.value) sel.value = pick.value;
  sel.disabled = pick.disabled;
}

/** Put the helm's destination picker on `value`, as picking it there does. */
export function pickDestination(flightHost: HTMLElement, value: string): void {
  const src = flightHost.querySelector<HTMLSelectElement>('#helm-dest-picker');
  if (!src) return;
  src.value = value;
  src.dispatchEvent(new Event('change', { bubbles: true }));
}

/** The fuel bar as pixel blocks: "■■■■■■□□□□". */
export function fuelBlocks(fuel: number, capacity: number, cells = 12): string {
  const { share } = fuelGauge(fuel, capacity);
  const on = Math.round(share * cells);
  return '■'.repeat(on) + '□'.repeat(cells - on);
}

export interface HelmControlsApp {
  unmount(): void;
  update(dt: number): void;
  /** The lines the tube shows for this app. */
  tubeLines(): string[];
}

/** The stick pad's buttons: what each asks while held. */
const PAD: ReadonlyArray<{ key: string; label: string; input: Partial<StickInput> }> = [
  { key: 'slide-l', label: 'Q◂', input: { strafe: -1 } },
  { key: 'thrust', label: '▲', input: { thrust: 1 } },
  { key: 'slide-r', label: '▸E', input: { strafe: 1 } },
  { key: 'turn-l', label: '◀', input: { yaw: -1 } },
  { key: 'brake', label: 'BRK', input: { brake: true } },
  { key: 'turn-r', label: '▶', input: { yaw: 1 } },
  { key: '', label: '', input: {} },
  { key: 'reverse', label: '▼', input: { thrust: -1 } },
  { key: '', label: '', input: {} },
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/**
 * Mount FLIGHT CONTROLS into `host`. `flightHost` holds the FLIGHT app's
 * panels (mounted while the computer is up); `goggles` puts the goggles on.
 */
export function mountHelmControls(host: HTMLElement, deps: { flightHost: HTMLElement; goggles: () => void }): HelmControlsApp {
  const wrap = el('div', 'hcc');
  const readout = el('div', 'hcc-readout');
  const fuelRow = el('div', 'hcc-fuel');
  const status = el('div', 'hcc-status');
  const lower = el('div', 'hcc-lower');
  const padBox = el('div', 'hcc-pad-box');
  const padTitle = el('div', 'hcc-sub', 'FLIGHT STICK');
  const pad = el('div', 'hcc-pad');
  const padNote = el('div', 'hcc-note');
  const trimBox = el('div', 'hcc-pad-box');
  const trimTitle = el('div', 'hcc-sub', 'STATION TRIM');
  const trim = el('div', 'hcc-pad');
  const actions = el('div', 'hcc-actions');
  const actionsTitle = el('div', 'hcc-sub', 'CONTROLS');
  const actionBtns = new Map<string, HTMLButtonElement>();
  const destBox = el('label', 'hcc-dest');
  const destSel = el('select');
  destBox.append(el('span', '', 'TO'), destSel);

  // ── The stick pad: hold to fly ──
  const heldPad = new Set<string>();
  const sendStick = () => {
    if (heldPad.size === 0 || !stickKeysTaken()) {
      setScreenStick(null);
      return;
    }
    const sum: StickInput = { thrust: 0, yaw: 0, strafe: 0, brake: false };
    for (const p of PAD) {
      if (!heldPad.has(p.key)) continue;
      sum.thrust += p.input.thrust ?? 0;
      sum.yaw += p.input.yaw ?? 0;
      sum.strafe += p.input.strafe ?? 0;
      if (p.input.brake) sum.brake = true;
    }
    setScreenStick(sum);
  };
  const padBtns: HTMLButtonElement[] = [];
  for (const p of PAD) {
    if (!p.key) {
      pad.append(el('span'));
      continue;
    }
    const b = el('button', 'hcc-pad-btn', p.label);
    b.type = 'button';
    b.dataset.pad = p.key;
    const press = (e: PointerEvent) => {
      e.preventDefault();
      if (b.disabled) return;
      b.setPointerCapture?.(e.pointerId);
      heldPad.add(p.key);
      b.classList.add('held');
      sendStick();
    };
    const letGo = () => {
      if (!heldPad.delete(p.key)) return;
      b.classList.remove('held');
      sendStick();
    };
    b.addEventListener('pointerdown', press);
    b.addEventListener('pointerup', letGo);
    b.addEventListener('pointercancel', letGo);
    b.addEventListener('lostpointercapture', letGo);
    padBtns.push(b);
    pad.append(b);
  }
  padBox.append(padTitle, pad, padNote);
  /** Let go of every pad button (the window lost focus mid-hold, say, and
   *  its pointer-up may land off the page). */
  const dropPad = () => {
    if (heldPad.size === 0) return;
    heldPad.clear();
    for (const b of padBtns) b.classList.remove('held');
    setScreenStick(null);
  };
  window.addEventListener('blur', dropPad);
  // The stick let go by itself (an overlay stood it aside, say): so do we.
  const offStickDrop = onScreenStickDropped(dropPad);

  // ── The station's trim pad: one press, one burn ──
  const trimBtns = new Map<string, HTMLButtonElement>();
  const TRIM_LABEL: Record<(typeof TRIM_DIRS)[number], string> = { raise: '▲ RAISE', back: '◀ BACK', ahead: 'AHEAD ▶', lower: '▼ LOWER' };
  for (const [i, dir] of ['', 'raise', '', 'back', '', 'ahead', '', 'lower', ''].entries()) {
    if (!dir) {
      trim.append(el('span', i === 4 ? 'hcc-trim-hub' : ''));
      continue;
    }
    const b = el('button', 'hcc-pad-btn hcc-trim', TRIM_LABEL[dir as (typeof TRIM_DIRS)[number]]);
    b.type = 'button';
    b.addEventListener('click', () => {
      deps.flightHost.querySelector<HTMLButtonElement>(`[data-sk-dir="${dir}"]`)?.click();
      refresh();
    });
    trimBtns.set(dir, b);
    trim.append(b);
  }
  trimBox.append(trimTitle, trim);

  // ── The helm's controls, as big buttons ──
  for (const a of COCKPIT_ACTIONS) {
    const b = el('button', 'crtd-btn hcc-act');
    b.type = 'button';
    b.dataset.act = a.key;
    b.addEventListener('click', () => {
      deps.flightHost.querySelector<HTMLButtonElement>(a.sel)?.click();
      refresh();
    });
    actionBtns.set(a.key, b);
  }
  const goggleBtn = el('button', 'crtd-btn hcc-act hcc-goggles', '▸ PUT ON GOGGLES');
  goggleBtn.type = 'button';
  goggleBtn.addEventListener('click', () => deps.goggles());
  destSel.addEventListener('change', () => {
    pickDestination(deps.flightHost, destSel.value);
    refresh();
  });
  actions.append(actionsTitle, destBox, ...actionBtns.values(), goggleBtn);
  lower.append(padBox, trimBox, actions);
  wrap.append(readout, fuelRow, status, lower);
  host.append(wrap);

  let figures: GoggleHudData | null = null;
  let figuresT = Infinity;

  const paintReadouts = () => {
    const rows = cockpitReadouts(figures);
    readout.replaceChildren(
      ...rows.map(([k, v]) => {
        const cell = el('div', 'hcc-cell');
        // A long name (a planet's) at the small size, whole.
        cell.append(el('span', 'hcc-k', k), el('span', v.length > 10 ? 'hcc-v long' : 'hcc-v', v));
        return cell;
      }),
    );
    if (figures) {
      const g = fuelGauge(figures.fuel, figures.capacity);
      fuelRow.textContent = `FUEL ${fuelBlocks(figures.fuel, figures.capacity)} ${g.text}`;
      // Only the warning blinks, so the gauge never goes dark.
      if (g.low) fuelRow.append(el('span', 'hcc-low', ' · LOW'));
    } else fuelRow.textContent = 'FUEL ---';
    // The status block, less what the readouts already show.
    const lines = figures ? statusLines(figures).slice(1).filter((l) => !/^(PLANET|PERIOD) /.test(l)) : [];
    const msg = deps.flightHost.querySelector('#sk-msg')?.textContent?.trim();
    if (msg) lines.push(msg.toUpperCase());
    // The ship's own refusals (AUTO-DOCK with no free port, say), shown for a
    // moment under its buttons in FLIGHT (data-helm-note).
    for (const note of deps.flightHost.querySelectorAll('[data-helm-note]')) {
      const text = note.textContent?.trim();
      if (text) lines.push(text.toUpperCase());
    }
    status.textContent = lines.join(' · ');
  };

  /** Read the FLIGHT app's controls again: labels, which can be pressed. */
  const refresh = () => {
    for (const a of COCKPIT_ACTIONS) followButton(actionBtns.get(a.key)!, deps.flightHost.querySelector<HTMLButtonElement>(a.sel));
    followPicker(destBox, destSel, deps.flightHost.querySelector<HTMLSelectElement>('#helm-dest-picker'));
    // The trim pad, on a station's helm (its STATION KEEPING face up).
    let anyTrim = false;
    for (const dir of TRIM_DIRS) {
      const src = deps.flightHost.querySelector<HTMLButtonElement>(`[data-sk-dir="${dir}"]`);
      const b = trimBtns.get(dir)!;
      b.disabled = !src || src.disabled;
      if (src) anyTrim = true;
    }
    trimBox.hidden = !anyTrim;
    // The stick pad flies while the stick is taken.
    const taken = stickKeysTaken();
    for (const b of padBtns) b.disabled = !taken;
    padNote.textContent = taken
      ? 'HOLD TO FLY · WASD AND QE WORK TOO'
      : deps.flightHost.querySelector('#helm-free-stick')
        ? 'TAKE THE STICK TO FLY'
        : 'UNDOCK & FLY BY HAND FIRST';
    if (!taken) dropPad();
  };

  // The helm redraws its panels on its own: follow it.
  const watch = new MutationObserver(() => refresh());
  watch.observe(deps.flightHost, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
  refresh();

  return {
    unmount() {
      watch.disconnect();
      window.removeEventListener('blur', dropPad);
      offStickDrop();
      heldPad.clear();
      setScreenStick(null);
      wrap.remove();
    },
    update(dt) {
      figuresT += dt;
      if (figuresT >= 0.5) {
        figuresT = 0;
        figures = readCockpitFigures();
        paintReadouts();
        refresh();
      }
    },
    tubeLines() {
      return figures
        ? [`${figures.craft.toUpperCase()} · ${modeLabel(figures.mode)}`, ...cockpitReadouts(figures).slice(1, 5).map(([k, v]) => `${k} ${v}`), `FUEL ${fuelBlocks(figures.fuel, figures.capacity, 8)}`]
        : ['NO SIGNAL'];
    },
  };
}
