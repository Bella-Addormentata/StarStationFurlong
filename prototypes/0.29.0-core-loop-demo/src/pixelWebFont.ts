/**
 * 👾 SSF Pixel as a web font: a TrueType file built at runtime from the
 * glyph bitmaps in pixelFont.ts, so DOM text on the retro desk's screen comes
 * out in the same big square pixels as the in-world CRT. Nothing is fetched
 * and no font file lives in the repository: the squares are the font.
 *
 * Units: a pixel is 100 font units, 1000 to the em, so at `font-size: 10px`
 * one font pixel is one CSS pixel and at 20px it is two. The line is the em
 * (ascent 800, descent 200, no gap), so `line-height: normal` is the font
 * size and rows of text stack on the pixel grid.
 *
 * Outlines: each glyph is its lit pixels merged into rectangles (runs along a
 * row, stacked down the rows while the run stays the same), every one wound
 * clockwise. Rectangles only ever touch, never overlap.
 */

import {
  PIXEL_ADVANCE,
  PIXEL_ASCENT,
  PIXEL_CAP,
  PIXEL_DESCENT,
  pixelFontChars,
  pixelGlyph,
  type PixelGlyph,
} from './pixelFont';

/** The CSS font-family name the desk's styles ask for. */
export const PIXEL_FONT_FAMILY = 'SSF Pixel';

const UNIT = 100;
const UPEM = 1000;
const ASCENT = PIXEL_ASCENT * UNIT;
const DESCENT = PIXEL_DESCENT * UNIT;
const ADVANCE = PIXEL_ADVANCE * UNIT;

/** A rectangle of ink in font units, y up from the baseline. */
interface InkRect { x0: number; y0: number; x1: number; y1: number }

/** Merge a glyph's lit pixels into rectangles (font units, y up). */
export function glyphRects(g: PixelGlyph): InkRect[] {
  // Runs per row: [start, end) columns.
  const runs = g.rows.map((row) => {
    const out: Array<[number, number]> = [];
    let c = 0;
    while (c < row.length) {
      if (!row[c]) { c++; continue; }
      let e = c;
      while (e < row.length && row[e]) e++;
      out.push([c, e]);
      c = e;
    }
    return out;
  });
  const rects: InkRect[] = [];
  const used = runs.map((r) => r.map(() => false));
  for (let r = 0; r < runs.length; r++) {
    for (let i = 0; i < runs[r]!.length; i++) {
      if (used[r]![i]) continue;
      const [c0, c1] = runs[r]![i]!;
      // Stack down while the next row has exactly this run.
      let bottom = r;
      for (;;) {
        const next = bottom + 1;
        if (next >= runs.length) break;
        const j = runs[next]!.findIndex(([a, b], k) => a === c0 && b === c1 && !used[next]![k]);
        if (j < 0) break;
        used[next]![j] = true;
        bottom = next;
      }
      used[r]![i] = true;
      // Row r's top edge is (PIXEL_CAP - r) pixels above the baseline.
      rects.push({
        x0: c0 * UNIT,
        x1: c1 * UNIT,
        y1: (PIXEL_CAP - r) * UNIT,
        y0: (PIXEL_CAP - bottom - 1) * UNIT,
      });
    }
  }
  return rects;
}

// ── Byte writer ──────────────────────────────────────────────────────────────

class Bytes {
  private buf: number[] = [];
  get length(): number { return this.buf.length; }
  u8(v: number): this { this.buf.push(v & 0xff); return this; }
  u16(v: number): this { return this.u8(v >> 8).u8(v); }
  i16(v: number): this { return this.u16(v < 0 ? v + 0x10000 : v); }
  u32(v: number): this { return this.u16(Math.floor(v / 0x10000) & 0xffff).u16(v & 0xffff); }
  tag(s: string): this { for (let i = 0; i < 4; i++) this.u8(s.charCodeAt(i)); return this; }
  bytes(b: Uint8Array | number[]): this { for (const v of b) this.u8(v); return this; }
  zeros(n: number): this { for (let i = 0; i < n; i++) this.u8(0); return this; }
  pad4(): this { while (this.buf.length % 4) this.u8(0); return this; }
  done(): Uint8Array { return Uint8Array.from(this.buf); }
}

function checksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const word = ((data[i] ?? 0) << 24 | (data[i + 1] ?? 0) << 16 | (data[i + 2] ?? 0) << 8 | (data[i + 3] ?? 0)) >>> 0;
    sum = (sum + word) >>> 0;
  }
  return sum;
}

function utf16be(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out.push(c >> 8, c & 0xff);
  }
  return out;
}

// ── The font ─────────────────────────────────────────────────────────────────

interface BuiltGlyph { data: Uint8Array; rects: InkRect[]; points: number; contours: number }

