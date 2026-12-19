/**
 * 🎨 Hull skins: the plating a module wears outside. These pin the picker's
 * cycle, the room-doc record (default when unset, junk read as the default,
 * the roof slots untouched) and what the exterior shell paints with a skin
 * and without one.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as Y from 'yjs';

/** A canvas that draws nothing (the skin art is canvas-painted). */
function fakeCanvas() {
  const ctx = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (target, key) => (key in target ? target[key] : () => undefined),
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  });
  return { width: 0, height: 0, getContext: () => ctx };
}
vi.stubGlobal('document', { createElement: fakeCanvas });

const { DEFAULT_HULL_SKIN, HULL_SKINS, isHullSkinId, resolveHullSkin, stepHullSkin } = await import('./hullSkin');
const { bindExteriorDoc, readExterior, readHullSkin, writeExteriorSlot, writeHullSkin } = await import('./exteriorDoc');
const { buildOctagonShell } = await import('./octagonHull');

function shellMaterials(group: THREE.Group, name: string): THREE.MeshStandardMaterial[] {
  const out: THREE.MeshStandardMaterial[] = [];
  group.traverse((o) => {
    if (o.name === name) out.push((o as THREE.Mesh).material as THREE.MeshStandardMaterial);
  });
  return out;
}

describe('hull skin presets', () => {
  it('defaults to riveted plate and cycles every skin, wrapping', () => {
    expect(DEFAULT_HULL_SKIN).toBe('riveted');
    let s = HULL_SKINS[0];
    const seen = [s];
    for (let i = 1; i < HULL_SKINS.length; i++) {
      s = stepHullSkin(s, 1);
      seen.push(s);
    }
    expect(seen).toEqual([...HULL_SKINS]);
    expect(stepHullSkin(HULL_SKINS[0], -1)).toBe(HULL_SKINS[HULL_SKINS.length - 1]);
    expect(stepHullSkin(HULL_SKINS[HULL_SKINS.length - 1], 1)).toBe(HULL_SKINS[0]);
  });

  it('knows its own names only', () => {
    expect(isHullSkinId('rusty')).toBe(true);
    expect(isHullSkinId('chrome')).toBe(false);
    expect(isHullSkinId(3)).toBe(false);
  });

  it('plain paints nothing; the others share one cached map tiling in metres', () => {
    expect(resolveHullSkin('plain')).toBeNull();
    const a = resolveHullSkin('riveted')!;
    const b = resolveHullSkin('riveted')!;
    expect(a.map).toBe(b.map);
    expect(a.map.wrapS).toBe(THREE.RepeatWrapping);
    expect(a.map.repeat.x).toBeCloseTo(0.25);
    expect(resolveHullSkin('rusty')!.map).not.toBe(a.map);
  });
});

describe('the room doc keeps the skin beside the roof slots', () => {
  it('reads the default until the owner paints, then the paint', () => {
    const doc = new Y.Doc();
    bindExteriorDoc(doc);
    expect(readHullSkin()).toBe('riveted');
    writeHullSkin('white');
    expect(readHullSkin()).toBe('white');
    writeHullSkin('plain');
    expect(readHullSkin()).toBe('plain');
  });

  it("reads a peer's junk or an unknown skin as the default", () => {
    const doc = new Y.Doc();
    bindExteriorDoc(doc);
    doc.getMap('exterior').set('skin', { preset: 'rusty' });
    expect(readHullSkin()).toBe('riveted');
    doc.getMap('exterior').set('skin', 'chrome');
    expect(readHullSkin()).toBe('riveted');
  });

  it('never shows up as a roof slot', () => {
    const doc = new Y.Doc();
    bindExteriorDoc(doc);
    writeHullSkin('rusty');
    writeExteriorSlot('2', { kind: 'solar' });
    expect([...readExterior().keys()]).toEqual(['2']);
  });
});

describe('the exterior shell wears the skin', () => {
  it('paints every barrel strip and both end caps, with UVs on the caps', () => {
    const shell = buildOctagonShell({ halfX: 6, halfZ: 6 }, { skin: 'riveted' });
    const map = resolveHullSkin('riveted')!.map;
    const strips = shell.group.children.filter((c) => c.name.startsWith('octagon-shell-') && c.name !== 'octagon-shell-edges');
    expect(strips.length).toBe(10); // 8 strips + 2 caps
    for (const m of strips) expect(((m as THREE.Mesh).material as THREE.MeshStandardMaterial).map).toBe(map);
    for (const cap of shell.group.children.filter((c) => c.name === 'octagon-shell-cap')) {
      expect((cap as THREE.Mesh).geometry.getAttribute('uv')).toBeDefined();
    }
    const edges = shell.group.children.find((c) => c.name === 'octagon-shell-edges') as THREE.LineSegments;
    expect((edges.material as THREE.LineBasicMaterial).color.getHex()).toBe(resolveHullSkin('riveted')!.edge);
  });

  it('keeps the flat colours with no skin, or plain', () => {
    for (const style of [{}, { skin: 'plain' as const }]) {
      const shell = buildOctagonShell({ halfX: 6, halfZ: 6 }, style);
      for (const m of shellMaterials(shell.group, 'octagon-shell-cap')) {
        expect(m.map).toBeNull();
        expect(m.color.getHex()).toBe(0x3a4556);
      }
    }
  });

  it("frames a cupola's panes in plain metal, not plating", () => {
    const shell = buildOctagonShell({ halfX: 6, halfZ: 9 }, { skin: 'riveted' }, {}, 'y+');
    const frames = shellMaterials(shell.group, 'octagon-shell-cupola-frame');
    expect(frames.length).toBeGreaterThan(0);
    for (const m of frames) {
      expect(m.map).toBeNull();
      expect(m.color.getHex()).toBe(resolveHullSkin('riveted')!.frame);
    }
  });

  it('dispose leaves the shared map for the next shell', () => {
    const map = resolveHullSkin('rusty')!.map;
    const spy = vi.spyOn(map, 'dispose');
    buildOctagonShell({ halfX: 6, halfZ: 6 }, { skin: 'rusty' }).dispose();
    expect(spy).not.toHaveBeenCalled();
  });
});
