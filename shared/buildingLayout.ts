// Single source of truth for StackHouse's 6-Floor Cutaway Tower + Rooftop Sky Garden
// geometry, desk slots, department classification, and spiral slide trajectory.

import type { BuildingFloor, DepartmentFloorId, DeskSlot, FloorTheme } from './hqTypes.ts';

export const TOWER_W = 22;
export const TOWER_D = 11;
export const TOWER_HALF_W = TOWER_W / 2;
export const TOWER_HALF_D = TOWER_D / 2;
export const FLOOR_H = 3.8;
export const SLAB_H = 0.26;

/** Shared coordinates for vertical circulation across every floor. */
export const ELEVATOR_POS = { x: -9.3, z: -3.1 } as const;
export const STAIRS_BOT_POS = { x: -6.8, z: 1.9 } as const;
export const STAIRS_TOP_POS = { x: -6.8, z: -2.4 } as const;

/** The stair flights' shared shape: the slab holes, the stair meshes and walk mode all read these. */
export const STAIR_HALF_W = 0.8;
export const STAIR_CURVE = 0.9;
/** Every slab above the ground is open over the flight arriving from below, from this point (0 = bottom) to its top. */
export const STAIRWELL_FROM_T = 0.3;
/** The slide's round opening in the slabs of Floors 01 and 02, and the guard around it. */
export const SLIDE_HOLE_R = 2.05;
/** Half the elevator shaft's width: its square opening in every slab above the ground. */
export const ELEVATOR_HALF = 1.0;

/** How far up a flight a point is: 0 at its bottom step (front), 1 at its top (back). */
export function stairT(z: number): number {
  return (STAIRS_BOT_POS.z - z) / (STAIRS_BOT_POS.z - STAIRS_TOP_POS.z);
}

/** The flight's centre line bows sideways along its run. */
export function stairCenterX(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return STAIRS_BOT_POS.x + Math.sin(c * Math.PI) * STAIR_CURVE;
}

/** Spiral slide starts on Floor 02 (The Studio) and lands on Ground Floor (G The Commons). */
export const SLIDE_START_FLOOR = 2;
export const SLIDE_END_FLOOR = 0;
export const SLIDE_CENTER = { x: 8.1, z: 1.4 } as const;
export const SLIDE_RADIUS = 1.45;

/**
 * Sample a point along the curved multi-floor spiral slide from Floor 02 (t = 0)
 * down to Ground Floor (t = 1). Shared by the 3D TubeGeometry builder and avatar animation!
 */
export function sampleSpiralSlide(t: number): { x: number; y: number; z: number; yaw: number } {
  const clamped = Math.max(0, Math.min(1, t));
  const startY = SLIDE_START_FLOOR * FLOOR_H + 0.55;
  const endY = SLIDE_END_FLOOR * FLOOR_H + 0.35;
  // Smooth ease-in/out drop along 1.65 spiral turns
  const turns = 1.65;
  const startAngle = -Math.PI * 0.25;
  const angle = startAngle + clamped * Math.PI * 2 * turns;
  const radius = SLIDE_RADIUS * (1 - 0.1 * Math.sin(clamped * Math.PI));
  const x = SLIDE_CENTER.x + Math.cos(angle) * radius;
  const z = SLIDE_CENTER.z + Math.sin(angle) * radius;
  const y = startY + (endY - startY) * (clamped < 0.85 ? clamped / 0.85 * 0.94 : 0.94 + ((clamped - 0.85) / 0.15) * 0.06);
  // Tangent direction along helix for avatar facing
  const dx = -Math.sin(angle);
  const dz = Math.cos(angle);
  const yaw = Math.atan2(dx, dz);
  return { x, y, z, yaw };
}

function makeDeskSlots(
  floorIndex: number,
  coords: Array<{ x: number; z: number; yaw?: number; room?: string }>,
): DeskSlot[] {
  const y = floorIndex * FLOOR_H;
  return coords.map((c, idx) => ({
    id: `f${floorIndex}-desk-${idx}`,
    floorIndex,
    slotIndex: idx,
    x: c.x,
    y,
    z: c.z,
    facingYaw: c.yaw ?? Math.PI, // default faces -Z (toward back wall / monitors)
    room: c.room ?? 'open_office',
  }));
}

