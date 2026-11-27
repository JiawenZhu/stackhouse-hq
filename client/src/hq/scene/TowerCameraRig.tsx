// Smooth multi-mode architectural camera rig supporting:
// 1. Orbit Cutaway (full tower overview, floor jump glides, and smooth focus on clicked agent)
// 2. Follow Agent (smoothly tracks an agent riding stairs, elevator, or spiral slide)
// 3. WASD Visitor (keyboard stroll + Q/E elevation across every open cutaway floor)

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { BuildingFloor, CameraViewMode, RepoAgent } from '../../../../shared/hqTypes';
import { FLOOR_H } from '../../../../shared/buildingLayout';

export function TowerCameraRig({
  floors,
  agents,
  selectedFloorIndex,
  selectedAgentId,
  cameraMode,
}: {
  floors: BuildingFloor[];
  agents: RepoAgent[];
  selectedFloorIndex: number | null;
  selectedAgentId: string | null;
  cameraMode: CameraViewMode;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const camera = useThree((s) => s.camera);

  const desiredTarget = useRef(new THREE.Vector3(0, 11, 0));
  const desiredPos = useRef(new THREE.Vector3(0, 14, 34));
  const scratchA = useRef(new THREE.Vector3());
  const scratchB = useRef(new THREE.Vector3());
  const scratchC = useRef(new THREE.Vector3());
  const gliding = useRef(false);
  const keys = useRef(new Set<string>());

  // Track WASD + arrow + Q/E keys for Visitor mode
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
      keys.current.add(e.key.toLowerCase());
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Glide camera when selected agent or selected floor changes in Orbit Cutaway mode
  useEffect(() => {
    if (cameraMode !== 'orbit') return;

    const focusedAgent = selectedAgentId ? agents.find((a) => a.id === selectedAgentId) : null;
    if (focusedAgent) {
      // Shift target slightly left so the focused agent stays nicely framed beside the right-hand voice drawer
      desiredTarget.current.set(focusedAgent.location.x + 1.1, focusedAgent.location.y + 1.25, focusedAgent.location.z);
      desiredPos.current.set(focusedAgent.location.x + 1.6, focusedAgent.location.y + 2.35, focusedAgent.location.z + 7.2);
      gliding.current = true;
      return;
    }

    if (selectedFloorIndex !== null) {
      const floor = floors.find((f) => f.index === selectedFloorIndex);
      if (floor) {
        desiredTarget.current.set(0, floor.yElevation + 1.6, 0);
        desiredPos.current.set(0, floor.yElevation + 4.4, 21.5);
        gliding.current = true;
        return;
      }
    }

    // Full Tower Overview cutaway framing: cleanly fits Rooftop Sky Garden + all 6 floors + exterior cars
    const topY = (floors.length - 1) * FLOOR_H + 3.2;
    const midY = topY * 0.49;
    const dist = Math.max(46, floors.length * 6.7);
    desiredTarget.current.set(0, midY, 0);
    desiredPos.current.set(1.2, midY + 3.2, dist);
    gliding.current = true;
  }, [selectedFloorIndex, selectedAgentId, cameraMode, floors.length]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const controls = controlsRef.current;
    if (!controls) return;

    if (cameraMode === 'follow') {
      const targetAgent =
        (selectedAgentId ? agents.find((a) => a.id === selectedAgentId) : null) ??
        agents.find((a) => a.location.path.length > 0) ??
        agents[0];
      if (targetAgent) {
        const t = scratchA.current.set(targetAgent.location.x, targetAgent.location.y + 1.3, targetAgent.location.z);
        const p = scratchB.current.set(targetAgent.location.x + 2.6, targetAgent.location.y + 2.9, targetAgent.location.z + 8.5);
        controls.target.lerp(t, Math.min(1, dt * 4.5));
        camera.position.lerp(p, Math.min(1, dt * 3.5));
        controls.update();
      }
      return;
    }

    if (cameraMode === 'visitor') {
      const speed = 9.5 * dt;
      const forward = scratchA.current;
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() > 0.0001) forward.normalize();
      const right = scratchB.current.crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();

      const move = scratchC.current.set(0, 0, 0);
      if (keys.current.has('w') || keys.current.has('arrowup')) move.add(forward);
      if (keys.current.has('s') || keys.current.has('arrowdown')) move.sub(forward);
      if (keys.current.has('d') || keys.current.has('arrowright')) move.add(right);
      if (keys.current.has('a') || keys.current.has('arrowleft')) move.sub(right);
      if (keys.current.has('e') || keys.current.has(' ')) move.y += 0.7;
      if (keys.current.has('q') || keys.current.has('shift')) move.y -= 0.7;

      if (move.lengthSq() > 0) {
        move.normalize().multiplyScalar(speed);
        camera.position.add(move);
        controls.target.add(move);
        camera.position.y = Math.max(1.2, Math.min(floors.length * FLOOR_H + 8, camera.position.y));
        controls.target.y = Math.max(0.6, Math.min(floors.length * FLOOR_H + 8, controls.target.y));
      }
      controls.update();
      return;
    }

    // Orbit Cutaway mode smooth glide
    if (gliding.current) {
      camera.position.lerp(desiredPos.current, Math.min(1, dt * 4.2));
      controls.target.lerp(desiredTarget.current, Math.min(1, dt * 5.2));
      if (
        camera.position.distanceTo(desiredPos.current) < 0.08 &&
        controls.target.distanceTo(desiredTarget.current) < 0.08
      ) {
        gliding.current = false;
      }
    }
    controls.update();
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={4.5}
      maxDistance={68}
      maxPolarAngle={Math.PI * 0.495}
      minPolarAngle={0.14}
      minAzimuthAngle={-Math.PI * 0.48}
      maxAzimuthAngle={Math.PI * 0.48}
      onStart={() => {
        gliding.current = false;
      }}
    />
  );
}
