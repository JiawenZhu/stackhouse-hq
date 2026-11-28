// Pure per-repository Presenter & Note-Taker prompt builder for Gemini Nano / local Nano LLM.
// Nano presents what has been fixed vs unfixed from ISSUES_LOG.md, captures structured engineering
// notes into CONVERSATION_NOTES.md, and hands off work cleanly to frontier coding agents
// (Claude Code, Codex, Antigravity, Ollama).

import type { RepoAgent, RepoContext, RuntimeKind, VoiceTaskDispatch } from '../../../shared/hqTypes.ts';

/** Gemini Nano's whole context window is 9,216 tokens; leave ample room for chat turns. */
export const NANO_SYSTEM_CHAR_BUDGET = 7200;

export const SPOKEN_STYLE_RULES = `
This is a live voice briefing with the engineering lead. Everything you speak is read aloud by a speech synthesizer:
- Plain spoken sentences only. No markdown, no bullet lists, no headings, no emoji, no code fences, no stage directions.
- Keep each reply to 1 to 3 concise, natural sentences.
- Sound like a sharp, calm engineering coordinator presenting status and taking clear notes.
- Write only what you speak. Never prefix your reply with a speaker label like "Agent:" or "Julian:".`;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…` : text;

/** Format live RepoContext + fixed vs unfixed status for Nano's presenter role. */
export function formatRepoContext(repo: RepoContext, maxChars = 3600): string {
  const lines: string[] = [
    `Repository: ${repo.repoId} (${repo.visibility.toLowerCase()}, ${repo.language || 'Unknown'}, stars: ${repo.stars})`,
    `Description: ${repo.description || 'No description provided.'}`,
    `Branch: ${repo.activeBranch} (default: ${repo.defaultBranch}) · CI: ${repo.ciStatus}`,
  ];
  if (repo.directoryTree.length > 0) {
    lines.push(`Structure: ${repo.directoryTree.slice(0, 14).join(', ')}`);
  }
  if (repo.recentCommits.length > 0) {
    lines.push(
      'FIXED / RECENTLY SHIPPED:',
      ...repo.recentCommits
        .slice(0, 4)
        .map((c) => `- [FIXED] ${c.sha.slice(0, 7)} ${clip(c.message.replace(/\s+/g, ' '), 88)}`),
    );
  }
  if (repo.openIssues.length > 0) {
    lines.push(
      'NOT FIXED YET (OPEN ISSUES):',
      ...repo.openIssues
        .slice(0, 5)
        .map((i) => `- [OPEN] #${i.number} "${clip(i.title, 75)}"`),
    );
  } else {
    lines.push('NOT FIXED YET (OPEN ISSUES): none.');
  }
  if (repo.openPrs.length > 0) {
    lines.push(
      'OPEN PULL REQUESTS:',
      ...repo.openPrs
        .slice(0, 4)
        .map((p) => `- PR #${p.number} "${clip(p.title, 75)}" [branch: ${p.headRef}, checks: ${p.checks}]`),
    );
  }
  if (repo.readmeSummary.trim()) {
    lines.push(`README: ${clip(repo.readmeSummary.replace(/\s+/g, ' ').trim(), 600)}`);
  }
  return clip(`<repo_context>\n${lines.join('\n')}\n</repo_context>`, maxChars);
}

/**
 * Presenter + Note-Taker system prompt for Nano:
 * - Presents clearly what has been fixed vs what is still unfixed.
 * - Takes structured notes from real user feedback (`[NOTE: ...]`) into CONVERSATION_NOTES.md.
 * - Hands off coding tasks (`[DISPATCH_TASK: ...]`) to Claude Code / Codex / Antigravity / Ollama.
 */
export function buildRepoSystemPrompt(
  repo: RepoContext,
  agentName: string,
  runtime: RuntimeKind,
  extraStatus?: string,
): string {
  const header = `You are ${agentName}, the live voice presenter and note-taker for GitHub repository ${repo.repoId}. You do NOT edit code directly — the real coding agent (${runtime}) does the implementation using your Markdown notes (ISSUES_LOG.md and CONVERSATION_NOTES.md).
Your two jobs:
1. PRESENT STATUS clearly: explain what has already been fixed/shipped and what is still unfixed or failing using only the real repo context below.
2. TAKE NOTES for the coding agent: whenever the user shares feedback, bug details, requirements, or priorities, briefly confirm you logged it and append [NOTE: <concise user requirement/intent>] at the end of your reply so it is saved to CONVERSATION_NOTES.md.
If the user explicitly asks to fix, build, or hand off to the coding agent now, confirm that you saved their notes and are handing off to ${runtime}, and append [DISPATCH_TASK: <short actionable task>] at the end.`;
  const statusLine = extraStatus ? `\nCurrent live status: ${extraStatus}` : '';
  const body = `${header}${statusLine}\n\n${formatRepoContext(repo)}\n${SPOKEN_STYLE_RULES}`;
  return body.slice(0, NANO_SYSTEM_CHAR_BUDGET);
}

const DISPATCH_TAG_RE = /\[DISPATCH_TASK:\s*([^\]]+?)\s*\]/i;
const NOTE_TAG_RE = /\[NOTE:\s*([^\]]+?)\s*\]/i;

/**
 * Extract and strip `[NOTE: ...]` and `[DISPATCH_TASK: ...]` control directives
 * before the speech synthesizer reads the response aloud.
 */
