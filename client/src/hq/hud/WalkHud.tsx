// Walk mode's heads-up display: a compass along the top with a marker for everyone on your floor and the ways
// between floors, the floor you're on, a crosshair that opens up when you can do something, what E would do, the
// elevator's floor buttons, and the card that captures the mouse ("click to walk").

import { useEffect, useMemo, useRef } from 'react';
import { ELEVATOR_POS, SLIDE_CENTER, SLIDE_START_FLOOR } from '../../../../shared/buildingLayout';
import type { AgentState } from '../../../../shared/hqTypes';
import { useHqStore } from '../hqStore';
import { bearingTo, headingFromYaw } from '../walk/walkPhysics';
import { useWalkHud, walkLive } from '../walk/walkState';

const COMPASS_W = 460;
const COMPASS_SPAN = 150; // degrees shown across the bar
const PX_PER_DEG = COMPASS_W / COMPASS_SPAN;
const CARDINALS: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

const STATE_COLOR: Record<AgentState, string> = {
  working: 'var(--st-working)',
  thinking: 'var(--st-thinking)',
  waiting_approval: 'var(--st-waiting)',
  meeting: 'var(--st-meeting)',
  break: 'var(--st-break)',
  idle: 'var(--st-idle)',
};

/** Signed difference a-b in degrees, in -180..180. */
const angleDiff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

