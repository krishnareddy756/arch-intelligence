import { valid as validSemver, validRange } from 'semver';
import {
  JsonValueSchema,
  PluginMetadataSchema,
  PluginPermissionSchema as ContractPluginPermissionSchema,
} from '@arch-intelligence/contracts';
import { z } from 'zod';

export const PLUGIN_CATEGORIES = Object.freeze([
  'language-analyzer',
  'architecture-discovery',
  'diagram-generator',
  'documentation-generator',
  'security-analyzer',
  'dependency-analyzer',
  'ai-provider',
  'coding-agent-adapter',
] as const);

export const PluginCategorySchema = z.enum(PLUGIN_CATEGORIES);
export type PluginCategory = z.infer<typeof PluginCategorySchema>;

export const PLUGIN_CAPABILITIES = Object.freeze([
  'source.analysis',
  'architecture.discovery',
  'diagram.generate',
  'documentation.generate',
  'security.analysis',
  'dependency.analysis',
  'ai.provider',
  'agent.adapter',
] as const);

export const PluginCapabilitySchema = z.enum(PLUGIN_CAPABILITIES);
export type PluginCapability = z.infer<typeof PluginCapabilitySchema>;

export const PluginPermissionSchema = ContractPluginPermissionSchema;
export type PluginPermission = z.infer<typeof PluginPermissionSchema>;

export const PluginTrustLevelSchema = z.enum(['untrusted', 'community', 'verified', 'built-in']);
export type PluginTrustLevel = z.infer<typeof PluginTrustLevelSchema>;

const semverRangeSchema = z
  .string()
  .trim()
  .min(1)
  .refine((range) => validRange(range) !== null, {
    message: 'Must be a valid semantic-version range.',
  });

export const PluginExtensionPointSchema = z
  .object({
    id: PluginCategorySchema,
    apiVersionRange: semverRangeSchema,
  })
  .strict();
export type PluginExtensionPoint = z.infer<typeof PluginExtensionPointSchema>;

export const PluginPermissionRequestSchema = z
  .object({
    permission: PluginPermissionSchema,
    required: z.boolean(),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();
export type PluginPermissionRequest = z.infer<typeof PluginPermissionRequestSchema>;

const configKeySchema = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,63}$/);
export const PluginConfigurationDataSchema = z.record(configKeySchema, JsonValueSchema);

const stringConfigurationPropertySchema = z
  .object({
    type: z.literal('string'),
    required: z.boolean().default(false),
    secret: z.boolean().default(false),
    minLength: z.number().int().nonnegative().optional(),
    maxLength: z.number().int().nonnegative().optional(),
    defaultValue: z.string().optional(),
  })
  .strict()
  .superRefine((property, context) => {
    if (
      property.minLength !== undefined &&
      property.maxLength !== undefined &&
      property.minLength > property.maxLength
    ) {
      context.addIssue({
        code: 'custom',
        path: ['maxLength'],
        message: 'Maximum length must not be less than minimum length.',
      });
    }
    if (
      property.defaultValue !== undefined &&
      ((property.minLength !== undefined && property.defaultValue.length < property.minLength) ||
        (property.maxLength !== undefined && property.defaultValue.length > property.maxLength))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['defaultValue'],
        message: 'Default value violates the declared string length limits.',
      });
    }
  });

const numberConfigurationPropertySchema = z
  .object({
    type: z.literal('number'),
    required: z.boolean().default(false),
    secret: z.boolean().default(false),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    defaultValue: z.number().optional(),
  })
  .strict()
  .superRefine((property, context) => {
    if (
      property.minimum !== undefined &&
      property.maximum !== undefined &&
      property.minimum > property.maximum
    ) {
      context.addIssue({
        code: 'custom',
        path: ['maximum'],
        message: 'Maximum must not be less than minimum.',
      });
    }
    if (
      property.defaultValue !== undefined &&
      ((property.minimum !== undefined && property.defaultValue < property.minimum) ||
        (property.maximum !== undefined && property.defaultValue > property.maximum))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['defaultValue'],
        message: 'Default value violates the declared numeric limits.',
      });
    }
  });

const booleanConfigurationPropertySchema = z
  .object({
    type: z.literal('boolean'),
    required: z.boolean().default(false),
    secret: z.boolean().default(false),
    defaultValue: z.boolean().optional(),
  })
  .strict();

