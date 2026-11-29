// Open-front multi-floor architectural shell: concrete & brick piers, floor slabs,
// continuous glass elevator shaft with animated cab, curved staircases, and multi-floor spiral slide.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuildingFloor, RepoAgent } from '../../../../shared/hqTypes';
import {
  ELEVATOR_HALF,
  ELEVATOR_POS,
  FLOOR_H,
  SLAB_H,
  SLIDE_CENTER,
  SLIDE_END_FLOOR,
  SLIDE_HOLE_R,
  SLIDE_START_FLOOR,
  STAIR_HALF_W,
  STAIRS_BOT_POS,
  STAIRS_TOP_POS,
  STAIRWELL_FROM_T,
  TOWER_D,
  TOWER_HALF_D,
  TOWER_HALF_W,
  TOWER_W,
  sampleSpiralSlide,
  stairCenterX,
} from '../../../../shared/buildingLayout';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type RailSegment, flightRails, stairwellGuard } from '../walk/walkPhysics';
import { walkLive } from '../walk/walkState';
import { getPbrPalette } from './pbrMaterials';

const NO_COLLIDE = { noCollide: true };

/** A floor slab with the openings walk mode needs: the stairwell over the flight arriving from below, the elevator
 * shaft and (Floors 01 and 02) the slide. UVs span the slab once, like a box's top face. */
function slabGeometry(level: number): THREE.BufferGeometry {
  if (level === 0) return new THREE.BoxGeometry(TOWER_W, SLAB_H, TOWER_D).translate(0, -SLAB_H * 0.5, 0);
  // Shape space: (x, -z); extruded along +Z then turned flat so the extrusion becomes height.
  const shape = new THREE.Shape();
  shape.moveTo(-TOWER_HALF_W, -TOWER_HALF_D);
  shape.lineTo(TOWER_HALF_W, -TOWER_HALF_D);
  shape.lineTo(TOWER_HALF_W, TOWER_HALF_D);
  shape.lineTo(-TOWER_HALF_W, TOWER_HALF_D);
  shape.closePath();

  const well = new THREE.Path();
  const steps = 14;
  const zAt = (t: number) => STAIRS_BOT_POS.z + (STAIRS_TOP_POS.z - STAIRS_BOT_POS.z) * t;
  const half = STAIR_HALF_W + 0.04;
  const tEnd = 1.012;
  for (let i = 0; i <= steps; i++) {
    const t = STAIRWELL_FROM_T + ((tEnd - STAIRWELL_FROM_T) * i) / steps;
    const p = [stairCenterX(t) - half, -zAt(t)] as const;
    if (i === 0) well.moveTo(p[0], p[1]);
    else well.lineTo(p[0], p[1]);
  }
  for (let i = steps; i >= 0; i--) {
    const t = STAIRWELL_FROM_T + ((tEnd - STAIRWELL_FROM_T) * i) / steps;
    well.lineTo(stairCenterX(t) + half, -zAt(t));
  }
  well.closePath();
  shape.holes.push(well);

  const shaft = new THREE.Path();
  shaft.moveTo(ELEVATOR_POS.x - ELEVATOR_HALF, -(ELEVATOR_POS.z - ELEVATOR_HALF));
  shaft.lineTo(ELEVATOR_POS.x + ELEVATOR_HALF, -(ELEVATOR_POS.z - ELEVATOR_HALF));
  shaft.lineTo(ELEVATOR_POS.x + ELEVATOR_HALF, -(ELEVATOR_POS.z + ELEVATOR_HALF));
  shaft.lineTo(ELEVATOR_POS.x - ELEVATOR_HALF, -(ELEVATOR_POS.z + ELEVATOR_HALF));
  shaft.closePath();
  shape.holes.push(shaft);

  if (level <= SLIDE_START_FLOOR) {
    const ring = new THREE.Path();
    ring.absarc(SLIDE_CENTER.x, -SLIDE_CENTER.z, SLIDE_HOLE_R, 0, Math.PI * 2, false);
    shape.holes.push(ring);
  }

  const geo = new THREE.ExtrudeGeometry(shape, { depth: SLAB_H, bevelEnabled: false, curveSegments: 28 });
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + TOWER_HALF_W) / TOWER_W, (pos.getY(i) + TOWER_HALF_D) / TOWER_D);
  }
  uv.needsUpdate = true;
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -SLAB_H, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Railing runs as two merged meshes (glass panes, steel handrail): a couple of draw calls per flight, not dozens. The
 * walk mode's collisions for them come from the same segments (walk/walkPhysics.ts railBoxes). */