function Compass({ level }: { level: number }) {
  const agents = useHqStore((s) => s.agents);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const markersRef = useRef<HTMLDivElement | null>(null);
  const headingRef = useRef<HTMLSpanElement | null>(null);

  const here = useMemo(() => agents.filter((a) => a.location.floorIndex === level), [agents, level]);
  const fixed = useMemo(() => {
    const list: Array<{ id: string; x: number; z: number; label: string }> = [
      { id: 'lift', x: ELEVATOR_POS.x, z: ELEVATOR_POS.z, label: 'Lift' },
    ];
    if (level === SLIDE_START_FLOOR) list.push({ id: 'slide', x: SLIDE_CENTER.x, z: SLIDE_CENTER.z, label: 'Slide' });
    return list;
  }, [level]);

  const ticks = useMemo(() => {
    const out: Array<{ deg: number; label: string | null; major: boolean }> = [];
    for (let d = -360; d <= 720; d += 15) {
      const n = ((d % 360) + 360) % 360;
      out.push({ deg: d, label: CARDINALS[n] ?? null, major: n % 45 === 0 });
    }
    return out;
  }, []);

  useEffect(() => {
    let id = 0;
    const tick = () => {
      const heading = headingFromYaw(walkLive.yaw);
      if (stripRef.current) stripRef.current.style.transform = `translateX(${COMPASS_W / 2 - heading * PX_PER_DEG}px)`;
      if (headingRef.current) headingRef.current.textContent = String(Math.round(heading)).padStart(3, '0');
      const els = markersRef.current?.children;
      if (els) {
        for (const el of Array.from(els) as HTMLElement[]) {
          const x = Number(el.dataset.x);
          const z = Number(el.dataset.z);
          const d = angleDiff(bearingTo(walkLive.x, walkLive.z, x, z), heading);
          const visible = Math.abs(d) < COMPASS_SPAN / 2 - 4;
          el.style.opacity = visible ? '1' : '0';
          el.style.transform = `translateX(${COMPASS_W / 2 + d * PX_PER_DEG}px)`;
          const dist = Math.hypot(x - walkLive.x, z - walkLive.z);
          const tag = el.querySelector('em');
          if (tag) tag.textContent = `${Math.round(dist)} m`;
        }
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div className="sh-compass" aria-hidden="true">
      <div className="sh-compass-track">
        <div className="sh-compass-strip" ref={stripRef}>
          {ticks.map((t) => (
            <span
              key={t.deg}
              className={`sh-compass-tick ${t.major ? 'is-major' : ''}`}
              style={{ left: t.deg * PX_PER_DEG }}
            >
              {t.label && <b>{t.label}</b>}
            </span>
          ))}
        </div>
        <div className="sh-compass-markers" ref={markersRef}>
          {here.map((a) => (
            <i
              key={a.id}
              className="sh-compass-person"
              data-x={a.location.x}
              data-z={a.location.z}
              style={{ ['--dot' as string]: STATE_COLOR[a.state] }}
              title={a.repo.name}
            />
          ))}
          {fixed.map((m) => (
            <i key={m.id} className="sh-compass-place" data-x={m.x} data-z={m.z}>
              {m.label}
              <em />
            </i>
          ))}
        </div>
        <span className="sh-compass-caret" />
      </div>
      <span className="sh-compass-heading" ref={headingRef}>
        000
      </span>
    </div>
  );
}

function ElevatorPanel() {
  const floors = useHqStore((s) => s.floors);
  const level = useWalkHud((s) => s.level);
  const set = useWalkHud((s) => s.set);
  const sorted = useMemo(() => [...floors].sort((a, b) => b.index - a.index), [floors]);
  return (
    <div className="sh-lift" role="dialog" aria-label="Elevator">
      <header>
        <strong>Elevator</strong>
        <small>Pick a floor, or press its number</small>
      </header>
      <ol>
        {sorted.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              disabled={f.index === level}
              aria-current={f.index === level ? 'true' : undefined}
              onClick={() => walkLive.ride?.(f.index)}
              style={{ ['--floor-accent' as string]: f.accentColor }}
            >
              <span className="sh-lift-code">{f.code}</span>
              <span>{f.name}</span>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="sh-lift-close" onClick={() => set({ elevatorOpen: false })}>
        Stay here
      </button>
    </div>
  );
}

export function WalkHud() {
  const floors = useHqStore((s) => s.floors);
  const selectedAgentId = useHqStore((s) => s.selectedAgentId);
  const { locked, dragLook, level, prompt, elevatorOpen, riding } = useWalkHud();
  const floor = floors.find((f) => f.index === level);

  const promptText =
    prompt?.kind === 'talk'
      ? `Talk to ${prompt.label}`
      : prompt?.kind === 'elevator'
        ? 'Call the elevator'
        : prompt?.kind === 'slide'
          ? 'Ride the slide down to the Commons'
          : null;

  const showStart = !locked && !dragLook && !elevatorOpen && !selectedAgentId && !riding;

  return (
    <div className={`sh-walk ${locked ? 'is-locked' : ''}`}>
      <Compass level={level} />
      {floor && (
        <div className="sh-walk-floor" style={{ ['--floor-accent' as string]: floor.accentColor }}>
          <span>{floor.code}</span>
          {floor.name}
        </div>
      )}

      {!selectedAgentId && !elevatorOpen && (
        <div className={`sh-crosshair ${promptText ? 'is-active' : ''}`} aria-hidden="true">
          <i />
        </div>
      )}
      {promptText && !selectedAgentId && !elevatorOpen && (
        <div className="sh-walk-prompt" role="status">
          <kbd>E</kbd>
          {promptText}
        </div>
      )}
      {riding && (
        <div className="sh-walk-prompt is-quiet" role="status">
          {riding === 'elevator' ? 'Riding the elevator…' : 'Wheee…'}
        </div>
      )}

      {elevatorOpen && <ElevatorPanel />}

      {showStart && (
        <button type="button" className="sh-walk-start" onClick={() => walkLive.lock?.()}>
          <strong>Click to walk around</strong>
          <span>
            <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd> move · mouse looks · <kbd>Shift</kbd> run · <kbd>Space</kbd> jump
          </span>
          <span>
            <kbd>E</kbd> talk to whoever you look at, call the elevator, ride the slide · <kbd>Esc</kbd> lets go of the mouse
          </span>
        </button>
      )}

      <footer className="sh-walk-keys">
        {dragLook && !locked ? (
          <span>Drag to look around, or turn with the arrow keys</span>
        ) : (
          <span>Esc releases the mouse</span>
        )}
        <span>
          <kbd>WASD</kbd> move
        </span>
        <span>
          <kbd>Shift</kbd> run
        </span>
        <span>
          <kbd>E</kbd> talk / use
        </span>
        <span>
          <kbd>PgUp</kbd>
          <kbd>PgDn</kbd> elevator
        </span>
      </footer>
    </div>
  );
}
