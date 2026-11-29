// GTA-6 / Unreal ArchViz Atmospheric Sky Dome, Metropolitan Instanced City Skyline,
// Wet-Sheen Avenue Streetscape, Multi-Tiered Botanical Trees & Sculpted Modern Vehicles.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LightingMode } from '../../../../shared/hqTypes';
import { getPbrPalette } from './pbrMaterials';

export const SKY_VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * wp;
  gl_Position.z = gl_Position.w; // always behind everything
}`;

// Gradient sky with a sun halo, drifting fbm clouds that thicken into overcast when it rains, and a little dither so
// the dark gradients at night don't band.
export const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunGlow;
uniform float uTime;
uniform float uOvercast;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
varying vec3 vWorldPos;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main() {
  vec3 dir = normalize(vWorldPos);
  float elev = clamp(dir.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, elev));
  col = mix(col, uZenith, smoothstep(0.18, 0.78, elev));
  col = mix(uHorizon * 0.78, col, smoothstep(-0.08, 0.04, dir.y));
  vec3 sd = normalize(uSunDir);
  float sunDot = max(0.0, dot(dir, sd));
  float clear = 1.0 - uOvercast * 0.85;
  col += uSunColor * pow(sunDot, 10.0) * (0.35 * uSunGlow) * clear;
  col += uSunColor * pow(sunDot, 160.0) * (1.25 * uSunGlow) * clear;
  col += uSunColor * smoothstep(0.9993, 0.9997, sunDot) * 6.0 * uSunGlow * clear;

  // Clouds on a flat layer above, so they shrink toward the horizon.
  if (dir.y > 0.0) {
    vec2 uv = dir.xz / (dir.y + 0.12) * 1.4 + vec2(uTime * 0.006, uTime * 0.002);
    float n = fbm(uv);
    float cover = mix(0.56, 0.26, uOvercast);
    float c = smoothstep(cover, cover + 0.32, n) * smoothstep(0.0, 0.16, dir.y);
    float lit = clamp(0.55 + 0.45 * dot(sd, vec3(0.0, 1.0, 0.0)) + pow(sunDot, 6.0) * 0.6, 0.0, 1.4);
    vec3 cloud = mix(uCloudShade, uCloudLit, clamp(fbm(uv * 1.7 + 3.1) * lit, 0.0, 1.0));
    col = mix(col, cloud, c * mix(0.85, 1.0, uOvercast));
  }
  // Rain: a low grey lid over everything.
  vec3 grey = mix(uHorizon, uCloudShade, 0.55);
  col = mix(col, grey, uOvercast * 0.65 * smoothstep(-0.1, 0.5, dir.y));
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

export const SKY_THEMES: Record<
  LightingMode,
  {
    zenith: string;
    mid: string;
    horizon: string;
    sunDir: [number, number, number];
    sunColor: string;
    sunGlow: number;
    cloudLit: string;
    cloudShade: string;
  }
> = {
  day: {
    zenith: '#2563a6',
    mid: '#6cb0e0',
    horizon: '#dfeef8',
    sunDir: [0.55, 0.52, -0.65],
    sunColor: '#fff4d6',
    sunGlow: 1.0,
    cloudLit: '#ffffff',
    cloudShade: '#9fb2c8',
  },
  dusk: {
    // Signature GTA-6 Vice City golden-coral-violet coastal sunset gradient
    zenith: '#161436',
    mid: '#6c3568',
    horizon: '#f58453',
    sunDir: [-0.62, 0.14, -0.76],
    sunColor: '#ffaa5e',
    sunGlow: 1.55,
    cloudLit: '#ffb27a',
    cloudShade: '#3b2548',
  },
  night: {
    zenith: '#050814',
    mid: '#0c162d',
    horizon: '#1c2b48',
    sunDir: [-0.4, 0.45, -0.8],
    sunColor: '#9cc4ff',
    sunGlow: 0.45,
    cloudLit: '#2a3550',
    cloudShade: '#0b1120',
  },
};

/** Fresh uniforms for the sky shader in a lighting mode (shared by the dome and the reflection map). */
export function makeSkyUniforms() {
  return {
    uZenith: { value: new THREE.Color('#2563a6') },
    uMid: { value: new THREE.Color('#6cb0e0') },
    uHorizon: { value: new THREE.Color('#dfeef8') },
    uSunDir: { value: new THREE.Vector3(0.55, 0.52, -0.65) },
    uSunColor: { value: new THREE.Color('#fff4d6') },
    uSunGlow: { value: 1.0 },
    uTime: { value: 0 },
    uOvercast: { value: 0 },
    uCloudLit: { value: new THREE.Color('#ffffff') },
    uCloudShade: { value: new THREE.Color('#9fb2c8') },
  };
}

export function applySkyTheme(u: ReturnType<typeof makeSkyUniforms>, lighting: LightingMode, rain: boolean) {
  const t = SKY_THEMES[lighting];
  u.uZenith.value.set(t.zenith);
  u.uMid.value.set(t.mid);
  u.uHorizon.value.set(t.horizon);
  u.uSunDir.value.set(...t.sunDir);
  u.uSunColor.value.set(t.sunColor);
  u.uSunGlow.value = t.sunGlow;
  u.uCloudLit.value.set(t.cloudLit);
  u.uCloudShade.value.set(t.cloudShade);
  u.uOvercast.value = rain ? 1 : 0;
}

/** Procedural sleek architectural glass-curtain skyscraper facade with natural office floor clusters. */
function makeSkyscraperFacadeTexture(litRatio: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  // Dark structural steel-slate curtain-wall mullion backdrop
  ctx.fillStyle = '#0d131f';
  ctx.fillRect(0, 0, 512, 512);

  const cols = 16;
  const rows = 28;
  const cw = 512 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    // Horizontal spandrel concrete/metal floor slab band
    ctx.fillStyle = '#111826';
    ctx.fillRect(0, r * rh, 512, 4);

    // Office suites tend to be lit in realistic multi-window strips rather than noisy single-cell checkerboards
    const floorSeed = Math.sin(r * 93.7) * 43758.5453;
    const floorLitBias = (floorSeed - Math.floor(floorSeed)) < 0.48 ? 1.35 : 0.45;
    let runLit = false;
    let runTone = '#f3d49b';

    for (let col = 0; col < cols; col++) {
      if (col % 3 === 0) {
        const seed = Math.sin(r * 127.1 + col * 311.7) * 43758.5453;
        const frac = seed - Math.floor(seed);
        runLit = frac < litRatio * floorLitBias;
        runTone =
          frac < litRatio * 0.35
            ? '#e7c68b'
            : frac < litRatio * 0.68
              ? '#b9d4ee'
              : '#9fb5cc';
      }

      if (runLit) {
        // Subtle vertical gradient inside lit office glass (brighter ceiling fixtures, darker floor)
        const g = ctx.createLinearGradient(0, r * rh + 4, 0, (r + 1) * rh - 2);
        g.addColorStop(0, runTone);
        g.addColorStop(1, '#3d4c63');
        ctx.fillStyle = g;
      } else {
        // Sleek reflective tinted architectural glass pane
        ctx.fillStyle = (r + col) % 4 === 0 ? '#1b273a' : '#141e2e';
      }
      ctx.fillRect(col * cw + 2, r * rh + 4, cw - 4, rh - 6);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Atmospheric gradient Sky Dome + Metropolitan Instanced City Skyline. */
export function CityBackdrop({ lighting, rain = false }: { lighting: LightingMode; rain?: boolean }) {
  const skyUniforms = useMemo(() => makeSkyUniforms(), []);

  useEffect(() => applySkyTheme(skyUniforms, lighting, rain), [lighting, rain, skyUniforms]);
  useFrame(({ clock }) => {
    skyUniforms.uTime.value = clock.elapsedTime;
  });

  // Deterministic metropolitan skyline towers positioned around left, right, and rear vistas
  const towers = useMemo(() => {
    const list: Array<{ x: number; z: number; w: number; h: number; d: number; tone: string; beacon: boolean }> = [];
    const tones = ['#232d3d', '#2b3648', '#1f2836', '#333e50', '#273140'];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 1.44 - Math.PI * 0.22; // semicircle behind & flanking tower (never blocking front camera!)
      const ring = i % 3;
      const radius = 40 + ring * 22 + ((i * 19) % 12);
      const x = Math.cos(a) * radius * 1.32;
      const z = -Math.sin(a) * radius - 14;
      if (Math.abs(x) < 19 && z > -24) continue; // keep immediate HQ lot & rear glass backdrop clean
      const w = 4.8 + ((i * 7) % 6);
      const d = 4.8 + ((i * 11) % 6);
      const h = 15 + ((i * 23) % 36) + ring * 8;
      list.push({ x, z, w, h, d, tone: tones[i % tones.length], beacon: h > 44 });
    }
    return list;
  }, []);

  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const facadeTex = useMemo(
    () => makeSkyscraperFacadeTexture(lighting === 'day' ? 0.06 : lighting === 'dusk' ? 0.24 : 0.34),
    [lighting],
  );
  useEffect(() => () => facadeTex.dispose(), [facadeTex]);

  useEffect(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    towers.forEach((b, idx) => {
      dummy.position.set(b.x, b.h * 0.5 - 0.3, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      col.set(b.tone);
      inst.setColorAt(idx, col);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }, [towers]);

  const emissiveStrength = lighting === 'day' ? 0.04 : lighting === 'dusk' ? 0.42 : 0.58;

  return (
    <group>
      {/* Atmospheric Rayleigh / Sunset Sky Dome */}
      <mesh scale={190} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[1, 32, 24]} />
        <shaderMaterial
          depthTest={false}
          fog={false}
          vertexShader={SKY_VERT}
          fragmentShader={SKY_FRAG}
          uniforms={skyUniforms}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {/* Distant urban horizon ground plane (replaces empty floating void!) */}
      <mesh position={[0, -0.32, -10]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[180, 48]} />
        <meshStandardMaterial
          color={lighting === 'night' ? '#101520' : lighting === 'dusk' ? '#212530' : '#4a5562'}
          roughness={0.92}
        />
      </mesh>

      {/* Instanced Metropolitan Skyscrapers (1 draw call!) */}
      <instancedMesh ref={meshRef} args={[undefined, undefined, towers.length]} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          map={facadeTex}
          emissive="#ffffff"
          emissiveMap={facadeTex}
          emissiveIntensity={emissiveStrength}
          roughness={0.34}
          metalness={0.55}
        />
      </instancedMesh>

      {/* Aviation warning red rooftop beacons on tallest distant skyscrapers */}
      {lighting !== 'day' &&
        towers
          .filter((t) => t.beacon)
          .map((t, i) => (
            <mesh key={i} position={[t.x, t.h + 0.15, t.z]}>
              <sphereGeometry args={[0.24, 8, 8]} />
              <meshBasicMaterial color={new THREE.Color(2.6, 0.25, 0.2)} toneMapped={false} />
            </mesh>
          ))}
    </group>
  );
}

/** Realistic multi-tiered botanical tree (branching bark trunk + varied foliage clusters). */
export function BotanicalTree({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  const p = getPbrPalette();
  return (
    <group position={position} scale={scale}>
      {/* Granite planter curb + dark soil */}
      <mesh position={[0, 0.14, 0]} material={p.concrete} castShadow receiveShadow>
        <cylinderGeometry args={[0.92, 0.98, 0.28, 12]} />
      </mesh>
      <mesh position={[0, 0.26, 0]}>
        <cylinderGeometry args={[0.8, 0.8, 0.08, 12]} />
        <meshStandardMaterial color="#3b2b1e" roughness={0.95} />
      </mesh>
      {/* Main gnarled trunk & secondary limbs */}
      <mesh position={[0, 1.25, 0]} material={p.darkWalnut} castShadow>
        <cylinderGeometry args={[0.11, 0.19, 2.2, 10]} />
      </mesh>
      <mesh position={[-0.28, 1.9, 0.12]} rotation={[0.15, 0, 0.45]} material={p.darkWalnut} castShadow>
        <cylinderGeometry args={[0.055, 0.09, 1.05, 8]} />
      </mesh>
      <mesh position={[0.3, 1.95, -0.1]} rotation={[-0.12, 0, -0.48]} material={p.darkWalnut} castShadow>
        <cylinderGeometry args={[0.055, 0.085, 1.0, 8]} />
      </mesh>
      {/* Rich multi-layered botanical foliage clusters with organic sculpted facets */}
      {[
        [0, 2.85, 0, 0.74, false],
        [-0.64, 2.42, 0.34, 0.58, true],
        [0.68, 2.48, -0.24, 0.56, false],
        [-0.28, 2.72, -0.54, 0.55, true],
        [0.32, 2.62, 0.54, 0.52, false],
        [0.1, 3.32, 0.12, 0.48, false],
        [-0.44, 3.06, -0.08, 0.44, true],
        [0.48, 2.98, 0.22, 0.44, true],
        [-0.12, 2.38, 0.62, 0.42, false],
        [0.14, 2.36, -0.62, 0.44, true],
        [-0.78, 2.78, -0.18, 0.4, false],
        [0.78, 2.74, 0.18, 0.4, true],
      ].map(([cx, cy, cz, r, dark], idx) => (
        <mesh
          key={idx}
          position={[cx as number, cy as number, cz as number]}
          rotation={[idx * 0.7, idx * 1.1, idx * 0.4]}
          scale={[1.08, 0.86, 1.04]}
          material={dark ? p.foliageDark : p.foliage}
          castShadow
          receiveShadow
        >
          <dodecahedronGeometry args={[r as number, 1]} />
        </mesh>
      ))}
    </group>
  );
}

/** Sculpted modern GTA-style vehicle with sloped cabin, fenders, alloy wheels, LED DRLs & taillights. */
export function SculptedVehicle({
  position,
  color,
  yaw = 0,
  style = 'sedan',
  lightsOn = false,
}: {
  position: [number, number, number];
  color: string;
  yaw?: number;
  style?: 'coupe' | 'sedan' | 'suv';
  lightsOn?: boolean;
}) {
  const bodyGeo = useMemo(() => {
    const shape = new THREE.Shape();
    if (style === 'suv') {
      shape.moveTo(-2.1, 0.28);
      shape.lineTo(2.15, 0.28);
      shape.lineTo(2.12, 0.78);
      shape.lineTo(1.25, 0.88);
      shape.lineTo(0.65, 1.46);
      shape.lineTo(-1.55, 1.44);
      shape.lineTo(-2.02, 0.88);
      shape.closePath();
    } else if (style === 'coupe') {
      shape.moveTo(-2.15, 0.24);
      shape.lineTo(2.2, 0.24);
      shape.lineTo(2.14, 0.66);
      shape.lineTo(1.05, 0.78);
      shape.lineTo(0.28, 1.24);
      shape.lineTo(-0.98, 1.22);
      shape.lineTo(-1.92, 0.76);
      shape.lineTo(-2.12, 0.62);
      shape.closePath();
    } else {
      shape.moveTo(-2.15, 0.26);
      shape.lineTo(2.18, 0.26);
      shape.lineTo(2.12, 0.72);
      shape.lineTo(1.18, 0.82);
      shape.lineTo(0.52, 1.32);
      shape.lineTo(-1.05, 1.3);
      shape.lineTo(-1.82, 0.84);
      shape.lineTo(-2.12, 0.72);
      shape.closePath();
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.08,
      bevelSegments: 3,
    });
    geo.translate(0, 0, -0.86);
    geo.computeVertexNormals();
    return geo;
  }, [style]);
  useEffect(() => () => bodyGeo.dispose(), [bodyGeo]);

  return (
    <group position={position} rotation={[0, yaw, 0]}>
      {/* Deep ground ambient shadow */}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[4.75, 2.35]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.44} depthWrite={false} />
      </mesh>
      {/* Sculpted metallic clearcoat body */}
      <mesh geometry={bodyGeo} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={color}
          metalness={0.68}
          roughness={0.18}
          clearcoat={1.0}
          clearcoatRoughness={0.06}
        />
      </mesh>
      {/* Tinted panoramic greenhouse glass */}
      <mesh position={[-0.22, style === 'suv' ? 1.16 : 1.04, 0]}>
        <boxGeometry args={[style === 'suv' ? 2.15 : 1.85, 0.42, 1.56]} />
        <meshPhysicalMaterial color="#101826" metalness={0.3} roughness={0.05} clearcoat={1} />
      </mesh>
      {/* Front intake grille */}
      <mesh position={[2.22, 0.48, 0]}>
        <boxGeometry args={[0.06, 0.24, 1.36]} />
        <meshStandardMaterial color="#11151d" roughness={0.5} metalness={0.7} />
      </mesh>
      {/* Glowing LED DRL headlight bar */}
      {[-0.64, 0.64].map((hz, i) => (
        <mesh key={i} position={[2.21, 0.66, hz]}>
          <boxGeometry args={[0.06, 0.08, 0.34]} />
          <meshBasicMaterial
            color={lightsOn ? new THREE.Color(2.6, 2.4, 2.0) : '#e2e8f0'}
            toneMapped={!lightsOn}
          />
        </mesh>
      ))}
      {/* Full-width red LED taillight bar */}
      <mesh position={[-2.18, 0.66, 0]}>
        <boxGeometry args={[0.05, 0.075, 1.52]} />
        <meshBasicMaterial
          color={lightsOn ? new THREE.Color(2.5, 0.22, 0.18) : '#7f1d1d'}
          toneMapped={!lightsOn}
        />
      </mesh>
      {/* 4 low-profile tires + metallic alloy wheel hubs */}
      {[
        [-1.32, -0.88],
        [1.34, -0.88],
        [-1.32, 0.88],
        [1.34, 0.88],
      ].map(([wx, wz], idx) => (
        <group key={idx} position={[wx, 0.34, wz]} rotation={[Math.PI / 2, 0, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.34, 0.34, 0.24, 20]} />
            <meshStandardMaterial color="#14161a" roughness={0.86} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.21, 0.21, 0.26, 16]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.92} roughness={0.18} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** High-detail paved streetscape, wet-sheen asphalt road, crosswalks, streetlamps, trees & parked vehicles. */
export function Streetscape({ lighting }: { lighting: LightingMode }) {
  const p = getPbrPalette();
  const nightMode = lighting !== 'day';

  const roadTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#252a33';
    ctx.fillRect(0, 0, 1024, 512);
    // Fine asphalt aggregate grit
    for (let i = 0; i < 6500; i++) {
      const x = (i * 173) % 1024;
      const y = (i * 293 + (i % 13) * 19) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(x, y, 2, 2);
    }
    // Crisp double yellow centerline
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 310, 1024, 6);
    ctx.fillRect(0, 322, 1024, 6);
    // White parking bay lines near sidewalk
    ctx.fillStyle = 'rgba(241,245,249,0.75)';
    ctx.fillRect(0, 155, 1024, 5);
    for (let x = 180; x <= 840; x += 220) {
      ctx.fillRect(x, 12, 5, 143);
    }
    // Crisp white crosswalk zebra bars on left
    for (let y = 178; y <= 465; y += 34) {
      ctx.fillRect(42, y, 86, 18);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }, []);
  useEffect(() => () => roadTex.dispose(), [roadTex]);

  const lawnTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#3f5a38';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4200; i++) {
      const x = (i * 157) % 512;
      const y = (i * 263 + (i % 11) * 17) % 512;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(130, 175, 95, 0.14)' : i % 3 === 1 ? 'rgba(28, 46, 24, 0.16)' : 'rgba(92, 132, 74, 0.12)';
      ctx.fillRect(x, y, 3, 6);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 5);
    return tex;
  }, []);
  useEffect(() => () => lawnTex.dispose(), [lawnTex]);

  return (
    <group position={[0, -0.14, 0]}>
      {/* Textured landscaped turf apron flanking the granite plaza */}
      <mesh position={[-22, -0.05, 8]} receiveShadow>
        <boxGeometry args={[20, 0.12, 16]} />
        <meshStandardMaterial map={lawnTex} roughness={0.94} />
      </mesh>
      <mesh position={[22, -0.05, 8]} receiveShadow>
        <boxGeometry args={[20, 0.12, 16]} />
        <meshStandardMaterial map={lawnTex} roughness={0.94} />
      </mesh>
      {/* Trimmed architectural boxwood hedges bordering the entrance plaza */}
      {[-15.4, 15.4].map((hx, i) => (
        <mesh key={i} position={[hx, 0.34, 8.15]} material={p.foliageDark} castShadow receiveShadow>
          <boxGeometry args={[6.4, 0.62, 0.68]} />
        </mesh>
      ))}

      {/* Architectural travertine-granite sidewalk & entrance plaza */}
      <mesh position={[0, 0.03, 6.8]} material={p.travertineFloor} receiveShadow>
        <boxGeometry args={[30, 0.1, 4.4]} />
      </mesh>
      {/* Granite curb lip */}
      <mesh position={[0, 0.05, 9.04]} material={p.concrete} receiveShadow>
        <boxGeometry args={[64, 0.14, 0.24]} />
      </mesh>

      {/* Wet-sheen GTA-style asphalt avenue with road markings & crosswalk */}
      <mesh position={[0, -0.01, 14.2]} receiveShadow>
        <boxGeometry args={[72, 0.06, 10.2]} />
        <meshStandardMaterial
          map={roadTex}
          roughness={nightMode ? 0.34 : 0.72}
          metalness={nightMode ? 0.2 : 0.04}
        />
      </mesh>

      {/* Sleek modern black-steel architectural streetlamps */}
      {[-12.5, -2.2, 8.8, 16.5].map((lx, idx) => (
        <group key={idx} position={[lx, 0.08, 8.6]}>
          <mesh position={[0, 2.35, 0]} material={p.blackSteel} castShadow>
            <cylinderGeometry args={[0.055, 0.09, 4.7, 10]} />
          </mesh>
          <mesh position={[0, 4.65, 0.55]} material={p.blackSteel}>
            <boxGeometry args={[0.14, 0.08, 1.2]} />
          </mesh>
          <mesh position={[0, 4.58, 0.98]}>
            <boxGeometry args={[0.22, 0.04, 0.38]} />
            <meshBasicMaterial
              color={nightMode ? new THREE.Color(2.5, 2.0, 1.25) : '#cbd5e1'}
              toneMapped={!nightMode}
            />
          </mesh>
        </group>
      ))}

      {/* Warm plaza architectural bollard path lights */}
      {[-9.5, -4.5, 4.5, 9.5].map((bx, i) => (
        <group key={i} position={[bx, 0.08, 8.2]}>
          <mesh position={[0, 0.34, 0]} material={p.blackSteel} castShadow>
            <cylinderGeometry args={[0.07, 0.07, 0.68, 10]} />
          </mesh>
          <mesh position={[0, 0.62, 0]}>
            <cylinderGeometry args={[0.072, 0.072, 0.1, 10]} />
            <meshBasicMaterial
              color={nightMode ? new THREE.Color(2.2, 1.7, 0.9) : '#e2e8f0'}
              toneMapped={!nightMode}
            />
          </mesh>
        </group>
      ))}

      {/* Multi-tiered botanical trees flanking the tower */}
      <BotanicalTree position={[-15.2, 0.02, 5.2]} scale={1.15} />
      <BotanicalTree position={[-18.8, 0.02, 1.2]} scale={1.3} />
      <BotanicalTree position={[15.2, 0.02, 5.4]} scale={1.2} />
      <BotanicalTree position={[18.8, 0.02, 1.4]} scale={1.25} />

      {/* 3 Sculpted GTA-style Modern Vehicles parked neatly along the avenue */}
      <SculptedVehicle position={[-7.2, 0.02, 10.6]} color="#e2e8f0" style="coupe" yaw={0.03} lightsOn={nightMode} />
      <SculptedVehicle position={[-0.6, 0.02, 10.7]} color="#1e3a5f" style="sedan" yaw={-0.02} lightsOn={nightMode} />
      <SculptedVehicle position={[6.1, 0.02, 10.6]} color="#9f1d24" style="suv" yaw={0.02} lightsOn={nightMode} />
    </group>
  );
}

/** Optional subtly animated distant traffic cruiser gliding across the avenue for GTA-6 living-world feel! */
export function PassingTraffic({ lighting }: { lighting: LightingMode }) {
  const carARef = useRef<THREE.Group | null>(null);
  const carBRef = useRef<THREE.Group | null>(null);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (carARef.current) {
      carARef.current.position.x = ((t * 8.5 + 15) % 86) - 43;
    }
    if (carBRef.current) {
      carBRef.current.position.x = 43 - ((t * 7.2 + 40) % 86);
    }
  });

  return (
    <group position={[0, -0.12, 0]}>
      <group ref={carARef} position={[-20, 0, 14.0]}>
        <SculptedVehicle position={[0, 0, 0]} color="#334155" style="coupe" yaw={0} lightsOn={lighting !== 'day'} />
      </group>
      <group ref={carBRef} position={[20, 0, 17.2]}>
        <SculptedVehicle position={[0, 0, 0]} color="#d97706" style="sedan" yaw={Math.PI} lightsOn={lighting !== 'day'} />
      </group>
    </group>
  );
}