interface FloorSpec {
  id: DepartmentFloorId;
  code: string;
  name: string;
  subtitle: string;
  theme: FloorTheme;
  accentColor: string;
  desks: Array<{ x: number; z: number; yaw?: number; room?: string }>;
  facilities: string[];
}

const BASE_FLOORS: FloorSpec[] = [
  {
    id: 'commons',
    code: 'G',
    name: 'The Commons',
    subtitle: 'Artisan Cafe · Lobby · Slide Landing',
    theme: 'commons',
    accentColor: '#d97706',
    desks: [],
    facilities: ['coffee_bar', 'lobby_reception', 'slide_landing', 'exterior_lawn'],
  },
  {
    id: 'rec',
    code: '01',
    name: 'The Rec & Lounge',
    subtitle: 'Pool Table · Ping-Pong · Snack Bar',
    theme: 'rec',
    accentColor: '#10b981',
    desks: [],
    facilities: ['pool_table', 'ping_pong', 'tv_lounge', 'snack_bar'],
  },
  {
    id: 'studio',
    code: '02',
    name: 'The Studio',
    subtitle: 'Frontend · Product · Design',
    theme: 'studio',
    accentColor: '#e07a5f',
    desks: [
      { x: -1.8, z: 1.6, yaw: Math.PI, room: 'studio_floor' },
      { x: 1.1, z: 1.6, yaw: Math.PI, room: 'studio_floor' },
      { x: 4.0, z: 1.6, yaw: Math.PI, room: 'studio_floor' },
      { x: 1.1, z: -2.2, yaw: Math.PI, room: 'studio_back' },
      { x: 4.0, z: -2.2, yaw: Math.PI, room: 'studio_back' },
    ],
    facilities: ['glass_pod', 'indoor_trees', 'slide_entry'],
  },
  {
    id: 'ops',
    code: '03',
    name: 'Ops Control',
    subtitle: 'Backend · Infra · CLI · Telemetry',
    theme: 'ops',
    accentColor: '#38bdf8',
    desks: [
      { x: -3.2, z: -1.2, yaw: Math.PI, room: 'ops_pit' },
      { x: -0.4, z: -1.2, yaw: Math.PI, room: 'ops_pit' },
      { x: 2.4, z: -1.2, yaw: Math.PI, room: 'ops_pit' },
      { x: -1.8, z: 2.1, yaw: Math.PI, room: 'ops_front' },
      { x: 1.4, z: 2.1, yaw: Math.PI, room: 'ops_front' },
      { x: 4.6, z: 2.1, yaw: Math.PI, room: 'ops_front' },
    ],
    facilities: ['ci_wall_monitors', 'server_racks', 'terminal_wall'],
  },
  {
    id: 'lab',
    code: '04',
    name: 'The Lab',
    subtitle: 'AI · ML · Voice · R&D',
    theme: 'lab',
    accentColor: '#a855f7',
    desks: [
      { x: -3.4, z: -1.5, yaw: Math.PI, room: 'lab_bench' },
      { x: -0.5, z: -1.5, yaw: Math.PI, room: 'lab_bench' },
      { x: 2.4, z: -1.5, yaw: Math.PI, room: 'lab_bench' },
      { x: -2.0, z: 1.9, yaw: Math.PI, room: 'lab_collab' },
      { x: 1.2, z: 1.9, yaw: Math.PI, room: 'lab_collab' },
    ],
    facilities: ['whiteboard_wall', 'glass_review_pod', 'amphitheater'],
  },
  {
    id: 'bridge',
    code: '05',
    name: 'The Bridge',
    subtitle: 'Executive · Flagship · Org KPIs',
    theme: 'bridge',
    accentColor: '#f59e0b',
    desks: [
      { x: -3.4, z: -1.6, yaw: Math.PI, room: 'bridge_exec' },
      { x: -0.4, z: -1.6, yaw: Math.PI, room: 'bridge_exec' },
      { x: -1.8, z: 1.9, yaw: Math.PI, room: 'bridge_exec' },
      { x: 1.2, z: 1.9, yaw: Math.PI, room: 'bridge_exec' },
    ],
    facilities: ['glass_boardroom', 'kpi_wall_screens', 'executive_lounge'],
  },
];

