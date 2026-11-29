// Bespoke PBR interior & exterior facilities for every floor of the StackHouse tower:
// Ground Commons Cafe & Parked Cars, Floor 01 Pool/Ping-Pong Lounge, Floor 02 Studio,
// Floor 03 Ops Control Wall Monitors, Floor 04 Lab Amphitheater & Whiteboard,
// Floor 05 Executive Bridge Boardroom & KPIs, and Rooftop Sky Garden with Smoke Particles.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuildingFloor, DeskSlot, LightingMode, RepoAgent } from '../../../../shared/hqTypes';
import { FLOOR_H, TOWER_D, TOWER_HALF_D, TOWER_HALF_W, TOWER_W } from '../../../../shared/buildingLayout';
import {
  createDeskMonitorTexture,
  createKpiWallTexture,
  createOpsWallTexture,
  getPbrPalette,
} from './pbrMaterials';
import { Streetscape } from './CityBackdrop';

/** Realistic workstation: walnut/oak desk, brushed aluminum monitor with live CanvasTexture, chair, mug. */
function Workstation({ slot, agent }: { slot: DeskSlot; agent?: RepoAgent }) {
  const p = getPbrPalette();
  const monitorTex = useMemo(
    () => createDeskMonitorTexture(agent),
    [agent?.id, agent?.state, agent?.statusDetail, agent?.lastTool, agent?.repo.ciStatus, agent?.repo.openPrs.length],
  );
  useEffect(() => () => monitorTex.dispose(), [monitorTex]);

  return (
    <group position={[slot.x, slot.y, slot.z]}>
      {/* Soft fake contact shadow underneath desk */}
      <mesh position={[0, 0.01, 0.18]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.1, 1.75]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.18} depthWrite={false} />
      </mesh>
      {/* Warm wood desktop */}
      <mesh position={[0, 0.74, 0]} material={p.oakFloor} castShadow receiveShadow>
        <boxGeometry args={[1.85, 0.06, 0.85]} />
      </mesh>
      {/* Matte black steel frame legs */}
      {[-0.84, 0.84].map((lx, i) => (
        <mesh key={i} position={[lx, 0.36, 0]} material={p.blackSteel} castShadow>
          <boxGeometry args={[0.06, 0.72, 0.74]} />
        </mesh>
      ))}
      {/* Brushed aluminum ultrawide monitor stand & chassis */}
      <mesh position={[0, 0.88, -0.22]} material={p.aluminum} castShadow>
        <boxGeometry args={[0.14, 0.28, 0.05]} />
      </mesh>
      <mesh position={[0, 0.78, -0.2]} material={p.aluminum}>
        <boxGeometry args={[0.36, 0.02, 0.2]} />
      </mesh>
      <mesh position={[0, 1.12, -0.2]} material={p.aluminum} castShadow>
        <boxGeometry args={[1.02, 0.56, 0.04]} />
      </mesh>
      {/* Anti-glare matte OLED live terminal / repo screen (zero white glare blob!) */}
      <mesh position={[0, 1.12, -0.175]}>
        <planeGeometry args={[0.96, 0.5]} />
        <meshStandardMaterial
          map={monitorTex}
          emissive="#ffffff"
          emissiveMap={monitorTex}
          emissiveIntensity={0.76}
          roughness={0.82}
          metalness={0.02}
        />
      </mesh>
      {/* Compact mechanical keyboard & mouse */}
      <mesh position={[-0.06, 0.78, 0.14]} material={p.blackSteel}>
        <boxGeometry args={[0.42, 0.025, 0.14]} />
      </mesh>
      <mesh position={[0.28, 0.78, 0.15]} material={p.blackSteel}>
        <boxGeometry args={[0.07, 0.025, 0.11]} />
      </mesh>
      {/* Ceramic coffee mug */}
      <mesh position={[0.68, 0.82, 0.08]} castShadow>
        <cylinderGeometry args={[0.042, 0.038, 0.1, 12]} />
        <meshStandardMaterial color={agent?.appearance.accentColor ?? '#e2e8f0'} roughness={0.3} />
      </mesh>
      {/* Ergonomic task chair */}
      <group position={[0, 0, 0.62]}>
        <mesh position={[0, 0.44, 0]} material={p.fabricCharcoal} castShadow>
          <boxGeometry args={[0.52, 0.07, 0.48]} />
        </mesh>
        <mesh position={[0, 0.78, 0.21]} material={p.fabricCharcoal} castShadow>
          <boxGeometry args={[0.48, 0.62, 0.06]} />
        </mesh>
        <mesh position={[0, 0.22, 0]} material={p.blackSteel}>
          <cylinderGeometry args={[0.035, 0.035, 0.44, 10]} />
        </mesh>
        <mesh position={[0, 0.04, 0]} material={p.blackSteel}>
          <cylinderGeometry args={[0.28, 0.3, 0.04, 12]} />
        </mesh>
      </group>
    </group>
  );
}

