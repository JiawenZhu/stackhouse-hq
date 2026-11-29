// What walk mode shares outside the 3D canvas: a small store the HUD renders from (changes a few times a second at
// most) and a mutable `walkLive` read every frame by the compass and the elevator cab, so neither re-renders React.

import { create } from 'zustand';

export type WalkPrompt =
  | { kind: 'talk'; agentId: string; label: string }
  | { kind: 'elevator' }
  | { kind: 'slide' }
  | null;

interface WalkHudState {
  /** The mouse is captured (pointer lock). */
  locked: boolean;
  /** Pointer lock isn't available here: look by dragging and the arrow keys instead. */
  dragLook: boolean;
  level: number;
  prompt: WalkPrompt;
  elevatorOpen: boolean;
  riding: 'elevator' | 'slide' | null;
  set(p: Partial<Omit<WalkHudState, 'set'>>): void;
}

export const useWalkHud = create<WalkHudState>((set) => ({
  locked: false,
  dragLook: false,
  level: 0,
  prompt: null,
  elevatorOpen: false,
  riding: null,
  set: (p) => set(p),
}));

export const walkLive = {
  active: false,
  yaw: 0,
  x: 0,
  y: 0,
  z: 0,
  /** While someone rides the elevator, the cab's floor height; otherwise null and the cab patrols on its own. */
  cabY: null as number | null,
  /** Filled in by the controller while walking, called by the HUD inside its click handlers (pointer lock needs the
   * click's own user gesture). */
  lock: null as null | (() => void),
  ride: null as null | ((level: number) => void),
};
