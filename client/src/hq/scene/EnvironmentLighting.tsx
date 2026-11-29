// The tower's light and air: Day / Dusk / Night (and rain) presets, reflections taken from the same sky you see,
// a sun whose shadows tighten around whatever you're looking at (the whole tower, one floor, or the few metres around
// you in walk mode) so they stay crisp, a pool of ceiling lights that follows the focus, exponential fog, the rain
// and dust, and the post-processing chain for the current graphics tier.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuildingFloor, LightingMode } from '../../../../shared/hqTypes';
import { FLOOR_H, TOWER_HALF_W } from '../../../../shared/buildingLayout';
import type { Weather } from '../hqStore';
import type { TierSpec } from '../quality';
import { walkLive } from '../walk/walkState';
import { DustMotes, Rain, useWetSurfaces } from './Atmosphere';
import { CityBackdrop, PassingTraffic, SKY_FRAG, SKY_VERT, applySkyTheme, makeSkyUniforms } from './CityBackdrop';
import { PostPipeline } from './PostPipeline';

interface LightingPreset {
  fog: string;
  fogDensity: number;
  sunPos: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  interiorIntensity: number;
  interiorColor: string;
  envIntensity: number;
  exposure: number;
}

const PRESETS: Record<LightingMode, LightingPreset> = {
  day: {
    fog: '#c9dcec',
    fogDensity: 0.0052,
    // Low enough to reach well into the open-fronted floors: long patches of sun across desks and floorboards.
    sunPos: [30, 27, 42],
    sunColor: '#fff0d8',
    sunIntensity: 3.3,
    hemiSky: '#cfe4fb',
    hemiGround: '#6e6152',
    hemiIntensity: 0.48,
    interiorIntensity: 5,
    interiorColor: '#ffeccc',
    envIntensity: 0.5,
    exposure: 1.0,
  },
  dusk: {
    fog: '#4a3150',
    fogDensity: 0.0068,
    sunPos: [-32, 16, 26],
    sunColor: '#ff9a5c',
    sunIntensity: 2.2,
    hemiSky: '#7d629c',
    hemiGround: '#2f242c',
    hemiIntensity: 0.5,
    interiorIntensity: 11,
    interiorColor: '#ffd7a0',
    envIntensity: 0.55,
    exposure: 0.98,
  },
  night: {
    fog: '#0d1424',
    fogDensity: 0.0075,
    sunPos: [-18, 34, 24],
    sunColor: '#8cb4ff',
    sunIntensity: 0.7,
    hemiSky: '#1b2b4a',
    hemiGround: '#111622',
    hemiIntensity: 0.34,
    interiorIntensity: 15,
    interiorColor: '#ffd49a',
    envIntensity: 0.4,
    exposure: 0.96,
  },
};

const RAIN_FOG: Record<LightingMode, string> = { day: '#9aa8b5', dusk: '#3e3442', night: '#0c111c' };

/** Reflections rendered from the sky shader itself, so chrome and glass pick up the real time of day. */
function SkyReflections({ mode, rain, intensity }: { mode: LightingMode; rain: boolean; intensity: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new THREE.Scene();
    const uniforms = makeSkyUniforms();
    applySkyTheme(uniforms, mode, rain);
    uniforms.uTime.value = 40;
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat);
    envScene.add(sky);
    // A dark ground below the horizon and a couple of soft bright panels: interiors get believable highlights.
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(48, 24).rotateX(-Math.PI / 2).translate(0, -4, 0),
      new THREE.MeshBasicMaterial({ color: mode === 'day' ? '#55504a' : '#141418' }),
    );
    envScene.add(ground);
    const panelMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.35) });
    for (const x of [-14, 14]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(10, 3), panelMat);
      panel.position.set(x, 12, 0);
      panel.lookAt(0, 0, 0);
      envScene.add(panel);
    }
    const rt = pmrem.fromScene(envScene, 0.02);
    scene.environment = rt.texture;
    return () => {
      scene.environment = null;
      rt.dispose();
      pmrem.dispose();
      envScene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      skyMat.dispose();
      panelMat.dispose();
    };
  }, [gl, scene, mode, rain]);

  useEffect(() => {
    scene.environmentIntensity = intensity;
  }, [scene, intensity]);

  return null;
}

