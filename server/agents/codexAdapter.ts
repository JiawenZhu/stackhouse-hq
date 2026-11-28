// Codex (CLI / App) adapter: normalizes Codex hook / notify payloads and launches
// Codex CLI tasks in the target repo workspace.

import { spawn } from 'node:child_process';
import type { AgentEvent, AgentState, RepoAgent } from '../../shared/hqTypes.ts';
import { commandFor } from '../clis.ts';
import { ensureClone, mainDir } from '../workspace.ts';

export interface CodexHookPayload {
  type?: string;
  event?: string;
  tool?: string;
  summary?: string;
}

let seq = 1;

export function normalizeCodexHook(agent: RepoAgent, payload: CodexHookPayload): AgentEvent {
  const evName = String(payload.type || payload.event || '').toLowerCase();
  let state: AgentState = 'working';
  let type: AgentEvent['type'] = 'state_change';
  let detail = payload.summary || 'Codex running';

  if (evName.includes('pretool') || evName.includes('exec')) {
    state = 'working';
    type = 'tool_start';
    detail = payload.tool ? `Codex executing ${payload.tool}` : 'Codex executing command';
  } else if (evName.includes('posttool')) {
    state = 'thinking';
    type = 'tool_end';
    detail = 'Codex reviewing command output';
  } else if (evName.includes('approval') || evName.includes('confirm')) {
    state = 'waiting_approval';
    type = 'notification';
    detail = payload.summary || 'Codex awaiting approval';
  } else if (evName.includes('complete') || evName.includes('stop') || evName.includes('interrupt')) {
    state = 'idle';
    type = 'task_completed';
    detail = payload.summary || 'Codex finished turn';
  }

  return {
    id: `codex-${seq++}`,
    timestamp: Date.now(),
    agentId: agent.id,
    repoId: agent.repoId,
    runtime: 'codex',
    type,
    state,
    anim: state === 'idle' ? 'idle' : 'sit_type',
    tool: payload.tool,
    detail,
  };
}

export function isCodexAvailable(): boolean {
  return commandFor('codex') !== null;
}

export async function runCodexTask(
  agent: RepoAgent,
  taskPrompt: string,
  emit: (ev: AgentEvent) => void,
): Promise<void> {
  const cmd = commandFor('codex');
  if (!cmd) throw new Error('Codex CLI not installed on this machine');

  let cwd = agent.repo.localPath;
  if (!cwd) {
    await ensureClone(agent.repoId);
    cwd = mainDir(agent.repoId);
  }

  emit({
    id: `codex-${seq++}`,
    timestamp: Date.now(),
    agentId: agent.id,
    repoId: agent.repoId,
    runtime: 'codex',
    type: 'task_dispatched',
    state: 'working',
    anim: 'sit_type',
    detail: `Launching Codex in ${cwd}`,
  });

  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd.file, [...cmd.args, 'exec', '--full-auto', taskPrompt], {
      cwd,
      windowsHide: true,
    });

    child.stdout?.on('data', (chunk: Buffer) => {
      const firstLine = chunk.toString('utf8').split(/\r?\n/).find((l) => l.trim());
      if (firstLine) {
        emit({
          id: `codex-${seq++}`,
          timestamp: Date.now(),
          agentId: agent.id,
          repoId: agent.repoId,
          runtime: 'codex',
          type: 'state_change',
          state: 'working',
          anim: 'sit_type',
          detail: firstLine.trim().slice(0, 96),
        });
      }
    });

    child.on('error', reject);
    child.on('close', (code) => {
      emit({
        id: `codex-${seq++}`,
        timestamp: Date.now(),
        agentId: agent.id,
        repoId: agent.repoId,
        runtime: 'codex',
        type: 'task_completed',
        state: 'idle',
        anim: 'idle',
        detail: code === 0 ? 'Codex finished coding task' : `Codex exited with code ${code}`,
      });
      resolve();
    });
  });
}