function buildGlyph(rects: InkRect[]): BuiltGlyph {
  if (rects.length === 0) return { data: new Uint8Array(0), rects, points: 0, contours: 0 };
  const xMin = Math.min(...rects.map((r) => r.x0));
  const xMax = Math.max(...rects.map((r) => r.x1));
  const yMin = Math.min(...rects.map((r) => r.y0));
  const yMax = Math.max(...rects.map((r) => r.y1));
  const b = new Bytes();
  b.i16(rects.length).i16(xMin).i16(yMin).i16(xMax).i16(yMax);
  // Clockwise, y up: bottom-left, top-left, top-right, bottom-right.
  const pts: Array<[number, number]> = [];
  for (const r of rects) pts.push([r.x0, r.y0], [r.x0, r.y1], [r.x1, r.y1], [r.x1, r.y0]);
  for (let i = 0; i < rects.length; i++) b.u16(i * 4 + 3); // endPtsOfContours
  b.u16(0); // no instructions
  for (let i = 0; i < pts.length; i++) b.u8(0x01); // on-curve, 16-bit x and y deltas
  let px = 0;
  for (const [x] of pts) { b.i16(x - px); px = x; }
  let py = 0;
  for (const [, y] of pts) { b.i16(y - py); py = y; }
  b.pad4();
  return { data: b.done(), rects, points: pts.length, contours: rects.length };
}

/** The .notdef glyph: a hollow box the size of a capital. */
function notdefRects(): InkRect[] {
  const w = 5 * UNIT;
  const h = PIXEL_CAP * UNIT;
  return [
    { x0: 0, y0: 0, x1: w, y1: UNIT },
    { x0: 0, y0: h - UNIT, x1: w, y1: h },
    { x0: 0, y0: UNIT, x1: UNIT, y1: h - UNIT },
    { x0: w - UNIT, y0: UNIT, x1: w, y1: h - UNIT },
  ];
}

/**
 * Build SSF Pixel as a TrueType font file. Glyph 0 is .notdef; the rest follow
 * the characters in code point order. Only characters in the Basic
 * Multilingual Plane are mapped (the cmap is format 4).
 */