const enumConfigurationPropertySchema = z
  .object({
    type: z.literal('enum'),
    required: z.boolean().default(false),
    secret: z.boolean().default(false),
    options: z.array(z.string().trim().min(1)).min(1),
    defaultValue: z.string().optional(),
  })
  .strict()
  .superRefine((property, context) => {
    if (new Set(property.options).size !== property.options.length) {
      context.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Enum options must be unique.',
      });
    }
    if (property.defaultValue !== undefined && !property.options.includes(property.defaultValue)) {
      context.addIssue({
        code: 'custom',
        path: ['defaultValue'],
        message: 'Default value must be one of the declared options.',
      });
    }
  });

export const PluginConfigurationPropertySchema = z.discriminatedUnion('type', [
  stringConfigurationPropertySchema,
  numberConfigurationPropertySchema,
  booleanConfigurationPropertySchema,
  enumConfigurationPropertySchema,
]);

export type PluginConfigurationProperty = z.infer<typeof PluginConfigurationPropertySchema>;
export type PluginConfigurationValue = string | number | boolean;

export const PluginConfigurationDefinitionSchema = z
  .object({
    properties: z.record(configKeySchema, PluginConfigurationPropertySchema).default({}),
  })
  .strict();

export type PluginConfigurationDefinition = z.infer<typeof PluginConfigurationDefinitionSchema>;

const capabilityByCategory: Readonly<Record<PluginCategory, PluginCapability>> = {
  'language-analyzer': 'source.analysis',
  'architecture-discovery': 'architecture.discovery',
  'diagram-generator': 'diagram.generate',
  'documentation-generator': 'documentation.generate',
  'security-analyzer': 'security.analysis',
  'dependency-analyzer': 'dependency.analysis',
  'ai-provider': 'ai.provider',
  'coding-agent-adapter': 'agent.adapter',
};
const requiredPermissionsByCategory: Readonly<Record<PluginCategory, readonly PluginPermission[]>> =
  {
    'language-analyzer': Object.freeze(['repository.read'] as const),
    'architecture-discovery': Object.freeze([] as const),
    'diagram-generator': Object.freeze([] as const),
    'documentation-generator': Object.freeze([] as const),
    'security-analyzer': Object.freeze(['repository.read'] as const),
    'dependency-analyzer': Object.freeze(['repository.read'] as const),
    'ai-provider': Object.freeze([] as const),
    'coding-agent-adapter': Object.freeze([] as const),
  };
const supportedCapabilities = new Set<string>(PLUGIN_CAPABILITIES);

export const PluginManifestSchema = PluginMetadataSchema.safeExtend({
  categories: z.array(PluginCategorySchema).min(1),
  extensionPoints: z.array(PluginExtensionPointSchema).min(1),
  permissionRequests: z.array(PluginPermissionRequestSchema),
  configuration: PluginConfigurationDefinitionSchema.default({ properties: {} }),
})
  .strict()
  .superRefine((manifest, context) => {
    if (manifest.pluginId.length > 128) {
      context.addIssue({
        code: 'custom',
        path: ['pluginId'],
        message: 'Plugin identifier must not exceed 128 characters.',
      });
    }

    if (validSemver(manifest.version) === null) {
      context.addIssue({
        code: 'custom',
        path: ['version'],
        message: 'Must be a valid semantic version.',
      });
    }

    if (validRange(manifest.compatibleApiRange) === null) {
      context.addIssue({
        code: 'custom',
        path: ['compatibleApiRange'],
        message: 'Must be a valid semantic-version range.',
      });
    }

    if (new Set(manifest.categories).size !== manifest.categories.length) {
      context.addIssue({
        code: 'custom',
        path: ['categories'],
        message: 'Plugin categories must be unique.',
      });
    }

    manifest.capabilities.forEach((capability, index) => {
      if (!supportedCapabilities.has(capability)) {
        context.addIssue({
          code: 'custom',
          path: ['capabilities', index],
          message: `Capability "${capability}" is not supported by this SDK version.`,
        });
      }
      if (!manifest.categories.some((category) => capabilityByCategory[category] === capability)) {
        context.addIssue({
          code: 'custom',
          path: ['capabilities', index],
          message: `Capability "${capability}" must be backed by a matching plugin category.`,
        });
      }
    });

    const extensionPointIds = new Set(manifest.extensionPoints.map((point) => point.id));
    if (extensionPointIds.size !== manifest.extensionPoints.length) {
      context.addIssue({
        code: 'custom',
        path: ['extensionPoints'],
        message: 'Extension point declarations must be unique.',
      });
    }

    for (const category of manifest.categories) {
      if (!manifest.capabilities.includes(capabilityByCategory[category])) {
        context.addIssue({
          code: 'custom',
          path: ['capabilities'],
          message: `Category "${category}" requires capability "${capabilityByCategory[category]}".`,
        });
      }
      if (!extensionPointIds.has(category)) {
        context.addIssue({
          code: 'custom',
          path: ['extensionPoints'],
          message: `Category "${category}" must declare its matching extension point.`,
        });
      }
      for (const permission of requiredPermissionsByCategory[category]) {
        const request = manifest.permissionRequests.find(
          (permissionRequest) => permissionRequest.permission === permission,
        );
        if (request === undefined || !request.required) {
          context.addIssue({
            code: 'custom',
            path: ['permissionRequests'],
            message: `Category "${category}" requires permission "${permission}" to be declared required.`,
          });
        }
      }
    }

    for (const point of manifest.extensionPoints) {
      if (validRange(point.apiVersionRange) === null) {
        context.addIssue({
          code: 'custom',
          path: ['extensionPoints'],
          message: `Extension point "${point.id}" has an invalid semantic-version range.`,
        });
      }
      if (!manifest.categories.includes(point.id)) {
        context.addIssue({
          code: 'custom',
          path: ['extensionPoints'],
          message: `Extension point "${point.id}" must be included in plugin categories.`,
        });
      }
    }

    const requestedPermissions = [...manifest.requestedPermissions].sort();
    const permissionRequests = manifest.permissionRequests
      .map((request) => request.permission)
      .sort();
    if (
      new Set(permissionRequests).size !== permissionRequests.length ||
      JSON.stringify(requestedPermissions) !== JSON.stringify(permissionRequests)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['permissionRequests'],
        message:
          'Permission requests must uniquely and exactly describe metadata.requestedPermissions.',
      });
    }
  });

