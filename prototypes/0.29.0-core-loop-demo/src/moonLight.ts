/**
 * ☀️ Sunlight on the moon: hard, low from one side, and the same in whichever
 * scene the moon is drawn (the room's, or the ore cutter's own). The lamps of
 * a room are much too dim for a landscape, so what the sun makes of the ground
 * and of the rocks on it is painted on them. The scene's lights add a little:
 * the drone's headlamp, and the glare of its beam.
 *
 * For what never turns: the ground, and rocks that lie still on it.
 */

import * as THREE from 'three';

/** Toward the sun, where the sky is brightest (renderer.ts). */
export const SUN: Readonly<THREE.Vector3> = new THREE.Vector3(0.8, 0.5, 0.35).normalize();

/** A facet's colour as it is in this light, facing `normal`, with `shadow` of
 *  the sun kept off it. Without air, all the light in a shadow comes off the
 *  ground around it, and off the planet. */
export function sunlit(color: THREE.Color, normal: THREE.Vector3, shadow = 0): THREE.Color {
  const sun = 1.15 * Math.max(0, normal.dot(SUN)) * (1 - shadow);
  color.r *= sun + 0.1;
  color.g *= sun + 0.115;
  color.b *= sun + 0.15;
  return color;
}

/** For facets that have it in their colours. */
export function sunlitMaterial(): THREE.MeshStandardMaterial {
  return withOwnGlow(new THREE.MeshStandardMaterial({
    vertexColors: true, color: new THREE.Color(0.35, 0.35, 0.35), emissive: 0xffffff, emissiveIntensity: 0.95,
    roughness: 1, metalness: 0, flatShading: true, fog: false,
  }));
}

/** Let what a material gives off have the colour of each corner, or of each
 *  instance, as what it reflects has. */
export function withOwnGlow(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor;\n#endif',
    );
  };
  material.customProgramCacheKey = () => 'own-glow';
  return material;
}
