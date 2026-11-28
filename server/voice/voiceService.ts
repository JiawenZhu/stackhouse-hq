// Server-side open-source voice proxy & health service for CareerVivid's Kyutai Pocket TTS
// server (local-voice-server.py) paired with the Nano LLM status probe.

import type { VoiceBackendStatus } from '../../shared/hqTypes.ts';
import { checkNanoServerStatus } from '../ai/nano/nanoEngine.ts';

export const DEFAULT_POCKET_TTS_URL = (process.env.VOICE_SERVER_URL || 'http://127.0.0.1:8766').replace(/\/+$/, '');
export const POCKET_VOICES = ['cosette', 'fantine', 'azelma', 'eponine', 'alba', 'marius', 'jean', 'javert'] as const;

export interface PocketSynthResult {
  audio: Buffer;
  contentType: string;
  synthMs: number;
}

/** Check whether the local Kyutai Pocket TTS MLX server is up and serving voices. */
export async function probePocketTts(baseUrl = DEFAULT_POCKET_TTS_URL): Promise<{ up: boolean; voices: string[] }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1200);
  try {
    const res = await fetch(`${baseUrl}/voices`, { signal: ctrl.signal });
    if (!res.ok) return { up: false, voices: [] };
    const json = (await res.json()) as { voices?: string[] };
    return { up: true, voices: Array.isArray(json.voices) ? json.voices : [...POCKET_VOICES] };
  } catch {
    return { up: false, voices: [] };
  } finally {
    clearTimeout(timer);
  }
}

/** Synthesize a single sentence to 24 kHz PCM_16 WAV through Kyutai Pocket TTS. */
export async function synthesizeWithPocketTts(
  text: string,
  voice: string,
  baseUrl = DEFAULT_POCKET_TTS_URL,
): Promise<PocketSynthResult> {
  const cleanText = text.trim();
  if (!cleanText || cleanText.length > 1000) {
    throw new Error('text required (1-1000 chars)');
  }
  const safeVoice = (POCKET_VOICES as readonly string[]).includes(voice) ? voice : 'cosette';
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(`${baseUrl}/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText, voice: safeVoice }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      throw new Error(`Pocket TTS returned ${res.status}: ${await res.text()}`);
    }
    const audio = Buffer.from(await res.arrayBuffer());
    const headerMs = Number(res.headers.get('x-synth-ms'));
    return {
      audio,
      contentType: res.headers.get('content-type') || 'audio/wav',
      synthMs: Number.isFinite(headerMs) ? headerMs : Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Combined voice + Nano LLM backend status for the HUD and AgentVoiceModal. */
export async function getVoiceBackendStatus(
  pocketUrl = DEFAULT_POCKET_TTS_URL,
  nanoUrl?: string,
): Promise<VoiceBackendStatus> {
  const [pocket, nano] = await Promise.all([probePocketTts(pocketUrl), checkNanoServerStatus(false, nanoUrl)]);
  return {
    pocketTtsAvailable: pocket.up,
    pocketTtsUrl: pocketUrl,
    pocketVoices: pocket.voices.length > 0 ? pocket.voices : [...POCKET_VOICES],
    nanoServerAvailable: nano.available,
    nanoServerModel: nano.model,
    nanoServerUrl: nano.url,
  };
}
