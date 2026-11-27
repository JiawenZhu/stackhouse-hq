// Antigravity Read-Only JSONL Transcript Tailer.
// Tails `~/.gemini/antigravity-ide/brain/**/transcript.jsonl` (and `~/.gemini/antigravity/brain/**`)
// strictly starting from EOF on startup so historical logs NEVER trigger ghost activity.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AgentEvent, AgentState, RepoAgent } from '../../shared/hqTypes.ts';

let seq = 1;

export interface AntigravityTailerOptions {
  roots?: string[];
  pollIntervalMs?: number;
}

/** Recursively locate `transcript.jsonl` files up to depth 4 without throwing on missing roots. */
async function discoverTranscripts(root: string, depth = 0): Promise<string[]> {
  if (depth > 4) return [];
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const e of entries) {
    const full = path.join(root, e.name);
    if (e.isFile() && e.name === 'transcript.jsonl') {
      found.push(full);
    } else if (e.isDirectory() && (e.name === '.system_generated' || e.name === 'logs' || !e.name.startsWith('.'))) {
      const nested = await discoverTranscripts(full, depth + 1);
      found.push(...nested);
    }
  }
  return found;
}

/** Parse one newly appended JSONL transcript line into a normalized state transition. */
export function parseTranscriptLine(line: string): {
  state: AgentState;
  tool?: string;
  detail: string;
  hintText: string;
} | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    const raw = trimmed.toLowerCase();
    const role = String(obj.role || obj.type || obj.kind || '').toLowerCase();
    const tool =
      typeof obj.tool === 'string'
        ? obj.tool
        : typeof obj.toolName === 'string'
          ? obj.toolName
          : typeof obj.name === 'string' && role.includes('tool')
            ? obj.name
            : undefined;

    if (tool || raw.includes('tool_call') || raw.includes('functioncall')) {
      return {
        state: 'working',
        tool: tool || 'tool_call',
        detail: `Antigravity executing ${tool || 'tool'}`,
        hintText: raw,
      };
    }
    if (raw.includes('waiting_approval') || raw.includes('requestfeedback') || raw.includes('ask_question')) {
      return {
        state: 'waiting_approval',
        detail: 'Antigravity awaiting user input',
        hintText: raw,
      };
    }
    if (role.includes('thought') || raw.includes('"thinking"')) {
      return {
        state: 'thinking',
        detail: 'Antigravity reasoning',
        hintText: raw,
      };
    }
    if (role === 'assistant' || role === 'model' || raw.includes('turn_complete') || raw.includes('goal_complete')) {
      return {
        state: 'idle',
        detail: 'Antigravity finished response turn',
        hintText: raw,
      };
    }
    return {
      state: 'thinking',
      detail: 'Antigravity active session update',
      hintText: raw,
    };
  } catch {
    return null;
  }
}

export class AntigravityTranscriptTailer {
  private roots: string[];
  private offsets = new Map<string, number>();
  private partials = new Map<string, string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private initialized = false;
  private pollIntervalMs: number;

  constructor(opts: AntigravityTailerOptions = {}) {
    const home = os.homedir();
    this.roots = opts.roots ?? [
      path.join(home, '.gemini', 'antigravity-ide', 'brain'),
      path.join(home, '.gemini', 'antigravity', 'brain'),
    ];
    this.pollIntervalMs = opts.pollIntervalMs ?? 2500;
  }

  /** Seed offsets to EOF for all pre-existing transcript files (read-only, zero ghost events). */
  async initializeToEof(): Promise<number> {
    let count = 0;
    for (const root of this.roots) {
      const files = await discoverTranscripts(root);
      for (const file of files) {
        try {
          const st = await fs.stat(file);
          this.offsets.set(file, st.size);
          count += 1;
        } catch {
          // ignore race
        }
      }
    }
    this.initialized = true;
    return count;
  }

  /** Poll all transcripts once for newly appended bytes past EOF and emit normalized AgentEvents. */
  async pollOnce(agents: RepoAgent[], emit: (ev: AgentEvent) => void): Promise<number> {
    if (!this.initialized) {
      await this.initializeToEof();
      return 0;
    }

    let emitted = 0;
    for (const root of this.roots) {
      const files = await discoverTranscripts(root);
      for (const file of files) {
        let st;
        try {
          st = await fs.stat(file);
        } catch {
          continue;
        }
        if (!this.offsets.has(file)) {
          // Brand-new file discovered after boot: start reading from byte 0 if small, else EOF
          this.offsets.set(file, st.size > 4096 ? st.size : 0);
        }
        const prevOffset = this.offsets.get(file)!;
        if (st.size <= prevOffset) {
          if (st.size < prevOffset) this.offsets.set(file, st.size); // truncated/rotated
          continue;
        }

        // Read strictly the newly appended byte slice (read-only)
        let fh: fs.FileHandle | null = null;
        try {
          fh = await fs.open(file, 'r');
          const len = Math.min(st.size - prevOffset, 128 * 1024);
          const buf = Buffer.alloc(len);
          await fh.read(buf, 0, len, prevOffset);
          this.offsets.set(file, prevOffset + len);

          const text = (this.partials.get(file) ?? '') + buf.toString('utf8');
          const lines = text.split('\n');
          this.partials.set(file, lines.pop() ?? '');

          for (const line of lines) {
            const parsed = parseTranscriptLine(line);
            if (!parsed) continue;
            const target = this.matchAgent(agents, parsed.hintText);
            if (!target) continue;
            emit({
              id: `ag-${seq++}`,
              timestamp: Date.now(),
              agentId: target.id,
              repoId: target.repoId,
              runtime: 'antigravity',
              type: parsed.tool ? 'tool_start' : 'state_change',
              state: parsed.state,
              anim: parsed.state === 'idle' ? 'idle' : 'sit_type',
              tool: parsed.tool,
              detail: parsed.detail,
            });
            emitted += 1;
          }
        } catch {
          // ignore transient read errors
        } finally {
          await fh?.close().catch(() => undefined);
        }
      }
    }
    return emitted;
  }

  private matchAgent(agents: RepoAgent[], hintText: string): RepoAgent | undefined {
    // Prefer matching repo name or localPath directly mentioned in the transcript entry
    const byName = agents.find(
      (a) =>
        hintText.includes(a.repo.name.toLowerCase()) ||
        (a.repo.localPath && hintText.includes(path.basename(a.repo.localPath).toLowerCase())),
    );
    return byName ?? agents.find((a) => a.runtime === 'antigravity') ?? agents[0];
  }

  start(getAgents: () => RepoAgent[], emit: (ev: AgentEvent) => void) {
    if (this.timer) return;
    void this.initializeToEof().then(() => {
      this.timer = setInterval(() => {
        void this.pollOnce(getAgents(), emit);
      }, this.pollIntervalMs);
    });
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
