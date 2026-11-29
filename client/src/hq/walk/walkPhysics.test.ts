import { describe, expect, it } from 'vitest';
import { ELEVATOR_POS, FLOOR_H, SLIDE_CENTER, STAIRS_BOT_POS, stairCenterX, stairT } from '../../../../shared/buildingLayout';
import {
  BODY,
  type Body,
  type WalkWorld,
  bearingTo,
  collide,
  headingFromYaw,
  levelAt,
  pickLookTarget,
  railBoxes,
  slabSolid,
  stepBody,
  supportAt,
} from './walkPhysics';

const world = (extra: Partial<WalkWorld> = {}): WalkWorld => ({ levels: 7, boxes: [], posts: [], ...extra });
const stand = (x: number, y: number, z: number): Body => ({ x, y, z, vy: 0, grounded: true });

describe('slabs', () => {
  it('opens the upper slabs over the stairwell, the elevator and (on 01 and 02) the slide, never the ground', () => {
    const midZ = STAIRS_BOT_POS.z - 0.7 * (STAIRS_BOT_POS.z - -2.4);
    const midX = stairCenterX(stairT(midZ));
    expect(slabSolid(0, midX, midZ)).toBe(true);
    expect(slabSolid(1, midX, midZ)).toBe(false);
    expect(slabSolid(3, ELEVATOR_POS.x, ELEVATOR_POS.z)).toBe(false);
    expect(slabSolid(2, SLIDE_CENTER.x, SLIDE_CENTER.z)).toBe(false);
    expect(slabSolid(4, SLIDE_CENTER.x, SLIDE_CENTER.z)).toBe(true);
    expect(slabSolid(3, 0, 0)).toBe(true);
    // Outside the tower only the ground (the plaza) is walkable.
    expect(slabSolid(0, 0, 8)).toBe(true);
    expect(slabSolid(2, 0, 8)).toBe(false);
  });

  it('stands you on the stair ramp partway up a flight', () => {
    const z = STAIRS_BOT_POS.z - 0.5 * (STAIRS_BOT_POS.z - -2.4);
    const x = stairCenterX(0.5);
    expect(supportAt(world(), x, z, FLOOR_H * 0.45)).toBeCloseTo(FLOOR_H * 0.5, 5);
    // Standing on level 1 beside the flight, the slab wins over the ramp below.
    expect(supportAt(world(), 0, 0, FLOOR_H)).toBe(FLOOR_H);
  });

  it('counts a low box (a step on the amphitheatre) as something to stand on', () => {
    const w = world({ boxes: [{ minX: -1, maxX: 1, minY: 0, maxY: 0.36, minZ: -1, maxZ: 1 }] });
    expect(supportAt(w, 0, 0, 0)).toBeCloseTo(0.36);
    expect(levelAt(FLOOR_H * 2 + 0.3, 7)).toBe(2);
  });
});

describe('moving', () => {
  it('climbs a whole flight from the ground to level 1 by walking up it', () => {
    let body = stand(STAIRS_BOT_POS.x, 0, STAIRS_BOT_POS.z + 0.6);
    for (let i = 0; i < 240; i++) {
      const t = stairT(body.z);
      // Walk toward the back, steering along the bowed centre line.
      const vx = (stairCenterX(Math.min(1, t + 0.05)) - body.x) * 4;
      body = stepBody(world(), body, vx, -2.5, false, 1 / 60).body;
      if (body.z < -2.9) break;
    }
    expect(body.grounded).toBe(true);
    expect(body.y).toBeCloseTo(FLOOR_H, 5);
  });

  it('keeps someone holding W straight ahead on the curved flight: the balustrades steer them up it', () => {
    const w = world({ boxes: railBoxes(7) });
    let body = stand(STAIRS_BOT_POS.x, 0, STAIRS_BOT_POS.z + 0.6);
    for (let i = 0; i < 300; i++) body = stepBody(w, body, 0, -2.5, false, 1 / 60).body;
    expect(body.y).toBeCloseTo(FLOOR_H, 5);
  });

  it('stops at a desk and slides along it', () => {
    const w = world({ boxes: [{ minX: -1, maxX: 1, minY: 0, maxY: 0.76, minZ: -0.5, maxZ: 0.5 }] });
    const pushed = collide(w, 0.2, 0.6, 0);
    expect(pushed.z).toBeCloseTo(0.5 + BODY.radius, 5);
    let body = stand(0, 0, 2);
    let last = { vx: 0, vz: 0 };
    for (let i = 0; i < 90; i++) {
      const r = stepBody(w, body, 0.6, -3, false, 1 / 60);
      body = r.body;
      last = r;
    }
    expect(body.z).toBeGreaterThanOrEqual(0.5 + BODY.radius - 1e-6);
    expect(last.vz).toBeCloseTo(0, 3);
    expect(last.vx).toBeGreaterThan(0.3);
  });

  it('keeps you inside the walls upstairs and on the plaza outside', () => {
    expect(collide(world(), 50, 0, FLOOR_H * 3).x).toBeLessThan(11);
    expect(collide(world(), 0, 30, 0).z).toBeLessThanOrEqual(8.7);
  });

  it('jumps, falls and lands', () => {
    let r = stepBody(world(), stand(0, FLOOR_H, 0), 0, 0, true, 1 / 60);
    expect(r.body.grounded).toBe(false);
    let landed = 0;
    for (let i = 0; i < 120 && !r.body.grounded; i++) {
      r = stepBody(world(), r.body, 0, 0, false, 1 / 60);
      landed = Math.max(landed, r.landed);
    }
    expect(r.body.grounded).toBe(true);
    expect(r.body.y).toBe(FLOOR_H);
    expect(landed).toBeGreaterThan(3);
  });
});

describe('the HUD', () => {
  it('picks the person in the middle of the view, not one behind you or a floor away', () => {
    const eye = { x: 0, y: BODY.eye, z: 0 };
    const people = [
      { id: 'ahead', x: 0, y: 0, z: -3 },
      { id: 'behind', x: 0, y: 0, z: 3 },
      { id: 'upstairs', x: 0, y: FLOOR_H, z: -2 },
    ];
    expect(pickLookTarget(eye, { x: 0, y: -0.15, z: -1 }, people)).toBe('ahead');
    expect(pickLookTarget(eye, { x: 1, y: 0, z: 0 }, people)).toBeNull();
  });

  it('reads compass headings with north toward the back of the tower', () => {
    expect(headingFromYaw(0)).toBeCloseTo(0);
    expect(headingFromYaw(-Math.PI / 2)).toBeCloseTo(90);
    expect(bearingTo(0, 0, 0, -5)).toBeCloseTo(0);
    expect(bearingTo(0, 0, 5, 0)).toBeCloseTo(90);
    expect(bearingTo(0, 0, 0, 5)).toBeCloseTo(180);
  });
});
