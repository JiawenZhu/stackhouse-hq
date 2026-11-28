// Autonomous Off-Duty Behavior Tree for idle GitHub repo-agents (zero frontier tokens).
// Moves agents smoothly across floors via stairs, elevator, and spiral slide; routes coding
// agents back to their desks; and triggers lightweight Nano banter when idle pairs meet.

import type { AgentAnim, AgentEvent, BuildingFloor, RepoAgent } from '../../shared/hqTypes.ts';
import { buildNavGraph, findNavPath, findNodesByKind, type BuildingNavGraph, type NavNodeKind } from '../../shared/navGraph.ts';
import { generateAmbientBanter } from '../ai/nano/nanoEngine.ts';

interface IdlePlan {
  nextDecisionAt: number;
  holdMs: number;
  arriveAnim: AgentAnim;
  arriveState: RepoAgent['state'];
  arriveLabel: string;
  partnerId?: string;
}

const SPEED_BY_MODE = {
  walk: 2.5,
  stairs: 2.1,
  elevator: 4.5,
  slide: 5.8,
} as const;

let eventSeq = 1;

export class BehaviorTreeEngine {
  private graph: BuildingNavGraph;
  private plans = new Map<string, IdlePlan>();
  private banterCooldown = new Map<string, number>();

  constructor(floors: BuildingFloor[]) {
    this.graph = buildNavGraph(floors);
  }

  rebuildGraph(floors: BuildingFloor[]) {
    this.graph = buildNavGraph(floors);
  }

  getGraph(): BuildingNavGraph {
    return this.graph;
  }

  /** Route a specific agent to a named nav node with a target arrival animation & state. */
  routeAgentTo(
    agent: RepoAgent,
    targetNodeId: string,
    arriveAnim: AgentAnim,
    arriveState: RepoAgent['state'],
    arriveLabel: string,
    holdMs = 18_000,
    partnerId?: string,
  ): boolean {
    const startId = this.graph.nodes.has(agent.location.navNodeId)
      ? agent.location.navNodeId
      : `nav-${agent.deskSlotId}`;
    const path = findNavPath(this.graph, startId, targetNodeId);
    if (path.length === 0) return false;

    // Drop the starting point if we are already standing right on it
    const remaining = path.length > 1 ? path.slice(1) : path;
    agent.location.targetNodeId = targetNodeId;
    agent.location.path = remaining;
    agent.location.activityLabel = arriveLabel;
    agent.anim = remaining[0]?.mode === 'slide' ? 'slide_down' : 'walk';
    this.plans.set(agent.id, {
      nextDecisionAt: Date.now() + holdMs,
      holdMs,
      arriveAnim,
      arriveState,
      arriveLabel,
      partnerId,
    });
    return true;
  }

  /** Send a busy coding agent straight back to its own desk. */
  sendBackToDesk(agent: RepoAgent) {
    const deskNodeId = `nav-${agent.deskSlotId}`;
    if (agent.location.navNodeId === deskNodeId && agent.location.path.length === 0) {
      agent.anim = 'sit_type';
      agent.location.activityLabel = agent.currentTask ? `Coding: ${agent.currentTask}` : 'At desk';
      return;
    }
    this.routeAgentTo(
      agent,
      deskNodeId,
      'sit_type',
      agent.state,
      agent.currentTask ? `Heading to desk: ${agent.currentTask}` : 'Returning to desk',
      30_000,
    );
  }

