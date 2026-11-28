// Two-way hand-off from a voice chat to a real coding CLI: Claude Code (`claude -p`), Codex (`codex exec`) or
// Antigravity (`agy -p`). Each run starts (or resumes, for follow-ups) a headless session in the repo's checkout,
// reports its steps as it works, and ends with a short summary and any PR link for the voice agent to read out.
//
// The command lines and output parsing are pure, for tests; `runHandoff` is the only part that spawns.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RuntimeKind } from '../../shared/hqTypes.ts';
import { commandFor, resolveCommand } from '../clis.ts';
import { killTree } from '../deps.ts';

/** The runtimes that can take a hand-off headlessly. */
export type HandoffRuntime = Extract<RuntimeKind, 'claude' | 'codex' | 'antigravity'>;

export const isHandoffRuntime = (r: RuntimeKind): r is HandoffRuntime =>
  r === 'claude' || r === 'codex' || r === 'antigravity';

export const RUNTIME_LABEL: Record<RuntimeKind, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
  ollama: 'Ollama',
};

/** Appended to every hand-off so the result can be spoken back in the voice chat. */
export const SUMMARY_REQUEST =
  'When you finish, end your reply with two or three plain sentences for a voice summary: what you changed, how you checked it, and the pull request link if you opened one. No markdown in that summary.';

/** Claude Code may edit files and run these read-only/test commands without asking; anything else is refused. */
export const CLAUDE_ALLOWED_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'Edit',
  'Write',
  'Bash(git status:*)',
  'Bash(git diff:*)',
  'Bash(git log:*)',
  'Bash(npm test:*)',
  'Bash(npm run:*)',
];

/** A CLI's command line for one hand-off turn (pure). `outFile` is Codex's last-message file. */
export function handoffArgs(
  runtime: HandoffRuntime,
  prompt: string,
  sessionId: string | null,
  outFile: string,
): string[] {
  switch (runtime) {
    case 'claude':
      return [
        '-p',
        prompt,
        '--output-format',
        'stream-json',
        '--verbose',
        '--permission-mode',
        process.env.STACKHOUSE_CLAUDE_PERMISSION_MODE || 'acceptEdits',
        '--allowedTools',
        ...CLAUDE_ALLOWED_TOOLS,
        ...(sessionId ? ['--resume', sessionId] : []),
      ];
    case 'codex': {
      // `--full-auto` is gone in current Codex; this is its replacement: sandboxed writes, auto-reviewed approvals.
      const flags = ['--json', '-o', outFile, '-s', 'workspace-write', '--approve-for-me', '--skip-git-repo-check'];
      return sessionId ? ['exec', 'resume', ...flags, sessionId, prompt] : ['exec', ...flags, prompt];
    }
    case 'antigravity':
      return [
        '-p',
        prompt,
        '--output-format',
        'stream-json',
        '--mode',
        'accept-edits',
        ...(sessionId ? ['--conversation', sessionId] : []),
      ];
  }
}

/** What one line of a CLI's streamed JSON tells us. */
export interface HandoffLine {
  sessionId?: string;
  /** A tool or step it started, for the live status ("Editing src/app.ts"). */
  step?: string;
  /** Assistant prose so far; the last one is the summary when there's no explicit result. */
  text?: string;
  /** The final answer, when the CLI reports one. */
  result?: string;
  isError?: boolean;
}

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);

function describeTool(name: string, input: Record<string, unknown> | null): string {
  const file = str(input?.file_path) ?? str(input?.path) ?? str(input?.filePath);
  const cmd = str(input?.command) ?? str(input?.cmd);
  const base = file ? path.basename(file) : undefined;
  if (/^(edit|write|multiedit|apply_patch|replace)/i.test(name)) return base ? `Editing ${base}` : 'Editing files';
  if (/^(read|view|open)/i.test(name)) return base ? `Reading ${base}` : 'Reading files';
  if (/grep|glob|search|find|list/i.test(name)) return 'Searching the code';
  if (/bash|shell|command|exec|terminal/i.test(name)) return cmd ? `Running ${cmd.split(/\s+/).slice(0, 3).join(' ')}` : 'Running a command';
  return `Using ${name}`;
}

