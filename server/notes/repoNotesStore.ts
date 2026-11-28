// Persistent per-repository Markdown Handoff Memory System:
// 1. ISSUES_LOG.md          — Living ledger of Fixed/Shipped items, Open/Unfixed issues, PRs, and coding agent execution logs.
// 2. CONVERSATION_NOTES.md  — Human <-> Nano voice/text transcript + Nano's distilled structured user intent & action items.
// 3. AGENT_BRIEF.md         — Synthesized handoff contract generated for Claude Code, Codex, Antigravity, and Ollama combining both MD files.

import fs from 'node:fs/promises';
import path from 'node:path';
import type { AgentEvent, RepoAgent, RepoContext } from '../../shared/hqTypes.ts';
import { HOME_DIR } from '../config.ts';

export interface RepoNotesBundle {
  repoId: string;
  notesDir: string;
  issuesLogPath: string;
  conversationNotesPath: string;
  agentBriefPath: string;
  issuesLogMd: string;
  conversationNotesMd: string;
  agentBriefMd: string;
  fixedCount: number;
  unfixedCount: number;
  noteCount: number;
  updatedAt: number;
}

export interface DistilledUserNote {
  id: string;
  timestamp: string;
  summary: string;
  intent: string;
  actionItem?: string;
}

export interface ConversationEntry {
  timestamp: string;
  speaker: 'Human' | 'Nano';
  text: string;
}

interface RepoMemoryState {
  fixedItems: Array<{ title: string; detail: string; at: string }>;
  agentLogs: Array<{ at: string; runtime: string; text: string }>;
  notes: DistilledUserNote[];
  conversation: ConversationEntry[];
  handoffs: HandoffNote[];
  lastBriefMd: string;
}

/** One hand-off to a coding CLI and how it ended, for the next session to read. */
export interface HandoffNote {
  at: string;
  runtime: string;
  title: string;
  status: 'done' | 'failed' | 'saved';
  summary: string;
  prUrl: string | null;
}

const repoSlug = (repoId: string) => repoId.replace(/[^a-zA-Z0-9._-]+/g, '__');

export class RepoNotesStore {
  private rootDir: string;
  private states = new Map<string, RepoMemoryState>();

  constructor(rootDir = path.join(HOME_DIR, 'repo-notes')) {
    this.rootDir = rootDir;
  }

  private dirFor(repoId: string): string {
    return path.join(this.rootDir, repoSlug(repoId));
  }

  private ensureState(repo: RepoContext): RepoMemoryState {
    let st = this.states.get(repo.repoId);
    if (!st) {
      // Seed initial Fixed / Shipped items from recent commits so Nano can immediately present what was fixed vs unfixed!
      const fixedItems = repo.recentCommits.slice(0, 4).map((c) => ({
        title: c.message,
        detail: `commit \`${c.sha.slice(0, 7)}\` by ${c.author}`,
        at: c.date.slice(0, 16).replace('T', ' '),
      }));
      st = {
        fixedItems,
        agentLogs: [],
        notes: [],
        conversation: [],
        handoffs: [],
        lastBriefMd: '',
      };
      this.states.set(repo.repoId, st);
    }
    return st;
  }

  /** Render structured `ISSUES_LOG.md` tracking Fixed vs Unfixed issues, PRs, CI, and execution logs. */
  renderIssuesLog(repo: RepoContext): string {
    const st = this.ensureState(repo);
    const lines: string[] = [
      `# ${repo.repoId} — Issues & Fix Status Log`,
      '',
      `- **Active Branch:** \`${repo.activeBranch}\` (default: \`${repo.defaultBranch}\`)`,
      `- **CI Status:** \`${repo.ciStatus.toUpperCase()}\``,
      `- **Last Synced:** ${new Date(repo.lastSyncedAt).toISOString()}`,
      '',
      `## 🔴 Unfixed / Open Issues (${repo.openIssues.length})`,
    ];

    if (repo.openIssues.length === 0) {
      lines.push('- _No open unfixed issues._');
    } else {
      for (const issue of repo.openIssues) {
        const labels = issue.labels.length ? ` \`[${issue.labels.join(', ')}]\`` : '';
        lines.push(`- [ ] **#${issue.number}** — ${issue.title}${labels}`);
      }
    }

    lines.push('', `## 🔀 Open Pull Requests (${repo.openPrs.length})`);
    if (repo.openPrs.length === 0) {
      lines.push('- _No open pull requests._');
    } else {
      for (const pr of repo.openPrs) {
        const icon = pr.checks === 'passing' ? '🟢' : pr.checks === 'failing' ? '🔴' : '🟡';
        lines.push(`- ${icon} **PR #${pr.number}** — ${pr.title} (\`${pr.headRef}\`, checks: \`${pr.checks}\`)`);
      }
    }

    lines.push('', `## ✅ Fixed & Shipped (${st.fixedItems.length})`);
    if (st.fixedItems.length === 0) {
      lines.push('- _No recently recorded fixes yet._');
    } else {
      for (const item of st.fixedItems.slice(0, 12)) {
        lines.push(`- [x] **${item.title}** — ${item.detail} _(${item.at})_`);
      }
    }

    lines.push('', `## 📜 Coding Agent Execution Logs (${st.agentLogs.length})`);
    if (st.agentLogs.length === 0) {
      lines.push('- _No runtime execution logs yet._');
    } else {
      for (const log of st.agentLogs.slice(-20)) {
        lines.push(`- \`${log.at}\` **[${log.runtime}]** ${log.text}`);
      }
    }

    lines.push('');
    return lines.join('\n');
  }

