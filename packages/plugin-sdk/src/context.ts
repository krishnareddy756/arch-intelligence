import type { PluginCapability, PluginConfigurationValue, PluginPermission } from './schemas.js';

export interface PluginExecutionContext {
  readonly pluginId: string;
  readonly apiVersion: string;
  readonly grantedCapabilities: readonly PluginCapability[];
  readonly grantedPermissions: readonly PluginPermission[];
  readonly configuration: Readonly<Record<string, PluginConfigurationValue>>;
}
