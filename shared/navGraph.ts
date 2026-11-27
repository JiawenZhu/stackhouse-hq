// Multi-floor navigation graph & A* pathfinder connecting every desk, room,
// glass meeting pod, recreation zone, curved staircase, elevator shaft, and spiral slide.

import {
  ELEVATOR_POS,
  FLOOR_H,
  SLIDE_END_FLOOR,
  SLIDE_START_FLOOR,
  STAIRS_BOT_POS,
  STAIRS_TOP_POS,
  sampleSpiralSlide,
} from './buildingLayout.ts';
import type { BuildingFloor, NavWaypointStep } from './hqTypes.ts';

export type NavNodeKind =
  | 'hall'
  | 'desk'
  | 'elevator'
  | 'stairs_bot'
  | 'stairs_top'
  | 'slide_entry'
  | 'slide_landing'
  | 'meeting_pod'
  | 'coffee_bar'
  | 'pool_table'
  | 'ping_pong'
  | 'tv_lounge'
  | 'snack_bar'
  | 'amphitheater'
  | 'smoke_break'
  | 'rooftop_bench';

export interface NavNode {
  id: string;
  floorIndex: number;
  x: number;
  y: number;
  z: number;
  kind: NavNodeKind;
  zone: string;
  facingYaw?: number;
}

export interface NavEdge {
  to: string;
  cost: number;
  mode: 'walk' | 'stairs' | 'elevator' | 'slide';
}

export interface BuildingNavGraph {
  nodes: Map<string, NavNode>;
  edges: Map<string, NavEdge[]>;
}

function addNode(graph: BuildingNavGraph, node: NavNode) {
  graph.nodes.set(node.id, node);
  if (!graph.edges.has(node.id)) graph.edges.set(node.id, []);
}

function connect(
  graph: BuildingNavGraph,
  aId: string,
  bId: string,
  mode: NavEdge['mode'] = 'walk',
  bidirectional = true,
  costMultiplier = 1,
) {
  const a = graph.nodes.get(aId);
  const b = graph.nodes.get(bId);
  if (!a || !b) return;
  const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * costMultiplier;
  const cost = Math.max(0.2, dist);
  graph.edges.get(aId)!.push({ to: bId, cost, mode });
  if (bidirectional) {
    graph.edges.get(bId)!.push({ to: aId, cost, mode });
  }
}

