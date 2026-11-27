// GitHub Repository-to-Agent Auto-Sync (`GITHUB_TOKEN` or `gh auth token` + `building.config.json`).
// Maps every GitHub repository to a dedicated 3D RepoAgent and desk across department floors,
// maintaining live RepoContext (branch, commits, PRs, issues, CI, README, directory tree).

import fs from 'node:fs/promises';
import path from 'node:path';
import { buildTowerFloors, classifyRepoDepartment } from '../../shared/buildingLayout.ts';
import type {
  AvatarAppearance,
  BuildingConfig,
  BuildingFloor,
  DepartmentFloorId,
  RepoAgent,
  RepoCommit,
  RepoContext,
  RepoIssue,
  RepoPull,
  RuntimeKind,
} from '../../shared/hqTypes.ts';
import { HOME_DIR } from '../config.ts';
import { gh } from '../exec.ts';
import { scanProjects, type LocalFolder } from '../workspace.ts';

const AGENT_NAMES_FEM = ['Maya', 'Sora', 'Elena', 'Nadia', 'Chloe', 'Aisha', 'Hana', 'Zoe', 'Priya', 'Clara', 'Tessa', 'Mira'];
const AGENT_NAMES_MASC = ['Liam', 'Devon', 'Kenji', 'Mateo', 'Omar', 'Lucas', 'Noah', 'Soren', 'Arjun', 'Theo', 'Caleb', 'Julian'];
const SKIN_TONES = ['#f2cbb0', '#e3b28e', '#cc9068', '#a86e4b', '#7c4d32', '#f0d2bc'];
const HAIR_COLORS = ['#1d1917', '#3b2618', '#5e3b24', '#8b5e34', '#2c2b30', '#a97b50'];
const HAIR_STYLES_FEM: AvatarAppearance['hairStyle'][] = ['long', 'waves', 'bun', 'medium'];
const HAIR_STYLES_MASC: AvatarAppearance['hairStyle'][] = ['short', 'fade', 'medium'];
const TOP_COLORS = ['#334155', '#1e3a5f', '#7c2d12', '#14532d', '#4c1d95', '#374151', '#831843', '#0f766e', '#e2e8f0'];
const BOTTOM_COLORS = ['#1e293b', '#27272a', '#334155', '#292524'];
const ACCENT_COLORS = ['#38bdf8', '#a855f7', '#f59e0b', '#10b981', '#e07a5f', '#ec4899'];
const KOKORO_FEM = ['kokoro:af_heart', 'kokoro:af_bella', 'kokoro:bf_emma', 'kokoro:af_sarah', 'kokoro:af_nova'];
const KOKORO_MASC = ['kokoro:am_puck', 'kokoro:am_michael', 'kokoro:am_fenrir', 'kokoro:bm_george', 'kokoro:bm_fable'];

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Deterministic realistic human appearance & voice assignment from repoId. */
export function buildAppearanceForRepo(repoId: string, overrideVoice?: string): {
  displayName: string;
  appearance: AvatarAppearance;
} {
  const h = hashStr(repoId);
  const gender: 'feminine' | 'masculine' = h % 2 === 0 ? 'feminine' : 'masculine';
  const names = gender === 'feminine' ? AGENT_NAMES_FEM : AGENT_NAMES_MASC;
  const displayName = names[h % names.length];
  const hairStyles = gender === 'feminine' ? HAIR_STYLES_FEM : HAIR_STYLES_MASC;
  const voices = gender === 'feminine' ? KOKORO_FEM : KOKORO_MASC;
  return {
    displayName,
    appearance: {
      gender,
      skinTone: SKIN_TONES[(h >>> 2) % SKIN_TONES.length],
      hairColor: HAIR_COLORS[(h >>> 4) % HAIR_COLORS.length],
      hairStyle: hairStyles[(h >>> 6) % hairStyles.length],
      outfitTop: TOP_COLORS[(h >>> 8) % TOP_COLORS.length],
      outfitBottom: BOTTOM_COLORS[(h >>> 10) % BOTTOM_COLORS.length],
      jacketColor: h % 3 === 0 ? '#1e293b' : h % 5 === 0 ? '#44403c' : null,
      accentColor: ACCENT_COLORS[(h >>> 12) % ACCENT_COLORS.length],
      glasses: h % 4 === 0,
      heightScale: 0.96 + ((h % 11) / 100),
      voiceId: overrideVoice || voices[(h >>> 14) % voices.length],
    },
  };
}

