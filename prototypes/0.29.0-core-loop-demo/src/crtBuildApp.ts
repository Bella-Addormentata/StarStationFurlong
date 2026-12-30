/**
 * 🏗️ BUILD on the computer desk (Dorkmo 2026-12-22: "Where should we manage
 * module building menus? Just at the door computer panel? On larger stations
 * perhaps it could be managed from the station's control room computer?").
 *
 * A build is started at the door it is built from, where its size, its tube
 * and its facing are picked, and so are taking a module apart and giving this
 * one another length; a clone vat is started at a robot's dock. This lists
 * every job under way: the module's own, with
 * what each still needs and a CANCEL for whoever may call it off, and those at
 * the station's other modules, as the station atlas has them
 * (moduleBuildNews.ts). A build whose door is gone can be called off here
 * too. The tube in the room shows the list as well.
 */

import { AMBER } from './crtDeskScreen';
import type { CrtScreenSurface } from './crtDeskScreen';
import { doorDisplayName, type DoorWall } from './doorLayoutDoc';
import {
  CANCEL_WORDS, MATERIALS, atBench, atDoor, atEnd, billOf, buildStatusText, busyWith, inRoom, jobIdOf, jobTitle, movedOn, percentDone, readNews, stepName,
  type BuildKind, type ModuleBuild, type ModuleBuildRecord,
} from './moduleBuild';
import type { BuildNews } from './moduleBuildNews';
import { readRoomBuilds, type RoomBuilds } from './moduleBuildDoc';
import { endName } from './moduleLengthDoc';
import { PIXEL_ADVANCE, drawPixelText, fitPixelText, pixelTextWidth } from './pixelFont';
import { atlasComponent, readAtlas, type AtlasEntry } from './stationAtlas';

/** What the app asks of the doors (docking.ts), by a job's id. */
export interface BuildDesk {
  /** May this player call the job off? */
  mayCancelBuild(job: string): boolean;
  cancelBuild(job: string): void;
  /** Why the end of a job that is done has to wait, or null. */
  buildBlocker(job: string): string | null;
}

export interface CrtBuildDeps {
  desk: BuildDesk | null;
  /** The room the desk stands in. */
  roomId(): string;
  /** The picture changed: paint the tube again. */
  onPicture(): void;
}

export interface CrtBuildApp {
  /** Esc: a CANCEL pressed once is let go (true); otherwise false. */
  escape(): boolean;
  unmount(): void;
}

// ── The list ─────────────────────────────────────────────────────────────────

/** One job on a module, as the list shows it. */
export interface BuildRow {
  job: string;
  kind: BuildKind;
  /** The module being built, or what is done to one that stands. */
  name: string;
  /** Where it is: at this module's door or end, on its outside, inside it, or
   *  at another module. */
  where: string;
  percent: number;
  /** Its steps in order; `now` is the one under way (past them all: done). */
  steps: string[];
  now: number;
  status: string;
  /** Nothing is getting on: out of materials, or of robots. */
  stalled: boolean;
  /** What there is of what it takes, a kind each; none for another module's. */
  materials: string[];
}

const materialsOf = (b: ModuleBuild): string[] => {
  const bill = billOf(b.record.steps);
  return MATERIALS.filter((m) => bill[m.kind] > 0)
    .map((m) => `${m.many.toUpperCase()} ${Math.min(b.have[m.kind], bill[m.kind])}/${bill[m.kind]}`);
};

const nameOf = ({ kind, name }: Pick<BuildRow, 'kind' | 'name'>): string => (kind === 'new' ? name : jobTitle(kind, name));

/** The names of this module's doors and ends, and what `job` waits for. */
export interface BuildNames {
  door(doorId: string): string;
  end(end: DoorWall): string;
  blocker(job: string): string | null;
}

function placeOf(job: ModuleBuildRecord, names: BuildNames): string {
  if (atDoor(job)) return `AT ${names.door(job.doorId)}`;
  if (inRoom(job)) return 'INSIDE THIS MODULE';
  if (atBench(job)) return `BY ${job.by.name.toUpperCase()}, AT A BENCH`;
  return atEnd(job) ? `AT ${names.end(job.end).toUpperCase()}` : 'OUTSIDE THIS MODULE';
}

/** The jobs at this module's own doors, and on itself. */
export function rowsHere(room: Pick<RoomBuilds, 'builds'>, names: BuildNames): BuildRow[] {
  const busy = busyWith(room.builds);
  return room.builds.map((b) => ({
    job: jobIdOf(b.record),
    kind: b.record.kind,
    name: nameOf(b.record),
    where: placeOf(b.record, names),
    percent: percentDone(b),
    steps: b.record.steps.map((_, i) => stepName(b.record.kind, i)),
    now: b.progress.step,
    status: buildStatusText(b, { blocked: names.blocker(jobIdOf(b.record)), busyWith: busy }),
    stalled: b.state !== 'working' && b.state !== 'built',
    materials: materialsOf(b),
  }));
}

/** Has what the news of `entry` tells of come to its end since? The module is
 *  joined to its door there, or off it. */