function RailRuns({ segs }: { segs: RailSegment[] }) {
  const p = getPbrPalette();
  const geos = useMemo(() => {
    const glass: THREE.BufferGeometry[] = [];
    const steel: THREE.BufferGeometry[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(0, 0, 0, 'YXZ');
    for (const r of segs) {
      const run = Math.hypot(r.x1 - r.x0, r.z1 - r.z0);
      const rise = r.y1 - r.y0;
      const len = Math.hypot(run, rise) + 0.01;
      e.set(-Math.atan2(rise, run), Math.atan2(r.x1 - r.x0, r.z1 - r.z0), 0, 'YXZ');
      q.setFromEuler(e);
      const mid = new THREE.Vector3((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.z0 + r.z1) / 2);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      m.compose(mid.clone().addScaledVector(up, 0.5), q, new THREE.Vector3(1, 1, 1));
      glass.push(new THREE.BoxGeometry(0.025, 0.86, len).applyMatrix4(m));
      m.compose(mid.clone().addScaledVector(up, 0.96), q, new THREE.Vector3(1, 1, 1));
      steel.push(new THREE.BoxGeometry(0.05, 0.045, len).applyMatrix4(m));
    }
    const merged = { glass: mergeGeometries(glass), steel: mergeGeometries(steel) };
    [...glass, ...steel].forEach((g) => g.dispose());
    return merged;
  }, [segs]);
  useEffect(() => () => {
    geos.glass?.dispose();
    geos.steel?.dispose();
  }, [geos]);
  return (
    <group userData={NO_COLLIDE}>
      {geos.glass && <mesh geometry={geos.glass} material={p.glassRailing} />}
      {geos.steel && <mesh geometry={geos.steel} material={p.blackSteel} castShadow />}
    </group>
  );
}

/** Glass guards along both sides of a stairwell opening (they stop you walking into it from above). */
function StairwellGuard({ level }: { level: number }) {
  const p = getPbrPalette();
  const segs = useMemo(() => stairwellGuard(level), [level]);
  const y = level * FLOOR_H;
  return (
    <group>
      <RailRuns segs={segs} />
      {/* The front edge of the opening, where the next flight up starts. */}
      <mesh
        position={[stairCenterX(STAIRWELL_FROM_T), y + 0.5, STAIRS_BOT_POS.z + (STAIRS_TOP_POS.z - STAIRS_BOT_POS.z) * STAIRWELL_FROM_T]}
        material={p.blackSteel}
        userData={NO_COLLIDE}
      >
        <boxGeometry args={[(STAIR_HALF_W + 0.1) * 2, 0.04, 0.05]} />
      </mesh>
    </group>
  );
}

function floorMaterialFor(theme: BuildingFloor['theme']) {
  const p = getPbrPalette();
  switch (theme) {
    case 'commons':
      return p.travertineFloor;
    case 'rec':
      return p.oakFloor;
    case 'studio':
      return p.oakFloor;
    case 'ops':
      return p.slateFloor;
    case 'lab':
      return p.blondeOak;
    case 'bridge':
      return p.darkWalnut;
    case 'rooftop':
      return p.cedarDeck;
  }
}

function backWallMaterialFor(theme: BuildingFloor['theme']) {
  const p = getPbrPalette();
  switch (theme) {
    case 'studio':
      return p.terracottaWall;
    case 'ops':
      return p.darkSlateWall;
    case 'bridge':
      return p.darkSlateWall;
    default:
      return p.warmPlaster;
  }
}

/** Smooth curved staircase connecting floor f to floor f+1. */
function CurvedStaircase({ yBase }: { yBase: number }) {
  const p = getPbrPalette();
  const steps = 13;
  const items = useMemo(() => {
    const arr: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const x = stairCenterX(t);
      const y = yBase + SLAB_H * 0.5 + t * FLOOR_H;
      const z = STAIRS_BOT_POS.z + (STAIRS_TOP_POS.z - STAIRS_BOT_POS.z) * t;
      const dx = Math.cos(t * Math.PI) * Math.PI * 0.9;
      const dz = STAIRS_TOP_POS.z - STAIRS_BOT_POS.z;
      arr.push({ x, y, z, yaw: Math.atan2(dx, dz) });
    }
    return arr;
  }, [yBase]);

  // Balustrades up both sides of the flight, in short straight runs that follow its bow (in walk mode they keep you
  // on the treads as the flight curves).
  const level = Math.round(yBase / FLOOR_H);
  const rails = useMemo(() => flightRails(level), [level]);

  return (
    <group>
      <RailRuns segs={rails} />
      <group userData={NO_COLLIDE}>
        {items.map((st, idx) => (
          <group key={idx} position={[st.x, st.y, st.z]} rotation={[0, st.yaw, 0]}>
            {/* Oak stair tread (walk mode treats the flight as a ramp, walk/walkPhysics.ts) */}
            <mesh castShadow receiveShadow material={p.oakFloor}>
              <boxGeometry args={[STAIR_HALF_W * 2, 0.06, 0.36]} />
            </mesh>
            {/* Steel center spine bracket */}
            <mesh position={[0, -0.09, 0]} material={p.blackSteel}>
              <boxGeometry args={[0.16, 0.14, 0.36]} />
            </mesh>
            {/* Outer steel handrail post */}
            {idx % 2 === 0 && (
              <mesh position={[STAIR_HALF_W - 0.05, 0.45, 0]} material={p.blackSteel}>
                <cylinderGeometry args={[0.02, 0.02, 0.9, 8]} />
              </mesh>
            )}
          </group>
        ))}
      </group>
    </group>
  );
}

