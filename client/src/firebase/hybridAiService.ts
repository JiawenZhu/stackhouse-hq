// Client-side Firebase AI Logic Hybrid Inference & Cloud Firestore synchronization service.
// Executes `PREFER_ON_DEVICE` (Gemini Nano on-device -> Gemini 3.5 Flash-Lite cloud fallback),
// streams tokens for real-time 3D lip-sync, tracks `InferenceSource` (`on_device` vs `in_cloud`),
// and persists structured conversation turns, Markdown handoff docs, and routing telemetry to Firestore.

import { collection, doc, increment, setDoc } from 'firebase/firestore';
import {
  DEFAULT_WORKSPACE_ID,
  FIRESTORE_PATHS,
  type ConversationTurnDoc,
  type HybridInferenceMode,
  type HybridInferenceSource,
  type HybridTelemetryDoc,
  type MarkdownHandoffDoc,
} from '../../../shared/firebaseSchema';
import type { NanoChatTurn, RepoAgent } from '../../../shared/hqTypes';
import { createHybridModel, getFirebaseDb, HYBRID_CLOUD_MODEL, InferenceSource } from './firebaseClient';
import { firebaseDisabledReason, getActiveHybridMode } from './hybridMode';

export interface HybridStreamChunk {
  text: string;
  inferenceSource: HybridInferenceSource;
  modelUsed: string;
  latencyMs: number;
  done?: boolean;
}

export { getActiveHybridMode, setActiveHybridMode } from './hybridMode';

/**
 * Stream a repository presenter/note-taker response via Firebase AI Logic Hybrid Inference (`firebase/ai`).
 */
export async function* streamFirebaseHybridChat(opts: {
  agent: RepoAgent;
  systemPrompt: string;
  history: NanoChatTurn[];
  mode?: HybridInferenceMode;
  signal?: AbortSignal;
}): AsyncGenerator<HybridStreamChunk> {
  const mode = opts.mode ?? getActiveHybridMode();
  const startedAt = performance.now();
  const model = createHybridModel(mode, opts.systemPrompt);

  // Build multi-turn Contents array; prepend concise repo system context on first user turn so
  // both on-device Gemini Nano (`ChromeAdapter`) and in-cloud Gemini receive full repo grounding.
  // The conversation opens with the agent's greeting, so the briefing goes on the first *user* turn (index 0 is a
  // model turn): otherwise on-device Nano, which ignores inCloudParams.systemInstruction, answers as a generic bot.
  const recent = opts.history.slice(-10);
  const firstUser = recent.findIndex((turn) => turn.role === 'user');
  const contents = recent.map((turn, idx) => ({
    role: turn.role === 'model' ? ('model' as const) : ('user' as const),
    parts: [
      {
        type: 'text' as const,
        text:
          idx === firstUser
            ? `${opts.systemPrompt}\n\nUser: ${turn.text}`
            : turn.text,
      },
    ],
  }));

  const streamResult = await model.generateContentStream(
    { contents },
    opts.signal ? { signal: opts.signal } : undefined,
  );

  let emittedSource: HybridInferenceSource =
    mode === 'only_in_cloud' || mode === 'prefer_in_cloud' ? 'in_cloud' : 'on_device';
  let fullText = '';

  for await (const chunk of streamResult.stream) {
    if (opts.signal?.aborted) return;
    if (chunk.inferenceSource === InferenceSource.ON_DEVICE) {
      emittedSource = 'on_device';
    } else if (chunk.inferenceSource === InferenceSource.IN_CLOUD) {
      emittedSource = 'in_cloud';
    }
    const piece = chunk.text();
    if (piece) {
      fullText += piece;
      yield {
        text: piece,
        inferenceSource: emittedSource,
        modelUsed: emittedSource === 'on_device' ? 'gemini-nano-on-device' : HYBRID_CLOUD_MODEL,
        latencyMs: Math.round(performance.now() - startedAt),
      };
    }
  }

  const finalRes = await streamResult.response;
  if (finalRes.inferenceSource === InferenceSource.ON_DEVICE) {
    emittedSource = 'on_device';
  } else if (finalRes.inferenceSource === InferenceSource.IN_CLOUD) {
    emittedSource = 'in_cloud';
  }

  const latencyMs = Math.round(performance.now() - startedAt);
  const modelUsed = emittedSource === 'on_device' ? 'gemini-nano-on-device' : HYBRID_CLOUD_MODEL;

  // Fire-and-forget telemetry write to Firestore so judges can inspect live Hybrid AI routing!
  const lastUser = [...opts.history].reverse().find((t) => t.role === 'user')?.text ?? '';
  void recordHybridTelemetryToFirestore({
    agentId: opts.agent.id,
    repoId: opts.agent.repoId,
    mode,
    source: emittedSource,
    model: modelUsed,
    latencyMs,
    fallbackTriggered: mode === 'prefer_on_device' && emittedSource === 'in_cloud',
    promptChars: opts.systemPrompt.length + lastUser.length,
    replyChars: fullText.length,
  });

  yield {
    text: '',
    inferenceSource: emittedSource,
    modelUsed,
    latencyMs,
    done: true,
  };
}

