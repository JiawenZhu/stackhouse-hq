// The Hybrid AI mode and whether Firebase is usable this session, kept apart from the Firebase SDK so the
// 3D shell can read and set them without downloading `firebase/*` before a voice chat opens.

import type { HybridInferenceMode } from '../../../shared/firebaseSchema';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const NOT_CONFIGURED = 'Firebase not configured (no VITE_FIREBASE_API_KEY in .env.local)';

let activeHybridMode: HybridInferenceMode = 'prefer_on_device';
let disabledReason: string | null = env.VITE_FIREBASE_API_KEY ? null : NOT_CONFIGURED;

export function getActiveHybridMode(): HybridInferenceMode {
  return activeHybridMode;
}

export function setActiveHybridMode(mode: HybridInferenceMode): void {
  activeHybridMode = mode;
}

/** Why Firebase (AI Logic and Firestore) was turned off for this page load, or null while it's usable. */
export function firebaseDisabledReason(): string | null {
  return disabledReason;
}

const PERMANENT =
  /API[_ ]key (expired|not valid|invalid)|API_KEY_INVALID|API_KEY_SERVICE_BLOCKED|PERMISSION_DENIED|SERVICE_DISABLED|has not been used in project|is disabled|billing|\[40[13] /i;

/**
 * True for errors no retry will fix this session (an expired or restricted API key, the API not enabled): every
 * later call would fail the same way, after a wasted round trip. Network blips and 429/5xx are not permanent.
 */
export function isPermanentFirebaseError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return PERMANENT.test(message);
}

/** Records a failure; a permanent one turns Firebase off until the page reloads. Returns whether it did. */
export function noteFirebaseFailure(err: unknown): boolean {
  if (disabledReason || !isPermanentFirebaseError(err)) return false;
  const message = err instanceof Error ? err.message : String(err);
  disabledReason = /expired/i.test(message)
    ? 'Firebase API key expired'
    : /API_KEY|API key/i.test(message)
      ? 'Firebase API key rejected'
      : 'Firebase AI Logic unavailable for this project';
  console.warn(`[StackHouse Hybrid AI] ${disabledReason}; using on-device Nano or the server's replies until reload.`);
  return true;
}

/** For tests: `configured` stands in for whether the build has an API key. */
export function resetFirebaseAvailability(configured = true): void {
  disabledReason = configured ? null : NOT_CONFIGURED;
}
