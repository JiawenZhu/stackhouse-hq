import { describe, expect, it } from 'vitest';
import { buildTowerFloors } from '../../shared/buildingLayout.ts';
import type { RepoAgent } from '../../shared/hqTypes.ts';
import { BehaviorTreeEngine } from './behaviorTree.ts';

function makeAgent(id: string, name: string, floorIndex: number, deskSlotId: string): RepoAgent {
  const floors = buildTowerFloors(12);
  const slot = floors[floorIndex].deskSlots[0];
  return {
    id,
    displayName: name,
    roleTitle: 'Lead Engineer',
    repoId: `evan/${name.toLowerCase()}`,
    floorIndex,
    deskSlotId,
    runtime: 'claude',
    model: 'claude-sonnet-5',
    state: 'idle',
    anim: 'idle',
    currentTask: null,
    lastTool: null,
    statusDetail: 'Ready',
    repo: {
      repoId: `evan/${name.toLowerCase()}`,
      owner: 'evan',
      name: name.toLowerCase(),
      description: 'Test repo',
      url: 'https://github.com/evan/test',
      language: 'TypeScript',
      topics: [],
      stars: 10,
      visibility: 'PRIVATE',
      defaultBranch: 'main',
      activeBranch: 'main',
      localPath: null,
      worktreePath: null,
      ciStatus: 'passing',
      recentCommits: [],
      openPrs: [],
      openIssues: [],
      readmeSummary: '',
      directoryTree: [],
      linkedRepos: [],
      lastSyncedAt: Date.now(),
    },
    appearance: {
      gender: 'feminine',
      skinTone: '#d9a482',
      hairColor: '#1f2937',
      hairStyle: 'waves',
      outfitTop: '#334155',
      outfitBottom: '#1e293b',
      jacketColor: null,
      accentColor: '#38bdf8',
      glasses: false,
      heightScale: 1,
      voiceId: 'kokoro:af_heart',
    },
    location: {
      floorIndex,
      x: slot.x,
      y: slot.y,
      z: slot.z + 0.55,
      yaw: slot.facingYaw,
      zone: slot.room,
      navNodeId: `nav-${deskSlotId}`,
      targetNodeId: null,
      path: [],
      activityLabel: 'At desk',
    },
    bubble: null,
    updatedAt: Date.now(),
    recentLogs: [],
  };
}

describe('Off-duty BehaviorTreeEngine', () => {
  it('routes an idle agent across floors to the coffee bar and completes movement smoothly', () => {
    const floors = buildTowerFloors(12);
    const engine = new BehaviorTreeEngine(floors);
    const agent = makeAgent('a1', 'Maya', 4, floors[4].deskSlots[0].id);

    const ok = engine.routeAgentTo(agent, 'f0-coffee-1', 'drink_coffee', 'break', 'Grabbing espresso');
    expect(ok).toBe(true);
    expect(agent.location.path.length).toBeGreaterThan(2);

    // Step enough simulation seconds to walk down to Ground Floor
    for (let i = 0; i < 40; i++) {
      engine.tick([agent], 0.5, Date.now() + i * 500, false);
    }
    expect(agent.location.path.length).toBe(0);
    expect(agent.location.floorIndex).toBe(0);
    expect(agent.anim).toBe('drink_coffee');
  });

  it('sends a roaming agent straight back to its desk and into sit_type when coding starts', () => {
    const floors = buildTowerFloors(12);
    const engine = new BehaviorTreeEngine(floors);
    const agent = makeAgent('a2', 'Liam', 3, floors[3].deskSlots[0].id);

    // Place agent in Floor 01 Rec Lounge
    agent.location.floorIndex = 1;
    agent.location.navNodeId = 'f1-pool-a';
    agent.location.x = -4.2;
    agent.location.y = 3.8;
    agent.location.z = 1.3;
    agent.state = 'working';
    agent.currentTask = 'Fix CI pipeline';

    for (let i = 0; i < 40; i++) {
      engine.tick([agent], 0.5, Date.now() + i * 500, false);
    }
    expect(agent.location.floorIndex).toBe(3);
    expect(agent.location.navNodeId).toBe(`nav-${agent.deskSlotId}`);
    expect(agent.anim).toBe('sit_type');
  });

  it('triggers a celebratory dance & speech bubble on PR merge', () => {
    const floors = buildTowerFloors(12);
    const engine = new BehaviorTreeEngine(floors);
    const agent = makeAgent('a3', 'Sora', 2, floors[2].deskSlots[0].id);

    const ev = engine.celebrateMerge(agent, 77);
    expect(ev.type).toBe('pr_merged');
    expect(agent.anim).toBe('dance');
    expect(agent.bubble?.text).toContain('#77');
  });
});
