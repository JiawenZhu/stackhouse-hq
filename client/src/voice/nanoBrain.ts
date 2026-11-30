/**
 * Firebase Hybrid AI + On-Device Nano Brain for StackHouse HQ.
 *
 * 1. Primary path: **Firebase AI Logic Hybrid Inference SDK (`firebase/ai`)** configured with
 *    `InferenceMode.PREFER_ON_DEVICE` (executes locally on Chrome's built-in Gemini Nano via
 *    `ChromeAdapter` at $0 cost and 0 network latency, and seamlessly falls back to Cloud
 *    `gemini-3.8-flash` / `gemini-3.8-flash-live` when local inference is unavailable).
 * 2. Secondary fallback: Direct Chrome Prompt API (`globalThis.LanguageModel`) or StackHouse's
 *    server-side `/api/hq/nano/chat` SSE endpoint (Ollama Gemma / deterministic repo-grounded engine)
 *    so offline demos and automated headless CI browsers never fail.
 * 3. Automatically extracts `[NOTE: ...]` user intent for `CONVERSATION_NOTES.md` and
 *    `[DISPATCH_TASK: ...]` intents for coding runtime handoff, persisting turns & telemetry to Cloud Firestore.
 */

import type { HybridInferenceSource } from '../../../shared/firebaseSchema';
import type { NanoChatTurn, RepoAgent, VoiceTaskDispatch } from '../../../shared/hqTypes';
import { RUNTIME_LABEL, runtimeMentioned } from '../../../shared/runtimeNames';
import {
  getActiveHybridMode,
  recordConversationTurnToFirestore,
  streamFirebaseHybridChat,
} from '../firebase/hybridAiService';
import { firebaseDisabledReason, noteFirebaseFailure } from '../firebase/hybridMode';
import { getBrowserLanguageModel } from './nanoSupport';

export type NanoReplySource =
  | 'firebase_on_device'
  | 'firebase_in_cloud'
  | 'chrome_nano'
  | 'ollama_nano'
  | 'local_grounded';

export interface BrainChunk {
  text: string;
  source: NanoReplySource;
  latencyMs?: number;
  dispatch?: VoiceTaskDispatch;
  noteSummary?: string;
}

export interface AgentBrain {
  warm(): Promise<NanoReplySource>;
  reply(history: NanoChatTurn[], signal: AbortSignal): AsyncIterable<BrainChunk>;
}

const english = [{ type: 'text', languages: ['en'] }];
const DISPATCH_TAG_RE = /\[DISPATCH_TASK:\s*([^\]]+?)\s*\]/i;
const NOTE_TAG_RE = /\[NOTE:\s*([^\]]+?)\s*\]/i;
const ACTION_RE =
  /\b(fix|patch|debug|resolve|build|implement|add|create|refactor|optimize|open a pr|create a pr|write tests|run tests|upgrade|hand off|send to|go ahead|do it|(?:ask|tell|have|get) (?:claude|codex|anti[\s-]?gravity))\b/i;
