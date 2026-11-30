// Walk mode: a first-person visitor in the tower. Mouse look with pointer lock (falling back to drag-to-look and the
// arrow keys where the mouse can't be captured), WASD with sprint and jump, a gamepad, collisions with everything
// on the floor, the stairs, the elevator and the slide between floors, and a camera that moves like a person: head
// bob, a dip on landing, a slight lean into strafes, a wider view when running. Talk to whoever you look at with E
// or a click.

import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuildingFloor, RepoAgent } from '../../../../shared/hqTypes';
import {
  ELEVATOR_HALF,
  ELEVATOR_POS,
  FLOOR_H,
  SLIDE_CENTER,
  SLIDE_HOLE_R,
  SLIDE_START_FLOOR,
  sampleSpiralSlide,
} from '../../../../shared/buildingLayout';
import { useHqStore } from '../hqStore';
import {
  type Aabb,
  BODY,
  type Body,
  MOVE,
  type Post,
  type WalkWorld,
  accelerate,
  levelAt,
  pickLookTarget,
  railBoxes,
  rideSeconds,
  smoothstep,
  stepBody,
} from './walkPhysics';
import { talkLive } from '../avatars/conversation';
import { type WalkPrompt, useWalkHud, walkLive } from './walkState';

const WALK_FOV = 72;
const ORBIT_FOV = 44;
const MOUSE_SENS = 0.0021;
const DRAG_SENS = 0.0042;
const TURN_RATE = 2.3;
const LANDING_Z = ELEVATOR_POS.z + ELEVATOR_HALF + 0.75;

// ---------- colliders from the scene ----------

/** World boxes of every mesh under root that isn't tagged `userData.noCollide`, bucketed by the levels they span. */
function collectBoxes(root: THREE.Object3D, levels: number): Aabb[][] {
  root.updateWorldMatrix(true, true);
  const buckets: Aabb[][] = Array.from({ length: levels }, () => []);
  const box = new THREE.Box3();
  const visit = (o: THREE.Object3D) => {
    if (o.userData.noCollide || !o.visible) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && mesh.geometry) {
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox) {
        box.copy(g.boundingBox).applyMatrix4(mesh.matrixWorld);
        const sx = box.max.x - box.min.x;
        const sy = box.max.y - box.min.y;
        const sz = box.max.z - box.min.z;
        // Flat decals and contact shadows never block anyone; nothing in a room is 30 m long.
        if (sy > 0.03 && sx < 30 && sz < 30) {
          const b: Aabb = {
            minX: box.min.x,
            minY: box.min.y,
            minZ: box.min.z,
            maxX: box.max.x,
            maxY: box.max.y,
            maxZ: box.max.z,
          };
          const lo = Math.max(0, Math.floor((b.minY + 0.3) / FLOOR_H));
          const hi = Math.min(levels - 1, Math.floor((b.maxY - 0.01) / FLOOR_H));
          for (let l = lo; l <= hi; l++) buckets[l].push(b);
        }
      }
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  return buckets;
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

const typing = () => {
  const el = document.activeElement;
  return !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || (el as HTMLElement).isContentEditable);
};

type Ride =
  | { kind: 'elevator'; t: number; fromX: number; fromZ: number; fromY: number; toY: number; travel: number }
  | { kind: 'slide'; t: number; fromX: number; fromY: number; fromZ: number };

const ELEVATOR_IN = 0.45;
const ELEVATOR_OUT = 0.5;
const SLIDE_SECS = 3.6;
const SLIDE_ENTER = 0.4;

