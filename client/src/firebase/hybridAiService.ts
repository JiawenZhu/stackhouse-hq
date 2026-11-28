// Client-side Firebase AI Logic On-Device Inference (`ONLY_ON_DEVICE`) & Cloud Firestore Sync.
// Strictly runs on-device Gemini Nano ONLY when already resident (`status === 'available'`) —
// never triggers unprompted model downloads and never falls back to paid cloud LLMs.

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
import { checkNanoSupport, getBrowserLanguageModel, type NanoStatus } from '../voice/nanoSupport';
import { createOnDeviceModel, getFirebaseAi, getFirebaseApp, getFirebaseDb } from './firebaseClient';

export interface HybridStreamChunk {
  text: string;
  inferenceSource: HybridInferenceSource;
  modelUsed: string;
  latencyMs: number;
  done?: boolean;
}

let activeHybridMode: HybridInferenceMode = 'only_on_device';
let cachedNanoStatus: NanoStatus | null = null;
let warmPromise: Promise<NanoStatus> | null = null;
let persistentWarmSession: { destroy(): void } | null = null;

export function getActiveHybridMode(): HybridInferenceMode {
  return activeHybridMode;
}

export function setActiveHybridMode(mode: HybridInferenceMode): void {
  activeHybridMode = mode;
}

export function getCachedNanoStatus(): NanoStatus | null {
  return cachedNanoStatus;
}

/**
 * Instant zero-download startup check:
 * Probes `LanguageModel.availability()` in ~2ms WITHOUT triggering Chrome's 1.7 GB model download.
 * Only warms a persistent local session when Gemini Nano is ALREADY installed (`status === 'available'`).
 */
export function warmHybridAiStack(): Promise<NanoStatus> {
  if (warmPromise) return warmPromise;
  warmPromise = (async () => {
    try {
      getFirebaseApp();
      getFirebaseDb();
      getFirebaseAi();
    } catch {
      // ignore in headless/unit-test environments
    }
    const sup = await checkNanoSupport().catch(() => ({ status: 'unavailable' as NanoStatus }));
    cachedNanoStatus = sup.status;

    if (sup.status === 'available') {
      const lm = getBrowserLanguageModel();
      if (lm && !persistentWarmSession) {
        try {
          const english = [{ type: 'text', languages: ['en'] }];
          persistentWarmSession = await Promise.race([
            lm.create({ expectedInputs: english, expectedOutputs: english }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
          ]);
          if (!persistentWarmSession) cachedNanoStatus = 'unavailable';
        } catch {
          cachedNanoStatus = 'unavailable';
        }
      }
    }
    return cachedNanoStatus;
  })();
  return warmPromise;
}

/**
 * Stream a repository presenter/note-taker response strictly on-device (`ONLY_ON_DEVICE`)
 * when Gemini Nano is ready. Throws cleanly if Nano is not available so the caller can
 * immediately inform the user that Nano is currently inactive.
 */
export async function* streamFirebaseOnDeviceChat(opts: {
  agent: RepoAgent;
  systemPrompt: string;
  history: NanoChatTurn[];
  signal?: AbortSignal;
}): AsyncGenerator<HybridStreamChunk> {
  const nanoStatus = cachedNanoStatus ?? (await warmHybridAiStack());
  if (nanoStatus !== 'available') {
    throw new Error(`On-device Gemini Nano is ${nanoStatus}`);
  }

  const startedAt = performance.now();
  const model = createOnDeviceModel();
  if (!model) {
    throw new Error('Firebase client not configured; use direct Chrome LanguageModel');
  }

  const recent = opts.history.slice(-10);
  const contents = recent.map((turn, idx) => ({
    role: turn.role === 'model' ? ('model' as const) : ('user' as const),
    parts: [
      {
        type: 'text' as const,
        text:
          idx === 0 && turn.role === 'user'
            ? `${opts.systemPrompt}\n\nUser: ${turn.text}`
            : turn.text,
      },
    ],
  }));

  const streamResult = await model.generateContentStream(
    { contents },
    opts.signal ? { signal: opts.signal } : undefined,
  );

  let fullText = '';
  for await (const chunk of streamResult.stream) {
    if (opts.signal?.aborted) return;
    const piece = chunk.text();
    if (piece) {
      fullText += piece;
      yield {
        text: piece,
        inferenceSource: 'on_device',
        modelUsed: 'gemini-nano-on-device',
        latencyMs: Math.round(performance.now() - startedAt),
      };
    }
  }

  await streamResult.response;
  const latencyMs = Math.round(performance.now() - startedAt);
  const lastUser = [...opts.history].reverse().find((t) => t.role === 'user')?.text ?? '';

  void recordHybridTelemetryToFirestore({
    agentId: opts.agent.id,
    repoId: opts.agent.repoId,
    mode: 'only_on_device',
    source: 'on_device',
    model: 'gemini-nano-on-device',
    latencyMs,
    fallbackTriggered: false,
    promptChars: opts.systemPrompt.length + lastUser.length,
    replyChars: fullText.length,
  });

  yield {
    text: '',
    inferenceSource: 'on_device',
    modelUsed: 'gemini-nano-on-device',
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
  if (typeof window === 'undefined') return;
  try {
    const db = getFirebaseDb();
    if (!db) return;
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
    await setDoc(
      doc(db, FIRESTORE_PATHS.workspace(wsId)),
      {
        workspaceId: wsId,
        companyName: 'StackHouse HQ',
        updatedAt: now,
        'hybridStats.onDeviceTurns': increment(1),
      },
      { merge: true },
    );
  } catch {
    // Non-fatal
  }
}

/** Persist a Human <-> On-Device Nano conversation turn to Cloud Firestore. */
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
  if (typeof window === 'undefined' || !input.humanText.trim() || !input.nanoText.trim()) return;
  try {
    const db = getFirebaseDb();
    if (!db) return;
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
  if (typeof window === 'undefined') return;
  try {
    const db = getFirebaseDb();
    if (!db) return;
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