/** Transmissive glass meeting room / review pod with matte black steel mullions. */
function GlassPod({
  position,
  size,
  tableMat,
}: {
  position: [number, number, number];
  size: [number, number, number];
  tableMat?: THREE.Material;
}) {
  const p = getPbrPalette();
  const [w, h, d] = size;
  return (
    <group position={position}>
      {/* Glass front & side panels */}
      <mesh position={[0, h * 0.5, d * 0.5]} material={p.glassPod}>
        <planeGeometry args={[w, h]} />
      </mesh>
      <mesh position={[-w * 0.5, h * 0.5, 0]} rotation={[0, Math.PI / 2, 0]} material={p.glassPod}>
        <planeGeometry args={[d, h]} />
      </mesh>
      <mesh position={[w * 0.5, h * 0.5, 0]} rotation={[0, Math.PI / 2, 0]} material={p.glassPod}>
        <planeGeometry args={[d, h]} />
      </mesh>
      {/* Black steel architectural mullions */}
      {[-w * 0.5, 0, w * 0.5].map((mx, i) => (
        <mesh key={i} position={[mx, h * 0.5, d * 0.5]} material={p.blackSteel}>
          <boxGeometry args={[0.06, h, 0.06]} />
        </mesh>
      ))}
      <mesh position={[0, h - 0.04, d * 0.5]} material={p.blackSteel}>
        <boxGeometry args={[w + 0.08, 0.08, 0.08]} />
      </mesh>
      <mesh position={[0, 0.04, d * 0.5]} material={p.blackSteel}>
        <boxGeometry args={[w + 0.08, 0.08, 0.08]} />
      </mesh>
      {/* Interior meeting table */}
      <mesh position={[0, 0.74, 0]} material={tableMat ?? p.darkWalnut} castShadow receiveShadow>
        <boxGeometry args={[w * 0.62, 0.07, d * 0.48]} />
      </mesh>
      <mesh position={[0, 0.36, 0]} material={p.blackSteel}>
        <cylinderGeometry args={[0.12, 0.24, 0.72, 12]} />
      </mesh>
    </group>
  );
}

/** Sculpted indoor potted tree in architectural ceramic planter. */
function PottedTree({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  const p = getPbrPalette();
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.32, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.32, 0.24, 0.64, 16]} />
        <meshStandardMaterial color="#e5ded3" roughness={0.62} />
      </mesh>
      <mesh position={[0, 0.95, 0]} material={p.darkWalnut} castShadow>
        <cylinderGeometry args={[0.05, 0.08, 0.9, 8]} />
      </mesh>
      <mesh position={[0, 1.55, 0]} material={p.foliage} castShadow>
        <dodecahedronGeometry args={[0.52, 1]} />
      </mesh>
      <mesh position={[0.25, 1.35, 0.14]} material={p.foliageDark} castShadow>
        <dodecahedronGeometry args={[0.34, 1]} />
      </mesh>
      <mesh position={[-0.22, 1.4, -0.15]} material={p.foliage} castShadow>
        <dodecahedronGeometry args={[0.36, 1]} />
      </mesh>
    </group>
  );
}

