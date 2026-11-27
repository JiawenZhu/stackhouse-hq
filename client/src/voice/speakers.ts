/**
 * Open-source browser voice synthesis & real-time lip-sync analyser (ported from CareerVivid).
 *
 * - `pocket`: Kyutai Pocket TTS (100M, MLX on Apple Silicon) via `/api/hq/voice/local-tts`.
 * - `kokoro`: Kokoro-82M ONNX neural TTS running locally in a Web Worker (`kokoroWorker.ts`).
 * - `system`: Browser `speechSynthesis` immediate zero-latency fallback so agents are never silent.
 */

import { findVoice } from './voiceCatalog';

export interface VisemeFrame {
  /** Overall normalized RMS loudness (0..1). */
  level: number;
  /** Vertical jaw opening driven by low-mid vowel energy (0..1). */
  jawOpen: number;
  /** Lip rounding / O-shape driven by lower-formant energy (0..1). */
  lipRound: number;
  /** Lip widening / E-I-sibilant energy (0..1). */
  lipWide: number;
}

export interface Speaker {
  say(text: string, onStart: () => void): Promise<void>;
  /** 0-1 loudness of currently playing speech, for lip-sync. */
  level(): number;
  /** Real-time viseme weights for high-detail 3D avatar mouth movement. */
  viseme(): VisemeFrame;
  cancel(): void;
  stop(): void;
}

export const ZERO_VISEME: VisemeFrame = { level: 0, jawOpen: 0, lipRound: 0, lipWide: 0 };

// ---------- System Voice Fallback ----------

function pickSystemVoice(gender: 'Female' | 'Male' | ''): SpeechSynthesisVoice | undefined {
  if (typeof speechSynthesis === 'undefined') return undefined;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
  const names =
    gender === 'Male'
      ? ['Daniel', 'Alex', 'Aaron', 'Arthur', 'Google UK English Male', 'Fred']
      : ['Samantha', 'Ava', 'Zoe', 'Allison', 'Google US English', 'Karen', 'Serena'];
  for (const name of names) {
    const v = voices.find((x) => x.name.includes(name) && x.lang === 'en-US') ?? voices.find((x) => x.name.includes(name));
    if (v) return v;
  }
  return voices.find((v) => v.lang === 'en-US' && v.localService) ?? voices[0];
}

export const systemSentenceTimeoutMs = (text: string) => Math.max(2500, text.length * 90) + 3000;

export class SystemSpeaker implements Speaker {
  private chain: Promise<void> = Promise.resolve();
  private stopped = false;
  private loudness = 0;
  private speakingUntil = 0;
  private current: SpeechSynthesisUtterance | null = null;
  private phase = 0;

