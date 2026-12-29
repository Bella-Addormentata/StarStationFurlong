/**
 * 🧩 What the pages of the MARKET app are made of (crtMarketApp.ts, crtMarketPrices.ts): elements, buttons,
 * and lists that keep each line for as long as what it is about is there.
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

/** A page: its boxes, and what to write on them anew each time. */
export interface Page {
  box: HTMLElement;
  show(): void;
}
