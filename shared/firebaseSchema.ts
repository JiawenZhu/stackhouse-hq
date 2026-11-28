// Canonical Cloud Firestore Data Models, Zod Schemas & Collection Path Helpers for StackHouse HQ.
// Shared across the React/Three.js client (`firebase/firestore`) and Node Cloud Run API (`firebase-admin/firestore`).

import { z } from 'zod';

export const DEFAULT_WORKSPACE_ID = 'demo-hq';

/** Firebase AI Logic Hybrid Inference routing modes (`@firebase/ai` InferenceMode). */
export const HybridInferenceModeSchema = z.enum([
  'prefer_on_device',
  'only_on_device',
  'prefer_in_cloud',
  'only_in_cloud',
]);
export type HybridInferenceMode = z.infer<typeof HybridInferenceModeSchema>;

/** Actual execution source reported after a Hybrid AI generation turn. */
export const HybridInferenceSourceSchema = z.enum([
  'on_device',
  'in_cloud',
  'local_grounded',
]);
export type HybridInferenceSource = z.infer<typeof HybridInferenceSourceSchema>;

export const RuntimeKindSchema = z.enum(['claude', 'codex', 'antigravity', 'ollama']);

export const AgentStateSchema = z.enum([
  'working',
  'thinking',
  'waiting_approval',
  'idle',
  'meeting',
  'break',
]);

/** Root HQ Workspace document (`workspaces/{workspaceId}`). */
export const WorkspaceDocSchema = z.object({
  workspaceId: z.string().min(1).max(120),
  companyName: z.string().min(1).max(120),
  githubOwner: z.string().max(120).nullable(),
  demo: z.boolean(),
  floorCount: z.number().int().nonnegative(),
  agentCount: z.number().int().nonnegative(),
  lighting: z.enum(['day', 'dusk', 'night']),
  hybridStats: z.object({
    onDeviceTurns: z.number().int().nonnegative(),
    inCloudTurns: z.number().int().nonnegative(),
    localGroundedTurns: z.number().int().nonnegative(),
    totalNotesSaved: z.number().int().nonnegative(),
    totalTasksDispatched: z.number().int().nonnegative(),
  }),
  updatedAt: z.number(),
});
export type WorkspaceDoc = z.infer<typeof WorkspaceDocSchema>;

/** Building floor metadata document (`workspaces/{workspaceId}/floors/{floorId}`). */
export const FloorDocSchema = z.object({
  id: z.string().min(1).max(80),
  index: z.number().int().nonnegative(),
  code: z.string().min(1).max(16),
  name: z.string().min(1).max(80),
  subtitle: z.string().max(160),
  theme: z.string().max(40),
  elevationY: z.number(),
  deskCount: z.number().int().nonnegative(),
  assignedRepoIds: z.array(z.string()),
  updatedAt: z.number(),
});
export type FloorDoc = z.infer<typeof FloorDocSchema>;

/** Repository Agent summary document (`workspaces/{workspaceId}/agents/{agentId}`). */
export const AgentDocSchema = z.object({
  id: z.string().min(1).max(120),
  displayName: z.string().min(1).max(80),
  roleTitle: z.string().max(120),
  repoId: z.string().min(1).max(180),
  repoUrl: z.string().max(300),
  activeBranch: z.string().max(120),
  ciStatus: z.enum(['passing', 'failing', 'pending', 'unknown']),
  floorIndex: z.number().int().nonnegative(),
  runtime: RuntimeKindSchema,
  model: z.string().max(120),
  state: AgentStateSchema,
  currentTask: z.string().max(300).nullable(),
  statusDetail: z.string().max(400),
  openIssueCount: z.number().int().nonnegative(),
  openPrCount: z.number().int().nonnegative(),
  fixedCommitCount: z.number().int().nonnegative(),
  updatedAt: z.number(),
});
export type AgentDoc = z.infer<typeof AgentDocSchema>;

/**
 * 3-File Markdown Handoff Document (`workspaces/{workspaceId}/agents/{agentId}/markdownDocs/{docId}`):
 * - `issues_log` -> ISSUES_LOG.md
 * - `conversation_notes` -> CONVERSATION_NOTES.md
 * - `agent_brief` -> AGENT_BRIEF.md
 */
export const MarkdownDocIdSchema = z.enum(['issues_log', 'conversation_notes', 'agent_brief']);
export type MarkdownDocId = z.infer<typeof MarkdownDocIdSchema>;