/** Where the light should concentrate this frame. */
function focusOf(selectedFloorIndex: number | null, floors: BuildingFloor[]): { kind: 'walk' | 'floor' | 'tower'; x: number; y: number; z: number } {
  if (walkLive.active) return { kind: 'walk', x: walkLive.x, y: walkLive.y, z: walkLive.z };
  if (selectedFloorIndex !== null) {
    const f = floors.find((fl) => fl.index === selectedFloorIndex);
    if (f) return { kind: 'floor', x: 0, y: f.yElevation, z: 0 };
  }
  return { kind: 'tower', x: 0, y: 0, z: 0 };
}

/** The sun (or moon): a shadow frustum fitted to the focus and snapped to whole shadow texels so edges don't crawl. */
function SunLight({
  preset,
  spec,
  towerHeight,
  selectedFloorIndex,
  floors,
}: {
  preset: LightingPreset;
  spec: TierSpec;
  towerHeight: number;
  selectedFloorIndex: number | null;
  floors: BuildingFloor[];
}) {
  const light = useMemo(() => {
    const l = new THREE.DirectionalLight();
    l.castShadow = true;
    l.shadow.bias = -0.00025;
    l.shadow.normalBias = 0.03;
    return l;
  }, []);
  const scratch = useMemo(
    () => ({ dir: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), c: new THREE.Vector3(), last: '' }),
    [],
  );

  useEffect(() => {
    light.color.set(preset.sunColor);
    light.intensity = preset.sunIntensity;
  }, [light, preset]);

  useEffect(() => {
    light.shadow.mapSize.set(spec.shadowMapSize, spec.shadowMapSize);
    light.shadow.radius = spec.shadowRadius;
    light.shadow.map?.dispose();
    light.shadow.map = null;
  }, [light, spec.shadowMapSize, spec.shadowRadius]);

  useEffect(() => () => light.dispose(), [light]);

  useFrame(() => {
    const f = focusOf(selectedFloorIndex, floors);
    const cam = light.shadow.camera;
    const { dir, x, y, c } = scratch;
    dir.set(...preset.sunPos).normalize();
    let half: number;
    if (f.kind === 'tower') {
      half = Math.max(30, towerHeight * 0.62);
      c.set(0, towerHeight * 0.45, 0);
    } else if (f.kind === 'floor') {
      half = 15;
      c.set(0, f.y + 1.8, 0);
    } else {
      half = 12;
      c.set(f.x, f.y + 1.2, f.z);
    }
    // Snap the centre to the shadow map's texel grid, in the light's own frame.
    x.crossVectors(THREE.Object3D.DEFAULT_UP, dir).normalize();
    y.crossVectors(dir, x);
    const texel = (half * 2) / spec.shadowMapSize;
    const px = Math.round(c.dot(x) / texel) * texel;
    const py = Math.round(c.dot(y) / texel) * texel;
    const pz = c.dot(dir);
    c.copy(x).multiplyScalar(px).addScaledVector(y, py).addScaledVector(dir, pz);

    light.target.position.copy(c);
    light.position.copy(c).addScaledVector(dir, 70);
    light.target.updateMatrixWorld();
    const key = `${half}`;
    if (scratch.last !== key) {
      scratch.last = key;
      cam.left = -half;
      cam.right = half;
      cam.top = half;
      cam.bottom = -half;
      cam.near = 1;
      cam.far = 70 + half * 2.2;
      cam.updateProjectionMatrix();
    }
  });

  return (
    <>
      <primitive object={light} />
      <primitive object={light.target} />
    </>
  );
}

const POOL = 6;

/** Six ceiling lights shared by the whole tower: one per floor from afar, four on your floor (and one above and below)
 * when you're on it. The count never changes, so no shader ever recompiles as you move. */