  /** Render structured `CONVERSATION_NOTES.md` tracking Nano's distilled notes + full human transcript. */
  renderConversationNotes(repo: RepoContext): string {
    const st = this.ensureState(repo);
    const lines: string[] = [
      `# ${repo.repoId} — Human ↔ Nano Conversation & Notes`,
      '',
      '> Maintained automatically by Nano (Presenter & Note-Taker). Coding agents (Claude Code, Codex, Antigravity, Ollama) read this file alongside `ISSUES_LOG.md` to understand exact human intent before implementing fixes.',
      '',
      `## 📝 Distilled User Intent & Notes (${st.notes.length})`,
    ];

    if (st.notes.length === 0) {
      lines.push('- _No user notes recorded yet. Talk to Nano to capture requirements, bug repros, or priorities._');
    } else {
      for (const note of st.notes) {
        lines.push(`- **${note.timestamp}** — ${note.summary}`);
        if (note.intent && note.intent !== note.summary) {
          lines.push(`  - _User Intent:_ ${note.intent}`);
        }
      }
    }

    const actions = st.notes.filter((n) => n.actionItem);
    lines.push('', `## 🎯 Pending Action Items for Coding Agents (${actions.length})`);
    if (actions.length === 0) {
      lines.push('- _None queued yet._');
    } else {
      for (const a of actions) {
        lines.push(`- [ ] ${a.actionItem}`);
      }
    }

    const waiting = st.handoffs.filter((h) => h.status === 'saved');
    lines.push('', `## ⏳ Waiting for the next coding session (${waiting.length})`);
    if (waiting.length === 0) {
      lines.push('- _Nothing waiting._');
    } else {
      for (const h of waiting) lines.push(`- [ ] ${h.title} _(for ${h.runtime}, asked ${h.at})_`);
    }

    const finished = st.handoffs.filter((h) => h.status !== 'saved');
    lines.push('', `## 🤝 Hand-off results (${finished.length})`);
    if (finished.length === 0) {
      lines.push('- _No hand-offs have finished yet._');
    } else {
      for (const h of finished.slice(-10)) {
        lines.push(`- **${h.at}** ${h.runtime}, ${h.status === 'done' ? 'finished' : 'stopped'}: ${h.title}`);
        if (h.summary) lines.push(`  - ${h.summary}`);
        if (h.prUrl) lines.push(`  - PR: ${h.prUrl}`);
      }
    }

    lines.push('', `## 💬 Raw Conversation Transcript (${st.conversation.length} turns)`);
    if (st.conversation.length === 0) {
      lines.push('- _Conversation has not started yet._');
    } else {
      for (const turn of st.conversation.slice(-40)) {
        lines.push(`- **${turn.speaker}** _(${turn.timestamp})_: ${turn.text}`);
      }
    }

    lines.push('');
    return lines.join('\n');
  }

