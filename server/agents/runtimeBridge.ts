// Unified Multi-Runtime Coding Execution Bridge normalizing Claude Code, Codex, Antigravity and local Ollama/Gemma
// into one AgentEvent stream, and running voice-chat hand-offs on the real CLIs (handoff.ts).
//
// A hand-off sets `agent.handoff` (status, live step, summary, PR link, CLI session). A follow-up resumes the same
// CLI session; one asked while a run is going waits for it. Without the CLI installed the request is saved in the
// repo's notes for the next session; the demo simulates the whole thing.

import type { AgentEvent, AgentHandoff, RepoAgent, RuntimeKind, RuntimeStatusInfo } from '../../shared/hqTypes.ts';
import { ensureClone, mainDir } from '../workspace.ts';
import { AntigravityTranscriptTailer } from './antigravityAdapter.ts';
import { isClaudeAvailable, normalizeClaudeHook, type ClaudeHookPayload } from './claudeAdapter.ts';
import { isCodexAvailable, normalizeCodexHook, type CodexHookPayload } from './codexAdapter.ts';
import { handoffCommand, isHandoffRuntime, RUNTIME_LABEL, runHandoff, type HandoffResult, type RunningHandoff } from './handoff.ts';
import { isOllamaAvailable, runOllamaCodingTask } from './ollamaAdapter.ts';

let seq = 1;

/** A step is shown at most this often, so a busy CLI doesn't flood the websocket. */
const STEP_EVERY_MS = 1200;

interface QueuedTask {
  title: string;
  prompt: string;
  runtime: RuntimeKind;
}

export class RuntimeBridge {
  private tailer: AntigravityTranscriptTailer;
  private activeTimers = new Map<string, ReturnType<typeof setTimeout>[]>();
  private running = new Map<string, RunningHandoff>();
  /** Agents with a simulated (demo) hand-off in progress: busy, just like a real run. */
  private simulating = new Set<string>();
  private queues = new Map<string, QueuedTask[]>();

  constructor(
    private demo: boolean,
    private getAgents: () => RepoAgent[],
    private onEvent: (ev: AgentEvent) => void,
    /** Called once per hand-off that ends (or is saved for later), to record it in the repo's notes. */
    private onHandoffEnded: (agent: RepoAgent, handoff: AgentHandoff) => void = () => undefined,
  ) {
    this.tailer = new AntigravityTranscriptTailer();
  }

  start() {
    if (!this.demo) {
      this.tailer.start(this.getAgents, this.onEvent);
    }
  }

  stop() {
    this.tailer.stop();
    for (const timers of this.activeTimers.values()) {
      for (const t of timers) clearTimeout(t);
    }
    this.activeTimers.clear();
    for (const run of this.running.values()) run.stop();
    this.running.clear();
    this.simulating.clear();
  }

  async detectRuntimes(): Promise<RuntimeStatusInfo[]> {
    const ollama = await isOllamaAvailable();
    const agy = handoffCommand('antigravity') !== null;
    return [
      {
        id: 'claude',
        label: 'Claude Code',
        available: this.demo || isClaudeAvailable(),
        detail: isClaudeAvailable() ? 'CLI ready for hand-offs' : this.demo ? 'Demo Simulator' : 'Not installed',
      },
      {
        id: 'codex',
        label: 'Codex CLI',
        available: this.demo || isCodexAvailable(),
        detail: isCodexAvailable() ? 'CLI ready for hand-offs' : this.demo ? 'Demo Simulator' : 'Not installed',
      },
      {
        id: 'antigravity',
        label: 'Antigravity',
        available: this.demo || agy,
        detail: agy ? 'agy CLI ready for hand-offs' : this.demo ? 'Demo Simulator' : 'agy CLI not installed (notes only)',
      },
      {
        id: 'ollama',
        label: 'Ollama / Gemma',
        available: this.demo || ollama.available,
        detail: ollama.available ? `Local ${ollama.model}` : this.demo ? 'Demo Local Model' : 'Start `ollama serve`',
      },
    ];
  }

