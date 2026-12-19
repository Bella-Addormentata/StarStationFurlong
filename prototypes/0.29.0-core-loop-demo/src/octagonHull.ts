/**
 * 🛑🏗️ Octagon hull builder (issue #80 S1) — turns the pure cross-section from
 * `hullSection.ts` into Three.js meshes: the barrel of a room's shell.
 *
 * Built pieces (all extruded along the LONG floor axis, length L = 2·longHalf):
 *   • 2 vertical SIDE WALLS  (the "central box" doors branch off)
 *   • 3 ROOF sections        (two 45° eaves + a flat ridge — equal length)
 *   • 3 BASEMENT sections    (two 45° chamfers + a flat basement floor)
 *   • 2 octagon END CAPS     — split into a wall band / roof gable / basement
 *                              gable so each obeys the cutaway rule below
 *
 * Two builders share the geometry:
 *   • `buildOctagonHull`  — the INTERIOR barrel (zoom ≤ 2). A one-way cutaway
 *     (see `updateFacing`): in the iso view the near hull we look through is
 *     fully hidden, the far vertical walls show their INSIDE surface, the roof
 *     is gone, and the basement is a solid hull below; in first person you're
 *     inside so everything (incl. the roof) is visible.
 *   • `buildOctagonShell` — the EXTERIOR barrel (zoom ≥ 3), a plain solid hull.
 *
 * Faces are built from explicit corner vertices (a tiny BufferGeometry per
 * quad) so the geometry is EXACT — no rotation math to get subtly wrong.
 * Gated behind `?octagon=1` in world.ts; nothing here runs by default.
 */

import * as THREE from 'three';
import {
  computeOctagonProfile,
  sectionToWorld,
  verticalFaceNormal,
  surfaceEdge,
  SURFACE_BY_EDGE,
  type HullSectionOpts,
  type OctagonProfile,
  type SectionEdge,
  type SectionPoint,
  type NarrowAxis,
  type StripEdge,
  type HullSurface,
} from './hullSection';
import {
  resolveWallpaper,
  type WallpaperPresetId,
  type WallpaperSpec,
  type WallpaperSurface,
} from './wallpaper';
import { cupolaPlans, cupolaStripRun, cupolaTipOutline, type CupolaPlan, type CupolaWall } from './cupola';
import { resolveHullSkin, type HullSkinId } from './hullSkin';

const HULL_COLOR = { wall: 0x2f4256, roof: 0x9bd4e8, basement: 0x24313f };
/** First-person resting opacities (you're INSIDE — see everything). The roof is
 *  OPAQUE so it reads as a real ceiling (its inside surface), not see-through
 *  glass you look at the sky through. Roof windows are separate holes. */
const FP_OPACITY = { roof: 1, wall: 0.9 };

/** A face whose outward normal dots the camera direction above this is "near"
 *  the camera (its outside is toward us). Same idiom as the #51 door fade. */
const NEAR_DOT = 0.25;

/** A vertical hull face (side wall or end-cap wall band) — camera-facing culled.
 *  `glass` = the window panes on this face, toggled visible with it. */
interface WallFace {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  normal: { x: number; z: number };
  glass?: THREE.Mesh[];
}
interface HullMesh {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  glass?: THREE.Mesh[];
}

export interface OctagonHull {
  /** Parent group (add to platformGroup). */
  group: THREE.Group;
  profile: OctagonProfile;
  /**
   * Drive the cutaway for the current camera. `camDirX/Z` is the (unit) XZ
   * direction from the room origin toward the camera.
   *  - ISO (firstPerson=false): a one-way cutaway — the NEAR hull we look
   *    through is FULLY hidden, the FAR vertical walls render their INSIDE
   *    surface (opaque), the ROOF is gone entirely, and the BASEMENT stays a
   *    solid hull below. Recomputed each frame so it tracks the rig rotation.
   *  - FIRST PERSON (firstPerson=true): you're inside — all walls solid, the
   *    roof visible (translucent, #80 wants the roof seen in first person).
   */
  updateFacing(camDirX: number, camDirZ: number, firstPerson: boolean): void;
  /** Dispose all geometry + materials. */
  dispose(): void;
}

/** 🪟 #80: a rounded-rect WINDOW opening cut from a hull STRIP, in that strip's
 *  local frame: `along` = position along the extrude (long) axis, `across` =
 *  position along the strip's cross-section edge (walls: height; eaves: up-slope
 *  distance…), `w`×`h` = size, `r` = corner radius. Same idea as the pool's
 *  floor holes, generalised to any of the 8 octagon surfaces. */
export interface WindowOpening {
  along: number;
  across: number;
  w: number;
  h: number;
  r: number;
}
/** Openings per hull surface (any of the 8 barrel strips). */
export type HullWindows = Partial<Record<HullSurface, WindowOpening[]>>;

/** 🚪 #159: a door aperture cut from the hull, in the door layout's own
 *  coordinates — which room wall, and the along-wall centre. `width`×`height`
 *  is the CLEAR opening between the frame posts, standing on the floor. */
export interface HullDoorOpening {
  wall: 'x+' | 'x-' | 'y+' | 'y-';
  lateral: number;
  width: number;
  height: number;
}

/** 🖼️ #80 S6: a wall-covering preset per hull surface (any of the 8 strips,
 *  and since issue 326 either octagon end wall). Absent / `plain` → the bare
 *  hull colour. Painted on by the wallpaper editor. The room floor (`deck`)
 *  rides the same record but is world.ts's to paint, so the hull ignores it. */
export type HullWallpapers = Partial<Record<WallpaperSurface, WallpaperPresetId>>;

/**
 * Build the octagon hull for the given room half-extents (+ optional tuning).
 * `windows` cuts rounded-rect openings in the two side walls (look outside).
 * `wallpapers` paints a covering texture onto individual strips (#80 S6) and
 * onto either end wall above the floor (issue 326; a cupola end is glass and
 * takes none).
 * `doors` opens a floor-standing aperture in a side wall or end cap (#159) —
 * world.ts passes the doors whose leaves are not shut.
 * 🎨 `skin` is the module's hull skin (hullSkin.ts): the basement below the
 * floor, which the iso view shows from OUTSIDE, wears it where no covering
 * was painted. The walls and roof are the room's inside and never do.
 * `world.ts` calls this behind the flag and adds `.group` to platformGroup.
 */
