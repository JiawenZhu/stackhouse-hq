// Firebase Web SDK initialization for StackHouse HQ (Zero Hardcoded Secrets).
// Reads configuration strictly from gitignored Vite environment variables (`VITE_FIREBASE_*`).
// Configures Firebase AI Logic (`@firebase/ai`) strictly in `InferenceMode.ONLY_ON_DEVICE`
// (100% local on-device Gemini Nano execution, zero cloud LLM fallback or token usage).

import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  AgentPlatformBackend,
  getAI,
  getGenerativeModel,
  InferenceMode,
  InferenceSource,
  type AI,
  type GenerativeModel,
} from 'firebase/ai';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export const FIREBASE_WEB_CONFIG: FirebaseOptions = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
};

export function isFirebaseConfigured(): boolean {
  return Boolean(
    FIREBASE_WEB_CONFIG.apiKey &&
      FIREBASE_WEB_CONFIG.projectId &&
      FIREBASE_WEB_CONFIG.appId &&
      !FIREBASE_WEB_CONFIG.apiKey.startsWith('your_'),
  );
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedAi: AI | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured()) return null;
  if (cachedApp) return cachedApp;
  const existing = getApps();
  cachedApp = existing.length > 0 ? existing[0] : initializeApp(FIREBASE_WEB_CONFIG);
  return cachedApp;
}

export function getFirebaseDb(): Firestore | null {
  if (cachedDb) return cachedDb;
  const app = getFirebaseApp();
  if (!app) return null;
  try {
    cachedDb = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    cachedDb = getFirestore(app);
  }
  return cachedDb;
}

export function getFirebaseAi(): AI | null {
  if (cachedAi) return cachedAi;
  const app = getFirebaseApp();
  if (!app) return null;
  cachedAi = getAI(app, {
    backend: new AgentPlatformBackend('global'),
  });
  return cachedAi;
}

const ON_DEVICE_LANGUAGES = [{ type: 'text' as const, languages: ['en'] }];

/**
 * Instantiate a Firebase AI Logic `GenerativeModel` locked strictly to `ONLY_ON_DEVICE`.
 * Runs 100% locally on Chrome's built-in Gemini Nano with zero cloud LLM fallback.
 */
export function createOnDeviceModel(): GenerativeModel | null {
  const ai = getFirebaseAi();
  if (!ai) return null;
  return getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: {
        expectedInputs: ON_DEVICE_LANGUAGES,
        expectedOutputs: ON_DEVICE_LANGUAGES,
      },
    },
  });
}

export { InferenceMode, InferenceSource };