function isOver(n: BuildNews, entry: AtlasEntry): boolean {
  if (n.doorId === undefined) return false;
  const joined = entry.doors[n.doorId]?.targetRoomId === n.roomId;
  return n.kind === 'new' ? joined : !joined;
}

/** The jobs at the station's other modules, by the module's name. */
export function rowsElsewhere(atlas: Record<string, AtlasEntry>, hereId: string, now: number): BuildRow[] {
  return [...atlasComponent(atlas, hereId)]
    .filter((id) => id !== hereId && Object.prototype.hasOwnProperty.call(atlas, id))
    .map((id) => atlas[id])
    .sort((a, b) => a.name.localeCompare(b.name) || (a.roomId < b.roomId ? -1 : 1))
    .flatMap((entry) => movedOn(entry.builds ?? [], now)
      .filter((n) => !isOver(n, entry))
      .map((n, i) => {
        const { progress, percent, stalled, status } = readNews(n, entry.name, now);
        return {
          job: `${n.kind}:${n.roomId}:${i}`, kind: n.kind, name: nameOf(n), where: `${n.kind === 'new' ? 'FROM' : 'AT'} ${entry.name.toUpperCase()}`, percent,
          steps: n.steps.map((_, i) => stepName(n.kind, i)), now: progress.step, status, stalled, materials: [],
        };
      }));
}

/** What the module has to build with. */
export function stockOf(room: Pick<RoomBuilds, 'robots' | 'stock'>): string[] {
  const n = room.robots.length;
  return [
    `${n || 'NO'} CONSTRUCTION ROBOT${n === 1 ? '' : 'S'}`,
    ...MATERIALS.map((m) => `${m.many.toUpperCase()} ${room.stock[m.kind]}`),
  ];
}

// ── The tube ─────────────────────────────────────────────────────────────────

/** What the window last listed, for the tube. */
let listed: { here: BuildRow[]; elsewhere: BuildRow[] } = { here: [], elsewhere: [] };

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** BUILD on the desk's tube in the room. */
export function paintBuildOnTube(ctx: CrtScreenSurface, rect: Rect): void {
  paintBuildRows(ctx, rect, [...listed.here, ...listed.elsewhere]);
}

/** As many of the builds as fit in `rect`, each with how far it is. */
export function paintBuildRows(ctx: CrtScreenSurface, rect: Rect, rows: readonly Pick<BuildRow, 'name' | 'percent' | 'stalled'>[]): void {
  const x = rect.x + 5;
  const w = rect.w - 10;
  if (rows.length === 0) {
    drawPixelText(ctx, 'NOTHING BEING BUILT', x, rect.y + 6, AMBER.white);
    drawPixelText(ctx, "START AT A FREE DOOR'S", x, rect.y + 22, AMBER.mid);
    drawPixelText(ctx, 'COMPUTER', x, rect.y + 32, AMBER.mid);
    return;
  }
  const ROW = 24;
  const fits = Math.floor((rect.h - 6) / ROW);
  rows.slice(0, fits).forEach((r, i) => {
    const y = rect.y + 4 + i * ROW;
    const percent = `${r.percent}%`;
    const end = w - pixelTextWidth(percent);
    drawPixelText(ctx, fitPixelText(r.name.toUpperCase(), Math.floor((end - 4) / PIXEL_ADVANCE)), x, y, AMBER.white);
    drawPixelText(ctx, percent, x + end, y, r.stalled ? AMBER.mid : AMBER.hot);
    ctx.fillStyle = AMBER.dim;
    ctx.fillRect(x, y + 12, w, 6);
    ctx.fillStyle = r.stalled ? AMBER.mid : AMBER.hot;
    ctx.fillRect(x + 1, y + 13, Math.round(((w - 2) * r.percent) / 100), 4);
  });
}