export function buildOctagonHull(
  opts: HullSectionOpts,
  windows: HullWindows = {},
  wallpapers: HullWallpapers = {},
  doors: HullDoorOpening[] = [],
  cupolaWall: CupolaWall | readonly CupolaWall[] | null = null,
  skin: HullSkinId | null = null,
): OctagonHull {
  const profile = computeOctagonProfile(opts);
  // 🔭 cupola end walls (cupola.ts): the strips stop where either tapers.
  const cupolas = cupolaPlans(opts, cupolaWall);
  const [bLo, bHi] = stripRun(profile, cupolas);
  const {
    narrowAxis,
    longHalf,
    edges,
    narrowHalf,
    ridgeHalf,
    wallHeight,
    ridgeY,
    basementHalf,
    basementDepth,
  } = profile;

  const group = new THREE.Group();
  group.name = 'octagonHull';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const wallFaces: WallFace[] = [];
  const roofMeshes: HullMesh[] = [];
  const basementMeshes: HullMesh[] = [];
  // 🎨 The hull skin as the basement wears it (a covering-shaped spec, so
  // mkMat lays it on like any covering; the map is shared, never disposed).
  const outside = skin ? resolveHullSkin(skin) : null;
  const basementSkin: WallpaperSpec | null = outside
    ? { map: outside.map, color: outside.tint.basement, roughness: outside.roughness, metalness: outside.metalness }
    : null;

  // A hull face material. With a wallpaper `wp` it wears that covering's texture
  // + finish (the map tiles in strip-local metres — see wallpaper.ts); without
  // one it's the flat hull colour. Either way it stays transparent + DoubleSide
  // so updateFacing's per-frame opacity/visibility cutaway drives it unchanged.
  // 🎨 …and the basement, where it wears the hull skin, glows a little like
  // the exterior shell (HullSkinSpec.glow): the iso view sees it in shade.
  const skinGlow = (mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
    if (outside) {
      mat.emissive.setHex(outside.tint.basement);
      mat.emissiveMap = outside.map;
      mat.emissiveIntensity = outside.glow;
    }
    return mat;
  };
  const mkMat = (color: number, depthWrite = true, wp: WallpaperSpec | null = null) => {
    const mat = new THREE.MeshStandardMaterial({
      color: wp ? wp.color : color,
      map: wp ? wp.map : null,
      roughness: wp ? wp.roughness : 0.55,
      metalness: wp ? wp.metalness : 0.15,
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide, // far wall shows its INSIDE face toward the camera
      depthWrite,
    });
    materials.push(mat);
    return mat;
  };

  // 🚪 Door apertures per vertical face (the two side-wall strips, the two
  // end-cap wall bands) — clamped to the face and merged ONCE, here. A cupola
  // shortens the side walls and takes no doors itself (the editor refuses
  // both; this only keeps a stray peer record from breaking the outline).
  const doorNotches = doorNotchesByFace(profile, doors);
  if (cupolas.length) {
    for (const cupola of cupolas) doorNotches[cupola.cap] = [];
    doorNotches['wall-neg'] = clipNotches(doorNotches['wall-neg'], bLo, bHi);
    doorNotches['wall-pos'] = clipNotches(doorNotches['wall-pos'], bLo, bHi);
  }

  // ── The 8 extruded strips (one per octagon edge), sorted into wall / roof /
  //    basement so the cutaway can treat each region differently. Every strip
  //    now takes the SAME hole-aware path (stripGeometry): a plain quad when it
  //    has no windows, else a ShapeGeometry with rounded-rect openings. ───────
  edges.forEach((edge, edgeIndex) => {
    const surface = SURFACE_BY_EDGE[edgeIndex];
    const strip = surfaceEdge(profile, surface);
    // 🖼️ this strip's optional wall covering (null when plain / absent).
    const wp = resolveWallpaper(wallpapers[surface] ?? 'plain');
    // 🚪 Only the two vertical walls carry doors.
    const notches = surface === 'wall-neg' || surface === 'wall-pos' ? doorNotches[surface] : [];
    // Clamp openings to fit the strip ONCE (drops any too big to fit), so the
    // hole and its glass share identical, in-bounds coordinates. WINDOWS ONLY:
    // this list is also what gets glazed below, and a doorway is not. A window
    // that would run into a door aperture is dropped with its pane — the two
    // cannot share wall, and a hole crossing the notched outline breaks the
    // triangulation the same way an out-of-bounds one does (see clampOpening).
    const openings = clampedOpenings(windows[surface], strip, bLo, bHi).filter(
      (o) => !openingHitsNotch(o, notches),
    );
    const geo = stripGeometry(narrowAxis, strip, bLo, bHi, openings, notches);
    geometries.push(geo);

    // 🪟 translucent glass filling each opening (barely-there blue — the view
    // through it is the point; depthWrite off so it never occludes the sky).
    // Collected so the cutaway toggles each pane with its owning face.
    const glass: THREE.Mesh[] = [];
    {
      for (const o of openings) {
        const gGeo = stripGlassGeometry(narrowAxis, strip, o);
        geometries.push(gGeo);
        const gMat = newGlassMaterial();
        materials.push(gMat);
        const gMesh = new THREE.Mesh(gGeo, gMat);
        gMesh.name = 'octagon-window-glass';
        group.add(gMesh);
        glass.push(gMesh);
      }
    }

    if (edge.kind === 'wall') {
      const mat = mkMat(HULL_COLOR.wall, true, wp);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'octagon-wall';
      group.add(mesh);
      const which = surface === 'wall-neg' ? 'wall-neg' : 'wall-pos';
      wallFaces.push({ mesh, material: mat, normal: verticalFaceNormal(narrowAxis, which), glass });
    } else if (edge.kind.startsWith('roof')) {
      const mat = mkMat(HULL_COLOR.roof, true, wp);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `octagon-${edge.kind}`;
      group.add(mesh);
      roofMeshes.push({ mesh, material: mat, glass });
    } else {
      const mat = wp ? mkMat(HULL_COLOR.basement, true, wp) : skinGlow(mkMat(HULL_COLOR.basement, true, basementSkin));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `octagon-${edge.kind}`;
      group.add(mesh);
      basementMeshes.push({ mesh, material: mat, glass });
    }
  });

  // ── The 2 octagon END CAPS (gable ends) — split into wall band / roof gable /
  //    basement gable so each obeys the same cutaway rule as the strips. ──────
  for (const sign of [-1, 1] as const) {
    if (cupolas.some((cupola) => cupola.sign === sign)) continue; // 🔭 built as glass below
    const b = sign * longHalf;
    const cap = sign > 0 ? 'cap-pos' : 'cap-neg';
    const normal = verticalFaceNormal(narrowAxis, cap);
    // 🖼️ issue 326: one covering dresses the octagon end above the floor —
    // the wall band and the roof gable, the way brick runs up a real gable
    // end. The basement gable is hull like the rest of the basement (in the
    // module's 🎨 skin, when it has one): the iso view always shows it, from
    // OUTSIDE, under the near end.
    const wp = resolveWallpaper(wallpapers[cap] ?? 'plain');
    // Cap-local UVs in METRES (u = narrow-axis `a`, v = height), the same scale
    // as the strips' and the notched band's ShapeGeometry (whose UVs are its
    // own (a, y) coords), so a covering tiles evenly up the band and gables.
    const capQuad = (
      pa: { a: number; y: number },
      pb: { a: number; y: number },
      pc: { a: number; y: number },
      pd: { a: number; y: number },
    ) => {
      const geo = quadGeometry(
        sectionToWorld(narrowAxis, pa.a, pa.y, b),
        sectionToWorld(narrowAxis, pb.a, pb.y, b),
        sectionToWorld(narrowAxis, pc.a, pc.y, b),
        sectionToWorld(narrowAxis, pd.a, pd.y, b),
        [pa, pb, pc, pd].map((p) => ({ u: p.a, v: p.y })) as CornerUvs,
      );
      geometries.push(geo);
      return geo;
    };
    // wall band (vertical [0, wallHeight]) — 🚪 notched open at its doors
    {
      const mat = mkMat(HULL_COLOR.wall, true, wp);
      const notches = doorNotches[cap];
      let bandGeo: THREE.BufferGeometry;
      if (notches.length === 0) {
        bandGeo = capQuad(
          { a: -narrowHalf, y: 0 },
          { a: -narrowHalf, y: wallHeight },
          { a: narrowHalf, y: wallHeight },
          { a: narrowHalf, y: 0 },
        );
      } else {
        bandGeo = capWallBandGeometry(narrowAxis, b, narrowHalf, wallHeight, notches);
        geometries.push(bandGeo);
      }
      const mesh = new THREE.Mesh(bandGeo, mat);
      mesh.name = 'octagon-cap-wall';
      group.add(mesh);
      wallFaces.push({ mesh, material: mat, normal });
    }
    // roof gable (trapezoid above the walls)
    {
      const mat = mkMat(HULL_COLOR.roof, true, wp);
      const mesh = new THREE.Mesh(
        capQuad(
          { a: -narrowHalf, y: wallHeight },
          { a: -ridgeHalf, y: ridgeY },
          { a: ridgeHalf, y: ridgeY },
          { a: narrowHalf, y: wallHeight },
        ),
        mat,
      );
      mesh.name = 'octagon-cap-roof';
      group.add(mesh);
      roofMeshes.push({ mesh, material: mat });
    }
    // basement gable (trapezoid below the floor)
    {
      const mat = skinGlow(mkMat(HULL_COLOR.basement, true, basementSkin));
      const mesh = new THREE.Mesh(
        capQuad(
          { a: -narrowHalf, y: 0 },
          { a: narrowHalf, y: 0 },
          { a: basementHalf, y: -basementDepth },
          { a: -basementHalf, y: -basementDepth },
        ),
        mat,
      );
      mesh.name = 'octagon-cap-basement';
      group.add(mesh);
      basementMeshes.push({ mesh, material: mat });
    }
  }

  // ── 🔭 The cupola: 8 framed glass faces tapering to the framed tip window.
  //    Each piece joins the cutaway group of the hull region it continues. ──
  for (const cupola of cupolas) {
    for (const piece of cupolaPieces(cupola)) {
      const color =
        piece.region === 'wall' ? HULL_COLOR.wall : piece.region === 'roof' ? HULL_COLOR.roof : HULL_COLOR.basement;
      const pane = framedPane(piece.corners, CUPOLA_FRAME);
      if (!pane) continue;
      geometries.push(pane.frame);
      const mat = mkMat(color);
      const mesh = new THREE.Mesh(pane.frame, mat);
      mesh.name = 'cupola-frame';
      group.add(mesh);
      const glass: THREE.Mesh[] = [];
      if (pane.glass) {
        geometries.push(pane.glass);
        const gMat = newGlassMaterial();
        materials.push(gMat);
        const gMesh = new THREE.Mesh(pane.glass, gMat);
        gMesh.name = 'cupola-glass';
        group.add(gMesh);
        glass.push(gMesh);
      }
      if (piece.region === 'wall') wallFaces.push({ mesh, material: mat, normal: piece.normal, glass });
      else if (piece.region === 'roof') roofMeshes.push({ mesh, material: mat, glass });
      else basementMeshes.push({ mesh, material: mat, glass });
    }
  }

  // Each strip's window glass is toggled visible WITH its owning face — else a
  // culled roof's skylight glass would float, or a hidden near-wall's pane show
  // through. Visibility only; the glass keeps its 0.18 opacity.
  const setGlass = (m: { glass?: THREE.Mesh[] }, visible: boolean) => {
    if (m.glass) for (const g of m.glass) g.visible = visible;
  };
  const setMesh = (
    m: { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; glass?: THREE.Mesh[] },
    visible: boolean,
    opacity: number,
  ) => {
    m.mesh.visible = visible;
    m.material.opacity = opacity;
    m.material.transparent = opacity < 0.999;
    setGlass(m, visible);
  };

  const updateFacing = (camDirX: number, camDirZ: number, firstPerson: boolean) => {
    if (firstPerson) {
      // Inside: everything visible; roof translucent, walls near-solid.
      for (const m of roofMeshes) setMesh(m, true, FP_OPACITY.roof);
      for (const m of wallFaces) setMesh(m, true, FP_OPACITY.wall);
      for (const m of basementMeshes) setMesh(m, true, 1);
      return;
    }
    // Iso cutaway: no roof; solid basement hull; near/side walls fully hidden;
    // far walls opaque (their inside surface faces the camera).
    for (const m of roofMeshes) {
      m.mesh.visible = false;
      setGlass(m, false);
    }
    for (const m of basementMeshes) setMesh(m, true, 1);
    for (const f of wallFaces) {
      const dot = f.normal.x * camDirX + f.normal.z * camDirZ;
      if (dot < -NEAR_DOT) setMesh(f, true, 1); // FAR — show inside, opaque
      else {
        f.mesh.visible = false; // NEAR or side-on — completely transparent
        setGlass(f, false);
      }
    }
  };

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    group.clear();
  };

  return { group, profile, updateFacing, dispose };
}

