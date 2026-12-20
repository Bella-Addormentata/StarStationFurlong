import { describe, expect, it } from 'vitest';
import {
  PIXEL_ADVANCE,
  PIXEL_ICONS,
  PIXEL_PHONE_ART,
  drawPixelText,
  fitPixelText,
  pixelFontChars,
  pixelGlyph,
  pixelTextWidth,
} from './pixelFont';
import { buildPixelFontTtf, glyphRects } from './pixelWebFont';

describe('pixelFont glyphs', () => {
  it('has all of printable ASCII', () => {
    for (let c = 0x20; c <= 0x7e; c++) expect(pixelGlyph(String.fromCharCode(c)), String.fromCharCode(c)).not.toBeNull();
  });

  it('writes every glyph as 7 or 9 rows, at most a cell wide', () => {
    for (const ch of pixelFontChars()) {
      const g = pixelGlyph(ch)!;
      expect([7, 9], ch).toContain(g.rows.length);
      expect(g.width, ch).toBeLessThanOrEqual(PIXEL_ADVANCE);
    }
  });

  it('hangs only the tails below the baseline', () => {
    const tails = new Set([...'gjpqy,;_', '█', '▒', '░']);
    for (const ch of pixelFontChars()) {
      const below = pixelGlyph(ch)!.rows.slice(7).some((r) => r.some(Boolean));
      expect(below, ch).toBe(tails.has(ch));
    }
  });

  it('draws a run of lit pixels as one rectangle, one line down for headroom', () => {
    const rects: Array<[number, number, number, number]> = [];
    const surface = { fillStyle: '', fillRect: (x: number, y: number, w: number, h: number) => { rects.push([x, y, w, h]); } };
    const end = drawPixelText(surface, '-', 10, 20, '#fa0', 2);
    expect(surface.fillStyle).toBe('#fa0');
    // '-' is one full row, the fourth of the capitals.
    expect(rects).toEqual([[10, 20 + (3 + 1) * 2, 10, 2]]);
    expect(end).toBe(10 + PIXEL_ADVANCE * 2);
  });

  it('measures and fits text by the cell', () => {
    expect(pixelTextWidth('ABC', 2)).toBe(36);
    expect(fitPixelText('FURLONG', 10)).toBe('FURLONG');
    expect(fitPixelText('FURLONG', 5)).toBe('FURL…');
  });

  it('draws icons on their own grids', () => {
    for (const ic of Object.values(PIXEL_ICONS)) {
      expect(ic.h).toBe(16);
      expect(ic.w).toBe(16);
      for (const row of ic.rows) expect(row).toMatch(/^[.#+]{16}$/);
    }
    expect(PIXEL_PHONE_ART.rows.every((r) => r.length === PIXEL_PHONE_ART.w)).toBe(true);
  });
});

describe('pixelWebFont', () => {
  const font = buildPixelFontTtf();
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const tables = new Map<string, { offset: number; length: number; sum: number }>();
  const n = view.getUint16(4);
  for (let i = 0; i < n; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...font.slice(at, at + 4));
    tables.set(tag, { sum: view.getUint32(at + 4), offset: view.getUint32(at + 8), length: view.getUint32(at + 12) });
  }
  const sumOf = (from: number, len: number) => {
    let s = 0;
    for (let i = from; i < from + len; i += 4) {
      const w = ((font[i] ?? 0) << 24 | (font[i + 1] ?? 0) << 16 | (font[i + 2] ?? 0) << 8 | (font[i + 3] ?? 0)) >>> 0;
      s = (s + w) >>> 0;
    }
    return s;
  };

  it('is a TrueType file with the ten tables a browser asks for, in tag order', () => {
    expect(view.getUint32(0)).toBe(0x00010000);
    expect([...tables.keys()]).toEqual(['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']);
    for (const t of tables.values()) {
      expect(t.offset % 4).toBe(0);
      expect(t.offset + t.length).toBeLessThanOrEqual(font.length);
    }
  });

  it('carries correct table checksums and the whole-file adjustment', () => {
    for (const [tag, t] of tables) {
      if (tag === 'head') continue;
      expect(sumOf(t.offset, t.length), tag).toBe(t.sum);
    }
    expect(sumOf(0, font.length)).toBe(0xb1b0afba);
    expect(view.getUint32(tables.get('head')!.offset + 12)).toBe(0x5f0f3cf5);
  });

  it('maps A to a glyph whose outline is its pixels', () => {
    const cmap = tables.get('cmap')!.offset;
    const sub = cmap + view.getUint32(cmap + 8);
    expect(view.getUint16(sub)).toBe(4);
    const segX2 = view.getUint16(sub + 6);
    const ends = sub + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const code = 'A'.charCodeAt(0);
    let gid = 0;
    for (let i = 0; i < segX2 / 2; i++) {
      if (code <= view.getUint16(ends + i * 2) && code >= view.getUint16(starts + i * 2)) {
        gid = (code + view.getUint16(deltas + i * 2)) & 0xffff;
        break;
      }
    }
    expect(gid).toBe(pixelFontChars().indexOf('A') + 1);
    const loca = tables.get('loca')!.offset;
    const glyf = tables.get('glyf')!.offset;
    const at = glyf + view.getUint32(loca + gid * 4);
    expect(view.getInt16(at)).toBe(glyphRects(pixelGlyph('A')!).length);
    // A's box: 5 pixels wide, 7 tall, on the baseline.
    expect([view.getInt16(at + 2), view.getInt16(at + 4), view.getInt16(at + 6), view.getInt16(at + 8)]).toEqual([0, 0, 500, 700]);
  });

  it('merges pixels into rectangles that cover each lit pixel exactly once', () => {
    for (const ch of pixelFontChars()) {
      const g = pixelGlyph(ch)!;
      const lit = g.rows.flat().filter(Boolean).length;
      const area = glyphRects(g).reduce((a, r) => a + ((r.x1 - r.x0) / 100) * ((r.y1 - r.y0) / 100), 0);
      expect(area, ch).toBe(lit);
    }
  });
});
