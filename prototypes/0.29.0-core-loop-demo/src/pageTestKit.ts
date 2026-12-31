/**
 * 🧪🖥️ For the tests of pages that are made of elements (crtMarketParts.ts), without a browser: as much of a document as
 * those need, and a player who reads what is on such a page, presses its buttons and fills in its fields. How it looks is
 * for a browser to show. No app code imports it.
 */

import { vi } from 'vitest';

type Node_ = FakeElement | string;

export class FakeElement {
  private nodes: Node_[] = [];
  parentElement: FakeElement | null = null;
  hidden = false;
  disabled = false;
  className = '';
  value = '';
  readonly style: Record<string, string> = {};
  private readonly attributes = new Map<string, string>();
  private readonly hears = new Map<string, ((event: object) => void)[]>();
  constructor(readonly tagName: string) {}

  get children(): FakeElement[] {
    return this.nodes.filter((node) => typeof node !== 'string');
  }
  get childElementCount(): number {
    return this.children.length;
  }
  get lastElementChild(): FakeElement | null {
    return this.children.at(-1) ?? null;
  }
  get textContent(): string {
    return this.nodes.map((node) => (typeof node === 'string' ? node : node.textContent)).join('');
  }
  set textContent(text: string) {
    this.replaceChildren(...(text ? [text] : []));
  }
  append = (...nodes: Node_[]): void => this.put(this.nodes.length, nodes);
  appendChild = (node: FakeElement): void => this.append(node);
  prepend = (...nodes: Node_[]): void => this.put(0, nodes);
  insertBefore(node: FakeElement, before: FakeElement | null): void {
    node.remove();
    this.put(before ? this.nodes.indexOf(before) : this.nodes.length, [node]);
  }
  private put(at: number, nodes: Node_[]): void {
    for (const node of nodes) if (typeof node !== 'string') {
      node.remove();
      node.parentElement = this;
    }
    this.nodes.splice(at, 0, ...nodes);
  }
  replaceChildren(...nodes: Node_[]): void {
    for (const child of this.children) child.remove();
    this.nodes = [];
    this.append(...nodes);
  }
  remove(): void {
    if (this.parentElement) this.parentElement.nodes = this.parentElement.nodes.filter((node) => node !== this);
    this.parentElement = null;
  }
  contains(other: FakeElement | null): boolean {
    return other === this || (!!other && this.contains(other.parentElement));
  }

  readonly classList = {
    contains: (name: string): boolean => this.className.split(' ').includes(name),
    toggle: (name: string, on = !this.classList.contains(name)): void => { this.className = [...this.className.split(' ').filter((one) => one && one !== name), ...(on ? [name] : [])].join(' '); },
    add: (name: string): void => this.classList.toggle(name, true),
    remove: (name: string): void => this.classList.toggle(name, false),
  };
  setAttribute = (name: string, value: string): void => void this.attributes.set(name, value);
  getAttribute = (name: string): string | null => this.attributes.get(name) ?? null;
  addEventListener = (name: string, hear: (event: object) => void): void => void this.hears.set(name, [...(this.hears.get(name) ?? []), hear]);
  happens = (name: string, event: object = {}): void => this.hears.get(name)?.forEach((hear) => hear(event));
  focus = (): void => {};
  select = (): void => {};
  scrollIntoView(): void {}

  /** It, and all that is in it, as far as one can see that. */
  *shown(): Generator<FakeElement> {
    if (this.hidden) return;
    yield this;
    for (const child of this.children) yield* child.shown();
  }
}

/** From now on the pages are made of these. (vi.unstubAllGlobals ends it.) */
export function beginPages(): void {
  vi.stubGlobal('document', {
    activeElement: null, head: new FakeElement('head'), getElementById: () => null,
    createElement: (tag: string) => new FakeElement(tag), createElementNS: (_: string, tag: string) => new FakeElement(tag),
  });
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16));
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
}

/** Somebody before such a page. */
export class Reader {
  constructor(readonly page = new FakeElement('div')) {}
  /** What is on it, one text after the other. (What is on a button is one.) */
  text(): string {
    const texts = (one: FakeElement): string[] => (one.hidden ? [] : one.childElementCount && one.tagName !== 'button' ? one.children.flatMap(texts) : [one.textContent]);
    return texts(this.page).filter(Boolean).join(' / ');
  }
  /** Its buttons that can be pressed, by what is on them. */
  buttons = (): string[] => this.all('button').filter(({ disabled }) => !disabled).map(nameOf);
  private all = (tag: string): FakeElement[] => [...this.page.shown()].filter(({ tagName }) => tagName === tag);
  /** The first button whose words begin so. */
  press(words: string): void {
    const button = this.all('button').find((one) => nameOf(one).startsWith(words));
    if (!button || button.disabled) throw new Error(`no ${words}${button ? ' to press' : ''} on: ${this.text()}`);
    button.happens('click');
  }
  /** Fill something in. */
  type(name: string, value: string): void {
    const field = this.all('input').find((one) => one.getAttribute('aria-label') === name);
    if (!field) throw new Error(`no field ${name} on: ${this.text()}`);
    field.value = value;
    field.happens('input');
  }
}
const nameOf = (one: FakeElement): string => one.textContent || one.getAttribute('aria-label') || '';
