// Local Open-Source Coding Worker Adapter (Gemma / Qwen / Llama via Ollama OpenAI-compatible API).
// Calls `http://localhost:11434/v1/chat/completions` to plan and draft repo engineering changes locally.

import type { AgentEvent, RepoAgent } from '../../shared/hqTypes.ts';
import { checkNanoServerStatus } from '../ai/nano/nanoEngine.ts';

const OLLAMA_V1_URL = (process.env.OLLAMA_OPENAI_URL || 'http://127.0.0.1:11434/v1').replace(/\/+$/, '');
let seq = 1;

export async function isOllamaAvailable(): Promise<{ available: boolean; model: string | null }> {
  const st = await checkNanoServerStatus(false);
  return { available: st.available, model: st.model };
}

export async function runOllamaCodingTask(
  agent: RepoAgent,
  taskPrompt: string,
  emit: (ev: AgentEvent) => void,
  opts: { baseUrl?: string; model?: string } = {},
): Promise<{ summary: string }> {
  const baseUrl = (opts.baseUrl || OLLAMA_V1_URL).replace(/\/+$/, '');
  const model = opts.model || agent.model || 'gemma3:4b';

  emit({
    id: `ollama-${seq++}`,
    timestamp: Date.now(),
    agentId: agent.id,
    repoId: agent.repoId,
    runtime: 'ollama',
    type: 'task_dispatched',
    state: 'thinking',
    anim: 'sit_type',
    detail: `Local ${model} analyzing ${agent.repo.name}`,
  });

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 512,
      messages: [
        {
          role: 'system',
          content: `You are an autonomous local coding worker for repository ${agent.repoId} (${agent.repo.language}, branch ${agent.repo.activeBranch}). Provide a concise concrete patch plan and key code edits.`,
        },
        { role: 'user', content: taskPrompt },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`Ollama endpoint ${baseUrl} returned ${res.status}`);
  }

  emit({
    id: `ollama-${seq++}`,
    timestamp: Date.now(),
    agentId: agent.id,
    repoId: agent.repoId,
    runtime: 'ollama',
    type: 'tool_start',
    state: 'working',
    anim: 'sit_type',
    tool: 'patch_generator',
    detail: `${model} drafting code edits for ${agent.repo.name}`,
  });

  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const summary = (json.choices?.[0]?.message?.content ?? 'Patch plan drafted.').trim();

  emit({
    id: `ollama-${seq++}`,
    timestamp: Date.now(),
    agentId: agent.id,
    repoId: agent.repoId,
    runtime: 'ollama',
    type: 'task_completed',
    state: 'idle',
    anim: 'idle',
    detail: `Local ${model} finished: ${summary.split('\n')[0].slice(0, 72)}`,
  });

  return { summary };
}
