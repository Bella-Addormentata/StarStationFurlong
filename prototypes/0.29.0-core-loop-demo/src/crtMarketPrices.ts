/**
 * 📈 PRICES, behind the little chart icon of the MARKET app (crtMarketApp.ts): what a good went for so
 * far in another one, a dot for each sale, and the last of them in a list. The sales are lines on the
 * market's board (marketSales.ts), told by the sellers' games. (📜 What shares of a company went for is on Chia:
 * crtMarketShares.ts has the page for that.)
 *
 * Pinned by crtMarketPrices.test.ts.
 */

import { AMBER } from './crtDeskScreen';
import { button, el, line, listOf, write, type Page } from './crtMarketParts';
import type { GoodKind } from './market';
import { boardState, boardUnread, salesOf, wentFor } from './marketBoard';
import { agoWords, amount, codeOf } from './marketList';
import { dotsOf, type Dot } from './marketSales';

// ── What there is to draw ────────────────────────────────────────────────────

export interface Chart {
  /** The price is for so many units of the good: as many as make it a number of 1 and up, as a rule. */
  per: number;
  /** The lines across, from the lowest to the highest. */
  ticks: number[];
  /** Where each sale is: from the first (0) to now (1), and from the lowest line (0) to the highest. */
  points: Array<{ dot: Dot; x: number; y: number }>;
  /** Half of the sales went for less than that, and half for more. */
  middle: number;
}

/** A price can be for so many units of a good. */
const PERS: readonly number[] = [1, 10, 100, 1000];

/** The chart of these sales, the newest first; null without any. */
export function chartOf(dots: readonly Dot[], now: number, pers = PERS): Chart | null {
  if (dots.length === 0) return null;
  const sorted = dots.map(({ each }) => each).sort((one, other) => one - other);
  const half = sorted.length >> 1;
  const middle = sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
  const per = pers.find((n) => middle * n >= 1) ?? pers[pers.length - 1];
  const ticks = ticksOf(sorted[0] * per, sorted[sorted.length - 1] * per);
  const [low, high, first] = [ticks[0], ticks[ticks.length - 1], dots[dots.length - 1].at];
  return {
    per, ticks, middle: middle * per,
    points: dots.map((dot) => ({ dot, x: now > first ? (dot.at - first) / (now - first) : 1, y: (dot.each * per - low) / (high - low) })),
  };
}

/** Round numbers around these two, three to six of them. */
export function ticksOf(low: number, high: number): number[] {
  // (All of them went for the same: that is in the middle.)
  if (low === high) return [0, low, 2 * low];
  const rough = (high - low) / 3;
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= rough * 0.999)!;
  const [first, last] = [Math.floor(low / step + 1e-9), Math.ceil(high / step - 1e-9)];
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

/** "0.25", "12.5", "1,400": as exact as one can read it. */
export function figure(n: number): string {
  const digits = n >= 100 ? 0 : n >= 10 ? 1 : n >= 1 ? 2 : Math.min(6, 1 - Math.floor(Math.log10(Math.max(n, 1e-6))));
  return n === 0 ? '0' : n.toLocaleString('en-US', { maximumFractionDigits: digits });
}

// ── The page ─────────────────────────────────────────────────────────────────

export const PRICES_CSS = `
.crtk-good { display: flex; align-items: stretch; border-top: 2px solid ${AMBER.dim}; }
.crtk-good .crtk-item { flex: 1; min-width: 0; border-top: 0; }
.crtk-past { display: inline-flex; align-items: center; gap: 7px; font: inherit; cursor: pointer; }
.crtk-past svg { width: 1.15em; height: 1em; flex: none; fill: none; stroke: currentColor; stroke-width: 2; shape-rendering: crispEdges; }
.crtk-past:not(.crtd-btn) { padding: 4px 9px; color: ${AMBER.hot}; background: none; border: 0; }
.crtk-past:not(.crtd-btn):hover, .crtk-past:not(.crtd-btn):focus-visible { background: ${AMBER.hot}; color: ${AMBER.black}; outline: none; }
.crtk-chart { position: relative; height: 112px; margin: 10px 14px 4px 4.2em; border-left: 2px solid ${AMBER.mid}; }
.crtk-tick { position: absolute; left: 0; right: 0; height: 0; border-top: 1px solid ${AMBER.dim}; }
.crtk-tick span { position: absolute; right: 100%; padding-right: 8px; transform: translateY(-50%); white-space: nowrap; color: ${AMBER.mid}; }
/* (What the pointer finds is larger than the dot.) */
.crtk-dot { position: absolute; width: 24px; height: 24px; margin: -12px; border-radius: 50%; }
.crtk-dot::after { content: ''; position: absolute; inset: 7px; border-radius: 50%; background: ${AMBER.hot}; border: 1px solid ${AMBER.black}; }
.crtk-dot.on { z-index: 1; }
.crtk-dot.on::after { inset: 5px; background: ${AMBER.white}; }
.crtk-times { display: flex; justify-content: space-between; margin: 0 14px 0 4.2em; color: ${AMBER.mid}; }
`;

/** A line that goes up and down, between two axes. */
export function chartIcon(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 18 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M2 1V14H17M5 11L8 7L11 9L16 3');
  svg.append(path);
  return svg;
}

/** So many of the last sales are in the list, and with each MORE. */
const SHOWN = 10;

