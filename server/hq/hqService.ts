// Central StackHouse HQ Service orchestrating GitHub Repo Sync, Multi-Floor Behavior Tree,
// Multi-Runtime Bridge, Open-Source Voice/Nano Status, and /ws/hq live broadcasts.

import type { WebSocket } from 'ws';
import type {
  AgentEvent,
  BuildingFloor,
  HqServerEvent,
  HqSnapshot,
  LightingMode,
  RepoAgent,
  RuntimeKind,
  RuntimeStatusInfo,
  VoiceBackendStatus,
} from '../../shared/hqTypes.ts';
import { RuntimeBridge } from '../agents/runtimeBridge.ts';
import { ServerFirestoreSync } from '../firebase/firestoreSync.ts';
import { assignReposToTower, buildDemoRepos, fetchGithubRepos, loadBuildingConfig } from '../github/repoSync.ts';
import { RepoNotesStore, type RepoNotesBundle } from '../notes/repoNotesStore.ts';
import { BehaviorTreeEngine } from '../simulation/behaviorTree.ts';
import { getVoiceBackendStatus } from '../voice/voiceService.ts';

const MAX_EVENTS = 80;
const TICK_MS = 500;

export class StackHouseHqService {
  private floors: BuildingFloor[] = [];
  private agents: RepoAgent[] = [];
  private events: AgentEvent[] = [];
  private runtimes: RuntimeStatusInfo[] = [];
  private voiceStatus: VoiceBackendStatus = {
    pocketTtsAvailable: false,
    pocketTtsUrl: 'http://127.0.0.1:8766',
    pocketVoices: ['cosette', 'fantine', 'azelma', 'eponine', 'alba', 'marius', 'jean', 'javert'],
    nanoServerAvailable: false,
    nanoServerModel: null,
    nanoServerUrl: 'http://127.0.0.1:11434',
  };
  private githubUser: string | null = null;
  private companyName = 'StackHouse HQ';
  private lighting: LightingMode = 'day';
  private clients = new Set<WebSocket>();
  private behavior!: BehaviorTreeEngine;
  private bridge!: RuntimeBridge;
  private notes = new RepoNotesStore();
  private firestore = new ServerFirestoreSync();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private demoPulseTimer: ReturnType<typeof setInterval> | null = null;
  private statusTimer: ReturnType<typeof setInterval> | null = null;

  constructor(public readonly demo: boolean) {}

  async init() {
    const config = await loadBuildingConfig();
    if (config.companyName) this.companyName = config.companyName;

    let repos = this.demo ? buildDemoRepos() : [];
    if (!this.demo) {
      try {
        const synced = await fetchGithubRepos(config);
        this.githubUser = synced.githubUser;
        repos = synced.repos;
      } catch (err) {
        console.warn('[StackHouse HQ] GitHub sync failed, falling back to demo repos:', err instanceof Error ? err.message : String(err));
      }
      if (repos.length === 0) {
        repos = buildDemoRepos();
        this.githubUser = this.githubUser ?? 'offline-demo';
      }
    } else {
      this.githubUser = 'JiawenZhu (demo)';
    }

    const assigned = assignReposToTower(repos, config);
    this.floors = assigned.floors;
    this.agents = assigned.agents;
    this.behavior = new BehaviorTreeEngine(this.floors);
    this.bridge = new RuntimeBridge(
      this.demo,
      () => this.agents,
      (ev) => this.applyAgentEvent(ev),
      (agent, h) => {
        void this.notes
          .recordHandoff(agent.repo, {
            runtime: h.runtime,
            title: h.title,
            status: h.status === 'running' ? 'failed' : h.status,
            summary: h.summary ?? '',
            prUrl: h.prUrl,
          })
          .then((bundle) => this.firestore.syncMarkdownBundle(agent, bundle, 'coding_agent'))
          .catch(() => undefined);
      },
    );
    this.bridge.start();

    // Seed lively initial states so the cutaway tower immediately shows both coding desks & off-duty life!
    this.seedInitialTowerActivity();
    await Promise.all(
      this.agents.map(async (a) => {
        const bundle = await this.notes.syncToDisk(a.repo).catch(() => null);
        if (bundle) await this.firestore.syncMarkdownBundle(a, bundle, 'system');
      }),
    );
    void this.firestore.seedTowerSnapshot({
      companyName: this.companyName,
      githubUser: this.githubUser,
      demo: this.demo,
      lighting: this.lighting,
      floors: this.floors,
      agents: this.agents,
    });

    [this.runtimes, this.voiceStatus] = await Promise.all([
      this.bridge.detectRuntimes(),
      getVoiceBackendStatus(),
    ]);

    this.tickTimer = setInterval(() => this.onSimulationTick(), TICK_MS);
    this.statusTimer = setInterval(() => {
      void getVoiceBackendStatus().then((vs) => {
        this.voiceStatus = vs;
        this.broadcast({ type: 'voice_status', voiceStatus: vs });
      });
    }, 30_000);

    if (this.demo) {
      this.demoPulseTimer = setInterval(() => this.triggerDemoCodingPulse(), 14_000);
    }
  }

