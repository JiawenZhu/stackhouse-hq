/**
 * Chrome built-in Gemini Nano (Prompt API) capability check & download helper
 * ported directly from CareerVivid's `nanoSupport.ts`.
 */

export type NanoStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported';

export interface NanoSupport {
  status: NanoStatus;
  speechRecognition: boolean;
}

export interface BrowserLanguageModelSession {
  prompt(input: string, options?: { signal?: AbortSignal; responseConstraint?: unknown }): Promise<string>;
  promptStreaming?(input: string, options?: { signal?: AbortSignal }): AsyncIterable<string>;
  destroy(): void;
}

export interface BrowserLanguageModelApi {
  availability(options: unknown): Promise<string>;
  create(options: unknown): Promise<BrowserLanguageModelSession>;
}

const english = [{ type: 'text', languages: ['en'] }];

export const getBrowserLanguageModel = (): BrowserLanguageModelApi | null =>
  (globalThis as { LanguageModel?: BrowserLanguageModelApi }).LanguageModel ?? null;

export const toNanoStatus = (availability: string | null | undefined): NanoStatus => {
  if (availability === 'available' || availability === 'readily') return 'available';
  if (availability === 'downloadable' || availability === 'after-download') return 'downloadable';
  if (availability === 'downloading') return 'downloading';
  return 'unavailable';
};

export async function checkNanoSupport(): Promise<NanoSupport> {
  const speechRecognition = Boolean(
    (globalThis as Record<string, unknown>).SpeechRecognition ??
      (globalThis as Record<string, unknown>).webkitSpeechRecognition,
  );
  const lm = getBrowserLanguageModel();
  if (!lm) return { status: 'unsupported', speechRecognition };
  const availability = await Promise.race([
    lm.availability({ expectedInputs: english, expectedOutputs: english }).catch(() => 'unavailable'),
    new Promise<string>((resolve) => setTimeout(() => resolve('unavailable'), 800)),
  ]);
  return { status: toNanoStatus(availability), speechRecognition };
}

export async function downloadNano(onProgress: (fraction: number) => void): Promise<void> {
  const lm = getBrowserLanguageModel();
  if (!lm) throw new Error('Chrome built-in Gemini Nano is not supported in this browser.');
  const session = await lm.create({
    expectedInputs: english,
    expectedOutputs: english,
    monitor(monitor: EventTarget) {
      monitor.addEventListener('downloadprogress', (event) => {
        onProgress(Math.max(0, Math.min(1, (event as Event & { loaded?: number }).loaded ?? 0)));
      });
    },
  });
  session.destroy();
}
