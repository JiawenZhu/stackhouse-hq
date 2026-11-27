import { beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseDisabledReason, isPermanentFirebaseError, noteFirebaseFailure, resetFirebaseAvailability } from './hybridMode';

const expired = new Error(
  'AI: Error fetching from https://firebasevertexai.googleapis.com/v1beta/...: [400 ] API key expired. Please renew the API key. [{"reason":"API_KEY_INVALID"}] (AI/fetch-error)',
);

beforeEach(() => resetFirebaseAvailability());

describe('isPermanentFirebaseError', () => {
  it('flags key and project problems', () => {
    expect(isPermanentFirebaseError(expired)).toBe(true);
    expect(isPermanentFirebaseError(new Error('[403 ] PERMISSION_DENIED: Firebase AI Logic API has not been used in project'))).toBe(true);
    expect(isPermanentFirebaseError(new Error('SERVICE_DISABLED'))).toBe(true);
  });

  it('lets transient failures retry', () => {
    expect(isPermanentFirebaseError(new Error('[429 ] Resource exhausted'))).toBe(false);
    expect(isPermanentFirebaseError(new Error('[503 ] The service is currently unavailable'))).toBe(false);
    expect(isPermanentFirebaseError(new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('noteFirebaseFailure', () => {
  it('turns Firebase off once, on a permanent error only', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(noteFirebaseFailure(new Error('[503 ] unavailable'))).toBe(false);
    expect(firebaseDisabledReason()).toBeNull();
    expect(noteFirebaseFailure(expired)).toBe(true);
    expect(firebaseDisabledReason()).toBe('Firebase API key expired');
    expect(noteFirebaseFailure(expired)).toBe(false);
  });
});

describe('without an API key', () => {
  it('starts with Firebase off', () => {
    resetFirebaseAvailability(false);
    expect(firebaseDisabledReason()).toMatch(/not configured/);
  });
});
