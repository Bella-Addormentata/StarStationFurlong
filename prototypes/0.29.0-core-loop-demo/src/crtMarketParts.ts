/**
 * 🧩 What the pages of the MARKET app are made of (crtMarketApp.ts, crtMarketPrices.ts, crtMarketJobs.ts):
 * elements, buttons, and lists that keep each line for as long as what it is about is there.
 */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export function button(text: string, press: () => void, cls = 'crtd-btn'): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', press);
  return b;
}

export const line = (...of: Array<HTMLElement | null>): HTMLDivElement => {
  const row = el('div', 'crtk-row');
  row.append(...of.filter((one) => one !== null));
  return row;
};

export function write(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/** One line of a list, made once, then only what changes on it is written: so a button stays the one
 *  under the pointer, and the keys stay where they are. */
export interface Line<T> {
  box: HTMLElement;
  show(of: T): void;
}

/** A list of such lines, by what each is about. */
export function listOf<T>(keyOf: (of: T) => string, make: (of: T) => Line<T>): { box: HTMLDivElement; show(all: readonly T[]): void } {
  const box = el('div', 'crtk-list');
  const lines = new Map<string, Line<T>>();
  return {
    box,
    show(all) {
      const keep = new Set(all.map(keyOf));
      for (const [key, one] of lines) {
        if (keep.has(key)) continue;
        one.box.remove();
        lines.delete(key);
      }
      all.forEach((of, i) => {
        const one = lines.get(keyOf(of)) ?? make(of);
        lines.set(keyOf(of), one);
        one.show(of);
        if (box.children[i] !== one.box) box.insertBefore(one.box, box.children[i] ?? null);
      });
    },
  };
}

/** A button that steps through some words, as SHOW does on a small monitor. */
export function stepper<T extends string>(all: readonly T[], words: Record<T, string>, now: () => T, pick: (one: T) => void): { box: HTMLButtonElement; show(): void } {
  const box = button('', () => pick(all[(all.indexOf(now()) + 1) % all.length]));
  return { box, show: () => write(box, `${words[now()]} ▸`) };
}

/** Some buttons, of which one is on. */
export function choiceOf<T>(all: readonly T[], words: (one: T) => string, now: () => T | null, pick: (one: T) => void): { box: HTMLDivElement; show(): void } {
  const buttons = all.map((one) => ({ one, b: button(words(one), () => pick(one)) }));
  return { box: line(...buttons.map(({ b }) => b)), show: () => buttons.forEach(({ one, b }) => { b.classList.toggle('on', now() === one); write(b, words(one)); }) };
}

/** A number to fill in, and a button before it that the arrow keys find: it puts the cursor in there. */
export function numberField(name: string, now: () => string, type: (text: string) => void, { mode = 'numeric', most = 9 } = {}): { label: HTMLButtonElement; input: HTMLInputElement; show(): void } {
  const [input, label] = [el('input'), button(name, () => { input.focus(); input.select(); })];
  input.inputMode = mode;
  input.maxLength = most;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', name);
  input.addEventListener('input', () => type(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    label.focus({ preventScroll: true });
  });
  return { label, input, show: () => { if (input.value !== now()) input.value = now(); } };
}

/** Some facts, each with what it is about before it. */
export function factsOf(): { box: HTMLDivElement; show(rows: ReadonlyArray<readonly [string, string]>): void } {
  const box = el('div', 'crtk-facts');
  return {
    box,
    show(rows) {
      while (box.childElementCount > 2 * rows.length) box.lastElementChild!.remove();
      while (box.childElementCount < 2 * rows.length) box.append(el('span'));
      rows.flat().forEach((text, i) => write(box.children[i] as HTMLElement, text));
    },
  };
}

/** A page: its boxes, and what to write on them anew each time. */
export interface Page {
  box: HTMLElement;
  show(): void;
}
