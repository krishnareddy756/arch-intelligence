import { describe, expect, it } from 'vitest';
import {
  authorizePluginCapability,
  checkPluginCompatibility,
  DEFAULT_PLUGIN_HOST_COMPATIBILITY,
  PluginManifestSchema,
  PluginRegistry,
  PluginSdkError,
  PLUGIN_CAPABILITIES,
  PLUGIN_CATEGORIES,
  PLUGIN_EXTENSION_POINT_DEFINITIONS,
  PLUGIN_LIFECYCLE_TRANSITIONS,
} from '../src/index.js';
import { createManifest, repositoryReadPermission } from './fixtures.js';

function expectPluginError(action: () => unknown, code: string): PluginSdkError {
  let thrown: unknown;
  try {
    action();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(PluginSdkError);
  if (!(thrown instanceof PluginSdkError)) {
    throw new Error('Expected a PluginSdkError.');
  }
  expect(thrown.code).toBe(code);
  return thrown;
}

describe('plugin manifests', () => {
  it('accepts all supported plugin categories and derives metadata defaults', () => {
    const manifest = PluginManifestSchema.parse(createManifest({ categories: PLUGIN_CATEGORIES }));

    expect(manifest.categories).toEqual(PLUGIN_CATEGORIES);
    expect(manifest.configuration.properties).toEqual({});
    expect(manifest.extensions).toEqual({});
    expect(Object.isFrozen(PLUGIN_CATEGORIES)).toBe(true);
    expect(Object.isFrozen(PLUGIN_CAPABILITIES)).toBe(true);
    expect(Object.isFrozen(PLUGIN_EXTENSION_POINT_DEFINITIONS)).toBe(true);
    expect(Object.isFrozen(PLUGIN_EXTENSION_POINT_DEFINITIONS[0]?.requiredPermissions)).toBe(true);
    expect(Object.isFrozen(PLUGIN_LIFECYCLE_TRANSITIONS)).toBe(true);
    expect(Object.isFrozen(PLUGIN_LIFECYCLE_TRANSITIONS.validated)).toBe(true);
    expect(Object.isFrozen(DEFAULT_PLUGIN_HOST_COMPATIBILITY)).toBe(true);
    expect(Object.isFrozen(DEFAULT_PLUGIN_HOST_COMPATIBILITY.extensionPointVersions)).toBe(true);
  });

  it('rejects unsupported capabilities, mismatched extension points, and permission declarations', () => {
    expect(PluginManifestSchema.safeParse(createManifest({ capabilities: [] })).success).toBe(
      false,
    );
    expect(PluginManifestSchema.safeParse(createManifest({ permissionRequests: [] })).success).toBe(
      false,
    );

    expect(
      PluginManifestSchema.safeParse({
        ...createManifest(),
        capabilities: ['source.analysis', 'ai.provider'],
      }).success,
    ).toBe(false);
    expect(
      PluginManifestSchema.safeParse({
        ...createManifest(),
        capabilities: ['undeclared.capability'],
      }).success,
    ).toBe(false);
    expect(
      PluginManifestSchema.safeParse({
        ...createManifest(),
        extensionPoints: [],
      }).success,
    ).toBe(false);
    expect(
      PluginManifestSchema.safeParse({
        ...createManifest({
          permissionRequests: [repositoryReadPermission],
        }),
        requestedPermissions: [],
      }).success,
    ).toBe(false);
    expect(
      PluginManifestSchema.safeParse(
        createManifest({
          requestedPermissions: ['admin.access'],
          permissionRequests: [
            { permission: 'admin.access', required: true, reason: 'Test invalid permission.' },
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      PluginManifestSchema.safeParse(createManifest({ compatibleApiRange: 'not-a-semver-range' }))
        .success,
    ).toBe(false);
    expect(
      PluginManifestSchema.safeParse({ ...createManifest(), version: '1.2.3-a..b' }).success,
    ).toBe(false);
    expect(
      PluginManifestSchema.safeParse(createManifest({ pluginId: `@example/${'a'.repeat(130)}` }))
        .success,
    ).toBe(false);
  });
});

describe('plugin compatibility and registration', () => {
  it('checks host and extension-point SemVer ranges', () => {
    const manifest = createManifest();
    expect(checkPluginCompatibility(manifest).compatible).toBe(true);

    const report = checkPluginCompatibility(manifest, {
      apiVersion: '2.0.0',
      extensionPointVersions: { 'language-analyzer': '2.0.0' },
    });
    expect(report.compatible).toBe(false);
    expect(report.issues.map((issue) => issue.kind)).toEqual([
      'api-version',
      'extension-point-version',
    ]);
  });

  it('registers metadata only, records host trust/grants, and returns defensive copies', () => {
    const registry = new PluginRegistry();
    const registration = registry.register(
      createManifest({ permissionRequests: [repositoryReadPermission] }),
      { trustLevel: 'community', grantedPermissions: ['repository.read'] },
    );

    expect(registration.lifecycleState).toBe('validated');
    expect(registration.trustLevel).toBe('community');
    expect(registry.getRequired('@example/sample-plugin').grantedPermissions).toEqual([
      'repository.read',
    ]);

    registration.manifest.displayName = 'Changed outside registry';
    expect(registry.getRequired('@example/sample-plugin').manifest.displayName).toBe(
      'Sample plugin',
    );
  });

  it('rejects duplicate plugin identities and reports missing registrations', () => {
    const registry = new PluginRegistry();
    const manifest = createManifest();
    const registration = registry.register(manifest, {
      grantedPermissions: ['repository.read'],
    });

    expect(registration.trustLevel).toBe('untrusted');
    expectPluginError(
      () => registry.register(manifest, { grantedPermissions: ['repository.read'] }),
      'DUPLICATE_PLUGIN',
    );
    expectPluginError(() => registry.getRequired('@example/missing'), 'PLUGIN_NOT_FOUND');
    expectPluginError(
      () => registry.register({ ...manifest, trustLevel: 'verified' }),
      'INVALID_MANIFEST',
    );
  });

  it('requires explicit grants and rejects grants the manifest did not request', () => {
    const registry = new PluginRegistry();
    const manifest = createManifest({ permissionRequests: [repositoryReadPermission] });

    expectPluginError(() => registry.register(manifest), 'REQUIRED_PERMISSION_NOT_GRANTED');
    expectPluginError(
      () =>
        registry.register(manifest, {
          grantedPermissions: ['network.request'],
        }),
      'PERMISSION_NOT_REQUESTED',
    );
  });

  it('authorizes declared capabilities only when their required permissions are granted', () => {
    const registry = new PluginRegistry();
    const manifest = createManifest({ permissionRequests: [repositoryReadPermission] });
    const registration = registry.register(manifest, {
      grantedPermissions: ['repository.read'],
    });

    expect(authorizePluginCapability(registration, 'source.analysis')).toEqual({
      pluginId: '@example/sample-plugin',
      capability: 'source.analysis',
      permissions: ['repository.read'],
    });
    expectPluginError(
      () => authorizePluginCapability(registration, 'ai.provider'),
      'CAPABILITY_NOT_DECLARED',
    );
    expectPluginError(
      () => authorizePluginCapability(registration, 'source.analysis', ['network.request']),
      'PERMISSION_NOT_REQUESTED',
    );

    const optionalNetworkManifest = createManifest({
      pluginId: '@example/optional-network',
      permissionRequests: [
        repositoryReadPermission,
        { permission: 'network.request', required: false, reason: 'Optional remote lookup.' },
      ],
    });
    const optionalRegistration = registry.register(optionalNetworkManifest, {
      grantedPermissions: ['repository.read'],
    });
    expectPluginError(
      () => authorizePluginCapability(optionalRegistration, 'source.analysis', ['network.request']),
      'PERMISSION_NOT_GRANTED',
    );
  });
});
