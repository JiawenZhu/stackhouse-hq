import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assignReposToTower, buildDemoRepos } from '../github/repoSync.ts';
import { extractUserNote, parseStructuredToolTag } from '../ai/nano/promptBuilder.ts';
import { RepoNotesStore } from './repoNotesStore.ts';

describe('RepoNotesStore — ISSUES_LOG.md, CONVERSATION_NOTES.md & AGENT_BRIEF.md handoff', () => {
  it('writes fixed vs unfixed status into ISSUES_LOG.md and captures Nano notes into CONVERSATION_NOTES.md', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'stackhouse-notes-test-'));
    const store = new RepoNotesStore(tmp);
    const { agents } = assignReposToTower(buildDemoRepos().slice(0, 1));
    const agent = agents[0];

    const initial = await store.syncToDisk(agent.repo);
    expect(initial.issuesLogMd).toContain('Unfixed / Open Issues');
    expect(initial.issuesLogMd).toContain('Fixed & Shipped');
    expect(initial.issuesLogMd).toContain(`#${agent.repo.openIssues[0].number}`);

    const afterTurn = await store.recordConversationTurn(agent.repo, {
      humanText: 'Make sure Safari cookie refresh handles SameSite=None cleanly.',
      nanoText: 'Got it, I noted the Safari SameSite cookie requirement in CONVERSATION_NOTES.md.',
      noteSummary: 'Safari cookie refresh must handle SameSite=None cleanly',
      actionItem: 'Fix Safari SameSite=None cookie refresh race',
    });

    expect(afterTurn.noteCount).toBe(1);
    expect(afterTurn.conversationNotesMd).toContain('Safari cookie refresh must handle SameSite=None cleanly');
    expect(afterTurn.conversationNotesMd).toContain('Human');
    expect(afterTurn.conversationNotesMd).toContain('Nano');

    const handoff = await store.buildHandoffPrompt(agent.repo, 'Fix auth cookie refresh');
    expect(handoff.prompt).toContain('ISSUES_LOG.md');
    expect(handoff.prompt).toContain('CONVERSATION_NOTES.md');
    expect(handoff.prompt).toContain('Safari cookie refresh must handle SameSite=None cleanly');

    // Verify files exist on disk
    const onDiskIssues = await fs.readFile(handoff.bundle.issuesLogPath, 'utf8');
    const onDiskNotes = await fs.readFile(handoff.bundle.conversationNotesPath, 'utf8');
    expect(onDiskIssues).toContain(agent.repoId);
    expect(onDiskNotes).toContain('Fix Safari SameSite=None cookie refresh race');

    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('parses both [NOTE: ...] and [DISPATCH_TASK: ...] tags and extracts actionable user notes', () => {
    const parsed = parseStructuredToolTag(
      'I logged your Safari auth note and handed off to Claude. [NOTE: Check Safari SameSite cookie] [DISPATCH_TASK: Fix Safari auth bug]',
    );
    expect(parsed.cleanText).toBe('I logged your Safari auth note and handed off to Claude.');
    expect(parsed.taggedNote).toBe('Check Safari SameSite cookie');
    expect(parsed.taggedTask).toBe('Fix Safari auth bug');

    const note = extractUserNote('Just take a note that we need retry backoff on 429 errors');
    expect(note?.summary).toContain('retry backoff');
  });
});
