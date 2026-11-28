// Firebase Web SDK initialization for StackHouse HQ:
// 1. Firebase App (`stackhouse-hybrid-2026`)
// 2. Cloud Firestore with IndexedDB multi-tab offline persistence
// 3. Firebase AI Logic (`@firebase/ai`) Hybrid Inference (`PREFER_ON_DEVICE` -> Gemini Nano on-device
//    with automatic fallback to Cloud Gemini 3.8 Flash, plus Gemini 3.8 Flash Live). The cloud side uses the Gemini
//    Developer API (free tier); `VITE_FIREBASE_AI_BACKEND=agent-platform` switches to the paid Agent Platform API.

import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  AgentPlatformBackend,
  getAI,
  GoogleAIBackend,
  getGenerativeModel,
  getLiveGenerativeModel,
  InferenceMode,
  InferenceSource,
  type AI,
  type GenerativeModel,
  type LiveGenerativeModel,
} from 'firebase/ai';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import type { HybridInferenceMode } from '../../../shared/firebaseSchema';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export const FIREBASE_WEB_CONFIG: FirebaseOptions = {
  // No fallback: the key comes only from `.env.local` (git-ignored); without one, Firebase stays off (hybridMode.ts).
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'stackhouse-hybrid-2026.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'stackhouse-hybrid-2026',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'stackhouse-hybrid-2026.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '705176082769',
  appId: env.VITE_FIREBASE_APP_ID || '1:705176082769:web:ad959a60292867b38cdb70',
};

/** Primary cloud fallback model for Firebase AI Logic Hybrid Inference (`gemini-3.8-flash`). */
export const HYBRID_CLOUD_MODEL = env.VITE_FIREBASE_CLOUD_MODEL || 'gemini-3.8-flash';

/** Real-time bidirectional Live API model for Firebase AI Logic (`gemini-3.8-flash-live`). */
export const HYBRID_LIVE_MODEL = env.VITE_FIREBASE_LIVE_MODEL || 'gemini-3.8-flash-live';

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedAi: AI | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  const existing = getApps();
  cachedApp = existing.length > 0 ? existing[0] : initializeApp(FIREBASE_WEB_CONFIG);
  return cachedApp;
}

export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;
  const app = getFirebaseApp();
  try {
    cachedDb = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    // Fallback when Firestore is already initialized or IndexedDB is unavailable (e.g. unit tests)
    cachedDb = getFirestore(app);
  }
  return cachedDb;
}

export function getFirebaseAi(): AI {
  if (cachedAi) return cachedAi;
  const app = getFirebaseApp();
  cachedAi = getAI(app, {
    backend: env.VITE_FIREBASE_AI_BACKEND === 'agent-platform' ? new AgentPlatformBackend('global') : new GoogleAIBackend(),
  });
  return cachedAi;
}

const MODE_MAP: Record<HybridInferenceMode, InferenceMode> = {
  prefer_on_device: InferenceMode.PREFER_ON_DEVICE,
  only_on_device: InferenceMode.ONLY_ON_DEVICE,
  prefer_in_cloud: InferenceMode.PREFER_IN_CLOUD,
  only_in_cloud: InferenceMode.ONLY_IN_CLOUD,
};

const ON_DEVICE_LANGUAGES = [{ type: 'text' as const, languages: ['en'] }];

/**
 * Instantiate a Firebase AI Logic `GenerativeModel` configured for Hybrid Inference.
 * - `PREFER_ON_DEVICE`: Runs locally on Chrome's built-in Gemini Nano at $0 cost and 0 network latency
 *   when available, seamlessly falling back to `gemini-3.8-flash` in the cloud otherwise.
 */
export function createHybridModel(mode: HybridInferenceMode, systemInstruction: string): GenerativeModel {
  const ai = getFirebaseAi();
  return getGenerativeModel(ai, {
    mode: MODE_MAP[mode] ?? InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: {
      model: HYBRID_CLOUD_MODEL,
      systemInstruction,
      generationConfig: {
        temperature: 0.45,
        maxOutputTokens: 240,
        // A spoken reply needs no thinking, and thinking tokens count against maxOutputTokens (empty replies).
        thinkingConfig: { thinkingBudget: 0 },
      },
    },
    onDeviceParams: {
      createOptions: {
        expectedInputs: ON_DEVICE_LANGUAGES,
        expectedOutputs: ON_DEVICE_LANGUAGES,
      },
    },
  });
}

/**
 * Instantiate a Firebase AI Logic `LiveGenerativeModel` (`gemini-3.8-flash-live`) for low-latency
 * bidirectional cloud voice streaming.
 */
export function createLiveHybridModel(systemInstruction: string): LiveGenerativeModel {
  const ai = getFirebaseAi();
  return getLiveGenerativeModel(ai, {
    model: HYBRID_LIVE_MODEL,
    systemInstruction,
  });
}

export { InferenceMode, InferenceSource };