  /** Synthesize `AGENT_BRIEF.md` combining distilled human intent + unfixed issues + log paths. */
  renderAgentBrief(repo: RepoContext, taskTitle?: string): string {
    const st = this.ensureState(repo);
    const dir = this.dirFor(repo.repoId);
    const issuesPath = path.join(dir, 'ISSUES_LOG.md');
    const convPath = path.join(dir, 'CONVERSATION_NOTES.md');

    const lines: string[] = [
      `# Engineering Handoff Brief — ${repo.repoId}`,
      '',
      `**Target Task:** ${taskTitle || st.notes[st.notes.length - 1]?.actionItem || 'Address open user priorities'}`,
      `**Branch:** \`${repo.activeBranch}\` · **CI:** \`${repo.ciStatus}\``,
      '',
      '## Required Context Files (Read Both Before Editing)',
      `1. Issues & Fix Logs: \`${issuesPath}\``,
      `2. Human ↔ Nano Conversation & Notes: \`${convPath}\``,
      '',
      '## Distilled Human Intent',
    ];

    if (st.notes.length === 0) {
      lines.push('- No specific conversation notes captured yet; check open issues below.');
    } else {
      for (const n of st.notes.slice(-6)) {
        lines.push(`- ${n.summary}${n.actionItem ? ` → **Action:** ${n.actionItem}` : ''}`);
      }
    }

    lines.push('', '## Open / Unfixed Issues');
    for (const issue of repo.openIssues.slice(0, 6)) {
      lines.push(`- #${issue.number}: ${issue.title}`);
    }
    if (repo.openIssues.length === 0) lines.push('- None open on GitHub.');

    lines.push(
      '',
      '## Execution Protocol',
      '1. Read `CONVERSATION_NOTES.md` to confirm exact user expectations and edge cases.',
      '2. Cross-reference `ISSUES_LOG.md` so already-fixed work is preserved and unfixed bugs are resolved.',
      '3. Implement cleanly, run targeted tests/typecheck, and summarize what was fixed for Nano to present next.',
      '',
    );
    const md = lines.join('\n');
    st.lastBriefMd = md;
    return md;
  }

  /** Persist all Markdown files for a repository to disk (and mirror into localPath/.stackhouse if present). */
  async syncToDisk(repo: RepoContext, taskTitle?: string): Promise<RepoNotesBundle> {
    const dir = this.dirFor(repo.repoId);
    await fs.mkdir(dir, { recursive: true });

    const issuesLogPath = path.join(dir, 'ISSUES_LOG.md');
    const conversationNotesPath = path.join(dir, 'CONVERSATION_NOTES.md');
    const agentBriefPath = path.join(dir, 'AGENT_BRIEF.md');

    const issuesLogMd = this.renderIssuesLog(repo);
    const conversationNotesMd = this.renderConversationNotes(repo);
    const agentBriefMd = this.renderAgentBrief(repo, taskTitle);

    await Promise.all([
      fs.writeFile(issuesLogPath, issuesLogMd, 'utf8'),
      fs.writeFile(conversationNotesPath, conversationNotesMd, 'utf8'),
      fs.writeFile(agentBriefPath, agentBriefMd, 'utf8'),
    ]);

    // If the user has a verified local checkout, also mirror into `.stackhouse/` so CLI agents find it automatically
    if (repo.localPath) {
      const mirrorDir = path.join(repo.localPath, '.stackhouse');
      await fs
        .mkdir(mirrorDir, { recursive: true })
        .then(() =>
          Promise.all([
            fs.writeFile(path.join(mirrorDir, 'ISSUES_LOG.md'), issuesLogMd, 'utf8'),
            fs.writeFile(path.join(mirrorDir, 'CONVERSATION_NOTES.md'), conversationNotesMd, 'utf8'),
            fs.writeFile(path.join(mirrorDir, 'AGENT_BRIEF.md'), agentBriefMd, 'utf8'),
          ]),
        )
        .catch(() => undefined);
    }

    const st = this.ensureState(repo);
    return {
      repoId: repo.repoId,
      notesDir: dir,
      issuesLogPath,
      conversationNotesPath,
      agentBriefPath,
      issuesLogMd,
      conversationNotesMd,
      agentBriefMd,
      fixedCount: st.fixedItems.length,
      unfixedCount: repo.openIssues.length,
      noteCount: st.notes.length,
      updatedAt: Date.now(),
    };
  }

  /** Record a coding agent event into `ISSUES_LOG.md` (including marking completed tasks as Fixed!). */
  async recordAgentEvent(agent: RepoAgent, ev: AgentEvent): Promise<void> {
    const st = this.ensureState(agent.repo);
    const at = new Date(ev.timestamp).toISOString().slice(11, 19);
    st.agentLogs.push({ at, runtime: ev.runtime, text: ev.detail });
    if (st.agentLogs.length > 60) st.agentLogs.splice(0, st.agentLogs.length - 60);

    if (ev.type === 'task_completed' || ev.type === 'pr_merged') {
      st.fixedItems.unshift({
        title: agent.currentTask || ev.detail,
        detail: `completed by ${ev.runtime}`,
        at: new Date(ev.timestamp).toISOString().slice(0, 16).replace('T', ' '),
      });
    }
    await this.syncToDisk(agent.repo);
  }

