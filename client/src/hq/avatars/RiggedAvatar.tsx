// Realistic-proportioned articulated PBR 3D humanoid avatar + high-detail close-up portrait rig
// supporting smooth skeletal animations (idle, walk, sit_type, talk_gesture, play_pool,
// play_ping_pong, drink_coffee, slide_down, smoke_idle, dance) and audio-reactive lip-sync.
// In a conversation (its voice chat open) a person stays put, stands, turns to face you and talks with their hands,
// listens, thinks; pointed at (hovered, or under walk mode's crosshair) they look round at you and wave.

import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { AgentAnim, AvatarAppearance, RepoAgent } from '../../../../shared/hqTypes';
import type { VisemeFrame } from '../../voice/speakers';
import { neckPitch, neckTurn, talkLive, waveAmount, wrapAngle, yawToward } from './conversation';

function HairMesh({ appearance }: { appearance: AvatarAppearance }) {
  const mat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: appearance.hairColor, roughness: 0.72, metalness: 0.05 }),
    [appearance.hairColor],
  );
  switch (appearance.hairStyle) {
    case 'long':
      return (
        <group>
          <mesh position={[0, 0.04, 0.01]} material={mat} castShadow>
            <sphereGeometry args={[0.132, 16, 14]} />
          </mesh>
          <mesh position={[0, -0.09, -0.06]} material={mat} castShadow>
            <capsuleGeometry args={[0.095, 0.16, 8, 12]} />
          </mesh>
          <mesh position={[-0.095, -0.05, -0.01]} material={mat}>
            <capsuleGeometry args={[0.036, 0.14, 6, 8]} />
          </mesh>
          <mesh position={[0.095, -0.05, -0.01]} material={mat}>
            <capsuleGeometry args={[0.036, 0.14, 6, 8]} />
          </mesh>
        </group>
      );
    case 'bun':
      return (
        <group>
          <mesh position={[0, 0.045, -0.01]} material={mat} castShadow>
            <sphereGeometry args={[0.128, 16, 14]} />
          </mesh>
          <mesh position={[0, 0.14, -0.09]} material={mat} castShadow>
            <sphereGeometry args={[0.058, 12, 12]} />
          </mesh>
        </group>
      );
    case 'waves':
      return (
        <group>
          <mesh position={[0, 0.04, -0.01]} material={mat} castShadow>
            <sphereGeometry args={[0.134, 16, 14]} />
          </mesh>
          <mesh position={[-0.09, -0.04, -0.03]} material={mat} castShadow>
            <sphereGeometry args={[0.065, 10, 10]} />
          </mesh>
          <mesh position={[0.09, -0.04, -0.03]} material={mat} castShadow>
            <sphereGeometry args={[0.065, 10, 10]} />
          </mesh>
        </group>
      );
    case 'fade':
      return (
        <mesh position={[0, 0.075, -0.01]} material={mat} castShadow>
          <boxGeometry args={[0.18, 0.085, 0.2]} />
        </mesh>
      );
    case 'medium':
      return (
        <mesh position={[0, 0.05, -0.015]} material={mat} castShadow>
          <sphereGeometry args={[0.13, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
        </mesh>
      );
    default:
      return (
        <mesh position={[0, 0.055, -0.01]} material={mat} castShadow>
          <sphereGeometry args={[0.126, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54]} />
        </mesh>
      );
  }
}

/** Realistic humanoid rig moving smoothly through the multi-floor cutaway tower. */
export function RiggedAvatar({
  agent,
  selected,
  noticed = false,
  showPills,
  onSelect,
}: {
  agent: RepoAgent;
  selected: boolean;
  /** Pointed at from walk mode (under the crosshair). */
  noticed?: boolean;
  showPills: boolean;
  onSelect: (agent: RepoAgent) => void;
}) {
  const rootRef = useRef<THREE.Group | null>(null);
  const hipsRef = useRef<THREE.Group | null>(null);
  const torsoRef = useRef<THREE.Group | null>(null);
  const headRef = useRef<THREE.Group | null>(null);
  const leftArmRef = useRef<THREE.Group | null>(null);
  const rightArmRef = useRef<THREE.Group | null>(null);
  const leftForeRef = useRef<THREE.Group | null>(null);
  const rightForeRef = useRef<THREE.Group | null>(null);
  const leftLegRef = useRef<THREE.Group | null>(null);
  const rightLegRef = useRef<THREE.Group | null>(null);
  const mouthRef = useRef<THREE.Mesh | null>(null);
  const heldPos = useRef<THREE.Vector3 | null>(null);
  const talkSince = useRef<number | null>(null);
  const noticeSince = useRef<number | null>(null);
  const leftLidRef = useRef<THREE.Mesh | null>(null);
  const rightLidRef = useRef<THREE.Mesh | null>(null);

  const [hovered, setHovered] = useState(false);

  const smoothPos = useRef(new THREE.Vector3(agent.location.x, agent.location.y, agent.location.z));
  const targetPosScratch = useRef(new THREE.Vector3());
  const smoothYaw = useRef(agent.location.yaw);
  const seedPhase = useMemo(() => {
    let h = 0;
    for (let i = 0; i < agent.id.length; i++) h = (h * 31 + agent.id.charCodeAt(i)) % 1000;
    return (h / 1000) * Math.PI * 2;
  }, [agent.id]);

  const mats = useMemo(() => {
    const a = agent.appearance;
    return {
      skin: new THREE.MeshStandardMaterial({ color: a.skinTone, roughness: 0.56, metalness: 0.02 }),
      top: new THREE.MeshStandardMaterial({ color: a.outfitTop, roughness: 0.78, metalness: 0.03 }),
      jacket: a.jacketColor
        ? new THREE.MeshStandardMaterial({ color: a.jacketColor, roughness: 0.72, metalness: 0.06 })
        : null,
      bottom: new THREE.MeshStandardMaterial({ color: a.outfitBottom, roughness: 0.84, metalness: 0.02 }),
      shoe: new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.12 }),
      eye: new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.15 }),
      glasses: new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.25, metalness: 0.75 }),
    };
  }, [agent.appearance]);

  useFrame(({ clock, camera }, delta) => {
    const dt = Math.min(delta, 0.05);
    const now = clock.elapsedTime;
    const t = now + seedPhase;
    const talking = selected;
    const attentive = !talking && (noticed || hovered);
    if (talking) talkSince.current ??= now;
    else talkSince.current = null;
    if (attentive) noticeSince.current ??= now;
    else noticeSince.current = null;
    // In a conversation nobody wanders off mid-sentence: they get up from whatever they were doing (a desk's monitor
    // would hide their face) and stand to talk.
    const anim: AgentAnim = talking ? 'idle' : agent.anim;

    // Smooth spatial interpolation toward server-authoritative multi-floor coordinates (zero per-frame alloc);
    // held where they were while their chat is open.
    if (talking && !heldPos.current) {
      const held = smoothPos.current.clone();
      // Getting up from a desk: step out beside the chair on your side (and back a little if you're behind it), so
      // neither the chair nor the desk is in the way, then turn to you.
      if (agent.anim === 'sit_type') {
        const yaw = agent.location.yaw;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const dx = camera.position.x - held.x;
        const dz = camera.position.z - held.z;
        const lateral = dx * fz - dz * fx;
        const side = lateral >= 0 ? 1 : -1;
        const behind = dx * fx + dz * fz < 0 ? 0.25 : 0;
        held.x += fz * side * 0.78 - fx * behind;
        held.z += -fx * side * 0.78 - fz * behind;
      }
      heldPos.current = held;
    } else if (!talking) heldPos.current = null;
    const target = heldPos.current
      ? targetPosScratch.current.copy(heldPos.current)
      : targetPosScratch.current.set(agent.location.x, agent.location.y, agent.location.z);
    const dist = smoothPos.current.distanceTo(target);
    const lerpSpeed = dist > 6 ? 12 : anim === 'slide_down' ? 11 : 6.5;
    smoothPos.current.lerp(target, Math.min(1, dt * lerpSpeed));

    // Shortest-angle yaw interpolation; in a conversation, toward you (a desk chair swivels round).
    const wantYaw = talking
      ? yawToward(smoothPos.current.x, smoothPos.current.z, camera.position.x, camera.position.z)
      : agent.location.yaw;
    const diff = wrapAngle(wantYaw - smoothYaw.current);
    smoothYaw.current += diff * Math.min(1, dt * (talking ? 4.5 : 8));

    if (rootRef.current) {
      rootRef.current.position.copy(smoothPos.current);
      rootRef.current.rotation.y = smoothYaw.current;
    }

    // Natural eye blink every ~3.8 seconds
    const blinkCycle = (t * 0.26) % 1;
    const blinkScale = blinkCycle > 0.96 ? 0.12 : 1;
    if (leftLidRef.current) leftLidRef.current.scale.y = blinkScale;
    if (rightLidRef.current) rightLidRef.current.scale.y = blinkScale;

    // Skeletal animation synthesis
    const hips = hipsRef.current;
    const torso = torsoRef.current;
    const head = headRef.current;
    const lArm = leftArmRef.current;
    const rArm = rightArmRef.current;
    const lFore = leftForeRef.current;
    const rFore = rightForeRef.current;
    const lLeg = leftLegRef.current;
    const rLeg = rightLegRef.current;
    if (!hips || !torso || !head || !lArm || !rArm || !lFore || !rFore || !lLeg || !rLeg) return;

    // Reset neutral base
    hips.position.y = 0.88;
    hips.rotation.set(0, 0, 0);
    torso.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    lArm.rotation.set(0, 0, 0.08);
    rArm.rotation.set(0, 0, -0.08);
    lFore.rotation.set(-0.1, 0, 0);
    rFore.rotation.set(-0.1, 0, 0);
    lLeg.rotation.set(0, 0, 0);
    rLeg.rotation.set(0, 0, 0);

    switch (anim) {
      case 'walk': {
        const w = t * 7.2;
        const stride = Math.sin(w);
        hips.position.y = 0.88 + Math.abs(Math.cos(w)) * 0.038;
        torso.rotation.x = 0.05;
        torso.rotation.y = -stride * 0.08;
        lLeg.rotation.x = stride * 0.56;
        rLeg.rotation.x = -stride * 0.56;
        lArm.rotation.x = -stride * 0.45;
        rArm.rotation.x = stride * 0.45;
        lFore.rotation.x = -0.25 - Math.max(0, stride) * 0.25;
        rFore.rotation.x = -0.25 - Math.max(0, -stride) * 0.25;
        break;
      }
      case 'sit_type': {
        hips.position.y = 0.5;
        torso.rotation.x = 0.14;
        head.rotation.x = 0.12 + Math.sin(t * 0.9) * 0.04;
        head.rotation.y = Math.sin(t * 0.65) * 0.12;
        lLeg.rotation.x = -Math.PI * 0.48;
        rLeg.rotation.x = -Math.PI * 0.48;
        lArm.rotation.x = -0.62;
        rArm.rotation.x = -0.62;
        lFore.rotation.x = -0.78 + Math.sin(t * 14) * 0.07;
        rFore.rotation.x = -0.78 + Math.cos(t * 15.5) * 0.07;
        break;
      }
      case 'talk_gesture': {
        hips.position.y = 0.88 + Math.sin(t * 2.2) * 0.01;
        torso.rotation.y = Math.sin(t * 1.4) * 0.08;
        head.rotation.x = Math.sin(t * 3.4) * 0.08;
        head.rotation.y = Math.sin(t * 1.8) * 0.14;
        lArm.rotation.set(-0.48 + Math.sin(t * 3.1) * 0.18, 0, 0.25);
        rArm.rotation.set(-0.55 + Math.cos(t * 2.7) * 0.22, 0, -0.28);
        lFore.rotation.x = -0.75;
        rFore.rotation.x = -0.85;
        break;
      }
      case 'play_pool': {
        hips.position.y = 0.78;
        torso.rotation.x = 0.58;
        head.rotation.x = -0.4;
        const thrust = Math.sin(t * 3.2) * 0.16;
        lArm.rotation.set(-0.95, 0, 0.22);
        rArm.rotation.set(-0.45 + thrust, 0, -0.18);
        rFore.rotation.x = -0.9 + thrust;
        lLeg.rotation.x = 0.22;
        rLeg.rotation.x = -0.22;
        break;
      }
      case 'play_ping_pong': {
        const rally = Math.sin(t * 4.4);
        hips.position.y = 0.82 + Math.abs(rally) * 0.03;
        torso.rotation.x = 0.24;
        torso.rotation.y = rally * 0.28;
        rArm.rotation.set(-0.65 - rally * 0.4, 0, -0.35);
        rFore.rotation.x = -0.7 + rally * 0.35;
        lArm.rotation.set(-0.35, 0, 0.3);
        lLeg.rotation.x = 0.15;
        rLeg.rotation.x = -0.15;
        break;
      }
      case 'drink_coffee': {
        const sip = Math.max(0, Math.sin(t * 0.95));
        hips.position.y = 0.88;
        rArm.rotation.set(-0.45 - sip * 0.55, 0, -0.14);
        rFore.rotation.x = -0.65 - sip * 0.55;
        head.rotation.x = -sip * 0.15;
        break;
      }
      case 'slide_down': {
        hips.position.y = 0.42;
        hips.rotation.x = -0.45;
        torso.rotation.x = -0.18;
        lLeg.rotation.x = -1.25;
        rLeg.rotation.x = -1.25;
        lArm.rotation.set(-1.95, 0, 0.55);
        rArm.rotation.set(-1.95, 0, -0.55);
        break;
      }
      case 'smoke_idle': {
        const puff = Math.max(0, Math.sin(t * 0.7));
        hips.position.y = 0.88;
        torso.rotation.y = Math.sin(t * 0.4) * 0.06;
        rArm.rotation.set(-0.38 - puff * 0.65, 0, -0.18);
        rFore.rotation.x = -0.6 - puff * 0.72;
        head.rotation.y = 0.16 * Math.sin(t * 0.5);
        break;
      }
      case 'dance': {
        const beat = t * 6.5;
        hips.position.y = 0.88 + Math.abs(Math.sin(beat)) * 0.09;
        torso.rotation.z = Math.sin(beat * 0.5) * 0.16;
        torso.rotation.y = Math.cos(beat * 0.5) * 0.24;
        lArm.rotation.set(-1.6 + Math.sin(beat) * 0.45, 0, 0.5);
        rArm.rotation.set(-1.6 - Math.sin(beat) * 0.45, 0, -0.5);
        lLeg.rotation.x = Math.sin(beat) * 0.28;
        rLeg.rotation.x = -Math.sin(beat) * 0.28;
        break;
      }
      default: {
        // idle breathing & relaxed gaze
        hips.position.y = 0.88 + Math.sin(t * 1.8) * 0.008;
        head.rotation.y = Math.sin(t * 0.6) * 0.16;
        break;
      }
    }

    // ---------- face to face ----------
    const scale = agent.appearance.heightScale;
    const headY = smoothPos.current.y + (hips.position.y + 0.71) * scale;
    const flat = Math.hypot(camera.position.x - smoothPos.current.x, camera.position.z - smoothPos.current.z);
    const meetEyes = neckPitch(headY, flat, camera.position.y);
    const busyHands = anim === 'slide_down' || anim === 'play_pool' || anim === 'play_ping_pong';

    if (talking) {
      const mine = talkLive.agentId === agent.id;
      const call = mine ? talkLive.callState : 'idle';
      const v = mine && call === 'speaking' ? talkLive.readViseme?.() : undefined;
      const level = v ? Math.min(1, v.level * 1.6) : 0;
      const since = now - (talkSince.current ?? now);
      const hello = waveAmount(since - 0.35);

      torso.rotation.set(0.02, 0, 0);
      head.rotation.set(meetEyes, 0, 0);
      lArm.rotation.set(-0.18, 0, 0.1);
      rArm.rotation.set(-0.18, 0, -0.1);
      lFore.rotation.set(-0.5, 0, 0);
      rFore.rotation.set(-0.5, 0, 0);
      hips.position.y = 0.88 + Math.sin(t * 1.8) * 0.006;

      if (call === 'speaking') {
        // Talking with their hands, more as the voice gets louder; small nods on the stresses.
        const g = 0.35 + level * 0.65;
        torso.rotation.y = Math.sin(t * 1.3) * 0.06;
        head.rotation.x = meetEyes + Math.sin(t * 5.2) * 0.05 * g;
        head.rotation.z = Math.sin(t * 1.1) * 0.05;
        lArm.rotation.set(-0.45 - Math.sin(t * 2.9) * 0.22 * g, 0.15, 0.22 + Math.sin(t * 2.1) * 0.08 * g);
        rArm.rotation.set(-0.5 - Math.cos(t * 2.4) * 0.26 * g, -0.15, -0.24 - Math.cos(t * 1.9) * 0.1 * g);
        lFore.rotation.set(-0.95 - Math.sin(t * 3.6) * 0.25 * g, 0, 0.2);
        rFore.rotation.set(-1.0 - Math.cos(t * 3.1) * 0.28 * g, 0, -0.2);
      } else if (call === 'listening') {
        // Hands loosely together, head tilted, a slow nod: "go on".
        head.rotation.z = 0.12;
        head.rotation.x = meetEyes + Math.max(0, Math.sin(t * 1.7)) * 0.09;
        lArm.rotation.set(-0.32, 0.25, 0.12);
        rArm.rotation.set(-0.32, -0.25, -0.12);
        lFore.rotation.set(-1.15, 0, 0.55);
        rFore.rotation.set(-1.15, 0, -0.55);
      } else if (call === 'thinking') {
        // Hand to the chin, eyes up and to the side.
        head.rotation.set(meetEyes - 0.18, 0.18, -0.06);
        rArm.rotation.set(-0.95, -0.35, -0.05);
        rFore.rotation.set(-2.05, 0, 0.1);
        lArm.rotation.set(-0.3, 0.3, 0.12);
        lFore.rotation.set(-1.3, 0, 0.75);
      } else {
        // Waiting on you: relaxed, attentive, the odd nod.
        head.rotation.x = meetEyes + Math.max(0, Math.sin(t * 0.8) - 0.85) * 0.5;
        torso.rotation.y = Math.sin(t * 0.5) * 0.03;
      }
      if (hello > 0) {
        // Hello: the right arm comes up and waves.
        rArm.rotation.set(THREE.MathUtils.lerp(rArm.rotation.x, -2.55, hello), 0, THREE.MathUtils.lerp(rArm.rotation.z, -0.42, hello));
        rFore.rotation.set(THREE.MathUtils.lerp(rFore.rotation.x, -0.35, hello), 0, Math.sin(t * 10) * 0.45 * hello);
        head.rotation.z = 0.08 * hello;
      }
      if (mouthRef.current) {
        const open = v ? Math.min(1, v.jawOpen * 1.8 + v.level * 0.6) : 0;
        mouthRef.current.scale.y = THREE.MathUtils.lerp(mouthRef.current.scale.y, 0.25 + open * 1.5, Math.min(1, dt * 18));
      }
    } else {
      if (attentive) {
        // Pointed at: look round at you (keeping whatever they were doing) and wave once.
        const turn = neckTurn(smoothYaw.current, smoothPos.current.x, smoothPos.current.z, camera.position.x, camera.position.z);
        head.rotation.y = turn.head;
        head.rotation.x = meetEyes * 0.8;
        torso.rotation.y += turn.chest * 0.6;
        const hi = busyHands ? 0 : waveAmount(now - (noticeSince.current ?? now) - 0.15, 1.6);
        if (hi > 0) {
          // The arm on the side you're on (the rig's +X arm is rightArmRef; outward is -Z for it, +Z for the other).
          const side = turn.head >= 0 ? 1 : -1;
          const arm = side > 0 ? rArm : lArm;
          const fore = side > 0 ? rFore : lFore;
          arm.rotation.set(THREE.MathUtils.lerp(arm.rotation.x, -2.5, hi), 0, THREE.MathUtils.lerp(arm.rotation.z, -0.42 * side, hi));
          fore.rotation.set(THREE.MathUtils.lerp(fore.rotation.x, -0.35, hi), 0, Math.sin(t * 10) * 0.45 * hi);
        }
      }
      if (mouthRef.current && mouthRef.current.scale.y !== 0.25) {
        mouthRef.current.scale.y = THREE.MathUtils.lerp(mouthRef.current.scale.y, 0.25, Math.min(1, dt * 12));
      }
    }
  });

  const shoulderW = agent.appearance.gender === 'feminine' ? 0.19 : 0.22;

  return (
    <group
      ref={rootRef}
      scale={agent.appearance.heightScale}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(agent);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
    >
      {/* Subtle contact shadow & selection ring under feet */}
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.34, 20]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      {(selected || hovered) && (
        <mesh position={[0, 0.025, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.36, 0.46, 28]} />
          <meshBasicMaterial color={selected ? '#38bdf8' : '#fef08a'} toneMapped={false} />
        </mesh>
      )}

      {/* Pelvis / Hips root */}
      <group ref={hipsRef} position={[0, 0.88, 0]}>
        <mesh material={mats.bottom} castShadow>
          <boxGeometry args={[0.28, 0.14, 0.18]} />
        </mesh>

        {/* Left & Right Legs */}
        {[-0.085, 0.085].map((lx, idx) => (
          <group key={idx} ref={idx === 0 ? leftLegRef : rightLegRef} position={[lx, -0.05, 0]}>
            <mesh position={[0, -0.22, 0]} material={mats.bottom} castShadow>
              <capsuleGeometry args={[0.065, 0.34, 8, 12]} />
            </mesh>
            <mesh position={[0, -0.58, 0]} material={mats.bottom} castShadow>
              <capsuleGeometry args={[0.054, 0.32, 8, 12]} />
            </mesh>
            <mesh position={[0, -0.8, 0.04]} material={mats.shoe} castShadow>
              <boxGeometry args={[0.1, 0.07, 0.2]} />
            </mesh>
          </group>
        ))}

        {/* Upper Torso + Shoulders + Head */}
        <group ref={torsoRef} position={[0, 0.08, 0]}>
          <mesh position={[0, 0.24, 0]} material={mats.top} castShadow>
            <capsuleGeometry args={[shoulderW * 0.72, 0.28, 10, 14]} />
          </mesh>
          {mats.jacket && (
            <mesh position={[0, 0.23, -0.015]} material={mats.jacket} castShadow>
              <boxGeometry args={[shoulderW * 1.62, 0.42, 0.17]} />
            </mesh>
          )}

          {/* Neck & Head */}
          <group ref={headRef} position={[0, 0.54, 0]}>
            <mesh position={[0, -0.04, 0]} material={mats.skin}>
              <cylinderGeometry args={[0.048, 0.054, 0.1, 10]} />
            </mesh>
            <mesh position={[0, 0.09, 0]} material={mats.skin} castShadow>
              <sphereGeometry args={[0.122, 18, 16]} />
            </mesh>
            {/* Mouth: opens with the voice in a conversation */}
            <mesh ref={mouthRef} position={[0, 0.042, 0.113]} scale={[1.5, 0.25, 0.45]}>
              <sphereGeometry args={[0.02, 10, 8]} />
              <meshStandardMaterial color="#4a2222" roughness={0.6} />
            </mesh>
            {/* Subtle eyes */}
            <mesh ref={leftLidRef} position={[-0.042, 0.1, 0.108]} material={mats.eye}>
              <sphereGeometry args={[0.013, 8, 8]} />
            </mesh>
            <mesh ref={rightLidRef} position={[0.042, 0.1, 0.108]} material={mats.eye}>
              <sphereGeometry args={[0.013, 8, 8]} />
            </mesh>
            {/* Optional modern glasses */}
            {agent.appearance.glasses && (
              <group position={[0, 0.1, 0.116]}>
                <mesh position={[-0.042, 0, 0]} material={mats.glasses}>
                  <torusGeometry args={[0.025, 0.004, 6, 14]} />
                </mesh>
                <mesh position={[0.042, 0, 0]} material={mats.glasses}>
                  <torusGeometry args={[0.025, 0.004, 6, 14]} />
                </mesh>
                <mesh material={mats.glasses}>
                  <boxGeometry args={[0.032, 0.005, 0.005]} />
                </mesh>
              </group>
            )}
            <group position={[0, 0.09, 0]}>
              <HairMesh appearance={agent.appearance} />
            </group>
          </group>

          {/* Left Arm */}
          <group ref={leftArmRef} position={[-shoulderW, 0.4, 0]}>
            <mesh position={[0, -0.14, 0]} material={mats.jacket ?? mats.top} castShadow>
              <capsuleGeometry args={[0.046, 0.2, 6, 10]} />
            </mesh>
            <group ref={leftForeRef} position={[0, -0.28, 0]}>
              <mesh position={[0, -0.13, 0]} material={mats.skin} castShadow>
                <capsuleGeometry args={[0.038, 0.18, 6, 10]} />
              </mesh>
              <mesh position={[0, -0.25, 0]} material={mats.skin}>
                <sphereGeometry args={[0.042, 8, 8]} />
              </mesh>
            </group>
          </group>

          {/* Right Arm + Activity Props (pool cue, ping-pong paddle, coffee cup, smoke ember) */}
          <group ref={rightArmRef} position={[shoulderW, 0.4, 0]}>
            <mesh position={[0, -0.14, 0]} material={mats.jacket ?? mats.top} castShadow>
              <capsuleGeometry args={[0.046, 0.2, 6, 10]} />
            </mesh>
            <group ref={rightForeRef} position={[0, -0.28, 0]}>
              <mesh position={[0, -0.13, 0]} material={mats.skin} castShadow>
                <capsuleGeometry args={[0.038, 0.18, 6, 10]} />
              </mesh>
              <mesh position={[0, -0.25, 0]} material={mats.skin}>
                <sphereGeometry args={[0.042, 8, 8]} />
              </mesh>
              {agent.anim === 'drink_coffee' && (
                <mesh position={[0, -0.27, 0.06]} castShadow>
                  <cylinderGeometry args={[0.04, 0.032, 0.11, 10]} />
                  <meshStandardMaterial color="#f8fafc" roughness={0.35} />
                </mesh>
              )}
              {agent.anim === 'play_pool' && (
                <mesh position={[0, -0.25, 0.45]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                  <cylinderGeometry args={[0.012, 0.022, 1.35, 8]} />
                  <meshStandardMaterial color="#a16207" roughness={0.4} />
                </mesh>
              )}
              {agent.anim === 'play_ping_pong' && (
                <group position={[0, -0.28, 0.12]} rotation={[0.4, 0, 0]}>
                  <mesh>
                    <cylinderGeometry args={[0.085, 0.085, 0.016, 14]} />
                    <meshStandardMaterial color="#dc2626" roughness={0.5} />
                  </mesh>
                </group>
              )}
              {agent.anim === 'smoke_idle' && (
                <group position={[0, -0.26, 0.07]}>
                  <mesh rotation={[Math.PI / 2, 0, 0]}>
                    <cylinderGeometry args={[0.005, 0.005, 0.08, 6]} />
                    <meshStandardMaterial color="#f8fafc" />
                  </mesh>
                  <mesh position={[0, 0, 0.045]}>
                    <sphereGeometry args={[0.009, 6, 6]} />
                    <meshBasicMaterial color={new THREE.Color(2.4, 0.85, 0.25)} toneMapped={false} />
                  </mesh>
                </group>
              )}
            </group>
          </group>
        </group>
      </group>

      {/* Floating [status] RepoName Pill & Ambient Nano Speech Bubble (crisp constant screen-space scale) */}
      {/* Kept mounted and hidden rather than unmounted: walk mode flips these per floor, and drei's Html can trip over
          a quick unmount ("removeChild ... not a child of this node"). */}
      <Html position={[0, 1.96, 0]} center zIndexRange={[10, 0]}>
        <div style={{ display: showPills ? 'flex' : 'none', flexDirection: 'column', alignItems: 'center', gap: 5, pointerEvents: 'none' }}>
          {agent.bubble && agent.bubble.expiresAt > Date.now() && <div className="sh-bubble">{agent.bubble.text}</div>}
          <button
            type="button"
            className={`sh-tag ${selected ? 'is-selected' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(agent);
            }}
            aria-label={`Talk to ${agent.displayName} about ${agent.repo.name}`}
          >
            <i className={`sh-dot is-${agent.state}`} aria-hidden="true" />
            <span>{agent.repo.name}</span>
          </button>
        </div>
      </Html>
    </group>
  );
}

/**
 * Large, high-detail live 3D portrait avatar rendered inside `AgentVoiceModal.tsx`.
 * Drives real-time lip-sync / jaw / mouth visemes from the open-source TTS AnalyserNode,
 * plus natural blinking and expressive speaking / listening / thinking head poses.
 */
export function AvatarPortraitRig({
  appearance,
  callState,
  readViseme,
}: {
  appearance: AvatarAppearance;
  callState: 'idle' | 'listening' | 'thinking' | 'speaking';
  readViseme: () => VisemeFrame;
}) {
  const headRef = useRef<THREE.Group | null>(null);
  const mouthRef = useRef<THREE.Mesh | null>(null);
  const jawRef = useRef<THREE.Mesh | null>(null);
  const leftEyeRef = useRef<THREE.Mesh | null>(null);
  const rightEyeRef = useRef<THREE.Mesh | null>(null);
  const leftBrowRef = useRef<THREE.Mesh | null>(null);
  const rightBrowRef = useRef<THREE.Mesh | null>(null);

  const mats = useMemo(() => {
    return {
      skin: new THREE.MeshPhysicalMaterial({ color: appearance.skinTone, roughness: 0.44, clearcoat: 0.08 }),
      top: new THREE.MeshStandardMaterial({ color: appearance.outfitTop, roughness: 0.72 }),
      jacket: appearance.jacketColor
        ? new THREE.MeshStandardMaterial({ color: appearance.jacketColor, roughness: 0.62 })
        : null,
      lip: new THREE.MeshStandardMaterial({ color: '#9f4f4b', roughness: 0.4 }),
      mouthInner: new THREE.MeshStandardMaterial({ color: '#2b0f12', roughness: 0.9 }),
      eyeWhite: new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.15 }),
      pupil: new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.08 }),
      brow: new THREE.MeshStandardMaterial({ color: appearance.hairColor, roughness: 0.75 }),
      glasses: new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.2, metalness: 0.85 }),
    };
  }, [appearance]);

  const smoothJaw = useRef(0);
  const smoothWide = useRef(0);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.elapsedTime;
    const vis = readViseme();

    // Smooth real-time lip-sync from TTS WebAudio AnalyserNode
    const targetJaw = callState === 'speaking' ? Math.max(0.08, vis.jawOpen) : 0;
    const targetWide = callState === 'speaking' ? vis.lipWide : 0;
    smoothJaw.current = THREE.MathUtils.lerp(smoothJaw.current, targetJaw, Math.min(1, dt * 24));
    smoothWide.current = THREE.MathUtils.lerp(smoothWide.current, targetWide, Math.min(1, dt * 20));

    if (mouthRef.current) {
      mouthRef.current.scale.set(
        1 + smoothWide.current * 0.25 - vis.lipRound * 0.2,
        0.18 + smoothJaw.current * 0.82,
        1,
      );
      mouthRef.current.position.y = -0.056 - smoothJaw.current * 0.008;
    }
    if (jawRef.current) {
      jawRef.current.position.y = -0.072 - smoothJaw.current * 0.015;
    }

    // Natural eye blink
    const blink = (t * 0.27) % 1 > 0.96 ? 0.1 : 1;
    if (leftEyeRef.current) leftEyeRef.current.scale.y = blink;
    if (rightEyeRef.current) rightEyeRef.current.scale.y = blink;

    // Expressive eyebrows & head posture per callState
    if (headRef.current && leftBrowRef.current && rightBrowRef.current) {
      if (callState === 'speaking') {
        headRef.current.rotation.y = Math.sin(t * 1.9) * 0.11;
        headRef.current.rotation.x = Math.sin(t * 2.8) * 0.05 - smoothJaw.current * 0.05;
        headRef.current.rotation.z = Math.cos(t * 1.4) * 0.04;
        leftBrowRef.current.position.y = 0.068 + smoothJaw.current * 0.016;
        rightBrowRef.current.position.y = 0.068 + smoothJaw.current * 0.016;
      } else if (callState === 'listening') {
        headRef.current.rotation.y = Math.sin(t * 0.9) * 0.06;
        headRef.current.rotation.x = 0.04 + Math.sin(t * 1.6) * 0.03;
        headRef.current.rotation.z = 0.07; // attentive head tilt
        leftBrowRef.current.position.y = 0.076;
        rightBrowRef.current.position.y = 0.076;
      } else if (callState === 'thinking') {
        headRef.current.rotation.y = 0.16 + Math.sin(t * 0.7) * 0.05;
        headRef.current.rotation.x = -0.08;
        headRef.current.rotation.z = -0.05;
        leftBrowRef.current.position.y = 0.064;
        rightBrowRef.current.position.y = 0.074;
      } else {
        headRef.current.rotation.y = Math.sin(t * 0.6) * 0.06;
        headRef.current.rotation.x = Math.sin(t * 1.1) * 0.02;
        headRef.current.rotation.z = 0;
        leftBrowRef.current.position.y = 0.068;
        rightBrowRef.current.position.y = 0.068;
      }
    }
  });

  return (
    <group position={[0, -0.32, 0]} scale={2.55}>
      {/* Tailored shoulders & chest */}
      <mesh position={[0, -0.14, 0]} material={mats.top} castShadow>
        <capsuleGeometry args={[0.17, 0.24, 12, 18]} />
      </mesh>
      {mats.jacket && (
        <mesh position={[0, -0.15, -0.015]} material={mats.jacket} castShadow>
          <boxGeometry args={[0.42, 0.34, 0.19]} />
        </mesh>
      )}
      {/* Neck */}
      <mesh position={[0, 0.06, 0]} material={mats.skin}>
        <cylinderGeometry args={[0.054, 0.062, 0.13, 16]} />
      </mesh>

      {/* High-detail articulated portrait head */}
      <group ref={headRef} position={[0, 0.22, 0]}>
        <mesh material={mats.skin} castShadow>
          <sphereGeometry args={[0.135, 32, 28]} />
        </mesh>
        {/* Articulated chin / lower jaw */}
        <mesh ref={jawRef} position={[0, -0.07, 0.04]} material={mats.skin}>
          <sphereGeometry args={[0.078, 20, 18]} />
        </mesh>
        {/* Sculpted nose bridge */}
        <mesh position={[0, -0.005, 0.128]} rotation={[0.25, 0, 0]} material={mats.skin}>
          <coneGeometry args={[0.018, 0.048, 12]} />
        </mesh>
        {/* Ears */}
        <mesh position={[-0.132, 0.0, -0.01]} material={mats.skin}>
          <sphereGeometry args={[0.025, 10, 10]} />
        </mesh>
        <mesh position={[0.132, 0.0, -0.01]} material={mats.skin}>
          <sphereGeometry args={[0.025, 10, 10]} />
        </mesh>
        {/* Eyes with sclera + iris/pupil */}
        <group ref={leftEyeRef} position={[-0.048, 0.026, 0.114]}>
          <mesh material={mats.eyeWhite}>
            <sphereGeometry args={[0.019, 14, 12]} />
          </mesh>
          <mesh position={[0, 0, 0.013]} material={mats.pupil}>
            <sphereGeometry args={[0.011, 12, 10]} />
          </mesh>
        </group>
        <group ref={rightEyeRef} position={[0.048, 0.026, 0.114]}>
          <mesh material={mats.eyeWhite}>
            <sphereGeometry args={[0.019, 14, 12]} />
          </mesh>
          <mesh position={[0, 0, 0.013]} material={mats.pupil}>
            <sphereGeometry args={[0.011, 12, 10]} />
          </mesh>
        </group>
        {/* Eyebrows */}
        <mesh ref={leftBrowRef} position={[-0.048, 0.068, 0.12]} rotation={[0, 0, 0.08]} material={mats.brow}>
          <boxGeometry args={[0.044, 0.009, 0.012]} />
        </mesh>
        <mesh ref={rightBrowRef} position={[0.048, 0.068, 0.12]} rotation={[0, 0, -0.08]} material={mats.brow}>
          <boxGeometry args={[0.044, 0.009, 0.012]} />
        </mesh>
        {/* Audio-reactive rounded viseme mouth & sculpted lips */}
        <mesh ref={mouthRef} position={[0, -0.056, 0.123]} material={mats.mouthInner}>
          <sphereGeometry args={[0.026, 16, 12]} />
        </mesh>
        <mesh position={[0, -0.048, 0.128]} rotation={[0, 0, Math.PI / 2]} material={mats.lip}>
          <capsuleGeometry args={[0.0055, 0.036, 6, 10]} />
        </mesh>
        <mesh position={[0, -0.064, 0.126]} rotation={[0, 0, Math.PI / 2]} material={mats.lip}>
          <capsuleGeometry args={[0.005, 0.03, 6, 10]} />
        </mesh>
        {/* Glasses */}
        {appearance.glasses && (
          <group position={[0, 0.026, 0.132]}>
            <mesh position={[-0.048, 0, 0]} material={mats.glasses}>
              <torusGeometry args={[0.03, 0.0045, 8, 20]} />
            </mesh>
            <mesh position={[0.048, 0, 0]} material={mats.glasses}>
              <torusGeometry args={[0.03, 0.0045, 8, 20]} />
            </mesh>
            <mesh material={mats.glasses}>
              <boxGeometry args={[0.036, 0.005, 0.005]} />
            </mesh>
          </group>
        )}
        <group scale={1.08}>
          <HairMesh appearance={appearance} />
        </group>
      </group>
    </group>
  );
}
