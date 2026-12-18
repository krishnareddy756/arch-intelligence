import { PluginConfigurationDataSchema, PluginConfigurationDefinitionSchema } from './schemas.js';
import type {
  PluginConfigurationDefinition,
  PluginConfigurationProperty,
  PluginConfigurationValue,
} from './schemas.js';
import { PluginSdkError, violationsFromZodError } from './errors.js';

function validateValue(
  property: PluginConfigurationProperty,
  value: unknown,
): { valid: true; value: PluginConfigurationValue } | { valid: false; message: string } {
  switch (property.type) {
    case 'string':
      if (typeof value !== 'string') {
        return { valid: false, message: 'Must be a string.' };
      }
      if (property.minLength !== undefined && value.length < property.minLength) {
        return {
          valid: false,
          message: `Must contain at least ${property.minLength} characters.`,
        };
      }
      if (property.maxLength !== undefined && value.length > property.maxLength) {
        return {
          valid: false,
          message: `Must contain no more than ${property.maxLength} characters.`,
        };
      }
      return { valid: true, value };
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { valid: false, message: 'Must be a finite number.' };
      }
      if (property.minimum !== undefined && value < property.minimum) {
        return { valid: false, message: `Must be at least ${property.minimum}.` };
      }
      if (property.maximum !== undefined && value > property.maximum) {
        return { valid: false, message: `Must be no more than ${property.maximum}.` };
      }
      return { valid: true, value };
    case 'boolean':
      return typeof value === 'boolean'
        ? { valid: true, value }
        : { valid: false, message: 'Must be a boolean.' };
    case 'enum':
      return typeof value === 'string' && property.options.includes(value)
        ? { valid: true, value }
        : { valid: false, message: 'Must match one of the declared options.' };
  }
}

export function validatePluginConfiguration(
  definitionInput: unknown,
  configurationInput: unknown,
  pluginId?: string,
): Readonly<Record<string, PluginConfigurationValue>> {
  const definitionResult = PluginConfigurationDefinitionSchema.safeParse(definitionInput);
  if (!definitionResult.success) {
    throw new PluginSdkError(
      'INVALID_CONFIGURATION_SCHEMA',
      'Plugin configuration definition is invalid.',
      {
        ...(pluginId === undefined ? {} : { pluginId }),
        violations: violationsFromZodError(definitionResult.error),
      },
    );
  }

  const configurationResult = PluginConfigurationDataSchema.safeParse(
    configurationInput === undefined ? {} : configurationInput,
  );
  if (!configurationResult.success) {
    throw new PluginSdkError(
      'INVALID_CONFIGURATION',
      'Plugin configuration must be a JSON object with valid property names.',
      {
        ...(pluginId === undefined ? {} : { pluginId }),
        violations: violationsFromZodError(configurationResult.error),
      },
    );
  }

  const definition: PluginConfigurationDefinition = definitionResult.data;
  const supplied = configurationResult.data;
  const output: Record<string, PluginConfigurationValue> = {};
  const violations: Array<{ path: (string | number)[]; code: string; message: string }> = [];

  for (const key of Object.keys(supplied)) {
    if (!Object.hasOwn(definition.properties, key)) {
      violations.push({
        path: [key],
        code: 'unknown_property',
        message: 'Configuration property is not declared by the plugin.',
      });
    }
  }

  for (const [key, property] of Object.entries(definition.properties)) {
    const hasSuppliedValue = Object.hasOwn(supplied, key);
    const value = hasSuppliedValue ? supplied[key] : property.defaultValue;

    if (value === undefined) {
      if (property.required) {
        violations.push({
          path: [key],
          code: 'required',
          message: 'Required configuration property is missing.',
        });
      }
      continue;
    }

    const result = validateValue(property, value);
    if (!result.valid) {
      violations.push({ path: [key], code: 'invalid_value', message: result.message });
      continue;
    }

    output[key] = result.value;
  }

  if (violations.length > 0) {
    throw new PluginSdkError(
      'INVALID_CONFIGURATION',
      'Plugin configuration does not satisfy its declared schema.',
      {
        ...(pluginId === undefined ? {} : { pluginId }),
        violations,
      },
    );
  }

  return output;
}
