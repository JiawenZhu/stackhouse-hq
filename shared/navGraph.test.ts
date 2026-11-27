import { describe, expect, it } from 'vitest';
import { buildTowerFloors, classifyRepoDepartment, sampleSpiralSlide } from './buildingLayout.ts';
import { buildNavGraph, findNavPath, findNodesByKind } from './navGraph.ts';

describe('Multi-floor Building Layout & NavGraph', () => {
  it('builds the 6-floor cutaway tower + rooftop sky garden and auto-scales when repos exceed capacity', () => {
    const base = buildTowerFloors(12);
    expect(base.map((f) => f.id)).toEqual(['commons', 'rec', 'studio', 'ops', 'lab', 'bridge', 'rooftop']);
    expect(base[base.length - 1].id).toBe('rooftop');

    const scaled = buildTowerFloors(28);
    expect(scaled.length).toBeGreaterThan(base.length);
    expect(scaled[scaled.length - 1].id).toBe('rooftop');
    const totalDesks = scaled.reduce((s, f) => s + f.deskSlots.length, 0);
    expect(totalDesks).toBeGreaterThanOrEqual(28);
  });

  it('routes an agent from Floor 05 desk down to Ground Floor coffee bar and Rooftop smoke break', () => {
    const floors = buildTowerFloors(14);
    const graph = buildNavGraph(floors);

    const bridgeDesk = `nav-${floors[5].deskSlots[0].id}`;
    const coffee = findNodesByKind(graph, 'coffee_bar')[0].id;
    const smoke = findNodesByKind(graph, 'smoke_break')[0].id;

    const toCoffee = findNavPath(graph, bridgeDesk, coffee);
    expect(toCoffee.length).toBeGreaterThan(3);
    expect(toCoffee[0].floorIndex).toBe(5);
    expect(toCoffee[toCoffee.length - 1].floorIndex).toBe(0);

    const toRoof = findNavPath(graph, bridgeDesk, smoke);
    expect(toRoof.length).toBeGreaterThan(2);
    expect(toRoof[toRoof.length - 1].floorIndex).toBe(floors.length - 1);
  });

  it('routes agents down the curved multi-floor spiral slide from Floor 02 to Ground Floor', () => {
    const floors = buildTowerFloors(12);
    const graph = buildNavGraph(floors);
    const path = findNavPath(graph, 'f2-slide-entry', 'f0-slide-landing');
    expect(path.some((p) => p.mode === 'slide')).toBe(true);
    expect(path[0].floorIndex).toBe(2);
    expect(path[path.length - 1].floorIndex).toBe(0);

    const top = sampleSpiralSlide(0);
    const bottom = sampleSpiralSlide(1);
    expect(top.y).toBeGreaterThan(bottom.y + 6);
  });

  it('classifies repositories into matching architectural departments', () => {
    expect(classifyRepoDepartment({ name: 'voice-llm-lab', description: 'Local Gemma AI', language: 'Python', topics: ['ml'], stars: 5 })).toBe('lab');
    expect(classifyRepoDepartment({ name: 'edge-gateway-cli', description: 'Go infra proxy', language: 'Go', topics: ['cli'], stars: 10 })).toBe('ops');
    expect(classifyRepoDepartment({ name: 'design-system-ui', description: 'React components', language: 'TypeScript', topics: ['frontend'], stars: 12 })).toBe('studio');
    expect(classifyRepoDepartment({ name: 'careervivid', description: 'Flagship SaaS', language: 'TypeScript', topics: [], stars: 250 })).toBe('bridge');
  });
});
