// Realistic PBR lighting rig, procedural HDRI PMREM environment reflections,
// selective bloom post-processing, and Day / Dusk / Night sky & atmosphere.

import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { N8AOPostPass } from 'n8ao';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import type { BuildingFloor, LightingMode } from '../../../../shared/hqTypes';
import { FLOOR_H } from '../../../../shared/buildingLayout';
import { CityBackdrop, PassingTraffic } from './CityBackdrop';

interface LightingPreset {
  bg: string;
  fog: string;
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
    bg: '#b9d6ee',
    fog: '#c9dfef',
    sunPos: [26, 44, 32],
    sunColor: '#fff6e6',
    sunIntensity: 2.35,
    hemiSky: '#d8ecff',
    hemiGround: '#7a6c5a',
    hemiIntensity: 0.92,
    interiorIntensity: 1.05,
    interiorColor: '#fff3df',
    envIntensity: 0.72,
    exposure: 1.02,
  },
  dusk: {
    bg: '#2c2542',
    fog: '#3d2c4b',
    sunPos: [-32, 16, 26],
    sunColor: '#ff9658',
    sunIntensity: 1.45,
    hemiSky: '#7d629c',
    hemiGround: '#2f242c',
    hemiIntensity: 0.6,
    interiorIntensity: 2.35,
    interiorColor: '#ffdfa8',
    envIntensity: 0.45,
    exposure: 0.96,
  },
  night: {
    bg: '#090e1a',
    fog: '#0d1424',
    sunPos: [-18, 34, 24],
    sunColor: '#8cb4ff',
    sunIntensity: 0.55,
    hemiSky: '#1b2b4a',
    hemiGround: '#111622',
    hemiIntensity: 0.42,
    interiorIntensity: 3.1,
    interiorColor: '#ffd89a',
    envIntensity: 0.3,
    exposure: 0.95,
  },
};

/** Generate HDRI-style procedural PMREM environment texture for realistic PBR reflections. */
function ProceduralHdri({ intensity }: { intensity: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();
    const envScene = new RoomEnvironment();
    const rt = pmrem.fromScene(envScene, 0.04);
    scene.environment = rt.texture;
    scene.environmentIntensity = intensity;
    return () => {
      scene.environment = null;
      rt.dispose();
      envScene.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);

  useEffect(() => {
    scene.environmentIntensity = intensity;
  }, [scene, intensity]);

  return null;
}

/** GTA-6 / ArchViz Post-Processing: N8AO real-time ambient occlusion + selective Bloom + ACESFilmic. */
export function SelectiveBloomPipeline({ enabled }: { enabled: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);

  const composer = useMemo(() => {
    if (!enabled) return null;
    try {
      const samples = Math.min(4, gl.capabilities.maxSamples || 0);
      const c = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: samples });
      const renderPass = new RenderPass(scene, camera);
      c.addPass(renderPass);

      // Real-time screen-space ambient occlusion (N8AO) sharpens every architectural corner, desk leg & stair tread!
      try {
        const ao = new N8AOPostPass(scene, camera);
        ao.autoDetectTransparency = false;
        ao.configuration.halfRes = true;
        ao.configuration.aoSamples = 10;
        ao.configuration.denoiseSamples = 6;
        ao.configuration.denoiseRadius = 6;
        ao.configuration.aoRadius = 1.0;
        ao.configuration.distanceFalloff = 0.65;
        ao.configuration.intensity = 1.7;
        c.addPass(ao);
      } catch {
        // gracefully skip AO on limited WebGL contexts
      }

      const bloom = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 1.08,
        luminanceSmoothing: 0.22,
        intensity: 0.52,
        radius: 0.58,
      });
      const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
      const effectPass = new EffectPass(camera, bloom, toneMapping);
      c.addPass(effectPass);
      return c;
    } catch {
      return null;
    }
  }, [enabled, gl, scene, camera]);

  useEffect(() => {
    if (!composer) return;
    composer.setSize(size.width, size.height);
  }, [composer, size.width, size.height]);

  useEffect(() => {
    return () => {
      composer?.dispose();
    };
  }, [composer]);

  useFrame((_, delta) => {
    if (!composer) return;
    composer.render(Math.min(delta, 0.05));
  }, 1);

  return null;
}

export function EnvironmentLighting({
  mode,
  floors,
  bloomEnabled = true,
}: {
  mode: LightingMode;
  floors: BuildingFloor[];
  bloomEnabled?: boolean;
}) {
  const gl = useThree((s) => s.gl);
  const preset = PRESETS[mode];
  const towerHeight = Math.max(24, floors.length * FLOOR_H);

  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = preset.exposure;
  }, [gl, preset.exposure]);

  return (
    <>
      <fog attach="fog" args={[preset.fog, 72, 185]} />
      <ProceduralHdri intensity={preset.envIntensity} />
      <CityBackdrop lighting={mode} />
      <PassingTraffic lighting={mode} />

      <hemisphereLight args={[preset.hemiSky, preset.hemiGround, preset.hemiIntensity]} />

      {/* Main directional sun / moon key light with crisp 2048px PCFSoft shadows */}
      <directionalLight
        castShadow
        position={preset.sunPos}
        intensity={preset.sunIntensity}
        color={preset.sunColor}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={5}
        shadow-camera-far={130}
        shadow-camera-left={-28}
        shadow-camera-right={28}
        shadow-camera-top={towerHeight + 12}
        shadow-camera-bottom={-14}
        shadow-bias={-0.00035}
        shadow-normalBias={0.025}
      />

      {/* Soft angled bounce fill (positioned high & off-axis so monitors never catch white specular blobs) */}
      <directionalLight position={[-18, towerHeight * 0.85, 24]} intensity={mode === 'day' ? 0.58 : 0.42} color={mode === 'night' ? '#8ab0ff' : '#fff5e4'} />

      {/* 2 subtle high-ceiling ambient interior fills (far from back monitors to prevent screen glare!) */}
      <pointLight
        position={[-5.2, FLOOR_H * 1.6, 1.4]}
        intensity={preset.interiorIntensity * 2.2}
        distance={26}
        decay={1.65}
        color={preset.interiorColor}
      />
      <pointLight
        position={[5.2, FLOOR_H * 4.4, 1.4]}
        intensity={mode === 'day' ? 1.8 : 7.5}
        distance={28}
        decay={1.65}
        color="#ffd8a0"
      />

      {/* Subtle atmospheric stars at dusk / night */}
      {mode !== 'day' && <NightSkyStars towerHeight={towerHeight} opacity={mode === 'night' ? 0.85 : 0.35} />}

      <SelectiveBloomPipeline enabled={bloomEnabled} />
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
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.35} color="#dbeafe" transparent opacity={opacity} sizeAttenuation />
    </points>
  );
}