  constructor(private preferredGender: 'Female' | 'Male' | '' = '') {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  say(text: string, onStart: () => void) {
    this.chain = this.chain.then(
      () =>
        new Promise<void>((resolve) => {
          if (this.stopped || typeof speechSynthesis === 'undefined') return resolve();
          const u = new SpeechSynthesisUtterance(text);
          this.current = u;
          const voice = pickSystemVoice(this.preferredGender);
          if (voice) u.voice = voice;
          u.rate = 1.04;
          u.volume = 1;
          let finished = false;
          const done = () => {
            if (finished) return;
            finished = true;
            window.clearTimeout(watchdog);
            this.speakingUntil = 0;
            if (this.current === u) this.current = null;
            resolve();
          };
          const watchdog = window.setTimeout(done, systemSentenceTimeoutMs(text));
          u.onstart = () => {
            onStart();
            this.loudness = 0.42;
            this.speakingUntil = performance.now() + Math.max(1500, text.length * 75);
          };
          u.onboundary = () => {
            this.loudness = 0.3 + Math.random() * 0.38;
            this.phase += 1.4;
            this.speakingUntil = Math.max(this.speakingUntil, performance.now() + 600);
          };
          u.onend = done;
          u.onerror = done;
          if (speechSynthesis.paused) speechSynthesis.resume();
          speechSynthesis.speak(u);
        }),
    );
    return this.chain;
  }

  level() {
    const now = performance.now();
    if (now > this.speakingUntil) return 0;
    this.loudness *= 0.92;
    return Math.min(1, Math.max(0.06, this.loudness) * (0.72 + 0.28 * Math.sin(now / 52)));
  }

  viseme(): VisemeFrame {
    const lvl = this.level();
    if (lvl <= 0.01) return ZERO_VISEME;
    const t = performance.now() / 85 + this.phase;
    return {
      level: lvl,
      jawOpen: Math.min(1, lvl * (0.85 + 0.35 * Math.abs(Math.sin(t)))),
      lipRound: Math.min(1, lvl * (0.45 + 0.45 * Math.max(0, Math.cos(t * 0.7)))),
      lipWide: Math.min(1, lvl * (0.4 + 0.4 * Math.max(0, Math.sin(t * 1.3)))),
    };
  }

  cancel() {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.speakingUntil = 0;
  }

  stop() {
    this.stopped = true;
    this.cancel();
  }
}

// ---------- Kokoro-82M WebGPU/WASM Engine ----------

type WorkerReply =
  | { type: 'progress'; percent: number }
  | { type: 'ready'; device: string }
  | { type: 'audio'; id: number; samples: Float32Array; sampleRate: number; ms: number }
  | { type: 'error'; id: number | null; message: string };

class KokoroEngine {
  private worker: Worker | null = null;
  private loading: Promise<string> | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: { samples: Float32Array; sampleRate: number; ms: number }) => void; reject: (e: Error) => void }
  >();
  private progressListeners = new Set<(percent: number) => void>();
  private loadFailed: ((error: Error) => void) | null = null;
  device: string | null = null;
  percent = 0;

  private ensureWorker() {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./kokoroWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        this.percent = msg.percent;
        this.progressListeners.forEach((fn) => fn(msg.percent));
      } else if (msg.type === 'audio') {
        this.pending.get(msg.id)?.resolve(msg);
        this.pending.delete(msg.id);
      } else if (msg.type === 'error' && msg.id != null) {
        this.pending.get(msg.id)?.reject(new Error(msg.message));
        this.pending.delete(msg.id);
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      const error = new Error(event.message || 'Kokoro voice worker failed to start');
      this.loadFailed?.(error);
      this.pending.forEach(({ reject }) => reject(error));
      this.pending.clear();
      this.worker = null;
      this.loading = null;
    };
    this.worker = worker;
    return worker;
  }

  load(onProgress?: (percent: number) => void): Promise<string> {
    if (onProgress) this.progressListeners.add(onProgress);
    if (this.device) return Promise.resolve(this.device);
    if (!this.loading) {
      const worker = this.ensureWorker();
      this.loading = new Promise<string>((resolve, reject) => {
        this.loadFailed = reject;
        const listener = (event: MessageEvent<WorkerReply>) => {
          const msg = event.data;
          if (msg.type === 'ready') {
            worker.removeEventListener('message', listener);
            this.device = msg.device;
            resolve(msg.device);
          }
          if (msg.type === 'error' && msg.id == null) {
            worker.removeEventListener('message', listener);
            this.loading = null;
            reject(new Error(msg.message));
          }
        };
        worker.addEventListener('message', listener);
        void evictStaleKokoroWeights()
          .then(() => this.cachedModel())
          .then(async (inCache) => [await voiceModelPlan(inCache), inCache] as const)
          .then(([plan]) => {
            if (!plan.dtype) {
              worker.removeEventListener('message', listener);
              this.loading = null;
              reject(new Error('WebGPU or storage unavailable for Kokoro-82M'));
              return;
            }
            worker.postMessage({ type: 'load', dtype: plan.dtype });
          });
      });
    }
    return this.loading;
  }

  unsubscribe(fn: (percent: number) => void) {
    this.progressListeners.delete(fn);
  }

  async cached(): Promise<boolean> {
    return (await this.cachedModel()) !== null;
  }

  async cachedModel(): Promise<'fp32' | null> {
    try {
      if (typeof caches === 'undefined') return null;
      const keys = (await (await caches.open('transformers-cache')).keys()).map((request) => request.url);
      const kokoroFiles = keys.filter((url) => url.includes('Kokoro-82M'));
      if (kokoroFiles.some((url) => url.endsWith('/model.onnx'))) return 'fp32';
      return null;
    } catch {
      return null;
    }
  }

  preload() {
    void this.load().catch(() => undefined);
  }

  synthesize(text: string, voice: string, speed = 1) {
    const id = this.nextId++;
    return new Promise<{ samples: Float32Array; sampleRate: number; ms: number }>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ensureWorker().postMessage({ type: 'speak', id, text, voice, speed });
    });
  }
}

export const kokoro = new KokoroEngine();

export async function evictStaleKokoroWeights(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open('transformers-cache');
    const requests = await cache.keys();
    await Promise.all(
      requests
        .filter((req) => req.url.includes('Kokoro-82M') && req.url.endsWith('.onnx') && !req.url.endsWith('/model.onnx'))
        .map((req) => cache.delete(req)),
    );
  } catch {
    // cache unavailable
  }
}