/** Persist Hybrid AI routing telemetry & increment workspace counters in Cloud Firestore. */
export async function recordHybridTelemetryToFirestore(input: {
  agentId: string;
  repoId: string;
  mode: HybridInferenceMode;
  source: HybridInferenceSource;
  model: string;
  latencyMs: number;
  fallbackTriggered: boolean;
  promptChars: number;
  replyChars: number;
  workspaceId?: string;
}): Promise<void> {
  if (typeof window === 'undefined' || firebaseDisabledReason()) return;
  try {
    const db = getFirebaseDb();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const now = Date.now();
    const eventId = `hyb-${now}-${Math.random().toString(36).slice(2, 7)}`;
    const telDoc: HybridTelemetryDoc = {
      eventId,
      agentId: input.agentId,
      repoId: input.repoId,
      mode: input.mode,
      source: input.source,
      model: input.model,
      latencyMs: input.latencyMs,
      fallbackTriggered: input.fallbackTriggered,
      promptChars: input.promptChars,
      replyChars: input.replyChars,
      timestamp: now,
    };
    await setDoc(doc(collection(db, FIRESTORE_PATHS.telemetry(wsId)), eventId), telDoc);

    const statField =
      input.source === 'on_device'
        ? 'hybridStats.onDeviceTurns'
        : input.source === 'in_cloud'
          ? 'hybridStats.inCloudTurns'
          : 'hybridStats.localGroundedTurns';
    await setDoc(
      doc(db, FIRESTORE_PATHS.workspace(wsId)),
      {
        workspaceId: wsId,
        companyName: 'StackHouse HQ',
        updatedAt: now,
        [statField]: increment(1),
      },
      { merge: true },
    );
  } catch {
    // Non-fatal if offline (queued by Firestore IndexedDB cache when possible)
  }
}

/** Persist a Human <-> Hybrid AI conversation turn to Cloud Firestore. */
export async function recordConversationTurnToFirestore(input: {
  agentId: string;
  repoId: string;
  humanText: string;
  nanoText: string;
  noteSummary?: string;
  actionItem?: string;
  inferenceMode: HybridInferenceMode;
  inferenceSource: HybridInferenceSource;
  modelUsed: string;
  latencyMs: number;
  workspaceId?: string;
}): Promise<void> {
  if (typeof window === 'undefined' || firebaseDisabledReason() || !input.humanText.trim() || !input.nanoText.trim()) return;
  try {
    const db = getFirebaseDb();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const now = Date.now();
    const turnId = `turn-${now}-${Math.random().toString(36).slice(2, 7)}`;
    const turnDoc: ConversationTurnDoc = {
      turnId,
      agentId: input.agentId,
      repoId: input.repoId,
      humanText: input.humanText.slice(0, 3900),
      nanoText: input.nanoText.slice(0, 7900),
      noteSummary: input.noteSummary ? input.noteSummary.slice(0, 380) : null,
      actionItem: input.actionItem ? input.actionItem.slice(0, 380) : null,
      inferenceMode: input.inferenceMode,
      inferenceSource: input.inferenceSource,
      modelUsed: input.modelUsed.slice(0, 110),
      latencyMs: Math.max(0, Math.round(input.latencyMs)),
      createdAt: now,
    };
    await setDoc(doc(collection(db, FIRESTORE_PATHS.conversations(input.agentId, wsId)), turnId), turnDoc);
  } catch {
    // Non-fatal
  }
}

/** Persist edited Markdown handoff file (`ISSUES_LOG.md` or `CONVERSATION_NOTES.md`) to Cloud Firestore. */
export async function syncMarkdownDocToFirestore(input: {
  agentId: string;
  repoId: string;
  docId: 'issues_log' | 'conversation_notes' | 'agent_brief';
  fileName: 'ISSUES_LOG.md' | 'CONVERSATION_NOTES.md' | 'AGENT_BRIEF.md';
  content: string;
  fixedCount: number;
  unfixedCount: number;
  noteCount: number;
  updatedBy: MarkdownHandoffDoc['updatedBy'];
  workspaceId?: string;
}): Promise<void> {
  if (typeof window === 'undefined' || firebaseDisabledReason()) return;
  try {
    const db = getFirebaseDb();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const payload: MarkdownHandoffDoc = {
      docId: input.docId,
      fileName: input.fileName,
      agentId: input.agentId,
      repoId: input.repoId,
      content: input.content.slice(0, 31_500),
      fixedCount: input.fixedCount,
      unfixedCount: input.unfixedCount,
      noteCount: input.noteCount,
      updatedBy: input.updatedBy,
      updatedAt: Date.now(),
    };
    await setDoc(doc(db, FIRESTORE_PATHS.markdownDoc(input.agentId, input.docId, wsId)), payload, { merge: true });
  } catch {
    // Non-fatal
  }
}
