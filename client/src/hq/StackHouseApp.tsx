// Top-level StackHouse 3D Multi-Floor GitHub Agent Headquarters application shell.

import { lazy, Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RiggedAvatar } from './avatars/RiggedAvatar';
import { TowerHud } from './hud/TowerHud';
import { WalkHud } from './hud/WalkHud';
import { useHqStore } from './hqStore';
import { TIERS, autoSample, newAuto } from './quality';
import { EnvironmentLighting } from './scene/EnvironmentLighting';
import { FloorFacilities } from './scene/FloorFacilities';
import { TowerCameraRig } from './scene/TowerCameraRig';
import { TowerStructure } from './scene/TowerStructure';
import { setPaletteAnisotropy } from './scene/pbrMaterials';
import { WalkController } from './walk/WalkController';
import { useWalkHud } from './walk/walkState';
import './hq.css';

// The voice chat (Kokoro TTS, speech recognition, Firebase AI Logic, the big portrait) loads only when someone opens
// an agent, so first paint never downloads Firebase or the voice stack. Warmed in idle time after the tower shows.
const loadVoiceModal = () => import('../components/AgentVoiceModal');
const AgentVoiceModal = lazy(() => loadVoiceModal().then((m) => ({ default: m.AgentVoiceModal })));

/** Telemetry on window.__stackhouseStats (FPS, draw calls, triangles), and the frame rate fed to Auto graphics. */
function PerfTelemetry() {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const lastAt = useRef(performance.now());
  const auto = useRef(newAuto(useHqStore.getState().tier));

  useFrame(() => {
    frames.current += 1;
    const now = performance.now();
    const elapsed = now - lastAt.current;
    if (elapsed >= 1000) {
      const fps = Math.round((frames.current * 1000) / elapsed);
      frames.current = 0;
      lastAt.current = now;
      const { quality, tier, setAutoTier } = useHqStore.getState();
      // Under 5 FPS is a throttled background tab, not a slow GPU: don't let it pull the tier down.
      if (quality === 'auto' && document.visibilityState === 'visible' && fps >= 5) {
        if (auto.current.tier !== tier) auto.current = newAuto(tier);
        auto.current = autoSample(auto.current, fps);
        if (auto.current.tier !== tier) setAutoTier(auto.current.tier);
      }
      (window as unknown as Record<string, unknown>).__stackhouseStats = {
        fps,
        tier,
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
      };
    }
  });
  return null;
}

export function StackHouseApp() {
  const connect = useHqStore((s) => s.connect);
  const loaded = useHqStore((s) => s.loaded);
  const floors = useHqStore((s) => s.floors);
  const agents = useHqStore((s) => s.agents);
  const lighting = useHqStore((s) => s.lighting);
  const selectedFloorIndex = useHqStore((s) => s.selectedFloorIndex);
  const selectedAgentId = useHqStore((s) => s.selectedAgentId);
  const cameraMode = useHqStore((s) => s.cameraMode);
  const showPills = useHqStore((s) => s.showPills);
  const bloomEnabled = useHqStore((s) => s.bloomEnabled);
  const voiceStatus = useHqStore((s) => s.voiceStatus);
  const selectAgent = useHqStore((s) => s.selectAgent);
  const dispatchTask = useHqStore((s) => s.dispatchTask);
  const celebrateAgent = useHqStore((s) => s.celebrateAgent);
  const tier = useHqStore((s) => s.tier);
  const weather = useHqStore((s) => s.weather);
  const spec = TIERS[tier];
  const collisionRoot = useRef<THREE.Group | null>(null);
  const walking = cameraMode === 'visitor';
  const walkLevel = useWalkHud((s) => s.level);
  const pointedAt = useWalkHud((s) => (s.prompt?.kind === 'talk' ? s.prompt.agentId : null));

  useEffect(() => {
    setPaletteAnisotropy(spec.anisotropy);
  }, [spec.anisotropy, floors.length]);

  useEffect(() => connect(), [connect]);

  useEffect(() => {
    if (!loaded) return;
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 2000));
    idle(() => void loadVoiceModal().catch(() => undefined));
  }, [loaded]);

  // Press Escape to close the Click-to-Talk Big Avatar modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedAgentId) selectAgent(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedAgentId, selectAgent]);

  const selectedAgent = selectedAgentId ? agents.find((a) => a.id === selectedAgentId) ?? null : null;

  return (
    <div className="sh-root">
      <Canvas
        shadows
        dpr={spec.dpr}
        camera={{ fov: 44, near: 0.2, far: 260, position: [1.2, 16, 47] }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.0;
          gl.shadowMap.enabled = true;
          // PCF with a per-light radius: the soft edges come from the light's shadow.radius (scene/EnvironmentLighting).
          gl.shadowMap.type = THREE.PCFShadowMap;
        }}
        onPointerMissed={() => {
          if (selectedAgentId) selectAgent(null);
        }}
      >
        <Suspense fallback={null}>
          <EnvironmentLighting
            mode={lighting}
            floors={floors}
            bloomEnabled={bloomEnabled}
            spec={spec}
            weather={weather}
            walking={walking}
            selectedFloorIndex={selectedFloorIndex}
          />
          {/* Everything walk mode can bump into (walk/WalkController.tsx reads its meshes' boxes). */}
          <group ref={collisionRoot}>
            <TowerStructure floors={floors} agents={agents} />
            <FloorFacilities floors={floors} agents={agents} lighting={lighting} />
          </group>
          {agents.map((agent) => (
            <RiggedAvatar
              key={agent.id}
              agent={agent}
              selected={agent.id === selectedAgentId}
              noticed={walking && agent.id === pointedAt}
              // Walking, only the name tags on your own floor: the rest would show through the slabs.
              showPills={showPills && (!walking || agent.location.floorIndex === walkLevel)}
              onSelect={(clicked) => selectAgent(clicked.id)}
            />
          ))}
          <TowerCameraRig
            floors={floors}
            agents={agents}
            selectedFloorIndex={selectedFloorIndex}
            selectedAgentId={selectedAgentId}
            cameraMode={cameraMode}
          />
          <WalkController active={walking} floors={floors} agents={agents} collisionRoot={collisionRoot} />
          <PerfTelemetry />
        </Suspense>
      </Canvas>

      {!loaded && (
        <div className="sh-loading-banner">
          Initializing StackHouse 3D Multi-Floor GitHub Agent HQ…
        </div>
      )}

      <TowerHud />
      {walking && <WalkHud />}

      {selectedAgent && (
        <Suspense fallback={<div className="sh-loading-banner">Opening voice chat…</div>}>
          <AgentVoiceModal
            agent={selectedAgent}
            voiceStatus={voiceStatus}
            onClose={() => selectAgent(null)}
            onDispatchTask={dispatchTask}
            onCelebrate={celebrateAgent}
          />
        </Suspense>
      )}
    </div>
  );
}