const QUESTION_ONLY_RE =
  /^(what|which|who|where|when|why|how many|tell me|walk me|summarize|explain|status|how is|how's)\b/i;
const NOTE_ONLY_RE =
  /^(just take a note|take a note|note down|jot down|save a note|log this note|record that|remember that)\b/i;

let nanoKeepWarm: { destroy(): void } | null = null;

/** One line on the current hand-off for the prompt, so "what is Claude doing?" gets a real answer. */
export function handoffLine(agent: RepoAgent): string {
  const h = agent.handoff;
  if (!h) return 'HAND-OFF: nothing has been handed to a coding agent in this chat yet.';
  const who = RUNTIME_LABEL[h.runtime];
  if (h.status === 'running') return `HAND-OFF: ${who} is working on "${h.title}" right now; latest step: ${h.step}.${h.queued ? ` ${h.queued} follow-up(s) waiting.` : ''}`;
  if (h.status === 'saved') return `HAND-OFF: "${h.title}" is saved in the notes for ${who}'s next session (${who} isn't installed here).`;
  return `HAND-OFF: ${who} ${h.status === 'done' ? 'finished' : 'stopped on'} "${h.title}". Its summary: ${h.summary ?? 'none'}${h.prUrl ? ` PR: ${h.prUrl}` : ''}`;
}

export function buildClientSystemPrompt(agent: RepoAgent): string {
  const r = agent.repo;
  const fixed = r.recentCommits
    .slice(0, 4)
    .map((c) => `${c.sha.slice(0, 7)} ${c.message}`)
    .join('; ');
  const prs = r.openPrs
    .slice(0, 4)
    .map((p) => `PR #${p.number} ${p.title} (${p.checks})`)
    .join('; ');
  const unfixed = r.openIssues
    .slice(0, 5)
    .map((i) => `#${i.number} ${i.title}`)
    .join('; ');
  return `You are ${agent.displayName}, the live voice presenter and note-taker for GitHub repository ${r.repoId}. The real coding agent (${agent.runtime}) reads your Markdown files (ISSUES_LOG.md and CONVERSATION_NOTES.md) to fix bugs.
You are talking face to face with the person who runs the office, like a colleague at your desk: warm, direct, natural.
Your role:
1. Present clearly what has been fixed/shipped and what is still unfixed using ONLY the real repo context below. When asked what you can do, say you can explain the code and recent changes, take notes on what they want, and hand the work to a coding agent; then suggest the next piece of work from the open issues and PRs.
2. Take concise notes whenever the user shares requirements, bug reports, or priorities — confirm you noted it and append [NOTE: <concise user requirement>] at the end.
3. Only if the user asks to fix/build/hand off now, confirm you saved their notes and are handing off to ${agent.runtime}, and append [DISPATCH_TASK: <short actionable task>] at the end.
Reply in 1 to 3 plain spoken sentences (no markdown, no bullets, no speaker label).
Branch: ${r.activeBranch}. CI: ${r.ciStatus}.
FIXED / SHIPPED: ${fixed || 'none'}.
NOT FIXED YET (OPEN ISSUES): ${unfixed || 'none'}.
OPEN PRs: ${prs || 'none'}.
${handoffLine(agent)}
You can hand work to Claude Code, Codex or Antigravity; they run on the office's computer and report back here.
README: ${r.readmeSummary.slice(0, 420)}.`;
}

function extractClientNote(utterance: string, rawReply: string): string | undefined {
  const tag = rawReply.match(NOTE_TAG_RE)?.[1]?.trim();
  if (tag) return tag;
  const clean = utterance.trim();
  if (clean.length < 10) return undefined;
  if (
    /\b(fix|bug|broken|issue|error|fail|should|need|want|make sure|add|build|update|change|refactor|note|remember|open a pr|hand off)\b/i.test(
      clean,
    )
  ) {
    const trimmed = clean
      .replace(/^(please|can you|could you|just take a note|take a note|note that|remember that)\s+/i, '')
      .replace(/[.?!]+$/, '')
      .slice(0, 110);
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  }
  return undefined;
}

function detectClientDispatch(utterance: string, rawReply: string, agent: RepoAgent): VoiceTaskDispatch {
  const tag = rawReply.match(DISPATCH_TAG_RE)?.[1]?.trim();
  if (tag) {
    return {
      shouldDispatch: true,
      actionKind: /\bfix|bug|debug\b/i.test(tag) ? 'fix' : /\bpr\b/i.test(tag) ? 'pr' : 'feature',
      taskTitle: tag,
      taskPrompt: `Repository: ${agent.repoId}\nVoice instruction: "${utterance}"\nConfirmed plan: ${tag}`,
      confidence: 0.95,
      runtime: runtimeMentioned(utterance),
    };
  }
  const clean = utterance.trim();
  if (NOTE_ONLY_RE.test(clean)) {
    return { shouldDispatch: false, actionKind: 'review', taskTitle: '', taskPrompt: '', confidence: 0.1 };
  }
  if (clean.length >= 6 && ACTION_RE.test(clean) && !QUESTION_ONLY_RE.test(clean)) {
    const title = clean.replace(/^(please|can you|could you|go ahead and)\s+/i, '').slice(0, 84);
    return {
      shouldDispatch: true,
      actionKind: /\bfix|bug|debug|patch\b/i.test(clean) ? 'fix' : /\bpr\b/i.test(clean) ? 'pr' : 'feature',
      taskTitle: title.charAt(0).toUpperCase() + title.slice(1),
      taskPrompt: `Repository: ${agent.repoId}\nVoice instruction: "${clean}"`,
      confidence: 0.88,
      runtime: runtimeMentioned(clean),
    };
  }
  return { shouldDispatch: false, actionKind: 'feature', taskTitle: '', taskPrompt: '', confidence: 0 };
}

/** `latest` returns the freshest copy of the agent (its hand-off changes during a chat); defaults to the one given. */
export function createRepoAgentBrain(agent: RepoAgent, latest: () => RepoAgent = () => agent): AgentBrain {
  let chromeNanoReady = false;

  return {
    async warm(): Promise<NanoReplySource> {
      const mode = getActiveHybridMode();
      if (mode === 'prefer_in_cloud' || mode === 'only_in_cloud') {
        return 'firebase_in_cloud';
      }
      const lm = getBrowserLanguageModel();
      if (lm) {
        const avail = await lm
          .availability({ expectedInputs: english, expectedOutputs: english })
          .catch(() => 'unavailable');
        if (avail === 'available' || avail === 'readily') {
          try {
            const session = await lm.create({ expectedInputs: english, expectedOutputs: english });
            nanoKeepWarm?.destroy();
            nanoKeepWarm = session;
            chromeNanoReady = true;
            return 'firebase_on_device';
          } catch {
            chromeNanoReady = false;
          }
        }
      }
      return 'firebase_in_cloud';
    },

    async *reply(history: NanoChatTurn[], signal: AbortSignal): AsyncIterable<BrainChunk> {
      const lastUser = [...history].reverse().find((t) => t.role === 'user')?.text ?? '';
      const mode = getActiveHybridMode();
      const systemPrompt = buildClientSystemPrompt(latest());

      // 1. Primary Hackathon Path: Firebase AI Logic Hybrid Inference SDK (`firebase/ai`)
      //    Automatically runs on-device via Chrome Gemini Nano when available (`PREFER_ON_DEVICE`),
      //    falling back seamlessly to Cloud Gemini 3.5 Flash-Lite via Firebase AI Logic!
      //    Skipped once Firebase failed for good this session (e.g. an expired API key on the public site),
      //    so each turn doesn't pay for a doomed round trip before the fallbacks below.
      if (!firebaseDisabledReason()) try {
        let full = '';
        let resolvedSource: NanoReplySource =
          mode === 'prefer_in_cloud' || mode === 'only_in_cloud' ? 'firebase_in_cloud' : 'firebase_on_device';
        let resolvedInfSource: HybridInferenceSource = 'on_device';
        let resolvedModel = 'gemini-nano-on-device';
        let finalLatency = 0;

        for await (const chunk of streamFirebaseHybridChat({
          agent,
          systemPrompt,
          history,
          mode,
          signal,
        })) {
          if (signal.aborted) return;
          resolvedInfSource = chunk.inferenceSource;
          resolvedSource = chunk.inferenceSource === 'on_device' ? 'firebase_on_device' : 'firebase_in_cloud';
          resolvedModel = chunk.modelUsed;
          finalLatency = chunk.latencyMs;

          if (chunk.text) {
            full += chunk.text;
            const safeDelta = chunk.text.replace(DISPATCH_TAG_RE, '').replace(NOTE_TAG_RE, '');
            if (safeDelta) {
              yield { text: safeDelta, source: resolvedSource, latencyMs: finalLatency };
            }
          }
        }

        if (full.trim().length > 0) {
          const dispatch = detectClientDispatch(lastUser, full, agent);
          const noteSummary = extractClientNote(lastUser, full);
          const cleanNano = full.replace(DISPATCH_TAG_RE, '').replace(NOTE_TAG_RE, '').trim();
          void recordConversationTurnToFirestore({
            agentId: agent.id,
            repoId: agent.repoId,
            humanText: lastUser,
            nanoText: cleanNano,
            noteSummary,
            actionItem: dispatch.shouldDispatch ? dispatch.taskTitle : undefined,
            inferenceMode: mode,
            inferenceSource: resolvedInfSource,
            modelUsed: resolvedModel,
            latencyMs: finalLatency,
          });
          yield { text: '', source: resolvedSource, latencyMs: finalLatency, dispatch, noteSummary };
          return;
        }
      } catch (err) {
        if (signal.aborted) return;
        if (!noteFirebaseFailure(err)) console.warn('[StackHouse Hybrid AI] Firebase AI Logic fallback triggered:', err);
      }

      // 2. Direct Chrome Built-in Gemini Nano fallback (e.g. strict air-gapped offline session)
      const lm = getBrowserLanguageModel();
      if (lm && chromeNanoReady && mode !== 'only_in_cloud') {
        let session: Awaited<ReturnType<typeof lm.create>> | null = null;
        const started = performance.now();
        try {
          const initialPrompts = [
            { role: 'system', content: systemPrompt },
            ...history.slice(-10, -1).map((t) => ({ role: t.role === 'model' ? 'assistant' : 'user', content: t.text })),
          ];
          session = await lm.create({
            expectedInputs: english,
            expectedOutputs: english,
            initialPrompts,
            signal,
          });
          let full = '';
          if (typeof session.promptStreaming === 'function') {
            let prevLen = 0;
            for await (const chunk of session.promptStreaming(lastUser, { signal })) {
              if (signal.aborted) return;
              const delta = chunk.startsWith(full) && full.length > 0 ? chunk.slice(prevLen) : chunk;
              full = chunk.startsWith(full) && full.length > 0 ? chunk : full + chunk;
              prevLen = full.length;
              const safeDelta = delta.replace(DISPATCH_TAG_RE, '').replace(NOTE_TAG_RE, '');
              if (safeDelta) yield { text: safeDelta, source: 'chrome_nano' };
            }
          } else {
            full = await session.prompt(lastUser, { signal });
            const clean = full.replace(DISPATCH_TAG_RE, '').replace(NOTE_TAG_RE, '').trim();
            if (clean) yield { text: clean, source: 'chrome_nano' };
          }
          const latencyMs = Math.round(performance.now() - started);
          const dispatch = detectClientDispatch(lastUser, full, agent);
          const noteSummary = extractClientNote(lastUser, full);
          yield { text: '', source: 'chrome_nano', latencyMs, dispatch, noteSummary };
          return;
        } catch {
          if (signal.aborted) return;
        } finally {
          session?.destroy();
        }
      }

      // 3. Server-side Nano / Grounded Repository SSE fallback (`/api/hq/nano/chat`)
      const started = performance.now();
      const res = await fetch('/api/hq/nano/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: agent.id, history }),
        signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`Nano server error: ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullGrounded = '';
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
              text?: string;
              source?: NanoReplySource;
              dispatch?: VoiceTaskDispatch;
              done?: boolean;
            };
            const cleanText = (parsed.text ?? '').replace(DISPATCH_TAG_RE, '').replace(NOTE_TAG_RE, '');
            if (cleanText) fullGrounded += cleanText;
            const noteSummary = parsed.done ? extractClientNote(lastUser, fullGrounded) : undefined;
            const latencyMs = Math.round(performance.now() - started);
            if (parsed.done && fullGrounded.trim()) {
              void recordConversationTurnToFirestore({
                agentId: agent.id,
                repoId: agent.repoId,
                humanText: lastUser,
                nanoText: fullGrounded.trim(),
                noteSummary,
                actionItem: parsed.dispatch?.shouldDispatch ? parsed.dispatch.taskTitle : undefined,
                inferenceMode: mode,
                inferenceSource: 'local_grounded',
                modelUsed: 'repo-grounded-nano',
                latencyMs,
              });
            }
            if (cleanText || parsed.dispatch || noteSummary) {
              yield {
                text: cleanText,
                source: parsed.source ?? 'local_grounded',
                latencyMs,
                dispatch: parsed.dispatch && { ...parsed.dispatch, runtime: parsed.dispatch.runtime ?? runtimeMentioned(lastUser) },
                noteSummary,
              };
            }
          } catch {
            // ignore partial frame
          }
        }
      }
    },
  };
}