const FULL_MODEL_MIN_FREE_BYTES = 400 * 1024 * 1024;
const hasWebGpu = () => typeof navigator !== 'undefined' && 'gpu' in navigator && Boolean((navigator as Navigator & { gpu?: unknown }).gpu);

export async function voiceModelPlan(
  inCache: 'fp32' | null = null,
  gpu: boolean = hasWebGpu(),
): Promise<{ dtype: 'fp32' | null; freeBytes: number | null }> {
  let freeBytes: number | null = null;
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota != null) freeBytes = estimate.quota - (estimate.usage ?? 0);
  } catch {
    // assume room
  }
  try {
    void navigator.storage?.persist?.();
  } catch {
    // not offered
  }
  if (!gpu) return { dtype: null, freeBytes };
  if (inCache === 'fp32') return { dtype: 'fp32', freeBytes };
  const roomForFull = freeBytes === null || freeBytes >= FULL_MODEL_MIN_FREE_BYTES;
  return { dtype: roomForFull ? 'fp32' : null, freeBytes };
}

// ---------- Queued WebAudio Speaker with Live Viseme Extraction ----------

const SYNTHESIS_TIMEOUT_MS = 12_000;
const RESUME_TIMEOUT_MS = 2_000;

const within = <T,>(promise: Promise<T>, ms: number, what: string) =>
  new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });

export class QueuedAudioSpeaker implements Speaker {
  protected ctx = new AudioContext();
  private analyser = this.ctx.createAnalyser();
  private timeBuffer = new Uint8Array(512);
  private freqBuffer = new Uint8Array(256);
  private chain: Promise<void> = Promise.resolve();
  private playing = new Set<AudioBufferSourceNode>();
  private stopped = false;
  private generation = 0;
  private fallback: Speaker | null = null;
  private failedOver = false;

  constructor(
    private synthesize: (text: string, ctx: AudioContext) => Promise<AudioBuffer>,
    private makeFallback: () => Speaker = () => new SystemSpeaker(),
  ) {
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.35;
    this.analyser.connect(this.ctx.destination);
  }

  get usingFallback() {
    return this.failedOver;
  }

  private fallbackSpeaker() {
    this.fallback ??= this.makeFallback();
    return this.fallback;
  }

  say(text: string, onStart: () => void) {
    const generation = this.generation;
    const audio = this.failedOver ? null : this.synthesize(text, this.ctx);
    audio?.catch(() => undefined);
    this.chain = this.chain
      .then(async () => {
        if (this.stopped || generation !== this.generation) return;
        if (this.failedOver || !audio) return this.fallbackSpeaker().say(text, onStart);
        let buffer: AudioBuffer;
        try {
          buffer = await within(audio, SYNTHESIS_TIMEOUT_MS, 'Synthesizing sentence');
          if (this.stopped || generation !== this.generation) return;
          if (this.ctx.state !== 'running') await within(this.ctx.resume(), RESUME_TIMEOUT_MS, 'Starting audio output');
          if (this.ctx.state !== 'running') throw new Error(`Audio output is ${this.ctx.state}`);
        } catch (err) {
          if (this.stopped || generation !== this.generation) return;
          console.warn('[StackHouse Voice] Neural TTS failed; switching to fallback voice.', err);
          this.failedOver = true;
          return this.fallbackSpeaker().say(text, onStart);
        }
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(this.analyser);
        await new Promise<void>((resolve) => {
          source.onended = () => {
            this.playing.delete(source);
            resolve();
          };
          this.playing.add(source);
          source.start();
          onStart();
        });
      })
      .catch((err) => {
        console.warn('[StackHouse Voice] Could not speak sentence:', err);
      });
    return this.chain;
  }