export interface OctagonShellStyle {
  /** Wall + end-cap colour. */
  hull?: number;
  /** Roof (eave + ridge) colour. */
  roof?: number;
  /** Basement (chamfer + floor) colour. */
  basement?: number;
  /** Seam-edge colour. */
  edge?: number;
  /** <1 makes the whole shell translucent (atlas neighbours read as ghosts). */
  opacity?: number;
  /** 🎨 The module's hull skin (hullSkin.ts): its plating painted over every
   *  face, and its own seam and cupola-frame colours. Absent or `plain`: the
   *  flat colours above. */
  skin?: HullSkinId;
}

export interface OctagonShell {
  group: THREE.Group;
  dispose(): void;
}

/**
 * 🛑🛰️ Build a SOLID octagon shell — the module seen FROM OUTSIDE at zoom ≥ 3
 * (the exterior / atlas view). Opaque metallic faces (roof / walls / basement
 * tinted apart) plus a seam outline so the 8-sided barrel reads at a glance.
 * Unlike `buildOctagonHull` (the interior cutaway barrel), this is a plain
 * outward-facing hull with no per-frame fade.
 */
export function buildOctagonShell(
  opts: HullSectionOpts,
  style: OctagonShellStyle = {},
  windows: HullWindows = {},
  cupolaWall: CupolaWall | readonly CupolaWall[] | null = null,
): OctagonShell {
  const profile = computeOctagonProfile(opts);
  const { narrowAxis, longHalf, outline, edges } = profile;
  const cupolas = cupolaPlans(opts, cupolaWall);
  const [bLo, bHi] = stripRun(profile, cupolas);
  // 🎨 A skin paints its map over every face, tinted per band; the flat
  // colours stand when there is none.
  const skin = style.skin ? resolveHullSkin(style.skin) : null;
  const hull = skin ? skin.tint.wall : style.hull ?? 0x3a4556;
  const roofC = skin ? skin.tint.roof : style.roof ?? 0x2f3a4c;
  const baseC = skin ? skin.tint.basement : style.basement ?? 0x27303d;
  const edgeC = style.edge ?? skin?.edge ?? 0x9fb4d0;
  const frameC = skin ? skin.frame : hull;
  const opacity = style.opacity ?? 1;
  const transparent = opacity < 1;

  const group = new THREE.Group();
  group.name = 'octagonShell';
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const mk = (color: number, painted = true) => {
    const m = new THREE.MeshStandardMaterial({
      color,
      // The skin's map is shared and cached (hullSkin.ts): dispose() below
      // disposes the material only, never its map.
      map: painted && skin ? skin.map : null,
      // …and a little of it by its own light (HullSkinSpec.glow).
      ...(painted && skin ? { emissive: color, emissiveMap: skin.map, emissiveIntensity: skin.glow } : {}),
      roughness: skin ? skin.roughness : 0.6,
      metalness: skin ? skin.metalness : 0.5,
      // A skin is seen in its own colours: the scene's navy fog would wash
      // the plating out from the station view's distance (the neighbour
      // shells in world.ts turn it off for the same reason).
      fog: !skin,
      transparent,
      opacity,
      side: THREE.DoubleSide,
    });
    materials.push(m);
    return m;
  };
  const faceColor = (kind: SectionEdge['kind']) =>
    kind.startsWith('roof') ? roofC : kind.startsWith('basement') ? baseC : hull;

  edges.forEach((edge, edgeIndex) => {
    const surface = SURFACE_BY_EDGE[edgeIndex];
    const strip = surfaceEdge(profile, surface);
    const openings = clampedOpenings(windows[surface], strip, bLo, bHi);
    const geo = stripGeometry(narrowAxis, strip, bLo, bHi, openings);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mk(faceColor(edge.kind)));
    mesh.name = `octagon-shell-${edge.kind}`;
    group.add(mesh);
    // 🪟 the CURRENT room's windows show as holes + glass on the solid exterior
    // barrel (no cutaway here, so every surface's panes render plainly).
    for (const o of openings) {
      const gGeo = stripGlassGeometry(narrowAxis, strip, o);
      geometries.push(gGeo);
      const gMat = newGlassMaterial();
      materials.push(gMat);
      const gMesh = new THREE.Mesh(gGeo, gMat);
      gMesh.name = 'octagon-shell-window-glass';
      group.add(gMesh);
    }
  });
  for (const sign of [-1, 1] as const) {
    if (cupolas.some((cupola) => cupola.sign === sign)) continue; // 🔭 the cupola closes this end
    const geo = capGeometry(profile, sign * longHalf);
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mk(hull));
    mesh.name = 'octagon-shell-cap';
    group.add(mesh);
  }

  // 🔭 the cupola's framed glass, seen from outside.
  for (const cupola of cupolas) {
    for (const piece of cupolaPieces(cupola)) {
      const pane = framedPane(piece.corners, CUPOLA_FRAME);
      if (!pane) continue;
      geometries.push(pane.frame);
      const mesh = new THREE.Mesh(pane.frame, mk(frameC, false));
      mesh.name = 'octagon-shell-cupola-frame';
      group.add(mesh);
      if (pane.glass) {
        geometries.push(pane.glass);
        const gMat = newGlassMaterial();
        materials.push(gMat);
        const gMesh = new THREE.Mesh(pane.glass, gMat);
        gMesh.name = 'octagon-shell-cupola-glass';
        group.add(gMesh);
      }
    }
  }

  // Seam outline (both octagon rings + longitudinal connectors) — depth-tested,
  // so it reads as edge trim on the solid hull rather than an x-ray overlay.
  {
    const pts: number[] = [];
    const push = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
      pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
    const n = outline.length;
    // 🔭 cupola tips are ringed and joined to their barrel bases.
    for (let i = 0; i < n; i++) {
      const p = outline[i];
      const q = outline[(i + 1) % n];
      push(sectionToWorld(narrowAxis, p.a, p.y, bLo), sectionToWorld(narrowAxis, q.a, q.y, bLo));
      push(sectionToWorld(narrowAxis, p.a, p.y, bHi), sectionToWorld(narrowAxis, q.a, q.y, bHi));
      push(sectionToWorld(narrowAxis, p.a, p.y, bLo), sectionToWorld(narrowAxis, p.a, p.y, bHi));
      for (const cupola of cupolas) {
        const tip = cupolaTipOutline(profile, cupola.depth);
        const tp = tip[i];
        const tq = tip[(i + 1) % n];
        push(sectionToWorld(narrowAxis, tp.a, tp.y, cupola.tipB), sectionToWorld(narrowAxis, tq.a, tq.y, cupola.tipB));
        push(sectionToWorld(narrowAxis, p.a, p.y, cupola.b0), sectionToWorld(narrowAxis, tp.a, tp.y, cupola.tipB));
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    geometries.push(geo);
    const mat = new THREE.LineBasicMaterial({ color: edgeC, transparent, opacity: Math.min(1, opacity + 0.1) });
    materials.push(mat);
    const lines = new THREE.LineSegments(geo, mat);
    lines.name = 'octagon-shell-edges';
    group.add(lines);
  }

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    group.clear();
  };
  return { group, dispose };
}