  /** Trigger a celebratory merge dance for an agent whose PR just merged! */
  celebrateMerge(agent: RepoAgent, prNumber?: number): AgentEvent {
    agent.anim = 'dance';
    agent.location.activityLabel = prNumber ? `Celebrating PR #${prNumber} merge!` : 'Celebrating merge!';
    agent.bubble = {
      text: prNumber ? `PR #${prNumber} merged! Ship it!` : 'Merged to main!',
      speakerId: agent.id,
      expiresAt: Date.now() + 7000,
      source: 'system',
    };
    this.plans.set(agent.id, {
      nextDecisionAt: Date.now() + 7500,
      holdMs: 7500,
      arriveAnim: 'dance',
      arriveState: 'idle',
      arriveLabel: agent.location.activityLabel,
    });
    return {
      id: `beh-${eventSeq++}`,
      timestamp: Date.now(),
      agentId: agent.id,
      repoId: agent.repoId,
      runtime: 'behavior',
      type: 'pr_merged',
      state: agent.state,
      anim: 'dance',
      prNumber,
      detail: `${agent.displayName} is dancing to celebrate ${prNumber ? `PR #${prNumber}` : 'a merge'} in ${agent.repo.name}!`,
    };
  }

  /** Route two repo agents with shared dependencies to meet in a glass pod or office. */
  scheduleCrossRepoHuddle(agentA: RepoAgent, agentB: RepoAgent): AgentEvent | null {
    const pods = findNodesByKind(this.graph, 'meeting_pod');
    const podA = pods.find((n) => n.floorIndex === agentA.floorIndex) ?? pods[0];
    if (!podA) return null;
    const altPod = pods.find((n) => n.id !== podA.id && n.floorIndex === podA.floorIndex) ?? podA;

    this.routeAgentTo(agentA, podA.id, 'talk_gesture', 'meeting', `Huddle with ${agentB.repo.name}`, 20_000, agentB.id);
    this.routeAgentTo(agentB, altPod.id, 'talk_gesture', 'meeting', `Huddle with ${agentA.repo.name}`, 20_000, agentA.id);
    return {
      id: `beh-${eventSeq++}`,
      timestamp: Date.now(),
      agentId: agentA.id,
      repoId: agentA.repoId,
      runtime: 'behavior',
      type: 'huddle_started',
      state: 'meeting',
      anim: 'talk_gesture',
      detail: `${agentA.displayName} (${agentA.repo.name}) & ${agentB.displayName} (${agentB.repo.name}) heading to glass pod for cross-repo sync`,
    };
  }

  /** Advance movement, idle activity scheduling, and ambient Nano banter by `dtSec`. */
  tick(agents: RepoAgent[], dtSec: number, now = Date.now(), allowNanoBanter = true): {
    changed: boolean;
    events: AgentEvent[];
  } {
    let changed = false;
    const events: AgentEvent[] = [];

    for (const agent of agents) {
      // Expire stale speech bubbles
      if (agent.bubble && agent.bubble.expiresAt <= now) {
        agent.bubble = null;
        changed = true;
      }

      // Coding agents always walk back to their desk and sit/type
      const isBusyCoding =
        agent.state === 'working' || agent.state === 'thinking' || agent.state === 'waiting_approval';
      const deskNodeId = `nav-${agent.deskSlotId}`;

      if (isBusyCoding && agent.location.targetNodeId !== deskNodeId && agent.location.navNodeId !== deskNodeId) {
        this.sendBackToDesk(agent);
        changed = true;
      }

      // Step along active multi-floor waypoint path
      if (agent.location.path.length > 0) {
        this.stepMovement(agent, dtSec, now);
        changed = true;
        continue;
      }

      // If seated at desk while busy coding, ensure sit_type anim
      if (isBusyCoding) {
        if (agent.anim !== 'sit_type') {
          agent.anim = 'sit_type';
          changed = true;
        }
        continue;
      }

      // Idle / break / meeting agents roll autonomous off-duty adventures when hold expires
      const plan = this.plans.get(agent.id);
      if (!plan || now >= plan.nextDecisionAt) {
        const ev = this.pickOffDutyActivity(agent, agents, now);
        if (ev) events.push(ev);
        changed = true;
      }
    }

    // Trigger lightweight Nano ambient banter when two idle agents share a recreation/coffee/rooftop/pod zone
    if (allowNanoBanter) {
      this.maybeTriggerBanter(agents, now);
    }

    return { changed, events };
  }

