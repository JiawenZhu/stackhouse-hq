// The voice chat with one repo's agent: a live 3D portrait that lip-syncs, the conversation (Markdown replies), the
// repo's ISSUES_LOG.md / CONVERSATION_NOTES.md, and hand-off to a coding runtime. Before anything is said the
// visitor picks a voice: the natural one (a one-time download, with progress) or the computer's own (instant).

import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import {
  AudioLines,
  ExternalLink,
  Laptop,
  Mic,
  PartyPopper,
  Radio,
  Send,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AgentHandoff, RepoAgent, RuntimeKind, VoiceBackendStatus, VoiceTaskDispatch } from '../../../shared/hqTypes';
import type { HybridInferenceMode } from '../../../shared/firebaseSchema';
import { syncMarkdownDocToFirestore } from '../firebase/hybridAiService';
import { ExpressivePortrait } from '../hq/avatars/ExpressivePortrait';
import { talkLive } from '../hq/avatars/conversation';
import { useHqStore } from '../hq/hqStore';
import { Markdown } from '../ui/Markdown';
import { useAgentVoice } from '../voice/useAgentVoice';
import { VOICE_OPTIONS } from '../voice/voiceCatalog';
import type { VisemeFrame } from '../voice/speakers';

const RUNTIMES: Array<{ id: RuntimeKind; label: string }> = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'ollama', label: 'Ollama' },
];

const runtimeLabel = (id: RuntimeKind) => RUNTIMES.find((r) => r.id === id)?.label ?? id;

const STATE_WORDS: Record<RepoAgent['state'], string> = {
  working: 'Coding',
  thinking: 'Thinking',
  waiting_approval: 'Needs approval',
  meeting: 'In a huddle',
  break: 'On a break',
  idle: 'Free',
};

const CI_WORDS: Record<RepoAgent['repo']['ciStatus'], string> = {
  passing: 'checks passing',
  failing: 'checks failing',
  pending: 'checks running',
  unknown: 'no checks yet',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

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

/** A small level meter under the portrait, driven by readViseme() outside React renders. */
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
        const centerWeight = 1 - Math.abs(idx - 5.5) / 6.5;
        let h = 3;
        if (callState === 'speaking') {
          h = 4 + Math.min(18, (vis.level * 22 + vis.jawOpen * 8) * centerWeight * (0.65 + 0.35 * Math.sin(now * 2.2 + idx * 0.7)));
        } else if (callState === 'listening') {
          h = 4 + Math.abs(Math.sin(now * 1.4 + idx * 0.6)) * 8 * centerWeight;
        } else if (callState === 'thinking') {
          h = 3 + Math.abs(Math.sin(now * 2.6 + idx * 0.45)) * 5;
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
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            barsRef.current[i] = el;
          }}
        />
      ))}
    </div>
  );
}

