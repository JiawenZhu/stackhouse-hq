// React hook binding a clicked RepoAgent to the open-source voice + Nano LLM pipeline, driving real-time audio
// amplitude/visemes and Voice-to-Code dispatch.
//
// Nothing speaks until the visitor picks a voice: the natural one (Kokoro-82M, a one-time download with visible
// progress) or the computer's own voice (instant). The choice is remembered per browser.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RepoAgent, VoiceTaskDispatch } from '../../../shared/hqTypes';
import { RepoVoiceLoop, speechRecognitionSupported } from './cascadeVoiceLoop';
import { createRepoAgentBrain, type NanoReplySource } from './nanoBrain';
import { checkNanoSupport, type NanoStatus } from './nanoSupport';
import {
  createSpeaker,
  hasWebGpu,
  kokoro,
  SystemSpeaker,
  unlockAudio,
  ZERO_VISEME,
  type Speaker,
  type VisemeFrame,
} from './speakers';
import { findVoice } from './voiceCatalog';

export interface VoiceTranscriptItem {
  id: string;
  role: 'user' | 'agent' | 'system';
  text: string;
  isFinal: boolean;
  source?: NanoReplySource | null;
  at: number;
}

export type VoiceCallState = 'idle' | 'listening' | 'thinking' | 'speaking';

/** `natural`: Kokoro (or the local Pocket server when it runs). `computer`: the browser's speechSynthesis. */
export type VoiceMode = 'natural' | 'computer';

/** Where the natural voice is: not asked for yet, downloading, warming up after the download, usable, or broken. */
export type NaturalVoiceState = 'idle' | 'downloading' | 'preparing' | 'ready' | 'failed';

const MODE_KEY = 'stackhouse.voiceMode';

const RUNTIME_LABEL: Record<RepoAgent['runtime'], string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
  ollama: 'Ollama',
};

function readSavedMode(): VoiceMode | null {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === 'natural' || v === 'computer' ? v : null;
  } catch {
    return null;
  }
}

function saveMode(mode: VoiceMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // private window: the choice lasts for this page only
  }
}

let msgSeq = 1;
const nextId = () => `vm-${msgSeq++}`;

const genderOf = (agent: RepoAgent) => (agent.appearance.gender === 'feminine' ? 'Female' : 'Male');

function naturalVoiceIdFor(agent: RepoAgent, pocketAvailable: boolean): string {
  const own = agent.appearance.voiceId;
  if (pocketAvailable) {
    if (own.startsWith('pocket:')) return own;
    return agent.appearance.gender === 'feminine' ? 'pocket:cosette' : 'pocket:marius';
  }
  if (own.startsWith('kokoro:')) return own;
  return agent.appearance.gender === 'feminine' ? 'kokoro:af_heart' : 'kokoro:am_puck';
}

function speakerFor(voiceId: string, agent: RepoAgent): Speaker {
  return findVoice(voiceId).provider === 'system' ? new SystemSpeaker(genderOf(agent)) : createSpeaker(voiceId);
}

