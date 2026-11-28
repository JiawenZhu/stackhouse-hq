// Core domain types shared between the StackHouse server and the 3D cutaway HQ client.

export type DepartmentFloorId =
  | 'commons'
  | 'rec'
  | 'studio'
  | 'ops'
  | 'lab'
  | 'bridge'
  | 'rooftop'
  | `overflow-${number}`;

export type FloorTheme = 'commons' | 'rec' | 'studio' | 'ops' | 'lab' | 'bridge' | 'rooftop';

export type RuntimeKind = 'claude' | 'codex' | 'antigravity' | 'ollama';

/** Normalized coding & autonomous presence state emitted across all runtimes. */
export type AgentState =
  | 'working'
  | 'thinking'
  | 'waiting_approval'
  | 'idle'
  | 'meeting'
  | 'break';

/** Skeletal animation states supported by realistic rigged 3D avatars. */
export type AgentAnim =
  | 'idle'
  | 'walk'
  | 'sit_type'
  | 'talk_gesture'
  | 'play_pool'
  | 'play_ping_pong'
  | 'drink_coffee'
  | 'slide_down'
  | 'smoke_idle'
  | 'dance';

export type LightingMode = 'day' | 'dusk' | 'night';
export type CameraViewMode = 'orbit' | 'follow' | 'visitor';

export interface DeskSlot {
  id: string;
  floorIndex: number;
  slotIndex: number;
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  room: string;
}

export interface BuildingFloor {
  /** 0 = G The Commons, 1 = Floor 01 Rec, ..., 5 = Floor 05 Bridge, 6+ = auto-scaled or Rooftop Sky Garden (always highest). */
  index: number;
  id: DepartmentFloorId;
  code: string;
  name: string;
  subtitle: string;
  theme: FloorTheme;
  accentColor: string;
  yElevation: number;
  height: number;
  deskSlots: DeskSlot[];
  facilities: string[];
  autoScaled?: boolean;
}

export interface RepoCommit {
  sha: string;
  message: string;
  author: string;
  date: string;
}

export interface RepoIssue {
  number: number;
  title: string;
  state: 'OPEN' | 'CLOSED';
  labels: string[];
  url: string;
  updatedAt: string;
}

export interface RepoPull {
  number: number;
  title: string;
  headRef: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  checks: 'passing' | 'failing' | 'pending' | 'none';
  url: string;
  updatedAt: string;
}

export interface RepoContext {
  repoId: string;
  owner: string;
  name: string;
  description: string;
  url: string;
  language: string;
  topics: string[];
  stars: number;
  visibility: 'PUBLIC' | 'PRIVATE';
  defaultBranch: string;
  activeBranch: string;
  localPath: string | null;
  worktreePath: string | null;
  ciStatus: 'passing' | 'failing' | 'pending' | 'unknown';
  recentCommits: RepoCommit[];
  openPrs: RepoPull[];
  openIssues: RepoIssue[];
  readmeSummary: string;
  directoryTree: string[];
  linkedRepos: string[];
  lastSyncedAt: number;
}

export interface AvatarAppearance {
  gender: 'feminine' | 'masculine';
  skinTone: string;
  hairColor: string;
  hairStyle: 'short' | 'medium' | 'long' | 'bun' | 'fade' | 'waves';
  outfitTop: string;
  outfitBottom: string;
  jacketColor: string | null;
  accentColor: string;
  glasses: boolean;
  heightScale: number;
  voiceId: string;
}

export interface NavWaypointStep {
  nodeId: string;
  floorIndex: number;
  x: number;
  y: number;
  z: number;
  mode: 'walk' | 'stairs' | 'elevator' | 'slide';
}

export interface AgentLocation {
  floorIndex: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  zone: string;
  navNodeId: string;
  targetNodeId: string | null;
  path: NavWaypointStep[];
  activityLabel: string;
}

export interface SpeechBubble {
  text: string;
  speakerId: string;
  targetId?: string;
  expiresAt: number;
  source: 'nano' | 'system';
}

export interface AgentLogEntry {
  id: string;
  t: number;
  kind: 'info' | 'tool' | 'thought' | 'error' | 'done';
  text: string;
}

/** Where a voice chat's hand-off to a coding CLI stands. `saved`: the CLI isn't installed, so it waits in the notes. */
export type HandoffStatus = 'running' | 'done' | 'failed' | 'saved';

