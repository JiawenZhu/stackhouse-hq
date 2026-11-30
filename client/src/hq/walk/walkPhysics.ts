// Walk mode's rules, pure: what a visitor stands on (the slabs with their stairwell, slide and elevator openings, the
// stair flights, low furniture), what stops them (furniture boxes, guards, people), one step of movement, and the
// little sums the HUD needs (which agent you're looking at, compass bearings).

import {
  ELEVATOR_HALF,
  ELEVATOR_POS,
  FLOOR_H,
  SLIDE_CENTER,
  SLIDE_HOLE_R,
  SLIDE_START_FLOOR,
  STAIR_HALF_W,
  STAIRS_BOT_POS,
  STAIRS_TOP_POS,
  STAIRWELL_FROM_T,
  TOWER_HALF_D,
  TOWER_HALF_W,
  stairCenterX,
  stairT,
} from '../../../../shared/buildingLayout';

export interface Aabb {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** An upright cylinder: the slide's guard, a person. */
export interface Post {
  x: number;
  z: number;
  r: number;
  minY: number;
  maxY: number;
}

export interface WalkWorld {
  /** Levels including the roof. */
  levels: number;
  boxes: Aabb[];
  posts: Post[];
}

export interface Body {
  x: number;
  /** Feet. */
  y: number;
  z: number;
  vy: number;
  grounded: boolean;
}

export const BODY = { radius: 0.3, height: 1.74, eye: 1.62, step: 0.45 } as const;
export const MOVE = { walk: 3.4, sprint: 6.2, groundAccel: 12, airAccel: 2.5, jump: 4.3, gravity: 13.5 } as const;

/** Where the ground floor lets you wander outside: the plaza up to the curb, not the street. */
export const PLAZA = { minX: -20, maxX: 20, minZ: -5.2, maxZ: 8.7 } as const;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---------- the building's walkable surfaces ----------

export function inStairwell(x: number, z: number): boolean {
  const t = stairT(z);
  if (t < STAIRWELL_FROM_T || t > 1.012) return false;
  return Math.abs(x - stairCenterX(t)) <= STAIR_HALF_W + 0.04;
}

export function inSlideHole(x: number, z: number): boolean {
  return Math.hypot(x - SLIDE_CENTER.x, z - SLIDE_CENTER.z) < SLIDE_HOLE_R;
}

export function inElevatorHole(x: number, z: number): boolean {
  return Math.abs(x - ELEVATOR_POS.x) < ELEVATOR_HALF && Math.abs(z - ELEVATOR_POS.z) < ELEVATOR_HALF;
}

/** Whether level k's slab is solid at x,z. The ground has no openings and runs out over the plaza. */
export function slabSolid(level: number, x: number, z: number): boolean {
  if (level === 0) return x >= PLAZA.minX && x <= PLAZA.maxX && z >= PLAZA.minZ && z <= PLAZA.maxZ;
  if (Math.abs(x) > TOWER_HALF_W || Math.abs(z) > TOWER_HALF_D) return false;
  if (inStairwell(x, z) || inElevatorHole(x, z)) return false;
  if (level <= SLIDE_START_FLOOR && inSlideHole(x, z)) return false;
  return true;
}

/** The height of the flight from level k up to k+1 at x,z, or null off its treads. */
export function flightHeight(k: number, x: number, z: number): number | null {
  const t = stairT(z);
  if (t < -0.08 || t > 1.08) return null;
  if (Math.abs(x - stairCenterX(t)) > STAIR_HALF_W) return null;
  return (k + clamp01(t)) * FLOOR_H;
}

/** The highest surface at x,z no more than a step above the feet: what someone there stands on (-Infinity: nothing). */
export function supportAt(world: WalkWorld, x: number, z: number, feetY: number): number {
  const reach = feetY + BODY.step;
  let best = -Infinity;
  for (let k = 0; k < world.levels; k++) {
    const y = k * FLOOR_H;
    if (y <= reach && y > best && slabSolid(k, x, z)) best = y;
    if (k < world.levels - 1) {
      const f = flightHeight(k, x, z);
      if (f !== null && f <= reach && f > best) best = f;
    }
  }
  for (const b of world.boxes) {
    if (b.maxY <= reach && b.maxY > best && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) best = b.maxY;
  }
  return best;
}

/** Which level someone with their feet at y is on. */
export function levelAt(feetY: number, levels: number): number {
  return Math.max(0, Math.min(levels - 1, Math.round(feetY / FLOOR_H)));
}

// ---------- the stair railings ----------

export interface RailSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Heights of the rail's foot at each end. */
  y0: number;
  y1: number;
}

