/**
 * Decoupled real-time voice conversation cascade ported from CareerVivid's `cascadeVoiceLoop.ts`.
 *
 *   microphone -> Web Speech API (local on-device pack when available)
 *              -> Semantic VAD (`endOfTurnDelay`) + Echo/Barge-in cancellation
 *              -> Nano LLM (`AgentBrain`) -> Sentence-chunked Open-Source TTS (`Speaker`)
 *
 * Supports both hands-free full-duplex conversation with barge-in AND push-to-talk mode,
 * plus Voice-to-Code dispatch callbacks when the Nano brain extracts a coding intent.
 */

import type { NanoChatTurn, VoiceTaskDispatch } from '../../../shared/hqTypes';
import type { AgentBrain, NanoReplySource } from './nanoBrain';
import type { Speaker, VisemeFrame } from './speakers';

const END_OF_TURN = {
  complete: 1100,
  short: 650,
  revising: 1500,
  trailing: 2800,
};

const TRAILING_WORDS = new Set([
  'and', 'but', 'or', 'so', 'because', 'cause', 'since', 'then', 'if', 'when', 'while', 'although', 'though', 'that', 'which', 'who', 'where',
  'um', 'uh', 'umm', 'uhh', 'er', 'hmm', 'like', 'basically', 'actually', 'also', 'plus',
  'the', 'a', 'an', 'my', 'our', 'their', 'his', 'her', 'its', 'your', 'this', 'these', 'those',
  'to', 'of', 'for', 'with', 'in', 'on', 'at', 'from', 'by', 'about', 'into', 'as', 'than',
  'i', "i'm", 'we', 'they', 'he', 'she', 'it', 'was', 'is', 'were', 'are', 'be', 'been', 'have', 'had', 'would', 'could', 'should', 'will', 'can', 'did', 'do',
]);

const SHORT_REPLIES =
  /^(yes|yeah|yep|no|nope|sure|okay|ok|right|correct|exactly|definitely|absolutely|of course|got it|sounds good|go ahead|do it|ship it|thank you|thanks)[.!]?$/i;

/** Semantic VAD delay: waits longer when the speaker trails off mid-thought. Pure, for tests. */
export function endOfTurnDelay(heard: string, lastPhraseFinal: boolean): number {
  const text = heard.trim().toLowerCase();
  const last = text.replace(/[^a-z' ]+/g, ' ').trim().split(/\s+/).pop() ?? '';
  if (TRAILING_WORDS.has(last)) return END_OF_TURN.trailing;
  if (SHORT_REPLIES.test(text)) return END_OF_TURN.short;
  if (!lastPhraseFinal) return END_OF_TURN.revising;
  return END_OF_TURN.complete;
}

const SPEAKER_LABEL = /(^|[\n.!?]\s*)\**(?:Agent|Assistant|AI|Model|Engineer)\**\s*:\s*\**\s*/gi;
const DISPATCH_TAG = /\[DISPATCH_TASK:[^\]]*\]/gi;
const NOTE_TAG = /\[NOTE:[^\]]*\]/gi;

export const stripSpeakerLabels = (text: string) =>
  text.replace(DISPATCH_TAG, '').replace(NOTE_TAG, '').replace(SPEAKER_LABEL, '$1');

const normalizeApostrophes = (text: string) => text.replace(/[\u2018\u2019]/g, "'");
const wordsOf = (text: string) =>
  normalizeApostrophes(text).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);

function replyStems(reply: string): Set<string> {
  const splitCamel = normalizeApostrophes(reply).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  const all = [...wordsOf(reply), ...wordsOf(splitCamel)];
  return new Set(all.filter((w) => w.length >= 3).map((w) => w.slice(0, 3)));
}

const BARGE_IN_WORDS = 3;
const BARGE_IN_UPDATES = 2;
const POST_SPEECH_ECHO_MS = 2200;

interface EchoAnalysis {
  novel: string[];
  matched: number;
  total: number;
  maxNovelRun: number;
  novelRunStartWordIdx: number;
}