/** What is said of some sales: what went for what, and what the prices are that the chart shows. */
export interface SaleWords {
  deal: (dot: Dot) => string;
  unit: (per: number) => string;
}
/** The chart of some sales, and the last of them in a list. */
export interface SalesPart {
  boxes: HTMLElement[];
  /** (The newest first.) Says whether there is anything on it. */
  show(all: readonly Dot[], words: SaleWords, now: number): boolean;
  /** Other sales come next. */
  clear(): void;
}
export function salesPart(refresh: () => void, pers = PERS): SalesPart {
  let shown = SHOWN;
  /** The sale that the pointer is on, or was last. */
  let on = '';
  let dealOf: SaleWords['deal'] = () => '';
  const [unit, chart, times, first, say, last] = [el('div', 'crtk-line'), el('div', 'crtk-chart'), el('div', 'crtk-times'), el('span'), el('div', 'crtk-say'), el('div', 'crtk-line')];
  times.append(first, el('span', '', 'NOW'));
  const ticks = listOf((n: number) => String(n), () => {
    const [tick, words] = [el('div', 'crtk-tick'), el('span')];
    tick.append(words);
    return { box: tick, show: (n) => write(words, figure(n)) };
  });
  const dots = listOf(({ dot }: Chart['points'][number]) => dot.key, ({ dot: { key } }) => {
    const mark = el('div', 'crtk-dot');
    mark.addEventListener('pointerenter', () => {
      on = key;
      refresh();
    });
    return {
      box: mark,
      show({ x, y }) {
        Object.assign(mark.style, { left: `${100 * x}%`, bottom: `${100 * y}%` });
        mark.classList.toggle('on', key === on);
      },
    };
  });
  for (const { box: all } of [ticks, dots]) all.className = '';
  chart.append(ticks.box, dots.box);
  chart.setAttribute('aria-hidden', 'true');

  const list = listOf((dot: Dot) => dot.key, () => {
    const [row, deal, when] = [el('div', 'crtk-item'), el('b'), el('span', 'sub')];
    row.append(deal, when);
    return {
      box: row,
      show(dot) {
        write(deal, dealOf(dot));
        write(when, agoWords(dot.at, Date.now()));
      },
    };
  });
  const more = button('MORE ▾', () => {
    shown += SHOWN;
    refresh();
  });
  return {
    boxes: [unit, chart, times, say, last, list.box, more],
    clear: () => void ([shown, on] = [SHOWN, '']),
    show(all, words, now) {
      dealOf = words.deal;
      const drawn = chartOf(all, now, pers);
      for (const one of [unit, chart, times, say, last]) one.hidden = !drawn;
      more.hidden = all.length <= shown;
      list.show(all.slice(0, shown));
      if (!drawn) return false;
      const at = all.find(({ key }) => key === on) ?? all[0];
      on = at.key;
      write(unit, words.unit(drawn.per));
      ticks.show(drawn.ticks);
      drawn.ticks.forEach((_, i) => { (ticks.box.children[i] as HTMLElement).style.bottom = `${(100 * i) / (drawn.ticks.length - 1)}%`; });
      dots.show(drawn.points);
      write(first, agoWords(all[all.length - 1].at, now));
      write(say, `${dealOf(at)}, WHICH IS ${figure(at.each * drawn.per)} · ${agoWords(at.at, now)}`);
      write(last, all.length === 1 ? 'THE ONLY SALE SO FAR.' : `${all.length} SALES. HALF OF THEM WENT FOR ${figure(drawn.middle)} OR LESS.`);
      return true;
    },
  };
}

export function pricesPage({ good, against }: { good: GoodKind; against: GoodKind | null }, back: () => void, refresh: () => void): Page {
  const box = el('div', 'crtk');
  /** What they picked, or what the good went for the most often. */
  let picked = against;
  const inWhat = (): GoodKind | null => picked ?? wentFor(good)[0] ?? null;
  const sales = salesPart(refresh);
  const others = listOf((kind: GoodKind) => kind, (kind) => {
    const b = button(codeOf(kind), () => {
      picked = kind;
      sales.clear();
      refresh();
    });
    return { box: b, show: () => b.classList.toggle('on', kind === inWhat()) };
  });
  others.box.className = 'crtk-row';
  const none = el('div', 'crtk-line');
  box.append(line(button('◂ BACK', back), el('div', 'crtk-head', `${codeOf(good)}: PAST PRICES`)), others.box, ...sales.boxes, none);
  return {
    box,
    show() {
      const [now, other] = [Date.now(), inWhat()];
      const choice = [...new Set([...(picked ? [picked] : []), ...wentFor(good)])].sort();
      others.show(choice);
      others.box.hidden = choice.length < 2; // (Else the line above the chart says it all.)
      const isDrawn = sales.show(other ? dotsOf(salesOf(good, other), good, other, now) : [], {
        deal: ({ units, cost }) => `${amount(units, good)} FOR ${amount(cost, other!)}`,
        unit: (per) => `${codeOf(other!)} FOR EACH ${per === 1 ? codeOf(good) : amount(per, good)}`,
      }, now);
      if (boardState() !== 'live') write(none, '');
      else if (isDrawn) write(none, 'THAT IS WHAT THE SELLERS SAY. ANYBODY CAN MAKE UP A SALE, SO LOOK AT MORE THAN ONE.');
      else write(none, boardUnread() > 0 ? '' : other ? `NOBODY HAS TOLD OF A SALE OF ${codeOf(good)} FOR ${codeOf(other)} YET.` : `NOBODY HAS TOLD OF A SALE OF ${codeOf(good)} YET.`);
    },
  };
}