/** Ground Floor: Artisan marble coffee bar, lobby, and high-detail GTA-style exterior streetscape. */
function GroundCommons({ y, lighting }: { y: number; lighting: LightingMode }) {
  const p = getPbrPalette();

  return (
    <group position={[0, y, 0]}>
      {/* Lobby reception desk (left-center) */}
      <group position={[-2.8, 0, -2.4]}>
        <mesh position={[0, 0.54, 0]} material={p.oakFloor} castShadow receiveShadow>
          <boxGeometry args={[3.1, 1.08, 0.92]} />
        </mesh>
        <mesh position={[0, 1.1, 0]} material={p.marble} castShadow>
          <boxGeometry args={[3.22, 0.06, 1.02]} />
        </mesh>
      </group>

      {/* Artisan Coffee Bar / Cafe (center-right) */}
      <group position={[2.6, 0, -2.1]}>
        {/* Veined marble bar counter */}
        <mesh position={[0, 0.56, 0]} material={p.marble} castShadow receiveShadow>
          <boxGeometry args={[4.6, 1.12, 1.1]} />
        </mesh>
        {/* Warm walnut front slats */}
        <mesh position={[0, 0.5, 0.56]} material={p.darkWalnut}>
          <boxGeometry args={[4.4, 0.96, 0.05]} />
        </mesh>
        {/* Brushed chrome & brass espresso machine */}
        <mesh position={[-0.9, 1.38, -0.1]} material={p.aluminum} castShadow>
          <boxGeometry args={[0.92, 0.52, 0.54]} />
        </mesh>
        <mesh position={[-0.9, 1.66, -0.1]} material={p.brass}>
          <boxGeometry args={[0.88, 0.06, 0.5]} />
        </mesh>
        {/* Glass pastry display case */}
        <mesh position={[0.9, 1.34, 0]} material={p.glassPod}>
          <boxGeometry args={[1.1, 0.42, 0.52]} />
        </mesh>
        {/* Edison brass pendant lamps */}
        {[-1.4, 0, 1.4].map((px, i) => (
          <group key={i} position={[px, 2.75, 0.15]}>
            <mesh position={[0, 0.48, 0]} material={p.blackSteel}>
              <cylinderGeometry args={[0.015, 0.015, 0.96, 6]} />
            </mesh>
            <mesh material={p.brass}>
              <coneGeometry args={[0.18, 0.18, 12]} />
            </mesh>
            <mesh position={[0, -0.1, 0]} material={p.stringLightBulb}>
              <sphereGeometry args={[0.06, 10, 10]} />
            </mesh>
          </group>
        ))}
        {/* Bar stools */}
        {[-1.5, -0.5, 0.5, 1.5].map((sx, i) => (
          <group key={i} position={[sx, 0, 1.05]}>
            <mesh position={[0, 0.72, 0]} material={p.leatherCaramel} castShadow>
              <cylinderGeometry args={[0.2, 0.2, 0.07, 14]} />
            </mesh>
            <mesh position={[0, 0.36, 0]} material={p.blackSteel}>
              <cylinderGeometry args={[0.03, 0.04, 0.72, 8]} />
            </mesh>
          </group>
        ))}
      </group>

      <PottedTree position={[-5.1, 0, 2.8]} scale={1.1} />
      <PottedTree position={[5.6, 0, -3.5]} scale={1.0} />

      {/* High-detail GTA-style exterior plaza, asphalt avenue, crosswalks, streetlamps, trees & vehicles */}
      <Streetscape lighting={lighting} />
    </group>
  );
}