// ── The window ───────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-build-styles';
const CSS = `
.crtb { display: flex; flex-direction: column; gap: 14px; outline: none; }
.crtb-h { color: ${AMBER.white}; font-size: 24px; }
.crtb-h:not(:first-child) { margin-top: 10px; }
.crtb-card { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px 14px; border: 2px solid ${AMBER.dim}; }
.crtb-top { display: flex; flex-wrap: wrap; gap: 4px 18px; }
.crtb-top b { color: ${AMBER.white}; font-weight: normal; }
.crtb-top b:last-child { margin-left: auto; }
.crtb-bar { height: 18px; padding: 3px; border: 2px solid ${AMBER.mid}; }
.crtb-bar i { display: block; height: 100%; background: repeating-linear-gradient(90deg, ${AMBER.hot} 0 8px, transparent 8px 10px); }
.crtb-card.stalled .crtb-bar i { opacity: 0.55; }
.crtb-steps, .crtb-parts { display: flex; flex-wrap: wrap; gap: 6px 22px; color: ${AMBER.mid}; }
.crtb-steps .done { color: ${AMBER.hot}; }
.crtb-steps .now { color: ${AMBER.white}; }
.crtb-card .crtd-btn { align-self: flex-start; }
.crtb-line { line-height: 1.4; }
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function write(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/** `texts` as the children of `into`, one each. */
function writeAll(into: HTMLElement, texts: readonly string[]): void {
  while (into.childElementCount > texts.length) into.lastElementChild!.remove();
  while (into.childElementCount < texts.length) into.append(el('span'));
  texts.forEach((text, i) => write(into.children[i] as HTMLElement, text));
}

/** A build's card: made once, then only what changes on it is written, so
 *  its button stays the one under the pointer. */
interface Card {
  box: HTMLDivElement;
  show(row: BuildRow, mayCancel: boolean): void;
}

function makeCard(cancel: () => void, armed: () => boolean): Card {
  const box = el('div', 'crtb-card');
  const top = el('div', 'crtb-top');
  const name = el('b');
  const where = el('span', 'crtd-dim');
  const percent = el('b');
  top.append(name, where, percent);
  const bar = el('div', 'crtb-bar');
  const fill = el('i');
  bar.append(fill);
  const steps = el('div', 'crtb-steps');
  const status = el('div', 'crtb-line');
  const materials = el('div', 'crtb-parts');
  const btn = el('button', 'crtd-btn');
  btn.type = 'button';
  btn.addEventListener('click', cancel);
  box.append(top, bar, steps, status, materials, btn);
  return {
    box,
    show(row, mayCancel) {
      write(name, row.name);
      write(where, row.where);
      write(percent, `${row.percent}%`);
      fill.style.width = `${row.percent}%`;
      box.classList.toggle('stalled', row.stalled);
      const state = row.steps.map((_, i) => (i < row.now ? 'done' : i === row.now ? 'now' : ''));
      writeAll(steps, row.steps.map((step, i) => `${{ done: '✓', now: '▸', '': '·' }[state[i]]} ${step}`));
      state.forEach((s, i) => { steps.children[i].className = s; });
      write(status, row.status);
      writeAll(materials, row.materials);
      materials.hidden = row.materials.length === 0;
      btn.hidden = !mayCancel;
      write(btn, armed() ? CANCEL_WORDS[row.kind].sure : `✕ ${CANCEL_WORDS[row.kind].press}`);
    },
  };
}

export function mountCrtBuild(host: HTMLElement, deps: CrtBuildDeps): CrtBuildApp {
  ensureStyles();
  const wrap = el('div', 'crtb');
  // Focus lands here when a build's card goes from under it, so the arrows
  // still walk the terminal's buttons.
  wrap.tabIndex = -1;
  const here = el('div', 'crtb');
  const hereNone = el('div', 'crtb-line');
  const away = el('div', 'crtb');
  const awayNone = el('div', 'crtb-line', 'Nothing known of there.');
  const stock = el('div', 'crtb-parts');
  // The builds first: the monitor in the room shows only a few lines.
  wrap.append(
    el('div', 'crtb-h', 'THIS MODULE'), hereNone, here,
    el('div', 'crtb-h', 'OTHER MODULES'), awayNone, away,
    el('div', 'crtb-h', 'TO BUILD WITH HERE'), stock,
  );
  host.append(wrap);

  /** The job whose CANCEL was pressed once. */
  let armed: string | null = null;
  const cards = new Map<string, Card>();

  const cancel = (job: string) => {
    if (armed === job) {
      armed = null;
      deps.desk?.cancelBuild(job);
    } else armed = job;
    refresh();
  };

  const list = (into: HTMLElement, rows: readonly BuildRow[], mine: boolean) => {
    for (const row of rows) {
      const key = `${mine ? 'here' : 'away'}:${row.job}`;
      let card = cards.get(key);
      if (!card) {
        card = makeCard(() => cancel(row.job), () => armed === row.job);
        cards.set(key, card);
      }
      if (card.box.parentElement !== into) into.append(card.box);
      card.show(row, mine && deps.desk?.mayCancelBuild(row.job) === true);
    }
  };

  function refresh(): void {
    const room = readRoomBuilds();
    listed = {
      here: rowsHere(room, { door: doorDisplayName, end: endName, blocker: (job) => deps.desk?.buildBlocker(job) ?? null }),
      elsewhere: rowsElsewhere(readAtlas(), deps.roomId(), Date.now()),
    };
    const keep = new Set([...listed.here.map((r) => `here:${r.job}`), ...listed.elsewhere.map((r) => `away:${r.job}`)]);
    for (const [key, card] of cards) {
      if (keep.has(key)) continue;
      if (card.box.contains(document.activeElement)) wrap.focus({ preventScroll: true });
      card.box.remove();
      cards.delete(key);
    }
    writeAll(stock, stockOf(room));
    list(here, listed.here, true);
    list(away, listed.elsewhere, false);
    const none = 'Nothing is being built here.';
    write(hereNone, listed.elsewhere.length > 0 ? none : `${none} Start at a free door's computer.`);
    hereNone.hidden = listed.here.length > 0;
    awayNone.hidden = listed.elsewhere.length > 0;
    deps.onPicture();
  }

  refresh();
  const timer = setInterval(refresh, 1000);

  return {
    escape() {
      if (armed === null) return false;
      armed = null;
      refresh();
      return true;
    },
    unmount() {
      clearInterval(timer);
      wrap.remove();
    },
  };
}