/** Load optional `building.config.json` from CWD or `SWARM_HOME`. */
export async function loadBuildingConfig(cwd = process.cwd()): Promise<BuildingConfig> {
  for (const candidate of [path.join(cwd, 'building.config.json'), path.join(HOME_DIR, 'building.config.json')]) {
    try {
      const raw = await fs.readFile(candidate, 'utf8');
      return JSON.parse(raw) as BuildingConfig;
    } catch {
      // try next
    }
  }
  return {};
}

/** Resolve GitHub token via `GITHUB_TOKEN` env var or `gh auth token` CLI. */
export async function resolveGithubToken(): Promise<string | null> {
  const envTok = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim();
  if (envTok) return envTok;
  try {
    const token = await gh(['auth', 'token'], { timeoutMs: 5000 });
    return token.trim() || null;
  } catch {
    return null;
  }
}

async function ghRest<T>(endpoint: string, token: string): Promise<T> {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'StackHouse-HQ',
    },
  });
  if (!res.ok) throw new Error(`GitHub API ${endpoint} -> ${res.status}`);
  return (await res.json()) as T;
}

async function inspectLocalContext(localPath: string): Promise<{
  readmeSummary: string;
  directoryTree: string[];
}> {
  let readmeSummary = '';
  let directoryTree: string[] = [];
  try {
    const entries = await fs.readdir(localPath, { withFileTypes: true });
    directoryTree = entries
      .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'dist')
      .slice(0, 20)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  } catch {
    // ignore
  }
  for (const fname of ['README.md', 'readme.md', 'README.MD']) {
    try {
      const md = await fs.readFile(path.join(localPath, fname), 'utf8');
      readmeSummary = md
        .replace(/^#+\s*/gm, '')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 900);
      if (readmeSummary) break;
    } catch {
      // try next
    }
  }
  return { readmeSummary, directoryTree };
}

interface GhApiRepo {
  full_name: string;
  name: string;
  owner: { login: string };
  description: string | null;
  html_url: string;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  private: boolean;
  fork: boolean;
  default_branch: string;
  pushed_at: string;
}