  /** Handle incoming lifecycle webhook from Claude Code or Codex. */
  handleIncomingHook(runtime: RuntimeKind, agent: RepoAgent, payload: unknown): AgentEvent {
    const ev =
      runtime === 'claude'
        ? normalizeClaudeHook(agent, (payload ?? {}) as ClaudeHookPayload)
        : normalizeCodexHook(agent, (payload ?? {}) as CodexHookPayload);
    this.onEvent(ev);
    return ev;
  }

  /**
   * Hands a coding task (from a voice chat or a quick action) to the agent's runtime. `track: false` is for the
   * demo's ambient activity, which plays out without becoming a hand-off in anyone's chat.
   */
  async dispatchTask(
    agent: RepoAgent,
    taskTitle: string,
    taskPrompt: string,
    runtimeOverride?: RuntimeKind,
    opts: { track?: boolean } = {},
  ): Promise<void> {
    const runtime = runtimeOverride ?? agent.runtime;
    const track = opts.track !== false;

    const busy = this.running.has(agent.id) || this.simulating.has(agent.id);
    // The demo's ambient activity never interrupts a hand-off someone is waiting on.
    if (!track && busy) return;
    if (track && busy) {
      const queue = this.queues.get(agent.id) ?? [];
      queue.push({ title: taskTitle, prompt: taskPrompt, runtime });
      this.queues.set(agent.id, queue);
      if (agent.handoff) agent.handoff.queued = queue.length;
      this.emit(agent, runtime, 'notification', agent.state, `Queued for ${RUNTIME_LABEL[runtime]} after the current run: ${taskTitle}`);
      return;
    }

    agent.runtime = runtime;
    agent.currentTask = taskTitle;
    agent.state = 'working';
    agent.statusDetail = `${runtime}: ${taskTitle}`;

    const previous = agent.handoff;
    if (track) {
      agent.handoff = {
        seq: (previous?.seq ?? 0) + 1,
        runtime,
        status: 'running',
        title: taskTitle,
        step: 'Starting',
        summary: null,
        prUrl: null,
        // A follow-up to the same runtime continues its session.
        sessionId: previous?.runtime === runtime ? previous.sessionId : null,
        queued: this.queues.get(agent.id)?.length ?? 0,
        startedAt: Date.now(),
        finishedAt: null,
        simulated: this.demo,
      };
    }

    this.emit(agent, runtime, 'task_dispatched', 'working', `Dispatched to ${runtime}: ${taskTitle}`, 'sit_type');

    if (this.demo) {
      this.runSimulatedTask(agent, runtime, taskTitle, track);
      return;
    }

    if (runtime === 'ollama') {
      const st = await isOllamaAvailable();
      if (!st.available) return this.finish(agent, runtime, { ok: false, sessionId: null, summary: '', prUrl: null }, 'saved');
      try {
        const { summary } = await runOllamaCodingTask(agent, taskPrompt, this.onEvent, { model: st.model ?? agent.model });
        return this.finish(agent, runtime, { ok: true, sessionId: null, summary, prUrl: null });
      } catch (err) {
        return this.finish(agent, runtime, { ok: false, sessionId: null, summary: err instanceof Error ? err.message : String(err), prUrl: null });
      }
    }

    if (!isHandoffRuntime(runtime) || !handoffCommand(runtime)) {
      return this.finish(agent, runtime, { ok: false, sessionId: null, summary: '', prUrl: null }, 'saved');
    }

    let cwd = agent.repo.localPath;
    try {
      if (!cwd) {
        await ensureClone(agent.repoId);
        cwd = mainDir(agent.repoId);
      }
    } catch (err) {
      return this.finish(agent, runtime, {
        ok: false,
        sessionId: null,
        summary: `Couldn't get a copy of ${agent.repo.name}: ${err instanceof Error ? err.message : String(err)}`,
        prUrl: null,
      });
    }

    let lastStepAt = 0;
    const run = runHandoff({
      runtime,
      cwd,
      prompt: taskPrompt,
      sessionId: agent.handoff?.sessionId ?? null,
      onStep: (step) => {
        if (agent.handoff) agent.handoff.step = step;
        const now = Date.now();
        if (now - lastStepAt < STEP_EVERY_MS) return;
        lastStepAt = now;
        this.emit(agent, runtime, 'tool_start', 'working', `${RUNTIME_LABEL[runtime]}: ${step}`, 'sit_type', step);
      },
    });
    this.running.set(agent.id, run);
    const result = await run.done;
    if (this.running.get(agent.id) === run) this.running.delete(agent.id);
    this.finish(agent, runtime, result);
  }

