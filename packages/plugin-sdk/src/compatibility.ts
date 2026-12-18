import { satisfies } from 'semver';
import { PluginSdkError, violationsFromZodError } from './errors.js';
import {
  DEFAULT_PLUGIN_HOST_COMPATIBILITY,
  PluginHostCompatibilitySchema,
  PluginManifestSchema,
} from './schemas.js';
import type { PluginHostCompatibility, PluginManifest } from './schemas.js';

export type PluginCompatibilityIssue =
  | {
      kind: 'api-version';
      requestedRange: string;
      hostVersion: string;
    }
  | {
      kind: 'unsupported-extension-point';
      extensionPointId: string;
      requestedRange: string;
    }
  | {
      kind: 'extension-point-version';
      extensionPointId: string;
      requestedRange: string;
      hostVersion: string;
    };

export interface PluginCompatibilityReport {
  compatible: boolean;
  issues: PluginCompatibilityIssue[];
}

export function checkPluginCompatibility(
  manifestInput: unknown,
  hostInput: unknown = DEFAULT_PLUGIN_HOST_COMPATIBILITY,
): PluginCompatibilityReport {
  const manifestResult = PluginManifestSchema.safeParse(manifestInput);
  if (!manifestResult.success) {
    throw new PluginSdkError('INVALID_MANIFEST', 'Plugin manifest is invalid.', {
      violations: violationsFromZodError(manifestResult.error),
    });
  }
  const hostResult = PluginHostCompatibilitySchema.safeParse(hostInput);
  if (!hostResult.success) {
    throw new PluginSdkError(
      'INVALID_HOST_COMPATIBILITY',
      'Host plugin compatibility configuration is invalid.',
      { violations: violationsFromZodError(hostResult.error) },
    );
  }

  const manifest: PluginManifest = manifestResult.data;
  const host: PluginHostCompatibility = hostResult.data;
  const issues: PluginCompatibilityIssue[] = [];

  if (!satisfies(host.apiVersion, manifest.compatibleApiRange)) {
    issues.push({
      kind: 'api-version',
      requestedRange: manifest.compatibleApiRange,
      hostVersion: host.apiVersion,
    });
  }

  for (const point of manifest.extensionPoints) {
    const hostVersion = host.extensionPointVersions[point.id];
    if (hostVersion === undefined) {
      issues.push({
        kind: 'unsupported-extension-point',
        extensionPointId: point.id,
        requestedRange: point.apiVersionRange,
      });
    } else if (!satisfies(hostVersion, point.apiVersionRange)) {
      issues.push({
        kind: 'extension-point-version',
        extensionPointId: point.id,
        requestedRange: point.apiVersionRange,
        hostVersion,
      });
    }
  }

  return { compatible: issues.length === 0, issues };
}

export function assertPluginCompatibility(
  manifest: PluginManifest,
  host: PluginHostCompatibility = DEFAULT_PLUGIN_HOST_COMPATIBILITY,
): void {
  const report = checkPluginCompatibility(manifest, host);
  if (!report.compatible) {
    throw new PluginSdkError(
      'INCOMPATIBLE_PLUGIN',
      'Plugin API or extension point versions are incompatible with this host.',
      {
        pluginId: manifest.pluginId,
        violations: report.issues.map((issue) => ({
          path:
            issue.kind === 'api-version'
              ? ['compatibleApiRange']
              : ['extensionPoints', issue.extensionPointId],
          code: issue.kind,
          message:
            issue.kind === 'unsupported-extension-point'
              ? `Host does not support extension point "${issue.extensionPointId}".`
              : `Host version "${issue.hostVersion}" does not satisfy "${issue.requestedRange}".`,
        })),
      },
    );
  }
}
