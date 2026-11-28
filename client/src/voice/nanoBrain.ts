/**
 * Strict On-Device Gemini Nano Brain (`ONLY_ON_DEVICE`) for StackHouse HQ.
 *
 * - Runs 100% locally on Chrome's built-in Gemini Nano via Firebase AI Logic (`firebase/ai`
 *   `InferenceMode.ONLY_ON_DEVICE`) or Chrome's `LanguageModel` API when already installed.
 * - Never auto-downloads multi-GB weights unprompted and never calls paid Cloud LLMs.
 * - If Gemini Nano is not active in the current browser, immediately tells the user that
 *   Nano isn't working right now while still saving their notes into `CONVERSATION_NOTES.md`
 *   and honoring direct coding task handoffs!
 */

import type { NanoChatTurn, RepoAgent, VoiceTaskDispatch } from '../../../shared/hqTypes';
import {
  recordConversationTurnToFirestore,
  streamFirebaseOnDeviceChat,
  warmHybridAiStack,
} from '../firebase/hybridAiService';
import { getBrowserLanguageModel } from './nanoSupport';

export type NanoReplySource =
  | 'firebase_on_device'
  | 'chrome_nano'
  | 'nano_unavailable';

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
  /\b(fix|patch|debug|resolve|build|implement|add|create|refactor|optimize|open a pr|create a pr|write tests|run tests|upgrade|hand off|send to)\b/i;
const QUESTION_ONLY_RE =
  /^(what|which|who|where|when|why|how many|tell me|walk me|summarize|explain|status|how is|how's)\b/i;
const NOTE_ONLY_RE =
  /^(just take a note|take a note|note down|jot down|save a note|log this note|record that|remember that)\b/i;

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
Your role:
1. Present clearly what has been fixed/shipped and what is still unfixed using ONLY the real repo context below.
2. Take concise notes whenever the user shares requirements, bug reports, or priorities — confirm you noted it and append [NOTE: <concise user requirement>] at the end.
3. Only if the user asks to fix/build/hand off now, confirm you saved their notes and are handing off to ${agent.runtime}, and append [DISPATCH_TASK: <short actionable task>] at the end.
Reply in 1 to 3 plain spoken sentences (no markdown, no bullets, no speaker label).
Branch: ${r.activeBranch}. CI: ${r.ciStatus}.
FIXED / SHIPPED: ${fixed || 'none'}.
NOT FIXED YET (OPEN ISSUES): ${unfixed || 'none'}.
OPEN PRs: ${prs || 'none'}.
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
    };
  }
  return { shouldDispatch: false, actionKind: 'feature', taskTitle: '', taskPrompt: '', confidence: 0 };
}

export function createRepoAgentBrain(agent: RepoAgent): AgentBrain {
  let chromeNanoReady = false;

  return {
    async warm(): Promise<NanoReplySource> {
      const nanoStatus = await warmHybridAiStack();
      chromeNanoReady = nanoStatus === 'available';
      return chromeNanoReady ? 'firebase_on_device' : 'nano_unavailable';
    },

    async *reply(history: NanoChatTurn[], signal: AbortSignal): AsyncIterable<BrainChunk> {
      const lastUser = [...history].reverse().find((t) => t.role === 'user')?.text ?? '';
      const systemPrompt = buildClientSystemPrompt(agent);
      const nanoStatus = await warmHybridAiStack();
      chromeNanoReady = nanoStatus === 'available';

      // 1. Primary Path: Firebase AI Logic On-Device Inference (`InferenceMode.ONLY_ON_DEVICE`)
      if (chromeNanoReady) {
        try {
          let full = '';
          let finalLatency = 0;
          for await (const chunk of streamFirebaseOnDeviceChat({
            agent,
            systemPrompt,
            history,
            signal,
          })) {
            if (signal.aborted) return;
            finalLatency = chunk.latencyMs;
            if (chunk.text) {
              full += chunk.text;
              const safeDelta = chunk.text.replace(DISPATCH_TAG_RE, '').replace(NOTE_TAG_RE, '');
              if (safeDelta) {
                yield { text: safeDelta, source: 'firebase_on_device', latencyMs: finalLatency };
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
              inferenceMode: 'only_on_device',
              inferenceSource: 'on_device',
              modelUsed: 'gemini-nano-on-device',
              latencyMs: finalLatency,
            });
            yield { text: '', source: 'firebase_on_device', latencyMs: finalLatency, dispatch, noteSummary };
            return;
          }
        } catch {
          if (signal.aborted) return;
        }

        // Direct Chrome Prompt API when local `.env.local` Firebase config is omitted
        const lm = getBrowserLanguageModel();
        if (lm) {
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
      }

      // 2. No Cloud LLM Backup: Immediately inform the user that Gemini Nano isn't working right now,
      //    while still preserving any note or coding handoff in CONVERSATION_NOTES.md!
      const noteSummary = extractClientNote(lastUser, '');
      const dispatch = detectClientDispatch(lastUser, '', agent);
      const statusMsg = noteSummary
        ? `Gemini Nano on-device is not working in this browser right now, so live Nano chat is unavailable — I still saved your note to CONVERSATION_NOTES.md${dispatch.shouldDispatch ? ` and handed off to ${agent.runtime}` : ''}.`
        : `Gemini Nano on-device is not working right now in this browser. Please enable Chrome's built-in Gemini Nano to talk live, or edit ISSUES_LOG.md and NOTES.md directly.`;

      void recordConversationTurnToFirestore({
        agentId: agent.id,
        repoId: agent.repoId,
        humanText: lastUser,
        nanoText: statusMsg,
        noteSummary,
        actionItem: dispatch.shouldDispatch ? dispatch.taskTitle : undefined,
        inferenceMode: 'only_on_device',
        inferenceSource: 'local_grounded',
        modelUsed: 'nano-unavailable',
        latencyMs: 1,
      });

      yield {
        text: statusMsg,
        source: 'nano_unavailable',
        latencyMs: 1,
        dispatch,
        noteSummary,
      };
    },
  };
}