/** Trace a rounded-rect (centred cx,cy) onto a Path or Shape. */
function applyRoundedRect(p: THREE.Path, cx: number, cy: number, w: number, h: number, r: number): void {
  const hw = w / 2,
    hh = h / 2;
  const rr = Math.max(0, Math.min(r, hw, hh));
  p.moveTo(cx - hw + rr, cy - hh);
  p.lineTo(cx + hw - rr, cy - hh);
  p.quadraticCurveTo(cx + hw, cy - hh, cx + hw, cy - hh + rr);
  p.lineTo(cx + hw, cy + hh - rr);
  p.quadraticCurveTo(cx + hw, cy + hh, cx + hw - rr, cy + hh);
  p.lineTo(cx - hw + rr, cy + hh);
  p.quadraticCurveTo(cx - hw, cy + hh, cx - hw, cy + hh - rr);
  p.lineTo(cx - hw, cy - hh + rr);
  p.quadraticCurveTo(cx - hw, cy - hh, cx - hw + rr, cy - hh);
  p.closePath();
}

/** A rounded-rect Path (hole), 2D (u=along, v=height). */
function roundedRectPath(cx: number, cy: number, w: number, h: number, r: number): THREE.Path {
  const p = new THREE.Path();
  applyRoundedRect(p, cx, cy, w, h, r);
  return p;
}

