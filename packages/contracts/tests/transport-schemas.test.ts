import { describe, expect, it } from 'vitest';
import {
  AnalyzeRepositoryRequestSchema,
  AnalyzeRepositoryResponseSchema,
  CONTRACT_VERSION,
  ContractErrorResponseSchema,
  GetArchitectureGraphResponseSchema,
} from '../src/index.js';
import { createGraphFixture, fixtureIds } from './fixtures.js';

describe('transport contracts', () => {
  it('accepts local and GitHub repository requests with versioned envelopes', () => {
    const localRequest = {
      contractVersion: CONTRACT_VERSION,
      repository: { kind: 'local', rootPath: 'C:\\work\\repo' },
    };
    const githubRequest = {
      contractVersion: CONTRACT_VERSION,
      repository: { kind: 'github', owner: 'example', repository: 'sample', ref: 'main' },
      options: { languages: ['typescript', 'python'] },
    };

    expect(AnalyzeRepositoryRequestSchema.parse(localRequest).options.excludePaths).toEqual([]);
    expect(AnalyzeRepositoryRequestSchema.safeParse(githubRequest).success).toBe(true);
    expect(
      AnalyzeRepositoryRequestSchema.safeParse({
        ...localRequest,
        repository: {
          kind: 'local',
          rootPath: 'C:\\work\\repo',
          accessToken: 'must-not-be-part-of-the-contract',
        },
      }).success,
    ).toBe(false);
  });

  it('validates analysis responses and requires a graph for completed runs', () => {
    const response = {
      contractVersion: CONTRACT_VERSION,
      analysisRun: {
        id: fixtureIds.run,
        repositoryId: fixtureIds.repository,
        status: 'completed',
        startedAt: '2026-12-18T10:00:00.000Z',
        finishedAt: '2026-12-18T10:01:00.000Z',
        diagnosticCount: 0,
      },
      graphId: fixtureIds.graph,
    };

    expect(AnalyzeRepositoryResponseSchema.safeParse(response).success).toBe(true);
    expect(
      AnalyzeRepositoryResponseSchema.safeParse({
        ...response,
        graphId: undefined,
      }).success,
    ).toBe(false);
    expect(
      AnalyzeRepositoryResponseSchema.safeParse({
        ...response,
        contractVersion: 2,
      }).success,
    ).toBe(false);
    expect(
      AnalyzeRepositoryResponseSchema.safeParse({
        ...response,
        analysisRun: {
          ...response.analysisRun,
          startedAt: '2026-12-18T10:00:00.000+02:00',
          finishedAt: '2026-12-18T09:30:00.000+01:00',
        },
      }).success,
    ).toBe(true);
  });

  it('serializes a graph in a versioned response envelope', () => {
    const response = {
      contractVersion: CONTRACT_VERSION,
      graph: createGraphFixture(),
    };
    const restored = GetArchitectureGraphResponseSchema.parse(JSON.parse(JSON.stringify(response)));

    expect(restored.graph.id).toBe(fixtureIds.graph);
    expect(restored.graph.relationships).toHaveLength(1);
  });

  it('validates safe structured errors and field violations', () => {
    const response = {
      contractVersion: CONTRACT_VERSION,
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'A repository path is invalid.',
        retryable: false,
        violations: [
          { path: ['repository', 'rootPath'], code: 'invalid_path', message: 'Invalid.' },
        ],
      },
    };

    expect(ContractErrorResponseSchema.safeParse(response).success).toBe(true);
    expect(
      ContractErrorResponseSchema.safeParse({
        ...response,
        error: { ...response.error, code: 'UNKNOWN_ERROR' },
      }).success,
    ).toBe(false);
  });
});
