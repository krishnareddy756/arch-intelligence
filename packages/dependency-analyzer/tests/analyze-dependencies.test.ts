import { describe, expect, it } from 'vitest';
import { createRepositoryId, createStableId } from '@arch-intelligence/core';
import { analyzeDependencies } from '../src/index.js';

const repositoryId = createRepositoryId('fixture:dependency-graph');
const node = (name: string) => createStableId('architecture-component', [repositoryId, name]);
const evidence = (name: string) => createStableId('evidence', [repositoryId, name]);

describe('dependency graph analysis', () => {
  it('finds strongly connected components and deterministic fan-out/fan-in findings', () => {
    const alpha = node('alpha');
    const beta = node('beta');
    const gamma = node('gamma');
    const evidenceIds = [evidence('alpha-beta'), evidence('beta-alpha'), evidence('alpha-gamma')];
    const graph = {
      nodes: [
        { id: gamma, name: 'Gamma' },
        { id: beta, name: 'Beta' },
        { id: alpha, name: 'Alpha' },
      ],
      edges: [
        { sourceId: alpha, targetId: gamma, evidenceId: evidenceIds[2]! },
        { sourceId: beta, targetId: alpha, evidenceId: evidenceIds[1]! },
        { sourceId: alpha, targetId: beta, evidenceId: evidenceIds[0]! },
      ],
      evidenceIds: new Set(evidenceIds),
    };

    const result = analyzeDependencies(graph, { maxFanOut: 1 });
    expect(result.cycles).toEqual([
      {
        nodeIds: [alpha, beta].sort(),
        evidenceIds: [evidenceIds[0]!, evidenceIds[1]!].sort(),
      },
    ]);
    expect(result.findings.map((finding) => finding.ruleId)).toContain(
      'dependency.circular-dependency',
    );
    expect(result.findings).toContainEqual(
      expect.objectContaining({
        ruleId: 'dependency.high-fan-out',
        subjectIds: [alpha],
        metric: 2,
        threshold: 1,
      }),
    );
    expect(analyzeDependencies(graph, { maxFanOut: 1 })).toEqual(result);
  });

  it('skips dangling edges and missing evidence instead of fabricating graph nodes', () => {
    const alpha = node('alpha');
    const unknown = node('unknown');
    const validEvidence = evidence('valid');
    const result = analyzeDependencies({
      nodes: [{ id: alpha, name: 'Alpha' }],
      edges: [
        { sourceId: alpha, targetId: unknown, evidenceId: validEvidence },
        { sourceId: alpha, targetId: alpha, evidenceId: evidence('missing') },
      ],
      evidenceIds: new Set([validEvidence]),
    });

    expect(result.cycles).toHaveLength(0);
    expect(result.diagnostics.map((item) => item.code)).toEqual([
      'DANGLING_EDGE',
      'MISSING_EVIDENCE',
    ]);
  });

  it('treats a self-edge as a dependency cycle', () => {
    const alpha = node('self');
    const evidenceId = evidence('self-edge');
    const result = analyzeDependencies({
      nodes: [{ id: alpha, name: 'Self' }],
      edges: [{ sourceId: alpha, targetId: alpha, evidenceId }],
      evidenceIds: new Set([evidenceId]),
    });

    expect(result.cycles).toEqual([{ nodeIds: [alpha], evidenceIds: [evidenceId] }]);
  });

  it('rejects invalid coupling thresholds', () => {
    expect(() =>
      analyzeDependencies({ nodes: [], edges: [], evidenceIds: new Set() }, { maxFanOut: 0 }),
    ).toThrow(/maxFanOut/);
  });
});