/** Multi-floor curved spiral slide from Floor 02 (The Studio) down to Ground Floor (The Commons). */
function SpiralSlide() {
  const p = getPbrPalette();
  const { tubeGeo, railGeo, posts } = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const railPts: THREE.Vector3[] = [];
    const samples = 48;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const s = sampleSpiralSlide(t);
      pts.push(new THREE.Vector3(s.x, s.y, s.z));
      railPts.push(new THREE.Vector3(s.x, s.y + 0.52, s.z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const railCurve = new THREE.CatmullRomCurve3(railPts);
    const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.44, 14, false);
    const railGeo = new THREE.TubeGeometry(railCurve, 64, 0.04, 8, false);
    const posts = [0.15, 0.45, 0.75].map((t) => sampleSpiralSlide(t));
    return { tubeGeo, railGeo, posts };
  }, []);

  const topY = SLIDE_START_FLOOR * FLOOR_H;
  const botY = SLIDE_END_FLOOR * FLOOR_H;

  return (
    <group userData={NO_COLLIDE}>
      {/* Glass guards around the slide's openings on Floors 01 and 02 */}
      {[1, 2].map((lvl) => (
        <mesh key={lvl} position={[SLIDE_CENTER.x, lvl * FLOOR_H + 0.5, SLIDE_CENTER.z]} material={p.glassRailing}>
          <cylinderGeometry args={[SLIDE_HOLE_R + 0.04, SLIDE_HOLE_R + 0.04, 0.95, 40, 1, true]} />
        </mesh>
      ))}
      {[1, 2].map((lvl) => (
        <mesh key={`r${lvl}`} position={[SLIDE_CENTER.x, lvl * FLOOR_H + 0.98, SLIDE_CENTER.z]} rotation={[Math.PI / 2, 0, 0]} material={p.blackSteel}>
          <torusGeometry args={[SLIDE_HOLE_R + 0.04, 0.03, 6, 48]} />
        </mesh>
      ))}
      {/* Main curved metallic terracotta-stainless spiral slide tube */}
      <mesh geometry={tubeGeo} material={p.slideMetal} castShadow receiveShadow />
      {/* Brushed aluminum safety handrail tube */}
      <mesh geometry={railGeo} material={p.aluminum} castShadow />
      {/* Central brushed steel column supporting the helix */}
      <mesh position={[SLIDE_CENTER.x, (topY + botY) * 0.5 + 0.2, SLIDE_CENTER.z]} material={p.blackSteel} castShadow>
        <cylinderGeometry args={[0.14, 0.16, topY - botY + 1.0, 16]} />
      </mesh>
      {/* Radial support struts */}
      {posts.map((pt, i) => (
        <mesh
          key={i}
          position={[(pt.x + SLIDE_CENTER.x) * 0.5, pt.y - 0.35, (pt.z + SLIDE_CENTER.z) * 0.5]}
          rotation={[0, -Math.atan2(pt.z - SLIDE_CENTER.z, pt.x - SLIDE_CENTER.x), Math.PI / 2]}
          material={p.blackSteel}
        >
          <cylinderGeometry args={[0.04, 0.04, 1.45, 8]} />
        </mesh>
      ))}
      {/* Floor 02 entry gate arch */}
      <mesh position={[SLIDE_CENTER.x - 1.1, topY + 0.65, SLIDE_CENTER.z]} material={p.aluminum}>
        <torusGeometry args={[0.52, 0.045, 10, 20, Math.PI]} />
      </mesh>
      {/* Ground Floor cushioned landing pad */}
      <mesh position={[sampleSpiralSlide(1).x, botY + 0.05, sampleSpiralSlide(1).z + 0.45]} receiveShadow>
        <boxGeometry args={[1.65, 0.1, 1.85]} />
        <meshStandardMaterial color="#e07a5f" roughness={0.82} />
      </mesh>
    </group>
  );
}

