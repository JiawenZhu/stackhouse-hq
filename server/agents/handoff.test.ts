import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, AgentHandoff, RepoAgent } from '../../shared/hqTypes.ts';
import { assignReposToTower, buildDemoRepos } from '../github/repoSync.ts';
import {
  extractPrUrl,
  handoffArgs,
  parseAgyLine,
  parseClaudeLine,
  parseCodexLine,
  spokenSummary,
} from './handoff.ts';
import { RuntimeBridge } from './runtimeBridge.ts';

describe('handoffArgs', () => {
  it('runs Claude Code headless with edits allowed, resuming a session for follow-ups', () => {
    const first = handoffArgs('claude', 'Fix #12', null, 'out.txt');
    expect(first.slice(0, 2)).toEqual(['-p', 'Fix #12']);
    expect(first).toContain('stream-json');
    expect(first[first.indexOf('--permission-mode') + 1]).toBe('acceptEdits');
    expect(first).not.toContain('--resume');
    const next = handoffArgs('claude', 'Also add a test', 'sess-1', 'out.txt');
    expect(next.slice(-2)).toEqual(['--resume', 'sess-1']);
  });

  it('uses current Codex flags (no --full-auto) and `exec resume <id> <prompt>`', () => {
    const first = handoffArgs('codex', 'Fix #12', null, 'last.txt');
    expect(first[0]).toBe('exec');
    expect(first).not.toContain('--full-auto');
    expect(first).toEqual(expect.arrayContaining(['--json', '-o', 'last.txt', '-s', 'workspace-write']));
    expect(first.at(-1)).toBe('Fix #12');
    const next = handoffArgs('codex', 'Follow-up', 'thread-9', 'last.txt');
    expect(next.slice(0, 2)).toEqual(['exec', 'resume']);
    expect(next.slice(-2)).toEqual(['thread-9', 'Follow-up']);
  });

  it('runs Antigravity through agy, continuing a conversation by id', () => {
    const first = handoffArgs('antigravity', 'Fix #12', null, 'x');
    expect(first).toEqual(['-p', 'Fix #12', '--output-format', 'stream-json', '--mode', 'accept-edits']);
    expect(handoffArgs('antigravity', 'More', 'conv-3', 'x').slice(-2)).toEqual(['--conversation', 'conv-3']);
  });
});

describe('parsing streamed output', () => {
  it('reads Claude Code: session, tool steps, text and the final result', () => {
    expect(parseClaudeLine(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's-1' }))).toEqual({ sessionId: 's-1' });
    const tool = parseClaudeLine(
      JSON.stringify({
        type: 'assistant',
        session_id: 's-1',
        message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/repo/src/auth.ts' } }] },
      }),
    );
    expect(tool?.step).toBe('Editing auth.ts');
    const bash = parseClaudeLine(
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test -- --run auth' } }] } }),
    );
    expect(bash?.step).toBe('Running npm test --');
    const result = parseClaudeLine(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Done.', session_id: 's-1' }));
    expect(result).toMatchObject({ result: 'Done.', isError: false, sessionId: 's-1' });
    expect(parseClaudeLine(JSON.stringify({ type: 'result', subtype: 'error_max_turns', result: '' }))?.isError).toBe(true);
    expect(parseClaudeLine('not json')).toBeNull();
  });

  it('reads Codex: thread id, commands, file changes and messages', () => {
    expect(parseCodexLine(JSON.stringify({ type: 'thread.started', thread_id: 't-7' }))?.sessionId).toBe('t-7');
    expect(parseCodexLine(JSON.stringify({ type: 'item.started', item: { type: 'command_execution', command: 'npm run typecheck' } }))?.step).toBe(
      'Running npm run typecheck',
    );
    expect(
      parseCodexLine(JSON.stringify({ type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'src/a.ts', kind: 'update' }] } }))?.step,
    ).toBe('Editing a.ts');
    expect(parseCodexLine(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'All good.' } }))?.text).toBe('All good.');
    expect(parseCodexLine(JSON.stringify({ type: 'turn.failed', error: { message: 'x' } }))?.isError).toBe(true);
  });

  it('reads Antigravity in either Claude-style or flat events', () => {
    expect(parseAgyLine(JSON.stringify({ type: 'result', result: 'Shipped.', conversation_id: 'c-1' }))).toMatchObject({
      result: 'Shipped.',
      sessionId: 'c-1',
    });
    expect(parseAgyLine(JSON.stringify({ type: 'tool', tool: 'run_command', input: { command: 'npm test' } }))?.step).toBe('Running npm test');
    expect(parseAgyLine(JSON.stringify({ conversationId: 'c-2', type: 'message', text: 'Looking at it' }))).toMatchObject({
      sessionId: 'c-2',
      text: 'Looking at it',
    });
  });
});

