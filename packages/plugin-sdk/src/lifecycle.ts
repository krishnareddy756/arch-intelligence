import { PluginSdkError, violationsFromZodError } from './errors.js';
import { PluginLifecycleEventSchema } from './schemas.js';
import type { PluginLifecycleEvent, PluginLifecycleState } from './schemas.js';

export function transitionPluginLifecycle(
  pluginId: string,
  from: PluginLifecycleState,
  to: PluginLifecycleState,
  options: { occurredAt?: string; reason?: string } = {},
): PluginLifecycleEvent {
  const eventResult = PluginLifecycleEventSchema.safeParse({
    pluginId,
    from,
    to,
    occurredAt: options.occurredAt ?? new Date().toISOString(),
    ...(options.reason === undefined ? {} : { reason: options.reason }),
  });

  if (!eventResult.success) {
    throw new PluginSdkError(
      'INVALID_LIFECYCLE_TRANSITION',
      'Plugin lifecycle transition is invalid.',
      {
        pluginId,
        violations: violationsFromZodError(eventResult.error),
      },
    );
  }

  return eventResult.data;
}