export function useAgentVoice(
  agent: RepoAgent | null,
  pocketAvailable: boolean,
  onDispatchTask: (agentId: string, dispatch: VoiceTaskDispatch) => Promise<void>,
  onNotesUpdated?: () => void,
) {
  const [callState, setCallState] = useState<VoiceCallState>('idle');
  const [transcript, setTranscript] = useState<VoiceTranscriptItem[]>([]);
  const [heardInterim, setHeardInterim] = useState('');
  const [handsFree, setHandsFree] = useState(false);
  const [pttActive, setPttActive] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [voiceId, setVoiceId] = useState<string>('system');
  const [nanoStatus, setNanoStatus] = useState<NanoStatus | 'checking'>('checking');
  const [activeBrainSource, setActiveBrainSource] = useState<NanoReplySource>('local_grounded');
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [lastDispatch, setLastDispatch] = useState<VoiceTaskDispatch | null>(null);

  const naturalSupported = pocketAvailable || hasWebGpu();
  const [voiceMode, setVoiceMode] = useState<VoiceMode | null>(() => {
    const saved = readSavedMode();
    return saved === 'natural' && !naturalSupported ? 'computer' : saved;
  });
  const [naturalState, setNaturalState] = useState<NaturalVoiceState>(kokoro.device ? 'ready' : 'idle');
  const [naturalProgress, setNaturalProgress] = useState(kokoro.device ? 100 : 0);
  const [naturalError, setNaturalError] = useState<string | null>(null);
  const [naturalCached, setNaturalCached] = useState(false);

  const loopRef = useRef<RepoVoiceLoop | null>(null);
  const agentIdRef = useRef<string | null>(null);
  const dispatchRef = useRef(onDispatchTask);
  dispatchRef.current = onDispatchTask;
  const notesUpdatedRef = useRef(onNotesUpdated);
  notesUpdatedRef.current = onNotesUpdated;
  const agentRef = useRef(agent);
  agentRef.current = agent;

  const naturalReady = pocketAvailable || naturalState === 'ready';

  useEffect(() => {
    let alive = true;
    void checkNanoSupport().then((res) => {
      if (alive) setNanoStatus(res.status);
    });
    void kokoro.cached().then((hit) => {
      if (alive) setNaturalCached(hit);
    });
    return () => {
      alive = false;
    };
  }, []);

  /** Downloads (or loads from the browser's cache) the natural voice, reporting progress. */
  const loadNatural = useCallback(() => {
    if (pocketAvailable || kokoro.device) {
      setNaturalState('ready');
      return;
    }
    setNaturalError(null);
    setNaturalState('downloading');
    const onProgress = (pct: number) => {
      setNaturalProgress(pct);
      if (pct >= 100) setNaturalState((s) => (s === 'downloading' ? 'preparing' : s));
    };
    void kokoro.load(onProgress).then(
      () => {
        kokoro.unsubscribe(onProgress);
        setNaturalProgress(100);
        setNaturalState('ready');
        setNaturalCached(true);
      },
      (err: unknown) => {
        kokoro.unsubscribe(onProgress);
        setNaturalState('failed');
        setNaturalError(err instanceof Error ? err.message : String(err));
      },
    );
  }, [pocketAvailable]);

  // A remembered "natural" choice starts loading as soon as a chat opens.
  const open = agent !== null;
  useEffect(() => {
    if (open && voiceMode === 'natural' && naturalState === 'idle') loadNatural();
  }, [open, voiceMode, naturalState, loadNatural]);

  // Start the conversation once a voice is chosen and usable; tear it down when the agent changes or the panel closes.
  // Once a chat has begun it stays up through voice changes: picking the natural voice mid-chat keeps the computer
  // voice talking until it has loaded, then swaps it in (below), instead of restarting the conversation.
  const canStart = voiceMode === 'computer' || (voiceMode === 'natural' && naturalReady);
  const [liveAgentId, setLiveAgentId] = useState<string | null>(null);
  useEffect(() => {
    if (!open) setLiveAgentId(null);
  }, [open]);
  const startToken = agent && (canStart || liveAgentId === agent.id) ? agent.id : null;
  useEffect(() => {
    const current = agentRef.current;
    if (!startToken || !current) {
      setCallState('idle');
      return;
    }
    agentIdRef.current = current.id;
    setTranscript([]);
    setHeardInterim('');
    setMicNotice(null);
    setLastDispatch(null);
    setHandsFree(false);
    setPttActive(false);

    const firstVoice = voiceMode === 'natural' ? naturalVoiceIdFor(current, pocketAvailable) : 'system';
    setVoiceId(firstVoice);

    const brain = createRepoAgentBrain(current, () => agentRef.current ?? current);
    void brain.warm().then((src) => {
      if (agentIdRef.current === current.id) setActiveBrainSource(src);
    });

    const fixedHeadline = current.repo.recentCommits[0]?.message;
    const firstIssue = current.repo.openIssues[0];
    // Who they are and what they can do for you first, then the work: what changed, what's open, what they'd take next.
    const opening = [
      `Hi, I'm ${current.displayName}, ${current.roleTitle ? `${current.roleTitle} on` : 'I look after'} ${current.repo.name}.`,
      `I can walk you through the code, tell you what's shipped and what's still open, take notes on what you want, and hand the work to ${RUNTIME_LABEL[current.runtime]} to build.`,
      fixedHeadline ? `The latest change was: ${fixedHeadline}.` : '',
      firstIssue
        ? `${current.repo.openIssues.length} issue${current.repo.openIssues.length === 1 ? ' is' : 's are'} still open. I could take number ${firstIssue.number} next: ${firstIssue.title}.`
        : 'Every tracked issue is fixed right now, so I could hunt for the next improvement.',
      `What would you like to work on?`,
    ]
      .filter(Boolean)
      .join(' ');

    const mine = () => agentIdRef.current === current.id;
    const loop = new RepoVoiceLoop(
      brain,
      speakerFor(firstVoice, current),
      {
        onUserSpeech(text, isFinal) {
          if (!mine()) return;
          if (!isFinal) {
            setHeardInterim(text);
            return;
          }
          setHeardInterim('');
          setTranscript((prev) => [...prev, { id: nextId(), role: 'user', text, isFinal: true, at: Date.now() }]);
        },
        onAiText(text, isFinal, source) {
          if (!mine()) return;
          if (source) setActiveBrainSource(source);
          setTranscript((prev) => {
            // Update the open agent turn in place even if a note/dispatch line was inserted after it.
            for (let i = prev.length - 1; i >= 0; i--) {
              if (prev[i].role === 'agent' && !prev[i].isFinal) {
                const copy = prev.slice();
                copy[i] = { ...copy[i], text, isFinal, source };
                return copy;
              }
              if (prev[i].role === 'user') break;
            }
            return [...prev, { id: nextId(), role: 'agent', text, isFinal, source, at: Date.now() }];
          });
        },
        onState(st) {
          if (mine()) setCallState(st);
        },
        onTurnRecorded(turn) {
          if (!mine()) return;
          if (turn.noteSummary) {
            setTranscript((prev) => [
              ...prev,
              { id: nextId(), role: 'system', text: `Noted: ${turn.noteSummary}`, isFinal: true, at: Date.now() },
            ]);
          }
          void fetch(`/api/hq/agents/${encodeURIComponent(current.id)}/notes/turn`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(turn),
          })
            .then(() => notesUpdatedRef.current?.())
            .catch(() => undefined);
        },
        onTaskDispatch(dispatch) {
          if (!mine()) return;
          setLastDispatch(dispatch);
          setTranscript((prev) => [
            ...prev,
            {
              id: nextId(),
              role: 'system',
              text: `Handed off: ${dispatch.taskTitle}`,
              isFinal: true,
              at: Date.now(),
            },
          ]);
          void dispatchRef.current(current.id, dispatch);
        },
        onError(message) {
          if (mine()) setMicNotice(message);
        },
        onMicUnavailable(reason) {
          if (!mine()) return;
          setMicNotice(reason);
          setHandsFree(false);
          setPttActive(false);
        },
      },
      opening,
    );

    loopRef.current = loop;
    setLiveAgentId(current.id);
    loop.setSpeakOutput(speakReplies);
    void loop.start({ speakOpening: true, handsFree: false });

    return () => {
      loop.stop();
      if (loopRef.current === loop) loopRef.current = null;
    };
    // Only a new agent (or the first usable voice) restarts the conversation; later voice changes swap the speaker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startToken]);

  // Speak each hand-off result once, when it arrives during this chat (not ones that ended before it opened).
  const handoff = agent?.handoff ?? null;
  const announcedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!startToken) return;
    const h = agentRef.current?.handoff;
    announcedRef.current = h && h.status !== 'running' ? `${agentRef.current?.id}:${h.seq}` : null;
  }, [startToken]);
  useEffect(() => {
    if (!handoff || !agent || !loopRef.current || handoff.status === 'running') return;
    const key = `${agent.id}:${handoff.seq}`;
    if (announcedRef.current === key) return;
    announcedRef.current = key;
    const who = RUNTIME_LABEL[handoff.runtime];
    const head =
      handoff.status === 'done' ? `${who} finished.` : handoff.status === 'failed' ? `${who} stopped before finishing.` : '';
    const pr = handoff.prUrl ? `\n\n[Open the pull request](${handoff.prUrl})` : '';
    loopRef.current.announce(`${head} ${handoff.summary ?? ''}`.trim() + pr);
    notesUpdatedRef.current?.();
  }, [handoff, agent]);

  const readViseme = useCallback((): VisemeFrame => loopRef.current?.outputViseme() ?? ZERO_VISEME, []);

  const switchVoice = useCallback((nextVoiceId: string) => {
    unlockAudio();
    setVoiceId(nextVoiceId);
    const current = agentRef.current;
    if (current) loopRef.current?.setSpeaker(speakerFor(nextVoiceId, current));
  }, []);

  // The natural voice finished loading during a chat that asked for it: swap it in for the computer voice.
  useEffect(() => {
    const current = agentRef.current;
    if (naturalState !== 'ready' || voiceMode !== 'natural' || !current || !loopRef.current || voiceId !== 'system') return;
    switchVoice(naturalVoiceIdFor(current, pocketAvailable));
  }, [naturalState, voiceMode, voiceId, pocketAvailable, switchVoice]);

  /** The visitor's pick in the voice chooser (or the switch offered once the natural voice finishes loading). */
  const chooseVoiceMode = useCallback(
    (mode: VoiceMode) => {
      unlockAudio();
      saveMode(mode);
      setVoiceMode(mode);
      const current = agentRef.current;
      if (mode === 'natural') {
        if (naturalState === 'idle' || naturalState === 'failed') loadNatural();
        if (current && loopRef.current && (pocketAvailable || kokoro.device)) {
          switchVoice(naturalVoiceIdFor(current, pocketAvailable));
        }
      } else if (current && loopRef.current) {
        switchVoice('system');
      }
    },
    [loadNatural, naturalState, pocketAvailable, switchVoice],
  );

  const sendText = useCallback((text: string) => {
    unlockAudio();
    loopRef.current?.submitText(text);
  }, []);

  const toggleHandsFree = useCallback(() => {
    unlockAudio();
    setHandsFree((prev) => {
      const next = !prev;
      loopRef.current?.setHandsFree(next);
      return next;
    });
  }, []);

  const startPushToTalk = useCallback(() => {
    unlockAudio();
    setPttActive(true);
    loopRef.current?.startPushToTalk();
  }, []);

  const stopPushToTalk = useCallback(() => {
    setPttActive(false);
    loopRef.current?.stopPushToTalk();
  }, []);

  const interrupt = useCallback(() => {
    loopRef.current?.interrupt();
  }, []);

  const toggleSpeakReplies = useCallback(() => {
    unlockAudio();
    setSpeakReplies((prev) => {
      const next = !prev;
      loopRef.current?.setSpeakOutput(next);
      return next;
    });
  }, []);

  return {
    callState,
    transcript,
    heardInterim,
    handsFree,
    pttActive,
    speakReplies,
    voiceId,
    nanoStatus,
    activeBrainSource,
    micNotice,
    lastDispatch,
    speechSupported: speechRecognitionSupported(),
    /** True once a voice is chosen and the conversation has begun. */
    started: startToken !== null,
    voiceMode,
    naturalSupported,
    naturalState,
    naturalProgress,
    naturalError,
    naturalCached,
    usingPocket: pocketAvailable,
    chooseVoiceMode,
    readViseme,
    sendText,
    toggleHandsFree,
    startPushToTalk,
    stopPushToTalk,
    interrupt,
    toggleSpeakReplies,
    switchVoice,
  };
}