/** Construct a complete multi-floor navigation graph matching the current tower layout. */
export function buildNavGraph(floors: BuildingFloor[]): BuildingNavGraph {
  const graph: BuildingNavGraph = { nodes: new Map(), edges: new Map() };

  for (const floor of floors) {
    const f = floor.index;
    const y = floor.yElevation;

    // Primary corridor spine across every floor
    const hallWest = `f${f}-hall-west`;
    const hallCenter = `f${f}-hall-center`;
    const hallEast = `f${f}-hall-east`;
    const elevId = `f${f}-elevator`;

    addNode(graph, { id: elevId, floorIndex: f, x: ELEVATOR_POS.x, y, z: ELEVATOR_POS.z + 1.35, kind: 'elevator', zone: 'elevator_lobby' });
    addNode(graph, { id: hallWest, floorIndex: f, x: -5.4, y, z: 0.4, kind: 'hall', zone: 'corridor' });
    addNode(graph, { id: hallCenter, floorIndex: f, x: 0.0, y, z: 0.4, kind: 'hall', zone: 'corridor' });
    addNode(graph, { id: hallEast, floorIndex: f, x: 5.2, y, z: 0.4, kind: 'hall', zone: 'corridor' });

    connect(graph, elevId, hallWest);
    connect(graph, hallWest, hallCenter);
    connect(graph, hallCenter, hallEast);

    // Stair landings on every floor
    const stairsBot = `f${f}-stairs-bot`;
    const stairsTop = `f${f}-stairs-top`;
    addNode(graph, { id: stairsBot, floorIndex: f, x: STAIRS_BOT_POS.x, y, z: STAIRS_BOT_POS.z, kind: 'stairs_bot', zone: 'stairwell' });
    addNode(graph, { id: stairsTop, floorIndex: f, x: STAIRS_TOP_POS.x, y, z: STAIRS_TOP_POS.z, kind: 'stairs_top', zone: 'stairwell' });
    connect(graph, stairsBot, hallWest);
    connect(graph, stairsTop, hallWest);

    // Connect desk slots
    for (const slot of floor.deskSlots) {
      const deskNodeId = `nav-${slot.id}`;
      // Seat is slightly behind the desk center
      addNode(graph, {
        id: deskNodeId,
        floorIndex: f,
        x: slot.x,
        y,
        z: slot.z + 0.55,
        kind: 'desk',
        zone: slot.room,
        facingYaw: slot.facingYaw,
      });
      const anchor = slot.x < -2 ? hallWest : slot.x > 2.5 ? hallEast : hallCenter;
      connect(graph, deskNodeId, anchor);
    }

    // Floor-specific facility nodes
    if (floor.theme === 'commons') {
      const coffee1 = `f${f}-coffee-1`;
      const coffee2 = `f${f}-coffee-2`;
      const slideLand = `f${f}-slide-landing`;
      const landPt = sampleSpiralSlide(1);
      addNode(graph, { id: coffee1, floorIndex: f, x: 1.6, y, z: -0.6, kind: 'coffee_bar', zone: 'coffee_bar', facingYaw: Math.PI });
      addNode(graph, { id: coffee2, floorIndex: f, x: 3.4, y, z: -0.6, kind: 'coffee_bar', zone: 'coffee_bar', facingYaw: Math.PI });
      addNode(graph, { id: slideLand, floorIndex: f, x: landPt.x, y, z: landPt.z + 0.5, kind: 'slide_landing', zone: 'slide_landing', facingYaw: 0 });
      connect(graph, coffee1, hallCenter);
      connect(graph, coffee2, hallEast);
      connect(graph, coffee1, coffee2);
      connect(graph, slideLand, hallEast);
    }

    if (floor.theme === 'rec') {
      const poolA = `f${f}-pool-a`;
      const poolB = `f${f}-pool-b`;
      const pongA = `f${f}-pong-a`;
      const pongB = `f${f}-pong-b`;
      const lounge = `f${f}-lounge`;
      const snack = `f${f}-snack`;
      addNode(graph, { id: poolA, floorIndex: f, x: -4.2, y, z: 1.3, kind: 'pool_table', zone: 'pool_table', facingYaw: Math.PI });
      addNode(graph, { id: poolB, floorIndex: f, x: -2.2, y, z: -0.9, kind: 'pool_table', zone: 'pool_table', facingYaw: 0 });
      addNode(graph, { id: pongA, floorIndex: f, x: 1.1, y, z: 0.4, kind: 'ping_pong', zone: 'ping_pong', facingYaw: Math.PI / 2 });
      addNode(graph, { id: pongB, floorIndex: f, x: 4.5, y, z: 0.4, kind: 'ping_pong', zone: 'ping_pong', facingYaw: -Math.PI / 2 });
      addNode(graph, { id: lounge, floorIndex: f, x: -7.2, y, z: -1.8, kind: 'tv_lounge', zone: 'tv_lounge', facingYaw: Math.PI });
      addNode(graph, { id: snack, floorIndex: f, x: 6.4, y, z: -2.6, kind: 'snack_bar', zone: 'snack_bar', facingYaw: Math.PI });
      connect(graph, poolA, hallWest);
      connect(graph, poolB, hallCenter);
      connect(graph, pongA, hallCenter);
      connect(graph, pongB, hallEast);
      connect(graph, lounge, hallWest);
      connect(graph, snack, hallEast);
    }

    if (floor.theme === 'studio') {
      const pod = `f${f}-pod`;
      const slideTop = `f${f}-slide-entry`;
      const startPt = sampleSpiralSlide(0);
      addNode(graph, { id: pod, floorIndex: f, x: -3.2, y, z: -2.6, kind: 'meeting_pod', zone: 'studio_pod', facingYaw: 0 });
      addNode(graph, { id: slideTop, floorIndex: f, x: startPt.x - 0.6, y, z: startPt.z, kind: 'slide_entry', zone: 'slide_entry', facingYaw: Math.PI / 2 });
      connect(graph, pod, hallWest);
      connect(graph, slideTop, hallEast);
    }

    if (floor.theme === 'lab') {
      const pod = `f${f}-pod`;
      const amphi = `f${f}-amphitheater`;
      addNode(graph, { id: pod, floorIndex: f, x: 6.1, y, z: -2.2, kind: 'meeting_pod', zone: 'lab_pod', facingYaw: -Math.PI / 2 });
      addNode(graph, { id: amphi, floorIndex: f, x: 6.5, y, z: 2.0, kind: 'amphitheater', zone: 'amphitheater', facingYaw: Math.PI });
      connect(graph, pod, hallEast);
      connect(graph, amphi, hallEast);
    }

    if (floor.theme === 'bridge') {
      const boardroom = `f${f}-boardroom`;
      const boardroomB = `f${f}-boardroom-b`;
      addNode(graph, { id: boardroom, floorIndex: f, x: 4.9, y, z: -1.4, kind: 'meeting_pod', zone: 'bridge_boardroom', facingYaw: Math.PI / 2 });
      addNode(graph, { id: boardroomB, floorIndex: f, x: 6.8, y, z: -1.4, kind: 'meeting_pod', zone: 'bridge_boardroom', facingYaw: -Math.PI / 2 });
      connect(graph, boardroom, hallEast);
      connect(graph, boardroomB, boardroom);
    }

    if (floor.theme === 'rooftop') {
      const smokeA = `f${f}-smoke-a`;
      const smokeB = `f${f}-smoke-b`;
      const benchA = `f${f}-bench-a`;
      const benchB = `f${f}-bench-b`;
      addNode(graph, { id: smokeA, floorIndex: f, x: 7.4, y, z: 1.1, kind: 'smoke_break', zone: 'rooftop_smoke', facingYaw: Math.PI / 3 });
      addNode(graph, { id: smokeB, floorIndex: f, x: 8.6, y, z: 1.6, kind: 'smoke_break', zone: 'rooftop_smoke', facingYaw: -Math.PI / 3 });
      addNode(graph, { id: benchA, floorIndex: f, x: -2.2, y, z: 1.6, kind: 'rooftop_bench', zone: 'sky_garden', facingYaw: 0 });
      addNode(graph, { id: benchB, floorIndex: f, x: 2.2, y, z: 1.6, kind: 'rooftop_bench', zone: 'sky_garden', facingYaw: 0 });
      connect(graph, smokeA, hallEast);
      connect(graph, smokeB, smokeA);
      connect(graph, benchA, hallCenter);
      connect(graph, benchB, hallCenter);
    }
  }

  // Vertical connections between floors: stairs, elevator shaft, and one-way spiral slide!
  for (let f = 0; f < floors.length - 1; f++) {
    // Curved stairs connect consecutive floors
    connect(graph, `f${f}-stairs-bot`, `f${f + 1}-stairs-top`, 'stairs', true, 1.15);
    // Elevator connects consecutive stops smoothly (cheaper for multi-floor trips)
    connect(graph, `f${f}-elevator`, `f${f + 1}-elevator`, 'elevator', true, 0.72);
  }

  // One-way fast fun spiral slide from Floor 02 -> Ground Floor!
  const slideEntryId = `f${SLIDE_START_FLOOR}-slide-entry`;
  const slideLandingId = `f${SLIDE_END_FLOOR}-slide-landing`;
  if (graph.nodes.has(slideEntryId) && graph.nodes.has(slideLandingId)) {
    connect(graph, slideEntryId, slideLandingId, 'slide', false, 0.45);
  }

  return graph;
}

