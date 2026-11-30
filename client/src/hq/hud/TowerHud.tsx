// The controls over the 3D tower, styled like a building's wayfinding signage:
// - left: the lobby directory, one row per floor with a dot per agent on it, coloured by what they're doing;
// - top right: clock, lighting and camera;
// - right: the agents (searchable) and the live activity, hidden while a voice chat is open;
// - bottom left: one quiet status line (GitHub account, demo data, coding runtimes).
// Walking with the mouse captured, all of it steps aside for the walk HUD (hud/WalkHud.tsx).

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, CloudRain, Moon, RefreshCw, Search, Sun, Sunset } from 'lucide-react';
import type { AgentState, BuildingFloor, CameraViewMode, LightingMode, RepoAgent } from '../../../../shared/hqTypes';
import { useHqStore } from '../hqStore';
import type { QualitySetting } from '../quality';
import { useWalkHud, walkLive } from '../walk/walkState';

const STATE_WORDS: Record<AgentState, string> = {
  working: 'Coding',
  thinking: 'Thinking',
  waiting_approval: 'Needs approval',
  meeting: 'In a huddle',
  break: 'On a break',
  idle: 'Free',
};

const MAX_DOTS = 6;

function formatClock(d: Date): string {
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function timeAgo(ts: number, now: number): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function TowerHud() {
  const floors = useHqStore((s) => s.floors);
  const agents = useHqStore((s) => s.agents);
  const events = useHqStore((s) => s.events);
  const runtimes = useHqStore((s) => s.runtimes);
  const lighting = useHqStore((s) => s.lighting);
  const demo = useHqStore((s) => s.demo);
  const companyName = useHqStore((s) => s.companyName);
  const githubUser = useHqStore((s) => s.githubUser);
  const connected = useHqStore((s) => s.connected);
  const syncing = useHqStore((s) => s.syncing);
  const selectedFloorIndex = useHqStore((s) => s.selectedFloorIndex);
  const selectedAgentId = useHqStore((s) => s.selectedAgentId);
  const cameraMode = useHqStore((s) => s.cameraMode);
  const showPills = useHqStore((s) => s.showPills);
  const feedOpen = useHqStore((s) => s.feedOpen);
  const bloomEnabled = useHqStore((s) => s.bloomEnabled);
  const quality = useHqStore((s) => s.quality);
  const tier = useHqStore((s) => s.tier);
  const weather = useHqStore((s) => s.weather);
  const setQuality = useHqStore((s) => s.setQuality);
  const setWeather = useHqStore((s) => s.setWeather);
  const walkLocked = useWalkHud((s) => s.locked);
  const walking = cameraMode === 'visitor';

  const selectFloor = useHqStore((s) => s.selectFloor);
  const selectAgent = useHqStore((s) => s.selectAgent);
  const setCameraMode = useHqStore((s) => s.setCameraMode);
  const setLighting = useHqStore((s) => s.setLighting);
  const setShowPills = useHqStore((s) => s.setShowPills);
  const setFeedOpen = useHqStore((s) => s.setFeedOpen);
  const setBloomEnabled = useHqStore((s) => s.setBloomEnabled);
  const syncGithub = useHqStore((s) => s.syncGithub);

  const [now, setNow] = useState(() => Date.now());
  const [feedTab, setFeedTab] = useState<'agents' | 'activity'>('agents');
  const [search, setSearch] = useState('');
  // While you talk to someone the directory folds out of the way (a small tab brings it back for this chat).
  const [dirDuringChat, setDirDuringChat] = useState(false);
  useEffect(() => setDirDuringChat(false), [selectedAgentId]);
  const dirFolded = !!selectedAgentId && !dirDuringChat;

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  // Top-down, like a lobby directory: the roof first, the ground floor last.
  const sortedFloors = useMemo<BuildingFloor[]>(() => [...floors].sort((a, b) => b.index - a.index), [floors]);

  const agentsByFloor = useMemo(() => {
    const map = new Map<number, RepoAgent[]>();
    for (const a of agents) {
      const list = map.get(a.location.floorIndex) ?? [];
      list.push(a);
      map.set(a.location.floorIndex, list);
    }
    return map;
  }, [agents]);

  const filteredAgents = useMemo<RepoAgent[]>(() => {
    const q = search.trim().toLowerCase();
    if (!q) return agents;
    return agents.filter(
      (a) =>
        a.repo.name.toLowerCase().includes(q) ||
        a.displayName.toLowerCase().includes(q) ||
        a.runtime.toLowerCase().includes(q) ||
        STATE_WORDS[a.state].toLowerCase().includes(q),
    );
  }, [agents, search]);

  const codingCount = agents.filter((a) => a.state === 'working' || a.state === 'thinking').length;
  const readyRuntimes = runtimes.filter((r) => r.available).map((r) => r.label);

  return (
    <div
      className={`sh-hud ${selectedAgentId ? 'has-voice' : ''} ${walking ? 'is-walking' : ''} ${walking && walkLocked ? 'is-walking-locked' : ''}`}
      aria-label={`${companyName} controls`}
    >
      {dirFolded && (
        <button
          type="button"
          className="sh-directory-tab"
          onClick={() => setDirDuringChat(true)}
          aria-label="Show the floors"
          aria-expanded={false}
          style={{ ['--floor-accent' as string]: floors.find((f) => f.index === selectedFloorIndex)?.accentColor }}
        >
          <span className="sh-floor-num">
            {floors.find((f) => f.index === selectedFloorIndex)?.code ?? '≡'}
          </span>
          Floors
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      )}
      <nav className="sh-directory" aria-label="Floors" hidden={dirFolded}>
        <header className="sh-directory-head">
          <h1>{companyName}</h1>
          <p>
            {agents.length} agents, {codingCount} coding now
          </p>
        </header>

        <button
          type="button"
          className="sh-floor is-all"
          aria-pressed={selectedFloorIndex === null}
          onClick={() => {
            // The whole building is a view from outside: leave walk mode for it.
            if (walking) setCameraMode('orbit');
            selectFloor(null);
          }}
        >
          <span className="sh-floor-num" aria-hidden="true">
            ≡
          </span>
          <span className="sh-floor-name">
            <strong>Whole building</strong>
            <small>{floors.length} floors</small>
          </span>
        </button>

        <ol className="sh-floor-list">
          {sortedFloors.map((floor) => {
            const here = agentsByFloor.get(floor.index) ?? [];
            const active = selectedFloorIndex === floor.index;
            return (
              <li key={floor.id}>
                <button
                  type="button"
                  className="sh-floor"
                  aria-pressed={active}
                  onClick={() => (walking && walkLive.ride ? walkLive.ride(floor.index) : selectFloor(floor.index))}
                  style={{ ['--floor-accent' as string]: floor.accentColor }}
                >
                  <span className="sh-floor-num">{floor.code}</span>
                  <span className="sh-floor-name">
                    <strong>{floor.name}</strong>
                    <small>{floor.subtitle.split('·')[0].trim()}</small>
                  </span>
                  <span
                    className="sh-floor-dots"
                    aria-label={here.length ? `${here.length} agents: ${here.map((a) => STATE_WORDS[a.state]).join(', ')}` : 'Nobody here'}
                  >
                    {here.slice(0, MAX_DOTS).map((a) => (
                      <i key={a.id} className={`sh-dot is-${a.state}`} />
                    ))}
                    {here.length > MAX_DOTS && <em>+{here.length - MAX_DOTS}</em>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="sh-strip">
        <span className="sh-clock" title={connected ? 'Live' : 'Reconnecting…'}>
          <i className={`sh-live ${connected ? 'is-on' : ''}`} aria-hidden="true" />
          {formatClock(new Date(now))}
        </span>

        <div className="sh-seg" role="group" aria-label="Lighting">
          {(
            [
              ['day', 'Day', Sun],
              ['dusk', 'Dusk', Sunset],
              ['night', 'Night', Moon],
            ] as Array<[LightingMode, string, typeof Sun]>
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={lighting === id}
              onClick={() => void setLighting(id)}
              aria-label={label}
              title={label}
            >
              <Icon size={15} />
            </button>
          ))}
          <button
            type="button"
            aria-pressed={weather === 'rain'}
            onClick={() => setWeather(weather === 'rain' ? 'clear' : 'rain')}
            aria-label="Rain"
            title="Rain"
          >
            <CloudRain size={15} />
          </button>
        </div>

        <div className="sh-seg" role="group" aria-label="Camera">
          {(
            [
              ['orbit', 'Orbit'],
              ['follow', 'Follow'],
              ['visitor', 'Walk'],
            ] as Array<[CameraViewMode, string]>
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={cameraMode === id} onClick={() => setCameraMode(id)}>
              {label}
            </button>
          ))}
        </div>

        <div className="sh-seg" role="group" aria-label="Show">
          <button type="button" aria-pressed={showPills} onClick={() => setShowPills(!showPills)} title="Name tags over people">
            Names
          </button>
          <button type="button" aria-pressed={bloomEnabled} onClick={() => setBloomEnabled(!bloomEnabled)} title="Light glow">
            Glow
          </button>
        </div>

        <label className="sh-seg sh-quality" title="Graphics quality">
          
          <select value={quality} onChange={(e) => setQuality(e.target.value as QualitySetting)} aria-label="Graphics quality">
            <option value="auto">Auto ({tier[0].toUpperCase() + tier.slice(1)})</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>

        <button
          type="button"
          className="sh-icon"
          onClick={() => void syncGithub()}
          disabled={syncing}
          aria-label="Refresh from GitHub"
          title="Refresh from GitHub"
        >
          <RefreshCw size={15} className={syncing ? 'sh-spin' : ''} />
        </button>
      </div>

      {!selectedAgentId && (
        <aside className={`sh-people ${feedOpen ? 'is-open' : 'is-closed'}`} aria-label="Agents and activity">
          <button
            type="button"
            className="sh-people-toggle"
            onClick={() => setFeedOpen(!feedOpen)}
            aria-label={feedOpen ? 'Hide the agent list' : 'Show the agent list'}
            aria-expanded={feedOpen}
          >
            {feedOpen ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>

          {feedOpen && (
            <div className="sh-people-body">
              <nav className="sh-tabs" aria-label="List">
                <button type="button" aria-pressed={feedTab === 'agents'} onClick={() => setFeedTab('agents')}>
                  Agents <span className="sh-count">{agents.length}</span>
                </button>
                <button type="button" aria-pressed={feedTab === 'activity'} onClick={() => setFeedTab('activity')}>
                  Activity
                </button>
              </nav>

              {feedTab === 'agents' ? (
                <>
                  <label className="sh-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Find a repo or person"
                      aria-label="Find a repo or person"
                    />
                  </label>
                  <ul className="sh-list">
                    {filteredAgents.map((agent) => (
                      <li key={agent.id}>
                        <button type="button" className="sh-person" onClick={() => selectAgent(agent.id)}>
                          <span className="sh-person-top">
                            <strong>{agent.repo.name}</strong>
                            <span className="sh-state">
                              <i className={`sh-dot is-${agent.state}`} aria-hidden="true" />
                              {STATE_WORDS[agent.state]}
                            </span>
                          </span>
                          <span className="sh-person-sub">
                            {agent.displayName}, floor {floors.find((f) => f.index === agent.location.floorIndex)?.code ?? agent.location.floorIndex}
                          </span>
                          {(agent.location.activityLabel || agent.statusDetail) && (
                            <span className="sh-person-doing">{agent.location.activityLabel || agent.statusDetail}</span>
                          )}
                        </button>
                      </li>
                    ))}
                    {filteredAgents.length === 0 && <li className="sh-empty">No repo or person matches “{search}”.</li>}
                  </ul>
                </>
              ) : (
                <ul className="sh-list">
                  {events.length === 0 && <li className="sh-empty">Nothing has happened yet. New work shows up here.</li>}
                  {events.map((ev) => {
                    const who = agents.find((a) => a.id === ev.agentId);
                    return (
                      <li key={ev.id}>
                        <button type="button" className="sh-event" onClick={() => selectAgent(ev.agentId)}>
                          <span className="sh-event-top">
                            <strong>{who?.displayName ?? ev.runtime}</strong>
                            <time dateTime={new Date(ev.timestamp).toISOString()}>{timeAgo(ev.timestamp, now)}</time>
                          </span>
                          <span className="sh-event-text">{ev.detail}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </aside>
      )}

      <footer className="sh-footline">
        <span>{githubUser ? `GitHub: ${githubUser}` : 'Connecting to GitHub…'}</span>
        {demo && <span>Demo data</span>}
        {readyRuntimes.length > 0 && <span>Ready to code: {readyRuntimes.join(', ')}</span>}
      </footer>
    </div>
  );
}