function InteriorLightPool({
  preset,
  floors,
  selectedFloorIndex,
}: {
  preset: LightingPreset;
  floors: BuildingFloor[];
  selectedFloorIndex: number | null;
}) {
  const lights = useRef<Array<THREE.PointLight | null>>([]);
  const interior = useMemo(() => floors.filter((f) => f.theme !== 'rooftop'), [floors]);

  useFrame(() => {
    const f = focusOf(selectedFloorIndex, floors);
    const slots: Array<[number, number, number, number]> = [];
    if (f.kind === 'tower' || interior.length === 0) {
      const step = Math.max(1, interior.length / POOL);
      for (let i = 0; i < POOL; i++) {
        const fl = interior[Math.min(interior.length - 1, Math.floor(i * step))];
        if (fl) slots.push([i % 2 === 0 ? -3.5 : 3.5, fl.yElevation + FLOOR_H - 0.6, 0.6, 1.25]);
      }
    } else {
      const lvl = Math.round(f.y / FLOOR_H);
      const y = lvl * FLOOR_H + FLOOR_H - 0.6;
      for (const x of [-TOWER_HALF_W * 0.68, -TOWER_HALF_W * 0.23, TOWER_HALF_W * 0.23, TOWER_HALF_W * 0.68]) {
        slots.push([x, y, 0.4, 0.85]);
      }
      slots.push([0, y - FLOOR_H, 0.4, 1.2]);
      slots.push([0, y + FLOOR_H, 0.4, 1.2]);
    }
    for (let i = 0; i < POOL; i++) {
      const l = lights.current[i];
      if (!l) continue;
      const s = slots[i];
      if (!s || s[1] > floors.length * FLOOR_H - 0.5 || s[1] < 0) {
        l.intensity = 0;
        continue;
      }
      l.position.set(s[0], s[1], s[2]);
      l.intensity = preset.interiorIntensity * s[3];
    }
  });

  return (
    <>
      {Array.from({ length: POOL }, (_, i) => (
        <pointLight
          key={i}
          ref={(el) => {
            lights.current[i] = el;
          }}
          distance={15}
          decay={1.35}
          color={preset.interiorColor}
        />
      ))}
    </>
  );
}

export function EnvironmentLighting({
  mode,
  floors,
  bloomEnabled = true,
  spec,
  weather,
  walking,
  selectedFloorIndex,
}: {
  mode: LightingMode;
  floors: BuildingFloor[];
  bloomEnabled?: boolean;
  spec: TierSpec;
  weather: Weather;
  walking: boolean;
  selectedFloorIndex: number | null;
}) {
  const scene = useThree((s) => s.scene);
  const preset = PRESETS[mode];
  const rain = weather === 'rain';
  const towerHeight = Math.max(24, floors.length * FLOOR_H);
  useWetSurfaces(rain);

  const fog = useMemo(() => new THREE.FogExp2('#c9dcec', 0.006), []);
  useEffect(() => {
    fog.color.set(rain ? RAIN_FOG[mode] : preset.fog);
    fog.density = preset.fogDensity * (rain ? 2.1 : 1);
    scene.fog = fog;
    return () => {
      scene.fog = null;
    };
  }, [fog, scene, preset, rain, mode]);

  return (
    <>
      <SkyReflections mode={mode} rain={rain} intensity={preset.envIntensity * (rain ? 0.8 : 1)} />
      <CityBackdrop lighting={mode} rain={rain} />
      <PassingTraffic lighting={mode} />

      <hemisphereLight args={[preset.hemiSky, preset.hemiGround, preset.hemiIntensity * (rain ? 1.15 : 1)]} />
      <SunLight
        preset={rain ? { ...preset, sunIntensity: preset.sunIntensity * 0.3 } : preset}
        spec={spec}
        towerHeight={towerHeight}
        selectedFloorIndex={selectedFloorIndex}
        floors={floors}
      />
      {/* Soft fill from the opposite side, no shadows. */}
      <directionalLight
        position={[-18, towerHeight * 0.85, 24]}
        intensity={mode === 'day' ? 0.45 : 0.32}
        color={mode === 'night' ? '#8ab0ff' : '#fff5e4'}
      />
      <InteriorLightPool preset={preset} floors={floors} selectedFloorIndex={selectedFloorIndex} />

      {mode !== 'day' && !rain && <NightSkyStars towerHeight={towerHeight} opacity={mode === 'night' ? 0.85 : 0.35} />}
      {rain && <Rain drops={spec.rainDrops} levels={floors.length} lighting={mode} />}
      {spec.dust && <DustMotes levels={floors.length} lighting={mode} />}

      <PostPipeline spec={spec} bloom={bloomEnabled} walking={walking} exposure={preset.exposure} />
    </>
  );
}

function NightSkyStars({ towerHeight, opacity }: { towerHeight: number; opacity: number }) {
  const positions = useMemo(() => {
    const pts = new Float32Array(180 * 3);
    for (let i = 0; i < 180; i++) {
      const a = (i * 137.5 * Math.PI) / 180;
      const r = 55 + (i % 7) * 6;
      pts[i * 3] = Math.cos(a) * r;
      pts[i * 3 + 1] = towerHeight * 0.4 + (i % 19) * 3.1;
      pts[i * 3 + 2] = -25 - Math.abs(Math.sin(a)) * 45;
    }
    return pts;
  }, [towerHeight]);

  return (
    <points userData={{ noCollide: true }}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.35} color="#dbeafe" transparent opacity={opacity} sizeAttenuation fog={false} />
    </points>
  );
}
