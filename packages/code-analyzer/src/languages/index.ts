import type { LanguageAdapter } from '../types.js';
import { JavaLanguageAdapter } from './java.js';
import { PythonLanguageAdapter } from './python.js';
import { TypeScriptLanguageAdapter } from './typescript.js';

export function createDefaultLanguageAdapters(): LanguageAdapter[] {
  return [new JavaLanguageAdapter(), new TypeScriptLanguageAdapter(), new PythonLanguageAdapter()];
}

export { JavaLanguageAdapter } from './java.js';
export { PythonLanguageAdapter } from './python.js';
export { TypeScriptLanguageAdapter } from './typescript.js';