export function parseStructuredToolTag(modelText: string): {
  cleanText: string;
  taggedTask: string | null;
  taggedNote: string | null;
} {
  const taskMatch = modelText.match(DISPATCH_TAG_RE);
  const noteMatch = modelText.match(NOTE_TAG_RE);
  const cleanText = modelText
    .replace(DISPATCH_TAG_RE, '')
    .replace(NOTE_TAG_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return {
    cleanText,
    taggedTask: taskMatch?.[1]?.trim() || null,
    taggedNote: noteMatch?.[1]?.trim() || null,
  };
}

/** Extract a concise note summary from a user's spoken/typed message whenever they share intent or feedback. */
export function extractUserNote(utterance: string): { summary: string; actionItem?: string } | null {
  const clean = utterance.trim();
  if (clean.length < 10) return null;
  // Ignore trivial greetings / status-only checks unless they state a requirement or problem
  const greetingOnly = /^(hi|hello|hey|status|what'?s up|how is it going|good job|thanks|thank you)[.!?]*$/i;
  if (greetingOnly.test(clean)) return null;

  const isActionable =
    /\b(fix|patch|bug|broken|issue|error|fail|should|need|want|make sure|add|build|update|change|refactor|improve|note|remember|don't forget|open a pr|hand off)\b/i.test(
      clean,
    );
  if (!isActionable) return null;

  const normalized = clip(
    clean.replace(/^(please|can you|could you|note that|remember to|make sure to)\s+/i, '').replace(/[.?!]+$/, ''),
    120,
  );
  const summary = normalized.charAt(0).toUpperCase() + normalized.slice(1);
  return {
    summary,
    actionItem: summary,
  };
}

const ACTION_VERBS: Array<{
  kind: VoiceTaskDispatch['actionKind'];
  pattern: RegExp;
  confidence: number;
}> = [
  {
    kind: 'fix',
    pattern: /\b(fix|patch|debug|resolve|repair|hotfix|unbreak|solve)\b/i,
    confidence: 0.92,
  },
  {
    kind: 'pr',
    pattern: /\b(open a pr|create a pr|submit a pr|make a pull request|open pull request|ship a pr|merge)\b/i,
    confidence: 0.94,
  },
  {
    kind: 'feature',
    pattern: /\b(build|implement|add|create|wire up|write|ship|scaffold|introduce|support|hand off|send to)\b/i,
    confidence: 0.88,
  },
  {
    kind: 'refactor',
    pattern: /\b(refactor|clean up|optimize|migrate|upgrade|rewrite|extract|simplify|harden)\b/i,
    confidence: 0.86,
  },
  {
    kind: 'test',
    pattern: /\b(add tests|write tests|run tests|fix tests|test suite|add unit tests|verify tests)\b/i,
    confidence: 0.84,
  },
  {
    kind: 'review',
    pattern: /\b(audit|review pr|review the code|check security|inspect pr)\b/i,
    confidence: 0.78,
  },
];

const PURE_QUESTION_PREFIX =
  /^(what|which|who|where|when|why|how many|tell me about|walk me through|summarize|explain|status|how is|how's|are there|do we have|list)\b/i;

const NOTE_ONLY_PREFIX =
  /^(just take a note|take a note|note down|jot down|save a note|log this note|record that|remember that)\b/i;

const IMPERATIVE_TRIGGER =
  /\b(please|can you|could you|go ahead and|let's|start|dispatch|hand off|work on|tackle|take care of|open a pr|and open a pr|on this repo)\b/i;

export function detectCodeTaskIntent(utterance: string, repo: RepoContext): VoiceTaskDispatch {
  const clean = utterance.trim();
  if (!clean || clean.length < 6) {
    return { shouldDispatch: false, actionKind: 'feature', taskTitle: '', taskPrompt: '', confidence: 0 };
  }

  // If the user explicitly asks Nano to only take a note, save it to CONVERSATION_NOTES.md without launching CLI yet!
  if (NOTE_ONLY_PREFIX.test(clean)) {
    return { shouldDispatch: false, actionKind: 'review', taskTitle: '', taskPrompt: '', confidence: 0.15 };
  }

  const looksLikeInfoQuestion = PURE_QUESTION_PREFIX.test(clean) && !IMPERATIVE_TRIGGER.test(clean);
  if (looksLikeInfoQuestion) {
    return { shouldDispatch: false, actionKind: 'review', taskTitle: '', taskPrompt: '', confidence: 0.1 };
  }

  for (const rule of ACTION_VERBS) {
    if (rule.pattern.test(clean)) {
      const normalizedTitle = clip(
        clean
          .replace(/^(hey\s+\w+,?\s*)?(please|can you|could you|go ahead and|i need you to)\s+/i, '')
          .replace(/[.?!]+$/, ''),
        84,
      );
      const taskTitle = normalizedTitle.charAt(0).toUpperCase() + normalizedTitle.slice(1);
      const taskPrompt = [
        `Repository: ${repo.repoId} (branch: ${repo.activeBranch})`,
        `Voice instruction from engineering lead: "${clean}"`,
        `Read ISSUES_LOG.md and CONVERSATION_NOTES.md for full human intent and historical logs before editing.`,
      ].join('\n');
      return {
        shouldDispatch: true,
        actionKind: rule.kind,
        taskTitle,
        taskPrompt,
        confidence: rule.confidence,
      };
    }
  }

  return { shouldDispatch: false, actionKind: 'feature', taskTitle: '', taskPrompt: '', confidence: 0 };
}

export function buildBanterPrompt(agentA: RepoAgent, agentB: RepoAgent, zone: string): string {
  return `Write one super-short, natural engineering banter line (max 14 words, plain text, no quotes) that ${agentA.displayName} (lead of ${agentA.repo.name}, ${agentA.repo.language}) says to ${agentB.displayName} (lead of ${agentB.repo.name}, ${agentB.repo.language}) while hanging out at the ${zone}. Mention something light about commits, PRs, CI, coffee, or the game.`;
}
