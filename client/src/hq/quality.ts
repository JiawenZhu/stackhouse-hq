// The tower's graphics tiers (Low / Medium / High, or Auto) and Auto's governor, pure. Each tier says how sharp the
// picture is and which effects run; Auto starts from what the device looks able to do, steps down after a few slow
// seconds and tries one step up after a long smooth spell, giving up on a step that didn't hold.

export type QualityTier = 'low' | 'medium' | 'high';
export type QualitySetting = QualityTier | 'auto';

export interface TierSpec {
  /** Canvas pixel ratio range. */
  dpr: [number, number];
  shadowMapSize: number;
  /** PCF soft-shadow radius in texels. */
  shadowRadius: number;
  /** Post-processing at all (Low draws straight to the screen with the canvas' own antialiasing). */
  post: boolean;
  ao: boolean;
  aoSamples: number;
  msaa: number;
  smaa: boolean;
  /** Film grain and lens fringe. */
  lens: boolean;
  /** Dust in the air indoors. */
  dust: boolean;
  /** Raindrops when it rains. */
  rainDrops: number;
  anisotropy: number;
}

export const TIERS: Record<QualityTier, TierSpec> = {
  low: {
    dpr: [1, 1],
    shadowMapSize: 1024,
    shadowRadius: 1.5,
    post: false,
    ao: false,
    aoSamples: 0,
    msaa: 0,
    smaa: false,
    lens: false,
    dust: false,
    rainDrops: 1800,
    anisotropy: 4,
  },
  medium: {
    dpr: [1, 1.5],
    shadowMapSize: 2048,
    shadowRadius: 2.5,
    post: true,
    ao: true,
    aoSamples: 8,
    msaa: 0,
    smaa: true,
    lens: false,
    dust: true,
    rainDrops: 4500,
    anisotropy: 8,
  },
  high: {
    dpr: [1, 2],
    shadowMapSize: 4096,
    shadowRadius: 3,
    post: true,
    ao: true,
    aoSamples: 14,
    msaa: 4,
    smaa: false,
    lens: true,
    dust: true,
    rainDrops: 9000,
    anisotropy: 16,
  },
};

const ORDER: QualityTier[] = ['low', 'medium', 'high'];
const STORAGE_KEY = 'stackhouse.graphics';

export function loadQualitySetting(storage: Pick<Storage, 'getItem'> | null): QualitySetting {
  const v = storage?.getItem(STORAGE_KEY);
  return v === 'low' || v === 'medium' || v === 'high' || v === 'auto' ? v : 'auto';
}

export function saveQualitySetting(storage: Pick<Storage, 'setItem'> | null, v: QualitySetting): void {
  try {
    storage?.setItem(STORAGE_KEY, v);
  } catch {
    // private mode: the choice lasts this visit
  }
}

/** Auto's first guess: phones and small machines start on Low, the rest on Medium (High is earned). */
export function autoStartTier(device: { cores: number; touch: boolean; width: number }): QualityTier {
  if (device.touch && device.width < 900) return 'low';
  if (device.cores > 0 && device.cores <= 4) return 'low';
  return 'medium';
}

export interface AutoState {
  tier: QualityTier;
  slowSecs: number;
  fastSecs: number;
  /** Seconds since the last change; samples right after one are ignored while buffers settle. */
  sinceChange: number;
  /** The last tier stepped up to, while the step is still on trial. */
  trial: QualityTier | null;
  /** Tiers that were tried and couldn't hold their frame rate. */
  failed: QualityTier[];
}

export const AUTO = { settleSecs: 3, slowFps: 40, slowSecs: 3, fastFps: 57, fastSecs: 15, trialSecs: 25 } as const;

export function newAuto(tier: QualityTier): AutoState {
  return { tier, slowSecs: 0, fastSecs: 0, sinceChange: 0, trial: null, failed: [] };
}

/** Feed one second's frame rate; returns the next state (a new tier when it changed). */
export function autoSample(s: AutoState, fps: number): AutoState {
  const next: AutoState = { ...s, sinceChange: s.sinceChange + 1 };
  if (next.trial && next.sinceChange > AUTO.trialSecs) next.trial = null;
  if (next.sinceChange <= AUTO.settleSecs) return next;

  next.slowSecs = fps < AUTO.slowFps ? s.slowSecs + 1 : 0;
  next.fastSecs = fps >= AUTO.fastFps ? s.fastSecs + 1 : 0;
  const i = ORDER.indexOf(s.tier);

  if (next.slowSecs >= AUTO.slowSecs && i > 0) {
    const failed = next.trial === s.tier ? [...s.failed, s.tier] : s.failed;
    return { tier: ORDER[i - 1], slowSecs: 0, fastSecs: 0, sinceChange: 0, trial: null, failed };
  }
  if (next.fastSecs >= AUTO.fastSecs && i < ORDER.length - 1 && !s.failed.includes(ORDER[i + 1])) {
    return { ...next, tier: ORDER[i + 1], slowSecs: 0, fastSecs: 0, sinceChange: 0, trial: ORDER[i + 1] };
  }
  return next;
}