export type PluginManifest = z.infer<typeof PluginManifestSchema>;

export const PluginLifecycleStateSchema = z.enum([
  'discovered',
  'validated',
  'awaiting-approval',
  'approved',
  'starting',
  'active',
  'stopping',
  'stopped',
  'failed',
  'disabled',
]);
export type PluginLifecycleState = z.infer<typeof PluginLifecycleStateSchema>;

const lifecycleTransitions = {
  discovered: ['validated', 'failed', 'disabled'],
  validated: ['awaiting-approval', 'approved', 'failed', 'disabled'],
  'awaiting-approval': ['approved', 'failed', 'disabled'],
  approved: ['starting', 'disabled'],
  starting: ['active', 'stopping', 'failed'],
  active: ['stopping', 'failed', 'disabled'],
  stopping: ['stopped', 'failed'],
  stopped: ['starting', 'disabled'],
  failed: ['starting', 'disabled'],
  disabled: [],
} as const satisfies Readonly<Record<PluginLifecycleState, readonly PluginLifecycleState[]>>;

export const PLUGIN_LIFECYCLE_TRANSITIONS: Readonly<
  Record<PluginLifecycleState, readonly PluginLifecycleState[]>
> = Object.freeze({
  discovered: Object.freeze(lifecycleTransitions.discovered),
  validated: Object.freeze(lifecycleTransitions.validated),
  'awaiting-approval': Object.freeze(lifecycleTransitions['awaiting-approval']),
  approved: Object.freeze(lifecycleTransitions.approved),
  starting: Object.freeze(lifecycleTransitions.starting),
  active: Object.freeze(lifecycleTransitions.active),
  stopping: Object.freeze(lifecycleTransitions.stopping),
  stopped: Object.freeze(lifecycleTransitions.stopped),
  failed: Object.freeze(lifecycleTransitions.failed),
  disabled: Object.freeze(lifecycleTransitions.disabled),
});

export const PluginLifecycleEventSchema = z
  .object({
    pluginId: PluginMetadataSchema.shape.pluginId.max(128),
    from: PluginLifecycleStateSchema,
    to: PluginLifecycleStateSchema,
    occurredAt: z.string().datetime({ offset: true }),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((event, context) => {
    if (!PLUGIN_LIFECYCLE_TRANSITIONS[event.from].includes(event.to)) {
      context.addIssue({
        code: 'custom',
        path: ['to'],
        message: `Transition from "${event.from}" to "${event.to}" is not allowed.`,
      });
    }
    if ((event.to === 'failed' || event.to === 'disabled') && event.reason === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['reason'],
        message: `A reason is required when transitioning to "${event.to}".`,
      });
    }
  });

export type PluginLifecycleEvent = z.infer<typeof PluginLifecycleEventSchema>;

