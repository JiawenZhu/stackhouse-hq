// Click-to-Talk Big 3D Avatar Conversation Panel powered by CareerVivid's ported
// open-source voice model (Kyutai Pocket TTS / Kokoro-82M WebGPU) + Nano LLM (Presenter & Note-Taker)
// + Live Markdown Handoff Memory (`ISSUES_LOG.md` & `CONVERSATION_NOTES.md`) for Claude/Codex/Antigravity/Ollama.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import {
  Cpu,
  ExternalLink,
  FileCheck2,
  FileText,
  GitBranch,
  GitPullRequest,
  MessageSquare,
  Mic,
  MicOff,
  Play,
  Radio,
  Rocket,
  Save,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import type { RepoAgent, RuntimeKind, VoiceBackendStatus, VoiceTaskDispatch } from '../../../shared/hqTypes';
import type { HybridInferenceMode } from '../../../shared/firebaseSchema';
import { syncMarkdownDocToFirestore } from '../firebase/hybridAiService';
import { ExpressivePortrait } from '../hq/avatars/ExpressivePortrait';
import { useHqStore } from '../hq/hqStore';
import { useAgentVoice } from '../voice/useAgentVoice';
import { VOICE_OPTIONS } from '../voice/voiceCatalog';
import type { VisemeFrame } from '../voice/speakers';

const RUNTIMES: Array<{ id: RuntimeKind; label: string }> = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex CLI' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'ollama', label: 'Ollama / Gemma' },
];

interface RepoNotesResponse {
  repoId: string;
  issuesLogPath: string;
  conversationNotesPath: string;
  agentBriefPath: string;
  issuesLogMd: string;
  conversationNotesMd: string;
  agentBriefMd: string;
  fixedCount: number;
  unfixedCount: number;
  noteCount: number;
}

/** Live 60 FPS audio-reactive waveform bar meter driven directly by readViseme(). */
function LiveWaveform({
  callState,
  readViseme,
}: {
  callState: 'idle' | 'listening' | 'thinking' | 'speaking';
  readViseme: () => VisemeFrame;
}) {
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const vis = readViseme();
      const now = performance.now() / 110;
      barsRef.current.forEach((el, idx) => {
        if (!el) return;
        const centerWeight = 1 - Math.abs(idx - 7.5) / 8.5;
        let h = 4;
        if (callState === 'speaking') {
          h =
            5 +
            Math.min(
              28,
              (vis.level * 30 + vis.jawOpen * 12) * centerWeight * (0.65 + 0.35 * Math.sin(now * 2.2 + idx * 0.7)),
            );
        } else if (callState === 'listening') {
          h = 5 + Math.abs(Math.sin(now * 1.4 + idx * 0.6)) * 12 * centerWeight;
        } else if (callState === 'thinking') {
          h = 4 + Math.abs(Math.sin(now * 2.6 + idx * 0.45)) * 8;
        }
        el.style.height = `${Math.round(h)}px`;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [callState, readViseme]);

  return (
    <div className="sh-waveform" aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            barsRef.current[i] = el;
          }}
          className={`sh-wave-bar is-${callState}`}
        />
      ))}
    </div>
  );
}