describe('results', () => {
  it('finds the pull request link', () => {
    expect(extractPrUrl('Opened https://github.com/acme/web/pull/42 for review.')).toBe('https://github.com/acme/web/pull/42');
    expect(extractPrUrl('No PR this time.')).toBeNull();
  });

  it('speaks the end of a long answer, without markdown', () => {
    expect(spokenSummary('**Fixed** the `auth` bug. See [PR](https://x).')).toBe('Fixed the auth bug. See PR.');
    const long = `${'Background detail. '.repeat(60)}Summary: I fixed the login race and the tests pass.`;
    const out = spokenSummary(long, 120);
    expect(out.length).toBeLessThanOrEqual(120);
    expect(out.endsWith('the tests pass.')).toBe(true);
  });
});

describe('RuntimeBridge hand-offs (demo)', () => {
  afterEach(() => vi.useRealTimers());

  it('reports progress, finishes with a summary, and resumes the session for a queued follow-up', async () => {
    vi.useFakeTimers();
    const { agents } = assignReposToTower(buildDemoRepos().slice(0, 2));
    const agent: RepoAgent = agents[0];
    const events: AgentEvent[] = [];
    const ended: AgentHandoff[] = [];
    const bridge = new RuntimeBridge(true, () => agents, (ev) => events.push(ev), (_a, h) => ended.push({ ...h }));

    await bridge.dispatchTask(agent, 'Fix login race', 'Fix it', 'codex');
    expect(agent.handoff).toMatchObject({ status: 'running', runtime: 'codex', seq: 1, simulated: true });

    vi.advanceTimersByTime(5300);
    expect(agent.handoff?.step).toMatch(/Editing files/);

    vi.advanceTimersByTime(7000);
    expect(agent.handoff).toMatchObject({ status: 'done', seq: 1 });
    expect(agent.handoff?.summary).toMatch(/demo/);
    expect(agent.handoff?.prUrl).toMatch(/\/pull\/\d+$/);
    expect(ended).toHaveLength(1);
    const session = agent.handoff?.sessionId;
    expect(session).toBeTruthy();
    expect(events.some((e) => e.type === 'task_completed')).toBe(true);

    // A follow-up to the same CLI continues its session.
    await bridge.dispatchTask(agent, 'Add a test', 'Add a test', 'codex');
    expect(agent.handoff).toMatchObject({ status: 'running', seq: 2, sessionId: session });
    bridge.stop();
  });

  it('queues a follow-up sent during a demo run instead of replacing it', async () => {
    vi.useFakeTimers();
    const { agents } = assignReposToTower(buildDemoRepos().slice(0, 2));
    const agent = agents[0];
    const ended: AgentHandoff[] = [];
    const bridge = new RuntimeBridge(true, () => agents, () => undefined, (_a, h) => ended.push({ ...h }));

    await bridge.dispatchTask(agent, 'First', 'First', 'claude');
    await bridge.dispatchTask(agent, 'Second', 'Second', 'claude');
    expect(agent.handoff).toMatchObject({ title: 'First', status: 'running', queued: 1 });

    // Ambient demo activity leaves the running hand-off alone.
    await bridge.dispatchTask(agent, 'Ambient', 'Ambient', undefined, { track: false });
    expect(agent.handoff?.title).toBe('First');

    vi.advanceTimersByTime(12_300);
    expect(ended.map((h) => h.title)).toEqual(['First']);
    expect(agent.handoff).toMatchObject({ title: 'Second', status: 'running', seq: 2 });

    vi.advanceTimersByTime(12_300);
    expect(ended.map((h) => h.title)).toEqual(['First', 'Second']);
    bridge.stop();
  });

  it("doesn't turn the demo's ambient activity into a hand-off", async () => {
    vi.useFakeTimers();
    const { agents } = assignReposToTower(buildDemoRepos().slice(0, 2));
    const agent = agents[1];
    const bridge = new RuntimeBridge(true, () => agents, () => undefined);
    await bridge.dispatchTask(agent, 'Tidy up', 'Tidy up', undefined, { track: false });
    expect(agent.handoff ?? null).toBeNull();
    bridge.stop();
  });
});