export const PluginRegistrationSchema = z
  .object({
    manifest: PluginManifestSchema,
    trustLevel: PluginTrustLevelSchema,
    grantedPermissions: z
      .array(PluginPermissionSchema)
      .refine((permissions) => new Set(permissions).size === permissions.length, {
        message: 'Granted permissions must be unique.',
      }),
    lifecycleState: PluginLifecycleStateSchema,
  })
  .strict()
  .superRefine((registration, context) => {
    const requested = new Set(registration.manifest.requestedPermissions);
    registration.grantedPermissions.forEach((permission, index) => {
      if (!requested.has(permission)) {
        context.addIssue({
          code: 'custom',
          path: ['grantedPermissions', index],
          message: `Permission "${permission}" was not requested by the plugin.`,
        });
      }
    });
    registration.manifest.permissionRequests.forEach((request) => {
      if (request.required && !registration.grantedPermissions.includes(request.permission)) {
        context.addIssue({
          code: 'custom',
          path: ['grantedPermissions'],
          message: `Required permission "${request.permission}" has not been granted.`,
        });
      }
    });
  });

export type PluginRegistration = z.infer<typeof PluginRegistrationSchema>;

const semanticVersionSchema = z.string().refine((version) => validSemver(version) !== null, {
  message: 'Must be a valid semantic version.',
});

export const PluginHostCompatibilitySchema = z
  .object({
    apiVersion: semanticVersionSchema,
    extensionPointVersions: z.partialRecord(PluginCategorySchema, semanticVersionSchema),
  })
  .strict();

export type PluginHostCompatibility = z.infer<typeof PluginHostCompatibilitySchema>;

export const PLUGIN_SDK_API_VERSION = '1.0.0';

const pluginExtensionPointDefinitions = [
  {
    id: 'language-analyzer',
    category: 'language-analyzer',
    capability: 'source.analysis',
    apiVersion: '1.0.0',
    requiredPermissions: ['repository.read'],
  },
  {
    id: 'architecture-discovery',
    category: 'architecture-discovery',
    capability: 'architecture.discovery',
    apiVersion: '1.0.0',
    requiredPermissions: requiredPermissionsByCategory['architecture-discovery'],
  },
  {
    id: 'diagram-generator',
    category: 'diagram-generator',
    capability: 'diagram.generate',
    apiVersion: '1.0.0',
    requiredPermissions: requiredPermissionsByCategory['diagram-generator'],
  },
  {
    id: 'documentation-generator',
    category: 'documentation-generator',
    capability: 'documentation.generate',
    apiVersion: '1.0.0',
    requiredPermissions: requiredPermissionsByCategory['documentation-generator'],
  },
  {
    id: 'security-analyzer',
    category: 'security-analyzer',
    capability: 'security.analysis',
    apiVersion: '1.0.0',
    requiredPermissions: requiredPermissionsByCategory['security-analyzer'],
  },
  {
    id: 'dependency-analyzer',
    category: 'dependency-analyzer',
    capability: 'dependency.analysis',
    apiVersion: '1.0.0',
    requiredPermissions: requiredPermissionsByCategory['dependency-analyzer'],
  },
  {
    id: 'ai-provider',
    category: 'ai-provider',
    capability: 'ai.provider',
    apiVersion: '1.0.0',
    requiredPermissions: requiredPermissionsByCategory['ai-provider'],
  },
  {
    id: 'coding-agent-adapter',
    category: 'coding-agent-adapter',
    capability: 'agent.adapter',
    apiVersion: '1.0.0',
    requiredPermissions: requiredPermissionsByCategory['coding-agent-adapter'],
  },
] as const satisfies readonly {
  id: PluginCategory;
  category: PluginCategory;
  capability: PluginCapability;
  apiVersion: string;
  requiredPermissions: readonly PluginPermission[];
}[];

export const PLUGIN_EXTENSION_POINT_DEFINITIONS = Object.freeze(
  pluginExtensionPointDefinitions.map((definition) =>
    Object.freeze({
      ...definition,
      requiredPermissions: Object.freeze([...definition.requiredPermissions]),
    }),
  ),
);

export const DEFAULT_PLUGIN_HOST_COMPATIBILITY: PluginHostCompatibility = Object.freeze({
  apiVersion: PLUGIN_SDK_API_VERSION,
  extensionPointVersions: Object.freeze({
    'language-analyzer': '1.0.0',
    'architecture-discovery': '1.0.0',
    'diagram-generator': '1.0.0',
    'documentation-generator': '1.0.0',
    'security-analyzer': '1.0.0',
    'dependency-analyzer': '1.0.0',
    'ai-provider': '1.0.0',
    'coding-agent-adapter': '1.0.0',
  }),
});

export function defaultPluginCapability(category: PluginCategory): PluginCapability {
  return capabilityByCategory[category];
}
