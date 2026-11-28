// Open-source voice catalog ported and decoupled from CareerVivid.
// Supports Kyutai Pocket TTS (local MLX server), Kokoro-82M (in-browser ONNX WebGPU/WASM),
// and the browser's built-in SpeechSynthesis as the always-available fallback.

export type OpenVoiceProvider = 'pocket' | 'kokoro' | 'system';

export interface OpenVoiceOption {
  id: string;
  provider: OpenVoiceProvider;
  voice: string;
  name: string;
  gender: 'Female' | 'Male' | '';
  description: string;
}

const POCKET_VOICES: Array<[string, 'Female' | 'Male', string]> = [
  ['cosette', 'Female', '~195 Hz · warm'],
  ['fantine', 'Female', '~205 Hz · clear'],
  ['azelma', 'Female', '~213 Hz · bright'],
  ['eponine', 'Female', '~155 Hz · calm'],
  ['alba', 'Male', '~130 Hz · crisp'],
  ['marius', 'Male', '~140 Hz · friendly'],
  ['jean', 'Male', '~93 Hz · deep'],
  ['javert', 'Male', '~75 Hz · resonant'],
];

const KOKORO_VOICES: Array<[string, string, 'Female' | 'Male', string, string]> = [
  ['af_heart', 'Heart', 'Female', 'US', 'A'],
  ['am_puck', 'Puck', 'Male', 'US', 'C+'],
  ['af_bella', 'Bella', 'Female', 'US', 'A-'],
  ['am_michael', 'Michael', 'Male', 'US', 'C+'],
  ['bf_emma', 'Emma', 'Female', 'UK', 'B-'],
  ['am_fenrir', 'Fenrir', 'Male', 'US', 'C+'],
  ['af_nicole', 'Nicole', 'Female', 'US', 'B-'],
  ['af_sarah', 'Sarah', 'Female', 'US', 'C+'],
  ['bm_george', 'George', 'Male', 'UK', 'C'],
  ['af_nova', 'Nova', 'Female', 'US', 'C'],
  ['bf_isabella', 'Isabella', 'Female', 'UK', 'C'],
  ['bm_fable', 'Fable', 'Male', 'UK', 'C'],
];

export const VOICE_OPTIONS: OpenVoiceOption[] = [
  ...POCKET_VOICES.map(([voice, gender, pitch]): OpenVoiceOption => ({
    id: `pocket:${voice}`,
    provider: 'pocket',
    voice,
    name: `${voice[0].toUpperCase()}${voice.slice(1)} (Pocket)`,
    gender,
    description: `Kyutai Pocket TTS · ${pitch}`,
  })),
  ...KOKORO_VOICES.map(([voice, name, gender, accent]): OpenVoiceOption => ({
    id: `kokoro:${voice}`,
    provider: 'kokoro',
    voice,
    name: `${name} (${accent} Neural)`,
    gender,
    description: `Instant Chirp3-HD Cloud / Cached Kokoro-82M · ${accent}`,
  })),
  {
    id: 'system',
    provider: 'system',
    voice: '',
    name: 'Browser Voice',
    gender: '',
    description: 'Built-in SpeechSynthesis fallback',
  },
];

export const ON_DEVICE_VOICES = VOICE_OPTIONS.filter((v) => v.provider === 'kokoro').slice(0, 6);
export const POCKET_VOICE_OPTIONS = VOICE_OPTIONS.filter((v) => v.provider === 'pocket');
export const DEFAULT_ON_DEVICE_VOICE_ID = 'kokoro:am_puck';
export const DEFAULT_POCKET_VOICE_ID = 'pocket:cosette';

export function findVoice(id: string): OpenVoiceOption {
  return VOICE_OPTIONS.find((v) => v.id === id) ?? VOICE_OPTIONS.find((v) => v.id === DEFAULT_ON_DEVICE_VOICE_ID)!;
}

export function onDeviceVoiceId(voiceId: string | null | undefined): string {
  if (voiceId && VOICE_OPTIONS.some((v) => v.id === voiceId)) return voiceId;
  return DEFAULT_ON_DEVICE_VOICE_ID;
}

/** Deterministically pick a distinct open-source voice matching an agent's gender & repo name. */
export function assignVoiceForRepo(
  repoId: string,
  gender: 'feminine' | 'masculine',
  preferPocket = false,
): string {
  let hash = 2166136261;
  for (let i = 0; i < repoId.length; i++) {
    hash ^= repoId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const targetGender = gender === 'feminine' ? 'Female' : 'Male';
  const pool = VOICE_OPTIONS.filter(
    (v) => v.provider === (preferPocket ? 'pocket' : 'kokoro') && v.gender === targetGender,
  );
  if (pool.length === 0) return DEFAULT_ON_DEVICE_VOICE_ID;
  return pool[Math.abs(hash) % pool.length].id;
}
