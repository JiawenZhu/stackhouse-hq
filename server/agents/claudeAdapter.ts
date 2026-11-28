// Claude Code multi-runtime adapter: normalizes lifecycle hooks (PreToolUse, PostToolUse,
// Notification, Stop) into unified AgentEvents and runs tasks via CLI worktrees (or demo sim).

import { spawn } from 'node:child_process';
import type { AgentEvent, AgentState, RepoAgent } from '../../shared/hqTypes.ts';
import { commandFor } from '../clis.ts';
import { ensureClone, mainDir } from '../workspace.ts';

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

/** Run a coding task through the Claude Code CLI in the agent's local repo / worktree. */
export async function runClaudeTask(
  agent: RepoAgent,
  taskPrompt: string,
  emit: (ev: AgentEvent) => void,
): Promise<void> {
  const cmd = commandFor('claude');
  if (!cmd) throw new Error('Claude Code CLI not installed on this machine');

  let cwd = agent.repo.localPath;
  if (!cwd) {
    await ensureClone(agent.repoId);
    cwd = mainDir(agent.repoId);
  }

  emit({
    id: `claude-${seq++}`,
    timestamp: Date.now(),
    agentId: agent.id,
    repoId: agent.repoId,
    runtime: 'claude',
    type: 'task_dispatched',
    state: 'working',
    anim: 'sit_type',
    detail: `Launching Claude Code in ${cwd}`,
  });

  const env = { ...process.env };
  delete env.CLAUDECODE;

  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      cmd.file,
      [...cmd.args, '-p', taskPrompt, '--output-format', 'stream-json', '--verbose'],
      { cwd, env, windowsHide: true },
    );

    let buf = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed) as { type?: string; subtype?: string; tool_name?: string };
          if (msg.type === 'assistant') {
            emit({
              id: `claude-${seq++}`,
              timestamp: Date.now(),
              agentId: agent.id,
              repoId: agent.repoId,
              runtime: 'claude',
              type: 'state_change',
              state: 'thinking',
              anim: 'sit_type',
              detail: 'Claude Code drafting changes',
            });
          } else if (msg.tool_name) {
            emit({
              id: `claude-${seq++}`,
              timestamp: Date.now(),
              agentId: agent.id,
              repoId: agent.repoId,
              runtime: 'claude',
              type: 'tool_start',
              state: 'working',
              anim: 'sit_type',
              tool: msg.tool_name,
              detail: `Claude Code using ${msg.tool_name}`,
            });
          }
        } catch {
          // non-JSON output line
        }
      }
    });

    child.on('error', reject);
    child.on('close', (code) => {
      emit({
        id: `claude-${seq++}`,
        timestamp: Date.now(),
        agentId: agent.id,
        repoId: agent.repoId,
        runtime: 'claude',
        type: 'task_completed',
        state: 'idle',
        anim: 'idle',
        detail: code === 0 ? 'Claude Code task completed' : `Claude Code exited with code ${code}`,
      });
      resolve();
    });
  });
}
