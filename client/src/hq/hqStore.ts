// Zustand client store syncing StackHouse HQ state over /ws/hq (local) or HTTP/2 Cloud Run polling
// (Firebase Hosting), plus Firebase AI Logic Hybrid Inference mode state.

import { create } from 'zustand';
import type { HybridInferenceMode } from '../../../shared/firebaseSchema';
import type {
  AgentEvent,
  BuildingFloor,
  CameraViewMode,
  HqServerEvent,
  HqSnapshot,
  LightingMode,
  RepoAgent,
  RuntimeKind,
  RuntimeStatusInfo,
  VoiceBackendStatus,
  VoiceTaskDispatch,
} from '../../../shared/hqTypes';
import { getActiveHybridMode, setActiveHybridMode } from '../firebase/hybridMode';
import { unlockAudio } from '../voice/unlockAudio';
import { type QualitySetting, type QualityTier, autoStartTier, loadQualitySetting, saveQualitySetting } from './quality';

export type Weather = 'clear' | 'rain';

const browserStorage = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

function startTier(setting: QualitySetting): QualityTier {
  if (setting !== 'auto') return setting;
  if (typeof window === 'undefined') return 'medium';
  return autoStartTier({
    cores: navigator.hardwareConcurrency ?? 0,
    touch: matchMedia?.('(pointer: coarse)').matches ?? false,
    width: window.innerWidth,
  });
}

const initialQuality = loadQualitySetting(browserStorage());

interface HqClientState {
  connected: boolean;
  loaded: boolean;
  demo: boolean;
  companyName: string;
  githubUser: string | null;
  floors: BuildingFloor[];
  agents: RepoAgent[];
  events: AgentEvent[];
  runtimes: RuntimeStatusInfo[];
  voiceStatus: VoiceBackendStatus;
  lighting: LightingMode;
  hybridMode: HybridInferenceMode;

  selectedFloorIndex: number | null; // null = Full Tower Overview
  selectedAgentId: string | null;
  cameraMode: CameraViewMode;
  showPills: boolean;
  feedOpen: boolean;
  bloomEnabled: boolean;
  syncing: boolean;
  /** The graphics choice in the HUD, and the tier actually drawn (Auto's governor moves it). */
  quality: QualitySetting;
  tier: QualityTier;
  weather: Weather;

  connect(): () => void;
  applyEvent(ev: HqServerEvent): void;
  selectFloor(floorIndex: number | null): void;
  selectAgent(agentId: string | null): void;
  setCameraMode(mode: CameraViewMode): void;
  setShowPills(v: boolean): void;
  setFeedOpen(v: boolean): void;
  setBloomEnabled(v: boolean): void;
  setQuality(v: QualitySetting): void;
  setAutoTier(t: QualityTier): void;
  setWeather(w: Weather): void;
  setHybridMode(mode: HybridInferenceMode): void;
  setLighting(mode: LightingMode): Promise<void>;
  syncGithub(): Promise<void>;
  dispatchTask(agentId: string, dispatch: VoiceTaskDispatch, runtime?: RuntimeKind): Promise<void>;
  celebrateAgent(agentId: string): Promise<void>;
}

const DEFAULT_VOICE_STATUS: VoiceBackendStatus = {
  pocketTtsAvailable: false,
  pocketTtsUrl: 'http://127.0.0.1:8766',
  pocketVoices: ['cosette', 'fantine', 'azelma', 'eponine', 'alba', 'marius', 'jean', 'javert'],
  nanoServerAvailable: false,
  nanoServerModel: null,
  nanoServerUrl: 'http://127.0.0.1:11434',
};

function isFirebaseHostedOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h.endsWith('.web.app') || h.endsWith('.firebaseapp.com');
}