  level() {
    if (this.failedOver) return this.fallback?.level() ?? 0;
    if (!this.playing.size) return 0;
    this.analyser.getByteTimeDomainData(this.timeBuffer);
    let sum = 0;
    for (let i = 0; i < this.timeBuffer.length; i++) {
      const v = (this.timeBuffer[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / this.timeBuffer.length) * 2.8);
  }

  viseme(): VisemeFrame {
    if (this.failedOver) return this.fallback?.viseme() ?? ZERO_VISEME;
    if (!this.playing.size) return ZERO_VISEME;
    const lvl = this.level();
    this.analyser.getByteFrequencyData(this.freqBuffer);
    // Approximate vowel formants from FFT bins (sampleRate ~48kHz, bin ~93Hz):
    // low (180-750Hz) -> lipRound/jaw, mid (750-2400Hz) -> jawOpen, high (2400-6000Hz) -> lipWide/fricatives
    const avg = (a: number, b: number) => {
      let s = 0;
      const end = Math.min(b, this.freqBuffer.length);
      for (let i = a; i < end; i++) s += this.freqBuffer[i];
      return end > a ? s / ((end - a) * 255) : 0;
    };
    const low = avg(2, 9);
    const mid = avg(9, 26);
    const high = avg(26, 64);
    return {
      level: lvl,
      jawOpen: Math.min(1, lvl * 0.65 + mid * 0.9),
      lipRound: Math.min(1, low * 1.15),
      lipWide: Math.min(1, high * 1.35),
    };
  }

  cancel() {
    this.generation += 1;
    this.playing.forEach((s) => {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    });
    this.fallback?.cancel();
  }

  stop() {
    this.stopped = true;
    this.cancel();
    this.playing.clear();
    this.fallback?.stop();
    void this.ctx.close().catch(() => undefined);
  }
}

const onDeviceFallback = (gender: 'Female' | 'Male' | '' = ''): Speaker =>
  kokoro.device ? new KokoroSpeaker(gender === 'Male' ? 'am_puck' : 'af_heart') : new SystemSpeaker(gender);

export class KokoroSpeaker extends QueuedAudioSpeaker {
  constructor(voice = 'af_heart', gender: 'Female' | 'Male' | '' = '') {
    super(
      async (text, ctx) => {
        const { samples, sampleRate } = await kokoro.synthesize(text, voice);
        const buffer = ctx.createBuffer(1, samples.length, sampleRate);
        buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
        return buffer;
      },
      () => new SystemSpeaker(gender),
    );
  }
}

export class NaturalWhenReadySpeaker implements Speaker {
  private current: Speaker;
  private natural: boolean;
  private pending = 0;

  constructor(private voice = 'af_heart', private gender: 'Female' | 'Male' | '' = '') {
    this.natural = Boolean(kokoro.device);
    this.current = this.natural ? new KokoroSpeaker(voice, gender) : new SystemSpeaker(gender);
  }

  get usingNaturalVoice() {
    return this.natural;
  }

  say(text: string, onStart: () => void) {
    if (!this.natural && this.pending === 0 && kokoro.device) {
      this.current.stop();
      this.current = new KokoroSpeaker(this.voice, this.gender);
      this.natural = true;
    }
    this.pending += 1;
    return this.current.say(text, onStart).finally(() => {
      this.pending -= 1;
    });
  }

  level() {
    return this.current.level();
  }
  viseme() {
    return this.current.viseme();
  }
  cancel() {
    this.current.cancel();
  }
  stop() {
    this.current.stop();
  }
}

/** StackHouse Express proxy to CareerVivid's Kyutai Pocket TTS server. */
export const LOCAL_TTS_ROUTE = '/api/hq/voice/local-tts';

export class PocketSpeaker extends QueuedAudioSpeaker {
  constructor(voice: string, gender: 'Female' | 'Male' | '' = '') {
    super(
      async (text, ctx) => {
        const response = await fetch(`${LOCAL_TTS_ROUTE}/speak`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice }),
        });
        if (!response.ok) throw new Error(`Pocket TTS failed: ${response.status}`);
        return ctx.decodeAudioData(await response.arrayBuffer());
      },
      () => onDeviceFallback(gender),
    );
  }
}

export const localVoiceServerUp = () => fetch(`${LOCAL_TTS_ROUTE}/voices`).then((r) => r.ok, () => false);

export function createSpeaker(voiceId: string): Speaker {
  const option = findVoice(voiceId);
  if (option.provider === 'pocket') return new PocketSpeaker(option.voice, option.gender);
  if (option.provider === 'kokoro') return new NaturalWhenReadySpeaker(option.voice, option.gender);
  return new SystemSpeaker(option.gender);
}

export function unlockAudio() {
  try {
    if (typeof speechSynthesis !== 'undefined') {
      if (speechSynthesis.paused) speechSynthesis.resume();
      const silent = new SpeechSynthesisUtterance(' ');
      silent.volume = 0;
      speechSynthesis.speak(silent);
    }
  } catch {
    // no speech synthesis
  }
  try {
    const ctx = new AudioContext();
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, 22050);
    source.connect(ctx.destination);
    source.start();
    void ctx.resume().catch(() => undefined);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1000);
  } catch {
    // no Web Audio
  }
}

export const systemVoiceAvailable = () =>
  typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