/** Floor 01: Full-size Pool / Billiards table + Ping-Pong table + TV Sofa Lounge + Snack Bar. */
function RecLoungeFloor({ y, agents }: { y: number; agents: RepoAgent[] }) {
  const p = getPbrPalette();
  const cueBallRef = useRef<THREE.Mesh | null>(null);
  const pongBallRef = useRef<THREE.Mesh | null>(null);
  const hasPoolPlayer = agents.some((a) => a.anim === 'play_pool');
  const hasPongPlayer = agents.some((a) => a.anim === 'play_ping_pong');

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (cueBallRef.current) {
      const amp = hasPoolPlayer ? 0.65 : 0.08;
      cueBallRef.current.position.x = Math.sin(t * 1.6) * amp;
      cueBallRef.current.position.z = Math.cos(t * 1.1) * (amp * 0.42);
    }
    if (pongBallRef.current) {
      const speed = hasPongPlayer ? 4.4 : 2.1;
      const u = Math.sin(t * speed);
      pongBallRef.current.position.x = u * 1.05;
      pongBallRef.current.position.y = 0.84 + Math.abs(Math.cos(t * speed)) * 0.34;
      pongBallRef.current.position.z = Math.sin(t * speed * 0.5) * 0.32;
    }
  });

  return (
    <group position={[0, y, 0]}>
      {/* Full-size Pool / Billiards Table */}
      <group position={[-3.2, 0, 0.3]}>
        <mesh position={[0, 0.78, 0]} material={p.darkWalnut} castShadow receiveShadow>
          <boxGeometry args={[2.7, 0.18, 1.52]} />
        </mesh>
        <mesh position={[0, 0.88, 0]} material={p.poolFelt} receiveShadow>
          <boxGeometry args={[2.42, 0.03, 1.24]} />
        </mesh>
        {/* Table legs */}
        {[
          [-1.12, -0.58],
          [1.12, -0.58],
          [-1.12, 0.58],
          [1.12, 0.58],
        ].map(([lx, lz], i) => (
          <mesh key={i} position={[lx, 0.38, lz]} material={p.darkWalnut} castShadow>
            <boxGeometry args={[0.16, 0.76, 0.16]} />
          </mesh>
        ))}
        {/* Brass pockets */}
        {[
          [-1.22, -0.63],
          [0, -0.65],
          [1.22, -0.63],
          [-1.22, 0.63],
          [0, 0.65],
          [1.22, 0.63],
        ].map(([px, pz], i) => (
          <mesh key={i} position={[px, 0.895, pz]} material={p.brass}>
            <cylinderGeometry args={[0.075, 0.075, 0.03, 12]} />
          </mesh>
        ))}
        {/* Cue ball & colored billiard balls */}
        <mesh ref={cueBallRef} position={[-0.6, 0.93, 0]} castShadow>
          <sphereGeometry args={[0.042, 12, 12]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.14} />
        </mesh>
        {[
          [0.45, 0, '#ef4444'],
          [0.54, 0.06, '#facc15'],
          [0.54, -0.06, '#2563eb'],
          [0.63, 0, '#111827'],
          [0.63, 0.11, '#f97316'],
          [0.63, -0.11, '#7c3aed'],
        ].map(([bx, bz, col], i) => (
          <mesh key={i} position={[bx as number, 0.93, bz as number]} castShadow>
            <sphereGeometry args={[0.042, 10, 10]} />
            <meshStandardMaterial color={col as string} roughness={0.16} />
          </mesh>
        ))}
        {/* Overhead brass billiard light fixture */}
        <group position={[0, 2.55, 0]}>
          <mesh material={p.brass}>
            <boxGeometry args={[1.65, 0.06, 0.12]} />
          </mesh>
          {[-0.58, 0, 0.58].map((lx, i) => (
            <mesh key={i} position={[lx, -0.12, 0]} material={p.poolFelt}>
              <coneGeometry args={[0.2, 0.22, 12]} />
            </mesh>
          ))}
        </group>
      </group>

      {/* Full-size Ping-Pong Table */}
      <group position={[2.8, 0, 0.3]}>
        <mesh position={[0, 0.76, 0]} material={p.pingPongTop} castShadow receiveShadow>
          <boxGeometry args={[2.74, 0.06, 1.52]} />
        </mesh>
        {[-1.05, 1.05].map((lx, i) => (
          <mesh key={i} position={[lx, 0.37, 0]} material={p.blackSteel} castShadow>
            <boxGeometry args={[0.08, 0.74, 1.2]} />
          </mesh>
        ))}
        {/* Center net */}
        <mesh position={[0, 0.87, 0]}>
          <boxGeometry args={[0.02, 0.16, 1.58]} />
          <meshStandardMaterial color="#e2e8f0" transparent opacity={0.78} roughness={0.9} />
        </mesh>
        {/* Animated bouncing ping-pong ball */}
        <mesh ref={pongBallRef} position={[0, 1.0, 0]}>
          <sphereGeometry args={[0.032, 10, 10]} />
          <meshBasicMaterial color="#ffedd5" toneMapped={false} />
        </mesh>
      </group>

      {/* Lounge Sofas & TV Corner (back wall, clear of the stairwell) */}
      <group position={[-0.6, 0, -2.9]}>
        <mesh position={[0, 0.34, 0.9]} material={p.leatherCaramel} castShadow receiveShadow>
          <boxGeometry args={[2.5, 0.42, 0.88]} />
        </mesh>
        <mesh position={[0, 0.68, 1.28]} material={p.leatherCaramel} castShadow>
          <boxGeometry args={[2.5, 0.44, 0.18]} />
        </mesh>
        <mesh position={[0, 0.28, -0.15]} material={p.darkWalnut} castShadow>
          <boxGeometry args={[1.25, 0.32, 0.62]} />
        </mesh>
        {/* Wall-mounted 4K TV */}
        <mesh position={[0, 1.85, -2.35]} material={p.blackSteel}>
          <boxGeometry args={[2.4, 1.35, 0.08]} />
        </mesh>
        <mesh position={[0, 1.85, -2.3]}>
          <planeGeometry args={[2.28, 1.24]} />
          <meshStandardMaterial color="#1e3a5f" emissive="#2563eb" emissiveIntensity={0.45} roughness={0.18} />
        </mesh>
      </group>

      {/* Snack Bar (back right) */}
      <group position={[6.5, 0, -3.7]}>
        <mesh position={[0, 0.5, 0]} material={p.oakFloor} castShadow>
          <boxGeometry args={[2.6, 1.0, 0.82]} />
        </mesh>
        <mesh position={[0, 1.02, 0]} material={p.marble}>
          <boxGeometry args={[2.7, 0.05, 0.88]} />
        </mesh>
        {/* Beverage cooler */}
        <mesh position={[1.75, 0.95, 0]} material={p.blackSteel} castShadow>
          <boxGeometry args={[0.78, 1.9, 0.74]} />
        </mesh>
        <mesh position={[1.75, 0.98, 0.38]} material={p.glassPod}>
          <planeGeometry args={[0.66, 1.66]} />
        </mesh>
      </group>
    </group>
  );
}