export const useHqStore = create<HqClientState>((set, get) => ({
  connected: false,
  loaded: false,
  demo: true,
  companyName: 'StackHouse HQ',
  githubUser: null,
  floors: [],
  agents: [],
  events: [],
  runtimes: [],
  voiceStatus: DEFAULT_VOICE_STATUS,
  lighting: 'day',
  hybridMode: getActiveHybridMode(),

  selectedFloorIndex: null,
  selectedAgentId: null,
  cameraMode: 'orbit',
  showPills: true,
  // On a phone the list would cover the tower: start it closed there.
  feedOpen: typeof window === 'undefined' || window.innerWidth > 760,
  bloomEnabled: true,
  syncing: false,
  quality: initialQuality,
  tier: startTier(initialQuality),
  weather: browserStorage()?.getItem('stackhouse.weather') === 'rain' ? 'rain' : 'clear',

  connect() {
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let pollTimer: number | null = null;
    let wsConnected = false;

    const pullState = async () => {
      if (closed || wsConnected) return;
      try {
        const r = await fetch('/api/hq/state');
        if (!r.ok) return;
        const snap = (await r.json()) as HqSnapshot;
        if (!closed) {
          set({ connected: true });
          get().applyEvent({ type: 'snapshot', data: snap });
        }
      } catch {
        if (!closed && !wsConnected) set({ connected: false });
      }
    };

    // Immediate REST fetch so UI renders on frame 1
    void pullState();

    // Keep lightweight Cloud Run state polling active whenever WebSocket isn't open (e.g. Firebase Hosting CDN).
    // A hidden tab stops polling (each snapshot is ~100 KB of JSON) and catches up the moment it's shown again.
    pollTimer = window.setInterval(() => {
      if (!wsConnected && document.visibilityState !== 'hidden') void pullState();
    }, 2500);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !wsConnected) void pullState();
    };
    document.addEventListener('visibilitychange', onVisible);

    // Connect /ws/hq directly on local/custom origins (skip on *.web.app CDN where /api/** proxies over HTTP/2)
    if (!isFirebaseHostedOrigin()) {
      const open = () => {
        if (closed) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${window.location.host}/ws/hq`);
        ws.onopen = () => {
          wsConnected = true;
          if (!closed) set({ connected: true });
        };
        ws.onmessage = (msg) => {
          if (closed) return;
          try {
            const ev = JSON.parse(String(msg.data)) as HqServerEvent;
            get().applyEvent(ev);
          } catch {
            // ignore malformed frame
          }
        };
        ws.onclose = () => {
          wsConnected = false;
          if (closed) return;
          retryTimer = window.setTimeout(open, 3000);
        };
        ws.onerror = () => {
          ws?.close();
        };
      };
      open();
    }

    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      if (pollTimer) window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisible);
      ws?.close();
    };
  },

  applyEvent(ev) {
    switch (ev.type) {
      case 'snapshot': {
        const d = ev.data;
        set((prev) => ({
          loaded: true,
          demo: d.demo,
          companyName: d.companyName,
          githubUser: d.githubUser,
          floors: d.floors,
          agents: d.agents,
          events: d.events,
          runtimes: d.runtimes,
          voiceStatus: d.voiceStatus,
          // Preserve user-selected lighting when polling snapshots if already loaded
          lighting: prev.loaded ? prev.lighting : d.lighting,
        }));
        break;
      }
      case 'agents_batch': {
        set({ agents: ev.agents });
        break;
      }
      case 'agent_patch': {
        set((s) => ({
          agents: s.agents.some((a) => a.id === ev.agent.id)
            ? s.agents.map((a) => (a.id === ev.agent.id ? ev.agent : a))
            : [...s.agents, ev.agent],
        }));
        break;
      }
      case 'floors_updated': {
        set({ floors: ev.floors });
        break;
      }
      case 'event': {
        set((s) => ({ events: [ev.event, ...s.events].slice(0, 80) }));
        break;
      }
      case 'voice_status': {
        set({ voiceStatus: ev.voiceStatus });
        break;
      }
      case 'lighting': {
        set({ lighting: ev.lighting });
        break;
      }
    }
  },

  selectFloor(floorIndex) {
    // Walking, picking a floor takes the elevator there instead of leaving walk mode.
    set((s) => ({ selectedFloorIndex: floorIndex, cameraMode: s.cameraMode === 'visitor' ? 'visitor' : 'orbit' }));
  },

  selectAgent(agentId) {
    if (!agentId) {
      set({ selectedAgentId: null });
      return;
    }
    // Still inside the click/tap: lets the voice panel speak once its chunk loads (Safari/iOS autoplay rules).
    if (agentId !== get().selectedAgentId) unlockAudio();
    const agent = get().agents.find((a) => a.id === agentId);
    set({
      selectedAgentId: agentId,
      selectedFloorIndex: agent ? agent.location.floorIndex : get().selectedFloorIndex,
    });
  },

  setCameraMode(cameraMode) {
    set({ cameraMode });
  },

  setShowPills(showPills) {
    set({ showPills });
  },

  setFeedOpen(feedOpen) {
    set({ feedOpen });
  },

  setBloomEnabled(bloomEnabled) {
    set({ bloomEnabled });
  },

  setQuality(quality) {
    saveQualitySetting(browserStorage(), quality);
    set({ quality, tier: startTier(quality) });
  },

  setAutoTier(tier) {
    if (get().quality === 'auto') set({ tier });
  },

  setWeather(weather) {
    try {
      browserStorage()?.setItem('stackhouse.weather', weather);
    } catch {
      // private mode
    }
    set({ weather });
  },

  setHybridMode(hybridMode) {
    setActiveHybridMode(hybridMode);
    set({ hybridMode });
  },

  async setLighting(mode) {
    set({ lighting: mode });
    await fetch('/api/hq/lighting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    }).catch(() => undefined);
  },

  async syncGithub() {
    set({ syncing: true });
    try {
      const res = await fetch('/api/hq/sync', { method: 'POST' });
      if (res.ok) {
        const snap = (await res.json()) as HqSnapshot;
        get().applyEvent({ type: 'snapshot', data: snap });
      }
    } finally {
      set({ syncing: false });
    }
  },

  async dispatchTask(agentId, dispatch, runtime) {
    const res = await fetch(`/api/hq/agents/${encodeURIComponent(agentId)}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        taskTitle: dispatch.taskTitle,
        taskPrompt: dispatch.taskPrompt,
        runtime,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { agent?: RepoAgent };
      if (json.agent) get().applyEvent({ type: 'agent_patch', agent: json.agent });
    }
  },

  async celebrateAgent(agentId) {
    await fetch(`/api/hq/agents/${encodeURIComponent(agentId)}/celebrate`, { method: 'POST' });
  },
}));
