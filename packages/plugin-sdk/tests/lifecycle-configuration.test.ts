import { describe, expect, it } from 'vitest';
import {
  PluginConfigurationDefinitionSchema,
  PluginManifestSchema,
  PluginSdkError,
  PluginSdkErrorSchema,
  transitionPluginLifecycle,
  validatePluginConfiguration,
} from '../src/index.js';
import { createManifest } from './fixtures.js';

function capturePluginError(action: () => unknown): PluginSdkError {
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
  return thrown;
}

describe('plugin lifecycle contracts', () => {
  it('accepts valid lifecycle transitions and requires reasons for failure or disablement', () => {
    const event = transitionPluginLifecycle('@example/sample-plugin', 'validated', 'approved', {
      occurredAt: '2026-12-18T10:00:00.000Z',
    });
    expect(event.to).toBe('approved');

    const invalid = capturePluginError(() =>
      transitionPluginLifecycle('@example/sample-plugin', 'validated', 'active'),
    );
    expect(invalid.code).toBe('INVALID_LIFECYCLE_TRANSITION');

    const missingReason = capturePluginError(() =>
      transitionPluginLifecycle('@example/sample-plugin', 'starting', 'failed'),
    );
    expect(missingReason.violations[0]?.path).toEqual(['reason']);
  });

  it('serializes structured SDK errors without exposing stack details', () => {
    const error = new PluginSdkError('INVALID_CONFIGURATION', 'Configuration is invalid.', {
      pluginId: '@example/sample-plugin',
      violations: [{ path: ['endpoint'], code: 'required', message: 'Required value is missing.' }],
    });
    const serialized = JSON.parse(JSON.stringify(error));

    expect(PluginSdkErrorSchema.parse(serialized)).toMatchObject({
      code: 'INVALID_CONFIGURATION',
      pluginId: '@example/sample-plugin',
    });
    expect(serialized).not.toHaveProperty('stack');
  });
});

describe('plugin configuration', () => {
  const definition = {
    properties: {
      endpoint: {
        type: 'string',
        required: true,
        secret: true,
        minLength: 8,
      },
      retries: {
        type: 'number',
        minimum: 0,
        maximum: 5,
        defaultValue: 3,
      },
      mode: {
        type: 'enum',
        options: ['safe', 'fast'],
        defaultValue: 'safe',
      },
      enabled: {
        type: 'boolean',
        defaultValue: true,
      },
    },
  };

  it('validates typed configuration and applies declared defaults', () => {
    const parsedDefinition = PluginConfigurationDefinitionSchema.parse(definition);
    const configuration = validatePluginConfiguration(parsedDefinition, {
      endpoint: 'https://example.test',
    });

    expect(configuration).toEqual({
      endpoint: 'https://example.test',
      retries: 3,
      mode: 'safe',
      enabled: true,
    });
  });

  it('rejects missing, unknown, and incorrectly typed configuration values', () => {
    const error = capturePluginError(() =>
      validatePluginConfiguration(definition, {
        retries: 'many',
        undocumented: 'value',
      }),
    );

    expect(error.code).toBe('INVALID_CONFIGURATION');
    expect(error.violations.map((violation) => violation.code)).toContain('required');
    expect(error.violations.map((violation) => violation.code)).toContain('unknown_property');
    expect(error.violations.map((violation) => violation.code)).toContain('invalid_value');
  });

  it('rejects inconsistent configuration definitions and invalid manifest configs', () => {
    expect(
      PluginConfigurationDefinitionSchema.safeParse({
        properties: {
          retries: { type: 'number', minimum: 5, maximum: 1 },
        },
      }).success,
    ).toBe(false);
    expect(
      capturePluginError(() =>
        validatePluginConfiguration({ properties: 'invalid' }, {}, '@example/sample-plugin'),
      ).code,
    ).toBe('INVALID_CONFIGURATION_SCHEMA');
    expect(
      PluginManifestSchema.safeParse(
        createManifest({
          configuration: {
            properties: {
              mode: { type: 'enum', options: ['safe', 'safe'] },
            },
          },
        }),
      ).success,
    ).toBe(false);
  });
});
