# StackHouse HQ — 3D Multi-Floor Hybrid AI GitHub Agent Tower

[![Live Demo on Firebase](https://img.shields.io/badge/Live_App-stackhouse--hybrid--2026.web.app-FFCA28?logo=firebase&logoColor=black)](https://stackhouse-hybrid-2026.web.app)
[![Firebase AI Logic](https://img.shields.io/badge/Firebase_AI_Logic-Hybrid_Inference_(PREFER__ON__DEVICE)-4285F4?logo=googlecloud&logoColor=white)](https://firebase.google.com/docs/ai-logic)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](./LICENSE)

> Built for the **#BuildHybridAI 2026 — Firebase Hybrid AI Hackathon** ([**Devpost Submission & Full Walkthrough**](./DEVPOST_SUBMISSION.md)).  
> **Live Public URL:** https://stackhouse-hybrid-2026.web.app  
> **GitHub Repository:** https://github.com/JiawenZhu/stackhouse-hq

**StackHouse HQ** transforms your GitHub organization into a **realistic, open-front 3D architectural cutaway tower** where **1 GitHub Repository = 1 Autonomous 3D Engineer Agent** living and working across 7 specialized floors.

Click any agent in the building to glide the camera into a **studio 3D portrait voice call** powered by **Firebase AI Logic Hybrid Inference (`firebase/ai`)** + **WebGPU Open-Source Voice (`Kokoro-82M`)**. Your on-device **Gemini Nano** presenter briefs you on what has been fixed vs. what is still unfixed, records structured notes from your conversation into **`CONVERSATION_NOTES.md`** & **`ISSUES_LOG.md`** (persisted in **Cloud Firestore** with IndexedDB offline caching), and **hands the work to a real coding CLI** (**Claude Code**, **Codex** or **Antigravity**, plus local **Ollama**), then reads its result back to you in the chat.

![StackHouse HQ full 7-floor 3D cutaway tower in Day lighting showing the clean white lobby directory HUD, per-floor agent status dots, quiet control strip, and Agents directory](./docs/screenshots/01-full-tower-day.png)

---

## Visual Walkthrough (All 15 Live Captures)

Captured directly against **`https://stackhouse-hybrid-2026.web.app`** in Chrome WebGL (`1440×900`, `N8AOPostPass` ambient occlusion, `ACESFilmicToneMapping`, and selective bloom) with **0 page errors**.

| **2. Vice-City Coastal Dusk & Skyline** | **3. Selective Bloom Atmosphere (Night)** |
| :---: | :---: |
| ![StackHouse HQ in Dusk lighting with coral-violet GLSL sky dome, warm interior bounce lighting, and lit downtown skyscraper clusters](./docs/screenshots/02-full-tower-dusk.png) | ![StackHouse HQ in Night mode showing selective bloom across rooftop signage, string lights, plaza bollards, and LED vehicle lights](./docs/screenshots/03-full-tower-night-bloom.png) |
| Procedural Rayleigh/Mie Dusk sky dome, warm studio bounce & lit skyline suites. | Selective bloom glow on signage, string lights, bollards & taillights. |

| **4. Rooftop Sky Garden Terrace** | **5. Floor 05 — The Bridge (Executive KPI Wall)** |
| :---: | :---: |
| ![Rooftop Sky Garden featuring illuminated STACKHOUSE HQ signage, string lights, cedar planters, and relaxing agents](./docs/screenshots/04-sky-garden-rooftop.png) | ![Floor 05 The Bridge walnut executive suite showing live GitHub organization KPI wall metrics](./docs/screenshots/05-the-bridge-kpi.png) |
| `R Sky Garden` terrace deck, cedar planters & illuminated HQ marquee. | Walnut executive floor displaying `16 Repos`, `11 Open PRs`, and `17 Open Issues`. |

| **6. Floor 04 — The Lab (AI & Voice R&D)** | **7. Floor 03 — Ops Control (CI/CD Wall)** |
| :---: | :---: |
| ![Floor 04 The Lab featuring AI architecture whiteboard, wooden amphitheater seating, and glass review pod](./docs/screenshots/06-the-lab-ai.png) | ![Floor 03 Ops Control showing glare-free matte OLED telemetry monitor and multi-runtime workstations](./docs/screenshots/07-ops-control-telemetry.png) |
| AI/ML & Voice R&D floor with whiteboard diagrams, glass pod & amphitheater. | Anti-glare matte OLED wall monitor tracking live CI checks, branches & runtimes. |

| **8. Floor 02 — The Studio & Spiral Slide** | **9. Floor 01 — Rec Lounge & Live Banter** |
| :---: | :---: |
| ![Floor 02 The Studio featuring terracotta accent walls and curved copper spiral slide entry](./docs/screenshots/08-the-studio-slide.png) | ![Floor 01 The Rec & Lounge showing billiards pool table, ping-pong rally, and idle agents](./docs/screenshots/09-rec-lounge-games.png) |
| Frontend & Product studio featuring terracotta walls & curved multi-floor slide. | Idle engineers play billiards & ping-pong with contextual low-latency banter. |

| **10. Ground Floor — The Commons & Plaza** | **11. Wayfinding Activity Feed** |
| :---: | :---: |
| ![Ground Floor G The Commons artisan coffee bar, spiral slide landing pad, and clearcoat vehicles](./docs/screenshots/10-the-commons-cafe.png) | ![Right directory switched to Activity tab showing clean relative timestamps and runtime events](./docs/screenshots/11-live-activity-feed.png) |
| Artisan espresso bar, slide landing pad, clearcoat cars & textured avenue. | Clean chronological activity feed (*Coding*, *Thinking*, slide rides & runtime actions). |

| **12. Modern 3D Portrait Voice Drawer (Mateo)** | **13. Live Editable `CONVERSATION_NOTES.md`** |
| :---: | :---: |
| ![Modernized white building-wayfinding voice drawer for Mateo with studio 3D portrait, waveform meter, note logging, and quick actions](./docs/screenshots/12-voice-portrait-mateo.png) | ![Notes tab displaying editable CONVERSATION_NOTES.md with one-click Save to disk and Firestore](./docs/screenshots/13-markdown-conversation-notes.png) |
| Studio 3D portrait, FFT level meter, quick suggestions, hold-to-talk & collapsible settings. | Live editable `CONVERSATION_NOTES.md` persisted to disk + Cloud Firestore (`Save`). |

| **14. Live Editable `ISSUES_LOG.md`** | **15. Character-Specific Expressive Rig (Maya)** |
| :---: | :---: |
| ![Issues log tab displaying ISSUES_LOG.md with active branch, CI state, and open issues](./docs/screenshots/14-markdown-issues-log.png) | ![Maya 3D studio portrait with designer wireframe glasses, layered hair ribbon blades, Markdown conversation reply, and Floor 02 backdrop](./docs/screenshots/15-voice-portrait-maya.png) |
| Real-time fixed vs. unfixed `ISSUES_LOG.md` compiled into `AGENT_BRIEF.md` on hand-off. | Distinct per-agent portrait traits (glasses, hair blades, irises) & Markdown replies. |

### Screenshot-by-Screenshot Breakdown

1. **`01-full-tower-day.png` — Modern Wayfinding Overview (Day):** Renders the 7-level open-front cutaway building (`Sky Garden` down to `G The Commons`) paired with an architectural lobby directory (floor codes `R`–`G` and live agent state dots), quiet top strip (`Day`/`Dusk`/`Night`, `Orbit`/`Follow`/`Walk`, `Names`/`Glow`, GitHub sync), searchable `Agents` list, and quiet bottom status line.
2. **`02-full-tower-dusk.png` — Coastal Dusk Horizon:** Shifts the procedural GLSL sky shader (`CityBackdrop.tsx`) into a twilight coral-violet gradient while warming interior LEDs and illuminating background skyscraper suite bands.
3. **`03-full-tower-night-bloom.png` — Night Selective Bloom:** Showcases `n8ao` ambient occlusion and `postprocessing` selective bloom across rooftop string lights, plaza bollards, LED vehicle lights, and server racks.
4. **`04-sky-garden-rooftop.png` — Rooftop Sky Garden (`R`):** Selecting `Sky Garden` smoothly glides `TowerCameraRig` up to the illuminated **STACKHOUSE HQ** marquee, cedar planters, and glass terrace guardrails.
5. **`05-the-bridge-kpi.png` — Executive Suite (`05 The Bridge`):** Dark walnut paneling and glass boardroom fronting the real-time CanvasTexture KPI wall (`16 Repos`, `11 Open PRs`, `17 Open Issues`).
6. **`06-the-lab-ai.png` — AI & Voice R&D (`04 The Lab`):** Features the Agent Architecture whiteboard, glass review pod, stepped wooden amphitheater stairs, and multi-monitor workstations.
7. **`07-ops-control-telemetry.png` — Telemetry Center (`03 Ops Control`):** Engineered with anti-glare matte OLED screens (`roughness: 0.85`) tracking live branches, CI status, and coding runtime telemetry beside blinking server racks.
8. **`08-the-studio-slide.png` — Frontend Studio (`02 The Studio`):** Terracotta accent walls, botanical trees, collaborative desks, and the polished curved copper **spiral slide** entry connecting down through the building.
9. **`09-rec-lounge-games.png` — Rec & Lounge (`01 The Rec & Lounge`):** Idle agents autonomously navigate downstairs via `shared/navGraph.ts` to play billiards and ping-pong with contextual banter.
10. **`10-the-commons-cafe.png` — Lobby & Streetscape (`G The Commons`):** Artisan espresso bar next to the spiral slide landing mat, overlooking the granite sidewalk and sculpted clearcoat cars.
11. **`11-live-activity-feed.png` — Real-Time Wayfinding Activity Feed:** Switching the right directory to `Activity` surfaces chronological events (*Antigravity*, *Ollama*, celebrations, spiral slide rides, and repo reviews).
12. **`12-voice-portrait-mateo.png` — On-Demand 3D Portrait & Voice Drawer (`Mateo`):** Clicking an agent zooms into Floor 05 and lazy-loads `AgentVoiceModal.tsx` (`ExpressivePortrait.tsx` + voice engine + Firebase SDK only on demand) with quick actions, `Hold to talk`, and collapsible `Settings`.
13. **`13-markdown-conversation-notes.png` — Editable `CONVERSATION_NOTES.md` (`Notes` Tab):** Displays distilled user intent, pending action items, and hand-off sections with one-click **Save** syncing to disk and Cloud Firestore.
14. **`14-markdown-issues-log.png` — Editable `ISSUES_LOG.md` (`Issues log` Tab):** Tracks active branch, CI health, unfixed issues, shipped fixes, and runtime logs compiled into `AGENT_BRIEF.md` on dispatch.
15. **`15-voice-portrait-maya.png` — Multi-Trait Character Portrait & Markdown Reply (`Maya`):** Renders Maya's distinct 3D studio rig (emerald irises, wireframe glasses, tapered hair blades) speaking a structured briefing while her character stands on Floor 02 beside the glass elevator.

---

## Architecture & Firebase Hybrid AI Flow

![StackHouse HQ Architecture at a Glance](./docs/screenshots/architecture-at-a-glance.png)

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

### 6. Graphics and Walk Mode

**The look.** Light, air and lens are built to read like a game rather than a diagram
([`scene/EnvironmentLighting.tsx`](./client/src/hq/scene/EnvironmentLighting.tsx),
[`scene/PostPipeline.tsx`](./client/src/hq/scene/PostPipeline.tsx)):
- a low sun that reaches deep into the open-fronted floors, with soft PCF shadows whose frustum tightens around what
  you're looking at (the whole tower, one floor, or the few metres around you) and snaps to whole texels so edges
  don't crawl;
- reflections rendered from the same sky you see (drifting clouds, a sun disc, Day / Dusk / Night), exponential fog,
  and a pool of six ceiling lights that follows your focus (the light count never changes, so nothing recompiles);
- floors, walls and decks with generated normal and roughness maps (oak planks, stone tiles with grout, board-formed
  concrete, brick), anisotropic filtering;
- **Rain** (the cloud button by Day / Dusk / Night): GPU rain that falls everywhere but under the roof, an overcast sky,
  denser fog and wet, glossy decks and streets; dust drifting through the rooms;
- post-processing: N8AO ambient occlusion, bloom from anything brighter than white, ACES tone mapping, a light colour
  grade, a vignette and, on High, a faint lens fringe and film grain.

**Graphics quality** (top bar, saved per browser): **Low** draws straight to the screen with no post-processing,
**Medium** adds AO, bloom and SMAA at up to 1.5× resolution, **High** adds 4× MSAA, 4096 px shadows, the lens finish and
up to 2× resolution. **Auto** (the default) starts on Medium (Low on phones and 4-core machines), steps down after
three slow seconds and tries one step up after a long smooth spell, giving up on a step that didn't hold
([`quality.ts`](./client/src/hq/quality.ts)). The tier is on `window.__stackhouseStats`.

**Walk mode** (`Walk` in the top bar) puts you in the tower in first person
([`walk/WalkController.tsx`](./client/src/hq/walk/WalkController.tsx), rules in
[`walk/walkPhysics.ts`](./client/src/hq/walk/walkPhysics.ts)):

| Control | |
| --- | --- |
| Click the view | capture the mouse (pointer lock); **Esc** lets it go and brings the panels back |
| Mouse | look around (where the mouse can't be captured: drag to look, arrow keys turn) |
| **W A S D** | walk; **Shift** runs, **Space** jumps |
| **E** (or click, or Enter) | talk to whoever is under the crosshair (opens the voice chat), call the elevator, ride the slide |
| **PgUp / PgDn** (or **]** / **[**) | take the elevator up or down a floor; clicking a floor in the directory rides there |
| Gamepad | left stick walks, right stick looks, A jumps, X talks / uses |

**Talking to someone, face to face** (any floor, Walk or Orbit,
[`avatars/conversation.ts`](./client/src/hq/avatars/conversation.ts)): point at a person (the crosshair in Walk mode,
the mouse in Orbit) and they look round at you and wave. Open the chat (E, a click, or their name) and they get up from
whatever they were doing (stepping out beside their chair at a desk), turn to face you and stay put while you talk:
they wave hello, gesture and move their mouth with the voice while speaking, nod while listening, and put a hand to
their chin while thinking. In Walk mode your view turns to them; the floor directory folds into a small tab while the
chat is open. They open by saying who they are, what they can do for you (walk you through the code, say what's
shipped and what's open, take notes, hand the work to a coding agent) and which open issue they'd take next; **What
can you do?** asks again.

You collide with desks, walls, railings and people; walk up the curved stairs between floors (the slabs are open over
each flight, with glass guards around the stairwell), ride the glass elevator (its cab rides with you), or take the
spiral slide from The Studio down to The Commons. The camera moves like a person: head bob, a dip when you land, a
slight lean into strafes, a wider view when you run. The HUD has a compass with a marker for everyone on your floor
and the lift and slide with distances, the floor you're on, a crosshair that opens up when E would do something, and
the elevator's floor buttons. Orbit and Follow work as before. QA can place the walker with
`window.__stackhouseWalk.teleport(x, y, z, yaw, pitch)`.

The look and walk mode take their cues from first-person browser games (a custom HDR post chain, pointer-lock input
with drag and arrow-key fallbacks, head bob and landing feel); the code here is written for StackHouse.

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