/** Parses one line of `claude -p --output-format stream-json`. */
export function parseClaudeLine(line: string): HandoffLine | null {
  let msg: Record<string, unknown> | null;
  try {
    msg = asRecord(JSON.parse(line));
  } catch {
    return null;
  }
  if (!msg) return null;
  const out: HandoffLine = {};
  const sid = str(msg.session_id);
  if (sid) out.sessionId = sid;
  if (msg.type === 'result') {
    out.result = str(msg.result) ?? '';
    out.isError = msg.is_error === true || (typeof msg.subtype === 'string' && msg.subtype !== 'success');
  } else if (msg.type === 'assistant') {
    const content = asRecord(msg.message)?.content;
    if (Array.isArray(content)) {
      for (const block of content.map(asRecord)) {
        if (block?.type === 'tool_use' && typeof block.name === 'string') out.step = describeTool(block.name, asRecord(block.input));
        if (block?.type === 'text' && str(block.text)) out.text = String(block.text);
      }
    }
  }
  return out;
}

/** Parses one line of `codex exec --json`. Only the thread id and steps matter: the summary comes from `-o`. */
export function parseCodexLine(line: string): HandoffLine | null {
  let msg: Record<string, unknown> | null;
  try {
    msg = asRecord(JSON.parse(line));
  } catch {
    return null;
  }
  if (!msg) return null;
  const out: HandoffLine = {};
  const sid = str(msg.thread_id) ?? str(msg.session_id) ?? str(msg.conversation_id);
  if (sid) out.sessionId = sid;
  const item = asRecord(msg.item);
  if (item && typeof msg.type === 'string' && msg.type.startsWith('item.')) {
    const kind = String(item.type ?? item.item_type ?? '');
    if (kind === 'command_execution') out.step = describeTool('shell', { command: item.command });
    else if (kind === 'file_change') {
      const changes = Array.isArray(item.changes) ? item.changes.map(asRecord) : [];
      out.step = describeTool('apply_patch', { path: changes[0]?.path });
    } else if (kind === 'agent_message' && str(item.text)) out.text = String(item.text);
  }
  if (msg.type === 'turn.failed' || msg.type === 'error') out.isError = true;
  return out;
}

/** Parses one line of `agy -p --output-format stream-json` (read defensively: Claude-style events, or flat ones). */
export function parseAgyLine(line: string): HandoffLine | null {
  const claudeStyle = parseClaudeLine(line);
  if (claudeStyle && (claudeStyle.result !== undefined || claudeStyle.step || claudeStyle.text)) {
    const msg = asRecord(JSON.parse(line));
    claudeStyle.sessionId ??= str(msg?.conversation_id) ?? str(msg?.conversationId);
    return claudeStyle;
  }
  let msg: Record<string, unknown> | null;
  try {
    msg = asRecord(JSON.parse(line));
  } catch {
    return null;
  }
  if (!msg) return null;
  const out: HandoffLine = {};
  const sid = str(msg.conversation_id) ?? str(msg.conversationId) ?? str(msg.session_id) ?? str(msg.sessionId);
  if (sid) out.sessionId = sid;
  const tool = str(msg.tool) ?? str(msg.tool_name) ?? str(msg.toolName);
  if (tool) out.step = describeTool(tool, asRecord(msg.input) ?? asRecord(msg.args) ?? msg);
  const kind = String(msg.type ?? msg.kind ?? '').toLowerCase();
  const text = str(msg.result) ?? str(msg.text) ?? str(msg.content);
  if (kind === 'result' || kind === 'final' || kind === 'done') {
    out.result = text ?? '';
    out.isError = msg.is_error === true || msg.error !== undefined;
  } else if (text && !tool) out.text = text;
  return out;
}

const PR_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;