/** Continuous glass elevator shaft with live animated cab following active elevator riders. */
function GlassElevatorShaft({ floors, agents }: { floors: BuildingFloor[]; agents: RepoAgent[] }) {
  const p = getPbrPalette();
  const cabRef = useRef<THREE.Group | null>(null);
  const totalH = floors.length * FLOOR_H;

  useFrame(({ clock }, delta) => {
    if (!cabRef.current) return;
    // Track any agent currently riding the elevator, otherwise gently patrol
    if (walkLive.cabY !== null) {
      cabRef.current.position.y = walkLive.cabY - 0.1;
      return;
    }
    const rider = agents.find((a) => a.location.path[0]?.mode === 'elevator');
    const targetY = rider
      ? rider.location.y
      : ((Math.sin(clock.elapsedTime * 0.22) * 0.5 + 0.5) * Math.max(1, floors.length - 1)) * FLOOR_H;
    cabRef.current.position.y = THREE.MathUtils.lerp(cabRef.current.position.y, targetY + 0.18, Math.min(1, delta * 3.5));
  });

  return (
    <group position={[ELEVATOR_POS.x, 0, ELEVATOR_POS.z]} userData={NO_COLLIDE}>
      {/* 4 vertical black steel shaft columns */}
      {[
        [-0.95, -0.95],
        [0.95, -0.95],
        [-0.95, 0.95],
        [0.95, 0.95],
      ].map(([cx, cz], i) => (
        <mesh key={i} position={[cx, totalH * 0.5, cz]} material={p.blackSteel} castShadow>
          <boxGeometry args={[0.1, totalH + 0.4, 0.1]} />
        </mesh>
      ))}
      {/* Transmissive glass shaft panels (front & right side) */}
      <mesh position={[0, totalH * 0.5, 0.96]} material={p.glassPod}>
        <planeGeometry args={[1.82, totalH]} />
      </mesh>
      <mesh position={[0.96, totalH * 0.5, 0]} rotation={[0, Math.PI / 2, 0]} material={p.glassPod}>
        <planeGeometry args={[1.82, totalH]} />
      </mesh>
      {/* Brushed steel counterweight rails */}
      <mesh position={[-0.78, totalH * 0.5, -0.82]} material={p.aluminum}>
        <boxGeometry args={[0.05, totalH, 0.05]} />
      </mesh>
      <mesh position={[0.78, totalH * 0.5, -0.82]} material={p.aluminum}>
        <boxGeometry args={[0.05, totalH, 0.05]} />
      </mesh>
      {/* Animated glass & brushed brass elevator cab */}
      <group ref={cabRef} position={[0, 0.18, 0]}>
        <mesh position={[0, 0.05, 0]} material={p.darkWalnut} castShadow>
          <boxGeometry args={[1.62, 0.1, 1.62]} />
        </mesh>
        <mesh position={[0, 2.38, 0]} material={p.blackSteel}>
          <boxGeometry args={[1.66, 0.12, 1.66]} />
        </mesh>
        <mesh position={[0, 2.3, 0]} material={p.coveLight}>
          <boxGeometry args={[1.1, 0.04, 1.1]} />
        </mesh>
        <mesh position={[0, 1.22, -0.78]} material={p.brass}>
          <boxGeometry args={[1.58, 2.24, 0.06]} />
        </mesh>
        <mesh position={[-0.78, 1.22, 0]} material={p.glassRailing}>
          <boxGeometry args={[0.05, 2.24, 1.56]} />
        </mesh>
        <mesh position={[0.78, 1.22, 0]} material={p.glassRailing}>
          <boxGeometry args={[0.05, 2.24, 1.56]} />
        </mesh>
      </group>
    </group>
  );
}