  private stepMovement(agent: RepoAgent, dtSec: number, now: number) {
    let budget = dtSec;
    while (budget > 0 && agent.location.path.length > 0) {
      const next = agent.location.path[0];
      const dx = next.x - agent.location.x;
      const dy = next.y - agent.location.y;
      const dz = next.z - agent.location.z;
      const dist = Math.hypot(dx, dy, dz);
      const speed = SPEED_BY_MODE[next.mode] ?? 2.5;
      const stepDist = speed * budget;

      agent.anim = next.mode === 'slide' ? 'slide_down' : 'walk';
      if (Math.hypot(dx, dz) > 0.04) {
        agent.location.yaw = Math.atan2(dx, dz);
      }

      if (dist <= stepDist || dist < 0.04) {
        agent.location.x = next.x;
        agent.location.y = next.y;
        agent.location.z = next.z;
        agent.location.floorIndex = next.floorIndex;
        if (this.graph.nodes.has(next.nodeId)) {
          agent.location.navNodeId = next.nodeId;
          agent.location.zone = this.graph.nodes.get(next.nodeId)!.zone;
        }
        agent.location.path.shift();
        budget -= dist / speed;
      } else {
        const ratio = stepDist / dist;
        agent.location.x += dx * ratio;
        agent.location.y += dy * ratio;
        agent.location.z += dz * ratio;
        agent.location.floorIndex = next.floorIndex;
        budget = 0;
      }
    }

    // Reached destination node! Apply arrival pose, yaw & state.
    if (agent.location.path.length === 0) {
      const destNode = this.graph.nodes.get(agent.location.navNodeId);
      if (destNode?.facingYaw !== undefined) {
        agent.location.yaw = destNode.facingYaw;
      }
      const plan = this.plans.get(agent.id);
      if (plan) {
        plan.nextDecisionAt = now + plan.holdMs;
        agent.anim = plan.arriveAnim;
        if (agent.state !== 'working' && agent.state !== 'thinking' && agent.state !== 'waiting_approval') {
          agent.state = plan.arriveState;
        }
        agent.location.activityLabel = plan.arriveLabel;
      } else {
        agent.anim = agent.location.navNodeId === `nav-${agent.deskSlotId}` ? 'sit_type' : 'idle';
      }
    }
  }

