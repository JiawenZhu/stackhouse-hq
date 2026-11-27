import { describe, expect, it, vi, afterEach } from 'vitest';
import type { RepoAgent, RepoContext } from '../../../shared/hqTypes.ts';
import {
  buildRepoSystemPrompt,
  detectCodeTaskIntent,
  formatRepoContext,
  NANO_SYSTEM_CHAR_BUDGET,
  parseStructuredToolTag,
} from './promptBuilder.ts';
import { completeNanoRepoChat, generateAmbientBanter } from './nanoEngine.ts';

const sampleRepo: RepoContext = {
  repoId: 'evan/careervivid',
  owner: 'evan',
  name: 'careervivid',
  description: 'AI career & interview studio with on-device voice agents',
  url: 'https://github.com/evan/careervivid',
  language: 'TypeScript',
  topics: ['ai', 'voice', 'react'],
  stars: 412,
  visibility: 'PRIVATE',
  defaultBranch: 'main',
  activeBranch: 'feat/voice-pipeline',
  localPath: '/tmp/careervivid',
  worktreePath: '/tmp/worktrees/careervivid',
  ciStatus: 'passing',
  recentCommits: [
    { sha: '9ab12cd34', message: 'feat: tune semantic VAD trailing pause', author: 'evan', date: '2026-11-25T10:00:00Z' },
  ],
  openPrs: [
    { number: 42, title: 'Harden auth token refresh flow', headRef: 'fix/auth-refresh', state: 'OPEN', checks: 'failing', url: 'https://github.com/evan/careervivid/pull/42', updatedAt: '2026-11-26T08:00:00Z' },
  ],
  openIssues: [
    { number: 19, title: 'Fix auth bug on Safari cookies', state: 'OPEN', labels: ['bug', 'auth'], url: 'https://github.com/evan/careervivid/issues/19', updatedAt: '2026-11-25T12:00:00Z' },
  ],
  readmeSummary: 'CareerVivid provides mock interviews powered by Gemini Nano and Kokoro-82M.',
  directoryTree: ['src/', 'server/', 'shared/', 'scripts/', 'package.json'],
  linkedRepos: ['evan/cue-flow'],
  lastSyncedAt: Date.now(),
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Nano LLM prompt builder & intent detection', () => {
  it('builds a dynamic per-repo system prompt within Gemini Nano context budget', () => {
    const prompt = buildRepoSystemPrompt(sampleRepo, 'Maya', 'claude');
    expect(prompt.length).toBeLessThanOrEqual(NANO_SYSTEM_CHAR_BUDGET);
    expect(prompt).toContain('evan/careervivid');
    expect(prompt).toContain('PR #42');
    expect(prompt).toContain('#19');
    expect(prompt).toContain('feat/voice-pipeline');
    expect(prompt).not.toContain('Hazel');
  });

  it('formats repo context cleanly and respects maxChars', () => {
    const ctx = formatRepoContext(sampleRepo, 400);
    expect(ctx.length).toBeLessThanOrEqual(400);
    expect(ctx).toContain('evan/careervivid');
  });

  it('detects Voice-to-Code task dispatch intents vs pure informational queries', () => {
    const fixIntent = detectCodeTaskIntent('Fix the auth bug and open a PR', sampleRepo);
    expect(fixIntent.shouldDispatch).toBe(true);
    expect(fixIntent.actionKind).toBe('fix');
    expect(fixIntent.taskTitle).toContain('Fix the auth bug');

    const questionIntent = detectCodeTaskIntent('What are the open pull requests right now?', sampleRepo);
    expect(questionIntent.shouldDispatch).toBe(false);
  });

  it('parses and strips [DISPATCH_TASK: ...] tags before TTS playback', () => {
    const parsed = parseStructuredToolTag(
      'Sure, I will patch the cookie refresh check now. [DISPATCH_TASK: Fix Safari auth cookie refresh]',
    );
    expect(parsed.cleanText).toBe('Sure, I will patch the cookie refresh check now.');
    expect(parsed.taggedTask).toBe('Fix Safari auth cookie refresh');
  });

  it('produces grounded local fallback replies & dispatches when Ollama is offline', async () => {
    const result = await completeNanoRepoChat({
      repo: sampleRepo,
      agentName: 'Maya',
      runtime: 'claude',
      history: [{ role: 'user', text: 'Fix the auth bug and open a PR' }],
      baseUrl: 'http://127.0.0.1:1', // guaranteed closed port
    });
    expect(result.source).toBe('local_grounded');
    expect(result.dispatch.shouldDispatch).toBe(true);
    expect(result.reply.toLowerCase()).toContain('careervivid');
  });

  it('generates ambient banter cleanly for idle agents', async () => {
    const makeAgent = (id: string, displayName: string, name: string): RepoAgent => ({
      id,
      displayName,
      roleTitle: 'Lead Engineer',
      repoId: `evan/${name}`,
      floorIndex: 2,
      deskSlotId: 'desk-1',
      runtime: 'claude',
      model: 'claude-sonnet-5',
      state: 'idle',
      anim: 'play_pool',
      currentTask: null,
      lastTool: null,
      statusDetail: 'On break',
      repo: { ...sampleRepo, repoId: `evan/${name}`, name },
      appearance: {
        gender: 'feminine',
        skinTone: '#d9a482',
        hairColor: '#241b16',
        hairStyle: 'waves',
        outfitTop: '#334155',
        outfitBottom: '#1e293b',
        jacketColor: null,
        accentColor: '#38bdf8',
        glasses: false,
        heightScale: 1,
        voiceId: 'kokoro:af_heart',
      },
      location: {
        floorIndex: 1,
        x: 0,
        y: 3.8,
        z: 0,
        yaw: 0,
        zone: 'pool_table',
        navNodeId: 'f1-pool',
        targetNodeId: null,
        path: [],
        activityLabel: 'Playing pool',
      },
      bubble: null,
      updatedAt: Date.now(),
      recentLogs: [],
    });

    const banter = await generateAmbientBanter(
      makeAgent('a', 'Maya', 'careervivid'),
      makeAgent('b', 'Liam', 'cue-flow'),
      'pool_table',
      'http://127.0.0.1:1',
    );
    expect(banter.text.length).toBeGreaterThan(8);
    expect(['nano', 'system']).toContain(banter.source);
  });
});
