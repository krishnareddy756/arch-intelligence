import type { PluginManifest } from './schemas.js';
import type { PluginExecutionContext } from './context.js';
import type { PluginExtensionHandlers } from './extensions.js';

export type { PluginExecutionContext } from './context.js';

export interface ArchIntelligencePlugin {
  readonly manifest: PluginManifest;
  readonly extensions: PluginExtensionHandlers;
  initialize?(context: PluginExecutionContext): Promise<void>;
  shutdown?(context: PluginExecutionContext): Promise<void>;
}