  private pickOffDutyActivity(agent: RepoAgent, allAgents: RepoAgent[], now: number): AgentEvent | null {
    const roll = Math.random();
    const holdMs = 14_000 + Math.floor(Math.random() * 14_000);

    // 15%: Cross-repo huddle with a linked or peer idle agent
    if (roll < 0.15) {
      const peer = allAgents.find(
        (other) =>
          other.id !== agent.id &&
          (other.state === 'idle' || other.state === 'break') &&
          other.location.path.length === 0 &&
          (agent.repo.linkedRepos.includes(other.repoId) || other.floorIndex === agent.floorIndex),
      );
      if (peer) {
        return this.scheduleCrossRepoHuddle(agent, peer);
      }
    }

    // 16%: Ride the spiral slide from Floor 02 -> Ground Floor!
    if (roll < 0.31) {
      const landing = findNodesByKind(this.graph, 'slide_landing')[0];
      const entry = findNodesByKind(this.graph, 'slide_entry')[0];
      if (entry && landing) {
        // First route to slide entry, then append the slide descent path!
        const startId = this.graph.nodes.has(agent.location.navNodeId)
          ? agent.location.navNodeId
          : `nav-${agent.deskSlotId}`;
        const toEntry = findNavPath(this.graph, startId, entry.id);
        const downSlide = findNavPath(this.graph, entry.id, landing.id);
        const combined = [...toEntry.slice(1), ...downSlide.slice(1)];
        if (combined.length > 0) {
          agent.location.targetNodeId = landing.id;
          agent.location.path = combined;
          agent.location.activityLabel = 'Riding the spiral slide!';
          agent.state = 'break';
          agent.anim = 'walk';
          this.plans.set(agent.id, {
            nextDecisionAt: now + holdMs,
            holdMs,
            arriveAnim: 'idle',
            arriveState: 'break',
            arriveLabel: 'Landed from spiral slide',
          });
          return {
            id: `beh-${eventSeq++}`,
            timestamp: now,
            agentId: agent.id,
            repoId: agent.repoId,
            runtime: 'behavior',
            type: 'break_activity',
            state: 'break',
            anim: 'slide_down',
            detail: `${agent.displayName} (${agent.repo.name}) is riding the spiral slide to The Commons`,
          };
        }
      }
    }

    // Weighted off-duty destinations across all building facilities
    const choices: Array<{
      kind: NavNodeKind;
      anim: AgentAnim;
      state: RepoAgent['state'];
      label: string;
    }> = [
      { kind: 'coffee_bar', anim: 'drink_coffee', state: 'break', label: 'Grabbing artisan espresso' },
      { kind: 'pool_table', anim: 'play_pool', state: 'break', label: 'Playing billiards in Rec Lounge' },
      { kind: 'ping_pong', anim: 'play_ping_pong', state: 'break', label: 'Playing ping-pong rally' },
      { kind: 'smoke_break', anim: 'smoke_idle', state: 'break', label: 'Rooftop Sky Garden smoke break' },
      { kind: 'rooftop_bench', anim: 'idle', state: 'break', label: 'Relaxing on Sky Garden terrace' },
      { kind: 'amphitheater', anim: 'talk_gesture', state: 'idle', label: 'Checking out Lab amphitheater' },
      { kind: 'tv_lounge', anim: 'idle', state: 'break', label: 'Lounging on Floor 01' },
    ];

    // 22% chance to walk back to own desk and check repo logs
    if (roll > 0.78) {
      const deskId = `nav-${agent.deskSlotId}`;
      this.routeAgentTo(agent, deskId, 'sit_type', 'idle', `Reviewing ${agent.repo.name} at desk`, holdMs);
      return null;
    }

    const picked = choices[Math.floor(Math.random() * choices.length)];
    const candidates = findNodesByKind(this.graph, picked.kind);
    if (candidates.length === 0) return null;
    const targetNode = candidates[Math.floor(Math.random() * candidates.length)];

    this.routeAgentTo(agent, targetNode.id, picked.anim, picked.state, picked.label, holdMs);
    return {
      id: `beh-${eventSeq++}`,
      timestamp: now,
      agentId: agent.id,
      repoId: agent.repoId,
      runtime: 'behavior',
      type: 'break_activity',
      state: picked.state,
      anim: picked.anim,
      detail: `${agent.displayName} (${agent.repo.name}): ${picked.label}`,
    };
  }

  private maybeTriggerBanter(agents: RepoAgent[], now: number) {
    const socialZones = new Set(['pool_table', 'ping_pong', 'coffee_bar', 'rooftop_smoke', 'studio_pod', 'lab_pod', 'bridge_boardroom']);
    const byZone = new Map<string, RepoAgent[]>();
    for (const a of agents) {
      if (a.location.path.length > 0) continue;
      if (!socialZones.has(a.location.zone)) continue;
      const list = byZone.get(a.location.zone) ?? [];
      list.push(a);
      byZone.set(a.location.zone, list);
    }

    for (const [zone, pair] of byZone) {
      if (pair.length < 2) continue;
      const last = this.banterCooldown.get(zone) ?? 0;
      if (now - last < 22_000) continue;
      const [a, b] = pair;
      if (a.bubble || b.bubble) continue;
      this.banterCooldown.set(zone, now);
      // Fire-and-forget lightweight Nano ambient banter (never blocks simulation tick!)
      void generateAmbientBanter(a, b, zone).then((res) => {
        a.bubble = {
          text: res.text,
          speakerId: a.id,
          targetId: b.id,
          expiresAt: Date.now() + 7500,
          source: res.source,
        };
      });
    }
  }
}
