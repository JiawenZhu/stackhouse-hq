import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../shared/hqTypes.ts';
import { assignReposToTower, buildDemoRepos } from '../github/repoSync.ts';
import { AntigravityTranscriptTailer } from './antigravityAdapter.ts';
import { normalizeClaudeHook } from './claudeAdapter.ts';
import { normalizeCodexHook } from './codexAdapter.ts';
import { runOllamaCodingTask } from './ollamaAdapter.ts';
import { RuntimeBridge } from './runtimeBridge.ts';

let ollamaServer: http.Server;
let ollamaUrl = '';

beforeAll(async () => {
  ollamaServer = http.createServer((req, res) => {
    if (req.url === '/v1/chat/completions' && req.method === 'POST') {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [{ message: { content: 'Patched cookie SameSite check and added regression test.' } }],
        }),
      );
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((resolve) => ollamaServer.listen(0, '127.0.0.1', resolve));
  const addr = ollamaServer.address();
  if (addr && typeof addr === 'object') ollamaUrl = `http://127.0.0.1:${addr.port}/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => ollamaServer.close(() => resolve()));
});

describe('Multi-Runtime Coding Bridge (Claude, Codex, Antigravity EOF tailer, Ollama)', () => {
  const { agents } = assignReposToTower(buildDemoRepos().slice(0, 4));
  const agent = agents[0];

  it('normalizes Claude Code lifecycle hooks into unified AgentEvents', () => {
    const pre = normalizeClaudeHook(agent, { hook_event_name: 'PreToolUse', tool_name: 'Edit' });
    expect(pre.state).toBe('working');
    expect(pre.tool).toBe('Edit');

    const post = normalizeClaudeHook(agent, { hook_event_name: 'PostToolUse', tool_name: 'Edit' });
    expect(post.state).toBe('thinking');

    const notif = normalizeClaudeHook(agent, { hook_event_name: 'Notification', message: 'Waiting for approval to push' });
    expect(notif.state).toBe('waiting_approval');

    const stop = normalizeClaudeHook(agent, { hook_event_name: 'Stop' });
    expect(stop.state).toBe('idle');
    expect(stop.type).toBe('task_completed');
  });

  it('normalizes Codex hooks into unified AgentEvents', () => {
    const execEv = normalizeCodexHook(agent, { type: 'PreToolUse', tool: 'shell' });
    expect(execEv.state).toBe('working');
    const doneEv = normalizeCodexHook(agent, { type: 'agent-turn-complete', summary: 'Done' });
    expect(doneEv.state).toBe('idle');
  });

  it('tails Antigravity JSONL transcripts strictly from EOF so historical logs cause zero ghost events', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-tailer-test-'));
    const convDir = path.join(tmpDir, 'conv-123');
    await fs.mkdir(convDir, { recursive: true });
    const file = path.join(convDir, 'transcript.jsonl');

    // Write pre-existing historical log lines BEFORE starting the tailer
    await fs.writeFile(
      file,
      `${JSON.stringify({ role: 'tool', toolName: 'run_command', text: 'careervivid old build' })}\n`,
      'utf8',
    );

    const emitted: AgentEvent[] = [];
    const tailer = new AntigravityTranscriptTailer({ roots: [tmpDir] });
    await tailer.initializeToEof();

    // First poll with no new lines -> ZERO ghost activity!
    const ghostCount = await tailer.pollOnce(agents, (ev) => emitted.push(ev));
    expect(ghostCount).toBe(0);
    expect(emitted).toHaveLength(0);

    // Append a fresh live line -> emits normalized working event matched to careervivid!
    await fs.appendFile(
      file,
      `${JSON.stringify({ role: 'tool', toolName: 'edit_file', path: '/dev/careervivid/src/auth.ts' })}\n`,
      'utf8',
    );
    const liveCount = await tailer.pollOnce(agents, (ev) => emitted.push(ev));
    expect(liveCount).toBe(1);
    expect(emitted[0].runtime).toBe('antigravity');
    expect(emitted[0].state).toBe('working');
    expect(emitted[0].repoId).toBe('JiawenZhu/careervivid');

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('executes local OpenAI-compatible Ollama coding task and emits normalized lifecycle events', async () => {
    const emitted: AgentEvent[] = [];
    const res = await runOllamaCodingTask(agent, 'Fix Safari auth cookie', (ev) => emitted.push(ev), {
      baseUrl: ollamaUrl,
      model: 'gemma3:4b',
    });
    expect(res.summary).toContain('SameSite');
    expect(emitted.map((e) => e.state)).toEqual(['thinking', 'working', 'idle']);
  });

  it('dispatches demo tasks through RuntimeBridge cleanly', async () => {
    const emitted: AgentEvent[] = [];
    const bridge = new RuntimeBridge(true, () => agents, (ev) => emitted.push(ev));
    await bridge.dispatchTask(agent, 'Fix auth bug', 'Fix auth bug in careervivid', 'claude');
    expect(agent.state).toBe('working');
    expect(emitted.some((e) => e.type === 'task_dispatched')).toBe(true);
    bridge.stop();
  });
});
