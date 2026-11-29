// The air around and inside the tower: rain streaks that fall everywhere but under a roof (one draw call, moved on the
// GPU and wrapped around the camera), dust motes drifting through the rooms, and wet sheen on outdoor surfaces when
// it rains.

import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { LightingMode } from '../../../../shared/hqTypes';
import { FLOOR_H, TOWER_HALF_D, TOWER_HALF_W } from '../../../../shared/buildingLayout';
import { getPbrPalette } from './pbrMaterials';

const RAIN_BOX = 64;
const RAIN_H = 34;

const RAIN_VERT = /* glsl */ `
attribute vec4 seed; // x, z in the box; phase; 0 for a drop's head, 1 for its tail
uniform float uTime;
uniform vec3 uCam;
uniform float uRoofY;
uniform vec2 uHalf;
varying float vFade;
void main() {
  vec3 p;
  p.x = mod(seed.x - uCam.x + ${RAIN_BOX / 2}.0, ${RAIN_BOX}.0) + uCam.x - ${RAIN_BOX / 2}.0;
  p.z = mod(seed.y - uCam.z + ${RAIN_BOX / 2}.0, ${RAIN_BOX}.0) + uCam.z - ${RAIN_BOX / 2}.0;
  float fall = 15.0 + fract(seed.z * 7.13) * 5.0;
  float y = mod(seed.z * ${RAIN_H}.0 - uTime * fall, ${RAIN_H}.0);
  p.y = max(uCam.y - 8.0, -0.3) + y;
  // Slanted by the wind; the tail trails up and back.
  p.x += y * 0.06 + seed.w * 0.035;
  p.y += seed.w * 0.62;
  // Nothing falls through the tower: drops inside it below the roof are dropped.
  bool covered = abs(p.x) < uHalf.x && abs(p.z) < uHalf.y && p.y < uRoofY;
  vFade = covered || p.y < -0.25 ? 0.0 : (1.0 - seed.w * 0.85);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vFade *= smoothstep(${RAIN_BOX / 2}.0, 6.0, length(mv.xyz)) * smoothstep(0.3, 1.5, length(mv.xyz));
  gl_Position = projectionMatrix * mv;
}`;

const RAIN_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vFade;
void main() {
  if (vFade <= 0.001) discard;
  gl_FragColor = vec4(uColor, vFade * 0.42);
}`;

export function Rain({ drops, levels, lighting }: { drops: number; levels: number; lighting: LightingMode }) {
  const camera = useThree((s) => s.camera);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const seeds = new Float32Array(drops * 2 * 4);
    const pos = new Float32Array(drops * 2 * 3);
    for (let i = 0; i < drops; i++) {
      const x = Math.random() * RAIN_BOX;
      const z = Math.random() * RAIN_BOX;
      const ph = Math.random();
      for (let e = 0; e < 2; e++) seeds.set([x, z, ph, e], (i * 2 + e) * 4);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }, [drops]);
  useEffect(() => () => geo.dispose(), [geo]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RAIN_VERT,
        fragmentShader: RAIN_FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uCam: { value: new THREE.Vector3() },
          uRoofY: { value: 0 },
          uHalf: { value: new THREE.Vector2(TOWER_HALF_W + 0.8, TOWER_HALF_D + 0.1) },
          uColor: { value: new THREE.Color() },
        },
      }),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  useEffect(() => {
    mat.uniforms.uColor.value.set(lighting === 'day' ? '#c9d6e2' : lighting === 'dusk' ? '#b9a7b8' : '#7d8fb0');
    mat.uniforms.uRoofY.value = (levels - 1) * FLOOR_H;
  }, [lighting, levels, mat]);

  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime;
    mat.uniforms.uCam.value.copy(camera.position);
  });

  return <lineSegments geometry={geo} material={mat} frustumCulled={false} userData={{ noCollide: true }} />;
}

const DUST_VERT = /* glsl */ `
attribute vec3 seed;
uniform float uTime;
uniform float uSize;
varying float vA;
void main() {
  vec3 p = position;
  p.x += sin(uTime * 0.11 + seed.x * 6.28) * 0.35;
  p.y += sin(uTime * 0.07 + seed.y * 6.28) * 0.25;
  p.z += cos(uTime * 0.09 + seed.z * 6.28) * 0.35;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = -mv.z;
  vA = smoothstep(14.0, 3.0, d) * smoothstep(0.2, 1.0, d) * (0.5 + 0.5 * sin(uTime * 0.6 + seed.x * 40.0));
  gl_PointSize = uSize * (0.6 + seed.y) / max(d, 0.5);
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = dot(c, c);
  if (r > 0.25) discard;
  gl_FragColor = vec4(uColor, vA * (1.0 - r * 4.0) * 0.55);
}`;

/** Dust motes floating through every interior floor, catching the light. */
export function DustMotes({ levels, lighting }: { levels: number; lighting: LightingMode }) {
  const gl = useThree((s) => s.gl);
  const geo = useMemo(() => {
    const perFloor = 260;
    const interior = Math.max(1, levels - 1);
    const n = perFloor * interior;
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const f = Math.floor(i / perFloor);
      pos[i * 3] = (Math.random() * 2 - 1) * (TOWER_HALF_W - 0.6);
      pos[i * 3 + 1] = f * FLOOR_H + 0.3 + Math.random() * (FLOOR_H - 0.8);
      pos[i * 3 + 2] = (Math.random() * 2 - 1) * (TOWER_HALF_D - 0.4);
      seed.set([Math.random(), Math.random(), Math.random()], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    return g;
  }, [levels]);
  useEffect(() => () => geo.dispose(), [geo]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: DUST_VERT,
        fragmentShader: DUST_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uSize: { value: 22 }, uColor: { value: new THREE.Color() } },
      }),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  useEffect(() => {
    mat.uniforms.uColor.value.set(lighting === 'night' ? '#ffd9a0' : '#fff3dc');
  }, [lighting, mat]);

  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime;
    mat.uniforms.uSize.value = 22 * gl.getPixelRatio();
  });

  return <points geometry={geo} material={mat} frustumCulled={false} userData={{ noCollide: true }} />;
}

/** Outdoor surfaces go glossy in the rain (the roof deck, the street, the plaza's concrete). */
export function useWetSurfaces(rain: boolean) {
  useEffect(() => {
    const p = getPbrPalette();
    const wet: Array<[THREE.MeshStandardMaterial, number]> = [
      [p.cedarDeck, 0.2],
      [p.asphalt, 0.18],
      [p.concrete, 0.4],
      [p.lawn, 0.55],
    ];
    const before = wet.map(([m]) => [m.roughness, m.color.getHex()] as const);
    if (rain) {
      for (const [m, r] of wet) {
        m.roughness = r;
        m.color.multiplyScalar(0.78);
      }
    }
    return () => {
      wet.forEach(([m], i) => {
        m.roughness = before[i][0];
        m.color.setHex(before[i][1]);
      });
    };
  }, [rain]);
}