export function buildPixelFontTtf(): Uint8Array {
  const chars = pixelFontChars().filter((ch) => ch.codePointAt(0)! <= 0xffff);
  const glyphs: BuiltGlyph[] = [buildGlyph(notdefRects())];
  for (const ch of chars) glyphs.push(buildGlyph(glyphRects(pixelGlyph(ch)!)));
  const numGlyphs = glyphs.length;

  // glyf + loca (long offsets).
  const glyf = new Bytes();
  const loca = new Bytes();
  for (const g of glyphs) { loca.u32(glyf.length); glyf.bytes(g.data); }
  loca.u32(glyf.length);

  const all = glyphs.flatMap((g) => g.rects);
  const bx0 = Math.min(...all.map((r) => r.x0));
  const by0 = Math.min(...all.map((r) => r.y0));
  const bx1 = Math.max(...all.map((r) => r.x1));
  const by1 = Math.max(...all.map((r) => r.y1));

  // head (checkSumAdjustment patched at the end).
  const head = new Bytes()
    .u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5)
    .u16(0x000b).u16(UPEM)
    .zeros(8).zeros(8) // created, modified
    .i16(bx0).i16(by0).i16(bx1).i16(by1)
    .u16(0).u16(8).i16(2).i16(1).i16(0);

  const lsbs = glyphs.map((g) => (g.rects.length ? Math.min(...g.rects.map((r) => r.x0)) : 0));
  const rsbs = glyphs.map((g) => (g.rects.length ? ADVANCE - Math.max(...g.rects.map((r) => r.x1)) : 0));
  const hhea = new Bytes()
    .u32(0x00010000).i16(ASCENT).i16(-DESCENT).i16(0)
    .u16(ADVANCE).i16(Math.min(...lsbs)).i16(Math.min(...rsbs)).i16(bx1)
    .i16(1).i16(0).i16(0)
    .zeros(8).i16(0).u16(numGlyphs);

  const hmtx = new Bytes();
  for (let i = 0; i < numGlyphs; i++) hmtx.u16(ADVANCE).i16(lsbs[i]!);

  const maxp = new Bytes()
    .u32(0x00010000).u16(numGlyphs)
    .u16(Math.max(...glyphs.map((g) => g.points)))
    .u16(Math.max(...glyphs.map((g) => g.contours)))
    .u16(0).u16(0).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);

  const codes = chars.map((ch) => ch.codePointAt(0)!);
  const os2 = new Bytes()
    .u16(4).i16(ADVANCE).u16(400).u16(5).u16(0)
    .i16(650).i16(600).i16(0).i16(75)
    .i16(650).i16(600).i16(0).i16(350)
    .i16(UNIT).i16(300).i16(0)
    .bytes([2, 0, 5, 9, 0, 0, 0, 0, 0, 0]) // panose: Latin text, monospaced
    .u32(0b11).u32(0).u32(0).u32(0) // Basic Latin, Latin-1 Supplement
    .tag('SSF ')
    .u16(0x0040) // REGULAR
    .u16(Math.min(...codes)).u16(Math.min(0xffff, Math.max(...codes)))
    .i16(ASCENT).i16(-DESCENT).i16(0)
    .u16(ASCENT).u16(DESCENT)
    .u32(1).u32(0) // code page: Latin 1
    .i16(5 * UNIT).i16(PIXEL_CAP * UNIT).u16(0).u16(32).u16(1);

  const names: Array<[number, string]> = [
    [0, 'Drawn for StarStation Furlong. WTFPL.'],
    [1, PIXEL_FONT_FAMILY],
    [2, 'Regular'],
    [3, `${PIXEL_FONT_FAMILY} Regular 1.0`],
    [4, PIXEL_FONT_FAMILY],
    [5, 'Version 1.000'],
    [6, 'SSFPixel-Regular'],
  ];
  const nameRecords = new Bytes();
  const nameStrings = new Bytes();
  for (const [id, text] of names) {
    const enc = utf16be(text);
    nameRecords.u16(3).u16(1).u16(0x409).u16(id).u16(enc.length).u16(nameStrings.length);
    nameStrings.bytes(enc);
  }
  const name = new Bytes().u16(0).u16(names.length).u16(6 + names.length * 12)
    .bytes(nameRecords.done()).bytes(nameStrings.done());

  const post = new Bytes()
    .u32(0x00030000).u32(0).i16(-150).i16(UNIT).u32(1).u32(0).u32(0).u32(0).u32(0);

  // cmap: one format 4 subtable (Windows, Unicode BMP). Segments are runs of
  // consecutive code points; glyph ids follow code point order, so a run
  // shares one idDelta.
  const segs: Array<{ start: number; end: number; delta: number }> = [];
  codes.forEach((code, i) => {
    const gid = i + 1;
    const last = segs[segs.length - 1];
    if (last && code === last.end + 1 && ((last.delta + code) & 0xffff) === gid) last.end = code;
    else segs.push({ start: code, end: code, delta: (gid - code) & 0xffff });
  });
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const segCount = segs.length;
  const pow = 2 ** Math.floor(Math.log2(segCount));
  const sub = new Bytes()
    .u16(4).u16(16 + 8 * segCount).u16(0)
    .u16(segCount * 2).u16(pow * 2).u16(Math.log2(pow)).u16(segCount * 2 - pow * 2);
  for (const s of segs) sub.u16(s.end);
  sub.u16(0);
  for (const s of segs) sub.u16(s.start);
  for (const s of segs) sub.u16(s.delta);
  for (let i = 0; i < segCount; i++) sub.u16(0);
  const cmap = new Bytes().u16(0).u16(1).u16(3).u16(1).u32(12).bytes(sub.done());

  // Assemble: tables sorted by tag, each 4-byte aligned.
  const tables: Array<[string, Uint8Array]> = ([
    ['OS/2', os2.done()],
    ['cmap', cmap.done()],
    ['glyf', glyf.done()],
    ['head', head.done()],
    ['hhea', hhea.done()],
    ['hmtx', hmtx.done()],
    ['loca', loca.done()],
    ['maxp', maxp.done()],
    ['name', name.done()],
    ['post', post.done()],
  ] as Array<[string, Uint8Array]>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const n = tables.length;
  const tpow = 2 ** Math.floor(Math.log2(n));
  const dir = new Bytes().u32(0x00010000).u16(n).u16(tpow * 16).u16(Math.log2(tpow)).u16(n * 16 - tpow * 16);
  let offset = 12 + 16 * n;
  const body = new Bytes();
  let headOffset = 0;
  for (const [tag, data] of tables) {
    dir.tag(tag).u32(checksum(data)).u32(offset).u32(data.length);
    if (tag === 'head') headOffset = offset;
    body.bytes(data).pad4();
    offset = 12 + 16 * n + body.length;
  }
  const font = new Bytes().bytes(dir.done()).bytes(body.done()).done();
  const adjust = (0xb1b0afba - checksum(font)) >>> 0;
  new DataView(font.buffer).setUint32(headOffset + 8, adjust);
  return font;
}

let loading: Promise<boolean> | null = null;

/**
 * Register SSF Pixel with the page once (later calls share the first). Resolves
 * true once the face is usable, false if the browser refused it, in which case
 * the desk's styles fall back to the monospace font after it in their list.
 */
export function ensurePixelWebFont(): Promise<boolean> {
  if (loading) return loading;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve(false);
  const bytes = buildPixelFontTtf();
  const face = new FontFace(PIXEL_FONT_FAMILY, bytes.buffer as ArrayBuffer, { style: 'normal', weight: '100 900' });
  loading = face.load().then(
    (loaded) => { document.fonts.add(loaded); return true; },
    () => false,
  );
  return loading;
}