function analyzeEcho(heard: string, reply: string): EchoAnalysis {
  const stems = replyStems(reply);
  const rawWords = normalizeApostrophes(heard).trim().split(/\s+/).filter(Boolean);
  const novelSet = new Set<string>();
  const novel: string[] = [];
  let matched = 0;
  let total = 0;
  let currentRun = 0;
  let currentRunStart = -1;
  let maxNovelRun = 0;
  let novelRunStartWordIdx = -1;

  for (let i = 0; i < rawWords.length; i += 1) {
    const clean = rawWords[i].toLowerCase().replace(/[^a-z0-9']/g, '');
    if (clean.length < 3) continue;
    total += 1;
    if (stems.has(clean.slice(0, 3))) {
      matched += 1;
      currentRun = 0;
      currentRunStart = -1;
    } else {
      if (!novelSet.has(clean)) {
        novelSet.add(clean);
        novel.push(clean);
      }
      if (currentRun === 0) currentRunStart = i;
      currentRun += 1;
      if (currentRun > maxNovelRun) {
        maxNovelRun = currentRun;
        if (novelRunStartWordIdx === -1 && currentRun >= BARGE_IN_WORDS) novelRunStartWordIdx = currentRunStart;
      }
    }
  }
  return { novel, matched, total, maxNovelRun, novelRunStartWordIdx };
}

export function novelWords(heard: string, reply: string): string[] {
  return analyzeEcho(heard, reply).novel;
}

const isEchoAnalysis = (a: EchoAnalysis) =>
  a.novel.length < BARGE_IN_WORDS ||
  (a.total > 0 && a.matched >= 2 && a.matched / a.total >= 0.45 && a.maxNovelRun < BARGE_IN_WORDS);

export const isEcho = (heard: string, reply: string) => isEchoAnalysis(analyzeEcho(heard, reply));

export function isPostSpeechEcho(heard: string, lastSpoken: string): boolean {
  if (!lastSpoken.trim()) return false;
  const a = analyzeEcho(heard, lastSpoken);
  return a.total >= 2 && a.matched >= 2 && a.matched / a.total >= 0.5 && a.maxNovelRun < BARGE_IN_WORDS;
}

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type RecognitionClass = (new () => Recognition) & {
  available?(o: unknown): Promise<string>;
  install?(o: unknown): Promise<boolean>;
};

const recognitionClass = (): RecognitionClass | null =>
  ((globalThis as Record<string, unknown>).SpeechRecognition ??
    (globalThis as Record<string, unknown>).webkitSpeechRecognition ??
    null) as RecognitionClass | null;

export const speechRecognitionSupported = () => recognitionClass() !== null;

export interface RepoVoiceCallbacks {
  onUserSpeech(text: string, isFinal: boolean): void;
  onAiText(text: string, isFinal: boolean, source: NanoReplySource | null): void;
  onState(state: 'idle' | 'listening' | 'thinking' | 'speaking'): void;
  onTaskDispatch(dispatch: VoiceTaskDispatch): void;
  onTurnRecorded?(turn: { humanText: string; nanoText: string; noteSummary?: string; actionItem?: string }): void;
  onError(message: string): void;
  onMicUnavailable?(reason: string): void;
}

export class RepoVoiceLoop {
  private recognition: Recognition | null = null;
  private stopped = false;
  private listening = false;
  private heard = '';
  private silenceTimer: number | null = null;
  private history: NanoChatTurn[] = [];
  private localRecognition = false;
  private speaking = false;
  private saying = '';
  private replyText = '';
  private interrupted = false;
  private turnAbort: AbortController | null = null;
  private bargeStreak = 0;
  private wordOffset = 0;
  private lastSpokenText = '';
  private lastSpokenAt = 0;
  private speakOutput = true;
  private handsFree = false;
  private pttHeld = false;
  private responding = false;
  private activeResponseId = 0;

  constructor(
    private brain: AgentBrain,
    private speaker: Speaker,
    private cb: RepoVoiceCallbacks,
    private openingLine: string,
  ) {}

  outputLevel(): number {
    return this.speaker.level();
  }

  outputViseme(): VisemeFrame {
    return this.speaker.viseme();
  }

  setSpeaker(speaker: Speaker) {
    if (this.stopped) {
      speaker.stop();
      return;
    }
    this.speaker.stop();
    this.speaker = speaker;
  }

  setSpeakOutput(enabled: boolean) {
    this.speakOutput = enabled;
    if (!enabled) {
      this.speaker.cancel();
      if (this.speaking) {
        this.speaking = false;
        this.lastSpokenText = '';
        if (!this.stopped) this.cb.onState(this.handsFree ? 'listening' : 'idle');
      }
    }
  }

  setHandsFree(enabled: boolean) {
    this.handsFree = enabled;
    if (this.stopped) return;
    if (enabled) {
      this.startListening();
    } else if (!this.pttHeld) {
      this.stopListening();
      if (!this.speaking && !this.responding) this.cb.onState('idle');
    }
  }

  startPushToTalk() {
    if (this.stopped) return;
    if (this.speaking || this.responding) this.interrupt();
    this.pttHeld = true;
    this.startListening();
  }

  stopPushToTalk() {
    if (!this.pttHeld) return;
    this.pttHeld = false;
    this.clearSilence();
    const captured = this.heard.trim();
    this.heard = '';
    this.stopListening();
    if (captured) {
      this.cb.onUserSpeech(captured, true);
      void this.respond(captured);
    } else if (!this.handsFree) {
      this.cb.onState('idle');
    }
  }

  interrupt() {
    if (this.stopped) return;
    this.speaking = false;
    this.interrupted = true;
    this.lastSpokenText = '';
    this.turnAbort?.abort();
    this.speaker.cancel();
    this.cb.onState(this.handsFree ? 'listening' : 'idle');
  }

  async start(opts?: { speakOpening?: boolean; handsFree?: boolean }) {
    this.handsFree = opts?.handsFree ?? false;
    const Rec = recognitionClass();
    if (Rec) {
      const options = { langs: ['en-US'], processLocally: true };
      const status = await Promise.race([
        Promise.resolve(Rec.available?.(options)).catch(() => undefined),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 250)),
      ]);
      this.localRecognition = status === 'available';
      if (status === 'downloadable' || status === 'downloading') {
        void Promise.resolve(Rec.install?.(options)).then(
          (ok) => {
            if (ok) this.localRecognition = true;
          },
          () => undefined,
        );
      }
    }
    if (opts?.speakOpening !== false && this.openingLine) {
      await this.speakOpening();
    } else if (this.handsFree) {
      this.startListening();
    } else {
      this.cb.onState('idle');
    }
  }

  private async speakOpening() {
    const line = this.openingLine;
    this.history.push({ role: 'model', text: line });
    this.saying = line;
    this.replyText = line;
    // Opening line is already complete text: finalize immediately so user messages never duplicate it.
    this.cb.onAiText(line, true, 'local_grounded');
    if (!this.speakOutput) {
      if (this.handsFree) this.startListening();
      else this.cb.onState('idle');
      return;
    }
    await this.speaker.say(line, () => {
      if (this.stopped) return;
      this.speaking = true;
      this.cb.onState('speaking');
      if (this.handsFree && !this.listening) this.startListening();
    });
    if (this.stopped) return;
    this.speaking = false;
    this.lastSpokenText = line;
    this.lastSpokenAt = performance.now();
    if (this.handsFree) this.startListening();
    else this.cb.onState('idle');
  }

  /**
   * Says something the agent didn't generate in reply to you, such as a coding CLI's result. It joins the
   * conversation history (so a follow-up question can refer to it) and is spoken unless replies are muted.
   */
  announce(text: string) {
    const clean = text.trim();
    if (!clean || this.stopped) return;
    this.history.push({ role: 'model', text: clean });
    this.cb.onAiText(clean, true, null);
    if (!this.speakOutput) return;
    // The echo canceller compares what the mic hears with these: without them, the microphone picking up this
    // announcement would count as the person interrupting, and the agent would answer its own summary.
    const spoken = stripSpeakerLabels(clean).replace(/[*_#`]/g, '');
    this.saying = spoken;
    this.replyText = spoken;
    this.bargeStreak = 0;
    void this.speaker
      .say(spoken, () => {
        if (this.stopped) return;
        this.speaking = true;
        this.cb.onState('speaking');
      })
      .then(() => {
        if (this.stopped) return;
        this.speaking = false;
        this.lastSpokenText = clean;
        this.lastSpokenAt = performance.now();
        if (!this.responding) this.cb.onState(this.handsFree ? 'listening' : 'idle');
      });
  }

  submitText(text: string) {
    const clean = text.trim();
    if (!clean || this.stopped) return;
    this.clearSilence();
    this.turnAbort?.abort();
    this.speaker.cancel();
    this.speaking = false;
    this.interrupted = false;
    this.heard = '';
    this.lastSpokenText = '';
    this.cb.onUserSpeech(clean, true);
    void this.respond(clean);
  }

  stop() {
    this.stopped = true;
    this.turnAbort?.abort();
    this.clearSilence();
    this.stopListening();
    this.speaker.stop();
  }

  private clearSilence() {
    if (this.silenceTimer) window.clearTimeout(this.silenceTimer);
    this.silenceTimer = null;
  }

  private stopListening() {
    this.clearSilence();
    this.recognition?.abort();
    this.recognition = null;
    this.listening = false;
  }

  private startListening() {
    if (this.stopped) return;
    const Rec = recognitionClass();
    if (!Rec) {
      this.cb.onMicUnavailable?.('Browser SpeechRecognition is unavailable — use the text input below.');
      return;
    }
    this.recognition?.abort();
    const rec = new Rec();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    if (this.localRecognition) rec.processLocally = true;
    this.heard = '';
    this.wordOffset = 0;
    let finals = '';

    rec.onresult = (e) => {
      if (this.recognition !== rec || this.stopped) return;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript;
        if (e.results[i].isFinal) {
          finals += (finals && !finals.endsWith(' ') && !text.startsWith(' ') ? ' ' : '') + text;
        } else {
          interim += (interim && !interim.endsWith(' ') && !text.startsWith(' ') ? ' ' : '') + text;
        }
      }
      const all = `${finals} ${interim}`.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
      const lastPhraseFinal = e.results.length > 0 && e.results[e.results.length - 1].isFinal;
      const fresh = all.slice(this.wordOffset);
      if (!fresh.length) return;

      if (this.speaking) {
        const reply = `${this.replyText} ${this.saying}`;
        const echo = analyzeEcho(fresh.join(' '), reply);
        if (!isEchoAnalysis(echo)) {
          if (++this.bargeStreak < BARGE_IN_UPDATES) return;
          const firstOwn = echo.novelRunStartWordIdx >= 0 ? echo.novelRunStartWordIdx : 0;
          this.wordOffset += Math.max(firstOwn, 0);
          this.interrupt();
        } else {
          this.bargeStreak = 0;
          return;
        }
      } else if (this.lastSpokenText && performance.now() - this.lastSpokenAt < POST_SPEECH_ECHO_MS) {
        if (isPostSpeechEcho(fresh.join(' '), this.lastSpokenText)) {
          this.clearSilence();
          this.heard = '';
          if (lastPhraseFinal) this.wordOffset = all.length;
          return;
        }
        if (lastPhraseFinal) this.lastSpokenText = '';
      }

      this.heard = all.slice(this.wordOffset).join(' ');
      this.cb.onUserSpeech(this.heard, false);

      if (this.handsFree && !this.pttHeld) {
        this.clearSilence();
        const wait = endOfTurnDelay(this.heard, lastPhraseFinal);
        this.silenceTimer = window.setTimeout(() => {
          const text = this.heard.trim();
          if (!text || !this.listening || this.speaking) return;
          this.heard = '';
          this.wordOffset = all.length;
          this.cb.onUserSpeech(text, true);
          void this.respond(text);
        }, wait);
      }
    };

    rec.onerror = (e) => {
      if (this.recognition !== rec || this.stopped) return;
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
        this.handsFree = false;
        this.pttHeld = false;
        this.stopListening();
        this.cb.onMicUnavailable?.('Microphone unavailable or permission denied — type below to chat.');
        return;
      }
      if (e.error === 'language-not-supported' && this.localRecognition) {
        this.localRecognition = false;
      }
    };

    rec.onend = () => {
      if ((this.handsFree || this.pttHeld) && this.recognition === rec && this.listening && !this.stopped) {
        try {
          rec.start();
        } catch {
          // already restarting
        }
      }
    };

    this.recognition = rec;
    this.listening = true;
    try {
      rec.start();
      if (!this.speaking) this.cb.onState('listening');
    } catch {
      this.cb.onMicUnavailable?.('Could not open microphone — type below to chat.');
    }
  }

  private async respond(userText: string) {
    const id = ++this.activeResponseId;
    this.responding = true;
    this.cb.onState('thinking');
    this.history.push({ role: 'user', text: userText });

    const turnAbort = new AbortController();
    this.turnAbort = turnAbort;
    this.interrupted = false;
    this.saying = '';
    this.replyText = '';
    this.bargeStreak = 0;

    let full = '';
    let unspoken = '';
    let spokeAnything = false;
    let replySource: NanoReplySource | null = null;
    let pendingDispatch: VoiceTaskDispatch | null = null;
    let capturedNote: string | undefined;
    const spoken: Promise<void>[] = [];

    const say = (chunk: string) => {
      const clean = stripSpeakerLabels(chunk).replace(/[*_#`]/g, '').trim();
      if (!clean) return;
      spokeAnything = true;
      this.saying += ` ${clean}`;
      if (!this.speakOutput) return;
      spoken.push(
        this.speaker.say(clean, () => {
          if (this.stopped || turnAbort.signal.aborted) return;
          if (!this.speaking) {
            this.speaking = true;
            this.cb.onState('speaking');
            if (this.handsFree && !this.listening) this.startListening();
          }
        }),
      );
    };

    try {
      for await (const chunk of this.brain.reply(this.history, turnAbort.signal)) {
        if (this.stopped || turnAbort.signal.aborted) break;
        replySource = chunk.source;
        if (chunk.dispatch?.shouldDispatch) pendingDispatch = chunk.dispatch;
        if (chunk.noteSummary) capturedNote = chunk.noteSummary;
        if (!chunk.text) continue;
        full += chunk.text;
        unspoken += chunk.text;
        this.replyText = full;
        this.cb.onAiText(stripSpeakerLabels(full).trim(), false, replySource);

        let match;
        while (
          (match =
            unspoken.match(/^([\s\S]*?[.!?])(\s+)/) ??
            (!spokeAnything ? unspoken.match(/^([\s\S]{20,}?,)(\s+)/) : null))
        ) {
          say(match[1]);
          unspoken = unspoken.slice(match[0].length);
        }
      }
      if (!turnAbort.signal.aborted) say(unspoken);
    } catch (err) {
      if (!this.stopped && !turnAbort.signal.aborted) {
        this.cb.onError(err instanceof Error ? err.message : String(err));
      }
      if (this.activeResponseId === id) this.responding = false;
      return;
    }

    const cleanReply = stripSpeakerLabels(full).trim();
    // Finalize the Nano transcript bubble BEFORE emitting note/dispatch system pills so there is NEVER a duplicate bubble!
    if (!this.stopped && !turnAbort.signal.aborted) {
      this.cb.onAiText(cleanReply, true, replySource);
      this.cb.onTurnRecorded?.({
        humanText: userText,
        nanoText: cleanReply,
        noteSummary: capturedNote,
        actionItem: pendingDispatch?.shouldDispatch ? pendingDispatch.taskTitle : capturedNote,
      });
      if (pendingDispatch?.shouldDispatch) {
        this.cb.onTaskDispatch(pendingDispatch);
      }
    }

    await Promise.all(spoken);
    if (this.activeResponseId === id) this.responding = false;
    if (this.stopped || (turnAbort.signal.aborted && !this.interrupted)) return;

    this.speaking = false;
    this.lastSpokenText = this.speakOutput ? cleanReply : '';
    this.lastSpokenAt = this.speakOutput ? performance.now() : 0;
    this.history.push({ role: 'model', text: cleanReply || '…' });

    if (this.handsFree) this.startListening();
    else this.cb.onState('idle');
  }
}
