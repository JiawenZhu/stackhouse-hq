import { describe, expect, it } from 'vitest';
import {
  ConversationTurnDocSchema,
  FIRESTORE_PATHS,
  HybridTelemetryDocSchema,
  MarkdownHandoffDocSchema,
  WorkspaceDocSchema,
} from './firebaseSchema.ts';

describe('Firebase Firestore schemas & collection paths', () => {
  it('builds canonical multi-tenant workspace and agent markdown paths', () => {
    expect(FIRESTORE_PATHS.workspace()).toBe('workspaces/demo-hq');
    expect(FIRESTORE_PATHS.markdownDoc('agent-1', 'conversation_notes')).toBe(
      'workspaces/demo-hq/agents/agent-1/markdownDocs/conversation_notes',
    );
    expect(FIRESTORE_PATHS.conversations('agent-1', 'uid-42')).toBe(
      'workspaces/uid-42/agents/agent-1/conversations',
    );
  });

  it('validates Workspace, MarkdownHandoff, ConversationTurn, and HybridTelemetry documents', () => {
    const ws = WorkspaceDocSchema.parse({
      workspaceId: 'demo-hq',
      companyName: 'StackHouse HQ',
      githubOwner: 'JiawenZhu',
      demo: true,
      floorCount: 7,
      agentCount: 16,
      lighting: 'dusk',
      hybridStats: {
        onDeviceTurns: 12,
        inCloudTurns: 3,
        localGroundedTurns: 0,
        totalNotesSaved: 8,
        totalTasksDispatched: 4,
      },
      updatedAt: Date.now(),
    });
    expect(ws.hybridStats.onDeviceTurns).toBe(12);

    const md = MarkdownHandoffDocSchema.parse({
      docId: 'issues_log',
      fileName: 'ISSUES_LOG.md',
      agentId: 'careervivid',
      repoId: 'JiawenZhu/careervivid',
      content: '# Issues Log\n- Fixed VAD pause',
      fixedCount: 2,
      unfixedCount: 1,
      noteCount: 3,
      updatedBy: 'nano_on_device',
      updatedAt: Date.now(),
    });
    expect(md.fileName).toBe('ISSUES_LOG.md');

    const turn = ConversationTurnDocSchema.parse({
      turnId: 'turn-1',
      agentId: 'careervivid',
      repoId: 'JiawenZhu/careervivid',
      humanText: 'Preserve Safari SameSite cookies on token refresh',
      nanoText: 'Noted! Logged into CONVERSATION_NOTES.md.',
      noteSummary: 'Preserve Safari SameSite cookies on token refresh',
      actionItem: null,
      inferenceMode: 'prefer_on_device',
      inferenceSource: 'on_device',
      modelUsed: 'gemini-nano-chrome',
      latencyMs: 142,
      createdAt: Date.now(),
    });
    expect(turn.inferenceSource).toBe('on_device');

    const tel = HybridTelemetryDocSchema.parse({
      eventId: 'tel-1',
      agentId: 'careervivid',
      repoId: 'JiawenZhu/careervivid',
      mode: 'prefer_on_device',
      source: 'in_cloud',
      model: 'gemini-3.8-flash',
      latencyMs: 490,
      fallbackTriggered: true,
      promptChars: 640,
      replyChars: 185,
      timestamp: Date.now(),
    });
    expect(tel.fallbackTriggered).toBe(true);
  });
});
