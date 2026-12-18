import { PLUGIN_EXTENSION_POINT_DEFINITIONS } from '../src/schemas.js';

interface ManifestFixtureOptions {
  pluginId?: string;
  categories?: readonly string[];
  capabilities?: readonly string[];
  compatibleApiRange?: string;
  extensionApiVersionRanges?: Readonly<Record<string, string>>;
  requestedPermissions?: readonly string[];
  permissionRequests?: readonly {
    permission: string;
    required: boolean;
    reason: string;
  }[];
  configuration?: unknown;
}

export function createManifest(overrides: ManifestFixtureOptions = {}) {
  const categories = overrides.categories ?? ['language-analyzer'];
  const categoryCapabilities = categories.flatMap((category) => {
    const definition = PLUGIN_EXTENSION_POINT_DEFINITIONS.find(
      (point) => point.category === category,
    );
    return definition === undefined ? [] : [definition.capability];
  });
  const defaultPermissions = new Set(
    categories.flatMap((category) => {
      const definition = PLUGIN_EXTENSION_POINT_DEFINITIONS.find(
        (point) => point.category === category,
      );
      return definition?.requiredPermissions ?? [];
    }),
  );
  const permissionRequests =
    overrides.permissionRequests ??
    [...defaultPermissions].map((permission) => ({
      permission,
      required: true,
      reason: 'Read only the data required by this extension.',
    }));

  return {
    manifestVersion: 1,
    pluginId: overrides.pluginId ?? '@example/sample-plugin',
    displayName: 'Sample plugin',
    version: '1.2.3',
    compatibleApiRange: overrides.compatibleApiRange ?? '^1.0.0',
    description: 'A test plugin.',
    capabilities: overrides.capabilities ?? categoryCapabilities,
    requestedPermissions:
      overrides.requestedPermissions ?? permissionRequests.map((request) => request.permission),
    extensions: {},
    categories,
    extensionPoints: categories.map((id) => ({
      id,
      apiVersionRange: overrides.extensionApiVersionRanges?.[id] ?? '^1.0.0',
    })),
    permissionRequests,
    configuration: overrides.configuration ?? { properties: {} },
  };
}

export const repositoryReadPermission = {
  permission: 'repository.read',
  required: true,
  reason: 'Read repository files selected by the user.',
};
