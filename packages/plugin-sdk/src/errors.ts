import { z } from 'zod';

export const PluginSdkErrorCodeSchema = z.enum([
  'INVALID_MANIFEST',
  'INVALID_HOST_COMPATIBILITY',
  'INCOMPATIBLE_PLUGIN',
  'DUPLICATE_PLUGIN',
  'PLUGIN_NOT_FOUND',
  'INVALID_REGISTRATION_OPTIONS',
  'INVALID_CONFIGURATION_SCHEMA',
  'INVALID_CONFIGURATION',
  'REQUIRED_PERMISSION_NOT_GRANTED',
  'PERMISSION_NOT_REQUESTED',
  'PERMISSION_NOT_GRANTED',
  'CAPABILITY_NOT_DECLARED',
  'INVALID_LIFECYCLE_TRANSITION',
]);

export const PluginErrorViolationSchema = z
  .object({
    path: z.array(z.union([z.string(), z.number().int().nonnegative()])),
    code: z.string().min(1),
    message: z.string().min(1).max(500),
  })
  .strict();

export const PluginSdkErrorSchema = z
  .object({
    code: PluginSdkErrorCodeSchema,
    message: z.string().min(1).max(1000),
    pluginId: z.string().optional(),
    violations: z.array(PluginErrorViolationSchema).default([]),
  })
  .strict();

export type PluginSdkErrorCode = z.infer<typeof PluginSdkErrorCodeSchema>;
export type PluginErrorViolation = z.infer<typeof PluginErrorViolationSchema>;
export type PluginSdkErrorShape = z.infer<typeof PluginSdkErrorSchema>;

export interface PluginSdkErrorOptions {
  pluginId?: string;
  violations?: readonly PluginErrorViolation[];
}

export class PluginSdkError extends Error {
  readonly code: PluginSdkErrorCode;
  readonly pluginId: string | undefined;
  readonly violations: readonly PluginErrorViolation[];

  constructor(code: PluginSdkErrorCode, message: string, options: PluginSdkErrorOptions = {}) {
    super(message);
    this.name = 'PluginSdkError';
    this.code = code;
    this.pluginId = options.pluginId;
    this.violations = options.violations ?? [];
  }

  toJSON(): PluginSdkErrorShape {
    return PluginSdkErrorSchema.parse({
      code: this.code,
      message: this.message,
      ...(this.pluginId === undefined ? {} : { pluginId: this.pluginId }),
      violations: this.violations,
    });
  }
}

export function violationsFromZodError(error: z.ZodError): PluginErrorViolation[] {
  return error.issues.map((issue) => ({
    path: issue.path.map((part) => (typeof part === 'symbol' ? String(part) : part)),
    code: issue.code,
    message: issue.message,
  }));
}
