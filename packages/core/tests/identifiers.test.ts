import { describe, expect, it } from 'vitest';
import {
  createArchitectureComponentId,
  createArchitectureRelationshipId,
  createDiagramNodeId,
  createFindingId,
  createRepositoryId,
  createSourceFileId,
  createStableId,
  normalizeRepositoryPath,
} from '../src/identifiers.js';

describe('stable identifiers', () => {
  it('is deterministic for the same namespace and canonical identity', () => {
    const first = createStableId('repository', ['https://example.test/team/repo']);
    const second = createStableId('repository', ['https://example.test/team/repo']);

    expect(first).toBe(second);
    expect(first).toMatch(/^repository_[a-f0-9]{64}$/);
    expect(createStableId('source-file', ['https://example.test/team/repo'])).not.toBe(first);
  });

  it('normalizes Windows separators and Unicode paths before hashing', () => {
    expect(normalizeRepositoryPath('.\\src\\cafe\u0301.ts')).toBe('src/café.ts');
    expect(createSourceFileId(createRepositoryId('repo-key'), 'src\\index.ts')).toBe(
      createSourceFileId(createRepositoryId('repo-key'), 'src/index.ts'),
    );
  });

  it('rejects absolute paths, traversal, empty identities, and duplicate set members', () => {
    expect(() => normalizeRepositoryPath('C:\\repo\\src.ts')).toThrow();
    expect(() => normalizeRepositoryPath('../outside.ts')).toThrow();
    expect(() => normalizeRepositoryPath('/repo/src.ts')).toThrow();
    expect(() => createStableId('repository', [])).toThrow();
    expect(() =>
      createDiagramNodeId(createStableId('diagram', ['graph', 'view']), [
        createStableId('architecture-component', ['component']),
        createStableId('architecture-component', ['component']),
      ]),
    ).toThrow();
  });

  it('uses explicit semantic inputs for component, relationship, and finding identities', () => {
    const repositoryId = createRepositoryId('stable-origin-key');
    const firstComponent = createArchitectureComponentId(repositoryId, 'module', 'app.web');
    const secondComponent = createArchitectureComponentId(repositoryId, 'module', 'app.api');
    const relationship = createArchitectureRelationshipId(
      repositoryId,
      firstComponent,
      secondComponent,
      'depends-on',
    );
    const runId = createStableId('analysis-run', ['repository', 'snapshot', 'config', 'run-1']);
    const firstEvidence = createStableId('evidence', ['src/a.ts', 'parser']);
    const secondEvidence = createStableId('evidence', ['src/b.ts', 'parser']);

    expect(
      createFindingId(
        runId,
        'cycle',
        [firstComponent, secondComponent],
        [firstEvidence, secondEvidence],
      ),
    ).toBe(
      createFindingId(
        runId,
        'cycle',
        [secondComponent, firstComponent],
        [secondEvidence, firstEvidence],
      ),
    );
    expect(() =>
      createFindingId(runId, 'cycle', [firstComponent, firstComponent], [firstEvidence]),
    ).toThrow();
    expect(relationship).toMatch(/^architecture-relationship_[a-f0-9]{64}$/);
  });
});
