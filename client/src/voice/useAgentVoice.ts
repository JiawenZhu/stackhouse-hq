// React hook binding a clicked RepoAgent to CareerVivid's ported open-source voice
// + Nano LLM pipeline, driving real-time audio amplitude/visemes and Voice-to-Code dispatch.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RepoAgent, VoiceTaskDispatch } from '../../../shared/hqTypes';
import { RepoVoiceLoop, speechRecognitionSupported } from './cascadeVoiceLoop';
import { createRepoAgentBrain, type NanoReplySource } from './nanoBrain';
import { checkNanoSupport, type NanoStatus } from './nanoSupport';
import { createSpeaker, kokoro, unlockAudio, ZERO_VISEME, type VisemeFrame } from './speakers';

export interface VoiceTranscriptItem {
  id: string;
  role: 'user' | 'agent' | 'system';
  text: string;
  isFinal: boolean;
  source?: NanoReplySource | null;
  at: number;
}

export type VoiceCallState = 'idle' | 'listening' | 'thinking' | 'speaking';

let msgSeq = 1;
const nextId = () => `vm-${msgSeq++}`;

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
  const [voiceId, setVoiceId] = useState<string>(agent?.appearance.voiceId ?? 'kokoro:am_puck');
  const [nanoStatus, setNanoStatus] = useState<NanoStatus | 'checking'>('checking');
  const [activeBrainSource, setActiveBrainSource] = useState<NanoReplySource>('firebase_on_device');
  const [kokoroProgress, setKokoroProgress] = useState<number | null>(kokoro.device ? 100 : null);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [lastDispatch, setLastDispatch] = useState<VoiceTaskDispatch | null>(null);

  const loopRef = useRef<RepoVoiceLoop | null>(null);
  const visemeRef = useRef<VisemeFrame>(ZERO_VISEME);
  const agentIdRef = useRef<string | null>(null);
  const dispatchRef = useRef(onDispatchTask);
  dispatchRef.current = onDispatchTask;
  const notesUpdatedRef = useRef(onNotesUpdated);
  notesUpdatedRef.current = onNotesUpdated;

  // Zero-download instant startup: check Nano support & ONLY warm Kokoro if ALREADY cached on disk (0 MB download!).
  useEffect(() => {
    let alive = true;
    void checkNanoSupport().then((res) => {
      if (alive) setNanoStatus(res.status);
    });
    if (!kokoro.device && !pocketAvailable) {
      void kokoro.warmIfCached().then((warmed) => {
        if (alive && warmed) setKokoroProgress(100);
      });
    }
    return () => {
      alive = false;
    };
  }, [pocketAvailable]);

  // Initialize / tear down a dedicated RepoVoiceLoop whenever the focused RepoAgent changes.
  useEffect(() => {
    loopRef.current?.stop();
    loopRef.current = null;
    visemeRef.current = ZERO_VISEME;

    if (!agent) {
      agentIdRef.current = null;
      setCallState('idle');
      setTranscript([]);
      setHeardInterim('');
      setLastDispatch(null);
      return;
    }

    agentIdRef.current = agent.id;
    const preferredVoice =
      pocketAvailable && agent.appearance.voiceId.startsWith('kokoro:')
        ? agent.appearance.gender === 'feminine'
          ? 'pocket:cosette'
          : 'pocket:marius'
        : agent.appearance.voiceId;
    setVoiceId(preferredVoice);
    setTranscript([]);
    setHeardInterim('');
    setMicNotice(null);
    setLastDispatch(null);
    setHandsFree(false);
    setPttActive(false);

    const brain = createRepoAgentBrain(agent);
    void brain.warm().then((src) => {
      if (agentIdRef.current === agent.id) setActiveBrainSource(src);
    });

    const speaker = createSpeaker(preferredVoice);
    const issueCount = agent.repo.openIssues.length;
    const topIssue = agent.repo.openIssues[0];
    // Punchy ~18-word executive brief so Cloud Chirp3-HD / Nano synthesizes and speaks in <180ms!
    const opening = topIssue
      ? `Hey, I'm ${agent.displayName} on ${agent.repo.name}. ${agent.repo.recentCommits.length} fixes shipped, ${issueCount} open starting with number ${topIssue.number}. What should I note down?`
      : `Hey, I'm ${agent.displayName} on ${agent.repo.name}. Branch ${agent.repo.activeBranch} is green with zero open issues. What should we build next?`;

    const loop = new RepoVoiceLoop(
      brain,
      speaker,
      {
        onUserSpeech(text, isFinal) {
          if (agentIdRef.current !== agent.id) return;
          if (!isFinal) {
            setHeardInterim(text);
            return;
          }
          setHeardInterim('');
          setTranscript((prev) => [...prev, { id: nextId(), role: 'user', text, isFinal: true, at: Date.now() }]);
        },
        onAiText(text, isFinal, source) {
          if (agentIdRef.current !== agent.id) return;
          if (source) setActiveBrainSource(source);
          setTranscript((prev) => {
            // Update the most recent open agent turn in place even if a system note/dispatch badge was inserted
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
          if (agentIdRef.current === agent.id) setCallState(st);
        },
        onTurnRecorded(turn) {
          if (agentIdRef.current !== agent.id) return;
          if (turn.noteSummary) {
            setTranscript((prev) => [
              ...prev,
              {
                id: nextId(),
                role: 'system',
                text: `📝 Saved note to CONVERSATION_NOTES.md: ${turn.noteSummary}`,
                isFinal: true,
                at: Date.now(),
              },
            ]);
          }
          void fetch(`/api/hq/agents/${encodeURIComponent(agent.id)}/notes/turn`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(turn),
          })
            .then(() => notesUpdatedRef.current?.())
            .catch(() => undefined);
        },
        onTaskDispatch(dispatch) {
          if (agentIdRef.current !== agent.id) return;
          setLastDispatch(dispatch);
          setTranscript((prev) => [
            ...prev,
            {
              id: nextId(),
              role: 'system',
              text: `🚀 Handed off ISSUES_LOG.md + CONVERSATION_NOTES.md → ${agent.runtime}: ${dispatch.taskTitle}`,
              isFinal: true,
              at: Date.now(),
            },
          ]);
          void dispatchRef.current(agent.id, dispatch);
        },
        onError(message) {
          if (agentIdRef.current === agent.id) setMicNotice(message);
        },
        onMicUnavailable(reason) {
          if (agentIdRef.current === agent.id) {
            setMicNotice(reason);
            setHandsFree(false);
            setPttActive(false);
          }
        },
      },
      opening,
    );

    loopRef.current = loop;
    loop.setSpeakOutput(speakReplies);
    void loop.start({ speakOpening: true, handsFree: false });

    return () => {
      loop.stop();
      if (loopRef.current === loop) loopRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.id]);

  // Sample real-time audio viseme on demand from 3D portrait animation loop (zero React re-renders).
  const readViseme = useCallback((): VisemeFrame => {
    const v = loopRef.current?.outputViseme() ?? ZERO_VISEME;
    visemeRef.current = v;
    return v;
  }, []);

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

  const switchVoice = useCallback((nextVoiceId: string) => {
    unlockAudio();
    setVoiceId(nextVoiceId);
    loopRef.current?.setSpeaker(createSpeaker(nextVoiceId));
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
    kokoroProgress,
    micNotice,
    lastDispatch,
    speechSupported: speechRecognitionSupported(),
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