/**
 * Find the shortest multi-floor path between `startId` and `goalId` using A*.
 * Expands spiral slide and staircase transitions into smooth intermediate waypoints
 * so 3D avatars never clip through floor slabs.
 */
export function findNavPath(
  graph: BuildingNavGraph,
  startId: string,
  goalId: string,
): NavWaypointStep[] {
  const start = graph.nodes.get(startId);
  const goal = graph.nodes.get(goalId);
  if (!start || !goal) return [];
  if (startId === goalId) {
    return [{ nodeId: start.id, floorIndex: start.floorIndex, x: start.x, y: start.y, z: start.z, mode: 'walk' }];
  }

  const open = new Set<string>([startId]);
  const cameFrom = new Map<string, { prev: string; mode: NavEdge['mode'] }>();
  const gScore = new Map<string, number>([[startId, 0]]);
  const fScore = new Map<string, number>([
    [startId, Math.hypot(start.x - goal.x, start.y - goal.y, start.z - goal.z)],
  ]);

  while (open.size > 0) {
    let current = '';
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = id;
      }
    }
    if (current === goalId) break;
    open.delete(current);

    const edges = graph.edges.get(current) ?? [];
    for (const edge of edges) {
      const tentativeG = (gScore.get(current) ?? Infinity) + edge.cost;
      if (tentativeG < (gScore.get(edge.to) ?? Infinity)) {
        cameFrom.set(edge.to, { prev: current, mode: edge.mode });
        gScore.set(edge.to, tentativeG);
        const neighbor = graph.nodes.get(edge.to)!;
        const h = Math.hypot(neighbor.x - goal.x, neighbor.y - goal.y, neighbor.z - goal.z) * 0.5;
        fScore.set(edge.to, tentativeG + h);
        open.add(edge.to);
      }
    }
  }

  if (!cameFrom.has(goalId)) return [];

  // Reconstruct node chain
  const chain: Array<{ id: string; mode: NavEdge['mode'] }> = [];
  let cur: string = goalId;
  while (cur !== startId) {
    const step = cameFrom.get(cur);
    if (!step) break;
    chain.push({ id: cur, mode: step.mode });
    cur = step.prev;
  }
  chain.push({ id: startId, mode: 'walk' });
  chain.reverse();

  // Expand stairs & spiral slide transitions into smooth intermediate 3D waypoints
  const waypoints: NavWaypointStep[] = [];
  for (let i = 0; i < chain.length; i++) {
    const curr = graph.nodes.get(chain[i].id)!;
    if (i === 0) {
      waypoints.push({
        nodeId: curr.id,
        floorIndex: curr.floorIndex,
        x: curr.x,
        y: curr.y,
        z: curr.z,
        mode: 'walk',
      });
      continue;
    }
    const prev = graph.nodes.get(chain[i - 1].id)!;
    const mode = chain[i].mode;

    if (mode === 'slide') {
      const steps = 16;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const pt = sampleSpiralSlide(t);
        const fl = Math.max(0, Math.round(pt.y / FLOOR_H));
        waypoints.push({
          nodeId: s === steps ? curr.id : `slide-pt-${s}`,
          floorIndex: fl,
          x: pt.x,
          y: pt.y,
          z: pt.z,
          mode: 'slide',
        });
      }
      continue;
    }

    if (mode === 'stairs') {
      const steps = 6;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const curveOffset = Math.sin(t * Math.PI) * 0.9;
        waypoints.push({
          nodeId: s === steps ? curr.id : `stair-pt-${prev.floorIndex}-${s}`,
          floorIndex: t < 0.5 ? prev.floorIndex : curr.floorIndex,
          x: prev.x + (curr.x - prev.x) * t + curveOffset,
          y: prev.y + (curr.y - prev.y) * t,
          z: prev.z + (curr.z - prev.z) * t,
          mode: 'stairs',
        });
      }
      continue;
    }

    waypoints.push({
      nodeId: curr.id,
      floorIndex: curr.floorIndex,
      x: curr.x,
      y: curr.y,
      z: curr.z,
      mode,
    });
  }

  return waypoints;
}

/** Query all nav nodes matching a given facility kind (optionally filtered to one floor). */
export function findNodesByKind(
  graph: BuildingNavGraph,
  kind: NavNodeKind,
  floorIndex?: number,
): NavNode[] {
  const out: NavNode[] = [];
  for (const node of graph.nodes.values()) {
    if (node.kind === kind && (floorIndex === undefined || node.floorIndex === floorIndex)) {
      out.push(node);
    }
  }
  return out;
}
