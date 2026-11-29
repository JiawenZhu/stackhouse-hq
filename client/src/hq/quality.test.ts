import { describe, expect, it } from 'vitest';
import { AUTO, autoSample, autoStartTier, loadQualitySetting, newAuto } from './quality';

const feed = (s: ReturnType<typeof newAuto>, fps: number, secs: number) => {
  for (let i = 0; i < secs; i++) s = autoSample(s, fps);
  return s;
};

describe('graphics quality', () => {
  it('reads a saved setting and falls back to auto', () => {
    expect(loadQualitySetting({ getItem: () => 'high' })).toBe('high');
    expect(loadQualitySetting({ getItem: () => 'ultra' })).toBe('auto');
    expect(loadQualitySetting(null)).toBe('auto');
  });

  it('starts small machines and phones on low', () => {
    expect(autoStartTier({ cores: 4, touch: false, width: 1440 })).toBe('low');
    expect(autoStartTier({ cores: 8, touch: true, width: 390 })).toBe('low');
    expect(autoStartTier({ cores: 10, touch: false, width: 1440 })).toBe('medium');
  });

  it('ignores the seconds right after a change, then steps down after a slow spell', () => {
    let s = newAuto('medium');
    s = feed(s, 20, AUTO.settleSecs);
    expect(s.tier).toBe('medium');
    s = feed(s, 20, AUTO.slowSecs);
    expect(s.tier).toBe('low');
  });

  it('tries a step up after a long smooth spell and gives it up for good if it stutters', () => {
    let s = feed(newAuto('medium'), 60, AUTO.settleSecs + AUTO.fastSecs);
    expect(s.tier).toBe('high');
    s = feed(s, 25, AUTO.settleSecs + AUTO.slowSecs);
    expect(s.tier).toBe('medium');
    expect(s.failed).toContain('high');
    s = feed(s, 60, 120);
    expect(s.tier).toBe('medium');
  });

  it('does not count a slow-down long after a step up against it', () => {
    let s = feed(newAuto('medium'), 60, AUTO.settleSecs + AUTO.fastSecs);
    s = feed(s, 60, AUTO.trialSecs + 1);
    s = feed(s, 25, AUTO.slowSecs);
    expect(s.tier).toBe('medium');
    expect(s.failed).toEqual([]);
  });
});
