// Floating glassmorphic HUD for StackHouse 3D Multi-Floor GitHub Agent HQ:
// - Left floating floor navigator (Full Tower Overview + Sky Garden down to G The Commons)
// - Top-right live clock, Day / Dusk / Night lighting toggle, Camera mode toggles
// - Right collapsible live Activity & Repository Feed

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Footprints,
  GitBranch,
  Layers,
  Moon,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Sunset,
  Tag,
  UserCheck,
} from 'lucide-react';
import type { BuildingFloor, CameraViewMode, LightingMode, RepoAgent } from '../../../../shared/hqTypes';
import { prefetchCloudVoice } from '../../voice/speakers';
import { useHqStore } from '../hqStore';

function formatClock(d: Date): string {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function TowerHud() {
  const floors = useHqStore((s) => s.floors);
  const agents = useHqStore((s) => s.agents);
  const events = useHqStore((s) => s.events);
  const runtimes = useHqStore((s) => s.runtimes);
  const voiceStatus = useHqStore((s) => s.voiceStatus);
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

  const selectFloor = useHqStore((s) => s.selectFloor);
  const selectAgent = useHqStore((s) => s.selectAgent);
  const setCameraMode = useHqStore((s) => s.setCameraMode);
  const setLighting = useHqStore((s) => s.setLighting);
  const setShowPills = useHqStore((s) => s.setShowPills);
  const setFeedOpen = useHqStore((s) => s.setFeedOpen);
  const setBloomEnabled = useHqStore((s) => s.setBloomEnabled);
  const syncGithub = useHqStore((s) => s.syncGithub);

  const [clockText, setClockText] = useState(() => formatClock(new Date()));
  const [feedTab, setFeedTab] = useState<'repos' | 'activity'>('repos');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const t = window.setInterval(() => setClockText(formatClock(new Date())), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Top-down floor order: Rooftop Sky Garden at top -> Floor 05 -> ... -> G The Commons at bottom
  const sortedFloors = useMemo<BuildingFloor[]>(
    () => [...floors].sort((a, b) => b.index - a.index),
    [floors],
  );

  const agentsOnFloor = useMemo(() => {
    const map = new Map<number, number>();
    for (const a of agents) {
      map.set(a.location.floorIndex, (map.get(a.location.floorIndex) ?? 0) + 1);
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
        a.state.toLowerCase().includes(q),
    );
  }, [agents, search]);

  const codingCount = agents.filter((a) => a.state === 'working' || a.state === 'thinking').length;

  return (
    <div className="sh-hud" aria-label="StackHouse HQ controls">
      {/* Left Floating Floor Navigator */}
      <nav className="sh-floor-nav" aria-label="Building floors">
        <div className="sh-nav-brand">
          <Building2 size={16} />
          <div>
            <strong>{companyName}</strong>
            <span>{agents.length} Repo Agents · {codingCount} Coding</span>
          </div>
        </div>

        <button
          type="button"
          className={`sh-floor-btn is-overview ${selectedFloorIndex === null ? 'is-active' : ''}`}
          onClick={() => selectFloor(null)}
        >
          <span className="sh-floor-code">
            <Layers size={12} />
          </span>
          <span className="sh-floor-meta">
            <strong>Full Tower Overview</strong>
            <small>All {floors.length} levels cutaway</small>
          </span>
        </button>

        <div className="sh-floor-list">
          {sortedFloors.map((floor) => {
            const count = agentsOnFloor.get(floor.index) ?? 0;
            const active = selectedFloorIndex === floor.index;
            return (
              <button
                key={floor.id}
                type="button"
                className={`sh-floor-btn ${active ? 'is-active' : ''}`}
                onClick={() => selectFloor(floor.index)}
              >
                <span className="sh-floor-code" style={{ borderColor: floor.accentColor, color: floor.accentColor }}>
                  {floor.code}
                </span>
                <span className="sh-floor-meta">
                  <strong>{floor.name}</strong>
                  <small>{floor.subtitle}</small>
                </span>
                {count > 0 && <span className="sh-floor-count">{count}</span>}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Top-Right Clock, Day/Dusk/Night & Camera Toggles */}
      <div className="sh-topbar">
        <div className="sh-clock-chip">
          <span className={`sh-conn-dot ${connected ? 'is-on' : ''}`} />
          <span>{clockText}</span>
          {demo && <span className="sh-demo-tag">DEMO</span>}
        </div>

        <div className="sh-segmented" role="group" aria-label="Lighting mode">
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
              className={lighting === id ? 'is-active' : ''}
              onClick={() => void setLighting(id)}
              title={`Switch to ${label} lighting`}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        <div className="sh-segmented" role="group" aria-label="Camera mode">
          {(
            [
              ['orbit', 'Orbit Cutaway', Eye],
              ['follow', 'Follow Agent', UserCheck],
              ['visitor', 'WASD Visitor', Footprints],
            ] as Array<[CameraViewMode, string, typeof Eye]>
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className={cameraMode === id ? 'is-active' : ''}
              onClick={() => setCameraMode(id)}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`sh-tool-chip ${showPills ? 'is-active' : ''}`}
          onClick={() => setShowPills(!showPills)}
          title="Toggle floating agent status pills"
        >
          <Tag size={13} /> Pills
        </button>

        <button
          type="button"
          className={`sh-tool-chip ${bloomEnabled ? 'is-active' : ''}`}
          onClick={() => setBloomEnabled(!bloomEnabled)}
          title="Toggle selective bloom post-processing"
        >
          <Sparkles size={13} /> Bloom
        </button>

        <button
          type="button"
          className="sh-tool-chip"
          onClick={() => void syncGithub()}
          disabled={syncing}
          title="Sync GitHub repositories"
        >
          <RefreshCw size={13} className={syncing ? 'sh-spin' : ''} /> Sync
        </button>
      </div>

      {/* Right Collapsible Live Activity / Repo Feed (hides cleanly when AgentVoiceModal is open) */}
      {!selectedAgentId && (
        <aside className={`sh-feed-panel ${feedOpen ? 'is-open' : 'is-collapsed'}`}>
          <button
            type="button"
            className="sh-feed-toggle"
            onClick={() => setFeedOpen(!feedOpen)}
            aria-label={feedOpen ? 'Collapse feed' : 'Expand feed'}
          >
            {feedOpen ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>

          {feedOpen && (
            <div className="sh-feed-body">
              <div className="sh-feed-tabs">
                <button
                  type="button"
                  className={feedTab === 'repos' ? 'is-active' : ''}
                  onClick={() => setFeedTab('repos')}
                >
                  <GitBranch size={13} /> Repos ({agents.length})
                </button>
                <button
                  type="button"
                  className={feedTab === 'activity' ? 'is-active' : ''}
                  onClick={() => setFeedTab('activity')}
                >
                  <Activity size={13} /> Live Feed
                </button>
              </div>

              {feedTab === 'repos' ? (
                <>
                  <div className="sh-search-box">
                    <Search size={13} />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter repos, agents, runtimes…"
                    />
                  </div>
                  <div className="sh-feed-list">
                    {filteredAgents.map((agent) => {
                      const floor = floors.find((f) => f.index === agent.location.floorIndex);
                      return (
                        <button
                          key={agent.id}
                          type="button"
                          className="sh-repo-row"
                          onMouseEnter={() => {
                            const top = agent.repo.openIssues[0];
                            const line = top
                              ? `Hey, I'm ${agent.displayName} on ${agent.repo.name}. ${agent.repo.recentCommits.length} fixes shipped, ${agent.repo.openIssues.length} open starting with number ${top.number}. What should I note down?`
                              : `Hey, I'm ${agent.displayName} on ${agent.repo.name}. Branch ${agent.repo.activeBranch} is green with zero open issues. What should we build next?`;
                            void prefetchCloudVoice(line, agent.appearance.voiceId);
                          }}
                          onClick={() => selectAgent(agent.id)}
                        >
                          <div className="sh-repo-row-top">
                            <strong>{agent.repo.name}</strong>
                            <span className={`sh-pill-state is-${agent.state}`}>{agent.state}</span>
                          </div>
                          <div className="sh-repo-row-sub">
                            <span>{agent.displayName} · {agent.runtime}</span>
                            <span>{floor?.code ?? 'F' + agent.location.floorIndex}</span>
                          </div>
                          <div className="sh-repo-row-detail">{agent.location.activityLabel || agent.statusDetail}</div>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="sh-feed-list">
                  {events.length === 0 && <p className="sh-empty-note">Listening for agent activity…</p>}
                  {events.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      className="sh-event-row"
                      onClick={() => selectAgent(ev.agentId)}
                    >
                      <div className="sh-event-head">
                        <span className="sh-event-rt">{ev.runtime}</span>
                        <time>{new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
                      </div>
                      <p>{ev.detail}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      )}

      {/* Bottom-Left Runtime, Firebase Hybrid AI & Voice Health Bar */}
      <footer className="sh-bottom-bar">
        <span className="sh-bottom-chip is-ok" title="Firebase AI Logic On-Device Gemini Nano (ONLY_ON_DEVICE — Zero Cloud LLM Cost)">
          Nano AI: <strong>ONLY_ON_DEVICE</strong>
        </span>
        <span className="sh-bottom-chip is-ok" title="Cloud Firestore multi-tab persistent cache + live sync">
          Firestore: <strong>LIVE</strong>
        </span>
        <span className="sh-bottom-chip">
          GitHub: <strong>{githubUser ?? 'Connecting…'}</strong>
        </span>
        {runtimes.map((rt) => (
          <span key={rt.id} className={`sh-bottom-chip ${rt.available ? 'is-ok' : ''}`} title={rt.detail}>
            {rt.label}
          </span>
        ))}
        <span className="sh-bottom-chip is-ok" title="Zero-download Cloud Chirp3-HD Neural TTS with LRU cache + optional q8 offline Kokoro">
          Voice: {voiceStatus.pocketTtsAvailable ? 'Pocket TTS (MLX)' : 'Chirp3-HD Instant (0 MB)'}
        </span>
        {cameraMode === 'visitor' && (
          <span className="sh-bottom-chip is-hint">WASD move · Q/E floor elevation · Drag to look</span>
        )}
      </footer>
    </div>
  );
}
