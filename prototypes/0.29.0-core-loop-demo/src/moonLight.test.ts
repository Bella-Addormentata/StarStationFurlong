// moonLight.ts tests: what the sun makes of a facet, and that three.js still has
// the place where its glow is given a colour.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SUN, sunlit, withOwnGlow } from './moonLight';

const facing = (normal: THREE.Vector3, shadow = 0): THREE.Color => sunlit(new THREE.Color(0.5, 0.5, 0.5), normal, shadow);
const AWAY = SUN.clone().negate();

describe('sunlight', () => {
  it('falls on what faces the sun, less of it the more that turns away', () => {
    const aslant = new THREE.Vector3(0, 1, 0);
    expect(facing(SUN.clone()).r).toBeGreaterThan(1.5 * facing(aslant).r);
    expect(facing(aslant).r).toBeGreaterThan(4 * facing(AWAY).r);
  });

  it('leaves a shadow as dark as the far side, and bluer than what is lit', () => {
    expect(facing(SUN.clone(), 1)).toEqual(facing(AWAY));
    expect(facing(SUN.clone(), 0.5).r).toBeGreaterThan(facing(AWAY).r);
    const blue = ({ r, b }: THREE.Color): number => b / r;
    expect(blue(facing(AWAY))).toBeGreaterThan(1.3 * blue(facing(SUN.clone())));
  });
});

it('gives the glow of a material the colours of its facets', () => {
  const material = withOwnGlow(new THREE.MeshStandardMaterial({ vertexColors: true }));
  const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
  expect(shader.fragmentShader).toContain('totalEmissiveRadiance *= vColor;');
});