/** The latest hand-off from a voice chat to Claude Code, Codex or Antigravity, shown and spoken in the chat. */
export interface AgentHandoff {
  /** Increases with every run, so the chat speaks each result once. */
  seq: number;
  runtime: RuntimeKind;
  status: HandoffStatus;
  title: string;
  /** What it's doing right now ("Editing auth.ts"). */
  step: string;
  /** Its own short summary once it finishes, without markdown. */
  summary: string | null;
  prUrl: string | null;
  /** The CLI session a follow-up resumes. */
  sessionId: string | null;
  /** Follow-ups waiting for the current run to finish. */
  queued: number;
  startedAt: number;
  finishedAt: number | null;
  /** True in the demo, where no CLI runs. */
  simulated: boolean;
}

export interface RepoAgent {
  id: string;
  displayName: string;
  roleTitle: string;
  repoId: string;
  floorIndex: number;
  deskSlotId: string;
  runtime: RuntimeKind;
  model: string;
  state: AgentState;
  anim: AgentAnim;
  currentTask: string | null;
  lastTool: string | null;
  statusDetail: string;
  repo: RepoContext;
  appearance: AvatarAppearance;
  location: AgentLocation;
  bubble: SpeechBubble | null;
  updatedAt: number;
  recentLogs: AgentLogEntry[];
  /** The latest hand-off from a voice chat, if any. */
  handoff?: AgentHandoff | null;
}

export interface AgentEvent {
  id: string;
  timestamp: number;
  agentId: string;
  repoId: string;
  runtime: RuntimeKind | 'behavior' | 'voice' | 'github';
  type:
    | 'state_change'
    | 'tool_start'
    | 'tool_end'
    | 'notification'
    | 'task_dispatched'
    | 'task_completed'
    | 'pr_merged'
    | 'huddle_started'
    | 'banter'
    | 'break_activity';
  state?: AgentState;
  anim?: AgentAnim;
  tool?: string;
  detail: string;
  prNumber?: number;
}

export interface RuntimeStatusInfo {
  id: RuntimeKind;
  label: string;
  available: boolean;
  detail: string;
}

export interface VoiceBackendStatus {
  pocketTtsAvailable: boolean;
  pocketTtsUrl: string;
  pocketVoices: string[];
  nanoServerAvailable: boolean;
  nanoServerModel: string | null;
  nanoServerUrl: string;
}

export interface BuildingConfigOverride {
  floor?: DepartmentFloorId;
  runtime?: RuntimeKind;
  model?: string;
  displayName?: string;
  roleTitle?: string;
  voiceId?: string;
  localPath?: string;
  linkedRepos?: string[];
}

export interface BuildingConfig {
  companyName?: string;
  githubOwner?: string;
  defaultRuntime?: RuntimeKind;
  defaultOllamaModel?: string;
  includeForks?: boolean;
  maxRepos?: number;
  overrides?: Record<string, BuildingConfigOverride>;
}

export interface HqSnapshot {
  demo: boolean;
  companyName: string;
  githubUser: string | null;
  floors: BuildingFloor[];
  agents: RepoAgent[];
  events: AgentEvent[];
  runtimes: RuntimeStatusInfo[];
  voiceStatus: VoiceBackendStatus;
  lighting: LightingMode;
  serverTime: number;
}

export type HqServerEvent =
  | { type: 'snapshot'; data: HqSnapshot }
  | { type: 'agent_patch'; agent: RepoAgent }
  | { type: 'agents_batch'; agents: RepoAgent[] }
  | { type: 'floors_updated'; floors: BuildingFloor[] }
  | { type: 'event'; event: AgentEvent }
  | { type: 'voice_status'; voiceStatus: VoiceBackendStatus }
  | { type: 'lighting'; lighting: LightingMode };

export interface VoiceTaskDispatch {
  shouldDispatch: boolean;
  actionKind: 'fix' | 'feature' | 'refactor' | 'test' | 'review' | 'pr';
  taskTitle: string;
  taskPrompt: string;
  confidence: number;
  /** The coding CLI the person named ("ask Codex to…"), when they named one. */
  runtime?: RuntimeKind;
}

export interface NanoChatTurn {
  role: 'user' | 'model';
  text: string;
}