/** The first GitHub pull request link in a CLI's answer, if it opened one. */
export const extractPrUrl = (text: string): string | null => text.match(PR_URL)?.[0] ?? null;

/** The spoken summary: the tail of the final answer (where the summary was asked for), without markdown, ≤ 600 chars. */
export function spokenSummary(text: string, max = 600): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_#`>]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= max) return plain;
  const tail = plain.slice(-max);
  const start = tail.search(/[.!?]\s+[A-Z]/);
  return (start >= 0 ? tail.slice(start + 1) : tail).trim();
}

/** Where a runtime's CLI lives on this machine, or null when it isn't installed. */
export function handoffCommand(runtime: HandoffRuntime): { file: string; args: string[] } | null {
  if (runtime === 'antigravity') {
    const found = resolveCommand('agy');
    return found ? { file: found, args: [] } : null;
  }
  return commandFor(runtime);
}

export interface HandoffResult {
  ok: boolean;
  sessionId: string | null;
  summary: string;
  prUrl: string | null;
}

export interface RunningHandoff {
  done: Promise<HandoffResult>;
  stop(): void;
}

/** Starts one hand-off turn. `onStep` gets short status lines while it works. */
export function runHandoff(opts: {
  runtime: HandoffRuntime;
  cwd: string;
  prompt: string;
  sessionId: string | null;
  onStep: (step: string) => void;
}): RunningHandoff {
  const cmd = handoffCommand(opts.runtime);
  if (!cmd) {
    return {
      done: Promise.resolve({ ok: false, sessionId: opts.sessionId, summary: `${RUNTIME_LABEL[opts.runtime]} isn't installed here.`, prUrl: null }),
      stop() {},
    };
  }
  const outFile = path.join(os.tmpdir(), `stackhouse-codex-${process.pid}-${Date.now()}.txt`);
  const prompt = `${opts.prompt}\n\n${SUMMARY_REQUEST}`;
  const parse = opts.runtime === 'claude' ? parseClaudeLine : opts.runtime === 'codex' ? parseCodexLine : parseAgyLine;

  const env = { ...process.env };
  delete env.CLAUDECODE;
  const child = spawn(cmd.file, [...cmd.args, ...handoffArgs(opts.runtime, prompt, opts.sessionId, outFile)], {
    cwd: opts.cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let sessionId = opts.sessionId;
  let lastText = '';
  let result: string | null = null;
  let failed = false;
  let stderr = '';
  let buf = '';

  const onLine = (line: string) => {
    const parsed = line.trim() ? parse(line.trim()) : null;
    if (!parsed) return;
    if (parsed.sessionId) sessionId = parsed.sessionId;
    if (parsed.step) opts.onStep(parsed.step);
    if (parsed.text) lastText = parsed.text;
    if (parsed.result !== undefined) result = parsed.result;
    if (parsed.isError) failed = true;
  };

  child.stdout?.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8');
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    lines.forEach(onLine);
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-2000);
  });

  const done = new Promise<HandoffResult>((resolve) => {
    child.on('error', (err) => resolve({ ok: false, sessionId, summary: `Couldn't start ${RUNTIME_LABEL[opts.runtime]}: ${err.message}`, prUrl: null }));
    child.on('close', async (code) => {
      if (buf.trim()) onLine(buf);
      let finalText = result ?? lastText;
      if (opts.runtime === 'codex') {
        finalText = (await fs.readFile(outFile, 'utf8').catch(() => '')) || finalText;
        await fs.rm(outFile, { force: true }).catch(() => undefined);
      }
      const ok = code === 0 && !failed;
      const lastErr = stderr.trim().split(/\r?\n/).pop() ?? '';
      const summary = spokenSummary(finalText) || (ok ? 'Finished, with nothing to report.' : `Stopped with an error${lastErr ? `: ${lastErr.slice(0, 200)}` : ''}.`);
      resolve({ ok, sessionId, summary, prUrl: extractPrUrl(finalText) });
    });
  });

  return {
    done,
    stop() {
      void killTree(child);
    },
  };
}
