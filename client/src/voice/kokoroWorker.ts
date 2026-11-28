/// <reference lib="webworker" />
/**
 * Kokoro-82M open-source neural TTS worker (ported directly from CareerVivid).
 * Runs off the main thread so the 60 FPS 3D cutaway tower never stutters.
 * Uses fp32 on WebGPU (~330 MB, cached in Cache Storage) or q8 on WASM.
 */
import { env } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';
import { voiceModelCache } from './modelStore';

// Keep the model on disk (OPFS) so it downloads once per browser; Cache Storage drops a file this big.
env.useCustomCache = true;
env.customCache = voiceModelCache;

export type KokoroDtype = 'fp32' | 'q8';

type Request =
  | { type: 'load'; dtype?: KokoroDtype }
  | { type: 'speak'; id: number; text: string; voice: string; speed: number };

let tts: Promise<KokoroTTS> | null = null;
let device = 'wasm';

const load = (requested?: KokoroDtype) => {
  if (tts) return tts;
  const hasWebGpu = 'gpu' in self.navigator && Boolean((self.navigator as Navigator & { gpu?: unknown }).gpu);
  const dtype: KokoroDtype = hasWebGpu && requested !== 'q8' ? 'fp32' : 'q8';
  const onGpu = dtype === 'fp32';
  device = onGpu ? 'webgpu' : 'wasm';
  let lastPercent = -1;
  tts = KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype,
    device: onGpu ? 'webgpu' : 'wasm',
    // Only the model weights report progress: the small config/tokenizer files would make the bar jump to 100%.
    progress_callback: (p: { status?: string; progress?: number; total?: number }) => {
      if (p.status === 'progress' && typeof p.progress === 'number' && (p.total ?? 0) > 5_000_000) {
        const percent = Math.floor(p.progress);
        if (percent !== lastPercent) {
          lastPercent = percent;
          self.postMessage({ type: 'progress', percent });
        }
      }
    },
  });
  return tts;
};

self.onmessage = async (event: MessageEvent<Request>) => {
  const msg = event.data;
  try {
    if (msg.type === 'load') {
      const engine = await load(msg.dtype);
      await engine.generate('Hi.', { voice: 'af_heart' as never });
      self.postMessage({ type: 'ready', device });
      return;
    }
    const engine = await load();
    const started = performance.now();
    const audio = await engine.generate(msg.text, { voice: msg.voice as never, speed: msg.speed });
    const samples = audio.audio as Float32Array;
    self.postMessage(
      { type: 'audio', id: msg.id, samples, sampleRate: audio.sampling_rate, ms: performance.now() - started },
      [samples.buffer],
    );
  } catch (err) {
    self.postMessage({
      type: 'error',
      id: 'id' in msg ? msg.id : null,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