/** A fresh translucent glass material (barely-there blue; depthWrite off so a
 *  pane never occludes the sky/planet behind it). One per pane. */
function newGlassMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x9bd4e8,
    roughness: 0.1,
    metalness: 0.2,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

/** World position of a strip-local point (u=along-extrude, v=across-edge). */
function stripToWorld(
  narrowAxis: NarrowAxis,
  strip: StripEdge,
  u: number,
  v: number,
): { x: number; y: number; z: number } {
  return sectionToWorld(narrowAxis, strip.p0.a + strip.dir.a * v, strip.p0.y + strip.dir.y * v, u);
}

/** Remap a ShapeGeometry built in strip-local (u=along=x, v=across=y) onto the
 *  strip (p0, dir): a = p0.a + dir.a·v, y = p0.y + dir.y·v, world =
 *  sectionToWorld(narrowAxis, a, y, u). Reduces exactly to the old constant-`a`
 *  wall remap for a vertical wall (p0.a const, y=v). */
function remapStripToWorld(
  geo: THREE.BufferGeometry,
  narrowAxis: NarrowAxis,
  p0: { a: number; y: number },
  dir: { a: number; y: number },
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const world = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i);
    const v = pos.getY(i);
    const w = sectionToWorld(narrowAxis, p0.a + dir.a * v, p0.y + dir.y * v, u);
    world[i * 3] = w.x;
    world[i * 3 + 1] = w.y;
    world[i * 3 + 2] = w.z;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(world, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 🪟 The glass pane filling one window opening, on the strip (p0, dir). */
function stripGlassGeometry(narrowAxis: NarrowAxis, strip: StripEdge, o: WindowOpening): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  applyRoundedRect(shape, o.along, o.across, o.w, o.h, o.r);
  return remapStripToWorld(new THREE.ShapeGeometry(shape), narrowAxis, strip.p0, strip.dir);
}

/** Inset keeping an opening off the strip ends (so the hole stays strictly
 *  inside the outline — ShapeGeometry triangulation requires it). */
const WINDOW_INSET = 0.05;

/**
 * 🪟 Clamp one opening to fit the strip, returning in-bounds (along, across) — or
 * null when the opening is simply too big for the strip (a thin ridge / floor /
 * eave, or a room resize shrank the surface below the stored window size). A
 * hole that overflows the outline breaks THREE.ShapeUtils.triangulateShape
 * (self-intersecting triangles → a garbled/missing face), so we DROP it rather
 * than emit a broken pane. The hole and its glass both consume this result, so
 * they can never diverge.
 */
function clampOpening(strip: StripEdge, bLo: number, bHi: number, o: WindowOpening): WindowOpening | null {
  if (o.w > bHi - bLo - 2 * WINDOW_INSET || o.h > strip.edgeLen - 2 * WINDOW_INSET) return null;
  const along = Math.max(bLo + o.w / 2 + WINDOW_INSET, Math.min(bHi - o.w / 2 - WINDOW_INSET, o.along));
  const across = Math.max(o.h / 2 + WINDOW_INSET, Math.min(strip.edgeLen - o.h / 2 - WINDOW_INSET, o.across));
  return { ...o, along, across };
}

/** Map + clamp a surface's raw openings to the ones that actually fit. */
function clampedOpenings(
  raw: WindowOpening[] | undefined,
  strip: StripEdge,
  bLo: number,
  bHi: number,
): WindowOpening[] {
  const out: WindowOpening[] = [];
  if (raw) {
    for (const o of raw) {
      const c = clampOpening(strip, bLo, bHi, o);
      if (c) out.push(c);
    }
  }
  return out;
}

/**
 * 🪟 A hull STRIP face, spanning the extrude axis [bLo, bHi] (the whole
 * [−longHalf, longHalf] unless a cupola shortens it) × across
 * [0, edgeLen]. No openings ⇒ a plain quad (the same 4 world corners as the
 * legacy per-edge quad); with openings ⇒ a ShapeGeometry (strip rect minus
 * rounded-rect window holes), triangulated in strip-local (u=along, v=across)
 * then each vertex mapped to world via remapStripToWorld — no orientation math
 * to get wrong. Works for every surface: vertical walls, 45° eaves/chamfers,
 * and the horizontal ridge / basement floor alike. `openings` are already
 * clamped-to-fit (clampedOpenings) by the caller. 🚪 `notches` (side walls only)
 * are door apertures: they reshape the OUTLINE rather than adding holes — see
 * notchedFaceOutline — and the caller has already dropped any window in their way.
 */
function stripGeometry(
  narrowAxis: NarrowAxis,
  strip: StripEdge,
  bLo: number,
  bHi: number,
  openings: WindowOpening[],
  notches: readonly DoorNotch[] = [],
): THREE.BufferGeometry {
  const { p0, dir, edgeLen } = strip;
  if (openings.length === 0 && notches.length === 0) {
    // Strip-local UVs in METRES (u = along, v = across) so a wallpaper texture
    // tiles at a fixed per-metre scale — matching the ShapeGeometry path below,
    // whose UVs are the shape's own (along, across) coords.
    return quadGeometry(
      stripToWorld(narrowAxis, strip, bLo, 0),
      stripToWorld(narrowAxis, strip, bLo, edgeLen),
      stripToWorld(narrowAxis, strip, bHi, edgeLen),
      stripToWorld(narrowAxis, strip, bHi, 0),
      [
        { u: bLo, v: 0 },
        { u: bLo, v: edgeLen },
        { u: bHi, v: edgeLen },
        { u: bHi, v: 0 },
      ],
    );
  }
  const shape = faceShape(notchedFaceOutline(bLo, bHi, edgeLen, notches));
  for (const o of openings) {
    shape.holes.push(roundedRectPath(o.along, o.across, o.w, o.h, o.r));
  }
  return remapStripToWorld(new THREE.ShapeGeometry(shape), narrowAxis, p0, dir);
}

