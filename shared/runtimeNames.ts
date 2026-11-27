// The coding CLIs' names as people say them, shared by the voice brain (browser) and the server's fallback replies.

import type { RuntimeKind } from './hqTypes.ts';

export const RUNTIME_LABEL: Record<RuntimeKind, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
  ollama: 'Ollama',
};

const RUNTIME_NAMES: Array<[RegExp, RuntimeKind]> = [
  [/\bclaude(\s*code)?\b/i, 'claude'],
  [/\bcodex\b/i, 'codex'],
  [/\banti[\s-]?gravity\b|\bagy\b/i, 'antigravity'],
  [/\bollama\b|\bgemma\b/i, 'ollama'],
];

/** The coding CLI someone named in what they said ("have Codex fix it"), if exactly one. */
export function runtimeMentioned(text: string): RuntimeKind | undefined {
  const hits = RUNTIME_NAMES.filter(([re]) => re.test(text)).map(([, id]) => id);
  return hits.length === 1 ? hits[0] : undefined;
}