export function AgentVoiceModal({
  agent,
  voiceStatus,
  onClose,
  onDispatchTask,
  onCelebrate,
}: {
  agent: RepoAgent | null;
  voiceStatus: VoiceBackendStatus;
  onClose: () => void;
  onDispatchTask: (agentId: string, dispatch: VoiceTaskDispatch, runtime?: RuntimeKind) => Promise<void>;
  onCelebrate: (agentId: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState('');
  const [selectedRuntime, setSelectedRuntime] = useState<RuntimeKind>(agent?.runtime ?? 'claude');
  const hybridMode = useHqStore((s) => s.hybridMode);
  const setHybridMode = useHqStore((s) => s.setHybridMode);
  const [activeTab, setActiveTab] = useState<'chat' | 'issues' | 'notes'>('chat');
  const [notesBundle, setNotesBundle] = useState<RepoNotesResponse | null>(null);
  const [editBuffer, setEditBuffer] = useState('');
  const [savingMd, setSavingMd] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const fetchNotes = useCallback(async (agentId: string) => {
    try {
      const r = await fetch(`/api/hq/agents/${encodeURIComponent(agentId)}/notes`);
      if (r.ok) {
        const data = (await r.json()) as RepoNotesResponse;
        setNotesBundle(data);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    if (agent) {
      setSelectedRuntime(agent.runtime);
      setActiveTab('chat');
      setSavedNotice(null);
      void fetchNotes(agent.id);
    } else {
      setNotesBundle(null);
    }
  }, [agent?.id, agent?.runtime, fetchNotes]);

  useEffect(() => {
    if (!notesBundle) return;
    if (activeTab === 'issues') setEditBuffer(notesBundle.issuesLogMd);
    if (activeTab === 'notes') setEditBuffer(notesBundle.conversationNotesMd);
  }, [activeTab, notesBundle]);

  const voice = useAgentVoice(
    agent,
    voiceStatus.pocketTtsAvailable,
    async (agentId, dispatch) => {
      await onDispatchTask(agentId, dispatch, selectedRuntime);
      void fetchNotes(agentId);
    },
    () => {
      if (agent) void fetchNotes(agent.id);
    },
  );

  useEffect(() => {
    if (scrollRef.current && activeTab === 'chat') {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [voice.transcript, voice.heardInterim, activeTab]);

  if (!agent) return null;

  const submitDraft = () => {
    if (!draft.trim()) return;
    setActiveTab('chat');
    voice.sendText(draft);
    setDraft('');
  };

  const handleSaveMarkdown = async () => {
    if (activeTab !== 'issues' && activeTab !== 'notes') return;
    setSavingMd(true);
    try {
      const res = await fetch(`/api/hq/agents/${encodeURIComponent(agent.id)}/notes/${activeTab}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editBuffer }),
      });
      if (res.ok) {
        const data = (await res.json()) as RepoNotesResponse;
        setNotesBundle(data);
        void syncMarkdownDocToFirestore({
          agentId: agent.id,
          repoId: agent.repoId,
          docId: activeTab === 'issues' ? 'issues_log' : 'conversation_notes',
          fileName: activeTab === 'issues' ? 'ISSUES_LOG.md' : 'CONVERSATION_NOTES.md',
          content: editBuffer,
          fixedCount: data.fixedCount,
          unfixedCount: data.unfixedCount,
          noteCount: data.noteCount,
          updatedBy: 'human',
        });
        setSavedNotice(`Saved ${activeTab === 'issues' ? 'ISSUES_LOG.md' : 'CONVERSATION_NOTES.md'} + Firestore`);
        window.setTimeout(() => setSavedNotice(null), 2200);
      }
    } finally {
      setSavingMd(false);
    }
  };

  const handleHandoffNotes = async () => {
    const taskTitle = agent.repo.openIssues[0]
      ? `Fix #${agent.repo.openIssues[0].number} using CONVERSATION_NOTES.md & ISSUES_LOG.md`
      : `Execute user notes from CONVERSATION_NOTES.md on ${agent.repo.name}`;
    setActiveTab('chat');
    await onDispatchTask(
      agent.id,
      {
        shouldDispatch: true,
        actionKind: 'fix',
        taskTitle,
        taskPrompt: `Read ISSUES_LOG.md and CONVERSATION_NOTES.md to address user intent and unfixed issues on ${agent.repo.name}.`,
        confidence: 1,
      },
      selectedRuntime,
    );
    void fetchNotes(agent.id);
  };

  const quickTasks: Array<{ label: string; prompt: string }> = [
    {
      label: 'Present Fixed vs Unfixed',
      prompt: 'Present what has been fixed and what is still unfixed right now.',
    },
    {
      label: agent.repo.openIssues[0] ? `Fix #${agent.repo.openIssues[0].number}` : 'Fix Top Bug',
      prompt: agent.repo.openIssues[0]
        ? `Fix issue #${agent.repo.openIssues[0].number}: ${agent.repo.openIssues[0].title} and open a PR`
        : `Audit ${agent.repo.name} for bugs, fix the highest-impact issue, and open a PR`,
    },
  ];

  const brainBadge =
    voice.activeBrainSource === 'firebase_on_device' || voice.activeBrainSource === 'chrome_nano'
      ? '⚡ On-Device · Gemini Nano (Firebase AI)'
      : voice.activeBrainSource === 'firebase_in_cloud'
        ? '☁️ Cloud Fallback · Gemini 3.8 Flash (Firebase AI)'
        : voice.activeBrainSource === 'ollama_nano'
          ? `Local Nano (${voiceStatus.nanoServerModel ?? 'Ollama Gemma'})`
          : 'Firebase Hybrid AI · Presenter';

  const filteredVoices = VOICE_OPTIONS.filter(
    (v) => v.provider !== 'pocket' || voiceStatus.pocketTtsAvailable,
  );

  return (
    <aside className="sh-voice-drawer" aria-label={`Voice session with ${agent.displayName}`}>
      {/* Header */}
      <header className="sh-voice-header">
        <div>
          <div className="sh-voice-title-row">
            <h2>{agent.displayName}</h2>
            <span className={`sh-pill-state is-${agent.state}`}>{agent.state.replace('_', ' ')}</span>
          </div>
          <p className="sh-voice-subtitle">
            {agent.roleTitle} · <strong>{agent.repoId}</strong>
          </p>
        </div>
        <div className="sh-voice-header-actions">
          <a
            href={agent.repo.url}
            target="_blank"
            rel="noreferrer"
            className="sh-icon-btn"
            title="Open GitHub repository"
          >
            <ExternalLink size={15} />
          </a>
          <button type="button" className="sh-icon-btn" onClick={onClose} aria-label="Close voice panel">
            <X size={16} />
          </button>
        </div>
      </header>

      {/* Large High-Craft Sculpted 3D Studio Portrait Stage */}
      <div className={`sh-portrait-stage is-${voice.callState}`}>
        <Canvas
          dpr={[1, 2]}
          camera={{ position: [0, 0.02, 2.75], fov: 25 }}
          gl={{ antialias: true, alpha: true }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.06;
          }}
        >
          {/* Studio 3-point key, cool fill & colored rim lighting for sharp stylized contour */}
          <hemisphereLight args={['#f0f7ff', '#252136', 0.95]} />
          <directionalLight position={[2.2, 2.4, 3.6]} intensity={1.75} color="#fff7ed" castShadow />
          <directionalLight position={[-2.6, 1.0, 2.2]} intensity={0.82} color="#93c5fd" />
          <pointLight position={[0, 1.2, -1.9]} intensity={4.0} color={agent.appearance.accentColor} />
          <ExpressivePortrait
            appearance={agent.appearance}
            callState={voice.callState}
            readViseme={voice.readViseme}
          />
        </Canvas>

        {/* Floating Call State & Waveform overlay inside Portrait Stage */}
        <div className="sh-portrait-overlay">
          <div className="sh-portrait-badges">
            <span className="sh-chip">
              <Sparkles size={12} /> {brainBadge}
            </span>
            {notesBundle && (
              <span className="sh-chip">
                ✅ {notesBundle.fixedCount} Fixed · 🔴 {notesBundle.unfixedCount} Open
              </span>
            )}
          </div>
          <div className="sh-portrait-bottom">
            <span className={`sh-call-status is-${voice.callState}`}>
              {voice.callState === 'speaking'
                ? 'Presenting (Lip-Sync)'
                : voice.callState === 'listening'
                  ? 'Listening & Taking Notes…'
                  : voice.callState === 'thinking'
                    ? 'Nano Updating Notes…'
                    : 'Ready to Present'}
            </span>
            <LiveWaveform callState={voice.callState} readViseme={voice.readViseme} />
          </div>
        </div>
      </div>

      {/* Live Repository Metadata Bar */}
      <section className="sh-repo-meta-grid">
        <div className="sh-meta-pill">
          <GitBranch size={13} />
          <span>{agent.repo.activeBranch}</span>
        </div>
        <div className="sh-meta-pill">
          <GitPullRequest size={13} />
          <span>{agent.repo.openPrs.length} PRs</span>
        </div>
        <div className="sh-meta-pill">
          <Wrench size={13} />
          <span>{agent.repo.openIssues.length} Unfixed</span>
        </div>
        <div className={`sh-meta-pill is-ci-${agent.repo.ciStatus}`}>
          <span>CI: {agent.repo.ciStatus}</span>
        </div>
      </section>

      {/* Firebase Hybrid AI Mode + Coding Runtime + Open-Source Voice Selectors */}
      <section className="sh-selector-row">
        <label className="sh-select-group">
          <span>
            <Sparkles size={12} /> Firebase Hybrid AI
          </span>
          <select
            value={hybridMode}
            onChange={(e) => setHybridMode(e.target.value as HybridInferenceMode)}
            title="Firebase AI Logic InferenceMode"
          >
            <option value="prefer_on_device">Prefer On-Device (Hybrid)</option>
            <option value="only_on_device">Only On-Device (Nano)</option>
            <option value="prefer_in_cloud">Prefer Cloud (Gemini 3.8 Flash)</option>
          </select>
        </label>

        <label className="sh-select-group">
          <span>
            <Cpu size={12} /> Agent Handoff
          </span>
          <select value={selectedRuntime} onChange={(e) => setSelectedRuntime(e.target.value as RuntimeKind)}>
            {RUNTIMES.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="sh-select-group">
          <span>
            <Volume2 size={12} /> Voice
          </span>
          <select value={voice.voiceId} onChange={(e) => voice.switchVoice(e.target.value)}>
            {filteredVoices.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.name}
              </option>
            ))}
          </select>
        </label>
      </section>

      {/* Mode Tabs: Voice & Chat | ISSUES_LOG.md | CONVERSATION_NOTES.md */}
      <nav className="sh-md-tabs" aria-label="Presenter and Markdown logs">
        <button
          type="button"
          className={activeTab === 'chat' ? 'is-active' : ''}
          onClick={() => setActiveTab('chat')}
        >
          <MessageSquare size={12} /> Voice Chat
        </button>
        <button
          type="button"
          className={activeTab === 'issues' ? 'is-active' : ''}
          onClick={() => setActiveTab('issues')}
        >
          <FileCheck2 size={12} /> ISSUES_LOG.md
        </button>
        <button
          type="button"
          className={activeTab === 'notes' ? 'is-active' : ''}
          onClick={() => setActiveTab('notes')}
        >
          <FileText size={12} /> NOTES.md {notesBundle?.noteCount ? `(${notesBundle.noteCount})` : ''}
        </button>
      </nav>

      {activeTab === 'chat' ? (
        <>
          {/* Quick Presenter / Handoff Triggers */}
          <section className="sh-quick-actions">
            {quickTasks.map((qt, i) => (
              <button
                key={i}
                type="button"
                className="sh-quick-btn"
                onClick={() => voice.sendText(qt.prompt)}
              >
                <Play size={11} /> {qt.label}
              </button>
            ))}
            <button
              type="button"
              className="sh-quick-btn is-handoff"
              onClick={() => void handleHandoffNotes()}
              title="Send ISSUES_LOG.md + CONVERSATION_NOTES.md directly to the coding agent"
            >
              <Rocket size={11} /> Hand Off → {selectedRuntime}
            </button>
            <button
              type="button"
              className="sh-quick-btn is-accent"
              onClick={() => void onCelebrate(agent.id)}
              title="Trigger merge celebration dance"
            >
              🎉
            </button>
          </section>

          {/* Live Transcript */}
          <div ref={scrollRef} className="sh-transcript">
            {voice.transcript.map((item) => (
              <div key={item.id} className={`sh-msg is-${item.role}`}>
                <span className="sh-msg-role">
                  {item.role === 'user' ? 'You' : item.role === 'system' ? 'MD Handoff' : `${agent.displayName} (Nano)`}
                </span>
                <p>{item.text}</p>
              </div>
            ))}
            {voice.heardInterim && (
              <div className="sh-msg is-user is-interim">
                <span className="sh-msg-role">Hearing…</span>
                <p>{voice.heardInterim}</p>
              </div>
            )}
            {voice.micNotice && <div className="sh-mic-notice">{voice.micNotice}</div>}
          </div>
        </>
      ) : (
        /* Live Markdown File Inspector & Editor for ISSUES_LOG.md and CONVERSATION_NOTES.md */
        <div className="sh-md-editor-wrap">
          <div className="sh-md-toolbar">
            <code className="sh-md-path" title={activeTab === 'issues' ? notesBundle?.issuesLogPath : notesBundle?.conversationNotesPath}>
              {activeTab === 'issues' ? 'ISSUES_LOG.md' : 'CONVERSATION_NOTES.md'}
            </code>
            <div className="sh-md-toolbar-btns">
              <button
                type="button"
                className="sh-quick-btn"
                onClick={() => void handleSaveMarkdown()}
                disabled={savingMd}
              >
                <Save size={11} /> {savingMd ? 'Saving…' : 'Save MD'}
              </button>
              <button
                type="button"
                className="sh-quick-btn is-handoff"
                onClick={() => void handleHandoffNotes()}
              >
                <Rocket size={11} /> Fix via {selectedRuntime}
              </button>
            </div>
          </div>
          {savedNotice && <div className="sh-md-saved">{savedNotice}</div>}
          <textarea
            className="sh-md-textarea"
            value={editBuffer}
            onChange={(e) => setEditBuffer(e.target.value)}
            spellCheck={false}
          />
        </div>
      )}

      {/* Voice Controls: Push-to-Talk, Hands-Free, Interrupt, Mute */}
      <div className="sh-voice-controls">
        <button
          type="button"
          className={`sh-ptt-btn ${voice.pttActive ? 'is-active' : ''}`}
          onMouseDown={voice.startPushToTalk}
          onMouseUp={voice.stopPushToTalk}
          onMouseLeave={() => voice.pttActive && voice.stopPushToTalk()}
          onTouchStart={(e) => {
            e.preventDefault();
            voice.startPushToTalk();
          }}
          onTouchEnd={(e) => {
            e.preventDefault();
            voice.stopPushToTalk();
          }}
          disabled={!voice.speechSupported}
          title={voice.speechSupported ? 'Hold to talk to Nano Presenter & Note-Taker' : 'Speech recognition unavailable'}
        >
          <Mic size={15} /> {voice.pttActive ? 'Release to Send' : 'Hold to Talk'}
        </button>

        <button
          type="button"
          className={`sh-ctrl-btn ${voice.handsFree ? 'is-on' : ''}`}
          onClick={voice.toggleHandsFree}
          disabled={!voice.speechSupported}
          title="Toggle hands-free conversation with semantic VAD"
        >
          {voice.handsFree ? <Radio size={14} /> : <MicOff size={14} />}
          {voice.handsFree ? 'Hands-Free ON' : 'Hands-Free'}
        </button>

        <button
          type="button"
          className="sh-ctrl-btn"
          onClick={voice.interrupt}
          disabled={voice.callState !== 'speaking' && voice.callState !== 'thinking'}
          title="Interrupt / barge-in"
        >
          <Square size={13} /> Stop
        </button>

        <button
          type="button"
          className="sh-ctrl-btn is-icon"
          onClick={voice.toggleSpeakReplies}
          title={voice.speakReplies ? 'Mute spoken voice' : 'Unmute spoken voice'}
        >
          {voice.speakReplies ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
      </div>

      {/* Text / Note-Taking Input */}
      <form
        className="sh-chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          submitDraft();
        }}
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Give ${agent.displayName} notes or say "Fix #${agent.repo.openIssues[0]?.number ?? 1} via ${selectedRuntime}"…`}
        />
        <button type="submit" className="sh-send-btn" disabled={!draft.trim()} aria-label="Send message">
          <Send size={15} />
        </button>
      </form>
    </aside>
  );
}