export const MarkdownHandoffDocSchema = z.object({
  docId: MarkdownDocIdSchema,
  fileName: z.enum(['ISSUES_LOG.md', 'CONVERSATION_NOTES.md', 'AGENT_BRIEF.md']),
  agentId: z.string().min(1).max(120),
  repoId: z.string().min(1).max(180),
  content: z.string().max(32_000),
  fixedCount: z.number().int().nonnegative(),
  unfixedCount: z.number().int().nonnegative(),
  noteCount: z.number().int().nonnegative(),
  updatedBy: z.enum(['nano_on_device', 'gemini_in_cloud', 'coding_agent', 'human', 'system']),
  updatedAt: z.number(),
});
export type MarkdownHandoffDoc = z.infer<typeof MarkdownHandoffDocSchema>;

/**
 * Structured Human <-> Hybrid AI Conversation Turn
 * (`workspaces/{workspaceId}/agents/{agentId}/conversations/{turnId}`).
 */
export const ConversationTurnDocSchema = z.object({
  turnId: z.string().min(1).max(120),
  agentId: z.string().min(1).max(120),
  repoId: z.string().min(1).max(180),
  humanText: z.string().min(1).max(4000),
  nanoText: z.string().min(1).max(8000),
  noteSummary: z.string().max(400).nullable(),
  actionItem: z.string().max(400).nullable(),
  inferenceMode: HybridInferenceModeSchema,
  inferenceSource: HybridInferenceSourceSchema,
  modelUsed: z.string().max(120),
  latencyMs: z.number().nonnegative(),
  createdAt: z.number(),
});
export type ConversationTurnDoc = z.infer<typeof ConversationTurnDocSchema>;

/** Coding Agent Task Handoff (`workspaces/{workspaceId}/dispatches/{dispatchId}`). */
export const TaskDispatchDocSchema = z.object({
  dispatchId: z.string().min(1).max(120),
  agentId: z.string().min(1).max(120),
  repoId: z.string().min(1).max(180),
  runtime: RuntimeKindSchema,
  actionKind: z.enum(['fix', 'feature', 'pr', 'test', 'review']),
  taskTitle: z.string().min(1).max(300),
  taskPrompt: z.string().max(8000),
  status: z.enum(['queued', 'running', 'completed', 'failed']),
  createdAt: z.number(),
  completedAt: z.number().nullable(),
});
export type TaskDispatchDoc = z.infer<typeof TaskDispatchDocSchema>;

/** Hybrid Inference Routing Telemetry (`workspaces/{workspaceId}/telemetry/{eventId}`). */
export const HybridTelemetryDocSchema = z.object({
  eventId: z.string().min(1).max(120),
  agentId: z.string().min(1).max(120),
  repoId: z.string().min(1).max(180),
  mode: HybridInferenceModeSchema,
  source: HybridInferenceSourceSchema,
  model: z.string().min(1).max(120),
  latencyMs: z.number().nonnegative(),
  fallbackTriggered: z.boolean(),
  promptChars: z.number().int().nonnegative(),
  replyChars: z.number().int().nonnegative(),
  timestamp: z.number(),
});
export type HybridTelemetryDoc = z.infer<typeof HybridTelemetryDocSchema>;

/** Strongly-typed Firestore collection & document path builders. */
export const FIRESTORE_PATHS = {
  workspace: (wsId = DEFAULT_WORKSPACE_ID) => `workspaces/${wsId}`,
  floors: (wsId = DEFAULT_WORKSPACE_ID) => `workspaces/${wsId}/floors`,
  floor: (floorId: string, wsId = DEFAULT_WORKSPACE_ID) => `workspaces/${wsId}/floors/${floorId}`,
  agents: (wsId = DEFAULT_WORKSPACE_ID) => `workspaces/${wsId}/agents`,
  agent: (agentId: string, wsId = DEFAULT_WORKSPACE_ID) => `workspaces/${wsId}/agents/${agentId}`,
  markdownDocs: (agentId: string, wsId = DEFAULT_WORKSPACE_ID) =>
    `workspaces/${wsId}/agents/${agentId}/markdownDocs`,
  markdownDoc: (agentId: string, docId: MarkdownDocId, wsId = DEFAULT_WORKSPACE_ID) =>
    `workspaces/${wsId}/agents/${agentId}/markdownDocs/${docId}`,
  conversations: (agentId: string, wsId = DEFAULT_WORKSPACE_ID) =>
    `workspaces/${wsId}/agents/${agentId}/conversations`,
  dispatches: (wsId = DEFAULT_WORKSPACE_ID) => `workspaces/${wsId}/dispatches`,
  telemetry: (wsId = DEFAULT_WORKSPACE_ID) => `workspaces/${wsId}/telemetry`,
} as const;
