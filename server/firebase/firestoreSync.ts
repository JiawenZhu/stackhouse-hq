// Server-side Cloud Firestore synchronization via `firebase-admin/firestore`.
// Automatically persists StackHouse HQ workspace metadata, floors, repo agents,
// 3-file Markdown handoff bundles (`ISSUES_LOG.md`, `CONVERSATION_NOTES.md`, `AGENT_BRIEF.md`),
// and coding runtime dispatches when running on Cloud Run or with GCP credentials configured.

import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  DEFAULT_WORKSPACE_ID,
  FIRESTORE_PATHS,
  type AgentDoc,
  type FloorDoc,
  type MarkdownHandoffDoc,
  type TaskDispatchDoc,
  type WorkspaceDoc,
} from '../../shared/firebaseSchema.ts';
import type { BuildingFloor, LightingMode, RepoAgent, RuntimeKind } from '../../shared/hqTypes.ts';
import type { RepoNotesBundle } from '../notes/repoNotesStore.ts';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || 'stackhouse-hybrid-2026';

export class ServerFirestoreSync {
  private db: Firestore | null = null;
  private enabled: boolean;

  constructor(private readonly workspaceId = DEFAULT_WORKSPACE_ID) {
    // Enable automatically in production / Cloud Run (`K_SERVICE`) or when explicitly opted in via `ENABLE_FIRESTORE_SYNC=1`.
    // Keep unit tests fast and isolated when `VITEST` is set.
    this.enabled = Boolean(
      !process.env.VITEST &&
        (process.env.K_SERVICE || process.env.ENABLE_FIRESTORE_SYNC === '1' || process.env.FIREBASE_CONFIG),
    );
    if (this.enabled) {
      try {
        if (getApps().length === 0) {
          initializeApp({ projectId: PROJECT_ID });
        }
        this.db = getFirestore();
        this.db.settings({ ignoreUndefinedProperties: true });
      } catch (err) {
        console.warn('[StackHouse Firestore] Admin init skipped:', err instanceof Error ? err.message : String(err));
        this.enabled = false;
      }
    }
  }

  isActive(): boolean {
    return this.enabled && this.db !== null;
  }

  async seedTowerSnapshot(opts: {
    companyName: string;
    githubUser: string | null;
    demo: boolean;
    lighting: LightingMode;
    floors: BuildingFloor[];
    agents: RepoAgent[];
  }): Promise<void> {
    if (!this.db) return;
    try {
      const now = Date.now();
      const batch = this.db.batch();

      const wsDoc: WorkspaceDoc = {
        workspaceId: this.workspaceId,
        companyName: opts.companyName,
        githubOwner: opts.githubUser,
        demo: opts.demo,
        floorCount: opts.floors.length,
        agentCount: opts.agents.length,
        lighting: opts.lighting,
        hybridStats: {
          onDeviceTurns: 0,
          inCloudTurns: 0,
          localGroundedTurns: 0,
          totalNotesSaved: 0,
          totalTasksDispatched: 0,
        },
        updatedAt: now,
      };
      batch.set(this.db.doc(FIRESTORE_PATHS.workspace(this.workspaceId)), wsDoc, { merge: true });

      for (const f of opts.floors) {
        const floorDoc: FloorDoc = {
          id: f.id,
          index: f.index,
          code: f.code,
          name: f.name,
          subtitle: f.subtitle,
          theme: f.theme,
          elevationY: f.yElevation,
          deskCount: f.deskSlots.length,
          assignedRepoIds: opts.agents.filter((a) => a.floorIndex === f.index).map((a) => a.repoId),
          updatedAt: now,
        };
        batch.set(this.db.doc(FIRESTORE_PATHS.floor(f.id, this.workspaceId)), floorDoc, { merge: true });
      }

      for (const a of opts.agents) {
        const agentDoc: AgentDoc = {
          id: a.id,
          displayName: a.displayName,
          roleTitle: a.roleTitle,
          repoId: a.repoId,
          repoUrl: a.repo.url,
          activeBranch: a.repo.activeBranch,
          ciStatus: a.repo.ciStatus,
          floorIndex: a.floorIndex,
          runtime: a.runtime,
          model: a.model,
          state: a.state,
          currentTask: a.currentTask,
          statusDetail: a.statusDetail,
          openIssueCount: a.repo.openIssues.length,
          openPrCount: a.repo.openPrs.length,
          fixedCommitCount: a.repo.recentCommits.length,
          updatedAt: now,
        };
        batch.set(this.db.doc(FIRESTORE_PATHS.agent(a.id, this.workspaceId)), agentDoc, { merge: true });
      }

      await batch.commit();
    } catch (err) {
      console.warn('[StackHouse Firestore] Seed snapshot warning:', err instanceof Error ? err.message : String(err));
    }
  }

  async syncMarkdownBundle(
    agent: RepoAgent,
    bundle: RepoNotesBundle,
    updatedBy: MarkdownHandoffDoc['updatedBy'] = 'system',
  ): Promise<void> {
    if (!this.db) return;
    try {
      const now = Date.now();
      const batch = this.db.batch();
      const docs: MarkdownHandoffDoc[] = [
        {
          docId: 'issues_log',
          fileName: 'ISSUES_LOG.md',
          agentId: agent.id,
          repoId: agent.repoId,
          content: bundle.issuesLogMd.slice(0, 31_500),
          fixedCount: bundle.fixedCount,
          unfixedCount: bundle.unfixedCount,
          noteCount: bundle.noteCount,
          updatedBy,
          updatedAt: now,
        },
        {
          docId: 'conversation_notes',
          fileName: 'CONVERSATION_NOTES.md',
          agentId: agent.id,
          repoId: agent.repoId,
          content: bundle.conversationNotesMd.slice(0, 31_500),
          fixedCount: bundle.fixedCount,
          unfixedCount: bundle.unfixedCount,
          noteCount: bundle.noteCount,
          updatedBy,
          updatedAt: now,
        },
        {
          docId: 'agent_brief',
          fileName: 'AGENT_BRIEF.md',
          agentId: agent.id,
          repoId: agent.repoId,
          content: bundle.agentBriefMd.slice(0, 31_500),
          fixedCount: bundle.fixedCount,
          unfixedCount: bundle.unfixedCount,
          noteCount: bundle.noteCount,
          updatedBy,
          updatedAt: now,
        },
      ];
      for (const doc of docs) {
        batch.set(this.db.doc(FIRESTORE_PATHS.markdownDoc(agent.id, doc.docId, this.workspaceId)), doc, { merge: true });
      }
      await batch.commit();
    } catch (err) {
      console.warn('[StackHouse Firestore] Markdown sync warning:', err instanceof Error ? err.message : String(err));
    }
  }

  async recordDispatch(agent: RepoAgent, taskTitle: string, taskPrompt: string, runtime: RuntimeKind): Promise<void> {
    if (!this.db) return;
    try {
      const now = Date.now();
      const dispatchId = `disp-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const doc: TaskDispatchDoc = {
        dispatchId,
        agentId: agent.id,
        repoId: agent.repoId,
        runtime,
        actionKind: /\bfix|bug\b/i.test(taskTitle) ? 'fix' : 'feature',
        taskTitle: taskTitle.slice(0, 280),
        taskPrompt: taskPrompt.slice(0, 7800),
        status: 'running',
        createdAt: now,
        completedAt: null,
      };
      await this.db.collection(FIRESTORE_PATHS.dispatches(this.workspaceId)).doc(dispatchId).set(doc);
    } catch (err) {
      console.warn('[StackHouse Firestore] Dispatch sync warning:', err instanceof Error ? err.message : String(err));
    }
  }
}