export function WalkController({
  active,
  floors,
  agents,
  collisionRoot,
}: {
  active: boolean;
  floors: BuildingFloor[];
  agents: RepoAgent[];
  collisionRoot: RefObject<THREE.Group | null>;
}) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const setEvents = useThree((s) => s.setEvents);
  const selectAgent = useHqStore((s) => s.selectAgent);
  const selectedAgentId = useHqStore((s) => s.selectedAgentId);
  const selectedFloorIndex = useHqStore((s) => s.selectedFloorIndex);
  const levels = floors.length;

  const body = useRef<Body>({ x: 0, y: 0, z: 7.4, vy: 0, grounded: true });
  const vel = useRef({ x: 0, z: 0 });
  const look = useRef({ yaw: 0, pitch: -0.04, dx: 0, dy: 0 });
  const feel = useRef({ eyeY: BODY.eye as number, bob: 0, bobAmp: 0, dip: 0, dipV: 0, roll: 0, fov: ORBIT_FOV });
  const keys = useRef(new Set<string>());
  const ride = useRef<Ride | null>(null);
  const boxes = useRef<Aabb[][]>([]);
  const spawned = useRef(false);
  const prompt = useRef<WalkPrompt>(null);
  const pad = useRef({ jumpHeld: false, useHeld: false });
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
  const tmp = useMemo(() => ({ dir: new THREE.Vector3(), euler: new THREE.Euler(0, 0, 0, 'YXZ') }), []);

  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const blocked = useRef(false);
  blocked.current = !!selectedAgentId;

  // Colliders: rebuilt when walking starts and whenever the building changes shape.
  useEffect(() => {
    if (!active) return;
    const id = window.requestAnimationFrame(() => {
      if (!collisionRoot.current) return;
      const buckets = collectBoxes(collisionRoot.current, levels);
      for (const b of railBoxes(levels)) {
        const lo = Math.max(0, Math.floor((b.minY + 0.3) / FLOOR_H));
        const hi = Math.min(levels - 1, Math.floor((b.maxY - 0.01) / FLOOR_H));
        for (let l = lo; l <= hi; l++) buckets[l].push(b);
      }
      boxes.current = buckets;
    });
    return () => window.cancelAnimationFrame(id);
  }, [active, levels, collisionRoot, floors]);

  // ---------- entering and leaving ----------
  useEffect(() => {
    if (!active) return;
    walkLive.active = true;
    if (!spawned.current) {
      spawned.current = true;
      const lvl = selectedFloorIndex ?? 0;
      if (lvl === 0) {
        // Out on the plaza, facing the open front of the tower.
        body.current = { x: 0.6, y: 0, z: 7.6, vy: 0, grounded: true };
        look.current.yaw = 0;
      } else {
        body.current = { x: ELEVATOR_POS.x, y: lvl * FLOOR_H, z: LANDING_Z, vy: 0, grounded: true };
        look.current.yaw = -Math.PI / 2;
      }
      look.current.pitch = -0.04;
      feel.current.eyeY = body.current.y + BODY.eye;
    }
    feel.current.fov = camera.fov;
    camera.near = 0.05;
    camera.updateProjectionMatrix();
    return () => {
      walkLive.active = false;
      walkLive.cabY = null;
      walkLive.lock = null;
      walkLive.ride = null;
      ride.current = null;
      if (document.pointerLockElement) document.exitPointerLock();
      setEvents({ enabled: true });
      camera.fov = ORBIT_FOV;
      camera.near = 0.2;
      camera.rotation.z = 0;
      camera.updateProjectionMatrix();
      useWalkHud.getState().set({ locked: false, prompt: null, elevatorOpen: false, riding: null });
      keys.current.clear();
    };
  }, [active, camera, setEvents]);

  // A chat opened (by a click on someone, the list, or E): give the mouse back to the page.
  useEffect(() => {
    if (active && selectedAgentId && document.pointerLockElement) document.exitPointerLock();
  }, [active, selectedAgentId]);

  // ---------- actions ----------
  const startElevator = (toLevel: number) => {
    if (ride.current) return;
    const lvl = Math.max(0, Math.min(levels - 1, toLevel));
    const b = body.current;
    ride.current = {
      kind: 'elevator',
      t: 0,
      fromX: b.x,
      fromZ: b.z,
      fromY: b.y,
      toY: lvl * FLOOR_H,
      travel: rideSeconds(levelAt(b.y, levels), lvl),
    };
    vel.current = { x: 0, z: 0 };
    useWalkHud.getState().set({ elevatorOpen: false, riding: 'elevator', prompt: null });
    prompt.current = null;
  };

  const startSlide = () => {
    if (ride.current) return;
    const b = body.current;
    ride.current = { kind: 'slide', t: 0, fromX: b.x, fromY: b.y, fromZ: b.z };
    vel.current = { x: 0, z: 0 };
    useWalkHud.getState().set({ riding: 'slide', prompt: null });
    prompt.current = null;
  };

  const requestLock = () => {
    const canvas = gl.domElement;
    const toDrag = () => useWalkHud.getState().set({ dragLook: true });
    if (!canvas.requestPointerLock) return toDrag();
    try {
      const r = canvas.requestPointerLock({ unadjustedMovement: true }) as unknown as Promise<void> | undefined;
      r?.catch?.(() => {
        try {
          const r2 = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
          r2?.catch?.(toDrag);
        } catch {
          toDrag();
        }
      });
    } catch {
      toDrag();
    }
  };

  const interact = () => {
    const p = prompt.current;
    if (!p) return;
    if (p.kind === 'talk') {
      if (document.pointerLockElement) document.exitPointerLock();
      selectAgent(p.agentId);
    } else if (p.kind === 'elevator') {
      if (document.pointerLockElement) document.exitPointerLock();
      useWalkHud.getState().set({ elevatorOpen: true });
    } else if (p.kind === 'slide') {
      startSlide();
    }
  };

  // The latest handlers for the listeners below and for the HUD.
  const actions = useRef({ interact, requestLock, startElevator });
  actions.current = { interact, requestLock, startElevator };

  useEffect(() => {
    if (!active) return;
    walkLive.lock = () => actions.current.requestLock();
    walkLive.ride = (level) => actions.current.startElevator(level);
  }, [active]);

  // QA and screenshots: place the walker and read where they are (like the office's __swarm* hooks).
  useEffect(() => {
    if (!active) return;
    const w = window as unknown as Record<string, unknown>;
    w.__stackhouseWalk = {
      teleport(x: number, y: number, z: number, yaw = look.current.yaw, pitch = 0) {
        body.current = { x, y, z, vy: 0, grounded: true };
        vel.current = { x: 0, z: 0 };
        look.current.yaw = yaw;
        look.current.pitch = pitch;
        feel.current.eyeY = y + BODY.eye;
      },
      state: () => ({ ...body.current, yaw: look.current.yaw, pitch: look.current.pitch, prompt: prompt.current }),
      boxes: () => boxes.current.map((b) => b.length),
      /** The conversation state the open chat publishes (hq/avatars/conversation.ts). */
      talk: talkLive,
    };
    return () => {
      delete w.__stackhouseWalk;
    };
  }, [active]);

  // ---------- input ----------
  useEffect(() => {
    if (!active) return;
    const canvas = gl.domElement;
    const hud = useWalkHud.getState;

    const onKeyDown = (e: KeyboardEvent) => {
      if (typing()) return;
      const k = e.code;
      if (hud().elevatorOpen) {
        if (k === 'Escape') hud().set({ elevatorOpen: false });
        const digit = /^(Digit|Numpad)(\d)$/.exec(k);
        if (digit) actions.current.startElevator(Number(digit[2]));
        if (k === 'KeyR') actions.current.startElevator(levels - 1);
        if (k === 'KeyG') actions.current.startElevator(0);
        return;
      }
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) {
        e.preventDefault();
      }
      keys.current.add(k);
      if ((k === 'KeyE' || k === 'KeyF' || k === 'Enter') && !e.repeat) actions.current.interact();
      if (k === 'PageUp' || k === 'BracketRight') actions.current.startElevator(levelAt(body.current.y, levels) + 1);
      if (k === 'PageDown' || k === 'BracketLeft') actions.current.startElevator(levelAt(body.current.y, levels) - 1);
    };
    const onKeyUp = (e: KeyboardEvent) => keys.current.delete(e.code);
    const onBlur = () => keys.current.clear();

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      // Some browsers report a wild jump on the first move after locking.
      if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
      look.current.dx += e.movementX * MOUSE_SENS;
      look.current.dy += e.movementY * MOUSE_SENS;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (document.pointerLockElement === canvas) {
        actions.current.interact();
        return;
      }
      drag.current = { x: e.clientX, y: e.clientY, moved: 0 };
    };
    const onPointerMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      d.moved += Math.abs(dx) + Math.abs(dy);
      if (d.moved > 4) {
        look.current.dx += dx * DRAG_SENS;
        look.current.dy += dy * DRAG_SENS;
      }
    };
    const onPointerUp = () => {
      const d = drag.current;
      drag.current = null;
      // A plain click (not a drag) captures the mouse; a click right on someone is theirs (R3F's onClick opens the
      // chat). Without pointer lock, a click does what E would.
      if (d && d.moved <= 4 && !hud().dragLook && !useHqStore.getState().selectedAgentId) {
        actions.current.requestLock();
      } else if (d && d.moved <= 4 && hud().dragLook) {
        actions.current.interact();
      }
    };

    const onLockChange = () => {
      const locked = document.pointerLockElement === canvas;
      hud().set({ locked, ...(locked ? { dragLook: false, elevatorOpen: false } : {}) });
      // While the mouse is captured R3F's own pointer events would aim at a frozen cursor: the crosshair rules.
      setEvents({ enabled: !locked });
      if (!locked) keys.current.clear();
    };
    const onLockError = () => hud().set({ dragLook: true });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointerlockchange', onLockChange);
    document.addEventListener('pointerlockerror', onLockError);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointerlockchange', onLockChange);
      document.removeEventListener('pointerlockerror', onLockError);
    };
  }, [active, gl, levels, setEvents]);

  // ---------- every frame ----------
  useFrame((_, delta) => {
    if (!active) return;
    const dt = Math.min(delta, 1 / 30);
    const k = keys.current;
    const L = look.current;
    const F = feel.current;
    const hud = useWalkHud.getState();
    const frozen = blocked.current || hud.elevatorOpen;

    // Gamepad: left stick moves, right stick looks, A jumps, X talks / uses.
    let padX = 0;
    let padY = 0;
    let padJump = false;
    let padSprint = false;
    const gp = navigator.getGamepads?.().find((g) => g && g.connected);
    if (gp) {
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
      padX = dz(gp.axes[0] ?? 0);
      padY = -dz(gp.axes[1] ?? 0);
      L.dx += dz(gp.axes[2] ?? 0) * TURN_RATE * 1.2 * dt;
      L.dy += dz(gp.axes[3] ?? 0) * TURN_RATE * 0.8 * dt;
      padJump = !!gp.buttons[0]?.pressed;
      padSprint = !!gp.buttons[10]?.pressed || Math.hypot(padX, padY) > 0.95;
      const use = !!gp.buttons[2]?.pressed;
      if (use && !pad.current.useHeld) actions.current.interact();
      pad.current.useHeld = use;
    }

    // In a chat, turn to face them, keeping them a little left of centre (the chat panel is on the right).
    const talkingTo = blocked.current ? agentsRef.current.find((a) => a.id === useHqStore.getState().selectedAgentId) : null;
    if (talkingTo && !ride.current) {
      const b0 = body.current;
      const dx = talkingTo.location.x - b0.x;
      const dz = talkingTo.location.z - b0.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.4) {
        const headY = talkingTo.location.y + (talkingTo.anim === 'sit_type' ? 1.2 : 1.55);
        const wantYaw = Math.atan2(-dx, -dz) - Math.min(0.22, 0.7 / dist);
        const wantPitch = Math.atan2(headY - (b0.y + BODY.eye), dist);
        const k = 1 - Math.exp(-4 * dt);
        L.yaw = lerpAngle(L.yaw, wantYaw, k);
        L.pitch = THREE.MathUtils.lerp(L.pitch, Math.max(-0.6, Math.min(0.4, wantPitch)), k);
      }
    }

    // Look: mouse / drag deltas plus the arrow keys.
    if (!frozen) {
      L.dx += ((k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0)) * TURN_RATE * dt;
      L.dy += ((k.has('ArrowDown') ? 1 : 0) - (k.has('ArrowUp') ? 1 : 0)) * TURN_RATE * 0.6 * dt;
    }
    L.yaw -= L.dx;
    L.pitch = Math.max(-1.45, Math.min(1.45, L.pitch - L.dy));
    L.dx = 0;
    L.dy = 0;

    const b = body.current;
    const r = ride.current;
    let landed = 0;
    let speed = 0;
    let sprinting = false;

    if (r) {
      r.t += dt;
      if (r.kind === 'elevator') {
        const inT = Math.min(1, r.t / ELEVATOR_IN);
        const upT = Math.min(1, Math.max(0, (r.t - ELEVATOR_IN) / r.travel));
        const outT = Math.max(0, (r.t - ELEVATOR_IN - r.travel) / ELEVATOR_OUT);
        if (outT <= 0) {
          b.x = THREE.MathUtils.lerp(r.fromX, ELEVATOR_POS.x, smoothstep(inT));
          b.z = THREE.MathUtils.lerp(r.fromZ, ELEVATOR_POS.z, smoothstep(inT));
          b.y = THREE.MathUtils.lerp(r.fromY, r.toY, smoothstep(upT));
        } else {
          b.x = ELEVATOR_POS.x;
          b.z = THREE.MathUtils.lerp(ELEVATOR_POS.z, LANDING_Z, smoothstep(outT));
          b.y = r.toY;
        }
        walkLive.cabY = b.y;
        if (outT >= 1) {
          ride.current = null;
          walkLive.cabY = null;
          Object.assign(b, { vy: 0, grounded: true });
          useWalkHud.getState().set({ riding: null });
        }
      } else {
        // The slide: a short walk to its mouth, then down the helix facing where it goes.
        if (r.t < SLIDE_ENTER) {
          const s0 = sampleSpiralSlide(0);
          const u = smoothstep(r.t / SLIDE_ENTER);
          b.x = THREE.MathUtils.lerp(r.fromX, s0.x, u);
          b.z = THREE.MathUtils.lerp(r.fromZ, s0.z, u);
          b.y = THREE.MathUtils.lerp(r.fromY, s0.y - 0.3, u);
        } else {
          const u = Math.min(1, (r.t - SLIDE_ENTER) / SLIDE_SECS);
          // Gathers speed as it goes.
          const s = sampleSpiralSlide(u * u * 0.4 + u * 0.6);
          b.x = s.x;
          b.z = s.z;
          b.y = s.y - 0.3;
          const ahead = s.yaw + Math.PI;
          L.yaw = lerpAngle(L.yaw, ahead, 1 - Math.exp(-7 * dt));
          L.pitch = THREE.MathUtils.lerp(L.pitch, -0.28, 1 - Math.exp(-4 * dt));
          speed = 7;
          sprinting = true;
          if (u >= 1) {
            // Off the end, onto the Commons beside the landing pad.
            const end = sampleSpiralSlide(1);
            const ox = end.x - SLIDE_CENTER.x;
            const oz = end.z - SLIDE_CENTER.z;
            const d = Math.hypot(ox, oz) || 1;
            b.x = SLIDE_CENTER.x + (ox / d) * (SLIDE_HOLE_R + 0.5);
            b.z = SLIDE_CENTER.z + (oz / d) * (SLIDE_HOLE_R + 0.5);
            b.y = 0;
            b.vy = 0;
            b.grounded = true;
            vel.current = { x: (ox / d) * 3, z: (oz / d) * 3 };
            landed = 4;
            ride.current = null;
            useWalkHud.getState().set({ riding: null });
          }
        }
      }
    } else {
      // Walking.
      let ix = 0;
      let iz = 0;
      if (!frozen) {
        ix = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + padX;
        iz = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) + padY;
      }
      const len = Math.hypot(ix, iz);
      if (len > 1) {
        ix /= len;
        iz /= len;
      }
      sprinting = !frozen && (k.has('ShiftLeft') || k.has('ShiftRight') || padSprint) && iz > 0.2;
      const sin = Math.sin(L.yaw);
      const cos = Math.cos(L.yaw);
      // Forward is -Z rotated by yaw; right is +X rotated by yaw.
      const wishX = -sin * iz + cos * ix;
      const wishZ = -cos * iz - sin * ix;
      const v = accelerate(vel.current.x, vel.current.z, wishX, wishZ, sprinting ? MOVE.sprint : MOVE.walk, b.grounded, dt);

      const lvl = levelAt(b.y, levels);
      const near: Aabb[] = [];
      for (let l = Math.max(0, lvl - 1); l <= Math.min(levels - 1, lvl + 1); l++) {
        const bucket = boxes.current[l];
        if (bucket) for (const bx of bucket) near.push(bx);
      }
      // The shaft and the slide's guard are solid while you're not riding them.
      near.push({
        minX: ELEVATOR_POS.x - ELEVATOR_HALF,
        maxX: ELEVATOR_POS.x + ELEVATOR_HALF,
        minZ: ELEVATOR_POS.z - ELEVATOR_HALF,
        maxZ: ELEVATOR_POS.z + ELEVATOR_HALF,
        minY: -1,
        maxY: levels * FLOOR_H + 4,
      });
      const posts: Post[] = [
        { x: SLIDE_CENTER.x, z: SLIDE_CENTER.z, r: SLIDE_HOLE_R, minY: -1, maxY: SLIDE_START_FLOOR * FLOOR_H + 1.1 },
      ];
      for (const a of agentsRef.current) {
        if (Math.abs(a.location.y - b.y) < 2.5) {
          posts.push({ x: a.location.x, z: a.location.z, r: 0.28, minY: a.location.y, maxY: a.location.y + 1.8 });
        }
      }
      const world: WalkWorld = { levels, boxes: near, posts };
      const jump = !frozen && (k.has('Space') || (padJump && !pad.current.jumpHeld));
      pad.current.jumpHeld = padJump;
      const res = stepBody(world, b, v.vx, v.vz, jump, dt);
      body.current = res.body;
      vel.current = { x: res.vx, z: res.vz };
      landed = res.landed;
      speed = Math.hypot(res.vx, res.vz);
      if (res.body.y < -8) {
        // Fell somewhere impossible: back to the plaza.
        body.current = { x: 0.6, y: 0, z: 7.6, vy: 0, grounded: true };
      }
    }

    // ---------- the camera ----------
    const B = body.current;
    const onGround = B.grounded && !r;
    // Eyes follow the feet up steps smoothly, but never lag a fall.
    const eyeTarget = B.y + (r?.kind === 'slide' && r.t > SLIDE_ENTER ? 0.95 : BODY.eye);
    F.eyeY = eyeTarget > F.eyeY && onGround ? THREE.MathUtils.lerp(F.eyeY, eyeTarget, 1 - Math.exp(-16 * dt)) : eyeTarget;
    if (Math.abs(F.eyeY - eyeTarget) > 0.6) F.eyeY = eyeTarget;

    // Head bob grows with speed; a landing dips the head and springs back.
    const bobTarget = onGround ? Math.min(1, speed / MOVE.sprint) : 0;
    F.bobAmp = THREE.MathUtils.lerp(F.bobAmp, bobTarget, 1 - Math.exp(-8 * dt));
    F.bob += dt * (5.2 + speed * 1.15);
    if (landed > 2.2) F.dipV -= Math.min(0.9, landed * 0.12);
    F.dipV += (-F.dip * 140 - F.dipV * 16) * dt;
    F.dip += F.dipV * dt;
    const bobY = Math.abs(Math.sin(F.bob)) * 0.055 * F.bobAmp - 0.028 * F.bobAmp;
    const bobX = Math.cos(F.bob) * 0.03 * F.bobAmp;

    // Lean a touch into strafes; open the view up when running.
    const sin = Math.sin(L.yaw);
    const cos = Math.cos(L.yaw);
    const strafe = vel.current.x * cos - vel.current.z * sin;
    F.roll = THREE.MathUtils.lerp(F.roll, -strafe * 0.0055, 1 - Math.exp(-6 * dt));
    const fovTarget = WALK_FOV + (sprinting ? 7 : 0) + (r?.kind === 'slide' ? 6 : 0);
    F.fov = THREE.MathUtils.lerp(F.fov, fovTarget, 1 - Math.exp(-5 * dt));
    if (Math.abs(camera.fov - F.fov) > 0.01) {
      camera.fov = F.fov;
      camera.updateProjectionMatrix();
    }

    camera.position.set(B.x + cos * bobX, F.eyeY + bobY + F.dip, B.z - sin * bobX);
    tmp.euler.set(L.pitch + F.dip * 0.25, L.yaw, F.roll + bobX * 0.04, 'YXZ');
    camera.quaternion.setFromEuler(tmp.euler);

    walkLive.yaw = L.yaw;
    walkLive.x = B.x;
    walkLive.y = B.y;
    walkLive.z = B.z;

    // ---------- what you could do from here ----------
    const lvl = levelAt(B.y, levels);
    let next: WalkPrompt = null;
    if (!r) {
      camera.getWorldDirection(tmp.dir);
      const people = agentsRef.current.map((a) => ({
        id: a.id,
        x: a.location.x,
        y: a.location.y,
        z: a.location.z,
        chest: a.anim === 'sit_type' ? 0.85 : 1.15,
      }));
      const who = pickLookTarget(camera.position, tmp.dir, people);
      if (who) {
        const a = agentsRef.current.find((x) => x.id === who);
        next = { kind: 'talk', agentId: who, label: a?.repo.name ?? 'agent' };
      } else if (
        Math.abs(B.x - ELEVATOR_POS.x) < ELEVATOR_HALF + 0.9 &&
        Math.abs(B.z - ELEVATOR_POS.z) < ELEVATOR_HALF + 1.6 &&
        B.grounded
      ) {
        next = { kind: 'elevator' };
      } else if (
        lvl === SLIDE_START_FLOOR &&
        Math.abs(B.y - lvl * FLOOR_H) < 0.3 &&
        Math.hypot(B.x - SLIDE_CENTER.x, B.z - SLIDE_CENTER.z) < SLIDE_HOLE_R + 1.1
      ) {
        next = { kind: 'slide' };
      }
    }
    const prev = prompt.current;
    const same =
      prev === next ||
      (prev && next && prev.kind === next.kind && (prev.kind !== 'talk' || (next.kind === 'talk' && prev.agentId === next.agentId)));
    if (!same) {
      prompt.current = next;
      hud.set({ prompt: next });
    }
    if (hud.level !== lvl) hud.set({ level: lvl });
  });

  return null;
}