const zAtT = (t: number) => STAIRS_BOT_POS.z + (STAIRS_TOP_POS.z - STAIRS_BOT_POS.z) * t;
export const RAIL_H = 1.0;

/** Straight runs of balustrade up both sides of the flight from level k (16 a side, following its bow). */
export function flightRails(k: number): RailSegment[] {
  const out: RailSegment[] = [];
  const n = 16;
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      out.push({
        x0: stairCenterX(t0) + side * (STAIR_HALF_W + 0.08),
        x1: stairCenterX(t1) + side * (STAIR_HALF_W + 0.08),
        z0: zAtT(t0),
        z1: zAtT(t1),
        y0: (k + t0) * FLOOR_H,
        y1: (k + t1) * FLOOR_H,
      });
    }
  }
  return out;
}

/** The guard around the stairwell opening on level k (k >= 1), along both sides. */
export function stairwellGuard(k: number): RailSegment[] {
  const out: RailSegment[] = [];
  const n = 8;
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const t0 = STAIRWELL_FROM_T + ((1 - STAIRWELL_FROM_T) * i) / n;
      const t1 = STAIRWELL_FROM_T + ((1 - STAIRWELL_FROM_T) * (i + 1)) / n;
      out.push({
        x0: stairCenterX(t0) + side * (STAIR_HALF_W + 0.1),
        x1: stairCenterX(t1) + side * (STAIR_HALF_W + 0.1),
        z0: zAtT(t0),
        z1: zAtT(t1),
        y0: k * FLOOR_H,
        y1: k * FLOOR_H,
      });
    }
  }
  return out;
}

/** Every railing in a building of `levels` levels as collision boxes. */
export function railBoxes(levels: number): Aabb[] {
  const segs: RailSegment[] = [];
  for (let k = 0; k < levels - 1; k++) segs.push(...flightRails(k));
  for (let k = 1; k < levels; k++) segs.push(...stairwellGuard(k));
  return segs.map((r) => ({
    minX: Math.min(r.x0, r.x1) - 0.03,
    maxX: Math.max(r.x0, r.x1) + 0.03,
    minZ: Math.min(r.z0, r.z1) - 0.03,
    maxZ: Math.max(r.z0, r.z1) + 0.03,
    minY: Math.min(r.y0, r.y1),
    maxY: Math.max(r.y0, r.y1) + RAIL_H,
  }));
}

// ---------- what stops you ----------

/** Push a body standing at feetY out of every box and post it overlaps, then keep it inside the building. */
export function collide(world: WalkWorld, x: number, z: number, feetY: number): { x: number; z: number } {
  const lo = feetY + BODY.step;
  const hi = feetY + BODY.height;
  const r = BODY.radius;
  for (let iter = 0; iter < 3; iter++) {
    let pushed = false;
    for (const b of world.boxes) {
      if (b.maxY <= lo || b.minY >= hi) continue;
      if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) continue;
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      pushed = true;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        x = cx + (dx / d) * r;
        z = cz + (dz / d) * r;
      } else {
        // The centre is inside the box: leave by the nearest side.
        const exits = [x - b.minX + r, b.maxX - x + r, z - b.minZ + r, b.maxZ - z + r];
        const m = Math.min(...exits);
        if (m === exits[0]) x = b.minX - r;
        else if (m === exits[1]) x = b.maxX + r;
        else if (m === exits[2]) z = b.minZ - r;
        else z = b.maxZ + r;
      }
    }
    for (const p of world.posts) {
      if (p.maxY <= lo || p.minY >= hi) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      const min = p.r + r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      pushed = true;
      const d = Math.sqrt(d2) || 1e-5;
      x = p.x + (dx / d) * min;
      z = p.z + (dz / d) * min;
    }
    if (!pushed) break;
  }
  // Above the ground you're inside the tower's walls and railings; on the ground, on the plaza.
  if (feetY > 1.0) {
    const ix = TOWER_HALF_W - r - 0.05;
    const iz = TOWER_HALF_D - r - 0.05;
    x = Math.max(-ix, Math.min(ix, x));
    z = Math.max(-iz, Math.min(iz, z));
  } else {
    x = Math.max(PLAZA.minX, Math.min(PLAZA.maxX, x));
    z = Math.max(PLAZA.minZ, Math.min(PLAZA.maxZ, z));
  }
  return { x, z };
}

