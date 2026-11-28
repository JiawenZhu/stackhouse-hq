// Top-level StackHouse 3D Multi-Floor GitHub Agent Headquarters application shell.

import { Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { AgentVoiceModal } from '../components/AgentVoiceModal';
import { warmHybridAiStack } from '../firebase/hybridAiService';
import { prefetchCloudVoice } from '../voice/speakers';
import { RiggedAvatar } from './avatars/RiggedAvatar';
import { TowerHud } from './hud/TowerHud';
import { useHqStore } from './hqStore';
import { EnvironmentLighting } from './scene/EnvironmentLighting';
import { FloorFacilities } from './scene/FloorFacilities';
import { TowerCameraRig } from './scene/TowerCameraRig';
import { TowerStructure } from './scene/TowerStructure';
import './hq.css';

/** Lightweight 60 FPS telemetry probe exposing draw calls, triangles, and rolling FPS on window.__stackhouseStats. */
function PerfTelemetry() {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const lastAt = useRef(performance.now());

  useFrame(() => {
    frames.current += 1;
    const now = performance.now();
    const elapsed = now - lastAt.current;
    if (elapsed >= 1000) {
      const fps = Math.round((frames.current * 1000) / elapsed);
      frames.current = 0;
      lastAt.current = now;
      (window as unknown as Record<string, unknown>).__stackhouseStats = {
        fps,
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

  useEffect(() => connect(), [connect]);

  // Speculatively pre-warm Firebase Hybrid AI + Firestore + top repo's opening voice clip during idle frames!
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void warmHybridAiStack();
    }, 350);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (agents.length === 0) return;
    const first = agents[0];
    const topIssue = first.repo.openIssues[0];
    const opening = topIssue
      ? `Hey, I'm ${first.displayName} on ${first.repo.name}. ${first.repo.recentCommits.length} fixes shipped, ${first.repo.openIssues.length} open starting with number ${topIssue.number}. What should I note down?`
      : `Hey, I'm ${first.displayName} on ${first.repo.name}. Branch ${first.repo.activeBranch} is green with zero open issues. What should we build next?`;
    const t = window.setTimeout(() => {
      void prefetchCloudVoice(opening, first.appearance.voiceId);
    }, 700);
    return () => window.clearTimeout(t);
  }, [agents.length]);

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
        dpr={[1, 2]}
        camera={{ fov: 44, near: 0.2, far: 260, position: [1.2, 16, 47] }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.02;
          gl.shadowMap.enabled = true;
          gl.shadowMap.type = THREE.PCFSoftShadowMap;
        }}
        onPointerMissed={() => {
          if (selectedAgentId) selectAgent(null);
        }}
      >
        <Suspense fallback={null}>
          <EnvironmentLighting mode={lighting} floors={floors} bloomEnabled={bloomEnabled} />
          <TowerStructure floors={floors} agents={agents} />
          <FloorFacilities floors={floors} agents={agents} lighting={lighting} />
          {agents.map((agent) => (
            <RiggedAvatar
              key={agent.id}
              agent={agent}
              selected={agent.id === selectedAgentId}
              showPills={showPills}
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
          <PerfTelemetry />
        </Suspense>
      </Canvas>

      {!loaded && (
        <div className="sh-loading-banner">
          Initializing StackHouse 3D Multi-Floor GitHub Agent HQ…
        </div>
      )}

      <TowerHud />

      <AgentVoiceModal
        agent={selectedAgent}
        voiceStatus={voiceStatus}
        onClose={() => selectAgent(null)}
        onDispatchTask={dispatchTask}
        onCelebrate={celebrateAgent}
      />
    </div>
  );
}