  /** Ends a hand-off: records the outcome on the agent and in the notes, then starts the next queued follow-up. */
  private finish(agent: RepoAgent, runtime: RuntimeKind, result: HandoffResult, status?: 'saved') {
    const label = RUNTIME_LABEL[runtime];
    const h = agent.handoff;
    const final = status ?? (result.ok ? 'done' : 'failed');
    const summary =
      final === 'saved'
        ? `${label} isn't installed on the office's computer, so I saved this in the repo's notes for the next session.`
        : result.summary;
    if (h) {
      h.status = final;
      h.summary = summary;
      h.prUrl = result.prUrl;
      if (result.sessionId) h.sessionId = result.sessionId;
      h.step = final === 'done' ? 'Finished' : final === 'saved' ? 'Saved for later' : 'Stopped';
      h.finishedAt = Date.now();
      this.onHandoffEnded(agent, h);
    }
    agent.currentTask = null;
    if (final === 'done') this.emit(agent, runtime, 'task_completed', 'idle', `${label} finished: ${summary}`, 'dance');
    else this.emit(agent, runtime, 'notification', 'idle', `${label}: ${summary}`, 'idle');

    const next = this.queues.get(agent.id)?.shift();
    if (next) {
      if (agent.handoff) agent.handoff.queued = this.queues.get(agent.id)?.length ?? 0;
      void this.dispatchTask(agent, next.title, next.prompt, next.runtime);
    }
  }

  private emit(
    agent: RepoAgent,
    runtime: RuntimeKind,
    type: AgentEvent['type'],
    state: AgentEvent['state'],
    detail: string,
    anim?: AgentEvent['anim'],
    tool?: string,
  ) {
    this.onEvent({
      id: `bridge-${seq++}`,
      timestamp: Date.now(),
      agentId: agent.id,
      repoId: agent.repoId,
      runtime,
      type,
      state,
      anim,
      tool,
      detail,
    });
  }

  private runSimulatedTask(agent: RepoAgent, runtime: RuntimeKind, taskTitle: string, track: boolean) {
    const existing = this.activeTimers.get(agent.id) ?? [];
    for (const t of existing) clearTimeout(t);
    const label = RUNTIME_LABEL[runtime];
    if (track) this.simulating.add(agent.id);
    const steps: Array<{ delayMs: number; tool: string; detail: string }> = [
      { delayMs: 2200, tool: 'read', detail: `Reading ${agent.repo.name}'s notes and recent commits` },
      { delayMs: 5200, tool: 'edit_file', detail: `Editing files for "${taskTitle}"` },
      { delayMs: 8800, tool: 'run_tests', detail: `Running the tests on ${agent.repo.activeBranch}` },
    ];
    const timers = steps.map((step) =>
      setTimeout(() => {
        if (track && agent.handoff) agent.handoff.step = step.detail;
        this.emit(agent, runtime, 'tool_start', 'working', `${label}: ${step.detail}`, 'sit_type', step.tool);
      }, step.delayMs),
    );
    timers.push(
      setTimeout(() => {
        this.activeTimers.delete(agent.id);
        this.simulating.delete(agent.id);
        if (!track) {
          this.emit(agent, runtime, 'task_completed', 'idle', `Completed "${taskTitle}"`, 'dance');
          return;
        }
        const pr = 100 + (agent.repo.openPrs.length + seq) % 400;
        this.finish(agent, runtime, {
          ok: true,
          sessionId: agent.handoff?.sessionId ?? `demo-${agent.id}`,
          summary: `This is the demo, so nothing really ran. ${label} would have worked on "${taskTitle}", run the tests, and opened pull request ${pr}.`,
          prUrl: `${agent.repo.url}/pull/${pr}`,
        });
      }, 12_200),
    );
    this.activeTimers.set(agent.id, timers);
  }
}