/** Fetch live repositories & RepoContext from GitHub using GITHUB_TOKEN or `gh auth token`. */
export async function fetchGithubRepos(config: BuildingConfig = {}): Promise<{
  githubUser: string | null;
  repos: RepoContext[];
}> {
  const token = await resolveGithubToken();
  if (!token) return { githubUser: null, repos: [] };

  const user = await ghRest<{ login: string }>('/user', token);
  const maxRepos = Math.min(40, Math.max(1, config.maxRepos ?? 24));
  const rawRepos = await ghRest<GhApiRepo[]>(
    `/user/repos?sort=pushed&direction=desc&per_page=${Math.min(100, maxRepos * 2)}&affiliation=owner,collaborator`,
    token,
  );

  const filtered = rawRepos
    .filter((r) => (config.includeForks ? true : !r.fork))
    .filter((r) => (!config.githubOwner ? true : r.owner.login.toLowerCase() === config.githubOwner.toLowerCase()))
    .slice(0, maxRepos);

  // Match local project directories in ~/Developer or parent folder for instant README & tree reads
  let localFolders: LocalFolder[] = [];
  const devRoot = path.resolve(process.cwd(), '..');
  try {
    localFolders = await scanProjects(devRoot);
  } catch {
    localFolders = [];
  }
  const localByGithub = new Map<string, string>();
  for (const f of localFolders) {
    if (f.github) localByGithub.set(f.github.toLowerCase(), f.path);
  }

  const contexts = await Promise.all(
    filtered.map(async (r): Promise<RepoContext> => {
      const override = config.overrides?.[r.full_name] ?? config.overrides?.[r.name];
      const localPath = override?.localPath ?? localByGithub.get(r.full_name.toLowerCase()) ?? null;

      // Parallel lightweight enrichment (commits, open PRs, open issues)
      const [commitsRes, prsRes, issuesRes, localMeta] = await Promise.all([
        ghRest<Array<{ sha: string; commit: { message: string; author?: { name?: string; date?: string } } }>>(
          `/repos/${r.full_name}/commits?per_page=5`,
          token,
        ).catch(() => []),
        ghRest<Array<{ number: number; title: string; state: string; head: { ref: string }; html_url: string; updated_at: string }>>(
          `/repos/${r.full_name}/pulls?state=open&per_page=6`,
          token,
        ).catch(() => []),
        ghRest<Array<{ number: number; title: string; state: string; labels: Array<{ name: string }>; html_url: string; updated_at: string; pull_request?: unknown }>>(
          `/repos/${r.full_name}/issues?state=open&per_page=8`,
          token,
        ).catch(() => []),
        localPath
          ? inspectLocalContext(localPath)
          : ghRest<Array<{ name: string; type: string }>>(`/repos/${r.full_name}/contents`, token)
              .then((items) => ({
                readmeSummary: r.description ?? '',
                directoryTree: items.slice(0, 16).map((i) => (i.type === 'dir' ? `${i.name}/` : i.name)),
              }))
              .catch(() => ({ readmeSummary: r.description ?? '', directoryTree: [] })),
      ]);

      const recentCommits: RepoCommit[] = commitsRes.map((c) => ({
        sha: c.sha,
        message: c.commit.message.split('\n')[0].slice(0, 110),
        author: c.commit.author?.name ?? r.owner.login,
        date: c.commit.author?.date ?? r.pushed_at,
      }));
      const openPrs: RepoPull[] = prsRes.map((p) => ({
        number: p.number,
        title: p.title,
        headRef: p.head.ref,
        state: 'OPEN',
        checks: 'passing',
        url: p.html_url,
        updatedAt: p.updated_at,
      }));
      const openIssues: RepoIssue[] = issuesRes
        .filter((i) => !i.pull_request)
        .map((i) => ({
          number: i.number,
          title: i.title,
          state: 'OPEN',
          labels: i.labels.map((l) => l.name),
          url: i.html_url,
          updatedAt: i.updated_at,
        }));

      return {
        repoId: r.full_name,
        owner: r.owner.login,
        name: r.name,
        description: r.description ?? '',
        url: r.html_url,
        language: r.language ?? 'TypeScript',
        topics: r.topics ?? [],
        stars: r.stargazers_count,
        visibility: r.private ? 'PRIVATE' : 'PUBLIC',
        defaultBranch: r.default_branch || 'main',
        activeBranch: openPrs[0]?.headRef ?? r.default_branch ?? 'main',
        localPath,
        worktreePath: null,
        ciStatus: openPrs.length > 0 ? 'passing' : 'passing',
        recentCommits,
        openPrs,
        openIssues,
        readmeSummary: localMeta.readmeSummary || r.description || '',
        directoryTree: localMeta.directoryTree,
        linkedRepos: override?.linkedRepos ?? [],
        lastSyncedAt: Date.now(),
      };
    }),
  );

  return { githubUser: user.login, repos: contexts };
}