/** Remap a ShapeGeometry built in END-CAP-local coords (x = narrow-axis `a`,
 *  y = height) onto the cap standing at `along` on the extrude axis — the cap
 *  twin of remapStripToWorld. UVs stay the shape's own (a, y) metres. */
function remapCapToWorld(
  geo: THREE.BufferGeometry,
  narrowAxis: NarrowAxis,
  along: number,
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const world = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getX(i);
    const y = pos.getY(i);
    const w = sectionToWorld(narrowAxis, a, y, along);
    world[i * 3] = w.x;
    world[i * 3 + 1] = w.y;
    world[i * 3 + 2] = w.z;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(world, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 🚪 An end cap's wall band [−halfWidth, halfWidth] × [0, wallHeight], notched
 *  open at its doors. Cap-local (x = narrow-axis `a`, y = height), at `along`. */
function capWallBandGeometry(
  narrowAxis: NarrowAxis,
  along: number,
  halfWidth: number,
  wallHeight: number,
  notches: readonly DoorNotch[],
): THREE.BufferGeometry {
  const shape = faceShape(notchedFaceOutline(-halfWidth, halfWidth, wallHeight, notches));
  return remapCapToWorld(new THREE.ShapeGeometry(shape), narrowAxis, along);
}

// ── 🚪 Door apertures (#159) ─────────────────────────────────────────────────
//
// A door stands ON the floor, so its aperture reaches the bottom edge of the
// face it is cut from. That rules out the window path: a ShapeGeometry hole has
// to sit strictly inside its outline (WINDOW_INSET), so a door pushed through
// clampOpening comes out lifted off the floor — a sill across the threshold, a
// cut above the frame — and a hole drawn ON the outline instead hands Earcut a
// degenerate polygon. A door is therefore a NOTCH in the face's own outline:
// the floor line steps up and over each aperture. The polygon stays simple
// however the apertures fall, and the window holes are left exactly as they
// were. One path serves all four vertical faces (side walls and end caps).

/** The four vertical hull faces a door can stand in: the two side-wall strips
 *  and the two end-cap wall bands. */
export type HullDoorFace = 'wall-neg' | 'wall-pos' | 'cap-neg' | 'cap-pos';

/** One aperture on a vertical face, in that face's own 2-D frame: `lo`..`hi`
 *  along the face, from the floor up to `top`. */
export interface DoorNotch {
  lo: number;
  hi: number;
  top: number;
}

/** Wall kept at a face's two ends and under its top edge, so a notch can never
 *  swallow a corner of the outline (the door-side twin of WINDOW_INSET). */
const DOOR_FACE_INSET = 0.05;
/** An aperture narrower or lower than this is noise, not a door. */
const MIN_NOTCH = 1e-3;
/** Two notch edges closer than this are the same edge. */
const NOTCH_EPS = 1e-6;

/** Which vertical hull face a room wall is. The side walls stand on the NARROW
 *  axis and the end caps on the long one (hullSection.ts); −/+ carries over. */
export function doorFace(narrowAxis: NarrowAxis, wall: HullDoorOpening['wall']): HullDoorFace {
  const onNarrowAxis = (wall === 'x-' || wall === 'x+') === (narrowAxis === 'x');
  const neg = wall === 'x-' || wall === 'y-';
  if (onNarrowAxis) return neg ? 'wall-neg' : 'wall-pos';
  return neg ? 'cap-neg' : 'cap-pos';
}

/**
 * Every door as a notch on the face it stands in — clamped to that face, then
 * merged (mergeNotches). A door's `lateral` is a WORLD coordinate along its
 * wall, which is exactly the face's own along-axis (a side wall runs the long
 * axis, an end cap spans the narrow one), so nothing is mirrored per side.
 * Door records cross the peer trust boundary: a non-finite or empty one is
 * skipped rather than allowed to poison the outline.
 */
export function doorNotchesByFace(
  profile: Pick<OctagonProfile, 'narrowAxis' | 'narrowHalf' | 'longHalf' | 'wallHeight'>,
  doors: readonly HullDoorOpening[],
): Record<HullDoorFace, DoorNotch[]> {
  const raw: Record<HullDoorFace, DoorNotch[]> = {
    'wall-neg': [],
    'wall-pos': [],
    'cap-neg': [],
    'cap-pos': [],
  };
  const top = (height: number) => Math.min(profile.wallHeight - DOOR_FACE_INSET, height);
  for (const door of doors) {
    if (!Number.isFinite(door.lateral) || !Number.isFinite(door.width) || !Number.isFinite(door.height)) continue;
    const face = doorFace(profile.narrowAxis, door.wall);
    const faceHalf = face === 'wall-neg' || face === 'wall-pos' ? profile.longHalf : profile.narrowHalf;
    const limit = faceHalf - DOOR_FACE_INSET;
    const notch = {
      lo: Math.max(-limit, door.lateral - door.width / 2),
      hi: Math.min(limit, door.lateral + door.width / 2),
      top: top(door.height),
    };
    if (notch.hi - notch.lo < MIN_NOTCH || notch.top < MIN_NOTCH) continue;
    raw[face].push(notch);
  }
  return {
    'wall-neg': mergeNotches(raw['wall-neg']),
    'wall-pos': mergeNotches(raw['wall-pos']),
    'cap-neg': mergeNotches(raw['cap-neg']),
    'cap-pos': mergeNotches(raw['cap-pos']),
  };
}

/**
 * Overlapping or touching notches → a left-to-right SKYLINE of disjoint spans,
 * each as tall as the tallest aperture over it, equal-height neighbours fused.
 * The editor keeps door centres MIN_DOOR_GAP apart, so real rooms never reach
 * this — but the outline walk below needs sorted, disjoint spans to stay a
 * simple polygon, and the input is peer-written.
 */
function mergeNotches(src: readonly DoorNotch[]): DoorNotch[] {
  if (src.length <= 1) return src.map((n) => ({ ...n }));
  const cuts = [...new Set(src.flatMap((n) => [n.lo, n.hi]))].sort((a, b) => a - b);
  const spans: DoorNotch[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const lo = cuts[i];
    const hi = cuts[i + 1];
    if (hi - lo <= NOTCH_EPS) continue;
    const mid = (lo + hi) / 2;
    let top = 0;
    for (const n of src) {
      if (mid >= n.lo && mid <= n.hi) top = Math.max(top, n.top);
    }
    if (top <= 0) continue; // a stretch of wall between two doors
    const prev = spans[spans.length - 1];
    if (prev && Math.abs(prev.top - top) <= NOTCH_EPS && Math.abs(prev.hi - lo) <= NOTCH_EPS) {
      prev.hi = hi;
    } else {
      spans.push({ lo, hi, top });
    }
  }
  return spans;
}

/**
 * The outline of a vertical face [uMin, uMax] × [0, vMax] with its door notches
 * taken out of the bottom edge: along the floor, up and over each aperture (a
 * step where two of different heights touch), back down, then round the top.
 * `notches` must be sorted, disjoint and strictly inside the face — what
 * doorNotchesByFace returns. No notches ⇒ the plain rectangle.
 */
export function notchedFaceOutline(
  uMin: number,
  uMax: number,
  vMax: number,
  notches: readonly DoorNotch[],
): Array<{ u: number; v: number }> {
  const pts: Array<{ u: number; v: number }> = [{ u: uMin, v: 0 }];
  let over: DoorNotch | null = null; // the aperture whose top edge we are on
  for (const n of notches) {
    if (over && n.lo - over.hi > NOTCH_EPS) {
      pts.push({ u: over.hi, v: 0 }); // wall between them: back to the floor
      over = null;
    }
    if (!over) pts.push({ u: n.lo, v: 0 });
    pts.push({ u: n.lo, v: n.top }, { u: n.hi, v: n.top });
    over = n;
  }
  if (over) pts.push({ u: over.hi, v: 0 });
  pts.push({ u: uMax, v: 0 }, { u: uMax, v: vMax }, { u: uMin, v: vMax });
  return pts;
}

/** A THREE.Shape from an outline (x = u, y = v). */
function faceShape(outline: ReadonlyArray<{ u: number; v: number }>): THREE.Shape {
  const shape = new THREE.Shape();
  outline.forEach((p, i) => (i === 0 ? shape.moveTo(p.u, p.v) : shape.lineTo(p.u, p.v)));
  shape.closePath();
  return shape;
}

/** True when a (clamped) wall window would touch a door aperture, WINDOW_INSET
 *  of wall between them included. A window wholly above a door — a transom —
 *  is clear of it and stays. */
function openingHitsNotch(o: WindowOpening, notches: readonly DoorNotch[]): boolean {
  const lo = o.along - o.w / 2 - WINDOW_INSET;
  const hi = o.along + o.w / 2 + WINDOW_INSET;
  const bottom = o.across - o.h / 2 - WINDOW_INSET;
  return notches.some((n) => lo < n.hi && hi > n.lo && bottom < n.top);
}

/** A UV per quad corner (a, b, c, d). */
type CornerUvs = [
  { u: number; v: number },
  { u: number; v: number },
  { u: number; v: number },
  { u: number; v: number },
];

/** A double-sided quad (two triangles a-b-c / a-c-d) from four world corners.
 *  Optional `uvs` (per corner a,b,c,d) attach a UV attribute in the same winding
 *  — used to tile a wallpaper texture. */
function quadGeometry(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  c: { x: number; y: number; z: number },
  d: { x: number; y: number; z: number },
  uvs?: CornerUvs,
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array([
    a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
    a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (uvs) {
    const [ua, ub, uc, ud] = uvs;
    geo.setAttribute(
      'uv',
      new THREE.BufferAttribute(
        new Float32Array([
          ua.u, ua.v, ub.u, ub.v, uc.u, uc.v,
          ua.u, ua.v, uc.u, uc.v, ud.u, ud.v,
        ]),
        2,
      ),
    );
  }
  geo.computeVertexNormals();
  return geo;
}

/** The octagon outline filled at along-axis coordinate `b`, fan-triangulated.
 *  UVs are the section's own (a, y) metres, so a hull skin tiles the end at
 *  the same scale as the barrel. */
function capGeometry(profile: OctagonProfile, b: number): THREE.BufferGeometry {
  const { narrowAxis, outline } = profile;
  const verts: number[] = [];
  const uvs: number[] = [];
  const n = outline.length;
  // Fan from vertex 0.
  for (let i = 1; i < n - 1; i++) {
    for (const idx of [0, i, i + 1]) {
      const p = outline[idx];
      const w = sectionToWorld(narrowAxis, p.a, p.y, b);
      verts.push(w.x, w.y, w.z);
      uvs.push(p.a, p.y);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geo.computeVertexNormals();
  return geo;
}

// ── 🔭 Cupola end wall (cupola.ts) ──────────────────────────────────────────

/** Width (m) of the frame round each cupola pane. */
const CUPOLA_FRAME = 0.14;

/** The extrude-axis run the barrel strips cover (cupola.cupolaStripRun — the
 *  window editor clamps to the same run). */
function stripRun(profile: OctagonProfile, cupolas: readonly CupolaPlan[]): [number, number] {
  return cupolaStripRun(cupolas, profile.longHalf);
}

/** Door notches trimmed to a shortened side wall (DOOR_FACE_INSET kept at its
 *  ends, as doorNotchesByFace does for the full wall). */
function clipNotches(notches: readonly DoorNotch[], lo: number, hi: number): DoorNotch[] {
  const out: DoorNotch[] = [];
  for (const n of notches) {
    const clipped = { lo: Math.max(n.lo, lo + DOOR_FACE_INSET), hi: Math.min(n.hi, hi - DOOR_FACE_INSET), top: n.top };
    if (clipped.hi - clipped.lo >= MIN_NOTCH) out.push(clipped);
  }
  return out;
}

type V3 = { x: number; y: number; z: number };

/** One flat piece of the cupola: a frustum face or a band of the tip window. */
export interface CupolaPiece {
  /** The hull region it continues — decides its colour and its cutaway. */
  region: 'wall' | 'roof' | 'basement';
  /** Corners in world space, in order round the (planar, convex) piece. */
  corners: V3[];
  /** Outward plan normal (the cutaway's near/far test; walls only matter). */
  normal: { x: number; z: number };
}

/**
 * The cupola as flat pieces: the 8 frustum faces (face i joins base-octagon
 * edge i at `b0` to tip-octagon edge i at the end plane) and the tip window
 * cut into the same three bands as an end cap — wall band, roof gable,
 * basement gable — so each band follows its region's cutaway. Degenerate
 * pieces (a basement-less room's lower faces) are left out.
 */
export function cupolaPieces(plan: CupolaPlan): CupolaPiece[] {
  const { profile, sign, b0, tipB, depth } = plan;
  const { narrowAxis, outline, edges } = profile;
  const tip = cupolaTipOutline(profile, depth);
  const w = (p: SectionPoint, b: number) => sectionToWorld(narrowAxis, p.a, p.y, b);
  const regionOf = (kind: SectionEdge['kind']): CupolaPiece['region'] =>
    kind === 'wall' ? 'wall' : kind.startsWith('roof') ? 'roof' : 'basement';
  const pieces: CupolaPiece[] = [];
  const capNormal = verticalFaceNormal(narrowAxis, sign > 0 ? 'cap-pos' : 'cap-neg');

  for (const edge of edges) {
    const corners = [w(outline[edge.from], b0), w(outline[edge.to], b0), w(tip[edge.to], tipB), w(tip[edge.from], tipB)];
    // Plan normal: the face leans out along the extrude axis and, for the two
    // wall faces, out to its side too (a 45° cut corner).
    const side = edge.kind === 'wall' ? Math.sign(outline[edge.from].a) : 0;
    const n = side === 0 ? capNormal : planNormal(narrowAxis, side, sign);
    pieces.push({ region: regionOf(edge.kind), corners, normal: n });
  }
  // Tip window bands: vertices 0,1,4,5 are the wall band; 1-4 the roof
  // gable; 5,6,7,0 the basement gable (same indices as the outline).
  const band = (idx: number[]) => idx.map((i) => w(tip[i], tipB));
  pieces.push({ region: 'wall', corners: band([0, 1, 4, 5]), normal: capNormal });
  pieces.push({ region: 'roof', corners: band([1, 2, 3, 4]), normal: capNormal });
  pieces.push({ region: 'basement', corners: band([5, 6, 7, 0]), normal: capNormal });
  return pieces.filter((p) => polygonArea3(p.corners) > 1e-4);
}

/** Unit plan normal leaning `side` along the narrow axis and `sign` along the
 *  extrude axis (a 45° diagonal). */
function planNormal(narrowAxis: NarrowAxis, side: number, sign: number): { x: number; z: number } {
  const s = Math.SQRT1_2;
  return narrowAxis === 'x' ? { x: side * s, z: sign * s } : { x: sign * s, z: side * s };
}

function sub(a: V3, b: V3): V3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function cross(a: V3, b: V3): V3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function dot(a: V3, b: V3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function norm(a: V3): V3 {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

/** Area of a planar 3-D polygon (Newell). */
function polygonArea3(pts: V3[]): number {
  let n: V3 = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < pts.length; i++) {
    const c = cross(pts[i], pts[(i + 1) % pts.length]);
    n = { x: n.x + c.x, y: n.y + c.y, z: n.z + c.z };
  }
  return Math.hypot(n.x, n.y, n.z) / 2;
}

/** Inset a convex CCW 2-D polygon by `d` (each edge moved inward, adjacent
 *  lines intersected). Null when the inset would turn it inside out. Edges
 *  shorter than a hair are dropped first so a near-triangle insets cleanly. */
function insetConvex(pts: Array<{ u: number; v: number }>, d: number): Array<{ u: number; v: number }> | null {
  const poly = pts.filter((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return Math.hypot(q.u - p.u, q.v - p.v) > 1e-6;
  });
  const n = poly.length;
  if (n < 3) return null;
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n];
    const len = Math.hypot(q.u - p.u, q.v - p.v);
    const du = (q.u - p.u) / len;
    const dv = (q.v - p.v) / len;
    // CCW ⇒ the interior is to the LEFT: inward normal (−dv, du).
    return { pu: p.u - dv * d, pv: p.v + du * d, du, dv };
  });
  const out: Array<{ u: number; v: number }> = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i + n - 1) % n];
    const l2 = lines[i];
    const den = l1.du * l2.dv - l1.dv * l2.du;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((l2.pu - l1.pu) * l2.dv - (l2.pv - l1.pv) * l2.du) / den;
    out.push({ u: l1.pu + l1.du * t, v: l1.pv + l1.dv * t });
  }
  // Inside out? Every inset edge must still run the way its source edge did.
  for (let i = 0; i < n; i++) {
    const a = out[i];
    const b = out[(i + 1) % n];
    if ((b.u - a.u) * lines[i].du + (b.v - a.v) * lines[i].dv <= 1e-4) return null;
  }
  return out;
}

/**
 * A framed pane on a planar convex 3-D polygon: the `frame`-wide border as
 * one geometry and the glass inside it as another. A piece too small to hold
 * a pane is all frame (glass null). Null only for a degenerate polygon.
 */
function framedPane(corners: V3[], frame: number): { frame: THREE.BufferGeometry; glass: THREE.BufferGeometry | null } | null {
  if (corners.length < 3 || polygonArea3(corners) < 1e-6) return null;
  const o = corners[0];
  // Face basis: u along the first non-degenerate edge, v in-plane, CCW order.
  let e = sub(corners[1], o);
  if (Math.hypot(e.x, e.y, e.z) < 1e-6) e = sub(corners[2], o);
  const u = norm(e);
  let nrm: V3 = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < corners.length; i++) {
    const c = cross(corners[i], corners[(i + 1) % corners.length]);
    nrm = { x: nrm.x + c.x, y: nrm.y + c.y, z: nrm.z + c.z };
  }
  nrm = norm(nrm);
  const v = cross(nrm, u); // with Newell's normal the corners run CCW in (u, v)
  const flat = corners.map((p) => {
    const r = sub(p, o);
    return { u: dot(r, u), v: dot(r, v) };
  });
  const toWorld = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
    const pos = geo.attributes.position;
    const out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const a = pos.getX(i);
      const b = pos.getY(i);
      out[i * 3] = o.x + u.x * a + v.x * b;
      out[i * 3 + 1] = o.y + u.y * a + v.y * b;
      out[i * 3 + 2] = o.z + u.z * a + v.z * b;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
    geo.computeVertexNormals();
    return geo;
  };
  const shapeOf = (pts: Array<{ u: number; v: number }>, P: typeof THREE.Shape | typeof THREE.Path) => {
    const s = new P();
    pts.forEach((p, i) => (i === 0 ? s.moveTo(p.u, p.v) : s.lineTo(p.u, p.v)));
    s.closePath();
    return s;
  };
  const inner = insetConvex(flat, frame);
  const outer = shapeOf(flat, THREE.Shape) as THREE.Shape;
  if (!inner) return { frame: toWorld(new THREE.ShapeGeometry(outer)), glass: null };
  outer.holes.push(shapeOf(inner, THREE.Path));
  return {
    frame: toWorld(new THREE.ShapeGeometry(outer)),
    glass: toWorld(new THREE.ShapeGeometry(shapeOf(inner, THREE.Shape) as THREE.Shape)),
  };
}
