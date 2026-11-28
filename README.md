# StackHouse HQ — 3D Multi-Floor Hybrid AI GitHub Agent Tower

[![Live Demo on Firebase](https://img.shields.io/badge/Live_App-stackhouse--hybrid--2026.web.app-FFCA28?logo=firebase&logoColor=black)](https://stackhouse-hybrid-2026.web.app)
[![Firebase AI Logic](https://img.shields.io/badge/Firebase_AI_Logic-Hybrid_Inference_(PREFER__ON__DEVICE)-4285F4?logo=googlecloud&logoColor=white)](https://firebase.google.com/docs/ai-logic)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](./LICENSE)

> Built for the **#BuildHybridAI 2026 — Firebase Hybrid AI Hackathon**.  
> **Live Public URL:** https://stackhouse-hybrid-2026.web.app  
> **GitHub Repository:** https://github.com/JiawenZhu/stackhouse-hq

**StackHouse HQ** transforms your GitHub organization into a **realistic, open-front 3D architectural cutaway tower** where **1 GitHub Repository = 1 Autonomous 3D Engineer Agent** living and working across 7 specialized floors.

Click any agent in the building to glide the camera into a **studio 3D portrait voice call** powered by **Firebase AI Logic Hybrid Inference (`firebase/ai`)** + **WebGPU Open-Source Voice (`Kokoro-82M`)**. Your on-device **Gemini Nano** presenter briefs you on what has been fixed vs. what is still unfixed, records structured notes from your conversation into **`CONVERSATION_NOTES.md`** & **`ISSUES_LOG.md`** (persisted in **Cloud Firestore** with IndexedDB offline caching), and **hands the work to a real coding CLI** (**Claude Code**, **Codex** or **Antigravity**, plus local **Ollama**), then reads its result back to you in the chat.

---

## Architecture & Firebase Hybrid AI Flow

```mermaid
flowchart LR
  subgraph Client["Browser Client (Three.js + R3F + WebGPU + Firebase Web SDK)"]
    Tower["3D 7-Floor PBR Cutaway Tower\n(N8AO + Sky Dome + Skyline)"]
    Voice["Open-Source Voice Cascade\n(Semantic VAD + Kokoro-82M WebGPU)"]
    Portrait["Stylized 3D Studio Portrait\n(60 FPS Live Viseme Lip-Sync)"]
    HybridSDK["Firebase AI Logic (@firebase/ai)\nInferenceMode.PREFER_ON_DEVICE"]
    LocalNano["On-Device Gemini Nano\n(ChromeAdapter · $0 Cost · 0ms Net)"]
    FSClient["Cloud Firestore SDK\n(Multi-Tab IndexedDB Offline Cache)"]
  end

  subgraph Cloud["Google Cloud & Firebase (stackhouse-hybrid-2026)"]
    CloudGemini["Cloud Gemini 3.8 Flash & 3.8 Flash Live\n(Gemini Developer API via GoogleAIBackend)"]
    Firestore[("Cloud Firestore (nam5)\nworkspaces / agents / markdownDocs /\nconversations / telemetry")]
    Hosting["Firebase Hosting CDN\n(Immutable Chunk & WASM Caching)"]
    CloudRun["Cloud Run (stackhouse-hq-api)\nRepo Sync · Behavior Tree · Runtime Bridge"]
  end

  subgraph Runtimes["Coding Agent Runtimes"]
    Claude["Claude Code"]
    Codex["Codex CLI"]
    AGY["Antigravity"]
    Ollama["Local Gemma / Ollama"]
  end

  Voice --> HybridSDK
  HybridSDK -->|"1. Available locally"| LocalNano
  HybridSDK -->|"2. Seamless fallback"| CloudGemini
  LocalNano --> Portrait
  CloudGemini --> Portrait
  HybridSDK -->|"Sync notes, turns & routing telemetry"| FSClient
  FSClient <--> Firestore
  Hosting -->|"Rewrites /api/**"| CloudRun
  CloudRun <--> Firestore
  CloudRun -->|"AGENT_BRIEF.md +\nISSUES_LOG.md +\nCONVERSATION_NOTES.md"| Claude & Codex & AGY & Ollama
```

---

## Key Features

### 1. Genuine Firebase AI Logic Hybrid Inference (`firebase/ai`)
Implemented in [`client/src/firebase/firebaseClient.ts`](./client/src/firebase/firebaseClient.ts) and [`client/src/firebase/hybridAiService.ts`](./client/src/firebase/hybridAiService.ts):
- Uses `getAI(app, { backend: new GoogleAIBackend() })` (the **Gemini Developer API**, which has a free tier), `getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, inCloudParams: { model: 'gemini-3.8-flash', ... }, onDeviceParams: { ... } })`, and `getLiveGenerativeModel(ai, { model: 'gemini-3.8-flash-live', ... })`. Set `VITE_FIREBASE_AI_BACKEND=agent-platform` to use the paid Agent Platform (Vertex AI) Gemini API instead.
- Thinking is off for spoken replies (`thinkingBudget: 0`): a voice answer needs to be quick, and thinking tokens would count against the reply's 240-token limit.
- Without a Firebase key (or after a permanent Firebase error) the chat keeps working on the server's replies built from the repo's data ([`client/src/firebase/hybridMode.ts`](./client/src/firebase/hybridMode.ts)).
- **Live Switchable Routing Modes in UI:** Toggle between **`Prefer On-Device (Hybrid)`**, **`Only On-Device (Nano)`**, and **`Prefer Cloud (Gemini 3.8 Flash)`** right inside the agent voice drawer to test local-first inference vs. automatic cloud fallback in real time.
- **Per-Turn Routing Telemetry:** Reads `chunk.inferenceSource` / `response.inferenceSource` (`on_device` vs `in_cloud`) and logs latency, character counts, and fallback events to `workspaces/{wsId}/telemetry/{eventId}` in Cloud Firestore.

### 2. Pick a Voice: Natural (Downloads Once) or Computer (Instant)
The first time you open a voice chat you choose how the agent sounds ([`client/src/voice/useAgentVoice.ts`](./client/src/voice/useAgentVoice.ts)):
- **Natural voice** — Kokoro-82M running in your browser (WebGPU, in a Web Worker). It shows its download progress (about 330 MB, once), and the agent switches to it as soon as it's ready.
- **Computer voice** — the browser's built-in speech, which starts immediately.

The natural voice's model is kept in the browser's Origin Private File System ([`client/src/voice/modelStore.ts`](./client/src/voice/modelStore.ts)), so it downloads once per browser and later visits load it from disk in a few seconds. Your choice is remembered, and you can switch at any time under **Settings** in the chat. Agent replies are shown as formatted Markdown.

### 3. Hand Work to Claude Code, Codex or Antigravity
Say "fix it", "ask Codex to…", or press **Hand off** in the chat, and the agent passes the work to a real coding CLI on the computer the office runs on ([`server/agents/handoff.ts`](./server/agents/handoff.ts), [`server/agents/runtimeBridge.ts`](./server/agents/runtimeBridge.ts)):
- A card in the chat shows what the CLI is doing step by step, then its summary and any pull request link; the agent reads the result aloud.
- Follow-ups continue the same CLI session; one asked during a run waits for it.
- Each result is written to the repo's `CONVERSATION_NOTES.md` under "Hand-off results". Without the CLI installed, the request is saved under "Waiting for the next coding session" instead.
- The public site runs the demo, so hand-offs there are simulated and marked **demo**. Details and safety notes: [`docs/voice-handoff.md`](./docs/voice-handoff.md).

### 4. Presenter + Note-Taker & 3-File Markdown Handoff Memory
Instead of losing spoken bug reports in ephemeral chat, Nano acts as each repository's **Presenter & Note-Taker** ([`server/notes/repoNotesStore.ts`](./server/notes/repoNotesStore.ts)):
- **`ISSUES_LOG.md`** — Tracks Fixed & Shipped commits, Unfixed / Open GitHub Issues, Open PRs, CI status, and coding runtime execution logs.
- **`CONVERSATION_NOTES.md`** — Captures distilled human intent (`[NOTE: ...]`), pending action items, and the raw Human ↔ Hybrid AI transcript.
- **`AGENT_BRIEF.md`** — Auto-synthesized handoff brief combining both Markdown files when dispatching tasks to **Claude Code**, **Codex**, **Antigravity**, or **Ollama**.
- All three files are live-editable in the UI modal tabs and synced to **Cloud Firestore** (`markdownDocs/{docId}`).

### 5. Realistic 7-Level Architectural Cutaway Tower
- **Rooftop — `Sky Garden`:** Illuminated roof signage, string lights, planters, glass railings, and smoke-break terrace.
- **Floor 05 — `The Bridge`:** Executive/flagship repos, walnut finishes, glass boardroom, and live org KPI wall.
- **Floor 04 — `The Lab`:** AI/ML/Voice R&D repos, collaborative desks, whiteboard, and wooden amphitheater seating.
- **Floor 03 — `Ops Control`:** Infra/Backend/CLI repos facing matte anti-glare CI/CD & runtime telemetry monitors.
- **Floor 02 — `The Studio`:** Product/Design/Frontend repos, terracotta accents, and spiral slide entry.
- **Floor 01 — `The Rec & Lounge`:** Animated billiards/pool table, interactive ping-pong rallies, and lounge.
- **Ground — `G The Commons`:** Artisan espresso bar, spiral slide landing zone, granite sidewalk plaza, sculpted clearcoat vehicles, and passing avenue traffic framed by a custom GLSL Rayleigh/Mie sky dome (Day / Vice-City Dusk / Night) and instanced city skyline with `N8AOPostPass` ambient occlusion.
- **Lobby directory HUD:** a building-directory panel lists every floor with a coloured dot per agent's state (coding, thinking, free), next to a people list you can search, so you can find an agent without flying around ([`client/src/hq/hud/TowerHud.tsx`](./client/src/hq/hud/TowerHud.tsx)). It adapts to phones.

---

## Cloud Firestore Data Model & Security

Defined with shared Zod schemas in [`shared/firebaseSchema.ts`](./shared/firebaseSchema.ts) and enforced by [`firestore.rules`](./firestore.rules) + [`firestore.indexes.json`](./firestore.indexes.json). Notes, conversations, dispatches and telemetry can be read only by the workspace's owner (in the public demo, browsers can write them but not read them back; the server reads them with the Admin SDK):

```text
workspaces/{workspaceId}                          # Tower metadata & aggregate Hybrid AI stats
 ├── floors/{floorId}                             # Architectural floor definitions & assigned repos
 ├── agents/{agentId}                             # 1 Agent = 1 GitHub Repo state & RepoContext summary
 │    ├── markdownDocs/{issues_log | conversation_notes | agent_brief}
 │    └── conversations/{turnId}                  # Turn log + inferenceMode + inferenceSource + latencyMs
 ├── dispatches/{dispatchId}                      # Coding runtime task handoffs (claude/codex/antigravity/ollama)
 └── telemetry/{eventId}                          # Hybrid AI routing telemetry (on_device vs in_cloud)
```

---

## Quick Start (Local Development)

```bash
# 1. Install dependencies
npm install

# 2. Copy the environment template and fill in your own Firebase web app's values
#    (.env.local is git-ignored; Vite reads it from the repo root)
cp .env.example .env.local

# 3. Build client & server bundles
npm run build

# 4. Launch StackHouse HQ on http://localhost:4388 (Demo Mode or Live GitHub via gh auth)
SWARM_HOME="$PWD/.swarm-home" SWARM_PORT=4388 node --import tsx server/index.ts --demo
```

To sync your real GitHub repositories, authenticate `gh auth login` (or set `GITHUB_TOKEN`) and omit `--demo`.

Without `VITE_FIREBASE_API_KEY` the app still runs: Firebase stays off and agents answer from the server. Real hand-offs need the `claude`, `codex` or `agy` CLI installed and signed in on the same computer.

### Enable Chrome On-Device Gemini Nano (Optional for Local `ON_DEVICE` Mode)
In Chrome 138+ desktop:
1. Enable `chrome://flags/#optimization-guide-on-device-model` → **Enabled BypassPerfRequirement**
2. Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` → **Enabled**
3. On any browser without Gemini Nano (Safari, Firefox, Mobile, or unflagged Chrome), Firebase AI Logic's `InferenceMode.PREFER_ON_DEVICE` **automatically falls back to Cloud Gemini 3.8 Flash** with zero code changes!

---

## Firebase & Cloud Run Deployment

```bash
# 1. Build optimized Vite vendor chunks + Node 24 server bundle (with .env.local in the repo root,
#    so the Firebase settings are built into the page)
npm run build

# 2. Deploy Cloud Run backend API (us-central1)
gcloud run deploy stackhouse-hq-api \
  --source . \
  --region us-central1 \
  --project stackhouse-hybrid-2026 \
  --allow-unauthenticated

# 3. Deploy Firestore Security Rules, Composite Indexes & Firebase Hosting CDN
firebase deploy --only firestore:rules,firestore:indexes,hosting --project stackhouse-hybrid-2026
```

One-time Gemini setup for a new Firebase project: in the Firebase console open **AI Services → AI Logic → Get started** and choose the **Gemini Developer API**. Then, in Google Cloud → Credentials, allow the web API key to call the Firebase AI Logic API (`firebasevertexai.googleapis.com`).

### Keeping keys safe
- Real values live only in `.env.local`, which is git-ignored; `.env.example` holds placeholders.
- A Firebase web API key always ends up in the page, so restrict it in Google Cloud: only your Hosting domains (and `localhost` for development) as referrers, and only the Firebase APIs the app uses. Turning on Firebase App Check adds stronger protection.

---

## Credits & License

MIT Licensed ([`LICENSE`](./LICENSE)). Architectural 3D multi-floor cutaway HQ, Firebase AI Logic Hybrid Inference integration, Firestore schema, sculpted 3D studio portrait rig, and open-source WebGPU voice/Nano pipeline built by **Evan (Jiawen) Zhu**, refactored upon the MIT-licensed [`leonvanzyl/cubefarm`](https://github.com/leonvanzyl/cubefarm) foundation.