/** Floor 02: The Studio (Frontend/Design), terracotta wall, indoor trees, glass pod, slide launch. */
function StudioFloor({ y }: { y: number }) {
  return (
    <group position={[0, y, 0]}>
      <GlassPod position={[-3.3, 0, -2.9]} size={[3.6, 3.1, 3.1]} />
      <PottedTree position={[-5.4, 0, 2.6]} scale={1.1} />
      <PottedTree position={[6.2, 0, -3.4]} scale={1.05} />
    </group>
  );
}

/** Floor 03: Ops Control (Backend/Infra/CLI) with 4 large live CI/CD & PR wall monitors. */
function OpsControlFloor({ y, agents }: { y: number; agents: RepoAgent[] }) {
  const p = getPbrPalette();
  const opsTex = useMemo(
    () => createOpsWallTexture(agents),
    [agents.map((a) => `${a.id}:${a.state}:${a.repo.ciStatus}:${a.repo.openPrs.length}`).join('|')],
  );
  useEffect(() => () => opsTex.dispose(), [opsTex]);

  return (
    <group position={[0, y, 0]}>
      {/* Wide live CI/CD & Terminal command monitor array along the back wall */}
      <group position={[0.4, 2.05, -TOWER_HALF_D + 0.18]}>
        <mesh material={p.blackSteel} castShadow>
          <boxGeometry args={[10.4, 2.1, 0.1]} />
        </mesh>
        <mesh position={[0, 0, 0.06]}>
          <planeGeometry args={[10.1, 1.92]} />
          <meshStandardMaterial
            map={opsTex}
            emissive="#ffffff"
            emissiveMap={opsTex}
            emissiveIntensity={0.88}
            roughness={0.85}
            metalness={0.0}
          />
        </mesh>
      </group>

      {/* Server rack enclosure on right wing with blooming status LEDs */}
      {[0, 1].map((idx) => (
        <group key={idx} position={[7.4 + idx * 1.15, 0, -3.7]}>
          <mesh position={[0, 1.2, 0]} material={p.blackSteel} castShadow>
            <boxGeometry args={[0.92, 2.4, 0.92]} />
          </mesh>
          {[0.4, 0.85, 1.3, 1.75, 2.1].map((ly, li) => (
            <mesh key={li} position={[0, ly, 0.47]}>
              <boxGeometry args={[0.72, 0.04, 0.02]} />
              <meshBasicMaterial color={li % 3 === 0 ? new THREE.Color(0.3, 1.8, 2.4) : new THREE.Color(0.4, 2.0, 0.9)} toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/** Floor 04: The Lab (AI/ML/R&D) with whiteboard wall, glass review pod & stepped wooden amphitheater. */
function LabFloor({ y }: { y: number }) {
  const p = getPbrPalette();
  return (
    <group position={[0, y, 0]}>
      {/* Full-height magnetic whiteboard wall */}
      <group position={[-0.6, 1.82, -TOWER_HALF_D + 0.18]}>
        <mesh material={p.aluminum}>
          <boxGeometry args={[8.6, 2.4, 0.06]} />
        </mesh>
        <mesh position={[0, 0, 0.04]} material={p.whiteboard}>
          <planeGeometry args={[8.4, 2.25]} />
        </mesh>
      </group>

      {/* Glass AI Review Pod */}
      <GlassPod position={[6.6, 0, -2.6]} size={[4.2, 3.1, 3.4]} tableMat={p.blondeOak} />

      {/* Stepped wooden amphitheater seating (front right) */}
      <group position={[7.0, 0, 2.2]}>
        {[0, 1, 2].map((tier) => (
          <group key={tier} position={[tier * 0.72, tier * 0.36, 0]}>
            <mesh position={[0, 0.18, 0]} material={p.oakFloor} castShadow receiveShadow>
              <boxGeometry args={[0.72, 0.36 + tier * 0.36, 3.4]} />
            </mesh>
            {/* Accent acoustic seat pad */}
            <mesh position={[-0.08, 0.38 + tier * 0.18, 0]}>
              <boxGeometry args={[0.42, 0.06, 3.1]} />
              <meshStandardMaterial color="#7c3aed" roughness={0.85} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

/** Floor 05: The Bridge (Executive/Flagship) with glass boardroom, lounge sofas & GitHub Org KPI screens. */
function BridgeFloor({ y, agents, floors }: { y: number; agents: RepoAgent[]; floors: BuildingFloor[] }) {
  const p = getPbrPalette();
  const kpiTex = useMemo(
    () => createKpiWallTexture(agents, floors),
    [agents.length, floors.length, agents.map((a) => `${a.repo.openPrs.length}:${a.repo.ciStatus}`).join('|')],
  );
  useEffect(() => () => kpiTex.dispose(), [kpiTex]);

  return (
    <group position={[0, y, 0]}>
      {/* Wall-mounted GitHub Org KPI screens */}
      <group position={[-1.4, 2.02, -TOWER_HALF_D + 0.18]}>
        <mesh material={p.blackSteel} castShadow>
          <boxGeometry args={[7.4, 2.15, 0.1]} />
        </mesh>
        <mesh position={[0, 0, 0.06]}>
          <planeGeometry args={[7.15, 1.98]} />
          <meshStandardMaterial
            map={kpiTex}
            emissive="#ffffff"
            emissiveMap={kpiTex}
            emissiveIntensity={0.85}
            roughness={0.85}
            metalness={0.0}
          />
        </mesh>
      </group>

      {/* Glass Executive Boardroom */}
      <GlassPod position={[6.1, 0, -1.3]} size={[5.6, 3.2, 5.2]} tableMat={p.darkWalnut} />

      {/* Executive lounge sofas */}
      <group position={[-4.8, 0, 2.1]}>
        <mesh position={[0, 0.34, 0]} material={p.fabricCharcoal} castShadow>
          <boxGeometry args={[2.3, 0.42, 0.85]} />
        </mesh>
        <mesh position={[0, 0.66, 0.34]} material={p.fabricCharcoal} castShadow>
          <boxGeometry args={[2.3, 0.44, 0.18]} />
        </mesh>
      </group>

      <PottedTree position={[-5.6, 0, -3.5]} scale={1.15} />
    </group>
  );
}

/** Rooftop Sky Garden: roof signage, glass railings, planters, string lights, benches & smoke-break particles. */
function RooftopSkyGarden({ y, agents }: { y: number; agents: RepoAgent[] }) {
  const p = getPbrPalette();
  const smokeGroupRef = useRef<THREE.Group | null>(null);
  const hasSmoker = agents.some((a) => a.anim === 'smoke_idle');

  const signTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 192;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 1024, 192);
    ctx.fillStyle = '#fef3c7';
    ctx.font = '900 84px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STACKHOUSE HQ', 512, 118);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 26px ui-monospace, monospace';
    ctx.fillText('AUTONOMOUS GITHUB AGENT TOWER', 512, 162);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);
  useEffect(() => () => signTex.dispose(), [signTex]);

  const smokeSeeds = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        phase: i / 14,
        driftX: (i % 3 - 1) * 0.14,
        driftZ: ((i * 7) % 3 - 1) * 0.12,
      })),
    [],
  );

  useFrame(({ clock }) => {
    if (!smokeGroupRef.current) return;
    const t = clock.elapsedTime;
    smokeGroupRef.current.children.forEach((child, idx) => {
      const seed = smokeSeeds[idx];
      if (!seed) return;
      const u = (t * 0.35 + seed.phase) % 1;
      child.position.set(seed.driftX * u * 2.2, 1.35 + u * 2.3, seed.driftZ * u * 2.0);
      const s = 0.08 + u * 0.32;
      child.scale.setScalar(s);
      const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = (hasSmoker ? 0.32 : 0.12) * Math.sin(u * Math.PI);
    });
  });

  // String light bulbs arcing across the rooftop terrace
  const bulbs = useMemo(() => {
    const out: Array<[number, number, number]> = [];
    for (let row = 0; row < 2; row++) {
      const z = row === 0 ? -1.4 : 2.1;
      for (let i = 0; i < 11; i++) {
        const u = i / 10;
        const x = -8.5 + u * 17;
        const sag = Math.sin(u * Math.PI) * 0.45;
        out.push([x, 3.15 - sag, z]);
      }
    }
    return out;
  }, []);

  return (
    <group position={[0, y, 0]}>
      {/* Illuminated Roof Signage on rear architectural steel truss */}
      <group position={[0, 2.4, -TOWER_HALF_D + 0.4]}>
        <mesh material={p.blackSteel} castShadow>
          <boxGeometry args={[10.6, 1.85, 0.28]} />
        </mesh>
        <mesh position={[0, 0, 0.16]}>
          <planeGeometry args={[10.2, 1.68]} />
          <meshStandardMaterial
            map={signTex}
            emissive="#fff7ed"
            emissiveMap={signTex}
            emissiveIntensity={1.15}
            roughness={0.25}
          />
        </mesh>
        {[-4.2, 4.2].map((sx, i) => (
          <mesh key={i} position={[sx, -1.3, 0]} material={p.blackSteel}>
            <boxGeometry args={[0.18, 2.4, 0.18]} />
          </mesh>
        ))}
      </group>

      {/* Perimeter clear glass safety railings */}
      <mesh position={[0, 0.56, TOWER_HALF_D - 0.08]} material={p.glassRailing}>
        <boxGeometry args={[TOWER_W - 0.2, 1.1, 0.04]} />
      </mesh>
      <mesh position={[0, 1.12, TOWER_HALF_D - 0.08]} material={p.blackSteel}>
        <boxGeometry args={[TOWER_W, 0.05, 0.08]} />
      </mesh>
      {[-TOWER_HALF_W + 0.08, TOWER_HALF_W - 0.08].map((rx, i) => (
        <mesh key={i} position={[rx, 0.56, 0]} material={p.glassRailing}>
          <boxGeometry args={[0.04, 1.1, TOWER_D - 0.2]} />
        </mesh>
      ))}

      {/* Raised cedar planters & lush greenery */}
      {[-2.6, 1.8, 6.2].map((px, i) => (
        <group key={i} position={[px, 0, -2.7]}>
          <mesh position={[0, 0.34, 0]} material={p.cedarDeck} castShadow receiveShadow>
            <boxGeometry args={[3.4, 0.68, 1.25]} />
          </mesh>
          <mesh position={[-0.9, 0.95, 0]} material={p.foliage} castShadow>
            <dodecahedronGeometry args={[0.55, 1]} />
          </mesh>
          <mesh position={[0, 1.1, 0.1]} material={p.foliageDark} castShadow>
            <dodecahedronGeometry args={[0.64, 1]} />
          </mesh>
          <mesh position={[0.95, 0.92, -0.05]} material={p.foliage} castShadow>
            <dodecahedronGeometry args={[0.52, 1]} />
          </mesh>
        </group>
      ))}

      {/* Wooden garden benches */}
      {[-2.2, 2.2].map((bx, i) => (
        <group key={i} position={[bx, 0, 1.7]}>
          <mesh position={[0, 0.44, 0]} material={p.cedarDeck} castShadow receiveShadow>
            <boxGeometry args={[2.1, 0.09, 0.62]} />
          </mesh>
          {[-0.85, 0.85].map((lx, li) => (
            <mesh key={li} position={[lx, 0.22, 0]} material={p.blackSteel}>
              <boxGeometry args={[0.08, 0.44, 0.54]} />
            </mesh>
          ))}
        </group>
      ))}

      {/* String light stanchions & warm glowing bulbs */}
      {[
        [-8.6, -1.4],
        [8.6, -1.4],
        [-8.6, 2.1],
        [8.6, 2.1],
      ].map(([px, pz], i) => (
        <mesh key={i} position={[px, 1.65, pz]} material={p.blackSteel}>
          <cylinderGeometry args={[0.04, 0.04, 3.3, 8]} />
        </mesh>
      ))}
      {bulbs.map(([bx, by, bz], i) => (
        <mesh key={i} position={[bx, by, bz]} material={p.stringLightBulb}>
          <sphereGeometry args={[0.065, 8, 8]} />
        </mesh>
      ))}

      {/* Dedicated Outdoor Smoke-Break Area with Pergola & Subtle Rising Smoke Particles */}
      <group position={[7.9, 0, 1.3]}>
        {/* Pergola beams */}
        {[-1.3, 1.3].map((sx, i) => (
          <mesh key={i} position={[sx, 1.45, -1.1]} material={p.blackSteel}>
            <boxGeometry args={[0.1, 2.9, 0.1]} />
          </mesh>
        ))}
        <mesh position={[0, 2.85, -0.4]} material={p.cedarDeck} castShadow>
          <boxGeometry args={[3.1, 0.1, 2.2]} />
        </mesh>
        {/* Standing ashtray pillar */}
        <mesh position={[0.4, 0.48, 0]} material={p.aluminum} castShadow>
          <cylinderGeometry args={[0.14, 0.16, 0.96, 12]} />
        </mesh>
        {/* Subtle rising wispy smoke particles */}
        <group ref={smokeGroupRef} position={[0.35, 0, 0]} userData={{ noCollide: true }}>
          {smokeSeeds.map((_, i) => (
            <mesh key={i}>
              <sphereGeometry args={[1, 8, 8]} />
              <meshBasicMaterial color="#e2e8f0" transparent opacity={0.18} depthWrite={false} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

export function FloorFacilities({
  floors,
  agents,
  lighting,
}: {
  floors: BuildingFloor[];
  agents: RepoAgent[];
  lighting: LightingMode;
}) {
  const agentByDesk = useMemo(() => {
    const map = new Map<string, RepoAgent>();
    for (const a of agents) map.set(a.deskSlotId, a);
    return map;
  }, [agents]);

  return (
    <group>
      {floors.map((floor) => {
        const y = floor.yElevation;
        return (
          <group key={floor.id}>
            {/* Desks & live repo monitors on every floor that has desk slots */}
            {floor.deskSlots.map((slot) => (
              <Workstation key={slot.id} slot={slot} agent={agentByDesk.get(slot.id)} />
            ))}

            {floor.theme === 'commons' && <GroundCommons y={y} lighting={lighting} />}
            {floor.theme === 'rec' && <RecLoungeFloor y={y} agents={agents} />}
            {floor.theme === 'studio' && <StudioFloor y={y} />}
            {floor.theme === 'ops' && <OpsControlFloor y={y} agents={agents} />}
            {floor.theme === 'lab' && <LabFloor y={y} />}
            {floor.theme === 'bridge' && <BridgeFloor y={y} agents={agents} floors={floors} />}
            {floor.theme === 'rooftop' && <RooftopSkyGarden y={y} agents={agents} />}
            {floor.autoScaled && (
              <GlassPod position={[6.5, y, -2.4]} size={[4.2, FLOOR_H - 0.6, 3.2]} />
            )}
          </group>
        );
      })}
    </group>
  );
}
