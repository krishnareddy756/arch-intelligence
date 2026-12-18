import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeRepository } from '@arch-intelligence/code-analyzer';
import { ArchitectureGraphSchema } from '@arch-intelligence/contracts';
import { createRepositoryId } from '@arch-intelligence/core';
import { createNameSuffixRule, discoverArchitecture } from '../src/index.js';

const temporaryRoots: string[] = [];

async function createRepository(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'arch-intelligence-discovery-'));
  temporaryRoots.push(root);
  return root;
}

async function writeSource(root: string, relativePath: string, source: string): Promise<void> {
  const absolutePath = path.join(root, ...relativePath.split('/'));
  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, source);
}

afterEach(async () => {
  const roots = temporaryRoots.splice(0, temporaryRoots.length);
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

describe('architecture discovery', () => {
  it('discovers Spring services, role components, imports, and external integrations with evidence', async () => {
    const root = await createRepository();
    await writeSource(
      root,
      'java/com/acme/orders/OrdersApplication.java',
      `package com.acme.orders;
import org.springframework.boot.autoconfigure.SpringBootApplication;
@SpringBootApplication
public class OrdersApplication {}`,
    );
    await writeSource(
      root,
      'java/com/acme/orders/controllers/OrdersController.java',
      `package com.acme.orders.controllers;
import com.acme.orders.services.OrdersService;
public class OrdersController { private OrdersService service; }`,
    );
    await writeSource(
      root,
      'java/com/acme/orders/services/OrdersService.java',
      `package com.acme.orders.services;
import com.acme.orders.repositories.OrdersRepository;
public class OrdersService { private OrdersRepository repository; }`,
    );
    await writeSource(
      root,
      'java/com/acme/orders/repositories/OrdersRepository.java',
      `package com.acme.orders.repositories;
public class OrdersRepository {}`,
    );
    await writeSource(
      root,
      'typescript/src/controllers/ordersController.ts',
      `import { OrdersService } from '../services/ordersService.js';
export class OrdersController { constructor(private service: OrdersService) {} }`,
    );
    await writeSource(
      root,
      'typescript/src/services/ordersService.ts',
      `import { OrdersRepository } from '../repositories/ordersRepository.js';
export class OrdersService { constructor(private repository: OrdersRepository) {} }`,
    );
    await writeSource(
      root,
      'typescript/src/repositories/ordersRepository.ts',
      'export class OrdersRepository {}',
    );
    await writeSource(
      root,
      'python/app/controllers/orders_controller.py',
      `from ..services.orders_service import OrdersService
class OrdersController:
    service: OrdersService`,
    );
    await writeSource(
      root,
      'python/app/services/orders_service.py',
      `from ..repositories.orders_repository import OrdersRepository
class OrdersService:
    repository: OrdersRepository`,
    );
    await writeSource(
      root,
      'python/app/repositories/orders_repository.py',
      'class OrdersRepository:\n    pass',
    );

    const repositoryId = createRepositoryId('fixture:stage-six-multilanguage');
    const analysis = await analyzeRepository(root, { repositoryId });
    const result = discoverArchitecture(analysis, {
      generatedAt: '2026-12-18T12:00:00.000Z',
    });
    const componentKinds = result.graph.components.map((component) => component.kind);

    expect(new Set(result.graph.sourceFiles.map((file) => file.languageId))).toEqual(
      new Set(['java', 'typescript', 'python']),
    );
    expect(componentKinds).toContain('package');
    expect(componentKinds).toContain('module');
    expect(componentKinds).toContain('service');
    expect(componentKinds).toContain('controller');
    expect(componentKinds).toContain('repository');
    expect(componentKinds).toContain('external-integration');
    expect(
      result.graph.components.some(
        (component) =>
          component.name === 'OrdersApplication' &&
          component.kind === 'service' &&
          component.tags.includes('spring-boot'),
      ),
    ).toBe(true);
    expect(result.graph.relationships.length).toBeGreaterThan(0);
    expect(ArchitectureGraphSchema.safeParse(result.graph).success).toBe(true);
    expect(
      result.graph.relationships.every(
        (relationship) =>
          relationship.provenance.kind === 'inferred' &&
          relationship.provenance.confidence !== undefined &&
          relationship.provenance.evidenceIds.every((evidenceId) =>
            result.evidence.some(
              (item) =>
                item.id === evidenceId &&
                (item.locator.kind === 'source-range' || item.locator.kind === 'source-file'),
            ),
          ),
      ),
    ).toBe(true);
    expect(result.diagnostics.some((diagnostic) => diagnostic.severity === 'error')).toBe(false);
  });

  it('detects dependency cycles and configurable high coupling findings', async () => {
    const root = await createRepository();
    await writeSource(
      root,
      'src/services/alphaService.ts',
      `import { BetaService } from './betaService.js';
import { GammaRepository } from '../repositories/gammaRepository.js';
export class AlphaService { beta?: BetaService; gamma?: GammaRepository; }`,
    );
    await writeSource(
      root,
      'src/services/betaService.ts',
      `import { AlphaService } from './alphaService.js';
export class BetaService { alpha?: AlphaService; }`,
    );
    await writeSource(
      root,
      'src/repositories/gammaRepository.ts',
      'export class GammaRepository {}',
    );

    const analysis = await analyzeRepository(root, {
      repositoryId: createRepositoryId('fixture:cycle-and-coupling'),
    });
    const result = discoverArchitecture(analysis, {
      generatedAt: '2026-12-18T12:00:00.000Z',
      dependencyAnalysis: { maxFanOut: 1 },
    });

    expect(result.dependencyAnalysis.cycles).toHaveLength(1);
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: 'dependency.circular-dependency', severity: 'high' }),
        expect.objectContaining({ ruleId: 'dependency.high-fan-out', severity: 'medium' }),
      ]),
    );
    expect(
      result.findings.every((finding) =>
        finding.evidenceIds.every((id) => result.evidence.some((item) => item.id === id)),
      ),
    ).toBe(true);
  });

  it('produces deterministic graph, findings, provenance, and analysis run for a fixed snapshot', async () => {
    const root = await createRepository();
    await writeSource(
      root,
      'src/services/paymentService.ts',
      `import { PaymentRepository } from '../repositories/paymentRepository.js';
export class PaymentService { repository?: PaymentRepository; }`,
    );
    await writeSource(
      root,
      'src/repositories/paymentRepository.ts',
      'export class PaymentRepository {}',
    );
    const analysis = await analyzeRepository(root, {
      repositoryId: createRepositoryId('fixture:determinism'),
    });
    const options = { generatedAt: '2026-12-18T12:00:00.000Z' };

    expect(discoverArchitecture(analysis, options)).toEqual(
      discoverArchitecture(analysis, options),
    );
  });

  it('skips incomplete evidence and supports additive configurable detection rules', async () => {
    const root = await createRepository();
    await writeSource(root, 'src/domain/ledger.ts', 'export class Ledger {}');
    const analysis = await analyzeRepository(root, {
      repositoryId: createRepositoryId('fixture:incomplete'),
    });
    const configured = discoverArchitecture(analysis, {
      detectionRules: [createNameSuffixRule('custom.ledger-rule', 'repository', ['Ledger'], 0.6)],
      generatedAt: '2026-12-18T12:00:00.000Z',
    });
    const incomplete = {
      ...analysis,
      evidence: [],
    };
    const result = discoverArchitecture(incomplete, {
      detectionRules: [
        createNameSuffixRule('custom.ledger-rule', 'repository', ['Ledger'], 0.6),
        {
          id: 'custom.missing-evidence',
          detect: (current) =>
            current.sourceFiles.map((file) => ({
              identity: `missing:${file.path}`,
              kind: 'service',
              name: 'Unsupported detection',
              sourceFileIds: [file.id],
              symbolIds: [],
              evidenceIds: [],
              confidence: 0.5,
            })),
        },
      ],
      generatedAt: '2026-12-18T12:00:00.000Z',
    });

    expect(configured.graph.components.some((component) => component.name === 'Ledger')).toBe(true);
    expect(result.diagnostics.map((item) => item.code)).toContain('INVALID_SYMBOL');
    expect(result.diagnostics.map((item) => item.code)).toContain('INVALID_COMPONENT_DETECTION');
    expect(result.graph.components).toHaveLength(0);
    expect(result.graph.sourceFiles).toHaveLength(1);
  });

  it('rejects duplicate configurable rule IDs', () => {
    const repositoryId = createRepositoryId('fixture:duplicate-rules');
    const emptyAnalysis = {
      repositoryId,
      sourceFiles: [],
      symbols: [],
      evidence: [],
      dependencies: [],
      exports: [],
      diagnostics: [],
      metrics: {
        filesDiscovered: 0,
        filesAnalyzed: 0,
        filesReused: 0,
        filesUnsupported: 0,
        pathsSkipped: 0,
        filesFailed: 0,
        symbolsDiscovered: 0,
        dependenciesDiscovered: 0,
        exportsDiscovered: 0,
        bytesRead: 0,
        elapsedMs: 0,
      },
      cache: { schemaVersion: 1 as const, analyzerVersion: 'test', files: {} },
    };
    const rule = createNameSuffixRule('custom.component', 'service', ['Service']);
    expect(() =>
      discoverArchitecture(emptyAnalysis, {
        detectionRules: [rule, rule],
      }),
    ).toThrow(/Duplicate architecture detection rule/);
  });
});
