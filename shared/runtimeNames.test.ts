import { describe, expect, it } from 'vitest';
import { runtimeMentioned } from './runtimeNames.ts';

describe('runtimeMentioned', () => {
  it('picks the coding CLI someone names', () => {
    expect(runtimeMentioned('Ask Codex to fix the login bug')).toBe('codex');
    expect(runtimeMentioned('have claude code open a PR')).toBe('claude');
    expect(runtimeMentioned('send it to Anti-gravity')).toBe('antigravity');
    expect(runtimeMentioned('let antigravity handle it')).toBe('antigravity');
  });

  it('stays out of it when none or several are named', () => {
    expect(runtimeMentioned('fix the login bug')).toBeUndefined();
    expect(runtimeMentioned('should claude or codex do this?')).toBeUndefined();
  });
});
