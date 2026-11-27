// Claude Code multi-runtime adapter: normalizes lifecycle hooks (PreToolUse, PostToolUse,
// Notification, Stop) into unified AgentEvents and runs tasks via CLI worktrees (or demo sim).

import type { AgentEvent, AgentState, RepoAgent } from '../../shared/hqTypes.ts';
import { commandFor } from '../clis.ts';

export interface ClaudeHookPayload {
  hook_event_name?: string;
  event?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  message?: string;
  notification_type?: string;
}

let seq = 1;

/** Translate a Claude Code HTTP lifecycle hook payload into a normalized AgentEvent. */
export function normalizeClaudeHook(agent: RepoAgent, payload: ClaudeHookPayload): AgentEvent {
  const hook = String(payload.hook_event_name || payload.event || '').trim();
  const tool = payload.tool_name ? String(payload.tool_name) : undefined;
  let state: AgentState = agent.state;
  let type: AgentEvent['type'] = 'state_change';
  let detail = '';

  switch (hook) {
    case 'PreToolUse':
      state = 'working';
      type = 'tool_start';
      detail = tool ? `Claude Code running ${tool}` : 'Claude Code executing tool';
      break;
    case 'PostToolUse':
      state = 'thinking';
      type = 'tool_end';
      detail = tool ? `Completed ${tool}, analyzing output` : 'Analyzing tool result';
      break;
    case 'Notification': {
      const msg = String(payload.message || payload.notification_type || 'Needs review');
      state = /approval|permission|confirm|wait/i.test(msg) ? 'waiting_approval' : 'thinking';
      type = 'notification';
      detail = msg;
      break;
    }
    case 'Stop':
      state = 'idle';
      type = 'task_completed';
      detail = 'Claude Code finished turn';
      break;
    default:
      state = 'working';
      detail = hook ? `Claude hook: ${hook}` : 'Claude Code active';
      break;
  }

  return {
    id: `claude-${seq++}`,
    timestamp: Date.now(),
    agentId: agent.id,
    repoId: agent.repoId,
    runtime: 'claude',
    type,
    state,
    anim: state === 'idle' ? 'idle' : 'sit_type',
    tool,
    detail,
  };
}

export function isClaudeAvailable(): boolean {
  return commandFor('claude') !== null;
}
