import { describe, expect, it } from 'vitest';
import {
  endOfTurnDelay,
  isEcho,
  isPostSpeechEcho,
  novelWords,
  stripSpeakerLabels,
} from './cascadeVoiceLoop';
import { toNanoStatus } from './nanoSupport';
import { voiceModelPlan } from './speakers';
import { assignVoiceForRepo, findVoice } from './voiceCatalog';

describe('Ported CareerVivid open-source voice cascade & Nano support', () => {
  it('applies semantic VAD end-of-turn pauses for trailing, short, revising, and complete phrases', () => {
    expect(endOfTurnDelay('Can you fix the auth bug and', true)).toBe(2800);
    expect(endOfTurnDelay('go ahead', true)).toBe(650);
    expect(endOfTurnDelay('check the open pull requests', false)).toBe(1500);
    expect(endOfTurnDelay('check the open pull requests', true)).toBe(1100);
  });

  it('rejects speaker echo & post-speech tail echo while allowing genuine barge-in', () => {
    const reply = 'We have two open pull requests on CareerVivid and CI checks are passing.';
    expect(isEcho('open pull requests on career vivid', reply)).toBe(true);
    expect(isPostSpeechEcho('ci checks are passing', reply)).toBe(true);
    expect(isEcho('Hold on stop right there fix issue nineteen instead', reply)).toBe(false);
    expect(novelWords('fix issue nineteen instead', reply)).toEqual(['fix', 'issue', 'nineteen', 'instead']);
  });

  it('strips model speaker prefixes and dispatch control tags before TTS', () => {
    expect(stripSpeakerLabels('Agent: Sure, patching now. [DISPATCH_TASK: Patch auth]')).toBe('Sure, patching now. ');
  });

  it('maps Chrome Prompt API availability tokens to NanoStatus', () => {
    expect(toNanoStatus('available')).toBe('available');
    expect(toNanoStatus('readily')).toBe('available');
    expect(toNanoStatus('downloadable')).toBe('downloadable');
    expect(toNanoStatus('downloading')).toBe('downloading');
    expect(toNanoStatus('no')).toBe('unavailable');
  });

  it('deterministically assigns distinct gender-matched open-source voices per repo', () => {
    const v1 = assignVoiceForRepo('evan/careervivid', 'feminine', false);
    const v2 = assignVoiceForRepo('evan/careervivid', 'feminine', false);
    expect(v1).toBe(v2);
    expect(findVoice(v1).provider).toBe('kokoro');
    expect(findVoice(v1).gender).toBe('Female');

    const pocketMale = assignVoiceForRepo('evan/ops-cli', 'masculine', true);
    expect(findVoice(pocketMale).provider).toBe('pocket');
    expect(findVoice(pocketMale).gender).toBe('Male');
  });

  it('plans Kokoro-82M fp32 WebGPU weights only when WebGPU is present', async () => {
    const noGpu = await voiceModelPlan(null, false);
    expect(noGpu.dtype).toBeNull();
    const withGpu = await voiceModelPlan('fp32', true);
    expect(withGpu.dtype).toBe('fp32');
  });
});
