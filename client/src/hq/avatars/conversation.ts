// Face-to-face conversations in the 3D tower: the voice chat publishes how the call is going (`talkLive`, read every
// frame, so nothing re-renders), and the pure sums that turn a person toward whoever they're talking to.

import type { VisemeFrame } from '../../voice/speakers';

export type CallState = 'idle' | 'listening' | 'thinking' | 'speaking';

export const talkLive = {
  /** The agent whose chat is open, or null. */
  agentId: null as string | null,
  callState: 'idle' as CallState,
  /** The speaking voice's mouth shapes (jaw opening drives the 3D mouth). */
  readViseme: null as null | (() => VisemeFrame),
};

export function wrapAngle(a: number): number {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** The yaw that turns someone at (x, z) to face (tx, tz). A person faces +Z at yaw 0. */
export function yawToward(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(tx - x, tz - z);
}

/** How far to turn the head (and a little of the chest) toward a point, given which way the body faces: a neck
 * only goes so far. */
export function neckTurn(
  bodyYaw: number,
  x: number,
  z: number,
  tx: number,
  tz: number,
  limit = 1.15,
): { head: number; chest: number } {
  const want = wrapAngle(yawToward(x, z, tx, tz) - bodyYaw);
  const total = Math.max(-limit * 1.35, Math.min(limit * 1.35, want));
  const head = Math.max(-limit, Math.min(limit, total * 0.75));
  return { head, chest: total - head };
}

/** Nodding the head up or down to meet someone's eyes (positive tips the face down, as three.js rotates X). */
export function neckPitch(headY: number, horizontalDist: number, targetY: number): number {
  const up = Math.atan2(targetY - headY, Math.max(0.3, horizontalDist));
  return Math.max(-0.45, Math.min(0.5, -up));
}

/** A wave: 0..1 over its length (the arm comes up, waves three times, comes down), 0 outside it. */
export function waveAmount(sinceStart: number, length = 1.8): number {
  if (sinceStart < 0 || sinceStart > length) return 0;
  const u = sinceStart / length;
  return Math.min(1, u * 6, (1 - u) * 6);
}
