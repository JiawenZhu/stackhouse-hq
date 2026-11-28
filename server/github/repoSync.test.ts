import { describe, expect, it } from 'vitest';
import { assignReposToTower, buildDemoRepos } from './repoSync.ts';

describe('GitHub Repository-to-Agent Sync & Mapping', () => {
  it('maps 1 agent per repository across all department floors with overrides', () => {
    const demos = buildDemoRepos();
    const { floors, agents } = assignReposToTower(demos, {
      overrides: {
        'JiawenZhu/careervivid': {
          floor: 'bridge',
          runtime: 'claude',
          displayName: 'Elena',
          voiceId: 'pocket:cosette',
        },
      },
    });

    expect(agents).toHaveLength(demos.length);
    expect(floors[0].id).toBe('commons');
    expect(floors[floors.length - 1].id).toBe('rooftop');

    const cv = agents.find((a) => a.repoId === 'JiawenZhu/careervivid')!;
    expect(cv.displayName).toBe('Elena');
    expect(cv.floorIndex).toBe(5);
    expect(cv.runtime).toBe('claude');
    expect(cv.appearance.voiceId).toBe('pocket:cosette');
    // Cross-repo links automatically populated from shared topics
    expect(cv.repo.linkedRepos.length).toBeGreaterThan(0);
  });

  it('auto-scales additional office floors before Rooftop when repo count exceeds base desks', () => {
    const baseDemos = buildDemoRepos();
    const manyRepos = Array.from({ length: 26 }, (_, i) => ({
      ...baseDemos[i % baseDemos.length],
      repoId: `JiawenZhu/repo-${i + 1}`,
      name: `repo-${i + 1}`,
    }));
    const { floors, agents } = assignReposToTower(manyRepos);
    expect(agents).toHaveLength(26);
    expect(floors.some((f) => f.autoScaled)).toBe(true);
    expect(floors[floors.length - 1].id).toBe('rooftop');
    // Every agent gets a unique desk slot id
    const deskIds = new Set(agents.map((a) => a.deskSlotId));
    expect(deskIds.size).toBe(26);
  });
});