/** Where the latest hand-off to a coding CLI stands; its result is also spoken in the conversation. */
function HandoffCard({ h }: { h: AgentHandoff }) {
  const who = runtimeLabel(h.runtime);
  const since = new Date(h.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const title =
    h.status === 'running'
      ? `${who} is working`
      : h.status === 'done'
        ? `${who} finished`
        : h.status === 'failed'
          ? `${who} stopped`
          : `Saved for ${who}`;
  return (
    <section className={`sh-handoff is-${h.status}`} aria-live="polite" aria-label="Hand-off">
      <span className="sh-handoff-mark" aria-hidden="true" />
      <div className="sh-handoff-body">
        <p className="sh-handoff-title">
          <strong>{title}</strong>
          {h.simulated && <span className="sh-handoff-demo">demo</span>}
        </p>
        <p className="sh-handoff-task">{h.title}</p>
        {h.status === 'running' ? (
          <p className="sh-handoff-step">
            {h.step} <span>since {since}</span>
            {h.queued > 0 && <span>, {plural(h.queued, 'follow-up')} waiting</span>}
          </p>
        ) : h.status === 'saved' ? (
          <p className="sh-handoff-step">It’s in the repo’s notes, so the next {who} session picks it up.</p>
        ) : h.prUrl ? (
          <a className="sh-handoff-link" href={h.prUrl} target="_blank" rel="noreferrer">
            Open the pull request
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        ) : null}
      </div>
    </section>
  );
}

type Voice = ReturnType<typeof useAgentVoice>;

/** The first thing a visitor sees: which voice to use. Natural shows its download; computer starts at once. */
function VoiceChooser({ voice, agentName }: { voice: Voice; agentName: string }) {
  const loading = voice.voiceMode === 'natural' && (voice.naturalState === 'downloading' || voice.naturalState === 'preparing');
  const failed = voice.voiceMode === 'natural' && voice.naturalState === 'failed';

  if (loading || failed) {
    const pct = Math.max(0, Math.min(100, Math.round(voice.naturalProgress)));
    return (
      <section className="sh-chooser" aria-live="polite">
        <h3>{failed ? 'The natural voice didn’t load' : `Getting ${agentName}’s voice ready`}</h3>
        {failed ? (
          <p className="sh-chooser-note">
            {voice.naturalError ?? 'The download stopped.'} Try again, or talk now with the computer voice.
          </p>
        ) : (
          <>
            <div
              className="sh-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={voice.naturalState === 'preparing' ? 100 : pct}
              aria-label="Natural voice download"
            >
              <span style={{ width: `${voice.naturalState === 'preparing' ? 100 : pct}%` }} />
            </div>
            <p className="sh-chooser-note">
              {voice.naturalState === 'preparing'
                ? 'Downloaded. Warming it up, this takes a few seconds.'
                : voice.naturalCached
                  ? `Loading from this browser… ${pct}%`
                  : `Downloading… ${pct}% of about 330 MB. It’s saved in this browser, so it only happens once.`}
            </p>
          </>
        )}
        <div className="sh-chooser-actions">
          {failed && (
            <button type="button" className="sh-btn" onClick={() => voice.chooseVoiceMode('natural')}>
              Try again
            </button>
          )}
          <button type="button" className="sh-btn is-quiet" onClick={() => voice.chooseVoiceMode('computer')}>
            Use the computer voice instead
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="sh-chooser">
      <h3>How should {agentName} sound?</h3>
      <div className="sh-chooser-options">
        <button
          type="button"
          className="sh-option"
          onClick={() => voice.chooseVoiceMode('natural')}
          disabled={!voice.naturalSupported}
        >
          <AudioLines size={20} aria-hidden="true" />
          <span>
            <strong>Natural voice</strong>
            <small>
              {!voice.naturalSupported
                ? 'Needs a browser with WebGPU, like Chrome or Edge on a computer.'
                : voice.usingPocket
                  ? 'Uses the voice server running on this machine. Ready now.'
                  : voice.naturalCached
                    ? 'Already saved in this browser. Ready in a few seconds.'
                    : 'Sounds human. Downloads once, about 330 MB.'}
            </small>
          </span>
        </button>
        <button type="button" className="sh-option" onClick={() => voice.chooseVoiceMode('computer')}>
          <Laptop size={20} aria-hidden="true" />
          <span>
            <strong>Computer voice</strong>
            <small>Starts right away. Sounds more robotic.</small>
          </span>
        </button>
      </div>
      <p className="sh-chooser-note">You can change this later under Settings.</p>
    </section>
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
      if (r.ok) setNotesBundle((await r.json()) as RepoNotesResponse);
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
      // Naming a CLI ("ask Codex to…") picks it for this hand-off and the ones after.
      const runtime = dispatch.runtime ?? selectedRuntime;
      if (dispatch.runtime) setSelectedRuntime(dispatch.runtime);
      await onDispatchTask(agentId, dispatch, runtime);
      void fetchNotes(agentId);
    },
    () => {
      if (agent) void fetchNotes(agent.id);
    },
  );

  // The person in the 3D tower talks, listens and thinks along with this call (hq/avatars/RiggedAvatar.tsx).
  useEffect(() => {
    talkLive.agentId = agent?.id ?? null;
    talkLive.callState = voice.callState;
    talkLive.readViseme = voice.readViseme;
  }, [agent?.id, voice.callState, voice.readViseme]);
  useEffect(
    () => () => {
      talkLive.agentId = null;
      talkLive.callState = 'idle';
      talkLive.readViseme = null;
    },
    [],
  );

  useEffect(() => {
    if (scrollRef.current && activeTab === 'chat') scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [voice.transcript, voice.heardInterim, activeTab]);

  if (!agent) return null;

  const submitDraft = () => {
    if (!draft.trim()) return;
    setActiveTab('chat');
    voice.sendText(draft);
    setDraft('');
  };

  const fileName = activeTab === 'issues' ? 'ISSUES_LOG.md' : 'CONVERSATION_NOTES.md';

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
          fileName,
          content: editBuffer,
          fixedCount: data.fixedCount,
          unfixedCount: data.unfixedCount,
          noteCount: data.noteCount,
          updatedBy: 'human',
        });
        setSavedNotice(`Saved ${fileName}`);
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

  const firstIssue = agent.repo.openIssues[0];
  const suggestions: Array<{ label: string; prompt: string }> = [
    {
      label: 'What can you do?',
      prompt: `What can you do for me on ${agent.repo.name}, and what work could you take on next?`,
    },
    { label: 'What’s done, what’s left?', prompt: 'Tell me what has been fixed and what is still open right now.' },
    firstIssue
      ? { label: `Fix #${firstIssue.number}`, prompt: `Fix issue #${firstIssue.number}: ${firstIssue.title} and open a PR` }
      : {
          label: 'Find a bug to fix',
          prompt: `Audit ${agent.repo.name} for bugs, fix the highest-impact issue, and open a PR`,
        },
  ];

  const replySource =
    voice.activeBrainSource === 'firebase_on_device' || voice.activeBrainSource === 'chrome_nano'
      ? 'Gemini Nano, on this device'
      : voice.activeBrainSource === 'firebase_in_cloud'
        ? 'Gemini, in the cloud'
        : voice.activeBrainSource === 'ollama_nano'
          ? `${voiceStatus.nanoServerModel ?? 'Ollama'}, on this machine`
          : 'the repo’s own notes';

  const status =
    voice.callState === 'speaking'
      ? 'Speaking'
      : voice.callState === 'listening'
        ? 'Listening'
        : voice.callState === 'thinking'
          ? 'Thinking'
          : voice.started
            ? 'Your turn'
            : 'Waiting for a voice';

  const voiceChoices = VOICE_OPTIONS.filter(
    (v) =>
      v.provider === 'system' ||
      (v.provider === 'pocket' ? voiceStatus.pocketTtsAvailable : voice.naturalSupported && !voiceStatus.pocketTtsAvailable),
  );
  const naturalNowReady =
    voice.voiceMode === 'computer' && voice.naturalState === 'ready' && !voiceStatus.pocketTtsAvailable;

  const openPrs = agent.repo.openPrs.length;
  const openIssues = agent.repo.openIssues.length;

  return (
    <aside className="sh-voice" aria-label={`Voice chat with ${agent.displayName}`}>
      <header className="sh-voice-head">
        <div>
          <h2>{agent.displayName}</h2>
          <p>
            {agent.roleTitle} on{' '}
            <a href={agent.repo.url} target="_blank" rel="noreferrer">
              {agent.repo.name}
              <ExternalLink size={11} aria-hidden="true" />
            </a>
          </p>
        </div>
        <button type="button" className="sh-icon" onClick={onClose} aria-label="Close voice chat">
          <X size={18} />
        </button>
      </header>

      <div className={`sh-stage is-${voice.callState}`} style={{ ['--agent-accent' as string]: agent.appearance.accentColor }}>
        <Canvas
          dpr={[1, 2]}
          camera={{ position: [0, 0.02, 2.75], fov: 25 }}
          gl={{ antialias: true, alpha: true }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.06;
          }}
        >
          <hemisphereLight args={['#f4f6f8', '#3a3f45', 0.95]} />
          <directionalLight position={[2.2, 2.4, 3.6]} intensity={1.75} color="#fff8ee" castShadow />
          <directionalLight position={[-2.6, 1.0, 2.2]} intensity={0.7} color="#cfe0f2" />
          <pointLight position={[0, 1.2, -1.9]} intensity={3.2} color={agent.appearance.accentColor} />
          <ExpressivePortrait appearance={agent.appearance} callState={voice.callState} readViseme={voice.readViseme} />
        </Canvas>
        <div className="sh-stage-foot">
          <span className="sh-status">
            <i className={`sh-dot is-call-${voice.callState}`} aria-hidden="true" />
            {status}
          </span>
          <LiveWaveform callState={voice.callState} readViseme={voice.readViseme} />
        </div>
      </div>

      <p className="sh-facts">
        <span className={`sh-dot is-${agent.state}`} aria-hidden="true" /> {STATE_WORDS[agent.state]} on{' '}
        <code>{agent.repo.activeBranch}</code>, {plural(openIssues, 'open issue')}, {plural(openPrs, 'open PR')},{' '}
        <span className={`sh-ci is-${agent.repo.ciStatus}`}>{CI_WORDS[agent.repo.ciStatus]}</span>
      </p>

      {agent.handoff && <HandoffCard h={agent.handoff} />}

      <nav className="sh-tabs" aria-label="Conversation and notes">
        <button type="button" aria-pressed={activeTab === 'chat'} onClick={() => setActiveTab('chat')}>
          Conversation
        </button>
        <button type="button" aria-pressed={activeTab === 'issues'} onClick={() => setActiveTab('issues')}>
          Issues log
        </button>
        <button type="button" aria-pressed={activeTab === 'notes'} onClick={() => setActiveTab('notes')}>
          Notes{notesBundle?.noteCount ? <span className="sh-count">{notesBundle.noteCount}</span> : null}
        </button>
      </nav>

      {activeTab !== 'chat' ? (
        <div className="sh-doc">
          <div className="sh-doc-bar">
            <code>{fileName}</code>
            <button type="button" className="sh-btn is-small" onClick={() => void handleSaveMarkdown()} disabled={savingMd}>
              {savingMd ? 'Saving…' : savedNotice ? 'Saved' : 'Save'}
            </button>
          </div>
          <textarea
            className="sh-doc-text"
            value={editBuffer}
            onChange={(e) => setEditBuffer(e.target.value)}
            spellCheck={false}
            aria-label={fileName}
          />
        </div>
      ) : !voice.started ? (
        <VoiceChooser voice={voice} agentName={agent.displayName} />
      ) : (
        <>
          <div ref={scrollRef} className="sh-thread" aria-live="polite">
            {voice.transcript.map((item) =>
              item.role === 'system' ? (
                <p key={item.id} className="sh-note-line">
                  {item.text}
                </p>
              ) : (
                <div key={item.id} className={`sh-msg is-${item.role}`}>
                  {item.role === 'agent' && <span className="sh-msg-who">{agent.displayName}</span>}
                  {item.role === 'agent' ? <Markdown text={item.text} /> : <p>{item.text}</p>}
                </div>
              ),
            )}
            {voice.heardInterim && (
              <div className="sh-msg is-user is-interim">
                <p>{voice.heardInterim}</p>
              </div>
            )}
            {voice.micNotice && <p className="sh-note-line is-warn">{voice.micNotice}</p>}
          </div>
          {naturalNowReady && (
            <p className="sh-inline-offer">
              The natural voice finished downloading.
              <button type="button" className="sh-link" onClick={() => voice.chooseVoiceMode('natural')}>
                Switch to it
              </button>
            </p>
          )}
          <div className="sh-suggest">
            {suggestions.map((s) => (
              <button key={s.label} type="button" className="sh-btn is-small" onClick={() => voice.sendText(s.prompt)}>
                {s.label}
              </button>
            ))}
            <button type="button" className="sh-btn is-small" onClick={() => void handleHandoffNotes()}>
              Hand off to {runtimeLabel(selectedRuntime)}
            </button>
            <button
              type="button"
              className="sh-icon is-small"
              onClick={() => void onCelebrate(agent.id)}
              aria-label={`Celebrate with ${agent.displayName}`}
              title="Celebrate"
            >
              <PartyPopper size={15} />
            </button>
          </div>
        </>
      )}

      <div className="sh-controls">
        <button
          type="button"
          className={`sh-talk ${voice.pttActive ? 'is-active' : ''}`}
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
          disabled={!voice.speechSupported || !voice.started}
          title={voice.speechSupported ? 'Hold while you speak' : 'This browser can’t hear you. Type instead.'}
        >
          <Mic size={17} /> {voice.pttActive ? 'Release to send' : 'Hold to talk'}
        </button>
        <button
          type="button"
          className="sh-icon"
          aria-pressed={voice.handsFree}
          onClick={voice.toggleHandsFree}
          disabled={!voice.speechSupported || !voice.started}
          aria-label="Hands-free: keep listening"
          title={voice.handsFree ? 'Hands-free is on' : 'Hands-free: keep listening'}
        >
          <Radio size={17} />
        </button>
        <button
          type="button"
          className="sh-icon"
          onClick={voice.interrupt}
          disabled={voice.callState !== 'speaking' && voice.callState !== 'thinking'}
          aria-label="Stop talking"
          title="Stop talking"
        >
          <Square size={15} />
        </button>
        <button
          type="button"
          className="sh-icon"
          aria-pressed={!voice.speakReplies}
          onClick={voice.toggleSpeakReplies}
          aria-label={voice.speakReplies ? 'Mute replies' : 'Unmute replies'}
          title={voice.speakReplies ? 'Mute replies' : 'Unmute replies'}
        >
          {voice.speakReplies ? <Volume2 size={17} /> : <VolumeX size={17} />}
        </button>
      </div>

      <form
        className="sh-compose"
        onSubmit={(e) => {
          e.preventDefault();
          submitDraft();
        }}
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!voice.started}
          aria-label={`Message ${agent.displayName}`}
          placeholder={voice.started ? `Message ${agent.displayName}` : 'Pick a voice to start'}
        />
        <button type="submit" className="sh-send" disabled={!draft.trim()} aria-label="Send">
          <Send size={16} />
        </button>
      </form>

      <details className="sh-settings">
        <summary>Settings</summary>
        <label>
          <span>Voice</span>
          <select
            value={voice.voiceId}
            onChange={(e) => {
              const next = e.target.value;
              if (next === 'system') voice.chooseVoiceMode('computer');
              else if (voice.voiceMode !== 'natural') voice.chooseVoiceMode('natural');
              voice.switchVoice(next);
            }}
            disabled={!voice.started}
          >
            {voiceChoices.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.provider === 'system' ? 'Computer voice' : opt.name.replace(/ \((Kokoro|Pocket)\)$/, '')}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Replies come from</span>
          <select value={hybridMode} onChange={(e) => setHybridMode(e.target.value as HybridInferenceMode)}>
            <option value="prefer_on_device">This device when it can, else the cloud</option>
            <option value="only_on_device">Only this device</option>
            <option value="prefer_in_cloud">The cloud first</option>
          </select>
        </label>
        <label>
          <span>Hand work to</span>
          <select value={selectedRuntime} onChange={(e) => setSelectedRuntime(e.target.value as RuntimeKind)}>
            {RUNTIMES.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.label}
              </option>
            ))}
          </select>
        </label>
        <p className="sh-settings-note">Last reply came from {replySource}.</p>
      </details>
    </aside>
  );
}
