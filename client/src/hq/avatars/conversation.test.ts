import { describe, expect, it } from 'vitest';
import { neckPitch, neckTurn, waveAmount, wrapAngle, yawToward } from './conversation';

describe('turning to face someone', () => {
  it('points a person at whoever they talk to (facing +Z at yaw 0)', () => {
    expect(yawToward(0, 0, 0, 5)).toBeCloseTo(0);
    expect(yawToward(0, 0, 5, 0)).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(yawToward(0, 0, 0, -5))).toBeCloseTo(Math.PI);
  });

  it('turns the head the short way round, within what a neck can do', () => {
    expect(wrapAngle(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2);
    // Someone a little to the left: the head does most of it.
    const near = neckTurn(0, 0, 0, 1, 3);
    expect(near.head).toBeGreaterThan(0.2);
    expect(near.head + near.chest).toBeCloseTo(Math.atan2(1, 3));
    // Someone right behind: no owl turns.
    const behind = neckTurn(0, 0, 0, 0, -3);
    expect(Math.abs(behind.head)).toBeLessThanOrEqual(1.15);
    expect(Math.abs(behind.head + behind.chest)).toBeLessThanOrEqual(1.15 * 1.35 + 1e-9);
  });

  it('looks up at a taller eye line and down at a lower one', () => {
    expect(neckPitch(1.5, 2, 1.8)).toBeLessThan(0);
    expect(neckPitch(1.5, 2, 0.8)).toBeGreaterThan(0);
  });

  it('waves only for the length of a wave, easing in and out', () => {
    expect(waveAmount(-0.1)).toBe(0);
    expect(waveAmount(0.9)).toBe(1);
    expect(waveAmount(0.05)).toBeLessThan(1);
    expect(waveAmount(2)).toBe(0);
  });
});
