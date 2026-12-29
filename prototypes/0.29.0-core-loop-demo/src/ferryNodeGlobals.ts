/**
 * 🚏🦀 What a browser has and a bare JS engine (the background program's
 * QuickJS, ferryNodeEntry.ts) has not: the few names the ferry code and Yjs
 * read as they load or run. Imported first by the entry, and only by it.
 *
 * There is ONE clock, the background program's: `Date.now`, and the timers,
 * which go off when it says so (`setTime`, `runTimers`). Nothing here reaches a
 * network, a file or a screen; `localStorage` is a map in memory, which is
 * how the code keeps what it reads of a room (the station atlas, the
 * stations and their moves) for the life of the context.
 */

const g = globalThis as unknown as Record<string, unknown>;

/** Give the engine `name` where it has none. */
const lacks = (name: string, make: () => unknown): void => {
  if (typeof g[name] === 'undefined') g[name] = make();
};

// ── Time ─────────────────────────────────────────────────────────────────────

let nowMs = 0;
let lastTimer = 0;
const timers = new Map<number, { at: number; fn: () => void }>();

/** It is `ms` now. */
export function setTime(ms: number): void {
  nowMs = ms;
}

/** The timers due by now go off, in the order they were due. */
export function runTimers(): void {
  const due = [...timers].filter(([, t]) => t.at <= nowMs).sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
  for (const [id, t] of due) if (timers.delete(id)) t.fn();
}

/** Time is the background program's from here on, whatever the engine has. */
export function takeTime(): void {
  Date.now = () => nowMs;
  g.setTimeout = (fn: () => void, ms = 0): number => {
    timers.set(++lastTimer, { at: nowMs + Math.max(0, ms), fn });
    return lastTimer;
  };
  g.clearTimeout = (id: number): void => { timers.delete(id); };
}

// ── Text and bytes ───────────────────────────────────────────────────────────

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** `atob`: throws, as a browser's does, at what is no base64. */
function decodeBase64(text: string): string {
  let s = text.replace(/[\t\n\f\r ]/g, '');
  if (s.length % 4 === 0) s = s.replace(/={1,2}$/, '');
  if (s.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(s)) throw new Error('atob: not base64');
  let out = '';
  let bits = 0;
  let held = 0;
  for (const c of s) {
    held = (held << 6) | LETTERS.indexOf(c);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode(held >> bits);
      held &= (1 << bits) - 1;
    }
  }
  return out;
}

/** `btoa`: likewise at a character past Latin-1. */
function encodeBase64(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 3) {
    const [a, b, c] = [text.charCodeAt(i), text.charCodeAt(i + 1), text.charCodeAt(i + 2)];
    if (a > 0xff || b > 0xff || c > 0xff) throw new Error('btoa: not Latin-1');
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += LETTERS[n >> 18] + LETTERS[(n >> 12) & 63]
      + (i + 1 < text.length ? LETTERS[(n >> 6) & 63] : '=') + (i + 2 < text.length ? LETTERS[n & 63] : '=');
  }
  return out;
}

/** UTF-8, a lone surrogate as U+FFFD (as TextEncoder has it). */
function utf8Of(text: string): Uint8Array {
  const out: number[] = [];
  for (const c of text) {
    let p = c.codePointAt(0)!;
    if (p >= 0xd800 && p <= 0xdfff) p = 0xfffd;
    if (p < 0x80) out.push(p);
    else if (p < 0x800) out.push(0xc0 | (p >> 6), 0x80 | (p & 63));
    else if (p < 0x10000) out.push(0xe0 | (p >> 12), 0x80 | ((p >> 6) & 63), 0x80 | (p & 63));
    else out.push(0xf0 | (p >> 18), 0x80 | ((p >> 12) & 63), 0x80 | ((p >> 6) & 63), 0x80 | (p & 63));
  }
  return Uint8Array.from(out);
}

// (No TextDecoder: Yjs reads text its own way where there is none.)
lacks('TextEncoder', () => class { encode(text = ''): Uint8Array { return utf8Of(String(text)); } });
lacks('atob', () => decodeBase64);
lacks('btoa', () => encodeBase64);

/** `new URL(text).searchParams.get(name)`, all that the links of the game are
 *  read by: what has no scheme is no URL, and a name's first value counts. */
lacks('URL', () => class {
  readonly searchParams: { get(name: string): string | null };
  constructor(readonly href: string) {
    const parts = /^[A-Za-z][A-Za-z0-9+.-]*:[^?#]*(?:\?([^#]*))?/.exec(String(href).trim());
    if (!parts) throw new TypeError('URL: no scheme');
    const read = (s: string): string => {
      try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; }
    };
    const pairs = (parts[1] ?? '').split('&').filter(Boolean).map((p): [string, string] => {
      const eq = p.indexOf('=');
      return eq < 0 ? [read(p), ''] : [read(p.slice(0, eq)), read(p.slice(eq + 1))];
    });
    this.searchParams = { get: (name) => pairs.find(([k]) => k === name)?.[1] ?? null };
  }
});

// ── The rest ─────────────────────────────────────────────────────────────────

/** Only for the ids Yjs gives a copy of a room, which never leave it. */
lacks('crypto', () => ({
  getRandomValues: <T extends Uint8Array | Uint32Array>(into: T): T => {
    for (let i = 0; i < into.length; i++) into[i] = Math.floor(Math.random() * 2 ** 32);
    return into;
  },
}));

lacks('localStorage', () => {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => { kept.set(key, String(value)); },
    removeItem: (key: string) => { kept.delete(key); },
  };
});

/** What the code said on its console since the last look: the background
 *  program writes it into its log. */
const said: string[] = [];
const MAX_SAID = 20;
export const takeSaid = (): string[] => said.splice(0);
lacks('console', () => {
  const say = (...what: unknown[]): void => {
    if (said.length >= MAX_SAID) return;
    said.push(what.map((w) => (w instanceof Error ? `${w.message}` : typeof w === 'string' ? w : JSON.stringify(w) ?? String(w))).join(' ').slice(0, 300));
  };
  return { warn: say, error: say, log: () => undefined, info: () => undefined, debug: () => undefined };
});