  stop() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.demoPulseTimer) clearInterval(this.demoPulseTimer);
    if (this.statusTimer) clearInterval(this.statusTimer);
    this.bridge?.stop();
  }

  private seedInitialTowerActivity() {
    const now = Date.now();
    // Put first 5 agents into active coding/thinking states at their desks, and send others to rec/cafe/rooftop/slide!
    this.agents.forEach((agent, idx) => {
      if (idx === 0 || idx === 4 || idx === 8 || idx === 12) {
        agent.state = 'working';
        agent.anim = 'sit_type';
        agent.currentTask = agent.repo.openIssues[0]?.title ?? `Refining ${agent.repo.name}`;
        agent.lastTool = idx % 2 === 0 ? 'edit_file' : 'run_tests';
        agent.statusDetail = `${agent.runtime}: ${agent.currentTask}`;
      } else if (idx === 1 || idx === 5) {
        agent.state = 'thinking';
        agent.anim = 'sit_type';
        agent.currentTask = agent.repo.openPrs[0]?.title ?? 'Reviewing architecture';
        agent.statusDetail = `${agent.runtime} planning next patch`;
      } else if (idx === 2) {
        this.behavior.routeAgentTo(agent, 'f0-coffee-1', 'drink_coffee', 'break', 'Grabbing artisan espresso', 22_000);
      } else if (idx === 3) {
        this.behavior.routeAgentTo(agent, 'f1-pool-a', 'play_pool', 'break', 'Playing billiards in Rec Lounge', 24_000);
      } else if (idx === 6) {
        this.behavior.routeAgentTo(agent, 'f1-pool-b', 'play_pool', 'break', 'Playing billiards in Rec Lounge', 24_000);
      } else if (idx === 7) {
        this.behavior.routeAgentTo(agent, 'f1-pong-a', 'play_ping_pong', 'break', 'Ping-pong rally', 20_000);
      } else if (idx === 9) {
        this.behavior.routeAgentTo(agent, 'f1-pong-b', 'play_ping_pong', 'break', 'Ping-pong rally', 20_000);
      } else if (idx === 10) {
        const roofIdx = this.floors.length - 1;
        this.behavior.routeAgentTo(agent, `f${roofIdx}-smoke-a`, 'smoke_idle', 'break', 'Rooftop Sky Garden smoke break', 26_000);
      } else if (idx === 13) {
        this.behavior.routeAgentTo(agent, 'f2-slide-entry', 'slide_down', 'break', 'Heading to spiral slide!', 16_000);
      }
      agent.updatedAt = now;
    });
  }

  private triggerDemoCodingPulse() {
    if (this.agents.length === 0) return;
    const idleAgents = this.agents.filter((a) => a.state === 'idle' || a.state === 'break');
    if (idleAgents.length === 0) return;
    const picked = idleAgents[Math.floor(Math.random() * idleAgents.length)];
    const issue = picked.repo.openIssues[0]?.title ?? `Optimize ${picked.repo.name} module`;
    void this.bridge.dispatchTask(picked, issue, `Work on: ${issue}`, undefined, { track: false });
  }

  private onSimulationTick() {
    const { changed, events } = this.behavior.tick(this.agents, TICK_MS / 1000, Date.now(), true);
    for (const ev of events) {
      this.pushEvent(ev);
    }
    if (changed) {
      this.broadcast({ type: 'agents_batch', agents: this.agents });
    }
  }

  private applyAgentEvent(ev: AgentEvent) {
    const agent = this.agents.find((a) => a.id === ev.agentId);
    if (!agent) return;
    if (ev.state) agent.state = ev.state;
    if (ev.tool) agent.lastTool = ev.tool;
    agent.statusDetail = ev.detail;
    agent.updatedAt = ev.timestamp;
    agent.recentLogs = [
      ...agent.recentLogs.slice(-24),
      {
        id: ev.id,
        t: ev.timestamp,
        kind: ev.type === 'tool_start' ? 'tool' : ev.type === 'task_completed' ? 'done' : 'info',
        text: ev.detail,
      },
    ];

    if (ev.state === 'working' || ev.state === 'thinking' || ev.state === 'waiting_approval') {
      this.behavior.sendBackToDesk(agent);
    } else if (ev.type === 'task_completed') {
      agent.currentTask = null;
      agent.lastTool = null;
      const danceEv = this.behavior.celebrateMerge(agent, agent.repo.openPrs[0]?.number);
      this.pushEvent(danceEv);
    }

    this.pushEvent(ev);
    void this.notes.recordAgentEvent(agent, ev).catch(() => undefined);
    this.broadcast({ type: 'agent_patch', agent });
  }

  private pushEvent(ev: AgentEvent) {
    this.events = [ev, ...this.events].slice(0, MAX_EVENTS);
    this.broadcast({ type: 'event', event: ev });
  }

  getSnapshot(): HqSnapshot {
    return {
      demo: this.demo,
      companyName: this.companyName,
      githubUser: this.githubUser,
      floors: this.floors,
      agents: this.agents,
      events: this.events,
      runtimes: this.runtimes,
      voiceStatus: this.voiceStatus,
      lighting: this.lighting,
      serverTime: Date.now(),
    };
  }

  getAgent(agentId: string): RepoAgent | undefined {
    return this.agents.find((a) => a.id === agentId);
  }

  setLighting(mode: LightingMode) {
    this.lighting = mode;
    this.broadcast({ type: 'lighting', lighting: mode });
  }

  async syncNow(): Promise<HqSnapshot> {
    if (!this.demo) {
      const config = await loadBuildingConfig();
      const synced = await fetchGithubRepos(config);
      if (synced.repos.length > 0) {
        this.githubUser = synced.githubUser;
        const assigned = assignReposToTower(synced.repos, config);
        this.floors = assigned.floors;
        this.agents = assigned.agents;
        this.behavior.rebuildGraph(this.floors);
        this.broadcast({ type: 'snapshot', data: this.getSnapshot() });
      }
    }
    return this.getSnapshot();
  }

  async getAgentNotes(agentId: string): Promise<RepoNotesBundle> {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error(`Unknown agent: ${agentId}`);
    return this.notes.syncToDisk(agent.repo);
  }

  async recordConversationTurn(
    agentId: string,
    input: { humanText?: string; nanoText?: string; noteSummary?: string; actionItem?: string },
  ): Promise<RepoNotesBundle> {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error(`Unknown agent: ${agentId}`);
    const bundle = await this.notes.recordConversationTurn(agent.repo, input);
    void this.firestore.syncMarkdownBundle(agent, bundle, 'nano_on_device');
    return bundle;
  }

  async saveManualNotes(agentId: string, file: 'issues' | 'notes', content: string): Promise<RepoNotesBundle> {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error(`Unknown agent: ${agentId}`);
    const bundle = await this.notes.saveManualMarkdown(agent.repo, file, content);
    void this.firestore.syncMarkdownBundle(agent, bundle, 'human');
    return bundle;
  }

  async dispatchCodingTask(
    agentId: string,
    taskTitle: string,
    taskPrompt: string,
    runtime?: RuntimeKind,
  ): Promise<RepoAgent> {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error(`Unknown agent: ${agentId}`);
    const handoff = await this.notes.buildHandoffPrompt(agent.repo, taskTitle, taskPrompt);
    void this.firestore.syncMarkdownBundle(agent, handoff.bundle, 'coding_agent');
    void this.firestore.recordDispatch(agent, taskTitle, handoff.prompt, runtime ?? agent.runtime);
    await this.bridge.dispatchTask(agent, taskTitle, handoff.prompt, runtime);
    return agent;
  }

  handleHook(runtime: RuntimeKind, agentId: string, payload: unknown): AgentEvent | null {
    const agent = this.agents.find((a) => a.id === agentId || a.repo.name === agentId);
    if (!agent) return null;
    return this.bridge.handleIncomingHook(runtime, agent, payload);
  }

  triggerCelebration(agentId: string): AgentEvent | null {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent) return null;
    const ev = this.behavior.celebrateMerge(agent, agent.repo.openPrs[0]?.number ?? 101);
    this.pushEvent(ev);
    this.broadcast({ type: 'agent_patch', agent });
    return ev;
  }

  addClient(ws: WebSocket) {
    this.clients.add(ws);
    ws.on('close', () => this.clients.delete(ws));
    ws.on('error', () => this.clients.delete(ws));
    this.send(ws, { type: 'snapshot', data: this.getSnapshot() });
  }

  private send(ws: WebSocket, msg: HqServerEvent) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcast(msg: HqServerEvent) {
    const raw = JSON.stringify(msg);
    for (const ws of this.clients) {
      if (ws.readyState === ws.OPEN) ws.send(raw);
    }
  }
}
