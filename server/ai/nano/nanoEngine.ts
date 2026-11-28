// Server-side Nano LLM engine (dual role: conversational brain + lightweight ambient banter).
// Uses local open-source Ollama / OpenAI-compatible Nano endpoint when running, with an
// instant repo-grounded deterministic fallback so --demo and offline environments never break.

import type { NanoChatTurn, RepoAgent, RepoContext, RuntimeKind, VoiceTaskDispatch } from '../../../shared/hqTypes.ts';
import { RUNTIME_LABEL } from '../../../shared/runtimeNames.ts';
import {
  buildBanterPrompt,
  buildRepoSystemPrompt,
  detectCodeTaskIntent,
  extractUserNote,
  parseStructuredToolTag,
} from './promptBuilder.ts';

export interface NanoServerStatus {
  available: boolean;
  url: string;
  model: string | null;
  models: string[];
}

export interface NanoReplyResult {
  reply: string;
  source: 'ollama_nano' | 'local_grounded';
  model: string;
  dispatch: VoiceTaskDispatch;
}

const DEFAULT_OLLAMA_URL = (process.env.NANO_LLM_URL || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const PREFERRED_MODELS = ['gemma3:4b', 'gemma3:1b', 'gemma2:2b', 'gemma3', 'gemma2', 'gemma', 'qwen2.5:3b', 'llama3.2:3b'];

let cachedStatus: { at: number; status: NanoServerStatus } | null = null;

/** Probe local Ollama/OpenAI-compatible server for installed open-source models. */
export async function checkNanoServerStatus(force = false, baseUrl = DEFAULT_OLLAMA_URL): Promise<NanoServerStatus> {
  if (!force && cachedStatus && Date.now() - cachedStatus.at < 15_000 && cachedStatus.status.url === baseUrl) {
    return cachedStatus.status;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = (json.models ?? []).map((m) => String(m.name || '')).filter(Boolean);
    const chosen =
      process.env.NANO_LLM_MODEL ||
      PREFERRED_MODELS.find((pref) => models.some((m) => m.toLowerCase().startsWith(pref))) ||
      models[0] ||
      null;
    const status: NanoServerStatus = { available: Boolean(chosen), url: baseUrl, model: chosen, models };
    cachedStatus = { at: Date.now(), status };
    return status;
  } catch {
    const status: NanoServerStatus = { available: false, url: baseUrl, model: null, models: [] };
    cachedStatus = { at: Date.now(), status };
    return status;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Grounded local synthesizer when neither Chrome built-in Gemini Nano nor Ollama is active.
 * Speaks strictly from real RepoContext facts so demos and offline testing stay accurate.
 */
export function buildGroundedRepoReply(
  repo: RepoContext,
  agentName: string,
  runtime: RuntimeKind,
  userMessage: string,
  dispatch: VoiceTaskDispatch,
): string {
  const lower = userMessage.toLowerCase();

  if (dispatch.shouldDispatch) {
    return `Got it — I saved your notes for ${repo.name} into CONVERSATION_NOTES.md and handed it to ${RUNTIME_LABEL[runtime]} with ISSUES_LOG.md, to ${dispatch.taskTitle.charAt(0).toLowerCase()}${dispatch.taskTitle.slice(1)} on ${repo.activeBranch}. I'll tell you when it's done.`;
  }

  const noted = extractUserNote(userMessage);
  if (noted) {
    return `Noted! I recorded "${noted.summary}" in CONVERSATION_NOTES.md for ${runtime} to review alongside ISSUES_LOG.md. Say the word whenever you want me to hand off to the coding agent.`;
  }

  if (/\b(fixed|shipped|unfixed|status|update|progress|summary|present)\b/i.test(lower)) {
    const fixedText = repo.recentCommits[0]
      ? `Recently fixed: ${repo.recentCommits[0].message}.`
      : 'No recent fixes logged yet.';
    const unfixedText = repo.openIssues[0]
      ? `Still unfixed: ${repo.openIssues.length} open issue${repo.openIssues.length === 1 ? '' : 's'}, led by #${repo.openIssues[0].number}, ${repo.openIssues[0].title}.`
      : 'Zero unfixed issues right now.';
    return `Here's the ${repo.name} status from ISSUES_LOG.md. ${fixedText} ${unfixedText} Tell me any feedback or requirements to note down for ${runtime}.`;
  }

  if (/\b(pr|pull request|review|merge|ci|build|check)\b/i.test(lower)) {
    if (repo.openPrs.length > 0) {
      const top = repo.openPrs[0];
      return `We currently have ${repo.openPrs.length} open pull request${repo.openPrs.length === 1 ? '' : 's'} on ${repo.name}, led by PR #${top.number}, ${top.title}, with ${top.checks} checks. Overall CI is ${repo.ciStatus}.`;
    }
    return `There are no open pull requests on ${repo.name} right now, and CI on ${repo.activeBranch} is ${repo.ciStatus}.`;
  }

  if (/\b(issue|bug|backlog|todo|priority|broken)\b/i.test(lower)) {
    if (repo.openIssues.length > 0) {
      const list = repo.openIssues
        .slice(0, 2)
        .map((i) => `number ${i.number}, ${i.title}`)
        .join(' and ');
      return `We have ${repo.openIssues.length} open issue${repo.openIssues.length === 1 ? '' : 's'} in ${repo.name}. Top priorities are ${list}. Want me to start coding on one of them?`;
    }
    return `${repo.name} has zero open issues right now. Everything on ${repo.activeBranch} is clean.`;
  }

  if (/\b(commit|recent|change|history|latest|shipped|worked on)\b/i.test(lower)) {
    if (repo.recentCommits.length > 0) {
      const latest = repo.recentCommits[0];
      return `The latest commit on ${repo.activeBranch} is ${latest.sha.slice(0, 7)} by ${latest.author}: ${latest.message}. CI is currently ${repo.ciStatus}.`;
    }
    return `Branch ${repo.activeBranch} is synced with ${repo.defaultBranch} and CI is ${repo.ciStatus}.`;
  }

  if (/\b(structure|folder|file|architecture|stack|readme|overview|what does|about)\b/i.test(lower)) {
    const dirs = repo.directoryTree.slice(0, 4).join(', ');
    const summary = repo.readmeSummary ? repo.readmeSummary.split(/[.!?]/)[0] : repo.description;
    return `${repo.name} is written primarily in ${repo.language || 'TypeScript'}: ${summary}. Key directories include ${dirs || 'src and server'}.`;
  }

  const prSummary =
    repo.openPrs.length > 0
      ? `${repo.openPrs.length} open PR${repo.openPrs.length === 1 ? '' : 's'}`
      : 'no open PRs';
  const issueSummary =
    repo.openIssues.length > 0
      ? `${repo.openIssues.length} open issue${repo.openIssues.length === 1 ? '' : 's'}`
      : 'no open issues';
  return `Hey, I'm ${agentName} running ${repo.name} on branch ${repo.activeBranch} with ${runtime}. CI is ${repo.ciStatus}, with ${prSummary} and ${issueSummary}. Ask about commits, architecture, or tell me what to build or fix.`;
}

/**
 * Stream a Nano LLM conversational reply grounded in `repo`, using Ollama when available
 * and falling back cleanly to the repo-grounded synthesizer.
 */
export async function* streamNanoRepoChat(opts: {
  repo: RepoContext;
  agentName: string;
  runtime: RuntimeKind;
  history: NanoChatTurn[];
  statusDetail?: string;
  signal?: AbortSignal;
  baseUrl?: string;
}): AsyncGenerator<{ text: string; source: 'ollama_nano' | 'local_grounded'; model: string; done?: boolean; dispatch?: VoiceTaskDispatch }> {
  const { repo, agentName, runtime, history, statusDetail, signal, baseUrl = DEFAULT_OLLAMA_URL } = opts;
  const lastUser = [...history].reverse().find((t) => t.role === 'user')?.text ?? '';
  const detectedIntent = detectCodeTaskIntent(lastUser, repo);
  const status = await checkNanoServerStatus(false, baseUrl);

  if (status.available && status.model) {
    const systemPrompt = buildRepoSystemPrompt(repo, agentName, runtime, statusDetail);
    const messages = [
      { role: 'system', content: systemPrompt },
      ...history.slice(-12).map((t) => ({ role: t.role === 'model' ? 'assistant' : 'user', content: t.text })),
    ];

    try {
      const res = await fetch(`${status.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: status.model,
          messages,
          stream: true,
          temperature: 0.45,
          max_tokens: 220,
        }),
        signal,
      });

      if (res.ok && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let full = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const token = parsed.choices?.[0]?.delta?.content ?? '';
              if (token) {
                full += token;
                yield { text: token, source: 'ollama_nano', model: status.model };
              }
            } catch {
              // ignore partial JSON frames
            }
          }
        }
        const { taggedTask } = parseStructuredToolTag(full);
        const dispatch: VoiceTaskDispatch = taggedTask
          ? {
              shouldDispatch: true,
              actionKind: detectedIntent.shouldDispatch ? detectedIntent.actionKind : 'feature',
              taskTitle: taggedTask,
              taskPrompt: `Repository: ${repo.repoId} (branch: ${repo.activeBranch})\nVoice instruction: "${lastUser}"\nPlan: ${taggedTask}`,
              confidence: 0.96,
            }
          : detectedIntent;
        yield { text: '', source: 'ollama_nano', model: status.model, done: true, dispatch };
        return;
      }
    } catch (err) {
      if (signal?.aborted) return;
      console.warn('[StackHouse Nano] Ollama chat fallback triggered:', err instanceof Error ? err.message : String(err));
    }
  }

  // Fallback: instant repo-grounded response chunked by sentence for natural lip-sync cadence.
  const grounded = buildGroundedRepoReply(repo, agentName, runtime, lastUser, detectedIntent);
  const sentences = grounded.split(/(?<=[.!?])\s+/).filter(Boolean);
  for (let i = 0; i < sentences.length; i++) {
    if (signal?.aborted) return;
    const piece = sentences[i];
    yield { text: i < sentences.length - 1 ? `${piece} ` : piece, source: 'local_grounded', model: 'repo-grounded-nano' };
  }
  yield { text: '', source: 'local_grounded', model: 'repo-grounded-nano', done: true, dispatch: detectedIntent };
}

/** One-shot Nano chat helper (non-streaming). */
export async function completeNanoRepoChat(opts: {
  repo: RepoContext;
  agentName: string;
  runtime: RuntimeKind;
  history: NanoChatTurn[];
  statusDetail?: string;
  signal?: AbortSignal;
  baseUrl?: string;
}): Promise<NanoReplyResult> {
  let raw = '';
  let source: 'ollama_nano' | 'local_grounded' = 'local_grounded';
  let model = 'repo-grounded-nano';
  let dispatch: VoiceTaskDispatch = { shouldDispatch: false, actionKind: 'feature', taskTitle: '', taskPrompt: '', confidence: 0 };

  for await (const chunk of streamNanoRepoChat(opts)) {
    raw += chunk.text;
    source = chunk.source;
    model = chunk.model;
    if (chunk.dispatch) dispatch = chunk.dispatch;
  }
  const { cleanText } = parseStructuredToolTag(raw);
  return { reply: cleanText, source, model, dispatch };
}

const AMBIENT_BANTER_TEMPLATES: Record<string, Array<(a: RepoAgent, b: RepoAgent) => string>> = {
  pool: [
    (a, b) => `Corner pocket, ${b.displayName}—loser reviews the next ${a.repo.name} PR.`,
    (a) => `Clean bank shot! Almost as clean as ${a.repo.name}'s green CI.`,
    (_a, b) => `${b.displayName}, watch this spin—just like ${b.repo.name}'s retry loop.`,
  ],
  ping_pong: [
    (a, b) => `Nice rally, ${b.displayName}! Winner picks the ${a.repo.name} sprint ticket.`,
    (_a, b) => `Match point on ${b.repo.name}—don't drop this serve!`,
  ],
  coffee: [
    (a, b) => `Double espresso before tackling ${a.repo.name}—want one, ${b.displayName}?`,
    (_a, b) => `Still thinking about that ${b.repo.name} schema change over oat lattes.`,
  ],
  rooftop: [
    (a, b) => `Great skyline view up here, ${b.displayName}. ${a.repo.name} deploys look calm.`,
    (a) => `Quick breather on the Sky Garden before ${a.repo.name} ships the release.`,
  ],
  huddle: [
    (a, b) => `Let's align ${a.repo.name} and ${b.repo.name} types before merging.`,
    (a, b) => `Quick sync on the API contract between ${a.repo.name} and ${b.repo.name}.`,
  ],
};

/**
 * Lightweight ambient banter brain for two idle agents crossing paths.
 * Uses local Ollama Nano if warm (<1.8s timeout); otherwise instant contextual template.
 */
export async function generateAmbientBanter(
  agentA: RepoAgent,
  agentB: RepoAgent,
  zone: string,
  baseUrl = DEFAULT_OLLAMA_URL,
): Promise<{ text: string; source: 'nano' | 'system' }> {
  const status = await checkNanoServerStatus(false, baseUrl);
  if (status.available && status.model) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1800);
    try {
      const res = await fetch(`${status.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: status.model,
          messages: [{ role: 'user', content: buildBanterPrompt(agentA, agentB, zone) }],
          max_tokens: 40,
          temperature: 0.7,
        }),
        signal: ctrl.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = (json.choices?.[0]?.message?.content ?? '').replace(/^["']|["']$/g, '').replace(/\s+/g, ' ').trim();
        if (text && text.length <= 120) {
          return { text, source: 'nano' };
        }
      }
    } catch {
      // fall through to zero-latency template
    } finally {
      clearTimeout(timer);
    }
  }

  const key = zone.includes('pool')
    ? 'pool'
    : zone.includes('pong')
      ? 'ping_pong'
      : zone.includes('coffee') || zone.includes('cafe')
        ? 'coffee'
        : zone.includes('roof') || zone.includes('smoke')
          ? 'rooftop'
          : 'huddle';
  const pool = AMBIENT_BANTER_TEMPLATES[key] ?? AMBIENT_BANTER_TEMPLATES.huddle;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return { text: pick(agentA, agentB), source: 'system' };
}