const OVERFLOW_DESKS: Array<{ x: number; z: number; yaw?: number; room?: string }> = [
  { x: -3.2, z: -1.5, yaw: Math.PI, room: 'annex_north' },
  { x: -0.2, z: -1.5, yaw: Math.PI, room: 'annex_north' },
  { x: 2.8, z: -1.5, yaw: Math.PI, room: 'annex_north' },
  { x: -3.2, z: 1.9, yaw: Math.PI, room: 'annex_south' },
  { x: -0.2, z: 1.9, yaw: Math.PI, room: 'annex_south' },
  { x: 2.8, z: 1.9, yaw: Math.PI, room: 'annex_south' },
];

/**
 * Build the tower's floor list, auto-scaling extra office annex floors above Floor 05
 * whenever `repoCount` exceeds the 20 base office desks across Floors 02–05.
 * Rooftop Sky Garden is always mounted as the crowning top level.
 */
export function buildTowerFloors(repoCount: number): BuildingFloor[] {
  const floors: BuildingFloor[] = BASE_FLOORS.map((spec, index) => ({
    index,
    id: spec.id,
    code: spec.code,
    name: spec.name,
    subtitle: spec.subtitle,
    theme: spec.theme,
    accentColor: spec.accentColor,
    yElevation: index * FLOOR_H,
    height: FLOOR_H,
    deskSlots: makeDeskSlots(index, spec.desks),
    facilities: spec.facilities,
  }));

  let totalDesks = floors.reduce((sum, f) => sum + f.deskSlots.length, 0);
  let overflowNum = 1;
  while (totalDesks < repoCount) {
    const index = floors.length;
    floors.push({
      index,
      id: `overflow-${index}`,
      code: String(index).padStart(2, '0'),
      name: `Studio Annex ${overflowNum}`,
      subtitle: 'Auto-Scaled Engineering Floor',
      theme: overflowNum % 2 === 1 ? 'lab' : 'ops',
      accentColor: overflowNum % 2 === 1 ? '#6366f1' : '#0ea5e9',
      yElevation: index * FLOOR_H,
      height: FLOOR_H,
      deskSlots: makeDeskSlots(index, OVERFLOW_DESKS),
      facilities: ['glass_review_pod', 'ci_wall_monitors'],
      autoScaled: true,
    });
    totalDesks += OVERFLOW_DESKS.length;
    overflowNum += 1;
  }

  // Always crown the tower with Rooftop Sky Garden
  const roofIndex = floors.length;
  floors.push({
    index: roofIndex,
    id: 'rooftop',
    code: 'R',
    name: 'Sky Garden',
    subtitle: 'Rooftop Terrace · String Lights · Smoke Break',
    theme: 'rooftop',
    accentColor: '#22c55e',
    yElevation: roofIndex * FLOOR_H,
    height: FLOOR_H,
    deskSlots: [],
    facilities: ['roof_signage', 'string_lights', 'planter_benches', 'smoke_break'],
  });

  return floors;
}

/** Classify a GitHub repository to its natural department floor (`bridge`, `lab`, `ops`, `studio`). */
export function classifyRepoDepartment(input: {
  name: string;
  description: string;
  language: string;
  topics: string[];
  stars: number;
}): 'bridge' | 'lab' | 'ops' | 'studio' {
  const hay = `${input.name} ${input.description} ${input.topics.join(' ')} ${input.language}`.toLowerCase();
  // Executive / flagship products belong on Floor 05 The Bridge
  if (input.stars >= 100 || /\b(flagship|careervivid|stackhouse|cubefarm|cue-flow|enterprise)\b/.test(hay)) {
    return 'bridge';
  }
  if (/\b(ai|ml|llm|nano|voice|agent|neural|whisper|tts|stt|model|rag|vision|research|lab|mcp|gemma|pytorch|rodin)\b/.test(hay)) {
    return 'lab';
  }
  if (/\b(api|server|backend|infra|cli|docker|k8s|terraform|ops|pipeline|worker|queue|db|sql|rust|go|etl|spark|proxy|gateway|auth|daemon|deploy)\b/.test(hay)) {
    return 'ops';
  }
  if (/\b(ui|web|app|frontend|design|react|next|vue|svelte|ios|swift|game|3d|three|css|portfolio|site|landing|mobile)\b/.test(hay)) {
    return 'studio';
  }
  if (['Python', 'Jupyter Notebook', 'CUDA'].includes(input.language)) return 'lab';
  if (['Go', 'Rust', 'Shell', 'Dockerfile', 'C++'].includes(input.language)) return 'ops';
  return 'studio';
}
