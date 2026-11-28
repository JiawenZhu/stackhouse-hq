/// <reference lib="webworker" />
/**
 * Kokoro-82M open-source neural TTS worker (opt-in offline voice pack).
 * Uses compact `q8` quantized weights (~86 MB — 4x smaller and faster than fp32!)
 * so optional offline caching completes rapidly without impacting 60 FPS 3D rendering.
 */
import { KokoroTTS } from 'kokoro-js';

export type KokoroDtype = 'q8' | 'fp32';

type Request =
  | { type: 'load'; dtype?: KokoroDtype }
  | { type: 'speak'; id: number; text: string; voice: string; speed: number };

let tts: Promise<KokoroTTS> | null = null;
let device = 'wasm';

const load = (requested?: KokoroDtype) => {
  if (tts) return tts;
  const hasWebGpu = 'gpu' in self.navigator && Boolean((self.navigator as Navigator & { gpu?: unknown }).gpu);
  // Default to compact `q8` (~86 MB instead of 330 MB) unless `fp32` is already cached on disk
  const dtype: KokoroDtype = requested ?? 'q8';
  const useGpu = hasWebGpu && dtype === 'fp32';
  device = useGpu ? 'webgpu' : 'wasm';
  let lastPercent = -1;
  tts = KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype,
    device: useGpu ? 'webgpu' : 'wasm',
    progress_callback: (p: { status?: string; progress?: number }) => {
      if (p.status === 'progress' && typeof p.progress === 'number') {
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