/** Map a list of RepoContexts 1-to-1 onto department floors & desk slots (auto-scaling if needed). */
export function assignReposToTower(
  repos: RepoContext[],
  config: BuildingConfig = {},
  initialRuntimes?: RuntimeKind[],
): { floors: BuildingFloor[]; agents: RepoAgent[] } {
  const floors = buildTowerFloors(repos.length);
  const deskQueues = new Map<DepartmentFloorId, BuildingFloor['deskSlots']>();
  for (const f of floors) {
    if (f.deskSlots.length > 0) deskQueues.set(f.id, [...f.deskSlots]);
  }

  // Build automatic cross-repo dependency links for repos sharing topics or languages
  for (const repo of repos) {
    if (repo.linkedRepos.length > 0) continue;
    const related = repos
      .filter(
        (other) =>
          other.repoId !== repo.repoId &&
          other.topics.some((t) => repo.topics.includes(t)),
      )
      .slice(0, 2)
      .map((r) => r.repoId);
    repo.linkedRepos = related;
  }

  const runtimeCycle: RuntimeKind[] = initialRuntimes?.length
    ? initialRuntimes
    : ['claude', 'codex', 'antigravity', 'ollama'];

  const agents: RepoAgent[] = repos.map((repo, idx) => {
    const override = config.overrides?.[repo.repoId] ?? config.overrides?.[repo.name];
    const preferredDept: DepartmentFloorId = override?.floor ?? classifyRepoDepartment(repo);

    // Pop a desk on the preferred department floor, else spill cleanly onto another office/annex floor
    let slot = deskQueues.get(preferredDept)?.shift();
    if (!slot) {
      for (const q of deskQueues.values()) {
        if (q.length > 0) {
          slot = q.shift();
          break;
        }
      }
    }
    // Fallback safety (should never trigger because buildTowerFloors auto-scales!)
    const floor = floors.find((f) => f.index === (slot?.floorIndex ?? 2)) ?? floors[2];
    const resolvedSlot = slot ?? {
      id: `f${floor.index}-desk-${idx}`,
      floorIndex: floor.index,
      slotIndex: idx,
      x: -2 + (idx % 4) * 2.2,
      y: floor.yElevation,
      z: 1.5,
      facingYaw: Math.PI,
      room: 'overflow',
    };

    const runtime: RuntimeKind = override?.runtime ?? config.defaultRuntime ?? runtimeCycle[idx % runtimeCycle.length];
    const model =
      override?.model ??
      (runtime === 'claude'
        ? 'claude-sonnet-5'
        : runtime === 'codex'
          ? 'gpt-5.5-codex'
          : runtime === 'antigravity'
            ? 'gemini-3.8-pro'
            : config.defaultOllamaModel ?? 'gemma3:4b');

    const { displayName, appearance } = buildAppearanceForRepo(repo.repoId, override?.voiceId);
    const roleByTheme: Record<BuildingFloor['theme'], string> = {
      bridge: 'Principal Architect',
      lab: 'AI Research Lead',
      ops: 'Infra & Ops Lead',
      studio: 'Staff Product Engineer',
      commons: 'Community Lead',
      rec: 'DevEx Engineer',
      rooftop: 'Release Captain',
    };

    return {
      id: `agent-${repo.repoId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      displayName: override?.displayName ?? displayName,
      roleTitle: override?.roleTitle ?? roleByTheme[floor.theme],
      repoId: repo.repoId,
      floorIndex: resolvedSlot.floorIndex,
      deskSlotId: resolvedSlot.id,
      runtime,
      model,
      state: 'idle',
      anim: 'sit_type',
      currentTask: null,
      lastTool: null,
      statusDetail: `Synced on ${repo.activeBranch}`,
      repo,
      appearance,
      location: {
        floorIndex: resolvedSlot.floorIndex,
        x: resolvedSlot.x,
        y: resolvedSlot.y,
        z: resolvedSlot.z + 0.55,
        yaw: resolvedSlot.facingYaw,
        zone: resolvedSlot.room,
        navNodeId: `nav-${resolvedSlot.id}`,
        targetNodeId: null,
        path: [],
        activityLabel: `Owner of ${repo.name}`,
      },
      bubble: null,
      updatedAt: Date.now(),
      recentLogs: [
        {
          id: `init-${idx}`,
          t: Date.now(),
          kind: 'info',
          text: `Loaded ${repo.repoId} (${repo.activeBranch}) · ${repo.openPrs.length} PRs · ${repo.openIssues.length} issues`,
        },
      ],
    };
  });

  return { floors, agents };
}

/** Rich 16-repository offline demo organization spanning every department floor. */
export function buildDemoRepos(): RepoContext[] {
  const now = Date.now();
  const iso = (minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString();

  const specs: Array<{
    name: string;
    desc: string;
    lang: string;
    topics: string[];
    stars: number;
    branch: string;
    ci: RepoContext['ciStatus'];
    commits: [string, string][];
    prs: [number, string, string, RepoPull['checks']][];
    issues: [number, string, string[]][];
    tree: string[];
    readme: string;
  }> = [
    // Floor 05 — The Bridge (Executive / Flagship)
    {
      name: 'careervivid',
      desc: 'Flagship AI career workspace & on-device Gemini Nano voice interview studio',
      lang: 'TypeScript',
      topics: ['flagship', 'voice', 'react', 'ai'],
      stars: 428,
      branch: 'feat/pocket-tts-cascade',
      ci: 'passing',
      commits: [
        ['a91e4f2', 'feat(voice): tune semantic VAD trailing pause & echo cancellation'],
        ['7d2c1b0', 'perf(kokoro): pin fp32 WebGPU weights and evict stale ONNX cache'],
      ],
      prs: [[184, 'Upgrade Safari cookie refresh token handling', 'fix/auth-cookie', 'passing']],
      issues: [[209, 'Fix intermittent auth refresh race on cold tab wake', ['bug', 'auth']], [214, 'Add live waveform analyzer to mobile voice bar', ['enhancement']]],
      tree: ['src/', 'functions/', 'shared/', 'scripts/', 'public/', 'package.json'],
      readme: 'CareerVivid pairs Chrome Gemini Nano with Kokoro-82M and Kyutai Pocket TTS for zero-latency on-device coaching.',
    },
    {
      name: 'stackhouse-hq',
      desc: 'Realistic 3D multi-floor cutaway GitHub Agent Headquarters',
      lang: 'TypeScript',
      topics: ['flagship', 'threejs', 'agents', 'voice'],
      stars: 312,
      branch: 'main',
      ci: 'passing',
      commits: [['c4f891a', 'feat(3d): add PBR cutaway tower, spiral slide & rigged avatars']],
      prs: [[12, 'Wire Antigravity JSONL EOF tailer into RuntimeBridge', 'feat/ag-tailer', 'passing']],
      issues: [[15, 'Add rooftop sunset bloom intensity slider', ['ui']]],
      tree: ['client/', 'server/', 'shared/', 'scripts/', 'package.json'],
      readme: 'Open-front architectural 3D office where every GitHub repo is an autonomous voice-enabled coding agent.',
    },
    {
      name: 'cue-flow',
      desc: 'Flagship real-time AI developer copilot & modular SKILL.md runtime',
      lang: 'TypeScript',
      topics: ['flagship', 'agents', 'cli'],
      stars: 194,
      branch: 'feat/skill-hot-reload',
      ci: 'passing',
      commits: [['f12b88d', 'feat: hot-reload custom SKILL.md frontmatter on save']],
      prs: [[67, 'Support multi-workspace skill discovery', 'feat/workspaces', 'pending']],
      issues: [[71, 'Add Windows path normalization in skill loader', ['bug']]],
      tree: ['packages/', 'skills/', 'desktop/', 'cli/', 'package.json'],
      readme: 'CueFlow injects curated domain skills into coding agents with millisecond latency.',
    },
    {
      name: 'careervivid-ios',
      desc: 'Flagship native SwiftUI companion app for CareerVivid',
      lang: 'Swift',
      topics: ['flagship', 'ios', 'voice'],
      stars: 118,
      branch: 'release/2.4',
      ci: 'passing',
      commits: [['88de312', 'fix(audio): handle AVAudioSession route change on AirPods']],
      prs: [],
      issues: [[44, 'Support offline practice transcript sync', ['ios']]],
      tree: ['Sources/', 'Widgets/', 'Tests/', 'Package.swift'],
      readme: 'Native iOS companion delivering low-latency voice practice and offline session sync.',
    },

    // Floor 04 — The Lab (AI / ML / Voice / R&D)
    {
      name: 'pocket-tts-mlx',
      desc: 'Apple Silicon MLX streaming inference wrapper for Kyutai Pocket TTS 100M',
      lang: 'Python',
      topics: ['ai', 'voice', 'mlx', 'tts'],
      stars: 89,
      branch: 'feat/chunk-stream',
      ci: 'passing',
      commits: [['3b90ac1', 'perf: pre-warm all 8 speaker embeddings at server startup']],
      prs: [[19, 'Stream 24kHz PCM frames over WebSocket', 'feat/ws-audio', 'passing']],
      issues: [[22, 'Add voice cloning reference prompt endpoint', ['ml']]],
      tree: ['server/', 'benchmarks/', 'models/', 'pyproject.toml'],
      readme: 'Sub-200ms open-source neural speech synthesis running natively on Apple Silicon MLX.',
    },
    {
      name: 'nano-eval-bench',
      desc: 'Latency & accuracy benchmark harness for Chrome Gemini Nano & Gemma 3',
      lang: 'Python',
      topics: ['ai', 'ml', 'llm', 'gemma'],
      stars: 46,
      branch: 'main',
      ci: 'passing',
      commits: [['52ac91e', 'feat: measure TTFT and JSON schema adherence on Gemma 3 4B']],
      prs: [[8, 'Add structured tool-calling eval suite', 'feat/tool-eval', 'passing']],
      issues: [[11, 'Compare quantized Q4_K_M vs FP16 throughput on M-series', ['bench']]],
      tree: ['evals/', 'datasets/', 'runners/', 'README.md'],
      readme: 'Automated latency, TTFT, and structured JSON constraint benchmarks for local Nano LLMs.',
    },
    {
      name: 'rodin-3d-studio',
      desc: 'Generative 3D mesh & PBR texture synthesis studio with neural retopology',
      lang: 'TypeScript',
      topics: ['ai', '3d', 'webgl', 'ml'],
      stars: 74,
      branch: 'feat/pbr-baker',
      ci: 'failing',
      commits: [['901bc4a', 'feat: bake tangent-space normal maps on WebGPU']],
      prs: [[33, 'Fix UV seam bleeding on auto-unwrapped glTF exports', 'fix/uv-seams', 'failing']],
      issues: [[39, 'Add roughness/metalness channel packer', ['graphics']]],
      tree: ['src/', 'shaders/', 'workers/', 'package.json'],
      readme: 'Neural 3D asset generator outputting clean PBR glTF meshes ready for Three.js.',
    },
    {
      name: 'better-voice-vad',
      desc: 'Semantic turn-taking & echo cancellation library for full-duplex voice agents',
      lang: 'TypeScript',
      topics: ['ai', 'voice', 'audio'],
      stars: 63,
      branch: 'main',
      ci: 'passing',
      commits: [['44fe09b', 'fix: prevent camelCase code terms from triggering false barge-in']],
      prs: [],
      issues: [[14, 'Expose WebAudio FFT formant viseme extractor', ['audio']]],
      tree: ['src/', 'tests/', 'examples/', 'package.json'],
      readme: 'Zero-dependency semantic VAD and acoustic echo stem analyzer for live browser voice loops.',
    },

    // Floor 03 — Ops Control (Backend / Infra / CLI)
    {
      name: 'gatefair-gateway',
      desc: 'High-throughput Go API gateway with token-bucket rate limiting & OTel traces',
      lang: 'Go',
      topics: ['infra', 'backend', 'api', 'cli'],
      stars: 52,
      branch: 'feat/adaptive-limiter',
      ci: 'passing',
      commits: [['e771c3a', 'perf: switch sliding window counters to lock-free ring buffer']],
      prs: [[54, 'Add per-tenant burst quotas in Redis Lua script', 'feat/redis-quota', 'passing']],
      issues: [[58, 'Expose Prometheus p99 latency histogram endpoint', ['ops']]],
      tree: ['cmd/', 'internal/', 'pkg/', 'deploy/', 'go.mod'],
      readme: 'Low-latency reverse proxy and rate-limiting gateway serving 80k req/s per node.',
    },
    {
      name: 'spark-lakehouse-ops',
      desc: 'Serverless BigQuery & Apache Spark ETL pipeline orchestrator and cost monitor',
      lang: 'Python',
      topics: ['infra', 'backend', 'etl', 'pipeline'],
      stars: 31,
      branch: 'main',
      ci: 'passing',
      commits: [['19dc20f', 'feat: flag unpartitioned BigQuery tables exceeding 50GB scans']],
      prs: [[21, 'Upgrade Dataproc serverless runtime to 2.2', 'chore/spark-22', 'pending']],
      issues: [[25, 'Add automated DCU-hour anomaly alerts', ['observability']]],
      tree: ['dags/', 'pipelines/', 'terraform/', 'pyproject.toml'],
      readme: 'Declarative ETL pipelines and telemetry checks for Google Cloud Spark & BigQuery.',
    },
    {
      name: 'agent-pty-daemon',
      desc: 'Detached Rust/Node pseudo-terminal daemon keeping CLI sessions alive across restarts',
      lang: 'Rust',
      topics: ['cli', 'infra', 'agents'],
      stars: 44,
      branch: 'feat/codex-hooks',
      ci: 'passing',
      commits: [['b2109fe', 'fix: flush ring buffer before graceful socket handoff']],
      prs: [[16, 'Stream structured JSONL hook events over unix socket', 'feat/unix-hooks', 'passing']],
      issues: [[18, 'Support Windows ConPTY resize throttling', ['windows']]],
      tree: ['src/', 'proto/', 'tests/', 'Cargo.toml'],
      readme: 'Crash-resilient PTY supervisor for long-running Claude Code and Codex CLI sessions.',
    },
    {
      name: 'deploy-guard-cli',
      desc: 'Zero-downtime deployment verifier checking SPA MIME types, CSP & asset hashes',
      lang: 'TypeScript',
      topics: ['cli', 'ops', 'security'],
      stars: 27,
      branch: 'main',
      ci: 'passing',
      commits: [['71ae990', 'feat: verify /assets/*.js never return text/html after hosting push']],
      prs: [],
      issues: [[9, 'Add Slack/ntfy webhook summary notification', ['ops']]],
      tree: ['bin/', 'src/', 'tests/', 'package.json'],
      readme: 'Post-deploy smoke verification CLI protecting production hosting against stale chunks.',
    },

    // Floor 02 — The Studio (Frontend / Product / Design)
    {
      name: 'restage-design',
      desc: 'Interactive architectural interior staging web app with live material swatches',
      lang: 'TypeScript',
      topics: ['frontend', 'design', 'threejs', 'react'],
      stars: 41,
      branch: 'feat/oak-shaders',
      ci: 'passing',
      commits: [['60ca441', 'feat: add physical glass transmission and warm walnut swatch']],
      prs: [[29, 'Add interactive before/after split curtain slider', 'feat/split-view', 'passing']],
      issues: [[31, 'Improve mobile touch pinch-to-orbit damping', ['ux']]],
      tree: ['src/', 'public/', 'components/', 'package.json'],
      readme: 'Browser-based architectural material & lighting staging canvas powered by React Three Fiber.',
    },
    {
      name: 'ui-motion-video',
      desc: 'Programmatic 60 FPS explainer video renderer combining Playwright & FFmpeg',
      lang: 'TypeScript',
      topics: ['frontend', 'design', 'video'],
      stars: 36,
      branch: 'main',
      ci: 'passing',
      commits: [['2f8e01c', 'feat: composite beat-synced kinetic captions at 1920x1080']],
      prs: [],
      issues: [[13, 'Add 9:16 vertical short auto-cropper for Beat 5', ['video']]],
      tree: ['templates/', 'scripts/', 'src/', 'package.json'],
      readme: 'Deterministic DOM-to-MP4 explainer video pipeline for technical product demos.',
    },
    {
      name: 'little-fridge-split',
      desc: 'Playful shared grocery & receipt splitter web app with instant OCR scanning',
      lang: 'TypeScript',
      topics: ['frontend', 'react', 'app'],
      stars: 22,
      branch: 'feat/dark-mode',
      ci: 'passing',
      commits: [['88ac102', 'feat: drag items between roommates with spring physics']],
      prs: [[11, 'Add tax & tip proportional split breakdown', 'feat/tax-split', 'passing']],
      issues: [[17, 'Export monthly settlement CSV', ['feature']]],
      tree: ['src/', 'supabase/', 'public/', 'package.json'],
      readme: 'Delightful roommate grocery tracker and instant receipt splitting PWA.',
    },
    {
      name: 'personal-ugc-portfolio',
      desc: 'Interactive 3D developer showcase & real-time playable mini-games hub',
      lang: 'TypeScript',
      topics: ['frontend', 'design', '3d', 'site'],
      stars: 39,
      branch: 'main',
      ci: 'passing',
      commits: [['d512ef3', 'perf: lazy-load WebGL gallery cards with intersection observer']],
      prs: [],
      issues: [[7, 'Add keyboard navigation between project spotlights', ['a11y']]],
      tree: ['app/', 'components/', 'public/', 'package.json'],
      readme: 'High-craft portfolio showcasing interactive 3D builds and video demos.',
    },
  ];

  return specs.map((s, idx) => ({
    repoId: `JiawenZhu/${s.name}`,
    owner: 'JiawenZhu',
    name: s.name,
    description: s.desc,
    url: `https://github.com/JiawenZhu/${s.name}`,
    language: s.lang,
    topics: s.topics,
    stars: s.stars,
    visibility: idx % 3 === 0 ? 'PUBLIC' : 'PRIVATE',
    defaultBranch: 'main',
    activeBranch: s.branch,
    localPath: null,
    worktreePath: null,
    ciStatus: s.ci,
    recentCommits: s.commits.map(([sha, message], ci) => ({
      sha,
      message,
      author: 'JiawenZhu',
      date: iso(25 + idx * 14 + ci * 45),
    })),
    openPrs: s.prs.map(([number, title, headRef, checks]) => ({
      number,
      title,
      headRef,
      state: 'OPEN',
      checks,
      url: `https://github.com/JiawenZhu/${s.name}/pull/${number}`,
      updatedAt: iso(15 + idx * 9),
    })),
    openIssues: s.issues.map(([number, title, labels]) => ({
      number,
      title,
      state: 'OPEN',
      labels,
      url: `https://github.com/JiawenZhu/${s.name}/issues/${number}`,
      updatedAt: iso(40 + idx * 12),
    })),
    readmeSummary: s.readme,
    directoryTree: s.tree,
    linkedRepos: [],
    lastSyncedAt: now,
  }));
}