  /** Records how a hand-off ended (or that it waits for a CLI), then rewrites the files. A finished one clears its wait. */
  async recordHandoff(repo: RepoContext, note: Omit<HandoffNote, 'at'>): Promise<RepoNotesBundle> {
    const st = this.ensureState(repo);
    if (note.status !== 'saved') st.handoffs = st.handoffs.filter((h) => !(h.status === 'saved' && h.title === note.title));
    st.handoffs.push({ ...note, at: new Date().toISOString().slice(0, 16).replace('T', ' ') });
    if (st.handoffs.length > 40) st.handoffs.splice(0, st.handoffs.length - 40);
    return this.syncToDisk(repo);
  }

  /** Record a human <-> Nano conversation turn and any structured Nano note into `CONVERSATION_NOTES.md`. */
  async recordConversationTurn(
    repo: RepoContext,
    input: {
      humanText?: string;
      nanoText?: string;
      noteSummary?: string;
      actionItem?: string;
    },
  ): Promise<RepoNotesBundle> {
    const st = this.ensureState(repo);
    const nowTime = new Date().toISOString().slice(11, 19);

    if (input.humanText?.trim()) {
      st.conversation.push({ timestamp: nowTime, speaker: 'Human', text: input.humanText.trim() });
    }
    if (input.nanoText?.trim()) {
      st.conversation.push({ timestamp: nowTime, speaker: 'Nano', text: input.nanoText.trim() });
    }
    if (input.noteSummary?.trim()) {
      const cleanSummary = input.noteSummary.trim();
      const dup = st.notes.some((n) => n.summary.toLowerCase() === cleanSummary.toLowerCase());
      if (!dup) {
        st.notes.push({
          id: `note-${Date.now()}-${st.notes.length}`,
          timestamp: nowTime,
          summary: cleanSummary,
          intent: input.humanText?.trim() || cleanSummary,
          actionItem: input.actionItem?.trim() || undefined,
        });
      }
    }
    return this.syncToDisk(repo);
  }

  /** Allow direct manual editing of `ISSUES_LOG.md` or `CONVERSATION_NOTES.md` from the UI drawer. */
  async saveManualMarkdown(
    repo: RepoContext,
    file: 'issues' | 'notes',
    content: string,
  ): Promise<RepoNotesBundle> {
    const bundle = await this.syncToDisk(repo);
    const target = file === 'issues' ? bundle.issuesLogPath : bundle.conversationNotesPath;
    await fs.writeFile(target, content, 'utf8');
    return {
      ...bundle,
      issuesLogMd: file === 'issues' ? content : bundle.issuesLogMd,
      conversationNotesMd: file === 'notes' ? content : bundle.conversationNotesMd,
      updatedAt: Date.now(),
    };
  }

  /** Build a coding-agent handoff prompt that points Claude/Codex/Antigravity/Ollama at BOTH MD files. */
  async buildHandoffPrompt(repo: RepoContext, taskTitle: string, extraInstruction?: string): Promise<{
    bundle: RepoNotesBundle;
    prompt: string;
  }> {
    const bundle = await this.syncToDisk(repo, taskTitle);
    const st = this.ensureState(repo);
    const recentNotes = st.notes
      .slice(-5)
      .map((n) => `- ${n.summary}${n.actionItem ? ` (Action: ${n.actionItem})` : ''}`)
      .join('\n');

    const prompt = [
      `Repository: ${repo.repoId} (branch: ${repo.activeBranch})`,
      `Task: ${taskTitle}`,
      extraInstruction ? `Direct user request: ${extraInstruction}` : '',
      '',
      'Mandatory Context Markdown Files (read both before making changes):',
      `- Issues & Fix Ledger: ${bundle.issuesLogPath}`,
      `- Human <-> Nano Conversation & Notes: ${bundle.conversationNotesPath}`,
      `- Synthesized Brief: ${bundle.agentBriefPath}`,
      '',
      recentNotes ? `Latest Nano-distilled user intent:\n${recentNotes}` : '',
      'Fix the unfixed issues according to the human intent recorded in CONVERSATION_NOTES.md and the logs in ISSUES_LOG.md, run verification checks, and report what was fixed.',
    ]
      .filter(Boolean)
      .join('\n');

    return { bundle, prompt };
  }
}