// ---------- one step ----------

/** Ease the horizontal velocity toward where the keys point (exponential approach: no snapping, no sliding forever). */
export function accelerate(
  vx: number,
  vz: number,
  wishX: number,
  wishZ: number,
  speed: number,
  grounded: boolean,
  dt: number,
): { vx: number; vz: number } {
  const k = 1 - Math.exp(-(grounded ? MOVE.groundAccel : MOVE.airAccel) * dt);
  return { vx: vx + (wishX * speed - vx) * k, vz: vz + (wishZ * speed - vz) * k };
}

export interface StepResult {
  body: Body;
  /** The real horizontal velocity after walls slid you along them. */
  vx: number;
  vz: number;
  /** Downward speed at touchdown this step, else 0. */
  landed: number;
}

export function stepBody(world: WalkWorld, body: Body, vx: number, vz: number, jump: boolean, dt: number): StepResult {
  let { x, y, z, vy, grounded } = body;
  const x0 = x;
  const z0 = z;

  // Horizontal, in small steps so nothing thin is skipped. Stepping up a stair tread happens as you go.
  const n = Math.max(1, Math.ceil((Math.hypot(vx, vz) * dt) / 0.1));
  for (let i = 0; i < n; i++) {
    const c = collide(world, x + (vx * dt) / n, z + (vz * dt) / n, y);
    x = c.x;
    z = c.z;
    if (grounded) {
      const s = supportAt(world, x, z, y);
      if (s > y) y = s;
    }
  }

  if (grounded && jump) {
    vy = MOVE.jump;
    grounded = false;
  }

  let landed = 0;
  const support = supportAt(world, x, z, y);
  if (grounded) {
    // Stay on the ramp going down a flight; step off a real edge and fall.
    if (support >= y - BODY.step) {
      y = support;
      vy = 0;
    } else {
      grounded = false;
    }
  }
  if (!grounded) {
    vy -= MOVE.gravity * dt;
    const ny = y + vy * dt;
    if (vy <= 0 && ny <= support) {
      landed = -vy;
      y = support;
      vy = 0;
      grounded = true;
    } else {
      y = ny;
    }
  }

  return { body: { x, y, z, vy, grounded }, vx: (x - x0) / dt, vz: (z - z0) / dt, landed };
}

// ---------- the HUD's sums ----------

/** The person you're looking at: the one nearest the middle of the view, within reach and on your level. */
export function pickLookTarget(
  eye: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  people: Array<{ id: string; x: number; y: number; z: number; /** Chest height above their feet (lower seated). */ chest?: number }>,
  maxDist = 7,
): string | null {
  let best: string | null = null;
  let bestScore = Infinity;
  for (const p of people) {
    if (Math.abs(p.y + BODY.eye - eye.y) > 2.2) continue;
    const dx = p.x - eye.x;
    const dy = p.y + (p.chest ?? 1.15) - eye.y;
    const dz = p.z - eye.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > maxDist || d < 0.05) continue;
    const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
    const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
    // A body is about half a metre wide (and a head and legs tall): allow more angle up close.
    if (angle > Math.atan2(0.55, d) + 0.07) continue;
    const score = angle + d * 0.02;
    if (score < bestScore) {
      bestScore = score;
      best = p.id;
    }
  }
  return best;
}

/** Compass heading in degrees (0 = north = toward the back of the tower, 90 = east) for a camera yaw. */
export function headingFromYaw(yaw: number): number {
  const deg = (-yaw * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

/** Compass bearing in degrees from one point to another. */
export function bearingTo(fromX: number, fromZ: number, toX: number, toZ: number): number {
  const deg = (Math.atan2(toX - fromX, -(toZ - fromZ)) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

/** How long the elevator takes between two levels, in seconds. */
export function rideSeconds(from: number, to: number): number {
  return 1.1 + 0.65 * Math.abs(to - from);
}

export const smoothstep = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};
