// Codex (CLI / App) adapter: normalizes Codex hook / notify payloads and launches
// Codex CLI tasks in the target repo workspace.

import type { AgentEvent, AgentState, RepoAgent } from '../../shared/hqTypes.ts';
import { commandFor } from '../clis.ts';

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
