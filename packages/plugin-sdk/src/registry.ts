import { z } from 'zod';
import { PluginSdkError, violationsFromZodError } from './errors.js';
import {
  DEFAULT_PLUGIN_HOST_COMPATIBILITY,
  PLUGIN_EXTENSION_POINT_DEFINITIONS,
  PluginHostCompatibilitySchema,
  PluginManifestSchema,
  PluginPermissionSchema,
  PluginRegistrationSchema,
  PluginTrustLevelSchema,
} from './schemas.js';
import type {
  PluginCapability,
  PluginHostCompatibility,
  PluginPermission,
  PluginRegistration,
  PluginTrustLevel,
} from './schemas.js';
import { assertPluginCompatibility } from './compatibility.js';

const grantListSchema = z.array(PluginPermissionSchema);

export interface PluginRegistryOptions {
  trustLevel?: PluginTrustLevel;
  grantedPermissions?: readonly PluginPermission[];
}

export interface PluginAuthorization {
  pluginId: string;
  capability: PluginCapability;
  permissions: readonly PluginPermission[];
}

export class PluginRegistry {
  readonly #hostCompatibility: PluginHostCompatibility;
  readonly #registrations = new Map<string, PluginRegistration>();

  constructor(hostCompatibility: unknown = DEFAULT_PLUGIN_HOST_COMPATIBILITY) {
    const parsedHost = PluginHostCompatibilitySchema.safeParse(hostCompatibility);
    if (!parsedHost.success) {
      throw new PluginSdkError(
        'INVALID_HOST_COMPATIBILITY',
        'Host plugin compatibility configuration is invalid.',
        { violations: violationsFromZodError(parsedHost.error) },
      );
    }
    this.#hostCompatibility = parsedHost.data;
  }

  register(manifestInput: unknown, options: PluginRegistryOptions = {}): PluginRegistration {
    const manifestResult = PluginManifestSchema.safeParse(manifestInput);
    if (!manifestResult.success) {
      throw new PluginSdkError('INVALID_MANIFEST', 'Plugin manifest is invalid.', {
        violations: violationsFromZodError(manifestResult.error),
      });
    }
    const manifest = manifestResult.data;
    const pluginId = manifest.pluginId;

    if (this.#registrations.has(pluginId)) {
      throw new PluginSdkError('DUPLICATE_PLUGIN', `Plugin "${pluginId}" is already registered.`, {
        pluginId,
      });
    }

    assertPluginCompatibility(manifest, this.#hostCompatibility);

    const trustResult = PluginTrustLevelSchema.safeParse(options.trustLevel ?? 'untrusted');
    const grantsResult = grantListSchema.safeParse(options.grantedPermissions ?? []);
    if (!trustResult.success || !grantsResult.success) {
      throw new PluginSdkError(
        'INVALID_REGISTRATION_OPTIONS',
        'Plugin trust level or granted permissions are invalid.',
        {
          pluginId,
          violations: [
            ...(trustResult.success ? [] : violationsFromZodError(trustResult.error)),
            ...(grantsResult.success ? [] : violationsFromZodError(grantsResult.error)),
          ],
        },
      );
    }

    const grants = grantsResult.data;
    if (new Set(grants).size !== grants.length) {
      throw new PluginSdkError(
        'INVALID_REGISTRATION_OPTIONS',
        'Granted permissions must not contain duplicates.',
        { pluginId },
      );
    }

    const requestedPermissions = new Set(manifest.requestedPermissions);
    for (const permission of grants) {
      if (!requestedPermissions.has(permission)) {
        throw new PluginSdkError(
          'PERMISSION_NOT_REQUESTED',
          `Permission "${permission}" was not requested by the plugin.`,
          { pluginId },
        );
      }
    }

    const missingRequiredPermissions = manifest.permissionRequests
      .filter((request) => request.required && !grants.includes(request.permission))
      .map((request) => request.permission);
    if (missingRequiredPermissions.length > 0) {
      throw new PluginSdkError(
        'REQUIRED_PERMISSION_NOT_GRANTED',
        'One or more required plugin permissions have not been explicitly granted.',
        {
          pluginId,
          violations: missingRequiredPermissions.map((permission) => ({
            path: ['grantedPermissions'],
            code: 'required_permission_missing',
            message: `Required permission "${permission}" has not been granted.`,
          })),
        },
      );
    }

    const registrationResult = PluginRegistrationSchema.safeParse({
      manifest,
      trustLevel: trustResult.data,
      grantedPermissions: grants,
      lifecycleState: 'validated',
    });
    if (!registrationResult.success) {
      throw new PluginSdkError('INVALID_MANIFEST', 'Plugin registration data is invalid.', {
        pluginId,
        violations: violationsFromZodError(registrationResult.error),
      });
    }

    this.#registrations.set(pluginId, registrationResult.data);
    return PluginRegistrationSchema.parse(registrationResult.data);
  }

  get(pluginId: string): PluginRegistration | undefined {
    const registration = this.#registrations.get(pluginId);
    return registration === undefined ? undefined : PluginRegistrationSchema.parse(registration);
  }

  getRequired(pluginId: string): PluginRegistration {
    const registration = this.get(pluginId);
    if (registration === undefined) {
      throw new PluginSdkError('PLUGIN_NOT_FOUND', 'Requested plugin is not registered.', {
        ...(pluginId.length <= 128 ? { pluginId } : {}),
      });
    }
    return registration;
  }

  list(): PluginRegistration[] {
    return [...this.#registrations.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([, registration]) => PluginRegistrationSchema.parse(registration));
  }
}

export function authorizePluginCapability(
  registrationInput: unknown,
  capability: PluginCapability,
  additionalPermissions: readonly PluginPermission[] = [],
): PluginAuthorization {
  const registrationResult = PluginRegistrationSchema.safeParse(registrationInput);
  if (!registrationResult.success) {
    throw new PluginSdkError('INVALID_MANIFEST', 'Plugin registration data is invalid.', {
      violations: violationsFromZodError(registrationResult.error),
    });
  }
  const registration = registrationResult.data;
  const pluginId = registration.manifest.pluginId;
  if (!registration.manifest.capabilities.includes(capability)) {
    throw new PluginSdkError(
      'CAPABILITY_NOT_DECLARED',
      `Plugin "${pluginId}" did not declare capability "${capability}".`,
      { pluginId },
    );
  }

  const extensionPoint = PLUGIN_EXTENSION_POINT_DEFINITIONS.find(
    (definition) => definition.capability === capability,
  );
  if (extensionPoint === undefined) {
    throw new PluginSdkError('CAPABILITY_NOT_DECLARED', `Capability "${capability}" is unknown.`, {
      pluginId,
    });
  }

  const requiredPermissions = new Set<PluginPermission>([
    ...extensionPoint.requiredPermissions,
    ...additionalPermissions,
  ]);
  const requested = new Set(registration.manifest.requestedPermissions);
  const granted = new Set(registration.grantedPermissions);

  for (const permission of requiredPermissions) {
    if (!requested.has(permission)) {
      throw new PluginSdkError(
        'PERMISSION_NOT_REQUESTED',
        `Permission "${permission}" is required for capability "${capability}" but was not requested.`,
        { pluginId },
      );
    }
    if (!granted.has(permission)) {
      throw new PluginSdkError(
        'PERMISSION_NOT_GRANTED',
        `Permission "${permission}" is required for capability "${capability}" but has not been granted.`,
        { pluginId },
      );
    }
  }

  return {
    pluginId,
    capability,
    permissions: [...requiredPermissions].sort(),
  };
}