export function TowerStructure({ floors, agents }: { floors: BuildingFloor[]; agents: RepoAgent[] }) {
  const p = getPbrPalette();
  const levels = floors.length;
  const slabs = useMemo(() => Array.from({ length: levels }, (_, i) => slabGeometry(i)), [levels]);
  useEffect(() => () => slabs.forEach((g) => g.dispose()), [slabs]);
  const interiorFloors = floors.filter((f) => f.theme !== 'rooftop');
  const totalWallH = interiorFloors.length * FLOOR_H;

  return (
    <group>
      {/* Left exposed architectural concrete + brick pier + vertical steel architectural louver fins */}
      <mesh position={[-TOWER_HALF_W - 0.35, totalWallH * 0.5, 0]} material={p.concrete} castShadow receiveShadow>
        <boxGeometry args={[0.7, totalWallH + SLAB_H, TOWER_D + 0.45]} />
      </mesh>
      <mesh position={[-TOWER_HALF_W - 0.72, totalWallH * 0.5, -1.5]} material={p.brickPier} castShadow receiveShadow>
        <boxGeometry args={[0.32, totalWallH + SLAB_H, TOWER_D - 2.6]} />
      </mesh>
      {[-3.8, -1.2, 1.4, 3.8].map((fz, i) => (
        <mesh key={`lf-${i}`} position={[-TOWER_HALF_W - 0.76, totalWallH * 0.5, fz]} material={p.blackSteel} castShadow>
          <boxGeometry args={[0.14, totalWallH + 0.6, 0.14]} />
        </mesh>
      ))}

      {/* Right exposed architectural concrete + brick pier + vertical steel louver fins */}
      <mesh position={[TOWER_HALF_W + 0.35, totalWallH * 0.5, 0]} material={p.concrete} castShadow receiveShadow>
        <boxGeometry args={[0.7, totalWallH + SLAB_H, TOWER_D + 0.45]} />
      </mesh>
      <mesh position={[TOWER_HALF_W + 0.72, totalWallH * 0.5, -1.5]} material={p.brickPier} castShadow receiveShadow>
        <boxGeometry args={[0.32, totalWallH + SLAB_H, TOWER_D - 2.6]} />
      </mesh>
      {[-3.8, -1.2, 1.4, 3.8].map((fz, i) => (
        <mesh key={`rf-${i}`} position={[TOWER_HALF_W + 0.76, totalWallH * 0.5, fz]} material={p.blackSteel} castShadow>
          <boxGeometry args={[0.14, totalWallH + 0.6, 0.14]} />
        </mesh>
      ))}

      {/* Front cutaway vertical black-steel I-beam structural edge columns */}
      {[-TOWER_HALF_W + 0.04, TOWER_HALF_W - 0.04].map((cx, i) => (
        <mesh key={`col-${i}`} position={[cx, totalWallH * 0.5, TOWER_HALF_D + 0.02]} material={p.blackSteel} castShadow>
          <boxGeometry args={[0.24, totalWallH + SLAB_H, 0.24]} />
        </mesh>
      ))}

      {/* Per-floor slabs, back walls, front fascia beams, cove lighting, and stairs */}
      {floors.map((floor) => {
        const y = floor.yElevation;
        const isRoof = floor.theme === 'rooftop';
        return (
          <group key={floor.id}>
            {/* Main concrete/wood floor slab, open over the stairs, the shaft and the slide */}
            <mesh
              position={[0, y, 0]}
              geometry={slabs[floor.index]}
              material={floorMaterialFor(floor.theme)}
              receiveShadow
              castShadow
              userData={NO_COLLIDE}
            />
            {floor.index > 0 && <StairwellGuard level={floor.index} />}
            {/* Front open cutaway steel I-beam edge trim */}
            <mesh position={[0, y - SLAB_H * 0.5, TOWER_HALF_D + 0.04]} material={p.blackSteel} castShadow userData={NO_COLLIDE}>
              <boxGeometry args={[TOWER_W + 1.4, SLAB_H + 0.04, 0.14]} />
            </mesh>
            {/* Subtle floor accent indicator strip along front cutaway fascia */}
            <mesh position={[-TOWER_HALF_W + 1.6, y - SLAB_H * 0.5, TOWER_HALF_D + 0.12]}>
              <boxGeometry args={[2.2, 0.08, 0.03]} />
              <meshBasicMaterial color={floor.accentColor} toneMapped={false} />
            </mesh>

            {!isRoof && (
              <>
                {/* Architectural back wall + crisp matte-black aluminum baseboard trim */}
                <mesh
                  position={[0, y + FLOOR_H * 0.5, -TOWER_HALF_D]}
                  material={backWallMaterialFor(floor.theme)}
                  receiveShadow
                >
                  <boxGeometry args={[TOWER_W, FLOOR_H, 0.24]} />
                </mesh>
                <mesh position={[0, y + 0.09, -TOWER_HALF_D + 0.14]} material={p.blackSteel}>
                  <boxGeometry args={[TOWER_W, 0.16, 0.05]} />
                </mesh>

                {/* Ceiling acoustic steel cross-ribs for crisp architectural depth */}
                {/* Clear of the stairwell, shaft and slide openings above */}
                {[-3.8, 1.2, 5.6].map((bx, bi) => (
                  <mesh key={bi} position={[bx, y + FLOOR_H - SLAB_H - 0.07, 0]} material={p.blackSteel} userData={NO_COLLIDE}>
                    <boxGeometry args={[0.14, 0.12, TOWER_D - 0.2]} />
                  </mesh>
                ))}

                {/* Front open cutaway subtle low glass safety balustrade (only on upper floors) */}
                {floor.index > 0 && (
                  <group position={[0, y + 0.38, TOWER_HALF_D - 0.06]}>
                    <mesh material={p.glassRailing}>
                      <boxGeometry args={[TOWER_W - 0.4, 0.72, 0.03]} />
                    </mesh>
                    <mesh position={[0, 0.37, 0]} material={p.blackSteel}>
                      <boxGeometry args={[TOWER_W - 0.3, 0.04, 0.06]} />
                    </mesh>
                  </group>
                )}

                {/* Warm linear architectural ceiling cove lights */}
                <mesh position={[-2.2, y + FLOOR_H - SLAB_H - 0.05, -0.5]} material={p.coveLight} userData={NO_COLLIDE}>
                  <boxGeometry args={[5.0, 0.05, 0.14]} />
                </mesh>
                <mesh position={[4.2, y + FLOOR_H - SLAB_H - 0.05, -0.5]} material={p.coveLight} userData={NO_COLLIDE}>
                  <boxGeometry args={[5.5, 0.05, 0.14]} />
                </mesh>
              </>
            )}

            {/* Curved staircase connecting this floor up to the next */}
            {floor.index < floors.length - 1 && <CurvedStaircase yBase={y} />}
          </group>
        );
      })}

      <GlassElevatorShaft floors={floors} agents={agents} />
      <SpiralSlide />
    </group>
  );
}
